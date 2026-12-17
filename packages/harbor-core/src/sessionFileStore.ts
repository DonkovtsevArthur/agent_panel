import * as fs from "fs";
import * as path from "path";
import type { SessionPersistencePort } from "./ports";

/**
 * Errno codes that mean "someone holds the file right now" — worth a retry.
 * On Windows a `rename` over a destination held by an antivirus / indexer
 * fails with EPERM instead of succeeding a few milliseconds later.
 */
const RETRYABLE_CODES = new Set([
  "EPERM",
  "EBUSY",
  "EACCES",
  "ENOTEMPTY",
  "EMFILE",
  "ENFILE",
]);

const RENAME_ATTEMPTS = 4;
const RENAME_BASE_DELAY_MS = 30;

let tmpSequence = 0;

function isRetryable(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" && RETRYABLE_CODES.has(code);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Unique tmp path so two writers never collide on the same `<file>.tmp`. */
function nextTmpPath(filePath: string): string {
  tmpSequence = (tmpSequence + 1) % 1_000_000;
  return `${filePath}.${process.pid}.${Date.now()}.${tmpSequence}.tmp`;
}

async function renameWithRetry(tmp: string, target: string): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < RENAME_ATTEMPTS; attempt++) {
    try {
      await fs.promises.rename(tmp, target);
      return;
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || attempt === RENAME_ATTEMPTS - 1) {
        throw err;
      }
      await delay(RENAME_BASE_DELAY_MS * 2 ** attempt);
    }
  }
  throw lastErr;
}

/**
 * File-backed session store for JetBrains (analogue of VS Code workspaceState).
 * Default path: `<workspace>/.idea/harbor/session.v2.json`
 */
export function createFileSessionStore(
  filePath: string
): SessionPersistencePort {
  return {
    async load() {
      try {
        const raw = await fs.promises.readFile(filePath, "utf8");
        return JSON.parse(raw) as unknown;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === "ENOENT") {
          return undefined;
        }
        throw err;
      }
    },
    async save(store: unknown) {
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      // Unique tmp + rename retries + copy fallback: a locked destination on
      // Windows (AV/indexer, second writer) must not lose the session save.
      const tmp = nextTmpPath(filePath);
      await fs.promises.writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
      try {
        await renameWithRetry(tmp, filePath);
      } catch (renameErr) {
        try {
          await fs.promises.copyFile(tmp, filePath);
        } catch {
          await fs.promises.unlink(tmp).catch(() => undefined);
          throw renameErr;
        }
        // FR-AUT-10: the copy already saved the session — a failing tmp
        // unlink is cleanup noise, not an error (same as atomicJsonFile.ts).
        await fs.promises.unlink(tmp).catch(() => undefined);
        return;
      }
    },
  };
}

export function defaultIdeaHarborSessionPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, ".idea", "harbor", "session.v2.json");
}
