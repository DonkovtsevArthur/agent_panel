const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createProviderApiKeyResolver,
  providerAuthRecovery,
  providerAuthRecoveryForId,
  providerHasInteractiveAuth,
  providerHasPluginAuth,
  providerNeedsAuthLogin,
  resolveProviderApiKey,
} = require("../out/providerAuth.js");

function tempStore(keycloak) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-provider-auth-"));
  process.env.XDG_DATA_HOME = dir;
  const file = path.join(dir, "gennadiy", "auth.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ keycloak }));
  return { file, read: () => JSON.parse(fs.readFileSync(file, "utf8")).keycloak };
}

function commandAuth(script, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-provider-cmd-"));
  const file = path.join(dir, "auth.js");
  fs.writeFileSync(file, script, "utf8");
  return {
    kind: "command",
    command: { exec: file, timeoutMs: 5000, ...extra },
  };
}

test("static providers keep their configured key", async () => {
  const provider = { id: "plain", baseUrl: "https://api.other/v1", apiKey: "sk-1" };
  assert.equal(providerHasPluginAuth(provider), false);
  assert.equal(providerNeedsAuthLogin(provider), false);
  assert.equal(providerHasInteractiveAuth(provider), false);
  assert.equal(await resolveProviderApiKey(provider), "sk-1");
});

test("providerHasInteractiveAuth requires keycloak-cli or a command login script", () => {
  assert.equal(
    providerHasInteractiveAuth({
      auth: {
        kind: "keycloak-cli",
        keycloak: { url: "https://sso", realm: "r", clientId: "c" },
      },
    }),
    true
  );
  assert.equal(
    providerHasInteractiveAuth({
      auth: { kind: "command", command: { exec: "auth.mjs", loginCommand: "login.mjs" } },
    }),
    true
  );
  assert.equal(
    providerHasInteractiveAuth({
      auth: { kind: "command", command: { exec: "auth.mjs" } },
    }),
    false
  );
});

test("keycloak-cli providers resolve the live CLI-store token", async () => {
  const store = tempStore({
    access: "store-token",
    refresh: "r1",
    expires: Date.now() + 30 * 60_000,
  });
  const provider = {
    id: "gennadiy",
    baseUrl: "https://gw/v1",
    apiKey: "stale-pasted",
    auth: {
      kind: "keycloak-cli",
      keycloak: { url: "https://sso", realm: "common", clientId: "df" },
    },
  };
  assert.equal(providerHasPluginAuth(provider), true);
  assert.equal(await resolveProviderApiKey(provider), "store-token");
  assert.equal(store.read().access, "store-token");
});

test("command providers use the plugin script (and honour force)", async () => {
  const auth = commandAuth(`
const forced = process.argv.includes("--force");
process.stdout.write(JSON.stringify({
  access: forced ? "rotated" : "script-token",
  expiresAt: Date.now() + 3600000,
}));
`);
  const provider = { id: "gw-plugin", baseUrl: "https://gw/v1", auth };
  assert.equal(providerHasPluginAuth(provider), true);
  assert.equal(await resolveProviderApiKey(provider), "script-token");
  assert.equal(await resolveProviderApiKey(provider, true), "rotated");
});

test("a failing command provider falls back to its static key", async () => {
  const auth = commandAuth("process.exit(2);\n");
  const provider = {
    id: "gw-broken",
    baseUrl: "https://gw/v1",
    apiKey: "fallback",
    auth,
  };
  assert.equal(await resolveProviderApiKey(provider), "fallback");
});

test("createProviderApiKeyResolver only touches providers with declared auth", async () => {
  const auth = commandAuth(`
process.stdout.write(JSON.stringify({ access: "from-script", expiresAt: 0 }));
`);
  const providers = {
    "https://gw/v1": { id: "gw-plugin", baseUrl: "https://gw/v1", auth },
    "https://api.other/v1": { id: "plain", baseUrl: "https://api.other/v1" },
  };
  const resolve = createProviderApiKeyResolver(
    (baseUrl) => providers[baseUrl.replace(/\/$/, "")]
  );
  assert.equal(await resolve("https://api.other/v1", "sk-1"), "sk-1");
  assert.equal(await resolve("https://gw/v1", "stale"), "from-script");
  assert.equal(await resolve("https://unknown/v1", "sk-2"), "sk-2");
});

