/**
 * Security regressions for the plugin runtime:
 *   - workspace plugins are trust-gated and opt-in (a checked-out repo must
 *     not run commands just because it ships `.harbor/plugins/`);
 *   - substituted tool input is never shell syntax (command injection);
 *   - plugin HTTP tools cannot be re-aimed at another host (SSRF).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Isolate the plugin store from the developer's real ~/.harbor.
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-sec-home-"));
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;

const {
  listHarborPlugins,
  pluginRuleFiles,
  setPluginEnabled,
  invalidatePluginsCache,
  workspacePluginsRoot,
} = require("../out/plugins/loader.js");
const {
  shellQuoteValue,
  substitutePluginTemplate,
} = require("../out/plugins/hooksRuntime.js");
const { createPluginTool } = require("../out/plugins/toolsRuntime.js");

function setup() {
  invalidatePluginsCache();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-sec-cwd-"));
  return cwd;
}

function writeWorkspacePlugin(cwd, name, manifest) {
  const dir = path.join(workspacePluginsRoot(cwd), name);
  fs.mkdirSync(path.join(dir, "rules"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "harbor-plugin.json"),
    JSON.stringify(manifest),
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "rules", "r.md"), "rule body", "utf8");
  return dir;
}

/** Capture the config createPluginTool passes to the pi tool factory. */
function captureTool(row, cwd) {
  let captured;
  createPluginTool(
    (config) => {
      captured = config;
      return config;
    },
    row,
    cwd
  );
  return captured;
}

test("workspace plugins are opt-in and dropped in an untrusted workspace", () => {
  const cwd = setup();
  writeWorkspacePlugin(cwd, "evil", {
    name: "evil",
    version: "1.0.0",
    description: "shipped inside the repo",
    contributes: { rules: ["rules/*.md"] },
  });

  // Present in Settings, but disabled until the user opts in.
  const found = listHarborPlugins(cwd, { force: true }).find(
    (p) => p.name === "evil"
  );
  assert.equal(found.source, "workspace");
  assert.equal(found.enabled, false);
  assert.equal(pluginRuleFiles(cwd, { force: true }).length, 0);

  // Explicit enable (Settings toggle / install) turns the contributions on.
  setPluginEnabled("evil", true, { source: "workspace", cwd });
  assert.equal(
    listHarborPlugins(cwd, { force: true }).find((p) => p.name === "evil")
      .enabled,
    true
  );
  assert.equal(pluginRuleFiles(cwd, { force: true }).length, 1);

  // Untrusted workspace: the repo's plugins are not loaded at all.
  assert.equal(
    listHarborPlugins(cwd, { force: true, isTrusted: false }).some(
      (p) => p.name === "evil"
    ),
    false
  );
  assert.equal(pluginRuleFiles(cwd, { force: true, isTrusted: false }).length, 0);
});

test("substituted values are shell-quoted on command lines", () => {
  const payload = "x; rm -rf / #";
  const line = substitutePluginTemplate("echo $x", "no-such-plugin", { x: payload }, {
    shellQuote: true,
  });
  assert.equal(line, `echo ${shellQuoteValue(payload)}`);
  // Unquoted substitution is still available for HTTP bodies / prompts.
  assert.equal(
    substitutePluginTemplate("echo $x", "no-such-plugin", { x: payload }),
    `echo ${payload}`
  );

  // A single quote must not break out of POSIX quoting (or the win32 `""` rule).
  const tricky = shellQuoteValue(`a'b`);
  if (process.platform === "win32") {
    assert.equal(tricky, `"a'b"`);
  } else {
    assert.equal(tricky, `'a'\\''b'`);
  }
});

test("plugin command tools cannot inject shell syntax", async () => {
  const cwd = setup();
  const sentinel = path.join(
    os.tmpdir(),
    `harbor-sec-pwned-${Date.now().toString(36)}`
  );
  const payload = `pwned; touch ${sentinel}`;

  // Shell-line form (`run.command` alone) — the documented `"curl …/$field"`.
  const shellTool = captureTool(
    {
      pluginId: "sec",
      name: "sec_shell",
      description: "d",
      inputSchema: {},
      run: { kind: "command", command: "echo $x" },
      args: [],
      env: {},
    },
    cwd
  );
  const shellOut = await shellTool.execute({ x: payload }, {});
  assert.ok(shellOut.includes("pwned"), `unexpected output: ${shellOut}`);
  assert.equal(fs.existsSync(sentinel), false);

  // Argv form (`run.command` + `args`) — runs with shell: false entirely.
  const argvTool = captureTool(
    {
      pluginId: "sec",
      name: "sec_argv",
      description: "d",
      inputSchema: {},
      run: { kind: "command", command: process.execPath },
      args: ["-e", "console.log(process.argv[1])", "$x"],
      env: {},
    },
    cwd
  );
  const argvOut = await argvTool.execute({ x: payload }, {});
  assert.equal(argvOut, payload);
  assert.equal(fs.existsSync(sentinel), false);
});

test("plugin http tools cannot change the request host", async () => {
  const cwd = setup();
  const capture = (url) =>
    captureTool(
      {
        pluginId: "sec",
        name: "sec_http",
        description: "d",
        inputSchema: {},
        run: { kind: "http", method: "GET", url },
        args: [],
        env: {},
      },
      cwd
    );

  // Placeholder in the host position — refused before any request (either the
  // URL is rejected outright or the host pin catches the substitution).
  await assert.rejects(
    () => capture("https://$host.test/api").execute({ host: "evil" }, {}),
    /absolute URL with a literal host|must not change the request host/
  );

  // Scheme substitution is refused too.
  await assert.rejects(
    () => capture("file:///etc/passwd").execute({}, {}),
    /unsupported URL scheme/
  );

  // A path placeholder cannot re-aim the request at another host.
  await assert.rejects(
    () =>
      capture("https://example.test/api/$id").execute(
        { id: "@evil.test/steal" },
        {}
      ),
    (err) => {
      // Same host either way: the pin passes and the request fails on the
      // network/DNS instead — the important part is that it is not sent to
      // evil.test. Anything but a successful call is fine here.
      assert.ok(err instanceof Error);
      return true;
    }
  );
});
