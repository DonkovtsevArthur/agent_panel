import { execFile } from "child_process";
import { promisify } from "util";
import { gitEnvWithUtf8Locale } from "./gitCommandPolicy";
import { readGitGraph } from "./gitGraph";
import type {
  GitBranchInfo,
  GitPanelState,
  GitStatusFile,
} from "@harbor/host-protocol";

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 20000;
const MAX_DIFF_CHARS = 200_000;

export interface GitCommandResult {
  ok: boolean;
  output?: string;
  /** Raw stdout (not trimmed) — for machine-readable parsers. */
  stdout?: string;
  /** Raw stderr (not trimmed). */
  stderr?: string;
  error?: string;
}

function errorText(err: unknown): string {
  if (!err) {
    return "";
  }
  if (typeof err === "object") {
    const stderr = (err as { stderr?: unknown }).stderr;
    const stdout = (err as { stdout?: unknown }).stdout;
    const parts = [stderr, stdout]
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .filter(Boolean);
    if (parts.length) {
      return parts.join("\n");
    }
    const message = (err as { message?: unknown }).message;
    if (typeof message === "string" && message) {
      return message;
    }
  }
  return String(err);
}

async function runGit(
  cwd: string,
  args: string[],
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<GitCommandResult> {
  try {
    const { stdout, stderr } = await execFileAsync("git", [...args], {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      timeout: timeoutMs,
      windowsHide: true,
      env: gitEnvWithUtf8Locale(process.env),
    });
    const rawOut = String(stdout || "");
    const rawErr = String(stderr || "");
    const output = [rawOut, rawErr]
      .map((v) => v.trim())
      .filter(Boolean)
      .join("\n");
    return { ok: true, output, stdout: rawOut, stderr: rawErr };
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err
        ? String((err as { stderr?: unknown }).stderr || "")
        : "";
    const stdout =
      err && typeof err === "object" && "stdout" in err
        ? String((err as { stdout?: unknown }).stdout || "")
        : "";
    return {
      ok: false,
      error: errorText(err) || "git command failed",
      stdout,
      stderr,
    };
  }
}

/** Reject unsafe paths before they reach git argv (`--` is always appended too). */
export function isValidRepoPath(value: string): boolean {
  const p = String(value || "").trim();
  if (!p || p.includes("\0") || p.startsWith("/") || p.startsWith("\\")) {
    return false;
  }
  if (/(^|\/)\.\.(\/|$)/.test(p.replace(/\\/g, "/"))) {
    return false;
  }
  return true;
}

/** Validate a branch name / revision-like token passed as an argv value. */
export function isValidBranchName(value: string): boolean {
  const name = String(value || "").trim();
  if (!name || name.length > 250) {
    return false;
  }
  if (name.startsWith("-") || name.startsWith("/") || name.endsWith("/")) {
    return false;
  }
  if (/[\s~^:?*[\\\0]/.test(name) || name.includes("..") || name.includes("@{")) {
    return false;
  }
  return true;
}

/** Validate a commit hash (short or full SHA / SHA-256). */
export function isValidCommitHash(value: string): boolean {
  return /^[0-9a-f]{4,64}$/i.test(String(value || "").trim());
}

/** Parse `git status --porcelain=v1 -z --untracked-files=all`. */
export function parseStatusPorcelain(output: string): GitStatusFile[] {
  const files: GitStatusFile[] = [];
  const records = String(output || "").split("\0");
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!record || record.length < 4) {
      continue;
    }
    const index = record[0];
    const worktree = record[1];
    const status = record.slice(0, 2);
    const filePath = record.slice(3);
    let origPath: string | undefined;
    if (index === "R" || index === "C" || worktree === "R" || worktree === "C") {
      origPath = records[i + 1] || undefined;
      if (origPath) {
        i += 1;
      }
    }
    files.push({ path: filePath, origPath, status, index, worktree });
  }
  return files;
}

