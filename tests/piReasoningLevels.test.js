const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { toPiThinkingLevel } = require(path.join(OUT, "reasoningEffort.js"));
const { modelsForProvider, piProviderCompat } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));

const {
  resolveModelReasoningEffort,
  resolveReasoningEffortForRun,
} = require(path.join(OUT, "config.js"));

test("Harbor reasoning levels map onto Pi thinking levels", () => {
  assert.equal(toPiThinkingLevel("none"), "off");
  assert.equal(toPiThinkingLevel("low"), "low");
  assert.equal(toPiThinkingLevel("medium"), "medium");
  assert.equal(toPiThinkingLevel("high"), "high");
  assert.equal(toPiThinkingLevel("xhigh"), "xhigh");
});

test("UI aliases map like the legacy host", () => {
  assert.equal(toPiThinkingLevel("off"), "off", "«Off» в UI — это none");
  assert.equal(toPiThinkingLevel("max"), "xhigh");
  assert.equal(toPiThinkingLevel("extra-high"), "xhigh");
  assert.equal(toPiThinkingLevel(undefined), undefined);
  assert.equal(toPiThinkingLevel(""), undefined);
  assert.equal(toPiThinkingLevel("что-то новое"), undefined);
});

test("reasoning models declare reasoning and the `off → none` wire value", () => {
  const models = modelsForProvider(
    { id: "default" },
    [
      {
        id: "deepseek-v4.1-flash",
        providerId: "default",
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
      },
    ],
    128_000
  );
  assert.equal(models.length, 1);
  assert.equal(models[0].reasoning, true);
  assert.deepEqual(models[0].thinkingLevelMap, { off: "none" });
  assert.equal(models[0].contextWindow, 1_048_576);
});

test("models without reasoning support stay silent about thinking", () => {
  const models = modelsForProvider(
    { id: "default" },
    [
      {
        id: "some-plain-chat-model",
        providerId: "default",
        contextWindow: 0,
        maxOutputTokens: 0,
      },
    ],
    128_000
  );
  assert.equal(models[0].reasoning, false);
  assert.equal(models[0].thinkingLevelMap, undefined);
  assert.equal(models[0].contextWindow, 128_000, "fallback контекста");
});

test("provider compat says the gateway accepts reasoning_effort", () => {
  assert.deepEqual(piProviderCompat(undefined, [{ reasoning: true }]), {
    supportsReasoningEffort: true,
  });
  assert.deepEqual(piProviderCompat(undefined, [{ reasoning: false }]), {});
  assert.deepEqual(
    piProviderCompat({ cacheControlFormat: "anthropic" }, [{ reasoning: true }]),
    { cacheControlFormat: "anthropic", supportsReasoningEffort: true }
  );
});

test("effort priority: UI choice > model setting > global > capability > medium", () => {
  const install = (settings) =>
    stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings });

  // Без настроек действует default capability модели (medium).
  install({});
  assert.equal(resolveModelReasoningEffort("claude-sonnet-4-5"), "medium");

  // Глобальная настройка перекрывает capability default.
  install({ reasoningEffort: "low" });
  assert.equal(resolveModelReasoningEffort("claude-sonnet-4-5"), "low");

  // Явный уровень модели в Settings главнее глобальной настройки.
  install({
    reasoningEffort: "low",
    models: [{ id: "claude-sonnet-4-5", reasoningEffort: "xhigh" }],
  });
  assert.equal(resolveModelReasoningEffort("claude-sonnet-4-5"), "xhigh");
  // Выбор в UI хода (preferred) главнее всего.
  assert.equal(resolveReasoningEffortForRun("claude-sonnet-4-5", "high"), "high");
  assert.equal(resolveReasoningEffortForRun("claude-sonnet-4-5"), "xhigh");

  // Глобальная настройка не включает reasoning моделям без capability.
  install({ reasoningEffort: "low" });
  assert.equal(resolveModelReasoningEffort("gpt-4.1"), undefined);
  install({});
});

test("DeepSeek: default medium clamps to high (gateway rejects medium)", () => {
  stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings: {} });
  assert.equal(resolveModelReasoningEffort("deepseek-v4.1-flash"), "high");
  assert.equal(resolveReasoningEffortForRun("deepseek-v4.1-flash"), "high");
  stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings: {} });
});

test("final fallback is medium when nothing else applies", () => {
  // Некорректный explicit уровень модели не опти-in навсегда и падает
  // в финальный дефолт medium.
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: { models: [{ id: "custom-thinking-model", reasoningEffort: "bogus" }] },
  });
  assert.equal(resolveModelReasoningEffort("custom-thinking-model"), "medium");
  stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings: {} });
});

test("package.json contributes agentPanel.reasoningEffort with descriptions", () => {
  const pkg = require(path.join(__dirname, "..", "package.json"));
  const prop =
    pkg.contributes.configuration.properties["agentPanel.reasoningEffort"];
  assert.ok(prop, "agentPanel.reasoningEffort must be contributed");
  assert.equal(prop.default, "medium");
  assert.deepEqual(prop.enum, ["low", "medium", "high", "xhigh"]);
  const key = String(prop.description || "").replace(/^%|%$/g, "");
  const nls = require(path.join(__dirname, "..", "package.nls.json"));
  const nlsRu = require(path.join(__dirname, "..", "package.nls.ru.json"));
  assert.ok(nls[key], "English description missing");
  assert.ok(nlsRu[key], "Russian description missing");
});
