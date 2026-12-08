// End-to-end: the Activity log (owner only). ROLE=owner|manager|cashier, with mock-restock.js on the same ROLE.
// The mock answers audit_feed from e2e/fixtures/audit_feed.json (make.sh: a delivery, two sales, a collection, a void, a
// price and low-stock level change, expenses, the tax rate, a staff role, a risk review, a move to cash from GCash with
// its fee, the register's and GCash's first counts, and one expense from before the log), filtered by p_tbl and p_actor
// as the database does; anyone but the owner gets the database's 42501.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const ROLE = process.env.ROLE || "owner";
const MANAGER = "33333333-3333-3333-3333-333333333333";
const feedCalls = async () => (await (await fetch("http://127.0.0.1:54321/__log")).json()).log.filter((l) => l.rpc === "audit_feed");
const txt = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  for (const [label, viewport] of [["desk", { width: 1280, height: 900 }], ["phone", { width: 360, height: 780 }]]) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const noScroll = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1));

    // How to get there: the side menu on a computer; on a phone, Settings & staff (never the tab bar).
    if (label === "desk") {
      await page.goto(`${B}/sales`);
      const nav = page.locator(".sidenav").getByRole("link", { name: "Activity log" });
      check(`${label}: Activity log in the side menu ${ROLE === "owner" ? "for the owner" : "hidden"}`, (await nav.count()) === (ROLE === "owner" ? 1 : 0));
      if (ROLE === "owner") {
        await nav.click();
        await page.waitForURL(/\/activity$/, { waitUntil: "commit" });
      }
    } else {
      await page.goto(`${B}/settings`);
      check(`${label}: not on the tab bar`, (await page.locator(".tabbar a").count()) > 0 && (await page.locator(".tabbar").getByText(/Activity/).count()) === 0);
      const link = page.locator("main").getByRole("link", { name: "Activity log" });
      check(`${label}: Settings ${ROLE === "owner" ? "& staff links to it" : "has no link to it"}`, (await link.count()) === (ROLE === "owner" ? 1 : 0));
      if (ROLE === "owner") {
        await link.click();
        await page.waitForURL(/\/activity$/, { waitUntil: "commit" });
      }
    }

    if (ROLE !== "owner") {
      await page.goto(`${B}/activity`);
      check(`${label}: /activity says it is for the owner, and asks the database for nothing`,
        (await page.getByText("The activity log is for the owner.").count()) === 1 && (await page.locator("main .list-row").count()) === 0
          && (await feedCalls()).length === 0);
      if (ROLE === "cashier" && label === "phone") {
        // Staff can't read earlier days' sales, so today's collections on them stay by method, total unchanged.
        await page.goto(`${B}/sales`);
        const col = txt(await page.locator(".stack-2").filter({ has: page.getByRole("heading", { name: "Collected on earlier unpaid sales" }) }).innerText());
        check(`${label}: Sales keeps collections by method when their sales are hidden from staff`,
          /Cash · 2 ₱800\.00/.test(col) && /GCash · 1 ₱200\.00/.test(col) && /Collected ₱1,000\.00/.test(col) && !/Buyer/.test(col), col);
      }
      await ctx.close();
      continue;
    }

    await page.locator("#act-list").waitFor();
    const rows = (await page.locator("main .list-row").allInnerTexts()).map(txt);
    const has = (re, who) => rows.some((x) => re.test(x) && (!who || x.includes(who)));
    check(`${label}: every row, newest first, with its time`, rows.length === 19 && / 9:00 AM · Max Manager$/.test(rows[17]) && / 11:33 AM · Olive Owner$/.test(rows[0]), `${rows.length}: ${rows[0]}`);
    check(`${label}: sales and the collection in plain words, by the cashier`,
      has(/Sale #2 · ₱340 · Not paid yet · Buyer A/, "Cashier B") && has(/Sale #1 · ₱680 · Cash/, "Cashier B")
        && has(/Payment collected · Sale #2 · ₱200 · GCash · Buyer A/, "Cashier B"), rows.filter((x) => /Sale/.test(x)).join(" | "));
    check(`${label}: the delivery, its stock change and its payment, by the manager`,
      has(/Batch 5 · Cloud Supply/, "Max Manager") && has(/Stock change · Batch 5 · BLXCK Signature Bubblegum · Restock · \+10 pcs/, "Max Manager")
        && has(/Supplier payment · Batch 5 · ₱1,650 · Company fund/, "Max Manager"));
    check(`${label}: an edit shows what changed, old → new; a delete what was removed`,
      has(/Edited sale #1 · status completed → voided · void reason — → Rang up twice/, "Max Manager")
        && has(/Edited product · BLXCK Signature Bubblegum · reorder at 20 → 25 · price ₱340 → ₱350/, "Olive Owner")
        && has(/Edited settings · tax rate 0% → 3%/) && has(/Edited staff · Cashier B · role Staff → Manager/)
        && has(/Deleted expense · ₱150 · Supplies · Receipt paper/) && has(/Expense · ₱5,000 · Rent · December/)
        && has(/Risk review · R5 · 20% · Supplier said two weeks/, "Olive Owner"), rows.filter((x) => /Edited|Deleted/.test(x)).join(" | "));
    check(`${label}: a move to cash with its fee, and the counts: the place, what was counted, what the records said (a register count is never an opening count)`,
      has(/^Move to cash · ₱150 · from GCash · Partner outlet /, "Max Manager") && has(/^Expense · ₱3 · GCash · Payment fees · GCash to cash fee /, "Max Manager")
        && has(/^Money count · Count · Register · counted ₱1,500 · the records said −?₱[\d,]+ · End of day /, "Max Manager")
        && has(/^Money count · Opening count · GCash · counted ₱0 · the records said ₱47 \d/, "Olive Owner"),
      rows.filter((x) => /Move to cash|Money count|fee/.test(x)).join(" | "));
    check(`${label}: a record from before the log says so`, has(/Expense · Batch 2 · ₱100 · Utilities 1:59 AM · Olive Owner · Recorded before the log started/));
    check(`${label}: the filters start at today, everything, everyone; Kind lists every kind`,
      (await page.inputValue("#act-from")) === (await page.inputValue("#act-to")) && (await page.inputValue("#act-kind")) === "" && (await page.inputValue("#act-who")) === ""
        && (await page.locator("#act-kind option").count()) === 20 && (await page.locator("#act-who option").count()) === 4);
    check(`${label}: no sideways scroll`, await noScroll());
    await page.screenshot({ path: `${__dirname}/shots/activity-${label}.png`, fullPage: label === "phone" });

    // Kind: Expenses; then Person: Max Manager (Kind back to Everything).
    await page.selectOption("#act-kind", "expenses");
    await page.getByRole("button", { name: "Show" }).click();
    await page.waitForURL(/kind=expenses/, { waitUntil: "commit" });
    await page.locator("#act-list").waitFor();
    let list = (await page.locator("main .list-row").allInnerTexts()).map(txt);
    let call = (await feedCalls()).at(-1).body;
    check(`${label}: Kind = Expenses shows only expenses`,
      call.p_tbl === "expenses" && call.p_actor === null && list.length === 5 && list.every((x) => /^(Expense|Deleted expense) · /.test(x)), list.join(" | "));
    await page.selectOption("#act-kind", "");
    await page.selectOption("#act-who", MANAGER);
    await page.getByRole("button", { name: "Show" }).click();
    await page.waitForURL(new RegExp(`who=${MANAGER}`), { waitUntil: "commit" });
    await page.locator("#act-list").waitFor();
    list = (await page.locator("main .list-row").allInnerTexts()).map(txt);
    call = (await feedCalls()).at(-1).body;
    check(`${label}: Person = Max Manager shows only the manager's actions`,
      call.p_actor === MANAGER && call.p_tbl === null && list.length === 7 && list.every((x) => x.endsWith("Max Manager")), list.join(" | "));
    check(`${label}: no sideways scroll after filtering`, await noScroll());
    await ctx.close();
  }
  check("no page errors", errors.length === 0, errors.join("; "));
  await browser.close();
  console.log(r.join("\n"));
  if (r.some((x) => x.startsWith("FAIL"))) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
