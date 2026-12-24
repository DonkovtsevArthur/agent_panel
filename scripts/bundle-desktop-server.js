#!/usr/bin/env node
/**
 * Bundle локального сервера Harbor Desktop (браузерный режим) для JetBrains.
 * Output: out/desktopServer.js (node, без зависимостей на vscode).
 */
const path = require("path");
const esbuild = require("esbuild");

const root = path.join(__dirname, "..");

async function main() {
  await esbuild.build({
    entryPoints: [path.join(root, "src/desktopHost/main.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile: path.join(root, "out/desktopServer.js"),
    sourcemap: true,
    logLevel: "info",
    packages: "bundle",
  });
  console.log("bundled out/desktopServer.js");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
