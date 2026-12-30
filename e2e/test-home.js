// End-to-end: Home (the page owners and managers open on), the five-button menu and Sell at /sell, against mock-restock.js.
// Home asks for two reports and nothing else. They answer from e2e/fixtures/home_today*.json and home_report*.json (the
// database's own answers on the golden shop, e2e/fixtures/make.sh), with Can pay out worked out from the mock's own books,
// as on Money. One part a run, so each is quick (the mock needs the same ENV):
//   (none)     ROLE=owner|manager: Home's blocks and their words, every link and where it lands, the Settings button, 360 and
//              390 px in light and dark and 1280 px, no sideways scroll, taps of 44 px or more. 30 Nov 18:45: Batch 4 not
//              ordered, its order-by day passed. The other states: PLAN=otw (Batch 4 on the way and short on pick-up,
//              Batch 5 to order today too), PLAN=ahead (money to set aside for Batch 5), PLAN=nomoney (no plan, so a payout),
//              MONTH=first-week (5 Nov: October is still the month shown), OWED=1 PLAN=ahead (the owner is paid back first).
//              ROLE=cashier: staff open on Sell; Home and its reports are never asked for.
//   MENU=1     each role: the five buttons, the one lit on each page, the sub-menus (Sales, Stock), the Reports list with
//              every row and its way back, the side menu; the pages staff and managers can't open say who they are for
//   SELL=1     each role: what can be sold comes first and "Sold out" is folded, search, the cart kept across pages,
//              /?reservation= (Sell's address until 25 Dec) goes on to /sell; a sale refused because another phone reserved
//              or counted away the pieces says why and brings fresh counts
//   LATE=1     the red dot on Owed only for a Very late sale, and the Late and Very late marks on Owed (ROLE=cashier too)
//   FAIL=home_report | home_today | home_report,home_today   the rest of Home shows, Try again brings it back; a report that
//              never answers doesn't keep Home from opening
//   CASES=1    ROLE=owner|manager: answers this suite puts in place (POST /__answer): 0, 1, 3 and 5 things to do, a pick-up
//              that may be short with nobody owing, a payout and its shares, money in several places, a late batch, two
//              batches still to pay, this batch slower, faster, as usual and with nothing to compare, the first week of a
//              month, a new shop, and big numbers; each at 360 px too
//   WORDS=1    every sentence of lib/home.ts, compiled on the fly (no page, no mock)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const compiled = require("./compiled.js");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const ROLE = process.env.ROLE || "owner";
const OWNER = ROLE === "owner", STAFF = ROLE === "cashier";
const PLAN = process.env.PLAN || "";
const FAIL = (process.env.FAIL || "").split(",").filter(Boolean);
const PART = ["WORDS", "CASES", "MENU", "SELL", "LATE"].find((k) => process.env[k]) ?? (FAIL.length ? "FAIL" : STAFF ? "STAFF" : "HOME");
const REPORTS = ["home_today", "home_report", "risk_report", "batch_plan", "period_report", "shelf_report", "opportunity_report", "finance_report", "dashboard"];

const clone = (x) => JSON.parse(JSON.stringify(x));
const flat = (s) => (s ?? "").replace(/\s+/g, " ").trim();
const log = async () => (await (await fetch(`${MOCK}/__log`)).json()).log;
/** Puts { answer }, { fail: true } or { hang: true } in place of a report's own answer; nothing puts its own back. */
const put = (fn, what = {}) => fetch(`${MOCK}/__answer`, { method: "POST", body: JSON.stringify({ fn, ...what }) });

const r = [];
const TAG = `${ROLE}${["PLAN", "MONTH", "OWED", "LATE", "FAIL", "CASES", "MENU", "SELL"].filter((k) => process.env[k]).map((k) => ` ${k}=${process.env[k]}`).join("")}`;
const check = (n, ok, x = "") => { const line = `${ok ? "ok  " : "FAIL"} ${PART === "WORDS" ? "words" : TAG}: ${n}${x !== "" ? ` (${x})` : ""}`; r.push(line); console.log(line); };
/** The two are the same; when they aren't, what was there and what should be. */
const same = (n, got, want) => { const [g, w] = [got, want].map((x) => (typeof x === "string" ? x : JSON.stringify(x))); check(n, g === w, g === w ? "" : `got ${g} want ${w}`); };

// ───────── Words: lib/home.ts, every branch ─────────

