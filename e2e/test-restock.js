// End-to-end: Restock tab (Next batch card from batch_plan with its range, copy order, alerts, order stock, batches,
// the pace-based plan folded away). The Next batch card reads e2e/fixtures/batch_plan.json, the database's own answer
// (batch_plan_at on the golden shop at 30 Nov 18:45; e2e/fixtures/make.sh rebuilds it): state A, Batch 4 not ordered
// yet, its order-by day (Sat 28 Nov 01:11, shown as Fri 27 Nov) passed; the range: minimum ₱6,810 (38 pcs), suggested =
// the order ₱5,402 (24 pods, 6 devices), maximum ₱15,195 (85 pcs), "short", with its two choices.
// Its items carry the mock's product ids (make.sh swaps them in for the shop's; names and pieces are the database's):
//   Bubblegum 5 → Mint (…10), Mango 3 → Mango (…11), Grapes 3 → Grape (…12), Black 3 → Lychee (…13),
//   Watermelon 3 → Watermelon (…14), Yakult 2 → Blueberry (…15), Strawberry 0 → Strawberry (…16), Mix Berries 1 → Cola
//   (…17), the device 6 → Peach (…18), Banana 3 → Banana (…19); Melon 1 has no mock row (…f0), so Order this fills 29 of
//   the 30 pieces and says so.
// PLAN=otw (mock and test both started with it): batch_plan.on-the-way.json, the same shop at 18:47 with Batch 4 recorded
// at 18:46 (23 pods + 8 devices, ₱5,639, nothing paid, on the way, due Mon 7 Dec 18:46), planning Batch 5: ₱4,865
// (27 pcs) to ₱12,379 (69 pcs), suggested ₱6,308 (27 pods, 8 devices), "between"; its Melon 2 has no mock row, so Order
// this fills 33 of the 35 pieces and says so.
// PLAN=nomoney (mock and test): batch_plan.no-money.json, state A when the money on pick-up can't be worked out: no
// range, no money cap, nothing to order, and the plan's reason on the card.
// ROLE=cashier (mock and test; or ONLY=cashier): no Restock tab, the page says it's for owners and managers.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const BASE = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const DIR = __dirname;
const ROLE = process.env.ROLE || "owner"; // the mock's role (the test signs in as its one user)
const STAFF = process.env.ONLY === "cashier" || ROLE === "cashier"; // the staff check
const OTW = process.env.PLAN === "otw"; // the mock answers batch_plan with the on-the-way fixture
const NOMONEY = process.env.PLAN === "nomoney"; // the mock answers batch_plan with no money figures (no range)

const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256","typ":"JWT"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", role: "authenticated", aud: "authenticated", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001", aud: "authenticated", role: "authenticated", email: "owner@test.local" } };

const results = [];
const check = (name, ok, extra = "") => results.push(`${ok ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
const mock = async (p) => (await fetch(MOCK + p)).json();
const squeeze = (s) => s.replace(/\s+/g, " ").trim();
const texts = async (loc) => (await loc.allInnerTexts()).map(squeeze);

// The Next batch card with its range, as the owner reads it: the order-by line, the three tiles, the status line and
// its choices, the reason lines and the two hints.
async function rangeCard(page) {
  const card = page.locator("#next-batch");
  const one = async (sel) => ((await card.locator(sel).count()) ? squeeze(await card.locator(sel).first().innerText()) : "");
  return {
    lead: await one(".plan-lead"),
    when: await one(".plan-when__meta"),
    whenChip: await one(".plan-when__meta .chip"),
    whenChipClass: (await card.locator(".plan-when__meta .chip").getAttribute("class")) ?? "",
    tiles: await texts(card.locator(".plan-range .kpi")),
    pick: await one(".plan-range .plan-range__pick .kpi__label"),
    each: await one(".plan-each"),
    status: await one(".plan-status__head"),
    statusChip: await one(".plan-status__head .chip"),
    statusChipClass: (await card.locator(".plan-status__head .chip").getAttribute("class")) ?? "",
    choose: await one(".plan-status__choose"),
    choices: await texts(card.locator(".plan-choices > li")),
    reasons: await texts(card.locator(".plan-reasons > li")),
    hints: await texts(card.locator(".plan-hints > div")),
    text: squeeze(await card.innerText()),
  };
}
const HINT_MIN = "Minimum Order less and the shelf is expected to run out before a batch ordered a week later arrives. Even at the Minimum it runs out about 1 time in 2.";
// The Maximum's hint names the usual gap between orders (12.5 days in state A, 11.3 with Batch 4 on the way).
const hintMax = (gap) => `Maximum One batch plus a spare for a slow delivery or a busy week: it lasts until the next batch, ordered at the usual gap (about every ${gap} days), about 19 times in 20. More is stock for the batch after.`;
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

// The fixture the mock serves keeps batch_plan()'s contract (RANGE.md sections 2 and 4), so a fixture rebuilt from the
// database's own output is checked too: the range's keys, whole pieces and centavos, order = range.suggested, short
// exactly when the minimum costs more than the money cap, need = the maximum box, the items adding up to the order.
function fixtureChecks(file, tag) {
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", file), "utf8"));
  const r = fx.range;
  const boxes = [r.min, r.max, r.suggested];
  const keys = (o) => Object.keys(o).sort().join();
  check(`${tag} fixture: the range has exactly RANGE.md's keys`,
    keys(r) === "arrives_about,devices_out_since,exact,fee_floor_pieces,gap_days,max,min,order_at,rag,reasons,status,suggested,top_up"
      && boxes.every((b) => keys(b) === "cost_cents,devices,fees_cents,goods_cents,next_order_by,pieces,pods,pods_last_days")
      && keys(r.top_up) === "cover_80_cents,cover_95_cents,mean_if_needed_cents,p_needed"
      && keys(r.exact) === "bridge_devices,bridge_pods,left_devices,left_pods,need_devices,need_pods,waiting_pods", keys(r));
  check(`${tag} fixture: whole pieces and centavos; pieces = pods + devices; cost = goods + fees`,
    boxes.every((b) => [b.pods, b.devices, b.pieces, b.goods_cents, b.fees_cents, b.cost_cents].every(Number.isInteger)
      && b.pieces === b.pods + b.devices && b.cost_cents === b.goods_cents + b.fees_cents)
      && [fx.need.pods, fx.need.devices, fx.need.pieces].every(Number.isInteger));
  const cap = fx.money.cap_cents;
  check(`${tag} fixture: order = range.suggested, never above the maximum per kind nor the money cap`,
    ["pods", "devices", "pieces", "goods_cents", "fees_cents", "cost_cents"].every((k) => fx.order[k] === r.suggested[k])
      && r.suggested.pods <= r.max.pods && r.suggested.devices <= r.max.devices && r.suggested.cost_cents <= cap
      && fx.order.capped === r.suggested.pieces < r.max.pieces);
  const short = r.status === "short";
  check(`${tag} fixture: short exactly when below the minimum, exactly when the minimum costs more than the cap; colour by status`,
    short === r.suggested.pieces < r.min.pieces && short === r.min.cost_cents > cap && short === r.reasons.includes("fund_below_min")
      && r.rag === { short: "red", at_min: "amber", between: "green", at_max: "green" }[r.status]);
  check(`${tag} fixture: need = the maximum box (no 30-day cut here); the minimum's batch after it not due before it arrives`,
    (r.reasons.includes("max_30_days") || r.reasons.includes("floor_over_need")
      || (fx.need.pods === r.max.pods && fx.need.devices === r.max.devices && fx.need.cost_cents === r.max.cost_cents))
      && Date.parse(r.min.next_order_by) >= Date.parse(r.arrives_about) && fx.next.order_by === r.suggested.next_order_by);
  const sum = (kind) => fx.items.filter((i) => i.kind === kind).reduce((n, i) => n + i.qty, 0);
  check(`${tag} fixture: the flavour list adds up to the order; no buyer's name or name key in it`,
    sum("pod") === fx.order.pods && sum("device") === fx.order.devices && !/customer/i.test(JSON.stringify(fx)));
}

