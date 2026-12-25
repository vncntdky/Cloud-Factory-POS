// End-to-end: Sales → Reports → Risks against mock-restock.js, which answers risk_report from e2e/fixtures/risk_report.json
// (the database's own answer, risk_at on the golden shop at 30 Nov 18:45: Batch 4 not ordered, its order-by day
// Wed 25 Nov 01:03 passed (shown as Tue 24 Nov, the deadline rule), the plan's ₱4,029 as the next batch, the ₱8,000
// set aside against Batch 4's range (Minimum ₱6,809.50); e2e/fixtures/make.sh rebuilds it) and records review_risk in
// /__log "reviews". Two more states, with the mock on the same PLAN:
//   PLAN=otw    risk_report.on-the-way.json, 18:47: Batch 4 (₱5,639) on the way and short on pick-up 39.2% of the time (Act
//               now); Batch 5's order-by day, Mon 30 Nov 06:44, passed today; the ₱2,361 left set aside covers its
//               Minimum ₱2,216.
//   PLAN=ahead  risk_report.on-the-way-ahead.json, 18:47: a bigger Batch 4 (₱10,494) on the way and ₱9,750 in the fund;
//               Batch 5 to be ordered by Sun 6 Dec; nothing set aside yet, below its Minimum ₱2,461 (Act now).
// Owner: the way in from Reports, the answer line, the tiles, the risks ranked by expected loss with status words and no
// codes, the money for the next batch, credit, stock, payout (Can pay out, as on Home and Money; the money set aside and
// its link to Money), supplier and tax, no buyer names, setting the supplier risk's likelihood, and a 360px phone in light
// and dark with no sideways scroll. Manager: the same page without the form. Staff: no way in, and the page says it is for
// owners and managers; the report is never asked for. ROLE=owner|manager|cashier.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const MOCK = "http://127.0.0.1:54321";
const ROLE = process.env.ROLE || "owner";
const PLAN = process.env.PLAN || ""; // "" | otw | ahead: the state the mock serves
const fixture = require(`./fixtures/risk_report${{ otw: ".on-the-way", ahead: ".on-the-way-ahead" }[PLAN] ?? ""}.json`);
// What each state must say. maths: the register's rows, by the risk's code (only in the row's address, never on the page).
const S = {
  "": {
    lead: "Act now Top risk: Batch 4 isn't ordered, and its order-by day was Tue 24 Nov. Order today: each day's delay can cost up to ₱478.",
    total: "₱2,824", first: "R1,R3,R4,R6,R7,R2,R5", words: "Act now,Watch,Watch,Watch,Watch,Watch,Watch",
    maths: { R1: "80.3% × ₱1,634 = about ₱1,312", R2: "17.84% × ₱962 = about ₱172", R6: "10% × ₱2,279 = about ₱228" }, week: "₱3,344",
    short: "17.8% Batch 4, paid on pick-up Watch", canPay: "Batch 4 comes first",
    shelf: "13 pods at about 3.0 a day last about 4.3 days, to about Sat 5 Dec 01:11. Ordered now, Batch 4 comes about Mon 7 Dec 18:45. Pods sell in bursts and deliveries vary: the shelf empties first 80.3% of the time, for about 3.4 days, at ₱478 an empty day.",
    money: "Money for Batch 4 Batch 4 costs about ₱4,029 (the plan on Stock → Next batch). The fund has ₱1,750 now; buyers paying, till sales and running costs move it until pick-up. 4 times in 5 it has at least ₱4,055 by pick-up, enough to pay.",
    atOrder: "Without a top-up the money is there in about 6.3 days, costing about ₱3,022 of profit. ₱2,279 Watch",
    fund: { cost: "₱4,029", now: "₱1,750", p5: "₱3,157", p20: "₱4,055", mean: "₱7,203", between: [1, 2] },
    pickup: "17.8% Watch Profit lost waiting for the money if nobody tops up: about 0.4 days of an empty shelf ₱172 Watch", whatIf: ["44.8", "49.9"],
    orderBy: "Order by passed 6 days ago, with nothing on the way Tue 24 Nov Act now",
    today: "If ordered today empty about 2.8 days on average, counting busy days and slow deliveries ₱1,312",
    delay: "Each day's delay at most: the profit an empty day costs ₱478",
    pay: "Can pay out cash less tax, suppliers and Batch 4 (₱8,000): nothing is left yet ₱0 Kept for Batch 4 its Minimum is ₱6,810 ₱8,000 Set aside so far Batch 4's Minimum is ₱6,810; the fund holds ₱1,750 of it now ₱8,000 On track",
    review: "Act now Order Batch 4 today: its order-by day was Tue 24 Nov.",
  },
  otw: {
    lead: "Act now Top risk: the shelf may empty before Batch 4 arrives, about 3.4 days (about ₱1,634). Ask the supplier for the pick-up day.",
    total: "₱3,399", first: "R1,R2,R3,R6,R4,R7,R5", words: "Act now,Act now,Watch,Watch,Watch,Watch,Watch",
    maths: { R1: "80.3% × ₱1,634 = about ₱1,312", R2: "39.22% × ₱1,493 = about ₱586", R6: "10% × ₱3,889 = about ₱389" }, week: "₱3,343",
    short: "39.2% Batch 4, paid on pick-up Act now", canPay: "Batches 4 and 5 come first",
    shelf: "13 pods at about 3.0 a day last about 4.3 days, to about Sat 5 Dec 01:14. Batch 4 is on the way, due about Mon 7 Dec 18:46. Pods sell in bursts and deliveries vary: the shelf empties first 80.3% of the time, for about 3.4 days, at ₱478 an empty day.",
    money: "Money for Batch 4 Batch 4 is on the way: ₱5,639 still to pay. The fund has ₱1,750 now; buyers paying, till sales and running costs move it until pick-up. 4 times in 5 it has at least ₱4,055 by pick-up, ₱1,584 short of the cost.",
    atOrder: "Without a top-up the money is there in about 8.0 days, costing about ₱3,804 of profit. ₱3,889 Watch",
    fund: { cost: "₱5,639", now: "₱1,750", p5: "₱3,157", p20: "₱4,055", mean: "₱7,204", between: [2, 3] },
    pickup: "39.2% Act now Profit lost waiting for the money if nobody tops up: about 1.2 days of an empty shelf ₱586 Act now", whatIf: ["88.3", "84.4"],
    orderBy: "Order by passed at 06:44 Mon 30 Nov Act now",
    today: "If ordered today empty about 0.2 days on average, counting busy days and slow deliveries ₱101",
    delay: "Each day's delay at most: the profit an empty day costs ₱478",
    pay: "Can pay out cash less tax, suppliers and Batch 5 (₱2,361): nothing is left yet ₱0 Kept for Batch 5 its Minimum is ₱2,216 ₱2,361 Set aside so far Batch 5's Minimum is ₱2,216; the fund holds ₱1,750 of it now ₱2,361 On track",
    review: "Act now Order Batch 5 today: its order-by day was Mon 30 Nov.",
  },
  ahead: {
    lead: "Act now Top risk: the shelf may empty before Batch 4 arrives, about 3.4 days (about ₱1,634). Ask the supplier for the pick-up day.",
    total: "₱2,504", first: "R1,R3,R4,R7,R5,R6,R2", words: "Act now,Watch,Watch,Watch,Watch,On track,On track",
    maths: { R1: "80.3% × ₱1,634 = about ₱1,312", R2: "1% × ₱476 = about ₱5", R6: "10% × ₱744 = about ₱74" }, week: "₱3,343",
    short: "1% Batch 4, paid on pick-up On track", canPay: "Batches 4 and 5 come first",
    shelf: "13 pods at about 3.0 a day last about 4.3 days, to about Sat 5 Dec 01:14. Batch 4 is on the way, due about Mon 7 Dec 18:46. Pods sell in bursts and deliveries vary: the shelf empties first 80.3% of the time, for about 3.4 days, at ₱478 an empty day.",
    money: "Money for Batch 4 Batch 4 is on the way: ₱10,494 still to pay. The fund has ₱9,750 now; buyers paying, till sales and running costs move it until pick-up. 4 times in 5 it has at least ₱12,055 by pick-up, enough to pay.",
    atOrder: "Without a top-up the money is there in about 3.5 days, costing about ₱1,660 of profit. ₱744 Watch",
    fund: { cost: "₱10,494", now: "₱9,750", p5: "₱11,157", p20: "₱12,055", mean: "₱15,204", between: [0, 1] },
    pickup: "1% On track Profit lost waiting for the money if nobody tops up: about 0.0 days of an empty shelf ₱5 On track", whatIf: ["10.6", "2.5"],
    orderBy: "Order by in 6 days: ordered by then, Batch 4's pods outlast the delivery 9 times in 10 Sun 6 Dec On track",
    today: "If ordered today it should come before Batch 4's pods run out, with a small chance it doesn't ₱2",
    delay: "Each day's delay ₱0 until the order-by day, Sun 6 Dec; then up to ₱478 a day ₱0",
    pay: "Can pay out cash less tax, suppliers and Batch 5 (₱6,923): nothing is left yet ₱0 Kept for Batch 5 its Suggested cost ₱6,923 Set aside so far below Batch 5's Minimum ₱2,461: set it to ₱6,923 ₱0 Act now",
    review: "On track Order Batch 5 by Sun 6 Dec.",
  },
}[PLAN];