function words() {
  const H = compiled("home");
  // Spaces that don't break read as plain ones.
  const eq = (n, got, want) => same(n, JSON.parse(JSON.stringify(got ?? null).replace(/\u00a0/g, " ")), want);
  const T = "2026-12-25"; // a Friday, 8:38 am
  const today = (o = {}) => ({ run_at: `${T}T00:38:01Z`, today: T, to_do: [], stock: { late_batches: [] }, next_batch: null, credit: { owed_cents: 985000 },
    payout: { can_pay_out_cents: 0, owner_cents: 0, manager_cents: 0, why: "next_batch", reserve_for: { batch_no: 6, suggested_cents: 841747, min_cents: 174300 }, reserve_cents: 0, safe_cents: 576700, suggested_cents: 0 }, ...o });
  const home = (o = {}) => ({ run_at: `${T}T00:38:01Z`, today: T, cash: { cents: 576700, register_cents: 576700, gcash_cents: 0, maya_cents: 0, bank_cents: 0 },
    sold: { today_cents: 0, yesterday_cents: 99000 }, owed: { cents: 985000, sales: 19, buyers: 15, soon_cents: 490000, soon_by: "2026-12-31" }, batch: null, month: {}, ...o });

  // To do: the words and the page each line opens.
  const line = (t, owner = true) => H.toDo(today({ to_do: [{ status: "amber", batch_no: 6, ...t }] }), owner).rows.map((x) => [x.text, x.href]);
  eq("order_now", line({ id: "order_now" }), [["Order Batch 6 today", "/restock"]]);
  eq("order_now with a batch on the way", line({ id: "order_now", batch_no: 7, on_the_way: 6 }), [["Order Batch 7 today too: Batch 6 may not be enough", "/restock"]]);
  eq("batch_late, 1 day", line({ id: "batch_late", days: 1, batch_id: "x" }), [["Batch 6 is 1 day late: ask the supplier", "/restock/batches/x"]]);
  eq("batch_late, 3 days", line({ id: "batch_late", days: 3, batch_id: "x" }), [["Batch 6 is 3 days late: ask the supplier", "/restock/batches/x"]]);
  eq("batch_late with no batch to open", line({ id: "batch_late", days: 3 }), [["Batch 6 is 3 days late: ask the supplier", "/restock?view=batches"]]);
  eq("pickup_short", line({ id: "pickup_short" }), [["Batch 6's pick-up may be short: collect first", "/collectibles"]]);
  eq("set_aside", line({ id: "set_aside" }), [["Set money aside for Batch 6", "/sales/pnl#next-restock"]]);
  for (const [sales, late, say] of [[1, "very_late", "1 sale is very late"], [2, "very_late", "2 sales are very late"], [1, "late", "1 sale is late"], [3, "late", "3 sales are late"]])
    eq(`collect, ${say}`, line({ id: "collect", cents: 69000, sales, late }), [[`Collect ₱690: ${say}`, "/collectibles"]]);
  for (const [n, at, say] of [["another day", "2026-12-28T12:06:00Z", "by Mon 28 Dec"], ["next year", "2027-01-02T12:06:00Z", "by Sat 2 Jan"],
    ["before 6 in the morning it is the evening before", "2026-12-27T17:12:00Z", "by Sun 27 Dec"], ["on the day", "2026-12-25T12:06:00Z", "today, by 8:06 pm"],
    ["on the day, past midnight", "2026-12-25T17:12:00Z", "tonight, by 1:12 am"], ["after midnight", "2026-12-24T17:12:00Z", "now, by 1:12 am"]])
    eq(`order_by, ${n}`, line({ id: "order_by", order_by: at }), [[`Order Batch 6 ${say}`, "/restock"]]);
  eq("order_by with no time", line({ id: "order_by", order_by: null }), [["Order Batch 6", "/restock"]]);
  eq("no batch number", [line({ id: "set_aside", batch_no: null })[0][0], line({ id: "pickup_short", batch_no: null })[0][0]], ["Set money aside for the next batch", "The next batch's pick-up may be short: collect first"]);
  eq("pay_owner is the owner's", [line({ id: "pay_owner", cents: 124400 }), line({ id: "pay_owner", cents: 124400 }, false)], [[["Pay yourself back ₱1,244", "/sales/pnl#owed"]], []]);
  eq("tax_rate, owner and manager", [line({ id: "tax_rate" }), line({ id: "tax_rate" }, false)], [[["Confirm the tax rate", "/sales/pnl#settings"]], [["Ask the owner to confirm the tax rate", "/sales/pnl#settings"]]]);
  const shortNow = (o) => H.toDo(today({ to_do: [{ id: "pickup_short", status: "amber", batch_no: 6 }], ...o }), true).rows.map((x) => [x.text, x.href]);
  eq("pickup_short while nobody owes anything: there is nothing to collect", shortNow({ credit: { owed_cents: 0 } }), [["Batch 6's pick-up may be short: hold payouts", "/sales/risk#money"]]);
  eq("a line the app doesn't know is left out", line({ id: "new_thing" }), []);
  const lines = (n, owner) => { const t = H.toDo(today({ to_do: Array.from({ length: n }, (_, i) => ({ id: i ? "batch_late" : "pay_owner", status: "amber", batch_no: i, days: 1, cents: 100 })) }), owner); return [t.rows, t.more].map((l) => l.map((x) => x.text.match(/yourself|\d+(?= is)/)[0]).join(" ")); };
  eq("0, 1, 3, 4 and 5 lines: the first three, and the rest", [0, 1, 3, 4, 5].map((n) => lines(n, true)), [["", ""], ["yourself", ""], ["yourself 1 2", ""], ["yourself 1 2", "3"], ["yourself 1 2", "3 4"]]);
  eq("the manager's leave the owner's line out", lines(5, false), ["1 2 3", "4"]);

  // Can pay out: the figure, and how it is shared or why it is ₱0.
  const pay = (p = {}, o = {}, owner = true) => { const t = H.tiles(today({ ...o, payout: { ...today().payout, ...p } }), home(), owner)[0]; return [t.cents, t.hint]; };
  const otw = { source: "on_the_way", batch_no: 6, cost_cents: 841747, to_pay: [6], pods: 33, devices: 20, order_by: null, expected_on: "2027-01-04", days_late: 0, pickup: { p20_cents: 1 }, status: { pickup: "green" } };
  eq("payout: the next batch first", pay(), [0, "Batch 6 comes first"]);
  eq("payout: the batch on the way and the next", pay({ reserve_for: { batch_no: 7 } }, { next_batch: otw }), [0, "Batches 6 and 7 come first"]);
  eq("payout: the batch on the way, no plan after it", pay({ reserve_for: null }, { next_batch: otw }), [0, "Batch 6 comes first"]);
  eq("payout: a batch on the way that is paid", pay({ reserve_for: { batch_no: 7 } }, { next_batch: { ...otw, cost_cents: 0, to_pay: null } }), [0, "Batch 7 comes first"]);
  eq("payout: two batches on the way still to pay, and the next", [[6, 7], [7, 6]].map((to_pay) => pay({ reserve_for: { batch_no: 8 } }, { next_batch: { ...otw, to_pay } })[1]), ["Batches 6, 7 and 8 come first", "Batches 6, 7 and 8 come first"]);
  eq("payout: the first on the way is paid, the second isn't", pay({ reserve_for: { batch_no: 8 } }, { next_batch: { ...otw, cost_cents: 0, to_pay: [7] } }), [0, "Batches 7 and 8 come first"]);
  eq("payout: no plan", pay({ reserve_for: null }), [0, "The next batch comes first"]);
  eq("payout: tax and suppliers take it all: only what there is is named", [[76500, 0], [0, 500000], [76500, 500000]].map(([tax_cents, suppliers_cents]) => pay({ why: "bills", tax_cents, suppliers_cents })[1]),
    ["tax comes first", "suppliers come first", "tax and suppliers come first"]);
  eq("payout: the bill of the batch on the way takes it all: the batches", pay({ why: "bills", suppliers_cents: 841747, reserve_for: { batch_no: 7 } }, { next_batch: otw }), [0, "Batches 6 and 7 come first"]);
  eq("payout: no cash", pay({ why: "no_cash" }), [0, "no cash on hand"]);
  eq("payout: the owner is owed", [pay({ why: "owner_owed" })[1], pay({ why: "owner_owed" }, {}, false)[1], pay({ why: "owner_owed" }, { next_batch: otw })[1]], ["you are paid back first", "the owner is paid back first", "you are paid back first"]);
  eq("payout: no profit", pay({ why: "no_profit" }), [0, "no profit kept yet"]);
  eq("payout: the shares", pay({ can_pay_out_cents: 300000, owner_cents: 200000, manager_cents: 100000, why: null }), [300000, "owner ₱2,000 · manager ₱1,000"]);
  eq("payout: the shares add up to the figure shown", pay({ can_pay_out_cents: 301250, owner_cents: 200833, manager_cents: 100417, why: null }), [301300, "owner ₱2,009 · manager ₱1,004"]);

  // The other tiles.
  const cash = (register_cents, gcash_cents = 0, maya_cents = 0, bank_cents = 0) => H.cashHint({ cents: register_cents + gcash_cents + maya_cents + bank_cents, register_cents, gcash_cents, maya_cents, bank_cents });
  eq("cash in one place", [cash(576700), cash(0, 76700), cash(0, 0, 900), cash(0, 0, 0, 5000), cash(0), cash(-30, 5000)], ["all in the register", "all in GCash", "all in Maya", "all in the bank", "the register is empty", "all in GCash"]);
  eq("cash in several places", [cash(500000, 76700), cash(100000, 200000, 300000, 400000)], ["register ₱5,000 · GCash ₱767", "register ₱1,000 · GCash ₱2,000 · Maya ₱3,000 · bank ₱4,000"]);
  eq("a register below ₱0", [cash(-20000), cash(-20000, 90000)], ["the register is below ₱0", "register −₱200 · GCash ₱900"]);
  eq("cash is red only then", [-4500, -30, 0, 576700].map((n) => H.tiles(null, home({ cash: { cents: n, register_cents: n, gcash_cents: 0, maya_cents: 0, bank_cents: 0 } }), true)[1].alert), [true, false, false, false]);
  const owed = (cents, soon_cents) => H.owedHint({ cents, soon_cents, soon_by: "2026-12-31" });
  eq("owed by buyers", [owed(985000, 490000), owed(9000, 0), owed(0, 0)], ["about ₱4,900 by Thu 31 Dec", "little likely by Thu 31 Dec", "nobody owes anything"]);
  eq("tiles whose report didn't load", [H.tiles(null, home(), true), H.tiles(today(), null, true)].map((t) => t.map((x) => (x.cents === null ? x.hint : "shown"))),
    [["couldn't load this", "shown", "shown", "shown"], ["shown", "couldn't load this", "couldn't load this", "couldn't load this"]]);

  // Next batch: the plan.
  const plan = (o = {}) => ({ source: "plan", batch_no: 6, cost_cents: 841747, pods: 33, devices: 20, order_by: "2026-12-28T12:06:00Z", order_by_status: "green", order_at_pods: 32, pods_left: 44, expected_on: null, days_late: null, pickup: { p20_cents: 1191235 }, status: { pickup: "green" }, ...o });
  const next = (o, late = []) => H.nextBatch(today({ next_batch: o, stock: { late_batches: late } }));
  const OUTLAST = "That way the pods outlast the delivery 9 times in 10.", EACH = "Each day later, the pods are more likely to run out before it comes.";
  eq("the plan, on track", next(plan()), { rag: "green", title: "Order Batch 6 by Mon 28 Dec", hint: `Or sooner, when 32 pods are left (44 now). ${OUTLAST}`,
    lines: [{ key: "order", label: "33 pods + 20 devices", value: "₱8,417", rag: null }, { key: "money", label: "Money by pick-up", note: "(4 times in 5)", value: "₱11,900 or more", rag: null }] });
  eq("one pod, one device", (({ hint, lines: [l] }) => [l.label, hint])(next(plan({ pods: 1, devices: 1, order_at_pods: 1, pods_left: 3 }))), ["1 pod + 1 device", `Or sooner, when 1 pod is left (3 now). ${OUTLAST}`]);
  eq("only devices", next(plan({ pods: 0 })).lines[0].label, "20 devices");
  eq("no pods to order at", next(plan({ order_at_pods: null, pods_left: null })).hint, OUTLAST);
  eq("the pods are down to it already", next(plan({ pods_left: 32, order_by_status: "amber" })).hint, `Order it now: 32 pods are left. ${OUTLAST}`);
  eq("its day passed", (({ rag, title, hint }) => [rag, title, hint])(next(plan({ order_by_status: "red", order_by: "2026-12-24T12:06:00Z", pods_left: 20 }))), ["red", "Order Batch 6 today", `Its order-by day was Thu 24 Dec. ${EACH}`]);
  eq("its time passed today", next(plan({ order_by_status: "red", order_by: "2026-12-25T00:06:00Z", pods_left: 31 })).hint, `The time to order it by was 8:06 am. ${EACH}`);
  eq("no pods left", next(plan({ order_by_status: "red", pods_left: 0 })).hint, "No pods are left on the shelf.");
  eq("the money's chip only when it isn't On track", ["green", "amber", "red"].map((pickup) => next(plan({ status: { pickup } })).lines[1].rag), [null, "amber", "red"]);
  eq("money rounded down, so the words stay true", [1191235, 1190000, 99999, 5050, 900, 0, -5000].map(H.orMore), ["₱11,900 or more", "₱11,900 or more", "₱990 or more", "₱50 or more", "₱0", "₱0", "₱0"]);
  eq("nothing to plan from", [next(null), next(plan({ order_by: null }))], [null, null]);
  // Next batch: the one on the way.
  eq("on the way", next(otw), { rag: "green", title: "Batch 6 is on the way", hint: "Due about Mon 4 Jan.", lines: [{ key: "coming", label: "Coming", value: "33 pods + 20 devices", rag: null }, { key: "to-pay", label: "Still to pay", value: "₱8,417", rag: null }] });
  eq("on the way: its day", [{ expected_on: T }, { expected_on: "2026-12-24" }, { expected_on: "2026-12-24", days_late: 1 }, { expected_on: "2026-12-22", days_late: 3 }, { expected_on: null }].map((o) => next({ ...otw, ...o }).hint),
    ["Due today.", "It was due Thu 24 Dec.", "1 day late: it was due Thu 24 Dec.", "3 days late: it was due Tue 22 Dec.", null]);
  eq("on the way, late: Risks' status", next({ ...otw, days_late: 3 }, [{ batch_no: 6, status: "red" }]).rag, "red");

  // This batch.
  const batch = (b = {}) => H.thisBatch(home({ batch: { batch_no: 5, batch_id: "x", days: 1.72, sold: 6, low: 2, high: 17, earlier: 4, status: "usual", ...b } }));
  eq("this batch, usual", batch(), { id: "x", title: "Batch 5 so far", lead: "6 pods sold in 1.7 days", chip: { rag: "green", word: "Usual" }, range: { text: "Earlier batches had sold 2 to 17 by this time.", from: 10, to: 85, at: 30 } });
  eq("slower is a Watch, faster On track", [batch({ status: "slower" }).chip, batch({ status: "faster" }).chip], [{ rag: "amber", word: "Slower" }, { rag: "green", word: "Faster" }]);
  eq("too few batches to compare: no chip, no range", (({ chip, range }) => [chip, range])(batch({ status: null, low: null, high: null })), [null, null]);
  eq("pods and days", [{ sold: 0 }, { sold: 1, days: 1 }, { days: 0.21 }, { days: 0.01 }, { days: 0.97 }, { days: 0.93 }, { days: 12.04 }].map((b) => batch(b).lead),
    ["No pods sold in 1.7 days", "1 pod sold in 1 day", "6 pods sold in 5 hours", "6 pods sold in 1 hour", "6 pods sold in 1 day", "6 pods sold in 22 hours", "6 pods sold in 12 days"]);
  eq("the range's words", [batch({ low: 5, high: 5 }), batch({ low: 0, high: 0, sold: 0 })].map((b) => b.range.text), ["Earlier batches had sold 5 by this time.", "Earlier batches had sold none by this time."]);
  eq("the dot stays on the bar", [batch({ sold: 0 }), batch({ sold: 40, status: "faster" })].map((b) => b.range.at), [0, 85]);
  eq("no batch yet", H.thisBatch(home()), null);

  // The month.
  const M = { back: 0, from: "2026-12-01", to: T, prev_from: "2026-11-01", prev_to: "2026-11-30", net_profit: { cur: 898807, prev: 1014860 }, sold_a_day: { cur: 97920, prev: 75867 }, margin_pct: { cur: 49.8, prev: 47.8 },
    lost: { cur: 56776, prev: 267000, status: "amber" }, made: { cur: 231700, prev: 544200, status: "green" }, owed_days: { cur: 8.33, prev: 12.67, usual: 9, status: "green" } };
  const month = (o = {}) => { const m = H.month(home({ month: { ...M, ...o } })); return { title: m.title, before: m.before, rows: m.rows.map((x) => [x.label, x.value, x.prev, x.rag]) }; };
  eq("the month so far", month(), { title: "December so far", before: "November", rows: [["Net profit", "₱8,988", "₱10,149", null], ["Sold a day", "₱979", "₱759", null], ["Gross margin", "49.8%", "47.8%", null],
    ["Lost to empty shelves", "about ₱568", "about ₱2,670", "amber"], ["Cash from running the shop", "₱2,317", "₱5,442", "green"], ["Owed, in days of sales", "8.3 days", "12.7 days", "green"]] });
  const named = (o) => { const m = month(o); return [m.title, m.before]; };
  eq("the first week of the next month", named({ back: 1 }), ["December", "November"]);
  eq("January after December", named({ from: "2027-01-01", prev_from: "2026-12-01" }), ["January so far", "December"]);
  const alone = { ...Object.fromEntries(["net_profit", "sold_a_day", "margin_pct", "lost", "made", "owed_days"].map((k) => [k, { ...M[k], prev: null }])), prev_from: null, prev_to: null };
  eq("the shop's first month: nothing under the figures", (({ before, rows }) => [before, rows.map((x) => x[2])])(month(alone)), [null, [null, null, null, null, null, null]]);
  eq("figures not known", [month({ margin_pct: { cur: null, prev: 47.8 } }).rows[2], month({ owed_days: { cur: 3, prev: null, usual: 9, status: null } }).rows[5]], [["Gross margin", "–", "47.8%", null], ["Owed, in days of sales", "3.0 days", "–", null]]);
  eq("nothing lost, cash below ₱0, never −₱0", [month({ lost: { cur: 0, prev: 0, status: "green" } }).rows[3], month({ made: { cur: -231749, prev: -30, status: "amber" } }).rows[4]], [["Lost to empty shelves", "₱0", "₱0", "green"], ["Cash from running the shop", "−₱2,317", "₱0", "amber"]]);
  eq("when the numbers are from", ["2026-12-25T00:38:01Z", "2026-12-25T04:05:00Z", "2026-12-25T16:05:00Z"].map(H.asOfText), ["Fri 25 Dec, 8:38 am", "Fri 25 Dec, 12:05 pm", "Sat 26 Dec, 12:05 am"]);
  eq("answers that aren't Home's are refused", [H.readToday(null), H.readToday({ payout: {} }), H.readToday({ to_do: [], payout: {} }), H.readToday({ to_do: [], payout: { can_pay_out_cents: 0 } }) !== null, H.readHome(null), H.readHome({ cash: {} }), H.readHome({ cash: {}, sold: {}, owed: {}, month: {} }) !== null], [null, null, null, true, null, null, true]);
}

// ───────── Home, as it should read ─────────

