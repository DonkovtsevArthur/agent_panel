/**
 * Workspace checkpoints for the Pi runtime — parity with Cline's git-checkpoint
 * snapshots (`core.restore` / `core.compareCheckpoint`). Pure Node, no `vscode`
 * or Pi imports, so tests can drive it against a temp directory.
 *
 * Semantics (same as `restore: { messages: false, workspace: true }`):
 * - **save** — before a run starts, copy every git-known file (tracked +
 *   untracked, not ignored) into the checkpoint store; without git, copy the
 *   workspace tree minus the ignore list;
 * - **restore** — put those files back and delete files that appeared since;
 * - **compare** — content diffs (snapshot on the left) for files that differ.
 *
 * Store layout: `<root>/<workspace key>/<chatId>/<runCount>/` + `manifest.json`.
 * The default root is `~/.harbor/checkpoints`; tests pass their own.
 */
import { execFile } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { isIgnoredWorkspacePath } from "./workspaceIgnore";

/** Per-file / per-checkpoint caps: a checkpoint must stay cheap and bounded. */
export const PI_CHECKPOINT_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const PI_CHECKPOINT_MAX_TOTAL_BYTES = 300 * 1024 * 1024;
export const PI_CHECKPOINT_MAX_FILES = 30_000;
/** Checkpoints kept per chat — older runs are dropped. */
export const PI_CHECKPOINT_KEEP_RUNS = 5;
/** Diffs returned by `comparePiChatCheckpoint` (the panel opens one tab each). */
export const PI_CHECKPOINT_MAX_DIFFS = 200;

export interface PiCheckpointManifest {
  chatId: string;
  runCount: number;
  cwd: string;
  createdAt: number;
  /** Workspace-relative file paths captured. */
  files: string[];
  /** Files left out of the snapshot (caps), so restore knows they are unknown. */
  skipped: Array<{ path: string; reason: string }>;
}

export interface PiCheckpointResult {
  ok: boolean;
  error?: string;
}

export interface PiCheckpointDiff {
  filePath: string;
  leftContent: string;
  rightContent: string;
}

function defaultRoot(): string {
  return path.join(os.homedir(), ".harbor", "checkpoints");
}

function workspaceKey(cwd: string): string {
  return crypto.createHash("sha1").update(path.resolve(cwd)).digest("hex").slice(0, 16);
}

function chatDir(root: string, cwd: string, chatId: string): string {
  return path.join(root, workspaceKey(cwd), chatId);
}

function runDir(root: string, cwd: string, chatId: string, runCount: number): string {
  return path.join(chatDir(root, cwd, chatId), String(runCount));
}

function normalizeChatId(chatId: string | undefined): string {
  return String(chatId || "").trim();
}

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(String(stdout));
    });
  });
}

/**
 * Workspace-relative file list to snapshot. Git knows best what belongs to the
 * project (tracked + untracked, honoring .gitignore); without git fall back to
 * a tree walk minus the ignore list.
 */
export async function piCheckpointFileList(cwd: string): Promise<string[]> {
  try {
    const out = await git(cwd, ["ls-files", "-co", "--exclude-standard", "-z"]);
    return out
      .split("\0")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .filter((entry) => !isIgnoredWorkspacePath(entry));
  } catch {
    return walkFiles(cwd);
  }
}

async function walkFiles(cwd: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(path.join(cwd, prefix), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (isIgnoredWorkspacePath(relative) || entry.name === ".git") continue;
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(cwd, relative)));
    } else if (entry.isFile()) {
      out.push(relative);
    }
    if (out.length >= PI_CHECKPOINT_MAX_FILES) break;
  }
  return out;
}

