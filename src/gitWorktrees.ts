/**
 * Git worktree layer for Worktree Sessions (SDD-WT-001).
 *
 * Pure/Node module: no `vscode` import, so it runs in unit tests and in the
 * JetBrains sidecar. Every git call uses a tokenized argv (no shell) and a
 * bounded timeout; expected failures come back as `{ ok: false, error }`
 * instead of throwing.
 */
import { execFile } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const WORKTREE_GIT_TIMEOUT_MS = 15_000;
export const DEFAULT_WORKTREE_BRANCH_PREFIX = "harbor/";

export interface GitWorktreeEntry {
  path: string;
  head?: string;
  /** Short branch name when the worktree is on a branch. */
  branch?: string;
  bare: boolean;
  detached: boolean;
  prunable?: string;
}

export interface WorktreeInspect {
  exists: boolean;
  registered: boolean;
  dirty: boolean;
  dirtyFiles: number;
  branchExists: boolean;
  unmergedCommits: number;
}

export interface CreateChatWorktreeInput {
  repoRoot: string;
  path: string;
  branch: string;
  baseRef?: string;
  timeoutMs?: number;
}

export type CreateChatWorktreeResult =
  | { ok: true; path: string; branch: string; baseRef: string }
  | { ok: false; error: string };

export interface InspectChatWorktreeInput {
  repoRoot: string;
  path: string;
  branch: string;
  baseRef?: string;
  timeoutMs?: number;
}

export interface MergeChatWorktreeInput {
  repoRoot: string;
  branch: string;
  baseRef?: string;
  timeoutMs?: number;
}

export type MergeChatWorktreeResult =
  | { ok: true; output: string }
  | { ok: false; error: string };

export interface RemoveChatWorktreeInput {
  repoRoot: string;
  path: string;
  branch?: string;
  force?: boolean;
  /** Default true — delete the chat branch after removing the worktree. */
  deleteBranch?: boolean;
  timeoutMs?: number;
}

export type RemoveChatWorktreeResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

interface GitRun {
  ok: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

function runGit(
  cwd: string,
  args: string[],
  timeoutMs = WORKTREE_GIT_TIMEOUT_MS
): Promise<GitRun> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      {
        cwd,
        maxBuffer: 16 * 1024 * 1024,
        timeout: Math.max(1, timeoutMs),
        killSignal: "SIGKILL",
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error, stdout, stderr) => {
        const out = String(stdout || "");
        const err = String(stderr || "");
        if (error) {
          resolve({
            ok: false,
            stdout: out,
            stderr: err,
            error: err.trim() || String(error.message || error),
          });
          return;
        }
        resolve({ ok: true, stdout: out, stderr: err });
      }
    );
  });
}

function safeRealpath(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function samePath(a: string, b: string): boolean {
  return safeRealpath(a) === safeRealpath(b);
}

/** Expand a leading `~` to the user's home directory. */
export function expandHome(raw: string): string {
  const value = String(raw || "").trim();
  if (!value) {
    return value;
  }
  if (value === "~") {
    return os.homedir();
  }
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(os.homedir(), value.slice(2));
  }
  return value;
}

/** Default root for Harbor-managed worktrees (outside the repository). */
export function defaultWorktreeHome(): string {
  return path.join(os.homedir(), ".harbor", "worktrees");
}

/** Resolve the configured worktree root (`directory` setting; empty → default). */
export function resolveWorktreeRootDir(directory?: string): string {
  const raw = String(directory || "").trim();
  return raw ? path.resolve(expandHome(raw)) : defaultWorktreeHome();
}

/**
 * Deterministic, filesystem/git-safe slug for a chat. 8 hex chars from
 * sha1(chatId) — unique enough per chat and never collides with user wording.
 */
export function sanitizeWorktreeSlug(chatId: string): string {
  const raw = String(chatId || "").trim() || "chat";
  return crypto.createHash("sha1").update(raw).digest("hex").slice(0, 8);
}

/** Branch name for a chat worktree: `<prefix><slug>`. */
export function worktreeBranchName(prefix: string | undefined, slug: string): string {
  const rawPrefix = String(prefix ?? DEFAULT_WORKTREE_BRANCH_PREFIX).trim();
  const cleanPrefix = rawPrefix ? (rawPrefix.endsWith("/") ? rawPrefix : `${rawPrefix}/`) : "";
  return `${cleanPrefix}${slug}`;
}

/** Per-repository subdirectory under the worktree root: `<name>-<hash8>`. */
export function repoWorktreeDirName(repoRoot: string, rootDir?: string): string {
  const abs = path.resolve(repoRoot);
  const name = path
    .basename(abs)
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "repo";
  const hash = crypto.createHash("sha1").update(abs).digest("hex").slice(0, 8);
  return path.join(rootDir ? path.resolve(rootDir) : defaultWorktreeHome(), `${name}-${hash}`);
}

/** Absolute directory for a chat worktree. */
export function chatWorktreePath(
  repoRoot: string,
  directory: string | undefined,
  chatId: string
): string {
  return path.join(
    repoWorktreeDirName(repoRoot, resolveWorktreeRootDir(directory)),
    sanitizeWorktreeSlug(chatId)
  );
}

