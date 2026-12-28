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

const { createPiSpawnAgentTool } = require(
  path.join(OUT, "runtime/piTurnRunner.js")
);
const { SubagentCoordinator } = require(
  path.join(OUT, "subagentCoordinator.js")
);

function installSettings() {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: {
      agentPanel: {
        language: "en",
        subagents: {
          enabled: true,
          maxConcurrent: 4,
          timeoutMs: 0,
          maxResultChars: 16000,
          maxDepth: 1,
        },
      },
    },
  });
}

function makeTool(callbacks) {
  let clock = 500;
  const listeners = new Set();
  const state = { disposed: 0, aborted: 0, prompts: [] };
  const emit = (event) => {
    for (const cb of [...listeners]) cb(event);
  };
  const session = {
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async prompt(task) {
      state.prompts.push(task);
      emit({
        type: "message_update",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "child final answer" }],
        },
      });
      emit({
        type: "tool_execution_start",
        toolCallId: "t1",
        toolName: "read",
        args: { path: "src/a.ts" },
      });
      emit({
        type: "tool_execution_end",
        toolCallId: "t1",
        toolName: "read",
        result: { content: [{ type: "text", text: "file body" }] },
        isError: false,
        durationMs: 42,
      });
      emit({
        type: "message_end",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "child final answer" }],
          usage: { output: 9 },
        },
      });
    },
    abort() {
      state.aborted += 1;
    },
    async dispose() {
      state.disposed += 1;
    },
  };
  const coordinator = new SubagentCoordinator();
  const tool = createPiSpawnAgentTool(
    {},
    {
      history: [],
      userText: "parent task",
      callbacks,
      chatId: "chat-steps",
      agentMode: "agent",
      model: "model-x",
    },
    "default",
    "model-x",
    { id: "model-x" },
    { readonlyMode: false, spawnDepth: 0 },
    {
      coordinator,
      now: () => {
        clock += 30;
        return clock;
      },
      createChildSession: async () => ({ session, fingerprint: "" }),
    }
  );
  return { tool, state, coordinator };
}

test("child steps stream to onStep with parent link, agent identity and namespaced stepId", async () => {
  installSettings();
  const steps = [];
  const usage = [];
  const { tool } = makeTool({
    onStep: (event) => steps.push(event),
    onUsage: (info) => usage.push(info),
  });
  const result = await tool.execute("call-root", {
    task: "inspect",
    role: "fixer",
  });
  assert.equal(result.details.status, "done");

  const start = steps.find(
    (s) => s.stepId && s.stepId.endsWith(":tool:t1") && s.status === "running"
  );
  assert.ok(start, "child tool start step emitted");
  assert.equal(start.kind, "tool");
  assert.equal(start.name, "read_files");
  assert.equal(start.parentToolCallId, "call-root");
  assert.equal(start.agentId, result.details.agentId);
  assert.equal(start.agentName, result.details.name);
  assert.equal(start.agentRole, "fixer");
  assert.equal(start.agentDepth, 1);
  assert.match(start.stepId, /^subagent:sub-\d+:tool:t1$/);

  const end = steps.find(
    (s) => s.stepId === start.stepId && s.status === "done"
  );
  assert.ok(end, "child tool end step emitted");
  assert.equal(end.parentToolCallId, "call-root");
  assert.equal(end.durationMs, 42);
  assert.match(end.resultPreview, /file body/);

  const completion = steps.find(
    (s) => s.stepId === "tool:call-root" && s.agentUsage
  );
  assert.ok(completion, "spawn card completion carries usage");
  assert.equal(completion.name, "spawn_agent");
  assert.equal(completion.status, "done");
  assert.equal(completion.agentId, result.details.agentId);
  assert.equal(completion.agentName, result.details.name);
  assert.equal(completion.agentRole, "fixer");
  assert.equal(completion.agentModel, "model-x");
  assert.equal(completion.agentUsage.outputTokens, 9);
  assert.ok(completion.agentUsage.durationMs >= 0);
  assert.match(completion.resultPreview, /child final answer/);

  assert.equal(usage.length, 0, "child usage must not enter root onUsage");
});

test("step contracts and both hosts carry sub-agent fields", () => {
  const steps = fs.readFileSync(
    path.join(__dirname, "..", "src/agentSteps.ts"),
    "utf8"
  );
  const protocol = fs.readFileSync(
    path.join(__dirname, "..", "packages/harbor-host-protocol/src/index.ts"),
    "utf8"
  );
  for (const field of [
    "parentToolCallId",
    "agentId",
    "agentName",
    "agentRole",
    "agentDepth",
    "agentModel",
    "agentUsage",
  ]) {
    assert.ok(steps.includes(`${field}?`), `AgentStepEvent has ${field}`);
    assert.ok(protocol.includes(`${field}?`), `UiMessageStep has ${field}`);
  }
  for (const host of [
    "src/agentPanelProvider.ts",
    "src/headlessPanelHost.ts",
  ]) {
    const src = fs.readFileSync(path.join(__dirname, "..", host), "utf8");
    for (const field of [
      "parentToolCallId",
      "agentId",
      "agentName",
      "agentRole",
      "agentDepth",
      "agentModel",
      "agentUsage",
    ]) {
      assert.ok(src.includes(field), `${host} copies ${field}`);
    }
  }
});

test("spawn root enrichment and approval attribution are wired", () => {
  const src = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/piTurnRunner.ts"),
    "utf8"
  );
  assert.match(src, /rawName === TOOL_SPAWN_AGENT/);
  assert.match(src, /spawnMeta/);
  assert.match(src, /childOptions\.subagentName = name/);
  assert.match(src, /agentLabel: approvalAgentLabel/);
  assert.match(src, /queueKey: `chat:\$\{String\(options\.chatId/);
});
