/**
 * Workspace checkpoints for the Pi runtime — git-checkpoint style snapshots
 * of the workspace. Pure Node, no `vscode`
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
/**
 * A hung `git` (index lock, network FS) must not stall the turn — bounded.
 * The snapshot as a whole gets {@link PI_CHECKPOINT_SAVE_BUDGET_MS}.
 */
export const PI_CHECKPOINT_GIT_TIMEOUT_MS = 3_000;
/** Whole snapshot budget: list + copy + manifest. Exceeded → no checkpoint. */
export const PI_CHECKPOINT_SAVE_BUDGET_MS = 5_000;
/**
 * Files copied at once. The copy is the expensive part of a snapshot and the
 * budget above is measured in wall clock — a serial copy of a big tree blows it
 * and the run is dropped, so the pool keeps snapshots inside the budget.
 */
export const PI_CHECKPOINT_COPY_CONCURRENCY = 32;
/**
 * Only files at least this big are linked to the previous run when they are
 * unchanged: they are what fills the store, and there are few enough of them
 * that the extra lookup costs nothing. Smaller files are copied — linking them
 * costs more syscalls than it saves bytes (measured: `link` is slower than
 * `copyFile` per small file on APFS).
 */
export const PI_CHECKPOINT_LINK_MIN_BYTES = 64 * 1024;
/**
 * Store-wide cap on the logical bytes of every checkpoint (`~/.harbor/
 * checkpoints`, all workspaces and chats). Exceeded → oldest runs go first, the
 * newest run of every chat is kept. Copies are reflinked where the filesystem
 * supports it, so real disk use is usually lower — the cap stays conservative.
 */
export const PI_CHECKPOINT_MAX_STORE_BYTES = 2 * 1024 * 1024 * 1024;
/** How often a save may trigger the store-wide sweep (it scans every run). */
export const PI_CHECKPOINT_STORE_PRUNE_INTERVAL_MS = 30 * 60 * 1000;

/** Thrown when the save budget runs out; the caller drops the snapshot. */
class PiCheckpointBudgetExceeded extends Error {
  constructor() {
    super("pi checkpoint save budget exceeded");
    this.name = "PiCheckpointBudgetExceeded";
  }
}
/** Diffs returned by `comparePiChatCheckpoint` (the panel opens one tab each). */
export const PI_CHECKPOINT_MAX_DIFFS = 200;

export interface PiCheckpointManifest {
  chatId: string;
  runCount: number;
  cwd: string;
  createdAt: number;
  /**
   * Logical bytes of `files` — the store-wide budget sums it instead of walking
   * every snapshot. Older manifests omit it, the sweep measures those runs.
   */
  totalBytes?: number;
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

function git(cwd: string, args: string[], timeoutMs?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      { cwd, maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs, killSignal: "SIGKILL" },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(String(stdout));
      }
    );
  });
}

/**
 * Workspace-relative file list to snapshot. Git knows best what belongs to the
 * project (tracked + untracked, honoring .gitignore); without git fall back to
 * a tree walk minus the ignore list. `deadline` bounds both: a hung git is
 * killed after {@link PI_CHECKPOINT_GIT_TIMEOUT_MS}, a walk that outlives the
 * budget throws so the caller drops the snapshot instead of stalling the turn.
 */
export async function piCheckpointFileList(
  cwd: string,
  options?: { deadline?: number }
): Promise<string[]> {
  const deadline = options?.deadline;
  const remaining =
    deadline === undefined
      ? PI_CHECKPOINT_GIT_TIMEOUT_MS
      : Math.max(1, Math.min(PI_CHECKPOINT_GIT_TIMEOUT_MS, deadline - Date.now()));
  try {
    const out = await git(
      cwd,
      ["ls-files", "-co", "--exclude-standard", "-z"],
      remaining
    );
    return out
      .split("\0")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .filter((entry) => !isIgnoredWorkspacePath(entry));
  } catch {
    return walkFiles(cwd, "", deadline);
  }
}

/** Run `fn(index)` over `count` items, at most `limit` in flight. First error wins. */
async function forEachBounded(
  count: number,
  limit: number,
  fn: (index: number) => Promise<void>
): Promise<void> {
  let next = 0;
  let failure: unknown;
  const worker = async (): Promise<void> => {
    while (failure === undefined) {
      const index = next++;
      if (index >= count) return;
      try {
        await fn(index);
      } catch (error) {
        failure ??= error;
        return;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, count)) }, worker)
  );
  if (failure !== undefined) throw failure;
}

