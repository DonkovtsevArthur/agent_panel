const test = require("node:test");
const assert = require("node:assert/strict");

// harbor-core compiles to its committed `dist/` (npm run build:core) — the
// same entry the JetBrains sidecar ships.
const {
  HarborCore,
  InvalidParamsError,
} = require("../packages/harbor-core/dist/harborCore.js");

function memPorts(overrides = {}) {
  return {
    secrets: {
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
    },
    settings: { get: () => undefined, set: async () => {} },
    workspace: { cwd: () => "/tmp/harbor-core-test" },
    session: { load: async () => undefined, save: async () => {} },
    ...overrides,
  };
}

function recorder() {
  const events = [];
  return {
    events,
    handler: (event, params) => events.push({ event, params }),
    idles: () => events.filter((e) => e.event === "turn.idle"),
    webview: (type) =>
      events.filter(
        (e) => e.event === "hostToWebview" && e.params && e.params.type === type
      ),
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Runner that stays alive until its AbortSignal fires. */
function hangingRunner() {
  return (_params, _emit, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve({ ok: false, error: "aborted" });
        return;
      }
      signal.addEventListener(
        "abort",
        () => resolve({ ok: false, error: "aborted" }),
        { once: true }
      );
    });
}

// ─── P1: turn lifecycle ─────────────────────────────────────────────────────

test("parallel turn.start: second is rejected, first finishes normally", async () => {
  const rec = recorder();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const core = new HarborCore(memPorts(), {
    turnRunner: async () => {
      await gate;
      return { ok: true };
    },
    onEvent: rec.handler,
  });

  const first = core.handleMethod("turn.start", { model: "m", text: "hello" });
  const second = core.handleMethod("turn.start", { model: "m", text: "again" });

  const secondResult = await second;
  assert.equal(secondResult.ok, false);
  assert.match(String(secondResult.error), /already running/i);
  assert.equal(secondResult.code, "turnBusy");

  // The host is told explicitly (so it can abort or drop the request),
  // and the running turn is NOT aborted by the parallel start.
  const busy = rec.events.filter((e) => e.event === "turn.busy");
  assert.equal(busy.length, 1);
  assert.equal(busy[0].params.code, "turnBusy");
  assert.equal(rec.idles().length, 0, "running turn must not idle early");

  release();
  const firstResult = await first;
  assert.equal(firstResult.ok, true);

  const idles = rec.idles();
  assert.equal(idles.length, 1, "exactly one turn.idle for the finished turn");
  assert.equal(idles[0].params.reason, "done");

  // The slot is free again after the turn finished.
  const third = await core.handleMethod("turn.start", { model: "m", text: "next" });
  assert.equal(third.ok, true);
  assert.equal(rec.idles().length, 2);
});

test("turn.abort: exactly one turn.idle, even when the runner settles late", async () => {
  const rec = recorder();
  const core = new HarborCore(memPorts(), {
    turnRunner: hangingRunner(),
    onEvent: rec.handler,
  });

  const turn = core.handleMethod("turn.start", { model: "m", text: "hi" });
  await tick();

  const abortResult = await core.handleMethod("turn.abort", {});
  assert.deepEqual(abortResult, { ok: true, aborted: true });
  assert.equal(rec.idles().length, 1);
  assert.equal(rec.idles()[0].params.reason, "abort");

  // A repeated abort is a no-op and never re-emits.
  const again = await core.handleMethod("turn.abort", {});
  assert.deepEqual(again, { ok: true, aborted: false });
  assert.equal(rec.idles().length, 1);

  // The runner settles only now (late) — still exactly one idle and no
  // contradictory turn.failed after the abort.
  const result = await turn;
  assert.equal(result.ok, false);
  assert.equal(result.error, "turn aborted");
  assert.equal(rec.idles().length, 1);
  assert.equal(
    rec.events.filter((e) => e.event === "turn.failed").length,
    0,
    "a late runner result must not report failure after an abort"
  );
});

test("dispose() aborts the active turn with a single idle event", async () => {
  const rec = recorder();
  const core = new HarborCore(memPorts(), {
    turnRunner: hangingRunner(),
    onEvent: rec.handler,
  });

  const turn = core.handleMethod("turn.start", { model: "m", text: "hi" });
  await tick();
  core.dispose();
  core.dispose();
  assert.equal(rec.idles().length, 1);
  assert.equal(rec.idles()[0].params.reason, "abort");
  assert.deepEqual(await core.handleMethod("turn.abort", {}), {
    ok: true,
    aborted: false,
  });
  await turn;
  assert.equal(rec.idles().length, 1);
});

test("turn.abort works while a turn runs (no dispatch deadlock)", async () => {
  const rec = recorder();
  const core = new HarborCore(memPorts(), {
    turnRunner: hangingRunner(),
    onEvent: rec.handler,
  });

  const turn = core.handleMethod("turn.start", { model: "m", text: "hi" });
  await tick();
  const abortResult = await Promise.race([
    core.handleMethod("turn.abort", {}),
    new Promise((resolve) => setTimeout(() => resolve("TIMEOUT"), 2000)),
  ]);
  assert.notEqual(abortResult, "TIMEOUT", "turn.abort must not queue behind the running turn");
  assert.deepEqual(abortResult, { ok: true, aborted: true });
  await turn;
});

