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

const { modelsForProvider } = require(path.join(OUT, "runtime/piTurnRunner.js"));
const { getConfig } = require(path.join(OUT, "config.js"));

const provider = { id: "mimo", name: "mimo", baseUrl: "https://example.invalid/v1" };
const models = [
  // No maxOutputTokens → the runtime default of 8192.
  { id: "mimo-v2.6-flash", providerId: "mimo" },
  { id: "mimo-v2.6-pro", providerId: "mimo", maxOutputTokens: 130000 },
  // Another provider — filtered out.
  { id: "glm-5.3", providerId: "zai" },
];

function maxTokens(outputCap) {
  return modelsForProvider(provider, models, 128000, outputCap).map((m) => m.maxTokens);
}

test("without a cap the model row's own limit wins (8192 default)", () => {
  assert.deepEqual(maxTokens(undefined), [8192, 130000]);
  assert.deepEqual(maxTokens(0), [8192, 130000]);
});

test("agentPanel.maxTokens clamps chatty models instead of raising small ones", () => {
  assert.deepEqual(maxTokens(4096), [4096, 4096]);
  assert.deepEqual(maxTokens(200000), [8192, 130000], "кап не поднимает лимит модели");
});

test("family minimums win over the cap — a thinking model needs its floor", () => {
  // Kimi (KIMI_MIN_MAX_TOKENS = 16000): reasoning shares max_tokens with the
  // answer, so a smaller budget truncates the reply before any tool call.
  const kimi = { id: "kimi-k2", providerId: "mimo" };
  assert.deepEqual(
    modelsForProvider(provider, [kimi], 128000, 4096).map((m) => m.maxTokens),
    [16000],
    "флор семьи побеждает агентский кап"
  );
  assert.deepEqual(
    modelsForProvider(provider, [kimi], 128000).map((m) => m.maxTokens),
    [16000],
    "флор семьи поднимает и бюджет по умолчанию"
  );
});

test("modelsForProvider keeps only the provider's models", () => {
  assert.deepEqual(
    modelsForProvider(provider, models, 128000).map((m) => m.id),
    models.filter((m) => m.providerId === "mimo").map((m) => m.id)
  );
});

test("config reads agentPanel.maxTokens (0 when unset)", () => {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: { "agentPanel.maxTokens": 4096 },
  });
  assert.equal(getConfig().maxTokens, 4096);

  stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings: {} });
  assert.equal(getConfig().maxTokens, 0, "без настройки капа нет");
});
