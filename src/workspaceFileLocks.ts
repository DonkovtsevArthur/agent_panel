/**
 * In-process workspace file locks for parallel agents (parent + spawned
 * children). Pure module (no `vscode` / Pi imports): unit-tested in
 * tests/workspaceFileLocks.test.js.
 *
 * Write-tool paths are acquired atomically (all requested paths at once, in
 * sorted order) per workspace, so two writers of the same file serialize while
 * different files proceed in parallel and no partial-hold deadlock is possible.
 * `bash`/shell writes are not tracked — documented limitation.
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

interface LockWaiter {
  paths: string[];
  signal?: AbortSignal;
  onAbort?: () => void;
  settled: boolean;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
}

interface WorkspaceState {
  held: Map<string, number>;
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
   * AbortError and leave no locks held.
   */
  acquire(input: {
    workspaceRoot: string;
    paths: string[];
    owner?: string;
    signal?: AbortSignal;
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
    return new Promise<() => void>((resolve, reject) => {
      const waiter: LockWaiter = {
        paths,
        signal: input.signal,
        settled: false,
        resolve,
        reject,
      };
      if (input.signal) {
        const onAbort = () => {
          if (waiter.settled) return;
          waiter.settled = true;
          const ix = state!.queue.indexOf(waiter);
          if (ix >= 0) state!.queue.splice(ix, 1);
          this.cleanup(root, state!);
          reject(abortError());
          this.grantNext(root, state!);
        };
        waiter.onAbort = onAbort;
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
      state!.queue.push(waiter);
      this.grantNext(root, state!);
    });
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
      const token = ++state.tokenSeq;
      for (const p of waiter.paths) {
        state.held.set(p, token);
      }
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        for (const p of waiter.paths) {
          if (state.held.get(p) === token) {
            state.held.delete(p);
          }
        }
        this.cleanup(root, state);
        this.grantNext(root, state);
      };
      waiter.resolve(release);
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
  signal?: AbortSignal;
}): Promise<() => void> {
  return sharedLocks.acquire(input);
}
