const test = require("node:test");
const assert = require("node:assert/strict");
const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

/**
 * End-to-end checks of the shipped Davinci plugin scripts
 * (`auth.mjs`, `login.mjs`, `status.mjs`): the host only spawns them, so the
 * contract (argv/env/stdout/store) is what the provider auth depends on.
 */
const pluginDir = path.join(__dirname, "..", "harbor-plugins", "davinci-provider");
const manifestFile = path.join(pluginDir, "harbor-plugin.json");
const hasPlugin =
  fs.existsSync(path.join(pluginDir, "auth.mjs")) &&
  fs.existsSync(path.join(pluginDir, "login.mjs"));
const {
  describePluginAuthFailure,
} = require("../out/plugins/authRuntime.js");
// Scratch HOME: plugin scripts must never write to the developer's ~/.harbor.
const SCRATCH_HOME = fs.mkdtempSync(
  path.join(os.tmpdir(), "davinci-plugin-home-")
);

function b64url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function fakeJwt(claims) {
  return `${b64url({ alg: "none" })}.${b64url(claims)}.`;
}

function tempStore(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "davinci-plugin-"));
  const file = path.join(dir, "auth.json");
  if (entries) {
    fs.writeFileSync(file, JSON.stringify(entries, null, 2));
  }
  return {
    dir,
    file,
    read: () => JSON.parse(fs.readFileSync(file, "utf8")),
    write: (value) =>
      fs.writeFileSync(file, JSON.stringify(value, null, 2)),
  };
}

function runScript(name, args, env, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [path.join(pluginDir, name), ...args],
      {
        cwd: pluginDir,
        env: {
          PATH: process.env.PATH,
          HOME: SCRATCH_HOME,
          ...env,
        },
        timeout,
      },
      (error, stdout, stderr) => {
        resolve({
          code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
          stdout,
          stderr,
        });
      }
    );
  });
}

function startFakeSso(behaviour) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const params = new URLSearchParams(body);
      const record = {
        method: req.method,
        url: req.url,
        params: Object.fromEntries(params),
      };
      requests.push(record);
      Promise.resolve(behaviour(record))
        .then((answer) => {
          res.writeHead(answer.status || 200, {
            "content-type": "application/json",
          });
          res.end(JSON.stringify(answer.json || {}));
        })
        .catch((error) => {
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: String(error) }));
        });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        tokenRequests: () => requests.filter((r) => r.url.endsWith("/token")),
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode, body })
        );
      })
      .on("error", reject);
  });
}

