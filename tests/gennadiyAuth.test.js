const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  gennadiyAuthJsonPath,
  isGennadiyProvider,
  readGennadiyAccessToken,
  resolveGennadiyApiKey,
} = require("../out/gennadiyAuth.js");

test("isGennadiyProvider is driven by the declared auth only", () => {
  // No guessing from id / name / baseUrl: a row that merely mentions the
  // gateway is not Gennadiy. Hand-made rows on a plugin gateway are covered by
  // `inheritPluginAuth` (src/plugins/manifest.ts), which hands them the
  // plugin's `command` auth and therefore its `loginCommand`.
  assert.equal(isGennadiyProvider({ id: "gennadiy" }), false);
  assert.equal(
    isGennadiyProvider({
      baseUrl: "https://llm.example.com/gennadiy/v1",
    }),
    false
  );
  assert.equal(isGennadiyProvider({ name: "Gennadiy Gateway" }), false);
  assert.equal(
    isGennadiyProvider({
      id: "default",
      baseUrl: "https://api.openai.com/v1",
    }),
    false
  );
});

test("a plugin `command` row is not Gennadiy even when named like one", () => {
  // The shipped gennadiy-provider plugin is exactly this shape. It resolves
  // its own token through `loginCommand` / `auth.mjs`, so the CLI-store
  // Keycloak path must never take over its key.
  assert.equal(
    isGennadiyProvider({
      id: "gennadiy",
      name: "Gennadiy",
      baseUrl: "https://llm.example.com/gennadiy/v1",
      auth: {
        kind: "command",
        command: { exec: "auth.mjs", loginCommand: "login.mjs" },
      },
    }),
    false
  );
});

test("readGennadiyAccessToken uses CLI auth store", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gennadiy-auth-"));
  const prev = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = dir;
  try {
    assert.equal(gennadiyAuthJsonPath(), path.join(dir, "gennadiy", "auth.json"));
    assert.equal(readGennadiyAccessToken(), "");
    assert.equal(resolveGennadiyApiKey("pasted-key"), "pasted-key");

    fs.mkdirSync(path.join(dir, "gennadiy"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "gennadiy", "auth.json"),
      JSON.stringify({
        keycloak: {
          type: "oauth",
          access: "live-token",
          expires: Date.now() + 3_600_000,
          email: "user@severstal.com",
        },
      })
    );
    assert.equal(readGennadiyAccessToken(), "live-token");
    // Live CLI token wins over a stale pasted key.
    assert.equal(resolveGennadiyApiKey("pasted-key"), "live-token");

    fs.writeFileSync(
      path.join(dir, "gennadiy", "auth.json"),
      JSON.stringify({
        keycloak: {
          type: "oauth",
          access: "expired-token",
          expires: Date.now() - 1000,
        },
      })
    );
    assert.equal(readGennadiyAccessToken(), "");
    assert.equal(resolveGennadiyApiKey("pasted-key"), "pasted-key");
  } finally {
    if (prev === undefined) {
      delete process.env.XDG_DATA_HOME;
    } else {
      process.env.XDG_DATA_HOME = prev;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only the explicit keycloak-cli auth turns the Gennadiy path on", () => {
  // No id / name / baseUrl hint at all — only the explicit auth block matches.
  assert.equal(
    isGennadiyProvider({
      id: "corp",
      name: "Corp LLM",
      baseUrl: "https://llm.example.com/v1",
      auth: {
        kind: "keycloak-cli",
        keycloak: { url: "https://sso.example.com", realm: "common", clientId: "df" },
      },
    }),
    true
  );
  // Any other auth kind must not turn the flow on.
  assert.equal(
    isGennadiyProvider({
      id: "corp",
      baseUrl: "https://llm.example.com/v1",
      auth: { kind: "api-key" },
    }),
    false
  );
  assert.equal(
    isGennadiyProvider({ id: "corp", baseUrl: "https://llm.example.com/v1" }),
    false
  );
});

test("gennadiyKeycloakConfig follows the configured provider, else stays empty", () => {
  const {
    gennadiyKeycloakConfig,
    setGennadiyKeycloakConfig,
  } = require("../out/gennadiyTokenRefresh.js");
  const { EMPTY_KEYCLOAK_CONFIG } = require("../out/keycloakDeviceAuth.js");
  try {
    setGennadiyKeycloakConfig({
      url: "https://sso.example.com",
      realm: "common",
      clientId: "df",
    });
    assert.equal(gennadiyKeycloakConfig().url, "https://sso.example.com");
    // No declared provider -> no endpoint at all; callers fail soft instead of
    // talking to a host the extension guessed.
    setGennadiyKeycloakConfig(undefined);
    assert.equal(gennadiyKeycloakConfig(), EMPTY_KEYCLOAK_CONFIG);
    setGennadiyKeycloakConfig({ url: "", realm: "common", clientId: "df" });
    assert.equal(gennadiyKeycloakConfig(), EMPTY_KEYCLOAK_CONFIG);
  } finally {
    setGennadiyKeycloakConfig(undefined);
  }
});

test("refresh with no Keycloak endpoint fails soft instead of hitting the network", async () => {
  const { refreshGennadiyAccessToken } = require("../out/gennadiyTokenRefresh.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gennadiy-refresh-"));
  const prevXdg = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = dir;
  try {
    fs.mkdirSync(path.join(dir, "gennadiy"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "gennadiy", "auth.json"),
      JSON.stringify({
        keycloak: {
          type: "oauth",
          access: "expired-token",
          refresh: "offline-token",
          expires: Date.now() - 1000,
        },
      })
    );
    // A refresh is required (expired access + offline token), but the endpoint
    // is unknown — a Marketplace build without the provider plugin lands here.
    const token = await refreshGennadiyAccessToken({
      keycloak: { url: "", realm: "", clientId: "" },
    });
    assert.equal(token, "");
  } finally {
    if (prevXdg === undefined) {
      delete process.env.XDG_DATA_HOME;
    } else {
      process.env.XDG_DATA_HOME = prevXdg;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
