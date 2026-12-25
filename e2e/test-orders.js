// End-to-end: an order from ordering to Arrived. Mock: mock-restock.js with ORDER=1 (Batch 2 ordered 3 days ago from
// Vape Hub: 10 Mint + 6 Strawberry at ₱210, ₱200 shipping = ₱3,560; ₱1,000 down with the owner's money, to be paid back).
// Owner or manager (ROLE): Stock → Batches, the order's page (payments, Arrived, back on the way, remove), Stock → Next
// batch (pieces on the way, days to arrive), Reports → Balance and Money (stock on the way, owed to suppliers, the owner's
// downpayment to be paid back: the owner marks it kept in), the order form's Paid from and pay-back tick, and a delivery
// received with nothing paid.
// Moving pick-up payments when the day it arrived changes: back on the way keeps their days and says so; Arrived on a
// later day, or the day edited on the batch page or (owner) on its report, offers Move or Keep the day.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const DIR = __dirname;
const ROLE = process.env.ROLE || "owner";
const ORDER = "bbbbbbbb-0000-4000-8000-0000000000f2";
const MINT_LINE = "0c0c0c0c-0000-4000-8000-000000000001";
const state = async () => await (await fetch("http://127.0.0.1:54321/__log")).json();
const last = async (rpc) => (await state()).log.filter((l) => l.rpc === rpc).at(-1)?.body;
const txt = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const noScroll = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1));

  // Stock → Batches: the order on the way and what is still to pay.
  await page.goto(`${B}/restock?view=batches`);
  const row = txt(await page.locator(`a[href="/restock/batches/${ORDER}"]`).innerText());
  check("batches: the order is on the way, with its pieces, cost and what is still to pay",
    /Batch 2 · Vape Hub/.test(row) && /On the way/.test(row) && /16 pcs · ₱3,560 · ₱2,560 to pay/.test(row), row);
  const kpis = txt((await page.locator(".kpi").allInnerTexts()).join(" | "));
  check("batches: what is owed to suppliers", /To pay suppliers ₱2,560/i.test(kpis), kpis);

  // Reports → Balance: stock on the way and owed to suppliers; Money holds the second back.
  await page.goto(`${B}/sales/pnl?view=balance`);
  await page.locator("#bs-t").waitFor();
  const bs = txt(await page.locator("#bs-t").locator("xpath=../..").innerText());
  const assets = /Total assets ₱([\d,]+)/.exec(bs)?.[1];
  const owedSide = /Owed \+ owners' share ₱([\d,]+)/.exec(bs)?.[1];
  check("balance: stock on the way and owed to suppliers, and it still adds up",
    /Stock on the way ordered, not arrived yet, at cost ₱3,560/.test(bs) && /Owed to suppliers ordered or received, not paid yet ₱2,560/.test(bs) && !!assets && assets === owedSide,
    bs.slice(0, 400));
  const sup = txt(await page.locator("#suppliers").innerText());
  check("balance: orders and suppliers list the order", /Batch 2 On the way/.test(sup) && /costs ₱3,560 · paid ₱1,000/.test(sup) && /₱2,560 owed/.test(sup), sup.slice(0, 200));
  const cap = txt(await page.locator("#capital").innerText());
  check("balance: the owner's downpayment is to be paid back: owed to the owner ₱1,000, owner capital ₱4,800",
    /₱1,000 owner's money for Batch 2 ?To be paid back/.test(cap) && /kept in ₱4,800 · owed ₱1,000/.test(cap)
      && /Owed to the owner owner money to be paid back ₱1,000/.test(bs) && /Owner capital kept in the shop ₱4,800/.test(bs), `${cap.slice(0, 200)} | ${bs.slice(0, 400)}`);
  check("balance: no sideways scroll", await noScroll());
  if (ROLE === "owner") {
    // The owner keeps it in the shop instead: owner capital ₱5,800, nothing owed to the owner.
    await page.locator("#capital").getByRole("button", { name: "Mark kept in" }).click();
    await page.waitForURL(/capital=marked/, { waitUntil: "commit" });
    await page.getByText("Saved: owner money marked.").waitFor();
    const mark = (await state()).log.filter((l) => l.rpc === "set_owner_money_mark").at(-1)?.body;
    const bs2 = txt(await page.locator("#bs-t").locator("xpath=../..").innerText());
    const cap2 = txt(await page.locator("#capital").innerText());
    check("owner marks the downpayment kept in: owner capital ₱5,800, nothing owed to the owner, and it still adds up",
      mark?.p_kind === "batch_payment" && mark?.p_pay_back === false && /₱1,000 owner's money for Batch 2 ?Kept in/.test(cap2) && /kept in ₱5,800 · owed ₱0/.test(cap2)
        && /Owner capital kept in the shop ₱5,800/.test(bs2) && !/Owed to the owner/.test(bs2)
        && /Total assets ₱([\d,]+)/.exec(bs2)?.[1] === /Owed \+ owners' share ₱([\d,]+)/.exec(bs2)?.[1]
        && (await page.locator("#capital").getByRole("button", { name: "Mark to be paid back" }).count()) === 1, `${JSON.stringify(mark)} | ${cap2.slice(0, 200)}`);
  } else {
    check("manager: no Mark button; only the owner marks owner money", (await page.locator("#capital").getByRole("button", { name: /^Mark/ }).count()) === 0
      && /Only the owner records owner money and marks it to be paid back or kept in\./.test(cap));
  }
  await page.goto(`${B}/sales/pnl`);
  const dist = txt(await page.locator("#distributions").innerText());
  check("money: what is owed to suppliers is held back from Can pay out", /Owed to suppliers orders and deliveries not paid yet \(₱2,560\)/.test(dist)
    && /Cash on hand .* ₱2,186 .*Can pay out .* ₱0/.test(dist), dist.slice(0, 400));

  // Next batch: the pieces on the way under the plan's card; in the products' fold they count as in stock.
  await page.goto(`${B}/restock`);
  const coming = txt(await page.locator('section[aria-labelledby="coming-t"]').innerText());
  check("next batch: the pieces on the way, 1 order, and what to do when it comes",
    /^On the way 1 Batch 2 · Vape Hub On the way .* 16 pcs Open it and tap Arrived when it comes in: its pieces go on the shelf\.$/i.test(coming), coming);
  await page.locator("#stock-by-product > summary").click();
  check("next batch: Stock by product says the pieces on the way count as in stock", /Pieces on the way count as in stock\./.test(txt(await page.locator("#stock-by-product").innerText())));
  const mint = txt(await page.locator('a[href$="0000000010"]').innerText());
  check("next batch: Mint has 10 on the way", /10 on the way/.test(mint), mint);
  check("next batch: the order is listed, with when it was ordered", /Batch 2 · Vape Hub On the way Ordered .* · 3 days ago/.test(coming), coming);
  check("next batch: no order has arrived yet, so it says how the days to arrive get measured", (await page.getByText(/the days in between show here/).count()) === 1);

  // The order's page: payments.
  await page.goto(`${B}/restock/batches/${ORDER}`);
  const main = txt(await page.locator("main").innerText());
  check("order page: on the way, ordered 3 days ago, what was ordered", /On the way Ordered .* \(3 days ago\) · Vape Hub/.test(main) && /Ordered 16 pcs/.test(main) && /XBLACK MAX Pods · Mint ₱210(\.00)? each 10 pcs/.test(main), main.slice(0, 300));
  check("order page: no sales figures yet", (await page.locator(".kpi").count()) === 0);
  let pay = txt(await page.locator("#payments").innerText());
  check("order page: the downpayment, whose money, and what is still to pay", /Owner's money/.test(pay) && /₱1,000/.test(pay) && /₱2,560 still to pay \(on pick-up, or before\)/.test(pay), pay.slice(0, 260));
  await page.screenshot({ path: `${DIR}/shots/order-page.png`, fullPage: true });
  check("order page: no sideways scroll", await noScroll());
  await page.getByRole("button", { name: "Record a payment" }).click();
  const f = page.locator("form[aria-label='Record a payment']");
  check("a new payment starts at what is still owed", (await f.locator("input[name=amount]").inputValue()) === "2560.00" || (await f.locator("input[name=amount]").inputValue()) === "2560");
  await f.locator("input[name=amount]").fill("3000");
  await f.getByRole("button", { name: "Save payment" }).click();
  await page.getByText("Only ₱2,560.00 is still to pay for Batch 2").waitFor();
  check("a payment can't be more than is owed", true);
  await f.locator("input[name=amount]").fill("1000");
  await f.locator("input[name=note]").fill("GCash 0917");
  await f.getByRole("button", { name: "Save payment" }).click();
  await page.waitForURL(/paid=added/, { waitUntil: "commit" });
  await page.getByText("Payment saved.").waitFor();
  const ap = await last("add_batch_payment");
  check("payment sent: amount, company fund, today, note", ap?.p_batch === ORDER && ap?.p?.amount_cents === 100000 && ap?.p?.source === "company" && /^\d{4}-\d{2}-\d{2}$/.test(ap?.p?.paid_on) && ap?.p?.note === "GCash 0917", JSON.stringify(ap));
  pay = txt(await page.locator("#payments").innerText());
  check("₱1,560 left to pay", /₱1,560 still to pay/.test(pay), pay.slice(0, 260));
  await page.getByRole("button", { name: /^Edit Company fund payment/ }).click();
  const e = page.locator("form[aria-label='Edit payment']");
  await e.locator("input[name=amount]").fill("500");
  if (ROLE !== "owner") {
    // Only the owner changes a payment to an investment; a manager switches between the company fund and the owner's money.
    await e.getByRole("radio", { name: "Investment" }).click();
    await e.getByRole("button", { name: "Save changes" }).click();
    await e.getByText("Only the owner decides whether the owner's money is paid back").waitFor();
    check("manager: a company payment can't be changed to an investment (only the owner)", true);
  }
  const editTo = ROLE === "owner" ? "Investment" : "Owner's money";
  await e.getByRole("radio", { name: editTo }).click();
  await e.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/paid=edited/, { waitUntil: "commit" });
  await page.getByText("Payment updated.").waitFor();
  const up = await last("update_batch_payment");
  check("payment edited: amount and whose money", up?.p?.amount_cents === 50000 && up?.p?.source === (ROLE === "owner" ? "investment" : "owner"), JSON.stringify(up));
  await page.getByRole("button", { name: new RegExp(`^Remove ${editTo} payment of 500\\b`) }).click();
  await page.waitForURL(/paid=removed/, { waitUntil: "commit" });
  await page.getByText("Payment removed.").waitFor();
  check("payment removed", /₱2,560 still to pay/.test(txt(await page.locator("#payments").innerText())));

  // Arrived: 2 Mint short, ₱500 paid on pick-up with an investment.
  await page.getByRole("button", { name: "Arrived" }).click();
  const a = page.locator("form[aria-label='Batch 2 arrived']");
  await a.getByLabel("Pieces of XBLACK MAX Pods · Mint that came").fill("8");
  check("Arrived: what is still owed drops by the pieces that didn't come (2 × ₱210)", /₱2,140/.test(txt(await a.innerText())), txt(await a.innerText()).slice(0, 400));
  await a.getByRole("radio", { name: "Paid part" }).click();
  await a.locator("#arr-pay-amount").fill("500");
  await a.getByRole("radio", { name: "Investment" }).click();
  check("Arrived: what stays owed after paying part", /₱1,640 stays owed to the supplier/.test(txt(await a.innerText())), txt(await a.innerText()).slice(0, 500));
  await page.screenshot({ path: `${DIR}/shots/order-arrived-form.png`, fullPage: true });
  await a.getByRole("button", { name: "Put 14 pcs on the shelf" }).click();
  await page.waitForURL(/arrived=1/, { waitUntil: "commit" });
  const ab = await last("arrive_batch");
  check("Arrived sent: today, the pieces that came per line, the pick-up payment",
    ab?.p_batch === ORDER && /^\d{4}-\d{2}-\d{2}$/.test(ab?.p?.received_on) && ab?.p?.items?.find((i) => i.line_id === MINT_LINE)?.qty === 8
      && ab?.p?.payment?.amount_cents === 50000 && ab?.p?.payment?.source === "investment", JSON.stringify(ab));
  await page.getByText("Batch 2 arrived: 14 pcs on the shelf.").waitFor();
  check("arrived notice says what is still owed", /₱1,640 is still owed to the supplier/.test(txt(await page.locator(".notice").first().innerText())));
  check("arrived page: ordered 3 days before it arrived", /ordered .*, 3 days to arrive/.test(txt(await page.locator("main").innerText())));
  const st = await state();
  check("the pieces that came are on the shelf", st.products[0].on_hand === 4 + 8 && st.products[6].on_hand === 0 + 6, `${st.products[0].on_hand} / ${st.products[6].on_hand}`);

  // Next batch now knows how long that order took.
  await page.goto(`${B}/restock`);
  check("next batch: the days the order took to arrive", (await page.getByText(/Batch 2 took 3 days/).count()) === 1);
  // The pace rule may sit in a folded section: open it first.
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await page.getByRole("button", { name: "Use 3 days for delivery" }).click();
  await page.waitForURL(/plan=saved/, { waitUntil: "commit" });
  const sp = await last("set_restock_plan");
  check("one tap uses it as the delivery time (buffer and cover kept)", sp?.p_lead_days === 3 && sp?.p_buffer_days === 3 && sp?.p_cover_days === 14, JSON.stringify(sp));

  // Back on the way (tapped Arrived by mistake), then removed as cancelled once its payments are gone.
  await page.goto(`${B}/restock/batches/${ORDER}`);
  await page.getByRole("button", { name: "Not here yet? Put it back on the way" }).click();
  await page.getByRole("button", { name: "Put back on the way" }).click();
  await page.waitForURL(/back=1/, { waitUntil: "commit" });
  await page.getByText("Batch 2 is back on the way.").waitFor();
  check("back on the way: its pieces are off the shelf", (await state()).products[0].on_hand === 4 && (await page.getByRole("button", { name: "Arrived" }).count()) === 1);

  // Pick-up payments when the day it arrived changes.
  const iso = (k) => new Date(Date.now() + 8 * 3600000 - k * 86400000).toISOString().slice(0, 10);
  const dm = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const today = iso(0), yesterday = iso(1), twoAgo = iso(2);
  const updates = async () => (await state()).log.filter((l) => l.rpc === "update_batch_payment").length;
  const mine = async () => (await state()).payments.filter((p) => p.batch_id === ORDER);
  const backNotice = async () => txt(await page.locator(".notice", { hasText: "is back on the way" }).innerText());
  check("back on the way: the link keeps the day it had arrived", new URL(page.url()).searchParams.get("was") === today, page.url());
  let back = await backNotice();
  check("back on the way: payments dated the day it arrived stay on that day",
    back.includes(`Payments dated ${dm(today)} stay on that day. If you paid on pick-up, change their day when it arrives again.`), back);

  // Arrived two days ago, ₱100 paid on pick-up: nothing is dated between the order day and then, so nothing to move.
  await page.getByRole("button", { name: "Arrived" }).click();
  let arr = page.locator("form[aria-label='Batch 2 arrived']");
  await arr.getByLabel("Arrived on").fill(twoAgo);
  await arr.getByRole("radio", { name: "Paid part" }).click();
  await arr.locator("#arr-pay-amount").fill("100");
  await arr.getByRole("button", { name: "Put 14 pcs on the shelf" }).click();
  await page.waitForURL(/arrived=1/, { waitUntil: "commit" });
  await page.getByText("Batch 2 arrived: 14 pcs on the shelf.").waitFor();
  const ab2 = await last("arrive_batch");
  check("Arrived on an earlier day, with a pick-up payment", ab2?.p?.received_on === twoAgo && ab2?.p?.payment?.amount_cents === 10000 && ab2?.p?.payment?.source === "company", JSON.stringify(ab2?.p));
  check("Arrived with no payment dated after the order day and before it: nothing to move",
    !new URL(page.url()).searchParams.has("move") && (await page.locator("#move").count()) === 0, page.url());

  // Put back on the way again: its ₱100 pick-up payment stays dated two days ago.
  await page.getByRole("button", { name: "Not here yet? Put it back on the way" }).click();
  await page.getByRole("button", { name: "Put back on the way" }).click();
  await page.waitForURL(new RegExp(`was=${twoAgo}`), { waitUntil: "commit" });
  await page.getByText("Batch 2 is back on the way.").waitFor();
  back = await backNotice();
  check("back on the way again: says the pick-up payment's day stays", back.includes(`Payments dated ${dm(twoAgo)} stay on that day.`), back);
  check("back on the way: the payment kept its day", (await mine()).some((p) => p.amount_cents === 10000 && p.paid_on === twoAgo));

  // Arrived today, nothing paid now: offers to move the ₱100 dated two days ago to today.
  let before = await updates();
  await page.getByRole("button", { name: "Arrived" }).click();
  arr = page.locator("form[aria-label='Batch 2 arrived']");
  await arr.getByRole("radio", { name: "Nothing now" }).click();
  await arr.getByRole("button", { name: "Put 14 pcs on the shelf" }).click();
  await page.waitForURL(/move=/, { waitUntil: "commit" });
  check("Arrived on a later day: the link names the old day and the new one", new URL(page.url()).searchParams.get("move") === `${twoAgo}:${today}`, page.url());
  let mv = page.locator("#move");
  await mv.waitFor();
  let offer = txt(await mv.innerText());
  check("the offer: the payment, the day it is dated and the new day",
    offer.includes(`1 payment of ₱100 is dated ${dm(twoAgo)}.`) && offer.includes(`Paid on pick-up? Move it to ${dm(today)}.`), offer);
  check("the offer: Move and Keep the day", (await mv.getByRole("button", { name: `Move to ${dm(today)}` }).count()) === 1 && (await mv.getByRole("link", { name: "Keep the day" }).count()) === 1);
  check("the offer comes right after the arrived notice", await page.evaluate(() => document.querySelector(".notice + #move") !== null));
  await page.screenshot({ path: `${DIR}/shots/order-move-payments.png`, fullPage: true });
  check("the offer: no sideways scroll", await noScroll());
  const moveUrl = page.url();
  await mv.getByRole("link", { name: "Keep the day" }).click();
  await page.waitForURL((u) => !u.searchParams.has("move"), { waitUntil: "commit" });
  await page.locator("#move").waitFor({ state: "detached" });
  check("Keep the day: the offer goes and the payment keeps its day",
    (await updates()) === before && (await mine()).some((p) => p.amount_cents === 10000 && p.paid_on === twoAgo)
      && new URL(page.url()).searchParams.get("arrived") === "1", page.url());
  await page.goto(moveUrl);
  await page.locator("#move").getByRole("button", { name: `Move to ${dm(today)}` }).click();
  await page.waitForURL(/paid=moved/, { waitUntil: "commit" });
  await page.getByText("Payments moved to the arrival day.").waitFor();
  const hundred = (await mine()).find((p) => p.amount_cents === 10000);
  const mvd = await last("update_batch_payment");
  check("Move: the same payment, amount, whose money and note, on the day it arrived",
    (await updates()) === before + 1 && mvd?.p_id === hundred?.id && mvd?.p?.amount_cents === 10000 && mvd?.p?.source === "company"
      && mvd?.p?.paid_on === today && mvd?.p?.note === "" && hundred?.paid_on === today, JSON.stringify(mvd));
  check("Move: the payments list shows the new day", txt(await page.locator("#payments").innerText()).includes(dm(today)) && (await page.locator("#move").count()) === 0);
  await page.goto(moveUrl);
  await page.getByText("Batch 2 arrived: 14 pcs on the shelf.").waitFor();
  check("an old move link offers nothing once the payment moved", (await page.locator("#move").count()) === 0);

  // The day it arrived edited on the batch page: today's two payments (₱500 + ₱100) can move to yesterday.
  before = await updates();
  await page.goto(`${B}/restock/batches/${ORDER}`);
  await page.getByRole("button", { name: "Edit supplier, dates or note" }).click();
  const det = page.locator("form[aria-label='Edit batch details']");
  await det.getByLabel("Arrived on").fill(yesterday);
  await det.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/details=saved/, { waitUntil: "commit" });
  check("a date edit on the batch page: the link names the old day and the new one", new URL(page.url()).searchParams.get("move") === `${today}:${yesterday}`, page.url());
  mv = page.locator("#move");
  await mv.waitFor();
  offer = txt(await mv.innerText());
  check("the offer for two payments", offer.includes(`2 payments, ₱600 in all, are dated ${dm(today)}.`) && offer.includes(`Paid on pick-up? Move them to ${dm(yesterday)}.`), offer);
  await mv.getByRole("button", { name: `Move to ${dm(yesterday)}` }).click();
  await page.waitForURL(/paid=moved/, { waitUntil: "commit" });
  await page.getByText("Payments moved to the arrival day.").waitFor();
  check("Move: both payments now dated yesterday, the downpayment kept its order day",
    (await updates()) === before + 2 && (await mine()).filter((p) => p.paid_on === yesterday).length === 2
      && (await mine()).some((p) => p.amount_cents === 100000 && p.paid_on === iso(3)), JSON.stringify(await mine()));

  if (ROLE === "owner") {
    // The day it arrived changed on its report: the report points to the batch page, which offers the move.
    await page.goto(`${B}/sales/report?batch=${ORDER}`);
    await page.getByRole("button", { name: "Change the date Batch 2 arrived" }).click();
    await page.getByLabel("Arrived on").fill(today);
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL(/date=saved/, { waitUntil: "commit" });
    await page.getByText(/Batch 2 now arrived on/).waitFor();
    check("report: the date edit names the old day and the new one", new URL(page.url()).searchParams.get("move") === `${yesterday}:${today}`, page.url());
    const hint = page.getByRole("link", { name: "Check the payments' day on the batch page" });
    const hintText = txt(await hint.locator("xpath=..").innerText());
    check("report: says the payments stay on the old day and links to the batch page",
      hintText.includes(`Payments dated ${dm(yesterday)} stay on that day. Paid on pick-up? Check the payments' day on the batch page`), hintText);
    await hint.click();
    await page.waitForURL(/\/restock\/batches\//, { waitUntil: "commit" });
    mv = page.locator("#move");
    await mv.waitFor();
    offer = txt(await mv.innerText());
    check("report link: the batch page offers the move", offer.includes(`2 payments, ₱600 in all, are dated ${dm(yesterday)}.`) && offer.includes(`Move them to ${dm(today)}.`), offer);
    await mv.getByRole("link", { name: "Keep the day" }).click();
    await page.locator("#move").waitFor({ state: "detached" });
    check("report link: Keep the day leaves them", (await mine()).filter((p) => p.paid_on === yesterday).length === 2);
  }

  // Back on the way once more, for the cancelled order below.
  await page.goto(`${B}/restock/batches/${ORDER}`);
  await page.getByRole("button", { name: "Not here yet? Put it back on the way" }).click();
  await page.getByRole("button", { name: "Put back on the way" }).click();
  await page.waitForURL(/back=1/, { waitUntil: "commit" });
  await page.getByText("Batch 2 is back on the way.").waitFor();
  await page.getByRole("button", { name: "Order cancelled? Remove it" }).click();
  check("an order with money paid on it can't be removed yet", await page.getByRole("button", { name: "Remove Batch 2" }).isDisabled()
    && /is paid on Batch 2. If the supplier gave it back, remove the payments above first./.test(txt(await page.locator("form[aria-label='Remove Batch 2']").innerText())));
  // Three payments by now: the owner's downpayment, the investment and the company fund on pick-up.
  for (let k = 0; k < 3; k++) {
    await page.locator("#payments").getByRole("button", { name: /^Remove / }).first().click();
    await page.waitForURL(/paid=removed/, { waitUntil: "commit" });
    await page.getByText("Payment removed.").waitFor();
    await page.goto(`${B}/restock/batches/${ORDER}`);
  }
  await page.getByRole("button", { name: "Order cancelled? Remove it" }).click();
  await page.getByRole("button", { name: "Remove Batch 2" }).click();
  await page.waitForURL(/order=removed/, { waitUntil: "commit" });
  await page.getByText("Order removed.").waitFor();
  check("a cancelled order is removed", !(await state()).batches.some((b) => b.id === ORDER));

  // A delivery already here, not paid yet.
  await page.goto(`${B}/restock/receive`);
  await page.getByLabel("Pieces of XBLACK MAX Pods · Mint").fill("2");
  await page.getByRole("radio", { name: "Not paid yet" }).click();
  check("receive: nothing paid means all of it is owed", /₱420 stays owed to the supplier/.test(txt(await page.locator('section[aria-labelledby="pay-t"]').innerText())));
  await page.getByRole("button", { name: "Receive batch" }).last().click();
  await page.waitForURL(/received=1/, { waitUntil: "commit" });
  const rb = await last("receive_batch");
  check("receive sent with nothing paid", rb?.p?.payment?.amount_cents === 0, JSON.stringify(rb?.p?.payment));
  check("the delivery's page says what is still to pay", /₱420 still to pay/.test(txt(await page.locator("#payments").innerText())));

  // An order with a piece that has no cost: what is owed isn't known, so Arrived asks for the amount paid.
  await page.goto(`${B}/restock/order`);
  // How it was paid: the company fund says where it was paid from; the owner's money is to be paid back unless the owner
  // unticks it (a manager sees it, read only).
  const paySec = page.locator('section[aria-labelledby="pay-t"]');
  const from = paySec.getByRole("radiogroup", { name: "Paid from" });
  check("order form: Company fund, Paid from Cash · GCash · Maya · Bank (Cash picked)",
    (await paySec.getByRole("radio", { name: "Company fund" }).getAttribute("aria-checked")) === "true"
      && (await from.getByRole("radio").allInnerTexts()).join(" · ") === "Cash · GCash · Maya · Bank"
      && (await from.getByRole("radio", { name: "Cash", exact: true }).getAttribute("aria-checked")) === "true");
  await paySec.getByRole("radio", { name: "Owner's money" }).click();
  const payText = txt(await paySec.innerText());
  check(ROLE === "owner" ? "order form: Owner's money has the tick To be paid back to the owner, ticked; no Paid from"
                         : "order form (manager): Owner's money says it is to be paid back and the owner can change it; no tick, no Paid from",
    (ROLE === "owner"
      ? await paySec.getByRole("checkbox", { name: /To be paid back to the owner/ }).isChecked() && /Owed to the owner: paid back before any profit payout\./.test(payText)
      : (await paySec.getByRole("checkbox").count()) === 0 && /To be paid back to the owner \(the owner can change this on Reports → Balance\)\./.test(payText))
      && (await paySec.getByRole("radiogroup", { name: "Paid from" }).count()) === 0, payText.slice(0, 400));
  await paySec.getByRole("radio", { name: "Investment" }).click();
  check("order form: an investment is kept in the shop", /Counts as owner capital: kept in the shop, not paid back\./.test(txt(await paySec.innerText())));
  await paySec.getByRole("radio", { name: "Company fund" }).click();
  await page.getByLabel("Pieces of XBLACK MAX Pods · Mango").fill("3");
  await page.getByLabel("Cost per piece of XBLACK MAX Pods · Mango").fill("");
  await page.getByRole("radio", { name: "Cash on pick-up" }).click();
  await page.getByRole("button", { name: "Save order" }).click();
  await page.waitForURL(/ordered=1/, { waitUntil: "commit" });
  check("an order with no cost says what is still to pay isn't known",
    /A line has no cost per piece, so what is still to pay isn't known/.test(txt(await page.locator("#payments").innerText()))
      && (await page.getByRole("button", { name: "Record a payment" }).count()) === 1);
  await page.getByRole("button", { name: "Arrived" }).click();
  const a2 = page.locator("form[aria-label$=' arrived']");
  check("Arrived doesn't offer Paid the rest when a piece has no cost, and asks for the amount",
    (await a2.getByRole("radio", { name: "Paid the rest" }).count()) === 0 && (await a2.getByRole("radio", { name: "Paid part" }).getAttribute("aria-checked")) === "true"
      && (await a2.locator("#arr-pay-amount").count()) === 1);
  await page.screenshot({ path: `${DIR}/shots/order-arrived-nocost.png`, fullPage: true });

  check("no page errors", errors.length === 0, errors.join("; "));
  check("no unhandled calls", !(await state()).log.some((l) => l.unhandled), JSON.stringify((await state()).log.filter((l) => l.unhandled)));
  await browser.close();
  console.log(r.join("\n"));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
