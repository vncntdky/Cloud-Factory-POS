"use server";

// Stock → Next batch and Batches: the reorder plan settings, applying suggested reorder points as low-stock alerts,
// ordering stock, receiving a batch, Arrived, and payments to suppliers; and Money's forms (payouts, money set aside,
// expenses, pay-backs, counts). Owners and managers; the database functions check the role too.
import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { requireActiveStaff, type ServerSupabase } from "@/lib/auth";
import { friendlyError, type DbError } from "@/lib/db-errors";
import { toCents } from "@/lib/format";
import { UUID_RE } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { EXPENSE_CATEGORIES } from "@/lib/pnl";
import { COST_FIELDS } from "@/lib/restock";
import { addDays, isIsoDate, manilaToday } from "@/lib/time";
import { isNonCash, isPlace, isWallet } from "@/lib/wallets";
import { loadReorderPlan } from "./data";

export type RestockFormState = { error: string; field?: string } | null;

async function manager() {
  try {
    const staff = await requireActiveStaff();
    if (!can(staff.profile, "editStock")) return { error: "Only owners and managers can restock." };
    return staff;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Sign in again." };
  }
}

function days(fd: FormData, key: string) {
  const raw = String(fd.get(key) ?? "").trim();
  return /^\d{1,3}$/.test(raw) ? Number(raw) : null;
}

