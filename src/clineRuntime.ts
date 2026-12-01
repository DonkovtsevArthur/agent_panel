/**
 * Harbor turn runner backed by ClineCore local session host (@cline/sdk).
 * UI callbacks stay the Harbor AgentRunCallbacks contract.
 */
import * as os from "os";
import * as path from "path";
import { createHash, randomUUID } from "crypto";
import * as vscode from "vscode";
import {
  getConfig,
  getContextWindow,
  getModeById,
  resolveApiModelId,
  resolveModelEndpoint,
  resolveModelPromptCache,
  resolveReasoningEffortForRun,
  resolveModelSupportsVision,
  resolveModelNeedsVisionHelper,
} from "./config";
import {
  resolveModelCapabilities,
  resolveModelRequestMaxTokens,
} from "./modelCapabilities";
import {
  appendModelIdentityRuntimeNudge,
  appendSubagentsRuntimeNudge,
  appendVerifyRuntimeNudge,
  appendTodoRuntimeNudge,
  appendVisionInspectRuntimeNudge,
  harborAskModeRulesForLanguage,
  harborBatchReadsRulesForLanguage,
  harborCustomReadonlyModeRulesForLanguage,
  harborDefaultRulesForLanguage,
  harborFigmaUnavailableNoteForLanguage,
  harborFullPathRulesForLanguage,
  harborHostIdentityRulesForLanguage,
  harborModelIdentityRulesForLanguage,
  harborReasoningLanguageRulesForLanguage,
  harborEvidenceRulesForLanguage,
  harborOutputTokenRulesForLanguage,
  harborVerifyRulesForLanguage,
  harborSubagentsRulesForLanguage,
  harborTodoRulesForLanguage,
  harborVisionInspectRulesForLanguage,
  isBuiltinSystemPrompt,
  resolveUiLanguage,
} from "./i18n";
import {
  formatAbortedAssistantText,
  harborAbortInfoFromCode,
  reasonFromAbortSignal,
  type HarborAbortInfo,
} from "./abortReason";
import {
  MAX_TOOL_CONTINUE_ATTEMPTS,
  detectUnfinishedAssistantTurn,
  toolContinueNudgePrompt,
} from "./toolContinue";
import {
  appendReplyLanguageRuntimeNudge,
  needsReplyLanguageRewrite,
  replyLanguageRetryLabel,
  replyLanguageRewritePrompt,
} from "./replyLanguage";
import { hostIdeName } from "./hostIde";
import {
  reasoningOffRequestOptions,
  toClineReasoningOptions,
} from "./reasoningEffort";
import {
  CLINE_COMPACTION_TRIGGER_RATIO,
  harborCompactionInputBudget,
} from "./compactionBudget";
import {
  appendSkillUsage,
  buildSkillUsageEntry,
  skillNameFromToolInput,
} from "./skillUsageLog";
import { FileEditStat } from "./diffStats";
import { agentLineDelta, type AgentLineEdits } from "./agentPendingDiff";
import { collectLineSets } from "./turnFileChanges";
import { toRepoRelativePath } from "./repoPaths";
import { ChatMessage } from "./openaiTypes";
import type { MessageAttachment } from "./attachments";
import {
  attachmentPreviewDataUrl,
  buildInlinedAttachmentsPrompt,
  MAX_ATTACHMENTS,
  MAX_IMAGE_BYTES,
  stripAttachmentPayload,
} from "./attachments";
import {
  appendSkillsRuntimeNudge,
  harborSkillsRulesForLanguage,
  listHarborSkills,
  resolveSkillDirectories,
  selectCatalogSkills,
  SKILL_RULES_MAX_SKILLS,
} from "./harborSkills";
import type {
  AgentRunCallbacks,
} from "./agentLoop";
import type { AgentStepEvent, ToolStepMetrics } from "./agentSteps";
import type { UiMessage } from "./sessionStore";
import {
  appendFigmaRuntimeNudge,
  ensureHarborFigmaConnected,
  harborMcpToolFingerprint,
  listHarborDeferredMcpTools,
  loadHarborMcpToolsForCline,
  messageHasFigmaUrl,
  shouldNotifyFigmaNeedsConnect,
  type ClineCreateMcpTools,
  type ClineCreateTool,
} from "./clineMcpTools";
import { TurnRequestParams, TurnTiming } from "./turnTiming";
import { logTurnRequestParams, logTurnTiming } from "./turnTimingLog";
// Retention of live Pi sessions rides the same host chat-lifecycle signals
// (the panel calls the Cline exports whatever the active core is).
import {
  onPiActiveChatChanged,
  retainPiChatSession,
  schedulePiChatIdleEvict,
} from "./runtime/piTurnRunner";
import {
  comparePiChatCheckpoint,
  restorePiChatCheckpoint,
} from "./piCheckpoints";
import { agentRuntimeKind } from "./runtime/agentRuntime";
import {
  activeFileAlreadyInlined,
  buildTurnContextBlock,
} from "./turnContext";
import { resetTerminalSnapshot } from "./terminalContext";
import {
  createHarborNoopTelemetry,
  HARBOR_CLINE_DISTINCT_ID,
} from "./clineNoopTelemetry";
import { harborPlanModeRulesForLanguage } from "./planImplement";
import { harborTddModeRulesForLanguage } from "./tddMode";
import { needsPlanCard, needsVerifyNudge } from "./autoMode";
import { applyHarborTlsPolicy, harborFetch } from "./tlsPolicy";
import { isGennadiyProvider } from "./gennadiyAuth";
import { wrapFetchWithGennadiyAuth } from "./gennadiyTokenRefresh";
import { wrapFetchForMiMoCompat } from "./mimoOpenAiCompat";
import { wrapFetchWithModelRequestOptions } from "./modelRequestOptions";
import { withTurnImages } from "./turnImageInject";
import { buildSpecialMentionsPrompt } from "./mentions";
import { describeChatImagesForMainModel } from "./figmaVisionHelper";
import { withInspectableImages } from "./inspectImagesContext";
import { createInspectImagesTool } from "./inspectImagesTool";
import { createHttpTool, HTTP_REQUEST_TOOL } from "./httpTool";
import { withTodoStepEmitter } from "./todoStepContext";
import {
  computeContextBreakdown,
  type ContextRuleFile,
} from "./contextBreakdown";
import {
  withContextBreakdownSink,
  withHarborContextBreakdownExtension,
  type CapturedModelRequest,
} from "./contextBreakdownExtension";
import {
  createTodoReminderState,
  withHarborTodoReminderExtension,
  withTodoReminder,
} from "./todoReminder";
import { createTodoTool, TODO_STEP_ID, TODO_TOOL } from "./todoTool";
import {
  createVerifyEditsTool,
  noteTurnEditedPath,
  withTurnEditedPaths,
} from "./verifyEditsTool";
import { loadoutFingerprint } from "./toolLoadout";
import {
  createSessionToolLoadout,
  createToolActivateTool,
  disposeSessionToolLoadout,
  listHarborDeferredSystemTools,
  withHarborToolLoadoutExtension,
} from "./toolLoadoutExtension";
import {
  recordToolFailure,
  clearToolFailures,
  recordWorkspaceToolFailure,
} from "./learnedErrors";
import { createRememberTool } from "./projectMemory";
import {
  clineRuleSearchPathsWithoutWorkspaceAgentsMd,
  loadOversizedWorkspaceAgentsMd,
} from "./workspaceRules";
import {
  createCodeNavTool,
  createRenameSymbolTool,
  getCodeNavHostBackend,
  type CodeNavBackend,
} from "./codeNav";
import { createVscodeCodeNavBackend } from "./codeNavVscode";
import {
  harborClineToolPolicies,
  harborToolApprovalsFingerprint,
  isToolGroupAutoApproved,
  requestHarborToolApproval,
} from "./toolApproval";
import {
  setHarborGitGuardAllowShellGit,
  setHarborGitGuardUserText,
  setHarborGitGuardChatUserTexts,
  withHarborGitCommandGuardExtension,
} from "./gitCommandGuardExtension";

type ClineMode = "act" | "plan";

type ClineMessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "thinking"; thinking: string }
      | { type: string; [key: string]: unknown }
    >;

type ClineHistoryMessage = {
  role: "user" | "assistant";
  content: ClineMessageContent;
  id?: string;
  ts?: number;
};

type ClineAgentEvent = {
  type: string;
  contentType?: string;
  text?: string;
  accumulated?: string;
  reasoning?: string;
  toolName?: string;
  toolCallId?: string;
  input?: unknown;
  update?: unknown;
  output?: unknown;
  error?: string | Error;
  message?: string;
  reason?: string;
  noticeType?: string;
  metadata?: Record<string, unknown>;
  inputTokens?: number;
  outputTokens?: number;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  /** Cached prefix tokens read this call (Anthropic cache_read / OpenAI cached_tokens). */
  cacheReadTokens?: number;
  /** Tokens written to the prompt cache this call (Anthropic cache_creation). */
  cacheWriteTokens?: number;
  /** Cumulative cache reads across iterations of this session. */
  totalCacheReadTokens?: number;
  /** Cumulative cache writes across iterations of this session. */
  totalCacheWriteTokens?: number;
  recoverable?: boolean;
};

type CoreSessionEvent = {
  type: string;
  payload?: {
    sessionId?: string;
    event?: ClineAgentEvent;
    status?: string;
    reason?: string;
  };
};

type ClineStartResult = {
  sessionId: string;
  result?: {
    text?: string;
    messages?: readonly ClineHistoryMessage[];
    toolCalls?: readonly unknown[];
    finishReason?: string;
    usage?: {
      inputTokens?: number;
      outputTokens?: number;
    };
  };
};

type ClineCoreInstance = {
  start: (input: Record<string, unknown>) => Promise<ClineStartResult>;
  send: (input: {
    sessionId: string;
    prompt: string;
    userImages?: string[];
    userFiles?: string[];
    mode?: string;
  }) => Promise<ClineStartResult["result"] | undefined>;
  abort: (sessionId: string, reason?: unknown) => Promise<void>;
  stop: (sessionId: string) => Promise<void>;
  restore?: (input: {
    sessionId: string;
    checkpointRunCount: number;
    cwd?: string;
    restore?: { messages?: boolean; workspace?: boolean };
  }) => Promise<unknown>;
  compareCheckpoint?: (input: {
    sessionId: string;
    checkpointRunCount: number;
    cwd?: string;
  }) => Promise<{
    diffs: Array<{ filePath: string; leftContent: string; rightContent: string }>;
  }>;
  dispose?: () => Promise<void>;
  subscribe: (listener: (event: CoreSessionEvent) => void) => () => void;
};

type LiveClineChat = {
  sessionId: string;
  fingerprint: string;
  lastCheckpointRunCount?: number;
};

/** Harbor chatId → live interactive Cline session (in-memory; lost on reload). */
const liveClineByChatId = new Map<string, LiveClineChat>();

/**
 * Fallback idle evict delay. The real value comes from the
 * `agentPanel.sessions.idleEvictMinutes` setting (default 60) — see
 * `clineSessionIdleEvictMs`.
 */
export const CLINE_SESSION_IDLE_EVICT_MS = 10 * 60 * 1000;

function clineSessionIdleEvictMs(): number {
  const minutes = getConfig().sessions?.idleEvictMinutes;
  return Number.isFinite(minutes) && minutes > 0
    ? minutes * 60_000
    : CLINE_SESSION_IDLE_EVICT_MS;
}

/**
 * Hard cap on simultaneously live chat sessions (LRU). Idle evict only runs
 * after the user switches away from a chat, so rapid switching or many
 * parallel turns could otherwise keep an unbounded number of Cline sessions
 * inside the shared core. Over cap: stop the least-recently-used idle session
 * via the same discard path as idle evict. Running turns and the active chat
 * are never evicted — while only those remain, the cap is soft.
 */
export const CLINE_MAX_LIVE_SESSIONS = 12;

const idleEvictTimers = new Map<string, ReturnType<typeof setTimeout>>();

// «Harbor Agent Timing» channel helpers live in ./turnTimingLog — shared with
// the Pi runtime so both write the same `[turn]` lines.

const warnedSkillCatalogDrops = new Set<string>();

/**
 * Skill catalog over SKILL_RULES_MAX_SKILLS: the model never sees the dropped
 * descriptions, so say which ones once per window (log every turn).
 */
function warnSkillCatalogDropped(dropped: string[], lang: "en" | "ru"): void {
  const key = dropped.join(",");
  console.warn(
    `[clineRuntime] skills catalog over ${SKILL_RULES_MAX_SKILLS}, not shown to the model: ${key}`
  );
  if (warnedSkillCatalogDrops.has(key)) {
    return;
  }
  warnedSkillCatalogDrops.add(key);
  const message =
    lang === "ru"
      ? `Harbor: включено больше ${SKILL_RULES_MAX_SKILLS} скиллов — модель не видит описаний: ${dropped.join(", ")}. Отключите лишние в настройках, раздел «Скиллы».`
      : `Harbor: more than ${SKILL_RULES_MAX_SKILLS} skills enabled — the model does not see descriptions of: ${dropped.join(", ")}. Disable unused ones in Settings → Skills.`;
  try {
    void vscode.window.showWarningMessage(message);
  } catch {
    // headless hosts without window — console line above is enough
  }
}

function clearIdleEvictTimer(chatId: string): void {
  const timer = idleEvictTimers.get(chatId);
  if (!timer) {
    return;
  }
  clearTimeout(timer);
  idleEvictTimers.delete(chatId);
}

function clearAllIdleEvictTimers(): void {
  for (const timer of idleEvictTimers.values()) {
    clearTimeout(timer);
  }
  idleEvictTimers.clear();
}

/** Chats with a turn in flight — cap eviction must never stop these. */
const liveClineBusyChatIds = new Set<string>();

/** Last chat retained by the host — proxy for the chat the user is viewing. */
let lastRetainedChatId: string | undefined;

/** Map preserves insertion order: delete+set moves the chat to the MRU end. */
function touchLiveClineChat(chatId: string): void {
  const entry = liveClineByChatId.get(chatId);
  if (entry) {
    liveClineByChatId.delete(chatId);
    liveClineByChatId.set(chatId, entry);
  }
}

/**
 * Stop least-recently-used idle sessions while above the cap. Fire-and-forget:
 * discardClineChatSession removes the map entry synchronously, the actual
 * core.stop continues in the background (same as idle evict).
 */
function enforceLiveClineSessionCap(protectedChatId: string): void {
  while (liveClineByChatId.size > CLINE_MAX_LIVE_SESSIONS) {
    const victim = [...liveClineByChatId.keys()].find(
      (id) =>
        id !== protectedChatId &&
        id !== lastRetainedChatId &&
        !liveClineBusyChatIds.has(id)
    );
    if (!victim) {
      break;
    }
    void discardClineChatSession(victim);
  }
}

/**
 * Subset of Cline's ModelInfo (vendor/.../shared/src/llms/model-info.ts) that
 * Harbor can supply from Settings + the capability registry. Lets Cline budget
 * auto-compact trigger/target tokens and cap output correctly per model.
 *
 * Must include `id`: Core only applies a catalog override when the entry is
 * keyed under `knownModels` (or `providerConfig.modelInfo.id === modelId`).
 * A top-level `modelInfo` on start config is not a CoreSessionConfig field and
 * is silently dropped by local-runtime-bootstrap.
 */
type ClineKnownModelInfo = {
  id: string;
  name?: string;
  maxTokens?: number;
  contextWindow?: number;
  maxInputTokens?: number;
  capabilities?: string[];
};

/**
 * Build knownModels + maxTokensPerTurn for Cline from Harbor's resolved model
 * capabilities so auto-compact / output caps match the real model, and so the
 * gateway does not invent Anthropic wire-format thinking for Claude-via-LiteLLM.
 */
