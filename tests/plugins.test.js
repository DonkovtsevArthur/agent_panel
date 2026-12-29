const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

// Isolate the plugin store: os.homedir() reads $HOME on POSIX (USERPROFILE on
// Windows), so the loader/installer never touch the developer's real ~/.harbor.
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugins-home-"));
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;

const {
  parsePluginManifest,
  normalizePluginMcpServer,
  inheritPluginAuth,
} = require("../out/plugins/manifest.js");
const {
  listHarborPlugins,
  enabledHarborPlugins,
  findHarborPlugin,
  setPluginEnabled,
  invalidatePluginsCache,
  globalPluginsRoot,
  workspacePluginsRoot,
  pluginSkillDirectories,
  pluginCommandDirectories,
  pluginRuleFiles,
  pluginMcpServers,
  pluginProviders,
  pluginModels,
  mergePluginContributions,
  mergePluginModelContributions,
} = require("../out/plugins/loader.js");
const {
  installPlugin,
  uninstallPlugin,
} = require("../out/plugins/install.js");
const {
  writePluginSettings,
  readPluginSettings,
} = require("../out/plugins/settingsStore.js");
const {
  buildPluginsListPayload,
  SECRET_SETTINGS_MASK,
} = require("../out/plugins/payload.js");
const {
  provisionPluginSettings,
  provisionPluginSettingsFile,
} = require("../out/plugins/provision.js");
const {
  matchPluginHookWhen,
  substitutePluginTemplate,
  peekPluginAppendPrompts,
  resetPluginPromptBuffers,
} = require("../out/plugins/hooksRuntime.js");

function writePlugin(root, name, manifest, files = {}) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "harbor-plugin.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
  }
  return dir;
}

/** Minimal ustar tar.gz builder — keeps the extractor test hermetic. */
function tarEntry(name, content) {
  const data = Buffer.from(content);
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, "utf8");
  header.write("0000644\0", 100, 8, "utf8");
  header.write("0000000\0", 108, 8, "utf8");
  header.write("0000000\0", 116, 8, "utf8");
  header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, 12, "utf8");
  header.write("00000000000\0", 136, 12, "utf8");
  header.write("        ", 148, 8, "utf8");
  header.write("0", 156, 1, "utf8");
  header.write("ustar\0", 257, 6, "utf8");
  header.write("00", 263, 2, "utf8");
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "utf8");
  return Buffer.concat([
    header,
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
}

function makeTarGz(files) {
  const entries = Object.entries(files).map(([name, content]) =>
    tarEntry(name, content)
  );
  return zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
}

function setup() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugins-ws-"));
  // Fresh global store per test — the sandbox home is shared by the file.
  fs.rmSync(globalPluginsRoot(), { recursive: true, force: true });
  fs.mkdirSync(globalPluginsRoot(), { recursive: true });
  invalidatePluginsCache();
  return cwd;
}

