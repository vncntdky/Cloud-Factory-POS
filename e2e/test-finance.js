// End-to-end: Sales → Finance (overview, P&L, cash flow, balance, batches). ROLE=owner|manager.
// The Inventory reserve card shows what to keep from the Next batch plan's range (batch_plan, asked for with the
// Overview's other calls): the mock's state A plan is short, so it says to keep Batch 4's Minimum (₱6,809.50);
// PLAN=otw (mock and suite) plans Batch 5 (Suggested ₱6,307.75, Minimum ₱4,864.75).
// Where the money is: the register (₱1,586), GCash (₱600 received, not counted yet), Maya and Bank unused. The owner
// puts in ₱1,000 to be paid back (Owed to the owner, Safe ₱0), pays it back, counts GCash (opening, short, over),
// moves ₱500 to cash with a ₱10 fee, counts the register, then undoes the move and the counts: back where it started.
// A manager moves to cash and counts the register, never GCash, and records no pay-back.
// OWED=1 RESERVE_DUE=1 (mock and suite): ₱1,244 of Batch 1 was the owner's money, to be paid back, and Finance asks for
// the next reserve: Safe ₱0, nothing can be paid back yet and why; the owner keeps ₱1,000 for the next restock, pays
// the ₱1,244 back (Safe ₱898), can't then mark it kept in (more paid back than lent), undoes the pay-back and marks it
// kept in instead.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const DIR = __dirname;
const ROLE = process.env.ROLE || "owner";
const OTW = process.env.PLAN === "otw";
const OWED = process.env.OWED === "1";
const log = async () => (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
const txt = (s) => s.replace(/\s+/g, " ");
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}${OTW ? " PLAN=otw" : ""}${OWED ? " OWED=1" : ""}: ${n}${x ? ` (${x})` : ""}`);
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
  await page.getByRole("link", { name: "Finance", exact: true }).click();
  await page.waitForURL(/\/sales\/pnl$/, { waitUntil: "commit" });
  await page.locator(".fin-wf").first().waitFor();
  const kpiTexts = async () => (await page.locator(".kpi").allInnerTexts()).map(txt);
  const cardText = async (id) => txt(await page.locator(`#${id}`).innerText());
  const goOverview = async () => {
    await page.goto(`${B}/sales/pnl`);
    await page.locator(".fin-wf").first().waitFor();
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
    // ₱1,244 of Batch 1 was the owner's money, to be paid back; Finance asks for the next reserve (RESERVE_DUE=1).
    // Cash ₱3,430 (₱1,244 more than usual: the fund paid that much less), GCash ₱600, so the register ₱2,830.
    let k = await kpiTexts();
    check("owed, reserve due: Safe ₱0 (the owner is paid back first), the register ₱2,830, Owed to the owner ₱1,244 with ₱0 to pay back now, Closing cash ₱3,430",
      k.length === 7 && /SAFE TO DISTRIBUTE ₱0 today · the owner is paid back first/i.test(k[0]) && /SHOULD BE IN THE REGISTER ₱2,830 cash in the drawer · GCash ₱600/i.test(k[1])
        && /OWED TO THE OWNER ₱1,244 can pay back now ₱0/i.test(k[2]) && /CLOSING CASH ₱3,430/i.test(k[6]), k.join(" | "));
    let owedCard = await cardText("owed");
    check("owed card: ₱1,244 owed, ₱3,142 after tax, suppliers and the reserve, ₱0 while the next reserve is due, and why",
      /Owed to the owner owner money to be paid back ₱1,244/.test(owedCard) && /Cash after tax, suppliers and the reserve ₱3,142/.test(owedCard)
        && /Can pay back now ₱0 while the next reserve is due ₱0/.test(owedCard)
        && /Set the inventory reserve for the next order first \(Inventory reserve\)\. Pay back then opens once cash after tax, suppliers and that reserve is above ₱0\./.test(owedCard)
        && /Pay the owner back first: payouts wait until this is ₱0\./.test(owedCard), owedCard);
    check("owed card: the reason links to the Inventory reserve", (await page.locator("#owed").getByRole("link", { name: "Inventory reserve" }).getAttribute("href")) === "#next-restock");
    const dist = await cardText("distributions");
    check("distributions: ₱3,142 after the reserves, owed to the owner (₱1,244) paid back first, spare ₱1,898, Safe ₱0 until the owner is paid back",
      /Cash ₱3,430/.test(dist) && /Cash after tax, suppliers and the reserve ₱3,142/.test(dist) && /Owed to the owner paid back first \(₱1,244\)/.test(dist)
        && /Spare cash ₱1,898/.test(dist) && /Safe to distribute the lower of profit kept and spare cash; ₱0 until the owner is paid back ₱0/.test(dist), dist.slice(0, 600));
    if (ROLE === "owner") {
      check("owner: Pay back can't be tapped yet; Record distribution says why (set the next reserve, then pay the owner back)",
        await page.locator("#owed").getByRole("button", { name: "Pay back" }).isDisabled()
          && await page.getByRole("button", { name: "Record distribution" }).isDisabled()
          && /Nothing is safe to distribute: set the next reserve, then pay the owner back\./.test(dist));
      // Keep ₱1,000 for the next restock: ₱2,142 left after the reserves, so the ₱1,244 can be paid back.
      await page.locator("#next-restock").scrollIntoViewIfNeeded();
      await page.fill("#sa-amount", "1000");
      await page.getByRole("button", { name: "Keep this amount" }).click();
      await page.waitForURL(/kept=1/, { waitUntil: "commit" });
      await page.getByText("Saved: the business keeps that for the next restock.").waitFor();
      k = await kpiTexts();
      owedCard = await cardText("owed");
      check("reserve kept: ₱1,244 can be paid back now (₱2,142 left after tax, suppliers and the reserve), Safe still ₱0",
        /OWED TO THE OWNER ₱1,244 can pay back now ₱1,244/i.test(k[2]) && /SAFE TO DISTRIBUTE ₱0/i.test(k[0])
          && /Cash after tax, suppliers and the reserve ₱2,142/.test(owedCard) && /Can pay back now the lower of the two ₱1,244/.test(owedCard)
          && /Nothing is safe to distribute until the owner is paid back \(₱1,244 can be paid back now\)\./.test(await cardText("distributions")), `${k[2]} | ${owedCard}`);
      await page.locator("#owed").getByRole("button", { name: "Pay back" }).click();
      const pbf = page.locator("form[aria-label='Pay the owner back']");
      check("pay back starts at ₱1,244, today, from Cash", /^1244(\.00)?$/.test(await pbf.locator("#pb-amount").inputValue()) && (await pbf.locator("#pb-date").inputValue()) === todayIso
        && (await pbf.getByRole("radiogroup", { name: "Paid from" }).getByRole("radio", { name: "Cash", exact: true }).getAttribute("aria-checked")) === "true");
      await pbf.getByRole("button", { name: "Pay back ₱1,244" }).click();
      await page.waitForURL(/paidback=1/, { waitUntil: "commit" });
      await page.getByText("Pay-back recorded.").waitFor();
      k = await kpiTexts();
      check("paid back: Safe ₱898 (₱2,186 − ₱288 tax − ₱1,000 reserve), no Owed KPI, Closing cash ₱2,186",
        k.length === 6 && /SAFE TO DISTRIBUTE ₱898/i.test(k[0]) && /CLOSING CASH ₱2,186/i.test(k[5]), k.join(" | "));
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
      // Undo the pay-back, then mark it kept in: owner capital ₱6,044, nothing owed, Safe up to the spare cash.
      await goOverview();
      await page.getByRole("button", { name: "Undo this pay-back" }).click();
      await page.waitForURL(/paidback=undone/, { waitUntil: "commit" });
      await page.getByText("Pay-back undone: that money is owed to the owner again.").waitFor();
      check("pay-back undone: owed ₱1,244 again", /OWED TO THE OWNER ₱1,244/i.test((await kpiTexts())[2]));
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
      await goOverview();
      k = await kpiTexts();
      check("…and Safe to distribute is the lower of profit kept and spare cash again: ₱2,142", k.length === 6 && /SAFE TO DISTRIBUTE ₱2,142/i.test(k[0]), k[0]);
    } else {
      check("manager: no Pay back, only the owner records one; no Record distribution",
        (await page.locator("#owed").getByRole("button", { name: "Pay back" }).count()) === 0 && /Only the owner records a pay-back\./.test(owedCard)
          && (await page.getByRole("button", { name: "Record distribution" }).count()) === 0);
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

  const kpis = await kpiTexts();
  check("overview: safe to distribute = lower of profit kept and spare cash", /SAFE TO DISTRIBUTE ₱1,898/i.test(kpis[0]), kpis[0]);
  check("overview: what the register should hold today, and GCash beside it", /SHOULD BE IN THE REGISTER ₱1,586 cash in the drawer · GCash ₱600/i.test(kpis[1]), kpis[1]);
  check("overview: nothing owed to the owner, so no Owed KPI; net sales, gross margin, net profit, closing cash in every place",
    kpis.length === 6 && /₱9,600/.test(kpis[2]) && /50\.0%/.test(kpis[3]) && /₱3,572/.test(kpis[4]) && /37\.2%/.test(kpis[4]) && /₱2,186 register, GCash, Maya and bank/.test(kpis[5]), kpis.slice(2).join(" | "));
  const reg = await cardText("register");
  check("where the money is: the register, GCash (₱600 received, not counted yet), Maya and Bank not used yet, all money = Closing cash",
    /Where the money is/.test(reg) && /Register cash in the drawer: what it should hold today ₱1,586/.test(reg) && /GCash not counted yet ₱600/.test(reg)
      && /Received since opening ₱600/.test(reg) && /Maya and Bank: nothing received yet\./.test(reg) && /All money same as Closing cash ₱2,186/.test(reg)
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
  check("overview: cash bridge has 8 bars", (await page.locator(".fin-wf rect").count()) === 8);
  check("overview: receivables by age name who owes", /BUYER A ₱960/.test(await page.locator("#ar-t").locator("xpath=../..").innerText()));
  check("overview: no sideways scroll", await noScroll());
  await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-overview.png`, fullPage: false });
  const dist = txt(await page.locator("#distributions").innerText());
  check("distributions card shows the reserves", /Tax reserve.*\(₱288\)/.test(dist) && /Spare cash ₱1,898/.test(dist), dist.slice(0, 220));
  // The Inventory reserve: one line from the Next batch plan, owner and manager (both see costs and set the reserve).
  const planLine = page.locator("#next-restock .set-aside__plan");
  // textContent: innerText puts a space before the link's pending bar (an absolute box); the page shows none.
  const planText = (await planLine.count()) === 1 ? txt((await planLine.textContent()) ?? "").trim() : "";
  check(OTW ? "inventory reserve: Batch 5's Suggested ₱6,308, at least its Minimum ₱4,865, from Restock → Next batch"
            : "inventory reserve: the plan is short, so keep at least Batch 4's Minimum ₱6,810, from Restock → Next batch",
    planText === (OTW ? "Batch 5: Suggested ₱6,308, at least ₱4,865 (Restock → Next batch)." : "Batch 4: at least its Minimum, ₱6,810 (Restock → Next batch)."),
    planText);
  check("…its link opens Restock's Next batch card", (await planLine.getByRole("link", { name: "Restock → Next batch" }).getAttribute("href")) === "/restock#next-batch");
  // The form starts at the plan's amount (the Minimum when the fund pays less, else the Suggested), up to the whole peso
  // as the line above says (never below the figure), its first quick amount, not at the last batch's cost; Same as
  // Batch 2, All spare cash and Nothing follow.
  const chips = (await page.locator('#next-restock [aria-label="Quick amounts"] .filter-chip').allInnerTexts()).map(txt);
  const startsAt = await page.locator("#sa-amount").inputValue();
  check(OTW ? "inventory reserve: the amount starts at Batch 5's Suggested up to the whole peso (₱6,307.75 → 6308), the first quick amount, picked"
            : "inventory reserve: the amount starts at Batch 4's Minimum up to the whole peso (₱6,809.50 → 6810), the first quick amount, picked; not the last batch's ₱4,950",
    startsAt === (OTW ? "6308" : "6810")
      && chips[0] === (OTW ? "Batch 5 Suggested · ₱6,308" : "Batch 4 Minimum · ₱6,810") && /^Same as Batch 2 · ₱4,950$/.test(chips[1] ?? "")
      && (await page.locator('#next-restock [aria-label="Quick amounts"] .filter-chip').first().getAttribute("aria-pressed")) === "true",
    `${startsAt} | ${chips.join(" | ")}`);
  check("…the line under it says how much more than the spare cash it is (₱1,898 spare)",
    txt(await page.locator("#sa-amount-h").innerText()) === `That's ${OTW ? "₱4,410" : "₱4,912"} more than the spare cash now. Nothing can be distributed until sales cover it.`,
    await page.locator("#sa-amount-h").innerText());
  // Tap areas: "Before a payout, read Risk → Payout" on a line of its own is 44 px tall; "Restock → Next batch" in the
  // reserve's sentence is taller than its line, and its tap area stops short of the quick amounts under it.
  const tapH = Math.round((await page.getByRole("link", { name: "Before a payout, read Risk → Payout" }).boundingBox()).height);
  const inLine = await planLine.getByRole("link", { name: "Restock → Next batch" }).evaluate((a) => {
    const r = a.getBoundingClientRect();
    const next = document.querySelector('#next-restock [aria-label="Quick amounts"], #next-restock .btn');
    return { h: Math.round(r.height), gap: next ? Math.round(next.getBoundingClientRect().top - r.bottom) : null };
  });
  check("tap areas: the payout link 44 px; the plan line's link at least 32 px, clear of the quick amounts",
    tapH >= 44 && inLine.h >= 32 && inLine.gap !== null && inLine.gap >= 0, `${tapH} ${JSON.stringify(inLine)}`);
  check("…the plan is asked for once with the Overview", (await log()).filter((l) => l.rpc === "batch_plan").length === 1);

  // The money places, then back where it started (cash ₱2,186: the register ₱1,586, GCash ₱600).
  const placesNow = async () => ({ k: await kpiTexts(), reg: await cardText("register") });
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

    // 2. The overview: nothing is safe to distribute until the owner is paid back.
    await goOverview();
    let { k, reg: g } = await placesNow();
    check("owed ₱1,000: Safe ₱0 (the owner is paid back first), the register ₱2,586, Owed to the owner ₱1,000 (can pay back now ₱1,000), Closing cash ₱3,186",
      k.length === 7 && /SAFE TO DISTRIBUTE ₱0 today · the owner is paid back first/i.test(k[0]) && /SHOULD BE IN THE REGISTER ₱2,586/i.test(k[1])
        && /OWED TO THE OWNER ₱1,000 can pay back now ₱1,000/i.test(k[2]) && /CLOSING CASH ₱3,186/i.test(k[6]), k.join(" | "));
    check("…the Owed KPI goes to the Owed to the owner card", (await page.locator(".kpi", { hasText: /Owed to the owner/i }).getAttribute("href")) === "#owed");
    const d1 = await cardText("distributions");
    check("distributions: ₱2,898 after tax, suppliers and the reserve, owed to the owner (₱1,000) paid back first, spare ₱1,898, Safe ₱0, and why",
      /Cash after tax, suppliers and the reserve ₱2,898/.test(d1) && /Owed to the owner paid back first \(₱1,000\)/.test(d1) && /Spare cash ₱1,898/.test(d1)
        && /Safe to distribute the lower of profit kept and spare cash; ₱0 until the owner is paid back ₱0/.test(d1)
        && /Nothing is safe to distribute until the owner is paid back \(₱1,000 can be paid back now\)\./.test(d1), d1.slice(0, 700));
    let o = await cardText("owed");
    check("owed card: owed ₱1,000, ₱2,898 after the reserves, can pay back now ₱1,000 (the lower of the two)",
      /Owed to the owner owner money to be paid back ₱1,000/.test(o) && /Cash after tax, suppliers and the reserve ₱2,898/.test(o) && /Can pay back now the lower of the two ₱1,000/.test(o), o);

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
    ({ k, reg: g } = await placesNow());
    check("paid back: Safe ₱1,898 again, the register ₱1,586, no Owed KPI, Closing cash ₱2,186",
      k.length === 6 && /SAFE TO DISTRIBUTE ₱1,898/i.test(k[0]) && /SHOULD BE IN THE REGISTER ₱1,586/i.test(k[1]) && /CLOSING CASH ₱2,186/i.test(k[5]), k.join(" | "));
    o = await cardText("owed");
    check("owed card: ₱0 owed, the pay-back listed with its day, edit and undo", /Owed to the owner owner money to be paid back ₱0/.test(o) && new RegExp(`Paid back ₱1,000 ${dmw(todayIso)}`, "i").test(o)
      && /So far paid back: ₱1,000\./.test(o) && (await page.getByRole("button", { name: "Undo this pay-back" }).count()) === 1, o);
    check("cash bridge gains Paid back to the owner (9 bars)", (await page.locator(".fin-wf rect").count()) === 9);
    await page.locator("#register summary", { hasText: "How the register figure is worked out" }).click();
    const how2 = txt(await page.locator("#register details", { hasText: "How the register figure is worked out" }).innerText());
    check("how the register figure is worked out: owner money in ₱1,000 and paid back (₱1,000)",
      /Owner money put into the register ₱1,000/.test(how2) && /Paid back to the owner \(₱1,000\)/.test(how2) && /Should be in the register ₱1,586/.test(how2), how2);

    // 4. GCash's first count (its opening count): ₱590, ₱10 less than the records.
    let hint = await count("gcash", "Count GCash", "590", /counted=gcash&diff=-1000&exp=60000&kind=opening/);
    check("count GCash: the records say ₱600; enter the day's payments first", /The records say ₱600\. Enter the day's GCash payments first, then count\./.test(hint), hint);
    ({ k, reg: g } = await placesNow());
    check("opening count: GCash set to ₱590; the other ₱10 taken as moved to the drawer or spent",
      /GCash set to ₱590 \(opening count\)\. The other ₱10 the records had in GCash is taken as already moved to the drawer or spent\./.test(g), g.slice(0, 300));
    check("…GCash ₱590 from its count, the register ₱1,596 (₱10 more)", new RegExp(`GCash counted ₱590 on ${dmw(todayIso)} \\(opening count\\) ₱590 Received since the count ₱0`).test(g)
      && /SHOULD BE IN THE REGISTER ₱1,596 cash in the drawer · GCash ₱590/i.test(k[1]) && /Register cash in the drawer: what it should hold today ₱1,596/.test(g), `${k[1]} | ${g.slice(0, 500)}`);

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
    check("…and the database refuses it", /GCash holds only ₱590\.00 in the records\. If it really holds more, the owner counts it first \(Finance → Where the money is\)\./.test(no), no);
    await mf.locator("#mc-amount").fill("500");
    await mf.locator("#mc-fee").fill("10");
    await mf.locator("#mc-note").fill("Partner outlet");
    await mf.getByRole("button", { name: "Move ₱500 to cash" }).click();
    await page.waitForURL(/moved=gcash/, { waitUntil: "commit" });
    await page.getByText("Move to cash recorded: the money is in the register now, out of GCash.").waitFor();
    const mv = (await log()).filter((l) => l.rpc === "move_to_cash").at(-1)?.body;
    check("move sent: from GCash, ₱500, fee ₱10, today, the note", mv?.p_from === "gcash" && mv?.p_amount_cents === 50000 && mv?.p_fee_cents === 1000 && mv?.p_on === todayIso && mv?.p_note === "Partner outlet", JSON.stringify(mv));
    ({ k, reg: g } = await placesNow());
    check("moved: the register ₱2,096, GCash ₱80 (₱590 − ₱500 − ₱10 fee), Closing cash ₱2,176, net profit ₱3,562, Safe ₱1,888",
      /SHOULD BE IN THE REGISTER ₱2,096 cash in the drawer · GCash ₱80/i.test(k[1]) && /CLOSING CASH ₱2,176/i.test(k[5]) && /₱3,562/.test(k[4]) && /SAFE TO DISTRIBUTE ₱1,888/i.test(k[0])
        && /Paid from GCash since the count with fees \(₱10\)/.test(g) && /Moved to cash since the count \(₱500\)/.test(g), `${k.join(" | ")} | ${g.slice(0, 600)}`);

    // 6. GCash counted again: ₱70, ₱10 short. The register's figure carries it until the next register count.
    await count("gcash", "Count GCash", "70", /counted=gcash&diff=-1000&exp=8000/);
    ({ k, reg: g } = await placesNow());
    check("GCash ₱10 short: what to record, and the register ₱2,106 carries it",
      /GCash is ₱10 short of the records\. If a fee or payment came out of GCash, record it \(Expenses or its batch, Paid from GCash\)\. If money was taken out as cash, record Move to cash\./.test(g)
        && new RegExp(`The register's figure includes the ₱10 that the GCash count of ${dmw(todayIso)} found short, until the next register count\\.`).test(g)
        && /SHOULD BE IN THE REGISTER ₱2,106/i.test(k[1]), g.slice(0, 700));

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
        && /SHOULD BE IN THE REGISTER ₱2,091/i.test(k[1]), g.slice(0, 600));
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
    ({ k, reg: g } = await placesNow());
    check("move undone: Closing cash ₱2,186, Safe ₱1,898, net profit ₱3,572, GCash ₱85, the register ₱2,101",
      /CLOSING CASH ₱2,186/i.test(k[5]) && /SAFE TO DISTRIBUTE ₱1,898/i.test(k[0]) && /₱3,572/.test(k[4]) && /SHOULD BE IN THE REGISTER ₱2,101 cash in the drawer · GCash ₱85/i.test(k[1]), k.join(" | "));
    // 10. Undo every count, newest first: back where it started.
    for (let n = 0; n < 4; n++) {
      await goOverview();
      await openRecent();
      await page.getByRole("button", { name: "Undo this count" }).first().click();
      await page.waitForURL(/counted=undone/, { waitUntil: "commit" });
      await page.getByText("Count undone.").waitFor();
    }
    ({ k, reg: g } = await placesNow());
    check("counts undone: GCash not counted yet ₱600, the register ₱1,586, nothing recent",
      /GCash not counted yet ₱600/.test(g) && /SHOULD BE IN THE REGISTER ₱1,586 cash in the drawer · GCash ₱600/i.test(k[1]) && !/Recent moves and counts/.test(g) && !/Last register count/.test(g), g.slice(0, 400));
  } else {
    // A manager: Move to cash and the register's count, then undo both. No pay-back form anywhere.
    await page.locator("#register").getByRole("button", { name: "Move to cash" }).click();
    const mf = page.locator("form[aria-label='Move to cash']");
    await mf.locator("#mc-amount").fill("100");
    await mf.getByRole("button", { name: "Move ₱100 to cash" }).click();
    await page.waitForURL(/moved=gcash/, { waitUntil: "commit" });
    await page.getByText("Move to cash recorded: the money is in the register now, out of GCash.").waitFor();
    let { k, reg: g } = await placesNow();
    check("manager moves ₱100 to cash: the register ₱1,686, GCash ₱500, Closing cash unchanged ₱2,186",
      /SHOULD BE IN THE REGISTER ₱1,686 cash in the drawer · GCash ₱500/i.test(k[1]) && /CLOSING CASH ₱2,186/i.test(k[5]) && /Moved to cash since opening \(₱100\)/.test(g), k.join(" | "));
    await count("register", "Count the register", "1686", /counted=register&diff=0&exp=168600/);
    check("manager counts the register: matches", /Register counted: matches the records \(₱1,686\)\./.test(await cardText("register")));
    const recent = await openRecent();
    check("manager: the move and the register count can be undone", /₱100 moved to cash from GCash/.test(recent) && /The register counted ₱1,686/.test(recent)
      && (await page.getByRole("button", { name: "Undo this count" }).count()) === 1 && (await page.getByRole("button", { name: "Undo this move to cash" }).count()) === 1, recent);
    await page.getByRole("button", { name: "Undo this count" }).click();
    await page.waitForURL(/counted=undone/, { waitUntil: "commit" });
    await page.getByText("Count undone.").waitFor();
    // (a fresh page: after a save the page keeps the folded list as it was, open)
    await goOverview();
    await openRecent();
    await page.getByRole("button", { name: "Undo this move to cash" }).click();
    await page.waitForURL(/moved=undone/, { waitUntil: "commit" });
    await page.getByText("Move to cash undone.").waitFor();
    ({ k } = await placesNow());
    check("manager: both undone, the register ₱1,586 again", /SHOULD BE IN THE REGISTER ₱1,586 cash in the drawer · GCash ₱600/i.test(k[1]), k[1]);
    check("manager: no pay-back form, no Count GCash", (await page.locator("form[aria-label='Pay the owner back']").count()) === 0
      && (await page.getByRole("button", { name: "Pay back" }).count()) === 0 && (await page.getByRole("button", { name: "Count GCash" }).count()) === 0);
  }
  await goOverview();

  if (ROLE === "owner") {
    await page.locator("#next-restock").scrollIntoViewIfNeeded();
    check("inventory reserve asks for a decision", (await page.getByText("How much should the business keep for the next restock?").count()) === 1);
    await page.fill("#sa-amount", "1000");
    check("reserve hint shows spare cash left", /Leaves ₱898 of spare cash/.test(await page.locator("#sa-amount-h").innerText()));
    await page.getByRole("button", { name: "Keep this amount" }).click();
    await page.waitForURL(/kept=1/, { waitUntil: "commit" });
    await page.getByText("Saved: the business keeps that for the next restock.").waitFor();
    const hero = txt(await page.locator(".kpi").first().innerText());
    check("keeping ₱1,000 lowers safe to distribute to ₱898", /₱898/.test(hero), hero);
    await page.getByRole("button", { name: "Record distribution" }).click();
    await page.fill("#rel-amount", "500");
    await page.locator("form[aria-label='Record distribution'] button[type=submit]").click();
    await page.waitForURL(/released=1/, { waitUntil: "commit" });
    await page.getByText("Distribution recorded.").waitFor();
    check("owner records a distribution", (await log()).some((l) => l.rpc === "release_profits" && l.body.p_amount_cents === 50000));
  } else {
    check("manager can't record distributions", (await page.getByRole("button", { name: "Record distribution" }).count()) === 0);
  }

  // Cash flow
  await page.locator(".fin-views").getByRole("link", { name: "Cash flow" }).click();
  await page.waitForURL(/view=cash/, { waitUntil: "commit" });
  await page.locator("#cf-t").waitFor();
  const cf = txt(await page.locator("#cf-t").locator("xpath=../..").innerText());
  check("cash flow: opening + money in − money out = closing", /Opening cash ₱0/.test(cf) && /Customer receipts ₱8,320/.test(cf) && /Paid for stock .*\(₱5,194\)/.test(cf) && /Stock paid with the owners' money or an investment \(₱4,800\) isn't cash/.test(cf) && /Closing cash ₱/.test(cf), cf.slice(0, 300));
  check("cash flow: no sideways scroll", await noScroll());
  await page.screenshot({ path: `${DIR}/shots/fin-${ROLE}-cash.png` });

  // Balance
  await page.locator(".fin-views").getByRole("link", { name: "Balance" }).click();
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
  await page.locator(".fin-views").getByRole("link", { name: "Profit & loss" }).click();
  await page.waitForURL(/view=pl/, { waitUntil: "commit" });
  await page.locator("#pl-t").waitFor();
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

  // Batches
  await page.locator(".fin-views").getByRole("link", { name: "Batches" }).click();
  await page.waitForURL(/view=batches/, { waitUntil: "commit" });
  await page.locator(".table--stack").waitFor();
  check("batches view: running net profit, and a full statement for every batch",
    (await page.locator(".table--stack tbody tr").count()) >= 1 && (await page.locator(".fin-batch").count()) === (await page.locator(".table--stack tbody tr").count()));
  const stmt = txt(await page.locator(".fin-batch").first().innerText());
  check(ROLE === "owner" ? "batches view: no tax line once the rate is 0%" : "batches view: tax estimate line at 3%",
    ROLE === "owner" ? !/Percentage tax/.test(stmt) && /Net profit so far ₱4,535/.test(stmt) : /Percentage tax \(3%, est\.\) \(₱408\)/.test(stmt), stmt.slice(0, 500));
  check("batches view: no sideways scroll", await noScroll());
  check("no page errors", errors.length === 0, errors.join("; "));
  check("no unhandled calls", !(await log()).some((l) => l.unhandled), JSON.stringify((await log()).filter((l) => l.unhandled)));

  // Desktop, dark
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 1500 }, deviceScaleFactor: 1, colorScheme: "dark" });
  await ctx2.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const p2 = await ctx2.newPage();
  await p2.goto(`${B}/sales/pnl`);
  await p2.locator(".fin-wf").first().waitFor();
  await p2.screenshot({ path: `${DIR}/shots/fin-${ROLE}-desk-dark.png` });
  await browser.close();
  console.log(r.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