/** Parse `git worktree list --porcelain` output. */
export function parseWorktreeListPorcelain(stdout: string): GitWorktreeEntry[] {
  const blocks = String(stdout || "")
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const entries: GitWorktreeEntry[] = [];
  for (const block of blocks) {
    let entry: GitWorktreeEntry | undefined;
    for (const line of block.split(/\r?\n/)) {
      const space = line.indexOf(" ");
      const key = space === -1 ? line : line.slice(0, space);
      const value = space === -1 ? "" : line.slice(space + 1).trim();
      if (key === "worktree") {
        entry = { path: value, bare: false, detached: false };
        entries.push(entry);
        continue;
      }
      if (!entry) continue;
      if (key === "HEAD") entry.head = value;
      else if (key === "branch") {
        entry.branch = value.replace(/^refs\/heads\//, "");
      } else if (key === "bare") entry.bare = true;
      else if (key === "detached") entry.detached = true;
      else if (key === "prunable") entry.prunable = value || "prunable";
    }
  }
  return entries;
}

export async function isGitRepo(
  repoRoot: string,
  timeoutMs?: number
): Promise<boolean> {
  const res = await runGit(repoRoot, ["rev-parse", "--is-inside-work-tree"], timeoutMs);
  return res.ok && res.stdout.trim() === "true";
}

export async function listWorktrees(
  repoRoot: string,
  timeoutMs?: number
): Promise<GitWorktreeEntry[]> {
  const res = await runGit(repoRoot, ["worktree", "list", "--porcelain"], timeoutMs);
  return res.ok ? parseWorktreeListPorcelain(res.stdout) : [];
}

async function branchExists(
  repoRoot: string,
  branch: string,
  timeoutMs?: number
): Promise<boolean> {
  const res = await runGit(
    repoRoot,
    ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
    timeoutMs
  );
  return res.ok;
}

async function currentBranch(repoRoot: string, timeoutMs?: number): Promise<string> {
  const res = await runGit(repoRoot, ["symbolic-ref", "--short", "HEAD"], timeoutMs);
  return res.ok ? res.stdout.trim() : "";
}

/**
 * Create a branch + worktree for a chat. Suffixes `-2`, `-3`… are applied to
 * both branch and path if either already exists, so an existing branch or
 * directory is never reused.
 */
export async function createChatWorktree(
  input: CreateChatWorktreeInput
): Promise<CreateChatWorktreeResult> {
  const timeoutMs = input.timeoutMs ?? WORKTREE_GIT_TIMEOUT_MS;
  const repoRoot = path.resolve(String(input.repoRoot || ""));
  const baseRef = String(input.baseRef || "HEAD").trim() || "HEAD";
  if (!repoRoot || !fs.existsSync(repoRoot)) {
    return { ok: false, error: `repository not found: ${repoRoot || "?"}` };
  }
  if (!(await isGitRepo(repoRoot, timeoutMs))) {
    return { ok: false, error: "workspace is not a git repository" };
  }
  const headCheck = await runGit(
    repoRoot,
    ["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`],
    timeoutMs
  );
  if (!headCheck.ok) {
    return {
      ok: false,
      error: `cannot resolve base ref "${baseRef}" (no commits or unknown branch)`,
    };
  }

  const requestedBranch = String(input.branch || "").trim();
  if (!requestedBranch) {
    return { ok: false, error: "branch name is empty" };
  }
  const requestedPath = path.resolve(String(input.path || ""));
  if (!requestedPath) {
    return { ok: false, error: "worktree path is empty" };
  }

  let branch = requestedBranch;
  let targetPath = requestedPath;
  for (let attempt = 2; attempt < 1000; attempt += 1) {
    const branchTaken = await branchExists(repoRoot, branch, timeoutMs);
    const pathTaken = fs.existsSync(targetPath);
    if (!branchTaken && !pathTaken) {
      break;
    }
    branch = `${requestedBranch}-${attempt}`;
    targetPath = `${requestedPath}-${attempt}`;
    if (attempt === 999) {
      return { ok: false, error: `cannot allocate a free branch for ${requestedBranch}` };
    }
  }

  try {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  } catch (error) {
    return { ok: false, error: `cannot create worktree directory: ${String(error)}` };
  }

  const add = await runGit(
    repoRoot,
    ["worktree", "add", "-b", branch, targetPath, baseRef],
    timeoutMs
  );
  if (!add.ok) {
    return { ok: false, error: add.error || "git worktree add failed" };
  }
  return { ok: true, path: targetPath, branch, baseRef };
}

/** Read the current state of a chat worktree (never throws). */
export async function inspectChatWorktree(
  input: InspectChatWorktreeInput
): Promise<WorktreeInspect> {
  const timeoutMs = input.timeoutMs ?? WORKTREE_GIT_TIMEOUT_MS;
  const repoRoot = path.resolve(String(input.repoRoot || ""));
  const targetPath = path.resolve(String(input.path || ""));
  const branch = String(input.branch || "").trim();
  const baseRef = String(input.baseRef || "HEAD").trim() || "HEAD";
  const exists = Boolean(targetPath) && fs.existsSync(targetPath);

  const listed = await listWorktrees(repoRoot, timeoutMs);
  const registered = listed.some((entry) => samePath(entry.path, targetPath));

  let dirty = false;
  let dirtyFiles = 0;
  if (exists) {
    const status = await runGit(targetPath, ["status", "--porcelain"], timeoutMs);
    if (status.ok) {
      const lines = status.stdout.split(/\r?\n/).filter((line) => line.trim());
      dirtyFiles = lines.length;
      dirty = dirtyFiles > 0;
    }
  }

  const existsBranch = branch ? await branchExists(repoRoot, branch, timeoutMs) : false;
  let unmergedCommits = 0;
  if (existsBranch) {
    const count = await runGit(
      repoRoot,
      ["rev-list", "--count", `${baseRef}..${branch}`],
      timeoutMs
    );
    if (count.ok) {
      unmergedCommits = Math.max(0, Math.floor(Number(count.stdout.trim()) || 0));
    }
  }

  return { exists, registered, dirty, dirtyFiles, branchExists: existsBranch, unmergedCommits };
}

/**
 * Merge a chat branch into the base branch of the main repository. The main
 * workspace must be on the base branch with a clean working tree; a conflict
 * is aborted (`git merge --abort`) so the user's repo is left untouched.
 */
export async function mergeChatWorktree(
  input: MergeChatWorktreeInput
): Promise<MergeChatWorktreeResult> {
  const timeoutMs = input.timeoutMs ?? WORKTREE_GIT_TIMEOUT_MS;
  const repoRoot = path.resolve(String(input.repoRoot || ""));
  const branch = String(input.branch || "").trim();
  const baseRef = String(input.baseRef || "HEAD").trim() || "HEAD";
  if (!branch) {
    return { ok: false, error: "branch name is empty" };
  }
  if (!(await isGitRepo(repoRoot, timeoutMs))) {
    return { ok: false, error: "workspace is not a git repository" };
  }
  if (!(await branchExists(repoRoot, branch, timeoutMs))) {
    return { ok: false, error: `branch "${branch}" does not exist` };
  }
  const current = await currentBranch(repoRoot, timeoutMs);
  if (!current) {
    return { ok: false, error: "main workspace is not on a branch (detached HEAD)" };
  }
  if (baseRef !== "HEAD" && current !== baseRef) {
    return {
      ok: false,
      error: `main workspace is on "${current}", switch it to "${baseRef}" first`,
    };
  }
  if (current === branch) {
    return { ok: false, error: `main workspace is already on "${branch}"` };
  }
  const status = await runGit(repoRoot, ["status", "--porcelain"], timeoutMs);
  if (!status.ok) {
    return { ok: false, error: status.error || "git status failed" };
  }
  if (status.stdout.trim()) {
    return { ok: false, error: "main workspace has uncommitted changes" };
  }
  const merge = await runGit(repoRoot, ["merge", "--no-edit", branch], timeoutMs);
  if (!merge.ok) {
    const mergeHead = await runGit(repoRoot, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], timeoutMs);
    if (mergeHead.ok) {
      await runGit(repoRoot, ["merge", "--abort"], timeoutMs);
    }
    return { ok: false, error: merge.error || "git merge failed" };
  }
  return { ok: true, output: merge.stdout.trim() };
}

/**
 * Remove a worktree and (by default) its chat branch. Never removes a path
 * that is not a registered worktree; a dirty worktree requires `force`.
 */
export async function removeChatWorktree(
  input: RemoveChatWorktreeInput
): Promise<RemoveChatWorktreeResult> {
  const timeoutMs = input.timeoutMs ?? WORKTREE_GIT_TIMEOUT_MS;
  const repoRoot = path.resolve(String(input.repoRoot || ""));
  const targetPath = path.resolve(String(input.path || ""));
  const branch = String(input.branch || "").trim();
  if (!(await isGitRepo(repoRoot, timeoutMs))) {
    return { ok: false, error: "workspace is not a git repository" };
  }
  const listed = await listWorktrees(repoRoot, timeoutMs);
  const registered = listed.some((entry) => samePath(entry.path, targetPath));

  if (registered) {
    const args = ["worktree", "remove"];
    if (input.force) {
      args.push("--force");
    }
    args.push(targetPath);
    const removed = await runGit(repoRoot, args, timeoutMs);
    if (!removed.ok) {
      return {
        ok: false,
        error: input.force
          ? removed.error || "git worktree remove failed"
          : "worktree has uncommitted changes (force required)",
      };
    }
  } else if (fs.existsSync(targetPath)) {
    return {
      ok: false,
      error: `directory exists but is not a registered worktree: ${targetPath}`,
    };
  }

  await runGit(repoRoot, ["worktree", "prune"], timeoutMs);

  const deleteBranch = input.deleteBranch !== false;
  if (branch && deleteBranch && (await branchExists(repoRoot, branch, timeoutMs))) {
    await runGit(repoRoot, ["branch", "-D", branch], timeoutMs);
  }
  return { ok: true, message: branch && deleteBranch ? `worktree and branch ${branch} removed` : "worktree removed" };
}
