#!/usr/bin/env node
/**
 * Bundle Harbor Node sidecar for JetBrains (stdio JSON-RPC + agent turns).
 * Output: out/harborSidecar.js
 *
 * - Aliases `vscode` → headless stub
 */
const path = require("path");
const esbuild = require("esbuild");

const root = path.join(__dirname, "..");
const stub = path.join(root, "src/vscodeHeadlessStub.ts");

async function main() {
  await esbuild.build({
    entryPoints: [path.join(root, "src/sidecarMain.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile: path.join(root, "out/harborSidecar.js"),
    sourcemap: true,
    logLevel: "info",
    alias: {
      vscode: stub,
    },
    // playwright / mcp optional — mark heavy optional deps external if pulled
    packages: "bundle",
  });
  console.log("bundled out/harborSidecar.js (with vscode headless stub)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
