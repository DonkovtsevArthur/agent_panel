  import { panelState } from "./lib/panel-state.js";
  import { applyUiLanguage, effectiveUiLangFromSetting, host, t, UI_LANG } from "./01-bootstrap-i18n.js";
  import { applySoundVolumeUi, applyUiAppearance, applyUiFontSize, clampSoundVolume, clampUiAppearanceBackdrop, clampUiAppearanceBrightness, clampUiAppearanceTheme, clampUiFontSize, FONT_SIZE_DEFAULT, APPEARANCE_THEME_DEFAULT, APPEARANCE_BRIGHTNESS_DEFAULT, APPEARANCE_BACKDROP_DEFAULT, SOUND_VOLUME_DEFAULT, settingsAppearanceTheme, settingsAppearanceBrightness, settingsAppearanceBackdrop, settingsSoundError, settingsSoundErrorPath, settingsSoundQuietEnabled, settingsSoundQuietEnd, settingsSoundQuietRow, settingsSoundQuietStart, settingsSoundSuccess, settingsSoundSuccessPath, settingsSoundVolume, modeEditCancelBtn, modeEditCloseBtn, modeEditColor, modeEditColorRow, modeEditDescription, modeEditDoneBtn, modeEditLabel, modeEditModal, modeEditPrompt, modeEditTitle, modeEditTools, settingsApprovalSelects, settingsAutoCompactEnabled, settingsCheckpointsEnabled, settingsCommitLanguage, settingsCommitPrompt, settingsCommitScope, settingsFontSize, settingsLanguage, settingsModesList, settingsParallelToolCallsEnabled, settingsPromptSuggestionsEnabled, settingsRejectUnauthorized, settingsSelectionHintsEnabled, settingsSoundNotificationsEnabled, settingsSubagentsEnabled, settingsSubagentsMaxConcurrent, settingsSubagentsTimeoutMs, settingsSubagentsMaxResultChars, settingsSubagentsMaxDepth, settingsSystemPrompt, settingsToolsAutoApprove, settingsTurnContextFollowUps, settingsWorktreeEnabled, settingsWorktreeDirectory, settingsWorktreeBaseBranch, settingsWorktreeBranchPrefix, renderChatWorkspaceLabel, updateCommitPromptPreview, updateCommitScopeWorkspaceOption, updateSystemPromptPreview } from "./02-dom-refs.js";
  import { applySoundNotificationPrefs, getSoundNotificationPrefs } from "./03-notifications.js";
  import { DELETE_ICON, guessModelSupportsVision, localizeModeMeta, SETTINGS_ICON } from "./04-i18n-apply.js";
  import { clearPromptSuggestion } from "./05-composer-core.js";
  import { cloneProvider, cloneRequestOptions, closeModelEditModal, closeProviderEditModal, fillCommitMessageModelCheckboxes, fillVisionModelCheckboxes, firstEnabledSettingsModelId, ingestProviderConnStatuses, modelLabelWithProvider, primaryProviderId, readCommitMessageModelIdsFromDom, readModelsFromDom, readVisionModelIdsFromDom, renderFigmaStatus, renderSettingsModels, renderSettingsProviders } from "./11-settings-providers-models.js";
  import { showCopyToast } from "./17-message-render.js";
  import { renderModeMenu, setAgentMode } from "./18-pickers-and-send.js";
  import { applyChatMaxWidth, clampChatMaxWidth } from "./24-chat-width.js";
  export let hostResolvedUiLang;
  export let settingsProviders = [];
  export let settingsModes = [];
  let settingsDefaultContextWindow = 128000;

  function numericSetting(value, fallback) {
    if (value === null || value === undefined || value === "") {
      return fallback;
    }
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  const SOUND_PRESET_VALUES = ["chime", "bell", "soft", "low", "buzz", "none", "custom"];
  const SOUND_HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

  function soundPresetFromSelect(el, fallback) {
    const value = el ? String(el.value || "") : "";
    return SOUND_PRESET_VALUES.includes(value) ? value : fallback;
  }

  function soundClockFromInput(el, fallback) {
    const value = el ? String(el.value || "").trim() : "";
    return SOUND_HHMM_PATTERN.test(value) ? value : fallback;
  }

  /** Show the custom-file path / quiet-hours inputs only when relevant. */
  export function syncSoundNotificationFieldsVisibility() {
    if (settingsSoundSuccessPath) {
      settingsSoundSuccessPath.hidden = !(
        settingsSoundSuccess && settingsSoundSuccess.value === "custom"
      );
    }
    if (settingsSoundErrorPath) {
      settingsSoundErrorPath.hidden = !(
        settingsSoundError && settingsSoundError.value === "custom"
      );
    }
    if (settingsSoundQuietRow) {
      settingsSoundQuietRow.hidden = !(
        settingsSoundQuietEnabled && settingsSoundQuietEnabled.checked
      );
    }
  }

  /** Read the sound preferences currently shown in the settings form. */
  export function readSoundNotificationPrefsFromDom() {
    const current = getSoundNotificationPrefs();
    return {
      successSound: soundPresetFromSelect(
        settingsSoundSuccess,
        current.successSound
      ),
      errorSound: soundPresetFromSelect(settingsSoundError, current.errorSound),
      successPath: settingsSoundSuccessPath
        ? String(settingsSoundSuccessPath.value || "").trim()
        : current.successPath,
      errorPath: settingsSoundErrorPath
        ? String(settingsSoundErrorPath.value || "").trim()
        : current.errorPath,
      volume: settingsSoundVolume
        ? clampSoundVolume(settingsSoundVolume.value)
        : current.volume,
      quietHoursEnabled: Boolean(
        settingsSoundQuietEnabled && settingsSoundQuietEnabled.checked
      ),
      quietStart: soundClockFromInput(
        settingsSoundQuietStart,
        current.quietStart
      ),
      quietEnd: soundClockFromInput(settingsSoundQuietEnd, current.quietEnd),
    };
  }

  /** Hydrate the sound settings form and the live playback prefs. */
  export function applySoundNotificationsSettings(raw) {
    const prefs = applySoundNotificationPrefs(raw);
    if (settingsSoundSuccess) {
      settingsSoundSuccess.value = prefs.successSound;
    }
    if (settingsSoundError) {
      settingsSoundError.value = prefs.errorSound;
    }
    if (settingsSoundSuccessPath) {
      settingsSoundSuccessPath.value = prefs.successPath;
    }
    if (settingsSoundErrorPath) {
      settingsSoundErrorPath.value = prefs.errorPath;
    }
    applySoundVolumeUi(prefs.volume);
    if (settingsSoundQuietEnabled) {
      settingsSoundQuietEnabled.checked = prefs.quietHoursEnabled;
    }
    if (settingsSoundQuietStart) {
      settingsSoundQuietStart.value = prefs.quietStart;
    }
    if (settingsSoundQuietEnd) {
      settingsSoundQuietEnd.value = prefs.quietEnd;
    }
    syncSoundNotificationFieldsVisibility();
    return prefs;
  }

  function numericInputValue(el, fallback) {
    if (!el || String(el.value ?? "").trim() === "") {
      return fallback;
    }
    const n = Number(el.value);
    return Number.isFinite(n) ? n : fallback;
  }
  let settingsHydrating = false;
  let settingsSaveTimer = null;
  let modeEditIndex = null;
  let modeEditSource = "settings";
  export function persistSettingsNow() {
    if (settingsHydrating) {
      return;
    }
    host.postMessage({
      type: "saveSettings",
      settings: collectSettings(),
    });
  }

  export function persistModesNow() {
    if (settingsHydrating) {
      return;
    }
    host.postMessage({
      type: "saveModes",
      modes: collectCustomModesForSave(),
    });
  }

  export function schedulePersistSettings(delayMs) {
    if (settingsHydrating) {
      return;
    }
    if (settingsSaveTimer) {
      clearTimeout(settingsSaveTimer);
    }
    settingsSaveTimer = setTimeout(() => {
      settingsSaveTimer = null;
      persistSettingsNow();
    }, typeof delayMs === "number" ? delayMs : 450);
  }

  export function fillSettings(settings) {
    if (!settings || typeof settings !== "object") {
      return;
    }
    settingsHydrating = true;
    try {
    panelState.settingsLanguageValue =
      settings.language === "ru"
        ? "ru"
        : settings.language === "en"
          ? "en"
          : "auto";
    if (
      settings.resolvedLanguage === "ru" ||
      settings.resolvedLanguage === "en"
    ) {
      hostResolvedUiLang = settings.resolvedLanguage;
    }
    applyUiLanguage(effectiveUiLangFromSetting(panelState.settingsLanguageValue));
    if (settingsLanguage) {
      settingsLanguage.value = panelState.settingsLanguageValue;
    }
    applyUiFontSize(settings.fontSize);
    applyUiAppearance(
      settings.appearanceTheme,
      settings.appearanceBrightness,
      settings.appearanceBackdrop
    );
    applyChatMaxWidth(settings.chatMaxWidth);
    settingsProviders = Array.isArray(settings.providers)
      ? settings.providers.map((p) => ({
          id: p.id || "",
          name: p.name || "",
          baseUrl: p.baseUrl || "",
          apiKey: p.apiKey || "",
          statusUrl: p.statusUrl || "",
          promptCache: typeof p.promptCache === "boolean" ? p.promptCache : true,
          ...(p.protocol ? { protocol: p.protocol } : {}),
          ...(p.pluginId ? { pluginId: p.pluginId } : {}),
          ...(p.auth && typeof p.auth === "object" ? { auth: p.auth } : {}),
        }))
      : [];
    if (
      !settingsProviders.length &&
      (settings.baseUrl || settings.apiKey)
    ) {
      settingsProviders.push({
        id: "default",
        name: t("defaultProviderName"),
        baseUrl: String(settings.baseUrl || "").replace(/\/$/, ""),
        apiKey: settings.apiKey || "",
        statusUrl: "",
      });
    }
    const primaryId = primaryProviderId();
    panelState.settingsModels = Array.isArray(settings.models)
      ? settings.models.map((m) => ({
          id: m.id || "",
          label: modelLabelWithProvider(
            m.providerId || primaryId,
            m.label || m.id || ""
          ),
          providerId: m.providerId || primaryId,
          apiModelId: m.apiModelId || "",
          contextWindow: m.contextWindow,
          maxOutputTokens: m.maxOutputTokens,
          enabled: m.enabled !== false,
          favorite: m.favorite === true,
          supportsVision:
            typeof m.supportsVision === "boolean"
              ? m.supportsVision
              : guessModelSupportsVision(m.id),
          requestOptions: cloneRequestOptions(m.requestOptions),
          ...(m.pluginId ? { pluginId: m.pluginId } : {}),
        }))
      : [];
    panelState.settingsDefaultModelId = settings.defaultModel || "";
    panelState.settingsWorkspaceName = String(settings.workspaceName || "").trim();
    renderChatWorkspaceLabel();
    if (settingsCommitScope) {
      settingsCommitScope.value =
        settings.commitMessageScope === "workspace" ? "workspace" : "global";
      updateCommitScopeWorkspaceOption();
    }
    settingsDefaultContextWindow =
      Number(settings.defaultContextWindow) > 0
        ? Number(settings.defaultContextWindow)
        : 128000;
    if (settingsRejectUnauthorized) {
      settingsRejectUnauthorized.checked = Boolean(settings.rejectUnauthorized);
    }
    if (settingsSystemPrompt) {
      settingsSystemPrompt.value = settings.systemPrompt || "";
      updateSystemPromptPreview();
    }
    if (settingsCommitLanguage) {
      settingsCommitLanguage.value =
        settings.commitMessageLanguage === "ru"
          ? "ru"
          : settings.commitMessageLanguage === "en"
            ? "en"
            : "auto";
    }
    if (settingsCommitPrompt) {
      settingsCommitPrompt.value = settings.commitMessagePrompt || "";
      updateCommitPromptPreview();
    }
    fillCommitMessageModelCheckboxes(settings.commitMessageModelIds || []);
    fillVisionModelCheckboxes(settings.visionRoutingPreferredModelIds || []);
    if (typeof settings.figmaEnabled === "boolean") {
      panelState.figmaStatus = {
        ...panelState.figmaStatus,
        enabled: settings.figmaEnabled === true,
      };
    }
    if (settings.figma) {
      renderFigmaStatus({ ...panelState.figmaStatus, ...settings.figma });
    } else {
      host.postMessage({ type: "figmaRefreshStatus" });
    }
    applyModes(settings.modes);
    if (settingsSoundNotificationsEnabled) {
      settingsSoundNotificationsEnabled.checked =
        settings.soundNotificationsEnabled !== false;
    }
    if (settings.soundNotificationsPrefs !== undefined) {
      applySoundNotificationsSettings(settings.soundNotificationsPrefs);
    }
    if (settingsSubagentsEnabled) {
      settingsSubagentsEnabled.checked = settings.subagentsEnabled !== false;
    }
    if (settingsSubagentsMaxConcurrent) {
      settingsSubagentsMaxConcurrent.value = String(
        numericSetting(settings.subagentsMaxConcurrent, 4)
      );
    }
    if (settingsSubagentsTimeoutMs) {
      settingsSubagentsTimeoutMs.value = String(
        numericSetting(settings.subagentsTimeoutMs, 0)
      );
    }
    if (settingsSubagentsMaxResultChars) {
      settingsSubagentsMaxResultChars.value = String(
        numericSetting(settings.subagentsMaxResultChars, 16000)
      );
    }
    if (settingsSubagentsMaxDepth) {
      settingsSubagentsMaxDepth.value = String(
        numericSetting(settings.subagentsMaxDepth, 1)
      );
    }
    if (settingsParallelToolCallsEnabled) {
      settingsParallelToolCallsEnabled.checked =
        settings.parallelToolCallsEnabled !== false;
    }
    if (settingsAutoCompactEnabled) {
      settingsAutoCompactEnabled.checked =
        settings.autoCompactEnabled !== false;
    }
    panelState.promptSuggestionsEnabled = settings.promptSuggestionsEnabled !== false;
    if (settingsPromptSuggestionsEnabled) {
      settingsPromptSuggestionsEnabled.checked = panelState.promptSuggestionsEnabled;
    }
    if (!panelState.promptSuggestionsEnabled) {
      clearPromptSuggestion(null);
    }
    if (settingsToolsAutoApprove) {
      settingsToolsAutoApprove.checked = settings.toolsAutoApprove !== false;
    }
    const approvalOverrides =
      settings.toolsApprovals &&
      typeof settings.toolsApprovals === "object"
        ? settings.toolsApprovals
        : {};
    for (const [group, select] of Object.entries(settingsApprovalSelects)) {
      if (!select) {
        continue;
      }
      const value = approvalOverrides[group];
      select.value =
        value === true ? "auto" : value === false ? "ask" : "inherit";
    }
    if (settingsTurnContextFollowUps) {
      const mode = String(settings.turnContextFollowUps || "full");
      settingsTurnContextFollowUps.value =
        mode === "slim" || mode === "none" ? mode : "full";
    }
    if (settingsCheckpointsEnabled) {
      settingsCheckpointsEnabled.checked = settings.checkpointsEnabled !== false;
    }
    if (settingsWorktreeEnabled) {
      settingsWorktreeEnabled.checked = settings.worktreeEnabled === true;
    }
    if (settingsWorktreeDirectory) {
      settingsWorktreeDirectory.value = String(settings.worktreeDirectory || "");
    }
    if (settingsWorktreeBaseBranch) {
      settingsWorktreeBaseBranch.value = String(settings.worktreeBaseBranch || "");
    }
    if (settingsWorktreeBranchPrefix) {
      settingsWorktreeBranchPrefix.value = String(
        settings.worktreeBranchPrefix || "harbor/"
      );
    }
    if (
      Array.isArray(settings.skillsExtraDirectories) ||
      Array.isArray(settings.skillsDisabled)
    ) {
      // Keep cache in sync when settings hydrate; full list comes via skillsList.
      panelState.skillsCache = {
        ...panelState.skillsCache,
        enabled: settings.skillsEnabled !== false,
      };
    }
    if (settingsSelectionHintsEnabled) {
      settingsSelectionHintsEnabled.checked =
        settings.selectionHintsEnabled !== false;
    }
    closeModelEditModal();
    closeProviderEditModal();
    ingestProviderConnStatuses(settings.providerConnStatuses);
    renderSettingsProviders();
    renderSettingsModels();
    } finally {
      settingsHydrating = false;
    }
  }

  function collectSettings() {
    const providers = settingsProviders
      .map((p) => cloneProvider(p))
      .filter((p) => String(p.id || "").trim() && String(p.baseUrl || "").trim())
      .map((p) => {
        const row = {
          id: p.id,
          baseUrl: String(p.baseUrl || "").replace(/\/$/, ""),
        };
        if (p.name) {
          row.name = p.name;
        }
        if (p.apiKey) {
          row.apiKey = p.apiKey;
        }
        const statusUrl = String(p.statusUrl || "").replace(/\/$/, "");
        if (statusUrl && statusUrl !== row.baseUrl) {
          row.statusUrl = statusUrl;
        }
        if (typeof p.promptCache === "boolean") {
          row.promptCache = p.promptCache;
        }
        if (p.protocol && p.protocol !== "openai-compatible") {
          row.protocol = p.protocol;
        }
        if (p.pluginId) {
          row.pluginId = p.pluginId;
        }
        return row;
      });

    const models = readModelsFromDom().map((m) => {
      const row = {
        id: m.id,
        label: m.label || m.id,
        providerId: m.providerId || primaryProviderId(),
        enabled: m.enabled !== false,
      };
      const apiModelId = String(m.apiModelId || "").trim();
      if (apiModelId && apiModelId !== m.id) {
        row.apiModelId = apiModelId;
      }
      if (m.contextWindow) {
        row.contextWindow = m.contextWindow;
      }
      if (m.maxOutputTokens) {
        row.maxOutputTokens = m.maxOutputTokens;
      }
      if (row.enabled) {
        delete row.enabled;
      } else {
        row.enabled = false;
      }
      if (m.favorite === true) {
        row.favorite = true;
      }
      row.supportsVision =
        typeof m.supportsVision === "boolean"
          ? m.supportsVision
          : guessModelSupportsVision(m.id);
      if (m.requestOptions) {
        row.requestOptions = m.requestOptions;
      }
      // FR-MOD-01: never stamp `pluginId` into a saved model row — the host
      // drops such rows and the user's context/output/vision overrides would
      // silently vanish on reload. Overrides persist as plain rows; user rows
      // keep winning over the manifest in `mergePluginModelContributions`.
      return row;
    });
    const primary =
      settingsProviders.find((p) => p.id === "default") ||
      settingsProviders[0];
    return {
      providers,
      models,
      language: settingsLanguage ? settingsLanguage.value : panelState.settingsLanguageValue,
      fontSize: clampUiFontSize(settingsFontSize ? settingsFontSize.value : FONT_SIZE_DEFAULT),
      chatMaxWidth: clampChatMaxWidth(panelState.chatMaxWidth),
      appearanceTheme: clampUiAppearanceTheme(
        settingsAppearanceTheme ? settingsAppearanceTheme.value : APPEARANCE_THEME_DEFAULT
      ),
      appearanceBrightness: clampUiAppearanceBrightness(
        settingsAppearanceBrightness
          ? settingsAppearanceBrightness.value
          : APPEARANCE_BRIGHTNESS_DEFAULT
      ),
      appearanceBackdrop: clampUiAppearanceBackdrop(
        settingsAppearanceBackdrop
          ? settingsAppearanceBackdrop.value
          : APPEARANCE_BACKDROP_DEFAULT
      ),
      defaultModel: firstEnabledSettingsModelId() || panelState.settingsDefaultModelId,
      defaultContextWindow: settingsDefaultContextWindow,
      baseUrl: primary ? String(primary.baseUrl || "").replace(/\/$/, "") : "",
      apiKey: primary ? primary.apiKey || "" : "",
      rejectUnauthorized: settingsRejectUnauthorized
        ? settingsRejectUnauthorized.checked
        : false,
      systemPrompt: settingsSystemPrompt ? settingsSystemPrompt.value : "",
      commitMessagePrompt: settingsCommitPrompt
        ? settingsCommitPrompt.value
        : "",
      commitMessageLanguage: settingsCommitLanguage
        ? settingsCommitLanguage.value
        : "auto",
      commitMessageModelIds: readCommitMessageModelIdsFromDom(),
      visionRoutingPreferredModelIds: readVisionModelIdsFromDom(),
      commitMessageScope: settingsCommitScope
        ? settingsCommitScope.value === "workspace"
          ? "workspace"
          : "global"
        : "global",
      figmaEnabled: panelState.figmaStatus.enabled === true,
      soundNotificationsEnabled: settingsSoundNotificationsEnabled
        ? settingsSoundNotificationsEnabled.checked
        : true,
      soundNotificationsPrefs: readSoundNotificationPrefsFromDom(),
      subagentsEnabled: settingsSubagentsEnabled
        ? settingsSubagentsEnabled.checked
        : true,
      subagentsMaxConcurrent: numericInputValue(
        settingsSubagentsMaxConcurrent,
        4
      ),
      subagentsTimeoutMs: numericInputValue(settingsSubagentsTimeoutMs, 0),
      subagentsMaxResultChars: numericInputValue(
        settingsSubagentsMaxResultChars,
        16000
      ),
      subagentsMaxDepth: numericInputValue(settingsSubagentsMaxDepth, 1),
      parallelToolCallsEnabled: settingsParallelToolCallsEnabled
        ? settingsParallelToolCallsEnabled.checked
        : true,
      autoCompactEnabled: settingsAutoCompactEnabled
        ? settingsAutoCompactEnabled.checked
        : true,
      promptSuggestionsEnabled: settingsPromptSuggestionsEnabled
        ? settingsPromptSuggestionsEnabled.checked
        : true,
      toolsAutoApprove: settingsToolsAutoApprove
        ? settingsToolsAutoApprove.checked
        : true,
      toolsApprovals: Object.fromEntries(
        Object.entries(settingsApprovalSelects)
          .filter(([, select]) => select && select.value !== "inherit")
          .map(([group, select]) => [group, select.value === "auto"])
      ),
      turnContextFollowUps:
        settingsTurnContextFollowUps &&
        (settingsTurnContextFollowUps.value === "slim" ||
          settingsTurnContextFollowUps.value === "none")
          ? settingsTurnContextFollowUps.value
          : "full",
      checkpointsEnabled: settingsCheckpointsEnabled
        ? settingsCheckpointsEnabled.checked
        : true,
      worktreeEnabled: settingsWorktreeEnabled
        ? settingsWorktreeEnabled.checked
        : false,
      worktreeDirectory: settingsWorktreeDirectory
        ? String(settingsWorktreeDirectory.value || "").trim()
        : "",
      worktreeBaseBranch: settingsWorktreeBaseBranch
        ? String(settingsWorktreeBaseBranch.value || "").trim()
        : "",
      worktreeBranchPrefix: settingsWorktreeBranchPrefix
        ? String(settingsWorktreeBranchPrefix.value || "").trim() || "harbor/"
        : "harbor/",
      skillsEnabled: panelState.skillsCache.enabled !== false,
      skillsExtraDirectories: Array.isArray(panelState.skillsCache.directories)
        ? panelState.skillsCache.directories
            .filter((d) => d && d.removable)
            .map((d) => d.path)
            .filter(Boolean)
        : [],
      skillsDisabled: Array.isArray(panelState.skillsCache.skills)
        ? panelState.skillsCache.skills
            .filter((s) => s && s.disabled)
            .map((s) => s.name)
            .filter(Boolean)
        : [],
      selectionHintsEnabled: settingsSelectionHintsEnabled
        ? settingsSelectionHintsEnabled.checked
        : true,
      modes: collectCustomModesForSave(),
    };
  }

  function collectCustomModesForSave() {
    return settingsModes
      .filter((m) => m && m.id && m.label)
      .filter((m) => {
        if (!m.builtin && !["agent", "plan", "ask"].includes(m.id)) {
          return true;
        }
        return Boolean(m.overridden);
      })
      .map((m) => {
        const row = {
          id: m.id,
          label: m.label,
          tools: m.tools === "readonly" ? "readonly" : "agent",
        };
        if (m.description) {
          row.description = m.description;
        }
        if (m.prompt) {
          row.prompt = m.prompt;
        }
        if (m.placeholder) {
          row.placeholder = m.placeholder;
        }
        if (m.color) {
          row.color = m.color;
        }
        if (m.enabled === false) {
          row.enabled = false;
        }
        return row;
      });
  }

  export let DEFAULT_CHAT_MODES;

  function slugifyModeId(label) {
    const map = {
      а: "a",
      б: "b",
      в: "v",
      г: "g",
      д: "d",
      е: "e",
      ё: "e",
      ж: "zh",
      з: "z",
      и: "i",
      й: "y",
      к: "k",
      л: "l",
      м: "m",
      н: "n",
      о: "o",
      п: "p",
      р: "r",
      с: "s",
      т: "t",
      у: "u",
      ф: "f",
      х: "h",
      ц: "ts",
      ч: "ch",
      ш: "sh",
      щ: "sch",
      ъ: "",
      ы: "y",
      ь: "",
      э: "e",
      ю: "yu",
      я: "ya",
    };
    const ascii = String(label || "")
      .trim()
      .toLowerCase()
      .split("")
      .map((ch) => map[ch] ?? ch)
      .join("")
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return ascii || `mode-${Date.now().toString(36)}`;
  }

  function normalizeModesList(list) {
    const incoming = Array.isArray(list) ? list : [];
    if (!incoming.length) {
      return DEFAULT_CHAT_MODES.map((m) => ({ ...m }));
    }
    return incoming.map((m) => ({
      id: m.id || "",
      label: m.label || m.id || "",
      description: m.description || "",
      tools: m.tools === "readonly" ? "readonly" : "agent",
      prompt: m.prompt || "",
      color: normalizeModeColorUi(m.color) || "",
      placeholder: m.placeholder || "",
      enabled: m.enabled !== false,
      builtin: Boolean(m.builtin) || ["agent", "plan", "ask"].includes(m.id),
      overridden: Boolean(m.overridden),
    }));
  }

  export function applyModes(list, { keepSelection = true } = {}) {
    const next = normalizeModesList(list);
    settingsModes = next.map((m) => localizeModeMeta({ ...m }));
    panelState.chatModes = next
      .filter((m) => m.enabled !== false)
      .map((m) => localizeModeMeta({ ...m }));
    syncModeAccentStyles();
    renderSettingsModes();
    if (typeof renderModeMenu === "function") {
      renderModeMenu();
    }
    const still =
      keepSelection && panelState.chatModes.some((m) => m.id === panelState.agentMode)
        ? panelState.agentMode
        : panelState.chatModes[0]?.id || "agent";
    const modeChanged = still !== panelState.agentMode;
    if (typeof setAgentMode === "function") {
      setAgentMode(still, { close: false, notify: modeChanged });
    } else {
      panelState.agentMode = still;
    }
  }

  export function renderSettingsModes() {
    if (!settingsModesList) {
      return;
    }
    settingsModesList.innerHTML = "";
    if (!settingsModes.length) {
      settingsModesList.innerHTML =
        `<div class="settings-models-empty">${t("noModes")}</div>`;
      return;
    }
    settingsModes.forEach((mode, index) => {
      const row = document.createElement("div");
      row.className = "settings-model-row";
      row.dataset.index = String(index);
      const toolsLabel =
        mode.tools === "readonly" ? t("readOnly") : t("agent").toLowerCase();
      const subtitle = mode.builtin
        ? `${t("builtIn")} · ${toolsLabel}`
        : toolsLabel;
      row.innerHTML =
        `<div class="settings-model-info">` +
        `<div class="settings-model-name"></div>` +
        `<div class="settings-model-id"></div>` +
        `</div>` +
        `<button type="button" class="icon-btn settings-mode-edit" data-index="${index}" title="${t("edit")}" aria-label="${t("edit")}">` +
        SETTINGS_ICON +
        `</button>` +
        (mode.builtin
          ? ""
          : `<button type="button" class="icon-btn settings-mode-remove" data-index="${index}" title="${t("delete")}" aria-label="${t("delete")}">` +
            DELETE_ICON +
            `</button>`);
      row.querySelector(".settings-model-name").textContent =
        mode.label || mode.id;
      row.querySelector(".settings-model-id").textContent = mode.description
        ? `${mode.description} · ${subtitle}`
        : subtitle;
      settingsModesList.appendChild(row);
    });
  }

  export function closeModeEditModal() {
    if (!modeEditModal) {
      return;
    }
    modeEditModal.hidden = true;
    modeEditIndex = null;
    modeEditSource = "settings";
  }

  const MODE_ACCENT_DEFAULTS = {
    plan: "#a67c00",
    ask: "#2d6a4f",
  };

  export function normalizeModeColorUi(value) {
    const raw = String(value || "").trim();
    if (!raw) {
      return "";
    }
    const match = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!match) {
      return "";
    }
    const hex = match[1];
    if (hex.length === 3) {
      const [a, b, c] = hex.split("");
      return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
    }
    return `#${hex}`.toLowerCase();
  }


  /** Webview CSP blocks element.style / inline vars — accents go through a nonced <style>. */
  function getWebviewStyleNonce() {
    const tagged =
      document.querySelector("style[nonce]") ||
      document.querySelector("script[nonce]");
    if (!tagged) {
      return "";
    }
    return tagged.nonce || tagged.getAttribute("nonce") || "";
  }

  function ensureModeAccentStyleEl() {
    let el = document.getElementById("harborModeAccents");
    if (el) {
      return el;
    }
    el = document.createElement("style");
    el.id = "harborModeAccents";
    const nonce = getWebviewStyleNonce();
    if (nonce) {
      el.setAttribute("nonce", nonce);
    }
    document.head.appendChild(el);
    return el;
  }

  function cssAttrValue(value) {
    return String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
  }

  export function syncModeAccentStyles() {
    const styleEl = ensureModeAccentStyleEl();
    const modes = settingsModes.length
      ? settingsModes
      : panelState.chatModes.length
        ? panelState.chatModes
        : DEFAULT_CHAT_MODES;
    const seen = new Set();
    const chunks = [];
    for (const mode of modes) {
      const id = String(mode?.id || "").trim();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const custom = normalizeModeColorUi(mode?.color);
      const accent = custom || MODE_ACCENT_DEFAULTS[id] || "";
      if (!accent) {
        continue;
      }
      // Built-in plan/ask already styled in panel.css unless user overrode color.
      if (!custom && (id === "plan" || id === "ask")) {
        continue;
      }
      const attr = cssAttrValue(id);
      // Override CSS vars so panel.css cube rules for plan/ask pick up custom color.
      if (custom && id === "plan") {
        chunks.push(`:root{--mode-plan:${accent};}`);
      } else if (custom && id === "ask") {
        chunks.push(`:root{--mode-ask:${accent};}`);
      }
      chunks.push(
        `.msg.user[data-mode="${attr}"]{background:color-mix(in srgb,${accent} 14%,var(--harbor-chat-bg));}` +
          `.composer[data-mode="${attr}"],` +
          `.msg-edit-composer[data-mode="${attr}"]{border-color:color-mix(in srgb,${accent} var(--mode-border-composer),transparent);}` +
          `.mode-picker[data-mode="${attr}"] .model-trigger,` +
          `.mode-picker[data-mode="${attr}"] .model-trigger:hover:not(:disabled),` +
          `.mode-picker[data-mode="${attr}"].is-open .model-trigger,` +
          `.msg-edit-mode-picker[data-mode="${attr}"] .model-trigger{color:${accent};}` +
          `.mode-picker .model-option[data-mode="${attr}"] .model-option-label,` +
          `#modeMenu .model-option[data-mode="${attr}"] .model-option-label,` +
          `.msg-edit-mode-menu .model-option[data-mode="${attr}"] .model-option-label{color:${accent};}` +
          `.agents-list .agent-run-status-running[data-mode="${attr}"]{--cube-accent:${accent};}`
      );
    }
    styleEl.textContent = chunks.join("\n");
  }

  export function applyModeAccentToElement(el, modeId) {
    if (!el) {
      return;
    }
    const id = String(modeId || "").trim();
    if (id) {
      el.dataset.mode = id;
    } else {
      delete el.dataset.mode;
    }
    // Colors: panel.css for plan/ask; #harborModeAccents for custom.
    // Do not use has-mode-accent + --mode-accent (CSP blocks the var; class overrides builtins).
    el.classList.remove("has-mode-accent");
    el.style.removeProperty("--mode-accent");
  }

  function getModeEditColor() {
    if (!modeEditColorRow) {
      return "";
    }
    const active = modeEditColorRow.querySelector(
      ".mode-color-swatch.is-active"
    );
    if (active) {
      return normalizeModeColorUi(active.getAttribute("data-color"));
    }
    if (modeEditColorRow.dataset.customActive === "1" && modeEditColor) {
      return normalizeModeColorUi(modeEditColor.value);
    }
    return "";
  }

  export function setModeEditColor(value) {
    const color = normalizeModeColorUi(value);
    if (!modeEditColorRow) {
      return;
    }
    modeEditColorRow.dataset.customActive = "";
    modeEditColorRow.querySelectorAll(".mode-color-swatch").forEach((btn) => {
      const swatch = normalizeModeColorUi(btn.getAttribute("data-color"));
      const isNone = btn.classList.contains("is-none");
      btn.classList.toggle("is-active", color ? swatch === color : isNone);
    });
    if (color && modeEditColor) {
      modeEditColor.value = color;
      const matched = [...modeEditColorRow.querySelectorAll(".mode-color-swatch")].some(
        (btn) =>
          !btn.classList.contains("is-none") &&
          normalizeModeColorUi(btn.getAttribute("data-color")) === color
      );
      if (!matched) {
        modeEditColorRow.dataset.customActive = "1";
        modeEditColorRow
          .querySelectorAll(".mode-color-swatch")
          .forEach((btn) => btn.classList.remove("is-active"));
      }
    }
  }

  export function applyModeEditModalStrings() {
    const nameLabel = document.getElementById("modeEditNameLabel");
    if (nameLabel) nameLabel.textContent = t("name");
    const descLabel = document.getElementById("modeEditDescriptionLabel");
    if (descLabel) descLabel.textContent = t("modeDescription");
    const toolsLabel = document.getElementById("modeEditToolsLabel");
    if (toolsLabel) toolsLabel.textContent = t("modeTools");
    const promptLabel = document.getElementById("modeEditPromptLabel");
    if (promptLabel) promptLabel.textContent = t("modePrompt");
    const colorLabel = document.getElementById("modeEditColorLabel");
    if (colorLabel) colorLabel.textContent = t("modeColor");
    const colorHint = document.getElementById("modeEditColorHint");
    if (colorHint) colorHint.textContent = t("modeColorHint");
    if (modeEditLabel) {
      modeEditLabel.placeholder = t("modeNamePlaceholder");
    }
    if (modeEditDescription) {
      modeEditDescription.placeholder = t("modeDescriptionPlaceholder");
    }
    if (modeEditPrompt) {
      modeEditPrompt.placeholder = t("modePromptPlaceholder");
    }
    if (modeEditTools) {
      const agentOpt = modeEditTools.querySelector('option[value="agent"]');
      const roOpt = modeEditTools.querySelector('option[value="readonly"]');
      if (agentOpt) agentOpt.textContent = t("modeToolsAgent");
      if (roOpt) roOpt.textContent = t("modeToolsReadonly");
    }
    if (modeEditColorRow) {
      const noneBtn = modeEditColorRow.querySelector(
        ".mode-color-swatch.is-none"
      );
      if (noneBtn) {
        noneBtn.title = t("modeColorNone");
        noneBtn.setAttribute("aria-label", t("modeColorNone"));
      }
      const custom = modeEditColorRow.querySelector(".mode-color-custom");
      if (custom) {
        custom.title = t("modeColorCustom");
      }
      if (modeEditColor) {
        modeEditColor.setAttribute("aria-label", t("modeColorCustom"));
      }
    }
    if (modeEditCancelBtn) modeEditCancelBtn.textContent = t("cancel");
    if (modeEditDoneBtn) modeEditDoneBtn.textContent = t("done");
    if (modeEditCloseBtn) {
      modeEditCloseBtn.title = t("close");
      modeEditCloseBtn.setAttribute("aria-label", t("close"));
    }
  }

  export function openModeEditModal(index, source) {
    if (!modeEditModal) {
      return;
    }
    applyModeEditModalStrings();
    modeEditSource = source || "settings";
    modeEditIndex = Number.isInteger(index) ? index : -1;
    const existing =
      modeEditIndex >= 0 ? settingsModes[modeEditIndex] : null;
    if (modeEditTitle) {
      modeEditTitle.textContent = existing ? t("mode") : t("newMode");
    }
    if (modeEditLabel) {
      modeEditLabel.value = existing ? existing.label || "" : "";
    }
    if (modeEditDescription) {
      modeEditDescription.value = existing ? existing.description || "" : "";
    }
    if (modeEditTools) {
      modeEditTools.value =
        existing && existing.tools === "readonly" ? "readonly" : "agent";
    }
    if (modeEditPrompt) {
      modeEditPrompt.value = existing ? existing.prompt || "" : "";
    }
    setModeEditColor(existing?.color || "");
    modeEditModal.hidden = false;
    if (modeEditLabel) {
      modeEditLabel.focus();
    }
  }

  export function commitModeEdit() {
    const label = modeEditLabel ? modeEditLabel.value.trim() : "";
    if (!label) {
      showCopyToast(t("enterModeName"));
      return;
    }
    const description = modeEditDescription
      ? modeEditDescription.value.trim()
      : "";
    const tools =
      modeEditTools && modeEditTools.value === "readonly"
        ? "readonly"
        : "agent";
    const prompt = modeEditPrompt ? modeEditPrompt.value.trim() : "";
    const color = getModeEditColor();
    const existing =
      modeEditIndex >= 0 ? settingsModes[modeEditIndex] : null;
    let id = existing && existing.id ? existing.id : slugifyModeId(label);
    const isBuiltin =
      Boolean(existing?.builtin) || ["agent", "plan", "ask"].includes(id);
    if (!existing) {
      const taken = new Set(settingsModes.map((m) => m.id));
      const base = id;
      let n = 2;
      while (taken.has(id) || ["agent", "plan", "ask"].includes(id)) {
        id = `${base}-${n}`;
        n += 1;
      }
    }
    const next = {
      id,
      label,
      description,
      tools,
      prompt,
      color,
      enabled: true,
      builtin: isBuiltin,
      overridden: true,
      placeholder:
        existing?.placeholder ||
        (tools === "readonly"
          ? `${label}... (@ for file)`
          : `Task (${label})... (@ for file)`),
    };
    if (existing && modeEditIndex >= 0) {
      settingsModes[modeEditIndex] = next;
    } else {
      settingsModes.push(next);
    }
    panelState.chatModes = settingsModes.filter((m) => m.enabled !== false);
    syncModeAccentStyles();
    renderSettingsModes();
    if (typeof renderModeMenu === "function") {
      renderModeMenu();
    }
    closeModeEditModal();
    persistModesNow();
    if (modeEditSource === "composer" && typeof setAgentMode === "function") {
      setAgentMode(id, { focus: true });
    } else if (typeof setAgentMode === "function" && panelState.agentMode === id) {
      setAgentMode(id, { close: false, notify: false });
    }
  }
  /**
   * Load-time side effects of 13-settings-persist-modes.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init13SettingsPersistModes() {
  hostResolvedUiLang = UI_LANG;
  DEFAULT_CHAT_MODES = [
    {
      id: "agent",
      label: t("agent"),
      description: UI_LANG === "ru" ? "Читает и правит код" : "Reads and edits code",
      tools: "agent",
      builtin: true,
      placeholder: t("taskPlaceholder"),
    },
    {
      id: "plan",
      label: t("plan"),
      description: UI_LANG === "ru" ? "Только план, без правок" : "Plan only, no edits",
      tools: "readonly",
      builtin: true,
      placeholder:
        UI_LANG === "ru"
          ? "Опишите задачу — агент составит план без правок… (@ — файл)"
          : "Describe the task — the agent will draft a plan without edits... (@ for file)",
    },
    {
      id: "ask",
      label: t("ask"),
      description: UI_LANG === "ru" ? "Ответы и объяснения" : "Answers and explanations",
      tools: "readonly",
      builtin: true,
      placeholder:
        UI_LANG === "ru"
          ? "Спросите про код или задачу… (@ — файл)"
          : "Ask about code or a task... (@ for file)",
    },
    {
      id: "auto",
      label: t("auto"),
      description:
        UI_LANG === "ru"
          ? "Сам выбирает Агент/План/Спросить под запрос"
          : "Picks Agent/Plan/Ask per request",
      tools: "agent",
      builtin: true,
      placeholder:
        UI_LANG === "ru"
          ? "Напишите что угодно — режим подберётся сам… (@ — файл)"
          : "Type anything — the mode is picked per request... (@ for file)",
    },
  ];

  if (!panelState.chatModes.length) {
    panelState.chatModes = DEFAULT_CHAT_MODES.slice();
  }
  if (!settingsModes.length) {
    settingsModes = DEFAULT_CHAT_MODES.map((m) => ({ ...m }));
  }  }

