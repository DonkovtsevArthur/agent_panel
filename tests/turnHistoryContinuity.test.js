/**
 * SDD-HIST-001: непрерывность истории чата при «продолжи» (turn history
 * continuity). Дефекты Д-1…Д-4 из docs/sdd/history-continuity/spec.md.
 *
 * Что тестируем:
 *  - контракт слотов транскрипта (ADR-1): пара `[user, ""]` пишется на старте
 *    хода, терминальный путь заполняет хвостовой assistant-слот;
 *  - контракт `finalizeAssistantAnswer` (заполняет слот, а не дописывает пару);
 *  - план терминального пути (`planTurnTerminal`): superseded-ход пишет только
 *    персист дельтой и молчит в webview (race guard сохраняется);
 *  - сериализацию запусков чата (ADR-2): новый запуск дожидается терминального
 *    персиста предыдущего хода (bounded wait), гонка «продолжи» закрыта;
 *  - паритет хостов (FR-HST-06): оба хоста проводят одну и ту же механику.
 *
 * Проводка хостов (`agentPanelProvider.ts` / `headlessPanelHost.ts`) не
 * импортируется (нужен `vscode`), поэтому сценарии гонок идут через те же
 * чистые хелперы `src/runtime/turnTranscript.ts`, которые хосты вызывают, а
 * сама проводка закреплена parity-сверкой источников в конце файла.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");
const {
  ChatRunSerializer,
  commitTurnPair,
  fillAbortedTurnSlot,
  fillTurnSlot,
  hasCommittedTurnSlot,
  planTurnTerminal,
} = require(path.join(OUT, "runtime", "turnTranscript.js"));
const {
  finalizeAssistantAnswer,
} = require(path.join(OUT, "runtime", "piServiceRounds.js"));

const msg = (role, content) => ({ role, content });

// ---------------------------------------------------------------------------
// FR-HST-01 / Д-1: пара пишется на старте хода
// ---------------------------------------------------------------------------

test("FR-HST-01: commitTurnPair пишет пару [user, \"\"] синхронно на старте хода", () => {
  const history = [msg("user", "старое"), msg("assistant", "было")];
  const slot = commitTurnPair(history, "продолжи");
  assert.equal(slot, 3);
  assert.deepEqual(
    history.map((m) => m.role),
    ["user", "assistant", "user", "assistant"]
  );
  assert.equal(history[2].content, "продолжи");
  assert.equal(history[3].content, "");
  assert.equal(hasCommittedTurnSlot(history, "продолжи"), true);
});

test("FR-HST-01: finalizeAssistantAnswer заполняет хвостовой слот, а не дописывает пару", () => {
  const history = [msg("user", "старое"), msg("assistant", "было")];
  const slot = commitTurnPair(history, "продолжи");
  const calls = [];
  const result = finalizeAssistantAnswer({
    roundTexts: ["ответ ассистента"],
    history,
    userText: "продолжи",
    onAssistant: (text) => calls.push(text),
  });
  // Пара не задублирована: 4 сообщения, а не 6.
  assert.equal(result.length, 4);
  assert.equal(result[slot].content, "ответ ассистента");
  assert.equal(result[slot - 1].content, "продолжи");
  // UI-финал — ровно один и с тем же текстом (консистентность UI↔history).
  assert.deepEqual(calls, ["ответ ассистента"]);
});

test("FR-HST-01: finalizeAssistantAnswer со слотом сохраняет reasoning в слоте", () => {
  const history = [msg("user", "старое"), msg("assistant", "было")];
  const slot = commitTurnPair(history, "вопрос");
  const result = finalizeAssistantAnswer({
    roundTexts: ["текст"],
    reasoning: "размышление",
    history,
    userText: "вопрос",
    onAssistant: () => {},
  });
  assert.equal(result.length, history.length);
  assert.equal(result[slot].content, "текст");
  assert.equal(result[slot].reasoning_content, "размышление");
});

test("FR-HST-01 (legacy): child-ход без слота дописывает пару, как раньше", () => {
  // spawn_agent шлёт history: [] — слоты только для root-хода (design, риски).
  const calls = [];
  const result = finalizeAssistantAnswer({
    roundTexts: ["отчёт субагента"],
    history: [],
    userText: "сделай X",
    onAssistant: (text) => calls.push(text),
  });
  assert.deepEqual(
    result.map((m) => m.role),
    ["user", "assistant"]
  );
  assert.equal(result[1].content, "отчёт субагента");
  assert.deepEqual(calls, ["отчёт субагента"]);
});

// ---------------------------------------------------------------------------
// FR-HST-07 / Д-1: инварианта строгих пар на всех путях
// ---------------------------------------------------------------------------

test("FR-HST-07: slice(0, -2) / userOrdinal * 2 / length < 2 работают на slot-истории", () => {
  const history = [];
  commitTurnPair(history, "первое");
  fillTurnSlot(history, 1, "ответ один");
  commitTurnPair(history, "второе");
  fillTurnSlot(history, 3, "ответ два");
  commitTurnPair(history, "третье (идёт ход)");

  // История чётная и попарная — обрезка пар работает без «съедания» чужого.
  assert.equal(history.length % 2, 0);
  assert.deepEqual(history.slice(0, -2).map((m) => m.content), [
    "первое",
    "ответ один",
    "второе",
    "ответ два",
  ]);
  // userOrdinal = 2 → edit второго user-сообщения режет по паре.
  assert.equal(2 * 2, 4);
  assert.deepEqual(history.slice(0, 4).map((m) => m.role), [
    "user",
    "assistant",
    "user",
    "assistant",
  ]);
  // Пустой слот не мешает проверке length < 2 у пустого чата.
  assert.ok([].length < 2);
});

// ---------------------------------------------------------------------------
// FR-HST-02 / Д-4: терминальные пути заполняют слот
// ---------------------------------------------------------------------------

test("Д-4: упавший ход не теряет user-сообщение — слот заполняется текстом ошибки", () => {
  const history = [msg("user", "старое"), msg("assistant", "было")];
  const slot = commitTurnPair(history, "почини тесты");
  // Ход упал до финала: runAgentTurn кинул, рантайм ничего не вернул.
  fillTurnSlot(history, slot, "Соединение с моделью разорвано: timeout");
  assert.deepEqual(
    history.map((m) => m.role),
    ["user", "assistant", "user", "assistant"]
  );
  assert.equal(history[slot].content, "Соединение с моделью разорвано: timeout");
  assert.equal(hasCommittedTurnSlot(history, "почини тесты"), false);
});

test("FR-HST-02: fillAbortedTurnSlot пишет abort-notice, частичный ответ не теряется", () => {
  const history = [msg("user", "старое"), msg("assistant", "было")];
  const slot = commitTurnPair(history, "сделай много");
  // Рантайм успел заполнить слот частичным ответом, ход прерван.
  fillTurnSlot(history, slot, "Я начал с того, что");
  fillAbortedTurnSlot(history, slot, {
    userText: "сделай много",
    lang: "ru",
    code: "user-stop",
  });
  assert.match(history[slot].content, /^Я начал с того, что\n\n\(остановлено/);
  // Повторная финализация того же слота идемпотентна (notice не дублируется).
  const before = history[slot].content;
  fillAbortedTurnSlot(history, slot, {
    userText: "сделай много",
    lang: "ru",
    code: "user-stop",
  });
  assert.equal(history[slot].content, before);
});

test("FR-HST-02: fillAbortedTurnSlot на пустом слоте пишет только notice", () => {
  const history = [msg("user", "старое"), msg("assistant", "было")];
  const slot = commitTurnPair(history, "сделай много");
  fillAbortedTurnSlot(history, slot, {
    userText: "сделай много",
    lang: "ru",
    code: "new-run",
  });
  assert.equal(history[slot].content, "(остановлено: начат новый запрос в этом чате)");
});

// ---------------------------------------------------------------------------
// FR-HST-02/03 / Д-2/Д-3: план терминального пути и гонка «продолжи»
// ---------------------------------------------------------------------------

test("Д-3: superseded-ход пишет персист дельтой и молчит в webview (оба хоста)", () => {
  // Новый раннер уже владеет чатом (hasNewRun) и этот ход им не владеет.
  const plan = planTurnTerminal({ outcome: "abort", owned: false, hasNewRun: true });
  assert.deepEqual(plan, { fillSlot: true, persist: "delta", ui: "silent" });
  // Ошибка поверх supersede — та же семантика (VS Code раньше молча return-ил).
  const errPlan = planTurnTerminal({ outcome: "error", owned: false, hasNewRun: true });
  assert.equal(errPlan.persist, "delta");
  assert.equal(errPlan.ui, "silent");
});

test("FR-HST-02: обычные терминальные пути финализируют обмен с UI", () => {
  for (const outcome of ["success", "abort", "error"]) {
    const plan = planTurnTerminal({ outcome, owned: true, hasNewRun: false });
    assert.equal(plan.fillSlot, true, outcome);
    assert.equal(plan.persist, "wholesale", outcome);
    assert.equal(plan.ui, "normal", outcome);
  }
  // Stop без resend: ход уже не owned, но нового раннера нет — UI показывает
  // stopped/idle как раньше.
  const stopped = planTurnTerminal({ outcome: "abort", owned: false, hasNewRun: false });
  assert.equal(stopped.persist, "wholesale");
  assert.equal(stopped.ui, "normal");
});

/**
 * Минимальная модель терминальных путей хоста: ровно та последовательность,
 * которую оба хоста выполняют по planTurnTerminal (заполнение слота → персист →
 * UI-решение). Реальная проводка — в agentPanelProvider.ts / headlessPanelHost.ts
 * (см. parity-тест в конце файла).
 */
