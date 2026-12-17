#!/usr/bin/env node
/**
 * Copy plugins bundled with the extension into `out/bundled-plugins` so both
 * hosts can seed them into ~/.harbor/plugins on activation / sidecar start:
 *   - VS Code: out/bundled-plugins ships inside the VSIX;
 *   - JetBrains: prepareHarborResources copies it next to the sidecar.
 *
 * Corporate-only: `HARBOR_CORPORATE=0` (public Marketplace build) must not
 * contain corporate hostnames (the davinci-provider manifest/scripts carry
 * the SSO and gateway hosts), so nothing is copied there.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const srcRoot = path.join(root, "harbor-plugins");
const destRoot = path.join(root, "out", "bundled-plugins");
// `gennadiy-provider` ships with the extension so "refresh arrives with the
// plugin": seeded on activation, its `command` auth (auth.mjs refresh) reaches
// every row on its gateway — including hand-made rows without an `auth` block
// (see docs/plugins.md → `providers[].auth`).
const BUNDLED = ["davinci-provider", "gennadiy-provider"];

const corporate = !(
  process.env.HARBOR_CORPORATE === "0" ||
  process.env.HARBOR_CORPORATE === "false"
);

function main() {
  fs.rmSync(destRoot, { recursive: true, force: true });
  if (!corporate) {
    console.log(
      "sync-bundled-plugins: HARBOR_CORPORATE=0 — bundled plugins skipped"
    );
    return;
  }
  const copied = [];
  for (const name of BUNDLED) {
    const src = path.join(srcRoot, name);
    if (!fs.existsSync(path.join(src, "harbor-plugin.json"))) {
      console.warn(`sync-bundled-plugins: ${name} missing — skip`);
      continue;
    }
    const dest = path.join(destRoot, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(src, dest, { recursive: true });
    copied.push(name);
  }
  console.log(
    `synced bundled-plugins → out/bundled-plugins (${copied.length}): ${copied.join(", ")}`
  );
}

if (require.main === module) {
  main();
}

module.exports = { BUNDLED };
