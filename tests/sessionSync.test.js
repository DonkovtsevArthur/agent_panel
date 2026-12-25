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
  assert.deepEqual(
    merged.agents.map((a) => a.id),
    ["a1", "a2"]
  );
  assert.deepEqual(Object.keys(merged.chats).sort(), ["c1", "c2"]);
  // UI-поля остаются локальными.
  assert.equal(merged.activeChatId, "c1");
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
