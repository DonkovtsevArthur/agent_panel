  import { panelState } from "./lib/panel-state.js";
  import { host, state, t } from "./01-bootstrap-i18n.js";
  import { agentsListEl, agentsRailBackdrop, agentsScreen, archiveListEl, archiveScreen, chatScreen, gitScreen, chatSearchInput, chatSearchPanel, chatSearchResults, composerEl, mcpScreen, messagesEl, settingsScreen, toggleAgentsRailBtn, workspaceShell } from "./02-dom-refs.js";
  import { contextMax, contextUsed, setContextUsage } from "./08-scroll-and-turns.js";
  import { closeMcpCustomEditModal, closeMcpEditModal, renderMcpServersList, renderSkillsSettings } from "./12-settings-mcp-skills.js";
  import { renderPluginsSettings } from "./12b-settings-plugins.js";
  import { focusPrompt } from "./15-plan-build-scm.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { animateStaggerIn, flashElement } from "./lib/motion.js";
  import { setMessageContent } from "./17-message-render.js";
  import { settingsBody } from "./19-clipboard-bindings.js";
  import { activeAgentId } from "./20-message-router.js";
  export let workspaceNarrow = false;
  let currentScreen = "chat";
  let mcpScreenOpen = false;
  export let chatSearchOpen = false;
  let chatSearchScope = "current";
  let chatSearchRequestId = 0;
  let chatSearchTimer = null;
  export let chatSearchHits = [];
  export let chatSearchActiveIndex = -1;
  let chatSearchHighlightTimer = null;
  export let chatSearchPendingRequestId = "";
  export let chatSearchMatchEls = [];
  export let chatSearchMatchIndex = -1;
  // Раздел берём из DOM: в JetBrains навигацию по меню перехватывает
  // capture-обработчик хоста и панельный click не срабатывает.
  function activeSettingsCategory() {
    const btn = document.querySelector(
      "#settingsNav .settings-nav-item.is-active"
    );
    return (btn && btn.getAttribute("data-settings-cat")) || "models";
  }

  export function showSettingsCategory(category) {
    const allowed = [
      "models",
      "vision",
      "modes",
      "language",
      "appearance",
      "notifications",
      "commit",
      "mcp",
      "skills",
      "plugins",
      "agent",
      "worktree",
      "advanced",
    ];
    const cat = allowed.includes(category) ? category : "models";
    const nav = document.getElementById("settingsNav");
    if (nav) {
      nav.querySelectorAll(".settings-nav-item").forEach((btn) => {
        btn.classList.toggle(
          "is-active",
          btn.getAttribute("data-settings-cat") === cat
        );
      });
      // Узкая панель: вкладки — горизонтальная лента; держим активную в кадре.
      const activeBtn = nav.querySelector(".settings-nav-item.is-active");
      if (activeBtn && nav.scrollWidth > nav.clientWidth + 1) {
        try {
          activeBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
        } catch {
          /* old engines */
        }
      }
    }
    document.querySelectorAll("[data-settings-panel]").forEach((panel) => {
      panel.hidden = panel.getAttribute("data-settings-panel") !== cat;
    });
    mcpScreenOpen = cat === "mcp";
    if (cat === "mcp") {
      renderMcpServersList();
      host.postMessage({ type: "figmaRefreshStatus" });
      host.postMessage({ type: "mcpRefreshList" });
    } else {
      closeMcpEditModal();
      closeMcpCustomEditModal();
    }
    if (cat === "skills") {
      renderSkillsSettings();
      host.postMessage({ type: "skillsRefreshList" });
    }
    if (cat === "plugins") {
      renderPluginsSettings();
      host.postMessage({ type: "pluginsRefreshList" });
    }
    if (settingsBody) {
      settingsBody.scrollTop = 0;
    }
  }

  export function syncAgentsRailToggleUi() {
    if (!toggleAgentsRailBtn) {
      return;
    }
    // Harbor Desktop: the rail is the left panel (projects menu + chat list),
    // and its toggle mirrors the right-panel toggle (desktop-dock-toggle):
    // dock icon plus a tooltip that names the panel.
    const isDesktop = document.documentElement.getAttribute("data-shell") === "desktop";
    const label = panelState.agentsRailOpen
      ? t(isDesktop ? "hideLeftPanel" : "hideAgentsList")
      : t(isDesktop ? "showLeftPanel" : "showAgentsList");
    toggleAgentsRailBtn.title = label;
    toggleAgentsRailBtn.setAttribute("aria-label", label);
    toggleAgentsRailBtn.setAttribute(
      "aria-pressed",
      panelState.agentsRailOpen ? "true" : "false"
    );
    const icon = toggleAgentsRailBtn.querySelector(".material-symbols-outlined");
    if (icon) {
      if (isDesktop) {
        // Material's dock_to_right draws the narrow pane on the left — the
        // left panel this button toggles.
        icon.textContent = "dock_to_right";
      } else {
        // Both states use menu_open; CSS mirrors it when closed so the chevron
        // points right (opens to the right) and flips left (hide) when open.
        icon.textContent = "menu_open";
      }
    }
  }

  function persistAgentsRailOpen() {
    state.agentsRailOpen = panelState.agentsRailOpen;
    host.setState(state);
  }

  export function applyAgentsRailVisibility() {
    if (workspaceShell) {
      workspaceShell.classList.toggle("is-rail-open", panelState.agentsRailOpen);
      workspaceShell.classList.toggle("is-narrow", workspaceNarrow);
    }
    const onChat = currentScreen === "chat";
    if (agentsScreen) {
      // On the chat screen the rail stays in the layout so CSS can animate its
      // open/close (`.is-rail-open` collapses it); `hidden` is only for other screens.
      agentsScreen.hidden = !onChat;
      agentsScreen.toggleAttribute("inert", !(onChat && panelState.agentsRailOpen));
    }
    if (agentsRailBackdrop) {
      agentsRailBackdrop.hidden = !onChat;
    }
    syncAgentsRailToggleUi();
  }

  export function setAgentsRailOpen(open, opts) {
    const next = Boolean(open);
    const wasOpen = panelState.agentsRailOpen;
    if (wasOpen === next && !(opts && opts.force)) {
      applyAgentsRailVisibility();
      return;
    }
    panelState.agentsRailOpen = next;
    persistAgentsRailOpen();
    applyAgentsRailVisibility();
    if (!wasOpen && next && agentsListEl && agentsScreen && !agentsScreen.hidden) {
      animateStaggerIn(agentsListEl.querySelectorAll(".agent-block"), 24);
    }
  }

  export function updateWorkspaceNarrow() {
    if (!workspaceShell) {
      return;
    }
    const width = workspaceShell.getBoundingClientRect().width;
    const nextNarrow = width > 0 && width < 600;
    if (nextNarrow === workspaceNarrow) {
      return;
    }
    workspaceNarrow = nextNarrow;
    applyAgentsRailVisibility();
  }

  /** On narrow panels, collapse model + intelligence chips to icons so they
   *  never get clipped off the composer's right edge. */
  export function updateComposerCompact() {
    if (!composerEl) {
      return;
    }
    const w = composerEl.getBoundingClientRect().width;
    composerEl.classList.toggle("is-compact", w > 0 && w < 360);
  }

  export function showScreen(name) {
    let screen =
      name === "chat" ||
      name === "archive" ||
      name === "settings" ||
      name === "mcp" || name === "git"
        ? name
        : "agents";
    if (screen === "agents") {
      setAgentsRailOpen(true);
      screen = "chat";
    }
    const settingsAlreadyVisible =
      currentScreen === "settings" || currentScreen === "mcp";
    const screenChanged = currentScreen !== screen;
    currentScreen = screen;
    const settingsVisible = screen === "settings" || screen === "mcp";
    if (settingsVisible && !settingsAlreadyVisible) {
      // FR-HYG-01: the provider auth statuses are requested when Settings
      // opens — the message must live in both directions.
      host.postMessage({ type: "providerAuthStatusRequest" });
    }
    mcpScreenOpen = screen === "mcp";
    if (workspaceShell) {
      workspaceShell.hidden = screen !== "chat";
    }
    if (screen === "chat") {
      updateComposerCompact();
    }
    if (archiveScreen) {
      archiveScreen.hidden = screen !== "archive";
    } if (gitScreen) { gitScreen.hidden = screen !== "git"; } if (screen === "git" && screenChanged) { host.postMessage({ type: "gitPanelRequest" }); }
    if (settingsScreen) {
      settingsScreen.hidden = !settingsVisible;
    }
    if (mcpScreen) {
      // Modals only — never show as a full screen.
      mcpScreen.hidden = true;
    }
    if (chatScreen) {
      chatScreen.hidden = screen !== "chat";
    }
    applyAgentsRailVisibility();
    // Only on an actual screen switch: showChat/showScreen run after every
    // host update, and re-staggering a still-open agents rail made it blink
    // on every send / stop.
    if (screenChanged && screen === "archive" && archiveListEl) {
      animateStaggerIn(archiveListEl.querySelectorAll(".agent-block"), 24);
    } else if (
      screenChanged &&
      screen === "chat" &&
      panelState.agentsRailOpen &&
      agentsListEl &&
      agentsScreen &&
      !agentsScreen.hidden
    ) {
      animateStaggerIn(agentsListEl.querySelectorAll(".agent-block"), 24);
    }
    if (screen === "chat") {
      setContextUsage(contextUsed, contextMax);
      if (!chatSearchOpen) {
        focusPrompt();
      }
      updateWorkspaceNarrow();
    }
    if (settingsVisible) {
      // Повторный показ уже открытых настроек (JetBrains шлёт showSettings
      // несколько раз: sidecar + ретраи инъекции) не сбрасывает раздел.
      showSettingsCategory(
        screen === "mcp"
          ? "mcp"
          : settingsAlreadyVisible
            ? activeSettingsCategory()
            : "models"
      );
    } else {
      closeMcpEditModal();
      closeMcpCustomEditModal();
    }
    if (screen !== "chat" && chatSearchOpen) {
      closeChatSearch();
    }
  }

  function highlightQueryInText(text, query) {
    const raw = String(text || "");
    const q = String(query || "").trim();
    if (!q) {
      return escapeHtml(raw);
    }
    const lower = raw.toLowerCase();
    const qLower = q.toLowerCase();
    let out = "";
    let cursor = 0;
    let idx = lower.indexOf(qLower, cursor);
    while (idx !== -1) {
      out += escapeHtml(raw.slice(cursor, idx));
      out +=
        `<mark class="chat-search-mark">` +
        escapeHtml(raw.slice(idx, idx + q.length)) +
        `</mark>`;
      cursor = idx + q.length;
      idx = lower.indexOf(qLower, cursor);
    }
    out += escapeHtml(raw.slice(cursor));
    return out;
  }

  function getMsgRole(el) {
    if (!el) {
      return "assistant";
    }
    if (el.classList.contains("user")) {
      return "user";
    }
    if (el.classList.contains("error")) {
      return "error";
    }
    if (el.classList.contains("system")) {
      return "system";
    }
    if (el.classList.contains("tool")) {
      return "tool";
    }
    return "assistant";
  }

  function wrapMatchesInTextNode(textNode, query) {
    const text = textNode.nodeValue;
    if (!text || !textNode.parentNode) {
      return false;
    }
    const qLower = query.toLowerCase();
    const lower = text.toLowerCase();
    let idx = lower.indexOf(qLower);
    if (idx === -1) {
      return false;
    }
    const frag = document.createDocumentFragment();
    let cursor = 0;
    const qLen = qLower.length;
    while (idx !== -1) {
      if (idx > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, idx)));
      }
      const mark = document.createElement("mark");
      mark.className = "chat-search-mark";
      mark.textContent = text.slice(idx, idx + qLen);
      frag.appendChild(mark);
      cursor = idx + qLen;
      idx = lower.indexOf(qLower, cursor);
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
    return true;
  }

  function highlightTextInElement(root, query) {
    if (!root || !query) {
      return false;
    }
    const qLower = query.toLowerCase();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      const parent = current.parentElement;
      if (!parent) {
        continue;
      }
      if (parent.closest("textarea, input, .msg-edit-composer, .msg-actions")) {
        continue;
      }
      if (parent.closest("mark.chat-search-mark")) {
        continue;
      }
      if (!current.nodeValue || !current.nodeValue.toLowerCase().includes(qLower)) {
        continue;
      }
      nodes.push(current);
    }
    let found = false;
    for (const node of nodes) {
      if (wrapMatchesInTextNode(node, query)) {
        found = true;
      }
    }
    return found;
  }

  export function focusChatSearchMatch(index, scrollIntoView) {
    if (!messagesEl || !chatSearchMatchEls.length) {
      chatSearchMatchIndex = -1;
      return;
    }
    messagesEl.querySelectorAll(".msg.is-search-current").forEach((el) => {
      el.classList.remove("is-search-current");
    });
    const len = chatSearchMatchEls.length;
    chatSearchMatchIndex = ((index % len) + len) % len;
    const el = chatSearchMatchEls[chatSearchMatchIndex];
    if (!el) {
      return;
    }
    el.classList.add("is-search-current");
    flashElement(el.closest(".msg-wrap") || el);
    if (scrollIntoView !== false) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  export function applyInChatSearchHighlights(query) {
    if (!messagesEl) {
      return;
    }
    const q = String(query || "").trim();
    const msgs = messagesEl.querySelectorAll(
      ".msg.user, .msg.assistant, .msg.error"
    );
    chatSearchMatchEls = [];
    chatSearchMatchIndex = -1;

    msgs.forEach((el) => {
      el.classList.remove(
        "has-search-match",
        "is-search-current",
        "is-search-hit"
      );
      const existingBody = el.querySelector(".msg-body");
      if (existingBody) {
        existingBody.classList.remove("has-search-match-fallback");
      }
      if (el.classList.contains("is-editing")) {
        return;
      }
      const raw = el.dataset.raw;
      if (raw == null) {
        return;
      }
      const role = getMsgRole(el);
      setMessageContent(el, role, raw);
      if (!chatSearchOpen || q.length < 1) {
        return;
      }
      if (!raw.toLowerCase().includes(q.toLowerCase())) {
        return;
      }
      const body = el.querySelector(".msg-body");
      const marked = highlightTextInElement(body, q);
      // Даже если текст разбит по DOM-узлам — помечаем сообщение.
      el.classList.add("has-search-match");
      chatSearchMatchEls.push(el);
      if (!marked && body) {
        body.classList.add("has-search-match-fallback");
      }
    });

    if (chatSearchMatchEls.length) {
      focusChatSearchMatch(0, true);
    }
  }

  function clearMessageSearchHighlight() {
    if (chatSearchHighlightTimer) {
      clearTimeout(chatSearchHighlightTimer);
      chatSearchHighlightTimer = null;
    }
    if (!messagesEl) {
      return;
    }
    messagesEl
      .querySelectorAll(".is-search-hit")
      .forEach((el) => el.classList.remove("is-search-hit"));
  }

  export function highlightMessageByIndex(index) {
    clearMessageSearchHighlight();
    if (!messagesEl || !Number.isInteger(index) || index < 0) {
      return;
    }
    const el = messagesEl.querySelector(`.msg[data-index="${index}"]`);
    if (!el) {
      return;
    }
    const target = el.closest(".msg-wrap") || el;
    target.classList.add("is-search-hit");
    flashElement(target);
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    chatSearchHighlightTimer = setTimeout(() => {
      target.classList.remove("is-search-hit");
      chatSearchHighlightTimer = null;
    }, 2400);
  }

  function syncChatSearchBody() {
    const query = chatSearchInput
      ? String(chatSearchInput.value || "").trim()
      : "";
    const showResults =
      chatSearchOpen && chatSearchScope === "all" && query.length >= 1;
    if (chatSearchResults) {
      chatSearchResults.hidden = !showResults;
    }
    if (messagesEl) {
      messagesEl.hidden = false;
    }
    if (chatScreen) {
      chatScreen.classList.toggle("is-searching", chatSearchOpen);
    }
  }

  export function renderChatSearchResults(hits, query) {
    if (!chatSearchResults) {
      return;
    }
    chatSearchHits = Array.isArray(hits) ? hits : [];
    chatSearchActiveIndex = chatSearchHits.length ? 0 : -1;
    const q = String(query || "").trim();
    syncChatSearchBody();

    if (chatSearchScope !== "all" || q.length < 1) {
      chatSearchResults.innerHTML = "";
      return;
    }
    if (!chatSearchHits.length) {
      chatSearchResults.innerHTML =
        `<div class="chat-search-empty">${t("nothingFound")}</div>`;
      return;
    }

    chatSearchResults.innerHTML = chatSearchHits
      .map((hit, index) => {
        const roleLabel = hit.role === "user" ? t("you") : t("agent");
        return (
          `<button type="button" class="chat-search-hit${
            index === chatSearchActiveIndex ? " is-active" : ""
          }" role="option" data-index="${index}">` +
          `<div class="chat-search-hit-meta">` +
          `<span class="chat-search-hit-role">${escapeHtml(roleLabel)}</span>` +
          `<span class="chat-search-hit-agent">${escapeHtml(
            hit.agentName || t("agent")
          )}</span>` +
          `<span class="chat-search-hit-time">${escapeHtml(
            hit.time || ""
          )}</span>` +
          `</div>` +
          `<div class="chat-search-hit-snippet">${highlightQueryInText(
            hit.snippet || "",
            q
          )}</div>` +
          `</button>`
        );
      })
      .join("");
  }

  export function setChatSearchActiveIndex(next) {
    if (!chatSearchHits.length || !chatSearchResults) {
      return;
    }
    const max = chatSearchHits.length - 1;
    chatSearchActiveIndex = Math.max(0, Math.min(max, next));
    chatSearchResults.querySelectorAll(".chat-search-hit").forEach((el, i) => {
      el.classList.toggle("is-active", i === chatSearchActiveIndex);
    });
    const active = chatSearchResults.querySelector(
      `.chat-search-hit[data-index="${chatSearchActiveIndex}"]`
    );
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest" });
    }
  }

  function requestChatSearch() {
    if (!chatSearchOpen) {
      return;
    }
    const query = chatSearchInput ? String(chatSearchInput.value || "") : "";
    applyInChatSearchHighlights(query);
    syncChatSearchBody();
    if (String(query).trim().length < 1) {
      renderChatSearchResults([], query);
      return;
    }
    if (chatSearchScope !== "all") {
      renderChatSearchResults([], query);
      return;
    }
    const requestId = `cs_${Date.now().toString(36)}_${++chatSearchRequestId}`;
    host.postMessage({
      type: "searchChat",
      requestId,
      query,
      scope: "all",
      role: "all",
      date: "any",
    });
    chatSearchPendingRequestId = requestId;
  }

  export function scheduleChatSearch() {
    const query = chatSearchInput ? String(chatSearchInput.value || "") : "";
    applyInChatSearchHighlights(query);
    syncChatSearchBody();
    if (chatSearchTimer) {
      clearTimeout(chatSearchTimer);
    }
    chatSearchTimer = setTimeout(() => {
      chatSearchTimer = null;
      requestChatSearch();
    }, 160);
  }

  export function openSearchHit(hit) {
    if (!hit || !hit.agentId) {
      return;
    }
    const messageIndex = Number(hit.messageIndex);
    if (!Number.isInteger(messageIndex) || messageIndex < 0) {
      return;
    }
    closeChatSearch();
    if (
      hit.agentId === activeAgentId &&
      (!hit.chatId || hit.chatId === panelState.activeChatId) &&
      chatScreen &&
      !chatScreen.hidden
    ) {
      highlightMessageByIndex(messageIndex);
      return;
    }
    panelState.pendingHighlightIndex = messageIndex;
    const payload = {
      type: "openSearchHit",
      agentId: hit.agentId,
      messageIndex,
    };
    if (hit.chatId) {
      payload.chatId = hit.chatId;
    }
    host.postMessage(payload);
  }

  export function openChatSearch(opts) {
    if (!chatSearchPanel) {
      return;
    }
    const fromAgents = Boolean(opts && opts.fromAgents);
    if (chatScreen && chatScreen.hidden) {
      panelState.pendingOpenSearch = opts || { fromAgents: true };
      if (activeAgentId) {
        host.postMessage({ type: "openAgent", agentId: activeAgentId });
      }
      return;
    }
    chatSearchOpen = true;
    chatSearchPanel.hidden = false;
    if (fromAgents || !activeAgentId) {
      chatSearchScope = "all";
    } else if (!opts || opts.scope == null) {
      chatSearchScope = "current";
    } else {
      chatSearchScope = opts.scope;
    }
    syncChatSearchBody();
    if (chatSearchInput) {
      chatSearchInput.focus();
      chatSearchInput.select();
    }
    scheduleChatSearch();
  }

  export function closeChatSearch() {
    chatSearchOpen = false;
    if (chatSearchTimer) {
      clearTimeout(chatSearchTimer);
      chatSearchTimer = null;
    }
    if (chatSearchPanel) {
      chatSearchPanel.hidden = true;
    }
    chatSearchHits = [];
    chatSearchActiveIndex = -1;
    chatSearchPendingRequestId = "";
    if (chatSearchResults) {
      chatSearchResults.innerHTML = "";
    }
    applyInChatSearchHighlights("");
    syncChatSearchBody();
  }

