const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `config` loads `vscode` — alias the headless stub first.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { baseUrlSuggestsPromptCache, resolveProviderPromptCache } = require(path.join(OUT, "config.js"));
const { piPromptCacheCompat } = require(path.join(OUT, "runtime/piTurnRunner.js"));

test("prompt cache is on by default — unknown gateways keep it", () => {
  for (const url of [
    "https://ai-platform.kube.severstal.severstalgroup.com/openai",
    "https://gennadiy-test.kube.severstal.severstalgroup.com/gennadiy/v1",
    "https://token-plan-sgp.xiaomimimo.com/v1",
    "https://api.z.ai/api/anthropic/v1",
    "http://localhost:4000/v1",
    "",
  ]) {
    assert.equal(
      baseUrlSuggestsPromptCache(url),
      true,
      `дефолт включён для ${url || "(пустой url)"}`
    );
  }
});

test("strict OpenAI endpoints are the only opt-out", () => {
  for (const url of [
    "https://api.openai.com/v1",
    "https://API.OPENAI.COM/v1/chat/completions",
  ]) {
    assert.equal(baseUrlSuggestsPromptCache(url), false, url);
  }
});

test("global flag flows settings → config → provider compat", () => {
  const install = (settings) =>
    stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings });

  // Global on, provider without an override → cache markers reach compat.
  install({
    agentPanel: {
      promptCache: { enabled: true },
      providers: [{ id: "p1", baseUrl: "https://gw.example/v1" }],
    },
  });
  assert.equal(resolveProviderPromptCache("p1"), true);
  assert.deepEqual(piPromptCacheCompat("openai-compatible", resolveProviderPromptCache("p1")), {
    cacheControlFormat: "anthropic",
    promptCacheKeyMode: "enabled",
  });

  // Per-provider opt-out wins over the global flag (documented override).
  install({
    agentPanel: {
      promptCache: { enabled: true },
      providers: [{ id: "p1", baseUrl: "https://gw.example/v1", promptCache: false }],
    },
  });
  assert.equal(resolveProviderPromptCache("p1"), false);
  assert.equal(
    piPromptCacheCompat("openai-compatible", resolveProviderPromptCache("p1")),
    undefined
  );

  // Global off, no override → markerless.
  install({
    agentPanel: {
      promptCache: { enabled: false },
      providers: [{ id: "p1", baseUrl: "https://gw.example/v1" }],
    },
  });
  assert.equal(resolveProviderPromptCache("p1"), false);
  assert.equal(
    piPromptCacheCompat("openai-compatible", resolveProviderPromptCache("p1")),
    undefined
  );

  // Unknown provider id falls back to the global flag instead of crashing.
  install({ agentPanel: { promptCache: { enabled: true } } });
  assert.equal(resolveProviderPromptCache("missing"), true);
  assert.deepEqual(
    piPromptCacheCompat("openai-compatible", resolveProviderPromptCache("missing")),
    { cacheControlFormat: "anthropic", promptCacheKeyMode: "enabled" }
  );

  install({});
});
