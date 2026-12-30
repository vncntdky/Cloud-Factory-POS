"use server";

// Products and stock: add / edit products and change stock (count, restock, waste). Owners and
// managers only; the database enforces the same (save_product and adjust_stock check the role,
// and on_hand only changes through those functions or a sale, so every change is in the stock log).
// Product photos are the exception: any active staff member can add or change them.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveStaff, type ServerSupabase } from "@/lib/auth";
import { MAX_IMPORT_ROWS, type ImportResult, type ImportRow } from "@/lib/csv";
import { friendlyError, type DbError } from "@/lib/db-errors";
import { toCents } from "@/lib/format";
import { UUID_RE } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { PHOTO_BUCKET } from "@/lib/photos";

export type ProductFormState = { error: string; field?: string } | null;

function str(fd: FormData, k: string, max: number) {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Whole pieces: "" → null, "12" → 12, anything else → "invalid". */
function pieces(raw: string, max = 100_000): number | null | "invalid" {
  if (raw === "") return null;
  if (!/^\d+$/.test(raw.replace(/,/g, ""))) return "invalid";
  const n = Number(raw.replace(/,/g, ""));
  return n > max ? "invalid" : n;
}

async function manager() {
  try {
    const staff = await requireActiveStaff();
    if (!can(staff.profile, "editProducts")) return { error: "Only owners and managers can change products and stock." };
    return staff;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Sign in again." };
  }
}

function refresh(id?: string) {
  revalidatePath("/inventory");
  if (id) revalidatePath(`/inventory/${id}`);
  revalidatePath("/", "layout"); // register, low-stock badge
}

/** A CSV file's rows as plain text, at most MAX_IMPORT_ROWS; null when they aren't usable. */
function importRows(rows: unknown): ImportRow[] | null {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_IMPORT_ROWS) return null;
  const s = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  return rows.map((r: Partial<Record<keyof ImportRow, unknown>>) => ({
    row_no: Number.isInteger(r?.row_no) ? Number(r.row_no) : 0,
    category: s(r?.category),
    brand: s(r?.brand),
    name: s(r?.name),
    variant: s(r?.variant),
    barcode: s(r?.barcode),
    price: s(r?.price),
    cost: s(r?.cost),
    reorder_at: s(r?.reorder_at),
    for_sale: s(r?.for_sale),
  }));
}

/** On the shelf → Import, step 1: what each row would do. Nothing is written. */
export async function previewImport(rows: ImportRow[]): Promise<{ results?: ImportResult[]; error?: string }> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const clean = importRows(rows);
  if (!clean) return { error: `That file couldn't be read. It needs 1 to ${MAX_IMPORT_ROWS} products.` };
  const { data, error } = await staff.supabase.rpc("import_products", { p_rows: clean, p_commit: false });
  if (error) return { error: friendlyError(error) };
  return { results: (data ?? []) as ImportResult[] };
}

/** Step 2: add every new product in one go. The database adds nothing if any row has an error. */
export async function importProducts(rows: ImportRow[]): Promise<{ error?: string }> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const clean = importRows(rows);
  if (!clean) return { error: `That file couldn't be read. It needs 1 to ${MAX_IMPORT_ROWS} products.` };
  const { data, error } = await staff.supabase.rpc("import_products", { p_rows: clean, p_commit: true });
  if (error) return { error: friendlyError(error) };
  const added = ((data ?? []) as ImportResult[]).filter((r) => r.status === "new").length;
  refresh();
  redirect(`/inventory?imported=${added}`);
}

