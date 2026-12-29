const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("fs");
const os = require("os");

const OUT = path.join(__dirname, "..", "out");
const { createRecallTool, RECALL_TOOL } = require(path.join(OUT, "recallTool.js"));
const { workspaceStateDir } = require(path.join(OUT, "learnedErrors.js"));

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-recall-"));
}

function makeTool(options) {
  return createRecallTool((cfg) => cfg, options);
}

function writeMemory(root, facts) {
  fs.mkdirSync(path.join(root, ".harbor"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".harbor", "memory.md"),
    `# Harbor project memory\n\n${facts.map((f) => `- ${f}\n`).join("")}`
  );
}

function writeFailures(workspaceRoot, baseDir, failures) {
  const dir = workspaceStateDir(workspaceRoot, baseDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "learned-errors.json"),
    JSON.stringify({ root: workspaceRoot, failures })
  );
}

const F1 = "[command] Compile the extension with npm run compile";
const F2 = "[convention] Panel UI sources live in media/src/panel";
const F3 = "[pitfall] Never edit media/panel.js directly, run the panel build first";

const E1 = {
  sig: "run_commands|npm err n missing script n build",
  toolName: "run_commands",
  error: "npm ERR! missing script: build",
  paths: ["package.json"],
  count: 4,
  chats: ["chat-a", "chat-b"],
  firstTs: 1700000000000,
  lastTs: 1700000600000,
};
const E2 = {
  sig: "read_files|enoent no such file",
  toolName: "read_files",
  error: "ENOENT: no such file src/panel/old.js",
  paths: ["src/panel/old.js"],
  count: 3,
  chats: ["chat-a"],
  firstTs: 1700000000000,
  lastTs: 1700000600000,
};

/** Temp workspace with memory facts and learned failures. */
function seedWorkspace() {
  const root = tmpDir();
  const baseDir = tmpDir();
  writeMemory(root, [F1, F2, F3]);
  writeFailures(root, baseDir, [E1, E2]);
  return { root, baseDir };
}

function sectionOf(text, title) {
  const start = text.indexOf(`## ${title}`);
  assert.ok(start >= 0, `missing section ${title}`);
  const rest = text.slice(start + title.length + 3);
  const stop = rest.indexOf("\n## ");
  return stop >= 0 ? rest.slice(0, stop) : rest;
}

test("recall ranks memory facts by distinct matched terms and drops unrelated ones", async () => {
  const { root, baseDir } = seedWorkspace();
  const out = await makeTool({ workspaceRoot: root, baseDir }).execute({
    query: "panel build",
  });
  const memory = sectionOf(out, "Project memory");
  // F3 matches both terms, F2 only one: score desc puts F3 first.
  assert.ok(memory.includes(F3));
  assert.ok(memory.includes(F2));
  assert.ok(memory.indexOf(F3) < memory.indexOf(F2), "F3 (2 terms) must rank above F2 (1 term)");
  // F1 matches none of the query terms and must not show up.
  assert.ok(!memory.includes("npm run compile"));

  // Several terms: prefer entries matching >= half the terms (2 of 3 here),
  // so the 1-term match is dropped even though it matched something.
  const strong = await makeTool({ workspaceRoot: root, baseDir }).execute({
    query: "panel build first",
  });
  const strongMemory = sectionOf(strong, "Project memory");
  assert.ok(strongMemory.includes(F3));
  assert.ok(!strongMemory.includes(F2), "1-term match must lose to the 3-term match");
  // Combined ranking: 1-term failure matches lose to the strong memory hit too.
  assert.ok(strong.includes("No matches in learned failures."));
});

test("recall falls back to any-term matches when nothing matches half the terms", async () => {
  const { root, baseDir } = seedWorkspace();
  const out = await makeTool({ workspaceRoot: root, baseDir }).execute({
    query: "panel zzz yyy",
  });
  const memory = sectionOf(out, "Project memory");
  assert.ok(memory.includes(F2) && memory.includes(F3), "both 1-term facts shown on fallback");
  assert.ok(!memory.includes("npm run compile"));
  const failures = sectionOf(out, "Learned tool failures");
  assert.ok(failures.includes("read_files"), "1-term failure match shown on fallback");
});

