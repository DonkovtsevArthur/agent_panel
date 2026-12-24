const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

// Configurable `vscode` stub: `out/config.js` imports the module at the top, so
// node tests must intercept it before the first require.
const settings = {};
const vscodeStub = {
  env: { language: "en" },
  workspace: {
    getConfiguration: () => ({
      get: (key) => settings[key],
      inspect: () => undefined,
    }),
    workspaceFolders: undefined,
  },
  window: {},
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "vscode") {
    return vscodeStub;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { resolveProviderEndpoint } = require("../out/config.js");

function tempStore(keycloak) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-provider-probe-"));
  process.env.XDG_DATA_HOME = dir;
  const file = path.join(dir, "gennadiy", "auth.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ keycloak }));
  return file;
}

test("probe endpoint resolves the live Keycloak token, not the raw row key", () => {
  // A Keycloak row keeps no static apiKey — the token lives in the CLI store.
  // The availability probe used to read `provider.apiKey` straight (empty) and
  // died on 401, so it never showed «Подключено» while chat worked. The probe
  // must resolve the same live key `resolveModelEndpoint` gives the chat.
  tempStore({
    access: "live-token",
    refresh: "r",
    expires: Date.now() + 3_600_000,
  });
  const provider = {
    id: "corp",
    baseUrl: "https://gw.example/v1",
    apiKey: "",
    auth: {
      kind: "keycloak-cli",
      keycloak: { url: "https://sso", realm: "r", clientId: "c" },
    },
  };
  const endpoint = resolveProviderEndpoint(provider);
  assert.equal(endpoint.apiKey, "live-token");
  assert.equal(endpoint.baseUrl, "https://gw.example/v1");
  assert.equal(endpoint.providerId, "corp");
});

test("probe endpoint keeps a static key and normalizes baseUrl / statusUrl", () => {
  tempStore(undefined);
  const provider = {
    id: "plain",
    baseUrl: "https://api.other/v1/",
    apiKey: "sk-1",
    statusUrl: "https://api.other/v1/",
  };
  const endpoint = resolveProviderEndpoint(provider);
  assert.equal(endpoint.apiKey, "sk-1");
  // Trailing slash stripped and a statusUrl equal to the base collapses away,
  // so probeUrl === defaultModelsUrl and the probe uses GET /models.
  assert.equal(endpoint.baseUrl, "https://api.other/v1");
  assert.equal(endpoint.statusUrl, undefined);
});
