// Finance: the statements behind Sales → Finance, from finance_report (supabase/migrations/…_finance.sql; owed to the
// owner and the money places from …_owner_pay_back_and_gcash.sql).
// The database returns running totals at the end of the day before the period and at its last day;
// a period's figures are the difference, the balance is the end. Amounts in centavos.
import { addDays } from "@/lib/time";
import { NON_CASH, type NonCash } from "@/lib/wallets";

export type FinTotals = {
  gross: number;
  discounts: number;
  net: number;
  sales: number;
  collected: number;
  collected_by_method: Record<string, number>;
  cogs: number;
  cogs_uncosted: number;
  count_diffs: number;
  opex: number;
  opex_by_category: Record<string, number>;
  tax_paid: number;
  tax_rate_bp: number;
  /** Stock from before batches, paid from the till the day it came in. */
  loose_goods: number;
  /** Every batch's cost in full (goods + restocking fees), from the day it was ordered. */
  ordered: number;
  /** The same, from the day it arrived. */
  arrived: number;
  /** Paid to suppliers, by whose money. */
  paid_company: number;
  paid_owner: number;
  paid_investment: number;
  /** What each batch still owes its supplier, added up / what was paid more than batches cost. */
  suppliers_owed: number;
  suppliers_ahead: number;
  /** Capital put in: all of it, to be paid back or kept in. */
  capital_cash: number;
  distributions: number;
  /** Owner money marked to be paid back, by its day (owner stock payments and capital). Absent in older reports. */
  owner_lent?: number;
  /** Paid back to the owner. Absent in older reports. */
  owner_repaid?: number;
  /** Reseller orders (12 Dec): already inside sales, net and cogs. Absent in older reports. */
  reseller_orders?: number;
  reseller_pieces?: number;
  reseller_net?: number;
  reseller_cogs?: number;
  // derived
  tax: number;
  net_profit: number;
  cash: number;
  receivables: number;
  inventory: number;
  /** Ordered, not arrived yet, at cost. */
  on_the_way: number;
  /** Ordered or received, not paid yet (negative = paid ahead). */
  owed_suppliers: number;
  /** Kept in the shop: capital put in and owner stock not to be paid back, plus investment. */
  capital: number;
  /** Owner money to be paid back, less pay-backs: a debt on Balance. Absent in older reports. */
  owed_owner?: number;
  tax_payable: number;
  retained: number;
};

/**
 * What the Register (the drawer) should hold today: Finance's cash less the money outside the drawer (GCash, Maya, the
 * Bank, each from its own last count). The money keys are the Register's own and add up to expected: cash received in
 * cash, capital put into Cash, stock, expenses, tax and payouts paid from Cash, pay-backs from Cash, moves to cash, and
 * count_adjust (what the non-cash counts found short or over). elsewhere and payment_fees are for notes only. Older
 * reports lack the newer keys, so every one is optional except expected.
 */
export type RegisterNow = {
  cash_received?: number;
  capital_cash?: number;
  /** Paid for stock from the company fund from Cash (suppliers, restocking fees), and loose goods. */
  stock?: number;
  /** Operating expenses paid from Cash. */
  expenses?: number;
  payment_fees?: number;
  tax_paid?: number;
  distributions?: number;
  /** Paid back to the owner from Cash. */
  repaid?: number;
  /** Moved to cash from GCash, Maya or the Bank. */
  moved_in?: number;
  /** Non-cash money by the records less by the counts: what the counts found short (+) or over (−). */
  count_adjust?: number;
  /** Money received by GCash, Maya, card or bank transfer since opening (notes only). */
  elsewhere?: number;
  elsewhere_by_method?: Record<string, number>;
  expected: number;
};

/** A count: what was counted, what the records said just before, when; the first count of a place is the opening. */
export type MoneyCount = { cents: number; expected_cents: number; on: string; at: string; kind?: "opening" | "count" };

/** One place outside the drawer (GCash, Maya, Bank): its balance from its last count and what moved since. */
export type WalletPlace = {
  cents: number;
  counted: MoneyCount | null;
  in_cents: number;
  in_by_method: Record<string, number>;
  out_cents: number;
  /** Moved to cash since the last count (with the fee, which is under out_cents as an expense). */
  moved_cents: number;
  /** The place has ever had a record or a count. */
  used: boolean;
};

/** finance_now's wallets: the non-cash places, their total and the last register count. */
export type WalletsNow = {
  places: { gcash: WalletPlace; maya?: WalletPlace; bank?: WalletPlace };
  noncash_cents: number;
  register_count: MoneyCount | null;
};

