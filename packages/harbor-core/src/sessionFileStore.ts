import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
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
      // Machine file: compact JSON (no indent) — up to 2x smaller and cheaper
      // to write; it is read back with JSON.parse either way.
      await fs.promises.writeFile(tmp, JSON.stringify(store), "utf8");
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

/**
 * Каталог данных Harbor, общий для Desktop (Tauri), веб-версии, CLI, JetBrains
 * и VS Code. Совпадает с `defaultDesktopDataDir()` в src/desktopHost/server.ts.
 */
export function defaultHarborDataDir(): string {
  const home = os.homedir();
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "com.harbor.agents.desktop");
  }
  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
    return path.join(appData, "com.harbor.agents.desktop");
  }
  const configHome = process.env.XDG_CONFIG_HOME ?? path.join(home, ".config");
  return path.join(configHome, "com.harbor.agents.desktop");
}

/** Канонический путь папки проекта (по нему считается ключ файла сессии). */
export function canonicalProjectFolder(folder: string): string {
  try {
    return fs.realpathSync(folder);
  } catch {
    return path.resolve(folder);
  }
}

/** sha256 канонического пути — ключ файла сессии проекта. */
export function sessionFileKey(folder: string): string {
  return crypto
    .createHash("sha256")
    .update(canonicalProjectFolder(folder), "utf8")
    .digest("hex");
}

/**
 * Единый файл сессии проекта для всех версий Harbor:
 * `<dataDir>/sessions/<sha256(канонический путь)>.json`.
 */
export function sharedSessionPath(folder: string, dataDir?: string): string {
  const base = dataDir ?? defaultHarborDataDir();
  return path.join(base, "sessions", `${sessionFileKey(folder)}.json`);
}

/**
 * Переносит старый проектный файл сессии (например `.idea/harbor/session.v2.json`)
 * в общий файл, если общего ещё нет. Возвращает true, если перенос выполнен.
 */
export function migrateLegacySessionFile(legacyPath: string, sharedPath: string): boolean {
  if (fs.existsSync(sharedPath) || !fs.existsSync(legacyPath)) {
    return false;
  }
  try {
    fs.mkdirSync(path.dirname(sharedPath), { recursive: true });
    fs.copyFileSync(legacyPath, sharedPath);
    return true;
  } catch {
    return false;
  }
}
