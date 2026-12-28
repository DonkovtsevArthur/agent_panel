  import { panelState } from "./lib/panel-state.js";
  import { localizeStaticUi } from "./04-i18n-apply.js";
  import { forceHarborUiRepaint } from "./06-jetbrains-polyfills.js";
  import { hostResolvedUiLang } from "./13-settings-persist-modes.js";
  import { applySelectedMode, selectedTddMode, setTddMode, updateReasonPickerVisibility } from "./18-pickers-and-send.js";
  import { ruPlural } from "./lib/i18n-plural.js";
  /**
   * Host bridge: JetBrains JCEF injects `globalThis.__harborHost`.
   * VS Code webview falls back to acquireVsCodeApi() — zero behavior change.
   * @type {{ postMessage: (msg: unknown) => void, getState: () => any, setState: (s: any) => void }}
   */
  export const host =
    (typeof globalThis !== "undefined" && globalThis.__harborHost) ||
    acquireVsCodeApi();

  /** Crypto-random base36 token — ids must not come from Math.random (CWE-338). */
  export function cryptoToken(len) {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(36).padStart(2, "0");
    }
    return out.slice(0, len);
  }

  export const state = host.getState() || {
    selectedModel: null,
    draftPrompt: "",
    draftPromptByChat: {},
    modelByChat: {},
    modeByChat: {},
    reasonByChat: {},
    tddByChat: {},
    agentsRailOpen: false,
  };
  export let UI_LANG = document.documentElement.lang.startsWith("ru") ? "ru" : "en";
  /** Host-resolved language for setting `auto` (IDE / VS Code display language). */
  export const UI_SURFACE =
    document.documentElement.getAttribute("data-surface") === "settings"
      ? "settings"
      : "panel";
  const UI_STRINGS = {
    en: {
      agents: "Agents",
      settings: "Settings",
      archive: "Archive",
      newAgent: "New Agent",
      backToAgents: "Back to agents",
      showAgentsList: "Show agents",
      hideAgentsList: "Hide agents",
      showLeftPanel: "Show left panel",
      hideLeftPanel: "Hide left panel",
      closeSettings: "Close settings",
      toggleFullscreen: "Full window",
      exitFullscreen: "Exit full window",
      saved: "Saved",
      saveFailed: "Save failed",
      providers: "Providers",
      providersNote:
        "Base URL and API key for each OpenAI-compatible API. Select a provider to see its models.",
      pluginBadge: "Plugin",
      pluginManagedNote: (name) =>
        name
          ? `Provided by the \"${name}\" plugin — change it in Settings → Plugins`
          : "Provided by a plugin — change it in Settings → Plugins",
      addProvider: "+ Provider",
      models: "Models",
      modelsProviders: "Models & providers",
      defaultModel: "Default model",
      addModel: "+ Model",
      newProviderOption: "+ New provider…",
      providerIdLabel: "Provider ID",
      providerNameLabel: "Provider name",
      otherProvider: "Other",
      noProvidersOrModels: "No providers yet — add a provider or a model.",
      selectProviderToSeeModels: "Select a provider to see its models.",
      noModelsForProvider: "No models for this provider yet.",
      deleteAllModels: "Delete all models of this provider",
      deleteAllModelsConfirm: (n) => `Delete all ${n} models?`,
      baseUrl: "Base URL",
      statusUrl: "Status URL",
      statusUrlHint: "Empty = Base URL + /models",
      apiKey: "API Key",
      modes: "Modes",
      modesNote:
        "Agent, Plan, and Ask are built in and can also be edited. Custom modes can be added and removed.",
      addModeShort: "+ Mode",
      languageSection: "Language",
      pluginUiLanguage: "Plugin UI language",
      languageAuto: "Auto (follow VS Code)",
      languageEn: "English",
      languageRu: "Русский",
      appearanceSection: "Appearance",
      appearanceNote: "Chat text and composer size in the panel.",
      fontSize: "Font size",
      fontSizeHint: "Applies to messages and the input field.",
      fontSizeValue: (n) => `${n} px`,
      fontSizePreview: "The agent will reply at this size.",
      tls: "TLS",
      validateTls: "Validate TLS certificate",
      supportsVision: "Supports images (vision)",
      agentBehavior: "Agent behavior",
      advancedSettings: "Advanced",
      commitMessages: "Commit messages",
      commitMessagesNote: "Generate SCM commit messages from the diff. Pick at least one model below.",
      commitGeneration: "Generation",
      commitStorage: "Save location",
      commitScope: "Apply to",
      commitScopeGlobal: "All workspaces",
      commitScopeWorkspace: "This workspace",
      commitScopeWorkspaceNamed: (name) =>
        name ? `This workspace (${name})` : "This workspace",
      commitScopeHint: "Where these settings are saved.",
      commitLanguage: "Language",
      commitLanguageAuto: "Auto (follow UI language)",
      commitModel: "Model",
      commitModels: "Models",
      commitModelEmpty: "Auto (light model)",
      visionRoutingTitle: "Images (vision)",
      visionRoutingNote:
        "Preferred models that describe screenshots when the chat model is text-only or weak at vision (flash / mini). First enabled match wins.",
      visionModels: "Preferred vision models",
      commitPrompt: "Prompt / rule",
      commitPromptEmpty: "Empty — project rules, then the built-in default.",
      commitPromptPlaceholder:
        "Optional. Example: write short English commit messages focused on why.",
      figma: "Figma",
      mcpServers: "MCP Servers",
      mcpServersNote: "Manage MCP connections used by Harbor Agents (Figma and more).",
      skillsSection: "Skills",
      skillsNote:
        "Skills are SKILL.md packs that load when relevant. Put them in the project or global folders listed below.",
      skillsEnabled: "Enable skills",
      skillsRefresh: "Refresh",
      skillsAddFolder: "Add folder",
      skillsOpenHarbor: "Open workspace folder",
      skillsOpenGlobal: "Open global folder",
      skillsListTitle: "Installed skills",
      skillsFoldersTitle: "Where Harbor looks",
      skillsFoldersDisabledHint: "A disabled folder is not sent to the model.",
      skillsEmpty: "",
      skillsSourceWorkspace: "This workspace",
      skillsSourceGlobal: "All workspaces",
      skillsSourceExtra: "Extra folder",
      skillsOpen: "Open",
      skillsRemoveFolder: "Remove",
      skillsBuiltinFolder: "Built-in",
      pluginsSection: "Plugins",
      pluginsNote:
        "Plugins extend Harbor with skills, slash commands, rules and MCP servers. Write your own: a folder with harbor-plugin.json plus markdown. Install from a local folder, git repo, tarball or npm package.",
      pluginsInstall: "Install",
      pluginsRefresh: "Refresh",
      pluginsInstallPlaceholder: "Local folder, git URL, .tgz or npm package",
      pluginsScopeGlobal: "All workspaces",
      pluginsScopeWorkspace: "This workspace",
      pluginsWorkspaceOptIn:
        "Off until you turn it on — its hooks and tools run without approval",
      pluginsEmpty: "No plugins installed.",
      pluginsStateHint:
        "A disabled plugin contributes nothing. On/off state is shared between VS Code and WebStorm.",
      pluginsUninstall: "Remove",
      pluginsOpen: "Open folder",
      pluginsSettings: "Plugin settings",
      pluginsSave: "Save",
      pluginsProblems: "Problems",
      pluginsInstalled: (name, path) =>
        `Plugin "${name}" installed${path ? ` → ${path}` : ""}`,
      pluginsUpdated: (name, path) =>
        `Plugin "${name}" updated${path ? ` → ${path}` : ""}`,
      pluginsInstallFailed: (error) =>
        `Plugin install failed${error ? `: ${error}` : ""}`,
      pluginsLabelSkills: "skills",
      pluginsLabelCommands: "commands",
      pluginsLabelRules: "rules",
      pluginsLabelMcp: "MCP servers",
      mcpServersOpen: "Open connection list",
      mcpSubtitle: "Manage MCP server configurations used by Harbor Agents.",
      mcpSearchPlaceholder: "Search MCP servers...",
      mcpConfigured: "Configured MCP servers",
      mcpConfiguredCount: (n) => (n === 1 ? "1 item" : `${n} items`),
      mcpEmpty: "No MCP servers yet.",
      mcpBadgeUser: "User",
      mcpBadgeTools: (n) => `${n} tools`,
      mcpEditNote:
        "Connect Figma via browser OAuth. Personal Access Token is an optional fallback.",
      mcpCustomTitleNew: "Add MCP server",
      mcpCustomTitleEdit: "Edit MCP server",
      mcpCustomName: "Name",
      mcpCustomTransport: "Transport",
      mcpCustomCommand: "Command",
      mcpCustomArgs: "Args",
      mcpCustomEnv: "Env (KEY=value per line)",
      mcpCustomCwd: "Working directory (optional)",
      mcpCustomUrl: "URL",
      mcpCustomToken: "Bearer token (optional)",
      mcpJiraTokenLabel: "Jira Personal Access Token",
      mcpJiraUrlLabel: "Jira URL",
      mcpConfluenceUrlLabel: "Confluence URL",
      mcpConfluenceTokenLabel: "Confluence Personal Access Token",
      mcpConfluenceUrlRequired: "Enter the Confluence URL.",
      mcpConfluenceTokenRequired: "Paste the Confluence Personal Access Token.",
      mcpConfluenceTokenEmpty: "Paste the PAT (Confluence profile → Personal Access Tokens)",
      mcpPresetConfluence: "Confluence",
      mcpPresetConfluenceNote:
        "Enter the Confluence URL and a Personal Access Token — Harbor connects to Confluence itself (built-in tools: search, read pages as Markdown, create / update pages, comments, labels; nothing to install), trusts the corporate certificate and finds the internal address via the VPN. After a successful check it writes a Confluence section to AGENTS.md and token-free MCP configs for other agent tools.",
      mcpJiraAdvancedShow: "Advanced settings",
      mcpJiraAdvancedHide: "Hide advanced settings",
      mcpJiraUrlRequired: "Enter the Jira URL.",
      mcpJiraTokenRequired: "Paste the Jira Personal Access Token.",
      mcpJiraTokenSaved: "Saved — leave empty to keep, paste a new one to replace",
      mcpJiraTokenEmpty: "Paste the PAT (Jira profile → Personal Access Tokens)",
      mcpCustomSave: "Save & Connect",
      mcpNameRequired: "Enter a server name.",
      mcpCommandRequired: "Enter a command for stdio.",
      mcpUrlRequired: "Enter a URL for HTTP.",
      mcpPresetsLabel: "Quick add",
      mcpPresetPlaywright: "Playwright",
      mcpPresetGithub: "GitHub",
      mcpPresetJira: "Jira",
      mcpPresetChromeDevtools: "Chrome DevTools",
      mcpPresetJiraNote:
        "Enter the Jira URL and a Personal Access Token — Harbor connects to Jira itself (built-in tools, nothing to install), trusts the corporate certificate and finds the internal address via the VPN. After a successful check it writes a Jira section to AGENTS.md and token-free MCP configs for other agent tools.",
      mcpPresetPlaywrightNote:
        "Browser via Playwright MCP (navigate, snapshot, click). Needs Node.js / npx. To drive your own Chrome/Edge with its logins, install the “Playwright Extension” and replace --headless with --extension.",
      mcpPresetChromeDevtoolsNote:
        "Chrome DevTools MCP: console, network, performance, screenshots, clicks. Needs Node.js / npx. To attach to your open Chrome (144+), enable chrome://inspect/#remote-debugging and add --autoConnect.",
      mcpPresetGithubNote:
        "GitHub remote MCP. Paste a Personal Access Token into Bearer token, then Save & Connect.",
      mcpPresetAlready: (name) => `«${name}» is already in the list — open settings on the card to edit.`,
      mcpEnable: "Enable",
      mcpReconnect: "Reconnect",
      figmaEnable: "Enable Figma MCP",
      figmaStatusDisconnected: "Status: Disconnected",
      figmaStatusConnecting: "Status: Connecting…",
      figmaStatusConnected: (mode, n) =>
        `Status: Connected (${mode || "MCP"}${typeof n === "number" ? `, ${n} tools` : ""})`,
      figmaStatusError: (msg) =>
        msg ? `Status: Error — ${msg}` : "Status: Error",
      providerConnShortUnknown: "Unknown",
      providerConnShortConnecting: "Connecting…",
      providerConnShortConnected: "Connected",
      providerConnShortError: (msg) =>
        msg ? `Offline (${msg})` : "Offline",
      figmaConnect: "Connect Figma",
      figmaDisconnect: "Disconnect",
      figmaPatNote:
        "Optional fallback: create a token in Figma → Settings → Security → Personal access tokens, paste it here, then Connect with token.",
      figmaPatLabel: "Personal Access Token",
      figmaPatConnect: "Connect with token",
      figmaNeedsConnectToast:
        "Figma is not connected — open Settings → MCP Servers → Connect Figma",
      figmaOpenTokenHelp: "Open token settings",
      backToSettings: "Back to settings",
      systemPrompt: "System prompt",
      systemPromptEmpty: "Empty",
      agentExecution: "Execution",
      agentInterface: "Interface",
      soundNotifications: "Sound notifications",
      soundNotificationsNote: "Signal when the agent finishes a turn.",
      parallelAgents: "Parallel agents",
      parallelAgentsNote: "Child agents. In Plan and Ask they only read.",
      subagentsMaxConcurrentLabel: "Max parallel agents",
      subagentsTimeoutLabel: "Timeout per agent (ms, 0 = off)",
      subagentsMaxResultCharsLabel: "Result limit (chars)",
      subagentsMaxDepthLabel: "Max nesting depth",
      parallelToolCalls: "Parallel tool calls",
      parallelToolCallsNote:
        "Independent tools from one response run together.",
      autoCompact: "Auto compact",
      autoCompactNote: "Compress the chat at 75% of the model window.",
      promptSuggestions: "Prompt suggestions",
      promptSuggestionsNote:
        "Suggest your next message in the empty composer. Tab accepts.",
      toolsAutoApprove: "Auto-approve tools",
      toolsAutoApproveNote: "No prompt. Off — ask every time.",
      approvalReads: "Reads",
      approvalReadsNote: "read_files, search_codebase, skills",
      approvalWeb: "Web fetch",
      approvalWebNote: "fetch_web_content",
      approvalEdits: "Edits",
      approvalEditsNote: "editor, apply_patch",
      approvalCommands: "Commands",
      approvalCommandsNote: "run_commands (terminal)",
      approvalMcp: "MCP tools",
      approvalMcpNote: "Figma and custom MCP servers",
      approvalSubagents: "Subagents",
      approvalSubagentsNote: "spawn_agent",
      approvalPlan: "Plan tools",
      approvalPlanNote: "update_todo, inspect_images",
      approvalInherit: "Follow main",
      approvalAuto: "Always allow",
      approvalAsk: "Always ask",
      turnContext: "Turn context on follow-ups",
      turnContextNote:
        "IDE block re-sent with every follow-up turn. Slim keeps git + diagnostics + editor state.",
      turnContextFull: "Full",
      turnContextSlim: "Slim",
      turnContextNone: "None",
      checkpoints: "Workspace checkpoints",
      checkpointsNote:
        "Git snapshot at the start of a turn. The card rolls back files.",
      checkpointRestore: "Restore workspace files from this checkpoint?",
      checkpointCompare: "Compare checkpoint with workspace",
      todoPlanTitle: "Plan",
      todoPlanStepDone: "done",
      todoPlanStepInProgress: "in progress",
      todoPlanStepPending: "pending",
      specProgressTasks: "Tasks",
      specProgressDone: "Spec complete",
      specProgressIncomplete: "not finished",
      specProgressFailed: "spec error",
      specProgressOpenTask: "Open task in tasks.md",
      cancelledByUser: "Cancelled by user",
      selectionHints: "Selection hints",
      selectionHintsNote: "Action chip over selected code.",
      model: "Model",
      provider: "Provider",
      mode: "Mode",
      intelligence: "Intelligence",
      tddToggle: "TDD",
      tddToggleTitle:
        "TDD mode: red-green-refactor — tests first for behavior changes",
      reasonOff: "Off",
      reasonLow: "Low",
      reasonMedium: "Medium",
      reasonHigh: "High",
      reasonExtraHigh: "Extra high",
      close: "Close",
      cancel: "Cancel",
      done: "Done",
      search: "Search",
      searchChat: "Search chat",
      searchResults: "Search results",
      taskPlaceholder: "Task for the agent... (@ for file)",
      add: "Add",
      file: "File",
      send: "Send",
      stop: "Stop",
      queue: "Queue",
      queueSendNow: "Send now",
      queueRemove: "Remove from queue",
      queueFull: "Message queue is full (10).",
      queuePending: "Queued messages",
      runFailedSummary: "Error",
      runFailedTransport:
        "Model server error: API 500. Send the request again.",
      errorShowDetail: "Show full error",
      errorHideDetail: "Hide full error",
      contextUsage: "Context usage",
      chatWidthResize:
        "Drag to resize the chat column · double-click — reset width",
      contextPopTitle: "Context",
      contextPopUsed: (pct) => `Used: ${pct} %`,
      contextPopUsedBeforeCompact: (pct) => `Used: ${pct} % before auto compact`,
      contextPopBudget: (trigger, win) => `Auto compact at ${trigger} of the ${win} window`,
      contextBufferHint:
        "The part of the window above the auto-compact threshold: the chat never gets there — the runtime compacts the history at the threshold.",
      contextCatMessages: "Messages",
      contextCatSystemTools: "System tools",
      contextCatMcpTools: "MCP tools",
      contextCatSystemPrompt: "System prompt",
      contextCatSkills: "Skills",
      contextCatMemoryFiles: "Memory files",
      contextCatMcpInstructions: "MCP server instructions",
      contextCatAutocompactBuffer: "Autocompact buffer",
      contextCatFreeSpace: "Free space",
      contextCatMcpToolsDeferred: "MCP tools (deferred)",
      contextCatSystemToolsDeferred: "System tools (deferred)",
      contextDeferredHint:
        "Behind the <server>_read / _write dispatchers: not sent with requests, the full schema is loaded on demand.",
      contextListMcpTools: "MCP tools",
      contextListMemoryFiles: "Memory files",
      contextPopEmpty:
        "The breakdown appears after the next model request in this chat.",
      contextPopCalibrated:
        "Character-based estimate, scaled to the prompt tokens reported by the API.",
      contextPopEstimated:
        "Character-based estimate: the API did not report usage.",
      contextStatLastRequest: "Last request",
      contextStatCached: (total, cached, pct) => `${total} · cached ${cached} (${pct} %)`,
      contextStatChatTotal: "Chat total",
      contextStatIn: "in",
      contextStatOut: "out",
      contextStatCacheRead: "cache read",
      contextStatCacheWrite: "cache write",
      noModels: "No models",
      noModelsInSettings: "No models in settings",
      noFiles: "No files",
      searching: "Searching...",
      copied: "Copied",
      copy: "Copy",
      cut: "Cut",
      paste: "Paste",
      selectAll: "Select all",
      agent: "Agent",
      plan: "Plan",
      ask: "Ask",
      auto: "Auto",
      branch: "Branch",
      branchDefault: "Branch",
      regenerateLast: "Regenerate last answer",
      deleteBranch: "Delete branch",
      nothingFound: "Nothing found",
      you: "You",
      addProviderFirst: "Add a provider first",
      newProvider: "New Provider",
      gennadiyLogin: "Sign in",
      gennadiyLoginHint: "Corporate login via Keycloak (gennadiy auth login).",
      providerSignIn: "Sign in",
      providerSignInHint: "Sign in to this provider (plugin script).",
      providerSignInSso: "Sign in with SSO",
      providerSigningIn: "Signing in…",
      providerSignedInAs: (email) =>
        email ? `Signed in: ${email}` : "Signed in",
      providerSignInFailed: (message) =>
        message ? `Sign-in failed: ${message}` : "Sign-in failed",
      providerAuthRequired: "Sign-in required",
      providerTitle: "Provider",
      promptCacheLabel: "Prompt cache",
      promptCacheHint: "Emit Anthropic-style cache_control markers — on by default: cached prompt prefixes are cheaper and replies start faster. Turn off for strict OpenAI (it rejects the marker with 400).",
      protocolLabel: "Protocol",
      protocolHint: "Wire format the endpoint speaks. Use \"Anthropic\" for proxies that accept only the Messages API.",
      providerIdRequired: "Enter a provider id.",
      providerBaseUrlRequired: "Enter a base URL.",
      noProvidersYet: "No providers yet — add at least one.",
      providerExists: (id) => `Provider "${id}" already exists.`,
      pasteModelJson: "Paste JSON with a model list.",
      invalidJson: "Invalid JSON.",
      noModelListInJson: "No model list found in the JSON.",
      noModelsWithId: "The JSON does not contain any model with an id.",
      importFailed: "Import failed.",
      listCopied: "List copied to clipboard.",
      jsonFilledBelow: "JSON filled into the field below.",
      apply: "Apply",
      addModels: "Add Models",
      modelSettings: "Model Settings",
      modelsAddedFromJson: "Models from JSON were added.",
      modelIdRequired: "Enter a model id.",
      providerRequired: "Choose a provider (or add one first).",
      fetchModels: "Fetch models",
      fetchModelsTitle: "Fetch models",
      fetchModelsNote: "Select models to add from the provider API.",
      fetchModelsFromApi: "From API",
      fetchModelsManual: "Manual",
      fetchModelsJson: "JSON",
      fetchModelsApiNote: "Loads model ids from the provider’s /models endpoint.",
      fetchModelsLoading: "Loading models…",
      fetchModelsEmpty: "No models returned by the API.",
      fetchModelsNoneNew: (n) =>
        n === 1
          ? "The only model from the API is already in the list."
          : `All ${n} models from the API are already in the list.`,
      fetchModelsNoneSelected: "Select at least one new model.",
      fetchModelsNeedProvider: "Choose a provider with a base URL first.",
      fetchModelsNeedBaseUrl: "Set a base URL for this provider first.",
      fetchModelsAlready: "Already added",
      fetchModelsSelectNew: "Select new",
      fetchModelsAddSelected: "Sync",
      fetchModelsWillRemove: "No longer listed by the provider — will be removed",
      fetchModelsFilter: "Filter",
      fetchModelsCount: (total, neu, removed) =>
        [
          neu > 0 ? `${neu} new` : "",
          removed > 0 ? `${removed} to remove` : "",
          `${total} from API`,
        ]
          .filter(Boolean)
          .join(" · "),
      fetchModelsDone: (a, skipped, removed) =>
        `Added ${a} model(s).` +
        (removed > 0 ? ` Removed ${removed}.` : "") +
        (skipped > 0 ? ` ${skipped} already in the list.` : ""),
      fetchModelsFailed: (msg) => `Could not fetch models: ${msg}`,
      name: "Name",
      contextInput: "Context (input)",
      responseOutput: "Response (output)",
      status: "Status",
      favorite: "Favorite",
      enabled: "Enabled",
      disabled: "Disabled",
      yes: "Yes",
      no: "No",
      listEmptyAddModel: "List is empty — add a model.",
      noId: "No id",
      enable: "Enable",
      disable: "Disable",
      modelParameters: "Model parameters",
      addToFavorites: "Add to favorites",
      removeFromFavorites: "Remove from favorites",
      defaultProviderName: "Default",
      noModes: "No modes.",
      readOnly: "read only",
      builtIn: "built-in",
      edit: "Edit",
      newMode: "New Mode",
      enterModeName: "Enter a mode name",
      modeDescription: "Description",
      modeTools: "Tools",
      modeToolsAgent: "Agent — read and edit",
      modeToolsReadonly: "Read only",
      modePrompt: "Mode prompt",
      modePromptPlaceholder: "Instructions for this mode...",
      modeNamePlaceholder: "e.g. Review",
      modeDescriptionPlaceholder: "Short tooltip text",
      modeColor: "Color",
      modeColorNone: "None",
      modeColorCustom: "Custom",
      modeColorHint: "Composer border and user messages in this mode.",
      archiveEmpty: "Archive is empty.",
      restore: "Restore",
      delete: "Delete",
      deleteAll: "Delete all",
      noAgentsYet: "No agents yet. Click + to create one.",
      rename: "Rename",
      openFile: "Open file",
      openChanges: "Open changes",
      openSourceControl: "Open Source Control",
      editMessage: "Edit message",
      saveAndResend: "Save and resend",
      attachFile: "Attach file",
      currentModelNoImages: "Current model does not support images",
      addMode: "+ Add mode",
      modelNoImages: "This model does not support images",
      tooManySelections: "Too many selections",
      remove: "Remove",
      contextLabel: (tip) => `Context: ${tip}`,
      line: (n) => `line ${n}`,
      lines: (a, b) => `lines ${a}–${b}`,
      stepsZero: "0 steps",
      showSteps: "Show steps",
      hideSteps: "Hide steps",
      showThinking: "Show thoughts",
      hideThinking: "Hide thoughts",
      runErrors: (n) => (n === 1 ? "1 error" : `${n} errors`),
      todoPlanMinimize: "Collapse plan to a chip",
      todoPlanExpand: "Expand plan",
      todoPlanIncomplete: "not finished",
      todoPlanStale: (n) =>
        `Plan not updated · ${n} ${n === 1 ? "edit" : "edits"} since`,
      codeWrap: "Wrap lines",
      codeCopy: "Copy code",
      codeSource: "Show source",
      welcomeTitle: "What are we working on?",
      welcomeSuggestExplain: "Explain how this project is structured",
      welcomeSuggestFix: "Find and fix problems in the open file",
      welcomeSuggestTests: "Write tests for the selected code",
      welcomeSuggestPlan: "Plan a new feature step by step",
      welcomeHintMention: "attach a file",
      welcomeHintSlash: "commands",
      welcomeHintSelection: "selection to chat",
      welcomeRecent: "Recent agents",
      feedShowAll: (n) => (n > 0 ? `Show all · ${n} lines` : "Show all"),
      feedCollapse: "Collapse",
      feedShowPlan: (n) => (n > 0 ? `Show plan · ${n} lines` : "Show plan"),
      feedJumpNew: "New",
      feedJumpLatest: "Jump to latest",

      feedTurnMap: "Chat turns",
      agentsGroupPinned: "Pinned",
      agentsGroupToday: "Today",
      agentsGroupYesterday: "Yesterday",
      agentsGroupWeek: "This week",
      agentsGroupEarlier: "Earlier",
      agentsFilter: "Filter agents",
      agentsFilterEmpty: "No agents match",
      agentsShowMore: (n) => (n > 0 ? `Show more · ${n}` : "Show more"),
      agentsShowLess: "Show less",
      agentMenu: "Agent actions",
      agentRename: "Rename",
      agentPin: "Pin",
      agentUnpin: "Unpin",
      agentDuplicate: "Duplicate",
      agentArchive: "Archive",
      agentDelete: "Delete",
      agentUnread: "New result",
      agentPinned: "Pinned",
      agentRunErrorShort: "Error",
      agentRunRunning: "Running",
      agentRunQuestion: "Waiting for answer",
      agentRunDone: "Done",
      agentRunError: "Finished with an error",
      chatInfoCompleted: "Completed",
      chatInfoNew: "New chat",
      chatInfoUpdated: "Updated",
      chatInfoFolder: "Project folder",
      providersEmptyTitle: "Connect your first model",
      providersEmptyNote: "Pick a provider to prefill its address — then add an API key. Requests go only to the API you choose.",
      providersEmptyCustom: "Other OpenAI-compatible",
      thinkingLabel: "Thoughts",
      thinkingWorking: "Thoughts…",
      textStepLabel: "Note",
      visionDescTitle: "Screenshot description",
      zoomImage: "Zoom image",
      stepsOne: "1 step",
      stepsMany: (n) => `${n} steps`,
      toolHumanRead: (path) => (path ? `read ${path}` : "read"),
      toolHumanWrite: (path) => (path ? `write ${path}` : "write"),
      toolHumanReplace: (path) => (path ? `edit ${path}` : "edit"),
      toolHumanList: (path) => (path ? `list ${path}` : "list"),
      toolHumanSearch: (query) => (query ? `search ${query}` : "search"),
      toolHumanRun: (cmd) => (cmd ? `run ${cmd}` : "run"),
      toolHumanFetch: (url) => (url ? `Fetch ${url}` : "Fetch URL"),
      toolHumanHttp: (s) => (s ? `HTTP ${s}` : "HTTP request"),
      toolHumanOpen: (url) => (url ? `Open ${url}` : "Open URL"),
      toolHumanScreenshot: (url) =>
        url ? `Screenshot ${url}` : "Screenshot URL",
      toolHumanBrowserNav: (url) =>
        url ? `Browser · ${url}` : "Browser navigate",
      toolHumanBrowserSnap: "Browser snapshot",
      toolHumanBrowserClick: "Browser click",
      toolHumanBrowserType: "Browser type",
      toolHumanBrowserClose: "Browser close",
      toolHumanDiagnostics: "Diagnostics",
      toolHumanVisionAttached: "Vision · attached screenshot",
      toolHumanVisionPageUrl: "Vision · page URL",
      toolHumanScreenshotExplore: "Explore · screenshot probes",
      toolHumanSpawn: (task) =>
        task ? `Sub-agent · ${task}` : "Sub-agent",
      toolSpawnError: (err) => (err ? `error: ${err}` : "error"),
      subagentBadge: (name, role) => {
        const n = String(name || "").trim();
        const r = String(role || "").trim();
        if (n && r && n !== r) return `${r} · ${n}`;
        return n || r || "Sub-agent";
      },
      subagentUsage: (tokens) =>
        Number(tokens) > 0 ? `${Math.round(Number(tokens))} tok` : "",
      cancelSubagent: "Cancel sub-agent",
      subagentsWorking: "Subagents working",
      subagentsIdleTitle: "Subagents",
      subagentsCount: (n) =>
        `${n} ${Number(n) === 1 ? "subagent" : "subagents"}`,
      subagentsFinished: (done, total) => `${done}/${total} finished`,
      subagentsMainAgent: "Main agent",
      subagentsCoordinating: (n) =>
        `Coordinating ${n} delegated ${Number(n) === 1 ? "task" : "tasks"}`,
      subagentsStatusRunning: "Running",
      subagentsStatusQueued: "Queued",
      subagentsStatusDone: "Done",
      subagentsStatusError: "Failed",
      subagentsStatusCancelled: "Cancelled",
      subagentsSteps: (n) => `${n} ${Number(n) === 1 ? "step" : "steps"}`,
      subagentsWaitingAgents: (n) =>
        `Waiting for ${n} ${Number(n) === 1 ? "agent" : "agents"}`,
      subagentsStepNo: (n) => `step ${n}`,
      subagentsTranscript: "Transcript",
      subagentThinking: "Thinking…",
      subagentCapReadonly: "read-only",
      subagentCapEdit: "edits",
      subagentCapShell: "shell",
      stopAllSubagents: "Stop all",
      stopSubagent: "Stop",
      toolHumanMcp: (name) => (name ? `MCP · ${name}` : "MCP"),
      toolHumanTool: (name) => name || "Tool",
      toolHumanCreate: (path) => (path ? `Create ${path}` : "Create file"),
      toolHumanAskQuestion: (q) => (q ? `Ask: ${q}` : "Ask question"),
      questionCardPlaceholder: "Type your answer…",
      questionCardSend: "Send",
      questionCardDismiss: "Dismiss question",
      questionCardAnswered: (a) => `Your answer: ${a}`,
      toolHumanSubmitExit: "Submit final answer",
      toolHumanSkill: (name) => (name ? `Skill · ${name}` : "Skill"),
      toolHumanActivate: (names) =>
        names ? `Activate · ${names}` : "Activate tools",
      toolHumanActivateList: "Tool catalog",
      toolHumanApplyPatch: "Apply patch",
      toolMetricLines: "lines",
      toolMetricExit: "exit",
      toolWorking: "Working…",
      runWorking: "Running",
      runDone: "Done",
      /** Tooltip: TTFT → total (e.g. "1.2 → 18.6 s"). Summary shows total only. */
      runTiming: (ttft, total) => `${ttft} → ${total}`,
      /** Unit for the turn's output-token speed next to the run time. */
      tokenSpeedUnit: "tok/s",
      toolReading: "Reading…",
      toolListing: "Listing…",
      toolSearching: "Searching…",
      toolWriting: "Writing…",
      toolRunning: "Running…",
      toolFetching: "Fetching…",
      toolOpening: "Opening…",
      toolMcp: "MCP…",
      toolVision: "Vision…",
      toolExploring: "Exploring…",
      toolKindRead: "read",
      toolKindWrite: "write",
      toolKindReplace: "replace",
      toolKindList: "list",
      toolKindSearch: "search",
      toolKindRun: "run",
      toolKindFetch: "fetch",
      toolKindOpen: "open",
      toolKindMcp: "mcp",
      toolKindVision: "Vision",
      toolKindExplore: "explore",
      toolKindTool: "tool",
      toolTypeCount: (kind, n) => (n > 1 ? `${kind} ×${n}` : kind),
      toolFiles: (n) => (n === 1 ? "1 file" : `${n} files`),
      doneImport: (a, u, t) => `Done: +${a}, updated ${u}, total ${t}.`,
      changedFiles: (n, a, d) => `Changed files: ${n} · +${a} −${d}`,
      commitAndPush: "Commit and push",
      commitAndPushShort: "Commit",
      changesTag: "Changes",
      taskForMode: (label) => `Task (${label})... (@ for file)`,
      modePlaceholder: (label) => `${label}... (@ for file)`,
      failedReadFile: "Failed to read file",
      slashModeSwitched: (label) => `Mode: ${label}`,
      slashTddSwitched: (on) => (on ? "TDD mode: on" : "TDD mode: off"),
      inputRiskTitle: "Check before sending",
      inputRiskSecrets: (kinds) => `Looks like a secret: ${kinds}. It would be sent to the model provider.`,
      inputRiskInjection: "The text contains instruction-override markers (prompt injection) — typical for pasted content.",
      inputRiskInvisible: (n) => `Hidden Unicode characters: ${n} (zero-width / bidi / tag characters).`,
      inputRiskDanger: (kinds) => `Destructive command: ${kinds}. The agent may actually run it.`,
      inputRiskMask: "Mask secrets",
      inputRiskStrip: "Remove hidden characters",
      inputRiskSendAnyway: "Send as is",
      inputRiskCancel: "Cancel",
      slashInitDefault:
        "Inspect this repository and create or update AGENTS.md at the workspace root. Start from what exists: if AGENTS.md or similar agent docs (CLAUDE.md, .cursor/rules) are already present, read them first and update in place — keep valid hand-written sections, fix only what is stale or missing; do not overwrite useful content. Explore briefly and with purpose — a few tool rounds, not the whole tree: manifests (package.json and similar), README, top-level folder layout, docs/, build/test/CI configs, and 2–3 key entry-point files. Write AGENTS.md as a dense orientation guide for a coding agent: what the project is (1–2 lines); an area → where table (entry points, main folders, key files); exact build/run/test commands taken from configs; non-obvious architecture/runtime notes; conventions and hard constraints, especially what the agent must NOT do; gotchas and the best next steps. Every line must be specific and non-obvious — no generic advice, no restating the README. Match the language of the existing docs (or the user's language if none). Use write_file or search_replace, then briefly confirm in chat what you wrote.",
      slashInitWithTarget: (target) =>
        `Inspect ${target} in this repository and create or update AGENTS.md at the workspace root with a focus on that part. Start from what exists: if AGENTS.md or similar agent docs (CLAUDE.md, .cursor/rules) already cover this area, read them first and update in place — keep valid hand-written sections, fix only what is stale or missing. Explore briefly and with purpose — a few tool rounds, not the whole tree: ${target} layout, related manifests and build/test configs, and 2–3 key files. Write a dense orientation guide for a coding agent: what this part does (1–2 lines); an area → where table for ${target}; exact commands taken from configs; how it fits the rest of the project; non-obvious architecture/runtime notes; conventions and hard constraints, especially what the agent must NOT do; risks, gotchas and the best next steps. Every line must be specific and non-obvious — no generic advice, no restating the README. Match the language of the existing docs (or the user's language if none). Use write_file or search_replace, then briefly confirm in chat what you wrote.`,
      slashCompactDefault:
        "Compact this chat into a short working summary. Include: goal, what is already done, important files/symbols, current constraints, open questions, and the exact next step. Keep it concise and easy to continue from.",
      slashCompactWithTarget: (target) =>
        `Compact this chat into a short working summary focused on ${target}. Include: goal, what is already done, important files/symbols, current constraints, open questions, and the exact next step. Keep it concise and easy to continue from.`,
      proposedPlanTitle: "Plan",
      proposedPlanBuild: "Build",
      proposedPlanOpenTab: "Preview",
      proposedPlanExpand: "Show plan",
      proposedPlanCollapse: "Hide plan",
      proposedPlanCodeSection: "Plan code",
      proposedPlanCodeBlock: "Code",
      proposedPlanCodeLines: (n) => (n === 1 ? "1 line" : `${n} lines`),
      proposedPlanCodeToggle: "Show or hide code",
      proposedPlanCopy: "Copy plan",
      proposedPlanStepsCount: (n) => (n === 1 ? "1 step" : `${n} steps`),
      proposedPlanFilesCount: (n) => (n === 1 ? "1 file" : `${n} files`),
      proposedPlanMissing: (names) => `Missing: ${names}`,
      proposedPlanIncompleteHint:
        "Required plan sections are missing — ask the agent to complete the plan before Build.",
      proposedPlanSection_goal: "Goal",
      proposedPlanSection_steps: "Steps",
      proposedPlanSection_files: "Affected files",
      proposedPlanSection_verify: "Verification",
      proposedPlanTruncated: "Plan is cut off",
      proposedPlanContinue: "Continue plan",
      proposedPlanContinueHint: "Ask the agent to finish the cut-off plan",
      proposedPlanContinuePrompt:
        "The plan was cut off. Output the full plan again inside <proposed_plan>…</proposed_plan>, with every section.",
      proposedPlanEdited: "Edited in editor",
      proposedPlanEditedHint:
        "Plan.md differs from this card — Build will use the editor version.",
      proposedPlanStatusDone: "Done",
      proposedPlanStatusReady: "Ready to build",
      proposedPlanStatusStreaming: "Writing…",
      proposedPlanContextCount: (n) => (n === 1 ? "1 code location" : `${n} code locations`),
      proposedPlanMissingText_verify: "The agent didn't say how to verify the changes",
      proposedPlanComplete: "Complete",
      proposedPlanCompletePrompt: (names) =>
        `Complete the plan: add the missing sections (${names}). Output the full plan again inside <proposed_plan>…</proposed_plan>.`,
      proposedPlanFootHint: "Editable in Plan.md",
      proposedPlanEditBtn: "Edit",
      proposedPlanEditHint: "Open Plan.md in the editor",
      proposedPlanStatusSuperseded: "Superseded",
      proposedPlanImplementBubble: "Build plan",
      proposedPlanImplementPrefix:
        "Implement the following plan exactly (components, paths, and steps as written — do not substitute your own):",
      suggestStepsTitle: "Next steps",
      openGeneratedFile: "Open file",
      pluginsSettingFilePath: "path to a file",
      git: "Git",
      backToChat: "Back to chat",
      gitRefresh: "Refresh",
      gitTabGraph: "Graph",
      gitTabFiles: "Files",
      gitTabBranches: "Branches",
      gitNoCommits: "No commits yet.",
      gitNoChanges: "No changes.",
      gitNoBranches: "No branches.",
      gitStage: "Stage",
      gitUnstage: "Unstage",
      gitDiscard: "Discard changes",
      gitStageAll: "Stage all",
      gitUnstageAll: "Unstage all",
      gitCommit: "Commit",
      gitCommitPlaceholder: "Commit message",
      gitCommitMessageRequired: "Enter a commit message",
      gitCreateBranch: "Create",
      gitNewBranchPlaceholder: "New branch name",
      gitBranchNameRequired: "Enter a branch name",
      gitCheckout: "Checkout",
      gitMerge: "Merge",
      gitRebase: "Rebase",
      gitDelete: "Delete",
      gitCherryPick: "Cherry-pick",
      gitCherryPickPlaceholder: "Commit hash",
      gitMergePlaceholder: "Branch to merge",
      gitRebasePlaceholder: "Rebase onto",
      gitHashRequired: "Enter a commit hash",
      gitPush: "Push",
      gitPull: "Pull",
      gitFetch: "Fetch",
      gitReset: "Reset",
      gitRemote: "remote",
      gitDetachedHead: "detached HEAD",
      gitBranchLabel: "Git branch",
      gitDiffError: "Failed to load diff",
      gitActionFailed: "Git error",
      gitDone: "Done",
      gitConfirmTitle: "Confirm",
      gitConfirmOk: "OK",
      gitCancel: "Cancel",
      gitConfirmDiscard: (n) =>
        n === 1
          ? "Discard changes in 1 file?"
          : `Discard changes in ${n} files?`,
      gitConfirmDeleteBranch: (branch) =>
        `Delete branch "${branch}"?`,
      gitConfirmReset: (mode, hash) =>
        `Reset (${mode}) to ${hash}? Uncommitted work may be lost.`,
      worktreeLabel: "Worktree",
      worktreeCopyPath: "Copy worktree path",
      worktreeOpenFolder: "Open worktree folder",
      worktreeMerge: "Merge branch",
      worktreeRemove: "Remove worktree",
      worktreeCopied: "Path copied",
      worktreeActionFailed: "Worktree error",
      worktreeMergeConfirm: (base) =>
        `Merge this chat branch into "${base}"? The main workspace must be on that branch and clean.`,
      worktreeRemoveConfirm:
        "Remove this chat's worktree? Uncommitted changes will be lost; the branch stays unless it has unmerged commits.",
      worktreeRemoveDirtyConfirm:
        "The worktree has uncommitted changes. Remove it anyway? Uncommitted changes will be lost permanently.",
      worktree: "Worktree sessions",
      worktreeNote:
        "Each new chat runs in its own git worktree and branch. Merge and removal are manual in the chat panel; uncommitted changes of the main workspace are not copied.",
      worktreeDirectory: "Worktree directory",
      worktreeBaseBranch: "Base branch",
      worktreeBranchPrefix: "Branch prefix",
    },
    ru: {
      agents: "Агенты",
      settings: "Настройки",
      archive: "Архив",
      newAgent: "Новый агент",
      backToAgents: "К списку агентов",
      showAgentsList: "Показать агентов",
      hideAgentsList: "Скрыть агентов",
      showLeftPanel: "Показать левую панель",
      hideLeftPanel: "Скрыть левую панель",
      closeSettings: "Закрыть настройки",
      toggleFullscreen: "Полный экран",
      exitFullscreen: "Выйти из полного экрана",
      saved: "Сохранено",
      saveFailed: "Не удалось сохранить",
      providers: "Провайдеры",
      providersNote:
        "Base URL и API key для каждого OpenAI-compatible API. Выберите провайдера, чтобы увидеть его модели.",
      pluginBadge: "Плагин",
      pluginManagedNote: (name) =>
        name
          ? `Даёт плагин «${name}» — меняется в Settings → Plugins`
          : "Даёт плагин — меняется в Settings → Plugins",
      addProvider: "+ Провайдер",
      models: "Модели",
      modelsProviders: "Модели и провайдеры",
      defaultModel: "Модель по умолчанию",
      addModel: "+ Модель",
      newProviderOption: "+ Новый провайдер…",
      providerIdLabel: "ID провайдера",
      providerNameLabel: "Имя провайдера",
      otherProvider: "Другое",
      noProvidersOrModels: "Нет провайдеров — добавьте провайдера или модель.",
      selectProviderToSeeModels: "Выберите провайдера, чтобы увидеть его модели.",
      noModelsForProvider: "У этого провайдера пока нет моделей.",
      deleteAllModels: "Удалить все модели провайдера",
      deleteAllModelsConfirm: (n) => `Удалить все модели (${n})?`,
      baseUrl: "Base URL",
      statusUrl: "URL проверки статуса",
      statusUrlHint: "Пусто = Base URL + /models",
      apiKey: "API Key",
      modes: "Режимы",
      modesNote:
        "Agent, Plan и Ask встроены и тоже редактируются. Можно добавлять и удалять свои режимы.",
      addModeShort: "+ Режим",
      languageSection: "Язык",
      pluginUiLanguage: "Язык интерфейса плагина",
      languageAuto: "Авто (как в VS Code)",
      languageEn: "English",
      languageRu: "Русский",
      appearanceSection: "Внешний вид",
      appearanceNote: "Размер текста чата и поля ввода в панели.",
      fontSize: "Размер шрифта",
      fontSizeHint: "Действует на сообщения и поле ввода.",
      fontSizeValue: (n) => `${n} px`,
      fontSizePreview: "Агент будет отвечать таким размером.",
      tls: "TLS",
      validateTls: "Проверять TLS-сертификат",
      supportsVision: "Поддержка изображений (vision)",
      agentBehavior: "Поведение агента",
      advancedSettings: "Доп. настройки",
      commitMessages: "Сообщения коммитов",
      commitMessagesNote: "Генерация сообщений коммита в SCM по diff. Выберите хотя бы одну модель ниже.",
      commitGeneration: "Генерация",
      commitStorage: "Область сохранения",
      commitScope: "Применить к",
      commitScopeGlobal: "Все workspace",
      commitScopeWorkspace: "Этот workspace",
      commitScopeWorkspaceNamed: (name) =>
        name ? `Этот workspace (${name})` : "Этот workspace",
      commitScopeHint: "Куда сохранить эти настройки.",
      commitLanguage: "Язык",
      commitLanguageAuto: "Авто (как язык интерфейса)",
      commitModel: "Модель",
      commitModels: "Модели",
      commitModelEmpty: "Авто (лёгкая модель)",
      visionRoutingTitle: "Изображения (vision)",
      visionRoutingNote:
        "Предпочитаемые модели для описания скриншотов, если модель чата текстовая или слабая в vision (flash / mini). Берётся первая включённая.",
      visionModels: "Предпочитаемые vision-модели",
      commitPrompt: "Промпт / правило",
      commitPromptEmpty: "Пусто — правила проекта, затем встроенный дефолт.",
      commitPromptPlaceholder:
        "Необязательно. Пример: пиши короткие русские commit message с акцентом на зачем.",
      figma: "Figma",
      mcpServers: "MCP-серверы",
      mcpServersNote:
        "Управление MCP-подключениями Harbor Agents (Figma и другие).",
      skillsSection: "Скиллы",
      skillsNote:
        "Skills — пакеты SKILL.md, подключаются когда нужны. Кладите их в папки проекта или глобальную — список ниже.",
      skillsEnabled: "Включить skills",
      skillsRefresh: "Обновить",
      skillsAddFolder: "Добавить папку",
      skillsOpenHarbor: "Папка проекта",
      skillsOpenGlobal: "Глобальная папка",
      skillsListTitle: "Установленные skills",
      skillsFoldersTitle: "Где Harbor ищет",
      skillsFoldersDisabledHint: "Выключенная папка не отдаётся модели.",
      skillsEmpty: "",
      skillsSourceWorkspace: "Этот проект",
      skillsSourceGlobal: "Все проекты",
      skillsSourceExtra: "Доп. папка",
      skillsOpen: "Открыть",
      skillsRemoveFolder: "Убрать",
      skillsBuiltinFolder: "Встроенная",
      pluginsSection: "Плагины",
      pluginsNote:
        "Плагины расширяют Harbor скиллами, slash-командами, правилами и MCP-серверами. Напишите свой: папка с harbor-plugin.json и markdown-файлами. Установка из локальной папки, git-репозитория, tarball или npm-пакета.",
      pluginsInstall: "Установить",
      pluginsRefresh: "Обновить",
      pluginsInstallPlaceholder: "Папка, git URL, .tgz или npm-пакет",
      pluginsScopeGlobal: "Все проекты",
      pluginsScopeWorkspace: "Этот проект",
      pluginsWorkspaceOptIn:
        "Выключен, пока вы не включите: хуки и инструменты работают без подтверждения",
      pluginsEmpty: "Плагины не установлены.",
      pluginsStateHint:
        "Выключенный плагин ничего не добавляет. Состояние вкл/выкл общее для VS Code и WebStorm.",
      pluginsUninstall: "Удалить",
      pluginsOpen: "Открыть папку",
      pluginsSettings: "Настройки плагина",
      pluginsSave: "Сохранить",
      pluginsProblems: "Проблемы",
      pluginsInstalled: (name, path) =>
        `Плагин «${name}» установлен${path ? ` → ${path}` : ""}`,
      pluginsUpdated: (name, path) =>
        `Плагин «${name}» обновлён${path ? ` → ${path}` : ""}`,
      pluginsInstallFailed: (error) =>
        `Не удалось установить плагин${error ? `: ${error}` : ""}`,
      pluginsLabelSkills: "скиллов",
      pluginsLabelCommands: "команд",
      pluginsLabelRules: "правил",
      pluginsLabelMcp: "MCP-серверов",
      mcpServersOpen: "Открыть список подключений",
      mcpSubtitle: "Управление конфигурациями MCP-серверов для Harbor Agents.",
      mcpSearchPlaceholder: "Поиск MCP-серверов...",
      mcpConfigured: "Настроенные MCP-серверы",
      mcpConfiguredCount: (n) =>
        n === 1 ? "1 шт." : n < 5 ? `${n} шт.` : `${n} шт.`,
      mcpEmpty: "Пока нет MCP-серверов.",
      mcpBadgeUser: "User",
      mcpBadgeTools: (n) => `${n} tools`,
      mcpEditNote:
        "Подключайте Figma через Connect Figma (OAuth в браузере). Personal Access Token — запасной вариант.",
      mcpCustomTitleNew: "Добавить MCP-сервер",
      mcpCustomTitleEdit: "Редактировать MCP-сервер",
      mcpCustomName: "Имя",
      mcpCustomTransport: "Транспорт",
      mcpCustomCommand: "Команда",
      mcpCustomArgs: "Аргументы",
      mcpCustomEnv: "Env (KEY=value по строкам)",
      mcpCustomCwd: "Рабочая папка (опционально)",
      mcpCustomUrl: "URL",
      mcpCustomToken: "Bearer token (опционально)",
      mcpJiraTokenLabel: "Jira Personal Access Token",
      mcpJiraUrlLabel: "Адрес Jira",
      mcpConfluenceUrlLabel: "Адрес Confluence",
      mcpConfluenceTokenLabel: "Confluence Personal Access Token",
      mcpConfluenceUrlRequired: "Укажите адрес Confluence.",
      mcpConfluenceTokenRequired: "Вставьте Personal Access Token Confluence.",
      mcpConfluenceTokenEmpty: "Вставьте PAT (профиль Confluence → Personal Access Tokens)",
      mcpPresetConfluence: "Confluence",
      mcpPresetConfluenceNote:
        "Укажите адрес Confluence и Personal Access Token — Harbor подключается к Confluence сам (встроенные инструменты: поиск, чтение страниц в Markdown, создание и правка страниц, комментарии, метки; ничего устанавливать не нужно), доверяет корпоративному сертификату и находит внутренний адрес через VPN. После успешной проверки запишет раздел Confluence в AGENTS.md и MCP-конфиги без токена для других агентских инструментов.",
      mcpJiraAdvancedShow: "Дополнительно",
      mcpJiraAdvancedHide: "Скрыть дополнительное",
      mcpJiraUrlRequired: "Укажите адрес Jira.",
      mcpJiraTokenRequired: "Вставьте Personal Access Token Jira.",
      mcpJiraTokenSaved: "Сохранён — оставьте пустым или вставьте новый, чтобы заменить",
      mcpJiraTokenEmpty: "Вставьте PAT (профиль Jira → Personal Access Tokens)",
      mcpCustomSave: "Сохранить и подключить",
      mcpNameRequired: "Укажите имя сервера.",
      mcpCommandRequired: "Укажите команду для stdio.",
      mcpUrlRequired: "Укажите URL для HTTP.",
      mcpPresetsLabel: "Быстро добавить",
      mcpPresetPlaywright: "Playwright",
      mcpPresetGithub: "GitHub",
      mcpPresetJira: "Jira",
      mcpPresetChromeDevtools: "Chrome DevTools",
      mcpPresetJiraNote:
        "Укажите адрес Jira и Personal Access Token — Harbor подключается к Jira сам (встроенные инструменты, ничего устанавливать не нужно), доверяет корпоративному сертификату и находит внутренний адрес через VPN. После успешной проверки запишет раздел Jira в AGENTS.md и MCP-конфиги без токена для других агентских инструментов.",
      mcpPresetPlaywrightNote:
        "Браузер через Playwright MCP (navigate, snapshot, click). Нужен Node.js / npx. Чтобы работать в вашем Chrome/Edge с вашими логинами, установите «Playwright Extension» и замените --headless на --extension.",
      mcpPresetChromeDevtoolsNote:
        "Chrome DevTools MCP: консоль, сеть, производительность, скриншоты, клики. Нужен Node.js / npx. Чтобы подключиться к открытому Chrome (144+), включите chrome://inspect/#remote-debugging и добавьте --autoConnect.",
      mcpPresetGithubNote:
        "Удалённый GitHub MCP. Вставьте Personal Access Token в Bearer token, затем Save & Connect.",
      mcpPresetAlready: (name) =>
        `«${name}» уже в списке — откройте настройки на карточке, чтобы править.`,
      mcpEnable: "Включить",
      mcpReconnect: "Переподключить",
      figmaEnable: "Включить Figma MCP",
      figmaStatusDisconnected: "Статус: не подключено",
      figmaStatusConnecting: "Статус: подключение…",
      figmaStatusConnected: (mode, n) =>
        `Статус: подключено (${mode || "MCP"}${typeof n === "number" ? `, ${n} tools` : ""})`,
      figmaStatusError: (msg) =>
        msg ? `Статус: ошибка — ${msg}` : "Статус: ошибка",
      providerConnShortUnknown: "Не проверено",
      providerConnShortConnecting: "Подключение…",
      providerConnShortConnected: "Подключено",
      providerConnShortError: (msg) =>
        msg ? `Не в сети (${msg})` : "Не в сети",
      figmaConnect: "Connect Figma",
      figmaDisconnect: "Отключить",
      figmaPatNote:
        "Запасной вариант: создайте токен в Figma → Settings → Security → Personal access tokens, вставьте сюда и нажмите «Подключить по токену».",
      figmaPatLabel: "Personal Access Token",
      figmaPatConnect: "Подключить по токену",
      figmaNeedsConnectToast:
        "Figma не подключён — откройте Settings → MCP Servers → Connect Figma",
      figmaOpenTokenHelp: "Открыть настройки токена",
      backToSettings: "К настройкам",
      systemPrompt: "Системный промпт",
      systemPromptEmpty: "Пусто",
      agentExecution: "Выполнение",
      agentInterface: "Интерфейс",
      soundNotifications: "Звуковые уведомления",
      soundNotificationsNote: "Сигнал, когда агент закончил ход.",
      parallelAgents: "Параллельные агенты",
      parallelAgentsNote: "Дочерние агенты. В Plan и Ask — только чтение.",
      subagentsMaxConcurrentLabel: "Макс. параллельных агентов",
      subagentsTimeoutLabel: "Таймаут агента (мс, 0 — выкл.)",
      subagentsMaxResultCharsLabel: "Лимит ответа (символов)",
      subagentsMaxDepthLabel: "Макс. глубина вложенности",
      parallelToolCalls: "Параллельные tool calls",
      parallelToolCallsNote:
        "Независимые tools из одного ответа — сразу.",
      autoCompact: "Автосжатие контекста",
      autoCompactNote: "Сжимать диалог на 75% окна модели.",
      promptSuggestions: "Подсказки ввода",
      promptSuggestionsNote:
        "Предлагать следующее сообщение в пустом поле. Tab — принять.",
      toolsAutoApprove: "Автоподтверждение tools",
      toolsAutoApproveNote: "Без запроса. Выкл. — спрашивать каждый раз.",
      approvalReads: "Чтение",
      approvalReadsNote: "read_files, search_codebase, skills",
      approvalWeb: "Веб-запросы",
      approvalWebNote: "fetch_web_content",
      approvalEdits: "Правки",
      approvalEditsNote: "editor, apply_patch",
      approvalCommands: "Команды",
      approvalCommandsNote: "run_commands (терминал)",
      approvalMcp: "MCP-инструменты",
      approvalMcpNote: "Figma и кастомные MCP-серверы",
      approvalSubagents: "Субагенты",
      approvalSubagentsNote: "spawn_agent",
      approvalPlan: "Plan-инструменты",
      approvalPlanNote: "update_todo, inspect_images",
      approvalInherit: "Как общая",
      approvalAuto: "Всегда разрешать",
      approvalAsk: "Всегда спрашивать",
      turnContext: "IDE-контекст в повторных ходах",
      turnContextNote:
        "Блок IDE-контекста отправляется с каждым повторным ходом. «Тощий» оставляет git + диагностику + состояние редактора.",
      turnContextFull: "Полный",
      turnContextSlim: "Тощий",
      turnContextNone: "Нет",
      checkpoints: "Чекпоинты workspace",
      checkpointsNote:
        "Git-снимок в начале хода. Карточка откатывает файлы.",
      checkpointRestore: "Восстановить файлы из этого чекпоинта?",
      checkpointCompare: "Сравнить чекпоинт с текущими файлами",
      todoPlanTitle: "План",
      todoPlanStepDone: "выполнено",
      todoPlanStepInProgress: "выполняется",
      todoPlanStepPending: "в очереди",
      specProgressTasks: "Задачи",
      specProgressDone: "Спека выполнена",
      specProgressIncomplete: "не завершено",
      specProgressFailed: "ошибка спеки",
      specProgressOpenTask: "Открыть задачу в tasks.md",
      cancelledByUser: "Отменено пользователем",
      selectionHints: "Подсказки при выделении кода",
      selectionHintsNote: "Чип действий над выделенным кодом.",
      model: "Модель",
      provider: "Провайдер",
      mode: "Режим",
      intelligence: "Intelligence",
      tddToggle: "TDD",
      tddToggleTitle:
        "Режим TDD: red-green-refactor — сначала тесты для смены поведения",
      reasonOff: "Off",
      reasonLow: "Low",
      reasonMedium: "Medium",
      reasonHigh: "High",
      reasonExtraHigh: "Extra high",
      close: "Закрыть",
      cancel: "Отмена",
      done: "Готово",
      search: "Поиск",
      searchChat: "Поиск по чату",
      searchResults: "Результаты поиска",
      taskPlaceholder: "Задача для агента... (@ — файл)",
      add: "Добавить",
      file: "Файл",
      image: "Изображение",
      send: "Отправить",
      stop: "Остановить",
      queue: "В очередь",
      queueSendNow: "Отправить сейчас",
      queueRemove: "Убрать из очереди",
      queueFull: "Очередь сообщений заполнена (10).",
      queuePending: "Сообщения в очереди",
      runFailedSummary: "Ошибка",
      runFailedTransport:
        "Ошибка сервера модели: API 500. Отправьте запрос ещё раз.",
      errorShowDetail: "Показать полный ответ",
      errorHideDetail: "Скрыть полный ответ",
      contextUsage: "Использование контекста",
      chatWidthResize:
        "Потяните, чтобы изменить ширину чата · двойной клик — сброс",
      contextPopTitle: "Контекст",
      contextPopUsed: (pct) => `Использовано: ${pct} %`,
      contextPopUsedBeforeCompact: (pct) => `Использовано: ${pct} % до автосжатия`,
      contextPopBudget: (trigger, win) => `Автосжатие на ${trigger} из окна ${win}`,
      contextBufferHint:
        "Часть окна выше порога автосжатия: чат до неё не дойдёт — на пороге история сожмётся.",
      contextCatMessages: "Сообщения",
      contextCatSystemTools: "Системные инструменты",
      contextCatMcpTools: "MCP-инструменты",
      contextCatSystemPrompt: "Системный промпт",
      contextCatSkills: "Скиллы",
      contextCatMemoryFiles: "Файлы памяти",
      contextCatMcpInstructions: "Инструкции MCP-серверов",
      contextCatAutocompactBuffer: "Буфер автосжатия",
      contextCatFreeSpace: "Свободно",
      contextCatMcpToolsDeferred: "MCP-инструменты (отложенные)",
      contextCatSystemToolsDeferred: "Системные инструменты (отложенные)",
      contextDeferredHint:
        "За диспетчерами <server>_read / _write: не отправляются с запросом, полная схема подгружается по требованию.",
      contextListMcpTools: "Инструменты MCP",
      contextListMemoryFiles: "Файлы памяти",
      contextPopEmpty:
        "Разбивка появится после следующего запроса к модели в этом чате.",
      contextPopCalibrated:
        "Оценка по символам, приведённая к числу токенов промпта из ответа API.",
      contextPopEstimated:
        "Оценка по символам: API не вернул usage.",
      contextStatLastRequest: "Последний запрос",
      contextStatCached: (total, cached, pct) => `${total} · из кэша ${cached} (${pct} %)`,
      contextStatChatTotal: "Всего в чате",
      contextStatIn: "вход",
      contextStatOut: "выход",
      contextStatCacheRead: "чтение кэша",
      contextStatCacheWrite: "запись в кэш",
      noModels: "Нет моделей",
      noModelsInSettings: "Нет моделей в настройках",
      noFiles: "Нет файлов",
      searching: "Поиск…",
      copied: "Скопировано",
      copy: "Копировать",
      cut: "Вырезать",
      paste: "Вставить",
      selectAll: "Выделить всё",
      agent: "Агент",
      plan: "План",
      ask: "Спросить",
      auto: "Авто",
      branch: "Ответвить",
      branchDefault: "Ветка",
      regenerateLast: "Перегенерировать последний ответ",
      deleteBranch: "Удалить ветку",
      nothingFound: "Ничего не найдено",
      you: "Вы",
      addProviderFirst: "Сначала добавьте провайдера",
      newProvider: "Новый провайдер",
      gennadiyLogin: "Войти",
      gennadiyLoginHint: "Корпоративный вход через Keycloak (gennadiy auth login).",
      providerSignIn: "Войти",
      providerSignInHint: "Войти в провайдера (скрипт плагина).",
      providerSignInSso: "Войти через SSO",
      providerSigningIn: "Вход…",
      providerSignedInAs: (email) =>
        email ? `Вход выполнен: ${email}` : "Вход выполнен",
      providerSignInFailed: (message) =>
        message ? `Вход не удался: ${message}` : "Вход не удался",
      providerAuthRequired: "Нужен вход",
      providerTitle: "Провайдер",
      promptCacheLabel: "Кеш промпта",
      promptCacheHint: "Отправлять Anthropic-совместимые кеш-маркеры cache_control — включено по умолчанию: кэшированный префикс дешевле, ответ начинается быстрее. Выключайте для строгого OpenAI (он отклоняет маркер с ошибкой 400).",
      protocolLabel: "Протокол",
      protocolHint: "Формат эндпоинта. Выберите «Anthropic» для прокси, работающих только через Messages API.",
      providerIdRequired: "Укажите id провайдера.",
      providerBaseUrlRequired: "Укажите base URL.",
      noProvidersYet: "Нет провайдеров — добавьте хотя бы один.",
      providerExists: (id) => `Провайдер «${id}» уже есть.`,
      pasteModelJson: "Вставьте JSON со списком моделей.",
      invalidJson: "Некорректный JSON.",
      noModelListInJson: "В JSON не найден список моделей.",
      noModelsWithId: "В JSON нет ни одной модели с id.",
      importFailed: "Не удалось импортировать.",
      listCopied: "Список скопирован в буфер.",
      jsonFilledBelow: "JSON заполнен в поле ниже.",
      apply: "Применить",
      addModels: "Добавить модели",
      modelSettings: "Настройки модели",
      modelsAddedFromJson: "Модели из JSON добавлены.",
      modelIdRequired: "Укажите id модели.",
      providerRequired: "Выберите провайдера (или сначала добавьте его).",
      fetchModels: "Подтянуть модели",
      fetchModelsTitle: "Подтянуть модели",
      fetchModelsNote: "Выберите модели, которые добавить из API провайдера.",
      fetchModelsFromApi: "Из API",
      fetchModelsManual: "Вручную",
      fetchModelsJson: "JSON",
      fetchModelsApiNote: "Загружает id моделей с endpoint /models провайдера.",
      fetchModelsLoading: "Загрузка моделей…",
      fetchModelsEmpty: "API не вернул ни одной модели.",
      fetchModelsNoneNew: (n) =>
        n === 1
          ? "Единственная модель из API уже в списке."
          : `Все ${n} моделей из API уже в списке.`,
      fetchModelsNoneSelected: "Выберите хотя бы одну новую модель.",
      fetchModelsNeedProvider: "Сначала выберите провайдера с base URL.",
      fetchModelsNeedBaseUrl: "Сначала укажите base URL у этого провайдера.",
      fetchModelsAlready: "Уже есть",
      fetchModelsSelectNew: "Выбрать новые",
      fetchModelsAddSelected: "Синхронизировать",
      fetchModelsWillRemove: "Провайдер больше не отдаёт эту модель — она будет удалена",
      fetchModelsFilter: "Фильтр",
      fetchModelsCount: (total, neu, removed) =>
        [
          neu > 0 ? `${neu} новых` : "",
          removed > 0 ? `${removed} будут удалены` : "",
          `${total} с API`,
        ]
          .filter(Boolean)
          .join(" · "),
      fetchModelsDone: (a, skipped, removed) =>
        `Добавлено моделей: ${a}.` +
        (removed > 0 ? ` Удалено: ${removed}.` : "") +
        (skipped > 0 ? ` Уже в списке: ${skipped}.` : ""),
      fetchModelsFailed: (msg) => `Не удалось загрузить модели: ${msg}`,
      name: "Название",
      contextInput: "Контекст (вход)",
      responseOutput: "Ответ (выход)",
      status: "Статус",
      favorite: "Избранное",
      enabled: "Включена",
      disabled: "Выключена",
      yes: "Да",
      no: "Нет",
      listEmptyAddModel: "Список пуст — добавьте модель.",
      noId: "Без id",
      enable: "Включить",
      disable: "Выключить",
      modelParameters: "Параметры модели",
      addToFavorites: "В избранное",
      removeFromFavorites: "Убрать из избранного",
      defaultProviderName: "Основной",
      noModes: "Нет режимов.",
      readOnly: "только чтение",
      builtIn: "встроенный",
      edit: "Изменить",
      newMode: "Новый режим",
      enterModeName: "Укажите название режима",
      modeDescription: "Описание",
      modeTools: "Инструменты",
      modeToolsAgent: "Agent — чтение и правки",
      modeToolsReadonly: "Только чтение",
      modePrompt: "Промпт режима",
      modePromptPlaceholder: "Инструкции для этого режима…",
      modeNamePlaceholder: "например, Review",
      modeDescriptionPlaceholder: "Краткий текст подсказки",
      modeColor: "Цвет",
      modeColorNone: "Без цвета",
      modeColorCustom: "Свой",
      modeColorHint: "Обводка композера и сообщений пользователя в этом режиме.",
      archiveEmpty: "Архив пуст.",
      restore: "Восстановить",
      delete: "Удалить",
      deleteAll: "Удалить все",
      noAgentsYet: "Нет агентов. Нажмите +, чтобы создать.",
      rename: "Переименовать",
      openFile: "Открыть файл",
      openChanges: "Открыть изменения",
      openSourceControl: "Открыть Source Control",
      editMessage: "Редактирование сообщения",
      saveAndResend: "Сохранить и переотправить",
      attachFile: "Прикрепить файл",
      currentModelNoImages: "Текущая модель не поддерживает изображения",
      addMode: "+ Добавить режим",
      modelNoImages: "Модель не поддерживает изображения",
      tooManySelections: "Слишком много выделений",
      remove: "Убрать",
      contextLabel: (tip) => `Контекст: ${tip}`,
      line: (n) => `стр. ${n}`,
      lines: (a, b) => `стр. ${a}–${b}`,
      stepsZero: "0 шагов",
      showSteps: "Показать шаги",
      hideSteps: "Скрыть шаги",
      showThinking: "Показать мысли",
      hideThinking: "Скрыть мысли",
      runErrors: (n) => {
        const abs = Math.abs(n) % 100;
        const d = abs % 10;
        if (abs > 10 && abs < 20) {
          return `${n} ошибок`;
        }
        if (d === 1) {
          return `${n} ошибка`;
        }
        if (d >= 2 && d <= 4) {
          return `${n} ошибки`;
        }
        return `${n} ошибок`;
      },
      todoPlanMinimize: "Свернуть план в чип",
      todoPlanExpand: "Развернуть план",
      todoPlanIncomplete: "не завершён",
      todoPlanStale: (n) => {
        const d = n % 10;
        const h = n % 100;
        const word =
          d === 1 && h !== 11
            ? "правка"
            : d >= 2 && d <= 4 && (h < 12 || h > 14)
              ? "правки"
              : "правок";
        return `План не обновлялся · с тех пор ${n} ${word}`;
      },
      codeWrap: "Переносить строки",
      codeCopy: "Копировать код",
      codeSource: "Показать исходник",
      welcomeTitle: "Над чем работаем?",
      welcomeSuggestExplain: "Объясни, как устроен этот проект",
      welcomeSuggestFix: "Найди и исправь проблемы в открытом файле",
      welcomeSuggestTests: "Напиши тесты для выделенного кода",
      welcomeSuggestPlan: "Составь пошаговый план новой фичи",
      welcomeHintMention: "прикрепить файл",
      welcomeHintSlash: "команды",
      welcomeHintSelection: "выделение в чат",
      welcomeRecent: "Недавние агенты",
      feedShowAll: (n) => {
        if (!(n > 0)) {
          return "Показать всё";
        }
        const abs = Math.abs(n) % 100;
        const d = abs % 10;
        const word =
          abs > 10 && abs < 20
            ? "строк"
            : d === 1
              ? "строка"
              : d >= 2 && d <= 4
                ? "строки"
                : "строк";
        return `Показать всё · ${n} ${word}`;
      },
      feedCollapse: "Свернуть",
      feedShowPlan: (n) =>
        n > 0
          ? `Показать план · ${n} ${ruPlural(n, "строка", "строки", "строк")}`
          : "Показать план",
      feedJumpNew: "Новое",
      feedJumpLatest: "К последнему сообщению",

      feedTurnMap: "Ходы чата",
      agentsGroupPinned: "Закреплено",
      agentsGroupToday: "Сегодня",
      agentsGroupYesterday: "Вчера",
      agentsGroupWeek: "На этой неделе",
      agentsGroupEarlier: "Раньше",
      agentsFilter: "Фильтр агентов",
      agentsFilterEmpty: "Ничего не найдено",
      agentsShowMore: (n) => (n > 0 ? `Показать ещё · ${n}` : "Показать ещё"),
      agentsShowLess: "Свернуть",
      agentMenu: "Действия с агентом",
      agentRename: "Переименовать",
      agentPin: "Закрепить",
      agentUnpin: "Открепить",
      agentDuplicate: "Дублировать",
      agentArchive: "В архив",
      agentDelete: "Удалить",
      agentUnread: "Есть новый результат",
      agentPinned: "Закреплён",
      agentRunErrorShort: "Ошибка",
      agentRunRunning: "Работает",
      agentRunQuestion: "Ждёт ответа",
      agentRunDone: "Готово",
      agentRunError: "Завершён с ошибкой",
      chatInfoCompleted: "Завершён",
      chatInfoNew: "Новый чат",
      chatInfoUpdated: "Обновлён",
      chatInfoFolder: "Папка проекта",
      providersEmptyTitle: "Подключите первую модель",
      providersEmptyNote: "Выберите провайдера — адрес подставится сам, останется добавить API-ключ. Запросы уходят только в выбранный API.",
      providersEmptyCustom: "Другой OpenAI-совместимый",
      thinkingLabel: "Мысли",
      thinkingWorking: "Мысли…",
      textStepLabel: "Сообщение",
      visionDescTitle: "Описание скриншота",
      zoomImage: "Увеличить изображение",
      stepsOne: "1 шаг",
      stepsMany: (n) => {
        const abs = Math.abs(n) % 100;
        const last = abs % 10;
        if (abs > 10 && abs < 20) {
          return `${n} шагов`;
        }
        if (last > 1 && last < 5) {
          return `${n} шага`;
        }
        return `${n} шагов`;
      },
      toolHumanRead: (path) => (path ? `чтение ${path}` : "чтение"),
      toolHumanWrite: (path) => (path ? `запись ${path}` : "запись"),
      toolHumanReplace: (path) => (path ? `правка ${path}` : "правка"),
      toolHumanList: (path) => (path ? `список ${path}` : "список"),
      toolHumanSearch: (query) => (query ? `поиск ${query}` : "поиск"),
      toolHumanRun: (cmd) => (cmd ? `команда ${cmd}` : "команда"),
      toolHumanFetch: (url) => (url ? `Fetch ${url}` : "Fetch URL"),
      toolHumanHttp: (s) => (s ? `HTTP-запрос ${s}` : "HTTP-запрос"),
      toolHumanOpen: (url) => (url ? `Open ${url}` : "Open URL"),
      toolHumanScreenshot: (url) =>
        url ? `Screenshot ${url}` : "Screenshot URL",
      toolHumanBrowserNav: (url) =>
        url ? `Browser · ${url}` : "Browser navigate",
      toolHumanBrowserSnap: "Browser snapshot",
      toolHumanBrowserClick: "Browser click",
      toolHumanBrowserType: "Browser type",
      toolHumanBrowserClose: "Browser close",
      toolHumanDiagnostics: "Diagnostics",
      toolHumanVisionAttached: "Vision · attached screenshot",
      toolHumanVisionPageUrl: "Vision · page URL",
      toolHumanScreenshotExplore: "Explore · screenshot probes",
      toolHumanSpawn: (task) =>
        task ? `Субагент · ${task}` : "Субагент",
      toolSpawnError: (err) => (err ? `ошибка: ${err}` : "ошибка"),
      subagentBadge: (name, role) => {
        const n = String(name || "").trim();
        const r = String(role || "").trim();
        if (n && r && n !== r) return `${r} · ${n}`;
        return n || r || "Субагент";
      },
      subagentUsage: (tokens) =>
        Number(tokens) > 0 ? `${Math.round(Number(tokens))} ток.` : "",
      cancelSubagent: "Отменить субагента",
      subagentsWorking: "Субагенты работают",
      subagentsIdleTitle: "Субагенты",
      subagentsCount: (n) =>
        `${n} ${ruPlural(n, "субагент", "субагента", "субагентов")}`,
      subagentsFinished: (done, total) => `${done}/${total} готово`,
      subagentsMainAgent: "Главный агент",
      subagentsCoordinating: (n) =>
        `Координирует ${n} ${ruPlural(n, "делегированную задачу", "делегированные задачи", "делегированных задач")}`,
      subagentsStatusRunning: "Работает",
      subagentsStatusQueued: "В очереди",
      subagentsStatusDone: "Готово",
      subagentsStatusError: "Ошибка",
      subagentsStatusCancelled: "Отменён",
      subagentsSteps: (n) => `${n} ${ruPlural(n, "шаг", "шага", "шагов")}`,
      subagentsWaitingAgents: (n) =>
        `ждёт ${n} ${ruPlural(n, "агента", "агента", "агентов")}`,
      subagentsStepNo: (n) => `шаг ${n}`,
      subagentsTranscript: "Транскрипт",
      subagentThinking: "думает…",
      subagentCapReadonly: "только чтение",
      subagentCapEdit: "правит файлы",
      subagentCapShell: "shell",
      stopAllSubagents: "Остановить всех",
      stopSubagent: "Остановить",
      toolHumanMcp: (name) => (name ? `MCP · ${name}` : "MCP"),
      toolHumanTool: (name) => name || "Tool",
      toolHumanCreate: (path) => (path ? `Создать ${path}` : "Создать файл"),
      toolHumanAskQuestion: (q) => (q ? `Спросить: ${q}` : "Задать вопрос"),
      questionCardPlaceholder: "Введите свой ответ...",
      questionCardSend: "Отправить",
      questionCardDismiss: "Отменить вопрос",
      questionCardAnswered: (a) => `Ваш ответ: ${a}`,
      toolHumanSubmitExit: "Финальный ответ",
      toolHumanSkill: (name) => (name ? `Скилл · ${name}` : "Скилл"),
      toolHumanActivate: (names) =>
        names ? `Активация · ${names}` : "Активация инструментов",
      toolHumanActivateList: "Каталог инструментов",
      toolHumanApplyPatch: "Применить патч",
      toolMetricLines: "строк",
      toolMetricExit: "exit",
      toolWorking: "Работаю…",
      runWorking: "выполняю",
      runDone: "выполнено",
      /** Тултип: TTFT → всего (напр. «1,2 → 18,6 с»). В сводке — только итог. */
      runTiming: (ttft, total) => `${ttft} → ${total}`,
      /** Единица скорости выходных токенов рядом со временем хода. */
      tokenSpeedUnit: "ток/с",
      toolReading: "Читаю…",
      toolListing: "Смотрю…",
      toolSearching: "Ищу…",
      toolWriting: "Пишу…",
      toolRunning: "Запускаю…",
      toolFetching: "Загружаю…",
      toolOpening: "Открываю…",
      toolMcp: "MCP…",
      toolVision: "Vision…",
      toolExploring: "Исследую…",
      toolKindRead: "чтение",
      toolKindWrite: "запись",
      toolKindReplace: "замена",
      toolKindList: "список",
      toolKindSearch: "поиск",
      toolKindRun: "команда",
      toolKindFetch: "загрузка",
      toolKindOpen: "открытие",
      toolKindMcp: "mcp",
      toolKindVision: "Vision",
      toolKindExplore: "explore",
      toolKindTool: "tool",
      toolTypeCount: (kind, n) => (n > 1 ? `${kind} ×${n}` : kind),
      toolFiles: (n) => {
        const abs = Math.abs(n) % 100;
        const d = abs % 10;
        if (abs > 10 && abs < 20) {
          return `${n} файлов`;
        }
        if (d === 1) {
          return `${n} файл`;
        }
        if (d >= 2 && d <= 4) {
          return `${n} файла`;
        }
        return `${n} файлов`;
      },
      doneImport: (a, u, t) => `Готово: +${a}, обновлено ${u}, всего ${t}.`,
      changedFiles: (n, a, d) => `Изменено файлов: ${n} · +${a} −${d}`,
      commitAndPush: "Закоммитить и запушить",
      commitAndPushShort: "Закоммитить",
      changesTag: "Изменения",
      taskForMode: (label) => `Задача (${label})… (@ — файл)`,
      modePlaceholder: (label) => `${label}… (@ — файл)`,
      failedReadFile: "Не удалось прочитать файл",
      slashModeSwitched: (label) => `Режим: ${label}`,
      slashTddSwitched: (on) => (on ? "Режим TDD: включён" : "Режим TDD: выключен"),
      inputRiskTitle: "Проверьте перед отправкой",
      inputRiskSecrets: (kinds) => `Похоже на секрет: ${kinds}. Он уйдёт провайдеру модели.`,
      inputRiskInjection: "В тексте есть попытка переопределить инструкции (prompt injection) — типично для вставленного текста.",
      inputRiskInvisible: (n) => `Скрытые Unicode-символы: ${n} (zero-width / bidi / tag).`,
      inputRiskDanger: (kinds) => `Разрушительная команда: ${kinds}. Агент может её реально выполнить.`,
      inputRiskMask: "Замаскировать секреты",
      inputRiskStrip: "Убрать скрытые символы",
      inputRiskSendAnyway: "Отправить как есть",
      inputRiskCancel: "Отмена",
      slashInitDefault:
        "Изучи этот репозиторий и создай или обнови файл AGENTS.md в корне workspace. Начни с существующего: если AGENTS.md или похожие файлы для агентов (CLAUDE.md, .cursor/rules) уже есть — сначала прочитай их и обновляй на месте, сохраняя полезные рукописные разделы; чини только устаревшее или отсутствующее, не затирай полезное. Исследуй коротко и по делу — несколько раундов инструментов, не всё дерево: манифесты (package.json и подобные), README, структуру папок верхнего уровня, docs/, конфиги сборки/тестов/CI и 2–3 ключевых entry point. Запиши AGENTS.md как плотный ориентир для кодинг-агента: что за проект (1–2 строки); таблицу «область → где искать» (entry points, основные папки, ключевые файлы); точные команды сборки/запуска/тестов из конфигов; неочевидные заметки про архитектуру/рантайм; соглашения и жёсткие ограничения — особенно что агенту делать НЕЛЬЗЯ; подводные камни и с чего лучше продолжать. Каждая строка — конкретная и неочевидная: без общих слов и пересказа README. Пиши на языке существующих доков (или на языке пользователя, если их нет). Используй write_file или search_replace, затем коротко подтверди в чате, что именно записал.",
      slashInitWithTarget: (target) =>
        `Изучи ${target} в этом репозитории и создай или обнови файл AGENTS.md в корне workspace с фокусом на эту часть. Начни с существующего: если AGENTS.md или похожие файлы для агентов (CLAUDE.md, .cursor/rules) уже описывают эту область — сначала прочитай их и обновляй на месте, сохраняя полезные рукописные разделы. Исследуй коротко и по делу — несколько раундов инструментов, не всё дерево: структуру ${target}, связанные манифесты и конфиги сборки/тестов и 2–3 ключевых файла. Запиши плотный ориентир для кодинг-агента: что делает эта часть (1–2 строки); таблицу «область → где искать» по ${target}; точные команды из конфигов; как эта часть связана с остальным кодом; неочевидные заметки про архитектуру/рантайм; соглашения и жёсткие ограничения — особенно что агенту делать НЕЛЬЗЯ; риски, подводные камни и с чего лучше продолжать. Каждая строка — конкретная и неочевидная: без общих слов и пересказа README. Пиши на языке существующих доков (или на языке пользователя, если их нет). Используй write_file или search_replace, затем коротко подтверди в чате, что именно записал.`,
      slashCompactDefault:
        "Сожми текущий чат в короткое рабочее резюме. Включи: цель, что уже сделано, важные файлы/символы, текущие ограничения, открытые вопросы и точный следующий шаг. Пиши коротко, чтобы по summary можно было сразу продолжить работу.",
      slashCompactWithTarget: (target) =>
        `Сожми текущий чат в короткое рабочее резюме с фокусом на ${target}. Включи: цель, что уже сделано, важные файлы/символы, текущие ограничения, открытые вопросы и точный следующий шаг. Пиши коротко, чтобы по summary можно было сразу продолжить работу.`,
      proposedPlanTitle: "План",
      proposedPlanBuild: "Собрать",
      proposedPlanOpenTab: "Просмотр",
      proposedPlanExpand: "Показать план",
      proposedPlanCollapse: "Скрыть план",
      proposedPlanCodeSection: "Код плана",
      proposedPlanCodeBlock: "Код",
      proposedPlanCodeLines: (n) =>
        n === 1 ? "1 строка" : n < 5 ? `${n} строки` : `${n} строк`,
      proposedPlanCodeToggle: "Показать или скрыть код",
      proposedPlanCopy: "Скопировать план",
      proposedPlanStepsCount: (n) => `${n} ${ruPlural(n, "шаг", "шага", "шагов")}`,
      proposedPlanFilesCount: (n) => `${n} ${ruPlural(n, "файл", "файла", "файлов")}`,
      proposedPlanMissing: (names) => `Не хватает: ${names}`,
      proposedPlanIncompleteHint:
        "В плане нет обязательных разделов — попросите агента дополнить план перед «Собрать».",
      proposedPlanSection_goal: "Цель",
      proposedPlanSection_steps: "Шаги",
      proposedPlanSection_files: "Затронутые файлы",
      proposedPlanSection_verify: "Проверка",
      proposedPlanTruncated: "План обрезан",
      proposedPlanContinue: "Продолжить план",
      proposedPlanContinueHint: "Попросить агента дописать обрезанный план",
      proposedPlanContinuePrompt:
        "План обрезался. Выдай его заново целиком внутри <proposed_plan>…</proposed_plan>, со всеми разделами.",
      proposedPlanEdited: "Изменён в редакторе",
      proposedPlanEditedHint:
        "План.md отличается от карточки — «Собрать» возьмёт версию из редактора.",
      proposedPlanStatusDone: "Выполнен",
      proposedPlanStatusReady: "Готов к сборке",
      proposedPlanStatusStreaming: "Пишется…",
      proposedPlanContextCount: (n) => `${n} ${ruPlural(n, "место", "места", "мест")} в коде`,
      proposedPlanMissingText_verify: "Агент не указал, как проверить изменения",
      proposedPlanComplete: "Дополнить",
      proposedPlanCompletePrompt: (names) =>
        `Дополни план: добавь недостающие разделы (${names}). Выдай план заново целиком внутри <proposed_plan>…</proposed_plan>.`,
      proposedPlanFootHint: "Можно поправить в План.md",
      proposedPlanEditBtn: "Изменить",
      proposedPlanEditHint: "Открыть План.md в редакторе",
      proposedPlanStatusSuperseded: "Заменён",
      proposedPlanImplementBubble: "Собрать план",
      proposedPlanImplementPrefix:
        "Реализуй следующий план точно (компоненты, пути и шаги — как написано, без подмены своими):",
      pluginsSettingFilePath: "путь к файлу",
      openGeneratedFile: "Открыть файл",
      suggestStepsTitle: "Следующие шаги",
      git: "Git",
      backToChat: "К чату",
      gitRefresh: "Обновить",
      gitTabGraph: "Граф",
      gitTabFiles: "Файлы",
      gitTabBranches: "Ветки",
      gitNoCommits: "Коммитов ещё нет.",
      gitNoChanges: "Изменений нет.",
      gitNoBranches: "Веток нет.",
      gitStage: "В индекс",
      gitUnstage: "Из индекса",
      gitDiscard: "Отменить изменения",
      gitStageAll: "Всё в индекс",
      gitUnstageAll: "Всё из индекса",
      gitCommit: "Закоммитить",
      gitCommitPlaceholder: "Сообщение коммита",
      gitCommitMessageRequired: "Введите сообщение коммита",
      gitCreateBranch: "Создать",
      gitNewBranchPlaceholder: "Имя новой ветки",
      gitBranchNameRequired: "Введите имя ветки",
      gitCheckout: "Переключиться",
      gitMerge: "Слить",
      gitRebase: "Rebase",
      gitDelete: "Удалить",
      gitCherryPick: "Cherry-pick",
      gitCherryPickPlaceholder: "Хеш коммита",
      gitMergePlaceholder: "Ветка для слияния",
      gitRebasePlaceholder: "Rebase на ветку",
      gitHashRequired: "Введите хеш коммита",
      gitPush: "Push",
      gitPull: "Pull",
      gitFetch: "Fetch",
      gitReset: "Reset",
      gitRemote: "remote",
      gitDetachedHead: "detached HEAD",
      gitBranchLabel: "Ветка git",
      gitDiffError: "Не удалось загрузить diff",
      gitActionFailed: "Ошибка git",
      gitDone: "Готово",
      gitConfirmTitle: "Подтверждение",
      gitConfirmOk: "OK",
      gitCancel: "Отмена",
      gitConfirmDiscard: (n) =>
        n === 1
          ? "Отменить изменения в 1 файле?"
          : `Отменить изменения в ${n} файлах?`,
      gitConfirmDeleteBranch: (branch) =>
        `Удалить ветку «${branch}»?`,
      gitConfirmReset: (mode, hash) =>
        `Сбросить (${mode}) на ${hash}? Незакоммиченные изменения могут быть потеряны.`,
      worktreeLabel: "Worktree",
      worktreeCopyPath: "Скопировать путь worktree",
      worktreeOpenFolder: "Открыть папку worktree",
      worktreeMerge: "Слить ветку",
      worktreeRemove: "Удалить worktree",
      worktreeCopied: "Путь скопирован",
      worktreeActionFailed: "Ошибка worktree",
      worktreeMergeConfirm: (base) =>
        `Слить ветку этого чата в «${base}»? Основной каталог должен стоять на этой ветке и быть чистым.`,
      worktreeRemoveConfirm:
        "Удалить worktree этого чата? Незакоммиченные правки будут потеряны; ветка останется, если в ней есть невлитые коммиты.",
      worktreeRemoveDirtyConfirm:
        "В worktree есть незакоммиченные правки. Удалить всё равно? Правки будут потеряны безвозвратно.",
      worktree: "Worktree-сессии",
      worktreeNote:
        "Каждый новый чат работает в собственной git worktree и ветке. Слияние и удаление — вручную в панели чата; незакоммиченные правки основного каталога не переносятся.",
      worktreeDirectory: "Каталог worktree",
      worktreeBaseBranch: "Базовая ветка",
      worktreeBranchPrefix: "Префикс ветки",
    }
  };
  let STR = UI_STRINGS[UI_LANG];

  export const t = (key, ...args) => {
    const value = STR[key];
    return typeof value === "function" ? value(...args) : value;
  };

  export function effectiveUiLangFromSetting(setting) {
    if (setting === "ru" || setting === "en") {
      return setting;
    }
    return hostResolvedUiLang === "ru" ? "ru" : "en";
  }

  /** Switch panel chrome language without reloading the IDE / webview. */
  export function applyUiLanguage(nextLang) {
    const lang = nextLang === "ru" ? "ru" : "en";
    const changed = UI_LANG !== lang;
    UI_LANG = lang;
    STR = UI_STRINGS[lang];
    document.documentElement.lang = lang;
    if (!changed) {
      return;
    }
    localizeStaticUi();
    try {
      if (typeof applySelectedMode === "function") {
        applySelectedMode(
          typeof panelState.agentMode === "string" && panelState.agentMode ? panelState.agentMode : "agent",
          { notify: false }
        );
      }
    } catch {
      /* mode helpers may not be ready yet */
    }
    try {
      if (typeof updateReasonPickerVisibility === "function") {
        updateReasonPickerVisibility();
      }
    } catch {
      /* ignore */
    }
    try {
      if (typeof setTddMode === "function" && typeof selectedTddMode === "boolean") {
        setTddMode(selectedTddMode, { notify: false });
      }
    } catch {
      /* ignore */
    }
    try {
      if (typeof forceHarborUiRepaint === "function") {
        forceHarborUiRepaint();
      }
    } catch {
      /* ignore */
    }
  }
  /**
   * Load-time side effects of 01-bootstrap-i18n.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init01BootstrapI18n() {

  if (typeof state.draftPrompt !== "string") {
    state.draftPrompt = "";
  }
  if (!state.draftPromptByChat || typeof state.draftPromptByChat !== "object") {
    state.draftPromptByChat = {};
  }
  if (!state.modelByChat || typeof state.modelByChat !== "object") {
    state.modelByChat = {};
  }
  if (!state.modeByChat || typeof state.modeByChat !== "object") {
    state.modeByChat = {};
  }
  if (!state.reasonByChat || typeof state.reasonByChat !== "object") {
    state.reasonByChat = {};
  }
  if (!state.tddByChat || typeof state.tddByChat !== "object") {
    state.tddByChat = {};
  }
  if (typeof state.agentsRailOpen !== "boolean") {
    state.agentsRailOpen = false;
  }  }


