/**
 * Harbor Agents — webview ↔ host message contract.
 * Shared by VS Code webview and JetBrains JCEF (via __harborHost).
 *
 * Protocol version bumps when a breaking rename is required.
 * Additive new `type` values do not require a version bump.
 */
export const HARBOR_HOST_PROTOCOL_VERSION = 1 as const;

/** Injected by JetBrains JCEF bridge; absent in VS Code (falls back to acquireVsCodeApi). */
export interface HarborHostApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

export type HarborHostGlobal = typeof globalThis & {
  __harborHost?: HarborHostApi;
};

export type ChatSearchScope = "all" | "current";
export type ChatSearchRole = "all" | "user" | "assistant";
export type ChatSearchDate = "any" | "today" | "week" | "month";

export interface IncomingAttachment {
  name: string;
  mimeType?: string;
  /** data URL or absolute path depending on host */
  dataUrl?: string;
  path?: string;
  size?: number;
}

/** Webview → host (IDE bridge / sidecar). */
export type WebviewToHost =
  | { type: "ready"; surface?: "panel" | "settings" }
  /**
   * Ack from the panel: the initial `init`/`settings` payload arrived and
   * rendered. Lets a host that retries `ready`/state after a dropped delivery
   * (JCEF OSR can lose `executeJavaScript`) stop retrying.
   */
  | { type: "initApplied"; surface?: "panel" | "settings" }
  | {
      type: "send";
      text: string;
      model: string;
      agentMode?: string;
      reasoningEffort?: string;
      attachments?: IncomingAttachment[];
      hideUser?: boolean;
      /** Queued send from the webview — echoed back as `sendAccepted`. */
      clientSendId?: string;
      /** True when the turn runs in TDD mode. */
      tddMode?: boolean;
    }
  | { type: "regenerate"; agentMode?: string; reasoningEffort?: string }
  | {
      type: "editUserMessage";
      index: number;
      /** Count of user rows before the target in the webview cache. */
      userOrdinal?: number;
      text: string;
      model: string;
      agentMode?: string;
      reasoningEffort?: string;
      attachments?: IncomingAttachment[];
    }
  | { type: "stop"; chatId?: string }
  | { type: "newChat" }
  /** Composer opened a chat with no ghost-text suggestion: ask for a fresh one. */
  | { type: "requestPromptSuggestion"; chatId: string }
  | { type: "newAgent" }
  /** Worktree Sessions (SDD-WT-001): manual lifecycle actions for a chat's worktree. */
  | {
      type: "worktreeAction";
      chatId?: string;
      action: "openFolder" | "reveal" | "copyPath" | "merge" | "remove";
      /** Confirm removal of a worktree with uncommitted changes. */
      force?: boolean;
      /** Explicit branch-deletion choice for `remove`. */
      deleteBranch?: boolean;
    }
  | { type: "openAgent"; agentId: string }
  | { type: "showAgents" }
  | { type: "showArchive" }
  | { type: "showSettings" }
  | { type: "closeSettings" }
  | { type: "saveSettings"; settings: Record<string, unknown> }
  | { type: "saveModes"; modes: unknown }
  | { type: "renameAgent"; agentId: string; name: string }
  | { type: "archiveAgent"; agentId: string }
  | { type: "restoreAgent"; agentId: string }
  | { type: "deleteAgent"; agentId: string }
  | { type: "deleteAllArchived" }
  | { type: "modelChanged"; model: string; chatId?: string }
  | { type: "modeChanged"; mode: string; chatId?: string }
  | {
      type: "reasoningEffortChanged";
      reasoningEffort: string;
      chatId?: string;
    }
  | { type: "openFile"; path: string; line?: number }
  /** HTML-артефакт (render_artifact): открыть в системном браузере, не в IDE. */
  | { type: "openArtifact"; path: string }
  | { type: "openFileDiff"; path: string }
  | {
      type: "openPlanMarkdown";
      text: string;
      reveal?: "editor" | "preview";
      /** Card «Edit»: reveal the existing Plan.md as is (keep user edits). */
      keepExisting?: boolean;
    }
  | {
      type: "requestLivePlanForBuild";
      requestId: string;
      fallbackText?: string;
    }
  | { type: "commitAndPush"; paths: string[] }
  | { type: "openScm" }
  | { type: "openExternal"; url: string }
  | { type: "pickAttachments"; imagesOnly?: boolean }
  | { type: "attachUris"; uris: string[]; dropId?: string }
  | { type: "attachFiles"; files: IncomingAttachment[] }
  | { type: "searchFiles"; query: string; requestId: string }
  | {
      type: "searchChat";
      query: string;
      requestId: string;
      scope?: ChatSearchScope;
      role?: ChatSearchRole;
      date?: ChatSearchDate;
    }
  | {
      type: "openSearchHit";
      agentId: string;
      messageIndex: number;
      chatId?: string;
    }
  | { type: "copyText"; text: string }
  | { type: "requestClipboardText"; requestId: string }
  | { type: "chatScroll"; chatId: string; scrollTop: number }
  | { type: "branchFromMessage"; messageIndex: number }
  | { type: "switchBranch"; chatId: string }
  | { type: "deleteBranch"; chatId: string }
  | { type: "figmaConnect" }
  | { type: "figmaDisconnect" }
  | { type: "figmaConnectPat"; token: string }
  | { type: "figmaRefreshStatus" }
  | { type: "mcpRefreshList" }
  | {
      type: "mcpUpsertServer";
      server: {
        id?: string;
        name: string;
        transport: "stdio" | "http";
        command?: string;
        argsText?: string;
        envText?: string;
        cwd?: string;
        url?: string;
        bearerToken?: string;
        enabled?: boolean;
        connect?: boolean;
      };
    }
  | { type: "mcpDeleteServer"; id: string }
  | { type: "mcpSetEnabled"; id: string; enabled: boolean }
  | { type: "skillsRefreshList" }
  | {
      type: "skillsSetSourceEnabled";
      source: "workspace" | "global" | "extra";
      enabled: boolean;
      path?: string;
    }
  | { type: "skillsRemoveDirectory"; path: string }
  | { type: "skillsOpenPath"; path: string }
  | { type: "pluginsRefreshList" }
  | { type: "pluginsInstall"; spec: string; scope: "global" | "workspace" }
  | { type: "pluginsSetEnabled"; name: string; enabled: boolean }
  | { type: "pluginsUninstall"; name: string }
  | { type: "pluginsOpenPath"; path: string }
  | { type: "pluginsSaveSettings"; name: string; values: Record<string, unknown> }
  | {
      /** Read a custom notification sound file as a data URL (panel sound settings). */
      type: "soundFileRead";
      requestId: string;
      path: string;
    }
  | {
      type: "listProviderModels";
      requestId: string;
      providerId: string;
      baseUrl?: string;
      apiKey?: string;
      rejectUnauthorized?: boolean;
      caBundlePath?: string;
    }
  // --- agent / session lifecycle (VS Code panel) ---
  | { type: "duplicateAgent"; agentId: string }
  | { type: "pinAgent"; agentId: string; pinned: boolean }
  // --- checkpoints ---
  | {
      type: "compareCheckpoint";
      chatId?: string;
      checkpointRunCount?: number;
    }
  | {
      type: "restoreCheckpoint";
      chatId?: string;
      checkpointRunCount?: number;
    }
  | {
      /** Cancel one active sub-agent of the chat (FR-COORD-03). */
      type: "cancelSubagent";
      chatId?: string;
      agentId: string;
    }
  | {
      /** Cancel every active/queued sub-agent of the chat («Stop all»). */
      type: "cancelSubagents";
      chatId?: string;
    }
  // --- composer / send pipeline ---
  | { type: "requestClipboardImage" }
  | { type: "requestLivePlanStatus" }
  | {
      type: "tddChanged";
      tddMode: boolean;
      chatId?: string;
    }
  /** Debug echo of the ghost-text suggestion state; consumed by the host log. */
  | { type: "promptSuggestionDebug"; text: string }
  // --- IDE bridge (JetBrains JCEF) ---
  /** CSS cursor the webview settled on; lets JCEF chrome follow pointer intent. */
  | { type: "jcefChrome"; cursor: string }
  /** Webview layout changed in a way JCEF must repaint around. */
  | { type: "uiRepaint" }
  /** Ask the host to send current auth status for one provider / all of them. */
  | { type: "providerAuthStatusRequest"; providerId?: string }
  /**
   * Sign-in requested from a provider card: plugin `command` (`providerId`
   * selects the plugin script) or the built-in Keycloak flow (no id).
   */
  | { type: "gennadiyLogin"; providerId?: string }
  // --- VS Code host surface ---
  /** The user answered a tool-approval prompt. */
  | { type: "toolApprovalResult"; requestId: string; approved: boolean }
  /**
   * The user answered (or dismissed) the `ask_question` card.
   * `answer: null` = dismissed / cancelled.
   */
  | { type: "askQuestionResult"; requestId: string; answer: string | null }
  // --- Git panel (desktop / VS Code) ---
  | { type: "gitPanelRequest" }
  | { type: "gitShowCommit"; hash: string }
  | { type: "gitStagePaths"; paths: string[]; stage: boolean }
  | { type: "gitDiscardPaths"; paths: string[] }
  | { type: "gitCommit"; message: string; paths?: string[]; amend?: boolean }
  | { type: "gitCheckoutBranch"; name: string }
  | { type: "gitCreateBranch"; name: string; startPoint?: string }
  | { type: "gitDeleteBranch"; name: string; force?: boolean }
  | { type: "gitMergeBranch"; name: string }
  | { type: "gitRebaseBranch"; name: string }
  | { type: "gitCherryPick"; hash: string }
  | { type: "gitReset"; hash: string; mode: "soft" | "mixed" | "hard" }
  | { type: "gitPush"; setUpstream?: boolean }
  | { type: "gitPull" }
  | { type: "gitFetch" };