export type FinanceNow = {
  cash: number;
  retained: number;
  tax_reserve: number;
  /** What is still owed to suppliers: held back like the tax. */
  supplier_reserve?: number;
  inventory_reserve: number;
  spare_cash: number;
  safe_to_distribute: number;
  register?: RegisterNow;
  // Owed to the owner (absent in older reports): tax → suppliers → inventory reserve → owed to the owner → payouts.
  /** Owner money to be paid back, less pay-backs. */
  owed_owner?: number;
  /** Cash after tax, suppliers and the inventory reserve. */
  after_reserves?: number;
  /** The lower of owed_owner and after_reserves (at least 0); 0 while Finance asks for the next reserve. */
  can_pay_back?: number;
  /** Finance is asking for the next inventory reserve. */
  reserve_due?: boolean;
  wallets?: WalletsNow;
};

export type FinanceReport = {
  from: string;
  to: string;
  start: FinTotals;
  end: FinTotals;
  now: FinanceNow;
  first_day: string | null;
  receivables: { sale_id: string; customer_name: string | null; cents: number; days: number }[];
  /** Batches on the way or not fully paid, today. */
  suppliers?: {
    batch_id: string;
    batch_no: number;
    cost_cents: number;
    paid_cents: number;
    owed_cents: number;
    on_the_way: boolean;
    ordered_on: string;
    received_on: string | null;
  }[];
};

const n = (v: unknown) => Number(v ?? 0);

function diffMap(a: Record<string, number>, b: Record<string, number>) {
  const out: Record<string, number> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const v = n(b[k]) - n(a[k]);
    if (v !== 0) out[k] = v;
  }
  return out;
}

/** The period's profit and loss (accrual: counted when sold). */
export function profitAndLoss(r: FinanceReport) {
  const d = (k: keyof FinTotals) => n(r.end[k]) - n(r.start[k]);
  const net = d("net");
  const cogs = d("cogs");
  const grossProfit = net - cogs;
  const opexBy = diffMap(r.start.opex_by_category ?? {}, r.end.opex_by_category ?? {});
  const opex = d("opex");
  const countDiffs = d("count_diffs");
  const operating = grossProfit + countDiffs - opex;
  const tax = d("tax");
  const netProfit = d("net_profit");
  const pct = (x: number) => (net > 0 ? x / net : null);
  // Reseller orders: a part of net and cogs above, shown on their own.
  const resellerNet = d("reseller_net");
  const resellerCogs = d("reseller_cogs");
  const resellerProfit = resellerNet - resellerCogs;
  return {
    gross: d("gross"),
    discounts: d("discounts"),
    net,
    sales: d("sales"),
    cogs,
    cogsUncosted: d("cogs_uncosted"),
    grossProfit,
    grossMargin: pct(grossProfit),
    opexBy,
    opex,
    countDiffs,
    operating,
    operatingMargin: pct(operating),
    tax,
    taxRate: n(r.end.tax_rate_bp) / 10000,
    netProfit,
    netMargin: pct(netProfit),
    resellerOrders: d("reseller_orders"),
    resellerPieces: d("reseller_pieces"),
    resellerNet,
    resellerCogs,
    resellerProfit,
    resellerMargin: resellerNet > 0 ? resellerProfit / resellerNet : null,
  };
}

/** The period's cash flow (cash: counted when money moves). Opening + each line = closing. */
export function cashFlow(r: FinanceReport) {
  const d = (k: keyof FinTotals) => n(r.end[k]) - n(r.start[k]);
  return {
    opening: n(r.start.cash),
    capitalCash: d("capital_cash"),
    receipts: d("collected"),
    receiptsBy: diffMap(r.start.collected_by_method ?? {}, r.end.collected_by_method ?? {}),
    /** Paid to suppliers from the company fund (goods and restocking fees), and stock from before batches. */
    stockPaid: d("paid_company") + d("loose_goods"),
    /** Paid to suppliers with the owners' money or an investment: not cash, shown for the record. */
    stockPaidByOwners: d("paid_owner") + d("paid_investment"),
    opex: d("opex"),
    taxPaid: d("tax_paid"),
    distributions: d("distributions"),
    /** Paid back to the owner: not an expense and not a payout. */
    repaid: d("owner_repaid"),
    closing: n(r.end.cash),
  };
}

