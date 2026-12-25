/**
 * Harbor Agents CLI: запуск веб-версии Harbor Desktop (`harbor web`) и
 * установленного Harbor Desktop (`harbor desktop`) из терминала.
 *
 * Пакет самодостаточный: bin + lib + dist (desktopServer.js, runtime/, static/),
 * собирается scripts/build-npm-package.js. Зависимостей от репозитория и от
 * vscode нет — только Node.js (>= 20).
 *
 * Файлы состояния совместимы с scripts/start-desktop-web.{sh,ps1}:
 *   <state>/desktop-web.log, desktop-web.url, desktop-web.pid
 * и ещё desktop-web.json (метаданные запуска этого CLI).
 */
"use strict";

const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const DEFAULT_PORT = 47800;
const START_TIMEOUT_MS = 20_000;
const POLL_INTERVAL_MS = 200;

class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliUsageError";
  }
}

function packageRoot() {
  return path.resolve(__dirname, "..");
}

function packageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot(), "package.json"), "utf8"));
    return String(pkg.version || "0.0.0");
  } catch {
    return "0.0.0";
  }
}

function distPaths(root = packageRoot()) {
  const dist = path.join(root, "dist");
  return {
    dist,
    entry: path.join(dist, "desktopServer.js"),
    runtimeDir: path.join(dist, "runtime"),
    staticDir: path.join(dist, "static"),
  };
}

function statePaths(stateDir = process.env.HARBOR_WEB_STATE_DIR || path.join(os.homedir(), ".harbor")) {
  return {
    stateDir,
    log: path.join(stateDir, "desktop-web.log"),
    url: path.join(stateDir, "desktop-web.url"),
    pid: path.join(stateDir, "desktop-web.pid"),
    meta: path.join(stateDir, "desktop-web.json"),
  };
}

const COMMANDS = new Set(["start", "web", "status", "url", "stop", "logs", "desktop", "help", "version"]);

/** Разбор аргументов командной строки (чистая функция, покрыта тестами). */
function parseArgs(argv) {
  const result = {
    command: "start",
    project: null,
    port: null,
    open: false,
    help: false,
    version: false,
    lines: null,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      result.help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      result.version = true;
      continue;
    }
    if (arg === "--open" || arg === "-o") {
      result.open = true;
      continue;
    }
    if (arg === "--port" || arg.startsWith("--port=")) {
      const raw = arg === "--port" ? argv[++i] : arg.slice("--port=".length);
      if (raw === undefined || raw === "") throw new CliUsageError("Не указан --port");
      const port = Number(raw);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new CliUsageError(`Некорректный --port: ${raw}`);
      }
      result.port = port;
      continue;
    }
    if (arg === "--lines" || arg.startsWith("--lines=")) {
      const raw = arg === "--lines" ? argv[++i] : arg.slice("--lines=".length);
      const lines = Number(raw);
      if (!Number.isInteger(lines) || lines <= 0) {
        throw new CliUsageError(`Некорректный --lines: ${String(raw)}`);
      }
      result.lines = lines;
      continue;
    }
    if (arg.startsWith("-")) throw new CliUsageError(`Неизвестный флаг: ${arg}`);
    positional.push(arg);
  }
  if (positional.length > 0) {
    if (COMMANDS.has(positional[0])) {
      result.command = positional[0];
      positional.shift();
    } else {
      result.command = "start";
    }
    if (positional.length > 0) result.project = positional.shift();
    if (positional.length > 0) throw new CliUsageError(`Лишний аргумент: ${positional[0]}`);
  }
  if (result.command === "help") result.help = true;
  if (result.command === "version") result.version = true;
  return result;
}

/** URL сервера из его stdout-лога: `{"url":"http://127.0.0.1:<port>/?token=..."}`. */
function parseUrlFromLog(text) {
  const match = /"url"\s*:\s*"([^"]+)"/.exec(String(text || ""));
  return match ? match[1] : null;
}

function tailLines(text, count) {
  const lines = String(text || "").split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.slice(Math.max(0, lines.length - count)).join("\n");
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readJson(file) {
  const text = readText(file);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readPid(state) {
  const raw = readText(state.pid);
  if (!raw) return null;
  const pid = Number(raw.trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === "EPERM");
  }
}

/** На POSIX сверяем командную строку, чтобы не принять переиспользованный PID за сервер. */
function isHarborServerPid(pid) {
  if (!isProcessAlive(pid)) return false;
  if (process.platform === "win32") return true;
  try {
    const res = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
    if (res.error) return true;
    if (res.status !== 0) return false;
    return String(res.stdout || "").includes("desktopServer.js");
  } catch {
    return true;
  }
}

function readRunningServer(state) {
  const pid = readPid(state);
  if (pid && isHarborServerPid(pid)) {
    const url = (readText(state.url) || "").trim() || null;
    return { pid, url, meta: readJson(state.meta) };
  }
  return null;
}

function cleanupState(state) {
  for (const file of [state.url, state.pid, state.meta]) {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* ignore */
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function canListen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, host);
  });
}

