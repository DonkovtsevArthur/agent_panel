const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  compactTextForRetry,
  compactTruncatedToolArgsDraft,
  isOutputLimitToolError,
  lowerPiThinkingLevel,
  nextTruncatedRound,
} = require(path.join(OUT, "runtime/piTurnRunner.js"));

// FR-AUT-09: the «continue from the cut» nudge must reflect only the LAST
// message of the round — an intermediate `length` cut must not inject
// «Продолжи с места обрыва» into an answer that later completed.
test("only the last message of a round decides the truncated-resume", () => {
  let truncatedRound = nextTruncatedRound(undefined);
  truncatedRound = nextTruncatedRound("length"); // intermediate message was cut
  truncatedRound = nextTruncatedRound("stop"); // …but the round ended complete
  assert.equal(
    truncatedRound,
    false,
    "a completed final message needs no resume"
  );

  assert.equal(nextTruncatedRound("length"), true, "a cut final message resumes");
  assert.equal(nextTruncatedRound("stop"), false);
});

test("output-limit tool errors are recognized for adaptive retry", () => {
  assert.equal(
    isOutputLimitToolError(
      'Tool call "spawn_agent" was not executed: the response hit the output token limit, so its arguments may be truncated. Re-issue the tool call with complete arguments.'
    ),
    true
  );
  assert.equal(isOutputLimitToolError("Command failed"), false);
  assert.equal(isOutputLimitToolError(""), false);
});

test("adaptive retry lowers thinking instead of raising max_tokens", () => {
  assert.equal(lowerPiThinkingLevel("high"), "low");
  assert.equal(lowerPiThinkingLevel("xhigh"), "low");
  assert.equal(lowerPiThinkingLevel("medium"), "low");
  assert.equal(lowerPiThinkingLevel("low"), "off");
  assert.equal(lowerPiThinkingLevel("off"), undefined);
  assert.equal(lowerPiThinkingLevel(undefined), undefined);
});

test("retry compaction normalizes whitespace and cuts at a boundary", () => {
  assert.equal(
    compactTextForRetry("  line one\n\n\n\nline   two\tthree  ", 100),
    "line one\n\nline two three"
  );
  const long = "First sentence. Second sentence is long. ".repeat(20);
  const compacted = compactTextForRetry(long, 80);
  assert.ok(compacted.length <= 81);
  assert.ok(compacted.endsWith("…"));
  assert.ok(compacted.startsWith("First sentence."));
  assert.ok(!compacted.includes("  "));
});

test("truncated spawn_agent args get a compressed draft", () => {
  const draft = compactTruncatedToolArgsDraft("spawn_agent", {
    role: "explorer",
    task: "Find where auth is configured.\n\n\n\nThen   report paths. " + "x".repeat(1000),
  });
  assert.match(draft, /^role: explorer\n/);
  assert.match(draft, /task: Find where auth is configured\./);
  assert.ok(draft.length < 700, "draft stays compact");
  assert.equal(
    compactTruncatedToolArgsDraft("read", { path: "/very/long/path" }),
    '{"path":"/very/long/path"}'
  );
});
