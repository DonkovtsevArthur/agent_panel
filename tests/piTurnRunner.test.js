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

const { nextTruncatedRound } = require(path.join(OUT, "runtime/piTurnRunner.js"));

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
