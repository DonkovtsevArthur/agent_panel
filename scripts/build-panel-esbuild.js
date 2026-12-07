// ES module bundle for the webview panel — phase 4 of docs/ui-ts-module-plan.md.
//
// The panel sources under media/src/panel/ are real ES modules now (§3 of
// docs/ui-ts-remaining-work.md: every cross-module name is imported/exported,
// and every module parses on its own). This script bundles them with esbuild
// instead of concatenating them:
//
//   bundle: true       resolve the import graph (it has one big SCC)
//   treeShaking: false keep every export — unused ones still belong to the
//                      panel surface and must not disappear silently
//   keepNames: true    keep function names for the bundle-grepping tests
//   format: "iife"     one script tag, no globals leaked
//   minify: false      the bundle is still a readable artifact (JetBrains
//                      embeds media/panel.js verbatim and humans diff it)
//
// Why this exists: esbuild evaluates module bodies in import-graph order, which
// is NOT the top-to-bottom order the concatenating build has. That is safe
// today only because module bodies declare things and the load-time work lives
// in the per-module `init…()` functions that 23-panel-init.js calls in MODULES
// order. Keep it that way: no side effects in module bodies.
//
// Usage:
//   node scripts/build-panel-esbuild.js                # -> media/panel.js
//   node scripts/build-panel-esbuild.js --out <file>   # any other target
//   node scripts/verify-panel-builds.js                # tests on both bundles
//
// This is the shipping build: `npm run compile`, `npm run package` and
// `npm run package:corporate` all run it. The concatenating build
// (scripts/build-panel.js) stays as the type gate's reference.

const fs = require("fs");
const os = require("os");
const path = require("path");
const esbuild = require("esbuild");

const { MODULES, SRC_DIR, OUT_FILE } = require("./build-panel");

const argv = process.argv.slice(2);
const outIndex = argv.indexOf("--out");
const out = outIndex === -1 ? OUT_FILE : path.resolve(argv[outIndex + 1]);

// Entry: the modules in MODULES order. Order matters only for the boot module
// (23-panel-init.js calls init…() at the end) — the rest is declarations.
const entry = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), "harbor-panel-entry-")),
  "panel-entry.mjs"
);
fs.writeFileSync(
  entry,
  MODULES.map((name) => `import ${JSON.stringify(path.join(SRC_DIR, name))};`).join("\n") + "\n",
  "utf8"
);

esbuild.buildSync({
  entryPoints: [entry],
  bundle: true,
  treeShaking: false,
  minify: false,
  keepNames: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  outfile: out,
  logLevel: "warning",
});

fs.rmSync(path.dirname(entry), { recursive: true, force: true });
console.log(`Wrote ${out} (esbuild, ${MODULES.length} modules from ${SRC_DIR})`);