test("recall matches learned failures by error text, tool name and paths", async () => {
  const { root, baseDir } = seedWorkspace();
  const tool = makeTool({ workspaceRoot: root, baseDir });

  const byError = await tool.execute({ query: "ENOENT" });
  const errSection = sectionOf(byError, "Learned tool failures");
  assert.ok(errSection.includes("read_files"));
  assert.ok(errSection.includes("ENOENT: no such file src/panel/old.js"));
  assert.ok(errSection.includes("(×3)"), "failure line carries the occurrence count");
  assert.ok(!errSection.includes("run_commands"));

  const byTool = await tool.execute({ query: "run_commands" });
  const toolSection = sectionOf(byTool, "Learned tool failures");
  assert.ok(toolSection.includes("run_commands"));
  assert.ok(toolSection.includes("npm ERR! missing script: build"));
  assert.ok(toolSection.includes("(×4)"));

  const byPath = await tool.execute({ query: "package.json" });
  assert.ok(sectionOf(byPath, "Learned tool failures").includes("run_commands"));
});

test("recall reports no matches per source", async () => {
  const { root, baseDir } = seedWorkspace();
  const out = await makeTool({ workspaceRoot: root, baseDir }).execute({
    query: "zzzz qqqq",
  });
  assert.ok(out.includes("## Project memory"));
  assert.ok(out.includes("No matches in project memory."));
  assert.ok(out.includes("## Learned tool failures"));
  assert.ok(out.includes("No matches in learned failures."));
});

test("recall works with no memory.md and no learned-errors.json", async () => {
  const root = tmpDir();
  const baseDir = tmpDir();
  const out = await makeTool({ workspaceRoot: root, baseDir }).execute({
    query: "anything",
  });
  assert.ok(out.includes("No matches in project memory."));
  assert.ok(out.includes("No matches in learned failures."));
});

test("recall validates the query and clips long result lines", async () => {
  const { root, baseDir } = seedWorkspace();
  const tool = makeTool({ workspaceRoot: root, baseDir });
  assert.match(await tool.execute({}), /query.*1-200 characters/);
  assert.match(await tool.execute({ query: "" }), /query.*1-200 characters/);
  assert.match(await tool.execute({ query: "x".repeat(201) }), /query.*1-200 characters/);

  const clippedRoot = tmpDir();
  const clippedBase = tmpDir();
  writeFailures(clippedRoot, clippedBase, [
    {
      sig: "clip_tool|boom",
      toolName: "clip_tool",
      error: "boom ".repeat(200).trim(),
      paths: [],
      count: 2,
      chats: ["chat-a"],
      firstTs: 1,
      lastTs: 2,
    },
  ]);
  const out = await makeTool({
    workspaceRoot: clippedRoot,
    baseDir: clippedBase,
  }).execute({ query: "boom" });
  const lines = out.split("\n");
  assert.ok(lines.every((line) => line.length <= 300), "every output line ≤ 300 chars");
  assert.ok(lines.some((line) => line.includes("clip_tool") && line.endsWith("...")));
});

test("recall searches memory at memoryRoot() while learned errors stay on workspaceRoot", async () => {
  const root = tmpDir();
  const baseDir = tmpDir();
  const memoryRoot = tmpDir();
  writeMemory(memoryRoot, ["[command] Deploy with docker compose up"]);
  writeFailures(root, baseDir, [E1]);
  const tool = makeTool({
    workspaceRoot: root,
    baseDir,
    memoryRoot: () => memoryRoot,
  });
  const out = await tool.execute({ query: "docker compose" });
  assert.ok(sectionOf(out, "Project memory").includes("Deploy with docker compose up"));
  const out2 = await tool.execute({ query: "npm ERR" });
  assert.ok(sectionOf(out2, "Learned tool failures").includes("run_commands"));
});

test("recall tool contract: name, schema bounds and read-only description", () => {
  const tool = makeTool({ workspaceRoot: tmpDir(), baseDir: tmpDir() });
  assert.equal(RECALL_TOOL, "recall");
  assert.equal(tool.name, RECALL_TOOL);
  assert.deepEqual(tool.inputSchema.required, ["query"]);
  assert.equal(tool.inputSchema.properties.query.type, "string");
  assert.equal(tool.inputSchema.properties.limit.minimum, 1);
  assert.equal(tool.inputSchema.properties.limit.maximum, 20);
  assert.equal(tool.inputSchema.properties.limit.default, 10);
  assert.match(tool.description, /read-only/i);
  assert.match(tool.description, /`remember`/);
});
