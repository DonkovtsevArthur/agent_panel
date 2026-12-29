const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createProviderApiKeyResolver,
  endpointHasUsableKey,
  matchesGatewayHint,
  parseProviderAuthDeclaration,
  providerAuthRecovery,
  providerAuthRecoveryForId,
  providerHasInteractiveAuth,
  providerHasPluginAuth,
  providerNeedsAuthLogin,
  resolveProviderApiKey,
} = require("../out/providerAuth.js");

/** A CLI token store fixture — the host must never read it (the plugin does). */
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

test("providerHasInteractiveAuth is driven by auth.command.loginCommand", () => {
  // The host runs sign-in scripts (plugin `loginCommand`) — a legacy
  // `keycloak-cli` declaration alone has no sign-in left in the host; the
  // provider plugin supplies it via `inheritPluginAuth` stitching.
  assert.equal(
    providerHasInteractiveAuth({
      auth: {
        kind: "keycloak-cli",
        keycloak: { url: "https://sso", realm: "r", clientId: "c" },
      },
    }),
    false
  );
  assert.equal(
    providerHasInteractiveAuth({
      auth: { kind: "command", command: { exec: "auth.mjs", loginCommand: "login.mjs" } },
    }),
    true
  );
  // A legacy row stitched to plugin scripts by `inheritPluginAuth` runs the
  // same `loginCommand` — the «Войти» button keeps working.
  assert.equal(
    providerHasInteractiveAuth({
      auth: {
        kind: "keycloak-cli",
        keycloak: { url: "https://sso", realm: "r", clientId: "c" },
        command: { exec: "auth.mjs", loginCommand: "login.mjs" },
      },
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

test("the host never reads a token store for keycloak-cli rows", async () => {
  // Old behavior read/refreshed the CLI store in the host. Now the store is
  // the plugin's business (docs/plugins.md → «Мост старой дистрибуции»): a
  // legacy row without plugin scripts keeps its configured static key — and
  // the 401 recovery points at the provider plugin.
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
  assert.equal(await resolveProviderApiKey(provider), "stale-pasted");
  // The store is untouched — nothing in the host writes it either.
  assert.equal(store.read().access, "store-token");
});

test("a legacy keycloak-cli row stitched to plugin scripts runs them (FR-AUT-04)", async () => {
  // `inheritPluginAuth` hands such rows the plugin's `command` block (same
  // store the old host path read — no re-login). The live script token wins
  // over a pasted static key; `force` (after a 401) asks for a rotation.
  const auth = commandAuth(`
const forced = process.argv.includes("--force");
process.stdout.write(JSON.stringify({
  access: forced ? "rotated" : "store-token",
  expiresAt: Date.now() + 3600000,
}));
`);
  const provider = {
    id: "gennadiy",
    baseUrl: "https://gw/v1",
    apiKey: "stale-pasted",
    auth: { ...auth, kind: "keycloak-cli", keycloak: { url: "https://sso", realm: "r", clientId: "c" } },
  };
  assert.equal(await resolveProviderApiKey(provider), "store-token");
  assert.equal(await resolveProviderApiKey(provider, true), "rotated");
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

test("endpointHasUsableKey accepts declared auth without a static key", () => {
  // Rows with plugin auth often keep no static key — the live token comes
  // from the shared resolver per request. Utility LLM calls (titles, commit
  // messages) must not treat such rows as unconfigured.
  assert.equal(endpointHasUsableKey({ apiKey: "sk-1" }), true);
  assert.equal(endpointHasUsableKey({ apiKey: "" }), false);
  assert.equal(
    endpointHasUsableKey({
      auth: { kind: "command", command: { exec: "auth.mjs" } },
    }),
    true
  );
  assert.equal(
    endpointHasUsableKey({
      auth: { kind: "keycloak-cli", keycloak: { url: "https://sso" } },
    }),
    true
  );
});

test("parseProviderAuthDeclaration keeps the legacy settings shape", () => {
  // Old corporate installs store `auth.kind: "keycloak-cli"` + `auth.keycloak`
  // in user settings — the declaration must survive the read.
  assert.deepEqual(
    parseProviderAuthDeclaration({
      kind: "keycloak-cli",
      keycloak: {
        url: "https://sso.example.com/",
        realm: "common",
        clientId: "df",
        clientSecretEnv: "MY_SECRET",
      },
    }),
    {
      kind: "keycloak-cli",
      keycloak: {
        url: "https://sso.example.com/",
        realm: "common",
        clientId: "df",
        clientSecretEnv: "MY_SECRET",
      },
    }
  );
  assert.deepEqual(
    parseProviderAuthDeclaration({
      kind: "command",
      command: {
        exec: "auth.mjs",
        loginCommand: "login.mjs",
        loginLabel: { ru: "Войти", en: "Sign in", de: "x" },
        timeoutMs: 12.5,
        env: ["A", "", "B"],
      },
    }),
    {
      kind: "command",
      command: {
        exec: "auth.mjs",
        loginCommand: "login.mjs",
        loginLabel: { ru: "Войти", en: "Sign in" },
        timeoutMs: 12,
        env: ["A", "B"],
      },
    }
  );
  assert.equal(parseProviderAuthDeclaration(undefined), undefined);
  assert.equal(parseProviderAuthDeclaration("junk"), undefined);
  assert.equal(parseProviderAuthDeclaration({}), undefined);
});

test("matchesGatewayHint is a UX word probe, never an auth router", () => {
  assert.equal(
    matchesGatewayHint({ id: "гена", baseUrl: "https://llm.corp.local/gennadiy/v1" }),
    true
  );
  assert.equal(matchesGatewayHint({ name: "Gennadiy Gateway" }), true);
  assert.equal(matchesGatewayHint({ baseUrl: "https://llm.corp.local/gennadiy/v1" }), true);
  assert.equal(matchesGatewayHint({ id: "plain", baseUrl: "https://api.other/v1" }), false);
  // Rows with declared auth are routed by the declaration (and
  // `inheritPluginAuth`), never by a word in their id/name/baseUrl.
  assert.equal(
    matchesGatewayHint({
      id: "plain",
      auth: { kind: "command", command: { exec: "a.mjs" } },
    }),
    false
  );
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
// not a prompt for a script that does not exist. A legacy `keycloak-cli` row
// points at the provider plugin — the host ships no corporate sign-in itself.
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
    "install-plugin"
  );
  // Stitched legacy row: the plugin's login script is the sign-in.
  assert.equal(
    providerAuthRecovery({
      auth: {
        kind: "keycloak-cli",
        keycloak: { url: "https://sso", realm: "r", clientId: "c" },
        command: { exec: "auth.mjs", loginCommand: "login.mjs" },
      },
    }),
    "command-login"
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

test("piTurnRunner: the provider key is resolved per context with a force fallback", () => {
  const root = path.join(__dirname, "..");
  const src = fs.readFileSync(path.join(root, "src/runtime/piTurnRunner.ts"), "utf8");
  // The Pi context resolves the key per request through the shared
  // `providerAuth` seam (plugin `command` script) instead of baking a
  // start-time token into a long-lived session. The provider is re-read from
  // the live config per request (`fresh || provider`) so a key rotation
  // reaches the long-lived proxy after a soft context rotation.
  assert.match(src, /resolveProviderApiKey\(fresh \|\| provider, force\)/);
  assert.match(src, /keyResolver\(provider\)/);
});
