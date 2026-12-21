const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const out = path.join(root, "out");

const {
  childToolProfile,
  normalizeSubagentName,
  subagentSpawnEnabled,
} = require(path.join(out, "subagentOrchestration.js"));

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("child tool profile: children never get root UX/finish tools or remember", () => {
  const profile = childToolProfile({
    parentReadonly: false,
    modeId: "agent",
    spawnDepth: 1,
  });
  assert.equal(profile.readonly, false);
  assert.equal(profile.allowShell, true);
  assert.equal(profile.enableTodo, false);
  assert.equal(profile.enableSuggestSteps, false);
  assert.equal(profile.enableArtifacts, false);
  assert.equal(profile.enableAskQuestion, false);
  assert.equal(profile.enableRemember, false);
  assert.equal(profile.enableVerifyEdits, true);
});

test("child tool profile: readonly roles cannot edit; test-runner keeps shell only", () => {
  for (const role of ["explorer", "code-reviewer"]) {
    const profile = childToolProfile({
      parentReadonly: false,
      modeId: "agent",
      role,
      spawnDepth: 1,
    });
    assert.equal(profile.readonly, true, role);
    assert.equal(profile.allowShell, false, role);
    assert.equal(profile.enableVerifyEdits, false, role);
  }
  const runner = childToolProfile({
    parentReadonly: false,
    modeId: "agent",
    role: "test-runner",
    spawnDepth: 1,
  });
  assert.equal(runner.readonly, true);
  assert.equal(runner.allowShell, true);
});

test("child tool profile: parent readonly mode is inherited", () => {
  const plan = childToolProfile({
    parentReadonly: true,
    modeId: "plan",
    role: "fixer",
    spawnDepth: 1,
  });
  assert.equal(plan.readonly, true);
  assert.equal(plan.enableSuggestSteps, false);
  assert.equal(plan.enableArtifacts, false);
});

test("child tool profile: update_todo stays off until owner-scoped board is enabled", () => {
  const off = childToolProfile({
    parentReadonly: false,
    modeId: "agent",
    spawnDepth: 1,
  });
  assert.equal(off.enableTodo, false);
  const on = childToolProfile({
    parentReadonly: false,
    modeId: "agent",
    spawnDepth: 1,
    boardEnabled: true,
  });
  assert.equal(on.enableTodo, true);
});

test("pi runner wires the child profile into createLiveSession gates", () => {
  const src = read("src/runtime/piTurnRunner.ts");
  assert.match(src, /from "\.\.\/subagentOrchestration"/);
  assert.match(src, /childToolProfile\(/);
  assert.match(src, /enableTodoTool\s*=\s*childProfile\s*\?/);
  assert.match(src, /enableSuggestSteps\s*=\s*childProfile\s*\?/);
  assert.match(src, /enableAskQuestion\s*=\s*childProfile\s*\?/);
  assert.match(src, /enableRemember\s*=\s*childProfile\s*\?/);
  // ask_question is only added when enabled (root true, child false)
  assert.match(src, /enableAskQuestion\s*\?\s*\[ASK_QUESTION_TOOL\]\s*:\s*\[\]/);
});

test("piTools gates remember by explicit flag (root default stays on)", () => {
  const src = read("src/piTools.ts");
  assert.match(src, /enableRemember\?: boolean/);
  assert.match(src, /input\.enableRemember\s*!==\s*false/);
  const runner = read("src/runtime/piTurnRunner.ts");
  assert.match(runner, /enableRemember\s*[,:}]/);
});

test("subagent name: cleaned, capped at 40 chars, empty falls back to role#seq", () => {
  assert.equal(normalizeSubagentName("  api\u0007\n agent  ", undefined, 3), "api agent");
  assert.equal(
    normalizeSubagentName("x".repeat(60), undefined, 1).length,
    40
  );
  assert.equal(normalizeSubagentName("", "fixer", 2), "fixer#2");
  assert.equal(normalizeSubagentName(undefined, undefined, 5), "subagent#5");
  assert.equal(normalizeSubagentName("   \u0000 ", "explorer", 1), "explorer#1");
});

test("spawn depth gate: enabled and depth below maxDepth", () => {
  assert.equal(
    subagentSpawnEnabled({ enabled: true, spawnDepth: 0, maxDepth: 1 }),
    true
  );
  assert.equal(
    subagentSpawnEnabled({ enabled: true, spawnDepth: 1, maxDepth: 1 }),
    false
  );
  assert.equal(
    subagentSpawnEnabled({ enabled: true, spawnDepth: 1, maxDepth: 2 }),
    true
  );
  assert.equal(
    subagentSpawnEnabled({ enabled: true, spawnDepth: 2, maxDepth: 2 }),
    false
  );
  assert.equal(
    subagentSpawnEnabled({ enabled: false, spawnDepth: 0, maxDepth: 2 }),
    false
  );
});
