const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");

// harbor-core compiles to its committed `dist/` (npm run build:core) — the
// same entry the JetBrains sidecar ships.
const {
  createSidecarSession,
  createFrameWriter,
  LineFramer,
  DEFAULT_MAX_LINE_LENGTH,
} = require("../packages/harbor-core/dist/sidecar.js");

function memPorts() {
  return {
    secrets: {
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
    },
    settings: { get: () => undefined, set: async () => {} },
    workspace: { cwd: () => "/tmp/harbor-sidecar-test" },
    session: { load: async () => undefined, save: async () => {} },
  };
}

/** Minimal WritableStream double: records frames, drain is manual. */
function makeOutput(okResults) {
  const written = [];
  const drainWaiters = [];
  let writes = 0;
  return {
    written,
    writes: () => writes,
    frames: () =>
      written
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line)),
    write(chunk, cb) {
      const text = chunk == null ? "" : String(chunk);
      if (text.length > 0) {
        written.push(text);
      }
      writes += 1;
      if (cb) {
        cb();
      }
      return okResults && writes <= okResults.length
        ? okResults[writes - 1]
        : true;
    },
    once(event, fn) {
      if (event === "drain") {
        drainWaiters.push(fn);
      }
    },
    drain() {
      for (const fn of drainWaiters.splice(0)) {
        fn();
      }
    },
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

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

function sessionWith(extra = {}) {
  const out = makeOutput(extra.okResults);
  const exitCalls = [];
  const session = createSidecarSession({
    stdio: false,
    output: out,
    exit: (code) => exitCalls.push(code),
    ports: memPorts(),
    workspaceRoot: "/tmp/harbor-sidecar-test",
    ...extra.options,
  });
  return { session, out, exitCalls };
}

// ─── framing ───────────────────────────────────────────────────────────────

test("a line split across two chunks is framed and answered once", async () => {
  const { session, out } = sessionWith();
  const line = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" });
  session.onChunk(line.slice(0, 13));
  assert.deepEqual(out.frames(), [], "no partial line is dispatched");
  session.onChunk(line.slice(13) + "\n");
  await tick();

  const frames = out.frames();
  assert.equal(frames.length, 1);
  assert.equal(frames[0].id, 7);
  assert.equal(frames[0].result.ok, true);
});

