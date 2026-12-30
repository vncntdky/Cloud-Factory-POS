// End-to-end: Sales → Money, and the books under Sales → Reports (Profit & loss, Cash flow, Balance, Profit by batch).
// ROLE=owner|manager.
// On top, the two figures Home has too: Can pay out (home_today's payout, worked out by the mock from its own books) and
// Cash on hand. Payouts shows the sum behind the first (cash, less tax, suppliers and the next batch) and what the app
// allows until money is set aside for that batch. Money set aside for the next batch says what the plan asks for: the mock's
// state A plan is short, so at least Batch 4's Minimum (₱6,809.50); PLAN=otw (mock and suite): Batch 4 is on the way, so
// Batch 5's Minimum (₱2,216); PLAN=ahead: Batch 5's Suggested (₱6,922.25), above its Minimum (₱2,461). PLAN=nomoney: no plan
// to set money aside for, so ₱1,898 can be paid out: the form starts there, the app refuses more (a new payout or a change
// to it, with the Amount box marked), the payout is undone.
// Where the money is: the register (₱1,586), GCash (₱600 received, not counted yet), Maya and Bank unused. The owner
// puts in ₱1,000 to be paid back (Owed to the owner, Can pay out ₱0), pays it back, counts GCash (opening, short, over),
// moves ₱500 to cash with a ₱10 fee, counts the register, then undoes the move and the counts: back where it started.
// A manager moves to cash and counts the register, never GCash, and records no pay-back.
// OWED=1 RESERVE_DUE=1 (mock and suite): ₱1,244 of Batch 1 was the owner's money, to be paid back, and Money asks for
// the next batch's money first: nothing can be paid out, nothing can be paid back yet and why; the owner sets ₱1,000
// aside, pays the ₱1,244 back (the app allows ₱898), can't then mark it kept in (more paid back than lent), undoes the
// pay-back and marks it kept in instead; a payout made then can't grow once that money is to be paid back again.
// Who owes the shop, and how late, is on Owed: test-home.js, LATE=1.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const DIR = __dirname;
const ROLE = process.env.ROLE || "owner";
const PLAN = process.env.PLAN || "";
// What the plan asks to set aside (home_today's reserve_for), and the batches a payout waits for.
const W = {
  "": { line: "Batch 4: at least its Minimum, ₱6,810", start: "6810", pick: "Batch 4 Minimum · ₱6,810", more: "₱4,912", kept: "Batch 4 (next) its Minimum cost (₱6,810)", first: "Batch 4 comes first", for: "Batch 4", needs: "Batch 4 needs", no: 4 },
  otw: { line: "Batch 5: at least its Minimum, ₱2,216", start: "2216", pick: "Batch 5 Minimum · ₱2,216", more: "₱318", kept: "Batch 5 (next) its Minimum cost (₱2,216)", first: "Batches 4 and 5 come first", for: "Batches 4 and 5", needs: "Batches 4 and 5 need", no: 5 },
  ahead: { line: "Batch 5: Suggested ₱6,923, at least ₱2,461", start: "6923", pick: "Batch 5 Suggested · ₱6,923", more: "₱5,025", kept: "Batch 5 (next) its Suggested cost (₱6,923)", first: "Batches 4 and 5 come first", for: "Batches 4 and 5", needs: "Batches 4 and 5 need", no: 5 },
}[PLAN];
const OWED = process.env.OWED === "1";
const log = async () => (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
const txt = (s) => s.replace(/\s+/g, " ");
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}${PLAN ? ` PLAN=${PLAN}` : ""}${OWED ? " OWED=1" : ""}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "light" });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => errors.push(e.message));
  const noScroll = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1));

  await page.goto(`${B}/sales`);
  // Sales → Money in by method: each payment collected today on an earlier Not paid yet sale (the mock's made-up buyers),
  // newest first, with how, the sale and its day; the Collected total and the cash drawer line as before.
  const col = page.locator(".stack-2").filter({ has: page.getByRole("heading", { name: "Collected on earlier unpaid sales" }) });
  const colDt = (await col.locator("dt").allTextContents()).map(txt);
  const colDd = (await col.locator("dd").allTextContents()).map(txt);
  check("sales: each collection shows who paid, how, the sale and its day",
    colDt.length === 4 && /^Buyer B · GCashSale #2 · \d+ [A-Z][a-z]{2}$/.test(colDt[0]) && /^Buyer A · CashSale #4 · /.test(colDt[1]) && /^Buyer B · CashSale #1 · /.test(colDt[2])
      && colDd.slice(0, 3).join("|") === "₱200.00|₱680.00|₱120.00", colDt.concat(colDd).join(" | "));
  check("sales: the Collected total and the cash drawer line are unchanged",
    colDt[3] === "Collected" && colDd[3] === "₱1,000.00" && (await page.getByText("The cash drawer should have ₱800.00 more than the opening float.").count()) === 1);
  check("sales: a collection links to its sale", (await col.getByRole("link", { name: "Sale #4" }).getAttribute("href")) === "/sales/66666666-0000-4000-8000-000000000001");
  check("sales: no sideways scroll", await noScroll());
  const mark = (await log()).length;
  await page.getByRole("link", { name: "Money", exact: true }).click();
  await page.waitForURL(/\/sales\/pnl$/, { waitUntil: "commit" });
  await page.locator("#distributions").waitFor();
  check("Sales → Money opens, and the switch lights Money",
    (await page.title()) === "Money" && (await page.locator('nav[aria-label="Sales"] a').allInnerTexts()).map(txt).join(" / ") === "Today / Money / Expenses / Reports"
      && (await page.locator('nav[aria-label="Sales"] a[aria-current="page"]').allInnerTexts()).map(txt).join() === "Money", await page.title());
  // Can pay out · Cash on hand: the two tiles Home has too.
  const kpiTexts = async () => (await page.locator(".fin-top .kpi").allInnerTexts()).map(txt);
  const cardText = async (id) => txt(await page.locator(`#${id}`).innerText());
  const goMoney = async () => {
    await page.goto(`${B}/sales/pnl`);
    await page.locator("#distributions").waitFor();
  };
  // Reports → one of the books, from the list, as the owner goes there.
  const openReport = async (name, url, ready) => {
    await page.getByRole("link", { name: "Reports", exact: true }).click();
    await page.waitForURL(/\/sales\/reports$/, { waitUntil: "commit" });
    await page.locator(".report-row").filter({ has: page.getByText(name, { exact: true }) }).click();
    await page.waitForURL(url, { waitUntil: "commit" });
    await page.locator(ready).waitFor();
  };
  // A saved card is where the page lands, with its notice in view (not at the page's top).
  const landed = async (id) => page.locator(`#${id}`).evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    return { ok: top >= -1 && top < innerHeight / 2, top: Math.round(top) };
  });
  // The one payout listed, changed to `amount`, which the app refuses: what it says, and whether the Amount box is marked
  // as the one to put right (aria-invalid) before and after. Then Cancel: the payout stays as it was.
  const refusedEdit = async (amount) => {
    await page.getByRole("button", { name: "Edit this payout" }).click();
    const f = page.locator("form[aria-label='Edit payout']");
    const box = f.locator("input[name=amount]");
    await box.fill(amount);
    const before = await box.getAttribute("aria-invalid");
    await f.getByRole("button", { name: "Save changes" }).click();
    await f.getByRole("alert").waitFor();
    const said = txt(await f.getByRole("alert").innerText());
    const marked = [before, await box.getAttribute("aria-invalid"), await box.inputValue()].join();
    await f.getByRole("button", { name: "Cancel" }).click();
    return `${said} | ${marked}`;
  };
  const finish = async () => {
    check("no page errors", errors.length === 0, errors.join("; "));
    check("no unhandled calls", !(await log()).some((l) => l.unhandled), JSON.stringify((await log()).filter((l) => l.unhandled)));
    await browser.close();
    console.log(r.join("\n"));
  };
  // Today, Manila, as the app writes a day ("8 Dec").
  const todayIso = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const dm = (iso) => `${Number(iso.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(iso.slice(5, 7)) - 1]}`;
  // …and with its weekday, as the cards show a day ("Tue 8 Dec").
  const dmw = (iso) => `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(iso + "T00:00:00Z").getUTCDay()]} ${dm(iso)}`;

  if (OWED) {
    // ₱1,244 of Batch 1 was the owner's money, to be paid back; Money asks for the next batch's money first (RESERVE_DUE=1).
    // Cash ₱3,430 (₱1,244 more than usual: the fund paid that much less), GCash ₱600, so the register ₱2,830.
    let k = await kpiTexts();
    check("owed, the next batch's money due: Can pay out ₱0 (the owner is paid back first), Cash on hand ₱3,430, the register ₱2,830",
      k.length === 2 && k[0].toUpperCase() === `CAN PAY OUT ₱0 ${ROLE === "owner" ? "YOU ARE" : "THE OWNER IS"} PAID BACK FIRST` && /^CASH ON HAND ₱3,430 register ₱2,830 · GCash ₱600$/i.test(k[1]), k.join(" | "));
    let owedCard = await cardText("owed");
    check("owed card: ₱1,244 owed, ₱3,142 after tax, suppliers and the money set aside, ₱0 until money is set aside for the next batch, and why",
      /Owed to the owner owner money to be paid back ₱1,244/.test(owedCard) && /Cash after tax, suppliers and the money set aside ₱3,142/.test(owedCard)
        && /Can pay back now ₱0 until money is set aside for the next batch ₱0/.test(owedCard)
        && /Set money aside for the next batch first \(Money set aside\)\. Pay back then opens once cash after tax, suppliers and that money is above ₱0\./.test(owedCard)
        && /Pay the owner back first: payouts wait until this is ₱0\./.test(owedCard), owedCard);
    check("owed card: the reason links to the card for setting money aside", (await page.locator("#owed").getByRole("link", { name: "Money set aside" }).getAttribute("href")) === "#next-restock");
    const dist = await cardText("distributions");
    check("payouts: the sum takes tax, Batch 4 and the ₱1,244 owed to the owner off the ₱3,430: Can pay out ₱0 until the owner is paid back; the app allows nothing either",
      /Cash on hand the register, GCash, Maya and the bank ₱3,430/.test(dist) && /Tax not paid yet estimated \(₱288\)/.test(dist) && dist.includes(W.kept)
        && /Owed to the owner paid back first \(₱1,244\)/.test(dist) && /Can pay out ₱0 until the owner is paid back ₱0/.test(dist) && !/The app allows up to/.test(dist), dist.slice(0, 600));
    check("money set aside: ₱1,898 of spare cash, after tax and what is owed to the owner",
      (await page.locator('#next-restock [aria-label="Quick amounts"] .filter-chip').allInnerTexts()).map(txt).includes("All spare cash · ₱1,898"));
    if (ROLE === "owner") {
      check("owner: Pay back can't be tapped yet; Record a payout says why (set money aside, then pay the owner back)",
        await page.locator("#owed").getByRole("button", { name: "Pay back" }).isDisabled()
          && await page.getByRole("button", { name: "Record a payout" }).isDisabled()
          && /Nothing can be paid out yet: set money aside for the next batch, then pay the owner back\./.test(dist));
      // Set ₱1,000 aside for the next batch: ₱2,142 left after it, so the ₱1,244 can be paid back.
      await page.locator("#next-restock").scrollIntoViewIfNeeded();
      await page.fill("#sa-amount", "1000");
      await page.getByRole("button", { name: "Set this amount aside" }).click();
      await page.waitForURL(/kept=1/, { waitUntil: "commit" });
      await page.getByText("Saved: that money is set aside for the next batch.").waitFor();
      k = await kpiTexts();
      owedCard = await cardText("owed");
      check("₱1,000 set aside: ₱1,244 can be paid back now (₱2,142 left after tax, suppliers and that money), Can pay out still ₱0",
        /^CAN PAY OUT ₱0 you are paid back first$/i.test(k[0])
          && /Cash after tax, suppliers and the money set aside ₱2,142/.test(owedCard) && /Can pay back now the lower of the two ₱1,244/.test(owedCard)
          && /Nothing can be paid out until the owner is paid back \(₱1,244 can be paid back now\)\./.test(await cardText("distributions")), `${k[0]} | ${owedCard}`);
      await page.locator("#owed").getByRole("button", { name: "Pay back" }).click();
      const pbf = page.locator("form[aria-label='Pay the owner back']");
      check("pay back starts at ₱1,244, today, from Cash", /^1244(\.00)?$/.test(await pbf.locator("#pb-amount").inputValue()) && (await pbf.locator("#pb-date").inputValue()) === todayIso
        && (await pbf.getByRole("radiogroup", { name: "Paid from" }).getByRole("radio", { name: "Cash", exact: true }).getAttribute("aria-checked")) === "true");
      await pbf.getByRole("button", { name: "Pay back ₱1,244" }).click();
      await page.waitForURL(/paidback=1/, { waitUntil: "commit" });
      await page.getByText("Pay-back recorded.").waitFor();
      const land = await landed("owed");
      check("…and the page lands on Owed to the owner, its notice in view", land.ok, String(land.top));
      k = await kpiTexts();
      check("paid back: Batch 4 comes first now, Cash on hand ₱2,186; the app allows ₱898 (₱2,186 − ₱288 tax − ₱1,000 set aside)",
        /^CAN PAY OUT ₱0 Batch 4 comes first$/i.test(k[0]) && /^CASH ON HAND ₱2,186 /i.test(k[1])
          && /The app allows up to ₱898 until you set more aside for Batch 4\./.test(await cardText("distributions")), k.join(" | "));
      owedCard = await cardText("owed");
      check("owed card stays with ₱0 owed and the pay-back listed, with its undo", /Owed to the owner owner money to be paid back ₱0/.test(owedCard) && /Paid back ₱1,244/i.test(owedCard)
        && /So far paid back: ₱1,244\./.test(owedCard) && (await page.getByRole("button", { name: "Undo this pay-back" }).count()) === 1, owedCard);
      // Balance: Batch 1's ₱1,244 is to be paid back; marking it kept in now would leave more paid back than lent.
      await page.goto(`${B}/sales/pnl?view=balance`);
      await page.locator("#bs-t").waitFor();
      let cap = await cardText("capital");
      check("balance: Batch 1's ₱1,244 of owner's money, To be paid back, with Mark kept in", /₱1,244 owner's money for Batch 1 ?To be paid back/.test(cap) && /kept in ₱4,800 · owed ₱0/.test(cap)
        && (await page.locator("#capital").getByRole("button", { name: "Mark kept in" }).count()) === 1, cap.slice(0, 300));
      await page.locator("#capital").getByRole("button", { name: "Mark kept in" }).click();
      await page.locator("#capital [role=alert]").waitFor();
      const why = txt(await page.locator("#capital [role=alert]").innerText());
      check("…kept in after it was paid back is refused, saying why", why === `That would pay the owner back more than the owner lent by ${dm(todayIso)}: lent ₱0.00, paid back ₱1,244.00. Change the pay-back first.`, why);
      // Undo the pay-back, then mark it kept in: owner capital ₱6,044, nothing owed, the app allows up to the spare cash.
      await goMoney();
      await page.getByRole("button", { name: "Undo this pay-back" }).click();
      await page.waitForURL(/paidback=undone/, { waitUntil: "commit" });
      await page.getByText("Pay-back undone: that money is owed to the owner again.").waitFor();
      check("pay-back undone: owed ₱1,244 again", /Owed to the owner owner money to be paid back ₱1,244/.test(await cardText("owed")) && /you are paid back first/.test((await kpiTexts())[0]));
      await page.goto(`${B}/sales/pnl?view=balance`);
      await page.locator("#capital").getByRole("button", { name: "Mark kept in" }).click();
      await page.waitForURL(/capital=marked/, { waitUntil: "commit" });
      await page.getByText("Saved: owner money marked.").waitFor();
      const bs = txt(await page.locator("#bs-t").locator("xpath=../..").innerText());
      cap = await cardText("capital");
      check("marked kept in: owner capital ₱6,044, nothing owed to the owner, the entry says Kept in",
        /Owner capital kept in the shop ₱6,044/.test(bs) && !/Owed to the owner/.test(bs) && /₱1,244 owner's money for Batch 1 ?Kept in/.test(cap) && /kept in ₱6,044 · owed ₱0/.test(cap)
          && (await page.locator("#capital").getByRole("button", { name: "Mark to be paid back" }).count()) === 1, `${bs.slice(0, 300)} | ${cap.slice(0, 200)}`);
      check("…the mark sent: that payment, kept in", (await log()).filter((l) => l.rpc === "set_owner_money_mark").at(-1)?.body?.p_pay_back === false);
      await goMoney();
      check("…and the app allows the lower of profit kept and spare cash again: ₱2,142; no Owed to the owner card",
        /The app allows up to ₱2,142 until you set more aside for Batch 4\./.test(await cardText("distributions")) && (await page.locator("#owed").count()) === 0);
      // A payout made while nothing was owed, then the ₱1,244 marked to be paid back again: the payout can't grow until the
      // owner is paid back.
      await page.getByRole("button", { name: "Record a payout" }).click();
      await page.fill("#rel-amount", "500");
      await page.locator("form[aria-label='Record a payout']").getByRole("button", { name: "Pay out ₱500" }).click();
      await page.waitForURL(/released=1/, { waitUntil: "commit" });
      await page.getByText("Payout recorded.").waitFor();
      await page.goto(`${B}/sales/pnl?view=balance`);
      await page.locator("#capital").getByRole("button", { name: "Mark to be paid back" }).click();
      await page.waitForURL(/capital=marked/, { waitUntil: "commit" });
      await page.getByText("Saved: owner money marked.").waitFor();
      await goMoney();
      const more = await refusedEdit("600");
      check("the ₱500 payout can't be changed to ₱600 while the owner is owed: the app says why and marks the Amount box",
        more === "Nothing can be paid out until the owner is paid back (₱1,244.00 can be paid back now) | ,true,600" && /Paid out ₱500 /i.test(await cardText("distributions")), more);
    } else {
      check("manager: no Pay back, only the owner records one; no Record a payout",
        (await page.locator("#owed").getByRole("button", { name: "Pay back" }).count()) === 0 && /Only the owner records a pay-back\./.test(owedCard)
          && (await page.getByRole("button", { name: "Record a payout" }).count()) === 0 && /Only the owner records payouts\./.test(dist));
      await page.goto(`${B}/sales/pnl?view=balance`);
      await page.locator("#bs-t").waitFor();
      const cap = await cardText("capital");
      check("manager: Batch 1's owner money shows To be paid back, with no Mark button",
        /₱1,244 owner's money for Batch 1 ?To be paid back/.test(cap) && (await page.locator("#capital").getByRole("button", { name: /^Mark/ }).count()) === 0
          && /Only the owner records owner money and marks it to be paid back or kept in\./.test(cap), cap.slice(0, 300));
    }
    check("no sideways scroll", await noScroll());
    await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-owed.png`, fullPage: true });
    return finish();
  }

  if (PLAN === "nomoney") {
    // The plan can't say what the next batch needs, and nothing is set aside: the ₱1,898 left after tax can be paid out.
    let k = await kpiTexts();
    let dist = await cardText("distributions");
    check("no plan: Can pay out ₱1,898, with the owner's and the manager's shares, on the tile and at the end of the sum",
      k[0].toUpperCase() === "CAN PAY OUT ₱1,898 OWNER ₱1,265 · MANAGER ₱633" && /Can pay out owner ₱1,265 · manager ₱633 ₱1,898/.test(dist), `${k[0]} | ${dist.slice(0, 500)}`);
    check("…the sum says there is no plan to set money aside for; the app allows no more than that, so no line about it",
      /Set aside for the next batch nothing yet: there is no plan for it ₱0/.test(dist) && !/The app allows up to/.test(dist) && /Never more than the profit kept in the shop: ₱3,572 \(profit earned, less payouts\)\./.test(dist));
    check("…and the card for setting money aside names no batch from the plan", (await page.locator("#next-restock .set-aside__plan").count()) === 0
      && !/Batch \d (Minimum|Suggested)/.test(await cardText("next-restock")));
    if (ROLE === "owner") {
      await page.getByRole("button", { name: "Record a payout" }).click();
      const f = page.locator("form[aria-label='Record a payout']");
      const at = await page.locator("#rel-amount").inputValue();
      check("the payout form starts at Can pay out, with no warning", /^1898(\.00)?$/.test(at) && (await f.locator(".field__warn").count()) === 0
        && /Owner gets ₱1,265\.33, manager ₱632\.67\. The app allows up to ₱1,898\./.test(txt(await f.innerText())), `${at} | ${txt(await f.innerText())}`);
      // Can pay out is in whole pesos: centavos above it are no warning, a peso is.
      const warned = [];
      for (const v of ["1898.99", "1899"]) {
        await page.fill("#rel-amount", v);
        warned.push(txt((await f.locator(".field__warn").allInnerTexts()).join()));
      }
      check("…it warns from ₱1 above Can pay out, not for the centavos", warned.join(" | ") === " | That takes money the next batch needs.", warned.join(" | "));
      await page.fill("#rel-amount", "1900");
      await f.getByRole("button", { name: "Pay out ₱1,900" }).click();
      await f.getByRole("alert").waitFor();
      const no = txt(await f.getByRole("alert").innerText());
      check("₱1,900 is refused by the database's own limit", no === "The app allows up to ₱1,898.00 (the lower of the profit kept and spare cash)", no);
      await page.fill("#rel-amount", "1898");
      await f.getByRole("button", { name: "Pay out ₱1,898" }).click();
      await page.waitForURL(/released=1/, { waitUntil: "commit" });
      await page.getByText("Payout recorded.").waitFor();
      k = await kpiTexts();
      dist = await cardText("distributions");
      check("paid out: Can pay out ₱0 (the tax takes the ₱288 left; no supplier is owed, so none is named), Cash on hand ₱288, the payout listed with both shares",
        k[0].toUpperCase() === "CAN PAY OUT ₱0 TAX COMES FIRST" && /^CASH ON HAND ₱288 register −₱312 · GCash ₱600$/i.test(k[1])
          && /Paid out ₱1,898 .*owner ₱1,265\.33 · manager ₱632\.67/i.test(dist) && /So far: owner ₱1,265\.33, manager ₱632\.67\./.test(dist), `${k.join(" | ")} | ${dist.slice(-300)}`);
      check("…the register is below ₱0: the tile is red and the card says why", (await page.locator(".fin-top .kpi--alert").count()) === 1
        && /More was paid from the register than came into it, so some payments didn't come from the drawer: edit their Paid from\./.test(await cardText("register")));
      check("…nothing more can be paid out: the button says why", await page.getByRole("button", { name: "Record a payout" }).isDisabled()
        && /Nothing can be paid out yet\. The lines above show what holds it back\./.test(dist));
      const more = await refusedEdit("1900");
      check("…it can't be changed to ₱1,900 either: the app says the most it allows and marks the Amount box",
        more === "The app allows up to ₱1,898.00 (the lower of the profit kept and spare cash) | ,true,1900" && /Paid out ₱1,898 /i.test(await cardText("distributions")), more);
      await page.getByRole("button", { name: "Undo this payout" }).click();
      await page.waitForURL(/released=undone/, { waitUntil: "commit" });
      await page.getByText("Payout undone: the money is back in the business.").waitFor();
      check("undone: Can pay out ₱1,898 again", /^CAN PAY OUT ₱1,898 /i.test((await kpiTexts())[0]));
    } else {
      check("manager: sees the figure and its shares, can't record a payout", (await page.getByRole("button", { name: "Record a payout" }).count()) === 0 && /Only the owner records payouts\./.test(dist));
    }
    check("no sideways scroll", await noScroll());
    return finish();
  }

  const kpis = await kpiTexts();
  check(`money: Can pay out ₱0, ${W.first}`, kpis.length === 2 && kpis[0].toUpperCase() === `CAN PAY OUT ₱0 ${W.first.toUpperCase()}`, kpis[0]);
  check("money: Cash on hand in every place, and what the register should hold today with GCash beside it", /^CASH ON HAND ₱2,186 register ₱1,586 · GCash ₱600$/i.test(kpis[1]), kpis[1]);
  check("money: the tiles go to their cards, Payouts and Where the money is",
    (await page.locator(".fin-top .kpi").evaluateAll((els) => els.map((e) => (e.closest("a") ?? e.querySelector("a"))?.getAttribute("href")))).join(" ") === "/sales/pnl#distributions /sales/pnl#register");
  const reg = await cardText("register");
  check("where the money is: the register, GCash (₱600 received, not counted yet), Maya and Bank not used yet, all of it = Cash on hand",
    /Where the money is/.test(reg) && /Register cash in the drawer: what it should hold today ₱1,586/.test(reg) && /GCash not counted yet ₱600/.test(reg)
      && /Received since opening ₱600/.test(reg) && /Maya and Bank: nothing received yet\./.test(reg) && /Cash on hand the register, GCash, Maya and the bank ₱2,186/.test(reg)
      && /When you count the drawer, your count is:/.test(reg) && /Lower by cash taken out of the drawer and not recorded\./.test(reg)
      && /Higher by a starting float not recorded as owner money\./.test(reg) && /Off by anything recorded as Cash that was paid from GCash, Maya or Bank, or the other way round: edit its Paid from\./.test(reg)
      && !/takes every payment as cash/.test(reg) && !/Recent moves and counts/.test(reg), reg.slice(0, 700));
  check(ROLE === "owner" ? "where the money is: Count the register, Count GCash and Move to cash" : "where the money is (manager): Count the register and Move to cash, no Count GCash",
    (await page.locator("#register").getByRole("button", { name: "Count the register" }).count()) === 1 && (await page.locator("#register").getByRole("button", { name: "Move to cash" }).count()) === 1
      && (await page.locator("#register").getByRole("button", { name: "Count GCash" }).count()) === (ROLE === "owner" ? 1 : 0));
  await page.locator("#register summary", { hasText: "How the register figure is worked out" }).click();
  const how = txt(await page.locator("#register details", { hasText: "How the register figure is worked out" }).innerText());
  check("how the register figure is worked out: cash in, less what the register paid",
    /Cash sales and collections paid in cash since opening ₱7,720/.test(how) && /Paid for stock to suppliers from the company fund, paid from the register \(₱5,194\)/.test(how)
      && /Expenses paid from the register \(₱940\)/.test(how) && /Should be in the register ₱1,586/.test(how) && !/Paid back to the owner/.test(how), how);
  check("no Owed to the owner card while nothing is owed or paid back", (await page.locator("#owed").count()) === 0);
  check("money: no sideways scroll", await noScroll());
  await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-money-top.png`, fullPage: false });
  const dist = txt(await page.locator("#distributions").innerText());
  check("payouts: the sum behind Can pay out, line by line (cash, tax, suppliers, the next batch), and how much more is needed first",
    /Cash on hand the register, GCash, Maya and the bank ₱2,186/.test(dist) && /Tax not paid yet estimated \(₱288\)/.test(dist) && /Owed to suppliers orders and deliveries not paid yet ₱0/.test(dist)
      && dist.includes(W.kept) && dist.includes(`Can pay out ${W.more} more is needed for ${W.for} first ₱0`), dist.slice(0, 500));
  check("payouts: what the app itself allows (the lower of the profit kept and the spare cash) until money is set aside, and the profit kept",
    dist.includes(`The app allows up to ₱1,898 until you set money aside for Batch ${W.no}.`) && /Never more than the profit kept in the shop: ₱3,572 \(profit earned, less payouts\)\./.test(dist), dist.slice(0, 700));
  check("money: Add expense at the top, and Expenses in the switch", (await page.locator('.topbar a[href="/restock/expenses?add=1"]').innerText()).trim() === "Add expense"
    && (await page.locator('main a[href="/restock/expenses"]').count()) === 1 && (await page.locator('main nav[aria-label="Sales"] a[href="/restock/expenses"]').count()) === 1);
  // Money set aside for the next batch: one line from the plan, owner and manager (both see costs and set money aside).
  const planLine = page.locator("#next-restock .set-aside__plan");
  // textContent: innerText puts a space before the link's pending bar (an absolute box); the page shows none.
  const planText = (await planLine.count()) === 1 ? txt((await planLine.textContent()) ?? "").trim() : "";
  check(`money set aside: the plan's line, from Stock → Next batch: ${W.line}`, planText === `${W.line} (Stock → Next batch).`, planText);
  check("…its link opens the Next batch card", (await planLine.getByRole("link", { name: "Stock → Next batch" }).getAttribute("href")) === "/restock#next-batch");
  // The form starts at the plan's amount (the Minimum when the fund pays less, else the Suggested), up to the whole peso
  // as the line above says (never below the figure: ₱6,809.50 → 6810, ₱6,922.25 → 6923), its first quick amount, not at the
  // last batch's cost; Same as Batch 2, All spare cash and Nothing follow.
  const chips = (await page.locator('#next-restock [aria-label="Quick amounts"] .filter-chip').allInnerTexts()).map(txt);
  const startsAt = await page.locator("#sa-amount").inputValue();
  check(`money set aside: the amount starts at ${W.pick}, the first quick amount, picked; not the last batch's ₱4,950`,
    startsAt === W.start && chips.join(" | ") === `${W.pick} | Same as Batch 2 · ₱4,950 | All spare cash · ₱1,898 | Nothing · ₱0`
      && (await page.locator('#next-restock [aria-label="Quick amounts"] .filter-chip').first().getAttribute("aria-pressed")) === "true",
    `${startsAt} | ${chips.join(" | ")}`);
  check("…the line under it says how much more than the spare cash it is (₱1,898 spare)",
    txt(await page.locator("#sa-amount-h").innerText()) === `That's ${W.more} more than the spare cash now. Nothing can be paid out until sales cover it.`,
    await page.locator("#sa-amount-h").innerText());
  // Tap areas: "Before a payout, read Risks" on a line of its own is 44 px tall; "Stock → Next batch" in the plan's
  // sentence is taller than its line, and its tap area stops short of the quick amounts under it.
  const riskLink = page.getByRole("link", { name: "Before a payout, read Risks" });
  const tapH = Math.round((await riskLink.boundingBox()).height);
  check("payouts: Before a payout, read Risks opens its Payout section", (await riskLink.getAttribute("href")) === "/sales/risk#payout");
  const inLine = await planLine.getByRole("link", { name: "Stock → Next batch" }).evaluate((a) => {
    const r = a.getBoundingClientRect();
    const next = document.querySelector('#next-restock [aria-label="Quick amounts"], #next-restock .btn');
    return { h: Math.round(r.height), gap: next ? Math.round(next.getBoundingClientRect().top - r.bottom) : null };
  });
  check("tap areas: the payout link 44 px; the plan line's link at least 32 px, clear of the quick amounts",
    tapH >= 44 && inLine.h >= 32 && inLine.gap !== null && inLine.gap >= 0, `${tapH} ${JSON.stringify(inLine)}`);
  // The payout figure and the batch to set money aside for come from one answer (home_today), so they always agree.
  const asked = (await log()).slice(mark).filter((l) => l.rpc).map((l) => l.rpc);
  check("…from one answer, asked for once with the page: home_today, no batch_plan and no risk_report",
    asked.filter((x) => x === "home_today").length === 1 && asked.filter((x) => x === "finance_report").length === 1 && !asked.includes("batch_plan") && !asked.includes("risk_report"), asked.join(", "));

  // The cash bridge is on Reports → Cash flow: every step on a computer, on a phone a row for each step with money in it.
  const bridge = async () => ({ bars: await page.locator(".fin-wf rect").count(), rows: (await page.locator(".step-bridge__row").allInnerTexts()).map(txt) });
  await page.goto(`${B}/sales/pnl?view=cash`);
  await page.locator("#cf-t").waitFor();
  const cb = await bridge();
  check("cash flow: the cash bridge has 8 bars on a computer; on a phone 5 rows, opening to closing", cb.bars === 8 && (await page.locator(".fin-wf").isVisible()) === false
    && cb.rows.join(" | ") === "Opening cash ₱0 | Customer receipts +₱8,320 | Paid for stock −₱5,194 | Operating expenses −₱940 | Closing cash ₱2,186", `${cb.bars} | ${cb.rows.join(" | ")}`);
  await goMoney();

  // The money places, then back where it started (cash ₱2,186: the register ₱1,586, GCash ₱600).
  const placesNow = async () => ({ k: await kpiTexts(), reg: await cardText("register"), pay: await cardText("distributions") });
  const openRecent = async () => {
    await page.locator("#register summary", { hasText: "Recent moves and counts" }).click();
    return txt(await page.locator("#register details", { hasText: "Recent moves and counts" }).innerText());
  };
  const count = async (place, open, amount, url) => {
    await page.locator("#register").getByRole("button", { name: open }).click();
    const f = page.locator(`form[aria-label='${open}']`);
    const hint = txt(await f.innerText());
    await f.locator(`#cnt-${place}`).fill(amount);
    await f.getByRole("button", { name: "Save count" }).click();
    await page.waitForURL(url, { waitUntil: "commit" });
    await page.locator("#register .notice").first().waitFor();
    return hint;
  };
  if (ROLE === "owner") {
    // 1. ₱1,000 of capital put into Cash, to be paid back (the form's default).
    await page.goto(`${B}/sales/pnl?view=balance`);
    await page.getByRole("button", { name: "Record capital put in" }).click();
    check("capital form: put into Cash, to be paid back to the owner, unless changed",
      (await page.getByRole("radiogroup", { name: "Put into" }).getByRole("radio", { name: "Cash", exact: true }).getAttribute("aria-checked")) === "true"
        && (await page.getByRole("checkbox", { name: /To be paid back to the owner/ }).isChecked()));
    await page.fill("#cap-amount", "1000");
    await page.fill("#cap-note", "For the pick-up");
    await page.getByRole("button", { name: "Save capital" }).click();
    await page.waitForURL(/capital=added/, { waitUntil: "commit" });
    await page.getByText("Capital recorded.").waitFor();
    const ac = (await log()).filter((l) => l.rpc === "add_capital").at(-1)?.body;
    check("capital sent: ₱1,000 into Cash, to be paid back", ac?.p_amount_cents === 100000 && ac?.p_pay_back === true && ac?.p_wallet === "cash", JSON.stringify(ac));
    const bs0 = txt(await page.locator("#bs-t").locator("xpath=../..").innerText());
    const cap0 = await cardText("capital");
    check("balance: owed to the owner ₱1,000; owner capital stays ₱4,800 (kept in); the entry says To be paid back, and it still adds up",
      /Owed to the owner owner money to be paid back ₱1,000/.test(bs0) && /Owner capital kept in the shop ₱4,800/.test(bs0)
        && /Total assets ₱([\d,]+)/.exec(bs0)?.[1] === /Owed \+ owners' share ₱([\d,]+)/.exec(bs0)?.[1]
        && /The owners put in ₱5,800: ₱1,000 owed, to be paid back, ₱4,800 kept in;/.test(bs0)
        && /₱1,000 put in ?To be paid back/.test(cap0) && /kept in ₱4,800 · owed ₱1,000/.test(cap0), `${bs0.slice(0, 500)} | ${cap0.slice(0, 200)}`);

    // 2. Money: nothing can be paid out until the owner is paid back. (Home's line for it: test-home.js, OWED=1.)
    await goMoney();
    let { k, reg: g, pay } = await placesNow();
    check("owed ₱1,000: Can pay out ₱0 (you are paid back first), Cash on hand ₱3,186, the register ₱2,586",
      /^CAN PAY OUT ₱0 you are paid back first$/i.test(k[0]) && /^CASH ON HAND ₱3,186 register ₱2,586 · GCash ₱600$/i.test(k[1]), k.join(" | "));
    check("payouts: the ₱1,000 owed to the owner is a line of the sum, paid back first; Can pay out ₱0 until then, and why",
      /Owed to the owner paid back first \(₱1,000\)/.test(pay) && /Can pay out ₱0 until the owner is paid back ₱0/.test(pay) && !/The app allows up to/.test(pay)
        && /Nothing can be paid out until the owner is paid back \(₱1,000 can be paid back now\)\./.test(pay), pay.slice(0, 700));
    let o = await cardText("owed");
    check("owed card: owed ₱1,000, ₱2,898 after tax, suppliers and the money set aside, can pay back now ₱1,000 (the lower of the two)",
      /Owed to the owner owner money to be paid back ₱1,000/.test(o) && /Cash after tax, suppliers and the money set aside ₱2,898/.test(o) && /Can pay back now the lower of the two ₱1,000/.test(o), o);

    // 3. Pay back: not more than is owed; then the ₱1,000 from Cash.
    await page.locator("#owed").getByRole("button", { name: "Pay back" }).click();
    const pbf = page.locator("form[aria-label='Pay the owner back']");
    check("pay back starts at what can be paid back now (₱1,000), today, from Cash", /^1000(\.00)?$/.test(await pbf.locator("#pb-amount").inputValue())
      && (await pbf.locator("#pb-date").inputValue()) === todayIso && (await pbf.getByRole("radio", { name: "Cash", exact: true }).getAttribute("aria-checked")) === "true");
    await pbf.locator("#pb-amount").fill("1500");
    await pbf.getByRole("button", { name: "Pay back ₱1,500" }).click();
    await pbf.getByText("Only ₱1,000.00 is owed to the owner").waitFor();
    check("more than is owed is refused, saying how much is owed", true);
    await pbf.locator("#pb-amount").fill("1000");
    await pbf.getByRole("button", { name: "Pay back ₱1,000" }).click();
    await page.waitForURL(/paidback=1/, { waitUntil: "commit" });
    await page.getByText("Pay-back recorded.").waitFor();
    const pb = (await log()).filter((l) => l.rpc === "pay_back_owner").at(-1)?.body;
    check("pay-back sent: ₱1,000 from Cash, today", pb?.p_amount_cents === 100000 && pb?.p_wallet === "cash" && pb?.p_paid_on === todayIso, JSON.stringify(pb));
    ({ k, reg: g, pay } = await placesNow());
    check("paid back: the app allows up to ₱1,898 again, Cash on hand ₱2,186, the register ₱1,586",
      k[0].toUpperCase() === `CAN PAY OUT ₱0 ${W.first.toUpperCase()}` && /The app allows up to ₱1,898 until/.test(pay) && /^CASH ON HAND ₱2,186 register ₱1,586 · GCash ₱600$/i.test(k[1]), k.join(" | "));
    o = await cardText("owed");
    check("owed card: ₱0 owed, the pay-back listed with its day, edit and undo", /Owed to the owner owner money to be paid back ₱0/.test(o) && new RegExp(`Paid back ₱1,000 ${dmw(todayIso)}`, "i").test(o)
      && /So far paid back: ₱1,000\./.test(o) && (await page.getByRole("button", { name: "Undo this pay-back" }).count()) === 1, o);
    await page.goto(`${B}/sales/pnl?view=cash`);
    await page.locator("#cf-t").waitFor();
    const cb2 = await bridge();
    check("cash flow: the bridge gains Owner money in and Paid back to the owner (9 bars, 7 rows)", cb2.bars === 9 && cb2.rows.length === 7
      && cb2.rows.includes("Owner money in +₱1,000") && cb2.rows.includes("Paid back to the owner −₱1,000"), `${cb2.bars} | ${cb2.rows.join(" | ")}`);
    await goMoney();
    await page.locator("#register summary", { hasText: "How the register figure is worked out" }).click();
    const how2 = txt(await page.locator("#register details", { hasText: "How the register figure is worked out" }).innerText());
    check("how the register figure is worked out: owner money in ₱1,000 and paid back (₱1,000)",
      /Owner money put into the register ₱1,000/.test(how2) && /Paid back to the owner \(₱1,000\)/.test(how2) && /Should be in the register ₱1,586/.test(how2), how2);

    // 4. GCash's first count (its opening count): ₱590, ₱10 less than the records.
    let hint = await count("gcash", "Count GCash", "590", /counted=gcash&diff=-1000&exp=60000&kind=opening/);
    check("count GCash: the records say ₱600; enter the day's payments first", /The records say ₱600\. Enter the day's GCash payments first, then count\./.test(hint), hint);
    const land = await landed("register");
    check("…after a count the page lands on Where the money is, its notice in view", land.ok, String(land.top));
    ({ k, reg: g } = await placesNow());
    check("opening count: GCash set to ₱590; the other ₱10 taken as moved to the drawer or spent",
      /GCash set to ₱590 \(opening count\)\. The other ₱10 the records had in GCash is taken as already moved to the drawer or spent\./.test(g), g.slice(0, 300));
    check("…GCash ₱590 from its count, the register ₱1,596 (₱10 more)", new RegExp(`GCash counted ₱590 on ${dmw(todayIso)} \\(opening count\\) ₱590 Received since the count ₱0`).test(g)
      && /^CASH ON HAND ₱2,186 register ₱1,596 · GCash ₱590$/i.test(k[1]) && /Register cash in the drawer: what it should hold today ₱1,596/.test(g), `${k[1]} | ${g.slice(0, 500)}`);

    // 5. Move ₱500 to cash with a ₱10 fee: GCash ₱80, the register ₱2,096; the fee is an expense.
    await page.locator("#register").getByRole("button", { name: "Move to cash" }).click();
    const mf = page.locator("form[aria-label='Move to cash']");
    check("move to cash: from GCash (₱590 in the records), the fee starts at ₱0, today",
      (await mf.getByRole("radio", { name: "GCash" }).getAttribute("aria-checked")) === "true" && /GCash holds ₱590 in the records\./.test(txt(await mf.innerText()))
        && (await mf.locator("#mc-fee").inputValue()) === "0" && (await mf.locator("#mc-date").inputValue()) === todayIso);
    await mf.locator("#mc-amount").fill("600");
    check("…₱600 is more than GCash holds: the line under the amount says so", /GCash holds only ₱590 in the records\. If it really holds more, the owner counts it first/.test(txt(await mf.innerText())));
    await mf.getByRole("button", { name: "Move ₱600 to cash" }).click();
    await mf.getByRole("alert").waitFor();
    const no = txt(await mf.getByRole("alert").innerText());
    check("…and the database refuses it", /GCash holds only ₱590\.00 in the records\. If it really holds more, the owner counts it first \(Money → Where the money is\)\./.test(no), no);
    await mf.locator("#mc-amount").fill("500");
    await mf.locator("#mc-fee").fill("10");
    await mf.locator("#mc-note").fill("Partner outlet");
    await mf.getByRole("button", { name: "Move ₱500 to cash" }).click();
    await page.waitForURL(/moved=gcash/, { waitUntil: "commit" });
    await page.getByText("Move to cash recorded: the money is in the register now, out of GCash.").waitFor();
    const mv = (await log()).filter((l) => l.rpc === "move_to_cash").at(-1)?.body;
    check("move sent: from GCash, ₱500, fee ₱10, today, the note", mv?.p_from === "gcash" && mv?.p_amount_cents === 50000 && mv?.p_fee_cents === 1000 && mv?.p_on === todayIso && mv?.p_note === "Partner outlet", JSON.stringify(mv));
    ({ k, reg: g, pay } = await placesNow());
    check("moved: the register ₱2,096, GCash ₱80 (₱590 − ₱500 − ₱10 fee), Cash on hand ₱2,176, the profit kept ₱3,562, the app allows ₱1,888",
      /^CASH ON HAND ₱2,176 register ₱2,096 · GCash ₱80$/i.test(k[1]) && /Never more than the profit kept in the shop: ₱3,562 /.test(pay) && /The app allows up to ₱1,888 until/.test(pay)
        && /Paid from GCash since the count with fees \(₱10\)/.test(g) && /Moved to cash since the count \(₱500\)/.test(g), `${k.join(" | ")} | ${g.slice(0, 600)}`);

    // 6. GCash counted again: ₱70, ₱10 short. The register's figure carries it until the next register count.
    await count("gcash", "Count GCash", "70", /counted=gcash&diff=-1000&exp=8000/);
    ({ k, reg: g } = await placesNow());
    check("GCash ₱10 short: what to record, and the register ₱2,106 carries it",
      /GCash is ₱10 short of the records\. If a fee or payment came out of GCash, record it \(Expenses or its batch, Paid from GCash\)\. If money was taken out as cash, record Move to cash\./.test(g)
        && new RegExp(`The register's figure includes the ₱10 that the GCash count of ${dmw(todayIso)} found short, until the next register count\\.`).test(g)
        && /^CASH ON HAND ₱2,176 register ₱2,106 · GCash ₱70$/i.test(k[1]), `${k[1]} | ${g.slice(0, 700)}`);

    // 7. The register counted: ₱2,106, as the records say.
    hint = await count("register", "Count the register", "2106", /counted=register&diff=0&exp=210600/);
    check("count the register: the records say ₱2,106", /The records say ₱2,106\./.test(hint) && !/Enter the day's/.test(hint), hint);
    g = await cardText("register");
    check("register counted: matches; the last count shows, and the GCash difference is no longer carried",
      /Register counted: matches the records \(₱2,106\)\./.test(g) && new RegExp(`Last register count: ₱2,106 on ${dmw(todayIso)}, the records said ₱2,106: matches\\.`).test(g)
        && !/The register's figure includes/.test(g), g.slice(0, 600));

    // 8. GCash counted again: ₱85, ₱15 over (Watch).
    await count("gcash", "Count GCash", "85", /counted=gcash&diff=1500&exp=7000/);
    ({ k, reg: g } = await placesNow());
    check("GCash ₱15 over (Watch): a GCash payment not entered yet? The register ₱2,091 carries it",
      /Watch ₱15 is in GCash that the records don't have: a GCash payment not entered yet\?/.test(g)
        && new RegExp(`The register's figure includes the ₱15 that the GCash count of ${dmw(todayIso)} found over, until the next register count\\.`).test(g)
        && /^CASH ON HAND ₱2,176 register ₱2,091 · GCash ₱85$/i.test(k[1]), `${k[1]} | ${g.slice(0, 600)}`);
    const recent = await openRecent();
    check("recent moves and counts: the move with its fee and note, four counts newest first, each against the records",
      new RegExp(`₱500 moved to cash from GCash ${dmw(todayIso)} · fee ₱10 · Partner outlet`).test(recent)
        && /GCash counted ₱85 .* ₱15 over .*The register counted ₱2,106 .* matches .*GCash counted ₱70 .* ₱10 short .*GCash counted ₱590 \(opening count\) .*the records said ₱600 · ₱10 short/.test(recent)
        && (await page.getByRole("button", { name: "Undo this count" }).count()) === 4, recent);
    check("where the money is: no sideways scroll", await noScroll());
    await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-money.png`, fullPage: true });

    // 9. Undo the move (its fee goes too): cash back to ₱2,186; GCash stays at its ₱85 count.
    await page.getByRole("button", { name: "Undo this move to cash" }).click();
    await page.waitForURL(/moved=undone/, { waitUntil: "commit" });
    await page.getByText("Move to cash undone.").waitFor();
    ({ k, reg: g, pay } = await placesNow());
    check("move undone: Cash on hand ₱2,186, the app allows ₱1,898, the profit kept ₱3,572, GCash ₱85, the register ₱2,101",
      /^CASH ON HAND ₱2,186 register ₱2,101 · GCash ₱85$/i.test(k[1]) && /The app allows up to ₱1,898 until/.test(pay) && /the profit kept in the shop: ₱3,572 /.test(pay), `${k.join(" | ")} | ${pay.slice(0, 500)}`);
    // 10. Undo every count, newest first: back where it started.
    for (let n = 0; n < 4; n++) {
      await goMoney();
      await openRecent();
      await page.getByRole("button", { name: "Undo this count" }).first().click();
      await page.waitForURL(/counted=undone/, { waitUntil: "commit" });
      await page.getByText("Count undone.").waitFor();
    }
    ({ k, reg: g } = await placesNow());
    check("counts undone: GCash not counted yet ₱600, the register ₱1,586, nothing recent",
      /GCash not counted yet ₱600/.test(g) && /^CASH ON HAND ₱2,186 register ₱1,586 · GCash ₱600$/i.test(k[1]) && !/Recent moves and counts/.test(g) && !/Last register count/.test(g), g.slice(0, 400));
  } else {
    // A manager: Move to cash and the register's count, then undo both. No pay-back form anywhere.
    await page.locator("#register").getByRole("button", { name: "Move to cash" }).click();
    const mf = page.locator("form[aria-label='Move to cash']");
    await mf.locator("#mc-amount").fill("100");
    await mf.getByRole("button", { name: "Move ₱100 to cash" }).click();
    await page.waitForURL(/moved=gcash/, { waitUntil: "commit" });
    await page.getByText("Move to cash recorded: the money is in the register now, out of GCash.").waitFor();
    let { k, reg: g } = await placesNow();
    check("manager moves ₱100 to cash: the register ₱1,686, GCash ₱500, Cash on hand unchanged ₱2,186",
      /^CASH ON HAND ₱2,186 register ₱1,686 · GCash ₱500$/i.test(k[1]) && /Moved to cash since opening \(₱100\)/.test(g), k.join(" | "));
    await count("register", "Count the register", "1686", /counted=register&diff=0&exp=168600/);
    check("manager counts the register: matches", /Register counted: matches the records \(₱1,686\)\./.test(await cardText("register")));
    const recent = await openRecent();
    check("manager: the move and the register count can be undone", /₱100 moved to cash from GCash/.test(recent) && /The register counted ₱1,686/.test(recent)
      && (await page.getByRole("button", { name: "Undo this count" }).count()) === 1 && (await page.getByRole("button", { name: "Undo this move to cash" }).count()) === 1, recent);
    await page.getByRole("button", { name: "Undo this count" }).click();
    await page.waitForURL(/counted=undone/, { waitUntil: "commit" });
    await page.getByText("Count undone.").waitFor();
    // (a fresh page: after a save the page keeps the folded list as it was, open)
    await goMoney();
    await openRecent();
    await page.getByRole("button", { name: "Undo this move to cash" }).click();
    await page.waitForURL(/moved=undone/, { waitUntil: "commit" });
    await page.getByText("Move to cash undone.").waitFor();
    ({ k } = await placesNow());
    check("manager: both undone, the register ₱1,586 again", /^CASH ON HAND ₱2,186 register ₱1,586 · GCash ₱600$/i.test(k[1]), k[1]);
    check("manager: no pay-back form, no Count GCash", (await page.locator("form[aria-label='Pay the owner back']").count()) === 0
      && (await page.getByRole("button", { name: "Pay back" }).count()) === 0 && (await page.getByRole("button", { name: "Count GCash" }).count()) === 0);
  }
  await goMoney();

  if (ROLE === "owner") {
    await page.locator("#next-restock").scrollIntoViewIfNeeded();
    check("money set aside: it asks how much for the next batch", (await page.getByText("How much should the shop set aside for the next batch?").count()) === 1);
    await page.fill("#sa-amount", "1000");
    check("…and says what spare cash that leaves", /Leaves ₱898 of spare cash/.test(await page.locator("#sa-amount-h").innerText()));
    await page.getByRole("button", { name: "Set this amount aside" }).click();
    await page.waitForURL(/kept=1/, { waitUntil: "commit" });
    await page.getByText("Saved: that money is set aside for the next batch.").waitFor();
    const at = await landed("next-restock");
    check("…saved: the page lands on the card, its notice in view", at.ok, String(at.top));
    const d2 = await cardText("distributions");
    check("₱1,000 set aside lowers what the app allows to ₱898, until more is set aside", d2.includes(`The app allows up to ₱898 until you set more aside for Batch ${W.no}.`), d2.slice(0, 600));
    await page.getByRole("button", { name: "Record a payout" }).click();
    const rel = page.locator("form[aria-label='Record a payout']");
    check("a payout starts empty while Can pay out is ₱0", (await page.locator("#rel-amount").inputValue()) === "" && (await rel.locator(".field__warn").count()) === 0);
    await page.fill("#rel-amount", "500");
    const relText = txt(await rel.innerText());
    check("…above it, a warning says whose money it is; the shares and the app's limit under it",
      txt(await rel.locator(".field__warn").innerText()) === `That takes money ${W.needs}.` && /Owner gets ₱333\.33, manager ₱166\.67\. The app allows up to ₱898\./.test(relText), relText);
    await rel.getByRole("button", { name: "Pay out ₱500" }).click();
    await page.waitForURL(/released=1/, { waitUntil: "commit" });
    await page.getByText("Payout recorded.").waitFor();
    check("the owner records a payout", (await log()).some((l) => l.rpc === "release_profits" && l.body.p_amount_cents === 50000)
      && /Paid out ₱500 .*owner ₱333\.33 · manager ₱166\.67/i.test(await cardText("distributions")));
  } else {
    check("manager can't record a payout, and the card says so", (await page.getByRole("button", { name: "Record a payout" }).count()) === 0 && /Only the owner records payouts\./.test(dist));
  }

  // Cash flow
  await openReport("Cash flow", /view=cash/, "#cf-t");
  const cf = txt(await page.locator("#cf-t").locator("xpath=../..").innerText());
  check("cash flow: opening + money in − money out = closing", /Opening cash ₱0/.test(cf) && /Customer receipts ₱8,320/.test(cf) && /Paid for stock .*\(₱5,194\)/.test(cf) && /Stock paid with the owners' money or an investment \(₱4,800\) isn't cash/.test(cf) && cf.includes(`Closing cash ₱${ROLE === "owner" ? "1,686" : "2,186"}`)
      && (ROLE !== "owner" || /Payouts profit paid out to the owner and the manager \(₱500\)/.test(cf)), cf.slice(0, 300));
  check("cash flow: no sideways scroll", await noScroll());
  await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-cash.png` });

  // Balance, from Cash flow's own links to the other two statements.
  await page.getByRole("navigation", { name: "Same period" }).getByRole("link", { name: "Balance" }).click();
  await page.waitForURL(/view=balance/, { waitUntil: "commit" });
  await page.locator("#bs-t").waitFor();
  const bs = txt(await page.locator("#bs-t").locator("xpath=../..").innerText());
  const assets = /Total assets ₱([\d,]+)/.exec(bs)?.[1];
  const owed = /Owed \+ owners' share ₱([\d,]+)/.exec(bs)?.[1];
  check("balance: assets = owed + owners' share", !!assets && assets === owed, `${assets} vs ${owed}`);
  check("balance: inventory at landed cost", /Inventory at cost.*₱5,194/.test(bs), bs.slice(0, 200));
  await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-balance.png` });
  if (ROLE === "owner") {
    await page.getByRole("button", { name: "Record capital put in" }).click();
    await page.fill("#cap-amount", "5000");
    await page.fill("#cap-note", "Cash for December");
    await page.getByRole("button", { name: "Save capital" }).click();
    await page.waitForURL(/capital=added/, { waitUntil: "commit" });
    await page.getByText("Capital recorded.").waitFor();
    check("owner records capital put in", /₱5,000 put in/.test(await page.locator("#capital").innerText()));
  } else {
    check("manager can't record capital", (await page.getByRole("button", { name: "Record capital put in" }).count()) === 0);
  }

  // P&L
  await openReport("Profit & loss", /view=pl/, "#pl-t");
  const pl = txt(await page.locator("#pl").innerText());
  check("P&L: net sales → COGS → gross profit → expenses → tax → net profit",
    /Net sales ₱9,600/.test(pl) && /Cost of goods sold.*\(₱4,800\)/.test(pl) && /Gross profit ₱4,800 50\.0%/.test(pl) && /Supplies \(₱300\)/.test(pl) && /Percentage tax \(3%, est\.\) \(₱288\)/.test(pl) && /Net profit before income tax ₱3,572 37\.2%/.test(pl), pl.slice(0, 400));
  await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-pl.png` });
  if (ROLE === "owner") {
    await page.getByRole("button", { name: "Change tax rate" }).click();
    await page.fill("#tax-rate", "0");
    await page.getByRole("button", { name: "Save rate" }).click();
    await page.waitForURL(/tax=saved/, { waitUntil: "commit" });
    check("owner changes the tax rate", (await log()).some((l) => l.rpc === "set_tax_rate" && l.body.p_bp === 0));
  }

  // Period
  await page.selectOption("select[aria-label=Period]", { label: "Nov 2026" });
  await page.waitForURL(/period=2026-11/, { waitUntil: "commit" });
  await page.locator("#pl-t").waitFor();
  await page.waitForTimeout(300);
  check("picking a month asks for that month", (await log()).filter((l) => l.rpc === "finance_report").at(-1)?.body.p_from === "2026-11-01");
  await page.getByRole("navigation", { name: "Same period" }).getByRole("link", { name: "Cash flow" }).click();
  await page.waitForURL(/view=cash&period=2026-11/, { waitUntil: "commit" });
  await page.locator("#cf-t").waitFor();
  check("…and Same period opens Cash flow for that month too", (await page.locator("select[aria-label=Period]").inputValue()) === "2026-11"
    && (await log()).filter((l) => l.rpc === "finance_report").at(-1)?.body.p_from === "2026-11-01");

  // Batches
  await openReport("Profit by batch", /view=batches/, ".table--stack");
  check("profit by batch: running net profit, and a full statement for every batch",
    (await page.locator(".table--stack tbody tr").count()) >= 1 && (await page.locator(".fin-batch").count()) === (await page.locator(".table--stack tbody tr").count()));
  const stmt = txt(await page.locator(".fin-batch").first().innerText());
  check(ROLE === "owner" ? "profit by batch: no tax line once the rate is 0%" : "profit by batch: tax estimate line at 3%",
    ROLE === "owner" ? !/Percentage tax/.test(stmt) && /Net profit so far ₱4,535/.test(stmt) : /Percentage tax \(3%, est\.\) \(₱408\)/.test(stmt), stmt.slice(0, 500));
  check("profit by batch: no sideways scroll", await noScroll());
  check("no page errors", errors.length === 0, errors.join("; "));
  check("no unhandled calls", !(await log()).some((l) => l.unhandled), JSON.stringify((await log()).filter((l) => l.unhandled)));

  // Desktop, dark
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 1500 }, deviceScaleFactor: 1, colorScheme: "dark" });
  await ctx2.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const p2 = await ctx2.newPage();
  await p2.goto(`${B}/sales/pnl`);
  await p2.locator("#distributions").waitFor();
  await p2.screenshot({ path: `${DIR}/shots/fin-${ROLE}-desk-dark.png` });
  await p2.goto(`${B}/sales/pnl?view=cash`);
  await p2.locator(".fin-wf").waitFor();
  check("desktop: Cash flow draws the bridge, a bar a step", (await p2.locator(".fin-wf").isVisible()) && (await p2.locator(".fin-wf rect").count()) === (ROLE === "owner" ? 9 : 8)
    && (await p2.locator(".step-bridge").isVisible()) === false, String(await p2.locator(".fin-wf rect").count()));
  await browser.close();
  console.log(r.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
