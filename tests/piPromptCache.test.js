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

const {
  piPromptCacheCompat,
  piProviderCompat,
  piContextFingerprint,
  modelsForProvider,
  resolvePromptCacheLifetime,
  PI_PROMPT_CACHE_LIFETIMES,
} = require(path.join(OUT, "runtime/piTurnRunner.js"));

test("openai-compatible provider gets Anthropic-style cache markers when opted in", () => {
  assert.deepEqual(piPromptCacheCompat(undefined, true), {
    cacheControlFormat: "anthropic",
    promptCacheKeyMode: "enabled",
  });
  assert.deepEqual(piPromptCacheCompat("openai", true), {
    cacheControlFormat: "anthropic",
    promptCacheKeyMode: "enabled",
  });
});

test("markerless by default (strict OpenAI upstreams reject cache_control)", () => {
  assert.equal(piPromptCacheCompat(undefined, false), undefined);
  assert.equal(piPromptCacheCompat("openai", false), undefined);
});

test("anthropic-messages transport is left alone — it marks the prompt itself", () => {
  assert.equal(piPromptCacheCompat("anthropic", true), undefined);
});

test("fingerprint tracks the provider prompt-cache flag", () => {
  const base = {
    providers: [{ id: "p1", baseUrl: "https://gw/v1", protocol: "openai" }],
    models: [{ id: "m1", providerId: "p1", contextWindow: 200000 }],
    defaultContextWindow: 128000,
  };
  const off = piContextFingerprint({ ...base, promptCache: { enabled: false } });
  const on = piContextFingerprint({ ...base, promptCache: { enabled: true } });
  assert.notEqual(off, on);

  // Per-provider override wins over the global flag.
  const overridden = piContextFingerprint({
    ...base,
    providers: [{ ...base.providers[0], promptCache: false }],
    promptCache: { enabled: true },
  });
  assert.equal(overridden, off);
});

test("fingerprint is stable for identical config and tracks model limits", () => {
  const cfg = {
    providers: [{ id: "p1", baseUrl: "https://gw/v1", protocol: "openai", promptCache: true }],
    models: [{ id: "m1", providerId: "p1", contextWindow: 200000, maxOutputTokens: 8192 }],
    defaultContextWindow: 128000,
    promptCache: { enabled: false },
  };
  assert.equal(piContextFingerprint(cfg), piContextFingerprint(JSON.parse(JSON.stringify(cfg))));
  const wider = {
    ...cfg,
    models: [{ ...cfg.models[0], contextWindow: 400000 }],
  };
  assert.notEqual(piContextFingerprint(cfg), piContextFingerprint(wider));
});

test("the opt-in flag reaches the provider compat structure unchanged", () => {
  const models = [{ id: "m1" }];
  const on = piProviderCompat(piPromptCacheCompat("openai-compatible", true), models);
  assert.deepEqual(on, {
    cacheControlFormat: "anthropic",
    promptCacheKeyMode: "enabled",
  });
  // Same inputs → same structure, call after call (no hidden state).
  assert.deepEqual(piPromptCacheCompat("openai-compatible", true), on);
  // Flag off → no cache keys at all.
  assert.deepEqual(piProviderCompat(piPromptCacheCompat("openai-compatible", false), models), {});
  // Native Anthropic transport: no compat markers — pi marks the prompt
  // itself, so only the reasoning flag can ride along in the compat block.
  assert.deepEqual(piProviderCompat(piPromptCacheCompat("anthropic", true), models), {});
  assert.deepEqual(
    piProviderCompat(piPromptCacheCompat(undefined, true), [{ id: "m1", reasoning: true }]),
    {
      cacheControlFormat: "anthropic",
      promptCacheKeyMode: "enabled",
      supportsReasoningEffort: true,
    }
  );
});

test("modelsForProvider emits cache lifetimes only when caching is on", () => {
  const provider = { id: "p1" };
  const models = [{ id: "m1", providerId: "p1", contextWindow: 200000 }];
  const withCache = modelsForProvider(provider, models, 128000, 0, PI_PROMPT_CACHE_LIFETIMES);
  assert.deepEqual(withCache[0].promptCache, { short: 300, long: 3600 });
  const withoutCache = modelsForProvider(provider, models, 128000, 0);
  assert.equal("promptCache" in withoutCache[0], false);
  // The rest of the model entry is untouched by the lifetime.
  assert.equal(withCache[0].id, withoutCache[0].id);
  assert.equal(withCache[0].contextWindow, withoutCache[0].contextWindow);
});

test("resolvePromptCacheLifetime falls back to the conservative defaults", () => {
  assert.deepEqual(resolvePromptCacheLifetime({}), PI_PROMPT_CACHE_LIFETIMES);
  assert.deepEqual(resolvePromptCacheLifetime({ promptCache: {} }), PI_PROMPT_CACHE_LIFETIMES);
  // Zero / negative / non-numeric tiers are ignored, never baked into models.json.
  assert.deepEqual(
    resolvePromptCacheLifetime({ promptCache: { lifetime: { short: 0, long: -1 } } }),
    PI_PROMPT_CACHE_LIFETIMES
  );
  assert.deepEqual(
    resolvePromptCacheLifetime({ promptCache: { lifetime: { short: 60, long: 120 } } }),
    { short: 60, long: 120 }
  );
});

test("fingerprint changes when the cache lifetime changes", () => {
  const cfg = {
    providers: [{ id: "p1", baseUrl: "https://gw/v1", protocol: "openai" }],
    models: [{ id: "m1", providerId: "p1", contextWindow: 200000 }],
    defaultContextWindow: 128000,
    promptCache: { enabled: true },
  };
  const narrow = piContextFingerprint({
    ...cfg,
    promptCache: { enabled: true, lifetime: { short: 60, long: 120 } },
  });
  const wide = piContextFingerprint({
    ...cfg,
    promptCache: { enabled: true, lifetime: { short: 300, long: 3600 } },
  });
  assert.notEqual(narrow, wide);
  // An unset lifetime equals the shipped defaults — no rebuild churn on old configs.
  assert.equal(piContextFingerprint(cfg), wide);
});

test("fingerprint tracks agentPanel.maxTokens (the output cap baked into models.json)", () => {
  const base = {
    providers: [{ id: "p1", baseUrl: "https://gw/v1", protocol: "openai" }],
    models: [{ id: "m1", providerId: "p1", contextWindow: 200000, maxOutputTokens: 8192 }],
    defaultContextWindow: 128000,
    promptCache: { enabled: true },
  };
  const capped = piContextFingerprint({ ...base, maxTokens: 4096 });
  const uncapped = piContextFingerprint({ ...base, maxTokens: 0 });
  const widerCap = piContextFingerprint({ ...base, maxTokens: 20000 });
  // A changed output cap must rotate the Pi context — otherwise the model keeps
  // running with the old maxTokens until a window reload (bug 2026-12-29).
  assert.notEqual(capped, uncapped, "смена output-капа должна ротировать контекст");
  assert.notEqual(capped, widerCap, "разный кап — разный fingerprint");
  // Same cap → same fingerprint (no churn when nothing changed).
  assert.equal(piContextFingerprint({ ...base, maxTokens: 4096 }), capped);
  // An unset cap equals 0 — an old config without maxTokens doesn't rebuild.
  assert.equal(piContextFingerprint(base), uncapped);
});