function waitFor(predicate, timeoutMs = 8000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      let value;
      try {
        value = predicate();
      } catch {
        value = undefined;
      }
      if (value) {
        resolve(value);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error("waitFor timed out"));
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

function startLogin(env) {
  const child = spawn(
    process.execPath,
    [path.join(pluginDir, "login.mjs")],
    {
      cwd: pluginDir,
      env: {
        PATH: process.env.PATH,
        HOME: SCRATCH_HOME,
        DAVINCI_NO_BROWSER: "1",
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += String(chunk)));
  child.stderr.on("data", (chunk) => (stderr += String(chunk)));
  const exited = new Promise((resolve) => {
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
  return {
    child,
    exited,
    getStdout: () => stdout,
    getStderr: () => stderr,
    authUrl: () =>
      waitFor(() => {
        const match = /https?:\/\/[^\s]+protocol\/openid-connect\/auth[^\s]*/.exec(
          stderr
        );
        return match ? match[0] : "";
      }),
  };
}

test("describePluginAuthFailure surfaces script stderr instead of generic exit code", () => {
  const detail = describePluginAuthFailure({
    error: "auth script exited with code 1",
    output:
      "[davinci-plugin] open this URL in a browser if it did not open automatically:\n" +
      "https://sso.example/auth?client_id=DaVinci&state=1\n" +
      "[davinci-plugin] listen EACCES: permission denied 127.0.0.1:3000\n",
  });
  assert.match(detail, /auth script exited with code 1/);
  assert.match(detail, /listen EACCES/);
  assert.doesNotMatch(detail, /https:\/\/sso\.example/);
});

test("davinci plugin manifest declares provider, auth scripts and models", { skip: !hasPlugin }, () => {
  const { parsePluginManifest } = require("../out/plugins/manifest.js");
  const raw = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const parsed = parsePluginManifest(raw);
  assert.deepEqual(parsed.errors, []);
  const provider = parsed.manifest.contributes.providers[0];
  assert.equal(provider.id, "davinci");
  assert.equal(
    provider.baseUrl,
    "https://litellm.kube.severstal.severstalgroup.com/v1"
  );
  assert.equal(provider.auth.kind, "command");
  assert.equal(provider.auth.command.exec, "auth.mjs");
  assert.equal(provider.auth.command.loginCommand, "login.mjs");
  assert.equal(provider.auth.command.statusCommand, "status.mjs");
  assert.equal(provider.auth.command.loginLabel.ru, "Войти через SSO");
  assert.equal(provider.auth.command.loginLabel.en, "Sign in with SSO");
  const modelIds = parsed.manifest.contributes.models.map((m) => m.apiModelId);
  assert.deepEqual(modelIds, ["deepseek-v4.1-flash", "qwen3.8-27b"]);
});

test("davinci auth.mjs returns a live token without touching the network", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    version: 1,
    clientId: "DaVinci",
    access: "live-token",
    refresh: "r1",
    expires: Date.now() + 30 * 60_000,
    account: { email: "user@severstal.com" },
  });
  const sso = await startFakeSso(() => ({ status: 200, json: {} }));
  try {
    const run = await runScript("auth.mjs", [], {
      DAVINCI_AUTH_STORE: store.file,
      DAVINCI_SSO_URL: sso.url,
    });
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), {
      access: "live-token",
      expiresAt: store.read().expires,
    });
    assert.equal(sso.tokenRequests().length, 0);
  } finally {
    await sso.close();
  }
});

test("davinci auth.mjs refreshes an expired token and persists rotation", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    version: 1,
    clientId: "DaVinci",
    access: fakeJwt({ exp: Math.floor(Date.now() / 1000) - 60 }),
    refresh: "refresh-1",
    expires: Date.now() - 60_000,
    account: { email: "old@severstal.com" },
  });
  const fresh = fakeJwt({
    exp: Math.floor(Date.now() / 1000) + 1800,
    email: "new@severstal.com",
  });
  const sso = await startFakeSso(() => ({
    status: 200,
    json: {
      access_token: fresh,
      refresh_token: "refresh-2",
      expires_in: 1800,
    },
  }));
  try {
    const run = await runScript("auth.mjs", [], {
      DAVINCI_AUTH_STORE: store.file,
      DAVINCI_SSO_URL: sso.url,
    });
    assert.equal(run.code, 0, run.stderr);
    const printed = JSON.parse(run.stdout);
    assert.equal(printed.access, fresh);
    assert.ok(printed.expiresAt > Date.now());
    const reqs = sso.tokenRequests();
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].params.grant_type, "refresh_token");
    assert.equal(reqs[0].params.client_id, "DaVinci");
    assert.equal(reqs[0].params.refresh_token, "refresh-1");
    const stored = store.read();
    assert.equal(stored.access, fresh);
    assert.equal(stored.refresh, "refresh-2");
    assert.equal(stored.account.email, "new@severstal.com");
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(store.file).mode & 0o777, 0o600);
    }
  } finally {
    await sso.close();
  }
});

test("davinci auth.mjs --force rotates a still-live token", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    version: 1,
    access: "live-token",
    refresh: "refresh-1",
    expires: Date.now() + 30 * 60_000,
  });
  const sso = await startFakeSso(() => ({
    status: 200,
    json: {
      access_token: "rotated-token",
      refresh_token: "refresh-2",
      expires_in: 1800,
    },
  }));
  try {
    const run = await runScript("auth.mjs", ["--force"], {
      DAVINCI_AUTH_STORE: store.file,
      DAVINCI_SSO_URL: sso.url,
    });
    assert.equal(run.code, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).access, "rotated-token");
    assert.equal(sso.tokenRequests().length, 1);
    assert.equal(store.read().refresh, "refresh-2");
  } finally {
    await sso.close();
  }
});