function buildClineModelInfo(modelId: string): {
  knownModels: Record<string, ClineKnownModelInfo>;
  maxTokensPerTurn?: number;
} {
  const config = getConfig();
  const stored = config.models.find((m) => m.id === modelId);
  const contextWindow = getContextWindow(modelId);
  const storedMax =
    typeof stored?.maxOutputTokens === "number" && stored.maxOutputTokens > 0
      ? stored.maxOutputTokens
      : undefined;
  // Claude extended thinking needs max_tokens above the thinking budget;
  // capability registry sets minimumOutputTokens (16k). Honor Settings max too.
  const maxOutputTokens = resolveModelRequestMaxTokens(modelId, storedMax);
  const caps = resolveModelCapabilities(modelId, {
    contextWindow: stored?.contextWindow,
    supportsVision: stored?.supportsVision,
  });
  const capabilities: string[] = ["tools"];
  if (
    resolveModelSupportsVision(modelId) ||
    caps.supportsVision ||
    resolveModelCapabilities(modelId).supportsVision
  ) {
    capabilities.push("images");
  }
  // NOTE: не объявляем capability "reasoning"/"reasoning-effort" в catalog.
  // Иначе Cline (vendor/cline) строит Anthropic-shaped reasoning на wire
  // (thinking: {type:"enabled", budgetTokens} + reasoning: {enabled,max_tokens})
  // через shouldEmitAnthropicReasoning → buildAnthropicCompatibleReasoningOptions.
  // Корпоративный LiteLLM/OpenRouter терминирует Claude как openai-форматный
  // upstream и 400-ит на этих полях (streaming_error / provider: "openai").
  // Сам reasoning при этом сохраняется: core.start получает thinking:true +
  // reasoningEffort из reasoningOptions (ниже в runClineAgentTurn), это течёт
  // в request.reasoning → portable path отдаёт на wire чистый
  // reasoning_effort: "high" (OpenAI-style), который LiteLLM понимает.
  // Thinking-карточка в UI рендерится из reasoning_content дельт, а не из
  // catalog-capability, поэтому визуально ничего не теряется.
  //
  // Without any knownModels entry, capabilities stay undefined and
  // shouldEmitAnthropicReasoning treats that as "emit Anthropic thinking" —
  // which is exactly the LiteLLM 400 path above. Passing capabilities:["tools"]
  // (no "reasoning") forces the portable OpenAI-style path instead.
  //
  // Opt-in prompt-cache markers (per-provider `promptCache` flag, falling back
  // to the global `agentPanel.promptCache.enabled`): this capability plus the
  // provider routing metadata (buildHarborProviderConfig) make the Cline
  // gateway annotate the last user message with Anthropic-style cache_control.
  // Unlike "reasoning" above, "prompt-cache" never switches the wire format, so
  // the portable reasoning_effort path is unaffected. Only safe for upstreams
  // that accept the marker (LiteLLM / OpenRouter / Anthropic-compatible).
  if (resolveModelPromptCache(modelId)) {
    capabilities.push("prompt-cache");
  }
  const modelEntry: ClineKnownModelInfo = {
    id: modelId,
    name: stored?.label || modelId,
    ...(Number.isFinite(contextWindow) && contextWindow > 0
      ? {
          contextWindow,
          maxInputTokens: harborCompactionInputBudget(
            contextWindow,
            config.autoCompact
          ),
        }
      : {}),
    ...(maxOutputTokens ? { maxTokens: maxOutputTokens } : {}),
    capabilities,
  };
  return {
    knownModels: {
      [modelId]: modelEntry,
    },
    ...(maxOutputTokens ? { maxTokensPerTurn: maxOutputTokens } : {}),
  };
}

type ClineBundle = {
  ClineCore: {
    create: (options: Record<string, unknown>) => Promise<ClineCoreInstance>;
  };
  createTool: ClineCreateTool;
  createMcpTools: ClineCreateMcpTools;
  createToolPoliciesWithPreset: (
    preset: "default" | "yolo"
  ) => Record<string, unknown>;
  createUserInstructionConfigService: (options: {
    skills?: {
      directories?: string[];
      workspacePath?: string;
      includePluginSkills?: boolean;
    };
    rules?: { directories?: string[]; workspacePath?: string };
    workflows?: { directories?: string[]; workspacePath?: string };
  }) => {
    start: () => Promise<void>;
    hasConfiguredSkills: (allowed?: ReadonlyArray<string>) => boolean;
    /** Loaded rule files (name as rendered under `# Rules`) — Context popover. */
    listRecords?: (type: "rule") => ClineRuleRecord[];
  };
  getClineDefaultSystemPrompt: (options: {
    /** Host-specific rules injected into {{CLINE_RULES}} (keeps the base prompt). */
    rules?: string;
    /** Full override — replaces the entire base prompt. Avoid when possible. */
    overridePrompt?: string;
    ide?: string;
    mode?: ClineMode | "yolo" | "zen";
    workspaceRoot?: string;
    providerId?: string;
    workspaceName?: string;
    platform?: string;
    /** false = ask user to toggle Plan/Act (VS Code style) */
    planModeSwitchTool?: boolean;
  }) => string;
};

let cachedBundle: ClineBundle | undefined;
let corePromise: Promise<ClineCoreInstance> | undefined;

function loadClineBundle(): ClineBundle {
  if (cachedBundle) {
    return cachedBundle;
  }
  // Bundled next to compiled out/*.js (scripts/bundle-cline.js).
  // Path is relative to out/clineRuntime.js at runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  cachedBundle = require("./clineBundle.js") as ClineBundle;
  return cachedBundle;
}

function getClineCore(bundle: ClineBundle): Promise<ClineCoreInstance> {
  if (!corePromise) {
    const created = bundle.ClineCore.create({
      clientName: "harbor-agents",
      backendMode: "local",
      // Never wire PostHog / OTEL / live sinks; keep vendor telemetry trees intact for re-forks.
      telemetry: createHarborNoopTelemetry(),
      distinctId: HARBOR_CLINE_DISTINCT_ID,
      // Cline's "default" preset is `{}` and treats missing autoApprove as
      // allow. Harbor always emits explicit policies so requestToolApproval
      // runs for groups the user wants to confirm.
      toolPolicies: harborClineToolPolicies(),
      capabilities: {
        requestToolApproval: async (request: {
          toolName?: string;
          input?: unknown;
        }) => requestHarborToolApproval(request),
      },
      prepare: async () => ({
        applyToStartSessionInput: async (input: {
          config: Record<string, unknown>;
        }) => {
          const mode = String(input.config.mode || "act");
          const plannerModelId = String(input.config.modelId || "");
          const turnPrompt = String(
            (input as { prompt?: unknown }).prompt ||
              (input.config as { prompt?: unknown }).prompt ||
              ""
          );
          const mcp = await loadHarborMcpToolsForCline({
            createMcpTools: bundle.createMcpTools,
            readonlyOnly: mode === "plan",
            plannerModelId,
            figmaUrlInTurn: messageHasFigmaUrl(turnPrompt),
            cwd: workspaceCwd(),
          });
          rememberMcpSystemHint(
            String(input.config.sessionId || ""),
            mcp.systemHint
          );
          const basePrompt = String(input.config.systemPrompt || "");
          const systemPrompt = [basePrompt, mcp.systemHint]
            .filter((part) => String(part || "").trim())
            .join("\n\n");
          // Tool loadout (agentPanel.tools.onDemand): `tools_activate` plus a
          // beforeModel hook that narrows the declared list per request —
          // registrations stay untouched, so the session is not recreated.
          const loadoutEnabled = getConfig().tools.onDemand !== false;
          const loadoutState = loadoutEnabled
            ? createSessionToolLoadout(String(input.config.sessionId || ""))
            : undefined;
          const priorExtra = Array.isArray(input.config.extraTools)
            ? (input.config.extraTools as unknown[])
            : [];
          const inspectImages = createInspectImagesTool(
            bundle.createTool,
            plannerModelId
          );
          const verifyEdits = createVerifyEditsTool(bundle.createTool);
          const httpRequest = createHttpTool(bundle.createTool, {
            allowedHosts: getConfig().http.allowedHosts,
          });
          return {
            ...input,
            config: {
              ...input.config,
              systemPrompt,
              disableMcpSettingsTools: true,
              extraTools: [
                ...priorExtra,
                ...(loadoutState
                  ? [createToolActivateTool(bundle.createTool, loadoutState)]
                  : []),
                ...(inspectImages ? [inspectImages] : []),
                verifyEdits,
                httpRequest,
                createRememberTool(bundle.createTool, memoryWorkspaceRoot),
                ...harborCodeNavTools(
                  bundle.createTool,
                  String(input.config.cwd || ""),
                  mode !== "plan"
                ),
                ...mcp.tools,
              ],
              // Act (and Plan defense-in-depth): block commit/push/broad add via shell.
              // + update_todo reminder after N tool calls without a plan.
              // + request snapshot for the «Context» popover (read-only).
              extensions: (() => {
                const base = withHarborContextBreakdownExtension(
                  withHarborTodoReminderExtension(
                    withHarborGitCommandGuardExtension(input.config.extensions)
                  )
                );
                // Loadout first in the hook chain: the context breakdown must
                // measure the narrowed list that is actually sent.
                return loadoutState
                  ? withHarborToolLoadoutExtension(base, loadoutState)
                  : base;
              })(),
            },
          };
        },
      }),
    });
    corePromise = created;
    // A rejected creation must not poison the memo: without this, every later
    // call replays the same rejected promise until the extension host restarts.
    // Identity check so a concurrently recreated promise (dispose + new call)
    // is never wiped by a stale rejection.
    void created.catch(() => {
      if (corePromise === created) {
        corePromise = undefined;
      }
    });
  }
  return corePromise;
}

/** Cline sessionId → MCP system hint added at session start (Context popover). */
const mcpSystemHintBySession = new Map<string, string>();
const MCP_SYSTEM_HINT_SESSIONS_MAX = 64;

function rememberMcpSystemHint(sessionId: string, hint: string): void {
  if (!sessionId) {
    return;
  }
  mcpSystemHintBySession.delete(sessionId);
  mcpSystemHintBySession.set(sessionId, String(hint || ""));
  while (mcpSystemHintBySession.size > MCP_SYSTEM_HINT_SESSIONS_MAX) {
    const oldest = mcpSystemHintBySession.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    mcpSystemHintBySession.delete(oldest);
  }
}

/** Cline sessionId → rule files of that session (Context popover). */
const ruleFilesBySession = new Map<string, ContextRuleFile[]>();

/**
 * Rule names Cline rendered under `# Rules` for this session. A reused
 * session was started with an earlier turn's service, so the names are
 * remembered per session; this turn's service only runs on core.start.
 */
type ClineRuleRecord = {
  filePath?: string;
  item?: { name?: string; disabled?: boolean };
};

function contextRuleFiles(
  sessionId: string,
  service: { listRecords?: (type: "rule") => ClineRuleRecord[] } | undefined,
  cwd: string
): ContextRuleFile[] {
  let records: ClineRuleRecord[] = [];
  try {
    records = service?.listRecords?.("rule") || [];
  } catch {
    records = [];
  }
  const home = os.homedir();
  const files = records
    .filter((record) => record.item?.name && record.item.disabled !== true)
    .map((record) => {
      const filePath = String(record.filePath || "");
      const rel = filePath && cwd ? path.relative(cwd, filePath) : "";
      const label =
        rel && !rel.startsWith("..") && !path.isAbsolute(rel)
          ? rel
          : filePath.startsWith(home)
            ? `~${filePath.slice(home.length)}`
            : filePath;
      return { name: String(record.item?.name), label: label || undefined };
    });
  if (files.length) {
    ruleFilesBySession.delete(sessionId);
    ruleFilesBySession.set(sessionId, files);
    while (ruleFilesBySession.size > MCP_SYSTEM_HINT_SESSIONS_MAX) {
      const oldest = ruleFilesBySession.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      ruleFilesBySession.delete(oldest);
    }
    return files;
  }
  return ruleFilesBySession.get(sessionId) || [];
}

function mapHarborModeToCline(agentMode?: string): ClineMode {
  const id = String(agentMode || "agent").toLowerCase();
  if (id === "plan" || id === "ask") {
    return "plan";
  }
  // Custom modes: honor Settings tools policy (readonly → same engine as Plan).
  const mode = getModeById(agentMode);
  if (mode.tools === "readonly") {
    return "plan";
  }
  return "act";
}

function workspaceCwd(): string {
  return (
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd()
  );
}

/** Root for project memory / learned errors — empty without an open folder. */
function memoryWorkspaceRoot(): string {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "";
}

let vscodeCodeNavBackend: CodeNavBackend | undefined;

/**
 * IDE code intelligence for `code_nav` / `rename_symbol`: the JetBrains
 * sidecar installs a reverse-RPC backend (Kotlin PSI); VS Code uses its own
 * `vscode.execute*Provider` commands.
 */
function harborCodeNavBackend(): CodeNavBackend {
  const host = getCodeNavHostBackend();
  if (host) {
    return host;
  }
  vscodeCodeNavBackend = vscodeCodeNavBackend || createVscodeCodeNavBackend();
  return vscodeCodeNavBackend;
}

/**
 * `code_nav` in every mode (read-only); `rename_symbol` only in act — it
 * writes files, so Plan/Ask (Cline `plan`) never get it.
 */
function harborCodeNavTools(
  createTool: Parameters<typeof createCodeNavTool>[0],
  workspaceRoot: string,
  allowRename: boolean
): unknown[] {
  const options = {
    workspaceRoot: workspaceRoot || memoryWorkspaceRoot() || process.cwd(),
    getBackend: harborCodeNavBackend,
    onFilesChanged: (paths: string[]) => {
      for (const p of paths) {
        noteTurnEditedPath(p);
      }
    },
  };
  return [
    createCodeNavTool(createTool, options),
    ...(allowRename ? [createRenameSymbolTool(createTool, options)] : []),
  ];
}

/**
 * Cline's base prompt already renders `{{CWD}}` into a `<env>` block, so this
 * guard normally no-ops (it detects the existing Working Directory line).
 * Kept as a safety net: if a custom user `rules` value somehow lacks cwd, we
 * still stamp it so tools resolve under the open VS Code folder instead of
 * invented sandbox paths like `/home/cline/project`.
 */
function harborWorkspaceEnvBlock(cwd: string): string {
  const root = String(cwd || "").trim() || process.cwd();
  return [
    "Environment you are running in:",
    "<env>",
    `1. Platform: ${process.platform}`,
    `2. Date: ${new Date().toLocaleDateString()}`,
    `3. IDE: ${hostIdeName()}`,
    `4. Working Directory: ${root}`,
    "</env>",
    "Use absolute paths under Working Directory (or paths relative to it).",
    "Do not invent sandbox paths such as /home/cline/project.",
  ].join("\n");
}

function ensureHarborWorkspaceEnv(
  systemPrompt: string,
  cwd: string
): string {
  const prompt = String(systemPrompt || "");
  const root = String(cwd || "").trim();
  if (
    root &&
    prompt.includes(root) &&
    /Working Directory:/i.test(prompt)
  ) {
    return prompt;
  }
  return [prompt, harborWorkspaceEnvBlock(root)]
    .filter((part) => String(part || "").trim())
    .join("\n\n");
}

function previewJson(value: unknown, max = 180): string {
  try {
    const raw =
      typeof value === "string" ? value : JSON.stringify(value ?? {});
    return raw.length > max ? `${raw.slice(0, max)}…` : raw;
  } catch {
    return "";
  }
}

function textFromMessageContent(content: ClineMessageContent | undefined): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .filter(
      (p): p is { type: "text"; text: string } =>
        !!p && typeof p === "object" && p.type === "text"
    )
    .map((p) => p.text)
    .join("");
}

