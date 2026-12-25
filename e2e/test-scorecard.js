// End-to-end: Sales → Reports → Weekly review (the Scorecard until 25 Dec) against mock-restock.js. Its report fixtures block answers from e2e/fixtures/*.json,
// the database's own answers on the golden shop at 30 Nov 18:45 (e2e/fixtures/make.sh): period_report and shelf_report
// are This month whatever period is asked for (November, with October's 5 days before it: the profit bridge and the
// changes a day show); opportunity_report follows the period: the Month view gets November's (shelf filled 41%, 72% in
// October; credit share 83%), the Quarter (and the Week) the Quarter's (46%, nothing before it; 80%); risk_report is
// the same moment (the order-by day Wed 25 Nov 01:03 shows as Tue 24 Nov, the deadline rule). SC=quarter (mock and
// suite): period_report.quarter.json and shelf_report.quarter.json, This quarter with no quarter before it (nothing to
// compare with, no profit bridge). Both bridges are drawn a row a step (StepBridge): every step's label and amount
// show on a 360px phone with nothing to scroll, in whole pesos that add up exactly to the totals shown (the Week chip
// gets period_report.week.json, whose steps rounded one by one would come to ₱1 more than its end). SC=nosales (mock
// and suite): This month on the 1st with nothing sold yet (1 Nov 10:20, October before it): the Profit section says
// so, with no change lines and no bridge. Owner: P7.
// Since 7 Dec: "Owed in days of sales" in Collections (at the end of the period, with the period before's under it) and
// "Cash from running the shop" under the cash walk (Collected − Stock − Expenses of the walk, Watch below the payouts,
// no chip on a week) with the sentence on why profit and cash differ; the Quarter's walk shows the owners' ₱5,039 of
// Batch 1 in Owners in and in Stock; Net profit says "before income tax". The owner's run (no SC) also checks the
// reasons sentence itself (lib/scorecard.ts madeWhy, compiled on the fly) in cases no fixture reaches: buyers paying down
// what they owed on either side of the gap, and parts that cancel out to the peso.
// Owner and manager: the way in from Reports, the four reports asked for together (same period), the period chips (URL and
// the database calls), the six sections in order, the bottom line (at most 3 sentences, status in words), the figures
// of the fixtures, one link each to Empty shelves and Risks, "too few days on the shelf to rank" for a short flavour,
// no number from Empty shelves' causes or Risks' odds, a 360px phone and dark mode with no sideways scroll.
// Staff: no way in, the page says who it is for, and no report is asked for. ROLE=owner|manager|cashier (as the mock's).
// BASE / MOCK override the app and mock addresses (default 127.0.0.1:3100 and :54321).
const { chromium } = require("playwright");
const fs = require("fs");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = process.env.BASE || "http://127.0.0.1:3100";
const MOCK = process.env.MOCK || "http://127.0.0.1:54321";
const ROLE = process.env.ROLE || "owner";
const QUARTER = process.env.SC === "quarter"; // the mock serves the Quarter's period_report and shelf_report
const NOSALES = process.env.SC === "nosales"; // the mock serves 1 Nov 10:20's: This month, nothing sold yet
const REPORTS = ["period_report", "shelf_report", "opportunity_report", "risk_report"];

const getLog = async () => (await (await fetch(`${MOCK}/__log`)).json()).log;
/** The report calls made since `mark` (the log is shared, so only new entries count). */
const reportCalls = async (mark) => (await getLog()).slice(mark).filter((l) => REPORTS.includes(l.rpc));
/** "₱21,893" → 21893, "−₱11,706" → −11706, "+₱1,320" → 1320 (a bridge row's amount, whole pesos). */
const pesoValue = (s) => {
  const m = s.replace(/[\s\u2060]/g, "").match(/^([+−-]?)₱([\d,]+)$/);
  return m ? (m[1] === "−" || m[1] === "-" ? -1 : 1) * Number(m[2].replace(/,/g, "")) : NaN;
};
/** Each bridge on the page (or in a part of it), as "label amount" rows. */
const bridges = (scope) => scope.locator(".step-bridge").evaluateAll((figs) => figs.map((fig) =>
  [...fig.querySelectorAll(".step-bridge__row")].map((e) => `${e.querySelector(".step-bridge__label").textContent} ${e.querySelector(".step-bridge__value").textContent}`)));
/** The shown steps add up exactly to the shown end: start + each move = end, to the peso. */
const addsUp = (rows) => {
  const v = rows.map((r) => pesoValue(r.slice(r.lastIndexOf(" ") + 1)));
  return v.length >= 2 && v.every(Number.isFinite) && v.slice(1, -1).reduce((a, b) => a + b, v[0]) === v[v.length - 1];
};
/** lib/scorecard.ts's pure functions, compiled on the fly with TypeScript's own transpiler, with the modules it needs when
 *  it runs (lib/report-period, risk, format and time), for sentences no fixture reaches. */