// ---------------------------------------------------------------------------
// Host -> webview payload shapes.
//
// Derived from how the host builds each message (src/agentPanelProvider.ts,
// src/headlessPanelHost.ts) and which properties the webview reads
// (media/src/panel/20-message-router.js). A variant stays closed unless the
// host really spreads an open object into it (`init`, `step`, `idle`, ...) —
// those keep an index signature so the union stays assignable.
// ---------------------------------------------------------------------------

/** One chat message row as painted by the webview. */
export interface UiMessageLike {
  role: string;
  text?: string;
  ts?: string | number;
  model?: string;
  detail?: unknown;
  reasoning?: unknown;
  attachments?: unknown;
  step?: unknown;
}

/** One model row in the composer's model picker. */
export interface UiModelLike {
  id: string;
  label?: string;
  provider?: string;
  providerId?: string;
  disabled?: boolean;
}

/** One agent row in the agents rail / archive list. */
export interface UiAgentLike {
  id: string;
  name?: string;
  active?: boolean;
  pinned?: boolean;
  archived?: boolean;
  preview?: string;
  time?: string;
  /** Short model label of the agent's active chat (shown in the hover card). */
  model?: string;
  /** Last activity timestamp (ms) — formatted into the hover card's date. */
  ts?: number;
  /** Mode id of the agent's active chat (`agent` / `plan` / `ask` / custom). */
  mode?: string;
  /** Run state of the agent (`running` / `question` / `error` / `success`). */
  runState?: string;
  /** No messages yet — a fresh chat. */
  empty?: boolean;
  /** Project folder name the agent's chat runs in (worktree folder if any). */
  folder?: string;
  /** Worktree branch bound to the agent's active chat (SDD-WT-001). */
  worktreeBranch?: string;
  worktreeState?: UiWorktreeState["state"];
  /** Worktree directory path bound to the agent's active chat. */
  worktreePath?: string;
}

