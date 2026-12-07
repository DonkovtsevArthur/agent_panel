const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Isolate the plugin store: os.homedir() reads $HOME on POSIX (USERPROFILE on
// Windows), so the loader/installer never touch the developer's real ~/.harbor.
const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-plugins-home-"));
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;

const {
  parsePluginManifest,
  normalizePluginMcpServer,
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