/** Prefer the last assistant text part from a Cline result transcript. */
function lastAssistantTextFromMessages(
  messages: readonly ClineHistoryMessage[] | undefined
): string {
  if (!messages?.length) {
    return "";
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role !== "assistant") {
      continue;
    }
    const text = textFromMessageContent(msg.content).trim();
    if (text) {
      return text;
    }
  }
  return "";
}

function summaryFromSubmitInput(input: unknown): string {
  let value: unknown = input;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return "";
    }
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      // Bare summary string (unusual, but usable as finale).
      return trimmed.length >= 10 ? trimmed : "";
    }
  }
  if (!value || typeof value !== "object") {
    return "";
  }
  const row = value as {
    summary?: unknown;
    args?: unknown;
    input?: unknown;
  };
  const summary = row.summary;
  if (typeof summary === "string" && summary.trim()) {
    return summary.trim();
  }
  // Nested shapes from some adapters / partial updates.
  if (row.args !== undefined) {
    return summaryFromSubmitInput(row.args);
  }
  if (row.input !== undefined && row.input !== input) {
    return summaryFromSubmitInput(row.input);
  }
  return "";
}

function isSubmitAndExitToolName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n === "submit_and_exit" ||
    n === "attempt_completion" ||
    n.endsWith("submit_and_exit")
  );
}

/**
 * Cline often ends the turn with submit_and_exit({ summary }) and little/no
 * assistant text. Harbor's Plan card needs that summary as the finale.
 */
function submitSummaryFromMessages(
  messages: readonly ClineHistoryMessage[] | undefined
): string {
  if (!messages?.length) {
    return "";
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role !== "assistant" || !Array.isArray(msg.content)) {
      continue;
    }
    for (let j = msg.content.length - 1; j >= 0; j -= 1) {
      const part = msg.content[j];
      if (!part || typeof part !== "object") {
        continue;
      }
      const row = part as {
        type?: string;
        name?: string;
        toolName?: string;
        input?: unknown;
        arguments?: unknown;
      };
      const name = String(row.name || row.toolName || "");
      if (
        (row.type === "tool_use" ||
          row.type === "tool-call" ||
          row.type === "tool_call") &&
        isSubmitAndExitToolName(name)
      ) {
        const summary =
          summaryFromSubmitInput(row.input) ||
          summaryFromSubmitInput(row.arguments);
        if (summary) {
          return summary;
        }
      }
    }
  }
  return "";
}

function submitSummaryFromToolCalls(toolCalls: unknown): string {
  if (!Array.isArray(toolCalls)) {
    return "";
  }
  for (let i = toolCalls.length - 1; i >= 0; i -= 1) {
    const row = toolCalls[i];
    if (!row || typeof row !== "object") {
      continue;
    }
    const tc = row as {
      name?: unknown;
      toolName?: unknown;
      input?: unknown;
      args?: unknown;
    };
    const name = String(tc.toolName || tc.name || "");
    if (!isSubmitAndExitToolName(name)) {
      continue;
    }
    const summary =
      summaryFromSubmitInput(tc.input) || summaryFromSubmitInput(tc.args);
    if (summary) {
      return summary;
    }
  }
  return "";
}

/**
 * Prefer submit_and_exit.summary as the turn finale (Cline's completion
 * payload). Keep streamed/result text only when it already has a longer
 * tagged plan.
 */
/** `<proposed_plan>` marker (raw or entity-escaped) — Plan-card finale tag. */
const PROPOSED_PLAN_TAGS_RE = /(?:<proposed_plan>|&lt;proposed_plan&gt;)/i;

function pickFinalAssistantText(options: {
  resultText: string;
  streamedText: string;
  submitSummary: string;
  messagesText: string;
  aborted: boolean;
  abortPlaceholder: string;
}): string {
  const stream =
    options.resultText.trim() ||
    options.streamedText.trim() ||
    options.messagesText.trim();
  const submit = options.submitSummary.trim();
  if (submit) {
    const streamHasTags = PROPOSED_PLAN_TAGS_RE.test(stream);
    const submitHasTags = PROPOSED_PLAN_TAGS_RE.test(submit);
    if (streamHasTags && !submitHasTags && stream.length > submit.length) {
      return stream;
    }
    return submit;
  }
  return stream || (options.aborted ? options.abortPlaceholder : "");
}

function reasoningFromMessageContent(
  content: ClineMessageContent | undefined
): string {
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .filter(
      (p): p is { type: "thinking"; thinking: string } =>
        !!p && typeof p === "object" && p.type === "thinking"
    )
    .map((p) => p.thinking)
    .join("");
}

const MAX_HISTORY_IMAGES = MAX_ATTACHMENTS;
/** data: URL length for a MAX_IMAGE_BYTES payload (base64 + header). */
const MAX_HISTORY_IMAGE_CHARS = Math.ceil(MAX_IMAGE_BYTES * (4 / 3)) + 128;

function isUsableImageDataUrl(url: string | undefined): url is string {
  return Boolean(
    url &&
      url.startsWith("data:image/") &&
      url.length <= MAX_HISTORY_IMAGE_CHARS
  );
}

function imageDedupKey(att: MessageAttachment | undefined, url: string): string {
  return att?.storageKey || att?.id || url.slice(-96);
}

function isImageAttachmentLike(
  att: { kind?: string; mime?: string } | undefined
): boolean {
  if (!att) {
    return false;
  }
  if (att.kind === "image") {
    return true;
  }
  return String(att.mime || "")
    .toLowerCase()
    .startsWith("image/");
}

function harborTurnHasImages(
  history: ChatMessage[],
  current?: MessageAttachment[]
): boolean {
  if ((current || []).some((att) => isImageAttachmentLike(att))) {
    return true;
  }
  for (const msg of history) {
    if (msg.role !== "user") {
      continue;
    }
    if ((msg.attachments || []).some((att) => isImageAttachmentLike(att))) {
      return true;
    }
    if (!Array.isArray(msg.content)) {
      continue;
    }
    if (
      msg.content.some(
        (part) => part && typeof part === "object" && part.type === "image_url"
      )
    ) {
      return true;
    }
  }
  return false;
}

async function pushImageDataUrl(
  att: MessageAttachment | undefined,
  url: string | undefined,
  out: string[],
  seen: Set<string>
): Promise<void> {
  if (!isUsableImageDataUrl(url) || out.length >= MAX_HISTORY_IMAGES) {
    return;
  }
  const key = imageDedupKey(att, url);
  if (seen.has(key) || seen.has(url.slice(-96))) {
    return;
  }
  seen.add(key);
  seen.add(url.slice(-96));
  out.push(url);
}

/**
 * Current-turn images first, then earlier chat attachments.
 * OpenAI-compatible gateways (and Cline compact) often keep pixels only on
 * the latest user message — follow-ups like «что на картинке?» otherwise
 * get no image and the model invents a scene.
 */
async function collectTurnImageDataUrls(
  current: MessageAttachment[] | undefined,
  history: ChatMessage[],
  storageUri: vscode.Uri | undefined
): Promise<{ urls: string[]; fromCurrent: number; fromHistory: number }> {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const att of current || []) {
    if (!isImageAttachmentLike(att)) {
      continue;
    }
    await pushImageDataUrl(
      att,
      await attachmentPreviewDataUrl(att, storageUri),
      urls,
      seen
    );
  }
  const fromCurrent = urls.length;
  for (const msg of history) {
    if (msg.role !== "user") {
      continue;
    }
    for (const att of msg.attachments || []) {
      if (!isImageAttachmentLike(att)) {
        continue;
      }
      await pushImageDataUrl(
        att,
        await attachmentPreviewDataUrl(att, storageUri),
        urls,
        seen
      );
    }
    if (!Array.isArray(msg.content)) {
      continue;
    }
    for (const part of msg.content) {
      if (!part || typeof part !== "object" || part.type !== "image_url") {
        continue;
      }
      await pushImageDataUrl(
        undefined,
        String(part.image_url?.url || "").trim(),
        urls,
        seen
      );
    }
  }
  return {
    urls,
    fromCurrent,
    fromHistory: Math.max(0, urls.length - fromCurrent),
  };
}

function historyVisionNudge(lang: "en" | "ru"): string {
  return lang === "ru"
    ? "К этому сообщению снова приложены изображения из более ранних реплик чата. Если вопрос про картинку — смотри их, не выдумывай другую сцену."
    : "Images from earlier in this conversation are attached again. If the question refers to a picture, use those images; do not invent a different scene.";
}

/** Follow-up like «что на скрине слева?» — not «какая версия у проекта». */
function userQuestionRefersToPriorImages(text: string): boolean {
  return /картинк|изображен|скрин(?:шот)?|вложен|макет|на фото|это фото|аттач|attachments?|screenshots?|mockups?|\bimages?\b|\bpictures?\b|\bphotos?\b|\bdiagrams?\b/i.test(
    String(text || "")
  );
}

const HISTORY_VISION_NUDGE_PREFIX =
  /^(?:К этому сообщению снова приложены изображения[\s\S]*?\n\n|Images from earlier in this conversation are attached again\.[\s\S]*?\n\n)/;

/** Drop per-turn IDE dump from stored Cline user rows so a fork is not 50k+ tokens of app.tsx before the pixels. */
function harborUserTextForClineHistory(text: string): string {
  let s = String(text || "").trim();
  s = s.replace(HISTORY_VISION_NUDGE_PREFIX, "");
  const marker = "[Harbor turn context]";
  const idx = s.indexOf(marker);
  if (idx >= 0) {
    s = s.slice(0, idx).trim();
  }
  return s;
}

function harborUserHadImage(msg: ChatMessage): boolean {
  if ((msg.attachments || []).some((att) => isImageAttachmentLike(att))) {
    return true;
  }
  if (!Array.isArray(msg.content)) {
    return false;
  }
  return msg.content.some(
    (part) => part && typeof part === "object" && part.type === "image_url"
  );
}

function lastHistoryImageAttachments(
  history: ChatMessage[]
): MessageAttachment[] | undefined {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i];
    if (msg?.role !== "user") {
      continue;
    }
    const atts = (msg.attachments || []).filter((att) =>
      isImageAttachmentLike(att)
    );
    if (atts.length) {
      return atts;
    }
  }
  return undefined;
}

/** Cline ImageContent: `{ type:"image", data: rawBase64, mediaType }` — not `{ image: dataUrl }`. */
function clineImageFromDataUrl(
  url: string | undefined
): { type: "image"; mediaType: string; data: string } | undefined {
  const value = String(url || "").trim();
  const match = value.match(/^data:([^;,]+);base64,(.+)$/);
  if (!match?.[1] || !match[2] || !isUsableImageDataUrl(value)) {
    return undefined;
  }
  return { type: "image", mediaType: match[1], data: match[2] };
}

async function clineImageBlocksForHarborUser(
  msg: ChatMessage,
  storageUri: vscode.Uri | undefined
): Promise<Array<{ type: "image"; mediaType: string; data: string }>> {
  const blocks: Array<{ type: "image"; mediaType: string; data: string }> = [];
  const seen = new Set<string>();
  const push = (url: string | undefined) => {
    const block = clineImageFromDataUrl(url);
    if (!block || seen.has(block.data) || blocks.length >= MAX_HISTORY_IMAGES) {
      return;
    }
    seen.add(block.data);
    blocks.push(block);
  };
  for (const att of msg.attachments || []) {
    if (!isImageAttachmentLike(att)) {
      continue;
    }
    push(await attachmentPreviewDataUrl(att, storageUri));
  }
  if (!Array.isArray(msg.content)) {
    return blocks;
  }
  for (const part of msg.content) {
    if (!part || typeof part !== "object" || part.type !== "image_url") {
      continue;
    }
    push(String(part.image_url?.url || "").trim());
  }
  return blocks;
}

async function harborHistoryToClineMessages(
  history: ChatMessage[],
  storageUri?: vscode.Uri,
  priorUiMessages?: UiMessage[]
): Promise<ClineHistoryMessage[]> {
  // Put pixels on the original user rows in Cline's ImageContent shape.
  // A fork / model-switch starts a *new* Cline session; without this, GLM
  // only sees images on the latest prompt (often after a huge text dump).
  const out: ClineHistoryMessage[] = [];
  let n = 0;
  for (const msg of history) {
    if (msg.role !== "user" && msg.role !== "assistant") {
      continue;
    }
    const text =
      typeof msg.content === "string"
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content
              .map((p) =>
                p && typeof p === "object" && "text" in p
                  ? String((p as { text?: string }).text || "")
                  : ""
              )
              .join("")
          : "";
    const trimmed = text.trim();
    const images =
      msg.role === "user"
        ? await clineImageBlocksForHarborUser(msg, storageUri)
        : [];
    const textForHistory =
      msg.role === "user"
        ? harborUserTextForClineHistory(trimmed) ||
          (images.length || harborUserHadImage(msg) ? "(image)" : "")
        : trimmed;
    if (!textForHistory && !images.length) {
      continue;
    }
    n += 1;
    let content: ClineMessageContent;
    if (msg.role === "assistant" && msg.reasoning_content) {
      content = [
        { type: "thinking", thinking: String(msg.reasoning_content) },
        { type: "text", text: textForHistory },
      ];
    } else if (images.length) {
      content = [...images, { type: "text", text: textForHistory || "(image)" }];
    } else {
      content = textForHistory;
    }
    out.push({
      role: msg.role,
      content,
      id: `harbor-hist-${n}`,
      ts: Date.now() - (history.length - n) * 1000,
    });
  }
  // Seed a fresh session with a compact digest of prior tool activity. The
  // live Cline session is replayed only when reused; idle-eviction / reload /
  // fingerprint change start a fresh session that would otherwise see just
  // user+assistant text and lose "what was read/edited/ran". The digest is a
  // single assistant message summarizing tool calls so the model does not
  // re-read files it already inspected.
  const digest = toolActivityDigest(priorUiMessages);
  if (digest) {
    n += 1;
    out.push({
      role: "assistant",
      content: digest,
      id: `harbor-tool-digest-${n}`,
      ts: Date.now(),
    });
  }
  return out;
}

/**
 * Build a compact textual digest of persisted tool / compaction / checkpoint
 * steps for seeding a fresh Cline session. Only completed (status "done")
 * tool steps are included — in-flight / errored rows from an aborted turn are
 * dropped so the model does not act on half-finished work. Returns undefined
 * when there is nothing worth replaying.
 */
function toolActivityDigest(
  uiMessages: UiMessage[] | undefined
): string | undefined {
  if (!uiMessages || !uiMessages.length) {
    return undefined;
  }
  const lines: string[] = [];
  for (const m of uiMessages) {
    if (m.role !== "tool" || !m.step) {
      continue;
    }
    const step = m.step;
    // Skip transient phases: keep only settled tool calls, not compaction /
    // checkpoint / retry markers or todo progress cards (those reseed via UI).
    if (step.kind !== "tool") {
      continue;
    }
    if (step.status && step.status !== "done") {
      continue;
    }
    const name = String(step.name || "tool").trim();
    const args = String(step.argsPreview || "").trim();
    const result = String(step.resultPreview || "").trim();
    let line = `- ${name}`;
    if (args) {
      line += `(${args})`;
    }
    if (result) {
      // Keep the digest compact; step result previews are already truncated.
      line += ` → ${result}`;
    }
    lines.push(line);
  }
  if (!lines.length) {
    return undefined;
  }
  return [
    "[Ранее в этом чате уже выполнены инструменты:]",
    ...lines,
    "Учитывай эту проделанную работу и не повторяй уже сделанные чтения/правки.",
  ].join("\n");
}

