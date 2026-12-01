import { execFile } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import AdmZip from 'adm-zip';
import { m } from './l10n';
import { currentPlatform, PayloadManifest } from './payloadManifest';

export class DeployException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeployException';
  }
}

export interface DeployResult {
  /** Каталог развёртывания: <base>/<version>. */
  installRoot: string;
  version: string;
  alreadyDeployed: boolean;
}

export type ProgressFn = (message: string) => void;

const MARKER = '.deployed';
const RUN_TIMEOUT_MS = 15 * 60_000; // как timeoutMinutes = 15 в Kotlin

/**
 * Фаза 2: развёртывание payload расширения (bundled OpenCode) в локальный
 * каталог — порт OpenCodeDeployService.kt.
 *
 * Каталоги деплоя (не трогают официальный `~/.opencode`):
 * - macOS:   ~/Library/Application Support/OpenCodeDeploy/<ver>/
 * - Linux:   ~/.local/share/opencode-deploy/<ver>/
 * - Windows: %LOCALAPPDATA%\OpenCodeDeploy\<ver>\
 *
 * macOS: dmg → hdiutil attach → копирование .app через ditto → detach →
 *        снятие карантины. Windows: распаковка portable-zip (без запуска
 *        внешних exe — дружит с корп-политиками). Linux: AppImage + chmod,
 *        fallback `--appimage-extract` — фаза 3.
 */
export function defaultBaseDir(): string {
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'OpenCodeDeploy');
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return path.join(localAppData, 'OpenCodeDeploy');
  }
  return path.join(home, '.local', 'share', 'opencode-deploy');
}

export function sha256(file: string): string {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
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
  return hash.digest('hex');
}

export function verifyPayload(payloadRoot: string, manifest: PayloadManifest): void {
  if (manifest.files.length === 0) {
    throw new DeployException(m('deploy.error.noFiles'));
  }
  for (const f of manifest.files) {
    const file = path.join(payloadRoot, f.path);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new DeployException(m('deploy.error.missingFile', f.path));
    }
    if (f.size != null && fs.statSync(file).size !== f.size) {
      throw new DeployException(m('deploy.error.sizeMismatch', f.path));
    }
    const expected = f.sha256;
    if (!expected) continue;
    if (sha256(file).toLowerCase() !== expected.toLowerCase()) {
      throw new DeployException(m('deploy.error.shaMismatch', f.path));
    }
  }
}

export async function deploy(
  payloadRootDir: string,
  manifest: PayloadManifest,
  opts: { baseDir?: string; progress?: ProgressFn } = {},
): Promise<DeployResult> {
  const progress = opts.progress ?? (() => undefined);
  const baseDir = opts.baseDir ?? defaultBaseDir();
  const current = currentPlatform();
  if (manifest.platform !== current) {
    throw new DeployException(m('deploy.error.platform', manifest.platform, current));
  }

  const root = path.join(baseDir, manifest.opencodeVersion);
  const marker = path.join(root, MARKER);
  if (fs.existsSync(marker) && fs.statSync(marker).isFile()) {
    if (isDeployedRootValid(root)) {
      return { installRoot: root, version: manifest.opencodeVersion, alreadyDeployed: true };
    }
    // Битый остаток (нет +x / нет бинаря) — удаляем и переразворачиваем.
    fs.rmSync(marker, { force: true });
    const app = findAppBundle(root);
    if (app) fs.rmSync(app, { recursive: true, force: true });
  }

  progress(m('deploy.progress.checkPayload'));
  verifyPayload(payloadRootDir, manifest);

  fs.mkdirSync(root, { recursive: true });
  if (process.platform === 'darwin') {
    await deployMac(payloadRootDir, manifest, root, progress);
  } else if (process.platform === 'win32') {
    await deployWindows(payloadRootDir, manifest, root, progress);
  } else {
    await deployLinux(payloadRootDir, manifest, root, progress);
  }

  fs.writeFileSync(marker, `${manifest.opencodeVersion}\n${manifest.platform}\n`);
  return { installRoot: root, version: manifest.opencodeVersion, alreadyDeployed: false };
}

/** *.app внутри каталога деплоя (macOS) или null. */
export function findAppBundle(root: string): string | null {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) return null;
  for (const name of fs.readdirSync(root)) {
    if (name.endsWith('.app')) return path.join(root, name);
  }
  return null;
}

