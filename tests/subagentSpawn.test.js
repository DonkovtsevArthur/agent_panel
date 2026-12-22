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

function installSubagentSettings(extra = {}, language = "en") {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: {
      agentPanel: {
        language,
        subagents: {
          enabled: true,
          maxConcurrent: 4,
          timeoutMs: 0,
          maxResultChars: 16000,
          maxDepth: 1,
          ...extra,
        },
      },
    },
  });
}

function makeFakeSession(behavior = {}) {
  const listeners = new Set();
  const state = { aborted: 0, disposed: 0, prompts: [] };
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
      if (behavior.prompt) return behavior.prompt({ task, emit, state });
      emit({
        type: "message_update",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "hello" }],
        },
      });
      emit({
        type: "message_end",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "hello" }],
          usage: { output: 7 },
        },
      });
    },
    abort() {
      state.aborted += 1;
      behavior.onAbort?.({ state });
    },
    async dispose() {
      state.disposed += 1;
    },
  };
  return { session, state };
}

function makeTool(options = {}) {
  const sessions = [];
  let seq = 0;
  const behavior = options.behavior || {};
  const coordinator = options.coordinator;
  const deps = {
    ...(coordinator ? { coordinator } : {}),
    now: options.now,
    createChildSession: async () => {
      const fake = makeFakeSession(
        typeof behavior === "function" ? behavior(seq++) : behavior
      );
      sessions.push(fake);
      return { session: fake.session, fingerprint: "" };
    },
  };
  const tool = createPiSpawnAgentTool(
    {},
    {
      history: [],
      userText: "parent task",
      callbacks: {},
      chatId: options.chatId || "chat-1",
      agentMode: "agent",
      model: "model-x",
    },
    "default",
    "model-x",
    { id: "model-x" },
    { readonlyMode: false, spawnDepth: 0 },
    deps
  );
  return { tool, sessions };
}

function waitFor(predicate, timeoutMs = 500) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (predicate()) return resolve();
      if (Date.now() - started > timeoutMs) {
        return reject(new Error("waitFor timed out"));
      }
      setTimeout(tick, 5);
    };
    tick();
  });
}

