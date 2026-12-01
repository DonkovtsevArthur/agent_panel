import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DeployException, findAppBundle } from './deployService';
import { m } from './l10n';
export interface LaunchOutcome {
  /** Что запускали: .app / .exe / AppImage. */
  target: string;
  /** URL локального shared-сервера или null, если не отвечал/нет CLI. */
  serverUrl: string | null;
  /** Удалось ли зарегистрировать каталог проекта через API (спайк §5, фаза 3). */
  locationRegistered: boolean;
  /** Открыли Web UI в браузере вместо desktop (фолбэк). */
  usedBrowserFallback: boolean;
  /** Нет учётных данных моделей — подсказка `opencode auth login`. */
  authMissing: boolean;
  notes: string[];
}

/**
 * Фаза 3: запуск развёрнутого OpenCode Desktop и статус —
 * порт OpenCodeLauncher.kt.
 *
 * Схема (проверена спайком §5):
 * 1. Если сервер ещё не поднят — открываем desktop, он сам запускает
 *    `opencode-cli serve --service` (общий на пользователя, порт 49374/28894).
 * 2. Сервер отвечает → `pair` → redeem (JSON) → HTTP Basic `opencode:<token>`
 *    → `GET /api/location?location[directory]=…` привязывает каталог проекта,
 *    после чего desktop показывает проект (locations общие для сервера).
 * 3. Desktop не открылся → фолбэк: открываем Web UI в системном браузере.
 */
export async function launch(
  installRoot: string,
  projectDir: string | null,
  progress: (message: string) => void = () => undefined,
): Promise<LaunchOutcome> {
  const target = findLaunchTarget(installRoot);
  if (!target) throw new DeployException(m('launch.error.noLaunchFile', installRoot));
  const cli = cliBinary(installRoot);
  const notes: string[] = [];
  if (cli == null) notes.push(m('launch.note.noCli'));

  let serverUrl = cli ? await serviceStatus(cli) : null;
  let launched = false;

  if (serverUrl == null && cli != null) {
    progress(m('launch.progress.launchAndWait'));
    await openTarget(target);
    launched = true;
    serverUrl = await pollServiceStatus(cli, 15, 1000);
    if (serverUrl == null) notes.push(m('launch.note.serverNoResponse'));
  }

  let registered = false;
  if (serverUrl != null && projectDir != null && cli != null) {
    progress(m('launch.progress.bindProject'));
    const pair = await pairLink(cli);
    const token = pair ? await redeem(pair) : null;
    if (token == null) {
      notes.push(m('launch.note.pairFailed'));
    } else {
      registered = await registerLocation(serverUrl, token, projectDir);
      if (!registered) notes.push(m('launch.note.apiRejected', projectDir));
    }
  }

  let usedFallback = false;
  if (!launched) {
    progress(m('launch.progress.openDesktop'));
    try {
      await openTarget(target);
    } catch (err) {
      if (serverUrl != null) {
        openInBrowser(serverUrl);
        usedFallback = true;
        notes.push(m('launch.note.browserFallback'));
      } else {
        throw err;
      }
    }
  }

  return {
    target,
    serverUrl,
    locationRegistered: registered,
    usedBrowserFallback: usedFallback,
    authMissing: authMissing(),
    notes,
  };
}

// --- поиск запускаемого файла и CLI --------------------------------------

/** .app (macOS) → .exe (Windows, глубина ≤3) → AppImage (Linux, глубина ≤3). */
export function findLaunchTarget(root: string): string | null {
  const app = findAppBundle(root);
  if (app) return app;
  return findFirst(root, 3, (p) => {
    const n = path.basename(p);
    return n.toLowerCase().endsWith('.exe') || n.endsWith('.AppImage');
  });
}

/** opencode-cli внутри развёрнутого desktop (macOS: Contents/Resources). */
export function cliBinary(root: string): string | null {
  const app = findAppBundle(root);
  if (app) {
    const cli = path.join(app, 'Contents', 'Resources', 'opencode-cli');
    if (fs.existsSync(cli) && fs.statSync(cli).isFile()) return cli;
  }
  return findFirst(root, 3, (p) => {
    const n = path.basename(p);
    if (!n.startsWith('opencode')) return false;
    if (n.toLowerCase().endsWith('.exe')) return true;
    return !n.includes('.') && fs.statSync(p).isFile();
  });
}

function findFirst(dir: string, depth: number, pred: (p: string) => boolean): string | null {
  if (depth < 0 || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  for (const name of fs.readdirSync(dir)) {
    const child = path.join(dir, name);
    if (pred(child)) return child;
    const stat = fs.statSync(child);
    if (stat.isDirectory() && !name.endsWith('.app')) {
      const found = findFirst(child, depth - 1, pred);
      if (found) return found;
    }
  }
  return null;
}

// --- сервер и запуск ------------------------------------------------------

export async function serviceStatus(cli: string): Promise<string | null> {
  try {
    const out = await runCapture([cli, 'service', 'status'], 10);
    return /https?:\/\/\S+/.exec(out)?.[0]?.trim() ?? null;
  } catch {
    return null;
  }
}

async function pollServiceStatus(cli: string, attempts: number, delayMs: number): Promise<string | null> {
  for (let i = 0; i < attempts; i++) {
    const status = await serviceStatus(cli);
    if (status) return status;
    await sleep(delayMs);
  }
  return null;
}

export async function openTarget(target: string): Promise<void> {
  if (process.platform === 'darwin') {
    await runOrThrow(['open', target], m('launch.what.launch', target));
    return;
  }
  if (target.endsWith('.AppImage')) {
    // FUSE может отсутствовать: процесс умирает сразу → извлекаем и пробуем AppRun.
    const code = await spawnAndWait([target], 3000);
    if (code !== null && code !== 0) {
      await runCapture([target, '--appimage-extract'], 120);
      const appRun = path.join(path.dirname(target), 'squashfs-root', 'AppRun');
      if (fs.existsSync(appRun) && fs.statSync(appRun).isFile()) {
        spawnDetached([appRun]);
      } else {
        throw new DeployException(m('launch.error.appImageFailed'));
      }
    }
    return;
  }
  await spawnDetached([target]);
}

export function openInBrowser(url: string): void {
  const cmd =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url];
  spawnDetached(cmd);
}