test("parsePluginManifest validates names, paths and mcp servers", () => {
  const ok = parsePluginManifest({
    name: "acme-tools",
    version: "1.2.3",
    description: "hello",
    contributes: {
      skills: ["skills"],
      commands: ["commands"],
      rules: ["rules/*.md"],
      mcpServers: [{ id: "jira", name: "Jira", command: "npx", args: ["x"] }],
    },
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.manifest.name, "acme-tools");
  assert.equal(ok.manifest.version, "1.2.3");
  assert.equal(ok.manifest.displayName, "acme-tools");

  const badName = parsePluginManifest({ name: "Acme Tools" });
  assert.ok(badName.errors.length > 0);
  assert.equal(badName.manifest, undefined);

  const escape = parsePluginManifest({
    name: "escape",
    contributes: { skills: ["../outside"] },
  });
  assert.ok(escape.errors.some((e) => e.includes("relative")));

  const badHttp = parsePluginManifest({
    name: "net",
    contributes: { mcpServers: [{ id: "a", transport: "http" }] },
  });
  assert.ok(badHttp.errors.some((e) => e.includes("url")));

  const { config } = normalizePluginMcpServer(
    { id: "jira", name: "Jira", command: "npx" },
    "acme"
  );
  assert.equal(config.id, "acme-jira");
  assert.equal(config.pluginId, "acme");
  assert.equal(config.enabled, true);
});

test("listHarborPlugins discovers global + workspace plugins and reports errors", () => {
  const cwd = setup();
  writePlugin(
    globalPluginsRoot(),
    "alpha",
    {
      name: "alpha",
      version: "0.4.0",
      description: "Alpha plugin",
      contributes: {
        skills: ["skills"],
        commands: ["commands"],
        rules: ["rules/*.md"],
        mcpServers: [
          { id: "thing", name: "Thing", transport: "stdio", command: "echo" },
        ],
      },
    },
    {
      "skills/my-skill/SKILL.md": "---\nname: my-skill\ndescription: d\n---\nbody",
      "commands/deploy.md": "Deploy $ARGUMENTS",
      "rules/style.md": "Always use tabs.",
    }
  );
  writePlugin(workspacePluginsRoot(cwd), "beta", {
    name: "beta",
    contributes: { commands: ["commands"] },
  });
  fs.mkdirSync(path.join(globalPluginsRoot(), "broken"), { recursive: true });
  fs.writeFileSync(
    path.join(globalPluginsRoot(), "broken", "harbor-plugin.json"),
    "{ not json",
    "utf8"
  );

  const plugins = listHarborPlugins(cwd, { force: true });
  const names = plugins.map((p) => p.name).sort();
  assert.deepEqual(names, ["alpha", "beta", "broken"]);

  const alpha = findHarborPlugin(cwd, "alpha", { force: true });
  assert.equal(alpha.source, "global");
  assert.equal(alpha.enabled, true);
  assert.equal(alpha.errors.length, 0);
  assert.equal(alpha.contributions.skills.length, 1);
  assert.equal(alpha.contributions.commands.length, 1);
  assert.equal(alpha.contributions.rules.length, 1);
  assert.equal(alpha.contributions.mcpServers[0].id, "alpha-thing");

  const beta = findHarborPlugin(cwd, "beta", { force: true });
  assert.equal(beta.source, "workspace");

  const broken = findHarborPlugin(cwd, "broken", { force: true });
  assert.ok(broken.errors.length > 0);
  assert.equal(
    enabledHarborPlugins(cwd, { force: true }).some((p) => p.name === "broken"),
    false
  );

  assert.equal(pluginSkillDirectories(cwd, { force: true }).length, 1);
  // beta declares `commands` but ships no commands dir — recorded as an error.
  assert.equal(pluginCommandDirectories(cwd, { force: true }).length, 1);
  assert.ok(beta.errors.some((e) => e.includes("commands")));
  assert.equal(pluginRuleFiles(cwd, { force: true }).length, 1);
  assert.equal(pluginMcpServers(cwd, { force: true }).length, 1);
});

test("workspace plugin shadows the global one with the same name", () => {
  const cwd = setup();
  writePlugin(globalPluginsRoot(), "dup", {
    name: "dup",
    description: "global copy",
    contributes: { rules: ["rules/*.md"] },
  });
  writePlugin(
    workspacePluginsRoot(cwd),
    "dup",
    { name: "dup", description: "workspace copy" },
    { "rules/w.md": "workspace rule" }
  );
  const dup = findHarborPlugin(cwd, "dup", { force: true });
  assert.equal(dup.source, "workspace");
  assert.equal(dup.description, "workspace copy");
});

test("setPluginEnabled toggles contributions off and on", () => {
  const cwd = setup();
  writePlugin(
    globalPluginsRoot(),
    "gamma",
    { name: "gamma", contributes: { skills: ["skills"] } },
    { "skills/s/SKILL.md": "---\nname: s\ndescription: d\n---\nx" }
  );
  assert.equal(pluginSkillDirectories(cwd, { force: true }).length, 1);

  setPluginEnabled("gamma", false);
  assert.equal(findHarborPlugin(cwd, "gamma", { force: true }).enabled, false);
  assert.equal(pluginSkillDirectories(cwd, { force: true }).length, 0);

  setPluginEnabled("gamma", true);
  assert.equal(findHarborPlugin(cwd, "gamma", { force: true }).enabled, true);
  assert.equal(pluginSkillDirectories(cwd, { force: true }).length, 1);
});

test("installPlugin installs from a local dir, replaces on re-install and uninstalls", async () => {
  const cwd = setup();
  const source = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugin-src-"));
  const pluginSrc = path.join(source, "my-plugin");
  fs.mkdirSync(pluginSrc, { recursive: true });
  fs.writeFileSync(
    path.join(pluginSrc, "harbor-plugin.json"),
    JSON.stringify({
      name: "my-plugin",
      version: "2.0.0",
      contributes: { commands: ["commands"] },
    }),
    "utf8"
  );
  fs.mkdirSync(path.join(pluginSrc, "commands"), { recursive: true });
  fs.writeFileSync(
    path.join(pluginSrc, "commands", "hello.md"),
    "Hello $ARGUMENTS",
    "utf8"
  );

  const result = await installPlugin({
    spec: pluginSrc,
    scope: "workspace",
    cwd,
  });
  assert.equal(result.name, "my-plugin");
  assert.equal(result.replaced, false);
  assert.equal(
    fs.existsSync(path.join(workspacePluginsRoot(cwd), "my-plugin")),
    true
  );
  const installed = findHarborPlugin(cwd, "my-plugin", { force: true });
  assert.equal(installed.version, "2.0.0");
  assert.equal(pluginCommandDirectories(cwd, { force: true }).length, 1);

  const again = await installPlugin({
    spec: pluginSrc,
    scope: "workspace",
    cwd,
  });
  assert.equal(again.replaced, true);

  assert.equal(
    uninstallPlugin({ name: "my-plugin", cwd, scope: "workspace" }),
    true
  );
  assert.equal(findHarborPlugin(cwd, "my-plugin", { force: true }), undefined);
  assert.equal(
    uninstallPlugin({ name: "my-plugin", cwd, scope: "workspace" }),
    false
  );
});

test("installPlugin strips wrapping quotes around a local plugin path", async () => {
  const cwd = setup();
  const source = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugin-quoted-"));
  const pluginSrc = path.join(source, "quoted-plugin");
  fs.mkdirSync(pluginSrc, { recursive: true });
  fs.writeFileSync(
    path.join(pluginSrc, "harbor-plugin.json"),
    JSON.stringify({ name: "quoted-plugin", version: "1.0.0" }),
    "utf8"
  );

  const result = await installPlugin({
    spec: `"${pluginSrc}"`,
    scope: "global",
    cwd,
  });
  assert.equal(result.name, "quoted-plugin");
  assert.equal(
    fs.existsSync(path.join(globalPluginsRoot(), "quoted-plugin", "harbor-plugin.json")),
    true
  );
});

test("installPlugin extracts a .tgz without relying on system tar", async () => {
  const cwd = setup();
  const source = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugin-tgz-"));
  const tgz = path.join(source, "synthetic-plugin.tgz");
  fs.writeFileSync(
    tgz,
    makeTarGz({
      "synthetic-plugin/harbor-plugin.json": JSON.stringify({
        name: "synthetic-plugin",
        version: "1.2.3",
      }),
      "synthetic-plugin/auth.mjs": "process.stdout.write('{}');\n",
      "synthetic-plugin/certs/ca.pem": "-----BEGIN CERTIFICATE-----\n",
    })
  );
  const result = await installPlugin({
    spec: tgz,
    scope: "global",
    cwd,
  });
  assert.equal(result.name, "synthetic-plugin");
  assert.equal(result.version, "1.2.3");
  const dest = path.join(globalPluginsRoot(), "synthetic-plugin");
  assert.equal(fs.existsSync(path.join(dest, "harbor-plugin.json")), true);
  assert.equal(fs.existsSync(path.join(dest, "auth.mjs")), true);
  assert.equal(fs.existsSync(path.join(dest, "certs", "ca.pem")), true);
});

test("installPlugin rejects sources without a valid manifest", async () => {
  const cwd = setup();
  const source = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugin-nomanifest-"));
  await assert.rejects(
    () => installPlugin({ spec: source, scope: "global", cwd }),
    /harbor-plugin\.json/
  );
  assert.equal(listHarborPlugins(cwd, { force: true }).length, 0);
});

test("parsePluginManifest validates providers and models contributions", () => {
  const ok = parsePluginManifest({
    name: "corp-llm",
    version: "1.0.0",
    contributes: {
      providers: [
        {
          id: "corp",
          name: "Corp Gateway",
          baseUrl: "https://llm.corp.local/v1/",
          protocol: "anthropic",
          apiKeyEnv: "CORP_LLM_KEY",
        },
      ],
      // providerId omitted — resolves to the plugin's only provider
      models: [
        { id: "corp-chat", label: "Corp Chat", contextWindow: 128000 },
      ],
    },
  });
  assert.deepEqual(ok.errors, []);
  const provider = ok.manifest.contributes.providers[0];
  assert.equal(provider.id, "corp");
  assert.equal(provider.baseUrl, "https://llm.corp.local/v1");
  assert.equal(provider.protocol, "anthropic");
  assert.equal(provider.apiKeyEnv, "CORP_LLM_KEY");
  const model = ok.manifest.contributes.models[0];
  assert.equal(model.providerId, "corp");
  assert.equal(model.contextWindow, 128000);

  const noBaseUrl = parsePluginManifest({
    name: "x",
    contributes: { providers: [{ id: "p" }] },
  });
  assert.ok(noBaseUrl.errors.some((e) => e.includes("baseUrl")));

  const badEnv = parsePluginManifest({
    name: "x",
    contributes: {
      providers: [{ id: "p", baseUrl: "https://a", apiKeyEnv: "not a name" }],
    },
  });
  assert.ok(badEnv.errors.some((e) => e.includes("apiKeyEnv")));

  const foreignProvider = parsePluginManifest({
    name: "x",
    contributes: {
      providers: [{ id: "p", baseUrl: "https://a" }],
      models: [{ id: "m", providerId: "other" }],
    },
  });
  assert.ok(foreignProvider.errors.some((e) => e.includes("not declared")));

  const noProvider = parsePluginManifest({
    name: "x",
    contributes: { models: [{ id: "m" }] },
  });
  assert.ok(noProvider.errors.some((e) => e.includes("providerId")));

  const dupProvider = parsePluginManifest({
    name: "x",
    contributes: {
      providers: [
        { id: "p", baseUrl: "https://a" },
        { id: "p", baseUrl: "https://b" },
      ],
    },
  });
  assert.ok(dupProvider.errors.some((e) => e.includes("duplicate")));
});

test("providers[].auth (keycloak-cli) is validated and reaches plugin provider rows", () => {
  const ok = parsePluginManifest({
    name: "gennadiy-provider",
    version: "0.1.0",
    contributes: {
      providers: [
        {
          id: "gennadiy",
          name: "Gennadiy",
          baseUrl: "https://llm.corp.local/gennadiy/v1",
          auth: {
            kind: "keycloak-cli",
            keycloak: {
              url: "https://sso.corp.local/",
              realm: "common",
              clientId: "gennadiy-df",
              clientSecretEnv: "GENNADIY_KEYCLOAK_CLIENT_SECRET",
            },
          },
        },
      ],
    },
  });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.manifest.contributes.providers[0].auth, {
    kind: "keycloak-cli",
    keycloak: {
      url: "https://sso.corp.local",
      realm: "common",
      clientId: "gennadiy-df",
      clientSecretEnv: "GENNADIY_KEYCLOAK_CLIENT_SECRET",
    },
  });

  for (const auth of [
    { kind: "oauth", keycloak: { url: "https://sso", realm: "r", clientId: "c" } },
    "keycloak-cli",
    { kind: "keycloak-cli" },
    { kind: "keycloak-cli", keycloak: { realm: "r", clientId: "c" } },
    { kind: "keycloak-cli", keycloak: { url: "sso.corp.local", realm: "r", clientId: "c" } },
    { kind: "keycloak-cli", keycloak: { url: "https://sso", clientId: "c" } },
    { kind: "keycloak-cli", keycloak: { url: "https://sso", realm: "r" } },
    {
      kind: "keycloak-cli",
      keycloak: { url: "https://sso", realm: "r", clientId: "c", clientSecretEnv: "not a name" },
    },
  ]) {
    const bad = parsePluginManifest({
      name: "x",
      contributes: { providers: [{ id: "p", baseUrl: "https://a", auth }] },
    });
    assert.ok(bad.errors.length > 0, JSON.stringify(auth));
  }

  // The declared auth travels to the rows the host merges into its config.
  const cwd = setup();
  writePlugin(globalPluginsRoot(), "gennadiy-provider", {
    name: "gennadiy-provider",
    version: "0.1.0",
    contributes: {
      providers: [
        {
          id: "gennadiy",
          baseUrl: "https://llm.corp.local/gennadiy/v1",
          auth: {
            kind: "keycloak-cli",
            keycloak: { url: "https://sso.corp.local", realm: "common", clientId: "gennadiy-df" },
          },
        },
      ],
    },
  });
  const rows = pluginProviders(cwd, { force: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pluginId, "gennadiy-provider");
  assert.equal(rows[0].auth.kind, "keycloak-cli");
  assert.equal(rows[0].auth.keycloak.url, "https://sso.corp.local");
});

test("plugin providers/models are listed, toggle with the plugin and merge with user rows", () => {
  const cwd = setup();
  writePlugin(globalPluginsRoot(), "corp-llm", {
    name: "corp-llm",
    version: "1.0.0",
    contributes: {
      providers: [{ id: "corp", name: "Corp", baseUrl: "https://llm.corp.local/v1" }],
      models: [{ id: "corp-chat", label: "Corp Chat", apiModelId: "chat-4" }],
    },
  });

  const providers = pluginProviders(cwd, { force: true });
  assert.equal(providers.length, 1);
  assert.equal(providers[0].id, "corp");
  assert.equal(providers[0].pluginId, "corp-llm");

  const models = pluginModels(cwd, { force: true });
  assert.equal(models.length, 1);
  assert.equal(models[0].providerId, "corp");
  assert.equal(models[0].apiModelId, "chat-4");
  assert.equal(models[0].pluginId, "corp-llm");

  // User rows win on id collision — the plugin can only add new rows.
  const merged = mergePluginContributions(
    [{ id: "corp", baseUrl: "https://user.example/v1" }],
    providers
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].baseUrl, "https://user.example/v1");
  assert.equal(merged[0].pluginId, undefined);
  const withNew = mergePluginContributions(
    [{ id: "default", baseUrl: "https://user.example/v1" }],
    providers
  );
  assert.deepEqual(
    withNew.map((r) => r.id),
    ["default", "corp"]
  );

  // Disabling the plugin removes its provider and models everywhere.
  setPluginEnabled("corp-llm", false);
  assert.equal(pluginProviders(cwd, { force: true }).length, 0);
  assert.equal(pluginModels(cwd, { force: true }).length, 0);

  setPluginEnabled("corp-llm", true);
  assert.equal(pluginProviders(cwd, { force: true }).length, 1);
  assert.equal(pluginModels(cwd, { force: true }).length, 1);
});

