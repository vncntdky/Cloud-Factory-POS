// Stand-in for the Supabase APIs the Restock tab uses, with a 10-flavour pod shop.
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const USER_ID = "aaaaaaaa-1111-4111-8111-000000000001";
const role = process.env.ROLE || "owner";
const USER = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "owner@test.local", app_metadata: {}, user_metadata: {} };
const day = 86400000;
const ago = (d) => new Date(Date.now() - d * day).toISOString();

const flavours = ["Mint", "Mango", "Grape", "Lychee", "Watermelon", "Blueberry", "Strawberry", "Cola", "Peach", "Banana"];
// sold in last 28 days (stocked 11 days ago), on hand
const stats = [[22, 4], [15, 9], [9, 12], [6, 2], [3, 20], [0, 6], [11, 0], [5, 25], [2, 18], [0, 3]];
const products = flavours.map((f, i) => ({
  id: `00000000-0000-4000-8000-0000000000${String(i + 10)}`,
  brand: "XBLACK",
  name: "MAX Pods",
  variant: f,
  on_hand: stats[i][1],
  reorder_at: 5,
  category_id: i < 6 ? "c0000000-0000-4000-8000-00000000000a" : "c0000000-0000-4000-8000-00000000000b",
  photo_path: null,
  active: true,
  price_cents: 35000,
  barcode: null,
}));
const settings = { business_name: "Cloud Factory", restock_lead_days: 7, restock_buffer_days: 3, restock_cover_days: 14 };
const baseCategories = [{ id: "c0000000-0000-4000-8000-00000000000a", name: "TRANSPARENT V2 PODS" }, { id: "c0000000-0000-4000-8000-00000000000b", name: "Black TEO" }];
const extraCategories = []; // made by import_products
const batches = [{ id: "bbbbbbbb-0000-4000-8000-000000000001", batch_no: 1, supplier: "Cloud Supply", received_on: new Date(Date.now() - 5 * day).toISOString().slice(0, 10), note: null, created_at: ago(5), shipping_cents: 50000, tax_cents: 12000, mooe_cents: 8000, other_cents: 0, other_label: null }];
const batchRows = [];
products.forEach((p, i) => {
  // Before batches: 3 opening pieces each, mostly sold (all sold with SOLDOUT=1).
  const soldOld = process.env.SOLDOUT ? 3 : Math.min(3, stats[i][0]);
  batchRows.push({ batch_id: null, product_id: p.id, received: 3, sold: soldOld, sales_cents: soldOld * 35000, cost_cents: soldOld * 21000, uncosted: 0, owed_cents: 0, received_cost_cents: 3 * 21000, received_uncosted: 0, adjusted: 0, first_in: ago(11), first_sold_at: soldOld ? ago(10) : null, last_sold_at: soldOld ? ago(6) : null });
  if (i < 6) {
    const rec = 20;
    const sold = Math.min(rec, Math.max(0, stats[i][0] - 3));
    batchRows.push({ batch_id: batches[0].id, product_id: p.id, received: rec, sold, sales_cents: sold * 34000, cost_cents: sold * 21000, uncosted: 0, owed_cents: i === 0 ? 68000 : 0, received_cost_cents: rec * 21000, received_uncosted: 0, adjusted: i === 3 ? -2 : 0, first_in: ago(5), first_sold_at: sold ? ago(5) : null, last_sold_at: sold ? ago(1) : null });
  }
});
const log = [];
// review_risk calls (Risks, owner), shown by /__log.
const reviews = [];
// A report's answer put in place by a suite (POST /__answer {fn, answer}, {fn, fail: true} or {fn, hang: true}, never
// answered; {fn} alone puts the usual one back): the app asks for its reports on the server, so a suite can't swap them in
// the browser.
const answers = new Map();
// Orders (batch_order_lines) and payments to suppliers (batch_payments). ORDER=1 adds an order on the way.
const orderLines = [];
const payments = [];
const reservations = [];
const releases = [];
const setAsides = [];
const capital = [];
// Owed to the owner and where the money is (supabase/migrations/20261208000000_owner_pay_back_and_gcash.sql): pay-backs
// to the owner, moves to cash (the fee is a Payment fees expense paid from that place) and counts of the register, GCash,
// Maya and the bank. Every money record says its place (wallet): cash (the register), gcash, maya or bank.
const repayments = [];
const cashMoves = [];
const counts = [];
let taxBp = 300;
let taxSaved = false; // the owner saved a rate (set_tax_rate)
const PLACES = ["gcash", "maya", "bank"];
const METHOD_WALLET = { cash: "cash", gcash: "gcash", maya: "maya", card: "bank", bank_transfer: "bank" };
const fm = (c) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const placeWord = (w) => (w === "gcash" ? "GCash" : w === "maya" ? "Maya" : "The bank");
const sum = (list, f = (x) => x.amount_cents) => list.reduce((n, x) => n + f(x), 0);
// Owner money to be paid back (lent) and paid back, by a day (default: all of it). Only payments Finance counts here
// (the mock's own batches, and OWED=1's Batch 1 payment) and capital.
const lentBy = (d = "9999") =>
  sum(payments.filter((x) => x.pay_back && x.paid_on <= d && (x.seed || batches.some((b) => b.mock && b.id === x.batch_id))))
  + sum(capital.filter((c) => c.pay_back && c.put_in_on <= d));
const repaidBy = (d = "9999") => sum(repayments.filter((x) => x.paid_on <= d));
function finTotals(upto) {
  // FIN=batches: Profit & loss worked out from the same rows as the batch statements, as the
  // database does, so the batches tie out to it. Default: a live-like shop with its own totals
  // (Batch 1 paid by the owners 4,800, Batch 2 from the fund 4,950 + 244 fees).
  if (upto !== "before" && process.env.FIN === "batches") {
    const st = batchStatements();
    const sum = (f) => st.reduce((n, r) => n + f(r), 0);
    const opexRows = expenses.filter((e) => e.category !== "tax");
    const byCat = {};
    for (const e of opexRows) byCat[e.category] = (byCat[e.category] || 0) + e.amount_cents;
    const net = sum((r) => r.net_cents), owed = sum((r) => r.owed_cents);
    return { gross: sum((r) => r.gross_cents), discounts: sum((r) => r.discount_cents), net, sales: 63, collected: net - owed, collected_by_method: { cash: net - owed }, cogs: sum((r) => r.cogs_goods_cents + r.cogs_fees_cents), cogs_uncosted: 0, count_diffs: sum((r) => r.count_diffs_cents), opex: opexRows.reduce((s, e) => s + e.amount_cents, 0), opex_by_category: byCat, tax_paid: 0, tax_rate_bp: taxBp, loose_goods: 0, ordered: sum((r) => r.goods_cents + r.fees_cents), arrived: sum((r) => r.goods_cents + r.fees_cents), paid_company: sum((r) => r.goods_cents + r.fees_cents), paid_owner: 0, paid_investment: 0, capital_cash: 0, distributions: 0, owner_lent: 0, owner_repaid: 0 };
  }
  if (upto === "before") return { gross: 0, discounts: 0, net: 0, sales: 0, collected: 0, collected_by_method: {}, cogs: 0, cogs_uncosted: 0, count_diffs: 0, opex: 0, opex_by_category: {}, tax_paid: 0, tax_rate_bp: taxBp, loose_goods: 0, ordered: 0, arrived: 0, paid_company: 0, paid_owner: 0, paid_investment: 0, capital_cash: 0, distributions: 0, owner_lent: 0, owner_repaid: 0 };
  const capCash = capital.reduce((s, c) => s + c.amount_cents, 0);
  const dist = releases.reduce((s, r) => s + r.amount_cents, 0);
  const added = expenses.filter((e) => e.category !== "tax");
  const byCat = { supplies: 30000, other: 64000 };
  for (const e of added) byCat[e.category] = (byCat[e.category] || 0) + e.amount_cents;
  // Orders and deliveries recorded in the mock: their cost from the order day, their payments by whose money.
  const made = batches.filter((b) => b.mock);
  const cost = (b) => batchCost(b);
  const pay = (src) => payments.filter((x) => made.some((b) => b.id === x.batch_id) && x.source === src).reduce((n, x) => n + x.amount_cents, 0);
  const ordered = made.reduce((n, b) => n + cost(b), 0);
  const arrived = made.filter((b) => b.received_on).reduce((n, b) => n + cost(b), 0);
  // OWED=1: ₱1,244 of Batch 1's cost was the owner's money, to be paid back (out of the company fund's ₱5,194).
  const seed = sum(payments.filter((x) => x.seed));
  return { gross: 960000, discounts: 0, net: 960000, sales: 24, collected: 832000, collected_by_method: { cash: 772000, gcash: 60000 }, cogs: 480000, cogs_uncosted: 0, count_diffs: 0, opex: 94000 + added.reduce((s, e) => s + e.amount_cents, 0), opex_by_category: byCat, tax_paid: 0, tax_rate_bp: taxBp,
    loose_goods: 0, ordered: 999400 + ordered, arrived: 999400 + arrived, paid_company: 519400 - seed + pay("company"), paid_owner: 480000 + seed + pay("owner"), paid_investment: pay("investment"), capital_cash: capCash, distributions: dist,
    owner_lent: lentBy(), owner_repaid: repaidBy() };
}
function finDerive(t) {
  const tax = Math.round((t.net * t.tax_rate_bp) / 10000);
  const owners = t.paid_owner + t.paid_investment;
  const lent = t.owner_lent ?? 0, repaid = t.owner_repaid ?? 0;
  return { ...t, tax, net_profit: t.net - t.cogs + t.count_diffs - t.opex - tax, cash: t.capital_cash + t.collected - t.paid_company - t.loose_goods - t.opex - t.tax_paid - t.distributions - repaid, receivables: t.net - t.collected,
    inventory: t.arrived + t.loose_goods - t.cogs + t.count_diffs, on_the_way: t.ordered - t.arrived, owed_suppliers: t.ordered - t.paid_company - owners,
    suppliers_owed: t.suppliers_owed ?? Math.max(0, t.ordered - t.paid_company - owners), suppliers_ahead: t.suppliers_ahead ?? Math.max(0, -(t.ordered - t.paid_company - owners)),
    capital: t.capital_cash + owners - lent, owed_owner: lent - repaid, tax_payable: tax - t.tax_paid, retained: t.net - t.cogs + t.count_diffs - t.opex - tax - t.distributions };
}
// The order of money: tax → suppliers → the inventory reserve → owed to the owner → payouts (payout_limits).
// RESERVE_DUE=1: Finance asks for the next reserve until one is kept in this run (the mock's stand-in for
// reserve_decision_due_at; company_funds' needs_decision stays as it was).
function payoutLimits(end, kept) {
  const due = process.env.RESERVE_DUE === "1" && setAsides.length === 0;
  const tax = Math.max(0, end.tax_payable), sup = end.suppliers_owed, owed = end.owed_owner ?? 0;
  const after = end.cash - tax - sup - kept;
  return { tax_reserve: tax, supplier_reserve: sup, inventory_reserve: kept, reserve_due: due, owed_owner: owed, after_reserves: after,
    can_pay_back: due ? 0 : Math.max(0, Math.min(owed, after)), spare_cash: after - owed, safe: owed > 0 ? 0 : Math.max(0, Math.min(end.retained, after)) };
}
// Every money record by place, as wallet_moves: {place, k, d (day), t (entered), cents (+ in, − out), dir (in | out | move)}.
// The mock's base money (sales, Batch 1's stock, the base expenses) is in the register, except the GCash receipts.
function walletMoves(end) {
  const made = (id) => batches.some((b) => b.mock && b.id === id);
  const baseDay = new Date(Date.now() + 8 * 3600000 - day).toISOString().slice(0, 10);
  const out = [];
  for (const [m, c] of Object.entries(end.collected_by_method || {}))
    if (m !== "cash" && c) out.push({ place: METHOD_WALLET[m] || "gcash", k: m, d: baseDay, t: ago(1), cents: c, dir: "in" });
  for (const c of capital) out.push({ place: c.wallet || "cash", k: "capital", d: c.put_in_on, t: c.created_at, cents: c.amount_cents, dir: "in" });
  for (const x of payments.filter((x) => x.source === "company" && made(x.batch_id)))
    out.push({ place: x.wallet || "cash", k: "supplier", d: x.paid_on, t: x.created_at, cents: -x.amount_cents, dir: "out" });
  for (const e of expenses.filter((e) => e.category !== "tax"))
    out.push({ place: e.wallet || "cash", k: e.category === "fees" ? "fees" : "expense", d: e.spent_on, t: e.created_at, cents: -e.amount_cents, dir: "out" });
  for (const r of releases) out.push({ place: r.wallet || "cash", k: "payout", d: r.released_on, t: r.created_at, cents: -r.amount_cents, dir: "out" });
  for (const r of repayments) out.push({ place: r.wallet, k: "pay_back", d: r.paid_on, t: r.created_at, cents: -r.amount_cents, dir: "out" });
  for (const m of cashMoves) {
    out.push({ place: m.from_wallet, k: "move", d: m.moved_on, t: m.created_at, cents: -m.amount_cents, dir: "move" });
    out.push({ place: "cash", k: "move", d: m.moved_on, t: m.created_at, cents: m.amount_cents, dir: "move" });
  }
  return out;
}
const lastCount = (place) =>
  counts.filter((c) => c.place === place).sort((a, b) => b.counted_on.localeCompare(a.counted_on) || b.created_at.localeCompare(a.created_at))[0] ?? null;