function openUrl(url) {
  let command;
  let args;
  if (process.platform === "darwin") {
    command = "open";
    args = [url];
  } else if (process.platform === "win32") {
    command = "cmd.exe";
    args = ["/c", "start", "", url];
  } else {
    command = "xdg-open";
    args = [url];
  }
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    /* браузер не открылся — URL уже напечатан */
  }
}

async function terminateProcess(pid, waitMs = 3000) {
  if (!isProcessAlive(pid)) return true;
  if (process.platform === "win32") {
    // /T — вместе с дочерними процессами (sidecar).
    spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return !isProcessAlive(pid);
  }
  // Сервер запущен detached → он лидер своей группы процессов (server + sidecar).
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      /* уже завершился */
    }
  }
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await sleep(100);
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* ignore */
    }
  }
  await sleep(100);
  return !isProcessAlive(pid);
}

function portFromUrl(url) {
  try {
    return Number(new URL(url).port) || null;
  } catch {
    return null;
  }
}

async function startWeb(options) {
  const paths = distPaths();
  const state = statePaths();
  const missing = [
    paths.entry,
    path.join(paths.runtimeDir, "harborSidecar.js"),
    path.join(paths.staticDir, "index.html"),
  ].filter((file) => !isFile(file));
  if (missing.length > 0) {
    console.error(`Установка повреждена: не хватает файлов (${missing.join(", ")}). Переустановите пакет harbor-agents.`);
    return 1;
  }

  const existing = readRunningServer(state);
  if (existing) {
    console.log(`Harbor Desktop (браузер) уже запущен (PID ${existing.pid}):`);
    if (existing.url) console.log(existing.url);
    console.log("Остановить: harbor stop");
    if (options.open && existing.url) openUrl(existing.url);
    return 0;
  }
  cleanupState(state);

  const project = path.resolve(options.project || process.cwd());
  if (!isDirectory(project)) {
    console.error(`Папка проекта не найдена: ${project}`);
    return 1;
  }

  const envPort = process.env.HARBOR_WEB_PORT ? Number(process.env.HARBOR_WEB_PORT) : null;
  const port = options.port != null ? options.port : envPort != null ? envPort : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`Некорректный порт: ${String(port)}`);
    return 2;
  }
  if (port !== 0 && !(await canListen(port))) {
    console.error(`Порт 127.0.0.1:${port} занят. Укажите другой: harbor web --port ${port + 1}`);
    return 1;
  }

  fs.mkdirSync(state.stateDir, { recursive: true });
  const logFd = fs.openSync(state.log, "w");
  const serverArgs = [
    paths.entry,
    "--runtime-dir",
    paths.runtimeDir,
    "--static-dir",
    paths.staticDir,
    "--project",
    project,
    "--port",
    String(port),
    "--pick-folder",
    "native",
  ];
  if (process.env.HARBOR_WEB_DATA_DIR) serverArgs.push("--data-dir", process.env.HARBOR_WEB_DATA_DIR);

  const child = spawn(process.execPath, serverArgs, {
    detached: true,
    stdio: ["ignore", logFd, logFd],
    cwd: paths.runtimeDir,
    windowsHide: true,
    env: { ...process.env },
  });
  fs.closeSync(logFd);
  if (!child.pid) {
    console.error("Не удалось запустить сервер Harbor Desktop.");
    return 1;
  }
  fs.writeFileSync(state.pid, String(child.pid));
  child.unref();

  let url = null;
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    url = parseUrlFromLog(readText(state.log));
    if (url) break;
    if (!isProcessAlive(child.pid)) break;
    await sleep(POLL_INTERVAL_MS);
  }
  if (!url) {
    console.error(`Сервер не стартовал. Лог (${state.log}):`);
    const tail = tailLines(readText(state.log), 20);
    if (tail) console.error(tail);
    await terminateProcess(child.pid, 500);
    cleanupState(state);
    return 1;
  }

  fs.writeFileSync(state.url, url, { mode: 0o600 });
  const actualPort = portFromUrl(url) || port;
  const meta = {
    pid: child.pid,
    port: actualPort,
    project,
    version: packageVersion(),
    startedAt: new Date().toISOString(),
  };
  fs.writeFileSync(state.meta, `${JSON.stringify(meta, null, 2)}\n`);

  console.log("Harbor Desktop (браузер) запущен на localhost:");
  console.log(url);
  console.log("");
  console.log(`  порт:       127.0.0.1:${actualPort} (только localhost)`);
  console.log(`  проект:     ${project}`);
  console.log(`  PID:        ${child.pid}`);
  console.log(`  лог:        ${state.log}`);
  console.log("  остановить: harbor stop");
  if (options.open) openUrl(url);
  return 0;
}

