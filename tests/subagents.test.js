const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// Configurable `vscode` stub: tests mutate `settings` to drive getConfig().
const settings = {};
const vscodeStub = {
  env: { language: "en" },
  workspace: {
    getConfiguration: () => ({
      get: (key) => settings[key],
      inspect: () => undefined,
    }),
    workspaceFolders: undefined,
  },
  window: {},
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "vscode") {
    return vscodeStub;
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { getConfig } = require("../out/config.js");
const {
  harborSubagentsRulesForLanguage,
  appendSubagentsRuntimeNudge,
} = require("../out/i18n.js");
const {
  harborToolApprovalGroup,
  isToolAutoApproved,
  harborToolPolicies,
} = require("../out/toolApproval.js");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function withSettings(values, fn) {
  const keys = Object.keys(values);
  for (const k of keys) settings[k] = values[k];
  try {
    return fn();
  } finally {
    for (const k of keys) delete settings[k];
  }
}

test("subagents: enabled by default in package.json and getConfig", () => {
  const pkg = JSON.parse(read("package.json"));
  const prop =
    pkg.contributes.configuration.properties?.["agentPanel.subagents.enabled"] ??
    [].concat(pkg.contributes.configuration)
      .map((c) => c.properties?.["agentPanel.subagents.enabled"])
      .find(Boolean);
  assert.ok(prop, "agentPanel.subagents.enabled must be contributed");
  assert.equal(prop.default, true);
  assert.equal(getConfig().subagents.enabled, true);
  withSettings({ "subagents.enabled": false }, () => {
    assert.equal(getConfig().subagents.enabled, false);
  });
});

test("subagents: rules mention spawn_agent in ru and en", () => {
  for (const lang of ["ru", "en"]) {
    const rules = harborSubagentsRulesForLanguage(lang);
    assert.match(rules, /spawn_agent/);
  }
});

test("subagents: runtime nudge only when enabled", () => {
  assert.equal(appendSubagentsRuntimeNudge("hi", false, "en"), "hi");
  const on = appendSubagentsRuntimeNudge("hi", true, "en");
  assert.ok(on.startsWith("hi\n\n"));
  assert.match(on, /spawn_agent/);
  assert.match(appendSubagentsRuntimeNudge("", true, "ru"), /spawn_agent/);
});

test("subagents: spawn_agent uses the subagents approval group", () => {
  assert.equal(harborToolApprovalGroup("spawn_agent"), "subagents");
  // master on, no override → auto
  assert.equal(isToolAutoApproved("spawn_agent"), true);
  // explicit override wins over master
  withSettings({ "tools.approvals": { subagents: false } }, () => {
    assert.equal(isToolAutoApproved("spawn_agent"), false);
    assert.deepEqual(harborToolPolicies().spawn_agent, {
      enabled: true,
      autoApprove: false,
    });
  });
  withSettings(
    { "tools.autoApprove": false, "tools.approvals": { subagents: true } },
    () => {
      assert.equal(isToolAutoApproved("spawn_agent"), true);
      assert.equal(isToolAutoApproved("run_commands"), false);
    }
  );
});

test("subagents: the Pi runner wires the setting into the turn", () => {
  const src = read("src/runtime/piTurnRunner.ts");
  assert.match(src, /const enableSpawnAgent = subagentSpawnEnabled\(\{/);
  assert.match(src, /enableSpawnAgent\s*\n?\s*\?\s*harborSubagentsRulesForLanguage\(lang,\s*\{/);
  assert.match(src, /maxDepth: subagentMaxDepth/);
  const prompt = read("src/piTurnPrompt.ts");
  assert.match(prompt, /appendSubagentsRuntimeNudge\(/);
});

test("subagents: the Pi runner registers spawn_agent with a depth cap", () => {
  const src = read("src/runtime/piTurnRunner.ts");
  assert.match(src, /TOOL_SPAWN_AGENT\s*=\s*["']spawn_agent["']/);
  assert.match(src, /const spawnAgentEnabled = subagentSpawnEnabled\(\{/);
  assert.match(src, /maxDepth: config\.subagents\?\.maxDepth \?\? 1/);
});

test("subagents: depth setting changes the rules payload (session fingerprint)", () => {
  for (const lang of ["ru", "en"]) {
    const depth1 = harborSubagentsRulesForLanguage(lang, {
      maxDepth: 1,
      spawnDepth: 0,
    });
    const depth2 = harborSubagentsRulesForLanguage(lang, {
      maxDepth: 2,
      spawnDepth: 0,
    });
    assert.notEqual(depth1, depth2, lang);
    assert.match(depth1, /maxDepth/);
    assert.match(depth2, /maxDepth/);
    // Child at level 1 gets the rule only with maxDepth 2.
    const child1 = harborSubagentsRulesForLanguage(lang, {
      maxDepth: 2,
      spawnDepth: 1,
    });
    assert.match(child1, /1/);
    assert.match(child1, /2/);
  }
});

test("subagents: limit settings are contributed with defaults and clamps", () => {
  const pkg = JSON.parse(read("package.json"));
  const props = [].concat(pkg.contributes.configuration).reduce(
    (acc, c) => ({ ...acc, ...(c.properties || {}) }),
    {}
  );
  const expected = {
    "agentPanel.subagents.maxConcurrent": { default: 4, minimum: 1, maximum: 16 },
    "agentPanel.subagents.timeoutMs": { default: 0, minimum: 0, maximum: 3600000 },
    "agentPanel.subagents.maxResultChars": { default: 16000, minimum: 1000, maximum: 200000 },
    "agentPanel.subagents.maxDepth": { default: 1, minimum: 1, maximum: 2 },
  };
  for (const [key, spec] of Object.entries(expected)) {
    const prop = props[key];
    assert.ok(prop, `${key} must be contributed`);
    assert.equal(prop.type, "number");
    assert.equal(prop.default, spec.default, key);
    assert.equal(prop.minimum, spec.minimum, key);
    assert.equal(prop.maximum, spec.maximum, key);
  }
});

test("subagents: getConfig returns defaults and clamps limit settings", () => {
  const defaults = getConfig().subagents;
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.maxConcurrent, 4);
  assert.equal(defaults.timeoutMs, 0);
  assert.equal(defaults.maxResultChars, 16000);
  assert.equal(defaults.maxDepth, 1);

  withSettings(
    {
      "subagents.maxConcurrent": 99,
      "subagents.timeoutMs": -5,
      "subagents.maxResultChars": 10,
      "subagents.maxDepth": 9,
    },
    () => {
      const clamped = getConfig().subagents;
      assert.equal(clamped.maxConcurrent, 16);
      assert.equal(clamped.timeoutMs, 0);
      assert.equal(clamped.maxResultChars, 1000);
      assert.equal(clamped.maxDepth, 2);
    }
  );

  withSettings(
    {
      "subagents.maxConcurrent": "nope",
      "subagents.timeoutMs": "bad",
      "subagents.maxResultChars": null,
      "subagents.maxDepth": undefined,
    },
    () => {
      const fallback = getConfig().subagents;
      assert.equal(fallback.maxConcurrent, 4);
      assert.equal(fallback.timeoutMs, 0);
      assert.equal(fallback.maxResultChars, 16000);
      assert.equal(fallback.maxDepth, 1);
    }
  );
});

test("subagents: settings payload and VS Code saveSettings wire the limit keys", () => {
  const { buildHarborSettingsPayloadCore } = require("../out/settingsPayload.js");
  withSettings(
    {
      "subagents.maxConcurrent": 2,
      "subagents.timeoutMs": 500,
      "subagents.maxResultChars": 20000,
      "subagents.maxDepth": 2,
    },
    () => {
      const payload = buildHarborSettingsPayloadCore(getConfig());
      assert.equal(payload.subagentsMaxConcurrent, 2);
      assert.equal(payload.subagentsTimeoutMs, 500);
      assert.equal(payload.subagentsMaxResultChars, 20000);
      assert.equal(payload.subagentsMaxDepth, 2);
    }
  );
  const provider = read("src/agentPanelProvider.ts");
  for (const key of [
    "subagents.maxConcurrent",
    "subagents.timeoutMs",
    "subagents.maxResultChars",
    "subagents.maxDepth",
  ]) {
    assert.ok(provider.includes(`"${key}"`), `${key} must be saved by VS Code host`);
  }
  const stub = read("src/vscodeHeadlessStub.ts");
  assert.match(stub, /"subagents\.maxConcurrent":\s*\["subagentsMaxConcurrent"\]/);
  assert.match(stub, /"subagents\.timeoutMs":\s*\["subagentsTimeoutMs"\]/);
  assert.match(stub, /"subagents\.maxResultChars":\s*\["subagentsMaxResultChars"\]/);
  assert.match(stub, /"subagents\.maxDepth":\s*\["subagentsMaxDepth"\]/);
});
