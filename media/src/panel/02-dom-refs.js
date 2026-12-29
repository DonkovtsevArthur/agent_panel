  import { panelState } from "./lib/panel-state.js";
  import { state, t } from "./01-bootstrap-i18n.js";
  export const messagesEl = document.getElementById("messages");
  export const promptEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById("prompt"));
  export const sendBtn = document.getElementById("sendBtn");
  export const composerPlusEl = document.getElementById("composerPlus");
  export const composerPlusBtn = document.getElementById("composerPlusBtn");
  export const composerPlusMenu = document.getElementById("composerPlusMenu");
  export const modePicker = document.getElementById("modePicker");
  export const modeTrigger = document.getElementById("modeTrigger");
  export const modeLabel = document.getElementById("modeLabel");
  export const modeMenu = document.getElementById("modeMenu");
  export const reasonPicker = document.getElementById("reasonPicker");
  export const reasonTrigger = document.getElementById("reasonTrigger");
  export const reasonLabel = document.getElementById("reasonLabel");
  export const reasonMenu = document.getElementById("reasonMenu");
  export const attachPreviewEl = document.getElementById("attachPreview");
  export const selectionPreviewEl = document.getElementById("selectionPreview");
  export const mentionMenuEl = document.getElementById("mentionMenu");
  export const composerEl = document.getElementById("composer");
  export const composerWrapEl = document.getElementById("composerWrap");
  export const composerScmActionsEl = document.getElementById("composerScmActions");
  export const composerPlanActionsEl = document.getElementById("composerPlanActions");
  export const composerDropHintEl = document.getElementById("composerDropHint");
  export const messageQueueEl = document.getElementById("messageQueue");
  /**
   * Anchor for cards docked above the composer (todo/spec plan docks,
   * ask-question card, risk notice): the git branch row is pinned directly
   * above the composer, so docked cards go before it and stay above it.
   * @returns {Element | null}
   */
  export function composerDockAnchor() {
    if (!composerEl || !composerEl.parentNode) {
      return null;
    }
    const branchRow = document.getElementById("chatGitBranch");
    return branchRow && branchRow.parentNode === composerEl.parentNode
      ? branchRow
      : composerEl;
  }
  export const modelPicker = document.getElementById("modelPicker");
  export const modelTrigger = document.getElementById("modelTrigger");
  export const modelLabel = document.getElementById("modelLabel");
  export const modelMenu = document.getElementById("modelMenu");

  export const workspaceShell = document.getElementById("workspaceShell");
  export const agentsRailBackdrop = document.getElementById("agentsRailBackdrop");
  export const agentsScreen = document.getElementById("agentsScreen");
  export const archiveScreen = document.getElementById("archiveScreen");
  export const settingsScreen = document.getElementById("settingsScreen"), gitScreen = document.getElementById("gitScreen"), openGitBtn = document.getElementById("openGitBtn");
  export const chatScreen = document.getElementById("chatScreen");
  export const chatBranchesEl = document.getElementById("chatBranches");
  export const agentsListEl = document.getElementById("agentsList");
  export const archiveListEl = document.getElementById("archiveList");
  export const settingsProvidersList = document.getElementById("settingsProvidersPane");
  export const settingsModelsList = document.getElementById("settingsModelsPane");
  export const newAgentBtn = document.getElementById("newAgentBtn");
  export const chatNewAgentBtn = document.getElementById("chatNewAgentBtn");
  export const openArchiveBtn = document.getElementById("openArchiveBtn");
  export const openSettingsBtn = document.getElementById("openSettingsBtn");
  export const backFromArchiveBtn = document.getElementById("backFromArchiveBtn");
  export const deleteAllArchiveBtn = document.getElementById("deleteAllArchiveBtn");
  export const settingsSaveStatus = document.getElementById("settingsSaveStatus");
  export const addModelBtn = document.getElementById("addModelBtn");
  export const settingsModelsHint = document.getElementById("settingsModelsHint");
  export const settingsModelsJson = document.getElementById("settingsModelsJson");
  export const importModelsJsonBtn = document.getElementById("importModelsJsonBtn");
  export const exportModelsJsonBtn = document.getElementById("exportModelsJsonBtn");
  export const settingsJsonHint = document.getElementById("settingsJsonHint");
  export const modelEditApiPane = document.getElementById("modelEditApiPane");
  export const modelEditApiNote = document.getElementById("modelEditApiNote");
  export const modelEditApiFetchBtn = document.getElementById("modelEditApiFetchBtn");
  export const modelEditApiSelectNewBtn = document.getElementById(
    "modelEditApiSelectNewBtn"
  );
  export const modelEditApiStatus = document.getElementById("modelEditApiStatus");
  export const modelEditApiSearchWrap = document.getElementById(
    "modelEditApiSearchWrap"
  );
  export const modelEditApiSearchLabel = document.getElementById(
    "modelEditApiSearchLabel"
  );
  export const modelEditApiSearch = document.getElementById("modelEditApiSearch");
  export const modelEditApiList = document.getElementById("modelEditApiList");
  export const fetchModelsModal = document.getElementById("fetchModelsModal");
  export const fetchModelsTitle = document.getElementById("fetchModelsTitle");
  export const fetchModelsNote = document.getElementById("fetchModelsNote");
  export const fetchModelsStatus = document.getElementById("fetchModelsStatus");
  export const fetchModelsSearchWrap = document.getElementById("fetchModelsSearchWrap");
  export const fetchModelsSearchLabel = document.getElementById(
    "fetchModelsSearchLabel"
  );
  export const fetchModelsSearch = document.getElementById("fetchModelsSearch");
  export const fetchModelsSelectWrap = document.getElementById(
    "fetchModelsSelectWrap"
  );
  export const fetchModelsSelectNewBtn = document.getElementById(
    "fetchModelsSelectNewBtn"
  );
  export const fetchModelsList = document.getElementById("fetchModelsList");
  export const fetchModelsCloseBtn = document.getElementById("fetchModelsCloseBtn");
  export const fetchModelsCancelBtn = document.getElementById("fetchModelsCancelBtn");
  export const fetchModelsAddBtn = document.getElementById("fetchModelsAddBtn");
  export const modelEditModal = document.getElementById("modelEditModal");
  export const modelEditTitle = document.getElementById("modelEditTitle");
  export const modelEditTabs = document.getElementById("modelEditTabs");
  export const modelEditManualPane = document.getElementById("modelEditManualPane");
  export const modelEditJsonPane = document.getElementById("modelEditJsonPane");
  export const modelEditId = document.getElementById("modelEditId");
  export const modelEditLabel = document.getElementById("modelEditLabel");
  export const modelEditContext = document.getElementById("modelEditContext");
  export const modelEditOutput = document.getElementById("modelEditOutput");
  export const modelEditVision = document.getElementById("modelEditVision");
  export const modelEditProvider = document.getElementById("modelEditProvider");
  export const modelEditNewProvider = document.getElementById("modelEditNewProvider");
  export const modelEditNewProviderId = document.getElementById(
    "modelEditNewProviderId"
  );
  export const modelEditNewProviderName = document.getElementById(
    "modelEditNewProviderName"
  );
  export const modelEditNewProviderUrl = document.getElementById(
    "modelEditNewProviderUrl"
  );
  export const modelEditNewProviderKey = document.getElementById(
    "modelEditNewProviderKey"
  );
  export const NEW_PROVIDER_VALUE = "__new__";
  export const modelEditCloseBtn = document.getElementById("modelEditCloseBtn");
  export const modelEditCancelBtn = document.getElementById("modelEditCancelBtn");
  export const modelEditDoneBtn = document.getElementById("modelEditDoneBtn");
  export const settingsProvidersHint = document.getElementById("settingsProvidersHint");
  export const addProviderBtn = document.getElementById("addProviderBtn");
  export const providerEditModal = document.getElementById("providerEditModal");
  export const providerEditTitle = document.getElementById("providerEditTitle");
  export const providerEditId = document.getElementById("providerEditId");
  export const providerEditName = document.getElementById("providerEditName");
  export const providerEditBaseUrl = document.getElementById("providerEditBaseUrl");
  export const providerEditStatusUrl = document.getElementById("providerEditStatusUrl");
  export const providerEditApiKey = document.getElementById("providerEditApiKey");
  export const providerEditProtocol = document.getElementById("providerEditProtocol");
  export const providerEditPromptCache = document.getElementById("providerEditPromptCache");
  export const providerEditCloseBtn = document.getElementById("providerEditCloseBtn");
  export const providerEditCancelBtn = document.getElementById("providerEditCancelBtn");
  export const providerEditDoneBtn = document.getElementById("providerEditDoneBtn");
  export const toggleAgentsRailBtn = document.getElementById("toggleAgentsRailBtn");
  export const chatWorkspaceIconEl = document.getElementById("chatWorkspaceIcon");
  export const chatWorkspaceNameEl = document.getElementById("chatWorkspaceName");
  export const chatWorkspaceSepEl = document.getElementById("chatWorkspaceSep");
  export const chatAgentNameEl = document.getElementById("chatAgentName");
  export const chatTitleEl = document.getElementById("chatTitle");
  export const openChatSearchBtn = document.getElementById("openChatSearchBtn");
  export const chatSearchPanel = document.getElementById("chatSearchPanel");
  export const chatSearchInput = /** @type {HTMLInputElement | null} */ (document.getElementById("chatSearchInput"));
  export const closeChatSearchBtn = document.getElementById("closeChatSearchBtn");
  export const chatSearchResults = document.getElementById("chatSearchResults");
  export const contextRingEl = document.getElementById("contextRing");
  export const contextRingValueEl = contextRingEl
    ? contextRingEl.querySelector(".context-ring-value")
    : null;

  export const settingsLanguage = document.getElementById("settingsLanguage");
  export const settingsFontSize = document.getElementById("settingsFontSize");
  const settingsFontSizeValue = document.getElementById("settingsFontSizeValue");
  const FONT_SIZE_MIN = 11;
  const FONT_SIZE_MAX = 20;
  export const FONT_SIZE_DEFAULT = 13;

  export function clampUiFontSize(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return FONT_SIZE_DEFAULT;
    }
    return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)));
  }

  export function applyUiFontSize(value) {
    const px = clampUiFontSize(value);
    const fill =
      ((px - FONT_SIZE_MIN) / (FONT_SIZE_MAX - FONT_SIZE_MIN)) * 100;
    document.documentElement.style.setProperty("--harbor-font-size", px + "px");
    if (settingsFontSize) {
      if (settingsFontSize.value !== String(px)) {
        settingsFontSize.value = String(px);
      }
      settingsFontSize.style.setProperty("--harbor-range-fill", fill + "%");
    }
    if (settingsFontSizeValue) {
      settingsFontSizeValue.textContent = t("fontSizeValue", px);
    }
    return px;
  }

  /** @type {HTMLSelectElement | null} */
  export const settingsAppearanceTheme = /** @type {HTMLSelectElement | null} */ (
    document.getElementById("settingsAppearanceTheme")
  );
  /** @type {HTMLSelectElement | null} */
  export const settingsAppearanceBrightness = /** @type {HTMLSelectElement | null} */ (
    document.getElementById("settingsAppearanceBrightness")
  );
  /** @type {HTMLSelectElement | null} */
  export const settingsAppearanceBackdrop = /** @type {HTMLSelectElement | null} */ (
    document.getElementById("settingsAppearanceBackdrop")
  );

  export const APPEARANCE_THEME_DEFAULT = "auto";
  export const APPEARANCE_BRIGHTNESS_DEFAULT = "soft";
  export const APPEARANCE_BACKDROP_DEFAULT = "aurora";

  /** @param {unknown} value */
  export function clampUiAppearanceTheme(value) {
    return value === "dark" || value === "light" ? value : APPEARANCE_THEME_DEFAULT;
  }

  /** @param {unknown} value */
  export function clampUiAppearanceBrightness(value) {
    return value === "mid" ? "mid" : APPEARANCE_BRIGHTNESS_DEFAULT;
  }

  /** @param {unknown} value */
  export function clampUiAppearanceBackdrop(value) {
    return value === "none" ? "none" : APPEARANCE_BACKDROP_DEFAULT;
  }

  /**
   * Apply the panel look: `data-harbor-theme` (auto | dark | light) drives the
   * palette override in panel.css, `data-harbor-brightness` (soft | mid) the
   * accent strength, `data-harbor-backdrop` (aurora | none) the glow + grid
   * wash behind the chat. Nullish args keep the current value (hosts may omit
   * the fields when they predate the setting).
   */
  export function applyUiAppearance(theme, brightness, backdrop) {
    const root = document.documentElement;
    const nextTheme = clampUiAppearanceTheme(
      theme == null ? root.getAttribute("data-harbor-theme") || APPEARANCE_THEME_DEFAULT : theme
    );
    const nextBrightness = clampUiAppearanceBrightness(
      brightness == null
        ? root.getAttribute("data-harbor-brightness") || APPEARANCE_BRIGHTNESS_DEFAULT
        : brightness
    );
    const nextBackdrop = clampUiAppearanceBackdrop(
      backdrop == null
        ? root.getAttribute("data-harbor-backdrop") || APPEARANCE_BACKDROP_DEFAULT
        : backdrop
    );
    root.setAttribute("data-harbor-theme", nextTheme);
    root.setAttribute("data-harbor-brightness", nextBrightness);
    root.setAttribute("data-harbor-backdrop", nextBackdrop);
    if (settingsAppearanceTheme && settingsAppearanceTheme.value !== nextTheme) {
      settingsAppearanceTheme.value = nextTheme;
    }
    if (
      settingsAppearanceBrightness &&
      settingsAppearanceBrightness.value !== nextBrightness
    ) {
      settingsAppearanceBrightness.value = nextBrightness;
    }
    if (
      settingsAppearanceBackdrop &&
      settingsAppearanceBackdrop.value !== nextBackdrop
    ) {
      settingsAppearanceBackdrop.value = nextBackdrop;
    }
    return { theme: nextTheme, brightness: nextBrightness, backdrop: nextBackdrop };
  }

  export const settingsRejectUnauthorized = document.getElementById(
    "settingsRejectUnauthorized"
  );
  export const settingsSoundNotificationsEnabled = document.getElementById(
    "settingsSoundNotificationsEnabled"
  );
  /** @type {HTMLSelectElement | null} */
  export const settingsSoundSuccess = /** @type {HTMLSelectElement | null} */ (
    document.getElementById("settingsSoundSuccess")
  );
  /** @type {HTMLSelectElement | null} */
  export const settingsSoundError = /** @type {HTMLSelectElement | null} */ (
    document.getElementById("settingsSoundError")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSoundSuccessPath = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSoundSuccessPath")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSoundErrorPath = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSoundErrorPath")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSoundVolume = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSoundVolume")
  );
  export const settingsSoundVolumeValue = document.getElementById(
    "settingsSoundVolumeValue"
  );
  export const settingsSoundQuietEnabled = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSoundQuietEnabled")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSoundQuietStart = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSoundQuietStart")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSoundQuietEnd = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSoundQuietEnd")
  );
  export const settingsSoundTestSuccess = document.getElementById(
    "settingsSoundTestSuccess"
  );
  export const settingsSoundTestError = document.getElementById(
    "settingsSoundTestError"
  );
  export const settingsSoundQuietRow = document.getElementById(
    "settingsSoundQuietRow"
  );
  export const SOUND_VOLUME_DEFAULT = 80;
  export function clampSoundVolume(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return SOUND_VOLUME_DEFAULT;
    }
    return Math.min(100, Math.max(0, Math.round(n)));
  }
  export function applySoundVolumeUi(value) {
    const volume = clampSoundVolume(value);
    if (settingsSoundVolume) {
      if (settingsSoundVolume.value !== String(volume)) {
        settingsSoundVolume.value = String(volume);
      }
      settingsSoundVolume.style.setProperty(
        "--harbor-range-fill",
        volume + "%"
      );
    }
    if (settingsSoundVolumeValue) {
      settingsSoundVolumeValue.textContent = t("soundVolumeValue", volume);
    }
    return volume;
  }
  export const settingsSubagentsEnabled = document.getElementById(
    "settingsSubagentsEnabled"
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSubagentsMaxConcurrent = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSubagentsMaxConcurrent")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSubagentsTimeoutMs = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSubagentsTimeoutMs")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSubagentsMaxResultChars = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSubagentsMaxResultChars")
  );
  /** @type {HTMLInputElement | null} */
  export const settingsSubagentsMaxDepth = /** @type {HTMLInputElement | null} */ (
    document.getElementById("settingsSubagentsMaxDepth")
  );
  export const settingsParallelToolCallsEnabled = document.getElementById(
    "settingsParallelToolCallsEnabled"
  );
  export const settingsAutoCompactEnabled = document.getElementById(
    "settingsAutoCompactEnabled"
  );
  export const settingsPromptSuggestionsEnabled = document.getElementById(
    "settingsPromptSuggestionsEnabled"
  );
  export const settingsToolsAutoApprove = document.getElementById(
    "settingsToolsAutoApprove"
  );
  export const settingsApprovalSelects = {
    reads: document.getElementById("settingsApprovalReads"),
    web: document.getElementById("settingsApprovalWeb"),
    edits: document.getElementById("settingsApprovalEdits"),
    commands: document.getElementById("settingsApprovalCommands"),
    mcp: document.getElementById("settingsApprovalMcp"),
    subagents: document.getElementById("settingsApprovalSubagents"),
    plan: document.getElementById("settingsApprovalPlan"),
  };
  export const settingsTurnContextFollowUps = document.getElementById(
    "settingsTurnContextFollowUps"
  );
  export const settingsCheckpointsEnabled = document.getElementById(
    "settingsCheckpointsEnabled"
  );
  export const settingsWorktreeEnabled = document.getElementById(
    "settingsWorktreeEnabled"
  );
  export const settingsWorktreeDirectory = document.getElementById(
    "settingsWorktreeDirectory"
  );
  export const settingsWorktreeBaseBranch = document.getElementById(
    "settingsWorktreeBaseBranch"
  );
  export const settingsWorktreeBranchPrefix = document.getElementById(
    "settingsWorktreeBranchPrefix"
  );
  export const settingsSelectionHintsEnabled = document.getElementById(
    "settingsSelectionHintsEnabled"
  );
  export const settingsSystemPrompt = document.getElementById("settingsSystemPrompt");
  export const settingsSystemPromptToggle = document.getElementById(
    "settingsSystemPromptToggle"
  );
  export const settingsSystemPromptCard = document.getElementById(
    "settingsSystemPromptCard"
  );
  export const settingsSystemPromptBody = document.getElementById(
    "settingsSystemPromptBody"
  );
  const settingsSystemPromptPreview = document.getElementById(
    "settingsSystemPromptPreview"
  );

  export function updateSystemPromptPreview() {
    if (!settingsSystemPromptPreview) {
      return;
    }
    const raw = String(settingsSystemPrompt?.value || "")
      .replace(/\s+/g, " ")
      .trim();
    settingsSystemPromptPreview.textContent = raw || t("systemPromptEmpty");
  }

  export const settingsCommitScope = document.getElementById("settingsCommitScope");
  export const settingsCommitLanguage = document.getElementById(
    "settingsCommitLanguage"
  );
  export const settingsCommitModelList = document.getElementById("settingsCommitModelList");
  export const settingsVisionModelList = document.getElementById("settingsVisionModelList");
  export const settingsVisionRoutingTitle = document.getElementById("settingsVisionRoutingTitle");
  export const settingsVisionRoutingNote = document.getElementById("settingsVisionRoutingNote");
  export const settingsVisionModelsLabel = document.getElementById("settingsVisionModelsLabel");
  export const settingsCommitPrompt = document.getElementById("settingsCommitPrompt");
  export const settingsCommitPromptToggle = document.getElementById(
    "settingsCommitPromptToggle"
  );
  export const settingsCommitPromptCard = document.getElementById(
    "settingsCommitPromptCard"
  );
  export const settingsCommitPromptBody = document.getElementById(
    "settingsCommitPromptBody"
  );
  const settingsCommitPromptPreview = document.getElementById(
    "settingsCommitPromptPreview"
  );
  export const settingsCommitNote = document.getElementById("settingsCommitNote");
  export const settingsCommitScopeLabel = document.getElementById(
    "settingsCommitScopeLabel"
  );
  export const settingsCommitLanguageLabel = document.getElementById(
    "settingsCommitLanguageLabel"
  );
  export const settingsCommitModelsLabel = document.getElementById(
    "settingsCommitModelsLabel"
  );
  export const settingsCommitPromptLabel = document.getElementById(
    "settingsCommitPromptLabel"
  );

  export function updateCommitPromptPreview() {
    if (!settingsCommitPromptPreview) {
      return;
    }
    const raw = String(settingsCommitPrompt?.value || "")
      .replace(/\s+/g, " ")
      .trim();
    settingsCommitPromptPreview.textContent = raw || t("commitPromptEmpty");
  }

  export function updateCommitScopeWorkspaceOption() {
    if (!settingsCommitScope) {
      return;
    }
    const workspaceOpt = settingsCommitScope.querySelector(
      'option[value="workspace"]'
    );
    if (workspaceOpt) {
      workspaceOpt.textContent = t(
        "commitScopeWorkspaceNamed",
        panelState.settingsWorkspaceName
      );
    }
  }

  /** Project name in the chat header: folder icon + name + "/" before the chat title. */
  export function renderChatWorkspaceLabel() {
    const name = String(panelState.settingsWorkspaceName || "").trim();
    const visible = name.length > 0;
    if (chatWorkspaceIconEl) {
      chatWorkspaceIconEl.hidden = !visible;
    }
    if (chatWorkspaceNameEl) {
      chatWorkspaceNameEl.hidden = !visible;
      chatWorkspaceNameEl.textContent = name;
      chatWorkspaceNameEl.title = name;
    }
    if (chatWorkspaceSepEl) {
      chatWorkspaceSepEl.hidden = !visible;
    }
  }
  export const settingsMcpNote = document.getElementById("settingsMcpNote");
  export const openMcpServersBtn = document.getElementById("openMcpServersBtn");
  export const mcpScreen = document.getElementById("mcpScreen");
  export const backFromMcpBtn = document.getElementById("backFromMcpBtn");
  export const mcpSearchInput = document.getElementById("mcpSearchInput");
  export const mcpAddBtn = document.getElementById("mcpAddBtn");
  export const mcpPresetsLabel = document.getElementById("mcpPresetsLabel");
  export const mcpPresetsNote = document.getElementById("mcpPresetsNote");
  export const mcpPresetPlaywright = document.getElementById("mcpPresetPlaywright");
  export const mcpPresetGithub = document.getElementById("mcpPresetGithub");
  export const mcpPresetJira = document.getElementById("mcpPresetJira");
  export const mcpPresetConfluence = document.getElementById("mcpPresetConfluence");
  export const mcpPresetChromeDevtools = document.getElementById(
    "mcpPresetChromeDevtools"
  );
  export const mcpConfiguredTitle = document.getElementById("mcpConfiguredTitle");
  export const mcpConfiguredCount = document.getElementById("mcpConfiguredCount");
  export const mcpServersList = document.getElementById("mcpServersList");
  export const mcpEmpty = document.getElementById("mcpEmpty");
  export const mcpEditModal = document.getElementById("mcpEditModal");
  export const mcpEditTitle = document.getElementById("mcpEditTitle");
  export const mcpEditCloseBtn = document.getElementById("mcpEditCloseBtn");
  export const mcpEditNote = document.getElementById("mcpEditNote");
  const mcpEditStatus = document.getElementById("mcpEditStatus");
  export const mcpCustomEditModal = document.getElementById("mcpCustomEditModal");
  export const mcpCustomEditTitle = document.getElementById("mcpCustomEditTitle");
  export const mcpCustomEditCloseBtn = document.getElementById(
    "mcpCustomEditCloseBtn"
  );
  export const mcpCustomEditCancelBtn = document.getElementById(
    "mcpCustomEditCancelBtn"
  );
  export const mcpCustomEditSaveBtn = document.getElementById("mcpCustomEditSaveBtn");
  export const mcpCustomEditId = document.getElementById("mcpCustomEditId");
  export const mcpCustomName = document.getElementById("mcpCustomName");
  export const mcpCustomTransport = document.getElementById("mcpCustomTransport");
  export const mcpCustomStdioFields = document.getElementById("mcpCustomStdioFields");
  export const mcpCustomHttpFields = document.getElementById("mcpCustomHttpFields");
  export const mcpCustomCommand = document.getElementById("mcpCustomCommand");
  export const mcpCustomArgs = document.getElementById("mcpCustomArgs");
  export const mcpCustomEnv = document.getElementById("mcpCustomEnv");
  export const mcpCustomCwd = document.getElementById("mcpCustomCwd");
  export const mcpCustomUrl = document.getElementById("mcpCustomUrl");
  export const mcpCustomToken = document.getElementById("mcpCustomToken");
  export const mcpCustomJiraFields = document.getElementById("mcpCustomJiraFields");
  export const mcpCustomJiraUrl = document.getElementById("mcpCustomJiraUrl");
  export const mcpCustomJiraUrlLabel = document.getElementById("mcpCustomJiraUrlLabel");
  export const mcpCustomJiraAdvancedBtn = document.getElementById(
    "mcpCustomJiraAdvancedBtn"
  );
  export const mcpCustomTransportRow = document.getElementById("mcpCustomTransportRow");
  export const mcpCustomJiraToken = document.getElementById("mcpCustomJiraToken");
  export const mcpCustomJiraTokenLabel = document.getElementById(
    "mcpCustomJiraTokenLabel"
  );
  export const mcpCustomNameLabel = document.getElementById("mcpCustomNameLabel");
  export const mcpCustomTransportLabel = document.getElementById(
    "mcpCustomTransportLabel"
  );
  export const mcpCustomCommandLabel = document.getElementById(
    "mcpCustomCommandLabel"
  );
  export const mcpCustomArgsLabel = document.getElementById("mcpCustomArgsLabel");
  export const mcpCustomEnvLabel = document.getElementById("mcpCustomEnvLabel");
  export const mcpCustomCwdLabel = document.getElementById("mcpCustomCwdLabel");
  export const mcpCustomUrlLabel = document.getElementById("mcpCustomUrlLabel");
  export const mcpCustomTokenLabel = document.getElementById("mcpCustomTokenLabel");
  export const skillsRefreshBtn = document.getElementById("skillsRefreshBtn");
  export const skillsFoldersList = document.getElementById("skillsFoldersList");
  /** User slash commands from .harbor/commands/*.md (host-side). */
  export const settingsFigmaStatus = mcpEditStatus;
  export const settingsFigmaConnectBtn = document.getElementById(
    "settingsFigmaConnectBtn"
  );
  export const settingsFigmaDisconnectBtn = document.getElementById(
    "settingsFigmaDisconnectBtn"
  );
  export const settingsFigmaPatBlock = document.getElementById(
    "settingsFigmaPatBlock"
  );
  export const settingsFigmaPatNote = document.getElementById("settingsFigmaPatNote");
  export const settingsFigmaPatLabel = document.getElementById(
    "settingsFigmaPatLabel"
  );
  export const settingsFigmaPat = document.getElementById("settingsFigmaPat");
  export const settingsFigmaPatConnectBtn = document.getElementById(
    "settingsFigmaPatConnectBtn"
  );
  export const settingsFigmaPatHelpBtn = document.getElementById(
    "settingsFigmaPatHelpBtn"
  );
  export const settingsModesList = document.getElementById("settingsModesList");
  export const addModeBtn = document.getElementById("addModeBtn");
  export const modeEditModal = document.getElementById("modeEditModal");
  export const modeEditTitle = document.getElementById("modeEditTitle");
  export const modeEditLabel = document.getElementById("modeEditLabel");
  export const modeEditDescription = document.getElementById("modeEditDescription");
  export const modeEditTools = document.getElementById("modeEditTools");
  export const modeEditPrompt = document.getElementById("modeEditPrompt");
  export const modeEditColor = document.getElementById("modeEditColor");
  export const modeEditColorRow = document.getElementById("modeEditColorRow");
  export const modeEditCloseBtn = document.getElementById("modeEditCloseBtn");
  export const modeEditCancelBtn = document.getElementById("modeEditCancelBtn");
  export const modeEditDoneBtn = document.getElementById("modeEditDoneBtn");
  /** Ghost-text next-message guesses from the host, one per chat: chatId → text. */
  export const promptSuggestions = new Map();
  /** Chats already asked for a fresh suggestion; reset when the chat runs again. */
  export const promptSuggestionRequested = new Set();
  /** @type {Record<string, { providerId?: string, providerName?: string, state?: string, message?: string }>} */
  export let providerConnById = {};
  /**
   * Load-time side effects of 02-dom-refs.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init02DomRefs() {

  /** Latest proposed_plan markdown for the composer Build tag. */
  /** Avoid re-opening the same plan markdown repeatedly. */
  panelState.lastOpenedPlanKey = "";

  panelState.agentsRailOpen = Boolean(state.agentsRailOpen);
  panelState.mcpServersCache = [];
  panelState.skillsCache = { enabled: true, directories: [], skills: [] };
  panelState.figmaStatus = { state: "disconnected", enabled: true };
  panelState.mcpSearchQuery = "";

  panelState.activeChatId = "";
  /** Mode placeholder shown when no suggestion is active. */
  panelState.promptBasePlaceholder = "";
  panelState.promptSuggestionsEnabled = true;
  panelState.settingsModels = [];
  /** Selected provider key in the models catalog: provider id or "__orphans__". */
  panelState.selectedSettingsProviderKey = "";
  panelState.settingsDefaultModelId = "";
  panelState.settingsLanguageValue = "auto";
  panelState.settingsWorkspaceName = "";  }

  /** Last known commit-message model selection (survives list rebuild / empty DOM). */
  /** Last known preferred vision model selection. */
  // Cumulative billing totals for the active chat (from runtime usage events).
  // Shown in the context ring tooltip so users can see what a chat actually
  // consumed — including prompt-cache hits — without leaving the product.
  // Last model request of the active chat: full input + the part served from
  // the prompt cache (per-call, not cumulative). Shown as its own tooltip line.