async function readManifest(
  dir: string
): Promise<PiCheckpointManifest | undefined> {
  try {
    const raw = await fs.readFile(path.join(dir, "manifest.json"), "utf8");
    const parsed = JSON.parse(raw) as PiCheckpointManifest;
    return Array.isArray(parsed?.files) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

async function listRunCounts(
  root: string,
  cwd: string,
  chatId: string
): Promise<number[]> {
  let entries;
  try {
    entries = await fs.readdir(chatDir(root, cwd, chatId), {
      withFileTypes: true,
    });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => Number(entry.name))
    .filter((count) => Number.isInteger(count) && count > 0)
    .sort((a, b) => a - b);
}

/**
 * Snapshot the workspace before a run. Returns the manifest, or `undefined`
 * when there is nothing to snapshot (no workspace / no files).
 */
export async function savePiCheckpoint(input: {
  cwd: string;
  chatId: string;
  runCount?: number;
  root?: string;
}): Promise<PiCheckpointManifest | undefined> {
  const chatId = normalizeChatId(input.chatId);
  const cwd = path.resolve(input.cwd || "");
  if (!chatId || !cwd) return undefined;
  const root = input.root || defaultRoot();

  const files = await piCheckpointFileList(cwd);
  const existing = await listRunCounts(root, cwd, chatId);
  const runCount =
    Number(input.runCount) > 0
      ? Number(input.runCount)
      : (existing[existing.length - 1] ?? 0) + 1;

  const dir = runDir(root, cwd, chatId, runCount);
  const manifest: PiCheckpointManifest = {
    chatId,
    runCount,
    cwd,
    createdAt: Date.now(),
    files: [],
    skipped: [],
  };
  let totalBytes = 0;
  for (const relative of files) {
    if (manifest.files.length >= PI_CHECKPOINT_MAX_FILES) {
      manifest.skipped.push({ path: relative, reason: "max-files" });
      continue;
    }
    const source = path.join(cwd, relative);
    let size = 0;
    try {
      const stat = await fs.stat(source);
      size = stat.size;
    } catch {
      continue;
    }
    if (size > PI_CHECKPOINT_MAX_FILE_BYTES) {
      manifest.skipped.push({ path: relative, reason: "max-file-bytes" });
      continue;
    }
    if (totalBytes + size > PI_CHECKPOINT_MAX_TOTAL_BYTES) {
      manifest.skipped.push({ path: relative, reason: "max-total-bytes" });
      continue;
    }
    const target = path.join(dir, relative);
    try {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(source, target);
      manifest.files.push(relative);
      totalBytes += size;
    } catch {
      manifest.skipped.push({ path: relative, reason: "copy-failed" });
    }
  }

  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );
  await pruneOldRuns(root, cwd, chatId);
  return manifest;
}

/** Keep only the newest `PI_CHECKPOINT_KEEP_RUNS` runs of one chat. */
async function pruneOldRuns(
  root: string,
  cwd: string,
  chatId: string
): Promise<void> {
  const runs = await listRunCounts(root, cwd, chatId);
  const stale = runs.slice(0, Math.max(0, runs.length - PI_CHECKPOINT_KEEP_RUNS));
  for (const runCount of stale) {
    await fs.rm(runDir(root, cwd, chatId, runCount), {
      recursive: true,
      force: true,
    });
  }
}

/** Newest saved run of this chat (fallback when the caller has no run count). */
export async function latestPiCheckpointRunCount(
  chatId: string,
  cwd: string,
  root?: string
): Promise<number> {
  const runs = await listRunCounts(root || defaultRoot(), cwd, normalizeChatId(chatId));
  return runs[runs.length - 1] ?? 0;
}

async function loadRunManifest(
  chatId: string,
  cwd: string,
  runCount: number | undefined,
  root?: string
): Promise<PiCheckpointManifest | undefined> {
  const store = root || defaultRoot();
  const id = normalizeChatId(chatId);
  const target =
    Number(runCount) > 0
      ? Number(runCount)
      : await latestPiCheckpointRunCount(id, cwd, store);
  if (!target) return undefined;
  return readManifest(runDir(store, path.resolve(cwd), id, target));
}

/**
 * Restore the workspace to the snapshot: captured files go back, files created
 * since are removed (only files git knows / the walk sees — ignored paths and
 * `.git` are never touched).
 */
export async function restorePiChatCheckpoint(
  chatId: string,
  options: { cwd: string; checkpointRunCount?: number; root?: string }
): Promise<PiCheckpointResult> {
  const cwd = path.resolve(options.cwd || "");
  const manifest = await loadRunManifest(
    chatId,
    cwd,
    options.checkpointRunCount,
    options.root
  );
  if (!manifest) {
    return { ok: false, error: "No checkpoint yet in this chat" };
  }
  const dir = runDir(
    options.root || defaultRoot(),
    manifest.cwd,
    manifest.chatId,
    manifest.runCount
  );
  const wanted = new Set([
    ...manifest.files,
    ...manifest.skipped.map((entry) => entry.path),
  ]);
  try {
    for (const relative of manifest.files) {
      const target = path.join(cwd, relative);
      const source = path.join(dir, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(source, target);
    }
    // Files created after the snapshot are part of the state being restored.
    for (const relative of await piCheckpointFileList(cwd)) {
      if (wanted.has(relative)) continue;
      await fs.rm(path.join(cwd, relative), { force: true });
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  return { ok: true };
}

/** Content diffs snapshot → worktree for every file that differs. */
export async function comparePiChatCheckpoint(
  chatId: string,
  options: { cwd: string; checkpointRunCount?: number; root?: string }
): Promise<PiCheckpointResult & { diffs?: PiCheckpointDiff[] }> {
  const cwd = path.resolve(options.cwd || "");
  const manifest = await loadRunManifest(
    chatId,
    cwd,
    options.checkpointRunCount,
    options.root
  );
  if (!manifest) {
    return { ok: false, error: "No checkpoint yet in this chat" };
  }
  const dir = runDir(
    options.root || defaultRoot(),
    manifest.cwd,
    manifest.chatId,
    manifest.runCount
  );
  const diffs: PiCheckpointDiff[] = [];
  for (const relative of manifest.files) {
    if (diffs.length >= PI_CHECKPOINT_MAX_DIFFS) break;
    const left = await readFileOrEmpty(path.join(dir, relative));
    const right = await readFileOrEmpty(path.join(cwd, relative));
    if (left === right) continue;
    diffs.push({ filePath: relative, leftContent: left, rightContent: right });
  }
  return { ok: true, diffs };
}

async function readFileOrEmpty(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}