const EACH_DAY = "Each day later, the pods are more likely to run out before it comes.";
const COLLECT = ["Act now", "Collect ₱340: 1 sale is very late", "/collectibles"];
const TAX = ["Watch", OWNER ? "Confirm the tax rate" : "Ask the owner to confirm the tax rate", "/sales/pnl#settings"];
const NOVEMBER = {
  asOf: "Mon 30 Nov, 6:45 pm",
  tiles: { cash: ["₱1,750", "all in the register"], sold: ["₱2,070", "yesterday ₱7,210"], owed: ["₱9,950", "about ₱3,700 by Sun 6 Dec"] },
  batch: { title: "Batch 3 so far", chip: "", lead: "17 pods sold in 2 days", range: "" },
  month: { title: "November so far", before: "October below", rows: [["Net profit", "₱9,475", "₱3,649", ""], ["Sold a day", "₱713", "₱1,536", ""], ["Gross margin", "47.7%", "47.5%", ""],
    ["Lost to empty shelves", "about ₱2,565", "₱0", "Act now"], ["Cash from running the shop", "₱3,742", "−₱2,799", "Watch"], ["Owed, in days of sales", "13.9 days", "3.5 days", "Watch"]] },
  due: true, // Monday
};
const ORDER_4 = { chip: "Act now", lead: "Order Batch 4 today", hint: `Its order-by day was Tue 24 Nov. ${EACH_DAY}`, lines: [["17 pods + 5 devices", "", "₱4,029"], ["Money by pick-up (4 times in 5)", "Watch", "₱4,000 or more"]] };
const onTheWay = (pieces, chip, toPay) => ({ chip: "On track", lead: "Batch 4 is on the way", hint: "Due about Mon 7 Dec.", lines: [["Coming", "", pieces], ["Still to pay", chip, toPay]] });
const DEFAULT = {
  todo: [["Act now", "Order Batch 4 today", "/restock"], COLLECT, ["Watch", "Batch 4's pick-up may be short: collect first", "/collectibles"]], rest: [TAX],
  pay: ["₱0", "Batch 4 comes first"], next: ORDER_4,
};
const STATE = {
  "": DEFAULT,
  "PLAN=otw": {
    todo: [["Act now", "Order Batch 5 today too: Batch 4 may not be enough", "/restock"], ["Act now", "Batch 4's pick-up may be short: collect first", "/collectibles"], COLLECT], rest: [TAX],
    pay: ["₱0", "Batches 4 and 5 come first"], next: onTheWay("23 pods + 8 devices", "Act now", "₱5,639"), asOf: "Mon 30 Nov, 6:47 pm",
  },
  "PLAN=ahead": {
    todo: [["Act now", "Set money aside for Batch 5", "/sales/pnl#next-restock"], COLLECT, TAX], rest: [],
    pay: ["₱0", "Batches 4 and 5 come first"], next: onTheWay("50 pods + 10 devices", "", "₱10,494"), asOf: "Mon 30 Nov, 6:47 pm",
  },
  // The owner is owed ₱1,244: paid back before any payout. Only the owner has the line.
  "PLAN=ahead OWED=1": {
    todo: [["Act now", "Set money aside for Batch 5", "/sales/pnl#next-restock"], COLLECT, OWNER ? ["Watch", "Pay yourself back ₱1,244", "/sales/pnl#owed"] : TAX], rest: OWNER ? [TAX] : [],
    pay: ["₱0", OWNER ? "you are paid back first" : "the owner is paid back first"], next: onTheWay("50 pods + 10 devices", "", "₱10,494"), asOf: "Mon 30 Nov, 6:47 pm",
  },
  "PLAN=nomoney": { todo: [COLLECT, TAX], rest: [], pay: ["₱1,898", "owner ₱1,265 · manager ₱633"], next: null },
  // home_report on Thu 5 Nov: October is still the month shown, the shop's first (nothing before it), and it isn't Monday.
  "MONTH=first-week": {
    ...DEFAULT, asOf: "Thu 5 Nov, 6:45 pm", due: false,
    tiles: { cash: ["₱4,800", "all in the register"], sold: ["₱0", "yesterday ₱320"], owed: ["₱4,800", "about ₱3,500 by Wed 11 Nov"] },
    batch: { title: "Batch 1 so far", chip: "", lead: "29 pods sold in 9.4 days", range: "" },
    month: { title: "October", before: "", rows: [["Net profit", "₱3,649", "", ""], ["Sold a day", "₱1,536", "", ""], ["Gross margin", "47.5%", "", ""],
      ["Lost to empty shelves", "₱0", "", "On track"], ["Cash from running the shop", "−₱2,799", "", "Watch"], ["Owed, in days of sales", "3.5 days", "", "On track"]] },
  },
};
/** Where each of Home's links lands: the page's title, and the card its #name puts on the screen. */
const LANDS = {
  "/restock": ["Next batch"], "/restock?view=batches": ["Batches"], "/sales/report": ["Compare batches"], "/collectibles": ["Owed by buyers"], "/sales": ["Sales"], "/sales/scorecard": ["Weekly review"],
  "/sales/pnl#distributions": ["Money", "Payouts"], "/sales/pnl#register": ["Money", "Where the money is"], "/sales/pnl#next-restock": ["Money", "Money set aside for the next batch"],
  "/sales/pnl#owed": ["Money", "Owed to the owner"], "/sales/pnl#settings": ["Money", "Settings"],
};
const landing = (href) => LANDS[href] ?? LANDS[href.split("?")[0]] ?? [];
const TILE_LINKS = ["/sales/pnl#distributions", "/sales/pnl#register", "/sales", "/collectibles"];
const NOT_LOADED = "Couldn't load this. Pull to refresh or tap Try again.";
const NO_PLAN = "No plan yet: the app needs a few days of sales.";

/** Home as the eye reads it, block by block (without the words that are for screen readers only). */
const read = (page) => page.evaluate(() => {
  const T = (e, without = "") => {
    if (!e) return "";
    const c = e.cloneNode(true);
    c.querySelectorAll(`.sr-only${without}`).forEach((x) => x.remove());
    return c.textContent.replace(/\s+/g, " ").trim();
  };
  const q = (s, root = document) => root?.querySelector(s) ?? null;
  const all = (s, f, root = document) => (root ? [...root.querySelectorAll(s)].map(f) : []);
  const card = (e) => e && { title: T(q("h2", e)), chip: T(q(".home-card__head .chip", e)), lead: T(q(".home-lead", e)) };
  const line = (a) => [T(q(".chip", a)), T(q(".home-todo__text", a)), a.getAttribute("href")];
  const next = q(".home__next a"), batch = q(".home__batch a"), month = q(".home__month .card");
  return {
    blocks: all(".home > *", (e) => e.className.match(/home__(\w+)/)?.[1]),
    asOf: T(q(".home-asof")),
    todo: all(".home__todo > .list > li > a", line),
    more: T(q(".home-more > summary")), rest: all(".home-more a", line),
    none: T(q(".home-todo-none")),
    tiles: all(".home__tiles .kpi", (a) => [T(q(".kpi__label", a)), T(q(".kpi__value", a)), all(".home-part", (p) => T(p), a).join(" · "), a.getAttribute("href")]),
    next: next && { ...card(next), href: next.getAttribute("href"), text: T(next), hint: T(q(".home-lead + p", next)),
      lines: all(".home-lines > div", (d) => [T(q("dt", d), ", .chip"), T(q("dt .chip", d)), T(q("dd", d))], next) },
    batch: batch && { ...card(batch), href: batch.getAttribute("href"), range: T(q(".home-range + p", batch)), go: T(q(".home-card__go", batch)) },
    month: month && { title: T(q("h2", month)), before: T(q(".home-card__head span", month)), taps: month.querySelectorAll("a, button").length,
      rows: all(".home-month > div", (d) => [T(q("dt", d), ", .home-month__hint"), T(q(".home-month__figs .num:not(.home-month__prev)", d)), T(q(".home-month__prev", d)), T(q(".chip", d))], month),
      hints: all(".home-month__hint", (h) => T(h), month) },
    weekly: T(q(".home__weekly")),
    notices: all("main .notice", (n) => [T(q("h2", n)), T(q("p:not(.notice__title)", n)), T(q("button", n))]),
  };
});

/** What doesn't fit: a page wider than the screen, taps under 44 px (with the room their ::after adds), words cut off. */
const fit = (page) => page.evaluate(() => {
  const name = (e) => (e.getAttribute("aria-label") || e.textContent).replace(/\s+/g, " ").trim().slice(0, 30);
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && b.right > 0 && b.bottom + scrollY > 0 && e.checkVisibility({ visibilityProperty: true }); };
  const px = (v) => (v.endsWith("px") ? Math.max(0, -parseFloat(v)) : 0);
  const small = [...document.querySelectorAll("a[href], button, summary, select, input:not([type=hidden])")].filter(seen).flatMap((e) => {
    const b = e.getBoundingClientRect(), a = getComputedStyle(e, "::after"), more = a.content !== "none" && a.position === "absolute";
    const w = b.width + (more ? px(a.left) + px(a.right) : 0), h = b.height + (more ? px(a.top) + px(a.bottom) : 0);
    return Math.round(w) < 44 || Math.round(h) < 44 ? [`${name(e)} ${Math.round(w)} x ${Math.round(h)}`] : [];
  });
  const cut = [...document.querySelectorAll("h1, h2, main p, main dt, main dd, main .chip, main .kpi__label, main .kpi__value, main .kpi__meta, main .home-todo__text, .tabbar__item")].filter(seen)
    .filter((e) => !e.classList.contains("sr-only") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map(name);
  const c = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number);
  return { wide: document.documentElement.scrollWidth - innerWidth, small, cut, dark: (c[0] + c[1] + c[2]) / 3 < 100 };
});