test("spawn_agent: success returns text, structured details, usage and cleans up", async () => {
  installSubagentSettings();
  const coordinator = new SubagentCoordinator();
  let clock = 1000;
  const { tool, sessions } = makeTool({
    coordinator,
    now: () => {
      clock += 25;
      return clock;
    },
  });
  const result = await tool.execute("call-1", { task: "do the thing" });
  assert.equal(result.content[0].text, "hello");
  assert.equal(result.details.status, "done");
  assert.match(result.details.agentId, /^sub-\d+$/);
  assert.match(result.details.name, /^subagent#\d+$/);
  assert.equal(result.details.outputTokens, 7);
  assert.ok(result.details.durationMs >= 0);
  assert.equal(result.details.text, "hello");
  assert.equal(sessions[0].state.prompts.length, 1);
  assert.equal(sessions[0].state.disposed, 1);
  assert.equal(coordinator.list("chat-1").length, 0);
  assert.equal(coordinator.activeCount("chat-1"), 0);
});

test("spawn_agent: result is capped by maxResultChars with a truncation marker", async () => {
  installSubagentSettings({ maxResultChars: 1000 });
  const big = "x".repeat(5000);
  const { tool } = makeTool({
    behavior: {
      prompt: ({ emit }) => {
        emit({
          type: "message_update",
          message: {
            role: "assistant",
            content: [{ type: "text", text: big }],
          },
        });
      },
    },
  });
  const result = await tool.execute("call-trunc", { task: "big" });
  assert.ok(result.content[0].text.length <= 1000);
  assert.match(result.content[0].text, /…\[truncated\]$/);
  assert.equal(result.details.text, result.content[0].text);
  assert.equal(result.details.text.includes(big), false);
});

test("spawn_agent: timeout aborts the child, returns an error and frees the slot", async () => {
  installSubagentSettings({ timeoutMs: 20 });
  const coordinator = new SubagentCoordinator();
  let releasePrompt;
  const { tool, sessions } = makeTool({
    coordinator,
    behavior: {
      prompt: () =>
        new Promise((resolve) => {
          releasePrompt = resolve;
        }),
      onAbort: () => {
        releasePrompt?.();
      },
    },
  });
  const result = await tool.execute("call-timeout", { task: "hang" });
  assert.match(result.content[0].text, /^Sub-agent error:/);
  assert.match(result.content[0].text, /timed out after 20 ms/);
  assert.equal(result.details.status, "error");
  assert.equal(sessions[0].state.aborted, 1);
  assert.equal(sessions[0].state.disposed, 1);
  assert.equal(coordinator.list("chat-1").length, 0);
  assert.equal(coordinator.activeCount("chat-1"), 0);
});

test("spawn_agent: prompt failure is contained with an error prefix and cleanup", async () => {
  installSubagentSettings();
  const coordinator = new SubagentCoordinator();
  const { tool, sessions } = makeTool({
    coordinator,
    behavior: {
      prompt: () => {
        throw new Error("boom");
      },
    },
  });
  const result = await tool.execute("call-err", { task: "explode" });
  assert.equal(result.content[0].text, "Sub-agent error: boom");
  assert.equal(result.details.status, "error");
  assert.equal(sessions[0].state.disposed, 1);
  assert.equal(coordinator.list("chat-1").length, 0);
  assert.equal(coordinator.activeCount("chat-1"), 0);
});

test("spawn_agent: coordinator.abort cancels one running child", async () => {
  installSubagentSettings();
  const coordinator = new SubagentCoordinator();
  let releasePrompt;
  let abortedResolve;
  const promptStarted = new Promise((resolve) => {
    abortedResolve = resolve;
  });
  const { tool, sessions } = makeTool({
    coordinator,
    behavior: {
      prompt: ({ state }) =>
        new Promise((resolve) => {
          releasePrompt = resolve;
          abortedResolve(state);
        }),
      onAbort: () => {
        releasePrompt?.();
      },
    },
  });
  const running = tool.execute("call-abort", { task: "long task" });
  await promptStarted;
  const active = coordinator.list("chat-1");
  assert.equal(active.length, 1);
  assert.equal(active[0].status, "running");
  assert.equal(coordinator.abort("chat-1", active[0].agentId), true);
  const result = await running;
  assert.equal(result.content[0].text, "Sub-agent error: cancelled");
  assert.equal(result.details.status, "aborted");
  assert.equal(sessions[0].state.aborted, 1);
  assert.equal(coordinator.list("chat-1").length, 0);
});

test("spawn_agent: maxConcurrent queues extra spawns until a slot is released", async () => {
  installSubagentSettings({ maxConcurrent: 1 });
  const coordinator = new SubagentCoordinator();
  const resolvers = [];
  const startedOrder = [];
  const { tool, sessions } = makeTool({
    coordinator,
    behavior: (seq) => ({
      prompt: () =>
        new Promise((resolve) => {
          startedOrder.push(seq);
          resolvers.push(resolve);
        }),
      onAbort: () => {
        resolvers[resolvers.length - 1]?.();
      },
    }),
  });
  const first = tool.execute("call-q1", { task: "one" });
  await waitFor(() => startedOrder.length === 1);
  const second = tool.execute("call-q2", { task: "two" });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(startedOrder, [0]);
  assert.equal(coordinator.queuedCount("chat-1"), 1);

  resolvers[0]();
  await waitFor(() => startedOrder.length === 2);
  assert.deepEqual(startedOrder, [0, 1]);
  resolvers[1]();
  const [r1, r2] = await Promise.all([first, second]);
  assert.equal(r1.details.status, "done");
  assert.equal(r2.details.status, "done");
  assert.equal(sessions.length, 2);
  assert.equal(coordinator.activeCount("chat-1"), 0);
});

test("spawn_agent: explicit name is sanitized and returned in details", async () => {
  installSubagentSettings();
  const { tool } = makeTool();
  const result = await tool.execute("call-name", {
    task: "do it",
    name: "  api\u0007\n agent  ",
  });
  assert.equal(result.details.name, "api agent");
  assert.equal(result.details.status, "done");
});

test("spawn_agent: default name derives from role and sequence", async () => {
  installSubagentSettings();
  const { tool } = makeTool();
  const result = await tool.execute("call-role-name", {
    task: "fix the bug",
    role: "fixer",
  });
  assert.equal(result.details.role, "fixer");
  assert.match(result.details.name, /^fixer#\d+$/);
  assert.match(result.details.agentId, /^sub-\d+$/);
});

test("spawn_agent: Russian error prefix matches the panel parser", async () => {
  installSubagentSettings({}, "ru");
  const { tool } = makeTool({
    behavior: {
      prompt: () => {
        throw new Error("сломалось");
      },
    },
  });
  const result = await tool.execute("call-ru-error", { task: "explode" });
  assert.equal(result.content[0].text, "Субагент ошибка: сломалось");
  assert.equal(result.details.status, "error");
});

test("chat lifecycle hooks abort subagents on discard and session reset", () => {
  const src = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/piTurnRunner.ts"),
    "utf8"
  );
  const disposeBlock = src.slice(
    src.indexOf("export function disposePiChatSession("),
    src.indexOf("export function disposeAllPiChatSessions(")
  );
  assert.match(disposeBlock, /subagentCoordinator\.abortAll\(chatId\)/);
  // The recreate path: abort children, free file locks (bug 2026-12-22), then
  // dispose the old session — all still in this order.
  assert.match(
    src,
    /subagentCoordinator\.abortAll\(chatId\);[\s\S]{0,300}?live\?\.releaseFileLocks\?\.\(\);[\s\S]{0,300}?await live\?\.session\?\.dispose/
  );
});
