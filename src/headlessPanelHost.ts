/**
 * Headless Harbor panel host for the JetBrains sidecar.
 * Owns AgentsStoreV2 + agent turns; emits HostToWebview-shaped events.
 */
import * as fs from "fs";
import * as path from "path";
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
import { runAgentTurn, type AgentPhase } from "./agentLoop";
import type { AgentStepEvent } from "./agentSteps";
import type { ContextBreakdown } from "./contextBreakdown";
import {
  cancelChatSubagent,
  cancelChatSubagents,
  discardChatSession,
  discardChatSessions,
  onActiveChatChanged,
  retainChatSession,
  restoreChatCheckpoint,
} from "./runtime/chatSessions";
import {
  findProviderByBaseUrl,
  getConfig,
  getContextWindow,
  getEnabledModels,
  getModeById,
  getResolvedModes,
  modelDisplayLabel,
  resolveModelEndpoint,
  resolveProviderEndpoint,
  resolveProviderProbeUrl,
} from "./config";
import { buildHarborSettingsPayloadCore } from "./settingsPayload";
import {
  readSoundFileDataUrl,
  sanitizeSoundPrefs,
  SOUND_PREFS_SETTINGS_KEY,
  type SoundPrefs,
} from "./soundPrefs";
import { logJsonWriteFailure, writeJsonFileSync } from "./atomicJsonFile";
import {
  mergeSessionStores,
  readSessionStoreFile,
  stableJson,
  syncableSessionJson,
  watchSessionFile,
} from "../packages/harbor-core/dist/sessionSync";
import { AUTO_MODE_ID, previousUserTurn, resolveAutoMode } from "./autoMode";
import {
  buildSkillsListPayload,
  ensureHarborSkillRoots,
} from "./harborSkills";
import {
  AgentsStoreV2,
  UiMessage,
  archiveAgentInStore,
  branchChatFromMessage,
  buildAgentsList,
  buildArchiveList,
  buildBranchesList,
  createDefaultStore,
  copyUiAttachmentsOntoHistory,
  createEmptyAgent,
  deleteAgentBranch,
  deleteAgentFromStore,
  deleteAllArchivedAgentsFromStore,
  duplicateAgentInStore,
  ensureActiveVisible,
  findAgentByChatId,
  formatListTime,
  getActiveChat,
  getAgentChatIds,
  getAgentDisplayName,
  applyAgentName,
  backfillLegacyMessageTimes,
  resolveEditUserIndex,
  restoreAgentInStore,
  setAgentPinnedInStore,
  switchAgentBranch,
  touchChat,
} from "./sessionStore";
import { maybeGenerateChatTitle } from "./chatTitle";
import { maybeGeneratePromptSuggestion } from "./promptSuggestion";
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
  getOpenAICompatibleClient,
  setOpenAIApiKeyResolver,
  type ChatMessage,
  type ListedProviderModel,
} from "./openaiClient";
import type { ChatSession } from "./sessionStore";
import { HarborHeadless, env as headlessEnv } from "./vscodeHeadlessStub";
import {
  attachmentsFromUris,
  enrichAttachmentsForUi,
  persistIncomingAttachments,
  stripAttachmentPayload,
  type IncomingAttachment,
  type MessageAttachment,
} from "./attachments";
import { resolveToolApproval } from "./toolApproval";
import {
  cancelPendingAskQuestions,
  resolveAskQuestionAnswer,
} from "./askQuestionTool";
import { resolveUiLanguage } from "./i18n";
import {
  humanizeProviderError,
  isAuthLikeProviderError,
} from "./providerErrors";
import {
  createProviderApiKeyResolver,
  providerAuthRecoveryForId,
  resolveProviderApiKey,
} from "./providerAuth";
import {
  describePluginAuthFailure,
  resetPluginAuthCache,
  runPluginAuthScript,
  runPluginAuthStatus,
} from "./plugins/authRuntime";
import {
  isGennadiyProvider,
  readGennadiyAccessToken,
  writeGennadiyKeycloakEntry,
  type ProviderAuthDeclaration,
} from "./gennadiyAuth";
import {
  gennadiyKeycloakConfig,
  keycloakConfigFor,
  setGennadiyRefreshHooks,
  startGennadiyKeepAlive,
} from "./gennadiyTokenRefresh";
import {
  gennadiyDeviceLoginHint,
  pollKeycloakDeviceToken,
  startKeycloakDeviceFlow,
  writeGennadiyAuthStore,
  type KeycloakDeviceConfig,
} from "./keycloakDeviceAuth";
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
} from "./runtime/turnTranscript";
import { logTimingLine } from "./turnTimingLog";
import { modePhaseStatusLabel, modeThinkingLabel } from "./modes";
import { applyHarborTlsPolicy } from "./tlsPolicy";
import type { FileEditStat } from "./diffStats";
import { hasUncommittedChanges } from "./gitStatus";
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
import { installPlugin, uninstallPlugin } from "./plugins/install";
import { provisionPluginSettingsFile } from "./plugins/provision";
import { setPluginEnabled } from "./plugins/loader";
import { buildPluginsListPayload } from "./plugins/payload";
import { writePluginSettings } from "./plugins/settingsStore";
import {
  commitAndPushPaths,
  commitStepToUiMessage,
  type CommitPushOutcome,
} from "./commitAndPush";
import {
  assistantFinaleDisplayText,
  lastUiUserText,
} from "./planImplement";
import { getMcpManager } from "./mcpBundle";
import { parseArgsInput, parseEnvLines } from "./mcpBundle";
import type { FigmaStatusPayload } from "./mcpBundle";
import type { McpServerRuntimeStatus } from "./mcpBundle";
import { TODO_STEP_ID, TODO_TOOL } from "./todoTool";
import { SPEC_PROGRESS_STEP_ID } from "./specProgressTool";
import { sweepPiCheckpoints } from "./piCheckpoints";

type ProviderConnState = "unknown" | "connecting" | "connected" | "error";
type ChatRunState = "running" | "success" | "error";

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

export type HeadlessEmit = (message: Record<string, unknown>) => void;

export interface HeadlessPanelOptions {
  workspaceRoot: string;
  sessionPath: string;
  settingsPath: string;
  emit: HeadlessEmit;
  /** Notify IDE to refresh VFS after edits */
  onVfsRefresh?: (paths: string[]) => void;
  /** A (re)loaded webview got its initial state — re-deliver pending UI cards. */
  onPanelReady?: () => void;
}

