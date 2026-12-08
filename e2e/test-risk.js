// End-to-end: Sales → Finance → Risk against mock-restock.js, which answers risk_report from e2e/fixtures/risk_report.json
// (the database's own answer, risk_at on the golden shop at 30 Nov 18:45: Batch 4 not ordered, its order-by day
// Sat 28 Nov 01:11 passed (shown as Fri 27 Nov, the deadline rule), the plan's ₱5,401.50 as the next batch, the ₱8,000
// reserve against Batch 4's range (Minimum ₱6,809.50); e2e/fixtures/make.sh rebuilds it) and records review_risk in
// /__log "reviews". PLAN=otw (mock and suite): risk_report.on-the-way.json, state B at 18:47: Batch 4 (₱5,639) on the
// way, order Batch 5 by Sat 5 Dec, the ₱2,361 left kept for Batch 5 below its Minimum ₱4,864.75 (Act now).
// Owner: the way in from Finance, the answer line, the tiles, the register ranked by expected loss with status words,
// the money for the next batch, credit, stock, payout (the reserve's words and its link to Finance), supplier and tax,
// no buyer names, setting R5's likelihood, and a 360px phone in light and dark with no sideways scroll. Manager: the same
// page without the form. Staff: no way in, and the page says it is for owners and managers; the report is never asked
// for. ROLE=owner|manager|cashier.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const ROLE = process.env.ROLE || "owner";
const OTW = process.env.PLAN === "otw"; // the mock serves state B: a batch on the way
const fixture = require(OTW ? "./fixtures/risk_report.on-the-way.json" : "./fixtures/risk_report.json");

