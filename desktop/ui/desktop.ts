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

import {
  renderFileDiff,
  type DiffViewMode,
  type FileDiffPayload,
} from "./diffViewer";

// ---- Tauri bridge --------------------------------------------------------

type TauriCore = {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
};

type TauriEventApi = {
  listen(name: string, handler: (event: { payload: SidecarEvent }) => void): Promise<void>;
};

declare global {
  interface Window {
    __TAURI__: { core: TauriCore; event: TauriEventApi };
    /** Общий бандл панели берёт адаптер отсюда (в VS Code это vscode API). */
    acquireVsCodeApi: () => DesktopVsCodeApi;
  }
}

// ---- Данные проекта ------------------------------------------------------

type ProjectFolder = { path: string; expanded: boolean };

type ProjectsSnapshot = { folders: ProjectFolder[] };

type ProjectChat = {
  id: string;
  name?: string;
  preview?: string;
  pinned?: boolean;
  runState?: string;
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

/** Изменённый файл проекта (ответ Rust-команды project_changes). */
type ProjectChangeFile = {
  path: string;
  status?: string;
  added: number;
  removed: number;
};

type ChangesScope = "chat" | "project";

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
  row: HTMLElement;
  toggle: HTMLButtonElement;
  list: HTMLElement;
  live?: boolean;
};

