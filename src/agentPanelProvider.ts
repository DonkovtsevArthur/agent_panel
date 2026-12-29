import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { randomBytes, randomUUID } from "crypto";
import {
  IncomingAttachment,
  MessageAttachment,
  attachmentsFromUris,
  enrichAttachmentsForUi,
  persistIncomingAttachments,
  pickWorkspaceAttachments,
  stripAttachmentPayload,
  stripUiAttachmentPayloads,
} from "./attachments";
import {
  getConfig,
  getContextWindow,
  getEnabledModels,
  getModeById,
  getResolvedModes,
  modelDisplayLabel,
  normalizeModelRequestOptions,
  clampUiFontSize,
  clampChatMaxWidth,
  normalizeAppearanceTheme,
  normalizeAppearanceBrightness,
  normalizeAppearanceBackdrop,
  resolveModelEndpoint,
  resolveProviderEndpoint,
  resolveModelReasoningEffort,
  resolveModelReasoningEffortLevels,
  resolveModelSupportsReasoningEffort,
  resolveModelSupportsVision,
  resolveProviderProbeUrl,
} from "./config";
import {
  clampReasoningEffortToLevels,
  normalizeReasoningEffort,
  type ReasoningEffortLevel,
} from "./reasoningEffort";
import {
  gitCheckoutBranch,
  gitCherryPick,
  gitCommit,
  gitCreateBranch,
  gitDeleteBranch,
  gitDiscardPaths,
  gitFetch,
  gitMergeBranch,
  gitPull,
  gitPush,
  gitRebaseBranch,
  gitReset,
  gitStagePaths,
  readCommitDiff,
  readGitPanelState,
} from "./gitPanel";
import type { GitCommandResult } from "./gitPanel";
import { readCurrentBranch, readIsGitRepo } from "./gitGraph";
import { isBuiltinCommitMessagePrompt, isBuiltinSystemPrompt, resolveUiLanguage } from "./i18n";
import { abbreviatedPathSuffix, escapeGlobPattern, trimTrailingPathPunctuation } from "./abbreviatedPath";
import { previewText } from "./agentSteps";
import { TODO_STEP_ID, TODO_TOOL } from "./todoTool";
import { SPEC_PROGRESS_STEP_ID } from "./specProgressTool";
import { readModelTokenLimits } from "./modelTokenLimits";
import { runAgentTurn } from "./agentLoop";
import type { AgentPhase } from "./agentLoop";
import type { ContextBreakdown } from "./contextBreakdown";
import { resolveToolApproval } from "./toolApproval";
import {
  ASK_QUESTION_TIMEOUT_MS,
  cancelPendingAskQuestions,
  resolveAskQuestionAnswer,
  setAskQuestionHook,
  waitForAskQuestionAnswer,
} from "./askQuestionTool";
import { buildHarborSettingsPayloadCore } from "./settingsPayload";
import {
  readSoundFileDataUrl,
  sanitizeSoundPrefs,
  SOUND_PREFS_WORKSPACE_KEY,
  type SoundPrefs,
} from "./soundPrefs";
import {
  cancelChatSubagent,
  cancelChatSubagents,
  discardAllChatSessions,
  discardChatSession,
  discardChatSessions,
  disposeChatRuntime,
  onActiveChatChanged,
  retainChatSession,
  restoreChatCheckpoint,
  compareChatCheckpoint,
} from "./runtime/chatSessions";
import {
  formatAbortedAssistantText,
  harborAbortInfoFromCode,
  isAbortNoticeText,
  reasonFromAbortSignal,
} from "./abortReason";
import {
  ChatRunSerializer,
  commitTurnPair,
  fillAbortedTurnSlot,
  fillTurnSlot,
  planTurnTerminal,
  type ChatRunTicket,
} from "./runtime/turnTranscript";
import { logTimingLine } from "./turnTimingLog";
import { reloadEditorsAfterCheckpointRestore } from "./checkpointEditors";
import {
  expandUserSlashCommand,
  listHarborUserCommands,
} from "./harborCommands";
import {
  classifyModelFallbackError,
  modelFallbackEligibility,
  selectFallbackModel,
} from "./modelRouting";
import {
  explainKnownProviderError,
  humanizeProviderError,
  isAuthLikeProviderError,
  providerErrorDetail,
} from "./providerErrors";
import {
  openProviderAuthLogin,
  promptProviderAuthLogin,
} from "./providerAuthLogin";
import { runPluginAuthStatus } from "./plugins/authRuntime";
import {
  parseProviderAuthDeclaration,
  providerAuthRecoveryForId,
  providerHasPluginAuth,
  resolveProviderApiKey,
  type ProviderAuthDeclaration,
} from "./providerAuth";
import type { FileEditStat } from "./diffStats";
import {
  getEditorSelectionPayload,
  resolveFilesForHarbor,
} from "./editorContext";
import { searchWorkspaceFiles } from "./fileMentions";
import {
  commitAndPushPaths,
  commitStepToUiMessage,
  type CommitPushOutcome,
} from "./commitAndPush";
import type { VsCodeHarborCore } from "./vscodeHarborCore";
import { hasUncommittedChanges } from "./gitStatus";
import { openWorkingTreeDiff } from "./gitDiff";
import { sweepPiCheckpoints } from "./piCheckpoints";
import {
  countMentions,
  pickTierModel,
  suggestModelTier,
  suggestReasoningEffort,
} from "./taskComplexity";
import { toRepoRelativePath } from "./repoPaths";
import {
  resolveLiveLineSets,
  resolveRemainingReviewFiles,
} from "./turnFileChanges";
import {
  AgentPendingDiffTracker,
  reviewLinesOf,
  type AgentLineEdits,
} from "./agentPendingDiff";
import {
  buildSkillsListPayload,
  ensureHarborSkillRoots,
} from "./harborSkills";
import {
  modePhaseStatusLabel,
  modeThinkingLabel,
  parseCustomModes,
  type AgentModeDef,
} from "./modes";
import { AUTO_MODE_ID, previousUserTurn, resolveAutoMode } from "./autoMode";
import {
  getOpenAICompatibleClient,
  type ChatMessage,
  type ListedProviderModel,
} from "./openaiClient";
import {
  assistantFinaleDisplayText,
  lastUiUserText,
  planMarkdownFileName,
  stripPlanImplementWrapper,
} from "./planImplement";
import { getMcpManager } from "./mcpBundle";
import type { FigmaStatusPayload } from "./mcpBundle";
import { installPlugin, uninstallPlugin } from "./plugins/install";
import { pluginModels, pluginProviders, setPluginEnabled } from "./plugins/loader";
import { provisionPluginSettings } from "./plugins/provision";
import { buildPluginsListPayload } from "./plugins/payload";
import { writePluginSettings } from "./plugins/settingsStore";
import type { McpServerRuntimeStatus } from "./mcp/types";
import type {
  HostToWebview,
  WebviewToHost,
} from "@harbor/host-protocol";
import { parseArgsInput, parseEnvLines } from "./mcp/serversStore";
import {
  baseRefForNewChat,
  chatWorktreeUsable,
  chatWorktreeView,
  ensureWorktreeForNewChat,
  mergeWorktreeForChat,
  refreshChatWorktree,
  removeWorktreeForChat,
  resolveChatRoots,
  worktreeBindingsOfChats,
} from "./worktreeSessions";
import {
  AgentsStoreV2,
  type ChatSession,
  UiMessage,
  archiveAgentInStore,
  buildAgentsList,
  buildArchiveList,
  chatHasMessages,
  cloneStore,
  duplicateAgentInStore,
  setAgentPinnedInStore,
  collapseOldToolUiMessages,
  resolveEditUserIndex,
  copyUiAttachmentsOntoHistory,
  createEmptyAgent,
  deleteAgentFromStore,
  deleteAllArchivedAgentsFromStore,
  ensureActiveVisible,
  formatListTime,
  findAgentByChatId,
  getActiveChat,
  getAgentDisplayName,
  getAgentChatIds,
  applyAgentName,
  migrateToStoreV2,
  restoreAgentInStore,
  searchChatMessages,
  switchAgentBranch,
  touchChat,
  branchChatFromMessage,
  buildBranchesList,
  deleteAgentBranch,
  type ChatSearchDate,
  type ChatSearchRole,
  type ChatSearchScope,
} from "./sessionStore";
import { maybeGenerateChatTitle } from "./chatTitle";
import { maybeGeneratePromptSuggestion } from "./promptSuggestion";
import { vscodeSharedSessionPath } from "./vscodeHostPorts";
import {
  mergeSessionStores,
  readSessionStoreFile,
  stableJson,
  syncableSessionJson,
  watchSessionFile,
} from "../packages/harbor-core/dist/sessionSync";

let promptSuggestionChannel: vscode.OutputChannel | undefined;
/** Temporary diagnostics: Output → «Harbor Prompt Suggestions». */
function promptSuggestionLog(line: string): void {
  promptSuggestionChannel ??= vscode.window.createOutputChannel(
    "Harbor Prompt Suggestions"
  );
  promptSuggestionChannel.appendLine(
    `${new Date().toLocaleTimeString()} ${line}`
  );
}

type SettingsPayload = {
  providers: Array<{
    id: string;
    name?: string;
    baseUrl: string;
    apiKey?: string;
    statusUrl?: string;
    promptCache?: boolean;
  }>;
  models: Array<{
    id: string;
    label?: string;
    providerId?: string;
    contextWindow?: number;
    maxOutputTokens?: number;
    enabled?: boolean;
    favorite?: boolean;
    supportsVision?: boolean;
    supportsReasoningEffort?: boolean;
    reasoningEffort?: string;
    reasoningEffortDefault?: string;
    reasoningEffortLevels?: string[];
    requestOptions?: Record<string, unknown>;
  }>;
  language: string;
  fontSize?: number;
  /** Chat column width override in px; 0 = CSS default. */
  chatMaxWidth?: number;
  /** Panel theme: `auto` follows the IDE, `dark` / `light` force it. */
  appearanceTheme?: string;
  /** Panel accent brightness: `soft` | `mid`. */
  appearanceBrightness?: string;
  /** Panel backdrop: `aurora` | `none`. */
  appearanceBackdrop?: string;
  defaultModel: string;
  defaultContextWindow: number;
  baseUrl: string;
  apiKey: string;
  rejectUnauthorized: boolean;
  caBundlePath: string;
  systemPrompt: string;
  soundNotificationsEnabled?: boolean;
  /** Panel-side sound preferences (presets, volume, quiet hours). */
  soundNotificationsPrefs?: unknown;
  subagentsEnabled?: boolean;
  subagentsMaxConcurrent?: number;
  subagentsTimeoutMs?: number;
  subagentsMaxResultChars?: number;
  subagentsMaxDepth?: number;
  parallelToolCallsEnabled?: boolean;
  autoCompactEnabled?: boolean;
  promptSuggestionsEnabled?: boolean;
  toolsAutoApprove?: boolean;
  /** Per-group overrides; only explicit true/false are sent. */
  toolsApprovals?: Record<string, boolean>;
  /** Follow-up turn IDE context mode: "full" | "slim" | "none". */
  turnContextFollowUps?: string;
  checkpointsEnabled?: boolean;
  worktreeEnabled?: boolean;
  worktreeDirectory?: string;
  worktreeBaseBranch?: string;
  worktreeBranchPrefix?: string;
  skillsEnabled?: boolean;
  skillsWorkspaceEnabled?: boolean;
  skillsGlobalEnabled?: boolean;
  skillsExtraDirectories?: string[];
  skillsDisabledExtraDirectories?: string[];
  skillsDisabled?: string[];
  selectionHintsEnabled?: boolean;
  modes: AgentModeDef[];
  commitMessagePrompt?: string;
  commitMessageLanguage?: string;
  commitMessageModelIds?: string[];
  commitMessageScope?: "global" | "workspace";
  /** Preferred vision models for image describe (flash / text-only chat). */
  visionRoutingPreferredModelIds?: string[];
  figmaEnabled?: boolean;
};

/**
 * Webview -> host messages come from the shared contract in
 * `@harbor/host-protocol` (see the `import type` at the top). This file used to
 * carry a third hand-kept copy of the union and it had already drifted from the
 * wire (`send.tddMode`, `send.clientSendId`, `openFile.line`,
 * `openPlanMarkdown.keepExisting` were declared only here). Payload shapes
 * belong in the shared package — see docs/ui-ts-module-plan.md, phase 1.
 */

const STORAGE_KEY_V1 = "agentPanel.session.v1";
const STORAGE_KEY_V2 = "agentPanel.session.v2";

type ProviderConnState = "unknown" | "connecting" | "connected" | "error";

interface ProviderConnStatus {
  providerId: string;
  providerName: string;
  state: ProviderConnState;
  message?: string;
  modelCount?: number;
  updatedAt: number;
}

const PROVIDER_PROBE_TTL_MS = 90_000;
const PROVIDER_PROBE_TIMEOUT_MS = 10_000;
/** Интервал фоновой проверки, пока виден чат. */
const PROVIDER_PROBE_POLL_MS = 15_000;

/** Keep fuzzy file-link search out of vendored/build trees (cf. fileMentions SEARCH_EXCLUDE). */
const FUZZY_FILE_EXCLUDE =
  "{**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/out/**,**/.next/**}";

/**
 * Image formats the built-in VS Code viewer can render — opened via
 * `vscode.open` when a text load fails. Other binaries (xlsx, pdf, heic,
 * archives…) fall back to the OS default application instead.
 */
const IMAGE_PREVIEW_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "ico",
  "avif",
  "cur",
]);

