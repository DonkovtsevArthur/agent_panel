/**
 * Rotation of the process-wide Pi context (bug 2026-12-29):
 *
 * 1. A config fingerprint changed while turns stream on the context must not
 *    be ignored — the stale context is never handed to the next turn; the
 *    rotation happens after the active turns finish.
 * 2. A soft rotation (models.json content only) keeps live sessions alive;
 *    only a proxy-layer change (hard) disposes them together with the loopback
 *    proxies they talk through.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  RotatingContext,
  contextIdentityKey,
  piProxyFingerprint,
  planContextRotation,
} = require(path.join(__dirname, "..", "out", "runtime", "piContextRotation.js"));

const tick = () => new Promise((resolve) => setImmediate(resolve));

const ID_A = { content: "models-v1", proxies: "proxy-v1" };
/** models.json content changed (model list / limits / cache / codemode). */
const ID_CONTENT = { content: "models-v2", proxies: "proxy-v1" };
/** Loopback-proxy layer changed too (provider URL / TLS) — hard rotation. */
const ID_HARD = { content: "models-v3", proxies: "proxy-v2" };

/**
 * Fixture mirroring the wiring of `piTurnRunner.ts`: `disposeLiveSessions` is
 * `disposeAllPiChatSessions`, `closeProxies` closes the loopback listeners.
 */
function fixture() {
  const state = {
    created: [],
    disposedSessions: 0,
    closedProxies: 0,
    sessions: new Map([
      ["chat-a", { id: "chat-a" }],
      ["chat-b", { id: "chat-b" }],
    ]),
  };
  const rotator = new RotatingContext({
    create: async () => {
      const ctx = { name: `ctx-${state.created.length}` };
      state.created.push(ctx);
      return ctx;
    },
    closeProxies: async () => {
      state.closedProxies += 1;
    },
    disposeLiveSessions: () => {
      state.disposedSessions += 1;
      state.sessions.clear();
    },
  });
  return { state, rotator };
}

test("piProxyFingerprint tracks only the loopback-proxy layer", () => {
  const base = {
    providers: [
      { id: "p1", baseUrl: "https://gw/v1" },
      { id: "p2", baseUrl: "https://api.openai.com/v1" },
    ],
    caBundlePath: "/tmp/ca.pem",
    rejectUnauthorized: true,
  };
  assert.equal(piProxyFingerprint(base), piProxyFingerprint({ ...base }));
  // Model list / cache / codemode changes are models.json content — they must
  // NOT invalidate the proxies.
  assert.equal(
    piProxyFingerprint(base),
    piProxyFingerprint({
      ...base,
      models: [{ id: "m1", providerId: "p1", contextWindow: 200000 }],
      promptCache: { enabled: true },
      codemode: { enabled: true },
    })
  );
  // A changed provider target, CA bundle or TLS flag does.
  assert.notEqual(
    piProxyFingerprint(base),
    piProxyFingerprint({
      ...base,
      providers: [{ id: "p1", baseUrl: "https://other/v1" }],
    })
  );
  assert.notEqual(
    piProxyFingerprint(base),
    piProxyFingerprint({ ...base, caBundlePath: undefined })
  );
  assert.notEqual(
    piProxyFingerprint(base),
    piProxyFingerprint({ ...base, rejectUnauthorized: false })
  );
});

test("planContextRotation: only proxy-layer changes are hard", () => {
  assert.deepEqual(planContextRotation({ current: ID_A, next: ID_A }), {
    rotate: false,
    hard: false,
  });
  assert.deepEqual(planContextRotation({ current: ID_A, next: ID_CONTENT }), {
    rotate: true,
    hard: false,
  });
  assert.deepEqual(planContextRotation({ current: ID_A, next: ID_HARD }), {
    rotate: true,
    hard: true,
  });
  // Proxy layer changed with the same content fingerprint — still a hard
  // rotation (the loopback ports move).
  assert.deepEqual(
    planContextRotation({
      current: ID_A,
      next: { content: ID_A.content, proxies: "proxy-v2" },
    }),
    { rotate: true, hard: true }
  );
});

test("contextIdentityKey separates both layers", () => {
  assert.equal(contextIdentityKey(ID_A), contextIdentityKey({ ...ID_A }));
  assert.notEqual(contextIdentityKey(ID_A), contextIdentityKey(ID_CONTENT));
  assert.notEqual(contextIdentityKey(ID_A), contextIdentityKey({ content: ID_A.content, proxies: "x" }));
});

