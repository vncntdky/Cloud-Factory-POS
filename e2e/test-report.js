// End-to-end: Compare batches, the owner's batch report (Sales → Reports → Compare batches) against mock-restock.js with REPORT=1 (two
// batches), or REPORT=3 (three, the newest with nothing sold: All batches). Owner: the way in from Reports and from a batch's page, the picker (another batch, nothing to compare),
// tiles, both day-by-day charts with their readout (pointer and keys), bars drawn to scale, flavours, statement,
// next steps, a 360px phone and dark mode with no sideways scroll, the database asked for both batches.
// Managers and staff: no way in (a manager's Reports list has no Compare batches), and the page says it is for the owner. ROLE=owner|manager|cashier.
const { chromium } = require("playwright");
const b64url = (s) => Buffer.from(s).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = [b64url('{"alg":"HS256"}'), b64url(JSON.stringify({ sub: "aaaaaaaa-1111-4111-8111-000000000001", exp })), b64url("signature")].join(".");
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user: { id: "aaaaaaaa-1111-4111-8111-000000000001" } };
const B = "http://127.0.0.1:3100";
const ROLE = process.env.ROLE || "owner";
const B1 = "bbbbbbbb-0000-4000-8000-000000000001";
const B2 = "bbbbbbbb-0000-4000-8000-000000000002";
const B3 = "bbbbbbbb-0000-4000-8000-000000000003";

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

  if (ROLE !== "owner") {
    await page.goto(`${B}/sales/reports`);
    if (ROLE === "manager") {
      const names = (await page.locator(".report-row .list-row__title > span:first-child").allInnerTexts()).map((x) => x.trim());
      check("Reports lists every report but Compare batches", names.length === 9 && !names.includes("Compare batches") && (await page.locator('main a[href^="/sales/report?"], main a[href="/sales/report"]').count()) === 0, names.join(" / "));
    } else {
      check("Reports is for owners and managers: no list, no Compare batches", (await page.getByText("This page is for owners and managers.").count()) === 1 && (await page.locator(".report-row").count()) === 0);
    }
    await page.goto(`${B}/restock/batches/${B1}`);
    check("no Compare button on a batch's page", (await page.getByRole("link", { name: /Compare/ }).count()) === 0 && (await page.locator('a[href^="/sales/report"]').count()) === 0);
    await page.goto(`${B}/sales/report`);
    check("the page says it is for the owner", (await page.getByText("Comparing batches is for the owner.").count()) === 1);
    const log = (await (await fetch("http://127.0.0.1:54321/__log")).json()).log.filter((l) => l.rpc === "batch_report");
    check("the report data was never asked for", log.length === 0, JSON.stringify(log));
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(r.join("\n"));
    await browser.close();
    return;
  }

  if (process.env.REPORT === "3") {
    // Three batches, the newest just received with nothing sold: compare it with All batches.
    await page.goto(`${B}/sales/report`);
    await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
    const batchSel = page.getByLabel("Batch", { exact: true });
    const vsSel = page.getByLabel("Compare with");
    check("it starts on the newest batch, compared with the one before", (await batchSel.inputValue()) === B3 && (await vsSel.inputValue()) === B2);
    check("a batch with nothing sold says so", /Batch 3 hasn't sold anything yet/.test(await text()));
    const options = await vsSel.locator("option").allInnerTexts();
    check("Compare with offers All batches", options.includes("All batches"), options.join(" / "));
    await vsSel.selectOption("all");
    await page.waitForURL(/vs=all/, { waitUntil: "commit" });
    await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
    check("All batches stays picked", (await vsSel.inputValue()) === "all");
    const pace = page.locator(".rpt-lines").first();
    check("the charts draw a line for every batch", (await pace.locator("polyline.rpt-line").count()) === 3);
    const ends = await pace.locator(".rpt-endlabel").allTextContents();
    check("each line is named at its end", ["Batch 1", "Batch 2", "Batch 3"].every((t) => ends.includes(t)), ends.join(" / "));
    check("cost lines only for the batch reported and the one before", (await page.locator(".rpt-lines").nth(1).locator("line.rpt-level").count()) === 2);
    const head = await page.locator(".rpt-st thead th").allInnerTexts();
    check("the statement has a column per batch, oldest first", head.slice(1).join(",").toLowerCase() === "batch 1,batch 2,batch 3", head.join(" / "));
    const tile = await page.locator(".kpi").first().innerText();
    check("the tiles compare with the batch before", /Batch 2: /.test(tile) && !/Batch 1: /.test(tile), tile.replace(/\n/g, " | "));
    check("the header names every batch compared", /Compared with every other batch: Batch 2 and Batch 1/.test(await text()));
    const svg = pace.locator("svg");
    await svg.scrollIntoViewIfNeeded();
    const box = await svg.boundingBox();
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height / 2);
    const tip = await pace.locator(".chart__tip").innerText().catch(() => "");
    check("the readout lists every batch on that day", ["Batch 3", "Batch 2", "Batch 1"].every((t) => tip.includes(t)), tip.replace(/\n/g, " | "));
    check("no sideways scroll", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await page.screenshot({ path: `${__dirname}/shots/report-owner-all.png`, fullPage: true });
    // Another batch goes back to comparing with the one before it.
    await batchSel.selectOption(B2);
    await page.waitForURL(new RegExp(`batch=${B2}$`), { waitUntil: "commit" });
    await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
    check("another batch starts compared with the one before it", (await vsSel.inputValue()) === B1);
    check("no page errors", errors.length === 0, errors.join("; "));
    console.log(r.join("\n"));
    await browser.close();
    return;
  }

  // The way in: Reports → Compare batches.
  await page.goto(`${B}/sales/reports`);
  await page.getByRole("link", { name: /^Compare batches/ }).click();
  await page.waitForURL(/\/sales\/report$/, { waitUntil: "commit" });
  await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
  check("Reports → Compare batches opens it, with Reports lit and the way back to the list", (await page.locator('nav[aria-label="Sales"] a[aria-current="page"]').innerText()).trim() === "Reports"
    && (await page.getByRole("link", { name: "Back to Reports" }).getAttribute("href")) === "/sales/reports");
  const batchSel = page.getByLabel("Batch", { exact: true });
  const vsSel = page.getByLabel("Compare with");
  check("it starts on the newest batch, compared with the one before", (await batchSel.inputValue()) === B2 && (await vsSel.inputValue()) === B1);
  const t1 = await text();
  check("the lead says what the batch made against the other", /Batch 2 has made ₱[\d,.]+ net profit so far, ₱[\d,.]+ (more|less) than Batch 1/.test(t1), t1.slice(0, 260));
  const tiles = await page.locator(".kpi").allInnerTexts();
  const labels = tiles.map((x) => x.split("\n")[0].trim().toLowerCase());
  check("tiles: net profit, margin, sales, pieces, pace, payback, owed, owner's and manager's shares",
    ["net profit so far", "net margin", "net sales", "pieces sold", "selling pace", "earned back its cost", "still owed"].every((l) => labels.includes(l))
      && labels.some((l) => l.startsWith("owner's share")) && labels.some((l) => l.startsWith("manager's share")), labels.join(" / "));
  check("each tile shows Batch 1 to compare", tiles.filter((x) => /Batch 1: /.test(x)).length >= 8);

  // Charts: both lines, the cost lines and the readout.
  const pace = page.locator(".rpt-lines").first();
  check("the pace chart draws a line per batch", (await pace.locator("polyline.rpt-line").count()) === 2);
  check("the payback chart draws each batch's cost in full", (await page.locator(".rpt-lines").nth(1).locator("line.rpt-level").count()) === 2);
  const svg = pace.locator("svg");
  await svg.scrollIntoViewIfNeeded();
  const box = await svg.boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  const tip = await pace.locator(".chart__tip").innerText().catch(() => "");
  check("pointing at the chart reads that day for both batches", /^Day \d+/.test(tip) && /Batch 2/.test(tip) && /Batch 1/.test(tip), tip.replace(/\n/g, " | "));
  await page.mouse.move(1, 1);
  await pace.locator(".rpt-lines__plot").focus();
  await page.keyboard.press("ArrowLeft");
  const keyTip = await pace.locator(".chart__tip").innerText().catch(() => "");
  check("the arrow keys read the days too", /^Day \d+/.test(keyTip), keyTip.replace(/\n/g, " | "));
  await page.keyboard.press("Escape");

  // Bars drawn to scale; a share shows inside only where it fits.
  const scale = await page.evaluate(() =>
    [...document.querySelectorAll(".rpt-bar")].map((bar) => {
      const parts = [...bar.querySelectorAll(".rpt-part")];
      const total = parts.reduce((n, p) => n + p.getBoundingClientRect().width, 0);
      const grow = parts.reduce((n, p) => n + Number(p.style.flexGrow), 0);
      return parts.every((p) => Math.abs(p.getBoundingClientRect().width / total - Number(p.style.flexGrow) / grow) < 0.02 || p.getBoundingClientRect().width <= 3)
        && parts.every((p) => { const l = p.querySelector(".rpt-part__label"); return !l || l.hidden || l.offsetWidth <= p.clientWidth; });
    }),
  );
  check("bar parts are drawn to scale and no share spills out of its part", scale.length === 4 && scale.every(Boolean), JSON.stringify(scale));
  await page.locator(".rpt-bar").first().click();
  const barTip = await page.locator(".rpt-bars__tip").first().innerText().catch(() => "");
  check("tapping a bar lists every part of it", /Cost of the pieces sold/.test(barTip) && /Net profit so far/.test(barTip), barTip.replace(/\n/g, " | "));

  const t2 = await text();
  check("flavours, statement and next steps are there",
    /Flavours: days until each sold out/.test(t2) && /Statement, side by side/.test(t2) && /What to do next/.test(t2) && /Collect the ₱[\d,.]+ still owed on Batch 2/.test(t2));
  const owed = await page.locator(".rpt-owed").first().innerText();
  check("who still owes is listed", /Ana Cruz/.test(owed), owed);
  check("flavour names drop what every product shares", (await page.locator(".rpt-fl__name").allInnerTexts()).every((n) => !/MAX Pods/.test(n)));
  check("no sideways scroll on a 390px phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  const log = (await (await fetch("http://127.0.0.1:54321/__log")).json()).log.filter((l) => l.rpc === "batch_report");
  check("the database was asked for both batches", [B1, B2].every((id) => log.some((l) => l.body.p_batch === id)), JSON.stringify(log.map((l) => l.body)));
  await page.screenshot({ path: `${__dirname}/shots/report-owner.png`, fullPage: true });

  // Nothing to compare with.
  await vsSel.selectOption("none");
  await page.waitForURL(/vs=none/, { waitUntil: "commit" });
  await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
  const t3 = await text();
  check("compare with Nothing: one batch, no comparison lines", !/Batch 1: /.test(t3) && (await page.locator(".rpt-lines").first().locator("polyline.rpt-line").count()) === 1);
  // The oldest batch has none before it.
  await batchSel.selectOption(B1);
  await page.waitForURL(new RegExp(`batch=${B1}`), { waitUntil: "commit" });
  await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
  check("Batch 1 has nothing before it to compare with", (await vsSel.inputValue()) === "none" && /Batch 1 has made/.test(await text()));

  // Change the date a batch arrived, from its report; the comparison stays.
  await page.goto(`${B}/sales/report?batch=${B2}&vs=${B1}`);
  await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
  const was = await page.evaluate(() => document.querySelector(".rpt .t-sm.muted")?.textContent ?? "");
  await page.getByRole("button", { name: "Change the date Batch 2 arrived" }).click();
  const dateInput = page.getByLabel("Arrived on");
  const current = await dateInput.inputValue();
  const earlier = new Date(Date.parse(current + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  await dateInput.fill(earlier);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/date=saved/, { waitUntil: "commit" });
  await page.getByText(/Batch 2 now arrived on/).waitFor();
  const header = await page.evaluate(() => document.querySelector(".rpt .t-sm.muted")?.textContent ?? "");
  const shown = new Date(earlier + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  check("the date a batch arrived can be changed from its report", header.replace(/\u00a0/g, " ").includes(`Batch 2 arrived on ${shown}`) && header !== was, header.slice(0, 80));
  check("the comparison stays after saving", (await page.getByLabel("Compare with").inputValue()) === B1 && new URL(page.url()).searchParams.get("vs") === B1);
  const log2 = (await (await fetch("http://127.0.0.1:54321/__log")).json()).log.filter((l) => l.rpc === "set_batch_received_on");
  check("only the date is sent", log2.length === 1 && log2[0].body.p_batch === B2 && log2[0].body.p_date === earlier, JSON.stringify(log2.map((l) => l.body)));
  // A later date is fine (a batch can be entered before it arrives); before the day it was ordered is refused.
  const todayIso = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  await page.getByRole("button", { name: "Change the date Batch 2 arrived" }).click();
  await page.getByLabel("Arrived on").fill(todayIso);
  await page.getByRole("button", { name: "Save changes" }).click();
  // The URL already says date=saved from the first change: wait for the save itself.
  let movedTo = null;
  for (let k = 0; k < 50 && movedTo !== todayIso; k++) {
    await page.waitForTimeout(100);
    movedTo = (await (await fetch("http://127.0.0.1:54321/__log")).json()).batches.find((b) => b.id === B2)?.received_on;
  }
  await page.getByRole("button", { name: "Change the date Batch 2 arrived" }).waitFor();
  check("the date can move later than the day its pieces were recorded", movedTo === todayIso, String(movedTo));
  await page.getByRole("button", { name: "Change the date Batch 2 arrived" }).click();
  await page.getByLabel("Arrived on").fill(new Date(Date.now() + 8 * 3600000 - 5 * 86400000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText(/was ordered on .*so it can't arrive before that/).waitFor();
  check("a date before the day it was ordered is refused, saying why", (await page.getByText(/can't arrive before that/).count()) === 1);
  await page.getByRole("button", { name: "Cancel" }).click();

  // From a batch's page.
  await page.goto(`${B}/restock/batches/${B2}`);
  await page.getByRole("link", { name: "Compare Batch 2" }).click();
  await page.waitForURL(new RegExp(`/sales/report\\?batch=${B2}`), { waitUntil: "commit" });
  await page.getByRole("heading", { name: "How fast it sold" }).waitFor();
  check("Compare on a batch's page opens it on that batch", (await batchSel.inputValue()) === B2);

  // A small phone, and dark mode.
  for (const [w, scheme] of [[360, "light"], [390, "dark"]]) {
    const c2 = await browser.newContext({ viewport: { width: w, height: 740 }, colorScheme: scheme });
    await c2.addCookies([cookie]);
    const p2 = await c2.newPage();
    p2.on("pageerror", (e) => errors.push(e.message));
    await p2.goto(`${B}/sales/report`);
    await p2.getByRole("heading", { name: "How fast it sold" }).waitFor();
    const extra = await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`no sideways scroll at ${w}px (${scheme})`, extra <= 1, String(extra));
    await p2.screenshot({ path: `${__dirname}/shots/report-owner-${w}-${scheme}.png`, fullPage: true });
    await c2.close();
  }

  check("no page errors", errors.length === 0, errors.join("; "));
  console.log(r.join("\n"));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