export class AgentPanelProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "agentPanel.chat";
  /** Shared with JetBrains JCEF via packages/harbor-host-protocol. */
  public static readonly hostProtocolVersion = 1;

  private view?: vscode.WebviewView;
  /** Chat opened as an editor-area tab (full window). Same HTML as the sidebar. */
  private fullscreenPanel?: vscode.WebviewPanel;
  private settingsPanel?: vscode.WebviewPanel;
  private pendingSettingsOpenMcp = false;
  private pendingSettingsSection: string | undefined;
  private store!: AgentsStoreV2;
  private history: ChatMessage[] = [];
  private uiMessages: UiMessage[] = [];
  private selectedModel = "";
  private selectedMode = "auto";
  private selectedReasoningEffort: ReasoningEffortLevel | "" = "";
  private selectedTddMode = false;
  private lastTurnModel = "";
  private contextTokens = 0;
  /** Накопленный биллинг по активному чату (input, excluding cache reads). */
  private totalInputTokens = 0;
  /** Накопленный биллинг по активному чату (output). */
  private totalOutputTokens = 0;
  /** Накопленные чтения из prompt-кэша по активному чату. */
  private totalCacheReadTokens = 0;
  /** Накопленные записи в prompt-кэш по активному чату. */
  private totalCacheWriteTokens = 0;
  /**
   * Последний запрос к модели по чату: весь input и сколько из него пришло из
   * prompt-кэша. Только в памяти (не персистится) — для подсказки кольца контекста.
   */
  private readonly lastRequestUsage = new Map<
    string,
    { promptTokens: number; cacheReadTokens: number }
  >();
  private readonly chatRuns = new Map<string, AbortController>();
  private readonly chatRunTokens = new Map<string, number>();
  /**
   * Wall-clock start of the in-flight run per chat. Sent to the webview on
   * init/showChat restore so the live stopwatch does not restart at "now"
   * after a remount (settings / other section / view re-resolve).
   */
  private readonly chatRunStartedAt = new Map<string, number>();
  private readonly chatRunState = new Map<
    string,
    "running" | "success" | "error"
  >();
  /** «+N −M» незакоммиченных правок агента в списке агентов. */
  private readonly pendingDiff = new AgentPendingDiffTracker(
    () => this.store,
    () => this.postAgentsList(),
    resolveLiveLineSets
  );
  private readonly chatStatusState = new Map<
    string,
    { text: string; hidden: boolean; phase?: AgentPhase; modelLabel?: string }
  >();
  private readonly providerConnStatuses = new Map<string, ProviderConnStatus>();
  private readonly providerProbePromises = new Map<
    string,
    Promise<ProviderConnStatus>
  >();
  private providerConnPollTimer?: ReturnType<typeof setInterval>;
  private readonly disposables: vscode.Disposable[] = [];
  /** Webview-scoped listeners; replaced when the view is re-resolved. */
  private webviewDisposables: vscode.Disposable[] = [];
  private workspaceListenersBound = false;
  private scmRefreshTimer?: ReturnType<typeof setTimeout>;
  private gitApiBound = false;
  private pendingScmReturnRefresh = false;
  private nextRunToken = 1;
  private workspaceGeneration = 1;
  private storeRevision = 0;
  private persistedStoreRevision = 0;
  /** In-flight loadStore() — postInit waits for it before touching `store`. */
  private storeLoad: Promise<void> = Promise.resolve();
  private storeWriteQueue: Promise<void> = Promise.resolve();
  private storeWriteScheduled = false;
  /** Последнее синхронизированное состояние общего файла сессии (merge-база). */
  private sessionBaseStore: unknown;
  private sessionBaseJson: string | undefined;
  private sessionWatchDispose?: () => void;
  private sessionWatchPath?: string;
  private pendingComposerInsert = "";
  private pendingComposerMentions: string[] = [];
  private pendingComposerSelection:
    | {
        path: string;
        startLine: number;
        endLine: number;
        text: string;
        language: string;
      }
    | undefined;
  /** Real on-disk markdown used for Plan «Просмотр» (built-in preview needs file:). */
  private planPreviewUri: vscode.Uri | undefined;
  /** In-flight `ask_question` cards, re-posted when a webview (re)loads. */
  private readonly pendingAskQuestions = new Map<string, HostToWebview>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly context: vscode.ExtensionContext,
    private readonly harborCore?: VsCodeHarborCore
  ) {
    // loadStore is async (uses harborCore session port when available); keep
    // the promise so postInit/commands wait for the store instead of racing it.
    this.storeLoad = this.loadStore();
    const mcp = getMcpManager();
    if (mcp) {
      this.disposables.push(
        mcp.onStatus((status) => {
          this.postFigmaStatus(status);
        }),
        mcp.onServersChanged((servers) => {
          this.postMcpServersList(servers);
        })
      );
    }
    this.bindWorkspaceListeners();
    void this.provisionPluginContributedSettings();
    this.installAskQuestionHook();
  }

  /**
   * `ask_question` renders as an interactive card in the panel. Without a chat
   * surface (or if posting fails) the hook returns `undefined`, so the tool
   * falls back to the native QuickPick/InputBox path.
   */
  private installAskQuestionHook(): void {
    setAskQuestionHook(async (request) => {
      if (!this.hasChatSurface) {
        return undefined;
      }
      const requestId = `ask-${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
      const chatId = String(request.chatId || this.store.activeChatId || "");
      const payload: HostToWebview = {
        type: "askQuestion",
        requestId,
        ...(chatId ? { chatId } : {}),
        question: request.question,
        options: request.options,
      };
      this.pendingAskQuestions.set(requestId, payload);
      this.postChat(payload);
      this.postAgentsList();
      try {
        return await waitForAskQuestionAnswer(
          requestId,
          ASK_QUESTION_TIMEOUT_MS,
          chatId
        );
      } finally {
        this.pendingAskQuestions.delete(requestId);
        this.postAgentsList();
      }
    });
  }

  /** Re-deliver pending question cards after a webview (re)loaded. */
  private repostPendingAskQuestions(): void {
    for (const payload of this.pendingAskQuestions.values()) {
      this.postChat(payload);
    }
  }

  /**
   * Installing/activating a plugin with `provisionSettings: true` writes its
   * provider row (stable unique id) and models into `agentPanel` settings.
   */
  private async provisionPluginContributedSettings(): Promise<void> {
    try {
      const cwd = this.workspaceCwdForSkills();
      const providerRows = pluginProviders(cwd, { force: true });
      if (!providerRows.some((row) => row.provisionSettings === true)) {
        return;
      }
      const cfg = vscode.workspace.getConfiguration("agentPanel");
      const result = provisionPluginSettings(
        cfg.get<unknown>("providers"),
        cfg.get<unknown>("models"),
        providerRows,
        pluginModels(cwd, { force: true })
      );
      if (!result.changed) {
        return;
      }
      if (result.providersChanged) {
        await cfg.update(
          "providers",
          result.providers,
          vscode.ConfigurationTarget.Global
        );
      }
      if (result.modelsChanged) {
        await cfg.update(
          "models",
          result.models,
          vscode.ConfigurationTarget.Global
        );
      }
      this.postModels();
      this.postSettings();
    } catch {
      /* provisioning is best-effort */
    }
  }

  /**
   * Workspace/window listeners once per provider lifetime. Must not be
   * re-registered in resolveWebviewView (that can run again and would leak).
   */
  private bindWorkspaceListeners(): void {
    if (this.workspaceListenersBound) {
      return;
    }
    this.workspaceListenersBound = true;
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("agentPanel")) {
          this.postModels();
          if (e.affectsConfiguration("agentPanel.providers")) {
            this.providerConnStatuses.clear();
            this.ensureProviderProbe(this.selectedModel, true);
          }
          if (e.affectsConfiguration("agentPanel.fontSize")) {
            this.postUiFontSize();
          }
          if (e.affectsConfiguration("agentPanel.chatMaxWidth")) {
            this.postUiChatMaxWidth();
          }
          if (e.affectsConfiguration("agentPanel.appearance")) {
            this.postUiAppearance();
          }
          // Не перезатираем форму настроек: webview сам автосохраняет.
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.reloadStoreForWorkspace();
      }),
      vscode.window.onDidChangeWindowState((state) => {
        if (state.focused && this.chatSurfaceVisible) {
          this.scheduleScmRefresh();
        }
      })
    );
  }

  private setScreen(screen: AgentsStoreV2["screen"]): void {
    this.store.screen = screen;
  }

  /** Broadcast to every live chat surface (sidebar + fullscreen editor panel). */
  private postChat(message: HostToWebview): void {
    this.view?.webview.postMessage(message);
    this.fullscreenPanel?.webview.postMessage(message);
  }

  private get hasChatSurface(): boolean {
    return Boolean(this.view) || Boolean(this.fullscreenPanel);
  }

  private get chatSurfaceVisible(): boolean {
    return Boolean(this.view?.visible) || Boolean(this.fullscreenPanel?.visible);
  }

  /** Prefer the fullscreen tab when open; else the sidebar view. */
  private async focusChatSurface(): Promise<void> {
    if (this.fullscreenPanel) {
      this.fullscreenPanel.reveal(vscode.ViewColumn.Active);
      return;
    }
    await vscode.commands.executeCommand("agentPanel.chat.focus");
  }

  /** Open/close chat as a full editor-area panel; other editor tabs close. */
  toggleFullscreenChat(): void {
    if (this.fullscreenPanel) {
      this.closeFullscreenChat();
      return;
    }
    void this.openFullscreenChat();
  }

  private closeFullscreenChat(): void {
    if (!this.fullscreenPanel) {
      return;
    }
    const panel = this.fullscreenPanel;
    this.fullscreenPanel = undefined;
    panel.dispose();
    this.postChat({ type: "fullscreenState", enabled: false });
    this.syncProviderConnPolling();
    // Back to the normal sidebar layout.
    void vscode.commands.executeCommand("agentPanel.chat.focus");
  }

  private async openFullscreenChat(): Promise<void> {
    if (this.fullscreenPanel) {
      this.fullscreenPanel.reveal(vscode.ViewColumn.One);
      return;
    }
    const lang = resolveUiLanguage(getConfig().language);
    const title =
      lang === "ru" ? "Harbor Agents — полный экран" : "Harbor Agents — Full window";

    // Full-window always opens on the chat surface (never settings).
    this.setScreen("chat");

    const panel = vscode.window.createWebviewPanel(
      "agentPanel.fullscreen",
      title,
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")],
      }
    );
    this.fullscreenPanel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "media", "icon.svg");
    // Explicit surface — do not let this tab become the settings UI.
    panel.webview.html = this.getHtml(panel.webview, "panel");
    panel.webview.onDidReceiveMessage(async (raw) => {
      await this.onMessage(raw as WebviewToHost);
    });
    panel.onDidChangeViewState(() => {
      this.syncProviderConnPolling();
    });
    panel.onDidDispose(() => {
      if (this.fullscreenPanel === panel) {
        this.fullscreenPanel = undefined;
        this.postChat({ type: "fullscreenState", enabled: false });
        // Tab closed via X — bring the sidebar chat back.
        void vscode.commands.executeCommand("agentPanel.chat.focus");
      }
      this.syncProviderConnPolling();
    });

    // Make this tab the active editor first, then drop the others + sidebar.
    panel.reveal(vscode.ViewColumn.One);
    await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
    await vscode.commands.executeCommand("workbench.action.closeOtherEditors");
    await vscode.commands.executeCommand(
      "workbench.action.closeEditorsInOtherGroups"
    );
    await vscode.commands.executeCommand("workbench.action.closeSidebar");

    void this.postInit();
    this.syncProviderConnPolling();
    this.postChat({ type: "fullscreenState", enabled: true });
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "media"),
      ],
    };

    for (const d of this.webviewDisposables) {
      d.dispose();
    }
    this.webviewDisposables = [
      webviewView.webview.onDidReceiveMessage(async (raw) => {
        const message = raw as WebviewToHost;
        await this.onMessage(message);
      }),
      webviewView.onDidChangeVisibility(() => {
        if (webviewView.visible) {
          // Не пересобираем HTML: иначе очищается черновик в composer
          // и теряется UI-состояние. retainContextWhenHidden уже держит DOM.
          void this.postInit();
          this.scheduleScmRefresh();
          this.syncProviderConnPolling();
          if (this.pendingScmReturnRefresh) {
            this.pendingScmReturnRefresh = false;
            setTimeout(() => this.scheduleScmRefresh(), 700);
          }
        } else {
          this.syncProviderConnPolling();
        }
      }),
    ];
    this.bindGitStatusRefresh();

    webviewView.webview.html = this.getHtml(webviewView.webview);
    void this.postInit();
    this.syncProviderConnPolling();
  }

  /** Вставить выделенный в редакторе код в composer (чип, не сырой markdown). */
  async addSelectionToChat(): Promise<void> {
    const selection = getEditorSelectionPayload();
    if (!selection) {
      void vscode.window.showInformationMessage(
        "Select a code fragment in the editor."
      );
      return;
    }

    await this.queueSelectionForComposer(selection);
  }

  /** Создать агента и вставить выделенный код в composer его нового чата. */
  async addSelectionToNewChat(): Promise<void> {
    const selection = getEditorSelectionPayload();
    if (!selection) {
      void vscode.window.showInformationMessage(
        "Select a code fragment in the editor."
      );
      return;
    }

    this.newChat();
    await this.queueSelectionForComposer(selection);
  }

  /**
   * Добавить любой файл(ы) в composer как вложение (редактор или explorer).
   * Untitled без диска — как @path. `uri` / `uris` из контекстного меню проводника.
   */
  async addFileToChat(
    uri?: vscode.Uri,
    uris?: readonly vscode.Uri[]
  ): Promise<void> {
    await this.addResolvedFilesToChat(resolveFilesForHarbor(uri, uris));
  }

  /** Новый агент + любой файл(ы) в его composer. */
  async addFileToNewChat(
    uri?: vscode.Uri,
    uris?: readonly vscode.Uri[]
  ): Promise<void> {
    const resolved = resolveFilesForHarbor(uri, uris);
    this.newChat();
    await this.addResolvedFilesToChat(resolved);
  }

  private async addResolvedFilesToChat(resolved: {
    fileUris: vscode.Uri[];
    mentionPaths: string[];
  }): Promise<void> {
    if (!resolved.fileUris.length && !resolved.mentionPaths.length) {
      await this.pickAttachmentsFromUi();
      return;
    }
    if (resolved.fileUris.length) {
      await this.attachUrisFromDrop(resolved.fileUris);
    }
    if (resolved.mentionPaths.length) {
      await this.queueFileMentionsForComposer(resolved.mentionPaths);
    }
  }

  private async queueSelectionForComposer(
    selection: NonNullable<ReturnType<typeof getEditorSelectionPayload>>
  ): Promise<void> {
    this.pendingComposerSelection = selection;
    this.pendingComposerInsert = "";
    this.pendingComposerMentions = [];
    this.setScreen("chat");
    this.saveStore();
    const wasVisible = this.chatSurfaceVisible;
    await this.focusChatSurface();
    // Если панель уже была открыта — HTML не перезагрузится, вставляем сразу.
    if (wasVisible) {
      this.flushPendingComposerInsert();
    }
  }

  private async queueFileMentionsForComposer(paths: string[]): Promise<void> {
    this.pendingComposerMentions = paths.slice();
    this.pendingComposerSelection = undefined;
    this.pendingComposerInsert = "";
    this.setScreen("chat");
    this.saveStore();
    const wasVisible = this.chatSurfaceVisible;
    await this.focusChatSurface();
    if (wasVisible) {
      this.flushPendingComposerInsert();
    }
  }

  private flushPendingComposerInsert(): void {
    if (!this.hasChatSurface) {
      return;
    }
    if (this.pendingComposerSelection) {
      const selection = this.pendingComposerSelection;
      this.pendingComposerSelection = undefined;
      this.pendingComposerInsert = "";
      this.pendingComposerMentions = [];
      this.postChat({
        type: "insertComposerSelection",
        selection,
      });
      return;
    }
    if (this.pendingComposerMentions.length) {
      const paths = this.pendingComposerMentions.slice();
      this.pendingComposerMentions = [];
      this.pendingComposerInsert = "";
      this.postChat({
        type: "insertComposerMentions",
        paths,
      });
      return;
    }
    const text = this.pendingComposerInsert;
    if (!text) {
      return;
    }
    this.pendingComposerInsert = "";
    this.postChat({
      type: "insertComposerText",
      text,
    });
  }

  /** Новый чат теперь всегда создаёт нового агента. */
  async newChat(): Promise<void> {
    const config = getConfig();
    const enabled = getEnabledModels();
    const model =
      this.selectedModel ||
      (enabled.some((m) => m.id === config.defaultModel)
        ? config.defaultModel
        : "") ||
      enabled[0]?.id ||
      "";

    const created = createEmptyAgent(model);
    this.persistActiveChat();
    this.syncSessionForChatSwitch(created.chat.id);
    this.store.agents.unshift(created.agent);
    this.store.chats[created.chat.id] = created.chat;
    this.store.activeAgentId = created.agent.id;
    this.store.activeChatId = created.chat.id;

    this.setScreen("chat");
    this.hydrateActiveChat();
    this.saveStore();
    this.postChatScreen();
    if (config.worktree.enabled) {
      await this.attachWorktreeToChat(
        this.store.chats[created.chat.id] || created.chat
      );
    }
  }

  /** Открыть поиск по чату (кнопка в title bar view). */
  async openChatSearch(): Promise<void> {
    await vscode.commands.executeCommand("agentPanel.chat.focus");
    this.postChat({ type: "openChatSearch" });
  }

  clearChat(): void {
    this.newChat();
  }

  dispose(): void {
    this.stopSessionWatch();
    this.pendingDiff.dispose();
    this.abortAllRuns("discard");
    this.stopProviderConnPolling();
    if (this.scmRefreshTimer) {
      clearTimeout(this.scmRefreshTimer);
    }
    if (this.store) {
      this.persistActiveChat();
      this.saveStore();
    }
    this.harborCore?.dispose();
    void disposeChatRuntime();
    this.fullscreenPanel?.dispose();
    this.fullscreenPanel = undefined;
    this.settingsPanel?.dispose();
    this.settingsPanel = undefined;
    for (const d of this.webviewDisposables) {
      d.dispose();
    }
    this.webviewDisposables = [];
    for (const d of this.disposables) {
      d.dispose();
    }
  }

  /**
   * 401/Unauthorized: the row gets the recovery its auth declares — the
   * plugin login script (`auth.command.loginCommand`), or the «установите
   * плагин / войдите» hint for a legacy corporate row (FR-AUT-01); otherwise
   * Models settings (API key).
   */
  private async handleAuthRequired(modelId?: string): Promise<void> {
    const endpoint = resolveModelEndpoint(
      String(modelId || this.selectedModel || "").trim()
    );
    const recovery = providerAuthRecoveryForId(
      getConfig().providers,
      endpoint.providerId || ""
    );
    if (recovery) {
      const handled = await promptProviderAuthLogin(endpoint.providerId || "");
      if (handled) {
        return;
      }
      // «Настройки» / dismissed: legacy rows recover via Settings → Plugins
      // (install the plugin), everything else via the API-key field.
      this.openSettingsEditor({
        section: recovery === "install-plugin" ? "plugins" : "models",
      });
      return;
    }
    this.openSettingsEditor({ section: "models" });
  }

  /** Открыть настройки во вкладке редактора (не в сайдбаре). */
  openSettingsEditor(options?: {
    mcp?: boolean;
    /** Settings nav category, e.g. "commit" / "mcp" / "models" / "plugins". */
    section?: string;
  }): void {
    const lang = resolveUiLanguage(getConfig().language);
    const title =
      lang === "ru" ? "Настройки — Harbor Agents" : "Settings — Harbor Agents";
    this.pendingSettingsOpenMcp = Boolean(options?.mcp);
    this.pendingSettingsSection = options?.mcp
      ? "mcp"
      : String(options?.section || "").trim() || undefined;

    if (this.settingsPanel) {
      this.settingsPanel.title = title;
      this.settingsPanel.reveal(vscode.ViewColumn.Active);
      this.postSettings();
      this.postSkillsList();
      this.settingsPanel.webview.postMessage({
        type: "showSettings",
        openMcp: this.pendingSettingsOpenMcp,
        settingsCategory: this.pendingSettingsSection,
      });
      this.pendingSettingsOpenMcp = false;
      this.pendingSettingsSection = undefined;
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "agentPanel.settings",
      title,
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, "media"),
        ],
      }
    );
    this.settingsPanel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "media", "icon.svg");
    panel.webview.html = this.getHtml(panel.webview, "settings");
    panel.webview.onDidReceiveMessage(async (raw) => {
      await this.onMessage(raw as WebviewToHost);
    });
    panel.onDidDispose(() => {
      if (this.settingsPanel === panel) {
        this.settingsPanel = undefined;
      }
      this.syncProviderConnPolling();
    });
  }

  private closeSettingsEditor(): void {
    this.settingsPanel?.dispose();
    this.settingsPanel = undefined;
    this.syncProviderConnPolling();
  }

  private async loadStore(): Promise<void> {
    const config = getConfig();
    const enabled = getEnabledModels();
    const fallbackModel =
      (enabled.some((m) => m.id === config.defaultModel)
        ? config.defaultModel
        : "") ||
      enabled[0]?.id ||
      "";

    // Use the core's session port when available — this is the same
    // path that JetBrains sidecar uses (file-backed or workspaceState).
    // Falls back to direct workspaceState access for backward compat.
    let raw: unknown;
    let seededFromGlobal = false;

    if (this.harborCore) {
      raw = await this.harborCore.loadSession();
    } else {
      const workspaceV2 = this.context.workspaceState.get(STORAGE_KEY_V2);
      const workspaceV1 = this.context.workspaceState.get(STORAGE_KEY_V1);
      const globalV2 = this.context.globalState.get(STORAGE_KEY_V2);
      raw = workspaceV2 ?? workspaceV1;
      if (!raw && globalV2) {
        raw = globalV2;
        seededFromGlobal = true;
      }
    }

    this.store = migrateToStoreV2(raw, fallbackModel);
    if (!this.store.agents.length) {
      this.store = migrateToStoreV2(undefined, fallbackModel);
    }
    this.storeRevision = 0;
    this.persistedStoreRevision = 0;
    this.storeWriteQueue = Promise.resolve();
    this.storeWriteScheduled = false;
    this.ensureChatReady(fallbackModel);
    this.hydrateActiveChat();

    if (seededFromGlobal && this.hasWorkspaceFolder()) {
      void this.writeStoreOnly().then(() =>
        this.context.globalState.update(STORAGE_KEY_V2, undefined)
      );
    } else if (this.hasWorkspaceFolder()) {
      // Сохраняем screen=chat и автосозданного агента.
      void this.writeStoreOnly();
    }
    this.initSessionSync();
  }

  /** Мержит общий стор с диском и поднимает watcher внешних изменений. */
  private initSessionSync(): void {
    const filePath = vscodeSharedSessionPath();
    if (!filePath) {
      this.stopSessionWatch();
      this.sessionBaseJson = undefined;
      this.sessionBaseStore = undefined;
      return;
    }
    const disk = readSessionStoreFile(filePath);
    const base = disk !== undefined ? disk : this.store;
    this.sessionBaseStore = base;
    this.sessionBaseJson = syncableSessionJson(base);
    this.ensureSessionWatch(filePath);
  }

  private ensureSessionWatch(filePath: string): void {
    if (this.sessionWatchPath === filePath) {
      return;
    }
    this.stopSessionWatch();
    this.sessionWatchPath = filePath;
    this.sessionWatchDispose = watchSessionFile(filePath, (remote) => {
      this.onRemoteSessionStore(remote);
    });
  }

  private stopSessionWatch(): void {
    this.sessionWatchDispose?.();
    this.sessionWatchDispose = undefined;
    this.sessionWatchPath = undefined;
  }

  /**
   * Общий файл сессии изменила другая версия Harbor (веб, Desktop, JetBrains)
   * или другое окно VS Code — подмешиваем изменения в локальный стор и
   * обновляем ленту чатов/открытый чат без перезапуска.
   */
  private onRemoteSessionStore(remote: unknown): void {
    const remoteJson = syncableSessionJson(remote);
    if (this.sessionBaseJson !== undefined && remoteJson === this.sessionBaseJson) {
      return;
    }
    const merged = mergeSessionStores(
      this.sessionBaseStore,
      this.store,
      remote
    ) as AgentsStoreV2;
    this.sessionBaseStore = remote;
    this.sessionBaseJson = remoteJson;
    const activeBefore = this.store.activeChatId;
    const activeJsonBefore = stableJson(getActiveChat(this.store) ?? null);
    const mergedChats = merged.chats || {};
    for (const chatId of Object.keys(this.store.chats || {})) {
      if (!mergedChats[chatId] && this.chatRuns.has(chatId)) {
        this.abortChatRun(chatId, "delete-agent");
      }
    }
    if (stableJson(merged) !== stableJson(this.store)) {
      this.adoptMergedStore(merged);
    }
    ensureActiveVisible(this.store);
    const activeChanged = this.store.activeChatId !== activeBefore;
    const activeChangedExternally =
      !activeChanged &&
      stableJson(getActiveChat(this.store) ?? null) !== activeJsonBefore;
    if (activeChanged) {
      this.hydrateActiveChat();
    } else if (activeChangedExternally && !this.chatRuns.has(this.store.activeChatId)) {
      this.hydrateActiveChat();
    }
    // Локальные изменения, не попавшие в remote, возвращаем на диск.
    if (syncableSessionJson(merged) !== remoteJson) {
      void this.writeStoreOnly();
    }
    this.postAgentsList();
    if (this.store.screen === "archive") {
      this.postArchiveList();
    }
    if (
      (activeChanged || activeChangedExternally) &&
      this.store.activeChatId &&
      this.store.chats[this.store.activeChatId]
    ) {
      void this.postChatScreen();
    }
  }

  /** Подменяет стор данными merge, сохраняя локальную навигацию окна. */
  private adoptMergedStore(merged: AgentsStoreV2): void {
    const activeAgentId = this.store.activeAgentId;
    const activeChatId = this.store.activeChatId;
    const screen = this.store.screen;
    this.store = {
      ...merged,
      activeAgentId,
      activeChatId,
      screen,
    };
  }

  /** Гарантирует видимого агента/чат и открывает экран чата. */
  private ensureChatReady(fallbackModel?: string): void {
    ensureActiveVisible(this.store);
    const agent = this.store.agents.find(
      (a) => a.id === this.store.activeAgentId && !a.archivedAt
    );
    const chat = getActiveChat(this.store);
    const chatOk =
      Boolean(agent) &&
      Boolean(chat) &&
      !chat!.archivedAt &&
      agent!.chatId === chat!.id;

    if (!chatOk) {
      const config = getConfig();
      const enabled = getEnabledModels();
      const model =
        fallbackModel ||
        this.selectedModel ||
        (enabled.some((m) => m.id === config.defaultModel)
          ? config.defaultModel
          : "") ||
        enabled[0]?.id ||
        "";
      const created = createEmptyAgent(model);
      this.syncSessionForChatSwitch(created.chat.id);
      this.store.agents.unshift(created.agent);
      this.store.chats[created.chat.id] = created.chat;
      this.store.activeAgentId = created.agent.id;
      this.store.activeChatId = created.chat.id;
    }

    this.setScreen("chat");
  }

  private hasWorkspaceFolder(): boolean {
    return Boolean(vscode.workspace.workspaceFolders?.length);
  }

  private hydrateActiveChat(): void {
    const chat = getActiveChat(this.store);
    if (!chat) {
    this.history = [];
    this.uiMessages = [];
    this.selectedModel = getConfig().defaultModel || "";
    this.selectedMode = "auto";
    this.selectedReasoningEffort = "";
    this.selectedTddMode = false;
    this.lastTurnModel = "";
    this.contextTokens = 0;
    this.totalInputTokens = 0;
    this.totalOutputTokens = 0;
    this.totalCacheReadTokens = 0;
    this.totalCacheWriteTokens = 0;
    return;
  }
    this.history = copyUiAttachmentsOntoHistory(
      chat.history || [],
      chat.uiMessages || []
    );
    this.uiMessages = chat.uiMessages || [];
    this.selectedModel = chat.selectedModel || "";
    this.selectedMode = getModeById(chat.selectedMode).id;
    this.selectedReasoningEffort =
      normalizeReasoningEffort(chat.selectedReasoningEffort) || "";
    this.selectedTddMode = chat.tddMode === true;
    this.lastTurnModel = chat.lastTurnModel || "";
    this.contextTokens =
      typeof chat.contextTokens === "number" && chat.contextTokens > 0
        ? chat.contextTokens
        : 0;
    this.totalInputTokens =
      typeof chat.totalInputTokens === "number" && chat.totalInputTokens > 0
        ? chat.totalInputTokens
        : 0;
    this.totalOutputTokens =
      typeof chat.totalOutputTokens === "number" && chat.totalOutputTokens > 0
        ? chat.totalOutputTokens
        : 0;
    this.totalCacheReadTokens =
      typeof chat.totalCacheReadTokens === "number" &&
      chat.totalCacheReadTokens > 0
        ? chat.totalCacheReadTokens
        : 0;
    this.totalCacheWriteTokens =
      typeof chat.totalCacheWriteTokens === "number" &&
      chat.totalCacheWriteTokens > 0
        ? chat.totalCacheWriteTokens
        : 0;
  }

  private persistActiveChat(): void {
    if (!this.store) {
      return;
    }
    const chatId = this.store.activeChatId;
    if (!chatId || !this.store.chats[chatId]) {
      return;
    }
    // While a turn owns this chat, syncRunChat is the source of truth for
    // history/uiMessages. Flushing this.uiMessages here can stomp the store
    // with a stale or wrong-chat snapshot if the user switched mid-await.
    const running = this.chatRuns.has(chatId);
    if (!running) {
      stripUiAttachmentPayloads(this.uiMessages);
      for (const msg of this.history) {
        if (msg.attachments?.length) {
          msg.attachments = msg.attachments.map(stripAttachmentPayload);
        }
      }
    }
    touchChat(this.store, chatId, {
      selectedModel: this.selectedModel,
      selectedMode: this.selectedMode,
      ...(this.selectedReasoningEffort
        ? { selectedReasoningEffort: this.selectedReasoningEffort }
        : { selectedReasoningEffort: undefined }),
      tddMode: this.selectedTddMode,
      lastTurnModel: this.lastTurnModel,
      contextTokens: this.contextTokens,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalCacheReadTokens: this.totalCacheReadTokens,
      totalCacheWriteTokens: this.totalCacheWriteTokens,
      ...(running
        ? {}
        : {
            history: this.history,
            uiMessages: this.uiMessages.slice(-200),
          }),
    });
  }

  /**
   * Call before changing `store.activeChatId`. Idle-evicts the previous
   * chat session unless a turn is still running there.
   */
  private syncSessionForChatSwitch(nextChatId: string): void {
    onActiveChatChanged({
      previousChatId: this.store.activeChatId,
      nextChatId,
      previousStillRunning: this.isChatRunning(this.store.activeChatId),
    });
  }

  /**
   * Effective reasoning level for a turn: chat selection → model default.
   * Empty when the model does not support reasoning_effort.
   */
  private resolveReasoningEffortForModel(
    modelId: string,
    preferred?: string
  ): ReasoningEffortLevel | undefined {
    if (!resolveModelSupportsReasoningEffort(modelId)) {
      return undefined;
    }
    return clampReasoningEffortToLevels(
      normalizeReasoningEffort(preferred) ||
        normalizeReasoningEffort(this.selectedReasoningEffort) ||
        normalizeReasoningEffort(resolveModelReasoningEffort(modelId)) ||
        "medium",
      resolveModelReasoningEffortLevels(modelId)
    );
  }

  private storageUri(): vscode.Uri | undefined {
    return this.context.storageUri || this.context.globalStorageUri;
  }

  private async enrichUiMessages(list: UiMessage[]): Promise<UiMessage[]> {
    const storage = this.storageUri();
    const out: UiMessage[] = [];
    for (const msg of list) {
      if (!msg.attachments?.length) {
        out.push(msg);
        continue;
      }
      out.push({
        ...msg,
        attachments: await enrichAttachmentsForUi(msg.attachments, storage),
      });
    }
    return out;
  }

  private async postAttachments(
    attachments: MessageAttachment[]
  ): Promise<void> {
    const enriched = await enrichAttachmentsForUi(
      attachments,
      this.storageUri()
    );
    this.postChat({
      type: "attachmentsAdded",
      attachments: enriched,
    });
    // Показать чат, чтобы превью вложений было видно в composer
    if (this.store.screen !== "chat") {
      this.setScreen("chat");
      this.saveStore();
      await this.postChatScreen();
    } else {
      void vscode.commands.executeCommand("agentPanel.chat.focus");
    }
  }

  async pickAttachmentsFromUi(options?: { imagesOnly?: boolean }): Promise<void> {
    try {
      const picked = await pickWorkspaceAttachments({
        imagesOnly: Boolean(options?.imagesOnly),
      });
      if (picked.length) {
        const persisted = await persistIncomingAttachments(
          picked,
          this.storageUri()
        );
        await this.postAttachments(persisted);
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(text);
    }
  }

  /** Returns how many attachments were added (0 — nothing readable). */
  async attachUrisFromDrop(uris: vscode.Uri[]): Promise<number> {
    try {
      const fromUris = await attachmentsFromUris(uris.map((u) => u.toString()));
      if (!fromUris.length) {
        return 0;
      }
      const persisted = await persistIncomingAttachments(
        fromUris,
        this.storageUri()
      );
      await this.postAttachments(persisted);
      return persisted.length;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(text);
      return 0;
    }
  }

  private historyContentText(content: ChatMessage["content"]): string {
    if (!content) {
      return "";
    }
    if (typeof content === "string") {
      return content;
    }
    return content
      .map((part) => (part.type === "text" ? part.text : "[image]"))
      .join("\n")
      .trim();
  }

  private getRegenerateState():
    | {
        userText: string;
        attachments: MessageAttachment[];
        model: string;
        history: ChatMessage[];
        uiMessages: UiMessage[];
      }
    | undefined {
    const model = (this.lastTurnModel || this.selectedModel || "").trim();
    if (!model || this.history.length < 2) {
      return undefined;
    }

    const lastAssistant = this.history[this.history.length - 1];
    const lastUser = this.history[this.history.length - 2];
    const lastUserText = this.historyContentText(lastUser?.content);
    const lastAssistantText = this.historyContentText(lastAssistant?.content);
    if (
      lastUser?.role !== "user" ||
      !lastUserText ||
      lastAssistant?.role !== "assistant" ||
      !lastAssistantText
    ) {
      return undefined;
    }

    let assistantIndex = -1;
    for (let i = this.uiMessages.length - 1; i >= 0; i--) {
      const msg = this.uiMessages[i];
      if (msg.role === "assistant" && String(msg.text || "").trim()) {
        assistantIndex = i;
        break;
      }
    }
    if (assistantIndex < 0) {
      return undefined;
    }

    for (let i = assistantIndex + 1; i < this.uiMessages.length; i++) {
      const msg = this.uiMessages[i];
      if (
        msg.role === "user" &&
        (String(msg.text || "").trim() || msg.attachments?.length)
      ) {
        return undefined;
      }
    }

    let userIndex = -1;
    for (let i = assistantIndex - 1; i >= 0; i--) {
      const msg = this.uiMessages[i];
      if (
        msg.role === "user" &&
        (String(msg.text || "").trim() || msg.attachments?.length)
      ) {
        userIndex = i;
        break;
      }
    }
    if (userIndex < 0) {
      return undefined;
    }

    const uiUser = this.uiMessages[userIndex];
    const attachments = (uiUser.attachments || lastUser.attachments || []).map(
      stripAttachmentPayload
    );
    const userText =
      String(uiUser.text || "").trim() ||
      lastUserText
        .replace(/\n?\[image: [^\]]+\]/g, "")
        .replace(/\n?\[file: [^\]]+\]/g, "")
        .trim();

    return {
      userText,
      attachments,
      model,
      history: this.history.slice(0, -2),
      uiMessages: this.uiMessages.slice(0, userIndex + 1),
    };
  }

  private canRegenerate(): boolean {
    return Boolean(this.getRegenerateState());
  }

  private postRegenerateState(): void {
    this.postChat({
      type: "regenerateState",
      canRegenerate: this.canRegenerate(),
      selectedModel: this.selectedModel,
    });
  }

  private postContextUsage(): void {
    const max = getContextWindow(this.selectedModel);
    const last = this.activeLastRequestUsage();
    this.postChat({
      type: "contextUsage",
      used: this.contextTokens,
      max,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalCacheReadTokens: this.totalCacheReadTokens,
      totalCacheWriteTokens: this.totalCacheWriteTokens,
      promptTokens: last.promptTokens,
      cacheReadTokens: last.cacheReadTokens,
      breakdown:
        this.chatContextBreakdown(this.store.activeChatId),
    });
  }

  /**
   * «Context» popover breakdown lives on the chat (workspaceState), so it
   * survives reloads; written by the next save of the store.
   */
  private chatContextBreakdown(chatId: string | undefined): ContextBreakdown | null {
    return (chatId && this.store.chats[chatId]?.contextBreakdown) || null;
  }

  private setChatContextBreakdown(
    chatId: string,
    breakdown: ContextBreakdown | undefined
  ): void {
    const chat = this.store.chats[chatId];
    if (chat) {
      chat.contextBreakdown = breakdown;
    }
  }

  private activeLastRequestUsage(): {
    promptTokens: number;
    cacheReadTokens: number;
  } {
    return (
      this.lastRequestUsage.get(this.store.activeChatId || "") || {
        promptTokens: 0,
        cacheReadTokens: 0,
      }
    );
  }

  private saveStore(): Promise<void> {
    if (!this.store) {
      return Promise.resolve();
    }
    this.persistActiveChat();
    return this.writeStoreOnly();
  }

  /** Ghost-text guess of the user's next message; webview drops it when stale. */
  private schedulePromptSuggestion(chatId: string): void {
    const id = String(chatId || "").trim();
    const chat = id ? this.store.chats[id] : undefined;
    if (!chat) {
      return;
    }
    const modelId = chat.selectedModel || this.selectedModel;
    const log = (line: string) => promptSuggestionLog(`[${id}] ${line}`);
    log(`scheduled, model ${modelId}`);
    void maybeGeneratePromptSuggestion(id, chat.uiMessages || [], {
      modelId,
      onDebug: log,
    }).then((text) => {
      if (!text) {
        return;
      }
      if (this.chatRuns.has(id)) {
        log("dropped: a new run already started in this chat");
        return;
      }
      log(`posted to webview: ${JSON.stringify(text)}`);
      this.postChat({ type: "promptSuggestion", chatId: id, text });
    });
  }

  private scheduleChatTitle(chatId: string): void {
    const id = String(chatId || "").trim();
    if (!id) {
      return;
    }
    const fallbackModelId =
      this.store.chats[id]?.selectedModel || this.selectedModel;
    void maybeGenerateChatTitle(this.store, id, { fallbackModelId }).then(
      (name) => {
        if (!name) {
          return;
        }
        const agent = findAgentByChatId(this.store, id);
        if (!agent) {
          return;
        }
        void this.saveStore();
        this.postAgentsList();
        const renamed: Extract<HostToWebview, { type: "agentRenamed" }> = {
          type: "agentRenamed",
          agentId: agent.id,
          name: agent.name,
        };
        if (agent.id === this.store.activeAgentId) {
          renamed.branches = buildBranchesList(this.store, agent.id);
        }
        this.postChat(renamed);
      }
    );
  }

  private writeStoreOnly(): Promise<void> {
    if (!this.hasWorkspaceFolder()) {
      return Promise.resolve();
    }
    ++this.storeRevision;
    // Запланированная запись клонирует стор в момент записи, а не в момент вызова,
    // поэтому всплеск вызовов сохранения обходится одним клоном и одной записью.
    if (this.storeWriteScheduled) {
      return this.storeWriteQueue;
    }
    this.storeWriteScheduled = true;
    const generation = this.workspaceGeneration;
    this.storeWriteQueue = this.storeWriteQueue
      .catch(() => undefined)
      .then(async () => {
        this.storeWriteScheduled = false;
        // Мутации могут прийти и во время await — цикл дописывает хвост.
        while (this.persistedStoreRevision < this.storeRevision) {
          // Workspace успел смениться — старый стор не пишем в файл новой папки.
          if (generation !== this.workspaceGeneration) {
            break;
          }
          const revision = this.storeRevision;
          const snapshot = cloneStore(this.store);
          const filePath = vscodeSharedSessionPath();
          let toWrite: unknown = snapshot;
          if (filePath) {
            const disk = readSessionStoreFile(filePath);
            if (
              disk !== undefined &&
              this.sessionBaseJson !== undefined &&
              syncableSessionJson(disk) !== this.sessionBaseJson
            ) {
              // Диск изменила другая версия — сливаем и забираем чужие изменения
              // в память, чтобы следующее сохранение их не затёрло.
              toWrite = mergeSessionStores(this.sessionBaseStore, snapshot, disk);
              if (stableJson(toWrite) !== stableJson(snapshot)) {
                this.adoptMergedStore(toWrite as AgentsStoreV2);
                ensureActiveVisible(this.store);
                this.postAgentsList();
              }
            }
          }
          if (this.harborCore) {
            await this.harborCore.saveSession(toWrite);
          } else {
            await this.context.workspaceState.update(STORAGE_KEY_V2, toWrite);
          }
          if (filePath) {
            this.sessionBaseStore = toWrite;
            this.sessionBaseJson = syncableSessionJson(toWrite);
          }
          this.persistedStoreRevision = revision;
        }
      });
    return this.storeWriteQueue;
  }

  private isViewingChat(chatId: string): boolean {
    return this.store.screen === "chat" && this.store.activeChatId === chatId;
  }

  /** Active chat id match — for live run UI even if screen briefly drifted. */
  private isActiveChat(chatId: string | undefined): boolean {
    return Boolean(chatId && this.store.activeChatId === chatId);
  }

  private postRunFailed(
    chatId: string,
    text: string,
    detail?: string
  ): void {
    if (!this.isActiveChat(chatId)) {
      return;
    }
    this.postChat({
      type: "runFailed",
      chatId,
      text,
      ...(detail ? { detail } : {}),
    });
  }

  private syncActiveSnapshotFromChat(
    chatId: string,
    state: {
      history: ChatMessage[];
      uiMessages: UiMessage[];
      selectedModel: string;
      lastTurnModel: string;
      contextTokens: number;
      totalInputTokens?: number;
      totalOutputTokens?: number;
      totalCacheReadTokens?: number;
      totalCacheWriteTokens?: number;
    }
  ): void {
    if (!this.isViewingChat(chatId)) {
      return;
    }
    this.history = state.history;
    this.uiMessages = state.uiMessages;
    this.selectedModel = state.selectedModel;
    this.lastTurnModel = state.lastTurnModel;
    this.contextTokens = state.contextTokens;
    if (typeof state.totalInputTokens === "number") {
      this.totalInputTokens = state.totalInputTokens;
    }
    if (typeof state.totalOutputTokens === "number") {
      this.totalOutputTokens = state.totalOutputTokens;
    }
    if (typeof state.totalCacheReadTokens === "number") {
      this.totalCacheReadTokens = state.totalCacheReadTokens;
    }
    if (typeof state.totalCacheWriteTokens === "number") {
      this.totalCacheWriteTokens = state.totalCacheWriteTokens;
    }
  }

  private setRunStateForChat(
    chatId: string,
    state?: "running" | "success" | "error"
  ): void {
    if (!findAgentByChatId(this.store, chatId)) {
      return;
    }
    if (state === "running" || (state && !this.isViewingChat(chatId))) {
      this.chatRunState.set(chatId, state);
    } else {
      this.chatRunState.delete(chatId);
    }
    if (state && state !== "running") {
      // Ход закончился — правки агента могли поменять «+N −M» в списке.
      this.pendingDiff.schedule(600);
    }
    this.postAgentsList();
  }

  private acknowledgeViewedChatRunState(chatId: string | undefined): boolean {
    if (!chatId || this.chatRunState.get(chatId) === "running") {
      return false;
    }
    return this.chatRunState.delete(chatId);
  }

  /** Chat has an unanswered `ask_question` card (yellow list status). */
  private hasPendingAskQuestion(chatId: string): boolean {
    if (!chatId) {
      return false;
    }
    for (const payload of this.pendingAskQuestions.values()) {
      if (payload.type === "askQuestion" && payload.chatId === chatId) {
        return true;
      }
    }
    return false;
  }

  private runStateForAgent(
    agentId: string
  ): "running" | "question" | "success" | "error" | "" {
    const agent = this.store.agents.find((item) => item.id === agentId);
    if (!agent) {
      return "";
    }
    const chatIds = getAgentChatIds(agent);
    if (chatIds.some((chatId) => this.hasPendingAskQuestion(chatId))) {
      return "question";
    }
    const states = chatIds
      .map((chatId) => this.chatRunState.get(chatId))
      .filter(
        (state): state is "running" | "success" | "error" => Boolean(state)
      );
    if (states.includes("running")) {
      return "running";
    }
    if (states.includes("error")) {
      return "error";
    }
    return states.includes("success") ? "success" : "";
  }

  /** Mode of the chat currently running under this agent (for loader accent). */
  private runModeForAgent(agentId: string): string {
    const agent = this.store.agents.find((item) => item.id === agentId);
    if (!agent) {
      return "";
    }
    for (const chatId of getAgentChatIds(agent)) {
      if (this.chatRunState.get(chatId) !== "running") {
        continue;
      }
      return getModeById(this.store.chats[chatId]?.selectedMode).id;
    }
    return "";
  }

  private postRunFinished(
    chatId: string,
    outcome: "success" | "error"
  ): void {
    if (!getConfig().soundNotifications.enabled) {
      return;
    }
    this.postChat({
      type: "runFinished",
      outcome,
      chatId,
    });
  }

  private isChatRunning(chatId: string | undefined): boolean {
    return Boolean(chatId && this.chatRuns.has(chatId));
  }

  /** In-flight run start (ms) for the live stopwatch restore, 0 when idle. */
  private chatRunStartedAtMs(chatId: string | undefined): number {
    return (chatId && this.chatRunStartedAt.get(chatId)) || 0;
  }

  private abortChatRun(
    chatId: string | undefined,
    reason = "user-stop"
  ): void {
    if (!chatId) {
      return;
    }
    const controller = this.chatRuns.get(chatId);
    if (controller) {
      this.chatRuns.delete(chatId);
      this.chatRunTokens.delete(chatId);
      this.chatRunStartedAt.delete(chatId);
      controller.abort(reason);
    }
    // Clear list loader immediately — do not wait for the async turn catch.
    // Stop already posts "stopped" (chat busy), but agentsList runState was
    // only cleared later (or never, for commit/discard early-return on abort).
    if (this.chatRunState.get(chatId) === "running") {
      this.setRunStateForChat(chatId);
    }
  }

  private abortAllRuns(reason = "workspace-reload"): void {
    const runningIds = [...this.chatRuns.keys()];
    for (const chatId of runningIds) {
      const controller = this.chatRuns.get(chatId);
      if (!controller) {
        continue;
      }
      this.chatRuns.delete(chatId);
      this.chatRunTokens.delete(chatId);
      this.chatRunStartedAt.delete(chatId);
      controller.abort(reason);
    }
    let cleared = false;
    for (const chatId of runningIds) {
      if (this.chatRunState.get(chatId) === "running") {
        this.chatRunState.delete(chatId);
        cleared = true;
      }
    }
    if (cleared) {
      this.postAgentsList();
    }
  }

  private async reloadStoreForWorkspace(): Promise<void> {
    this.workspaceGeneration += 1;
    this.abortAllRuns();
    await discardAllChatSessions();
    // Не сохраняем стор прошлого workspace в новый общий файл — просто
    // перечитываем сессию новой папки (у каждой папки свой файл проекта).
    this.stopSessionWatch();
    this.sessionBaseJson = undefined;
    this.sessionBaseStore = undefined;
    this.storeLoad = this.loadStore();
    await this.storeLoad;
    this.workspaceGeneration += 1;
    await this.postInit();
  }

  /**
   * Сериализация запусков чата (SDD-HIST-001, FR-HST-03): каждый запуск
   * резолвит `settled` в `finally` после терминального персиста транскрипта.
   */
  private readonly chatRunSerializer = new ChatRunSerializer();

  private beginChatRun(chatId: string): {
    controller: AbortController;
    token: number;
    workspaceGeneration: number;
    turnTicket: ChatRunTicket;
  } {
    this.abortChatRun(chatId, "new-run");
    retainChatSession(chatId);
    const controller = new AbortController();
    const token = this.nextRunToken++;
    this.chatRuns.set(chatId, controller);
    this.chatRunTokens.set(chatId, token);
    this.chatRunStartedAt.set(chatId, Date.now());
    return {
      controller,
      token,
      workspaceGeneration: this.workspaceGeneration,
      turnTicket: this.chatRunSerializer.begin(chatId),
    };
  }

  /**
   * True while this run token still owns `chatId` in chatRuns.
   * Unlike {@link isChatRunCurrent}, ignores AbortSignal — needed to persist /
   * surface a final error after the gateway fails (or after Stop removes the
   * run from the map via abortChatRun, ownership is already gone).
   */
  private isChatRunOwned(
    chatId: string,
    run: {
      controller: AbortController;
      token: number;
      workspaceGeneration: number;
    }
  ): boolean {
    return (
      this.workspaceGeneration === run.workspaceGeneration &&
      this.chatRuns.get(chatId) === run.controller &&
      this.chatRunTokens.get(chatId) === run.token
    );
  }

  private isChatRunCurrent(
    chatId: string,
    run: {
      controller: AbortController;
      token: number;
      workspaceGeneration: number;
    }
  ): boolean {
    return (
      this.isChatRunOwned(chatId, run) && !run.controller.signal.aborted
    );
  }

  private finishChatRun(
    chatId: string,
    run: {
      controller: AbortController;
      token: number;
      workspaceGeneration: number;
      turnTicket?: ChatRunTicket;
    }
  ): void {
    // SDD-HIST-001 (FR-HST-03): терминальный персист транскрипта уже сделан —
    // резолвим `settled`, чтобы следующий запуск чата снапшотил свежую
    // историю. Идемпотентно и НЕ зависит от владения: superseded-ход тоже
    // завершается и дозаписывает свой слот дельтой.
    run.turnTicket?.settle();
    // Clear even when the signal is aborted — otherwise a mid-turn abort that
    // did not go through abortChatRun could leave chatRuns stuck "running".
    if (!this.isChatRunOwned(chatId, run)) {
      return;
    }
    this.chatRuns.delete(chatId);
    this.chatRunTokens.delete(chatId);
    this.chatRunStartedAt.delete(chatId);
    onActiveChatChanged({
      previousChatId: chatId,
      nextChatId: this.store.activeChatId,
    });
  }

  /** Persist run UI/history without requiring !aborted (final error / stop). */
  private persistRunChatSnapshot(
    chatId: string,
    patch: {
      history?: ChatMessage[];
      uiMessages: UiMessage[];
      selectedModel?: string;
      lastTurnModel?: string;
      contextTokens?: number;
      totalInputTokens?: number;
      totalOutputTokens?: number;
      totalCacheReadTokens?: number;
      totalCacheWriteTokens?: number;
    }
  ): void {
    if (!this.store.chats[chatId]) {
      return;
    }
    const nextUi = patch.uiMessages.slice(-200);
    touchChat(this.store, chatId, {
      ...(patch.history ? { history: patch.history } : {}),
      uiMessages: nextUi,
      ...(patch.selectedModel ? { selectedModel: patch.selectedModel } : {}),
      ...(patch.lastTurnModel !== undefined
        ? { lastTurnModel: patch.lastTurnModel }
        : {}),
      ...(typeof patch.contextTokens === "number"
        ? { contextTokens: patch.contextTokens }
        : {}),
      ...(typeof patch.totalInputTokens === "number"
        ? { totalInputTokens: patch.totalInputTokens }
        : {}),
      ...(typeof patch.totalOutputTokens === "number"
        ? { totalOutputTokens: patch.totalOutputTokens }
        : {}),
      ...(typeof patch.totalCacheReadTokens === "number"
        ? { totalCacheReadTokens: patch.totalCacheReadTokens }
        : {}),
      ...(typeof patch.totalCacheWriteTokens === "number"
        ? { totalCacheWriteTokens: patch.totalCacheWriteTokens }
        : {}),
    });
    if (this.isActiveChat(chatId)) {
      this.uiMessages = nextUi;
      if (patch.history) {
        this.history = patch.history;
      }
      if (patch.selectedModel) {
        this.selectedModel = patch.selectedModel;
      }
      if (patch.lastTurnModel !== undefined) {
        this.lastTurnModel = patch.lastTurnModel;
      }
      if (typeof patch.contextTokens === "number") {
        this.contextTokens = patch.contextTokens;
      }
      if (typeof patch.totalInputTokens === "number") {
        this.totalInputTokens = patch.totalInputTokens;
      }
      if (typeof patch.totalOutputTokens === "number") {
        this.totalOutputTokens = patch.totalOutputTokens;
      }
      if (typeof patch.totalCacheReadTokens === "number") {
        this.totalCacheReadTokens = patch.totalCacheReadTokens;
      }
      if (typeof patch.totalCacheWriteTokens === "number") {
        this.totalCacheWriteTokens = patch.totalCacheWriteTokens;
      }
    }
    void this.writeStoreOnly();
  }

  /**
   * Shared abort finalizer for a chat turn. `runAgentTurn` catches the
   * AbortSignal internally and returns normally on Stop, so the provider's
   * success path is reached with an aborted signal — `syncRunChat` gates on
   * `isChatRunCurrent` (false after Stop) and skips the write. Without this,
   * the aborted turn vanishes from the store on reload and a follow-up
   * "continue" starts a fresh session with no record of what was done.
   *
   * Mutates `uiMessages` in place: pulls out the todo plan card, splices the
   * transient (unfinished) tool rows so reload doesn't show stuck spinners,
   * re-appends the todo card as cancelled, persists the snapshot, and posts
   * the stopped/idle state to the webview.
   */
  private finalizeAbortedTurn(
    chatId: string,
    runUiMessages: UiMessage[],
    runTransientStart: number,
    snapshot: {
      history: ChatMessage[];
      selectedModel: string;
      lastTurnModel?: string;
      contextTokens?: number;
      totalInputTokens?: number;
      totalOutputTokens?: number;
      totalCacheReadTokens?: number;
      totalCacheWriteTokens?: number;
      /** SDD-HIST-001: индекс assistant-слота этого хода. */
      turnSlot: number;
      /** SDD-HIST-001: текст user-сообщения хода (фолбэк дельта-записи). */
      userText: string;
    },
    abortSignal?: AbortSignal,
    ownership: { owned: boolean; hasNewRun: boolean } = {
      owned: true,
      hasNewRun: false,
    }
  ): void {
    const lang = resolveUiLanguage(getConfig().language);
    const signalCode = reasonFromAbortSignal(abortSignal) || "user-stop";
    // SDD-HIST-001 (Д-3/FR-HST-02): слот хода финализируется на ЛЮБОМ
    // терминальном пути — частичный ответ прерванного хода не выбрасывается,
    // под ним abort-notice (US-1: best-effort «ответ/уведомление»).
    fillAbortedTurnSlot(snapshot.history, snapshot.turnSlot, {
      userText: snapshot.userText,
      lang,
      code: signalCode,
    });
    // Race guard «продолжи» поверх идущего хода (Д-3): новый раннер уже
    // владеет чатом — дозаписываем транскрипт дельтой по своему слоту и молчим
    // в webview (никаких stopped/idle/splice шагов от старого хода), но обмен
    // больше не выбрасывается: следующий ход видит его в истории.
    const plan = planTurnTerminal({
      outcome: "abort",
      owned: ownership.owned,
      hasNewRun: ownership.hasNewRun,
    });
    if (plan.persist === "delta") {
      this.persistTurnSlotDelta(
        chatId,
        snapshot.history,
        snapshot.turnSlot,
        snapshot.userText
      );
      return;
    }
    const todoIx = runUiMessages.findIndex(
      (m) =>
        m.role === "tool" &&
        m.step?.kind === "todo" &&
        m.step.stepId === TODO_STEP_ID
    );
    const todoBefore =
      todoIx >= 0 ? runUiMessages[todoIx] : undefined;
    if (todoIx >= 0) {
      runUiMessages.splice(todoIx, 1);
    }
    // Spec progress survives Stop: the widget above the composer keeps the
    // last known progress (shown as «not finished») instead of vanishing.
    const specIx = runUiMessages.findIndex(
      (m) =>
        m.role === "tool" &&
        m.step?.kind === "spec" &&
        m.step.stepId === SPEC_PROGRESS_STEP_ID
    );
    const specBefore = specIx >= 0 ? runUiMessages[specIx] : undefined;
    if (specIx >= 0) {
      runUiMessages.splice(specIx, 1);
    }
    runUiMessages.splice(runTransientStart);
    if (specBefore?.step) {
      runUiMessages.push(specBefore);
      if (this.isActiveChat(chatId)) {
        this.postChat({
          type: "step",
          chatId,
          ...specBefore.step,
        });
      }
    }

    // onAssistant is gated on !aborted, so Stop never delivered the finale
    // bubble — surface the reason here from the AbortSignal / history.
    const fromHistory = [...snapshot.history]
      .reverse()
      .find((m) => m.role === "assistant");
    const historyText = String(fromHistory?.content || "").trim();
    const abortNotice = isAbortNoticeText(historyText)
      ? historyText
      : formatAbortedAssistantText(
          lang,
          harborAbortInfoFromCode(signalCode)
        );
    const lastUi = runUiMessages[runUiMessages.length - 1];
    if (
      !(
        lastUi?.role === "assistant" &&
        String(lastUi.text || "").trim() === abortNotice
      )
    ) {
      runUiMessages.push({ role: "assistant", text: abortNotice });
      if (this.isActiveChat(chatId)) {
        this.postChat({
          type: "assistantDone",
          chatId,
          text: abortNotice,
        });
      }
    }

    if (todoBefore?.step) {
      const cancelledPreview =
        lang === "ru" ? "Отменено пользователем" : "Cancelled by user";
      runUiMessages.push({
        ...todoBefore,
        step: {
          ...todoBefore.step,
          status: "error",
          resultPreview: cancelledPreview,
        },
      });
      if (this.isActiveChat(chatId)) {
        this.postChat({
          type: "step",
          chatId,
          stepId: TODO_STEP_ID,
          kind: "todo",
          name: TODO_TOOL,
          status: "error",
          argsPreview: todoBefore.step.argsPreview,
          steps: todoBefore.step.steps,
          resultPreview: cancelledPreview,
        });
      }
    }
    this.persistRunChatSnapshot(chatId, {
      history: snapshot.history,
      uiMessages: runUiMessages,
      selectedModel: snapshot.selectedModel,
      ...(snapshot.lastTurnModel !== undefined
        ? { lastTurnModel: snapshot.lastTurnModel }
        : {}),
      ...(typeof snapshot.contextTokens === "number"
        ? { contextTokens: snapshot.contextTokens }
        : {}),
      ...(typeof snapshot.totalInputTokens === "number"
        ? { totalInputTokens: snapshot.totalInputTokens }
        : {}),
      ...(typeof snapshot.totalOutputTokens === "number"
        ? { totalOutputTokens: snapshot.totalOutputTokens }
        : {}),
      ...(typeof snapshot.totalCacheReadTokens === "number"
        ? { totalCacheReadTokens: snapshot.totalCacheReadTokens }
        : {}),
      ...(typeof snapshot.totalCacheWriteTokens === "number"
        ? { totalCacheWriteTokens: snapshot.totalCacheWriteTokens }
        : {}),
    });
    this.setRunStateForChat(chatId);
    if (this.isActiveChat(chatId)) {
      this.postRegenerateState();
      this.postChat({ type: "stopped", chatId });
    }
  }

  /**
   * SDD-HIST-001 (Д-3/FR-HST-02): дельта-запись слота superseded-хода —
   * заменяем свой assistant-слот в store по индексу пары, зафиксированному на
   * старте хода, а не перезаписываем историю wholesale: чужой хвост (нового
   * раннера) не трогается. Это же защита таймаут-фолбэка сериализации.
   */
  private persistTurnSlotDelta(
    chatId: string,
    runHistory: ChatMessage[],
    turnSlot: number,
    userText: string
  ): void {
    const text = String(runHistory[turnSlot]?.content ?? "");
    const targets = new Set<ChatMessage[]>([runHistory]);
    const storeHistory = this.store.chats[chatId]?.history;
    if (Array.isArray(storeHistory)) {
      targets.add(storeHistory);
    }
    if (this.isActiveChat(chatId) && Array.isArray(this.history)) {
      targets.add(this.history);
    }
    for (const target of targets) {
      fillTurnSlot(target, turnSlot, text, { userText });
    }
    void this.writeStoreOnly();
  }

  private saveSession(): void {
    this.saveStore();
  }

  private pushUi(role: UiMessage["role"], text: string): void {
    this.uiMessages.push({ role, text });
    if (this.uiMessages.length > 200) {
      this.uiMessages = this.uiMessages.slice(-200);
    }
    this.saveSession();
    this.postChat({ type: "append", role, text });
  }

  private pushUiToChat(
    chatId: string | undefined,
    role: UiMessage["role"],
    text: string
  ): void {
    if (!chatId) {
      this.pushUi(role, text);
      return;
    }
    const chat = this.store.chats[chatId];
    if (!chat) {
      return;
    }
    const nextUiMessages = [...chat.uiMessages, { role, text }].slice(-200);
    touchChat(this.store, chatId, { uiMessages: nextUiMessages });
    if (this.isViewingChat(chatId)) {
      this.uiMessages = nextUiMessages;
      this.writeStoreOnly();
      this.postChat({ type: "append", role, text, chatId });
      return;
    }
    this.writeStoreOnly();
  }

  private setStatusForChat(
    chatId: string | undefined,
    text: string,
    hidden = false,
    phase?: AgentPhase,
    modelLabel?: string
  ): void {
    if (!chatId) {
      return;
    }
    const nextHidden = Boolean(hidden || !text);
    if (nextHidden) {
      this.chatStatusState.delete(chatId);
    } else {
      this.chatStatusState.set(chatId, {
        text,
        hidden: false,
        phase,
        modelLabel: modelLabel || undefined,
      });
    }
    if (this.isViewingChat(chatId)) {
      this.postChat({
        type: "status",
        chatId,
        text,
        hidden: nextHidden,
        phase,
        modelLabel: nextHidden ? undefined : modelLabel || undefined,
      });
    }
  }

  private modelLabel(id: string): string {
    if (!id) {
      return "";
    }
    const config = getConfig();
    const found = config.models.find((m) => m.id === id);
    if (!found) {
      return id;
    }
    return modelDisplayLabel(found, config.providers) || id;
  }

  private getProviderConnStatusForModel(
    modelId: string
  ): ProviderConnStatus {
    const endpoint = resolveModelEndpoint(modelId || this.selectedModel);
    const providerId = endpoint.providerId || "";
    if (!providerId) {
      return {
        providerId: "",
        providerName: endpoint.providerName || "",
        state: "error",
        message: "No provider configured",
        updatedAt: Date.now(),
      };
    }
    const existing = this.providerConnStatuses.get(providerId);
    if (existing) {
      return { ...existing };
    }
    return {
      providerId,
      providerName: endpoint.providerName || providerId,
      state: "unknown",
      updatedAt: 0,
    };
  }

  private isProviderStatusFresh(status: ProviderConnStatus | undefined): boolean {
    if (!status || status.state === "unknown" || status.state === "connecting") {
      return false;
    }
    return Date.now() - status.updatedAt < PROVIDER_PROBE_TTL_MS;
  }

  private postProviderConnStatus(status: ProviderConnStatus): void {
    const current = resolveModelEndpoint(this.selectedModel);
    const forChat =
      !status.providerId ||
      !current.providerId ||
      status.providerId === current.providerId;
    if (forChat) {
      this.postChat({
        type: "providerConnStatus",
        status,
      });
    }
    this.settingsPanel?.webview.postMessage({
      type: "providerConnStatus",
      status,
    });
  }

  private setProviderConnStatus(status: ProviderConnStatus): void {
    if (!status.providerId) {
      return;
    }
    this.providerConnStatuses.set(status.providerId, status);
    this.postProviderConnStatus(status);
  }

  private getProviderConnStatusesPayload(): ProviderConnStatus[] {
    return getConfig().providers.map((p) => {
      const existing = this.providerConnStatuses.get(p.id);
      if (existing) {
        return { ...existing };
      }
      return {
        providerId: p.id,
        providerName: p.name || p.id,
        state: "unknown" as const,
        updatedAt: 0,
      };
    });
  }

  private ensureAllProvidersProbed(force = false): void {
    for (const provider of getConfig().providers) {
      const current = this.providerConnStatuses.get(provider.id);
      if (!force && this.isProviderStatusFresh(current)) {
        this.postProviderConnStatus(current!);
        continue;
      }
      void this.probeProvider(provider.id, { force, silent: Boolean(force) });
    }
  }

  private ensureProviderProbe(modelId?: string, force = false): void {
    const endpoint = resolveModelEndpoint(modelId || this.selectedModel);
    const providerId = endpoint.providerId || "";
    if (!providerId) {
      const status: ProviderConnStatus = {
        providerId: "",
        providerName: endpoint.providerName || "",
        state: "error",
        message: "No provider configured",
        updatedAt: Date.now(),
      };
      this.postProviderConnStatus(status);
      return;
    }
    const current = this.providerConnStatuses.get(providerId);
    if (!force && this.isProviderStatusFresh(current)) {
      this.postProviderConnStatus(current!);
      return;
    }
    void this.probeProvider(providerId, { force });
  }

  private syncProviderConnPolling(): void {
    const need = this.chatSurfaceVisible || Boolean(this.settingsPanel);
    if (need) {
      this.startProviderConnPolling();
    } else {
      this.stopProviderConnPolling();
    }
  }

  private startProviderConnPolling(): void {
    if (this.providerConnPollTimer) {
      return;
    }
    if (this.settingsPanel) {
      this.ensureAllProvidersProbed(true);
    } else {
      this.ensureProviderProbe(this.selectedModel, true);
    }
    this.providerConnPollTimer = setInterval(() => {
      if (!this.chatSurfaceVisible && !this.settingsPanel) {
        this.stopProviderConnPolling();
        return;
      }
      if (this.settingsPanel) {
        this.ensureAllProvidersProbed(true);
      } else {
        void this.probeProvider(
          resolveModelEndpoint(this.selectedModel).providerId || "",
          { force: true, silent: true }
        );
      }
    }, PROVIDER_PROBE_POLL_MS);
  }

  private stopProviderConnPolling(): void {
    if (this.providerConnPollTimer) {
      clearInterval(this.providerConnPollTimer);
      this.providerConnPollTimer = undefined;
    }
  }

  private async probeProvider(
    providerId: string,
    options?: { force?: boolean; silent?: boolean }
  ): Promise<ProviderConnStatus | undefined> {
    const force = Boolean(options?.force);
    const silent = Boolean(options?.silent);
    if (!providerId) {
      return undefined;
    }
    const config = getConfig();
    const provider = config.providers.find((p) => p.id === providerId);
    const endpoint = provider
      ? resolveProviderEndpoint(provider)
      : resolveModelEndpoint(this.selectedModel);

    const existing = this.providerConnStatuses.get(providerId);
    if (!force && this.isProviderStatusFresh(existing)) {
      return existing!;
    }

    const inFlight = this.providerProbePromises.get(providerId);
    if (inFlight) {
      return inFlight;
    }

    if (!silent || !existing || existing.state === "unknown") {
      const connecting: ProviderConnStatus = {
        providerId,
        providerName: endpoint.providerName || providerId,
        state: "connecting",
        updatedAt: Date.now(),
      };
      this.setProviderConnStatus(connecting);
    }

    const promise = (async (): Promise<ProviderConnStatus> => {
      const probeUrl = resolveProviderProbeUrl({
        baseUrl: endpoint.baseUrl,
        statusUrl: endpoint.statusUrl,
      });
      if (!probeUrl) {
        const status: ProviderConnStatus = {
          providerId,
          providerName: endpoint.providerName || providerId,
          state: "error",
          message: "No base URL",
          updatedAt: Date.now(),
        };
        this.setProviderConnStatus(status);
        return status;
      }

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        PROVIDER_PROBE_TIMEOUT_MS
      );
      try {
        const client = getOpenAICompatibleClient(
          endpoint.baseUrl || probeUrl,
          endpoint.apiKey,
          {
            rejectUnauthorized: config.rejectUnauthorized,
            caBundlePath: config.caBundlePath,
          }
        );
        const defaultModelsUrl = endpoint.baseUrl
          ? resolveProviderProbeUrl({ baseUrl: endpoint.baseUrl })
          : "";
        if (probeUrl === defaultModelsUrl) {
          const models = await client.listModels(controller.signal);
          const status: ProviderConnStatus = {
            providerId,
            providerName: endpoint.providerName || providerId,
            state: "connected",
            modelCount: models.length,
            updatedAt: Date.now(),
          };
          this.setProviderConnStatus(status);
          return status;
        }
        await client.probeGet(probeUrl, controller.signal);
        const status: ProviderConnStatus = {
          providerId,
          providerName: endpoint.providerName || providerId,
          state: "connected",
          updatedAt: Date.now(),
        };
        this.setProviderConnStatus(status);
        return status;
      } catch (error) {
        const aborted =
          controller.signal.aborted ||
          (error instanceof Error &&
            (error.message === "aborted" || /abort/i.test(error.message)));
        const raw = error instanceof Error ? error.message : String(error);
        const status: ProviderConnStatus = {
          providerId,
          providerName: endpoint.providerName || providerId,
          state: "error",
          message: (aborted ? "Timeout" : raw).slice(0, 160),
          updatedAt: Date.now(),
        };
        this.setProviderConnStatus(status);
        return status;
      } finally {
        clearTimeout(timer);
      }
    })();

    this.providerProbePromises.set(providerId, promise);
    try {
      return await promise;
    } finally {
      this.providerProbePromises.delete(providerId);
    }
  }

  private async handleListProviderModels(message: {
    requestId: string;
    providerId: string;
    baseUrl?: string;
    apiKey?: string;
    rejectUnauthorized?: boolean;
    caBundlePath?: string;
  }): Promise<void> {
    const requestId = String(message.requestId || "");
    const providerId = String(message.providerId || "").trim();
    const config = getConfig();
    const saved = config.providers.find((p) => p.id === providerId);
    const baseUrl = String(message.baseUrl || saved?.baseUrl || "")
      .trim()
      .replace(/\/$/, "");
    const apiKey =
      typeof message.apiKey === "string"
        ? message.apiKey
        : saved?.apiKey || "";
    const rejectUnauthorized =
      typeof message.rejectUnauthorized === "boolean"
        ? message.rejectUnauthorized
        : config.rejectUnauthorized;
    const caBundlePath =
      typeof message.caBundlePath === "string" && message.caBundlePath.trim()
        ? message.caBundlePath.trim()
        : config.caBundlePath;

    const reply = (payload: {
      models?: ListedProviderModel[];
      error?: string;
    }): void => {
      this.settingsPanel?.webview.postMessage({
        type: "providerModelsListed",
        requestId,
        providerId,
        models: payload.models || [],
        error: payload.error,
      });
    };

    if (!providerId) {
      reply({ error: "No provider id" });
      return;
    }
    if (!baseUrl) {
      reply({ error: "No base URL" });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      PROVIDER_PROBE_TIMEOUT_MS
    );
    try {
      const client = getOpenAICompatibleClient(baseUrl, apiKey, {
        rejectUnauthorized,
        caBundlePath,
      });
      const models = await client.listModels(controller.signal);
      reply({ models });
    } catch (error) {
      const aborted =
        controller.signal.aborted ||
        (error instanceof Error &&
          (error.message === "aborted" || /abort/i.test(error.message)));
      const raw = error instanceof Error ? error.message : String(error);
      reply({ error: (aborted ? "Timeout" : raw).slice(0, 240) });
    } finally {
      clearTimeout(timer);
    }
  }

  private postAgentsList(): void {
    const lang = resolveUiLanguage(getConfig().language);
    const workspaceFolder = this.workspaceDisplayName();
    const list = buildAgentsList(this.store).map((a) => {
      const diff = this.pendingDiff.get(a.id);
      return {
        id: a.id,
        name: a.name,
        model: this.modelLabel(a.model) || a.model || "—",
        preview: a.preview,
        time: formatListTime(a.updatedAt || a.createdAt, lang),
        // Сырое время для группировки «Сегодня / Вчера / …» в панели:
        // список отсортирован по последней активности.
        ts: a.updatedAt || a.createdAt,
        active: a.active,
        empty: a.empty,
        pinned: a.pinned,
        mode: a.mode,
        runState: this.runStateForAgent(a.id),
        runMode: this.runModeForAgent(a.id),
        // Папка проекта для карточки при наведении на чат: worktree-папка,
        // если чат в отдельной ветке, иначе корневая папка workspace.
        ...(a.worktreePath
          ? { folder: path.basename(a.worktreePath) }
          : workspaceFolder
            ? { folder: workspaceFolder }
            : {}),
        ...(a.worktreeBranch
          ? {
              worktreeBranch: a.worktreeBranch,
              worktreePath: a.worktreePath,
              worktreeState: a.worktreeState,
            }
          : {}),
        ...(diff ? { diffAdded: diff.added, diffRemoved: diff.removed } : {}),
      };
    });
    this.postChat({
      type: "agentsList",
      agents: list,
      archivedCount: buildArchiveList(this.store).length,
      screen: this.store.screen,
    });
    this.pendingDiff.scheduleIfStale();
  }

  private postArchiveList(): void {
    const lang = resolveUiLanguage(getConfig().language);
    const archive = buildArchiveList(this.store);
    this.postChat({
      type: "archiveList",
      agents: archive.map((a) => ({
        id: a.id,
        name: a.name,
        preview: a.preview,
        time: formatListTime(a.archivedAt, lang),
        ...(a.worktreeBranch
          ? {
              worktreeBranch: a.worktreeBranch,
              worktreePath: a.worktreePath,
              worktreeState: a.worktreeState,
            }
          : {}),
      })),
      screen: "archive",
    });
  }

  private async postChatScreen(highlightMessageIndex?: number): Promise<void> {
    if (this.acknowledgeViewedChatRunState(this.store.activeChatId)) {
      this.postAgentsList();
    }
    const config = getConfig();
    const models = getEnabledModels();
    if (!this.selectedModel || !models.some((m) => m.id === this.selectedModel)) {
      this.selectedModel =
        models.find((m) => m.id === config.defaultModel)?.id ??
        models[0]?.id ??
        "";
      if (this.store.activeChatId && this.store.chats[this.store.activeChatId]) {
        touchChat(this.store, this.store.activeChatId, {
          selectedModel: this.selectedModel,
        });
        this.writeStoreOnly();
      }
    }
    const agent = this.store.agents.find((a) => a.id === this.store.activeAgentId);
    const agentName = agent
      ? getAgentDisplayName(agent, this.store.chats[this.store.activeChatId])
      : "Agent";
    const branches = agent ? buildBranchesList(this.store, agent.id) : [];
    const providerConnStatus = this.getProviderConnStatusForModel(
      this.selectedModel
    );
    const payload: Extract<HostToWebview, { type: "showChat" }> = {
      type: "showChat",
      models,
      selectedModel: this.selectedModel,
      selectedMode: this.selectedMode,
      selectedTddMode: this.selectedTddMode,
      selectedReasoningEffort:
        this.resolveReasoningEffortForModel(this.selectedModel) || "",
      uiMessages: await this.enrichUiMessages(this.uiMessages),
      busy: this.isChatRunning(this.store.activeChatId),
      runStartedAt: this.chatRunStartedAtMs(this.store.activeChatId),
      canRegenerate: this.canRegenerate(),
      agentId: agent?.id || "",
      agentName,
      chatTitle: agentName,
      workspaceName: this.workspaceDisplayName(),
      chatId: this.store.activeChatId || "",
      branches,
      contextUsed: this.contextTokens,
      contextMax: getContextWindow(this.selectedModel),
      contextBreakdown:
        this.chatContextBreakdown(this.store.activeChatId),
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalCacheReadTokens: this.totalCacheReadTokens,
      totalCacheWriteTokens: this.totalCacheWriteTokens,
      lastPromptTokens: this.activeLastRequestUsage().promptTokens,
      lastCacheReadTokens: this.activeLastRequestUsage().cacheReadTokens,
      scrollTop: this.store.chats[this.store.activeChatId || ""]?.scrollTop,
      status: this.chatStatusState.get(this.store.activeChatId || "") || null,
      gitBranch: await this.workspaceGitBranch(),
      gitAvailable: await this.workspaceGitAvailable(),
      worktree: chatWorktreeView(this.store.chats[this.store.activeChatId || ""]),
      providerConnStatus,
      fontSize: getConfig().fontSize,
      chatMaxWidth: getConfig().chatMaxWidth,
      appearanceTheme: getConfig().appearance.theme,
      appearanceBrightness: getConfig().appearance.brightness,
      appearanceBackdrop: getConfig().appearance.backdrop,
    };
    if (
      typeof highlightMessageIndex === "number" &&
      Number.isInteger(highlightMessageIndex) &&
      highlightMessageIndex >= 0
    ) {
      payload.highlightMessageIndex = highlightMessageIndex;
    }
    this.postChat(payload);
    this.ensureProviderProbe(this.selectedModel);
    this.scheduleScmRefresh();
  }

  private async postSlashCommandsList(): Promise<void> {
    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const commands = await listHarborUserCommands(cwd);
    this.postChat({
      type: "slashCommandsList",
      commands: commands.map((c) => ({
        name: c.name,
        description: c.description,
        source: c.source,
      })),
    });
  }

  private gitWorkspaceCwd(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  private async workspaceGitBranch(): Promise<string | undefined> {
    const cwd = this.gitWorkspaceCwd();
    if (!cwd) {
      return undefined;
    }
    return readCurrentBranch(cwd);
  }

  private async workspaceGitAvailable(): Promise<boolean> {
    const cwd = this.gitWorkspaceCwd();
    if (!cwd) {
      return false;
    }
    return readIsGitRepo(cwd);
  }

  // ─── Worktree Sessions (SDD-WT-001) ──────────────────────────────────────

  /** Main workspace folder — the fallback root for worktree resolution. */
  private worktreeFallbackRoot(): string {
    return (
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ||
      this.storageUri()?.fsPath ||
      process.cwd()
    );
  }

  /** Repo-facing root for a chat: its worktree when usable, else main workspace. */
  private chatWorkspaceRoot(chatId: string | undefined): string {
    const id = String(chatId || "").trim();
    const chat = id ? this.store.chats[id] : undefined;
    return resolveChatRoots(chat, this.worktreeFallbackRoot()).repoRoot;
  }

  private postWorktreeState(chatId: string): void {
    const id = String(chatId || "").trim();
    this.postChat({
      type: "worktreeState",
      chatId: id,
      worktree: chatWorktreeView(this.store.chats[id]),
    });
  }

  /** Create the worktree for a fresh chat (when enabled). Fail-open. */
  private async attachWorktreeToChat(
    chat: ChatSession,
    baseRef?: string
  ): Promise<void> {
    const config = getConfig();
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder || !config.worktree.enabled) {
      return;
    }
    this.postWorktreeState(chat.id);
    const result = await ensureWorktreeForNewChat(chat, {
      repoRoot: folder,
      settings: config.worktree,
      baseRef,
    });
    if (!result.ok) {
      void vscode.window.showWarningMessage(
        `Worktree not created: ${result.error || "git error"}`
      );
    }
    this.saveStore();
    this.postAgentsList();
    this.postWorktreeState(chat.id);
  }

  /** Re-check a stored binding before a turn; falls back to main root when missing. */
  private async ensureChatWorktreeReady(chatId: string): Promise<string> {
    const id = String(chatId || "").trim();
    const chat = id ? this.store.chats[id] : undefined;
    if (
      chat?.worktree &&
      chat.worktree.state !== "removed" &&
      chat.worktree.state !== "error"
    ) {
      const before = chat.worktree.state || "ready";
      await refreshChatWorktree(chat, this.worktreeFallbackRoot());
      const after = chat.worktree.state || "ready";
      if (before !== after) {
        this.saveStore();
        this.postWorktreeState(id);
      }
    }
    return this.chatWorkspaceRoot(id);
  }

  /** Manual worktree actions from the panel (open/merge/remove). */
  private async handleWorktreeAction(
    action: string,
    chatIdRaw: string | undefined,
    options?: { force?: boolean; deleteBranch?: boolean }
  ): Promise<void> {
    const chatId = String(chatIdRaw || this.store.activeChatId || "").trim();
    const chat = this.store.chats[chatId];
    const binding = chat?.worktree;
    if (!chat || !binding) {
      return;
    }
    const fallback = this.worktreeFallbackRoot();
    const sendResult = (ok: boolean, message: string, needsForce?: boolean) => {
      this.postChat({
        type: "worktreeResult",
        chatId,
        action,
        ok,
        message,
        ...(needsForce ? { needsForce: true } : {}),
        worktree: chatWorktreeView(chat),
      });
    };
    if (action === "copyPath") {
      sendResult(true, binding.path);
      return;
    }
    if (action === "openFolder") {
      if (!chatWorktreeUsable(chat)) {
        sendResult(false, binding.error || "worktree is not available");
        return;
      }
      await vscode.commands.executeCommand(
        "vscode.openFolder",
        vscode.Uri.file(binding.path),
        true
      );
      sendResult(true, binding.path);
      return;
    }
    if (action === "reveal") {
      if (!fs.existsSync(binding.path)) {
        sendResult(false, `worktree directory is missing: ${binding.path}`);
        return;
      }
      await vscode.commands.executeCommand(
        "revealFileInOS",
        vscode.Uri.file(binding.path)
      );
      sendResult(true, binding.path);
      return;
    }
    if (action === "merge") {
      const result = await mergeWorktreeForChat(chat, fallback);
      if (result.ok) {
        this.saveStore();
        this.postWorktreeState(chatId);
        void vscode.window.showInformationMessage(
          `Worktree merged: ${result.message.split(/\r?\n/)[0] || binding.branch}`
        );
      }
      sendResult(result.ok, result.message);
      return;
    }
    if (action === "remove") {
      const result = await removeWorktreeForChat(chat, fallback, {
        force: options?.force,
        deleteBranch: options?.deleteBranch,
      });
      if (result.needsForce) {
        sendResult(false, result.message, true);
        return;
      }
      if (result.ok) {
        this.saveStore();
        this.postAgentsList();
      }
      this.postWorktreeState(chatId);
      sendResult(result.ok, result.message);
    }
  }

  /** Notice: worktrees survive chat/agent deletion (manual lifecycle). */
  private notifyPreservedWorktrees(chatIds: readonly string[]): void {
    const bindings = worktreeBindingsOfChats(
      chatIds.map((id) => this.store.chats[id])
    );
    if (!bindings.length) {
      return;
    }
    const lines = bindings.map((b) => `${b.path} (${b.branch})`).join("\n");
    void vscode.window.showInformationMessage(
      `Worktree(s) kept on disk — remove manually:\n${lines}`
    );
  }

  private async postGitPanelData(): Promise<void> {
    const cwd = this.gitWorkspaceCwd();
    if (!cwd) {
      this.postChat({
        type: "gitPanelData",
        state: {
          branches: [],
          files: [],
          layout: { nodes: [], edges: [], laneRows: [], columnCount: 0 },
          error: "No workspace folder open",
        },
      });
      return;
    }
    const state = await readGitPanelState(cwd);
    this.postChat({ type: "gitPanelData", state });
  }

  private async runGitPanelAction(
    action: string,
    run: (cwd: string) => Promise<GitCommandResult>
  ): Promise<void> {
    const cwd = this.gitWorkspaceCwd();
    if (!cwd) {
      this.postChat({
        type: "gitOpResult",
        action,
        ok: false,
        error: "No workspace folder open",
      });
      return;
    }
    const result = await run(cwd);
    this.postChat({
      type: "gitOpResult",
      action,
      ok: result.ok,
      error: result.error,
      output: result.output,
    });
    await this.postGitPanelData();
  }

  private async onMessage(message: WebviewToHost): Promise<void> {
    switch (message.type) {
      case "promptSuggestionDebug" as WebviewToHost["type"]:
        promptSuggestionLog(
          `webview: ${String((message as { text?: unknown }).text || "")}`
        );
        return;
      case "ready":
        if (message.surface === "settings") {
          this.postSettings();
          void this.postProviderAuthStatuses();
          this.postSkillsList();
          this.settingsPanel?.webview.postMessage({
            type: "showSettings",
            openMcp: this.pendingSettingsOpenMcp,
            settingsCategory: this.pendingSettingsSection,
          });
          this.pendingSettingsOpenMcp = false;
          this.pendingSettingsSection = undefined;
        } else {
          void this.postInit().then(() => this.repostPendingAskQuestions());
          void this.postSlashCommandsList();
        }
        break;
      case "initApplied":
        // Ack: the panel rendered the initial state. Nothing to do in VS Code
        // (webview postMessage does not drop); the JetBrains host uses it to
        // stop its cold-start ready retries.
        return;
      case "modelChanged": {
        // Guard against stale modelChanged arriving after a chat switch:
        // if the webview sent this for a different chat, ignore it — the
        // new active chat's model was already hydrated by openAgent.
        const msgChatId = String(message.chatId || "");
        if (
          msgChatId &&
          this.store.activeChatId &&
          msgChatId !== this.store.activeChatId
        ) {
          break;
        }
        this.selectedModel = String(message.model || "").trim();
        if (this.store.activeChatId && this.store.chats[this.store.activeChatId]) {
          touchChat(this.store, this.store.activeChatId, {
            selectedModel: this.selectedModel,
          });
        }
        this.saveSession();
        this.postContextUsage();
        this.postRegenerateState();
        this.postChat({
          type: "modelsUpdated",
          models: getEnabledModels(),
          selectedModel: this.selectedModel,
          selectedReasoningEffort:
            this.resolveReasoningEffortForModel(this.selectedModel) || "",
        });
        this.ensureProviderProbe(this.selectedModel);
        break;
      }
      case "modeChanged": {
        const msgChatId = String(message.chatId || "");
        if (
          msgChatId &&
          this.store.activeChatId &&
          msgChatId !== this.store.activeChatId
        ) {
          break;
        }
        this.selectedMode = getModeById(message.mode).id;
        if (this.store.activeChatId && this.store.chats[this.store.activeChatId]) {
          touchChat(this.store, this.store.activeChatId, {
            selectedMode: this.selectedMode,
          });
        }
        this.saveSession();
        break;
      }
      case "tddChanged": {
        const msgChatId = String(message.chatId || "");
        if (
          msgChatId &&
          this.store.activeChatId &&
          msgChatId !== this.store.activeChatId
        ) {
          break;
        }
        this.selectedTddMode = message.tddMode === true;
        if (this.store.activeChatId && this.store.chats[this.store.activeChatId]) {
          touchChat(this.store, this.store.activeChatId, {
            tddMode: this.selectedTddMode,
          });
        }
        this.saveSession();
        break;
      }
      case "reasoningEffortChanged": {
        const msgChatId = String(message.chatId || "");
        if (
          msgChatId &&
          this.store.activeChatId &&
          msgChatId !== this.store.activeChatId
        ) {
          break;
        }
        const next =
          normalizeReasoningEffort(message.reasoningEffort) || "";
        this.selectedReasoningEffort = next;
        if (this.store.activeChatId && this.store.chats[this.store.activeChatId]) {
          touchChat(this.store, this.store.activeChatId, {
            selectedReasoningEffort: next || undefined,
          });
        }
        this.saveSession();
        break;
      }
      case "newChat":
        this.newChat();
        break;
      case "requestPromptSuggestion": {
        const id = String(message.chatId || "").trim();
        if (id && !this.chatRuns.has(id)) {
          this.schedulePromptSuggestion(id);
        }
        break;
      }
      case "newAgent":
        await this.createAgent();
        break;
      case "worktreeAction":
        await this.handleWorktreeAction(
          String(message.action || ""),
          message.chatId,
          {
            force: Boolean(message.force),
            deleteBranch:
              typeof message.deleteBranch === "boolean"
                ? message.deleteBranch
                : undefined,
          }
        );
        break;
      case "showAgents":
        this.persistActiveChat();
        this.ensureChatReady();
        this.hydrateActiveChat();
        this.setScreen("chat");
        this.saveStore();
        this.postAgentsList();
        await this.postChatScreen();
        this.postChat({
          type: "showAgents",
          busy: this.isChatRunning(this.store.activeChatId),
          runStartedAt: this.chatRunStartedAtMs(this.store.activeChatId),
        });
        break;
      case "showArchive":
        this.persistActiveChat();
        this.setScreen("archive");
        this.saveStore();
        this.postArchiveList();
        this.postChat({
          type: "showArchive",
          busy: this.isChatRunning(this.store.activeChatId),
          runStartedAt: this.chatRunStartedAtMs(this.store.activeChatId),
        });
        break;
      case "showSettings":
        this.openSettingsEditor();
        break;
      case "closeSettings":
        this.closeSettingsEditor();
        break;
      case "saveSettings":
        try {
          await this.saveSettings(message.settings as SettingsPayload);
        } catch (error) {
          this.postSettingsSaveResult(
            false,
            String((error as Error)?.message || error)
          );
        }
        break;
      case "gennadiyLogin":
        if (message.providerId) {
          await this.handleProviderAuthLogin(message.providerId);
        } else {
          // No row named: the first provider with an interactive sign-in
          // (the row's `auth.command.loginCommand`, a plugin script).
          await openProviderAuthLogin();
        }
        break;
      case "providerAuthStatusRequest":
        this.postProviderAuthStatuses(message.providerId);
        break;
      case "saveModes":
        // Wire payload is validated here (the shared contract keeps the settings
        // shape loose); see SettingsPayload below.
        await this.saveModes(message.modes as SettingsPayload["modes"]);
        break;
      case "figmaConnect":
        await this.handleFigmaConnect();
        break;
      case "figmaDisconnect":
        await this.handleFigmaDisconnect();
        break;
      case "figmaConnectPat":
        await this.handleFigmaConnectPat(message.token);
        break;
      case "figmaRefreshStatus":
        await this.refreshFigmaStatus();
        break;
      case "mcpRefreshList":
        this.postMcpServersList();
        break;
      case "mcpUpsertServer":
        await this.handleMcpUpsert(message.server);
        break;
      case "mcpDeleteServer":
        await this.handleMcpDelete(message.id);
        break;
      case "mcpSetEnabled":
        await this.handleMcpSetEnabled(message.id, message.enabled);
        break;
      case "skillsRefreshList":
        this.postSkillsList();
        break;
      case "skillsSetSourceEnabled":
        await this.handleSkillsSetSourceEnabled(
          String(message.source || ""),
          Boolean(message.enabled),
          String(message.path || "")
        );
        break;
      case "skillsRemoveDirectory":
        await this.handleSkillsRemoveDirectory(String(message.path || ""));
        break;
      case "skillsOpenPath":
        await this.handleSkillsOpenPath(String(message.path || ""));
        break;
      case "pluginsRefreshList":
        this.postPluginsList();
        break;
      case "pluginsInstall":
        await this.handlePluginsInstall(
          String(message.spec || ""),
          message.scope === "workspace" ? "workspace" : "global"
        );
        break;
      case "pluginsSetEnabled":
        await this.handlePluginsSetEnabled(
          String(message.name || ""),
          Boolean(message.enabled)
        );
        break;
      case "pluginsUninstall":
        await this.handlePluginsUninstall(String(message.name || ""));
        break;
      case "pluginsOpenPath":
        await this.handleSkillsOpenPath(String(message.path || ""));
        break;
      case "pluginsSaveSettings": {
        const pluginName = String(message.name || "").trim();
        if (pluginName) {
          writePluginSettings(pluginName, message.values || {});
          this.postPluginsList();
        }
        break;
      }
      case "soundFileRead":
        await this.handleSoundFileRead(message);
        break;
      case "listProviderModels":
        await this.handleListProviderModels(message);
        break;
      case "openAgent":
        this.openAgent(message.agentId);
        break;
      case "renameAgent": {
        const agent = this.store.agents.find((a) => a.id === message.agentId);
        if (agent && message.name.trim()) {
          applyAgentName(
            this.store,
            agent.id,
            message.name.trim(),
            "user"
          );
          this.saveStore();
          this.postAgentsList();
          const renamed: Extract<HostToWebview, { type: "agentRenamed" }> = {
            type: "agentRenamed",
            agentId: agent.id,
            name: agent.name,
          };
          if (agent.id === this.store.activeAgentId) {
            renamed.branches = buildBranchesList(this.store, agent.id);
          }
          this.postChat(renamed);
        }
        break;
      }
      case "archiveAgent":
        await this.archiveAgent(message.agentId);
        break;
      case "pinAgent":
        if (
          setAgentPinnedInStore(
            this.store,
            message.agentId,
            Boolean(message.pinned)
          )
        ) {
          this.saveStore();
          this.postAgentsList();
        }
        break;
      case "duplicateAgent":
        this.duplicateAgent(message.agentId);
        break;
      case "restoreAgent":
        this.restoreAgent(message.agentId);
        break;
      case "deleteAgent":
        await this.confirmDeleteAgent(message.agentId);
        break;
      case "deleteAllArchived":
        await this.confirmDeleteAllArchived();
        break;
      case "stop": {
        // The webview names the chat it is showing: the store's active chat can
        // lag behind after a switch, and then Stop aborted nothing at all.
        const stopChatId = message.chatId || this.store.activeChatId;
        this.abortChatRun(stopChatId, "user-stop");
        cancelPendingAskQuestions(stopChatId);
        this.setStatusForChat(stopChatId, "", true);
        this.postRegenerateState();
        this.postChat({
          type: "stopped",
          chatId: stopChatId,
        });
        break;
      }
      case "regenerate":
        await this.handleRegenerate(
          getModeById(message.agentMode).id,
          message.reasoningEffort
        );
        break;
      case "editUserMessage":
        await this.handleEditUserMessage(
          Number(message.index),
          message.userOrdinal,
          String(message.text || ""),
          String(message.model || ""),
          message.attachments,
          getModeById(message.agentMode).id,
          message.reasoningEffort
        );
        break;
      case "pickAttachments":
        await this.pickAttachmentsFromUi({
          imagesOnly: Boolean(message.imagesOnly),
        });
        break;
      case "searchFiles": {
        const requestId = String(message.requestId || "");
        const query = String(message.query || "");
        try {
          const files = await searchWorkspaceFiles(query, 12);
          this.postChat({
            type: "fileSearchResults",
            requestId,
            files,
          });
        } catch {
          this.postChat({
            type: "fileSearchResults",
            requestId,
            files: [],
          });
        }
        break;
      }
      case "searchChat": {
        const requestId = String(message.requestId || "");
        this.persistActiveChat();
        const hits = searchChatMessages(this.store, {
          query: String(message.query || ""),
          scope: message.scope,
          role: message.role,
          date: message.date,
          activeAgentId: this.store.activeAgentId,
          limit: 50,
        }).map((hit) => ({
          ...hit,
          time: formatListTime(
            hit.updatedAt,
            resolveUiLanguage(getConfig().language)
          ),
        }));
        this.postChat({
          type: "chatSearchResults",
          requestId,
          hits,
        });
        break;
      }
      case "openSearchHit": {
        const agentId = String(message.agentId || "");
        const messageIndex = Number(message.messageIndex);
        const chatId = String(message.chatId || "");
        if (!agentId || !Number.isInteger(messageIndex) || messageIndex < 0) {
          break;
        }
        this.openAgent(agentId, messageIndex, chatId || undefined);
        break;
      }
      case "branchFromMessage":
        this.branchFromMessage(Number(message.messageIndex));
        break;
      case "switchBranch":
        this.switchBranch(String(message.chatId || ""));
        break;
      case "deleteBranch":
        void this.deleteBranch(String(message.chatId || ""));
        break;
      case "attachUris": {
        const attached = await this.attachUrisFromDrop(
          (Array.isArray(message.uris) ? message.uris : [])
            .map((u) => {
              try {
                return vscode.Uri.parse(String(u || ""));
              } catch {
                return undefined;
              }
            })
            .filter((u): u is vscode.Uri => Boolean(u))
        );
        // Пути из drop не прочитались — панель прикрепит сами файлы из drop.
        if (!attached && typeof message.dropId === "string" && message.dropId) {
          this.postChat({ type: "attachUrisEmpty", dropId: message.dropId });
        }
        break;
      }
      case "attachFiles":
        try {
          const persisted = await persistIncomingAttachments(
            Array.isArray(message.files) ? message.files : [],
            this.storageUri()
          );
          await this.postAttachments(persisted);
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          void vscode.window.showErrorMessage(text);
        }
        break;
      case "openFile":
        await this.openWorkspaceFile(
          message.path,
          typeof message.line === "number" ? message.line : undefined
        );
        break;
      case "openFileDiff":
        await this.openWorkspaceFileDiff(message.path);
        break;
      case "openArtifact":
        await this.openWorkspaceArtifactInBrowser(message.path);
        break;
      case "openPlanMarkdown":
        await this.openPlanMarkdown(String(message.text || ""), {
          reveal: message.reveal === "preview" ? "preview" : "editor",
          keepExisting: message.keepExisting === true,
        });
        break;
      case "requestLivePlanStatus": {
        this.postChat({
          type: "livePlanStatus",
          text: await this.readLivePlanMarkdown(),
        });
        break;
      }
      case "requestLivePlanForBuild": {
        const live = await this.readLivePlanMarkdown();
        const fallback = stripPlanImplementWrapper(
          String(message.fallbackText || "")
        );
        const text = live || fallback;
        this.postChat({
          type: "livePlanForBuild",
          requestId: String(message.requestId || ""),
          text,
        });
        break;
      }
      case "commitAndPush":
        await this.handleCommitAndPush(
          Array.isArray(message.paths) ? message.paths : []
        );
        break;
      case "openScm":
        this.pendingScmReturnRefresh = true;
        await vscode.commands.executeCommand("workbench.view.scm");
        break;
      case "gitPanelRequest":
        await this.postGitPanelData();
        break;
      case "gitShowCommit": {
        const cwd = this.gitWorkspaceCwd();
        if (!cwd) {
          this.postChat({
            type: "gitCommitDiff",
            hash: String(message.hash || ""),
            text: "",
            error: "No workspace folder open",
          });
          break;
        }
        const hash = String(message.hash || "");
        const diff = await readCommitDiff(cwd, hash);
        this.postChat({
          type: "gitCommitDiff",
          hash,
          text: diff.text,
          error: diff.error,
        });
        break;
      }
      case "gitStagePaths":
        await this.runGitPanelAction("stage", (cwd) =>
          gitStagePaths(
            cwd,
            Array.isArray(message.paths) ? message.paths : [],
            message.stage !== false
          )
        );
        break;
      case "gitDiscardPaths":
        await this.runGitPanelAction("discard", (cwd) =>
          gitDiscardPaths(cwd, Array.isArray(message.paths) ? message.paths : [])
        );
        break;
      case "gitCommit":
        await this.runGitPanelAction("commit", (cwd) =>
          gitCommit(
            cwd,
            String(message.message || ""),
            Array.isArray(message.paths) ? message.paths : undefined,
            message.amend === true
          )
        );
        break;
      case "gitCheckoutBranch":
        await this.runGitPanelAction("checkout", (cwd) =>
          gitCheckoutBranch(cwd, String(message.name || ""))
        );
        break;
      case "gitCreateBranch":
        await this.runGitPanelAction("createBranch", (cwd) =>
          gitCreateBranch(
            cwd,
            String(message.name || ""),
            message.startPoint ? String(message.startPoint) : undefined
          )
        );
        break;
      case "gitDeleteBranch":
        await this.runGitPanelAction("deleteBranch", (cwd) =>
          gitDeleteBranch(
            cwd,
            String(message.name || ""),
            message.force === true
          )
        );
        break;
      case "gitMergeBranch":
        await this.runGitPanelAction("merge", (cwd) =>
          gitMergeBranch(cwd, String(message.name || ""))
        );
        break;
      case "gitRebaseBranch":
        await this.runGitPanelAction("rebase", (cwd) =>
          gitRebaseBranch(cwd, String(message.name || ""))
        );
        break;
      case "gitCherryPick":
        await this.runGitPanelAction("cherryPick", (cwd) =>
          gitCherryPick(cwd, String(message.hash || ""))
        );
        break;
      case "gitReset":
        await this.runGitPanelAction("reset", (cwd) =>
          gitReset(
            cwd,
            String(message.hash || ""),
            message.mode === "soft" || message.mode === "mixed"
              ? message.mode
              : "hard"
          )
        );
        break;
      case "gitPush":
        await this.runGitPanelAction("push", (cwd) =>
          gitPush(cwd, message.setUpstream === true)
        );
        break;
      case "gitPull":
        await this.runGitPanelAction("pull", (cwd) => gitPull(cwd));
        break;
      case "gitFetch":
        await this.runGitPanelAction("fetch", (cwd) => gitFetch(cwd));
        break;
      case "openExternal": {
        const raw = message.url?.trim();
        if (raw && /^https?:\/\//i.test(raw)) {
          await vscode.env.openExternal(vscode.Uri.parse(raw));
        }
        break;
      }
      case "copyText": {
        const text = String(message.text || "");
        if (text) {
          await vscode.env.clipboard.writeText(text);
          this.postChat({ type: "copied" });
        }
        break;
      }
      case "requestClipboardText": {
        const requestId = String(message.requestId || "");
        let text = "";
        try {
          text = await vscode.env.clipboard.readText();
        } catch {
          text = "";
        }
        this.postChat({
          type: "clipboardText",
          requestId,
          text,
        });
        break;
      }
      case "chatScroll": {
        const chatId = String(message.chatId || "");
        const chat = this.store.chats[chatId];
        const scrollTop = Number(message.scrollTop);
        if (chat && Number.isFinite(scrollTop) && scrollTop >= 0) {
          chat.scrollTop = scrollTop;
          this.writeStoreOnly();
        }
        break;
      }
      case "send":
        // Ack before any await: everything the webview receives after this is
        // for the new run; idle/finale catch-up of the previous run that was
        // already in flight arrives before it (queued-send guard in panel).
        if (message.clientSendId) {
          this.postChat({
            type: "sendAccepted",
            chatId: this.store.activeChatId,
            clientSendId: String(message.clientSendId),
          });
        }
        await this.handleSend(message.text, message.model, {
          attachments: message.attachments,
          agentMode: getModeById(message.agentMode).id,
          reasoningEffort: message.reasoningEffort,
          tddMode: message.tddMode === true,
        });
        break;
      case "toolApprovalResult":
        resolveToolApproval(
          String(message.requestId || ""),
          message.approved === true
        );
        break;
      case "askQuestionResult":
        resolveAskQuestionAnswer(
          String(message.requestId || ""),
          message.answer == null ? null : String(message.answer)
        );
        break;
      case "cancelSubagent": {
        const cancelChatId = String(
          message.chatId || this.store.activeChatId || ""
        );
        const agentId = String(message.agentId || "").trim();
        if (agentId) {
          cancelChatSubagent(cancelChatId, agentId);
        }
        break;
      }
      case "cancelSubagents": {
        const cancelChatId = String(
          message.chatId || this.store.activeChatId || ""
        );
        cancelChatSubagents(cancelChatId);
        break;
      }
      case "restoreCheckpoint": {
        const chatId = String(message.chatId || this.store.activeChatId || "");
        const runCount = Number(message.checkpointRunCount);
        const result = await restoreChatCheckpoint(chatId, {
          checkpointRunCount: Number.isFinite(runCount) && runCount > 0
            ? runCount
            : undefined,
          cwd: this.chatWorkspaceRoot(chatId),
        });
        if (result.ok) {
          const edited =
            this.store.chats[chatId]?.lastAgentEditedPaths || [];
          await reloadEditorsAfterCheckpointRestore(edited);
        }
        this.postChat({
          type: result.ok ? "status" : "runFailed",
          text: result.ok
            ? "Workspace restored from checkpoint"
            : result.error || "Checkpoint restore failed",
          chatId,
        });
        break;
      }
      case "compareCheckpoint": {
        const chatId = String(message.chatId || this.store.activeChatId || "");
        const runCount = Number(message.checkpointRunCount);
        const result = await compareChatCheckpoint(chatId, {
          checkpointRunCount: Number.isFinite(runCount) && runCount > 0
            ? runCount
            : undefined,
          cwd: this.chatWorkspaceRoot(chatId),
        });
        if (!result.ok) {
          this.postChat({
            type: "runFailed",
            text: result.error || "Checkpoint compare failed",
            chatId,
          });
          break;
        }
        const diffs = result.diffs || [];
        if (!diffs.length) {
          this.postChat({
            type: "status",
            text: "Checkpoint matches the workspace — no changes",
            chatId,
          });
          break;
        }
        await this.openCheckpointDiffEditors(diffs);
        break;
      }
    }
  }

  /**
   * Open checkpoint-vs-workspace diffs: a single file opens directly,
   * several files go through a QuickPick first.
   */
  private async openCheckpointDiffEditors(
    diffs: Array<{ filePath: string; leftContent: string; rightContent: string }>
  ): Promise<void> {
    const openOne = async (diff: {
      filePath: string;
      leftContent: string;
      rightContent: string;
    }) => {
      const right = vscode.Uri.file(diff.filePath);
      const name = path.basename(diff.filePath);
      const left = vscode.Uri.parse(`checkpoint:${name}`).with({
        scheme: "untitled",
        path: `/${name} (checkpoint)`,
      });
      const doc = await vscode.workspace.openTextDocument(left);
      const editor = await vscode.window.showTextDocument(doc, { preview: true });
      await editor.edit((edit) =>
        edit.insert(new vscode.Position(0, 0), diff.leftContent)
      );
      await vscode.commands.executeCommand(
        "vscode.diff",
        left,
        right,
        `${name} (checkpoint ↔ workspace)`
      );
    };
    if (diffs.length === 1) {
      await openOne(diffs[0]);
      return;
    }
    const picked = await vscode.window.showQuickPick(
      diffs.map((d) => ({
        label: path.basename(d.filePath),
        description: vscode.workspace.asRelativePath(d.filePath, false),
        diff: d,
      })),
      { placeHolder: "Changed files since checkpoint" }
    );
    if (picked) {
      await openOne(picked.diff);
    }
  }

  private openAgent(
    agentId: string,
    highlightMessageIndex?: number,
    chatId?: string
  ): void {
    this.persistActiveChat();

    const agent = this.store.agents.find((a) => a.id === agentId);
    if (!agent || agent.archivedAt) {
      return;
    }
    const ids = getAgentChatIds(agent);
    const wantedChatId =
      chatId && ids.includes(chatId)
        ? chatId
        : ids.includes(agent.chatId)
          ? agent.chatId
          : ids[0];
    const chat = wantedChatId ? this.store.chats[wantedChatId] : undefined;
    if (!chat || chat.archivedAt) {
      return;
    }

    this.syncSessionForChatSwitch(chat.id);
    agent.chatId = chat.id;
    agent.chatIds = ids;
    this.store.activeAgentId = agentId;
    this.store.activeChatId = chat.id;
    this.setScreen("chat");
    this.acknowledgeViewedChatRunState(chat.id);
    this.hydrateActiveChat();
    this.saveStore();
    this.postAgentsList();
    void this.postChatScreen(
      Number.isInteger(highlightMessageIndex) &&
        (highlightMessageIndex as number) >= 0
        ? (highlightMessageIndex as number)
        : undefined
    );
  }

  private branchFromMessage(messageIndex: number): void {
    // Allowed while the source chat is still running: we snapshot history into
    // a new branch and switch to it; the old run keeps going on fromChatId
    // (same pattern as switchBranch / deleteBranch during a turn).
    const agentId = this.store.activeAgentId;
    const fromChatId = this.store.activeChatId;
    if (!agentId || !fromChatId) {
      return;
    }

    this.persistActiveChat();
    const config = getConfig();
    const sourceChat = this.store.chats[fromChatId];
    const created = branchChatFromMessage(
      this.store,
      agentId,
      fromChatId,
      messageIndex,
      this.history,
      this.uiMessages
    );
    if (!created) {
      void vscode.window.showWarningMessage(
        "You cannot branch from this message."
      );
      return;
    }
    onActiveChatChanged({
      previousChatId: fromChatId,
      nextChatId: created.id,
      previousStillRunning: this.isChatRunning(fromChatId),
    });

    this.setScreen("chat");
    this.hydrateActiveChat();
    this.saveStore();
    void this.postChatScreen();
    this.scheduleChatTitle(created.id);
    if (config.worktree.enabled) {
      // A branch chat gets its own worktree, based on the parent chat's branch.
      void this.attachWorktreeToChat(
        this.store.chats[created.id] || created,
        baseRefForNewChat(sourceChat, config.worktree)
      );
    }
  }

  private switchBranch(chatId: string): void {
    if (!chatId) {
      return;
    }
    if (chatId === this.store.activeChatId) {
      return;
    }
    this.persistActiveChat();
    const previousChatId = this.store.activeChatId;
    if (!switchAgentBranch(this.store, this.store.activeAgentId, chatId)) {
      return;
    }
    onActiveChatChanged({
      previousChatId,
      nextChatId: chatId,
      previousStillRunning: this.isChatRunning(previousChatId),
    });
    this.setScreen("chat");
    this.hydrateActiveChat();
    this.saveStore();
    void this.postChatScreen();
  }

  private async deleteBranch(chatId: string): Promise<void> {
    if (!chatId) {
      return;
    }
    const agent = this.store.agents.find(
      (a) => a.id === this.store.activeAgentId
    );
    if (!agent) {
      return;
    }
    const branches = buildBranchesList(this.store, agent.id);
    const target = branches.find((b) => b.id === chatId);
    if (!target || !target.canDelete) {
      return;
    }

    const answer = await vscode.window.showWarningMessage(
      `Delete branch "${target.label}"?`,
      {
        modal: true,
        detail: "This branch history will be deleted permanently.",
      },
      "Delete"
    );
    if (answer !== "Delete") {
      return;
    }

    this.abortChatRun(chatId, "delete-agent");
    this.notifyPreservedWorktrees([chatId]);
    await discardChatSession(chatId);
    this.persistActiveChat();
    if (!deleteAgentBranch(this.store, agent.id, chatId)) {
      return;
    }
    this.cleanupCheckpointsAfterChatDeletion([chatId]);
    retainChatSession(this.store.activeChatId);
    this.setScreen("chat");
    this.hydrateActiveChat();
    this.saveStore();
    void this.postChatScreen();
  }

  /**
   * Checkpoint store housekeeping after chats are gone — best-effort and never
   * on the UI path: the deleted chats' snapshots go in every workspace, and
   * chat directories this store no longer knows (deleted before this cleanup
   * existed) are orphans and go too.
   */
  private cleanupCheckpointsAfterChatDeletion(deletedChatIds: string[]): void {
    const ids = deletedChatIds.filter(Boolean);
    if (!ids.length) {
      return;
    }
    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "";
    void sweepPiCheckpoints({
      deleteChatIds: ids,
      ...(cwd ? { cwd, liveChatIds: Object.keys(this.store.chats) } : {}),
    }).catch(() => undefined);
  }

  private async createAgent(): Promise<void> {
    const config = getConfig();
    const enabled = getEnabledModels();
    const model =
      this.selectedModel ||
      (enabled.some((m) => m.id === config.defaultModel)
        ? config.defaultModel
        : "") ||
      enabled[0]?.id ||
      "";
    const created = createEmptyAgent(model);
    this.persistActiveChat();
    this.syncSessionForChatSwitch(created.chat.id);
    this.store.agents.unshift(created.agent);
    this.store.chats[created.chat.id] = created.chat;
    this.store.activeAgentId = created.agent.id;
    this.store.activeChatId = created.chat.id;
    this.setScreen("chat");
    this.hydrateActiveChat();
    this.saveStore();
    this.postAgentsList();
    void this.postChatScreen();
    if (getConfig().worktree.enabled) {
      await this.attachWorktreeToChat(
        this.store.chats[created.chat.id] || created.chat
      );
    }
  }

  /** Копия агента (текущая ветка) — открывается сразу. */
  private async duplicateAgent(agentId: string): Promise<void> {
    // Живой чат → store, чтобы копия получила последние сообщения.
    this.persistActiveChat();
    const config = getConfig();
    const sourceAgent = this.store.agents.find((a) => a.id === agentId);
    const sourceChat = sourceAgent
      ? this.store.chats[sourceAgent.chatId]
      : undefined;
    const suffix =
      resolveUiLanguage(config.language) === "ru" ? " (копия)" : " (copy)";
    const created = duplicateAgentInStore(this.store, agentId, suffix);
    if (!created) {
      return;
    }
    this.saveStore();
    this.openAgent(created.agent.id);
    if (config.worktree.enabled) {
      await this.attachWorktreeToChat(
        this.store.chats[created.chat.id] || created.chat,
        baseRefForNewChat(sourceChat, config.worktree)
      );
    }
  }

  /** Archive immediately — no confirm modal (restore stays in Archive screen). */
  private async archiveAgent(agentId: string): Promise<void> {
    const agent = this.store.agents.find((a) => a.id === agentId);
    if (!agent || agent.archivedAt) {
      return;
    }

    const chatIds = getAgentChatIds(agent);
    for (const chatId of chatIds) {
      this.abortChatRun(chatId, "delete-agent");
    }
    this.notifyPreservedWorktrees(chatIds);
    await discardChatSessions(chatIds);
    this.persistActiveChat();
    if (!archiveAgentInStore(this.store, agentId)) {
      return;
    }
    retainChatSession(this.store.activeChatId);
    this.setScreen("chat");
    this.hydrateActiveChat();
    this.saveStore();
    this.postAgentsList();
    void this.postChatScreen();
    this.postChat({ type: "showAgents" });
  }

  private restoreAgent(agentId: string): void {
    this.persistActiveChat();
    if (!restoreAgentInStore(this.store, agentId)) {
      return;
    }
    this.setScreen("archive");
    this.saveStore();
    this.postArchiveList();
    this.postAgentsList();
  }

  private async confirmDeleteAgent(agentId: string): Promise<void> {
    const agent = this.store.agents.find((a) => a.id === agentId);
    if (!agent) {
      return;
    }
    const empty = getAgentChatIds(agent).every(
      (id) => !chatHasMessages(this.store.chats[id]?.uiMessages)
    );
    const isRu = resolveUiLanguage(getConfig().language) === "ru";
    const deleteLabel = isRu ? "Удалить" : "Delete";
    const answer = await vscode.window.showWarningMessage(
      empty
        ? isRu
          ? `Удалить пустого агента «${agent.name}»?`
          : `Delete empty agent "${agent.name}"?`
        : isRu
          ? `Удалить «${agent.name}» безвозвратно?`
          : `Delete "${agent.name}" permanently?`,
      {
        modal: true,
        detail: empty
          ? isRu
            ? "У агента нет сообщений — он будет удалён без архивации."
            : "This agent has no messages and will be deleted without archiving."
          : isRu
            ? "История сообщений будет удалена безвозвратно."
            : "Message history will be deleted permanently.",
      },
      deleteLabel
    );
    if (answer !== deleteLabel) {
      return;
    }

    for (const chatId of getAgentChatIds(agent)) {
      this.abortChatRun(chatId, "delete-agent");
    }
    this.notifyPreservedWorktrees(getAgentChatIds(agent));
    await discardChatSessions(getAgentChatIds(agent));
    this.persistActiveChat();
    if (!deleteAgentFromStore(this.store, agentId)) {
      return;
    }
    this.cleanupCheckpointsAfterChatDeletion(getAgentChatIds(agent));
    retainChatSession(this.store.activeChatId);
    this.hydrateActiveChat();
    this.saveStore();
    if (this.store.screen === "archive") {
      this.postArchiveList();
      this.postAgentsList();
    } else {
      this.setScreen("chat");
      this.postAgentsList();
      void this.postChatScreen();
      this.postChat({ type: "showAgents" });
    }
  }

  private async confirmDeleteAllArchived(): Promise<void> {
    const archived = buildArchiveList(this.store);
    if (!archived.length) {
      return;
    }
    const isRu = resolveUiLanguage(getConfig().language) === "ru";
    const deleteLabel = isRu ? "Удалить все" : "Delete all";
    const answer = await vscode.window.showWarningMessage(
      isRu
        ? `Удалить все агенты из архива (${archived.length})?`
        : `Delete all archived agents (${archived.length})?`,
      {
        modal: true,
        detail: isRu
          ? "История сообщений будет удалена безвозвратно."
          : "Message history will be deleted permanently.",
      },
      deleteLabel
    );
    if (answer !== deleteLabel) {
      return;
    }

    const ids: string[] = [];
    for (const item of archived) {
      const agent = this.store.agents.find((a) => a.id === item.id);
      if (!agent) {
        continue;
      }
      for (const chatId of getAgentChatIds(agent)) {
        this.abortChatRun(chatId, "delete-agent");
        ids.push(chatId);
      }
    }
    this.notifyPreservedWorktrees(ids);
    await discardChatSessions(ids);
    this.persistActiveChat();
    deleteAllArchivedAgentsFromStore(this.store);
    this.cleanupCheckpointsAfterChatDeletion(ids);
    retainChatSession(this.store.activeChatId);
    this.hydrateActiveChat();
    this.saveStore();
    this.setScreen("archive");
    this.postArchiveList();
    this.postAgentsList();
  }

  private async openWorkspaceFile(
    relativePath: string,
    line?: number
  ): Promise<void> {
    if (this.resolveWorkspaceUris(relativePath).length === 0) {
      return;
    }
    // Old panel builds glued sentence punctuation into the link path
    // (`…foo.ts.`); retry the trimmed form before anything fancier.
    const trimmed = trimTrailingPathPunctuation(relativePath);
    let target: vscode.Uri | undefined = await this.resolveExistingFileUri(
      relativePath
    );
    if (!target && trimmed !== relativePath) {
      target = await this.resolveExistingFileUri(trimmed);
    }
    if (!target) {
      // Missing on disk — a model-abbreviated path (`root/.../lib/x.ts`)?
      // Try to resolve it by the suffix after the ellipsis.
      target = await this.resolveAbbreviatedFileUri(trimmed);
    }
    if (!target) {
      return;
    }
    try {
      const doc = await vscode.workspace.openTextDocument(target);
      // Plan card chips carry `path:line` — jump to that line (1-based).
      const lineIndex =
        typeof line === "number" && line > 0
          ? Math.min(line - 1, Math.max(0, doc.lineCount - 1))
          : -1;
      const position = lineIndex >= 0 ? new vscode.Position(lineIndex, 0) : undefined;
      await vscode.window.showTextDocument(doc, {
        preview: true,
        ...(position ? { selection: new vscode.Range(position, position) } : {}),
      });
    } catch (error) {
      // Binary payload (xlsx/pdf/zip/…) can't load as a text document —
      // images go to the built-in viewer, the rest to the OS default app.
      if (await this.openNonTextFile(target)) {
        return;
      }
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(
        `Failed to open ${relativePath}: ${text}`
      );
    }
  }

  /**
   * Fallback for files that refuse `openTextDocument` (binary or unloadable):
   * render images with the built-in viewer, hand the rest to the OS default
   * application. False means nothing opened and the caller keeps its error.
   */
  private async openNonTextFile(target: vscode.Uri): Promise<boolean> {
    const ext = path.extname(target.path).toLowerCase().replace(/^\./, "");
    if (IMAGE_PREVIEW_EXTENSIONS.has(ext)) {
      try {
        await vscode.commands.executeCommand("vscode.open", target);
        return true;
      } catch {
        return false;
      }
    }
    try {
      return await vscode.env.openExternal(target);
    } catch {
      return false;
    }
  }

  /** URI for a link path when that exact file exists on disk. */
  private async resolveExistingFileUri(
    relativePath: string
  ): Promise<vscode.Uri | undefined> {
    for (const uri of this.resolveWorkspaceUris(relativePath)) {
      try {
        await vscode.workspace.fs.stat(uri);
        return uri;
      } catch {
        // try the next candidate
      }
    }
    return undefined;
  }

  /**
   * Fuzzy open for model-abbreviated file links: search the workspace for the
   * suffix after the `...`/`…` segment (`root/.../lib/foo.ts` → find
   * `lib/foo.ts`). One match opens directly; several go through a QuickPick;
   * none (or a plain missing path) warns. Returns undefined when nothing to
   * open — including a cancelled QuickPick, which stays silent.
   */
  private async resolveAbbreviatedFileUri(
    rawPath: string
  ): Promise<vscode.Uri | undefined> {
    const suffix = abbreviatedPathSuffix(rawPath);
    if (!suffix) {
      this.warnFileNotFound(rawPath);
      return undefined;
    }
    const fileName = escapeGlobPattern(suffix.slice(suffix.lastIndexOf("/") + 1));
    let matches: vscode.Uri[] = [];
    try {
      matches = await vscode.workspace.findFiles(
        `**/${fileName}`,
        FUZZY_FILE_EXCLUDE,
        50
      );
    } catch {
      this.warnFileNotFound(rawPath);
      return undefined;
    }
    const candidates = matches
      .filter((uri) => uri.path.endsWith(`/${suffix}`))
      .sort((a, b) => a.path.length - b.path.length);
    if (candidates.length === 0) {
      this.warnFileNotFound(rawPath);
      return undefined;
    }
    if (candidates.length === 1) {
      return candidates[0];
    }
    const picked = await vscode.window.showQuickPick(
      candidates.map((uri) => ({
        label: path.basename(uri.path),
        description: vscode.workspace.asRelativePath(uri),
        uri,
      })),
      {
        title: "Open file",
        placeHolder: `Several files match …/${suffix}`,
      }
    );
    return picked ? picked.uri : undefined;
  }

  private warnFileNotFound(rawPath: string): void {
    void vscode.window.showWarningMessage(`File not found: ${rawPath}`);
  }

  /**
   * Open/update the latest Plan as a live editable Markdown document
   * (`План.md` / `Plan.md` under globalStorage). Same URI every turn so
   * revisions overwrite the buffer; Build reads unsaved editor text via
   * `readLivePlanMarkdown`.
   *
   * reveal "editor" (default) — text tab beside the panel (Cursor-like live plan).
   * reveal "preview" — markdown preview (card «Open in tab» opt-in).
   */
  private async openPlanMarkdown(
    markdown: string,
    options?: { reveal?: "editor" | "preview"; keepExisting?: boolean }
  ): Promise<void> {
    let content = stripPlanImplementWrapper(markdown);
    if (!content) {
      return;
    }
    // Card «Edit»: the live buffer (with the user's edits) wins — reveal it
    // without writing, so an unsaved Plan.md never gets a disk conflict.
    let reuseLive = false;
    if (options?.keepExisting) {
      const live = await this.readLivePlanMarkdown();
      if (live) {
        content = live;
        reuseLive = true;
      }
    }
    const reveal = options?.reveal === "preview" ? "preview" : "editor";
    const fileName = planMarkdownFileName(
      resolveUiLanguage(getConfig().language)
    );
    try {
      const dir = vscode.Uri.joinPath(
        this.context.globalStorageUri,
        "plan-preview"
      );
      await vscode.workspace.fs.createDirectory(dir);
      const uri =
        reuseLive && this.planPreviewUri
          ? this.planPreviewUri
          : vscode.Uri.joinPath(dir, fileName);
      if (!reuseLive) {
        await vscode.workspace.fs.writeFile(uri, Buffer.from(content, "utf8"));
      }
      this.planPreviewUri = uri;

      const openDoc = vscode.workspace.textDocuments.find(
        (doc) => doc.uri.toString() === uri.toString()
      );
      if (openDoc && openDoc.getText() !== content) {
        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
          openDoc.positionAt(0),
          openDoc.positionAt(openDoc.getText().length)
        );
        edit.replace(uri, fullRange, content);
        await vscode.workspace.applyEdit(edit);
      }

      const doc = await vscode.workspace.openTextDocument(uri);
      if (doc.languageId !== "markdown") {
        await vscode.languages.setTextDocumentLanguage(doc, "markdown");
      }
      if (doc.getText() !== content) {
        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
          doc.positionAt(0),
          doc.positionAt(doc.getText().length)
        );
        edit.replace(uri, fullRange, content);
        await vscode.workspace.applyEdit(edit);
      }

      if (reveal === "preview") {
        try {
          await vscode.commands.executeCommand("markdown.showPreviewToSide", uri);
          try {
            await vscode.commands.executeCommand("markdown.preview.refresh");
          } catch {
            // older builds
          }
        } catch {
          await vscode.window.showTextDocument(doc, {
            preview: false,
            preserveFocus: true,
            viewColumn: vscode.ViewColumn.Beside,
          });
        }
        return;
      }

      await vscode.window.showTextDocument(doc, {
        preview: false,
        preserveFocus: true,
        viewColumn: vscode.ViewColumn.Beside,
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(
        `Failed to open plan markdown: ${text}`
      );
    }
  }

  /**
   * Current live plan body: prefer unsaved editor buffer, else disk file.
   */
  private async readLivePlanMarkdown(): Promise<string> {
    const uri = this.planPreviewUri;
    if (!uri) {
      const fileName = planMarkdownFileName(
        resolveUiLanguage(getConfig().language)
      );
      const fallbackUri = vscode.Uri.joinPath(
        this.context.globalStorageUri,
        "plan-preview",
        fileName
      );
      try {
        const bytes = await vscode.workspace.fs.readFile(fallbackUri);
        this.planPreviewUri = fallbackUri;
        return stripPlanImplementWrapper(
          Buffer.from(bytes).toString("utf8")
        );
      } catch {
        return "";
      }
    }
    const openDoc = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === uri.toString()
    );
    if (openDoc) {
      return stripPlanImplementWrapper(openDoc.getText());
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return stripPlanImplementWrapper(Buffer.from(bytes).toString("utf8"));
    } catch {
      return "";
    }
  }

  /**
   * HTML-артефакт (`render_artifact`, `render_diagram` html): в системном браузере —
   * страница самодостаточная, а встроенный файловый просмотр отдаёт исходник текстом.
   */
  private async openWorkspaceArtifactInBrowser(relativePath: string): Promise<void> {
    const raw = String(relativePath || "").trim();
    if (!raw) {
      return;
    }
    const target = await this.resolveExistingFileUri(raw);
    if (!target) {
      this.warnFileNotFound(raw);
      return;
    }
    try {
      const opened = await vscode.env.openExternal(target);
      if (!opened) {
        void vscode.window.showErrorMessage(`Не удалось открыть ${raw} в браузере.`);
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Не удалось открыть ${raw} в браузере: ${text}`);
    }
  }

  /** Diff working tree vs HEAD — свой provider, без git.openChange. */
  private async openWorkspaceFileDiff(relativePath: string): Promise<void> {
    const opened = await openWorkingTreeDiff(relativePath);
    if (opened) {
      return;
    }
    await this.openWorkspaceFile(relativePath);
  }

  /**
   * Candidate URIs for a panel link path: absolute paths (`/Users/…`,
   * `C:\…`, `file://…`) as-is, relative paths against every workspace folder
   * (multi-root: the first one that exists wins in `resolveExistingFileUri`).
   */
  private resolveWorkspaceUris(relativePath: string): vscode.Uri[] {
    const raw = relativePath.trim();
    if (!raw) {
      return [];
    }
    if (/^file:\/\//i.test(raw)) {
      try {
        return [vscode.Uri.parse(raw, true)];
      } catch {
        return [];
      }
    }
    if (path.isAbsolute(raw) || /^[a-zA-Z]:[\\/]/.test(raw)) {
      return [vscode.Uri.file(raw)];
    }
    const normalized = raw
      .replace(/^\.\//, "")
      .replace(/\\/g, "/");
    if (!normalized) {
      return [];
    }
    return (vscode.workspace.workspaceFolders ?? []).map((folder) =>
      vscode.Uri.joinPath(folder.uri, ...normalized.split("/"))
    );
  }

  private async handleSend(
    text: string,
    model: string,
    options?: {
      appendUser?: boolean;
      attachments?: IncomingAttachment[] | MessageAttachment[];
      agentMode?: string;
      reasoningEffort?: string;
      /** Composer TDD toggle for this turn (falls back to chat/selection). */
      tddMode?: boolean;
      /** Pin turn to this chat when edit/regenerate races a chat switch. */
      chatId?: string;
      /** Drop the live chat session (regenerate / edit user message). */
      resetSession?: boolean;
    }
  ): Promise<void> {
    const config = getConfig();
    const enabledModels = getEnabledModels();
    // Pin the chat id immediately — webview "send" and "openAgent" handlers can
    // interleave across awaits, so activeChatId may change before we persist.
    const runChatId = String(options?.chatId || this.store.activeChatId || "");
    if (!enabledModels.length) {
      this.pushUiToChat(
        runChatId,
        "error",
        "No models are enabled. Enable models in Harbor Agents settings."
      );
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    const trimmed = String(text || "").trim();
    const incomingAttachments = options?.attachments;
    const hasIncomingAttachments = Boolean(
      Array.isArray(incomingAttachments) && incomingAttachments.length
    );
    if (!trimmed && !hasIncomingAttachments) {
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }
    if (!runChatId || !this.store.chats[runChatId]) {
      this.postChat({ type: "idle", chatId: runChatId });
      return;
    }

    // Own the chat run before any await so persistActiveChat won't stomp
    // uiMessages with a wrong-chat snapshot while attachments are writing.
    const runRef = this.beginChatRun(runChatId);
    const currentRun = runRef.controller;
    // SDD-HIST-001 (FR-HST-03): запуски чата сериализованы — новый запуск
    // дожидается терминального персиста предыдущего хода (bounded wait ~2 с,
    // NFR-05); по таймауту идём дальше со старым поведением + диагностика,
    // а дельта-запись слота старого хода (planTurnTerminal) защищает его
    // транскрипт от перезаписи.
    const drain = await runRef.turnTicket.awaitPrevious();
    if (drain.timedOut) {
      logTimingLine(
        `[turn] chat=${String(runChatId).slice(0, 12)} drain wait timed out after ${drain.waitedMs} ms — стартуем без дозаписи предыдущего хода (SDD-HIST-001)`
      );
    }

    const sourceChat = this.store.chats[runChatId];
    // Snapshot BEFORE any await (the bounded previous-turn drain wait above is
    // the one allowed exception — FR-HST-01/FR-HST-03: старый ход к этому
    // моменту уже дозаписал свой транскрипт). Reading this.history/uiMessages
    // after a yield can pick up another chat after the user switches, and
    // syncRunChat would then overwrite runChatId with the wrong transcript
    // (user bubbles vanish).
    let runHistory: ChatMessage[] = this.isActiveChat(runChatId)
      ? this.history.slice()
      : (sourceChat.history || []).slice();
    // SDD-HIST-001 (FR-HST-01): индекс assistant-слота текущего хода —
    // пара `[user, ""]` коммитится ниже синхронно на старте, терминальные
    // пути заполняют слот по этому индексу.
    let runTurnSlot = -1;
    let runUiMessages: UiMessage[] = this.isActiveChat(runChatId)
      ? this.uiMessages.slice()
      : (sourceChat.uiMessages || []).slice();
    let runTransientStart = runUiMessages.length;
    let runLastTurnModel = this.isActiveChat(runChatId)
      ? this.lastTurnModel || ""
      : sourceChat.lastTurnModel || "";
    let runContextTokens = this.isActiveChat(runChatId)
      ? this.contextTokens
      : typeof sourceChat.contextTokens === "number" && sourceChat.contextTokens > 0
        ? sourceChat.contextTokens
        : 0;
    // Cumulative billing for this chat (seeds from store so a mid-run chat
    // switch does not reset the totals). Updated from runtime usage events.
    let runTotalInputTokens = this.isActiveChat(runChatId)
      ? this.totalInputTokens
      : typeof sourceChat.totalInputTokens === "number" &&
          sourceChat.totalInputTokens > 0
        ? sourceChat.totalInputTokens
        : 0;
    let runTotalOutputTokens = this.isActiveChat(runChatId)
      ? this.totalOutputTokens
      : typeof sourceChat.totalOutputTokens === "number" &&
          sourceChat.totalOutputTokens > 0
        ? sourceChat.totalOutputTokens
        : 0;
    let runTotalCacheReadTokens = this.isActiveChat(runChatId)
      ? this.totalCacheReadTokens
      : typeof sourceChat.totalCacheReadTokens === "number" &&
          sourceChat.totalCacheReadTokens > 0
        ? sourceChat.totalCacheReadTokens
        : 0;
    let runTotalCacheWriteTokens = this.isActiveChat(runChatId)
      ? this.totalCacheWriteTokens
      : typeof sourceChat.totalCacheWriteTokens === "number" &&
          sourceChat.totalCacheWriteTokens > 0
        ? sourceChat.totalCacheWriteTokens
        : 0;

    const requestedModel =
      (model && enabledModels.some((m) => m.id === model) ? model : "") ||
      (this.isActiveChat(runChatId) &&
      this.selectedModel &&
      enabledModels.some((m) => m.id === this.selectedModel)
        ? this.selectedModel
        : "") ||
      (sourceChat.selectedModel &&
      enabledModels.some((m) => m.id === sourceChat.selectedModel)
        ? sourceChat.selectedModel
        : "") ||
      (config.defaultModel &&
      enabledModels.some((m) => m.id === config.defaultModel)
        ? config.defaultModel
        : "") ||
      enabledModels[0].id;
    const selectedMode = getModeById(
      options?.agentMode ??
        (this.isActiveChat(runChatId)
          ? this.selectedMode
          : sourceChat.selectedMode)
    );
    // Режим из UI — как выбрал пользователь. Не подменяем Agent→Ask.
    // Исключение — Auto: пользователь сам выбрал, что движок (agent/plan/ask)
    // подбирается под каждый запрос; пикер остаётся на «auto», а в ход идёт
    // конкретный id (не молча — пузырь получает чип «Авто → …»). Контекст —
    // предыдущий user-ход (runUiMessages снят выше: текущий пузырь ещё не
    // добавлен, а в edit/regenerate он уже висит — previousUserTurn его
    // пропускает), чтобы короткие продолжения («и тесты», «а по второму
    // модулю?») наследовали движок своего хода, а не падали в «ask».
    const autoResolvedMode =
      selectedMode.id === AUTO_MODE_ID
        ? resolveAutoMode(trimmed, previousUserTurn(runUiMessages, trimmed))
        : undefined;
    const modeForRun = autoResolvedMode
      ? getModeById(autoResolvedMode)
      : selectedMode;
    // Картинки: пиксели уходят в рантайм как image parts; vision/placeholder —
    // на стороне рантайма по capabilities модели. Harbor модель не подменяет.
    const chosen = requestedModel;
    // Уровень рассуждений под задачу (src/taskComplexity.ts): действует на один
    // ход и только когда пользователь ничего не выбрал — явный выбор главнее.
    const pinnedEffort =
      options?.reasoningEffort ??
      (this.isActiveChat(runChatId)
        ? this.selectedReasoningEffort
        : sourceChat.selectedReasoningEffort);
    const effortHint = pinnedEffort
      ? undefined
      : suggestReasoningEffort({
          userText: trimmed,
          hasAttachments: Boolean(incomingAttachments?.length),
          mentionCount: countMentions(trimmed),
          editedPathCount:
            this.store.chats[runChatId]?.lastAgentEditedPaths?.length || 0,
        });
    const reasoningEffortForRun = this.resolveReasoningEffortForModel(
      chosen,
      pinnedEffort || effortHint
    );
    const tddModeForRun =
      options?.tddMode !== undefined
        ? Boolean(options.tddMode)
        : this.isActiveChat(runChatId)
          ? this.selectedTddMode
          : sourceChat.tddMode === true;
    if (this.isActiveChat(runChatId)) {
      // Keep the picker on the user's choice ("auto" stays auto).
      this.selectedMode = selectedMode.id;
      // Автоподбор уровня не закрепляется: пикер остаётся на «auto», пока
      // пользователь не выберет уровень сам — тогда он липнет, как раньше.
      if (pinnedEffort && reasoningEffortForRun) {
        this.selectedReasoningEffort = reasoningEffortForRun;
      }
      this.selectedTddMode = tddModeForRun;
      this.selectedModel = chosen;
    }

    // Подсказка по «весу» модели: задача крупная, а модель лёгкая (риск ответить
    // поверхам) — или наоборот, простой вопрос на тяжёлой модели (ждать дольше
    // нужного). Ничего не переключаем сами: выбор модели за пользователем.
    const tierHint = suggestModelTier(
      {
        userText: trimmed,
        hasAttachments: Boolean(incomingAttachments?.length),
        mentionCount: countMentions(trimmed),
        editedPathCount:
          this.store.chats[runChatId]?.lastAgentEditedPaths?.length || 0,
      },
      { id: chosen, label: this.modelLabel(chosen) }
    );
    const tierModel = tierHint
      ? pickTierModel(tierHint, enabledModels, chosen)
      : undefined;
    if (tierHint && tierModel) {
      const isRu = resolveUiLanguage(getConfig().language) === "ru";
      const currentLabel = this.modelLabel(chosen);
      const nextLabel = this.modelLabel(tierModel.id);
      this.postChat({
        type: "mcpNotice",
        // Generic text-only notice: панель показывает его как тост, оба хоста
        // уже умеют его рисовать. Отдельный тип с кнопкой «Переключить» —
        // следующий шаг, если захотите переключение в один клик.
        text:
          tierHint === "strong"
            ? isRu
              ? `Задача непростая, а «${currentLabel}» — лёгкая модель. Для точного ответа подойдёт «${nextLabel}».`
              : `This looks like a hard task while “${currentLabel}” is a lightweight model — “${nextLabel}” would answer more precisely.`
            : isRu
              ? `Простой вопрос: «${nextLabel}» ответит быстрее, чем «${currentLabel}».`
              : `A quick question — “${nextLabel}” answers faster than “${currentLabel}”.`,
      });
    }

    // Warm the provider key before talking to
    // the gateway. Started here so it overlaps the attachment writes and
    // slash expansion below (a cached token resolves immediately) — but it no
    // longer gates the turn: both runtimes resolve the token per request (Pi
    // proxy `getKey`, the shared key resolver) and retry once after 401, so a
    // slow VPN round trip costs nothing up front. The stray catch keeps an
    // early return from leaking an unhandled rejection.
    const warmEndpoint = resolveModelEndpoint(chosen);
    const warmProvider = getConfig().providers.find(
      (p) => p.id === warmEndpoint.providerId
    );
    const tokenRefresh =
      warmProvider && providerHasPluginAuth(warmProvider)
        ? resolveProviderApiKey(warmProvider)
        : Promise.resolve();
    void tokenRefresh.catch(() => undefined);
    touchChat(this.store, runChatId, {
      selectedMode: selectedMode.id,
      tddMode: tddModeForRun,
      ...(reasoningEffortForRun
        ? { selectedReasoningEffort: reasoningEffortForRun }
        : {}),
    });
    const syncRunChat = (): void => {
      if (!this.isChatRunCurrent(runChatId, runRef)) {
        return;
      }
      // Use the live picker choice only if the user is still viewing this
      // chat. If they switched to another chat mid-run, this.selectedModel
      // belongs to the other chat — don't let it leak into runChatId.
      const modelForChat =
        this.store.activeChatId === runChatId
          ? this.selectedModel || chosen
          : chosen;
      touchChat(this.store, runChatId, {
        selectedModel: modelForChat,
        lastTurnModel: runLastTurnModel,
        history: runHistory,
        uiMessages: runUiMessages.slice(-200),
        contextTokens: runContextTokens,
        totalInputTokens: runTotalInputTokens,
        totalOutputTokens: runTotalOutputTokens,
        totalCacheReadTokens: runTotalCacheReadTokens,
        totalCacheWriteTokens: runTotalCacheWriteTokens,
      });
      this.syncActiveSnapshotFromChat(runChatId, {
        history: runHistory,
        uiMessages: runUiMessages,
        selectedModel: modelForChat,
        lastTurnModel: runLastTurnModel,
        contextTokens: runContextTokens,
        totalInputTokens: runTotalInputTokens,
        totalOutputTokens: runTotalOutputTokens,
        totalCacheReadTokens: runTotalCacheReadTokens,
        totalCacheWriteTokens: runTotalCacheWriteTokens,
      });
      void this.writeStoreOnly();
    };
    // Live run UI: activeChatId is enough. Gating on screen==="chat" dropped
    // assistantDone/deltas when screen briefly drifted while the user still
    // had this chat selected — finale stayed only in store until remount.
    const postToRunChat = (message: HostToWebview): void => {
      if (
        this.isChatRunCurrent(runChatId, runRef) &&
        this.isActiveChat(runChatId)
      ) {
        // Spread + stamp: the union shares no `chatId`, so this one cast stays.
        this.postChat({ ...message, chatId: runChatId } as HostToWebview);
      }
    };

    // SDD-HIST-001 (FR-HST-01): пара текущего хода `[user, assistant-слот]`
    // пишется в историю синхронно на старте — до первого await, вместе с
    // user-буллом UI. Сообщение пользователя не теряется ни при ошибке, ни при
    // прерывании: терминальный путь заполняет assistant-слот (success —
    // finalizeAssistantAnswer, abort/error — fillTurnSlot).
    runTurnSlot = commitTurnPair(runHistory, trimmed);
    syncRunChat();

    // Persist the user bubble immediately (webview already showed it). Otherwise
    // switching chats across the attachments await drops the message.
    if (options?.appendUser !== false) {
      const uiMsg: UiMessage = {
        role: "user",
        text: trimmed,
        mode: selectedMode.id,
        ts: Date.now(),
      };
      if (autoResolvedMode) {
        uiMsg.autoResolvedMode = autoResolvedMode;
      }
      runUiMessages.push(uiMsg);
      syncRunChat();
    }

    let attachments: MessageAttachment[] = [];
    try {
      attachments = await persistIncomingAttachments(
        incomingAttachments,
        this.storageUri()
      );
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : String(error);
      this.finishChatRun(runChatId, runRef);
      this.pushUiToChat(runChatId, "error", messageText);
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    if (!trimmed && !attachments.length) {
      this.finishChatRun(runChatId, runRef);
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    if (options?.appendUser !== false && attachments.length) {
      const last = runUiMessages[runUiMessages.length - 1];
      if (last?.role === "user") {
        last.attachments = attachments.map(stripAttachmentPayload);
        syncRunChat();
      }
    }

    this.ensureProviderProbe(chosen);

    const endpoint = resolveModelEndpoint(chosen);
    if (!endpoint.baseUrl) {
      this.finishChatRun(runChatId, runRef);
      this.pushUiToChat(
        runChatId,
        "error",
        `No base URL is configured for "${endpoint.providerName}". Add a provider in settings.`
      );
      this.postChat({ type: "idle", chatId: runChatId });
      return;
    }

    // Tool-статусы этого запуска временные до успешного финала.
    runTransientStart = runUiMessages.length;

    // `/name args` from .harbor/commands/*.md expands host-side; the chat
    // keeps showing what the user typed.
    const slashExpansion = await expandUserSlashCommand(
      trimmed,
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    );
    const promptText = slashExpansion?.prompt ?? trimmed;
    if (promptText !== trimmed && runTurnSlot >= 1) {
      // Slash-команда: в истории храним раскрытый текст (как и до слотов) —
      // он и есть пользовательский ход глазами модели.
      runHistory[runTurnSlot - 1] = { role: "user", content: promptText };
      syncRunChat();
    }

    // Token refresh deliberately NOT awaited here: the turn starts even when
    // Keycloak is slow or unreachable (VPN). The refresh keeps running in the
    // background — the per-request key resolution above picks up the result.

    this.setRunStateForChat(runChatId, "running");
    const mode = modeForRun;
    const agentMode = mode.id;
    const turnEdits: FileEditStat[] = [];
    let activeTurnModel = chosen;
    let fallbackAttempted = false;
    let turnHadToolSideEffects = false;
    let turnHadAssistantOutput = false;
    const runStartedAt = Date.now();
    let runSucceeded = false;
    let runTtftMs = 0;
    // Выходные токены этого хода: сумма completion tokens по всем вызовам
    // модели (включая tool-rounds и дочерних агентов). Рядом с временем хода
    // webview показывает скорость генерации («18,6 с · 62 ток/с»).
    let runOutputTokens = 0;
    this.setStatusForChat(
      runChatId,
      modeThinkingLabel(mode),
      false,
      "thinking",
      this.modelLabel(activeTurnModel)
    );

    try {
      while (true) {
        try {
          runHistory = await runAgentTurn({
            model: activeTurnModel,
            history: runHistory,
            userText: promptText,
            attachments,
            storageUri: this.storageUri(),
            signal: currentRun.signal,
            agentMode,
            reasoningEffort: reasoningEffortForRun,
            tddMode: tddModeForRun,
            lastAgentEditedPaths:
              this.store.chats[runChatId]?.lastAgentEditedPaths || [],
            chatId: runChatId,
            workspaceRoot: await this.ensureChatWorktreeReady(runChatId),
            resetSession: Boolean(options?.resetSession),
            priorUiMessages: runUiMessages,
            callbacks: {
          onPhase: (phase, detail) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            this.setStatusForChat(
              runChatId,
              detail || modePhaseStatusLabel(phase, mode),
              false,
              phase,
              this.modelLabel(activeTurnModel)
            );
          },
          onActiveModel: (modelId) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            activeTurnModel = modelId;
            const current = this.chatStatusState.get(runChatId);
            if (current && !current.hidden && current.text) {
              this.setStatusForChat(
                runChatId,
                current.text,
                false,
                current.phase,
                this.modelLabel(activeTurnModel)
              );
            }
          },
          onTool: (toolText) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            turnHadToolSideEffects = true;
            // Each "⚙ name(args)" line is emitted right after its structured
            // step with identical text — skip the text-only twin so it is not
            // persisted/rendered as a duplicate card.
            const hasStepTwin = runUiMessages.some(
              (m) =>
                m.role === "tool" &&
                Boolean(m.step?.stepId) &&
                m.text === toolText
            );
            if (!hasStepTwin) {
              runUiMessages.push({ role: "tool", text: toolText });
              syncRunChat();
              postToRunChat({ type: "append", role: "tool", text: toolText });
            }
          },
          onStep: (event) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            if (event.kind === "tool") {
              turnHadToolSideEffects = true;
              const label = event.name
                ? `⚙ ${event.name}(${event.argsPreview || ""})`
                : "⚙ tool";
              const existingIx = runUiMessages.findIndex(
                (m) => m.role === "tool" && m.step?.stepId === event.stepId
              );
              const uiMsg: import("./sessionStore").UiMessage = {
                role: "tool",
                text: label,
                step: {
                  stepId: event.stepId,
                  kind: "tool",
                  toolCallId: event.toolCallId,
                  name: event.name,
                  argsPreview: event.argsPreview,
                  status: event.status,
                  resultPreview: event.resultPreview,
                  // Vision-helper inventory (and similar) — the visible card.
                  text: event.text,
                  metrics: event.metrics,
                  // suggest_next_steps buttons — the payload survives reload.
                  nextSteps: event.nextSteps,
                  ...(event.parentToolCallId
                    ? { parentToolCallId: event.parentToolCallId }
                    : {}),
                  ...(event.agentId ? { agentId: event.agentId } : {}),
                  ...(event.agentName ? { agentName: event.agentName } : {}),
                  ...(event.agentRole ? { agentRole: event.agentRole } : {}),
                  ...(typeof event.agentDepth === "number"
                    ? { agentDepth: event.agentDepth }
                    : {}),
                  ...(event.agentModel ? { agentModel: event.agentModel } : {}),
                  ...(event.agentUsage ? { agentUsage: event.agentUsage } : {}),
                  ...(typeof event.durationMs === "number" &&
                  event.durationMs >= 0
                    ? { durationMs: event.durationMs }
                    : {}),
                },
              };
              if (existingIx >= 0) {
                runUiMessages[existingIx] = uiMsg;
              } else {
                runUiMessages.push(uiMsg);
              }
              syncRunChat();
            } else if (event.kind === "todo") {
              // Plan card (update_todo) — upsert by stable stepId so repeated
              // tool calls update the single card instead of stacking clones.
              const todoUiMsg: import("./sessionStore").UiMessage = {
                role: "tool",
                text: `⚙ plan ${event.argsPreview || ""}`.trim(),
                step: {
                  stepId: event.stepId,
                  kind: "todo",
                  name: event.name,
                  status: event.status,
                  argsPreview: event.argsPreview,
                  steps: event.steps,
                  ...(event.agentId ? { agentId: event.agentId } : {}),
                  ...(event.agentName ? { agentName: event.agentName } : {}),
                  ...(event.agentRole ? { agentRole: event.agentRole } : {}),
                  ...(typeof event.agentDepth === "number"
                    ? { agentDepth: event.agentDepth }
                    : {}),
                },
              };
              const todoIx = runUiMessages.findIndex(
                (m) => m.role === "tool" && m.step?.stepId === event.stepId
              );
              if (todoIx >= 0) {
                runUiMessages[todoIx] = todoUiMsg;
              } else {
                runUiMessages.push(todoUiMsg);
              }
              syncRunChat();
            } else if (event.kind === "spec") {
              // Spec progress widget (update_spec_progress) — upsert by the
              // stable stepId so repeated calls update one snapshot.
              const specUiMsg: import("./sessionStore").UiMessage = {
                role: "tool",
                text: `⚙ spec ${event.argsPreview || ""}`.trim(),
                step: {
                  stepId: event.stepId,
                  kind: "spec",
                  name: event.name,
                  status: event.status,
                  argsPreview: event.argsPreview,
                  ...(event.resultPreview
                    ? { resultPreview: event.resultPreview }
                    : {}),
                  ...(event.specProgress
                    ? { specProgress: event.specProgress }
                    : {}),
                },
              };
              const specIx = runUiMessages.findIndex(
                (m) => m.role === "tool" && m.step?.stepId === event.stepId
              );
              if (specIx >= 0) {
                runUiMessages[specIx] = specUiMsg;
              } else {
                runUiMessages.push(specUiMsg);
              }
              syncRunChat();
            } else if (event.kind === "text") {
              // Intermediate assistant text (an earlier model round of this
              // turn) — persist as a card inside the collapsed tool group so
              // the finale-only bubble does not wipe mid-turn lists/answers.
              if (event.text) {
                const textUiMsg: import("./sessionStore").UiMessage = {
                  role: "tool",
                  text: previewText(event.text, 160),
                  step: {
                    stepId: event.stepId,
                    kind: "text",
                    status: event.status,
                    text: event.text,
                  },
                };
                const textIx = runUiMessages.findIndex(
                  (m) => m.role === "tool" && m.step?.stepId === event.stepId
                );
                if (textIx >= 0) {
                  runUiMessages[textIx] = textUiMsg;
                } else {
                  runUiMessages.push(textUiMsg);
                }
                syncRunChat();
              }
            } else if (
              event.kind === "compaction" ||
              event.kind === "checkpoint" ||
              event.kind === "retry"
            ) {
              runUiMessages.push({
                role: "tool",
                text: event.text || event.kind,
                step: {
                  stepId: event.stepId,
                  kind: event.kind,
                  text: event.text,
                  attempt: event.attempt,
                  maxAttempts: event.maxAttempts,
                  checkpointRunCount: event.checkpointRunCount,
                },
              });
              syncRunChat();
            }
            postToRunChat({ type: "step", ...event });
          },
          onFileEdit: (edit) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            turnEdits.push(edit);
          },
          onAssistant: (assistantText, meta) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            turnHadAssistantOutput = true;
            runLastTurnModel = activeTurnModel;
            const displayText = assistantFinaleDisplayText(assistantText, {
              modeId: mode.id,
              hadFileEdits: turnEdits.length > 0,
              previousUserText: lastUiUserText(runUiMessages),
            });
            const uiMsg: UiMessage = {
              role: "assistant",
              text: displayText,
              ts: Date.now(),
              ...(activeTurnModel ? { model: activeTurnModel } : {}),
            };
            if (meta?.reasoning) {
              uiMsg.reasoning = meta.reasoning;
            }
            runUiMessages.push(uiMsg);
            syncRunChat();
            this.setRunStateForChat(runChatId, "success");
            postToRunChat({
              type: "assistantDone",
              text: displayText,
              ts: uiMsg.ts,
              ...(uiMsg.model
                ? { model: uiMsg.model, modelLabel: this.modelLabel(uiMsg.model) }
                : {}),
              ...(meta?.reasoning ? { reasoning: meta.reasoning } : {}),
            });
            if (this.isViewingChat(runChatId)) {
              this.postRegenerateState();
            }
          },
          onReasoning: (reasoningText) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            postToRunChat({
              type: "reasoning",
              text: reasoningText,
            });
          },
          onAssistantDelta: (chunk) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            if (chunk) {
              // Never replay a turn through another model after any visible
              // streamed output; that could duplicate or contradict content.
              turnHadAssistantOutput = true;
            }
            postToRunChat({ type: "assistantDelta", text: chunk });
          },
          onAssistantStreamClear: () => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            postToRunChat({ type: "assistantStreamClear" });
          },
          onReview: (edits, lineEdits) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            const reviewEdits = edits.length ? edits : turnEdits;
            // Remember paths for later «отмени изменения» (agent-only discard).
            const editedPaths = [
              ...new Set(
                reviewEdits
                  .map((edit) => String(edit.path || "").trim())
                  .filter(Boolean)
              ),
            ];
            touchChat(this.store, runChatId, {
              lastAgentEditedPaths: editedPaths,
            });
            void this.writeStoreOnly();
            // Не завязываемся на chatRuns после await: finally снимает run,
            // а review всё ещё должен попасть в UI (если не abort / не новый run).
            return this.publishReview(
              reviewEdits,
              runChatId,
              runUiMessages,
              () =>
                this.workspaceGeneration === runRef.workspaceGeneration &&
                !runRef.controller.signal.aborted &&
                Boolean(this.store.chats[runChatId]),
              lineEdits
            );
          },
          onUsage: (usage) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            runContextTokens = usage.used;
            // Выходные токены хода: completionTokens каждого вызова — дельта
            // (в отличие от totalOutputTokens, которые кумулятивны по сессии).
            runOutputTokens += Math.max(0, Number(usage.completionTokens) || 0);
            if (usage.breakdown) {
              this.setChatContextBreakdown(runChatId, usage.breakdown);
            }
            if ((usage.promptTokens || 0) > 0) {
              this.lastRequestUsage.set(runChatId, {
                promptTokens: usage.promptTokens || 0,
                cacheReadTokens: usage.cacheReadTokens || 0,
              });
            }
            // Prefer cumulative totals from the runtime (totals survive tool rounds
            // and spawn children); fall back to summing deltas for runtimes
            // that do not emit total* fields.
            if (typeof usage.totalInputTokens === "number") {
              runTotalInputTokens = usage.totalInputTokens;
            } else {
              runTotalInputTokens += usage.promptTokens || 0;
            }
            if (typeof usage.totalOutputTokens === "number") {
              runTotalOutputTokens = usage.totalOutputTokens;
            } else {
              runTotalOutputTokens += usage.completionTokens || 0;
            }
            if (typeof usage.totalCacheReadTokens === "number") {
              runTotalCacheReadTokens = usage.totalCacheReadTokens;
            } else {
              runTotalCacheReadTokens += usage.cacheReadTokens || 0;
            }
            if (typeof usage.totalCacheWriteTokens === "number") {
              runTotalCacheWriteTokens = usage.totalCacheWriteTokens;
            } else {
              runTotalCacheWriteTokens += usage.cacheWriteTokens || 0;
            }
            syncRunChat();
            if (this.isViewingChat(runChatId)) {
              this.postContextUsage();
            }
          },
          onFigmaNeedsConnect: () => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            const lang = resolveUiLanguage(getConfig().language);
            const text =
              lang === "ru"
                ? "Figma не подключён. Откройте Settings → MCP Servers и настройте подключение (Personal Access Token)."
                : "Figma is not connected. Open Settings → MCP Servers and configure a connection (Personal Access Token).";
            this.pushUiToChat(runChatId, "error", text);
            this.postChat({
              type: "figmaNeedsConnect",
              chatId: runChatId,
            });
            this.openSettingsEditor({ mcp: true });
          },
          onTiming: (info) => {
            if (!this.isChatRunCurrent(runChatId, runRef)) {
              return;
            }
            if (typeof info.ttftMs === "number" && info.ttftMs >= 0) {
              runTtftMs = Math.round(info.ttftMs);
            }
          },
            },
          });
          break;
        } catch (error) {
          const fallbackError = modelFallbackEligibility({
            error,
            fallbackAlreadyAttempted: fallbackAttempted,
            hadFileEdits: turnEdits.length > 0,
            hadToolSideEffects: turnHadToolSideEffects,
            hadAssistantOutput: turnHadAssistantOutput,
            aborted:
              currentRun.signal.aborted ||
              (error instanceof Error && error.message === "aborted"),
          });
          if (!fallbackError) {
            throw error;
          }

          const failedModel = activeTurnModel;
          const failedContextWindow = getContextWindow(failedModel);
          const minimumContextWindow =
            fallbackError.kind === "context"
              ? failedContextWindow + 1
              : failedContextWindow;
          const fallback = selectFallbackModel(enabledModels, {
            failedModelId: failedModel,
            minContextWindow: minimumContextWindow,
          });
          if (!fallback) {
            throw error;
          }

          fallbackAttempted = true;
          activeTurnModel = fallback.modelId;
          runUiMessages.splice(runTransientStart);
          syncRunChat();
          postToRunChat({ type: "assistantStreamClear" });

          const fallbackLabel =
            enabledModels.find((item) => item.id === activeTurnModel)?.label ||
            activeTurnModel;
          const lang = resolveUiLanguage(getConfig().language);
          const reason = humanizeProviderError(fallbackError.message, lang, 180);
          const statusText =
            lang === "ru"
              ? `Модель ${failedModel} отказала (${reason}). Повторяю один раз через ${fallbackLabel}.`
              : `${failedModel} failed (${reason}). Retrying once with ${fallbackLabel}.`;
          this.setStatusForChat(
            runChatId,
            statusText,
            false,
            "thinking",
            this.modelLabel(activeTurnModel)
          );
          void vscode.window.showWarningMessage(statusText);
        }
      }
      // Drop older tool cards from persisted UI (API history unchanged). Keeps
      // the 200-message window useful after long Plan/Agent explore turns.
      const collapsedUi = collapseOldToolUiMessages(runUiMessages);
      if (collapsedUi !== runUiMessages) {
        runUiMessages = collapsedUi;
      }
      syncRunChat();
      // On Stop, runAgentTurn catches the abort internally and returns
      // normally, so we reach the success path with an aborted signal.
      // syncRunChat gates on isChatRunCurrent (false after Stop) and skips
      // the write — finalize + persist the partial turn directly so it
      // survives reload and a follow-up "continue" sees it in history.
      if (currentRun.signal.aborted) {
        // SDD-HIST-001 (Д-3/FR-HST-02): прежний race guard («продолжи» поверх
        // идущего хода → молча bail out и выбросить транскрипт) заменён
        // честной финализацией: superseded-ход дозаписывает свой слот дельтой
        // и молчит в webview (зона нового раннера: без "stopped"/splice шагов),
        // Stop без resend — как раньше, с abort-notice в UI.
        this.finalizeAbortedTurn(
          runChatId,
          runUiMessages,
          runTransientStart,
          {
            history: runHistory,
            selectedModel: chosen,
            lastTurnModel: runLastTurnModel,
            contextTokens: runContextTokens,
            totalInputTokens: runTotalInputTokens,
            totalOutputTokens: runTotalOutputTokens,
            totalCacheReadTokens: runTotalCacheReadTokens,
            totalCacheWriteTokens: runTotalCacheWriteTokens,
            turnSlot: runTurnSlot,
            userText: promptText,
          },
          currentRun.signal,
          {
            owned: this.isChatRunOwned(runChatId, runRef),
            hasNewRun: this.chatRuns.has(runChatId),
          }
        );
        return;
      }
      if (
        this.isChatRunCurrent(runChatId, runRef) &&
        this.isViewingChat(runChatId)
      ) {
        this.postContextUsage();
      }
      if (
        this.isChatRunCurrent(runChatId, runRef) &&
        !currentRun.signal.aborted
      ) {
        runSucceeded = true;
        this.postRunFinished(runChatId, "success");
        this.scheduleChatTitle(runChatId);
        this.schedulePromptSuggestion(runChatId);
      }
    } catch (error) {
      const owned = this.isChatRunOwned(runChatId, runRef);
      const rawMessage =
        error instanceof Error ? error.message : String(error);
      const transportKind = classifyModelFallbackError(error)?.kind;
      // Transport/API 500 must surface even if AbortSignal raced (Stop / socket).
      // Treating those as a silent abort left «Работаю…» with no error bubble.
      const aborted =
        transportKind !== "transport" &&
        (currentRun.signal.aborted ||
          (error instanceof Error && error.message === "aborted"));

      if (owned || this.isActiveChat(runChatId)) {
        this.setStatusForChat(runChatId, "", true);
      }

      if (aborted) {
        // SDD-HIST-001 (Д-3/FR-HST-02): честная финализация вместо молчаливого
        // bail out — superseded-ход дозаписывает свой слот дельтой и молчит в
        // webview (решает planTurnTerminal внутри finalizeAbortedTurn).
        this.finalizeAbortedTurn(
          runChatId,
          runUiMessages,
          runTransientStart,
          {
            history: runHistory,
            selectedModel: chosen,
            lastTurnModel: runLastTurnModel,
            contextTokens: runContextTokens,
            totalInputTokens: runTotalInputTokens,
            totalOutputTokens: runTotalOutputTokens,
            totalCacheReadTokens: runTotalCacheReadTokens,
            totalCacheWriteTokens: runTotalCacheWriteTokens,
            turnSlot: runTurnSlot,
            userText: promptText,
          },
          currentRun.signal,
          { owned, hasNewRun: this.chatRuns.has(runChatId) }
        );
        return;
      }

      const lang = resolveUiLanguage(getConfig().language);
      let messageText = humanizeProviderError(error, lang);
      // Transport wrap only when we have no specialized gateway explanation.
      if (transportKind === "transport" && !explainKnownProviderError(error, lang)) {
        const reason = humanizeProviderError(error, lang, 240);
        const isHttpServerError = /\bAPI\s*5\d\d\b/i.test(reason);
        if (lang === "ru") {
          messageText = isHttpServerError
            ? `Ошибка сервера модели: ${reason}. Отправьте запрос ещё раз.`
            : `Соединение с моделью разорвано: ${reason}. Отправьте запрос ещё раз.`;
        } else {
          messageText = isHttpServerError
            ? `Model server error: ${reason}. Send the request again.`
            : `Connection to the model was interrupted: ${reason}. Send the request again.`;
        }
      }
      // SDD-HIST-001 (Д-4/FR-HST-02): слот упавшего хода заполняется текстом
      // ошибки (тот же текст, что error-бабл — решение №3): user-сообщение
      // хода остаётся в истории и после пересоздания сессии.
      fillTurnSlot(runHistory, runTurnSlot, messageText, { userText: promptText });

      // A newer run replaced this one (Д-3): do not paint error into the new
      // turn — только дельта-персист своего слота (чужой хвост нового раннера
      // не трогаем), webview молчит.
      const plan = planTurnTerminal({
        outcome: "error",
        owned,
        hasNewRun: this.chatRuns.has(runChatId),
      });
      if (plan.persist === "delta") {
        this.persistTurnSlotDelta(runChatId, runHistory, runTurnSlot, promptText);
        return;
      }

      const detail = providerErrorDetail(error, messageText);
      const lastUi = runUiMessages[runUiMessages.length - 1];
      if (
        !(
          lastUi?.role === "error" &&
          lastUi.text === messageText &&
          String(lastUi.detail || "") === String(detail || "")
        )
      ) {
        runUiMessages.push({
          role: "error",
          text: messageText,
          ...(detail ? { detail } : {}),
        });
      }
      // Persist even if AbortSignal flipped mid-catch; do not rely on
      // syncRunChat → isChatRunCurrent (!aborted).
      this.persistRunChatSnapshot(runChatId, {
        history: runHistory,
        uiMessages: runUiMessages,
        selectedModel: chosen,
        lastTurnModel: runLastTurnModel,
        contextTokens: runContextTokens,
        totalInputTokens: runTotalInputTokens,
        totalOutputTokens: runTotalOutputTokens,
        totalCacheReadTokens: runTotalCacheReadTokens,
        totalCacheWriteTokens: runTotalCacheWriteTokens,
      });
      this.setRunStateForChat(runChatId, "error");
      this.postRunFinished(runChatId, "error");
      // Dedicated runFailed: append + seal + clear busy in one webview message.
      // Do not gate on screen==="chat" — activeChatId is enough.
      this.postRunFailed(runChatId, messageText, detail);
      if (this.isActiveChat(runChatId)) {
        this.postRegenerateState();
      }
      // 401/Unauthorized: Gennadiy login form, else provider API-key settings.
      if (isAuthLikeProviderError(error)) {
        void this.handleAuthRequired(chosen);
      }
    } finally {
      this.finishChatRun(runChatId, runRef);
      // Stamp the wall-clock run duration onto the turn's last tool step so
      // the collapsed timeline summary shows it («выполнено · N шагов ·
      // 18,6 с»), both live and after history redraws. Must run BEFORE the
      // `idle` post: idle flips the summary from «выполняю» to «выполнено».
      if (runSucceeded && !this.isChatRunning(runChatId)) {
        const runDurationMs = Date.now() - runStartedAt;
        // Only stamp the last tool step of THIS turn (from runTransientStart),
        // not the entire chat — otherwise each new turn overwrites the previous
        // turn's duration with its own value.
        for (let i = runUiMessages.length - 1; i >= runTransientStart; i -= 1) {
          const ui = runUiMessages[i];
          if (ui?.role === "tool" && ui.step?.stepId) {
            ui.step = {
              ...ui.step,
              runDurationMs,
              ...(runTtftMs > 0 ? { ttftMs: runTtftMs } : {}),
              ...(runOutputTokens > 0 ? { runOutputTokens } : {}),
            };
            if (this.isViewingChat(runChatId)) {
              this.postChat({
                type: "step",
                chatId: runChatId,
                ...ui.step,
              });
            }
            break;
          }
        }
        // Also stamp runDurationMs on the last assistant message of this turn
        // so the webview can show a time label after the assistant bubble.
        for (let i = runUiMessages.length - 1; i >= runTransientStart; i -= 1) {
          if (runUiMessages[i]?.role === "assistant") {
            runUiMessages[i] = {
              ...runUiMessages[i],
              runDurationMs,
              ...(runTtftMs > 0 ? { ttftMs: runTtftMs } : {}),
              ...(runOutputTokens > 0 ? { runOutputTokens } : {}),
            };
            break;
          }
        }
        // Tell the webview to show the duration label on the last assistant bubble.
        if (this.isViewingChat(runChatId)) {
          this.postChat({
            type: "runDuration",
            chatId: runChatId,
            runDurationMs,
            ...(runTtftMs > 0 ? { ttftMs: runTtftMs } : {}),
            ...(runOutputTokens > 0 ? { runOutputTokens } : {}),
          });
        }
        // The step was persisted without the duration — save the stamped copy.
        this.persistRunChatSnapshot(runChatId, {
          history: runHistory,
          uiMessages: runUiMessages,
          selectedModel: chosen,
          lastTurnModel: runLastTurnModel,
          contextTokens: runContextTokens,
          totalInputTokens: runTotalInputTokens,
          totalOutputTokens: runTotalOutputTokens,
          totalCacheReadTokens: runTotalCacheReadTokens,
          totalCacheWriteTokens: runTotalCacheWriteTokens,
        });
      }
      // Belt-and-suspenders: success relies on assistantDone; transport errors
      // / missing finales must not leave the composer stuck on Stop.
      if (this.isActiveChat(runChatId) && !this.isChatRunning(runChatId)) {
        this.postChat({ type: "idle", chatId: runChatId });
        // Re-send last assistant finale from store. Covers races where the
        // first assistantDone was dropped or painted onto a detached stream
        // node; webview treats duplicate finales as no-ops.
        this.postAssistantFinaleCatchUp(runChatId);
      }
    }
  }

  /**
   * After a turn ends, ensure the active webview has the last assistant
   * message from store (idempotent on the webview side).
   */
  private postAssistantFinaleCatchUp(chatId: string): void {
    if (!this.isActiveChat(chatId)) {
      return;
    }
    const msgs = this.store.chats[chatId]?.uiMessages || [];
    let lastAssistant: UiMessage | undefined;
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      const row = msgs[i];
      if (!row) {
        continue;
      }
      if (row.role === "assistant") {
        lastAssistant = row;
        break;
      }
      // Stop at the prior user turn — don't resurrect an older finale.
      if (row.role === "user") {
        break;
      }
    }
    const text = String(lastAssistant?.text || "").trim();
    if (!text) {
      return;
    }
    this.postChat({
      type: "assistantDone",
      chatId,
      text: lastAssistant!.text,
      ...(lastAssistant?.reasoning
        ? { reasoning: lastAssistant.reasoning }
        : {}),
    });
  }

  private async handleRegenerate(
    agentMode = "agent",
    reasoningEffort?: string
  ): Promise<void> {
    const runChatId = this.store.activeChatId;
    const state = this.getRegenerateState();
    if (!state || !runChatId) {
      this.postRegenerateState();
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    this.abortChatRun(runChatId, "regenerate");
    this.history = state.history;
    this.uiMessages = state.uiMessages;
    this.selectedModel = state.model;
    this.saveSession();
    this.postChat({
      type: "messagesReplaced",
      uiMessages: await this.enrichUiMessages(state.uiMessages),
      selectedModel: state.model,
      canRegenerate: false,
    });
    await this.handleSend(state.userText, state.model, {
      appendUser: false,
      attachments: state.attachments,
      agentMode,
      reasoningEffort,
      chatId: runChatId,
      resetSession: true,
    });
  }

  private async handleEditUserMessage(
    rawIndex: number,
    userOrdinalHint: number | undefined,
    text: string,
    model: string,
    incomingAttachments?: IncomingAttachment[],
    agentMode = "agent",
    reasoningEffort?: string
  ): Promise<void> {
    const runChatId = this.store.activeChatId;
    const nextText = text.trim();
    if (!runChatId || !this.store.chats[runChatId]) {
      this.postRegenerateState();
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    const baseUi = this.isActiveChat(runChatId)
      ? this.uiMessages.slice()
      : (this.store.chats[runChatId].uiMessages || []).slice();
    const baseHistory = this.isActiveChat(runChatId)
      ? this.history.slice()
      : (this.store.chats[runChatId].history || []).slice();
    const index = resolveEditUserIndex(baseUi, rawIndex, userOrdinalHint);
    const target = index >= 0 ? baseUi[index] : undefined;
    if (!target || target.role !== "user") {
      this.postRegenerateState();
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    const existingAttachments = Array.isArray(target.attachments)
      ? target.attachments.map(stripAttachmentPayload)
      : [];

    let attachments: MessageAttachment[] = [];
    try {
      if (incomingAttachments?.length) {
        attachments = await persistIncomingAttachments(
          incomingAttachments,
          this.storageUri()
        );
      } else if (existingAttachments.length) {
        attachments = existingAttachments;
      }
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : String(error);
      this.pushUiToChat(runChatId, "error", messageText);
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    if (!nextText && !attachments.length) {
      this.postRegenerateState();
      this.postChat({
        type: "idle",
        chatId: runChatId,
      });
      return;
    }

    let userOrdinal = 0;
    for (let i = 0; i < index; i++) {
      if (baseUi[i]?.role === "user") {
        userOrdinal += 1;
      }
    }

    this.abortChatRun(runChatId, "edit-message");
    const nextHistory = baseHistory.slice(0, Math.max(0, userOrdinal * 2));
    const uiMsg: UiMessage = {
      role: "user",
      text: nextText,
      mode: getModeById(agentMode).id,
      ts: Date.now(),
    };
    if (attachments.length) {
      uiMsg.attachments = attachments.map(stripAttachmentPayload);
    }
    const nextUi = [...baseUi.slice(0, index), uiMsg];
    touchChat(this.store, runChatId, {
      history: nextHistory,
      uiMessages: nextUi.slice(-200),
      lastTurnModel: "",
      contextTokens: 0,
      contextBreakdown: undefined,
      // History was truncated to the edit point — billing totals reset too.
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheReadTokens: 0,
      totalCacheWriteTokens: 0,
      selectedModel: model || this.store.chats[runChatId]?.selectedModel,
    });
    if (this.isActiveChat(runChatId)) {
      this.history = nextHistory;
      this.uiMessages = nextUi;
      this.lastTurnModel = "";
      this.contextTokens = 0;
      this.totalInputTokens = 0;
      this.totalOutputTokens = 0;
      this.totalCacheReadTokens = 0;
      this.totalCacheWriteTokens = 0;
      if (model) {
        this.selectedModel = model;
      }
      this.postChat({
        type: "messagesReplaced",
        uiMessages: await this.enrichUiMessages(nextUi),
        selectedModel: this.selectedModel,
        canRegenerate: false,
      });
    }
    void this.writeStoreOnly();
    await this.handleSend(nextText, model, {
      appendUser: false,
      attachments,
      agentMode,
      reasoningEffort,
      chatId: runChatId,
      resetSession: true,
    });
  }

  private async handleCommitAndPush(paths: string[]): Promise<void> {
    const runChatId = this.store.activeChatId;
    const lang = resolveUiLanguage(getConfig().language);
    if (!runChatId || !this.store.chats[runChatId]) {
      this.postChat({ type: "idle", chatId: runChatId });
      return;
    }
    if (this.isChatRunning(runChatId)) {
      void vscode.window.showWarningMessage(
        lang === "ru"
          ? "Дождитесь завершения текущего ответа."
          : "Wait for the current response to finish."
      );
      this.postChat({ type: "idle", chatId: runChatId });
      return;
    }

    const runRef = this.beginChatRun(runChatId);
    // SDD-HIST-001 (FR-HST-03): дожидаемся терминального персиста предыдущего
    // запуска чата (bounded), чтобы прогон коммита не перетёр его снапшот.
    await runRef.turnTicket.awaitPrevious();
    let runUiMessages = this.isViewingChat(runChatId)
      ? this.uiMessages
      : [...(this.store.chats[runChatId]?.uiMessages || [])];
    const syncRunChat = (): void => {
      if (!this.isChatRunCurrent(runChatId, runRef)) {
        return;
      }
      touchChat(this.store, runChatId, {
        uiMessages: runUiMessages.slice(-200),
      });
      if (this.isViewingChat(runChatId)) {
        this.uiMessages = runUiMessages;
      }
      void this.writeStoreOnly();
    };
    const postToRunChat = (message: HostToWebview): void => {
      if (
        this.isChatRunCurrent(runChatId, runRef) &&
        this.isViewingChat(runChatId)
      ) {
        this.postChat(message);
      }
    };

    this.setRunStateForChat(runChatId, "running");
    this.setStatusForChat(
      runChatId,
      lang === "ru" ? "Коммичу…" : "Committing…",
      false,
      "running"
    );

    let stepSeq = 0;
    try {
      const result = await commitAndPushPaths(paths, {
        signal: runRef.controller.signal,
        // Чат свободен сразу после коммита; итог push придёт отдельно.
        backgroundPush: true,
        onPhase: (detail) => {
          if (!this.isChatRunCurrent(runChatId, runRef)) {
            return;
          }
          this.setStatusForChat(runChatId, detail, false, "running");
        },
        onStep: (step) => {
          if (!this.isChatRunCurrent(runChatId, runRef)) {
            return;
          }
          const toolMsg = commitStepToUiMessage(step, stepSeq++);
          runUiMessages.push(toolMsg);
          syncRunChat();
          postToRunChat({ type: "append", ...toolMsg });
        },
      });

      if (!this.isChatRunCurrent(runChatId, runRef)) {
        return;
      }

      this.setStatusForChat(runChatId, "", true);
      runUiMessages.push({ role: "assistant", text: result.answer });
      syncRunChat();
      this.setRunStateForChat(runChatId, result.ok ? "success" : "error");
      postToRunChat({
        type: "assistantDone",
        text: result.answer,
      });
      if (this.isViewingChat(runChatId)) {
        this.postRegenerateState();
      }
      this.scheduleScmRefresh();
      if (this.isChatRunCurrent(runChatId, runRef)) {
        this.postRunFinished(runChatId, result.ok ? "success" : "error");
      }
      if (result.push) {
        void result.push.then(
          (outcome) => this.reportBackgroundPush(runChatId, outcome),
          (error) =>
            this.reportBackgroundPush(runChatId, {
              ok: false,
              answer:
                lang === "ru"
                  ? `Push не удался: ${error instanceof Error ? error.message : String(error)}`
                  : `Push failed: ${error instanceof Error ? error.message : String(error)}`,
              step: { command: "git push", ok: false },
            })
        );
      }
      if (result.openCommitMessageSettings) {
        // Не ждём тост: промис с кнопкой резолвится только при закрытии
        // уведомления, и до этого прогон чата оставался «занятым» — повторные
        // клики по «Закоммитить» молча отбивались isChatRunning.
        const selectLabel = lang === "ru" ? "Выбрать" : "Select";
        void vscode.window
          .showWarningMessage(result.answer, selectLabel)
          .then((picked) => {
            if (picked === selectLabel) {
              this.openSettingsEditor({ section: "commit" });
            }
          });
      }
    } catch (error) {
      if (!this.isChatRunCurrent(runChatId, runRef)) {
        return;
      }
      this.setStatusForChat(runChatId, "", true);
      if (runRef.controller.signal.aborted) {
        this.setRunStateForChat(runChatId);
        postToRunChat({ type: "idle", chatId: runChatId });
        return;
      }
      const text = error instanceof Error ? error.message : String(error);
      const answer =
        lang === "ru"
          ? `Не удалось закоммитить и запушить: ${text}`
          : `Failed to commit and push: ${text}`;
      runUiMessages.push({ role: "error", text: answer });
      syncRunChat();
      this.setRunStateForChat(runChatId, "error");
      postToRunChat({ type: "append", role: "error", text: answer });
      this.postRunFinished(runChatId, "error");
    } finally {
      if (this.isChatRunCurrent(runChatId, runRef)) {
        this.postChat({ type: "idle", chatId: runChatId });
      }
      // SDD-HIST-001 (FR-HST-03): settle внутри идемпотентен и не зависит от
      // владения — прогон завершается и когда его уже сменил новый запуск.
      this.finishChatRun(runChatId, runRef);
    }
  }

  /**
   * Итог фонового `git push` после «Закоммитить»: в ленту чата (если в нём
   * сейчас не идёт новый ответ — у прогона своя копия ленты) и тостом при ошибке.
   */
  private reportBackgroundPush(
    chatId: string,
    outcome: CommitPushOutcome
  ): void {
    this.scheduleScmRefresh();
    if (this.store.chats[chatId] && !this.isChatRunning(chatId)) {
      this.pushUiToChat(chatId, "assistant", outcome.answer);
    }
    if (!outcome.ok) {
      void vscode.window.showErrorMessage(
        outcome.answer.split(/\r?\n/, 1)[0] || outcome.answer
      );
    } else {
      vscode.window.setStatusBarMessage(
        `$(check) ${outcome.answer.split(/\r?\n/, 1)[0]}`,
        5000
      );
    }
  }

  private async publishReview(
    edits: FileEditStat[],
    chatId = this.store.activeChatId,
    targetUiMessages = this.uiMessages,
    isStillValid: () => boolean = () => true,
    lineEdits?: AgentLineEdits
  ): Promise<void> {
    // Keep every path the turn reported — including shell-side dirty files
    // whose numstat may be 0 (mode-only / binary). Empty path only is dropped.
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const unique = mergeEdits(edits)
      .map((e) => ({
        ...e,
        path: folder ? toRepoRelativePath(e.path, folder) || e.path : e.path,
      }))
      .filter((e) => Boolean(e.path));
    if (!unique.length) {
      this.setStatusForChat(chatId, "", true);
      return;
    }

    if (!isStillValid()) {
      return;
    }
    const showScm = await hasUncommittedChanges(unique.map((f) => f.path));
    // После await run мог завершиться нормально — публикуем, если чат жив и не abort.
    if (!isStillValid() || !this.store.chats[chatId]) {
      return;
    }
    // `lines` — собственные строки агента для «+N» в списке агентов.
    const payload = JSON.stringify({
      files: unique,
      showScm,
      ...(lineEdits && Object.keys(lineEdits).length ? { lines: lineEdits } : {}),
    });
    targetUiMessages.push({ role: "review", text: payload });
    touchChat(this.store, chatId, {
      uiMessages: targetUiMessages.slice(-200),
    });
    if (this.isViewingChat(chatId)) {
      this.uiMessages = targetUiMessages;
    }
    void this.writeStoreOnly();
    if (this.isViewingChat(chatId)) {
      this.postChat({
        type: "review",
        files: unique,
        showScm,
      });
    }
    this.setStatusForChat(chatId, "", true);
  }

  private scheduleScmRefresh(): void {
    if (this.scmRefreshTimer) {
      clearTimeout(this.scmRefreshTimer);
    }
    this.scmRefreshTimer = setTimeout(() => {
      void this.refreshReviewScmButtons();
    }, 350);
    this.pendingDiff.schedule(800);
  }

  private bindGitStatusRefresh(): void {
    if (this.gitApiBound) {
      return;
    }
    this.gitApiBound = true;

    const bind = async () => {
      try {
        const ext = vscode.extensions.getExtension("vscode.git");
        if (!ext) {
          return;
        }
        const exports = ext.isActive ? ext.exports : await ext.activate();
        const api = exports?.getAPI?.(1) as
          | {
              repositories: Array<{
                state: {
                  onDidChange: (listener: () => void) => vscode.Disposable;
                };
              }>;
              onDidOpenRepository: (
                listener: (repo: {
                  state: {
                    onDidChange: (listener: () => void) => vscode.Disposable;
                  };
                }) => void
              ) => vscode.Disposable;
            }
          | undefined;
        if (!api) {
          return;
        }
        const watchRepo = (repo: {
          state: { onDidChange: (listener: () => void) => vscode.Disposable };
        }) => {
          this.disposables.push(
            repo.state.onDidChange(() => this.scheduleScmRefresh())
          );
        };
        for (const repo of api.repositories) {
          watchRepo(repo);
        }
        this.disposables.push(api.onDidOpenRepository(watchRepo));
      } catch {
        // ignore
      }
    };
    void bind();
  }

  private async refreshReviewScmButtons(): Promise<void> {
    if (!this.hasChatSurface || this.store.screen !== "chat") {
      return;
    }

    const reviews: {
      paths: string[];
      showScm: boolean;
      files: FileEditStat[];
    }[] = [];
    let changed = false;

    for (let i = 0; i < this.uiMessages.length; i++) {
      const msg = this.uiMessages[i];
      if (msg.role !== "review") {
        continue;
      }
      const parsed = parseReviewPayload(msg.text);
      if (!parsed.files.length) {
        continue;
      }
      const seedPaths = parsed.files.map((f) => f.path);
      const remaining = await resolveRemainingReviewFiles(seedPaths);
      const showScm = remaining.length > 0;
      // Пока есть dirty-компаньоны — в карточке/тегах показываем оставшиеся
      // пути; иначе оставляем исходный список (уже закоммиченный) без SCM.
      const files = showScm ? remaining : parsed.files;
      reviews.push({
        paths: files.map((f) => f.path),
        showScm,
        files,
      });

      const sameFiles =
        files.length === parsed.files.length &&
        files.every((f, idx) => {
          const prev = parsed.files[idx];
          return (
            prev &&
            prev.path === f.path &&
            Number(prev.added) === Number(f.added) &&
            Number(prev.removed) === Number(f.removed)
          );
        });
      if (parsed.showScm !== showScm || !sameFiles) {
        changed = true;
        const lines = reviewLinesOf(msg.text);
        this.uiMessages[i] = {
          ...msg,
          text: JSON.stringify({
            files,
            showScm,
            ...(lines ? { lines } : {}),
          }),
        };
      }
    }

    if (changed) {
      const chatId = this.store.activeChatId;
      if (chatId && this.store.chats[chatId]) {
        touchChat(this.store, chatId, {
          uiMessages: this.uiMessages.slice(-200),
        });
      }
      void this.writeStoreOnly();
    }

    // Always post — empty / all showScm:false must clear the composer strip.
    this.postChat({ type: "scmButtons", reviews });
  }

  private serializeModesForUi(): Array<{
    id: string;
    label: string;
    description: string;
    tools: AgentModeDef["tools"];
    prompt: string;
    color: string;
    enabled: boolean;
    builtin: boolean;
    overridden: boolean;
    placeholder: string;
  }> {
    const storedIds = new Set(getConfig().modes.map((m) => m.id));
    return getResolvedModes().map((m) => ({
      id: m.id,
      label: m.label,
      description: m.description || "",
      tools: m.tools,
      prompt: m.prompt || "",
      color: m.color || "",
      enabled: m.enabled !== false,
      builtin: Boolean(m.builtin),
      overridden: storedIds.has(m.id),
      placeholder: m.placeholder || "",
    }));
  }

  private postModels(): void {
    const config = getConfig();
    const models = getEnabledModels();
    if (!this.selectedModel || !models.some((m) => m.id === this.selectedModel)) {
      this.selectedModel =
        models.find((m) => m.id === config.defaultModel)?.id ??
        models[0]?.id ??
        "";
      if (this.store.activeChatId && this.store.chats[this.store.activeChatId]) {
        touchChat(this.store, this.store.activeChatId, {
          selectedModel: this.selectedModel,
        });
        this.writeStoreOnly();
      }
    }
    this.postChat({
      type: "modelsUpdated",
      models,
      selectedModel: this.selectedModel,
    });
  }

  /** FR-MOD-02: «Saved» / error indicator must reflect the host's real write. */
  private postSettingsSaveResult(ok: boolean, error?: string): void {
    const message: HostToWebview = {
      type: "settingsSaveResult",
      ok,
      ...(error ? { error } : {}),
    };
    this.postChat(message);
    this.settingsPanel?.webview.postMessage(message);
  }

  /** Push read-only auth status of plugin `command` providers to Settings. */
  private postProviderAuthStatuses(providerId?: string): void {
    const wanted = String(providerId || "").trim();
    const providers = getConfig().providers.filter(
      (p) =>
        (!wanted || p.id === wanted) &&
        p.auth?.kind === "command" &&
        Boolean(p.auth?.command?.statusCommand)
    );
    if (wanted && providers.length === 0) {
      // Nothing reports a status for this row (Keycloak CLI auth, `command`
      // without a statusCommand, …). Still emit one so the `pending` state left
      // by a sign-in attempt is cleared instead of sticking on «Вход…» forever.
      const message: HostToWebview = {
        type: "providerAuthStatus",
        providerId: wanted,
        signedIn: null,
      };
      this.settingsPanel?.webview.postMessage(message);
      this.postChat(message);
      return;
    }
    for (const provider of providers) {
      void runPluginAuthStatus(provider.id, provider.auth || {})
        .then((status) => {
          this.settingsPanel?.webview.postMessage({
            type: "providerAuthStatus",
            providerId: provider.id,
            ...status,
          });
        })
        .catch(() => {
          this.settingsPanel?.webview.postMessage({
            type: "providerAuthStatus",
            providerId: provider.id,
            signedIn: null,
          });
        });
    }
  }

  private async handleProviderAuthLogin(providerId: string): Promise<void> {
    const id = String(providerId || "").trim();
    if (!id) {
      return;
    }
    const pending = {
      type: "providerAuthStatus" as const,
      providerId: id,
      signedIn: null,
      pending: true,
    };
    this.settingsPanel?.webview.postMessage(pending);
    this.postChat(pending);
    try {
      await openProviderAuthLogin(id);
    } finally {
      // Always resolve the pending state — also when the row has no
      // interactive login at all, or the login threw.
      this.postProviderAuthStatuses(id);
    }
  }

  /** Project (workspace folder) name for the panel's header breadcrumb. */
  private workspaceDisplayName(): string {
    return (
      vscode.workspace.workspaceFolders?.[0]?.name ||
      vscode.workspace.name ||
      ""
    );
  }

  private postSettings(): void {
    const config = getConfig();
    const payload = {
      type: "settings" as const,
      settings: {
        ...buildHarborSettingsPayloadCore(config, { resolveVision: true }),
        modes: this.serializeModesForUi(),
        soundNotificationsPrefs: { ...this.getSoundPrefs() },
        workspaceName: this.workspaceDisplayName(),
        figma: this.getFigmaStatusPayload(),
        providerConnStatuses: this.getProviderConnStatusesPayload(),
      },
    };
    this.settingsPanel?.webview.postMessage(payload);
    this.ensureAllProvidersProbed();
    this.syncProviderConnPolling();
  }

  private postUiFontSize(): void {
    const fontSize = getConfig().fontSize;
    const payload = { type: "uiFontSize" as const, fontSize };
    this.postChat(payload);
    this.settingsPanel?.webview.postMessage(payload);
  }

  private postUiChatMaxWidth(): void {
    const chatMaxWidth = getConfig().chatMaxWidth;
    const payload = { type: "uiChatMaxWidth" as const, chatMaxWidth };
    this.postChat(payload);
    this.settingsPanel?.webview.postMessage(payload);
  }

  private postUiAppearance(): void {
    const { theme, brightness, backdrop } = getConfig().appearance;
    const payload = {
      type: "uiAppearance" as const,
      appearanceTheme: theme,
      appearanceBrightness: brightness,
      appearanceBackdrop: backdrop,
    };
    this.postChat(payload);
    this.settingsPanel?.webview.postMessage(payload);
  }

  private getFigmaStatusPayload(): FigmaStatusPayload {
    const mcp = getMcpManager();
    if (!mcp) {
      return {
        state: "disconnected",
        enabled: getConfig().figma.enabled,
      };
    }
    return mcp.getStatus();
  }

  private postFigmaStatus(status?: FigmaStatusPayload): void {
    const payload = status || this.getFigmaStatusPayload();
    this.settingsPanel?.webview.postMessage({
      type: "figmaStatus",
      status: payload,
    });
    this.postMcpServersList();
  }

  private postMcpServersList(servers?: McpServerRuntimeStatus[]): void {
    const mcp = getMcpManager();
    const list = servers || mcp?.listServerStatuses() || [];
    this.settingsPanel?.webview.postMessage({
      type: "mcpServers",
      servers: list,
    });
  }

  private workspaceCwdForSkills(): string {
    return (
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd()
    );
  }

  private postSkillsList(): void {
    const cwd = this.workspaceCwdForSkills();
    ensureHarborSkillRoots(cwd);
    const config = getConfig().skills;
    const payload = buildSkillsListPayload(cwd, config);
    const msg = { type: "skillsList" as const, ...payload };
    this.settingsPanel?.webview.postMessage(msg);
    this.postChat(msg);
  }

  private postPluginsList(): void {
    const msg = {
      type: "pluginsList" as const,
      ...buildPluginsListPayload(this.workspaceCwdForSkills()),
    };
    this.settingsPanel?.webview.postMessage(msg);
    this.postChat(msg);
  }

  /** Reflect a plugin install / toggle / removal everywhere it is used. */
  private afterPluginChange(): void {
    this.postPluginsList();
    getMcpManager()?.reloadCustomConfigs();
    this.postMcpServersList();
    void this.provisionPluginContributedSettings();
  }

  private async handlePluginsInstall(
    spec: string,
    scope: "global" | "workspace"
  ): Promise<void> {
    const source = String(spec || "").trim();
    if (!source) {
      return;
    }
    try {
      const result = await installPlugin({
        spec: source,
        scope,
        cwd: this.workspaceCwdForSkills(),
      });
      void vscode.window.showInformationMessage(
        `Plugin "${result.name}" ${
          result.replaced ? "updated" : "installed"
        } → ${result.rootDir}`
      );
      this.postPluginsInstallResult({
        ok: true,
        name: result.name,
        version: result.version,
        replaced: result.replaced,
        rootDir: result.rootDir,
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showWarningMessage(`Plugin install failed: ${text}`);
      this.postPluginsInstallResult({ ok: false, error: text });
    }
    this.afterPluginChange();
  }

  private postPluginsInstallResult(result: {
    ok: boolean;
    name?: string;
    version?: string;
    replaced?: boolean;
    rootDir?: string;
    error?: string;
  }): void {
    const message = { type: "pluginsInstallResult" as const, ...result };
    this.settingsPanel?.webview.postMessage(message);
    this.postChat(message);
  }

  private async handlePluginsSetEnabled(
    name: string,
    enabled: boolean
  ): Promise<void> {
    const pluginName = String(name || "").trim();
    if (!pluginName) {
      return;
    }
    setPluginEnabled(pluginName, enabled, {
      cwd: this.workspaceCwdForSkills(),
    });
    this.afterPluginChange();
  }

  private async handlePluginsUninstall(name: string): Promise<void> {
    const pluginName = String(name || "").trim();
    if (!pluginName) {
      return;
    }
    try {
      uninstallPlugin({ name: pluginName, cwd: this.workspaceCwdForSkills() });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showWarningMessage(`Plugin removal failed: ${text}`);
      return;
    }
    this.afterPluginChange();
  }

  private async updateSkillsConfig(
    patch: Partial<{
      enabled: boolean;
      workspaceEnabled: boolean;
      globalEnabled: boolean;
      extraDirectories: string[];
      disabledExtraDirectories: string[];
      disabled: string[];
    }>
  ): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("agentPanel");
    const target = vscode.ConfigurationTarget.Global;
    if (patch.enabled !== undefined) {
      await cfg.update("skills.enabled", patch.enabled !== false, target);
    }
    if (patch.workspaceEnabled !== undefined) {
      await cfg.update(
        "skills.workspaceEnabled",
        patch.workspaceEnabled !== false,
        target
      );
    }
    if (patch.globalEnabled !== undefined) {
      await cfg.update(
        "skills.globalEnabled",
        patch.globalEnabled !== false,
        target
      );
    }
    if (patch.extraDirectories) {
      await cfg.update(
        "skills.extraDirectories",
        patch.extraDirectories,
        target
      );
    }
    if (patch.disabledExtraDirectories) {
      await cfg.update(
        "skills.disabledExtraDirectories",
        patch.disabledExtraDirectories,
        target
      );
    }
    if (patch.disabled) {
      await cfg.update("skills.disabled", patch.disabled, target);
    }
    this.postSkillsList();
    this.postSettings();
  }

  private async handleSkillsSetSourceEnabled(
    source: string,
    enabled: boolean,
    rawPath: string
  ): Promise<void> {
    const src = String(source || "").trim().toLowerCase();
    if (src === "workspace") {
      await this.updateSkillsConfig({ workspaceEnabled: enabled });
      return;
    }
    if (src === "global") {
      await this.updateSkillsConfig({ globalEnabled: enabled });
      return;
    }
    if (src === "extra") {
      const dir = path.resolve(String(rawPath || "").trim());
      if (!dir) {
        return;
      }
      const disabled = [...getConfig().skills.disabledExtraDirectories];
      const next = enabled
        ? disabled.filter((p) => path.resolve(String(p || "")) !== dir)
        : disabled.some((p) => path.resolve(String(p || "")) === dir)
          ? disabled
          : [...disabled, dir];
      await this.updateSkillsConfig({ disabledExtraDirectories: next });
    }
  }

  private async handleSkillsRemoveDirectory(rawPath: string): Promise<void> {
    const dir = String(rawPath || "").trim();
    if (!dir) {
      return;
    }
    const normalized = path.resolve(dir);
    const extra = getConfig().skills.extraDirectories.filter(
      (p) => path.resolve(String(p || "")) !== normalized
    );
    const disabledExtra = getConfig().skills.disabledExtraDirectories.filter(
      (p) => path.resolve(String(p || "")) !== normalized
    );
    await this.updateSkillsConfig({
      extraDirectories: extra,
      disabledExtraDirectories: disabledExtra,
    });
  }

  private async handleSkillsOpenPath(rawPath: string): Promise<void> {
    const target = String(rawPath || "").trim();
    if (!target) {
      return;
    }
    try {
      const baseName = path.basename(target);
      const looksLikeFile = /\.[A-Za-z0-9]+$/.test(baseName);
      if (!looksLikeFile) {
        try {
          await vscode.workspace.fs.createDirectory(vscode.Uri.file(target));
        } catch {
          /* already exists */
        }
      }
      const uri = vscode.Uri.file(target);
      let isDir = false;
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        isDir = Boolean(stat.type & vscode.FileType.Directory);
      } catch {
        void vscode.window.showWarningMessage(`Path not found: ${target}`);
        return;
      }
      if (isDir) {
        // Outside-workspace folders (e.g. ~/.harbor/skills) are not in the
        // Explorer tree — reveal in OS file manager instead.
        try {
          await vscode.commands.executeCommand("revealFileInOS", uri);
        } catch {
          await vscode.env.openExternal(uri);
        }
        return;
      }
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc, { preview: true });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      void vscode.window.showWarningMessage(text);
    }
  }

  private async handleMcpUpsert(raw: {
    id?: string;
    name: string;
    transport: "stdio" | "http";
    command?: string;
    argsText?: string;
    envText?: string;
    cwd?: string;
    url?: string;
    bearerToken?: string;
    jiraToken?: string;
    enabled?: boolean;
    connect?: boolean;
  }): Promise<void> {
    const mcp = getMcpManager();
    if (!mcp) {
      return;
    }
    try {
      const status = await mcp.upsertCustomServer({
        id: raw.id,
        name: raw.name,
        transport: raw.transport,
        command: raw.command,
        args: parseArgsInput(raw.argsText || ""),
        env: parseEnvLines(raw.envText || ""),
        cwd: raw.cwd,
        url: raw.url,
        bearerToken: raw.bearerToken,
        jiraToken: raw.jiraToken,
        enabled: raw.enabled,
        connect: raw.connect !== false,
      });
      this.postMcpServersList();
      if (status.state === "connected") {
        void vscode.window.showInformationMessage(
          `MCP «${status.name}» connected (${status.toolCount} tools).` +
            (status.notice ? ` ${status.notice}` : "")
        );
      } else if (status.state === "error") {
        void vscode.window.showWarningMessage(
          status.message || `Could not connect «${status.name}».`
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(message);
    }
  }

  private async handleMcpDelete(id: string): Promise<void> {
    const mcp = getMcpManager();
    if (!mcp) {
      return;
    }
    await mcp.deleteCustomServer(id);
    this.postMcpServersList();
    this.postFigmaStatus();
  }

  private async handleMcpSetEnabled(
    id: string,
    enabled: boolean
  ): Promise<void> {
    const mcp = getMcpManager();
    if (!mcp) {
      return;
    }
    await mcp.setCustomEnabled(id, enabled);
    this.postMcpServersList();
    this.postFigmaStatus();
  }

  private async refreshFigmaStatus(): Promise<void> {
    const mcp = getMcpManager();
    if (mcp) {
      await mcp.refreshSecretFlags();
      await mcp.tryQuietReconnect();
    }
    this.postFigmaStatus();
  }

  private async handleFigmaConnect(): Promise<void> {
    const mcp = getMcpManager();
    if (!mcp) {
      return;
    }
    this.postFigmaStatus({
      ...mcp.getStatus(),
      state: "connecting",
      message: "Opening Figma authorization…",
    });
    const status = await mcp.connectRemoteInteractive();
    this.postFigmaStatus(status);
    if (status.state === "connected") {
      void vscode.window.showInformationMessage(
        "Figma connected. You can paste figma.com links in chat."
      );
    } else if (status.state === "error") {
      void vscode.window.showWarningMessage(
        status.message ||
          "Remote Figma MCP failed. Use a Personal Access Token in Settings → MCP Servers."
      );
    }
  }

  private async handleFigmaDisconnect(): Promise<void> {
    const mcp = getMcpManager();
    if (!mcp) {
      return;
    }
    const status = await mcp.disconnect();
    this.postFigmaStatus(status);
  }

  private async handleFigmaConnectPat(token: string): Promise<void> {
    const mcp = getMcpManager();
    if (!mcp) {
      return;
    }
    const status = await mcp.connectWithPat(token);
    this.postFigmaStatus(status);
    if (status.state === "connected") {
      void vscode.window.showInformationMessage(
        "Figma connected via Personal Access Token."
      );
    } else if (status.state === "error") {
      void vscode.window.showWarningMessage(
        status.message || "Could not connect with this token."
      );
    }
  }

  private getSoundPrefs(): SoundPrefs {
    return sanitizeSoundPrefs(
      this.context.workspaceState.get(SOUND_PREFS_WORKSPACE_KEY)
    );
  }

  private postSoundPrefs(): void {
    const payload = {
      type: "soundPrefsUpdated" as const,
      prefs: { ...this.getSoundPrefs() } as Record<string, unknown>,
    };
    this.postChat(payload);
    this.settingsPanel?.webview.postMessage(payload);
  }

  private async handleSoundFileRead(message: {
    requestId?: unknown;
    path?: unknown;
  }): Promise<void> {
    const requestId = String(message.requestId || "");
    const result = await readSoundFileDataUrl(String(message.path || ""));
    const payload = {
      type: "soundFileData" as const,
      requestId,
      ...(result.ok ? { ok: true, dataUrl: result.dataUrl } : { ok: false, error: result.error }),
    };
    this.postChat(payload);
    this.settingsPanel?.webview.postMessage(payload);
  }

  private async saveSettings(raw: SettingsPayload): Promise<void> {
    const providers = (Array.isArray(raw.providers) ? raw.providers : [])
      .map((p) => {
        // Plugin-contributed rows are read-only — they re-merge from the
        // plugin manifest on the next read and never freeze into settings.
        if (String((p as Record<string, unknown>)?.pluginId || "").trim()) {
          return null;
        }
        const id = String(p?.id || "").trim();
        const baseUrl = String(p?.baseUrl || "").trim().replace(/\/$/, "");
        if (!id || !baseUrl) {
          return null;
        }
        const name = String(p?.name || "").trim();
        const apiKey = String(p?.apiKey || "");
        const statusUrl = String(p?.statusUrl || "")
          .trim()
          .replace(/\/$/, "");
        const row: {
          id: string;
          name?: string;
          baseUrl: string;
          apiKey?: string;
          statusUrl?: string;
          promptCache?: boolean;
          protocol?: "openai-compatible" | "anthropic";
          auth?: ProviderAuthDeclaration;
        } = { id, baseUrl };
        if (name) {
          row.name = name;
        }
        if (apiKey) {
          row.apiKey = apiKey;
        }
        if (statusUrl && statusUrl !== baseUrl) {
          row.statusUrl = statusUrl;
        }
        if (typeof p?.promptCache === "boolean") {
          row.promptCache = p.promptCache;
        }
        const rawProtocol = String(
          (p as Record<string, unknown>)?.protocol || ""
        );
        if (
          rawProtocol === "openai-compatible" ||
          rawProtocol === "anthropic"
        ) {
          row.protocol = rawProtocol;
        }
        // A legacy `auth.kind: "keycloak-cli"` block lives in user settings
        // (old corporate installs) — keep it across saves so the row keeps
        // its declaration (docs/plugins.md → «Мост старой дистрибуции»).
        // Inherited plugin `command` auth is never persisted: it re-derives
        // from the plugin manifest on every read (absolute script paths in a
        // settings row would go stale).
        const legacyAuth = parseProviderAuthDeclaration(
          (p as Record<string, unknown>)?.auth
        );
        if (legacyAuth?.kind === "keycloak-cli") {
          row.auth = legacyAuth;
        }
        return row;
      })
      .filter(
        (
          p
        ): p is {
          id: string;
          name?: string;
          baseUrl: string;
          apiKey?: string;
          statusUrl?: string;
          promptCache?: boolean;
          protocol?: "openai-compatible" | "anthropic";
          auth?: ProviderAuthDeclaration;
        } => Boolean(p)
      );

    // Plugin-only lists are valid (the plugin re-provides its rows on read);
    // warn only when the user deleted every provider themselves.
    const hadPluginProviderRows = (
      Array.isArray(raw.providers) ? raw.providers : []
    ).some((p) => String((p as Record<string, unknown>)?.pluginId || "").trim());
    if (!providers.length && !hadPluginProviderRows) {
      const error = "At least one provider with an id and base URL is required.";
      void vscode.window.showWarningMessage(error);
      this.postSettingsSaveResult(false, error);
      return;
    }

    const providerIds = new Set(providers.map((p) => p.id));
    // Plugin provider rows never freeze into settings (they re-merge from the
    // manifest), but model overrides reference them — such a row must keep its
    // provider id or `mergePluginModelContributions` drops it as a stale copy
    // with the wrong provider (FR-MOD-01).
    const pluginProviderIds = new Set(
      (Array.isArray(raw.providers) ? raw.providers : [])
        .map((p) =>
          String((p as Record<string, unknown>)?.pluginId || "").trim()
            ? String(p?.id || "").trim()
            : ""
        )
        .filter(Boolean)
    );
    const primaryId =
      providers.find((p) => p.id === "default")?.id || providers[0]?.id || "";

    const models = (Array.isArray(raw.models) ? raw.models : [])
      .map((m) => {
        if (String((m as Record<string, unknown>)?.pluginId || "").trim()) {
          return null; // plugin-contributed model — never persisted
        }
        const id = String(m?.id || "").trim();
        if (!id) {
          return null;
        }
        const label = String(m?.label || "").trim();
        let providerId = String(m?.providerId || "").trim();
        if (
          !providerId ||
          (!providerIds.has(providerId) && !pluginProviderIds.has(providerId))
        ) {
          providerId = primaryId;
        }
        const limits = readModelTokenLimits(m);
        const contextWindow = limits.contextWindow;
        const maxOutputTokens = limits.maxOutputTokens;
        const row: {
          id: string;
          label?: string;
          providerId?: string;
          apiModelId?: string;
          contextWindow?: number;
          maxOutputTokens?: number;
          enabled?: boolean;
          favorite?: boolean;
          supportsVision?: boolean;
          reasoningEffort?: string;
          requestOptions?: Record<string, unknown>;
        } = {
          id,
          providerId,
        };
        const apiModelId = String(
          (m as Record<string, unknown>)?.apiModelId || ""
        ).trim();
        if (apiModelId && apiModelId !== id) {
          row.apiModelId = apiModelId;
        }
        if (label) {
          row.label = label;
        }
        if (contextWindow) {
          row.contextWindow = contextWindow;
        }
        if (maxOutputTokens) {
          row.maxOutputTokens = maxOutputTokens;
        }
        if (m?.enabled === false) {
          row.enabled = false;
        }
        if (m?.favorite === true) {
          row.favorite = true;
        }
        if (m?.supportsVision === true) {
          row.supportsVision = true;
        } else if (m?.supportsVision === false) {
          row.supportsVision = false;
        }
        const reasoningEffort = normalizeReasoningEffort(m?.reasoningEffort);
        if (reasoningEffort) {
          row.reasoningEffort = reasoningEffort;
        }
        const requestOptions = normalizeModelRequestOptions(m?.requestOptions);
        if (requestOptions) {
          row.requestOptions = requestOptions;
        }
        return row;
      })
      .filter(
        (
          m
        ): m is {
          id: string;
          label?: string;
          providerId?: string;
          apiModelId?: string;
          contextWindow?: number;
          maxOutputTokens?: number;
          enabled?: boolean;
          favorite?: boolean;
          supportsVision?: boolean;
          reasoningEffort?: string;
          requestOptions?: Record<string, unknown>;
        } => Boolean(m)
      );

    const enabledModels = models.filter((m) => m.enabled !== false);
    const resolvedDefault = enabledModels[0]?.id || models[0]?.id || "";

    const clamp = (value: unknown, min: number, max: number, fallback: number) => {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n)) {
        return fallback;
      }
      return Math.min(max, Math.max(min, Math.floor(n)));
    };

    const primary =
      providers.find((p) => p.id === primaryId) || providers[0];

    const cfg = vscode.workspace.getConfiguration("agentPanel");
    const target = vscode.ConfigurationTarget.Global;
    const prevLanguage =
      cfg.get<"auto" | "en" | "ru">("language") === "ru"
        ? "ru"
        : cfg.get<"auto" | "en" | "ru">("language") === "en"
          ? "en"
          : "auto";
    const nextLanguage =
      raw.language === "ru" ? "ru" : raw.language === "en" ? "en" : "auto";
    const languageChanged = prevLanguage !== nextLanguage;

    await cfg.update("providers", providers, target);
    await cfg.update("models", models, target);
    await cfg.update("defaultModel", resolvedDefault, target);
    await cfg.update("language", nextLanguage, target);
    await cfg.update("fontSize", clampUiFontSize(raw.fontSize), target);
    await cfg.update(
      "chatMaxWidth",
      clampChatMaxWidth(raw.chatMaxWidth),
      target
    );
    await cfg.update(
      "appearance.theme",
      normalizeAppearanceTheme(raw.appearanceTheme),
      target
    );
    await cfg.update(
      "appearance.brightness",
      normalizeAppearanceBrightness(raw.appearanceBrightness),
      target
    );
    await cfg.update(
      "appearance.backdrop",
      normalizeAppearanceBackdrop(raw.appearanceBackdrop),
      target
    );
    await cfg.update(
      "defaultContextWindow",
      clamp(raw.defaultContextWindow, 1024, 2_000_000, 128_000),
      target
    );
    // Legacy mirrors — чтобы старые настройки/скрипты не ломались
    await cfg.update("baseUrl", primary?.baseUrl || "", target);
    await cfg.update("apiKey", primary?.apiKey || "", target);
    await cfg.update(
      "rejectUnauthorized",
      Boolean(raw.rejectUnauthorized),
      target
    );
    const systemPromptRaw = String(raw.systemPrompt || "").trim();
    await cfg.update(
      "systemPrompt",
      isBuiltinSystemPrompt(systemPromptRaw) ? "" : systemPromptRaw,
      target
    );
    await cfg.update(
      "soundNotifications.enabled",
      raw.soundNotificationsEnabled !== false,
      target
    );
    if (raw.soundNotificationsPrefs !== undefined) {
      await this.context.workspaceState.update(
        SOUND_PREFS_WORKSPACE_KEY,
        sanitizeSoundPrefs(raw.soundNotificationsPrefs)
      );
    }
    await cfg.update(
      "subagents.enabled",
      raw.subagentsEnabled !== false,
      target
    );
    if (raw.subagentsMaxConcurrent !== undefined) {
      await cfg.update(
        "subagents.maxConcurrent",
        clamp(
          raw.subagentsMaxConcurrent,
          1,
          16,
          getConfig().subagents.maxConcurrent
        ),
        target
      );
    }
    if (raw.subagentsTimeoutMs !== undefined) {
      await cfg.update(
        "subagents.timeoutMs",
        clamp(
          raw.subagentsTimeoutMs,
          0,
          3_600_000,
          getConfig().subagents.timeoutMs
        ),
        target
      );
    }
    if (raw.subagentsMaxResultChars !== undefined) {
      await cfg.update(
        "subagents.maxResultChars",
        clamp(
          raw.subagentsMaxResultChars,
          1_000,
          200_000,
          getConfig().subagents.maxResultChars
        ),
        target
      );
    }
    if (raw.subagentsMaxDepth !== undefined) {
      await cfg.update(
        "subagents.maxDepth",
        clamp(raw.subagentsMaxDepth, 1, 2, getConfig().subagents.maxDepth),
        target
      );
    }
    await cfg.update(
      "parallelToolCalls.enabled",
      raw.parallelToolCallsEnabled !== false,
      target
    );
    await cfg.update(
      "autoCompact.enabled",
      raw.autoCompactEnabled !== false,
      target
    );
    await cfg.update(
      "promptSuggestions.enabled",
      raw.promptSuggestionsEnabled !== false,
      target
    );
    await cfg.update(
      "tools.autoApprove",
      raw.toolsAutoApprove !== false,
      target
    );
    const approvalGroups = [
      "reads",
      "web",
      "edits",
      "commands",
      "mcp",
      "subagents",
      "plan",
    ] as const;
    const approvals: Record<string, boolean> = {};
    const approvalsRaw =
      raw.toolsApprovals && typeof raw.toolsApprovals === "object"
        ? raw.toolsApprovals
        : {};
    for (const group of approvalGroups) {
      const value = approvalsRaw[group];
      if (typeof value === "boolean") {
        approvals[group] = value;
      }
    }
    await cfg.update("tools.approvals", approvals, target);
    await cfg.update(
      "turnContext.followUps",
      raw.turnContextFollowUps === "slim" || raw.turnContextFollowUps === "none"
        ? raw.turnContextFollowUps
        : "full",
      target
    );
    await cfg.update(
      "checkpoints.enabled",
      raw.checkpointsEnabled !== false,
      target
    );
    if (typeof raw.worktreeEnabled === "boolean") {
      await cfg.update("worktree.enabled", raw.worktreeEnabled, target);
    }
    if (raw.worktreeDirectory !== undefined) {
      await cfg.update(
        "worktree.directory",
        String(raw.worktreeDirectory || "").trim(),
        target
      );
    }
    if (raw.worktreeBaseBranch !== undefined) {
      await cfg.update(
        "worktree.baseBranch",
        String(raw.worktreeBaseBranch || "").trim(),
        target
      );
    }
    if (raw.worktreeBranchPrefix !== undefined) {
      await cfg.update(
        "worktree.branchPrefix",
        String(raw.worktreeBranchPrefix || "").trim() || "harbor/",
        target
      );
    }
    await cfg.update("skills.enabled", raw.skillsEnabled !== false, target);
    await cfg.update(
      "skills.workspaceEnabled",
      raw.skillsWorkspaceEnabled !== false,
      target
    );
    await cfg.update(
      "skills.globalEnabled",
      raw.skillsGlobalEnabled !== false,
      target
    );
    const skillsExtra = Array.isArray(raw.skillsExtraDirectories)
      ? raw.skillsExtraDirectories
          .map((p) => String(p || "").trim())
          .filter(Boolean)
          .filter((p, i, all) => all.indexOf(p) === i)
      : getConfig().skills.extraDirectories;
    await cfg.update("skills.extraDirectories", skillsExtra, target);
    const skillsDisabledExtra = Array.isArray(raw.skillsDisabledExtraDirectories)
      ? raw.skillsDisabledExtraDirectories
          .map((p) => String(p || "").trim())
          .filter(Boolean)
          .filter((p, i, all) => all.indexOf(p) === i)
      : getConfig().skills.disabledExtraDirectories;
    await cfg.update(
      "skills.disabledExtraDirectories",
      skillsDisabledExtra,
      target
    );
    const skillsDisabled = Array.isArray(raw.skillsDisabled)
      ? raw.skillsDisabled
          .map((n) => String(n || "").trim())
          .filter(Boolean)
          .filter((n, i, all) => all.indexOf(n) === i)
      : getConfig().skills.disabled;
    await cfg.update("skills.disabled", skillsDisabled, target);
    await cfg.update(
      "selectionHints.enabled",
      raw.selectionHintsEnabled !== false,
      target
    );

    await this.saveCommitMessageSettings(raw);
    await this.saveVisionRoutingSettings(raw);

    const figmaEnabled = raw.figmaEnabled === true;
    await cfg.update("figma.enabled", figmaEnabled, target);
    const mcp = getMcpManager();
    if (mcp) {
      await mcp.setEnabled(figmaEnabled);
    }

    await this.writeModes(raw.modes);

    if (
      !enabledModels.some((m) => m.id === this.selectedModel)
    ) {
      this.selectedModel = resolvedDefault;
      this.saveSession();
    }

    this.postModels();
    this.postModes();
    this.postSettings();
    this.postUiFontSize();
    this.postUiChatMaxWidth();
    this.providerConnStatuses.clear();
    this.ensureProviderProbe(this.selectedModel, true);

    this.postSoundPrefs();
    this.postSettingsSaveResult(true);

    if (languageChanged) {
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  private async saveCommitMessageSettings(
    raw: SettingsPayload
  ): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("agentPanel");
    const scope =
      raw.commitMessageScope === "workspace" ? "workspace" : "global";
    const target =
      scope === "workspace"
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    const promptRaw = String(raw.commitMessagePrompt || "").trim();
    const prompt = isBuiltinCommitMessagePrompt(promptRaw) ? "" : promptRaw;
    const language =
      raw.commitMessageLanguage === "ru"
        ? "ru"
        : raw.commitMessageLanguage === "en"
          ? "en"
          : "auto";
    const modelIds = Array.isArray(raw.commitMessageModelIds)
      ? raw.commitMessageModelIds
          .map((v) => String(v || "").trim())
          .filter(Boolean)
          .filter((id, i, all) => all.indexOf(id) === i)
      : [];

    if (scope === "global") {
      // Сбросить workspace-override, чтобы снова действовали глобальные значения.
      for (const key of [
        "commitMessage.prompt",
        "commitMessage.language",
        "commitMessage.modelIds",
        "commitMessage.modelId",
      ]) {
        await cfg.update(key, undefined, vscode.ConfigurationTarget.Workspace);
      }
    }

    await cfg.update("commitMessage.prompt", prompt, target);
    await cfg.update("commitMessage.language", language, target);
    await cfg.update("commitMessage.modelIds", modelIds, target);
    // Clear legacy single-model setting.
    await cfg.update("commitMessage.modelId", undefined, target);
  }

  private async saveVisionRoutingSettings(
    raw: SettingsPayload
  ): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("agentPanel");
    const modelIds = Array.isArray(raw.visionRoutingPreferredModelIds)
      ? raw.visionRoutingPreferredModelIds
          .map((v) => String(v || "").trim())
          .filter(Boolean)
          .filter((id, i, all) => all.indexOf(id) === i)
      : [];
    await cfg.update(
      "visionRouting.preferredModelIds",
      modelIds,
      vscode.ConfigurationTarget.Global
    );
    // Clear deprecated single-model setting.
    await cfg.update(
      "visionRouting.preferredModelId",
      undefined,
      vscode.ConfigurationTarget.Global
    );
  }

  private async saveModes(raw: SettingsPayload["modes"]): Promise<void> {
    await this.writeModes(raw);
    this.postModes();
  }

  private async writeModes(raw: SettingsPayload["modes"]): Promise<void> {
    const target = vscode.ConfigurationTarget.Global;
    const cfg = vscode.workspace.getConfiguration("agentPanel");
    const modes = parseCustomModes(raw)
      .map((m) => {
        const id = String(m.id || "").trim();
        const label = String(m.label || "").trim();
        if (!id || !label) {
          return null;
        }
        const row: AgentModeDef = {
          id,
          label,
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
      })
      .filter((m): m is AgentModeDef => Boolean(m));
    await cfg.update("modes", modes, target);
  }

  private postModes(): void {
    const payload = {
      type: "modesUpdated" as const,
      modes: this.serializeModesForUi(),
    };
    this.postChat(payload);
    this.settingsPanel?.webview.postMessage(payload);
  }

  private async postInit(): Promise<void> {
    if (!this.store) {
      await this.storeLoad;
    }
    if (!this.store) {
      return;
    }
    const config = getConfig();
    const models = getEnabledModels();
    if (!this.selectedModel || !models.some((m) => m.id === this.selectedModel)) {
      this.selectedModel =
        models.find((m) => m.id === config.defaultModel)?.id ??
        models[0]?.id ??
        "";
    }

    // Settings / legacy agents screen — sidebar always opens on chat.
    if (this.store.screen === "settings" || this.store.screen === "agents") {
      this.setScreen("chat");
      this.saveStore();
    }

    const activeAgent = this.store.agents.find(
      (a) => a.id === this.store.activeAgentId
    );
    const agentName = activeAgent
      ? getAgentDisplayName(activeAgent, getActiveChat(this.store))
      : "Agent";
    this.postChat({
      type: "init",
      models,
      selectedModel: this.selectedModel,
      selectedMode: this.selectedMode,
      selectedTddMode: this.selectedTddMode,
      selectedReasoningEffort:
        this.resolveReasoningEffortForModel(this.selectedModel) || "",
      uiMessages: await this.enrichUiMessages(this.uiMessages),
      busy: this.isChatRunning(this.store.activeChatId),
      runStartedAt: this.chatRunStartedAtMs(this.store.activeChatId),
      canRegenerate: this.canRegenerate(),
      screen: this.store.screen,
      agentId: this.store.activeAgentId || "",
      agentName,
      chatTitle: agentName,
      workspaceName: this.workspaceDisplayName(),
      contextUsed: this.contextTokens,
      contextMax: getContextWindow(this.selectedModel),
      contextBreakdown:
        this.chatContextBreakdown(this.store.activeChatId),
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalCacheReadTokens: this.totalCacheReadTokens,
      totalCacheWriteTokens: this.totalCacheWriteTokens,
      lastPromptTokens: this.activeLastRequestUsage().promptTokens,
      lastCacheReadTokens: this.activeLastRequestUsage().cacheReadTokens,
      chatId: this.store.activeChatId || "",
      scrollTop: getActiveChat(this.store)?.scrollTop,
      status: this.chatStatusState.get(this.store.activeChatId || "") || null,
      gitBranch: await this.workspaceGitBranch(),
      gitAvailable: await this.workspaceGitAvailable(),
      worktree: chatWorktreeView(getActiveChat(this.store)),
      modes: this.serializeModesForUi(),
      soundNotificationsPrefs: { ...this.getSoundPrefs() },
      fontSize: config.fontSize,
      chatMaxWidth: config.chatMaxWidth,
      appearanceTheme: config.appearance.theme,
      appearanceBrightness: config.appearance.brightness,
      appearanceBackdrop: config.appearance.backdrop,
      fullscreen: Boolean(this.fullscreenPanel),
    });

    this.postAgentsList();
    if (this.store.screen === "archive") {
      this.postArchiveList();
      this.postChat({ type: "showArchive" });
    } else {
      await this.postChatScreen();
    }
    // После reload webview (focus панели) — доставить отложенную вставку.
    if (
      this.pendingComposerInsert ||
      this.pendingComposerSelection ||
      this.pendingComposerMentions.length
    ) {
      setTimeout(() => this.flushPendingComposerInsert(), 80);
    }
  }

  private getHtml(
    webview: vscode.Webview,
    surface: "panel" | "settings" = "panel"
  ): string {
    const lang = resolveUiLanguage(getConfig().language);
    const fontSize = getConfig().fontSize;
    const version =
      vscode.extensions.getExtension("local.vscode-agent-panel")?.packageJSON
        ?.version ?? "0";
    const bust = `${version}-${Date.now()}`;
    const cssUri = webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "panel.css"))
      .with({ query: `v=${bust}` });
    const jsUri = webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "panel.js"))
      .with({ query: `v=${bust}` });
    const markedUri = webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "marked.js"))
      .with({ query: `v=${bust}` });
    const materialIconsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        "media",
        "fonts",
        "MaterialSymbolsOutlined-24-400.ttf"
      )
    );
    const jetbrainsMonoUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        "media",
        "fonts",
        "JetBrainsMono-Regular.ttf"
      )
    );
    const nonce = getNonce();
    const pageTitle =
      surface === "settings"
        ? lang === "ru"
          ? "Настройки — Harbor Agents"
          : "Settings — Harbor Agents"
        : "Harbor Agents";

    return `<!DOCTYPE html>
<html lang="${lang}" data-surface="${surface}" style="scrollbar-color: unset; scrollbar-width: unset">
<head>
  <meta charset="UTF-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data: blob:; script-src 'nonce-${nonce}';"
  />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${cssUri}" />
  <style nonce="${nonce}">
    @font-face {
      font-family: "Material Symbols Outlined";
      font-style: normal;
      font-weight: 400;
      font-display: block;
      src: url("${materialIconsUri}") format("truetype");
    }
    @font-face {
      font-family: "JetBrains Mono";
      font-style: normal;
      font-weight: 400;
      font-display: swap;
      src: url("${jetbrainsMonoUri}") format("truetype");
    }
    :root { --harbor-font-size: ${fontSize}px; }
  </style>
  <title>${pageTitle}</title>
</head>
<body>
  <div id="workspaceShell" class="workspace-shell">
  <div id="agentsRailBackdrop" class="agents-rail-backdrop" hidden></div>
  <section id="agentsScreen" class="screen agents-rail" hidden>
    <div class="agents-top">
      <div class="agents-title">Agents</div>
      <button type="button" class="icon-btn" id="openArchiveBtn" title="Archive" aria-label="Archive">
        <span class="material-symbols-outlined" aria-hidden="true">inventory_2</span>
      </button>
      <button type="button" class="icon-btn" id="newAgentBtn" title="New Agent" aria-label="New Agent">
        <span class="material-symbols-outlined" aria-hidden="true">add</span>
      </button>
    </div>
    <div id="agentsList" class="agents-list"></div>
  </section>

  <section id="chatScreen" class="screen chat-screen" hidden>
    <div class="chat-top">
      <button type="button" class="icon-btn" id="toggleAgentsRailBtn" title="Agents" aria-label="Agents" aria-pressed="false">
        <span class="material-symbols-outlined" aria-hidden="true">menu_open</span>
      </button>
      <div class="chat-top-text">
        <span id="chatWorkspaceIcon" class="material-symbols-outlined chat-workspace-icon" aria-hidden="true" hidden>folder</span>
        <span id="chatWorkspaceName" class="chat-workspace-name" hidden></span>
        <span id="chatWorkspaceSep" class="chat-workspace-sep" aria-hidden="true" hidden>/</span>
        <div id="chatAgentName" class="chat-agent-name">Agent</div>
        <div id="chatTitle" class="chat-title" hidden></div>
      </div>
    </div>
    <div id="chatBranches" class="chat-branches" hidden role="tablist" aria-label="Conversation branches"></div>
    <div id="chatSearchPanel" class="chat-search-panel" hidden>
      <div class="chat-search-bar">
        <input
          id="chatSearchInput"
          class="chat-search-input"
          type="search"
          placeholder="Search"
          autocomplete="off"
          spellcheck="false"
          aria-label="Search chat"
        />
        <button type="button" class="icon-btn" id="closeChatSearchBtn" title="Close search" aria-label="Close search">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
    </div>
    <div id="chatSearchResults" class="chat-search-results" role="listbox" aria-label="Search results" hidden></div>
    <div id="messages"></div>
    <div class="composer-wrap" id="composerWrap">
      <div id="composerPlanActions" class="composer-plan-actions" hidden></div>
      <div id="composerScmActions" class="composer-scm-actions" hidden></div>
      <div id="mentionMenu" class="mention-menu" role="listbox" hidden></div>
      <div id="messageQueue" class="message-queue" hidden role="list" aria-label="Queued messages"></div>
      <div class="chat-git-branch-row" id="chatGitBranch" hidden title="">
        <span class="chat-git-branch">
          <span class="material-symbols-outlined" aria-hidden="true">account_tree</span>
          <span class="chat-git-branch-name" id="chatGitBranchName"></span>
        </span>
      </div>
      <div class="composer" id="composer" data-mode="agent">
        <div id="selectionPreview" class="selection-preview" hidden></div>
        <div id="attachPreview" class="attach-preview" hidden></div>
        <div class="composer-input-row">
          <textarea id="prompt" placeholder="Task for the agent... (@ for file)" rows="3"></textarea>
        </div>
        <div class="composer-footer">
          <div class="composer-footer-left">
            <div class="composer-plus" id="composerPlus">
              <button type="button" class="icon-btn" id="composerPlusBtn" title="Add" aria-label="Add" aria-haspopup="menu" aria-expanded="false">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>
              </button>
              <div class="composer-plus-menu" id="composerPlusMenu" role="menu" hidden>
                <button type="button" class="composer-plus-item" data-action="file" role="menuitem">
                  <span class="material-symbols-outlined" aria-hidden="true">attach_file</span>
                  <span>File</span>
                </button>
              </div>
            </div>
            <div class="model-picker mode-picker" id="modePicker" data-mode="agent">
              <button type="button" class="model-trigger" id="modeTrigger" aria-haspopup="listbox" aria-expanded="false" title="Mode">
                <span class="model-label" id="modeLabel">Agent</span>
                <span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span>
              </button>
              <div class="model-menu" id="modeMenu" role="listbox" hidden></div>
            </div>
          </div>
          <div class="composer-footer-right">
            <div class="model-picker" id="modelPicker">
              <button type="button" class="model-trigger" id="modelTrigger" aria-haspopup="listbox" aria-expanded="false" title="Model">
                <span class="material-symbols-outlined model-icon-compact" aria-hidden="true">smart_toy</span>
                <span class="model-label" id="modelLabel">Model</span>
                <span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span>
              </button>
              <div class="model-menu" id="modelMenu" role="listbox" hidden></div>
            </div>
            <div class="model-picker reason-picker" id="reasonPicker" hidden>
              <button type="button" class="model-trigger" id="reasonTrigger" aria-haspopup="listbox" aria-expanded="false" title="Intelligence">
                <span class="material-symbols-outlined reason-icon" aria-hidden="true">neurology</span>
                <span class="model-label" id="reasonLabel">Medium</span>
                <span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span>
              </button>
              <div class="model-menu" id="reasonMenu" role="listbox" hidden></div>
            </div>
            <button class="primary" id="sendBtn" title="Send" aria-label="Send" data-mode="send">
              <span class="material-symbols-outlined icon-send" aria-hidden="true">arrow_upward</span>
              <span class="material-symbols-outlined icon-queue" aria-hidden="true">schedule</span>
              <span class="material-symbols-outlined icon-stop" aria-hidden="true">stop</span>
            </button>
          </div>
        </div>
        <div id="composerDropHint" class="composer-drop-hint" hidden>
          <span class="composer-drop-hint-text">Drop file to attach</span>
        </div>
        <button type="button" class="context-meter" id="contextRing" aria-label="Context usage">
          <svg class="context-ring" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
            <circle class="context-ring-track" cx="12" cy="12" r="9" fill="none" stroke="#8a8a8a" stroke-width="3.5"/>
            <circle class="context-ring-value" cx="12" cy="12" r="9" fill="none" stroke="#3794ff" stroke-width="3.5"
              stroke-linecap="round" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 12 12)"/>
          </svg>
        </button>
      </div>
    </div>
  </section>
  </div>

  <section id="archiveScreen" class="screen" hidden>
    <div class="agents-top">
      <button type="button" class="icon-btn" id="backFromArchiveBtn" title="К списку агентов" aria-label="К списку агентов">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
      </button>
      <div class="agents-title">Архив</div>
      <button type="button" class="text-btn archive-delete-all" id="deleteAllArchiveBtn" hidden>
        Удалить все
      </button>
    </div>
    <div id="archiveList" class="agents-list"></div>
  </section>


  <section id="gitScreen" class="screen git-screen" hidden>
    <div class="git-top">
      <button type="button" class="icon-btn" id="gitBackBtn" title="Back to chat" aria-label="Back to chat">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
      </button>
      <div class="agents-title" id="gitScreenTitle">Git</div>
      <button type="button" class="icon-btn" id="gitRefreshBtn" title="Refresh" aria-label="Refresh">
        <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
      </button>
    </div>
    <div class="git-toolbar">
      <span class="git-current-branch" id="gitCurrentBranch" title="Current branch"></span>
      <div class="git-tabs" role="tablist">
        <button type="button" class="git-tab is-active" data-git-tab="graph" role="tab">Graph</button>
        <button type="button" class="git-tab" data-git-tab="files" role="tab">Files</button>
        <button type="button" class="git-tab" data-git-tab="branches" role="tab">Branches</button>
      </div>
      <div class="git-remote-actions">
        <button type="button" class="text-btn git-tool-btn" id="gitFetchBtn">Fetch</button>
        <button type="button" class="text-btn git-tool-btn" id="gitPullBtn">Pull</button>
        <button type="button" class="text-btn git-tool-btn" id="gitPushBtn">Push</button>
        <label class="git-upstream-toggle" title="Set upstream on push">
          <input type="checkbox" id="gitPushSetUpstream" />
          <span>-u</span>
        </label>
      </div>
    </div>
    <div id="gitStatusLine" class="git-status-line" hidden></div>
    <div id="gitPaneGraph" class="git-pane git-pane-graph">
      <div id="gitGraphList" class="git-graph-list"></div>
      <div id="gitDiffPanel" class="git-diff-panel" hidden>
        <div class="git-diff-head">
          <span class="git-diff-title" id="gitDiffTitle"></span>
          <span class="git-diff-actions">
            <select id="gitResetMode" class="settings-input git-reset-mode" title="Reset mode">
              <option value="soft">soft</option>
              <option value="mixed">mixed</option>
              <option value="hard">hard</option>
            </select>
            <button type="button" class="text-btn git-tool-btn" id="gitResetBtn">Reset</button>
            <button type="button" class="text-btn git-tool-btn" id="gitCherryPickFromDiffBtn">Cherry-pick</button>
            <button type="button" class="icon-btn" id="gitDiffCloseBtn" title="Close" aria-label="Close">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </span>
        </div>
        <pre id="gitDiffBody" class="git-diff-body"></pre>
      </div>
    </div>
    <div id="gitPaneFiles" class="git-pane git-pane-files" hidden>
      <div class="git-files-toolbar">
        <button type="button" class="text-btn git-tool-btn" id="gitStageAllBtn">Stage all</button>
        <button type="button" class="text-btn git-tool-btn" id="gitUnstageAllBtn">Unstage all</button>
      </div>
      <div id="gitFilesTree" class="git-files-tree"></div>
      <div class="git-commit-box">
        <textarea id="gitCommitMessage" class="git-commit-input" rows="2" placeholder="Commit message"></textarea>
        <button type="button" class="text-btn git-commit-btn" id="gitCommitBtn">Commit</button>
      </div>
    </div>
    <div id="gitPaneBranches" class="git-pane git-pane-branches" hidden>
      <div class="git-branch-create">
        <input id="gitNewBranchName" class="settings-input git-branch-input" type="text" placeholder="New branch name" />
        <button type="button" class="text-btn git-tool-btn" id="gitCreateBranchBtn">Create</button>
      </div>
      <div id="gitBranchList" class="git-branch-list"></div>
      <div class="git-branch-ops">
        <div class="git-branch-op-row">
          <input id="gitMergeInput" class="settings-input git-branch-input" type="text" placeholder="Branch to merge" />
          <button type="button" class="text-btn git-tool-btn" id="gitMergeBtn">Merge</button>
        </div>
        <div class="git-branch-op-row">
          <input id="gitRebaseInput" class="settings-input git-branch-input" type="text" placeholder="Rebase onto" />
          <button type="button" class="text-btn git-tool-btn" id="gitRebaseBtn">Rebase</button>
        </div>
        <div class="git-branch-op-row">
          <input id="gitCherryPickInput" class="settings-input git-branch-input" type="text" placeholder="Commit hash" />
          <button type="button" class="text-btn git-tool-btn" id="gitCherryPickBtn">Cherry-pick</button>
        </div>
      </div>
    </div>
  </section>
  <div id="gitConfirmModal" class="settings-modal" hidden>
    <div class="settings-modal-backdrop" data-git-confirm-dismiss="1"></div>
    <div class="settings-modal-card git-confirm-card" role="dialog" aria-modal="true">
      <div class="settings-modal-head">
        <h3 class="settings-modal-title" id="gitConfirmTitle">Confirm</h3>
      </div>
      <div class="settings-modal-body">
        <p class="settings-section-note" id="gitConfirmText"></p>
      </div>
      <div class="settings-modal-foot">
        <button type="button" class="text-btn" id="gitConfirmCancelBtn">Cancel</button>
        <button type="button" class="text-btn settings-modal-done" id="gitConfirmOkBtn">OK</button>
      </div>
    </div>
  </div>

  <section id="settingsScreen" class="screen" hidden>
    <div id="settingsSaveStatus" class="settings-save-status" hidden>Saved</div>
    <div class="settings-layout">
      <nav class="settings-nav" id="settingsNav" aria-label="Settings categories">
        <button type="button" class="settings-nav-item is-active" data-settings-cat="models">
          <span class="material-symbols-outlined" aria-hidden="true">dns</span>
          <span class="settings-nav-label" data-i18n-nav="modelsProviders">Models &amp; providers</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="vision">
          <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
          <span class="settings-nav-label" data-i18n-nav="visionRoutingTitle">Images (vision)</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="modes">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span class="settings-nav-label" data-i18n-nav="modes">Modes</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="language">
          <span class="material-symbols-outlined" aria-hidden="true">language</span>
          <span class="settings-nav-label" data-i18n-nav="languageSection">Language</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="appearance">
          <span class="material-symbols-outlined" aria-hidden="true">format_size</span>
          <span class="settings-nav-label" data-i18n-nav="appearanceSection">Appearance</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="commit">
          <span class="material-symbols-outlined" aria-hidden="true">commit</span>
          <span class="settings-nav-label" data-i18n-nav="commitMessages">Commit messages</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="mcp">
          <span class="material-symbols-outlined" aria-hidden="true">electrical_services</span>
          <span class="settings-nav-label" data-i18n-nav="mcpServers">MCP Servers</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="skills">
          <span class="material-symbols-outlined" aria-hidden="true">bolt</span>
          <span class="settings-nav-label" data-i18n-nav="skillsSection">Skills</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="plugins">
          <span class="material-symbols-outlined" aria-hidden="true">extension</span>
          <span class="settings-nav-label" data-i18n-nav="pluginsSection">Plugins</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="agent">
          <span class="material-symbols-outlined" aria-hidden="true">psychology</span>
          <span class="settings-nav-label" data-i18n-nav="agentBehavior">Agent behavior</span>
        </button>
        <button type="button" class="settings-nav-item" data-settings-cat="advanced">
          <span class="material-symbols-outlined" aria-hidden="true">construction</span>
          <span class="settings-nav-label" data-i18n-nav="advancedSettings">Advanced</span>
        </button>
      </nav>
      <div class="settings-body" id="settingsBody">
        <section class="settings-panel" data-settings-panel="models">
          <h3 class="settings-section-title" id="settingsModelsProvidersTitle">Models &amp; providers</h3>
          <p class="settings-section-note" id="settingsProvidersNote">Base URL and API key for each OpenAI-compatible API. Select a provider to see its models.</p>
          <div id="settingsProvidersModelsList" class="settings-catalog">
            <div class="settings-catalog-col">
              <div class="settings-catalog-providers" id="settingsProvidersPane"></div>
              <div class="settings-catalog-foot">
                <button type="button" class="text-btn settings-add-model" id="addProviderBtn">+ Provider</button>
              </div>
            </div>
            <div class="settings-catalog-col">
              <div class="settings-catalog-models" id="settingsModelsPane"></div>
              <div class="settings-catalog-foot">
                <button type="button" class="text-btn settings-add-model" id="addModelBtn">+ Model</button>
              </div>
            </div>
          </div>
          <div id="settingsModelsHint" class="settings-hint" hidden></div>
          <div id="settingsProvidersHint" class="settings-hint" hidden></div>
        </section>

        <section class="settings-panel" data-settings-panel="vision" hidden>
          <h3 class="settings-section-title" id="settingsVisionRoutingTitle">Images (vision)</h3>
          <p class="settings-section-note" id="settingsVisionRoutingNote">Preferred models that describe screenshots when the chat model is text-only or weak at vision (flash / mini). First enabled match wins.</p>
          <div class="settings-field">
            <span class="settings-label" id="settingsVisionModelsLabel">Preferred vision models</span>
            <div id="settingsVisionModelList" class="settings-fetch-models-list"></div>
          </div>
        </section>

        <section class="settings-panel" data-settings-panel="modes" hidden>
          <h3 class="settings-section-title" id="settingsModesTitle">Modes</h3>
          <p class="settings-section-note" id="settingsModesNote">Agent, Plan, and Ask are built in and can also be edited. Custom modes can be added and removed.</p>
          <div id="settingsModesList" class="settings-models"></div>
          <button type="button" class="text-btn settings-add-model" id="addModeBtn">+ Mode</button>
        </section>

        <section class="settings-panel" data-settings-panel="language" hidden>
          <h3 class="settings-section-title" id="settingsLanguageTitle">Language</h3>
          <label class="settings-field">
            <span class="settings-label" id="settingsLanguageLabel">Plugin UI language</span>
            <select id="settingsLanguage" class="settings-input">
              <option value="auto">Auto (follow VS Code)</option>
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </label>
        </section>

        <section class="settings-panel" data-settings-panel="appearance" hidden>
          <h3 class="settings-section-title" id="settingsAppearanceTitle">Appearance</h3>
          <p class="settings-section-note" id="settingsAppearanceNote">Panel look: theme, accent brightness, and chat text size.</p>
          <label class="settings-field">
            <span class="settings-label" id="settingsAppearanceThemeLabel">Theme</span>
            <select id="settingsAppearanceTheme" class="settings-input">
              <option value="auto">Follow the IDE theme</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
            <span class="settings-field-hint" id="settingsAppearanceThemeHint">Auto follows the editor theme.</span>
          </label>
          <label class="settings-field">
            <span class="settings-label" id="settingsAppearanceBrightnessLabel">Brightness</span>
            <select id="settingsAppearanceBrightness" class="settings-input">
              <option value="soft">Soft — calm accents</option>
              <option value="mid">Mid — moderate gradient accents</option>
            </select>
            <span class="settings-field-hint" id="settingsAppearanceBrightnessHint">Soft keeps the panel near-monochrome; Mid adds the gradient accents.</span>
          </label>
          <label class="settings-field">
            <span class="settings-label" id="settingsAppearanceBackdropLabel">Backdrop</span>
            <select id="settingsAppearanceBackdrop" class="settings-input">
              <option value="aurora">Aurora — soft glow behind the chat</option>
              <option value="none">Plain — editor background</option>
            </select>
            <span class="settings-field-hint" id="settingsAppearanceBackdropHint">Aurora paints the landing-page style glow and grid behind the conversation.</span>
          </label>
          <label class="settings-field">
            <span class="settings-label" id="settingsFontSizeLabel">Font size</span>
            <div class="settings-font-size-row">
              <input id="settingsFontSize" class="settings-range" type="range" min="11" max="20" step="1" value="13" />
              <span class="settings-font-size-value" id="settingsFontSizeValue">13 px</span>
            </div>
            <span class="settings-field-hint" id="settingsFontSizeHint">Applies to messages and the input field.</span>
          </label>
          <p class="settings-font-preview" id="settingsFontPreview">The agent will reply at this size.</p>
        </section>

        <section class="settings-panel" data-settings-panel="commit" hidden>
          <h3 class="settings-section-title" id="settingsCommitTitle">Commit messages</h3>
          <p class="settings-section-note" id="settingsCommitNote">Generate SCM commit messages from the diff.</p>
          <h4 class="settings-section-title settings-group-title" id="settingsCommitGenerationTitle">Generation</h4>
          <div class="settings-limits-row">
            <label class="settings-field">
              <span class="settings-label" id="settingsCommitLanguageLabel">Language</span>
              <select id="settingsCommitLanguage" class="settings-input">
                <option value="auto">Auto (follow UI language)</option>
                <option value="en">English</option>
                <option value="ru">Русский</option>
              </select>
            </label>
          </div>
          <div class="settings-field">
            <span class="settings-label" id="settingsCommitModelsLabel">Models</span>
            <div id="settingsCommitModelList" class="settings-fetch-models-list"></div>
          </div>
          <div class="settings-prompt-card" id="settingsCommitPromptCard">
            <button type="button" class="settings-prompt-toggle" id="settingsCommitPromptToggle" aria-expanded="false" aria-controls="settingsCommitPromptBody">
              <span class="settings-prompt-toggle-text">
                <span class="settings-prompt-title" id="settingsCommitPromptLabel">Prompt / rule</span>
                <span class="settings-prompt-preview" id="settingsCommitPromptPreview"></span>
              </span>
              <span class="material-symbols-outlined settings-prompt-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div class="settings-prompt-body" id="settingsCommitPromptBody" hidden>
              <textarea id="settingsCommitPrompt" class="settings-input settings-textarea" rows="5" placeholder="Optional. Example: write short English commit messages focused on why."></textarea>
            </div>
          </div>
          <h4 class="settings-section-title settings-group-title" id="settingsCommitStorageTitle">Save location</h4>
          <label class="settings-field">
            <span class="settings-label" id="settingsCommitScopeLabel">Apply to</span>
            <select id="settingsCommitScope" class="settings-input">
              <option value="global">All workspaces</option>
              <option value="workspace">This workspace</option>
            </select>
            <span class="settings-field-hint" id="settingsCommitScopeHint">Where these settings are saved.</span>
          </label>
        </section>

        <section class="settings-panel" data-settings-panel="mcp" hidden>
          <h3 class="settings-section-title" id="settingsMcpTitle">MCP Servers</h3>
          <p class="settings-section-note" id="settingsMcpNote">Manage MCP connections used by Harbor Agents (Figma and more).</p>
          <div class="mcp-body" id="mcpBody">
            <div class="mcp-toolbar">
              <label class="mcp-search">
                <span class="material-symbols-outlined" aria-hidden="true">search</span>
                <input id="mcpSearchInput" type="search" placeholder="Search MCP servers..." autocomplete="off" />
              </label>
              <button type="button" class="icon-btn" id="mcpAddBtn" title="Add MCP server" aria-label="Add MCP server">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>
              </button>
            </div>
            <div class="mcp-presets" id="mcpPresets">
              <span class="mcp-presets-label" id="mcpPresetsLabel">Quick add</span>
              <button type="button" class="text-btn mcp-preset-btn" data-preset="playwright" id="mcpPresetPlaywright">
                <span class="material-symbols-outlined" aria-hidden="true">web</span>
                <span class="mcp-preset-btn-label">Playwright</span>
              </button>
              <button type="button" class="text-btn mcp-preset-btn" data-preset="chrome-devtools" id="mcpPresetChromeDevtools">
                <span class="material-symbols-outlined" aria-hidden="true">bug_report</span>
                <span class="mcp-preset-btn-label">Chrome DevTools</span>
              </button>
              <button type="button" class="text-btn mcp-preset-btn" data-preset="github" id="mcpPresetGithub">
                <span class="material-symbols-outlined" aria-hidden="true">hub</span>
                <span class="mcp-preset-btn-label">GitHub</span>
              </button>
              <button type="button" class="text-btn mcp-preset-btn" data-preset="jira" id="mcpPresetJira">
                <span class="material-symbols-outlined" aria-hidden="true">confirmation_number</span>
                <span class="mcp-preset-btn-label">Jira</span>
              </button>
              <button type="button" class="text-btn mcp-preset-btn" data-preset="confluence" id="mcpPresetConfluence">
                <span class="material-symbols-outlined" aria-hidden="true">menu_book</span>
                <span class="mcp-preset-btn-label">Confluence</span>
              </button>
            </div>
            <p class="mcp-presets-note" id="mcpPresetsNote" hidden></p>
            <div class="mcp-section-head">
              <h3 class="mcp-section-title" id="mcpConfiguredTitle">Configured MCP servers</h3>
              <span class="mcp-section-count" id="mcpConfiguredCount">0</span>
            </div>
            <div id="mcpServersList" class="mcp-servers-list"></div>
            <div id="mcpEmpty" class="mcp-empty" hidden>No MCP servers yet.</div>
          </div>
        </section>

        <section class="settings-panel" data-settings-panel="skills" hidden>
          <h3 class="settings-section-title" id="settingsSkillsTitle">Skills</h3>
          <p class="settings-section-note" id="settingsSkillsNote">
            Skills are SKILL.md packs that load when relevant. Put them in the project or global folders listed below.
          </p>
          <div class="skills-toolbar">
            <button type="button" class="text-btn" id="skillsRefreshBtn">
              <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span id="skillsRefreshLabel">Refresh</span>
            </button>
          </div>
          <div class="skills-section-head">
            <h4 class="skills-section-title" id="skillsFoldersTitle">Where Harbor looks</h4>
          </div>
          <div id="skillsFoldersList" class="skills-folders-list"></div>
          <p class="skills-folders-hint" id="skillsFoldersDisabledHint">A disabled folder is not sent to the model.</p>
        </section>

        <section class="settings-panel" data-settings-panel="plugins" hidden>
          <h3 class="settings-section-title" id="settingsPluginsTitle">Plugins</h3>
          <p class="settings-section-note" id="settingsPluginsNote">
            Plugins extend Harbor with skills, slash commands, rules and MCP servers. Write your own: a folder with harbor-plugin.json plus markdown. Install from a local folder, git repo, tarball or npm package.
          </p>
          <div class="skills-toolbar plugins-toolbar">
            <input type="text" class="plugins-install-input" id="pluginsInstallInput" spellcheck="false" placeholder="Local folder, git URL, .tgz or npm package" />
            <select class="plugins-scope-select" id="pluginsScopeSelect" title="Install scope">
              <option value="global" selected>All workspaces</option>
              <option value="workspace">This workspace</option>
            </select>
            <button type="button" class="text-btn" id="pluginsInstallBtn">
              <span class="material-symbols-outlined" aria-hidden="true">download</span>
              <span id="pluginsInstallLabel">Install</span>
            </button>
            <button type="button" class="text-btn" id="pluginsRefreshBtn">
              <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span id="pluginsRefreshLabel">Refresh</span>
            </button>
          </div>
          <p class="skills-folders-hint plugin-install-status" id="pluginsInstallStatus" hidden></p>
          <div id="pluginsList" class="plugins-list"></div>
          <div id="pluginsEmpty" class="mcp-empty" hidden>No plugins installed.</div>
          <p class="skills-folders-hint" id="pluginsStateHint"></p>
        </section>

        <section class="settings-panel" data-settings-panel="agent" hidden>
          <h3 class="settings-section-title" id="settingsAgentTitle">Agent behavior</h3>
          <div class="settings-prompt-card" id="settingsSystemPromptCard">
            <button type="button" class="settings-prompt-toggle" id="settingsSystemPromptToggle" aria-expanded="false" aria-controls="settingsSystemPromptBody">
              <span class="settings-prompt-toggle-text">
                <span class="settings-prompt-title" id="settingsSystemPromptLabel">System prompt</span>
                <span class="settings-prompt-preview" id="settingsSystemPromptPreview"></span>
              </span>
              <span class="material-symbols-outlined settings-prompt-chevron" aria-hidden="true">expand_more</span>
            </button>
            <div class="settings-prompt-body" id="settingsSystemPromptBody" hidden>
              <textarea id="settingsSystemPrompt" class="settings-input settings-textarea" rows="6"></textarea>
            </div>
          </div>
          <h4 class="settings-section-title settings-group-title" id="settingsExecutionTitle">Execution</h4>
          <div class="settings-card">
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsSubagentsLabel">Parallel agents</span>
                <span class="settings-toggle-hint" id="settingsSubagentsNote">Child agents. In Plan and Ask they only read.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsSubagentsEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
            <div class="settings-model-limits settings-subagent-limits" id="settingsSubagentsLimits">
              <label class="settings-field">
                <span class="settings-label" id="settingsSubagentsMaxConcurrentLabel">Max parallel agents</span>
                <input id="settingsSubagentsMaxConcurrent" class="settings-input" type="number" min="1" max="16" step="1" />
              </label>
              <label class="settings-field">
                <span class="settings-label" id="settingsSubagentsTimeoutLabel">Timeout per agent (ms, 0 = off)</span>
                <input id="settingsSubagentsTimeoutMs" class="settings-input" type="number" min="0" max="3600000" step="1000" />
              </label>
              <label class="settings-field">
                <span class="settings-label" id="settingsSubagentsMaxResultCharsLabel">Result limit (chars)</span>
                <input id="settingsSubagentsMaxResultChars" class="settings-input" type="number" min="1000" max="200000" step="1000" />
              </label>
              <label class="settings-field">
                <span class="settings-label" id="settingsSubagentsMaxDepthLabel">Max nesting depth</span>
                <input id="settingsSubagentsMaxDepth" class="settings-input" type="number" min="1" max="2" step="1" />
              </label>
            </div>
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsParallelToolCallsLabel">Parallel tool calls</span>
                <span class="settings-toggle-hint" id="settingsParallelToolCallsNote">Independent tools from one response run together.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsParallelToolCallsEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsAutoCompactLabel">Auto compact</span>
                <span class="settings-toggle-hint" id="settingsAutoCompactNote">Compress the chat near the model window limit.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsAutoCompactEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsPromptSuggestionsLabel">Prompt suggestions</span>
                <span class="settings-toggle-hint" id="settingsPromptSuggestionsNote">Suggest your next message in the empty composer. Tab accepts.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsPromptSuggestionsEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsToolsAutoApproveLabel">Auto-approve tools</span>
                <span class="settings-toggle-hint" id="settingsToolsAutoApproveNote">No prompt. Off — ask every time.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsToolsAutoApprove" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
            <div id="settingsApprovalsBlock" class="settings-approvals-block">
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalReadsLabel">Reads</span>
                  <span class="settings-toggle-hint" id="settingsApprovalReadsNote">read_files, search_codebase, skills</span>
                </span>
                <select id="settingsApprovalReads" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalReadsInherit"></option>
                  <option value="auto" id="settingsApprovalReadsAuto"></option>
                  <option value="ask" id="settingsApprovalReadsAsk"></option>
                </select>
              </label>
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalWebLabel">Web fetch</span>
                  <span class="settings-toggle-hint" id="settingsApprovalWebNote">fetch_web_content</span>
                </span>
                <select id="settingsApprovalWeb" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalWebInherit"></option>
                  <option value="auto" id="settingsApprovalWebAuto"></option>
                  <option value="ask" id="settingsApprovalWebAsk"></option>
                </select>
              </label>
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalEditsLabel">Edits</span>
                  <span class="settings-toggle-hint" id="settingsApprovalEditsNote">editor, apply_patch</span>
                </span>
                <select id="settingsApprovalEdits" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalEditsInherit"></option>
                  <option value="auto" id="settingsApprovalEditsAuto"></option>
                  <option value="ask" id="settingsApprovalEditsAsk"></option>
                </select>
              </label>
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalCommandsLabel">Commands</span>
                  <span class="settings-toggle-hint" id="settingsApprovalCommandsNote">run_commands (terminal)</span>
                </span>
                <select id="settingsApprovalCommands" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalCommandsInherit"></option>
                  <option value="auto" id="settingsApprovalCommandsAuto"></option>
                  <option value="ask" id="settingsApprovalCommandsAsk"></option>
                </select>
              </label>
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalMcpLabel">MCP tools</span>
                  <span class="settings-toggle-hint" id="settingsApprovalMcpNote">Figma and custom MCP servers</span>
                </span>
                <select id="settingsApprovalMcp" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalMcpInherit"></option>
                  <option value="auto" id="settingsApprovalMcpAuto"></option>
                  <option value="ask" id="settingsApprovalMcpAsk"></option>
                </select>
              </label>
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalSubagentsLabel">Subagents</span>
                  <span class="settings-toggle-hint" id="settingsApprovalSubagentsNote">spawn_agent</span>
                </span>
                <select id="settingsApprovalSubagents" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalSubagentsInherit"></option>
                  <option value="auto" id="settingsApprovalSubagentsAuto"></option>
                  <option value="ask" id="settingsApprovalSubagentsAsk"></option>
                </select>
              </label>
              <label class="settings-toggle-row settings-approval-row">
                <span class="settings-toggle-text">
                  <span class="settings-toggle-title" id="settingsApprovalPlanLabel">Plan tools</span>
                  <span class="settings-toggle-hint" id="settingsApprovalPlanNote">update_todo, inspect_images</span>
                </span>
                <select id="settingsApprovalPlan" class="settings-input settings-approval-select">
                  <option value="inherit" id="settingsApprovalPlanInherit"></option>
                  <option value="auto" id="settingsApprovalPlanAuto"></option>
                  <option value="ask" id="settingsApprovalPlanAsk"></option>
                </select>
              </label>
            </div>
            <label class="settings-toggle-row settings-approval-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsTurnContextLabel">Turn context on follow-ups</span>
                <span class="settings-toggle-hint" id="settingsTurnContextNote">IDE block re-sent with every follow-up turn. Slim keeps git + diagnostics + editor state.</span>
              </span>
              <select id="settingsTurnContextFollowUps" class="settings-input settings-approval-select">
                <option value="full" id="settingsTurnContextFull"></option>
                <option value="slim" id="settingsTurnContextSlim"></option>
                <option value="none" id="settingsTurnContextNone"></option>
              </select>
            </label>
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsCheckpointsLabel">Workspace checkpoints</span>
                <span class="settings-toggle-hint" id="settingsCheckpointsNote">Git snapshot at the start of a turn. The card rolls back files.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsCheckpointsEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
          </div>
          <h4 class="settings-section-title settings-group-title" id="settingsInterfaceTitle">Interface</h4>
          <div class="settings-card">
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsSoundNotificationsLabel">Sound notifications</span>
                <span class="settings-toggle-hint" id="settingsSoundNotificationsNote">Signal when the agent finishes a turn.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsSoundNotificationsEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
            <label class="settings-toggle-row">
              <span class="settings-toggle-text">
                <span class="settings-toggle-title" id="settingsSelectionHintsLabel">Selection hints</span>
                <span class="settings-toggle-hint" id="settingsSelectionHintsNote">Action chip over selected code.</span>
              </span>
              <span class="mcp-switch">
                <input id="settingsSelectionHintsEnabled" type="checkbox" />
                <span class="mcp-switch-track"></span>
              </span>
            </label>
          </div>
        </section>

        <section class="settings-panel" data-settings-panel="advanced" hidden>
          <h3 class="settings-section-title" id="settingsAdvancedTitle">Advanced</h3>
          <label class="settings-field settings-check">
            <input id="settingsRejectUnauthorized" type="checkbox" />
            <span class="settings-label" id="settingsTlsValidateLabel">Validate TLS certificate</span>
          </label>
        </section>
      </div>
    </div>
    <div id="modelEditModal" class="settings-modal" hidden>
      <div class="settings-modal-backdrop" data-modal-dismiss="1"></div>
      <div class="settings-modal-card" role="dialog" aria-modal="true" aria-labelledby="modelEditTitle">
        <div class="settings-modal-head">
          <h3 id="modelEditTitle" class="settings-modal-title">Model</h3>
          <button type="button" class="icon-btn" id="modelEditCloseBtn" title="Close" aria-label="Close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="settings-modal-tabs" id="modelEditTabs" hidden>
          <button type="button" class="settings-modal-tab is-active" data-model-mode="manual">Manual</button>
          <button type="button" class="settings-modal-tab" data-model-mode="api">From API</button>
          <button type="button" class="settings-modal-tab" data-model-mode="json">JSON</button>
        </div>
        <div class="settings-modal-body" id="modelEditProviderBlock">
          <label class="settings-field">
            <span class="settings-label" id="modelEditProviderLabel">Provider</span>
            <select id="modelEditProvider" class="settings-input"></select>
          </label>
          <div id="modelEditNewProvider" class="settings-new-provider" hidden>
            <label class="settings-field">
              <span class="settings-label" id="modelEditNewProviderIdLabel">Provider ID</span>
              <input id="modelEditNewProviderId" class="settings-input" type="text" placeholder="zai, kimi, openai…" autocomplete="off" />
            </label>
            <label class="settings-field">
              <span class="settings-label" id="modelEditNewProviderNameLabel">Provider name</span>
              <input id="modelEditNewProviderName" class="settings-input" type="text" placeholder="Z.AI" autocomplete="off" />
            </label>
            <label class="settings-field">
              <span class="settings-label" id="modelEditNewProviderUrlLabel">Base URL</span>
              <input id="modelEditNewProviderUrl" class="settings-input" type="text" placeholder="https://api.z.ai/api/paas/v4" autocomplete="off" />
            </label>
            <label class="settings-field">
              <span class="settings-label" id="modelEditNewProviderKeyLabel">API Key</span>
              <input id="modelEditNewProviderKey" class="settings-input" type="password" autocomplete="off" />
            </label>
          </div>
        </div>
        <div class="settings-modal-body" id="modelEditManualPane">
          <label class="settings-field">
            <span class="settings-label">ID</span>
            <input id="modelEditId" class="settings-input" type="text" placeholder="as in the API, e.g. gpt-4.1" />
          </label>
          <label class="settings-field">
            <span class="settings-label">Name</span>
            <input id="modelEditLabel" class="settings-input" type="text" placeholder="shown in the list" />
          </label>
          <div class="settings-model-limits">
            <label class="settings-field">
              <span class="settings-label">Context (input)</span>
              <input id="modelEditContext" class="settings-input" type="number" min="1024" step="1024" placeholder="max_input" />
            </label>
            <label class="settings-field">
              <span class="settings-label">Response (output)</span>
              <input id="modelEditOutput" class="settings-input" type="number" min="1" step="1024" placeholder="max_output" />
            </label>
          </div>
          <label class="settings-field settings-check">
            <span class="settings-label" id="modelEditVisionLabel">Supports images (vision)</span>
            <span class="mcp-switch">
              <input id="modelEditVision" type="checkbox" />
              <span class="mcp-switch-track"></span>
            </span>
          </label>
        </div>
        <div class="settings-modal-body" id="modelEditJsonPane" hidden>
          <label class="settings-field">
            <span class="settings-label">Model list JSON</span>
            <textarea id="settingsModelsJson" class="settings-input settings-textarea settings-json-textarea" rows="8" placeholder='["gpt-4.1", {"model":"claude-sonnet-4-5","name":"Claude","context_window":200000}]'></textarea>
          </label>
          <div class="settings-json-actions">
            <button type="button" class="text-btn" id="exportModelsJsonBtn">Copy current list</button>
          </div>
          <div id="settingsJsonHint" class="settings-hint" hidden></div>
        </div>
        <div class="settings-modal-body" id="modelEditApiPane" hidden>
          <p class="settings-section-note" id="modelEditApiNote">Loads model ids from the provider&apos;s <code>/models</code> endpoint.</p>
          <div class="settings-json-actions">
            <button type="button" class="text-btn" id="modelEditApiFetchBtn">Fetch models</button>
            <button type="button" class="text-btn" id="modelEditApiSelectNewBtn" hidden>Select new</button>
          </div>
          <div id="modelEditApiStatus" class="settings-hint" hidden></div>
          <label class="settings-field" id="modelEditApiSearchWrap" hidden>
            <span class="settings-label" id="modelEditApiSearchLabel">Filter</span>
            <input id="modelEditApiSearch" class="settings-input" type="search" autocomplete="off" />
          </label>
          <div id="modelEditApiList" class="settings-fetch-models-list" hidden></div>
        </div>
        <div class="settings-modal-foot">
          <button type="button" class="text-btn" id="modelEditCancelBtn">Cancel</button>
          <button type="button" class="text-btn settings-modal-done" id="modelEditDoneBtn">Done</button>
        </div>
      </div>
    </div>
    <div id="fetchModelsModal" class="settings-modal" hidden>
      <div class="settings-modal-backdrop" data-fetch-models-dismiss="1"></div>
      <div class="settings-modal-card" role="dialog" aria-modal="true" aria-labelledby="fetchModelsTitle">
        <div class="settings-modal-head">
          <h3 id="fetchModelsTitle" class="settings-modal-title">Fetch models</h3>
          <button type="button" class="icon-btn" id="fetchModelsCloseBtn" title="Close" aria-label="Close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="settings-modal-body">
          <p class="settings-section-note" id="fetchModelsNote">Select models to add from the provider API.</p>
          <div id="fetchModelsStatus" class="settings-hint" hidden></div>
          <label class="settings-field" id="fetchModelsSearchWrap" hidden>
            <span class="settings-label" id="fetchModelsSearchLabel">Filter</span>
            <input id="fetchModelsSearch" class="settings-input" type="search" autocomplete="off" />
          </label>
          <div class="settings-json-actions" id="fetchModelsSelectWrap" hidden>
            <button type="button" class="text-btn" id="fetchModelsSelectNewBtn">Select new</button>
          </div>
          <div id="fetchModelsList" class="settings-fetch-models-list" hidden></div>
        </div>
        <div class="settings-modal-foot">
          <button type="button" class="text-btn" id="fetchModelsCancelBtn">Cancel</button>
          <button type="button" class="text-btn settings-modal-done" id="fetchModelsAddBtn">Add selected</button>
        </div>
      </div>
    </div>
    <div id="providerEditModal" class="settings-modal" hidden>
      <div class="settings-modal-backdrop" data-provider-dismiss="1"></div>
      <div class="settings-modal-card" role="dialog" aria-modal="true" aria-labelledby="providerEditTitle">
        <div class="settings-modal-head">
          <h3 id="providerEditTitle" class="settings-modal-title">Provider</h3>
          <button type="button" class="icon-btn" id="providerEditCloseBtn" title="Close" aria-label="Close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="settings-modal-body">
          <label class="settings-field">
            <span class="settings-label">ID</span>
            <input id="providerEditId" class="settings-input" type="text" placeholder="zai, kimi, openai…" />
          </label>
          <label class="settings-field">
            <span class="settings-label">Name</span>
            <input id="providerEditName" class="settings-input" type="text" placeholder="Z.AI" />
          </label>
          <label class="settings-field">
            <span class="settings-label">Base URL</span>
            <input id="providerEditBaseUrl" class="settings-input" type="text" placeholder="https://api.z.ai/api/paas/v4" />
          </label>
          <label class="settings-field">
            <span class="settings-label" id="providerEditStatusUrlLabel">Status URL</span>
            <input id="providerEditStatusUrl" class="settings-input" type="text" placeholder="https://…/models or /health" />
            <span class="settings-field-hint" id="providerEditStatusUrlHint">Empty = Base URL + /models</span>
          </label>
          <label class="settings-field">
            <span class="settings-label">API Key</span>
            <input id="providerEditApiKey" class="settings-input" type="password" autocomplete="off" />
          </label>
          <label class="settings-field">
            <span class="settings-label" id="providerEditProtocolLabel">Protocol</span>
            <select id="providerEditProtocol" class="settings-input">
              <option value="openai-compatible">OpenAI-compatible (Chat Completions)</option>
              <option value="anthropic">Anthropic (Messages API)</option>
            </select>
            <span class="settings-field-hint" id="providerEditProtocolHint">Wire format the endpoint speaks. Use "Anthropic" for proxies that accept only the Messages API.</span>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-text">
              <span class="settings-toggle-title" id="providerEditPromptCacheLabel">Prompt cache</span>
              <span class="settings-toggle-hint" id="providerEditPromptCacheHint">Emit Anthropic-style cache_control markers. Turn on only for upstreams that accept them (LiteLLM / OpenRouter / Anthropic-compatible); strict OpenAI will reject the marker with 400.</span>
            </span>
            <span class="mcp-switch">
              <input id="providerEditPromptCache" type="checkbox" />
              <span class="mcp-switch-track"></span>
            </span>
          </label>
        </div>
        <div class="settings-modal-foot">
          <button type="button" class="text-btn" id="providerEditCancelBtn">Cancel</button>
          <button type="button" class="text-btn settings-modal-done" id="providerEditDoneBtn">Done</button>
        </div>
      </div>
    </div>
  </section>

  <section id="mcpScreen" class="screen" hidden></section>

  <div id="mcpEditModal" class="settings-modal" hidden>
      <div class="settings-modal-backdrop" data-mcp-dismiss="1"></div>
      <div class="settings-modal-card" role="dialog" aria-modal="true" aria-labelledby="mcpEditTitle">
        <div class="settings-modal-head">
          <h3 id="mcpEditTitle" class="settings-modal-title">Figma</h3>
          <button type="button" class="icon-btn" id="mcpEditCloseBtn" title="Close" aria-label="Close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="settings-modal-body">
          <p class="settings-section-note" id="mcpEditNote">Connect Figma via browser OAuth. Personal Access Token is an optional fallback.</p>
          <p class="settings-section-note" id="mcpEditStatus">Status: Disconnected</p>
          <div class="settings-figma-actions">
            <button type="button" class="text-btn" id="settingsFigmaConnectBtn">Connect Figma</button>
            <button type="button" class="text-btn" id="settingsFigmaDisconnectBtn" hidden>Disconnect</button>
          </div>
          <div id="settingsFigmaPatBlock" class="settings-figma-pat">
            <p class="settings-section-note" id="settingsFigmaPatNote">Create a token in Figma → Settings → Security → Personal access tokens.</p>
            <label class="settings-field">
              <span class="settings-label" id="settingsFigmaPatLabel">Personal Access Token</span>
              <input id="settingsFigmaPat" class="settings-input" type="password" autocomplete="off" placeholder="figd_…" />
            </label>
            <button type="button" class="text-btn" id="settingsFigmaPatConnectBtn">Connect with token</button>
            <button type="button" class="text-btn" id="settingsFigmaPatHelpBtn">Open token settings</button>
          </div>
        </div>
      </div>
    </div>
    <div id="mcpCustomEditModal" class="settings-modal" hidden>
      <div class="settings-modal-backdrop" data-mcp-custom-dismiss="1"></div>
      <div class="settings-modal-card" role="dialog" aria-modal="true" aria-labelledby="mcpCustomEditTitle">
        <div class="settings-modal-head">
          <h3 id="mcpCustomEditTitle" class="settings-modal-title">MCP Server</h3>
          <button type="button" class="icon-btn" id="mcpCustomEditCloseBtn" title="Close" aria-label="Close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="settings-modal-body">
          <input id="mcpCustomEditId" type="hidden" value="" />
          <label class="settings-field">
            <span class="settings-label" id="mcpCustomNameLabel">Name</span>
            <input id="mcpCustomName" class="settings-input" type="text" placeholder="My MCP server" />
          </label>
          <div id="mcpCustomJiraFields" hidden>
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomJiraUrlLabel">Jira URL</span>
              <input id="mcpCustomJiraUrl" class="settings-input" type="text" placeholder="https://jira.company.ru" />
            </label>
            <label class="settings-field" id="mcpCustomJiraTokenRow">
              <span class="settings-label" id="mcpCustomJiraTokenLabel">Jira Personal Access Token</span>
              <input id="mcpCustomJiraToken" class="settings-input" type="password" autocomplete="off" placeholder="" />
            </label>
            <button type="button" class="text-btn" id="mcpCustomJiraAdvancedBtn">Advanced</button>
          </div>
          <label class="settings-field" id="mcpCustomTransportRow">
            <span class="settings-label" id="mcpCustomTransportLabel">Transport</span>
            <select id="mcpCustomTransport" class="settings-input">
              <option value="stdio">stdio (command)</option>
              <option value="http">HTTP</option>
            </select>
          </label>
          <div id="mcpCustomStdioFields">
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomCommandLabel">Command</span>
              <input id="mcpCustomCommand" class="settings-input" type="text" placeholder="npx" />
            </label>
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomArgsLabel">Args</span>
              <input id="mcpCustomArgs" class="settings-input" type="text" placeholder="-y some-mcp-server --stdio" />
            </label>
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomEnvLabel">Env (KEY=value per line)</span>
              <textarea id="mcpCustomEnv" class="settings-input settings-textarea" rows="3" placeholder="API_KEY=…"></textarea>
            </label>
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomCwdLabel">Working directory (optional)</span>
              <input id="mcpCustomCwd" class="settings-input" type="text" placeholder="/path/to/cwd" />
            </label>
          </div>
          <div id="mcpCustomHttpFields" hidden>
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomUrlLabel">URL</span>
              <input id="mcpCustomUrl" class="settings-input" type="text" placeholder="https://example.com/mcp" />
            </label>
            <label class="settings-field">
              <span class="settings-label" id="mcpCustomTokenLabel">Bearer token (optional)</span>
              <input id="mcpCustomToken" class="settings-input" type="password" autocomplete="off" placeholder="optional" />
            </label>
          </div>
        </div>
        <div class="settings-modal-foot">
          <button type="button" class="text-btn" id="mcpCustomEditCancelBtn">Cancel</button>
          <button type="button" class="text-btn settings-modal-done" id="mcpCustomEditSaveBtn">Save &amp; Connect</button>
        </div>
      </div>
    </div>

  <div id="modeEditModal" class="settings-modal" hidden>
    <div class="settings-modal-backdrop" data-mode-dismiss="1"></div>
    <div class="settings-modal-card" role="dialog" aria-modal="true" aria-labelledby="modeEditTitle">
      <div class="settings-modal-head">
        <h3 id="modeEditTitle" class="settings-modal-title">Mode</h3>
        <button type="button" class="icon-btn" id="modeEditCloseBtn" title="Close" aria-label="Close">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      <div class="settings-modal-body">
        <label class="settings-field">
          <span class="settings-label" id="modeEditNameLabel">Name</span>
          <input id="modeEditLabel" class="settings-input" type="text" placeholder="e.g. Review" />
        </label>
        <label class="settings-field">
          <span class="settings-label" id="modeEditDescriptionLabel">Description</span>
          <input id="modeEditDescription" class="settings-input" type="text" placeholder="Short tooltip text" />
        </label>
        <label class="settings-field">
          <span class="settings-label" id="modeEditToolsLabel">Tools</span>
          <select id="modeEditTools" class="settings-input">
            <option value="agent">Agent — read and edit</option>
            <option value="readonly">Read only</option>
          </select>
        </label>
        <div class="settings-field">
          <span class="settings-label" id="modeEditColorLabel">Color</span>
          <div class="mode-color-row" id="modeEditColorRow" role="group" aria-labelledby="modeEditColorLabel">
            <button type="button" class="mode-color-swatch is-none is-active" data-color="" title="None" aria-label="None"></button>
            <button type="button" class="mode-color-swatch" data-color="#a67c00" title="#a67c00" aria-label="#a67c00"></button>
            <button type="button" class="mode-color-swatch" data-color="#2d6a4f" title="#2d6a4f" aria-label="#2d6a4f"></button>
            <button type="button" class="mode-color-swatch" data-color="#0e639c" title="#0e639c" aria-label="#0e639c"></button>
            <button type="button" class="mode-color-swatch" data-color="#7c3aed" title="#7c3aed" aria-label="#7c3aed"></button>
            <button type="button" class="mode-color-swatch" data-color="#be185d" title="#be185d" aria-label="#be185d"></button>
            <button type="button" class="mode-color-swatch" data-color="#c2410c" title="#c2410c" aria-label="#c2410c"></button>
            <button type="button" class="mode-color-swatch" data-color="#0f766e" title="#0f766e" aria-label="#0f766e"></button>
            <label class="mode-color-custom" title="Custom">
              <input id="modeEditColor" type="color" value="#0e639c" aria-label="Custom color" />
            </label>
          </div>
          <p class="settings-hint" id="modeEditColorHint">Composer border and user messages in this mode.</p>
        </div>
        <label class="settings-field">
          <span class="settings-label" id="modeEditPromptLabel">Mode prompt</span>
          <textarea id="modeEditPrompt" class="settings-input settings-textarea" rows="6" placeholder="Instructions for this mode..."></textarea>
        </label>
      </div>
      <div class="settings-modal-foot">
        <button type="button" class="text-btn" id="modeEditCancelBtn">Cancel</button>
        <button type="button" class="text-btn settings-modal-done" id="modeEditDoneBtn">Done</button>
      </div>
    </div>
  </div>

  <script nonce="${nonce}" src="${markedUri}"></script>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }
}

function mergeEdits(edits: FileEditStat[]): FileEditStat[] {
  const map = new Map<string, FileEditStat>();
  for (const edit of edits) {
    const prev = map.get(edit.path);
    if (!prev) {
      map.set(edit.path, { ...edit });
      continue;
    }
    map.set(edit.path, {
      path: edit.path,
      created: prev.created || edit.created,
      added: prev.added + edit.added,
      removed: prev.removed + edit.removed,
    });
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function parseReviewPayload(text: string): {
  files: FileEditStat[];
  showScm: boolean;
} {
  try {
    const data = JSON.parse(text) as
      | FileEditStat[]
      | { files?: FileEditStat[]; showScm?: boolean };
    if (Array.isArray(data)) {
      return { files: data, showScm: false };
    }
    const files = Array.isArray(data.files) ? data.files : [];
    return { files, showScm: Boolean(data.showScm) };
  } catch {
    return { files: [], showScm: false };
  }
}

function getNonce(): string {
  return randomBytes(16).toString("hex");
}
