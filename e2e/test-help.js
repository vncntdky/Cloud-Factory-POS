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
    check(`${label}: SOPs listed (${sops})`, ROLE === "cashier" ? sops === 5 : sops === 17);
    if (ROLE !== "cashier") {
      // Owner-only procedures are listed for managers too, marked Owner (the distributions picture links to SOP 15).
      const chip = (await page.locator("#sop-15 .cat__meta").innerText()).trim();
      check(`${label}: owner-only SOPs listed and marked Owner`, chip === "Owner" && (await page.locator("#sop-16, #sop-17").count()) === 2, chip);
    }
    check(`${label}: who-does-what table only for managers`, (await page.locator("#who-t").count()) === (ROLE === "cashier" ? 0 : 1));
    if (ROLE !== "cashier") {
      // SOP 14: the card's range, and one rule for the reserve: set right after the order is recorded, never after the pick-up.
      const sop14 = (await page.locator("#sop-14").textContent()) ?? "";
      check(`${label}: SOP 14 reads the range and sets the reserve right after the order`,
        ["Minimum", "Maximum", "Suggested", "owner capital", "right after the order"].every((w) => sop14.includes(w)) && !sop14.includes("after the pick-up"));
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
      check(`${label}: plan one batch at a time explained, with the switch`, /Next batch/.test(batch) && /Batch 7 has sold out/.test(batch) && /4 times in 5/.test(batch));
      // The range part: Minimum, Maximum, Suggested and its three colours; owner money as odds, never "up to ₱".
      check(`${label}: the range explained, with its colours and the owner-money odds`,
        ["The range", "Minimum", "Maximum", "Suggested", "Pays the Minimum and no more", "19 times in 20"].every((w) => batch.includes(w)) && !/up to ₱/.test(batch));
      const open = page.locator("details#plan-batch").getByRole("link", { name: /Open Restock/ });
      check(`${label}: topic links to its page`, (await open.getAttribute("href")) === "/restock");
      await page.locator("details#plan-colours summary").click();
      const colours = page.locator("details#plan-colours");
      const chips = await colours.locator(".cluster .chip").allInnerTexts();
      check(`${label}: colours named in words`, chips.join("|") === "On track|Watch|Act now", chips.join("|"));
      check(`${label}: colours table has a row per measure`, (await colours.locator("tbody tr").count()) >= 15);
      check(`${label}: no sideways scroll on Planning`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
      await page.screenshot({ path: `${DIR}/shots/help-${ROLE}-${label}-planning.png`, fullPage: true });
      // A link straight to a topic opens it.
      await page.goto(`${B}/help?tab=planning&topic=plan-risk#plan-risk`);
      check(`${label}: ?topic opens that topic`, await page.locator("details#plan-risk").evaluate((d) => d.open));
      check(`${label}: risk topic says how likelihoods are set`, /Save likelihood/.test(await page.locator("details#plan-risk").innerText()));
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
