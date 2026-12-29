const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  sharedSessionPath,
  canonicalProjectFolder,
  createFileSessionStore,
} = require("../packages/harbor-core/dist/sessionFileStore.js");
const {
  mergeSessionStores,
  syncableSessionJson,
  stableJson,
  watchSessionFile,
} = require("../packages/harbor-core/dist/sessionSync.js");

function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `harbor-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function store(agents, chats) {
  return {
    version: 2,
    agents,
    chats,
    activeAgentId: "a1",
    activeChatId: "c1",
    screen: "chat",
  };
}

const agent = (id, chatId, updatedAt = 1) => ({
  id,
  name: id,
  chatId,
  chatIds: [chatId],
  updatedAt,
  createdAt: 1,
});

const chat = (id, updatedAt = 1, text = "") => ({
  id,
  title: id,
  selectedModel: "m",
  history: [],
  uiMessages: [],
  updatedAt,
  text,
});

// Чат с реальными списками сообщений: `uiMessages` (лента, есть ts) и
// `history` (контекст модели, ts нет) — форма ChatSession из src/sessionStore.ts.
const chatWith = (id, updatedAt, uiMessages, history = []) => ({
  id,
  title: id,
  selectedModel: "m",
  history,
  uiMessages,
  updatedAt,
});

const msg = (role, text, ts) => ({ role, text, ts });
const histMsg = (role, content) => ({ role, content });

test("sharedSessionPath: один и тот же файл для папки и её симлинка", (t) => {
  const root = tempDir("shared-path");
  const real = path.join(root, "project");
  const link = path.join(root, "link");
  fs.mkdirSync(real);
  fs.symlinkSync(real, link);
  t.after(() => fs.rmSync(link, { force: true }));
  const dataDir = path.join(root, "data");
  assert.equal(
    sharedSessionPath(link, dataDir),
    sharedSessionPath(real, dataDir)
  );
  assert.equal(canonicalProjectFolder(link), canonicalProjectFolder(real));
});

test("mergeSessionStores: создание чата в другой версии доезжает до локальной", () => {
  const base = store([agent("a1", "c1")], { c1: chat("c1") });
  const local = store([agent("a1", "c1")], { c1: chat("c1") });
  const remote = store(
    [agent("a1", "c1"), agent("a2", "c2")],
    { c1: chat("c1"), c2: chat("c2") }
  );
  const merged = mergeSessionStores(base, local, remote);
  // Новый агент — первым (как unshift при создании чата), остальные в порядке base.
  assert.deepEqual(
    merged.agents.map((a) => a.id),
    ["a2", "a1"]
  );
  assert.deepEqual(Object.keys(merged.chats).sort(), ["c1", "c2"]);
  // UI-поля остаются локальными.
  assert.equal(merged.activeChatId, "c1");
});

test("mergeSessionStores: порядок агентов сходится у обеих сторон (без ping-pong)", () => {
  const base = store([agent("a1", "c1", 1)], { c1: chat("c1") });
  const newer = agent("a2", "c2", 5);
  newer.createdAt = 5;
  // Хост A создал новый чат: unshift — новый агент первым.
  const left = store([newer, agent("a1", "c1", 1)], {
    c1: chat("c1"),
    c2: chat("c2"),
  });
  // Хост B ещё не знает о новом чате.
  const right = base;
  const mergedOnLeft = mergeSessionStores(base, left, right);
  const mergedOnRight = mergeSessionStores(base, right, left);
  assert.deepEqual(
    mergedOnLeft.agents.map((a) => a.id),
    ["a2", "a1"]
  );
  assert.deepEqual(
    mergedOnRight.agents.map((a) => a.id),
    ["a2", "a1"]
  );
  assert.equal(
    syncableSessionJson(mergedOnLeft),
    syncableSessionJson(mergedOnRight),
    "both hosts must converge to the same synced session state"
  );
});

test("mergeSessionStores: равное время конфликта решается детерминированно", () => {
  const base = store([agent("a1", "c1", 1)], { c1: chat("c1", 1, "base") });
  const left = store([agent("a1", "c1", 2)], { c1: chat("c1", 2, "left") });
  const right = store([agent("a1", "c1", 2)], { c1: chat("c1", 2, "right") });
  const a = mergeSessionStores(base, left, right);
  const b = mergeSessionStores(base, right, left);
  assert.equal(a.chats.c1.text, b.chats.c1.text);
});

test("mergeSessionStores: локальное удаление чата побеждает и не воскресает", () => {
  const base = store(
    [agent("a1", "c1"), agent("a2", "c2")],
    { c1: chat("c1"), c2: chat("c2") }
  );
  const local = store([agent("a1", "c1")], { c1: chat("c1") });
  const remote = store(
    [agent("a1", "c1"), agent("a2", "c2")],
    { c1: chat("c1"), c2: chat("c2") }
  );
  const merged = mergeSessionStores(base, local, remote);
  assert.deepEqual(
    merged.agents.map((a) => a.id),
    ["a1"]
  );
  assert.deepEqual(Object.keys(merged.chats), ["c1"]);
});

test("mergeSessionStores: удаление из другой версии удаляет локальный чат", () => {
  const base = store(
    [agent("a1", "c1"), agent("a2", "c2")],
    { c1: chat("c1"), c2: chat("c2") }
  );
  const local = store(
    [agent("a1", "c1"), agent("a2", "c2")],
    { c1: chat("c1"), c2: chat("c2") }
  );
  const remote = store([agent("a1", "c1")], { c1: chat("c1") });
  const merged = mergeSessionStores(base, local, remote);
  assert.deepEqual(
    merged.agents.map((a) => a.id),
    ["a1"]
  );
  assert.deepEqual(Object.keys(merged.chats), ["c1"]);
});

test("mergeSessionStores: при конфликте побеждает более свежий updatedAt", () => {
  const base = store([agent("a1", "c1", 1)], { c1: chat("c1", 1, "base") });
  const local = store([agent("a1", "c1", 2)], {
    c1: chat("c1", 2, "local"),
  });
  const remote = store([agent("a1", "c1", 3)], {
    c1: chat("c1", 3, "remote"),
  });
  const merged = mergeSessionStores(base, local, remote);
  assert.equal(merged.chats.c1.text, "remote");

  const remoteOlder = store([agent("a1", "c1", 1.5)], {
    c1: chat("c1", 1.5, "older"),
  });
  const merged2 = mergeSessionStores(base, local, remoteOlder);
  assert.equal(merged2.chats.c1.text, "local");
});

test("mergeSessionStores: два окна дописали в один чат — выживают сообщения обоих (P0)", () => {
  const question = msg("user", "вопрос", 100);
  const base = store([agent("a1", "c1")], {
    c1: chatWith("c1", 100, [question], [histMsg("user", "вопрос")]),
  });
  // Окно A дописало ответ, окно B — свой вопрос в ТОТ ЖЕ чат.
  const local = store([agent("a1", "c1")], {
    c1: chatWith(
      "c1",
      200,
      [question, msg("assistant", "ответ окна A", 200)],
      [histMsg("user", "вопрос"), histMsg("assistant", "ответ окна A")]
    ),
  });
  const remote = store([agent("a1", "c1")], {
    c1: chatWith(
      "c1",
      300,
      [question, msg("user", "вопрос окна B", 300)],
      [histMsg("user", "вопрос"), histMsg("user", "вопрос окна B")]
    ),
  });

  const merged = mergeSessionStores(base, local, remote);
  assert.deepEqual(
    merged.chats.c1.uiMessages.map((m) => m.text),
    ["вопрос", "ответ окна A", "вопрос окна B"],
    "оба сообщения должны выжить, порядок — хронологический по ts"
  );

  // history без ts: сохраняется относительный порядок каждой из сторон.
  const hist = merged.chats.c1.history.map((m) => m.content);
  assert.equal(hist.length, 3, "оба дописанных хода в history должны выжить");
  assert.equal(hist[0], "вопрос");
  assert.ok(hist.indexOf("вопрос") < hist.indexOf("ответ окна A"));
  assert.ok(hist.indexOf("вопрос") < hist.indexOf("вопрос окна B"));

  // Второе окно видит ровно тот же результат.
  const swapped = mergeSessionStores(base, remote, local);
  assert.equal(syncableSessionJson(merged), syncableSessionJson(swapped));
});

test("mergeSessionStores: одно сообщение, изменённое с двух сторон — побеждает более свежее", () => {
  // Шаг инструмента со стабильным stepId: обе стороны обновили один и тот же
  // шаг (свой ts) — остаётся более свежая версия.
  const stepOf = (ts, status, resultPreview) => ({
    role: "tool",
    text: "⚙ run",
    ts,
    step: { stepId: "s1", kind: "tool", name: "run", status, resultPreview },
  });
  const baseStep = store([agent("a1", "c1")], {
    c1: chatWith("c1", 100, [stepOf(100, "running", undefined)]),
  });
  const localStep = store([agent("a1", "c1")], {
    c1: chatWith("c1", 150, [stepOf(150, "done", "ok")]),
  });
  const remoteStep = store([agent("a1", "c1")], {
    c1: chatWith("c1", 200, [stepOf(200, "error", "boom")]),
  });
  for (const [left, right] of [
    [localStep, remoteStep],
    [remoteStep, localStep],
  ]) {
    const merged = mergeSessionStores(baseStep, left, right);
    assert.equal(merged.chats.c1.uiMessages.length, 1);
    assert.equal(merged.chats.c1.uiMessages[0].ts, 200, "побеждает более свежая версия");
    assert.equal(merged.chats.c1.uiMessages[0].step.status, "error");
  }

  // Обычное сообщение, отредактированное с двух сторон: правка меняет текст,
  // а значит и ключ — версии опознаются по слоту role|ts и сливаются в более
  // свежую (по ts/updatedAt записи).
  const orig = { role: "user", text: "оригинал", ts: 100 };
  const editA = { role: "user", text: "правка A", ts: 100, updatedAt: 150 };
  const editB = { role: "user", text: "правка B", ts: 100, updatedAt: 200 };
  const baseEdit = store([agent("a1", "c1")], { c1: chatWith("c1", 100, [orig]) });
  const localEdit = store([agent("a1", "c1")], { c1: chatWith("c1", 150, [editA]) });
  const remoteEdit = store([agent("a1", "c1")], { c1: chatWith("c1", 200, [editB]) });
  for (const [left, right] of [
    [localEdit, remoteEdit],
    [remoteEdit, localEdit],
  ]) {
    const merged = mergeSessionStores(baseEdit, left, right);
    assert.deepEqual(
      merged.chats.c1.uiMessages.map((m) => m.text),
      ["правка B"],
      "из двух правок одного сообщения остаётся более свежая, детерминированно"
    );
  }
});

test("mergeSessionStores: слияние сообщений идемпотентно и не мерцает между окнами", () => {
  const question = msg("user", "вопрос", 100);
  const draft = { role: "user", text: "черновик", ts: 110 };
  const base = store([agent("a1", "c1")], {
    c1: chatWith("c1", 100, [question, draft], [histMsg("user", "вопрос")]),
  });
  // Окно A: правка черновика + новый ответ. Окно B: своя правка черновика +
  // новый вопрос.
  const editA = { role: "user", text: "правка A", ts: 110, updatedAt: 150 };
  const editB = { role: "user", text: "правка B", ts: 110, updatedAt: 250 };
  const local = store([agent("a1", "c1")], {
    c1: chatWith(
      "c1",
      150,
      [question, editA, msg("assistant", "ответ A", 200)],
      [histMsg("user", "вопрос"), histMsg("assistant", "ответ A")]
    ),
  });
  const remote = store([agent("a1", "c1")], {
    c1: chatWith(
      "c1",
      250,
      [question, editB, msg("user", "вопрос B", 300)],
      [histMsg("user", "вопрос"), histMsg("user", "вопрос B")]
    ),
  });

  const once = mergeSessionStores(base, local, remote);
  assert.deepEqual(
    once.chats.c1.uiMessages.map((m) => m.text),
    ["вопрос", "правка B", "ответ A", "вопрос B"]
  );

  // Повторное слияние с той же стороной ничего не меняет (нет ping-pong).
  const withRemote = mergeSessionStores(base, once, remote);
  assert.equal(syncableSessionJson(withRemote), syncableSessionJson(once));
  const withLocal = mergeSessionStores(base, once, local);
  assert.equal(syncableSessionJson(withLocal), syncableSessionJson(once));

  // И оба порядка сторон сходятся к одному состоянию.
  assert.equal(
    syncableSessionJson(mergeSessionStores(base, local, remote)),
    syncableSessionJson(mergeSessionStores(base, remote, local))
  );
});

test("syncableSessionJson игнорирует локальную навигацию окна", () => {
  const a = store([agent("a1", "c1")], { c1: chat("c1") });
  const b = {
    ...store([agent("a1", "c1")], { c1: chat("c1") }),
    activeAgentId: "other",
    activeChatId: "other",
    screen: "settings",
  };
  assert.equal(syncableSessionJson(a), syncableSessionJson(b));
  assert.notEqual(stableJson(a), stableJson(b));
});

test("watchSessionFile: ловит атомарную перезапись файла и останавливается dispose", async (t) => {
  const dir = tempDir("watch");
  const file = path.join(dir, "session.json");
  const storeApi = createFileSessionStore(file);
  await storeApi.save(store([agent("a1", "c1")], { c1: chat("c1") }));

  const seen = [];
  const dispose = watchSessionFile(file, (value) => seen.push(value), {
    debounceMs: 20,
    pollMs: 0,
  });
  t.after(() => dispose());

  const next = store(
    [agent("a1", "c1"), agent("a2", "c2")],
    { c1: chat("c1"), c2: chat("c2") }
  );
  await storeApi.save(next);

  const deadline = Date.now() + 1500;
  while (!seen.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(seen.length, 1);
  assert.deepEqual(Object.keys(seen[0].chats).sort(), ["c1", "c2"]);

  dispose();
  await storeApi.save(store([], {}));
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(seen.length, 1);
});