test("handleMethod is serialized: no interleaving of concurrent calls", async () => {
  const order = [];
  let releaseSave;
  const saveGate = new Promise((resolve) => {
    releaseSave = resolve;
  });
  const core = new HarborCore(
    memPorts({
      session: {
        load: async () => undefined,
        save: async () => {
          order.push("save:start");
          await saveGate;
          order.push("save:end");
        },
      },
      settings: {
        get: () => {
          order.push("get");
          return 1;
        },
        set: async () => {},
      },
    }),
    { onEvent: () => {} }
  );

  const save = core.handleMethod("session.save", { store: { a: 1 } });
  const get = core.handleMethod("config.get", { key: "k" });
  releaseSave();
  await Promise.all([save, get]);
  assert.deepEqual(order, ["save:start", "save:end", "get"]);
});

// ─── P2: no turnRunner → structured runFailed ───────────────────────────────

test("turn.start without turnRunner: structured runFailed with text", async () => {
  const rec = recorder();
  const core = new HarborCore(memPorts(), { onEvent: rec.handler });

  const result = await core.handleMethod("turn.start", { model: "m", text: "hi" });
  assert.equal(result.ok, false);
  assert.ok(String(result.error).length > 0);

  const runFailed = rec.webview("runFailed");
  assert.equal(runFailed.length, 1, "panel gets a runFailed card");
  assert.equal(typeof runFailed[0].params.text, "string");
  assert.ok(
    runFailed[0].params.text.length > 0,
    "runFailed carries the reason in msg.text"
  );

  const idles = rec.idles();
  assert.equal(idles.length, 1);
  assert.equal(idles[0].params.reason, "failed");

  // Not wired does not leave the core "busy".
  assert.deepEqual(await core.handleMethod("turn.abort", {}), {
    ok: true,
    aborted: false,
  });
});

// ─── P3: params validation ──────────────────────────────────────────────────

test("params validation: typed InvalidParamsError instead of deep crashes", async () => {
  const saved = [];
  const core = new HarborCore(
    memPorts({
      session: {
        load: async () => undefined,
        save: async (store) => saved.push(store),
      },
      settings: { get: (key) => `v:${key}`, set: async () => {} },
    }),
    { onEvent: () => {} }
  );

  const isInvalidParams = (err) => {
    assert.ok(err instanceof InvalidParamsError, `expected InvalidParamsError, got ${err}`);
    assert.equal(err.code, "invalidParams");
    assert.equal(err.rpcCode, -32602);
    return true;
  };

  // session.save without store used to reach writeFile(JSON.stringify(undefined))
  // and die with ERR_INVALID_ARG_TYPE.
  await assert.rejects(
    () => core.handleMethod("session.save", {}),
    (err) => isInvalidParams(err) && /params\.store/.test(err.message)
  );
  await assert.rejects(
    () => core.handleMethod("session.save", { store: null }),
    isInvalidParams
  );
  await assert.rejects(
    () => core.handleMethod("session.save", { store: "nope" }),
    isInvalidParams
  );
  await assert.rejects(
    () => core.handleMethod("session.save"),
    isInvalidParams
  );

  await assert.rejects(
    () => core.handleMethod("config.get", {}),
    (err) => isInvalidParams(err) && /params\.key/.test(err.message)
  );
  await assert.rejects(
    () => core.handleMethod("config.get", { key: "  " }),
    isInvalidParams
  );
  await assert.rejects(
    () => core.handleMethod("config.set", { value: 1 }),
    (err) => isInvalidParams(err) && /params\.key/.test(err.message)
  );

  await assert.rejects(
    () => core.handleMethod("turn.start", { text: "hi" }),
    (err) => isInvalidParams(err) && /params\.model/.test(err.message)
  );
  await assert.rejects(
    () => core.handleMethod("turn.start", { model: "m" }),
    (err) => isInvalidParams(err) && /params\.text/.test(err.message)
  );
  await assert.rejects(
    () => core.handleMethod("turn.start", {}),
    isInvalidParams
  );
  await assert.rejects(
    () => core.handleMethod("turn.start", { model: "m", text: "   " }),
    isInvalidParams
  );

  assert.deepEqual(saved, [], "invalid session.save must never reach the store");

  // Valid calls still work.
  assert.deepEqual(await core.handleMethod("session.save", { store: { a: 1 } }), {
    ok: true,
  });
  assert.deepEqual(saved, [{ a: 1 }]);
  assert.deepEqual(await core.handleMethod("config.get", { key: "k" }), {
    value: "v:k",
  });
  assert.deepEqual(await core.handleMethod("config.set", { key: "k", value: 2 }), {
    ok: true,
  });
});

// ─── webview.handle routing is not the core's business ──────────────────────

test("webview.handle returns a structured host-adapter error", async () => {
  const core = new HarborCore(memPorts(), { onEvent: () => {} });
  const result = await core.handleMethod("webview.handle", { type: "ready" });
  assert.equal(result.ok, false);
  assert.match(String(result.error), /IDE host adapter/);
});
