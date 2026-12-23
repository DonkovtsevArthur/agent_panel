const test = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

/**
 * End-to-end check of the shipped plugin script (`auth.mjs`): the host only
 * spawns it, so its contract (argv/env/stdout/store) is what the provider
 * refresh actually depends on.
 */
const pluginDir = path.join(__dirname, "..", "harbor-plugins", "gennadiy-provider");
const authScript = path.join(pluginDir, "auth.mjs");
const loginScript = path.join(pluginDir, "login.mjs");
const hasPlugin = fs.existsSync(authScript);

function b64url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function fakeJwt(claims) {
  return `${b64url({ alg: "none" })}.${b64url(claims)}.`;
}

// Scratch HOME: plugin scripts must never write to the developer's ~/.harbor.
const SCRATCH_HOME = fs.mkdtempSync(
  path.join(os.tmpdir(), "gennadiy-plugin-home-")
);

function tempStore(keycloak) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gennadiy-plugin-"));
  const file = path.join(dir, "auth.json");
  fs.writeFileSync(file, JSON.stringify({ keycloak }));
  return {
    file,
    read: () => JSON.parse(fs.readFileSync(file, "utf8")).keycloak,
  };
}

function runAuth(storeFile, env, args = []) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [authScript, ...args],
      {
        cwd: pluginDir,
        env: {
          PATH: process.env.PATH,
          HOME: SCRATCH_HOME,
          HARBOR_AUTH_STORE: storeFile,
          ...env,
        },
        timeout: 15000,
      },
      (error, stdout, stderr) => {
        resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
      }
    );
  });
}

function runLogin(storeFile, env) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [loginScript],
      {
        cwd: pluginDir,
        env: {
          PATH: process.env.PATH,
          HOME: SCRATCH_HOME,
          HARBOR_AUTH_STORE: storeFile,
          HARBOR_AUTH_NO_BROWSER: "1",
          ...env,
        },
        timeout: 15000,
      },
      (error, stdout, stderr) => {
        resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
      }
    );
  });
}

/** Minimal Keycloak token endpoint; `behaviour` decides each response. */
function startSso(behaviour) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const params = new URLSearchParams(body);
      requests.push({ url: req.url, params: Object.fromEntries(params) });
      const answer = behaviour(params);
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(JSON.stringify(answer.json));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test("plugin auth.mjs keeps a live token without touching the network", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    access: "live-token",
    refresh: "r1",
    expires: Date.now() + 30 * 60_000,
  });
  const sso = await startSso(() => ({ status: 200, json: {} }));
  try {
    const run = await runAuth(store.file, { GENNADIY_SSO_URL: sso.url });
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), {
      access: "live-token",
      expiresAt: store.read().expires,
    });
    assert.equal(sso.requests.length, 0);
  } finally {
    await sso.close();
  }
});

test("plugin auth.mjs refreshes and retries as the token's own client", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    access: fakeJwt({ azp: "gennadiy-sf" }),
    refresh: "refresh-1",
    expires: Date.now() - 1000,
  });
  const sso = await startSso((params) =>
    params.get("client_id") === "gennadiy-sf"
      ? {
          status: 200,
          json: {
            access_token: "fresh-token",
            refresh_token: "refresh-2",
            expires_in: 1800,
          },
        }
      : { status: 400, json: { error: "invalid_grant" } }
  );
  try {
    const run = await runAuth(store.file, {
      GENNADIY_SSO_URL: sso.url,
      GENNADIY_SSO_REALM: "common",
    });
    assert.equal(run.code, 0, run.stderr);
    const printed = JSON.parse(run.stdout);
    assert.equal(printed.access, "fresh-token");
    assert.ok(printed.expiresAt > Date.now());
    assert.equal(sso.requests.length, 2);
    assert.equal(sso.requests[0].params.client_id, "gennadiy-df");
    assert.equal(sso.requests[1].params.client_id, "gennadiy-sf");
    const stored = store.read();
    assert.equal(stored.access, "fresh-token");
    assert.equal(stored.refresh, "refresh-2");
  } finally {
    await sso.close();
  }
});

test("plugin auth.mjs stays silent when the session is gone", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    access: fakeJwt({ azp: "gennadiy-df" }),
    refresh: "revoked",
    expires: Date.now() - 1000,
  });
  const sso = await startSso(() => ({
    status: 400,
    json: { error: "invalid_grant" },
  }));
  try {
    const run = await runAuth(store.file, { GENNADIY_SSO_URL: sso.url });
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout.trim(), "");
    assert.equal(store.read().access, fakeJwt({ azp: "gennadiy-df" }));
  } finally {
    await sso.close();
  }
});

test("plugin auth.mjs fails loudly when the SSO is unreachable", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    access: "expired",
    refresh: "r1",
    expires: Date.now() - 1000,
  });
  const run = await runAuth(store.file, {
    GENNADIY_SSO_URL: "http://127.0.0.1:9",
  });
  assert.equal(run.code, 1);
  assert.match(run.stderr, /gennadiy-plugin/);
});

/** Minimal Keycloak device-flow endpoints: /auth/device then /token. */
function startLoginSso() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const params = new URLSearchParams(body);
      requests.push({ url: req.url, params: Object.fromEntries(params) });
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url.includes("/auth/device")) {
        res.end(
          JSON.stringify({
            device_code: "device-1",
            verification_uri_complete: "https://sso.example/device?code=ABCD",
            interval: 2,
            expires_in: 600,
          })
        );
        return;
      }
      res.end(
        JSON.stringify({
          access_token: fakeJwt({ sub: "u1", email: "user@example.com" }),
          refresh_token: "refresh-1",
          expires_in: 1800,
        })
      );
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test("plugin login.mjs runs the device flow with PKCE and writes the session", { skip: !hasPlugin }, async () => {
  const store = tempStore({});
  const sso = await startLoginSso();
  try {
    const run = await runLogin(store.file, {
      GENNADIY_SSO_URL: sso.url,
      GENNADIY_SSO_REALM: "common",
    });
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stderr, /sign in at/);
    const deviceReq = sso.requests.find((r) => r.url.includes("/auth/device"));
    const tokenReq = sso.requests.find((r) => r.url.includes("/token"));
    // The SSO rejects the device request without PKCE
    // ("Missing parameter: code_challenge_method") — keep both halves wired.
    assert.equal(deviceReq.params.code_challenge_method, "S256");
    assert.ok(deviceReq.params.code_challenge);
    assert.ok(tokenReq.params.code_verifier);
    assert.equal(
      createHash("sha256")
        .update(tokenReq.params.code_verifier)
        .digest("base64url"),
      deviceReq.params.code_challenge
    );
    const stored = store.read();
    assert.equal(stored.access, fakeJwt({ sub: "u1", email: "user@example.com" }));
    assert.equal(stored.refresh, "refresh-1");
    assert.equal(stored.email, "user@example.com");
  } finally {
    await sso.close();
  }
});
