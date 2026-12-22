/**
 * In-process workspace file locks for parallel agents (parent + spawned
 * children). Pure module (no `vscode` / Pi imports): unit-tested in
 * tests/workspaceFileLocks.test.js.
 *
 * Write-tool paths are acquired atomically (all requested paths at once, in
 * sorted order) per workspace, so two writers of the same file serialize while
 * different files proceed in parallel and no partial-hold deadlock is possible.
 * `bash`/shell writes are not tracked — documented limitation.
 *
 * Bounded by design (bug 2026-12-22: an `edit` whose execution never finished
 * kept its lock forever, and every later write on those paths spun without a
 * limit — the whole chat hung for an hour):
 * - waiting for a busy path has a timeout (DEFAULT_LOCK_WAIT_TIMEOUT_MS); the
 *   waiter gets a FileLockTimeoutError that names the current holder;
 * - a granted lock older than DEFAULT_LOCK_STALE_MS is presumed leaked (its
 *   `tool_execution_end` never came) and force-released, with a `forced`
 *   released event so the host can log who was cut loose.
 */
import * as path from "path";

const WRITE_FILE_TOOLS = new Set([
  "edit",
  "write",
  "editor",
  "apply_patch",
  "rename_symbol",
]);

const PATH_KEYS = [
  "path",
  "file_path",
  "filePath",
  "relativePath",
  "old_path",
  "oldPath",
  "new_path",
  "newPath",
  "target_file",
] as const;

const PATH_ARRAY_KEYS = ["paths", "files"] as const;

function normalizePath(raw: unknown, root: string): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  let resolved = path.resolve(root, value);
  resolved = path.normalize(resolved);
  if (process.platform === "win32") {
    resolved = resolved.toLowerCase();
  }
  return resolved;
}

/** Extract normalized, sorted, de-duplicated write paths for a tool call. */
export function extractWritePaths(
  toolName: string,
  input: unknown,
  cwd: string
): string[] {
  const name = String(toolName || "").trim();
  if (!WRITE_FILE_TOOLS.has(name)) return [];
  if (!input || typeof input !== "object") return [];
  const root = path.resolve(String(cwd || process.cwd()));
  const raw: string[] = [];
  const bag = input as Record<string, unknown>;
  for (const key of PATH_KEYS) {
    const value = bag[key];
    if (typeof value === "string" && value.trim()) {
      raw.push(value);
    }
  }
  for (const key of PATH_ARRAY_KEYS) {
    const value = bag[key];
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      if (typeof item === "string" && item.trim()) {
        raw.push(item);
      } else if (item && typeof item === "object") {
        const nested = item as Record<string, unknown>;
        for (const nestedKey of PATH_KEYS) {
          const candidate = nested[nestedKey];
          if (typeof candidate === "string" && candidate.trim()) {
            raw.push(candidate);
            break;
          }
        }
      }
    }
  }
  const unique = new Set<string>();
  for (const value of raw) {
    const normalized = normalizePath(value, root);
    if (normalized) unique.add(normalized);
  }
  return [...unique].sort();
}

/** Default cap on how long a write tool waits for a busy path. */
export const DEFAULT_LOCK_WAIT_TIMEOUT_MS = 30_000;
/** A held lock older than this is presumed leaked and force-released. */
export const DEFAULT_LOCK_STALE_MS = 10 * 60_000;

/** Who holds a lock, since when — surfaced in errors and the timing log. */
export interface FileLockHolder {
  owner: string;
  toolName: string;
  callId: string;
  acquiredAt: number;
}

/** One busy path and its holder (what a timed-out waiter was stuck on). */
export interface FileLockWait {
  path: string;
  holder: FileLockHolder;
}

/** Lock lifecycle events — the host forwards them to the timing log. */
export type FileLockEvent =
  | {
      type: "acquired";
      owner: string;
      toolName: string;
      callId: string;
      paths: string[];
      waitMs: number;
    }
  | {
      type: "released";
      owner: string;
      toolName: string;
      callId: string;
      paths: string[];
      heldMs: number;
      /** `tool_execution_end` never came — the stale watchdog cut it loose. */
      forced: boolean;
    }
  | {
      type: "timeout";
      owner: string;
      toolName: string;
      callId: string;
      paths: string[];
      waitMs: number;
      waits: FileLockWait[];
    };

/** The lock wait ran out: `waits` names who held the busy paths. */
export class FileLockTimeoutError extends Error {
  readonly waitMs: number;
  readonly waits: FileLockWait[];

  constructor(waitMs: number, waits: FileLockWait[]) {
    super(
      `file lock wait timed out after ${waitMs} ms (${describeLockWaits(waits)})`
    );
    this.name = "FileLockTimeoutError";
    this.waitMs = waitMs;
    this.waits = waits;
  }
}