/** Create (id = null) or edit a product. */
export async function saveProduct(id: string | null, _prev: ProductFormState, fd: FormData): Promise<ProductFormState> {
  if (id !== null && !UUID_RE.test(id)) return { error: "Product not found." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };

  const name = str(fd, "name", 80);
  const barcode = str(fd, "barcode", 40);
  const price = toCents(str(fd, "price", 20));
  const costRaw = str(fd, "cost", 20);
  const cost = costRaw === "" ? null : toCents(costRaw);
  const reorder = pieces(str(fd, "reorder_at", 10), 10_000);
  const opening = id === null ? pieces(str(fd, "opening_qty", 10)) : null;
  const category = str(fd, "category_id", 40);
  const newCategory = str(fd, "new_category", 40);

  if (!name) return { error: "Add the product name, e.g. Infinity Pod.", field: "name" };
  if (price === null || price < 0) return { error: "Enter the selling price in pesos, e.g. 350.", field: "price" };
  if (cost !== null && cost < 0) return { error: "The cost can't be negative.", field: "cost" };
  if (costRaw !== "" && cost === null) return { error: "Enter the cost in pesos, e.g. 210.", field: "cost" };
  if (barcode && !/^[A-Za-z0-9._-]{1,40}$/.test(barcode)) {
    return { error: "Barcodes use letters, numbers, . - and _ only.", field: "barcode" };
  }
  if (reorder === "invalid") return { error: "Low-stock alert must be a whole number of pieces.", field: "reorder_at" };
  if (opening === "invalid") return { error: "Opening stock must be a whole number of pieces.", field: "opening_qty" };
  if (category === "__new" && !newCategory) return { error: "Name the new category.", field: "new_category" };
  if (category && category !== "__new" && !UUID_RE.test(category)) return { error: "Pick a category.", field: "category_id" };
  // Add product can bring a photo, shrunk to a small JPEG in the browser (PhotoPicker).
  const rawPhoto = id === null ? fd.get("photo") : null;
  const photo = rawPhoto instanceof File && rawPhoto.size > 0 ? rawPhoto : null;
  if (photo && (photo.type !== "image/jpeg" || photo.size > 2 * 1024 * 1024)) {
    return { error: "That photo couldn't be used. Pick it again, or add the product without one.", field: "photo" };
  }

  const p: Record<string, unknown> = {
    brand: str(fd, "brand", 60),
    name,
    variant: str(fd, "variant", 60),
    barcode,
    category_id: category && category !== "__new" ? category : "",
    new_category: category === "__new" ? newCategory : "",
    price_cents: price,
    reorder_at: reorder ?? 5,
    active: id === null ? true : fd.get("active") === "true",
  };
  // Only send cost when the form showed it (owners and managers always see it); empty clears it.
  if (fd.has("cost")) p.cost_cents = cost ?? "";
  if (id === null) p.opening_qty = opening ?? 0;
  if (id === null && (opening ?? 0) > 0) {
    const batch = str(fd, "batch_id", 40);
    if (!UUID_RE.test(batch)) return { error: "Pick the batch these pieces came in.", field: "batch_id" };
    p.batch_id = batch;
  }

  const { data, error } = await staff.supabase.rpc("save_product", { p_id: id, p });
  if (error) {
    if (error.code === "23505" && /barcode/.test(error.message)) {
      return { error: `Another product already has barcode ${barcode}.`, field: "barcode" };
    }
    return { error: friendlyError(error as DbError) };
  }
  const newId = data as string;
  // The product is saved either way; if its photo doesn't make it, the next page says so.
  const photoFailed = photo !== null && !(await attachNewPhoto(staff.supabase, newId, photo));
  const flag = photoFailed ? "&photo=failed" : "";
  refresh(newId);
  redirect(
    id === null && fd.get("again") === "1" ? `/inventory/new?added=${newId}${flag}` : `/inventory/${newId}?saved=1${flag}`,
  );
}

