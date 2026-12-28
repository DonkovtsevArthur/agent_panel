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
const http = require("http");
const https = require("https");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const qr = require("./qr");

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

const COMMANDS = new Set([
  "start",
  "web",
  "status",
  "url",
  "stop",
  "logs",
  "desktop",
  "pair",
  "devices",
  "revoke",
  "help",
  "version",
]);

function requireValue(argv, index, flag, inline) {
  if (inline !== undefined) {
    if (inline === "") throw new CliUsageError(`Не указан ${flag}`);
    return { value: inline, nextIndex: index };
  }
  const raw = argv[index + 1];
  if (raw === undefined || raw === "") throw new CliUsageError(`Не указан ${flag}`);
  return { value: raw, nextIndex: index + 1 };
}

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
    host: null,
    allowHosts: [],
    tlsCert: null,
    tlsKey: null,
    name: null,
    deviceId: null,
    noQr: false,
    noPair: false,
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
    if (arg === "--lan") {
      result.host = "0.0.0.0";
      continue;
    }
    if (arg === "--localhost" || arg === "--local") {
      result.host = "127.0.0.1";
      continue;
    }
    if (arg === "--no-qr") {
      result.noQr = true;
      continue;
    }
    if (arg === "--no-pair") {
      result.noPair = true;
      continue;
    }
    if (arg === "--host" || arg.startsWith("--host=")) {
      const inline = arg.startsWith("--host=") ? arg.slice("--host=".length) : undefined;
      const parsed = requireValue(argv, i, "--host", inline);
      result.host = parsed.value;
      i = parsed.nextIndex;
      continue;
    }
    if (arg === "--allow-host" || arg.startsWith("--allow-host=")) {
      const inline = arg.startsWith("--allow-host=") ? arg.slice("--allow-host=".length) : undefined;
      const parsed = requireValue(argv, i, "--allow-host", inline);
      i = parsed.nextIndex;
      for (const part of parsed.value.split(",")) {
        const host = part.trim();
        if (host) result.allowHosts.push(host);
      }
      continue;
    }
    if (arg === "--tls-cert" || arg.startsWith("--tls-cert=")) {
      const inline = arg.startsWith("--tls-cert=") ? arg.slice("--tls-cert=".length) : undefined;
      const parsed = requireValue(argv, i, "--tls-cert", inline);
      result.tlsCert = parsed.value;
      i = parsed.nextIndex;
      continue;
    }
    if (arg === "--tls-key" || arg.startsWith("--tls-key=")) {
      const inline = arg.startsWith("--tls-key=") ? arg.slice("--tls-key=".length) : undefined;
      const parsed = requireValue(argv, i, "--tls-key", inline);
      result.tlsKey = parsed.value;
      i = parsed.nextIndex;
      continue;
    }
    if (arg === "--name" || arg.startsWith("--name=")) {
      const inline = arg.startsWith("--name=") ? arg.slice("--name=".length) : undefined;
      const parsed = requireValue(argv, i, "--name", inline);
      result.name = parsed.value;
      i = parsed.nextIndex;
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
  }
  if (result.command === "pair" && result.name === null && positional.length > 0) {
    result.name = positional.shift();
  }
  if (result.command === "revoke" && result.deviceId === null && positional.length > 0) {
    result.deviceId = positional.shift();
  }
  if (Boolean(result.tlsCert) !== Boolean(result.tlsKey)) {
    throw new CliUsageError("Нужно указать оба флага: --tls-cert и --tls-key");
  }
  if (result.command === "revoke" && !result.deviceId) {
    throw new CliUsageError("Не указан идентификатор устройства: harbor revoke <id>");
  }
  const remoteCommands = new Set(["pair", "devices", "revoke"]);
  if (remoteCommands.has(result.command)) {
    if (positional.length > 0) throw new CliUsageError(`Лишний аргумент: ${positional[0]}`);
  } else {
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

/** Полная JSON-строка запуска сервера (url, port, host, pairUrls) из лога. */
function parseServerInfoFromLog(text) {
  const lines = String(text || "").split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed.url === "string") return parsed;
    } catch {
      /* не JSON — пропускаем */
    }
  }
  return null;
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

