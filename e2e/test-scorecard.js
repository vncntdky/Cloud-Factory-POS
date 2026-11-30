// End-to-end: Sales → Finance → Scorecard against mock-restock.js (its report fixtures block answers period_report,
// shelf_report and opportunity_report from e2e/fixtures/*.json, the Quarter of 30 Nov 18:45, and risk_report from
// risk_report.json, the same moment). Owner: package P7.
// Owner and manager: the chip on Finance, the four reports asked for together (same period), the period chips (URL and
// the database calls), the six sections in order, the bottom line (at most 3 sentences, status in words), the figures
// of the fixtures, one link each to Opportunity cost and Risk, "too few days on the shelf to rank" for a short flavour,
// no number from Opportunity cost's causes or Risk's odds, a 360px phone and dark mode with no sideways scroll.
// Staff: no chip, the page says who it is for, and no report is asked for. ROLE=owner|manager|cashier (as the mock's).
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
const REPORTS = ["period_report", "shelf_report", "opportunity_report", "risk_report"];

const getLog = async () => (await (await fetch(`${MOCK}/__log`)).json()).log;
/** The report calls made since `mark` (the log is shared, so only new entries count). */
const reportCalls = async (mark) => (await getLog()).slice(mark).filter((l) => REPORTS.includes(l.rpc));

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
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
    await page.goto(`${B}/sales/pnl`, { timeout: 120000 });
    check("no Scorecard chip", (await page.getByRole("link", { name: "Scorecard", exact: true }).count()) === 0);
    await page.goto(`${B}/sales/scorecard`, { timeout: 120000 });
    check("the page says it is for owners and managers", (await page.getByText("The scorecard is for owners and managers.").count()) === 1);
    const calls = await reportCalls(mark);
    check("no report was asked for", calls.length === 0, JSON.stringify(calls.map((c) => c.rpc)));
    return done();
  }

  // The way in: Finance → the Scorecard chip.
  await page.goto(`${B}/sales/pnl`, { timeout: 120000 });
  const chip = page.locator("nav.fin-views").getByRole("link", { name: "Scorecard", exact: true });
  check("Finance shows the Scorecard chip", (await chip.count()) === 1);
  let mark = (await getLog()).length;
  await chip.click();
  await page.waitForURL(/\/sales\/scorecard/, { timeout: 120000 });
  await page.locator(".sc-bottom").waitFor({ timeout: 120000 });
  check("the chip is the current one", (await page.locator("nav.fin-views a[aria-current]").innerText()).trim() === "Scorecard");
  let calls = await reportCalls(mark);
  const asked = (fn, period, back) => calls.some((c) => c.rpc === fn && c.body.p_period === period && c.body.p_back === back);
  check(
    "it asks for This month from period_report, shelf_report and opportunity_report",
    asked("period_report", "month", 0) && asked("shelf_report", "month", 0) && asked("opportunity_report", "month", 0),
    JSON.stringify(calls.map((c) => [c.rpc, c.body])),
  );
  check("…and for risk_report (now)", calls.some((c) => c.rpc === "risk_report"));

  const t = await text();
  check(
    "the caption says the period, its days and the moment",
    t.includes("1 Oct to 30 Nov (so far; the quarter ends Thu 31 Dec) · 35 days of trading · as of Mon 30 Nov 18:45"),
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
    "first: short for Batch 4 if paid at order (Watch)",
    /^Watch Batch 4 will cost about ₱5,639 and the fund holds ₱1,750: ₱3,889 short if the supplier wants paying at order\./.test(b[0] || ""),
    b[0],
  );
  check("second: order Batch 4 today (Act now)", /^Act now Order Batch 4 today: its order-by day was Sat 28 Nov\. Restock/.test(b[1] || ""), b[1]);
  check(
    "third: the shelf empty, the headline figure only (Act now)",
    /^Act now The shelf had nothing to sell for 5\.4 days: about ₱2,565 of profit lost\. Opportunity cost/.test(b[2] || ""),
    b[2],
  );
  check("late payers wait their turn (only three)", !b.some((x) => x.includes("owed is late")));

  // 2. Profit.
  const tile = async (label) => flat(await section("Profit").locator(".kpi", { hasText: new RegExp(label, "i") }).first().innerText());
  check("net profit ₱13,124, ₱375 a day", /₱13,124/.test(await tile("Net profit")) && /₱375 a day/.test(await tile("Net profit")), await tile("Net profit"));
  check("gross margin 47.7%", /47\.7%/.test(await tile("Gross margin")));
  check("net sales ₱29,080, ₱831 a day", /₱29,080/.test(await tile("Net sales")) && /₱831 a day/.test(await tile("Net sales")));
  check("pieces 87, 2.5 a day", /\b87\b/.test(await tile("Pieces sold")) && /2\.5 a day/.test(await tile("Pieces sold")));
  const profit = await sectionText("Profit");
  check("the lead says nothing earlier to compare with", profit.includes("Net profit was ₱13,124 over 35 days of trading") && profit.includes("nothing earlier to compare it with yet"), profit.slice(0, 200));
  check("price and landed cost a piece", profit.includes("87 pieces × ₱334 a piece") && profit.includes("87 pieces × ₱175 landed cost a piece"));
  check("costs in brackets", profit.includes("(₱15,216)") && profit.includes("(₱740)"));
  check("no profit bridge without a period before", (await section("Profit").locator(".fin-wf").count()) === 0);

  // 3. Shelf.
  const shelf = await sectionText("Shelf");
  check("in stock 46%, 5.0 of 11 flavours", /46%/.test(shelf) && shelf.includes("5.0 of 11 flavours on an average day"), shelf.slice(0, 300));
  check("empty / thin / full 5.4 / 7.1 / 12.3", /Days with nothing to sell 5\.4 thin 7\.1 · full 12\.3 days/i.test(shelf));
  check("pace 3.0, full-shelf pace 5.2", /Usual pace 3\.0/i.test(shelf) && /Full-shelf pace 5\.2/i.test(shelf));
  check("sales follow the shelf", shelf.includes("Sales follow the shelf: 5.2 pieces a day with a full shelf, 1.0 with a thin one."));
  await section("Shelf").getByText("Show as table").click();
  const day1 = flat(await section("Shelf").locator(".chart__table tbody tr").first().innerText());
  check("the chart's table lists each day with pieces sold", /^Tue 27 Oct 10\.0 8 ₱2,560$/.test(day1), day1);
  const opp = section("Shelf").locator(".sc-goline").getByRole("link", { name: /Opportunity cost/ });
  check("one line to Opportunity cost: about ₱2,565", /Act now Profit lost to empty shelves: about ₱2,565 Opportunity cost/.test(flat(await section("Shelf").locator(".sc-goline").innerText())));
  check("…linked for the same period", (await opp.getAttribute("href")) === "/sales/opportunity?period=month&back=0", await opp.getAttribute("href"));

  // 4. Collections (now).
  const col = await sectionText("Collections");
  check("owed ₱9,950, ₱340 late, status in words", col.startsWith("Collections Act now ₱9,950 is still owed; ₱340 of it is later than buyers usually pay."), col.slice(0, 120));
  check("Usual / Late / Very late", col.includes("Usual ₱9,610") && col.includes("Late ₱0") && col.includes("Very late ₱340"));
  check("the rule from 34 sales paid in full", col.includes("From 34 sales paid in full: half within 9 days. Late after 11 days, Very late after 18."));
  check("the period's credit share", col.includes("80% of this quarter's sales were sold on credit"));
  check("owed counts open sales too", col.includes("Still owed counts every sale not paid in full yet"));

  // 5. Cash and payouts.
  const cash = await sectionText("Cash and payouts");
  check(
    "where the cash went",
    cash.includes("Cash went from ₱0 to ₱1,750: ₱19,130 came in; ₱12,408 went to stock, ₱740 to expenses and ₱4,232 to payouts."),
    cash.slice(0, 200),
  );
  check("the cash walk is drawn", (await section("Cash and payouts").locator("svg.fin-wf").count()) === 1);
  check("Safe to distribute ₱0, reserve ₱8,000, owner capital ₱5,039", /Safe to distribute now .*₱0/.test(cash) && /Inventory reserve .*₱8,000/.test(cash) && /Owner capital .*₱5,039/.test(cash));
  const riskLine = flat(await section("Cash and payouts").locator(".sc-goline").innerText());
  check("one line to Risk: the top risk", /^Act now Top risk: the shelf may empty before Batch 4 arrives, about ₱1,305 expected Risk/.test(riskLine), riskLine);
  check("…linked to the register", (await section("Cash and payouts").locator(".sc-goline a").getAttribute("href")) === "/sales/risk#register");

  // 6. Products.
  const prod = section("Products");
  const ptext = await sectionText("Products");
  check("the lead names the fastest and slowest line", ptext.includes("BLXCK Signature 88000 sold ₱311 a day for each flavour on the shelf, against ₱101 for Black TEO"), ptext.slice(0, 200));
  const lineLabels = await prod.locator("ol.rank").first().locator(".rank__label").allInnerTexts();
  check("lines ranked by net a flavour-day (3 with enough days)", lineLabels.join(" / ") === "BLXCK Signature 88000 / TRANSPARENT V2 PODS / Black TEO", lineLabels.join(" / "));
  const flav = prod.locator("ol.rank").nth(1);
  const firstFlav = flat(await flav.locator("li").first().innerText());
  check("flavours ranked by pieces a shelf-day: Gummy Bear first, 0.92 a day", /^XBLACK MAX Gummy Bear Gummy Taste 0\.92 a day/.test(firstFlav), firstFlav);
  check("18 flavours ranked", (await flav.locator("li").count()) === 18);
  check("a flavour under 3 days isn't ranked", !(await flav.innerText()).includes("Bubblegum"));
  check("too few days on the shelf to rank", /too few days on the shelf to rank: 1 line and 13 flavours/i.test(ptext), ptext.slice(-160));
  await prod.locator(".sc-toofew summary").click();
  const few = flat(await prod.locator(".sc-toofew").innerText());
  check("…lists the short flavour with its rate", few.includes("BLXCK Signature Bubblegum 5.04 a day over 0.6 days · 3 pieces sold"), few.slice(0, 300));

  // No number twice: nothing from Opportunity cost's causes and stretches or Risk's odds, concentration or hold.
  const all = await text();
  const elsewhere = ["Ordered late", "No order day", "Supplier slower", "₱970", "₱2,430", "₱1,461", "₱135", "₱14,608", "₱3,343", "₱3,722",
    "23.6%", "90.5%", "92%", "₱2,449", "13.9", "14 buyers", "₱5,574"];
  const found = elsewhere.filter((x) => all.includes(x));
  check("no number from Opportunity cost's causes or Risk's odds", found.length === 0, found.join(", "));
  check("no buyer names", !/Zed|Buyer \d|customer_name/.test(all));
  await page.getByText("How it's worked out").click();
  check("How it's worked out opens", (await text()).includes("Weeks run Monday to Sunday"));
  await page.screenshot({ path: `${__dirname}/shots/scorecard-${ROLE}.png`, fullPage: true });

  // The links go where they say.
  await opp.click();
  await page.waitForURL(/\/sales\/opportunity\?period=month&back=0/, { timeout: 120000 });
  check("Opportunity cost opens from the shelf line", true);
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
    "the Opportunity cost link keeps the period",
    (await section("Shelf").locator(".sc-goline a").getAttribute("href")) === "/sales/opportunity?period=quarter&back=1",
  );

  // A 360px phone, light and dark: no sideways scroll, with every fold open.
  for (const scheme of ["light", "dark"]) {
    const c2 = await browser.newContext({ viewport: { width: 360, height: 780 }, colorScheme: scheme });
    await c2.addCookies([cookie]);
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(`${B}/sales/scorecard?period=quarter&back=0`, { timeout: 120000 });
    await p2.locator(".sc-bottom").waitFor({ timeout: 120000 });
    await p2.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    check(`360px ${scheme}: no sideways scroll`, !(await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await p2.screenshot({ path: `${__dirname}/shots/scorecard-${ROLE}-360-${scheme}.png`, fullPage: true });
    await c2.close();
  }
  return done();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