const pesoNum = (s) => Number(String(s).replace(/[^\d.]/g, ""));
const log = async () => (await fetch(`${MOCK}/__log`)).json();

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}${OTW ? " PLAN=otw" : ""}: ${n}${x ? ` (${x})` : ""}`);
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
  if (OTW)
    check(
      "the answer line: the shelf may empty before Batch 4 (on the way) arrives; ask for the pick-up day",
      /Act now/.test(lead) && lead.includes("Top risk: the shelf may empty before Batch 4 arrives, about 2.7 days (about ₱1,304). Ask the supplier for the pick-up day."),
      lead,
    );
  else
    check(
      "the answer line names the top risk, its order-by day by the deadline rule (Sat 28 Nov 01:11 reads Fri 27 Nov, as on Restock), and what a day's delay costs",
      /Act now/.test(lead) && /Top risk: Batch 4 isn't ordered, and its order-by day was Fri 27 Nov\. Order today: each day's delay costs about ₱478\./.test(lead),
      lead,
    );

  // The chip and the sentence are two words apart, as a screen reader reads them (no "Act nowTop risk").
  const leadText = (await page.locator(".risk-lead").textContent()).replace(/\s+/g, " ").trim();
  check("the answer line reads 'Act now Top risk: …' with a space after the chip", leadText.startsWith("Act now Top risk:"), leadText.slice(0, 40));

  // Tiles.
  const tiles = (await page.locator(".kpi").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  const tile = (label) => tiles.find((t) => t.toLowerCase().startsWith(label.toLowerCase())) ?? "";
  const X = OTW
    ? { total: "₱2,955", r1: "₱1,304", short: "23.6%" }
    : { total: "₱2,900", r1: "₱1,305", short: "18.4%" };
  check(`Expected loss, all risks: ${X.total} (the report's total), the top one R1 about ${X.r1}`,
    tile("Expected loss, all risks") === `EXPECTED LOSS, ALL RISKS ${X.total} 7 risks; the top one, R1, is about ${X.r1}`, tile("Expected loss, all risks"));
  check(`Chance short on pick-up: ${X.short} for Batch 4 paid on pick-up, Watch`,
    tile("Chance short on pick-up") === `CHANCE SHORT ON PICK-UP ${X.short} Batch 4, paid on pick-up Watch`, tile("Chance short on pick-up"));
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
  const M = OTW
    ? { R1: "100% × ₱1,304 = about ₱1,304", R6: "10% × ₱3,889 = about ₱389", R2: "23.6% × ₱637 = about ₱150" }
    : { R1: "100% × ₱1,305 = about ₱1,305", R6: "10% × ₱3,652 = about ₱365", R2: "18.4% × ₱641 = about ₱118" };
  check(`R1 reads ${M.R1}`, maths[ids.indexOf("R1")] === M.R1, maths[ids.indexOf("R1")]);
  check(`R6 reads ${M.R6} (what Batch 4 is short if paid at order)`, maths[ids.indexOf("R6")] === M.R6, maths[ids.indexOf("R6")]);
  check(`R2 reads ${M.R2}`, maths[ids.indexOf("R2")] === M.R2, maths[ids.indexOf("R2")]);
  // R7's likelihood shows one more decimal, so the sum multiplies out (2.2% × ₱9,950 would be ₱219).
  check("R7 reads 2.23% × ₱9,950 = about ₱222", maths[ids.indexOf("R7")] === "2.23% × ₱9,950 = about ₱222", maths[ids.indexOf("R7")]);
  // A week without a delivery: ₱3,344 at 18:45 (Opportunity cost's sell-out figure), ₱3,343 at 18:47 (state B).
  const WK = OTW ? "₱3,343" : "₱3,344";
  check(`R5 reads 5% × ${WK} = about ₱167, the week without a delivery`, maths[ids.indexOf("R5")] === `5% × ${WK} = about ₱167`, maths[ids.indexOf("R5")]);
  const words = await rows.evaluateAll((els) => els.map((e) => e.querySelector(".chip")?.textContent?.trim() ?? ""));
  check("status words: R1 Act now, the rest Watch", words[0] === "Act now" && words.slice(1).every((w) => w === "Watch"), words.join(","));
  const total = (await page.locator(".risk-total").innerText()).replace(/\s+/g, " ");
  check(`the register's total is about ${X.total}`, total === `Expected loss, all risks about ${X.total}`, total);
  const t1 = await text();
  check(`R5's basis: 7 empty days at about ₱478 = about ${WK} (the empty day is rounded, so no ×)`,
    t1.includes(`A week with no delivery: 7 empty days at about ₱478 = about ${WK}.`));
  check("the weekly review is due, in an amber notice with words", /Not reviewed this week\. Owner: set R3, R5 and R6 at the Monday review\./.test(t1));
  check("the R1 basis says when the shelf empties and when Batch 4 would come",
    t1.includes(OTW
      ? "13 pods at about 3.0 a day last about 4.3 days, to about Sat 5 Dec 01:14. Batch 4 is on the way, due about Mon 7 Dec 18:46. The shelf is empty about 2.7 days before it comes, at ₱478 an empty day."
      : "13 pods at about 3.0 a day last about 4.3 days, to about Sat 5 Dec 01:11. Ordered now, Batch 4 comes about Mon 7 Dec 18:45. The shelf is empty about 2.7 days before it comes, at ₱478 an empty day."));
  check("each amber or red row says what to do", (await page.locator("#register .risk-row__action").count()) === 7);
  check("computed rows say so, assumed rows say who sets them",
    await page.locator(".risk-row__source").allInnerTexts().then((s) =>
      s.filter((x) => x === "Worked out from the records.").length === 4
        && s.filter((x) => x === (ROLE === "owner" ? "Assumed until you set it." : "Assumed until the owner sets it.")).length === 3));

  // The other blocks.
  if (OTW)
    check("money for Batch 4 on the way, ₱5,639 still to pay: short at order ₱3,889, the money there in about 7.0 days, ₱3,330",
      t1.includes("Money for Batch 4 Batch 4 is on the way: ₱5,639 still to pay. The fund has ₱1,750 now;")
        && /Short if paid at order The supplier's terms aren't recorded: ask to pay on pick-up\. Without a top-up the money is there in about 7\.0 days, costing about ₱3,330 of profit\. ₱3,889 Watch/.test(t1));
  else
    check("money for Batch 4, the plan's ₱5,402: short at order ₱3,652, the money there in about 6.9 days, ₱3,304",
      t1.includes("Money for Batch 4 Batch 4 costs about ₱5,402 (the plan on Restock). The fund has ₱1,750 now;")
        && /Short if paid at order The supplier's terms aren't recorded: ask to pay on pick-up\. Without a top-up the money is there in about 6\.9 days, costing about ₱3,304 of profit\. ₱3,652 Watch/.test(t1));
  const fund = (await page.locator(".risk-fund").innerText()).replace(/\s+/g, " ");
  const F = OTW ? { cost: "₱5,639", mean: "₱7,258" } : { cost: "₱5,402", mean: "₱7,257" };
  check(`the fund on pick-up: ₱1,750 now, ₱4,474 / ₱5,574 / ${F.mean}, against ${F.cost}`,
    [`Batch 4 costs ${F.cost}`, "Fund now ₱1,750", "19 times in 20 at least ₱4,474", "4 times in 5 at least ₱5,574", `on average ${F.mean}`].every((s) => fund.includes(s)), fund);
  check(OTW
    ? "the cost line (₱5,639) sits between the 4-in-5 bar (₱5,574) and the average (₱7,258)"
    : "the cost line (₱5,402) sits between the 19-in-20 bar (₱4,474) and the 4-in-5 bar (₱5,574)",
    await page.evaluate((otw) => {
      const line = document.querySelector(".risk-fund__row .risk-fund__line").getBoundingClientRect().left;
      const bars = [...document.querySelectorAll(".risk-fund__bar")].map((b) => b.getBoundingClientRect().right);
      return otw ? bars[2] < line && line < bars[3] : bars[1] < line && line < bars[2];
    }, OTW));
  if (OTW)
    check("chance short on pick-up 23.6% between Sun 6 Dec and Thu 10 Dec; about 0.3 days of waiting, ₱150",
      /Chance short on pick-up pick-up between Sun 6 Dec and Thu 10 Dec 23\.6% Watch Profit lost waiting for the money if nobody tops up: about 0\.3 days of an empty shelf ₱150 Watch/.test(t1));
  else
    check("chance short on pick-up 18.4% between Sun 6 Dec and Thu 10 Dec; about 0.3 days of waiting, ₱118",
      /Chance short on pick-up pick-up between Sun 6 Dec and Thu 10 Dec 18\.4% Watch Profit lost waiting for the money if nobody tops up: about 0\.3 days of an empty shelf ₱118 Watch/.test(t1));
  const W = OTW ? ["90.5", "92.1"] : ["84.3", "87.3"];
  check(`what-ifs: ${W[0]}% with a 5-day delivery, ${W[1]}% with slower collections`,
    t1.includes(`With a 5-day delivery the fund is short ${W[0]}% of the time`) && t1.includes(`short ${W[1]}% of the time`));
  check("credit: the rule from 34 paid sales", /From 34 sales paid in full: half within 9 days\. Late after 11 days, Very late after 18\./.test(t1));
  check("credit: days of sales, share on credit, largest buyer's share, bad debt",
    /13\.9 days/.test(t1) && /82\.7%/.test(t1) && /13\.9%/.test(t1) && /Like 14 buyers each owing the same\./.test(t1) && /Expected bad debt/.test(t1));
  check("credit bar has a table view", (await page.locator("#credit .chart__table").count()) === 1);
  if (OTW) {
    check("stock: ordered today it should come before Batch 4's pods run out (the shelf after Batch 4 arrives)",
      t1.includes("If ordered today it should come before Batch 4's pods run out ₱0"));
    check("stock: order Batch 5 by Sat 5 Dec (14:31), in 5 days, On track: before Batch 4's pods run out, the day Restock's card uses",
      t1.includes("Order by in 5 days: a usual delivery before Batch 4's pods are expected to run out Sat 5 Dec On track"),
      t1.slice(t1.indexOf("Order by"), t1.indexOf("Order by") + 120));
    // ₱0 a day only while Batch 5's order-by day is ahead: the hint says until when, and R1's ₱478 an empty day after it.
    check("stock: each day's delay ₱0 until the order-by day, Sat 5 Dec (the deadline rule); then about ₱478 a day",
      t1.includes("Each day's delay ₱0 until the order-by day, Sat 5 Dec; then about ₱478 a day ₱0"),
      t1.slice(t1.indexOf("Each day's delay"), t1.indexOf("Each day's delay") + 100));
    check("payout: hold ₱2,449 for Batch 4 on the way; the ₱2,361 kept is below Batch 5's Minimum (₱4,865): set it to its Suggested ₱6,308, Act now",
      t1.includes("Hold for the next batch what Batch 4 may still need on pick-up, 4 times in 5, plus a month of running costs (₱634) ₱2,449")
        && t1.includes("Reserve against the next batch below Batch 5's Minimum ₱4,865: set it to ₱6,308; the fund holds ₱1,750 of it now ₱2,361 Act now")
        && t1.includes("Last payout: ₱4,232 on Wed 25 Nov."),
      t1.slice(t1.indexOf("Hold for the next batch"), t1.indexOf("Hold for the next batch") + 300));
    check("the reserve is judged by Batch 5's range, never by Batch 4's ₱5,639 bill", !/Reserve against the next batch[^₱]*₱5,639/.test(t1));
  } else {
    check("stock: if ordered today ₱1,305: empty about 2.7 days at the usual delivery, 3.1 days (₱1,464) counting slower ones",
      /If ordered today/.test(t1) && /₱1,305/.test(t1) && t1.includes("empty about 2.7 days at the usual delivery, about 3.1 days (₱1,464) counting slower ones"));
    check("stock: the order-by day (Sat 28 Nov 01:11) reads Fri 27 Nov, passed 3 days ago, Act now: as on Restock's card",
      t1.includes("Order by passed 3 days ago, with nothing on the way Fri 27 Nov Act now"),
      t1.slice(t1.indexOf("Order by"), t1.indexOf("Order by") + 120));
    check("stock: past the order-by day each day's delay costs an empty day's profit, ₱478",
      t1.includes("Each day's delay profit an empty day costs ₱478"), t1.slice(t1.indexOf("Each day's delay"), t1.indexOf("Each day's delay") + 80));
    check("payout: hold ₱2,211 (what Batch 4 may still need, plus a month of running costs ₱634), the ₱8,000 reserve against Batch 4's Minimum (₱6,810, above its Suggested; the fund holds ₱1,750 of it), the last payout",
      t1.includes("Hold for the next batch what Batch 4 may still need on pick-up, 4 times in 5, plus a month of running costs (₱634) ₱2,211")
        && t1.includes("Reserve against the next batch Batch 4's Minimum is ₱6,810; the fund holds ₱1,750 of it now ₱8,000 On track") && t1.includes("Last payout: ₱4,232 on Wed 25 Nov."),
      t1.slice(t1.indexOf("Hold for the next batch"), t1.indexOf("Hold for the next batch") + 300));
  }
  // Payout: Safe to distribute is what Finance allows (the strict order: the owner is paid back before any payout);
  // nothing is owed to the owner in the golden shop, so no "Pay the owner back first" row.
  check("payout: Safe to distribute says what Finance allows, once the owner is paid back; no Pay the owner back first row",
    t1.includes("Safe to distribute what Finance allows: spare cash after the reserve, once the owner is paid back ₱0") && !t1.includes("Pay the owner back first"),
    t1.slice(t1.indexOf("Safe to distribute what"), t1.indexOf("Safe to distribute what") + 120));
  check("supplier, lines and tax", /One supplier's share of goods bought/.test(t1) && /BLXCK Signature 88000/.test(t1) && /At 3%: ₱872 on sales so far, about ₱642 a month/.test(t1));
  check(`a week without a delivery: 7 empty days at about ₱478, ${WK}${OTW ? "" : " (as on Opportunity cost)"}`,
    t1.includes(`A week without a delivery 7 empty days at about ₱478 ${WK}`), t1.slice(t1.indexOf("A week without"), t1.indexOf("A week without") + 70));
  // R3's what to do: only the owner sets the tax rate, so a manager is told to ask the owner.
  check(ROLE === "owner" ? "R3: ask the accountant, then set the tax rate in Finance settings" : "R3 (manager): ask the accountant, then ask the owner to set the tax rate",
    (await page.locator("#risk-R3 .risk-row__action").innerText()).replace(/\s+/g, " ") === (ROLE === "owner"
      ? "What to do: Ask the accountant, then set the tax rate in Finance settings." : "What to do: Ask the accountant, then ask the owner to set the tax rate."),
    await page.locator("#risk-R3 .risk-row__action").innerText());
  // The fixture has no names; made-up test names look like "Zed Buyer" or "Buyer 07".
  check("no buyer names on the page", !/\bBuyer\b|Zed|Ana |Cruz|Reyes/.test(t1));
  // The fold looks like the Scorecard's and Opportunity cost's: a card row with the chevron on the right, no ▶ marker.
  const fold = await page.locator("details.risk-how > summary").evaluate((s) => {
    const chev = s.querySelector(".cat__chevron");
    const box = s.getBoundingClientRect();
    return { cls: s.className, display: getComputedStyle(s).display, marker: getComputedStyle(s).listStyleType,
      chevRight: chev ? Math.round(box.right - chev.getBoundingClientRect().right) : null, last: s.lastElementChild === chev };
  });
  check("How it's worked out folds like the Scorecard's: chevron on the right, no native ▶ marker",
    fold.cls === "cat__head" && fold.display === "flex" && fold.last && fold.chevRight !== null && fold.chevRight <= 24, JSON.stringify(fold));
  await page.locator("details.risk-how summary").click();
  check("How it's worked out opens", /Expected loss = how likely × what it costs in pesos/.test(await text()));
  check("…and its chevron turns", (await page.locator("details.risk-how[open] .cat__chevron").count()) === 1);
  check("How it's worked out: Late once 4 in 5 had been paid; Very late once 19 in 20, at least a week after Late (as Help says)",
    (await text()).includes("Late once 4 in 5 of them had been paid; Very late once 19 in 20 had been paid, and at least a week after Late (7 and 30 days until 10 are paid)."));
  for (const href of ["/collectibles", "/restock", "/sales/pnl#next-restock"]) {
    const link = page.locator(`main a.risk-action[href="${href}"]`);
    check(`${href} link shows its pending bar`, (await link.count()) === 1 && (await link.locator(".link-pending").count()) === 1);
  }

  // Setting how likely: owner only.
  if (ROLE === "owner") {
    check("the owner can set R3, R5 and R6, not the others", (await page.getByRole("button", { name: /^Set how likely: R\d$/ }).count()) === 3
      && (await page.getByRole("button", { name: "Set how likely: R1" }).count()) === 0);
    // Focus follows the form: Enter on Set how likely lands on How likely this week; Cancel puts it back on the button.
    await page.getByRole("button", { name: "Set how likely: R6" }).focus();
    await page.keyboard.press("Enter");
    await page.locator("#risk-R6 form").waitFor();
    const afterOpen = await page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName);
    await page.locator("#risk-R6 form").getByRole("button", { name: "Cancel" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Set how likely: R6" }).waitFor();
    const afterCancel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName);
    check("keyboard: opening the form focuses How likely this week; Cancel focuses Set how likely again",
      afterOpen === "risk-R6-likelihood" && afterCancel === "Set how likely: R6", `${afterOpen} | ${afterCancel}`);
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

  // Payout → "Set the reserve on Finance" opens Finance at the Inventory reserve card (owners and managers both set it).
  await page.locator("#payout").getByRole("link", { name: "Set the reserve on Finance" }).click();
  await page.waitForURL(/\/sales\/pnl#next-restock$/, { waitUntil: "commit" });
  await page.locator("#next-restock").waitFor();
  check("Set the reserve on Finance opens Finance's Inventory reserve", (await page.locator("#next-restock").count()) === 1);
  if (OTW) {
    // The Scorecard's Bottom line names the batch the order-by day is for (Batch 5, as on Restock), not "the next batch".
    await page.goto(`${B}/sales/scorecard`);
    await page.locator(".sc-bottom").waitFor({ timeout: 120000 });
    const order = (await page.locator(".sc-bottom__item").allInnerTexts()).map((x) => x.replace(/\s+/g, " ")).find((x) => /Order /.test(x)) ?? "";
    check("Scorecard (state B): 'Order Batch 5 by Sat 5 Dec.', the batch Restock plans", /On track Order Batch 5 by Sat 5 Dec\./.test(order), order);
  }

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