function readJsonFile(filePath: string): unknown | undefined {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function isStoreV2(raw: unknown): raw is AgentsStoreV2 {
  return (
    !!raw &&
    typeof raw === "object" &&
    (raw as AgentsStoreV2).version === 2 &&
    Array.isArray((raw as AgentsStoreV2).agents)
  );
}

export class HeadlessPanelHost {
  private store: AgentsStoreV2;
  private history: ChatMessage[] = [];
  private uiMessages: UiMessage[] = [];
  private selectedModel = "";
  private selectedMode = "agent";
  private selectedReasoningEffort = "";
  private selectedTddMode = false;
  private contextTokens = 0;
  /**
   * Last model request per chat: full input + prompt-cache share. In memory
   * only — feeds the context ring tooltip (parity with agentPanelProvider).
   */
  private readonly lastRequestUsage = new Map<
    string,
    { promptTokens: number; cacheReadTokens: number }
  >();
  /** Live turn per chat — parallel chats may run simultaneously (VS Code parity). */
  private readonly chatRuns = new Map<string, AbortController>();
  private readonly streamingAssistantText = new Map<string, string>();
  /**
   * Wall-clock start of the in-flight run per chat. Sent on init/showChat so
   * the live stopwatch restores after a JCEF remount instead of restarting.
   */
  private readonly chatRunStartedAt = new Map<string, number>();
  private readonly opts: HeadlessPanelOptions;
  /** Последнее синхронизированное состояние общего файла сессии (merge-база). */
  private sessionBaseStore: unknown;
  private sessionBaseJson: string | undefined;
  private sessionWatchDispose?: () => void;
  /**
   * Локальный экран «Настройки» (однооконный Desktop/веб/JetBrains). Не
   * пишется в общий стор сессии: навигация у каждого окна своя, а фоновые
   * обновления (sessionSync, agentsList) не должны выбрасывать из настроек.
   */
  private settingsScreenOpen = false;
  private readonly providerConnStatuses = new Map<string, ProviderConnStatus>();
  private lastTurnModel = "";
  private readonly providerProbePromises = new Map<
    string,
    Promise<ProviderConnStatus>
  >();
  /** Per-chat run indicator for the agents rail loader (cube). */
  private readonly chatRunState = new Map<string, ChatRunState>();
  /** Chats with an unanswered `ask_question` (yellow rail status). */
  private readonly chatQuestionPending = new Set<string>();
  /** «+N −M» незакоммиченных правок агента в списке агентов. */
  private readonly pendingDiff = new AgentPendingDiffTracker(
    () => this.store,
    () => this.postAgentsList(),
    resolveLiveLineSets,
    () => this.opts.workspaceRoot
  );
  /** Busy-line under the transcript («Думаю…» / tool phases) — same as VS Code. */
  private readonly chatStatusState = new Map<
    string,
    { text: string; hidden: boolean; phase?: AgentPhase; modelLabel?: string }
  >();

  constructor(opts: HeadlessPanelOptions) {
    this.opts = opts;
    try {
      provisionPluginSettingsFile(
        opts.settingsPath,
        opts.workspaceRoot || process.cwd()
      );
    } catch {
      /* best-effort provisioning */
    }
    this.reloadSettings();
    this.registerGennadiyRefreshHooks();
    const loaded = readJsonFile(opts.sessionPath);
    if (isStoreV2(loaded)) {
      this.store = loaded;
      ensureActiveVisible(this.store);
      // Старые чаты без времени у сообщений — для разделителей в ленте.
      for (const chat of Object.values(this.store.chats || {})) {
        backfillLegacyMessageTimes(chat);
      }
    } else {
      const cfg = getConfig();
      this.store = createDefaultStore(cfg.defaultModel || "");
    }
    this.hydrateFromActiveChat();
    this.initSessionSync();
  }

  /** Мержит общий стор с диском и поднимает watcher внешних изменений. */
  private initSessionSync(): void {
    const disk = readSessionStoreFile(this.opts.sessionPath);
    const base = disk !== undefined ? disk : this.store;
    this.sessionBaseStore = base;
    this.sessionBaseJson = syncableSessionJson(base);
    this.sessionWatchDispose?.();
    this.sessionWatchDispose = watchSessionFile(this.opts.sessionPath, (remote) => {
      this.onRemoteSessionStore(remote);
    });
  }

  dispose(): void {
    this.sessionWatchDispose?.();
    this.sessionWatchDispose = undefined;
  }

  private adoptMergedStore(merged: AgentsStoreV2): void {
    const activeAgentId = this.store.activeAgentId;
    const activeChatId = this.store.activeChatId;
    const screen = this.store.screen;
    this.store = { ...merged, activeAgentId, activeChatId, screen };
  }

  /**
   * Общий файл сессии изменила другая версия Harbor (VS Code, веб, Desktop) —
   * подмешиваем изменения и обновляем ленту чатов/открытый чат.
   */
  private onRemoteSessionStore(remote: unknown): void {
    const remoteJson = syncableSessionJson(remote);
    if (this.sessionBaseJson !== undefined && remoteJson === this.sessionBaseJson) {
      return;
    }
    const activeBefore = this.store.activeChatId;
    const activeJsonBefore = stableJson(getActiveChat(this.store) ?? null);
    const merged = mergeSessionStores(
      this.sessionBaseStore,
      this.store,
      remote
    ) as AgentsStoreV2;
    this.sessionBaseStore = remote;
    this.sessionBaseJson = remoteJson;
    const mergedChats = merged.chats || {};
    for (const chatId of Object.keys(this.store.chats || {})) {
      if (
        !mergedChats[chatId] &&
        this.chatRunState.get(chatId) === "running"
      ) {
        this.abortChatRun(chatId, "delete-agent");
      }
    }
    if (syncableSessionJson(merged) !== syncableSessionJson(this.store)) {
      this.adoptMergedStore(merged);
    }
    ensureActiveVisible(this.store);
    const activeChanged = this.store.activeChatId !== activeBefore;
    const activeChangedExternally =
      !activeChanged &&
      stableJson(getActiveChat(this.store) ?? null) !== activeJsonBefore;
    const activeRunning = Boolean(
      this.store.activeChatId &&
        this.chatRunState.get(this.store.activeChatId) === "running"
    );
    if (activeChanged || (activeChangedExternally && !activeRunning)) {
      this.hydrateFromActiveChat();
    }
    if (syncableSessionJson(merged) !== remoteJson) {
      this.persist();
    }
    this.postAgentsList();
    const onScreen = this.settingsScreenOpen
      ? "settings"
      : (this.store.screen || "chat");
    if (onScreen === "archive") {
      this.postArchiveList();
    }
    // UI-навигация локальна: внешнее изменение сессии не должно выкидывать
    // из настроек (и других не-чатовых экранов) в чат.
    if (
      onScreen === "chat" &&
      (activeChanged || (activeChangedExternally && !activeRunning))
    ) {
      this.lastReadyAt = 0;
      void this.onReady("panel");
    }
  }

  private reloadSettings(): void {
    const raw = readJsonFile(this.opts.settingsPath);
    const settings =
      raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    HarborHeadless.install({
      workspaceRoot: this.opts.workspaceRoot,
      settings,
      settingsPath: this.opts.settingsPath,
      storageDir: path.dirname(this.opts.settingsPath),
    });
    // The runtime uses global fetch — mirror Advanced → Validate TLS.
    applyHarborTlsPolicy(getConfig().rejectUnauthorized);
  }

  private hydrateFromActiveChat(): void {
    const chat = getActiveChat(this.store);
    const cfg = getConfig();
    this.selectedModel =
      chat?.selectedModel || cfg.defaultModel || cfg.models[0]?.id || "";
    this.selectedMode = chat?.selectedMode || "auto";
    this.selectedReasoningEffort = String(chat?.selectedReasoningEffort || "");
    this.selectedTddMode = chat?.tddMode === true;
    // Copy arrays — sharing store refs lets later mutations (or a concurrent
    // turn) silently rewrite another chat's transcript on disk.
    this.history = copyUiAttachmentsOntoHistory(
      Array.isArray(chat?.history) ? (chat!.history as ChatMessage[]).slice() : [],
      Array.isArray(chat?.uiMessages) ? chat!.uiMessages.slice() : []
    );
    this.uiMessages = Array.isArray(chat?.uiMessages)
      ? chat!.uiMessages.slice()
      : [];
    this.contextTokens =
      typeof chat?.contextTokens === "number" && chat.contextTokens > 0
        ? chat.contextTokens
        : 0;
  }

  /**
   * «Context» popover breakdown lives on the chat (session file), so it
   * survives restarts; written by the next persist (VS Code parity).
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

  private persist(): void {
    // A locked session file (AV/indexer on Windows) must never break a turn —
    // log it; the next persist() retries with the latest store state.
    try {
      const disk = readSessionStoreFile(this.opts.sessionPath);
      if (
        disk !== undefined &&
        this.sessionBaseJson !== undefined &&
        syncableSessionJson(disk) !== this.sessionBaseJson
      ) {
        // Общий файл изменила другая версия — сливаем перед записью, чтобы
        // не затёр её чаты.
        const merged = mergeSessionStores(
          this.sessionBaseStore,
          this.store,
          disk
        ) as AgentsStoreV2;
        if (syncableSessionJson(merged) !== syncableSessionJson(this.store)) {
          const activeBefore = this.store.activeChatId;
          this.adoptMergedStore(merged);
          ensureActiveVisible(this.store);
          if (this.store.activeChatId !== activeBefore) {
            this.hydrateFromActiveChat();
            this.lastReadyAt = 0;
          }
          this.postAgentsList();
        }
      }
      writeJsonFileSync(this.opts.sessionPath, this.store);
      this.sessionBaseStore = this.store;
      this.sessionBaseJson = syncableSessionJson(this.store);
    } catch (err) {
      logJsonWriteFailure(this.opts.sessionPath, err);
    }
  }

  private storageUri() {
    return HarborHeadless.getExtensionContext().storageUri as never;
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

  /** Ghost-text guess of the user's next message; webview drops it when stale. */
  private schedulePromptSuggestion(chatId: string): void {
    const id = String(chatId || "").trim();
    const chat = id ? this.store.chats[id] : undefined;
    if (!chat) {
      return;
    }
    const modelId = chat.selectedModel || this.selectedModel;
    void maybeGeneratePromptSuggestion(id, chat.uiMessages || [], {
      modelId,
    }).then((text) => {
      if (!text || this.chatRuns.has(id)) {
        return;
      }
      this.post({ type: "promptSuggestion", chatId: id, text });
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
        this.persist();
        this.postAgentsList();
        const renamed: Record<string, unknown> = {
          type: "agentRenamed",
          agentId: agent.id,
          name: agent.name,
        };
        if (agent.id === this.store.activeAgentId) {
          renamed.branches = buildBranchesList(this.store, agent.id);
        }
        this.post(renamed);
      }
    );
  }

  private post(message: Record<string, unknown>): void {
    this.opts.emit(message);
  }

  private serializeModes() {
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

  private modelsForUi() {
    return getEnabledModels().map((m) => ({
      id: m.id,
      label: m.label || m.id,
      providerId: m.providerId,
      supportsVision: m.supportsVision,
      supportsReasoningEffort: m.supportsReasoningEffort,
      reasoningEffortDefault: m.reasoningEffortDefault,
      reasoningEffortLevels: m.reasoningEffortLevels,
      favorite: m.favorite,
    }));
  }

  private agentMeta() {
    const agent = this.store.agents.find(
      (a) => a.id === this.store.activeAgentId
    );
    const name = agent
      ? getAgentDisplayName(agent, getActiveChat(this.store))
      : "Agent";
    const branches = agent ? buildBranchesList(this.store, agent.id) : [];
    return {
      agentId: agent?.id || "",
      agentName: name,
      chatTitle: name,
      workspaceName: this.opts.workspaceRoot
        ? path.basename(this.opts.workspaceRoot)
        : "",
      chatId: this.store.activeChatId || "",
      branches,
    };
  }

  private async postGitPanelData(): Promise<void> {
    const cwd = this.opts.workspaceRoot;
    if (!cwd) {
      this.post({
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
    this.post({ type: "gitPanelData", state });
  }

  private async runGitPanelAction(
    action: string,
    run: (cwd: string) => Promise<GitCommandResult>
  ): Promise<void> {
    const cwd = this.opts.workspaceRoot;
    if (!cwd) {
      this.post({
        type: "gitOpResult",
        action,
        ok: false,
        error: "No workspace folder open",
      });
      return;
    }
    const result = await run(cwd);
    this.post({
      type: "gitOpResult",
      action,
      ok: result.ok,
      error: result.error,
      output: result.output,
    });
    await this.postGitPanelData();
  }

  /**
   * Run one scheduler prompt (Harbor Desktop Tauri/Web) in a task-owned chat.
   * Does not switch the active chat; a new chat is created silently when
   * `newChat` is set (or the stored chat is gone).
   */
  async runScheduledTurn(
    msg: {
      text?: unknown;
      model?: unknown;
      agentMode?: unknown;
      reasoningEffort?: unknown;
      chatId?: unknown;
      newChat?: unknown;
      taskName?: unknown;
      hideUser?: unknown;
    },
    onChat?: (chatId: string) => void
  ): Promise<{
    ok: boolean;
    chatId: string;
    agentId: string;
    assistantText?: string;
    error?: string;
  }> {
    const text = String(msg.text || "").trim();
    if (!text) {
      return { ok: false, chatId: "", agentId: "", error: "empty" };
    }
    const requestedChatId = String(msg.chatId || "").trim();
    const wantsNew = msg.newChat === true || !requestedChatId || !this.store.chats[requestedChatId];
    let runChatId = requestedChatId;
    let agentId = "";
    const taskName = String(msg.taskName || "").trim().slice(0, 80) || "Scheduled task";
    if (wantsNew) {
      this.flushActiveChatToStore();
      const model = String(msg.model || "").trim() || this.selectedModel;
      const created = createEmptyAgent(model);
      this.store.agents.unshift(created.agent);
      this.store.chats[created.chat.id] = created.chat;
      applyAgentName(this.store, created.agent.id, taskName, "user");
      runChatId = created.chat.id;
      agentId = created.agent.id;
      this.persist();
      this.postAgentsList();
    } else {
      runChatId = requestedChatId;
      agentId = findAgentByChatId(this.store, runChatId)?.id || "";
    }
    onChat?.(runChatId);
    const res = (await this.onSend({
      text,
      model: msg.model,
      agentMode: msg.agentMode,
      reasoningEffort: msg.reasoningEffort,
      chatId: runChatId,
      hideUser: msg.hideUser === true,
    })) as { ok?: boolean; error?: string } | undefined;
    let assistantText = "";
    const chat = this.store.chats[runChatId];
    const list = Array.isArray(chat?.uiMessages) ? chat!.uiMessages : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i] as { role?: string; text?: string };
      if (item?.role === "assistant" && String(item.text || "").trim()) {
        assistantText = String(item.text || "").trim();
        break;
      }
    }
    this.postAgentsList();
    const ok = res?.ok !== false;
    return {
      ok,
      chatId: runChatId,
      agentId,
      ...(assistantText ? { assistantText: assistantText.slice(0, 4000) } : {}),
      ...(ok ? {} : { error: String(res?.error || "") }),
    };
  }

  async handleWebviewMessage(msg: {
    type: string;
    [key: string]: unknown;
  }): Promise<unknown> {
    if (
      msg.type === "send" ||
      msg.type === "regenerate" ||
      msg.type === "editUserMessage"
    ) {
      HarborHeadless.applyIdeContext(msg.ideContext);
    }
    switch (msg.type) {
      case "ready":
        return this.onReady(String(msg.surface || "panel"));
      case "send": {
        // Ack before onSend: see agentPanelProvider "send" (queued-send guard).
        if (msg.clientSendId) {
          this.post({
            type: "sendAccepted",
            chatId: this.store.activeChatId,
            clientSendId: String(msg.clientSendId),
          });
        }
        // Do not await the full turn — otherwise openAgent/stop RPC stay queued
        // behind a long runAgentTurn. User bubble is persisted synchronously
        // before the first await inside onSend.
        void this.onSend(
          msg as {
            text?: unknown;
            model?: unknown;
            agentMode?: unknown;
            reasoningEffort?: unknown;
            attachments?: unknown;
            hideUser?: unknown;
          }
        ).catch((err) => {
          const text = err instanceof Error ? err.message : String(err);
          this.post({
            type: "runFailed",
            text,
            chatId: this.store.activeChatId,
          });
          this.post({ type: "idle", chatId: this.store.activeChatId });
        });
        return { ok: true, started: true };
      }
      case "editUserMessage":
        return this.onEditUserMessage(msg as {
          index?: unknown;
          userOrdinal?: unknown;
          text?: unknown;
          model?: unknown;
          agentMode?: unknown;
          reasoningEffort?: unknown;
          attachments?: unknown;
        });
      case "regenerate":
        return this.onRegenerate(msg as {
          agentMode?: unknown;
          reasoningEffort?: unknown;
        });
      case "stop": {
        // Per-chat: stop only the run of the chat the user is looking at.
        // Background runs in other chats keep going. The webview names that
        // chat explicitly — the store's active chat can lag behind after a
        // switch, and then Stop used to abort nothing at all.
        const stopChatId =
          String(msg.chatId || "").trim() || this.store.activeChatId || "";
        this.abortChatRun(stopChatId, "user-stop");
        cancelPendingAskQuestions(stopChatId);
        if (stopChatId) {
          this.setStatusForChat(stopChatId, "", true);
        }
        this.post({ type: "stopped", chatId: stopChatId });
        this.post({ type: "idle", chatId: stopChatId });
        return { ok: true };
      }
      case "toolApprovalResult":
        resolveToolApproval(
          String(msg.requestId || ""),
          msg.approved === true
        );
        return { ok: true };
      case "askQuestionResult":
        resolveAskQuestionAnswer(
          String(msg.requestId || ""),
          msg.answer == null ? null : String(msg.answer)
        );
        return { ok: true };
      case "cancelSubagent": {
        const cancelChatId =
          String(msg.chatId || "").trim() || this.store.activeChatId || "";
        const agentId = String(msg.agentId || "").trim();
        if (agentId) {
          cancelChatSubagent(cancelChatId, agentId);
        }
        return { ok: true };
      }
      case "cancelSubagents": {
        const cancelChatId =
          String(msg.chatId || "").trim() || this.store.activeChatId || "";
        cancelChatSubagents(cancelChatId);
        return { ok: true };
      }
      case "restoreCheckpoint": {
        const chatId = String(msg.chatId || this.store.activeChatId || "");
        const runCount = Number(msg.checkpointRunCount);
        const result = await restoreChatCheckpoint(chatId, {
          checkpointRunCount:
            Number.isFinite(runCount) && runCount > 0 ? runCount : undefined,
          cwd: this.chatWorkspaceRoot(chatId),
        });
        if (result.ok) {
          const edited = this.store.chats[chatId]?.lastAgentEditedPaths || [];
          this.opts.onVfsRefresh?.(edited);
        }
        this.post({
          type: result.ok ? "status" : "runFailed",
          text: result.ok
            ? "Workspace restored from checkpoint"
            : result.error || "Checkpoint restore failed",
          chatId,
        });
        return result;
      }
      case "newChat":
      case "newAgent":
        return this.onNewAgent();
      case "worktreeAction":
        return this.handleWorktreeAction(
          String(msg.action || ""),
          msg.chatId ? String(msg.chatId) : undefined,
          {
            force: Boolean(msg.force),
            deleteBranch:
              typeof msg.deleteBranch === "boolean"
                ? msg.deleteBranch
                : undefined,
          }
        );
      case "requestPromptSuggestion": {
        const id = String(msg.chatId || "").trim();
        if (id && !this.chatRuns.has(id)) {
          this.schedulePromptSuggestion(id);
        }
        return undefined;
      }
      case "openAgent":
        return this.onOpenAgent(String(msg.agentId || ""));
      case "renameAgent":
        return this.onRenameAgent(
          String(msg.agentId || ""),
          String(msg.name || "")
        );
      case "showAgents":
        this.settingsScreenOpen = false;
        this.postAgentsList();
        this.post({ type: "showAgents" });
        return { ok: true };
      case "showArchive":
        this.settingsScreenOpen = false;
        this.store.screen = "archive";
        this.postArchiveList();
        this.post({ type: "showArchive" });
        return { ok: true };
      case "archiveAgent":
        return this.onArchiveAgent(String(msg.agentId || ""));
      case "pinAgent": {
        const ok = setAgentPinnedInStore(
          this.store,
          String(msg.agentId || ""),
          Boolean(msg.pinned)
        );
        if (ok) {
          this.persist();
          this.postAgentsList();
        }
        return { ok };
      }
      case "duplicateAgent":
        return this.onDuplicateAgent(String(msg.agentId || ""));
      case "restoreAgent":
        return this.onRestoreAgent(String(msg.agentId || ""));
      case "deleteAgent":
        return this.onDeleteAgent(String(msg.agentId || ""));
      case "deleteAllArchived":
        return this.onDeleteAllArchived();
      case "deleteBranch":
        return this.onDeleteBranch(String(msg.chatId || ""));
      case "branchFromMessage":
        return this.onBranchFromMessage(Number(msg.messageIndex));
      case "switchBranch":
        return this.onSwitchBranch(String(msg.chatId || ""));
      case "commitAndPush":
        return this.onCommitAndPush(
          Array.isArray(msg.paths) ? (msg.paths as unknown[]) : []
        );
      case "gitPanelRequest":
        await this.postGitPanelData();
        return { ok: true };
      case "gitShowCommit": {
        const hash = String(msg.hash || "");
        const diff = await readCommitDiff(this.opts.workspaceRoot, hash);
        this.post({
          type: "gitCommitDiff",
          hash,
          text: diff.text,
          error: diff.error,
        });
        return { ok: true };
      }
      case "gitStagePaths":
        await this.runGitPanelAction("stage", (cwd) =>
          gitStagePaths(
            cwd,
            Array.isArray(msg.paths) ? (msg.paths as string[]) : [],
            msg.stage !== false
          )
        );
        return { ok: true };
      case "gitDiscardPaths":
        await this.runGitPanelAction("discard", (cwd) =>
          gitDiscardPaths(
            cwd,
            Array.isArray(msg.paths) ? (msg.paths as string[]) : []
          )
        );
        return { ok: true };
      case "gitCommit":
        await this.runGitPanelAction("commit", (cwd) =>
          gitCommit(
            cwd,
            String(msg.message || ""),
            Array.isArray(msg.paths) ? (msg.paths as string[]) : undefined,
            msg.amend === true
          )
        );
        return { ok: true };
      case "gitCheckoutBranch":
        await this.runGitPanelAction("checkout", (cwd) =>
          gitCheckoutBranch(cwd, String(msg.name || ""))
        );
        return { ok: true };
      case "gitCreateBranch":
        await this.runGitPanelAction("createBranch", (cwd) =>
          gitCreateBranch(
            cwd,
            String(msg.name || ""),
            msg.startPoint ? String(msg.startPoint) : undefined
          )
        );
        return { ok: true };
      case "gitDeleteBranch":
        await this.runGitPanelAction("deleteBranch", (cwd) =>
          gitDeleteBranch(
            cwd,
            String(msg.name || ""),
            msg.force === true
          )
        );
        return { ok: true };
      case "gitMergeBranch":
        await this.runGitPanelAction("merge", (cwd) =>
          gitMergeBranch(cwd, String(msg.name || ""))
        );
        return { ok: true };
      case "gitRebaseBranch":
        await this.runGitPanelAction("rebase", (cwd) =>
          gitRebaseBranch(cwd, String(msg.name || ""))
        );
        return { ok: true };
      case "gitCherryPick":
        await this.runGitPanelAction("cherryPick", (cwd) =>
          gitCherryPick(cwd, String(msg.hash || ""))
        );
        return { ok: true };
      case "gitReset":
        await this.runGitPanelAction("reset", (cwd) =>
          gitReset(
            cwd,
            String(msg.hash || ""),
            msg.mode === "soft" || msg.mode === "mixed" ? msg.mode : "hard"
          )
        );
        return { ok: true };
      case "gitPush":
        await this.runGitPanelAction("push", (cwd) =>
          gitPush(cwd, msg.setUpstream === true)
        );
        return { ok: true };
      case "gitPull":
        await this.runGitPanelAction("pull", (cwd) => gitPull(cwd));
        return { ok: true };
      case "gitFetch":
        await this.runGitPanelAction("fetch", (cwd) => gitFetch(cwd));
        return { ok: true };
      case "modelChanged":
        this.selectedModel = String(msg.model || "").trim();
        if (this.store.activeChatId) {
          touchChat(this.store, this.store.activeChatId, {
            selectedModel: this.selectedModel,
          });
          this.persist();
        }
        this.ensureProviderProbe(this.selectedModel);
        return { ok: true };
      case "modeChanged":
        this.selectedMode = String(msg.mode || "auto").trim() || "auto";
        if (this.store.activeChatId) {
          touchChat(this.store, this.store.activeChatId, {
            selectedMode: this.selectedMode,
          });
          this.persist();
        }
        return { ok: true };
      case "reasoningEffortChanged":
        this.selectedReasoningEffort = String(msg.reasoningEffort || "");
        if (this.store.activeChatId) {
          touchChat(this.store, this.store.activeChatId, {
            selectedReasoningEffort: this.selectedReasoningEffort,
          } as Partial<ChatSession>);
          this.persist();
        }
        return { ok: true };
      case "tddChanged":
        this.selectedTddMode = msg.tddMode === true;
        if (this.store.activeChatId) {
          touchChat(this.store, this.store.activeChatId, {
            tddMode: this.selectedTddMode,
          } as Partial<ChatSession>);
          this.persist();
        }
        return { ok: true };
      case "soundFileRead":
        return this.handleSoundFileRead(msg as {
          requestId?: unknown;
          path?: unknown;
        }).then(() => ({ ok: true }));
      case "saveSettings": {
        const settings = (msg.settings || {}) as Record<string, unknown>;
        if (settings.soundNotificationsPrefs !== undefined) {
          settings.soundNotificationsPrefs = sanitizeSoundPrefs(
            settings.soundNotificationsPrefs
          );
        }
        try {
          this.persistUiSettings(settings);
          this.reloadSettings();
          const mcp = getMcpManager();
          if (mcp && typeof settings.figmaEnabled === "boolean") {
            void mcp.setEnabled(settings.figmaEnabled === true);
          }
          this.providerConnStatuses.clear();
          this.postSettingsPayload();
          this.postUiFontSize();
          this.postUiAppearance();
          this.postFigmaStatus();
          this.postMcpServersList();
          this.post({
            type: "modelsUpdated",
            models: this.modelsForUi(),
            selectedModel: this.selectedModel,
          });
          this.post({ type: "modesUpdated", modes: this.serializeModes() });
          this.ensureAllProvidersProbed(true);
          this.post({
            type: "soundPrefsUpdated",
            prefs: { ...this.getSoundPrefs() } as Record<string, unknown>,
          });
          this.post({ type: "settingsSaveResult", ok: true });
        } catch (error) {
          this.post({
            type: "settingsSaveResult",
            ok: false,
            error: String((error as Error)?.message || error),
          });
        }
        return { ok: true };
      }
      case "listProviderModels":
        return this.handleListProviderModels(msg as {
          requestId?: unknown;
          providerId?: unknown;
          baseUrl?: unknown;
          apiKey?: unknown;
          rejectUnauthorized?: unknown;
        });
      case "saveModes": {
        const modes = msg.modes;
        this.persistUiSettings({ modes });
        this.reloadSettings();
        this.post({ type: "modesUpdated", modes: this.serializeModes() });
        return { ok: true };
      }
      case "showSettings":
        this.settingsScreenOpen = true;
        this.postSettingsPayload();
        this.postProviderAuthStatuses();
        this.postSkillsList();
        this.post({ type: "showSettings" });
        return { ok: true };
      case "gennadiyLogin":
        if (msg.providerId) {
          void this.runProviderAuthLogin(String(msg.providerId || ""));
        } else {
          void this.runGennadiyDeviceLogin();
        }
        return { ok: true };
      case "providerAuthStatusRequest":
        this.postProviderAuthStatuses(
          typeof msg.providerId === "string" ? msg.providerId : undefined
        );
        return { ok: true };
      case "closeSettings":
        this.settingsScreenOpen = false;
        return { ok: true };
      case "figmaRefreshStatus":
        return this.refreshFigmaStatus();
      case "figmaConnect":
        return this.handleFigmaConnect();
      case "figmaDisconnect":
        return this.handleFigmaDisconnect();
      case "figmaConnectPat":
        return this.handleFigmaConnectPat(String(msg.token || ""));
      case "mcpRefreshList":
        this.postMcpServersList();
        return { ok: true };
      case "mcpSetEnabled":
        return this.handleMcpSetEnabled(
          String(msg.id || ""),
          Boolean(msg.enabled)
        );
      case "mcpDeleteServer":
        return this.handleMcpDelete(String(msg.id || ""));
      case "mcpUpsertServer":
        return this.handleMcpUpsert(
          (msg.server || {}) as Record<string, unknown>
        );
      case "skillsRefreshList":
        this.postSkillsList();
        return { ok: true };
      case "skillsSetSourceEnabled":
        return this.handleSkillsSetSourceEnabled(
          String(msg.source || ""),
          Boolean(msg.enabled),
          String(msg.path || "")
        );
      case "skillsRemoveDirectory":
        return this.handleSkillsRemoveDirectory(String(msg.path || ""));
      case "skillsOpenPath":
        return { ok: true, deferred: true, type: msg.type };
      case "attachFiles": {
        // Desktop / веб: панель прикрепила байты сама (input[type=file],
        // drag&drop или вставка из буфера) — сохраняем и отдаём превью.
        const files = Array.isArray(msg.files)
          ? (msg.files as IncomingAttachment[])
          : [];
        return this.handleAttachFiles(files);
      }
      case "attachUris": {
        const uris = Array.isArray(msg.uris)
          ? msg.uris.map((uri) => String(uri || "")).filter(Boolean)
          : [];
        const dropId =
          typeof msg.dropId === "string" && msg.dropId ? msg.dropId : undefined;
        return this.handleAttachUris(uris, dropId);
      }
      case "pickAttachments":
        // Нативный диалог выбора файлов есть только в IDE-хостах (VS Code /
        // JetBrains). Desktop и веб открывают локальный input[type=file] в
        // панели и присылают байты через attachFiles.
        return { ok: true, deferred: true, type: msg.type };
      case "pluginsRefreshList":
        this.postPluginsList();
        return { ok: true };
      case "pluginsInstall":
        return this.handlePluginsInstall(
          String(msg.spec || ""),
          msg.scope === "workspace" ? "workspace" : "global"
        );
      case "pluginsSetEnabled":
        return this.handlePluginsSetEnabled(
          String(msg.name || ""),
          Boolean(msg.enabled)
        );
      case "pluginsUninstall":
        return this.handlePluginsUninstall(String(msg.name || ""));
      case "pluginsOpenPath":
        return { ok: true, deferred: true, type: msg.type };
      case "pluginsSaveSettings": {
        const pluginName = String(msg.name || "").trim();
        if (!pluginName) {
          return { ok: false };
        }
        const values = (msg.values || {}) as Record<string, unknown>;
        writePluginSettings(pluginName, values);
        this.postPluginsList();
        return { ok: true };
      }
      default:
        return { ok: true, deferred: true, type: msg.type };
    }
  }

  /** Push read-only auth status of plugin `command` providers to the UI. */
  private postProviderAuthStatuses(providerId?: string): void {
    const wanted = String(providerId || "").trim();
    const providers = getConfig().providers.filter(
      (p) =>
        (!wanted || p.id === wanted) &&
        p.auth?.kind === "command" &&
        Boolean(p.auth?.command?.statusCommand)
    );
    for (const provider of providers) {
      void runPluginAuthStatus(provider.id, provider.auth || {})
        .then((status) => {
          this.post({
            type: "providerAuthStatus",
            providerId: provider.id,
            ...status,
          });
        })
        .catch(() => {
          this.post({
            type: "providerAuthStatus",
            providerId: provider.id,
            signedIn: null,
          });
        });
    }
  }

  private readonly providerAuthLoginsInFlight = new Set<string>();

  /**
   * Generic sign-in for a provider card: plugin `command.loginCommand` or the
   * Gennadiy Keycloak device flow (VS Code parity).
   */
  private async runProviderAuthLogin(providerId = ""): Promise<void> {
    const loginKey = String(providerId || "").trim() || "__default__";
    if (this.providerAuthLoginsInFlight.has(loginKey)) {
      const lang = resolveUiLanguage(getConfig().language);
      this.post({
        type: "status",
        text:
          lang === "ru"
            ? "Вход уже выполняется — завершите его в открытом окне браузера."
            : "Sign-in is already in progress — finish it in the open browser window.",
      });
      return;
    }
    this.providerAuthLoginsInFlight.add(loginKey);
    if (String(providerId || "").trim()) {
      this.post({
        type: "providerAuthStatus",
        providerId: String(providerId).trim(),
        signedIn: null,
        pending: true,
      });
    }
    try {
      await this.runProviderAuthLoginInner(providerId);
    } finally {
      this.providerAuthLoginsInFlight.delete(loginKey);
    }
  }

  private async runProviderAuthLoginInner(providerId = ""): Promise<void> {
    const provider = getConfig().providers.find(
      (p) => p.id === String(providerId || "").trim()
    );
    const command = provider?.auth?.command;
    if (provider && provider.auth?.kind === "command" && command?.loginCommand) {
      const lang = resolveUiLanguage(getConfig().language);
      const label = provider.name || provider.id;
      this.post({
        type: "status",
        text:
          lang === "ru"
            ? `Провайдер «${label}»: вход…`
            : `Provider “${label}”: signing in…`,
      });
      const result = await runPluginAuthScript(
        provider.id,
        provider.auth || {},
        { login: true }
      );
      resetPluginAuthCache();
      if (result.ok) {
        this.post({
          type: "status",
          text:
            lang === "ru"
              ? `Провайдер «${label}»: вход выполнен.`
              : `Provider “${label}”: signed in.`,
        });
        this.postProviderAuthStatuses(provider.id);
        this.ensureAllProvidersProbed(true);
        return;
      }
      const cancelled = /cancel/i.test(String(result.error || ""));
      const detail = describePluginAuthFailure(result);
      const message =
        lang === "ru"
          ? cancelled
            ? `Провайдер «${label}»: вход отменён.`
            : `Провайдер «${label}»: вход не удался — ${detail}`
          : cancelled
            ? `Provider “${label}”: sign-in cancelled.`
            : `Provider “${label}”: sign-in failed — ${detail}`;
      this.post({ type: "status", text: message });
      this.post({
        type: "providerAuthStatus",
        providerId: provider.id,
        signedIn: false,
        error: message,
      });
      return;
    }
    if (provider && provider.auth?.kind === "command") {
      // FR-AUT-06: `command` without `loginCommand` — honest hint (API-key
      // field), never a foreign device flow (parity with VS Code).
      const lang = resolveUiLanguage(getConfig().language);
      const label = provider.name || provider.id;
      this.post({
        type: "status",
        text:
          lang === "ru"
            ? `Провайдер «${label}»: скрипт входа не задан (auth.command.loginCommand) — введите API-ключ в Settings → Providers & Models.`
            : `Provider “${label}”: no sign-in script (auth.command.loginCommand) — paste the API key in Settings → Providers & Models.`,
      });
      this.post({ type: "showSettings", settingsCategory: "models" });
      return;
    }
    // keycloak-cli / Gennadiy (or no id): device flow against the row's own
    // SSO (FR-AUT-05), falling back to the synced global endpoint.
    await this.runGennadiyDeviceLogin(keycloakConfigFor(provider?.auth));
  }

  /** Map VS Code settings UI payload → global settings file. */
  /**
   * JetBrains/WebStorm parity with VS Code: open the same Keycloak device
   * form in the system browser (host.openExternal), then store tokens.
   */
  private async runGennadiyDeviceLogin(
    keycloak?: KeycloakDeviceConfig
  ): Promise<void> {
    // FR-AUT-05: the row's own SSO endpoint; the synced global is only for
    // rows without one.
    const endpoint = keycloak?.url ? keycloak : gennadiyKeycloakConfig();
    if (!endpoint.url) {
      // Nowhere to go — fail soft like VS Code (openGennadiyAuthLoginNative)
      // instead of building a relative URL and letting fetch throw
      // "Invalid URL".
      const lang = resolveUiLanguage(getConfig().language);
      this.post({
        type: "status",
        text:
          lang === "ru"
            ? "Gennadiy: не задан endpoint Keycloak — установите плагин с провайдером (auth.keycloak) или войдите через gennadiy auth login."
            : "Gennadiy: no Keycloak endpoint configured — install the provider plugin (auth.keycloak) or sign in with gennadiy auth login.",
      });
      return;
    }
    try {
      const start = await startKeycloakDeviceFlow(endpoint);
      // Same Keycloak form as VS Code — IDE opens the system browser
      // (sidecar → host.openExternal → BrowserUtil.browse).
      void headlessEnv.openExternal(start.verificationUriComplete);
      this.post({
        type: "status",
        text: `Gennadiy: ${gennadiyDeviceLoginHint(
          start,
          resolveUiLanguage(getConfig().language)
        )}.`,
      });
      const tokens = await pollKeycloakDeviceToken(start, endpoint);
      writeGennadiyAuthStore(tokens);
      writeGennadiyKeycloakEntry({
        access: tokens.access,
        refresh: tokens.refresh,
        expires: tokens.expires,
        email: tokens.email || undefined,
        accountId: tokens.accountId || undefined,
      });
      this.syncGennadiyTokenToSettingsFile(tokens.access);
      this.gennadiyExpiredNotified = false;
      this.post({
        type: "status",
        text: `Gennadiy: signed in${tokens.email ? ` (${tokens.email})` : ""}.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.post({
        type: "runFailed",
        text: `Gennadiy login failed: ${message}`,
      });
    }
  }

  /** One "session expired" status until the next successful sign-in. */
  private gennadiyExpiredNotified = false;

  /**
   * VS Code parity (`registerGennadiyRefreshHooks`): settings-file copy of
   * the token after each refresh, a re-login hint once the offline session
   * is gone, per-request keys for utility LLM calls.
   */
  private registerGennadiyRefreshHooks(): void {
    setGennadiyRefreshHooks({
      onRefreshed: (access) => {
        this.gennadiyExpiredNotified = false;
        this.syncGennadiyTokenToSettingsFile(access);
      },
      onRejected: () => {
        if (this.gennadiyExpiredNotified) {
          return;
        }
        this.gennadiyExpiredNotified = true;
        const lang = resolveUiLanguage(getConfig().language);
        this.post({
          type: "status",
          text:
            lang === "ru"
              ? "Gennadiy: сессия Keycloak истекла, автообновление токена невозможно. Войдите заново (gennadiy auth login)."
              : "Gennadiy: the Keycloak session has expired and the token cannot be refreshed. Sign in again (gennadiy auth login).",
        });
      },
    });
    // Utility calls know only the endpoint — the provider row supplies its
    // auth declaration (`keycloak-cli` or plugin `command`).
    setOpenAIApiKeyResolver(createProviderApiKeyResolver(findProviderByBaseUrl));
    // Keep the Keycloak offline session alive while the IDE is open
    // (sidecar lifetime; the timer is unref'd).
    startGennadiyKeepAlive({
      shouldRun: () =>
        getConfig().providers.some((p) => isGennadiyProvider(p)),
    });
  }

  private syncGennadiyTokenToSettingsFile(token: string): void {
    if (!token) {
      return;
    }
    const existing =
      (readJsonFile(this.opts.settingsPath) as Record<string, unknown>) || {};
    const agentPanel = (existing.agentPanel || {}) as Record<string, unknown>;
    const raw = agentPanel.providers ?? existing.providers;
    if (!Array.isArray(raw) || !raw.length) {
      return;
    }
    let changed = false;
    const next = raw.map((row) => {
      const r = row as Record<string, unknown>;
      if (
        !isGennadiyProvider({
          id: String(r?.id || ""),
          name: String(r?.name || ""),
          baseUrl: String(r?.baseUrl || ""),
          // The declared `auth` is what decides — same as the VS Code probe.
          auth: r?.auth as ProviderAuthDeclaration | undefined,
        })
      ) {
        return row;
      }
      if (String(r?.apiKey || "") === token) {
        return row;
      }
      changed = true;
      return { ...r, apiKey: token };
    });
    if (changed) {
      this.persistUiSettings({ providers: next });
    }
  }

  private persistUiSettings(settings: Record<string, unknown>): void {
    // Plugin-contributed providers/models are read-only: they come from the
    // plugin manifest and must never freeze into the settings file.
    const sanitized: Record<string, unknown> = { ...settings };
    for (const key of ["providers", "models"]) {
      const list = sanitized[key];
      if (Array.isArray(list)) {
        sanitized[key] = list.filter(
          (row) =>
            !(row &&
              typeof row === "object" &&
              String((row as Record<string, unknown>).pluginId || "").trim())
        );
      }
    }
    settings = sanitized;
    const existing =
      (readJsonFile(this.opts.settingsPath) as Record<string, unknown>) || {};
    const agentPanel: Record<string, unknown> = {
      ...((existing.agentPanel as object) || {}),
      ...settings,
    };
    // Flatten common keys for headless getConfiguration("agentPanel")
    const next: Record<string, unknown> = {
      ...existing,
      ...settings,
      agentPanel,
    };
    // Keep providers/models/defaultModel identical at top level and under
    // agentPanel — WebStorm settings.json uses both shapes.
    for (const key of ["providers", "models", "defaultModel", "baseUrl", "apiKey"]) {
      if (key in settings && key in agentPanel) {
        next[key] = agentPanel[key];
      }
    }
    try {
      writeJsonFileSync(this.opts.settingsPath, next);
    } catch (err) {
      logJsonWriteFailure(this.opts.settingsPath, err);
    }
  }

  private getSoundPrefs(): SoundPrefs {
    const file = readJsonFile(this.opts.settingsPath) as
      | Record<string, unknown>
      | undefined;
    return sanitizeSoundPrefs(file?.[SOUND_PREFS_SETTINGS_KEY]);
  }

  private async handleSoundFileRead(message: {
    requestId?: unknown;
    path?: unknown;
  }): Promise<void> {
    const requestId = String(message.requestId || "");
    const result = await readSoundFileDataUrl(String(message.path || ""));
    this.post({
      type: "soundFileData",
      requestId,
      ...(result.ok
        ? { ok: true, dataUrl: result.dataUrl }
        : { ok: false, error: result.error }),
    });
  }

  private buildSettingsPayload(): Record<string, unknown> {
    const config = getConfig();
    return {
      ...buildHarborSettingsPayloadCore(config),
      modes: this.serializeModes(),
      soundNotificationsPrefs: { ...this.getSoundPrefs() },
      workspaceName: path.basename(this.opts.workspaceRoot),
      figma: this.getFigmaStatusPayload(),
      providerConnStatuses: this.getProviderConnStatusesPayload(),
    };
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

  private getProviderConnStatusForModel(modelId: string): ProviderConnStatus {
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

  private isProviderStatusFresh(
    status: ProviderConnStatus | undefined
  ): boolean {
    if (!status || status.state === "unknown" || status.state === "connecting") {
      return false;
    }
    return Date.now() - status.updatedAt < PROVIDER_PROBE_TTL_MS;
  }

  private postProviderConnStatus(status: ProviderConnStatus): void {
    this.post({ type: "providerConnStatus", status });
  }

  private setProviderConnStatus(status: ProviderConnStatus): void {
    if (!status.providerId) {
      this.postProviderConnStatus(status);
      return;
    }
    this.providerConnStatuses.set(status.providerId, status);
    this.postProviderConnStatus(status);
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
      this.postProviderConnStatus({
        providerId: "",
        providerName: endpoint.providerName || "",
        state: "error",
        message: "No provider configured",
        updatedAt: Date.now(),
      });
      return;
    }
    const current = this.providerConnStatuses.get(providerId);
    if (!force && this.isProviderStatusFresh(current)) {
      this.postProviderConnStatus(current!);
      return;
    }
    void this.probeProvider(providerId, { force });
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
    applyHarborTlsPolicy(config.rejectUnauthorized);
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
      this.setProviderConnStatus({
        providerId,
        providerName: endpoint.providerName || providerId,
        state: "connecting",
        updatedAt: Date.now(),
      });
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

  private async handleListProviderModels(msg: {
    requestId?: unknown;
    providerId?: unknown;
    baseUrl?: unknown;
    apiKey?: unknown;
    rejectUnauthorized?: unknown;
  }): Promise<unknown> {
    const requestId = String(msg.requestId || "");
    const providerId = String(msg.providerId || "").trim();
    const config = getConfig();
    applyHarborTlsPolicy(config.rejectUnauthorized);
    const saved = config.providers.find((p) => p.id === providerId);
    const baseUrl = String(msg.baseUrl || saved?.baseUrl || "")
      .trim()
      .replace(/\/$/, "");
    const apiKey =
      typeof msg.apiKey === "string" ? msg.apiKey : saved?.apiKey || "";
    const rejectUnauthorized =
      typeof msg.rejectUnauthorized === "boolean"
        ? msg.rejectUnauthorized
        : config.rejectUnauthorized;

    const reply = (payload: {
      models?: ListedProviderModel[];
      error?: string;
    }) => {
      this.post({
        type: "providerModelsListed",
        requestId,
        providerId,
        models: payload.models || [],
        error: payload.error,
      });
    };

    if (!providerId) {
      reply({ error: "No provider id" });
      return { ok: false };
    }
    if (!baseUrl) {
      reply({ error: "No base URL" });
      return { ok: false };
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      PROVIDER_PROBE_TIMEOUT_MS
    );
    try {
      const client = getOpenAICompatibleClient(baseUrl, apiKey, {
        rejectUnauthorized,
        caBundlePath: config.caBundlePath,
      });
      const models = await client.listModels(controller.signal);
      reply({ models });
      return { ok: true };
    } catch (error) {
      const aborted =
        controller.signal.aborted ||
        (error instanceof Error &&
          (error.message === "aborted" || /abort/i.test(error.message)));
      const raw = error instanceof Error ? error.message : String(error);
      reply({ error: (aborted ? "Timeout" : raw).slice(0, 240) });
      return { ok: false, error: raw };
    } finally {
      clearTimeout(timer);
    }
  }

  private postSettingsPayload(): void {
    this.post({
      type: "settings",
      settings: this.buildSettingsPayload(),
    });
  }

  private postUiFontSize(): void {
    this.post({
      type: "uiFontSize",
      fontSize: getConfig().fontSize,
    });
  }

  private postUiAppearance(): void {
    const { theme, brightness, backdrop } = getConfig().appearance;
    this.post({
      type: "uiAppearance",
      appearanceTheme: theme,
      appearanceBrightness: brightness,
      appearanceBackdrop: backdrop,
    });
  }

  private readySeq = 0;
  private lastReadyAt = 0;
  /** Chat id last fully painted by onReady — debounce only same-chat repeats. */
  private lastReadyChatId = "";

  revealPanel(): Promise<unknown> {
    return this.onReady("panel", true);
  }

  private async onReady(surface: string, force = false): Promise<unknown> {
    if (surface !== "settings") {
      // `ready` с surface=panel — панель снова на чате (JetBrains закрывает
      // настройки через openChatSurface → ready panel).
      this.settingsScreenOpen = false;
    }
    // JetBrains JCEF may emit ready several times (load + host timer + panel retry).
    // Do NOT suppress when the active chat changed — otherwise switching agents
    // within 1.5s skips showChat and the webview keeps the previous (often empty) transcript.
    const now = Date.now();
    const activeChatId = this.store.activeChatId || "";
    if (
      !force &&
      now - this.lastReadyAt < 1500 &&
      surface !== "settings" &&
      activeChatId &&
      activeChatId === this.lastReadyChatId
    ) {
      return { ok: true, deduped: true };
    }
    this.lastReadyAt = now;
    this.lastReadyChatId = activeChatId;
    const seq = ++this.readySeq;
    await new Promise((r) => setTimeout(r, 30));
    if (seq !== this.readySeq) {
      return { ok: true, deduped: true };
    }
    this.reloadSettings();
    if (surface === "settings") {
      this.settingsScreenOpen = true;
      this.postSettingsPayload();
      this.postProviderAuthStatuses();
      this.post({ type: "showSettings" });
      this.postFigmaStatus();
      this.postMcpServersList();
      return { ok: true };
    }

    // Reopen the current transcript even when a turn finished during attachment
    // hydration. A newer navigation owns the panel if the chat changed.
    const activeUi = (): UiMessage[] => getActiveChat(this.store)?.uiMessages || this.uiMessages;
    let sourceUi: UiMessage[];
    let paintUi: UiMessage[];
    do {
      sourceUi = activeUi();
      paintUi = await this.enrichUiMessages(sourceUi.slice());
      if (seq !== this.readySeq || activeChatId !== (this.store.activeChatId || "")) {
        return { ok: true, deduped: true };
      }
    } while (sourceUi !== activeUi());

    this.acknowledgeViewedChatRunState(activeChatId);
    const models = this.modelsForUi();
    if (!this.selectedModel && models[0]) {
      this.selectedModel = models[0].id;
    }
    const meta = this.agentMeta();
    const busy = this.chatRunState.get(activeChatId) === "running";
    const gitBranch = this.opts.workspaceRoot
      ? await readCurrentBranch(this.opts.workspaceRoot)
      : undefined;
    const gitAvailable = this.opts.workspaceRoot
      ? await readIsGitRepo(this.opts.workspaceRoot)
      : false;
    this.post({
      type: "init",
      models,
      selectedModel: this.selectedModel,
      selectedMode: this.selectedMode,
      selectedTddMode: this.selectedTddMode,
      selectedReasoningEffort: this.selectedReasoningEffort,
      uiMessages: paintUi,
      busy,
      runStartedAt: this.chatRunStartedAtMs(this.store.activeChatId),
      canRegenerate: Boolean(this.getRegenerateState()),
      screen: this.store.screen || "chat",
      ...meta,
      contextUsed: this.contextTokens,
      contextMax: getContextWindow(this.selectedModel),
      contextBreakdown:
        this.chatContextBreakdown(this.store.activeChatId),
      lastPromptTokens:
        this.lastRequestUsage.get(this.store.activeChatId || "")
          ?.promptTokens || 0,
      lastCacheReadTokens:
        this.lastRequestUsage.get(this.store.activeChatId || "")
          ?.cacheReadTokens || 0,
      modes: this.serializeModes(),
      soundNotificationsPrefs: { ...this.getSoundPrefs() },
      harborHost: "jetbrains",
      fontSize: getConfig().fontSize,
      chatMaxWidth: getConfig().chatMaxWidth,
      appearanceTheme: getConfig().appearance.theme,
      appearanceBrightness: getConfig().appearance.brightness,
      appearanceBackdrop: getConfig().appearance.backdrop,
      gitBranch,
      gitAvailable,
      worktree: chatWorktreeView(this.store.chats[activeChatId]),
      providerConnStatus: this.getProviderConnStatusForModel(this.selectedModel),
      status: this.chatStatusState.get(this.store.activeChatId || "") || null,
    });
    this.postAgentsList();
    this.postSettingsPayload();
    this.postFigmaStatus();
    this.postMcpServersList();
    this.post({
      type: "showChat",
      models,
      selectedModel: this.selectedModel,
      selectedMode: this.selectedMode,
      selectedTddMode: this.selectedTddMode,
      selectedReasoningEffort: this.selectedReasoningEffort,
      uiMessages: paintUi,
      busy,
      runStartedAt: this.chatRunStartedAtMs(this.store.activeChatId),
      canRegenerate: Boolean(this.getRegenerateState()),
      ...meta,
      contextUsed: this.contextTokens,
      contextMax: getContextWindow(this.selectedModel),
      contextBreakdown:
        this.chatContextBreakdown(this.store.activeChatId),
      lastPromptTokens:
        this.lastRequestUsage.get(this.store.activeChatId || "")
          ?.promptTokens || 0,
      lastCacheReadTokens:
        this.lastRequestUsage.get(this.store.activeChatId || "")
          ?.cacheReadTokens || 0,
      status: this.chatStatusState.get(this.store.activeChatId || "") || null,
      gitBranch,
      gitAvailable,
      worktree: chatWorktreeView(this.store.chats[activeChatId]),
      providerConnStatus: this.getProviderConnStatusForModel(this.selectedModel),
      fontSize: getConfig().fontSize,
      chatMaxWidth: getConfig().chatMaxWidth,
      appearanceTheme: getConfig().appearance.theme,
      appearanceBrightness: getConfig().appearance.brightness,
      appearanceBackdrop: getConfig().appearance.backdrop,
    });
    const streamedText = this.streamingAssistantText.get(activeChatId);
    if (busy && streamedText) {
      this.post({ type: "assistantDelta", chatId: activeChatId, text: streamedText });
    }
    this.ensureAllProvidersProbed();
    this.scheduleScmRefresh([200, 800]);
    this.opts.onPanelReady?.();
    return { ok: true };
  }

  private modelLabel(modelId: string): string {
    const id = String(modelId || "").trim();
    if (!id) {
      return "—";
    }
    const config = getConfig();
    const row = config.models.find((m) => m.id === id);
    if (!row) {
      return id;
    }
    return modelDisplayLabel(row, config.providers) || id;
  }

  /** Label for the chat busy-line; empty so the webview omits `(—)`. */
  private statusModelLabel(modelId: string): string {
    const label = this.modelLabel(modelId);
    return !label || label === "—" ? "" : label;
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
      this.post({
        type: "status",
        chatId,
        text,
        hidden: nextHidden,
        phase,
        modelLabel: nextHidden ? undefined : modelLabel || undefined,
      });
    }
  }

  private isViewingChat(chatId: string | undefined): boolean {
    return Boolean(chatId) && this.store.activeChatId === chatId;
  }

  private setRunStateForChat(
    chatId: string,
    state?: ChatRunState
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

  /**
   * Chat is waiting for an `ask_question` answer — the rail shows it yellow.
   * `pending: false` clears the mark when the question is answered / dismissed.
   */
  markAskQuestionPending(chatId: string | undefined, pending: boolean): void {
    const id = String(chatId || "");
    if (!id) {
      return;
    }
    const had = this.chatQuestionPending.has(id);
    if (pending) {
      this.chatQuestionPending.add(id);
    } else {
      this.chatQuestionPending.delete(id);
    }
    if (had !== pending) {
      this.postAgentsList();
    }
  }

  private runStateForAgent(agentId: string): ChatRunState | "question" | "" {
    const agent = this.store.agents.find((item) => item.id === agentId);
    if (!agent) {
      return "";
    }
    const chatIds = getAgentChatIds(agent);
    if (chatIds.some((id) => this.chatQuestionPending.has(id))) {
      return "question";
    }
    const states = chatIds
      .map((id) => this.chatRunState.get(id))
      .filter((state): state is ChatRunState => Boolean(state));
    if (states.includes("running")) {
      return "running";
    }
    if (states.includes("error")) {
      return "error";
    }
    return states.includes("success") ? "success" : "";
  }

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

  private postAgentsList(): void {
    const lang = resolveUiLanguage(getConfig().language);
    const workspaceFolder = path.basename(this.opts.workspaceRoot);
    const agents = buildAgentsList(this.store).map((a) => {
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
    this.post({
      type: "agentsList",
      agents,
      archivedCount: buildArchiveList(this.store).length,
      activeAgentId: this.store.activeAgentId,
      screen: this.settingsScreenOpen ? "settings" : (this.store.screen || "chat"),
    });
    this.pendingDiff.scheduleIfStale();
  }

  private postArchiveList(): void {
    const lang = resolveUiLanguage(getConfig().language);
    const agents = buildArchiveList(this.store).map((a) => ({
      id: a.id,
      name: a.name,
      preview: a.preview,
      archivedAt: a.archivedAt,
      time: formatListTime(a.archivedAt, lang),
      ...(a.worktreeBranch
        ? {
            worktreeBranch: a.worktreeBranch,
            worktreePath: a.worktreePath,
            worktreeState: a.worktreeState,
          }
        : {}),
    }));
    this.post({
      type: "archiveList",
      agents,
    });
  }

  // ─── Worktree Sessions (SDD-WT-001) ──────────────────────────────────────

  /** Main workspace folder — fallback root for worktree resolution. */
  private worktreeFallbackRoot(): string {
    return this.opts.workspaceRoot || process.cwd();
  }

  private chatWorkspaceRoot(chatId: string | undefined): string {
    const id = String(chatId || "").trim();
    const chat = id ? this.store.chats[id] : undefined;
    return resolveChatRoots(chat, this.worktreeFallbackRoot()).repoRoot;
  }

  private postWorktreeState(chatId: string): void {
    const id = String(chatId || "").trim();
    this.post({
      type: "worktreeState",
      chatId: id,
      worktree: chatWorktreeView(this.store.chats[id]),
    });
  }

  private async attachWorktreeToChat(
    chat: ChatSession,
    baseRef?: string
  ): Promise<void> {
    const config = getConfig();
    const folder = this.opts.workspaceRoot;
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
      this.post({
        type: "status",
        chatId: chat.id,
        text: `Worktree not created: ${result.error || "git error"}`,
      });
    }
    this.persist();
    this.postAgentsList();
    this.postWorktreeState(chat.id);
  }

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
        this.persist();
        this.postWorktreeState(id);
      }
    }
    return this.chatWorkspaceRoot(id);
  }

  private async handleWorktreeAction(
    action: string,
    chatIdRaw: string | undefined,
    options?: { force?: boolean; deleteBranch?: boolean }
  ): Promise<unknown> {
    const chatId = String(chatIdRaw || this.store.activeChatId || "").trim();
    const chat = this.store.chats[chatId];
    const binding = chat?.worktree;
    if (!chat || !binding) {
      return { ok: false };
    }
    const fallback = this.worktreeFallbackRoot();
    const sendResult = (ok: boolean, message: string, needsForce?: boolean) => {
      this.post({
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
      return { ok: true, message: binding.path };
    }
    if (action === "openFolder" || action === "reveal") {
      if (!chatWorktreeUsable(chat) || !fs.existsSync(binding.path)) {
        sendResult(false, binding.error || "worktree is not available");
        return { ok: false };
      }
      // The JetBrains host opens the path through the IDE bridge; the sidecar
      // only reports it so the panel can copy/use it.
      sendResult(true, binding.path);
      return { ok: true, message: binding.path };
    }
    if (action === "merge") {
      const result = await mergeWorktreeForChat(chat, fallback);
      if (result.ok) {
        this.persist();
        this.postWorktreeState(chatId);
      }
      sendResult(result.ok, result.message);
      return { ok: result.ok, message: result.message };
    }
    if (action === "remove") {
      const result = await removeWorktreeForChat(chat, fallback, {
        force: options?.force,
        deleteBranch: options?.deleteBranch,
      });
      if (result.needsForce) {
        sendResult(false, result.message, true);
        return { ok: false, needsForce: true };
      }
      if (result.ok) {
        this.persist();
        this.postAgentsList();
      }
      this.postWorktreeState(chatId);
      sendResult(result.ok, result.message);
      return { ok: result.ok, message: result.message };
    }
    return { ok: false };
  }

  private notifyPreservedWorktrees(chatIds: readonly string[]): void {
    const bindings = worktreeBindingsOfChats(
      chatIds.map((id) => this.store.chats[id])
    );
    if (!bindings.length) {
      return;
    }
    this.post({
      type: "status",
      text: `Worktree(s) kept on disk — remove manually: ${bindings
        .map((b) => `${b.path} (${b.branch})`)
        .join("; ")}`,
    });
  }

  private async afterStoreMutation(opts?: {
    preferArchive?: boolean;
    showAgentsRail?: boolean;
  }): Promise<void> {
    ensureActiveVisible(this.store);
    this.hydrateFromActiveChat();
    this.persist();
    this.postAgentsList();
    if (opts?.preferArchive || this.store.screen === "archive") {
      this.store.screen = "archive";
      this.postArchiveList();
      this.post({ type: "showArchive" });
      return;
    }
    this.store.screen = "chat";
    // Bypass ready debounce so list/chat refresh after delete/archive.
    this.lastReadyAt = 0;
    await this.onReady("panel");
    if (opts?.showAgentsRail) {
      this.post({ type: "showAgents" });
    }
  }

  private async onArchiveAgent(agentId: string): Promise<unknown> {
    const agent = this.store.agents.find((a) => a.id === agentId);
    if (!agent || agent.archivedAt) {
      return { ok: false };
    }
    const chatIds = getAgentChatIds(agent);
    for (const id of chatIds) {
      if (this.chatRunState.get(id) === "running") {
        this.abortChatRun(id, "delete-agent");
      }
    }
    this.notifyPreservedWorktrees(chatIds);
    await discardChatSessions(chatIds);
    if (!archiveAgentInStore(this.store, agentId)) {
      return { ok: false };
    }
    retainChatSession(this.store.activeChatId);
    await this.afterStoreMutation({ showAgentsRail: true });
    return { ok: true };
  }

  private async onRestoreAgent(agentId: string): Promise<unknown> {
    if (!agentId || !restoreAgentInStore(this.store, agentId)) {
      return { ok: false };
    }
    this.store.screen = "archive";
    this.persist();
    this.postArchiveList();
    this.postAgentsList();
    this.post({ type: "showArchive" });
    return { ok: true };
  }

  /**
   * Checkpoint store housekeeping after chats are gone — best-effort and never
   * on the request path: the deleted chats' snapshots go in every workspace,
   * and chat directories this store no longer knows (deleted before this
   * cleanup existed) are orphans and go too.
   */
  private cleanupCheckpointsAfterChatDeletion(deletedChatIds: string[]): void {
    const ids = deletedChatIds.filter(Boolean);
    if (!ids.length) {
      return;
    }
    const cwd = this.opts.workspaceRoot || "";
    void sweepPiCheckpoints({
      deleteChatIds: ids,
      ...(cwd ? { cwd, liveChatIds: Object.keys(this.store.chats) } : {}),
    }).catch(() => undefined);
  }

  private async onDeleteAgent(agentId: string): Promise<unknown> {
    if (!agentId) {
      return { ok: false };
    }
    const preferArchive = this.store.screen === "archive";
    const agent = this.store.agents.find((a) => a.id === agentId);
    if (agent) {
      for (const id of getAgentChatIds(agent)) {
        if (this.chatRunState.get(id) === "running") {
          this.abortChatRun(id, "delete-agent");
        }
      }
      this.notifyPreservedWorktrees(getAgentChatIds(agent));
      await discardChatSessions(getAgentChatIds(agent));
    }
    if (!deleteAgentFromStore(this.store, agentId)) {
      return { ok: false };
    }
    this.cleanupCheckpointsAfterChatDeletion(agent ? getAgentChatIds(agent) : []);
    retainChatSession(this.store.activeChatId);
    await this.afterStoreMutation({
      preferArchive,
      showAgentsRail: !preferArchive,
    });
    return { ok: true };
  }

  private async onDeleteAllArchived(): Promise<unknown> {
    const archived = buildArchiveList(this.store);
    const ids: string[] = [];
    for (const item of archived) {
      const agent = this.store.agents.find((a) => a.id === item.id);
      if (!agent) {
        continue;
      }
      ids.push(...getAgentChatIds(agent));
    }
    this.notifyPreservedWorktrees(ids);
    await discardChatSessions(ids);
    const n = deleteAllArchivedAgentsFromStore(this.store);
    if (!n) {
      return { ok: true, deleted: 0 };
    }
    this.cleanupCheckpointsAfterChatDeletion(ids);
    retainChatSession(this.store.activeChatId);
    this.store.screen = "archive";
    ensureActiveVisible(this.store);
    this.hydrateFromActiveChat();
    this.persist();
    this.postAgentsList();
    this.postArchiveList();
    this.post({ type: "showArchive" });
    return { ok: true, deleted: n };
  }

  private async onDeleteBranch(chatId: string): Promise<unknown> {
    const agentId = this.store.activeAgentId;
    if (!agentId || !chatId) {
      return { ok: false };
    }
    // Match VS Code: stop a run on the branch being deleted, then flush.
    if (this.chatRunState.get(chatId) === "running") {
      this.abortChatRun(chatId, "delete-agent");
      this.post({ type: "stopped", chatId });
      this.post({ type: "idle", chatId });
    }
    this.flushActiveChatToStore();
    this.notifyPreservedWorktrees([chatId]);
    await discardChatSession(chatId);
    if (!deleteAgentBranch(this.store, agentId, chatId)) {
      return { ok: false };
    }
    this.cleanupCheckpointsAfterChatDeletion([chatId]);
    retainChatSession(this.store.activeChatId);
    this.chatRunState.delete(chatId);
    this.store.screen = "chat";
    this.hydrateFromActiveChat();
    this.persist();
    this.postAgentsList();
    // Bypass ready debounce and push a fresh showChat (branches) — JCEF OSR
    // otherwise keeps painting deleted fork pills.
    this.lastReadyAt = 0;
    await this.onReady("panel");
    return { ok: true };
  }

  private async onBranchFromMessage(messageIndex: number): Promise<unknown> {
    const agentId = this.store.activeAgentId;
    const fromChatId = this.store.activeChatId;
    if (!agentId || !fromChatId || !Number.isInteger(messageIndex)) {
      return { ok: false, error: "invalid" };
    }
    this.flushActiveChatToStore();
    const source = this.store.chats[fromChatId];
    const created = branchChatFromMessage(
      this.store,
      agentId,
      fromChatId,
      messageIndex,
      this.history.length
        ? this.history
        : Array.isArray(source?.history)
          ? source!.history
          : [],
      this.uiMessages.length
        ? this.uiMessages
        : Array.isArray(source?.uiMessages)
          ? source!.uiMessages
          : []
    );
    if (!created) {
      return { ok: false, error: "cannot branch" };
    }
    onActiveChatChanged({
      previousChatId: fromChatId,
      nextChatId: created.id,
      previousStillRunning: this.isChatRunning(fromChatId),
    });
    this.store.screen = "chat";
    this.hydrateFromActiveChat();
    this.persist();
    this.postAgentsList();
    this.lastReadyAt = 0;
    await this.onReady("panel");
    this.scheduleChatTitle(created.id);
    const config = getConfig();
    if (config.worktree.enabled) {
      await this.attachWorktreeToChat(
        this.store.chats[created.id] || created,
        baseRefForNewChat(source, config.worktree)
      );
    }
    return { ok: true, chatId: created.id };
  }

  private async onSwitchBranch(chatId: string): Promise<unknown> {
    if (!chatId) {
      return { ok: false };
    }
    if (chatId === this.store.activeChatId) {
      return { ok: true };
    }
    this.flushActiveChatToStore();
    const previousChatId = this.store.activeChatId;
    if (!switchAgentBranch(this.store, this.store.activeAgentId, chatId)) {
      return { ok: false };
    }
    onActiveChatChanged({
      previousChatId,
      nextChatId: chatId,
      previousStillRunning: this.isChatRunning(previousChatId),
    });
    this.store.screen = "chat";
    this.hydrateFromActiveChat();
    this.persist();
    if (this.acknowledgeViewedChatRunState(chatId)) {
      this.postAgentsList();
    }
    this.lastReadyAt = 0;
    await this.onReady("panel");
    return { ok: true };
  }

  private mergeEdits(edits: FileEditStat[]): FileEditStat[] {
    const map = new Map<string, FileEditStat>();
    for (const edit of edits) {
      const key = String(edit.path || "").trim();
      if (!key) {
        continue;
      }
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { ...edit, path: key });
        continue;
      }
      map.set(key, {
        path: key,
        created: prev.created || edit.created,
        added: prev.added + edit.added,
        removed: prev.removed + edit.removed,
      });
    }
    return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Same contract as VS Code publishReview: webview expects `{ files, showScm }`,
   * not raw `edits`.
   */
  private async publishReview(
    edits: FileEditStat[],
    chatId: string,
    runUiMessages: UiMessage[],
    lineEdits?: AgentLineEdits
  ): Promise<UiMessage[]> {
    const folder = this.opts.workspaceRoot;
    const unique = this.mergeEdits(edits)
      .map((e) => ({
        ...e,
        path: folder ? toRepoRelativePath(e.path, folder) || e.path : e.path,
      }))
      .filter((e) => Boolean(e.path));
    if (!unique.length) {
      return runUiMessages;
    }

    // Prefer live git dirty set so a turn that wrote then reverted does not
    // leave a permanent SCM strip (+N −M) with Commit/Discard.
    let remaining: FileEditStat[] = [];
    try {
      remaining = await resolveRemainingReviewFiles(
        unique.map((f) => f.path),
        folder
      );
    } catch {
      remaining = [];
    }
    const files = remaining.length ? remaining : unique;
    let showScm = remaining.length > 0;
    if (!showScm) {
      try {
        showScm = await hasUncommittedChanges(unique.map((f) => f.path));
      } catch {
        showScm = false;
      }
    }

    const nextUi = [
      ...runUiMessages,
      {
        role: "review" as const,
        // `lines` — собственные строки агента для «+N» в списке агентов.
        text: JSON.stringify({
          files,
          showScm,
          ...(lineEdits && Object.keys(lineEdits).length
            ? { lines: lineEdits }
            : {}),
        }),
      },
    ];
    touchChat(this.store, chatId, {
      uiMessages: nextUi,
      lastAgentEditedPaths: files.map((f) => f.path),
    });
    this.persist();
    if (this.store.activeChatId === chatId) {
      this.uiMessages = nextUi;
      this.post({
        type: "review",
        files,
        showScm,
        chatId,
      });
    }
    this.scheduleScmRefresh([400, 1200]);
    return nextUi;
  }

  private scheduleScmRefresh(delayMs: number | number[] = 400): void {
    const delays = Array.isArray(delayMs) ? delayMs : [delayMs];
    for (const ms of delays) {
      setTimeout(() => {
        void this.refreshReviewScmButtons();
      }, Math.max(0, ms));
    }
    this.pendingDiff.schedule(Math.max(800, ...delays));
  }

  private async refreshReviewScmButtons(): Promise<void> {
    if (this.store.screen && this.store.screen !== "chat") {
      return;
    }
    const chatId = this.store.activeChatId;
    if (!chatId || !this.store.chats[chatId]) {
      return;
    }

    // Prefer live snapshot when viewing this chat.
    let uiMessages =
      this.store.activeChatId === chatId
        ? [...this.uiMessages]
        : [...(this.store.chats[chatId]?.uiMessages || [])];

    const reviews: {
      paths: string[];
      showScm: boolean;
      files: FileEditStat[];
    }[] = [];
    let changed = false;

    for (let i = 0; i < uiMessages.length; i++) {
      const msg = uiMessages[i];
      if (msg.role !== "review") {
        continue;
      }
      let parsed: { files: FileEditStat[]; showScm: boolean };
      try {
        const data = JSON.parse(String(msg.text || "")) as
          | FileEditStat[]
          | { files?: FileEditStat[]; showScm?: boolean };
        if (Array.isArray(data)) {
          parsed = { files: data, showScm: false };
        } else {
          parsed = {
            files: Array.isArray(data.files) ? data.files : [],
            showScm: Boolean(data.showScm),
          };
        }
      } catch {
        continue;
      }
      if (!parsed.files.length) {
        continue;
      }
      const seedPaths = parsed.files.map((f) => f.path);
      const remaining = await resolveRemainingReviewFiles(
        seedPaths,
        this.opts.workspaceRoot
      );
      const showScm = remaining.length > 0;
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
        uiMessages[i] = {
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
      touchChat(this.store, chatId, {
        uiMessages: uiMessages.slice(-200),
      });
      this.persist();
      if (this.store.activeChatId === chatId) {
        this.uiMessages = uiMessages;
      }
    }

    if (reviews.length > 0) {
      this.post({ type: "scmButtons", reviews, chatId });
    } else {
      // Explicitly clear composer SCM strip when no review cards remain dirty.
      this.post({ type: "scmButtons", reviews: [], chatId });
    }
  }

  /** Сообщение в ленту чата (store + текущая лента, если чат открыт). */
  private appendUiToChat(
    chatId: string,
    message: UiMessage,
    post: boolean
  ): void {
    const chat = this.store.chats[chatId];
    if (!chat) {
      return;
    }
    const next = [...(chat.uiMessages || []), message].slice(-200);
    touchChat(this.store, chatId, { uiMessages: next });
    if (this.isViewingChat(chatId)) {
      this.uiMessages = next;
    }
    this.persist();
    if (post && this.isViewingChat(chatId)) {
      this.post({ type: "append", ...message, chatId });
    }
  }

  /**
   * «Закоммитить» в WebStorm — тот же детерминированный commit + push, что в
   * VS Code (agentPanelProvider.handleCommitAndPush): живой вывод хуков в
   * статусе, push в фоне после коммита.
   */
  private async onCommitAndPush(rawPaths: unknown[]): Promise<unknown> {
    const chatId = this.store.activeChatId;
    const lang = resolveUiLanguage(getConfig().language);
    if (!chatId || !this.store.chats[chatId]) {
      this.post({ type: "idle", chatId });
      return { ok: false, error: "no chat" };
    }
    if (this.chatRuns.has(chatId)) {
      this.post({
        type: "status",
        chatId,
        text:
          lang === "ru"
            ? "Дождитесь завершения текущего ответа."
            : "Wait for the current response to finish.",
        hidden: false,
      });
      return { ok: false, error: "busy" };
    }
    const paths = rawPaths.map((p) => String(p || "").trim()).filter(Boolean);
    const controller = new AbortController();
    this.chatRuns.set(chatId, controller);
    this.chatRunStartedAt.set(chatId, Date.now());
    const isCurrent = (): boolean => this.chatRuns.get(chatId) === controller;
    this.setRunStateForChat(chatId, "running");
    this.setStatusForChat(
      chatId,
      lang === "ru" ? "Коммичу…" : "Committing…",
      false,
      "running"
    );
    let stepSeq = 0;
    try {
      const result = await commitAndPushPaths(paths, {
        signal: controller.signal,
        // Чат свободен сразу после коммита; итог push придёт отдельно.
        backgroundPush: true,
        onPhase: (detail) => {
          if (isCurrent()) {
            this.setStatusForChat(chatId, detail, false, "running");
          }
        },
        onStep: (step) => {
          if (isCurrent()) {
            this.appendUiToChat(chatId, commitStepToUiMessage(step, stepSeq++), true);
          }
        },
      });
      if (!isCurrent()) {
        return { ok: false, aborted: true };
      }
      this.setStatusForChat(chatId, "", true);
      this.appendUiToChat(
        chatId,
        { role: "assistant", text: result.answer },
        false
      );
      this.setRunStateForChat(chatId, result.ok ? "success" : "error");
      this.post({ type: "assistantDone", text: result.answer, chatId });
      if (this.isViewingChat(chatId)) {
        this.postRegenerateState();
      }
      this.post({
        type: "runFinished",
        outcome: result.ok ? "success" : "error",
        chatId,
      });
      this.opts.onVfsRefresh?.(paths);
      this.scheduleScmRefresh();
      if (result.push) {
        void result.push.then(
          (outcome) => this.reportBackgroundPush(chatId, outcome),
          (error) =>
            this.reportBackgroundPush(chatId, {
              ok: false,
              answer:
                lang === "ru"
                  ? `Push не удался: ${error instanceof Error ? error.message : String(error)}`
                  : `Push failed: ${error instanceof Error ? error.message : String(error)}`,
              step: { command: "git push", ok: false },
            })
        );
      }
      return { ok: result.ok, answer: result.answer };
    } catch (err) {
      if (!isCurrent()) {
        return { ok: false, aborted: true };
      }
      const message = err instanceof Error ? err.message : String(err);
      const answer =
        lang === "ru"
          ? `Не удалось закоммитить и запушить: ${message}`
          : `Failed to commit and push: ${message}`;
      this.setStatusForChat(chatId, "", true);
      this.appendUiToChat(chatId, { role: "error", text: answer }, true);
      this.setRunStateForChat(chatId, "error");
      return { ok: false, error: message };
    } finally {
      if (isCurrent()) {
        this.chatRuns.delete(chatId);
        this.chatRunStartedAt.delete(chatId);
        this.post({ type: "idle", chatId });
      }
    }
  }

  /** Итог фонового push — в ленту, если в чате сейчас не идёт новый ответ. */
  private reportBackgroundPush(
    chatId: string,
    outcome: CommitPushOutcome
  ): void {
    this.scheduleScmRefresh();
    if (this.store.chats[chatId] && !this.isChatRunning(chatId)) {
      this.appendUiToChat(
        chatId,
        { role: "assistant", text: outcome.answer },
        true
      );
    }
  }

  private flushActiveChatToStore(): void {
    const chatId = this.store.activeChatId;
    if (!chatId || !this.store.chats[chatId]) {
      return;
    }
    // While a turn owns this chat, syncRunChat already wrote history/uiMessages.
    // Flushing this.uiMessages on switch can stomp that with a stale snapshot.
    const running = this.chatRunState.get(chatId) === "running";
    touchChat(this.store, chatId, {
      selectedModel: this.selectedModel,
      selectedMode: this.selectedMode,
      selectedReasoningEffort: this.selectedReasoningEffort,
      tddMode: this.selectedTddMode,
      contextTokens: this.contextTokens,
      ...(running
        ? {}
        : {
            history: this.history,
            uiMessages: this.uiMessages,
          }),
    } as Partial<ChatSession>);
    this.persist();
  }

  private isChatRunning(chatId: string | undefined): boolean {
    return Boolean(chatId && this.chatRuns.has(chatId));
  }

  /** In-flight run start (ms) for the live stopwatch restore, 0 when idle. */
  private chatRunStartedAtMs(chatId: string | undefined): number {
    return (chatId && this.chatRunStartedAt.get(chatId)) || 0;
  }

  /**
   * Abort and deregister the live turn of one chat (VS Code parity).
   * Leaves runs of other chats untouched.
   */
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
      this.chatRunStartedAt.delete(chatId);
      this.streamingAssistantText.delete(chatId);
      controller.abort(reason);
    }
    // Clear the rail loader immediately — do not wait for the async turn catch.
    if (this.chatRunState.get(chatId) === "running") {
      this.setRunStateForChat(chatId);
    }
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
    HarborHeadless.resetIdeTerminalSnapshot();
  }

  private async onNewAgent(): Promise<unknown> {
    this.settingsScreenOpen = false;
    this.flushActiveChatToStore();
    const { agent, chat } = createEmptyAgent(this.selectedModel);
    this.syncSessionForChatSwitch(chat.id);
    this.store.agents.unshift(agent);
    this.store.chats[chat.id] = chat;
    this.store.activeAgentId = agent.id;
    this.store.activeChatId = chat.id;
    this.store.screen = "chat";
    this.hydrateFromActiveChat();
    this.persist();
    this.postAgentsList();
    if (getConfig().worktree.enabled) {
      await this.attachWorktreeToChat(this.store.chats[chat.id] || chat);
    }
    this.lastReadyAt = 0;
    this.lastReadyChatId = "";
    await this.onReady("panel");
    return { ok: true };
  }

  private async onRenameAgent(agentId: string, name: string): Promise<unknown> {
    const agent = this.store.agents.find((a) => a.id === agentId);
    const next = String(name || "").trim();
    if (!agent || !next) {
      return { ok: false };
    }
    applyAgentName(this.store, agent.id, next, "user");
    this.persist();
    this.postAgentsList();
    const renamed: Record<string, unknown> = {
      type: "agentRenamed",
      agentId: agent.id,
      name: agent.name,
    };
    if (agent.id === this.store.activeAgentId) {
      renamed.branches = buildBranchesList(this.store, agent.id);
    }
    this.post(renamed);
    return { ok: true };
  }

  /** Копия агента (текущая ветка) — открывается сразу. */
  private async onDuplicateAgent(agentId: string): Promise<unknown> {
    // Живой чат → store, чтобы копия получила последние сообщения.
    this.flushActiveChatToStore();
    const config = getConfig();
    const sourceAgent = this.store.agents.find((a) => a.id === agentId);
    const sourceChat = sourceAgent
      ? this.store.chats[sourceAgent.chatId]
      : undefined;
    const suffix =
      resolveUiLanguage(config.language) === "ru" ? " (копия)" : " (copy)";
    const created = duplicateAgentInStore(this.store, agentId, suffix);
    if (!created) {
      return { ok: false };
    }
    this.persist();
    this.postAgentsList();
    const opened = await this.onOpenAgent(created.agent.id);
    if (config.worktree.enabled) {
      await this.attachWorktreeToChat(
        this.store.chats[created.chat.id] || created.chat,
        baseRefForNewChat(sourceChat, config.worktree)
      );
    }
    return opened;
  }

  private async onOpenAgent(agentId: string): Promise<unknown> {
    const agent = this.store.agents.find((a) => a.id === agentId);
    if (!agent) {
      return { ok: false, error: "agent not found" };
    }
    this.settingsScreenOpen = false;
    this.flushActiveChatToStore();
    this.syncSessionForChatSwitch(agent.chatId);
    this.store.activeAgentId = agent.id;
    this.store.activeChatId = agent.chatId;
    this.store.screen = "chat";
    this.hydrateFromActiveChat();
    this.persist();
    if (this.acknowledgeViewedChatRunState(agent.chatId)) {
      this.postAgentsList();
    }
    // Force showChat even if another ready fired recently (agent switch).
    this.lastReadyAt = 0;
    this.lastReadyChatId = "";
    await this.onReady("panel");
    return { ok: true };
  }

  private historyContentText(content: ChatMessage["content"] | undefined): string {
    if (!content) {
      return "";
    }
    if (typeof content === "string") {
      return content;
    }
    if (!Array.isArray(content)) {
      return "";
    }
    return content
      .map((part) =>
        part && typeof part === "object" && (part as { type?: string }).type === "text"
          ? String((part as { text?: string }).text || "")
          : "[image]"
      )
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
    const attachments = (uiUser.attachments || []) as MessageAttachment[];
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

  private postRegenerateState(): void {
    this.post({
      type: "regenerateState",
      canRegenerate: Boolean(this.getRegenerateState()),
      selectedModel: this.selectedModel,
    });
  }

  /**
   * Shared abort finalizer for a chat turn. Cleans up transient (in-progress)
   * tool rows so reload does not show stuck spinners, marks the todo plan card
   * as cancelled, persists the snapshot, and posts stopped/idle to the webview.
   */
  private finalizeAbortedTurn(
    chatId: string,
    uiMessages: UiMessage[],
    transientStart: number,
    snapshot: {
      history: ChatMessage[];
      selectedModel: string;
      selectedMode: string;
      contextTokens: number;
      lastAgentEditedPaths?: string[];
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
    // SDD-HIST-001 (Д-3/FR-HST-02, VS Code parity): слот хода финализируется
    // на ЛЮБОМ терминальном пути — частичный ответ прерванного хода не
    // выбрасывается, под ним abort-notice (US-1).
    fillAbortedTurnSlot(snapshot.history, snapshot.turnSlot, {
      userText: snapshot.userText,
      lang,
      code: signalCode,
    });
    // A newer run already owns this chat (Stop → immediate resend, edit+rerun):
    // its snapshot, run state and webview busy belong to it — ours must not
    // clobber them. SDD-HIST-001 (Д-3): но транскрипт дозаписываем дельтой по
    // своему слоту (обмен больше не выбрасывается), webview молчит.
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
    // Find and remove the todo plan card (may be anywhere in the array).
    const todoIx = uiMessages.findIndex(
      (m) =>
        m.role === "tool" &&
        m.step?.kind === "todo" &&
        m.step.stepId === TODO_STEP_ID
    );
    const todoBefore = todoIx >= 0 ? uiMessages[todoIx] : undefined;
    if (todoIx >= 0) {
      uiMessages.splice(todoIx, 1);
    }
    // Spec progress survives Stop (last known progress -> «not finished»).
    const specIx = uiMessages.findIndex(
      (m) =>
        m.role === "tool" &&
        m.step?.kind === "spec" &&
        m.step.stepId === SPEC_PROGRESS_STEP_ID
    );
    const specBefore = specIx >= 0 ? uiMessages[specIx] : undefined;
    if (specIx >= 0) {
      uiMessages.splice(specIx, 1);
    }

    // Drop all transient (in-progress) tool rows produced by this turn.
    uiMessages.splice(transientStart);
    if (specBefore?.step) {
      uiMessages.push(specBefore);
      if (this.store.activeChatId === chatId) {
        this.post({
          type: "step",
          chatId,
          ...specBefore.step,
        });
      }
    }

    // onAssistant is gated on !aborted — surface the stop reason here.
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
    const lastUi = uiMessages[uiMessages.length - 1];
    if (
      !(
        lastUi?.role === "assistant" &&
        String(lastUi.text || "").trim() === abortNotice
      )
    ) {
      uiMessages.push({ role: "assistant", text: abortNotice });
      if (this.store.activeChatId === chatId) {
        this.post({
          type: "assistantDone",
          chatId,
          text: abortNotice,
        });
      }
    }

    // Re-append the todo card with cancelled status.
    if (todoBefore?.step) {
      const cancelledPreview =
        lang === "ru" ? "Отменено пользователем" : "Cancelled by user";
      uiMessages.push({
        ...todoBefore,
        step: {
          ...todoBefore.step,
          status: "error",
          resultPreview: cancelledPreview,
        },
      });

      // Post the cancelled card to the live webview.
      if (this.store.activeChatId === chatId) {
        this.post({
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

    // Persist the cleaned snapshot.
    touchChat(this.store, chatId, {
      history: snapshot.history,
      uiMessages,
      selectedModel: snapshot.selectedModel,
      selectedMode: snapshot.selectedMode,
      lastAgentEditedPaths: snapshot.lastAgentEditedPaths,
      contextTokens: snapshot.contextTokens,
    });
    this.persist();
    if (this.store.activeChatId === chatId) {
      this.history = snapshot.history;
      this.uiMessages = uiMessages;
      this.contextTokens = snapshot.contextTokens;
    }

    // Clear run-state and notify the webview.
    this.setRunStateForChat(chatId);
    if (this.store.activeChatId === chatId) {
      this.postRegenerateState();
      this.post({ type: "stopped", chatId });
      this.post({ type: "idle", chatId });
    }
  }

  /**
   * SDD-HIST-001 (Д-3/FR-HST-02, VS Code parity): дельта-запись слота
   * superseded-хода — заменяем свой assistant-слот в store по индексу пары,
   * зафиксированному на старте хода, а не перезаписываем историю wholesale:
   * чужой хвост (нового раннера) не трогается. Защита таймаут-фолбэка
   * сериализации.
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
    if (this.store.activeChatId === chatId && Array.isArray(this.history)) {
      targets.add(this.history);
    }
    for (const target of targets) {
      fillTurnSlot(target, turnSlot, text, { userText });
    }
    this.persist();
  }

  private async onEditUserMessage(msg: {
    index?: unknown;
    userOrdinal?: unknown;
    text?: unknown;
    model?: unknown;
    agentMode?: unknown;
    reasoningEffort?: unknown;
    attachments?: unknown;
  }): Promise<unknown> {
    const index = resolveEditUserIndex(
      this.uiMessages,
      msg.index,
      msg.userOrdinal
    );
    const nextText = String(msg.text || "").trim();
    const target = index >= 0 ? this.uiMessages[index] : undefined;
    if (!target || target.role !== "user") {
      this.postRegenerateState();
      this.post({ type: "idle", chatId: this.store.activeChatId });
      return { ok: false, error: "bad index" };
    }

    let attachments: MessageAttachment[] = [];
    try {
      attachments = await this.persistTurnAttachments(
        Array.isArray(msg.attachments) ? msg.attachments : target.attachments
      );
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : String(error);
      this.post({
        type: "runFailed",
        text: messageText,
        chatId: this.store.activeChatId,
      });
      this.post({ type: "idle", chatId: this.store.activeChatId });
      return { ok: false, error: messageText };
    }
    if (!nextText && !attachments.length) {
      this.postRegenerateState();
      this.post({ type: "idle", chatId: this.store.activeChatId });
      return { ok: false, error: "empty" };
    }

    let userOrdinal = 0;
    for (let i = 0; i < index; i++) {
      if (this.uiMessages[i]?.role === "user") {
        userOrdinal += 1;
      }
    }

    this.abortChatRun(this.store.activeChatId, "edit-message");

    const agentMode = String(msg.agentMode || this.selectedMode || "auto");
    const model =
      String(msg.model || "").trim() ||
      this.selectedModel ||
      getConfig().defaultModel;
    this.selectedModel = model;
    this.selectedMode = agentMode;
    this.history = this.history.slice(0, Math.max(0, userOrdinal * 2));
    this.uiMessages = this.uiMessages.slice(0, index);
    const uiMsg: UiMessage = {
      role: "user",
      text: nextText,
      mode: agentMode,
      ts: Date.now(),
    };
    if (attachments.length) {
      uiMsg.attachments = attachments.map(stripAttachmentPayload);
    }
    this.uiMessages.push(uiMsg);
    this.lastTurnModel = "";
    this.contextTokens = 0;
    if (this.store.activeChatId) {
      touchChat(this.store, this.store.activeChatId, {
        history: this.history,
        uiMessages: this.uiMessages,
        selectedModel: model,
        selectedMode: agentMode,
        contextTokens: 0,
        contextBreakdown: undefined,
      });
      this.persist();
    }
    this.post({
      type: "messagesReplaced",
      // Stored attachments carry no bytes — re-add image previews like the
      // VS Code host, or every image in the chat repaints as a file chip.
      uiMessages: await this.enrichUiMessages(this.uiMessages),
      selectedModel: this.selectedModel,
      canRegenerate: false,
      chatId: this.store.activeChatId,
    });
    return this.onSend({
      text: nextText,
      model,
      agentMode,
      reasoningEffort: msg.reasoningEffort,
      attachments,
      hideUser: true,
      resetSession: true,
    });
  }

  private async onRegenerate(msg: {
    agentMode?: unknown;
    reasoningEffort?: unknown;
  }): Promise<unknown> {
    const state = this.getRegenerateState();
    if (!state) {
      this.postRegenerateState();
      this.post({ type: "idle", chatId: this.store.activeChatId });
      return { ok: false, error: "cannot regenerate" };
    }
    this.abortChatRun(this.store.activeChatId, "regenerate");
    this.history = state.history;
    this.uiMessages = state.uiMessages;
    this.selectedModel = state.model;
    const agentMode = String(msg.agentMode || this.selectedMode || "auto");
    this.selectedMode = agentMode;
    if (this.store.activeChatId) {
      touchChat(this.store, this.store.activeChatId, {
        history: this.history,
        uiMessages: this.uiMessages,
        selectedModel: this.selectedModel,
        selectedMode: agentMode,
      });
      this.persist();
    }
    this.post({
      type: "messagesReplaced",
      // Stored attachments carry no bytes — re-add image previews like the
      // VS Code host, or every image in the chat repaints as a file chip.
      uiMessages: await this.enrichUiMessages(this.uiMessages),
      selectedModel: this.selectedModel,
      canRegenerate: false,
      chatId: this.store.activeChatId,
    });
    return this.onSend({
      text: state.userText,
      model: state.model,
      agentMode,
      reasoningEffort: msg.reasoningEffort,
      attachments: state.attachments,
      hideUser: true,
      resetSession: true,
    });
  }

  private async persistTurnAttachments(
    incoming: unknown
  ): Promise<MessageAttachment[]> {
    if (!Array.isArray(incoming) || !incoming.length) {
      return [];
    }
    return persistIncomingAttachments(
      incoming as IncomingAttachment[],
      HarborHeadless.getExtensionContext().storageUri as never
    );
  }

  /** VS Code parity: отдать панели сохранённые вложения с превью. */
  private async postAttachmentsAdded(
    attachments: MessageAttachment[]
  ): Promise<void> {
    if (!attachments.length) {
      return;
    }
    const enriched = await enrichAttachmentsForUi(
      attachments,
      this.storageUri()
    );
    this.post({ type: "attachmentsAdded", attachments: enriched });
  }

  private postAttachmentError(error: unknown): string {
    const text = error instanceof Error ? error.message : String(error);
    this.post({ type: "status", text });
    return text;
  }

  /** Байты вложений из панели: picker (input[type=file]), drop, буфер. */
  private async handleAttachFiles(
    incoming: IncomingAttachment[]
  ): Promise<{ ok: boolean; count: number; error?: string }> {
    try {
      const persisted = await persistIncomingAttachments(
        incoming,
        this.storageUri()
      );
      await this.postAttachmentsAdded(persisted);
      return { ok: true, count: persisted.length };
    } catch (error) {
      return { ok: false, count: 0, error: this.postAttachmentError(error) };
    }
  }

  /**
   * Drop с file://-URI без байтов. Нечитаемые пути (временный файл миниатюры
   * macOS) отдаём панели обратно через attachUrisEmpty — она прикрепит свои
   * File-байты через attachFiles.
   */
  private async handleAttachUris(
    uris: string[],
    dropId?: string
  ): Promise<{ ok: boolean; count: number; error?: string }> {
    try {
      const fromUris = uris.length ? await attachmentsFromUris(uris) : [];
      if (fromUris.length) {
        const persisted = await persistIncomingAttachments(
          fromUris as IncomingAttachment[],
          this.storageUri()
        );
        if (persisted.length) {
          await this.postAttachmentsAdded(persisted);
          return { ok: true, count: persisted.length };
        }
      }
    } catch (error) {
      return { ok: false, count: 0, error: this.postAttachmentError(error) };
    }
    this.post({
      type: "attachUrisEmpty",
      ...(dropId ? { dropId } : {}),
    });
    return { ok: true, count: 0 };
  }

  /**
   * Сериализация запусков чата (SDD-HIST-001, FR-HST-03) — VS Code parity:
   * каждый запуск резолвит `settled` в `finally` после терминального персиста.
   */
  private readonly chatRunSerializer = new ChatRunSerializer();

  private async onSend(msg: {
    text?: unknown;
    model?: unknown;
    agentMode?: unknown;
    reasoningEffort?: unknown;
    tddMode?: unknown;
    attachments?: unknown;
    hideUser?: unknown;
    resetSession?: unknown;
    /** Optional explicit chat (scheduler background runs); defaults to active. */
    chatId?: unknown;
  }): Promise<unknown> {
    const text = String(msg.text || "").trim();
    const targetChatId =
      String(msg.chatId || "").trim() || this.store.activeChatId || "";
    if (this.chatRuns.has(targetChatId)) {
      // The webview renders the user bubble optimistically before this RPC
      // returns; a silent rejection ghosts the message with no feedback.
      const lang = resolveUiLanguage(getConfig().language);
      this.post({
        type: "runFailed",
        text:
          lang === "ru"
            ? "Предыдущий ход ещё выполняется — сначала остановите его"
            : "Previous turn is still running — stop it first",
        chatId: targetChatId,
      });
      return { ok: false, error: "busy" };
    }

    let attachments: MessageAttachment[] = [];
    try {
      attachments = await this.persistTurnAttachments(msg.attachments);
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : String(error);
      this.post({
        type: "runFailed",
        text: messageText,
        chatId: targetChatId,
      });
      this.post({ type: "idle", chatId: targetChatId });
      return { ok: false, error: messageText };
    }
    if (!text && !attachments.length) {
      return { ok: false, error: "empty" };
    }

    const runChatId = targetChatId;
    if (!runChatId || !this.store.chats[runChatId]) {
      return { ok: false, error: "no chat" };
    }
    const activeAtStart = this.store.activeChatId === runChatId;

    const sourceChat = this.store.chats[runChatId];
    const model =
      String(msg.model || "").trim() ||
      (activeAtStart ? this.selectedModel : sourceChat.selectedModel) ||
      sourceChat.selectedModel ||
      getConfig().defaultModel;
    const agentMode = String(
      msg.agentMode ||
        (activeAtStart ? this.selectedMode : sourceChat.selectedMode) ||
        sourceChat.selectedMode ||
        "auto"
    );
    // Auto: resolve the engine per turn (VS Code parity, src/autoMode.ts).
    // agentMode stays "auto" for the picker/store; runs carry a concrete id.
    // Context: the previous user turn from the same UI transcript the run
    // snapshot takes below (the current bubble is pushed later — edit /
    // regenerate may already hold it, previousUserTurn skips that one).
    const autoResolvedMode =
      agentMode.toLowerCase() === AUTO_MODE_ID
        ? resolveAutoMode(
            text,
            previousUserTurn(
              activeAtStart ? this.uiMessages : sourceChat.uiMessages || [],
              text
            )
          )
        : undefined;
    const runModeId = autoResolvedMode || agentMode;
    const reasoningEffort = String(
      msg.reasoningEffort ||
        (activeAtStart
          ? this.selectedReasoningEffort
          : sourceChat.selectedReasoningEffort) ||
        sourceChat.selectedReasoningEffort ||
        ""
    );
    const tddMode =
      msg.tddMode !== undefined
        ? msg.tddMode === true
        : (activeAtStart ? this.selectedTddMode : sourceChat.tddMode === true) ||
          sourceChat.tddMode === true;
    if (this.store.activeChatId === runChatId) {
      this.selectedModel = model;
      this.selectedMode = agentMode;
      this.selectedTddMode = tddMode;
    }

    // Warm the provider key before the gateway call (VS Code parity). The Pi
    // proxy resolves it per request too; this only removes a cold first call.
    const modelEndpoint = resolveModelEndpoint(model);
    await resolveProviderApiKey({
      id: modelEndpoint.providerId || "",
      baseUrl: modelEndpoint.baseUrl,
      apiKey: modelEndpoint.apiKey,
      auth: modelEndpoint.auth,
    });

    // Own the run before the first syncRunChat call — syncRunChat checks
    // runActive(), and runActive must already be initialized there (TDZ).
    // Replaces any zombie run still registered for this chat.
    // SDD-HIST-001 (FR-HST-03, VS Code parity): запуски чата сериализованы —
    // после abort старого хода дожидаемся его терминального персиста
    // (bounded wait ~2 с, NFR-05) и только затем снапшотим копии.
    const turnTicket = this.chatRunSerializer.begin(runChatId);
    const ac = new AbortController();
    /** False after Stop (signal.aborted) or after a newer run replaced us. */
    const runActive = (): boolean =>
      !ac.signal.aborted && this.chatRuns.get(runChatId) === ac;
    this.abortChatRun(runChatId, "new-run");
    this.chatRuns.set(runChatId, ac);
    this.chatRunStartedAt.set(runChatId, Date.now());
    retainChatSession(runChatId);
    const drain = await turnTicket.awaitPrevious();
    if (drain.timedOut) {
      logTimingLine(
        `[turn] chat=${String(runChatId).slice(0, 12)} drain wait timed out after ${drain.waitedMs} ms — стартуем без дозаписи предыдущего хода (SDD-HIST-001)`
      );
    }

    // Copies pinned to runChatId — do not re-read this.history after awaits.
    let runHistory = (
      this.store.activeChatId === runChatId
        ? this.history
        : sourceChat.history || []
    ).slice() as ChatMessage[];
    // SDD-HIST-001 (FR-HST-01): индекс assistant-слота текущего хода — пара
    // `[user, ""]` коммитится ниже синхронно на старте, терминальные пути
    // заполняют слот по этому индексу (VS Code parity: agentPanelProvider.ts).
    let runTurnSlot = -1;
    let runUiMessages = [
      ...(this.store.activeChatId === runChatId
        ? this.uiMessages
        : sourceChat.uiMessages || []),
    ];
    let runContextTokens =
      this.store.activeChatId === runChatId
        ? this.contextTokens
        : typeof sourceChat.contextTokens === "number"
          ? sourceChat.contextTokens
          : 0;

    const syncRunChat = (): void => {
      if (!runActive()) return;
      const chat = this.store.chats[runChatId];
      if (!chat) {
        return;
      }
      touchChat(this.store, runChatId, {
        history: runHistory,
        uiMessages: runUiMessages,
        selectedModel: model,
        selectedMode: agentMode,
        contextTokens: runContextTokens,
      });
      this.persist();
      // Keep live snapshot only while this chat is still open.
      if (this.store.activeChatId === runChatId) {
        this.history = runHistory;
        this.uiMessages = runUiMessages;
        this.contextTokens = runContextTokens;
      }
    };

    const postToRun = (message: Record<string, unknown>): void => {
      // VS Code parity (postToRunChat): stream only into the chat being
      // viewed. Background runs update the store via syncRunChat and the
      // rail via agentsList; the webview repaints them on switch.
      if (this.store.activeChatId !== runChatId) {
        return;
      }
      this.post({ ...message, chatId: runChatId });
    };

    if (!msg.hideUser) {
      const userUi: UiMessage = {
        role: "user",
        text,
        mode: agentMode,
        ts: Date.now(),
      };
      if (autoResolvedMode) {
        userUi.autoResolvedMode = autoResolvedMode;
      }
      const attachmentsForUi = attachments.map(stripAttachmentPayload);
      if (attachmentsForUi.length) {
        userUi.attachments = attachmentsForUi;
      }
      // Persist immediately (webview already showed the bubble). Otherwise
      // switching chats before the turn finishes drops the user message.
      runUiMessages = [...runUiMessages, userUi];
      syncRunChat();
    }

    // SDD-HIST-001 (FR-HST-01): пара текущего хода `[user, assistant-слот]`
    // пишется в историю синхронно на старте — до первого await, вместе с
    // user-буллом UI (VS Code parity: agentPanelProvider.ts).
    runTurnSlot = commitTurnPair(runHistory, text);
    syncRunChat();

    // Index after which all UI messages are transient (produced by the
    // current turn). Used by finalizeAbortedTurn to splice them out on Stop.
    const runTransientStart = runUiMessages.length;

    const editedPaths: string[] = [];
    let assistantText = "";
    const runStartedAt = Date.now();
    /**
     * Headless runs do not persist tool steps into uiMessages (JetBrains
     * MVP) — keep the last in-group step so the success path can repost it
     * with the run duration stamp for the «выполнено · … · 18,6 с» summary.
     */
    let lastGroupStep: AgentStepEvent | undefined;
    let runTtftMs = 0;
    // Выходные токены этого хода (сумма completion tokens по вызовам модели) —
    // для скорости генерации рядом с временем хода в сводке ленты.
    let runOutputTokens = 0;
    this.setRunStateForChat(runChatId, "running");
    const mode = getModeById(runModeId);
    let activeTurnModel = model;
    this.setStatusForChat(
      runChatId,
      modeThinkingLabel(mode),
      false,
      "thinking",
      this.statusModelLabel(activeTurnModel)
    );

    try {
      runHistory = await runAgentTurn({
        model,
        history: runHistory,
        userText: text,
        attachments: attachments.length ? attachments : undefined,
        signal: ac.signal,
        agentMode: runModeId,
        reasoningEffort: reasoningEffort || undefined,
        tddMode,
        lastAgentEditedPaths:
          this.store.chats[runChatId]?.lastAgentEditedPaths || [],
        chatId: runChatId,
        workspaceRoot: await this.ensureChatWorktreeReady(runChatId),
        resetSession: Boolean(msg.resetSession),
        priorUiMessages: runUiMessages,
        storageUri: HarborHeadless.getExtensionContext().storageUri as never,
        callbacks: {
          onPhase: (phase, detail) => {
            if (!runActive()) return;
            this.setStatusForChat(
              runChatId,
              detail || modePhaseStatusLabel(phase, mode),
              false,
              phase,
              this.statusModelLabel(activeTurnModel)
            );
          },
          onActiveModel: (modelId) => {
            if (!runActive()) return;
            activeTurnModel = modelId;
            const current = this.chatStatusState.get(runChatId);
            if (current && !current.hidden && current.text) {
              this.setStatusForChat(
                runChatId,
                current.text,
                false,
                current.phase,
                this.statusModelLabel(activeTurnModel)
              );
            }
          },
          onTool: (t) => {
            if (!runActive()) return;
            postToRun({
              type: "append",
              role: "tool",
              text: t,
            });
          },
          onStep: (event) => {
            if (!runActive()) return;
            // Only tool steps live inside the collapsed group body — checkpoint,
            // thinking, and todo cards render elsewhere and cannot carry the
            // run-duration stamp (the webview would not find them by stepId).
            if (event.stepId && event.kind === "tool") {
              lastGroupStep = event;
            }
            // Persist tool/todo/text steps into runUiMessages so that
            // chat-switch redraws restore the timeline with correct statuses.
            if (event.stepId && event.kind === "tool") {
              const label = event.name
                ? `⚙ ${event.name}(${event.argsPreview || ""})`
                : "⚙ tool";
              const existingIx = runUiMessages.findIndex(
                (m) => m.role === "tool" && m.step?.stepId === event.stepId
              );
              const uiMsg = {
                role: "tool" as const,
                text: label,
                step: {
                  stepId: event.stepId,
                  kind: "tool" as const,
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
            } else if (event.stepId && event.kind === "todo") {
              const todoUiMsg = {
                role: "tool" as const,
                text: `⚙ plan ${event.argsPreview || ""}`.trim(),
                step: {
                  stepId: event.stepId,
                  kind: "todo" as const,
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
            } else if (event.stepId && event.kind === "spec") {
              const specUiMsg = {
                role: "tool" as const,
                text: `⚙ spec ${event.argsPreview || ""}`.trim(),
                step: {
                  stepId: event.stepId,
                  kind: "spec" as const,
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
            }
            postToRun({
              type: "step",
              ...event,
            } as Record<string, unknown>);
          },
          onFileEdit: (edit) => {
            if (edit.path) {
              editedPaths.push(edit.path);
            }
          },
          onAssistantDelta: (delta) => {
            if (!runActive()) return;
            assistantText += delta;
            this.streamingAssistantText.set(runChatId, assistantText);
            postToRun({
              type: "assistantDelta",
              text: delta,
            });
          },
          onAssistantStreamClear: () => {
            if (!runActive()) return;
            assistantText = "";
            this.streamingAssistantText.delete(runChatId);
            postToRun({ type: "assistantStreamClear" });
          },
          onAssistant: (full, meta) => {
            if (!runActive()) return;
            this.streamingAssistantText.delete(runChatId);
            const raw = full || assistantText;
            const displayText = assistantFinaleDisplayText(raw, {
              modeId: runModeId,
              hadFileEdits: editedPaths.length > 0,
              previousUserText: lastUiUserText(runUiMessages),
            });
            assistantText = displayText;
            this.lastTurnModel = model;
            const doneTs = Date.now();
            runUiMessages = [
              ...runUiMessages,
              {
                role: "assistant",
                text: displayText,
                reasoning: meta?.reasoning,
                ts: doneTs,
                ...(model ? { model } : {}),
              },
            ];
            syncRunChat();
            postToRun({
              type: "assistantDone",
              text: displayText,
              reasoning: meta?.reasoning,
              ts: doneTs,
              ...(model
                ? { model, modelLabel: this.modelLabel(model) }
                : {}),
            });
            this.postRegenerateState();
          },
          onReasoning: (r) => {
            if (!runActive()) return;
            postToRun({
              type: "reasoning",
              text: r,
            });
          },
          onReview: async (edits, lineEdits) => {
            if (!runActive()) return;
            const reviewEdits =
              edits && edits.length
                ? edits
                : [...new Set(editedPaths)]
                    .filter(Boolean)
                    .map((p) => ({
                      path: p,
                      added: 0,
                      removed: 0,
                      created: false,
                    }));
            runUiMessages = await this.publishReview(
              reviewEdits,
              runChatId,
              runUiMessages,
              lineEdits
            );
            for (const e of reviewEdits) {
              if (e.path) {
                editedPaths.push(e.path);
              }
            }
            this.opts.onVfsRefresh?.(
              [...new Set(editedPaths.map(String).filter(Boolean))]
            );
          },
          onUsage: (usage) => {
            if (!runActive()) return;
            runContextTokens = usage.used;
            // completionTokens — дельта по вызову (в отличие от total*), поэтому
            // сумма даёт точное число выходных токенов хода.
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
            postToRun({
              type: "contextUsage",
              ...usage,
            });
          },
          onFigmaNeedsConnect: () => {
            if (!runActive()) return;
            this.post({ type: "figmaNeedsConnect" });
          },
          onTiming: (info) => {
            if (!runActive()) return;
            if (typeof info.ttftMs === "number" && info.ttftMs >= 0) {
              runTtftMs = Math.round(info.ttftMs);
            }
          },
        },
      });

      // Repost the last in-group step with the run duration BEFORE the
      // runActive() guard: the finally block below deletes the run from
      // chatRuns, so any postToRun after that guard silently drops the
      // stamp. The webview's upsertAgentStep is idempotent on stepId —
      // reposting the full event is safe.
      // Always stamp (VS Code parity): thinking-only / text-only turns have
      // no tool step, but the sealed timeline still shows «выполнено» and
      // must carry the wall-clock time.
      const runDurationMs = Date.now() - runStartedAt;
      if (lastGroupStep) {
        postToRun({
          type: "step",
          ...lastGroupStep,
          runDurationMs,
          ...(runTtftMs > 0 ? { ttftMs: runTtftMs } : {}),
          ...(runOutputTokens > 0 ? { runOutputTokens } : {}),
        } as Record<string, unknown>);
      }
      // Stamp runDurationMs on the persisted uiMessages so that
      // history redraws (chat switch / reload) keep the duration.
      // Only stamp the last tool step of THIS turn (from runTransientStart),
      // not the entire chat — otherwise each new turn overwrites the previous
      // turn's duration with its own value.
      if (runDurationMs > 0) {
        for (let i = runUiMessages.length - 1; i >= runTransientStart; i -= 1) {
          const ui = runUiMessages[i];
          if (ui?.role === "tool" && ui.step?.stepId) {
            ui.step = {
              ...ui.step,
              runDurationMs,
              ...(runTtftMs > 0 ? { ttftMs: runTtftMs } : {}),
              ...(runOutputTokens > 0 ? { runOutputTokens } : {}),
            };
            break;
          }
        }
        // Also stamp runDurationMs on the last assistant message of this turn.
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
        // Live label under the assistant bubble (VS Code posts the same
        // message from agentPanelProvider). Must run before the runActive()
        // guard below — postToRun is a no-op when another chat is viewed.
        postToRun({
          type: "runDuration",
          runDurationMs,
          ...(runTtftMs > 0 ? { ttftMs: runTtftMs } : {}),
          ...(runOutputTokens > 0 ? { runOutputTokens } : {}),
        });
      }

      // Race guard: if Stop+continue already started a newer run, the old
      // draining turn must not post assistantDone / runFinished / idle —
      // that would kill the new run's preloader and reset visible steps.
      // SDD-HIST-001 (Д-3/FR-HST-02): транскрипт при этом дозаписывается
      // дельтой (внутри finalizeAbortedTurn по planTurnTerminal), обмен
      // переживает reload и виден следующему ходу.
      if (!runActive()) {
        this.finalizeAbortedTurn(
          runChatId,
          runUiMessages,
          runTransientStart,
          {
            history: runHistory,
            selectedModel: model,
            selectedMode: agentMode,
            lastAgentEditedPaths: editedPaths.length
              ? [...new Set(editedPaths)]
              : this.store.chats[runChatId]?.lastAgentEditedPaths,
            contextTokens: runContextTokens,
            turnSlot: runTurnSlot,
            userText: text,
          },
          ac.signal,
          {
            owned: runActive(),
            hasNewRun: this.chatRuns.has(runChatId),
          }
        );
        return { ok: true };
      }
      touchChat(this.store, runChatId, {
        history: runHistory,
        uiMessages: runUiMessages,
        selectedModel: model,
        selectedMode: agentMode,
        lastAgentEditedPaths: editedPaths.length
          ? [...new Set(editedPaths)]
          : this.store.chats[runChatId]?.lastAgentEditedPaths,
        contextTokens: runContextTokens,
      });
      this.persist();
      if (this.store.activeChatId === runChatId) {
        this.history = runHistory;
        this.uiMessages = runUiMessages;
        this.contextTokens = runContextTokens;
      }
      this.setRunStateForChat(runChatId, "success");
      postToRun({ type: "runFinished", outcome: "success" });
      this.scheduleChatTitle(runChatId);
      this.schedulePromptSuggestion(runChatId);
      this.scheduleScmRefresh([500, 1500]);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const aborted =
        ac.signal.aborted ||
        /abort/i.test(message) ||
        message === "aborted";
      // Race guard: if a newer run started (Stop+continue), do not post
      // runFailed / set error state — the new run owns the chat now.
      // SDD-HIST-001 (Д-3/FR-HST-02): транскрипт дозаписывается дельтой
      // внутри finalizeAbortedTurn — обмен переживает reload (VS Code parity).
      if (aborted && !runActive()) {
        this.finalizeAbortedTurn(
          runChatId,
          runUiMessages,
          runTransientStart,
          {
            history: runHistory,
            selectedModel: model,
            selectedMode: agentMode,
            contextTokens: runContextTokens,
            turnSlot: runTurnSlot,
            userText: text,
          },
          ac.signal,
          {
            owned: runActive(),
            hasNewRun: this.chatRuns.has(runChatId),
          }
        );
        return { ok: true };
      }
      const lang = resolveUiLanguage(getConfig().language);
      let messageText = humanizeProviderError(err, lang) || message;
      const endpoint = resolveModelEndpoint(model);
      const authKind = String(endpoint.auth?.kind || "");
      const authRecovery = providerAuthRecoveryForId(
        getConfig().providers,
        endpoint.providerId || ""
      );
      if (isAuthLikeProviderError(err) && authKind === "keycloak-cli") {
        // JetBrains/WebStorm: corporate login is `gennadiy auth login`.
        messageText =
          lang === "ru"
            ? "Gennadiy: требуется авторизация. Выполните в терминале: gennadiy auth login"
            : "Gennadiy: authorization required. Run in the terminal: gennadiy auth login";
      } else if (isAuthLikeProviderError(err) && authKind === "command") {
        const label = endpoint.providerName || endpoint.providerId || "";
        // FR-AUT-06: without `loginCommand` no «Войти» button exists — point
        // at the API-key field instead of a sign-in that cannot happen.
        messageText =
          authRecovery === "command-login"
            ? lang === "ru"
              ? `Провайдер «${label}»: требуется авторизация. Войдите в Settings → Providers & Models → «${label}» → «Войти».`
              : `Provider “${label}”: authorization required. Sign in from Settings → Providers & Models → “${label}” → “Sign in”.`
            : lang === "ru"
              ? `Провайдер «${label}»: требуется авторизация. Скрипт входа не задан — введите API-ключ в Settings → Providers & Models → «${label}».`
              : `Provider “${label}”: authorization required. No sign-in script — paste the API key in Settings → Providers & Models → “${label}”.`;
        this.post({
          type: "providerAuthStatus",
          providerId: endpoint.providerId || "",
          signedIn: false,
          error: messageText,
        });
      } else if (
        isAuthLikeProviderError(err) &&
        authRecovery === "install-plugin"
      ) {
        // FR-AUT-01: "refresh arrives with the plugin" — name both recovery
        // paths instead of a dead 401 (parity with the VS Code hint).
        const label = endpoint.providerName || endpoint.providerId || "";
        messageText =
          lang === "ru"
            ? `Провайдер «${label}»: требуется авторизация. Авто-refresh токена даёт плагин gennadiy-provider — установите его в Settings → Plugins (или войдите в Settings → Providers & Models → «${label}»).`
            : `Provider “${label}”: authorization required. Install the gennadiy-provider plugin (Settings → Plugins) for auto-refresh — or sign in from Settings → Providers & Models → “${label}”.`;
      }
      // SDD-HIST-001 (Д-4/FR-HST-02): слот упавшего хода заполняется текстом
      // ошибки (тот же, что error-бабл — решение №3): user-сообщение хода
      // остаётся в истории и после пересоздания сессии (VS Code parity).
      fillTurnSlot(runHistory, runTurnSlot, messageText, { userText: text });
      // SDD-HIST-001 (Д-3/FR-HST-02): superseded-ход (новый раннер владеет
      // чатом) — только дельта-персист своего слота, UI молчит.
      const plan = planTurnTerminal({
        outcome: "error",
        owned: runActive(),
        hasNewRun: this.chatRuns.has(runChatId),
      });
      if (plan.persist === "delta") {
        this.persistTurnSlotDelta(runChatId, runHistory, runTurnSlot, text);
        return { ok: false, error: message };
      }
      runUiMessages = [
        ...runUiMessages,
        { role: "error", text: messageText },
      ];
      postToRun({
        type: "runFailed",
        text: messageText,
      });
      if (isAuthLikeProviderError(err)) {
        this.post({
          type: "showSettings",
          settingsCategory:
            authRecovery === "install-plugin" ? "plugins" : "models",
        });
      }
      touchChat(this.store, runChatId, {
        history: runHistory,
        uiMessages: runUiMessages,
        contextTokens: runContextTokens,
      });
      this.persist();
      if (this.store.activeChatId === runChatId) {
        this.history = runHistory;
        this.uiMessages = runUiMessages;
        this.contextTokens = runContextTokens;
      }
      if (aborted) {
        this.setRunStateForChat(runChatId);
      } else {
        this.setRunStateForChat(runChatId, "error");
      }
      this.scheduleScmRefresh(500);
      return { ok: false, error: message };
      } finally {
        // Race guard: if a newer run is active or we were stopped, do not
        // clear its abort controller and do not post idle — that would
        // kill the new run's preloader and reset visible steps.
        if (runActive()) {
          this.chatRuns.delete(runChatId);
          this.chatRunStartedAt.delete(runChatId);
          this.streamingAssistantText.delete(runChatId);
          this.setStatusForChat(runChatId, "", true);
          postToRun({ type: "idle" });
        }
      onActiveChatChanged({
        previousChatId: runChatId,
        nextChatId: this.store.activeChatId,
      });
      // SDD-HIST-001 (FR-HST-03): терминальный персист транскрипта сделан —
      // резолвим `settled` для следующего запуска чата (идемпотентно, не
      // зависит от владения — superseded-ход тоже завершается).
      turnTicket.settle();
    }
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
    this.post({
      type: "figmaStatus",
      status: payload,
    });
    this.postMcpServersList();
  }

  private postMcpServersList(servers?: McpServerRuntimeStatus[]): void {
    const mcp = getMcpManager();
    const list = servers || mcp?.listServerStatuses() || [];
    this.post({
      type: "mcpServers",
      servers: list,
    });
  }

  private postSkillsList(): void {
    const cwd = this.opts.workspaceRoot || process.cwd();
    ensureHarborSkillRoots(cwd);
    const config = getConfig().skills;
    this.post({
      type: "skillsList",
      ...buildSkillsListPayload(cwd, config),
    });
  }

  private postPluginsList(): void {
    const cwd = this.opts.workspaceRoot || process.cwd();
    this.post({
      type: "pluginsList",
      ...buildPluginsListPayload(cwd),
    });
  }

  /** Reflect a plugin install / toggle / removal everywhere it is used. */
  private afterPluginChange(): void {
    try {
      if (
        provisionPluginSettingsFile(
          this.opts.settingsPath,
          this.opts.workspaceRoot || process.cwd()
        )
      ) {
        this.reloadSettings();
        this.postSettingsPayload();
        this.post({
          type: "modelsUpdated",
          models: this.modelsForUi(),
          selectedModel: this.selectedModel,
        });
      }
    } catch {
      /* best-effort provisioning */
    }
    this.postPluginsList();
    getMcpManager()?.reloadCustomConfigs();
    this.postMcpServersList();
  }

  private async handlePluginsInstall(
    spec: string,
    scope: "global" | "workspace"
  ): Promise<unknown> {
    const source = String(spec || "").trim();
    if (!source) {
      return { ok: false };
    }
    const cwd = this.opts.workspaceRoot || process.cwd();
    try {
      const result = await installPlugin({ spec: source, scope, cwd });
      this.post({
        type: "status",
        text: `Plugin "${result.name}" ${
          result.replaced ? "updated" : "installed"
        } → ${result.rootDir}`,
      });
      this.post({
        type: "pluginsInstallResult",
        ok: true,
        name: result.name,
        version: result.version,
        replaced: result.replaced,
        rootDir: result.rootDir,
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.post({ type: "status", text: `Plugin install failed: ${text}` });
      this.post({ type: "pluginsInstallResult", ok: false, error: text });
    }
    this.afterPluginChange();
    return { ok: true };
  }

  private handlePluginsSetEnabled(name: string, enabled: boolean): unknown {
    const pluginName = String(name || "").trim();
    if (!pluginName) {
      return { ok: false };
    }
    setPluginEnabled(pluginName, enabled, {
      cwd: this.opts.workspaceRoot || process.cwd(),
    });
    this.afterPluginChange();
    return { ok: true };
  }

  private handlePluginsUninstall(name: string): unknown {
    const pluginName = String(name || "").trim();
    if (!pluginName) {
      return { ok: false };
    }
    const cwd = this.opts.workspaceRoot || process.cwd();
    try {
      uninstallPlugin({ name: pluginName, cwd });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.post({ type: "status", text: `Plugin removal failed: ${text}` });
      return { ok: false };
    }
    this.afterPluginChange();
    return { ok: true };
  }

  private handleSkillsSetSourceEnabled(
    source: string,
    enabled: boolean,
    rawPath: string
  ): unknown {
    const src = String(source || "").trim().toLowerCase();
    if (src === "workspace") {
      this.persistUiSettings({ skillsWorkspaceEnabled: enabled !== false });
      this.reloadSettings();
      this.postSkillsList();
      this.postSettingsPayload();
      return { ok: true };
    }
    if (src === "global") {
      this.persistUiSettings({ skillsGlobalEnabled: enabled !== false });
      this.reloadSettings();
      this.postSkillsList();
      this.postSettingsPayload();
      return { ok: true };
    }
    if (src === "extra") {
      const dir = path.resolve(String(rawPath || "").trim());
      if (!dir) {
        return { ok: false };
      }
      const disabled = [...getConfig().skills.disabledExtraDirectories];
      const next = enabled
        ? disabled.filter((p) => path.resolve(String(p || "")) !== dir)
        : disabled.some((p) => path.resolve(String(p || "")) === dir)
          ? disabled
          : [...disabled, dir];
      this.persistUiSettings({ skillsDisabledExtraDirectories: next });
      this.reloadSettings();
      this.postSkillsList();
      this.postSettingsPayload();
      return { ok: true };
    }
    return { ok: false };
  }

  private handleSkillsRemoveDirectory(rawPath: string): unknown {
    const dir = String(rawPath || "").trim();
    if (!dir) {
      return { ok: false };
    }
    const normalized = path.resolve(dir);
    const extra = getConfig().skills.extraDirectories.filter(
      (p) => path.resolve(String(p || "")) !== normalized
    );
    const disabledExtra = getConfig().skills.disabledExtraDirectories.filter(
      (p) => path.resolve(String(p || "")) !== normalized
    );
    this.persistUiSettings({
      skillsExtraDirectories: extra,
      skillsDisabledExtraDirectories: disabledExtra,
    });
    this.reloadSettings();
    this.postSkillsList();
    this.postSettingsPayload();
    return { ok: true };
  }

  private async refreshFigmaStatus(): Promise<unknown> {
    const mcp = getMcpManager();
    if (mcp) {
      await mcp.refreshSecretFlags();
      await mcp.tryQuietReconnect();
    }
    this.postFigmaStatus();
    return { ok: true };
  }

  private async handleFigmaConnect(): Promise<unknown> {
    const mcp = getMcpManager();
    if (!mcp) {
      this.postFigmaStatus({
        state: "error",
        enabled: getConfig().figma.enabled,
        message: "MCP manager is not available",
        showPatFallback: true,
      });
      return { ok: false };
    }
    // Post connecting immediately so UI updates while OAuth/browser opens.
    this.postFigmaStatus({
      ...mcp.getStatus(),
      state: "connecting",
      mode: "remote",
      message: "Opening Figma authorization…",
    });
    const status = await mcp.connectRemoteInteractive();
    this.postFigmaStatus(status);
    return { ok: status.state === "connected", status };
  }

  private async handleFigmaDisconnect(): Promise<unknown> {
    const mcp = getMcpManager();
    if (!mcp) {
      return { ok: false };
    }
    const status = await mcp.disconnect();
    this.postFigmaStatus(status);
    return { ok: true, status };
  }

  private async handleFigmaConnectPat(token: string): Promise<unknown> {
    const mcp = getMcpManager();
    if (!mcp) {
      this.postFigmaStatus({
        state: "error",
        enabled: true,
        message: "MCP manager is not available",
        showPatFallback: true,
      });
      return { ok: false };
    }
    this.postFigmaStatus({
      ...mcp.getStatus(),
      state: "connecting",
      mode: "pat",
      message: "Starting local Figma MCP…",
      showPatFallback: true,
    });
    const status = await mcp.connectWithPat(token);
    this.postFigmaStatus(status);
    return { ok: status.state === "connected", status };
  }

  private async handleMcpSetEnabled(
    id: string,
    enabled: boolean
  ): Promise<unknown> {
    const mcp = getMcpManager();
    if (!mcp) {
      return { ok: false };
    }
    await mcp.setCustomEnabled(id, enabled);
    this.postMcpServersList();
    this.postFigmaStatus();
    return { ok: true };
  }

  private async handleMcpDelete(id: string): Promise<unknown> {
    const mcp = getMcpManager();
    if (!mcp) {
      return { ok: false };
    }
    await mcp.deleteCustomServer(id);
    this.postMcpServersList();
    this.postFigmaStatus();
    return { ok: true };
  }

  private async handleMcpUpsert(
    raw: Record<string, unknown>
  ): Promise<unknown> {
    const mcp = getMcpManager();
    if (!mcp) {
      return { ok: false };
    }
    try {
      const status = await mcp.upsertCustomServer({
        id: typeof raw.id === "string" ? raw.id : undefined,
        name: String(raw.name || ""),
        transport: raw.transport === "http" ? "http" : "stdio",
        command: typeof raw.command === "string" ? raw.command : undefined,
        args: parseArgsInput(String(raw.argsText || "")),
        env: parseEnvLines(String(raw.envText || "")),
        cwd: typeof raw.cwd === "string" ? raw.cwd : undefined,
        url: typeof raw.url === "string" ? raw.url : undefined,
        bearerToken:
          typeof raw.bearerToken === "string" ? raw.bearerToken : undefined,
        jiraToken:
          typeof raw.jiraToken === "string" ? raw.jiraToken : undefined,
        enabled: raw.enabled !== false,
        connect: raw.connect !== false,
      });
      this.postMcpServersList();
      if (status.notice) {
        this.post({ type: "mcpNotice", text: status.notice });
      }
      return { ok: status.state === "connected", status };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: message };
    }
  }
}

export function defaultHarborPaths(workspaceRoot: string): {
  sessionPath: string;
  settingsPath: string;
} {
  const dir = path.join(workspaceRoot, ".idea", "harbor");
  return {
    sessionPath: path.join(dir, "session.v2.json"),
    settingsPath: path.join(dir, "settings.json"),
  };
}
