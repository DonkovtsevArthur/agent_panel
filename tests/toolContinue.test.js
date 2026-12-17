const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");
const {
  MAX_TOOL_CONTINUE_ATTEMPTS,
  detectUnfinishedAssistantTurn,
  toolContinueNudgePrompt,
} = require(path.join(OUT, "toolContinue.js"));

test("a dangling tool preamble is detected, not treated as the finale", () => {
  // The exact sentence from the bug report: flash-tier model announces its
  // first read and stops — zero tool calls, turn closed as "done".
  assert.equal(
    detectUnfinishedAssistantTurn(
      "I'll start by reading the task doc and locating the relevant frontend code."
    ),
    "tool-announce"
  );
  assert.equal(
    detectUnfinishedAssistantTurn("Сейчас проверю логи:"),
    "tool-announce"
  );
  assert.equal(
    detectUnfinishedAssistantTurn("Сначала открою файл, затем обновлю тесты"),
    "tool-announce"
  );
  assert.equal(
    detectUnfinishedAssistantTurn("Let me look at the failing file."),
    "tool-announce"
  );
});

test("an empty reply is its own unfinished kind", () => {
  assert.equal(detectUnfinishedAssistantTurn(""), "empty");
  assert.equal(detectUnfinishedAssistantTurn("   \n\t "), "empty");
});

test("complete answers pass through untouched", () => {
  assert.equal(
    detectUnfinishedAssistantTurn(
      "Версия проекта — 2.9.170. Файл package.json не менялся."
    ),
    null
  );
  assert.equal(
    detectUnfinishedAssistantTurn(
      "Проверю позже, а пока ответ: 42."
    ),
    null,
    "предложение с ответом в конце — завершённый ответ"
  );
  assert.equal(
    detectUnfinishedAssistantTurn(
      "The build fails because tests/agentLoop.test.js imports a removed module."
    ),
    null
  );
});

test("nudge prompts cover every unfinished kind in both languages", () => {
  for (const lang of ["ru", "en"]) {
    for (const kind of ["empty", "tool-announce", "truncated"]) {
      const prompt = toolContinueNudgePrompt(kind, lang);
      assert.ok(prompt.startsWith("[Harbor]"), `${kind}/${lang}`);
      assert.ok(prompt.length > 40, `${kind}/${lang} слишком короткий`);
    }
  }
  assert.match(toolContinueNudgePrompt("truncated", "ru"), /обрезан/);
  assert.match(toolContinueNudgePrompt("truncated", "en"), /cut off/);
  assert.match(toolContinueNudgePrompt("tool-announce", "ru"), /объявил/);
  assert.match(toolContinueNudgePrompt("tool-announce", "en"), /announced/);
});

test("auto-continue stays bounded", () => {
  assert.equal(MAX_TOOL_CONTINUE_ATTEMPTS, 2);
});