const loadScorecard = () => {
  const ts = require("typescript");
  const path = require("path");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "scorecard-"));
  try {
    for (const f of ["scorecard", "report-period", "risk", "format", "time"]) {
      const src = fs.readFileSync(path.join(__dirname, "..", "lib", `${f}.ts`), "utf8");
      const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
      fs.writeFileSync(path.join(dir, `${f}.js`), out.outputText);
    }
    return require(path.join(dir, "scorecard.js"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}${process.env.SC ? ` SC=${process.env.SC}` : ""}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const cookie = { name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([cookie]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const flat = (s) => s.replace(/\s+/g, " ").trim();
  const text = async () => flat(await page.locator("main").innerText());
  const section = (title) => page.locator("section.sc-section", { has: page.getByRole("heading", { name: title, exact: true, level: 2 }) });
  const sectionText = async (title) => flat(await section(title).innerText());
  fs.mkdirSync(`${__dirname}/shots`, { recursive: true });
  const done = async () => {
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(r.join("\n"));
    await browser.close();
    process.exit(r.some((l) => l.startsWith("FAIL")) ? 1 : 0);
  };

  if (ROLE === "cashier") {
    const mark = (await getLog()).length;
    await page.goto(`${B}/sales/reports`, { timeout: 120000 });
    check("no Reports list, so no Weekly review in it", (await page.getByText("This page is for owners and managers.").count()) === 1 && (await page.getByRole("link", { name: /Weekly review/ }).count()) === 0);
    await page.goto(`${B}/sales/scorecard`, { timeout: 120000 });
    check("the page says it is for owners and managers", (await page.getByText("The weekly review is for owners and managers.").count()) === 1);
    const calls = await reportCalls(mark);
    check("no report was asked for", calls.length === 0, JSON.stringify(calls.map((c) => c.rpc)));
    return done();
  }

  if (NOSALES) {
    // This month on the 1st before the first sale (period_report.no-sales.json): the database still gives October's
    // pace, −100% changes and a bridge to ₱0; the page shows only that nothing is sold yet.
    await page.goto(`${B}/sales/scorecard`, { timeout: 120000 });
    await page.locator(".sc-bottom").waitFor({ timeout: 120000 });
    const t = await text();
    check("the caption: 1 day of trading, a day against October, as of Sun 1 Nov 10:20",
      t.includes("1 day of trading · a day against October · as of Sun 1 Nov 10:20"), t.slice(t.indexOf("Sun 1 Nov"), t.indexOf("Sun 1 Nov") + 120));
    const profit = await sectionText("Profit");
    check("Profit leads with 'Nothing sold this month yet.'", profit.startsWith("Profit Nothing sold this month yet."), profit.slice(0, 120));
    const deltas = await section("Profit").locator(".sc-delta, .sc-note").allInnerTexts();
    check("no change lines on the tiles: no '100% less a day than October', no 'against ₱730 a day'",
      deltas.length === 0 && !/% less|% more|points (higher|lower)|against ₱/.test(profit), JSON.stringify(deltas));
    check("no profit bridge (₱730 → −₱730 → ₱0) and no 'What moved net profit'",
      (await section("Profit").locator(".step-bridge").count()) === 0 && !profit.includes("What moved net profit") && !profit.includes("Before, scaled"), profit.slice(0, 400));
    const b = (await page.locator(".sc-bottom__item").allInnerTexts()).map(flat);
    check("the bottom line says nothing about profit moving", !b.some((x) => /Net profit (rose|fell)/.test(x)), b.join(" | "));
    const walk = (await bridges(section("Cash and payouts")))[0] ?? [];
    check("the cash walk still shows, and adds up: ₱2,240, nothing in or out yet",
      walk.join(" | ") === "Start ₱2,240 | Collected ₱0 | Stock ₱0 | Expenses ₱0 | Payouts ₱0 | End ₱2,240" && addsUp(walk), walk.join(" | "));
    check("the credit share line says no sales yet", (await sectionText("Collections")).includes("No sales this month yet."));
    // The two KPIs on the 1st: nothing made or spent yet (On track at ₱0, no payouts), and October's credit in days.
    const made = flat(await page.locator(".sc-made").innerText());
    check("Cash from running the shop ₱0 On track (no payouts: On track at ₱0 or more)",
      made === "Cash from running the shop money collected, less stock (whoever paid for it), expenses and tax. Owner money and payouts are left out. On track at ₱0 or more. ₱0 On track", made);
    check("…nothing sold or spent yet", flat(await page.locator(".sc-made__why").innerText()) === "Nothing sold or spent yet.");
    const owed = flat(await page.locator(".sc-owed").innerText());
    check("Owed in days of sales 4.3 days On track, sales a day since opening (6 days open)",
      owed === "Owed in days of sales what buyers owe now (₱5,440), in days of sales (₱1,280 a day since opening). On track up to 7 days, the usual time to collect. 4.3 days On track", owed);
    check("…3.5 days at the end of October", flat(await page.locator(".sc-owed__prev").innerText()) === "3.5 days at the end of October");
    await page.screenshot({ path: `${__dirname}/shots/scorecard-${ROLE}-nosales.png`, fullPage: true });
    for (const scheme of ["light", "dark"]) {
      const c2 = await browser.newContext({ viewport: { width: 360, height: 780 }, colorScheme: scheme });
      await c2.addCookies([cookie]);
      const p2 = await c2.newPage();
      p2.on("pageerror", (e) => errors.push(e.message));
      await p2.goto(`${B}/sales/scorecard`, { timeout: 120000 });
      await p2.locator(".sc-bottom").waitFor({ timeout: 120000 });
      await p2.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      check(`360px ${scheme}: no sideways scroll`, !(await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
      await c2.close();
    }
    return done();
  }

  // The reasons sentence in cases no fixture reaches (madeWhy itself, on the Month fixture's shape, with the golden
  // shop's own figures): buyers paying down what they owed on either side of the gap, and parts that cancel out.
  if (ROLE === "owner" && !process.env.SC) {
    const sc = loadScorecard();
    const base = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/period_report.json`, "utf8"));
    const none = { capital_cents: 0, stock_cents: 0, owner_stock_cents: 0, costs_cents: 0, payouts_cents: 0, other_cents: 0 };
    const mk = (period, cash, why) => ({ ...base, period: { ...base.period, ...period }, cash: { ...base.cash, ...none, ...cash, why } });
    const cases = [
      ["profit ahead of cash, partly offset by buyers paying down (1–9 Nov)",
        mk({ from: "2026-11-01", to: "2026-11-09" },
          { start_cents: 224000, in_cents: 608000, stock_cents: 519400, costs_cents: 64000, end_cents: 248600, made_cents: 24600 },
          { profit_cents: 27220, buyers_cents: 416000, stock_cents: -418620, supplier_cents: 0, tax_cents: 0 }),
        "₱26 of November's profit isn't cash yet: ₱4,186 more stock on the shelf and on the way; partly offset by ₱4,160 collected from buyers on earlier sales."],
      ["cash ahead of profit, buyers paying down among the reasons (16–22 Nov as Last week)",
        mk({ kind: "week", back: 1, from: "2026-11-16", to: "2026-11-22", last: "2026-11-22", prev_from: "2026-11-09", prev_to: "2026-11-15" },
          { start_cents: 100000, in_cents: 584000, end_cents: 684000, made_cents: 584000 },
          { profit_cents: 200240, buyers_cents: 176000, stock_cents: -513640, supplier_cents: 721400, tax_cents: 0 }),
        "₱3,838 more cash than profit last week: ₱7,214 not paid to the supplier yet, ₱1,760 collected from buyers on earlier sales; partly offset by ₱5,136 more stock on the shelf and on the way."],
      ["the same so far, the parts that cancel out still named",
        mk({}, { start_cents: 0, in_cents: 100000, end_cents: 100000, made_cents: 100000 },
          { profit_cents: 100000, buyers_cents: 0, stock_cents: -721400, supplier_cents: 721400, tax_cents: 0 }),
        "Profit and cash from running the shop are the same so far: ₱7,214 more stock on the shelf and on the way, offset by ₱7,214 not paid to the supplier yet."],
    ];
    for (const [name, p, want] of cases) {
      const got = sc.madeWhy(p);
      check(`the reasons sentence, ${name}`, got === want, got);
    }
  }

  // The way in: Reports → Weekly review, the first in the list ("due" on Mondays, by the real day).
  await page.goto(`${B}/sales/reports`, { timeout: 120000 });
  const row = page.locator("main").getByRole("link", { name: /^Weekly review/ });
  const monday = new Date(Date.now() + 8 * 3600000).getUTCDay() === 1;
  check("Reports lists the Weekly review first, with what it answers", flat(await page.locator(".report-row").first().innerText()) === `Weekly review ${monday ? "due " : ""}How did the week or month go, and what to do`,
    flat(await page.locator(".report-row").first().innerText()));
  let mark = (await getLog()).length;
  await row.click();
  await page.waitForURL(/\/sales\/scorecard/, { timeout: 120000 });
  await page.locator(".sc-bottom").waitFor({ timeout: 120000 });
  check("Reports stays lit, with the way back to the list", (await page.locator('nav[aria-label="Sales"] a[aria-current="page"]').innerText()).trim() === "Reports"
    && (await page.getByRole("link", { name: "Back to Reports" }).getAttribute("href")) === "/sales/reports" && (await page.title()) === "Weekly review");
  let calls = await reportCalls(mark);
  const asked = (fn, period, back) => calls.some((c) => c.rpc === fn && c.body.p_period === period && c.body.p_back === back);
  check(
    "it asks for This month from period_report, shelf_report and opportunity_report",
    asked("period_report", "month", 0) && asked("shelf_report", "month", 0) && asked("opportunity_report", "month", 0),
    JSON.stringify(calls.map((c) => [c.rpc, c.body])),
  );
  check("…and for risk_report (now)", calls.some((c) => c.rpc === "risk_report"));
  if (QUARTER) {
    // The Quarter chip: the URL, the chips and the figures (the Quarter's fixtures) now agree.
    mark = (await getLog()).length;
    await page.getByRole("link", { name: "Quarter", exact: true }).click();
    await page.waitForURL(/period=quarter&back=0/, { timeout: 120000 });
    await page.getByRole("link", { name: "This quarter", exact: true }).waitFor();
    await page.locator(".sc-bottom").waitFor({ timeout: 120000 });
    calls = await reportCalls(mark);
    check("Quarter asks for this quarter (all three period reports)",
      asked("period_report", "quarter", 0) && asked("shelf_report", "quarter", 0) && asked("opportunity_report", "quarter", 0),
      JSON.stringify(calls.map((c) => [c.rpc, c.body])));
  }

  const t = await text();
  check(
    "the caption says the period, its days, what it is compared with, and the moment",
    QUARTER
      ? t.includes("1 Oct to 30 Nov (so far; the quarter ends Thu 31 Dec) · 35 days of trading · as of Mon 30 Nov 18:45")
      : t.includes("1 Nov to 30 Nov · 30 days of trading · a day against October · as of Mon 30 Nov 18:45"),
    t.slice(t.indexOf("days of trading") - 40, t.indexOf("days of trading") + 60),
  );

  // The six sections, in order.
  const titles = (await page.locator("section.sc-section > .card__title, section.sc-section .sc-section__head > .card__title").allInnerTexts()).map((x) => x.trim());
  check("six sections in order", titles.join(" / ") === "Bottom line / Profit / Shelf / Collections / Cash and payouts / Products", titles.join(" / "));

  // 1. Bottom line: at most three sentences, the first that apply, each status in words.
  const items = page.locator(".sc-bottom__item");
  const n = await items.count();
  check("the bottom line has 1 to 3 sentences", n >= 1 && n <= 3, String(n));
  const b = (await items.allInnerTexts()).map(flat);
  check(
    "first: short for Batch 4 (the plan's ₱4,029) if paid at order (Watch)",
    /^Watch Batch 4 will cost about ₱4,029 and the fund holds ₱1,750: ₱2,279 short if the supplier asks to be paid when you order\. Hold payouts, collect what is owed, or ask to pay on pick-up\. Risks/.test(b[0] || ""),
    b[0],
  );
  check("second: order Batch 4 today (Act now); its order-by day (Wed 25 Nov 01:03) reads Tue 24 Nov, as on Next batch",
    /^Act now Order Batch 4 today: its order-by day was Tue 24 Nov\. Next batch/.test(b[1] || ""), b[1]);
  const goes = await page.locator(".sc-bottom a.sc-go").evaluateAll((els) => els.map((a) => a.getAttribute("href")));
  check("…each with its link: Risks, then Next batch", goes[0].startsWith("/sales/risk") && goes[1] === "/restock", goes.join(" "));
  // The Bottom line's links ("Risks →", "Next batch →", …) are 44 px tall tap targets on a phone.
  const goH = await page.locator("a.sc-go").evaluateAll((els) => els.map((a) => Math.round(a.getBoundingClientRect().height)));
  check("every 'act on it' link (a.sc-go) is at least 44 px tall", goH.length >= 3 && goH.every((h) => h >= 44), goH.join(","));
  if (QUARTER)
    check(
      "third: nothing to compare profit with, so the shelf empty, the headline figure only (Act now)",
      /^Act now The shelf had nothing to sell for 5\.4 days: about ₱2,565 of profit lost\. Empty shelves/.test(b[2] || ""),
      b[2],
    );
  else {
    check(
      "third: profit moved against October's pace, its largest part, no status chip (a fact, not a colour)",
      /^Net profit fell ₱12,418 against October's pace, mostly from selling fewer pieces a day \(−₱12,315\)\. Profit/.test(b[2] || "")
        && (await items.nth(2).locator(".chip").count()) === 0,
      b[2],
    );
    check("…linked to the Profit section", (await items.nth(2).locator('a[href="#profit"]').count()) === 1);
    check("the shelf empty waits its turn (only three)", !b.some((x) => x.includes("nothing to sell")));
  }
  check("late payers wait their turn (only three)", !b.some((x) => x.includes("owed is late")));

  // 2. Profit.
  const tile = async (label) => flat(await section("Profit").locator(".kpi", { hasText: new RegExp(label, "i") }).first().innerText());
  const profit = await sectionText("Profit");
  const deltas = await section("Profit").locator(".sc-delta").evaluateAll((els) => els.map((e) => [e.textContent.trim(), e.className]));
  if (QUARTER) {
    check("net profit ₱13,124, ₱375 a day", /₱13,124/.test(await tile("Net profit")) && /₱375 a day/.test(await tile("Net profit")), await tile("Net profit"));
    check("gross margin 47.7%", /47\.7%/.test(await tile("Gross margin")));
    check("net sales ₱29,080, ₱831 a day", /₱29,080/.test(await tile("Net sales")) && /₱831 a day/.test(await tile("Net sales")));
    check("pieces 87, 2.5 a day", /\b87\b/.test(await tile("Pieces sold")) && /2\.5 a day/.test(await tile("Pieces sold")));
    check("the lead says nothing earlier to compare with", profit.includes("Net profit was ₱13,124 over 35 days of trading") && profit.includes("nothing earlier to compare it with yet"), profit.slice(0, 200));
    check("no change a day on any tile, with no quarter before", deltas.length === 0, JSON.stringify(deltas));
    check("price and landed cost a piece, no earlier figure", profit.includes("87 pieces × ₱334 a piece ₱29,080") && profit.includes("87 pieces × ₱175 landed cost a piece (₱15,216)"));
    check("costs in brackets", profit.includes("(₱15,216)") && profit.includes("(₱740)"));
    check("Net profit says it is before income tax", profit.includes("Net profit before income tax ₱13,124"), profit.slice(profit.lastIndexOf("Net profit") - 20, profit.lastIndexOf("Net profit") + 60));
    check("no profit bridge without a period before", (await section("Profit").locator(".step-bridge").count()) === 0 && !profit.includes("What moved net profit"));
  } else {
    check("net profit ₱9,475, ₱316 a day, ▼ 57% less a day than October (bad news)",
      (await tile("Net profit")) === "NET PROFIT ₱9,475 ₱316 a day ▼ 57% less a day than October", await tile("Net profit"));
    check("gross margin 47.7%, ▲ 0.2 points higher than October",
      (await tile("Gross margin")) === "GROSS MARGIN 47.7% left after the landed cost of stock ▲ 0.2 points higher than October", await tile("Gross margin"));
    check("net sales ₱21,400, ₱713 a day, ▼ 54% less a day than October",
      (await tile("Net sales")) === "NET SALES ₱21,400 ₱713 a day ▼ 54% less a day than October", await tile("Net sales"));
    check("pieces 63, 2.1 a day, ▼ 56% less a day than October",
      (await tile("Pieces sold")) === "PIECES SOLD 63 2.1 a day ▼ 56% less a day than October", await tile("Pieces sold"));
    check("the changes are coloured good / bad and say so in words (▲ / ▼, more / less)",
      deltas.length === 4 && deltas.filter(([, c]) => /rpt-delta--bad/.test(c)).length === 3 && deltas.filter(([, c]) => /rpt-delta--good/.test(c)).length === 1,
      JSON.stringify(deltas));
    check("the lead: down ₱12,418 on October's pace, mostly fewer pieces a day",
      profit.includes("Net profit was ₱9,475: down ₱12,418 on October's pace, mostly from selling fewer pieces a day (−₱12,315)."), profit.slice(0, 200));
    check("price and landed cost a piece, with October's", profit.includes("63 pieces × ₱340 a piece; ₱320 before ₱21,400") && profit.includes("63 pieces × ₱178 landed cost a piece; ₱168 before (₱11,185)"));
    check("costs in brackets", profit.includes("(₱11,185)") && profit.includes("(₱740)"));
    check("Net profit says it is before income tax", profit.includes("Net profit before income tax ₱9,475"), profit.slice(profit.indexOf("(₱740)"), profit.indexOf("(₱740)") + 80));
    // The bridge: October's net profit at November's length, then each part, to November's: a row a step, in order.
    const steps = await section("Profit").locator(".step-bridge__row").evaluateAll((els) =>
      els.map((e) => `${e.querySelector(".step-bridge__label").textContent} ${e.querySelector(".step-bridge__value").textContent}`));
    check("the profit bridge, a row a step: ₱21,893 before (scaled), pieces −₱12,315, price +₱1,240, cost −₱603, expenses −₱740, ₱9,475 this month",
      (await section("Profit").locator(".step-bridge").count()) === 1 && profit.includes("What moved net profit")
        && steps.join(" | ") === "Before, scaled ₱21,893 | Pieces −₱12,315 | Price +₱1,240 | Cost −₱603 | Expenses −₱740 | This month ₱9,475",
      steps.join(" | "));
    check("…the totals stand out (bold, the end set apart) and a screen reader hears the start and the end",
      (await section("Profit").locator(".step-bridge__row--total").count()) === 2 && (await section("Profit").locator(".step-bridge__row--end").count()) === 1
        && (await section("Profit").locator(".step-bridge figcaption").textContent()) === "Profit bridge: October at this period's length 21893 pesos, this month 9475 pesos");
    // One scale for every row: each step's bar starts where the one before ended.
    check("…each bar starts where the step before it ended (one scale for every row)",
      await section("Profit").locator(".step-bridge").evaluate((fig) => {
        const bars = [...fig.querySelectorAll(".step-bridge__bar")].map((b) => b.getBoundingClientRect());
        // Before (0 → 21,893), Pieces down (21,893 → 9,578), Price up, Cost down, Expenses down, then the total from 0.
        const near = (a, b) => Math.abs(a - b) <= 1.5;
        return near(bars[1].right, bars[0].right) && near(bars[2].left, bars[1].left) && near(bars[3].right, bars[2].right)
          && near(bars[4].right, bars[3].left) && near(bars[5].left, bars[0].left) && near(bars[5].right, bars[4].left);
      }));
    check("…and says how the period before is scaled", profit.includes("The period before is scaled to this period's days."));
    check("…its steps add up exactly to the ₱9,475 shown (₱21,893 − ₱12,315 + ₱1,240 − ₱603 − ₱740)", addsUp(steps), steps.join(" | "));
  }

  // 3. Shelf (the tiles from opportunity_report for the period on screen: November's in the Month view, the Quarter's
  // with SC=quarter; the chart from shelf_report, this period's).
  const shelf = await sectionText("Shelf");
  if (QUARTER) {
    check("in stock 46%, 5.0 of 11 flavours, nothing before it to compare with", /46%/.test(shelf) && shelf.includes("5.0 of 11 flavours on an average day") && !shelf.includes("points"), shelf.slice(0, 300));
    check("empty / thin / full 5.4 / 7.1 / 12.3", /Days with nothing to sell 5\.4 7\.1 days thin · 12\.3 days full/i.test(shelf));
    check("the lead's pieces a day are this quarter's own full-shelf days (the period named), not the 90-day tile's",
      shelf.includes("On this quarter's full-shelf days the shop sold 5.2 pieces a day, 1.0 on thin ones: sales followed the shelf."), shelf.slice(0, 160));
  } else {
    check("in stock 41%, 4.6 of 11 flavours, ▼ 31.0 points lower than October (bad news)",
      /41%/.test(shelf) && shelf.includes("4.6 of 11 flavours on an average day") && shelf.includes("▼ 31.0 points lower than October")
        && (await section("Shelf").locator(".sc-delta.rpt-delta--bad").count()) === 1, shelf.slice(0, 300));
    check("empty / thin / full 5.4 / 7.1 / 9.0", /Days with nothing to sell 5\.4 7\.1 days thin · 9\.0 days full/i.test(shelf));
    check("the lead's pieces a day are this month's own full-shelf days (the period named), not the 90-day tile's",
      shelf.includes("On this month's full-shelf days the shop sold 5.0 pieces a day, 1.0 on thin ones: sales followed the shelf."), shelf.slice(0, 160));
  }
  check("the pace tiles say they are 90 days: usual pace 3.0, full-shelf pace 5.2",
    /Usual pace \(90 days\) 3\.0 pieces a day while there is stock/i.test(shelf) && /Full-shelf pace \(90 days\) 5\.2 pieces a day with a full shelf/i.test(shelf),
    shelf.slice(shelf.search(/Usual pace/i), shelf.search(/Usual pace/i) + 140));
  await section("Shelf").getByText("Show as table").click();
  const days = (await section("Shelf").locator(".chart__table tbody tr").allInnerTexts()).map(flat);
  check(
    QUARTER ? "the chart's table lists each day from opening (27 Oct, 35 days) with pieces sold" : "the chart's table lists each day of November (30) with pieces sold",
    QUARTER
      ? days.length === 35 && days[0] === "27 Oct 10.0 8 ₱2,560"
      : days.length === 30 && days[0] === "1 Nov 4.0 0 ₱0" && days[2] === "3 Nov 3.6 4 ₱1,280",
    days.slice(0, 3).join(" | "),
  );
  const heads = (await section("Shelf").locator(".chart__table thead th").allInnerTexts()).map(flat);
  check("the table's short heads: Day, Flavours, Pieces, Sales", heads.join(" | ").toLowerCase() === "day | flavours | pieces | sales", heads.join(" | "));
  const opp = section("Shelf").locator(".sc-goline").getByRole("link", { name: /Empty shelves/ });
  check("one line to Empty shelves: about ₱2,565", /Act now Profit lost to empty shelves: about ₱2,565 Empty shelves/.test(flat(await section("Shelf").locator(".sc-goline").innerText())));
  const oppHref = QUARTER ? "/sales/opportunity?period=quarter&back=0" : "/sales/opportunity?period=month&back=0";
  check("…linked for the same period", (await opp.getAttribute("href")) === oppHref, await opp.getAttribute("href"));

  // 4. Collections (now).
  const col = await sectionText("Collections");
  check("owed ₱9,950, ₱340 late, status in words", col.startsWith("Collections Act now ₱9,950 is still owed; ₱340 of it is later than buyers usually pay."), col.slice(0, 120));
  check("Usual / Late / Very late", col.includes("Usual ₱9,610") && col.includes("Late ₱0") && col.includes("Very late ₱340"));
  check("the rule from 34 sales paid in full", col.includes("From 34 sales paid in full: half within 9 days. Late after 11 days, Very late after 18."));
  check(QUARTER ? "the period's credit share (the Quarter's 79.5%)" : "the period's credit share (November's 82.7%)",
    col.includes(QUARTER ? "80% of this quarter's sales were sold on credit" : "83% of this month's sales were sold on credit"));
  check("the footnote: owed in days at the end of the period, still owed as of now",
    col.includes("Owed in days of sales is at the end of the period; Still owed is as of now, every sale not paid in full yet."));
  // Owed in days of sales (period_report's owed_days): right after the lead, above the bars, with Risks' label, figure
  // (one decimal) and rule; This period, so "owe now". The period before's figure under it (none for the Quarter).
  const owedRow = flat(await section("Collections").locator(".sc-owed").innerText());
  check("Owed in days of sales 13.9 days Watch: what buyers owe now, ₱713 a day, On track up to 9 days",
    owedRow === "Owed in days of sales what buyers owe now (₱9,950), in days of sales (₱713 a day over the last 30 days). On track up to 9 days, the usual time to collect. 13.9 days Watch",
    owedRow);
  check("…the row comes before the Usual / Late / Very late bars",
    await section("Collections").evaluate((s) => {
      const row = s.querySelector(".sc-owed"), bars = s.querySelector(".rpt-bars, figure");
      return !!row && !!bars && !!(row.compareDocumentPosition(bars) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
  const owedPrev = await section("Collections").locator(".sc-owed__prev").allInnerTexts();
  check(QUARTER ? "…no line for the period before (no quarter before it)" : "…3.5 days at the end of October",
    QUARTER ? owedPrev.length === 0 : owedPrev.length === 1 && owedPrev[0].trim() === "3.5 days at the end of October", JSON.stringify(owedPrev));

  // 5. Cash and payouts.
  const cash = await sectionText("Cash and payouts");
  // The Quarter holds Batch 1, which the owners paid the supplier for (₱5,039): it shows in Owners in and in Stock, so
  // Collected − Stock − Expenses is Cash from running the shop and the end is unchanged.
  check(
    QUARTER ? "where the cash went since opening, the owners' stock payment named" : "where the cash went in November (₱2,240 at the end of October)",
    cash.includes(QUARTER
      ? "Cash went from ₱0 to ₱1,750: ₱19,130 came in and ₱5,039 was put in by the owners (stock they paid the supplier for); ₱17,447 went to stock, ₱740 to expenses and ₱4,232 to payouts."
      : "Cash went from ₱2,240 to ₱1,750: ₱16,890 came in; ₱12,408 went to stock, ₱740 to expenses and ₱4,232 to payouts."),
    cash.slice(0, 260),
  );
  const walk = await section("Cash and payouts").locator(".step-bridge__row").evaluateAll((els) =>
    els.map((e) => `${e.querySelector(".step-bridge__label").textContent} ${e.querySelector(".step-bridge__value").textContent}`));
  check(QUARTER ? "the cash walk, a row a step: start, collected, owners in, stock (fund and owners), expenses, payouts, end"
    : "the cash walk, a row a step: start, collected, stock, expenses, payouts, end",
    walk.join(" | ") === (QUARTER
      ? "Start ₱0 | Collected +₱19,130 | Owners in +₱5,039 | Stock −₱17,447 | Expenses −₱740 | Payouts −₱4,232 | End ₱1,750"
      : "Start ₱2,240 | Collected +₱16,890 | Stock −₱12,408 | Expenses −₱740 | Payouts −₱4,232 | End ₱1,750") && addsUp(walk),
    walk.join(" | "));
  check("the walk's explanation: owners in includes stock they paid for",
    cash.includes("Owners in: money the owners put in, including stock they paid the supplier for. Stock: payments to suppliers, from the fund or by the owners."));
  // Cash from running the shop: Collected − Stock − Expenses of the walk itself, Watch (below the ₱4,232 of payouts).
  const madeRow = flat(await section("Cash and payouts").locator(".sc-made").innerText());
  const fromWalk = ["Collected", "Stock", "Expenses"].reduce((a, l) => a + pesoValue(walk.find((x) => x.startsWith(`${l} `)).split(" ").pop()), 0);
  check(QUARTER ? "Cash from running the shop ₱943 Watch (₱19,130 − ₱17,447 − ₱740)" : "Cash from running the shop ₱3,742 Watch (₱16,890 − ₱12,408 − ₱740)",
    madeRow === `Cash from running the shop money collected, less stock (whoever paid for it), expenses and tax. Owner money and payouts are left out. On track when it covers the payouts (₱4,232). ${QUARTER ? "₱943" : "₱3,742"} Watch`
      && fromWalk === (QUARTER ? 943 : 3742),
    `${madeRow} | walk ${fromWalk}`);
  const madeWhy = flat(await section("Cash and payouts").locator(".sc-made__why").innerText());
  check(QUARTER ? "…why profit and cash differ: ₱12,181 = ₱9,950 owed + ₱2,231 stock, and the owners' ₱5,039 of stock"
    : "…why profit and cash differ: ₱5,733 = ₱4,510 owed by buyers + ₱1,223 more stock",
    madeWhy === (QUARTER
      ? "₱12,181 of this quarter's profit isn't cash yet: ₱9,950 more owed by buyers, ₱2,231 more stock on the shelf and on the way. Cash from running the shop takes off the ₱5,039 of stock the owners paid the supplier for, as if the shop paid it; in the chart above, it shows under both Owners in and Stock."
      : "₱5,733 of November's profit isn't cash yet: ₱4,510 more owed by buyers, ₱1,223 more stock on the shelf and on the way."),
    madeWhy);
  check("…the row and its sentence sit between the walk and Can pay out now",
    await section("Cash and payouts").evaluate((s) => {
      const [bridge, made, now] = [".step-bridge", ".sc-made", ".sc-now"].map((q) => s.querySelector(q));
      return !!(bridge && made && now && bridge.compareDocumentPosition(made) & Node.DOCUMENT_POSITION_FOLLOWING
        && made.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING);
    }));
  check("Can pay out ₱0 now and why (Batch 4 at the ₱8,000 set aside), ₱8,000 set aside for the next batch, owner capital ₱5,039",
    cash.includes("Can pay out now cash less tax, suppliers and Batch 4 (₱8,000): nothing is left yet ₱0") && cash.includes("Set aside for the next batch kept back for the next order ₱8,000")
      && /Owner capital .*₱5,039/.test(cash), cash.slice(cash.indexOf("Can pay out now"), cash.indexOf("Can pay out now") + 260));
  // Nothing is owed to the owner in the golden shop (owed_owner_cents 0), so no "Owed to the owner now" line, and no
  // "Paid back" step in the cash walk (repaid_cents 0).
  check("…no Owed to the owner line while nothing is owed, and no Paid back step", !/Owed to the owner now/.test(cash)
    && !(await bridges(section("Cash and payouts"))).flat().some((x) => /^Paid back /.test(x)), cash.slice(0, 300));
  const riskLine = flat(await section("Cash and payouts").locator(".sc-goline").innerText());
  check("one line to Risks: the top risk", /^Act now Top risk: the shelf may empty before Batch 4 arrives, about ₱1,312 expected Risks/.test(riskLine), riskLine);
  check("…linked to the register", (await section("Cash and payouts").locator(".sc-goline a").getAttribute("href")) === "/sales/risk#register");

  // 6. Products.
  const prod = section("Products");
  const ptext = await sectionText("Products");
  check("the lead names the fastest and slowest line", ptext.includes("BLXCK Signature 88000 sold ₱311 a day for each flavour on the shelf, against ₱101 for Black TEO"), ptext.slice(0, 200));
  const lineLabels = await prod.locator("ol.rank").first().locator(".rank__label").allInnerTexts();
  check("lines ranked by net a flavour-day (3 with enough days)", lineLabels.join(" / ") === "BLXCK Signature 88000 / TRANSPARENT V2 PODS / Black TEO", lineLabels.join(" / "));
  const flav = prod.locator("ol.rank").nth(1);
  const firstFlav = flat(await flav.locator("li").first().innerText());
  if (QUARTER) {
    check("flavours ranked by pieces a shelf-day: Gummy Bear first, 0.92 a day", /^XBLACK MAX Gummy Bear Gummy Taste 0\.92 a day/.test(firstFlav), firstFlav);
    check("18 flavours ranked", (await flav.locator("li").count()) === 18);
  } else {
    check("flavours ranked by pieces a shelf-day: Red Pulp first, 0.85 a day (3 pieces in 3.5 days)",
      firstFlav === "Black TEO Red Pulp 0.85 a day Black TEO · 3 pieces sold in 3.5 days", firstFlav);
    check("12 flavours ranked in November", (await flav.locator("li").count()) === 12);
  }
  check("a flavour under 3 days isn't ranked", !(await flav.innerText()).includes("Bubblegum"));
  check("too few days on the shelf to rank", /too few days on the shelf to rank: 1 line and 13 flavours/i.test(ptext), ptext.slice(-160));
  await prod.locator(".sc-toofew summary").click();
  const few = flat(await prod.locator(".sc-toofew").innerText());
  check("…lists the short flavour with its rate", few.includes("BLXCK Signature Bubblegum 5.04 a day over 0.6 days · 3 pieces sold"), few.slice(0, 300));

  // No number twice: nothing from Empty shelves' causes and stretches or Risks' odds, concentration or range.
  const all = await text();
  // (₱2,279 is both Empty shelves' payout figure and Risks' short at order, which the bottom line names. Risks'
  // "Owed in days of sales" 13.9 days shows here on purpose since 7 Dec: the Weekly review has it at the end of each
  // period, with Risks' label and rule, and for This period the two agree.)
  const elsewhere = ["Ordered late", "No order day", "Supplier slower", "₱970", "₱2,430", "₱1,461", "₱135", "₱14,609", "₱14,298", "₱3,344",
    "17.8%", "44.8%", "49.9%", "₱6,810", "14 buyers", "₱4,055", "₱3,157", "₱7,203"];
  const found = elsewhere.filter((x) => all.includes(x));
  check("no number from Empty shelves' causes or Risks' odds", found.length === 0, found.join(", "));
  check("no buyer names", !/Zed|Buyer \d|customer_name/.test(all));
  await page.getByText("How it's worked out").click();
  check("How it's worked out opens", (await text()).includes("Weeks run Monday to Sunday"));
  check("How it's worked out: Can pay out is the figure Home and Money have, by the same rule", (await text()).includes("Can pay out: the same figure as on Home and Money. Cash less tax, what is owed to suppliers and the next batch (its Suggested cost, or what is set aside when that is more), never above the profit kept, and ₱0 until the owner is paid back."));
  check("How it's worked out: Late once 4 in 5 had been paid, Very late once 19 in 20 (as Help and Risks say)",
    (await text()).includes("Late once 4 in 5 had been paid, Very late once 19 in 20 had been paid and at least a week after Late (7 and 30 days until 10 are paid)."));
  await page.screenshot({ path: `${__dirname}/shots/scorecard-${ROLE}${QUARTER ? "-quarter" : ""}.png`, fullPage: true });

  // The links go where they say.
  await opp.click();
  await page.waitForURL(QUARTER ? /\/sales\/opportunity\?period=quarter&back=0/ : /\/sales\/opportunity\?period=month&back=0/, { timeout: 120000 });
  check("Empty shelves opens from the shelf line", true);
  await page.goBack();
  await page.locator(".sc-bottom").waitFor({ timeout: 120000 });

  // Period chips: the URL says what is on screen, and all three period reports are asked for that period.
  mark = (await getLog()).length;
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await page.waitForURL(/period=week&back=0/, { timeout: 120000 });
  await page.getByRole("link", { name: "Last week", exact: true }).waitFor();
  calls = await reportCalls(mark);
  check(
    "Week asks for this week (all three period reports)",
    asked("period_report", "week", 0) && asked("shelf_report", "week", 0) && asked("opportunity_report", "week", 0),
    JSON.stringify(calls.map((c) => [c.rpc, c.body])),
  );
  if (!QUARTER) {
    // This week (period_report.week.json, Mon 30 Nov against 23-29 Nov): ₱513.59 + ₱436.07 + ₱11.74 − ₱40.29 + ₱14.29 =
    // ₱935.40. Each step rounded on its own would show ₱514 + ₱436 + ₱12 − ₱40 + ₱14 = ₱936 against the ₱935 end; the
    // bridge rounds them so they add up (the peso goes to the step with the most centavos cut off).
    const wk = (await bridges(section("Profit")))[0] ?? [];
    const wkProfit = await sectionText("Profit");
    check("this week's profit bridge adds up to the ₱935 shown: ₱514 + ₱436 + ₱12 − ₱41 + ₱14",
      wk.join(" | ") === "Before, scaled ₱514 | Pieces +₱436 | Price +₱12 | Cost −₱41 | Expenses +₱14 | This week ₱935" && addsUp(wk), wk.join(" | "));
    check("…the Net profit tile shows the same ₱935, and the lead's ₱421 is the end less the start",
      /^NET PROFIT ₱935\b/.test(flat(await section("Profit").locator(".kpi").first().innerText()))
        && wkProfit.includes("Net profit was ₱935: up ₱421 on last week's pace, mostly from selling more pieces a day (+₱436)."), wkProfit.slice(0, 200));
    const wkCash = (await bridges(section("Cash and payouts")))[0] ?? [];
    check("…and its cash walk adds up", addsUp(wkCash), wkCash.join(" | "));
    // A week has no status on Cash from running the shop (a pick-up week is usually below ₱0): the row has no chip, not
    // an empty one, and no payouts rule in its hint.
    const wkMade = section("Cash and payouts").locator(".sc-made");
    check("…Cash from running the shop ₱0 with no status chip",
      flat(await wkMade.innerText()) === "Cash from running the shop money collected, less stock (whoever paid for it), expenses and tax. Owner money and payouts are left out. ₱0"
        && (await wkMade.locator(".chip").count()) === 0, flat(await wkMade.innerText()));
    check("…why: ₱935 of profit isn't cash yet, ₱2,070 more owed, partly offset by ₱1,135 of stock sold down",
      flat(await section("Cash and payouts").locator(".sc-made__why").innerText())
        === "₱935 of this week's profit isn't cash yet: ₱2,070 more owed by buyers; partly offset by ₱1,135 of stock sold down.");
    check("…owed in days 13.9 days Watch, and 12.0 days at the end of last week",
      /13\.9 days Watch$/.test(flat(await section("Collections").locator(".sc-owed").innerText()))
        && flat(await section("Collections").locator(".sc-owed__prev").innerText()) === "12.0 days at the end of last week");
  }
  mark = (await getLog()).length;
  await page.getByRole("link", { name: "Last week", exact: true }).click();
  await page.waitForURL(/period=week&back=1/, { timeout: 120000 });
  calls = await reportCalls(mark);
  check("Last week asks for last week", asked("period_report", "week", 1) && asked("shelf_report", "week", 1) && asked("opportunity_report", "week", 1));
  mark = (await getLog()).length;
  await page.getByRole("link", { name: "Quarter", exact: true }).click();
  await page.waitForURL(/period=quarter&back=1/, { timeout: 120000 });
  await page.getByRole("link", { name: "Last quarter", exact: true }).waitFor();
  calls = await reportCalls(mark);
  check("Quarter keeps Last", asked("period_report", "quarter", 1));
  check("the picked chips are marked", (await page.locator('a.filter-chip[aria-current="true"]').allInnerTexts()).map((x) => x.trim()).join(" / ") === "Quarter / Last quarter");
  check(
    "the Empty shelves link keeps the period",
    (await section("Shelf").locator(".sc-goline a").getAttribute("href")) === "/sales/opportunity?period=quarter&back=1",
  );

  // A 360px phone, light and dark: no sideways scroll, with every fold open.
  for (const scheme of ["light", "dark"]) {
    const c2 = await browser.newContext({ viewport: { width: 360, height: 780 }, colorScheme: scheme });
    await c2.addCookies([cookie]);
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(`${B}/sales/scorecard${QUARTER ? "?period=quarter&back=0" : ""}`, { timeout: 120000 });
    await p2.locator(".sc-bottom").waitFor({ timeout: 120000 });
    await p2.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    check(`360px ${scheme}: no sideways scroll`, !(await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    // The Shelf chart's daily table (open with every fold) fits the card: all four columns show without scrolling.
    const tbl = await p2.locator("section.sc-section").filter({ has: p2.getByRole("heading", { name: "Shelf", exact: true }) })
      .locator(".chart__table table").first().evaluate((t) => {
      let el = t, scrolls = false;
      for (; el && el.tagName !== "SECTION"; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1) scrolls = true;
      // Each cell of the first row holds one line of text (its height less its padding is under 1.5 lines).
      const lines = [...t.querySelectorAll("tbody tr:first-child > *")].map((c) => {
        const cs = getComputedStyle(c);
        return (c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight);
      });
      return { w: Math.round(t.getBoundingClientRect().width), scrolls, oneLine: lines.length === 4 && lines.every((l) => l < 1.5), lines };
    });
    check(`360px ${scheme}: the Shelf table's four columns fit, no inner scroll, each day on one line`, !tbl.scrolls && tbl.oneLine, JSON.stringify(tbl));
    // The two pace tiles' "(90 days)" stays on one line (it broke as "USUAL PACE (90 / DAYS)" on a 360px phone).
    const ninety = await p2.locator(".sc-tiles .kpi__label").evaluateAll((els) => els
      .filter((el) => /pace/i.test(el.textContent))
      .map((el) => {
        const node = el.firstChild;
        const at = node.textContent.indexOf("(90");
        if (at < 0) return { label: el.textContent, lines: 0 };
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + "(90 days)".length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        return { label: el.textContent, lines: tops.size };
      }));
    check(`360px ${scheme}: the pace tiles' "(90 days)" stays on one line`,
      ninety.length === 2 && ninety.every((x) => x.lines === 1), JSON.stringify(ninety));
    // The bridges on the phone: every step's label and amount on screen, side by side, inside the card, and nothing in
    // the card (or around it) scrolls sideways. Month: the profit bridge and the cash walk; Quarter: the cash walk only.
    const fit = await p2.locator(".step-bridge").evaluateAll((figs) => figs.map((fig) => {
      const box = fig.getBoundingClientRect();
      const rows = [...fig.querySelectorAll(".step-bridge__row")].map((li) => {
        const l = li.querySelector(".step-bridge__label").getBoundingClientRect();
        const v = li.querySelector(".step-bridge__value").getBoundingClientRect();
        const bar = li.querySelector(".step-bridge__bar").getBoundingClientRect();
        return l.width > 0 && v.width > 0 && l.left >= box.left - 0.5 && v.right <= box.right + 0.5 && l.right <= v.left
          && v.right <= innerWidth && bar.left >= box.left - 0.5 && bar.right <= box.right + 0.5;
      });
      // Nothing sticks out of the bridge, and no box in it or around it scrolls sideways (the old chart's did).
      const scroller = (el) => /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1;
      let scrolls = fig.scrollWidth > fig.clientWidth + 1 || [...fig.querySelectorAll("*")].some(scroller);
      for (let el = fig; el && el.tagName !== "MAIN"; el = el.parentElement) if (scroller(el)) scrolls = true;
      return { rows: rows.length, shown: rows.filter(Boolean).length, scrolls };
    }));
    // (The Quarter's cash walk has 7 steps: Owners in shows for Batch 1, which the owners paid for.)
    check(`360px ${scheme}: ${QUARTER ? "the cash walk" : "both bridges"}: every step's label and amount show, no inner scroll`,
      fit.length === (QUARTER ? 1 : 2) && fit.every((f) => f.rows === (QUARTER ? 7 : 6) && f.shown === f.rows && !f.scrolls), JSON.stringify(fit));
    // The two KPI rows fit beside their figures and chips: nothing sticks out of the card.
    const rowsFit = await p2.locator(".sc-owed, .sc-made").evaluateAll((dls) => dls.map((dl) => {
      const card = dl.closest("section").getBoundingClientRect();
      return [...dl.querySelectorAll("dt, dd, .chip")].every((e) => {
        const b = e.getBoundingClientRect();
        return b.left >= card.left - 0.5 && b.right <= card.right + 0.5;
      });
    }));
    check(`360px ${scheme}: the Owed in days and Cash from running the shop rows fit the card`, rowsFit.length === 2 && rowsFit.every(Boolean), JSON.stringify(rowsFit));
    await p2.screenshot({ path: `${__dirname}/shots/scorecard-${ROLE}${QUARTER ? "-quarter" : ""}-360-${scheme}.png`, fullPage: true });
    await c2.close();
  }
  return done();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