/** Compact «who holds what» line for error messages and logs. */
export function describeLockWaits(waits: FileLockWait[]): string {
  return waits
    .map(({ path: p, holder }) => {
      const ageS = Math.max(0, Math.round((Date.now() - holder.acquiredAt) / 1000));
      const tool = holder.toolName ? `/${holder.toolName}` : "";
      return `${p} <= ${holder.owner}${tool} (${ageS}s)`;
    })
    .join("; ");
}

/** One log line per lock event (the host appends it to the timing channel). */
export function formatFileLockEvent(event: FileLockEvent): string {
  const who = `${event.owner}${event.toolName ? `/${event.toolName}` : ""}${event.callId ? ` call=${event.callId.slice(0, 12)}` : ""}`;
  const files = event.paths.map((p) => path.basename(p)).join(", ");
  switch (event.type) {
    case "acquired":
      return `acquired ${who} [${files}] wait=${event.waitMs}ms`;
    case "released":
      return `${event.forced ? "force-released (stale)" : "released"} ${who} [${files}] held=${event.heldMs}ms`;
    case "timeout":
      return `wait timeout ${who} [${files}] wait=${event.waitMs}ms holders: ${describeLockWaits(event.waits)}`;
  }
}

interface LockWaiter {
  paths: string[];
  owner: string;
  toolName: string;
  callId: string;
  staleMs: number;
  onEvent?: (event: FileLockEvent) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
  startedAt: number;
  timeoutTimer?: ReturnType<typeof setTimeout>;
  settled: boolean;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
}

interface HeldEntry {
  token: number;
  info: FileLockHolder;
  paths: string[];
  onEvent?: (event: FileLockEvent) => void;
  staleTimer?: ReturnType<typeof setTimeout>;
  release: () => void;
}

interface WorkspaceState {
  held: Map<string, HeldEntry>;
  queue: LockWaiter[];
  tokenSeq: number;
}

function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

export class WorkspaceFileLockManager {
  private readonly workspaces = new Map<string, WorkspaceState>();

