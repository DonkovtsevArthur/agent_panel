const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const fs = require("fs");
const os = require("os");

// `verifyEditsTool` (via turnDiffTool) pulls in turnContext → `vscode`;
// alias the headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  createTurnDiffTool,
  TURN_DIFF_TOOL,
  noteTurnCheckpointRunCount,
} = require(path.join(OUT, "turnDiffTool.js"));
const {
  savePiCheckpoint,
} = require(path.join(OUT, "piCheckpoints.js"));
const {
  withTurnEditedPaths,
  noteTurnEditedPath,
} = require(path.join(OUT, "verifyEditsTool.js"));

function makeTool(options) {
  let captured;
  createTurnDiffTool((config) => {
    captured = config;
    return config;
  }, options);
  return captured;
}

test("turn_diff: name, read-only shape and description contract", () => {
  const tool = makeTool({ chatId: "chat-1", cwd: process.cwd() });
  assert.equal(tool.name, TURN_DIFF_TOOL);
  assert.equal(tool.inputSchema.required.length, 0);
  assert.match(tool.description, /checkpoint/);
});

test("turn_diff: no edits this turn → says nothing to diff", async () => {
  const tool = makeTool({ chatId: "chat-none", cwd: process.cwd() });
  const out = await tool.execute({}, {});
  assert.match(String(out), /No files were edited/);
});

test("turn_diff: diffs the turn's edited files against the run checkpoint", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-turndiff-"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-turndiff-store-"));
  const chatId = "chat-2";
  // Snapshot taken before the edit.
  fs.writeFileSync(path.join(workspace, "a.txt"), "one\ntwo\n");
  const manifest = await savePiCheckpoint({ cwd: workspace, chatId, root });
  assert.ok(manifest, "checkpoint saved");
  noteTurnCheckpointRunCount(chatId, manifest.runCount);
  // The turn's edit.
  fs.writeFileSync(path.join(workspace, "a.txt"), "one\nTWO\n");
  fs.writeFileSync(path.join(workspace, "new.txt"), "fresh\n");

  const tool = makeTool({ chatId, cwd: workspace, checkpointRoot: root });
  const edited = new Set();
  const out = await withTurnEditedPaths(edited, async () => {
    noteTurnEditedPath(path.join(workspace, "a.txt"));
    noteTurnEditedPath("new.txt");
    return String(await tool.execute({}, {}));
  });

  assert.match(out, /## .*a\.txt/);
  assert.ok(out.includes("-two"), out);
  assert.ok(out.includes("+TWO"), out);
  assert.match(out, /new\.txt \(new file — not in the checkpoint\)/);
  assert.ok(out.includes("+fresh"), out);
});

test("turn_diff: worktree matches the snapshot → no differences", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-turndiff-"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-turndiff-store-"));
  const chatId = "chat-3";
  fs.writeFileSync(path.join(workspace, "same.txt"), "stable\n");
  const manifest = await savePiCheckpoint({ cwd: workspace, chatId, root });
  noteTurnCheckpointRunCount(chatId, manifest.runCount);

  const tool = makeTool({ chatId, cwd: workspace, checkpointRoot: root });
  const out = await withTurnEditedPaths(new Set(), async () => {
    noteTurnEditedPath("same.txt");
    return String(await tool.execute({}, {}));
  });
  assert.match(out, /No differences/);
});

test("turn_diff: without any checkpoint it degrades to an actionable message", async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-turndiff-"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-turndiff-store-"));
  const tool = makeTool({ chatId: "chat-missing", cwd: workspace, checkpointRoot: root });
  const out = await withTurnEditedPaths(new Set(), async () => {
    noteTurnEditedPath("whatever.txt");
    return String(await tool.execute({}, {}));
  });
  assert.match(out, /Cannot diff against a checkpoint/);
});