/** Delivery time, buffer and how long each order should last. */
export async function saveRestockPlan(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const lead = days(fd, "lead");
  const buffer = days(fd, "buffer");
  const cover = days(fd, "cover");
  if (lead === null || lead > 90) return { error: "Delivery time is 0 to 90 days.", field: "lead" };
  if (buffer === null || buffer > 90) return { error: "Buffer is 0 to 90 days.", field: "buffer" };
  if (cover === null || cover < 1 || cover > 180) return { error: "Each order lasts 1 to 180 days.", field: "cover" };
  const { error } = await staff.supabase.rpc("set_restock_plan", {
    p_lead_days: lead,
    p_buffer_days: buffer,
    p_cover_days: cover,
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock");
  redirect("/restock?plan=saved");
}

/** Use how long recent orders took to arrive as the delivery time (buffer and cover stay as they are). */
export async function applyLeadDays(fd: FormData): Promise<void> {
  const lead = days(fd, "lead");
  const staff = await manager();
  if ("error" in staff || lead === null || lead > 90) redirect("/restock?plan=error");
  const { data } = await staff.supabase.from("settings").select("restock_buffer_days, restock_cover_days").maybeSingle();
  const cur = data as { restock_buffer_days: number; restock_cover_days: number } | null;
  if (!cur) redirect("/restock?plan=error");
  const { error } = await staff.supabase.rpc("set_restock_plan", {
    p_lead_days: lead,
    p_buffer_days: cur.restock_buffer_days,
    p_cover_days: cur.restock_cover_days,
  });
  revalidatePath("/restock");
  redirect(error ? "/restock?plan=error" : "/restock?plan=saved");
}

/**
 * Set each selling product's low-stock alert (On the shelf's Low marks) to its suggested reorder
 * point. Worked out again here from the database, not taken from the page.
 */
export async function applyReorderPoints(): Promise<void> {
  const staff = await manager();
  if ("error" in staff) redirect("/restock?alerts=error");
  const { products } = await loadReorderPlan(staff.supabase);
  const levels = products
    .filter((p) => p.plan.reorderPoint !== null && p.plan.reorderPoint !== p.reorder_at)
    .map((p) => ({ product_id: p.id, reorder_at: Math.min(10_000, p.plan.reorderPoint!) }));
  if (levels.length === 0) redirect("/restock?alerts=0");
  const { data, error } = await staff.supabase.rpc("set_reorder_levels", { p: levels });
  if (error) redirect("/restock?alerts=error");
  revalidatePath("/inventory");
  revalidatePath("/", "layout");
  redirect(`/restock?alerts=${Number(data) || 0}`);
}

/** A batch's restock costs from the form (pesos; blank = 0), as receive_batch / set_batch_costs take them. */
function batchCosts(
  fd: FormData,
): { ok: true; costs: Record<string, number | string> } | { ok: false; error: string; field: string } {
  const costs: Record<string, number | string> = {};
  for (const f of COST_FIELDS) {
    const raw = String(fd.get(f.name) ?? "").trim();
    const cents = raw === "" ? 0 : toCents(raw);
    if (cents === null || cents < 0 || cents > 100_000_000)
      return { ok: false, error: `Check the ${f.label} amount.`, field: f.name };
    costs[`${f.name}_cents`] = cents;
  }
  costs.other_label = String(fd.get("other_label") ?? "")
    .trim()
    .slice(0, 40);
  return { ok: true, costs };
}

/** Shipping, tax, MOOE and other costs of a batch, changed after it was received. */
export async function saveBatchCosts(id: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(id)) return { error: "Batch not found." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const parsed = batchCosts(fd);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const { error } = await staff.supabase.rpc("set_batch_costs", { p_batch: id, p: parsed.costs });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock");
  redirect(`/restock/batches/${id}?costs=saved`);
}

type Item = { product_id: string; qty: number; unit_cost_cents: number | null };

/** Pieces (and optionally cost per piece) for each product, as qty_<id> / cost_<id>. */
function batchItems(fd: FormData): { ok: true; items: Item[] } | { ok: false; error: string; field?: string } {
  const items: Item[] = [];
  for (const [key, value] of fd.entries()) {
    if (!key.startsWith("qty_") || typeof value !== "string") continue;
    const id = key.slice(4);
    const raw = value.trim().replace(/,/g, "");
    if (!UUID_RE.test(id) || raw === "" || raw === "0") continue;
    if (!/^\d{1,6}$/.test(raw) || Number(raw) > 100_000) {
      return { ok: false, error: "Pieces must be whole numbers up to 100,000.", field: key };
    }
    const costRaw = String(fd.get(`cost_${id}`) ?? "").trim();
    const cost = costRaw === "" ? null : toCents(costRaw);
    if (costRaw !== "" && (cost === null || cost < 0 || cost > 10_000_000))
      return { ok: false, error: "Cost per piece must be ₱0 to ₱100,000.", field: `cost_${id}` };
    items.push({ product_id: id, qty: Number(raw), unit_cost_cents: cost });
  }
  if (items.length === 0) return { ok: false, error: "Enter the pieces for at least one product." };
  return { ok: true, items };
}

const SOURCES = ["company", "owner", "investment"];

const PICK_WALLET = "Pick where the money came from: Cash, GCash, Maya or Bank";

/**
 * Where money came from (or, for capital, went): cash | gcash | maya | bank. undefined when the form has no such field
 * (the database then keeps the record's place, or uses its default), null when it holds something else.
 */
function walletField(fd: FormData, key = "wallet"): string | null | undefined {
  if (!fd.has(key)) return undefined;
  const v = String(fd.get(key) ?? "").trim();
  return isWallet(v) ? v : null;
}

/** "1" = to be paid back, "0" = kept in; undefined when the form has no such field (a manager's form never has it). */
function payBackField(fd: FormData, key = "pay_back"): boolean | undefined {
  if (!fd.has(key)) return undefined;
  return String(fd.get(key)) === "1";
}

type PaymentIn = { amount_cents: number | "rest"; source: string; wallet?: string; pay_back?: boolean };

/**
 * What was paid with the order, the delivery or on pick-up: pay = full | part | none, pay_amount (pesos) for part,
 * pay_source = company | owner | investment. "full" sends "rest": the database pays whatever is still owed. The company
 * fund's payment says where it came from (pay_wallet, Cash by default); the owner's money says whether it is to be paid
 * back (pay_back, the owner's form only: the database defaults to paid back and only the owner may change it).
 */
function payment(fd: FormData): { ok: true; payment: PaymentIn } | { ok: false; error: string; field: string } {
  const pay = String(fd.get("pay") ?? "none");
  const source = String(fd.get("pay_source") ?? "company");
  if (pay === "none") return { ok: true, payment: { amount_cents: 0, source: "company" } };
  if (!SOURCES.includes(source)) return { ok: false, error: "Pick whose money paid.", field: "pay_source" };
  const extra: Omit<PaymentIn, "amount_cents" | "source"> = {};
  if (source === "company") {
    const w = walletField(fd, "pay_wallet");
    if (w === null) return { ok: false, error: PICK_WALLET, field: "pay_wallet" };
    extra.wallet = w ?? "cash";
  }
  if (source === "owner") {
    const b = payBackField(fd);
    if (b !== undefined) extra.pay_back = b;
  }
  if (pay === "full") return { ok: true, payment: { amount_cents: "rest", source, ...extra } };
  const amount = toCents(String(fd.get("pay_amount") ?? "").trim());
  if (amount === null || amount <= 0 || amount > 100_000_000) return { ok: false, error: "Enter the amount paid, e.g. 2000.", field: "pay_amount" };
  return { ok: true, payment: { amount_cents: amount, source, ...extra } };
}

function batchBasics(fd: FormData) {
  return {
    supplier: String(fd.get("supplier") ?? "")
      .trim()
      .slice(0, 60),
    note: String(fd.get("note") ?? "")
      .trim()
      .slice(0, 200),
  };
}

function afterStockChange() {
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  revalidatePath("/sales/report");
  revalidatePath("/inventory");
  revalidatePath("/", "layout");
}

/** One supplier delivery that is already here: its pieces go on the shelf now. */
export async function receiveBatch(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const parsed = batchItems(fd);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const receivedOn = String(fd.get("received_on") ?? "").trim();
  if (receivedOn && !isIsoDate(receivedOn)) return { error: "Pick the day the batch arrived.", field: "received_on" };
  const costs = batchCosts(fd);
  if (!costs.ok) return { error: costs.error, field: costs.field };
  const paid = payment(fd);
  if (!paid.ok) return { error: paid.error, field: paid.field };

  const { data, error } = await staff.supabase.rpc("receive_batch", {
    p: { ...costs.costs, ...batchBasics(fd), received_on: receivedOn, items: parsed.items, payment: paid.payment },
  });
  if (error) return { error: friendlyError(error as DbError) };
  afterStockChange();
  redirect(`/restock/batches/${data as string}?received=1`);
}

/** Stock ordered from a supplier: it waits as an order on the way until someone taps Arrived. */
export async function orderBatch(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const parsed = batchItems(fd);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const orderedOn = String(fd.get("ordered_on") ?? "").trim();
  if (orderedOn && !isIsoDate(orderedOn)) return { error: "Pick the day it was ordered.", field: "ordered_on" };
  const costs = batchCosts(fd);
  if (!costs.ok) return { error: costs.error, field: costs.field };
  const paid = payment(fd);
  if (!paid.ok) return { error: paid.error, field: paid.field };

  const { data, error } = await staff.supabase.rpc("order_batch", {
    p: { ...costs.costs, ...batchBasics(fd), ordered_on: orderedOn, items: parsed.items, payment: paid.payment },
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  redirect(`/restock/batches/${data as string}?ordered=1`);
}

/**
 * An order arrived: the day, the pieces that came for each ordered line (arrived_<line id>; as ordered when
 * left out) and what was paid on pick-up.
 */
export async function arriveBatch(batchId: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const date = text(fd, "received_on", 10);
  if (!isIsoDate(date)) return { error: "Pick the day it arrived.", field: "received_on" };
  const items: { line_id: string; qty: number }[] = [];
  for (const [key, value] of fd.entries()) {
    if (!key.startsWith("arrived_") || typeof value !== "string") continue;
    const id = key.slice(8);
    const raw = value.trim().replace(/,/g, "");
    if (!UUID_RE.test(id)) continue;
    if (!/^\d{1,6}$/.test(raw) || Number(raw) > 100_000) return { error: "Pieces must be whole numbers from 0 to 100,000.", field: key };
    items.push({ line_id: id, qty: Number(raw) });
  }
  const paid = payment(fd);
  if (!paid.ok) return { error: paid.error, field: paid.field };
  const { error } = await staff.supabase.rpc("arrive_batch", {
    p_batch: batchId,
    p: { received_on: date, items, payment: paid.payment },
  });
  if (error) return { error: friendlyError(error as DbError) };
  afterStockChange();
  // Paid on pick-up the first time it arrived, then put back on the way? Offer to move those payments to this day.
  const { batch, payments } = await batchDays(staff.supabase, batchId);
  const old = batch
    ? payments
        .map((p) => p.paid_on)
        .filter((d) => (!batch.ordered_on || d > batch.ordered_on) && d < date)
        .sort()
        .at(-1)
    : undefined;
  redirect(`/restock/batches/${batchId}?arrived=1${old ? `&move=${old}:${date}` : ""}`);
}

/** Tapped Arrived by mistake: the pieces come off the shelf and the batch is an order on the way again. */
export async function undoArrival(batchId: string, _prev: RestockFormState, _fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  // The day it had arrived: its payments keep their days, and the batch page says so.
  const { batch } = await batchDays(staff.supabase, batchId, false);
  const { error } = await staff.supabase.rpc("undo_batch_arrival", { p_batch: batchId });
  if (error) return { error: friendlyError(error as DbError) };
  afterStockChange();
  redirect(`/restock/batches/${batchId}?back=1${batch?.received_on ? `&was=${batch.received_on}` : ""}`);
}

/** An order that was cancelled: removed with its lines (only when nothing is paid on it). */
export async function deleteOrder(batchId: string, _prev: RestockFormState, _fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const { error } = await staff.supabase.rpc("delete_batch_order", { p_batch: batchId });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  redirect("/restock?view=batches&order=removed");
}

/**
 * A payment to the supplier from its form: amount, whose money, day, note; for the company fund where it came from
 * (wallet), for the owner's money whether it is to be paid back (pay_back, the owner's form only). A key left out keeps
 * the payment's current value (or the database's default on a new one).
 */
function paymentFields(fd: FormData): { ok: true; p: Record<string, string | number | boolean> } | { ok: false; error: string; field: string } {
  const amount = cents(fd);
  if (amount === null || amount <= 0 || amount > 100_000_000) return { ok: false, error: "Enter the amount paid, e.g. 2000.", field: "amount" };
  const source = text(fd, "source", 20);
  if (!SOURCES.includes(source)) return { ok: false, error: "Pick whose money paid.", field: "source" };
  const paidOn = text(fd, "paid_on", 10);
  if (!isIsoDate(paidOn)) return { ok: false, error: "Pick the day it was paid.", field: "paid_on" };
  const p: Record<string, string | number | boolean> = { amount_cents: amount, source, paid_on: paidOn, note: text(fd, "note") };
  if (source === "company") {
    const w = walletField(fd);
    if (w === null) return { ok: false, error: PICK_WALLET, field: "wallet" };
    if (w !== undefined) p.wallet = w;
  }
  if (source === "owner") {
    const b = payBackField(fd);
    if (b !== undefined) p.pay_back = b;
  }
  return { ok: true, p };
}

/** Money paid to the supplier for a batch: a downpayment, the rest on pick-up, or anything paid later. */
export async function addBatchPayment(batchId: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const parsed = paymentFields(fd);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const { error } = await staff.supabase.rpc("add_batch_payment", { p_batch: batchId, p: parsed.p });
  if (error) return { error: friendlyError(error as DbError), field: "amount" };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  redirect(`/restock/batches/${batchId}?paid=added#payments`);
}

export async function updateBatchPayment(id: string, batchId: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(id) || !UUID_RE.test(batchId)) return { error: "That payment no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const parsed = paymentFields(fd);
  if (!parsed.ok) return { error: parsed.error, field: parsed.field };
  const { error } = await staff.supabase.rpc("update_batch_payment", { p_id: id, p: parsed.p });
  if (error) return { error: friendlyError(error as DbError), field: "amount" };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  redirect(`/restock/batches/${batchId}?paid=edited#payments`);
}

export async function deleteBatchPayment(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const batchId = String(fd.get("batch_id") ?? "");
  if (!UUID_RE.test(batchId)) redirect("/restock?view=batches");
  const staff = await manager();
  if ("error" in staff || !UUID_RE.test(id)) redirect(`/restock/batches/${batchId}?paid=error#payments`);
  const { error } = await staff.supabase.rpc("delete_batch_payment", { p_id: id });
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  redirect(`/restock/batches/${batchId}?paid=${error ? "error" : "removed"}#payments`);
}

type DayPayment = { id: string; batch_id: string; amount_cents: number; paid_on: string; source: string; note: string | null };

/**
 * A batch's order and arrival days and its payments to the supplier, read fresh. Used to offer moving pick-up
 * payments when the day it arrived changes (Arrived again, or a date edit). Filtered here by id as well.
 */
async function batchDays(supabase: ServerSupabase, batchId: string, withPayments = true) {
  try {
    const [b, p] = await Promise.all([
      supabase.from("stock_batches").select("id, ordered_on, received_on").eq("id", batchId),
      withPayments
        ? supabase.from("batch_payments").select("id, batch_id, amount_cents, paid_on, source, note").eq("batch_id", batchId).order("paid_on")
        : Promise.resolve({ data: [], error: null }),
    ]);
    const batch = ((b.data ?? []) as { id: string; ordered_on: string | null; received_on: string | null }[]).find((x) => x.id === batchId) ?? null;
    const payments = ((p.data ?? []) as DayPayment[]).filter((x) => x.batch_id === batchId);
    return { batch, payments, failed: !!(b.error || p.error) };
  } catch {
    return { batch: null, payments: [] as DayPayment[], failed: true };
  }
}

/** "&move=OLD:NEW" when the arrival day changed and payments are still dated the old day; "" otherwise. */
function moveAfterDateChange(old: string | null | undefined, now: string, payments: DayPayment[]) {
  return old && old !== now && payments.some((p) => p.paid_on === old) ? `${old}:${now}` : "";
}

/**
 * Paid on pick-up, and the day the batch arrived changed: move its payments dated `from` (the ids shown on the page,
 * each checked again here) to `to`, the day it arrived now. Each keeps its amount, whose money and note.
 */
export async function movePickupPayments(
  batchId: string,
  from: string,
  to: string,
  _prev: RestockFormState,
  fd: FormData,
): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId) || !isIsoDate(from) || !isIsoDate(to) || from === to) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const ids = fd
    .getAll("id")
    .map(String)
    .filter((id) => UUID_RE.test(id));
  const { batch, payments, failed } = await batchDays(staff.supabase, batchId);
  if (failed) return { error: "Couldn't load this batch's payments. Try again." };
  if (!batch) return { error: "That batch no longer exists." };
  if (batch.received_on !== to) return { error: "The day it arrived was changed again. Open the batch again to check its payments." };
  const moving = payments.filter((p) => ids.includes(p.id) && p.paid_on === from);
  if (moving.length === 0) return { error: "Those payments were changed or removed. Check them below." };
  for (const p of moving) {
    const { error } = await staff.supabase.rpc("update_batch_payment", {
      p_id: p.id,
      p: { amount_cents: p.amount_cents, source: p.source, paid_on: to, note: p.note ?? "" },
    });
    if (error) {
      revalidatePath("/restock", "layout");
      revalidatePath("/sales/pnl");
      return { error: friendlyError(error as DbError) };
    }
  }
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  revalidatePath("/sales/report");
  redirect(`/restock/batches/${batchId}?paid=moved#payments`);
}

/** Where the P&L and expense forms send you back to. */
function pnlBack(fd: FormData, extra: string) {
  const to = String(fd.get("return_to") ?? "");
  const ok =
    /^\/restock\/batches\/[0-9a-f-]{36}$/.test(to) ||
    ["/sales/pnl", "/sales/pnl?view=batches", "/restock/expenses", "/restock?view=batches"].includes(to) ||
    /^\/restock\/expenses\?(batch=([0-9a-f-]{36}|general)(&add=1)?|add=1)$/.test(to);
  const base = ok ? to : "/restock/expenses";
  // A batch's page lands on its profit and loss, Money on its settings (the split is changed there).
  const hash = base.startsWith("/restock/batches/") ? "#pnl" : base === "/sales/pnl" ? "#settings" : "";
  return `${base}${base.includes("?") ? "&" : "?"}${extra}${hash}`;
}

/**
 * An expense (salary, rent, utilities, supplies, other), charged to a batch (batch_id) or general
 * (batch_id empty). Owners and managers.
 */
export async function addExpense(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const batchId = String(fd.get("batch_id") ?? "");
  if (batchId && !UUID_RE.test(batchId)) return { error: "Pick the batch, or General.", field: "batch_id" };
  const category = String(fd.get("category") ?? "");
  if (!EXPENSE_CATEGORIES.some((c) => c.id === category)) return { error: "Pick what the expense was for.", field: "category" };
  const amount = toCents(String(fd.get("amount") ?? "").trim());
  if (amount === null || amount <= 0 || amount > 100_000_000)
    return { error: "Enter the amount in pesos, e.g. 7500.", field: "amount" };
  const spentOn = String(fd.get("spent_on") ?? "").trim();
  if (spentOn && !isIsoDate(spentOn)) return { error: "Pick the date it was paid.", field: "spent_on" };
  // Paid from: left out when the form has none, and the database's default applies (Payment fees from GCash).
  const wallet = walletField(fd);
  if (wallet === null) return { error: PICK_WALLET, field: "wallet" };
  const { error } = await staff.supabase.rpc("add_expense", {
    p: {
      batch_id: batchId,
      category,
      amount_cents: amount,
      spent_on: spentOn,
      note: String(fd.get("note") ?? "")
        .trim()
        .slice(0, 200),
      ...(wallet ? { wallet } : {}),
    },
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock");
  revalidatePath("/sales/pnl");
  const to = pnlBack(fd, "expense=added");
  // On Expenses the form has its own address: the list takes its place, so Back doesn't open the form again.
  redirect(to, to.startsWith("/restock/expenses") ? RedirectType.replace : RedirectType.push);
}

export async function deleteBatchExpense(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const staff = await manager();
  if ("error" in staff || !UUID_RE.test(id)) redirect(pnlBack(fd, "expense=error"));
  const { error } = await staff.supabase.rpc("delete_expense", { p_id: id });
  revalidatePath("/restock");
  revalidatePath("/sales/pnl");
  redirect(pnlBack(fd, error ? "expense=error" : "expense=removed"));
}

/** Owner : manager parts of net profit (2 : 1 = two thirds and one third). Owner only. */
export async function saveSplit(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const owner = String(fd.get("owner_parts") ?? "").trim();
  const mgr = String(fd.get("manager_parts") ?? "").trim();
  if (!/^\d{1,3}$/.test(owner) || !/^\d{1,3}$/.test(mgr) || Number(owner) + Number(mgr) === 0) {
    return { error: "Use whole parts, e.g. 2 and 1 for two thirds and one third." };
  }
  const { error } = await staff.supabase.rpc("set_profit_split", { p_owner_parts: Number(owner), p_manager_parts: Number(mgr) });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock");
  revalidatePath("/sales/pnl");
  redirect(pnlBack(fd, "split=saved"));
}

/** Turn "Stock before batches" into a real batch, so it gets restock costs, expenses and a P&L. */
export async function batchExistingStock(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const { data, error } = await staff.supabase.rpc("batch_existing_stock", {
    p: {
      supplier: String(fd.get("supplier") ?? "")
        .trim()
        .slice(0, 60),
    },
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock");
  revalidatePath("/sales/pnl");
  redirect(`/restock/batches/${data as string}?made=1`);
}

/** Pay out profit, split owner : manager. Owner only, up to Safe to distribute (both checked again in the database). */
export async function releaseProfits(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = toCents(String(fd.get("amount") ?? "").trim());
  if (amount === null || amount <= 0) return { error: "Enter the amount to pay out, e.g. 5000.", field: "amount" };
  const wallet = walletField(fd);
  if (wallet === null) return { error: PICK_WALLET, field: "wallet" };
  const { error } = await staff.supabase.rpc("release_profits", {
    p_amount_cents: amount,
    p_note: String(fd.get("note") ?? "")
      .trim()
      .slice(0, 200),
    p_wallet: wallet ?? "cash",
  });
  if (error) return { error: friendlyError(error as DbError), field: "amount" };
  afterMoneyChange();
  redirect("/sales/pnl?released=1#distributions");
}

export async function undoRelease(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const staff = await manager();
  if ("error" in staff || !UUID_RE.test(id)) redirect("/sales/pnl?released=error#distributions");
  const { error } = await staff.supabase.rpc("delete_fund_release", { p_id: id });
  afterMoneyChange();
  redirect(`/sales/pnl?released=${error ? "error" : "undone"}#distributions`);
}

/** Add pieces of a product to a batch already received (a product left off it, or more of one). */
export async function addToBatch(batchId: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const product = String(fd.get("product_id") ?? "");
  if (!UUID_RE.test(product)) return { error: "Pick the product.", field: "product_id" };
  const rawQty = String(fd.get("qty") ?? "").trim();
  const qty = /^\d{1,6}$/.test(rawQty) ? Number(rawQty) : 0;
  if (qty < 1 || qty > 100_000) return { error: "Enter at least 1 piece.", field: "qty" };
  const costRaw = String(fd.get("unit_cost") ?? "").trim();
  const cost = costRaw === "" ? null : toCents(costRaw);
  if (costRaw !== "" && (cost === null || cost < 0)) return { error: "Check the cost per piece.", field: "unit_cost" };
  const { error } = await staff.supabase.rpc("adjust_stock", {
    p_product: product,
    p_kind: "restock",
    p_qty: qty,
    p_unit_cost_cents: cost,
    p_note: null,
    p_batch: batchId,
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/", "layout");
  redirect(`/restock/batches/${batchId}?added=1#lines-t`);
}

/** Decide how much money is set aside for the next batch (the inventory reserve). Owners and managers. */
export async function setRestockSetAside(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = toCents(String(fd.get("amount") ?? "").trim());
  if (amount === null || amount < 0) return { error: "Enter the amount to set aside, e.g. 5000, or 0 for nothing.", field: "amount" };
  const { error } = await staff.supabase.rpc("set_restock_set_aside", {
    p_amount_cents: amount,
    p_note: String(fd.get("note") ?? "")
      .trim()
      .slice(0, 200),
  });
  if (error) return { error: friendlyError(error as DbError) };
  afterMoneyChange();
  redirect("/sales/pnl?kept=1#next-restock");
}

/** Owner: record money put into the business. */
export async function addCapital(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = toCents(String(fd.get("amount") ?? "").trim());
  if (amount === null || amount <= 0) return { error: "Enter the amount put in, e.g. 5000.", field: "amount" };
  const date = String(fd.get("put_in_on") ?? "");
  const wallet = walletField(fd);
  if (wallet === null) return { error: "Pick where the money went: Cash, GCash, Maya or Bank", field: "wallet" };
  const { error } = await staff.supabase.rpc("add_capital", {
    p_amount_cents: amount,
    p_note: String(fd.get("note") ?? "").trim().slice(0, 200),
    p_put_in_on: isIsoDate(date) ? date : null,
    // To be paid back unless the owner unticks it (the database's default too).
    p_pay_back: payBackField(fd) ?? true,
    p_wallet: wallet ?? "cash",
  });
  if (error) return { error: friendlyError(error as DbError) };
  afterMoneyChange();
  redirect("/sales/pnl?view=balance&capital=added#capital");
}

/** Owner: remove a capital entry recorded by mistake. */
export async function deleteCapital(fd: FormData): Promise<void> {
  const staff = await manager();
  const id = String(fd.get("id") ?? "");
  if ("error" in staff || !UUID_RE.test(id)) redirect("/sales/pnl?view=balance&capital=error#capital");
  const { error } = await staff.supabase.rpc("delete_capital", { p_id: id });
  afterMoneyChange();
  redirect(`/sales/pnl?view=balance&capital=${error ? "error" : "removed"}#capital`);
}

/** Owner: the percentage tax rate used for the estimate. */
export async function setTaxRate(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const raw = String(fd.get("rate") ?? "").trim().replace("%", "");
  const pct = /^\d{1,2}(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
  if (!(pct >= 0 && pct <= 30)) return { error: "Enter a rate from 0 to 30, e.g. 3.", field: "rate" };
  const { error } = await staff.supabase.rpc("set_tax_rate", { p_bp: Math.round(pct * 100) });
  if (error) return { error: friendlyError(error as DbError) };
  afterMoneyChange();
  redirect(fd.get("return_to") === "/sales/pnl" ? "/sales/pnl?tax=saved#settings" : "/sales/pnl?view=pl&tax=saved#pl");
}

function cents(fd: FormData, key = "amount") {
  return toCents(String(fd.get(key) ?? "").trim());
}
function text(fd: FormData, key: string, max = 200) {
  return String(fd.get(key) ?? "").trim().slice(0, max);
}

/** Edit an expense: what it was for, the amount, the date, the note, and what it's charged to. */
export async function updateExpense(id: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(id)) return { error: "That expense no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const batchId = text(fd, "batch_id", 40);
  if (batchId && !UUID_RE.test(batchId)) return { error: "Pick the batch, or General.", field: "batch_id" };
  const category = text(fd, "category", 20);
  if (!EXPENSE_CATEGORIES.some((c) => c.id === category)) return { error: "Pick what the expense was for.", field: "category" };
  const amount = cents(fd);
  if (amount === null || amount <= 0 || amount > 100_000_000) return { error: "Enter the amount in pesos, e.g. 7500.", field: "amount" };
  const spentOn = text(fd, "spent_on", 10);
  if (!isIsoDate(spentOn)) return { error: "Pick the date it was paid.", field: "spent_on" };
  const wallet = walletField(fd);
  if (wallet === null) return { error: PICK_WALLET, field: "wallet" };
  const { error } = await staff.supabase.rpc("update_expense", {
    p_id: id,
    p: { batch_id: batchId, category, amount_cents: amount, spent_on: spentOn, note: text(fd, "note"), ...(wallet ? { wallet } : {}) },
  });
  if (error) return { error: friendlyError(error as DbError) };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  redirect(pnlBack(fd, "expense=edited"));
}

/** Owner: edit money put in. */
export async function updateCapital(id: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(id)) return { error: "That entry no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = cents(fd);
  if (amount === null || amount <= 0) return { error: "Enter the amount put in, e.g. 5000.", field: "amount" };
  const date = text(fd, "put_in_on", 10);
  if (!isIsoDate(date)) return { error: "Pick the date.", field: "put_in_on" };
  const wallet = walletField(fd);
  if (wallet === null) return { error: "Pick where the money went: Cash, GCash, Maya or Bank", field: "wallet" };
  // null = unchanged: the mark is changed with Mark kept in / Mark to be paid back (set_owner_money_mark).
  const { error } = await staff.supabase.rpc("update_capital", {
    p_id: id,
    p_amount_cents: amount,
    p_note: text(fd, "note"),
    p_put_in_on: date,
    p_pay_back: payBackField(fd) ?? null,
    p_wallet: wallet ?? null,
  });
  if (error) return { error: friendlyError(error as DbError) };
  afterMoneyChange();
  redirect("/sales/pnl?view=balance&capital=edited#capital");
}

/** Owner: edit a payout's amount, date or note. */
export async function updateRelease(id: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(id)) return { error: "That payout no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = cents(fd);
  if (amount === null || amount <= 0) return { error: "Enter the amount, e.g. 5000.", field: "amount" };
  const date = text(fd, "released_on", 10);
  if (!isIsoDate(date)) return { error: "Pick the date.", field: "released_on" };
  const wallet = walletField(fd);
  if (wallet === null) return { error: PICK_WALLET, field: "wallet" };
  const { error } = await staff.supabase.rpc("update_fund_release", {
    p_id: id,
    p_amount_cents: amount,
    p_note: text(fd, "note"),
    p_released_on: date,
    p_wallet: wallet ?? null,
  });
  if (error) return { error: friendlyError(error as DbError), field: /allows up to|can be paid out/.test(error.message) ? "amount" : undefined };
  afterMoneyChange();
  redirect("/sales/pnl?released=edited#distributions");
}

/**
 * The date a batch arrived, changed from its report (Sales → Reports → Compare batches). Only the date changes; it can't be
 * before the day it was ordered. Back to the same report and comparison.
 */
export async function setBatchReceivedOn(batchId: string, compare: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const date = text(fd, "received_on", 10);
  if (!isIsoDate(date)) return { error: "Pick the date it arrived.", field: "received_on" };
  // The day it arrived until now: payments dated that day may have been paid on pick-up.
  const before = await batchDays(staff.supabase, batchId);
  const { error } = await staff.supabase.rpc("set_batch_received_on", { p_batch: batchId, p_date: date });
  if (error) return { error: friendlyError(error as DbError), field: "received_on" };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  revalidatePath("/sales/report");
  const q = new URLSearchParams({ batch: batchId });
  if (compare === "all" || compare === "none" || UUID_RE.test(compare)) q.set("vs", compare);
  q.set("date", "saved");
  const move = moveAfterDateChange(before.batch?.received_on, date, before.payments);
  if (move) q.set("move", move);
  redirect(`/sales/report?${q.toString()}`);
}

/**
 * A batch's supplier, the day it was ordered, the day it arrived (once it has) and note. An order still on the way
 * has no arrival date here: Arrived sets it.
 */
export async function updateBatchDetails(batchId: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(batchId)) return { error: "That batch no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const arrived = fd.has("received_on");
  const date = text(fd, "received_on", 10);
  if (arrived && !isIsoDate(date)) return { error: "Pick the date it arrived.", field: "received_on" };
  const ordered = text(fd, "ordered_on", 10);
  if (ordered && !isIsoDate(ordered)) return { error: "Pick the date it was ordered.", field: "ordered_on" };
  if (!arrived && !ordered) return { error: "Pick the date it was ordered.", field: "ordered_on" };
  // The day it arrived until now: payments dated that day may have been paid on pick-up.
  const before = arrived ? await batchDays(staff.supabase, batchId) : null;
  const { error } = await staff.supabase.rpc("update_batch_details", {
    p_batch: batchId,
    p: { supplier: text(fd, "supplier", 60), ...(arrived ? { received_on: date } : {}), ordered_on: ordered, note: text(fd, "note") },
  });
  if (error) return { error: friendlyError(error as DbError), field: /order/i.test(error.message) ? "ordered_on" : undefined };
  revalidatePath("/restock", "layout");
  revalidatePath("/sales/pnl");
  const move = before ? moveAfterDateChange(before.batch?.received_on, date, before.payments) : "";
  redirect(`/restock/batches/${batchId}?details=saved${move ? `&move=${move}` : ""}`);
}

// ───────── Owed to the owner, Move to cash and counts (Sales → Money) ─────────
// supabase/migrations/20261208000000_owner_pay_back_and_gcash.sql. Pay-backs and the owner-money mark are the owner's
// (the database refuses anyone else); Move to cash and the register count are owners' and managers'; a GCash, Maya or
// bank count is the owner's. Each saves, then goes back to Money with a notice in the query string.

/** Money moved, or what is set aside, the split or the tax rate changed: every page that shows Can pay out or cash. */
function afterMoneyChange() {
  revalidatePath("/");
  revalidatePath("/sales/pnl");
  revalidatePath("/sales/scorecard");
  revalidatePath("/sales/risk");
}

/** A day from `back` days ago to today (Manila), or the error to show. */
function recentDay(fd: FormData, key: string, back: number): { ok: true; day: string } | { ok: false; error: string } {
  const raw = text(fd, key, 10);
  const today = manilaToday();
  const day = raw || today;
  if (!isIsoDate(day)) return { ok: false, error: "Pick the day." };
  if (day > today || day < addDays(today, -back)) return { ok: false, error: back === 7 ? "Pick a day in the last 7 days." : `Pick a day in the last ${back} days.` };
  return { ok: true, day };
}

/** Owner: pay the owner back (up to Can pay back now; the database checks). */
export async function payBackOwner(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = cents(fd);
  if (amount === null || amount <= 0 || amount > 100_000_000) return { error: "Enter the amount to pay back, e.g. 1244.", field: "amount" };
  const day = recentDay(fd, "paid_on", 7);
  if (!day.ok) return { error: day.error, field: "paid_on" };
  const wallet = walletField(fd);
  if (wallet === null) return { error: PICK_WALLET, field: "wallet" };
  const { error } = await staff.supabase.rpc("pay_back_owner", {
    p_amount_cents: amount,
    p_paid_on: day.day,
    p_wallet: wallet ?? "cash",
    p_note: text(fd, "note"),
  });
  if (error) return { error: friendlyError(error as DbError), field: "amount" };
  afterMoneyChange();
  redirect("/sales/pnl?paidback=1#owed");
}

/** Owner: change a pay-back (amount, day in the last 400 days, where it was paid from, note). */
export async function updatePayBack(id: string, _prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  if (!UUID_RE.test(id)) return { error: "That pay-back no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const amount = cents(fd);
  if (amount === null || amount <= 0 || amount > 100_000_000) return { error: "Enter the amount paid back, e.g. 1244.", field: "amount" };
  const day = recentDay(fd, "paid_on", 400);
  if (!day.ok) return { error: day.error, field: "paid_on" };
  const wallet = walletField(fd);
  if (wallet === null) return { error: PICK_WALLET, field: "wallet" };
  const { error } = await staff.supabase.rpc("update_owner_repayment", {
    p_id: id,
    p_amount_cents: amount,
    p_paid_on: day.day,
    p_wallet: wallet ?? null,
    p_note: text(fd, "note"),
  });
  if (error) return { error: friendlyError(error as DbError), field: "amount" };
  afterMoneyChange();
  redirect("/sales/pnl?paidback=edited#owed");
}

/** Owner: undo a pay-back (what is owed goes back up). */
export async function deletePayBack(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const staff = await manager();
  if ("error" in staff || !UUID_RE.test(id)) redirect("/sales/pnl?paidback=error#owed");
  const { error } = await staff.supabase.rpc("delete_owner_repayment", { p_id: id });
  afterMoneyChange();
  redirect(`/sales/pnl?paidback=${error ? "error" : "undone"}#owed`);
}

/**
 * Owner: mark owner money to be paid back or kept in the shop: kind = batch_payment (owner's money for a batch) or
 * capital, id, pay_back "1" / "0". The database refuses an investment, and a mark that would leave more paid back than
 * the owner lent.
 */
export async function setOwnerMoneyMark(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const kind = text(fd, "kind", 20);
  const id = text(fd, "id", 40);
  if ((kind !== "batch_payment" && kind !== "capital") || !UUID_RE.test(id)) return { error: "That entry no longer exists." };
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const { error } = await staff.supabase.rpc("set_owner_money_mark", { p_kind: kind, p_id: id, p_pay_back: payBackField(fd) ?? true });
  if (error) return { error: friendlyError(error as DbError) };
  afterMoneyChange();
  revalidatePath("/restock", "layout");
  redirect("/sales/pnl?view=balance&capital=marked#capital");
}

/** Owners and managers: money taken out of GCash, Maya or the bank as cash for the drawer, with the fee it cost. */
export async function moveToCash(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const from = text(fd, "from", 10);
  if (!isNonCash(from)) return { error: "Pick where the money came from: GCash, Maya or Bank.", field: "from" };
  const amount = cents(fd);
  if (amount === null || amount <= 0 || amount > 100_000_000) return { error: "Enter the amount moved to cash, e.g. 500.", field: "amount" };
  const feeRaw = text(fd, "fee", 20);
  const fee = feeRaw === "" ? 0 : toCents(feeRaw);
  if (fee === null || fee < 0 || fee > 100_000_000) return { error: "Enter the fee, e.g. 13.80, or 0.", field: "fee" };
  const day = recentDay(fd, "moved_on", 7);
  if (!day.ok) return { error: day.error, field: "moved_on" };
  const { error } = await staff.supabase.rpc("move_to_cash", {
    p_from: from,
    p_amount_cents: amount,
    p_fee_cents: fee,
    p_on: day.day,
    p_note: text(fd, "note"),
  });
  if (error) return { error: friendlyError(error as DbError), field: "amount" };
  afterMoneyChange();
  redirect(`/sales/pnl?moved=${from}#register`);
}

/** Owners and managers: undo a move to cash (its fee expense goes too). */
export async function deleteCashMove(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const staff = await manager();
  if ("error" in staff || !UUID_RE.test(id)) redirect("/sales/pnl?moved=error#register");
  const { error } = await staff.supabase.rpc("delete_cash_move", { p_id: id });
  afterMoneyChange();
  redirect(`/sales/pnl?moved=${error ? "error" : "undone"}#register`);
}

const COUNT_EXAMPLE: Record<string, string> = {
  register: "Enter what you counted in the drawer, e.g. 1500, or 0.",
  gcash: "Enter what GCash shows, e.g. 690, or 0.",
  maya: "Enter what Maya shows, e.g. 690, or 0.",
  bank: "Enter what the bank shows, e.g. 690, or 0.",
};

/**
 * A count, made now: the drawer (owners and managers; a check only) or GCash, Maya or the bank (the owner; it sets that
 * place). Back to Money with what the count found: ?counted=<place>&diff=<counted − records>&exp=<records>, and
 * &kind=opening for a place's first count.
 */
export async function countMoney(_prev: RestockFormState, fd: FormData): Promise<RestockFormState> {
  const staff = await manager();
  if ("error" in staff) return { error: staff.error };
  const place = text(fd, "place", 10);
  if (!isPlace(place)) return { error: "Pick what you counted: the register, GCash, Maya or the bank." };
  const counted = cents(fd, "counted");
  if (counted === null || counted < 0 || counted > 100_000_000_000) return { error: COUNT_EXAMPLE[place], field: "counted" };
  const { data, error } = await staff.supabase.rpc("count_money", { p_place: place, p_counted_cents: counted, p_note: text(fd, "note") });
  if (error) return { error: friendlyError(error as DbError), field: "counted" };
  const r = (data ?? {}) as { kind?: string; expected_cents?: number; difference_cents?: number };
  const q = new URLSearchParams({ counted: place });
  if (Number.isFinite(Number(r.difference_cents))) q.set("diff", String(Math.round(Number(r.difference_cents))));
  if (Number.isFinite(Number(r.expected_cents))) q.set("exp", String(Math.round(Number(r.expected_cents))));
  if (r.kind === "opening") q.set("kind", "opening");
  afterMoneyChange();
  redirect(`/sales/pnl?${q.toString()}#register`);
}

/** Undo a count: the register's (owners and managers) or a non-cash place's (the owner). */
export async function deleteCount(fd: FormData): Promise<void> {
  const id = String(fd.get("id") ?? "");
  const staff = await manager();
  if ("error" in staff || !UUID_RE.test(id)) redirect("/sales/pnl?counted=error#register");
  const { error } = await staff.supabase.rpc("delete_money_count", { p_id: id });
  afterMoneyChange();
  redirect(`/sales/pnl?counted=${error ? "error" : "undone"}#register`);
}
