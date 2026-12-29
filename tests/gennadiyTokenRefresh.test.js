const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createGennadiyApiKeyResolver,
  refreshGennadiyAccessToken,
  setGennadiyRefreshHooks,
  startGennadiyKeepAlive,
  withGennadiyToken,
  wrapFetchWithGennadiyAuth,
} = require("../out/gennadiyTokenRefresh.js");

function useTempStore(keycloak) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-gennadiy-"));
  process.env.XDG_DATA_HOME = dir;
  const file = path.join(dir, "gennadiy", "auth.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ keycloak }));
  return {
    read: () => JSON.parse(fs.readFileSync(file, "utf8")).keycloak,
  };
}

function tokenResponse(access, refresh = "refresh-new") {
  return new Response(
    JSON.stringify({
      access_token: access,
      refresh_token: refresh,
      expires_in: 1800,
    }),
    { status: 200 }
  );
}

test.afterEach(() => setGennadiyRefreshHooks({}));

test("refreshGennadiyAccessToken keeps a live token without network", async () => {
  useTempStore({
    access: "live",
    refresh: "r1",
    expires: Date.now() + 20 * 60_000,
  });
  let calls = 0;
  const token = await refreshGennadiyAccessToken({
    fetchFn: async () => {
      calls++;
      return tokenResponse("never");
    },
  });
  assert.equal(token, "live");
  assert.equal(calls, 0);
});

test("refreshGennadiyAccessToken refreshes near expiry once for concurrent callers", async () => {
  const store = useTempStore({
    access: "old",
    refresh: "r1",
    expires: Date.now() + 10_000,
  });
  let calls = 0;
  const refreshed = [];
  setGennadiyRefreshHooks({ onRefreshed: (access) => refreshed.push(access) });
  const fetchFn = async (_url, init) => {
    calls++;
    assert.match(String(init.body), /refresh_token=r1/);
    return tokenResponse("new");
  };
  const options = {
    fetchFn,
    keycloak: { url: "https://sso.test", realm: "common", clientId: "gennadiy-df" },
  };
  const [a, b] = await Promise.all([
    refreshGennadiyAccessToken(options),
    refreshGennadiyAccessToken(options),
  ]);
  assert.equal(a, "new");
  assert.equal(b, "new");
  assert.equal(calls, 1);
  assert.deepEqual(refreshed, ["new"]);
  assert.equal(store.read().access, "new");
  assert.equal(store.read().refresh, "refresh-new");
});

test("refreshGennadiyAccessToken reports invalid_grant as rejected", async () => {
  useTempStore({ access: "old", refresh: "r1", expires: Date.now() - 1000 });
  const rejected = [];
  setGennadiyRefreshHooks({ onRejected: (err) => rejected.push(err) });
  const token = await refreshGennadiyAccessToken({
    keycloak: { url: "https://sso.test", realm: "common", clientId: "gennadiy-df" },
    fetchFn: async () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
  });
  assert.equal(token, "");
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].oauthError, "invalid_grant");
});

test("refreshGennadiyAccessToken times out a hung token endpoint", async () => {
  useTempStore({ access: "old", refresh: "r1", expires: Date.now() - 1000 });
  const rejected = [];
  setGennadiyRefreshHooks({ onRejected: (err) => rejected.push(err) });
  const started = Date.now();
  // AbortSignal.timeout держит unref-таймер: без активного хэндла node:test
  // решает, что event loop опустел раньше, чем сработает таймаут (CI Node 22).
  const keepAlive = setTimeout(() => {}, 2000);
  let token;
  try {
    token = await refreshGennadiyAccessToken({
      timeoutMs: 50,
      keycloak: { url: "https://sso.test", realm: "common", clientId: "gennadiy-df" },
      fetchFn: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(init.signal.reason));
        }),
    });
  } finally {
    clearTimeout(keepAlive);
  }
  assert.equal(token, "");
  assert.ok(Date.now() - started < 2000);
  // A timeout is not a revoked session — no re-login prompt.
  assert.equal(rejected.length, 0);
});