  /**
   * Acquire locks for all `paths` in `workspaceRoot` (atomically). Resolves
   * with an idempotent release callback; aborts while waiting reject with an
   * AbortError and leave no locks held. A wait longer than `timeoutMs`
   * (default DEFAULT_LOCK_WAIT_TIMEOUT_MS; 0 waits forever) rejects with a
   * FileLockTimeoutError naming the holders. A granted lock older than
   * `staleMs` (default DEFAULT_LOCK_STALE_MS; 0 disables) is force-released.
   */
  acquire(input: {
    workspaceRoot: string;
    paths: string[];
    owner?: string;
    toolName?: string;
    callId?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    staleMs?: number;
    onEvent?: (event: FileLockEvent) => void;
  }): Promise<() => void> {
    const root = path.resolve(String(input.workspaceRoot || process.cwd()));
    const paths = [...new Set((input.paths || []).map((p) => path.normalize(String(p))))]
      .filter(Boolean)
      .sort();
    if (!paths.length) {
      return Promise.resolve(() => {});
    }
    if (input.signal?.aborted) {
      return Promise.reject(abortError());
    }
    let state = this.workspaces.get(root);
    if (!state) {
      state = { held: new Map(), queue: [], tokenSeq: 0 };
      this.workspaces.set(root, state);
    }
    const waitTimeoutMs =
      input.timeoutMs === undefined
        ? DEFAULT_LOCK_WAIT_TIMEOUT_MS
        : Math.max(0, Math.floor(input.timeoutMs));
    const staleMs =
      input.staleMs === undefined
        ? DEFAULT_LOCK_STALE_MS
        : Math.max(0, Math.floor(input.staleMs));
    return new Promise<() => void>((resolve, reject) => {
      const waiter: LockWaiter = {
        paths,
        owner: String(input.owner || "main"),
        toolName: String(input.toolName || ""),
        callId: String(input.callId || ""),
        staleMs,
        onEvent: input.onEvent,
        signal: input.signal,
        startedAt: Date.now(),
        settled: false,
        resolve,
        reject,
      };
      const clearWait = (): void => {
        if (waiter.timeoutTimer) {
          clearTimeout(waiter.timeoutTimer);
          waiter.timeoutTimer = undefined;
        }
        if (waiter.signal && waiter.onAbort) {
          waiter.signal.removeEventListener("abort", waiter.onAbort);
        }
      };
      if (input.signal) {
        const onAbort = () => {
          if (waiter.settled) return;
          waiter.settled = true;
          const ix = state!.queue.indexOf(waiter);
          if (ix >= 0) state!.queue.splice(ix, 1);
          clearWait();
          reject(abortError());
          this.grantNext(root, state!);
        };
        waiter.onAbort = onAbort;
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
      if (waitTimeoutMs > 0) {
        waiter.timeoutTimer = setTimeout(() => {
          if (waiter.settled) return;
          waiter.settled = true;
          const ix = state!.queue.indexOf(waiter);
          if (ix >= 0) state!.queue.splice(ix, 1);
          clearWait();
          const waits = this.waitsFor(state!, paths);
          waiter.onEvent?.({
            type: "timeout",
            owner: waiter.owner,
            toolName: waiter.toolName,
            callId: waiter.callId,
            paths,
            waitMs: Date.now() - waiter.startedAt,
            waits,
          });
          reject(new FileLockTimeoutError(Date.now() - waiter.startedAt, waits));
          this.grantNext(root, state!);
        }, waitTimeoutMs);
        waiter.timeoutTimer.unref?.();
      }
      state!.queue.push(waiter);
      this.grantNext(root, state!);
    });
  }

  /** Current holders of the given paths (for timeout errors / diagnostics). */
  private waitsFor(state: WorkspaceState, paths: string[]): FileLockWait[] {
    const waits: FileLockWait[] = [];
    for (const p of paths) {
      const entry = state.held.get(p);
      if (entry) {
        waits.push({ path: p, holder: entry.info });
      }
    }
    return waits;
  }

  private grantNext(root: string, state: WorkspaceState): void {
    while (state.queue.length) {
      const waiter = state.queue[0];
      if (waiter.settled) {
        state.queue.shift();
        continue;
      }
      if (waiter.signal?.aborted) {
        state.queue.shift();
        waiter.settled = true;
        if (waiter.signal && waiter.onAbort) {
          waiter.signal.removeEventListener("abort", waiter.onAbort);
        }
        if (waiter.timeoutTimer) {
          clearTimeout(waiter.timeoutTimer);
          waiter.timeoutTimer = undefined;
        }
        waiter.reject(abortError());
        continue;
      }
      const busy = waiter.paths.some((p) => state.held.has(p));
      if (busy) {
        return;
      }
      state.queue.shift();
      waiter.settled = true;
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener("abort", waiter.onAbort);
      }
      if (waiter.timeoutTimer) {
        clearTimeout(waiter.timeoutTimer);
        waiter.timeoutTimer = undefined;
      }
      const token = ++state.tokenSeq;
      const info: FileLockHolder = {
        owner: waiter.owner,
        toolName: waiter.toolName,
        callId: waiter.callId,
        acquiredAt: Date.now(),
      };
      const entry: HeldEntry = {
        token,
        info,
        paths: waiter.paths,
        onEvent: waiter.onEvent,
        release: () => undefined,
      };
      let released = false;
      const release = (forced: boolean): void => {
        if (released) return;
        released = true;
        if (entry.staleTimer) {
          clearTimeout(entry.staleTimer);
          entry.staleTimer = undefined;
        }
        for (const p of waiter.paths) {
          if (state.held.get(p)?.token === token) {
            state.held.delete(p);
          }
        }
        waiter.onEvent?.({
          type: "released",
          owner: info.owner,
          toolName: info.toolName,
          callId: info.callId,
          paths: waiter.paths,
          heldMs: Date.now() - info.acquiredAt,
          forced,
        });
        this.cleanup(root, state);
        this.grantNext(root, state);
      };
      entry.release = () => release(false);
      if (waiter.staleMs > 0) {
        // `tool_execution_end` never came (hang / crash / abort mid-run):
        // free the paths instead of blocking every later write forever.
        entry.staleTimer = setTimeout(() => release(true), waiter.staleMs);
        entry.staleTimer.unref?.();
      }
      for (const p of waiter.paths) {
        state.held.set(p, entry);
      }
      waiter.onEvent?.({
        type: "acquired",
        owner: info.owner,
        toolName: info.toolName,
        callId: info.callId,
        paths: waiter.paths,
        waitMs: Date.now() - waiter.startedAt,
      });
      waiter.resolve(entry.release);
    }
    this.cleanup(root, state);
  }

  private cleanup(root: string, state: WorkspaceState): void {
    if (state.held.size === 0 && state.queue.length === 0) {
      this.workspaces.delete(root);
    }
  }
}

const sharedLocks = new WorkspaceFileLockManager();

export function acquireWorkspaceLocks(input: {
  workspaceRoot: string;
  paths: string[];
  owner?: string;
  toolName?: string;
  callId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  staleMs?: number;
  onEvent?: (event: FileLockEvent) => void;
}): Promise<() => void> {
  return sharedLocks.acquire(input);
}