/** What the business holds at the end of the period. Assets = owed + owners' share. */
export function balance(r: FinanceReport) {
  const e = r.end;
  // Owed to suppliers is each batch's own debt; a batch paid ahead is an asset, not netted against it.
  const assets = n(e.cash) + n(e.receivables) + n(e.inventory) + n(e.on_the_way) + n(e.suppliers_ahead);
  return {
    cash: n(e.cash),
    receivables: n(e.receivables),
    inventory: n(e.inventory),
    onTheWay: n(e.on_the_way),
    paidAhead: n(e.suppliers_ahead),
    assets,
    taxPayable: n(e.tax_payable),
    owedSuppliers: n(e.suppliers_owed),
    /** Owner money to be paid back, less pay-backs. */
    owedOwner: n(e.owed_owner),
    ownerLent: n(e.owner_lent),
    ownerRepaid: n(e.owner_repaid),
    /** Kept in the shop (owner money not to be paid back, and investment). */
    capital: n(e.capital),
    /** All owner money put in: capital entries, and stock the owners paid the supplier for. */
    capitalCash: n(e.capital_cash),
    capitalStock: n(e.paid_owner) + n(e.paid_investment),
    profitEarned: n(e.net_profit),
    distributions: n(e.distributions),
    retained: n(e.retained),
    ownersShare: n(e.capital) + n(e.retained),
  };
}

/** A place outside the drawer as Where the money is shows it. */
export type PlaceRow = { id: NonCash; place: WalletPlace };

const EMPTY_PLACE: WalletPlace = { cents: 0, counted: null, in_cents: 0, in_by_method: {}, out_cents: 0, moved_cents: 0, used: false };

/**
 * Where the money is, today: the Register (what the drawer should hold), the places outside it that are in use (GCash
 * always, Maya and the Bank once used) and those not used yet, the money outside the drawer and the last register count.
 * A report from before the money places has no wallets: everything outside the drawer then shows as GCash, not counted.
 */
export function moneyPlaces(now: FinanceNow) {
  const cash = n(now.cash);
  const w = now.wallets;
  if (!w) {
    const register = now.register ? n(now.register.expected) : cash;
    const by = Object.fromEntries(Object.entries(now.register?.elsewhere_by_method ?? {}).filter(([, v]) => n(v) !== 0));
    const gcash: WalletPlace = { ...EMPTY_PLACE, cents: cash - register, in_cents: n(now.register?.elsewhere), in_by_method: by, used: true };
    return { register, cash, noncash: cash - register, rows: [{ id: "gcash", place: gcash }] as PlaceRow[], unused: ["maya", "bank"] as NonCash[], registerCount: null as MoneyCount | null };
  }
  const rows: PlaceRow[] = [];
  const unused: NonCash[] = [];
  for (const id of NON_CASH) {
    const place = w.places[id];
    if (id === "gcash" || place?.used) rows.push({ id, place: { ...EMPTY_PLACE, ...(place ?? {}) } });
    else unused.push(id);
  }
  const noncash = n(w.noncash_cents);
  const register = now.register ? n(now.register.expected) : cash - noncash;
  return { register, cash, noncash, rows, unused, registerCount: w.register_count ?? null };
}

/** What each place holds in the records today (cash = the Register): for the "holds only ₱X" hints on the forms. */
export function placeBalances(now: FinanceNow): Partial<Record<"cash" | NonCash, number>> {
  const m = moneyPlaces(now);
  const out: Partial<Record<"cash" | NonCash, number>> = { cash: m.register };
  for (const r of m.rows) out[r.id] = n(r.place.cents);
  for (const id of m.unused) out[id] = 0;
  return out;
}

export function receivablesAging(r: FinanceReport) {
  const buckets = [
    { label: "0–7 days", min: 0, max: 7 },
    { label: "8–30 days", min: 8, max: 30 },
    { label: "Over 30 days", min: 31, max: Infinity },
  ];
  return buckets.map((b) => {
    const items = r.receivables.filter((x) => x.days >= b.min && x.days <= b.max);
    return { ...b, items, cents: items.reduce((s, x) => s + n(x.cents), 0) };
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Periods to pick from: since opening, then each month (newest first). */
export function periodOptions(firstDay: string | null, today: string) {
  const opts = [{ value: "all", label: "Since opening" }];
  if (!firstDay) return opts;
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const fy = Number(firstDay.slice(0, 4));
  const fm = Number(firstDay.slice(5, 7));
  while (y > fy || (y === fy && m >= fm)) {
    opts.push({ value: `${y}-${String(m).padStart(2, "0")}`, label: `${MONTHS[m - 1]} ${y}` });
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return opts;
}

/** The dates a period covers. A month that isn't over yet ends today. */
export function periodRange(value: string | undefined, firstDay: string | null, today: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  if (m) {
    const from = `${m[1]}-${m[2]}-01`;
    const next = Number(m[2]) === 12 ? `${Number(m[1]) + 1}-01-01` : `${m[1]}-${String(Number(m[2]) + 1).padStart(2, "0")}-01`;
    const last = addDays(next, -1);
    const to = last > today ? today : last;
    if (from <= today) return { value: value as string, from, to, label: `${MONTHS[Number(m[2]) - 1]} ${m[1]}` };
  }
  const from = firstDay && firstDay <= today ? firstDay : today;
  return { value: "all", from, to: today, label: "Since opening" };
}

export { day as formatDay };