test("withGennadiyToken replaces bearer and x-api-key headers", () => {
  const bearer = withGennadiyToken("https://gw/v1", {
    headers: { Authorization: "Bearer stale", "Content-Type": "application/json" },
  }, "fresh");
  assert.equal(bearer.headers.authorization, "Bearer fresh");
  assert.equal(bearer.headers["content-type"], "application/json");

  const anthropic = withGennadiyToken("https://gw/v1", {
    headers: { "x-api-key": "stale" },
  }, "fresh");
  assert.equal(anthropic.headers["x-api-key"], "fresh");
  assert.equal(anthropic.headers.authorization, undefined);
});

test("wrapFetchWithGennadiyAuth retries once with a fresh token after 401", async () => {
  useTempStore({ access: "t1", refresh: "r1", expires: Date.now() + 20 * 60_000 });
  const seen = [];
  const inner = async (_input, init) => {
    seen.push(init.headers.authorization);
    return new Response("{}", { status: seen.length === 1 ? 401 : 200 });
  };
  const forced = [];
  const refresh = async (options) => {
    forced.push(Boolean(options?.force));
    return options?.force ? "t2" : "t1";
  };
  const res = await wrapFetchWithGennadiyAuth(inner, refresh)(
    "https://gw/v1/chat/completions",
    { method: "POST", body: "{}", headers: { Authorization: "Bearer no-key" } }
  );
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ["Bearer t1", "Bearer t2"]);
  assert.deepEqual(forced, [false, true]);
});

test("wrapFetchWithGennadiyAuth does not replay a stream body", async () => {
  useTempStore({ access: "t1", refresh: "r1", expires: Date.now() + 20 * 60_000 });
  let calls = 0;
  const inner = async () => {
    calls++;
    return new Response("{}", { status: 401 });
  };
  const res = await wrapFetchWithGennadiyAuth(inner, async () => "t1")(
    "https://gw/v1/chat/completions",
    { method: "POST", body: new ReadableStream(), duplex: "half" }
  );
  assert.equal(res.status, 401);
  assert.equal(calls, 1);
});

test("createGennadiyApiKeyResolver leaves other providers untouched", async () => {
  useTempStore({ access: "live", refresh: "r1", expires: Date.now() + 20 * 60_000 });
  const resolve = createGennadiyApiKeyResolver((url) => url.includes("gennadiy"));
  assert.equal(await resolve("https://api.other/v1", "sk-1"), "sk-1");
  assert.equal(await resolve("https://gennadiy.local/v1", "stale"), "live");
});

test("startGennadiyKeepAlive force-refreshes on a timer while enabled", async () => {
  useTempStore({ access: "t1", refresh: "r1", expires: Date.now() + 20 * 60_000 });
  const calls = [];
  let enabled = true;
  const stop = startGennadiyKeepAlive({
    shouldRun: () => enabled,
    firstDelayMs: 5,
    intervalMs: 20,
    refresh: async (options) => {
      calls.push(Boolean(options?.force));
      return "t2";
    },
  });
  await new Promise((r) => setTimeout(r, 60));
  enabled = false;
  const seen = calls.length;
  await new Promise((r) => setTimeout(r, 50));
  stop();
  assert.ok(seen >= 2, `expected first tick + interval ticks, got ${seen}`);
  assert.ok(calls.every(Boolean), "keep-alive refreshes are forced");
  assert.equal(calls.length, seen, "no ticks while disabled");
});

test("startGennadiyKeepAlive skips when there is no refresh token", async () => {
  useTempStore({ access: "t1", expires: Date.now() + 20 * 60_000 });
  let calls = 0;
  const stop = startGennadiyKeepAlive({
    shouldRun: () => true,
    firstDelayMs: 5,
    intervalMs: 20,
    refresh: async () => {
      calls++;
      return "";
    },
  });
  await new Promise((r) => setTimeout(r, 40));
  stop();
  assert.equal(calls, 0);
});

test("piTurnRunner: Gennadiy key is resolved per context with a refresh fallback", () => {
  const root = path.join(__dirname, "..");
  const src = fs.readFileSync(path.join(root, "src/runtime/piTurnRunner.ts"), "utf8");
  // The Pi context resolves the key per request through the shared
  // `providerAuth` seam (keycloak-cli or a plugin `command` script) instead of
  // baking a start-time token into a long-lived session. `fresh || provider` —
  // the refresh fallback: a stale key first re-resolves from a refreshed row.
  assert.match(src, /resolveProviderApiKey\(fresh \|\| provider, force\)/);
  assert.match(src, /keyResolver\(provider\)/);
});

