// Annotated phone screenshots for the App handbook: numbered red arrows + highlight boxes.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const OUT = process.argv[2];
// Optional picture names after the folder (e.g. 09-next-batch): shoot only those report pictures (00 and 09-12), not 01-08.
const ONLY = process.argv.slice(3);
const MINT = "00000000-0000-4000-8000-000000000010";
const B1 = "bbbbbbbb-0000-4000-8000-000000000001";

// callouts: [{ loc, side, open }] numbered in order. side = where the badge sits: left|right|top|bottom|corner.
// lenient: a callout that isn't found or isn't fully on the phone's screen (under the top bar, above the tab bar) is
// left out (and logged) but keeps its number, so the numbers still match the steps in lib/help.ts PICTURES.
// open: a long section that runs on under the tab bar; its box has no bottom edge and stops at the tab bar.
// also: a second element the same box takes in (two tiles a step names together).
// more: other elements the same step names, each in its own box without a number.
async function annotate(page, callouts, { lenient = false } = {}) {
  const boxes = [];
  const band = await page.evaluate(() => ({
    top: document.querySelector("header.topbar")?.getBoundingClientRect().bottom ?? 0,
    bottom: document.querySelector("nav.tabbar")?.getBoundingClientRect().top ?? innerHeight,
  }));
  for (const c of callouts) {
    const n = boxes.length + 1;
    let b = lenient ? await c.loc.first().boundingBox({ timeout: 3000 }).catch(() => null) : await c.loc.boundingBox();
    if (!b && !lenient) throw new Error("no box for callout " + n);
    const b2 = b && c.also ? await c.also.first().boundingBox({ timeout: 3000 }).catch(() => null) : null;
    if (b2) {
      const x = Math.min(b.x, b2.x), y = Math.min(b.y, b2.y);
      b = { x, y, width: Math.max(b.x + b.width, b2.x + b2.width) - x, height: Math.max(b.y + b.height, b2.y + b2.height) - y };
    }
    const inBand = b && b.y >= band.top - 1 && (c.open ? b.y < band.bottom - 40 : b.y + b.height <= band.bottom + 1);
    const keep = b && (!lenient || inBand);
    if (!keep) console.log(`  callout ${n} left out: ${b ? `off screen (${Math.round(b.y)}-${Math.round(b.y + b.height)}, screen ${Math.round(band.top)}-${Math.round(band.bottom)})` : "not found"}`);
    if (keep && c.open && b.y + b.height > band.bottom - 8) b = { ...b, height: band.bottom - 8 - b.y, open: true };
    boxes.push(keep ? { ...b, side: c.side || "left", dx: c.dx || 0, dy: c.dy || 0 } : null);
  }
  for (const c of callouts) for (const m of c.more ?? []) boxes.push({ ...(await m.boundingBox()), plain: true });
  await page.evaluate((boxes) => {
    const W = innerWidth, H = innerHeight, RED = "#E5341B", P = 4, R = 14, GAP = 44;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", W); svg.setAttribute("height", H);
    Object.assign(svg.style, { position: "fixed", inset: "0", zIndex: 2147483647, pointerEvents: "none" });
    svg.innerHTML = `<defs><marker id="hb-a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="${RED}"/></marker></defs>`;
    boxes.forEach((b, i) => {
      if (!b) return;
      const x = b.x - P, y = b.y - P, w = b.width + 2 * P, h = b.height + 2 * P;
      // An open box (a section that runs on under the tab bar) has no bottom edge.
      const rect = document.createElementNS(ns, b.open ? "path" : "rect");
      const shape = b.open
        ? { d: `M${x} ${y + h}V${y + 10}Q${x} ${y} ${x + 10} ${y}H${x + w - 10}Q${x + w} ${y} ${x + w} ${y + 10}V${y + h}` }
        : { x, y, width: w, height: h, rx: 10 };
      Object.entries({ ...shape, fill: "none", stroke: RED, "stroke-width": 3 }).forEach(([k, v]) => rect.setAttribute(k, v));
      svg.appendChild(rect);
      if (b.plain) return;
      // badge position and the point on the box it points to
      let bx, by, tx, ty;
      const cx = x + w / 2, cy = y + h / 2;
      if (b.side === "left") { bx = x - GAP; by = cy; tx = x; ty = cy; }
      else if (b.side === "right") { bx = x + w + GAP; by = cy; tx = x + w; ty = cy; }
      else if (b.side === "top") { bx = cx; by = y - GAP; tx = cx; ty = y; }
      else if (b.side === "corner") { bx = x + w - 6; by = y + 6; tx = bx; ty = by; }
      else { bx = cx; by = y + h + GAP; tx = cx; ty = y + h; }
      bx += b.dx; by += b.dy;
      bx = Math.min(W - R - 4, Math.max(R + 4, bx)); by = Math.min(H - R - 4, Math.max(R + 4, by));
      const len = Math.hypot(tx - bx, ty - by);
      if (len > R + 8) {
        const sx = bx + ((tx - bx) / len) * (R + 2), sy = by + ((ty - by) / len) * (R + 2);
        const ex = tx - ((tx - bx) / len) * 3, ey = ty - ((ty - by) / len) * 3;
        const line = document.createElementNS(ns, "line");
        Object.entries({ x1: sx, y1: sy, x2: ex, y2: ey, stroke: RED, "stroke-width": 3, "marker-end": "url(#hb-a)" }).forEach(([k, v]) => line.setAttribute(k, v));
        svg.appendChild(line);
      }
      const c = document.createElementNS(ns, "circle");
      Object.entries({ cx: bx, cy: by, r: R, fill: RED, stroke: "#fff", "stroke-width": 2.5 }).forEach(([k, v]) => c.setAttribute(k, v));
      svg.appendChild(c);
      const t = document.createElementNS(ns, "text");
      Object.entries({ x: bx, y: by + 5.5, "text-anchor": "middle", fill: "#fff", "font-size": 15, "font-weight": 700, "font-family": "system-ui, sans-serif" }).forEach(([k, v]) => t.setAttribute(k, v));
      t.textContent = String(i + 1);
      svg.appendChild(t);
    });
    (document.querySelector("dialog[open]") || document.body).appendChild(svg);
  }, boxes);
}
const clear = (page) => page.evaluate(() => document.querySelectorAll("body > svg, dialog > svg").forEach((s) => s.remove()));
async function scrollTo(page, loc, offset = 90) {
  await loc.evaluate((el, off) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - off), offset);
  await page.waitForTimeout(300);
}