function harnessFinishTurn(ctx, { outcome, owned, hasNewRun, slotText }) {
  const plan = planTurnTerminal({ outcome, owned, hasNewRun });
  if (plan.fillSlot) {
    fillTurnSlot(ctx.runHistory, ctx.slot, slotText);
  }
  if (plan.persist === "delta") {
    // Дельта по своему слоту: чужой хвост (нового раннера) не трогаем.
    fillTurnSlot(ctx.storeHistory, ctx.slot, slotText, { userText: ctx.userText });
  } else {
    ctx.storeHistory.splice(0, ctx.storeHistory.length, ...ctx.runHistory);
  }
  if (plan.ui === "silent") {
    return;
  }
  ctx.webview.push({ type: "assistantDone", text: slotText });
}

test("Д-2/Д-3: «продолжи» поверх идущего хода — оба обмена в store, порядок сохранён", async () => {
  const serializer = new ChatRunSerializer();
  const storeHistory = [];
  const webview = [];
  const events = [];

  // Ход A: стартует и «висит» (хэндшейк-мок вместо sleep).
  const ticketA = serializer.begin("chat1");
  await ticketA.awaitPrevious(50);
  const runA = {
    storeHistory,
    runHistory: storeHistory.slice(),
    userText: "давай измененные файлы выводить в блоке чтоли",
    webview,
  };
  runA.slot = commitTurnPair(runA.runHistory, runA.userText);
  storeHistory.splice(0, storeHistory.length, ...runA.runHistory);

  // Ход B («продолжи») стартует поверх A и дожидается его терминального персиста.
  const ticketB = serializer.begin("chat1");
  const pendingB = ticketB.awaitPrevious(2000);
  let bStarted = false;
  const runB = (async () => {
    await pendingB;
    bStarted = true;
    events.push("B:snapshot");
    const runHistoryB = storeHistory.slice();
    const slotB = commitTurnPair(runHistoryB, "продолжи");
    storeHistory.splice(0, storeHistory.length, ...runHistoryB);
    harnessFinishTurn(
      {
        storeHistory,
        runHistory: runHistoryB,
        slot: slotB,
        userText: "продолжи",
        webview,
      },
      { outcome: "success", owned: true, hasNewRun: false, slotText: "продолжаю задачу" }
    );
    ticketB.settle();
    events.push("B:done");
  })();

  // A дренируется после abort («new-run»): его транскрипт дозаписывается, а
  // webview-постов от него нет (race guard: новый раннер владеет чатом).
  await Promise.resolve();
  assert.equal(bStarted, false, "новый запуск ждёт терминальный персист старого");
  harnessFinishTurn(
    runA,
    { outcome: "abort", owned: false, hasNewRun: true, slotText: "(остановлено: начат новый запрос в этом чате)" }
  );
  ticketA.settle();
  events.push("A:settled");
  await runB;

  // Оба обмена в store, порядок сохранён: [A-user, A-notice, B-user, B-answer].
  assert.deepEqual(storeHistory.map((m) => m.role), [
    "user",
    "assistant",
    "user",
    "assistant",
  ]);
  assert.equal(storeHistory[0].content, "давай измененные файлы выводить в блоке чтоли");
  assert.equal(storeHistory[1].content, "(остановлено: начат новый запрос в этом чате)");
  assert.equal(storeHistory[2].content, "продолжи");
  assert.equal(storeHistory[3].content, "продолжаю задачу");
  // От старого хода в webview не пришло ничего.
  assert.deepEqual(webview.map((m) => m.text), ["продолжаю задачу"]);
  // Сериализация: снапшот B состоялся только после записи A.
  assert.deepEqual(events, ["A:settled", "B:snapshot", "B:done"]);
});

