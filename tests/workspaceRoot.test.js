const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  hasTurnWorkspaceOverride,
  resolveHarborProjectRoot,
  resolveWorkspaceRoot,
  withTurnWorkspaceRoots,
} = require("../out/workspaceRoot.js");

test("without an override both roots fall back to the default workspace", () => {
  assert.equal(hasTurnWorkspaceOverride(), false);
  assert.equal(resolveWorkspaceRoot(), process.cwd());
  assert.equal(resolveHarborProjectRoot(), process.cwd());
});

test("withTurnWorkspaceRoots installs repoRoot and harborRoot for async work", async () => {
  const repoRoot = path.resolve("/tmp/worktree-root-a");
  const harborRoot = path.resolve("/tmp/main-workspace-a");
  await withTurnWorkspaceRoots({ repoRoot, harborRoot }, async () => {
    assert.equal(hasTurnWorkspaceOverride(), true);
    assert.equal(resolveWorkspaceRoot(), repoRoot);
    assert.equal(resolveHarborProjectRoot(), harborRoot);
    await Promise.resolve();
    assert.equal(resolveWorkspaceRoot(), repoRoot);
    assert.equal(resolveHarborProjectRoot(), harborRoot);
  });
  assert.equal(hasTurnWorkspaceOverride(), false);
});

test("missing harborRoot defaults to the default workspace", async () => {
  const repoRoot = path.resolve("/tmp/worktree-root-b");
  await withTurnWorkspaceRoots({ repoRoot }, () => {
    assert.equal(resolveWorkspaceRoot(), repoRoot);
    assert.equal(resolveHarborProjectRoot(), process.cwd());
  });
});

test("overlapping turns keep their own roots", async () => {
  const [a, b] = await Promise.all([
    withTurnWorkspaceRoots(
      { repoRoot: "/tmp/wt-a", harborRoot: "/tmp/main-a" },
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        return [resolveWorkspaceRoot(), resolveHarborProjectRoot()];
      }
    ),
    withTurnWorkspaceRoots(
      { repoRoot: "/tmp/wt-b", harborRoot: "/tmp/main-b" },
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return [resolveWorkspaceRoot(), resolveHarborProjectRoot()];
      }
    ),
  ]);
  assert.deepEqual(a, [path.resolve("/tmp/wt-a"), path.resolve("/tmp/main-a")]);
  assert.deepEqual(b, [path.resolve("/tmp/wt-b"), path.resolve("/tmp/main-b")]);
});