// 0 and 9-12. Home, planning and the owner's reports (lib/help.ts PICTURES home, next-batch, scorecard, opportunity, risk).
// The report RPCs answer from e2e/fixtures/*.json (the golden shop on 30 Nov). Each page on its own, so one that fails still
// leaves the others. Every callout must sit fully on one phone screen, between the top bar and the tab bar; a long
// section is boxed with an open bottom.
async function reports(page, shot) {
  const want = (name) => !ONLY.length || ONLY.includes(name);
  // Week · Month · Quarter and This · Last (components/reports/PeriodChips.tsx).
  const periodChips = () => page.getByRole("navigation", { name: "Period length" }).locator("..");
  const report = async (name, route, ready, callouts) => {
    if (!want(name)) return;
    try {
      await page.goto(`${B}${route}`);
      await ready().waitFor({ timeout: 60000 });
      if (callouts.skip && (await callouts.skip())) return console.log(`${name} skipped: ${callouts.skipWhy}`);
      await callouts.scroll();
      await annotate(page, callouts.list(), { lenient: true });
      await shot(name);
    } catch (e) {
      console.log(`${name} skipped: ${e.message.split("\n")[0]}`);
      await clear(page).catch(() => {});
    }
  };

  // 0. Home (components/home/HomeScreen.tsx): 1 To do today, 2 Can pay out, 3 the other three tiles, 4 the next batch (it
  // runs on below).
  const tile = (label) => page.locator("a.kpi", { hasText: label });
  await report("00-home", "/", () => page.locator(".home-todo").first(), {
    scroll: () => page.evaluate(() => window.scrollTo(0, 0)),
    list: () => [
      { loc: page.locator("ul.list", { has: page.locator(".home-todo") }), side: "corner" },
      { loc: tile("Can pay out"), side: "corner" },
      { loc: tile("Cash on hand"), more: [tile("Sold today"), tile("Owed by buyers")], side: "corner" },
      { loc: page.locator(".home-card", { hasText: "Next batch" }), side: "corner", open: true },
    ],
  });

  // 9. Stock → Next batch (components/restock/NextBatchCard.tsx): the top of the card, on one phone screen. The
  // numbers match PICTURES next-batch: 1 by when (with its chip and the arrival), 2 Minimum · Suggested · Maximum,
  // 3 the status line in words, 4 what the two limits mean (it runs on below). The flavour list, Order this and Copy order
  // list sit under them, off this screen. Shot with the mock's PLAN=ahead (Batch 4 on the way, Batch 5 still to be
  // ordered in time, its Suggested between its Minimum and Maximum: the usual card). Below the Minimum (the default
  // fixture) the two choices make the card too tall for one screen, so that run leaves this picture out.
  const card = () => page.locator("#next-batch");
  await report("09-next-batch", "/restock", () => page.locator("#next-batch .plan-range"), {
    skip: async () => (await card().locator(".plan-status__choose").count()) > 0,
    skipWhy: "the plan is below its Minimum (too tall for one screen); restart the mock with SHOTS=1 PLAN=ahead and run with 09-next-batch",
    scroll: () => scrollTo(page, card(), 82), // the chips above it just hidden under the top bar
    list: () => [
      { loc: card().locator(".plan-when"), side: "corner" },
      { loc: card().locator(".plan-range"), side: "corner" },
      { loc: card().locator(".plan-status"), side: "top", dx: 35, dy: 34 }, // on its top edge, clear of the line above
      { loc: card().locator(".plan-hints"), side: "corner", open: true },
    ],
  });

  // 10. Sales → Reports → Weekly review: 1 the period chips, 2 Bottom line, 3 the Profit section (it runs on below).
  await report("10-scorecard", "/sales/scorecard", () => page.getByText("Bottom line").first(), {
    scroll: () => scrollTo(page, periodChips(), 66),
    list: () => [
      { loc: periodChips(), side: "corner" },
      { loc: page.locator(".sc-bottomline"), side: "corner" },
      { loc: page.locator("section.sc-section").filter({ has: page.getByRole("heading", { name: "Profit", exact: true }) }), side: "corner", open: true },
    ],
  });

  // 11. Sales → Reports → Empty shelves: 1 the period chips, 2 Profit lost to empty shelves and what ordering on time
  // would have saved, 3 Why the shelf was empty (it runs on below).
  await report("11-opportunity", "/sales/opportunity", () => page.getByText("Profit lost to empty shelves").first(), {
    scroll: () => scrollTo(page, periodChips(), 66),
    list: () => [
      { loc: periodChips(), side: "corner" },
      { loc: page.locator(".opp-kpi--lost"), also: page.locator(".opp-kpi--saved"), side: "corner" },
      { loc: page.locator("section[aria-labelledby='opp-why']"), side: "corner", open: true },
    ],
  });

  // 12. Sales → Reports → Risks: 1 the top risk (its status chip comes first), 2 the four figures, 3 Risks this week
  // (it runs on below).
  await report("12-risk", "/sales/risk", () => page.locator(".risk-lead").filter({ hasText: "Top risk" }), {
    scroll: () => scrollTo(page, page.locator(".risk-lead"), 80),
    list: () => [
      { loc: page.locator(".risk-lead"), side: "top", dx: 130 },
      { loc: page.locator(".kpi-grid").first(), side: "corner" },
      { loc: page.locator("#register"), side: "corner", open: true },
    ],
  });
}

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "light" });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); await clear(page); console.log("shot", name); };
  if (ONLY.length) {
    await reports(page, shot);
    return browser.close();
  }

  // 1. Sell
  await page.goto(`${B}/sell`);
  await page.locator(".product-tile").first().waitFor();
  await page.locator(".product-tile").nth(0).click();
  await page.waitForTimeout(800);
  console.log("bars", await page.locator(".actionbar").count(), await page.locator(".actionbar").innerHTML().catch(() => "none"));
  await annotate(page, [
    { loc: page.getByRole("search").first(), side: "bottom", dx: 120 },
    { loc: page.locator(".product-tile").nth(0), side: "bottom", dx: 0, dy: -4 },
    { loc: page.locator(".actionbar button", { hasText: "Charge" }), side: "top", dx: -40 },
  ]);
  await shot("01-sell");

  // 2. Checkout
  await page.locator(".actionbar button", { hasText: "Charge" }).click();
  const sheet = page.locator("dialog[open], .sheet").first();
  await page.getByRole("radiogroup", { name: "Payment method" }).waitFor();
  await page.fill("#co-cash", "1000").catch(() => {});
  await page.locator(".age-check").click();
  await page.waitForTimeout(300);
  await page.getByRole("radiogroup", { name: "Payment method" }).scrollIntoViewIfNeeded();
  await annotate(page, [
    { loc: page.getByRole("radiogroup", { name: "Payment method" }), side: "top", dx: 130 },
    { loc: page.locator("#co-cash"), side: "top", dx: 120 },
    { loc: page.locator(".age-check"), side: "top", dx: 130 },
    { loc: page.locator("button", { hasText: /^Charge ₱/ }).last(), side: "top", dx: -110 },
  ]);
  await shot("02-checkout");

  // 3. Product page: change stock with its batch
  await page.goto(`${B}/inventory/${MINT}`);
  const stock = page.locator("form[aria-labelledby='stock-form-t']");
  await stock.waitFor();
  await page.getByRole("radio", { name: "Count" }).click();
  await page.fill("#stk-qty", "4");
  await scrollTo(page, stock);
  await annotate(page, [
    { loc: page.getByRole("radiogroup", { name: "Kind of change" }), side: "top", dx: 130 },
    { loc: page.locator("#stk-batch"), side: "top", dx: 130 },
    { loc: page.locator("#stk-qty"), side: "top", dx: 130 },
    { loc: stock.getByRole("button", { name: /^Save/ }), side: "right" },
  ]);
  await shot("03-change-stock");

  // 4. Product page: reserve
  const res = page.locator("#reservations");
  await scrollTo(page, res);
  await annotate(page, [
    { loc: res.locator(".card__head"), side: "top", dx: 130 },
    { loc: res.getByRole("button", { name: "Reserve" }), side: "right" },
  ]);
  await shot("04-reserve");

  // 5. Order stock (the mock needs ORDER=1 for the Arrived picture: Batch 2 is on the way)
  await page.goto(`${B}/restock/order`);
  await page.locator("#b-supplier").waitFor();
  await page.fill("#b-supplier", "Cloud Supply");
  await scrollTo(page, page.locator("#b-supplier"));
  await annotate(page, [
    { loc: page.locator("#b-supplier"), side: "bottom", dx: 120 },
    { loc: page.locator("#b-date"), side: "bottom", dx: 120 },
  ]);
  await shot("05a-order-top");
  await page.locator("input[name^='qty']").first().fill("20");
  await page.waitForTimeout(300);
  const chips = page.locator(".filter-row");
  await scrollTo(page, chips, 140);
  await annotate(page, [
    { loc: chips, side: "top", dx: 100 },
    { loc: page.locator("input[name^='qty']").first(), side: "left", dy: 40 },
    { loc: page.locator("button", { hasText: "Save order" }).last(), side: "top", dx: -100 },
  ]).catch(async (e) => { console.log("order bottom fallback", e.message); });
  await shot("05b-order-items");
  const paySec = page.locator('section[aria-labelledby="pay-t"]');
  await page.getByRole("radio", { name: "Downpayment" }).click();
  await page.fill("#pay-amount", "2000");
  // Step 2 names whose money paid and, for the company fund, Paid from: one box takes in both.
  await scrollTo(page, paySec, 30);
  await annotate(page, [
    { loc: paySec.getByRole("radiogroup", { name: "How it was paid" }), side: "top", dx: 120 },
    { loc: paySec.getByRole("radiogroup", { name: "Whose money paid" }), also: paySec.getByRole("radiogroup", { name: "Paid from" }), side: "top", dx: 120 },
  ]);
  await shot("05c-order-payment");
  await page.goto(`${B}/restock/batches/bbbbbbbb-0000-4000-8000-0000000000f2`);
  await page.getByRole("button", { name: "Arrived" }).click();
  const af = page.locator("form[aria-label$=' arrived']");
  await af.locator("input[name^='arrived_']").last().fill("5");
  await scrollTo(page, af, 70);
  await annotate(page, [
    { loc: af.locator("#arr-date"), side: "bottom", dx: 120 },
    { loc: af.locator("input[name^='arrived_']").last(), side: "left", dy: 30 },
    { loc: af.getByRole("radiogroup", { name: "Paid on pick-up" }), side: "top", dx: 130 },
  ]).catch(async (e) => { console.log("arrived fallback", e.message); });
  await shot("05d-order-arrived");

  // 6. Batch page: fix a line, add a product
  await page.goto(`${B}/restock/batches/${B1}`);
  await page.locator("#lines-t").waitFor();
  const lychee = page.locator(".batch-move", { hasText: "Counted 2" }).first();
  await scrollTo(page, page.locator("li", { has: page.locator(".batch-move", { hasText: "Counted 2" }) }).first(), 200);
  await annotate(page, [
    { loc: page.locator(".batch-move", { hasText: "Received" }).nth(1).locator(".batch-move__text"), side: "left" },
    { loc: page.locator(".batch-move", { hasText: "Received" }).nth(1).getByRole("button", { name: "Fix" }), side: "left", dy: -40 },
    { loc: page.getByRole("button", { name: "Add a product to this batch" }), side: "right", dy: -30 },
  ]);
  await shot("06-batch-fix");

  // 7. Money (finance, distribute, reserve-fund): e2e/shots-finance.js.

  // 8. Owed (LATE=1: Buyer C is very late and comes first)
  await page.goto(`${B}/collectibles`);
  const collect = page.getByRole("button", { name: "Collect" }).first();
  await collect.waitFor();
  await annotate(page, [
    // 1 the buyer (a made-up name) with what they owe, and their sale with its Very late mark under it.
    { loc: page.locator("section", { has: page.getByRole("heading", { name: "Buyer C" }) }).last(), side: "corner", dy: -16 },
    { loc: collect, side: "left", dy: 40 },
  ]);
  await shot("08-collect");

  await reports(page, shot);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
