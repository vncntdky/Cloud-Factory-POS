// End-to-end: expenses, added from Stock → Batches, from the top of Sales → Money and of Sales → Expenses, and from Reports →
// Profit by batch; the filter,
// removing one, and Paid from (money out of GCash can't be more than it holds).
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${n}${x ? ` (${x})` : ""}`);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const add = async (charge, category, amount, note) => {
    // A button that opens the form where it is; on Sales → Expenses the one at the top of the page.
    await page.getByRole("button", { name: "Add expense" }).or(page.locator(".topbar").getByRole("link", { name: "Add expense" })).click();
    await page.selectOption("#exp-batch", charge === "General" ? "" : { label: charge });
    await page.selectOption("#exp-category", category);
    await page.fill("#exp-amount", amount);
    await page.fill("#exp-note", note);
    await page.getByRole("button", { name: "Save expense" }).click();
  };

  // 1. From Stock → Batches. Its sub-menu has no Expenses any more: that is under Sales (below).
  await page.goto(`${B}/restock?view=batches`);
  const subMenu = async (label) => (await page.locator(`nav.segmented[aria-label="${label}"] a`).evaluateAll((els) =>
    els.map((a) => `${a.innerText.trim()} ${a.getAttribute("href")}${a.getAttribute("aria-current") === "page" ? " (lit)" : ""}`))).join(" | ");
  const stock = await subMenu("Stock");
  check("Stock → Batches: On the shelf | Next batch | Batches, Batches lit", stock === "On the shelf /inventory | Next batch /restock | Batches /restock?view=batches (lit)", stock);
  await add("Batch 1 · Cloud Supply", "other", "300", "Courier, Batch 1");
  await page.waitForURL(/view=batches&expense=added/, { waitUntil: "commit" });
  check("expense added from Stock → Batches", await page.getByText("Expense saved.").waitFor({ timeout: 10000 }).then(() => true, () => false));
  let log = (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
  check("it's charged to Batch 1", log.some((l) => l.rpc === "add_expense" && l.body.p.batch_id === "bbbbbbbb-0000-4000-8000-000000000001" && l.body.p.amount_cents === 30000));
  await page.screenshot({ path: __dirname + "/shots/exp-batches.png", fullPage: true });

  // 2. Sales → Money: Add expense at the top opens the form, ready to fill in, on Expenses. Then a general expense, the
  // list and the filter.
  const top = page.locator(".topbar").getByRole("link", { name: "Add expense" });
  const form = page.getByRole("form", { name: "Add expense" });
  const onScreen = async (l) => { const b = await l.boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= 844 - 76; };
  await page.goto(`${B}/sales/pnl`);
  let sales = await subMenu("Sales");
  check("Money: Add expense at the top, and Expenses in the Sales switch, both on the first screen", sales === "Today /sales | Money /sales/pnl (lit) | Expenses /restock/expenses | Reports /sales/reports"
    && (await onScreen(top)) && (await onScreen(page.locator('nav[aria-label="Sales"] a[href="/restock/expenses"]'))), sales);
  await top.click();
  await page.waitForURL(/\/restock\/expenses\?add=1$/, { waitUntil: "commit" });
  await form.waitFor();
  sales = await subMenu("Sales");
  check("it opens the form on Expenses, with what it was for and the amount on the first screen", (await onScreen(page.locator("#exp-category"))) && (await onScreen(page.locator("#exp-amount")))
    && sales === "Today /sales | Money /sales/pnl | Expenses /restock/expenses (lit) | Reports /sales/reports" && (await page.locator(".topbar--back").count()) === 0, sales);
  check("while the form is open there is no second Add expense", (await page.getByText("Add expense", { exact: true }).count()) === 0);
  await form.getByRole("link", { name: "Cancel" }).click();
  await page.waitForURL(/\/restock\/expenses$/, { waitUntil: "commit" });
  await top.waitFor();
  check("Cancel closes it and leaves the list, with Add expense at the top again", (await form.count()) === 0 && (await onScreen(top)));
  await page.goBack();
  await page.waitForURL(`${B}/sales/pnl`, { waitUntil: "commit" });
  check("Back after Cancel is Money, not the form again", (await page.locator("h1").innerText()) === "Money");
  // With a batch picked, the form starts on that batch and comes back to its list.
  await page.goto(`${B}/restock/expenses?batch=bbbbbbbb-0000-4000-8000-000000000001`);
  await top.click();
  await page.waitForURL(/batch=bbbbbbbb-0000-4000-8000-000000000001&add=1$/, { waitUntil: "commit" });
  await form.waitFor();
  check("with Batch 1 picked, the form starts on Batch 1", (await page.locator("#exp-batch option:checked").innerText()) === "Batch 1 · Cloud Supply");
  await form.getByRole("link", { name: "Cancel" }).click();
  await page.waitForURL(/\/restock\/expenses\?batch=bbbbbbbb-0000-4000-8000-000000000001$/, { waitUntil: "commit" });
  await page.goto(`${B}/restock/expenses`);
  // The form stays open, with what was typed, while the list under it changes; saved, it is closed, and Back is Money.
  await page.goto(`${B}/sales/pnl`);
  await top.click();
  await page.waitForURL(/\/restock\/expenses\?add=1$/, { waitUntil: "commit" });
  await page.selectOption("#exp-category", "rent");
  await page.fill("#exp-amount", "8000");
  await page.fill("#exp-note", "November rent");
  await page.selectOption("#exp-filter", "bbbbbbbb-0000-4000-8000-000000000001");
  await page.waitForURL(/batch=bbbbbbbb-0000-4000-8000-000000000001&add=1$/, { waitUntil: "commit" });
  // The list picked shows once the page has come in.
  await page.waitForFunction(() => document.querySelector("#exp-filter").value.startsWith("bbbbbbbb"));
  await page.selectOption("#exp-filter", "");
  await page.waitForURL(/\/restock\/expenses\?add=1$/, { waitUntil: "commit" });
  await page.waitForFunction(() => document.querySelector("#exp-filter").value === "");
  const typed = [await page.inputValue("#exp-category"), await page.inputValue("#exp-amount"), await page.inputValue("#exp-note"), await page.inputValue("#exp-batch")].join(" | ");
  check("picking another list keeps the form open, with what was typed", typed === "rent | 8000 | November rent | ", typed);
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.waitForURL(/\/restock\/expenses\?expense=added/, { waitUntil: "commit" });
  await page.getByText("Expense saved.").waitFor();
  check("saved: the form is closed and the list shows", (await form.count()) === 0 && (await onScreen(top)));
  let rows = await page.locator("ul.list > li").allInnerTexts();
  check("expenses page lists both, with where they're charged", rows.some((x) => /Rent/.test(x) && /General/.test(x) && /₱8,000/.test(x)) && rows.some((x) => /Other expenses/.test(x) && /Batch 1 · Cloud Supply/.test(x) && /₱300/.test(x)), rows.map((x) => x.replace(/\s+/g, " ")).join(" | "));
  check("total ₱8,300, general ₱8,000", /₱8,300/.test(await page.locator(".kpi").nth(0).innerText()) && /₱8,000/.test(await page.locator(".kpi").nth(2).innerText()));
  await page.selectOption("#exp-filter", "general");
  await page.waitForURL(/batch=general/, { waitUntil: "commit" });
  rows = await page.locator("ul.list > li").allInnerTexts();
  check("filter: General only", rows.length === 1 && /Rent/.test(rows[0]));
  await page.screenshot({ path: __dirname + "/shots/exp-page.png", fullPage: true });

  // 3. Reports → Profit by batch: general expenses come off the shop total; add from there
  await page.goto(`${B}/sales/pnl?view=batches`);
  let t = (await page.locator('section[aria-labelledby="pnl-exp-t"] .pnl').innerText()).replace(/\s+/g, " ");
  check("Profit by batch: each general expense is listed, then their total", /Rent [^(]*November rent ₱8,000 General expenses \(not in a batch\) \(₱8,000\)/.test(t), t);
  const foot = (await page.locator(".table--stack tfoot").innerText()).replace(/\s+/g, " ");
  const m = foot.match(/General expenses \(not in a batch\) −₱8,000 Not in any batch .* (−?₱[\d,.]+) Shop net profit so far (−?₱[\d,.]+)/);
  const num = (x) => Number(x.replace(/[₱,]/g, "").replace("−", "-"));
  check("running total: general expenses come off, down to the shop's net profit", !!m, foot);
  check("shop net profit is the Profit & loss figure", !!m && Math.abs(num(m[2]) - (3572 - 8000 - 300)) < 0.01, m ? m[2] : foot);
  check("totals show the shop's net profit so far", (await page.locator('[aria-label="Whole shop"] .kpi', { hasText: /Shop net profit so far/i }).count()) === 1);
  await add("General", "utilities", "1500", "Electricity");
  await page.waitForURL(/\/sales\/pnl\?view=batches&expense=added/, { waitUntil: "commit" });
  await page.getByText("Expense saved.").waitFor();
  t = (await page.locator('section[aria-labelledby="pnl-exp-t"] .pnl').innerText()).replace(/\s+/g, " ");
  check("expense added from Profit by batch", /Utilities [^(]*Electricity ₱1,500/.test(t) && /General expenses \(not in a batch\) \(₱9,500\)/.test(t), t);
  await page.screenshot({ path: __dirname + "/shots/exp-pnl.png", fullPage: true });

  // 4. Remove from the Expenses page
  await page.goto(`${B}/restock/expenses`);
  await page.getByRole("button", { name: "Remove Electricity expense" }).click();
  await page.waitForURL(/expense=removed/, { waitUntil: "commit" });
  check("remove an expense", (await page.getByText("Electricity").count()) === 0);

  // 5. Paid from: Cash for most expenses; Payment fees switch it to GCash (until someone picks). Money out of GCash
  // can't be more than GCash holds in the records (₱600 in the mock).
  await top.click();
  await form.waitFor();
  const from = page.getByRole("radiogroup", { name: "Paid from" });
  const picked = async () => (await from.locator("[aria-checked=true]").allInnerTexts()).join("");
  check("a new expense is paid from Cash (the register)", (await picked()) === "Cash" && (await from.getByRole("radio").allInnerTexts()).join(" · ") === "Cash · GCash · Maya · Bank");
  await page.selectOption("#exp-category", "fees");
  check("Payment fees switch Paid from to GCash", (await picked()) === "GCash");
  await page.fill("#exp-amount", "700");
  await page.fill("#exp-note", "GCash fees Nov");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.getByText("GCash holds only ₱600.00 in the records.", { exact: false }).waitFor();
  check("more than GCash holds is refused, saying what it holds", true);
  await page.fill("#exp-amount", "25");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.waitForURL(/expense=added/, { waitUntil: "commit" });
  await page.getByText("Expense saved.").waitFor();
  log = (await (await fetch("http://127.0.0.1:54321/__log")).json()).log;
  check("sent: Payment fees ₱25 from GCash", log.some((l) => l.rpc === "add_expense" && l.body.p.category === "fees" && l.body.p.amount_cents === 2500 && l.body.p.wallet === "gcash"));
  rows = (await page.locator("ul.list > li").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
  check("the expense says it was paid from GCash; one from the register says nothing", rows.some((x) => /Payment fees/.test(x) && /from GCash/.test(x) && /₱25/.test(x))
    && rows.some((x) => /Rent/.test(x) && !/from /.test(x)), rows.join(" | "));
  check("no page errors", errors.length === 0, errors.join("; "));
  console.log(r.join("\n"));
  await browser.close();
})();