/** Parse `git branch --format=%(refname:short)%x1f%(HEAD)%x1f%(upstream:short)`. */
export function parseBranches(output: string, remotes: string[] = []): GitBranchInfo[] {
  const branches: GitBranchInfo[] = [];
  for (const line of String(output || "").split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const [nameRaw, headRaw, upstreamRaw] = line.split("\x1f");
    const name = (nameRaw || "").trim();
    if (!name || name.endsWith("/HEAD")) {
      continue;
    }
    const isRemote = remotes.some((r) => name.startsWith(`${r}/`));
    branches.push({
      name,
      current: (headRaw || "").trim() === "*",
      remote: isRemote,
      upstream: (upstreamRaw || "").trim() || undefined,
    });
  }
  // Current branch first, then local branches, then remotes.
  branches.sort((a, b) => {
    if (a.current !== b.current) {
      return a.current ? -1 : 1;
    }
    if (a.remote !== b.remote) {
      return a.remote ? 1 : -1;
    }
    return a.name.localeCompare(b.name);
  });
  return branches;
}

export async function readGitPanelState(cwd: string): Promise<GitPanelState> {
  const [graph, branchesResult, statusResult] = await Promise.all([
    readGitGraph(cwd, { limit: 300 }),
    runGit(
      cwd,
      [
        "branch",
        "--all",
        "--format=%(refname:short)%1f%(HEAD)%1f%(upstream:short)",
      ],
      8000
    ),
    runGit(
      cwd,
      ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
      8000
    ),
  ]);

  const error =
    graph.error ||
    (!branchesResult.ok ? branchesResult.error : undefined) ||
    (!statusResult.ok ? statusResult.error : undefined);

  const remotes = await readRemoteList(cwd);
  const branches = branchesResult.ok
    ? parseBranches(branchesResult.stdout || "", remotes)
    : [];
  const files = statusResult.ok
    ? parseStatusPorcelain(statusResult.stdout || "")
    : [];

  return {
    head: graph.head,
    branches,
    files,
    layout: graph.layout,
    error,
  };
}