test("davinci auth.mjs serializes concurrent refreshes with one network grant", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    version: 1,
    access: fakeJwt({ exp: Math.floor(Date.now() / 1000) - 60 }),
    refresh: "refresh-1",
    expires: Date.now() - 60_000,
  });
  const sso = await startFakeSso(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return {
      status: 200,
      json: {
        access_token: "shared-token",
        refresh_token: "refresh-2",
        expires_in: 1800,
      },
    };
  });
  try {
    const env = {
      DAVINCI_AUTH_STORE: store.file,
      DAVINCI_SSO_URL: sso.url,
    };
    const runs = await Promise.all([
      runScript("auth.mjs", [], env),
      runScript("auth.mjs", [], env),
      runScript("auth.mjs", [], env),
    ]);
    for (const run of runs) {
      assert.equal(run.code, 0, run.stderr);
      assert.equal(JSON.parse(run.stdout).access, "shared-token");
    }
    assert.equal(
      sso.tokenRequests().length,
      1,
      "concurrent processes must spend the rotating refresh token once"
    );
    assert.equal(store.read().refresh, "refresh-2");
  } finally {
    await sso.close();
  }
});

test("davinci auth.mjs clears tokens on invalid_grant and fails loud on 5xx", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    version: 1,
    access: fakeJwt({ exp: Math.floor(Date.now() / 1000) - 60 }),
    refresh: "revoked",
    expires: Date.now() - 60_000,
    account: { email: "user@severstal.com" },
  });
  const rejected = await startFakeSso(() => ({
    status: 400,
    json: { error: "invalid_grant" },
  }));
  try {
    const run = await runScript("auth.mjs", [], {
      DAVINCI_AUTH_STORE: store.file,
      DAVINCI_SSO_URL: rejected.url,
    });
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout.trim(), "");
    const cleared = store.read();
    assert.equal(cleared.access, undefined);
    assert.equal(cleared.refresh, undefined);
    assert.equal(cleared.reauthRequired, true);
  } finally {
    await rejected.close();
  }

  const store2 = tempStore({
    version: 1,
    access: fakeJwt({ exp: Math.floor(Date.now() / 1000) - 60 }),
    refresh: "r1",
    expires: Date.now() - 60_000,
  });
  const failing = await startFakeSso(() => ({
    status: 503,
    json: { error: "temporarily_unavailable" },
  }));
  try {
    const run = await runScript("auth.mjs", [], {
      DAVINCI_AUTH_STORE: store2.file,
      DAVINCI_SSO_URL: failing.url,
    });
    assert.notEqual(run.code, 0);
    assert.equal(store2.read().refresh, "r1", "a failed refresh keeps the session");
  } finally {
    await failing.close();
  }
});

