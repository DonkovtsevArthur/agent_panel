const test = require("node:test");
const assert = require("node:assert/strict");

const {
  PiSessionRetention,
  PI_MAX_LIVE_SESSIONS,
} = require("../out/runtime/piSessionRetention.js");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fixture: a fake live pool where dispose just records and removes. */
function fixture(maxSessions = 12, idleMs = 10_000) {
  const sessions = new Map();
  const disposed = [];
  const retention = new PiSessionRetention({
    sessions,
    dispose: (chatId) => {
      disposed.push(chatId);
      sessions.delete(chatId);
    },
    idleEvictMs: () => idleMs,
    maxSessions,
  });
  return { sessions, disposed, retention };
}

test("idle evict drops the session after the delay", async () => {
  const { sessions, disposed, retention } = fixture();
  sessions.set("a", { id: "a" });
  retention.scheduleIdleEvict("a", 15);
  assert.equal(sessions.has("a"), true);
  await sleep(40);
  assert.deepEqual(disposed, ["a"]);
  assert.equal(sessions.has("a"), false);
});

test("retain cancels a pending idle evict", async () => {
  const { sessions, disposed, retention } = fixture();
  sessions.set("a", { id: "a" });
  retention.scheduleIdleEvict("a", 15);
  retention.retain("a");
  await sleep(40);
  assert.deepEqual(disposed, []);
  assert.equal(sessions.has("a"), true);
});

test("switching chats idle-evicts the previous one, unless it still runs", async () => {
  const { sessions, disposed, retention } = fixture(12, 20);
  sessions.set("prev", {});
  sessions.set("next", {});
  retention.onActiveChatChanged({
    previousChatId: "prev",
    nextChatId: "next",
    previousStillRunning: true,
  });
  await sleep(50);
  assert.deepEqual(disposed, [], "идущий ход не эвиктится");

  retention.onActiveChatChanged({ previousChatId: "prev", nextChatId: "next" });
  await sleep(50);
  assert.deepEqual(disposed, ["prev"], "после завершения хода — эвикт");
  assert.equal(sessions.has("next"), true);
});

test("LRU cap drops the least-recently-used idle sessions", () => {
  const { sessions, disposed, retention } = fixture(3);
  for (const id of ["a", "b", "c"]) sessions.set(id, {});
  retention.retain("b"); // b — просматриваемый чат
  sessions.set("d", {});
  retention.enforceCap("d");
  assert.deepEqual(disposed, ["a"], "свободный LRU-кандидат вытеснен");
  assert.deepEqual([...sessions.keys()], ["c", "b", "d"]);
});

test("cap never evicts busy or retained chats", () => {
  const { sessions, disposed, retention } = fixture(2);
  sessions.set("a", {});
  sessions.set("b", {});
  sessions.set("c", {});
  retention.setBusy("a", true);
  retention.retain("b");
  retention.enforceCap("c");
  assert.deepEqual(disposed, [], "вытеснить некого — cap мягкий");
  assert.equal(sessions.size, 3);
});

test("noteDisposed cancels a pending evict for that chat", async () => {
  const { sessions, disposed, retention } = fixture();
  sessions.set("a", {});
  retention.scheduleIdleEvict("a", 15);
  sessions.delete("a");
  retention.noteDisposed("a");
  await sleep(40);
  assert.deepEqual(disposed, [], "повторного dispose нет");
});

test("default cap matches the host facade", () => {
  assert.equal(PI_MAX_LIVE_SESSIONS, 12);
});
