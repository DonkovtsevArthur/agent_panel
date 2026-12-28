const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { SubagentCoordinator } = require(
  path.join(OUT, "subagentCoordinator.js")
);
const {
  createTodoTool,
  TODO_STEP_ID,
  todoStepIdForOwner,
} = require(path.join(OUT, "todoTool.js"));

test("board: each agent has its own list; getBoard stays a merged view", () => {
  const coordinator = new SubagentCoordinator();
  const r1 = coordinator.updateBoard("chat-1", "main", [
    { title: "main step", status: "in_progress" },
  ]);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.steps, [
    { title: "main step", status: "in_progress", owner: "main" },
  ]);

  const r2 = coordinator.updateBoard("chat-1", "sub-1", [
    { title: "child step", status: "in_progress" },
  ]);
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.steps, [
    { title: "child step", status: "in_progress", owner: "sub-1" },
  ]);
  assert.deepEqual(
    coordinator.getBoard("chat-1").map((s) => [s.title, s.owner]),
    [
      ["main step", "main"],
      ["child step", "sub-1"],
    ]
  );

  const r3 = coordinator.updateBoard("chat-1", "main", [
    { title: "main step 2", status: "in_progress" },
  ]);
  assert.equal(r3.ok, true);
  assert.deepEqual(
    r3.steps.map((s) => [s.title, s.owner]),
    [["main step 2", "main"]]
  );
  assert.deepEqual(
    coordinator.getOwnerSteps("chat-1", "sub-1").map((s) => s.title),
    ["child step"]
  );
  coordinator.clearOwner("chat-1", "sub-1");
  assert.deepEqual(coordinator.getOwnerSteps("chat-1", "sub-1"), []);
});

test("board: a child cannot update steps owned by someone else", () => {
  const coordinator = new SubagentCoordinator();
  coordinator.updateBoard("chat-1", "main", [
    { title: "main step", status: "in_progress" },
  ]);
  const foreign = coordinator.updateBoard("chat-1", "sub-1", [
    { title: "main step", status: "done", owner: "main" },
  ]);
  assert.equal(foreign.ok, false);
  assert.match(foreign.error, /другому агенту/);
  assert.equal(coordinator.getBoard("chat-1")[0].status, "in_progress");

  const otherChild = coordinator.updateBoard("chat-1", "sub-1", [
    { title: "child step", status: "in_progress", owner: "sub-2" },
  ]);
  assert.equal(otherChild.ok, false);
});

test("update_todo uses the shared board: merged events and foreign owner error", async () => {
  const createTool = (config) => config;
  const emitted = [];
  const rootTool = createTodoTool(createTool, {
    chatId: "board-chat",
    owner: "main",
    emit: (event) => emitted.push(event),
  });
  const childTool = createTodoTool(createTool, {
    chatId: "board-chat",
    owner: "sub-1",
    agentId: "sub-1",
    agentName: "api",
    agentRole: "fixer",
    agentDepth: 1,
    emit: (event) => emitted.push(event),
  });
  assert.ok(rootTool && rootTool.name === "update_todo");
  assert.ok(childTool && childTool.name === "update_todo");
  const { subagentCoordinator } = require(
    path.join(OUT, "subagentCoordinator.js")
  );
  subagentCoordinator.setBoard("board-chat", []);
  subagentCoordinator.updateBoard("board-chat", "main", [
    { title: "root step", status: "in_progress" },
  ]);

  const childOk = await childTool.execute({
    steps: [{ title: "child step", status: "in_progress" }],
  });
  assert.match(childOk, /Plan updated/);
  const merged = subagentCoordinator.getBoard("board-chat");
  assert.deepEqual(
    merged.map((s) => [s.title, s.owner]),
    [
      ["root step", "main"],
      ["child step", "sub-1"],
    ]
  );
  const lastEvent = emitted[emitted.length - 1];
  assert.equal(lastEvent.kind, "todo");
  assert.equal(lastEvent.stepId, todoStepIdForOwner("sub-1"));
  assert.equal(lastEvent.stepId, "todo-plan:sub-1");
  assert.equal(lastEvent.steps.length, 1);
  assert.equal(lastEvent.steps[0].title, "child step");
  assert.equal(lastEvent.agentId, "sub-1");
  assert.equal(lastEvent.agentName, "api");
  assert.equal(lastEvent.agentRole, "fixer");
  assert.equal(lastEvent.agentDepth, 1);

  const emittedBefore = emitted.length;
  const foreign = await childTool.execute({
    steps: [{ title: "root step", status: "done", owner: "main" }],
  });
  assert.match(foreign, /другому агенту/);
  assert.equal(emitted.length, emittedBefore);
  assert.equal(subagentCoordinator.getBoard("board-chat")[0].status, "in_progress");

  // Root tool emits only the main card; the child card/board stays separate.
  const rootOk = await rootTool.execute({
    steps: [{ title: "root step", status: "done" }],
  });
  assert.match(rootOk, /Plan updated/);
  const rootEvent = emitted[emitted.length - 1];
  assert.equal(rootEvent.stepId, TODO_STEP_ID);
  assert.equal(rootEvent.steps.length, 1);
  assert.equal(rootEvent.steps[0].title, "root step");
  assert.equal(rootEvent.agentId, undefined);
  assert.deepEqual(
    subagentCoordinator.getBoard("board-chat").map((s) => [s.title, s.owner, s.status]),
    [
      ["root step", "main", "done"],
      ["child step", "sub-1", "in_progress"],
    ]
  );
  assert.equal(todoStepIdForOwner("main"), TODO_STEP_ID);
  assert.equal(todoStepIdForOwner(undefined), TODO_STEP_ID);
});

