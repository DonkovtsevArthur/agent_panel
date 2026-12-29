const test = require("node:test");
const assert = require("node:assert/strict");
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
const { endpointHasUsableKey } = require("../out/providerAuth.js");

test("probe endpoint keeps the row's declared auth and its static key", () => {
  // Live keys (plugin `command` scripts) resolve per request through the
  // shared resolver (`getOpenAICompatibleClient` → `requestApiKey`) — the
  // probe and the chat use the same seam, so no token store is read here and
  // the row's `auth` rides along on the endpoint for every consumer.
  const provider = {
    id: "corp",
    baseUrl: "https://gw.example/v1",
    apiKey: "stale-pasted",
    auth: {
      kind: "keycloak-cli",
      keycloak: { url: "https://sso", realm: "r", clientId: "c" },
    },
  };
  const endpoint = resolveProviderEndpoint(provider);
  assert.equal(endpoint.apiKey, "stale-pasted");
  assert.equal(endpoint.baseUrl, "https://gw.example/v1");
  assert.equal(endpoint.providerId, "corp");
  assert.equal(endpoint.auth?.kind, "keycloak-cli");
  // The row counts as configured even with no static key — utility calls and
  // the LM provider must not skip it (the resolver supplies the live token).
  assert.equal(endpointHasUsableKey({ auth: endpoint.auth }), true);
});

test("probe endpoint keeps a static key and normalizes baseUrl / statusUrl", () => {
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
