const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  classifyTaskComplexity,
  countMentions,
  pickTierModel,
  suggestModelTier,
  suggestReasoningEffort,
  taskComplexityScore,
} = require(path.join(__dirname, "..", "out", "taskComplexity.js"));

test("trivial messages ask for a low effort", () => {
  for (const text of ["привет", "тут?", "спасибо", "ok"]) {
    assert.equal(classifyTaskComplexity({ userText: text }), "trivial", text);
    assert.equal(suggestReasoningEffort({ userText: text }), "low", text);
  }
});

test("ordinary requests stay on the model default", () => {
  const input = {
    userText: "посмотри src/config.ts и скажи, что там с настройками",
  };
  assert.equal(classifyTaskComplexity(input), "simple");
  assert.equal(suggestReasoningEffort(input), undefined);
});

test("a multi-part task with files gets a high effort", () => {
  const input = {
    userText: [
      "Разберись, почему падает сборка в src/build.ts и scripts/pack.js.",
      "1. Посмотри tests/build.test.js",
      "2. Почини логику в src/pack.ts",
    ].join("\n"),
    mentionCount: 1,
  };
  assert.ok(taskComplexityScore(input) >= 5, "задача в корзине complex");
  assert.equal(classifyTaskComplexity(input), "complex");
  assert.equal(suggestReasoningEffort(input), "high");
});

test("an investigation over many files escalates to xhigh", () => {
  const input = {
    userText: [
      "Разберись, почему падает сборка на CI.",
      "1. Почини src/build.ts и scripts/pack.js",
      "2. Добавь тесты tests/build.test.js",
      "3. Опиши изменения в docs/build.md",
      "Рефакторинг не нужен, но проверь производительность.",
    ].join("\n"),
    mentionCount: 1,
    hasAttachments: true,
  };
  assert.equal(classifyTaskComplexity(input), "complex");
  assert.equal(suggestReasoningEffort(input), "xhigh");
});

test("English requests are classified the same way", () => {
  const input = {
    userText:
      "Investigate why the build fails on CI.\n1. Refactor src/build.ts\n2. Add tests tests/build.test.js\n3. Document it in docs/build.md",
  };
  assert.equal(classifyTaskComplexity(input), "complex");
  assert.equal(suggestReasoningEffort(input), "high");
});

test("model tier hint matches the task weight", () => {
  const light = { id: "DeepSeek-V4-Flash", label: "DeepSeek V4 Flash" };
  const strong = { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" };
  const trivial = { userText: "привет" };
  const complex = {
    userText:
      "Разберись, почему падает рефакторинг src/a.ts и src/b.ts.\n1. Почини src/a.ts\n2. Проверь src/b.ts",
    mentionCount: 1,
    hasAttachments: true,
  };

  assert.equal(suggestModelTier(complex, light), "strong");
  assert.equal(suggestModelTier(trivial, strong), "fast");
  assert.equal(suggestModelTier(trivial, light), undefined);
  assert.equal(suggestModelTier(complex, strong), undefined);
});

test("pickTierModel always offers another model", () => {
  const models = [
    { id: "DeepSeek-V4-Flash", label: "DeepSeek V4 Flash" },
    { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
    { id: "gpt-4.1", label: "GPT-4.1" },
  ];
  assert.equal(
    pickTierModel("strong", models, "DeepSeek-V4-Flash")?.id,
    "claude-sonnet-4-5"
  );
  assert.equal(
    pickTierModel("fast", models, "claude-sonnet-4-5")?.id,
    "DeepSeek-V4-Flash"
  );
  assert.equal(
    pickTierModel("fast", [{ id: "DeepSeek-V4-Flash" }], "DeepSeek-V4-Flash"),
    undefined,
    "без альтернативы подсказывать нечего"
  );
});

test("countMentions counts @-references", () => {
  assert.equal(countMentions("посмотри @src/a.ts и @problems"), 2);
  assert.equal(countMentions("просто текст"), 0);
});
