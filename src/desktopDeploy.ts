import { execFile } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * Развёртывание Harbor Desktop из payload расширения (аналог
 * vscode-opencode-deploy). Payload лежит в `payload/manifest.json` внутри
 * VSIX/JetBrains-плагина: портативный архив приложения (без exe-установщика).
 * Каталоги деплоя (не трогают данные приложения в app_data_dir):
 *   macOS:   ~/Library/Application Support/HarborDesktop/<ver>/
 *   Linux:   ~/.local/share/harbor-desktop/<ver>/
 *   Windows: %LOCALAPPDATA%\HarborDesktop\<ver>\
 *
 * Модуль не зависит от `vscode` — работает и в node:test.
 */

export interface DesktopPayloadFile {
  path: string;
  sha256?: string | null;
  size?: number | null;
}

export interface DesktopPayloadManifest {
  desktopVersion: string;
  platform: string;
  files: DesktopPayloadFile[];
}

export interface DesktopDeployResult {
  installRoot: string;
  version: string;
  alreadyDeployed: boolean;
}

export class DesktopDeployError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DesktopDeployError";
  }
}

const MARKER = ".deployed";
const MANIFEST_RELATIVE = path.join("payload", "manifest.json");
const EXTRACT_TIMEOUT_MS = 15 * 60_000;

/** mac-arm64 / mac-x64 / win-x64 / win-arm64 / linux-x64 / linux-arm64. */
export function currentDesktopPlatform(): string {
  const osPart =
    process.platform === "darwin" ? "mac" : process.platform === "win32" ? "win" : "linux";
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return `${osPart}-${arch}`;
}

export function desktopPayloadRoot(extensionPath: string): string {
  return path.join(extensionPath, "payload");
}

/** Чтение manifest.json из каталога расширения. null — payload не приложен. */
export function loadDesktopManifest(extensionPath: string): DesktopPayloadManifest | null {
  const file = path.join(extensionPath, MANIFEST_RELATIVE);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<DesktopPayloadManifest>;
    if (
      typeof parsed.desktopVersion === "string" &&
      typeof parsed.platform === "string" &&
      Array.isArray(parsed.files)
    ) {
      return {
        desktopVersion: parsed.desktopVersion,
        platform: parsed.platform,
        files: parsed.files,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function defaultDesktopBaseDir(): string {
  const home = os.homedir();
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "HarborDesktop");
  }
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    return path.join(localAppData, "HarborDesktop");
  }
  return path.join(home, ".local", "share", "harbor-desktop");
}

export function sha256File(file: string): string {
  const hash = createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 16);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

export function verifyDesktopPayload(root: string, manifest: DesktopPayloadManifest): void {
  if (manifest.files.length === 0) {
    throw new DesktopDeployError("В payload Harbor Desktop нет файлов.");
  }
  for (const entry of manifest.files) {
    if (entry.path.includes("..") || path.isAbsolute(entry.path)) {
      throw new DesktopDeployError(`Некорректный путь в payload: ${entry.path}`);
    }
    const file = path.join(root, entry.path);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new DesktopDeployError(`В payload нет файла: ${entry.path}`);
    }
    if (entry.size != null && fs.statSync(file).size !== entry.size) {
      throw new DesktopDeployError(`Размер файла payload не совпадает: ${entry.path}`);
    }
    const expected = entry.sha256;
    if (expected && sha256File(file).toLowerCase() !== expected.toLowerCase()) {
      throw new DesktopDeployError(`sha256 файла payload не совпадает: ${entry.path}`);
    }
  }
}

/** Извлекает zip во временный каталог: tar (macOS/Windows bsdtar) или unzip (Linux). */
export function extractDesktopArchive(archive: string, dest: string): Promise<void> {
  const [command, args] =
    process.platform === "linux"
      ? ["unzip", ["-q", archive, "-d", dest]]
      : ["tar", ["-xf", archive, "-C", dest]];
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: EXTRACT_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (!error) {
          resolve();
          return;
        }
        reject(
          new DesktopDeployError(
            `Не удалось распаковать архив Harbor Desktop: ${String(stderr || error.message).trim().slice(0, 300)}`,
          ),
        );
      },
    );
  });
}

