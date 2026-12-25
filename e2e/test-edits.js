// End-to-end: the owner edits money records — a payout, capital, an expense, batch details, the tax rate, the split. Each
// money record's edit shows where the money came from or went (Paid from / Put into), as saved. A manager edits expenses
// and batches, and sees the tax rate and the split without a way to change them.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const DIR = __dirname;
const ROLE = process.env.ROLE || "owner";
const B1 = "bbbbbbbb-0000-4000-8000-000000000001";
const log = async () => (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
const last = async (rpc) => (await log()).filter((l) => l.rpc === rpc).at(-1)?.body;
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => errors.push(e.message));

  if (ROLE === "owner") {
    // A payout: record, then edit
    await page.goto(`${B}/sales/pnl`);
    await page.getByRole("button", { name: "Record a payout" }).click();
    await page.fill("#rel-amount", "500");
    await page.locator("form[aria-label='Record a payout'] button[type=submit]").click();
    await page.waitForURL(/released=1/, { waitUntil: "commit" });
    await page.getByRole("button", { name: "Edit this payout" }).click();
    const f = page.locator("form[aria-label='Edit payout']");
    const checkedIn = async (form, legend) => (await form.getByRole("radiogroup", { name: legend }).locator("[aria-checked=true]").allInnerTexts()).join("");
    check("edit payout: Paid from shows where it was paid from (Cash)", (await checkedIn(f, "Paid from")) === "Cash");
    await f.locator("input[name=amount]").fill("800");
    // Up to what the app still allows (₱1,398 spare) plus this payout's own ₱500.
    const editHint = await f.locator(".field__hint").first().innerText();
    check("edit shows the most it can be and the new split", /^Up to ₱1,898\. Owner gets ₱533\.33, manager ₱266\.67\.$/.test(editHint.replace(/\s+/g, " ").trim()), editHint);
    await f.locator("input[name=released_on]").fill("2026-11-08");
    await f.locator("input[name=note]").fill("Week 1");
    await page.screenshot({ path: `${DIR}/shots/edit-release.png` });
    await f.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL(/released=edited/, { waitUntil: "commit" });
    await page.getByText("Payout updated.").waitFor();
    const b = await last("update_fund_release");
    check("payout edited: amount, date, note, still from Cash", b?.p_amount_cents === 80000 && b?.p_released_on === "2026-11-08" && b?.p_note === "Week 1" && b?.p_wallet === "cash", JSON.stringify(b));

    // Money → Settings: tax rate and split
    await page.locator("#settings").scrollIntoViewIfNeeded();
    const settings = async () => (await page.locator("#settings").innerText()).replace(/\s+/g, " ");
    check("Money's Settings card shows the tax rate, not confirmed yet, and the split", /Percentage tax on net sales not confirmed yet: ask your accountant, then save the rate 3%/.test(await settings()) && /owner 2\/3, manager 1\/3/.test(await settings()), await settings());
    await page.locator("#settings").getByRole("button", { name: "Change tax rate" }).click();
    check("…the form says when 0% is the answer", /3% is the usual percentage tax for shops that aren't VAT-registered\. Ask your accountant\. Save 0% only if none is due\./.test(await settings()), await settings());
    await page.fill("#tax-rate", "1.5");
    await page.screenshot({ path: `${DIR}/shots/edit-settings.png` });
    await page.getByRole("button", { name: "Save rate" }).click();
    await page.waitForURL(/tax=saved/, { waitUntil: "commit" });
    check("tax rate saved from Money, back on Money", (await last("set_tax_rate"))?.p_bp === 150 && !/view=pl/.test(page.url()), page.url());
    await page.getByText("Tax rate saved.").waitFor();
    check("…the card shows it, and no longer asks to confirm it", /Percentage tax on net sales for the tax estimate 1\.5%/.test(await settings()), await settings());
    await page.locator("#settings").getByRole("button", { name: "Change split" }).click();
    await page.locator("#settings input[name=owner_parts]").fill("1");
    await page.locator("#settings input[name=manager_parts]").fill("1");
    await page.locator("#settings").getByRole("button", { name: /Save split/ }).click();
    await page.waitForURL(/split=saved/, { waitUntil: "commit" });
    check("split saved from Money", (await last("set_profit_split"))?.p_owner_parts === 1);

    // Capital: add, then edit
    await page.goto(`${B}/sales/pnl?view=balance`);
    await page.getByRole("button", { name: "Record capital put in" }).click();
    await page.fill("#cap-amount", "5000");
    await page.getByRole("button", { name: "Save capital" }).click();
    await page.waitForURL(/capital=added/, { waitUntil: "commit" });
    await page.getByRole("button", { name: "Edit this capital entry" }).click();
    const c = page.locator("form[aria-label='Edit capital']");
    check("edit capital: Put into shows where it went (Cash)", (await checkedIn(c, "Put into")) === "Cash");
    await c.locator("input[name=amount]").fill("6000");
    await c.locator("input[name=note]").fill("Corrected");
    // It went into GCash after all.
    await c.getByRole("radiogroup", { name: "Put into" }).getByRole("radio", { name: "GCash" }).click();
    await c.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL(/capital=edited/, { waitUntil: "commit" });
    await page.getByText("Capital entry updated.").waitFor();
    const uc = await last("update_capital");
    check("capital edited: amount, note, into GCash", uc?.p_amount_cents === 600000 && uc?.p_wallet === "gcash" && /₱6,000 put in/.test(await page.locator("#capital").innerText())
      && /into GCash · Corrected/.test(await page.locator("#capital").innerText()), JSON.stringify(uc));
  }

  // Expense: add then edit (owner and manager)
  await page.goto(`${B}/restock/expenses`);
  await page.getByRole("button", { name: "Add expense" }).click();
  await page.selectOption("#exp-category", "rent");
  await page.fill("#exp-amount", "8000");
  await page.fill("#exp-note", "Nov rent");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.waitForURL(/expense=added/, { waitUntil: "commit" });
  await page.getByRole("button", { name: /Edit Nov rent expense/ }).click();
  const ef = page.locator("form[aria-label='Edit expense']");
  const efFrom = async () => (await ef.getByRole("radiogroup", { name: "Paid from" }).locator("[aria-checked=true]").allInnerTexts()).join("");
  check("edit expense: Paid from shows where it was paid from (Cash)", (await efFrom()) === "Cash");
  await ef.locator("select[name=category]").selectOption("fees");
  check("…changing the type keeps where it was paid from", (await efFrom()) === "Cash");
  await ef.locator("input[name=amount]").fill("750");
  await ef.locator("select[name=batch_id]").selectOption(B1);
  await page.screenshot({ path: `${DIR}/shots/edit-expense.png` });
  await ef.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/expense=edited/, { waitUntil: "commit" });
  await page.getByText("Expense updated.").waitFor();
  const eb = await last("update_expense");
  check("expense edited: type, amount, batch, still from Cash", eb?.p?.category === "fees" && eb?.p?.amount_cents === 75000 && eb?.p?.batch_id === B1 && eb?.p?.wallet === "cash", JSON.stringify(eb));

  // Batch details
  await page.goto(`${B}/restock/batches/${B1}`);
  await page.getByRole("button", { name: "Edit supplier, dates or note" }).click();
  await page.fill("#bd-supplier", "Vape Hub");
  await page.fill("#bd-note", "Receipt 1123");
  // The order day can't be after the arrival day.
  const arrived = await page.locator("#bd-date").inputValue();
  const after = new Date(Date.parse(arrived + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  await page.fill("#bd-ordered", after);
  await page.locator("form[aria-label='Edit batch details']").getByRole("button", { name: "Save changes" }).click();
  await page.getByText(/can't arrive before it was ordered/).waitFor();
  check("an order day after the arrival day is refused, saying why", true);
  const before = new Date(Date.parse(arrived + "T00:00:00Z") - 3 * 86400000).toISOString().slice(0, 10);
  await page.fill("#bd-ordered", before);
  await page.locator("form[aria-label='Edit batch details']").getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/details=saved/, { waitUntil: "commit" });
  await page.getByText("Batch details saved.").waitFor();
  check("batch details edited, with the day it was ordered", (await last("update_batch_details"))?.p?.supplier === "Vape Hub" && (await last("update_batch_details"))?.p?.ordered_on === before
    && /Vape Hub/.test(await page.locator("main").innerText()) && /ordered .*, 3 days to arrive/.test(await page.locator("main").innerText()));
  check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));

  if (ROLE === "manager") {
    // Home's "Ask the owner to confirm the tax rate" brings the manager here: the card shows both, only to read.
    await page.goto(`${B}/sales/pnl`);
    const set = (await page.locator("#settings").innerText()).replace(/\s+/g, " ");
    check("manager reads the tax rate and the split on Money, with nothing to change them; no payout edits",
      /Percentage tax on net sales not confirmed yet: .* 3%/.test(set) && /owner 2\/3, manager 1\/3/.test(set) && /Only the owner changes these\./.test(set)
        && (await page.locator("#settings").getByRole("button").count()) === 0 && (await page.locator("#settings input").count()) === 0
        && (await page.getByRole("button", { name: "Edit this payout" }).count()) === 0 && (await page.getByRole("button", { name: "Record a payout" }).count()) === 0, set);
  }
  check("no page errors", errors.length === 0, errors.join("; "));
  check("no unhandled calls", !(await log()).some((l) => l.unhandled), JSON.stringify((await log()).filter((l) => l.unhandled)));
  await browser.close();
  console.log(r.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
