// End-to-end: Sales → Reports → Empty shelves (Opportunity cost until 25 Dec) against mock-restock.js (its report fixtures block answers
// opportunity_report for the period asked for: the default Month view from e2e/fixtures/opportunity_report.month.json,
// Week and Quarter from opportunity_report.json; the database's own answers, opportunity_at on the golden shop at
// 30 Nov 18:45, Month This and Quarter This; e2e/fixtures/make.sh rebuilds them). Owner: package P5.
// Owner and manager: the way in from Reports, the period chips (URL and the database call), the answer and the tiles,
// the reasons in order with their status words, each empty stretch (the 26-28 Nov paragraph says "Ordered late" and
// then the supplier in one paragraph), other costs, a 360px phone and dark mode with no sideways scroll.
// OPP=empty (mock and suite): opportunity_report.empty-now.json, the same shop at 27 Nov 18:45 (Month This), the shelf
// empty since Thu 26 Nov 11:16 and Batch 3 due Sat 28 Nov 12:00: "The shelf is empty now" comes first. Staff: no way in,
// the page says who it is for, and the data is never asked for. ROLE=owner|manager|cashier (the same as the mock's).
// BASE / MOCK override the app and mock addresses (default 127.0.0.1:3100 and :54321).
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = process.env.BASE || "http://127.0.0.1:3100";
const MOCK = process.env.MOCK || "http://127.0.0.1:54321";
const ROLE = process.env.ROLE || "owner";
const EMPTY = process.env.OPP === "empty";