/** Compact state of a chat's git worktree (SDD-WT-001). */
export interface UiWorktreeState {
  branch: string;
  path: string;
  baseRef: string;
  state: "ready" | "creating" | "missing" | "removed" | "error";
  dirty?: boolean;
  unmergedCommits?: number;
  error?: string;
}

/** The sticky status line snapshot carried on `init` / `showChat`. */
export interface UiStatusLike {
  text?: string;
  hidden?: boolean;
  phase?: string;
  modelLabel?: string;
}

/**
 * Panel color theme: `auto` follows the IDE theme, `dark` / `light` force
 * one palette (Settings → Appearance).
 */
export type UiAppearanceTheme = "auto" | "dark" | "light";

/**
 * Panel accent brightness: `soft` (calm, near-monochrome accents) or
 * `mid` (the moderate gradient accents from the mockup).
 */
export type UiAppearanceBrightness = "soft" | "mid";

/**
 * Panel backdrop: `aurora` paints the soft glow + grid wash behind the chat
 * (as on the landing page), `none` keeps the plain editor background.
 */
export type UiAppearanceBackdrop = "aurora" | "none";

/**
 * The large state snapshot the webview gets on `init` and `showChat`. Both
 * messages are built from the same fields, so they share this shape.
 */
export interface ChatSurfaceState {
  models?: UiModelLike[];
  selectedModel?: string;
  selectedMode?: string;
  selectedTddMode?: boolean;
  selectedReasoningEffort?: string;
  uiMessages?: UiMessageLike[];
  busy?: boolean;
  runStartedAt?: number;
  canRegenerate?: boolean;
  screen?: string;
  agentId?: string;
  agentName?: string;
  chatId?: string;
  chatTitle?: string;
  /** Project (workspace folder) name shown in the chat header breadcrumb. */
  workspaceName?: string;
  contextUsed?: number;
  contextMax?: number;
  contextBreakdown?: unknown;
  fontSize?: number;
  /** Chat column width override in px; 0 / absent = the CSS default. */
  chatMaxWidth?: number;
  /** Panel theme override (Settings → Appearance); absent = `auto`. */
  appearanceTheme?: UiAppearanceTheme;
  /** Panel accent brightness (Settings → Appearance); absent = `soft`. */
  appearanceBrightness?: UiAppearanceBrightness;
  /** Panel backdrop (Settings → Appearance); absent = `aurora`. */
  appearanceBackdrop?: UiAppearanceBackdrop;
  scrollTop?: number;
  highlightMessageIndex?: number;
  branches?: unknown[];
  status?: UiStatusLike | null;
  /** Current git branch of the workspace (optional). */
  gitBranch?: string;
  /** Git worktree bound to the active chat (SDD-WT-001). */
  worktree?: UiWorktreeState;
  /** True when the workspace is inside a git work tree. */
  gitAvailable?: boolean;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalCacheReadTokens?: number;
  totalCacheWriteTokens?: number;
  lastPromptTokens?: number;
  lastCacheReadTokens?: number;
}

