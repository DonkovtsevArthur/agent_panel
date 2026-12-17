const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Isolate ~/.harbor in a sandbox before loading modules that resolve homedir.
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-bundled-plugins-home-"));
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;

const {
  hashPluginDir,
  resolveBundledPluginsDir,
  seedDefaultHarborPlugins,
} = require("../out/plugins/seed.js");
const {
  globalPluginsRoot,
  invalidatePluginsCache,
  pluginProviders,
} = require("../out/plugins/loader.js");

function writePlugin(dir, manifest, files = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "harbor-plugin.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
  }
}

function makeExtensionWithBundle(pluginName, version, extra = "") {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-ext-"));
  writePlugin(
    path.join(ext, "bundled-plugins", pluginName),
    {
      name: pluginName,
      version,
      displayName: pluginName,
      description: "bundled test plugin",
      contributes: {
        providers: [
          {
            id: `${pluginName}-gw`,
            name: "Bundled GW",
            baseUrl: "https://gw.example/v1",
          },
        ],
      },
    },
    { "auth.mjs": `process.stdout.write("${extra}");\n` }
  );
  return ext;
}

test("seedDefaultHarborPlugins copies bundled plugin and adopts identical manual copy", () => {
  const root = globalPluginsRoot();
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  invalidatePluginsCache();

  const ext = makeExtensionWithBundle("demo-provider", "0.1.0");
  assert.equal(
    resolveBundledPluginsDir(ext),
    path.join(ext, "bundled-plugins")
  );
  const changed = seedDefaultHarborPlugins(ext);
  assert.deepEqual(changed, ["demo-provider"]);

  const dest = path.join(root, "demo-provider");
  assert.ok(fs.existsSync(path.join(dest, "harbor-plugin.json")));
  assert.ok(fs.existsSync(path.join(dest, "auth.mjs")));
  assert.equal(
    hashPluginDir(dest),
    hashPluginDir(path.join(ext, "bundled-plugins", "demo-provider"))
  );
  const rows = pluginProviders(sandboxHome, { force: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "demo-provider-gw");
  assert.equal(rows[0].pluginId, "demo-provider");

  // Second activation: no copy, no changes.
  assert.deepEqual(seedDefaultHarborPlugins(ext), []);
});

test("seedDefaultHarborPlugins updates untouched copy, respects user edits and deletions", () => {
  const root = globalPluginsRoot();
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  invalidatePluginsCache();

  const extV1 = makeExtensionWithBundle("demo-provider", "0.1.0", "v1");
  assert.deepEqual(seedDefaultHarborPlugins(extV1), ["demo-provider"]);

  // Bundle changed; the seeded copy is untouched → replace with v2.
  const extV2 = makeExtensionWithBundle("demo-provider", "0.2.0", "v2");
  assert.deepEqual(seedDefaultHarborPlugins(extV2), ["demo-provider"]);
  assert.match(
    fs.readFileSync(path.join(root, "demo-provider", "auth.mjs"), "utf8"),
    /v2/
  );

  // User edits the plugin → bundle update must not overwrite user work.
  const userFile = path.join(root, "demo-provider", "auth.mjs");
  fs.writeFileSync(userFile, "user-customized", "utf8");
  const extV3 = makeExtensionWithBundle("demo-provider", "0.3.0", "v3");
  assert.deepEqual(seedDefaultHarborPlugins(extV3), []);
  assert.equal(fs.readFileSync(userFile, "utf8"), "user-customized");

  // User removes a seeded plugin → respect the deletion across restarts.
  fs.rmSync(path.join(root, "demo-provider"), { recursive: true, force: true });
  assert.deepEqual(seedDefaultHarborPlugins(extV3), []);
  assert.equal(fs.existsSync(path.join(root, "demo-provider")), false);
});

test("seedDefaultHarborPlugins does not overwrite a different manual install", () => {
  const root = globalPluginsRoot();
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  invalidatePluginsCache();

  const manual = path.join(root, "demo-provider");
  writePlugin(
    manual,
    {
      name: "demo-provider",
      version: "0.0.1",
      contributes: { providers: [] },
    },
    { "auth.mjs": "manual" }
  );

  const ext = makeExtensionWithBundle("demo-provider", "0.1.0", "bundled");
  assert.deepEqual(seedDefaultHarborPlugins(ext), []);
  assert.equal(fs.readFileSync(path.join(manual, "auth.mjs"), "utf8"), "manual");
});

test("BUNDLED ships both provider plugins so refresh arrives with the install", () => {
  // The copy list in scripts/sync-bundled-plugins.js is what actually ships
  // in out/bundled-plugins (corporate build) — gennadiy-provider must be
  // there, or its `command` auth (auth.mjs refresh) never reaches the user's
  // gateway rows and they die with a 401 once the pasted token expires.
  const { BUNDLED } = require("../scripts/sync-bundled-plugins.js");
  assert.ok(BUNDLED.includes("davinci-provider"));
  assert.ok(BUNDLED.includes("gennadiy-provider"));
});

// FR-PLG-03: a stale seed record must catch up when the copy already matches
// the bundle — otherwise the plugin stays "user-managed" forever and stops
// receiving bundle updates.
test("seed adopts a stale record when the copy matches the bundle", () => {
  const root = globalPluginsRoot();
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  invalidatePluginsCache();

  const extV1 = makeExtensionWithBundle("demo-provider", "0.1.0", "v1");
  assert.deepEqual(seedDefaultHarborPlugins(extV1), ["demo-provider"]);

  // Simulate a stale record (older hash than the copy actually carries).
  const manifestPath = path.join(root, ".harbor-bundled-plugins.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.plugins["demo-provider"].hash = "stale-hash";
  fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");

  seedDefaultHarborPlugins(extV1);
  const updated = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(
    updated.plugins["demo-provider"].hash,
    hashPluginDir(path.join(root, "demo-provider")),
    "the record must match the copy"
  );
  // …so the next bundle update applies instead of being treated as user work.
  assert.deepEqual(
    seedDefaultHarborPlugins(
      makeExtensionWithBundle("demo-provider", "0.2.0", "v2")
    ),
    ["demo-provider"]
  );
  assert.match(
    fs.readFileSync(path.join(root, "demo-provider", "auth.mjs"), "utf8"),
    /v2/
  );
});

// FR-PLG-05: `.harbor-*` files live outside the content hash — they are
// user/plugin-local state and must survive a bundle update.
test("a bundle update preserves user .harbor-* files", () => {
  const root = globalPluginsRoot();
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  invalidatePluginsCache();

  const extV1 = makeExtensionWithBundle("demo-provider", "0.1.0", "v1");
  assert.deepEqual(seedDefaultHarborPlugins(extV1), ["demo-provider"]);
  const notes = path.join(root, "demo-provider", ".harbor-notes.md");
  fs.writeFileSync(notes, "user notes", "utf8");

  assert.deepEqual(
    seedDefaultHarborPlugins(
      makeExtensionWithBundle("demo-provider", "0.2.0", "v2")
    ),
    ["demo-provider"]
  );
  assert.equal(
    fs.readFileSync(notes, "utf8"),
    "user notes",
    "user files outside the hash must survive updates"
  );
  assert.match(
    fs.readFileSync(path.join(root, "demo-provider", "auth.mjs"), "utf8"),
    /v2/
  );
});