const afterCount = (c, d, t) => !c || d > c.counted_on || (d === c.counted_on && t > c.created_at);
// GCash, Maya and the bank today, each from its own last count (wallet_now).
function walletsNow(end) {
  const mv = walletMoves(end);
  const places = {};
  for (const p of PLACES) {
    const c = lastCount(p);
    const af = mv.filter((m) => m.place === p && afterCount(c, m.d, m.t));
    const by = {};
    for (const m of af.filter((m) => m.dir === "in")) by[m.k] = (by[m.k] || 0) + m.cents;
    places[p] = { cents: (c ? c.counted_cents : 0) + sum(af, (m) => m.cents),
      counted: c ? { cents: c.counted_cents, expected_cents: c.expected_cents, on: c.counted_on, at: c.created_at, kind: c.kind } : null,
      in_cents: sum(af.filter((m) => m.dir === "in"), (m) => m.cents), in_by_method: Object.fromEntries(Object.entries(by).filter(([, v]) => v !== 0)),
      out_cents: -sum(af.filter((m) => m.dir === "out"), (m) => m.cents), moved_cents: -sum(af.filter((m) => m.dir === "move"), (m) => m.cents),
      used: !!c || mv.some((m) => m.place === p) };
  }
  const rc = lastCount("register");
  return { places, noncash_cents: sum(PLACES, (p) => places[p].cents),
    register_count: rc ? { cents: rc.counted_cents, expected_cents: rc.expected_cents, on: rc.counted_on, at: rc.created_at } : null, mv };
}
// finance_now: today's limits (the order of money), where the money is and what the register should hold.
function financeNow() {
  const end = finDerive(finTotals("end"));
  const kept = setAsides.length ? setAsides.at(-1).amount_cents : 0;
  const l = payoutLimits(end, kept);
  const { mv, ...wallets } = walletsNow(end);
  const cashOf = (k) => sum(mv.filter((m) => m.place === "cash" && k.includes(m.k)), (m) => m.cents);
  const nonCash = mv.filter((m) => m.place !== "cash");
  const elsewhere = Object.fromEntries(Object.entries(end.collected_by_method || {}).filter(([m, c]) => m !== "cash" && c));
  return { end, now: { cash: end.cash, retained: end.retained, tax_reserve: l.tax_reserve, supplier_reserve: l.supplier_reserve, inventory_reserve: l.inventory_reserve,
    spare_cash: l.spare_cash, safe_to_distribute: l.safe, owed_owner: l.owed_owner, after_reserves: l.after_reserves, can_pay_back: l.can_pay_back, reserve_due: l.reserve_due,
    wallets,
    register: { cash_received: end.collected_by_method.cash ?? 0, capital_cash: cashOf(["capital"]),
      // the base stock and expenses were paid from the register
      stock: end.paid_company + end.loose_goods + sum(nonCash.filter((m) => m.k === "supplier"), (m) => m.cents),
      expenses: end.opex + sum(nonCash.filter((m) => m.k === "expense" || m.k === "fees"), (m) => m.cents),
      tax_paid: end.tax_paid, distributions: -cashOf(["payout"]), repaid: -cashOf(["pay_back"]), moved_in: cashOf(["move"]),
      count_adjust: sum(nonCash, (m) => m.cents) - wallets.noncash_cents,
      payment_fees: -sum(nonCash.filter((m) => m.k === "fees"), (m) => m.cents),
      elsewhere: sum(Object.values(elsewhere), (c) => c), elsewhere_by_method: elsewhere,
      expected: end.cash - wallets.noncash_cents } } };
}
// home_today's payout, by the database's rule on the mock's own books (the order of money, with the next batch in full where the
// money set aside is; whole pesos, the batch up and the payout down), so Money's sum adds up and moves with what a suite
// records. The next batch (reserve_for) and the running costs stay the fixture's.
function payoutNow(p) {
  const { now } = financeNow();
  const f = p.reserve_for, kept = now.inventory_reserve;
  const hold = Math.ceil(Math.max(kept, f?.suggested_cents ?? 0, f?.min_cents ?? 0) / 100) * 100;
  const can = now.owed_owner > 0 ? 0 : Math.floor(Math.max(0, Math.min(now.retained, now.after_reserves + kept - hold)) / 100) * 100;
  const manager = Math.round((can * split.split_manager_parts) / (split.split_owner_parts + split.split_manager_parts));
  const last = releases[0];
  return { ...p, can_pay_out_cents: can, kept_for_batch_cents: hold, suggested_cents: can, hold_cents: hold, owner_cents: can - manager, manager_cents: manager,
    why: can > 0 ? null : now.owed_owner > 0 ? "owner_owed" : now.retained <= 0 ? "no_profit" : now.cash <= 0 ? "no_cash" : now.after_reserves + kept <= 0 ? "bills" : "next_batch",
    tax_cents: now.tax_reserve, suppliers_cents: now.supplier_reserve,
    safe_cents: now.safe_to_distribute, owed_owner_cents: now.owed_owner, can_pay_back_cents: now.can_pay_back, reserve_due: now.reserve_due, reserve_cents: kept,
    last_release: last ? { on: last.released_on, cents: last.amount_cents } : p.last_release,
    status: { ...p.status, reserve: !f ? "green" : kept < f.min_cents ? "red" : kept < Math.max(f.suggested_cents, f.min_cents) ? "amber" : "green" } };
}
// home_today's to-do lines: the fixture's, but the three that read the mock's own books follow them. "Set money aside" goes
// once the next batch's Suggested is set aside (Watch from its Minimum up); "Pay yourself back" is there while the owner is
// owed and there is money for it, where the database puts it: after the other lines, before the tax rate; "Confirm the tax
// rate" goes once the owner saves one (taxNow).
function toDoNow(lines, payout) {
  const list = lines.filter((t) => t.id !== "pay_owner" && !(t.id === "tax_rate" && taxSaved))
    .map((t) => (t.id === "set_aside" ? { ...t, status: payout.status.reserve, kept_cents: payout.reserve_cents } : t))
    .filter((t) => t.status !== "green");
  if (payout.can_pay_back_cents > 0) {
    const tax = list.findIndex((t) => t.id === "tax_rate");
    list.splice(tax < 0 ? list.length : tax, 0, { id: "pay_owner", status: "amber", cents: payout.can_pay_back_cents });
  }
  return [...list.filter((t) => t.status === "red"), ...list.filter((t) => t.status !== "red")];
}
// home_today's tax block: the fixture's (0%, not confirmed) until the owner saves a rate; then that rate, confirmed (0% is an
// answer too: no tax is due).
const taxNow = (t) => (taxSaved ? { ...t, rate_bp: taxBp, confirmed: true, status: "green" } : t);
// home_today when the plan has no range (PLAN=nomoney), as the database gives it: no batch to set money aside for, no
// order-by day, and only the to-do lines that don't come from the plan.
function noRange(h) {
  return { ...h, next_batch: h.next_batch && { ...h.next_batch, order_by: null, order_by_status: null, order_at_pods: null, pods_left: null },
    payout: { ...h.payout, reserve_for: null }, to_do: h.to_do.filter((t) => ["collect", "pay_owner", "tax_rate"].includes(t.id)) };
}
// Money out of GCash, Maya or the bank above what it holds in the records is refused (wallet_check). was: what the record
// being changed already takes out of that place after its last count.
function walletCheck(w, on, created, cents, was = 0) {
  if (!["cash", ...PLACES].includes(w)) return { code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" };
  if (w === "cash") return null;
  if (!afterCount(lastCount(w), on, created) || cents <= was) return null;
  const have = walletsNow(finDerive(finTotals("end"))).places[w].cents + was;
  if (cents > have)
    return { code: "22023", message: `${placeWord(w)} holds only ₱${fm(Math.max(have, 0))} in the records. If it really holds more, the owner counts it first (Money → Where the money is).` };
  return null;
}
// Never more paid back by a day than lent by that day (owner_debt_guard).
function debtGuard() {
  for (const d of [...new Set(repayments.map((x) => x.paid_on))].sort()) {
    const lent = lentBy(d), repaid = repaidBy(d);
    if (repaid > lent)
      return { code: "22023", message: `That would pay the owner back more than the owner lent by ${dayMon(d)}: lent ₱${fm(lent)}, paid back ₱${fm(repaid)}. Change the pay-back first.` };
  }
  return null;
}
// A payout above the limit, refused by its cause (payout_refuse).
function payoutRefuse(now, limit) {
  if (now.owed_owner > 0) {
    if (now.can_pay_back > 0) return { code: "22023", message: `Nothing can be paid out until the owner is paid back (₱${fm(now.can_pay_back)} can be paid back now)` };
    if (now.reserve_due) return { code: "22023", message: "Nothing can be paid out yet: set money aside for the next batch, then pay the owner back" };
    return { code: "22023", message: "Nothing can be paid out until the owner is paid back; no cash is left after tax, suppliers and the money set aside yet" };
  }
  return { code: "22023", message: `The app allows up to ₱${fm(Math.max(limit, 0))} (the lower of the profit kept and spare cash)` };
}
// A batch's cost in full: its pieces (ordered while on the way, received once here) + restocking fees.
function batchCost(b) {
  const fees = b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents;
  const goods = b.received_on
    ? batchRows.filter((r) => r.batch_id === b.id).reduce((n, r) => n + r.received_cost_cents, 0)
    : orderLines.filter((l) => l.batch_id === b.id).reduce((n, l) => n + l.qty * (l.unit_cost_cents ?? 0), 0);
  return goods + fees;
}
function paidOn(id) {
  return payments.filter((x) => x.batch_id === id).reduce((n, x) => n + x.amount_cents, 0);
}
const today8 = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const dayMon = (iso) => `${Number(iso.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(iso.slice(5, 7)) - 1]}`;
// A payment's place and pay-back mark, as batch_pay: the company fund's money says where it came from (left out: as it
// was, else Cash); the owner's money and an investment are Cash. The owner's money is to be paid back unless the owner
// says otherwise (left out: as it was, else yes); an investment never. Only the owner changes the mark from that, or
// changes a payment to or from an investment or from owner money kept in (a manager switches only between the company
// fund and owner money to be paid back). Returns {wallet, pay_back} or a refusal {code, message}.
function payMark(source, wallet, payBack, old) {
  if (wallet != null && !["cash", ...PLACES].includes(wallet)) return { code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" };
  const w = source !== "company" ? "cash" : wallet ?? (old?.source === "company" ? old.wallet : null) ?? "cash";
  if (source === "investment" && payBack) return { code: "22023", message: "An investment is always kept in the shop" };
  const def = source !== "owner" ? false : old?.source === "owner" ? !!old.pay_back : true;
  const back = source === "owner" ? payBack ?? def : false;
  const switched = old && source !== old.source
    && (source === "investment" || old.source === "investment" || (old.source === "owner" && !old.pay_back));
  if (role !== "owner" && (back !== def || switched))
    return { code: "42501", message: "Only the owner decides whether the owner's money is paid back" };
  return { wallet: w, pay_back: back };
}
// Paid with an order, a delivery or on pick-up: {amount_cents: number | "rest", source, wallet, pay_back}. Returns a
// refusal ({code, message}) or null.
function payNow(b, pay, on) {
  if (!pay) return null;
  const amount = pay.amount_cents === "rest" ? Math.max(0, batchCost(b) - paidOn(b.id)) : Number(pay.amount_cents || 0);
  if (amount <= 0) return null;
  const source = pay.source || "company";
  const m = payMark(source, pay.wallet || null, pay.pay_back === undefined || pay.pay_back === null || pay.pay_back === "" ? null : pay.pay_back === true || pay.pay_back === "true");
  if (m.code) return m;
  const created = new Date().toISOString();
  const bad = walletCheck(m.wallet, on, created, amount, 0);
  if (bad) return bad;
  payments.push({ id: crypto.randomUUID(), batch_id: b.id, amount_cents: amount, paid_on: on, source, note: null, created_at: created, wallet: m.wallet, pay_back: m.pay_back });
  return null;
}
const MINT = "00000000-0000-4000-8000-000000000010";
const LYCHEE = "00000000-0000-4000-8000-000000000013";
const B1 = "bbbbbbbb-0000-4000-8000-000000000001";
const movements = [
  { id: "dddddddd-1111-4111-8111-000000000001", product_id: MINT, kind: "opening", delta: 3, on_hand_after: 3, note: null, unit_cost_cents: 21000, created_at: ago(11), batch_id: null, sale: null, who: null },
  { id: "dddddddd-1111-4111-8111-000000000003", product_id: MINT, kind: "sale", delta: -19, on_hand_after: 4, note: null, unit_cost_cents: null, created_at: ago(1), batch_id: null, sale: { id: "55555555-0000-4000-8000-000000000001", sale_number: 3 }, who: null },
  { id: "dddddddd-1111-4111-8111-000000000002", product_id: MINT, kind: "restock", delta: 20, on_hand_after: 23, note: null, unit_cost_cents: 21000, created_at: ago(5), batch_id: B1, sale: null, who: null },
  { id: "dddddddd-1111-4111-8111-000000000004", product_id: LYCHEE, kind: "restock", delta: 20, on_hand_after: 23, note: null, unit_cost_cents: 21000, created_at: ago(5), batch_id: B1, sale: null, who: null },
  { id: "dddddddd-1111-4111-8111-000000000005", product_id: LYCHEE, kind: "count", delta: -2, on_hand_after: 2, note: null, unit_cost_cents: null, created_at: ago(2), batch_id: B1, sale: null, who: null },
];
// REPORT=1: a second batch, 2 days old and still selling, so the owner's batch report has two batches to compare.
// Its order and arrival days are Manila days (as the app and test-report.js count them), not UTC ones: from 16:00 to
// 24:00 UTC the UTC day is a day behind, and the "before it was ordered" date the suite types was not refused then.
// REPORT=3: also a third batch, received today with nothing sold yet, to compare with All batches.
const B2 = "bbbbbbbb-0000-4000-8000-000000000002";
const B3 = "bbbbbbbb-0000-4000-8000-000000000003";
if (process.env.REPORT === "3") {
  batches.push({ id: B3, batch_no: 3, supplier: null, received_on: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), note: null, created_at: ago(0), shipping_cents: 26400, tax_cents: 0, mooe_cents: 0, other_cents: 0, other_label: null });
  [0, 1, 2, 3].forEach((k) => {
    batchRows.push({ batch_id: B3, product_id: products[k].id, received: 6, sold: 0, sales_cents: 0, cost_cents: 0, uncosted: 0, owed_cents: 0, received_cost_cents: 6 * 21000, received_uncosted: 0, adjusted: 0, first_in: ago(0), first_sold_at: null, last_sold_at: null });
  });
}
if (process.env.REPORT === "1" || process.env.REPORT === "3") {
  batches.push({ id: B2, batch_no: 2, supplier: null, ordered_on: new Date(Date.now() + 8 * 3600000 - 4 * day).toISOString().slice(0, 10), received_on: new Date(Date.now() + 8 * 3600000 - 2 * day).toISOString().slice(0, 10), note: null, created_at: ago(2), shipping_cents: 24400, tax_cents: 0, mooe_cents: 0, other_cents: 0, other_label: null });
  [5, 3, 2, 1].forEach((sold, k) => {
    batchRows.push({ batch_id: B2, product_id: products[6 + k].id, received: 12, sold, sales_cents: sold * 35000, cost_cents: sold * 21000, uncosted: 0, owed_cents: k === 0 ? 35000 : 0, received_cost_cents: 12 * 21000, received_uncosted: 0, adjusted: 0, first_in: ago(2), first_sold_at: ago(2), last_sold_at: ago(0) });
  });
}
if (process.env.NOBATCH === "1") {
  // Like the live shop: only stock from before batches.
  batches.length = 0;
  for (let k = batchRows.length - 1; k >= 0; k--) if (batchRows[k].batch_id !== null) batchRows.splice(k, 1);
}
const expenses = [];
const split = { split_owner_parts: 2, split_manager_parts: 1 };
// Every batch already here was paid in full from the company fund (from the register) on the day it arrived.
// OWED=1: ₱1,244 of Batch 1's was the owner's money instead, to be paid back (Owed to the owner ₱1,244).
for (const b of batches) {
  const owed = process.env.OWED === "1" && b.id === batches[0].id ? 124400 : 0;
  payments.push({ id: crypto.randomUUID(), batch_id: b.id, amount_cents: batchCost(b) - owed, paid_on: b.received_on, source: "company", note: null, created_at: b.created_at, wallet: "cash", pay_back: false });
  if (owed) payments.push({ id: "0b0b0b0b-0000-4000-8000-000000000001", batch_id: b.id, amount_cents: owed, paid_on: b.received_on, source: "owner", note: null, created_at: b.created_at, wallet: "cash", pay_back: true, seed: true });
}
// ORDER=1: Batch 2 ordered 3 days ago from Vape Hub, ₱1,000 down with the owner's money (to be paid back: Owed to the
// owner ₱1,000), not here yet.
const B_ORDER = "bbbbbbbb-0000-4000-8000-0000000000f2";
if (process.env.ORDER === "1") {
  batches.push({ id: B_ORDER, batch_no: batches.length + 1, supplier: "Vape Hub", ordered_on: new Date(Date.now() + 8 * 3600000 - 3 * day).toISOString().slice(0, 10), received_on: null, note: null, created_at: ago(3), shipping_cents: 20000, tax_cents: 0, mooe_cents: 0, other_cents: 0, other_label: null, mock: true });
  orderLines.push(
    { id: "0c0c0c0c-0000-4000-8000-000000000001", batch_id: B_ORDER, product_id: products[0].id, qty: 10, unit_cost_cents: 21000, created_at: ago(3) },
    { id: "0c0c0c0c-0000-4000-8000-000000000002", batch_id: B_ORDER, product_id: products[6].id, qty: 6, unit_cost_cents: 21000, created_at: ago(3) },
  );
  payments.push({ id: crypto.randomUUID(), batch_id: B_ORDER, amount_cents: 100000, paid_on: batches.at(-1).ordered_on, source: "owner", note: null, created_at: ago(3), wallet: "cash", pay_back: true });
}
// Sales page: money collected today on earlier Not paid yet sales (sale_payments, with its sale; made-up buyers), newest
// first, and sales_summary's totals of them by method (nothing sold today): ₱800 cash, ₱200 GCash.
const salePays = [
  { amount_cents: 20000, payment_method: "gcash", business_date: today8(), created_at: ago(0.01), sale_id: "66666666-0000-4000-8000-000000000002", sales: { sale_number: 2, customer_name: "Buyer B", business_date: new Date(Date.now() + 8 * 3600000 - 3 * day).toISOString().slice(0, 10) } },
  { amount_cents: 68000, payment_method: "cash", business_date: today8(), created_at: ago(0.02), sale_id: "66666666-0000-4000-8000-000000000001", sales: { sale_number: 4, customer_name: "Buyer A", business_date: new Date(Date.now() + 8 * 3600000 - 2 * day).toISOString().slice(0, 10) } },
  { amount_cents: 12000, payment_method: "cash", business_date: today8(), created_at: ago(0.03), sale_id: "66666666-0000-4000-8000-000000000003", sales: { sale_number: 1, customer_name: "Buyer B", business_date: new Date(Date.now() + 8 * 3600000 - 6 * day).toISOString().slice(0, 10) } },
];
const inRange = (d, from, to) => d >= from && d <= to;
// RESELLER=1: today's sales #8 (cash, Mint × 2 at the regular ₱350) and #9 (GCash, sold at reseller prices to
// "Reseller A": Mint 3 @ ₱280, Mango 2 @ ₱200), for the Sales tab and the sale page; sales_summary and Finance's
// totals count them (Reseller orders: 1 order, 5 pcs, ₱1,240, cost ₱1,100).
const RESELLER = process.env.RESELLER === "1";
const saleRow = (n, method, items, extra = {}) => {
  const total = items.reduce((s, [, q, u]) => s + q * u, 0);
  return {
    id: `55555555-0000-4000-8000-0000000000a${n}`, sale_number: n, business_date: today8(), status: "completed",
    subtotal_cents: total, discount_cents: 0, total_cents: total, payment_method: method, tendered_cents: method === "cash" ? total : null,
    change_cents: method === "cash" ? 0 : null, reference: null, created_at: ago(n === 8 ? 0.02 : 0.01), voided_at: null, void_reason: null,
    customer_name: null, balance_cents: 0, reseller: false, cashier: { full_name: "Test Owner" }, voider: null, sale_payments: [],
    sale_items: items.map(([k, q, u], i) => ({ id: `77777777-0000-4000-8000-0000000000${n}${i}`, name: `XBLACK MAX Pods · ${flavours[k]}`, unit_price_cents: u, quantity: q, line_total_cents: q * u })),
    ...extra,
  };
};
// Sales rung up in this run, by client_ref: the same tap sent again gets the sale already made, as it was made.
const madeSales = new Map();
const salesToday = RESELLER
  ? [saleRow(9, "gcash", [[0, 3, 28000], [1, 2, 20000]], { reseller: true, customer_name: "Reseller A" }), saleRow(8, "cash", [[0, 2, 35000]])]
  : [];
// batch_statements: each batch's running figures, worked out from the rows above the way the
// database does (landed cost = unit cost + fees / pieces received). Batch 1 has one discounted sale.
function batchStatements() {
  const ids = [...batches.map((b) => b.id), ...(batchRows.some((r) => r.batch_id === null) ? [null] : [])];
  return ids.map((id) => {
    const rs = batchRows.filter((r) => r.batch_id === id);
    const b = batches.find((x) => x.id === id);
    const fees = b ? b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents : 0;
    const sum = (f) => rs.reduce((n, r) => n + f(r), 0);
    const received = sum((r) => r.received), sold = sum((r) => r.sold), adjusted = sum((r) => r.adjusted || 0);
    const net = sum((r) => r.sales_cents), discount = id === B1 ? 40000 : 0;
    const pp = received ? fees / received : 0;
    const cogsGoods = sum((r) => r.cost_cents), cogsFees = Math.round(pp * sold);
    const goods = sum((r) => r.received_cost_cents);
    const diffs = Math.round(sum((r) => (r.adjusted || 0) * (21000 + pp)));
    const left = sum((r) => Math.max(0, r.received - r.sold + (r.adjusted || 0)));
    const waiting = b && !b.received_on;
    const orderedGoods = orderLines.filter((l) => l.batch_id === id).reduce((n, l) => n + l.qty * (l.unit_cost_cents ?? 0), 0);
    return { batch_id: id, received, sold, adjusted, left_pcs: left, uncosted: 0, gross_cents: net + discount, discount_cents: discount, net_cents: net,
      cogs_goods_cents: cogsGoods, cogs_fees_cents: cogsFees, count_diffs_cents: diffs, owed_cents: sum((r) => r.owed_cents),
      goods_cents: waiting ? orderedGoods : goods, fees_cents: fees, stock_cents: waiting ? 0 : goods + fees - cogsGoods - cogsFees + diffs, left_value_cents: left * 35000, left_cost_cents: Math.round(left * (21000 + pp)) };
  });
}

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    return res.end();
  }
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const url = new URL(req.url, "http://x");
      const p = url.pathname;
      const one = (req.headers.accept || "").includes("vnd.pgrst.object");
      const rows = (list) => send(res, 200, one ? list[0] ?? null : list);
      if (p === "/__log") return send(res, 200, { log, products, settings, batches, orderLines, payments, reviews, expenses, capital, releases, repayments, cashMoves, counts });
      if (p === "/__answer") {
        const a = JSON.parse(raw);
        if ("answer" in a || a.fail || a.hang) answers.set(a.fn, a);
        else answers.delete(a.fn);
        return send(res, 200, { set: [...answers.keys()] });
      }
      if (p === "/auth/v1/user") return send(res, 200, USER);

      if (p.startsWith("/rest/v1/rpc/")) {
        const fn = p.slice("/rest/v1/rpc/".length);
        const body = raw.length ? JSON.parse(raw) : {};
        log.push({ rpc: fn, body });
        // The report RPCs (Home, Empty shelves, Risks, Weekly review, Next batch) answer from e2e/fixtures/<fn>[.variant].json
        // (the database's own answers on the golden shop, e2e/fixtures/make.sh), read on every call. opportunity_report
        // follows the period asked for: Month (p_period "month", the database's default) gets the Month fixture, any
        // other period the Quarter's. period_report and shelf_report: Week (p_period "week", This or Last) gets the Week
        // fixture (Mon 30 Nov against 23-29 Nov), Month and Quarter the Month's. The other reports answer the same whatever
        // period is asked for. home_today's payout is worked out from the mock's own books (payoutNow), and so are the to-do
        // lines about it (toDoNow); the rest is the fixture's. OPP=empty: the shelf is empty now (opportunity_report, every period). PLAN=otw: a batch is
        // on the way (batch_plan, risk_report, home_today and home_report). PLAN=ahead: the same with the batch after it still
        // to be ordered in time (home_report answers as for otw). PLAN=nomoney: the money on pick-up can't be worked out
        // (batch_plan: no range, no money cap, its reason; home_today: no order-by day and no batch to set money aside for).
        // MONTH=first-week: home_report in the first week of a month. FAIL=<fn>[,<fn>]: those reports fail (500), as when the
        // database can't answer. SC=quarter: the scorecard's period_report and shelf_report for the Quarter (no quarter
        // before it) for every period. SC=nosales: theirs for 1 Nov 10:20, This month with nothing sold yet (October before
        // it), for every period. A suite can put its own answer in place of any of them: POST /__answer.
        const REPORTS = { opportunity_report: "manager", shelf_report: "manager", period_report: "manager",
                          risk_report: "manager", batch_plan: "manager", home_today: "manager", home_report: "manager",
                          review_risk: "owner" };
        if (fn in REPORTS) {
          if (role === "cashier" || (REPORTS[fn] === "owner" && role !== "owner"))
            return send(res, 403, { code: "42501", message: REPORTS[fn] === "owner" ? "Only the owner can set how likely a risk is." : "Only owners and managers can see this report." });
          if (fn === "review_risk") { reviews.push(body); return send(res, 204); }
          const put = answers.get(fn);
          if (put?.hang) return;
          if (put?.fail || (!put && (process.env.FAIL ?? "").split(",").includes(fn))) return send(res, 500, { code: "XX000", message: `mock: ${fn} fails` });
          if (put) return send(res, 200, put.answer);
          const plan = process.env.PLAN;
          const variant = fn === "opportunity_report"
            ? (process.env.OPP === "empty" ? ".empty-now" : (body.p_period ?? "month") === "month" ? ".month" : "")
            : (plan === "otw" || plan === "ahead") && ["batch_plan", "risk_report", "home_today", "home_report"].includes(fn)
              ? (plan === "ahead" && fn !== "home_report" ? ".on-the-way-ahead" : ".on-the-way")
            : plan === "nomoney" && fn === "batch_plan" ? ".no-money"
            : fn === "home_report" && process.env.MONTH === "first-week" ? ".first-week"
            : fn === "period_report" || fn === "shelf_report"
              ? (process.env.SC === "quarter" ? ".quarter" : process.env.SC === "nosales" ? ".no-sales" : body.p_period === "week" ? ".week" : "")
            : "";
          try {
            const answer = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", fn + variant + ".json"), "utf8"));
            if (fn !== "home_today") return send(res, 200, answer);
            const h = plan === "nomoney" ? noRange(answer) : answer;
            const payout = payoutNow(h.payout);
            return send(res, 200, { ...h, payout, tax: taxNow(h.tax), to_do: toDoNow(h.to_do, payout) });
          } catch (e) {
            return send(res, 500, { code: "XX000", message: `mock: no fixture e2e/fixtures/${fn}${variant}.json (${e.message})` });
          }
        }
        if (fn === "dashboard") {
          // Reports → Trends in short: what each flavour sold in the last 28 days, on one day, so the page opens. The full
          // one, with days, weeks, months and hours, is mock-dash.js (test-dash.js).
          if (role === "cashier") return send(res, 403, { code: "42501", message: "Only owners and managers can see this report." });
          const sold = products.map((x, i) => ({ product_id: x.id, name: `${x.brand} ${x.name} · ${x.variant}`, active: x.active, on_hand: x.on_hand, pieces: stats[i][0], sales_cents: stats[i][0] * 35000,
            cost_cents: stats[i][0] * 21000, uncosted: 0, first_in: ago(11), last_sold_at: stats[i][0] ? ago(1) : null }));
          const all = { sales_cents: sum(sold, (x) => x.sales_cents), discount_cents: 0, cost_cents: sum(sold, (x) => x.cost_cents), uncosted: 0, pieces: sum(sold, (x) => x.pieces), sales: sum(sold, (x) => x.pieces) };
          return send(res, 200, { buckets: [{ start: body.p_to, ...all }], current: { ...all, owed_cents: 68000, restock_cents: 0 },
            previous: { sales_cents: 0, discount_cents: 0, cost_cents: 0, uncosted: 0, pieces: 0, sales: 0, owed_cents: 0, restock_cents: 0 },
            products: sold, hours: [{ dow: 5, hour: 19, sales: all.sales, pieces: all.pieces }] });
        }
        if (fn === "audit_feed") {
          // The Activity log (owner only): e2e/fixtures/audit_feed.json (make.sh), filtered by kind and person as the database does.
          if (role !== "owner") return send(res, 403, { code: "42501", message: "Only the owner can see the activity log" });
          const f = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "audit_feed.json"), "utf8"));
          return send(res, 200, { ...f, rows: f.rows.filter((r) => (!body.p_tbl || r.tbl === body.p_tbl) && (!body.p_actor || r.actor === body.p_actor)) });
        }
        if (fn === "sales_summary") {
          const collected = {};
          for (const x of salePays.filter((x) => inRange(x.business_date, body.p_from, body.p_to)))
            collected[x.payment_method] = { count: (collected[x.payment_method]?.count ?? 0) + 1, cents: (collected[x.payment_method]?.cents ?? 0) + x.amount_cents };
          // reseller: completed sales at reseller prices (the database's shape, always there).
          if (RESELLER)
            return send(res, 200, { sales: 2, voided: 0, gross_cents: 194000, discount_cents: 0, net_cents: 194000, pieces: 7,
              by_method: { cash: { count: 1, cents: 70000 }, gcash: { count: 1, cents: 124000 } }, collected, cogs_cents: 152000, uncosted_lines: 0,
              top: [{ name: "XBLACK MAX Pods · Mint", qty: 5, cents: 154000 }, { name: "XBLACK MAX Pods · Mango", qty: 2, cents: 40000 }],
              reseller: { orders: 1, pieces: 5, cents: 124000 } });
          return send(res, 200, { sales: 0, voided: 0, gross_cents: 0, discount_cents: 0, net_cents: 0, pieces: 0, by_method: {}, collected, cogs_cents: 0, uncosted_lines: 0, top: [],
            reseller: { orders: 0, pieces: 0, cents: 0 } });
        }
        // LATE=1: three buyers owe: one within the usual time, one late and one very late (collectibles gives each sale's days
        // and how late it is, by the rule Risks uses); oldest first, as the database gives them.
        if (fn === "collectibles" && answers.has(fn)) return answers.get(fn).fail ? send(res, 500, { code: "XX000", message: "mock: collectibles fails" }) : send(res, 200, answers.get(fn).answer);
        if (fn === "collectibles" && process.env.LATE)
          return send(res, 200, [[30, "very_late", "Buyer C", 34000], [20, "late", "Buyer B", 68000], [2, null, "Buyer A", 35000]].map(([d, late, who, cents], i) => ({
            id: `66666666-0000-4000-8000-00000000000${i + 5}`, sale_number: i + 5, business_date: new Date(Date.now() + 8 * 3600000 - d * day).toISOString().slice(0, 10), created_at: ago(d), customer_name: who,
            total_cents: cents, balance_cents: cents, days: d, late, items: [{ name: "XBLACK MAX Pods · Mint", quantity: Math.round(cents / 35000) }] })));
        if (fn === "collectibles")
          return send(res, 200, process.env.SHOTS ? [{ id: "66666666-0000-4000-8000-000000000001", sale_number: 4, business_date: new Date(Date.now() - 2 * day).toISOString().slice(0, 10), created_at: ago(2), customer_name: "Buyer A", total_cents: 68000, balance_cents: 68000, days: 2, late: null, items: [{ name: "XBLACK MAX Pods · Mint", quantity: 2 }] }] : []);
        if (fn === "sales_pace")
          return send(res, 200, products.map((x, i) => ({ product_id: x.id, sold: stats[i][0], days: 11, last_sold_at: stats[i][0] ? ago(1) : null })));
        if (fn === "batch_sales") return send(res, 200, batchRows);
        if (fn === "batch_statements") return send(res, 200, batchStatements());
        if (fn === "set_batch_received_on") {
          // Like the database: owners and managers; not in the future; not before the day it was ordered.
          if (role === "cashier") return send(res, 403, { code: "42501", message: "Only owners and managers can change batches" });
          const b = batches.find((x) => x.id === body.p_batch);
          if (!b) return send(res, 404, { code: "P0002", message: "That batch no longer exists" });
          if (!b.received_on) return send(res, 400, { code: "22023", message: `Batch ${b.batch_no} hasn't arrived yet. Tap Arrived on its page when it comes.` });
          if (!body.p_date || body.p_date > today8()) return send(res, 400, { code: "22023", message: "The date must be in the last 400 days" });
          if (b.ordered_on && body.p_date < b.ordered_on)
            return send(res, 400, { code: "22023", message: `Batch ${b.batch_no} was ordered on ${dayMon(b.ordered_on)}, so it can't arrive before that. Pick that day or later.` });
          b.received_on = body.p_date;
          return send(res, 204);
        }
        if (fn === "batch_report") {
          // Like the database: owner only; days, flavours, who owes and how it was paid, adding up to the statement.
          if (role !== "owner") return send(res, 403, { code: "42501", message: "Only the owner can see batch reports" });
          const b = batches.find((x) => x.id === body.p_batch);
          if (!b) return send(res, 404, { code: "P0002", message: "Batch not found" });
          const st = batchStatements().find((x) => x.batch_id === b.id);
          const rs = batchRows.filter((r) => r.batch_id === b.id);
          const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
          const addD = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * day).toISOString().slice(0, 10);
          const age = Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(b.received_on + "T00:00:00Z")) / day);
          // The batch's pieces sold, spread over its days: most at first, none on the second-to-last day.
          const weights = Array.from({ length: age + 1 }, (_, d) => (d === age - 1 && age > 2 ? 0 : age + 1 - d));
          const wsum = weights.reduce((n, w) => n + w, 0);
          let cumPcs = 0;
          const days = [];
          weights.forEach((w, d) => {
            const target = d === age ? st.sold : Math.min(st.sold, Math.round((st.sold * weights.slice(0, d + 1).reduce((n, x) => n + x, 0)) / wsum));
            const pcs = target - cumPcs;
            if (pcs > 0) {
              cumPcs = target;
              days.push({ date: addD(b.received_on, d), pcs, cum_pcs: cumPcs, cum_net_cents: cumPcs === st.sold ? st.net_cents : Math.round((st.net_cents * cumPcs) / st.sold) });
            }
          });
          const flavours = rs.map((r) => {
            const pr = products.find((x) => x.id === r.product_id);
            const left = Math.max(0, r.received - r.sold + (r.adjusted || 0));
            return { product_id: r.product_id, brand: pr.brand, name: pr.name, variant: pr.variant, received: r.received, sold: r.sold, left,
              last_sale_on: r.sold > 0 ? (left === 0 ? days[Math.max(0, days.length - 2)]?.date ?? today : today) : null };
          });
          const owed = st.owed_cents > 0 ? [{ buyer: "Ana Cruz", cents: st.owed_cents, sales: 1 }] : [];
          const paidAll = st.net_cents - st.owed_cents;
          const paid = paidAll > 50000 ? [{ method: "cash", cents: paidAll - 50000 }, { method: "gcash", cents: 50000 }] : paidAll > 0 ? [{ method: "cash", cents: paidAll }] : [];
          const by = (src) => payments.filter((x) => x.batch_id === b.id && x.source === src).reduce((n, x) => n + x.amount_cents, 0);
          return send(res, 200, { batch_id: b.id, batch_no: b.batch_no, received_on: b.received_on, ordered_on: b.ordered_on ?? null, supplier: b.supplier, cost_cents: batchCost(b), paid_company_cents: by("company"), paid_owner_cents: by("owner"), paid_investment_cents: by("investment"), today, days, flavours, owed, paid });
        }
        if (fn === "batch_owed")
          return send(res, 200, batches[0] && body.p_batch === batches[0].id && !process.env.NOBATCH ? [{ sale_id: "66666666-0000-4000-8000-000000000001", sale_number: 4, business_date: batches[0].received_on, customer_name: "Ana", pcs: 2, owed_cents: 68000 }] : []);
        if (fn === "reserve_product") {
          const prod = products.find((q) => q.id === body.p.product_id);
          const held = reservations.filter((r) => r.product_id === prod.id && r.status === "active").reduce((n, r) => n + r.qty, 0);
          if (body.p.qty > prod.on_hand - held) return send(res, 400, { code: "22023", message: `Only ${Math.max(0, prod.on_hand - held)} left to reserve` });
          const r = { id: crypto.randomUUID(), product_id: prod.id, customer_name: body.p.customer_name, qty: body.p.qty, note: body.p.note || null, hold_until: body.p.hold_until || null, status: "active", created_at: new Date().toISOString() };
          reservations.push(r);
          return send(res, 200, r.id);
        }
        if (fn === "adjust_stock") {
          // What is on the shelf after it, as the database does (a suite calls it straight for a count on another phone).
          const q = products.find((x) => x.id === body.p_product);
          if (q) q.on_hand = body.p_kind === "count" ? body.p_qty : q.on_hand + (body.p_kind === "restock" ? body.p_qty : -body.p_qty);
          return send(res, 200, q?.on_hand ?? null);
        }
        if (fn === "close_reservation") {
          const r = reservations.find((x) => x.id === body.p_id);
          r.status = body.p_sale ? "sold" : "cancelled";
          r.sale_id = body.p_sale;
          return send(res, 204);
        }
        if (fn === "complete_sale" || fn === "sell_reservations") {
          // A fixed answer; reseller as the database echoes it. RESELLER=1: the total from each item's price (₱350 when none).
          const items = Array.isArray(body.p?.items) ? body.p.items : [];
          const total = RESELLER ? items.reduce((n, i) => n + i.quantity * (i.price_cents ?? 35000), 0) : 105000;
          const made = madeSales.get(body.p?.client_ref);
          if (made) return send(res, 200, { ...made.answer, repeat: true });
          // As public.make_sale: pieces held by any reservation but the ones sent stay on the shelf. Sell anyway
          // (take_reserved, owner and manager): the pieces short come off the reservations it names, the newest first and
          // never more than it says, when the sale goes through (`off`).
          const anyway = body.p?.take_reserved ?? {};
          if (role === "cashier" && Object.keys(anyway).length > 0)
            return send(res, 403, { code: "42501", message: "Selling pieces reserved for someone else needs an owner or manager" });
          const pcs = Object.fromEntries(items.map((i) => [i.product_id, i.quantity]));
          const off = [];
          for (const q of products.filter((x) => pcs[x.id])) {
            const others = reservations.filter((r) => r.product_id === q.id && r.status === "active" && !(body.p_reservations ?? []).includes(r.id));
            const h = others.reduce((n, r) => n + r.qty, 0);
            let short = Math.min(pcs[q.id] - (q.on_hand - h), h);
            for (const r of [...others].reverse()) {
              const n = Math.min(short, anyway[r.id] ?? 0, r.qty);
              if (n > 0) off.push([r, n]), (short -= n);
            }
            if (short > 0)
              return send(res, 400, { code: "22023", message: `${q.on_hand > h ? `Only ${q.on_hand - h}` : "None"} of ${q.brand} ${q.name} · ${q.variant} free to sell (${h} reserved)` });
            // More than the shelf holds, in the database's words (lib/db-errors.ts puts them right for Stock and for staff).
            if (pcs[q.id] > q.on_hand)
              return send(res, 400, { code: "22023", message: `Only ${Math.max(q.on_hand, 0)} left of ${q.brand} ${q.name} · ${q.variant}. Count it in Inventory if the shelf has more` });
          }
          // sell_reservations, as the database does: one customer a sale, the reservations sent fill in order from the
          // pieces sold, and one that gets fewer than it holds stays active with the rest.
          const key = (n) => (n ?? "").trim().replace(/\s+/g, " ").toLowerCase();
          const sold = (body.p_reservations ?? []).map((x) => reservations.find((r) => r.id === x && r.status === "active")).filter(Boolean);
          const buyer = key(body.p?.customer_name) || key(sold[0]?.customer_name);
          const other = sold.find((r) => key(r.customer_name) !== buyer);
          if (other) return send(res, 400, { code: "22023", message: `Those pieces are reserved for ${other.customer_name}. Put that name on the sale, or take them out of the cart` });
          // The first sale of a run keeps the id test-new.js looks for.
          const id = `55555555-0000-4000-8000-${madeSales.size ? `0000000001${String(madeSales.size).padStart(2, "0")}` : "0000000000aa"}`;
          const answer = { id, sale_number: 9, total_cents: total, change_cents: null, balance_cents: 0, reseller: body.p?.reseller === true };
          madeSales.set(body.p?.client_ref, { answer, method: body.p?.payment_method });
          for (const r of sold) {
            const take = Math.min(r.qty, pcs[r.product_id] ?? 0);
            pcs[r.product_id] -= take;
            if (take === r.qty) Object.assign(r, { status: "sold", sale_id: id });
            else r.qty -= take;
          }
          for (const [r, n] of off) n === r.qty ? (r.status = "cancelled") : (r.qty -= n);
          return send(res, 200, answer);
        }
        if (fn === "company_funds")
          {
            const rel = releases.reduce((n, r) => n + r.amount_cents, 0);
            const balance = 1292000 - 495000 - rel;
            const d = setAsides.at(-1);
            const kept = d ? d.amount_cents : 0;
            return send(res, 200, { gross_cents: 1400000, discount_cents: 40000, net_cents: 1360000, owed_cents: 68000, collected_cents: 1292000, collected_by_method: { cash: 900000, gcash: 392000 }, goods_cents: 495000, goods_uncosted: 0, restock_fees_cents: 0, expenses_cents: 0, released_cents: rel, owner_released_cents: releases.reduce((n, r) => n + r.owner_cents, 0), manager_released_cents: releases.reduce((n, r) => n + r.manager_cents, 0), balance_cents: balance, set_aside_cents: kept, set_aside_used_cents: 0, kept_cents: kept, set_aside_at: d ? d.created_at : null, set_aside_note: d ? d.note : null, needs_decision: !d, last_batch_no: 2, last_batch_cents: 495000, available_cents: Math.max(0, balance - kept) });
          }
        // A refusal as PostgREST sends it: 42501 → 403, P0002 → 404, else 400.
        const refuse = (e) => send(res, e.code === "42501" ? 403 : e.code === "P0002" ? 404 : 400, { code: e.code, message: e.message });
        const nowIso = () => new Date().toISOString();
        const isPlace = (w) => ["cash", ...PLACES].includes(w);
        if (fn === "release_profits") {
          // Like the database: owner only; at most Safe to distribute (refused by its cause); from a place that holds it.
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner can release profits" });
          const w = body.p_wallet ?? "cash";
          if (!isPlace(w)) return refuse({ code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" });
          const { now } = financeNow();
          if (body.p_amount_cents > now.safe_to_distribute) return refuse(payoutRefuse(now, now.safe_to_distribute));
          const t = nowIso();
          const bad = walletCheck(w, today8(), t, body.p_amount_cents);
          if (bad) return refuse(bad);
          const m = Math.round((body.p_amount_cents * split.split_manager_parts) / (split.split_owner_parts + split.split_manager_parts));
          releases.unshift({ id: crypto.randomUUID(), amount_cents: body.p_amount_cents, owner_cents: body.p_amount_cents - m, manager_cents: m, note: body.p_note || null, released_on: today8(), wallet: w, created_at: t });
          return send(res, 200, releases[0].id);
        }
        if (fn === "delete_fund_release") {
          releases.splice(releases.findIndex((r) => r.id === body.p_id), 1);
          return send(res, 204);
        }
        if (fn === "edit_stock_change" || fn === "remove_stock_change") return send(res, 204);
        if (fn === "order_batch" || fn === "receive_batch") {
          const id = crypto.randomUUID();
          const here = fn === "receive_batch";
          const b = { id, batch_no: batches.length + 1, supplier: body.p.supplier || null, ordered_on: here ? null : body.p.ordered_on || today8(), received_on: here ? body.p.received_on || today8() : null, note: body.p.note || null, created_at: new Date().toISOString(), shipping_cents: body.p.shipping_cents, tax_cents: body.p.tax_cents, mooe_cents: body.p.mooe_cents, other_cents: body.p.other_cents, other_label: body.p.other_label || null, mock: true };
          batches.push(b);
          for (const it of body.p.items) {
            if (here) {
              products.find((q) => q.id === it.product_id).on_hand += it.qty;
              batchRows.push({ batch_id: id, product_id: it.product_id, received: it.qty, sold: 0, sales_cents: 0, cost_cents: 0, uncosted: 0, owed_cents: 0, received_cost_cents: it.qty * (it.unit_cost_cents ?? 21000), received_uncosted: 0, first_in: new Date().toISOString(), first_sold_at: null, last_sold_at: null });
            } else orderLines.push({ id: crypto.randomUUID(), batch_id: id, product_id: it.product_id, qty: it.qty, unit_cost_cents: it.unit_cost_cents, created_at: new Date().toISOString() });
          }
          const bad = payNow(b, body.p.payment ?? (here ? { amount_cents: "rest", source: "company" } : null), here ? b.received_on : b.ordered_on);
          if (bad) {
            // All or nothing, as the database: the batch and its pieces go again.
            batches.splice(batches.indexOf(b), 1);
            for (let k = orderLines.length - 1; k >= 0; k--) if (orderLines[k].batch_id === id) orderLines.splice(k, 1);
            for (let k = batchRows.length - 1; k >= 0; k--) if (batchRows[k].batch_id === id) {
              products.find((q) => q.id === batchRows[k].product_id).on_hand -= batchRows[k].received;
              batchRows.splice(k, 1);
            }
            return refuse(bad);
          }
          return send(res, 200, id);
        }
        if (fn === "arrive_batch") {
          if (role === "cashier") return send(res, 403, { code: "42501", message: "Only owners and managers can receive stock" });
          const b = batches.find((x) => x.id === body.p_batch);
          if (!b) return send(res, 404, { code: "P0002", message: "That batch no longer exists" });
          if (b.received_on) return send(res, 400, { code: "22023", message: `Batch ${b.batch_no} already arrived on ${dayMon(b.received_on)}` });
          const on = body.p.received_on || today8();
          if (b.ordered_on && on < b.ordered_on) return send(res, 400, { code: "22023", message: `Batch ${b.batch_no} was ordered on ${dayMon(b.ordered_on)}, so it can't arrive before that. Pick that day or later.` });
          const came = orderLines.filter((l) => l.batch_id === b.id).map((l) => ({ l, qty: (body.p.items || []).find((i) => i.line_id === l.id)?.qty ?? l.qty }));
          if (!came.some((c) => c.qty > 0)) return send(res, 400, { code: "22023", message: "Enter the pieces that came for at least one product" });
          if (body.p.payment && (body.p.payment.source || "company") === "company" && body.p.payment.wallet && body.p.payment.wallet !== "cash") {
            // A pick-up payment from GCash, Maya or the bank must fit what it holds (checked before anything changes).
            const amt = body.p.payment.amount_cents === "rest" ? null : Number(body.p.payment.amount_cents || 0);
            const bad = amt ? walletCheck(body.p.payment.wallet, on, nowIso(), amt) : null;
            if (bad) return refuse(bad);
          }
          b.received_on = on;
          for (const { l, qty } of came.filter((c) => c.qty > 0)) {
            products.find((q) => q.id === l.product_id).on_hand += qty;
            batchRows.push({ batch_id: b.id, product_id: l.product_id, received: qty, sold: 0, sales_cents: 0, cost_cents: 0, uncosted: 0, owed_cents: 0, received_cost_cents: qty * (l.unit_cost_cents ?? 0), received_uncosted: 0, adjusted: 0, first_in: new Date().toISOString(), first_sold_at: null, last_sold_at: null });
          }
          const bad = payNow(b, body.p.payment, on);
          if (bad) return refuse(bad);
          return send(res, 204);
        }
        if (fn === "undo_batch_arrival") {
          const b = batches.find((x) => x.id === body.p_batch);
          const rs = batchRows.filter((r) => r.batch_id === b.id);
          if (rs.some((r) => r.sold > 0)) return send(res, 400, { code: "22023", message: `Some of Batch ${b.batch_no}'s pieces were sold, so it can't go back on the way` });
          // What came becomes the order again (as the database does).
          for (let k = orderLines.length - 1; k >= 0; k--) if (orderLines[k].batch_id === b.id) orderLines.splice(k, 1);
          for (const r of rs) orderLines.push({ id: crypto.randomUUID(), batch_id: b.id, product_id: r.product_id, qty: r.received, unit_cost_cents: Math.round(r.received_cost_cents / r.received), created_at: new Date().toISOString() });
          for (const r of rs) {
            products.find((q) => q.id === r.product_id).on_hand -= r.received;
            batchRows.splice(batchRows.indexOf(r), 1);
          }
          b.ordered_on = b.ordered_on || b.received_on;
          b.received_on = null;
          return send(res, 204);
        }
        if (fn === "delete_batch_order") {
          const b = batches.find((x) => x.id === body.p_batch);
          if (paidOn(b.id) > 0) return send(res, 400, { code: "22023", message: `Batch ${b.batch_no} has ₱${(paidOn(b.id) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} paid on it. Remove its payments first (if the supplier gave the money back).` });
          batches.splice(batches.indexOf(b), 1);
          for (let k = orderLines.length - 1; k >= 0; k--) if (orderLines[k].batch_id === b.id) orderLines.splice(k, 1);
          return send(res, 204);
        }
        if (fn === "add_batch_payment" || fn === "update_batch_payment") {
          if (role === "cashier") return send(res, 403, { code: "42501", message: "Only owners and managers can record payments" });
          const existing = fn === "update_batch_payment" ? payments.find((x) => x.id === body.p_id) : null;
          const b = batches.find((x) => x.id === (existing ? existing.batch_id : body.p_batch));
          const left = batchCost(b) - paidOn(b.id) + (existing ? existing.amount_cents : 0);
          if (body.p.amount_cents > left)
            return send(res, 400, { code: "22023", message: left <= 0 ? `Batch ${b.batch_no} is already paid in full` : `Only ₱${(left / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} is still to pay for Batch ${b.batch_no}` });
          // Where the money came from and whether the owner's money is paid back (batch_pay), then what the place holds.
          const pb = body.p.pay_back === undefined || body.p.pay_back === null || body.p.pay_back === "" ? null : body.p.pay_back === true || body.p.pay_back === "true";
          const mk = payMark(body.p.source, body.p.wallet || null, pb, existing);
          if (mk.code) return refuse(mk);
          const created = existing ? existing.created_at : nowIso();
          const was = existing && existing.source === "company" && existing.wallet === mk.wallet && afterCount(lastCount(mk.wallet), existing.paid_on, existing.created_at) ? existing.amount_cents : 0;
          const bad = walletCheck(mk.wallet, body.p.paid_on, created, body.p.amount_cents, was);
          if (bad) return refuse(bad);
          const before = existing ? { ...existing } : null;
          if (existing) Object.assign(existing, { amount_cents: body.p.amount_cents, paid_on: body.p.paid_on, source: body.p.source, note: body.p.note || null, wallet: mk.wallet, pay_back: mk.pay_back });
          else payments.push({ id: crypto.randomUUID(), batch_id: b.id, amount_cents: body.p.amount_cents, paid_on: body.p.paid_on, source: body.p.source, note: body.p.note || null, created_at: created, wallet: mk.wallet, pay_back: mk.pay_back });
          const guard = debtGuard();
          if (guard) {
            if (existing) Object.assign(existing, before);
            else payments.pop();
            return refuse(guard);
          }
          return send(res, existing ? 204 : 200, existing ? undefined : payments.at(-1).id);
        }
        if (fn === "delete_batch_payment") {
          const k = payments.findIndex((x) => x.id === body.p_id);
          if (k >= 0) {
            const [gone] = payments.splice(k, 1);
            const guard = debtGuard();
            if (guard) {
              payments.splice(k, 0, gone);
              return refuse(guard);
            }
          }
          return send(res, 204);
        }
        if (fn === "batch_existing_stock") {
          const id = crypto.randomUUID();
          batches.push({ id, batch_no: batches.length + 1, supplier: body.p.supplier || null, received_on: new Date(Date.now() - 11 * day).toISOString().slice(0, 10), note: "Opening stock", created_at: new Date().toISOString(), shipping_cents: 0, tax_cents: 0, mooe_cents: 0, other_cents: 0, other_label: null });
          for (const r of batchRows) if (r.batch_id === null) r.batch_id = id;
          return send(res, 200, id);
        }
        if (fn === "add_expense") {
          // Paid from: left out = GCash for payment fees, else Cash; money out of GCash, Maya or the bank must fit.
          const w = body.p.wallet || (body.p.category === "fees" ? "gcash" : "cash");
          const on = body.p.spent_on || today8();
          const t = nowIso();
          const bad = walletCheck(w, on, t, body.p.amount_cents);
          if (bad) return refuse(bad);
          expenses.unshift({ id: crypto.randomUUID(), batch_id: body.p.batch_id || null, spent_on: on, category: body.p.category, amount_cents: body.p.amount_cents, note: body.p.note || null, wallet: w, created_at: t });
          return send(res, 200, expenses[0].id);
        }
        if (fn === "update_expense") {
          const e = expenses.find((x) => x.id === body.p_id);
          if (!e) return refuse({ code: "P0002", message: "That expense no longer exists" });
          const w = body.p.wallet || e.wallet || "cash";
          const was = e.wallet === w && afterCount(lastCount(w), e.spent_on, e.created_at) ? e.amount_cents : 0;
          const bad = walletCheck(w, body.p.spent_on, e.created_at, body.p.amount_cents, was);
          if (bad) return refuse(bad);
          Object.assign(e, { batch_id: body.p.batch_id || null, spent_on: body.p.spent_on, category: body.p.category, amount_cents: body.p.amount_cents, note: body.p.note || null, wallet: w });
          return send(res, 204);
        }
        if (fn === "update_capital") {
          // p_pay_back and p_wallet left out (null) = as they were; the debt guard refuses a change that leaves more paid back than lent.
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner can record capital" });
          const c = capital.find((x) => x.id === body.p_id);
          if (!c) return refuse({ code: "P0002", message: "That entry no longer exists" });
          if (body.p_wallet != null && !isPlace(body.p_wallet)) return refuse({ code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" });
          const before = { ...c };
          Object.assign(c, { amount_cents: body.p_amount_cents, note: body.p_note || null, put_in_on: body.p_put_in_on, pay_back: body.p_pay_back ?? c.pay_back, wallet: body.p_wallet ?? c.wallet });
          const guard = debtGuard();
          if (guard) {
            Object.assign(c, before);
            return refuse(guard);
          }
          return send(res, 204);
        }
        if (fn === "update_fund_release") {
          // Like the database: may grow by at most today's limit (refused by its cause); p_wallet left out = as it was.
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner can release profits" });
          const r = releases.find((x) => x.id === body.p_id);
          if (!r) return refuse({ code: "P0002", message: "That payout no longer exists" });
          const w = body.p_wallet ?? r.wallet ?? "cash";
          if (!isPlace(w)) return refuse({ code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" });
          const { now } = financeNow();
          if (body.p_amount_cents > r.amount_cents + now.safe_to_distribute) return refuse(payoutRefuse(now, r.amount_cents + now.safe_to_distribute));
          const was = r.wallet === w && afterCount(lastCount(w), r.released_on, r.created_at) ? r.amount_cents : 0;
          const bad = walletCheck(w, body.p_released_on, r.created_at, body.p_amount_cents, was);
          if (bad) return refuse(bad);
          const m = Math.round((body.p_amount_cents * split.split_manager_parts) / (split.split_owner_parts + split.split_manager_parts));
          Object.assign(r, { amount_cents: body.p_amount_cents, owner_cents: body.p_amount_cents - m, manager_cents: m, note: body.p_note || null, released_on: body.p_released_on, wallet: w });
          return send(res, 204);
        }
        if (fn === "pay_back_owner" || fn === "update_owner_repayment") {
          // Owner only. At most what is owed and what can be paid back now (none while Finance asks for the next reserve);
          // from a place that holds it; never more paid back by a day than lent by then. A new one: the last 7 days.
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner records a pay-back" });
          const amount = Number(body.p_amount_cents);
          if (!(amount >= 1 && amount <= 100000000000)) return refuse({ code: "22023", message: "Enter an amount from ₱0.01" });
          const old = fn === "update_owner_repayment" ? repayments.find((x) => x.id === body.p_id) : null;
          if (fn === "update_owner_repayment" && !old) return refuse({ code: "P0002", message: "That pay-back no longer exists" });
          const on = body.p_paid_on || today8();
          const back = old ? 400 : 7;
          const minDay = new Date(Date.parse(today8() + "T00:00:00Z") - back * day).toISOString().slice(0, 10);
          if (on > today8() || on < minDay) return refuse({ code: "22023", message: `The date must be in the last ${back} days` });
          const w = body.p_wallet ?? old?.wallet ?? "cash";
          if (!isPlace(w)) return refuse({ code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" });
          const was = old ? old.amount_cents : 0;
          if (!old || amount > was) {
            const { now } = financeNow();
            if (!old && now.owed_owner <= 0) return refuse({ code: "22023", message: "Nothing is owed to the owner" });
            if (now.reserve_due)
              return refuse({ code: "22023", message: "Set money aside for the next batch first (Money → Money set aside for the next batch). A pay-back waits for it." });
            if (amount > was + now.owed_owner) return refuse({ code: "22023", message: `Only ₱${fm(was + now.owed_owner)} is owed to the owner` });
            if (amount > was + now.can_pay_back)
              return refuse({ code: "22023", message: `Only ₱${fm(was + now.can_pay_back)} can be paid back now (cash after tax, suppliers and the money set aside)` });
          }
          const t = old ? old.created_at : nowIso();
          const bad = walletCheck(w, on, t, amount, old && old.wallet === w && afterCount(lastCount(w), old.paid_on, old.created_at) ? was : 0);
          if (bad) return refuse(bad);
          const before = old ? { ...old } : null;
          if (old) Object.assign(old, { amount_cents: amount, paid_on: on, wallet: w, note: body.p_note || null });
          else repayments.push({ id: crypto.randomUUID(), amount_cents: amount, paid_on: on, wallet: w, note: body.p_note || null, created_at: t });
          const guard = debtGuard();
          if (guard) {
            if (old) Object.assign(old, before);
            else repayments.pop();
            return refuse(guard);
          }
          return old ? send(res, 204) : send(res, 200, repayments.at(-1).id);
        }
        if (fn === "delete_owner_repayment") {
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner records a pay-back" });
          const k = repayments.findIndex((x) => x.id === body.p_id);
          if (k < 0) return refuse({ code: "P0002", message: "That pay-back no longer exists" });
          repayments.splice(k, 1);
          return send(res, 204);
        }
        if (fn === "set_owner_money_mark") {
          // The owner: owner money on a supplier payment or a capital entry, paid back or kept in.
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner decides whether the owner's money is paid back" });
          if (body.p_pay_back === null || body.p_pay_back === undefined) return refuse({ code: "22023", message: "Pick whether the owner's money is paid back or kept in the shop" });
          let rec;
          if (body.p_kind === "batch_payment") {
            rec = payments.find((x) => x.id === body.p_id);
            if (!rec) return refuse({ code: "P0002", message: "That payment no longer exists" });
            if (rec.source === "investment") return refuse({ code: "22023", message: "An investment is always kept in the shop" });
            if (rec.source !== "owner") return refuse({ code: "22023", message: "Only the owner's money can be paid back" });
          } else if (body.p_kind === "capital") {
            rec = capital.find((x) => x.id === body.p_id);
            if (!rec) return refuse({ code: "P0002", message: "That entry no longer exists" });
          } else return refuse({ code: "22023", message: "Pick a supplier payment or capital entry" });
          const was = rec.pay_back;
          rec.pay_back = !!body.p_pay_back;
          const guard = debtGuard();
          if (guard) {
            rec.pay_back = was;
            return refuse(guard);
          }
          return send(res, 204);
        }
        if (fn === "move_to_cash") {
          // Owners and managers: GCash, Maya or the bank − (amount + fee), the register + amount; the fee is a Payment fees
          // expense paid from that place. The day: the last 7 days.
          if (role === "cashier") return refuse({ code: "42501", message: "Only owners and managers can record a move to cash" });
          if (!PLACES.includes(body.p_from)) return refuse({ code: "22023", message: "Pick where the money comes from: GCash, Maya or Bank" });
          const amount = Number(body.p_amount_cents), fee = Number(body.p_fee_cents || 0);
          if (!(amount >= 1 && amount <= 100000000000)) return refuse({ code: "22023", message: "Enter an amount from ₱0.01" });
          if (!(fee >= 0 && fee <= 100000000)) return refuse({ code: "22023", message: "Enter a fee from ₱0 to ₱1,000,000" });
          const on = body.p_on || today8();
          const minDay = new Date(Date.parse(today8() + "T00:00:00Z") - 7 * day).toISOString().slice(0, 10);
          if (on > today8() || on < minDay) return refuse({ code: "22023", message: "The date must be in the last 7 days" });
          const t = nowIso();
          const bad = walletCheck(body.p_from, on, t, amount + fee);
          if (bad) return refuse(bad);
          let feeId = null;
          if (fee > 0) {
            feeId = crypto.randomUUID();
            expenses.unshift({ id: feeId, batch_id: null, spent_on: on, category: "fees", amount_cents: fee, note: `${body.p_from === "gcash" ? "GCash" : body.p_from === "maya" ? "Maya" : "Bank"} to cash fee`, wallet: body.p_from, created_at: t });
          }
          cashMoves.push({ id: crypto.randomUUID(), from_wallet: body.p_from, amount_cents: amount, fee_expense_id: feeId, moved_on: on, note: body.p_note || null, created_at: t });
          return send(res, 200, cashMoves.at(-1).id);
        }
        if (fn === "delete_cash_move") {
          if (role === "cashier") return refuse({ code: "42501", message: "Only owners and managers can record a move to cash" });
          const k = cashMoves.findIndex((x) => x.id === body.p_id);
          if (k < 0) return refuse({ code: "P0002", message: "That move no longer exists" });
          const [m] = cashMoves.splice(k, 1);
          const e = expenses.findIndex((x) => x.id === m.fee_expense_id);
          if (e >= 0) expenses.splice(e, 1);
          return send(res, 204);
        }
        if (fn === "count_money") {
          // The register (owners and managers: a check, it posts nothing) or GCash, Maya, the bank (the owner: it sets that
          // place). The first count of a place is its opening count.
          if (role === "cashier") return refuse({ code: "42501", message: "Only owners and managers can count money" });
          const place = body.p_place;
          if (place !== "register" && !PLACES.includes(place)) return refuse({ code: "22023", message: "Pick what you counted: the register, GCash, Maya or Bank" });
          if (place !== "register" && role !== "owner") return refuse({ code: "42501", message: "Only the owner counts GCash, Maya and the bank" });
          const counted = Number(body.p_counted_cents);
          if (!(counted >= 0 && counted <= 100000000000)) return refuse({ code: "22023", message: "Enter what you counted, ₱0 or more" });
          const { end, now } = financeNow();
          const expected = place === "register" ? end.cash - now.wallets.noncash_cents : now.wallets.places[place].cents;
          const kind = counts.some((c) => c.place === place) ? "count" : "opening";
          const id = crypto.randomUUID();
          counts.push({ id, place, kind, counted_cents: counted, expected_cents: expected, counted_on: today8(), note: body.p_note || null, created_at: nowIso() });
          return send(res, 200, { id, kind, expected_cents: expected, difference_cents: counted - expected });
        }
        if (fn === "delete_money_count") {
          if (role === "cashier") return refuse({ code: "42501", message: "Only owners and managers can count money" });
          const k = counts.findIndex((x) => x.id === body.p_id);
          if (k < 0) return refuse({ code: "P0002", message: "That count no longer exists" });
          if (counts[k].place !== "register" && role !== "owner") return refuse({ code: "42501", message: "Only the owner counts GCash, Maya and the bank" });
          counts.splice(k, 1);
          return send(res, 204);
        }
        if (fn === "update_batch_details") {
          const b = batches.find((x) => x.id === body.p_batch);
          const ordered = "ordered_on" in body.p ? body.p.ordered_on || null : b.ordered_on ?? null;
          if (ordered && body.p.received_on && ordered > body.p.received_on)
            return send(res, 400, { code: "22023", message: `It can't arrive before it was ordered (${dayMon(ordered)}). Pick that day or later.` });
          Object.assign(b, { supplier: body.p.supplier || null, ordered_on: ordered, note: body.p.note || null, ...(b.received_on ? { received_on: body.p.received_on } : {}) });
          return send(res, 204);
        }
        if (fn === "delete_expense") {
          const k = expenses.findIndex((e) => e.id === body.p_id);
          if (k >= 0) expenses.splice(k, 1);
          return send(res, 204);
        }
        if (fn === "import_products") {
          // Same answers as the database function for what the tests use: example rows, missing name or price,
          // pesos as typed (₱, PHP, P, commas only between thousands), names with extra spaces, products already in
          // the app (and whether they're for sale), the same product twice, a barcode Excel turned into 4.8E+12, a
          // barcode already taken; all or nothing. A row with barcode RACE-1 checks fine, but when it is added another
          // phone has just taken that barcode (as if added between the check and Add).
          const sq = (x) => (x || "").replace(/\s+/g, " ").trim();
          const keyOf = (b, n, v) => [b, n, v].map((x) => sq(x).toLowerCase()).join("|");
          const err = (r, message) => ({ row_no: r.row_no, status: "error", message, product_id: null });
          const peso = (x) => {
            const t = (x || "").replace(/php|[₱\s]/gi, "").replace(/^p(?=\d)/i, "");
            return /^(\d{1,3}(,\d{3})+|\d{1,7})(\.\d{1,2})?$/.test(t) ? Math.round(Number(t.replace(/,/g, "")) * 100) : null;
          };
          if (body.p_commit && (body.p_rows || []).some((r) => (r.barcode || "").trim() === "RACE-1") && !products.some((p) => p.barcode === "RACE-1")) {
            products.push({ id: crypto.randomUUID(), brand: "Other", name: "Phone", variant: null, on_hand: 0, reorder_at: 5, category_id: null, photo_path: null, active: true, price_cents: 100, barcode: "RACE-1" });
          }
          const seen = new Map();
          const out = (Array.isArray(body.p_rows) ? body.p_rows : []).map((r) => {
            const cat = sq(r.category), brand = sq(r.brand), name = sq(r.name);
            const variant = sq(r.variant), barcode = (r.barcode || "").trim();
            if (cat.toLowerCase() === "example" || brand.toLowerCase() === "example") return { row_no: r.row_no, status: "example", message: "Example row: skipped", product_id: null };
            const price = peso(r.price);
            if (!name) return err(r, "Add the product name.");
            if (price === null) return err(r, "Enter the selling price in pesos, e.g. 340.");
            const k = keyOf(brand, name, variant);
            const existing = products.find((p) => keyOf(p.brand, p.name, p.variant) === k);
            if (existing) return { row_no: r.row_no, status: "exists", message: existing.active ? "Already in the app: skipped" : "Already in the app (Not for sale): skipped", product_id: existing.id };
            if (seen.has(k)) return err(r, `Same product as row ${seen.get(k)}.`);
            if (/^\d+(\.\d+)?e\+\d+$/i.test(barcode)) return err(r, `Excel changed this barcode to ${barcode}. Set the Barcode column to Text, type the barcode again and save.`);
            if (barcode && products.some((p) => p.barcode === barcode)) return err(r, `Another product already has barcode ${barcode}.`);
            seen.set(k, r.row_no);
            return { row_no: r.row_no, status: "new", message: null, product_id: null,
              add: { cat, brand, name, variant, barcode, price_cents: price, active: !/^(no|n|false|0)$/i.test((r.for_sale || "").trim()) } };
          });
          if (body.p_commit) {
            const bad = out.filter((o) => o.status === "error").length;
            if (bad) return send(res, 400, { code: "22023", message: bad === 1 ? "Nothing was added: 1 row needs fixing (marked Fix this). Fix it, then choose the file again." : `Nothing was added: ${bad} rows need fixing (marked Fix this). Fix them, then choose the file again.` });
            for (const o of out.filter((x) => x.status === "new")) {
              const a = o.add;
              let catId = null;
              if (a.cat) {
                const found = [...baseCategories, ...extraCategories].find((c) => c.name.toLowerCase() === a.cat.toLowerCase());
                catId = found ? found.id : crypto.randomUUID();
                if (!found) extraCategories.push({ id: catId, name: a.cat });
              }
              o.product_id = crypto.randomUUID();
              products.push({ id: o.product_id, brand: a.brand || null, name: a.name, variant: a.variant || null, on_hand: 0, reorder_at: 5,
                category_id: catId, photo_path: null, active: a.active, price_cents: a.price_cents, barcode: a.barcode || null });
            }
          }
          return send(res, 200, out.map(({ add, ...o }) => o));
        }
        if (fn === "set_profit_split") {
          split.split_owner_parts = body.p_owner_parts;
          split.split_manager_parts = body.p_manager_parts;
          return send(res, 204);
        }
        if (fn === "set_batch_costs") {
          Object.assign(batches.find((b) => b.id === body.p_batch), body.p);
          return send(res, 204);
        }
        if (fn === "set_restock_plan") {
          settings.restock_lead_days = body.p_lead_days;
          settings.restock_buffer_days = body.p_buffer_days;
          settings.restock_cover_days = body.p_cover_days;
          return send(res, 204);
        }
        if (fn === "set_reorder_levels") {
          let n = 0;
          for (const l of body.p) {
            const x = products.find((q) => q.id === l.product_id);
            if (x && x.reorder_at !== l.reorder_at) {
              x.reorder_at = l.reorder_at;
              n++;
            }
          }
          return send(res, 200, n);
        }
        if (fn === "finance_report") {
          const start = finDerive(finTotals(body.p_from <= "2026-10-27" ? "before" : "before"));
          // finance_now: the order of money, where the money is (wallets) and what the register should hold.
          const { end, now } = financeNow();
          // RESELLER=1: the reseller orders (12 Dec), already inside sales, net and cost of goods sold.
          if (RESELLER) {
            Object.assign(start, { reseller_orders: 0, reseller_pieces: 0, reseller_net: 0, reseller_cogs: 0 });
            Object.assign(end, { reseller_orders: 1, reseller_pieces: 5, reseller_net: 124000, reseller_cogs: 110000 });
          }
          const suppliers = batches
            .filter((b) => !b.received_on || batchCost(b) !== paidOn(b.id))
            .map((b) => ({ batch_id: b.id, batch_no: b.batch_no, cost_cents: batchCost(b), paid_cents: paidOn(b.id), owed_cents: batchCost(b) - paidOn(b.id), on_the_way: !b.received_on, ordered_on: b.ordered_on || b.received_on, received_on: b.received_on || null }));
          return send(res, 200, { from: body.p_from, to: body.p_to, start, end, first_day: "2026-10-27", suppliers, now,
            receivables: [{ sale_id: "66666666-0000-4000-8000-000000000001", customer_name: "BUYER A", cents: 96000, days: 7 }, { sale_id: "66666666-0000-4000-8000-000000000002", customer_name: "BUYER B", cents: 32000, days: 6 }] });
        }
        if (fn === "add_capital") {
          // Owner only; to be paid back unless the owner keeps it in; which place it went into.
          if (role !== "owner") return refuse({ code: "42501", message: "Only the owner can record capital" });
          const w = body.p_wallet ?? "cash";
          if (!isPlace(w)) return refuse({ code: "22023", message: "Pick where the money came from: Cash, GCash, Maya or Bank" });
          capital.push({ id: crypto.randomUUID(), amount_cents: body.p_amount_cents, note: body.p_note || null, put_in_on: body.p_put_in_on || today8(), pay_back: body.p_pay_back ?? true, wallet: w, created_at: nowIso() });
          return send(res, 200, capital.at(-1).id);
        }
        if (fn === "delete_capital") {
          const i = capital.findIndex((c) => c.id === body.p_id);
          if (i >= 0) {
            const [gone] = capital.splice(i, 1);
            const guard = debtGuard();
            if (guard) {
              capital.splice(i, 0, gone);
              return refuse(guard);
            }
          }
          return send(res, 204);
        }
        if (fn === "set_tax_rate") {
          taxBp = body.p_bp;
          taxSaved = true;
          return send(res, 204);
        }
        if (fn === "set_restock_set_aside") {
          setAsides.push({ amount_cents: body.p_amount_cents, note: body.p_note || null, created_at: new Date().toISOString() });
          return send(res, 200, crypto.randomUUID());
        }
        return send(res, 200, null);
      }

      if (p.startsWith("/rest/v1/")) {
        const table = p.slice("/rest/v1/".length);
        if (table === "profiles") return rows([{ id: USER_ID, full_name: "Test Owner", role, active: true }]);
        if (table === "categories") return rows([...baseCategories, ...extraCategories]);
        if (table === "settings") return rows([{ ...settings, ...split, tax_rate_bp: taxBp }]);
        if (table === "expenses") return rows(expenses);
        if (table === "sale_payments") {
          const [from, to] = ["gte", "lte"].map((op) => url.searchParams.getAll("business_date").find((v) => v.startsWith(op + "."))?.slice(op.length + 1));
          // Like the database: staff read only today's sales, so not the payments on earlier days' sales.
          return rows(salePays.filter((x) => inRange(x.business_date, from ?? "", to ?? "9999") && (role !== "cashier" || x.sales.business_date === today8())));
        }
        if (table === "sales") {
          // RESELLER=1: today's #8 and #9 (the Sales tab's list, or one by id=eq. for the sale page); otherwise none.
          const q = url.searchParams;
          const [from, to] = ["gte", "lte"].map((op) => q.getAll("business_date").find((v) => v.startsWith(op + "."))?.slice(op.length + 1));
          const id = (q.get("id") || "").replace(/^eq\./, "");
          const made = [...madeSales.values()].find((x) => x.answer.id === id);
          if (made) return rows([{ id, payment_method: made.method }]);
          return rows(salesToday.filter((x) => (!id || x.id === id) && inRange(x.business_date, from ?? "", to ?? "9999")));
        }
        if (table === "fund_releases") return rows(releases);
        if (table === "capital_contributions") return rows([...capital].sort((a, b) => b.put_in_on.localeCompare(a.put_in_on)));
        // Pay-backs to the owner, newest first; moves to cash with their fee (expenses embedded, to-one) and counts, the
        // last 10 of each.
        const newest = (d) => (a, b) => b[d].localeCompare(a[d]) || b.created_at.localeCompare(a.created_at);
        if (table === "owner_repayments") return rows([...repayments].sort(newest("paid_on")));
        if (table === "cash_moves")
          return rows([...cashMoves].sort(newest("moved_on")).slice(0, 10).map((m) => {
            const e = expenses.find((x) => x.id === m.fee_expense_id);
            return { ...m, fee: e ? { amount_cents: e.amount_cents } : null };
          }));
        if (table === "money_counts") return rows([...counts].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10));
        if (table === "reservations") {
          const q = url.searchParams;
          const eq = (k) => (q.get(k) || "").replace(/^eq\./, "");
          return rows(reservations.filter((r) => (!eq("status") || r.status === eq("status")) && (!eq("product_id") || r.product_id === eq("product_id")) && (!eq("id") || r.id === eq("id"))));
        }
        if (table === "stock_movements") {
          const q = url.searchParams;
          const pid = (q.get("product_id") || "").replace(/^eq\./, "");
          const bid = q.get("batch_id") || "";
          const kinds = (q.get("kind") || "").replace(/^in\.\(|\)$/g, "").split(",").filter(Boolean);
          let list = movements.filter(
            (m) =>
              (!pid || m.product_id === pid) &&
              (!kinds.length || kinds.includes(m.kind)) &&
              (!bid || (bid === "is.null" ? m.batch_id === null : bid === "not.is.null" ? m.batch_id !== null : `eq.${m.batch_id}` === bid)),
          );
          if ((q.get("order") || "").startsWith("created_at.desc")) list = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
          else if ((q.get("order") || "").startsWith("created_at")) list = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at));
          return rows(list);
        }
        if (table === "product_costs") return rows(products.map((x) => ({ product_id: x.id, cost_cents: 21000 })));
        if (table === "stock_batches") {
          const here = url.searchParams.get("received_on");
          const list = [...batches].sort((a, b) => b.batch_no - a.batch_no).map(({ mock, ...b }) => ({ ordered_on: null, ...b }));
          return rows(here === "not.is.null" ? list.filter((b) => b.received_on) : list);
        }
        if (table === "batch_order_lines") return rows(orderLines);
        if (table === "batch_payments") {
          const src = (url.searchParams.get("source") || "").replace(/^in\.\(|\)$/g, "").split(",").filter(Boolean);
          return rows(payments.filter((x) => !src.length || src.includes(x.source)).sort((a, b) => a.paid_on.localeCompare(b.paid_on)).map(({ seed, ...x }) => x));
        }
        if (table === "products") {
          const idEq = url.searchParams.get("id");
          return rows(products.filter((x) => !idEq || `eq.${x.id}` === idEq));
        }
        return rows([]);
      }
      log.push({ unhandled: `${req.method} ${req.url}` });
      return send(res, 404, { message: "unhandled" });
    });
  })
  // MOCK_PORT: another port, to check the mock beside a running one (the app and the suites expect 54321)
  .listen(Number(process.env.MOCK_PORT) || 54321, "127.0.0.1", () => console.log(`mock on ${Number(process.env.MOCK_PORT) || 54321}`));
