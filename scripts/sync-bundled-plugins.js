#!/usr/bin/env node
/**
 * Prepare `out/bundled-plugins` for both hosts:
 *   - VS Code: `out/bundled-plugins` ships inside the VSIX;
 *   - JetBrains: prepareHarborResources copies it next to the sidecar.
 *
 * Nothing is bundled. Provider plugins (gennadiy-provider, davinci-provider)
 * carry the corporate SSO / gateway hosts, and those now reach the user
 * through the plugin system — see docs/plugins.md. This script only clears
 * the directory so a stale copy can never be packaged or seeded.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const destRoot = path.join(root, "out", "bundled-plugins");

/**
 * What ships in `out/bundled-plugins`. Nothing — provider plugins are
 * installed through the plugin system, never bundled with the extension.
 */
const BUNDLED = [];

function main() {
  fs.rmSync(destRoot, { recursive: true, force: true });
  console.log(
    `sync-bundled-plugins: nothing bundled (provider plugins install via the plugin system) — ${destRoot} cleared`
  );
}

if (require.main === module) {
  main();
}

module.exports = { BUNDLED };