/** IDE host -> webview. */
export type HostToWebview =
  | ({ type: "init" } & ChatSurfaceState & { [key: string]: unknown })
  | ({ type: "showChat" } & ChatSurfaceState & { [key: string]: unknown })
  | { type: "showAgents"; busy?: boolean; runStartedAt?: number }
  | { type: "showArchive"; busy?: boolean; runStartedAt?: number }
  | {
      type: "showSettings";
      openMcp?: boolean;
      settingsCategory?: string;
      busy?: boolean;
      runStartedAt?: number;
    }
  | { type: "uiFontSize"; fontSize: number }
  | { type: "uiChatMaxWidth"; chatMaxWidth: number }
  | {
      type: "uiAppearance";
      appearanceTheme?: UiAppearanceTheme;
      appearanceBrightness?: UiAppearanceBrightness;
      appearanceBackdrop?: UiAppearanceBackdrop;
    }
  | {
      type: "agentsList";
      agents: UiAgentLike[];
      archivedCount: number;
      activeAgentId?: string;
      screen?: string;
    }
  | { type: "worktreeState"; chatId: string; worktree?: UiWorktreeState }
  | {
      type: "worktreeResult";
      chatId: string;
      action: string;
      ok: boolean;
      message: string;
      /** Removal refused: worktree has uncommitted changes, retry with `force`. */
      needsForce?: boolean;
      worktree?: UiWorktreeState;
    }
  | {
      type: "archiveList";
      agents: UiAgentLike[];
      screen?: string;
    }
  | {
      type: "append";
      role: string;
      text: string;
      chatId?: string;
      attachments?: unknown;
      detail?: unknown;
      reasoning?: unknown;
      step?: unknown;
    }
  | { type: "assistantDelta"; text: string; chatId?: string }
  | {
      type: "assistantDone";
      text?: string;
      ts?: string | number;
      chatId?: string;
      model?: string;
      modelLabel?: string;
      reasoning?: unknown;
      [key: string]: unknown;
    }
  | { type: "assistantStreamClear"; chatId?: string }
  | { type: "reasoning"; text: string; chatId?: string }
  // --- core turn-event forwarding ---
  //
  // FORMAT DRIFT (kept deliberately; unification is a separate task): the turn
  // event stream is declared in TWO wire formats — `turnStep` / `turnDelta` /
  // `turnReasoning` (VS Code core `turn.*` event forwarding) and `step` /
  // `assistantDelta` / `reasoning` (the direct stream produced by the headless
  // host and the VS Code turn runner). Both are legal: the panel routes each
  // pair into the same handler (media/src/panel/20-message-router.js has paired
  // `case`s), so one turn may arrive in either format. Do NOT unify them here.
  // NEW CODE MUST USE `step` / `assistantDelta` / `reasoning` — every live host
  // produces that format today (VS Code turn runner, headless host, JetBrains
  // bridge relays `assistantDelta`), so it is the de-facto main line.
  | {
      type: "turnStep";
      stepId?: string;
      chatId?: string;
      durationMs?: number;
      runDurationMs?: number;
      runOutputTokens?: number;
      ttftMs?: number;
      [key: string]: unknown;
    }
  | {
      type: "turnDelta";
      text: string;
      chatId?: string;
      reasoning?: unknown;
      final?: boolean;
    }
  | { type: "turnReasoning"; text: string; chatId?: string }
  /** Fullscreen editor tab opened/closed — the panel widens its reading column. */
  | { type: "fullscreenState"; enabled: boolean }
  | {
      type: "status";
      text?: string;
      chatId?: string;
      hidden?: boolean;
      phase?: string;
      modelLabel?: string;
    }
  | { type: "idle"; chatId?: string; [key: string]: unknown }
  | { type: "stopped"; chatId?: string }
  | {
      type: "review";
      files?: unknown[];
      showScm?: boolean;
      [key: string]: unknown;
    }
  | {
      type: "runFailed";
      text?: string;
      chatId?: string;
      detail?: unknown;
    }
  | { type: "runFinished"; outcome: string; chatId?: string }
  | {
      type: "runDuration";
      runDurationMs: number;
      ttftMs?: number;
      runOutputTokens?: number;
      chatId?: string;
    }
  | {
      type: "step";
      stepId?: string;
      chatId?: string;
      durationMs?: number;
      runDurationMs?: number;
      runOutputTokens?: number;
      ttftMs?: number;
      [key: string]: unknown;
    }
  | {
      type: "contextUsage";
      used?: number;
      max?: number;
      totalInputTokens?: number;
      totalOutputTokens?: number;
      totalCacheReadTokens?: number;
      totalCacheWriteTokens?: number;
      promptTokens?: number;
      cacheReadTokens?: number;
      breakdown?: unknown;
      [key: string]: unknown;
    }
  | {
      type: "modelsUpdated";
      models: UiModelLike[];
      selectedModel?: string;
      selectedReasoningEffort?: string;
    }
  | { type: "modesUpdated"; modes: unknown }
  | { type: "mcpServers"; servers: unknown[] }
  | { type: "mcpNotice"; text: string }
  | {
      type: "skillsList";
      skills?: unknown[];
      directories?: unknown[];
      enabled?: boolean;
      [key: string]: unknown;
    }
  | {
      type: "pluginsList";
      plugins?: unknown[];
      stateFile?: string;
      [key: string]: unknown;
    }
  | {
      type: "pluginsInstallResult";
      ok: boolean;
      name?: string;
      version?: string;
      replaced?: boolean;
      rootDir?: string;
      error?: string;
    }
  | { type: "figmaStatus"; status: unknown }
  | { type: "figmaNeedsConnect"; chatId?: string }
  | { type: "attachmentsAdded"; attachments: unknown[] }
  | { type: "fileSearchResults"; requestId: string; files: unknown[] }
  | {
      type: "chatSearchResults";
      requestId: string;
      hits: unknown[];
    }
  | { type: "providerConnStatus"; status: unknown }
  | {
      type: "providerAuthStatus";
      providerId: string;
      signedIn: boolean | null;
      pending?: boolean;
      email?: string;
      expiresAt?: number;
      error?: string;
    }
  | {
      type: "soundFileData";
      requestId: string;
      ok: boolean;
      dataUrl?: string;
      error?: string;
    }
  | {
      type: "soundPrefsUpdated";
      prefs: Record<string, unknown>;
    }
  | {
      type: "providerModelsListed";
      requestId: string;
      providerId: string;
      models: unknown[];
      error?: string;
    }
  | { type: "copied" }
  | { type: "clipboardText"; requestId: string; text: string }
  | { type: "openChatSearch" }
  | {
      type: "messagesReplaced";
      uiMessages: UiMessageLike[];
      selectedModel?: string;
      canRegenerate?: boolean;
    }
  | {
      type: "regenerateState";
      canRegenerate: boolean;
      selectedModel?: string;
    }
  | { type: "scmButtons"; reviews: unknown[]; chatId?: string }
  | {
      type: "agentRenamed";
      agentId: string;
      name: string;
      branches?: unknown[];
    }
  | { type: "promptSuggestion"; chatId: string; text: string }
  | { type: "livePlanForBuild"; requestId: string; text: string }
  | { type: "insertComposerText"; text: string }
  | { type: "insertComposerSelection"; selection: unknown }
  | { type: "insertComposerMentions"; paths: string[] }
  // --- attachments / clipboard round-trips ---
  /** The host found no readable URIs for a drop; the panel falls back to its own File objects. */
  | { type: "attachUrisEmpty"; dropId?: string }
  /** Reply to `requestClipboardImage`; `found: false` triggers the paste fallback. */
  | { type: "clipboardImageResult"; requestId?: string; found?: boolean }
  // --- settings / commands ---
  | { type: "settings"; settings: Record<string, unknown> }
  /**
   * Result of `saveSettings` (FR-MOD-02): `ok: false` (validation abort or a
   * failed write) carries a human-readable reason — the panel shows it
   * instead of an optimistic «Saved».
   */
  | { type: "settingsSaveResult"; ok: boolean; error?: string }
  | {
      type: "slashCommandsList";
      commands: Array<{
        name: string;
        description?: string;
        source?: string;
        [key: string]: unknown;
      }>;
    }
  // --- composer / send pipeline ---
  /** The IDE intercepted Ctrl/Cmd+C — the webview copies its own selection. */
  | { type: "copySelection" }
  | { type: "livePlanStatus"; text?: string }
  /** The host accepted a queued send; lets the panel drop its pending placeholder. */
  | { type: "sendAccepted"; chatId?: string; clientSendId: string }
  /**
   * SCM discard confirmed — commit/discard actions stay disabled until the run
   * posts `idle`. Mirrors the SCM strip's busy state on the host.
   */
  | { type: "discardStarted"; chatId?: string }
  /** SCM discard aborted (no chat, a run is active, or the user kept changes). */
  | { type: "discardCancelled"; chatId?: string }
  /**
   * `ask_question` tool: render the interactive question card above the
   * composer. The panel answers with `askQuestionResult`.
   */
  | {
      type: "askQuestion";
      requestId: string;
      chatId?: string;
      question: string;
      options?: Array<{ label: string; description?: string }>;
    }
  // --- Git panel (desktop / VS Code) ---
  | { type: "gitPanelData"; state: GitPanelState }
  | { type: "gitCommitDiff"; hash: string; text: string; error?: string }
  | {
      type: "gitOpResult";
      action: string;
      ok: boolean;
      error?: string;
      output?: string;
    };

