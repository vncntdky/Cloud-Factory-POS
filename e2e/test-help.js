const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const ROLE = process.env.ROLE || "owner";
const DIR = __dirname;
// Wait for a lazy image to finish (or fail) before checking it: on a slow server it is still loading.
const loadedImg = (img) =>
  img.evaluate((i) => (i.complete ? null : new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); setTimeout(r, 10000); })))
    .then(() => img.evaluate((i) => i.complete && i.naturalWidth > 0));
// The pages' old names (before Home and the five buttons, 25 Dec): none may be left in Help. "Safe to distribute" stays as
// one word that says it is now Can pay out.
const OLD_NAMES = [/\bFinance\b/, /\bDashboard\b/, /Scorecard/i, /Opportunity cost/i, /Collectibles/i, /Restock\s*→/, /Restock's/, /\bRisk →/,
  /Inventory\s*→/, /Money → Expenses/, /batch(?:'s|’s)? report/i, /inventory reserve/i, /\bdistribut/i, /Suggested payout/i, /Hold for the next batch/i, /All money\b/];
const oldNames = (text) => {
  const t = text.replace(/\s+/g, " ").replace(/Safe to distribute/g, "");
  return OLD_NAMES.filter((re) => re.test(t)).map((re) => { const i = t.search(re); return `…${t.slice(Math.max(0, i - 30), i + 40)}…`; });
};
/** All the words of the tab that is open, folded ones too, with the pictures' descriptions. */
const tabText = (page) =>
  page.evaluate(() => document.querySelector("main").textContent + " " + [...document.querySelectorAll("main img")].map((i) => i.alt).join(" "));
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  for (const [label, vp, scheme] of [["phone", { width: 390, height: 844 }, "light"], ["desk", { width: 1280, height: 900 }, "dark"]]) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: scheme });
    await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    if (label === "phone") {
      await page.goto(`${B}/settings`);
      await page.getByRole("link", { name: "Help & SOPs" }).click();
      await page.waitForURL(/\/help$/, { waitUntil: "commit" });
    } else {
      await page.goto(`${B}/sales`);
      await page.locator(".sidenav").getByRole("link", { name: "Help & SOPs" }).click();
      await page.waitForURL(/\/help$/, { waitUntil: "commit" });
    }
    await page.locator("#pics-t").waitFor();
    const pics = await page.locator("#pics-t ~ details").count();
    check(`${label}: handbook pictures (${pics})`, ROLE === "cashier" ? pics === 4 : pics === 18);
    // Every picture's file is there, and each is listed once.
    const files = await page.locator("#pics-t ~ details img").evaluateAll((xs) => xs.map((x) => x.getAttribute("src")));
    const missing = [];
    for (const f of files) if (!(await page.request.get(B + f)).ok()) missing.push(f);
    check(`${label}: every picture's file is there`, missing.length === 0 && new Set(files).size === files.length, missing.join(", "));
    // Home comes first for owners and managers, in the pictures and in the screens; staff have neither.
    const first = await page.locator("#pics-t ~ details").first().getAttribute("id");
    const screens = await page.locator("#screens-t").locator("xpath=../..").locator("a.list-row").evaluateAll((xs) =>
      xs.map((x) => `${x.querySelector(".list-row__title").textContent.trim()} ${x.getAttribute("href")}`));
    check(`${label}: Home ${ROLE === "cashier" ? "isn't in the staff handbook" : "is first in the pictures and the screens"}`,
      ROLE === "cashier"
        ? first === "sell" && screens[0] === "Sell /sell" && !screens.some((x) => x.startsWith("Home"))
        : first === "home" && screens[0] === "Home /" && screens[1] === "Sell /sell", `${first} | ${screens.slice(0, 2).join(" | ")}`);
    check(`${label}: the screens list has every page by its name in the menu`,
      screens.join("|") === (ROLE === "cashier"
        ? "Sell /sell|Sales → Today /sales|Stock (On the shelf) /inventory|Owed /collectibles|Settings /settings"
        : "Home /|Sell /sell|Sales → Today /sales|Sales → Money /sales/pnl|Sales → Expenses /restock/expenses|Sales → Reports /sales/reports|"
          + "Reports → Weekly review /sales/scorecard|Reports → Empty shelves /sales/opportunity|Reports → Risks /sales/risk|"
          + "Reports → Compare batches /sales/report|Reports → Profit by batch /sales/pnl?view=batches|"
          + "Reports → Profit & loss /sales/pnl?view=pl|Reports → Cash flow /sales/pnl?view=cash|Reports → Balance /sales/pnl?view=balance|Reports → Trends /sales/dashboard|"
          + "Stock (On the shelf) /inventory|Stock → Next batch /restock|Stock → Batches /restock?view=batches|Owed /collectibles|Settings /settings|"
          + "Activity log /activity"), screens.join(" | "));
    const oldGuide = oldNames(await tabText(page));
    check(`${label}: no old page name in the handbook`, oldGuide.length === 0, oldGuide.join(" "));
    // The Planning tab (owner and manager): how the app plans the next batch and reads risks.
    check(`${label}: Planning tab only for managers`, (await page.locator("nav[aria-label=Help]").getByRole("link", { name: "Planning" }).count()) === (ROLE === "cashier" ? 0 : 1));
    if (ROLE !== "cashier") {
      check(`${label}: next batch, weekly review, empty shelves and risks pictures listed`,
        (await page.locator("details#next-batch, details#scorecard, details#opportunity, details#risk").count()) === 4);
    }
    // The order range's three words (Minimum, Maximum, Suggested) are for owners and managers only.
    const words = (await page.locator("#words-t").locator("xpath=..").textContent()) ?? "";
    const rangeWords = ["Minimum (order range)", "Maximum (order range)", "Suggested (order range)"].filter((w) => words.includes(w)).length;
    check(`${label}: order range words ${ROLE === "cashier" ? "hidden from staff" : "listed"}`, rangeWords === (ROLE === "cashier" ? 0 : 3), String(rangeWords));
    // The owner-money and money-place words are for owners and managers only.
    const moneyWords = ["Owed to the owner", "Can pay back now", "Pay-back", "Paid from / Put into", "Where the money is", "Move to cash", "Count (register, GCash, Maya, Bank)", "To be paid back / Kept in"]
      .filter((w) => words.includes(w)).length;
    check(`${label}: owner-money and money-place words ${ROLE === "cashier" ? "hidden from staff" : "listed"}`, moneyWords === (ROLE === "cashier" ? 0 : 8), String(moneyWords));
    if (ROLE !== "cashier") {
      check(`${label}: the mark applies from the day the money was put in; Can pay out waits for the owner`,
        words.includes("The mark applies from the day the money was put in") && words.includes("and ₱0 while the owner is owed"));
      // Home's own words are there, and the old payout figure says what took its place.
      const homeWords = ["Home", "To do", "Can pay out", "Cash on hand", "Sold today", "Batch so far", "Payout", "Money set aside for the next batch",
        "Weekly review", "Empty shelves", "Risks", "Trends"];
      const terms = await page.locator("#words-t").locator("xpath=..").locator("dt").allInnerTexts();
      const without = homeWords.filter((w) => !terms.includes(w));
      check(`${label}: Home's words are explained, and Safe to distribute says it is now Can pay out`,
        without.length === 0 && words.includes("Now Can pay out, which puts the next batch first.")
          && words.includes("“The app allows up to ₱X until you set money aside for Batch N.”"), without.join(", "));
    }
    // Late and Very late are explained to everyone: staff see the marks on Owed too.
    check(`${label}: Late / Very late explained`, words.includes("Late / Very late") && words.includes("A red dot on Owed in the menu"));
    if (ROLE !== "cashier") {
      // The ordering pictures are there and load.
      await page.locator("details#order-arrived summary").click();
      await page.locator("details#order-arrived img").waitFor();
      check(`${label}: the Arrived picture loads`, await loadedImg(page.locator("details#order-arrived img")));
    }
    await page.locator("details#sell summary").click();
    await page.locator("details#sell img").waitFor();
    const loaded = await loadedImg(page.locator("details#sell img"));
    check(`${label}: screenshot loads`, loaded);
    check(`${label}: no sideways scroll`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await page.locator("details#sell").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-${label}-guide.png` });
    await page.locator("details#sell").getByRole("link", { name: /Full steps: SOP 8/ }).click();
    await page.waitForURL(/tab=sops&sop=8/, { waitUntil: "commit" });
    await page.locator("#sop-8[open]").waitFor();
    check(`${label}: picture links to its SOP, opened`, true);
    const sops = await page.locator("details[id^=sop-]").count();
    check(`${label}: SOPs listed (${sops})`, ROLE === "cashier" ? sops === 5 : sops === 20);
    const oldSops = oldNames(await tabText(page));
    check(`${label}: no old page name in the SOPs`, oldSops.length === 0, oldSops.join(" "));
    if (ROLE !== "cashier") {
      // Owner-only procedures are listed for managers too, marked Owner (the payouts picture links to SOP 15).
      const chip = (await page.locator("#sop-15 .cat__meta").innerText()).trim();
      check(`${label}: owner-only SOPs listed and marked Owner`, chip === "Owner" && (await page.locator("#sop-16, #sop-17").count()) === 2, chip);
      // SOP 18 (pay the owner back) is the owner's; SOP 19 (money outside the drawer) is for owners and managers.
      const chip18 = (await page.locator("#sop-18 .cat__meta").innerText()).trim();
      const chip19 = (await page.locator("#sop-19 .cat__meta").innerText()).trim();
      check(`${label}: SOP 18 marked Owner, SOP 19 Owner & manager`, chip18 === "Owner" && chip19 === "Owner & manager", `${chip18} | ${chip19}`);
      // SOP 20 (sell at reseller prices) is for owners and managers; staff don't see it.
      const chip20 = (await page.locator("#sop-20 .cat__meta").innerText()).trim();
      check(`${label}: SOP 20 marked Owner & manager`, chip20 === "Owner & manager", chip20);
      const sop18 = ((await page.locator("#sop-18").textContent()) ?? "").replace(/\s+/g, " ");
      check(`${label}: SOP 18 pays back up to Can pay back now, after the money set aside, from a place`,
        ["Pay the owner back (owner)", "Can pay back now", "answer that first (SOP 14)", "Cash after tax, suppliers and the money set aside", "Tap Pay back ₱X", "up to 7 days back", "Paid from (Cash, GCash, Maya or Bank)", "No interest"].every((w) => sop18.includes(w)));
      const sop19 = ((await page.locator("#sop-19").textContent()) ?? "").replace(/\s+/g, " ");
      check(`${label}: SOP 19 moves money to cash and counts the register, GCash, Maya and the bank`,
        ["Money outside the drawer: move to cash and count", "Move to cash", "Move ₱X to cash", "Count the register", "Count GCash", "(owner)",
          "Enter the day's GCash, Maya and bank payments first", "opening count", "A sale voided after a count", "Cash on hand, the last line, is all of them together",
          "lower by cash taken out of the drawer and not recorded"].every((w) => sop19.includes(w)) && !sop19.includes("Cash out GCash"));
      // SOP 15: the strict order (the owner is paid back first, then the next batch), and one figure: Can pay out.
      const sop15 = ((await page.locator("#sop-15").textContent()) ?? "").replace(/\s+/g, " ");
      check(`${label}: SOP 15 pays the owner back first, then profit`,
        sop15.includes("“you are paid back first”? Then pay yourself back (SOP 18): nothing can be paid out until Owed to the owner is ₱0") && sop15.includes("Owner money comes back only as a pay-back (SOP 18)"));
      check(`${label}: SOP 15 pays out no more than Can pay out, and says what the app allows and warns`,
        ["Read Can pay out on Home", "Record a payout", "“The app allows up to ₱X until you set money aside for Batch N.”", "“That takes money Batch N needs.”", "Owner gets ₱X, manager ₱Y",
          "Pay out ₱X", "Paid out"].every((w) => sop15.includes(w)));
    }
    // The golden rules (everyone): four ways money leaves, with where it was paid from, and the owner paid back first.
    const rules = ((await page.locator("#rules-t").locator("xpath=..").textContent()) ?? "").replace(/\s+/g, " ");
    check(`${label}: golden rules: four ways out with Paid from, and pay the owner back first`,
      rules.includes("Money only leaves the business four ways") && rules.includes("Pay the owner back first: payouts wait until Owed to the owner is ₱0")
        && rules.includes("The next batch comes before a payout: pay out no more than Can pay out on Home."));
    check(`${label}: who-does-what table only for managers`, (await page.locator("#who-t").count()) === (ROLE === "cashier" ? 0 : 1));
    if (ROLE !== "cashier") {
      // SOP 14: the card's range, and one rule for the money set aside: right after the order is recorded, never after the pick-up.
      // Owner money ready on pick-up is paid back to the owner (no longer "counts as owner capital").
      const sop14 = (await page.locator("#sop-14").textContent()) ?? "";
      check(`${label}: SOP 14 reads the range, orders by a day with a spare, and sets money aside right after the order`,
        ["Minimum", "Maximum", "Suggested", "paid back to the owner before any payout", "right after the order", "still outlast the delivery 9 times in 10",
          "“Or sooner, when 32 pods are left (44 now).”", "“Order Batch 6 by Mon 28 Dec.”", "Set this amount aside"].every((w) => sop14.includes(w))
          && !sop14.includes("after the pick-up") && !sop14.includes("counts as owner capital"));
      check(`${label}: SOP 14's check ends on Home's line being gone, and the Money card's line is quoted`,
        sop14.includes("and the line is gone from To do on Home") && sop14.includes("“Batch 6: Suggested ₱8,418, at least ₱1,744”"));
      // Statuses by their words, never colour names (the On track chip is not green); the box's chip says what it rates.
      check(`${label}: SOP 14 names the statuses by their words and the chip's words, no colour names`,
        !/\b(Green|Amber|Red) \(/.test(sop14) && ["“On track: in the range”", "“Watch: the Minimum”", "“Act now: below the Minimum”"].every((w) => sop14.includes(w)));
      // SOP 13: Home every day, then the Monday review; the controls by the names on screen.
      const sop13 = (await page.locator("#sop-13").textContent()) ?? "";
      check(`${label}: SOP 13 starts with Home every day, then the Monday pages by name`,
        sop13.indexOf("Every day: Home (about a minute)") > 0 && sop13.indexOf("Do the To do lines from the top") > sop13.indexOf("Every day: Home")
          && sop13.indexOf("Monday: Weekly review, Empty shelves, Risks (10 minutes)") > sop13.indexOf("Do the To do lines from the top") && sop13.includes("“Nothing to do today”"));
      check(`${label}: SOP 13 names Set how likely and How likely this week`,
        sop13.includes("tap Set how likely, pick How likely this week, add a note, and tap Save likelihood") && !sop13.includes("Pick the Likelihood"));
      // SOP 3: money is set aside right after the order; the payment is what the supplier agreed.
      const sop3 = (await page.locator("#sop-3").textContent()) ?? "";
      check(`${label}: SOP 3 sends you to Money set aside for the next batch, and Payment is what the supplier agreed`,
        sop3.includes("Go to Sales → Money: the card Money set aside for the next batch asks you.") && sop3.includes("Under Payment, pick what the supplier agreed"));
    }
    check(`${label}: no sideways scroll on SOPs`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-${label}-sop.png` });

    if (ROLE !== "cashier") {
      await page.locator("nav[aria-label=Help]").getByRole("link", { name: "Planning" }).click();
      await page.waitForURL(/tab=planning/, { waitUntil: "commit" });
      await page.locator("#plan-t").waitFor();
      const topics = await page.locator("details[id^=plan-]").evaluateAll((ds) => ds.map((d) => d.id).join(","));
      check(`${label}: Planning topics`, topics === "plan-home,plan-batch,plan-opportunity,plan-risk,plan-scorecard,plan-colours", topics);
      const oldPlan = oldNames(await tabText(page));
      check(`${label}: no old page name in Planning`, oldPlan.length === 0, oldPlan.join(" "));
      // Home: what each number means, and what to do when it says Watch or Act now.
      await page.locator("details#plan-home summary").click();
      const homeTopic = (await page.locator("details#plan-home").innerText()).replace(/\s+/g, " ");
      const homeRows = await page.locator("details#plan-home tbody tr td:first-child").allInnerTexts();
      check(`${label}: Home's numbers explained, with what to do on Watch and Act now`,
        ["Can pay out", "Cash on hand", "Sold today", "Owed by buyers", "What to do on Watch or Act now", "Passed: order today"].every((w) => homeTopic.includes(w))
          && homeRows.length === 6 && homeRows[2] === "This batch so far", homeRows.join(" | "));
      check(`${label}: Home's topic opens Home`, (await page.locator("details#plan-home").getByRole("link", { name: /Open Home/ }).getAttribute("href")) === "/");
      check(`${label}: Planning tab marked current`,
        (await page.locator("nav[aria-label=Help] a[aria-current=page]").innerText()).trim() === "Planning");
      await page.locator("details#plan-batch summary").click();
      const batch = await page.locator("details#plan-batch").innerText();
      check(`${label}: plan one batch at a time explained, with the switch`, /Next batch/.test(batch) && /Batch 7 has sold out/.test(batch) && /4 times in 5/.test(batch)
        && batch.includes("On 25 Dec that was 4 of 7, 3 of 5 and 2 of 4, with the paces 47% apart."));
      // The order-by day keeps a spare, and the money odds count a slow, a usual and a fast week alike.
      check(`${label}: the order-by day's spare and why`,
        ["still outlast the delivery 9 times in 10", "“Or sooner, when 32 pods are left (44 now)”", "about 1 time in 2. With the spare, that is 1 time in 10", "₱664 a month"].every((w) => batch.includes(w)));
      check(`${label}: the three weeks behind the money odds`,
        ["The money: a slow, a usual and a fast week", "counts them alike", "59% of 39 mornings", "92%"].every((w) => batch.includes(w)));
      // The intro says what the dated figures are (25 Dec at 8:38).
      const intro = (await page.locator("#plan-t").locator("xpath=preceding::p[1]").innerText()).replace(/\s+/g, " ");
      check(`${label}: the Planning intro dates its figures: 25 Dec 8:38`, intro.includes("Figures dated 25 Dec are the shop at 8:38 that morning."), intro);
      // The range part: Minimum, Maximum, Suggested and its three colours; owner money as odds, never "up to ₱".
      check(`${label}: the range explained, with its colours and the owner-money odds`,
        ["The range", "Minimum", "Maximum", "Suggested", "Pays the Minimum and no more", "what covers it 4 times in 5, what covers it 19 times in 20"].every((w) => batch.includes(w)) && !/up to ₱/.test(batch));
      check(`${label}: the Maximum lasts until the next batch about 4 times in 5`,
        batch.includes("Maximum: one batch plus a spare for a slow delivery or a busy week. It lasts until the next batch, ordered at the usual gap, about 4 times in 5."));
      const flat = batch.replace(/\s+/g, " ");
      check(`${label}: below the Minimum, the next order comes sooner and two bills can come close together`,
        flat.includes("Below the Minimum, the next order comes sooner, and two supplier bills can come close together. Check Risks (Money for the batch) before the second pick-up."));
      const open = page.locator("details#plan-batch").getByRole("link", { name: /Open Next batch/ });
      check(`${label}: topic links to its page`, (await open.getAttribute("href")) === "/restock");
      await page.locator("details#plan-colours summary").click();
      const colours = page.locator("details#plan-colours");
      const chips = await colours.locator(".cluster .chip").allInnerTexts();
      check(`${label}: colours named in words`, chips.join("|") === "On track|Watch|Act now", chips.join("|"));
      check(`${label}: colours table has a row per measure`, (await colours.locator("tbody tr").count()) >= 15);
      // The money set aside is judged by the next batch's range (its Suggested and Minimum), no longer by a batch's cost.
      const asideRow = (await colours.locator("tbody tr", { hasText: "Money set aside for the next batch" }).allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
      check(`${label}: colours: the money set aside row reads the range`,
        asideRow.length === 1 && asideRow[0] === "Money set aside for the next batch Its Suggested or more, and its Minimum Below its Suggested Below its Minimum", asideRow.join(" | "));
      // One deadline rule on every page.
      check(`${label}: the order-by rule is the same on every page`,
        batch.includes("A time before 6 in the morning shows as the evening before, the same on every page."));
      check(`${label}: no sideways scroll on Planning`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
      await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-${label}-planning.png`, fullPage: true });
      // A link straight to a topic opens it.
      await page.goto(`${B}/help?tab=planning&topic=plan-risk#plan-risk`);
      check(`${label}: ?topic opens that topic`, await page.locator("details#plan-risk").evaluate((d) => d.open));
      const riskTopic = await page.locator("details#plan-risk").innerText();
      check(`${label}: risk topic says how likelihoods are set`, riskTopic.includes("(Set how likely, How likely this week, a note, Save likelihood)"));
      check(`${label}: risk topic: one supplier or none recorded is Watch; a week without a delivery ₱3,564`,
        riskTopic.includes("One supplier (or none recorded), or one over 80% of what was bought in 90 days: Watch.") && riskTopic.includes("(₱3,564 on 25 Dec)"));
      await page.goto(`${B}/help?tab=planning&topic=plan-opportunity#plan-opportunity`);
      const oppTopic = await page.locator("details#plan-opportunity").innerText();
      check(`${label}: empty shelves topic: the reasons in the order they are checked, this quarter's figures on 25 Dec, and its own order-by day`,
        oppTopic.includes("checked in this order: Supplier slower than usual, Waiting for money, No order day; if none fits, Ordered late")
          && oppTopic.includes("about ₱3,302") && oppTopic.includes("₱3,309 a batch") && oppTopic.includes("₱1,601 for This quarter")
          && oppTopic.includes("The order-by day on Next batch comes earlier, because it keeps a spare"));
      check(`${label}: risk topic: the money set aside against the range (Suggested, Minimum), set on Money`,
        riskTopic.includes("Set aside so far compares the money set aside with what the next batch needs")
          && riskTopic.includes("Act now below its Minimum") && riskTopic.includes("Set it on Money → Money set aside for the next batch (SOP 14)"));
      check(`${label}: risk topic: one payout figure, the next batch first, ₱0 while the owner is owed`,
        riskTopic.includes("Can pay out = cash on hand − tax not paid yet − what is owed to suppliers − the next batch.") && riskTopic.includes("and ₱0 while the owner is owed")
          && riskTopic.includes("Pay out no more than Can pay out (SOP 15)."));
      // Below the Minimum, owner money ready on pick-up is paid back, no longer "counts as owner capital".
      check(`${label}: plan topic: owner money on pick-up is paid back unless kept in`,
        flat.includes("Owner money is paid back to the owner before any payout, unless the owner marks it kept in the shop.") && !flat.includes("Owner money counts as owner capital"));
    } else {
      // Staff asking for Planning get the handbook.
      await page.goto(`${B}/help?tab=planning`);
      await page.locator("#pics-t").waitFor();
      check(`${label}: staff get the handbook, not Planning`, (await page.locator("details[id^=plan-]").count()) === 0);
    }
    await ctx.close();
  }

  // Planning at 360 px, light and dark: every topic open, no sideways scroll.
  if (ROLE !== "cashier") {
    for (const scheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: scheme });
      await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${B}/help?tab=planning`);
      await page.locator("#plan-t").waitFor();
      await page.locator("details[id^=plan-]").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
      await page.waitForTimeout(200);
      check(`360 ${scheme}: Planning, every topic open, no sideways scroll`,
        !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
      await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-360-${scheme}-planning.png`, fullPage: true });
      await ctx.close();
    }
    // SOPs on the narrowest phones: every mark of "Who does what" is on the screen, Staff's too.
    for (const width of [320, 360]) {
      const ctx = await browser.newContext({ viewport: { width, height: 700 } });
      await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${B}/help?tab=sops`);
      await page.locator("#who-t").waitFor();
      const fits = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, table: Math.round(document.querySelector(".help-who table").getBoundingClientRect().right), box: Math.round(document.querySelector(".help-who").getBoundingClientRect().right) }));
      check(`${width}: Who does what fits the screen`, fits.page <= width && fits.table <= fits.box, JSON.stringify(fits));
      await ctx.close();
    }
  }
  check("no page errors", errors.length === 0, errors.join("; "));
  await browser.close();
  console.log(r.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