test("plugins with manifest errors contribute no providers or models", () => {
  const cwd = setup();
  writePlugin(workspacePluginsRoot(cwd), "bad-llm", {
    name: "bad-llm",
    contributes: {
      providers: [{ id: "p" }], // no baseUrl → manifest error
      models: [{ id: "m" }],
    },
  });
  const bad = findHarborPlugin(cwd, "bad-llm", { force: true });
  assert.ok(bad.errors.length > 0);
  assert.equal(pluginProviders(cwd, { force: true }).length, 0);
  assert.equal(pluginModels(cwd, { force: true }).length, 0);
});

test("parsePluginManifest validates hooks, tools and settings", () => {
  const ok = parsePluginManifest({
    name: "acme-ext",
    contributes: {
      hooks: [
        {
          id: "guard",
          event: "beforeTool",
          when: { tools: ["bash"] },
          actions: [{ type: "block", reason: "no" }],
        },
        {
          id: "note",
          event: "turnStart",
          actions: [{ type: "notify", message: "hi" }],
        },
      ],
      tools: [
        {
          name: "deploy_status",
          description: "d",
          run: { command: "echo" },
          args: ["$target"],
        },
      ],
      settings: {
        fields: [
          { id: "api_token", type: "text", secret: true },
          { id: "retries", type: "number", default: 3 },
          { id: "mode", type: "select", options: ["fast", "safe"] },
        ],
      },
    },
  });
  assert.deepEqual(ok.errors, []);
  const hooks = ok.manifest.contributes.hooks;
  assert.equal(hooks.length, 2);
  assert.equal(hooks[0].event, "beforeTool");
  assert.deepEqual(hooks[0].when.tools, ["bash"]);
  assert.equal(hooks[0].actions[0].type, "block");
  const tool = ok.manifest.contributes.tools[0];
  assert.equal(tool.run.kind, "command");
  assert.equal(tool.run.command, "echo");
  assert.deepEqual(tool.args, ["$target"]);
  const fields = ok.manifest.contributes.settings.fields;
  assert.equal(fields[0].secret, true);
  assert.equal(fields[1].default, 3);
  assert.deepEqual(fields[2].options, ["fast", "safe"]);

  // Bad event, shadowed tool name, bad settings id, unknown action.
  const bad = parsePluginManifest({
    name: "bad-ext",
    contributes: {
      hooks: [{ id: "h", event: "onFire", actions: [{ type: "notify", message: "x" }] }],
      tools: [{ id: "t", name: "read", description: "d", run: { command: "x" } }],
      settings: { fields: [{ id: "Token", type: "text" }] },
    },
  });
  assert.ok(bad.errors.some((e) => e.includes("event")));
  assert.ok(bad.errors.some((e) => e.includes("shadows a built-in")));
  assert.ok(bad.errors.some((e) => e.includes("\"id\" must match")));

  const dupHook = parsePluginManifest({
    name: "dup-hook",
    contributes: {
      hooks: [
        { id: "h", event: "turnEnd", actions: [{ type: "notify", message: "a" }] },
        { id: "h", event: "turnEnd", actions: [{ type: "notify", message: "b" }] },
      ],
    },
  });
  assert.ok(dupHook.errors.some((e) => e.includes("duplicate id")));

  const badAction = parsePluginManifest({
    name: "bad-action",
    contributes: {
      hooks: [{ id: "h", event: "beforeTool", actions: [{ type: "exec" }] }],
    },
  });
  assert.ok(badAction.errors.some((e) => e.includes("unknown action type")));

  const noReason = parsePluginManifest({
    name: "no-reason",
    contributes: {
      hooks: [{ id: "h", event: "beforeTool", actions: [{ type: "block" }] }],
    },
  });
  assert.ok(noReason.errors.some((e) => e.includes("block needs")));

  const reserved = parsePluginManifest({
    name: "reserved-tool",
    contributes: {
      tools: [{ name: "plugin__x", description: "d", run: { command: "x" } }],
    },
  });
  assert.ok(reserved.errors.some((e) => e.includes("reserved")));
});