export async function deployDesktop(
  payloadRootDir: string,
  manifest: DesktopPayloadManifest,
  opts: { baseDir?: string; progress?: (message: string) => void } = {},
): Promise<DesktopDeployResult> {
  const progress = opts.progress ?? (() => undefined);
  const current = currentDesktopPlatform();
  if (manifest.platform !== current) {
    throw new DesktopDeployError(
      `Payload собран для ${manifest.platform}, а эта платформа — ${current}. Установите VSIX/плагин своей платформы.`,
    );
  }

  const baseDir = opts.baseDir ?? defaultDesktopBaseDir();
  const root = path.join(baseDir, manifest.desktopVersion);
  const marker = path.join(root, MARKER);
  if (
    fs.existsSync(marker) &&
    fs.statSync(marker).isFile() &&
    findDesktopLaunchTarget(root) != null
  ) {
    return { installRoot: root, version: manifest.desktopVersion, alreadyDeployed: true };
  }

  progress("Проверка payload Harbor Desktop…");
  verifyDesktopPayload(payloadRootDir, manifest);
  const archiveEntry = manifest.files[0];
  const archive = path.join(payloadRootDir, archiveEntry.path);

  progress("Распаковка Harbor Desktop…");
  fs.mkdirSync(baseDir, { recursive: true });
  const temp = path.join(baseDir, `.${manifest.desktopVersion}.tmp-${process.pid}`);
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(temp, { recursive: true });
  try {
    await extractDesktopArchive(archive, temp);
    const target = findDesktopLaunchTarget(temp);
    if (target == null) {
      throw new DesktopDeployError("В архиве Harbor Desktop нет запускаемого приложения.");
    }
    if (process.platform !== "win32" && !target.endsWith(".app")) {
      // zip на Linux может потерять +x — возвращаем бинарю право на запуск.
      fs.chmodSync(target, 0o755);
    }
    fs.rmSync(root, { recursive: true, force: true });
    fs.renameSync(temp, root);
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    throw error;
  }

  fs.writeFileSync(marker, `${manifest.desktopVersion}\n${manifest.platform}\n`);
  return { installRoot: root, version: manifest.desktopVersion, alreadyDeployed: false };
}

/** Запускаемый файл в развёрнутом каталоге: .exe (Windows), .app (macOS), бинарь (Linux). */
export function findDesktopLaunchTarget(
  root: string,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) return null;
  if (platform === "darwin") {
    const app = findEntry(root, 2, (name, full) => name.endsWith(".app") && fs.statSync(full).isDirectory());
    if (app) return app;
  }
  if (platform === "win32") {
    return (
      findEntry(root, 2, (name) => name.toLowerCase() === "harbor-desktop.exe") ??
      findEntry(root, 2, (name) => name.toLowerCase().endsWith(".exe"))
    );
  }
  return (
    findEntry(root, 2, (name, full) => name === "harbor-desktop" && isExecutable(full)) ??
    findEntry(root, 2, (name, full) => name === "harbor-desktop" && fs.statSync(full).isFile())
  );
}

function findEntry(
  dir: string,
  depth: number,
  match: (name: string, full: string) => boolean,
): string | null {
  if (depth < 0 || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (match(name, full)) return full;
    if (name.endsWith(".app")) continue;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      const found = findEntry(full, depth - 1, match);
      if (found) return found;
    }
  }
  return null;
}

function isExecutable(file: string): boolean {
  try {
    return fs.statSync(file).isFile() && (fs.statSync(file).mode & 0o111) !== 0;
  } catch {
    return false;
  }
}
