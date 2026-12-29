const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveAutoMode, previousUserTurn } = require("../out/autoMode");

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

// Форензика по веткам/diff тоже требует git (bash), а не «ask».
test("branch/diff forensics resolve to agent", () => {
  assert.equal(resolveAutoMode("что изменилось в ветке?"), "agent");
  assert.equal(resolveAutoMode("что нового в этом PR?"), "agent");
  assert.equal(resolveAutoMode("какие изменения в package.json?"), "agent");
  assert.equal(resolveAutoMode("what changed in the last commit?"), "agent");
  assert.equal(resolveAutoMode("what's new in this branch?"), "agent");
  assert.equal(resolveAutoMode("объясни этот diff"), "agent");
  assert.equal(resolveAutoMode("покажи diff"), "agent");
});

// Чистые вопросы без shell по-прежнему уходят в «ask».
test("pure Q&A still resolves to ask", () => {
  assert.equal(resolveAutoMode("что такое замыкание в JS?"), "ask");
  assert.equal(resolveAutoMode("как работает prompt cache?"), "ask");
  assert.equal(resolveAutoMode("объясни, чем отличается map от set"), "ask");
  assert.equal(resolveAutoMode("why is the sky blue?"), "ask");
  assert.equal(resolveAutoMode("какие правила действуют в проекте?"), "ask");
  assert.equal(resolveAutoMode("как работает планировщик задач?"), "ask");
});

// Действия — в «agent», как и раньше.
test("actions still resolve to agent", () => {
  assert.equal(resolveAutoMode("почини импорт"), "agent");
  assert.equal(resolveAutoMode("добавь тесты на autoMode"), "agent");
  assert.equal(resolveAutoMode("давай обновим"), "agent");
});

// План-интент — в «plan».
test("plan intent resolves to plan", () => {
  assert.equal(resolveAutoMode("составь план миграции на v2"), "plan");
  assert.equal(resolveAutoMode("спланируй миграцию на v2"), "plan");
  assert.equal(resolveAutoMode("давай спланировать релиз"), "plan");
  assert.equal(resolveAutoMode("how should we implement the parser?"), "plan");
});

// Вежливая просьба («можешь …?», "can you …?") — это работа, а не вопрос:
// вопросительный знак тут вежливость. Вежливая просьба объяснить — «ask».
test("polite requests are actions, polite explains are questions", () => {
  assert.equal(resolveAutoMode("можешь починить импорт?"), "agent");
  assert.equal(resolveAutoMode("можешь добавить логирование в autoMode?"), "agent");
  assert.equal(resolveAutoMode("не мог бы ты добавить тесты?"), "agent");
  assert.equal(resolveAutoMode("не могли бы вы обновить README?"), "agent");
  assert.equal(resolveAutoMode("can you fix the bug?"), "agent");
  assert.equal(resolveAutoMode("could you update the docs?"), "agent");
  assert.equal(
    resolveAutoMode("можешь объяснить, как работает prompt cache?"),
    "ask"
  );
  assert.equal(resolveAutoMode("could you describe this module?"), "ask");
  // Вопрос о возможностях модели остаётся вопросом (правило заякорено).
  assert.equal(resolveAutoMode("что ты можешь сделать?"), "ask");
  assert.equal(resolveAutoMode("what can you do?"), "ask");
});

// Короткие продолжения разговора наследуют движок предыдущего хода
// («и тесты», «а по второму модулю?») вместо механического «?» → ask.
test("short follow-ups inherit the previous turn's engine", () => {
  const agentCtx = {
    prevUserText: "перепиши парсер на стриминг",
    prevResolvedMode: "agent",
  };
  assert.equal(resolveAutoMode("а по второму модулю?", agentCtx), "agent");
  assert.equal(resolveAutoMode("и тесты", agentCtx), "agent");
  assert.equal(resolveAutoMode("и тесты тоже", agentCtx), "agent");

  const planCtx = {
    prevUserText: "спланируй миграцию на v2",
    prevResolvedMode: "plan",
  };
  assert.equal(resolveAutoMode("и тесты", planCtx), "plan");
  assert.equal(resolveAutoMode("а как насчёт кэша?", planCtx), "plan");
  assert.equal(resolveAutoMode("что насчёт варианта с кэшем?", planCtx), "plan");
  assert.equal(resolveAutoMode("продолжи", planCtx), "plan");

  // «продолжи» продолжает и объяснение (read-only) — ask остаётся ask.
  assert.equal(resolveAutoMode("продолжи", { prevResolvedMode: "ask" }), "ask");
});

// Настоящие вопросы продолжением не считаются и движок не наследуют.
test("genuine questions do not inherit the engine", () => {
  const agentCtx = {
    prevUserText: "перепиши парсер",
    prevResolvedMode: "agent",
  };
  assert.equal(resolveAutoMode("а почему удалил файл?", agentCtx), "ask");
  assert.equal(resolveAutoMode("и объясни про второй модуль", agentCtx), "ask");
  // Без контекста — как раньше: «?» в конце → ask.
  assert.equal(resolveAutoMode("а по второму модулю?"), "ask");
  assert.equal(resolveAutoMode("что насчёт кэша?"), "ask");
  assert.equal(resolveAutoMode("продолжи"), "agent");
  // Эллипсис не наследует «ask» — «и тесты» может означать и работу.
  assert.equal(resolveAutoMode("и тесты", { prevResolvedMode: "ask" }), "agent");
});

// previousUserTurn достаёт предыдущий user-ход из транскрипта.
test("previousUserTurn derives the previous turn from the transcript", () => {
  const messages = [
    { role: "user", text: "спланируй миграцию на v2", autoResolvedMode: "plan" },
    { role: "assistant", text: "…" },
    { role: "user", text: "перепиши парсер", autoResolvedMode: "agent" },
    { role: "assistant", text: "готово" },
  ];
  assert.deepEqual(previousUserTurn(messages, "и тесты"), {
    prevUserText: "перепиши парсер",
    prevResolvedMode: "agent",
  });
  // Текущее сообщение уже висит в транскрипте (edit/regenerate) — пропускаем.
  assert.deepEqual(
    previousUserTurn([...messages, { role: "user", text: "и тесты" }], "и тесты"),
    {
      prevUserText: "перепиши парсер",
      prevResolvedMode: "agent",
    }
  );
  // Ход шёл не в Auto (autoResolvedMode нет) — движок выводится из текста.
  assert.deepEqual(
    previousUserTurn([{ role: "user", text: "спланируй миграцию на v2" }], "и тесты"),
    {
      prevUserText: "спланируй миграцию на v2",
      prevResolvedMode: "plan",
    }
  );
  assert.deepEqual(previousUserTurn([], "и тесты"), {});
});
