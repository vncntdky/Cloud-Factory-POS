// The SOP doc ("Cloud Factory POS — Standard Operating Procedures") is built from lib/help.ts, the text the
// app shows under Help & SOPs, so the two always say the same. This prints that text as markdown sections.
//
//   node docs/sop-doc.js            all sections, one after another (to read or paste)
//   node docs/sop-doc.js out.json   { order, sections: { rules, who, sop1…, pictures, screens, words, problems,
//                                    plan-intro, plan-batch, plan-opportunity, plan-risk, plan-scorecard, plan-colours }, tabs, pics }
//
// Each section is one block of the doc: the SOPs tab holds rules, who and every SOP; the App handbook tab
// holds pictures (the images are public/help/*.webp), screens, words and problems; the Planning and risk tab
// holds the intro (PLANNING_INTRO) and one section per PLANNING topic (Help → Planning in the app, owner and manager).
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ts = require("typescript");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "lib/help.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(js, { module: mod, exports: mod.exports, require: () => ({}) });
const H = mod.exports;

const forWho = (roles) => (roles.length === 3 ? "Everyone" : roles.length === 1 ? "Owner" : "Owner & manager");
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const steps = (list) =>
  list
    .map((s, i) => (typeof s === "string" ? `${i + 1}. ${s}` : `${i + 1}. ${s.text}\n${s.sub.map((x) => `    - ${x}`).join("\n")}`))
    .join("\n");

const sections = {};
sections.rules = `## Golden rules\n\n${H.GOLDEN_RULES.map((r, i) => `${i + 1}. ${r}`).join("\n")}`;
sections.who =
  "## Who does what\n\nStaff is the cashier role in the app.\n\n| Task | Owner | Manager | Staff |\n| --- | --- | --- | --- |\n" +
  H.WHO_DOES_WHAT.map((r) => `| ${cell(r.task)} | ${r.owner ? "Yes" : "–"} | ${r.manager ? "Yes" : "–"} | ${r.staff ? "Yes" : "–"} |`).join("\n");
for (const s of H.SOPS) {
  let md = `## SOP ${s.no}: ${s.title}\n\n**For:** ${forWho(s.roles)}. **Who:** ${s.who} **When:** ${s.when}`;
  for (const p of s.parts) md += `\n\n${p.title ? `### ${p.title}\n\n` : ""}${steps(p.steps)}`;
  for (const n of s.notes ?? []) md += `\n\n**${n.label}:** ${n.text}`;
  md += `\n\n**Check:** ${s.check}`;
  sections[`sop${s.no}`] = md;
}
sections.pictures =
  "## The app in pictures\n\nSample products shown. The red numbers match the steps.\n\n" +
  H.PICTURES.map((p) => `### ${p.title}\n\n**For:** ${p.managers ? "Owner & manager" : "Everyone"}. Full steps: SOP ${p.sop}.\n\n${steps(p.steps)}`).join("\n\n");
sections.screens =
  "## The screens\n\n| Screen | Who | What it's for |\n| --- | --- | --- |\n" +
  H.SCREENS.map((s) => `| ${cell(s.screen)} | ${cell(s.who)} | ${cell(s.what)} |`).join("\n");
sections.words =
  "## Words the app uses\n\n| Word | What it means | For |\n| --- | --- | --- |\n" +
  H.WORDS.map((w) => `| ${cell(w.word)} | ${cell(w.meaning)} | ${w.managers ? "Owner & manager" : "Everyone"} |`).join("\n");
sections.problems =
  "## When something looks wrong\n\n| You see | Do this | For |\n| --- | --- | --- |\n" +
  H.PROBLEMS.map((p) => `| ${cell(p.see)} | ${cell(p.doThis)} | ${p.managers ? "Owner & manager" : "Everyone"} |`).join("\n") +
  "\n\nAnything not covered here: write down what you tapped and what the screen said, and tell the owner the same day.";

// Planning and risk (third tab): the intro (what the dated figures are), then one section per topic, after the handbook.
sections["plan-intro"] = H.PLANNING_INTRO;
const table = (t) =>
  `| ${t.head.map(cell).join(" | ")} |\n| ${t.head.map(() => "---").join(" | ")} |\n` + t.rows.map((r) => `| ${r.map(cell).join(" | ")} |`).join("\n");
for (const t of H.PLANNING) {
  let md = `## ${t.title}\n\n**For:** Owner & manager.${t.href ? ` In the app: ${t.open.replace(/^Open /, "")} (${t.href}).` : ""}`;
  for (const p of t.parts) {
    if (p.title) md += `\n\n### ${p.title}`;
    for (const x of p.text ?? []) md += `\n\n${x}`;
    if (p.steps) md += `\n\n${steps(p.steps)}`;
    if (p.table) md += `\n\n${table(p.table)}`;
  }
  sections[t.id] = md;
}

const tabs = {
  SOPs: ["rules", "who", ...H.SOPS.map((s) => `sop${s.no}`)],
  "App handbook": ["pictures", "screens", "words", "problems"],
  "Planning and risk": ["plan-intro", ...H.PLANNING.map((t) => t.id)],
};

const out = process.argv[2];
if (out) {
  const pics = H.PICTURES.map((p) => ({ id: p.id, title: p.title, img: p.img, alt: p.alt }));
  fs.writeFileSync(out, JSON.stringify({ order: Object.keys(sections), sections, tabs, pics }, null, 1));
  console.log(
    `${Object.keys(sections).length} sections, ${H.SOPS.length} SOPs, ${H.PICTURES.length} pictures, ${H.PLANNING.length} planning topics → ${out}`,
  );
} else {
  console.log(Object.values(sections).join("\n\n"));
}
