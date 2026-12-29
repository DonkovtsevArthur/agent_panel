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

const { isWriteToolName, createToolLoadoutState } = require(path.join(
  OUT,
  "toolLoadout.js"
));
const { piReadonlyBlockReason } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));

test("isWriteToolName covers Pi and host write/shell tools only", () => {
  for (const name of ["edit", "write", "bash", "powershell", "run_commands", "editor", "apply_patch", "rename_symbol", "remember", "schedule_task"]) {
    assert.equal(isWriteToolName(name), true, name);
  }
  for (const name of ["read", "grep", "ls", "find", "tools_activate", "spawn_agent", "mcp__jira__create_issue", ""]) {
    assert.equal(isWriteToolName(name), false, name);
  }
});

test("piReadonlyBlockReason blocks write tools and explains the mode", () => {
  const reason = piReadonlyBlockReason("bash", "ru");
  assert.ok(reason);
  assert.match(reason, /только чтение/);
  assert.match(reason, /bash/);
  assert.match(piReadonlyBlockReason("edit", "en"), /read-only mode/);
});

test("piReadonlyBlockReason lets read tools and MCP tools through", () => {
  for (const name of ["read", "grep", "ls", "find", "tools_activate", "mcp__jira__search"]) {
    assert.equal(piReadonlyBlockReason(name, "ru"), undefined, name);
  }
});

test("read-only mode drops write optional tools from the Pi loadout", () => {
  const agent = createToolLoadoutState("pi", "win32");
  assert.deepEqual(
    agent.optional.map((tool) => tool.name),
    [
      "find",
      "powershell",
      "fetch_web_content",
      "http_request",
      "inspect_images",
      "rename_symbol",
      "remember",
      "recall",
      "web_search",
      "schedule_task",
      "spawn_agent",
    ]
  );

  const plan = createToolLoadoutState("pi", "win32", { readonly: true });
  assert.deepEqual(
    plan.optional.map((tool) => tool.name),
    [
      "find",
      "fetch_web_content",
      "http_request",
      "inspect_images",
      "recall",
      "web_search",
      "spawn_agent",
    ],
    "powershell — шелл, в Plan/Ask не предлагается; spawn_agent остаётся — " +
      "его дочерняя сессия наследует read-only политику"
  );
});

test("agent mode keeps the full optional catalog", () => {
  const state = createToolLoadoutState("pi", "win32", { readonly: false });
  assert.deepEqual(
    state.optional.map((tool) => tool.name),
    [
      "find",
      "powershell",
      "fetch_web_content",
      "http_request",
      "inspect_images",
      "rename_symbol",
      "remember",
      "recall",
      "web_search",
      "schedule_task",
      "spawn_agent",
    ]
  );
});

test("exclude drops tools from the catalog (sub-agents never spawn sub-agents)", () => {
  const state = createToolLoadoutState("pi", "win32", {
    exclude: ["spawn_agent"],
  });
  assert.deepEqual(
    state.optional.map((tool) => tool.name),
    [
      "find",
      "powershell",
      "fetch_web_content",
      "http_request",
      "inspect_images",
      "rename_symbol",
      "remember",
      "recall",
      "web_search",
      "schedule_task",
    ]
  );
});
