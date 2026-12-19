const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  pluginAuthDataDir,
  pluginAuthToken,
  resetPluginAuthCache,
  runPluginAuthScript,
  runPluginAuthStatus,
  setPluginAuthLoginUrlOpener,
} = require("../out/plugins/authRuntime.js");

// Hermetic HOME: `pluginAuthDataDir` lives under `~/.harbor/auth` — a test must
// never touch the developer's real store (tasks.md T-0.3).
const REAL_HOME = process.env.HOME;
const REAL_USERPROFILE = process.env.USERPROFILE;
const TEST_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-auth-home-"));
process.env.HOME = TEST_HOME;
process.env.USERPROFILE = TEST_HOME;
test.after(() => {
  if (REAL_HOME === undefined) {
    delete process.env.HOME;
  } else {
    process.env.HOME = REAL_HOME;
  }
  if (REAL_USERPROFILE === undefined) {
    delete process.env.USERPROFILE;
  } else {
    process.env.USERPROFILE = REAL_USERPROFILE;
  }
  fs.rmSync(TEST_HOME, { recursive: true, force: true });
});

/**
 * A plugin provider row with an `auth.command` script. The script counts its
 * runs in `$HARBOR_TEST_COUNT` so cache/force behaviour is observable.
 */
function fixture(script, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-auth-cmd-"));
  const file = path.join(dir, "auth.js");
  fs.writeFileSync(file, script, "utf8");
  process.env.HARBOR_TEST_COUNT = path.join(dir, "runs.txt");
  return {
    provider: {
      id: "gw",
      auth: {
        kind: "command",
        command: {
          exec: file,
          env: ["HARBOR_TEST_COUNT"],
          timeoutMs: 5000,
          ...extra,
        },
      },
    },
    runs: () => {
      try {
        return fs.readFileSync(process.env.HARBOR_TEST_COUNT, "utf8").length;
      } catch {
        return 0;
      }
    },
  };
}

const COUNT_AND_PRINT = `
const fs = require("fs");
fs.appendFileSync(process.env.HARBOR_TEST_COUNT, "x");
const forced = process.argv.includes("--force");
process.stdout.write(JSON.stringify({
  access: forced ? "forced-token" : "cached-token",
  expiresAt: Date.now() + 3600000,
}));
`;

test.afterEach(() => resetPluginAuthCache());

test("pluginAuthToken caches the script token and re-runs on force", async () => {
  const { provider, runs } = fixture(COUNT_AND_PRINT);
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "cached-token");
  assert.equal(runs(), 1);
  // Cached: no second process.
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "cached-token");
  assert.equal(runs(), 1);
  // 401 retry asks for a rotation.
  assert.equal(
    await pluginAuthToken(provider.id, provider.auth, { force: true }),
    "forced-token"
  );
  assert.equal(runs(), 2);
});

test("pluginAuthToken re-runs an expired token and drops the cache when the script changes", async () => {
  const { provider, runs } = fixture(`
const fs = require("fs");
fs.appendFileSync(process.env.HARBOR_TEST_COUNT, "x");
process.stdout.write(JSON.stringify({ access: "short", expiresAt: Date.now() + 1000 }));
`);
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "short");
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "short");
  assert.equal(runs(), 2, "expires within the 60s skew → resolve again");

  // A different script (next plugin version) invalidates the cache entry.
  const other = fixture(COUNT_AND_PRINT);
  assert.equal(
    await pluginAuthToken(provider.id, other.provider.auth),
    "cached-token"
  );
});

test("pluginAuthToken returns empty when the script fails or prints garbage", async () => {
  const failing = fixture("process.exit(3);\n");
  assert.equal(await pluginAuthToken(failing.provider.id, failing.provider.auth), "");
  const garbage = fixture("process.stdout.write('not json');\n");
  resetPluginAuthCache();
  assert.equal(
    await pluginAuthToken(garbage.provider.id, garbage.provider.auth),
    ""
  );
});

test("runPluginAuthScript reports errors without throwing", async () => {
  const missing = await runPluginAuthScript("p", {
    kind: "command",
    command: { exec: "/definitely/not/here.js" },
  });
  assert.equal(missing.ok, false);
  assert.match(String(missing.error), /not found/);

  const noExec = await runPluginAuthScript("p", { kind: "command", command: {} });
  assert.equal(noExec.ok, false);
  assert.match(String(noExec.error), /no auth\.command\.exec/);

  const slow = fixture("setTimeout(() => {}, 10000);\n", { timeoutMs: 1000 });
  const started = Date.now();
  const timedOut = await runPluginAuthScript("p", slow.provider.auth);
  assert.equal(timedOut.ok, false);
  assert.match(String(timedOut.error), /timed out/);
  assert.ok(Date.now() - started < 5000);
});