test("plugin hooks: when-filter matching and template substitution", () => {
  const toolsWhen = {
    id: "h1",
    event: "beforeTool",
    when: { tools: ["bash", "edit_*"] },
    actions: [],
  };
  assert.equal(matchPluginHookWhen(toolsWhen, "bash", {}), true);
  assert.equal(matchPluginHookWhen(toolsWhen, "edit_write", {}), true);
  assert.equal(matchPluginHookWhen(toolsWhen, "read", {}), false);
  const inputWhen = {
    id: "h2",
    event: "beforeTool",
    when: { inputMatches: "force" },
    actions: [],
  };
  assert.equal(matchPluginHookWhen(inputWhen, "bash", { cmd: "push --force" }), true);
  assert.equal(matchPluginHookWhen(inputWhen, "bash", { cmd: "git pull" }), false);
  assert.equal(
    matchPluginHookWhen({ id: "h", event: "turnEnd", actions: [] }, "anything", null),
    true
  );

  writePluginSettings("acme-ext", { retries: 3, api_token: "hunter2" });
  assert.equal(
    substitutePluginTemplate("r=$settings.retries", "acme-ext", {}),
    "r=3"
  );
  assert.equal(
    substitutePluginTemplate("t=$settings.api_token", "acme-ext", {}),
    "t=hunter2"
  );
  assert.equal(
    substitutePluginTemplate("f=$target/$other", "acme-ext", { target: "prod" }),
    "f=prod/$other"
  );
  assert.equal(
    substitutePluginTemplate("e=${HOME}", "acme-ext", {}),
    `e=${process.env.HOME}`
  );

  resetPluginPromptBuffers();
  assert.deepEqual(peekPluginAppendPrompts(), []);
});

