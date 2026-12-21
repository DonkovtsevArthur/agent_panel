const test = require("node:test");
const { after } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

// `toolApproval` pulls in `vscode` through config/i18n — alias the headless
// stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  requestHarborToolApproval,
  setToolApprovalHook,
} = require(path.join(OUT, "toolApproval.js"));

// Hermetic HOME: a real `~/.harbor/permissions.json` on the machine must not
// leak into these assertions, so the global rules file resolves into scratch.
const realHome = process.env.HOME;
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-home-"));
process.env.HOME = fakeHome;
after(() => {
  process.env.HOME = realHome;
  fs.rmSync(fakeHome, { recursive: true, force: true });
});

function workspaceWith(rules) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-ws-"));
  fs.mkdirSync(path.join(cwd, ".harbor"), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, ".harbor", "permissions.json"),
    JSON.stringify({ version: 1, rules })
  );
  return cwd;
}

function install(agentPanel) {
  stub.HarborHeadless.install({ workspaceRoot: process.cwd(), settings: { agentPanel } });
}

test("deny rule blocks the call and names the rule", async () => {
  const cwd = workspaceWith([
    { action: "deny", tool: "bash", match: "rm *" },
    { action: "allow", tool: "edit" },
  ]);
  install({ tools: { autoApprove: true } });
  const decision = await requestHarborToolApproval({
    toolName: "bash",
    input: { command: "rm -rf build" },
    cwd,
  });
  assert.equal(decision.approved, false);
  assert.equal(decision.reason, "Blocked by permission rule: deny bash rm *");
});

test("deny beats the auto-approve master flag and beats an allow rule", async () => {
  const cwd = workspaceWith([
    { action: "allow", tool: "*" },
    { action: "deny", tool: "write", match: "*.env" },
  ]);
  install({ tools: { autoApprove: true } });
  const decision = await requestHarborToolApproval({
    toolName: "write",
    input: { path: "app.env" },
    cwd,
  });
  assert.equal(decision.approved, false);
});

test("allow rule skips the approval prompt even with auto-approve off", async () => {
  const cwd = workspaceWith([{ action: "allow", tool: "edit", match: "*.md" }]);
  install({ tools: { autoApprove: false } });
  const decision = await requestHarborToolApproval({
    toolName: "edit",
    input: { path: "README.md" },
    cwd,
  });
  assert.equal(decision.approved, true);
});

test("no matching rule falls through to the regular approval flow", async () => {
  const cwd = workspaceWith([{ action: "allow", tool: "edit", match: "*.md" }]);
  install({ tools: { autoApprove: false } });
  // The headless stub has no dialog, so the prompt path ends unapproved and
  // carries no rule reason.
  const decision = await requestHarborToolApproval({
    toolName: "bash",
    input: { command: "ls" },
    cwd,
  });
  assert.equal(decision.approved, false);
  assert.equal(decision.reason, undefined);
});

test("approval prompt carries sub-agent attribution label", async () => {
  const cwd = workspaceWith([]);
  install({ tools: { autoApprove: false } });
  const seen = [];
  setToolApprovalHook(async (request) => {
    seen.push(request);
    return true;
  });
  try {
    const decision = await requestHarborToolApproval({
      toolName: "bash",
      input: { command: "npm test" },
      cwd,
      agentLabel: "fixer · api",
      queueKey: "chat:c1",
    });
    assert.equal(decision.approved, true);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].toolName, "bash");
    assert.equal(seen[0].agentLabel, "fixer · api");
  } finally {
    setToolApprovalHook(undefined);
  }
});

test("approvals for one chat are queued — second prompt waits for the first", async () => {
  const cwd = workspaceWith([]);
  install({ tools: { autoApprove: false } });
  const calls = [];
  let releaseFirst;
  setToolApprovalHook((request) => {
    calls.push(request.toolName);
    if (calls.length === 1) {
      return new Promise((resolve) => {
        releaseFirst = () => resolve(true);
      });
    }
    return Promise.resolve(false);
  });
  try {
    const first = requestHarborToolApproval({
      toolName: "bash",
      input: { command: "one" },
      cwd,
      queueKey: "chat:queue-1",
    });
    const second = requestHarborToolApproval({
      toolName: "edit",
      input: { path: "a.ts" },
      cwd,
      queueKey: "chat:queue-1",
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(calls, ["bash"], "second prompt must wait for the first");
    releaseFirst();
    assert.equal((await first).approved, true);
    assert.equal((await second).approved, false);
    assert.deepEqual(calls, ["bash", "edit"]);
  } finally {
    setToolApprovalHook(undefined);
  }
});