/** One decoration token parsed from `git log --format=%D`. */
export interface GitGraphRef {
  raw: string;
  kind: "head" | "branch" | "remote" | "tag" | "other";
  name: string;
}

export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  date: string;
  subject: string;
  refs: GitGraphRef[];
}

export interface GitGraphNode extends GitGraphCommit {
  row: number;
  column: number;
}

export interface GitGraphEdge {
  fromRow: number;
  fromColumn: number;
  toRow: number;
  toColumn: number;
  firstParent: boolean;
}

export interface GitGraphLaneRow {
  lanes: Array<string | null>;
}

export interface GitGraphLayout {
  nodes: GitGraphNode[];
  edges: GitGraphEdge[];
  laneRows: GitGraphLaneRow[];
  columnCount: number;
}

export interface GitBranchInfo {
  name: string;
  current: boolean;
  remote: boolean;
  upstream?: string;
}

export interface GitStatusFile {
  path: string;
  origPath?: string;
  /** Two-char porcelain code, e.g. ` M`, `M `, `??`, `R `. */
  status: string;
  index: string;
  worktree: string;
}

export interface GitPanelState {
  head?: string;
  branches: GitBranchInfo[];
  files: GitStatusFile[];
  layout: GitGraphLayout;
  error?: string;
}

/** JSON-RPC methods: JetBrains Kotlin ↔ Node sidecar. */
export type SidecarMethod =
  | "ping"
  | "session.get"
  | "session.save"
  | "turn.start"
  | "turn.abort"
  | "config.get"
  | "config.set"
  | "mcp.list"
  | "mcp.refresh"
  | "commit.andPush"
  | "commit.message"
  | "webview.handle"
  // --- sidecar plumbing used by the desktop host / JetBrains shell ---
  /** Reveal the chat panel for the current workspace. */
  | "webview.reveal"
  /** Proxy one HTTP fetch through the Node sidecar (browser proxy). */
  | "browser.proxy"
  /** Reply to a `host.ideRequest` notification (code_nav / rename_symbol). */
  | "ide.response"
  /** Scheduled turn (desktop scheduler) — `turn.start` plus task identity. */
  | "scheduler.turn"
  /** Abort one scheduled run by `taskId`. */
  | "scheduler.abort";

