// End-to-end: Sales → Reports → Trends (the Dashboard until 25 Dec), against mock-dash.js. ROLE=owner|cashier.
// HOURS=24 (mock and suite): sales in all 24 hours of the day, the widest Busiest times gets, on a 360px phone in light and
// dark with everything open: nothing may scroll sideways, neither the page nor Busiest times in its card (only the row of
// range chips and a chart's opened table are made to be swiped).
const { chromium } = require("playwright");
const BASE = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const DIR = __dirname;
const ROLE = process.env.ROLE || "owner";
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const results = [];
const check = (n, ok, x = "") => results.push(`${ok ? "ok  " : "FAIL"} ${n}${x ? ` (${x})` : ""}`);
const mock = async (p) => (await fetch(MOCK + p)).json();

async function ctxFor(browser, viewport, scheme) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
  await ctx.addCookies([{ name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" }]);
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const errors = [];
  if (ROLE === "cashier") {
    const ctx = await ctxFor(browser, { width: 390, height: 844 }, "light");
    const page = await ctx.newPage();
    await page.goto(`${BASE}/sales`);
    check("staff: no Reports or Trends on Sales", (await page.getByRole("link", { name: /Reports|Trends/ }).count()) === 0);
    await page.goto(`${BASE}/sales/dashboard`);
    check("staff: Trends explains it's for owners and managers", (await page.getByText("This report is for owners and managers.").count()) === 1);
    check("staff: the numbers were never asked for", !(await mock("/__log")).log.some((l) => l.rpc === "dashboard"));
    console.log(results.join("\n"));
    await browser.close();
    return;
  }
  if (process.env.HOURS === "24") {
    for (const scheme of ["light", "dark"]) {
      const ctx = await ctxFor(browser, { width: 360, height: 780 }, scheme);
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${scheme}: ${e.message}`));
      await page.goto(`${BASE}/sales/dashboard`);
      await page.locator(".heat").waitFor();
      const cells = await page.locator(".heat tbody td").count();
      check(`360 ${scheme}: Busiest times has all 24 hours of the 7 days`, cells === 24 * 7 && (await page.locator(".heat thead th").count()) === 25, String(cells));
      await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => (d.open = true)));
      const wide = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - innerWidth,
        boxes: [...document.querySelectorAll("main *")]
          .filter((el) => el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX) && !el.matches(".filter-row, .chart__table .table-scroll"))
          .map((el) => `${el.tagName.toLowerCase()}.${el.className} ${el.scrollWidth}/${el.clientWidth}`),
      }));
      check(`360 ${scheme}: nothing scrolls sideways, with every list open`, wide.page <= 1 && wide.boxes.length === 0, JSON.stringify(wide));
      const out = await page.locator(".heat tbody td .heat__cell").evaluateAll((els) => els.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width < 4 || r.left < 0 || r.right > innerWidth;
      }).length);
      check(`360 ${scheme}: every hour's square is on the screen, big enough to see`, out === 0, String(out));
      await page.screenshot({ path: `${DIR}/shots/dash-hours24-${scheme}.png`, fullPage: true });
      await ctx.close();
    }
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(results.join("\n"));
    await browser.close();
    return;
  }
  for (const [label, viewport, scheme] of [
    ["desk-light", { width: 1280, height: 900 }, "light"],
    ["desk-dark", { width: 1280, height: 900 }, "dark"],
    ["phone-light", { width: 390, height: 844 }, "light"],
  ]) {
    const ctx = await ctxFor(browser, viewport, scheme);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
    await page.goto(`${BASE}/sales`);
    await page.getByRole("link", { name: "Reports", exact: true }).click();
    await page.waitForURL(/\/sales\/reports$/, { waitUntil: "commit" });
    await page.getByRole("link", { name: /^Trends/ }).click();
    await page.waitForURL(/\/sales\/dashboard$/, { waitUntil: "commit" });
    await page.locator(".chart svg").first().waitFor();
    // Sales in the menu (the side menu on a computer, the five buttons on a phone), Reports in its switch.
    check(`${label}: Sales → Reports → Trends; Sales and Reports stay lit`,
      (await page.locator(`${label.startsWith("desk") ? ".sidenav" : ".tabbar"} a[aria-current="page"]`).evaluateAll((els) => els.map((a) => a.getAttribute("href")).join())) === "/sales"
        && (await page.locator('nav[aria-label="Sales"] a[aria-current="page"]').innerText()).trim() === "Reports"
        && (await page.getByRole("link", { name: "Back to Reports" }).getAttribute("href")) === "/sales/reports");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`${label}: no sideways scroll`, !overflow);
    await page.screenshot({ path: `${DIR}/shots/dash-${label}.png`, fullPage: true });
    if (label === "desk-light") {
      const bars = await page.locator(".chart").first().locator(".chart__bar").count();
      check("sales chart draws stacked columns", bars >= 40, String(bars));
      await page.locator(".chart").first().locator(".chart__hit").nth(25).hover();
      const tip = await page.locator(".chart__tip").first().innerText();
      check("hover shows the column's sales, cost and profit", /Sales ₱/.test(tip) && /Cost ₱/.test(tip) && /Profit ₱/.test(tip), tip.replace(/\n/g, " | "));
      await page.screenshot({ path: `${DIR}/shots/dash-tooltip.png`, clip: { x: 300, y: 300, width: 980, height: 520 } });
      await page.locator(".chart__table summary").first().click();
      check("table view lists every day", (await page.locator(".chart__table table").first().locator("tbody tr").count()) === 30);
      const kpis = (await page.locator(".kpi").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
      check("unit KPIs: sales vs before, profit per piece, still owed", /NET SALES/i.test(kpis[0]) && /▲ \d+% vs previous 30 days/.test(kpis[0]) && /PROFIT PER PIECE/i.test(kpis[4]) && /₱135/.test(kpis[4]) && /₱3,840/.test(kpis[6]), kpis.join(" | "));
      const best = await page.locator('section[aria-labelledby="best-t"] .rank__label').allInnerTexts();
      check("best sellers ranked", best[0] === "XBLACK MAX Pods · Mint" && best.length === 5, best.join(", "));
      const metas = await page.locator('section[aria-labelledby="best-t"] .rank__meta').allInnerTexts();
      const mango = metas[best.indexOf("XBLACK MAX Pods · Mango")] ?? "";
      check("sold-out best seller shows how fast it sold", /^Sold out in 6 days · \d+(\.\d)? \/ day/.test(mango), mango);
      check("in-stock best seller shows stock left and pace", /^\d+ days? of stock left · [\d.]+ \/ day/.test(metas[0]), metas[0]);
      const slow = await page.locator('section[aria-labelledby="slow-t"] .list-row__title > span:first-child').allInnerTexts();
      check("slowest movers: unsold stock first", /Blueberry|Banana/.test(slow[0]), slow.join(", "));
      // Every product: folded until asked for, named with how many, and sorting keeps it open.
      const every = page.locator("#every-product");
      const lineOf = async () => (await every.locator("summary").innerText()).replace(/\s+/g, " ").trim();
      check("the product table is folded, with how many products and how many sold out", !(await every.evaluate((d) => d.open)) && !(await every.locator("table").isVisible())
        && (await lineOf()) === "Every product (10) Sold, sales, profit and stock of each; 2 sold out, listed last", await lineOf());
      await every.locator("summary").click();
      const rows = async () => every.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => {
        const td = (l) => tr.querySelector(`td[data-label="${l}"]`).textContent.trim();
        return { name: tr.querySelector("td").textContent.trim(), sold: Number(td("Sold")), stock: parseInt(td("Stock"), 10), left: td("Days left") };
      }));
      // The sold-out ones come last whatever the list is sorted by, each part in the order picked.
      const lastOut = (list) => { const k = list.findIndex((x) => x.stock <= 0); return k >= 0 && list.slice(k).every((x) => x.stock <= 0) && list.slice(0, k).every((x) => x.stock > 0); };
      const parts = (list) => [list.filter((x) => x.stock > 0), list.filter((x) => x.stock <= 0)];
      const bySold = await rows();
      check("…sorted by pieces sold, sold-out products last", bySold.length === 10 && lastOut(bySold) && parts(bySold).every((p) => p.every((x, i) => i === 0 || p[i - 1].sold >= x.sold)),
        bySold.map((x) => `${x.name.split(" · ")[1]} ${x.sold}/${x.stock}`).join(", "));
      await page.getByRole("link", { name: "Days left" }).click();
      await page.waitForURL(/sort=days#every-product/, { waitUntil: "commit" });
      await page.locator('#every-product th[aria-sort="ascending"]').waitFor();
      const byDays = await rows();
      // "8 days", "5 weeks"; "—" (nothing sold, so no pace) last of those on the shelf.
      const days = (x) => { if (x.left === "Under a day") return 0; const m = /^(\d+) (day|week)s?$/.exec(x.left); return m ? Number(m[1]) * (m[2] === "week" ? 7 : 1) : Infinity; };
      check("product table sorts by days left: the shortest on the shelf first, sold-out products (Out now) last, and stays open",
        (await every.evaluate((d) => d.open)) && lastOut(byDays) && parts(byDays)[0].every((x, i, p) => i === 0 || days(p[i - 1]) <= days(x)) && parts(byDays)[1].every((x) => /^Out now$/.test(x.left)),
        byDays.map((x) => `${x.name.split(" · ")[1]} ${x.left}`).join(", "));
      check("busiest time named", (await page.getByText(/Busiest: .*s around/).count()) === 1);
      const toMoney = page.locator('a.pnl-link[href="/sales/pnl"]');
      check("Trends links to Money for the cash and the payouts", (await toMoney.count()) === 1 && /^Money: cash and payouts/.test((await toMoney.innerText()).trim()) && (await page.locator(".pnl").count()) === 0);
      await page.getByRole("link", { name: "12 months" }).click();
      await page.waitForURL(/range=12m/, { waitUntil: "commit" });
      await page.locator(".chart svg").first().waitFor();
      const call = (await mock("/__log")).log.filter((l) => l.rpc === "dashboard").at(-1).body;
      check("12 months groups by month", call.p_grain === "month", JSON.stringify(call));
      await page.screenshot({ path: `${DIR}/shots/dash-12m.png`, clip: { x: 300, y: 0, width: 980, height: 900 } });
    }
    await ctx.close();
  }
  check("no page errors", errors.length === 0, errors.join("; "));
  check("no unhandled calls", !(await mock("/__log")).log.some((l) => l.unhandled));
  await browser.close();
  console.log(results.join("\n"));
})().catch((e) => {
  console.log(results.join("\n"));
  console.error(e);
  process.exit(1);
});
