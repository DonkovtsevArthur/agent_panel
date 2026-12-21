const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { getConfig } = require(path.join(OUT, "config.js"));

test("headless stub reads nested subagent limit keys (WebStorm settings.json)", () => {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: {
      agentPanel: {
        subagents: {
          maxConcurrent: 2,
          timeoutMs: 500,
          maxResultChars: 20000,
          maxDepth: 2,
        },
      },
    },
  });
  const sub = getConfig().subagents;
  assert.equal(sub.maxConcurrent, 2);
  assert.equal(sub.timeoutMs, 500);
  assert.equal(sub.maxResultChars, 20000);
  assert.equal(sub.maxDepth, 2);
});

test("headless stub maps flat camelCase panel settings to subagent limit keys", () => {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: {
      agentPanel: {
        subagentsEnabled: true,
        subagentsMaxConcurrent: 3,
        subagentsTimeoutMs: 700,
        subagentsMaxResultChars: 21000,
        subagentsMaxDepth: 2,
      },
    },
  });
  const sub = getConfig().subagents;
  assert.equal(sub.maxConcurrent, 3);
  assert.equal(sub.timeoutMs, 700);
  assert.equal(sub.maxResultChars, 21000);
  assert.equal(sub.maxDepth, 2);
});

test("headless stub ignores out-of-range values via getConfig clamps", () => {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: {
      agentPanel: {
        subagentsMaxConcurrent: 0,
        subagentsTimeoutMs: 999999999,
        subagentsMaxResultChars: 1,
        subagentsMaxDepth: 99,
      },
    },
  });
  const sub = getConfig().subagents;
  assert.equal(sub.maxConcurrent, 1);
  assert.equal(sub.timeoutMs, 3600000);
  assert.equal(sub.maxResultChars, 1000);
  assert.equal(sub.maxDepth, 2);
});