/** Upload the photo chosen on Add product (already shrunk in the browser) and attach it. */
async function attachNewPhoto(supabase: ServerSupabase, id: string, photo: File) {
  const path = `${id}/${Date.now()}.jpg`;
  const photos = supabase.storage.from(PHOTO_BUCKET);
  const up = await photos.upload(path, photo, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (up.error) return false;
  const { error } = await supabase.rpc("set_product_photo", { p_product: id, p_path: path });
  if (error) {
    await photos.remove([path]);
    return false;
  }
  return true;
}

export type PhotoResult = { ok: true } | { ok: false; error: string };

/**
 * Attach a photo the browser just uploaded to Storage (path = "<id>/<file>"), or remove the photo
 * (path = null). Any active staff member. The previous photo's file is deleted.
 */
export async function setProductPhoto(id: string, path: string | null): Promise<PhotoResult> {
  if (!UUID_RE.test(id)) return { ok: false, error: "Product not found." };
  if (path !== null && !new RegExp(`^${id}/[A-Za-z0-9._-]{1,100}$`).test(path)) {
    return { ok: false, error: "That photo belongs to a different product." };
  }
  let staff;
  try {
    staff = await requireActiveStaff();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Sign in again." };
  }

  const { data: before } = await staff.supabase.from("products").select("photo_path").eq("id", id).maybeSingle();
  const old = (before as { photo_path: string | null } | null)?.photo_path ?? null;

  const { error } = await staff.supabase.rpc("set_product_photo", { p_product: id, p_path: path });
  if (error) return { ok: false, error: friendlyError(error as DbError) };

  // The old file is no longer used. If removing it fails, it just stays in the bucket.
  if (old && old !== path) await staff.supabase.storage.from(PHOTO_BUCKET).remove([old]);
  refresh(id);
  return { ok: true };
}

/** Count (what's on the shelf now), restock (pieces received) or waste (pieces lost or damaged). */
export async function adjustStock(id: string, _prev: ProductFormState, fd: FormData): Promise<ProductFormState> {
  if (!UUID_RE.test(id)) return { error: "Product not found." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };

  const kind = str(fd, "kind", 10);
  if (!["count", "restock", "waste"].includes(kind)) return { error: "Pick what kind of change this is." };
  const q = pieces(str(fd, "qty", 10));
  if (q === null || q === "invalid") return { error: "Enter a whole number of pieces.", field: "qty" };
  if (kind !== "count" && q === 0) return { error: "Enter at least 1 piece.", field: "qty" };
  const batch = str(fd, "batch_id", 40);
  if (!UUID_RE.test(batch)) return { error: "Pick the batch this is for.", field: "batch_id" };
  let unitCost: number | null = null;
  const costRaw = str(fd, "unit_cost", 20);
  if (kind === "restock" && costRaw !== "") {
    unitCost = toCents(costRaw);
    if (unitCost === null || unitCost < 0) return { error: "Check the cost per piece.", field: "unit_cost" };
  }

  const { error } = await staff.supabase.rpc("adjust_stock", {
    p_product: id,
    p_kind: kind,
    p_qty: q,
    p_unit_cost_cents: unitCost,
    p_note: str(fd, "note", 200) || null,
    p_batch: batch,
  });
  if (error) return { error: friendlyError(error as DbError) };
  refresh(id);
  revalidatePath("/restock", "layout");
  redirect(`/inventory/${id}?stock=${kind}`);
}

/**
 * Permanently delete a product with its stock history (test products). Owner only. With
 * with_sales = "1" its sales go too; otherwise they stay in Sales under its name.
 */
export async function deleteProduct(id: string, _prev: ProductFormState, fd: FormData): Promise<ProductFormState> {
  if (!UUID_RE.test(id)) return { error: "Product not found." };
  let staff;
  try {
    staff = await requireActiveStaff();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Sign in again." };
  }
  if (!can(staff.profile, "deleteRecords")) return { error: "Only the owner can delete products." };

  const { data, error } = await staff.supabase.rpc("delete_product", {
    p_product: id,
    p_with_sales: fd.get("with_sales") === "1",
  });
  if (error) return { error: friendlyError(error as DbError) };
  const result = data as { sales_deleted: number; photo_path: string | null };
  // The photo file isn't used any more. If removing it fails, it just stays in the bucket.
  if (result.photo_path) await staff.supabase.storage.from(PHOTO_BUCKET).remove([result.photo_path]);
  revalidatePath("/inventory");
  revalidatePath("/restock");
  revalidatePath("/", "layout");
  redirect(`/inventory?deleted=${result.sales_deleted}`);
}

/**
 * Fix a stock change entered by mistake: edit its pieces (and cost per piece, for a restock) or
 * remove it. Owners and managers; the database carries the change through the later history.
 */
export async function editStockChange(
  id: string,
  productId: string,
  _prev: ProductFormState,
  fd: FormData,
): Promise<ProductFormState> {
  if (!UUID_RE.test(id) || !UUID_RE.test(productId)) return { error: "Stock change not found." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const q = pieces(str(fd, "qty", 10));
  if (q === null || q === "invalid") return { error: "Enter a whole number of pieces.", field: "qty" };
  const costRaw = str(fd, "unit_cost", 20);
  const cost = costRaw === "" ? null : toCents(costRaw);
  if (costRaw !== "" && (cost === null || cost < 0)) return { error: "Check the cost per piece.", field: "unit_cost" };
  const { error } = await staff.supabase.rpc("edit_stock_change", { p_movement: id, p_qty: q, p_unit_cost_cents: cost });
  if (error) return { error: friendlyError(error as DbError) };
  refresh(productId);
  revalidatePath("/restock", "layout");
  redirect(`${fixReturn(fd, productId)}fixed=edited`);
}

export async function removeStockChange(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const productId = String(fd.get("product_id") ?? "");
  if (!UUID_RE.test(id) || !UUID_RE.test(productId)) redirect("/inventory");
  const staff = await manager();
  if ("error" in staff) redirect(`${fixReturn(fd, productId)}fixed=error`);
  const { error } = await staff.supabase.rpc("remove_stock_change", { p_movement: id });
  refresh(productId);
  revalidatePath("/restock", "layout");
  redirect(`${fixReturn(fd, productId)}fixed=${error ? "error" : "removed"}`);
}

/** Where a stock fix goes back to: its batch's page when fixed from there, else the product. Ends in ? or &. */
function fixReturn(fd: FormData, productId: string) {
  const back = String(fd.get("return_to") ?? "");
  return /^\/restock\/batches\/(before|[0-9a-f-]{36})$/i.test(back) ? `${back}?` : `/inventory/${productId}?`;
}

/** Hold pieces of a product for a customer. Any active staff member. */
export async function reserveProduct(productId: string, _prev: ProductFormState, fd: FormData): Promise<ProductFormState> {
  if (!UUID_RE.test(productId)) return { error: "Product not found." };
  let staff;
  try {
    staff = await requireActiveStaff();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Sign in again." };
  }
  const name = str(fd, "customer_name", 60);
  if (!name) return { error: "Add the customer's name.", field: "customer_name" };
  const q = pieces(str(fd, "qty", 10), 10_000);
  if (q === null || q === "invalid" || q < 1) return { error: "Reserve at least 1 piece.", field: "qty" };
  const until = str(fd, "hold_until", 10);
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { error: "Pick the date to hold until.", field: "hold_until" };
  const { error } = await staff.supabase.rpc("reserve_product", {
    p: { product_id: productId, customer_name: name, qty: q, hold_until: until, note: str(fd, "note", 200) },
  });
  if (error) return { error: friendlyError(error as DbError), field: /left to reserve/.test(error.message) ? "qty" : undefined };
  refresh(productId);
  redirect(`/inventory/${productId}?reserved=1#reservations`);
}

/** Cancel a reservation: its pieces are free to sell again. Any active staff member. */
export async function cancelReservation(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const productId = String(fd.get("product_id") ?? "");
  if (!UUID_RE.test(id) || !UUID_RE.test(productId)) redirect("/inventory");
  let staff;
  try {
    staff = await requireActiveStaff();
  } catch {
    redirect(`/inventory/${productId}`);
  }
  await staff.supabase.rpc("close_reservation", { p_id: id, p_sale: null });
  refresh(productId);
  redirect(`/inventory/${productId}?reserved=cancelled#reservations`);
}
