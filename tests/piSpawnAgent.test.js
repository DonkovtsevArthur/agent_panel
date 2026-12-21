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

const { createPiSpawnAgentTool } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));

/** Any use of the runtime context here is a bug — the task guard must fire first. */
const forbiddenCtx = {
  get pi() {
    throw new Error("ctx used before the task was validated");
  },
};

function tool(policy = { readonlyMode: false, spawnDepth: 0 }) {
  return createPiSpawnAgentTool(
    forbiddenCtx,
    { history: [], userText: "parent task", callbacks: {} },
    "default",
    "model-x",
    { id: "model-x" },
    policy
  );
}

test("spawn_agent exposes task/role/name parameters and the mode policy", () => {
  const agent = tool({ readonlyMode: false, spawnDepth: 0 });
  assert.equal(agent.name, "spawn_agent");
  assert.deepEqual(agent.parameters.required, ["task"]);
  assert.ok(agent.parameters.properties.name, "name parameter is declared");
  assert.ok(agent.parameters.properties.role, "role parameter is declared");
  assert.match(agent.description, /inherits this mode's tool policy/);
  assert.match(agent.description, /file edits and shell/);
  assert.match(agent.description, /agentPanel\.subagents\.maxDepth/);
  assert.match(agent.description, /one level deep/);
});

test("read-only mode tells the model the sub-agent cannot write", () => {
  const plan = tool({ readonlyMode: true, spawnDepth: 0 });
  assert.match(plan.description, /read-only: no edits, shell or writes/);
});

test("an empty task is rejected without touching the runtime", async () => {
  const result = await tool().execute("call-1", {});
  assert.equal(result.content[0].type, "text");
  assert.match(result.content[0].text, /не передано описание задачи/);
  assert.match(result.details, /не передано описание задачи/);
});