/**
 * Папка проекта из аргумента CLI. Без явного аргумента — null: cwd не
 * подставляется, Harbor открывается без проекта.
 */
function resolveProjectDir(projectArg, cwd = process.cwd()) {
  return projectArg ? path.resolve(cwd, projectArg) : null;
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
    if (existing.url && !options.noPair) {
      console.log("");
      await printPairing(existing.url, options);
    }
    console.log("");
    printCommands();
    if (options.open && existing.url) openUrl(existing.url);
    return 0;
  }
  cleanupState(state);

  // Папку передаём только если её указали явно: папка, из которой запущен CLI,
  // проектом не считается (иначе в Harbor попадает случайный каталог терминала).
  const project = resolveProjectDir(options.project);
  if (project && !isDirectory(project)) {
    console.error(`Папка проекта не найдена: ${project}`);
    return 1;
  }

  const envPort = process.env.HARBOR_WEB_PORT ? Number(process.env.HARBOR_WEB_PORT) : null;
  const port = options.port != null ? options.port : envPort != null ? envPort : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`Некорректный порт: ${String(port)}`);
    return 2;
  }
  // `harbor` одной командой: по умолчанию слушаем сеть (доступ с телефона
  // только по токену сопряжённого устройства), локальная петля — --localhost.
  const host = (options.host || process.env.HARBOR_WEB_HOST || "0.0.0.0").trim();
  const envHost = host || "0.0.0.0";
  const checkHost = envHost === "0.0.0.0" || envHost === "::" ? "0.0.0.0" : envHost;
  if (port !== 0 && !(await canListen(port, checkHost))) {
    console.error(`Порт ${envHost}:${port} занят. Укажите другой: harbor web --port ${port + 1}`);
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
    ...(project ? ["--project", project] : []),
    "--port",
    String(port),
    "--host",
    envHost,
    "--pick-folder",
    "native",
  ];
  if (options.tlsCert) serverArgs.push("--tls-cert", options.tlsCert);
  if (options.tlsKey) serverArgs.push("--tls-key", options.tlsKey);
  for (const allowed of options.allowHosts || []) serverArgs.push("--allow-host", allowed);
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
  let serverInfo = null;
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    serverInfo = parseServerInfoFromLog(readText(state.log));
    url = serverInfo && serverInfo.url ? serverInfo.url : parseUrlFromLog(readText(state.log));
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
  const pairUrls = Array.isArray(serverInfo && serverInfo.pairUrls) ? serverInfo.pairUrls : [];
  const scheme = (serverInfo && serverInfo.scheme) || (options.tlsCert ? "https" : "http");
  const meta = {
    pid: child.pid,
    port: actualPort,
    host: envHost,
    scheme,
    pairUrls,
    project,
    version: packageVersion(),
    startedAt: new Date().toISOString(),
  };
  fs.writeFileSync(state.meta, `${JSON.stringify(meta, null, 2)}\n`);

  const loopbackOnly = envHost === "127.0.0.1" || envHost === "localhost" || envHost === "::1";
  console.log(
    loopbackOnly
      ? "Harbor Desktop (браузер) запущен на localhost:"
      : `Harbor Desktop (браузер) запущен (${envHost}, доступ по сети):`,
  );
  console.log(url);
  console.log("");
  console.log(`  порт:        ${envHost}:${actualPort}${loopbackOnly ? " (только localhost)" : ` (${scheme.toUpperCase()})`}`);
  console.log(`  проект:     ${project || "не указан (выберите папку в интерфейсе)"}`);
  console.log(`  PID:        ${child.pid}`);
  console.log(`  лог:        ${state.log}`);
  if (!options.noPair) {
    console.log("");
    await printPairing(url, options);
  }
  console.log("");
  printCommands();
  if (options.open) openUrl(url);
  return 0;
}

