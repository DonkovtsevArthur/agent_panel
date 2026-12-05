const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` / `config` pull in `vscode` — alias the headless stub exactly
// like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { piDefaultToolsWithCodemode, piContextFingerprint } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));
const { getConfig } = require(path.join(OUT, "config.js"));

function install(agentPanel) {
  stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings: { agentPanel } });
}

test("codemode is off by default — the tool is never declared", () => {
  install({});
  assert.equal(getConfig().codemode.enabled, false);
  assert.deepEqual(piDefaultToolsWithCodemode(undefined, getConfig().codemode.enabled), []);
});

test("setting on → the codemode tool is declared", () => {
  install({ codemode: { enabled: true } });
  assert.equal(getConfig().codemode.enabled, true);
  assert.deepEqual(piDefaultToolsWithCodemode(undefined, getConfig().codemode.enabled), ["+codemode"]);
});

test("the setting is opt-in — any other value stays off", () => {
  install({ codemode: { enabled: false } });
  assert.equal(getConfig().codemode.enabled, false);
  install({ codemode: {} });
  assert.equal(getConfig().codemode.enabled, false);
  install({ codemode: { enabled: "true" } });
  assert.equal(getConfig().codemode.enabled, false);
});

test("the managed marker is added and removed without touching user entries", () => {
  assert.deepEqual(piDefaultToolsWithCodemode(["-bash", "+foo"], true), ["-bash", "+foo", "+codemode"]);
  // Turning it off removes only the marker Harbor added.
  assert.deepEqual(piDefaultToolsWithCodemode(["-bash", "+foo", "+codemode"], false), ["-bash", "+foo"]);
  // A bare `codemode` entry (an explicit full list) stays exactly as written.
  assert.deepEqual(piDefaultToolsWithCodemode(["codemode"], true), ["codemode"]);
  // Repeated enable is idempotent — no duplicate markers.
  assert.deepEqual(piDefaultToolsWithCodemode(["+codemode"], true), ["+codemode"]);
  // Non-string junk never reaches settings.json.
  assert.deepEqual(piDefaultToolsWithCodemode([1, null, "+foo"], true), ["+foo", "+codemode"]);
});

test("off is idempotent and never resurrects the marker", () => {
  assert.deepEqual(piDefaultToolsWithCodemode(undefined, false), []);
  assert.deepEqual(piDefaultToolsWithCodemode([], false), []);
  assert.deepEqual(piDefaultToolsWithCodemode(["+codemode", "+codemode"], false), []);
});

test("toggling codemode invalidates the Pi runtime fingerprint", () => {
  const cfg = {
    providers: [{ id: "p1", baseUrl: "https://gw/v1", protocol: "openai" }],
    models: [{ id: "m1", providerId: "p1", contextWindow: 200000 }],
    defaultContextWindow: 128000,
    promptCache: { enabled: true },
    codemode: { enabled: false },
  };
  const off = piContextFingerprint(cfg);
  const on = piContextFingerprint({ ...cfg, codemode: { enabled: true } });
  assert.notEqual(off, on);
  // Same flag → same fingerprint: no rebuild churn between turns.
  assert.equal(off, piContextFingerprint({ ...cfg, codemode: { enabled: false } }));
  // An absent block equals "off" — pre-F7 configs keep their runtime.
  const { codemode: _omitted, ...withoutCodemode } = cfg;
  assert.equal(piContextFingerprint(withoutCodemode), off);
});
