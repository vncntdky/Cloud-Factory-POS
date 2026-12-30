// End-to-end: toasts on Sell, reservations sold from it, then a payout recorded and undone on Money, and stock fixes.
// ROLE=owner|manager|cashier, with mock-restock.js on the same ROLE. Manager and cashier stop after the reservations; a
// cashier has no Sell anyway. Sell is at /sell for everyone; staff also open the app on it, at "/" ("/" is Home for the owner
// and the manager).
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const ROLE = process.env.ROLE || "owner";
const boss = ROLE !== "cashier";
/** Sell where each role has it when the app opens: a refused sale brings fresh counts to both addresses. */
const SELL = boss ? `${B}/sell` : `${B}/`;
const [MINT, MANGO, GRAPE] = [10, 11, 12].map((n) => `00000000-0000-4000-8000-0000000000${n}`);
const log = async () => (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
// Straight to the mock: reserve pieces, and what the reservations say now ("Juan 3 active").
const rpc = (fn, body) => fetch(`http://127.0.0.1:54321/rest/v1/rpc/${fn}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const reserve = async (product_id, customer_name, qty, more = {}) => (await rpc("reserve_product", { p: { product_id, customer_name, qty, ...more } })).json();
/** The day so many days from today, Manila time, as the database has it. */
const inDays = (n) => new Date(Date.now() + 8 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const held = async (id) => {
  const [r] = await (await fetch(`http://127.0.0.1:54321/rest/v1/reservations?id=eq.${id}`)).json();
  return { is: `${r.customer_name} ${r.qty} ${r.status}`, sale: r.sale_id ?? null };
};
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => { const line = `${ok ? "ok  " : "FAIL"} ${n}${x ? ` (${x})` : ""}`; r.push(line); console.log(line); };
  const errors = [];
  const open = async (width, height) => {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
    await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    page.on("pageerror", (e) => errors.push(e.message));
    return page;
  };

  // ── Toasts on Sell, on phones: above the bar with the total and Charge, so Charge can be tapped straight away. The bar
  // can be there first, come with the toast (the first scan of a sale) or come after it.
  const tapTile = async (p, flavour) => {
    const tile = p.locator("button.product-tile", { hasText: flavour });
    await tile.evaluate((el) => el.scrollIntoView({ block: "center" })); // clear of the menu at the bottom
    await tile.click({ force: true }); // forced: a sold-out tile is aria-disabled
  };
  const toasts = {
    "Mint tapped in and out, Mango in the cart": async (p) => { for (const f of ["Mango", "Mint", "Mint"]) await tapTile(p, f); },
    "Mint scanned into an empty cart": async (p) => {
      await p.locator(".search input").fill("Mint");
      await p.locator("button.product-tile").nth(1).waitFor({ state: "detached" }); // Enter adds the only match
      await p.locator(".search input").press("Enter");
    },
    // Sold-out products are folded at the end of Sell: open them first.
    "Strawberry sold out, then Mint tapped in": async (p) => {
      await p.locator("summary", { hasText: "Sold out (1)" }).click();
      for (const f of ["Strawberry", "Mint"]) await tapTile(p, f);
    },
  };
  for (const [width, height] of [[360, 780], [390, 844]]) for (const [what, act] of Object.entries(toasts)) {
    const p = await open(width, height);
    await p.goto(`${B}/sell`);
    await p.waitForFunction(() => localStorage.getItem("vp-cart")); // the register is ready
    await act(p);
    await p.locator(".toast").waitFor();
    const at = await p.evaluate(() => {
      const bar = document.querySelector(".register__bar"), charge = bar.querySelector("button"), box = charge.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      return { x, y, free: charge.contains(document.elementFromPoint(x, y)), gap: Math.round(bar.getBoundingClientRect().top - document.querySelector(".toast-region").getBoundingClientRect().bottom) };
    });
    await p.mouse.click(at.x, at.y);
    const opened = await p.locator("dialog[open] #checkout-title").waitFor({ timeout: 1000 }).then(() => true, () => false);
    check(`Sell at ${width} px, ${what}: the toast is above the bar, Charge opens Checkout`, at.free && at.gap > 0 && opened, `${at.gap} px above`);
    await p.context().close();
  }

  // ── Reservations
  const page = await open(390, 844);
  await page.goto(`${B}/inventory/${MINT}`);
  await page.locator("#res-t").waitFor();
  check("product page has a Reserved card, 4 free", /4 free to sell/.test(await page.locator("#reservations .card__head").innerText()));
  await page.locator("#reservations").getByRole("button", { name: "Reserve" }).click();
  await page.fill("#res-name", "Juan");
  await page.fill("#res-qty", "3");
  await page.locator("#reservations form[aria-label='Reserve']").getByRole("button", { name: "Reserve" }).click();
  await page.waitForURL(/reserved=1/, { waitUntil: "commit" });
  await page.getByText("Reserved.", { exact: true }).waitFor();
  const card = await page.locator("#reservations").innerText();
  check("reservation listed, 1 free left", /Juan/.test(card) && /3 pcs/.test(card) && /3 held · 1 free to sell/.test(card), card.replace(/\s+/g, " ").slice(0, 120));
  await page.locator("#reservations").getByRole("button", { name: "Reserve" }).click();
  await page.fill("#res-name", "Ana");
  await page.fill("#res-qty", "2");
  await page.locator("#reservations form[aria-label='Reserve']").getByRole("button", { name: "Reserve" }).click();
  await page.getByText("Only 1 left to reserve").waitFor();
  check("can't reserve more than is free", true);
  await page.screenshot({ path: __dirname + "/shots/reserve.png", fullPage: true });

  await page.goto(`${B}/inventory?f=reserved`);
  const rows = await page.locator(".list-row").allInnerTexts();
  check("Stock → Reserved shows it", rows.length === 1 && /3 reserved \(Juan\)/.test(rows[0]), rows.map((x) => x.replace(/\s+/g, " ")).join(" | "));

  await page.goto(`${B}/sell`);
  const tile = await page.locator("button.product-tile", { hasText: "Mint" }).innerText();
  check("Sell: Mint shows 1 left", /1 left/.test(tile), tile.replace(/\s+/g, " "));
  await page.locator("button.product-tile", { hasText: "Mint" }).click();
  check("Sell: adding the free piece works", /1/.test(await page.locator("button.product-tile", { hasText: "Mint" }).getAttribute("data-qty")));

  // Selling reservations. Tiles, the cart and the name as they are on Sell now.
  const tileOf = (flavour) => page.locator("button.product-tile", { hasText: flavour });
  const inCart = async (flavour) => Number((await tileOf(flavour).getAttribute("data-qty")) ?? 0);
  const banner = page.locator(".notice", { hasText: /Selling .*'s reservation/ });
  const said = async () => (await banner.innerText()).replace(/\s+/g, " ");
  const sell = async (product, customer) => {
    await page.goto(`${B}/inventory/${product}`);
    await page.locator("#reservations li", { hasText: customer }).getByRole("link", { name: "Sell" }).click();
    await banner.filter({ hasText: `Selling ${customer}'s` }).waitFor();
  };
  const openCheckout = () => page.getByRole("button", { name: /^Charge/ }).first().click();
  const why = () => page.locator("#co-blocked").innerText({ timeout: 1000 }).catch(() => "");
  const charge = async () => {
    await page.locator(".age-check input").check();
    await page.locator("dialog[open] button.btn--money.btn--block").click();
    await page.getByText(/Sale #9 done/).waitFor();
    await page.getByRole("button", { name: "Next sale" }).click();
  };
  const sales = async () => (await log()).filter((l) => ["complete_sale", "sell_reservations"].includes(l.rpc));

  await sell(MINT, "Juan");
  check("Sell opens the register with the reservation in the cart", (await inCart("Mint")) === 3);
  check("it says whose and what", /Selling Juan's reservation .*Mint × 3 It closes when you charge/.test(await said()), await said());
  await page.screenshot({ path: __dirname + "/shots/reserve-sell.png" });

  // Juan holds Mango too (his name typed another way): Sell on it adds to the same cart, and one Charge closes both.
  const [juanMint] = (await (await fetch(`http://127.0.0.1:54321/rest/v1/reservations?product_id=eq.${MINT}&status=eq.active`)).json()).map((r) => r.id);
  const juanMango = await reserve(MANGO, "JUAN", 2);
  const anaMango = await reserve(MANGO, "Ana", 1);
  await page.goto(`${B}/inventory/${MANGO}`);
  await page.locator("#reservations li", { hasText: "JUAN" }).getByRole("link", { name: "Sell" }).click();
  await banner.filter({ hasText: "Mango" }).waitFor();
  check("Sell on a second product keeps the first in the cart", (await inCart("Mint")) === 3 && (await inCart("Mango")) === 2);
  check("it names both", /Selling Juan's reservations .*Mint × 3 .*Mango × 2 They close when you charge/.test(await said()), await said());
  const labels = await Promise.all(["Mint", "Mango"].map((f) => tileOf(f).getAttribute("aria-label")));
  check("both products' pieces count as free in this sale (Ana's Mango doesn't)", /4 free to sell, 3 in cart/.test(labels[0]) && /8 free to sell, 1 reserved, 2 in cart/.test(labels[1]), labels.join(" | "));
  await page.waitForURL(`${B}/sell`);
  await page.reload();
  await banner.waitFor();
  await openCheckout();
  check("a reload keeps both, with the name", (await inCart("Mint")) === 3 && (await inCart("Mango")) === 2 && (await page.locator("#co-buyer").inputValue()) === "Juan");
  await page.screenshot({ path: __dirname + "/shots/reserve-sell-two.png" });
  await charge();
  const [first, ...more] = await sales();
  check("one sale, with every reservation it sells", more.length === 0 && first.rpc === "sell_reservations" && first.body.p.items.length === 2 && first.body.p.customer_name === "Juan" && [...first.body.p_reservations].sort().join() === [juanMint, juanMango].sort().join());
  const after = await Promise.all([juanMint, juanMango, anaMango].map(held));
  check("charging closes both as sold with that sale; Ana's stays",
    after.map((r) => r.is).join(", ") === "Juan 3 sold, JUAN 2 sold, Ana 1 active" && after[0].sale === "55555555-0000-4000-8000-0000000000aa" && after[1].sale === after[0].sale && after[2].sale === null, after.map((r) => r.is).join(", "));
  check("the cart is empty, and nothing is being sold from a reservation", (await inCart("Mint")) === 0 && (await inCart("Mango")) === 0 && (await banner.count()) === 0);
  await page.goto(`${B}/inventory/${MINT}`);
  check("the first product's pieces are free again on its page", /^Reserved 4 free to sell$/.test((await page.locator("#reservations .card__head").innerText()).replace(/\s+/g, " ")));

  // Another customer: the first one's pieces leave the cart and stay reserved.
  const juan2 = await reserve(MINT, "Juan", 3);
  const maria = await reserve(GRAPE, "Maria", 2);
  await sell(MINT, "Juan");
  await sell(GRAPE, "Maria");
  check("Sell for another customer takes the first one's pieces out", (await inCart("Mint")) === 0 && (await inCart("Grape")) === 2 && /Selling Maria's reservation .*Grape × 2/.test(await said()));
  check("the note says they stay reserved", await banner.getByText("Juan's pieces are out of the cart. They stay reserved.").isVisible());
  await openCheckout();
  check("with the new customer's name", (await page.locator("#co-buyer").inputValue()) === "Maria");
  await charge();
  check("only that customer's reservation closes", (await held(maria)).is === "Maria 2 sold" && (await held(juan2)).is === "Juan 3 active");

  // Fewer pieces than reserved: the rest stays reserved, and the cart says so.
  await sell(MINT, "Juan");
  await openCheckout();
  await page.locator("dialog[open]").getByRole("button", { name: "One less" }).click();
  check("fewer pieces: the cart says how many stay reserved", /1 more stays reserved/.test(await page.locator("dialog[open] .cart-line").innerText()) && /Mint × 2 of 3 The rest stays reserved/.test(await said()), await said());
  await page.locator(".age-check input").check();
  await page.fill("#co-buyer", "Ana");
  check("someone else's name: Charge waits and says why", /reserved for Juan\. Put that name back/.test(await why()) && (await page.locator("dialog[open] button.btn--money.btn--block").getAttribute("aria-disabled")) === "true", await why());
  await page.screenshot({ path: __dirname + "/shots/reserve-sell-fewer.png" });
  await page.fill("#co-buyer", " juan ");
  check("the same name typed another way is fine", (await why()) === "");
  await charge();
  check("the sale takes its 2 off the reservation; 1 stays reserved", (await sales()).at(-1).body.p.items[0].quantity === 2 && (await held(juan2)).is === "Juan 1 active");

  // Not now, and taking the product out: nothing is sold from the reservation.
  await sell(MINT, "Juan");
  await banner.getByRole("button", { name: "Not now" }).click();
  check("Not now takes the pieces out of the cart", (await inCart("Mint")) === 0 && (await banner.count()) === 0);
  await sell(MINT, "Juan");
  await tileOf("Mint").click();
  check("so does tapping the product", (await inCart("Mint")) === 0 && (await banner.count()) === 0);
  await page.getByRole("button", { name: "Undo" }).click();
  await banner.waitFor();
  check("Undo puts the reservation back in the sale", (await inCart("Mint")) === 1);
  await tileOf("Mint").click();
  await tileOf("Mint").click();
  await openCheckout();
  check("the product tapped in again is an ordinary piece, without the name", (await inCart("Mint")) === 1 && (await banner.count()) === 0 && (await page.locator("#co-buyer").inputValue()) === "");
  await charge();
  check("and sells without touching the reservation", (await sales()).at(-1).rpc === "complete_sale" && (await held(juan2)).is === "Juan 1 active");

  // A reseller's two flavours, reserved, go in one sale at reseller prices (SOP 20). Owner and manager.
  if (boss) {
    const zed = [await reserve(MANGO, "Zed Reseller", 5), await reserve(GRAPE, "Zed Reseller", 4)];
    await sell(MANGO, "Zed Reseller");
    await sell(GRAPE, "Zed Reseller");
    await openCheckout();
    await page.locator("#co-reseller").check();
    await page.fill(`#co-rp-${MANGO}`, "280");
    await charge();
    const deal = (await sales()).at(-1);
    check("a reseller's reservations close in one sale at reseller prices",
      deal.rpc === "sell_reservations" && deal.body.p.reseller === true && deal.body.p.items.map((i) => `${i.quantity}@${i.price_cents}`).join() === "5@28000,4@28000"
      && (await Promise.all(zed.map(held))).every((r) => / sold$/.test(r.is) && r.sale), JSON.stringify(deal.body.p.items));
  }
  check("closing is part of the sale, not a call of its own", !(await log()).some((l) => l.rpc === "close_reservation"));

  // Another phone reserves pieces that are in the cart here: the database refuses the sale, and Sell shows what is left.
  // 4 Mint on the shelf (the mock never takes any off), 1 held for Juan.
  await page.goto(SELL);
  await page.evaluate(() => { window.stillHere = true; }); // gone after a reload
  await tileOf("Mint").click();
  await openCheckout();
  const sheet = page.locator("dialog[open]");
  const words = async (at) => (await at.innerText()).replace(/\s+/g, " ").trim();
  const line = () => words(sheet.locator(".cart-line"));
  const oneMore = () => sheet.getByRole("button", { name: "One more" }).click();
  const oneLess = () => sheet.getByRole("button", { name: "One less" }).click();
  const chargeTap = () => sheet.locator("button.btn--money.btn--block").click();
  const notice = sheet.locator(".notice--danger");
  const sellAnyway = notice.getByRole("button", { name: "Sell anyway" });
  const now = async (...ids) => (await Promise.all(ids.map(held))).map((x) => x.is).join(", ");
  await oneMore();
  await oneMore();
  await page.fill("#co-buyer", "Pedro");
  await page.locator(".age-check input").check();
  check("3 of the 3 free Mint in the cart", /3 left/.test(await tileOf("Mint").innerText()) && (await inCart("Mint")) === 3 && /· no more free to sell \(1 reserved\)/.test(await line()) && (await notice.count()) === 0, await line());
  const maria2 = await reserve(MINT, "Maria", 2, { note: "Paid half", hold_until: inDays(3) });
  await chargeTap();
  await notice.getByText("Not charged.").waitFor();
  await tileOf("Mint").filter({ hasText: "1 left" }).waitFor(); // the fresh counts, a moment after the answer
  const told = await words(notice);
  const whose = told.replace("Not charged. Only 1 of XBLACK MAX Pods · Mint free to sell (3 reserved)", "").trim();
  check("reserved on another phone meanwhile: not charged, and why", told.startsWith("Not charged. Only 1 of XBLACK MAX Pods · Mint free to sell (3 reserved)"), told);
  check(boss ? "with whose they are, and Sell anyway" : "a cashier can't sell them anyway: nothing else is offered",
    boss ? /^Maria: 2 Mint reserved\. Sell anyway takes them all and cancels the reservation\. Hold until \w{3} \d+ \w{3}( \d{4})?\. “Paid half” Sell anyway$/.test(whose) : whose === "" && (await sellAnyway.count()) === 0, whose);
  check("the message is on the screen, above Charge", await notice.evaluate((el) => {
    const b = el.getBoundingClientRect(), pay = el.closest("dialog").querySelector("button.btn--money.btn--block").getBoundingClientRect();
    return b.top >= 0 && b.bottom <= pay.top && pay.bottom <= innerHeight && [b.top + 2, b.bottom - 2].every((y) => el.contains(document.elementFromPoint(b.x + b.width / 2, y)));
  }));
  check(`Sell (at ${new URL(SELL).pathname}) has fresh counts without a reload: the tile and the cart say what is left`, /Only 1 free to sell \(3 reserved\)/.test(await line())
    && page.url() === SELL && (await page.evaluate(() => window.stillHere === true)), `${page.url()} ${await line()}`);
  await page.screenshot({ path: __dirname + `/shots/reserve-refused-${ROLE}.png` });
  check("what was typed is still there", (await page.locator("#co-buyer").inputValue()) === "Pedro" && (await page.locator(".age-check input").isChecked()) && (await inCart("Mint")) === 3);
  await oneMore();
  if (boss) {
    check("one more: whose is next, up to what is on the shelf", (await inCart("Mint")) === 4 && /Juan: 1 Mint reserved\. Sell anyway takes it and cancels the reservation\./.test(await words(notice)), await words(notice));
    await oneMore();
    check("a fifth isn't on the shelf", (await inCart("Mint")) === 4 && /· last in stock Only 1 free to sell \(3 reserved\)/.test(await line()), await line());
    await oneLess();
  } else check("one more is refused here", (await inCart("Mint")) === 3);
  await oneLess();
  await oneLess();
  check("one less works down to what is left, and the refusal goes", (await inCart("Mint")) === 1 && /· no more free to sell \(3 reserved\)/.test(await line()) && (await notice.count()) === 0, await line());
  const before = (await sales()).length;
  await charge();
  const last = (await sales()).at(-1);
  check("then it sells: 1 Mint to Pedro, both reservations untouched", (await sales()).length === before + 1 && last.rpc === "complete_sale" && last.body.p.items[0].quantity === 1 && !("take_reserved" in last.body.p)
    && (await now(juan2, maria2)) === "Juan 1 active, Maria 2 active");
  // The last free piece reserved: nothing is left for this sale.
  await tileOf("Mint").click();
  await openCheckout();
  const ana = await reserve(MINT, "Ana", 1);
  await page.locator(".age-check input").check();
  await chargeTap();
  await notice.filter({ hasText: "None of XBLACK MAX Pods · Mint free to sell (4 reserved)" }).waitFor();
  await tileOf("Mint").filter({ hasText: "Reserved" }).waitFor();
  check("the last free one reserved: none left, on the tile and in the cart", /None free to sell \(4 reserved\)/.test(await line()), await line());
  await sheet.getByRole("button", { name: "Remove" }).click();
  check("taking it out empties the cart", await sheet.getByText("The cart is empty.").isVisible());
  await page.getByRole("button", { name: "Back to products" }).click();
  const grids = await page.locator(".register__shop .product-grid").evaluateAll((els) => els.map((g) => ({
    in: g.closest("details")?.querySelector("summary").textContent.trim() ?? "products",
    tiles: Object.fromEntries([...g.querySelectorAll(".product-tile")].map((t) => [t.querySelector(".product-tile__variant").textContent, t.querySelector(".product-tile__stock").textContent])),
  })));
  check("all of it reserved is not sold out: Mint stays among the products and its tile says Reserved; only Strawberry is under Sold out",
    grids.length === 2 && grids[0].in === "products" && grids[0].tiles.Mint === "Reserved" && !("Strawberry" in grids[0].tiles)
      && grids[1].in === "Sold out (1)" && JSON.stringify(grids[1].tiles) === '{"Strawberry":"Out"}' && (await tileOf("Mint").isVisible()), JSON.stringify(grids));

  // Sell anyway (owner and manager): a tap on the product says why and offers to add it, and Checkout says whose
  // reservation gives up how many before anything is sold.
  await tileOf("Mint").click({ force: true }); // forced: aria-disabled
  const toast = page.locator(".toast").last();
  await toast.waitFor();
  check(boss ? "a reserved product tapped: why, and Add anyway" : "a reserved product tapped: why, and no way to add it",
    (await words(toast)) === `None of XBLACK MAX Pods · Mint free to sell (4 reserved)${boss ? " Add anyway" : ""}` && (await inCart("Mint")) === 0, await words(toast));
  await page.screenshot({ path: __dirname + `/shots/reserve-tap-${ROLE}.png` });
  if (boss) {
    await toast.getByRole("button", { name: "Add anyway" }).click();
    await openCheckout();
    check("Checkout says whose it is before Charge is tapped", (await words(notice)) === "Reserved for someone else. Ana: 1 Mint reserved. Sell anyway takes it and cancels the reservation. Sell anyway", await words(notice));
    await oneMore();
    check("the newest reservation gives way first, and the rest of the next one stays", /Ana: 1 Mint reserved\. Sell anyway takes it .* Maria: 2 Mint reserved\. Sell anyway takes 1, 1 stays reserved\. Hold until .* Sell anyway$/.test(await words(notice)), await words(notice));
    const count = (await sales()).length;
    await page.locator(".age-check input").uncheck(); // ticked for the sale above that wasn't made
    await sellAnyway.click({ force: true });
    await page.waitForTimeout(300);
    check("Sell anyway waits for the ID check, like Charge", (await sellAnyway.getAttribute("aria-disabled")) === "true" && (await sales()).length === count && (await why()) !== "");
    await page.locator(".age-check input").check();
    // Meanwhile Ana's is cancelled on another phone, and Zoe reserves that piece.
    await rpc("close_reservation", { p_id: ana, p_sale: null });
    const zoe = await reserve(MINT, "Zoe", 1);
    await sellAnyway.click();
    await notice.filter({ hasText: "Zoe" }).waitFor();
    check("another customer's meanwhile: refused, nothing taken, and it says whose now", /^Not charged\. None of .* \(4 reserved\) Zoe: 1 Mint reserved\. .* Maria: 2 Mint reserved/.test(await words(notice)) && (await now(maria2, zoe)) === "Maria 2 active, Zoe 1 active", await words(notice));
    await page.setViewportSize({ width: 360, height: 640 });
    const fits = await notice.evaluate((el) => {
      const d = el.closest("dialog"), pay = d.querySelector("button.btn--money.btn--block").getBoundingClientRect();
      return { fits: el.getBoundingClientRect().bottom <= pay.top && pay.bottom <= innerHeight && d.querySelector(".sheet__body").clientHeight >= 100, wide: [document.documentElement, ...d.querySelectorAll(".sheet__body, .sheet__foot")].some((x) => x.scrollWidth > x.clientWidth + 1), body: d.querySelector(".sheet__body").clientHeight };
    });
    check("on a small phone: Charge and part of the form still show, no sideways scroll", fits.fits && !fits.wide, `form ${fits.body} px`);
    await page.screenshot({ path: __dirname + "/shots/reserve-anyway-small.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await sellAnyway.click();
    await page.getByText(/Sale #9 done/).waitFor();
    await page.getByRole("button", { name: "Next sale" }).click();
    const taken = (await sales()).at(-1);
    check("Sell anyway: sold, with the pieces it showed", taken.rpc === "complete_sale" && taken.body.p.items[0].quantity === 2 && JSON.stringify(taken.body.p.take_reserved) === JSON.stringify({ [zoe]: 1, [maria2]: 1 }), JSON.stringify(taken.body.p.take_reserved));
    check("Zoe's is cancelled (not sold), 1 of Maria's stays", (await now(zoe, maria2, juan2)) === "Zoe 1 cancelled, Maria 1 active, Juan 1 active" && (await held(zoe)).sale === null, await now(zoe, maria2, juan2));

    // One past its Hold until day gives way before newer ones. 4 on the shelf: Juan's 1, Maria's 1, Lito's 1, Nena's 1.
    const lito = await reserve(MINT, "Lito", 1, { hold_until: inDays(-2) });
    const nena = await reserve(MINT, "Nena", 1);
    await page.goto(SELL);
    await tileOf("Mint").filter({ hasText: "Reserved" }).click({ force: true });
    await page.getByRole("button", { name: "Add anyway" }).click();
    await openCheckout();
    check("one past its Hold until day gives way first", /^Reserved for someone else\. Lito: 1 Mint reserved\. Sell anyway takes it and cancels the reservation\. Hold until .* \(past\)\. Sell anyway$/.test(await words(notice)), await words(notice));
    await page.locator(".age-check input").check();
    await sellAnyway.click();
    await page.getByText(/Sale #9 done/).waitFor();
    await page.getByRole("button", { name: "Next sale" }).click();
    check("only that one is cancelled", (await now(lito, nena, maria2, juan2)) === "Lito 1 cancelled, Nena 1 active, Maria 1 active, Juan 1 active", await now(lito, nena, maria2, juan2));

    // Together with a customer's own reservation: Juan's 1, the free one, and one of Nena's.
    await sell(MINT, "Juan");
    await openCheckout();
    await oneMore();
    check("a customer's own reservation and the free piece need no one else's", (await inCart("Mint")) === 2 && (await notice.count()) === 0);
    await oneMore();
    check("one more would be Nena's", /^Reserved for someone else\. Nena: 1 Mint/.test(await words(notice)), await words(notice));
    await page.locator(".age-check input").check();
    await sellAnyway.click();
    await page.getByText(/Sale #9 done/).waitFor();
    await page.getByRole("button", { name: "Next sale" }).click();
    const both = (await sales()).at(-1);
    check("both in one sale: Juan's sold, Nena's cancelled", both.rpc === "sell_reservations" && both.body.p_reservations.join() === juan2 && JSON.stringify(both.body.p.take_reserved) === JSON.stringify({ [nena]: 1 })
      && (await now(juan2, nena, maria2)) === "Juan 1 sold, Nena 1 cancelled, Maria 1 active", await now(juan2, nena, maria2));
  }
  if (ROLE !== "owner") {
    check("no page errors", errors.length === 0, errors.join("; "));
    await browser.close();
    return;
  }

  // ── Payouts (Money)
  await page.goto(`${B}/sales/pnl`);
  await page.locator("#distributions").waitFor();
  await page.getByRole("button", { name: "Record a payout" }).click();
  await page.fill("#rel-amount", "300");
  check("the payout form splits it 2 : 1", /Owner gets ₱200, manager ₱100/.test(await page.locator("form[aria-label='Record a payout'] .field__hint").first().innerText()));
  await page.fill("#rel-note", "Batch 1 profit");
  await page.locator("form[aria-label='Record a payout'] button[type=submit]").click();
  await page.waitForURL(/released=1/, { waitUntil: "commit" });
  await page.getByText("Payout recorded.").waitFor();
  check("payout recorded and listed", /₱300/.test(await page.locator("#distributions").innerText()) && /Batch 1 profit/.test(await page.locator("#distributions").innerText()));
  await page.getByRole("button", { name: "Undo this payout" }).click();
  await page.waitForURL(/released=undone/, { waitUntil: "commit" });
  check("a payout can be undone", (await page.getByText("Nothing paid out yet.").count()) === 1);

  // ── Fixing stock changes
  await page.goto(`${B}/inventory/${MINT}`);
  await page.getByRole("button", { name: "Fix" }).first().click();
  await page.locator(".stock-fix input[name=qty]").fill("18");
  await page.getByRole("button", { name: "Save fix" }).click();
  await page.waitForTimeout(2500);
  console.log("AFTER SAVE", page.url(), (await page.locator(".stock-fix").innerText({ timeout: 500 }).catch(() => "none")).replace(/\s+/g, " "));
  await page.waitForURL(/fixed=edited/, { waitUntil: "commit" });
  let l = await log();
  check("edit a restock's pieces", l.some((x) => x.rpc === "edit_stock_change" && x.body.p_qty === 18));
  await page.getByRole("button", { name: "Fix" }).first().click();
  await page.getByRole("button", { name: "Remove it" }).click();
  await page.waitForURL(/fixed=removed/, { waitUntil: "commit" });
  l = await log();
  check("remove a stock change", l.some((x) => x.rpc === "remove_stock_change"));
  await page.goto(`${B}/inventory/${MINT}`);
  const histRows = await page.locator('section[aria-labelledby="history-t"] li').count();
  check("sales have no Fix button (3 entries, 2 fixable)", histRows === 3 && (await page.getByRole("button", { name: "Fix" }).count()) === 2, String(histRows));
  check("no page errors", errors.length === 0, errors.join("; "));
  await browser.close();
})();