// FR-AUT-01 / T-2.3: a 401 on a legacy corporate row (no `auth` block) must
// offer the plugin + sign-in recovery, never a bare dead 401.
test("providerAuthRecovery offers the plugin for legacy corporate rows", () => {
  assert.equal(
    providerAuthRecovery({
      id: "гена",
      baseUrl: "https://llm.corp.local/gennadiy/v1",
    }),
    "install-plugin"
  );
  assert.equal(
    providerAuthRecovery({ id: "мой gennadiy", baseUrl: "https://llm2/v1" }),
    "install-plugin"
  );
  assert.equal(
    providerAuthRecovery({ id: "plain", baseUrl: "https://api.other/v1", apiKey: "sk-1" }),
    ""
  );
});

// FR-AUT-06: `command` without `loginCommand` gets the honest API-key hint,
// not a prompt for a script that does not exist.
test("providerAuthRecovery maps auth kinds to their recovery", () => {
  assert.equal(
    providerAuthRecovery({
      auth: { kind: "command", command: { exec: "auth.mjs" } },
    }),
    ""
  );
  assert.equal(
    providerAuthRecovery({
      auth: { kind: "command", command: { exec: "auth.mjs", loginCommand: "login.mjs" } },
    }),
    "command-login"
  );
  assert.equal(
    providerAuthRecovery({ auth: { kind: "keycloak-cli" } }),
    "keycloak-login"
  );
});

// Question #7 fixed: the 401 prompt is chosen by id only — an unknown id must
// never fall back to "any provider with plugin auth" (a stranger's login).
test("providerAuthRecoveryForId resolves by id only", () => {
  const providers = [
    {
      id: "other",
      auth: { kind: "command", command: { exec: "a.mjs", loginCommand: "l.mjs" } },
    },
    { id: "гена", baseUrl: "https://llm.corp.local/gennadiy/v1" },
  ];
  assert.equal(providerAuthRecoveryForId(providers, "unknown"), "");
  assert.equal(providerAuthRecoveryForId(providers, ""), "");
  assert.equal(providerAuthRecoveryForId(providers, "гена"), "install-plugin");
  assert.equal(providerAuthRecoveryForId(providers, "other"), "command-login");
});

// FR-AUT-04: with an empty/expired CLI store the cached static key must not
// shadow the refresh — the row would die with a 401 on the stale key.
test("an empty CLI store refreshes instead of serving the pasted key", async () => {
  tempStore(undefined);
  const provider = {
    id: "gennadiy",
    baseUrl: "https://llm.corp.local/gennadiy/v1",
    apiKey: "pasted-key",
    auth: { kind: "keycloak-cli", keycloak: { url: "https://sso", realm: "r", clientId: "c" } },
  };
  const refreshModule = require("../out/gennadiyTokenRefresh.js");
  const original = refreshModule.refreshGennadiyAccessToken;
  let refreshCalls = 0;
  refreshModule.refreshGennadiyAccessToken = async () => {
    refreshCalls += 1;
    return "fresh-token";
  };
  try {
    assert.equal(await resolveProviderApiKey(provider), "fresh-token");
    assert.equal(refreshCalls, 1, "the refresh must actually run");
  } finally {
    refreshModule.refreshGennadiyAccessToken = original;
  }
});

// FR-AUT-05: the refresh runs against the SSO endpoint the ROW declares —
// not whichever provider happened to be first in the config.
test("a keycloak-cli row refreshes against its own SSO endpoint", async () => {
  tempStore({ access: "", refresh: "r1" });
  const provider = {
    id: "second",
    baseUrl: "https://other.example/v1",
    auth: {
      kind: "keycloak-cli",
      keycloak: { url: "https://sso-b", realm: "r", clientId: "c2" },
    },
  };
  const refreshModule = require("../out/gennadiyTokenRefresh.js");
  const original = refreshModule.refreshGennadiyAccessToken;
  let seen;
  refreshModule.refreshGennadiyAccessToken = async (options) => {
    seen = options;
    return "fresh-b";
  };
  try {
    assert.equal(await resolveProviderApiKey(provider), "fresh-b");
    assert.equal(
      seen && seen.keycloak && seen.keycloak.url,
      "https://sso-b",
      "the row's own auth.keycloak must reach the refresh"
    );
  } finally {
    refreshModule.refreshGennadiyAccessToken = original;
  }
});
