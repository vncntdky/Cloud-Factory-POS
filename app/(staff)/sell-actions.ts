"use server";

// The register's one write: complete a sale through public.complete_sale, which prices the cart
// from the database, checks stock and the pieces reserved for other customers, the age check and the
// staff discount limit, takes the stock off and returns the sale number. The register sends product ids
// and quantities, and for a reseller sale (owner or manager) each item's price; the database checks every rule.
// "Not paid yet" (unpaid) needs the buyer's name; the total then shows on Owed. A reseller sale is never
// Not paid yet: it is paid at checkout.
// Selling reservations goes through public.sell_reservations instead: the same sale, and it closes them with it.
import { revalidatePath } from "next/cache";
import { requireActiveStaff } from "@/lib/auth";
import { friendlyError } from "@/lib/db-errors";
import { SALE_METHODS, type SaleMethod } from "@/lib/format";
import { isUuid } from "@/lib/ids";

export type SaleInput = {
  clientRef: string;
  /** priceCents: the reseller price each, sent only for a reseller sale. */
  items: { productId: string; quantity: number; priceCents?: number }[];
  discountCents: number;
  method: SaleMethod;
  tenderedCents: number | null;
  reference: string;
  ageVerified: boolean;
  /** Optional, except for unpaid sales. */
  customerName: string;
  /** The reservations being sold, all of one customer: they close with this sale. */
  reservationIds?: string[];
  /** Sell anyway (owners and managers): pieces that may come off other customers' reservations, as the register showed. */
  takeReserved?: { reservationId: string; pieces: number }[];
  /** Reseller price (owners and managers): each item carries its price, no discount, the reseller's name, paid now. */
  reseller?: boolean;
};

export type SaleResult =
  | {
      ok: true;
      id: string;
      saleNumber: number;
      totalCents: number;
      changeCents: number | null;
      balanceCents: number;
      /** How it was paid, and whether it is a reseller sale, as saved: a retried tap shows what was really saved. */
      method: SaleMethod;
      reseller: boolean;
    }
  | { ok: false; error: string };

export async function completeSale(input: SaleInput): Promise<SaleResult> {
  if (!isUuid(input.clientRef)) return { ok: false, error: "Something went wrong. Please try again." };
  if (!Array.isArray(input.items) || input.items.length === 0) return { ok: false, error: "Add at least one item." };
  if (input.items.length > 200) return { ok: false, error: "That's too many lines for one sale." };
  for (const it of input.items) {
    if (!isUuid(it.productId) || !Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 1000) {
      return { ok: false, error: "Each quantity must be between 1 and 1,000." };
    }
  }
  if (!SALE_METHODS.includes(input.method)) return { ok: false, error: "Pick how the customer paid." };
  if (!Number.isInteger(input.discountCents) || input.discountCents < 0) {
    return { ok: false, error: "The discount can't be negative." };
  }
  if (input.tenderedCents !== null && (!Number.isInteger(input.tenderedCents) || input.tenderedCents < 0)) {
    return { ok: false, error: "Enter the cash received." };
  }
  const buyer = typeof input.customerName === "string" ? input.customerName.trim().replace(/\s+/g, " ") : "";
  if (buyer.length > 80) return { ok: false, error: "Keep the buyer's name to 80 characters." };
  const reseller = input.reseller === true;
  if (reseller) {
    for (const it of input.items) {
      const c = it.priceCents;
      if (typeof c !== "number" || !Number.isInteger(c) || c < 100 || c > 100_000_000) {
        return { ok: false, error: "Type the reseller price for each item." };
      }
    }
    if (!buyer) return { ok: false, error: "Add the reseller's name." };
    if (input.discountCents !== 0) return { ok: false, error: "No discount on a reseller sale: type the lower price instead." };
    if (input.method === "unpaid") return { ok: false, error: "A reseller pays at checkout: pick how they paid." };
  }
  if (input.method === "unpaid" && !buyer) return { ok: false, error: "Add the buyer's name so you know who to collect from." };
  const reservations = input.reservationIds ?? [];
  if (!Array.isArray(reservations) || !reservations.every(isUuid)) {
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  const take = input.takeReserved ?? [];
  if (!Array.isArray(take) || !take.every((t) => isUuid(t.reservationId) && Number.isInteger(t.pieces) && t.pieces > 0)) {
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  if (!input.ageVerified) return { ok: false, error: "Check the customer's ID first." };

  let staff;
  try {
    staff = await requireActiveStaff();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Sign in again." };
  }

  const p = {
    client_ref: input.clientRef,
    items: input.items.map((i) => ({
      product_id: i.productId,
      quantity: i.quantity,
      ...(reseller ? { price_cents: i.priceCents } : {}),
    })),
    discount_cents: input.discountCents,
    payment_method: input.method,
    tendered_cents: input.method === "cash" ? input.tenderedCents : null,
    reference: input.method === "cash" || input.method === "unpaid" ? "" : input.reference.trim().slice(0, 60),
    age_verified: input.ageVerified,
    customer_name: buyer,
    reseller,
    ...(take.length > 0 ? { take_reserved: Object.fromEntries(take.map((t) => [t.reservationId, t.pieces])) } : {}),
  };
  const { data, error } = await (reservations.length > 0
    ? staff.supabase.rpc("sell_reservations", { p, p_reservations: reservations })
    : staff.supabase.rpc("complete_sale", { p }));
  if (error) {
    // Refused, often because another phone sold or reserved the pieces after Sell was opened here: this answer brings the
    // register fresh counts. Not when the database couldn't be reached (no code): the page wouldn't load either.
    if (error.code) for (const sell of ["/sell", "/"]) revalidatePath(sell);
    return { ok: false, error: friendlyError(error) };
  }

  const r = data as {
    id: string;
    sale_number: number;
    total_cents: number;
    change_cents: number | null;
    balance_cents?: number;
    reseller?: boolean;
    /** The same tap sent again (the first answer was lost): the sale already made, whatever this one asked for. */
    repeat?: boolean;
  };
  let method = input.method;
  if (r.repeat) {
    const { data: saved } = await staff.supabase.from("sales").select("payment_method").eq("id", r.id).maybeSingle();
    if (saved) method = (saved as { payment_method: SaleMethod }).payment_method;
  }
  // Stock counts on the register, today's sales, Home and Owed all change.
  revalidatePath("/", "layout");
  return {
    ok: true,
    id: r.id,
    saleNumber: r.sale_number,
    totalCents: r.total_cents,
    changeCents: r.change_cents,
    balanceCents: r.balance_cents ?? 0,
    method,
    reseller: r.reseller ?? false,
  };
}
