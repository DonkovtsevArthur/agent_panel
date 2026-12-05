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