function mergeUserAttachmentsOntoHistory(
  mapped: ChatMessage[],
  prior: ChatMessage[],
  current?: MessageAttachment[]
): ChatMessage[] {
  const priorUsers = prior.filter((m) => m.role === "user");
  const userIndexes = mapped
    .map((m, i) => (m.role === "user" ? i : -1))
    .filter((i) => i >= 0);
  const lastUserIndex = userIndexes[userIndexes.length - 1];
  let u = 0;
  return mapped.map((msg, index) => {
    if (msg.role !== "user") {
      return msg;
    }
    const fromPrior = priorUsers[u]?.attachments;
    u += 1;
    const atts =
      index === lastUserIndex && current?.length ? current : fromPrior;
    if (!atts?.length) {
      return msg;
    }
    return {
      ...msg,
      attachments: atts.map((a) => stripAttachmentPayload(a)),
    };
  });
}

function clineContentHasImages(content: ClineMessageContent | undefined): boolean {
  if (!Array.isArray(content)) {
    return false;
  }
  return content.some((part) => {
    if (!part || typeof part !== "object") {
      return false;
    }
    return part.type === "image" || part.type === "image_url";
  });
}

function clineMessagesToHarborHistory(
  messages: readonly ClineHistoryMessage[]
): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const msg of messages) {
    if (msg.role === "user") {
      const text = textFromMessageContent(msg.content).trim();
      if (text || clineContentHasImages(msg.content)) {
        out.push({ role: "user", content: text });
      }
      continue;
    }
    if (msg.role === "assistant") {
      const text = textFromMessageContent(msg.content).trim();
      const reasoning = reasoningFromMessageContent(msg.content);
      if (text || reasoning) {
        const row: ChatMessage = { role: "assistant", content: text || "" };
        if (reasoning) {
          row.reasoning_content = reasoning;
        }
        out.push(row);
      }
    }
  }
  return out;
}

function looksLikeEditTool(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n === "editor" ||
    n === "apply_patch" ||
    n.includes("edit") ||
    n.includes("write") ||
    n.includes("patch")
  );
}

/**
 * Cline editor/apply_patch catch failures and return `{ success: false, error }`
 * without throwing. Treat that as a real tool failure so the model retries
 * instead of narrating "done" while the disk is unchanged.
 * spawn_agent returns `{ finishReason: "error", text }` the same soft way.
 */
function toolOutputIsSoftFail(output: unknown): boolean {
  if (!output || typeof output !== "object") {
    return false;
  }
  const row = output as { success?: unknown; finishReason?: unknown };
  if (row.success === false) {
    return true;
  }
  return String(row.finishReason || "").trim() === "error";
}

function errorMessageFromToolOutput(output: unknown): string {
  if (!output || typeof output !== "object") {
    return "";
  }
  const row = output as { error?: unknown; text?: unknown; finishReason?: unknown };
  const err = row.error;
  if (typeof err === "string" && err.trim()) {
    return err.trim();
  }
  if (String(row.finishReason || "").trim() === "error") {
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (text) {
      return text;
    }
  }
  try {
    return JSON.stringify(output);
  } catch {
    return "tool failed";
  }
}

/** Full text payload of a tool result (string output or common wrappers). */
function textFromToolOutput(output: unknown): string {
  if (typeof output === "string") {
    return output.trim();
  }
  if (!output || typeof output !== "object") {
    return "";
  }
  const row = output as {
    text?: unknown;
    result?: unknown;
    content?: unknown;
  };
  if (typeof row.text === "string") {
    return row.text.trim();
  }
  if (typeof row.result === "string") {
    return row.result.trim();
  }
  if (Array.isArray(row.content)) {
    return row.content
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text?: unknown }).text || "")
          : ""
      )
      .join("")
      .trim();
  }
  return "";
}

function pathFromToolInput(input: unknown): string | undefined {
  if (!input || typeof input !== "object") {
    return undefined;
  }
  const obj = input as Record<string, unknown>;
  for (const key of ["path", "file_path", "filePath", "target"]) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

/** Prefer spawn_agent text summary over raw JSON for step cards. */
function shortSpawnErrorMessage(text: string): string {
  const raw = String(text || "").trim();
  if (!raw) {
    return "";
  }
  const msgMatch = raw.match(/"message"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (msgMatch) {
    return msgMatch[1]
      .replace(/\\"/g, '"')
      .replace(/\\n/g, " ")
      .trim()
      .slice(0, 140);
  }
  const codeMatch = raw.match(/"code"\s*:\s*"([^"]+)"/);
  if (codeMatch) {
    return codeMatch[1].trim();
  }
  const first = raw
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  return String(first || raw)
    .replace(/^litellm\.\w+:\s*/i, "")
    .replace(/^APIError:\s*/i, "")
    .slice(0, 140);
}

function spawnAgentResultPreview(
  toolName: string,
  output: unknown,
  errMsg: string
): string {
  if (errMsg) {
    return shortSpawnErrorMessage(errMsg) || previewJson(errMsg, 240);
  }
  if (toolName === "spawn_agent" && output && typeof output === "object") {
    const row = output as {
      text?: unknown;
      finishReason?: unknown;
    };
    const finish = String(row.finishReason || "").trim();
    const text = String(row.text || "").trim();
    if (finish === "error" && text) {
      return shortSpawnErrorMessage(text) || text.slice(0, 140);
    }
    if (text) {
      return text.length > 240 ? `${text.slice(0, 237)}...` : text;
    }
  }
  return previewJson(output, 240);
}

/**
 * spawn_agent input starts with a long systemPrompt, so a plain 180-char
 * previewJson truncation loses the task and every step card renders as an
 * anonymous "Субагент". Keep the task first and cap it so it survives.
 */
function spawnAgentArgsPreview(toolName: string, input: unknown): string {
  if (toolName === "spawn_agent" && input && typeof input === "object") {
    const row = input as { task?: unknown; prompt?: unknown };
    const task =
      typeof row.task === "string"
        ? row.task.trim()
        : typeof row.prompt === "string"
          ? row.prompt.trim()
          : "";
    if (task) {
      const capped = task.length > 150 ? `${task.slice(0, 147)}…` : task;
      return JSON.stringify({ task: capped });
    }
  }
  return previewJson(input);
}

type ToolResultRow = {
  query?: unknown;
  result?: unknown;
  error?: unknown;
  success?: unknown;
};

/** Normalize a Cline tool output into a row array (read_files/run_commands/…). */
function asToolResultRows(output: unknown): ToolResultRow[] {
  if (Array.isArray(output)) {
    return output.filter(
      (r): r is ToolResultRow => !!r && typeof r === "object"
    );
  }
  if (output && typeof output === "object") {
    return [output as ToolResultRow];
  }
  return [];
}

/** Extract a short tail (first ~3 non-empty lines) from a string. */
function firstLines(value: unknown, max = 3): string {
  const text = typeof value === "string" ? value : "";
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.slice(0, max).join(" · ");
}

/**
 * Extract structured per-tool metrics from a Cline tool result + input so the
 * webview can render precise one-line labels (paths, match counts, exit codes)
 * without re-parsing opaque resultPreview JSON.
 *
 * Handles current Cline tool names: read_files, search_codebase, run_commands,
 * editor, apply_patch. Returns undefined for tools with no useful metrics.
 */
function parseToolMetrics(
  toolName: string,
  output: unknown,
  input: unknown
): ToolStepMetrics | undefined {
  const name = String(toolName || "").trim();
  const inputObj =
    input && typeof input === "object" ? (input as Record<string, unknown>) : {};

  if (name === "read_files") {
    const rows = asToolResultRows(output);
    const files: string[] = [];
    let lines = 0;
    for (const r of rows) {
      const q = String(r.query || "").trim();
      // query is "<path>" or "<path>:<start>-<end>"; strip the range suffix.
      const path = q.split(":")[0].trim();
      if (path) {
        files.push(path);
      }
      const resultText = typeof r.result === "string" ? r.result : "";
      if (resultText) {
        lines += resultText.split("\n").length;
      }
    }
    // Fallback to input file list when output rows have no query paths.
    if (!files.length) {
      const fromInput = collectInputPaths(inputObj);
      files.push(...fromInput);
    }
    return {
      ...(files.length ? { files } : {}),
      ...(lines > 0 ? { lines } : {}),
    };
  }

  if (name === "search_codebase") {
    const rows = asToolResultRows(output);
    let matches = 0;
    for (const r of rows) {
      const text = typeof r.result === "string" ? r.result : "";
      // Cline search formatter: "Found N results for pattern: <q>".
      const m = text.match(/Found\s+(\d+)\s+results?/i);
      if (m) {
        matches += Number(m[1] || 0);
      }
    }
    return matches > 0 ? { matches } : undefined;
  }

  if (name === "run_commands") {
    const rows = asToolResultRows(output);
    let exitCode: number | undefined;
    let errorOut = "";
    for (const r of rows) {
      if (r.success === false) {
        const errText = typeof r.error === "string" ? r.error : "";
        const codeMatch = errText.match(/code\s+(\d+)/i);
        if (codeMatch && exitCode === undefined) {
          exitCode = Number(codeMatch[1]);
        }
        if (!errorOut) {
          errorOut = firstLines(r.result, 2) || firstLines(errText, 2);
        }
      }
    }
    if (exitCode !== undefined || errorOut) {
      return {
        ...(exitCode !== undefined ? { exitCode } : {}),
        ...(errorOut ? { errorOut } : {}),
      };
    }
    return undefined;
  }

  if (name === HTTP_REQUEST_TOOL) {
    const rows = asToolResultRows(output);
    let httpStatus: number | undefined;
    for (const r of rows) {
      const text = typeof r.result === "string" ? r.result : "";
      const m = text.match(/^HTTP (\d{3})\b/m);
      if (m) {
        httpStatus = Number(m[1]);
        break;
      }
    }
    const url = typeof inputObj.url === "string" ? inputObj.url.trim() : "";
    const method = String(inputObj.method || "GET").trim().toUpperCase();
    return {
      ...(url ? { httpUrl: url } : {}),
      ...(method ? { httpMethod: method } : {}),
      ...(httpStatus !== undefined ? { httpStatus } : {}),
    };
  }

  if (name === "editor") {
    const filePath = pathFromToolInput(inputObj);
    // create vs replace: editor creates when there is no old_text and no insert_line.
    const hasOldText =
      typeof inputObj.old_text === "string" && inputObj.old_text.length > 0;
    const hasInsertLine = inputObj.insert_line !== undefined && inputObj.insert_line !== null;
    const created = !hasOldText && !hasInsertLine;
    return {
      ...(filePath ? { files: [filePath] } : {}),
      created,
    };
  }

  if (name === "apply_patch") {
    return undefined;
  }

  return undefined;
}

/** Collect file paths from common read_files input shapes. */
function collectInputPaths(input: Record<string, unknown>): string[] {
  const out: string[] = [];
  const pushPath = (v: unknown) => {
    if (typeof v === "string" && v.trim()) {
      out.push(v.trim());
    } else if (v && typeof v === "object") {
      const p = (v as Record<string, unknown>).path;
      if (typeof p === "string" && p.trim()) {
        out.push(p.trim());
      }
    }
  };
  for (const key of ["files", "paths", "file_paths"]) {
    const v = input[key];
    if (Array.isArray(v)) {
      v.forEach(pushPath);
    } else if (v !== undefined) {
      pushPath(v);
    }
  }
  return out;
}

function emitStep(
  callbacks: AgentRunCallbacks,
  event: AgentStepEvent
): void {
  callbacks.onStep?.(event);
}

function newSessionId(): string {
  return `harbor-${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 9)}`;
}

function clineSessionFingerprint(parts: {
  mode: string;
  model: string;
  cwd: string;
  spawn: boolean;
  parallel: number;
  compact: boolean;
  compactAt: number;
  reasoning: string;
  mcp: string;
  approvals: string;
  loadout: string;
  checkpoints: boolean;
  promptCache: boolean;
  prompt: string;
  tdd: boolean;
}): string {
  return [
    parts.mode,
    parts.model,
    parts.cwd,
    parts.spawn ? "1" : "0",
    String(parts.parallel),
    parts.compact ? "1" : "0",
    String(parts.compactAt),
    parts.reasoning,
    parts.mcp,
    parts.approvals,
    parts.loadout,
    parts.checkpoints ? "1" : "0",
    parts.promptCache ? "1" : "0",
    parts.tdd ? "1" : "0",
    parts.prompt,
  ].join("|");
}

function isUnusableClineSessionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || "");
  return /session_not_found|session_run_in_progress|Session not found/i.test(
    message
  );
}

/**
 * Activation-time warm-up: create the shared Cline core while the user is
 * still typing, so the first turn does not pay for it. Best-effort.
 */
export function prewarmClineCore(): void {
  try {
    void getClineCore(loadClineBundle()).catch(() => undefined);
  } catch {
    /* warm-up only */
  }
}

async function stopLiveClineSession(live: LiveClineChat): Promise<void> {
  try {
    const bundle = loadClineBundle();
    const core = await getClineCore(bundle);
    await core.abort(live.sessionId, "harbor-discard").catch(() => {
      /* ignore */
    });
    await core.stop(live.sessionId);
  } catch {
    /* already gone */
  }
  disposeSessionToolLoadout(live.sessionId);
}

/** Drop the live Cline session for a Harbor chat (regenerate / edit / delete). */
export async function discardClineChatSession(
  chatId: string
): Promise<void> {
  const id = String(chatId || "").trim();
  if (!id) {
    return;
  }
  clearIdleEvictTimer(id);
  clearToolFailures(id);
  const live = liveClineByChatId.get(id);
  if (!live) {
    return;
  }
  liveClineByChatId.delete(id);
  await stopLiveClineSession(live);
}

export async function discardClineChatSessions(
  chatIds: readonly string[]
): Promise<void> {
  for (const chatId of chatIds) {
    await discardClineChatSession(chatId);
  }
}

export async function discardAllClineChatSessions(): Promise<void> {
  clearAllIdleEvictTimers();
  const ids = [...liveClineByChatId.keys()];
  await discardClineChatSessions(ids);
}

/** Keep the live session (chat is viewed or about to run). */
export function retainClineChatSession(chatId: string | undefined): void {
  // Host-level signal: Pi retains its own live sessions too.
  retainPiChatSession(chatId);
  const id = String(chatId || "").trim();
  if (!id) {
    return;
  }
  clearIdleEvictTimer(id);
  lastRetainedChatId = id;
  touchLiveClineChat(id);
}

/**
 * Stop the Cline session after idle if the chat is not retained again.
 * No-op when there is no live session.
 */
export function scheduleClineChatIdleEvict(
  chatId: string | undefined,
  delayMs: number = clineSessionIdleEvictMs()
): void {
  // Host-level signal: Pi retains / evicts its own sessions the same way.
  schedulePiChatIdleEvict(chatId, delayMs);
  const id = String(chatId || "").trim();
  if (!id || !liveClineByChatId.has(id)) {
    return;
  }
  clearIdleEvictTimer(id);
  const wait = Math.max(0, Math.floor(delayMs));
  const timer = setTimeout(() => {
    idleEvictTimers.delete(id);
    void discardClineChatSession(id);
  }, wait);
  const nodeTimer = timer as NodeJS.Timeout;
  if (typeof nodeTimer.unref === "function") {
    nodeTimer.unref();
  }
  idleEvictTimers.set(id, timer);
}

/**
 * User left `previousChatId` for `nextChatId`. Idle-evict the previous
 * session unless a turn is still running there (host schedules after the run).
 */
export function onClineActiveChatChanged(input: {
  previousChatId?: string;
  nextChatId?: string;
  previousStillRunning?: boolean;
}): void {
  // Host-level signal (the panel calls this whatever the active core is), so
  // Pi keeps its own live sessions under the same retention policy.
  onPiActiveChatChanged(input);
  const prev = String(input.previousChatId || "").trim();
  const next = String(input.nextChatId || "").trim();
  if (prev && prev !== next) {
    // The module-level terminal snapshot still holds the previous chat's
    // last command output; a fresh chat must not inherit it.
    resetTerminalSnapshot();
    if (!input.previousStillRunning) {
      scheduleClineChatIdleEvict(prev);
    }
  }
  if (next) {
    retainClineChatSession(next);
  }
}