const pesoNum = (s) => Number(String(s).replace(/[^\d.]/g, ""));
const log = async () => (await fetch(`${MOCK}/__log`)).json();

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const r = [];
  const check = (n, ok, x = "") => r.push(`${ok ? "ok  " : "FAIL"} ${ROLE}${PLAN ? ` PLAN=${PLAN}` : ""}: ${n}${x ? ` (${x})` : ""}`);
  const errors = [];
  const cookie = { name: "sb-127-auth-token", value: "base64-" + b64url(JSON.stringify(session)), domain: "127.0.0.1", path: "/" };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([cookie]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const text = async () => (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const before = (await log()).log.length;

  if (ROLE === "cashier") {
    await page.goto(`${B}/sales/reports`);
    check("no Reports list, so no Risks in it", (await page.getByText("This page is for owners and managers.").count()) === 1 && (await page.getByRole("link", { name: /Risks/ }).count()) === 0);
    await page.goto(`${B}/sales/risk`);
    check("the page says it is for owners and managers", (await page.getByText("This report is for owners and managers.").count()) === 1);
    const asked = (await log()).log.slice(before).filter((l) => l.rpc === "risk_report" || l.rpc === "review_risk");
    check("the risk report was never asked for", asked.length === 0, JSON.stringify(asked));
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(r.join("\n"));
    await browser.close();
    return;
  }

  // The way in: Reports → Risks.
  await page.goto(`${B}/sales/reports`);
  await page.getByRole("link", { name: /^Risks/ }).click();
  await page.waitForURL(/\/sales\/risk$/, { waitUntil: "commit" });
  await page.getByRole("heading", { name: "Risks this week" }).waitFor();
  check("Reports → Risks opens the page, with Reports lit and the way back to the list", (await page.title()) === "Risks"
    && (await page.locator('nav[aria-label="Sales"] a[aria-current="page"]').innerText()).trim() === "Reports"
    && (await page.getByRole("link", { name: "Back to Reports" }).getAttribute("href")) === "/sales/reports");
  const asked = (await log()).log.slice(before).filter((l) => l.rpc === "risk_report");
  check("risk_report is asked for once, with nothing to pass", asked.length === 1 && Object.keys(asked[0].body).length === 0, JSON.stringify(asked.map((l) => l.body)));

  // The answer line comes first: the top risk, its order-by day by the deadline rule (Wed 25 Nov 01:03 reads Tue 24 Nov, as
  // on Next batch) or the batch on the way, what to do, and what a day's delay can cost at most.
  const lead = (await page.locator(".risk-lead").innerText()).replace(/\s+/g, " ").trim();
  check("the answer line names the top risk, what to do and what it costs", lead === S.lead, lead);

  // The chip and the sentence are two words apart, as a screen reader reads them (no "Act nowTop risk").
  const leadText = (await page.locator(".risk-lead").textContent()).replace(/\s+/g, " ").trim();
  check("the answer line reads 'Act now Top risk: …' with a space after the chip", leadText.startsWith("Act now Top risk:"), leadText.slice(0, 40));

  // Tiles.
  const tiles = (await page.locator(".kpi").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  const tile = (label) => tiles.find((t) => t.toLowerCase().startsWith(label.toLowerCase())) ?? "";
  check(`Expected loss, all risks: ${S.total} (the report's total), and about what the top one costs`,
    tile("Expected loss, all risks") === `EXPECTED LOSS, ALL RISKS ${S.total} 7 risks; the top one is ${S.maths.R1.slice(S.maths.R1.indexOf("about"))}`, tile("Expected loss, all risks"));
  check(`Chance short on pick-up: ${S.short}`, tile("Chance short on pick-up") === `CHANCE SHORT ON PICK-UP ${S.short}`, tile("Chance short on pick-up"));
  check("Owed by buyers: ₱9,950, ₱340 Very late, Act now", tile("Owed by buyers") === "OWED BY BUYERS ₱9,950 ₱340 Very late Act now", tile("Owed by buyers"));
  check(`Can pay out ₱0, as on Home and Money: ${S.canPay}`, tile("Can pay out") === `CAN PAY OUT ₱0 ${S.canPay}`, tile("Can pay out"));

  // The register: ranked by expected loss, a status with words on every row.
  const rows = page.locator(".risk-row");
  const ids = await rows.evaluateAll((els) => els.map((e) => e.dataset.risk));
  check("seven risks, in the report's order", ids.join(",") === S.first && ids.join(",") === fixture.register.map((x) => x.id).join(","), ids.join(","));
  const maths = (await page.locator(".risk-row__math").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
  const expected = maths.map((m) => pesoNum(m.split("about")[1]));
  check("ranked by expected loss, biggest first", expected.every((v, i) => i === 0 || v <= expected[i - 1]), expected.join(" ≥ "));
  check("R4 reads 60% × ₱478 = about ₱287", maths[ids.indexOf("R4")] === "60% × ₱478 = about ₱287", maths[ids.indexOf("R4")]);
  check(`the shelf emptying reads ${S.maths.R1}`, maths[ids.indexOf("R1")] === S.maths.R1, maths[ids.indexOf("R1")]);
  check(`a payout leaving the next order short reads ${S.maths.R6} (what Batch 4 is short if paid at order)`, maths[ids.indexOf("R6")] === S.maths.R6, maths[ids.indexOf("R6")]);
  check(`the fund short on pick-up reads ${S.maths.R2}: one more decimal than the tile's, so it multiplies out`, maths[ids.indexOf("R2")] === S.maths.R2, maths[ids.indexOf("R2")]);
  // R7's likelihood shows one more decimal, so the sum multiplies out (2.2% × ₱9,950 would be ₱219).
  check("R7 reads 2.23% × ₱9,950 = about ₱222", maths[ids.indexOf("R7")] === "2.23% × ₱9,950 = about ₱222", maths[ids.indexOf("R7")]);
  // A week without a delivery: ₱3,344 at 18:45 (Empty shelves' sell-out figure), ₱3,343 at 18:47.
  const WK = S.week;
  check(`R5 reads 5% × ${WK} = about ₱167, the week without a delivery`, maths[ids.indexOf("R5")] === `5% × ${WK} = about ₱167`, maths[ids.indexOf("R5")]);
  const words = await rows.evaluateAll((els) => els.map((e) => e.querySelector(".chip")?.textContent?.trim() ?? ""));
  check(`status words, by what each is expected to cost: ${S.words}`, words.join(",") === S.words, words.join(","));
  const total = (await page.locator(".risk-total").innerText()).replace(/\s+/g, " ");
  check(`the register's total is about ${S.total}`, total === `Expected loss, all risks about ${S.total}`, total);
  const t1 = await text();
  check("each risk goes by its name: no codes on the page", !/\bR[1-7]\b/.test(t1), t1.match(/.{20}\bR[1-7]\b.{20}/)?.[0]);
  check(`the week without a delivery: 7 empty days at about ₱478 = about ${WK} (the empty day is rounded, so no ×)`,
    t1.includes(`A week with no delivery: 7 empty days at about ₱478 = about ${WK}.`));
  check("the weekly review is due, in an amber notice with words", t1.includes("Not reviewed this week. Owner: at the Monday review, set how likely the tax, supplier and payout risks are."));
  check("the top risk says when the shelf empties and when Batch 4 would come", t1.includes(S.shelf));
  const amber = words.filter((w) => w !== "On track").length;
  check("each amber or red row says what to do, a green one doesn't", (await page.locator("#register .risk-row__action").count()) === amber, String(amber));
  check("computed rows say so, assumed rows say who sets them",
    await page.locator(".risk-row__source").allInnerTexts().then((s) =>
      s.filter((x) => x === "Worked out from the records.").length === 4
        && s.filter((x) => x === (ROLE === "owner" ? "Assumed until you set it." : "Assumed until the owner sets it.")).length === 3));

  // The other blocks.
  check("money for Batch 4: what it costs, what the fund has, and what 4 times in 5 it has by pick-up", t1.includes(S.money), t1.slice(t1.indexOf("Money for Batch 4"), t1.indexOf("Money for Batch 4") + 260));
  check("…short if paid at order, how long until the money is there, and what that costs",
    t1.includes(`Short if paid at order The supplier's terms aren't recorded: ask to pay on pick-up. ${S.atOrder}`), t1.slice(t1.indexOf("Short if paid"), t1.indexOf("Short if paid") + 220));
  const fund = (await page.locator(".risk-fund").innerText()).replace(/\s+/g, " ");
  const F = S.fund;
  check(`the fund on pick-up: ${F.now} now, ${F.p5} / ${F.p20} / ${F.mean}, against ${F.cost}`,
    [`Batch 4 costs ${F.cost}`, `Fund now ${F.now}`, `19 times in 20 at least ${F.p5}`, `4 times in 5 at least ${F.p20}`, `on average ${F.mean}`].every((x) => fund.includes(x)), fund);
  // The cost line falls between two of the bars (now, 19 in 20, 4 in 5, the average), as the amounts do.
  const at = await page.evaluate(() => ({
    line: document.querySelector(".risk-fund__row .risk-fund__line").getBoundingClientRect().left,
    bars: [...document.querySelectorAll(".risk-fund__bar")].map((b) => b.getBoundingClientRect().right),
  }));
  check(`the cost line (${F.cost}) sits between the bars for ${[F.now, F.p5, F.p20, F.mean][F.between[0]]} and ${[F.now, F.p5, F.p20, F.mean][F.between[1]]}`,
    at.bars.length === 4 && at.bars[F.between[0]] < at.line && at.line < at.bars[F.between[1]], JSON.stringify(at));
  check(`chance short on pick-up between Sun 6 Dec and Thu 10 Dec, and the profit lost waiting: ${S.pickup}`,
    t1.includes(`Chance short on pick-up pick-up between Sun 6 Dec and Thu 10 Dec ${S.pickup}`), t1.slice(t1.indexOf("Chance short on pick-up pick-up"), t1.indexOf("Chance short on pick-up pick-up") + 220));
  check(`what-ifs: ${S.whatIf[0]}% with a 5-day delivery, ${S.whatIf[1]}% with slower collections`,
    t1.includes(`With a 5-day delivery the fund is short ${S.whatIf[0]}% of the time`) && t1.includes(`it is short ${S.whatIf[1]}% of the time`));
  check("credit: the rule from 34 paid sales", /From 34 sales paid in full: half within 9 days\. Late after 11 days, Very late after 18\./.test(t1));
  check("credit: days of sales, share on credit, largest buyer's share, bad debt",
    /13\.9 days/.test(t1) && /82\.7%/.test(t1) && /13\.9%/.test(t1) && /Like 14 buyers each owing the same\./.test(t1) && /Expected bad debt/.test(t1));
  check("credit bar has a table view", (await page.locator("#credit .chart__table").count()) === 1);
  check("stock: what ordering today would still cost", t1.includes(S.today), t1.slice(t1.indexOf("If ordered today"), t1.indexOf("If ordered today") + 160));
  // The order-by day keeps a spare (the pods outlast the delivery 9 times in 10) and is the day Next batch shows.
  check("stock: the order-by day, by the deadline rule, and its status", t1.includes(S.orderBy), t1.slice(t1.indexOf("Order by"), t1.indexOf("Order by") + 140));
  check("stock: each day's delay costs at most an empty day's profit; ₱0 while the order-by day is ahead", t1.includes(S.delay), t1.slice(t1.indexOf("Each day's delay"), t1.indexOf("Each day's delay") + 100));
  // Payout: the one figure Home and Money have, what is kept for the next batch by its range on Next batch (never by the
  // bill of the batch on the way), the money set aside so far, and the most the app allows.
  const pay = (await page.locator("#payout").innerText()).replace(/\s+/g, " ");
  check("payout: Can pay out and why, what is kept for the next batch, and the money set aside against its range", pay.includes(S.pay), pay);
  check("…then the most the app allows, once the owner is paid back, and the last payout; nothing is owed to the owner, so no line for it",
    pay.includes("The app allows up to cash after tax, suppliers and the money set aside, once the owner is paid back ₱0")
      && pay.includes("Last payout: ₱4,232 on Wed 25 Nov.") && !pay.includes("Pay the owner back first"), pay);
  if (PLAN) check("the money set aside is judged by Batch 5's range, never by Batch 4's bill", !pay.includes(S.fund.cost), pay);
  check("supplier, lines and tax", /One supplier's share of goods bought/.test(t1) && /BLXCK Signature 88000/.test(t1) && t1.includes(`At 3%: ₱872 on sales so far, about ₱642 a month; ${ROLE === "owner" ? "set it" : "the owner sets it"} on Money → Settings 0% Watch`));
  check(`a week without a delivery: 7 empty days at about ₱478, ${WK}${PLAN ? "" : " (as on Empty shelves)"}`,
    t1.includes(`A week without a delivery 7 empty days at about ₱478 ${WK}`), t1.slice(t1.indexOf("A week without"), t1.indexOf("A week without") + 70));
  // R3's what to do: only the owner saves the tax rate (0% is an answer too), so a manager is told to ask the owner.
  check(ROLE === "owner" ? "the tax risk: ask the accountant, then save the tax rate on Money → Settings, 0% too" : "the tax risk (manager): ask the accountant, then ask the owner to save the tax rate",
    (await page.locator("#risk-R3 .risk-row__action").innerText()).replace(/\s+/g, " ") === (ROLE === "owner"
      ? "What to do: Ask the accountant, then save the tax rate on Money → Settings (0% too, if none is due)." : "What to do: Ask the accountant, then ask the owner to save the tax rate."),
    await page.locator("#risk-R3 .risk-row__action").innerText());
  // The fixture has no names; made-up test names look like "Zed Buyer" or "Buyer 07".
  check("no buyer names on the page", !/\bBuyer\b|Zed|Ana |Cruz|Reyes/.test(t1));
  // The fold looks like the Weekly review's and Empty shelves': a card row with the chevron on the right, no ▶ marker.
  const fold = await page.locator("details.risk-how > summary").evaluate((s) => {
    const chev = s.querySelector(".cat__chevron");
    const box = s.getBoundingClientRect();
    return { cls: s.className, display: getComputedStyle(s).display, marker: getComputedStyle(s).listStyleType,
      chevRight: chev ? Math.round(box.right - chev.getBoundingClientRect().right) : null, last: s.lastElementChild === chev };
  });
  check("How it's worked out folds like the Weekly review's: chevron on the right, no native ▶ marker",
    fold.cls === "cat__head" && fold.display === "flex" && fold.last && fold.chevRight !== null && fold.chevRight <= 24, JSON.stringify(fold));
  await page.locator("details.risk-how summary").click();
  check("How it's worked out opens", /Expected loss = how likely × what it costs in pesos/.test(await text()));
  check("…and its chevron turns", (await page.locator("details.risk-how[open] .cat__chevron").count()) === 1);
  check("How it's worked out: Late once 4 in 5 had been paid; Very late once 19 in 20, at least a week after Late (as Help says)",
    (await text()).includes("Late once 4 in 5 of them had been paid; Very late once 19 in 20 had been paid, and at least a week after Late (7 and 30 days until 10 are paid)."));
  check("How it's worked out: the empty shelf has the odds of the order-by day (so Risks can't say On track while Home says Order today)",
    (await text()).includes("The empty shelf has the same odds as the order-by day: how much the pods sold swings from day to day, and how long deliveries take."));
  const batch = PLAN ? 5 : 4;
  check("How it's worked out: Can pay out by the same rule as Home and Money, and what the app itself allows", (await text()).includes(
    `Can pay out = cash − tax not paid yet − what is owed to suppliers − Batch ${batch} (its Suggested cost, or what is set aside when that is more), never above the profit kept, and ₱0 while the owner is owed. The app's own limit leaves out only the money already set aside.`));
  const go = [["/collectibles", "Collect on Owed"], ["/restock", "Open Next batch"], ["/sales/pnl#next-restock", "Set money aside"], ...(ROLE === "owner" ? [["/sales/pnl#settings", "Open Money settings"]] : [])];
  for (const [href, name] of go) {
    const link = page.locator(`main a.risk-action[href="${href}"]`);
    check(`${name} (${href}) shows its pending bar`, (await link.count()) === 1 && (await link.innerText()).trim() === name && (await link.locator(".link-pending").count()) === 1);
  }

  // Setting how likely: owner only.
  if (ROLE === "owner") {
    const PAYOUT = "Set how likely: A payout leaves the next order short";
    const sets = await page.getByRole("button", { name: /^Set how likely: / }).evaluateAll((els) => els.map((e) => `${e.closest(".risk-row").dataset.risk} ${e.getAttribute("aria-label").slice(16)}`));
    check("the owner can set the tax, supplier and payout risks, each button named for its risk; not the others",
      sets.sort().join(" | ") === "R3 Percentage tax due at 3% | R5 Supplier can't supply for a week | R6 A payout leaves the next order short", sets.join(" | "));
    // Focus follows the form: Enter on Set how likely lands on How likely this week; Cancel puts it back on the button.
    await page.getByRole("button", { name: PAYOUT }).focus();
    await page.keyboard.press("Enter");
    await page.locator("#risk-R6 form").waitFor();
    const afterOpen = await page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName);
    await page.locator("#risk-R6 form").getByRole("button", { name: "Cancel" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: PAYOUT }).waitFor();
    const afterCancel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName);
    check("keyboard: opening the form focuses How likely this week; Cancel focuses Set how likely again",
      afterOpen === "risk-R6-likelihood" && afterCancel === PAYOUT, `${afterOpen} | ${afterCancel}`);
    await page.getByRole("button", { name: "Set how likely: Supplier can't supply for a week" }).click();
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
    await page.getByText(/^Saved: Supplier can't supply for a week\.$/).waitFor();
    const reviews = (await log()).reviews;
    const last = reviews[reviews.length - 1];
    check("saving sends review_risk {p_id R5, p_likelihood_pct 20, p_note}",
      reviews.length === nBefore + 1 && last.p_id === "R5" && last.p_likelihood_pct === 20 && last.p_note === "Supplier says stock is fine", JSON.stringify(last));
    // The notice is at the top of the page, where the redirect lands.
    check("it comes back with a saved notice", (await page.locator(".notice--success").count()) === 1 && /Its expected loss and rank use your figure/.test(await text()));
  } else {
    check("a manager sees no form to set how likely", (await page.getByRole("button", { name: /Set how likely/ }).count()) === 0
      && (await page.getByRole("button", { name: "Save likelihood" }).count()) === 0);
    check("no Money settings link for a manager", (await page.locator('main a[href="/sales/pnl#settings"]').count()) === 0);
  }
  check("no sideways scroll on a 390px phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));

  // Payout → Set money aside opens Money at its card (owners and managers both set it).
  await page.locator("#payout").getByRole("link", { name: "Set money aside" }).click();
  await page.waitForURL(/\/sales\/pnl#next-restock$/, { waitUntil: "commit" });
  await page.locator("#next-restock").waitFor();
  check("Set money aside opens Money at Money set aside for the next batch", (await page.locator("#next-restock h2").innerText()).trim() === "Money set aside for the next batch");
  // The Weekly review's Bottom line has the same batch and the same order-by day.
  await page.goto(`${B}/sales/scorecard`);
  await page.locator(".sc-bottom").waitFor({ timeout: 120000 });
  const order = (await page.locator(".sc-bottom__item").allInnerTexts()).map((x) => x.replace(/\s+/g, " ")).find((x) => /Order /.test(x)) ?? "";
  check(`the Weekly review says the same: ${S.review}`, order.includes(S.review), order);

  // The owner saved the rate as 0% (no percentage tax is due): the tax risk is settled, as the database reports it then
  // (R3 set to 0% by the owner, last by expected loss), and nothing asks to confirm the rate any more.
  if (!PLAN) {
    const put = (more) => fetch(`${MOCK}/__answer`, { method: "POST", body: JSON.stringify({ fn: "risk_report", ...more }) });
    const settled = JSON.parse(JSON.stringify(fixture));
    const tax = settled.register.find((x) => x.id === "R3");
    settled.total_expected_cents -= tax.expected_cents;
    Object.assign(tax, { likelihood: 0, likelihood_from: "owner", expected_cents: 0, status: "green", reviewed: { at: settled.run_at, likelihood_pct: 0, note: "Tax rate saved as 0%: no percentage tax is due" } });
    settled.register.sort((a, b) => b.expected_cents - a.expected_cents || a.id.localeCompare(b.id)).forEach((x, i) => { x.rank = i + 1; });
    Object.assign(settled.tax, { confirmed: true, status: "green" });
    await put({ answer: settled });
    await page.goto(`${B}/sales/risk`);
    const row = (await page.locator("#risk-R3").innerText()).replace(/\s+/g, " ").trim();
    check("the rate saved as 0%: the tax risk is On track, last, at no expected loss; it says the rate is confirmed, with nothing to do",
      /^7 Percentage tax due at 3% On track 0% × ₱872 = about ₱0 The tax rate is confirmed at 0%: no percentage tax is due\./.test(row) && !/What to do|Ask the accountant/.test(row)
        && row.includes("Note: Tax rate saved as 0%: no percentage tax is due"), row);
    const all = await text();
    check("…and so does the tax line further down", all.includes(`confirmed: no percentage tax is due; ${ROLE === "owner" ? "set it" : "the owner sets it"} on Money → Settings 0% On track`) && !all.includes("not confirmed"), all.slice(all.indexOf("no percentage tax is due;") - 60, all.indexOf("no percentage tax is due;") + 80));
    await put({});
  }

  // A 360px phone, light and dark.
  for (const scheme of ["light", "dark"]) {
    const c2 = await browser.newContext({ viewport: { width: 360, height: 780 }, colorScheme: scheme });
    await c2.addCookies([cookie]);
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(`${B}/sales/risk`);
    await p2.getByRole("heading", { name: "Risks this week" }).waitFor();
    if (ROLE === "owner") await p2.locator("#risk-R3 .risk-review__open").click();
    check(`360px ${scheme}: no sideways scroll`, !(await p2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await p2.screenshot({ path: `${__dirname}/shots/risk-${ROLE}${PLAN && `-${PLAN}`}-360-${scheme}.png`, fullPage: true });
    await c2.close();
  }

  check("no page errors", errors.length === 0, errors.join("; "));
  console.log(r.join("\n"));
  await browser.close();
})();