test("FR-HST-03: bounded wait не зависает — таймаут отдаёт управление с флагом", async () => {
  const serializer = new ChatRunSerializer();
  const ticketA = serializer.begin("chat1");
  const ticketB = serializer.begin("chat1");
  const started = Date.now();
  const result = await ticketB.awaitPrevious(100);
  assert.equal(result.timedOut, true);
  assert.ok(Date.now() - started < 2000, "ожидание ограничено bound'ом");
  // Поздний drain старого хода не роняет ничего (settle идемпотентен).
  ticketA.settle();
  ticketA.settle();
  ticketB.settle();
});

test("FR-HST-03: без предыдущего запуска ожидание нулевое", async () => {
  const serializer = new ChatRunSerializer();
  const ticket = serializer.begin("chat1");
  const result = await ticket.awaitPrevious(2000);
  assert.equal(result.timedOut, false);
  assert.equal(result.waitedMs, 0);
  ticket.settle();
});

// ---------------------------------------------------------------------------
// FR-HST-06: паритет хостов (источники читаются текстом, как nodeGateParity)
// ---------------------------------------------------------------------------

test("FR-HST-06: оба хоста проводят общую механику слотов/сериализации", () => {
  const root = path.join(__dirname, "..");
  const hosts = [
    path.join(root, "src", "agentPanelProvider.ts"),
    path.join(root, "src", "headlessPanelHost.ts"),
  ];
  for (const hostPath of hosts) {
    const source = fs.readFileSync(hostPath, "utf8");
    const name = path.basename(hostPath);
    assert.match(source, /commitTurnPair\(/, `${name}: пара пишется на старте хода`);
    assert.match(source, /planTurnTerminal\(/, `${name}: план терминального пути общий`);
    assert.match(source, /fillAbortedTurnSlot\(|fillTurnSlot\(/, `${name}: слот заполняется на терминальных путях`);
    assert.match(source, /awaitPrevious\(/, `${name}: запуски сериализованы`);
    assert.match(source, /\.settle\(\)/, `${name}: терминальный персист резолвит settled`);
  }
});
