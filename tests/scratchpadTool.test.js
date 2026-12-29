const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("fs");
const os = require("os");

// Pure Node module — no vscode stub needed.
const OUT = path.join(__dirname, "..", "out");
const {
  createScratchpadTool,
  buildScratchpadMessage,
  loadScratchpad,
  renderScratchpad,
  SCRATCHPAD_TOOL,
} = require(path.join(OUT, "scratchpadTool.js"));

function makeTool(options) {
  let captured;
  createScratchpadTool((config) => {
    captured = config;
    return config;
  }, options);
  return captured;
}

function tempDirs() {
  return {
    root: fs.mkdtempSync(path.join(os.tmpdir(), "harbor-scratch-ws-")),
    baseDir: fs.mkdtempSync(path.join(os.tmpdir(), "harbor-scratch-store-")),
  };
}

test("scratchpad: set then get round-trips, render keeps owner labels", async () => {
  const { root, baseDir } = tempDirs();
  const tool = makeTool({ workspaceRoot: root, chatId: "chat-1", owner: "main", baseDir });
  await tool.execute({ action: "set", notes: { hypothesis: "maybe cache invalidation", checked: "tests pass locally" } }, {});
  const out = String(await tool.execute({ action: "get" }, {}));
  assert.match(out, /hypothesis: maybe cache invalidation/);
  assert.match(out, /checked: tests pass locally/);
  assert.ok(!out.includes("(main)"), "owner 'main' is not labeled");

  const child = makeTool({ workspaceRoot: root, chatId: "chat-1", owner: "sub-1", baseDir });
  await child.execute({ action: "set", notes: { "child-note": "found the bug in X" } }, {});
  const all = String(await tool.execute({ action: "get" }, {}));
  assert.match(all, /child-note \(sub-1\): found the bug in X/);
});

test("scratchpad: an agent cannot overwrite another agent's entry", async () => {
  const { root, baseDir } = tempDirs();
  const main = makeTool({ workspaceRoot: root, chatId: "chat-2", owner: "main", baseDir });
  await main.execute({ action: "set", notes: { shared: "root value" } }, {});
  const child = makeTool({ workspaceRoot: root, chatId: "chat-2", owner: "sub-2", baseDir });
  const out = String(await child.execute({ action: "set", notes: { shared: "child value" } }, {}));
  const entries = loadScratchpad(root, "chat-2", baseDir);
  assert.equal(entries.find((e) => e.key === "shared").value, "root value");
  assert.match(out, /another owner/);
});

test("scratchpad: clear drops own keys; clear-all empties the chat", async () => {
  const { root, baseDir } = tempDirs();
  const tool = makeTool({ workspaceRoot: root, chatId: "chat-3", owner: "main", baseDir });
  await tool.execute({ action: "set", notes: { a: "1", b: "2" } }, {});
  await tool.execute({ action: "clear", keys: ["a"] }, {});
  let entries = loadScratchpad(root, "chat-3", baseDir);
  assert.deepEqual(entries.map((e) => e.key), ["b"]);
  await tool.execute({ action: "clear" }, {});
  entries = loadScratchpad(root, "chat-3", baseDir);
  assert.equal(entries.length, 0);
});

test("scratchpad: values and keys are capped, entry count evicts oldest own notes", async () => {
  const { root, baseDir } = tempDirs();
  const tool = makeTool({ workspaceRoot: root, chatId: "chat-4", owner: "main", baseDir });
  const long = "x".repeat(900);
  const out = String(await tool.execute({ action: "set", notes: { k: long } }, {}));
  const entry = loadScratchpad(root, "chat-4", baseDir)[0];
  assert.ok(entry.value.length <= 500, `value capped, got ${entry.value.length}`);
  assert.match(out, /Saved 1 note/);

  for (let i = 0; i < 30; i++) {
    await tool.execute({ action: "set", notes: { [`key-${i}`.slice(0, 40)]: `v${i}` } }, {});
  }
  const entries = loadScratchpad(root, "chat-4", baseDir);
  assert.ok(entries.length <= 24, `entry cap, got ${entries.length}`);
});

test("scratchpad: context message — empty chat returns '', notes are injected", async () => {
  const { root, baseDir } = tempDirs();
  assert.equal(buildScratchpadMessage(root, "chat-5", baseDir), "");
  const tool = makeTool({ workspaceRoot: root, chatId: "chat-5", owner: "main", baseDir });
  await tool.execute({ action: "set", notes: { next: "run the failing test" } }, {});
  const message = buildScratchpadMessage(root, "chat-5", baseDir);
  assert.match(message, /Scratchpad \(working notes/);
  assert.match(message, /next: run the failing test/);
});

test("scratchpad: missing/corrupt store never throws, render of empty is explicit", () => {
  const { root, baseDir } = tempDirs();
  assert.deepEqual(loadScratchpad(root, "no-chat", baseDir), []);
  const storeDir = path.join(baseDir);
  fs.mkdirSync(path.join(storeDir, "scratchpad"), { recursive: true });
  fs.writeFileSync(path.join(storeDir, "scratchpad", "bad.json"), "{not json");
  assert.deepEqual(loadScratchpad(root, "bad", baseDir), []);
  assert.match(renderScratchpad([]), /is empty/);
});

test("scratchpad: tool contract (name, schema, description)", () => {
  const { root, baseDir } = tempDirs();
  const tool = makeTool({ workspaceRoot: root, chatId: "chat-6", baseDir });
  assert.equal(tool.name, SCRATCHPAD_TOOL);
  assert.deepEqual(tool.inputSchema.required, []);
  assert.deepEqual(tool.inputSchema.properties.action.enum, ["set", "get", "clear"]);
  assert.match(tool.description, /survive compaction/i);
});
