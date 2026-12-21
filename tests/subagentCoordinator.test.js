const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  SubagentCoordinator,
} = require(path.join(__dirname, "..", "out", "subagentCoordinator.js"));

test("coordinator: register/list/update/unregister scopes by chat", () => {
  const c = new SubagentCoordinator();
  const aborted = [];
  const a = c.register({
    chatId: "chat-1",
    name: "api",
    role: "fixer",
    depth: 1,
    abort: () => aborted.push("a"),
  });
  const b = c.register({
    chatId: "chat-2",
    name: "tests",
    depth: 1,
    abort: () => aborted.push("b"),
  });
  assert.match(a.agentId, /^sub-\d+$/);
  assert.notEqual(a.agentId, b.agentId);
  assert.equal(c.list("chat-1").length, 1);
  assert.equal(c.list("chat-1")[0].name, "api");
  assert.equal(c.list("chat-2").length, 1);
  assert.equal(c.list("chat-3").length, 0);

  c.update(a.agentId, { status: "running", name: "api-v2" });
  assert.equal(c.get(a.agentId).status, "running");
  assert.equal(c.get(a.agentId).name, "api-v2");

  c.unregister(a.agentId);
  assert.equal(c.get(a.agentId), undefined);
  assert.equal(c.list("chat-1").length, 0);
  assert.equal(c.list("chat-2").length, 1);
});

test("coordinator: abort targets one active agent; abortAll covers its chat", () => {
  const c = new SubagentCoordinator();
  const aborted = [];
  const a = c.register({
    chatId: "c1",
    name: "a",
    depth: 1,
    abort: () => aborted.push("a"),
  });
  const b = c.register({
    chatId: "c1",
    name: "b",
    depth: 1,
    abort: () => aborted.push("b"),
  });
  const other = c.register({
    chatId: "c2",
    name: "other",
    depth: 1,
    abort: () => aborted.push("other"),
  });
  assert.equal(c.abort("c2", a.agentId), false);
  assert.equal(c.abort("c1", a.agentId), true);
  assert.deepEqual(aborted, ["a"]);
  assert.equal(c.get(a.agentId).status, "aborted");
  // Already aborted → not called again.
  assert.equal(c.abort("c1", a.agentId), false);
  assert.deepEqual(aborted, ["a"]);

  c.abortAll("c1");
  assert.deepEqual(aborted, ["a", "b"]);
  assert.equal(c.get(b.agentId).status, "aborted");
  assert.equal(c.get(other.agentId).status, "queued");
  assert.deepEqual(aborted, ["a", "b"]);
});

test("coordinator: slots honour maxConcurrent and wake waiters FIFO", async () => {
  const c = new SubagentCoordinator();
  const r1 = await c.acquireSlot("chat", 2);
  const r2 = await c.acquireSlot("chat", 2);
  assert.equal(c.activeCount("chat"), 2);
  assert.equal(c.queuedCount("chat"), 0);

  const order = [];
  const p3 = c.acquireSlot("chat", 2).then((release) => {
    order.push("third");
    return release;
  });
  const p4 = c.acquireSlot("chat", 2).then((release) => {
    order.push("fourth");
    return release;
  });
  assert.equal(c.queuedCount("chat"), 2);
  assert.deepEqual(order, []);

  r1();
  const r3 = await p3;
  assert.deepEqual(order, ["third"]);
  assert.equal(c.queuedCount("chat"), 1);
  assert.equal(c.activeCount("chat"), 2);

  // Idempotent release: second call must not free another slot.
  r1();
  assert.equal(c.queuedCount("chat"), 1);
  assert.deepEqual(order, ["third"]);

  r2();
  const r4 = await p4;
  assert.deepEqual(order, ["third", "fourth"]);
  r3();
  r4();
  assert.equal(c.activeCount("chat"), 0);
  assert.equal(c.queuedCount("chat"), 0);
});

test("coordinator: aborting a queued waiter rejects and frees queue position", async () => {
  const c = new SubagentCoordinator();
  const r1 = await c.acquireSlot("chat", 1);
  const ac = new AbortController();
  const waiting = c.acquireSlot("chat", 1, ac.signal);
  assert.equal(c.queuedCount("chat"), 1);
  ac.abort();
  await assert.rejects(waiting, (err) => err && err.name === "AbortError");
  assert.equal(c.queuedCount("chat"), 0);
  assert.equal(c.activeCount("chat"), 1);
  r1();
  assert.equal(c.activeCount("chat"), 0);
});

test("coordinator: already aborted signal rejects without taking a slot", async () => {
  const c = new SubagentCoordinator();
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    c.acquireSlot("chat", 1, ac.signal),
    (err) => err && err.name === "AbortError"
  );
  assert.equal(c.activeCount("chat"), 0);
  assert.equal(c.queuedCount("chat"), 0);
});

test("coordinator: abortAll during slot queue aborts queued spawns via abort callback", async () => {
  const c = new SubagentCoordinator();
  const r1 = await c.acquireSlot("chat", 1);
  const ac = new AbortController();
  let aborted = false;
  const entry = c.register({
    chatId: "chat",
    name: "queued",
    depth: 1,
    abort: () => {
      aborted = true;
      ac.abort();
    },
  });
  const waiting = c.acquireSlot("chat", 1, ac.signal);
  c.abortAll("chat");
  assert.equal(aborted, true);
  await assert.rejects(waiting, (err) => err && err.name === "AbortError");
  assert.equal(c.get(entry.agentId).status, "aborted");
  r1();
});