/**
 * Tree walk minus the ignore list — the fallback when git is not available.
 * Directories are read in parallel (the walk is wall-clock bound by `deadline`,
 * so a slow tree must not serialize); the result is sorted to stay deterministic.
 */
async function walkFiles(
  cwd: string,
  prefix = "",
  deadline?: number
): Promise<string[]> {
  const out: string[] = [];
  const queue: string[] = [prefix];
  const worker = async (): Promise<void> => {
    for (;;) {
      if (deadline !== undefined && Date.now() > deadline) {
        throw new PiCheckpointBudgetExceeded();
      }
      const current = queue.shift();
      if (current === undefined) return;
      let entries;
      try {
        entries = await fs.readdir(path.join(cwd, current), {
          withFileTypes: true,
        });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const relative = current ? `${current}/${entry.name}` : entry.name;
        if (isIgnoredWorkspacePath(relative) || entry.name === ".git") continue;
        if (entry.isDirectory()) {
          queue.push(relative);
          } else if (entry.isFile()) {
            out.push(relative);
        }
        if (out.length >= PI_CHECKPOINT_MAX_FILES) return;
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out.sort();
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
 * when there is nothing to snapshot (no workspace / no files) or the snapshot
 * budget ran out.
 *
 * The copy runs in three phases: sizes (bounded pool) → caps in list order →
 * copies (bounded pool). The expensive I/O is parallel, while the captured set
 * is decided in list order exactly like the serial version did — it never
 * depends on which copy finishes first.
 */
export async function savePiCheckpoint(input: {
  cwd: string;
  chatId: string;
  runCount?: number;
  root?: string;
  /** Snapshot budget override — tests pass a tiny one. */
  budgetMs?: number;
}): Promise<PiCheckpointManifest | undefined> {
  const chatId = normalizeChatId(input.chatId);
  const cwd = path.resolve(input.cwd || "");
  if (!chatId || !cwd) return undefined;
  const root = input.root || defaultRoot();
  // One budget for list + copy + manifest: a huge tree or a slow disk must not
  // stall the turn. Exceeded → the half-written snapshot is dropped (a partial
  // one would lie on restore), the turn runs without a checkpoint card.
  const deadline =
    Date.now() + (input.budgetMs ?? PI_CHECKPOINT_SAVE_BUDGET_MS);
  const expired = (): boolean => Date.now() > deadline;

  let files: string[];
  let runCount: number;
  let existingRuns: number[] = [];
  try {
    files = await piCheckpointFileList(cwd, { deadline });
    existingRuns = await listRunCounts(root, cwd, chatId);
    runCount =
      Number(input.runCount) > 0
        ? Number(input.runCount)
        : (existingRuns[existingRuns.length - 1] ?? 0) + 1;
  } catch (error) {
    if (error instanceof PiCheckpointBudgetExceeded) return undefined;
    throw error;
  }

  const dir = runDir(root, cwd, chatId, runCount);
  try {
    // Phase 1 — sizes and mtimes. A file that vanished is dropped silently,
    // exactly like the serial `stat` did.
    const stats = new Array<{ size: number; mtimeMs: number } | undefined>(
      files.length
    );
    await forEachBounded(
      files.length,
      PI_CHECKPOINT_COPY_CONCURRENCY,
      async (index) => {
        if (expired()) throw new PiCheckpointBudgetExceeded();
        try {
          const stat = await fs.stat(path.join(cwd, files[index]));
          stats[index] = { size: stat.size, mtimeMs: Math.round(stat.mtimeMs) };
        } catch {
          /* vanished mid-run */
        }
      }
    );

    // Phase 2 — caps, in list order: the same files are picked as before.
    const picked: number[] = [];
    const skipped: Array<{ path: string; reason: string }> = [];
    let totalBytes = 0;
    for (let index = 0; index < files.length; index += 1) {
      const stat = stats[index];
      if (stat === undefined) continue;
      const relative = files[index];
      if (picked.length >= PI_CHECKPOINT_MAX_FILES) {
        skipped.push({ path: relative, reason: "max-files" });
        continue;
      }
      if (stat.size > PI_CHECKPOINT_MAX_FILE_BYTES) {
        skipped.push({ path: relative, reason: "max-file-bytes" });
        continue;
      }
      if (totalBytes + stat.size > PI_CHECKPOINT_MAX_TOTAL_BYTES) {
        skipped.push({ path: relative, reason: "max-total-bytes" });
        continue;
      }
      picked.push(index);
      totalBytes += stat.size;
    }

    // Phase 3 — copies. An unchanged file big enough to matter on disk is
    // hardlinked to the previous run's snapshot instead of copied: the large
    // files are what fills the store, and there are few enough of them that the
    // lookup costs nothing. Small files are always copied — they dominate the
    // syscall count and almost none of the disk. The link joins two snapshots;
    // the workspace file is never aliased, restore always copies out of the
    // store. "Unchanged" is rsync's quick check (size + mtime) — the copies keep
    // the source mtime so the next run can compare against it.
    const priorRun = existingRuns.filter((count) => count < runCount).pop();
    const priorDir =
      priorRun === undefined ? "" : runDir(root, cwd, chatId, priorRun);
    const priorFiles = new Set(
      priorDir ? ((await readManifest(priorDir))?.files ?? []) : []
    );
    const madeDirs = new Set<string>([dir]);
    await fs.mkdir(dir, { recursive: true });
    const failed = new Set<number>();
    await forEachBounded(
      picked.length,
      PI_CHECKPOINT_COPY_CONCURRENCY,
      async (slot) => {
        if (expired()) throw new PiCheckpointBudgetExceeded();
        const index = picked[slot];
        const relative = files[index];
        const stat = stats[index];
        const source = path.join(cwd, relative);
        const target = path.join(dir, relative);
        try {
          const parent = path.dirname(target);
          if (!madeDirs.has(parent)) {
            await fs.mkdir(parent, { recursive: true });
            madeDirs.add(parent);
          }
          let linked = false;
          if (
            stat &&
            stat.size >= PI_CHECKPOINT_LINK_MIN_BYTES &&
            priorDir &&
            priorFiles.has(relative)
          ) {
            const priorTarget = path.join(priorDir, relative);
            const priorStat = await fs.stat(priorTarget).catch(() => undefined);
            if (
              priorStat &&
              priorStat.size === stat.size &&
              Math.round(priorStat.mtimeMs) === stat.mtimeMs
            ) {
              try {
                await fs.link(priorTarget, target);
                linked = true;
              } catch {
                /* the previous run went away — copy below */
              }
            }
          }
          if (!linked) {
            await fs.copyFile(source, target, fs.constants.COPYFILE_FICLONE);
            if (stat) {
              await fs
                .utimes(target, new Date(), new Date(stat.mtimeMs))
                .catch(() => undefined);
            }
          }
        } catch {
          failed.add(index);
        }
      }
    );

    const manifest: PiCheckpointManifest = {
      chatId,
      runCount,
      cwd,
      createdAt: Date.now(),
      totalBytes,
      files: [],
      skipped,
    };
    for (const index of picked) {
      if (failed.has(index)) {
        manifest.skipped.push({ path: files[index], reason: "copy-failed" });
      } else {
        manifest.files.push(files[index]);
      }
    }

    await fs.writeFile(
      path.join(dir, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      "utf8"
    );
    await pruneOldRuns(root, cwd, chatId);
    scheduleStoreSweep(root);
    return manifest;
  } catch (error) {
    if (error instanceof PiCheckpointBudgetExceeded) {
      // No manifest → the leftover dir would count as a run with no snapshot.
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      return undefined;
    }
    throw error;
  }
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
    // Copies and deletes are independent per file — a serial restore of a big
    // tree keeps the user waiting on a click.
    const restored = manifest.files;
    const madeDirs = new Set<string>();
    await forEachBounded(
      restored.length,
      PI_CHECKPOINT_COPY_CONCURRENCY,
      async (index) => {
        const relative = restored[index];
        const target = path.join(cwd, relative);
        const source = path.join(dir, relative);
        const parent = path.dirname(target);
        if (!madeDirs.has(parent)) {
          await fs.mkdir(parent, { recursive: true });
          madeDirs.add(parent);
        }
        await fs.copyFile(source, target);
      }
    );
    // Files created after the snapshot are part of the state being restored.
    const created = (await piCheckpointFileList(cwd)).filter(
      (relative) => !wanted.has(relative)
    );
    await forEachBounded(
      created.length,
      PI_CHECKPOINT_COPY_CONCURRENCY,
      async (index) => {
        await fs.rm(path.join(cwd, created[index]), { force: true });
      }
    );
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

/** One file's snapshot → worktree diff for {@link diffPiCheckpointFiles}. */
export interface PiCheckpointFileDiff extends PiCheckpointDiff {
  /** False when the file was not captured (new file / dropped by caps). */
  inSnapshot: boolean;
}

/**
 * Diff specific workspace-relative files against one saved run — the
 * `turn_diff` tool's backend. Unlike {@link comparePiChatCheckpoint} (which
 * walks the whole run for the panel) it only reads the requested files, so a
 * turn with three edits costs three reads.
 */
export async function diffPiCheckpointFiles(
  chatId: string,
  options: {
    cwd: string;
    files: string[];
    checkpointRunCount?: number;
    root?: string;
  }
): Promise<PiCheckpointResult & { diffs?: PiCheckpointFileDiff[] }> {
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
  const captured = new Set(manifest.files);
  const skipped = new Set(manifest.skipped.map((entry) => entry.path));
  const diffs: PiCheckpointFileDiff[] = [];
  for (const raw of options.files.slice(0, PI_CHECKPOINT_MAX_DIFFS)) {
    const relative = toWorkspaceRelative(raw, cwd);
    if (!relative) continue;
    const left = captured.has(relative)
      ? await readFileOrEmpty(path.join(dir, relative))
      : undefined;
    const right = await readFileOrEmpty(path.join(cwd, relative));
    if (left !== undefined && left === right) continue;
    diffs.push({
      filePath: relative,
      leftContent: left ?? "",
      rightContent: right,
      inSnapshot: left !== undefined && !skipped.has(relative),
    });
  }
  return { ok: true, diffs };
}

/** Workspace-relative POSIX path ("" when the path escapes the workspace). */
function toWorkspaceRelative(raw: string, cwd: string): string {
  const input = String(raw || "").trim().replace(/\\/g, "/");
  if (!input) return "";
  const absolute = path.isAbsolute(input)
    ? path.resolve(input)
    : path.resolve(cwd, input);
  const relative = path.relative(cwd, absolute).replace(/\\/g, "/");
  if (!relative || relative.startsWith("..")) return "";
  return relative;
}

// --- Store-wide housekeeping --------------------------------------------
// `~/.harbor/checkpoints` is shared by every workspace and chat, so per-chat
// pruning alone leaks: a deleted chat kept its runs forever, and a big repo
// could grow the store without a bound. `sweepPiCheckpoints` is the one place
// that removes runs outside a chat's own rotation — on demand (chat deletion)
// and occasionally after a save.

interface RunEntry {
  wsKey: string;
  chatId: string;
  runCount: number;
  dir: string;
}

/** Every `<root>/<workspace>/<chat>/<run>` directory that looks like a run. */
async function listRunEntries(root: string): Promise<RunEntry[]> {
  const out: RunEntry[] = [];
  const dirs = async (dir: string): Promise<string[]> => {
    try {
      return (await fs.readdir(dir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  };
  for (const wsKey of await dirs(root)) {
    for (const chatId of await dirs(path.join(root, wsKey))) {
      const chatPath = path.join(root, wsKey, chatId);
      for (const name of await dirs(chatPath)) {
        const runCount = Number(name);
        if (!Number.isInteger(runCount) || runCount <= 0) continue;
        out.push({ wsKey, chatId, runCount, dir: path.join(chatPath, name) });
      }
    }
  }
  return out;
}

/** Logical bytes of one run: the manifest total, or a walk for old manifests. */
async function runStorageMeta(
  dir: string
): Promise<{ bytes: number; createdAt: number }> {
  const manifest = await readManifest(dir);
  let createdAt = Number(manifest?.createdAt) || 0;
  if (!createdAt) {
    try {
      createdAt = (await fs.stat(dir)).mtimeMs;
    } catch {
      createdAt = 0;
    }
  }
  const declared = Number(manifest?.totalBytes);
  if (Number.isFinite(declared) && declared >= 0) {
    return { bytes: declared, createdAt };
  }
  return { bytes: await measureDirBytes(dir), createdAt };
}

/** Approximate size of a run directory — bounded, it is only used for pruning. */
async function measureDirBytes(dir: string, budgetMs = 2_000): Promise<number> {
  const deadline = Date.now() + budgetMs;
  let total = 0;
  const queue = [dir];
  while (queue.length) {
    if (Date.now() > deadline) break;
    const current = queue.pop() as string;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(full);
      } else if (entry.isFile()) {
        try {
          total += (await fs.stat(full)).size;
        } catch {
          /* vanished */
        }
      }
    }
  }
  return total;
}

/**
 * Housekeeping of the whole checkpoint store. Three jobs, one pass:
 * - `deleteChatIds` — the chat is gone: its runs go in every workspace;
 * - `cwd` + `liveChatIds` — orphan sweep for one workspace: chat directories
 *   the store no longer knows about (deleted before this cleanup existed);
 * - `budgetBytes` — the oldest runs go until the store fits, the newest run of
 *   every chat always stays (a chat keeps at least one restore point).
 *
 * Returns the number of run directories removed.
 */
export async function sweepPiCheckpoints(input: {
  root?: string;
  deleteChatIds?: Iterable<string>;
  cwd?: string;
  liveChatIds?: Iterable<string>;
  budgetBytes?: number;
  /** A snapshot being written right now — never removed. */
  protectRun?: { chatId: string; runCount: number };
}): Promise<number> {
  const root = input.root || defaultRoot();
  const runs = await listRunEntries(root);
  const gone = new Set(
    [...(input.deleteChatIds ?? [])].map(normalizeChatId).filter(Boolean)
  );
  const live = input.liveChatIds
    ? new Set([...input.liveChatIds].map(normalizeChatId))
    : undefined;
  const wsKey = input.cwd ? workspaceKey(input.cwd) : "";
  const doomed = new Set<string>();
  for (const run of runs) {
    if (gone.has(run.chatId)) {
      doomed.add(run.dir);
    } else if (live && run.wsKey === wsKey && !live.has(run.chatId)) {
      doomed.add(run.dir);
    }
  }

  // Logical bytes of what is still kept, newest run of every chat protected.
  const meta = new Map<string, { bytes: number; createdAt: number }>();
  const newest = new Set<string>();
  const newestOf = new Map<string, RunEntry>();
  let total = 0;
  for (const run of runs) {
    if (doomed.has(run.dir)) continue;
    const info = await runStorageMeta(run.dir);
    meta.set(run.dir, info);
    total += info.bytes;
    const key = `${run.wsKey}/${run.chatId}`;
    const kept = newestOf.get(key);
    if (!kept || run.runCount > kept.runCount) newestOf.set(key, run);
  }
  for (const run of newestOf.values()) newest.add(run.dir);
  if (input.protectRun) {
    for (const run of runs) {
      if (
        run.chatId === input.protectRun.chatId &&
        run.runCount === input.protectRun.runCount
      ) {
        newest.add(run.dir);
      }
    }
  }

  const budget = input.budgetBytes ?? PI_CHECKPOINT_MAX_STORE_BYTES;
  const byAge = runs
    .filter((run) => !doomed.has(run.dir) && !newest.has(run.dir))
    .sort((a, b) => {
      // Runs saved in the same millisecond still need a defined order.
      const age =
        (meta.get(a.dir)?.createdAt ?? 0) - (meta.get(b.dir)?.createdAt ?? 0);
      return age !== 0 ? age : a.runCount - b.runCount;
    });
  for (const run of byAge) {
    if (total <= budget) break;
    doomed.add(run.dir);
    total -= meta.get(run.dir)?.bytes ?? 0;
  }

  for (const dir of doomed) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    // Chat directories with no runs left are noise for the listing above.
    await fs.rmdir(path.dirname(dir)).catch(() => undefined);
  }
  return doomed.size;
}

/** Store sweeps scan every run — at most one per interval after a save. */
let lastStoreSweepAt = 0;

function scheduleStoreSweep(root: string): void {
  const now = Date.now();
  if (now - lastStoreSweepAt < PI_CHECKPOINT_STORE_PRUNE_INTERVAL_MS) return;
  lastStoreSweepAt = now;
  void sweepPiCheckpoints({ root }).catch(() => undefined);
}
