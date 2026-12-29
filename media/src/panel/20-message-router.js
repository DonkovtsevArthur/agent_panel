  import { panelState } from "./lib/panel-state.js";
  import { host, t, UI_SURFACE } from "./01-bootstrap-i18n.js";
  import { applyUiAppearance, applyUiFontSize, chatAgentNameEl, chatSearchInput, chatTitleEl, messagesEl, promptEl, renderChatWorkspaceLabel, settingsScreen, updateCommitScopeWorkspaceOption } from "./02-dom-refs.js";
  import { applySoundNotificationPrefs, handleSoundFileData, playRunFinishedSound } from "./03-notifications.js";
  import { addPendingSelection, awaitingQueuedSendAck, clearMessageQueue, clearPendingAttachments, clearPendingMentions, mergePendingAttachments, promptSuggestionVisible, refreshPromptSuggestion, renderMessageQueue, requestPromptSuggestionIfMissing, setPromptSuggestion } from "./05-composer-core.js";
  import { forceHarborUiRepaint, harborHostAvailable } from "./06-jetbrains-polyfills.js";
  import { handleMentionResults } from "./07-composer-dom.js";
  import { applyAgentStatusState, applyDraftPromptForChat, canRegenerate, contextMax, ensureRegenerateButton, mergeEditingAttachments, persistDraftPrompt, renderChatBranches, restoreDraftPrompt, scrollToBottom, setAgentStatus, setCanRegenerate, setContextUsage } from "./08-scroll-and-turns.js";
  import { applyRunDurationToTimeline, cleanSealedThinkingPlaceholders, clearStoppedRunArtifacts, completeRunningTodoPlans, dedupeTurnTimelines, ensureActiveToolGroup, finishRunWithError, markFailedToolGroups, sealToolGroups, timelineLooksLikeTransportFailure, upsertAgentStep, upsertReasoning } from "./09-timeline-tools.js";
  import { chatSearchOpen, chatSearchPendingRequestId, highlightMessageByIndex, openChatSearch, renderChatSearchResults, showScreen, showSettingsCategory } from "./10-navigation-search.js";
  import { onProviderAuthStatus, onProviderModelsListed, renderFigmaStatus, renderProviderConnStatus, showSettingsSaveResult } from "./11-settings-providers-models.js";
  import { renderMcpServersList, renderSkillsSettings } from "./12-settings-mcp-skills.js";
  import { renderPluginsSettings, setPluginsInstallResult } from "./12b-settings-plugins.js";
  import { applyModes, fillSettings } from "./13-settings-persist-modes.js";
  import { renamingAgentId, renderAgentsList, renderArchiveList, syncActiveAgentHighlight } from "./14-agents-archive.js";
  import { appendReview, applyLivePlanStatus, applyScmButtons, insertComposerMentions, insertComposerText, presentProposedPlan, sendImplementPlanWithText, setComposerPlanBuild, stripPlanImplementWrapper, syncComposerPlanFromCache } from "./15-plan-build-scm.js";
  import { applyGitBranch, applyGitCommitDiff, applyGitOpResult, applyGitPanelData } from "./15b-git-panel.js";
  import { applyWorktreeResult, applyWorktreeState } from "./15c-worktree.js";
  import { appendMessage, renderChatWelcome, renderMessages, setMessageContent, showCopyToast } from "./17-message-render.js";
  import { applySelectedMode, applySelectedReasoningEffort, applySelectedTddMode, armQueueDrainFallback, fillModels, handleAttachUrisEmpty, models, setBusy, setIdleAndDrain, syncIdleAfterComposerInsert, updateReasonPickerVisibility } from "./18-pickers-and-send.js";
  import { copyWebviewSelection, handleHostClipboardImageResult, resolveClipboardTextFromHost } from "./19-clipboard-bindings.js";
  import { clearAskQuestionCard, handleAskQuestionMessage, refreshAskQuestionCard } from "./20b-question-card.js";
  import { paintAssistantMeta, paintLatestAssistantMeta } from "./21-feed-ux.js";
  import { setContextBreakdown } from "./22-context-popover.js";
  import { applyChatMaxWidth } from "./24-chat-width.js";
  export let userSlashCommands = [];
  export let agentsData = [];
  export let archiveAgentsData = [];
  export let activeAgentId = "";
  export let pluginsCache = { plugins: [], stateFile: "" };
  export let agentsArchivedCount = 0;
  /**
   * JetBrains: a late `ready` burst (init/showChat arriving right after the
   * page finished loading, or the host's 800 ms ready timer) must not yank the
   * user out of the Settings screen they just opened. Deliberate navigation
   * (New Chat from the toolbar while Settings is open) still wins — the
   * suppression only covers a short window after Settings was shown.
   * VS Code never sets __harborHost, so this stays inert there.
   */
  let settingsShownAt = 0;
  /** Streaming re-render throttle (~10/sec): the full markdown render is O(n). */
  const STREAM_RENDER_MIN_INTERVAL_MS = 100;
  let streamingLastRenderAt = 0;

  function settingsSwitchSuppressed() {
    if (
      typeof harborHostAvailable !== "function" ||
      !harborHostAvailable() ||
      !settingsScreen ||
      settingsScreen.hidden
    ) {
      return false;
    }
    return Date.now() - settingsShownAt < 4000;
  }
  /**
   * Load-time side effects of 20-message-router.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init20MessageRouter() {

  /**
   * Страховка от потерянного стартового state (JCEF OSR / webview reload):
   * пока init/settings не применился, boot-хвост ниже повторяет `ready`.
   */
  let initStateApplied = false;

  window.addEventListener("message", (event) => {
    /** @type {import("@panel/types/protocol").PanelHostMessage} */
    const msg = event.data;
    switch (msg.type) {
      case "init":
        if (msg.chatId) {
          panelState.activeChatId = msg.chatId;
        }
        fillModels(msg.models, msg.selectedModel, true);
        if (msg.fontSize != null) {
          applyUiFontSize(msg.fontSize);
        }
        if (msg.chatMaxWidth != null) {
          applyChatMaxWidth(msg.chatMaxWidth);
        }
        if (msg.appearanceTheme != null || msg.appearanceBrightness != null || msg.appearanceBackdrop != null) {
          applyUiAppearance(msg.appearanceTheme, msg.appearanceBrightness, msg.appearanceBackdrop);
        }
        if (msg.modes) {
          applyModes(msg.modes);
        }
        if (msg.soundNotificationsPrefs !== undefined) {
          applySoundNotificationPrefs(msg.soundNotificationsPrefs);
        }
        applySelectedMode(msg.selectedMode, { notify: false });
        applySelectedTddMode(msg.selectedTddMode, { notify: false });
        applySelectedReasoningEffort(msg.selectedReasoningEffort, {
          notify: false,
        });
        applyGitBranch(msg.gitBranch, msg.gitAvailable);
        applyWorktreeState(msg.worktree, msg.chatId);
        panelState.editingUserIndex = null;
        panelState.editingUserText = "";
        panelState.editingModelId = "";
        panelState.editingModeId = "";
        panelState.editingReasoningEffort = "";
        panelState.editingAttachments = [];
        panelState.pickAttachmentsForEdit = false;
        clearPendingAttachments();
        clearPendingMentions();
        setCanRegenerate(msg.canRegenerate);
        applyAgentStatusState(
          msg.status?.text || "",
          Boolean(msg.status?.hidden),
          msg.status?.phase,
          msg.status?.modelLabel || ""
        );
        renderMessages(msg.uiMessages || [], "restore", msg.scrollTop);
        if (msg.agentId) {
          activeAgentId = msg.agentId;
        }
        if (chatAgentNameEl && msg.agentName && renamingAgentId !== activeAgentId) {
          chatAgentNameEl.textContent = msg.agentName;
        }
        if (chatTitleEl && msg.chatTitle) {
          chatTitleEl.textContent = msg.chatTitle;
        }
        if (typeof msg.workspaceName === "string") {
          panelState.settingsWorkspaceName = msg.workspaceName.trim();
          updateCommitScopeWorkspaceOption();
          renderChatWorkspaceLabel();
        }
        if (msg.contextMax !== undefined || msg.contextUsed !== undefined) {
          setContextUsage(msg.contextUsed || 0, msg.contextMax || contextMax, {
            totalInputTokens: msg.totalInputTokens,
            totalOutputTokens: msg.totalOutputTokens,
            totalCacheReadTokens: msg.totalCacheReadTokens,
            totalCacheWriteTokens: msg.totalCacheWriteTokens,
            lastPromptTokens: msg.lastPromptTokens || 0,
            lastCacheReadTokens: msg.lastCacheReadTokens || 0,
          });
          setContextBreakdown(msg.contextBreakdown || null);
        }
        renderChatBranches(msg.branches);
        if (!settingsSwitchSuppressed()) {
          showScreen(msg.screen || "agents");
        }
        setBusy(Boolean(msg.busy), {
          runStartedAt:
            typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0,
        });
        renderMessageQueue();
        refreshAskQuestionCard();
        initStateApplied = true;
        host.postMessage({ type: "initApplied", surface: UI_SURFACE });
        break;
      case "attachUrisEmpty":
        handleAttachUrisEmpty(msg);
        break;
      case "clipboardImageResult":
        handleHostClipboardImageResult(msg);
        break;
      case "attachmentsAdded":
        if (panelState.pickAttachmentsForEdit) {
          // Picker was opened from the edit-composer "+" — attachments go to
          // the message being edited, not the main composer draft.
          panelState.pickAttachmentsForEdit = false;
          mergeEditingAttachments(msg.attachments || []);
        } else {
          mergePendingAttachments(msg.attachments || []);
        }
        break;
      case "fileSearchResults":
        handleMentionResults(msg);
        break;
      case "chatSearchResults":
        if (
          !chatSearchOpen ||
          (chatSearchPendingRequestId &&
            msg.requestId &&
            msg.requestId !== chatSearchPendingRequestId)
        ) {
          break;
        }
        renderChatSearchResults(
          msg.hits || [],
          chatSearchInput ? chatSearchInput.value : ""
        );
        break;
      case "agentsList":
        agentsData = Array.isArray(msg.agents) ? msg.agents : [];
        if (typeof msg.archivedCount === "number") {
          agentsArchivedCount = Math.max(0, msg.archivedCount);
        }
        {
          const active = agentsData.find((a) => a.active);
          if (active) {
            activeAgentId = active.id;
          }
        }
        renderAgentsList();
        // Недавние агенты на стартовом экране пустого чата.
        if (messagesEl.querySelector(".chat-welcome")) {
          renderChatWelcome();
        }
        if (
          !settingsSwitchSuppressed() &&
          (msg.screen === "agents" || msg.screen === "chat")
        ) {
          showScreen(msg.screen);
        }
        break;
      case "archiveList":
        archiveAgentsData = Array.isArray(msg.agents) ? msg.agents : [];
        renderArchiveList();
        showScreen("archive");
        break;
      case "showAgents":
        showScreen("agents");
        setBusy(Boolean(msg.busy), {
          runStartedAt:
            typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0,
        });
        break;
      case "showArchive":
        showScreen("archive");
        setBusy(Boolean(msg.busy), {
          runStartedAt:
            typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0,
        });
        break;
      case "showSettings":
        settingsShownAt = Date.now();
        showScreen("settings");
        if (msg.openMcp) {
          showSettingsCategory("mcp");
        } else if (
          typeof msg.settingsCategory === "string" &&
          msg.settingsCategory
        ) {
          showSettingsCategory(msg.settingsCategory);
        }
        // JetBrains OSR: the screen swap may come from a host-driven inject
        // without user input in the browser — force a paint frame.
        forceHarborUiRepaint();
        setBusy(Boolean(msg.busy), {
          runStartedAt:
            typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0,
        });
        break;
      case "openChatSearch":
        openChatSearch({ fromAgents: false });
        break;
      case "settings":
        fillSettings(msg.settings);
        if (UI_SURFACE === "settings" && settingsScreen && settingsScreen.hidden) {
          showScreen("settings");
        }
        initStateApplied = true;
        host.postMessage({ type: "initApplied", surface: UI_SURFACE });
        break;
      case "settingsSaveResult":
        showSettingsSaveResult(msg);
        break;
      case "fullscreenState":
        // Fullscreen editor tab: give the reading column more room than the
        // sidebar allows (media/panel.css → body.harbor-fullscreen).
        document.body.classList.toggle(
          "harbor-fullscreen",
          Boolean(msg.enabled)
        );
        break;
      case "uiFontSize":
        applyUiFontSize(msg.fontSize);
        break;
      case "uiChatMaxWidth":
        applyChatMaxWidth(msg.chatMaxWidth);
        break;
      case "uiAppearance":
        applyUiAppearance(msg.appearanceTheme, msg.appearanceBrightness, msg.appearanceBackdrop);
        break;
      case "providerModelsListed":
        onProviderModelsListed(msg);
        break;
      case "figmaStatus":
        renderFigmaStatus(msg.status || {});
        break;
      case "providerConnStatus":
        renderProviderConnStatus(msg.status || {});
        break;
      case "providerAuthStatus":
        onProviderAuthStatus(msg);
        break;
      case "mcpServers":
        panelState.mcpServersCache = Array.isArray(msg.servers) ? msg.servers : [];
        renderMcpServersList();
        break;
      case "mcpNotice":
        if (msg.text) {
          showCopyToast(String(msg.text));
        }
        break;
      case "skillsList":
        panelState.skillsCache = {
          enabled: msg.enabled !== false,
          directories: Array.isArray(msg.directories) ? msg.directories : [],
          skills: Array.isArray(msg.skills) ? msg.skills : [],
        };
        renderSkillsSettings();
        break;
      case "pluginsList":
        pluginsCache = {
          plugins: Array.isArray(msg.plugins) ? msg.plugins : [],
          stateFile: String(msg.stateFile || ""),
        };
        renderPluginsSettings();
        // FR-HYG-01: a plugin install/uninstall changes which providers have
        // auth status — ask the host for the fresh statuses.
        host.postMessage({ type: "providerAuthStatusRequest" });
        break;
      case "pluginsInstallResult":
        setPluginsInstallResult(msg);
        break;
      case "slashCommandsList":
        userSlashCommands = Array.isArray(msg.commands) ? msg.commands : [];
        break;
      case "figmaNeedsConnect":
        showCopyToast(t("figmaNeedsConnectToast"));
        break;
      case "promptSuggestion":
        // Keep suggestions for background chats too: each chat shows its own
        // when the user switches back to it.
        if (msg.chatId) {
          setPromptSuggestion(msg.chatId, msg.text);
        }
        host.postMessage({
          type: "promptSuggestionDebug",
          text:
            `received chat=${msg.chatId} active=${panelState.activeChatId} busy=${panelState.busy} ` +
            `enabled=${panelState.promptSuggestionsEnabled} valueLen=${String(promptEl.value || "").length} ` +
            `attachments=${panelState.pendingAttachments.length} visible=${promptSuggestionVisible()} ` +
            `placeholder=${JSON.stringify(promptEl.placeholder)}`,
        });
        break;
      case "showChat": {
        applyGitBranch(msg.gitBranch, msg.gitAvailable);
        applyWorktreeState(msg.worktree, msg.chatId);
        const chatChanged = Boolean(msg.chatId) && msg.chatId !== panelState.activeChatId;
        const prevChatId = panelState.activeChatId;
        if (chatChanged) {
          // Сохранить черновик покидаемого чата до смены activeChatId:
          // текст мог меняться программно (slash/mention) без persist.
          persistDraftPrompt();
        }
        if (msg.chatId) {
          panelState.activeChatId = msg.chatId;
        }
        if (chatChanged) {
          // Show the opened chat's own suggestion (kept per chat).
          refreshPromptSuggestion();
          // Не тянуть черновые вложения из предыдущего чата в новый.
          // Только при смене chatId: тот же чат repost-ится и после
          // attachmentsAdded (превью только что добавленных вложений).
          clearPendingAttachments();
          // Черновик принадлежит чату: подставить черновик открываемого
          // чата вместо оставшегося текста предыдущего.
          applyDraftPromptForChat(msg.chatId, { adoptCurrent: !prevChatId });
        }
        if (msg.models) {
          fillModels(msg.models, msg.selectedModel, true);
        }
        if (msg.fontSize != null) {
          applyUiFontSize(msg.fontSize);
        }
        if (msg.chatMaxWidth != null) {
          applyChatMaxWidth(msg.chatMaxWidth);
        }
        if (msg.appearanceTheme != null || msg.appearanceBrightness != null || msg.appearanceBackdrop != null) {
          applyUiAppearance(msg.appearanceTheme, msg.appearanceBrightness, msg.appearanceBackdrop);
        }
        applySelectedMode(msg.selectedMode, { notify: false });
        applySelectedTddMode(msg.selectedTddMode, { notify: false });
        applySelectedReasoningEffort(msg.selectedReasoningEffort, {
          notify: false,
        });
        panelState.editingUserIndex = null;
        panelState.editingUserText = "";
        panelState.editingModelId = "";
        panelState.editingModeId = "";
        setCanRegenerate(msg.canRegenerate);
        applyAgentStatusState(
          msg.status?.text || "",
          Boolean(msg.status?.hidden),
          msg.status?.phase,
          msg.status?.modelLabel || ""
        );
        if (msg.providerConnStatus) {
          renderProviderConnStatus(msg.providerConnStatus);
        }
        if (msg.uiMessages) {
          renderMessages(msg.uiMessages, "restore", msg.scrollTop);
        }
        if (msg.agentId) {
          activeAgentId = msg.agentId;
        }
        syncActiveAgentHighlight();
        renderChatBranches(msg.branches);
        if (
          chatAgentNameEl &&
          msg.agentName &&
          renamingAgentId !== activeAgentId
        ) {
          chatAgentNameEl.textContent = msg.agentName;
        }
        if (chatTitleEl && msg.chatTitle) {
          chatTitleEl.textContent = msg.chatTitle;
        }
        if (typeof msg.workspaceName === "string") {
          panelState.settingsWorkspaceName = msg.workspaceName.trim();
          updateCommitScopeWorkspaceOption();
          renderChatWorkspaceLabel();
        }
        if (msg.contextMax !== undefined || msg.contextUsed !== undefined) {
          setContextUsage(msg.contextUsed || 0, msg.contextMax || contextMax, {
            totalInputTokens: msg.totalInputTokens,
            totalOutputTokens: msg.totalOutputTokens,
            totalCacheReadTokens: msg.totalCacheReadTokens,
            totalCacheWriteTokens: msg.totalCacheWriteTokens,
            lastPromptTokens: msg.lastPromptTokens || 0,
            lastCacheReadTokens: msg.lastCacheReadTokens || 0,
          });
          setContextBreakdown(msg.contextBreakdown || null);
        }
        if (!settingsSwitchSuppressed()) {
          showScreen("chat");
        }
        // A stale busy=false snapshot must not end an unacked queued send.
        setBusy(Boolean(msg.busy) || awaitingQueuedSendAck(), {
          runStartedAt:
            typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0,
        });
        if (chatChanged) {
          requestPromptSuggestionIfMissing();
        }
        renderMessageQueue();
        refreshAskQuestionCard();
        {
          const highlight =
            typeof msg.highlightMessageIndex === "number"
              ? msg.highlightMessageIndex
              : panelState.pendingHighlightIndex;
          panelState.pendingHighlightIndex = null;
          if (panelState.pendingOpenSearch) {
            const opts = panelState.pendingOpenSearch;
            panelState.pendingOpenSearch = null;
            openChatSearch(opts);
          } else if (typeof highlight === "number") {
            requestAnimationFrame(() => {
              highlightMessageByIndex(highlight);
            });
          }
        }
        break;
      }
      case "insertComposerText":
        insertComposerText(msg.text || "");
        syncIdleAfterComposerInsert();
        break;
      case "insertComposerMentions":
        insertComposerMentions(msg.paths);
        syncIdleAfterComposerInsert();
        forceHarborUiRepaint();
        break;
      case "insertComposerSelection":
        addPendingSelection(msg.selection);
        syncIdleAfterComposerInsert();
        forceHarborUiRepaint();
        break;
      case "agentRenamed":
        if (msg.agentId && msg.name) {
          const item = agentsData.find((a) => a.id === msg.agentId);
          if (item) {
            item.name = msg.name;
          }
          if (msg.agentId === activeAgentId && chatAgentNameEl) {
            if (renamingAgentId !== msg.agentId) {
              chatAgentNameEl.textContent = msg.name;
            }
          }
          if (msg.agentId === activeAgentId && chatTitleEl && msg.name) {
            chatTitleEl.textContent = msg.name;
          }
          if (msg.agentId === activeAgentId && Array.isArray(msg.branches)) {
            renderChatBranches(msg.branches);
          }
          if (renamingAgentId !== msg.agentId) {
            renderAgentsList();
          }
        }
        break;
      case "contextUsage":
        setContextUsage(msg.used || 0, msg.max || contextMax, {
          totalInputTokens: msg.totalInputTokens,
          totalOutputTokens: msg.totalOutputTokens,
          totalCacheReadTokens: msg.totalCacheReadTokens,
          totalCacheWriteTokens: msg.totalCacheWriteTokens,
          // Per-call fields (promptTokens / cacheReadTokens) — both hosts.
          lastPromptTokens: msg.promptTokens,
          lastCacheReadTokens: msg.cacheReadTokens,
        });
        // Breakdown rides only on usage that has it (root request); keep the
        // last one otherwise. null = host says there is none for this chat.
        if (msg.breakdown !== undefined) {
          setContextBreakdown(msg.breakdown);
        }
        break;
      case "modelsUpdated":
        fillModels(msg.models, msg.selectedModel);
        if (msg.selectedReasoningEffort !== undefined) {
          applySelectedReasoningEffort(msg.selectedReasoningEffort, {
            notify: false,
          });
        } else {
          updateReasonPickerVisibility();
        }
        break;
      case "modesUpdated":
        applyModes(msg.modes);
        break;
      case "regenerateState":
        if (msg.selectedModel) {
          fillModels(models, msg.selectedModel, true);
        }
        setCanRegenerate(msg.canRegenerate);
        ensureRegenerateButton();
        break;
      case "messagesReplaced":
        if (msg.selectedModel) {
          fillModels(models, msg.selectedModel, true);
        }
        panelState.editingUserIndex = null;
        panelState.editingUserText = "";
        panelState.editingModelId = "";
        panelState.editingModeId = "";
        panelState.editingReasoningEffort = "";
        panelState.editingAttachments = [];
        panelState.pickAttachmentsForEdit = false;
        setCanRegenerate(msg.canRegenerate);
        renderMessages(msg.uiMessages || []);
        // The remount wiped the live «выполняю» line the submit click had
        // opened; the replacement run reports its first step only after
        // session bootstrap + model TTFB. Recreate the run line now.
        if (panelState.busy) {
          ensureActiveToolGroup();
          scrollToBottom();
        }
        break;
      case "copied":
        showCopyToast(t("copied"));
        break;
      case "clipboardText":
        if (typeof resolveClipboardTextFromHost === "function") {
          resolveClipboardTextFromHost(msg);
        }
        break;
      case "copySelection":
        // IDE перехватила Ctrl/Cmd+C — webview сама копирует выделение.
        copyWebviewSelection();
        break;
      case "runFinished":
        clearAskQuestionCard(msg.chatId);
        playRunFinishedSound(msg.outcome === "error" ? "error" : "success");
        break;
      case "soundFileData":
        handleSoundFileData(msg);
        break;
      case "soundPrefsUpdated":
        applySoundNotificationPrefs(msg.prefs);
        break;
      case "runFailed":
        if (msg.chatId && !panelState.activeChatId) {
          panelState.activeChatId = msg.chatId;
        }
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        clearAskQuestionCard(msg.chatId);
        finishRunWithError(msg.text || "", msg.detail || "");
        break;
      case "append":
        if (msg.chatId && !panelState.activeChatId) {
          panelState.activeChatId = msg.chatId;
        }
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        if (msg.role === "error") {
          finishRunWithError(msg.text || "", msg.detail || "");
          break;
        }
        panelState.uiMessagesCache.push({
          role: msg.role,
          text: msg.text,
          attachments: msg.attachments,
          ...(msg.reasoning ? { reasoning: msg.reasoning } : {}),
          ...(msg.step ? { step: msg.step } : {}),
          ...(msg.detail ? { detail: msg.detail } : {}),
        });
        appendMessage(
          msg.role,
          msg.text,
          panelState.uiMessagesCache.length - 1,
          -1,
          msg.attachments,
          true,
          msg.reasoning,
          msg.step,
          msg.detail
        );
        if (msg.role === "assistant") {
          if (
            !presentProposedPlan(msg.text || "", {
              openEditor: true,
              reveal: "editor",
            })
          ) {
            syncComposerPlanFromCache({ openEditor: false });
          }
        }
        break;
      case "livePlanStatus":
        applyLivePlanStatus(msg.text || "");
        break;
      case "livePlanForBuild": {
        const text = stripPlanImplementWrapper(msg.text || "");
        if (!text) {
          break;
        }
        sendImplementPlanWithText(text);
        break;
      }
      case "turnStep":
      case "step":
        upsertAgentStep(msg);
        // Late host stamp of the full run duration — keep the cached copy in
        // sync so cache-driven redraws don't lose it before the store catches up.
        if (typeof msg.runDurationMs === "number" && msg.runDurationMs > 0) {
          for (let i = panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
            const cached = panelState.uiMessagesCache[i];
            if (
              cached &&
              cached.role === "tool" &&
              cached.step &&
              cached.step.stepId === msg.stepId
            ) {
              cached.step = {
                ...cached.step,
                runDurationMs: msg.runDurationMs,
                ...(typeof msg.ttftMs === "number" && msg.ttftMs > 0
                  ? { ttftMs: msg.ttftMs }
                  : {}),
                ...(typeof msg.runOutputTokens === "number" &&
                msg.runOutputTokens > 0
                  ? { runOutputTokens: msg.runOutputTokens }
                  : {}),
                ...(typeof msg.durationMs === "number" && msg.durationMs >= 0
                  ? { durationMs: msg.durationMs }
                  : {}),
              };
              break;
            }
          }
        } else if (typeof msg.durationMs === "number" && msg.durationMs >= 0) {
          for (let i = panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
            const cached = panelState.uiMessagesCache[i];
            if (
              cached &&
              cached.role === "tool" &&
              cached.step &&
              cached.step.stepId === msg.stepId
            ) {
              cached.step = {
                ...cached.step,
                durationMs: msg.durationMs,
              };
              break;
            }
          }
        }
        break;
      case "status":
        if (!msg.chatId || msg.chatId === panelState.activeChatId) {
          setAgentStatus(
            msg.text || "",
            Boolean(msg.hidden),
            msg.phase,
            msg.modelLabel || ""
          );
        }
        break;
      case "review":
        panelState.uiMessagesCache.push({
          role: "review",
          text: JSON.stringify({ files: msg.files || [], showScm: msg.showScm }),
        });
        appendReview(msg.files || [], msg.showScm);
        break;
      case "scmButtons":
        applyScmButtons(msg.reviews || []);
        break;
      case "gitPanelData":
        applyGitPanelData(msg.state);
        break;
      case "gitCommitDiff":
        applyGitCommitDiff(msg);
        break;
      case "gitOpResult":
        applyGitOpResult(msg);
        break;
      case "worktreeState":
        if (!msg.chatId || msg.chatId === panelState.activeChatId) {
          applyWorktreeState(msg.worktree, msg.chatId);
        }
        break;
      case "worktreeResult":
        applyWorktreeResult(msg);
        break;
      case "turnDelta":
      case "assistantDelta":
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        // Remount can leave streamingEl pointing at a detached node.
        if (panelState.streamingEl && !panelState.streamingEl.isConnected) {
          panelState.streamingEl = null;
        }
        const incomingChunk = String(msg.text || "");
        if (!panelState.streamingEl) {
          // Never append an empty assistant bubble: wait for the first real
          // text chunk and paint it in the same task, so the user sees the
          // answer immediately instead of a blank block that fills in later.
          if (!incomingChunk) {
            break;
          }
          panelState.streamingEl = appendMessage("assistant", "");
          panelState.streamingEl.dataset.raw = incomingChunk;
          setMessageContent(panelState.streamingEl, "assistant", incomingChunk, {
            streaming: true,
          });
          streamingLastRenderAt = Date.now();
          scrollToBottom();
          break;
        }
        panelState.streamingEl.dataset.raw =
          (panelState.streamingEl.dataset.raw || "") + incomingChunk;
        // Full re-render of the accumulated markdown is O(n) in the answer
        // size — doing it on every animation frame locks the panel on
        // multi-hundred-KB answers. Throttle to ~10 renders/sec; the final
        // chunk is always rendered by assistantDone.
        if (!panelState.streamingRenderScheduled) {
          panelState.streamingRenderScheduled = true;
          const delay = Math.max(
            0,
            streamingLastRenderAt + STREAM_RENDER_MIN_INTERVAL_MS - Date.now()
          );
          setTimeout(() => {
            panelState.streamingRenderScheduled = false;
            if (panelState.streamingEl && panelState.streamingEl.isConnected) {
              streamingLastRenderAt = Date.now();
              setMessageContent(
                panelState.streamingEl,
                "assistant",
                panelState.streamingEl.dataset.raw || "",
                { streaming: true }
              );
              scrollToBottom();
            }
          }, delay);
        }
        break;
      case "assistantStreamClear":
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        if (panelState.streamingEl) {
          const wrap = panelState.streamingEl.closest(".msg-wrap-assistant");
          (wrap || panelState.streamingEl).remove();
          panelState.streamingEl = null;
        }
        panelState.streamingRenderScheduled = false;
        break;
      case "assistantDone": {
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        // Finale catch-up of the previous run (posted right after its idle)
        // — the queued message is already sent; do not clear its busy.
        if (awaitingQueuedSendAck()) {
          break;
        }
        if (panelState.streamingEl && !panelState.streamingEl.isConnected) {
          panelState.streamingEl = null;
        }
        const incomingText = String(msg.text || "");
        // Host may re-send the finale after idle (catch-up). Skip duplicates.
        const alreadyCached = panelState.uiMessagesCache.some(
          (m, i) =>
            i >= Math.max(0, panelState.uiMessagesCache.length - 6) &&
            m?.role === "assistant" &&
            String(m.text || "") === incomingText &&
            Boolean(incomingText)
        );
        let assistantDoneText = "";
        if (alreadyCached) {
          assistantDoneText = incomingText;
          if (panelState.streamingEl) {
            if (panelState.streamingEl.isConnected) {
              setMessageContent(
                panelState.streamingEl,
                "assistant",
                incomingText || panelState.streamingEl.dataset.raw || ""
              );
            }
            panelState.streamingEl = null;
          }
          sealToolGroups();
          cleanSealedThinkingPlaceholders();
        } else if (!panelState.streamingEl && incomingText) {
          assistantDoneText = incomingText;
          panelState.uiMessagesCache.push({
            role: "assistant",
            text: incomingText,
            ...(msg.reasoning ? { reasoning: msg.reasoning } : {}),
          });
          // Reasoning already rendered via live steps — do not upsert again
          // (that raced after seal and duplicated Thinking).
          // Append text FIRST so sealToolGroups can detect assistant text in
          // the .chat-turn and drop placeholder-only Thinking cards.
          const appendedFinal = appendMessage(
            "assistant",
            incomingText,
            panelState.uiMessagesCache.length - 1,
            canRegenerate ? panelState.uiMessagesCache.length - 1 : -1,
            undefined,
            true,
            undefined
          );
          if (appendedFinal) {
            // No live bubble was open for this answer (private reflection
            // round cleared the stream, or a buffered gateway sent the whole
            // reply at once) — reveal the finalized answer with the typewriter
            // instead of snapping it into the DOM.
            setMessageContent(appendedFinal, "assistant", incomingText, {
              final: true,
            });
          }
          sealToolGroups();
          cleanSealedThinkingPlaceholders();
        } else if (panelState.streamingEl) {
          // The host's finale text is authoritative — never fall back to the
          // raw streamed buffer: private service rounds (reflection verdict,
          // corrective nudge) share the stream and must not become the visible
          // answer when the real answer is empty.
          const raw = incomingText;
          assistantDoneText = raw;
          if (raw) {
            setMessageContent(panelState.streamingEl, "assistant", raw);
            panelState.uiMessagesCache.push({
              role: "assistant",
              text: raw,
              ...(msg.reasoning ? { reasoning: msg.reasoning } : {}),
            });
            panelState.streamingEl.dataset.index = String(panelState.uiMessagesCache.length - 1);
          } else {
            const wrap = panelState.streamingEl.closest(".msg-wrap-assistant");
            (wrap || panelState.streamingEl).remove();
          }
          sealToolGroups();
          cleanSealedThinkingPlaceholders();
        }
        panelState.streamingEl = null;
        panelState.streamingRenderScheduled = false;
        // Подпись под ответом: время и модель от хоста (live).
        for (let i = panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
          const cached = panelState.uiMessagesCache[i];
          if (cached?.role !== "assistant") {
            continue;
          }
          if (typeof msg.ts === "number" && !cached.ts) {
            cached.ts = msg.ts;
          } else if (!cached.ts) {
            cached.ts = Date.now();
          }
          if (msg.model && !cached.model) {
            cached.model = msg.model;
          }
          paintAssistantMeta(i);
          break;
        }
        completeRunningTodoPlans();
        // A duplicate catch-up finale must not clear an open edit composer —
        // Save silently no-ops once editingUserIndex is gone.
        if (!Number.isInteger(panelState.editingUserIndex)) {
          panelState.editingUserIndex = null;
          panelState.editingUserText = "";
          panelState.editingModelId = "";
          panelState.editingModeId = "";
        }
        setBusy(false);
        armQueueDrainFallback();
        ensureRegenerateButton();
        // Re-sync Build from history: hide if Build already ran; show only for
        // a fresh unanswered plan (do not resurrect after implement).
        if (
          assistantDoneText &&
          !presentProposedPlan(assistantDoneText, {
            openEditor: true,
            reveal: "editor",
          })
        ) {
          syncComposerPlanFromCache({ openEditor: false });
        } else if (!assistantDoneText) {
          syncComposerPlanFromCache({ openEditor: false });
        }
        break;
      }
      case "runDuration": {
        // Late host stamp of the full run duration — store for the status line.
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        if (awaitingQueuedSendAck()) {
          break;
        }
        if (typeof msg.runDurationMs === "number" && msg.runDurationMs > 0) {
          panelState.lastRunDurationMs = msg.runDurationMs;
          panelState.lastRunDurationChatId = String(panelState.activeChatId || "");
          if (typeof msg.ttftMs === "number" && msg.ttftMs > 0) {
            panelState.lastTtftMs = msg.ttftMs;
          }
          if (
            typeof msg.runOutputTokens === "number" &&
            msg.runOutputTokens > 0
          ) {
            panelState.lastRunOutputTokens = msg.runOutputTokens;
          }
          // Update the cached assistant message.
          for (let i = panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
            if (panelState.uiMessagesCache[i]?.role === "assistant") {
              panelState.uiMessagesCache[i] = {
                ...panelState.uiMessagesCache[i],
                runDurationMs: msg.runDurationMs,
                ...(typeof msg.ttftMs === "number" && msg.ttftMs > 0
                  ? { ttftMs: msg.ttftMs }
                  : {}),
                ...(typeof msg.runOutputTokens === "number" &&
                msg.runOutputTokens > 0
                  ? { runOutputTokens: msg.runOutputTokens }
                  : {}),
              };
              break;
            }
          }
          // Paint «выполнено · … · 18,6 с» on the timeline even when the
          // step-level stamp never landed (or arrived before the DOM group).
          applyRunDurationToTimeline(
            msg.runDurationMs,
            msg.ttftMs,
            msg.runOutputTokens
          );
          paintLatestAssistantMeta();
          // Terminal message right before `idle` — arm the drain fallback in
          // case the idle message is lost on the webview bridge.
          armQueueDrainFallback();
        }
        break;
      }
      case "turnReasoning":
      case "reasoning":
        // Live Thinking comes from step events. Late/duplicate reasoning
        // messages must not open a second card after seal.
        if (msg.text) {
          upsertReasoning(msg.text);
          dedupeTurnTimelines();
          scrollToBottom();
        }
        break;
      case "sendAccepted":
        if (
          panelState.pendingQueuedSend &&
          String(msg.clientSendId || "") === panelState.pendingQueuedSend.id
        ) {
          panelState.pendingQueuedSend = null;
        }
        break;
      case "idle":
        // Only ignore when both sides know a chat id and they disagree.
        // If activeChatId was never hydrated (empty), still clear busy —
        // otherwise a 500 leaves the Stop button stuck forever.
        if (msg.chatId && !panelState.activeChatId) {
          panelState.activeChatId = msg.chatId;
        }
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        // Stale idle of the previous run — the queued send already started.
        if (awaitingQueuedSendAck()) {
          break;
        }
        // The queue drain MUST run even if the cosmetic DOM work below
        // throws — one wedged run used to strand every queued message.
        try {
          // If assistantDone never arrived, commit whatever streamed so far
          // instead of orphaning a visible bubble without a cache entry.
          if (panelState.streamingEl && panelState.streamingEl.isConnected) {
            const raw = String(panelState.streamingEl.dataset.raw || "").trim();
            if (raw) {
              const last = panelState.uiMessagesCache[panelState.uiMessagesCache.length - 1];
              if (!(last?.role === "assistant" && String(last.text || "") === raw)) {
                panelState.uiMessagesCache.push({ role: "assistant", text: raw });
                panelState.streamingEl.dataset.index = String(panelState.uiMessagesCache.length - 1);
              }
            }
          }
          panelState.streamingEl = null;
          panelState.streamingRenderScheduled = false;
          sealToolGroups();
          markFailedToolGroups();
          // If retries show API 5xx but the host never delivered runFailed/append,
          // synthesize the error bubble so the user is not stuck on «Работаю…».
          if (
            panelState.busy &&
            !panelState.uiMessagesCache.some(
              (m, i) =>
                i >= panelState.uiMessagesCache.length - 3 && m && m.role === "error"
            )
          ) {
            const failedGroup = [...messagesEl.querySelectorAll(".tool-group")].find(
              /** @param {HTMLElement} g */
              (g) => g.dataset.failed === "1" || timelineLooksLikeTransportFailure(g)
            );
            if (failedGroup) {
              finishRunWithError(t("runFailedTransport"));
              break;
            }
          }
          completeRunningTodoPlans();
        } finally {
          setIdleAndDrain();
          // Do not show turn timing (TTFT → total) under the answer — duration
          // stays only in the sealed tool-group summary («выполнено · …»).
          setAgentStatus("", true);
          clearAskQuestionCard(msg.chatId);
        }
        break;
      case "stopped":
        if (msg.chatId && !panelState.activeChatId) {
          panelState.activeChatId = msg.chatId;
        }
        if (msg.chatId && panelState.activeChatId && msg.chatId !== panelState.activeChatId) {
          break;
        }
        try {
          clearAskQuestionCard(msg.chatId);
          clearStoppedRunArtifacts();
          sealToolGroups();
        } finally {
          setAgentStatus("", true);
          setIdleAndDrain();
        }
        break;
      case "discardStarted":
        // SCM discard runs on the host — hold the busy state so the SCM strip's
        // commit/discard actions stay disabled until the run posts `idle`.
        setBusy(true);
        break;
      case "discardCancelled":
        setBusy(false);
        break;
      case "askQuestion":
        handleAskQuestionMessage(msg);
        break;
      default: {
        // Exhaustiveness guard (docs/ui-ts-module-plan.md, phase 1): a message
        // added to HostToWebview without a `case` above fails to compile here.
        // At runtime an unknown message from a newer host is ignored.
        /** @type {never} */
        const _unhandled = msg;
        void _unhandled;
        break;
      }
    }
  });

  host.postMessage({ type: "ready", surface: UI_SURFACE });
  setContextUsage(0, contextMax);
  restoreDraftPrompt();

  // Если стартовый init потерялся (JCEF OSR: executeJavaScript хоста может не
  // доехать) — повторяем ready, пока состояние не применилось. Повторы разведены
  // шире 1500 мс: ready внутри этого окна хост дедуплицирует (onReady), и более
  // частый повтор не вернул бы state. `models.length` больше не критерий —
  // init применяется и с пустым списком моделей.
  [400, 2600, 5200].forEach((ms) => {
    setTimeout(() => {
      if (!initStateApplied) {
        host.postMessage({ type: "ready", surface: UI_SURFACE });
      }
    }, ms);
  });  }

