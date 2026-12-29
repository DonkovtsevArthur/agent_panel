/**
 * Harbor Desktop в браузере: локальный HTTP-сервер (127.0.0.1, случайный порт,
 * токен в URL), который отдаёт тот же UI, что и Tauri-приложение
 * (`desktop/dist`), и реализует его команды (порт desktop/src-tauri/src/main.rs).
 *
 * Запускается внутри плагина Harbor:
 *   - VS Code: из extension host (подписанный Code.exe) — in-process;
 *   - JetBrains: отдельный node-процесс, поднятый плагином (CLI main).
 * Никакие exe/установщики не запускаются — только системные `git`, оболочка
 * терминала и браузер пользователя.
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as https from "https";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from "child_process";
import {
  activateProject,
  addProject,
  loadDockState,
  loadProjects,
  moveProject,
  projectKey,
  projectsContains,
  removeProject,
  saveDockState,
  saveProjects,
  savedChats,
  sessionPath,
  setProjectColor,
  type Projects,
} from "./projects";
import {
  chatChangedFiles,
  collectChanges,
  collectProjectFiles,
  readFileDiff,
  readProjectFile,
  writeFileContent,
} from "./gitFiles";
import { SchedulerService } from "../scheduler/service";
import { schedulerFilePath } from "../scheduler/store";
import {
  AttemptLimiter,
  DEVICE_COOKIE_NAME,
  DeviceStore,
  MAX_ACTIVE_PAIR_CODES,
  PAIR_CODE_LENGTH,
  DEFAULT_PAIR_CODE_TTL_MS,
  DEFAULT_DEVICE_IDLE_MS,
  formatPairCode,
  generatePairCode,
  hostWithoutPort,
  isAllowedOrigin,
  isAllowedRequestHost,
  isLoopbackAddress,
  isWildcardHost,
  normalizePairCode,
  remotePairUrls,
  safeEqual,
  type DeviceRecord,
} from "./remoteAccess";

export interface DesktopWebServerOptions {
  /** Каталог desktop/dist (index.html, desktop.js, panel.js, ...). */
  staticDir: string;
  /** Каталог с harborSidecar.js и pi/pi.mjs. */
  runtimeDir: string;
  /** Каталог данных (projects.json, settings.json, sessions/, pi/). */
  dataDir?: string;
  /** Чем запускать sidecar; по умолчанию process.execPath (Code.exe с ELECTRON_RUN_AS_NODE). */
  nodeBinary?: string;
  /** Проект, который открыть при старте (`--project`). */
  initialProject?: string | null;
  /** Фиксированный порт на host (`--port`); 0 или не задан — случайный свободный. */
  port?: number;
  /**
   * Адрес прослушивания (по умолчанию 127.0.0.1 — только локальная петля).
   * `0.0.0.0`/`::` — все интерфейсы (доступ из локальной сети с телефона),
   * либо конкретный IP/имя хоста. С не-петлевого адреса нужен токен
   * сопряжённого устройства (страница /pair), локальный токен — только с петли.
   */
  host?: string;
  /** TLS-ключ и сертификат для HTTPS (обязательно для недоверенной сети). */
  tls?: { key: string | Buffer; cert: string | Buffer };
  /** Доп. имена хостов, по которым приходят запросы (туннель, домен LAN). */
  allowedHosts?: string[];
  /** Время жизни кода сопряжения, мс (по умолчанию 5 минут). */
  pairCodeTtlMs?: number;
  /** Сколько дней без активности живёт токен устройства (по умолчанию 30). */
  deviceIdleDays?: number;
  /** Разрешить локальный токен с не-петлевых адресов (по умолчанию нельзя). */
  allowLocalTokenOverNetwork?: boolean;
  /** Нативный выбор папки (VS Code); без него — запрос через stdio (JetBrains). */
  pickFolder?: () => Promise<string | null>;
  /** Открыть внешнюю ссылку; по умолчанию системный обработчик. */
  openExternal?: (url: string) => void;
  log?: (line: string) => void;
  /** Доп. переменные окружения для sidecar. */
  sidecarEnv?: Record<string, string>;
}

export interface DesktopWebServer {
  url: string;
  port: number;
  /** Фактический адрес прослушивания. */
  host: string;
  /** Страницы сопряжения, доступные с других устройств (пусто для localhost). */
  pairUrls: string[];
  close(): Promise<void>;
}

interface PendingSidecarRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface SidecarProcess {
  child: ChildProcessWithoutNullStreams;
  generation: number;
  requestId: number;
  alive: boolean;
  pending: Map<number, PendingSidecarRequest>;
}

interface TerminalProcess {
  child: ChildProcessWithoutNullStreams;
  alive: boolean;
}

interface SseClient {
  res: http.ServerResponse;
  deviceId?: string;
}

const SIDECAR_EVENT = "harbor-sidecar";
const TERMINAL_OUTPUT_EVENT = "desktop-terminal-output";
const TERMINAL_EXIT_EVENT = "desktop-terminal-exit";
const SESSIONS_CHANGED_EVENT = "harbor-sessions-changed";