async function readRemoteList(cwd: string): Promise<string[]> {
  const result = await runGit(cwd, ["remote"], 4000);
  if (!result.ok) {
    return [];
  }
  return String(result.stdout ?? result.output ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function readCommitDiff(
  cwd: string,
  hash: string
): Promise<{ text: string; error?: string }> {
  if (!isValidCommitHash(hash)) {
    return { text: "", error: "Invalid commit hash" };
  }
  const result = await runGit(
    cwd,
    [
      "show",
      "--no-color",
      "--patch",
      "--stat",
      "--format=fuller",
      hash.trim(),
    ],
    15000
  );
  if (!result.ok) {
    return { text: "", error: result.error };
  }
  let text = result.stdout ?? result.output ?? "";
  if (text.length > MAX_DIFF_CHARS) {
    text = `${text.slice(0, MAX_DIFF_CHARS)}\n… (diff truncated)`;
  }
  return { text };
}

function validatePaths(paths: string[]): string[] | { error: string } {
  const list = (Array.isArray(paths) ? paths : [])
    .map((p) => String(p || "").trim())
    .filter(Boolean);
  if (!list.length) {
    return { error: "No paths" };
  }
  for (const p of list) {
    if (!isValidRepoPath(p)) {
      return { error: `Invalid path: ${p}` };
    }
  }
  return list;
}

export async function gitStagePaths(
  cwd: string,
  paths: string[],
  stage: boolean
): Promise<GitCommandResult> {
  const valid = validatePaths(paths);
  if (!Array.isArray(valid)) {
    return { ok: false, error: valid.error };
  }
  if (stage) {
    return runGit(cwd, ["add", "-A", "--", ...valid]);
  }
  const restore = await runGit(cwd, [
    "restore",
    "--staged",
    "--",
    ...valid,
  ]);
  if (restore.ok) {
    return restore;
  }
  // Older git / unborn HEAD fallback.
  return runGit(cwd, ["reset", "-q", "HEAD", "--", ...valid]);
}

export async function gitDiscardPaths(
  cwd: string,
  paths: string[]
): Promise<GitCommandResult> {
  const valid = validatePaths(paths);
  if (!Array.isArray(valid)) {
    return { ok: false, error: valid.error };
  }
  const restore = await runGit(cwd, [
    "restore",
    "--staged",
    "--worktree",
    "--source=HEAD",
    "--",
    ...valid,
  ]);
  const clean = await runGit(cwd, ["clean", "-f", "--", ...valid]);
  if (!restore.ok && !clean.ok) {
    return { ok: false, error: restore.error || clean.error };
  }
  return {
    ok: true,
    output: [restore.output, clean.output].filter(Boolean).join("\n"),
  };
}

export async function gitCommit(
  cwd: string,
  message: string,
  paths?: string[],
  amend = false
): Promise<GitCommandResult> {
  const text = String(message || "").trim();
  if (!text) {
    return { ok: false, error: "Commit message is empty" };
  }
  const list = Array.isArray(paths) ? paths.filter(Boolean) : [];
  if (list.length) {
    const staged = await gitStagePaths(cwd, list, true);
    if (!staged.ok) {
      return staged;
    }
  }
  const args = ["commit", "-m", text];
  if (amend) {
    args.push("--amend");
  }
  return runGit(cwd, args, 30000);
}

export async function gitCheckoutBranch(
  cwd: string,
  name: string
): Promise<GitCommandResult> {
  if (!isValidBranchName(name)) {
    return { ok: false, error: "Invalid branch name" };
  }
  return runGit(cwd, ["switch", name.trim()]);
}

export async function gitCreateBranch(
  cwd: string,
  name: string,
  startPoint?: string
): Promise<GitCommandResult> {
  if (!isValidBranchName(name)) {
    return { ok: false, error: "Invalid branch name" };
  }
  const args = ["switch", "-c", name.trim()];
  const start = String(startPoint || "").trim();
  if (start) {
    if (!isValidBranchName(start)) {
      return { ok: false, error: "Invalid start point" };
    }
    args.push(start);
  }
  return runGit(cwd, args);
}

export async function gitDeleteBranch(
  cwd: string,
  name: string,
  force = false
): Promise<GitCommandResult> {
  if (!isValidBranchName(name)) {
    return { ok: false, error: "Invalid branch name" };
  }
  return runGit(cwd, ["branch", force ? "-D" : "-d", name.trim()]);
}

export async function gitMergeBranch(
  cwd: string,
  name: string
): Promise<GitCommandResult> {
  if (!isValidBranchName(name)) {
    return { ok: false, error: "Invalid branch name" };
  }
  return runGit(cwd, ["merge", "--no-edit", name.trim()], 30000);
}

export async function gitRebaseBranch(
  cwd: string,
  name: string
): Promise<GitCommandResult> {
  if (!isValidBranchName(name)) {
    return { ok: false, error: "Invalid branch name" };
  }
  return runGit(cwd, ["rebase", name.trim()], 30000);
}

export async function gitCherryPick(
  cwd: string,
  hash: string
): Promise<GitCommandResult> {
  if (!isValidCommitHash(hash)) {
    return { ok: false, error: "Invalid commit hash" };
  }
  return runGit(cwd, ["cherry-pick", hash.trim()], 30000);
}

export async function gitReset(
  cwd: string,
  hash: string,
  mode: "soft" | "mixed" | "hard"
): Promise<GitCommandResult> {
  if (!isValidCommitHash(hash)) {
    return { ok: false, error: "Invalid commit hash" };
  }
  const safeMode = mode === "soft" || mode === "mixed" ? mode : "hard";
  return runGit(cwd, ["reset", `--${safeMode}`, hash.trim()], 15000);
}

export async function gitPush(
  cwd: string,
  setUpstream = false
): Promise<GitCommandResult> {
  if (!setUpstream) {
    return runGit(cwd, ["push"], 60000);
  }
  const head = await runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"], 4000);
  const branch = String(head.output || "").trim();
  if (!head.ok || !branch || branch === "HEAD" || !isValidBranchName(branch)) {
    return {
      ok: false,
      error: "Detached HEAD — cannot set upstream automatically",
    };
  }
  return runGit(cwd, ["push", "-u", "origin", branch], 60000);
}

export async function gitPull(cwd: string): Promise<GitCommandResult> {
  return runGit(cwd, ["pull", "--no-edit"], 60000);
}

export async function gitFetch(cwd: string): Promise<GitCommandResult> {
  return runGit(cwd, ["fetch", "--all", "--prune"], 60000);
}
