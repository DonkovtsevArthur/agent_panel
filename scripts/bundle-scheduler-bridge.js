#!/usr/bin/env node
/**
 * Bundle the Tauri scheduler bridge (Node process hosted by Harbor Desktop).
 * Output: out/schedulerBridge.js (no vscode dependency, croner/cronstrue bundled).
 */
const path = require("path");
const esbuild = require("esbuild");

const root = path.join(__dirname, "..");

async function main() {
  await esbuild.build({
    entryPoints: [path.join(root, "src/scheduler/bridge.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile: path.join(root, "out/schedulerBridge.js"),
    sourcemap: true,
    logLevel: "info",
    packages: "bundle",
  });
  console.log("bundled out/schedulerBridge.js");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
