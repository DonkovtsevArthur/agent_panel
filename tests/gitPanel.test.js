const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const {
  parseStatusPorcelain,
  parseBranches,
  isValidRepoPath,
  isValidBranchName,
  isValidCommitHash,
  readGitPanelState,
  readCommitDiff,
  gitStagePaths,
  gitCommit,
  gitCreateBranch,
  gitCheckoutBranch,
  gitDeleteBranch,
  gitMergeBranch,
  gitCherryPick,
  gitReset,
} = require("../out/gitPanel.js");

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-gitpanel-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test User");
  fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
  git(dir, "add", "a.txt");
  git(dir, "commit", "-q", "-m", "initial");
  return dir;
}

test("parseStatusPorcelain parses modified, staged, untracked and rename records", () => {
  const raw = [" M src/a.ts", "M  src/b.ts", "?? new.txt", "R  new.ts", "old.ts"].join("\0") + "\0";
  const files = parseStatusPorcelain(raw);
  assert.deepEqual(
    files.map((f) => [f.status, f.path, f.origPath]),
    [
      [" M", "src/a.ts", undefined],
      ["M ", "src/b.ts", undefined],
      ["??", "new.txt", undefined],
      ["R ", "new.ts", "old.ts"],
    ]
  );
});

test("parseBranches classifies current/remote/upstream and sorts", () => {
  const raw = [
    "feature\x1f \x1f",
    "main\x1f*\x1forigin/main",
    "origin/main\x1f \x1f",
    "origin/HEAD\x1f \x1f",
  ].join("\n");
  const branches = parseBranches(raw, ["origin"]);
  assert.deepEqual(
    branches.map((b) => [b.name, b.current, b.remote, b.upstream]),
    [
      ["main", true, false, "origin/main"],
      ["feature", false, false, undefined],
      ["origin/main", false, true, undefined],
    ]
  );
});

test("input validators reject unsafe paths, branch names and hashes", () => {
  assert.equal(isValidRepoPath("src/a.ts"), true);
  assert.equal(isValidRepoPath("../secret"), false);
  assert.equal(isValidRepoPath("/etc/passwd"), false);
  assert.equal(isValidRepoPath(""), false);
  assert.equal(isValidBranchName("feature/x"), true);
  assert.equal(isValidBranchName("-D"), false);
  assert.equal(isValidBranchName("a..b"), false);
  assert.equal(isValidBranchName("bad name"), false);
  assert.equal(isValidCommitHash("abc123"), true);
  assert.equal(isValidCommitHash("abc123; rm -rf /"), false);
});

test("reads panel state and drives the full read/write flow in a temp repo", async (t) => {
  const dir = makeRepo(t);

  fs.writeFileSync(path.join(dir, "a.txt"), "two\n");
  fs.writeFileSync(path.join(dir, "untracked.txt"), "u\n");
  let state = await readGitPanelState(dir);
  assert.equal(state.error, undefined);
  assert.equal(state.head, "main");
  assert.ok(state.layout.nodes.length >= 1);
  assert.ok(state.branches.some((b) => b.name === "main" && b.current));
  assert.deepEqual(
    state.files.map((f) => f.path).sort(),
    ["a.txt", "untracked.txt"]
  );

  // stage + commit
  assert.equal((await gitStagePaths(dir, ["a.txt"], true)).ok, true);
  state = await readGitPanelState(dir);
  assert.equal(state.files.find((f) => f.path === "a.txt").status, "M ");
  const committed = await gitCommit(dir, "second commit");
  assert.equal(committed.ok, true, committed.error);
  assert.equal(git(dir, "log", "-1", "--pretty=%s"), "second commit");

  // branch create, switch, merge
  assert.equal((await gitCreateBranch(dir, "feature")).ok, true);
  assert.equal(git(dir, "rev-parse", "--abbrev-ref", "HEAD"), "feature");
  fs.writeFileSync(path.join(dir, "b.txt"), "b\n");
  assert.equal((await gitStagePaths(dir, ["b.txt"], true)).ok, true);
  assert.equal((await gitCommit(dir, "feature commit")).ok, true);
  assert.equal((await gitCheckoutBranch(dir, "main")).ok, true);
  const merged = await gitMergeBranch(dir, "feature");
  assert.equal(merged.ok, true, merged.error);
  assert.equal((await gitDeleteBranch(dir, "feature")).ok, true);

  // diff
  const hash = git(dir, "rev-parse", "HEAD");
  const diff = await readCommitDiff(dir, hash);
  assert.equal(diff.error, undefined);
  assert.match(diff.text, /feature commit/);

  // cherry-pick a commit from a side branch, then reset back
  assert.equal((await gitCreateBranch(dir, "pick")).ok, true);
  fs.writeFileSync(path.join(dir, "c.txt"), "c\n");
  assert.equal((await gitStagePaths(dir, ["c.txt"], true)).ok, true);
  assert.equal((await gitCommit(dir, "pick commit")).ok, true);
  const pickHash = git(dir, "rev-parse", "HEAD");
  assert.equal((await gitCheckoutBranch(dir, "main")).ok, true);
  const picked = await gitCherryPick(dir, pickHash);
  assert.equal(picked.ok, true, picked.error);
  assert.ok(fs.existsSync(path.join(dir, "c.txt")));
  const reset = await gitReset(dir, hash, "hard");
  assert.equal(reset.ok, true, reset.error);
  assert.equal(git(dir, "rev-parse", "HEAD"), hash);
  assert.equal(fs.existsSync(path.join(dir, "c.txt")), false);
});

test("stage/unstage and commit validation reject bad input", async (t) => {
  const dir = makeRepo(t);
  assert.equal((await gitStagePaths(dir, ["../x"], true)).ok, false);
  assert.equal((await gitCommit(dir, "   ")).ok, false);
  assert.equal((await gitCheckoutBranch(dir, "--orphan")).ok, false);
  assert.equal((await gitCherryPick(dir, "not-a-hash")).ok, false);
});