/** Короткая памятка по командам — печатается при запуске сервера. */
function printCommands() {
  console.log("Доступные команды:");
  console.log("  harbor                  запуск + QR для телефона");
  console.log("  harbor status           состояние сервера и URL");
  console.log("  harbor url              только URL (с токеном)");
  console.log("  harbor pair [--name X]  новый QR-код и код сопряжения");
  console.log("  harbor devices          список сопряжённых устройств");
  console.log("  harbor revoke <id>      отключить сопряжённое устройство");
  console.log("  harbor logs [--lines N] последние строки лога");
  console.log("  harbor stop             остановить сервер");
  console.log("  harbor --help           все флаги (--localhost, --port, --tls-cert, --tls-key, --allow-host)");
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
  if (meta.host && meta.host !== "127.0.0.1") console.log(`адрес: ${meta.host}:${meta.port} (${meta.scheme || "http"})`);
  if (Array.isArray(meta.pairUrls) && meta.pairUrls.length > 0) {
    console.log(`сопряжение: ${meta.pairUrls.join(", ")}`);
  }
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

/** Вызов RPC локального сервера Harbor (авторизация — токен из URL сервера). */
function rpcCall(serverUrl, cmd, args = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(serverUrl);
    } catch {
      reject(new Error("Некорректный URL сервера."));
      return;
    }
    const token = parsed.searchParams.get("token") || "";
    const transport = parsed.protocol === "https:" ? https : http;
    const payload = JSON.stringify(args || {});
    const target = `${parsed.protocol}//${parsed.host}/rpc/${encodeURIComponent(cmd)}?token=${encodeURIComponent(token)}`;
    const req = transport.request(
      target,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
        },
        // локальный сервер может использовать самоподписанный сертификат
        rejectUnauthorized: false,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          let parsedBody;
          try {
            parsedBody = JSON.parse(body);
          } catch {
            reject(new Error(`Некорректный ответ сервера (${res.statusCode}).`));
            return;
          }
          if (!parsedBody || !parsedBody.ok) {
            reject(new Error((parsedBody && parsedBody.error) || "Ошибка команды"));
            return;
          }
          resolve(parsedBody.result);
        });
      },
    );
    req.on("error", (error) => reject(error));
    req.end(payload);
  });
}

function requireRunningUrl() {
  const state = statePaths();
  const running = readRunningServer(state);
  if (!running || !running.url) {
    console.error("Сервер не запущен: выполните harbor");
    return null;
  }
  return running;
}

/**
 * Создаёт код сопряжения через RPC и печатает код, ссылки и QR (если TTY).
 * Используется и командой `harbor pair`, и автоматически при запуске `harbor`.
 */
async function printPairing(serverUrl, options = {}) {
  let result;
  try {
    result = await rpcCall(serverUrl, "remote_pair_create", {});
  } catch (error) {
    console.error(`Не удалось создать код сопряжения: ${error.message}`);
    return false;
  }
  const expiresIn = Math.max(0, Math.round((Date.parse(result.expiresAt) - Date.now()) / 1000));
  console.log(`Код сопряжения для телефона: ${result.code} (действует ${Math.max(1, Math.ceil(expiresIn / 60))} мин)`);
  const urls = Array.isArray(result.pairUrls) ? result.pairUrls : [];
  if (urls.length === 0) {
    console.log("Сервер слушает только localhost — напрямую с телефона недоступен.");
    console.log("Запустите без --localhost: harbor stop && harbor");
    console.log("(или туннелируйте порт и откройте https://<туннель>/pair с этим кодом).");
    return true;
  }
  console.log("");
  console.log("Откройте на телефоне или отсканируйте QR:");
  const links = [];
  for (const pairUrl of urls) {
    const withName = options.name ? `&name=${encodeURIComponent(options.name)}` : "";
    // auto=1: после сканирования QR страница сама отправляет форму (без кнопки)
    links.push(`${pairUrl}?code=${encodeURIComponent(result.code)}${withName}&auto=1`);
    console.log(`  ${links[links.length - 1]}`);
  }
  const qrTarget = links[0];
  if (qrTarget && !options.noQr) {
    if (process.stdout.isTTY) {
      try {
        console.log("");
        console.log("Наведите камеру телефона на QR-код:");
        console.log(qr.renderTerminal(qr.encode(qrTarget)));
      } catch (error) {
        console.log(`(QR-код не построен: ${error.message})`);
      }
    } else {
      console.log("(QR-код скрыт: вывод не в терминале — откройте ссылку или запустите harbor в терминале)");
    }
  }
  return true;
}

async function pairWeb(options) {
  const running = requireRunningUrl();
  if (!running) return 1;
  return (await printPairing(running.url, options)) ? 0 : 1;
}