test("runPluginAuthScript login mode needs loginCommand and ignores its output", async () => {
  const { provider } = fixture("process.exit(0);\n");
  const noLogin = await runPluginAuthScript(provider.id, provider.auth, {
    login: true,
  });
  assert.equal(noLogin.ok, false);
  assert.match(String(noLogin.error), /loginCommand/);

  const withLogin = fixture("process.stdout.write('opened browser');\n");
  withLogin.provider.auth.command.loginCommand =
    withLogin.provider.auth.command.exec;
  const login = await runPluginAuthScript(
    withLogin.provider.id,
    withLogin.provider.auth,
    { login: true }
  );
  assert.equal(login.ok, true);
  assert.equal(login.token, "");
});

test("login mode asks the script not to open a browser and opens the printed URL via host", async () => {
  const withLogin = fixture(
    `process.stderr.write(
  "[davinci-plugin] open this URL in a browser if it did not open automatically:\\n" +
  "https://sso.example/realms/general/protocol/openid-connect/auth?client_id=DaVinci&state=1\\n"
);
process.stderr.write("NO_BROWSER=" + process.env.HARBOR_AUTH_NO_BROWSER + "\\n");\n`
  );
  withLogin.provider.auth.command.loginCommand =
    withLogin.provider.auth.command.exec;
  const opened = [];
  setPluginAuthLoginUrlOpener((url) => opened.push(url));
  try {
    const login = await runPluginAuthScript(
      withLogin.provider.id,
      withLogin.provider.auth,
      { login: true }
    );
    assert.equal(login.ok, true);
    assert.match(login.output, /NO_BROWSER=1/);
  } finally {
    setPluginAuthLoginUrlOpener(undefined);
  }
  assert.deepEqual(opened, [
    "https://sso.example/realms/general/protocol/openid-connect/auth?client_id=DaVinci&state=1",
  ]);
});

test("runPluginAuthStatus runs statusCommand with --status and parses JSON", async () => {
  const { provider } = fixture(
    `process.stdout.write(JSON.stringify({
  signedIn: true,
  email: "user@severstal.com",
  expiresAt: 1796824303656,
}));\n`
  );
  provider.auth.command.statusCommand = provider.auth.command.exec;
  assert.deepEqual(await runPluginAuthStatus(provider.id, provider.auth), {
    signedIn: true,
    email: "user@severstal.com",
    expiresAt: 1796824303656,
  });

  const noStatus = await runPluginAuthStatus("x", {
    kind: "command",
    command: { exec: provider.auth.command.exec },
  });
  assert.deepEqual(noStatus, { signedIn: null });

  const failing = fixture("process.exit(2);\n");
  failing.provider.auth.command.statusCommand =
    failing.provider.auth.command.exec;
  assert.deepEqual(
    await runPluginAuthStatus(failing.provider.id, failing.provider.auth),
    { signedIn: null }
  );
});

test("command auth scripts receive --status, flags and per-provider data dir", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-auth-env-"));
  const script = path.join(dir, "status.js");
  fs.writeFileSync(
    script,
    `const fs = require("fs");
const ok =
  process.argv.includes("--status") &&
  process.env.HARBOR_AUTH_STATUS === "1" &&
  process.env.HARBOR_AUTH_PROVIDER === "davinci" &&
  process.env.HARBOR_AUTH_DATA_DIR &&
  fs.existsSync(process.env.HARBOR_AUTH_DATA_DIR);
process.stdout.write(JSON.stringify({ signedIn: ok, email: process.env.HARBOR_AUTH_DATA_DIR }));\n`,
    "utf8"
  );
  const dataDir = pluginAuthDataDir("davinci");
  assert.ok(fs.existsSync(dataDir), "provider auth data dir is created");
  const status = await runPluginAuthStatus("davinci", {
    kind: "command",
    command: { exec: script, statusCommand: script },
  });
  assert.equal(status.signedIn, true);
  assert.equal(status.email, dataDir);
});

