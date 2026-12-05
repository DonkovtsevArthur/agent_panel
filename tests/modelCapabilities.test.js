const test = require("node:test");
const assert = require("node:assert/strict");

const {
  KIMI_MIN_MAX_TOKENS,
  resolveModelCapabilities,
  resolveModelContextWindow,
  resolveModelRequestMaxTokens,
} = require("../out/modelCapabilities.js");

test("registry resolves exact context and vision capabilities", () => {
  const gpt = resolveModelCapabilities("gpt-4.1");
  assert.equal(gpt.contextWindow, 1_047_576);
  assert.equal(gpt.supportsVision, true);

  const coder = resolveModelCapabilities("Qwen3-Coder-Next");
  assert.equal(coder.contextWindow, 262_144);
  assert.equal(coder.supportsVision, false);
});

test("registry applies family heuristics and safe unknown defaults", () => {
  assert.equal(resolveModelCapabilities("vendor/gpt-5-mini").supportsVision, true);
  assert.equal(resolveModelCapabilities("custom-coder-7b").supportsVision, false);
  assert.equal(resolveModelCapabilities("unlisted-model").supportsVision, false);
});

test("explicit config overrides registry capabilities", () => {
  const resolved = resolveModelCapabilities("gpt-4.1", {
    contextWindow: 64_000,
    supportsVision: false,
  });
  assert.equal(resolved.contextWindow, 64_000);
  assert.equal(resolved.supportsVision, false);
});

test("context resolution uses config, registry, then fallback", () => {
  assert.equal(resolveModelContextWindow("gpt-4.1", 32_000, 8_000), 32_000);
  assert.equal(resolveModelContextWindow("gpt-4.1", undefined, 8_000), 1_047_576);
  assert.equal(resolveModelContextWindow("unknown", undefined, 8_000), 8_000);
});

test("Kimi request quirks come from the registry", () => {
  const kimi = resolveModelCapabilities("moonshot/kimi-k2.6");
  assert.equal(kimi.family, "kimi");
  assert.equal(kimi.contextWindow, 128_000);
  assert.equal(kimi.omitTemperature, true);
  assert.equal(kimi.requiresReasoningContentForToolCalls, true);
  assert.equal(kimi.minimumOutputTokens, KIMI_MIN_MAX_TOKENS);
  assert.equal(kimi.reasoningEffortDefault, "medium");

  assert.equal(resolveModelRequestMaxTokens("kimi-k2.6", 4096), KIMI_MIN_MAX_TOKENS);
  assert.equal(resolveModelRequestMaxTokens("kimi-k2.6", 4096, 2048), 4096);
  assert.equal(resolveModelRequestMaxTokens("gpt-4.1", 4096, 8192), 4096);
});

test("Kimi context window floors undersized Settings values to 128k", () => {
  assert.equal(resolveModelContextWindow("Kimi-K2.5", 32_000, 8_000), 128_000);
  assert.equal(resolveModelContextWindow("Kimi-K2.5", undefined, 8_000), 128_000);
  assert.equal(resolveModelContextWindow("Kimi-K2.5", 256_000, 8_000), 256_000);
});

test("Claude 3.5+/4 supports reasoning_effort, Claude 3.0 does not", () => {
  const haiku4 = resolveModelCapabilities("claude-haiku-4-5");
  assert.equal(haiku4.supportsReasoningEffort, true);
  assert.equal(haiku4.reasoningEffortDefault, "medium");
  // Extended thinking требует default temperature — поле опускаем.
  assert.equal(haiku4.omitTemperature, true);
  // max_tokens должен превышать thinking-бюджет.
  assert.equal(haiku4.minimumOutputTokens, 16_000);

  const sonnet35 = resolveModelCapabilities("claude-3-5-sonnet");
  assert.equal(sonnet35.supportsReasoningEffort, true);
  assert.equal(sonnet35.omitTemperature, true);

  const opus4 = resolveModelCapabilities("claude-opus-4-1");
  assert.equal(opus4.supportsReasoningEffort, true);

  // Claude 3.0 family — без thinking, temperature не опускаем.
  assert.equal(
    resolveModelCapabilities("claude-3-haiku").supportsReasoningEffort,
    false
  );
  assert.equal(
    resolveModelCapabilities("claude-3-haiku").omitTemperature,
    false
  );
  assert.equal(
    resolveModelCapabilities("claude-3-opus").supportsReasoningEffort,
    false
  );
  assert.equal(
    resolveModelCapabilities("claude-3-sonnet").supportsReasoningEffort,
    false
  );

  // Non-Claude models — no reasoning_effort capability by default.
  assert.equal(
    resolveModelCapabilities("gpt-4.1").supportsReasoningEffort,
    false
  );
  assert.equal(
    resolveModelCapabilities("Qwen3-Coder-Next").supportsReasoningEffort,
    false
  );
});

test("Claude reasoning max_tokens is lifted above config default for thinking budget", () => {
  // config.maxTokens default 4096 → Math.max(4096, 16000) = 16000.
  assert.equal(
    resolveModelRequestMaxTokens("claude-haiku-4-5", 4096),
    16_000
  );
  // Явно заданный крупный max_tokens не урезается.
  assert.equal(
    resolveModelRequestMaxTokens("claude-sonnet-4-5", 32_000),
    32_000
  );
  // Без запрошенного — отдаём минимум.
  assert.equal(
    resolveModelRequestMaxTokens("claude-opus-4-1", undefined),
    16_000
  );
});