function statusWeb() {
  const state = statePaths();
  const running = readRunningServer(state);
  if (!running) {
    console.log("stopped");
    return 1;
  }
  const meta = running.meta || {};
  console.log(`running: PID ${running.pid}`);
  if (running.url) console.log(running.url);
  else console.log(`URL ещё не получен — смотрите лог: ${state.log}`);
  if (meta.project) console.log(`проект: ${meta.project}`);
  console.log(`лог: ${state.log}`);
  return 0;
}

function urlWeb() {
  const state = statePaths();
  const url = (readText(state.url) || "").trim();
  if (url) {
    console.log(url);
    return 0;
  }
  console.error(`URL не найден — сервер не запущен? Лог: ${state.log}`);
  return 1;
}

async function stopWeb() {
  const state = statePaths();
  const running = readRunningServer(state);
  if (!running) {
    cleanupState(state);
    console.log("Уже остановлен");
    return 0;
  }
  const stopped = await terminateProcess(running.pid);
  cleanupState(state);
  if (!stopped) {
    console.error(`Не удалось остановить процесс PID ${running.pid}`);
    return 1;
  }
  console.log("Harbor Desktop (браузер) остановлен");
  return 0;
}

function logsWeb(lines) {
  const state = statePaths();
  const text = readText(state.log);
  if (text == null) {
    console.error(`Лог не найден: ${state.log}`);
    return 1;
  }
  console.log(`Лог: ${state.log}`);
  const tail = tailLines(text, lines);
  if (tail) console.log(tail);
  return 0;
}

/** Сравнение версий/имён каталогов вида 0.1.0 / 2.9.215 (числовые сегменты — как числа). */
function compareVersions(a, b) {
  const parts = (value) =>
    String(value)
      .replace(/^v/i, "")
      .split(/[^0-9A-Za-z]+/)
      .filter(Boolean)
      .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  const left = parts(a);
  const right = parts(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const x = left[i];
    const y = right[i];
    if (x === y) continue;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") return x - y;
    return String(x).localeCompare(String(y));
  }
  return 0;
}

function findEntry(dir, depth, match) {
  if (depth < 0 || !isDirectory(dir)) return null;
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    if (match(name, full)) return full;
    if (name.endsWith(".app")) continue;
    if (isDirectory(full)) {
      const found = findEntry(full, depth - 1, match);
      if (found) return found;
    }
  }
  return null;
}

/** Запускаемый файл в развёрнутом каталоге Desktop (как findDesktopLaunchTarget в src/desktopDeploy.ts). */
function findDesktopTarget(root, platform = process.platform) {
  if (!isDirectory(root)) return null;
  if (platform === "darwin") {
    return findEntry(root, 2, (name, full) => name.endsWith(".app") && isDirectory(full));
  }
  if (platform === "win32") {
    return (
      findEntry(root, 2, (name) => name.toLowerCase() === "harbor-desktop.exe") ??
      findEntry(root, 2, (name) => name.toLowerCase().endsWith(".exe"))
    );
  }
  return findEntry(root, 2, (name, full) => name === "harbor-desktop" && isFile(full));
}

function desktopBaseDir(platform = process.platform) {
  const home = os.homedir();
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "HarborDesktop");
  if (platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "HarborDesktop");
  }
  return path.join(home, ".local", "share", "harbor-desktop");
}