async function devicesWeb() {
  const running = requireRunningUrl();
  if (!running) return 1;
  let devices;
  try {
    devices = await rpcCall(running.url, "remote_devices_list", {});
  } catch (error) {
    console.error(`Не удалось получить список устройств: ${error.message}`);
    return 1;
  }
  if (!Array.isArray(devices) || devices.length === 0) {
    console.log("Нет сопряжённых устройств.");
    return 0;
  }
  for (const device of devices) {
    const current = device.current ? " [это устройство]" : "";
    console.log(`  ${device.id}  ${device.name}${current}`);
    console.log(`      создано: ${device.createdAt}, активность: ${device.lastSeenAt}`);
  }
  return 0;
}

async function revokeWeb(options) {
  const running = requireRunningUrl();
  if (!running) return 1;
  try {
    await rpcCall(running.url, "remote_device_revoke", { id: options.deviceId });
  } catch (error) {
    console.error(`Не удалось отключить устройство: ${error.message}`);
    return 1;
  }
  console.log(`Устройство ${options.deviceId} отключено.`);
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
  const project = resolveProjectDir(options.project);
  if (project && !isDirectory(project)) {
    console.error(`Папка проекта не найдена: ${project}`);
    return 1;
  }
  let command;
  let args;
  if (process.platform === "darwin") {
    command = "open";
    args = project ? [target, "--args", "--project", project] : [target];
  } else {
    command = target;
    args = project ? ["--project", project] : [];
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
  console.log(`  проект: ${project || "не указан (выберите папку в интерфейсе)"}`);
  return 0;
}

function usage() {
  return [
    "Harbor Agents — локальная веб-версия и запуск Harbor Desktop из терминала",
    "",
    "Использование:",
    "  harbor [папка] [--port N] [--open]      запустить сервер и сразу показать QR для телефона",
    "  harbor web [папка] [--port N] [--open]  то же (алиас)",
    "  harbor web --localhost                  слушать только localhost (без доступа из сети)",
    "  harbor web --host <addr>                слушать конкретный адрес/имя",
    "  harbor web --tls-cert <file> --tls-key <file>  HTTPS для доступа по сети",
    "  harbor web --allow-host <name>          разрешить имя хоста (туннель, домен LAN)",
    "  harbor web --no-pair                    не создавать код сопряжения при старте",
    "  harbor pair [--name <метка>] [--no-qr]  новый код и QR для входа с телефона",
    "  harbor devices                          список сопряжённых устройств",
    "  harbor revoke <id>                      отключить сопряжённое устройство",
    "  harbor desktop [папка]                  открыть установленный Harbor Desktop на папке",
    "  harbor status                           состояние сервера и URL",
    "  harbor url                              только URL (с токеном)",
    "  harbor logs [--lines N]                 последние строки лога сервера",
    "  harbor stop                             остановить сервер",
    "  harbor --version, harbor --help",
    "",
    "Без папки Harbor запускается без проекта — папку можно выбрать в интерфейсе;",
    "папка, из которой запущен harbor, проектом не считается.",
    "",
    "По умолчанию `harbor` слушает сеть (0.0.0.0), сразу печатает URL для браузера",
    "на компьютере и QR/ссылку для подключения телефона (код действует 10 минут).",
    "С телефона нужен токен сопряжённого устройства (на диске — только его хеш);",
    "отключается командой `harbor revoke`.",
    "",
    "Переменные окружения:",
    "  HARBOR_WEB_PORT        порт (по умолчанию 47800)",
    "  HARBOR_WEB_HOST        адрес прослушивания (по умолчанию 0.0.0.0)",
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
    case "pair":
      return pairWeb(options);
    case "devices":
      return devicesWeb();
    case "revoke":
      return revokeWeb(options);
    default:
      console.error(usage());
      return 2;
  }
}

module.exports = {
  CliUsageError,
  parseArgs,
  parseUrlFromLog,
  parseServerInfoFromLog,
  compareVersions,
  tailLines,
  distPaths,
  statePaths,
  findDesktopTarget,
  desktopBaseDir,
  locateDesktop,
  resolveProjectDir,
  usage,
  main,
};
