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

test("isGennadiyProvider matches id / name / baseUrl on a corporate build", () => {
  // Marketplace builds carry no corporate hostnames, so only the explicit
  // `auth` declaration (covered below) can turn the Gennadiy path on there.
  const { CORPORATE_BUILD } = require("../out/buildFlags.generated.js");
  assert.equal(isGennadiyProvider({ id: "gennadiy" }), CORPORATE_BUILD);
  assert.equal(
    isGennadiyProvider({
      baseUrl: "https://gennadiy-test.kube.severstal.severstalgroup.com/gennadiy/v1",
    }),
    CORPORATE_BUILD
  );
  assert.equal(isGennadiyProvider({ name: "Gennadiy Gateway" }), CORPORATE_BUILD);
  assert.equal(
    isGennadiyProvider({
      id: "default",
      baseUrl: "https://api.openai.com/v1",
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

test("a provider declaring keycloak-cli auth is Gennadiy on every build", () => {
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

test("gennadiyKeycloakConfig follows the configured provider, else the build default", () => {
  const {
    gennadiyKeycloakConfig,
    setGennadiyKeycloakConfig,
  } = require("../out/gennadiyTokenRefresh.js");
  const { GENNADIY_KEYCLOAK_DEFAULT } = require("../out/keycloakDeviceAuth.js");
  try {
    setGennadiyKeycloakConfig({
      url: "https://sso.example.com",
      realm: "common",
      clientId: "df",
    });
    assert.equal(gennadiyKeycloakConfig().url, "https://sso.example.com");
    // No declared provider -> the endpoint baked into the build (corporate)
    // or empty (Marketplace) is used again.
    setGennadiyKeycloakConfig(undefined);
    assert.equal(gennadiyKeycloakConfig(), GENNADIY_KEYCLOAK_DEFAULT);
    setGennadiyKeycloakConfig({ url: "", realm: "common", clientId: "df" });
    assert.equal(gennadiyKeycloakConfig(), GENNADIY_KEYCLOAK_DEFAULT);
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