test("cancelSubagents protocol and both hosts are wired", () => {
  const protocol = fs.readFileSync(
    path.join(__dirname, "..", "packages/harbor-host-protocol/src/index.ts"),
    "utf8"
  );
  assert.match(protocol, /type: "cancelSubagents"/);
  const provider = fs.readFileSync(
    path.join(__dirname, "..", "src/agentPanelProvider.ts"),
    "utf8"
  );
  const headless = fs.readFileSync(
    path.join(__dirname, "..", "src/headlessPanelHost.ts"),
    "utf8"
  );
  for (const src of [provider, headless]) {
    assert.match(src, /case "cancelSubagents"/);
    assert.match(src, /cancelChatSubagents\(/);
  }
  const facade = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/chatSessions.ts"),
    "utf8"
  );
  assert.match(facade, /export function cancelChatSubagents\(/);
  assert.match(facade, /subagentCoordinator\.abortAll\(/);
  const panel = fs.readFileSync(
    path.join(__dirname, "..", "media/src/panel/09-timeline-tools.js"),
    "utf8"
  );
  assert.match(panel, /type: "cancelSubagents"/);
});

test("cancelSubagent protocol and both hosts are wired", () => {
  const protocol = fs.readFileSync(
    path.join(__dirname, "..", "packages/harbor-host-protocol/src/index.ts"),
    "utf8"
  );
  assert.match(protocol, /type: "cancelSubagent"/);
  const provider = fs.readFileSync(
    path.join(__dirname, "..", "src/agentPanelProvider.ts"),
    "utf8"
  );
  const headless = fs.readFileSync(
    path.join(__dirname, "..", "src/headlessPanelHost.ts"),
    "utf8"
  );
  for (const src of [provider, headless]) {
    assert.match(src, /case "cancelSubagent"/);
    assert.match(src, /cancelChatSubagent\(/);
  }
  const facade = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/chatSessions.ts"),
    "utf8"
  );
  assert.match(facade, /export function cancelChatSubagent\(/);
  assert.match(facade, /subagentCoordinator\.abort\(/);
  const panel = fs.readFileSync(
    path.join(__dirname, "..", "media/src/panel/09-timeline-tools.js"),
    "utf8"
  );
  assert.match(panel, /type: "cancelSubagent"/);
  const runner = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/piTurnRunner.ts"),
    "utf8"
  );
  assert.match(runner, /boardEnabled: true/);
  assert.match(runner, /todoBoard,/);
  assert.match(runner, /subagentCoordinator\.clearBoard\(chatId\)/);
  assert.match(
    runner,
    /subagentCoordinator\.clearBoard\(chatId\);\s*\n\s*\/\/ UI .*интеллекта/
  );
  assert.match(runner, /stepId: `todo-plan:\$\{entry\.agentId\}`/);
  assert.match(runner, /coordinator\.clearOwner\(chatId, entry\.agentId\)/);
  const todo = fs.readFileSync(
    path.join(__dirname, "..", "src/todoTool.ts"),
    "utf8"
  );
  assert.match(todo, /subagentCoordinator\.updateBoard\(/);
  assert.match(todo, /boardContext\.emit\(event\)/);
});