/** Restore workspace files from a Cline checkpoint for this Harbor chat. */
export async function restoreClineChatCheckpoint(
  chatId: string,
  options?: { checkpointRunCount?: number }
): Promise<{ ok: boolean; error?: string }> {
  // Host-level control: the panel calls this whatever the active core is.
  if (agentRuntimeKind() === "pi") {
    return restorePiChatCheckpoint(chatId, {
      cwd: workspaceCwd(),
      checkpointRunCount: options?.checkpointRunCount,
    });
  }
  const id = String(chatId || "").trim();
  retainClineChatSession(id);
  const live = id ? liveClineByChatId.get(id) : undefined;
  if (!live?.sessionId) {
    return { ok: false, error: "No live session checkpoint" };
  }
  const runCount =
    Number(options?.checkpointRunCount) > 0
      ? Number(options?.checkpointRunCount)
      : live.lastCheckpointRunCount;
  if (!runCount) {
    return { ok: false, error: "No checkpoint yet in this chat" };
  }
  try {
    const bundle = loadClineBundle();
    const core = await getClineCore(bundle);
    if (typeof core.restore !== "function") {
      return { ok: false, error: "Checkpoints are not available in this runtime" };
    }
    await core.restore({
      sessionId: live.sessionId,
      checkpointRunCount: runCount,
      cwd: workspaceCwd(),
      restore: { messages: false, workspace: true },
    });
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message };
  }
}

/**
 * Compare a Cline checkpoint against the current workspace: returns per-file
 * content diffs (checkpoint snapshot on the left, worktree on the right).
 */
