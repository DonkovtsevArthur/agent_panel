const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveAutoMode } = require("../out/autoMode");

// Вопросы, которым нужен shell / git (Ask и Plan — READ_ONLY_TOOLS без bash),
// Auto не должен закрывать в «ask»: модель просто извинится, что нет shell.
test("questions needing shell/VCS resolve to agent", () => {
  assert.equal(resolveAutoMode("на какие версии мы меняли?"), "agent");
  assert.equal(
    resolveAutoMode("на какие версии мы меняли package.json?"),
    "agent"
  );
  assert.equal(resolveAutoMode("какие версии package.json были?"), "agent");
  assert.equal(resolveAutoMode("что менялось в package.json?"), "agent");
  assert.equal(
    resolveAutoMode("кто последний менял версию в package.json?"),
    "agent"
  );
  assert.equal(resolveAutoMode("какая история версий package.json?"), "agent");
  assert.equal(resolveAutoMode("покажи git log по package.json"), "agent");
  assert.equal(resolveAutoMode("объясни историю изменений файла"), "agent");
  assert.equal(resolveAutoMode("кто правил sessionStore.ts?"), "agent");
  assert.equal(resolveAutoMode("who changed this file last?"), "agent");
  assert.equal(resolveAutoMode("show me the version history of package.json"), "agent");
  assert.equal(resolveAutoMode("покажи вывод команды"), "agent");
});

// Чистые вопросы без shell по-прежнему уходят в «ask».
test("pure Q&A still resolves to ask", () => {
  assert.equal(resolveAutoMode("что такое замыкание в JS?"), "ask");
  assert.equal(resolveAutoMode("как работает prompt cache?"), "ask");
  assert.equal(resolveAutoMode("объясни, чем отличается map от set"), "ask");
  assert.equal(resolveAutoMode("why is the sky blue?"), "ask");
  assert.equal(resolveAutoMode("какие правила действуют в проекте?"), "ask");
});

// Действия — в «agent», как и раньше.
test("actions still resolve to agent", () => {
  assert.equal(resolveAutoMode("почини импорт"), "agent");
  assert.equal(resolveAutoMode("добавь тесты на autoMode"), "agent");
  assert.equal(resolveAutoMode("давай обновим"), "agent");
});
