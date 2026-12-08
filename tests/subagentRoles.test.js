const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  SUBAGENT_ROLE_IDS,
  isSubagentRole,
  subagentRolePolicy,
  subagentRoleSchemaEnum,
} = require(path.join(__dirname, "..", "out", "subagentRoles.js"));

test("role ids mirror the PI-Desktop delegate roles", () => {
  assert.deepEqual([...SUBAGENT_ROLE_IDS], [
    "explorer",
    "code-reviewer",
    "test-runner",
    "fixer",
    "ui-designer",
  ]);
  assert.deepEqual(subagentRoleSchemaEnum(), [...SUBAGENT_ROLE_IDS]);
});

test("isSubagentRole accepts known roles only", () => {
  assert.equal(isSubagentRole("explorer"), true);
  assert.equal(isSubagentRole("ui-designer"), true);
  assert.equal(isSubagentRole("hacker"), false);
  assert.equal(isSubagentRole(undefined), false);
  assert.equal(isSubagentRole(42), false);
});

test("read-only roles never edit; test-runner keeps the shell", () => {
  for (const role of ["explorer", "code-reviewer"]) {
    const policy = subagentRolePolicy(role);
    assert.equal(policy.readonly, true, role);
    assert.equal(policy.allowShell, false, role);
    assert.ok(policy.brief.length > 20, role);
  }
  const runner = subagentRolePolicy("test-runner");
  assert.equal(runner.readonly, true);
  assert.equal(runner.allowShell, true);
});

test("fixer and ui-designer may edit and shell", () => {
  for (const role of ["fixer", "ui-designer"]) {
    const policy = subagentRolePolicy(role);
    assert.equal(policy.readonly, false, role);
    assert.equal(policy.allowShell, true, role);
    assert.ok(policy.brief.toLowerCase().includes(role.split("-")[0]), role);
  }
});

test("absent or unknown role keeps the plain sub-agent policy", () => {
  assert.equal(subagentRolePolicy(undefined), undefined);
  assert.equal(subagentRolePolicy(""), undefined);
  assert.equal(subagentRolePolicy("not-a-role"), undefined);
});
