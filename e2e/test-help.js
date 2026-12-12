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
    check(`${label}: handbook pictures (${pics})`, ROLE === "cashier" ? pics === 4 : pics === 17);
    // The Planning tab (owner and manager): how the app plans the next batch and reads risks.
    check(`${label}: Planning tab only for managers`, (await page.locator("nav[aria-label=Help]").getByRole("link", { name: "Planning" }).count()) === (ROLE === "cashier" ? 0 : 1));
    if (ROLE !== "cashier") {
      check(`${label}: next-batch, scorecard, opportunity and risk pictures listed`,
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
      check(`${label}: the mark applies from the day the money was put in; Safe to distribute waits for the owner`,
        words.includes("The mark applies from the day the money was put in") && words.includes("₱0 while anything is owed to the owner: the owner is paid back first"));
    }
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
    if (ROLE !== "cashier") {
      // Owner-only procedures are listed for managers too, marked Owner (the distributions picture links to SOP 15).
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
      check(`${label}: SOP 18 pays back up to Can pay back now, after the reserve, from a place`,
        ["Pay the owner back (owner)", "Can pay back now", "set it first (SOP 14)", "Tap Pay back ₱X", "up to 7 days back", "Paid from (Cash, GCash, Maya or Bank)", "No interest"].every((w) => sop18.includes(w)));
      const sop19 = ((await page.locator("#sop-19").textContent()) ?? "").replace(/\s+/g, " ");
      check(`${label}: SOP 19 moves money to cash and counts the register, GCash, Maya and the bank`,
        ["Money outside the drawer: move to cash and count", "Move to cash", "Move ₱X to cash", "Count the register", "Count GCash", "(owner)",
          "Enter the day's GCash, Maya and bank payments first", "opening count", "A sale voided after a count"].every((w) => sop19.includes(w)) && !sop19.includes("Cash out GCash"));
      // SOP 15: the strict order, pay the owner back first.
      const sop15 = ((await page.locator("#sop-15").textContent()) ?? "").replace(/\s+/g, " ");
      check(`${label}: SOP 15 pays the owner back first, then profit`,
        sop15.includes("pay the owner back first (SOP 18). Nothing is safe to distribute until it is ₱0") && sop15.includes("Owner money comes back only as a pay-back (SOP 18)"));
    }
    // The golden rules (everyone): four ways money leaves, with where it was paid from, and the owner paid back first.
    const rules = ((await page.locator("#rules-t").locator("xpath=..").textContent()) ?? "").replace(/\s+/g, " ");
    check(`${label}: golden rules: four ways out with Paid from, and pay the owner back first`,
      rules.includes("Money only leaves the business four ways") && rules.includes("Pay the owner back first: payouts wait until Owed to the owner is ₱0"));
    check(`${label}: who-does-what table only for managers`, (await page.locator("#who-t").count()) === (ROLE === "cashier" ? 0 : 1));
    if (ROLE !== "cashier") {
      // SOP 14: the card's range, and one rule for the reserve: set right after the order is recorded, never after the pick-up.
      // Owner money ready on pick-up is paid back to the owner (no longer "counts as owner capital").
      const sop14 = (await page.locator("#sop-14").textContent()) ?? "";
      check(`${label}: SOP 14 reads the range and sets the reserve right after the order`,
        ["Minimum", "Maximum", "Suggested", "paid back to the owner before any payout", "right after the order"].every((w) => sop14.includes(w))
          && !sop14.includes("after the pick-up") && !sop14.includes("counts as owner capital"));
      check(`${label}: SOP 14's check ends on Risk → Payout's reserve On track, and the Finance card's line is quoted`,
        sop14.includes("Risk → Payout shows Reserve against the next batch On track") && sop14.includes("“Batch 5: Suggested ₱6,071, at least ₱4,997.”"));
      // Statuses by their words, never colour names (the On track chip is not green); the box's chip says what it rates.
      check(`${label}: SOP 14 names the statuses by their words and the chip's words, no colour names`,
        !/\b(Green|Amber|Red) \(/.test(sop14) && ["“On track: in the range”", "“Watch: the Minimum”", "“Act now: below the Minimum”"].every((w) => sop14.includes(w)));
      // SOP 13: the controls by the names on screen.
      const sop13 = (await page.locator("#sop-13").textContent()) ?? "";
      check(`${label}: SOP 13 names Set how likely and How likely this week`,
        sop13.includes("tap Set how likely, pick How likely this week, add a note, and tap Save likelihood") && !sop13.includes("Pick the Likelihood"));
      // SOP 3: the reserve step no longer says the order's page always links there; the payment is what the supplier agreed.
      const sop3 = (await page.locator("#sop-3").textContent()) ?? "";
      check(`${label}: SOP 3 sends you to Finance's Inventory reserve, and Payment is what the supplier agreed`,
        sop3.includes("Go to Sales → Finance: the Inventory reserve card asks you.") && sop3.includes("Under Payment, pick what the supplier agreed"));
    }
    check(`${label}: no sideways scroll on SOPs`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-${label}-sop.png` });

    if (ROLE !== "cashier") {
      await page.locator("nav[aria-label=Help]").getByRole("link", { name: "Planning" }).click();
      await page.waitForURL(/tab=planning/, { waitUntil: "commit" });
      await page.locator("#plan-t").waitFor();
      const topics = await page.locator("details[id^=plan-]").evaluateAll((ds) => ds.map((d) => d.id).join(","));
      check(`${label}: Planning topics`, topics === "plan-batch,plan-opportunity,plan-risk,plan-scorecard,plan-colours", topics);
      check(`${label}: Planning tab marked current`,
        (await page.locator("nav[aria-label=Help] a[aria-current=page]").innerText()).trim() === "Planning");
      await page.locator("details#plan-batch summary").click();
      const batch = await page.locator("details#plan-batch").innerText();
      check(`${label}: plan one batch at a time explained, with the switch`, /Next batch/.test(batch) && /Batch 7 has sold out/.test(batch) && /4 times in 5/.test(batch)
        && batch.includes("about the end of January at the usual rhythm"));
      // The intro says what the dated figures are (30 Nov at 18:45, 1 Dec at 07:02).
      const intro = (await page.locator("#plan-t").locator("xpath=preceding::p[1]").innerText()).replace(/\s+/g, " ");
      check(`${label}: the Planning intro dates its figures: 30 Nov 18:45, 1 Dec 07:02`,
        intro.includes("Figures dated 30 Nov are the shop at 18:45 that day, before Batch 4 was ordered; figures dated 1 Dec are 07:02 that morning"), intro);
      // The range part: Minimum, Maximum, Suggested and its three colours; owner money as odds, never "up to ₱".
      check(`${label}: the range explained, with its colours and the owner-money odds`,
        ["The range", "Minimum", "Maximum", "Suggested", "Pays the Minimum and no more", "19 times in 20"].every((w) => batch.includes(w)) && !/up to ₱/.test(batch));
      // Below the Minimum: the Batch 5 order-by day in the example is a reading (1 Dec 07:02), not a standing fact: the
      // card moves it as sales come in (Sun 6 Dec by 10:20 that day).
      const flat = batch.replace(/\s+/g, " ");
      check(`${label}: the two choices' Batch 5 day says which moment it is from (1 Dec 07:02) and that the card shows today's`,
        flat.includes("so on 1 Dec at 07:02 the card said to order Batch 5 by Sat 5 Dec, before Batch 4 arrives (due Tue 8 Dec)")
          && flat.includes("The day moves as sales come in; the card shows today's.") && !flat.includes("so Batch 5 must be ordered by"),
        flat.slice(flat.indexOf("Below the Minimum, the next order"), flat.indexOf("Below the Minimum, the next order") + 260));
      const open = page.locator("details#plan-batch").getByRole("link", { name: /Open Restock/ });
      check(`${label}: topic links to its page`, (await open.getAttribute("href")) === "/restock");
      await page.locator("details#plan-colours summary").click();
      const colours = page.locator("details#plan-colours");
      const chips = await colours.locator(".cluster .chip").allInnerTexts();
      check(`${label}: colours named in words`, chips.join("|") === "On track|Watch|Act now", chips.join("|"));
      check(`${label}: colours table has a row per measure`, (await colours.locator("tbody tr").count()) >= 15);
      // The reserve is judged by the next batch's range (its Suggested and Minimum), no longer by a batch's cost.
      const reserveRow = (await colours.locator("tbody tr", { hasText: "Reserve against the next batch" }).allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
      check(`${label}: colours: the reserve row reads the range`,
        reserveRow.length === 1 && reserveRow[0] === "Reserve against the next batch Its Suggested or more, and its Minimum Below its Suggested Below its Minimum", reserveRow.join(" | "));
      // One deadline rule on every page.
      check(`${label}: the order-by rule is the same on Next batch, Risk and the Scorecard`,
        batch.includes("A deadline before 6 in the morning shows as the evening before, the same on Next batch, Risk and the Scorecard"));
      check(`${label}: no sideways scroll on Planning`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
      await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-${label}-planning.png`, fullPage: true });
      // A link straight to a topic opens it.
      await page.goto(`${B}/help?tab=planning&topic=plan-risk#plan-risk`);
      check(`${label}: ?topic opens that topic`, await page.locator("details#plan-risk").evaluate((d) => d.open));
      const riskTopic = await page.locator("details#plan-risk").innerText();
      check(`${label}: risk topic says how likelihoods are set`, riskTopic.includes("(Set how likely, How likely this week, a note, Save likelihood)"));
      check(`${label}: risk topic: one supplier or none recorded is Watch; a week without a delivery ₱3,344`,
        riskTopic.includes("One supplier (or none recorded), or one over 80% of what was bought in 90 days: Watch.") && riskTopic.includes("(₱3,344 on 30 Nov)"));
      await page.goto(`${B}/help?tab=planning&topic=plan-opportunity#plan-opportunity`);
      const oppTopic = await page.locator("details#plan-opportunity").innerText();
      check(`${label}: opportunity topic: the reasons in the order they are checked, ₱14,609 and ₱3,344 as the page shows`,
        oppTopic.includes("checked in this order: Supplier slower than usual, Waiting for money, No order day; if none fits, Ordered late")
          && oppTopic.includes("₱14,609") && oppTopic.includes("₱3,344 a batch") && oppTopic.includes("the No order day part (₱1,461): up to ₱2,430"));
      check(`${label}: risk topic: the reserve against the range (Suggested, Minimum), set on Finance`,
        riskTopic.includes("Reserve against the next batch compares the inventory reserve with the range of the batch Next batch plans")
          && riskTopic.includes("Act now below its Minimum") && riskTopic.includes("Set it on Finance → Inventory reserve (SOP 14)"));
      check(`${label}: risk topic: Safe to distribute waits while the owner is owed (Pay the owner back first)`,
        riskTopic.includes("it is ₱0 until Owed to the owner is ₱0") && riskTopic.includes("Risk → Payout then shows Pay the owner back first"));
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
  }
  check("no page errors", errors.length === 0, errors.join("; "));
  await browser.close();
  console.log(r.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