test("Claude reasoning strips reasoning_content on echo (no signature)", () => {
  const haiku4 = resolveModelCapabilities("claude-haiku-4-5");
  assert.equal(haiku4.stripReasoningOnEcho, true);
  // Kimi — наоборот, reasoning нужен в эхе.
  assert.equal(
    resolveModelCapabilities("Kimi-K2.5").stripReasoningOnEcho,
    false
  );
});

test("omitContentForToolCalls: only Kimi omits content, others emit content: null", () => {
  // Kimi gateway 400s on `content: null` → must omit the field.
  assert.equal(
    resolveModelCapabilities("Kimi-K2.5").omitContentForToolCalls,
    true
  );
  assert.equal(
    resolveModelCapabilities("moonshot/kimi-k2.5").omitContentForToolCalls,
    true
  );
  // DeepSeek/OpenAI/Claude — strict gateways 500 on omitted content for
  // assistant tool-call turns → content: null is required.
  assert.equal(
    resolveModelCapabilities("DeepSeek-V4-Flash").omitContentForToolCalls,
    false
  );
  assert.equal(
    resolveModelCapabilities("claude-sonnet-4-5").omitContentForToolCalls,
    false
  );
  assert.equal(
    resolveModelCapabilities("gpt-4.1").omitContentForToolCalls,
    false
  );
});

test("reasoningEffort override replaces the default", () => {
  const resolved = resolveModelCapabilities("claude-haiku-4-5", {
    reasoningEffort: "medium",
  });
  assert.equal(resolved.supportsReasoningEffort, true);
  assert.equal(resolved.reasoningEffortDefault, "medium");
});

test("DeepSeek V4 exposes reasoning effort without the unsupported medium level", () => {
  const { resolveModelCapabilities } = require("../out/modelCapabilities.js");
  const { clampReasoningEffortToLevels } = require("../out/reasoningEffort.js");
  for (const id of ["deepseek-v4.1-flash", "DeepSeek-V4-Flash"]) {
    const caps = resolveModelCapabilities(id);
    assert.equal(caps.supportsReasoningEffort, true, id);
    assert.equal(caps.reasoningEffortDefault, "medium", id);
    // `medium` не входит в уровни DeepSeek — resolve поднимает его до `high`.
    assert.equal(
      clampReasoningEffortToLevels(caps.reasoningEffortDefault, caps.reasoningEffortLevels),
      "high",
      id
    );
    assert.deepEqual(caps.reasoningEffortLevels, ["none", "low", "high", "xhigh"], id);
    assert.equal(caps.supportsVision, false, id);
  }
  assert.equal(resolveModelCapabilities("claude-sonnet-4-5").reasoningEffortLevels, undefined);
  const levels = ["low", "high", "xhigh"];
  assert.equal(clampReasoningEffortToLevels("medium", levels), "high");
  assert.equal(clampReasoningEffortToLevels("low", levels), "low");
  assert.equal(clampReasoningEffortToLevels("max", levels), "xhigh");
  assert.equal(clampReasoningEffortToLevels("xhigh", ["low", "medium"]), "medium");
  assert.equal(clampReasoningEffortToLevels("medium", undefined), "medium");
  assert.equal(clampReasoningEffortToLevels("", levels), undefined);
});

test("reasoning none: only where listed, sent as reasoning_effort none", () => {
  const {
    clampReasoningEffortToLevels,
    normalizeReasoningEffort,
    reasoningOffRequestOptions,
    toRuntimeReasoningOptions,
  } = require("../out/reasoningEffort.js");
  assert.equal(normalizeReasoningEffort("off"), "none");
  assert.equal(clampReasoningEffortToLevels("none", ["none", "low", "high"]), "none");
  assert.equal(clampReasoningEffortToLevels("none", ["low", "high"]), "low");
  assert.equal(clampReasoningEffortToLevels("none", undefined), "low");
  assert.deepEqual(toRuntimeReasoningOptions("none"), {});
  assert.deepEqual(toRuntimeReasoningOptions("low"), { thinking: true, reasoningEffort: "low" });
  assert.deepEqual(reasoningOffRequestOptions("none"), { reasoning_effort: "none" });
  assert.equal(reasoningOffRequestOptions("low"), undefined);
});

test("registry reasoning defaults are medium (a global setting may raise them)", () => {
  for (const id of ["Kimi-K2.5", "claude-sonnet-4-5", "glm-4.6", "DeepSeek-V4-Flash"]) {
    const caps = resolveModelCapabilities(id);
    assert.equal(caps.supportsReasoningEffort, true, id);
    assert.equal(caps.reasoningEffortDefault, "medium", id);
  }
  // Глобальная настройка agentPanel.reasoningEffort встаёт между явным
  // уровнем модели и capability default — приоритет проверяет
  // tests/piReasoningLevels.test.js (resolveModelReasoningEffort).
});