test("plugin settings store merges and payload masks secrets with defaults", () => {
  const cwd = setup();
  writePluginSettings("cfg", { api_token: "hunter2", retries: 7 });
  writePluginSettings("cfg", { retries: 9 });
  const saved = readPluginSettings("cfg");
  assert.equal(saved.api_token, "hunter2");
  assert.equal(saved.retries, 9);

  writePlugin(globalPluginsRoot(), "cfg", {
    name: "cfg",
    version: "1.0.0",
    contributes: {
      settings: {
        fields: [
          { id: "api_token", type: "text", secret: true },
          { id: "retries", type: "number", default: 3 },
          { id: "verbose", type: "toggle", default: false },
          { id: "mode", type: "select", options: ["fast", "safe"], default: "fast" },
        ],
      },
    },
  });
  const entry = buildPluginsListPayload(cwd).plugins.find((p) => p.name === "cfg");
  assert.ok(entry.settings);
  assert.equal(entry.settings.values.api_token, SECRET_SETTINGS_MASK);
  assert.equal(entry.settings.values.retries, 9);
  assert.equal(entry.settings.values.verbose, false);
  assert.equal(entry.settings.values.mode, "fast");
  const tokenField = entry.settings.fields.find((f) => f.id === "api_token");
  assert.equal(tokenField.secret, true);
  assert.equal(tokenField.default, undefined);
});