export type SidecarEventName =
  | "turn.step"
  | "turn.delta"
  | "turn.reasoning"
  | "turn.review"
  | "turn.idle"
  | "turn.failed"
  /**
   * Second `turn.start` while a turn is already running: the request is
   * rejected with `code: "turnBusy"` and the running turn is NOT aborted —
   * the host decides (`turn.abort` or wait for `turn.idle`).
   */
  | "turn.busy"
  | "hostToWebview"
  | "vfs.refresh"
  // --- host.* notifications: the sidecar asks the IDE host to act ---
  /** Open a URL in the system browser. */
  | "host.openExternal"
  /** Run a tool-approval prompt; answered as the `toolApprovalResult` message. */
  | "host.requestToolApproval"
  /** IDE-side request (code_nav / rename_symbol) — answered with `ide.response`. */
  | "host.ideRequest";

export interface SidecarRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: SidecarMethod | string;
  params?: unknown;
}

export interface SidecarResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface SidecarNotification {
  jsonrpc: "2.0";
  method: SidecarEventName | string;
  params?: unknown;
}

export function isWebviewToHost(msg: unknown): msg is WebviewToHost {
  return (
    !!msg &&
    typeof msg === "object" &&
    typeof (msg as { type?: unknown }).type === "string"
  );
}

