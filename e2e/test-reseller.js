// End-to-end: Reseller price. ROLE=owner|manager|cashier, with mock-restock.js RESELLER=1 on the same ROLE.
// Owner and manager: Checkout's Reseller price switch (each line's price, the first one typed copied to the lines with the
// same regular price and a later edit copied nowhere, its errors and hints, the footer, the eyebrow, the blocked reasons), the request sent and the Done
// line, the switch off on the next sale; paid at checkout (no Not paid yet while it's on; picked before the switch, Charge
// waits for a way to pay and never turns it into Cash); 360 px light and dark with an error showing; the Sales tab's
// Reseller chip and Reseller orders tile, the receipt; Reports → Profit & loss's Reseller orders. Cashier: no switch, Not
// paid yet as before, the chip still shows.
// The mock's complete_sale totals each item at its price_cents; its sales #8 (cash) and #9 (reseller, "Reseller A")
// and the reseller totals are RESELLER=1's. Screenshots: SHOTS_DIR (default e2e/shots).
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const ROLE = process.env.ROLE || "owner";
const SHOTS = process.env.SHOTS_DIR || `${__dirname}/shots`;
const MINT = "00000000-0000-4000-8000-000000000010";
const MANGO = "00000000-0000-4000-8000-000000000011";
const GRAPE = "00000000-0000-4000-8000-000000000012";
const SALE8 = "55555555-0000-4000-8000-0000000000a8";
const SALE9 = "55555555-0000-4000-8000-0000000000a9";
const log = async () => (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
const sales = async () => (await log()).filter((l) => l.rpc === "complete_sale").map((l) => l.body.p);
const txt = (s) => (s ?? "").replace(/\s+/g, " ").trim();
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const open = async (scheme, viewport = { width: 360, height: 780 }) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: scheme });
    await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    return { ctx, page };
  };
  // No sideways scroll on the page, nor inside the open checkout sheet.
  const noScroll = (page) =>
    page.evaluate(() => {
      const wide = (el) => el && el.scrollWidth > el.clientWidth + 1;
      return !(document.documentElement.scrollWidth > innerWidth + 1) && ![...document.querySelectorAll("dialog[open], dialog[open] .sheet__body, dialog[open] .sheet__foot")].some(wide);
    });
  // On Sell (/sell; "/" is Home for the owner and the manager): Mint × 3 and Mango × 2 in the cart, then Charge opens Checkout.
  const startSale = async (page) => {
    await page.goto(`${B}/sell`);
    await page.locator("button.product-tile", { hasText: "Mint" }).click();
    await page.locator("button.product-tile", { hasText: "Mango" }).click();
    await page.locator(".actionbar button", { hasText: "Charge" }).click();
    const sheet = page.locator("dialog[open]");
    await sheet.getByRole("radiogroup", { name: "Payment method" }).waitFor();
    const more = (name) => sheet.locator(".cart-line", { hasText: name }).getByRole("button", { name: "One more" });
    await more("Mint").click();
    await more("Mint").click();
    await more("Mango").click();
    await page.waitForTimeout(150);
    return sheet;
  };
  // The reason Charge is blocked ("" when it isn't).
  const blocked = async (page) => ((await page.locator("#co-blocked").count()) ? txt(await page.locator("#co-blocked").textContent()) : "");
  const hint = async (page, id) => txt(await page.locator(`#co-rp-${id}-hint`).textContent());
  // The ways to pay on offer, and the one picked ("" when none is).
  const radios = (page) => page.locator("dialog[open]").getByRole("radiogroup", { name: "Payment method" }).getByRole("radio");
  const ways = async (page) => (await radios(page).allTextContents()).map(txt).join(", ");
  const picked = async (page) => (await radios(page).evaluateAll((els) => els.filter((e) => e.getAttribute("aria-checked") === "true").map((e) => e.textContent))).map(txt).join(", ");
  const pay = (page, way) => radios(page).filter({ hasText: new RegExp(`^${way}$`) }).click();
  const chargeBtn = (page) => page.locator("dialog[open] .checkout-foot button.btn--money");
  const PAID_WAYS = "Cash, GCash, Maya, Card, Bank transfer";

  if (ROLE !== "cashier") {
    const { ctx, page } = await open("light");
    // 1. Starting state: the switch unticked, Discount there.
    const sheet = await startSale(page);
    const qty = async (name) => txt(await sheet.locator(".cart-line", { hasText: name }).locator(".qty__value").textContent());
    check("Checkout has Mint × 3 and Mango × 2", (await qty("Mint")) === "3" && (await qty("Mango")) === "2", `${await qty("Mint")}, ${await qty("Mango")}`);
    check("Reseller price switch shows, unticked", (await page.locator("#co-reseller").count()) === 1 && !(await page.locator("#co-reseller").isChecked()));
    check("Discount shows with the switch off", await page.locator("#co-discount").isVisible());
    check("switch off: every way to pay, Not paid yet too, no line under Payment", (await ways(page)) === `${PAID_WAYS}, Not paid yet` && (await page.locator("#co-pay-hint").count()) === 0, await ways(page));
    check("the switch says no discount and that they pay now", txt(await sheet.locator(".check-row", { has: page.locator("#co-reseller") }).innerText())
      === "Reseller price Type the price you agreed for each item. No discount on top, and they pay now.", txt(await sheet.locator(".check-row", { has: page.locator("#co-reseller") }).innerText()));

    // 2. Ticked: no Discount, a price field per line with the regular price as its placeholder, the blocked reason, Reseller.
    await page.locator("#co-reseller").check();
    check("ticked: Discount is gone", (await page.locator("#co-discount").count()) === 0);
    check("ticked: no Not paid yet; Cash stays picked", (await ways(page)) === PAID_WAYS && (await picked(page)) === "Cash", `${await ways(page)} | ${await picked(page)}`);
    check("ticked: the line under Payment says why", txt(await page.locator("#co-pay-hint").textContent()) === "Resellers pay at checkout, so Not paid yet is off."
      && (await page.locator("dialog[open]").getByRole("radiogroup", { name: "Payment method" }).getAttribute("aria-describedby")) === "co-pay-hint");
    const phs = [await page.locator(`#co-rp-${MINT}`).getAttribute("placeholder"), await page.locator(`#co-rp-${MANGO}`).getAttribute("placeholder")];
    check("ticked: Mint and Mango price fields, placeholder 350", phs.join(",") === "350,350", phs.join(","));
    check("ticked: legend Reseller price each, labels name the line", txt(await page.locator("dialog[open] fieldset legend", { hasText: "Reseller price each" }).textContent()) === "Reseller price each"
      && txt(await page.locator(`label[for="co-rp-${MINT}"]`).textContent()).endsWith("Mint × 3"), txt(await page.locator(`label[for="co-rp-${MINT}"]`).textContent()));
    check("ticked: blocked until each price is typed", (await blocked(page)) === "Type the reseller price for each item", await blocked(page));
    check("ticked: the Buyer field reads Reseller, needed", txt(await page.locator('label[for="co-buyer"]').textContent()) === "Reseller"
      && txt(await page.locator("#co-buyer-hint").textContent()) === "Needed for a reseller sale. Shows on the receipt and in Sales.");
    check("ticked: the notice says to order big orders on top of the next batch instead", txt(await sheet.locator(".notice--info").first().textContent())
      === "These pieces leave the shelf your own buyers use. For a big order, order the reseller's pieces on top of the next batch instead, and sell them when it arrives (SOP 20).",
      txt(await sheet.locator(".notice--info").first().textContent()));

    // 3. Mint 280: Mango follows; the footer and Mint's hint.
    await page.fill(`#co-rp-${MINT}`, "280");
    check("price typed for Mint fills Mango", (await page.locator(`#co-rp-${MANGO}`).inputValue()) === "280", await page.locator(`#co-rp-${MANGO}`).inputValue());
    const foot = txt(await page.locator(".checkout-foot__totals").innerText());
    check("footer: At regular prices ₱1,750.00, Reseller prices −₱350.00, Total ₱1,400.00",
      foot.includes("At regular prices ₱1,750.00") && foot.includes("Reseller prices −₱350.00") && foot.includes("Total ₱1,400.00"), foot);
    check("Mint's hint: regular, off each, left on the shelf", (await hint(page, MINT)) === "Regular ₱350 · ₱70 off each · leaves 1 on the shelf", await hint(page, MINT));
    const line = txt(await sheet.locator(".cart-line", { hasText: "Mint" }).innerText());
    check("cart line: ₱280 each · reseller, total at that price", line.includes("₱280 each · reseller") && line.includes("₱840"), line);
    check("action bar: 5 pieces · Reseller", txt(await page.locator(".actionbar .eyebrow").textContent()) === "5 pieces · Reseller", txt(await page.locator(".actionbar .eyebrow").textContent()));

    // 4. Mango above regular: its error, Charge blocked; Mint keeps its own price.
    await page.fill(`#co-rp-${MANGO}`, "400");
    const err = page.locator(`#co-rp-${MANGO}-hint`);
    check("Mango 400: Up to the regular price, ₱350", (await err.getAttribute("class")) === "field__error" && txt(await err.textContent()) === "Up to the regular price, ₱350", txt(await err.textContent()));
    check("Mango 400: Charge blocked, Fix the reseller price", (await blocked(page)) === "Fix the reseller price"
      && (await page.locator("dialog[open] .checkout-foot button.btn--money").getAttribute("aria-disabled")) === "true");
    check("Mint keeps 280 when Mango changes", (await page.locator(`#co-rp-${MINT}`).inputValue()) === "280");
    // 8. (light) 360 px with the switch on and an error showing.
    check("360 light: no sideways scroll, error showing", await noScroll(page));
    await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-light-checkout.png` });
    await page.locator(`#co-rp-${MANGO}-hint`).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-light-error.png` });

    // 5. Mango 200: fine; now the reseller's name is missing.
    await page.fill(`#co-rp-${MANGO}`, "200");
    check("Mango 200: no error, hint back", (await err.getAttribute("class")) === "field__hint" && (await hint(page, MANGO)) === "Regular ₱350 · ₱150 off each · leaves 7 on the shelf", await hint(page, MANGO));
    check("blocked: Add the reseller's name", (await blocked(page)) === "Add the reseller's name", await blocked(page));
    check("footer total ₱1,240.00", txt(await page.locator(".checkout-foot__totals").innerText()).includes("Total ₱1,240.00"));
    check("bad text: Enter an amount like 280 or 279.50", await (async () => {
      await page.fill(`#co-rp-${MANGO}`, "abc");
      const a = txt(await err.textContent()) === "Enter an amount like 280 or 279.50";
      await page.fill(`#co-rp-${MANGO}`, "0.50");
      const b = txt(await err.textContent()) === "At least ₱1";
      await page.fill(`#co-rp-${MANGO}`, "200");
      return a && b;
    })());

    // 6. The request: the name, the age box, Charge.
    await page.fill("#co-buyer", "Reseller A");
    await page.locator(".age-check input").check();
    check("ready to charge ₱1,240.00", (await blocked(page)) === "" && txt(await page.locator("dialog[open] .checkout-foot button.btn--money").textContent()) === "Charge ₱1,240.00");
    await page.locator("dialog[open] .checkout-foot button.btn--money").click();
    await page.locator("#done-title").waitFor();
    const p = (await sales()).at(-1);
    const it = (id) => p?.items?.find((i) => i.product_id === id);
    check("request: reseller, no discount, the reseller's name", p?.reseller === true && p?.discount_cents === 0 && p?.customer_name === "Reseller A", JSON.stringify(p));
    check("request: paid in cash, the whole total", p?.payment_method === "cash" && p?.tendered_cents === 124000, `${p?.payment_method} ${p?.tendered_cents}`);
    check("request: Mint 3 at 28000, Mango 2 at 20000", p?.items?.length === 2 && it(MINT)?.quantity === 3 && it(MINT)?.price_cents === 28000
      && it(MANGO)?.quantity === 2 && it(MANGO)?.price_cents === 20000, JSON.stringify(p?.items));

    // 7. The Done dialog, then the next sale: the switch off, a plain request.
    const done = txt(await page.locator(".sale-done").innerText());
    check("Done says Reseller price, ₱1,240.00", done.includes("Reseller price") && done.includes("₱1,240.00") && done.includes("Buyer: Reseller A"), done);
    await page.getByRole("button", { name: "Next sale" }).click();
    await page.locator("button.product-tile", { hasText: "Grape" }).click();
    await page.locator(".actionbar button", { hasText: "Charge" }).click();
    await page.getByRole("radiogroup", { name: "Payment method" }).waitFor();
    check("next sale: the switch is off, Discount back", !(await page.locator("#co-reseller").isChecked()) && (await page.locator("#co-discount").count()) === 1
      && (await page.locator(`[id^="co-rp-"]`).count()) === 0 && txt(await page.locator(".actionbar .eyebrow").textContent()) === "1 piece");
    check("next sale: Not paid yet is offered again", (await ways(page)) === `${PAID_WAYS}, Not paid yet` && (await page.locator("#co-pay-hint").count()) === 0, await ways(page));
    await page.locator(".age-check input").check();
    await page.locator("dialog[open] .checkout-foot button.btn--money").click();
    await page.locator("#done-title").waitFor();
    const plain = (await sales()).at(-1);
    check("next sale: no reseller, no price_cents", plain && plain.reseller !== true && plain.items.every((i) => !("price_cents" in i)), JSON.stringify(plain));
    check("next sale: Done has no Reseller price line", !txt(await page.locator(".sale-done").innerText()).includes("Reseller price"));
    await page.getByRole("button", { name: "Next sale" }).click();

    // A reload keeps the cart but drops the switch and the prices.
    await page.locator("button.product-tile", { hasText: "Mint" }).click();
    await page.locator(".actionbar button", { hasText: "Charge" }).click();
    await page.locator("#co-reseller").check();
    await page.fill(`#co-rp-${MINT}`, "300");
    await page.waitForTimeout(300);
    await page.reload();
    await page.locator(".actionbar button", { hasText: "Charge" }).click();
    await page.getByRole("radiogroup", { name: "Payment method" }).waitFor();
    check("reload: the cart stays, the switch is off", (await page.locator("dialog[open] .cart-line", { hasText: "Mint" }).count()) === 1 && !(await page.locator("#co-reseller").isChecked()));
    await ctx.close();

    // 8. (dark) 360 px with the switch on and an error showing.
    {
      const { ctx, page } = await open("dark");
      await startSale(page);
      await page.locator("#co-reseller").check();
      await page.fill(`#co-rp-${MINT}`, "280");
      await page.fill(`#co-rp-${MANGO}`, "400");
      check("360 dark: no sideways scroll, error showing", await noScroll(page));
      await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-dark-checkout.png` });
      await page.locator(`#co-rp-${MANGO}-hint`).evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-dark-error.png` });
      await ctx.close();
    }

    // 7b. Not paid yet picked first, then the switch: nothing is picked (never turned into Cash), Charge waits; the switch
    // off again finds Not paid yet still picked; with GCash picked it goes through as paid.
    for (const scheme of ["light", "dark"]) {
      const { ctx, page } = await open(scheme);
      const sheet = await startSale(page);
      await pay(page, "Not paid yet");
      await page.fill("#co-buyer", "Reseller A");
      await page.locator(".age-check input").check();
      const credit = [await picked(page), txt(await chargeBtn(page).textContent()), await blocked(page)];
      await page.locator("#co-reseller").check();
      await page.fill(`#co-rp-${MINT}`, "280");
      if (scheme === "light") {
        check("switch off: Not paid yet is ready to save, as before", credit.join(" | ") === "Not paid yet | Save · owes ₱1,750.00 | ", credit.join(" | "));
        check("then ticked: nothing is picked, not even Cash", (await picked(page)) === "" && (await ways(page)) === PAID_WAYS, `${await ways(page)} | ${await picked(page)}`);
        check("then ticked: no Cash received, reference or owes line", (await page.locator("#co-cash").count()) === 0 && (await page.locator("#co-ref").count()) === 0
          && !txt(await sheet.innerText()).includes("owes"));
        check("then ticked: Charge waits, Pick how the reseller paid", (await blocked(page)) === "Pick how the reseller paid" && (await chargeBtn(page).getAttribute("aria-disabled")) === "true"
          && txt(await chargeBtn(page).textContent()) === "Charge ₱1,400.00", `${await blocked(page)} | ${txt(await chargeBtn(page).textContent())}`);
        const before = (await sales()).length;
        await chargeBtn(page).click({ force: true }); // greyed out: aria-disabled, so Playwright won't tap it unforced
        await page.waitForTimeout(300);
        check("then ticked: tapping Charge sends nothing", (await sales()).length === before && (await page.locator("dialog[open] #checkout-title").count()) === 1);
      }
      check(`360 ${scheme}: no sideways scroll, no way to pay picked`, await noScroll(page));
      await page.locator("#co-pay-hint").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-${scheme}-pay.png` });
      if (scheme === "light") {
        await page.locator("#co-reseller").uncheck();
        check("switch off again: Not paid yet is still picked", (await picked(page)) === "Not paid yet" && txt(await chargeBtn(page).textContent()) === "Save · owes ₱1,750.00", `${await picked(page)} | ${txt(await chargeBtn(page).textContent())}`);
        await page.locator("#co-reseller").check();
        await pay(page, "GCash");
        check("GCash picked: its reference no., ready to charge", (await picked(page)) === "GCash" && (await page.locator("#co-ref").count()) === 1 && (await blocked(page)) === "", `${await picked(page)} | ${await blocked(page)}`);
        await page.fill("#co-ref", "GC-77");
        await chargeBtn(page).click();
        await page.locator("#done-title").waitFor();
        const g = (await sales()).at(-1);
        check("request: a reseller sale paid by GCash", g?.reseller === true && g?.payment_method === "gcash" && g?.reference === "GC-77" && g?.tendered_cents === null, JSON.stringify(g));
        const done = txt(await page.locator(".sale-done").innerText());
        check("Done says GCash and Reseller price, nothing owed", /gcash/i.test(done) && done.includes("₱1,400.00") && done.includes("Reseller price") && !/owes|not paid yet/i.test(done), done);
        await page.getByRole("button", { name: "Next sale" }).click();
        // A plain sale by the same person can still be Not paid yet.
        await page.locator("button.product-tile", { hasText: "Grape" }).click();
        await page.locator(".actionbar button", { hasText: "Charge" }).click();
        await page.getByRole("radiogroup", { name: "Payment method" }).waitFor();
        await pay(page, "Not paid yet");
        await page.fill("#co-buyer", "Buyer A");
        await page.locator(".age-check input").check();
        await chargeBtn(page).click();
        await page.locator("#done-title").waitFor();
        const c = (await sales()).at(-1);
        check("a plain sale can still be Not paid yet", c?.payment_method === "unpaid" && c?.reseller !== true && c?.customer_name === "Buyer A", JSON.stringify(c));
      }
      await ctx.close();
    }

    // 7c. The sale is saved but its answer is lost; the same cart is then sent another way. Done shows the sale that was
    // saved (GCash, a reseller's), never the way picked the second time.
    {
      const { ctx, page } = await open("light");
      await startSale(page);
      await page.locator("#co-reseller").check();
      await page.fill(`#co-rp-${MINT}`, "280");
      await page.fill("#co-buyer", "Reseller A");
      await pay(page, "GCash");
      await page.locator(".age-check input").check();
      const before = (await sales()).length;
      let lose = true;
      await page.route("**/*", async (route) => {
        const rq = route.request();
        if (!lose || rq.method() !== "POST" || !rq.headers()["next-action"]) return route.continue();
        lose = false;
        await route.fetch();
        return route.abort();
      });
      await chargeBtn(page).click();
      await page.locator("dialog[open] .notice--danger").waitFor();
      const said = txt(await page.locator("dialog[open] .notice--danger").innerText());
      await page.locator("#co-reseller").uncheck();
      await pay(page, "Not paid yet");
      await chargeBtn(page).click();
      await page.locator("#done-title").waitFor();
      const done = txt(await page.locator(".sale-done").innerText());
      const two = (await sales()).slice(before);
      check("lost answer: the app says Not charged, try again", said.includes("Not charged.") && said.includes("Couldn't reach the server"), said);
      check("lost answer, sent again as Not paid yet: Done shows the GCash sale that was saved", two.length === 2 && two[0].client_ref === two[1].client_ref && two[1].payment_method === "unpaid"
        && /gcash/i.test(done) && done.includes("Reseller price") && !/owes|not paid yet/i.test(done), done);
      await ctx.close();
    }

    // 3b. Three lines at one regular price: Mint 280, typed key by key, fills Mango and Grape; then Grape 300 (cleared
    // and typed) leaves Mango and Mint at 280, and Mango 260 leaves the other two.
    {
      const { ctx, page } = await open("light");
      await page.goto(`${B}/sell`);
      for (const name of ["Mint", "Mango", "Grape"]) await page.locator("button.product-tile", { hasText: name }).click();
      await page.locator(".actionbar button", { hasText: "Charge" }).click();
      await page.getByRole("radiogroup", { name: "Payment method" }).waitFor();
      await page.locator("#co-reseller").check();
      const vals = async () => (await Promise.all([MINT, MANGO, GRAPE].map((id) => page.locator(`#co-rp-${id}`).inputValue()))).join(",");
      await page.locator(`#co-rp-${MINT}`).pressSequentially("280");
      check("three lines: Mint 280 fills Mango and Grape", (await vals()) === "280,280,280", await vals());
      await page.locator(`#co-rp-${GRAPE}`).fill("");
      await page.locator(`#co-rp-${GRAPE}`).pressSequentially("300");
      check("three lines: Grape 300 leaves Mango and Mint at 280", (await vals()) === "280,280,300", await vals());
      await page.locator(`#co-rp-${MANGO}`).fill("260");
      check("three lines: Mango 260 leaves Mint 280 and Grape 300", (await vals()) === "280,260,300", await vals());
      await ctx.close();
    }

    // 9. The Sales tab: the chip on #9 only, the tile; #9's receipt.
    for (const scheme of ["light", "dark"]) {
      const { ctx, page } = await open(scheme);
      await page.goto(`${B}/sales`);
      await page.locator("#sale-list").waitFor();
      const row = (n) => page.locator("ul.list > li", { has: page.locator(`a[href="/sales/${n}"]`) });
      if (scheme === "light") {
        check("Sales: Reseller chip on #9", (await row(SALE9).locator(".chip", { hasText: "Reseller" }).count()) === 1);
        check("Sales: no Reseller chip on #8", (await row(SALE8).locator(".chip").count()) === 0);
        const tile = page.locator(".kpi", { has: page.locator(".kpi__label", { hasText: "Reseller orders" }) });
        const t = (await tile.count()) === 1
          ? [".kpi__label", ".kpi__value", ".kpi__meta"].map((c) => tile.locator(c).textContent())
          : [];
        const parts = (await Promise.all(t)).map(txt);
        check("Sales: Reseller orders tile ₱1,240, 1 order · 5 pcs", parts.join(" | ") === "Reseller orders | ₱1,240 | 1 order · 5 pcs", parts.join(" | "));
      }
      check(`Sales 360 ${scheme}: no sideways scroll`, await noScroll(page));
      await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-${scheme}-sales.png`, fullPage: true });
      if (scheme === "light") {
        await row(SALE9).locator("a").click();
        await page.waitForURL(new RegExp(`/sales/${SALE9}$`), { waitUntil: "commit" });
        const rc = page.locator(".receipt");
        await rc.waitFor();
        const head = txt(await rc.locator(".receipt__head").innerText());
        const items = txt(await rc.locator(".receipt__items").innerText());
        check("#9 receipt: Reseller price under the buyer", head.includes("Buyer: Reseller A") && head.includes("Reseller price"), head);
        check("#9 receipt: @ ₱280.00 and @ ₱200.00", items.includes("@ ₱280.00") && items.includes("@ ₱200.00"), items);
        await page.goto(`${B}/sales/${SALE8}`);
        await page.locator(".receipt").waitFor();
        check("#8 receipt: no Reseller price line", !txt(await page.locator(".receipt__head").innerText()).includes("Reseller price")
          && txt(await page.locator(".receipt__items").innerText()).includes("@ ₱350.00"));
      }
      await ctx.close();
    }

    // 10. Reports → Profit & loss: the Reseller orders block.
    for (const scheme of ["light", "dark"]) {
      const { ctx, page } = await open(scheme);
      await page.goto(`${B}/sales/pnl?view=pl`);
      await page.locator("#pl-t").waitFor();
      const block = page.locator('dl[aria-labelledby="pl-resell"]');
      if (scheme === "light") {
        check("P&L: Reseller orders heading", txt(await page.locator("#pl-resell").textContent()) === "Reseller orders");
        const lines = await block.locator("dt").evaluateAll((dts) => dts.map((dt) => `${dt.innerText} = ${dt.nextElementSibling.innerText}`.replace(/\s+/g, " ").trim()));
        check("P&L: Reseller sales ₱1,240 (1 order · 5 pcs)", lines[0] === "Reseller sales1 order · 5 pcs = ₱1,240" || lines[0] === "Reseller sales 1 order · 5 pcs = ₱1,240", lines[0]);
        check("P&L: Cost of goods sold (₱1,100)", /^Cost of goods sold.*= \(₱1,100\)$/.test(lines[1] ?? ""), lines[1]);
        check("P&L: Gross profit on them ₱140, 11.3%", lines[2] === "Gross profit on them = ₱140 11.3%", lines[2]);
        check("P&L: says it is already in the lines above",
          txt(await block.locator("xpath=following-sibling::p[1]").textContent()) === "Already counted in the lines above, at what resellers paid.");
      }
      check(`P&L 360 ${scheme}: no sideways scroll`, await noScroll(page));
      await page.locator("#pl-resell").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-${scheme}-pnl.png` });
      await ctx.close();
    }
  } else {
    // Staff: no switch at Checkout; Sales today still shows the tag.
    const { ctx, page } = await open("light");
    await page.goto(`${B}/sell`);
    await page.locator("button.product-tile", { hasText: "Mint" }).click();
    await page.locator(".actionbar button", { hasText: "Charge" }).click();
    await page.getByRole("radiogroup", { name: "Payment method" }).waitFor();
    check("Checkout has no Reseller price switch", (await page.locator("#co-reseller").count()) === 0 && (await page.locator(`[id^="co-rp-"]`).count()) === 0);
    check("Checkout keeps the Buyer and Discount fields", txt(await page.locator('label[for="co-buyer"]').textContent()).startsWith("Buyer") && (await page.locator("#co-discount").count()) === 1);
    check("Checkout keeps every way to pay, Not paid yet too", (await ways(page)) === `${PAID_WAYS}, Not paid yet` && (await page.locator("#co-pay-hint").count()) === 0, await ways(page));
    await page.locator(".age-check input").check();
    await page.locator("dialog[open] .checkout-foot button.btn--money").click();
    await page.locator("#done-title").waitFor();
    const p = (await sales()).at(-1);
    check("a staff sale sends no reseller and no price_cents", p && p.reseller !== true && p.items.every((i) => !("price_cents" in i)), JSON.stringify(p));
    await page.goto(`${B}/sales`);
    await page.locator("#sale-list").waitFor();
    const row = (n) => page.locator("ul.list > li", { has: page.locator(`a[href="/sales/${n}"]`) });
    check("Sales today: Reseller chip on #9", (await row(SALE9).locator(".chip", { hasText: "Reseller" }).count()) === 1 && (await row(SALE8).locator(".chip").count()) === 0);
    check("Sales today: Reseller orders tile", (await page.locator(".kpi__label", { hasText: "Reseller orders" }).count()) === 1);
    check("Sales 360: no sideways scroll", await noScroll(page));
    await page.screenshot({ path: `${SHOTS}/reseller-${ROLE}-360-light-sales.png`, fullPage: true });
    await ctx.close();
  }

  check("no unhandled mock calls", !(await log()).some((l) => l.unhandled), JSON.stringify((await log()).filter((l) => l.unhandled)));
  check("no page errors", errors.length === 0, errors.join("; "));
  await browser.close();
  console.log(r.join("\n"));
  console.log(`${r.filter((x) => x.startsWith("ok")).length} passed, ${r.filter((x) => x.startsWith("FAIL")).length} failed`);
  if (r.some((x) => x.startsWith("FAIL"))) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