test("runPluginAuthScript aborts a long login when the signal fires", async () => {
  const withLogin = fixture("setTimeout(() => {}, 10000);\n");
  withLogin.provider.auth.command.loginCommand =
    withLogin.provider.auth.command.exec;
  const ac = new AbortController();
  const pending = runPluginAuthScript(
    withLogin.provider.id,
    withLogin.provider.auth,
    { login: true, signal: ac.signal }
  );
  setTimeout(() => ac.abort(), 100);
  const started = Date.now();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.match(String(result.error), /cancel/i);
  assert.ok(Date.now() - started < 5000, "abort must kill the child promptly");

  const already = new AbortController();
  already.abort();
  const immediate = await runPluginAuthScript(
    withLogin.provider.id,
    withLogin.provider.auth,
    { login: true, signal: already.signal }
  );
  assert.equal(immediate.ok, false);
  assert.match(String(immediate.error), /cancel/i);
});

/** Polls until `file` exists — deterministic handshake with a child script. */
async function waitForFile(file, what, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (!fs.existsSync(file)) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what || file}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * A script that blocks until `openGate()` so overlapping `pluginAuthToken`
 * calls can be ordered without sleeps. With `prime` the first run passes
 * through immediately (it seeds the token cache); `failExit` makes blocked
 * runs die instead of printing a token.
 */
function handshakeFixture({ prime = false, failExit = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-auth-handshake-"));
  const release = path.join(dir, "release");
  const runsFile = path.join(dir, "runs.txt");
  const script = path.join(dir, "auth.js");
  fs.writeFileSync(
    script,
    `const fs = require("fs");
const forced = process.argv.includes("--force");
let n = 0;
try { n = fs.readFileSync(${JSON.stringify(runsFile)}, "utf8").length; } catch {}
fs.appendFileSync(${JSON.stringify(runsFile)}, "x");
(async () => {
  if (n > 0 || ${prime ? "false" : "true"}) {
    fs.writeFileSync(${JSON.stringify(path.join(dir, "started"))} + (forced ? "-forced" : "-plain"), "1");
    while (!fs.existsSync(${JSON.stringify(release)})) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    if (${failExit}) process.exit(${failExit});
  }
  process.stdout.write(JSON.stringify({
    access: forced ? "forced-token" : "plain-token",
    expiresAt: Date.now() + 3600000,
  }));
})();
`,
    "utf8"
  );
  return {
    started: (mode) => path.join(dir, `started-${mode}`),
    provider: {
      id: "race",
      auth: { kind: "command", command: { exec: script, timeoutMs: 30000 } },
    },
    openGate: () => fs.writeFileSync(release, "1"),
  };
}

// FR-AUT-02: a forced rotation (401 retry) must never consume the token of a
// plain in-flight run — it runs the script again with `--force`.
test("pluginAuthToken force does not join a non-forced in-flight run", async () => {
  const hs = handshakeFixture();
  const plain = pluginAuthToken(hs.provider.id, hs.provider.auth);
  await waitForFile(hs.started("plain"), "the plain run to start");
  const forced = pluginAuthToken(hs.provider.id, hs.provider.auth, {
    force: true,
  });
  await waitForFile(
    hs.started("forced"),
    "the forced request to start its own run with --force"
  );
  hs.openGate();
  assert.equal(await forced, "forced-token");
  assert.equal(await plain, "plain-token");
});

// FR-AUT-02: when the shared run dies, the valid cache entry is returned —
// a transient script failure must not produce "".
test("pluginAuthToken a failed run falls back to the valid cache entry", async () => {
  const hs = handshakeFixture({ prime: true, failExit: 3 });
  assert.equal(
    await pluginAuthToken(hs.provider.id, hs.provider.auth),
    "plain-token",
    "the prime run seeds the cache"
  );
  const first = pluginAuthToken(hs.provider.id, hs.provider.auth, {
    force: true,
  });
  await waitForFile(hs.started("forced"), "the forced run to start");
  const joined = pluginAuthToken(hs.provider.id, hs.provider.auth, {
    force: true,
  });
  hs.openGate();
  assert.equal(await first, "plain-token");
  assert.equal(await joined, "plain-token");
});

// FR-AUT-03: `expiresAt: 0` means "expiry unknown" — the token must not be
// cached forever; the script answers every request.
test("pluginAuthToken never caches a token with unknown expiry", async () => {
  const { provider, runs } = fixture(`
const fs = require("fs");
fs.appendFileSync(process.env.HARBOR_TEST_COUNT, "x");
process.stdout.write(JSON.stringify({ access: "no-expiry-token" }));
`);
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "no-expiry-token");
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "no-expiry-token");
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "no-expiry-token");
  assert.equal(runs(), 3, "unknown expiry must re-run the script per request");
});

