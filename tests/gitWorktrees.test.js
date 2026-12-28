const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  chatWorktreePath,
  createChatWorktree,
  inspectChatWorktree,
  mergeChatWorktree,
  parseWorktreeListPorcelain,
  removeChatWorktree,
  repoWorktreeDirName,
  sanitizeWorktreeSlug,
  worktreeBranchName,
  expandHome,
} = require("../out/gitWorktrees.js");

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Harbor Test",
      GIT_AUTHOR_EMAIL: "harbor@example.com",
      GIT_COMMITTER_NAME: "Harbor Test",
      GIT_COMMITTER_EMAIL: "harbor@example.com",
    },
  });
}

function makeRepo() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-wt-repo-"));
  execFileSync("git", ["init", "-q"], { cwd });
  fs.writeFileSync(path.join(cwd, "README.md"), "hello\n");
  git(cwd, ["add", "README.md"]);
  git(cwd, ["commit", "-q", "-m", "init"]);
  return cwd;
}

function makeWorktreeDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-wt-home-"));
}

test("slug/branch/path are deterministic and safe", () => {
  const slug = sanitizeWorktreeSlug("chat_123/abc");
  assert.match(slug, /^[a-f0-9]{8}$/);
  assert.equal(slug, sanitizeWorktreeSlug("chat_123/abc"));
  assert.equal(worktreeBranchName("harbor/", slug), `harbor/${slug}`);
  assert.equal(worktreeBranchName("feature", slug), `feature/${slug}`);
  assert.equal(worktreeBranchName("", slug), slug);
  assert.equal(expandHome("~/x"), path.join(os.homedir(), "x"));

  const repoRoot = "/tmp/My Repo";
  const dir = repoWorktreeDirName(repoRoot, "/tmp/wt-root");
  assert.ok(dir.startsWith(path.join("/tmp/wt-root", "My-Repo-")));
  const p = chatWorktreePath(repoRoot, "/tmp/wt-root", "chat-1");
  assert.ok(p.startsWith(dir + path.sep));
  assert.ok(p.endsWith(sanitizeWorktreeSlug("chat-1")));
});

test("parseWorktreeListPorcelain parses main + linked worktrees", () => {
  const out = [
    "worktree /repo",
    "HEAD 1111111111111111111111111111111111111111",
    "branch refs/heads/main",
    "",
    "worktree /repo-wt",
    "HEAD 2222222222222222222222222222222222222222",
    "branch refs/heads/harbor/abcd1234",
    "",
  ].join("\n");
  const entries = parseWorktreeListPorcelain(out);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].path, "/repo");
  assert.equal(entries[0].branch, "main");
  assert.equal(entries[1].branch, "harbor/abcd1234");
  assert.equal(entries[1].bare, false);
  assert.equal(entries[1].detached, false);
});

test("create → inspect → merge → remove on a temp repo", async () => {
  const repo = makeRepo();
  const root = makeWorktreeDir();
  const slug = sanitizeWorktreeSlug("chat-a");
  const branch = worktreeBranchName("harbor/", slug);
  const target = path.join(root, slug);

  const created = await createChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(created.ok, true, created.error);
  assert.equal(created.branch, branch);
  assert.ok(fs.existsSync(target));

  let inspect = await inspectChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(inspect.exists, true);
  assert.equal(inspect.registered, true);
  assert.equal(inspect.dirty, false);
  assert.equal(inspect.branchExists, true);
  assert.equal(inspect.unmergedCommits, 0);

  // Uncommitted change in the worktree → dirty.
  fs.writeFileSync(path.join(target, "README.md"), "changed\n");
  inspect = await inspectChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(inspect.dirty, true);
  assert.equal(inspect.dirtyFiles, 1);

  git(target, ["add", "README.md"]);
  git(target, ["commit", "-q", "-m", "worktree change"]);
  inspect = await inspectChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(inspect.dirty, false);
  assert.equal(inspect.unmergedCommits, 1);

  // Merge into the main workspace (clean, on its current branch).
  const merged = await mergeChatWorktree({ repoRoot: repo, branch, baseRef: "HEAD" });
  assert.equal(merged.ok, true, merged.error);
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), "changed\n");

  inspect = await inspectChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(inspect.unmergedCommits, 0);

  // Remove: clean worktree goes away; branch deleted by default.
  const removed = await removeChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(removed.ok, true, removed.error);
  assert.equal(fs.existsSync(target), false);
  inspect = await inspectChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(inspect.exists, false);
  assert.equal(inspect.registered, false);
  assert.equal(inspect.branchExists, false);
});