export function defaultDesktopDataDir(): string {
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

function canonicalProjectFolder(folder: string): string {
  let real: string;
  try {
    real = fs.realpathSync(folder);
  } catch (error) {
    throw new Error(`Папка проекта недоступна: ${(error as Error).message}`);
  }
  if (!fs.statSync(real).isDirectory()) throw new Error("Выберите папку проекта.");
  return real;
}

const WEB_SHIM_SCRIPT = `<script>
(function () {
  var token = new URLSearchParams(location.search).get("token");
  if (token) {
    document.cookie = "harbor_desktop_token=" + encodeURIComponent(token) + "; path=/; SameSite=Strict";
  }
  var listeners = new Map();
  function dispatch(name, payload) {
    var list = listeners.get(name) || [];
    for (var i = 0; i < list.length; i++) {
      try { list[i]({ payload: payload }); } catch (e) { console.error(e); }
    }
  }
  var source = new EventSource("/events");
  source.onmessage = function (event) {
    try {
      var message = JSON.parse(event.data);
      dispatch(message.name, message.payload);
    } catch (e) { /* ignore malformed event */ }
  };
  window.__TAURI__ = {
    core: {
      invoke: function (cmd, args) {
        return fetch("/rpc/" + encodeURIComponent(cmd), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(args || {})
        }).then(function (res) {
          return res.json().catch(function () { return { ok: false, error: "Некорректный ответ сервера" }; });
        }).then(function (body) {
          if (!body || !body.ok) throw new Error((body && body.error) || "Ошибка команды");
          return body.result;
        });
      }
    },
    event: {
      listen: function (name, handler) {
        var list = listeners.get(name) || [];
        list.push(handler);
        listeners.set(name, list);
        return Promise.resolve(function () {
          var index = list.indexOf(handler);
          if (index >= 0) list.splice(index, 1);
        });
      },
      emit: function () {}
    },
    window: {
      getCurrentWindow: function () {
        return {
          minimize: function () { return Promise.resolve(); },
          toggleMaximize: function () { return Promise.resolve(); },
          close: function () { window.close(); return Promise.resolve(); },
          isMaximized: function () { return Promise.resolve(false); }
        };
      }
    }
  };
})();
</script>
<style>#desktopWindowControls{display:none!important}</style>`;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

export async function startDesktopWebServer(
  options: DesktopWebServerOptions,
): Promise<DesktopWebServer> {
  const log = options.log ?? (() => undefined);
  const dataDir = options.dataDir ?? defaultDesktopDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  const runtimeDir = path.resolve(options.runtimeDir);
  const sidecarScript = path.join(runtimeDir, "harborSidecar.js");
  if (!fs.existsSync(sidecarScript)) {
    throw new Error(`Не найден sidecar Harbor: ${sidecarScript}`);
  }
  const staticDir = path.resolve(options.staticDir);
  if (!fs.existsSync(path.join(staticDir, "index.html"))) {
    throw new Error(`Не найден UI Harbor Desktop: ${staticDir}`);
  }

  const token = crypto.randomBytes(24).toString("hex");
  const sidecars = new Map<string, SidecarProcess>();
  const terminals = new Map<number, TerminalProcess>();
  const sseClients = new Set<SseClient>();
  let nextGeneration = 0;

  const envHost = (process.env.HARBOR_WEB_HOST ?? "").trim();
  const listenHost =
    typeof options.host === "string" && options.host.trim()
      ? options.host.trim()
      : envHost || "127.0.0.1";
  const envAllowedHosts = (process.env.HARBOR_WEB_ALLOW_HOSTS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const allowedHosts =
    options.allowedHosts && options.allowedHosts.length > 0
      ? options.allowedHosts
      : envAllowedHosts;
  let tlsOptions = options.tls;
  if (!tlsOptions && process.env.HARBOR_WEB_TLS_CERT && process.env.HARBOR_WEB_TLS_KEY) {
    try {
      tlsOptions = {
        cert: fs.readFileSync(process.env.HARBOR_WEB_TLS_CERT),
        key: fs.readFileSync(process.env.HARBOR_WEB_TLS_KEY),
      };
    } catch (error) {
      log(`tls from env failed: ${(error as Error).message}`);
    }
  }
  const scheme: "http" | "https" = tlsOptions ? "https" : "http";
  const hostCheckOptions = {
    allowedHosts,
  };
  const deviceStore = new DeviceStore(path.join(dataDir, "remote-devices.json"), {
    idleTtlMs:
      options.deviceIdleDays && options.deviceIdleDays > 0
        ? options.deviceIdleDays * 24 * 60 * 60_000
        : DEFAULT_DEVICE_IDLE_MS,
  });
  const pairLimiter = new AttemptLimiter();
  const pairCodeTtlMs =
    options.pairCodeTtlMs && options.pairCodeTtlMs > 0
      ? options.pairCodeTtlMs
      : DEFAULT_PAIR_CODE_TTL_MS;
  /** Активные одноразовые коды сопряжения: код (без дефисов) → срок действия. */
  const pairingCodes = new Map<string, number>();
  let actualPort = 0;

  function prunePairingCodes(): void {
    const now = Date.now();
    for (const [code, expiresAt] of pairingCodes) {
      if (expiresAt <= now) pairingCodes.delete(code);
    }
    while (pairingCodes.size > MAX_ACTIVE_PAIR_CODES) {
      const oldest = pairingCodes.keys().next().value;
      if (oldest === undefined) break;
      pairingCodes.delete(oldest);
    }
  }

  function createPairingCode(): { code: string; expiresAt: number } {
    prunePairingCodes();
    let code = generatePairCode();
    let guard = 0;
    while (pairingCodes.has(code) && guard++ < 100) code = generatePairCode();
    const expiresAt = Date.now() + pairCodeTtlMs;
    pairingCodes.set(code, expiresAt);
    return { code, expiresAt };
  }

  function currentPairUrls(): string[] {
    if (!actualPort) return [];
    return remotePairUrls({ scheme, port: actualPort, host: listenHost });
  }

  interface RequestAuth {
    ok: boolean;
    via?: "local" | "device";
    device?: DeviceRecord;
    /** Сырой токен из cookie (для продления срока cookie при активности). */
    deviceToken?: string;
  }

  function readCookie(req: http.IncomingMessage, name: string): string | null {
    const cookie = req.headers.cookie ?? "";
    for (const part of cookie.split(";")) {
      const index = part.indexOf("=");
      if (index < 0) continue;
      if (part.slice(0, index).trim() !== name) continue;
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return part.slice(index + 1).trim();
      }
    }
    return null;
  }

  function bearerToken(req: http.IncomingMessage): string | null {
    const header = req.headers.authorization ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    return match ? match[1].trim() : null;
  }

  function emitEvent(name: string, payload: unknown): void {
    const chunk = `data: ${JSON.stringify({ name, payload })}\n\n`;
    for (const client of sseClients) {
      try {
        client.res.write(chunk);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  // Общий файл сессии проекта мог изменить другой клиент (панель VS Code,
  // JetBrains, Desktop-приложение) — сообщаем UI, чтобы дерево чатов
  // обновилось без переоткрытия проекта.
  const sessionsDir = path.join(dataDir, "sessions");
  try {
    fs.mkdirSync(sessionsDir, { recursive: true });
  } catch {
    /* ignore */
  }
  const pendingSessionKeys = new Set<string>();
  let sessionsChangedTimer: ReturnType<typeof setTimeout> | undefined;
  const flushSessionsChanged = () => {
    sessionsChangedTimer = undefined;
    if (!pendingSessionKeys.size) return;
    let projects: Projects;
    try {
      projects = loadProjects(dataDir);
    } catch {
      pendingSessionKeys.clear();
      return;
    }
    const keys = new Set(pendingSessionKeys);
    pendingSessionKeys.clear();
    for (const folder of projects.folders) {
      let key: string;
      try {
        key = projectKey(folder.path);
      } catch {
        continue;
      }
      if (keys.has(key)) emitEvent(SESSIONS_CHANGED_EVENT, { path: folder.path });
    }
  };
  let sessionsWatcher: fs.FSWatcher | undefined;
  try {
    sessionsWatcher = fs.watch(sessionsDir, (_event, filename) => {
      if (!filename) return;
      const name = filename.toString();
      if (!name.endsWith(".json")) return;
      pendingSessionKeys.add(name.slice(0, -".json".length));
      if (sessionsChangedTimer) clearTimeout(sessionsChangedTimer);
      sessionsChangedTimer = setTimeout(flushSessionsChanged, 120);
      sessionsChangedTimer.unref?.();
    });
    sessionsWatcher.on("error", () => undefined);
  } catch {
    sessionsWatcher = undefined;
  }

  function requireProject(folder: string): string {
    const projects = loadProjects(dataDir);
    if (!projectsContains(projects, folder)) throw new Error("Этот проект не добавлен.");
    return folder;
  }

  function startWorkspace(
    folder: string,
    requireRegistered: boolean,
    reveal: boolean,
    makeActive = true,
  ): Record<string, unknown> {
    let projects = loadProjects(dataDir);
    if (requireRegistered && !projectsContains(projects, folder)) {
      throw new Error("Этот проект не добавлен.");
    }
    const canonical = canonicalProjectFolder(folder);
    if (makeActive) {
      activateProject(projects, canonical, reveal);
    } else if (!projectsContains(projects, canonical)) {
      addProject(projects, canonical, reveal);
    }
    const existing = sidecars.get(canonical);
    if (existing && existing.alive) {
      saveProjects(dataDir, projects);
      return { generation: existing.generation, path: canonical, projects };
    }
    const generation = nextGeneration + 1;
    nextGeneration = generation;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(options.sidecarEnv ?? {}),
      ELECTRON_RUN_AS_NODE: "1",
      HARBOR_WORKSPACE: canonical,
      HARBOR_OUT_DIR: runtimeDir,
      HARBOR_HOST_IDE: "Harbor Desktop",
      HARBOR_LANG: "ru",
      HARBOR_SETTINGS_PATH: path.join(dataDir, "settings.json"),
      HARBOR_SESSION_PATH: sessionPath(dataDir, canonical),
      HARBOR_PI_RUNTIME_DIR: path.join(dataDir, "pi", projectKeyFor(canonical)),
      HARBOR_SCHEDULER_PATH: schedulerFilePath(dataDir),
    };
    const child = spawn(options.nodeBinary ?? process.execPath, [sidecarScript], {
      cwd: runtimeDir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      // Windows: без флага Node создаёт дочернему консольному процессу своё
      // видимое окно терминала.
      windowsHide: true,
    });
    const sidecar: SidecarProcess = {
      child,
      generation,
      requestId: 0,
      alive: true,
      pending: new Map(),
    };
    const rejectPending = (message: string) => {
      for (const [, pending] of sidecar.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error(message));
      }
      sidecar.pending.clear();
    };
    let buffer = "";
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      let index: number;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        try {
          const payload = JSON.parse(line) as Record<string, unknown>;
          if (
            payload &&
            typeof payload === "object" &&
            typeof payload.id === "number" &&
            ("result" in payload || "error" in payload)
          ) {
            const pending = sidecar.pending.get(payload.id);
            if (pending) {
              sidecar.pending.delete(payload.id);
              clearTimeout(pending.timer);
              const err = payload.error as { message?: string } | undefined;
              if (err) pending.reject(new Error(String(err.message || "Ошибка sidecar")));
              else pending.resolve(payload.result);
              continue;
            }
          }
          emitEvent(SIDECAR_EVENT, { generation, payload });
        } catch {
          /* не JSON — игнорируем строку */
        }
      }
    });
    child.stderr.on("data", (chunk: Buffer) => log(`[sidecar ${generation}] ${chunk.toString("utf8").trim()}`));
    child.on("exit", () => {
      sidecar.alive = false;
      rejectPending("Процесс Pi завершился.");
      emitEvent(SIDECAR_EVENT, { generation, exited: true });
    });
    child.on("error", (error) => {
      sidecar.alive = false;
      rejectPending("Процесс Pi недоступен.");
      log(`sidecar ${generation} error: ${error.message}`);
      emitEvent(SIDECAR_EVENT, { generation, exited: true });
    });
    sidecars.set(canonical, sidecar);
    saveProjects(dataDir, projects);
    return { generation, path: canonical, projects };
  }

  function projectKeyFor(folder: string): string {
    return crypto.createHash("sha256").update(folder, "utf8").digest("hex");
  }

  function sidecarRequest(
    sidecar: SidecarProcess,
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!sidecar.alive) {
        reject(new Error("Процесс Pi недоступен."));
        return;
      }
      const id = ++sidecar.requestId;
      const timer = setTimeout(() => {
        sidecar.pending.delete(id);
        reject(new Error("Таймаут ответа от Pi."));
      }, Math.max(1000, timeoutMs));
      timer.unref?.();
      sidecar.pending.set(id, { resolve, reject, timer });
      try {
        sidecar.child.stdin.write(
          `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
        );
      } catch (error) {
        clearTimeout(timer);
        sidecar.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  let schedulerService: SchedulerService | null = null;
  schedulerService = new SchedulerService({
    dataDir,
    getProjects: () => {
      try {
        return loadProjects(dataDir).folders.map((folder) => folder.path);
      } catch {
        return [];
      }
    },
    triggerPrompt: async (task, _run, signal) => {
      if (task.action.type !== "prompt") {
        return { ok: false, error: "Ожидалась задача типа prompt." };
      }
      let folder: string;
      try {
        folder = requireProject(task.projectPath);
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      let workspace: Record<string, unknown>;
      try {
        workspace = startWorkspace(folder, true, false, false);
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      const generation = Number(workspace.generation);
      const sidecar = [...sidecars.values()].find(
        (item) => item.generation === generation && item.alive,
      );
      if (!sidecar) {
        return { ok: false, error: "Не удалось запустить процесс Pi для проекта." };
      }
      const newChat = task.action.chatStrategy === "new-chat" || !task.chatId;
      const timeoutMs = task.timeoutMs ?? 20 * 60_000;
      const onAbort = () => {
        if (!sidecar.alive) return;
        try {
          sidecar.child.stdin.write(
            `${JSON.stringify({
              jsonrpc: "2.0",
              method: "scheduler.abort",
              params: { taskId: task.id },
            })}\n`,
          );
        } catch {
          /* ignore */
        }
      };
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        const raw = await sidecarRequest(
          sidecar,
          "scheduler.turn",
          {
            taskId: task.id,
            taskName: task.name,
            text: task.action.prompt,
            model: task.action.model,
            agentMode: task.action.agentMode,
            reasoningEffort: task.action.reasoningEffort,
            chatId: newChat ? undefined : task.chatId,
            newChat,
          },
          timeoutMs + 30_000,
        );
        const res = (raw && typeof raw === "object" ? raw : {}) as {
          ok?: boolean;
          chatId?: string;
          agentId?: string;
          assistantText?: string;
          error?: string;
        };
        const text =
          typeof res.assistantText === "string" ? res.assistantText.trim() : "";
        return {
          ok: res.ok !== false,
          ...(text ? { summary: text.slice(0, 300), output: text } : {}),
          ...(res.chatId ? { chatId: res.chatId } : {}),
          ...(res.agentId ? { agentId: res.agentId } : {}),
          ...(res.ok === false
            ? { error: String(res.error || "Ошибка выполнения задачи.") }
            : {}),
        };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
    },
    onChange: (payload) => emitEvent("harbor-scheduler", payload),
    log: (line) => log(`[scheduler] ${line}`),
  });
  function requireScheduler(): SchedulerService {
    if (!schedulerService) throw new Error("Планировщик недоступен.");
    return schedulerService;
  }

  async function chooseWorkspace(): Promise<Record<string, unknown> | null> {
    if (!options.pickFolder) throw new Error("Выбор папки недоступен: плагин не передал диалог.");
    const picked = await options.pickFolder();
    if (!picked) return null;
    const folder = canonicalProjectFolder(picked);
    const projects = loadProjects(dataDir);
    const active = projects.active ? sidecars.get(projects.active) : undefined;
    if (active && active.alive) {
      const before = projectsContains(projects, folder);
      activateProject(projects, folder, true);
      saveProjects(dataDir, projects);
      void before;
      return { projects };
    }
    return startWorkspace(folder, false, true);
  }

  function initialWorkspace(): Record<string, unknown> | null {
    if (options.initialProject) {
      try {
        return startWorkspace(options.initialProject, false, true);
      } catch (error) {
        log(`initial project failed: ${(error as Error).message}`);
      }
    }
    const projects = loadProjects(dataDir);
    if (!projects.active) return null;
    return startWorkspace(projects.active, true, false);
  }

  function openTerminal(folder: string, cols: number, rows: number, id: number): void {
    const cwd = canonicalProjectFolder(requireProject(folder));
    const previous = terminals.get(id);
    if (previous) {
      previous.alive = false;
      previous.child.kill();
    }
    const env: NodeJS.ProcessEnv = { ...process.env, TERM: "xterm-256color", COLUMNS: String(cols), LINES: String(rows) };
    let command: string;
    let args: string[];
    if (process.platform === "win32") {
      const systemRoot = process.env.SystemRoot;
      const ps = systemRoot
        ? path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
        : null;
      if (ps && fs.existsSync(ps)) {
        command = ps;
        args = ["-NoLogo"];
      } else {
        command = process.env.COMSPEC || "cmd.exe";
        args = [];
      }
    } else {
      command = process.env.SHELL || "/bin/zsh";
      args = [];
    }
    // Оболочка терминала работает через pipes, своё консольное окно ей не нужно
    // (Windows без windowsHide открывал отдельное видимое окно при открытии вкладки).
    const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const session: TerminalProcess = { child, alive: true };
    const sendOutput = (chunk: Buffer) => {
      emitEvent(TERMINAL_OUTPUT_EVENT, { id, data: chunk.toString("utf8") });
    };
    child.stdout.on("data", sendOutput);
    child.stderr.on("data", sendOutput);
    const finish = () => {
      if (!session.alive) return;
      session.alive = false;
      if (terminals.get(id) === session) terminals.delete(id);
      emitEvent(TERMINAL_EXIT_EVENT, { id });
    };
    child.on("exit", finish);
    child.on("error", finish);
    child.stdin.on("error", () => undefined);
    terminals.set(id, session);
  }

  async function handleRpc(
    cmd: string,
    args: Record<string, unknown>,
    auth: RequestAuth,
  ): Promise<unknown> {
    switch (cmd) {
      case "get_projects":
        return loadProjects(dataDir);
      case "load_dock_state":
        return loadDockState(dataDir);
      case "save_dock_state": {
        saveDockState(dataDir, args.sessions);
        return null;
      }
      case "initial_workspace":
        return initialWorkspace();
      case "choose_workspace":
        return chooseWorkspace();
      case "select_project":
        return startWorkspace(String(args.path ?? ""), true, true);
      case "set_project_expanded": {
        const projects = loadProjects(dataDir);
        const entry = projects.folders.find((f) => f.path === String(args.path ?? ""));
        if (!entry) throw new Error("Этот проект не добавлен.");
        entry.expanded = Boolean(args.expanded);
        saveProjects(dataDir, projects);
        return null;
      }
      case "set_project_color": {
        const projects = loadProjects(dataDir);
        setProjectColor(projects, String(args.path ?? ""), String(args.color ?? ""));
        saveProjects(dataDir, projects);
        return null;
      }
      case "remove_project": {
        const projects = loadProjects(dataDir);
        const folder = String(args.path ?? "");
        removeProject(projects, folder);
        const sidecar = sidecars.get(folder);
        sidecars.delete(folder);
        if (sidecar) {
          sidecar.alive = false;
          for (const [, pending] of sidecar.pending) {
            clearTimeout(pending.timer);
            pending.reject(new Error("Проект убран из списка."));
          }
          sidecar.pending.clear();
          sidecar.child.kill();
        }
        saveProjects(dataDir, projects);
        return projects;
      }
      case "move_project": {
        const projects = loadProjects(dataDir);
        moveProject(projects, String(args.path ?? ""), Number(args.index ?? 0));
        saveProjects(dataDir, projects);
        return null;
      }
      case "project_chats": {
        const folder = String(args.path ?? "");
        if (!projectsContains(loadProjects(dataDir), folder)) {
          throw new Error("Этот проект не добавлен.");
        }
        return savedChats(dataDir, folder);
      }
      case "panel_message": {
        const generation = Number(args.generation);
        const message = args.message as Record<string, unknown> | undefined;
        if (!message || typeof message.type !== "string") {
          throw new Error("Неизвестный формат сообщения панели.");
        }
        let found: SidecarProcess | undefined;
        for (const sidecar of sidecars.values()) {
          if (sidecar.generation === generation && sidecar.alive) {
            found = sidecar;
            break;
          }
        }
        if (!found) throw new Error("Процесс Pi для проекта недоступен.");
        found.requestId += 1;
        const rpc = {
          jsonrpc: "2.0",
          id: found.requestId,
          method: args.reveal === true ? "webview.reveal" : "webview.handle",
          params: message,
        };
        found.child.stdin.write(`${JSON.stringify(rpc)}\n`);
        return null;
      }
      case "browser_proxy": {
        const folder = canonicalProjectFolder(requireProject(String(args.path ?? "")));
        const sidecar = sidecars.get(folder);
        if (!sidecar || !sidecar.alive) throw new Error("Процесс Pi для проекта недоступен.");
        return sidecarRequest(
          sidecar,
          "browser.proxy",
          { url: String(args.url ?? "") },
          15_000,
        );
      }
      case "open_external": {
        const raw = String(args.url ?? "");
        let parsed: URL;
        try {
          parsed = new URL(raw);
        } catch {
          throw new Error("Некорректная ссылка.");
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          throw new Error("Поддерживаются ссылки HTTP и HTTPS.");
        }
        if (options.openExternal) {
          options.openExternal(parsed.toString());
        } else {
          openExternalDefault(parsed.toString());
        }
        return null;
      }
      case "open_artifact": {
        const raw = String(args.path ?? "").trim();
        if (!raw) throw new Error("Не указан путь к артефакту.");
        if (!path.isAbsolute(raw)) throw new Error("Некорректный путь к артефакту.");
        const file = raw;
        if (!/\.html?$/i.test(file)) {
          throw new Error("В браузере открываются только HTML-артефакты.");
        }
        if (!fs.existsSync(file)) throw new Error("Файл артефакта не найден.");
        const url = pathToFileURL(file).toString();
        if (options.openExternal) {
          options.openExternal(url);
        } else {
          openExternalDefault(url);
        }
        return null;
      }
      case "terminal_open": {
        if (!projectsContains(loadProjects(dataDir), String(args.path ?? ""))) {
          throw new Error("Этот проект не добавлен.");
        }
        openTerminal(String(args.path), Number(args.cols) || 80, Number(args.rows) || 24, Number(args.id));
        return null;
      }
      case "terminal_write": {
        const id = Number(args.id);
        const session = terminals.get(id);
        if (!session || !session.alive) throw new Error("Терминал не открыт.");
        const data = String(args.data ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        session.child.stdin.write(data);
        return null;
      }
      case "terminal_resize":
        return null;
      case "terminal_close": {
        const id = Number(args.id);
        const session = terminals.get(id);
        if (session) {
          session.alive = false;
          terminals.delete(id);
          session.child.kill();
        }
        return null;
      }
      case "project_changes": {
        const folder = requireProject(String(args.path ?? ""));
        return collectChanges(folder);
      }
      case "chat_changed_files": {
        const folder = requireProject(String(args.path ?? ""));
        return chatChangedFiles(sessionPath(dataDir, folder), folder);
      }
      case "file_diff": {
        const folder = requireProject(String(args.path ?? ""));
        return readFileDiff(folder, String(args.file ?? ""));
      }
      case "write_file_content": {
        const folder = requireProject(String(args.path ?? ""));
        writeFileContent(
          folder,
          String(args.file ?? ""),
          String(args.content ?? ""),
          String(args.expected ?? ""),
          Boolean(args.removeIfEmpty),
        );
        return null;
      }
      case "project_files": {
        const folder = canonicalProjectFolder(requireProject(String(args.path ?? "")));
        return collectProjectFiles(folder);
      }
      case "read_project_file": {
        const folder = requireProject(String(args.path ?? ""));
        return readProjectFile(folder, String(args.file ?? ""));
      }
      case "scheduler_state":
        return requireScheduler().getState();
      case "scheduler_describe":
        return requireScheduler().describe(args);
      case "scheduler_save_task":
        return requireScheduler().saveTask(
          (args.task as Record<string, unknown>) ?? args,
        );
      case "scheduler_delete_task":
        return requireScheduler().deleteTask(String(args.id ?? ""));
      case "scheduler_set_enabled":
        return requireScheduler().setEnabled(
          String(args.id ?? ""),
          args.enabled === true,
        );
      case "scheduler_run_now":
        return requireScheduler().runNow(String(args.id ?? ""));
      case "scheduler_stop_run":
        return requireScheduler().stopRun(String(args.runId ?? ""));
      case "remote_info": {
        const pairUrls = currentPairUrls();
        return {
          host: listenHost,
          port: actualPort,
          scheme,
          tls: Boolean(tlsOptions),
          loopbackOnly: isLoopbackAddress(hostWithoutPort(listenHost)),
          allowedHosts: allowedHosts ?? [],
          pairUrls,
          devices: deviceStore.list().length,
        };
      }
      case "remote_pair_create": {
        const { code, expiresAt } = createPairingCode();
        const pairUrls = currentPairUrls();
        log(`pairing code created (expires ${new Date(expiresAt).toISOString()})`);
        return {
          code: formatPairCode(code),
          expiresAt: new Date(expiresAt).toISOString(),
          pairUrls,
          loopbackOnly: pairUrls.length === 0,
        };
      }
      case "remote_devices_list":
        return deviceStore.list().map((device) => ({
          ...device,
          current: auth.device?.id === device.id,
        }));
      case "remote_device_revoke": {
        const id = String(args.id ?? "").trim();
        if (!id) throw new Error("Не указан идентификатор устройства.");
        if (!disconnectDevice(id)) throw new Error("Устройство не найдено.");
        return true;
      }
      default:
        throw new Error(`Неизвестная команда: ${cmd}`);
    }
  }

  function openExternalDefault(url: string): void {
    if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "win32") {
      spawn("cmd", ["/C", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  }

  /**
   * Авторизация запроса:
   *  - токен сопряжённого устройства (cookie harbor_device_token или Bearer) —
   *    с любого адреса;
   *  - локальный токен из URL/cookie — только с локальной петли (если не
   *    разрешено явно опцией allowLocalTokenOverNetwork).
   */
  function authorize(req: http.IncomingMessage, url: URL): RequestAuth {
    const cookieDeviceToken = readCookie(req, DEVICE_COOKIE_NAME);
    const deviceToken = cookieDeviceToken ?? bearerToken(req);
    if (deviceToken) {
      const device = deviceStore.findByToken(deviceToken);
      if (device) {
        return {
          ok: true,
          via: "device",
          device,
          ...(cookieDeviceToken ? { deviceToken: cookieDeviceToken } : {}),
        };
      }
    }
    const queryToken = url.searchParams.get("token");
    const cookieToken = readCookie(req, "harbor_desktop_token");
    const localToken = queryToken ?? cookieToken;
    if (localToken && safeEqual(localToken, token)) {
      if (options.allowLocalTokenOverNetwork || isLoopbackAddress(req.socket.remoteAddress)) {
        return { ok: true, via: "local" };
      }
    }
    return { ok: false };
  }

  function deviceCookieHeader(deviceToken: string): string {
    const parts = [
      `${DEVICE_COOKIE_NAME}=${encodeURIComponent(deviceToken)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Strict",
      "Max-Age=2592000",
    ];
    if (scheme === "https") parts.push("Secure");
    return parts.join("; ");
  }

  function localCookieHeader(): string {
    const parts = [
      `harbor_desktop_token=${encodeURIComponent(token)}`,
      "Path=/",
      "SameSite=Strict",
    ];
    if (scheme === "https") parts.push("Secure");
    return parts.join("; ");
  }

  function applySecurityHeaders(res: http.ServerResponse): void {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-frame-options", "SAMEORIGIN");
  }

  function escapeHtml(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** Название устройства по умолчанию, если пользователь не ввёл своё. */
  function defaultDeviceName(req: http.IncomingMessage): string {
    const ua = String(req.headers["user-agent"] ?? "");
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/iPad/i.test(ua)) return "iPad";
    if (/Android/i.test(ua)) return "Android";
    if (/Windows/i.test(ua)) return "Windows";
    if (/Macintosh|Mac OS X/i.test(ua)) return "Mac";
    if (/Linux/i.test(ua)) return "Linux";
    return "Телефон";
  }

  /** Мобильная страница ввода кода сопряжения (без внешних ресурсов). */
  function renderPairPage(
    prefillCode: string,
    errorMessage: string,
    prefillName = "",
    auto = false,
  ): string {
    const code = escapeHtml(prefillCode);
    const name = escapeHtml(prefillName.slice(0, 64));
    const error = errorMessage ? `<p class="error" role="alert">${escapeHtml(errorMessage)}</p>` : "";
    // Автоподключение после сканирования QR: форма отправляется скриптом
    // (краулеры превью ссылок обычно не исполняют JS и код не «сжигают»).
    const autoScript =
      auto && prefillCode.length === PAIR_CODE_LENGTH
        ? `<script>
(function () {
  var form = document.getElementById("pairForm");
  if (form) { try { form.submit(); } catch (e) {} }
})();
</script>`
        : "";
    return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harbor — сопряжение устройства</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 24px 16px; font: 16px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; display: flex; justify-content: center; }
  main { width: 100%; max-width: 420px; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  p { margin: 0 0 16px; opacity: 0.8; }
  label { display: block; font-size: 14px; margin: 14px 0 6px; }
  input { box-sizing: border-box; width: 100%; padding: 14px; font-size: 20px; border-radius: 10px; border: 1px solid #8886; background: transparent; color: inherit; }
  input[name="code"] { letter-spacing: 2px; text-transform: uppercase; font-family: ui-monospace, monospace; }
  button { margin-top: 20px; width: 100%; padding: 14px; font-size: 17px; border: 0; border-radius: 10px; background: #2563eb; color: #fff; }
  .error { color: #dc2626; }
</style>
</head>
<body>
<main>
  <h1>Сопряжение устройства</h1>
  <p>Введите код из Harbor Desktop (команда <code>harbor pair</code> или настройки на компьютере).</p>
  ${error}
  <form id="pairForm" method="post" action="/pair" autocomplete="off">
    <label for="code">Код</label>
    <input id="code" name="code" value="${code}" placeholder="ABCD-EFGH" autocapitalize="characters" spellcheck="false" required>
    <label for="name">Название устройства</label>
    <input id="name" name="name" value="${name}" placeholder="Телефон" maxlength="64">
    <button type="submit">Подключиться</button>
  </form>
</main>
${autoScript}
</body>
</html>`;
  }

  function sendHtml(res: http.ServerResponse, status: number, html: string, extra?: Record<string, string>): void {
    const headers: Record<string, string> = {
      "content-type": MIME[".html"],
      "cache-control": "no-store",
      ...(extra ?? {}),
    };
    res.writeHead(status, headers);
    res.end(html);
  }

  function redirect(res: http.ServerResponse, location: string, extra?: Record<string, string>): void {
    res.writeHead(303, { location, "cache-control": "no-store", ...(extra ?? {}) });
    res.end();
  }

  function clientKey(req: http.IncomingMessage): string {
    return req.socket.remoteAddress || "unknown";
  }

  async function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > limit) throw new Error("Слишком большой запрос.");
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  /** Сопряжение по одноразовому коду: выдаёт cookie устройства. */
  async function handlePair(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    if (req.method === "GET") {
      const prefill = normalizePairCode(url.searchParams.get("code") ?? "").slice(0, PAIR_CODE_LENGTH);
      const prefillName = url.searchParams.get("name") ?? "";
      const auto = url.searchParams.get("auto") === "1";
      sendHtml(res, 200, renderPairPage(prefill, "", prefillName, auto));
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "GET, POST" }).end("Method not allowed");
      return;
    }
    // /pair не требует авторизации (защита — одноразовый код + лимит попыток).
    // Android-сканеры и встроенные браузеры нередко шлют Origin: null —
    // такой запрос пропускаем, а вот чужой Origin по-прежнему отклоняем.
    const originHeader = req.headers.origin;
    const originAllowed =
      !originHeader ||
      originHeader === "null" ||
      isAllowedOrigin(originHeader, req.headers.host, hostCheckOptions);
    if (!originAllowed) {
      log(
        `rejected cross-origin /pair request: origin=${String(originHeader ?? "")} host=${String(req.headers.host ?? "")}` +
          " (для туннеля/прокси добавьте имя из Origin в --allow-host)",
      );
      sendHtml(res, 403, renderPairPage("", "Запрос с другого сайта отклонён."));
      return;
    }
    const key = clientKey(req);
    const blockedUntil = pairLimiter.blockedUntil(key);
    if (blockedUntil) {
      const retry = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 1000));
      res.writeHead(429, { "retry-after": String(retry), "content-type": MIME[".html"] });
      res.end(
        renderPairPage("", `Слишком много попыток. Повторите через ${Math.ceil(retry / 60)} мин.`),
      );
      return;
    }
    const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
    const wantsJson =
      contentType.includes("application/json") || String(req.headers.accept ?? "").includes("application/json");
    let codeRaw = "";
    let name = "";
    try {
      const raw = await readBody(req, 16 * 1024);
      if (contentType.includes("application/json")) {
        const parsed = JSON.parse(raw || "{}") as { code?: unknown; name?: unknown };
        codeRaw = String(parsed.code ?? "");
        name = String(parsed.name ?? "");
      } else {
        const params = new URLSearchParams(raw);
        codeRaw = params.get("code") ?? "";
        name = params.get("name") ?? "";
      }
    } catch {
      pairLimiter.fail(key);
      if (wantsJson) {
        res.writeHead(400, { "content-type": MIME[".json"], "cache-control": "no-store" });
        res.end(JSON.stringify({ ok: false, error: "Некорректный запрос." }));
      } else {
        sendHtml(res, 400, renderPairPage("", "Некорректный запрос."));
      }
      return;
    }
    const code = normalizePairCode(codeRaw);
    const expiresAt = pairingCodes.get(code);
    const expired = expiresAt !== undefined && expiresAt <= Date.now();
    if (expired) pairingCodes.delete(code);
    const valid = code.length === PAIR_CODE_LENGTH && expiresAt !== undefined && !expired;
    if (!valid) {
      pairLimiter.fail(key);
      const reason =
        expired || expiresAt !== undefined
          ? "Код истёк — создайте новый на компьютере: harbor pair."
          : "Код не подходит или уже использован.";
      if (wantsJson) {
        res.writeHead(401, { "content-type": MIME[".json"], "cache-control": "no-store" });
        res.end(JSON.stringify({ ok: false, error: reason }));
      } else {
        sendHtml(
          res,
          401,
          renderPairPage(normalizePairCode(codeRaw).slice(0, PAIR_CODE_LENGTH), reason, name),
        );
      }
      return;
    }
    pairLimiter.reset(key);
    pairingCodes.delete(code);
    const label = name.trim() || defaultDeviceName(req);
    const { device, token: deviceToken } = deviceStore.create(label, clientKey(req));
    log(`paired device ${device.id} (${device.name}) from ${clientKey(req)}`);
    const cookie = deviceCookieHeader(deviceToken);
    if (wantsJson) {
      res.writeHead(200, {
        "content-type": MIME[".json"],
        "cache-control": "no-store",
        "set-cookie": cookie,
      });
      res.end(JSON.stringify({ ok: true, device }));
    } else {
      redirect(res, "/", { "set-cookie": cookie });
    }
  }

  function disconnectDevice(id: string): boolean {
    const removed = deviceStore.revoke(id);
    if (!removed) return false;
    for (const client of sseClients) {
      if (client.deviceId !== id) continue;
      sseClients.delete(client);
      try {
        client.res.end();
      } catch {
        /* ignore */
      }
    }
    return true;
  }

  function serveStatic(res: http.ServerResponse, urlPath: string): void {
    const relative = urlPath === "/" || urlPath === "" ? "index.html" : urlPath.replace(/^\/+/, "");
    const safe = path.normalize(relative).replace(/^([.]{2}[/\\])+/, "");
    const file = path.join(staticDir, safe);
    if (!file.startsWith(path.resolve(staticDir))) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    let content: Buffer;
    try {
      content = fs.readFileSync(file);
    } catch {
      res.writeHead(404).end("Not found");
      return;
    }
    const ext = path.extname(file).toLowerCase();
    if (ext === ".html" || relative === "index.html") {
      const html = content
        .toString("utf8")
        .replace("<head>", `<head>\n${WEB_SHIM_SCRIPT}`);
      res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store" });
      res.end(html);
      return;
    }
    res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
    res.end(content);
  }

  const requestHandler = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    void (async () => {
      try {
        applySecurityHeaders(res);
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const hostHeader = req.headers.host;
        if (hostHeader && !isAllowedRequestHost(hostHeader, hostCheckOptions)) {
          sendHtml(res, 403, "<h1>403</h1><p>Недопустимый адрес хоста.</p>");
          return;
        }
        if (url.pathname === "/pair") {
          await handlePair(req, res, url);
          return;
        }
        const auth = authorize(req, url);
        if (!auth.ok) {
          const remotePeer = !isLoopbackAddress(req.socket.remoteAddress);
          const hint = remotePeer
            ? '<p>Откройте <a href="/pair">страницу сопряжения</a> и введите код с компьютера.</p>'
            : "<p>Откройте Harbor Desktop по ссылке из плагина.</p>";
          res.writeHead(403, { "content-type": MIME[".html"], "cache-control": "no-store" });
          res.end(`<h1>403</h1>${hint}`);
          return;
        }
        if (req.method === "POST" && !isAllowedOrigin(req.headers.origin, hostHeader, hostCheckOptions)) {
          log(
            `rejected cross-origin ${url.pathname} request: origin=${String(req.headers.origin ?? "")} host=${String(hostHeader ?? "")}` +
              " (для туннеля/прокси добавьте имя из Origin в --allow-host)",
          );
          res.writeHead(403, { "content-type": MIME[".json"], "cache-control": "no-store" });
          res.end(JSON.stringify({ ok: false, error: "Запрос с другого сайта отклонён." }));
          return;
        }
        // Пока устройство активно, срок жизни его cookie продлевается (30 дней).
        if (auth.via === "device" && auth.deviceToken) {
          res.setHeader("Set-Cookie", deviceCookieHeader(auth.deviceToken));
        }
        if (req.method === "GET" && url.pathname === "/events") {
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache",
            connection: "keep-alive",
          });
          res.write(": connected\n\n");
          const client: SseClient = { res, deviceId: auth.device?.id };
          sseClients.add(client);
          req.on("close", () => sseClients.delete(client));
          return;
        }
        if (req.method === "POST" && url.pathname.startsWith("/rpc/")) {
          const cmd = decodeURIComponent(url.pathname.slice("/rpc/".length));
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += (chunk as Buffer).length;
            if (size > 64 * 1024 * 1024) throw new Error("Слишком большой запрос.");
            chunks.push(chunk as Buffer);
          }
          let args: Record<string, unknown> = {};
          const raw = Buffer.concat(chunks).toString("utf8").trim();
          if (raw) args = JSON.parse(raw) as Record<string, unknown>;
          const result = await handleRpc(cmd, args, auth);
          res.writeHead(200, { "content-type": MIME[".json"], "cache-control": "no-store" });
          res.end(JSON.stringify({ ok: true, result: result === undefined ? null : result }));
          return;
        }
        if (req.method === "GET") {
          if (auth.via === "local" && url.searchParams.get("token") && safeEqual(url.searchParams.get("token") || "", token)) {
            res.setHeader("Set-Cookie", localCookieHeader());
          }
          serveStatic(res, url.pathname);
          return;
        }
        res.writeHead(405).end("Method not allowed");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (req.method === "POST") {
          res.writeHead(200, { "content-type": MIME[".json"], "cache-control": "no-store" });
          res.end(JSON.stringify({ ok: false, error: message }));
        } else {
          res.writeHead(500).end(message);
        }
      }
    })();
  };

  const server: http.Server = tlsOptions
    ? https.createServer({ key: tlsOptions.key, cert: tlsOptions.cert }, requestHandler)
    : http.createServer(requestHandler);

  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port && options.port > 0 ? options.port : 0, listenHost, () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("Не удалось определить порт сервера."));
    });
  });
  actualPort = port;

  const keepAlive = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.res.write(": ping\n\n");
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20_000);
  keepAlive.unref?.();

  const urlHost = isWildcardHost(listenHost) ? "127.0.0.1" : hostWithoutPort(listenHost);
  const urlAuthority =
    urlHost.includes(":") && !urlHost.startsWith("[") ? `[${urlHost}]` : urlHost;
  const url = `${scheme}://${urlAuthority}:${port}/?token=${token}`;
  const pairUrls = currentPairUrls();
  if (pairUrls.length > 0) {
    log(`remote access: ${pairUrls.join(", ")} (${scheme.toUpperCase()}, pairing required)`);
  }
  if (!isLoopbackAddress(urlHost) && !tlsOptions) {
    log("warning: server is reachable over the network without TLS — use --tls-cert/--tls-key or a tunnel");
  }
  schedulerService.start();

  async function close(): Promise<void> {
    schedulerService?.stop();
    clearInterval(keepAlive);
    if (sessionsChangedTimer) clearTimeout(sessionsChangedTimer);
    try {
      sessionsWatcher?.close();
    } catch {
      /* ignore */
    }
    for (const client of sseClients) {
      try {
        client.res.end();
      } catch {
        /* ignore */
      }
    }
    sseClients.clear();
    for (const sidecar of sidecars.values()) {
      sidecar.alive = false;
      for (const [, pending] of sidecar.pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error("Сервер закрывается."));
      }
      sidecar.pending.clear();
      try {
        sidecar.child.kill();
      } catch {
        /* ignore */
      }
    }
    sidecars.clear();
    for (const terminal of terminals.values()) {
      terminal.alive = false;
      try {
        terminal.child.kill();
      } catch {
        /* ignore */
      }
    }
    terminals.clear();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  return { url, port, host: listenHost, pairUrls, close };
}
