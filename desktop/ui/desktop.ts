// Harbor Desktop — оболочка Tauri-приложения: шапка, дерево проектов, чаты.
//
// Исходник — TypeScript. В `dist/desktop.js` его собирает esbuild
// (desktop/prepare.mjs, format iife), типы проверяет
// `tsc --noEmit -p desktop/tsconfig.json`. Общая панель (media/panel.js)
// работает здесь через адаптер window.acquireVsCodeApi — один экран на всё
// приложение, поэтому состояние панели живёт в panelState.
//
// Оболочка импортирует только собственные модули `desktop/ui/*` (diffViewer):
// esbuild собирает их вместе с desktop.ts в один IIFE-бандл. Типы ниже —
// глобальные и дополняют lib.dom (Window).

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import hljs from "highlight.js/lib/common";
import {
  computeLineDiff,
  renderFileDiff,
  textWithRevertedHunks,
  type DiffAnnotationNote,
  type DiffHunk,
  type DiffViewMode,
  type FileDiffPayload,
} from "./diffViewer";
import { looksLikeDiagramPath, renderDiagramView } from "./diagramView";
import { initSchedulerUi } from "./scheduler";

// ---- Tauri bridge --------------------------------------------------------

type TauriCore = {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
};

type TauriEventApi = {
  listen<T = unknown>(name: string, handler: (event: { payload: T }) => void): Promise<void>;
};

type TauriWindow = {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
};

type TauriWindowApi = {
  getCurrentWindow(): TauriWindow;
};

declare global {
  interface Window {
    __TAURI__: { core: TauriCore; event: TauriEventApi; window: TauriWindowApi };
    /** Общий бандл панели берёт адаптер отсюда (в VS Code это vscode API). */
    acquireVsCodeApi: () => DesktopVsCodeApi;
  }
}

// ---- Данные проекта ------------------------------------------------------

type ProjectFolder = { path: string; expanded: boolean; color?: string };

/** Палитра цветов папок; тот же список зашит в `desktop/src-tauri/src/projects.rs`. */
const FOLDER_COLORS = [
  "#d9534f",
  "#e0862f",
  "#3f9e5b",
  "#2f8f83",
  "#3b82c4",
  "#7a5fc7",
  "#c05a9a",
  "#8a7a5f",
];

const FOLDER_COLOR_LABELS: Record<string, string> = {
  "#d9534f": "Красный",
  "#e0862f": "Оранжевый",
  "#3f9e5b": "Зелёный",
  "#2f8f83": "Бирюзовый",
  "#3b82c4": "Синий",
  "#7a5fc7": "Фиолетовый",
  "#c05a9a": "Розовый",
  "#8a7a5f": "Серый",
};

type ProjectsSnapshot = { folders: ProjectFolder[] };

type ProjectChat = {
  id: string;
  name?: string;
  preview?: string;
  pinned?: boolean;
  runState?: string;
  runMode?: string;
  model?: string;
  mode?: string;
  ts?: number;
  time?: string;
  diffAdded?: number;
  diffRemoved?: number;
  /** Папка проекта (worktree-папка, если чат в отдельной ветке). */
  folder?: string;
  /** В чате ещё нет сообщений. */
  empty?: boolean;
};

type WorkspaceInfo = {
  generation: number | null;
  path: string;
  projects: ProjectsSnapshot;
};

/** Сообщение host → webview; непрочитанные поля уходят в панель как есть. */
type HostMessage = {
  type: string;
  agentId?: string;
  modes?: unknown;
  agents?: ProjectChat[];
  [key: string]: unknown;
};

/** Сообщение webview → host (панель → sidecar). */
type PanelMessage = {
  type: string;
  url?: string;
  agentId?: string;
  [key: string]: unknown;
};

type PanelState = {
  agentsRailOpen: boolean;
};

type DesktopVsCodeApi = {
  postMessage(message: PanelMessage): void;
  getState(): PanelState;
  setState(value: PanelState): void;
};

// ---- События sidecar -----------------------------------------------------

type SidecarCall = {
  method: string;
  params: Record<string, unknown>;
  error?: { message: string };
  result?: { ok?: boolean; error?: string };
};

type SidecarEvent = {
  generation: number;
  exited?: boolean;
  payload: SidecarCall;
};

type ToolApprovalRequest = {
  requestId: string;
  toolName: string;
  preview: string;
};

type QueuedApproval = ToolApprovalRequest & { generation: number };

/** Вывод встроенного терминала (событие desktop-terminal-output). */
type TerminalOutputEvent = { id: number; data: string };

/** Оболочка терминала завершилась (событие desktop-terminal-exit). */
type TerminalExitEvent = { id: number };

/** Изменённый файл проекта (ответ Rust-команды project_changes). */
type ProjectChangeFile = {
  path: string;
  status?: string;
  added: number;
  removed: number;
};

type ChangesScope = "chat" | "project";

/** Узел дерева файлов вкладки «Открыть файл»: подкаталоги и файлы этого уровня. */
type FileTreeDir = { dirs: Map<string, FileTreeDir>; files: string[] };

type TabKind = "overview" | "browser" | "terminal" | "changes" | "git" | "file";

type BrowserHistory = { entries: string[]; index: number };

/** Замечание к элементу страницы во вкладке «Браузер». */
type BrowserNote = {
  id: number;
  selector: string;
  tag: string;
  text: string;
  comment: string;
};

/** Замечание к выделенным строкам diff в просмотрщике изменённых файлов. */
type DiffNote = DiffAnnotationNote & { id: number };

/** Состояние вкладки правой панели для сохранения на диск. */
type SavedDockTab =
  | { kind: "overview" }
  | { kind: "file"; title: string; filePath?: string; fileMode?: "text" | "diff" }
  | { kind: "changes"; scope: ChangesScope; selectedPath?: string }
  | { kind: "git" }
  | { kind: "terminal"; title: string }
  | { kind: "browser"; title: string; history: BrowserHistory; url?: string };

/** Состояние правой панели одной сессии (проект + чат). */
type SavedDockSession = {
  tabs: SavedDockTab[];
  active: number | null;
  lastKind: TabKind | null;
  open: boolean;
};

/** Живые вкладки правой панели одной сессии; терминалы и iframe остаются в DOM. */
type SessionDock = {
  tabs: DockTab[];
  activeTabId: number | null;
  lastDockKind: TabKind | null;
  launcherOpen: boolean;
};

/** Текст файла проекта (ответ Rust-команды read_project_file). */
type ProjectFileText = {
  text: string;
  binary: boolean;
  truncated: boolean;
  size: number;
};

/** Открытая вкладка панели справа. */
type DockTab = {
  id: number;
  kind: TabKind;
  title: string;
  /** Ключ сессии (проект + чат), которой принадлежит вкладка. */
  sessionKey: string;
  /** Область и выбранный файл вкладки «Изменения» (свои у каждой сессии). */
  changesScope?: ChangesScope;
  changesSelectedPath?: string | null;
  /** Содержимое общей панели «Изменения» перетёрто другой сессией — перечитать. */
  changesStale?: boolean;
  item: HTMLElement;
  button: HTMLButtonElement;
  label: HTMLElement;
  pane: HTMLElement;
  terminal?: Terminal;
  terminalFit?: FitAddon;
  terminalBody?: HTMLElement;
  terminalProject?: HTMLElement;
  terminalId?: number | null;
  terminalRunning?: boolean;
  browserHistory?: BrowserHistory;
  browserFrame?: HTMLIFrameElement;
  browserInput?: HTMLInputElement;
  /** Исходный адрес страницы (iframe при этом может грузить прокси-URL). */
  browserOriginalUrl?: string;
  /** Origin прокси-аннотатора для текущей страницы; null — прокси недоступен. */
  browserProxyOrigin?: string | null;
  /** Исходный origin страницы, открытой через прокси. */
  browserTargetOrigin?: string | null;
  /** Включён режим выбора элементов для комментариев. */
  browserAnnotate?: boolean;
  /** Замечания к элементам текущей страницы. */
  browserNotes?: BrowserNote[];
  /** Счётчик загрузок — отсекает устаревшие ответы browser_proxy. */
  browserLoadToken?: number;
  /** Снятие слушателей вкладки при закрытии. */
  browserCleanup?: () => void;
  allFiles?: string[];
  listToken?: number;
  contentToken?: number;
  filePath?: string;
  /** Изменённые файлы проекта (project_changes) по пути — для подсветки в дереве. */
  fileChanges?: Map<string, ProjectChangeFile>;
  /** Раскрытые каталоги вкладки (полный префикс пути). */
  fileExpanded?: Set<string>;
  /** Пользователь сам переключал каталоги — авто-раскрытие больше не управляет деревом. */
  fileManual?: boolean;
  /** Режим просмотра открытого файла: текст или diff для изменённых файлов. */
  fileMode?: "text" | "diff";
  /** Переключатель «Текст / Изменения» в шапке вкладки. */
  fileModeSwitch?: HTMLElement;
  /** Кэш открытого файла: путь, текст и diff относительно HEAD. */
  fileDocPath?: string;
  fileText?: ProjectFileText;
  fileDiff?: FileDiffPayload;
  fileList?: HTMLElement;
  fileSearch?: HTMLInputElement;
  fileViewer?: HTMLElement;
  fileHeadTitle?: HTMLElement;
  /** Замечания к строкам diff (вкладка «Файлы» и «Изменения»). */
  diffNotes?: DiffNote[];
  /** Перерисовать панель замечаний diff у вкладки «Файлы». */
  diffNotesRender?: () => void;
  overviewBody?: HTMLElement;
  overviewToken?: number;
};

// ---- Состояние оболочки --------------------------------------------------

type ProjectTransition = {
  workspace: WorkspaceInfo;
  action?: PanelMessage;
  messages: HostMessage[];
  notice?: string;
  timer: number;
};

type TreeEntry = {
  section: HTMLElement;
  heading: HTMLElement;
  row: HTMLElement;
  toggle: HTMLButtonElement;
  colorBtn: HTMLButtonElement;
  folderIcon: HTMLElement;
  runDot: HTMLElement;
  list: HTMLElement;
  live?: boolean;
  /** Ключ последнего отрисованного статуса папки — не трогаем DOM, если он не изменился. */
  statusKey?: string;
  /** Последний применённый цвет папки. */
  color?: string;
};

