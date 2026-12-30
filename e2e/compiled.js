// The app's own functions for the suites that check sentences no page reaches: lib/<name>.ts and the lib modules it needs,
// compiled on the fly with TypeScript's own transpiler.
const fs = require("fs");
const path = require("path");

module.exports = function compiled(name) {
  const ts = require("typescript");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "lib-words-"));
  const compile = (f) => {
    if (fs.existsSync(path.join(dir, `${f}.js`))) return;
    const src = fs.readFileSync(path.join(__dirname, "..", "lib", `${f}.ts`), "utf8");
    const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    fs.writeFileSync(path.join(dir, `${f}.js`), js);
    for (const [, m] of js.matchAll(/require\("\.\/([\w-]+)"\)/g)) compile(m);
  };
  try {
    compile(name);
    return require(path.join(dir, `${name}.js`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