// --- pairing → token → location ------------------------------------------

export async function pairLink(cli: string): Promise<string | null> {
  try {
    const out = await runCapture([cli, 'pair'], 8, /\/auth\/connect\//);
    return /http:\/\/127\.0\.0\.1:\d+\/auth\/connect\/[A-Za-z0-9_-]+/.exec(out)?.[0] ?? null;
  } catch {
    return null;
  }
}

export async function redeem(connectUrl: string): Promise<string | null> {
  try {
    const res = await fetch(connectUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status !== 200) return null;
    const body = await res.text();
    return /"token"\s*:\s*"([^"]+)"/.exec(body)?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function registerLocation(
  serverUrl: string,
  token: string,
  directory: string,
): Promise<boolean> {
  const query = `${encodeParam('location[directory]')}=${encodeParam(directory)}`;
  const res = await fetch(`${serverUrl}/api/location?${query}`, {
    headers: { Authorization: basicAuth(token) },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.text();
  return res.status === 200 && body.includes('"directory"');
}

/** Уборка тестовой location (используется интеграционным тестом). */
export async function evictLocation(
  serverUrl: string,
  token: string,
  directory: string,
): Promise<boolean> {
  const query = `${encodeParam('location[directory]')}=${encodeParam(directory)}`;
  const res = await fetch(`${serverUrl}/api/debug/location?${query}`, {
    method: 'DELETE',
    headers: { Authorization: basicAuth(token) },
    signal: AbortSignal.timeout(15_000),
  });
  return res.status >= 200 && res.status <= 299;
}

// --- учётные данные -------------------------------------------------------

/** Нет auth.json (или он пуст) → подсказка `opencode auth login`. */
export function authMissing(homeDir: string = os.homedir()): boolean {
  const auth = path.join(homeDir, '.local', 'share', 'opencode', 'auth.json');
  if (!fs.existsSync(auth) || !fs.statSync(auth).isFile()) return true;
  return fs.statSync(auth).size <= 2;
}

// --- низкоуровневое -------------------------------------------------------

function basicAuth(token: string): string {
  return `Basic ${Buffer.from(`opencode:${token}`, 'utf8').toString('base64')}`;
}

/** URLEncoder.encode(value, UTF-8) из Kotlin: пробел → '+'. */
function encodeParam(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, '+');
}

/**
 * Запускает процесс и собирает stdout+stderr до [seconds].
 * [stopOn] — досрочная остановка чтения (pair печатает ссылку и ждёт).
 */
function runCapture(cmd: string[], seconds: number, stopOn?: RegExp): Promise<string> {
  return new Promise((resolve) => {
    let buf = '';
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(buf);
      }
    };
    let child: ReturnType<typeof spawn>;
    try {
      // detached: на POSIX убиваем всю группу процессов — иначе `sh` умрёт,
      // а унаследованные от него sleep/сервер держат pipe открытым (тест pairLink).
      child = spawn(cmd[0], cmd.slice(1), {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch {
      resolve('');
      return;
    }
    const killChild = () => {
      try {
        if (process.platform !== 'win32' && child.pid) {
          process.kill(-child.pid, 'SIGKILL');
        } else {
          child.kill('SIGKILL');
        }
      } catch {
        // процесс уже завершился
      }
    };
    const timer = setTimeout(killChild, seconds * 1000);
    const onData = (chunk: Buffer) => {
      buf += chunk.toString();
      if (stopOn && stopOn.test(buf)) killChild();
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', finish);
    child.on('close', finish);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function spawnDetached(cmd: string[]): void {
  const child = spawn(cmd[0], cmd.slice(1), { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined); // фолбэки выше обрабатывают последствия
  child.unref();
}

/** Запуск и ожидание выхода с кодом: null — процесс ещё жив по таймауту. */
function spawnAndWait(cmd: string[], timeoutMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      resolve(-1);
      return;
    }
    let settled = false;
    const done = (code: number | null) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(code);
      }
    };
    const timer = setTimeout(() => {
      // ещё жив — считаем успехом (desktop запущен)
      done(null);
    }, timeoutMs);
    child.on('error', () => done(-1));
    child.on('close', (code) => done(code ?? -1));
  });
}

async function runOrThrow(cmd: string[], what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd[0],
      cmd.slice(1),
      { timeout: 30_000, maxBuffer: 4 * 1024 * 1024, killSignal: 'SIGKILL' },
      (err, stdout, stderr) => {
        if (!err) {
          resolve();
          return;
        }
        const output = `${stdout ?? ''}${stderr ?? ''}`;
        if (err.killed) {
          reject(new DeployException(m('launch.error.processTimeout', what)));
          return;
        }
        const code = typeof err.code === 'number' ? err.code : -1;
        reject(new DeployException(m('launch.error.processFailed', what, code, output.slice(0, 300))));
      },
    );
  });
}