// 360 px, light and dark, every fold open: no sideways scroll; a screenshot of each for a look.
async function narrow(browser, tag) {
  for (const scheme of ["light", "dark"]) {
    const c360 = await browser.newContext({ viewport: { width: 360, height: 800 }, colorScheme: scheme, deviceScaleFactor: 2 });
    await c360.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
    const p360 = await c360.newPage();
    await p360.goto(`${BASE}/restock`);
    await p360.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const tiles = await p360.locator("#next-batch .plan-range .kpi").evaluateAll((els) =>
      els.map((k) => [...k.querySelectorAll(".kpi__label, .kpi__value")].every((e) => e.scrollWidth <= e.clientWidth + 1)));
    check(`${tag} 360 px ${scheme}: no sideways scroll with every fold open; the three tiles' labels and figures fit`,
      !(await sideways(p360)) && tiles.length === 3 && tiles.every(Boolean), JSON.stringify(tiles));
    await p360.locator("#next-batch").screenshot({ path: `${DIR}/shots/r-plan-${tag}-360-${scheme}.png` });
    await c360.close();
  }
}

async function context(browser, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const errors = [];

  if (STAFF) {
    const ctx = await context(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/inventory`);
    check("staff: no Restock tab", (await page.locator('.tabbar a[href="/restock"]').count()) === 0);
    await page.goto(`${BASE}/restock`);
    check("staff: Restock page explains it's for owners and managers", (await page.getByText("Restocking is for owners and managers.").count()) === 1);
    check("staff: no Next batch card, no plan figures", (await page.locator("#next-batch").count()) === 0 && !/Minimum|Suggested|Maximum/.test(await page.locator("main").innerText()));
    await page.goto(`${BASE}/restock/order?plan=1`);
    check("staff: Order stock from the plan is for owners and managers too", (await page.getByText("Ordering stock is for owners and managers.").count()) === 1
      && (await page.locator("#next-batch, .actionbar__total").count()) === 0);
    const st = await mock("/__log");
    check("staff: the plan is never asked for", !st.log.some((l) => l.rpc === "batch_plan"));
    await browser.close();
    console.log(results.join("\n"));
    return;
  }

  // Something is wrong when an element's text shows outside the folded pace-based plan: the card and the lists only.
  const outsidePace = (page) =>
    page.locator("main").evaluate((m) => {
      const c = m.cloneNode(true);
      c.querySelectorAll("#pace-plan").forEach((d) => d.remove());
      return c.innerText.replace(/\s+/g, " ");
    });
  const pieces = (page, label) => page.getByLabel(`Pieces of ${label}`).inputValue();

  if (OTW) {
    // A batch is on the way: the card plans the one after it (golden state B at 18:47: Batch 5, "between").
    fixtureChecks("batch_plan.on-the-way.json", "on the way");
    const ctx = await context(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}/restock`);
    const c = await rangeCard(page);
    check("on the way: Batch 4 is on the way, due Mon 7 Dec; order Batch 5 by Sat 5 Dec",
      c.lead === "Batch 4 is on the way, due Mon 7 Dec. Order Batch 5 by Sat 5 Dec.", c.lead);
    check("on the way: the order-by day (Sat 5 Dec 14:31) is On track (words), in 5 days; Batch 5 arrives about Sat 12 Dec",
      c.when === "On track in 5 days Arrives about Sat 12 Dec" && /chip--success/.test(c.whenChipClass), c.when);
    check("on the way: three tiles, Minimum ₱4,865 (27 pcs), Suggested ₱6,308 (27 pods, 8 devices), Maximum ₱12,379 (69 pcs)",
      c.tiles.length === 3 && /^MINIMUM ₱4,865 27 pcs$/i.test(c.tiles[0]) && /^SUGGESTED ₱6,308 27 pods 8 devices$/i.test(c.tiles[1])
        && /^MAXIMUM ₱12,379 69 pcs$/i.test(c.tiles[2]) && /^Suggested$/i.test(c.pick), c.tiles.join(" | "));
    check("on the way: about 3 of each flavour (27 pods over the 9 pod flavours to order)", c.each === "Suggested: about 3 of each flavour, if the supplier sells in sets.", c.each);
    check("on the way: status On track (words), its chip says what it rates (in the range), the suggestion and the range in one line, no choices",
      c.status === "On track: in the range Order ₱6,308 (35 pcs: 27 pods, 8 devices) for Batch 5: the most the fund pays on pick-up 4 times in 5. The range is ₱4,865 (27 pcs) to ₱12,379 (69 pcs)."
        && c.statusChip === "On track: in the range" && /chip--success/.test(c.statusChipClass) && c.choices.length === 0 && c.choose === "", c.status);
    check("on the way: two supplier bills close together when Batch 5 must be ordered (by Sat 5 Dec; Risk → Money, a link), then devices out since Mon 30 Nov 08:14",
      c.reasons.length === 2 && c.reasons[0] === "Batch 4 is still on the way when Batch 5 must be ordered (by Sat 5 Dec): two supplier bills close together (Risk → Money)."
        && c.reasons[1] === "No devices on the shelf since Mon 30 Nov 08:14."
        && (await page.locator('#next-batch .plan-reasons a[href="/sales/risk#money"]').innerText()) === "Risk → Money", c.reasons.join(" | "));
    check("on the way: the two hints, a week later, the usual gap 11.3 days", c.hints.length === 2 && c.hints[0] === HINT_MIN && c.hints[1] === hintMax("11.3"), c.hints.join(" | "));
    // The Risk → Money link inside the sentence has a taller tap area than its line (inline padding).
    const linkBox = await page.locator("#next-batch .plan-reasons a").evaluate((a) => ({
      tap: Math.round(a.getBoundingClientRect().height),
      line: Math.round(a.parentElement.getBoundingClientRect().height),
    }));
    check("on the way: the Risk → Money link's tap area is at least 44 px tall, its line unchanged (20 px a line)",
      linkBox.tap >= 44 && linkBox.line % 20 === 0, JSON.stringify(linkBox));
    check("on the way: one order-this number: no Pieces, Cost with fees or Money on pick-up tiles, no capped line",
      !/Cost with fees|Money on pick.up|The fund can pay for|\bPIECES\b/i.test(c.text), c.text.slice(0, 160));
    const flav = await texts(page.locator('#next-batch [aria-label="Batch 5 by flavour"] li'));
    check("on the way: by flavour, 9 flavours then the device; Bubblegum 5 first, 8 devices last, Strawberry has enough; 35 pcs",
      flav.length === 10 && flav[0] === "Bubblegum 0 on the shelf 5 to order" && flav[1] === "Banana 1 on the shelf 3 to order"
        && flav[8] === "Mix Berries 2 on the shelf 2 to order" && flav[9] === "Transparent Device · V5 Device · 0 on the shelf 8 to order"
        && c.text.includes("Nothing to order for Strawberry (3 left): it has enough on the shelf for now.")
        && (await page.locator("#next-batch .plan-list .section-head__count").innerText()) === "35 pcs", flav.join(" | "));
    await page.locator("#next-batch .plan-how > summary").click();
    const how = squeeze(await page.locator("#next-batch .plan-how").innerText());
    check("on the way: how it's worked out: what's left at arrival (Batch 4's devices), the range's sums, the money after Batch 4, Batch 6 next",
      how.includes("When Batch 5 arrives (about Sat 12 Dec): 0 pods and 2.8 devices left, and no buyers waiting.")
        && how.includes("21.3 pods and 4.9 devices. Rounded up: 22 + 5 = 27 pcs, ₱4,864.75. Never under 12 pcs")
        && how.includes("49.7 pods and 18.2 devices. Rounded up: 50 + 19 = 69 pcs, ₱12,379.25.")
        && how.includes("at least ₱6,402 on pick-up day (Fri 11 Dec to Tue 15 Dec), after paying ₱5,639 still owed on the batch on the way.")
        && how.includes("27 + 8 = 35 pcs, ₱6,307.75 (goods ₱6,055 + fees ₱252.75). At that cost the fund is short on pick-up 17% of the time.")
        && how.includes("Order Batch 6 by about Mon 14 Dec. The fund should have the money for Batches 4 and 5 by about Sat 12 Dec, 19 times in 20.")
        && how.includes("2 of 7 sold out, 1 of 5 deliveries measured, 1 of 4 order gaps."), how.slice(0, 240));
    check("on the way: no sideways scroll at 390 px", !(await sideways(page)));
    await page.screenshot({ path: `${DIR}/shots/r-phone-plan-otw.png`, fullPage: true });
    await narrow(browser, "otw");
    await page.goto(`${BASE}/restock`);
    await page.getByRole("link", { name: "Order this" }).click();
    await page.waitForURL(/\/restock\/order\?plan=1/, { waitUntil: "commit" });
    await page.getByText("Started from the Next batch plan for Batch 5").waitFor();
    const note = squeeze(await page.locator(".notice--info").innerText());
    check("on the way: Order this starts at Batch 5's suggestion (between: no minimum to add) and says what it couldn't fill",
      note === "Started from the Next batch plan for Batch 5: 35 pieces, about ₱6,308 with fees. Change any number before you save. 1 product of the plan isn't in the list: add it by hand.", note);
    check("on the way: Bubblegum 5 on Mint, Black 3 on Lychee, Yakult 3 on Blueberry, 8 devices on Peach: 33 pcs (Melon by hand)",
      (await pieces(page, "XBLACK MAX Pods · Mint")) === "5" && (await pieces(page, "XBLACK MAX Pods · Lychee")) === "3"
        && (await pieces(page, "XBLACK MAX Pods · Blueberry")) === "3" && (await pieces(page, "XBLACK MAX Pods · Peach")) === "8"
        && (await pieces(page, "XBLACK MAX Pods · Strawberry")) === ""
        && /^33 pcs/.test(await page.locator(".actionbar__total").innerText()), await page.locator(".actionbar__total").innerText());
    // The bar adds up the goods (no restock costs typed), so it says "of goods", not "with costs", beside the note's
    // "about ₱6,308 with fees".
    const barOtw = squeeze(await page.locator(".actionbar__meta").innerText());
    check("on the way: the bar says the pre-filled pieces' pesos are of goods, apart from the note's cost with fees",
      /^\d+ products · ₱[\d,]+ of goods$/.test(barOtw) && !barOtw.includes("with costs"), barOtw);
    check("no page errors", errors.length === 0, errors.join("; "));
    await browser.close();
    console.log(results.join("\n"));
    return;
  }

  if (NOMONEY) {
    // The money on pick-up can't be worked out (batch_plan.no-money.json: the database's answer with no money figures):
    // no range, so no Minimum, Suggested or Maximum; the plan's reason instead, and nothing to order.
    const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "batch_plan.no-money.json"), "utf8"));
    check("no money: fixture: no range, no money cap, nothing to order, the reason",
      fx.range === null && fx.money.cap_cents === null && fx.money.p20_cents === null && fx.order.pieces === 0
        && fx.items.every((i) => i.qty === 0) && fx.rule.reason === "The money on pick-up can't be worked out yet." && fx.current_batch !== null);
    const ctx = await context(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}/restock`);
    const card = page.locator("#next-batch");
    await card.waitFor();
    const text = squeeze(await card.innerText());
    check("no money: the card says Batch 4 isn't ordered, its order-by day passed, and why there is no order: the money can't be worked out yet",
      squeeze(await card.locator(".plan-lead").innerText()) === "No order for Batch 4 yet. Its order-by day was Fri 27 Nov."
        && text.includes("The money on pick-up can't be worked out yet."), text.slice(0, 200));
    check("no money: no Minimum, Suggested or Maximum, no status box, no list, no Order this",
      (await card.locator(".plan-range, .plan-status, .plan-hints, .plan-list").count()) === 0
        && !/Minimum|Suggested|Maximum/.test(text) && (await card.getByRole("link", { name: "Order this" }).count()) === 0, text.slice(0, 200));
    const tiles = await texts(card.locator(".plan-kpis .kpi"));
    check("no money: the four tiles: order-by Fri 27 Nov (Act now, passed 3 days ago), 0 pieces, ₱0, money on pick-up – not worked out yet",
      tiles.length === 4 && /^ORDER BY Fri 27 Nov Act now passed 3 days ago$/i.test(tiles[0]) && /^PIECES 0 nothing to order yet$/i.test(tiles[1])
        && /^COST WITH FEES ₱0(\.00)? goods ₱0 \+ fees ₱0$/i.test(tiles[2]) && /^MONEY ON PICK.UP – not worked out yet$/i.test(tiles[3]), tiles.join(" | "));
    await card.locator(".plan-how > summary").click();
    const how = squeeze(await card.locator(".plan-how").innerText());
    check("no money: how it's worked out has pace, delivery and the batch's need, and no money line",
      how.includes("Pace: pods 3.0 a day") && how.includes("One batch needs 85 pieces") && !/fund|pick-up day|short on pick-up/i.test(how), how.slice(0, 200));
    check("no money: no sideways scroll at 390 px", !(await sideways(page)));
    await page.screenshot({ path: `${DIR}/shots/r-phone-plan-nomoney.png`, fullPage: true });
    check("no page errors", errors.length === 0, errors.join("; "));
    await browser.close();
    console.log(results.join("\n"));
    return;
  }

  // Phone first: look and nav
  fixtureChecks("batch_plan.json", "state A");
  {
    const ctx = await context(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}/restock`);
    check("phone: Restock tab in the tab bar, current", (await page.locator('.tabbar a[href="/restock"][aria-current="page"]').count()) === 1);
    const tabs = await page.locator(".tabbar__item").count();
    check("phone: six tabs fit", tabs === 6, String(tabs));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check("phone: no sideways scroll", !overflow);
    // The Next batch card comes first, before the stock by product.
    const heads = await page.locator("main h2").allInnerTexts();
    check("phone: Next batch first, then Stock by product", heads[0] === "Next batch" && heads.indexOf("Stock by product") > 0, heads.join(" / "));
    const c = await rangeCard(page);
    check("phone: order Batch 4 today; its order-by day (Sat 28 Nov 01:11) shows as the evening before, Fri 27 Nov",
      c.lead === "Order Batch 4 today. Its order-by day was Fri 27 Nov.", c.lead);
    check("phone: the order-by day is Act now (words, not colour alone), passed 3 days ago; Batch 4 arrives about Mon 7 Dec",
      c.when === "Act now passed 3 days ago Arrives about Mon 7 Dec" && /chip--danger/.test(c.whenChipClass), c.when);
    check("phone: three tiles, Minimum ₱6,810 (38 pcs), Suggested ₱5,402 (24 pods, 6 devices; the status chip says it is below the Minimum), Maximum ₱15,195 (85 pcs)",
      c.tiles.length === 3 && /^MINIMUM ₱6,810 38 pcs$/i.test(c.tiles[0]) && /^SUGGESTED ₱5,402 24 pods 6 devices$/i.test(c.tiles[1])
        && /^MAXIMUM ₱15,195 85 pcs$/i.test(c.tiles[2]) && /^Suggested$/i.test(c.pick), c.tiles.join(" | "));
    check("phone: about 3 of each flavour (24 pods over the 9 pod flavours to order; Strawberry has enough)", c.each === "Suggested: about 3 of each flavour, if the supplier sells in sets.", c.each);
    check("phone: status Act now (words), its chip says what it rates (below the Minimum): the fund pays ₱5,402, below the Minimum ₱6,810",
      c.status === "Act now: below the Minimum The fund pays ₱5,402 (30 pcs: 24 pods, 6 devices) on pick-up 4 times in 5. That is below the Minimum, ₱6,810 (38 pcs)."
        && c.statusChip === "Act now: below the Minimum" && /chip--danger/.test(c.statusChipClass), c.status);
    check("phone: short: choose one of two: the suggestion and Batch 5 by Sat 5 Dec, or the Minimum with owner money as odds, each with its own verb",
      c.choose === "Choose one:" && c.choices.length === 2 && c.choices[0] === "Order ₱5,402 and order Batch 5 by Sat 5 Dec."
        && c.choices[1] === "Or order the Minimum with owner money ready on pick-up, paid back to the owner before any payout: ₱1,235 covers it 4 times in 5 and ₱2,335 covers it 19 times in 20. Some owner money is needed about 1 time in 2. The owner can mark it kept in the shop instead.",
      c.choices.join(" | "));
    check("phone: owner money is given as odds, never as up to", !/up to/i.test(c.text));
    check("phone: one reason line: devices out since Mon 30 Nov 08:14 (Batch 5 before arrival is in the choice when short)",
      c.reasons.length === 1 && c.reasons[0] === "No devices on the shelf since Mon 30 Nov 08:14.", c.reasons.join(" | "));
    check("phone: the two hints, a week later, the usual gap 12.5 days", c.hints.length === 2 && c.hints[0] === HINT_MIN && c.hints[1] === hintMax("12.5"), c.hints.join(" | "));
    check("phone: one order-this number: no Pieces, Cost with fees or Money on pick-up tiles, no capped line",
      !/Cost with fees|Money on pick.up|The fund can pay for|\bPIECES\b/i.test(c.text) && !/5,472|5,471/.test(c.text), c.text.slice(0, 160));
    const flav = await texts(page.locator('#next-batch [aria-label="Batch 4 by flavour"] li'));
    check("phone: by flavour (the database's flavour names), most first, devices last; Strawberry has enough; 30 pcs",
      flav.length === 10 && flav[0] === "Bubblegum 0 on the shelf 5 to order" && flav[1] === "Banana 1 on the shelf 3 to order"
      && flav[6] === "Yakult 1 on the shelf 2 to order" && flav[9] === "Transparent Device · V5 Device · 0 on the shelf 6 to order"
      && c.text.includes("Nothing to order for Strawberry (3 left): it has enough on the shelf for now.")
      && (await page.locator("#next-batch .plan-list .section-head__count").innerText()) === "30 pcs", flav.join(" | "));
    const outside = await outsidePace(page);
    check("phone: no Suggested order tile and no pace-based total outside its fold", !/Suggested order/i.test(outside) && !/\b112\b/.test(outside), outside.slice(0, 120));
    const pace = (await page.locator("#pace-plan > summary").innerText()).replace(/\s+/g, " ");
    check("phone: the pace-based plan is folded, with its total, not used yet", (await page.locator("#pace-plan[open]").count()) === 0
      && /Pace-based plan \(used after Batch 7 has sold out\) 112 pcs, about ₱23,520 at cost · not used yet/.test(pace), pace);
    await page.locator("#next-batch .plan-how > summary").click();
    const how = squeeze(await page.locator("#next-batch .plan-how").innerText());
    check("phone: how it's worked out: pace, delivery, what's left at arrival, the minimum and maximum sums, the money, the suggestion, the switch",
      /pods 3\.0 a day, devices 1\.1 a day/.test(how) && /about 7 days from order to shelf \(5 to 10; 1 measured\)/.test(how) && /every 12\.5 days/.test(how)
        && /When Batch 4 arrives \(about Mon 7 Dec\): 0 pods and 0 devices left, and buyers waiting for about 8\.3 pods\./.test(how)
        && /Minimum: what sells in the 7 days after it arrives, plus the buyers waiting, less what's left: 29\.6 pods and 7\.6 devices\. Rounded up: 30 \+ 8 = 38 pcs, ₱6,809\.50\. Never under 12 pcs/.test(how)
        && /Maximum: .* 61\.9 pods and 22\.5 devices\. Rounded up: 62 \+ 23 = 85 pcs, ₱15,195\.25\. Never more than 30 days of sales\./.test(how)
        && /at least ₱5,574 on pick-up day \(Sun 6 Dec to Thu 10 Dec\)\./.test(how)
        && /never above the Maximum: 24 \+ 6 = 30 pcs, ₱5,401\.50 \(goods ₱5,160 \+ fees ₱241\.50\)\. At that cost the fund is short on pick-up 18% of the time\./.test(how)
        && /Order Batch 5 by about Sat 5 Dec\./.test(how)
        && /Plan one batch at a time until Batch 7 has sold out: 2 of 7 sold out, 1 of 5 deliveries measured, 0 of 4 order gaps\./.test(how), how.slice(0, 240));
    await page.screenshot({ path: `${DIR}/shots/r-phone-reorder.png`, fullPage: true });
    await narrow(browser, "a");
    await page.goto(`${BASE}/restock/receive?suggested=1`);
    await page.screenshot({ path: `${DIR}/shots/r-phone-receive.png`, fullPage: true });
    await page.goto(`${BASE}/restock?view=batches`);
    // Each batch's net profit so far and the owner / manager shares: a line of its own that wraps, never cut off.
    const lines = await page.locator(".list-row__meta--wrap").evaluateAll((els) =>
      els.map((el) => ({ text: el.innerText.replace(/\s+/g, " "), cut: el.scrollWidth > el.clientWidth + 1 })),
    );
    check("phone: each batch shows its sales, what's owed, its net profit so far and the owner / manager shares, in full",
      lines.length === 4 && /pcs sold · ₱13,600 · ₱680 owed$/.test(lines[0].text) && /^Net profit so far ₱4,127 · owner ₱2,751\.33 · manager ₱1,375\.67$/.test(lines[1].text)
        && /23 of 30 pcs sold · ₱8,050$/.test(lines[2].text) && /^Net profit so far ₱2,978\.50 · owner ₱1,985\.67 · manager ₱992\.83$/.test(lines[3].text) && lines.every((l) => !l.cut),
      JSON.stringify(lines));
    check("phone: batches list has no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
    await page.screenshot({ path: `${DIR}/shots/r-phone-batches.png`, fullPage: true });
    await ctx.close();
  }

  const ctx = await context(browser, { width: 1280, height: 900 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  let st;

  // 1. Reorder: stock by product (the pace-based numbers stay for each product's status)
  await page.goto(`${BASE}/restock`);
  const kpis = await page.locator('[aria-label="Stock by product"] .kpi').allInnerTexts();
  check("4 to order now", /Order now\s*4/i.test(kpis[0]), kpis[0].replace(/\s+/g, " "));
  check("1 within a week", /Within a week\s*1/i.test(kpis[1]), kpis[1].replace(/\s+/g, " "));
  check("no Suggested order tile", kpis.length === 2 && (await page.getByText("Suggested order").count()) === 0, kpis.length);
  const orderNow = await page.locator("section:has(#sec-order) .list-row__title > span:first-child").allInnerTexts();
  check("Order now lists the fastest to run out first", orderNow.join(",") === "XBLACK MAX Pods · Strawberry,XBLACK MAX Pods · Mint,XBLACK MAX Pods · Lychee,XBLACK MAX Pods · Mango", orderNow.join(","));
  const mint = await page.locator('a[href$="0000000010"]').innerText();
  check("Mint: 2 / day, 2 days left, reorder at 20, no per-product suggestion", /2 \/ day · 2 days left · reorder at 20/.test(mint) && !/order 44/.test(mint), mint.replace(/\s+/g, " "));
  check("slow and idle products have their own sections", (await page.locator("#sec-ok").count()) === 1 && (await page.locator("#sec-idle").count()) === 1);
  await page.screenshot({ path: `${DIR}/shots/r-desk-reorder.png`, fullPage: true });

  // 2. Copy the Next batch's order list
  await page.getByRole("button", { name: "Copy order list" }).click();
  await page.getByText("Order list copied.").waitFor();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  // batch_plan names each item by its flavour and keeps its line apart, so the rows go under their line.
  check("Next batch's order list copied for the supplier: the suggestion, each flavour under its line",
    clip === ["Order for Cloud Factory: Batch 4 (Mon 30 Nov)", "BLXCK Signature 88000:", "• Bubblegum × 5", "• Banana × 3", "• Black × 3",
      "• Grapes × 3", "• Mango × 3", "• Watermelon × 3", "• Yakult × 2", "• Melon × 1", "• Mix Berries × 1", "Device:",
      "• Transparent Device · V5 × 6", "Total: 30 pcs"].join("\n"),
    clip.split("\n").join(" | "));

  // 3a. Order this: Order stock starts at the plan's pieces (the mock's rows the fixture names).
  await page.getByRole("link", { name: "Order this" }).click();
  await page.waitForURL(/\/restock\/order\?plan=1$/, { waitUntil: "commit" });
  await page.getByText("Started from the Next batch plan for Batch 4: 30 pieces, about ₱5,402 with fees.").waitFor();
  const note = squeeze(await page.locator(".notice--info").innerText());
  check("Order this: short, so the note says what to add to order the minimum instead, and what it couldn't fill",
    note === "Started from the Next batch plan for Batch 4: 30 pieces, about ₱5,402 with fees. The Minimum is 38 pieces, about ₱6,810: to order it, add 6 pods and 2 devices. Change any number before you save. 1 product of the plan isn't in the list: add it by hand.", note);
  check("Order this pre-fills the suggestion: Bubblegum's 5 on Mint, Mango 3, Banana 3, the 6 devices on Peach, 29 pcs (Melon by hand)",
    (await pieces(page, "XBLACK MAX Pods · Mint")) === "5" && (await pieces(page, "XBLACK MAX Pods · Mango")) === "3" && (await pieces(page, "XBLACK MAX Pods · Banana")) === "3"
      && (await pieces(page, "XBLACK MAX Pods · Peach")) === "6" && (await pieces(page, "XBLACK MAX Pods · Strawberry")) === ""
      && /^29 pcs/.test(await page.locator(".actionbar__total").innerText()), await page.locator(".actionbar__total").innerText());
  // The note gives the plan's cost with fees; the bar adds up the goods alone (no restock costs typed) and says so.
  const bar = squeeze(await page.locator(".actionbar__meta").innerText());
  check("Order this: the bar says its pesos are of goods (₱X of goods), not 'with costs', beside the note's '₱5,402 with fees'",
    /^\d+ products · ₱[\d,]+ of goods$/.test(bar) && !bar.includes("with costs"), bar);
  st = await mock("/__log");
  check("the plan comes from batch_plan", st.log.some((l) => l.rpc === "batch_plan"));
  await page.goto(`${BASE}/restock`);

  // 3. Low-stock alerts
  await page.getByRole("button", { name: /Update low-stock alerts \(7\)/ }).click();
  await page.waitForURL(/alerts=7/, { waitUntil: "commit" });
  await page.getByText("Low-stock alerts updated for 7 products.").waitFor();
  st = await mock("/__log");
  check("alerts set to reorder points", st.products[0].reorder_at === 20 && st.products[7].reorder_at === 5);
  check("alerts button gone once they match", (await page.getByRole("button", { name: /Update low-stock alerts/ }).count()) === 0);

  // 4. Order the pace-based list (from its fold): the pieces wait on the way, count as in stock, then Arrived puts them on the shelf.
  await page.locator("#pace-plan > summary").click();
  await page.getByRole("link", { name: "Order the pace-based list" }).click();
  await page.waitForURL(/\/restock\/order\?suggested=1/, { waitUntil: "commit" });
  check("order form starts at the suggested order", (await page.getByLabel("Pieces of XBLACK MAX Pods · Mint").inputValue()) === "44");
  check("running total", /112 pcs/.test(await page.locator(".actionbar__total").innerText()));
  await page.fill("#b-supplier", "Cloud Supply");
  await page.getByLabel("Pieces of XBLACK MAX Pods · Grape").fill("");
  await page.getByLabel("Cost per piece of XBLACK MAX Pods · Mint").fill("200");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.fill("#cost-shipping", "450");
  await page.fill("#cost-other", "50");
  await page.fill("#cost-other-label", "Courier");
  check("total with restock costs: goods + shipping + other, 'with costs'", /₱21,\d{3} with costs$/.test(squeeze(await page.locator(".actionbar__meta").innerText())), await page.locator(".actionbar__meta").innerText());
  check("total follows edits", /104 pcs/.test(await page.locator(".actionbar__total").innerText()));
  // A downpayment with the owner's money: the rest is shown as due on pick-up.
  await page.getByRole("radio", { name: "Downpayment" }).click();
  await page.fill("#pay-amount", "5000");
  await page.getByRole("radio", { name: "Owner's money" }).click();
  check("the order shows what is left to pay on pick-up", /₱1\d,\d{3}(\.\d\d)? to pay on pick-up/.test(await page.locator('section[aria-labelledby="pay-t"]').innerText()),
    (await page.locator('section[aria-labelledby="pay-t"]').innerText()).replace(/\s+/g, " "));
  await page.screenshot({ path: `${DIR}/shots/r-desk-order.png`, fullPage: true });
  await page.getByRole("button", { name: "Save order" }).click();
  await page.waitForURL(/\/restock\/batches\/[0-9a-f-]{36}\?ordered=1$/, { waitUntil: "commit" });
  const orderUrl = page.url().replace(/\?.*$/, "");
  st = await mock("/__log");
  const rb = st.log.filter((l) => l.rpc === "order_batch").at(-1)?.body.p;
  check("order sent with 4 products, today's date and the downpayment", rb && rb.items.length === 4 && rb.supplier === "Cloud Supply"
    && rb.payment.amount_cents === 500000 && rb.payment.source === "owner" && /^\d{4}-\d{2}-\d{2}$/.test(rb.ordered_on), JSON.stringify(rb?.payment));
  const mintItem = rb?.items.find((i) => i.product_id.endsWith("0000000010"));
  check("restock costs sent", rb?.shipping_cents === 45000 && rb?.other_cents === 5000 && rb?.tax_cents === 0 && rb?.other_label === "Courier", JSON.stringify({ s: rb?.shipping_cents, o: rb?.other_cents, l: rb?.other_label }));
  check("pieces and new cost per piece sent", mintItem?.qty === 44 && mintItem?.unit_cost_cents === 20000, JSON.stringify(mintItem));
  await page.getByText("Batch 2 ordered: 104 pcs on the way.").waitFor();
  const pay = (await page.locator("#payments").innerText()).replace(/\s+/g, " ");
  check("the order's page: on the way, the downpayment with whose money, what is still to pay", /On the way/.test(await page.locator("main").innerText())
    && /Owner's money/.test(pay) && /₱5,000/.test(pay) && /still to pay/.test(pay), pay.slice(0, 200));
  check("nothing on the shelf yet", st.products[0].on_hand === 4);
  // The reorder plan counts what is on the way: Mint isn't suggested again.
  await page.goto(`${BASE}/restock`);
  const coming = (await page.locator(".kpi").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")).find((t) => /On the way/i.test(t)) ?? "";
  check("Reorder shows the pieces on the way", /104 pcs/.test(coming), coming);
  const mintRow = (await page.locator('a[href$="0000000010"]').innerText()).replace(/\s+/g, " ");
  const paceList = await page.locator('[aria-label="Pace-based order"]').textContent();
  check("a product with pieces on the way says so and isn't suggested again", /44 on the way/.test(mintRow) && !/Mint/.test(paceList), mintRow);
  check("the order is listed under On the way", /Batch 2 · Cloud Supply/.test(await page.locator('section[aria-labelledby="coming-t"]').innerText()));
  // Arrived: one Mint short, the rest paid on pick-up from the company fund.
  await page.goto(orderUrl);
  await page.getByRole("button", { name: "Arrived" }).click();
  await page.getByLabel("Pieces of XBLACK MAX Pods · Mint that came").fill("43");
  check("Arrived shows what is still to pay after a short delivery", /₱1\d,\d{3}/.test(await page.locator('form[aria-label="Batch 2 arrived"]').innerText()));
  await page.getByRole("button", { name: "Put 103 pcs on the shelf" }).click();
  await page.waitForURL(/\?arrived=1$/, { waitUntil: "commit" });
  st = await mock("/__log");
  const ab = st.log.filter((l) => l.rpc === "arrive_batch").at(-1)?.body;
  check("Arrived sends the day, what came and the pick-up payment",
    ab && /^\d{4}-\d{2}-\d{2}$/.test(ab.p.received_on) && ab.p.items.length === 4 && ab.p.items.some((i) => i.qty === 43) && ab.p.payment.amount_cents === "rest" && ab.p.payment.source === "company",
    JSON.stringify(ab?.p));
  await page.getByText("Batch 2 arrived: 103 pcs on the shelf.").waitFor();
  check("paid in full on pick-up", /Paid in full/.test(await page.locator("#payments").innerText()));
  check("new batch page shows 0% sold", /0%/.test(await page.locator(".kpi--hero").innerText()));

  // 5. Batches
  await page.goto(`${BASE}/restock?view=batches`);
  const rows = await page.locator(".list-row").allInnerTexts();
  check("batches newest first, then stock before batches", /Batch 2/.test(rows[0]) && /Batch 1 · Cloud Supply/.test(rows[1]) && /Stock before batches/.test(rows[2]), rows.map((r) => r.split("\n")[0]).join(" / "));
  check("Batch 1: 40 of 120 sold, 33%, ₱680 owed", /40 of 120 pcs sold/.test(rows[1]) && /33%/.test(rows[1]) && /₱680 owed/.test(rows[1]), rows[1].replace(/\s+/g, " "));
  check("batches overview: still owed", /Still owed\s*₱680/i.test(await page.locator(".kpi").nth(1).innerText()));
  const profits = rows.map((r) => (/Net profit so far.*/.exec(r.replace(/\s+/g, " ")) ?? [""])[0]);
  check("each batch's net profit so far, owner and manager share (a new batch starts at ₱0)",
    /^Net profit so far ₱0 · owner ₱0 · manager ₱0/.test(profits[0]) && /^Net profit so far ₱4,127 · owner ₱2,751\.33 · manager ₱1,375\.67/.test(profits[1]) && /^Net profit so far ₱2,978\.50 · owner ₱1,985\.67 · manager ₱992\.83/.test(profits[2]),
    profits.join(" / "));
  await page.screenshot({ path: `${DIR}/shots/r-desk-batches.png`, fullPage: true });
  await page.getByRole("link", { name: /Batch 1 · Cloud Supply/ }).click();
  await page.waitForURL(/\/restock\/batches\/bbbbbbbb/, { waitUntil: "commit" });
  const k = (await page.locator(".kpi").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  check("batch KPIs: sold, sales, profit, pace", /33%/.test(k[0]) && /40 of 120 pcs · 78 left/.test(k[0]) && /NET SALES/i.test(k[1]) && /13,600/.test(k[1]) && /4,966\.67/.test(k[3]) && /36\.5% margin · after restocking fees/.test(k[3]) && /\/ day/.test(k[5]), k.join(" | "));
  check("still owed: ₱680 from Ana", /Still owed\s*₱680/i.test(k.join(" ")) && (await page.getByRole("link", { name: /Ana.*Sale #?4/s }).count()) === 1, k.find((x) => /owed/i.test(x)));
  const costs = (await page.locator("#pnl").innerText()).replace(/\s+/g, " ");
  check("batch cost in full: goods ₱25,200, shipping ₱500, tax ₱120, MOOE ₱80, ₱215.83 per piece", /Goods \(120 pcs\) ₱25,200/.test(costs) && /Shipping ₱500/.test(costs) && /Tax ₱120/.test(costs) && /MOOE ₱80/.test(costs) && /Cost per piece, all in: ₱215\.83/.test(costs), costs);
  check("net profit so far on the pieces sold", /Net profit so far\s*₱4,127/i.test(k.join(" ")), k.join(" | "));
  check("6 products in the batch", (await page.locator('section[aria-labelledby="lines-t"] .list-row').count()) === 6);
  await page.getByRole("button", { name: "Edit restock costs" }).click();
  await page.fill("#cost-tax", "100");
  await page.getByRole("button", { name: "Save costs" }).click();
  await page.waitForURL(/costs=saved/, { waitUntil: "commit" });
  await page.getByText("Restock costs saved.").waitFor();
  check("edited restock costs saved", /Tax ₱100 .*Cost per piece, all in: ₱215\.67/.test((await page.locator("#pnl").innerText()).replace(/\s+/g, " ")));
  await page.screenshot({ path: `${DIR}/shots/r-desk-batch1.png`, fullPage: true });
  await page.goto(`${BASE}/restock/batches/before`);
  check("stock before batches has its own page", (await page.getByText("before batches were recorded").count()) >= 1);

  // 6. Change the pace-based plan's days (in its fold)
  await page.goto(`${BASE}/restock`);
  await page.locator("#pace-plan > summary").click();
  await page.getByRole("button", { name: "Change these days" }).click();
  await page.fill("#plan-lead", "5");
  await page.fill("#plan-buffer", "2");
  await page.fill("#plan-cover", "21");
  await page.getByRole("button", { name: "Save plan" }).click();
  await page.waitForURL(/plan=saved/, { waitUntil: "commit" });
  const mint2 = await page.locator('a[href$="0000000010"]').innerText();
  check("new plan changes the reorder point (2 / day × 7 days = 14)", /reorder at 14/.test(mint2), mint2.replace(/\s+/g, " "));
  await page.locator("#pace-plan > summary").click();
  await page.getByRole("button", { name: "Change these days" }).click();
  await page.fill("#plan-cover", "0");
  await page.getByRole("button", { name: "Save plan" }).click();
  await page.getByText("Each order lasts 1 to 180 days.").waitFor();
  check("plan checks its numbers", true);

  check("no page errors", errors.length === 0, errors.join("; "));
  st = await mock("/__log");
  check("no unhandled backend calls", !st.log.some((l) => l.unhandled), JSON.stringify(st.log.filter((l) => l.unhandled)));
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => {
  console.log(results.join("\n"));
  console.error(e);
  process.exit(1);
});