/** Ищет установленный Harbor Desktop: сначала развёрнутые плагином версии, затем системные места. */
function locateDesktop(opts = {}) {
  const platform = opts.platform || process.platform;
  const home = opts.home || os.homedir();
  const base = opts.baseDir || desktopBaseDir(platform);
  if (isDirectory(base)) {
    let entries = [];
    try {
      entries = fs.readdirSync(base).filter((name) => !name.startsWith("."));
    } catch {
      entries = [];
    }
    entries.sort((a, b) => compareVersions(b, a));
    for (const entry of entries) {
      const target = findDesktopTarget(path.join(base, entry), platform);
      if (target) return target;
    }
  }
  const systemCandidates = Array.isArray(opts.systemCandidates) ? [...opts.systemCandidates] : [];
  if (Array.isArray(opts.systemCandidates)) {
    // явный список (тесты) — без платформенных путей по умолчанию
  } else if (platform === "darwin") {
    systemCandidates.push(
      "/Applications/Harbor Desktop.app",
      path.join(home, "Applications", "Harbor Desktop.app"),
    );
  } else if (platform === "win32") {
    const localAppData = opts.localAppData || process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    systemCandidates.push(
      path.join(localAppData, "Programs", "Harbor Desktop", "harbor-desktop.exe"),
      path.join(localAppData, "Harbor Desktop", "harbor-desktop.exe"),
    );
  } else {
    systemCandidates.push(
      "/usr/bin/harbor-desktop",
      "/usr/local/bin/harbor-desktop",
      path.join(home, ".local", "bin", "harbor-desktop"),
    );
  }
  for (const candidate of systemCandidates) {
    if (platform === "darwin" ? isDirectory(candidate) : isFile(candidate)) return candidate;
  }
  return null;
}

function launchDesktop(options) {
  const target = locateDesktop();
  if (!target) {
    console.error("Harbor Desktop не найден.");
    console.error("Установите его через плагин Harbor Agents (VS Code: «Harbor Agents: Open Harbor Desktop»,");
    console.error("JetBrains: Tools → Open Harbor Desktop) или запустите веб-версию: harbor web");
    return 1;
  }
  const project = path.resolve(options.project || process.cwd());
  if (!isDirectory(project)) {
    console.error(`Папка проекта не найдена: ${project}`);
    return 1;
  }
  let command;
  let args;
  if (process.platform === "darwin") {
    command = "open";
    args = [target, "--args", "--project", project];
  } else {
    command = target;
    args = ["--project", project];
  }
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: false });
    child.on("error", (error) => {
      console.error(`Не удалось открыть Harbor Desktop: ${error.message}`);
    });
    child.unref();
  } catch (error) {
    console.error(`Не удалось открыть Harbor Desktop: ${error.message}`);
    return 1;
  }
  console.log(`Открываю Harbor Desktop: ${target}`);
  console.log(`  проект: ${project}`);
  return 0;
}

function usage() {
  return [
    "Harbor Agents — локальная веб-версия и запуск Harbor Desktop из терминала",
    "",
    "Использование:",
    "  harbor [папка] [--port N] [--open]      запустить веб-версию (то же, что harbor web)",
    "  harbor web [папка] [--port N] [--open]  поднять локальный сервер (127.0.0.1) и напечатать URL",
    "  harbor desktop [папка]                  открыть установленный Harbor Desktop на папке",
    "  harbor status                           состояние сервера и URL",
    "  harbor url                              только URL (с токеном)",
    "  harbor logs [--lines N]                 последние строки лога сервера",
    "  harbor stop                             остановить сервер",
    "  harbor --version, harbor --help",
    "",
    "Переменные окружения:",
    "  HARBOR_WEB_PORT        порт (по умолчанию 47800)",
    "  HARBOR_WEB_STATE_DIR   каталог pid/url/лога (по умолчанию ~/.harbor)",
    "  HARBOR_WEB_DATA_DIR    каталог данных (по умолчанию общий с Desktop и плагином)",
    "",
    "Провайдеры и модели подключаются плагинами (Settings → Plugins), как и в плагине IDE:",
    "каталог ~/.harbor/plugins общий для всех хостов Harbor.",
  ].join("\n");
}

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof CliUsageError) {
      console.error(error.message);
      console.error("");
      console.error(usage());
      return 2;
    }
    throw error;
  }
  if (options.help) {
    console.log(usage());
    return 0;
  }
  if (options.version) {
    console.log(`harbor ${packageVersion()}`);
    return 0;
  }
  switch (options.command) {
    case "start":
    case "web":
      return startWeb(options);
    case "desktop":
      return launchDesktop(options);
    case "status":
      return statusWeb();
    case "url":
      return urlWeb();
    case "stop":
      return stopWeb();
    case "logs":
      return logsWeb(options.lines ?? 40);
    default:
      console.error(usage());
      return 2;
  }
}

module.exports = {
  CliUsageError,
  parseArgs,
  parseUrlFromLog,
  compareVersions,
  tailLines,
  distPaths,
  statePaths,
  findDesktopTarget,
  desktopBaseDir,
  locateDesktop,
  usage,
  main,
};
