// End-to-end: Sales → Finance → Risk against mock-restock.js, which answers risk_report from e2e/fixtures/risk_report.json
// (the database's own answer, risk_at on the golden shop at 30 Nov 18:45: Batch 4 not ordered, its order-by day passed,
// the plan's ₱5,401.50 as the next batch; e2e/fixtures/make.sh rebuilds it) and records review_risk in /__log "reviews".
// Owner: the way in from Finance, the answer line, the tiles, the register ranked by expected loss with status words,
// the money for the next batch, credit, stock, payout, supplier and tax, no buyer names, setting R5's likelihood, and a
// 360px phone in light and dark with no sideways scroll. Manager: the same page without the form. Staff: no way in, and
// the page says it is for owners and managers; the report is never asked for. ROLE=owner|manager|cashier.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const ROLE = process.env.ROLE || "owner";
const fixture = require("./fixtures/risk_report.json");

const pesoNum = (s) => Number(String(s).replace(/[^\d.]/g, ""));
const log = async () => (await fetch(`${MOCK}/__log`)).json();

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const cookie = { name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([cookie]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const text = async () => (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const before = (await log()).log.length;

  if (ROLE === "cashier") {
    await page.goto(`${B}/sales/pnl`);
    check("no Risk chip", (await page.getByRole("link", { name: "Risk", exact: true }).count()) === 0);
    await page.goto(`${B}/sales/risk`);
    check("the page says it is for owners and managers", (await page.getByText("The risk page is for owners and managers.").count()) === 1);
    const asked = (await log()).log.slice(before).filter((l) => l.rpc === "risk_report" || l.rpc === "review_risk");
    check("the risk report was never asked for", asked.length === 0, JSON.stringify(asked));
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(r.join("\n"));
    await browser.close();
    return;
  }

  // The way in: Finance → Risk.
  await page.goto(`${B}/sales/pnl`);
  await page.getByRole("link", { name: "Risk", exact: true }).click();
  await page.waitForURL(/\/sales\/risk$/, { waitUntil: "commit" });
  await page.getByRole("heading", { name: "Risks this week" }).waitFor();
  check("Finance → Risk opens the page", true);
  check("the Risk chip is the current one", (await page.getByRole("link", { name: "Risk", exact: true }).getAttribute("aria-current")) === "page");
  const asked = (await log()).log.slice(before).filter((l) => l.rpc === "risk_report");
  check("risk_report is asked for once, with nothing to pass", asked.length === 1 && Object.keys(asked[0].body).length === 0, JSON.stringify(asked.map((l) => l.body)));

  // The answer line comes first.
  const lead = (await page.locator(".risk-lead").innerText()).replace(/\s+/g, " ");
  check(
    "the answer line names the top risk and what a day's delay costs",
    /Act now/.test(lead) && /Top risk: Batch 4 isn't ordered, and its order-by day was Sat 28 Nov\. Order today: each day's delay costs about ₱478\./.test(lead),
    lead,
  );

  // Tiles.
  const tiles = (await page.locator(".kpi").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  const tile = (label) => tiles.find((t) => t.toLowerCase().startsWith(label.toLowerCase())) ?? "";
  check("Expected loss, all risks: ₱2,900 (the report's total), the top one R1 about ₱1,305",
    tile("Expected loss, all risks") === "EXPECTED LOSS, ALL RISKS ₱2,900 7 risks; the top one, R1, is about ₱1,305", tile("Expected loss, all risks"));
  check("Chance short on pick-up: 18.4% for Batch 4 paid on pick-up, Watch",
    tile("Chance short on pick-up") === "CHANCE SHORT ON PICK-UP 18.4% Batch 4, paid on pick-up Watch", tile("Chance short on pick-up"));
  check("Owed by buyers: ₱9,950, ₱340 Very late, Act now", /₱\s?9,950/.test(tile("Owed by buyers")) && /₱340 Very late/.test(tile("Owed by buyers")) && /Act now/.test(tile("Owed by buyers")), tile("Owed by buyers"));
  check("Suggested payout ₱0, Safe to distribute ₱0", /₱\s?0\b/.test(tile("Suggested payout")) && /Safe to distribute ₱0/.test(tile("Suggested payout")), tile("Suggested payout"));

  // The register: ranked by expected loss, a status with words on every row.
  const rows = page.locator(".risk-row");
  const ids = await rows.evaluateAll((els) => els.map((e) => e.dataset.risk));
  check("seven risks, in the report's order", ids.join(",") === fixture.register.map((x) => x.id).join(","), ids.join(","));
  const maths = (await page.locator(".risk-row__math").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  const expected = maths.map((m) => pesoNum(m.split("about")[1]));
  check("ranked by expected loss, biggest first", expected.every((v, i) => i === 0 || v <= expected[i - 1]), expected.join(" ≥ "));
  check("R4 reads 60% × ₱478 = about ₱287", maths[ids.indexOf("R4")] === "60% × ₱478 = about ₱287", maths[ids.indexOf("R4")]);
  check("R1 reads 100% × ₱1,305 = about ₱1,305", maths[ids.indexOf("R1")] === "100% × ₱1,305 = about ₱1,305", maths[ids.indexOf("R1")]);
  check("R6 reads 10% × ₱3,652 = about ₱365 (what Batch 4 is short if paid at order)", maths[ids.indexOf("R6")] === "10% × ₱3,652 = about ₱365", maths[ids.indexOf("R6")]);
  check("R2 reads 18.4% × ₱641 = about ₱118", maths[ids.indexOf("R2")] === "18.4% × ₱641 = about ₱118", maths[ids.indexOf("R2")]);
  const words = await rows.evaluateAll((els) => els.map((e) => e.querySelector(".chip")?.textContent?.trim() ?? ""));
  check("status words: R1 Act now, the rest Watch", words[0] === "Act now" && words.slice(1).every((w) => w === "Watch"), words.join(","));
  const total = (await page.locator(".risk-total").innerText()).replace(/\s+/g, " ");
  check("the register's total is about ₱2,900", total === "Expected loss, all risks about ₱2,900", total);
  const t1 = await text();
  check("the weekly review is due, in an amber notice with words", /Not reviewed this week\. Owner: set R3, R5 and R6 at the Monday review\./.test(t1));
  check("the R1 basis says when the shelf empties and when Batch 4 would come",
    t1.includes("13 pods at about 3.0 a day last about 4.3 days, to about Sat 5 Dec 01:11. Ordered now, Batch 4 comes about Mon 7 Dec 18:45. The shelf is empty about 2.7 days before it comes, at ₱478 an empty day."));
  check("each amber or red row says what to do", (await page.locator("#register .risk-row__action").count()) === 7);
  check("computed rows say so, assumed rows say who sets them",
    await page.locator(".risk-row__source").allInnerTexts().then((s) =>
      s.filter((x) => x === "Worked out from the records.").length === 4
        && s.filter((x) => x === (ROLE === "owner" ? "Assumed until you set it." : "Assumed until the owner sets it.")).length === 3));

  // The other blocks.
  check("money for Batch 4, the plan's ₱5,402: short at order ₱3,652, the money there in about 6.9 days, ₱3,304",
    t1.includes("Money for Batch 4 Batch 4 costs about ₱5,402 (the plan on Restock). The fund has ₱1,750 now;")
      && /Short if paid at order The supplier's terms aren't recorded: ask to pay on pick-up\. Without a top-up the money is there in about 6\.9 days, about ₱3,304 of profit\. ₱3,652 Watch/.test(t1));
  const fund = (await page.locator(".risk-fund").innerText()).replace(/\s+/g, " ");
  check("the fund on pick-up: ₱1,750 now, ₱4,474 / ₱5,574 / ₱7,257, against ₱5,402",
    ["Batch 4 costs ₱5,402", "Fund now ₱1,750", "19 times in 20 at least ₱4,474", "4 times in 5 at least ₱5,574", "on average ₱7,257"].every((s) => fund.includes(s)), fund);
  check("the cost line (₱5,402) sits between the 19-in-20 bar (₱4,474) and the 4-in-5 bar (₱5,574)",
    await page.evaluate(() => {
      const line = document.querySelector(".risk-fund__row .risk-fund__line").getBoundingClientRect().left;
      const bars = [...document.querySelectorAll(".risk-fund__bar")].map((b) => b.getBoundingClientRect().right);
      return bars[1] < line && line < bars[2];
    }));
  check("chance short on pick-up 18.4% between Sun 6 Dec and Thu 10 Dec; about 0.3 days of waiting, ₱118",
    /Chance short on pick-up pick-up between Sun 6 Dec and Thu 10 Dec 18\.4% Watch Profit lost waiting for the money if nobody tops up: about 0\.3 days of an empty shelf ₱118 Watch/.test(t1));
  check("what-ifs: 84.3% with a 5-day delivery, 87.3% with slower collections", /With a 5-day delivery the fund is short 84\.3% of the time/.test(t1) && /short 87\.3% of the time/.test(t1));
  check("credit: the rule from 34 paid sales", /From 34 sales paid in full: half within 9 days\. Late after 11 days, Very late after 18\./.test(t1));
  check("credit: days of sales, share on credit, largest buyer's share, bad debt",
    /13\.9 days/.test(t1) && /82\.7%/.test(t1) && /13\.9%/.test(t1) && /As spread out as 14 buyers owing the same/.test(t1) && /Expected bad debt/.test(t1));
  check("credit bar has a table view", (await page.locator("#credit .chart__table").count()) === 1);
  check("stock: if ordered today ₱1,305, ₱1,464 with delivery's spread", /If ordered today/.test(t1) && /₱1,305/.test(t1) && /₱1,464 with delivery's spread/.test(t1));
  check("stock: order-by passed 2.7 days ago, Act now", /Order by passed 2\.7 days ago, with nothing on the way Sat 28 Nov 01:11 Act now/.test(t1));
  check("payout: hold ₱2,211 (what Batch 4 may still need, plus a month of running costs ₱634), the reserve ₱8,000 against ₱5,402, the last payout",
    /Hold for the next batch what Batch 4 may still need on pick-up, 4 times in 5, plus a month of running costs \(₱634\) ₱2,211/.test(t1)
      && /Reserve against the next batch Batch 4 costs ₱5,402 ₱8,000 On track/.test(t1) && /Last payout: ₱4,232 on Wed 25 Nov\./.test(t1));
  check("supplier, lines and tax", /One supplier's share of goods bought/.test(t1) && /BLXCK Signature 88000/.test(t1) && /At 3%: ₱872 on sales so far, about ₱642 a month/.test(t1));
  // The fixture has no names; made-up test names look like "Zed Buyer" or "Buyer 07".
  check("no buyer names on the page", !/\bBuyer\b|Zed|Ana |Cruz|Reyes/.test(t1));
  await page.locator("details.risk-how summary").click();
  check("How it's worked out opens", /Expected loss = how likely × what it costs in pesos/.test(await text()));
  for (const href of ["/collectibles", "/restock"]) {
    const link = page.locator(`main a.risk-action[href="${href}"]`);
    check(`${href} link shows its pending bar`, (await link.count()) === 1 && (await link.locator(".link-pending").count()) === 1);
  }

  // Setting how likely: owner only.
  if (ROLE === "owner") {
    check("the owner can set R3, R5 and R6, not the others", (await page.getByRole("button", { name: /^Set how likely: R\d$/ }).count()) === 3
      && (await page.getByRole("button", { name: "Set how likely: R1" }).count()) === 0);
    await page.getByRole("button", { name: "Set how likely: R5" }).click();
    const form = page.locator("#risk-R5 form");
    const sel = form.getByLabel("How likely this week");
    check("the form starts at the likelihood now (5%)", (await sel.inputValue()) === "5");
    const opts = await sel.locator("option").allInnerTexts();
    check("likelihoods 0, 5, 10, 20, 25, 50, 75, 100%", opts.join(",") === "0%,5%,10%,20%,25%,50%,75%,100%", opts.join(","));
    await sel.selectOption("20");
    await form.getByLabel(/Note/).fill("Supplier says stock is fine");
    const nBefore = (await log()).reviews.length;
    await form.getByRole("button", { name: "Save likelihood" }).click();
    await page.waitForURL(/\?reviewed=R5/, { waitUntil: "commit" });
    await page.getByText(/^Saved: R5, Supplier can't supply for a week\.$/).waitFor();
    const reviews = (await log()).reviews;
    const last = reviews[reviews.length - 1];
    check("saving sends review_risk {p_id R5, p_likelihood_pct 20, p_note}",
      reviews.length === nBefore + 1 && last.p_id === "R5" && last.p_likelihood_pct === 20 && last.p_note === "Supplier says stock is fine", JSON.stringify(last));
    // The notice is at the top of the page, where the redirect lands.
    check("it comes back with a saved notice", (await page.locator(".notice--success").count()) === 1 && /Its expected loss and rank use your figure/.test(await text()));
  } else {
    check("a manager sees no form to set how likely", (await page.getByRole("button", { name: /Set how likely/ }).count()) === 0
      && (await page.getByRole("button", { name: "Save likelihood" }).count()) === 0);
    check("no Finance settings link for a manager", (await page.locator('main a[href="/sales/pnl#settings"]').count()) === 0);
  }
  check("no sideways scroll on a 390px phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));

  // A 360px phone, light and dark.
  for (const scheme of ["light", "dark"]) {
    const c2 = await browser.newContext({ viewport: { width: 360, height: 780 }, colorScheme: scheme });
    await c2.addCookies([cookie]);
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(`${B}/sales/risk`);
    await p2.getByRole("heading", { name: "Risks this week" }).waitFor();
    if (ROLE === "owner") await p2.getByRole("button", { name: "Set how likely: R3" }).click();
    check(`360px ${scheme}: no sideways scroll`, !(await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await p2.screenshot({ path: `${__dirname}/shots/risk-${ROLE}-360-${scheme}.png`, fullPage: true });
    await c2.close();
  }

  check("no page errors", errors.length === 0, errors.join("; "));
  console.log(r.join("\n"));
  await browser.close();
})();