test("a user row on a plugin-declared Keycloak gateway inherits its auth", () => {
  const { manifest } = parsePluginManifest({
    name: "gennadiy-provider",
    version: "0.1.0",
    contributes: {
      providers: [
        {
          id: "gennadiy",
          baseUrl: "https://llm.corp.local/gennadiy/v1",
          auth: {
            kind: "keycloak-cli",
            keycloak: {
              url: "https://sso.corp.local",
              realm: "common",
              clientId: "gennadiy-df",
            },
          },
        },
      ],
    },
  });
  const pluginRows = manifest.contributes.providers;
  const rows = inheritPluginAuth(
    [
      // Hand-made row: own id, pasted token, no auth — used to die with a 401
      // after the access token expired, because nothing refreshed it.
      {
        id: "гена",
        baseUrl: "https://llm.corp.local/gennadiy/v1",
        apiKey: "pasted",
      },
      { id: "other", baseUrl: "https://api.other/v1" },
      // Same host but another gateway path — must not inherit.
      {
        id: "other-path",
        baseUrl: "https://llm.corp.local/other/v1",
        apiKey: "plain",
      },
      // A nested path under the declared gateway still belongs to it.
      {
        id: "nested",
        baseUrl: "https://llm.corp.local/gennadiy/v1/extra",
        apiKey: "pasted-2",
      },
      // A user row that shadows the plugin id (same id) inherits as well.
      {
        id: "gennadiy",
        baseUrl: "https://llm.corp.local/gennadiy/v1",
        apiKey: "shadow",
      },
      // An explicit auth declaration is never overwritten.
      {
        id: "own",
        baseUrl: "https://llm.corp.local/gennadiy/v1",
        auth: { kind: "api-key" },
      },
      // Alias host / another path but the plugin's provider id — the identity
      // rule inherits auth (the old hostname probe used to match these).
      {
        id: "gennadiy",
        baseUrl: "https://gennadiy-alias.corp.local/openai/v1",
        apiKey: "alias",
      },
      // Foreign id AND a foreign gateway — the plugin token must not leak.
      {
        id: "stranger",
        baseUrl: "https://evil.example/v1",
        apiKey: "mine",
      },
      // US-2 / hint tier: the old `isGennadiyProvider` criteria — the plugin
      // provider id as a word in id/name/baseUrl, even on a foreign URL.
      {
        id: "мой gennadiy ручной",
        baseUrl: "https://llm2.corp.local/v1",
        apiKey: "hint-id",
      },
      {
        id: "handmade",
        name: "Gennadiy VIP",
        baseUrl: "https://llm2.corp.local/v2",
        apiKey: "hint-name",
      },
      // Alias host + foreign id — the hint in the URL is the alias signal.
      {
        id: "alias-foreign-id",
        baseUrl: "https://gennadiy-alias.corp.local/openai/v1",
        apiKey: "hint-url",
      },
      // A word fragment is not the provider id — no inheritance.
      {
        id: "notgennadiy",
        baseUrl: "https://plain.example/v1",
        apiKey: "fragment",
      },
    ],
    pluginRows
  );
  assert.equal(rows[0].auth?.kind, "keycloak-cli");
  assert.equal(rows[0].apiKey, "pasted");
  assert.equal(rows[1].auth, undefined);
  assert.equal(rows[2].auth, undefined);
  assert.equal(rows[3].auth?.kind, "keycloak-cli");
  assert.equal(rows[4].auth?.kind, "keycloak-cli");
  assert.equal(rows[4].apiKey, "shadow");
  assert.equal(rows[5].auth?.kind, "api-key");
  assert.equal(rows[6].auth?.kind, "keycloak-cli");
  assert.equal(rows[6].apiKey, "alias");
  assert.equal(rows[7].auth, undefined);
  assert.equal(rows[8].auth?.kind, "keycloak-cli");
  assert.equal(rows[8].apiKey, "hint-id");
  assert.equal(rows[9].auth?.kind, "keycloak-cli");
  assert.equal(rows[9].apiKey, "hint-name");
  assert.equal(rows[10].auth?.kind, "keycloak-cli");
  assert.equal(rows[10].apiKey, "hint-url");
  assert.equal(rows[11].auth, undefined);
});

test("legacy keycloak-cli rows are routed to plugin command scripts (old-distro bridge)", () => {
  // Old corporate installs declare `auth.kind: "keycloak-cli"` (+ `auth.keycloak`)
  // in user settings. The host runs no Keycloak store/refresh itself any more:
  // `inheritPluginAuth` hands those rows the plugin's `command` scripts, which
  // read the same CLI token store — so an already signed-in session keeps
  // working without a re-login (docs/plugins.md → «Мост старой дистрибуции»).
  const { manifest } = parsePluginManifest({
    name: "gennadiy-provider",
    version: "0.1.0",
    contributes: {
      providers: [
        {
          id: "gennadiy",
          baseUrl: "https://llm.corp.local/gennadiy/v1",
          auth: {
            kind: "command",
            command: { exec: "auth.mjs", loginCommand: "login.mjs" },
          },
        },
      ],
    },
  });
  const pluginRows = manifest.contributes.providers;
  const rows = inheritPluginAuth(
    [
      // The literal old-distro row: own id, own SSO block, stale pasted key.
      {
        id: "corp",
        baseUrl: "https://llm.corp.local/gennadiy/v1",
        apiKey: "stale-pasted",
        auth: {
          kind: "keycloak-cli",
          keycloak: {
            url: "https://sso.corp.local",
            realm: "common",
            clientId: "gennadiy-df",
          },
        },
      },
      // Shadowing the plugin provider id — identity match.
      {
        id: "gennadiy",
        baseUrl: "https://alias.corp.local/openai/v1",
        auth: { kind: "keycloak-cli", keycloak: { url: "https://sso.corp.local" } },
      },
      // A row with its own non-legacy auth is never overwritten.
      {
        id: "own",
        baseUrl: "https://llm.corp.local/gennadiy/v1",
        auth: { kind: "command", command: { exec: "own.mjs" } },
      },
      // Legacy row on a foreign gateway — no plugin match, left untouched
      // (its 401 recovery points at the provider plugin).
      {
        id: "custom",
        baseUrl: "https://other.example/v1",
        auth: {
          kind: "keycloak-cli",
          keycloak: { url: "https://sso.other", realm: "r", clientId: "c" },
        },
      },
    ],
    pluginRows
  );
  assert.equal(rows[0].auth?.kind, "command");
  assert.equal(rows[0].auth?.command?.exec, "auth.mjs");
  assert.equal(rows[0].auth?.command?.loginCommand, "login.mjs");
  assert.equal(rows[0].apiKey, "stale-pasted", "user fields stay user-owned");
  assert.equal(rows[1].auth?.kind, "command");
  assert.equal(rows[2].auth?.kind, "command");
  assert.equal(rows[2].auth?.command?.exec, "own.mjs");
  assert.equal(rows[3].auth?.kind, "keycloak-cli");
  assert.equal(rows[3].auth?.keycloak?.url, "https://sso.other");
});