test("davinci login.mjs runs authorization code + PKCE and writes the session", { skip: !hasPlugin }, async () => {
  const store = tempStore(null);
  const port = await freePort();
  const fresh = fakeJwt({
    exp: Math.floor(Date.now() / 1000) + 1800,
    email: "user@severstal.com",
    sub: "user-1",
  });
  const sso = await startFakeSso(() => ({
    status: 200,
    json: {
      access_token: fresh,
      refresh_token: "offline-1",
      expires_in: 1800,
    },
  }));
  const login = startLogin({
    DAVINCI_AUTH_STORE: store.file,
    DAVINCI_SSO_URL: sso.url,
    DAVINCI_REDIRECT_PORTS: String(port),
  });
  try {
    const authUrl = await login.authUrl();
    const parsed = new URL(authUrl);
    assert.equal(parsed.pathname, "/realms/general/protocol/openid-connect/auth");
    assert.equal(parsed.searchParams.get("client_id"), "DaVinci");
    assert.equal(parsed.searchParams.get("response_type"), "code");
    assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
    assert.ok(parsed.searchParams.get("code_challenge"));
    assert.equal(
      parsed.searchParams.get("scope"),
      "openid profile email offline_access"
    );
    const redirectUri = parsed.searchParams.get("redirect_uri");
    assert.equal(
      redirectUri,
      `http://localhost:${port}/davinci/auth/callback`
    );
    const state = parsed.searchParams.get("state");
    assert.ok(state);

    // A second login attempt with the same store must not spawn a parallel
    // loopback listener and eat another whitelisted port.
    const second = startLogin({
      DAVINCI_AUTH_STORE: store.file,
      DAVINCI_SSO_URL: sso.url,
      DAVINCI_REDIRECT_PORTS: String(port),
    });
    const secondDone = await second.exited;
    assert.notEqual(secondDone.code, 0);
    assert.match(secondDone.stderr, /Вход уже выполняется/);

    // favicon/prefetch-like request without code/state must not abort the attempt.
    const stray = await httpGet(`http://127.0.0.1:${port}/davinci/auth/callback`);
    assert.equal(stray.status, 400);

    const callback = await httpGet(
      `http://127.0.0.1:${port}/davinci/auth/callback?code=code-1&state=${encodeURIComponent(state)}`
    );
    assert.equal(callback.status, 200);
    const done = await login.exited;
    assert.equal(done.code, 0, done.stderr);
    assert.match(done.stdout, /signed in as user@severstal\.com/);

    const reqs = sso.tokenRequests();
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].params.grant_type, "authorization_code");
    assert.equal(reqs[0].params.code, "code-1");
    assert.equal(reqs[0].params.redirect_uri, redirectUri);
    assert.equal(reqs[0].params.client_id, "DaVinci");
    assert.ok(reqs[0].params.code_verifier);

    const stored = store.read();
    assert.equal(stored.access, fresh);
    assert.equal(stored.refresh, "offline-1");
    assert.equal(stored.account.email, "user@severstal.com");
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(store.file).mode & 0o777, 0o600);
    }
  } finally {
    login.child.kill("SIGKILL");
    await sso.close();
  }
});

test("davinci login.mjs rejects a state mismatch and falls back to the next port", { skip: !hasPlugin }, async () => {
  const store = tempStore(null);
  const busy = http.createServer((_req, res) => res.end("busy"));
  const firstPort = await new Promise((resolve) => {
    busy.listen(0, "127.0.0.1", () => resolve(busy.address().port));
  });
  const secondPort = await freePort();
  const sso = await startFakeSso(() => ({ status: 200, json: {} }));
  const login = startLogin({
    DAVINCI_AUTH_STORE: store.file,
    DAVINCI_SSO_URL: sso.url,
    DAVINCI_REDIRECT_PORTS: `${firstPort},${secondPort}`,
  });
  try {
    const authUrl = await login.authUrl();
    const parsed = new URL(authUrl);
    assert.equal(parsed.searchParams.get("redirect_uri"),
      `http://localhost:${secondPort}/davinci/auth/callback`);
    const callback = await httpGet(
      `http://127.0.0.1:${secondPort}/davinci/auth/callback?code=code-1&state=wrong`
    );
    assert.equal(callback.status, 400);
    assert.match(callback.body, /state/i);
    const done = await login.exited;
    assert.notEqual(done.code, 0);
    assert.equal(fs.existsSync(store.file), false);
  } finally {
    login.child.kill("SIGKILL");
    await sso.close();
    await new Promise((resolve) => busy.close(() => resolve()));
  }
});

test("davinci status.mjs reports signed-in state without network or tokens", { skip: !hasPlugin }, async () => {
  const store = tempStore({
    version: 1,
    access: "secret-access",
    refresh: "secret-refresh",
    expires: Date.now() + 30 * 60_000,
    account: { email: "user@severstal.com" },
  });
  const signedIn = await runScript("status.mjs", ["--status"], {
    DAVINCI_AUTH_STORE: store.file,
  });
  assert.equal(signedIn.code, 0, signedIn.stderr);
  const status = JSON.parse(signedIn.stdout);
  assert.equal(status.signedIn, true);
  assert.equal(status.email, "user@severstal.com");
  assert.ok(status.expiresAt > Date.now());
  assert.doesNotMatch(signedIn.stdout, /secret-/);

  const empty = tempStore({ version: 1, reauthRequired: true });
  const signedOut = await runScript("status.mjs", ["--status"], {
    DAVINCI_AUTH_STORE: empty.file,
  });
  assert.deepEqual(JSON.parse(signedOut.stdout), { signedIn: false });
});