test("a multi-byte character split across Buffer chunks survives", async () => {
  const saved = [];
  const { session, out } = sessionWith();
  session.core.getPorts().session.save = async (store) => saved.push(store);
  const line = Buffer.from(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 8,
      method: "session.save",
      params: { store: { note: "привет" } },
    })}\n`,
    "utf8"
  );
  // Split in the middle of the two-byte "п".
  const cut = line.indexOf(0xd0) + 1;
  session.onChunk(line.subarray(0, cut));
  session.onChunk(line.subarray(cut));
  await tick();

  assert.deepEqual(saved, [{ note: "привет" }]);
  const frame = out.frames().find((f) => f.id === 8);
  assert.ok(frame, "request is answered");
  assert.equal(frame.result.ok, true);
});

test("invalid JSON → -32700 with id null", async () => {
  const { session, out } = sessionWith();
  session.onChunk('{"jsonrpc":"2.0","id":1,"method":\n');
  await tick();
  const frames = out.frames();
  assert.equal(frames.length, 1);
  assert.equal(frames[0].id, null);
  assert.equal(frames[0].error.code, -32700);
  assert.ok(frames[0].error.message.length > 0);
});

test("request without method → -32600 Invalid Request", async () => {
  const { session, out } = sessionWith();
  session.onChunk('{"jsonrpc":"2.0","id":3}\n');
  session.onChunk("42\n");
  await tick();
  const frames = out.frames();
  assert.equal(frames.length, 2);
  assert.deepEqual(frames[0], {
    jsonrpc: "2.0",
    id: 3,
    error: { code: -32600, message: "Invalid Request" },
  });
  assert.equal(frames[1].id, null);
  assert.equal(frames[1].error.code, -32600);
});

test("notification (no id) is executed but never answered", async () => {
  const { session, out } = sessionWith();
  session.onChunk('{"jsonrpc":"2.0","method":"ping"}\n');
  session.onChunk('{"jsonrpc":"2.0","method":"no.such.method"}\n');
  session.onChunk('{"jsonrpc":"2.0","method":"session.save","params":{}}\n');
  await tick();
  assert.deepEqual(out.frames(), [], "notifications produce no response");
});

test("method error → -32000 with message; typed params error → -32602", async () => {
  const { session, out } = sessionWith();
  session.onChunk('{"jsonrpc":"2.0","id":9,"method":"no.such.method"}\n');
  session.onChunk('{"jsonrpc":"2.0","id":10,"method":"session.save","params":{}}\n');
  await tick();

  const frames = out.frames();
  assert.equal(frames.length, 2);
  assert.equal(frames[0].id, 9);
  assert.equal(frames[0].error.code, -32000);
  assert.match(String(frames[0].error.message), /Unknown sidecar method/);
  assert.equal(frames[1].id, 10);
  assert.equal(frames[1].error.code, -32602);
  assert.match(String(frames[1].error.message), /params\.store/);
});

test("oversized line: one error, no unbounded buffer growth, stream recovers", async () => {
  const { session, out } = sessionWith({
    options: { maxLineLength: 64 },
  });
  for (let i = 0; i < 50; i++) {
    session.onChunk("x".repeat(4096));
    assert.ok(
      session.bufferedLength() <= 64,
      "the framer never buffers more than the line limit"
    );
  }
  await tick();

  const errors = out.frames().filter((f) => f.error);
  assert.equal(errors.length, 1, "one overflow report, not one per chunk");
  assert.equal(errors[0].id, null);
  assert.equal(errors[0].error.code, -32700);
  assert.equal(session.bufferedLength(), 0);

  // End of the oversized line, then normal traffic again.
  session.onChunk("\n");
  session.onChunk('{"jsonrpc":"2.0","id":11,"method":"ping"}\n');
  await tick();
  const recovered = out.frames().find((f) => f.id === 11);
  assert.ok(recovered, "framing recovers after an oversized line");
  assert.equal(recovered.result.ok, true);
});

test("LineFramer: default limit and split-line accumulation", () => {
  const overflows = [];
  const framer = new LineFramer({ onOverflow: (info) => overflows.push(info) });
  assert.equal(DEFAULT_MAX_LINE_LENGTH, 64 * 1024 * 1024);
  assert.deepEqual(framer.push("abc\ndef\n"), ["abc", "def"]);
  assert.deepEqual(framer.push("ghi"), []);
  assert.equal(framer.bufferedLength(), 3);
  assert.deepEqual(framer.push("\n"), ["ghi"]);
  assert.equal(framer.bufferedLength(), 0);
  assert.deepEqual(overflows, []);
});

// ─── write queue / backpressure ────────────────────────────────────────────

test("write queue holds the next frame until the consumer drains", async () => {
  const out = makeOutput([false, true]);
  const writer = createFrameWriter(out);

  const first = writer.write({ jsonrpc: "2.0", id: 1, result: { seq: 1 } });
  const second = writer.write({ jsonrpc: "2.0", id: 2, result: { seq: 2 } });

  await tick();
  assert.equal(out.written.length, 1, "second frame waits for drain");
  assert.equal(writer.pending(), 2, "both frames are still outstanding");

  out.drain();
  await first;
  await second;
  await writer.flush();

  const ids = out.frames().map((f) => f.id);
  assert.deepEqual(ids, [1, 2], "frame order is preserved");
  assert.equal(writer.pending(), 0);
});

test("flush() does not cut a queued write in half", async () => {
  const out = makeOutput();
  const writer = createFrameWriter(out);
  void writer.write({ jsonrpc: "2.0", id: 1, result: 1 });
  void writer.write({ jsonrpc: "2.0", id: 2, result: 2 });
  await writer.flush();
  assert.deepEqual(
    out.frames().map((f) => f.id),
    [1, 2],
    "flush waits for every queued frame"
  );
});

// ─── graceful shutdown on stdin end ─────────────────────────────────────────

test("stdin end: turn is aborted once, frames flushed, exit 0, no timers left", async () => {
  const out = makeOutput();
  const exitCalls = [];
  const session = createSidecarSession({
    stdio: false,
    output: out,
    exit: (code) => {
      exitCalls.push({ code, framesAtExit: out.frames() });
    },
    ports: memPorts(),
    workspaceRoot: "/tmp/harbor-sidecar-test",
    turnRunner: hangingRunner(),
  });

  session.onChunk(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "turn.start",
      params: { model: "m", text: "hi" },
    })}\n`
  );
  await tick();
  assert.equal(
    out.frames().filter((f) => f.method === "turn.idle").length,
    0,
    "turn is still running"
  );

  // Shutdown path must not arm timers it never clears.
  const created = [];
  const cleared = new Set();
  const realSetTimeout = global.setTimeout;
  const realClearTimeout = global.clearTimeout;
  global.setTimeout = (...args) => {
    const t = realSetTimeout(...args);
    created.push(t);
    return t;
  };
  global.clearTimeout = (t) => {
    cleared.add(t);
    return realClearTimeout(t);
  };
  try {
    await session.dispose();
    await session.dispose(); // idempotent
  } finally {
    global.setTimeout = realSetTimeout;
    global.clearTimeout = realClearTimeout;
  }

  assert.equal(exitCalls.length, 1, "exactly one exit");
  assert.equal(exitCalls[0].code, 0);
  assert.ok(
    created.every((t) => cleared.has(t)),
    "dispose leaves no dangling timers"
  );

  // The abort event was written BEFORE the process exits (flush, no cut).
  const idlesAtExit = exitCalls[0].framesAtExit.filter(
    (f) => f.method === "turn.idle"
  );
  assert.equal(idlesAtExit.length, 1);
  assert.equal(idlesAtExit[0].params.reason, "abort");

  // The runner settles only now — still exactly one idle, no second event.
  await tick();
  const idles = out.frames().filter((f) => f.method === "turn.idle");
  assert.equal(idles.length, 1, "a late runner cannot emit a second turn.idle");
});

test("input stream end (stdin EOF) triggers the same graceful shutdown", async () => {
  const input = new PassThrough();
  const out = makeOutput();
  let resolveExited;
  const exited = new Promise((resolve) => {
    resolveExited = resolve;
  });
  const exitCalls = [];
  const session = createSidecarSession({
    input,
    output: out,
    exit: (code) => {
      exitCalls.push(code);
      resolveExited();
    },
    ports: memPorts(),
    workspaceRoot: "/tmp/harbor-sidecar-test",
    turnRunner: hangingRunner(),
  });

  input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
  await tick();
  input.end();
  await exited;

  assert.deepEqual(exitCalls, [0]);
  const frames = out.frames();
  assert.ok(
    frames.some((f) => f.id === 1 && f.result && f.result.ok === true),
    "the answer was flushed before exit"
  );
  assert.equal(session.bufferedLength(), 0);
});