test("dirty removal requires force; deleteBranch:false keeps the branch", async () => {
  const repo = makeRepo();
  const root = makeWorktreeDir();
  const branch = "harbor/dirty001";
  const target = path.join(root, "dirty001");
  const created = await createChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(created.ok, true, created.error);
  fs.writeFileSync(path.join(target, "README.md"), "dirty\n");

  const refused = await removeChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(refused.ok, false);
  assert.ok(fs.existsSync(target));

  const forced = await removeChatWorktree({
    repoRoot: repo,
    path: target,
    branch,
    force: true,
    deleteBranch: false,
  });
  assert.equal(forced.ok, true, forced.error);
  assert.equal(fs.existsSync(target), false);
  const inspect = await inspectChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(inspect.branchExists, true);
});

test("branch/path collision gets a -2 suffix", async () => {
  const repo = makeRepo();
  const root = makeWorktreeDir();
  const branch = "harbor/dup00001";
  const target = path.join(root, "dup00001");
  const first = await createChatWorktree({ repoRoot: repo, path: target, branch });
  const second = await createChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(first.ok, true, first.error);
  assert.equal(second.ok, true, second.error);
  assert.equal(second.branch, `${branch}-2`);
  assert.equal(second.path, `${target}-2`);
});

test("create fails cleanly: not a repo, unknown base ref", async () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-wt-plain-"));
  const root = makeWorktreeDir();
  const notRepo = await createChatWorktree({
    repoRoot: plain,
    path: path.join(root, "a"),
    branch: "harbor/a",
  });
  assert.equal(notRepo.ok, false);
  assert.match(notRepo.error, /not a git repository/i);

  const repo = makeRepo();
  const badBase = await createChatWorktree({
    repoRoot: repo,
    path: path.join(root, "b"),
    branch: "harbor/b",
    baseRef: "no-such-branch",
  });
  assert.equal(badBase.ok, false);
  assert.match(badBase.error, /base ref/i);
});

test("merge preconditions: dirty main workspace and wrong base branch", async () => {
  const repo = makeRepo();
  const root = makeWorktreeDir();
  const branch = "harbor/mrg00001";
  const target = path.join(root, "mrg00001");
  const created = await createChatWorktree({ repoRoot: repo, path: target, branch });
  assert.equal(created.ok, true, created.error);
  fs.writeFileSync(path.join(target, "new.txt"), "x\n");
  git(target, ["add", "new.txt"]);
  git(target, ["commit", "-q", "-m", "worktree commit"]);

  // Wrong base branch.
  const wrongBase = await mergeChatWorktree({
    repoRoot: repo,
    branch,
    baseRef: "some-other-branch",
  });
  assert.equal(wrongBase.ok, false);
  assert.match(wrongBase.error, /switch/);

  // Dirty main workspace.
  fs.writeFileSync(path.join(repo, "dirty.txt"), "x");
  const dirtyMain = await mergeChatWorktree({ repoRoot: repo, branch, baseRef: "HEAD" });
  assert.equal(dirtyMain.ok, false);
  assert.match(dirtyMain.error, /uncommitted/i);
  fs.rmSync(path.join(repo, "dirty.txt"));
});