/**
 * Валиден ли каталог деплоя: .app с бинарём, у которого есть +x (macOS),
 * либо .exe / AppImage (Windows / Linux).
 * Нужен для маркера .deployed: без проверки битый остаток считался бы
 * «уже развёрнутым» (баг 2026-11-23: copyRecursively терял exec-права).
 */
export function isDeployedRootValid(
  root: string,
  requireAsar = process.platform === 'win32',
): boolean {
  const app = findAppBundle(root);
  if (app) {
    const macosDir = path.join(app, 'Contents', 'MacOS');
    if (!fs.existsSync(macosDir) || !fs.statSync(macosDir).isDirectory()) return false;
    return fs.readdirSync(macosDir).some((name) => {
      const p = path.join(macosDir, name);
      return fs.statSync(p).isFile() && isExecutable(p);
    });
  }
  if (!hasLaunchFile(root, 3)) return false;
  // Windows: одного .exe мало — Electron при старте требует resources/app.asar;
  // без этой проверки каталог без app.asar считался бы «уже развёрнутым»,
  // а запуск падал с «Invalid package …app.asar» (инцидент 2026-11-26).
  if (requireAsar) {
    const asar = findAsar(root);
    if (!asar || !isValidAsar(asar)) return false;
  }
  return true;
}

/** app.asar внутри каталога деплоя (глубина ≤3) или null. */
export function findAsar(root: string): string | null {
  return findNamedFile(root, 'app.asar', 3);
}

/**
 * Валиден ли asar: заголовок — pickle, JSON-структура файла лежит со смещения
 * 16 (u32@12 — длина строки). Битый/обрезанный файл здесь отлавливается
 * до запуска Electron (он кидаёт загадочное «Invalid package»).
 */
export function isValidAsar(file: string): boolean {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size < 20) return false;
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(16);
      fs.readSync(fd, head, 0, 16, 0);
      const jsonLen = head.readUInt32LE(12);
      if (jsonLen <= 0 || jsonLen > 64 * 1024 * 1024 || 16 + jsonLen > stat.size) {
        return false;
      }
      const json = Buffer.alloc(jsonLen);
      fs.readSync(fd, json, 0, jsonLen, 16);
      const header = JSON.parse(json.toString('utf8')) as { files?: unknown };
      return !!header.files;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/** Проверка Windows-ветки после распаковки: app.asar на месте и валиден. */