test("acquire builds the context once and reuses it while the identity matches", async () => {
  const { state, rotator } = fixture();
  const first = await rotator.acquire(ID_A);
  const second = await rotator.acquire({ ...ID_A });
  assert.equal(second, first);
  assert.equal(state.created.length, 1);
});

test("a fingerprint changed mid-turn is rotated before the next turn gets it", async () => {
  const { state, rotator } = fixture();
  const first = await rotator.acquire(ID_A);
  rotator.beginPrompt(); // a turn is streaming on the context
  const pending = rotator.acquire(ID_CONTENT); // the next turn
  let settled = false;
  pending.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    }
  );
  await tick();
  await tick();
  assert.equal(settled, false, "ротация ждёт конца активного хода");
  assert.equal(state.created.length, 1, "контекст не пересоздаётся под ходом");
  assert.equal(rotator.activeCount, 1);

  rotator.endPrompt(); // the active turn finished → rotation happens now
  const second = await pending;
  assert.equal(settled, true);
  assert.notEqual(second, first, "устаревший контекст не отдаётся новому ходу");
  assert.equal(state.created.length, 2);
  assert.equal(rotator.activeCount, 0);
});

test("rotation waits for EVERY active turn to finish", async () => {
  const { state, rotator } = fixture();
  await rotator.acquire(ID_A);
  rotator.beginPrompt();
  rotator.beginPrompt();
  const pending = rotator.acquire(ID_CONTENT);
  let settled = false;
  void pending.then(() => {
    settled = true;
  });
  rotator.endPrompt();
  await tick();
  assert.equal(settled, false, "второй ход ещё стримится");
  assert.equal(state.created.length, 1);
  rotator.endPrompt();
  await pending;
  assert.equal(state.created.length, 2);
});

test("soft rotation keeps live sessions and loopback proxies alive", async () => {
  const { state, rotator } = fixture();
  await rotator.acquire(ID_A);
  rotator.beginPrompt();
  const pending = rotator.acquire(ID_CONTENT);
  await tick();
  rotator.endPrompt();
  await pending;
  // Мягкая ротация: смена models.json не убивает live-сессии других чатов —
  // они продолжают работать на своём runtime и пересоздаются лениво в
  // runPiAgentTurn, когда их собственный fingerprint перестанет совпадать.
  assert.equal(state.sessions.size, 2);
  assert.equal(state.disposedSessions, 0);
  assert.equal(state.closedProxies, 0);
});

test("hard rotation (proxy layer) disposes live sessions and closes proxies", async () => {
  const { state, rotator } = fixture();
  await rotator.acquire(ID_A);
  const second = await rotator.acquire(ID_HARD);
  assert.notEqual(second, undefined);
  assert.equal(state.disposedSessions, 1);
  assert.equal(state.closedProxies, 1);
  assert.equal(state.sessions.size, 0);
});

test("concurrent acquires rebuild only once", async () => {
  const { state, rotator } = fixture();
  await rotator.acquire(ID_A);
  const [b1, b2] = await Promise.all([
    rotator.acquire(ID_CONTENT),
    rotator.acquire(ID_CONTENT),
  ]);
  assert.equal(b1, b2);
  assert.equal(state.created.length, 2, "одна ротация и одно пересоздание");
});

test("a failed build is retried on the next acquire", async () => {
  let calls = 0;
  const rotator = new RotatingContext({
    create: () => {
      calls += 1;
      if (calls === 1) throw new Error("models.json не собрался");
      return { ok: true };
    },
    closeProxies: () => undefined,
    disposeLiveSessions: () => undefined,
  });
  await assert.rejects(() => rotator.acquire(ID_A), /models.json/);
  const ctx = await rotator.acquire(ID_A);
  assert.equal(ctx.ok, true);
  assert.equal(calls, 2);
});

test("releaseAll tears down sessions and proxies regardless of turns", async () => {
  const { state, rotator } = fixture();
  await rotator.acquire(ID_A);
  rotator.beginPrompt();
  await rotator.releaseAll();
  assert.equal(state.disposedSessions, 1);
  assert.equal(state.closedProxies, 1);
  // The module stays reusable: the next acquire builds a fresh context.
  rotator.endPrompt();
  const fresh = await rotator.acquire(ID_A);
  assert.equal(fresh.name, "ctx-1");
});