(async () => {
  if (PART === "WORDS") {
    words();
    process.exit(r.some((l) => l.startsWith("FAIL")) ? 1 : 0);
  }
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const errors = [];
  const open = async (width = 390, colorScheme = "light", height = width < 768 ? 844 : 900) => {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme, isMobile: width < 768, hasTouch: width < 768 });
    await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push({ what: e.message.slice(0, 160), on: p.url().replace(B, "") }));
    return p;
  };
  const page = await open();
  const h1 = (p = page) => p.locator("h1").innerText().then(flat);
  const at = (p = page) => { const u = new URL(p.url()); return u.pathname + u.search + u.hash; };
  /** The tab's title, once it is this one: after a tap it changes a moment after the page does. */
  const tab = (want) => page.waitForFunction((t) => document.title === t, want, { timeout: 5000 }).then(() => want, () => page.title());
  /** The button lit in the phone's menu, and the one in the page's sub-menu ("Sales" / "Reports"). */
  const lit = async () => (await page.locator(".tabbar [aria-current]").evaluateAll((els) => els.map((e) => e.textContent.replace(/,.*/, "").trim()))).join("+");
  const subLit = async () => (await page.locator('main nav[aria-label="Sales"] [aria-current], main nav[aria-label="Stock"] [aria-current]').allInnerTexts()).map(flat).join("+");
  /** Taps a link and waits for its page: where it is then, its title, and whether the card its #name names is on the screen. */
  const tap = async (link, href) => {
    await link.click();
    await page.waitForURL((u) => u.pathname + u.search + u.hash === href, { timeout: 15000 }).catch(() => {});
    const [title, card] = landing(href);
    if (title) await page.locator("h1", { hasText: title }).waitFor({ timeout: 15000 }).catch(() => {});
    if (!card) return { at: at(), title: await h1() };
    const id = href.split("#")[1];
    const onScreen = await page.waitForFunction((x) => { const b = document.getElementById(x)?.querySelector("h2").getBoundingClientRect(); return b && b.top >= 0 && b.bottom < innerHeight - 80; }, id, { timeout: 5000 }).then(() => true, () => false);
    return { at: at(), title: await h1(), card: flat(await page.locator(`#${id} h2`).innerText()), onScreen };
  };
  const lands = (href, x) => x.at === href && x.title === landing(href)[0] && (landing(href)[1] === undefined || (x.card === landing(href)[1] && x.onScreen));
  /** Page errors so far, put in `broken`. React's error 418 (the first drawing isn't the server's) comes once in some hundred
   *  loads with nothing wrong on the page, when its data reaches a starting React in two parts. A real difference is there
   *  every time: the page is opened again, with the same answers, and the error counts when it comes back. */
  const broken = [];
  const recheck = async () => {
    for (const e of errors.splice(0)) {
      if (/error #418/.test(e.what)) {
        const again = await open();
        for (let i = 0; i < 4; i++) { await again.goto(B + e.on); await again.waitForTimeout(250); }
        await again.context().close();
        if (errors.splice(0).length === 0) { console.log(`note ${TAG}: React error 418 once on ${e.on}, not in 4 more loads`); continue; }
      }
      broken.push(`${e.what} on ${e.on}`);
    }
  };
  const done = async () => {
    await recheck();
    check("no page errors", broken.length === 0, broken.join("; "));
    await browser.close();
    process.exit(r.some((l) => l.startsWith("FAIL")) ? 1 : 0);
  };
  /** Home against what it should say, block by block; only the blocks named are looked at. */
  const reads = (n, h, want) => {
    if (want.todo) same(`${n}: what to do, with its status and where it is done`, h.todo, want.todo);
    if (want.rest) same(`${n}: ${want.rest.length ? `the rest under "${want.rest.length} more"` : "nothing more to do than that"}`, [h.more, h.rest], [want.rest.length ? `${want.rest.length} more` : "", want.rest]);
    if (want.pay) same(`${n}: Can pay out`, h.tiles[0].slice(1, 3), want.pay);
    if (want.tiles) same(`${n}: Cash on hand, Sold today, Owed by buyers`, h.tiles.slice(1).map((t) => t.slice(1, 3)), [want.tiles.cash, want.tiles.sold, want.tiles.owed]);
    if (want.next) same(`${n}: Next batch`, h.next && { chip: h.next.chip, lead: h.next.lead, hint: h.next.hint, lines: h.next.lines }, want.next);
    if (want.next === null) same(`${n}: no plan for the next batch yet, and it says so`, [h.next.chip, h.next.text], ["", `Next batch${NO_PLAN}`]);
    if (want.batch) same(`${n}: ${want.batch.title}`, h.batch && { title: h.batch.title, chip: h.batch.chip, lead: h.batch.lead, range: h.batch.range }, want.batch);
    if (want.month) same(`${n}: ${want.month.title}, with the month before under each figure`, h.month && { title: h.month.title, before: h.month.before, rows: h.month.rows }, want.month);
  };

  // ───────── Home: ROLE=owner|manager in each of the mock's states ─────────
  if (PART === "HOME") {
    const state = ["PLAN", "OWED", "MONTH"].filter((k) => process.env[k]).map((k) => `${k}=${process.env[k]}`).join(" ");
    const want = { ...NOVEMBER, ...STATE[state] };
    const mark = (await log()).length;
    await page.goto(`${B}/`);
    check("the app opens on Home: the title, the tab and the button lit", (await h1()) === "Home" && (await page.title()) === "Home" && (await lit()) === "Home", [await h1(), await page.title(), await lit()].join(", "));
    const asked = (await log()).slice(mark).filter((l) => REPORTS.includes(l.rpc));
    same("it asks for its two reports once, with nothing to pass, and for no other", asked.map((l) => `${l.rpc} ${JSON.stringify(l.body)}`).sort(), ["home_report {}", "home_today {}"]);
    const h = await read(page);
    same("the blocks in order: to do, the money, the next batch, this batch, the month, the Weekly review", h.blocks, ["todo", "tiles", "next", "batch", "month", "weekly"]);
    same("when the numbers are from", h.asOf, want.asOf);
    reads("Home", h, want);
    same("the four figures and the pages they open", h.tiles.map((t) => `${t[0]} ${t[3]}`), ["Can pay out", "Cash on hand", "Sold today", "Owed by buyers"].map((x, i) => `${x} ${TILE_LINKS[i]}`));
    // This batch's card: the owner's opens Compare batches on it; a manager can't open that page, so theirs opens the list.
    const { batch_id } = (await (await fetch(`${MOCK}/rest/v1/rpc/home_report`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).batch;
    const batchCard = OWNER ? `/sales/report?batch=${batch_id}` : "/restock?view=batches";
    same(`Next batch opens Stock; this batch opens ${OWNER ? "Compare batches, and says so" : "Stock → Batches"}`, [h.next.href, h.batch.href, h.batch.go], ["/restock", batchCard, OWNER ? "Compare batches" : ""]);
    check("the month says what its last two figures are, and nothing in it is a button", h.month.taps === 0 && h.month.hints.join(" | ") === "Money in from sales, minus stock and running costs paid | What buyers owe, counted in days of sales", h.month.hints.join(" | "));
    same(want.due ? "the Weekly review is due on a Monday" : "the Weekly review isn't due on a Thursday", h.weekly, want.due ? "Weekly reviewdue" : "Weekly review");
    const said = flat(await page.locator("main").innerText());
    check("no buyer's name and no old name on the page", !/Buyer [A-Z]\b|\bR[1-7]\b|Register|Restock|Collectibles|Scorecard|Safe to|reserve|distribut/i.test(said.replace(/all in the register/g, "")), said);
    check("a screen reader hears each block's name", (await page.locator("main h2").allTextContents()).map(flat).join(", ") === ["To do today", "Money now", "Next batch", h.batch.title, h.month.title].join(", "));
    const more = page.locator(".home-more > summary");
    if (want.rest.length) {
      const rest = page.locator(".home-more a");
      const before = await rest.first().isVisible();
      await more.click();
      check(`"${want.rest.length} more" is closed at first; a tap opens the rest under it, on Home`, !before && (await rest.first().isVisible()) && at() === "/" && flat(await more.textContent()) === `${want.rest.length} more to do`, `${before} ${at()} ${flat(await more.textContent())}`);
      await more.click();
      check("…and a tap closes it again", !(await rest.first().isVisible()));
    }
    check("no red dot on Owed while no sale is Very late", (await page.locator(".attention-dot").count()) === 0 && flat(await page.locator(".tabbar__item", { hasText: "Owed" }).textContent()) === "Owed");
    if (!state) await page.screenshot({ path: `${__dirname}/shots/home-${ROLE}.png`, fullPage: true });

    // Every link on the page, and where it lands (once for each page or card).
    const links = await page.locator("main a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    same("Home's links", links, [...[...want.todo, ...want.rest].map((t) => t[2]), ...TILE_LINKS, "/restock", batchCard, "/sales/scorecard"]);
    const [can, why] = want.pay;
    for (const href of [...new Set(links)]) {
      await page.goto(`${B}/`);
      const link = page.locator(`main a[href="${href}"]`).first();
      if (!(await link.isVisible())) await more.click();
      const x = await tap(link, href);
      check(`tapping ${href} lands on ${landing(href).join(", ")}`, lands(href, x), JSON.stringify(x));
      if (href === "/sales/pnl#distributions") {
        const money = flat(await page.locator("main").innerText());
        check(`Money says the same: Can pay out ${can}`, new RegExp(`Can pay out ${can.replace(/[₱,]/g, "\\$&")} ${why}`, "i").test(money), money.slice(0, 260));
      }
    }

    // Settings: on a phone the button at the top right of Home.
    await page.goto(`${B}/`);
    const settings = page.locator(".topbar").getByRole("link", { name: "Settings", exact: true });
    const box = await settings.boundingBox();
    await settings.click();
    await page.waitForURL(`${B}/settings`);
    check("the Settings button, top right, opens Settings; no button of the menu is lit there", box.x + box.width > 330 && box.y < 80 && (await h1()) === (OWNER ? "Settings & staff" : "Settings") && (await lit()) === "", `${Math.round(box.x + box.width)}, ${Math.round(box.y)}: ${await h1()}`);

    // Phones in light and dark, a tablet and a computer.
    for (const [width, scheme] of [[360, "light"], [360, "dark"], [390, "light"], [390, "dark"]]) {
      const p = await open(width, scheme);
      await p.goto(`${B}/`);
      if (want.rest.length) await p.locator(".home-more > summary").click();
      const f = await fit(p);
      check(`${width} px, ${scheme}${want.rest.length ? ", the rest to do opened" : ""}: no sideways scroll, nothing cut off, every tap 44 px or more`, f.wide <= 0 && f.cut.length === 0 && f.small.length === 0 && f.dark === (scheme === "dark"), JSON.stringify(f));
      if (!state) await p.screenshot({ path: `${__dirname}/shots/home-${ROLE}-${width}-${scheme}.png`, fullPage: true });
      await p.context().close();
    }
    for (const [width, scheme] of [[800, "light"], [1280, "light"], [1280, "dark"]]) {
      const p = await open(width, scheme);
      await p.goto(`${B}/`);
      const f = await fit(p);
      const x = await p.evaluate(() => Object.fromEntries(["todo", "next", "batch", "weekly", "tiles", "month"].map((k) => [k, Math.round(document.querySelector(`.home__${k}`).getBoundingClientRect().left)])));
      const left = [x.todo, x.next, x.batch, x.weekly], right = [x.tiles, x.month];
      const columns = new Set(left).size === 1 && new Set(right).size === 1 && (width < 1024 ? x.tiles === x.todo : x.tiles > x.todo + 300);
      check(`${width} px, ${scheme}: ${width < 1024 ? "one column" : "two columns, what to do and the batches beside the money and the month"}, no sideways scroll, nothing cut off`, columns && f.wide <= 0 && f.cut.length === 0 && f.dark === (scheme === "dark"), JSON.stringify({ x, ...f, small: undefined }));
      check(`${width} px, ${scheme}: Settings is on the side menu, not on Home`, !(await p.locator(".topbar").getByRole("link", { name: "Settings" }).isVisible()) && (await p.locator(".sidenav a[href='/settings']").isVisible()));
      if (!state) await p.screenshot({ path: `${__dirname}/shots/home-${ROLE}-${width}-${scheme}.png`, fullPage: true });
      await p.context().close();
    }

    // The tax rate: saving it on Money, 0% too, takes the line off Home (owner; a manager only reads it there).
    if (!state) {
      await page.goto(`${B}/`);
      await more.click();
      await tap(page.locator(".home-more a", { hasText: TAX[1] }), TAX[2]);
      const button = page.locator("#settings").getByRole("button", { name: "Change tax rate" });
      if (OWNER) {
        await button.click();
        await page.fill("#tax-rate", "0");
        await page.getByRole("button", { name: "Save rate" }).click();
        await page.getByText("Tax rate saved.").waitFor();
        await page.goto(`${B}/`);
        const now = await read(page);
        same("the tax rate saved as 0% on Money: Home no longer asks to confirm it, and nothing more is left under the three", [now.todo, now.more], [want.todo, ""]);
      } else check("a manager gets to the tax rate, with nothing to change it", (await button.count()) === 0 && /Only the owner changes these\./.test(await page.locator("#settings").innerText()));
    }
    return done();
  }

  // ───────── Staff: the app opens on Sell ─────────
  if (PART === "STAFF") {
    const mark = (await log()).length;
    await page.goto(`${B}/`);
    check("staff open on Sell: the title, the tab and the button lit", (await h1()) === "Sell" && (await page.title()) === "Sell" && (await lit()) === "Sell", [await h1(), await page.title(), await lit()].join(", "));
    check("nothing of Home on it, and no Settings button at the top (it is in their menu)", (await page.locator(".home, .home-asof, .home-settings").count()) === 0 && (await page.locator(".topbar a[href='/settings']").count()) === 0 && (await page.locator(".tabbar a[href='/settings']").count()) === 1);
    check("the products are there to sell", (await page.locator("button.product-tile").count()) === 10 && (await page.locator(".search input").isVisible()));
    const menus = await page.locator(".tabbar a, .sidenav a").evaluateAll((els) => els.map((e) => `${e.getAttribute("aria-label") ?? e.textContent.trim()} ${e.getAttribute("href")}`));
    check("no Home in their menus; the shop's name opens Sell", !menus.some((x) => /home/i.test(x)) && menus.includes("Cloud Factory, Sell /"), menus.join(" | "));
    for (const p of ["/sell", "/sales", "/inventory", "/collectibles", "/settings"]) {
      await page.goto(B + p);
      check(`${p}: no way to Home, no figures of the shop's money`, (await page.getByRole("link", { name: /^Home\b/ }).count()) === 0 && !/Can pay out|Cash on hand|Money set aside|Net profit/i.test(await page.locator("main").innerText()));
    }
    const asked = (await log()).slice(mark).map((l) => l.rpc).filter((x) => REPORTS.includes(x));
    same("Home's reports are never asked for", asked, []);
    for (const [width, scheme] of [[360, "light"], [360, "dark"], [390, "light"], [390, "dark"], [1280, "light"]]) {
      const p = await open(width, scheme);
      await p.goto(`${B}/`);
      const f = await fit(p);
      check(`Sell at ${width} px, ${scheme}: no sideways scroll${width < 768 ? ", every tap 44 px or more" : ""}`, f.wide <= 0 && (width >= 768 || f.small.length === 0) && f.dark === (scheme === "dark"), JSON.stringify(f));
      await p.context().close();
    }
    return done();
  }

  // ───────── The menu: every page's title, the button lit, the sub-menu and the way back ─────────
  if (PART === "MENU") {
    const BATCH_1 = "/restock/batches/bbbbbbbb-0000-4000-8000-000000000001", MINT = "/inventory/00000000-0000-4000-8000-000000000010";
    /** Where the page is: its title, the button lit, the sub-menu lit (on the owner's and the manager's pages) and its way back. */
    const place = async () => page.evaluate(() => {
      const T = (e) => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
      const back = document.querySelector(".topbar--back > a");
      return [T(document.querySelector("h1")), [...document.querySelectorAll(".tabbar [aria-current]")].map(T).join("+"), [...document.querySelectorAll("main nav.segmented")].map((n) => `${n.getAttribute("aria-label")}: ${T(n.querySelector("[aria-current]"))}`).join("+"),
        back ? `${back.getAttribute("aria-label")} ${back.getAttribute("href")}` : ""];
    });
    // The way back from a product's page and its two forms: "On the shelf", called Inventory until 25 Dec.
    const same4 = (p, got, want) => same(`${p}: ${want[0]}, ${want[1] ? `${want[1]} lit` : "no button lit"}${want[2] ? `, ${want[2]}` : ""}${want[3] ? `, ‹ ${want[3].replace(/ \/.*/, "")}` : ""}`, got.map((x) => x.replace("Back to inventory", "Back to Stock")), want);
    const allButtons = () => page.locator(".tabbar a").evaluateAll((els) => els.map((e) => `${e.textContent.trim()} ${e.getAttribute("href")}`));
    const buttons = STAFF ? ["Sell /sell", "Sales /sales", "Stock /inventory", "Owed /collectibles", "Settings /settings"] : ["Home /", "Sell /sell", "Sales /sales", "Stock /inventory", "Owed /collectibles"];
    const PAGES = STAFF ? [
      ["/", "Sell", "Sell", "", ""], ["/sell", "Sell", "Sell", "", ""], ["/sales", "Sales", "Sales", "", ""], ["/inventory", "Stock", "Stock", "", ""],
      [MINT, "XBLACK MAX Pods · Mint", "Stock", "", "Back to Stock /inventory"], ["/collectibles", "Owed by buyers", "Owed", "", ""], ["/settings", "Settings", "Settings", "", ""], ["/help", "Help", "", "Help: Handbook", ""],
    ] : [
      ["/", "Home", "Home", "", ""], ["/sell", "Sell", "Sell", "", ""],
      ["/sales", "Sales", "Sales", "Sales: Today", ""], ["/sales/pnl", "Money", "Sales", "Sales: Money", ""], ["/restock/expenses", "Expenses", "Sales", "Sales: Expenses", ""], ["/sales/reports", "Reports", "Sales", "Sales: Reports", ""],
      ["/inventory", "On the shelf", "Stock", "Stock: On the shelf", ""], ["/restock", "Next batch", "Stock", "Stock: Next batch", ""], ["/restock?view=batches", "Batches", "Stock", "Stock: Batches", ""],
      ["/restock/order", "Order stock", "Stock", "", "Back to Next batch /restock"], ["/restock/receive", "Receive batch", "Stock", "", "Back to Next batch /restock"], [BATCH_1, "Batch 1", "Stock", "", "Back to batches /restock?view=batches"],
      [MINT, "XBLACK MAX Pods · Mint", "Stock", "", "Back to Stock /inventory"], ["/inventory/new", "Add product", "Stock", "", "Back to Stock /inventory"], ["/inventory/import", "Import products", "Stock", "", "Back to Stock /inventory"],
      ["/collectibles", "Owed by buyers", "Owed", "", ""], ["/settings", OWNER ? "Settings & staff" : "Settings", "", "", ""], ["/help", "Help", "", "Help: Handbook", ""], ...(OWNER ? [["/activity", "Activity log", "", "", ""]] : []),
    ];
    const start = (await log()).length;
    for (const [p, ...want] of PAGES) {
      await page.goto(B + p);
      same4(p, await place(), want);
    }

    // The five buttons, tapped one after the other from the page the app opens on.
    await page.goto(`${B}/`);
    same("the five buttons", await allButtons(), buttons);
    for (const b of [...buttons.slice(1), buttons[0]]) {
      const [name, href] = b.split(" ");
      await page.locator(".tabbar a", { hasText: name }).click();
      await page.waitForURL(B + href);
      const want = PAGES.find(([p]) => p === href);
      await page.locator("h1", { hasText: want[1] }).waitFor();
      check(`the ${name} button opens ${want[1]} and lights up`, (await h1()) === want[1] && (await lit()) === name && (await tab(want[1])) === want[1], [await h1(), await lit(), await page.title()].join(", "));
    }

    // Pages this role can't open: who they are for, and the way back to Sell. The other roles' figures are never asked for.
    const BOSSES = "owners and managers";
    const CLOSED = [["/activity", "Activity log", "The activity log", "the owner", ""], ["/sales/report", "Compare batches", "Comparing batches", "the owner", "Sales"], ...(STAFF ? [
      ["/sales/pnl", "Money", "This page", BOSSES, "Sales"], ["/sales/pnl?view=pl", "Profit & loss", "This page", BOSSES, "Sales"], ["/sales/reports", "Reports", "This page", BOSSES, "Sales"], ["/restock/expenses", "Expenses", "This page", BOSSES, "Sales"],
      ["/sales/scorecard", "Weekly review", "The weekly review", BOSSES, "Sales"], ["/sales/opportunity", "Empty shelves", "This report", BOSSES, "Sales"], ["/sales/risk", "Risks", "This report", BOSSES, "Sales"], ["/sales/dashboard", "Trends", "This report", BOSSES, "Sales"],
      ["/restock", "Next batch", "This page", BOSSES, "Stock"], ["/restock?view=batches", "Batches", "This page", BOSSES, "Stock"], ["/restock/order", "Order stock", "Ordering stock", BOSSES, "Stock"], ["/restock/receive", "Receive batch", "Receiving stock", BOSSES, "Stock"],
      [BATCH_1, "Batch", "Batches", BOSSES, "Stock"], ["/inventory/new", "Add product", "Adding products", BOSSES, "Stock"]] : [])];
    if (!OWNER) {
      const mark = (await log()).length;
      for (const [p, title, what, who, button] of CLOSED) {
        await page.goto(B + p);
        const said = flat(await page.locator("main").innerText());
        same(`${p} says who it is for`, [await h1(), await lit(), said, await page.locator("main a").evaluateAll((els) => els.map((e) => e.getAttribute("href")).join())], [title, button, `${what} is for ${who}. Ask the owner if you need access. Back to Sell`, "/sell"]);
      }
      const asked = (await log()).slice(mark).map((l) => l.rpc).filter((x) => REPORTS.includes(x) || /report|statement|activity/.test(x ?? ""));
      same("…and nothing of them is asked for", asked, []);
      await page.getByRole("link", { name: "Back to Sell" }).click();
      await page.waitForURL(`${B}/sell`);
      check("Back to Sell opens Sell", (await h1()) === "Sell");
    }
    if (STAFF) {
      const asked = (await log()).slice(start).map((l) => l.rpc).filter((x) => REPORTS.includes(x));
      same("no report is asked for on any page staff open", asked, []);
      const p = await open(1280);
      await p.goto(`${B}/`);
      same("the side menu", await p.locator(".sidenav__list a").allTextContents(), ["Sell", "Sales", "Stock", "Owed", "Settings"]);
      check("…with Sell lit, and Help & SOPs under it", flat(await p.locator(".sidenav [aria-current]").textContent()) === "Sell" && (await p.locator(".sidenav a[href='/help']").isVisible()));
      return done();
    }

    // The sub-menus, tapped.
    for (const [first, names] of [["/sales", [["Money", "/sales/pnl", "Money"], ["Expenses", "/restock/expenses", "Expenses"], ["Reports", "/sales/reports", "Reports"], ["Today", "/sales", "Sales"]]], ["/inventory", [["Next batch", "/restock", "Next batch"], ["Batches", "/restock?view=batches", "Batches"], ["On the shelf", "/inventory", "On the shelf"]]]]) {
      await page.goto(B + first);
      const menu = page.locator("main nav.segmented");
      const label = first === "/sales" ? "Sales" : "Stock";
      same(`${label}'s sub-menu`, [await menu.getAttribute("aria-label"), ...(await menu.locator("a").allTextContents()).map(flat)], [label, ...(first === "/sales" ? ["Today", "Money", "Expenses", "Reports"] : ["On the shelf", "Next batch", "Batches"])]);
      for (const [name, href, title] of names) {
        await menu.getByRole("link", { name, exact: true }).click();
        await page.waitForURL(B + href);
        await page.locator("h1", { hasText: title }).waitFor();
        same(`${label} → ${name}`, [await h1(), await subLit(), await lit(), await tab(title)], [title, name, label, title]);
      }
    }
    // Add expense at the top of Money and of Expenses: the form, open, on Expenses.
    for (const p of ["/sales/pnl", "/restock/expenses"]) {
      await page.goto(B + p);
      await page.locator(".topbar").getByRole("link", { name: "Add expense" }).click();
      await page.waitForURL(`${B}/restock/expenses?add=1`);
      await page.getByRole("form", { name: "Add expense" }).waitFor();
      same(`${p}: Add expense at the top opens the form on Expenses`, [await h1(), await subLit(), await lit()], ["Expenses", "Expenses", "Sales"]);
    }
    // Stock → Batches: Compare batches beside the list, for the owner (managers can't open it).
    await page.goto(`${B}/restock?view=batches`);
    const compare = page.locator("main section a", { hasText: "Compare batches" });
    if (OWNER) {
      await compare.click();
      await page.waitForURL(`${B}/sales/report`);
      await page.locator("h1", { hasText: "Compare batches" }).waitFor();
      same("Stock → Batches: Compare batches opens it", await place(), ["Compare batches", "Sales", "Sales: Reports", "Back to Reports /sales/reports"]);
    } else check("Stock → Batches: no Compare batches for a manager", (await page.locator('main a[href^="/restock/batches/"]').count()) > 0 && (await compare.count()) === 0);

    // Reports: the list with the question each answers, each row's page, and its way back.
    const monday = new Date(Date.now() + 8 * 3600e3).getUTCDay() === 1;
    const LIST = [["Every week", [["Weekly review", "How did the week or month go, and what to do", "/sales/scorecard"], ["Empty shelves", "What sold-out days cost, and why", "/sales/opportunity"], ["Risks", "What could go wrong next, in pesos", "/sales/risk"]]],
      ["Batches", [...(OWNER ? [["Compare batches", "Is this batch doing better than the last?", "/sales/report"]] : []), ["Profit by batch", "What each batch earned, and the split", "/sales/pnl?view=batches"]]],
      ["The books", [["Profit & loss", "Did we make a profit?", "/sales/pnl?view=pl"], ["Cash flow", "Where the cash went", "/sales/pnl?view=cash"], ["Balance", "What we have and what we owe", "/sales/pnl?view=balance"]]],
      ["Sales", [["Best sellers", "What sells most, and what sells slowest", "/sales/dashboard#best-sellers"], ["Trends", "Sales charts and busy times", "/sales/dashboard"]]]];
    await page.goto(`${B}/sales/reports`);
    const list = await page.locator("main section").evaluateAll((els) => els.map((s) => [s.querySelector("h2").textContent, [...s.querySelectorAll("a")].map((a) => [a.querySelector(".list-row__title > span").textContent, a.querySelector(".list-row__meta").textContent, a.getAttribute("href")])]));
    same(`Reports: ${LIST.flatMap(([, rows]) => rows).length} rows in four groups${OWNER ? "" : ", without the owner's Compare batches"}, each with the question it answers`, list, LIST);
    same(`the Weekly review is ${monday ? "due: it is Monday" : "not marked due: it isn't Monday"}`, (await page.locator("main .chip").allTextContents()).join(), monday ? "due" : "");
    for (const [name, , href] of LIST.flatMap(([, rows]) => rows)) {
      await page.goto(`${B}/sales/reports`);
      await page.locator(`main section a[href="${href}"]`).click();
      await page.waitForURL(B + href);
      // Best sellers is a list on Trends: it opens with that list right under the top bar.
      const title = name === "Best sellers" ? "Trends" : name;
      await page.locator("h1", { hasText: title }).waitFor({ timeout: 20000 });
      const got = [...(await place()), await tab(title), await page.locator("main .notice--danger").count()];
      if (title !== name) {
        const top = () => page.locator("#best-sellers").evaluate((e) => Math.round(e.getBoundingClientRect().top - document.querySelector(".topbar").getBoundingClientRect().bottom));
        for (let i = 0; i < 30 && Math.abs(await top()) > 40; i++) await page.waitForTimeout(100);
        const space = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - Math.round(scrollY));
        check("Reports → Best sellers opens Trends at that list", Math.abs(await top()) <= 40 || (space <= 1 && (await top()) < 500), `${await top()} px under the top bar, ${space} px left to scroll`);
      }
      await page.getByRole("link", { name: "Back to Reports" }).click();
      await page.waitForURL(`${B}/sales/reports`);
      await page.locator("h1", { hasText: "Reports" }).waitFor();
      same(`Reports → ${name} opens it, and ‹ Reports goes back`, got, [title, "Sales", "Sales: Reports", "Back to Reports /sales/reports", title, 0]);
    }

    // A small phone, then the side menu on a computer.
    for (const width of [320, 360, 390]) {
      const p = await open(width);
      await p.goto(`${B}/restock/expenses`);
      const x = await p.locator("main nav.segmented").evaluate((nav) => ({ over: nav.scrollWidth - nav.clientWidth, room: [...nav.querySelectorAll("a")].map((a) => {
        const r = document.createRange(); r.selectNodeContents(a.firstChild); const t = r.getBoundingClientRect(), b = a.getBoundingClientRect(); return Math.round(Math.min(t.left - b.left, b.right - t.right)); }) }));
      check(`${width} px: the four words of the Sales switch stay clear of their frames`, x.over <= 0 && x.room.length === 4 && Math.min(...x.room) >= 4, JSON.stringify(x));
      const cut = [];   // page titles cut off beside their buttons, and tile names under their arrow
      for (const to of ["/", "/sales/pnl", "/restock/expenses", "/inventory", "/restock", "/restock?view=batches"]) {
        await p.goto(B + to);
        cut.push(...(await p.evaluate(() => { const h = document.querySelector(".topbar__title"), r = document.createRange();
          return [...(h.scrollWidth > h.clientWidth ? [h.textContent] : []), ...[...document.querySelectorAll("a.kpi > .kpi__label")].filter((l) => { r.selectNodeContents(l); return [...r.getClientRects()].some((q) => q.right > l.parentElement.getBoundingClientRect().right - 27); }).map((l) => l.textContent)]; })).map((t) => `${to} ${t}`));
      }
      same(`${width} px: no page title cut off, no tile's name under its arrow`, cut, []);
      await p.context().close();
    }
    const small = await open(360);
    for (const p of ["/sales", "/restock/expenses", "/sales/reports", "/inventory", "/restock?view=batches"]) {
      await small.goto(B + p);
      const f = await fit(small);
      const low = await small.locator(".tabbar a, main nav.segmented a, main .report-row, .topbar--back > a").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => `${e.textContent.trim()} ${Math.round(e.getBoundingClientRect().height)}`));
      check(`${p} at 360 px: no sideways scroll, no word of the menus cut off, each 44 px or more`, f.wide <= 0 && f.cut.length === 0 && low.length === 0, JSON.stringify({ wide: f.wide, cut: f.cut, low }));
    }
    const desk = await open(1280);
    await desk.goto(`${B}/`);
    same("the side menu on a computer", (await desk.locator(".sidenav__list a").allTextContents()).map(flat), ["Home", "Sell", "Sales", "Stock", "Owed", ...(OWNER ? ["Settings & staff", "Activity log"] : ["Settings"])]);
    check("…instead of the five buttons, with Help & SOPs and Sign out under it", !(await desk.locator(".tabbar").isVisible()) && (await desk.locator(".sidenav a[href='/help']").isVisible()) && (await desk.locator(".sidenav").getByRole("button", { name: "Sign out" }).isVisible()));
    for (const [p, name] of [["/", "Home"], ["/sales/risk", "Sales"], ["/restock/expenses", "Sales"], ["/restock", "Stock"], ["/settings", OWNER ? "Settings & staff" : "Settings"], ["/help", "Help & SOPs"], ...(OWNER ? [["/activity", "Activity log"]] : [])]) {
      await desk.goto(B + p);
      same(`${p}: ${name} lit in the side menu`, (await desk.locator(".sidenav [aria-current]").allTextContents()).map(flat).join("+"), name);
    }
    return done();
  }

  /** Straight to the mock, as another phone would. */
  const rpc = async (fn, body) => (await fetch(`${MOCK}/rest/v1/rpc/${fn}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();

  // ───────── Sell: what can be sold first, the rest folded, the cart kept, reservations ─────────
  if (PART === "SELL") {
    const [MINT, LYCHEE, STRAWBERRY, BANANA] = [10, 13, 16, 19].map((n) => `00000000-0000-4000-8000-0000000000${n}`);
    const START = STAFF ? "/" : "/sell"; // where the app has Sell for this role when it opens
    const grid = page.locator(".register__shop > .product-grid .product-tile"), fold = page.locator(".register__shop details");
    const names = (l) => l.evaluateAll((els) => els.map((e) => e.querySelector(".product-tile__variant").textContent));
    const stock = (l) => l.evaluateAll((els) => els.map((e) => e.querySelector(".product-tile__stock").textContent));
    const tile = (flavour) => page.locator("button.product-tile", { hasText: flavour });
    const press = async (t) => { await t.evaluate((e) => e.scrollIntoView({ block: "center" })); await t.click({ force: true }); }; // forced: a sold-out tile is aria-disabled
    const toast = async (words) => { await page.locator(".toast", { hasText: words }).first().waitFor({ timeout: 3000 }).catch(() => {}); return flat(await page.locator(".toast").last().innerText()); };
    const bar = async () => ((await page.locator(".actionbar").count()) ? flat(await page.locator(".actionbar .eyebrow").textContent()) : "no cart");
    const cart = (change) => page.evaluate(([k, v]) => { const c = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...c, ...v })); }, ["vp-cart", change]);
    const ready = () => page.waitForFunction(() => localStorage.getItem("vp-cart"));
    const IN_STOCK = ["Mint", "Mango", "Grape", "Lychee", "Watermelon", "Blueberry", "Cola", "Peach", "Banana"];

    for (const p of STAFF ? ["/sell", "/"] : ["/sell"]) {
      await page.goto(B + p);
      same(`${p} is Sell: the title, the tab and the button lit`, [await h1(), await page.title(), await lit()], ["Sell", "Sell", "Sell"]);
    }
    await ready();
    check(STAFF ? "staff have no + Product" : "+ Product at the top opens Add product", (await page.locator(".topbar a[href='/inventory/new']").count()) === (STAFF ? 0 : 1));
    same("what can be sold, in the products' order, each with what is left", [await names(grid), await stock(grid)], [IN_STOCK, [4, 9, 12, 2, 20, 6, 25, 18, 3].map((n) => `${n} left`)]);
    check("the sold-out one is under a closed fold at the end, with their number", flat(await fold.locator("summary").innerText()) === "Sold out (1)" && !(await tile("Strawberry").isVisible()), flat(await fold.locator("summary").innerText()));
    await fold.locator("summary").click();
    same("…opened, it is there and says Out", [await names(fold.locator(".product-tile")), await stock(fold.locator(".product-tile"))], [["Strawberry"], ["Out"]]);
    await press(tile("Strawberry"));
    same("a tap on it says why, adds nothing and offers nothing", [await toast("out of stock"), await bar()], ["XBLACK MAX Pods · Strawberry is out of stock", "no cart"]);

    // Search shows every match, what can be sold first, with no fold; the categories keep the fold.
    await page.locator(".search input").fill("XBLACK");
    await page.waitForFunction(() => !document.querySelector(".register__shop details"));
    same("a search shows every match, the sold-out one last, with no fold", [await names(grid), (await stock(grid)).at(-1)], [[...IN_STOCK, "Strawberry"], "Out"]);
    await page.locator(".search__clear").click();
    await fold.waitFor();
    check("clearing it brings the closed fold back", !(await tile("Strawberry").isVisible()) && (await names(grid)).length === 9);
    for (const [chip, list, folded] of [["TRANSPARENT V2 PODS", IN_STOCK.slice(0, 6), 0], ["Black TEO", IN_STOCK.slice(6), 1], ["All", IN_STOCK, 1]]) {
      await page.locator(".filter-chip", { hasText: new RegExp(`^${chip}$`) }).click();
      await page.waitForFunction((n) => document.querySelectorAll(".register__shop > .product-grid .product-tile").length === n, list.length);
      same(`${chip}: its products${folded ? ", its sold-out one folded" : ", none sold out"}`, [await names(grid), await fold.count()], [list, folded]);
    }

    // The cart is kept while the other pages are open, whichever address Sell is at.
    await press(tile("Mint"));
    await press(tile("Mango"));
    const [other, address] = STAFF ? ["Owed", "/collectibles"] : ["Home", "/"];
    await page.locator(".tabbar a", { hasText: other }).click();
    await page.waitForURL(B + address);
    await page.locator("h1", { hasText: STAFF ? "Owed by buyers" : "Home" }).waitFor();
    await page.locator(".tabbar a", { hasText: "Sell" }).click();
    await page.waitForURL(`${B}/sell`);
    await page.locator(".actionbar").waitFor();
    same(`the cart is still there after ${other} and back`, await bar(), "2 pieces");
    if (STAFF) {
      await page.goto(`${B}/`);
      await page.locator(".actionbar").waitFor();
      same("the same cart where the app opens", await bar(), "2 pieces");
    }
    // The last Strawberry was sold on another phone while it was in this cart: it stays where it can be taken out.
    await cart({ lines: [{ id: MINT, qty: 1 }, { id: STRAWBERRY, qty: 1 }] });
    await page.goto(B + START);
    await page.locator(".actionbar").waitFor();
    same("a sold-out product that is in the cart stays among the products, not under the fold", [await names(grid), await fold.count(), await tile("Strawberry").getAttribute("data-qty")], [[...IN_STOCK.slice(0, 6), "Strawberry", ...IN_STOCK.slice(6)], 0, "1"]);
    await press(tile("Strawberry"));
    await fold.waitFor();
    same("…and goes back under it once it is taken out", [await names(grid), await bar()], [IN_STOCK, "1 piece"]);
    await press(tile("Mint"));

    // Pieces all reserved are not sold out: the tile stays, and says so.
    const buyerA = await rpc("reserve_product", { p: { product_id: LYCHEE, customer_name: "Buyer A", qty: 2 } });
    await page.goto(B + START);
    await grid.first().waitFor();
    same("all of a product reserved: it stays among the products, its tile says Reserved; Sold out still has one", [await names(grid), (await stock(grid))[3], flat(await fold.locator("summary").innerText())], [IN_STOCK, "Reserved", "Sold out (1)"]);
    await press(tile("Lychee"));
    same(`a tap says why${STAFF ? "" : ", and offers to add it anyway"}`, [await toast("Lychee free to sell"), await bar()], [`None of XBLACK MAX Pods · Lychee free to sell (2 reserved)${STAFF ? "" : " Add anyway"}`, "no cart"]);
    if (!STAFF) {
      await page.getByRole("button", { name: "Add anyway" }).click();
      await page.locator(".actionbar").waitFor();
      same("Add anyway puts one in the cart", [await bar(), await tile("Lychee").getAttribute("data-qty")], ["1 piece", "1"]);
      await press(tile("Lychee"));
    }

    // Sell on a reservation: its address until 25 Dec was /?reservation=, and links to it still work.
    const old = await page.request.get(`${B}/?reservation=${buyerA}`, { maxRedirects: 0 });
    same("/?reservation= goes on to /sell with the same reservation", [old.status(), old.headers().location], [307, `/sell?reservation=${buyerA}`]);
    await page.goto(`${B}/?reservation=${buyerA}`);
    const notice = page.locator(".notice", { hasText: "Selling Buyer A's reservation" });
    await notice.waitFor();
    await page.waitForURL(`${B}/sell`);
    const selling = async () => [flat(await notice.locator("p").allTextContents().then((x) => x.join(" "))), await bar(), await lit()];
    const sold = ["Selling Buyer A's reservation XBLACK MAX Pods · Lychee × 2 It closes when you charge.", "2 pieces", "Sell"];
    same("it opens Sell on it: whose, what, and its pieces in the cart", await selling(), sold);
    await page.reload();
    await notice.waitFor();
    same("…a reload keeps it", await selling(), sold);
    await notice.getByRole("button", { name: "Not now" }).click();
    await notice.waitFor({ state: "detached" });
    same("Not now takes them out again, at /sell", [await bar(), at()], ["no cart", "/sell"]);

    // Refused because another phone reserved pieces meanwhile: Sell shows what is left without a reload. At / and with Sell
    // anyway: test-new.js.
    await press(tile("Banana"));
    await page.evaluate(() => { window.stillHere = true; });
    await rpc("reserve_product", { p: { product_id: BANANA, customer_name: "Buyer B", qty: 3 } });
    await page.locator(".actionbar").getByRole("button", { name: "Charge" }).click();
    await page.locator(".age-check input").check();
    await page.locator("dialog[open] button.btn--money.btn--block").click();
    await page.locator("dialog[open] .notice--danger").waitFor();
    await tile("Banana").filter({ hasText: "Reserved" }).waitFor({ timeout: 5000 }).catch(() => {});
    check("a refused sale brings fresh counts to /sell without a reload", at() === "/sell" && (await tile("Banana").locator(".product-tile__stock").textContent()) === "Reserved" && (await page.evaluate(() => window.stillHere === true))
      && /None of XBLACK MAX Pods · Banana free to sell \(3 reserved\)/.test(flat(await page.locator("dialog[open] .notice--danger").innerText())), flat(await page.locator("dialog[open] .notice--danger").innerText()));

    // Fewer on the shelf than in the cart (counted on another phone meanwhile): the refusal says who can put it right,
    // whoever is selling. Where the app opens Sell for this role.
    await cart({ lines: [{ id: MINT, qty: 2 }] });
    await page.goto(B + START);
    await page.evaluate(() => { window.stillHere = true; });
    await rpc("adjust_stock", { p_product: MINT, p_kind: "count", p_qty: 1 });
    await page.locator(".actionbar").getByRole("button", { name: "Charge" }).click();
    await page.locator(".age-check input").check();
    await page.locator("dialog[open] button.btn--money.btn--block").click();
    await page.locator("dialog[open] .notice--danger").waitFor();
    await tile("Mint").filter({ hasText: "1 left" }).waitFor({ timeout: 5000 }).catch(() => {});
    same("fewer on the shelf than in the cart: not charged, why, who counts it, and the tile says what is left without a reload",
      [flat(await page.locator("dialog[open] .notice--danger").innerText()), await tile("Mint").locator(".product-tile__stock").textContent(), await page.evaluate(() => window.stillHere === true)],
      ["Not charged. Only 1 left of XBLACK MAX Pods · Mint. If the shelf has more, the owner or a manager counts it on Stock", "1 left", true]);
    await rpc("adjust_stock", { p_product: MINT, p_kind: "count", p_qty: 4 });

    for (const [width, scheme] of [[360, "light"], [360, "dark"], [1280, "light"]]) {
      const p = await open(width, scheme);
      await p.goto(B + START);
      await p.locator("summary", { hasText: "Sold out (1)" }).click();
      await p.locator("button.product-tile", { hasText: "Mint" }).click();
      const f = await fit(p);
      const phone = width < 768;
      check(`${width} px, ${scheme}, one in the cart and the fold open: no sideways scroll${phone ? ", every tap 44 px or more" : "; the cart is beside the products"}`, f.wide <= 0 && (!phone || f.small.length === 0) && f.dark === (scheme === "dark")
        && (await p.locator(".actionbar").isVisible()) === phone && (await p.locator(".register__cart").isVisible()) === !phone, JSON.stringify(f));
      await p.context().close();
    }
    return done();
  }

  // ───────── Owed: the red dot for Very late sales only, and the Late and Very late marks ─────────
  if (PART === "LATE") {
    const dots = (p = page) => p.locator(".tabbar a").evaluateAll((els) => els.filter((e) => e.querySelector(".attention-dot")).map((e) => e.textContent.trim()));
    const badges = (p) => p.locator(".sidenav__list a").evaluateAll((els) => els.filter((e) => e.querySelector(".sidenav__count")).map((e) => `${e.querySelector(".sidenav__label").textContent} ${e.querySelector(".sidenav__count").textContent}${e.querySelector(".sr-only").textContent}`));
    const day = (n) => { const d = new Date(Date.now() + 8 * 3600e3 - n * 864e5), p = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(d); return [p({ weekday: "short" }), d.getUTCDate(), p({ month: "short" }), d.getUTCFullYear() === new Date(Date.now() + 8 * 3600e3).getUTCFullYear() ? "" : d.getUTCFullYear()].filter((x) => x !== "").join(" "); };
    for (const p of ["/", "/sales", "/collectibles"]) {
      await page.goto(B + p);
      same(`${p}: a red dot on Owed only, and the words for it`, await dots(), ["Owed, 1 very late"]);
    }
    const dot = await page.locator(".attention-dot").evaluate((e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g).map(Number); return { w: Math.round(b.width), h: Math.round(b.height), red: c[0] > c[1] + 60 && c[0] > c[2] + 60 }; });
    check("the dot can be seen, and is red", dot.w >= 6 && dot.h >= 6 && dot.red, JSON.stringify(dot));
    const desk = await open(1280);
    await desk.goto(`${B}/sales`);
    same("on a computer: their number beside Owed", await badges(desk), ["Owed 1, 1 very late"]);

    // Owed: who first, how late in words, and what the words mean.
    const kpis = async () => (await page.locator("main .kpi").evaluateAll((els) => els.map((e) => ["label", "value", "meta"].map((k) => e.querySelector(`.kpi__${k}`)?.textContent.replace(/\s+/g, " ").trim()))));
    const rows = () => page.locator("main section").evaluateAll((els) => els.map((s) => { const t = (e) => (e?.textContent ?? "").replace(/\s+/g, " ").trim(); return [t(s.querySelector("h2")), t(s.querySelector(".section-head__amount")), t(s.querySelector(".list-row__title")), t(s.querySelector(".chip")), t(s.querySelector(".owed-late .muted"))]; }));
    const LEGEND = "Late: longer than 4 in 5 past sales took to be paid. Very late: longer than 19 in 20, and at least a week after Late.";
    const total = ["Total owed", "₱1,370", "3 buyers · 3 sales"];
    const [first, oldest, very, ...no] = await kpis();
    same("Owed: the total, and what is Very late with what more is Late", [first, oldest[0], very, no.length], [total, "Oldest", ["Very late", "₱340", "1 sale; ₱680 more is late"], 0]);
    check("…and what the two words mean", (await page.getByText(LEGEND, { exact: true }).count()) === 1);
    same("Very late first, then Late, then the rest, each with its days", await rows(), [["Buyer C", "₱340", `Sale #5 · ${day(30)}`, "Very late", "30 days"], ["Buyer B", "₱680", `Sale #6 · ${day(20)}`, "Late", "20 days"], ["Buyer A", "₱350", `Sale #7 · ${day(2)}`, "", ""]]);
    same(STAFF ? "staff can collect, but not open an earlier day's sale" : "a sale opens from here", [await page.locator("main .owed-row a[href^='/sales/']").count(), await page.getByRole("button", { name: "Collect" }).count()], [STAFF ? 0 : 3, 3]);
    if (!STAFF) {
      await page.goto(`${B}/`);
      await tap(page.locator(".home__todo a", { hasText: "Collect ₱340: 1 sale is very late" }), "/collectibles");
      same("Home's Collect ₱340 opens Owed on that buyer", (await rows())[0].slice(0, 2), ["Buyer C", "₱340"]);
    }
    await page.locator(".search input").fill("buyer b");
    await page.locator(".search input").press("Enter");
    await page.waitForURL(/\?q=buyer(\+|%20)b$/);
    await page.waitForFunction(() => document.querySelectorAll("main section").length === 1);
    same("searching a buyer shows theirs; the total stays everyone's", [(await rows()).map((x) => x[0]), (await kpis())[0]], [["Buyer B"], total]);
    for (const [width, scheme] of [[360, "light"], [360, "dark"], [390, "light"]]) {
      const p = await open(width, scheme);
      await p.goto(`${B}/collectibles`);
      const f = await fit(p);
      check(`Owed at ${width} px, ${scheme}: no sideways scroll, nothing cut off, every tap 44 px or more`, f.wide <= 0 && f.cut.length === 0 && f.small.length === 0 && f.dark === (scheme === "dark"), JSON.stringify(f));
      if (width === 390) await p.screenshot({ path: `${__dirname}/shots/owed-${ROLE}.png`, fullPage: true });
      await p.context().close();
    }

    // Only a Very late sale makes the dot: not a Late one, nor one within the usual time.
    const [veryLate, late, usual] = await rpc("collectibles", {});
    const show = async (list, p) => { await put("collectibles", { answer: list }); await page.goto(B + p); };
    await show([veryLate, { ...late, late: "very_late" }], "/sales");
    same("two Very late: the words say two", await dots(), ["Owed, 2 very late"]);
    await show([late, usual], "/sales");
    same("a Late one and a usual one: no dot", [await dots(), await page.locator(".tabbar .sr-only").count()], [[], 0]);
    await page.goto(`${B}/collectibles`);
    same("…Owed says Late, with what to do", (await kpis()).filter(([x]) => /late/i.test(x)), [["Late", "₱680", "1 sale: collect first"]]);
    await show([usual], "/collectibles");
    same("only a usual one: no mark, no dot, and no words about them", [await dots(), (await kpis()).map(([x]) => x), await page.locator("main .chip").count(), await page.getByText(LEGEND).count()], [[], ["Total owed", "Oldest"], 0, 0]);
    await show([], "/collectibles");
    check("nobody owes: it says so", /^Nobody owes the shop anything\./.test(flat(await page.locator("main").innerText())) && (await dots()).length === 0);
    await put("collectibles", { fail: true });
    await page.goto(`${B}/sales`);
    const opens = [(await h1()), (await dots()).length];
    await page.goto(`${B}/collectibles`);
    same("when who owes can't be loaded: no dot, the other pages open, and Owed says it", [...opens, await h1(), /^Couldn't load what's owed\./.test(flat(await page.locator("main").innerText()))], ["Sales", 0, "Owed by buyers", true]);
    await put("collectibles");
    return done();
  }

  // ───────── One of Home's reports, or both, can't be loaded ─────────
  if (PART === "FAIL") {
    const fixture = (fn) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", `${fn}.json`), "utf8"));
    const noToday = FAIL.includes("home_today"), noReport = FAIL.includes("home_report"), both = noToday && noReport;
    const TRY = [NOT_LOADED, "Try again"];
    const HINT = "couldn't load this";
    await page.goto(`${B}/`);
    check("Home still opens", (await h1()) === "Home" && (await lit()) === "Home" && (await page.locator(".topbar a[href='/settings']").isVisible()));
    const h = await read(page);
    if (both) same("both reports out: one notice in place of the page, and no time on it", [h.notices, h.blocks, h.asOf], [[["", ...TRY]], [], ""]);
    else {
      same("the blocks of the missing report say so, each with Try again", h.notices, noToday ? [["", ...TRY], ["Next batch", ...TRY]] : [["This batch", ...TRY], ["This month", ...TRY]]);
      same("its figures too: a dash, and why", h.tiles.map((t) => [t[1], t[2]]).filter((t) => t[1] === HINT), noToday ? [["–", HINT]] : [["–", HINT], ["–", HINT], ["–", HINT]]);
      reads("the rest still shows", h, noToday ? { tiles: NOVEMBER.tiles, batch: NOVEMBER.batch, month: NOVEMBER.month } : { todo: DEFAULT.todo, rest: DEFAULT.rest, pay: DEFAULT.pay, next: DEFAULT.next });
      same("…with the time of the report that came", h.asOf, NOVEMBER.asOf);
    }
    for (const [width, scheme] of [[360, "light"], [360, "dark"], [1280, "light"]]) {
      const p = await open(width, scheme);
      await p.goto(`${B}/`);
      const f = await fit(p);
      check(`${width} px, ${scheme}: no sideways scroll, nothing cut off${width < 768 ? ", every tap 44 px or more" : ""}`, f.wide <= 0 && f.cut.length === 0 && (width >= 768 || f.small.length === 0), JSON.stringify(f));
      if (width === 360 && scheme === "light") await p.screenshot({ path: `${__dirname}/shots/home-fail-${FAIL.join("-")}.png`, fullPage: true });
      await p.context().close();
    }
    // The report answers again: Try again brings it back, without a reload.
    await page.evaluate(() => { window.stillHere = true; });
    for (const fn of FAIL) await put(fn, { answer: fixture(fn) });
    await page.getByRole("button", { name: "Try again" }).first().click();
    await page.locator(".notice--danger").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    const back = await read(page);
    same("Try again brings everything back, without a reload", [back.notices, back.blocks, back.asOf, back.batch?.lead, back.next?.lead, await page.evaluate(() => window.stillHere === true)], [[], ["todo", "tiles", "next", "batch", "month", "weekly"], NOVEMBER.asOf, NOVEMBER.batch.lead, ORDER_4.lead, true]);
    // A report that never answers (a stuck connection): Home waits 8 seconds, then opens without it.
    for (const fn of FAIL) await put(fn, { hang: true });
    const t = Date.now();
    await page.goto(`${B}/`);
    const took = Date.now() - t;
    const slow = await read(page);
    check(`${both ? "neither report ever answers" : "it never answers"}: Home opens without it after 8 seconds`, took >= 7500 && took < 12000 && JSON.stringify(slow.notices) === JSON.stringify(h.notices), `${took} ms, ${JSON.stringify(slow.notices)}`);
    await Promise.all(FAIL.map((fn) => put(fn)));
    // An answer that isn't what Home needs is taken as none.
    if (!both) {
      await put(FAIL[0], { answer: {} });
      await page.goto(`${B}/`);
      same("an answer without its figures is taken as none", (await read(page)).notices, h.notices);
      await put(FAIL[0]);
    }
    return done();
  }

  // ───────── Cases: Home on answers put in place, each the fixtures' with only what the case needs changed ─────────
  if (PART === "CASES") {
    const fixture = (fn) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", `${fn}.json`), "utf8"));
    const T = fixture("home_today"), H = fixture("home_report");
    const BATCH_1 = "bbbbbbbb-0000-4000-8000-000000000001"; // a batch the mock has
    const mix = (base, more = {}) => ({ ...base, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) && base[k] ? { ...base[k], ...v } : v])) });
    // To do, as the database sends it.
    const DO = {
      late: { id: "batch_late", status: "red", batch_no: 4, days: 3, batch_id: BATCH_1 }, short: { id: "pickup_short", status: "amber", batch_no: 4, p_short: 0.18 },
      aside: { id: "set_aside", status: "red", batch_no: 4, suggested_cents: 402850, min_cents: 680950, kept_cents: 0 }, collect: { id: "collect", status: "red", cents: 69000, sales: 2, late: "very_late" },
      order: { id: "order_by", status: "amber", batch_no: 4, order_by: "2026-12-04T12:06:00Z" }, owner: { id: "pay_owner", status: "amber", cents: 124400 }, tax: { id: "tax_rate", status: "amber" },
      now: { id: "order_now", status: "red", batch_no: 4, order_by: "2026-11-24T17:03:01Z", on_the_way: null },
    };
    const ASIDE = ["Act now", "Set money aside for Batch 4", "/sales/pnl#next-restock"], COLLECT_2 = ["Act now", "Collect ₱690: 2 sales are very late", "/collectibles"], ORDER = ["Watch", "Order Batch 4 by Fri 4 Dec", "/restock"];
    // A plan in good time, and Batch 4 on the way.
    const PLANNED = { order_by: "2026-12-04T12:06:00Z", order_by_status: "green", order_at_pods: 32, pods_left: 44, status: { pickup: "green", at_order: "green" }, pickup: { ...T.next_batch.pickup, p20_cents: 1191235 } };
    const COMING = { source: "on_the_way", pods: 23, devices: 8, cost_cents: 563900, to_pay: [4], order_by: null, order_by_status: null, order_at_pods: null, pods_left: null, expected_on: "2026-12-07", days_late: 0, status: { pickup: "green", at_order: "green" } };
    const SOONER = "That way the pods outlast the delivery 9 times in 10.";
    const money = (hint) => ({ cash: hint, sold: NOVEMBER.tiles.sold, owed: NOVEMBER.tiles.owed });
    const batch = (more) => ({ batch: { batch_no: 5, ...more } });
    const none = { net_profit: { prev: null }, sold_a_day: { prev: null }, margin_pct: { cur: null, prev: null }, lost: { cur: 0, prev: null, status: "green" }, made: { cur: 0, prev: null, status: null }, owed_days: { cur: null, prev: null, status: null } };
    /** name: what to change in home_today and home_report, what Home should say, and anything more to look at. */
    const CASES = [
      ["nothing to do", { to_do: [] }, {}, { none: "Nothing to do today", todo: [], rest: [] }],
      ["one thing to do", { to_do: [DO.short] }, {}, { none: "", todo: [["Watch", "Batch 4's pick-up may be short: collect first", "/collectibles"]], rest: [] }],
      ["the pick-up may be short and nobody owes anything", { to_do: [DO.short], credit: { owed_cents: 0 } }, { owed: { cents: 0, sales: 0, buyers: 0, soon_cents: 0 } }, { none: "", todo: [["Watch", "Batch 4's pick-up may be short: hold payouts", "/sales/risk#money"]], rest: [] }],
      ["three things", { to_do: [DO.aside, DO.collect, DO.tax] }, {}, { todo: [ASIDE, COLLECT_2, TAX], rest: [] }],
      ["five things (four for the manager: only the owner pays the owner back)", { to_do: [DO.aside, DO.collect, DO.order, DO.owner, DO.tax] }, {}, { todo: [ASIDE, COLLECT_2, ORDER], rest: OWNER ? [["Watch", "Pay yourself back ₱1,244", "/sales/pnl#owed"], TAX] : [TAX] }],
      ["a payout, and money in two places", { to_do: [], payout: { can_pay_out_cents: 301200, owner_cents: 200800, manager_cents: 100400, why: null } }, { cash: { cents: 1226700, register_cents: 576700, gcash_cents: 650000 }, sold: { today_cents: 253050 } },
        { pay: ["₱3,012", "owner ₱2,008 · manager ₱1,004"], tiles: { ...money(["₱12,267", "register ₱5,767 · GCash ₱6,500"]), sold: ["₱2,531", "yesterday ₱7,210"] } }],
      ["money in every place", {}, { cash: { cents: 1406700, register_cents: 576700, gcash_cents: 650000, maya_cents: 30000, bank_cents: 150000 } }, { tiles: money(["₱14,067", "register ₱5,767 · GCash ₱6,500 · Maya ₱300 · bank ₱1,500"]) }],
      ["the register below ₱0", {}, { cash: { cents: 30000, register_cents: -20000, gcash_cents: 50000 } }, { tiles: money(["₱300", "register −₱200 · GCash ₱500"]), red: ["Cash on hand"] }],
      ["the owner is owed", { to_do: [DO.owner], payout: { why: "owner_owed", owed_owner_cents: 124400 } }, {}, { pay: ["₱0", OWNER ? "you are paid back first" : "the owner is paid back first"], ...(OWNER ? { todo: [["Watch", "Pay yourself back ₱1,244", "/sales/pnl#owed"]] } : { none: "Nothing to do today", todo: [] }) }],
      ["no profit yet, nothing in the register", { payout: { why: "no_profit" } }, { cash: { cents: 0, register_cents: 0 }, owed: { cents: 0, sales: 0, buyers: 0, soon_cents: 0 } }, { pay: ["₱0", "no profit kept yet"], tiles: { cash: ["₱0", "the register is empty"], sold: NOVEMBER.tiles.sold, owed: ["₱0", "nobody owes anything"] } }],
      ["no cash", { payout: { why: "no_cash" } }, { cash: { cents: -4500, register_cents: -4500 } }, { pay: ["₱0", "no cash on hand"], tiles: money(["−₱45", "the register is below ₱0"]), red: ["Cash on hand"] }],
      ["the tax takes it all", { payout: { why: "bills", tax_cents: 180000 } }, {}, { pay: ["₱0", "tax comes first"] }],
      ["a supplier's bill takes it all", { payout: { why: "bills", suppliers_cents: 495000 } }, {}, { pay: ["₱0", "suppliers come first"] }],
      ["both do", { payout: { why: "bills", tax_cents: 180000, suppliers_cents: 495000 } }, {}, { pay: ["₱0", "tax and suppliers come first"] }],
      ["the next order in good time", { next_batch: PLANNED }, {}, { next: { chip: "On track", lead: "Order Batch 4 by Fri 4 Dec", hint: `Or sooner, when 32 pods are left (44 now). ${SOONER}`, lines: [["17 pods + 5 devices", "", "₱4,029"], ["Money by pick-up (4 times in 5)", "", "₱11,900 or more"]] } }],
      ["no pods left", { next_batch: { pods_left: 0 } }, {}, { next: { ...ORDER_4, hint: "No pods are left on the shelf." } }],
      ["a batch 3 days late", { to_do: [DO.late, DO.short], next_batch: { ...COMING, expected_on: "2026-11-27", days_late: 3 }, stock: { late_batches: [{ batch_no: 4, due_at: "2026-11-27T02:00:00Z", days_past_due: 3.4, status: "red" }] } }, {},
        { todo: [["Act now", "Batch 4 is 3 days late: ask the supplier", `/restock/batches/${BATCH_1}`], ["Watch", "Batch 4's pick-up may be short: collect first", "/collectibles"]], rest: [], pay: ["₱0", "Batch 4 comes first"],
          next: { chip: "Act now", lead: "Batch 4 is on the way", hint: "3 days late: it was due Fri 27 Nov.", lines: [["Coming", "", "23 pods + 8 devices"], ["Still to pay", "", "₱5,639"]] } }],
      ["two batches on the way, both still to pay", { next_batch: { ...COMING, to_pay: [4, 5] }, payout: { reserve_for: { batch_no: 6 } } }, {}, { pay: ["₱0", "Batches 4, 5 and 6 come first"], next: onTheWay("23 pods + 8 devices", "", "₱5,639") }],
      ["this batch slower", {}, batch({ days: 0.21, sold: 1, low: 2, high: 9, earlier: 4, status: "slower" }), { batch: { title: "Batch 5 so far", chip: "Slower", lead: "1 pod sold in 5 hours", range: "Earlier batches had sold 2 to 9 by this time." }, pace: ["chip--warn", "before"] }],
      ["this batch faster", {}, batch({ days: 12.04, sold: 41, low: 11, high: 36, earlier: 4, status: "faster" }), { batch: { title: "Batch 5 so far", chip: "Faster", lead: "41 pods sold in 12 days", range: "Earlier batches had sold 11 to 36 by this time." }, pace: ["chip--success", "past"] }],
      ["this batch as usual", {}, batch({ days: 1.72, sold: 6, low: 2, high: 17, earlier: 4, status: "usual" }), { batch: { title: "Batch 5 so far", chip: "Usual", lead: "6 pods sold in 1.7 days", range: "Earlier batches had sold 2 to 17 by this time." }, pace: ["chip--success", "inside"] }],
      ["nothing to compare this batch with", {}, batch({ days: 13.6, sold: 33, low: null, high: null, earlier: 2, status: null }), { batch: { title: "Batch 5 so far", chip: "", lead: "33 pods sold in 13.6 days", range: "" }, pace: null }],
      ["the first week of a month", { today: "2026-12-04", run_at: "2026-12-04T01:15:00Z" }, { today: "2026-12-04", run_at: "2026-12-04T01:15:00Z", owed: { soon_by: "2026-12-10" }, month: { back: 1 } },
        { asOf: "Fri 4 Dec, 9:15 am", tiles: { ...money(NOVEMBER.tiles.cash), owed: ["₱9,950", "about ₱3,700 by Thu 10 Dec"] }, month: { ...NOVEMBER.month, title: "November" }, weekly: "Weekly review" }],
      ["a new shop", { to_do: [], next_batch: null, payout: { why: "no_profit", reserve_for: null } }, { batch: null, cash: { cents: 0, register_cents: 0 }, sold: { today_cents: 0, yesterday_cents: 0 }, owed: { cents: 0, sales: 0, buyers: 0, soon_cents: 0 }, month: Object.fromEntries(Object.entries(none).map(([k, v]) => [k, { ...H.month[k], cur: 0, ...v }])) },
        { none: "Nothing to do today", todo: [], pay: ["₱0", "no profit kept yet"], next: null, blocks: ["todo", "tiles", "next", "month", "weekly"], tiles: { cash: ["₱0", "the register is empty"], sold: ["₱0", "yesterday ₱0"], owed: ["₱0", "nobody owes anything"] },
          month: { title: "November so far", before: "", rows: [["Net profit", "₱0", "", ""], ["Sold a day", "₱0", "", ""], ["Gross margin", "–", "", ""], ["Lost to empty shelves", "₱0", "", "On track"], ["Cash from running the shop", "₱0", "", ""], ["Owed, in days of sales", "–", "", ""]] } }],
      ["big numbers", { to_do: [{ ...DO.aside, batch_no: 26 }, { ...DO.collect, cents: 12345600, sales: 21 }, DO.tax], payout: { can_pay_out_cents: 12345600, owner_cents: 8230400, manager_cents: 4115200, why: null }, next_batch: { ...PLANNED, batch_no: 26, cost_cents: 18417500, pods: 333, devices: 120, status: { pickup: "red" }, pickup: { p20_cents: 14123400 } } },
        { cash: { cents: 23456700, register_cents: 5767000, gcash_cents: 12345600, maya_cents: 2345600, bank_cents: 2998500 }, sold: { today_cents: 2345600, yesterday_cents: 1899000 }, owed: { cents: 19850000, soon_cents: 14900000 }, batch: { batch_no: 25, sold: 133, low: 98, high: 171, earlier: 9, days: 11.7, status: "usual" },
          month: { net_profit: { cur: -8988070, prev: 11014860 }, sold_a_day: { cur: 997920, prev: 975867 }, lost: { cur: 1567760, prev: 2670000, status: "red" }, made: { cur: -2317000, prev: 5442000, status: "amber" }, owed_days: { cur: 114.33, prev: 112.67, usual: 9, status: "red" } } },
        { todo: [["Act now", "Set money aside for Batch 26", "/sales/pnl#next-restock"], ["Act now", "Collect ₱123,456: 21 sales are very late", "/collectibles"], TAX], pay: ["₱123,456", "owner ₱82,304 · manager ₱41,152"],
          tiles: { cash: ["₱234,567", "register ₱57,670 · GCash ₱123,456 · Maya ₱23,456 · bank ₱29,985"], sold: ["₱23,456", "yesterday ₱18,990"], owed: ["₱198,500", "about ₱149,000 by Sun 6 Dec"] },
          batch: { title: "Batch 25 so far", chip: "Usual", lead: "133 pods sold in 11.7 days", range: "Earlier batches had sold 98 to 171 by this time." }, pace: ["chip--success", "inside"] }],
    ];
    const small = await open(360);
    for (const [name, now, rep, want] of CASES) {
      await Promise.all([put("home_today", { answer: mix(T, now) }), put("home_report", { answer: mix(H, rep) })]);
      await page.goto(`${B}/`);
      const h = await read(page);
      reads(name, h, want);
      if ("none" in want) same(`${name}: ${want.none ? `"${want.none}"` : "no such words as Nothing to do"}`, h.none, want.none);
      if (want.asOf) same(`${name}: when the numbers are from`, h.asOf, want.asOf);
      if (want.weekly) same(`${name}: the Weekly review isn't due on a Friday`, h.weekly, want.weekly);
      if (want.blocks) same(`${name}: no card for a batch that hasn't come`, h.blocks, want.blocks);
      if (want.red || want.tiles) same(`${name}: ${want.red ? `${want.red} is red` : "no figure is red"}`, await page.locator(".home__tiles .kpi--alert .kpi__label").allTextContents(), want.red ?? []);
      if ("pace" in want) {
        const got = await page.locator(".home__batch").evaluate((e) => {
          const b = (q) => e.querySelector(q)?.getBoundingClientRect(), band = b(".home-range__usual"), dot = b(".home-range__now"), bar = b(".home-range");
          if (!band) return null;
          const x = dot.left + dot.width / 2;
          return [e.querySelector(".chip").className.split(" ").find((c) => c.startsWith("chip--")), x < band.left ? "before" : x > band.right ? "past" : "inside", band.left >= bar.left - 1 && band.right <= bar.right + 1 && x >= bar.left - 1 && x <= bar.right + 1];
        });
        same(`${name}: ${want.pace ? "the colour of its chip, and the dot against the earlier batches' band" : "no bar"}`, got, want.pace && [...want.pace, true]);
      }
      await small.goto(`${B}/`);
      if (h.more) await small.locator(".home-more > summary").click();
      const f = await fit(small);
      check(`${name}: at 360 px no sideways scroll, nothing cut off, every tap 44 px or more`, f.wide <= 0 && f.cut.length === 0 && f.small.length === 0, JSON.stringify(f));
      if (/^(a payout|big|a new shop|a batch 3|five)/.test(name)) await small.screenshot({ path: `${__dirname}/shots/home-case-${ROLE}-${name.replace(/[ ,(].*/, "").toLowerCase()}-${CASES.findIndex((c) => c[0] === name)}.png`, fullPage: true });
      await recheck(); // with this case's answers still in place
      if (name.startsWith("the pick-up may be short")) {
        await page.locator(".home__todo a").first().click();
        await page.waitForURL(`${B}/sales/risk#money`);
        const money = page.locator("#money"), inView = () => { const t = document.querySelector("#money").getBoundingClientRect().top; return t >= -1 && t < innerHeight / 2; };
        await money.waitFor();
        await page.waitForFunction(inView, null, { timeout: 5000 }).catch(() => {});
        check(`${name}: its line opens Risks at the money for the batch`, (await h1()) === "Risks" && (await page.evaluate(inView)), `${await h1()}, ${flat(await money.innerText()).slice(0, 80)}`);
      }
      if (name.startsWith("a batch 3")) {
        await page.locator(".home__todo a").first().click();
        await page.waitForURL(`${B}/restock/batches/${BATCH_1}`);
        await page.locator("h1", { hasText: "Batch 1" }).waitFor();
        check(`${name}: its line opens that batch`, (await lit()) === "Stock");
      }
    }
    await Promise.all([put("home_today"), put("home_report")]);
    return done();
  }
  return done();
})().catch(async (e) => { console.error(String(e?.stack ?? e).slice(0, 1500)); process.exit(1); });