test("providers[].auth (command) is validated and its script resolved inside the plugin", () => {
  const cwd = setup();
  const dir = writePlugin(
    globalPluginsRoot(),
    "cmd-auth",
    {
      name: "cmd-auth",
      version: "0.1.0",
      contributes: {
        providers: [
          {
            id: "gw",
            baseUrl: "https://gw.corp.local/v1",
            auth: {
              kind: "command",
              command: {
                exec: "auth.mjs",
                loginCommand: "login.mjs",
                timeoutMs: 15000,
                env: ["GW_SECRET"],
              },
            },
          },
        ],
      },
    },
    { "auth.mjs": "process.stdout.write('{}');\n", "login.mjs": "" }
  );
  const raw = JSON.parse(
    fs.readFileSync(path.join(dir, "harbor-plugin.json"), "utf8")
  );
  const { manifest, errors } = parsePluginManifest(raw);
  assert.deepEqual(errors, []);
  assert.deepEqual(manifest.contributes.providers[0].auth, {
    kind: "command",
    command: {
      exec: "auth.mjs",
      loginCommand: "login.mjs",
      timeoutMs: 15000,
      env: ["GW_SECRET"],
    },
  });

  // The loader makes the paths absolute and keeps them inside the plugin.
  const loaded = listHarborPlugins(cwd, { force: true }).find(
    (p) => p.name === "cmd-auth"
  );
  assert.deepEqual(loaded.errors, []);
  assert.equal(
    loaded.contributions.providers[0].auth.command.exec,
    path.join(dir, "auth.mjs")
  );
  assert.equal(
    loaded.contributions.providers[0].auth.command.loginCommand,
    path.join(dir, "login.mjs")
  );
});

test("providers[].auth (command) supports statusCommand and localized loginLabel", () => {
  const cwd = setup();
  const dir = writePlugin(
    globalPluginsRoot(),
    "status-auth",
    {
      name: "status-auth",
      version: "0.1.0",
      contributes: {
        providers: [
          {
            id: "gw",
            baseUrl: "https://gw.corp.local/v1",
            auth: {
              kind: "command",
              command: {
                exec: "auth.mjs",
                loginCommand: "login.mjs",
                statusCommand: "status.mjs",
                loginLabel: { ru: "Войти через SSO", en: "Sign in with SSO" },
              },
            },
          },
        ],
      },
    },
    {
      "auth.mjs": "process.stdout.write('{}');\n",
      "login.mjs": "",
      "status.mjs": "process.stdout.write('{\"signedIn\":false}');\n",
    }
  );
  const loaded = listHarborPlugins(cwd, { force: true }).find(
    (p) => p.name === "status-auth"
  );
  assert.deepEqual(loaded.errors, []);
  const command = loaded.contributions.providers[0].auth.command;
  assert.equal(command.exec, path.join(dir, "auth.mjs"));
  assert.equal(command.loginCommand, path.join(dir, "login.mjs"));
  assert.equal(command.statusCommand, path.join(dir, "status.mjs"));
  assert.deepEqual(command.loginLabel, {
    ru: "Войти через SSO",
    en: "Sign in with SSO",
  });

  for (const badAuth of [
    {
      kind: "command",
      command: { exec: "auth.mjs", statusCommand: "../status.mjs" },
    },
    {
      kind: "command",
      command: { exec: "auth.mjs", statusCommand: "/etc/passwd" },
    },
    {
      kind: "command",
      command: { exec: "auth.mjs", loginLabel: "Sign in" },
    },
    {
      kind: "command",
      command: { exec: "auth.mjs", loginLabel: { ru: "" } },
    },
  ]) {
    const parsed = parsePluginManifest({
      name: "x",
      contributes: {
        providers: [{ id: "p", baseUrl: "https://a", auth: badAuth }],
      },
    });
    assert.ok(parsed.errors.length > 0, JSON.stringify(badAuth));
  }
});

test("providers[].auth (command) rejects escaping or missing scripts", () => {
  const bad = [
    { kind: "command", command: { exec: "/etc/passwd" } },
    { kind: "command", command: { exec: "../auth.mjs" } },
    { kind: "command", command: { loginCommand: "auth.mjs" } },
    { kind: "command", command: { exec: "auth.mjs", timeoutMs: 10 } },
    { kind: "command", command: { exec: "auth.mjs", timeoutMs: 999999 } },
    { kind: "command", command: { exec: "auth.mjs", env: "GW_SECRET" } },
    { kind: "command", command: { exec: "auth.mjs", env: ["not a name"] } },
  ];
  for (const auth of bad) {
    const parsed = parsePluginManifest({
      name: "x",
      contributes: {
        providers: [{ id: "p", baseUrl: "https://a", auth }],
      },
    });
    assert.ok(parsed.errors.length > 0, JSON.stringify(auth));
  }

  // A declared script that is not on disk disables the plugin with a clear
  // error instead of exposing a provider that only fails with 401.
  const cwd = setup();
  writePlugin(globalPluginsRoot(), "cmd-missing", {
    name: "cmd-missing",
    version: "0.1.0",
    contributes: {
      providers: [
        {
          id: "gw",
          baseUrl: "https://gw.corp.local/v1",
          auth: { kind: "command", command: { exec: "nope.mjs" } },
        },
      ],
    },
  });
  const loaded = listHarborPlugins(cwd, { force: true }).find(
    (p) => p.name === "cmd-missing"
  );
  assert.ok(
    loaded.errors.some((e) => e.includes("nope.mjs")),
    JSON.stringify(loaded.errors)
  );

  // A declared status script must exist on disk too.
  writePlugin(
    globalPluginsRoot(),
    "status-missing",
    {
      name: "status-missing",
      version: "0.1.0",
      contributes: {
        providers: [
          {
            id: "gw",
            baseUrl: "https://gw.corp.local/v1",
            auth: {
              kind: "command",
              command: { exec: "auth.mjs", statusCommand: "missing-status.mjs" },
            },
          },
        ],
      },
    },
    { "auth.mjs": "process.stdout.write('{}');\n" }
  );
  const statusLoaded = listHarborPlugins(cwd, { force: true }).find(
    (p) => p.name === "status-missing"
  );
  // FR-PLG-01: a declared but missing *optional* script degrades softly —
  // the plugin stays enabled (only `exec` is fatal).
  assert.deepEqual(statusLoaded.errors, [], JSON.stringify(statusLoaded.errors));
});