// ---------------------------------------------------------------------------
// Domain types — the chat/session model shared by the IDE host and the webview.
//
// Declared here as the single source of truth and re-exported under the same
// names by `src/sessionStore.ts` (host) and `media/src/panel/types/domain.ts`
// (webview) — the same arrangement as the message contract above.
//
// `UiMessageRole` / `UiMessageStep` / `UiMessage` are verbatim moves from
// `src/sessionStore.ts`; `MessageAttachment` (`src/attachments.ts`) and
// `TodoStepItem` / `ToolStepMetrics` (`src/agentSteps.ts`) are the small shapes
// they stand on and moved along. Field sets are unchanged. Those host modules
// still carry their own structurally identical copies (they were out of scope
// for the move), so keep the shapes in sync by hand.
// ---------------------------------------------------------------------------

/** Attachment kind — mirrors `AttachmentKind` in `src/attachments.ts`. */
export type AttachmentKind = "image" | "file";

/** Метаданные вложения — без тяжёлых payload в store. */
export interface MessageAttachment {
  id: string;
  kind: AttachmentKind;
  name: string;
  mime: string;
  /** Путь относительно корня workspace */
  path?: string;
  /** Путь относительно ExtensionContext.storageUri */
  storageKey?: string;
  size?: number;
  /** Только на wire / в webview, не в workspaceState */
  dataBase64?: string;
  /** Только для UI-превью, не в workspaceState */
  previewDataUrl?: string;
}

/** Пункты плана `update_todo`, отображаемые как карточка прогресса. */
export interface TodoStepItem {
  title: string;
  status: "pending" | "in_progress" | "done";
  /** Owner of the step on the shared board: "main" or a child agentId. */
  owner?: string;
}

/** Task status reported by `update_spec_progress`. */
export type SpecTaskStatus = "pending" | "in_progress" | "done";

/** One task of an SDD spec (`docs/sdd/<slug>/tasks.md`). */
export interface SpecProgressTask {
  id: string;
  title: string;
  status: SpecTaskStatus;
  /** 1-based line in tasks.md (click opens the file there). */
  line?: number;
}

export interface SpecPhaseProgress {
  name: string;
  tasks: SpecProgressTask[];
}

/** Full SDD spec progress snapshot rendered by the composer spec widget. */
export interface SpecProgressSnapshot {
  specId?: string;
  slug: string;
  title?: string;
  tasksPath?: string;
  phases: SpecPhaseProgress[];
  done: number;
  total: number;
  updatedAt?: number;
}

/** One `suggest_next_steps` item — a button under the assistant message. */
export interface NextStepItem {
  /** Button caption (plain text, no markdown). */
  label: string;
  /** The message sent as the user turn when the button is clicked. */
  prompt: string;
}

/**
 * Структурированные метрики, извлечённые из результата инструмента,
 * чтобы webview мог выводить точные однострочные подписи (пути, число
 * совпадений, коды выхода и т.д.) без повторного разбора «непрозрачного»
 * JSON из `resultPreview`.
 */