const getLog = async () => (await (await fetch(`${MOCK}/__log`)).json()).log;
/** The opportunity_report calls made since `mark` (the log is shared, so only new entries count). */
const oppCalls = async (mark) => (await getLog()).slice(mark).filter((l) => l.rpc === "opportunity_report");

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}${EMPTY ? " OPP=empty" : ""}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const cookie = { name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([cookie]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const text = async () => (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const done = async () => {
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(r.join("\n"));
    await browser.close();
    process.exit(r.some((l) => l.startsWith("FAIL")) ? 1 : 0);
  };

  if (ROLE === "cashier") {
    const mark = (await getLog()).length;
    await page.goto(`${B}/sales/reports`, { timeout: 120000 });
    check("no Reports list, so no Empty shelves in it", (await page.getByText("This page is for owners and managers.").count()) === 1 && (await page.getByRole("link", { name: /Empty shelves/ }).count()) === 0);
    await page.goto(`${B}/sales/opportunity`, { timeout: 120000 });
    check("the page says it is for owners and managers", (await page.getByText("This report is for owners and managers.").count()) === 1);
    check("the data was never asked for", (await oppCalls(mark)).length === 0, JSON.stringify(await oppCalls(mark)));
    return done();
  }

  // The way in: Reports → Empty shelves.
  await page.goto(`${B}/sales/reports`, { timeout: 120000 });
  const row = page.locator("main").getByRole("link", { name: /^Empty shelves/ });
  check("Reports lists Empty shelves, with what it answers", (await row.count()) === 1 && (await row.innerText()).replace(/\s+/g, " ").trim() === "Empty shelves What sold-out days cost, and why");
  let mark = (await getLog()).length;
  await row.click();
  await page.waitForURL(/\/sales\/opportunity/, { timeout: 120000 });
  await page.locator(".opp-answer").waitFor({ timeout: 120000 });
  check("Reports stays lit, with the way back to the list", (await page.locator('nav[aria-label="Sales"] a[aria-current="page"]').innerText()).trim() === "Reports"
    && (await page.getByRole("link", { name: "Back to Reports" }).getAttribute("href")) === "/sales/reports" && (await page.title()) === "Empty shelves");
  let calls = await oppCalls(mark);
  check("it asks for This month by default", calls.some((c) => c.body.p_period === "month" && c.body.p_back === 0), JSON.stringify(calls.map((c) => c.body)));

  if (EMPTY) {
    const t = await text();
    const now = t.indexOf("The shelf is empty now");
    check("says the shelf is empty now", now >= 0);
    // Its status in words too, never by colour alone: Act now, then a space, then the sentence.
    const nowTitle = (await page.locator(".opp-now .notice__title").textContent()).replace(/\s+/g, " ").trim();
    check("…with its status in words: 'Act now The shelf is empty now, …'",
      nowTitle.startsWith("Act now The shelf is empty now") && (await page.locator(".opp-now .notice__title .chip.chip--danger").count()) === 1, nowTitle.slice(0, 40));
    // Tile labels are upper case on screen (innerText follows the CSS), so compare in lower case.
    const tl = t.toLowerCase();
    check("…before the answer and the tiles", now >= 0 && now < tl.indexOf("empty shelves cost") && now < tl.indexOf("profit lost to empty shelves"));
    check("…since when, so far, the batch due, and what the stretch costs if it comes then",
      t.slice(now).startsWith("The shelf is empty now, since Thu 26 Nov 11:16 (about ₱464 so far). Batch 3 is due Sat 28 Nov. If it comes on Sat 28 Nov 12:00, this empty stretch costs about ₱719 in all."),
      t.slice(now, now + 200));
    check("…with a way to the next batch", (await page.locator(".opp-now").getByRole("link", { name: "Open Next batch" }).getAttribute("href")) === "/restock");
    const first = (await page.locator(".opp-stretch").first().innerText()).replace(/\s+/g, " ");
    check("the open stretch runs to now", /^Thu 26 Nov 11:16 to now Batch 3 · 1\.3 days so far · about ₱464 /.test(first), first);
    check("…ordered late so far, and what it costs by the time the batch comes",
      first.endsWith("Ordered late, 1.3 days (it had to be ordered by Thu 19 Nov 11:16): ₱464. Batch 3 is expected Sat 28 Nov 12:00; by then this stretch costs about ₱719."), first);
    check("the answer and the first tile count the open stretch too: about ₱1,547 this month (4.4 days at about ₱354)",
      t.includes("Act now Empty shelves cost about ₱1,547 of profit this month (4.4 days). Ordering on time would have saved ₱464.")
        && /about ₱1,547 4\.4 days at about ₱354 an empty day/.test(t), t.slice(t.indexOf("Empty shelves cost"), t.indexOf("Empty shelves cost") + 200));
    check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await page.screenshot({ path: `${__dirname}/shots/opportunity-${ROLE}-empty-now.png`, fullPage: true });
    return done();
  }

  const t = await text();
  check("no empty-now notice", !t.includes("The shelf is empty now"));
  check("the caption says the period and days open (This month)", t.includes("1 to 30 Nov · 30 days open"));
  check(
    "the answer line, with its status in words",
    /Act now Empty shelves cost about ₱2,565 of profit this month \(5\.4 days\)\. Ordering on time would have saved ₱970\./.test(t),
  );

  // Tiles.
  const tile = async (label) => (await page.locator(".kpi", { hasText: label }).first().innerText()).replace(/\s+/g, " ");
  const lost = await tile("Profit lost to empty shelves");
  // "at about", not "×": both figures are rounded, so 5.4 × ₱478 wouldn't give ₱2,565.
  check("Profit lost: about ₱2,565, 5.4 days at about ₱478 an empty day, Act now", /about ₱2,565/.test(lost) && /5\.4 days at about ₱478 an empty day/.test(lost) && !/×/.test(lost) && /Act now/.test(lost), lost);
  const saved = await tile("Ordering on time would have saved");
  check("Saved: ₱970, up to ₱2,430 if the time with no order day was also ordered late", /₱970/.test(saved) && /up to ₱2,430 if the time with no order day was also ordered late/.test(saved), saved);
  const days = await tile("Empty days");
  check("Empty days 5.4, 1.3 a week (over November's 30 days)", /5\.4/.test(days) && /1\.3 a week/.test(days), days);
  const sell = await tile("Ordering only at sell-out costs");
  check("Sell-out yardstick ₱3,344 a batch, 7-day delivery", /₱3,344/.test(sell) && /a batch, 7-day delivery$/.test(sell), sell);

  // Why the shelf was empty: the bar to scale, then one line per reason in order with its status words.
  check("the intro says what the bar shows, in plain words", t.includes("Each empty minute gets the first reason that fits. The bar shows the empty days; tap a part to read it."));
  check("the bar has Ordered late, Supplier and No order day parts", (await page.locator(".rpt-part--opp-late, .rpt-part--opp-supplier, .rpt-part--opp-unknown").count()) >= 5);
  check("Waiting for money (0 days) draws no part", (await page.locator(".rpt-bar .rpt-part--opp-money").count()) === 0);
  const lines = page.locator(".opp-lines").first().locator(".opp-line");
  const names = await lines.locator(".opp-line__name").allInnerTexts();
  check("reasons in order", names.join(" / ") === "Ordered late / Supplier slower than usual / Waiting for money / No order day", names.join(" / "));
  const chips = await lines.locator(".chip").allInnerTexts();
  check("each reason's status in words", chips.join(" / ") === "Act now / On track / On track / Watch", chips.join(" / "));
  const amounts = await lines.locator(".opp-line__amount").allInnerTexts();
  check("each reason's pesos", amounts.join(" / ") === "₱970 / ₱135 / ₱0 / ₱1,461", amounts.join(" / "));
  const actions = await lines.locator(".opp-line__action").allInnerTexts();
  check(
    "what to do, for Act now and Watch only",
    actions.length === 2 && actions[0].includes("Order by the day on Stock → Next batch.") && actions[1].includes("Record every order with its day"),
    actions.join(" / "),
  );
  await page.getByText("Show as table").first().click();
  const rows = await page.locator(".chart__table table tbody tr").allInnerTexts();
  check("the table lists every reason and the total", rows.length === 5 && /All empty time\s+5\.4\s+₱2,565/.test(rows[4]), rows.join(" | "));

  // Each empty stretch, newest first.
  const stretches = page.locator(".opp-stretch");
  check("two stretches", (await stretches.count()) === 2);
  const s1 = (await stretches.nth(0).innerText()).replace(/\s+/g, " ");
  check("newest first: Thu 26 Nov 11:16 to Sat 28 Nov 18:45 · Batch 3 · 2.3 days · about ₱1,104", /^Thu 26 Nov 11:16 to Sat 28 Nov 18:45 Batch 3 · 2\.3 days · about ₱1,104/.test(s1), s1);
  const story = stretches.nth(0).locator("p.opp-stretch__story");
  const st = await story.innerText();
  check("one paragraph: Ordered late, then the supplier", (await story.count()) === 1 && st.indexOf("Ordered late") === 0 && st.indexOf("supplier") > st.indexOf("Ordered late"), st);
  check(
    "…with the days, pesos and the order-by moment",
    st.startsWith("Ordered late, 2.0 days (it had to be ordered by Thu 19 Nov 11:16): ₱970. Then the supplier was slower than usual, 0.3 days: ₱135."),
    st,
  );
  check("…and why the supplier part shows", st.endsWith("That part only shows because the order counts from noon on Sat 21 Nov (its time isn't recorded)."), st);
  const s2 = (await stretches.nth(1).innerText()).replace(/\s+/g, " ");
  check(
    "Batch 2's stretch: No order day",
    /Fri 6 Nov 18:31 to Mon 9 Nov 19:55 Batch 2 · 3\.1 days · about ₱1,461/.test(s2) &&
      s2.includes("No order day recorded, so ordering late and delivery time can't be told apart (usual delivery 7 days, a guess)."),
    s2,
  );

  // Other costs (This period only) and the "up to" hint.
  const other = (await page.locator("section", { has: page.getByRole("heading", { name: "Other costs" }) }).innerText()).replace(/\s+/g, " ");
  check("the payout made too early, Act now: the plan's next batch (₱4,029) less the fund (₱1,750), of the ₱4,232 paid out, and what to do",
    /A payout made before the next order was covered Act now ₱2,279 of the ₱4,232 paid out on Wed 25 Nov\. The next batch costs about ₱4,029; the fund holds ₱1,750\. Set money aside for the next order before any payout\. ₱2,279/.test(other), other);
  check("money tied up in what buyers owe and in stock", /about ₱123 a month/.test(other) && /about ₱67 a month/.test(other), other);
  const upto = await page.locator(".opp-upto").innerText();
  check("the up-to hint, no colour", upto === "Up to ₱14,298 if thin shelves lose sales too." && (await page.locator(".opp-upto .chip").count()) === 0, upto);
  await page.getByText("How it's worked out").click();
  check("How it's worked out opens", /Profit a piece: ₱159\.35/.test(await text()));
  check("no buyer names", !/Zed|Buyer \d|customer_name/.test(await text()));
  await page.screenshot({ path: `${__dirname}/shots/opportunity-${ROLE}.png`, fullPage: true });

  // Period chips: the URL says what is on screen, and the database is asked for that period.
  mark = (await getLog()).length;
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await page.waitForURL(/period=week&back=0/, { timeout: 120000 });
  await page.getByRole("link", { name: "Last week", exact: true }).waitFor();
  calls = await oppCalls(mark);
  check("Week asks for this week", calls.some((c) => c.body.p_period === "week" && c.body.p_back === 0), JSON.stringify(calls.map((c) => c.body)));
  mark = (await getLog()).length;
  await page.getByRole("link", { name: "Last week", exact: true }).click();
  await page.waitForURL(/period=week&back=1/, { timeout: 120000 });
  calls = await oppCalls(mark);
  check("Last week asks for last week", calls.some((c) => c.body.p_period === "week" && c.body.p_back === 1), JSON.stringify(calls.map((c) => c.body)));
  mark = (await getLog()).length;
  await page.getByRole("link", { name: "Quarter", exact: true }).click();
  await page.waitForURL(/period=quarter&back=1/, { timeout: 120000 });
  await page.getByRole("link", { name: "Last quarter", exact: true }).waitFor();
  calls = await oppCalls(mark);
  check("Quarter keeps Last", calls.some((c) => c.body.p_period === "quarter" && c.body.p_back === 1), JSON.stringify(calls.map((c) => c.body)));
  check("the picked chips are marked", (await page.locator('a.filter-chip[aria-current="true"]').allInnerTexts()).map((x) => x.trim()).join(" / ") === "Quarter / Last quarter");

  // A 360px phone, light and dark: no sideways scroll.
  for (const scheme of ["light", "dark"]) {
    const c2 = await browser.newContext({ viewport: { width: 360, height: 780 }, colorScheme: scheme });
    await c2.addCookies([cookie]);
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(`${B}/sales/opportunity?period=quarter&back=0`, { timeout: 120000 });
    await p2.locator(".opp-answer").waitFor({ timeout: 120000 });
    await p2.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    check(`360px ${scheme}: no sideways scroll`, !(await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await p2.screenshot({ path: `${__dirname}/shots/opportunity-${ROLE}-360-${scheme}.png`, fullPage: true });
    await c2.close();
  }
  return done();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
