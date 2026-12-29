  import { panelState } from "./lib/panel-state.js";
  import { applyUiLanguage, effectiveUiLangFromSetting, host, t, UI_LANG } from "./01-bootstrap-i18n.js";
  import { addModeBtn, addModelBtn, addProviderBtn, agentsListEl, applySoundVolumeUi, settingsSoundTestError, settingsSoundTestSuccess, settingsSoundVolume, agentsRailBackdrop, agentsScreen, applyUiAppearance, applyUiFontSize, archiveListEl, archiveScreen, backFromArchiveBtn, backFromMcpBtn, chatAgentNameEl, chatBranchesEl, chatNewAgentBtn, chatScreen, chatSearchInput, chatSearchPanel, chatSearchResults, closeChatSearchBtn, composerWrapEl, deleteAllArchiveBtn, exportModelsJsonBtn, fetchModelsAddBtn, fetchModelsCancelBtn, fetchModelsCloseBtn, fetchModelsModal, fetchModelsSearch, fetchModelsSelectNewBtn, importModelsJsonBtn, mcpAddBtn, mcpCustomArgs, mcpCustomCommand, mcpCustomEditCancelBtn, mcpCustomEditCloseBtn, mcpCustomEditModal, mcpCustomEditSaveBtn, mcpCustomEnv, mcpCustomJiraAdvancedBtn, mcpCustomTransport, mcpEditCloseBtn, mcpEditModal, mcpPresetChromeDevtools, mcpPresetConfluence, mcpPresetGithub, mcpPresetJira, mcpPresetPlaywright, mcpSearchInput, mcpServersList, mentionMenuEl, messagesEl, modeEditCancelBtn, modeEditCloseBtn, modeEditColor, modeEditColorRow, modeEditDoneBtn, modeEditModal, modelEditApiFetchBtn, modelEditApiSearch, modelEditApiSelectNewBtn, modelEditApiStatus, modelEditCancelBtn, modelEditCloseBtn, modelEditDoneBtn, modelEditId, modelEditModal, modelEditNewProviderId, modelEditProvider, modelEditTabs, NEW_PROVIDER_VALUE, newAgentBtn, openArchiveBtn, openChatSearchBtn, openMcpServersBtn, openSettingsBtn, promptEl, providerEditCancelBtn, providerEditCloseBtn, providerEditDoneBtn, providerEditModal, settingsAppearanceBrightness, settingsAppearanceBackdrop, settingsAppearanceTheme, settingsCommitPrompt, settingsCommitPromptBody, settingsCommitPromptCard, settingsCommitPromptToggle, settingsFigmaConnectBtn, settingsFigmaDisconnectBtn, settingsFigmaPat, settingsFigmaPatConnectBtn, settingsFigmaPatHelpBtn, settingsFontSize, settingsLanguage, settingsModelsJson, settingsModelsList, settingsModesList, settingsProvidersList, settingsScreen, settingsSystemPrompt, settingsSystemPromptBody, settingsSystemPromptCard, settingsSystemPromptToggle, skillsFoldersList, skillsRefreshBtn, toggleAgentsRailBtn, updateCommitPromptPreview, updateSystemPromptPreview, workspaceShell } from "./02-dom-refs.js";
  import { previewSoundNotification } from "./03-notifications.js";
  import { acceptPromptSuggestion, clearMessageQueue, tryCommitComposerMention, updateSendButton } from "./05-composer-core.js";
  import { forceHarborUiRepaint, harborEditPickerOpenedAt, harborHostAvailable } from "./06-jetbrains-polyfills.js";
  import { applyMentionSelection, applySlashSelection, ingestDroppedFiles, isFileDrag, onMentionInput, onMentionKeydown, onSlashInput, onSlashKeydown, openImgLightbox } from "./07-composer-dom.js";
  import { autoResizePrompt, canRegenerate, closeEditModelMenu, closeEditModeMenu, copyAssistantFromButton, editModelMenuOpen, editModeMenuOpen, eventTargetElement, isNearBottom, persistDraftPrompt, pinChatToBottom, removeEditingAttachment, scrollToBottom, startEditingUserMessage, submitEditedUserMessage, syncChatScroll, toggleEditModelMenu, toggleEditModeMenu, toggleEditPlusMenu, toggleEditReasonMenu, trySubmitEditedUserMessageFromPointer } from "./08-scroll-and-turns.js";
  import { relpinAllTodoTops, toolGroupHasContent, updateReasoningGroupSummary, updateToolGroupSummary } from "./09-timeline-tools.js";
  import { applyAgentsRailVisibility, chatSearchActiveIndex, chatSearchHits, chatSearchMatchEls, chatSearchMatchIndex, chatSearchOpen, closeChatSearch, focusChatSearchMatch, openChatSearch, openSearchHit, scheduleChatSearch, setAgentsRailOpen, setChatSearchActiveIndex, showScreen, showSettingsCategory, updateComposerCompact, updateWorkspaceNarrow, workspaceNarrow } from "./10-navigation-search.js";
  import { applyFetchedModels, applyModelEditModal, applyProviderEditModal, closeFetchModelsModal, closeModelEditModal, closeProviderEditModal, commitPluginModelParamsPublic, closePluginModelParamsPopoverPublic, exportModelsToJson, fillModelProviderSelect, hideSettingsModelTip, importModelsFromJson, modelEditIndex, modelEditMode, openFetchModelsModal, openModelEditModal, openProviderEditModal, openPluginModelParamsPublic, primaryProviderId, readCommitMessageModelIdsFromDom, readVisionModelIdsFromDom, renderFetchModelsPicker, renderSettingsModels, renderSettingsProviders, requestProviderModels, scheduleHideSettingsModelTip, selectNewFetchModels, selectSettingsProvider, setFetchModelsHint, setModelEditMode, setModelsHint, setProvidersHint, showSettingsModelTip, syncModelNewProviderFields } from "./11-settings-providers-models.js";
  import { closeMcpCustomEditModal, closeMcpEditModal, getMcpServers, openMcpCustomEditModal, openMcpEditModal, openMcpPreset, renderMcpServersList, saveMcpCustomServer, syncMcpCustomTransportFields } from "./12-settings-mcp-skills.js";
  import { closeModeEditModal, commitModeEdit, normalizeModeColorUi, openModeEditModal, persistModesNow, persistSettingsNow, readSoundNotificationPrefsFromDom, renderSettingsModes, schedulePersistSettings, setModeEditColor, settingsModes, settingsProviders, syncModeAccentStyles, syncSoundNotificationFieldsVisibility } from "./13-settings-persist-modes.js";
  import { onAgentsListKeyNav, openAgentMenu, renamingAgentId, startAgentRename } from "./14-agents-archive.js";
  import { copyPlanFromCard, planCardKey, planCardUserCollapsed, requestLivePlanStatus, sendImplementPlan, sendPlanComplete, sendPlanContinue, stripPlanImplementWrapper } from "./15-plan-build-scm.js";
  import { handleCodeBlockAction, openProposedPlanInTab, setProposedPlanCollapsed, toggleCodeBlock } from "./16-render-utils.js";
  import { restoringChatScroll, showCopyToast } from "./17-message-render.js";
  import { clearComposerDropState, renderModeMenu, selectedReasoningEffort, sendPrompt, setAgentMode, setBusy } from "./18-pickers-and-send.js";
  import { activeAgentId } from "./20-message-router.js";
  import { animateCollapse, animateExpand, flashElement, pulseElement } from "./lib/motion.js";
  let harborAgentNavAt = 0;

  // VS Code (webview pre/index.html) слушает dragenter на window: если файловый
  // drag не отменён страницей, он ставит iframe pointer-events: none до конца
  // своего drag — панель больше не получает ни dragleave, ни drop, подсказка
  // залипает, а следующие файлы не принимаются. Отменяем файловые drag на
  // capture-фазе для всего webview, не только для области чата.
  const preventFileDragDefault = (event) => {
    if (isFileDrag(event.dataTransfer)) {
      event.preventDefault();
    }
  };

  function extractClipboardImages(clipboardData) {
    const files = [];
    const seen = new Set();
    const push = (file) => {
      if (!file) {
        return;
      }
      const key = `${file.name}:${file.size}:${file.type}:${file.lastModified || 0}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      files.push(file);
    };

    // Any copied file (Finder / Explorer «Copy») is attached as-is — the host
    // decides image vs. file by mime / extension (persistIncomingAttachments).
    if (clipboardData?.files?.length) {
      for (const file of Array.from(clipboardData.files)) {
        push(file);
      }
    }

    // Image items only when no real files were copied: a file copied in the
    // OS file manager may also carry its icon as image/png.
    const items = files.length ? null : clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item && item.type && item.type.startsWith("image/")) {
          push(item.getAsFile());
        }
      }
    }
    return files;
  }

  async function readClipboardImagesFallback() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
      return [];
    }
    try {
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        for (const type of item.types) {
          if (!type.startsWith("image/")) {
            continue;
          }
          const blob = await item.getType(type);
          const ext = type.split("/")[1] || "png";
          files.push(
            new File([blob], `clipboard.${ext}`, {
              type,
              lastModified: Date.now(),
            })
          );
        }
      }
      return files;
    } catch {
      return [];
    }
  }

  // JCEF: Cmd/Ctrl+V keydown and the paste event both ask the host — one
  // read per gesture, otherwise the same screenshot is attached twice.
  // The host reads the system clipboard and keeps the bytes for send
  // (HarborAttachmentStore); images decoded from the paste event are only a
  // fallback for when the host finds nothing (clipboardImageResult).
  let lastHostClipboardImageRequestAt = 0;
  let hostClipboardPasteFallback = null;
  function requestHostClipboardImage(fallbackFiles) {
    if (Array.isArray(fallbackFiles) && fallbackFiles.length) {
      hostClipboardPasteFallback = fallbackFiles;
    }
    const now = Date.now();
    if (now - lastHostClipboardImageRequestAt < 400) {
      return;
    }
    lastHostClipboardImageRequestAt = now;
    host.postMessage({ type: "requestClipboardImage" });
  }

  export function handleHostClipboardImageResult(msg) {
    const fallback = hostClipboardPasteFallback;
    hostClipboardPasteFallback = null;
    if (msg && msg.found) {
      return;
    }
    if (fallback && fallback.length) {
      void ingestDroppedFiles(fallback);
    }
  }

  async function handleChatImagePaste(event) {
    if (!chatScreen || chatScreen.hidden) {
      return;
    }
    let imageFiles = extractClipboardImages(event.clipboardData);
    if (harborHostAvailable()) {
      // JCEF / JetBrains: navigator.clipboard.read() sees only the webview
      // sandbox (or never settles), and webview-decoded bytes do not reach
      // the sidecar — ask the IDE host to read the system clipboard (copied
      // files of any type, then image data).
      if (imageFiles.length) {
        event.preventDefault();
        event.stopPropagation();
      }
      requestHostClipboardImage(imageFiles);
      return;
    }
    if (!imageFiles.length) {
      imageFiles = await readClipboardImagesFallback();
    }
    if (!imageFiles.length) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    await ingestDroppedFiles(imageFiles);
    if (promptEl && typeof promptEl.focus === "function") {
      promptEl.focus();
    }
  }

  // VS Code / JCEF: Ctrl/Cmd+C по выделению в ответе модели часто не копирует
  // (workbench/IDE action съедает клавишу). Контекстное Copy работает —
  // дублируем этот путь с клавиатуры.
  function isEditableClipboardTarget(el) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      return true;
    }
    return Boolean(el && el.isContentEditable);
  }

  function selectedPlainText() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      return "";
    }
    return selection.toString();
  }

  function writeTextToClipboard(text) {
    const done = () => showCopyToast(t("copied"));
    // JCEF: navigator.clipboard пишет только в webview-песочницу и не трогает
    // системный буфер IDE — на JetBrains всегда дублируем через host.
    if (harborHostAvailable()) {
      host.postMessage({ type: "copyText", text });
      if (
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      return;
    }
    if (
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        // Host пришлёт «copied» сам — не дублируем toast.
        host.postMessage({ type: "copyText", text });
      });
      return;
    }
    host.postMessage({ type: "copyText", text });
  }

  /** Host может позвать copy, когда IDE перехватила Ctrl/Cmd+C до webview. */
  export function copyWebviewSelection() {
    if (isEditableClipboardTarget(document.activeElement)) {
      return false;
    }
    const text = selectedPlainText();
    if (!text) {
      return false;
    }
    writeTextToClipboard(text);
    return true;
  }

  // ─── Своё контекстное меню правок (нативное в JCEF/VS Code всегда «Copy») ───
  let editContextMenuEl = null;
  const pendingClipboardTextReqs = new Map();
  let clipboardTextReqSeq = 0;

  function ensureEditContextMenu() {
    if (editContextMenuEl) {
      return editContextMenuEl;
    }
    editContextMenuEl = document.createElement("div");
    editContextMenuEl.className = "edit-context-menu model-menu is-fixed";
    editContextMenuEl.setAttribute("role", "menu");
    editContextMenuEl.hidden = true;
    document.body.appendChild(editContextMenuEl);
    return editContextMenuEl;
  }

  function closeEditContextMenu() {
    if (editContextMenuEl) {
      editContextMenuEl.hidden = true;
    }
  }

  function editableSelectionRange(el) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const start = typeof el.selectionStart === "number" ? el.selectionStart : 0;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : start;
      return end > start ? { start, end } : null;
    }
    return null;
  }

  function contextEditTarget(eventTarget) {
    if (isEditableClipboardTarget(eventTarget)) {
      return eventTarget;
    }
    if (isEditableClipboardTarget(document.activeElement)) {
      return document.activeElement;
    }
    return null;
  }

  function selectedTextFor(target) {
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      const range = editableSelectionRange(target);
      return range ? target.value.slice(range.start, range.end) : "";
    }
    return selectedPlainText();
  }

  function insertTextAt(el, text) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const start = typeof el.selectionStart === "number" ? el.selectionStart : el.value.length;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : start;
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      const caret = start + text.length;
      el.selectionStart = el.selectionEnd = caret;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    if (el && el.isContentEditable) {
      el.focus();
      return document.execCommand("insertText", false, text);
    }
    return false;
  }

  function insertTextAtActive(text) {
    return insertTextAt(document.activeElement, text);
  }

  function deleteEditableSelection(target) {
    if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) {
      return false;
    }
    const range = editableSelectionRange(target);
    if (!range) {
      return false;
    }
    target.value = target.value.slice(0, range.start) + target.value.slice(range.end);
    target.selectionStart = target.selectionEnd = range.start;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }

  function selectAllContextContent(target) {
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      target.focus();
      target.select();
      return;
    }
    if (target && target.isContentEditable) {
      target.focus();
      document.execCommand("selectAll");
      return;
    }
    const root = document.body;
    const selection = window.getSelection();
    if (selection && root) {
      const range = document.createRange();
      range.selectNodeContents(root);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }

  function requestClipboardTextFromHost() {
    return new Promise((resolve) => {
      const requestId = `clipText${++clipboardTextReqSeq}`;
      pendingClipboardTextReqs.set(requestId, resolve);
      host.postMessage({ type: "requestClipboardText", requestId });
      setTimeout(() => {
        if (pendingClipboardTextReqs.has(requestId)) {
          pendingClipboardTextReqs.delete(requestId);
          resolve("");
        }
      }, 2000);
    });
  }

  /** Host-ответ `{ type: "clipboardText", requestId, text }` (см. message-router). */
  export function resolveClipboardTextFromHost(msg) {
    const resolve = pendingClipboardTextReqs.get(msg.requestId);
    if (resolve) {
      pendingClipboardTextReqs.delete(msg.requestId);
      resolve(String(msg.text || ""));
    }
  }

  async function readClipboardTextForMenu() {
    // JCEF: navigator.clipboard.readText() часто resolve в "" (или кидает) —
    // системный буфер IDE доступен только через host (CopyPasteManager).
    const hostText = harborHostAvailable()
      ? await requestClipboardTextFromHost()
      : "";
    if (hostText) {
      return hostText;
    }
    if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          return text;
        }
      } catch {
        // ignored
      }
    }
    return "";
  }

  function runContextMenuCut(target) {
    const text = selectedTextFor(target);
    if (text) {
      writeTextToClipboard(text);
    }
    if (target && target.isContentEditable) {
      document.execCommand("delete");
      return;
    }
    deleteEditableSelection(target);
  }

  function runContextMenuCopy(target) {
    const text = selectedTextFor(target);
    if (!text) {
      return;
    }
    writeTextToClipboard(text);
  }

  async function runContextMenuPaste(target) {
    const text = await readClipboardTextForMenu();
    if (text) {
      if (target && isEditableClipboardTarget(target)) {
        target.focus();
        if (insertTextAt(target, text)) {
          return;
        }
      }
      if (promptEl && chatScreen && !chatScreen.hidden) {
        promptEl.focus();
        insertTextAt(promptEl, text);
        return;
      }
      insertTextAtActive(text);
      return;
    }
    if (harborHostAvailable()) {
      requestHostClipboardImage();
    }
  }

  function showEditContextMenu(x, y, target) {
    const menu = ensureEditContextMenu();
    menu.innerHTML = "";
    const editable = isEditableClipboardTarget(target);
    const hasSel = Boolean(selectedTextFor(target));

    const items = [];
    if (editable && hasSel) {
      items.push({
        id: "cut",
        label: t("cut"),
        run: () => runContextMenuCut(target),
      });
    }
    if (hasSel) {
      items.push({
        id: "copy",
        label: t("copy"),
        run: () => runContextMenuCopy(target),
      });
    }
    if (editable || (chatScreen && !chatScreen.hidden)) {
      items.push({
        id: "paste",
        label: t("paste"),
        run: () => runContextMenuPaste(target),
      });
    }
    items.push({
      id: "selectAll",
      label: t("selectAll"),
      run: () => selectAllContextContent(target),
    });

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option edit-context-item";
      btn.setAttribute("role", "menuitem");
      btn.textContent = item.label;
      btn.addEventListener("mousedown", (event) => {
        // Не даём выделению схлопнуться до click.
        event.preventDefault();
        event.stopPropagation();
      });
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeEditContextMenu();
        item.run();
      });
      menu.appendChild(btn);
    }

    menu.hidden = false;
    // Сброс якоря .model-menu (bottom: calc(100%+6px)) — иначе fixed-меню уезжает.
    menu.style.position = "fixed";
    menu.style.left = "0px";
    menu.style.top = "0px";
    menu.style.right = "auto";
    menu.style.bottom = "auto";
    menu.style.zIndex = "10000";
    menu.style.visibility = "hidden";
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;
    const edgePad = 4;
    const maxLeft = Math.max(edgePad, window.innerWidth - menuWidth - edgePad);
    const maxTop = Math.max(edgePad, window.innerHeight - menuHeight - edgePad);
    const left = Math.min(Math.max(edgePad, x), maxLeft);
    const top = Math.min(Math.max(edgePad, y), maxTop);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = "visible";
    menu.hidden = false;
    if (typeof forceHarborUiRepaint === "function") {
      forceHarborUiRepaint();
      setTimeout(forceHarborUiRepaint, 32);
    }
  }

  export const settingsBody = document.getElementById("settingsBody");
  const settingsNav = document.getElementById("settingsNav");

  function bindFetchModelsDismiss(el) {
    if (!el) {
      return;
    }
    el.addEventListener("click", () => {
      closeFetchModelsModal();
    });
  }

  function bindModelModalDismiss(el) {
    if (!el) {
      return;
    }
    el.addEventListener("click", () => {
      closeModelEditModal();
    });
  }

  function bindProviderModalDismiss(el) {
    if (!el) {
      return;
    }
    el.addEventListener("click", () => {
      closeProviderEditModal();
    });
  }
  /**
   * Load-time side effects of 19-clipboard-bindings.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init19ClipboardBindings() {


  window.addEventListener("dragend", clearComposerDropState);
  window.addEventListener("blur", clearComposerDropState);
  window.addEventListener("dragenter", preventFileDragDefault, true);
  window.addEventListener("dragover", preventFileDragDefault, true);
  // Drop мимо области чата (другой экран, край панели) — не открывать файл
  // в webview и снять подсказку.
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    clearComposerDropState();
  });

  // Capture на document: работает не только когда фокус в textarea
  document.addEventListener(
    "paste",
    (event) => {
      void handleChatImagePaste(event);
    },
    true
  );

  document.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    closeEditContextMenu();
    showEditContextMenu(event.clientX, event.clientY, contextEditTarget(event.target));
  });

  document.addEventListener(
    "mousedown",
    (event) => {
      if (
        editContextMenuEl &&
        !editContextMenuEl.hidden &&
        !editContextMenuEl.contains(event.target)
      ) {
        closeEditContextMenu();
      }
    },
    true
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        closeEditContextMenu();
      }
    },
    true
  );

  window.addEventListener("blur", closeEditContextMenu);

  document.addEventListener("keydown", (event) => {
    const isCopy =
      (event.key === "c" || event.key === "C" || event.code === "KeyC") &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey;
    if (!isCopy) {
      return;
    }
    if (isEditableClipboardTarget(document.activeElement)) {
      return;
    }
    const text = selectedPlainText();
    if (!text) {
      return;
    }
    // Не отдаём клавишу host copy (он скопирует пустой editor selection).
    event.preventDefault();
    event.stopPropagation();
    writeTextToClipboard(text);
  });

  // На случай, если paste пришёл до фокуса webview — подхватим после фокуса по Cmd/Ctrl+V
  document.addEventListener("keydown", (event) => {
    const isPaste =
      (event.key === "v" || event.key === "V" || event.code === "KeyV") &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey;
    if (!isPaste || !chatScreen || chatScreen.hidden) {
      return;
    }
    // Если фокус не в поле ввода — всё равно даём шанс прочитать буфер
    const active = document.activeElement;
    const inPrompt = active === promptEl;
    if (inPrompt) {
      // Still help JetBrains: paste event may arrive empty for images.
      if (harborHostAvailable()) {
        // Let native paste run for text; also probe host clipboard for images.
        // Host will no-op if clipboard has no image.
        setTimeout(requestHostClipboardImage, 0);
      }
      return;
    }
    if (harborHostAvailable()) {
      requestHostClipboardImage();
      return;
    }
    void (async () => {
      const imageFiles = await readClipboardImagesFallback();
      if (imageFiles.length) {
        event.preventDefault();
        await ingestDroppedFiles(imageFiles);
        if (promptEl && typeof promptEl.focus === "function") {
          promptEl.focus();
        }
      }
    })();
  });

  if (newAgentBtn) {
    newAgentBtn.addEventListener("click", () => {
      host.postMessage({ type: "newAgent" });
    });
  }

  if (chatNewAgentBtn) {
    chatNewAgentBtn.addEventListener("click", () => {
      host.postMessage({ type: "newAgent" });
    });
  }

  if (openArchiveBtn) {
    openArchiveBtn.addEventListener("click", () => {
      host.postMessage({ type: "showArchive" });
    });
  }

  if (openSettingsBtn) {
    openSettingsBtn.addEventListener("click", () => {
      host.postMessage({ type: "showSettings" });
    });
  }

  if (backFromArchiveBtn) {
    backFromArchiveBtn.addEventListener("click", () => {
      host.postMessage({ type: "showAgents" });
    });
  }

  if (deleteAllArchiveBtn) {
    deleteAllArchiveBtn.addEventListener("click", () => {
      host.postMessage({ type: "deleteAllArchived" });
    });
  }
  if (settingsSystemPromptToggle && settingsSystemPromptCard) {
    settingsSystemPromptToggle.addEventListener("click", () => {
      const open = !settingsSystemPromptCard.classList.contains("is-open");
      settingsSystemPromptCard.classList.toggle("is-open", open);
      settingsSystemPromptToggle.setAttribute(
        "aria-expanded",
        open ? "true" : "false"
      );
      if (settingsSystemPromptBody) {
        settingsSystemPromptBody.hidden = !open;
      }
      if (open && settingsSystemPrompt) {
        settingsSystemPrompt.focus();
      }
    });
  }
  if (settingsCommitPromptToggle && settingsCommitPromptCard) {
    settingsCommitPromptToggle.addEventListener("click", () => {
      const open = !settingsCommitPromptCard.classList.contains("is-open");
      settingsCommitPromptCard.classList.toggle("is-open", open);
      settingsCommitPromptToggle.setAttribute(
        "aria-expanded",
        open ? "true" : "false"
      );
      if (settingsCommitPromptBody) {
        settingsCommitPromptBody.hidden = !open;
      }
      if (open && settingsCommitPrompt) {
        settingsCommitPrompt.focus();
      }
    });
  }
  if (settingsBody) {
    settingsBody.addEventListener("scroll", hideSettingsModelTip, { passive: true });
    settingsBody.addEventListener("input", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      if (target.closest("#settingsSoundVolume")) {
        applySoundVolumeUi(
          settingsSoundVolume ? settingsSoundVolume.value : 80
        );
        schedulePersistSettings();
        return;
      }
      if (
        target.closest(
          "#settingsSystemPrompt, #settingsCommitPrompt, #settingsFontSize, #settingsSoundSuccessPath, #settingsSoundErrorPath, #settingsWorktreeDirectory, #settingsWorktreeBaseBranch, #settingsWorktreeBranchPrefix"
        )
      ) {
        if (target.closest("#settingsSystemPrompt")) {
          updateSystemPromptPreview();
        }
        if (target.closest("#settingsCommitPrompt")) {
          updateCommitPromptPreview();
        }
        if (target.closest("#settingsFontSize")) {
          applyUiFontSize(settingsFontSize.value);
        }
        schedulePersistSettings();
      }
    });
    settingsBody.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      if (
        target.closest(
          "#settingsRejectUnauthorized, #settingsSoundNotificationsEnabled, #settingsSoundSuccess, #settingsSoundError, #settingsSoundSuccessPath, #settingsSoundErrorPath, #settingsSoundQuietEnabled, #settingsSoundQuietStart, #settingsSoundQuietEnd, #settingsSubagentsEnabled, #settingsSubagentsMaxConcurrent, #settingsSubagentsTimeoutMs, #settingsSubagentsMaxResultChars, #settingsSubagentsMaxDepth, #settingsParallelToolCallsEnabled, #settingsAutoCompactEnabled, #settingsPromptSuggestionsEnabled, #settingsToolsAutoApprove, #settingsApprovalReads, #settingsApprovalWeb, #settingsApprovalEdits, #settingsApprovalCommands, #settingsApprovalMcp, #settingsApprovalSubagents, #settingsApprovalPlan, #settingsCheckpointsEnabled, #settingsWorktreeEnabled, #settingsWorktreeDirectory, #settingsWorktreeBaseBranch, #settingsWorktreeBranchPrefix, #settingsSelectionHintsEnabled, #settingsCommitScope, #settingsCommitLanguage, #settingsCommitModelList, #settingsVisionModelList, #settingsAppearanceTheme, #settingsAppearanceBrightness, #settingsAppearanceBackdrop"
        )
      ) {
        if (target.closest("#settingsCommitModelList")) {
          readCommitMessageModelIdsFromDom();
        }
        if (target.closest("#settingsVisionModelList")) {
          readVisionModelIdsFromDom();
        }
        if (
          target.closest(
            "#settingsSoundSuccess, #settingsSoundError, #settingsSoundQuietEnabled"
          )
        ) {
          syncSoundNotificationFieldsVisibility();
        }
        if (
          target.closest(
            "#settingsAppearanceTheme, #settingsAppearanceBrightness, #settingsAppearanceBackdrop"
          )
        ) {
          applyUiAppearance(
            settingsAppearanceTheme ? settingsAppearanceTheme.value : null,
            settingsAppearanceBrightness ? settingsAppearanceBrightness.value : null,
            settingsAppearanceBackdrop ? settingsAppearanceBackdrop.value : null
          );
        }
        persistSettingsNow();
      }
    });
  }

  if (settingsSoundTestSuccess) {
    settingsSoundTestSuccess.addEventListener("click", () => {
      previewSoundNotification("success", readSoundNotificationPrefsFromDom());
    });
  }
  if (settingsSoundTestError) {
    settingsSoundTestError.addEventListener("click", () => {
      previewSoundNotification("error", readSoundNotificationPrefsFromDom());
    });
  }

  if (skillsRefreshBtn) {
    skillsRefreshBtn.addEventListener("click", () => {
      host.postMessage({ type: "skillsRefreshList" });
    });
  }
  if (skillsFoldersList) {
    skillsFoldersList.addEventListener("click", (event) => {
      const openBtn = event.target.closest("[data-skills-open]");
      if (openBtn) {
        const path = openBtn.getAttribute("data-skills-open") || "";
        if (path) {
          host.postMessage({ type: "skillsOpenPath", path });
        }
        return;
      }
      const removeBtn = event.target.closest("[data-skills-remove-dir]");
      if (removeBtn) {
        const path = removeBtn.getAttribute("data-skills-remove-dir") || "";
        if (path) {
          host.postMessage({ type: "skillsRemoveDirectory", path });
        }
      }
    });
    skillsFoldersList.addEventListener("change", (event) => {
      const toggle = event.target.closest("[data-skills-source-toggle]");
      if (!toggle) {
        return;
      }
      const source = toggle.getAttribute("data-skills-source-toggle") || "";
      const path = toggle.getAttribute("data-skills-source-path") || "";
      host.postMessage({
        type: "skillsSetSourceEnabled",
        source,
        path,
        enabled: toggle.checked === true,
      });
    });
  }

  if (openMcpServersBtn) {
    openMcpServersBtn.addEventListener("click", () => {
      showScreen("settings");
      showSettingsCategory("mcp");
    });
  }
  if (settingsNav) {
    settingsNav.addEventListener("click", (event) => {
      const btn = event.target.closest(".settings-nav-item");
      if (!btn) {
        return;
      }
      const cat = btn.getAttribute("data-settings-cat");
      if (cat) {
        showSettingsCategory(cat);
      }
    });
  }
  if (backFromMcpBtn) {
    backFromMcpBtn.addEventListener("click", () => {
      closeMcpEditModal();
      showSettingsCategory("models");
    });
  }
  if (mcpSearchInput) {
    mcpSearchInput.addEventListener("input", () => {
      panelState.mcpSearchQuery = mcpSearchInput.value || "";
      renderMcpServersList();
    });
  }
  if (mcpAddBtn) {
    mcpAddBtn.addEventListener("click", () => {
      openMcpCustomEditModal("");
    });
  }
  if (mcpPresetPlaywright) {
    mcpPresetPlaywright.addEventListener("click", () => {
      openMcpPreset("playwright");
    });
  }
  if (mcpPresetChromeDevtools) {
    mcpPresetChromeDevtools.addEventListener("click", () => {
      openMcpPreset("chrome-devtools");
    });
  }
  if (mcpPresetGithub) {
    mcpPresetGithub.addEventListener("click", () => {
      openMcpPreset("github");
    });
  }
  if (mcpPresetJira) {
    mcpPresetJira.addEventListener("click", () => {
      openMcpPreset("jira");
    });
  }
  if (mcpPresetConfluence) {
    mcpPresetConfluence.addEventListener("click", () => {
      openMcpPreset("confluence");
    });
  }
  if (mcpServersList) {
    mcpServersList.addEventListener("click", (event) => {
      const editBtn = event.target.closest(".mcp-edit-btn");
      if (editBtn) {
        openMcpEditModal(editBtn.dataset.id || "figma");
        return;
      }
      const deleteBtn = event.target.closest(".mcp-delete-btn");
      if (deleteBtn) {
        const id = deleteBtn.dataset.id || "";
        host.postMessage({ type: "mcpDeleteServer", id });
      }
    });
    mcpServersList.addEventListener("change", (event) => {
      const toggle = event.target.closest(".mcp-enable-toggle");
      if (!toggle) {
        return;
      }
      const id = toggle.dataset.id || "";
      const enabled = Boolean(toggle.checked);
      if (!enabled) {
        if (id === "figma") {
          panelState.figmaStatus = { ...panelState.figmaStatus, enabled: false };
        }
        host.postMessage({ type: "mcpSetEnabled", id, enabled: false });
        return;
      }
      if (id === "figma") {
        const server = getMcpServers().find((s) => s.id === "figma");
        const hasCreds =
          Boolean(server && server.hasCredentials) ||
          Boolean(panelState.figmaStatus.hasPat);
        if (!hasCreds) {
          toggle.checked = false;
          openMcpEditModal("figma");
          return;
        }
        panelState.figmaStatus = { ...panelState.figmaStatus, enabled: true };
      }
      host.postMessage({ type: "mcpSetEnabled", id, enabled: true });
    });
  }
  if (mcpEditCloseBtn) {
    mcpEditCloseBtn.addEventListener("click", () => closeMcpEditModal());
  }
  if (mcpEditModal) {
    mcpEditModal.addEventListener("click", (event) => {
      if (event.target?.dataset?.mcpDismiss === "1") {
        closeMcpEditModal();
      }
    });
  }
  if (mcpCustomEditCloseBtn) {
    mcpCustomEditCloseBtn.addEventListener("click", () =>
      closeMcpCustomEditModal()
    );
  }
  if (mcpCustomEditCancelBtn) {
    mcpCustomEditCancelBtn.addEventListener("click", () =>
      closeMcpCustomEditModal()
    );
  }
  if (mcpCustomEditSaveBtn) {
    mcpCustomEditSaveBtn.addEventListener("click", () => saveMcpCustomServer());
  }
  if (mcpCustomTransport) {
    mcpCustomTransport.addEventListener("change", () =>
      syncMcpCustomTransportFields()
    );
  }
  for (const el of [mcpCustomCommand, mcpCustomArgs, mcpCustomEnv]) {
    if (el) {
      el.addEventListener("input", () => syncMcpCustomTransportFields());
    }
  }
  if (mcpCustomJiraAdvancedBtn) {
    mcpCustomJiraAdvancedBtn.addEventListener("click", () => {
      panelState.mcpJiraAdvancedOpen = !panelState.mcpJiraAdvancedOpen;
      syncMcpCustomTransportFields();
    });
  }
  if (mcpCustomEditModal) {
    mcpCustomEditModal.addEventListener("click", (event) => {
      if (event.target?.dataset?.mcpCustomDismiss === "1") {
        closeMcpCustomEditModal();
      }
    });
  }

  if (settingsFigmaConnectBtn) {
    settingsFigmaConnectBtn.addEventListener("click", () => {
      host.postMessage({ type: "figmaConnect" });
    });
  }
  if (settingsFigmaDisconnectBtn) {
    settingsFigmaDisconnectBtn.addEventListener("click", () => {
      host.postMessage({ type: "figmaDisconnect" });
    });
  }
  if (settingsFigmaPatConnectBtn) {
    settingsFigmaPatConnectBtn.addEventListener("click", () => {
      const token = settingsFigmaPat ? settingsFigmaPat.value.trim() : "";
      host.postMessage({ type: "figmaConnectPat", token });
      if (settingsFigmaPat) {
        settingsFigmaPat.value = "";
      }
    });
  }
  if (settingsFigmaPatHelpBtn) {
    settingsFigmaPatHelpBtn.addEventListener("click", () => {
      host.postMessage({
        type: "openExternal",
        url: "https://www.figma.com/settings",
      });
    });
  }

  if (addModelBtn) {
    addModelBtn.addEventListener("click", () => {
      setModelsHint("");
      openModelEditModal(-1);
    });
  }

  if (addModeBtn) {
    addModeBtn.addEventListener("click", () => {
      openModeEditModal(-1, "settings");
    });
  }

  if (settingsModesList) {
    settingsModesList.addEventListener("click", (event) => {
      const editBtn = event.target.closest(".settings-mode-edit");
      if (editBtn) {
        const index = Number(editBtn.dataset.index);
        if (Number.isInteger(index)) {
          openModeEditModal(index, "settings");
        }
        return;
      }
      const removeBtn = event.target.closest(".settings-mode-remove");
      if (removeBtn) {
        const index = Number(removeBtn.dataset.index);
        if (
          !Number.isInteger(index) ||
          !settingsModes[index] ||
          settingsModes[index].builtin
        ) {
          return;
        }
        settingsModes.splice(index, 1);
        panelState.chatModes = settingsModes.filter((m) => m.enabled !== false);
        syncModeAccentStyles();
        renderSettingsModes();
        renderModeMenu();
        if (!panelState.chatModes.some((m) => m.id === panelState.agentMode)) {
          setAgentMode(panelState.chatModes[0]?.id || "agent", { close: false });
        }
        persistModesNow();
      }
    });
  }

  if (modeEditDoneBtn) {
    modeEditDoneBtn.addEventListener("click", () => commitModeEdit());
  }
  if (modeEditCancelBtn) {
    modeEditCancelBtn.addEventListener("click", () => closeModeEditModal());
  }
  if (modeEditCloseBtn) {
    modeEditCloseBtn.addEventListener("click", () => closeModeEditModal());
  }
  if (modeEditColorRow) {
    modeEditColorRow.addEventListener("click", (event) => {
      const swatch =
        event.target instanceof Element
          ? event.target.closest(".mode-color-swatch")
          : null;
      if (swatch && modeEditColorRow.contains(swatch)) {
        event.preventDefault();
        setModeEditColor(swatch.getAttribute("data-color") || "");
      }
    });
  }
  if (modeEditColor) {
    modeEditColor.addEventListener("input", () => {
      const color = normalizeModeColorUi(modeEditColor.value);
      if (!modeEditColorRow || !color) {
        return;
      }
      modeEditColorRow.dataset.customActive = "1";
      modeEditColorRow
        .querySelectorAll(".mode-color-swatch")
        .forEach((btn) => btn.classList.remove("is-active"));
    });
  }
  if (modeEditModal) {
    modeEditModal.addEventListener("click", (event) => {
      if (event.target?.dataset?.modeDismiss === "1") {
        closeModeEditModal();
      }
    });
  }

  if (addProviderBtn) {
    addProviderBtn.addEventListener("click", () => {
      setProvidersHint("");
      openProviderEditModal(-1);
    });
  }

  if (modelEditProvider) {
    modelEditProvider.addEventListener("change", () => {
      syncModelNewProviderFields();
      if (modelEditProvider.value === NEW_PROVIDER_VALUE) {
        modelEditNewProviderId?.focus();
      }
      if (modelEditMode === "api" && modelEditIndex === -1) {
        setModelEditMode("api");
      }
    });
  }

  if (modelEditApiFetchBtn) {
    modelEditApiFetchBtn.addEventListener("click", () => {
      const providerId = modelEditProvider?.value?.trim() || "";
      if (!providerId || providerId === NEW_PROVIDER_VALUE) {
        setFetchModelsHint(
          modelEditApiStatus,
          t("fetchModelsNeedProvider"),
          true
        );
        return;
      }
      requestProviderModels(providerId, "editApi");
    });
  }

  if (modelEditApiSelectNewBtn) {
    modelEditApiSelectNewBtn.addEventListener("click", () => {
      selectNewFetchModels();
    });
  }

  if (modelEditApiSearch) {
    modelEditApiSearch.addEventListener("input", () => {
      renderFetchModelsPicker();
    });
  }

  bindFetchModelsDismiss(fetchModelsCloseBtn);
  bindFetchModelsDismiss(fetchModelsCancelBtn);

  if (fetchModelsAddBtn) {
    fetchModelsAddBtn.addEventListener("click", () => {
      if (applyFetchedModels()) {
        closeFetchModelsModal();
      }
    });
  }

  if (fetchModelsSelectNewBtn) {
    fetchModelsSelectNewBtn.addEventListener("click", () => {
      selectNewFetchModels();
    });
  }

  if (fetchModelsSearch) {
    fetchModelsSearch.addEventListener("input", () => {
      renderFetchModelsPicker();
    });
  }

  if (fetchModelsModal) {
    fetchModelsModal.addEventListener("click", (event) => {
      if (event.target?.getAttribute?.("data-fetch-models-dismiss") === "1") {
        closeFetchModelsModal();
      }
    });
    fetchModelsModal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeFetchModelsModal();
      }
    });
  }

  if (settingsProvidersList) {
    settingsProvidersList.addEventListener("click", (event) => {
      const selectRow = event.target.closest(".settings-provider-select");
      if (selectRow) {
        const key = selectRow.dataset.providerKey || "";
        if (key) {
          selectSettingsProvider(key);
        }
      }
      const loginBtn = event.target.closest(".settings-provider-login");
      if (loginBtn) {
        const providerId = String(loginBtn.dataset.providerId || "").trim();
        const index = Number(loginBtn.dataset.index);
        const provider = Number.isFinite(index)
          ? settingsProviders[index]
          : null;
        const id = providerId || String(provider?.id || "").trim();
        host.postMessage(
          id
            ? { type: "gennadiyLogin", providerId: id }
            : { type: "gennadiyLogin" }
        );
        return;
      }
      const fetchBtn = event.target.closest(".settings-provider-fetch");
      if (fetchBtn) {
        const index = Number(fetchBtn.dataset.index);
        if (Number.isFinite(index)) {
          openFetchModelsModal(index);
        }
        return;
      }
      const editBtn = event.target.closest(".settings-provider-edit");
      if (editBtn) {
        const index = Number(editBtn.dataset.index);
        if (Number.isFinite(index)) {
          openProviderEditModal(index);
        }
        return;
      }
      const removeBtn = event.target.closest(".settings-provider-remove");
      if (!removeBtn) {
        return;
      }
      const index = Number(removeBtn.dataset.index);
      if (
        Number.isFinite(index) &&
        index >= 0 &&
        index < settingsProviders.length
      ) {
        const removedId = settingsProviders[index].id;
        settingsProviders.splice(index, 1);
        const fallback = primaryProviderId();
        for (const model of panelState.settingsModels) {
          if (model.providerId === removedId) {
            model.providerId = fallback;
          }
        }
        if (
          panelState.selectedSettingsProviderKey === String(removedId || "").trim()
        ) {
          panelState.selectedSettingsProviderKey = "";
        }
        renderSettingsProviders();
        renderSettingsModels();
        fillModelProviderSelect(modelEditProvider?.value || fallback);
        schedulePersistSettings(0);
      }
    });
    settingsProvidersList.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      const selectRow = event.target.closest(".settings-provider-select");
      if (!selectRow) {
        return;
      }
      event.preventDefault();
      const key = selectRow.dataset.providerKey || "";
      if (key) {
        selectSettingsProvider(key);
      }
    });
  }

  if (importModelsJsonBtn) {
    importModelsJsonBtn.addEventListener("click", () => {
      if (importModelsFromJson()) {
        schedulePersistSettings(0);
      }
    });
  }

  if (exportModelsJsonBtn) {
    exportModelsJsonBtn.addEventListener("click", () => {
      exportModelsToJson();
    });
  }

  if (modelEditTabs) {
    modelEditTabs.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-model-mode]");
      if (!tab) {
        return;
      }
      setModelEditMode(tab.getAttribute("data-model-mode"));
      if (modelEditMode === "json") {
        settingsModelsJson?.focus();
      } else if (modelEditMode === "api") {
        modelEditApiFetchBtn?.focus();
      } else {
        modelEditId?.focus();
      }
    });
  }

  if (settingsModelsList) {
    settingsModelsList.addEventListener("pointerover", (event) => {
      const btn = event.target.closest(".settings-model-info-btn");
      if (!btn || !settingsModelsList.contains(btn)) {
        return;
      }
      const related = event.relatedTarget;
      if (related instanceof Node && btn.contains(related)) {
        return;
      }
      const index = Number(btn.dataset.index);
      if (!Number.isFinite(index) || !panelState.settingsModels[index]) {
        return;
      }
      showSettingsModelTip(btn, panelState.settingsModels[index], index);
    });
    settingsModelsList.addEventListener("pointerout", (event) => {
      const btn = event.target.closest(".settings-model-info-btn");
      if (!btn || !settingsModelsList.contains(btn)) {
        return;
      }
      const related = event.relatedTarget;
      if (related instanceof Node && btn.contains(related)) {
        return;
      }
      scheduleHideSettingsModelTip();
    });
    settingsModelsList.addEventListener("focusin", (event) => {
      const btn = event.target.closest(".settings-model-info-btn");
      if (!btn || !settingsModelsList.contains(btn)) {
        return;
      }
      const index = Number(btn.dataset.index);
      if (!Number.isFinite(index) || !panelState.settingsModels[index]) {
        return;
      }
      showSettingsModelTip(btn, panelState.settingsModels[index], index);
    });
    settingsModelsList.addEventListener("focusout", (event) => {
      const btn = event.target.closest(".settings-model-info-btn");
      if (!btn || !settingsModelsList.contains(btn)) {
        return;
      }
      scheduleHideSettingsModelTip();
    });
    settingsModelsList.addEventListener("scroll", hideSettingsModelTip, true);
    settingsModelsList.addEventListener("click", (event) => {
      const favBtn = event.target.closest(".settings-model-fav");
      if (favBtn) {
        const index = Number(favBtn.dataset.index);
        if (Number.isFinite(index) && panelState.settingsModels[index]) {
          panelState.settingsModels[index].favorite = panelState.settingsModels[index].favorite !== true;
          renderSettingsModels();
          schedulePersistSettings(0);
        }
        return;
      }
      const pluginParamsBtn = event.target.closest(".settings-plugin-params");
      if (pluginParamsBtn) {
        hideSettingsModelTip();
        const index = Number(pluginParamsBtn.dataset.index);
        if (Number.isFinite(index) && panelState.settingsModels[index]) {
          openPluginModelParamsPublic(
            pluginParamsBtn,
            panelState.settingsModels[index],
            index
          );
        }
        return;
      }
      const editBtn = event.target.closest(".settings-model-edit");
      if (editBtn) {
        hideSettingsModelTip();
        const index = Number(editBtn.dataset.index);
        if (Number.isFinite(index)) {
          openModelEditModal(index);
        }
        return;
      }
      const removeBtn = event.target.closest(".settings-model-remove");
      if (!removeBtn) {
        return;
      }
      const index = Number(removeBtn.dataset.index);
      if (Number.isFinite(index) && index >= 0 && index < panelState.settingsModels.length) {
        panelState.settingsModels.splice(index, 1);
        renderSettingsModels();
        schedulePersistSettings(0);
      }
    });
    settingsModelsList.addEventListener("change", (event) => {
      const toggle = event.target.closest(".settings-model-toggle");
      if (!toggle) {
        return;
      }
      const index = Number(toggle.dataset.index);
      if (Number.isFinite(index) && panelState.settingsModels[index]) {
        panelState.settingsModels[index].enabled = Boolean(toggle.checked);
        renderSettingsModels();
        schedulePersistSettings(0);
      }
    });
  }
  // Parameters popover lives on <body>, not inside the models list: commit
  // on Enter / blur and close on Escape from anywhere it is attached.
  document.addEventListener(
    "keydown",
    (event) => {
      if (!(event.target instanceof HTMLElement)) {
        return;
      }
      if (!event.target.closest(".settings-model-params")) {
        return;
      }
      if (event.key === "Escape") {
        closePluginModelParamsPopoverPublic();
      } else if (event.key === "Enter") {
        event.preventDefault();
        commitPluginModelParamsPublic();
      }
    },
    true
  );
  document.addEventListener(
    "mousedown",
    (event) => {
      if (!(event.target instanceof HTMLElement)) {
        return;
      }
      if (event.target.closest(".settings-model-params")) {
        return;
      }
      // FR-MOD-05: commit without re-rendering — replacing the rows here
      // swallows the click that follows this mousedown.
      commitPluginModelParamsPublic({ render: false });
    },
    true
  );

  window.addEventListener("resize", hideSettingsModelTip);

  bindModelModalDismiss(modelEditCloseBtn);
  bindModelModalDismiss(modelEditCancelBtn);

  if (modelEditDoneBtn) {
    modelEditDoneBtn.addEventListener("click", () => {
      applyModelEditModal();
    });
  }

  if (modelEditModal) {
    modelEditModal.addEventListener("click", (event) => {
      if (event.target.closest("[data-modal-dismiss]")) {
        closeModelEditModal();
      }
    });
    modelEditModal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeModelEditModal();
        return;
      }
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.isComposing
      ) {
        const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
        if (tag === "TEXTAREA" || tag === "BUTTON" || tag === "SELECT") {
          return;
        }
        event.preventDefault();
        applyModelEditModal();
      }
    });
  }

  bindProviderModalDismiss(providerEditCloseBtn);
  bindProviderModalDismiss(providerEditCancelBtn);

  if (providerEditDoneBtn) {
    providerEditDoneBtn.addEventListener("click", () => {
      applyProviderEditModal();
    });
  }

  if (providerEditModal) {
    providerEditModal.addEventListener("click", (event) => {
      if (event.target.closest("[data-provider-dismiss]")) {
        closeProviderEditModal();
      }
    });
    providerEditModal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeProviderEditModal();
        return;
      }
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.isComposing
      ) {
        const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
        if (tag === "TEXTAREA" || tag === "BUTTON") {
          return;
        }
        event.preventDefault();
        applyProviderEditModal();
      }
    });
  }

  if (settingsLanguage) {
    settingsLanguage.addEventListener("change", () => {
      panelState.settingsLanguageValue = settingsLanguage.value || "auto";
      applyUiLanguage(effectiveUiLangFromSetting(panelState.settingsLanguageValue));
      schedulePersistSettings(0);
      if (harborHostAvailable()) {
        // JetBrains: no window reload — language already applied above.
        showCopyToast(t("saved"));
      } else {
        showCopyToast(
          UI_LANG === "ru" ? "Перезагрузка окна…" : "Reloading window…"
        );
      }
    });
  }

  if (toggleAgentsRailBtn) {
    toggleAgentsRailBtn.addEventListener("click", () => {
      setAgentsRailOpen(!panelState.agentsRailOpen);
    });
  }

  if (agentsRailBackdrop) {
    agentsRailBackdrop.addEventListener("click", () => {
      setAgentsRailOpen(false);
    });
  }

  if (workspaceShell && typeof ResizeObserver === "function") {
    const shellRo = new ResizeObserver(() => {
      updateWorkspaceNarrow();
      updateComposerCompact();
    });
    shellRo.observe(workspaceShell);
  }
  updateWorkspaceNarrow();
  updateComposerCompact();
  applyAgentsRailVisibility();

  if (chatBranchesEl) {
    const onBranchClosePointer = (event) => {
      if (event.button != null && event.button !== 0) {
        return;
      }
      const closeBtn = event.target.closest(".chat-branch-close");
      if (!closeBtn || !chatBranchesEl.contains(closeBtn)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      // Allow delete while a run is active — host aborts then deletes.
      // pointerdown + capture: JCEF OSR often drops click on tiny close targets.
      const chatId = closeBtn.getAttribute("data-chat-id") || "";
      if (!chatId) {
        return;
      }
      clearMessageQueue(chatId);
      host.postMessage({ type: "deleteBranch", chatId });
    };
    const onBranchSwitchPointer = (event) => {
      if (!harborHostAvailable()) {
        return;
      }
      if (event.button != null && event.button !== 0) {
        return;
      }
      if (event.target.closest(".chat-branch-close")) {
        return;
      }
      const pill = event.target.closest(".chat-branch-pill");
      if (!pill || !chatBranchesEl.contains(pill)) {
        return;
      }
      const chatId = pill.getAttribute("data-chat-id") || "";
      if (!chatId || chatId === panelState.activeChatId) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      harborAgentNavAt = Date.now();
      host.postMessage({ type: "switchBranch", chatId });
      if (typeof forceHarborUiRepaint === "function") {
        forceHarborUiRepaint();
      }
    };
    const onBranchClick = (event) => {
      if (event.target.closest(".chat-branch-close")) {
        // Handled on pointerdown — do not also switch branch.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (Date.now() - harborAgentNavAt < 400) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const pill = event.target.closest(".chat-branch-pill");
      if (!pill || !chatBranchesEl.contains(pill)) {
        return;
      }
      event.preventDefault();
      const chatId = pill.getAttribute("data-chat-id") || "";
      if (!chatId || chatId === panelState.activeChatId) {
        return;
      }
      host.postMessage({ type: "switchBranch", chatId });
    };
    chatBranchesEl.addEventListener("pointerdown", onBranchClosePointer, true);
    chatBranchesEl.addEventListener("pointerdown", onBranchSwitchPointer, true);
    chatBranchesEl.addEventListener("click", onBranchClick);
  }

  if (openChatSearchBtn) {
    openChatSearchBtn.addEventListener("click", () => {
      openChatSearch({ fromAgents: false });
    });
  }

  if (closeChatSearchBtn) {
    closeChatSearchBtn.addEventListener("click", () => {
      closeChatSearch();
    });
  }

  if (chatSearchInput) {
    chatSearchInput.addEventListener("input", () => {
      scheduleChatSearch();
    });
    chatSearchInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeChatSearch();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (chatSearchMatchEls.length) {
          focusChatSearchMatch(chatSearchMatchIndex + 1, true);
        } else {
          setChatSearchActiveIndex(chatSearchActiveIndex + 1);
        }
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        if (chatSearchMatchEls.length) {
          focusChatSearchMatch(chatSearchMatchIndex - 1, true);
        } else {
          setChatSearchActiveIndex(chatSearchActiveIndex - 1);
        }
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (chatSearchMatchEls.length) {
          focusChatSearchMatch(
            chatSearchMatchIndex >= 0 ? chatSearchMatchIndex : 0,
            true
          );
          return;
        }
        if (
          chatSearchActiveIndex >= 0 &&
          chatSearchHits[chatSearchActiveIndex]
        ) {
          openSearchHit(chatSearchHits[chatSearchActiveIndex]);
        }
      }
    });
  }

  if (chatSearchPanel) {
    chatSearchPanel.addEventListener("click", (event) => {
      const hit = event.target.closest(".chat-search-hit");
      if (!hit) {
        return;
      }
      const index = Number(hit.dataset.index);
      if (!Number.isInteger(index) || !chatSearchHits[index]) {
        return;
      }
      openSearchHit(chatSearchHits[index]);
    });
  }

  if (chatSearchResults) {
    chatSearchResults.addEventListener("click", (event) => {
      const hit = event.target.closest(".chat-search-hit");
      if (!hit) {
        return;
      }
      const index = Number(hit.dataset.index);
      if (!Number.isInteger(index) || !chatSearchHits[index]) {
        return;
      }
      openSearchHit(chatSearchHits[index]);
    });
  }

  document.addEventListener("mousedown", (event) => {
    if (!chatSearchOpen) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    if (chatSearchPanel && chatSearchPanel.contains(target)) {
      return;
    }
    if (chatSearchResults && chatSearchResults.contains(target)) {
      return;
    }
    if (openChatSearchBtn && openChatSearchBtn.contains(target)) {
      return;
    }
    closeChatSearch();
  });

  window.addEventListener("keydown", (event) => {
    if (chatSearchOpen && event.key === "Escape") {
      event.preventDefault();
      closeChatSearch();
      return;
    }
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") {
      return;
    }
    if (settingsScreen && !settingsScreen.hidden && !chatSearchOpen) {
      return;
    }
    if (archiveScreen && !archiveScreen.hidden && !chatSearchOpen) {
      return;
    }
    event.preventDefault();
    if (chatSearchOpen) {
      if (chatSearchInput) {
        chatSearchInput.focus();
        chatSearchInput.select();
      }
      return;
    }
    const fromAgents = Boolean(
      agentsScreen && !agentsScreen.hidden && panelState.agentsRailOpen
    );
    openChatSearch({ fromAgents });
  });

  if (archiveListEl) {
    const onArchivePointer = (event) => {
      if (!harborHostAvailable()) {
        return;
      }
      if (event.button != null && event.button !== 0) {
        return;
      }
      const deleteBtn = event.target.closest(".row-delete");
      if (deleteBtn && archiveListEl.contains(deleteBtn)) {
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        if (deleteBtn.dataset.deleteAgent) {
          host.postMessage({
            type: "deleteAgent",
            agentId: deleteBtn.dataset.deleteAgent,
          });
        }
        return;
      }
      const restoreBtn = event.target.closest(".row-restore");
      if (restoreBtn && archiveListEl.contains(restoreBtn)) {
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        if (restoreBtn.dataset.restoreAgent) {
          host.postMessage({
            type: "restoreAgent",
            agentId: restoreBtn.dataset.restoreAgent,
          });
        }
      }
    };
    archiveListEl.addEventListener("pointerdown", onArchivePointer, true);
    archiveListEl.addEventListener("click", (event) => {
      if (Date.now() - harborAgentNavAt < 400) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const deleteBtn = event.target.closest(".row-delete");
      if (deleteBtn) {
        event.preventDefault();
        event.stopPropagation();
        if (deleteBtn.dataset.deleteAgent) {
          host.postMessage({
            type: "deleteAgent",
            agentId: deleteBtn.dataset.deleteAgent,
          });
        }
        return;
      }
      const restoreBtn = event.target.closest(".row-restore");
      if (!restoreBtn) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (restoreBtn.dataset.restoreAgent) {
        host.postMessage({
          type: "restoreAgent",
          agentId: restoreBtn.dataset.restoreAgent,
        });
      }
    });
  }

  if (agentsListEl) {
    const onAgentsPointer = (event) => {
      if (!harborHostAvailable()) {
        return;
      }
      if (event.button != null && event.button !== 0) {
        return;
      }
      if (event.target.closest(".agent-name-input")) {
        return;
      }
      const moreBtnJb = event.target.closest(".agent-more");
      if (moreBtnJb && agentsListEl.contains(moreBtnJb)) {
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        openAgentMenu(moreBtnJb.dataset.agentMenu, moreBtnJb);
        return;
      }
      const deleteBtn = event.target.closest(".row-delete");
      if (deleteBtn && agentsListEl.contains(deleteBtn)) {
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        if (deleteBtn.dataset.deleteAgent) {
          host.postMessage({
            type: "deleteAgent",
            agentId: deleteBtn.dataset.deleteAgent,
          });
        }
        return;
      }
      const archiveBtn = event.target.closest(".row-archive");
      if (archiveBtn && agentsListEl.contains(archiveBtn)) {
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        if (archiveBtn.dataset.archiveAgent) {
          host.postMessage({
            type: "archiveAgent",
            agentId: archiveBtn.dataset.archiveAgent,
          });
        }
        return;
      }
      const agentRow = event.target.closest(".agent-row");
      if (!agentRow || !agentsListEl.contains(agentRow)) {
        return;
      }
      // JCEF OSR often drops synthesized click on the agents rail — open on
      // pointerdown (same pattern as branch close / edit-save).
      event.preventDefault();
      event.stopPropagation();
      harborAgentNavAt = Date.now();
      if (workspaceNarrow) {
        setAgentsRailOpen(false);
      }
      host.postMessage({
        type: "openAgent",
        agentId: agentRow.dataset.agent || agentRow.getAttribute("data-agent"),
      });
      if (typeof forceHarborUiRepaint === "function") {
        forceHarborUiRepaint();
        setTimeout(forceHarborUiRepaint, 32);
      }
    };
    agentsListEl.addEventListener("pointerdown", onAgentsPointer, true);
    agentsListEl.addEventListener("click", (event) => {
      if (Date.now() - harborAgentNavAt < 400) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const moreBtn = event.target.closest(".agent-more");
      if (moreBtn) {
        event.preventDefault();
        event.stopPropagation();
        openAgentMenu(moreBtn.dataset.agentMenu, moreBtn);
        return;
      }
      if (event.target.closest(".agent-name-input")) {
        return;
      }
      const deleteBtn = event.target.closest(".row-delete");
      if (deleteBtn) {
        event.preventDefault();
        event.stopPropagation();
        if (deleteBtn.dataset.deleteAgent) {
          host.postMessage({
            type: "deleteAgent",
            agentId: deleteBtn.dataset.deleteAgent,
          });
        }
        return;
      }
      const archiveBtn = event.target.closest(".row-archive");
      if (archiveBtn) {
        event.preventDefault();
        event.stopPropagation();
        if (archiveBtn.dataset.archiveAgent) {
          host.postMessage({
            type: "archiveAgent",
            agentId: archiveBtn.dataset.archiveAgent,
          });
        }
        return;
      }
      const agentRow = event.target.closest(".agent-row");
      if (agentRow) {
        event.preventDefault();
        if (workspaceNarrow) {
          setAgentsRailOpen(false);
        }
        host.postMessage({
          type: "openAgent",
          agentId: agentRow.dataset.agent,
        });
      }
    });
    agentsListEl.addEventListener("keydown", (event) => {
      if (onAgentsListKeyNav(event)) {
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      const agentRow = event.target.closest(".agent-row");
      if (!agentRow || !agentsListEl.contains(agentRow)) {
        return;
      }
      if (event.target.closest(".agent-name-input")) {
        return;
      }
      event.preventDefault();
      if (workspaceNarrow) {
        setAgentsRailOpen(false);
      }
      host.postMessage({
        type: "openAgent",
        agentId: agentRow.dataset.agent,
      });
    });
  }

  if (chatAgentNameEl) {
    chatAgentNameEl.title = t("rename");
    chatAgentNameEl.setAttribute("role", "button");
    chatAgentNameEl.tabIndex = 0;
    chatAgentNameEl.addEventListener("click", () => {
      if (!activeAgentId || renamingAgentId) {
        return;
      }
      startAgentRename(activeAgentId, chatAgentNameEl);
    });
    chatAgentNameEl.addEventListener("keydown", (event) => {
      if (renamingAgentId) {
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (activeAgentId) {
          startAgentRename(activeAgentId, chatAgentNameEl);
        }
      }
    });
  }

  messagesEl.addEventListener(
    "pointerdown",
    (event) => {
      trySubmitEditedUserMessageFromPointer(event);
    },
    true
  );

  messagesEl.addEventListener("click", (event) => {
    const previewBtn = event.target.closest(".msg-attach-image[data-preview-src]");
    if (previewBtn && messagesEl.contains(previewBtn)) {
      event.preventDefault();
      event.stopPropagation();
      openImgLightbox(previewBtn.getAttribute("data-preview-src") || "");
      return;
    }
    const codeTool = event.target.closest("[data-code-action]");
    if (codeTool && messagesEl.contains(codeTool)) {
      event.preventDefault();
      event.stopPropagation();
      handleCodeBlockAction(codeTool);
      return;
    }
    const codeToggle = event.target.closest(".md-pre-toggle");
    if (
      codeToggle &&
      messagesEl.contains(codeToggle) &&
      !event.target.closest("a.md-file")
    ) {
      event.preventDefault();
      event.stopPropagation();
      toggleCodeBlock(codeToggle);
      return;
    }
    const toolToggle = event.target.closest(".tool-group-toggle");
    if (toolToggle && messagesEl.contains(toolToggle)) {
      event.preventDefault();
      event.stopPropagation();
      const group = toolToggle.closest(".tool-group");
      if (!group || !toolGroupHasContent(group)) {
        return;
      }
      const collapsed = group.classList.toggle("is-collapsed");
      toolToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      updateToolGroupSummary(group);
      return;
    }
    const reasoningToggle = event.target.closest(".reasoning-group-toggle");
    if (reasoningToggle && messagesEl.contains(reasoningToggle)) {
      event.preventDefault();
      event.stopPropagation();
      const group = reasoningToggle.closest(".reasoning-group");
      if (!group) {
        return;
      }
      const body = group.querySelector(".reasoning-group-body");
      const willCollapse = !group.classList.contains("is-collapsed");
      group.classList.toggle("is-collapsed", willCollapse);
      reasoningToggle.setAttribute(
        "aria-expanded",
        willCollapse ? "false" : "true"
      );
      if (body) {
        if (willCollapse) {
          body.style.display = "block";
          animateCollapse(body, () => {
            body.style.display = "";
          });
        } else {
          body.style.display = "";
          animateExpand(body);
        }
      }
      updateReasoningGroupSummary(group);
      return;
    }
    // Вся строка «Мысли ⌄» — одна кликабельная цель (иконка, подпись, шеврон).
    const thinkingHead = event.target.closest(".agent-step-thinking .agent-step-head");
    const thinkingToggle =
      event.target.closest(".agent-step-thinking-toggle") ||
      (thinkingHead
        ? thinkingHead.querySelector(".agent-step-thinking-toggle:not([hidden])")
        : null);
    if (thinkingToggle && messagesEl.contains(thinkingToggle)) {
      event.preventDefault();
      event.stopPropagation();
      const step = thinkingToggle.closest(".agent-step");
      if (!step) {
        return;
      }
      const textEl = step.querySelector(".agent-step-thinking-text");
      const collapsed = !step.classList.contains("is-thinking-collapsed");
      step.classList.toggle("is-thinking-collapsed", collapsed);
      step.dataset.thinkingOpen = collapsed ? "0" : "1";
      thinkingToggle.setAttribute(
        "aria-expanded",
        collapsed ? "false" : "true"
      );
      if (textEl) {
        if (collapsed) {
          textEl.style.display = "block";
          animateCollapse(textEl, () => {
            textEl.style.display = "";
          });
        } else {
          textEl.style.display = "";
          animateExpand(textEl);
        }
      }
      const label = thinkingToggle.querySelector(
        ".agent-step-thinking-toggle-label"
      );
      if (label) {
        label.textContent = collapsed
          ? t("showThinking")
          : t("hideThinking");
        thinkingToggle.title = label.textContent;
      }
      return;
    }
    const planToggleBtn = event.target.closest("[data-plan-action='toggle']");
    if (planToggleBtn && messagesEl.contains(planToggleBtn)) {
      event.preventDefault();
      event.stopPropagation();
      const card = planToggleBtn.closest(".proposed-plan-card");
      if (card) {
        const collapsed = !card.classList.contains("is-collapsed");
        planCardUserCollapsed.set(planCardKey(card.dataset.planRaw || ""), collapsed);
        setProposedPlanCollapsed(card, collapsed);
      }
      return;
    }
    const planFoldBtn = event.target.closest("[data-plan-action='fold']");
    if (planFoldBtn && messagesEl.contains(planFoldBtn)) {
      event.preventDefault();
      event.stopPropagation();
      const sec = planFoldBtn.closest(".proposed-plan-sec");
      if (sec) {
        const body = sec.querySelector(".proposed-plan-sec-body");
        const willFold = !sec.classList.contains("is-folded");
        sec.classList.toggle("is-folded", willFold);
        if (body) {
          if (willFold) {
            body.style.display = "flex";
            animateCollapse(body, () => {
              body.style.display = "";
            });
          } else {
            body.style.display = "";
            animateExpand(body);
          }
        }
      }
      return;
    }
    const planCardActionBtn = event.target.closest(
      "[data-plan-action='build'], [data-plan-action='continue'], [data-plan-action='copy'], [data-plan-action='complete'], [data-plan-action='edit']"
    );
    if (planCardActionBtn && messagesEl.contains(planCardActionBtn)) {
      event.preventDefault();
      event.stopPropagation();
      const card = planCardActionBtn.closest(".proposed-plan-card");
      const action = planCardActionBtn.getAttribute("data-plan-action");
      if (!card || planCardActionBtn.disabled) {
        return;
      }
      pulseElement(planCardActionBtn);
      flashElement(card);
      if (action === "copy") {
        copyPlanFromCard(card);
      } else if (action === "continue") {
        sendPlanContinue();
      } else if (action === "complete") {
        sendPlanComplete(card);
      } else if (action === "edit") {
        const raw = stripPlanImplementWrapper(card.dataset.planRaw || "");
        if (raw) {
          // Same plan already in Plan.md → just reveal it (keep the user's
          // edits); another plan → write this one.
          const key = planCardKey(raw);
          const keepExisting = key === panelState.lastOpenedPlanKey;
          panelState.lastOpenedPlanKey = key;
          host.postMessage({
            type: "openPlanMarkdown",
            text: raw,
            reveal: "editor",
            keepExisting,
          });
        }
      } else if (action === "build") {
        // Same path as the composer tag: live Plan.md (with edits) wins.
        sendImplementPlan(card.dataset.planRaw || "");
      }
      return;
    }
    const planOpenTabBtn = event.target.closest("[data-plan-action='open-tab']");
    if (planOpenTabBtn && messagesEl.contains(planOpenTabBtn)) {
      event.preventDefault();
      event.stopPropagation();
      const card = planOpenTabBtn.closest(".proposed-plan-card");
      if (card) {
        openProposedPlanInTab(card);
      }
      return;
    }
    const editModeTrigger = event.target.closest(".msg-edit-mode-trigger");
    if (editModeTrigger && messagesEl.contains(editModeTrigger)) {
      event.preventDefault();
      event.stopPropagation();
      // JetBrains OSR may already have toggled on pointerdown.
      if (Date.now() - harborEditPickerOpenedAt < 450) {
        return;
      }
      toggleEditModeMenu();
      return;
    }
    const editModelTrigger = event.target.closest(".msg-edit-model-trigger");
    if (editModelTrigger && messagesEl.contains(editModelTrigger)) {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - harborEditPickerOpenedAt < 450) {
        return;
      }
      toggleEditModelMenu();
      return;
    }
    const editPlusTrigger = event.target.closest(".msg-edit-plus-btn");
    if (editPlusTrigger && messagesEl.contains(editPlusTrigger)) {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - harborEditPickerOpenedAt < 450) {
        return;
      }
      toggleEditPlusMenu();
      return;
    }
    const editReasonTrigger = event.target.closest(".msg-edit-reason-trigger");
    if (editReasonTrigger && messagesEl.contains(editReasonTrigger)) {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - harborEditPickerOpenedAt < 450) {
        return;
      }
      toggleEditReasonMenu();
      return;
    }
    const editAttachRemove = event.target.closest(
      ".msg-edit-attach-preview .attach-chip-remove"
    );
    if (editAttachRemove && messagesEl.contains(editAttachRemove)) {
      event.preventDefault();
      event.stopPropagation();
      removeEditingAttachment(editAttachRemove.getAttribute("data-id"));
      return;
    }
    const saveEditTarget = eventTargetElement(event);
    const saveEditBtn = saveEditTarget
      ? saveEditTarget.closest(".msg-edit-save")
      : null;
    if (saveEditBtn && messagesEl.contains(saveEditBtn)) {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - panelState.harborEditSaveAt < 450) {
        return;
      }
      submitEditedUserMessage();
      return;
    }
    const copyBtn = event.target.closest(".msg-copy");
    if (copyBtn && messagesEl.contains(copyBtn)) {
      event.preventDefault();
      event.stopPropagation();
      copyAssistantFromButton(copyBtn);
      return;
    }
    const regenBtn = event.target.closest(".msg-regenerate");
    if (regenBtn && messagesEl.contains(regenBtn)) {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - panelState.harborEditSaveAt < 450) {
        return;
      }
      // Allow while busy — host aborts the current run, then regenerates.
      if (!canRegenerate) {
        return;
      }
      pinChatToBottom();
      setBusy(true, { restartRun: true });
      host.postMessage({
        type: "regenerate",
        agentMode: panelState.agentMode,
        reasoningEffort: selectedReasoningEffort || undefined,
      });
      return;
    }
    const branchBtn = event.target.closest(".msg-branch");
    if (branchBtn && messagesEl.contains(branchBtn)) {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - panelState.harborEditSaveAt < 450) {
        return;
      }
      // Allow while busy — host forks into a new chat; the old run keeps going.
      const index = Number(branchBtn.dataset.index);
      if (!Number.isInteger(index) || index < 0) {
        return;
      }
      host.postMessage({ type: "branchFromMessage", messageIndex: index });
      return;
    }
    const mentionBtn = event.target.closest(".msg-mention");
    if (mentionBtn && messagesEl.contains(mentionBtn)) {
      event.preventDefault();
      event.stopPropagation();
      const path = mentionBtn.getAttribute("data-path");
      if (path) {
        host.postMessage({ type: "openFile", path });
      }
      return;
    }
    const userMsg = event.target.closest(".msg.user");
    if (
      userMsg &&
      messagesEl.contains(userMsg) &&
      !userMsg.classList.contains("is-editing") &&
      // Opened plan under the «Build plan» chip: links / reading, not edit.
      !event.target.closest(".plan-implement-plan")
    ) {
      const selection = window.getSelection();
      if (
        selection &&
        !selection.isCollapsed &&
        userMsg.contains(selection.anchorNode)
      ) {
        return;
      }
      event.preventDefault();
      if (panelState.busy) {
        showCopyToast(
          UI_LANG === "ru"
            ? "Дождитесь окончания текущего хода или остановите его."
            : "Wait for the current turn to finish, or stop it."
        );
        return;
      }
      const editIndex = Number(userMsg.dataset.index);
      if (Number.isInteger(editIndex) && editIndex >= 0) {
        startEditingUserMessage(editIndex);
      }
      return;
    }
    const file = event.target.closest("a.md-file");
    if (file) {
      event.preventDefault();
      // VS Code's webview shell has its own window-level click handler for
      // <a href> (ignores defaultPrevented) — keep it from also opening.
      event.stopPropagation();
      const path = file.getAttribute("data-path");
      const line = Number(file.getAttribute("data-line")) || 0;
      if (path) {
        host.postMessage(
          line > 0 ? { type: "openFile", path, line } : { type: "openFile", path }
        );
      }
      return;
    }
    const link = event.target.closest("a.md-link");
    if (!link) {
      return;
    }
    event.preventDefault();
    // Otherwise VS Code opens the href a second time (did-click-link) and
    // shows its «open external website?» prompt on top of our openExternal.
    event.stopPropagation();
    const href = link.getAttribute("data-href") || link.getAttribute("href");
    if (href) {
      host.postMessage({ type: "openExternal", url: href });
    }
  });

  messagesEl.addEventListener("input", (event) => {
    const input = event.target.closest(".msg-edit-input");
    if (!(input instanceof HTMLTextAreaElement)) {
      return;
    }
    panelState.editingUserText = input.value;
    onMentionInput(input);
  });

  messagesEl.addEventListener("keydown", (event) => {
    const codeToggle = event.target.closest(".md-pre-toggle");
    if (
      codeToggle &&
      event.target === codeToggle &&
      (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      toggleCodeBlock(codeToggle);
      return;
    }
    const input = event.target.closest(".msg-edit-input");
    if (!(input instanceof HTMLTextAreaElement)) {
      return;
    }
    if (onMentionKeydown(event, input)) {
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitEditedUserMessage();
      return;
    }
    if (event.key === "Escape" && editModeMenuOpen) {
      event.preventDefault();
      closeEditModeMenu();
      return;
    }
    if (event.key === "Escape" && editModelMenuOpen) {
      event.preventDefault();
      closeEditModelMenu();
    }
  });

  promptEl.addEventListener("input", () => {
    autoResizePrompt();
    persistDraftPrompt();
    updateSendButton();
    if (!onSlashInput(promptEl)) {
      onMentionInput(promptEl);
    }
  });

  promptEl.addEventListener("keydown", (event) => {
    if (onSlashKeydown(event, promptEl)) {
      return;
    }
    if (onMentionKeydown(event, promptEl)) {
      return;
    }
    if (event.key === " " && tryCommitComposerMention(promptEl)) {
      event.preventDefault();
      return;
    }
    if (
      event.key === "Tab" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      acceptPromptSuggestion()
    ) {
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendPrompt();
    }
  });

  // Направление прокрутки: уход пользователя вверх обязан снимать
  // «пришпилено к низу», даже если он ещё ближе NEAR_BOTTOM_PX к концу.
  // Иначе каждый новый кусок стримящегося ответа возвращал ленту вниз.
  let lastChatScrollTop = messagesEl ? messagesEl.scrollTop : 0;
  messagesEl.addEventListener(
    "scroll",
    () => {
      if (editModelMenuOpen) {
        closeEditModelMenu();
      }
      const nextScrollTop = messagesEl.scrollTop;
      const scrolledUp = nextScrollTop < lastChatScrollTop - 1;
      lastChatScrollTop = nextScrollTop;
      if (!restoringChatScroll) {
        const distance =
          messagesEl.scrollHeight - nextScrollTop - messagesEl.clientHeight;
        // Клэмп scrollTop при сжатии контента (свёрнутая лента шагов,
        // диаграмма) тоже уменьшает scrollTop — но лента всё ещё на самом
        // дне, это не уход пользователя вверх.
        const pinnedAtEnd = distance <= 1;
        if (scrolledUp && !pinnedAtEnd) {
          panelState.stickToBottom = false;
        } else if (pinnedAtEnd) {
          panelState.stickToBottom = true;
        } else {
          panelState.stickToBottom = isNearBottom();
        }
      }
      if (!restoringChatScroll && chatScreen && !chatScreen.hidden && panelState.activeChatId) {
        syncChatScroll(panelState.activeChatId);
      }
    },
    { passive: true }
  );

  if (typeof ResizeObserver !== "undefined") {
    const keepPinnedOnResize = () => {
      if (panelState.stickToBottom && !restoringChatScroll) {
        scrollToBottom();
      }
      // user-пузырь мог поменять высоту при reflow — переприбить план-карточку.
      try {
        relpinAllTodoTops();
      } catch (_) {}
    };
    const resizePin = new ResizeObserver(keepPinnedOnResize);
    resizePin.observe(messagesEl);
    if (composerWrapEl) {
      resizePin.observe(composerWrapEl);
    }
  }
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(() => {
      if (panelState.stickToBottom && !restoringChatScroll) {
        scrollToBottom();
      }
    }).observe(messagesEl, { childList: true, subtree: true });
  }

  if (mentionMenuEl) {
    mentionMenuEl.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const slashOption = event.target.closest("[data-slash-index]");
      if (slashOption) {
        const index = Number(slashOption.getAttribute("data-slash-index"));
        if (Number.isInteger(index)) {
          applySlashSelection(index);
        }
        return;
      }
      const option = event.target.closest(".mention-option");
      if (!option) {
        return;
      }
      const index = Number(option.getAttribute("data-index"));
      if (Number.isInteger(index)) {
        applyMentionSelection(index);
      }
    });
  }


  // Plan card «Edited in editor»: the user edits Plan.md beside the panel and
  // comes back — re-read the live text when the panel regains focus.
  window.addEventListener("focus", () => {
    requestLivePlanStatus();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      requestLivePlanStatus();
    }
  });  }

