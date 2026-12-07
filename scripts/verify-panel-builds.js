#!/usr/bin/env node
// Run the whole test suite on both panel bundles (docs/ui-ts-remaining-work.md).
//
// media/panel.js is built two ways:
//   - esbuild (scripts/build-panel-esbuild.js) — the shipping bundle, what
//     VS Code and WebStorm load;
//   - concatenation (scripts/build-panel.js) — the reference build the type
//     gate checks and maps diagnostics from (media/.typecheck/panel.js).
// Both must pass the same suite — the DOM smoke included — so the two builds
// cannot drift apart. Afterwards the shipping (esbuild) bundle is rebuilt, so
// the working tree ends up in its shipping state.
//
// Exit code is non-zero if either run failed.
//
//   node scripts/verify-panel-builds.js        (npm run test:builds)

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");

const tests = fs
  .readdirSync(path.join(ROOT, "tests"))
  .filter((name) => name.endsWith(".test.js"))
  .sort()
  .map((name) => path.join("tests", name));

const variants = [
  { label: "esbuild bundle", script: "build-panel-esbuild.js", shipping: true },
  { label: "concatenating bundle", script: "build-panel.js", shipping: false },
];

let failed = 0;
for (const variant of variants) {
  console.log(`\nverify-panel-builds: building the ${variant.label}…`);
  const built = spawnSync(process.execPath, [path.join(__dirname, variant.script)], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (built.status !== 0) {
    console.error(`verify-panel-builds: ${variant.script} failed to build`);
    failed++;
    continue;
  }
  console.log(`verify-panel-builds: running ${tests.length} test files on the ${variant.label}…`);
  const run = spawnSync(process.execPath, ["--test", ...tests], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (run.status !== 0) failed++;
}

console.log("\nverify-panel-builds: restoring the shipping (esbuild) bundle…");
spawnSync(process.execPath, [path.join(__dirname, "build-panel-esbuild.js")], {
  cwd: ROOT,
  stdio: "inherit",
});

console.log(
  failed
    ? `verify-panel-builds: FAILED — ${failed} of ${variants.length} builds did not pass`
    : `verify-panel-builds: OK — both builds pass ${tests.length} test files`
);
process.exit(failed ? 1 : 0);
