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
import * as os from "os";
import * as path from "path";
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from "child_process";
import {
  activateProject,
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
  /** Фиксированный порт на 127.0.0.1 (`--port`); 0 или не задан — случайный свободный. */
  port?: number;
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
  close(): Promise<void>;
}

interface SidecarProcess {
  child: ChildProcessWithoutNullStreams;
  generation: number;
  requestId: number;
  alive: boolean;
}

interface TerminalProcess {
  child: ChildProcessWithoutNullStreams;
  alive: boolean;
}

interface SseClient {
  res: http.ServerResponse;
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
  ): Record<string, unknown> {
    let projects = loadProjects(dataDir);
    if (requireRegistered && !projectsContains(projects, folder)) {
      throw new Error("Этот проект не добавлен.");
    }
    const canonical = canonicalProjectFolder(folder);
    activateProject(projects, canonical, reveal);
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
    };
    const child = spawn(options.nodeBinary ?? process.execPath, [sidecarScript], {
      cwd: runtimeDir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      // Windows: без флага Node создаёт дочернему консольному процессу своё
      // видимое окно терминала.
      windowsHide: true,
    });
    const sidecar: SidecarProcess = { child, generation, requestId: 0, alive: true };
    let buffer = "";
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      let index: number;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        try {
          const payload = JSON.parse(line) as unknown;
          emitEvent(SIDECAR_EVENT, { generation, payload });
        } catch {
          /* не JSON — игнорируем строку */
        }
      }
    });
    child.stderr.on("data", (chunk: Buffer) => log(`[sidecar ${generation}] ${chunk.toString("utf8").trim()}`));
    child.on("exit", () => {
      sidecar.alive = false;
      emitEvent(SIDECAR_EVENT, { generation, exited: true });
    });
    child.on("error", (error) => {
      sidecar.alive = false;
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

  async function handleRpc(cmd: string, args: Record<string, unknown>): Promise<unknown> {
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

  function isAuthorized(req: http.IncomingMessage, url: URL): boolean {
    if (url.searchParams.get("token") === token) return true;
    const cookie = req.headers.cookie ?? "";
    for (const part of cookie.split(";")) {
      const [name, value] = part.trim().split("=");
      if (name === "harbor_desktop_token" && value && decodeURIComponent(value) === token) return true;
    }
    return false;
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

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (!isAuthorized(req, url)) {
          res.writeHead(403, { "content-type": "text/html; charset=utf-8" });
          res.end("<h1>403</h1><p>Откройте Harbor Desktop по ссылке из плагина.</p>");
          return;
        }
        if (req.method === "GET" && url.pathname === "/events") {
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache",
            connection: "keep-alive",
          });
          res.write(": connected\n\n");
          const client: SseClient = { res };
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
          const result = await handleRpc(cmd, args);
          res.writeHead(200, { "content-type": MIME[".json"] });
          res.end(JSON.stringify({ ok: true, result: result === undefined ? null : result }));
          return;
        }
        if (req.method === "GET") {
          if (url.searchParams.get("token") === token) {
            res.setHeader(
              "Set-Cookie",
              `harbor_desktop_token=${encodeURIComponent(token)}; Path=/; SameSite=Strict`,
            );
          }
          serveStatic(res, url.pathname);
          return;
        }
        res.writeHead(405).end("Method not allowed");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (req.method === "POST") {
          res.writeHead(200, { "content-type": MIME[".json"] });
          res.end(JSON.stringify({ ok: false, error: message }));
        } else {
          res.writeHead(500).end(message);
        }
      }
    })();
  });

  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port && options.port > 0 ? options.port : 0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("Не удалось определить порт сервера."));
    });
  });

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

  const url = `http://127.0.0.1:${port}/?token=${token}`;

  async function close(): Promise<void> {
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

  return { url, port, close };
}
