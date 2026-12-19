// DoS-hardening regression tests for `extractStackFrames` (audit fix #5):
// the scanner must stay fast on adversarial input (no quadratic lazy-regex
// backtracking) and still parse real Java / Python / Node / Go stack traces.

const test = require("node:test");
const assert = require("node:assert/strict");

const { extractStackFrames } = require("../out/stackTrace.js");

const framesOf = (text) =>
  extractStackFrames(text).map((f) => `${f.file}:${f.line}`);

test("extractStackFrames parses Node stack traces and drops node internals", () => {
  const trace = [
    "Error: boom",
    "    at fn (/work/proj/src/app.js:12:34)",
    "    at run (/work/proj/src/index.ts:3:7)",
    "    at node:internal/modules/cjs/loader.js:10:20",
  ].join("\n");
  assert.deepEqual(framesOf(trace), [
    "/work/proj/src/app.js:12",
    "/work/proj/src/index.ts:3",
  ]);
});

test("extractStackFrames parses Java stack traces", () => {
  const trace = [
    'Exception in thread "main" java.lang.NullPointerException',
    "\tat com.example.App.run(App.java:42)",
    "\tat com.example.App.main(App.java:10)",
    "Caused by: java.io.IOException: x",
  ].join("\n");
  assert.deepEqual(framesOf(trace), ["App.java:42", "App.java:10"]);
});

test("extractStackFrames parses Python tracebacks", () => {
  const trace = [
    "Traceback (most recent call last):",
    '  File "/app/services/api.py", line 42, in handler',
    '    raise ValueError("x")',
    '  File "/app/main.py", line 7, in <module>',
  ].join("\n");
  assert.deepEqual(framesOf(trace), [
    "/app/services/api.py:42",
    "/app/main.py:7",
  ]);
});

test("extractStackFrames parses Go panics", () => {
  const trace = [
    "panic: something bad",
    "",
    "\tgoroutine 1 [running]:",
    "\tmain.do()",
    "\t\t/app/cmd/main.go:42 +0x1a",
  ].join("\n");
  assert.deepEqual(framesOf(trace), ["/app/cmd/main.go:42"]);
});

test("extractStackFrames reads file:line mentions out of prose (deduped)", () => {
  const text =
    "see src/api/service.py:12 for details, already fixed in src/api/service.py:12";
  assert.deepEqual(framesOf(text), ["src/api/service.py:12"]);
});

test("extractStackFrames normalizes Windows paths", () => {
  const text = "error at C:\\proj\\src\\a.py:3";
  assert.deepEqual(framesOf(text), ["C:/proj/src/a.py:3"]);
});

test("extractStackFrames caps the number of frames", () => {
  const trace = Array.from(
    { length: 60 },
    (_, i) => `    at f (/w/f${i}.js:${i + 1}:1)`
  ).join("\n");
  assert.equal(extractStackFrames(trace).length, 30);
});

test("extractStackFrames is linear on adversarial file.js: fragments", () => {
  // ~160 KB of fragments without a valid `:line:col` — the old lazy-regex scan
  // took seconds here and blocked the event loop.
  const evil = "file.js:".repeat(20_000);
  const started = Date.now();
  const frames = extractStackFrames(evil);
  const elapsed = Date.now() - started;
  assert.deepEqual(frames, []);
  assert.ok(elapsed < 2000, `scan took ${elapsed}ms`);
});

test("extractStackFrames stays fast on bulk invalid frames", () => {
  // Valid `:line:col` shapes but every frame is rejected (line 0 / internals).
  const evil = "node:internal/a.js:0:0x.js:0:0".repeat(4_000);
  const started = Date.now();
  const frames = extractStackFrames(evil);
  const elapsed = Date.now() - started;
  assert.deepEqual(frames, []);
  assert.ok(elapsed < 2000, `scan took ${elapsed}ms`);
});

test("extractStackFrames scans the head and the tail of oversized input", () => {
  const head = "Error: x\n    at head (/w/head.js:1:1)\n";
  const tail = "\n    at tail (/w/tail.js:2:2)\n";
  const big = head + "file.js:".repeat(30_000) + tail;
  assert.ok(big.length > 200_000, "input exceeds the scan budget");
  const started = Date.now();
  const frames = extractStackFrames(big);
  const elapsed = Date.now() - started;
  assert.deepEqual(
    frames.map((f) => `${f.file}:${f.line}`),
    ["/w/head.js:1", "/w/tail.js:2"]
  );
  assert.ok(elapsed < 2000, `scan took ${elapsed}ms`);
});
