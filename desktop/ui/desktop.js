(() => {
  const { core, event } = window.__TAURI__;
  const html = document.documentElement;
  const projectMenu = document.getElementById("desktopProjectMenu");
  const projectChoices = document.getElementById("desktopProjectChoices");
  const folderLabel = document.getElementById("desktopFolderLabel");
  const settings = document.getElementById("desktopSettings");
  const settingsScreen = document.getElementById("settingsScreen");
  const workspaceShell = document.getElementById("workspaceShell");
  const status = document.getElementById("desktopStatus");
  const approval = document.getElementById("desktopApproval");
  const approvalQueue = [];
  const projectsUi = document.getElementById("desktopProjectTreeTemplate").content.cloneNode(true);
  const projectTree = projectsUi.querySelector("#desktopProjectTree");
  const treeAdd = projectsUi.querySelector("#desktopTreeAdd");
  const sharedChatList = document.getElementById("agentsList");
  const sharedChatPane = document.createElement("div");
  sharedChatList.before(sharedChatPane);
  sharedChatPane.append(sharedChatList);
  projectsUi.querySelector(".desktop-tree-heading").append(document.getElementById("openArchiveBtn"));
  document.getElementById("agentsScreen").prepend(projectsUi);

  const chatsByProject = new Map();
  const loadingChats = new Set();
  const savingFolders = new Set();
  const chatLoadsFailed = new Set();
  const treeFolders = new Map();
  const menuFolders = new Map();
  const projectPaths = new Map();
  let folders = [];
  let activePath;
  let activeAgentId;
  let generation = null;
  let switching = false;
  let queuedNavigation;
  let panelState = { agentsRailOpen: true };
  let chatFilter;
  let chatQuery = "";
  let pendingApproval;
  let projectTransition;
  let panelInitialized = false;

  function showStatus(text = "", isError = false) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle("is-error", isError);
  }

  function showError(error) {
    showStatus(String(error?.message || error), true);
  }

  function postMessage(message) {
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
    setState: (value) => { panelState = value; },
  });

  function nameOf(path) {
    return path.split("/").pop() || path;
  }

  function icon(name, className = "material-symbols-outlined") {
    const element = document.createElement("span");
    element.className = className;
    element.setAttribute("aria-hidden", "true");
    element.textContent = name;
    return element;
  }

  function button(className, label, action) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className;
    element.setAttribute("aria-label", label);
    element.addEventListener("click", action);
    return element;
  }

  function folderToggle(path, expanded, listId, className) {
    const name = nameOf(path);
    const toggle = button(className, name, () => toggleProject(path, toggle.getAttribute("aria-expanded") !== "true"));
    toggle.title = path;
    toggle.disabled = savingFolders.has(path);
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-controls", listId);
    if (path === activePath) toggle.setAttribute("aria-current", "true");
    const label = document.createElement("span");
    label.className = "desktop-folder-name";
    label.textContent = name;
    toggle.append(icon("chevron_right"), icon("folder"), label);
    return toggle;
  }

  function chatRow(path, chat) {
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

  function positionChild(parent, child, index) {
    const position = parent.children[index];
    if (child !== position) parent.insertBefore(child, position || null);
  }

  function updateChatRow(block, path, chat) {
    const row = block.querySelector(".agent-row");
    const label = row.querySelector(".agent-name");
    const marker = row.querySelector(".agent-list-status");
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

  function renderProjectChats(list, path, query = "") {
    const saved = chatsByProject.get(path);
    const chats = (saved || []).filter((chat) =>
      !query || `${chat.name || ""}\n${chat.preview || ""}`.toLowerCase().includes(query)
    );
    if (!chats.length) {
      const empty = list.querySelector(".desktop-project-empty") || document.createElement("p");
      empty.className = "desktop-project-empty";
      if (chatLoadsFailed.has(path)) empty.textContent = "Не удалось загрузить чаты.";
      else if (!saved) empty.textContent = "Загрузка чатов…";
      else empty.textContent = query ? "Ничего не найдено" : "Пока нет чатов";
      if (list.firstElementChild !== empty) list.replaceChildren(empty);
      return;
    }

    const rows = new Map([...list.children].map((row) => [row.dataset.chatId, row]));
    chats.forEach((chat, index) => {
      const row = rows.get(chat.id) || chatRow(path, chat);
      updateChatRow(row, path, chat);
      positionChild(list, row, index);
    });
    while (list.children.length > chats.length) list.lastElementChild.remove();
  }

  function renderProjectMenu() {
    if (!projectMenu.open) return;
    folders.forEach(({ path, expanded }, index) => {
      let entry = menuFolders.get(path);
      if (!entry) {
        const section = document.createElement("section");
        const contents = document.createElement("div");
        contents.className = "desktop-menu-project-contents";
        const toggle = folderToggle(path, expanded, "", "desktop-menu-row");
        const open = button("desktop-menu-row", `Открыть проект ${nameOf(path)}`, () => openProject(path));
        open.append(icon("open_in_new"), document.createTextNode("Открыть проект"));
        const chats = document.createElement("div");
        chats.className = "desktop-menu-chats agents-list is-v2";
        contents.append(open, chats);
        section.append(toggle, contents);
        entry = { section, contents, toggle, chats };
        menuFolders.set(path, entry);
      }
      const { section, contents, toggle, chats } = entry;
      contents.id = `desktopMenuProject-${index}`;
      contents.hidden = !expanded;
      toggle.setAttribute("aria-controls", contents.id);
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.disabled = savingFolders.has(path);
      if (path === activePath) toggle.setAttribute("aria-current", "true");
      else toggle.removeAttribute("aria-current");
      if (expanded) renderProjectChats(chats, path);
      positionChild(projectChoices, section, index);
    });
    while (projectChoices.children.length > folders.length) projectChoices.lastElementChild.remove();
  }

  function renderTree() {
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
        const toggle = folderToggle(path, expanded, "", "desktop-folder-row");
        const addChat = button("icon-btn", `Новый чат в ${name}`, () => openProject(path, { type: "newChat" }));
        addChat.title = "Новый чат";
        addChat.append(icon("add"));
        heading.append(toggle, addChat);
        section.append(heading, list);
        entry = { section, toggle, list };
        treeFolders.set(path, entry);
      }

      const { section, toggle, list } = entry;
      list.id = `desktopProjectChats-${index}`;
      toggle.setAttribute("aria-controls", list.id);
      const live = path === activePath;
      if (live) {
        toggle.setAttribute("aria-current", "true");
        if (sharedChatPane.parentElement !== list) list.replaceChildren(sharedChatPane);
      } else {
        toggle.removeAttribute("aria-current");
      }
      positionChild(projectTree, section, index);
      updateProjectTreeFolder(path, entry.live !== live);
      entry.live = live;
    });
  }

  function renderProjectLists() {
    renderTree();
    renderProjectMenu();
  }

  function updateProjectTreeFolder(path, refreshChats = false) {
    const folder = folders.find((item) => item.path === path);
    const entry = treeFolders.get(path);
    if (!folder || !entry) return;
    const { toggle, list } = entry;
    toggle.disabled = savingFolders.has(path);
    toggle.setAttribute("aria-expanded", String(folder.expanded));
    list.hidden = !folder.expanded;
    if (refreshChats && path !== activePath) renderProjectChats(list, path, chatQuery);
  }

  function loadSavedChats(path) {
    if (chatsByProject.has(path) || loadingChats.has(path)) return;
    loadingChats.add(path);
    chatLoadsFailed.delete(path);
    void core.invoke("project_chats", { path }).then((chats) => {
      if (!chatsByProject.has(path)) chatsByProject.set(path, chats);
    }).catch((error) => {
      chatLoadsFailed.add(path);
      showError(error);
    }).finally(() => {
      loadingChats.delete(path);
      updateProjectTreeFolder(path, true);
      renderProjectMenu();
    });
  }

  function applyProjects(projects) {
    folders = projects.folders;
    folderLabel.hidden = !activePath;
    folderLabel.textContent = activePath ? nameOf(activePath) : "";
    folderLabel.title = activePath || "";
    renderProjectLists();
    folders.filter(({ expanded }) => expanded).forEach(({ path }) => loadSavedChats(path));
  }

  async function toggleProject(path, expanded) {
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
      renderProjectMenu();
    }
  }

  function useWorkspace(workspace, action) {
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
      failProjectTransition("Не удалось загрузить чат. Откройте проект повторно из меню «Проект».");
    }, 15_000) };
    workspaceShell.inert = true;
    settingsScreen.inert = true;
    settings.disabled = true;
    requestProjectChat(action || { type: "ready", surface: "panel" });
  }

  function requestProjectChat(message) {
    const transition = projectTransition;
    void core.invoke("panel_message", { generation, message, reveal: message.type === "ready" }).catch((error) => {
      if (projectTransition === transition) failProjectTransition(error);
    });
  }

  function takeProjectTransition() {
    const transition = projectTransition;
    if (transition) clearTimeout(transition.timer);
    projectTransition = undefined;
    workspaceShell.inert = false;
    settingsScreen.inert = false;
    return transition;
  }

  function failProjectTransition(error) {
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
  }

  function receivePanelMessage(message) {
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
  }

  async function changeProject(path, action) {
    switching = true;
    workspaceShell.inert = true;
    settingsScreen.inert = true;
    try {
      useWorkspace(await core.invoke("select_project", { path }), action);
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

  async function chooseWorkspace() {
    projectMenu.open = false;
    if (switching || projectTransition) return;
    switching = true;
    try {
      useWorkspace(await core.invoke("choose_workspace"));
    } catch (error) {
      showError(error);
    } finally {
      switching = false;
      flushNavigation();
      showNextApproval();
    }
  }

  function openProject(path, action) {
    projectMenu.open = false;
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

  function flushNavigation() {
    if (!queuedNavigation || switching || projectTransition) return;
    const { path, action } = queuedNavigation;
    queuedNavigation = undefined;
    void openProject(path, action);
  }

  function showNextApproval() {
    if (pendingApproval || approval.open || switching || projectTransition) return;
    const index = approvalQueue.findIndex((request) => request.generation === generation);
    if (index === -1) return;
    [pendingApproval] = approvalQueue.splice(index, 1);
    document.getElementById("desktopApprovalTool").textContent = pendingApproval.toolName;
    document.getElementById("desktopApprovalDetails").textContent = pendingApproval.preview;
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

  function mountChatFilter() {
    if (chatFilter) return;
    chatFilter = sharedChatPane.querySelector(".agents-filter");
    if (!chatFilter) return;
    projectTree.before(chatFilter);
    const input = chatFilter.querySelector("input");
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
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") update();
    });
  }

  function handlePanelMessage(message) {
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
      renderProjectMenu();
    }
    window.dispatchEvent(new MessageEvent("message", { data: message }));

    if (message.type === "agentsList") mountChatFilter();
    if (message.type === "showChat") {
      html.dataset.desktopReady = "";
      settings.disabled = false;
      renderProjectMenu();
    }
  }

  async function start() {
    await event.listen("harbor-sidecar", ({ payload: event }) => {
      const path = projectPaths.get(event.generation);
      if (!path) return;
      if (event.exited) {
        projectPaths.delete(event.generation);
        for (let index = approvalQueue.length - 1; index >= 0; index--) {
          if (approvalQueue[index].generation === event.generation) approvalQueue.splice(index, 1);
        }
        if (pendingApproval?.generation === event.generation) {
          pendingApproval = undefined;
          approval.close();
        }
        if (event.generation === generation) {
          failProjectTransition("Pi завершил работу. Откройте проект повторно из меню «Проект».");
        }
        chatsByProject.delete(path);
        loadSavedChats(path);
        return;
      }
      const { method, params, error, result } = event.payload;
      if (method === "host.requestToolApproval") {
        approvalQueue.push({ ...params, generation: event.generation });
        showNextApproval();
        return;
      }
      if (event.generation !== generation) {
        if (method === "hostToWebview" && params.type === "agentsList") {
          chatsByProject.set(path, params.agents);
          updateProjectTreeFolder(path, true);
          renderProjectMenu();
        }
        return;
      }
      if (method === "hostToWebview") {
        receivePanelMessage(params);
      } else if (method === "host.openExternal") {
        void core.invoke("open_external", { url: params.url }).catch(showError);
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

    document.getElementById("desktopAddProject").addEventListener("click", chooseWorkspace);
    treeAdd.addEventListener("click", chooseWorkspace);
    projectMenu.addEventListener("toggle", renderProjectMenu);
    document.addEventListener("click", (event) => {
      if (!projectMenu.contains(event.target)) projectMenu.open = false;
    });
    projectMenu.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && projectMenu.open) {
        event.stopPropagation();
        projectMenu.open = false;
        projectMenu.querySelector("summary").focus();
      }
    });
    settings.addEventListener("click", () => {
      if (settingsScreen.hidden) {
        postMessage({ type: "showSettings" });
      } else if (activeAgentId) {
        postMessage({ type: "openAgent", agentId: activeAgentId });
      }
    });
    const syncSettingsButton = () => {
      const label = settingsScreen.hidden ? "Настройки" : "Вернуться к чату";
      settings.title = label;
      settings.setAttribute("aria-label", label);
      settings.firstElementChild.textContent = settingsScreen.hidden ? "settings" : "arrow_back";
    };
    new MutationObserver(syncSettingsButton).observe(settingsScreen, {
      attributes: true,
      attributeFilter: ["hidden"],
    });

    applyProjects(await core.invoke("get_projects"));
    useWorkspace(await core.invoke("initial_workspace"));
  }

  window.addEventListener("DOMContentLoaded", () => { void start().catch(showError); });
})();