// FR-PLG-01: missing optional auth scripts drop the feature (no sign-in
// button, `signedIn: null`), they never disable the whole plugin.
test("optional auth scripts missing on disk degrade softly", () => {
  const cwd = setup();
  writePlugin(
    globalPluginsRoot(),
    "opt-scripts",
    {
      name: "opt-scripts",
      version: "0.1.0",
      contributes: {
        providers: [
          {
            id: "opt",
            baseUrl: "https://opt.corp.local/v1",
            auth: {
              kind: "command",
              command: {
                exec: "auth.mjs",
                loginCommand: "missing-login.mjs",
                statusCommand: "missing-status.mjs",
              },
            },
          },
        ],
      },
    },
    { "auth.mjs": "process.stdout.write('{}');\n" }
  );
  const rows = pluginProviders(cwd, { force: true });
  assert.equal(
    rows.length,
    1,
    "a missing optional script must not disable the plugin"
  );
  assert.ok(rows[0].auth?.command?.exec, "the required exec stays");
  assert.equal(rows[0].auth?.command?.loginCommand, undefined);
  assert.equal(rows[0].auth?.command?.statusCommand, undefined);
});

// FR-PLG-02: the provisioned settings file is written atomically (tmp +
// rename) and a fresh file is private (`0600`), like every other writer.
test("provisionPluginSettingsFile writes atomically with 0600", () => {
  const cwd = setup();
  writePlugin(
    globalPluginsRoot(),
    "prov-atomic",
    {
      name: "prov-atomic",
      version: "0.1.0",
      contributes: {
        providers: [
          {
            id: "prov",
            name: "Prov",
            baseUrl: "https://prov.corp.local/v1",
            provisionSettings: true,
          },
        ],
      },
    },
    { "auth.mjs": "process.stdout.write('{}');\n" }
  );
  const settingsPath = path.join(cwd, "settings.json");
  const renamed = [];
  const originalRename = fs.renameSync;
  fs.renameSync = (...args) => {
    renamed.push(String(args[0]));
    return originalRename.apply(fs, args);
  };
  try {
    assert.equal(provisionPluginSettingsFile(settingsPath, cwd), true);
  } finally {
    fs.renameSync = originalRename;
  }
  assert.ok(
    renamed.length >= 1,
    "the settings file must be written via tmp+rename"
  );
  assert.equal(
    fs.statSync(settingsPath).mode & 0o777,
    0o600,
    "a fresh settings.json must not be group/world readable"
  );
});

test("mergePluginModelContributions drops stale saved copies with wrong provider", () => {
  const pluginRows = [
    { id: "davinci/deepseek-v4.1-flash", providerId: "davinci", pluginId: "davinci-provider" },
    { id: "davinci/qwen3.8-27b", providerId: "davinci", pluginId: "davinci-provider" },
  ];
  const merged = mergePluginModelContributions(
    [
      // Stale copy saved by old Settings with providerId default — must not
      // hide the plugin model.
      { id: "davinci/deepseek-v4.1-flash", providerId: "default" },
      // Same-provider user row still wins (explicit override).
      { id: "davinci/qwen3.8-27b", providerId: "davinci", label: "My Qwen" },
      { id: "default-chat", providerId: "default" },
    ],
    pluginRows
  );
  assert.equal(merged.length, 3);
  const deepseek = merged.find((m) => m.id === "davinci/deepseek-v4.1-flash");
  assert.equal(deepseek.providerId, "davinci");
  assert.equal(deepseek.pluginId, "davinci-provider");
  const qwen = merged.find((m) => m.id === "davinci/qwen3.8-27b");
  assert.equal(qwen.label, "My Qwen");
  assert.equal(qwen.pluginId, undefined);
  assert.ok(merged.some((m) => m.id === "default-chat"));
});


test("provisionPluginSettings writes provider+models with the plugin unique id", () => {
  const providerRows = [
    {
      id: "davinci",
      name: "Davinci",
      baseUrl: "https://llm.example/v1",
      protocol: "openai-compatible",
      provisionSettings: true,
    },
  ];
  const modelRows = [
    {
      id: "davinci/deepseek",
      label: "DeepSeek",
      providerId: "davinci",
      apiModelId: "deepseek",
      contextWindow: 1000,
      maxOutputTokens: 500,
      supportsVision: true,
    },
    {
      id: "davinci/new-model",
      label: "New",
      providerId: "davinci",
    },
  ];
  const result = provisionPluginSettings(
    [{ id: "default", baseUrl: "https://default.example/v1", apiKey: "keep" }],
    [
      // Stale copy previously attached to default — re-pointed at davinci.
      { id: "davinci/deepseek", providerId: "default", enabled: false, favorite: true },
    ],
    providerRows,
    modelRows
  );
  assert.equal(result.changed, true);
  assert.equal(result.providers.length, 2);
  const davinciProvider = result.providers.find((p) => p.id === "davinci");
  assert.equal(davinciProvider.baseUrl, "https://llm.example/v1");
  assert.equal(davinciProvider.name, "Davinci");
  const stale = result.models.find((m) => m.id === "davinci/deepseek");
  assert.equal(stale.providerId, "davinci");
  assert.equal(stale.enabled, false);
  assert.equal(stale.favorite, true);
  assert.ok(result.models.some((m) => m.id === "davinci/new-model" && m.providerId === "davinci"));

  // Second run is a no-op.
  const again = provisionPluginSettings(
    result.providers,
    result.models,
    providerRows,
    modelRows
  );
  assert.equal(again.changed, false);
});