export interface ToolStepMetrics {
  /** Разрешённые пути файлов для read_files / editor. */
  files?: string[];
  /** Всего строк прочитано по всем файлам (read_files). */
  lines?: number;
  /** Число найденных совпадений (search_codebase). */
  matches?: number;
  /** Код выхода процесса (run_commands); присутствует только при обнаруженной ошибке. */
  exitCode?: number;
  /** Первые строки stderr / хвост ошибки (run_commands при сбое). */
  errorOut?: string;
  /** editor: true, когда файл был создан, а не изменён. */
  created?: boolean;
  /** http_request: URL / метод запроса и код ответа. */
  httpUrl?: string;
  httpMethod?: string;
  httpStatus?: number;
}

export type UiMessageRole =
  | "user"
  | "assistant"
  | "system"
  | "tool"
  | "error"
  | "review";

/** Persisted structured step for tool / compaction / retry replay in the webview. */
export interface UiMessageStep {
  stepId: string;
  kind:
    | "tool"
    | "compaction"
    | "checkpoint"
    | "retry"
    | "thinking"
    | "text"
    | "todo"
    | "spec"
    | "reflection";
  toolCallId?: string;
  name?: string;
  argsPreview?: string;
  status?: "queued" | "running" | "done" | "error";
  resultPreview?: string;
  text?: string;
  attempt?: number;
  maxAttempts?: number;
  metrics?: ToolStepMetrics;
  checkpointRunCount?: number;
  /** `update_todo` plan items rendered as a progress card. */
  steps?: TodoStepItem[];
  /** `update_spec_progress` snapshot for the composer spec widget. */
  specProgress?: SpecProgressSnapshot;
  /** `suggest_next_steps` buttons rendered under the assistant message. */
  nextSteps?: NextStepItem[];
  /** Full turn duration (ms), stamped by the host on the last tool step. */
  runDurationMs?: number;
  /** Output tokens of the turn (sum of per-call completion tokens). */
  runOutputTokens?: number;
  /** Per-tool wall-clock duration (ms), from runtime TurnTiming. */
  durationMs?: number;
  /** Time-to-first-token (ms) for the turn, stamped with runDurationMs. */
  ttftMs?: number;
  /** Root `spawn_agent` toolCallId for nested sub-agent steps. */
  parentToolCallId?: string;
  /** Spawned child agent identity (`sub-<n>`) for nested steps / spawn card. */
  agentId?: string;
  agentName?: string;
  agentRole?: string;
  agentDepth?: number;
  /** Model label the child runs on (same model as its parent). */
  agentModel?: string;
  /** Child usage summary attached to the spawn card (not root context). */
  agentUsage?: { outputTokens?: number; durationMs?: number };
}

export interface UiMessage {
  role: UiMessageRole;
  text: string;
  attachments?: MessageAttachment[];
  /** Thinking / reasoning text (Kimi etc.), shown as a collapsible block. */
  reasoning?: string;
  /** Structured agent step (tool cards, compaction, retry) for history replay. */
  step?: UiMessageStep;
  /** Chat mode at send time (agent / plan / ask) — colors user bubble border. */
  mode?: string;
  /**
   * Engine the Auto mode resolved for this turn ("agent"/"plan"/"ask").
   * Present only when the picker was on auto — drives the «Авто → …» chip.
   */
  autoResolvedMode?: string;
  /**
   * Full provider/gateway payload for `error` bubbles.
   * Short `text` is shown by default; webview reveals this via the ? control.
   */
  detail?: string;
  /**
   * Full turn wall-clock duration (ms) for this assistant message.
   * Stamped by the host when the turn succeeds; shown as a small label
   * after the assistant bubble and persisted across chat switches.
   */
  runDurationMs?: number;
  /**
   * Time-to-first-token (ms) for this turn — send → first streamed token.
   * Stamped with runDurationMs; used in the status line / group summary.
   */
  ttftMs?: number;
  /**
   * Выходные токены этого хода (сумма completion tokens всех вызовов модели).
   * Штампуется вместе с runDurationMs — рядом со временем ответа показывается
   * скорость генерации («18,6 с · 62 ток/с»).
   */
  runOutputTokens?: number;
  /**
   * Когда сообщение появилось (ms). user — отправка, assistant — финал.
   * Подпись под ответом и разделители по времени в ленте.
   */
  ts?: number;
  /** Модель, ответившая этим сообщением (id) — подпись под ответом. */
  model?: string;
}
