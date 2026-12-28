const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  baseRefForNewChat,
  chatWorktreeView,
  ensureWorktreeForNewChat,
  mergeWorktreeForChat,
  refreshChatWorktree,
  removeWorktreeForChat,
  resolveChatRoots,
  withChatWorkspaceRoots,
} = require("../out/worktreeSessions.js");
const { resolveHarborProjectRoot, resolveWorkspaceRoot } = require("../out/workspaceRoot.js");

const SETTINGS = {
  enabled: true,
  directory: "",
  baseBranch: "",
  branchPrefix: "harbor/",
};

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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-wt-sessions-repo-"));
  execFileSync("git", ["init", "-q"], { cwd });
  fs.writeFileSync(path.join(cwd, "README.md"), "hello\n");
  git(cwd, ["add", "README.md"]);
  git(cwd, ["commit", "-q", "-m", "init"]);
  return cwd;
}

function makeDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-wt-sessions-home-"));
}

test("disabled setting leaves the chat without a worktree", async () => {
  const repo = makeRepo();
  const chat = { id: "chat-disabled" };
  const res = await ensureWorktreeForNewChat(chat, {
    repoRoot: repo,
    settings: { ...SETTINGS, enabled: false },
  });
  assert.equal(res.ok, true);
  assert.equal(chat.worktree, undefined);
});

test("enabled setting creates a worktree and resolves chat roots", async () => {
  const repo = makeRepo();
  const root = makeDir();
  const chat = { id: "chat-enabled" };
  const res = await ensureWorktreeForNewChat(chat, {
    repoRoot: repo,
    settings: { ...SETTINGS, directory: root },
  });
  assert.equal(res.ok, true, res.error);
  assert.equal(chat.worktree.state, undefined);
  assert.ok(chat.worktree.path.startsWith(root));
  assert.ok(fs.existsSync(chat.worktree.path));
  assert.equal(chat.worktree.branch.startsWith("harbor/"), true);

  const roots = resolveChatRoots(chat, repo);
  assert.equal(roots.repoRoot, path.resolve(chat.worktree.path));
  assert.equal(roots.harborRoot, path.resolve(repo));
  assert.equal(roots.isWorktree, true);

  const plain = resolveChatRoots({ id: "plain" }, repo);
  assert.equal(plain.repoRoot, path.resolve(repo));
  assert.equal(plain.harborRoot, path.resolve(repo));
  assert.equal(plain.isWorktree, false);

  const view = chatWorktreeView(chat);
  assert.equal(view.branch, chat.worktree.branch);
  assert.equal(view.state, "ready");
});

test("withChatWorkspaceRoots exposes worktree repo root and main harbor root", async () => {
  const repo = makeRepo();
  const root = makeDir();
  const chat = { id: "chat-als" };
  await ensureWorktreeForNewChat(chat, {
    repoRoot: repo,
    settings: { ...SETTINGS, directory: root },
  });
  await withChatWorkspaceRoots(chat, repo, () => {
    assert.equal(resolveWorkspaceRoot(), path.resolve(chat.worktree.path));
    assert.equal(resolveHarborProjectRoot(), path.resolve(repo));
  });
  await withChatWorkspaceRoots({ id: "plain" }, repo, () => {
    assert.equal(resolveWorkspaceRoot(), path.resolve(repo));
    assert.equal(resolveHarborProjectRoot(), path.resolve(repo));
  });
});

test("non-git workspace fails open: error binding, main root", async () => {
  const plain = makeDir();
  const chat = { id: "chat-plain" };
  const res = await ensureWorktreeForNewChat(chat, {
    repoRoot: plain,
    settings: { ...SETTINGS, directory: makeDir() },
  });
  assert.equal(res.ok, false);
  assert.equal(chat.worktree.state, "error");
  assert.ok(chat.worktree.error);
  const roots = resolveChatRoots(chat, plain);
  assert.equal(roots.repoRoot, path.resolve(plain));
  assert.equal(roots.isWorktree, false);
});

test("refresh marks a vanished worktree as missing", async () => {
  const repo = makeRepo();
  const root = makeDir();
  const chat = { id: "chat-vanish" };
  await ensureWorktreeForNewChat(chat, {
    repoRoot: repo,
    settings: { ...SETTINGS, directory: root },
  });
  const wtPath = chat.worktree.path;
  git(repo, ["worktree", "remove", "--force", wtPath]);
  const inspect = await refreshChatWorktree(chat, repo);
  assert.equal(inspect.exists, false);
  assert.equal(chat.worktree.state, "missing");
  const roots = resolveChatRoots(chat, repo);
  assert.equal(roots.repoRoot, path.resolve(repo));
});

test("baseRefForNewChat inherits the parent chat worktree branch", async () => {
  const repo = makeRepo();
  const root = makeDir();
  const parent = { id: "chat-parent" };
  await ensureWorktreeForNewChat(parent, {
    repoRoot: repo,
    settings: { ...SETTINGS, directory: root },
  });
  assert.equal(baseRefForNewChat(parent, SETTINGS), parent.worktree.branch);
  assert.equal(baseRefForNewChat({ id: "fresh" }, SETTINGS), "HEAD");
  assert.equal(
    baseRefForNewChat({ id: "fresh" }, { ...SETTINGS, baseBranch: "main" }),
    "main"
  );
});

test("merge + remove lifecycle through chat bindings", async () => {
  const repo = makeRepo();
  const root = makeDir();
  const chat = { id: "chat-life" };
  await ensureWorktreeForNewChat(chat, {
    repoRoot: repo,
    settings: { ...SETTINGS, directory: root },
  });
  const binding = chat.worktree;
  fs.writeFileSync(path.join(binding.path, "feature.txt"), "feature\n");
  git(binding.path, ["add", "feature.txt"]);
  git(binding.path, ["commit", "-q", "-m", "feature"]);

  const merged = await mergeWorktreeForChat(chat, repo);
  assert.equal(merged.ok, true, merged.message);
  assert.ok(fs.existsSync(path.join(repo, "feature.txt")));

  // Dirty removal needs an explicit force confirmation.
  fs.writeFileSync(path.join(binding.path, "wip.txt"), "wip\n");
  const refused = await removeWorktreeForChat(chat, repo, {});
  assert.equal(refused.ok, false);
  assert.equal(refused.needsForce, true);

  const removed = await removeWorktreeForChat(chat, repo, { force: true });
  assert.equal(removed.ok, true, removed.message);
  assert.equal(chat.worktree.state, "removed");
  assert.equal(fs.existsSync(binding.path), false);
  // Merged branch (0 unmerged commits) is deleted by default.
  const branches = git(repo, ["branch", "--list", binding.branch]).trim();
  assert.equal(branches, "");

  // The chat continues on the main workspace root.
  const roots = resolveChatRoots(chat, repo);
  assert.equal(roots.repoRoot, path.resolve(repo));
  assert.equal(roots.isWorktree, false);
});
