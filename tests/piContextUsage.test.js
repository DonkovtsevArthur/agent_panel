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

const { piUsageToContextUsage } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));

test("cached prefix counts towards the context window", () => {
  // pi-ai reports the uncached tail only:
  // input = prompt_tokens - cacheRead - cacheWrite (api/openai-completions.js).
  const usage = piUsageToContextUsage({
    input: 180,
    output: 640,
    cacheRead: 57400,
    cacheWrite: 0,
  });
  assert.equal(usage.promptTokens, 57580);
  assert.equal(usage.completionTokens, 640);
  assert.equal(usage.used, 58220);
  // Regression: `input + output` reported 820 here, so the ring shrank from
  // ~58k to under 1k mid-run while the agent kept working.
  assert.ok(usage.used > 50000);
});

test("usage keeps growing while the agent works with a warm cache", () => {
  const first = piUsageToContextUsage({
    input: 380,
    output: 640,
    cacheRead: 0,
    cacheWrite: 57200,
  });
  const second = piUsageToContextUsage({
    input: 300,
    output: 900,
    cacheRead: 57280,
    cacheWrite: 0,
  });
  assert.equal(first.used, 58220);
  assert.ok(
    second.used > first.used,
    `expected ${second.used} > ${first.used}`
  );
});

test("cache writes are part of the request size too (Anthropic cache_creation)", () => {
  const usage = piUsageToContextUsage({
    input: 120,
    output: 50,
    cacheRead: 10000,
    cacheWrite: 4000,
  });
  assert.equal(usage.promptTokens, 14120);
  assert.equal(usage.used, 14170);
});

test("missing fields are zeroes, negatives are clamped", () => {
  const empty = {
    used: 0,
    promptTokens: 0,
    completionTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  assert.deepEqual(piUsageToContextUsage({}), empty);
  assert.deepEqual(
    piUsageToContextUsage({ input: -5, output: -1, cacheRead: -2, cacheWrite: -3 }),
    empty
  );
});
