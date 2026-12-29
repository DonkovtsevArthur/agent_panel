/**
 * SDD-HIST-001: сид пересозданной Pi-сессии (Д-5 / FR-HST-04/05/08).
 *
 * Контекст: модель видит историю только из живой Pi-сессии плюс сида
 * (`createLiveSession` → `toPiMessage`). Сид собирается из хостовой истории
 * `ChatMessage[]`, которая после FR-HST-01 включает текущую пару хода — при
 * сиде её нельзя дублировать (её несёт `session.prompt`). Здесь же — лимит
 * сида (решение №1: последние 20 пар с пометкой «…ранее») и дайджест действий
 * из `priorUiMessages` (ADR-4).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");
const {
  SEED_MAX_PAIRS,
  buildActionsDigest,
  historyForSessionSeed,
  sessionSeedMessages,
} = require(path.join(OUT, "runtime", "turnTranscript.js"));

const msg = (role, content) => ({ role, content });

/** История из `pairs` обменов `[user, assistant]` с номерами в тексте. */
function pairsHistory(pairs) {
  const history = [];
  for (let i = 1; i <= pairs; i += 1) {
    history.push(msg("user", `вопрос ${i}`), msg("assistant", `ответ ${i}`));
  }
  return history;
}

// ---------------------------------------------------------------------------
// FR-HST-08: сид без текущей пары
// ---------------------------------------------------------------------------

test("FR-HST-08: сид пересозданной сессии отрезает хвостовую текущую пару", () => {
  const history = pairsHistory(2);
  // Ход «продолжи» закоммитил свою пару поверх завершённых обменов.
  history.push(msg("user", "продолжи"), msg("assistant", ""));
  const seed = historyForSessionSeed(history);
  assert.deepEqual(seed.map((m) => m.content), ["вопрос 1", "ответ 1", "вопрос 2", "ответ 2"]);
});

test("FR-HST-04: текущее сообщение не попадает в сид ни разу (дубля нет)", () => {
  const history = pairsHistory(1);
  history.push(msg("user", "продолжи"), msg("assistant", ""));
  const seed = sessionSeedMessages(history, "prov", "model-x");
  // Собранный сид: только прошлые пары; «продолжи» несёт session.prompt.
  const texts = seed.map((m) => JSON.stringify(m));
  assert.equal(seed.length, 2);
  assert.ok(!texts.some((t) => t.includes("продолжи")), "текущее сообщение в сиде");
  assert.ok(texts.some((t) => t.includes("вопрос 1")));
  assert.ok(texts.some((t) => t.includes("ответ 1")));
});

test("FR-HST-08: пустые assistant-слоты пропускаются существующим правилом", () => {
  // Сирота раннего return (решение №4): голый user-слот в середине истории.
  const history = [msg("user", "сирота"), msg("assistant", ""), ...pairsHistory(1)];
  history.push(msg("user", "продолжи"), msg("assistant", ""));
  const seed = sessionSeedMessages(history, "prov", "model-x");
  // Пустой слот не попадает в контекст модели, user-сообщение остаётся.
  const texts = seed.map((m) =>
    typeof m.content === "string" ? m.content : m.content[0].text
  );
  assert.deepEqual(texts, ["сирота", "вопрос 1", "ответ 1"]);
});

test("FR-HST-08: child-сессии (history: []) получают пустой сид", () => {
  assert.deepEqual(historyForSessionSeed([]), []);
  assert.deepEqual(sessionSeedMessages([], "prov", "model-x"), []);
});

// ---------------------------------------------------------------------------
// NFR-06 / решение №1: лимит сида
// ---------------------------------------------------------------------------

test("NFR-06: сид усечён до последних 20 пар с пометкой «…ранее»", () => {
  const history = pairsHistory(30);
  history.push(msg("user", "новое"), msg("assistant", ""));
  const seed = historyForSessionSeed(history);
  // 20 пар + одна пометка в начале.
  assert.equal(seed.length, SEED_MAX_PAIRS * 2 + 1);
  assert.equal(seed[0].role, "user");
  assert.equal(seed[0].content, "…ранее");
  assert.equal(seed[1].content, `вопрос ${30 - SEED_MAX_PAIRS + 1}`);
  assert.equal(seed[seed.length - 1].content, "ответ 30");
});

test("NFR-06: короткая история не получает пометку", () => {
  const history = pairsHistory(3);
  history.push(msg("user", "новое"), msg("assistant", ""));
  const seed = historyForSessionSeed(history);
  assert.equal(seed.length, 6);
  assert.notEqual(seed[0].content, "…ранее");
});

// ---------------------------------------------------------------------------
// FR-HST-05: дайджест действий из priorUiMessages (ADR-4)
// ---------------------------------------------------------------------------

const toolCard = (name, argsPreview, status = "done") => ({
  role: "tool",
  text: name,
  step: { stepId: `s-${name}`, kind: "tool", name, argsPreview, status },
});

test("FR-HST-05: дайджест собирается из tool-карточек прошлых ходов", () => {
  const digest = buildActionsDigest(
    [
      { role: "user", text: "почини тесты" },
      toolCard("bash", '{"command":"npm test"}'),
      toolCard("edit", '{"path":"/Users/dev/proj/src/app.ts","old":"a"}'),
      { role: "assistant", text: "готово" },
    ],
    { lang: "ru" }
  );
  assert.match(digest, /npm test/);
  assert.match(digest, /app\.ts/, "пути сокращаются до имён файлов");
  assert.ok(!digest.includes("/Users/dev/proj/src/"), "полные пути не растят токены");
});

test("FR-HST-05: дайджест стабилен между прогонами (без таймстемпов)", () => {
  const ui = [
    toolCard("bash", '{"command":"npm test"}', "error"),
    toolCard("read", '{"path":"src/a.ts"}'),
    toolCard("bash", '{"command":"git status"}'),
  ];
  const first = buildActionsDigest(ui, { lang: "ru" });
  const second = buildActionsDigest([...ui], { lang: "ru" });
  assert.equal(first, second);
  assert.ok(!/\d{4}-\d{2}-\d{2}|\d{10,}/.test(first), "таймстемпов нет");
});

test("FR-HST-05: дайджест ограничивает число шагов и итоговый размер", () => {
  const ui = [];
  for (let i = 1; i <= 50; i += 1) {
    ui.push(toolCard("bash", `{"command":"команда номер ${i} с длинным аргументом"}`));
  }
  const digest = buildActionsDigest(ui, { maxSteps: 5, maxChars: 400 });
  assert.ok(digest.length <= 500, "дайджест ограничен по размеру");
  assert.ok(digest.includes("команда номер 50"), "последние шаги важнее старых");
  assert.ok(!digest.includes("команда номер 1 "), "старые шаги отброшены");
});

test("FR-HST-05: без tool-карточек дайджест пуст (сид не растёт)", () => {
  assert.equal(buildActionsDigest([{ role: "user", text: "привет" }]), "");
  assert.equal(buildActionsDigest([]), "");
});