(() => {
  const { core, event } = window.__TAURI__;
  const html = document.documentElement;

  /** macOS: хоткеи вкладок на ⌃⌘; Windows/Linux: Ctrl+Shift. */
  const isMac = /Mac/i.test(navigator.platform || navigator.userAgent);
  /**
   * Браузерный режим (`harbor web`): окно рисует браузер, а не Tauri, —
   * системных «светофоров» и кнопок окна нет, платформенные отступы шапок
   * не нужны. Tauri выставляет window.__TAURI_INTERNALS__, веб-шим — нет.
   */
  const isWeb = !("__TAURI_INTERNALS__" in window);

  // Окно без системной строки заголовка: CSS раскладывает полосы под
  // «светофоры» (macOS) или под кнопки окна справа (Windows).
  if (!isWeb) {
    html.classList.add(isMac ? "desktop-platform-mac" : "desktop-platform-win");
  }

  // Окно тянется за шапки общего интерфейса (кнопки внутри них кликабельны).
  for (const selector of [".chat-top", "#archiveScreen .agents-top"]) {
    document.querySelector(selector)?.setAttribute("data-tauri-drag-region", "deep");
  }

  /** Подсказки клавиш в разметке собраны под macOS — на Windows меняем на Ctrl+Shift. */
  function applyPlatformKeyHints(): void {
    if (isMac) return;
    for (const keys of document.querySelectorAll<HTMLElement>(".desktop-dock-keys")) {
      const caps = keys.querySelectorAll("kbd");
      if (caps.length < 3) continue;
      caps[0].textContent = "Ctrl";
      caps[1].textContent = "Shift";
    }
    for (const el of document.querySelectorAll<HTMLElement>("[title]")) {
      const title = el.getAttribute("title");
      if (!title || !title.includes("⌃⌘")) continue;
      el.setAttribute("title", title.split("⌃⌘").join("Ctrl+Shift+"));
    }
  }

  /** Обязательный элемент разметки: отсутствие — ошибка сборки, а не null. */
  function byId<T extends HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Harbor Desktop: не найден элемент #${id}`);
    return element as T;
  }

  /** То же — для селектора внутри узла (шаблон, строка чата). */
  function find<T extends Element>(root: ParentNode, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Harbor Desktop: не найден элемент ${selector}`);
    return element;
  }

  const settings = byId<HTMLButtonElement>("desktopSettings");
  const schedulerButton = byId<HTMLButtonElement>("desktopScheduler");
  const backToChat = byId<HTMLButtonElement>("desktopBackToChat");
  const settingsScreen = byId<HTMLElement>("settingsScreen");
  const agentsScreen = byId<HTMLElement>("agentsScreen");
  const workspaceShell = byId<HTMLElement>("workspaceShell");
  const status = byId<HTMLElement>("desktopStatus");
  const approval = byId<HTMLDialogElement>("desktopApproval");
  const topActions = byId<HTMLElement>("desktopTopActions");
  const windowControls = byId<HTMLElement>("desktopWindowControls");
  const winMin = byId<HTMLButtonElement>("desktopWinMin");
  const winMax = byId<HTMLButtonElement>("desktopWinMax");
  const winClose = byId<HTMLButtonElement>("desktopWinClose");
  const dockToggle = byId<HTMLButtonElement>("desktopDockToggle");
  const sidePanel = byId<HTMLElement>("desktopSidePanel");
  const dockClose = byId<HTMLButtonElement>("desktopDockClose");
  const dockTabsEl = byId<HTMLElement>("desktopDockTabs");
  const dockAddBtn = byId<HTMLButtonElement>("desktopDockAdd");
  const dockMenu = byId<HTMLElement>("desktopDockMenu");
  const dockPanes = byId<HTMLElement>("desktopDockPanes");
  const dockLauncher = byId<HTMLElement>("desktopDockLauncher");
  const launcherItems = Array.from(
    dockLauncher.querySelectorAll<HTMLButtonElement>(".desktop-dock-launcher-item")
  );
  const changesPanel = byId<HTMLElement>("desktopChangesPanel");
  const gitPanel = byId<HTMLElement>("desktopGitPanel");
  const gitScreen = byId<HTMLElement>("gitScreen");
  let gitAvailable = false;
  const changesTitle = byId<HTMLElement>("desktopChangesTitle");
  const changesSummary = byId<HTMLElement>("desktopChangesSummary");
  const changesMode = byId<HTMLElement>("desktopChangesMode");
  const changesScopeGroup = byId<HTMLElement>("desktopChangesScope");
  const scopeItems = Array.from(
    changesScopeGroup.querySelectorAll<HTMLButtonElement>("[data-scope]")
  );
  const changesList = byId<HTMLElement>("desktopChangesList");
  const changesViewer = byId<HTMLElement>("desktopChangesViewer");
  const chatScreen = byId<HTMLElement>("chatScreen");
  const approvalQueue: QueuedApproval[] = [];
  const projectsUi = byId<HTMLTemplateElement>("desktopProjectTreeTemplate")
    .content.cloneNode(true) as DocumentFragment;
  const projectTree = find<HTMLElement>(projectsUi, "#desktopProjectTree");
  const treeAdd = find<HTMLButtonElement>(projectsUi, "#desktopTreeAdd");
  const sharedChatList = byId<HTMLElement>("agentsList");
  const sharedChatPane = document.createElement("div");
  sharedChatList.before(sharedChatPane);
  sharedChatPane.append(sharedChatList);
  find<HTMLElement>(projectsUi, ".desktop-tree-heading").append(byId<HTMLElement>("openArchiveBtn"));
  agentsScreen.prepend(projectsUi);
  // Внизу левой панели — «Настройки»; экран настроек сверху закрывает
  // «Вернуться к чату»: сама рейка в настройках скрыта общей панелью.
  agentsScreen.append(byId<HTMLElement>("desktopRailFooter"));
  settingsScreen.prepend(byId<HTMLElement>("desktopSettingsChrome"));
  // Экран Git общей панели живёт внутри правой панели Desktop как вкладка.
  gitPanel.append(gitScreen);

  // Ключи карт — активный путь, который до первого проекта ещё не выбран.
  const chatsByProject = new Map<string | undefined, ProjectChat[] | undefined>();
  const loadingChats = new Set<string>();
  const savingFolders = new Set<string>();
  const chatLoadsFailed = new Set<string>();
  const treeFolders = new Map<string, TreeEntry>();
  /** Сколько чатов папки видно до кнопки «Показать ещё». */
  const PROJECT_CHATS_VISIBLE_LIMIT = 10;
  /** Папки с раскрытым списком чатов («Показать ещё»). */
  const expandedChatLists = new Set<string>();
  /** Свёрнутые папки, чей список чатов нужно перерисовать при раскрытии. */
  const dirtyChatLists = new Set<string>();
  const projectPaths = new Map<number, string>();
  let folders: ProjectFolder[] = [];
  let activePath: string | undefined;
  let activeAgentId: string | undefined;
  let generation: number | null = null;
  let switching = false;
  let queuedNavigation: { path: string; action?: PanelMessage } | undefined;
  let panelState: PanelState = { agentsRailOpen: true };
  let chatFilter: HTMLElement | null = null;
  let chatQuery = "";
  let pendingApproval: QueuedApproval | undefined;
  let projectTransition: ProjectTransition | undefined;
  let panelInitialized = false;
  let changesFiles: ProjectChangeFile[] = [];
  let selectedChangePath: string | null = null;
  let diffMode: DiffViewMode = "split";
  let changesLoadToken = 0;
  let currentDiff: { path: string; payload: FileDiffPayload } | null = null;
  let acceptedHunkIds = new Set<string>();
  let hunkActionPending = false;
  /** Вкладки активной сессии (ссылка на SessionDock.tabs текущей сессии). */
  let tabs: DockTab[] = [];
  let activeTabId: number | null = null;
  let tabSeq = 0;
  let terminalSessionSeq = 0;
  /** Последняя открытая вкладка; null — панель ещё не открывали, покажем стартовый экран. */
  let lastDockKind: TabKind | null = null;
  /** В панели показан стартовый экран со списком вкладок. */
  let launcherOpen = false;
  let changesScope: ChangesScope = "chat";
  /** Правая панель привязана к сессии (проект + чат). */
  let currentSessionKey: string | null = null;
  const sessionDocks = new Map<string, SessionDock>();
  /** Ещё не восстановленные состояния вкладок с диска (ключ — как в sessionDocks). */
  const savedDocks = new Map<string, SavedDockSession>();
  let dockStateLoaded = false;
  let dockPersistTimer: number | null = null;
  const schedulerUi = initSchedulerUi({
    invoke: (cmd, args) => core.invoke(cmd, args),
    getProjects: () => folders.map((folder) => ({ path: folder.path, color: folder.color })),
    onEvent: (name, handler) => {
      void event.listen(name, (payload) => handler((payload as { payload?: unknown })?.payload));
    },
  });
  schedulerButton.disabled = false;
  schedulerButton.addEventListener("click", () => schedulerUi.open());

  /** Самая длинная серия обратных кавычек — подбираем безопасную ограду ```. */
  function codeFence(text: string): string {
    let longest = 0;
    for (const match of text.matchAll(/`+/g)) {
      longest = Math.max(longest, match[0].length);
    }
    return "`".repeat(Math.max(3, longest + 1));
  }

  /** Замечания к строкам diff → текст в композер чата (как замечания браузера). */
  function sendDiffNotesToChat(notes: DiffNote[]): void {
    if (!notes.length) return;
    const lines: string[] = ["Замечания по изменениям:", ""];
    notes.forEach((note, index) => {
      lines.push(`${index + 1}. \`${note.path}\` (${note.label}): ${note.comment}`);
      if (note.snippet) {
        const fence = codeFence(note.snippet);
        lines.push(fence, note.snippet, fence);
      }
    });
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "insertComposerText", text: lines.join("\n") },
      })
    );
  }

  type DiffNotesUi = {
    bar: HTMLElement;
    render: () => void;
  };

  /** Панель замечаний к строкам diff — по образцу панели замечаний браузера. */
  function buildDiffNotesBar(scope: {
    getNotes: () => DiffNote[];
    setNotes: (next: DiffNote[]) => void;
  }): DiffNotesUi {
    const bar = document.createElement("div");
    bar.className = "desktop-browser-notes desktop-diff-notes";
    bar.hidden = true;
    const list = document.createElement("div");
    list.className = "desktop-browser-notes-list";
    const actions = document.createElement("div");
    actions.className = "desktop-browser-notes-actions";
    const send = document.createElement("button");
    send.type = "button";
    send.className = "desktop-browser-note-send";
    send.textContent = "Отправить в чат";
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "desktop-browser-note-clear";
    clear.textContent = "Очистить";
    actions.append(send, clear);
    bar.append(list, actions);

    const render = (): void => {
      const notes = scope.getNotes();
      list.replaceChildren();
      bar.hidden = notes.length === 0;
      notes.forEach((note, index) => {
        const row = document.createElement("div");
        row.className = "desktop-browser-note";
        const badge = document.createElement("span");
        badge.className = "desktop-browser-note-index";
        badge.textContent = String(index + 1);
        const body = document.createElement("div");
        body.className = "desktop-browser-note-body";
        const comment = document.createElement("div");
        comment.className = "desktop-browser-note-comment";
        comment.textContent = note.comment;
        comment.title = note.comment;
        const meta = document.createElement("div");
        meta.className = "desktop-browser-note-meta";
        const target = `${note.path} · ${note.label}`;
        meta.textContent = target;
        meta.title = target;
        body.append(comment, meta);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "desktop-browser-note-remove";
        remove.title = "Убрать замечание";
        remove.setAttribute("aria-label", "Убрать замечание");
        remove.append(icon("close"));
        remove.addEventListener("click", () => {
          scope.setNotes(scope.getNotes().filter((item) => item.id !== note.id));
          render();
        });
        row.append(badge, body, remove);
        list.append(row);
      });
    };
    send.addEventListener("click", () => sendDiffNotesToChat(scope.getNotes()));
    clear.addEventListener("click", () => {
      scope.setNotes([]);
      render();
    });
    render();
    return { bar, render };
  }

  /** Вкладка «Изменения» активной сессии (общая панель DOM переиспользуется). */
  function activeChangesTab(): DockTab | undefined {
    return tabs.find((tab) => tab.kind === "changes");
  }

  let diffNoteSeq = 0;

  function addDiffNote(
    tab: DockTab | undefined,
    note: DiffAnnotationNote,
    render?: () => void
  ): void {
    if (!tab) return;
    tab.diffNotes = [...(tab.diffNotes ?? []), { ...note, id: ++diffNoteSeq }];
    render?.();
  }

  const changesNotesUi = buildDiffNotesBar({
    getNotes: () => activeChangesTab()?.diffNotes ?? [],
    setNotes: (next) => {
      const tab = activeChangesTab();
      if (tab) tab.diffNotes = next;
    },
  });
  changesPanel.insertBefore(changesNotesUi.bar, changesList.parentElement);

  function showStatus(text = "", isError = false): void {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle("is-error", isError);
  }

  function showError(error: unknown): void {
    const message = (error as { message?: string } | null | undefined)?.message;
    showStatus(String(message || error), true);
  }

  /** Windows: свои кнопки окна (на macOS остаются системные «светофоры»). */
  function setupWindowControls(): void {
    if (isMac || isWeb) {
      windowControls.hidden = true;
      return;
    }
    windowControls.hidden = false;
    const win = window.__TAURI__.window.getCurrentWindow();
    winMin.addEventListener("click", () => void win.minimize().catch(showError));
    winMax.addEventListener("click", () => void win.toggleMaximize().catch(showError));
    winClose.addEventListener("click", () => void win.close().catch(showError));
    let maximized = false;
    const sync = async (): Promise<void> => {
      const next = await win.isMaximized().catch(() => maximized);
      if (next === maximized) return;
      maximized = next;
      winMax.replaceChildren(icon(next ? "filter_none" : "check_box_outline_blank"));
      const label = next ? "Восстановить" : "Развернуть";
      winMax.title = label;
      winMax.setAttribute("aria-label", label);
    };
    window.addEventListener("resize", () => {
      void sync();
    });
    void sync();
  }

  function postMessage(message: PanelMessage): void {
    if (generation === null || projectTransition) return;
    if (message.type === "openExternal") {
      void core.invoke("open_external", { url: message.url }).catch(showError);
      return;
    }
    // Клик по файлу в карточке изменений чата (панель шлёт openFileDiff, как в
    // VS Code) открывает правую панель «Изменения · Чат» на этом файле.
    if (message.type === "openFileDiff") {
      const filePath = typeof message.path === "string" ? message.path.trim() : "";
      void openChanges("chat", filePath || undefined);
      return;
    }
    // Клик по блоку диаграммы или ссылке на файл (панель шлёт openFile)
    // открывает файл в правой панели — таб «Файл». Раньше сообщение терялось
    // в sidecar (deferred no-op) и клик по схеме ничего не делал.
    if (message.type === "openFile") {
      const filePath = typeof message.path === "string" ? message.path.trim() : "";
      if (filePath) void openFileInDock(filePath);
      return;
    }
    // HTML-артефакт (`render_artifact`): самодостаточная страница — открываем
    // в системном браузере, а не табом «Файл» в правой панели.
    if (message.type === "openArtifact") {
      const filePath = typeof message.path === "string" ? message.path.trim() : "";
      if (filePath) void openArtifactInBrowser(filePath);
      return;
    }
    void core.invoke("panel_message", { generation, message }).catch(showError);
  }

  // The shared bundle uses this adapter for its single-window panel behavior.
  window.acquireVsCodeApi = () => ({
    postMessage,
    getState: () => panelState,
    setState: (value: PanelState) => {
      panelState = value;
    },
  });

  function nameOf(path: string): string {
    return path.split("/").pop() || path;
  }

  /**
   * Оттенки имён файлов в дереве по расширению. Ключ — расширение без точки
   * (или имя точечного файла целиком, например .gitignore); значение — постфикс
   * CSS-класса ext-* из desktop.css. Незнакомые расширения остаются без цвета.
   */
  const FILE_TONES: Record<string, string> = {
    // TypeScript — синий.
    ts: "ts", tsx: "ts", mts: "ts", cts: "ts",
    // JavaScript — золотой.
    js: "js", jsx: "js", mjs: "js", cjs: "js",
    // Данные и конфигурация — тёмно-жёлтый.
    json: "data", jsonc: "data", yaml: "data", yml: "data", toml: "data",
    ini: "data", cfg: "data", conf: "data", xml: "data", plist: "data",
    env: "data", lock: "data", csv: "data", gitignore: "data",
    gitattributes: "data", npmrc: "data", nvmrc: "data", editorconfig: "data",
    // Веб-разметка — терракотовый.
    html: "web", htm: "web", vue: "web", svelte: "web", astro: "web",
    // Стили — фиолетовый.
    css: "style", scss: "style", sass: "style", less: "style", styl: "style",
    // Документация — серый.
    md: "docs", mdx: "docs", txt: "docs", rst: "docs", adoc: "docs",
    // Скрипты оболочки — зелёный.
    sh: "sh", bash: "sh", zsh: "sh", fish: "sh", ps1: "sh", bat: "sh", cmd: "sh",
    // Python — бирюзовый.
    py: "py", pyw: "py", ipynb: "py",
    // Изображения — пурпурный.
    png: "img", jpg: "img", jpeg: "img", gif: "img", svg: "img", webp: "img",
    ico: "img", bmp: "img", avif: "img",
  };

  /** CSS-класс оттенка имени файла по расширению (или пустая строка). */
  function fileToneClass(path: string): string {
    const name = nameOf(path).toLowerCase();
    const dot = name.lastIndexOf(".");
    const key = dot >= 0 ? name.slice(dot + 1) : name;
    const tone = FILE_TONES[key] || "";
    return tone ? ` ext-${tone}` : "";
  }

  /**
   * Язык highlight.js для файла: сначала известные расширения, затем алиасы
   * hljs (ts, js, py, sh, md, yml…). Без подходящей грамматики — null,
   * файл остаётся обычным текстом.
   */
  const EXT_LANGS: Record<string, string> = {
    tsx: "typescript", mts: "typescript", cts: "typescript",
    jsx: "javascript", mjs: "javascript", cjs: "javascript",
    jsonc: "json", toml: "ini", cfg: "ini", conf: "ini", properties: "ini",
    htm: "xml", vue: "xml", svelte: "xml", astro: "xml",
    mdx: "markdown", markdown: "markdown", sass: "scss",
    zsh: "bash", fish: "bash",
    pyw: "python", kt: "kotlin", kts: "kotlin",
    dockerfile: "dockerfile", makefile: "makefile",
  };

  // Большие файлы показываем без подсветки, чтобы не тормозить открытие.
  const HIGHLIGHT_MAX_CHARS = 300_000;

  function highlightLanguageFor(path: string): string | null {
    const name = nameOf(path).toLowerCase();
    const dot = name.lastIndexOf(".");
    // У точечных файлов (.gitignore) расширения нет — пробуем имя целиком.
    const key = dot >= 0 ? name.slice(dot + 1) : name;
    const lang = EXT_LANGS[key] || key;
    return hljs.getLanguage(lang) ? lang : null;
  }

  /** Показать текст файла: с подсветкой синтаксиса, если узнали язык. */
  function setCodeText(pre: HTMLPreElement, file: string, text: string): void {
    const lang = text.length <= HIGHLIGHT_MAX_CHARS ? highlightLanguageFor(file) : null;
    if (!lang) {
      pre.textContent = text;
      return;
    }
    try {
      // Вывод hljs разметка с экранированным текстом — innerHTML безопасен.
      pre.innerHTML = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
    } catch {
      pre.textContent = text;
    }
  }

  function icon(name: string, className = "material-symbols-outlined"): HTMLSpanElement {
    const element = document.createElement("span");
    element.className = className;
    element.setAttribute("aria-hidden", "true");
    element.textContent = name;
    return element;
  }

  function button(className: string, label: string, action: () => void): HTMLButtonElement {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className;
    element.setAttribute("aria-label", label);
    element.addEventListener("click", action);
    return element;
  }

  /**
   * Иконка папки: без цвета — обычный контурный глиф, с цветом — залитая
   * цветом папки SVG-папка (в шрифте Material Symbols нет FILL-варианта).
   */
  function folderIcon(): HTMLSpanElement {
    const element = document.createElement("span");
    element.className = "desktop-folder-icon";
    element.setAttribute("aria-hidden", "true");
    element.append(icon("folder"));
    const filled = document.createElement("span");
    filled.className = "desktop-folder-filled";
    filled.innerHTML =
      '<svg viewBox="0 0 24 24" focusable="false"><path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"></path></svg>';
    element.append(filled);
    return element;
  }

  function folderToggle(path: string, expanded: boolean, listId: string): {
    row: HTMLElement;
    toggle: HTMLButtonElement;
    folderIcon: HTMLSpanElement;
    runDot: HTMLElement;
  } {
    const name = nameOf(path);
    const row = document.createElement("div");
    row.className = "desktop-folder-row";
    if (path === activePath) row.setAttribute("aria-current", "true");
    const toggle = button("desktop-row-chevron", `Чаты проекта ${name}`, () =>
      toggleProject(path, toggle.getAttribute("aria-expanded") !== "true")
    );
    toggle.disabled = savingFolders.has(path);
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-controls", listId);
    toggle.append(icon("chevron_right"));
    const open = button("desktop-row-open", `Открыть проект ${name}`, () => openProject(path));
    open.title = path;
    const runDot = document.createElement("span");
    runDot.className = "desktop-folder-run-dot";
    runDot.hidden = true;
    runDot.setAttribute("role", "img");
    runDot.setAttribute("aria-label", "Есть работающий чат");
    runDot.title = "Есть работающий чат";
    const label = document.createElement("span");
    label.className = "desktop-folder-name";
    label.textContent = name;
    const glyph = folderIcon();
    open.append(glyph, runDot, label);
    row.append(toggle, open);
    return { row, toggle, folderIcon: glyph, runDot };
  }

  // ---- Меню папки и её цвет -----------------------------------------------

  /** Одно плавающее окно на два состояния: меню «Настройки папки» и палитра цветов. */
  let folderPopover: HTMLElement | null = null;
  let folderPopoverPath: string | null = null;
  let folderPopoverAnchor: HTMLButtonElement | null = null;
  let folderPopoverMode: "menu" | "palette" | null = null;

  function applyFolderColor(path: string, color?: string): void {
    const entry = treeFolders.get(path);
    if (!entry) return;
    const next = color || "";
    if (entry.color === next) return;
    entry.color = next;
    if (next) entry.section.style.setProperty("--desktop-folder-color", next);
    else entry.section.style.removeProperty("--desktop-folder-color");
    entry.folderIcon.classList.toggle("is-colored", Boolean(next));
  }

  function closeFolderPopover(): void {
    if (!folderPopover || folderPopover.hidden) return;
    const hadFocus = folderPopover.contains(document.activeElement);
    folderPopover.hidden = true;
    folderPopoverAnchor?.setAttribute("aria-expanded", "false");
    folderPopoverPath = null;
    folderPopoverMode = null;
    if (hadFocus) folderPopoverAnchor?.focus();
    folderPopoverAnchor = null;
  }

  function folderMenuItem(iconName: string, label: string, action: string): HTMLButtonElement {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "desktop-folder-menu-item";
    item.dataset.action = action;
    item.setAttribute("role", "menuitem");
    const text = document.createElement("span");
    text.textContent = label;
    item.append(icon(iconName), text);
    return item;
  }

  function ensureFolderPopover(): HTMLElement {
    if (folderPopover) return folderPopover;
    const popover = document.createElement("div");
    popover.className = "desktop-folder-popover";
    popover.hidden = true;
    popover.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!folderPopoverPath || !(event.target instanceof Element)) return;
      const menuItem = event.target.closest<HTMLElement>(".desktop-folder-menu-item");
      if (menuItem) {
        if (menuItem.dataset.action === "remove") void removeFolder(folderPopoverPath);
        else showFolderPalette();
        return;
      }
      const swatch = event.target.closest<HTMLButtonElement>(".desktop-color-swatch");
      if (swatch) void setFolderColor(folderPopoverPath, String(swatch.dataset.color || ""));
    });
    document.body.append(popover);
    folderPopover = popover;
    return popover;
  }

  function positionFolderPopover(): void {
    if (!folderPopover || !folderPopoverAnchor) return;
    const rect = folderPopoverAnchor.getBoundingClientRect();
    const popoverRect = folderPopover.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popoverRect.width - 8));
    const top = rect.bottom + 4 + popoverRect.height > window.innerHeight - 8
      ? Math.max(8, rect.top - popoverRect.height - 4)
      : rect.bottom + 4;
    folderPopover.style.left = `${left}px`;
    folderPopover.style.top = `${top}px`;
  }

  function toggleFolderMenu(path: string, anchor: HTMLButtonElement): void {
    if (folderPopover && !folderPopover.hidden &&
      folderPopoverPath === path && folderPopoverMode === "menu") {
      closeFolderPopover();
      return;
    }
    closeFolderPopover();
    const popover = ensureFolderPopover();
    folderPopoverPath = path;
    folderPopoverAnchor = anchor;
    folderPopoverMode = "menu";
    popover.className = "desktop-folder-popover";
    popover.setAttribute("role", "menu");
    popover.setAttribute("aria-label", "Настройки папки");
    const colorItem = folderMenuItem("palette", "Цвет папки", "color");
    const removeItem = folderMenuItem("delete", "Убрать из списка", "remove");
    removeItem.classList.add("is-danger");
    popover.replaceChildren(colorItem, removeItem);
    popover.hidden = false;
    anchor.setAttribute("aria-expanded", "true");
    positionFolderPopover();
    colorItem.focus();
  }

  function showFolderPalette(): void {
    if (!folderPopover || !folderPopoverPath) return;
    const path = folderPopoverPath;
    folderPopoverMode = "palette";
    folderPopover.className = "desktop-folder-popover desktop-color-palette";
    folderPopover.setAttribute("role", "menu");
    folderPopover.setAttribute("aria-label", "Цвет папки");
    const current = folders.find((item) => item.path === path)?.color?.toLowerCase();
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "desktop-color-swatch is-default";
    reset.dataset.color = "";
    reset.setAttribute("role", "menuitemradio");
    reset.setAttribute("aria-label", "Без цвета");
    reset.setAttribute("aria-checked", String(!current));
    reset.title = "Без цвета";
    reset.append(icon(!current ? "check" : "format_color_reset"));
    folderPopover.replaceChildren(reset, ...FOLDER_COLORS.map((color) => {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "desktop-color-swatch";
      swatch.dataset.color = color;
      swatch.style.setProperty("--swatch-color", color);
      const label = FOLDER_COLOR_LABELS[color] || color;
      swatch.setAttribute("role", "menuitemradio");
      swatch.setAttribute("aria-label", label);
      swatch.setAttribute("aria-checked", String(current === color));
      swatch.title = label;
      if (current === color) swatch.append(icon("check"));
      return swatch;
    }));
    folderPopover.hidden = false;
    positionFolderPopover();
    folderPopover.querySelector<HTMLButtonElement>(".desktop-color-swatch")?.focus();
  }

  async function setFolderColor(path: string, color: string): Promise<void> {
    closeFolderPopover();
    const folder = folders.find((item) => item.path === path);
    if (!folder || (folder.color || "").toLowerCase() === color) return;
    const previous = folder.color;
    folder.color = color;
    applyFolderColor(path, color || undefined);
    try {
      await core.invoke("set_project_color", { path, color });
    } catch (error) {
      folder.color = previous;
      applyFolderColor(path, previous);
      showError(error);
    }
  }

  /** Убирает проект из дерева. Активный переключается на соседа. */
  async function removeFolder(path: string): Promise<void> {
    closeFolderPopover();
    if (switching || projectTransition) return;
    const index = folders.findIndex((item) => item.path === path);
    if (index === -1) return;
    const wasActive = path === activePath;
    const previousGeneration = generation;
    switching = true;
    if (wasActive) {
      // Убираемый активный проект гасит свой sidecar внутри remove_project —
      // не даём событию exited перевести окно в ошибку посреди переключения.
      generation = null;
      workspaceShell.inert = true;
    }
    try {
      const projects = await core.invoke<ProjectsSnapshot>("remove_project", { path });
      folders = projects.folders;
      const removed = treeFolders.get(path);
      removed?.section.remove();
      if (removed) chatListUi.delete(removed.list);
      treeFolders.delete(path);
      dirtyChatLists.delete(path);
      expandedChatLists.delete(path);
      chatsByProject.delete(path);
      loadingChats.delete(path);
      chatLoadsFailed.delete(path);
      // Живые вкладки правой панели этого проекта больше не нужны (терминалы закрываются).
      releaseDockSessions((key) => key.startsWith(`${path}\u0000`));
      if (!wasActive) {
        renderTree();
      } else {
        const neighbor = folders[Math.min(index, folders.length - 1)];
        if (neighbor) {
          await changeProject(neighbor.path);
          if (activePath === path) resetWorkspace();
        } else {
          resetWorkspace();
        }
      }
    } catch (error) {
      if (wasActive) generation = previousGeneration;
      showError(error);
    } finally {
      switching = false;
      if (!projectTransition) workspaceShell.inert = false;
      flushNavigation();
      showNextApproval();
    }
  }

  /** Окно без открытых проектов: как при первом запуске до добавления папки. */
  function resetWorkspace(): void {
    releaseDockSessions();
    queuedNavigation = undefined;
    generation = null;
    activePath = undefined;
    activeAgentId = undefined;
    sharedChatPane.remove();
    sharedChatList.replaceChildren();
    delete html.dataset.desktopReady;
    settings.disabled = true;
    showStatus("Откройте папку, чтобы начать чат.");
    syncTopActions();
  }

  // ---- Перетаскивание проектов в дереве -------------------------------------

  type FolderDropRect = { mid: number };
  type FolderDrag = {
    path: string;
    pointerId: number;
    startY: number;
    dragging: boolean;
    targetIndex: number | null;
    /** Середины секций в координатах содержимого дерева на старте перетаскивания. */
    rects: FolderDropRect[];
    treeTop: number;
    treeBottom: number;
    lastClientY: number;
    moveFrame: number | null;
    autoScrollFrame: number | null;
    autoScrollDelta: number;
  };
  let folderDrag: FolderDrag | null = null;
  let suppressTreeClick = false;
  let dropDraggedPath: string | null = null;
  let dropTargetPath: string | null = null;
  let dropTargetClass: "is-drop-before" | "is-drop-after" | "" = "";

  function clearDropMarkers(): void {
    delete html.dataset.desktopFolderDrop;
    const paths = new Set<string>();
    if (dropDraggedPath) paths.add(dropDraggedPath);
    if (dropTargetPath) paths.add(dropTargetPath);
    for (const path of paths) {
      treeFolders.get(path)?.section.classList.remove("is-dragging", "is-drop-before", "is-drop-after");
    }
    dropDraggedPath = null;
    dropTargetPath = null;
    dropTargetClass = "";
  }

  /** Итоговый индекс проекта после переноса под курсор: число чужих секций выше середины курсора. */
  function dropIndexAt(clientY: number, drag: FolderDrag): number {
    const contentY = clientY - drag.treeTop + projectTree.scrollTop;
    let index = 0;
    for (const rect of drag.rects) {
      if (contentY > rect.mid) index += 1;
    }
    return index;
  }

  function paintDropTarget(draggedPath: string, targetIndex: number): void {
    if (dropDraggedPath !== draggedPath) {
      if (dropDraggedPath) treeFolders.get(dropDraggedPath)?.section.classList.remove("is-dragging");
      treeFolders.get(draggedPath)?.section.classList.add("is-dragging");
      dropDraggedPath = draggedPath;
      html.dataset.desktopFolderDrop = "";
    }
    const others = folders.filter((folder) => folder.path !== draggedPath);
    const target = others[targetIndex];
    let nextPath: string | null = null;
    let nextClass: "is-drop-before" | "is-drop-after" | "" = "";
    if (target) {
      nextPath = target.path;
      nextClass = "is-drop-before";
    } else {
      const last = others[others.length - 1];
      if (last) {
        nextPath = last.path;
        nextClass = "is-drop-after";
      }
    }
    if (nextPath === dropTargetPath && nextClass === dropTargetClass) return;
    if (dropTargetPath && dropTargetClass) {
      treeFolders.get(dropTargetPath)?.section.classList.remove(dropTargetClass);
    }
    dropTargetPath = nextPath;
    dropTargetClass = nextClass;
    if (nextPath && nextClass) treeFolders.get(nextPath)?.section.classList.add(nextClass);
  }

  function applyDragTarget(drag: FolderDrag): void {
    const index = dropIndexAt(drag.lastClientY, drag);
    if (drag.targetIndex === index) return;
    drag.targetIndex = index;
    paintDropTarget(drag.path, index);
  }

  function stopDragFrames(drag: FolderDrag): void {
    if (drag.moveFrame !== null) {
      cancelAnimationFrame(drag.moveFrame);
      drag.moveFrame = null;
    }
    if (drag.autoScrollFrame !== null) {
      cancelAnimationFrame(drag.autoScrollFrame);
      drag.autoScrollFrame = null;
    }
  }

  function autoScrollTick(drag: FolderDrag): void {
    drag.autoScrollFrame = null;
    if (folderDrag !== drag || !drag.dragging || drag.autoScrollDelta === 0) return;
    const before = projectTree.scrollTop;
    projectTree.scrollTop = before + drag.autoScrollDelta;
    if (projectTree.scrollTop !== before) {
      applyDragTarget(drag);
      drag.autoScrollFrame = requestAnimationFrame(() => autoScrollTick(drag));
    }
  }

  function updateAutoScroll(drag: FolderDrag): void {
    const edge = 28;
    const delta = drag.lastClientY < drag.treeTop + edge
      ? -12
      : drag.lastClientY > drag.treeBottom - edge
        ? 12
        : 0;
    drag.autoScrollDelta = delta;
    if (delta === 0) {
      if (drag.autoScrollFrame !== null) {
        cancelAnimationFrame(drag.autoScrollFrame);
        drag.autoScrollFrame = null;
      }
      return;
    }
    if (drag.autoScrollFrame === null) {
      drag.autoScrollFrame = requestAnimationFrame(() => autoScrollTick(drag));
    }
  }

  async function commitFolderMove(path: string, index: number): Promise<void> {
    const from = folders.findIndex((item) => item.path === path);
    if (from === -1 || from === index) return;
    const previous = folders.slice();
    const [entry] = folders.splice(from, 1);
    folders.splice(Math.max(0, Math.min(index, folders.length)), 0, entry);
    renderTree();
    try {
      await core.invoke("move_project", { path, index });
    } catch (error) {
      folders = previous;
      renderTree();
      showError(error);
    }
  }

  function setupFolderDrag(heading: HTMLElement, path: string): void {
    heading.addEventListener("pointerdown", (event) => {
      suppressTreeClick = false;
      if (event.button !== 0 || !event.isPrimary || switching || projectTransition) return;
      if (folders.length < 2) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !target.closest(".desktop-folder-row")) return;
      if (target.closest(".desktop-row-chevron")) return;
      closeFolderPopover();
      const treeRect = projectTree.getBoundingClientRect();
      const treeTop = treeRect.top + projectTree.clientTop;
      const scrollTop = projectTree.scrollTop;
      const rects: FolderDropRect[] = [];
      for (const folder of folders) {
        if (folder.path === path) continue;
        const section = treeFolders.get(folder.path)?.section;
        if (!section) continue;
        const rect = section.getBoundingClientRect();
        rects.push({ mid: rect.top + rect.height / 2 - treeTop + scrollTop });
      }
      folderDrag = {
        path,
        pointerId: event.pointerId,
        startY: event.clientY,
        dragging: false,
        targetIndex: null,
        rects,
        treeTop,
        treeBottom: treeTop + projectTree.clientHeight,
        lastClientY: event.clientY,
        moveFrame: null,
        autoScrollFrame: null,
        autoScrollDelta: 0,
      };
      heading.setPointerCapture(event.pointerId);
    });
    heading.addEventListener("pointermove", (event) => {
      const drag = folderDrag;
      if (!drag || drag.path !== path || drag.pointerId !== event.pointerId) return;
      if (!drag.dragging) {
        if (Math.abs(event.clientY - drag.startY) < 5) return;
        drag.dragging = true;
        suppressTreeClick = true;
        drag.lastClientY = event.clientY;
        applyDragTarget(drag);
        updateAutoScroll(drag);
      }
      event.preventDefault();
      drag.lastClientY = event.clientY;
      if (drag.moveFrame !== null) return;
      drag.moveFrame = requestAnimationFrame(() => {
        drag.moveFrame = null;
        if (folderDrag !== drag || !drag.dragging) return;
        applyDragTarget(drag);
        updateAutoScroll(drag);
      });
    });
    const finish = (event: PointerEvent, commit: boolean): void => {
      const drag = folderDrag;
      if (!drag || drag.path !== path || drag.pointerId !== event.pointerId) return;
      folderDrag = null;
      stopDragFrames(drag);
      clearDropMarkers();
      if (heading.hasPointerCapture(event.pointerId)) heading.releasePointerCapture(event.pointerId);
      if (!drag.dragging || !commit) return;
      event.preventDefault();
      const index = dropIndexAt(event.clientY, drag);
      void commitFolderMove(path, index);
    };
    heading.addEventListener("pointerup", (event) => finish(event, true));
    heading.addEventListener("pointercancel", (event) => finish(event, false));
    heading.addEventListener("lostpointercapture", (event) => finish(event, false));
  }

  projectTree.addEventListener("click", (event) => {
    if (!suppressTreeClick) return;
    suppressTreeClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  const FOLDER_STATUS_LABELS: Record<Exclude<ChatStatusKind, "" | "pinned">, string> = {
    question: "Чат ждёт ответа на вопрос",
    running: "Есть работающий чат",
    error: "Чат завершился с ошибкой",
    success: "Чат выполнил задачу",
  };

  /**
   * Dot on the folder row of a collapsed project: waiting for an answer —
   * yellow, running — pulsing in the mode accent, error — red, success
   * (task done) — green. Same precedence as the chat list:
   * question → running → error → success. Hidden while expanded.
   */
  function updateFolderStatus(path: string, expanded: boolean): void {
    const entry = treeFolders.get(path);
    if (!entry) return;
    const chats = chatsByProject.get(path) || [];
    let kind: ChatStatusKind = "";
    let runningMode = "";
    if (!expanded) {
      let sawRunning = false;
      let sawError = false;
      let sawSuccess = false;
      for (const chat of chats) {
        const chatKind = chatStatusKind(chat);
        if (chatKind === "question") {
          kind = "question";
          break;
        }
        if (chatKind === "running") {
          if (!sawRunning) {
            sawRunning = true;
            runningMode = String(chat.runMode || "").trim();
          }
        } else if (chatKind === "error") {
          sawError = true;
        } else if (chatKind === "success") {
          sawSuccess = true;
        }
      }
      if (!kind) kind = sawRunning ? "running" : sawError ? "error" : sawSuccess ? "success" : "";
    }
    const statusKey = `${kind}|${kind === "running" ? runningMode : ""}`;
    if (entry.statusKey === statusKey) return;
    entry.statusKey = statusKey;
    const dot = entry.runDot;
    dot.hidden = !kind;
    dot.removeAttribute("data-mode");
    if (!kind) {
      dot.removeAttribute("data-status");
      dot.removeAttribute("title");
      dot.setAttribute("aria-label", "Нет уведомлений");
      return;
    }
    dot.dataset.status = kind;
    const label = FOLDER_STATUS_LABELS[kind];
    dot.title = label;
    dot.setAttribute("aria-label", label);
    if (kind === "running" && runningMode) dot.dataset.mode = runningMode;
  }

  type ChatRowRefs = {
    block: HTMLElement;
    row: HTMLButtonElement;
    label: HTMLElement;
    marker: HTMLElement;
    meta: HTMLElement;
    selected?: boolean;
    kind?: ChatStatusKind;
  };
  const chatRowRefs = new WeakMap<HTMLElement, ChatRowRefs>();

  function chatRow(path: string, chat: ProjectChat): HTMLElement {
    const name = chat.name || "Новый чат";
    const block = document.createElement("div");
    const wrap = document.createElement("div");
    const row = button("agent-row flat", name, () => openProject(path, { type: "openAgent", agentId: chat.id }));
    block.className = "agent-block";
    block.dataset.chatId = chat.id;
    wrap.className = "agent-row-wrap";
    const marker = icon("", "agent-list-status");
    const text = document.createElement("span");
    text.className = "agent-text";
    const nameRow = document.createElement("span");
    nameRow.className = "agent-name-row";
    const label = document.createElement("span");
    label.className = "agent-name";
    nameRow.append(label);
    const meta = document.createElement("span");
    meta.className = "agent-meta";
    text.append(nameRow, meta);
    // Reserve the box of the shared list's «⋯» button: the active project's
    // list is painted by the panel, and without this slot the same rows change
    // width as soon as the project becomes active. The slot sits next to the
    // row (like the «⋯» button), never inside it — inside, its 24px box makes
    // the row 9px taller than the shared panel's row.
    const actionSlot = document.createElement("span");
    actionSlot.className = "desktop-row-action-slot";
    actionSlot.setAttribute("aria-hidden", "true");
    row.append(marker, text);
    wrap.append(row, actionSlot);
    block.append(wrap);
    chatRowRefs.set(block, { block, row, label, marker, meta });
    return block;
  }

  function positionChild(parent: Element, child: Element, index: number): void {
    const position = parent.children[index];
    if (child !== position) parent.insertBefore(child, position || null);
  }

  type ChatStatusKind = "question" | "running" | "error" | "success" | "pinned" | "";

  const CHAT_STATUS_LABELS: Record<Exclude<ChatStatusKind, "">, string> = {
    question: "Ждёт ответа",
    running: "Работает",
    error: "Завершён с ошибкой",
    success: "Готово",
    pinned: "Закреплён",
  };

  /** Same precedence as the shared list: question → running → error → success → pinned. */
  function chatStatusKind(chat: ProjectChat): ChatStatusKind {
    if (chat.runState === "question") return "question";
    if (chat.runState === "running") return "running";
    if (chat.runState === "error") return "error";
    if (chat.runState === "success") return "success";
    if (chat.pinned) return "pinned";
    return "";
  }

  function paintChatStatus(marker: HTMLElement, kind: ChatStatusKind, runMode: string): void {
    const key = `${kind}|${kind === "running" ? runMode : ""}`;
    if (marker.dataset.status === key) return;
    marker.dataset.status = key;
    marker.className = "agent-list-status";
    marker.removeAttribute("data-mode");
    marker.removeAttribute("role");
    marker.removeAttribute("aria-label");
    marker.removeAttribute("title");
    if (!kind) {
      marker.setAttribute("aria-hidden", "true");
      marker.replaceChildren();
      return;
    }
    const label = CHAT_STATUS_LABELS[kind];
    marker.removeAttribute("aria-hidden");
    if (kind === "pinned") {
      marker.classList.add("is-pinned");
      marker.setAttribute("role", "img");
      marker.setAttribute("aria-label", label);
      marker.title = label;
      marker.replaceChildren(icon("keep"));
      return;
    }
    // Colored dot status (same look as the Desktop chat list): question —
    // yellow, running — pulsing in the mode accent, success — green, error — red.
    marker.classList.add(
      kind === "question"
        ? "is-question"
        : kind === "running"
          ? "is-running"
          : kind === "error"
            ? "is-error"
            : "is-unread"
    );
    if (kind === "running" && runMode) marker.dataset.mode = runMode;
    marker.setAttribute("role", "img");
    marker.setAttribute("aria-label", label);
    marker.title = label;
    const dot = document.createElement("span");
    dot.className = "agent-run-dot";
    marker.replaceChildren(dot);
  }

  function paintChatMeta(meta: HTMLElement, chat: ProjectChat, kind: ChatStatusKind): void {
    const added = Number(chat.diffAdded) || 0;
    const removed = Number(chat.diffRemoved) || 0;
    const signature = `${kind}|${added}|${removed}`;
    if (meta.dataset.signature === signature) return;
    meta.dataset.signature = signature;
    const parts: HTMLElement[] = [];
    const add = (text: string, className?: string) => {
      if (!text) return;
      const span = document.createElement("span");
      if (className) span.className = className;
      span.textContent = text;
      parts.push(span);
    };
    if (kind === "question") {
      add("Ждёт ответа", "agent-meta-question");
    } else if (kind === "running") {
      add("Работает", "agent-meta-running");
    } else if (kind === "error") {
      add("Ошибка", "agent-meta-error");
    }
    if (added > 0 || removed > 0) {
      const diff = document.createElement("span");
      diff.className = "agent-meta-diff";
      const plus = document.createElement("span");
      plus.className = "add";
      plus.textContent = `+${added}`;
      const minus = document.createElement("span");
      minus.className = "del";
      minus.textContent = `−${removed}`;
      diff.append(plus, document.createTextNode(" "), minus);
      parts.push(diff);
    }
    meta.replaceChildren();
    parts.forEach((part, index) => {
      if (index > 0) meta.append(document.createTextNode(" · "));
      meta.append(part);
    });
    meta.hidden = parts.length === 0;
  }

  function updateChatRow(block: HTMLElement, path: string, chat: ProjectChat): void {
    const refs = chatRowRefs.get(block);
    if (!refs) return;
    const { row, label, marker, meta } = refs;
    const name = chat.name || "Новый чат";
    const selected = path === activePath && chat.id === activeAgentId;
    const kind = chatStatusKind(chat);
    if (refs.selected !== selected) {
      refs.selected = selected;
      refs.block.classList.toggle("is-active", selected);
      if (selected) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
    if (refs.kind !== kind) {
      refs.kind = kind;
      refs.block.classList.toggle("is-question", kind === "question");
      refs.block.classList.toggle("is-running", kind === "running");
      refs.block.classList.toggle("is-unread", kind === "success");
    }
    if (label.textContent !== name) {
      label.textContent = name;
      row.setAttribute("aria-label", name);
    }
    paintChatStatus(marker, kind, String(chat.runMode || "").trim());
    paintChatMeta(meta, chat, kind);
    // Карточку при наведении рисует общая панель (media/src/panel): строки
    // неактивных проектов Desktop'а она получает через data-hover-info.
    const hoverInfo = JSON.stringify({
      name,
      model: chat.model || "",
      mode: chat.mode || "agent",
      runState: chat.runState || "",
      empty: chat.empty === true,
      folder: chat.folder || nameOf(path),
      ts: Number(chat.ts) || 0,
      time: chat.time || "",
    });
    if (block.dataset.hoverInfo !== hoverInfo) block.dataset.hoverInfo = hoverInfo;
  }

  type ChatListUi = {
    rows: Map<string, HTMLElement>;
    empty: HTMLElement;
    more: HTMLButtonElement;
    moreIcon: HTMLElement;
    moreLabel: HTMLElement;
  };
  const chatListUi = new WeakMap<HTMLElement, ChatListUi>();
  const sortedChatsCache = new WeakMap<ProjectChat[], ProjectChat[]>();

  function chatListUiFor(list: HTMLElement, path: string): ChatListUi {
    let ui = chatListUi.get(list);
    if (ui) return ui;
    const empty = document.createElement("p");
    empty.className = "desktop-project-empty";
    const more = button("desktop-chats-more", "", () => {
      if (expandedChatLists.has(path)) expandedChatLists.delete(path);
      else expandedChatLists.add(path);
      renderProjectChats(list, path);
    });
    const moreIcon = icon("expand_more");
    const moreLabel = document.createElement("span");
    moreLabel.className = "desktop-chats-more-label";
    more.append(moreIcon, moreLabel);
    ui = { rows: new Map(), empty, more, moreIcon, moreLabel };
    chatListUi.set(list, ui);
    return ui;
  }

  function sortedChats(saved: ProjectChat[] | undefined): ProjectChat[] {
    if (!saved || saved.length === 0) return [];
    let sorted = sortedChatsCache.get(saved);
    if (!sorted) {
      // Закреплённые — наверху, дальше самый свежий чат (по последней
      // активности) первым.
      sorted = [...saved].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return (Number(b.ts) || 0) - (Number(a.ts) || 0);
      });
      sortedChatsCache.set(saved, sorted);
    }
    return sorted;
  }

  function renderProjectChats(list: HTMLElement, path: string, query = ""): void {
    const saved = chatsByProject.get(path);
    const sorted = sortedChats(saved);
    const chats = sorted.filter((chat) =>
      !query || `${chat.name || ""}\n${chat.preview || ""}`.toLowerCase().includes(query)
    );
    // Only rows created here are managed: the shared panel list can sit in the
    // same container and must never be reordered or dropped.
    const ui = chatListUiFor(list, path);
    const expanded = !query && expandedChatLists.has(path);
    const visibleChats = query || expanded ? chats : chats.slice(0, PROJECT_CHATS_VISIBLE_LIMIT);
    const keep = new Set<string>();
    const managed: HTMLElement[] = [];
    for (const chat of visibleChats) {
      keep.add(chat.id);
      let row = ui.rows.get(chat.id);
      if (!row) {
        row = chatRow(path, chat);
        ui.rows.set(chat.id, row);
      }
      updateChatRow(row, path, chat);
      managed.push(row);
    }
    for (const [id, row] of ui.rows) {
      if (keep.has(id)) continue;
      row.remove();
      ui.rows.delete(id);
    }
    if (!chats.length) {
      let text: string;
      if (chatLoadsFailed.has(path)) text = "Не удалось загрузить чаты.";
      else if (!saved) text = "Загрузка чатов…";
      else text = query ? "Ничего не найдено" : "Пока нет чатов";
      if (ui.empty.textContent !== text) ui.empty.textContent = text;
      managed.push(ui.empty);
    } else if (ui.empty.parentElement === list) {
      ui.empty.remove();
    }
    // Первые PROJECT_CHATS_VISIBLE_LIMIT чатов видны всегда, остальные —
    // по кнопке «Показать ещё». Поиск показывает все совпадения.
    const showMore = !query && chats.length > PROJECT_CHATS_VISIBLE_LIMIT;
    if (showMore) {
      const hiddenCount = chats.length - visibleChats.length;
      const label = expanded ? "Свернуть" : `Показать ещё · ${hiddenCount}`;
      if (ui.moreLabel.textContent !== label) {
        ui.moreLabel.textContent = label;
        ui.more.setAttribute("aria-label", label);
      }
      const iconName = expanded ? "expand_less" : "expand_more";
      if (ui.moreIcon.textContent !== iconName) ui.moreIcon.textContent = iconName;
      managed.push(ui.more);
    } else if (ui.more.parentElement === list) {
      ui.more.remove();
    }
    // Переставляем только узлы, которые реально стоят не на своём месте.
    let previous: Element | null = null;
    for (const element of managed) {
      const expected: Element | null = previous ? previous.nextElementSibling : list.firstElementChild;
      if (expected !== element) {
        if (previous) previous.after(element);
        else list.insertBefore(element, list.firstElementChild);
      }
      previous = element;
    }
  }

  function renderTree(): void {
    const paths = new Set(folders.map(({ path }) => path));
    for (const [path, entry] of treeFolders) {
      if (paths.has(path)) continue;
      entry.section.remove();
      chatListUi.delete(entry.list);
      dirtyChatLists.delete(path);
      treeFolders.delete(path);
    }

    folders.forEach((folder, index) => {
      const { path, expanded } = folder;
      let entry = treeFolders.get(path);
      if (!entry) {
        const section = document.createElement("section");
        const heading = document.createElement("div");
        heading.className = "desktop-project-row";
        const list = document.createElement("div");
        list.className = "desktop-project-chats agents-list is-v2";
        const name = nameOf(path);
        const { row, toggle, folderIcon: glyph, runDot } = folderToggle(path, expanded, "");
        const addChat = button("icon-btn desktop-add-chat", `Новый чат в ${name}`, () => openProject(path, { type: "newChat" }));
        addChat.title = "Новый чат";
        addChat.append(icon("add"));
        const colorBtn = button("icon-btn desktop-folder-color-btn", `Настройки папки ${name}`, () => {
          toggleFolderMenu(path, colorBtn);
        });
        colorBtn.title = "Настройки папки";
        colorBtn.setAttribute("aria-haspopup", "menu");
        colorBtn.setAttribute("aria-expanded", "false");
        colorBtn.append(icon("settings"));
        heading.append(row, colorBtn, addChat);
        section.append(heading, list);
        setupFolderDrag(heading, path);
        entry = { section, heading, row, toggle, colorBtn, folderIcon: glyph, runDot, list };
        treeFolders.set(path, entry);
      }

      const { section, row, toggle, list } = entry;
      list.id = `desktopProjectChats-${index}`;
      toggle.setAttribute("aria-controls", list.id);
      const live = path === activePath;
      if (live) {
        row.setAttribute("aria-current", "true");
        if (sharedChatPane.parentElement !== list) list.replaceChildren(sharedChatPane);
      } else {
        row.removeAttribute("aria-current");
      }
      positionChild(projectTree, section, index);
      updateProjectTreeFolder(path, entry.live !== live, folder);
      entry.live = live;
    });
  }

  function updateProjectTreeFolder(path: string, refreshChats = false, knownFolder?: ProjectFolder): void {
    const folder = knownFolder ?? folders.find((item) => item.path === path);
    const entry = treeFolders.get(path);
    if (!folder || !entry) return;
    const { toggle, list, colorBtn } = entry;
    toggle.disabled = savingFolders.has(path);
    toggle.title = folder.expanded ? "Свернуть проект" : "Развернуть проект";
    toggle.setAttribute("aria-expanded", String(folder.expanded));
    list.hidden = !folder.expanded;
    applyFolderColor(path, folder.color);
    colorBtn.setAttribute(
      "aria-label",
      folder.color
        ? `Настройки папки ${nameOf(path)}: цвет ${FOLDER_COLOR_LABELS[folder.color] || folder.color}`
        : `Настройки папки ${nameOf(path)}`
    );
    updateFolderStatus(path, folder.expanded);
    if (folder.expanded && path !== activePath) {
      if (refreshChats || dirtyChatLists.has(path)) {
        dirtyChatLists.delete(path);
        renderProjectChats(list, path, chatQuery);
      }
    } else if (refreshChats) {
      dirtyChatLists.add(path);
    }
  }

  function loadSavedChats(path: string): void {
    if (chatsByProject.has(path) || loadingChats.has(path)) return;
    loadingChats.add(path);
    chatLoadsFailed.delete(path);
    void core.invoke<ProjectChat[]>("project_chats", { path }).then((chats) => {
      if (!chatsByProject.has(path)) chatsByProject.set(path, chats);
    }).catch((error: unknown) => {
      chatLoadsFailed.add(path);
      showError(error);
    }).finally(() => {
      loadingChats.delete(path);
      updateProjectTreeFolder(path, true);
    });
  }

  /**
   * Общий файл сессии проекта изменила другая версия Harbor (VS Code,
   * JetBrains, другая вкладка) — перечитываем сохранённые чаты. У активного
   * проекта список приходит из hostToWebview/agentsList sidecar'а.
   */
  function refreshSavedChats(path: string): void {
    if (!folders.some((folder) => folder.path === path)) return;
    if (path === activePath) return;
    void core.invoke<ProjectChat[]>("project_chats", { path }).then((chats) => {
      chatsByProject.set(path, chats);
      chatLoadsFailed.delete(path);
      updateProjectTreeFolder(path, true);
    }).catch(() => undefined);
  }

  function applyProjects(projects: ProjectsSnapshot): void {
    folders = projects.folders;
    renderTree();
    folders.filter(({ expanded }) => expanded).forEach(({ path }) => loadSavedChats(path));
  }

  async function toggleProject(path: string, expanded: boolean): Promise<void> {
    if (savingFolders.has(path)) return;
    const folder = folders.find((item) => item.path === path);
    if (!folder || folder.expanded === expanded) return;
    const previous = folder.expanded;
    savingFolders.add(path);
    folder.expanded = expanded;
    updateProjectTreeFolder(path, true);
    if (expanded) loadSavedChats(path);
    try {
      await core.invoke("set_project_expanded", { path, expanded });
    } catch (error) {
      const current = folders.find((item) => item.path === path);
      if (current) current.expanded = previous;
      updateProjectTreeFolder(path, true);
      showError(error);
    } finally {
      savingFolders.delete(path);
      updateProjectTreeFolder(path);
    }
  }

  function useWorkspace(workspace: WorkspaceInfo | null | undefined, action?: PanelMessage): void {
    syncTopActions();
    if (!workspace) return;
    if (workspace.generation == null || workspace.generation === generation) {
      applyProjects(workspace.projects);
      showStatus();
      if (action) postMessage(action);
      return;
    }
    generation = workspace.generation;
    projectPaths.set(generation, workspace.path);
    projectTransition = { workspace, action, messages: [], timer: setTimeout(() => {
      failProjectTransition("Не удалось загрузить чат. Откройте проект повторно в списке «Проекты».");
    }, 15_000) };
    workspaceShell.inert = true;
    settingsScreen.inert = true;
    settings.disabled = true;
    requestProjectChat(action || { type: "ready", surface: "panel" });
  }

  function requestProjectChat(message: PanelMessage): void {
    const transition = projectTransition;
    void core.invoke("panel_message", { generation, message, reveal: message.type === "ready" }).catch((error: unknown) => {
      if (projectTransition === transition) failProjectTransition(error);
    });
  }

  function takeProjectTransition(): ProjectTransition | undefined {
    const transition = projectTransition;
    if (transition) clearTimeout(transition.timer);
    projectTransition = undefined;
    workspaceShell.inert = false;
    settingsScreen.inert = false;
    return transition;
  }

  function failProjectTransition(error: unknown): void {
    const transition = takeProjectTransition();
    generation = null;
    delete html.dataset.desktopReady;
    settings.disabled = true;
    if (transition) {
      activePath = undefined;
      activeAgentId = undefined;
      applyProjects(transition.workspace.projects);
    }
    showError(error);
    flushNavigation();
    syncTopActions();
  }

  function receivePanelMessage(message: HostMessage): void {
    if (!projectTransition) {
      handlePanelMessage(message);
      return;
    }
    if (message.type !== "showChat") {
      projectTransition.messages.push(message);
      return;
    }
    if (projectTransition.action?.type === "openAgent" &&
        message.agentId !== projectTransition.action.agentId) return;

    const transition = takeProjectTransition();
    if (!transition) return;
    // Keep outgoing rows in their project snapshot. Mount the shared list in
    // the destination only after it has consumed that project's agents. The
    // list remounts into an empty container, which the shared panel would
    // stagger-animate — mark it silent so switching projects does not redraw
    // the chat list with a fade/lift.
    sharedChatPane.remove();
    sharedChatList.setAttribute("data-no-enter-anim", "");
    sharedChatList.replaceChildren();
    activePath = transition.workspace.path;
    activeAgentId = message.agentId;
    try {
      for (const buffered of transition.messages) handlePanelMessage(buffered);
      applyProjects(transition.workspace.projects);
      showStatus(transition.notice);
      handlePanelMessage(message);
    } finally {
      sharedChatList.removeAttribute("data-no-enter-anim");
    }
    flushNavigation();
    showNextApproval();
    syncTopActions();
    onProjectChanged();
  }

  async function changeProject(path: string, action?: PanelMessage): Promise<void> {
    switching = true;
    workspaceShell.inert = true;
    settingsScreen.inert = true;
    try {
      useWorkspace(await core.invoke<WorkspaceInfo | null>("select_project", { path }), action);
    } catch (error) {
      showError(error);
    } finally {
      switching = false;
      if (!projectTransition) {
        workspaceShell.inert = false;
        settingsScreen.inert = false;
      }
      flushNavigation();
      showNextApproval();
    }
  }

  async function chooseWorkspace(): Promise<void> {
    if (switching || projectTransition) return;
    switching = true;
    try {
      useWorkspace(await core.invoke<WorkspaceInfo | null>("choose_workspace"));
    } catch (error) {
      showError(error);
    } finally {
      switching = false;
      flushNavigation();
      showNextApproval();
    }
  }

  function openProject(path: string, action?: PanelMessage): void | Promise<void> {
    if (switching || projectTransition) {
      queuedNavigation = { path, action };
      return;
    }
    if (path === activePath && generation !== null) {
      if (action) postMessage(action);
      else if (activeAgentId && workspaceShell.hidden) postMessage({ type: "openAgent", agentId: activeAgentId });
      return;
    }
    return changeProject(path, action);
  }

  function flushNavigation(): void {
    if (!queuedNavigation || switching || projectTransition) return;
    const { path, action } = queuedNavigation;
    queuedNavigation = undefined;
    void openProject(path, action);
  }

  function showNextApproval(): void {
    if (pendingApproval || approval.open || switching || projectTransition) return;
    const index = approvalQueue.findIndex((request) => request.generation === generation);
    if (index === -1) return;
    const [next] = approvalQueue.splice(index, 1);
    pendingApproval = next;
    byId("desktopApprovalTool").textContent = next.toolName;
    byId("desktopApprovalDetails").textContent = next.preview;
    approval.returnValue = "deny";
    approval.showModal();
  }

  approval.addEventListener("close", () => {
    if (!pendingApproval) return;
    void core.invoke("panel_message", {
      generation: pendingApproval.generation,
      message: {
        type: "toolApprovalResult",
        requestId: pendingApproval.requestId,
        approved: approval.returnValue === "approve",
      },
    }).catch(showError);
    pendingApproval = undefined;
    showNextApproval();
  });

  function mountChatFilter(): void {
    if (chatFilter) return;
    chatFilter = sharedChatPane.querySelector<HTMLElement>(".agents-filter");
    if (!chatFilter) return;
    projectTree.before(chatFilter);
    const input = find<HTMLInputElement>(chatFilter, "input");
    // The shared rail refreshes its localized caption when it repaints.
    const labelChatFilter = () => {
      if (input.placeholder !== "Поиск чатов") input.placeholder = "Поиск чатов";
      if (input.getAttribute("aria-label") !== "Поиск чатов") input.setAttribute("aria-label", "Поиск чатов");
    };
    labelChatFilter();
    new MutationObserver(labelChatFilter).observe(input, {
      attributes: true,
      attributeFilter: ["placeholder", "aria-label"],
    });

    let chatFilterTimer: number | null = null;
    let chatFilterFrame: number | null = null;
    const applyUpdate = () => {
      const next = input.value.trim().toLowerCase();
      if (next === chatQuery) return;
      chatQuery = next;
      for (const folder of folders) {
        if (chatQuery) loadSavedChats(folder.path);
        updateProjectTreeFolder(folder.path, true, folder);
      }
    };
    const scheduleUpdate = (immediate = false) => {
      if (chatFilterTimer !== null) {
        window.clearTimeout(chatFilterTimer);
        chatFilterTimer = null;
      }
      if (chatFilterFrame !== null) {
        cancelAnimationFrame(chatFilterFrame);
        chatFilterFrame = null;
      }
      if (immediate) {
        applyUpdate();
        return;
      }
      chatFilterTimer = window.setTimeout(() => {
        chatFilterTimer = null;
        chatFilterFrame = window.requestAnimationFrame(() => {
          chatFilterFrame = null;
          applyUpdate();
        });
      }, 140);
    };
    input.addEventListener("input", () => scheduleUpdate());
    input.addEventListener("keydown", (keyEvent) => {
      if (keyEvent.key === "Escape") scheduleUpdate(true);
    });
  }

  // ---- Изменение ширины левой и правой панелей ------------------------------

  const LEFT_PANEL_WIDTH_KEY = "harbor.desktop.leftPanelWidth";
  const RIGHT_PANEL_WIDTH_KEY = "harbor.desktop.rightPanelWidth";
  const LEFT_PANEL_MIN_WIDTH = 200;
  const LEFT_PANEL_MAX_WIDTH = 520;
  const RIGHT_PANEL_MIN_WIDTH = 260;
  const RIGHT_PANEL_MAX_WIDTH = 1200;
  /** Минимум места, который всегда остаётся центральной колонке при ресайзе. */
  const RESIZE_CHAT_MIN_WIDTH = 320;

  function readStoredWidth(key: string): number | null {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const value = Number(raw);
      return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
      return null;
    }
  }

  function storeWidth(key: string, width: number): void {
    try {
      localStorage.setItem(key, String(Math.round(width)));
    } catch {
      /* localStorage недоступен — ширина просто не запомнится */
    }
  }

  function clampLeftPanelWidth(width: number): number {
    const max = Math.min(
      LEFT_PANEL_MAX_WIDTH,
      Math.max(LEFT_PANEL_MIN_WIDTH, window.innerWidth * 0.5)
    );
    return Math.round(Math.min(max, Math.max(LEFT_PANEL_MIN_WIDTH, width)));
  }

  function clampRightPanelWidth(width: number): number {
    const max = Math.min(
      RIGHT_PANEL_MAX_WIDTH,
      Math.max(
        RIGHT_PANEL_MIN_WIDTH,
        window.innerWidth - LEFT_PANEL_MIN_WIDTH - RESIZE_CHAT_MIN_WIDTH
      )
    );
    return Math.round(Math.min(max, Math.max(RIGHT_PANEL_MIN_WIDTH, width)));
  }

  function applyLeftPanelWidth(width: number): number {
    const next = clampLeftPanelWidth(width);
    html.style.setProperty("--desktop-rail-width", `${next}px`);
    return next;
  }

  function applyRightPanelWidth(width: number): number {
    const next = clampRightPanelWidth(width);
    html.style.setProperty("--desktop-dock-width", `${next}px`);
    return next;
  }

  function leftPanelWidth(): number {
    const measured = agentsScreen.getBoundingClientRect().width;
    if (measured > 0) return measured;
    const fromCss = parseFloat(html.style.getPropertyValue("--desktop-rail-width"));
    return Number.isFinite(fromCss) && fromCss > 0 ? fromCss : 280;
  }

  function rightPanelWidth(): number {
    const measured = sidePanel.getBoundingClientRect().width;
    if (measured > 0) return measured;
    const fromCss = parseFloat(html.style.getPropertyValue("--desktop-dock-width"));
    return Number.isFinite(fromCss) && fromCss > 0 ? fromCss : 560;
  }

  /** Перетаскивание ручки: growDirection=+1 — вправо панель растёт, -1 — сужается. */
  function enableDragResize(
    handle: HTMLDivElement,
    growDirection: 1 | -1,
    getWidth: () => number,
    applyWidth: (width: number) => number,
    storageKey: string
  ): void {
    const syncAria = (width: number) => {
      handle.setAttribute("aria-valuenow", String(Math.round(width)));
    };

    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      html.classList.add("desktop-resizing");
      const startX = event.clientX;
      const startWidth = getWidth();
      let width = startWidth;
      const onMove = (move: PointerEvent) => {
        width = applyWidth(startWidth + growDirection * (move.clientX - startX));
        syncAria(width);
      };
      const onEnd = () => {
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onEnd);
        handle.removeEventListener("pointercancel", onEnd);
        if (handle.hasPointerCapture(event.pointerId)) {
          handle.releasePointerCapture(event.pointerId);
        }
        html.classList.remove("desktop-resizing");
        storeWidth(storageKey, width);
        // Терминал и общая панель пересчитывают размер по window resize.
        window.dispatchEvent(new Event("resize"));
      };
      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onEnd);
      handle.addEventListener("pointercancel", onEnd);
    });

    handle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step = event.shiftKey ? 48 : 16;
      const delta = event.key === "ArrowRight" ? step : -step;
      const width = applyWidth(getWidth() + growDirection * delta);
      storeWidth(storageKey, width);
      syncAria(width);
      window.dispatchEvent(new Event("resize"));
    });

    syncAria(getWidth());
  }

  function setupPanelResizers(): void {
    const storedLeft = readStoredWidth(LEFT_PANEL_WIDTH_KEY);
    if (storedLeft !== null) applyLeftPanelWidth(storedLeft);
    const storedRight = readStoredWidth(RIGHT_PANEL_WIDTH_KEY);
    if (storedRight !== null) applyRightPanelWidth(storedRight);

    const makeHandle = (className: string, label: string, min: number, max: number) => {
      const handle = document.createElement("div");
      handle.className = `desktop-resizer ${className}`;
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");
      handle.setAttribute("aria-label", label);
      handle.setAttribute("aria-valuemin", String(min));
      handle.setAttribute("aria-valuemax", String(max));
      handle.tabIndex = 0;
      return handle;
    };

    const railHandle = makeHandle(
      "desktop-rail-resizer",
      "Изменить ширину левой панели",
      LEFT_PANEL_MIN_WIDTH,
      LEFT_PANEL_MAX_WIDTH
    );
    agentsScreen.append(railHandle);
    enableDragResize(
      railHandle,
      1,
      leftPanelWidth,
      applyLeftPanelWidth,
      LEFT_PANEL_WIDTH_KEY
    );

    const dockHandle = makeHandle(
      "desktop-dock-resizer",
      "Изменить ширину правой панели",
      RIGHT_PANEL_MIN_WIDTH,
      RIGHT_PANEL_MAX_WIDTH
    );
    sidePanel.append(dockHandle);
    enableDragResize(
      dockHandle,
      -1,
      rightPanelWidth,
      applyRightPanelWidth,
      RIGHT_PANEL_WIDTH_KEY
    );

    // После изменения окна сохранённая ширина не должна вытеснить чат.
    window.addEventListener("resize", () => {
      const railValue = parseFloat(html.style.getPropertyValue("--desktop-rail-width"));
      if (Number.isFinite(railValue) && railValue > 0) applyLeftPanelWidth(railValue);
      const dockValue = parseFloat(html.style.getPropertyValue("--desktop-dock-width"));
      if (Number.isFinite(dockValue) && dockValue > 0) applyRightPanelWidth(dockValue);
    });
  }

  // ---- Верхний правый угол: кнопка правой панели --------------------------

  function syncTopActions(): void {
    const ready = html.dataset.desktopReady !== undefined;
    topActions.hidden = !(ready && Boolean(activePath) && !chatScreen.hidden);
  }

  /** Активная вкладка панели и выбранная область «Изменений». */
  function syncDockButtons(): void {
    for (const tab of tabs) {
      const active = tab.id === activeTabId;
      tab.item.classList.toggle("is-active", active);
      tab.button.classList.toggle("is-active", active);
      tab.button.setAttribute("aria-selected", String(active));
    }
    const activeTab = tabs.find((tab) => tab.id === activeTabId);
    const changesActive = activeTab?.kind === "changes";
    for (const item of scopeItems) {
      const active = changesActive && item.dataset.scope === changesScope;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    }
    const open = activeTabId !== null || launcherOpen;
    dockToggle.classList.toggle("is-active", open);
    dockToggle.setAttribute("aria-expanded", String(open));
    rememberActiveDock();
    scheduleDockPersist();
  }

  function numberFromStat(text: string | null | undefined): number {
    const value = Number(String(text || "").replace(/[^0-9]/g, ""));
    return Number.isFinite(value) ? value : 0;
  }

  /** Файлы, затронутые в текущем чате: review-карточки + правки инструментов агента. */
  function collectChatChanges(
    projectFiles: ProjectChangeFile[],
    chatPaths: string[]
  ): ProjectChangeFile[] {
    const projectByPath = new Map(projectFiles.map((file) => [file.path, file]));
    const byPath = new Map<string, ProjectChangeFile>();
    const add = (path: string, added: number, removed: number) => {
      const known = projectByPath.get(path);
      const previous = byPath.get(path);
      byPath.set(path, {
        path,
        status: known?.status,
        added: known ? known.added : Math.max(previous?.added || 0, added),
        removed: known ? known.removed : Math.max(previous?.removed || 0, removed),
      });
    };
    for (const row of document.querySelectorAll("#messages .review-file")) {
      const path = row.querySelector(".review-file-path")?.textContent?.trim();
      if (!path) continue;
      add(
        path,
        numberFromStat(row.querySelector(".review-file-stats .add")?.textContent),
        numberFromStat(row.querySelector(".review-file-stats .del")?.textContent)
      );
    }
    for (const path of chatPaths) {
      add(path, 0, 0);
    }
    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  async function collectProjectChanges(): Promise<ProjectChangeFile[]> {
    if (!activePath) return [];
    const files = await core.invoke<ProjectChangeFile[]>("project_changes", { path: activePath });
    return Array.isArray(files) ? files : [];
  }

  function setViewerMessage(text: string, action?: { label: string; run: () => void }): void {
    changesViewer.replaceChildren();
    const note = document.createElement("div");
    note.className = "desktop-changes-empty";
    const line = document.createElement("div");
    line.textContent = text;
    note.append(line);
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "desktop-changes-empty-action";
      button.textContent = action.label;
      button.addEventListener("click", action.run);
      note.append(button);
    }
    changesViewer.append(note);
  }

  function renderChangesList(): void {
    changesList.replaceChildren();
    for (const file of changesFiles) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "desktop-changes-file";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", file.path === selectedChangePath ? "true" : "false");
      row.title = file.path;
      const pathLabel = document.createElement("span");
      pathLabel.className = "desktop-changes-file-path";
      pathLabel.textContent = file.path;
      const stats = document.createElement("span");
      stats.className = "desktop-changes-file-stats";
      stats.innerHTML = `<span class="add">+${file.added || 0}</span> <span class="del">−${file.removed || 0}</span>`;
      row.append(pathLabel, stats);
      row.addEventListener("click", () => {
        void selectChangeFile(file.path);
      });
      changesList.append(row);
    }
    const added = changesFiles.reduce((sum, file) => sum + (file.added || 0), 0);
    const removed = changesFiles.reduce((sum, file) => sum + (file.removed || 0), 0);
    changesSummary.innerHTML =
      `Файлов: ${changesFiles.length}` +
      (changesFiles.length ? ` · <span class="add">+${added}</span> <span class="del">−${removed}</span>` : "");
    for (const button of changesMode.querySelectorAll<HTMLButtonElement>("button[data-mode]")) {
      button.setAttribute("aria-pressed", button.dataset.mode === diffMode ? "true" : "false");
    }
  }

  function renderCurrentDiff(): void {
    if (!currentDiff) return;
    renderFileDiff(
      changesViewer,
      currentDiff.path,
      currentDiff.payload,
      diffMode,
      {
        accepted: acceptedHunkIds,
        onAccept: (hunk: DiffHunk) => {
          if (acceptedHunkIds.has(hunk.id)) acceptedHunkIds.delete(hunk.id);
          else acceptedHunkIds.add(hunk.id);
          renderCurrentDiff();
        },
        onReject: (hunk: DiffHunk) => {
          void rejectHunk(hunk);
        },
      },
      {
        onAdd: (note) => addDiffNote(activeChangesTab(), note, changesNotesUi.render),
      }
    );
  }

  async function refreshChangeStats(): Promise<void> {
    if (!activePath) return;
    try {
      const projectFiles = await collectProjectChanges();
      const byPath = new Map(projectFiles.map((file) => [file.path, file]));
      changesFiles = changesFiles.map((file) => {
        const fresh = byPath.get(file.path);
        return {
          path: file.path,
          status: fresh?.status ?? file.status,
          added: fresh?.added ?? 0,
          removed: fresh?.removed ?? 0,
        };
      });
      renderChangesList();
    } catch {
      // Список обновится при следующем открытии диалога.
    }
  }

  async function rejectHunk(hunk: DiffHunk): Promise<void> {
    const context = currentDiff;
    const projectPath = activePath;
    if (!context || !projectPath || hunkActionPending) return;
    hunkActionPending = true;
    try {
      const ops = computeLineDiff(context.payload.old, context.payload.new);
      const content = textWithRevertedHunks(context.payload, ops, new Set([hunk.id]));
      await core.invoke("write_file_content", {
        path: projectPath,
        file: context.path,
        content,
        expected: context.payload.new,
        removeIfEmpty: !context.payload.oldExists && content.length === 0,
      });
      acceptedHunkIds.delete(hunk.id);
      await refreshChangeStats();
      if (activePath === projectPath && selectedChangePath === context.path) {
        await selectChangeFile(context.path);
      }
    } catch (error) {
      showError(error);
    } finally {
      hunkActionPending = false;
    }
  }

  async function selectChangeFile(path: string): Promise<void> {
    const projectPath = activePath;
    if (!projectPath) return;
    if (selectedChangePath !== path) acceptedHunkIds = new Set<string>();
    selectedChangePath = path;
    const changesTab = tabs.find((tab) => tab.id === activeTabId && tab.kind === "changes");
    if (changesTab) changesTab.changesSelectedPath = path;
    scheduleDockPersist();
    renderChangesList();
    setViewerMessage("Загрузка изменений…");
    const token = ++changesLoadToken;
    try {
      const diff = await core.invoke<FileDiffPayload>("file_diff", {
        path: projectPath,
        file: path,
      });
      if (token !== changesLoadToken) return;
      currentDiff = { path, payload: diff };
      renderCurrentDiff();
    } catch (error) {
      if (token !== changesLoadToken) return;
      currentDiff = null;
      const message = error instanceof Error ? error.message : String(error);
      setViewerMessage(message);
    }
  }

  async function showChangesTab(
    tab: DockTab,
    scope: ChangesScope,
    preferredPath?: string
  ): Promise<void> {
    if (!activePath) return;
    const projectPath = activePath;
    changesScope = scope;
    tab.changesScope = scope;
    tab.changesStale = false;
    changesNotesUi.render();
    changesTitle.textContent = scope === "chat" ? "Изменения этого чата" : "Все изменения проекта";
    changesFiles = [];
    const keepPath = preferredPath !== undefined ? preferredPath : tab.changesSelectedPath ?? null;
    selectedChangePath = keepPath;
    tab.changesSelectedPath = keepPath;
    currentDiff = null;
    acceptedHunkIds = new Set<string>();
    const token = ++changesLoadToken;
    renderChangesList();
    setViewerMessage("Загрузка списка файлов…");
    try {
      let files: ProjectChangeFile[];
      if (scope === "chat") {
        let projectFiles: ProjectChangeFile[] = [];
        try {
          projectFiles = await collectProjectChanges();
        } catch {
          projectFiles = [];
        }
        let chatPaths: string[] = [];
        try {
          const fromSession = await core.invoke<string[]>("chat_changed_files", {
            path: projectPath,
          });
          chatPaths = Array.isArray(fromSession) ? fromSession : [];
        } catch {
          chatPaths = [];
        }
        files = collectChatChanges(projectFiles, chatPaths);
      } else {
        files = await collectProjectChanges();
      }
      if (token !== changesLoadToken || activePath !== projectPath || !tabs.includes(tab)) return;
      changesFiles = files;
      renderChangesList();
      if (!files.length) {
        if (scope === "chat") {
          setViewerMessage(
            "В этом чате нет изменённых файлов — агент ещё не правил файлы.",
            {
              label: "Показать все изменения проекта",
              run: () => {
                void openChanges("project");
              },
            }
          );
        } else {
          setViewerMessage("В проекте нет незакоммиченных изменений.");
        }
        return;
      }
      const targetPath =
        keepPath && files.some((file) => file.path === keepPath)
          ? keepPath
          : files[0].path;
      await selectChangeFile(targetPath);
    } catch (error) {
      if (token !== changesLoadToken || activePath !== projectPath || !tabs.includes(tab)) return;
      changesFiles = [];
      renderChangesList();
      const message = error instanceof Error ? error.message : String(error);
      setViewerMessage(message);
    }
  }

  function openChanges(scope: ChangesScope, preferredPath?: string): void {
    if (!activePath) return;
    let tab = tabs.find((item) => item.kind === "changes");
    if (!tab) tab = createTab("changes", "Изменения", changesPanel);
    if (tab.changesScope && tab.changesScope !== scope && preferredPath === undefined) {
      tab.changesSelectedPath = null;
    }
    tab.changesScope = scope;
    tab.changesStale = true;
    if (preferredPath !== undefined) tab.changesSelectedPath = preferredPath;
    if (activeTabId === tab.id) {
      void showChangesTab(tab, scope, preferredPath);
    } else {
      activateTab(tab.id);
    }
  }

  // ---- Боковая панель справа: вкладки --------------------------------------

  /** Доступность пунктов стартового экрана. */
  function syncLauncherItems(): void {
    for (const item of launcherItems) {
      item.disabled = !activePath;
    }
  }

  /** Стартовый экран: показывается при открытии панели, пока не выбрана вкладка. */
  function showDockLauncher(): void {
    if (!activePath) return;
    launcherOpen = true;
    activeTabId = null;
    lastDockKind = null;
    html.classList.add("desktop-dock-open");
    html.classList.remove("desktop-dock-changes");
    sidePanel.classList.add("is-open");
    sidePanel.setAttribute("aria-hidden", "false");
    for (const tab of tabs) {
      tab.pane.hidden = true;
      if (tab.kind === "git") gitScreen.hidden = true;
    }
    dockLauncher.hidden = false;
    syncLauncherItems();
    syncDockButtons();
  }

  function tabIcon(kind: TabKind): string {
    switch (kind) {
      case "overview": return "tune";
      case "browser": return "public";
      case "terminal": return "terminal";
      case "changes": return "difference";
      case "git": return "account_tree";
      case "file": return "description";
    }
  }

  function createTab(kind: TabKind, title: string, reusePane?: HTMLElement): DockTab {
    tabSeq += 1;
    const id = tabSeq;
    const item = document.createElement("div");
    item.className = "desktop-dock-tab-item";
    const buttonEl = document.createElement("button");
    buttonEl.type = "button";
    buttonEl.className = "desktop-dock-tab";
    buttonEl.id = `desktopDockTab-${id}`;
    buttonEl.setAttribute("role", "tab");
    buttonEl.setAttribute("aria-selected", "false");
    buttonEl.dataset.kind = kind;
    buttonEl.title = title;
    buttonEl.append(icon(tabIcon(kind)));
    const label = document.createElement("span");
    label.className = "desktop-dock-tab-label";
    label.textContent = title;
    buttonEl.append(label);
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "desktop-dock-tab-close";
    closeBtn.setAttribute("aria-label", `Закрыть вкладку «${title}»`);
    closeBtn.title = "Закрыть вкладку";
    closeBtn.append(icon("close"));
    const pane = reusePane || document.createElement("section");
    pane.classList.add("desktop-dock-pane", `desktop-${kind}-panel`);
    if (!reusePane) pane.id = `desktopDockPane-${id}`;
    pane.setAttribute("role", "tabpanel");
    pane.setAttribute("aria-label", title);
    pane.hidden = true;
    buttonEl.setAttribute("aria-controls", pane.id);
    pane.setAttribute("aria-labelledby", buttonEl.id);
    item.append(buttonEl, closeBtn);
    dockTabsEl.append(item);
    if (!reusePane) dockPanes.append(pane);
    const tab: DockTab = { id, kind, title, sessionKey: currentSessionKey ?? "", item, button: buttonEl, label, pane };
    tabs.push(tab);
    buttonEl.addEventListener("click", () => activateTab(id));
    closeBtn.addEventListener("click", () => closeTab(id));
    return tab;
  }

  function setTabTitle(tab: DockTab, title: string): void {
    tab.title = title;
    tab.label.textContent = title;
    tab.button.title = title;
    tab.pane.setAttribute("aria-label", title);
  }

  function activateTab(id: number): void {
    const tab = tabs.find((item) => item.id === id);
    if (!tab) return;
    activeTabId = id;
    lastDockKind = tab.kind;
    launcherOpen = false;
    dockLauncher.hidden = true;
    tab.item.hidden = false;
    html.classList.add("desktop-dock-open");
    const wide =
      tab.kind === "changes" || tab.kind === "git" || tab.kind === "overview" ||
      tab.kind === "file";
    html.classList.toggle("desktop-dock-changes", wide);
    sidePanel.classList.add("is-open");
    sidePanel.setAttribute("aria-hidden", "false");
    changesPanel.hidden = true;
    gitPanel.hidden = true;
    for (const other of tabs) {
      const active = other.id === id;
      other.item.hidden = false;
      other.pane.hidden = !active;
      if (other.kind === "git") gitScreen.hidden = !active;
    }
    syncDockButtons();
    if (tab.kind === "terminal") {
      fitTerminal(tab);
      tab.terminal?.focus();
    } else if (tab.kind === "git") {
      gitScreen.hidden = false;
      postMessage({ type: "gitPanelRequest" });
    } else if (tab.kind === "overview") {
      void refreshOverview(tab);
    } else if (tab.kind === "browser") {
      tab.browserInput?.focus();
    } else if (tab.kind === "changes") {
      if (tab.changesStale !== false) {
        void showChangesTab(tab, tab.changesScope ?? "chat");
      } else {
        changesScope = tab.changesScope ?? "chat";
        selectedChangePath = tab.changesSelectedPath ?? null;
        changesTitle.textContent =
          changesScope === "chat" ? "Изменения этого чата" : "Все изменения проекта";
        renderChangesList();
        renderCurrentDiff();
      }
      changesNotesUi.render();
    }
  }

  /** Док, которому принадлежит вкладка. */
  function dockOfTab(tab: DockTab): SessionDock | undefined {
    if (currentSessionKey) {
      const current = sessionDocks.get(currentSessionKey);
      if (current && current.tabs.includes(tab)) return current;
    }
    for (const dock of sessionDocks.values()) {
      if (dock.tabs.includes(tab)) return dock;
    }
    return undefined;
  }

  /** Вкладка во всех сессиях (живых и скрытых). */
  function findDockTab(predicate: (tab: DockTab) => boolean): DockTab | undefined {
    for (const tab of tabs) if (predicate(tab)) return tab;
    for (const dock of sessionDocks.values()) {
      for (const tab of dock.tabs) if (predicate(tab)) return tab;
    }
    return undefined;
  }

  /** Снять DOM и завершить процесс вкладки (терминал). */
  function disposeTab(tab: DockTab): void {
    if (tab.kind === "terminal") {
      if (tab.terminalId != null) {
        const sessionId = tab.terminalId;
        tab.terminalId = null;
        void core.invoke("terminal_close", { id: sessionId }).catch(() => {});
      }
      tab.terminalRunning = false;
      tab.terminal?.blur();
    }
    tab.item.remove();
    if (tab.kind === "changes" || tab.kind === "git") tab.pane.hidden = true;
    else tab.pane.remove();
    if (tab.kind === "git") gitScreen.hidden = true;
    if (tab.kind === "browser") {
      tab.browserLoadToken = (tab.browserLoadToken ?? 0) + 1;
      tab.browserCleanup?.();
      tab.browserCleanup = undefined;
    }
  }

  function closeTabInDock(dock: SessionDock, id: number): void {
    const index = dock.tabs.findIndex((item) => item.id === id);
    if (index === -1) return;
    const [tab] = dock.tabs.splice(index, 1);
    disposeTab(tab);
    if (tab.sessionKey !== currentSessionKey) {
      // Скрытая сессия: убираем вкладку только из её состояния.
      if (dock.activeTabId === id) {
        dock.activeTabId = null;
        const next = dock.tabs[Math.min(index, dock.tabs.length - 1)];
        if (next) dock.activeTabId = next.id;
        else {
          dock.lastDockKind = null;
          dock.launcherOpen = false;
        }
      }
      scheduleDockPersist();
      return;
    }
    if (activeTabId !== id) {
      syncDockButtons();
      return;
    }
    activeTabId = null;
    const next = tabs[Math.min(index, tabs.length - 1)];
    if (next) {
      activateTab(next.id);
      return;
    }
    // Последнюю вкладку закрыли крестиком — панель закроется, а следующее
    // открытие покажет стартовый экран, а не воскресит закрытую вкладку.
    lastDockKind = null;
    launcherOpen = false;
    hideDockUi();
    syncDockButtons();
  }

  function closeTab(id: number): void {
    const tab = tabs.find((item) => item.id === id);
    if (tab) {
      const dock = dockOfTab(tab);
      if (dock) closeTabInDock(dock, id);
      return;
    }
    for (const dock of sessionDocks.values()) {
      if (dock.tabs.some((item) => item.id === id)) {
        closeTabInDock(dock, id);
        return;
      }
    }
  }

  /** Скрыть правую панель, не трогая вкладки (они остаются в состоянии сессии). */
  function hideDockUi(): void {
    launcherOpen = false;
    dockLauncher.hidden = true;
    changesPanel.hidden = true;
    gitPanel.hidden = true;
    gitScreen.hidden = true;
    html.classList.remove("desktop-dock-open", "desktop-dock-changes");
    sidePanel.classList.remove("is-open");
    sidePanel.setAttribute("aria-hidden", "true");
    closeDockMenu();
  }

  function closeDock(): void {
    if (!tabs.length && !launcherOpen && !sidePanel.classList.contains("is-open")) return;
    for (const tab of [...tabs]) disposeTab(tab);
    tabs.length = 0;
    activeTabId = null;
    hideDockUi();
    syncDockButtons();
  }

  // ---- Правая панель по сессиям (проект + чат) ------------------------------

  function dockSessionKey(path: string, agentId: string): string {
    return `${path}\u0000${agentId}`;
  }

  function activeSessionKey(): string | null {
    if (!activePath || !activeAgentId) return null;
    return dockSessionKey(activePath, activeAgentId);
  }

  /** Записать текущие поля панели в состояние активной сессии. */
  function rememberActiveDock(): void {
    if (!currentSessionKey) return;
    const dock = sessionDocks.get(currentSessionKey);
    if (!dock) return;
    dock.tabs = tabs;
    dock.activeTabId = activeTabId;
    dock.lastDockKind = lastDockKind;
    dock.launcherOpen = launcherOpen;
  }

  function captureSavedDock(dock: SessionDock): SavedDockSession {
    const savedTabs: SavedDockTab[] = [];
    for (const tab of dock.tabs) {
      if (tab.kind === "overview") savedTabs.push({ kind: "overview" });
      else if (tab.kind === "file") {
        savedTabs.push({
          kind: "file",
          title: tab.title,
          ...(tab.filePath ? { filePath: tab.filePath } : {}),
          fileMode: tab.fileMode,
        });
      } else if (tab.kind === "changes") {
        savedTabs.push({
          kind: "changes",
          scope: tab.changesScope ?? "chat",
          ...(tab.changesSelectedPath ? { selectedPath: tab.changesSelectedPath } : {}),
        });
      } else if (tab.kind === "git") savedTabs.push({ kind: "git" });
      else if (tab.kind === "terminal") savedTabs.push({ kind: "terminal", title: tab.title });
      else if (tab.kind === "browser") {
        const history: BrowserHistory = tab.browserHistory
          ? { entries: [...tab.browserHistory.entries], index: tab.browserHistory.index }
          : { entries: [], index: -1 };
        const url =
          (tab.browserInput?.value || "").trim() ||
          (history.index >= 0 ? history.entries[history.index] : "");
        savedTabs.push({
          kind: "browser",
          title: tab.title,
          history,
          ...(url ? { url } : {}),
        });
      }
    }
    const activeIndex =
      dock.activeTabId != null ? dock.tabs.findIndex((tab) => tab.id === dock.activeTabId) : -1;
    return {
      tabs: savedTabs,
      active: activeIndex >= 0 ? activeIndex : null,
      lastKind: dock.lastDockKind,
      open: dock.activeTabId !== null || dock.launcherOpen,
    };
  }

  function scheduleDockPersist(): void {
    if (!dockStateLoaded) return;
    if (dockPersistTimer != null) window.clearTimeout(dockPersistTimer);
    dockPersistTimer = window.setTimeout(() => {
      dockPersistTimer = null;
      void persistDockState();
    }, 200);
  }

  async function persistDockState(): Promise<void> {
    if (!dockStateLoaded) return;
    rememberActiveDock();
    const out: Record<string, SavedDockSession> = {};
    for (const [key, saved] of savedDocks) out[key] = saved;
    for (const [key, dock] of sessionDocks) out[key] = captureSavedDock(dock);
    try {
      await core.invoke("save_dock_state", { sessions: out });
    } catch {
      // Состояние вкладок не сохранилось — панель продолжает работать.
    }
  }

  async function loadDockState(): Promise<void> {
    try {
      const raw = await core.invoke<Record<string, SavedDockSession>>("load_dock_state");
      if (raw && typeof raw === "object") {
        for (const [key, value] of Object.entries(raw)) {
          if (value && Array.isArray((value as SavedDockSession).tabs)) {
            savedDocks.set(key, value as SavedDockSession);
          }
        }
      }
    } catch {
      // Без сохранённого состояния панель откроется пустой.
    }
    dockStateLoaded = true;
  }

  function restoreDockTab(desc: SavedDockTab): DockTab | null {
    if (desc.kind === "overview") return buildOverviewTab();
    if (desc.kind === "git") return createTab("git", "Git", gitPanel);
    if (desc.kind === "changes") {
      const tab = createTab("changes", "Изменения", changesPanel);
      tab.changesScope = desc.scope === "project" ? "project" : "chat";
      tab.changesSelectedPath = desc.selectedPath ?? null;
      return tab;
    }
    if (desc.kind === "terminal") {
      const tab = buildTerminalTab(desc.title || `Терминал ${nextTerminalLabel()}`);
      void startTerminal(tab).catch((error: unknown) => {
        closeTab(tab.id);
        showError(error);
      });
      return tab;
    }
    if (desc.kind === "file") {
      const tab = buildFileTab();
      if (desc.fileMode) tab.fileMode = desc.fileMode;
      if (desc.filePath) {
        tab.filePath = desc.filePath;
        setTabTitle(tab, nameOf(desc.filePath));
        if (tab.fileHeadTitle) tab.fileHeadTitle.textContent = desc.filePath;
      }
      return tab;
    }
    if (desc.kind === "browser") {
      return buildBrowserTab({ history: desc.history, url: desc.url });
    }
    return null;
  }

  function restoreSavedDock(saved: SavedDockSession): void {
    lastDockKind = saved.lastKind ?? null;
    if (!saved.open) {
      hideDockUi();
      syncDockButtons();
      return;
    }
    const created: DockTab[] = [];
    for (const desc of saved.tabs) {
      const tab = restoreDockTab(desc);
      if (tab) created.push(tab);
    }
    const live = created.filter((tab) => tabs.includes(tab));
    if (!live.length) {
      if (!tabs.length) showDockLauncher();
      return;
    }
    const requested =
      saved.active != null && saved.active >= 0 && saved.active < created.length
        ? created[saved.active]
        : undefined;
    const active = requested && live.includes(requested) ? requested : live[0];
    activateTab(active.id);
    for (const tab of live) {
      if (tab.kind === "file") {
        void loadFilesForTab(tab);
        if (tab.filePath) void selectFileInTab(tab, tab.filePath);
      }
    }
  }

  /** Спрятать вкладки уходящей сессии, не закрывая терминалы и iframe. */
  function stashActiveSession(): void {
    if (!currentSessionKey) return;
    const dock = sessionDocks.get(currentSessionKey);
    if (dock) {
      dock.tabs = tabs;
      dock.activeTabId = activeTabId;
      dock.lastDockKind = lastDockKind;
      dock.launcherOpen = launcherOpen;
    }
    for (const tab of tabs) {
      tab.item.hidden = true;
      tab.pane.hidden = true;
      // Общие панели «Изменения» и Git понадобятся другой сессии — содержимое
      // «Изменений» перечитаем при возврате к этой вкладке.
      if (tab.kind === "changes") tab.changesStale = true;
      if (tab.kind === "terminal") tab.terminal?.blur();
    }
    changesLoadToken += 1;
    changesPanel.hidden = true;
    gitPanel.hidden = true;
    gitScreen.hidden = true;
    dockLauncher.hidden = true;
    html.classList.remove("desktop-dock-open", "desktop-dock-changes");
    sidePanel.classList.remove("is-open");
    sidePanel.setAttribute("aria-hidden", "true");
    closeDockMenu();
  }

  /** Показать правую панель текущей сессии в её последнем состоянии. */
  function showSessionDock(): void {
    if (!currentSessionKey) return;
    const dock = sessionDocks.get(currentSessionKey);
    if (!dock) return;
    for (const tab of tabs) tab.item.hidden = false;
    if (activeTabId !== null && tabs.some((tab) => tab.id === activeTabId)) {
      activateTab(activeTabId);
      return;
    }
    if (launcherOpen) {
      showDockLauncher();
      return;
    }
    hideDockUi();
    syncDockButtons();
  }

  /** Смена чата или проекта: у каждой сессии свои вкладки правой панели. */
  function syncDockToActiveSession(): void {
    const nextKey = activeSessionKey();
    if (nextKey === currentSessionKey) return;
    if (currentSessionKey !== null) stashActiveSession();
    currentSessionKey = nextKey;
    if (nextKey === null) {
      tabs = [];
      activeTabId = null;
      lastDockKind = null;
      launcherOpen = false;
      hideDockUi();
      syncDockButtons();
      return;
    }
    const existing = sessionDocks.get(nextKey);
    if (existing) {
      tabs = existing.tabs;
      activeTabId = existing.activeTabId;
      lastDockKind = existing.lastDockKind;
      launcherOpen = existing.launcherOpen;
      showSessionDock();
      return;
    }
    const dock: SessionDock = {
      tabs: [],
      activeTabId: null,
      lastDockKind: null,
      launcherOpen: false,
    };
    sessionDocks.set(nextKey, dock);
    tabs = dock.tabs;
    activeTabId = null;
    lastDockKind = null;
    launcherOpen = false;
    const saved = savedDocks.get(nextKey);
    if (saved) {
      savedDocks.delete(nextKey);
      restoreSavedDock(saved);
    } else {
      hideDockUi();
      syncDockButtons();
    }
    scheduleDockPersist();
  }

  /** Освободить живые сессии (проект убран/сброшен), сохранив их вкладки на диске. */
  function releaseDockSessions(filter?: (key: string) => boolean): void {
    rememberActiveDock();
    let currentAffected = false;
    for (const [key, dock] of [...sessionDocks.entries()]) {
      if (filter && !filter(key)) continue;
      savedDocks.set(key, captureSavedDock(dock));
      for (const tab of [...dock.tabs]) disposeTab(tab);
      dock.tabs.length = 0;
      dock.activeTabId = null;
      dock.launcherOpen = false;
      sessionDocks.delete(key);
      if (key === currentSessionKey) currentAffected = true;
    }
    if (currentAffected) {
      currentSessionKey = null;
      tabs = [];
      activeTabId = null;
      lastDockKind = null;
      launcherOpen = false;
      changesLoadToken += 1;
      hideDockUi();
      syncDockButtons();
    }
    scheduleDockPersist();
  }

  /** Смена проекта/чата: показываем вкладки сессии, сохранённые для этой пары. */
  function onProjectChanged(): void {
    syncDockToActiveSession();
  }

  function ensureTerminal(tab: DockTab, body: HTMLElement): Terminal {
    if (tab.terminal) return tab.terminal;
    const fit = new FitAddon();
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", ui-monospace, monospace',
      fontSize: 12,
      cursorBlink: true,
      theme: {
        background: "#ffffff",
        foreground: "#303238",
        cursor: "#303238",
        selectionBackground: "#d6d7d8",
      },
    });
    term.loadAddon(fit);
    term.open(body);
    term.onData((data) => {
      if (tab.terminalId == null) return;
      void core.invoke("terminal_write", { id: tab.terminalId, data }).catch(() => {});
    });
    term.onResize(({ cols, rows }) => {
      if (tab.terminalId == null) return;
      void core.invoke("terminal_resize", { id: tab.terminalId, cols, rows }).catch(() => {});
    });
    tab.terminal = term;
    tab.terminalFit = fit;
    return term;
  }

  function fitTerminal(tab: DockTab): void {
    try {
      tab.terminalFit?.fit();
    } catch {
      // Панель ещё скрыта и не имеет размеров.
    }
  }

  async function startTerminal(tab: DockTab): Promise<void> {
    const projectPath = activePath;
    const body = tab.terminalBody;
    if (!projectPath || !body) return;
    const term = ensureTerminal(tab, body);
    terminalSessionSeq += 1;
    const id = terminalSessionSeq;
    tab.terminalId = id;
    tab.terminalRunning = true;
    if (tab.terminalProject) tab.terminalProject.textContent = projectPath;
    term.reset();
    if (activeTabId === tab.id) fitTerminal(tab);
    try {
      await core.invoke("terminal_open", {
        path: projectPath,
        cols: term.cols || 80,
        rows: term.rows || 24,
        id,
      });
    } catch (error) {
      if (tab.terminalId === id) {
        tab.terminalId = null;
        tab.terminalRunning = false;
      }
      throw error;
    }
    if (tab.terminalId !== id) return;
    fitTerminal(tab);
    if (activeTabId === tab.id) term.focus();
  }

  /** Наименьший свободный номер для названия «Терминал N» среди открытых вкладок. */
  function nextTerminalLabel(): number {
    const used = new Set<number>();
    for (const item of tabs) {
      if (item.kind !== "terminal") continue;
      const match = /^Терминал (\d+)$/.exec(item.title);
      if (match) used.add(Number(match[1]));
    }
    let label = 1;
    while (used.has(label)) label += 1;
    return label;
  }

  function buildTerminalTab(title: string): DockTab {
    const tab = createTab("terminal", title);
    const head = document.createElement("div");
    head.className = "desktop-terminal-head";
    head.append(icon("terminal"));
    const project = document.createElement("span");
    project.className = "desktop-terminal-project";
    project.textContent = activePath || "";
    head.append(project);
    const body = document.createElement("div");
    body.className = "desktop-terminal-body";
    tab.pane.append(head, body);
    tab.terminalProject = project;
    tab.terminalBody = body;
    return tab;
  }

  function openTerminalTab(): void {
    if (!activePath) return;
    const tab = buildTerminalTab(`Терминал ${nextTerminalLabel()}`);
    activateTab(tab.id);
    void startTerminal(tab).catch((error: unknown) => {
      closeTab(tab.id);
      showError(error);
    });
  }

  function openGitTab(): void {
    if (!activePath) return;
    let tab = tabs.find((item) => item.kind === "git");
    if (!tab) tab = createTab("git", "Git", gitPanel);
    activateTab(tab.id);
  }

  function toggleDock(): void {
    if (activeTabId !== null || launcherOpen) {
      closeDock();
      return;
    }
    if (lastDockKind === "changes") void openChanges(changesScope);
    else if (lastDockKind === "git") openGitTab();
    else if (lastDockKind === "overview") openOverviewTab();
    else if (lastDockKind === "browser") openBrowserTab();
    else if (lastDockKind === "file") openFileTab();
    else if (lastDockKind === "terminal") void openTerminalTab();
    else showDockLauncher();
  }

  function setPaneMessage(container: HTMLElement, text: string): void {
    container.replaceChildren();
    const note = document.createElement("div");
    note.className = "desktop-pane-note desktop-pane-note-block";
    note.textContent = text;
    container.append(note);
  }

  function formatBytes(size: number): string {
    if (!Number.isFinite(size) || size < 1024) return `${Math.max(0, Math.round(size || 0))} Б`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} КБ`;
    return `${(size / (1024 * 1024)).toFixed(1)} МБ`;
  }

  // ---- Вкладка «Браузер» ----------------------------------------------------

  function normalizeBrowserUrl(raw: string): string | null {
    const value = raw.trim();
    if (!value) return null;
    let candidate: string;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) candidate = value;
    else if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(value)) candidate = `http://${value}`;
    else candidate = `https://${value}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  /** Страницы, для которых поднимается прокси-аннотатор (loopback-хосты). */
  function isLoopbackBrowserUrl(raw: string): boolean {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host === "::1" ||
        host === "[::1]" ||
        /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
      );
    } catch {
      return false;
    }
  }

  function buildBrowserTab(
    restore?: { history?: BrowserHistory; url?: string }
  ): DockTab {
    const tab = createTab("browser", "Браузер");
    const bar = document.createElement("div");
    bar.className = "desktop-browser-bar";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "desktop-pane-icon-btn";
    back.title = "Назад";
    back.setAttribute("aria-label", "Назад");
    back.append(icon("arrow_back"));
    const forward = document.createElement("button");
    forward.type = "button";
    forward.className = "desktop-pane-icon-btn";
    forward.title = "Вперёд";
    forward.setAttribute("aria-label", "Вперёд");
    forward.append(icon("arrow_forward"));
    const reload = document.createElement("button");
    reload.type = "button";
    reload.className = "desktop-pane-icon-btn";
    reload.title = "Обновить";
    reload.setAttribute("aria-label", "Обновить");
    reload.append(icon("refresh"));
    const input = document.createElement("input");
    input.type = "text";
    input.className = "desktop-browser-url";
    input.placeholder = "https://… или localhost:3000";
    input.setAttribute("aria-label", "Адрес страницы");
    input.spellcheck = false;
    const go = document.createElement("button");
    go.type = "button";
    go.className = "desktop-pane-icon-btn";
    go.title = "Перейти";
    go.setAttribute("aria-label", "Перейти");
    go.append(icon("chevron_right"));
    const annotate = document.createElement("button");
    annotate.type = "button";
    annotate.className = "desktop-pane-icon-btn desktop-browser-annotate";
    annotate.title = "Комментарии к элементам доступны только для страниц на localhost";
    annotate.setAttribute("aria-label", "Комментировать элементы");
    annotate.setAttribute("aria-pressed", "false");
    annotate.disabled = true;
    annotate.append(icon("edit_note"));
    const external = document.createElement("button");
    external.type = "button";
    external.className = "desktop-pane-icon-btn";
    external.title = "Открыть в системном браузере";
    external.setAttribute("aria-label", "Открыть в системном браузере");
    external.append(icon("open_in_new"));
    bar.append(back, forward, reload, input, go, annotate, external);
    const notesBar = document.createElement("div");
    notesBar.className = "desktop-browser-notes";
    notesBar.hidden = true;
    const notesList = document.createElement("div");
    notesList.className = "desktop-browser-notes-list";
    const notesActions = document.createElement("div");
    notesActions.className = "desktop-browser-notes-actions";
    const sendButton = document.createElement("button");
    sendButton.type = "button";
    sendButton.className = "desktop-browser-note-send";
    sendButton.textContent = "Отправить в чат";
    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "desktop-browser-note-clear";
    clearButton.textContent = "Очистить";
    notesActions.append(sendButton, clearButton);
    notesBar.append(notesList, notesActions);
    const body = document.createElement("div");
    body.className = "desktop-browser-body";
    const hint = document.createElement("div");
    hint.className = "desktop-browser-hint";
    const hintText = document.createElement("p");
    hintText.textContent =
      "Введите адрес страницы, чтобы открыть её во встроенном браузере. " +
      "Некоторые сайты запрещают встраивание — для них откройте страницу в системном браузере.";
    hint.append(hintText);
    const frame = document.createElement("iframe");
    frame.className = "desktop-browser-frame";
    frame.setAttribute("title", "Браузер");
    frame.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
    );
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.hidden = true;
    body.append(hint, frame);
    tab.pane.append(bar, notesBar, body);
    tab.browserFrame = frame;
    tab.browserInput = input;

    const postToFrame = (message: Record<string, unknown>): void => {
      const win = frame.contentWindow;
      const origin = tab.browserProxyOrigin;
      if (!win || !origin) return;
      try {
        win.postMessage(message, origin);
      } catch {
        // iframe уже перешёл на другой адрес
      }
    };

    const syncAnnotateButton = (): void => {
      const on = tab.browserAnnotate === true;
      annotate.classList.toggle("is-active", on);
      annotate.setAttribute("aria-pressed", String(on));
      annotate.title = tab.browserProxyOrigin
        ? on
          ? "Выключить комментарии (Esc на странице)"
          : "Комментировать элементы страницы"
        : "Комментарии к элементам доступны только для страниц на localhost";
    };

    const renderNotes = (): void => {
      const notes = tab.browserNotes ?? [];
      notesList.replaceChildren();
      notesBar.hidden = notes.length === 0;
      notes.forEach((note, index) => {
        const row = document.createElement("div");
        row.className = "desktop-browser-note";
        const badge = document.createElement("span");
        badge.className = "desktop-browser-note-index";
        badge.textContent = String(index + 1);
        const textCol = document.createElement("div");
        textCol.className = "desktop-browser-note-body";
        const comment = document.createElement("div");
        comment.className = "desktop-browser-note-comment";
        comment.textContent = note.comment;
        comment.title = note.comment;
        const meta = document.createElement("div");
        meta.className = "desktop-browser-note-meta";
        const target = [note.selector, note.text ? `«${note.text}»` : ""]
          .filter(Boolean)
          .join(" · ");
        meta.textContent = target || note.tag;
        meta.title = target;
        textCol.append(comment, meta);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "desktop-browser-note-remove";
        remove.title = "Убрать замечание";
        remove.setAttribute("aria-label", "Убрать замечание");
        remove.append(icon("close"));
        remove.addEventListener("click", () => {
          tab.browserNotes = (tab.browserNotes ?? []).filter((item) => item.id !== note.id);
          postToFrame({ source: "harbor-annotator-host", type: "remove-note", id: note.id });
          renderNotes();
        });
        row.append(badge, textCol, remove);
        notesList.append(row);
      });
    };

    const setAnnotateState = (next: boolean): void => {
      tab.browserAnnotate = next;
      syncAnnotateButton();
      if (tab.browserProxyOrigin) {
        postToFrame({ source: "harbor-annotator-host", type: "set-active", active: next });
      }
    };

    const sendNotesToChat = (): void => {
      const notes = tab.browserNotes ?? [];
      if (!notes.length) return;
      const pageUrl = tab.browserOriginalUrl || input.value.trim() || frame.src;
      const lines: string[] = [`Замечания по странице ${pageUrl}:`, ""];
      notes.forEach((note, index) => {
        const details: string[] = [];
        if (note.selector) details.push(`\`${note.selector}\``);
        if (note.text) details.push(`текст: «${note.text}»`);
        const suffix = details.length ? ` (${details.join(", ")})` : "";
        lines.push(`${index + 1}. ${note.comment}${suffix}`);
      });
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "insertComposerText", text: lines.join("\n") },
        }),
      );
    };

    const onWindowMessage = (event: MessageEvent): void => {
      if (!frame.contentWindow || event.source !== frame.contentWindow) return;
      const data = event.data as
        | { source?: string; type?: string; note?: BrowserNote; id?: number; path?: string }
        | null
        | undefined;
      if (!data || data.source !== "harbor-annotator") return;
      if (data.type === "ready") {
        // Страница могла уйти по ссылке внутри прокси — подтягиваем её путь
        // к исходному адресу для списка замечаний и адресной строки.
        if (tab.browserTargetOrigin && typeof data.path === "string") {
          const resolved = tab.browserTargetOrigin + data.path;
          if (resolved !== tab.browserOriginalUrl) {
            tab.browserOriginalUrl = resolved;
            input.value = resolved;
          }
        }
        if (tab.browserAnnotate) {
          postToFrame({ source: "harbor-annotator-host", type: "set-active", active: true });
        }
      } else if (data.type === "note-added" && data.note) {
        tab.browserNotes = [...(tab.browserNotes ?? []), data.note];
        renderNotes();
      } else if (data.type === "deactivate-request") {
        setAnnotateState(false);
      }
    };
    window.addEventListener("message", onWindowMessage);
    tab.browserCleanup = () => window.removeEventListener("message", onWindowMessage);

    frame.addEventListener("load", () => {
      // Новая страница — прежние замечания к ней не относятся.
      if (tab.browserNotes && tab.browserNotes.length) {
        tab.browserNotes = [];
        renderNotes();
      }
      if (tab.browserAnnotate && tab.browserProxyOrigin) {
        postToFrame({ source: "harbor-annotator-host", type: "set-active", active: true });
      }
    });

    annotate.addEventListener("click", () => {
      if (!tab.browserProxyOrigin) return;
      setAnnotateState(!tab.browserAnnotate);
    });
    sendButton.addEventListener("click", sendNotesToChat);
    clearButton.addEventListener("click", () => {
      const notes = tab.browserNotes ?? [];
      tab.browserNotes = [];
      renderNotes();
      for (const note of notes) {
        postToFrame({ source: "harbor-annotator-host", type: "remove-note", id: note.id });
      }
    });

    const history: BrowserHistory = restore?.history
      ? { entries: [...restore.history.entries], index: restore.history.index }
      : { entries: [], index: -1 };
    tab.browserHistory = history;
    tab.browserNotes = [];
    const syncButtons = () => {
      back.disabled = history.index <= 0;
      forward.disabled = history.index < 0 || history.index >= history.entries.length - 1;
    };
    const load = (url: string, push: boolean) => {
      if (push) {
        history.entries = history.entries.slice(0, history.index + 1);
        history.entries.push(url);
        history.index = history.entries.length - 1;
      }
      input.value = url;
      hint.hidden = true;
      frame.hidden = false;
      tab.browserOriginalUrl = url;
      tab.browserProxyOrigin = null;
      tab.browserTargetOrigin = null;
      tab.browserAnnotate = false;
      tab.browserNotes = [];
      renderNotes();
      syncAnnotateButton();
      annotate.disabled = true;
      const token = (tab.browserLoadToken ?? 0) + 1;
      tab.browserLoadToken = token;
      let title = "Браузер";
      try {
        const parsed = new URL(url);
        title = `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
      } catch {
        // оставляем общий заголовок
      }
      setTabTitle(tab, title || "Браузер");
      syncButtons();

      // Комментировать можно только localhost-страницы (и только когда есть
      // активный проект, чей sidecar поднимет прокси).
      if (!isLoopbackBrowserUrl(url) || !activePath) {
        frame.src = url;
        return;
      }
      const projectPath = activePath;
      void core
        .invoke<{ origin?: string; targetOrigin?: string }>("browser_proxy", { path: projectPath, url })
        .then((res) => {
          if (tab.browserLoadToken !== token) return;
          const origin = res && typeof res.origin === "string" ? res.origin : "";
          if (!origin) throw new Error("Прокси недоступен.");
          const target = new URL(url);
          tab.browserProxyOrigin = origin;
          tab.browserTargetOrigin =
            res && typeof res.targetOrigin === "string" ? res.targetOrigin : target.origin;
          annotate.disabled = false;
          syncAnnotateButton();
          frame.src = origin + target.pathname + target.search + target.hash;
        })
        .catch(() => {
          // Прокси не поднялся — открываем страницу напрямую, без комментариев.
          if (tab.browserLoadToken !== token) return;
          tab.browserProxyOrigin = null;
          tab.browserAnnotate = false;
          annotate.disabled = true;
          syncAnnotateButton();
          frame.src = url;
        });
    };
    const navigate = (raw: string) => {
      const url = normalizeBrowserUrl(raw);
      if (!url) {
        showError("Введите корректный адрес http(s).");
        return;
      }
      if (history.entries[history.index] === url) load(url, false);
      else load(url, true);
    };
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      navigate(input.value);
    });
    go.addEventListener("click", () => navigate(input.value));
    reload.addEventListener("click", () => {
      if (history.index >= 0) load(history.entries[history.index], false);
    });
    back.addEventListener("click", () => {
      if (history.index <= 0) return;
      history.index -= 1;
      load(history.entries[history.index], false);
    });
    forward.addEventListener("click", () => {
      if (history.index >= history.entries.length - 1) return;
      history.index += 1;
      load(history.entries[history.index], false);
    });
    external.addEventListener("click", () => {
      const url = normalizeBrowserUrl(input.value);
      if (!url) {
        showError("Введите корректный адрес http(s).");
        return;
      }
      void core.invoke("open_external", { url }).catch(showError);
    });
    syncButtons();
    if (restore?.url) {
      const url = normalizeBrowserUrl(restore.url);
      if (url) load(url, false);
    }
    return tab;
  }

  function openBrowserTab(): void {
    if (!activePath) return;
    const tab = buildBrowserTab();
    activateTab(tab.id);
  }

  // ---- Вкладка «Обзор» ------------------------------------------------------

  function overviewCard(title: string, rows: Array<[string, string]>): HTMLElement {
    const card = document.createElement("section");
    card.className = "desktop-overview-card";
    const heading = document.createElement("h3");
    heading.className = "desktop-overview-card-title";
    heading.textContent = title;
    const list = document.createElement("dl");
    list.className = "desktop-overview-rows";
    for (const [label, value] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      dd.title = value;
      list.append(dt, dd);
    }
    card.append(heading, list);
    return card;
  }

  function buildOverviewTab(): DockTab {
    const tab = createTab("overview", "Обзор");
    const head = document.createElement("div");
    head.className = "desktop-overview-head";
    head.append(icon("tune"));
    const title = document.createElement("span");
    title.className = "desktop-overview-title";
    title.textContent = "Обзор проекта и чата";
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.className = "desktop-pane-icon-btn";
    refresh.title = "Обновить обзор";
    refresh.setAttribute("aria-label", "Обновить обзор");
    refresh.append(icon("refresh"));
    refresh.addEventListener("click", () => {
      void refreshOverview(tab);
    });
    head.append(title, refresh);
    const body = document.createElement("div");
    body.className = "desktop-overview-body";
    tab.pane.append(head, body);
    tab.overviewBody = body;
    return tab;
  }

  function openOverviewTab(): void {
    if (!activePath) return;
    const existing = tabs.find((tab) => tab.kind === "overview");
    if (existing) {
      activateTab(existing.id);
      return;
    }
    const tab = buildOverviewTab();
    activateTab(tab.id);
  }

  async function refreshOverview(tab: DockTab): Promise<void> {
    const projectPath = activePath;
    const body = tab.overviewBody;
    if (!projectPath || !body) return;
    const token = (tab.overviewToken = (tab.overviewToken || 0) + 1);
    if (!body.childElementCount) setPaneMessage(body, "Загрузка обзора…");
    let projectFiles: ProjectChangeFile[] = [];
    try {
      projectFiles = await collectProjectChanges();
    } catch {
      projectFiles = [];
    }
    let chatPaths: string[] = [];
    try {
      const fromSession = await core.invoke<string[]>("chat_changed_files", { path: projectPath });
      chatPaths = Array.isArray(fromSession) ? fromSession : [];
    } catch {
      chatPaths = [];
    }
    if (token !== tab.overviewToken || !tabs.includes(tab) || activePath !== projectPath) return;
    const chats = chatsByProject.get(projectPath) || [];
    const chat = chats.find((item) => item.id === activeAgentId);
    const runLabels: Record<string, string> = { question: "Ждёт ответа", running: "Работает", error: "Ошибка", success: "Готово" };
    const chatChanges = collectChatChanges(projectFiles, chatPaths);
    const chatAdded = chatChanges.reduce((sum, file) => sum + (file.added || 0), 0);
    const chatRemoved = chatChanges.reduce((sum, file) => sum + (file.removed || 0), 0);
    const projectAdded = projectFiles.reduce((sum, file) => sum + (file.added || 0), 0);
    const projectRemoved = projectFiles.reduce((sum, file) => sum + (file.removed || 0), 0);
    body.replaceChildren(
      overviewCard("Проект", [
        ["Папка", nameOf(projectPath)],
        ["Путь", projectPath],
        ["Чатов", String(chats.length || 0)],
      ]),
      overviewCard("Текущий чат", [
        ["Название", chat?.name || "Новый чат"],
        ["Модель", chat?.model || "—"],
        ["Режим", chat?.mode || "—"],
        ["Состояние", runLabels[String(chat?.runState || "")] || "—"],
      ]),
      overviewCard("Изменения", [
        ["Файлов в чате", String(chatChanges.length)],
        ["Строк в чате", `+${chatAdded} −${chatRemoved}`],
        ["Файлов в проекте", String(projectFiles.length)],
        ["Строк в проекте", `+${projectAdded} −${projectRemoved}`],
      ])
    );
    if (!chatChanges.length) return;
    const filesCard = document.createElement("section");
    filesCard.className = "desktop-overview-card";
    const heading = document.createElement("h3");
    heading.className = "desktop-overview-card-title";
    heading.textContent = "Файлы чата";
    const list = document.createElement("div");
    list.className = "desktop-overview-files";
    for (const file of chatChanges.slice(0, 12)) {
      const row = document.createElement("div");
      row.className = "desktop-overview-file";
      const pathText = document.createElement("span");
      pathText.className = "desktop-overview-file-path";
      pathText.textContent = file.path;
      pathText.title = file.path;
      const stats = document.createElement("span");
      stats.className = "desktop-overview-file-stats";
      stats.innerHTML = `<span class="add">+${file.added || 0}</span> <span class="del">−${file.removed || 0}</span>`;
      row.append(pathText, stats);
      list.append(row);
    }
    if (chatChanges.length > 12) {
      const more = document.createElement("div");
      more.className = "desktop-pane-note";
      more.textContent = `И ещё файлов: ${chatChanges.length - 12}.`;
      list.append(more);
    }
    filesCard.append(heading, list);
    body.append(filesCard);
  }

  // ---- Вкладка «Открыть файл» -----------------------------------------------

  function showListNote(list: HTMLElement, text: string): void {
    list.replaceChildren();
    const note = document.createElement("div");
    note.className = "desktop-pane-note desktop-pane-note-block";
    note.textContent = text;
    list.append(note);
  }

  async function loadFilesForTab(tab: DockTab): Promise<void> {
    const projectPath = activePath;
    const list = tab.fileList;
    if (!projectPath || !list) return;
    const token = (tab.listToken = (tab.listToken || 0) + 1);
    tab.allFiles = undefined;
    showListNote(list, "Загрузка файлов…");
    // Список изменённых файлов необязателен: без него дерево просто без подсветки.
    const changesPromise = core
      .invoke<ProjectChangeFile[]>("project_changes", { path: projectPath })
      .catch(() => [] as ProjectChangeFile[]);
    try {
      const files = await core.invoke<string[]>("project_files", { path: projectPath });
      const changes = await changesPromise;
      if (token !== tab.listToken || !tabs.includes(tab)) return;
      tab.allFiles = Array.isArray(files) ? files : [];
      tab.fileChanges = new Map(
        (Array.isArray(changes) ? changes : []).map((file) => [file.path, file])
      );
      renderFileTabList(tab);
      // Открытый файл тоже мог измениться — перечитываем и обновляем вид.
      if (tab.filePath) void showFileContent(tab, tab.filePath, true);
    } catch (error) {
      if (token !== tab.listToken) return;
      showListNote(list, error instanceof Error ? error.message : String(error));
    }
  }

  function buildFileTree(files: string[]): FileTreeDir {
    const root: FileTreeDir = { dirs: new Map(), files: [] };
    for (const file of files) {
      const parts = file.split("/").filter(Boolean);
      if (!parts.length) continue;
      let node = root;
      for (let i = 0; i < parts.length - 1; i += 1) {
        const dir = parts[i];
        let child = node.dirs.get(dir);
        if (!child) {
          child = { dirs: new Map(), files: [] };
          node.dirs.set(dir, child);
        }
        node = child;
      }
      node.files.push(file);
    }
    return root;
  }

  function fileChangeLabel(status: string | undefined): string {
    if (status === "??") return "U";
    const ch = (status || "").trim().charAt(0);
    return ch || "M";
  }

  /** Префиксы каталогов файла: для "src/ui/a.ts" → ["src", "src/ui"]. */
  function treeAncestors(file: string): string[] {
    const parts = file.split("/").filter(Boolean);
    const out: string[] = [];
    for (let i = 1; i < parts.length; i += 1) {
      out.push(parts.slice(0, i).join("/"));
    }
    return out;
  }

  /**
   * Дерево по умолчанию свёрнуто: раскрыты только ветки к открытому файлу и
   * изменённым файлам проекта (docs/sdd/diagrams-maps — «Файлы» в правой панели).
   */
  function fileTreeAutoExpand(tab: DockTab): Set<string> {
    const expanded = new Set<string>();
    for (const dir of treeAncestors(tab.filePath || "")) expanded.add(dir);
    for (const file of tab.fileChanges?.keys() || []) {
      for (const dir of treeAncestors(file)) expanded.add(dir);
    }
    return expanded;
  }

  function renderFileTabList(tab: DockTab): void {
    const list = tab.fileList;
    const files = tab.allFiles;
    if (!list || !files) return;
    const query = (tab.fileSearch?.value || "").trim().toLowerCase();
    const matches = query ? files.filter((file) => file.toLowerCase().includes(query)) : files;
    if (!files.length) {
      showListNote(list, "В проекте нет файлов.");
      return;
    }
    if (!matches.length) {
      showListNote(list, "Ничего не найдено.");
      return;
    }
    list.replaceChildren();
    const limit = 600;
    const state = { shown: 0, truncated: false };
    // Дерево свёрнуто по умолчанию — раскрываем только ветки к открытому и
    // изменённым файлам, пока пользователь не начал переключать каталоги сам.
    if (!tab.fileManual) tab.fileExpanded = fileTreeAutoExpand(tab);
    renderFileTree(tab, list, buildFileTree(matches), "", 0, query.length > 0, state, limit);
    if (state.truncated) {
      const more = document.createElement("div");
      more.className = "desktop-pane-note";
      more.textContent = `Показаны первые ${limit} из ${matches.length} — уточните запрос.`;
      list.append(more);
    }
  }

  function renderFileTree(
    tab: DockTab,
    container: HTMLElement,
    node: FileTreeDir,
    prefix: string,
    depth: number,
    expandAll: boolean,
    state: { shown: number; truncated: boolean },
    limit: number
  ): void {
    const changes = tab.fileChanges;
    const expandedDirs = tab.fileExpanded;
    const indent = `${6 + depth * 12}px`;

    const dirNames = [...node.dirs.keys()].sort((a, b) => a.localeCompare(b));
    for (const dirName of dirNames) {
      if (state.shown >= limit) {
        state.truncated = true;
        return;
      }
      let name = dirName;
      let child = node.dirs.get(dirName) as FileTreeDir;
      let path = prefix ? `${prefix}/${name}` : name;
      // Схлопываем цепочку каталогов с единственным вложенным (docs/agents).
      while (!child.files.length && child.dirs.size === 1) {
        const [onlyName, onlyChild] = [...child.dirs.entries()][0];
        name = `${name}/${onlyName}`;
        path = `${path}/${onlyName}`;
        child = onlyChild;
      }
      const collapsed = !expandAll && !(expandedDirs && expandedDirs.has(path));
      const dirRow = document.createElement("button");
      dirRow.type = "button";
      dirRow.className = "desktop-tree-dirrow";
      dirRow.style.paddingLeft = indent;
      dirRow.title = path;
      dirRow.setAttribute("aria-expanded", collapsed ? "false" : "true");
      dirRow.append(
        icon(
          collapsed ? "chevron_right" : "expand_more",
          "material-symbols-outlined desktop-tree-chevron"
        ),
        icon("folder_open"),
        document.createTextNode(name)
      );
      dirRow.addEventListener("click", () => {
        // Первый ручной клик отключает авто-раскрытие (ветки к открытым и
        // изменённым файлам) — дальше деревом управляет пользователь.
        if (!tab.fileManual) {
          tab.fileManual = true;
          tab.fileExpanded = new Set(tab.fileExpanded || []);
        }
        const expanded = tab.fileExpanded as Set<string>;
        if (expanded.has(path)) expanded.delete(path);
        else expanded.add(path);
        renderFileTabList(tab);
      });
      container.append(dirRow);
      if (!collapsed) {
        renderFileTree(tab, container, child, path, depth + 1, expandAll, state, limit);
      }
    }

    const fileNames = [...node.files].sort((a, b) => a.localeCompare(b));
    for (const file of fileNames) {
      if (state.shown >= limit) {
        state.truncated = true;
        return;
      }
      state.shown += 1;
      const change = changes?.get(file);
      const row = document.createElement("button");
      row.type = "button";
      row.className = change ? "desktop-file-row is-changed" : "desktop-file-row";
      row.setAttribute("role", "treeitem");
      row.setAttribute("aria-selected", file === tab.filePath ? "true" : "false");
      row.style.paddingLeft = indent;
      row.title = change
        ? `${file} · ${fileChangeLabel(change.status)} +${change.added || 0} −${change.removed || 0}`
        : file;
      const badge = document.createElement("span");
      const label = change ? fileChangeLabel(change.status) : "";
      badge.className = label ? `desktop-file-status desktop-file-status-${label}` : "desktop-file-status";
      badge.textContent = label;
      const name = document.createElement("span");
      name.className = `desktop-file-name${fileToneClass(file)}`;
      name.textContent = nameOf(file);
      row.append(badge, name);
      if (change) {
        const stats = document.createElement("span");
        stats.className = "desktop-file-stats";
        stats.innerHTML = `<span class="add">+${change.added || 0}</span> <span class="del">−${change.removed || 0}</span>`;
        row.append(stats);
      }
      row.addEventListener("click", () => {
        void selectFileInTab(tab, file);
      });
      container.append(row);
    }
  }

  function buildFileTab(): DockTab {
    const tab = createTab("file", "Открыть файл");
    const head = document.createElement("div");
    head.className = "desktop-pane-head";
    head.append(icon("folder_open"));
    const title = document.createElement("span");
    title.className = "desktop-pane-head-title";
    title.textContent = "Выберите файл проекта";
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.className = "desktop-pane-icon-btn";
    refresh.title = "Обновить список файлов";
    refresh.setAttribute("aria-label", "Обновить список файлов");
    refresh.append(icon("refresh"));
    refresh.addEventListener("click", () => {
      void loadFilesForTab(tab);
    });
    // Переключатель «Текст / Изменения» — показывается только для изменённых файлов.
    const modeSwitch = document.createElement("div");
    modeSwitch.className = "desktop-changes-mode desktop-file-mode";
    modeSwitch.hidden = true;
    for (const [mode, label] of [
      ["text", "Текст"],
      ["diff", "Изменения"],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "desktop-changes-mode-btn";
      button.dataset.fileMode = mode;
      button.textContent = label;
      button.addEventListener("click", () => setFileViewMode(tab, mode));
      modeSwitch.append(button);
    }
    head.append(title, modeSwitch, refresh);
    const body = document.createElement("div");
    body.className = "desktop-file-body";
    const listCol = document.createElement("div");
    listCol.className = "desktop-file-list-col";
    const search = document.createElement("input");
    search.type = "search";
    search.className = "desktop-pane-search";
    search.placeholder = "Поиск файла…";
    search.setAttribute("aria-label", "Поиск файла");
    search.spellcheck = false;
    const list = document.createElement("div");
    list.className = "desktop-file-list";
    list.setAttribute("role", "tree");
    list.setAttribute("aria-label", "Файлы проекта");
    listCol.append(search, list);
    const viewer = document.createElement("div");
    viewer.className = "desktop-file-viewer";
    setPaneMessage(viewer, "Выберите файл слева, чтобы посмотреть его содержимое.");
    const notesUi = buildDiffNotesBar({
      getNotes: () => tab.diffNotes ?? [],
      setNotes: (next) => {
        tab.diffNotes = next;
      },
    });
    body.append(listCol, viewer);
    tab.pane.append(head, notesUi.bar, body);
    tab.fileHeadTitle = title;
    tab.fileList = list;
    tab.fileSearch = search;
    tab.fileViewer = viewer;
    tab.fileModeSwitch = modeSwitch;
    tab.diffNotesRender = notesUi.render;
    tab.fileMode = "diff";
    search.addEventListener("input", () => renderFileTabList(tab));
    return tab;
  }

  function openFileTab(): void {
    if (!activePath) return;
    const tab = buildFileTab();
    activateTab(tab.id);
    void loadFilesForTab(tab);
  }

  /** Открыть конкретный файл проекта в правой панели (таб «Файл», webview `openFile`). */
  async function openFileInDock(rawFile: string): Promise<void> {
    const projectPath = activePath;
    if (!projectPath || !rawFile) return;
    const file = projectRelativeFile(projectPath, rawFile);
    if (!file) return;
    const tab = tabs.find((t) => t.kind === "file") ?? buildFileTab();
    activateTab(tab.id);
    void loadFilesForTab(tab);
    await selectFileInTab(tab, file);
  }

  /** Абсолютный путь к файлу проекта (относительный путь считается от корня). */
  function projectAbsolutePath(projectPath: string, file: string): string {
    const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");
    if (/^(?:[a-zA-Z]:\/|\/)/.test(normalized)) return normalized;
    return `${projectPath.replace(/\\/g, "/").replace(/\/+$/, "")}/${normalized}`;
  }

  /** HTML-артефакт в системном браузере (Tauri `open_artifact`). */
  async function openArtifactInBrowser(rawFile: string): Promise<void> {
    const projectPath = activePath;
    const file = projectPath ? projectAbsolutePath(projectPath, rawFile) : rawFile;
    try {
      await core.invoke("open_artifact", { path: file });
    } catch (error) {
      showError(error);
    }
  }

  /**
   * Абсолютный путь → путь относительно корня проекта: именно так файлы лежат
   * в `project_files` / `project_changes` и так их ждёт `read_project_file`
   * (иначе команда отвечает «Некорректный путь к файлу»). Уже относительный
   * путь возвращается как есть.
   */
  function projectRelativeFile(projectPath: string, file: string): string {
    const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");
    const root = projectPath.replace(/\\/g, "/").replace(/\/+$/, "");
    if (normalized.startsWith(`${root}/`)) {
      return normalized.slice(root.length + 1);
    }
    return normalized;
  }

  function syncFileModeSwitch(tab: DockTab, changed: boolean): void {
    const box = tab.fileModeSwitch;
    if (!box) return;
    box.hidden = !changed;
    const mode = tab.fileMode ?? "diff";
    for (const button of box.querySelectorAll<HTMLButtonElement>("button[data-file-mode]")) {
      button.setAttribute("aria-pressed", button.dataset.fileMode === mode ? "true" : "false");
    }
  }

  function setFileViewMode(tab: DockTab, mode: "text" | "diff"): void {
    if (tab.fileMode === mode) return;
    tab.fileMode = mode;
    const file = tab.filePath;
    if (!file) return;
    syncFileModeSwitch(tab, !!tab.fileChanges?.get(file));
    void showFileContent(tab, file, false);
  }

  async function selectFileInTab(tab: DockTab, file: string): Promise<void> {
    const projectPath = activePath;
    if (!projectPath || !tab.fileViewer) return;
    const fileChanged = tab.filePath !== file;
    tab.filePath = file;
    // Файлы диаграмм по умолчанию открываются визуально (режим «Текст»),
    // а не diff'ом — переключатель «Изменения» остаётся для изменённых файлов.
    if (looksLikeDiagramPath(file)) tab.fileMode = "text";
    // Выбранный файл должен быть виден в дереве — раскрываем ветку к нему.
    if (tab.fileExpanded) {
      for (const dir of treeAncestors(file)) tab.fileExpanded.add(dir);
    }
    setTabTitle(tab, nameOf(file));
    if (tab.fileHeadTitle) tab.fileHeadTitle.textContent = file;
    renderFileTabList(tab);
    await showFileContent(tab, file, fileChanged);
  }

  /** Показать открытый файл в выбранном режиме: текст или diff относительно HEAD. */
  async function showFileContent(tab: DockTab, file: string, reload: boolean): Promise<void> {
    const projectPath = activePath;
    const viewer = tab.fileViewer;
    if (!projectPath || !viewer) return;
    const token = (tab.contentToken = (tab.contentToken || 0) + 1);
    const change = tab.fileChanges?.get(file);
    const wantDiff = !!change && (tab.fileMode ?? "diff") === "diff";
    syncFileModeSwitch(tab, !!change);
    if (reload || tab.fileDocPath !== file) {
      tab.fileDocPath = file;
      tab.fileText = undefined;
      tab.fileDiff = undefined;
    }
    if (wantDiff) {
      setPaneMessage(viewer, "Загрузка изменений…");
      if (!tab.fileDiff) {
        try {
          const diff = await core.invoke<FileDiffPayload>("file_diff", {
            path: projectPath,
            file,
          });
          if (token !== tab.contentToken || tab.filePath !== file || !tabs.includes(tab)) return;
          tab.fileDiff = diff;
        } catch (error) {
          if (token !== tab.contentToken) return;
          setPaneMessage(viewer, error instanceof Error ? error.message : String(error));
          return;
        }
      }
      const payload = tab.fileDiff;
      if (!payload) return;
      renderFileDiff(viewer, file, payload, "unified", undefined, {
        onAdd: (note) => addDiffNote(tab, note, tab.diffNotesRender),
      });
      return;
    }
    if (!tab.fileText) {
      setPaneMessage(viewer, "Загрузка файла…");
      try {
        const result = await core.invoke<ProjectFileText>("read_project_file", {
          path: projectPath,
          file,
        });
        if (token !== tab.contentToken || tab.filePath !== file || !tabs.includes(tab)) return;
        tab.fileText = result;
      } catch (error) {
        if (token !== tab.contentToken) return;
        setPaneMessage(viewer, error instanceof Error ? error.message : String(error));
        return;
      }
    }
    const result = tab.fileText;
    if (!result) return;
    viewer.replaceChildren();
    const meta = document.createElement("div");
    meta.className = "desktop-file-meta";
    const metaText = document.createElement("span");
    metaText.textContent =
      `${file} · ${formatBytes(result.size)}` +
      (result.truncated ? " · показано начало файла" : "");
    meta.append(metaText);
    // Отметка об изменении файла относительно HEAD — та же, что в дереве слева.
    if (change) {
      const label = fileChangeLabel(change.status);
      meta.append(document.createTextNode(" · "));
      const badge = document.createElement("span");
      badge.className = `desktop-file-status desktop-file-status-${label}`;
      badge.textContent = label;
      badge.title = "Файл изменён относительно HEAD";
      const stats = document.createElement("span");
      stats.className = "desktop-file-stats";
      stats.innerHTML = `<span class="add">+${change.added || 0}</span> <span class="del">−${change.removed || 0}</span>`;
      meta.append(badge, document.createTextNode(" "), stats);
    }
    viewer.append(meta);
    if (result.binary) {
      const note = document.createElement("div");
      note.className = "desktop-pane-note desktop-pane-note-block";
      note.textContent = "Бинарный файл — текстовый просмотр недоступен.";
      viewer.append(note);
      return;
    }
    // Блок-схема (.mmd / JSON-граф из .harbor/diagrams/) — показываем
    // визуально; исходник остаётся в свёрнутом блоке под схемой.
    if (
      renderDiagramView(viewer, result.text, {
        onOpenFile: (path) => void openFileInDock(path),
      })
    ) {
      return;
    }
    const pre = document.createElement("pre");
    pre.className = "desktop-file-code";
    setCodeText(pre, file, result.text);
    viewer.append(pre);
  }

  // ---- Меню «+» и переключатели панели --------------------------------------

  function closeDockMenu(): void {
    if (dockMenu.hidden) return;
    dockMenu.hidden = true;
    dockAddBtn.setAttribute("aria-expanded", "false");
  }

  function toggleDockMenu(): void {
    const open = dockMenu.hidden;
    dockMenu.hidden = !open;
    dockAddBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      dockMenu.querySelector<HTMLButtonElement>(".desktop-dock-menu-item")?.focus();
    }
  }

  function openDockKind(kind: string): void {
    if (!activePath) return;
    if (kind === "overview") openOverviewTab();
    else if (kind === "browser") openBrowserTab();
    else if (kind === "terminal") void openTerminalTab();
    else if (kind === "file") openFileTab();
    else if (kind === "changes-chat") void openChanges("chat");
    else if (kind === "changes-project") void openChanges("project");
    else if (kind === "git") openGitTab();
  }

  function setupDockUi(): void {
    dockToggle.addEventListener("click", toggleDock);
    dockClose.addEventListener("click", closeDock);
    dockAddBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleDockMenu();
    });
    dockMenu.addEventListener("click", (event) => {
      const item = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>(".desktop-dock-menu-item")
        : null;
      if (!item) return;
      closeDockMenu();
      openDockKind(String(item.dataset.kind || ""));
    });
    dockLauncher.addEventListener("click", (event) => {
      const item = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>(".desktop-dock-launcher-item")
        : null;
      if (!item || item.disabled) return;
      openDockKind(String(item.dataset.kind || ""));
    });
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!dockMenu.hidden &&
        !(target instanceof Node && (dockMenu.contains(target) || dockAddBtn.contains(target)))) {
        closeDockMenu();
      }
      if (folderPopover && !folderPopover.hidden &&
        !(target instanceof Node &&
          (folderPopover.contains(target) || folderPopoverAnchor?.contains(target)))) {
        closeFolderPopover();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      closeFolderPopover();
      closeDockMenu();
    });
    window.addEventListener("resize", closeFolderPopover);
    projectTree.addEventListener("scroll", closeFolderPopover);
    for (const item of scopeItems) {
      item.addEventListener("click", () => {
        const scope = item.dataset.scope === "project" ? "project" : "chat";
        const activeTab = tabs.find((tab) => tab.id === activeTabId);
        if (activeTab?.kind === "changes" && changesScope === scope) return;
        void openChanges(scope);
      });
    }
    window.addEventListener("resize", () => {
      const active = tabs.find((tab) => tab.id === activeTabId);
      if (active?.kind === "terminal") fitTerminal(active);
    });
    // Хоткеи вкладок: ⌃⌘R — обзор, ⌃⌘B — браузер, ⌃⌘T — терминал,
    // ⌃⌘P — открыть файл, ⌃⌘H / ⌃⌘A — изменения, ⌃⌘G — Git.
    // На Windows/Linux те же хоткеи — Ctrl+Shift+клавиша.
    document.addEventListener("keydown", (event) => {
      const modifierHeld = isMac
        ? event.ctrlKey && event.metaKey && !event.shiftKey
        : event.ctrlKey && event.shiftKey && !event.metaKey;
      if (!modifierHeld || event.altKey) return;
      if (topActions.hidden) return;
      const action =
        event.code === "KeyR" ? "overview" :
        event.code === "KeyB" ? "browser" :
        event.code === "KeyT" ? "terminal" :
        event.code === "KeyP" ? "file" :
        event.code === "KeyH" ? "changes-chat" :
        event.code === "KeyA" ? "changes-project" :
        event.code === "KeyG" ? "git" : null;
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      closeDockMenu();
      openDockKind(action);
    }, true);
    changesMode.addEventListener("click", (event) => {
      const button = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("button[data-mode]")
        : null;
      if (!button) return;
      diffMode = button.dataset.mode === "unified" ? "unified" : "split";
      renderChangesList();
      if (currentDiff && selectedChangePath && currentDiff.path === selectedChangePath) {
        renderCurrentDiff();
      } else if (selectedChangePath) {
        void selectChangeFile(selectedChangePath);
      }
    });
    new MutationObserver(syncTopActions).observe(chatScreen, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
    syncTopActions();
  }

  function handlePanelMessage(message: HostMessage): void {
    // The headless host sends init and showChat for every navigation. The
    // panel needs init once; after that showChat moves the draft as well.
    if (message.type === "init" && panelInitialized) {
      if (message.modes) {
        window.dispatchEvent(new MessageEvent("message", {
          data: { type: "modesUpdated", modes: message.modes },
        }));
      }
      return;
    }
    if (message.type === "init") panelInitialized = true;
    if (message.type === "init" || message.type === "showChat") {
      const nextGit = message.gitAvailable === true;
      if (nextGit !== gitAvailable) {
        gitAvailable = nextGit;
        if (launcherOpen) syncLauncherItems();
        syncTopActions();
        const gitTab = nextGit ? undefined : tabs.find((tab) => tab.kind === "git");
        if (gitTab) closeTab(gitTab.id);
      }
    }
    if ((message.type === "init" || message.type === "showChat") && message.agentId) {
      activeAgentId = message.agentId;
    }
    if (message.type === "agentsList") {
      chatsByProject.set(activePath, message.agents);
      if (activePath !== undefined) updateProjectTreeFolder(activePath);
    }
    window.dispatchEvent(new MessageEvent("message", { data: message }));
    if (message.type === "agentsList") mountChatFilter();
    if (message.type === "showChat") {
      // Чат сменился — показываем вкладки правой панели этой сессии.
      syncDockToActiveSession();
      html.dataset.desktopReady = "";
      settings.disabled = false;
      syncTopActions();
    }
    // Общая панель скрывает #gitScreen при showChat — возвращаем его в активную вкладку Git.
    const activeTab = tabs.find((tab) => tab.id === activeTabId);
    if (activeTab?.kind === "git" && gitScreen.hidden) gitScreen.hidden = false;
  }

  async function start(): Promise<void> {
    await event.listen<SidecarEvent>("harbor-sidecar", ({ payload: sidecar }) => {
      const path = projectPaths.get(sidecar.generation);
      if (!path) return;
      if (sidecar.exited) {
        projectPaths.delete(sidecar.generation);
        for (let index = approvalQueue.length - 1; index >= 0; index--) {
          if (approvalQueue[index].generation === sidecar.generation) approvalQueue.splice(index, 1);
        }
        if (pendingApproval?.generation === sidecar.generation) {
          pendingApproval = undefined;
          approval.close();
        }
        const registered = folders.some((folder) => folder.path === path);
        if (sidecar.generation === generation) {
          if (registered) {
            failProjectTransition("Pi завершил работу. Откройте проект повторно в списке «Проекты».");
          } else {
            resetWorkspace();
          }
        }
        chatsByProject.delete(path);
        loadingChats.delete(path);
        chatLoadsFailed.delete(path);
        if (registered) loadSavedChats(path);
        return;
      }
      const { method, params, error, result } = sidecar.payload;
      if (method === "host.requestToolApproval") {
        approvalQueue.push({ ...(params as ToolApprovalRequest), generation: sidecar.generation });
        showNextApproval();
        return;
      }
      if (sidecar.generation !== generation) {
        if (method === "hostToWebview" && params.type === "agentsList") {
          chatsByProject.set(path, (params as HostMessage).agents);
          updateProjectTreeFolder(path, true);
        }
        return;
      }
      if (method === "hostToWebview") {
        receivePanelMessage(params as HostMessage);
      } else if (method === "host.openExternal") {
        void core.invoke("open_external", { url: (params as { url: string }).url }).catch(showError);
      } else if (result?.ok === false && result.error === "agent not found") {
        if (projectTransition?.action?.type === "openAgent") {
          projectTransition.action = undefined;
          projectTransition.messages.length = 0;
          projectTransition.notice = "Выбранный чат больше недоступен. Открыт последний чат проекта.";
          requestProjectChat({ type: "ready", surface: "panel" });
        } else {
          showError("Выбранный чат больше недоступен.");
        }
      } else if (error) {
        if (projectTransition) failProjectTransition(error.message);
        else showError(error.message);
      }
    });

    await event.listen<{ path?: string }>("harbor-sessions-changed", ({ payload }) => {
      if (payload && typeof payload.path === "string") refreshSavedChats(payload.path);
    });

    await event.listen<TerminalOutputEvent>("desktop-terminal-output", ({ payload }) => {
      const tab = findDockTab((item) => item.terminalId === payload.id);
      tab?.terminal?.write(payload.data);
    });
    await event.listen<TerminalExitEvent>("desktop-terminal-exit", ({ payload }) => {
      const tab = findDockTab((item) => item.terminalId === payload.id);
      if (!tab) return;
      tab.terminalId = null;
      tab.terminalRunning = false;
      closeTab(tab.id);
    });

    setupPanelResizers();
    setupDockUi();
    treeAdd.addEventListener("click", chooseWorkspace);
    settings.addEventListener("click", () => {
      postMessage({ type: "showSettings" });
    });
    backToChat.addEventListener("click", () => {
      if (activeAgentId) postMessage({ type: "openAgent", agentId: activeAgentId });
      else postMessage({ type: "showAgents" });
    });

    await loadDockState();
    applyProjects(await core.invoke<ProjectsSnapshot>("get_projects"));
    useWorkspace(await core.invoke<WorkspaceInfo | null>("initial_workspace"));
    window.addEventListener("beforeunload", () => {
      if (dockPersistTimer != null) {
        window.clearTimeout(dockPersistTimer);
        dockPersistTimer = null;
      }
      void persistDockState();
    });
  }

  window.addEventListener("DOMContentLoaded", () => {
    applyPlatformKeyHints();
    setupWindowControls();
    void start().catch(showError);
  });
})();