export function verifyDeployedAsar(root: string): void {
  const asar = findAsar(root);
  if (!asar) throw new DeployException(m('deploy.error.asarMissing'));
  if (!isValidAsar(asar)) throw new DeployException(m('deploy.error.asarInvalid', asar));
}

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function hasLaunchFile(dir: string, depth: number): boolean {
  if (depth < 0 || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false;
  for (const name of fs.readdirSync(dir)) {
    const child = path.join(dir, name);
    const stat = fs.statSync(child);
    if (
      stat.isFile() &&
      (name.toLowerCase().endsWith('.exe') || name.endsWith('.AppImage'))
    ) {
      return true;
    }
    if (stat.isDirectory() && !name.endsWith('.app') && hasLaunchFile(child, depth - 1)) {
      return true;
    }
  }
  return false;
}

function findNamedFile(dir: string, name: string, depth: number): string | null {
  if (depth < 0 || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  for (const entry of fs.readdirSync(dir)) {
    const child = path.join(dir, entry);
    const stat = fs.statSync(child);
    if (stat.isFile() && entry === name) return child;
    if (stat.isDirectory() && !entry.endsWith('.app')) {
      const found = findNamedFile(child, name, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

// --- платформенные ветки -------------------------------------------------

async function deployMac(
  payloadRootDir: string,
  manifest: PayloadManifest,
  root: string,
  progress: ProgressFn,
): Promise<void> {
  const dmg = manifest.files
    .map((f) => path.join(payloadRootDir, f.path))
    .find((p) => p.toLowerCase().endsWith('.dmg'));
  if (!dmg) throw new DeployException(m('deploy.error.noDmg'));

  const mount = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-dmg-'));
  let mounted = false;
  try {
    progress(m('deploy.progress.mountDmg'));
    await run(
      ['hdiutil', 'attach', '-nobrowse', '-readonly', '-mountpoint', mount, dmg],
      'hdiutil attach',
    );
    mounted = true;

    const app = fs
      .readdirSync(mount)
      .map((name) => path.join(mount, name))
      .find((p) => p.endsWith('.app') && fs.statSync(p).isDirectory());
    if (!app) throw new DeployException(m('deploy.error.noApp'));

    progress(m('deploy.progress.copyApp', path.basename(app)));
    const target = path.join(root, path.basename(app));
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    // ditto сохраняет POSIX-права (+x): пофайловый copy их теряет, из-за чего
    // LaunchServices не запускает бинарь (фикс 2026-11-23).
    await run(['ditto', app, target], `ditto ${path.basename(app)}`);

    progress(m('deploy.progress.stripQuarantine'));
    // Страховка: приложение нотаризовано, но CLI-файлы payload — нет.
    await runOrNull(['xattr', '-dr', 'com.apple.quarantine', target]);
    if (!isDeployedRootValid(root)) {
      throw new DeployException(m('deploy.error.appNotExecutable'));
    }
  } finally {
    if (mounted) await runOrNull(['hdiutil', 'detach', mount]);
    fs.rmSync(mount, { recursive: true, force: true });
  }
}

async function deployWindows(
  payloadRootDir: string,
  manifest: PayloadManifest,
  root: string,
  progress: ProgressFn,
): Promise<void> {
  const zip = manifest.files
    .map((f) => path.join(payloadRootDir, f.path))
    .find((p) => p.toLowerCase().endsWith('.zip'));
  if (!zip) throw new DeployException(m('deploy.error.noZip'));

  progress(m('deploy.progress.unzipPortable'));
  // Portable вместо NSIS-инсталлятора: деплой = копирование файлов,
  // без запуска внешних exe (корп-политики AppLocker/WDAC).
  extractZip(zip, root);
  // Сразу после распаковки: без этого битый/удалённый app.asar всплывал бы
  // только при запуске Electron загадочным «Invalid package …app.asar».
  verifyDeployedAsar(root);
}

/**
 * Распаковка zip в каталог назначения (защита от zip-slip) —
 * порт extractZip из OpenCodeDeployService.kt.
 */
export function extractZip(zip: string, targetDir: string): void {
  fs.mkdirSync(targetDir, { recursive: true });
  const normalized = path.resolve(targetDir);
  const archive = new AdmZip(zip);
  for (const entry of archive.getEntries()) {
    const out = path.resolve(targetDir, entry.entryName);
    if (out !== normalized && !out.startsWith(normalized + path.sep)) {
      throw new DeployException(m('deploy.error.zipSlip', entry.entryName));
    }
    if (entry.isDirectory) {
      fs.mkdirSync(out, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, entry.getData());
    }
  }
}

async function deployLinux(
  payloadRootDir: string,
  manifest: PayloadManifest,
  root: string,
  progress: ProgressFn,
): Promise<void> {
  const image = manifest.files
    .map((f) => path.join(payloadRootDir, f.path))
    .find((p) => p.endsWith('.AppImage'));
  if (!image) throw new DeployException(m('deploy.error.noAppImage'));

  progress(m('deploy.progress.copyAppImage'));
  const target = path.join(root, path.basename(image));
  fs.copyFileSync(image, target);
  fs.chmodSync(target, 0o755);
  // FUSE может отсутствовать — запуск с --appimage-extract сделаем в фазе 3.
}

// --- процессы ------------------------------------------------------------

function run(cmd: string[], what: string, timeoutMs = RUN_TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd[0],
      cmd.slice(1),
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, killSignal: 'SIGKILL' },
      (err, stdout, stderr) => {
        const output = `${stdout ?? ''}${stderr ?? ''}`;
        if (!err) {
          resolve(output);
          return;
        }
        if (err.killed || (err as NodeJS.ErrnoException & { code?: unknown }).code === 'ETIMEDOUT') {
          reject(new DeployException(m('deploy.error.timeout', what, Math.round(timeoutMs / 60_000))));
          return;
        }
        const code = typeof err.code === 'number' ? err.code : -1;
        reject(new DeployException(m('deploy.error.processFailed', what, code, output.slice(0, 500))));
      },
    );
  });
}

async function runOrNull(cmd: string[]): Promise<string | null> {
  try {
    return await run(cmd, cmd[0]);
  } catch {
    return null;
  }
}
