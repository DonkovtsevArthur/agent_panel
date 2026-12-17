/**
 * Resilient JSON file writes for the headless hosts (JetBrains / Figma sidecar).
 *
 * Plain `write tmp → rename(tmp, target)` fails on Windows with
 * `EPERM: operation not permitted, rename` when the destination (or the tmp)
 * is briefly held by another process — antivirus / indexer scans, or a second
 * writer fighting over one fixed `<file>.tmp` name. So every write here:
 *   1. uses a unique tmp name per attempt (pid + timestamp + counter),
 *   2. retries the rename with a short pause on transient errno codes,
 *   3. falls back to copy + unlink when rename keeps failing (non-atomic,
 *      but usually allowed where a rename is not),
 *   4. removes the tmp file on failure instead of leaking it.
 *
 * The sync flavor exists because `HeadlessPanelHost.persist()` must stay
 * synchronous — the user bubble is flushed before the first await.
 */
import * as fs from "fs";
import * as path from "path";

/** Errno codes that mean "someone holds the file right now" — worth a retry. */
const RETRYABLE_CODES = new Set([
  "EPERM",
  "EBUSY",
  "EACCES",
  "ENOTEMPTY",
  "EMFILE",
  "ENFILE",
]);

const RENAME_ATTEMPTS = 3;
const RENAME_PAUSE_MS = 40;

let tmpSequence = 0;

function isRetryable(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" && RETRYABLE_CODES.has(code);
}

/** Unique tmp path so two writers never collide on the same `<file>.tmp`. */
function nextTmpPath(filePath: string): string {
  tmpSequence = (tmpSequence + 1) % 1_000_000;
  return `${filePath}.${process.pid}.${Date.now()}.${tmpSequence}.tmp`;
}

function cleanupTmp(tmp: string): void {
  try {
    fs.unlinkSync(tmp);
  } catch {
    /* already gone */
  }
}

/**
 * Block the current thread for `ms` without going async — `persist()` cannot
 * await. `Atomics.wait` is legal on the Node main thread; when unavailable we
 * skip the pause (the attempts still run, just back to back).
 */
function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* no-op */
  }
}

function renameWithRetrySync(tmp: string, target: string): void {
  let lastErr: unknown;
  for (let attempt = 0; attempt < RENAME_ATTEMPTS; attempt++) {
    try {
      fs.renameSync(tmp, target);
      return;
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || attempt === RENAME_ATTEMPTS - 1) {
        throw err;
      }
      sleepSync(RENAME_PAUSE_MS);
    }
  }
  throw lastErr;
}

export interface AtomicJsonWriteOptions {
  /** File mode for the written file (e.g. 0o600 for secrets). */
  mode?: number;
}

/**
 * Write `value` as pretty-printed JSON to `filePath` as atomically as the OS
 * allows, with Windows lock retries. Throws only when every strategy failed —
 * callers that must not break the UI catch and log (the next write retries
 * with the latest state).
 */
export function writeJsonFileSync(
  filePath: string,
  value: unknown,
  options?: AtomicJsonWriteOptions
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = nextTmpPath(filePath);
  const payload = JSON.stringify(value, null, 2);
  try {
    fs.writeFileSync(tmp, payload, {
      encoding: "utf8",
      ...(options?.mode !== undefined ? { mode: options.mode } : {}),
    });
  } catch (err) {
    cleanupTmp(tmp);
    throw err;
  }

  try {
    renameWithRetrySync(tmp, filePath);
  } catch (renameErr) {
    // Destination still locked for a rename — try a copy over it instead.
    try {
      fs.copyFileSync(tmp, filePath);
      cleanupTmp(tmp);
    } catch {
      cleanupTmp(tmp);
      throw renameErr;
    }
  }

  if (options?.mode !== undefined) {
    try {
      fs.chmodSync(filePath, options.mode);
    } catch {
      /* best effort — rename already carried the mode on POSIX */
    }
  }
}

/** Consistent, non-fatal log line for a failed persist. */
export function logJsonWriteFailure(filePath: string, err: unknown): void {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  const text = err instanceof Error ? err.message : String(err);
  console.error(
    `[harbor] failed to write ${filePath}${code ? ` (${code})` : ""}: ${text} — will retry on the next change`
  );
}