export async function compareClineChatCheckpoint(
  chatId: string,
  options?: { checkpointRunCount?: number }
): Promise<{
  ok: boolean;
  diffs?: Array<{ filePath: string; leftContent: string; rightContent: string }>;
  error?: string;
}> {
  // Host-level control: the panel calls this whatever the active core is.
  if (agentRuntimeKind() === "pi") {
    return comparePiChatCheckpoint(chatId, {
      cwd: workspaceCwd(),
      checkpointRunCount: options?.checkpointRunCount,
    });
  }
  const id = String(chatId || "").trim();
  retainClineChatSession(id);
  const live = id ? liveClineByChatId.get(id) : undefined;
  if (!live?.sessionId) {
    return { ok: false, error: "No live session checkpoint" };
  }
  const runCount =
    Number(options?.checkpointRunCount) > 0
      ? Number(options?.checkpointRunCount)
      : live.lastCheckpointRunCount;
  if (!runCount) {
    return { ok: false, error: "No checkpoint yet in this chat" };
  }
  try {
    const bundle = loadClineBundle();
    const core = await getClineCore(bundle);
    if (typeof core.compareCheckpoint !== "function") {
      return { ok: false, error: "Checkpoint compare is not available in this runtime" };
    }
    const result = await core.compareCheckpoint({
      sessionId: live.sessionId,
      checkpointRunCount: runCount,
      cwd: workspaceCwd(),
    });
    return { ok: true, diffs: result.diffs || [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message };
  }
}

/** Extension shutdown: stop chats and dispose the shared ClineCore host. */
export async function disposeClineRuntime(): Promise<void> {
  await discardAllClineChatSessions();
  const pending = corePromise;
  corePromise = undefined;
  if (!pending) {
    return;
  }
  try {
    const core = await pending;
    await core.dispose?.();
  } catch {
    /* ignore */
  }
}

/**
 * Build a `providerConfig` for ClineCore `start` that surfaces upstream 4xx/5xx
 * bodies. Without this, openai-compatible / LiteLLM/OpenRouter rejections arrive
 * as bare "Request failed with status code 400" and the real cause is invisible —
 * especially painful for spawn_agent children.
 *
 * With per-provider prompt-cache enabled (agentPanel.providers[].promptCache,
 * falling back to agentPanel.promptCache.enabled) also carries gateway routing
 * metadata so the Cline gateway emits Anthropic-style cache_control markers for
 * this model (the session providerConfig.metadata is forwarded into the gateway
 * by the vendor handler-factory patch; without it the metadata is silently dropped).
 */
function buildHarborProviderConfig(
  modelInfo?: ClineKnownModelInfo,
  options?: {
    promptCache?: boolean;
    providerId?: string;
    model?: string;
    baseUrl?: string;
    /** Gennadiy gateway: fresh Keycloak token per request + 401 retry. */
    gennadiyAuth?: boolean;
    /** Run reasoning level; `none` adds `reasoning_effort: "none"` on the wire. */
    reasoningEffort?: string;
  }
): {
  providerId: string;
  fetch: typeof fetch;
  modelInfo?: ClineKnownModelInfo;
  knownModels?: Record<string, ClineKnownModelInfo>;
  metadata?: {
    routing: {
      promptCache: {
        format: "anthropic-cache-control";
        routes: Array<{
          matcher: "model-id";
          modelId: string;
          requiredCapability: "prompt-cache";
        }>;
      };
    };
  };
  options: {
    onResponseError: (response: {
      status: number;
      clone: () => { text: () => Promise<string> };
    }) => Promise<void>;
  };
} {
  const promptCacheEnabled = Boolean(options?.promptCache);
  const sessionModelId = String(options?.model || modelInfo?.id || "");
  // Settings → model JSON `options` (e.g. chat_template_kwargs) on every
  // chat/completions body; read per request so edits apply without a restart.
  // Reasoning `none` goes first so explicit model options still win. The level
  // is part of the session fingerprint, so fixing it here per session is safe.
  const reasoningOff = reasoningOffRequestOptions(options?.reasoningEffort);
  const requestFetch = wrapFetchWithModelRequestOptions(
    wrapFetchForMiMoCompat(harborFetch as typeof fetch, {
      model: resolveApiModelId(sessionModelId),
      baseUrl: options?.baseUrl,
    }),
    () => {
      const modelOptions = sessionModelId
        ? getConfig().models.find((m) => m.id === sessionModelId)
            ?.requestOptions
        : undefined;
      return reasoningOff
        ? { ...reasoningOff, ...(modelOptions || {}) }
        : modelOptions;
    }
  );
  // The session's apiKey is fixed at core.start; the Keycloak token lives
  // ~30 min, so swap the header per request instead of restarting sessions.
  const fetchImpl = options?.gennadiyAuth
    ? wrapFetchWithGennadiyAuth(requestFetch)
    : requestFetch;
  return {
    providerId: options?.providerId || "openai-compatible",
    fetch: fetchImpl,
    ...(modelInfo
      ? {
          modelInfo,
          knownModels: { [modelInfo.id]: modelInfo },
        }
      : {}),
    ...(promptCacheEnabled && modelInfo
      ? {
          metadata: {
            routing: {
              promptCache: {
                format: "anthropic-cache-control" as const,
                routes: [
                  {
                    matcher: "model-id" as const,
                    modelId: modelInfo.id,
                    requiredCapability: "prompt-cache" as const,
                  },
                ],
              },
            },
          },
        }
      : {}),
    options: {
      onResponseError: async (response) => {
        if (response.status < 400) {
          return;
        }
        let body = "";
        try {
          body = await response.clone().text();
        } catch {
          /* body already consumed / unreadable — leave empty */
        }
        const trimmed = String(body || "").trim();
        const snippet =
          trimmed.length > 4000 ? `${trimmed.slice(0, 3997)}...` : trimmed;
        const suffix = snippet ? `: ${snippet}` : "";
        throw new Error(`upstream ${response.status}${suffix}`);
      },
    },
  };
}

/**
 * Run one Harbor chat turn via ClineCore local session host (plan/act).
 */
export async function runClineAgentTurn(options: {
  model: string;
  history: ChatMessage[];
  userText: string;
  attachments?: MessageAttachment[];
  storageUri?: vscode.Uri;
  signal?: AbortSignal;
  agentMode?: string;
  /** Harbor UI intelligence level (low|medium|high|xhigh). */
  reasoningEffort?: string;
  /** Composer TDD toggle — red-green-refactor rules in the system prompt. */
  tddMode?: boolean;
  callbacks: AgentRunCallbacks;
  lastAgentEditedPaths?: string[];
  /** Stable Harbor chat id — keeps one Cline session across turns. */
  chatId?: string;
  /** Regenerate / edit: drop the live session and re-seed from history. */
  resetSession?: boolean;
  /** Persisted UI steps (tool cards) — seed a fresh Cline session with a
   *  compact tool-activity digest when the live session cannot be reused. */
  priorUiMessages?: UiMessage[];
}): Promise<ChatMessage[]> {
  const { callbacks } = options;
  const bundle = loadClineBundle();
  const config = getConfig();
  // Cline uses fetch — honor Advanced → Validate TLS (default off).
  applyHarborTlsPolicy(config.rejectUnauthorized);
  const endpoint = resolveModelEndpoint(options.model);
  if (!endpoint.baseUrl) {
    throw new Error(
      "Нет провайдера для модели. Откройте Settings → Providers."
    );
  }

  // Map Harbor provider protocol → Cline gateway providerId.
  // "anthropic" protocol → native Anthropic provider (Messages API /v1/messages).
  // Everything else (including unset) → "openai-compatible" (Chat Completions).
  const clineProviderId =
    endpoint.protocol === "anthropic" ? "anthropic" : "openai-compatible";

  const cwd = workspaceCwd();
  const clineMode = mapHarborModeToCline(options.agentMode);

  // So Act git blockers see explicit "push" / "all changes" exceptions for this turn.
  setHarborGitGuardUserText(options.userText || "");
  // A push request anywhere earlier in this chat still counts (auto-approve only).
  setHarborGitGuardChatUserTexts(
    (options.priorUiMessages || [])
      .filter((m) => m?.role === "user")
      .map((m) => String(m.text || ""))
  );
  // Settings → auto-approve shell commands also lets `git commit` / `git push`
  // through the guard (rules below tell the model the same).
  const allowShellGit = isToolGroupAutoApproved("commands");
  setHarborGitGuardAllowShellGit(allowShellGit);

  if (shouldNotifyFigmaNeedsConnect(options.userText)) {
    callbacks.onFigmaNeedsConnect?.();
  }

  // Harbor-specific guidance rides in the rules slot so Cline's base prompt
  // (parallelism, plan/act tags, verify-after-edit, gather-context-first)
  // stays intact instead of being replaced wholesale.
  const uiLang = resolveUiLanguage(getConfig().language);
  const enableSpawnAgent = config.subagents.enabled !== false;
  /**
   * update_todo plan card — Agent/Plan. The tool stays registered for the
   * whole session (a follow-up can be multi-step); the turn-local nudge is
   * gated by needsPlanCard so short Q&A skips the extra LLM round-trip.
   */
  const harborModeId = String(options.agentMode || "agent").toLowerCase();
  const enableTodoTool = harborModeId !== "ask";
  const todoNudgeThisTurn =
    enableTodoTool && needsPlanCard(options.userText || "");
  const modeDef = getModeById(options.agentMode);
  // verify_edits only where edits are possible (not Ask / Plan / readonly custom).
  const verifyRulesEnabled =
    harborModeId !== "ask" &&
    harborModeId !== "plan" &&
    modeDef.tools !== "readonly";
  // TDD only where edits are possible (same gate as verify rules).
  const tddRulesEnabled = Boolean(options.tddMode) && modeDef.tools === "agent";
  const verifyNudgeThisTurn =
    verifyRulesEnabled && needsVerifyNudge(options.userText || "");
  // built-in / legacy defaults are full prompts (with env block) that would
  // duplicate Cline's base — swap them for the compact rules-only form.
  const customRules = isBuiltinSystemPrompt(config.systemPrompt)
    ? harborDefaultRulesForLanguage(uiLang, allowShellGit)
    : String(config.systemPrompt || "").trim();
  const modePrompt = String(modeDef.prompt || "").trim();
  const skillsConfig = config.skills;
  const hasSkillsFactory =
    typeof bundle.createUserInstructionConfigService === "function";
  // Without the factory we cannot pin directories to Harbor roots — keep skills
  // off rather than falling back to Cline's .agents/.cline auto-scan.
  const skillsMasterEnabled =
    skillsConfig.enabled !== false && hasSkillsFactory;
  const enabledSkills = skillsMasterEnabled
    ? listHarborSkills(cwd, skillsConfig).filter((s) => !s.disabled)
    : [];
  // Oversized workspace AGENTS.md: Cline would put all of it into every
  // request — take it out of Cline's rule paths and inject a capped copy.
  const oversizedAgentsMd = await loadOversizedWorkspaceAgentsMd(cwd);
  const skillsCatalogRules = harborSkillsRulesForLanguage(enabledSkills, uiLang);
  const harborRules = [
    customRules,
    // Truthful self-identification: the UI-selected model id, ahead of any
    // model names quoted by workspace AGENTS.md / rules docs.
    harborModelIdentityRulesForLanguage(options.model, uiLang),
    // Product identity + host IDE: overrides the Cline base prompt's "You are Cline".
    harborHostIdentityRulesForLanguage(hostIdeName(), uiLang),
    // Thinking cards follow the plugin UI language (Settings → language).
    harborReasoningLanguageRulesForLanguage(uiLang),
    // File paths in replies stay clickable: full paths, no `...` abbreviations.
    harborFullPathRulesForLanguage(uiLang),
    // Read batching: fewer model round trips on multi-file exploration.
    harborBatchReadsRulesForLanguage(uiLang),
    // Output token safety: route long artefacts through tool calls, not inline text.
    harborOutputTokenRulesForLanguage(uiLang),
    // After writes: collect IDE diagnostics before claiming done (Agent only).
    verifyRulesEnabled ? harborVerifyRulesForLanguage(uiLang) : "",
    // Finale needs path:line + real verify evidence — no fake «готово».
    verifyRulesEnabled ? harborEvidenceRulesForLanguage(uiLang) : "",
    // Composer TDD toggle: red-green-refactor before any behavior change.
    tddRulesEnabled ? harborTddModeRulesForLanguage(uiLang) : "",
    // When Parallel agents is on: tool + rules nudge to actually use spawn_agent.
    // When off: no tool (enableSpawnAgent false) and no rules below.
    enableSpawnAgent ? harborSubagentsRulesForLanguage(uiLang) : "",
    // update_todo plan card — registered only for Agent/Plan (see enableTodoTool).
    enableTodoTool ? harborTodoRulesForLanguage(uiLang, harborModeId) : "",
    // Skill catalog with descriptions — the Cline skills tool lists names only.
    skillsCatalogRules,
    resolveModelNeedsVisionHelper(options.model)
      ? harborVisionInspectRulesForLanguage(uiLang)
      : "",
    // Harbor Plan: «Собрать» instead of Cline's Act toggle, <proposed_plan>
    // card contract and the self-contained plan template (Ask stays plain).
    harborModeId === "plan" ? harborPlanModeRulesForLanguage(uiLang) : "",
    // Ask shares Cline's "plan" mode under the hood (see mapHarborModeToCline),
    // so Cline's base prompt always says "Plan mode" / "toggle to Act mode".
    // Override that framing so the model calls itself "Ask" to the user.
    String(options.agentMode || "").toLowerCase() === "ask"
      ? harborAskModeRulesForLanguage(uiLang)
      : "",
    // Custom Settings modes with tools: readonly also share Cline plan —
    // same Act-toggle framing fix, using the mode's display label.
    harborModeId !== "ask" &&
    harborModeId !== "plan" &&
    modeDef.tools === "readonly"
      ? harborCustomReadonlyModeRulesForLanguage(
          modeDef.label || modeDef.id,
          uiLang
        )
      : "",
    modePrompt
      ? `# Mode: ${modeDef.label || modeDef.id}\n${modePrompt}`
      : "",
    oversizedAgentsMd ? oversizedAgentsMd.rule : "",
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join("\n\n");

  const baseSystemPrompt = ensureHarborWorkspaceEnv(
    bundle.getClineDefaultSystemPrompt({
      rules: harborRules,
      ide: hostIdeName(),
      mode: clineMode,
      workspaceRoot: cwd,
      providerId: "openai-compatible",
      workspaceName: path.basename(cwd),
      platform: process.platform,
      planModeSwitchTool: false,
    }),
    cwd
  );

  const core = await getClineCore(bundle);
  const enableParallelToolCalls = config.parallelToolCalls.enabled !== false;
  const enableAutoCompact = config.autoCompact.enabled !== false;
  const enableCheckpoints = config.checkpoints.enabled !== false;
  const enablePromptCache = resolveModelPromptCache(options.model);
  /** Default matches Cline AgentConfigSchema (8 → parallel). */
  const maxParallelToolCalls = enableParallelToolCalls ? 8 : 1;
  const chatId = String(options.chatId || "").trim();
  const persistSession = Boolean(chatId);
  if (persistSession) {
    liveClineBusyChatIds.add(chatId);
  }
  const reasoningKey = String(
    resolveReasoningEffortForRun(options.model, options.reasoningEffort) || ""
  );
  const timing = new TurnTiming();
  // Lazy Figma: only reach for the network when this turn actually references
  // a Figma URL — the per-turn fingerprint must never wait on a reconnect
  // attempt (a blocked network stalls it for the OS TCP timeout otherwise).
  // Start all independent async phases in parallel — figma and fingerprint
  // are awaited next (needed for session fingerprint); images, inline,
  // mentions, history run in the background while session setup proceeds.
  timing.start("figma");
  const figmaPromise = (async () => {
    const wanted = messageHasFigmaUrl(String(options.userText || ""));
    let unavailable = false;
    if (wanted) {
      unavailable = !(await ensureHarborFigmaConnected());
    }
    return { wanted, unavailable };
  })();

  timing.start("fingerprint");
  const fingerprintPromise = harborMcpToolFingerprint(clineMode === "plan");

  timing.start("images");
  const imagesPromise = collectTurnImageDataUrls(
    options.attachments,
    options.history,
    options.storageUri
  );

  timing.start("inline");
  const inlinePromise = buildInlinedAttachmentsPrompt(
    options.userText,
    options.attachments,
    options.storageUri
  );

  timing.start("mentions");
  const mentionsPromise = buildSpecialMentionsPrompt(
    String(options.userText || "")
  );

  // History → Cline messages is not part of the fan-out: it feeds
  // `initialMessages` of a (re)started session only, so it starts below once
  // `reusedSession` is known.

  // Await figma and fingerprint — needed for session fingerprint below.
  const figmaResult = await figmaPromise;
  timing.end("figma");
  const figmaWanted = figmaResult.wanted;
  const figmaUnavailable = figmaResult.unavailable;

  const mcpFingerprint = await fingerprintPromise;
  timing.end("fingerprint");
  // systemPrompt is fixed at core.start and core.send cannot update it, so
  // any prompt-affecting change (Harbor rules, custom system prompt, Cline
  // bundle update) must recreate the session via the fingerprint.
  const promptHash = createHash("sha1")
    .update(baseSystemPrompt)
    .digest("hex")
    .slice(0, 12);
  // Timing log: what the request carries before any history (chars, not
  // tokens — AGENTS.md / rules files are added by Cline on top of this).
  timing.note("sysChars", baseSystemPrompt.length);
  timing.note(
    "mcpTools",
    mcpFingerprint ? mcpFingerprint.split(",").filter(Boolean).length : 0
  );
  timing.note("skills", enabledSkills.length);
  const droppedSkills = selectCatalogSkills(enabledSkills).dropped;
  if (droppedSkills.length) {
    timing.note("skillsDropped", droppedSkills.length);
    warnSkillCatalogDropped(droppedSkills, uiLang);
  }
  if (oversizedAgentsMd) {
    timing.note("agentsMdTruncatedFrom", oversizedAgentsMd.originalChars);
  }
  const fingerprint = clineSessionFingerprint({
    mode: String(options.agentMode || "agent").toLowerCase(),
    model: options.model,
    cwd,
    spawn: enableSpawnAgent,
    parallel: maxParallelToolCalls,
    compact: enableAutoCompact,
    // Compaction budget lives in knownModels at core.start — a new threshold
    // needs a fresh session.
    compactAt: config.autoCompact.thresholdTokens,
    reasoning: reasoningKey,
    mcp: mcpFingerprint,
    approvals: harborToolApprovalsFingerprint(),
    loadout: loadoutFingerprint(config.tools.onDemand !== false),
    checkpoints: enableCheckpoints,
    promptCache: enablePromptCache,
    tdd: tddRulesEnabled,
    prompt: promptHash,
  });

  if (persistSession && options.resetSession) {
    await discardClineChatSession(chatId);
  }
  let live = persistSession ? liveClineByChatId.get(chatId) : undefined;
  if (live && live.fingerprint !== fingerprint) {
    liveClineByChatId.delete(chatId);
    await stopLiveClineSession(live);
    live = undefined;
  }
  if (live) {
    touchLiveClineChat(chatId);
  }
  let sessionId = live?.sessionId || newSessionId();
  let reusedSession = Boolean(live);

  // History messages feed `initialMessages` of core.start only — a reused
  // session already carries them. Lazy thunk: steady-state turns skip the
  // image decode entirely, while the core.send → core.start fallback below
  // still gets the full history when it flips `reusedSession` to false.
  let initialMessagesPromise: ReturnType<typeof harborHistoryToClineMessages> | undefined;
  const initialMessagesWhenNeeded = (): ReturnType<typeof harborHistoryToClineMessages> => {
    initialMessagesPromise ??= harborHistoryToClineMessages(
      options.history,
      options.storageUri,
      options.priorUiMessages
    );
    return initialMessagesPromise;
  };
  if (!reusedSession) {
    // Overlap the decode with the rest of the turn setup.
    timing.start("history");
    void initialMessagesWhenNeeded()
      .finally(() => timing.end("history"))
      .catch(() => undefined);
  }

  const edits: FileEditStat[] = [];
  // verify_edits targets for this turn only (parallel chats keep their own).
  const turnEditedPaths = new Set<string>();
  // Снимок diff HEAD до хода: в конце вычитается, чтобы «+N» агента в списке
  // считал только его собственные строки, а не правки соседних чатов.
  const lineRoot = memoryWorkspaceRoot();
  const lineBaseline = collectLineSets(undefined, lineRoot);
  const turnLineEdits = async (): Promise<AgentLineEdits> => {
    if (!lineRoot) {
      return {};
    }
    try {
      const paths = [
        ...new Set(
          [...edits.map((e) => e.path), ...turnEditedPaths]
            .map((p) => toRepoRelativePath(p, lineRoot))
            .filter(Boolean)
        ),
      ];
      if (!paths.length) {
        return {};
      }
      const [start, end] = await Promise.all([
        lineBaseline,
        collectLineSets(paths, lineRoot),
      ]);
      return agentLineDelta(start, end, paths);
    } catch {
      return {};
    }
  };
  let assistantText = "";
  /**
   * Assistant text blocks this turn, one per model round (`content_end`).
   * Blocks that precede tool rounds are flushed as `text` step cards inside
   * the collapsed tool group so mid-turn lists / answers are not wiped when
   * the finale-only bubble replaces the stream.
   */
  const textBlocks: Array<{ text: string; flushed: boolean }> = [];
  let currentTextBlock = "";
  let textBlockSeq = 0;
  let reasoningText = "";
  let submitSummary = "";
  let stepSeq = 0;
  // `skills` tool loads this turn → ~/.harbor/skill-usage.jsonl.
  const loadedSkills: string[] = [];
  let turnCheckpointRunCount: number | undefined;
  const toolInputs = new Map<string, unknown>();
  /** Sum turn deltas so parent + forwarded child usage both count. */
  let usagePromptTokens = 0;
  let usageCompletionTokens = 0;
  /** Root model request awaiting its usage event (Context popover). */
  let pendingBreakdownRequest: CapturedModelRequest | undefined;
  const contextWindowTokens = getContextWindow(options.model);
  const compactTriggerTokens = enableAutoCompact
    ? Math.floor(
        harborCompactionInputBudget(contextWindowTokens, config.autoCompact) *
          CLINE_COMPACTION_TRIGGER_RATIO
      )
    : 0;
  const buildBreakdown = (
    request: CapturedModelRequest,
    usage: { promptTokens: number; completionTokens: number }
  ) =>
    computeContextBreakdown({
      ...request,
      skillsText: skillsCatalogRules,
      mcpInstructions: mcpSystemHintBySession.get(sessionId) || "",
      deferredMcpTools: listHarborDeferredMcpTools(clineMode === "plan"),
      deferredSystemTools: listHarborDeferredSystemTools(sessionId),
      contextWindow: contextWindowTokens,
      compactTriggerTokens,
      rules: contextRuleFiles(sessionId, userInstructionService, cwd),
      usage,
    });

  /**
   * Surface non-lifecycle Cline notices as Harbor phase "cline".
   * Skip generic session lifecycle strings (running / completed / …) — the
   * webview timeline already shows busy progress; those labels only duplicated
   * «running (model)» under «Читаю…».
   */
  const setClineStatus = (status: string) => {
    const text = String(status || "").trim();
    if (!text) {
      return;
    }
    if (
      /^(running|completed|cancelled|canceled|aborted|failed|error|idle|success)$/i.test(
        text
      )
    ) {
      return;
    }
    callbacks.onPhase("cline", text);
  };

  /**
   * Flush completed text blocks that precede the current tool round as
   * `text` step cards (rendered inside the collapsed tool group) and drop
   * the streaming bubble so the block is not displayed twice. Called when a
   * tool call starts — at that point the block is known to be intermediate,
   * not the turn finale. Exception: before submit_and_exit a plan-tagged
   * block stays pending so it can still become the Plan-card finale
   * (pickFinalAssistantText prefers it over the submit summary).
   */
  const flushIntermediateTextBlocks = (keepPlanTaggedPending: boolean): void => {
    let flushedAny = false;
    for (const block of textBlocks) {
      if (block.flushed) {
        continue;
      }
      if (
        keepPlanTaggedPending &&
        PROPOSED_PLAN_TAGS_RE.test(block.text)
      ) {
        continue;
      }
      block.flushed = true;
      textBlockSeq += 1;
      emitStep(callbacks, {
        stepId: `text-block-${textBlockSeq}`,
        kind: "text",
        status: "done",
        text: block.text,
      });
      flushedAny = true;
    }
    if (flushedAny) {
      callbacks.onAssistantStreamClear?.();
    }
  };

  /** Text not yet shown as a card: pending blocks + the partial stream. */
  const pendingTextTail = (): string =>
    [
      ...textBlocks.filter((block) => !block.flushed).map((block) => block.text),
      currentTextBlock.trim(),
    ]
      .filter(Boolean)
      .join("\n\n");

  /** All assistant text this turn — the model-side history keeps everything. */
  const fullTurnText = (): string =>
    [...textBlocks.map((block) => block.text), currentTextBlock.trim()]
      .filter(Boolean)
      .join("\n\n");

  /** True when the candidate was already flushed to a `text` step card. */
  const isFlushedTextBlock = (candidate: string): boolean => {
    const value = String(candidate || "").trim();
    if (!value) {
      return false;
    }
    return textBlocks.some(
      (block) => block.flushed && block.text.trim() === value
    );
  };

  let harborAbort: HarborAbortInfo | undefined;
  let lastEventType = "turn_start";
  let lastEventTime = Date.now();
  let ttftReported = false;

  const handleAgentEvent = (event: ClineAgentEvent) => {
    lastEventType = event.type;
    lastEventTime = Date.now();
    switch (event.type) {
      case "content_start": {
        // First streamed content of the turn = time-to-first-token.
        timing.end("ttft");
        if (!ttftReported) {
          const ttftMs = timing.phaseMs("ttft");
          if (typeof ttftMs === "number" && ttftMs >= 0) {
            ttftReported = true;
            callbacks.onTiming?.({ ttftMs });
          }
        }
        if (event.contentType === "text") {
          const chunk = String(event.text || "");
          if (chunk) {
            assistantText += chunk;
            // `accumulated` is the per-message stream state from Cline;
            // prefer it when present so missed chunks cannot desync us.
            const accumulated =
              typeof event.accumulated === "string" ? event.accumulated : "";
            currentTextBlock = accumulated || currentTextBlock + chunk;
            callbacks.onAssistantDelta?.(chunk);
          }
          break;
        }
        if (event.contentType === "reasoning") {
          const chunk = String(event.reasoning || event.text || "");
          if (chunk) {
            reasoningText += chunk;
            callbacks.onReasoning?.(reasoningText);
            emitStep(callbacks, {
              stepId: `thinking-${stepSeq}`,
              kind: "thinking",
              text: reasoningText,
            });
          }
          break;
        }
        if (event.contentType === "tool") {
          stepSeq += 1;
          const name = event.toolName || "tool";
          const toolCallId = event.toolCallId || `tool-${stepSeq}`;
          timing.toolStart(toolCallId, name);
          // A tool call starting here proves earlier text blocks were
          // intermediate (not the finale) — flush them as `text` cards.
          // Before submit_and_exit keep plan-tagged blocks pending (finale).
          flushIntermediateTextBlocks(isSubmitAndExitToolName(name));
          if (event.input !== undefined) {
            toolInputs.set(toolCallId, event.input);
          }
          if (isSubmitAndExitToolName(name)) {
            const summary = summaryFromSubmitInput(event.input);
            if (summary) {
              submitSummary = summary;
            }
          }
          // update_todo renders as the dedicated plan card (emitted by the
          // tool's execute) — skip the generic tool row to avoid duplicates.
          if (name === TODO_TOOL) {
            break;
          }
          const argsPreview = spawnAgentArgsPreview(name, event.input);
          emitStep(callbacks, {
            stepId: toolCallId,
            kind: "tool",
            toolCallId,
            name,
            argsPreview,
            status: "running",
          });
          callbacks.onTool(`⚙ ${name}(${argsPreview})`);
        }
        break;
      }
      case "content_end": {
        if (event.contentType === "text") {
          const finalText = String(event.text || "").trim();
          const blockText = finalText || currentTextBlock.trim();
          currentTextBlock = "";
          if (finalText && !assistantText.trim()) {
            assistantText = finalText;
          }
          if (blockText) {
            textBlocks.push({ text: blockText, flushed: false });
          }
          break;
        }
        if (event.contentType === "reasoning") {
          const finalReasoning = String(
            event.reasoning || event.text || ""
          ).trim();
          if (finalReasoning && !reasoningText.trim()) {
            reasoningText = finalReasoning;
            callbacks.onReasoning?.(reasoningText);
          }
          break;
        }
        if (event.contentType === "tool") {
          const name = event.toolName || "tool";
          const toolCallId = event.toolCallId || `tool-${stepSeq}`;
          const durationMs = timing.toolEnd(toolCallId);
          const input = toolInputs.get(toolCallId) ?? event.input;
          if (isSubmitAndExitToolName(name)) {
            const summary = summaryFromSubmitInput(input);
            if (summary) {
              submitSummary = summary;
            }
          }
          const errMsg =
            typeof event.error === "string"
              ? event.error
              : event.error instanceof Error
                ? event.error.message
                : toolOutputIsSoftFail(event.output)
                  ? errorMessageFromToolOutput(event.output)
                  : "";
          const failed = Boolean(errMsg) || toolOutputIsSoftFail(event.output);
          if (name === "skills" && !failed) {
            const skillName = skillNameFromToolInput(input);
            if (skillName) {
              loadedSkills.push(skillName);
            }
          }
          const metrics = parseToolMetrics(name, event.output, input);
          // Record failures for learned-errors context on the next turn.
          if (failed && errMsg && chatId) {
            const failure = {
              toolName: name,
              error: errMsg.slice(0, 200),
              path: pathFromToolInput(input),
            };
            recordToolFailure(chatId, failure);
            // Cross-chat stats (~/.harbor/workspaces/…) → recurring-failures block.
            recordWorkspaceToolFailure(memoryWorkspaceRoot(), chatId, failure);
          }
          if (name === TODO_TOOL) {
            // Plan card is rendered from the execute-side event; on failure
            // surface the error there instead of a duplicate tool row.
            if (failed) {
              emitStep(callbacks, {
                stepId: TODO_STEP_ID,
                kind: "todo",
                name: TODO_TOOL,
                status: "error",
                resultPreview: errMsg.slice(0, 200),
              });
            }
            break;
          }
          emitStep(callbacks, {
            stepId: toolCallId,
            kind: "tool",
            toolCallId,
            name,
            argsPreview: spawnAgentArgsPreview(name, input),
            status: failed ? "error" : "done",
            resultPreview: spawnAgentResultPreview(name, event.output, errMsg),
            // Vision inventory must stay readable in the UI card — not the
            // 240-char resultPreview. inspect_images returns the helper text
            // as its tool output.
            ...(name === "inspect_images" && !failed
              ? { text: textFromToolOutput(event.output) }
              : {}),
            ...(metrics ? { metrics } : {}),
            ...(typeof durationMs === "number" && durationMs >= 0
              ? { durationMs }
              : {}),
          });
          // Only seed review when the edit tool actually succeeded.
          if (!failed && looksLikeEditTool(name)) {
            const filePath = pathFromToolInput(input);
            if (filePath) {
              const edit: FileEditStat = {
                path: filePath,
                added: 1,
                removed: 0,
                created: false,
              };
              edits.push(edit);
              noteTurnEditedPath(filePath, turnEditedPaths);
              callbacks.onFileEdit(edit);
            }
            for (const p of collectInputPaths(
              (input && typeof input === "object"
                ? input
                : {}) as Record<string, unknown>
            )) {
              noteTurnEditedPath(p, turnEditedPaths);
            }
          }
        }
        break;
      }
      case "content_update": {
        // Streaming / progress updates for in-flight tools — keep submit summary.
        if (event.contentType === "tool") {
          const toolCallId = event.toolCallId || "";
          const update = event.update;
          const merged =
            update !== undefined
              ? update
              : event.input !== undefined
                ? event.input
                : undefined;
          if (toolCallId && merged !== undefined) {
            const prev = toolInputs.get(toolCallId);
            const next =
              prev &&
              typeof prev === "object" &&
              merged &&
              typeof merged === "object"
                ? { ...(prev as object), ...(merged as object) }
                : merged;
            toolInputs.set(toolCallId, next);
            const name = event.toolName || "";
            if (isSubmitAndExitToolName(name)) {
              const summary = summaryFromSubmitInput(next);
              if (summary) {
                submitSummary = summary;
              }
            }
          }
        }
        break;
      }
      case "usage": {
        // inputTokens/outputTokens are per-API-call deltas (just this
        // iteration's tokens).  totalInputTokens/totalOutputTokens are
        // cumulative sums across all iterations — useful for billing but
        // NOT for context-window fill (which is what the UI ring shows).
        // Use the latest delta to match what Cline native displays:
        // context-window occupancy of the last API call.
        // cacheRead/cacheWrite are per-call too; the matching `total*` fields
        // are cumulative and drive the per-chat token totals in the UI.
        usagePromptTokens = Number(event.inputTokens ?? 0);
        usageCompletionTokens = Number(event.outputTokens ?? 0);
        // First usage after the captured root request belongs to it; later
        // ones (spawned children, re-dispatched on this session) do not.
        const breakdownRequest = pendingBreakdownRequest;
        pendingBreakdownRequest = undefined;
        const cacheRead = Number(event.cacheReadTokens ?? 0);
        const cacheWrite = Number(event.cacheWriteTokens ?? 0);
        // Timing log: request size + cache hits, first and last call of the turn.
        if (usagePromptTokens > 0) {
          timing.note("inTok1", usagePromptTokens, true);
          timing.note("cacheTok1", cacheRead, true);
          timing.note("inTokLast", usagePromptTokens);
          timing.note("cacheTokLast", cacheRead);
        }
        callbacks.onUsage?.({
          used: usagePromptTokens + usageCompletionTokens,
          promptTokens: usagePromptTokens,
          completionTokens: usageCompletionTokens,
          cacheReadTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
          totalInputTokens: Number(event.totalInputTokens ?? 0),
          totalOutputTokens: Number(event.totalOutputTokens ?? 0),
          totalCacheReadTokens: Number(event.totalCacheReadTokens ?? 0),
          totalCacheWriteTokens: Number(event.totalCacheWriteTokens ?? 0),
          ...(breakdownRequest
            ? {
                breakdown: buildBreakdown(breakdownRequest, {
                  promptTokens: usagePromptTokens,
                  completionTokens: usageCompletionTokens,
                }),
              }
            : {}),
        });
        break;
      }
      case "notice": {
        if (event.message) {
          setClineStatus(String(event.message));
        }
        const noticeReason = String(event.reason || "");
        if (
          noticeReason === "auto_compaction" ||
          noticeReason === "manual_compaction" ||
          noticeReason === "compaction_budget_emergency"
        ) {
          const phase = String(event.metadata?.phase || "");
          const label =
            phase === "started" || /compact(ing)?$/i.test(String(event.message || ""))
              ? "⚙ Compact context…"
              : "⚙ Context compacted";
          stepSeq += 1;
          emitStep(callbacks, {
            stepId: `compaction-${stepSeq}`,
            kind: "compaction",
            text: label,
          });
        }
        if (
          /checkpoint/i.test(noticeReason) ||
          /checkpoint/i.test(String(event.message || ""))
        ) {
          const metaCount = Number(
            event.metadata?.runCount ?? event.metadata?.checkpointRunCount ?? 0
          );
          turnCheckpointRunCount =
            Number.isFinite(metaCount) && metaCount > 0
              ? metaCount
              : (turnCheckpointRunCount || live?.lastCheckpointRunCount || 0) +
                1;
          if (persistSession) {
            const row = liveClineByChatId.get(chatId);
            if (row) {
              row.lastCheckpointRunCount = turnCheckpointRunCount;
            }
          }
          stepSeq += 1;
          emitStep(callbacks, {
            stepId: `checkpoint-${stepSeq}`,
            kind: "checkpoint",
            text: "Workspace checkpoint saved — click to restore files",
            checkpointRunCount: turnCheckpointRunCount,
          });
        }
        break;
      }
      case "done": {
        setClineStatus(String(event.reason || "completed"));
        break;
      }
      case "error": {
        const err = event.error;
        const message =
          typeof err === "string"
            ? err
            : err instanceof Error
              ? err.message
              : "error";
        setClineStatus(message);
        break;
      }
      default:
        break;
    }
  };

  const unsubscribe = core.subscribe((rawEvent) => {
    const event = rawEvent as CoreSessionEvent;
    const sid = String(event.payload?.sessionId || "");
    // Child subagent events are re-dispatched on the root sessionId by the
    // local host (onSubAgentEvent → dispatchAgentEvent(rootSessionId, …)).
    if (sid && sid !== sessionId) {
      return;
    }
    if (event.type === "agent_event" && event.payload?.event) {
      handleAgentEvent(event.payload.event);
      return;
    }
    if (event.type === "status" && event.payload?.status) {
      setClineStatus(String(event.payload.status));
    }
  });

  const onAbort = () => {
    // spawn_agent children share the parent tool AbortSignal; aborting the
    // root session cancels in-flight spawn work as well.
    const signalCode = reasonFromAbortSignal(options.signal) || "user-stop";
    if (!harborAbort) {
      harborAbort = harborAbortInfoFromCode(signalCode);
    }
    void core.abort(sessionId, signalCode).catch(() => {
      /* ignore */
    });
  };
  if (options.signal) {
    if (options.signal.aborted) {
      onAbort();
    } else {
      options.signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  // Await the remaining parallel phases (started above, running during
  // session setup). images + inline must resolve before context; mentions
  // is fully independent. History is not part of this set — it is decoded
  // lazily for core.start only (initialMessagesWhenNeeded).
  const [imageBundle, inlined, specialMentions] = await Promise.all([
    imagesPromise,
    inlinePromise,
    mentionsPromise,
  ]);
  timing.end("images");
  timing.end("inline");
  timing.end("mentions");

  const currentImageUrls = imageBundle.urls.slice(0, imageBundle.fromCurrent);
  const currentHasImage = currentImageUrls.length > 0;
  let userImages = imageBundle.urls;
  const chatSeesImages = resolveModelSupportsVision(options.model);
  // Flash-tier accepts pixels but invents UI content — describe via helper.
  const needsVisionHelper = resolveModelNeedsVisionHelper(options.model);

  let userPrompt = String(options.userText || "").trim();
  if (inlined.text) {
    userPrompt = userPrompt
      ? `${userPrompt}\n\n${inlined.text}`
      : inlined.text;
  }
  // Special @problems / @terminal / @url mentions inject live snapshots.
  if (specialMentions) {
    userPrompt = userPrompt
      ? `${userPrompt}\n\n${specialMentions}`
      : specialMentions;
  }
  // Do not skip IDE context just because an earlier turn had a screenshot.
  // Follow-up turns of a live session can slim down or drop the block
  // (agentPanel.turnContext.followUps): the heavy parts went with the
  // session's first turn and old blocks stay in the session history anyway.
  const followUpContextMode = reusedSession
    ? config.turnContext.followUps
    : "full";
  timing.start("context");
  const turnContext =
    currentHasImage || followUpContextMode === "none"
      ? ""
      : await buildTurnContextBlock({
          skipActiveFilePrefetch: activeFileAlreadyInlined(inlined.paths),
          lastAgentEditedPaths: options.lastAgentEditedPaths,
          chatId,
          slim: followUpContextMode === "slim",
        });
  timing.end("context");
  if (turnContext) {
    userPrompt = userPrompt
      ? `${userPrompt}\n\n${turnContext}`
      : turnContext;
  }
  if (!userPrompt) {
    userPrompt = "Look at the attached image(s) and answer.";
  }
  if (needsVisionHelper) {
    const describeHistoryFollowUp =
      !currentHasImage &&
      imageBundle.fromHistory > 0 &&
      userQuestionRefersToPriorImages(String(options.userText || ""));
    const describeUrls = currentHasImage
      ? currentImageUrls
      : describeHistoryFollowUp
        ? imageBundle.urls
        : [];
    timing.start("vision");
    if (describeUrls.length) {
      emitStep(callbacks, {
        stepId: "vision-helper",
        kind: "tool",
        name: "vision",
        status: "running",
        argsPreview: options.model,
      });
      try {
        const helper = await describeChatImagesForMainModel({
          imageDataUrls: describeUrls,
          userQuestion: String(options.userText || "").trim(),
          chatModelId: options.model,
          signal: options.signal,
        });
        emitStep(callbacks, {
          stepId: "vision-helper",
          kind: "tool",
          name: "vision",
          status: helper.text ? "done" : "error",
          argsPreview: helper.visionModelId || options.model,
          resultPreview: (helper.text || "").slice(0, 400),
          // Full inventory for a visible card — the model prompt block is
          // hidden from the user, so the UI must show this description itself.
          text: helper.description || undefined,
        });
        if (helper.text) {
          userPrompt = `${helper.text}\n\n${userPrompt}`;
          // Helper description is the source of truth — drop raw pixels so
          // flash-tier cannot invent content from a half-readable screenshot.
          userImages = [];
        } else if (!chatSeesImages) {
          // Text-only model cannot use pixels even as a fallback.
          userImages = [];
        }
        // weakVision + helper failed → keep pixels as last resort.
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emitStep(callbacks, {
          stepId: "vision-helper",
          kind: "tool",
          name: "vision",
          status: "error",
          resultPreview: message.slice(0, 400),
        });
        if (!chatSeesImages) {
          userImages = [];
        }
      }
    } else if (!chatSeesImages) {
      // Text model cannot use pixels; sending them only makes it deny the image.
      userImages = [];
    }
    timing.end("vision");
  }
  userPrompt = appendFigmaRuntimeNudge(userPrompt);
  if (figmaUnavailable) {
    // The connect attempt for this turn's Figma URL failed — tell the model
    // how to get access instead of letting it claim Figma is impossible.
    const note = harborFigmaUnavailableNoteForLanguage(uiLang);
    userPrompt = userPrompt ? `${userPrompt}\n\n${note}` : note;
  }
  // Model identity rides on every turn: reused sessions keep the system
  // prompt from core.start, so only a turn-local nudge reaches old chats.
  userPrompt = appendModelIdentityRuntimeNudge(
    userPrompt,
    options.model,
    uiLang
  );
  // Reply language rides on every turn too: flash models drift into Chinese
  // at the end of long turns when only the system prompt names the language.
  userPrompt = appendReplyLanguageRuntimeNudge(userPrompt, uiLang);
  // update_todo nudge only on multi-step turns (short Q&A skips the card).
  userPrompt = appendTodoRuntimeNudge(
    userPrompt,
    todoNudgeThisTurn,
    uiLang,
    harborModeId
  );
  // After edits: verify nudge only on Agent-like turns that may edit files.
  userPrompt = appendVerifyRuntimeNudge(userPrompt, verifyNudgeThisTurn, uiLang);
  userPrompt = appendSubagentsRuntimeNudge(
    userPrompt,
    enableSpawnAgent,
    uiLang
  );
  userPrompt = appendVisionInspectRuntimeNudge(
    userPrompt,
    needsVisionHelper && imageBundle.urls.length > 0,
    uiLang
  );
  // Skills catalog in rules alone rarely triggers a load — remind per turn.
  userPrompt = appendSkillsRuntimeNudge(userPrompt, enabledSkills, uiLang);
  if (
    !needsVisionHelper &&
    chatSeesImages &&
    imageBundle.fromHistory > 0 &&
    !currentHasImage
  ) {
    userPrompt = `${historyVisionNudge(uiLang)}\n\n${userPrompt}`;
  }

  const runReasoningEffort = resolveReasoningEffortForRun(
    options.model,
    options.reasoningEffort
  );
  const reasoningOptions = toClineReasoningOptions(runReasoningEffort);

  // Resolve real context window / max output so Cline budgets auto-compact and
  // output caps against the model's actual limits instead of a blind default.
  const modelInfoData = buildClineModelInfo(options.model);
  {
    const entry = modelInfoData.knownModels[options.model];
    logTurnRequestParams(chatId, {
      model: options.model,
      provider: endpoint.providerName,
      protocol: clineProviderId,
      contextWindow: entry?.contextWindow,
      maxInputTokens: entry?.maxInputTokens,
      maxTokens: modelInfoData.maxTokensPerTurn ?? entry?.maxTokens,
      reasoningEffort: runReasoningEffort,
      // Harbor does not pass temperature to Cline chat turns.
      temperature: undefined,
      omitTemperature: resolveModelCapabilities(options.model).omitTemperature,
    });
  }
  // Harbor always sends capabilities:["tools"] (so Cline does not emit
  // Anthropic-shaped thinking). Missing "images" then fail-closes: Cline
  // replaces pixels with "[Image attached — this model cannot view images]".
  // Advertise image input only when this chat model can actually view pixels.
  // GLM-5.2 is text-only: sending `"images"` makes Cline attach bytes the
  // model ignores, then it answers «не вижу картинку».
  if (
    chatSeesImages &&
    (userImages.length ||
      harborTurnHasImages(options.history, options.attachments))
  ) {
    const entry = modelInfoData.knownModels[options.model];
    if (entry && !entry.capabilities?.includes("images")) {
      entry.capabilities = [...(entry.capabilities || ["tools"]), "images"];
    }
  }

  const skillDirs = resolveSkillDirectories(cwd, skillsConfig);
  const skillAllowlist = enabledSkills.map((s) => s.name);
  // Keep rules/workflows/plugins; drop skills when master toggle is off so
  // Cline does not register use_skill / scan default .agents/.cline paths.
  const configExtensions = skillsMasterEnabled
    ? (["rules", "skills", "workflows", "plugins"] as const)
    : (["rules", "workflows", "plugins"] as const);
  const userInstructionService = hasSkillsFactory
    ? bundle.createUserInstructionConfigService({
        skills: {
          directories: skillDirs,
          includePluginSkills: false,
        },
        rules: oversizedAgentsMd
          ? {
              workspacePath: cwd,
              directories: clineRuleSearchPathsWithoutWorkspaceAgentsMd(cwd),
            }
          : { workspacePath: cwd },
        workflows: { workspacePath: cwd },
      })
    : undefined;

  try {
    let result: ClineStartResult["result"];
    const runTurn = async (): Promise<void> => {
      if (reusedSession) {
        try {
          result = await core.send({
            sessionId,
            prompt: userPrompt,
            ...(userImages.length ? { userImages } : {}),
            mode: clineMode,
          });
        } catch (error) {
          if (options.signal?.aborted || !isUnusableClineSessionError(error)) {
            throw error;
          }
          // Session is gone or stuck (session_not_found / session_run_in_progress).
          // discardClineChatSession aborts the in-flight run, stops the session
          // (shutdown awaits finalization), and drops it from the live map — no
          // leak into the shared Cline core. Fall through to core.start below.
          await discardClineChatSession(chatId);
          reusedSession = false;
          sessionId = newSessionId();
        }
        if (reusedSession && result === undefined) {
          // core.send returned undefined = the session was still busy from a
          // prior (e.g. hung) turn and the prompt was silently queued. We
          // cannot await a queued prompt's result and retrying core.send would
          // duplicate it, so discard this session (aborts the stuck run, drops
          // the queued prompt) and start a fresh one from Harbor history.
          // Without this, the turn ended with an empty finale and a follow-up
          // "continue" saw no context of what had been done.
          await discardClineChatSession(chatId);
          reusedSession = false;
          sessionId = newSessionId();
        }
      }

      if (!reusedSession) {
        const providerConfig = buildHarborProviderConfig(
          modelInfoData.knownModels[options.model],
          {
            promptCache: enablePromptCache,
            providerId: clineProviderId,
            model: resolveApiModelId(options.model),
            baseUrl: endpoint.baseUrl,
            gennadiyAuth: isGennadiyProvider({
              id: endpoint.providerId,
              name: endpoint.providerName,
              baseUrl: endpoint.baseUrl,
            }),
            reasoningEffort: runReasoningEffort,
          }
        );
        // Fresh session → replay the chat history (decoded lazily above).
        const initialMessages = await initialMessagesWhenNeeded();
        const startResult = await core.start({
          source: "vscode",
          interactive: persistSession,
          prompt: userPrompt,
          ...(userImages.length ? { userImages } : {}),
          ...(initialMessages.length ? { initialMessages } : {}),
        ...(userInstructionService
          ? {
              localRuntime: {
                userInstructionService,
                configExtensions: [...configExtensions],
              },
            }
          : {
              localRuntime: {
                configExtensions: [...configExtensions],
              },
            }),
        config: {
          sessionId,
          providerId: clineProviderId,
          modelId: resolveApiModelId(options.model),
          apiKey: endpoint.apiKey || "no-key",
          baseUrl: endpoint.baseUrl,
          cwd,
          workspaceRoot: cwd,
          mode: clineMode,
          enableTools: true,
          enableSpawnAgent,
          enableAgentTeams: true,
          disableMcpSettingsTools: true,
          maxParallelToolCalls,
          // Harbor plan card (update_todo) — Agent/Plan only.
          // verify_edits is always on: read-only diagnostics after writes.
          // http_request verifies local/dev APIs after edits (host allowlist).
          extraTools: [
            ...(enableTodoTool ? [createTodoTool(bundle.createTool)] : []),
            createVerifyEditsTool(bundle.createTool),
            createHttpTool(bundle.createTool, {
              allowedHosts: getConfig().http.allowedHosts,
            }),
            // Project memory (.harbor/memory.md) — durable facts across chats.
            createRememberTool(bundle.createTool, memoryWorkspaceRoot),
            // IDE code intelligence (definition/references/hover/symbols);
            // rename_symbol only in act.
            ...harborCodeNavTools(bundle.createTool, cwd, clineMode !== "plan"),
          ],
          // TLS: Harbor fetch (corporate self-signed proxies when Advanced →
          // Validate TLS is off) wrapped with Gennadiy auth / model options.
          // Cline prefers config.fetch over providerConfig.fetch, so a bare
          // harborFetch here would bypass those wrappers (stale token → 401).
          fetch: providerConfig.fetch,
          ...(enableAutoCompact
            ? {
                compaction: {
                  enabled: true,
                  strategy: "agentic" as const,
                },
              }
            : {}),
          ...(enableCheckpoints ? { checkpoint: { enabled: true } } : {}),
          toolPolicies: harborClineToolPolicies(),
          // Iteration budget: leave unset so Cline treats it as unlimited
          // Cline treats unset maxIterations as unlimited.
          systemPrompt: baseSystemPrompt,
          extensions: withHarborContextBreakdownExtension(
            withHarborTodoReminderExtension(
              withHarborGitCommandGuardExtension(undefined)
            )
          ),
          ...(skillsMasterEnabled && skillAllowlist.length
            ? { skills: skillAllowlist }
            : skillsMasterEnabled
              ? { skills: [] as string[] }
              : {}),
          ...reasoningOptions,
          ...modelInfoData,
          // Surface upstream 4xx/5xx bodies (LiteLLM/OpenRouter) instead of bare
          // "Request failed with status code N" — critical for spawn_agent children.
          providerConfig,
        },
      });
      sessionId = String(startResult.sessionId || sessionId);
      result = startResult.result;
    }
    };
    timing.start("send");
    timing.start("ttft");
    // Root model requests → Context popover breakdown (ALS, same pattern).
    const captureRequest = (request: CapturedModelRequest) => {
      pendingBreakdownRequest = request;
    };
    await withTurnEditedPaths(turnEditedPaths, () =>
      withContextBreakdownSink(captureRequest, () =>
        withInspectableImages(imageBundle.urls, () =>
          // update_todo executes inside the Cline session; bridge its step events
          // to this turn's Harbor callbacks (ALS, same as inspect_images).
          withTodoStepEmitter(
            (step) => emitStep(callbacks, step),
            () =>
              withTodoReminder(
                // Armed on every Agent/Plan turn: 3+ tool calls means multi-step
                // work even when the request looked short.
                createTodoReminderState(enableTodoTool, uiLang, harborModeId),
                () => withTurnImages(userImages, runTurn)
              )
          )
        )
      )
    );
    timing.end("send");

    // Flash-tier models often close a turn with text only («проверю…:» /
    // empty) and zero tool calls — Cline treats that as the final answer.
    // Nudge the same live session once or twice so the task actually runs.
    if (persistSession && !options.signal?.aborted && !harborAbort) {
      const finishOk = (value: string | undefined): boolean => {
        const finish = String(value || "").trim().toLowerCase();
        return !finish || finish === "completed" || finish === "stop";
      };
      for (
        let attempt = 1;
        attempt <= MAX_TOOL_CONTINUE_ATTEMPTS;
        attempt += 1
      ) {
        if (options.signal?.aborted || harborAbort) {
          break;
        }
        if (!finishOk(result?.finishReason)) {
          break;
        }
        const submit =
          submitSummary ||
          submitSummaryFromToolCalls(result?.toolCalls) ||
          submitSummaryFromMessages(result?.messages);
        if (submit.trim()) {
          break;
        }
        const finaleCandidate =
          String(result?.text || "").trim() ||
          pendingTextTail().trim() ||
          fullTurnText().trim();
        const unfinished = detectUnfinishedAssistantTurn(finaleCandidate);
        if (!unfinished) {
          break;
        }
        // The dangling preamble is intermediate, not the finale — show it as
        // a text card so the continued stream can own the bubble.
        flushIntermediateTextBlocks(false);
        emitStep(callbacks, {
          stepId: `tool-continue-${attempt}`,
          kind: "retry",
          text:
            uiLang === "ru"
              ? `Продолжаю ход: ответ без tool calls (${
                  unfinished === "empty" ? "пустой" : "обещал инструменты"
                }), попытка ${attempt}/${MAX_TOOL_CONTINUE_ATTEMPTS}`
              : `Continuing turn: no tool calls (${
                  unfinished === "empty" ? "empty" : "announced tools"
                }), attempt ${attempt}/${MAX_TOOL_CONTINUE_ATTEMPTS}`,
          attempt,
          maxAttempts: MAX_TOOL_CONTINUE_ATTEMPTS,
        });
        try {
          const next = await withTurnEditedPaths(turnEditedPaths, () =>
            withContextBreakdownSink(captureRequest, () =>
              core.send({
                sessionId,
                prompt: toolContinueNudgePrompt(unfinished, uiLang),
                mode: clineMode,
              })
            )
          );
          if (next === undefined) {
            break;
          }
          result = next;
        } catch (error) {
          if (options.signal?.aborted) {
            break;
          }
          console.warn(
            "[clineRuntime] tool-continue send failed:",
            error instanceof Error ? error.message : String(error)
          );
          break;
        }
      }
    }

    // Finale in the wrong language (mostly Chinese while the UI is ru/en):
    // ask the same live session ONCE to rewrite it. The drifted text is
    // hidden from the finale; it comes back if the follow-up fails.
    if (persistSession && !options.signal?.aborted && !harborAbort) {
      const submitText =
        submitSummary ||
        submitSummaryFromToolCalls(result?.toolCalls) ||
        submitSummaryFromMessages(result?.messages);
      const finaleCandidate =
        String(result?.text || "").trim() || pendingTextTail().trim();
      if (
        !submitText.trim() &&
        needsReplyLanguageRewrite(
          finaleCandidate,
          String(options.userText || ""),
          uiLang
        )
      ) {
        emitStep(callbacks, {
          stepId: "reply-language-rewrite",
          kind: "retry",
          text: replyLanguageRetryLabel(uiLang),
          attempt: 1,
          maxAttempts: 1,
        });
        const hidden = textBlocks.filter((block) => !block.flushed);
        const hiddenTail = currentTextBlock;
        for (const block of hidden) {
          block.flushed = true;
        }
        currentTextBlock = "";
        callbacks.onAssistantStreamClear?.();
        let rewritten = false;
        try {
          const next = await withTurnEditedPaths(turnEditedPaths, () =>
            withContextBreakdownSink(captureRequest, () =>
              core.send({
                sessionId,
                prompt: replyLanguageRewritePrompt(uiLang),
                mode: clineMode,
              })
            )
          );
          if (next !== undefined) {
            result = next;
            rewritten = true;
          }
        } catch (error) {
          console.warn(
            "[clineRuntime] reply-language rewrite failed:",
            error instanceof Error ? error.message : String(error)
          );
        }
        if (!rewritten) {
          for (const block of hidden) {
            block.flushed = false;
          }
          currentTextBlock = hiddenTail;
        }
      }
    }

    if (persistSession) {
      const prev = liveClineByChatId.get(chatId);
      liveClineByChatId.delete(chatId);
      liveClineByChatId.set(chatId, {
        sessionId,
        fingerprint,
        lastCheckpointRunCount:
          turnCheckpointRunCount ?? prev?.lastCheckpointRunCount,
      });
      enforceLiveClineSessionCap(chatId);
    }

    unsubscribe();
    options.signal?.removeEventListener("abort", onAbort);

    const finishReason = String(result?.finishReason || "");
    const aborted =
      options.signal?.aborted ||
      finishReason === "aborted" ||
      finishReason === "cancelled" ||
      Boolean(harborAbort);
    if (aborted && !harborAbort) {
      const signalCode = reasonFromAbortSignal(options.signal);
      harborAbort = harborAbortInfoFromCode(
        signalCode || finishReason || "unknown"
      );
    }
    const abortPlaceholder = formatAbortedAssistantText(uiLang, harborAbort);

    const resultText = String(result?.text || "");
    const messagesText = lastAssistantTextFromMessages(result?.messages);
    // Blocks already flushed to `text` step cards must not repeat in the
    // finale; the finale comes from the still-pending tail instead.
    const finalText = pickFinalAssistantText({
      resultText: isFlushedTextBlock(resultText) ? "" : resultText,
      streamedText: pendingTextTail(),
      submitSummary:
        submitSummary ||
        submitSummaryFromToolCalls(result?.toolCalls) ||
        submitSummaryFromMessages(result?.messages),
      messagesText: isFlushedTextBlock(messagesText) ? "" : messagesText,
      aborted,
      abortPlaceholder,
    });

    // Do not clear the stream bubble first: if finalText were empty we would
    // wipe a visible plan and never re-append. assistantDone updates in place
    // (intermediate blocks were already flushed to `text` step cards).
    setClineStatus(
      aborted ? "aborted" : finishReason || "completed"
    );
    callbacks.onAssistant(finalText, {
      ...(reasoningText ? { reasoning: reasoningText } : {}),
    });
    await callbacks.onReview(edits, await turnLineEdits());

    const attachmentsForHistory =
      options.attachments?.length
        ? options.attachments
        : lastHistoryImageAttachments(options.history);

    if (result?.messages?.length) {
      return mergeUserAttachmentsOntoHistory(
        clineMessagesToHarborHistory(result.messages),
        options.history,
        attachmentsForHistory
      );
    }
    return mergeUserAttachmentsOntoHistory(
      [
        ...options.history,
        { role: "user", content: userPrompt },
        {
          role: "assistant",
          // Model-side history keeps the whole turn (flushed blocks too);
          // the finale bubble shows only the pending tail.
          content: fullTurnText().trim() || finalText,
          ...(reasoningText ? { reasoning_content: reasoningText } : {}),
        },
      ],
      options.history,
      attachmentsForHistory
    );
  } catch (error) {
    unsubscribe();
    options.signal?.removeEventListener("abort", onAbort);
    if (options.signal?.aborted || harborAbort) {
      setClineStatus("aborted");
      if (!harborAbort) {
        harborAbort = harborAbortInfoFromCode(
          reasonFromAbortSignal(options.signal) || "user-stop"
        );
      }
      // Flushed blocks are already on screen as `text` cards — the partial
      // bubble keeps only the un-flushed tail so nothing is shown twice.
      // The model-side history still gets the full turn text.
      const abortPlaceholder = formatAbortedAssistantText(uiLang, harborAbort);
      const partial = pendingTextTail().trim() || abortPlaceholder;
      callbacks.onAssistant(partial);
      await callbacks.onReview(edits, await turnLineEdits());
      return [
        ...options.history,
        { role: "user", content: userPrompt },
        { role: "assistant", content: fullTurnText().trim() || partial },
      ];
    }
    const message = error instanceof Error ? error.message : String(error);
    const silentSec = Math.round((Date.now() - lastEventTime) / 1000);
    console.error(`[clineRuntime] turn failed: ${message} | lastEvent=${lastEventType} ${silentSec}s ago`);
    setClineStatus(message || "failed");
    throw error;
  } finally {
    logTurnTiming(chatId, timing);
    if (enabledSkills.length) {
      appendSkillUsage(
        buildSkillUsageEntry({
          workspaceRoot: cwd,
          chatId,
          mode: harborModeId,
          model: resolveApiModelId(options.model),
          loaded: loadedSkills,
          catalog: selectCatalogSkills(enabledSkills).skills.length,
          userText: options.userText || "",
        })
      );
    }
    if (persistSession) {
      liveClineBusyChatIds.delete(chatId);
    } else {
      try {
        await core.stop(sessionId);
      } catch {
        /* session may already be finalized */
      }
    }
  }
}