// FR-SEC-01: `PluginAuthRun.output` never carries the access token.
test("runPluginAuthScript keeps the token out of its output", async () => {
  const { provider } = fixture(`
process.stdout.write(JSON.stringify({ access: "secret-access-token", expiresAt: Date.now() + 3600000 }));
`);
  const run = await runPluginAuthScript(provider.id, provider.auth, {});
  assert.equal(run.ok, true);
  assert.equal(run.token, "secret-access-token");
  assert.ok(
    !String(run.output).includes("secret-access-token"),
    `success output must not carry the token, got: ${run.output}`
  );
});

// FR-SEC-01: a failing script that printed a token must not leak it into the
// diagnostics shown in toasts/statuses.
test("failing scripts never leak tokens into diagnostics", async () => {
  const { provider } = fixture(`
process.stdout.write(JSON.stringify({ access: "secret-access-token", refresh_token: "secret-refresh-token" }));
process.stderr.write("stack: Bearer secret-access-token\\n");
process.exit(3);
`);
  const run = await runPluginAuthScript(provider.id, provider.auth, {});
  assert.equal(run.ok, false);
  const text = `${run.error || ""} ${run.output || ""}`;
  assert.ok(!text.includes("secret-access-token"), `token leaked: ${text}`);
  assert.ok(!text.includes("secret-refresh-token"), `refresh leaked: ${text}`);
  assert.match(String(run.output), /stack/, "plain diagnostics survive");
});

test("login scripts that print a secret and fail do not leak it", async () => {
  const { provider } = fixture(`
process.stdout.write(JSON.stringify({ access: "secret-access-token" }));
process.exit(1);
`);
  provider.auth.command.loginCommand = provider.auth.command.exec;
  const run = await runPluginAuthScript(provider.id, provider.auth, {
    login: true,
  });
  assert.equal(run.ok, false);
  assert.ok(
    !String(run.output).includes("secret-access-token"),
    `token leaked: ${run.output}`
  );
});

// FR-AUT-07: stdout is the only parse surface — stderr noise with brackets
// cannot break (or fake) token parsing.
test("auth JSON is parsed from stdout only", async () => {
  const noisy = fixture(`
process.stderr.write("noise }{ not json } {\\n");
process.stdout.write(JSON.stringify({ access: "stdout-token", expiresAt: Date.now() + 3600000 }));
`);
  const run = await runPluginAuthScript(noisy.provider.id, noisy.provider.auth, {});
  assert.equal(run.token, "stdout-token");
  resetPluginAuthCache();

  const reversed = fixture(`
process.stdout.write("broken output\\n");
process.stderr.write(JSON.stringify({ access: "stderr-token", expiresAt: Date.now() + 3600000 }));
`);
  const other = await runPluginAuthScript(
    reversed.provider.id,
    reversed.provider.auth,
    {}
  );
  assert.equal(other.token, "", "stderr JSON must never be a token");
});

// FR-AUT-08: empty stdout + exit 0 is "sign-in required", not an error; the
// "printed no access token" error is reserved for unrecognized non-empty output.
test("empty stdout at exit 0 means sign-in required", async () => {
  const { provider } = fixture("process.exit(0);\n");
  const run = await runPluginAuthScript(provider.id, provider.auth, {});
  assert.equal(run.ok, true);
  assert.equal(run.token, "");
  assert.equal(run.error, undefined);

  const garbage = fixture("process.stdout.write('not json');\n");
  const bad = await runPluginAuthScript(
    garbage.provider.id,
    garbage.provider.auth,
    {}
  );
  assert.equal(bad.ok, false);
  assert.match(String(bad.error), /printed no access token/);
});

// T-4.13: id sanitization must not glue two different providers into one
// auth data dir (`a/b` and `a_b` used to collide).
test("pluginAuthDataDir keeps distinct provider ids apart", () => {
  assert.notEqual(pluginAuthDataDir("a/b"), pluginAuthDataDir("a_b"));
});

// T-4.13: the cache fingerprint must cover the env allowlist — a changed
// allowlist can change what the script sees and produces.
test("the token cache fingerprint covers the env allowlist", async () => {
  const { provider, runs } = fixture(COUNT_AND_PRINT);
  assert.equal(await pluginAuthToken(provider.id, provider.auth), "cached-token");
  assert.equal(runs(), 1);
  const other = {
    kind: "command",
    command: { ...provider.auth.command, env: ["HARBOR_TEST_COUNT", "EXTRA"] },
  };
  assert.equal(await pluginAuthToken(provider.id, other), "cached-token");
  assert.equal(runs(), 2, "a changed env allowlist must re-run the script");
});