(() => {
  const { core, event } = window.__TAURI__;
  const html = document.documentElement;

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
  const backToChat = byId<HTMLButtonElement>("desktopBackToChat");
  const settingsScreen = byId<HTMLElement>("settingsScreen");
  const agentsScreen = byId<HTMLElement>("agentsScreen");
  const workspaceShell = byId<HTMLElement>("workspaceShell");
  const status = byId<HTMLElement>("desktopStatus");
  const approval = byId<HTMLDialogElement>("desktopApproval");
  const topActions = byId<HTMLElement>("desktopTopActions");
  const changesBtn = byId<HTMLButtonElement>("desktopChangesBtn");
  const changesMenu = byId<HTMLElement>("desktopChangesMenu");
  const changesDialog = byId<HTMLDialogElement>("desktopChangesDialog");
  const changesTitle = byId<HTMLElement>("desktopChangesTitle");
  const changesSummary = byId<HTMLElement>("desktopChangesSummary");
  const changesMode = byId<HTMLElement>("desktopChangesMode");
  const changesClose = byId<HTMLButtonElement>("desktopChangesClose");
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

  // Ключи карт — активный путь, который до первого проекта ещё не выбран.
  const chatsByProject = new Map<string | undefined, ProjectChat[] | undefined>();
  const loadingChats = new Set<string>();
  const savingFolders = new Set<string>();
  const chatLoadsFailed = new Set<string>();
  const treeFolders = new Map<string, TreeEntry>();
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

  function showStatus(text = "", isError = false): void {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle("is-error", isError);
  }

  function showError(error: unknown): void {
    const message = (error as { message?: string } | null | undefined)?.message;
    showStatus(String(message || error), true);
  }

  function postMessage(message: PanelMessage): void {
    if (generation === null || projectTransition) return;
    if (message.type === "openExternal") {
      void core.invoke("open_external", { url: message.url }).catch(showError);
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

  function folderToggle(path: string, expanded: boolean, listId: string): {
    row: HTMLElement;
    toggle: HTMLButtonElement;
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
    const label = document.createElement("span");
    label.className = "desktop-folder-name";
    label.textContent = name;
    open.append(icon("folder"), label);
    row.append(toggle, open);
    return { row, toggle };
  }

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
    const label = document.createElement("span");
    label.className = "agent-name";
    text.append(label);
    row.append(marker, text);
    wrap.append(row);
    block.append(wrap);
    return block;
  }

  function positionChild(parent: Element, child: Element, index: number): void {
    const position = parent.children[index];
    if (child !== position) parent.insertBefore(child, position || null);
  }

  function updateChatRow(block: HTMLElement, path: string, chat: ProjectChat): void {
    const row = find<HTMLElement>(block, ".agent-row");
    const label = find<HTMLElement>(row, ".agent-name");
    const marker = find<HTMLElement>(row, ".agent-list-status");
    const name = chat.name || "Новый чат";
    const selected = path === activePath && chat.id === activeAgentId;
    const statusIcon = chat.runState === "running" ? "progress_activity" : chat.pinned ? "keep" : "";
    block.classList.toggle("is-active", selected);
    if (selected) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
    if (label.textContent !== name) {
      label.textContent = name;
      row.setAttribute("aria-label", name);
    }
    if (marker.textContent !== statusIcon) {
      marker.classList.toggle("is-running", statusIcon === "progress_activity");
      marker.replaceChildren(...(statusIcon ? [icon(statusIcon)] : []));
    }
  }

  function renderProjectChats(list: HTMLElement, path: string, query = ""): void {
    const saved = chatsByProject.get(path);
    const chats = (saved || []).filter((chat) =>
      !query || `${chat.name || ""}\n${chat.preview || ""}`.toLowerCase().includes(query)
    );
    // Only rows created here are managed: the shared panel list can sit in the
    // same container and must never be reordered or dropped.
    const rows = new Map<string, HTMLElement>();
    for (const child of [...list.children] as HTMLElement[]) {
      const id = child.dataset.chatId;
      if (id) rows.set(id, child);
      else if (child.classList.contains("desktop-project-empty")) child.remove();
    }
    const keep = new Set(chats.map((chat) => chat.id));
    for (const [id, row] of rows) {
      if (!keep.has(id)) row.remove();
    }
    const foreign = ([...list.children] as HTMLElement[]).find((child) => !child.dataset.chatId);
    if (!chats.length) {
      const empty = document.createElement("p");
      empty.className = "desktop-project-empty";
      if (chatLoadsFailed.has(path)) empty.textContent = "Не удалось загрузить чаты.";
      else if (!saved) empty.textContent = "Загрузка чатов…";
      else empty.textContent = query ? "Ничего не найдено" : "Пока нет чатов";
      list.insertBefore(empty, foreign || null);
      return;
    }
    for (const chat of chats) {
      const row = rows.get(chat.id) || chatRow(path, chat);
      updateChatRow(row, path, chat);
      list.insertBefore(row, foreign || null);
    }
  }

  function renderTree(): void {
    const paths = new Set(folders.map(({ path }) => path));
    for (const [path, { section }] of treeFolders) {
      if (paths.has(path)) continue;
      section.remove();
      treeFolders.delete(path);
    }

    folders.forEach(({ path, expanded }, index) => {
      let entry = treeFolders.get(path);
      if (!entry) {
        const section = document.createElement("section");
        const heading = document.createElement("div");
        heading.className = "desktop-project-row";
        const list = document.createElement("div");
        list.className = "desktop-project-chats agents-list is-v2";
        const name = nameOf(path);
        const { row, toggle } = folderToggle(path, expanded, "");
        const addChat = button("icon-btn desktop-add-chat", `Новый чат в ${name}`, () => openProject(path, { type: "newChat" }));
        addChat.title = "Новый чат";
        addChat.append(icon("add"));
        heading.append(row, addChat);
        section.append(heading, list);
        entry = { section, row, toggle, list };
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
      updateProjectTreeFolder(path, entry.live !== live);
      entry.live = live;
    });
  }

  function updateProjectTreeFolder(path: string, refreshChats = false): void {
    const folder = folders.find((item) => item.path === path);
    const entry = treeFolders.get(path);
    if (!folder || !entry) return;
    const { toggle, list } = entry;
    toggle.disabled = savingFolders.has(path);
    toggle.title = folder.expanded ? "Свернуть проект" : "Развернуть проект";
    toggle.setAttribute("aria-expanded", String(folder.expanded));
    list.hidden = !folder.expanded;
    if (refreshChats && path !== activePath) renderProjectChats(list, path, chatQuery);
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

  function applyProjects(projects: ProjectsSnapshot): void {
    folders = projects.folders;
    renderTree();
    folders.filter(({ expanded }) => expanded).forEach(({ path }) => loadSavedChats(path));
  }

  async function toggleProject(path: string, expanded: boolean): Promise<void> {
    if (savingFolders.has(path)) return;
    savingFolders.add(path);
    try {
      await core.invoke("set_project_expanded", { path, expanded });
      const folder = folders.find((item) => item.path === path);
      if (folder) folder.expanded = expanded;
      if (expanded) loadSavedChats(path);
    } catch (error) {
      showError(error);
    } finally {
      savingFolders.delete(path);
      updateProjectTreeFolder(path, true);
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
    // the destination only after it has consumed that project's agents.
    sharedChatPane.remove();
    sharedChatList.replaceChildren();
    activePath = transition.workspace.path;
    activeAgentId = message.agentId;
    for (const buffered of transition.messages) handlePanelMessage(buffered);
    applyProjects(transition.workspace.projects);
    showStatus(transition.notice);
    handlePanelMessage(message);
    flushNavigation();
    showNextApproval();
    syncTopActions();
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

    const update = () => {
      chatQuery = input.value.trim().toLowerCase();
      for (const { path } of folders) {
        if (chatQuery) loadSavedChats(path);
        updateProjectTreeFolder(path, true);
      }
    };
    input.addEventListener("input", update);
    input.addEventListener("keydown", (keyEvent) => {
      if (keyEvent.key === "Escape") update();
    });
  }

  // ---- Верхний правый угол: «Изменения» ----------------------------------

  function syncTopActions(): void {
    const ready = html.dataset.desktopReady !== undefined;
    topActions.hidden = !(ready && Boolean(activePath) && !chatScreen.hidden);
    if (topActions.hidden) closeChangesMenu();
  }

  function closeChangesMenu(): void {
    changesMenu.hidden = true;
    changesBtn.setAttribute("aria-expanded", "false");
  }

  function toggleChangesMenu(): void {
    const open = changesMenu.hidden;
    changesMenu.hidden = !open;
    changesBtn.setAttribute("aria-expanded", open ? "true" : "false");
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

  async function selectChangeFile(path: string): Promise<void> {
    const projectPath = activePath;
    if (!projectPath) return;
    selectedChangePath = path;
    renderChangesList();
    setViewerMessage("Загрузка изменений…");
    const token = ++changesLoadToken;
    try {
      const diff = await core.invoke<FileDiffPayload>("file_diff", {
        path: projectPath,
        file: path,
      });
      if (token !== changesLoadToken) return;
      renderFileDiff(changesViewer, path, diff, diffMode);
    } catch (error) {
      if (token !== changesLoadToken) return;
      const message = error instanceof Error ? error.message : String(error);
      setViewerMessage(message);
    }
  }

  async function openChanges(scope: ChangesScope): Promise<void> {
    if (!activePath) return;
    const projectPath = activePath;
    changesTitle.textContent = scope === "chat" ? "Изменения этого чата" : "Все изменения проекта";
    changesFiles = [];
    selectedChangePath = null;
    changesLoadToken++;
    renderChangesList();
    setViewerMessage("Загрузка списка файлов…");
    if (!changesDialog.open) changesDialog.showModal();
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
      if (activePath !== projectPath) return;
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
      await selectChangeFile(files[0].path);
    } catch (error) {
      changesFiles = [];
      renderChangesList();
      const message = error instanceof Error ? error.message : String(error);
      setViewerMessage(message);
    }
  }

  function setupChangesUi(): void {
    changesBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleChangesMenu();
    });
    for (const item of changesMenu.querySelectorAll<HTMLButtonElement>("[data-scope]")) {
      item.addEventListener("click", () => {
        closeChangesMenu();
        const scope = item.dataset.scope === "project" ? "project" : "chat";
        void openChanges(scope);
      });
    }
    document.addEventListener("click", (event) => {
      if (changesMenu.hidden) return;
      if (event.target instanceof Node && topActions.contains(event.target)) return;
      closeChangesMenu();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !changesMenu.hidden) closeChangesMenu();
    });
    changesClose.addEventListener("click", () => changesDialog.close());
    changesMode.addEventListener("click", (event) => {
      const button = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("button[data-mode]")
        : null;
      if (!button) return;
      diffMode = button.dataset.mode === "unified" ? "unified" : "split";
      renderChangesList();
      if (selectedChangePath) void selectChangeFile(selectedChangePath);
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
    if ((message.type === "init" || message.type === "showChat") && message.agentId) {
      activeAgentId = message.agentId;
    }
    if (message.type === "agentsList") {
      chatsByProject.set(activePath, message.agents);
    }
    window.dispatchEvent(new MessageEvent("message", { data: message }));

    if (message.type === "agentsList") mountChatFilter();
    if (message.type === "showChat") {
      html.dataset.desktopReady = "";
      settings.disabled = false;
      syncTopActions();
    }
  }

  async function start(): Promise<void> {
    await event.listen("harbor-sidecar", ({ payload: sidecar }) => {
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
        if (sidecar.generation === generation) {
          failProjectTransition("Pi завершил работу. Откройте проект повторно в списке «Проекты».");
        }
        chatsByProject.delete(path);
        loadSavedChats(path);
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

    setupChangesUi();
    treeAdd.addEventListener("click", chooseWorkspace);
    settings.addEventListener("click", () => {
      postMessage({ type: "showSettings" });
    });
    backToChat.addEventListener("click", () => {
      if (activeAgentId) postMessage({ type: "openAgent", agentId: activeAgentId });
      else postMessage({ type: "showAgents" });
    });

    applyProjects(await core.invoke<ProjectsSnapshot>("get_projects"));
    useWorkspace(await core.invoke<WorkspaceInfo | null>("initial_workspace"));
  }

  window.addEventListener("DOMContentLoaded", () => { void start().catch(showError); });
})();