function fakeJwt(claims) {
  const part = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part(claims)}.`;
}

test("refresh retries as the token's own client when Keycloak rejects the declared one", async () => {
  // `gennadiy auth login` (CLI client) filled the store; the plugin declares
  // the device-flow client, so the first refresh_token grant is rejected.
  useTempStore({
    access: fakeJwt({ azp: "gennadiy-sf" }),
    refresh: "r1",
    expires: Date.now() - 1000,
  });
  const bodies = [];
  const token = await refreshGennadiyAccessToken({
    keycloak: {
      url: "https://sso.example.com",
      realm: "common",
      clientId: "gennadiy-df",
    },
    fetchFn: async (_url, init) => {
      const body = String(init.body);
      bodies.push(body);
      if (body.includes("client_id=gennadiy-df")) {
        return new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
        });
      }
      return tokenResponse("fresh");
    },
  });
  assert.equal(token, "fresh");
  assert.equal(bodies.length, 2);
  assert.match(bodies[1], /client_id=gennadiy-sf/);
});

test("no client retry when the rejected token was minted for the same client", async () => {
  useTempStore({
    access: fakeJwt({ azp: "gennadiy-df" }),
    refresh: "r1",
    expires: Date.now() - 1000,
  });
  let calls = 0;
  const rejected = [];
  setGennadiyRefreshHooks({ onRejected: (err) => rejected.push(err) });
  const token = await refreshGennadiyAccessToken({
    keycloak: {
      url: "https://sso.example.com",
      realm: "common",
      clientId: "gennadiy-df",
    },
    fetchFn: async () => {
      calls++;
      return new Response(JSON.stringify({ error: "invalid_grant" }), {
        status: 400,
      });
    },
  });
  assert.equal(token, "");
  assert.equal(calls, 1);
  assert.equal(rejected.length, 1);
});

// FR-AUT-05: a provider's own `auth.keycloak` maps to the endpoint the host
// refreshes and logs in against; secrets come from the declared env var.
test("keycloakConfigFor maps a row's auth.keycloak", () => {
  const { keycloakConfigFor } = require("../out/gennadiyTokenRefresh.js");
  process.env.HARBOR_TEST_SSO_SECRET = "s3cret";
  try {
    assert.deepEqual(
      keycloakConfigFor({
        kind: "keycloak-cli",
        keycloak: {
          url: "https://sso-b",
          realm: "r",
          clientId: "c2",
          clientSecretEnv: "HARBOR_TEST_SSO_SECRET",
        },
      }),
      {
        url: "https://sso-b",
        realm: "r",
        clientId: "c2",
        clientSecret: "s3cret",
      }
    );
    assert.equal(keycloakConfigFor({ kind: "keycloak-cli" }), undefined);
    assert.equal(keycloakConfigFor(undefined), undefined);
  } finally {
    delete process.env.HARBOR_TEST_SSO_SECRET;
  }
});

// FR-AUT-05: two providers with different SSO endpoints must not share one
// in-flight refresh — the loser would get the other SSO's token.
test("concurrent refreshes for different endpoints run separately", async () => {
  useTempStore({ access: "old", refresh: "r1", expires: Date.now() + 1000 });
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(String(url));
    return tokenResponse(`token-for-${new URL(String(url)).host}`);
  };
  const [a, b] = await Promise.all([
    refreshGennadiyAccessToken({
      force: true,
      fetchFn,
      keycloak: { url: "https://sso-a.example", realm: "r", clientId: "ca" },
    }),
    refreshGennadiyAccessToken({
      force: true,
      fetchFn,
      keycloak: { url: "https://sso-b.example", realm: "r", clientId: "cb" },
    }),
  ]);
  assert.equal(calls.length, 2, "each endpoint gets its own refresh run");
  assert.ok(calls.some((u) => u.startsWith("https://sso-a.example")));
  assert.ok(calls.some((u) => u.startsWith("https://sso-b.example")));
  assert.equal(a, "token-for-sso-a.example");
  assert.equal(b, "token-for-sso-b.example");
});
