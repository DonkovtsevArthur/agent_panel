/**
 * Pi adapter: a Harbor turn executed by @earendil-works/pi-coding-agent —
 * the only Harbor agent core.
 *
 * Scope of this slice: streaming text, read-only tools with tool cards, Stop,
 * usage/timing, live session per chat. Edits, shell, approvals, skills,
 * checkpoints and MCP servers are the next stages (see
 * docs/pi-runtime-migration.md §5, stages 3–5) — they are intentionally off.
 */
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import {
  getConfig,
  getContextWindow,
  getModeById,
  resolveApiModelId,
  resolveModelReasoningEffortLevels,
  resolveModelNeedsVisionHelper,
  resolveModelSupportsReasoningEffort,
  resolveReasoningEffortForRun,
  resolveProviderPromptCache,
  type AgentModel,
  type AgentProvider,
} from "../config";
import { isReadonlyPolicy } from "../modes";
import type { ContextUsageInfo } from "../agentLoop";
import {
  isToolGroupAutoApproved,
  requestHarborToolApproval,
} from "../toolApproval";
import {
  harborBlockedToolCallReason,
  setHarborGitGuardAllowShellGit,
  setHarborGitGuardChatUserTexts,
  setHarborGitGuardUserText,
} from "../gitCommandGuardExtension";
import {
  harborAskModeRulesForLanguage,
  harborBatchReadsRulesForLanguage,
  harborCustomReadonlyModeRulesForLanguage,
  harborEvidenceRulesForLanguage,
  harborFullPathRulesForLanguage,
  harborHostIdentityRulesForLanguage,
  harborModelIdentityRulesForLanguage,
  harborOutputTokenRulesForLanguage,
  harborReasoningLanguageRulesForLanguage,
  harborReplyFormattingRulesForLanguage,
  harborScratchpadRulesForLanguage,
  harborSubagentsRulesForLanguage,
  harborSpecProgressRulesForLanguage,
  harborTodoRulesForLanguage,
  harborVerifyRulesForLanguage,
  harborVisionInspectRulesForLanguage,
  isBuiltinSystemPrompt,
  resolveUiLanguage,
} from "../i18n";
import { harborPlanModeRulesForLanguage } from "../planImplement";
import { harborTddModeRulesForLanguage } from "../tddMode";
import { resolveSkillDirectories } from "../harborSkills";
import {
  discoverAppendSystemPromptFile,
  harborPiAgentDir,
  instructionFingerprint,
  workspaceIsTrusted,
} from "../piInstructions";
import { resolveProviderApiKey } from "../providerAuth";
import { resolveModelRequestMaxTokens } from "../modelCapabilities";
import {
  MAX_TOOL_CONTINUE_ATTEMPTS,
  detectUnfinishedAssistantTurn,
  toolContinueNudgePrompt,
  type UnfinishedTurnKind,
} from "../toolContinue";
// Explicit reflection — the pure policy/prompt/verdict module of the shared
// core (`packages/harbor-core`), built by `npm run build:core` into `dist/`.
// The relative path is emitted as-is and resolves from `out/runtime/` back to
// `<root>/packages/harbor-core/dist/` — same self-contained trick as the
// sidecar bundle, so VS Code and JetBrains run one implementation.
import {
  shouldReflect,
  type ReflectionInput,
} from "../../packages/harbor-core/dist/reflection";
import { addProjectMemoryFact } from "../projectMemory";
import { resolveHarborProjectRoot } from "../workspaceRoot";
import { previewText, toolStepId } from "../agentSteps";
import type { AgentStepEvent } from "../agentSteps";
import type { AgentTurnOptions } from "./agentRuntime";
import type { ChatMessage } from "../openaiTypes";
import { startProviderProxy, type ProviderProxy } from "./piGatewayProxy";
import { piNodeVersionProblem } from "./piNodeCompat";
import { toPiThinkingLevel } from "../reasoningEffort";
import { PiSessionRetention } from "./piSessionRetention";
import {
  RotatingContext,
  contextIdentityKey,
  piProxyFingerprint,
  type PiContextIdentity,
} from "./piContextRotation";
import {
  describeError,
  finalizeAssistantAnswer,
  runGuardedReflection,
  safeServiceRound,
} from "./piServiceRounds";
import {
  buildActionsDigest,
  sessionSeedMessages,
  toPiMessage,
} from "./turnTranscript";
import {
  PI_COMPACTION_KEEP_RECENT_TOKENS,
  harborCompactionTriggerTokens,
  harborPiCompactionSettings,
} from "../compactionBudget";
import { savePiCheckpoint } from "../piCheckpoints";
import { harborPiExtraTools } from "../piTools";
import { ASK_QUESTION_TOOL, createAskQuestionTool } from "../askQuestionTool";
import {
  FETCH_WEB_CONTENT_TOOL,
  createFetchWebContentTool,
} from "../fetchWebTool";
import { createPiTool } from "../piTools";
import { TODO_TOOL } from "../todoTool";
import { SPEC_PROGRESS_TOOL } from "../specProgressTool";
import { SUGGEST_NEXT_STEPS_TOOL } from "../suggestNextStepsTool";
import { GEN_IMAGES_TOOL } from "../generateImagesTool";
import { RENDER_ARTIFACT_TOOL } from "../renderArtifactTool";
import { RENDER_DIAGRAM_TOOL } from "../renderDiagramTool";
import { VERIFY_EDITS_TOOL, withTurnEditedPaths } from "../verifyEditsTool";
import { TURN_DIFF_TOOL, noteTurnCheckpointRunCount } from "../turnDiffTool";
import { SCRATCHPAD_TOOL } from "../scratchpadTool";
import { CODE_NAV_TOOL } from "../codeNav";
import { withInspectableImages } from "../inspectImagesContext";
import { withTodoStepEmitter } from "../todoStepContext";
import { buildPiTurnPrompt } from "../piTurnPrompt";
import { getMcpManager } from "../mcpBundle";
import {
  ensureHarborFigmaConnected,
  harborMcpToolFingerprint,
  listHarborDeferredMcpTools,
  messageHasFigmaUrl,
  shouldNotifyFigmaNeedsConnect,
} from "../mcp/harborTools";
import {
  computeContextBreakdown,
  type ContextBreakdown,
} from "../contextBreakdown";
import {
  createPiContextBreakdownInlineExtension,
  withContextBreakdownSink,
  type CapturedModelRequest,
} from "../contextBreakdownExtension";
import {
  disposeSessionToolLoadout,
  listHarborDeferredSystemTools,
  setSessionToolLoadout,
} from "../toolLoadoutExtension";
import {
  evaluatePluginToolHooks,
  peekPluginAppendPrompts,
  runPluginTurnEnd,
  runPluginTurnStart,
  type PluginHookNotify,
} from "../plugins/hooksRuntime";
import { pluginTools } from "../plugins/loader";
import { createPluginTool } from "../plugins/toolsRuntime";
import { parseQualifiedToolName, qualifyMcpToolName } from "../mcp/types";
import {
  TOOL_ACTIVATE_TOOL,
  activateTools,
  buildActivateToolDescription,
  createToolLoadoutState,
  describeActivation,
  describeLoadoutCatalog,
  isWriteToolName,
  loadoutFingerprint,
  metaActivationToolName,
  notePresentTools,
  toolsActivateInputSchema,
  type ToolLoadoutState,
} from "../toolLoadout";
import { subagentRolePolicy, subagentRoleSchemaEnum } from "../subagentRoles";
import {
  childToolProfile,
  clampResultText,
  normalizeSubagentName,
  subagentSpawnEnabled,
} from "../subagentOrchestration";
import { withChildTurnScope } from "../childTurnScope";
import {
  subagentCoordinator,
  type SubagentCoordinator,
} from "../subagentCoordinator";
import {
  acquireWorkspaceLocks,
  describeLockWaits,
  extractWritePaths,
  FileLockTimeoutError,
  formatFileLockEvent,
} from "../workspaceFileLocks";
import { TurnTiming } from "../turnTiming";
import { logTimingLine, logTurnRequestParams, logTurnTiming } from "../turnTimingLog";
import { createTurnScopedValue } from "../turnScopedValue";

/** Read-only Pi tools available in this slice. */
// `find` is registered on demand (`PI_OPTIONAL_TOOLS`), not core: Pi's find
// shells out to `fd`, which `ensureTool` auto-downloads from GitHub releases —
// fine on a normal network, but the card stays red behind an offline/corporate
// proxy (PI_OFFLINE / arm32 / Android never get a binary). `grep` covers
// content search (its `rg` resolves the same way) and `ls` covers listing.
const READ_ONLY_TOOLS = ["read", "grep", "ls"];
const AGENT_TOOLS = ["read", "grep", "ls", "edit", "write", "bash"];
/** Sub-agent tool name (same name the previous host tool used). */
const TOOL_SPAWN_AGENT = "spawn_agent";
/** Pi's built-in codemode tool (settings `defaultTools` marker is `+codemode`). */
const PI_CODEMODE_TOOL = "codemode";

let piModule: unknown;
/** Native dynamic import: TS would downlevel `import()` to require() in CJS. */
const importEsm = new Function("s", "return import(s)") as (specifier: string) => Promise<any>;

const proxies = new Map<string, ProviderProxy>();
const sessions = new Map<string, LiveSession>();

/**
 * The pre-run workspace snapshot of the turn that is in flight. It starts at
 * turn start but is only awaited by write tools (and at turn end), so its
 * ~1 s never delays the first token — a read-only turn never waits at all.
 */
const checkpointBarrier = createTurnScopedValue<Promise<void>>();

interface PiContext {
  pi: any;
  runtime: any;
  agentDir: string;
  modelsPath: string;
}

interface LiveSession {
  session: any;
  fingerprint: string;
  /**
   * `contextIdentityKey` of the Pi context (models.json + proxies) this
   * session's `ModelRuntime` was built from. A session snapshots the runtime
   * at creation, so a turn only reuses it while that snapshot matches the
   * current config — a changed model limit / cache setting rebuilds the
   * session lazily at its next turn instead of being silently ignored.
   */
  contextIdentity: string;
  /**
   * Release every workspace file lock this session still holds. A tool killed
   * mid-execution never emits `tool_execution_end`, so without this the lock
   * would stay held forever (bug 2026-12-22) and block every later write on
   * those paths in the whole workspace.
   */
  releaseFileLocks?: () => void;
}

/**
 * Pi chunk locations: VS Code ships `out/pi/pi.mjs`; the JetBrains sidecar
 * bundle sits next to `pi/pi.mjs` (see jetbrains/build.gradle.kts).
 */
function piChunkCandidates(): string[] {
  return [
    path.join(__dirname, "..", "..", "out", "pi", "pi.mjs"),
    path.join(__dirname, "pi", "pi.mjs"),
    path.join(__dirname, "..", "pi", "pi.mjs"),
  ];
}

/**
 * What the user can actually do when Pi is missing or broken. The old
 * developer-only hint ("npm run compile") was meaningless for a packaged
 * plugin; `npm run compile` stays as the dev path. The "npm run compile"
 * substring is the marker `runAgentTurn` uses to avoid doubling the hint.
 */
export const PI_REPAIR_HINT =
  "Обновите Node.js (нужен ≥ 22.19), переустановите плагин и перезагрузите окно. " +
  "Для сборки из исходников выполните `npm run compile` (шаг bundle-pi).";

/**
 * Thrown only when Pi cannot be loaded at all (chunk missing / import failed).
 * The runtime seam rethrows it as `PiUnavailableError` with a rebuild hint —
 * `runAgentTurn` in `src/agentLoop.ts`.
 */
export class PiRuntimeUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PiRuntimeUnavailableError";
  }
}

/** Chunk availability probe used by the runtime seam before starting a turn. */
export function piRuntimeStatus(): {
  available: boolean;
  entry?: string;
  reason?: string;
} {
  const entry = piChunkCandidates().find((candidate) => fs.existsSync(candidate));
  const nodeProblem = piNodeVersionProblem();
  if (entry && !nodeProblem) {
    return { available: true, entry };
  }
  if (!entry) {
    return {
      available: false,
      reason: `Pi chunk not found (looked in ${piChunkCandidates().join(", ")})`,
    };
  }
  return {
    available: false,
    entry,
    reason: `Node.js не подходит для Pi-ядра: ${nodeProblem}`,
  };
}

async function loadPi(): Promise<any> {
  if (!piModule) {
    const status = piRuntimeStatus();
    if (!status.available || !status.entry) {
      const what = status.entry ? "Pi runtime не запускается" : "Pi runtime не собран";
      throw new PiRuntimeUnavailableError(
        `${what}: ${status.reason || "out/pi/pi.mjs отсутствует"}. ${PI_REPAIR_HINT}`
      );
    }
    try {
      piModule = await importEsm(pathToFileURL(status.entry).href);
    } catch (error) {
      // Full error (incl. stack) goes to the host log — sidecar stderr lands in
      // the IDE log (JetBrains `[harbor-sidecar]` / VS Code output), and the
      // user-visible message stays short but carries the Node version.
      console.error(
        `[harbor] Pi chunk import failed (Node ${process.versions.node}, ${status.entry}):`,
        error
      );
      throw new PiRuntimeUnavailableError(
        `Pi runtime не загрузился (${status.entry}) [Node ${process.versions.node}]: ${
          error instanceof Error ? error.message : String(error)
        }. ${PI_REPAIR_HINT}`
      );
    }
  }
  return piModule as any;
}


/**
 * Fresh key for one request. Non-static auth (`keycloak-cli` / plugin
 * `command`) is resolved per request in `providerAuth`, so a long chat never
 * keeps the key it started with; `force` (after a 401) asks for a rotation.
 * The provider row is re-read from the live config per request: the proxy
 * outlives config edits (a soft rotation keeps it), so the object captured at
 * proxy creation would keep resolving a stale apiKey / auth declaration.
 */
function keyResolver(provider: AgentProvider): (force: boolean) => Promise<string> {
  return (force: boolean) => {
    const fresh = getConfig().providers.find((row) => row.id === provider.id);
    return resolveProviderApiKey(fresh || provider, force);
  };
}

/**
 * Provider `compat` for Pi: prompt-cache markers plus explicit reasoning
 * support. Pi auto-detects these from the provider URL, but Harbor routes every
 * request through the loopback proxy (127.0.0.1) — without the explicit flag
 * Pi never emits `reasoning_effort` and the UI level does nothing.
 */
export function piProviderCompat(
  cacheCompat: Record<string, unknown> | undefined,
  models: Array<{ reasoning?: boolean }>
): Record<string, unknown> {
  return {
    ...(cacheCompat || {}),
    ...(models.some((model) => model.reasoning)
      ? { supportsReasoningEffort: true }
      : {}),
  };
}

/**
 * Conservative prompt-cache lifetimes (seconds) for the `models.json` entries —
 * docs/models.md#prompt-cache-lifetimes in pi-coding-agent. A model without a
 * lifetime for the active tier is not eligible for Pi's cache warming
 * (`cacheWarming`, default `"idle"`), so a chat that pauses for longer than the
 * provider's short TTL re-reads the whole prefix at full price on the next
 * turn. Declared only for providers that have prompt caching on: warming a
 * cache the wire never marks is pure cost.
 */
export const PI_PROMPT_CACHE_LIFETIMES = { short: 300, long: 3600 };

/**
 * Lifetime baked into `models.json` for one config. Overridable through
 * `promptCache.lifetime` so a settings path can narrow the tiers later without
 * touching the fingerprint contract.
 */
export function resolvePromptCacheLifetime(cfg: {
  promptCache?: { enabled?: boolean; lifetime?: { short?: number; long?: number } };
}): { short: number; long: number } {
  const raw = cfg.promptCache?.lifetime;
  return {
    short: Number(raw?.short) > 0 ? Number(raw?.short) : PI_PROMPT_CACHE_LIFETIMES.short,
    long: Number(raw?.long) > 0 ? Number(raw?.long) : PI_PROMPT_CACHE_LIFETIMES.long,
  };
}

export function modelsForProvider(
  provider: AgentProvider,
  models: AgentModel[],
  fallbackContext: number,
  /** `agentPanel.maxTokens` (0 = no cap) — clamps the per-model output limit. */
  outputCap?: number,
  /** Cache lifetimes — emitted only when the provider has prompt caching on. */
  promptCacheLifetime?: { short: number; long: number }
): any[] {
  return models
    .filter((model) => (model.providerId || "") === provider.id)
    .map((model) => {
      const supportsReasoning = resolveModelSupportsReasoningEffort(model);
      const levels = resolveModelReasoningEffortLevels(model.id) || [];
      const modelMax =
        model.maxOutputTokens && model.maxOutputTokens > 0 ? model.maxOutputTokens : 8192;
      const output =
        outputCap && outputCap > 0 ? Math.min(modelMax, outputCap) : modelMax;
      return {
        id: resolveApiModelId(model.id),
        name: model.label || model.id,
        contextWindow: model.contextWindow && model.contextWindow > 0 ? model.contextWindow : fallbackContext,
        // Family floors (Kimi 16k, Claude 3.5+ 16k, GLM 4.5+ 16k —
        // `minimumOutputTokens` in modelCapabilities) win over the cap: a
        // thinking model under a smaller budget spends it on reasoning and
        // truncates its own answer (`length`) before any tool call lands.
        maxTokens: resolveModelRequestMaxTokens(model.id, output) ?? output,
        // Pi drops every reasoning parameter unless the model declares it, and
        // `off` must reach the wire as `reasoning_effort: "none"` — the same
        // thing `reasoningOffRequestOptions` produces.
        reasoning: supportsReasoning,
        ...(supportsReasoning && levels.includes("none")
          ? { thinkingLevelMap: { off: "none" } }
          : {}),
        // Keeps the provider's prompt cache eligible for idle cache warming.
        ...(promptCacheLifetime ? { promptCache: promptCacheLifetime } : {}),
      };
    });
}

/**
 * Pi provider `compat` for prompt caching. Pi only emits Anthropic-style
 * `cache_control` markers on the OpenAI-compatible wire when the provider
 * declares `cacheControlFormat: "anthropic"`; the native `anthropic-messages`
 * transport already marks the system prompt, the last tool and the last
 * message on its own. Markerless is the safe default: strict OpenAI upstreams
 * reject the field with 400, so this follows the same opt-in flag
 * (`agentPanel.promptCache.enabled` / per-provider `promptCache`).
 */
export function piPromptCacheCompat(
  protocol: string | undefined,
  enabled: boolean
): Record<string, unknown> | undefined {
  if (!enabled) return undefined;
  if ((protocol || "") === "anthropic") return undefined;
  return {
    cacheControlFormat: "anthropic",
    // Pi sends `prompt_cache_key` only for api.openai.com or when explicitly
    // told to — and our upstream is the loopback proxy (127.0.0.1), where the
    // URL auto-detection cannot see the real gateway. Ask for the key whenever
    // caching is active: LiteLLM and friends use it to keep the turns of one
    // chat on the same cache.
    promptCacheKeyMode: "enabled",
  };
}

/**
 * Everything `createContext` bakes into `models.json`. A change here means the
 * cached model runtime (and its sessions) must be rebuilt, otherwise a settings
 * toggle would only take effect after a window reload — the previous runtime got
 * this for free through its session fingerprint.
 */
export function piContextFingerprint(cfg: {
  providers: ReadonlyArray<{
    id: string;
    baseUrl?: string;
    protocol?: string;
    promptCache?: boolean;
  }>;
  models: ReadonlyArray<{
    id: string;
    providerId?: string;
    contextWindow?: number;
    maxOutputTokens?: number;
  }>;
  defaultContextWindow?: number;
  /** `agentPanel.maxTokens` — global cap clamping every model's output limit. */
  maxTokens?: number;
  promptCache?: { enabled?: boolean; lifetime?: { short?: number; long?: number } };
  codemode?: { enabled?: boolean; mode?: string };
}): string {
  const globalCache = cfg.promptCache?.enabled === true;
  return JSON.stringify({
    providers: cfg.providers.map((provider) => [
      provider.id,
      provider.baseUrl || "",
      provider.protocol || "",
      typeof provider.promptCache === "boolean" ? provider.promptCache : globalCache,
    ]),
    models: cfg.models.map((model) => [
      model.id,
      model.providerId || "",
      model.contextWindow || 0,
      model.maxOutputTokens || 0,
    ]),
    defaultContextWindow: cfg.defaultContextWindow || 0,
    // The global output cap (`agentPanel.maxTokens`) clamps the `maxTokens`
    // `modelsForProvider` bakes into every models.json row, so changing it must
    // rotate the context exactly like the per-model limits do — otherwise the
    // runtime keeps serving the model with the old output cap.
    maxTokens: cfg.maxTokens || 0,
    // The cache lifetime is baked into every `models.json` entry, so it has to
    // invalidate the cached runtime exactly like the per-provider flag does.
    promptCacheLifetime: resolvePromptCacheLifetime(cfg),
    // `codemode` changes the Pi settings file (`defaultTools` + `codemode.mode`),
    // which `createContext` writes — so a toggle (including the `mode` switch)
    // has to rebuild the runtime exactly like the cache flags do, instead of
    // waiting for a window reload.
    codemode: cfg.codemode?.enabled === true ? (cfg.codemode?.mode === "only" ? "only" : "on") : "off",
  });
}

/**
 * pi-ai's `usage.input` never includes cached tokens: OpenAI/OpenRouter fold
 * cache reads and writes into `prompt_tokens`, and pi subtracts both before
 * exposing `input` (pi-ai `api/openai-completions.js` `parseChunkUsage`,
 * `api/openai-responses-shared.js`); Anthropic's `input_tokens` is exclusive of
 * them too. The request really occupies `input + cacheRead + cacheWrite` in the
 * window, so feeding the ring `input + output` made the counter shrink as soon
 * as the prompt prefix was cached — while the agent kept working.
 */
/**
 * FR-AUT-09: the truncated-resume flag of a round reflects only its LAST
 * message — an intermediate `length` cut that the round later completed must
 * not inject the «continue from the cut» nudge into a finished answer.
 */
export function nextTruncatedRound(stopReason: string | undefined): boolean {
  return stopReason === "length";
}

/** Error result Pi attaches to tool calls whose arguments were cut by the output limit. */
export function isOutputLimitToolError(text: string): boolean {
  return /response hit the output token limit/i.test(String(text || ""));
}

/**
 * Step thinking down when the output budget was exhausted mid tool-call.
 * Thinking shares max_tokens with the answer, so the same 8192 budget can
 * carry the retried tool call once fewer tokens go to reasoning.
 */
export function lowerPiThinkingLevel(
  level: string | undefined
): "low" | "off" | undefined {
  if (!level || level === "off") return undefined;
  if (level === "minimal" || level === "low") return "off";
  return "low";
}

/**
 * Deterministically compress text for a retried tool call — no extra LLM call:
 * normalize whitespace, collapse blank lines and cut at a sentence/line break
 * so a retried `spawn_agent` argument fits the same output budget.
 */
export function compactTextForRetry(text: unknown, maxChars = 600): string {
  const raw = String(text ?? "").replace(/\r\n?/g, "\n");
  const normalized = raw
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (normalized.length <= maxChars) return normalized;
  const slice = normalized.slice(0, maxChars);
  const lineBreak = slice.lastIndexOf("\n");
  const sentenceBreak = slice.lastIndexOf(". ");
  const breakAt = Math.max(lineBreak, sentenceBreak);
  const cut =
    breakAt >= Math.floor(maxChars * 0.5)
      ? slice.slice(0, breakAt + 1)
      : slice;
  return `${cut.trimEnd()}…`;
}

/**
 * Build a compressed draft of a truncated tool call's arguments. For
 * `spawn_agent` the draft carries the role and a compacted task; other tools
 * fall back to a compacted JSON snapshot. The retry nudge hands this draft to
 * the model so it only has to emit a short, valid call.
 */
export function compactTruncatedToolArgsDraft(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  maxChars = 600
): string {
  const args =
    rawArgs && typeof rawArgs === "object"
      ? (rawArgs as Record<string, unknown>)
      : {};
  if (toolName === TOOL_SPAWN_AGENT) {
    const parts: string[] = [];
    const role = typeof args.role === "string" ? args.role.trim() : "";
    if (role) parts.push(`role: ${role}`);
    const task = compactTextForRetry(args.task, maxChars);
    if (task) parts.push(`task: ${task}`);
    return parts.join("\n");
  }
  try {
    return compactTextForRetry(JSON.stringify(args), maxChars);
  } catch {
    return "";
  }
}

export function piUsageToContextUsage(usage: {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}): ContextUsageInfo {
  const input = Math.max(0, Number(usage?.input) || 0);
  const output = Math.max(0, Number(usage?.output) || 0);
  const cacheRead = Math.max(0, Number(usage?.cacheRead) || 0);
  const cacheWrite = Math.max(0, Number(usage?.cacheWrite) || 0);
  const promptTokens = input + cacheRead + cacheWrite;
  return {
    used: promptTokens + output,
    promptTokens,
    completionTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  };
}

/**
 * «Context» popover breakdown for one captured root request on the Pi path:
 * the real request snapshot + the deferred tool lists (tools-on-demand MCP
 * dispatchers and the session's hidden loadout tools) + the model window and
 * auto-compact trigger. `skillsText` / `rules` / `mcpInstructions` stay unset —
 * they are bound to the previous runtime's session ids and are not available here.
 */
export function buildPiContextBreakdown(
  request: CapturedModelRequest,
  options: {
    model: string;
    readonlyMode: boolean;
    sessionId: string;
    autoCompact: { enabled: boolean; thresholdTokens: number };
    usage: { promptTokens: number; completionTokens: number };
  }
): ContextBreakdown {
  const contextWindow = getContextWindow(options.model);
  const compactTriggerTokens =
    options.autoCompact.enabled !== false
      ? harborCompactionTriggerTokens(contextWindow, options.autoCompact)
      : 0;
  return computeContextBreakdown({
    ...request,
    deferredMcpTools: listHarborDeferredMcpTools(options.readonlyMode),
    deferredSystemTools: listHarborDeferredSystemTools(options.sessionId),
    contextWindow,
    compactTriggerTokens,
    usage: options.usage,
  });
}

/**
 * Default idle-evict delay for live Pi sessions when
 * `agentPanel.sessions.idleEvictMinutes` is unset. The single source for the
 * host facade too — `src/runtime/chatSessions.ts` reuses this constant instead
 * of keeping its own literal.
 */
export const PI_DEFAULT_SESSION_IDLE_EVICT_MS = 10 * 60 * 1000;

/**
 * Identity of the context currently built (or being built): the models.json
 * content fingerprint plus the loopback-proxy layer. A live session stores the
 * key it was created with, so a turn never reuses a session bound to a stale
 * runtime snapshot.
 */
function currentContextIdentity(): PiContextIdentity {
  const cfg = getConfig();
  return {
    content: piContextFingerprint(cfg),
    proxies: piProxyFingerprint(cfg),
  };
}

/**
 * The process-wide Pi context with rotation-on-demand (policy in
 * src/runtime/piContextRotation.ts): a changed fingerprint is rotated before
 * the next turn — waiting for turns still streaming on the context instead of
 * silently handing out the stale `models.json` (bug 2026-12-29) — and a soft
 * rotation keeps every live session alive; only a proxy-layer change (hard)
 * disposes them together with the loopback listeners they talk through.
 */
const contextRotator = new RotatingContext<PiContext>({
  create: createContext,
  closeProxies: async () => {
    for (const proxy of proxies.values()) {
      try {
        await proxy.close();
      } catch {
        /* ignore */
      }
    }
    proxies.clear();
  },
  disposeLiveSessions: () => {
    disposeAllPiChatSessions();
  },
});

/** Drop live sessions and loopback proxies, keeping the module reusable. */
async function releaseContext(): Promise<void> {
  await contextRotator.releaseAll();
}

async function ensureContext(): Promise<PiContext> {
  return contextRotator.acquire(currentContextIdentity());
}

/**
 * Pi `defaultTools` with Harbor's codemode marker applied. Pi activates its
 * built-in `codemode` tool through `defaultTools`, and a list of only `+name` /
 * `-name` entries is a delta on the inherited selection — so the built-in
 * read/bash/edit/write tools stay in place. Only the `+codemode` marker this
 * writer manages is added or removed; a user's own entries are left untouched.
 */
export function piDefaultToolsWithCodemode(
  existing: unknown,
  codemodeEnabled: boolean
): string[] {
  const list = Array.isArray(existing)
    ? existing.filter((entry): entry is string => typeof entry === "string")
    : [];
  const withoutMarker = list.filter((entry) => entry !== "+codemode");
  if (!codemodeEnabled) return withoutMarker;
  return list.includes("codemode") ? list : [...withoutMarker, "+codemode"];
}

/**
 * Turn Pi's `codemode` tool on/off in the agent settings file
 * (`agentPanel.codemode.enabled`). Same non-destructive merge as
 * `writePiCompactionSettings` — every other key in settings.json survives.
 */
function writePiCodemodeSettings(
  agentDir: string,
  codemode: { enabled: boolean; mode: "on" | "only" }
): void {
  const settingsPath = path.join(agentDir, "settings.json");
  let settings: Record<string, any> = {};
  try {
    settings = JSON.parse(fs.readFileSync(settingsPath, "utf8")) || {};
  } catch {
    settings = {};
  }
  settings.defaultTools = piDefaultToolsWithCodemode(settings.defaultTools, codemode.enabled);
  if (codemode.enabled) {
    // `codemode.mode` ("on" | "only") — how codemode presents the other tools.
    settings.codemode = {
      ...(settings.codemode && typeof settings.codemode === "object" ? settings.codemode : {}),
      mode: codemode.mode === "only" ? "only" : "on",
    };
  }
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  } catch {
    // Pi keeps its built-in defaults when the settings file cannot be written.
  }
}

/**
 * Pi auto-compact follows Harbor's threshold (`agentPanel.autoCompact`): the
 * trigger is expressed as per-model `reserveTokens` in the Pi settings file
 * next to models.json. Other keys in settings.json are preserved.
 */
function writePiCompactionSettings(
  agentDir: string,
  providers: Record<string, unknown>,
  autoCompact: { enabled: boolean; thresholdTokens: number }
): void {
  const settingsPath = path.join(agentDir, "settings.json");
  let settings: Record<string, any> = {};
  try {
    settings = JSON.parse(fs.readFileSync(settingsPath, "utf8")) || {};
  } catch {
    settings = {};
  }
  const modelOverrides: Record<string, unknown> = {};
  for (const [providerId, entry] of Object.entries(providers)) {
    const models =
      ((entry as { models?: unknown }).models as Array<{
        id: string;
        contextWindow?: number;
      }>) || [];
    for (const model of models) {
      const window =
        Number(model.contextWindow) > 0 ? Number(model.contextWindow) : 0;
      const piSettings = harborPiCompactionSettings(window, autoCompact);
      modelOverrides[`${providerId}/${model.id}`] = {
        reserveTokens: piSettings.reserveTokens,
        keepRecentTokens: piSettings.keepRecentTokens,
      };
    }
  }
  const prior =
    settings.compaction && typeof settings.compaction === "object"
      ? settings.compaction
      : {};
  settings.compaction = {
    ...prior,
    enabled: autoCompact.enabled !== false,
    keepRecentTokens: PI_COMPACTION_KEEP_RECENT_TOKENS,
    modelOverrides: { ...(prior.modelOverrides || {}), ...modelOverrides },
  };
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  } catch {
    // Pi keeps its built-in defaults when the settings file cannot be written.
  }
}

async function createContext(): Promise<PiContext> {
  const pi = await loadPi();
  const cfg = getConfig();
  if (!cfg.providers.length) {
    throw new Error("Pi runtime: не настроен ни один провайдер (Settings → Models).");
  }
  const agentDir = process.env.HARBOR_PI_RUNTIME_DIR || harborPiAgentDir();
  fs.mkdirSync(agentDir, { recursive: true });

  const providers: Record<string, unknown> = {};
  for (const provider of cfg.providers) {
    if (!provider.baseUrl) continue;
    let proxy = proxies.get(provider.id);
    if (!proxy) {
      proxy = await startProviderProxy({
        targetBase: provider.baseUrl,
        getKey: keyResolver(provider),
        log: logTimingLine,
        caBundlePath: cfg.caBundlePath,
        rejectUnauthorized: cfg.rejectUnauthorized,
      });
      proxies.set(provider.id, proxy);
    }
    const promptCacheEnabled = resolveProviderPromptCache(provider.id);
    const models = modelsForProvider(
      provider,
      cfg.models,
      cfg.defaultContextWindow,
      cfg.maxTokens,
      promptCacheEnabled ? resolvePromptCacheLifetime(cfg) : undefined
    );
    if (!models.length) continue;
    const protocol = provider.protocol === "anthropic" ? "anthropic-messages" : "openai-completions";
    const cacheCompat = piPromptCacheCompat(provider.protocol, promptCacheEnabled);
    const compat = piProviderCompat(cacheCompat, models);
    providers[provider.id] = {
      name: provider.name || provider.id,
      baseUrl: proxy.baseUrl,
      api: protocol,
      apiKey: "harbor-loopback-proxy",
      authHeader: true,
      models,
      ...(Object.keys(compat).length ? { compat } : {}),
    };
  }
  if (!Object.keys(providers).length) {
    throw new Error("Pi runtime: у провайдеров нет моделей — добавьте модель в Settings → Models.");
  }

  const modelsPath = path.join(agentDir, "models.json");
  fs.writeFileSync(modelsPath, JSON.stringify({ providers }, null, 2));
  writePiCompactionSettings(agentDir, providers, cfg.autoCompact);
  writePiCodemodeSettings(agentDir, {
    enabled: cfg.codemode?.enabled === true,
    mode: cfg.codemode?.mode === "only" ? "only" : "on",
  });
  const runtime = await pi.ModelRuntime.create({ modelsPath, refreshOnCreate: false });
  return { pi, runtime, agentDir, modelsPath };
}

/** Apply the run's thinking level to a live session (Pi clamps to the model). */
function applyThinkingLevel(session: any, level: string | undefined): void {
  if (!level) return;
  try {
    session?.setThinkingLevel?.(level);
  } catch {
    // The model rejects the level — Pi keeps its own default.
  }
}

function textOfPiMessage(message: any): string {
  if (!message || !Array.isArray(message.content)) return "";
  return message.content
    .filter((block: any) => block?.type === "text")
    .map((block: any) => block.text)
    .join("");
}

function reasoningOfPiMessage(message: any): string {
  if (!message || !Array.isArray(message.content)) return "";
  return message.content
    .filter((block: any) => block?.type === "thinking")
    .map((block: any) => block.thinking)
    .join("");
}

/** Harbor history → Pi messages: `toPiMessage` / seed helpers (turnTranscript). */

function resolveProviderId(modelId: string): string {
  const cfg = getConfig();
  const stored = cfg.models.find((model) => model.id === modelId);
  return stored?.providerId || cfg.providers[0]?.id || "";
}


interface HarborMcpServer {
  id: string;
  name: string;
}

/**
 * Harbor MCP servers exposed to Pi: enabled, and either connected with a real
 * tool list, a server still connecting (its transport exists from turn start,
 * the tools are announced when it lands), or a native Atlassian server whose
 * tool list is static (`McpManager.serversWithStaticTools`). Filtering
 * strictly by `state === "connected"` used to hide Jira / Confluence for the
 * whole turn — a native server only connects on the first tool call, so its
 * tools never reached Pi at all.
 */
export function pickExposedMcpServers(
  statuses: ReadonlyArray<{
    id: string;
    name?: string;
    enabled: boolean;
    state: string;
    toolCount?: number;
  }>,
  staticIds: Iterable<string>
): HarborMcpServer[] {
  const statics = new Set(staticIds);
  return statuses
    .filter((server) => server.enabled)
    .filter(
      (server) =>
        (server.state === "connected" && (server.toolCount ?? 0) > 0) ||
        server.state === "connecting" ||
        statics.has(server.id)
    )
    .map((server) => ({ id: server.id, name: server.name || server.id }));
}

export function harborMcpServers(): HarborMcpServer[] {
  const manager = getMcpManager();
  if (!manager) return [];
  try {
    return pickExposedMcpServers(
      manager.listServerStatuses(),
      manager.serversWithStaticTools()
    );
  } catch {
    return [];
  }
}

/**
 * Enabled servers whose tools are not in the turn yet — still connecting
 * (a cold `uvx` start is seconds). The prompt mentions them, so the model does
 * not tell the user «Jira is not connected»: the tools land mid-turn
 * (`notifications/tools/list_changed`) and the next request can call them.
 * Servers with a static tool list are already usable and never appear here.
 */
export function pendingMcpServerNames(
  statuses: ReadonlyArray<{
    id: string;
    name?: string;
    enabled: boolean;
    state: string;
    toolCount?: number;
  }>,
  staticIds: Iterable<string>
): string[] {
  const statics = new Set(staticIds);
  return statuses
    .filter((server) => server.enabled && !statics.has(server.id))
    .filter((server) => server.state === "connecting")
    .map((server) => server.name || server.id);
}

/** {@link pendingMcpServerNames} against the live MCP manager. */
export function pendingMcpServers(): string[] {
  const manager = getMcpManager();
  if (!manager) return [];
  try {
    return pendingMcpServerNames(
      manager.listServerStatuses(),
      manager.serversWithStaticTools()
    );
  } catch {
    return [];
  }
}

/**
 * Что сейчас ждёт ход — текст для статуса панели. Без него медленный первый
 * токен, зависший git и подключение MCP выглядят одинаково: «зависло».
 * Чистая функция — проверяется тестами без рантайма.
 */
export type TurnWaitKind =
  | "context"
  | "mcp"
  | "model"
  | "answering"
  | "checkpoint";

export function turnWaitLabel(
  kind: TurnWaitKind,
  lang: string = "ru",
  detail = ""
): string {
  const ru = lang === "ru";
  switch (kind) {
    case "context":
      return ru ? "Готовлю контекст…" : "Preparing context…";
    case "mcp":
      return ru
        ? `Подключаю MCP: ${detail} — инструменты появятся в этом ходе`
        : `Connecting MCP: ${detail} — tools land during this turn`;
    case "model":
      return ru ? "Ждём ответ модели…" : "Waiting for the model…";
    case "answering":
      return ru ? "Модель отвечает…" : "The model is answering…";
    case "checkpoint":
      return ru
        ? "Сохраняю снимок рабочей папки…"
        : "Saving a workspace snapshot…";
  }
}

/**
 * Read-only modes (Plan / Ask / `tools: "readonly"` custom modes): write and
 * shell tools never run. The tool list already excludes them — this gate covers
 * anything that slips through (loadout activation, future exposure changes).
 */
export function piReadonlyBlockReason(
  toolName: string,
  lang: string = "ru"
): string | undefined {
  if (!isWriteToolName(toolName)) {
    return undefined;
  }
  return lang === "ru"
    ? `Заблокировано Harbor Agents: режим «только чтение» (Plan/Ask). «${toolName}» пишет файлы или выполняет команды — переключитесь в режим Agent, если изменения нужны.`
    : `Blocked by Harbor Agents: read-only mode (Plan/Ask). “${toolName}” writes files or runs commands — switch to Agent mode when changes are needed.`;
}

/**
 * Exposes one Harbor MCP server to Pi as an in-process MCP server. In a
 * read-only mode only read-only tools are listed; in Agent mode write tools are
 * listed too and gated by the Harbor approvals policy (the `tool_call` hook).
 */
export function createHarborMcpTransport(serverId: string, readOnlyOnly: boolean): any {
  const messageListeners = new Set<(message: any) => void>();
  const closeListeners = new Set<() => void>();
  let closed = false;
  let protocolVersion = "2025-06-18";
  // Tool changes of this server arrive asynchronously: a cold server (a `uvx`
  // start) connects seconds after the turn started. Pi re-lists on this
  // notification and registers the new tools in the session (`refreshTools`),
  // so they are declared on the model's next request instead of never.
  let toolSignal = "";
  let stopWatching: (() => void) | undefined;
  const readToolSignal = (): string | undefined => {
    const manager = getMcpManager() as any;
    const statuses = manager?.listServerStatuses?.() as
      | Array<{ id: string; state?: string; toolCount?: number }>
      | undefined;
    const status = statuses?.find((server) => server.id === serverId);
    return status ? `${status.state}:${status.toolCount ?? 0}` : undefined;
  };
  const watchToolChanges = (): void => {
    if (stopWatching) return;
    const manager = getMcpManager() as any;
    const onServersChanged = manager?.onServersChanged?.bind(manager);
    if (typeof onServersChanged !== "function") return;
    toolSignal = readToolSignal() ?? "";
    const disposable = onServersChanged(() => {
      const next = readToolSignal();
      if (next === undefined || next === toolSignal || closed) return;
      toolSignal = next;
      emit({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
    });
    stopWatching = () => {
      try {
        disposable?.dispose?.();
      } catch {
        /* already disposed */
      }
    };
  };

  const emit = (message: any): void => {
    for (const listener of messageListeners) listener(message);
  };
  const respond = (id: any, result: any): void => {
    queueMicrotask(() => emit({ jsonrpc: "2.0", id, result }));
  };
  const fail = (id: any, code: number, message: string): void => {
    queueMicrotask(() => emit({ jsonrpc: "2.0", id, error: { code, message } }));
  };

  return {
    async start(): Promise<void> {
      if (closed) throw new Error("transport closed");
      watchToolChanges();
    },
    async send(message: any): Promise<void> {
      if (closed) throw new Error("transport closed");
      if (!message || message.id === undefined || !message.method) return;
      const { id, method, params } = message;
      const manager = getMcpManager();
      try {
        switch (method) {
          case "initialize":
            protocolVersion = params?.protocolVersion ?? protocolVersion;
            return respond(id, {
              protocolVersion,
              capabilities: { tools: { listChanged: true } },
              serverInfo: { name: `harbor-${serverId}`, version: "1.0.0" },
            });
          case "ping":
          case "logging/setLevel":
            return respond(id, {});
          case "tools/list": {
            if (!manager) return respond(id, { tools: [] });
            const tools = await manager.listOpenAiTools(readOnlyOnly);
            const out = [];
            for (const tool of tools) {
              const parsed = parseQualifiedToolName(tool.function?.name || "");
              if (!parsed || parsed.serverId !== serverId) continue;
              out.push({
                name: parsed.toolName,
                description: tool.function?.description || "",
                inputSchema: tool.function?.parameters || { type: "object", properties: {} },
              });
            }
            watchToolChanges();
            toolSignal = readToolSignal() ?? toolSignal;
            return respond(id, { tools: out });
          }
          case "tools/call": {
            if (!manager) {
              return respond(id, {
                content: [{ type: "text", text: JSON.stringify({ error: "MCP manager недоступен" }) }],
                isError: true,
              });
            }
            const result = await manager.callToolRaw(
              qualifyMcpToolName(serverId, String(params?.name || "")),
              JSON.stringify(params?.arguments ?? {})
            );
            return respond(id, result);
          }
          case "resources/list":
            return respond(id, { resources: [] });
          case "resources/templates/list":
            return respond(id, { resourceTemplates: [] });
          default:
            return fail(id, -32601, `Method not found: ${method}`);
        }
      } catch (error) {
        fail(id, -32603, error instanceof Error ? error.message : String(error));
      }
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      stopWatching?.();
      for (const listener of closeListeners) listener();
    },
    onMessage(listener: (message: any) => void): () => void {
      messageListeners.add(listener);
      return () => messageListeners.delete(listener);
    },
    onError(): () => void {
      return () => undefined;
    },
    onClose(listener: () => void): () => void {
      closeListeners.add(listener);
      return () => closeListeners.delete(listener);
    },
    setProtocolVersion(next: string): void {
      protocolVersion = next;
    },
  };
}


/**
 * Harbor settings appended to the rules slot: custom system
 * prompt, product/model identity, reasoning language, mode prompt, skills.
 * Pi's own base prompt (tool protocol) stays intact — this is appended to it.
 */
function buildPiAppendPrompt(
  options: AgentTurnOptions,
  readonlyMode: boolean,
  spawnDepth = 0
): string[] {
  const config = getConfig();
  const lang = resolveUiLanguage(config.language);
  const modeDef = getModeById(options.agentMode);
  const harborModeId = String(options.agentMode || "agent").toLowerCase();
  const custom = String(config.systemPrompt || "").trim();
  // `spawn_agent` is registered while the session's depth is below
  // `agentPanel.subagents.maxDepth` (default 1 — one level deep); a child at
  // the cap must not be told the tool exists. Depth in the rules payload also
  // makes maxDepth part of the session instruction fingerprint.
  const subagentMaxDepth = config.subagents?.maxDepth ?? 1;
  const enableSpawnAgent = subagentSpawnEnabled({
    enabled: config.subagents?.enabled !== false,
    spawnDepth,
    maxDepth: subagentMaxDepth,
  });
  const enableTodoTool = harborModeId !== "ask";
  // SDD spec progress widget: root Agent/Plan sessions only (never children).
  const enableSpecProgressRules = spawnDepth === 0 && harborModeId !== "ask";
  const verifyRulesEnabled =
    harborModeId !== "ask" && harborModeId !== "plan" && !readonlyMode;
  const tddRulesEnabled = Boolean(options.tddMode) && modeDef.tools === "agent";
  const toolsLine =
    lang === "ru"
      ? readonlyMode
        ? "# Инструменты этого рантайма\nРежим только для чтения: доступны read, grep, ls и read-only MCP-инструменты (Jira/Confluence/Figma, если подключены). Правка файлов, shell и запись в Jira недоступны."
        : "# Инструменты этого рантайма\nДоступны read, grep, ls, edit, write, bash (по политике approvals Harbor) и MCP-инструменты (Jira/Confluence/Figma, если подключены), включая запись — по той же политике approvals."
      : readonlyMode
        ? "# Tools in this runtime\nRead-only mode: read, grep, ls and read-only MCP tools (Jira/Confluence/Figma when connected). File edits, shell and Jira writes are unavailable."
        : "# Tools in this runtime\nAvailable: read, grep, ls, edit, write, bash (subject to Harbor approvals) and MCP tools (Jira/Confluence/Figma when connected), including write tools — those follow the same approvals policy.";
  const parts = [
    isBuiltinSystemPrompt(custom) ? "" : custom,
    harborHostIdentityRulesForLanguage("VS Code", lang),
    harborModelIdentityRulesForLanguage(options.model, lang),
    harborReasoningLanguageRulesForLanguage(lang),
    // File paths in replies stay clickable: full paths, no `...` abbreviations.
    harborFullPathRulesForLanguage(lang),
    // Read batching: fewer model round trips on multi-file exploration.
    harborBatchReadsRulesForLanguage(lang),
    // Output token safety: route long artefacts through tool calls, not inline text.
    harborOutputTokenRulesForLanguage(lang),
    // Reply formatting: quiet inline code, long flows split into sub-bullets.
    harborReplyFormattingRulesForLanguage(lang),
    // After writes: collect IDE diagnostics before claiming done (Agent only).
    verifyRulesEnabled ? harborVerifyRulesForLanguage(lang) : "",
    // Scratchpad working memory — core tool, every mode (scratchpadTool.ts).
    harborScratchpadRulesForLanguage(lang),
    // Finale needs path:line + real verify evidence — no fake «готово».
    verifyRulesEnabled ? harborEvidenceRulesForLanguage(lang) : "",
    // Composer TDD toggle: red-green-refactor before any behavior change.
    tddRulesEnabled ? harborTddModeRulesForLanguage(lang) : "",
    // When Parallel agents is on: rules nudge to actually use spawn_agent and
    // carry the current depth/limit (fingerprinted with the instruction hash).
    enableSpawnAgent
      ? harborSubagentsRulesForLanguage(lang, {
          maxDepth: subagentMaxDepth,
          spawnDepth,
        })
      : "",
    // update_todo plan card — Agent/Plan only (see enableTodoTool).
    enableTodoTool ? harborTodoRulesForLanguage(lang, harborModeId) : "",
    // update_spec_progress — SDD spec progress widget (root Agent/Plan only).
    enableSpecProgressRules
      ? harborSpecProgressRulesForLanguage(lang, harborModeId)
      : "",
    resolveModelNeedsVisionHelper(options.model)
      ? harborVisionInspectRulesForLanguage(lang)
      : "",
    // Harbor Plan: «Собрать» instead of an Act toggle, <proposed_plan> card
    // contract and the self-contained plan template (Ask stays plain).
    harborModeId === "plan" ? harborPlanModeRulesForLanguage(lang) : "",
    harborModeId === "ask" ? harborAskModeRulesForLanguage(lang) : "",
    // Custom Settings modes with tools: readonly get the same framing fix.
    harborModeId !== "ask" &&
    harborModeId !== "plan" &&
    isReadonlyPolicy(modeDef.tools)
      ? harborCustomReadonlyModeRulesForLanguage(
          modeDef.label || modeDef.id,
          lang
        )
      : "",
    String(modeDef.prompt || "").trim()
      ? `# Mode: ${modeDef.label || modeDef.id}\n${String(modeDef.prompt).trim()}`
      : "",
    toolsLine,
    // Plugin hooks `appendPrompt` text active for this turn (hooksRuntime).
    ...peekPluginAppendPrompts(),
  ];
  const ruleParts = parts.map((part) => String(part || "").trim()).filter(Boolean);
  // PI-Desktop semantics: one instruction file (project `.pi/APPEND_SYSTEM.md`
  // for a trusted workspace, else the agent-dir copy) rides first. pi-SDK reads
  // existing paths as files (`resolvePromptInput`), so the addendum keeps its
  // content and Harbor's rule texts follow it.
  const instructionFile = discoverAppendSystemPromptFile({
    workspaceRoot: workspaceCwd(options),
    isTrusted: workspaceIsTrusted(),
  });
  return instructionFile ? [instructionFile, ...ruleParts] : ruleParts;
}
/**
 * Per-session fingerprint: provider / model / mode + the tool loadout setting
 * (toggling it must recreate the session — the declared set comes from it) +
 * the instruction payload (PI-Desktop `projectInstructions`: an edit to the
 * instruction file, custom system prompt or mode prompt rebuilds the session) +
 * the connected MCP tool set (adding/removing a server must recreate the
 * session — the previous runtime's fingerprint behaved the same way).
 * Runtime activation never lands here on purpose: it must not reset the chat.
 */
function piSessionFingerprint(
  providerId: string,
  apiId: string,
  agentMode: string | undefined,
  loadoutEnabled: boolean,
  instructionsHash: string,
  mcpFingerprint: string,
  pluginToolsHash: string,
  workspaceRoot = ""
): string {
  return [
    providerId,
    apiId,
    agentMode || "agent",
    `loadout:${loadoutFingerprint(loadoutEnabled)}`,
    `instructions:${instructionsHash}`,
    `mcp:${mcpFingerprint}`,
    `pluginTools:${pluginToolsHash}`,
    `workspace:${workspaceRoot}`,
  ].join("|");
}

/** Same readonly derivation `createLiveSession` uses, for the fingerprint. */
function piTurnReadonlyMode(options: AgentTurnOptions): boolean {
  return isReadonlyPolicy(getModeById(options.agentMode).tools);
}

/** Plugin hook `notify` → a visible text step in the panel feed. */
let pluginNotifySeq = 0;
function createPluginHookNotifier(callbacks: {
  onStep?: (event: any) => void;
}): PluginHookNotify {
  return (pluginId, hookId, message) => {
    callbacks.onStep?.({
      stepId: `plugin-hook-${pluginNotifySeq++}`,
      kind: "text",
      text: `[${pluginId} · ${hookId}] ${message}`,
    });
  };
}

/** Plugin tool names — adding/removing one must recreate the session. */
function pluginToolsFingerprint(cwd: string): string {
  try {
    return pluginTools(cwd)
      .map((t) => t.name)
      .sort()
      .join(",");
  } catch {
    return "";
  }
}

/**
 * Instruction payload hash: the combined addendum (instruction file + Harbor
 * rule texts) is what the session was built with, so any change to it must
 * recreate the session.
 */
function piInstructionsFingerprint(options: AgentTurnOptions): string {
  return instructionFingerprint(
    buildPiAppendPrompt(options, piTurnReadonlyMode(options))
  );
}

/**
 * `tools_activate` for Pi: turns optional tools on through
 * `session.setActiveToolsByName` — additive, so skills / MCP / extension tools
 * keep their active state.
 */
function createPiActivateTool(
  state: ToolLoadoutState,
  sessionRef: { session?: any }
): any {
  return {
    name: TOOL_ACTIVATE_TOOL,
    description: buildActivateToolDescription(state),
    parameters: toolsActivateInputSchema(),
    execute: async (
      _toolCallId: string,
      params: unknown
    ): Promise<{
      content: Array<{ type: "text"; text: string }>;
      details: unknown;
    }> => {
      const input = (params || {}) as { names?: unknown; list?: unknown };
      if (input.list === true) {
        const catalog = describeLoadoutCatalog(state);
        return { content: [{ type: "text", text: catalog }], details: catalog };
      }
      const result = activateTools(state, input.names);
      if (result.activated.length) {
        try {
          const session = sessionRef.session;
          const active: string[] = session?.getActiveToolNames?.() || [];
          session?.setActiveToolsByName?.([...active, ...result.activated]);
        } catch {
          // Activation is best-effort — the tool list stays as it was.
        }
      }
      const activated = describeActivation(result);
      return { content: [{ type: "text", text: activated }], details: result };
    },
  };
}

/**
 * `spawn_agent` for Pi: run one nested Pi session on the same model and return
 * its final answer as the tool result. The child inherits the parent's mode
 * (Plan/Ask → read-only tools) and the connected MCP servers, and stays one
 * level deep — it cannot spawn further agents.
 */
export interface PiSpawnAgentDeps {
  /** Test seam: fake child session factory (defaults to `createLiveSession`). */
  createChildSession?: typeof createLiveSession;
  /** Test seam: isolated coordinator (defaults to the runtime singleton). */
  coordinator?: SubagentCoordinator;
  /** Test seam: clock (defaults to `Date.now`). */
  now?: () => number;
}

export function createPiSpawnAgentTool(
  ctx: PiContext,
  options: AgentTurnOptions,
  providerId: string,
  apiId: string,
  model: any,
  policy: {
    readonlyMode: boolean;
    spawnDepth: number;
    /** Step sink for child tool steps / spawn completion (root onStep). */
    emitStep?: (event: AgentStepEvent) => void;
  },
  deps?: PiSpawnAgentDeps
): any {
  return {
    name: TOOL_SPAWN_AGENT,
    description:
      "Delegate a self-contained sub-task to a sub-agent on the same model and " +
      "get its final answer back. The sub-agent inherits this mode's tool policy" +
      (policy.readonlyMode
        ? " (read-only: no edits, shell or writes)"
        : " (file edits and shell, under the same Harbor approvals)") +
      " and the connected MCP tools. Nesting depth is capped by " +
      "agentPanel.subagents.maxDepth (default 1: one level deep, sub-agents " +
      "cannot spawn more)." +
      " Describe the goal, the context it needs and what to report back." +
      " Keep `task` compact: summarize the goal, key paths/constraints and the " +
      "expected report instead of pasting long chat history, file bodies or code blocks.",
    parameters: {
      type: "object",
      properties: {
        task: {
          type: "string",
          description: "Self-contained sub-task for the sub-agent.",
        },
        role: {
          type: "string",
          enum: subagentRoleSchemaEnum(),
          description:
            "Optional delegation role: pins the sub-agent's tool policy and brief " +
            "(explorer / code-reviewer = read-only, test-runner = read-only + shell, " +
            "fixer / ui-designer = edits + shell). Omit for the plain sub-agent.",
        },
        name: {
          type: "string",
          description:
            "Optional short agent name (1-40 chars, shown in the timeline/registry). " +
            "Omit for an auto-generated <role|subagent>#<n> name.",
        },
      },
      required: ["task"],
    },
    execute: async (
      _toolCallId: string,
      params: unknown,
      signal?: AbortSignal
    ): Promise<{
      content: Array<{ type: "text"; text: string }>;
      details: unknown;
    }> => {
      const task = String((params as { task?: unknown })?.task || "").trim();
      if (!task) {
        const message =
          "spawn_agent: не передано описание задачи (поле `task`).";
        return {
          content: [{ type: "text", text: message }],
          details: message,
        };
      }
      const roleInput = String((params as { role?: unknown })?.role || "").trim();
      const rolePolicy = subagentRolePolicy(roleInput);
      const childOptions: AgentTurnOptions = {
        ...options,
        history: [],
        userText: rolePolicy ? `${rolePolicy.brief}\n\n${task}` : task,
        attachments: undefined,
        subagentRole: rolePolicy ? roleInput : undefined,
      };
      const config = getConfig();
      const subCfg = config.subagents;
      const lang = resolveUiLanguage(config.language);
      const chatId = String(options.chatId || "default");
      const coordinator = deps?.coordinator ?? subagentCoordinator;
      const createChild = deps?.createChildSession ?? createLiveSession;
      const now = deps?.now ?? (() => Date.now());
      const startedAt = now();
      const childDepth = policy.spawnDepth + 1;
      const rawName = (params as { name?: unknown })?.name;
      let child: LiveSession | undefined;
      let releaseSlot: (() => void) | undefined;
      let off: (() => void) | undefined;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let abortReason: "aborted" | "timeout" | null = null;
      const localAbort = new AbortController();
      let text = "";
      let outputTokens = 0;
      const abortChild = (reason: "aborted" | "timeout" = "aborted") => {
        if (!abortReason) abortReason = reason;
        try {
          void child?.session?.abort?.();
        } catch {
          /* ignore */
        }
        if (!localAbort.signal.aborted) {
          localAbort.abort();
        }
      };
      const entry = coordinator.register({
        chatId,
        name: roleInput || "subagent",
        role: rolePolicy ? roleInput : undefined,
        depth: childDepth,
        abort: () => abortChild("aborted"),
        status: "queued",
      });
      const seq = Number(entry.agentId.replace(/^sub-/, "")) || 1;
      const name = normalizeSubagentName(
        rawName,
        rolePolicy ? roleInput : undefined,
        seq
      );
      coordinator.update(entry.agentId, { name });
      childOptions.subagentId = entry.agentId;
      childOptions.subagentName = name;
      childOptions.subagentDepth = childDepth;
      const emitStep: (event: AgentStepEvent) => void =
        policy.emitStep ??
        ((event) => options.callbacks.onStep?.(event));
      const parentToolCallId = String(_toolCallId || "");
      const agentModel = String(
        (model && (model.label || model.id)) || ""
      ).trim();
      const agentFields = {
        agentId: entry.agentId,
        agentName: name,
        ...(rolePolicy ? { agentRole: roleInput } : {}),
        agentDepth: childDepth,
        ...(agentModel ? { agentModel } : {}),
      };
      const spawnArgsPreview = previewText(
        JSON.stringify({
          task,
          ...(rolePolicy ? { role: roleInput } : {}),
          ...(rawName !== undefined && String(rawName || "").trim()
            ? { name: rawName }
            : {}),
        }),
        400
      );
      // Running spawn card carries identity immediately (cancel button lives
      // on active agent cards — FR-COORD-03).
      emitStep({
        stepId: toolStepId(parentToolCallId || entry.agentId),
        kind: "tool",
        ...(parentToolCallId ? { toolCallId: parentToolCallId } : {}),
        name: TOOL_SPAWN_AGENT,
        argsPreview: spawnArgsPreview,
        status: "running",
        ...agentFields,
      } as AgentStepEvent);
      const childToolArgs = new Map<
        string,
        { raw: Record<string, unknown>; preview: string }
      >();
      const emitChildToolStart = (event: any) => {
        const rawName = String(event?.toolName || "tool");
        const cardName = PI_TO_CARD_NAME[rawName] || rawName;
        const rawArgs = (event?.args ?? {}) as Record<string, unknown>;
        const argsPreview = previewText(
          JSON.stringify(cardArgs(rawName, rawArgs)),
          400
        );
        const callId = String(event?.toolCallId || "unknown");
        childToolArgs.set(callId, { raw: rawArgs, preview: argsPreview });
        emitStep({
          stepId: `subagent:${entry.agentId}:tool:${callId}`,
          kind: "tool",
          toolCallId: callId,
          name: cardName,
          argsPreview,
          status: "running",
          ...(parentToolCallId ? { parentToolCallId } : {}),
          ...agentFields,
        } as AgentStepEvent);
      };
      const emitChildToolEnd = (event: any) => {
        const rawName = String(event?.toolName || "tool");
        const cardName = PI_TO_CARD_NAME[rawName] || rawName;
        const callId = String(event?.toolCallId || "unknown");
        const kept = childToolArgs.get(callId);
        const rawArgs =
          kept?.raw ?? ((event?.args ?? {}) as Record<string, unknown>);
        const argsPreview =
          kept?.preview ??
          previewText(JSON.stringify(cardArgs(rawName, rawArgs)), 400);
        const resultText = toolResultText(event?.result);
        emitStep({
          stepId: `subagent:${entry.agentId}:tool:${callId}`,
          kind: "tool",
          toolCallId: callId,
          name: cardName,
          argsPreview,
          status: event?.isError ? "error" : "done",
          resultPreview: previewText(resultText, 240),
          ...(typeof event?.durationMs === "number"
            ? { durationMs: event.durationMs }
            : {}),
          ...(parentToolCallId ? { parentToolCallId } : {}),
          ...agentFields,
        } as AgentStepEvent);
        childToolArgs.delete(callId);
      };
      const onParentAbort = () => abortChild("aborted");
      if (signal?.aborted) {
        abortChild("aborted");
      } else {
        signal?.addEventListener("abort", onParentAbort);
      }
      const ru = lang === "ru";
      const errorPrefix = ru ? "Субагент ошибка:" : "Sub-agent error:";
      const timeoutMessage = () =>
        ru
          ? `превышен таймаут ${subCfg.timeoutMs} мс`
          : `timed out after ${subCfg.timeoutMs} ms`;
      const cancelledMessage = () => (ru ? "отменён" : "cancelled");
      let resultText = "";
      let failureMessage = "";
      let status: "done" | "error" | "aborted" = "done";
      try {
        releaseSlot = await coordinator.acquireSlot(
          chatId,
          subCfg.maxConcurrent,
          localAbort.signal
        );
        if (abortReason) {
          status = abortReason === "timeout" ? "error" : "aborted";
          failureMessage =
            abortReason === "timeout" ? timeoutMessage() : cancelledMessage();
        } else {
          if (subCfg.timeoutMs > 0) {
            timeoutId = setTimeout(
              () => abortChild("timeout"),
              subCfg.timeoutMs
            );
          }
          coordinator.update(entry.agentId, { status: "running" });
          child = await createChild(
            ctx,
            childOptions,
            providerId,
            apiId,
            model,
            childDepth
          );
          if (abortReason) {
            try {
              void child.session.abort?.();
            } catch {
              /* ignore */
            }
            status = abortReason === "timeout" ? "error" : "aborted";
            failureMessage =
              abortReason === "timeout" ? timeoutMessage() : cancelledMessage();
          } else {
            off = child.session.subscribe((event: any) => {
              if (
                event.type === "message_update" &&
                event.message?.role === "assistant"
              ) {
                text = textOfPiMessage(event.message) || text;
              } else if (
                event.type === "message_end" &&
                event.message?.role === "assistant"
              ) {
                outputTokens += Math.max(
                  0,
                  Number(event.message?.usage?.output) || 0
                );
              } else if (event.type === "tool_execution_start") {
                emitChildToolStart(event);
              } else if (event.type === "tool_execution_end") {
                emitChildToolEnd(event);
              }
            });
            applyThinkingLevel(
              child.session,
              toPiThinkingLevel(
                resolveReasoningEffortForRun(options.model, options.reasoningEffort)
              )
            );
            // Child tools run in their own ALS scopes: no writes to the
            // parent's plan card / suggestions / edited-paths set (FR-ISO-02).
            // Child step routing lands in Phase 4 (FR-OBS-01).
            await withChildTurnScope(
              entry.agentId,
              () => {},
              () => child!.session.prompt(task)
            );
            if (abortReason === "timeout") {
              status = "error";
              failureMessage = timeoutMessage();
            } else if (abortReason === "aborted" || signal?.aborted) {
              status = "aborted";
              failureMessage = cancelledMessage();
            } else if (!text) {
              resultText = "(sub-agent returned no text)";
            } else {
              resultText = text;
            }
          }
        }
      } catch (error) {
        if (abortReason === "timeout") {
          status = "error";
          failureMessage = timeoutMessage();
        } else if (abortReason === "aborted" || signal?.aborted) {
          status = "aborted";
          failureMessage = cancelledMessage();
        } else {
          status = "error";
          const detail = String(
            (error as Error)?.message || error || "unknown error"
          ).trim();
          failureMessage = detail || "unknown error";
        }
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onParentAbort);
        try {
          off?.();
        } catch {
          /* ignore */
        }
        coordinator.unregister(entry.agentId);
        try {
          releaseSlot?.();
        } catch {
          /* ignore */
        }
        try {
          child?.releaseFileLocks?.();
        } catch {
          /* ignore */
        }
        try {
          await child?.session?.dispose?.();
        } catch {
          /* ignore */
        }
      }
      // Close the child's own plan card (no longer "active" for the dock) and
      // drop its board entry — the main card stays separate.
      const childPlan = coordinator.getOwnerSteps(chatId, entry.agentId);
      if (childPlan.length) {
        const doneInPlan = childPlan.filter((s) => s.status === "done").length;
        emitStep({
          stepId: `todo-plan:${entry.agentId}`,
          kind: "todo",
          name: TODO_TOOL,
          status: status === "done" ? "done" : "error",
          steps: childPlan,
          argsPreview: `${doneInPlan}/${childPlan.length}`,
          agentId: entry.agentId,
          agentName: name,
          ...(rolePolicy ? { agentRole: roleInput } : {}),
          agentDepth: childDepth,
          ...(failureMessage ? { resultPreview: resultText } : {}),
        } as AgentStepEvent);
        coordinator.clearOwner(chatId, entry.agentId);
      }
      if (failureMessage) {
        resultText = `${errorPrefix} ${failureMessage}`;
      }
      const durationMs = Math.max(0, now() - startedAt);
      const clippedText = clampResultText(resultText, subCfg.maxResultChars);
      const details = {
        agentId: entry.agentId,
        name,
        ...(rolePolicy ? { role: roleInput } : {}),
        depth: childDepth,
        ...(agentModel ? { model: agentModel } : {}),
        status,
        durationMs,
        outputTokens,
        text: clippedText,
      };
      // Update the spawn card (same stepId as the root tool card so the host
      // upserts in place) with identity, usage and status.
      emitStep({
        stepId: toolStepId(parentToolCallId || entry.agentId),
        kind: "tool",
        ...(parentToolCallId ? { toolCallId: parentToolCallId } : {}),
        name: TOOL_SPAWN_AGENT,
        argsPreview: spawnArgsPreview,
        status: status === "done" ? "done" : "error",
        resultPreview: previewText(clippedText, 240),
        durationMs,
        ...agentFields,
        agentUsage: { outputTokens, durationMs },
      } as AgentStepEvent);
      return {
        content: [{ type: "text", text: clippedText }],
        details,
      };
    },
  };
}

async function createLiveSession(
  ctx: PiContext,
  options: AgentTurnOptions,
  providerId: string,
  apiId: string,
  model: any,
  spawnDepth = 0,
  // Same MCP tool fingerprint the caller used to decide the reuse — the
  // stored fingerprint must match the computed one or the session would be
  // recreated every turn. Child (spawn) sessions are never reused: "".
  mcpFingerprint = ""
): Promise<LiveSession> {
  const cwd = workspaceCwd(options);
  const sessionManager = ctx.pi.SessionManager.inMemory(cwd);
  // Сид (ADR-3, SDD-HIST-001): та же авторитетная история хоста, но БЕЗ
  // хвостовой текущей пары хода — её несёт `session.prompt` этого хода,
  // дублировать нельзя. Пустые assistant-слоты пропускает `toPiMessage`
  // («пустой текст = пропустить»). Child-сессии (`spawn_agent`) получают
  // `history: []` — правило слотов только для root-хода.
  for (const piMessage of sessionSeedMessages(
    options.history,
    providerId,
    apiId
  )) {
    try {
      sessionManager.appendMessage(piMessage);
    } catch {
      // Shape mismatch on an old message: skip it, the turn still runs.
    }
  }
  // SDD-HIST-001 (FR-HST-05, ADR-4): дайджест действий прошлых ходов из
  // `priorUiMessages` — компактный стабильный текст (команды/правки/чтения,
  // изменённые пути) хвостовым user-примечанием сида: «продолжи» после
  // tool-тяжёлого хода помнит действия и после пересоздания сессии. Только
  // root-ход (child-сессии `spawn_agent` не наследуют карточки) и только при
  // пересоздании (createLiveSession и есть пересоздание).
  if (spawnDepth === 0) {
    const digest = buildActionsDigest(options.priorUiMessages, {
      lang: resolveUiLanguage(getConfig().language),
    });
    if (digest) {
      try {
        sessionManager.appendMessage(
          toPiMessage({ role: "user", content: digest }, providerId, apiId)
        );
      } catch {
        // Дайджест best-effort: сид работает и без него.
      }
    }
  }
  const mcpServers = harborMcpServers();
  const config = getConfig();
  const modeDef = getModeById(options.agentMode);
  // Sub-agent role (spawn_agent `role`) narrows the child's tool policy on top
  // of the inherited mode: read-only roles never edit.
  const rolePolicy = subagentRolePolicy(options.subagentRole);
  const harborModeId = String(options.agentMode || "agent").toLowerCase();
  // Spawned children get an explicit tool profile instead of inheriting the
  // root UX/finish tools (docs/sdd/agent-orchestration, FR-ISO-01/03).
  const childProfile =
    spawnDepth > 0
      ? childToolProfile({
          parentReadonly: isReadonlyPolicy(modeDef.tools),
          modeId: harborModeId,
          role: options.subagentRole,
          spawnDepth,
          // Shared owner-scoped task board is available to children (FR-COORD-02).
          boardEnabled: true,
        })
      : undefined;
  const readonlyMode = childProfile
    ? childProfile.readonly
    : isReadonlyPolicy(modeDef.tools) || Boolean(rolePolicy?.readonly);
  // Tool loadout (agentPanel.tools.onDemand): optional registry tools (find /
  // powershell) are registered but stay undeclared until `tools_activate` turns
  // them on — the catalog rides in the meta tool's description.
  const loadoutEnabled = config.tools.onDemand !== false;
  // Pi's `tool_search` extension replaces Harbor's `tools_activate`
  // (`agentPanel.tools.toolSearch`, default off) — see metaActivationToolName.
  const toolSearchEnabled = loadoutEnabled && config.tools.toolSearch === true;
  const metaToolName = metaActivationToolName(toolSearchEnabled);
  // Sub-agents (`spawn_agent`): allowed while depth < maxDepth (default 1 —
  // one level deep, children never spawn grandchildren).
  const spawnAgentEnabled = subagentSpawnEnabled({
    enabled: config.subagents?.enabled !== false,
    spawnDepth,
    maxDepth: config.subagents?.maxDepth ?? 1,
  });
  const loadoutState = loadoutEnabled
    ? createToolLoadoutState("pi", process.platform, {
        readonly: readonlyMode,
        exclude: spawnAgentEnabled ? undefined : [TOOL_SPAWN_AGENT],
      })
    : undefined;
  // Register the state under the chat's session key so the «Context» popover
  // (`listHarborDeferredSystemTools`) sees the hidden loadout tools. Root
  // sessions only: a spawned child shares the parent's chatId and must not
  // overwrite the parent's registration.
  if (spawnDepth === 0) {
    const sessionKey = String(options.chatId || "default");
    if (loadoutState) {
      setSessionToolLoadout(sessionKey, loadoutState);
    } else {
      disposeSessionToolLoadout(sessionKey);
    }
  }
  const loadoutOptionalNames = loadoutState
    ? loadoutState.optional.map((tool) => tool.name)
    : [];
  const allowShellForChild =
    childProfile?.allowShell ?? Boolean(rolePolicy?.allowShell);
  const coreToolNames = !readonlyMode
    ? AGENT_TOOLS
    : allowShellForChild
      ? [...READ_ONLY_TOOLS, "bash"]
      : READ_ONLY_TOOLS;
  // Harbor extra tools: plan card, verify
  // edits, http_request, project memory, code intelligence, vision inspect.
  // Implementations are registered below — here only the names join the list.
  const enableTodoTool = childProfile
    ? childProfile.enableTodo
    : harborModeId !== "ask";
  const enableVerifyEdits = childProfile
    ? childProfile.enableVerifyEdits
    : harborModeId !== "ask" && harborModeId !== "plan" && !readonlyMode;
  // SDD spec progress widget — root agent only (children never report spec).
  const enableSpecProgress =
    !childProfile && spawnDepth === 0 && harborModeId !== "ask";
  // suggest_next_steps buttons (PI-Desktop parity): Agent only — never in
  // Plan / Ask or any read-only policy; never in spawned children.
  const enableSuggestSteps = childProfile
    ? childProfile.enableSuggestSteps
    : enableTodoTool && !readonlyMode;
  const enableArtifacts = childProfile
    ? childProfile.enableArtifacts
    : enableSuggestSteps;
  const enableDiagrams = childProfile
    ? childProfile.enableDiagrams
    : enableArtifacts;
  const enableAskQuestion = childProfile
    ? childProfile.enableAskQuestion
    : true;
  const enableRemember = childProfile ? childProfile.enableRemember : true;
  // generate_images: declared only when an images endpoint is configured
  // (agentPanel.images.*); render_artifact follows the Agent-only gate.
  const enableImages = Boolean(config.images && config.images.endpoint);
  const todoOwner =
    spawnDepth > 0 ? String(options.subagentId || "subagent") : "main";
  const todoBoard = {
    chatId: String(options.chatId || "default"),
    owner: todoOwner,
    ...(spawnDepth > 0
      ? {
          agentId: todoOwner,
          ...(options.subagentName ? { agentName: options.subagentName } : {}),
          ...(options.subagentRole ? { agentRole: options.subagentRole } : {}),
          agentDepth: spawnDepth,
        }
      : {}),
    emit: (event: AgentStepEvent) => {
      try {
        options.callbacks.onStep?.(event);
      } catch {
        /* UI callback must never break the tool call */
      }
    },
  };
  const schedulerPath = String(process.env.HARBOR_SCHEDULER_PATH || "").trim();
  const specProgressContext = enableSpecProgress
    ? {
        cwd,
        emit: (event: AgentStepEvent) => {
          try {
            options.callbacks.onStep?.(event);
          } catch {
            /* UI callback must never break the tool call */
          }
        },
      }
    : undefined;
  const extraTools = harborPiExtraTools({
    cwd,
    chatId: String(options.chatId || ""),
    memoryRoot: () => resolveHarborProjectRoot(),
    allowedHosts: config.http?.allowedHosts,
    allowRenameSymbol: !readonlyMode,
    enableTodo: enableTodoTool,
    enableSpecProgress,
    ...(specProgressContext ? { specProgress: specProgressContext } : {}),
    enableSuggestSteps,
    enableArtifacts,
    enableDiagrams,
    enableRemember,
    todoBoard,
    images: config.images,
    plannerModelId: options.model,
    ...(schedulerPath && !readonlyMode && spawnDepth === 0 && !childProfile
      ? {
          scheduleTask: {
            schedulerPath,
            projectPath: cwd,
            defaultModel: options.model,
            defaultAgentMode: harborModeId,
          },
        }
      : {}),
  });
  const extraToolNames = extraTools
    .map((tool) => String((tool as { name?: string })?.name || ""))
    .filter(Boolean)
    .filter((name) => !readonlyMode || !isWriteToolName(name));
  // Plugin tools (contributes.tools): shell / HTTP tools declared as data.
  // Never in read-only modes (Plan / Ask / custom readonly policy).
  const pluginToolRows = readonlyMode ? [] : pluginTools(cwd);
  const pluginToolNames = pluginToolRows.map((t) => t.name);
  const toolNames = [
    ...coreToolNames,
    SCRATCHPAD_TOOL,
    CODE_NAV_TOOL,
    // Pi's `codemode` tool registers only when it is in the session `tools`
    // allowlist — the `+codemode` settings marker alone does nothing while an
    // allowlist is passed (verified against pi 1.5.2: allowlist wins). This is
    // the real activation for `agentPanel.codemode.enabled`.
    ...(config.codemode?.enabled === true ? [PI_CODEMODE_TOOL] : []),
    ...(enableAskQuestion ? [ASK_QUESTION_TOOL] : []),
    ...(enableTodoTool ? [TODO_TOOL] : []),
    ...(enableSpecProgress ? [SPEC_PROGRESS_TOOL] : []),
    ...(enableVerifyEdits ? [VERIFY_EDITS_TOOL, TURN_DIFF_TOOL] : []),
    ...(enableSuggestSteps ? [SUGGEST_NEXT_STEPS_TOOL] : []),
    ...(enableArtifacts ? [RENDER_ARTIFACT_TOOL] : []),
    ...(enableDiagrams ? [RENDER_DIAGRAM_TOOL] : []),
    ...(enableImages ? [GEN_IMAGES_TOOL] : []),
    ...(loadoutEnabled
      ? [...loadoutOptionalNames, metaToolName]
      : [...extraToolNames, FETCH_WEB_CONTENT_TOOL]),
    ...pluginToolNames,
    ...(spawnAgentEnabled && !loadoutOptionalNames.includes(TOOL_SPAWN_AGENT)
      ? [TOOL_SPAWN_AGENT]
      : []),
    "mcp__*",
  ];
  if (loadoutState) {
    notePresentTools(loadoutState, [
      ...coreToolNames,
      SCRATCHPAD_TOOL,
      CODE_NAV_TOOL,
      ...(config.codemode?.enabled === true ? [PI_CODEMODE_TOOL] : []),
      ...loadoutOptionalNames,
      ...extraToolNames,
      ...(enableTodoTool ? [TODO_TOOL] : []),
      ...(enableSpecProgress ? [SPEC_PROGRESS_TOOL] : []),
      ...(enableVerifyEdits ? [VERIFY_EDITS_TOOL, TURN_DIFF_TOOL] : []),
      ...(enableSuggestSteps ? [SUGGEST_NEXT_STEPS_TOOL] : []),
      ...(enableArtifacts ? [RENDER_ARTIFACT_TOOL] : []),
      ...(enableDiagrams ? [RENDER_DIAGRAM_TOOL] : []),
      ...(enableImages ? [GEN_IMAGES_TOOL] : []),
      ...(enableAskQuestion ? [ASK_QUESTION_TOOL] : []),
      FETCH_WEB_CONTENT_TOOL,
      metaToolName,
      ...(spawnAgentEnabled ? [TOOL_SPAWN_AGENT] : []),
    ]);
  }
  const skillDirs =
    config.skills && config.skills.enabled !== false
      ? resolveSkillDirectories(resolveHarborProjectRoot(), config.skills)
      : [];
  // Write-tool locks held by this session, keyed by Pi toolCallId (released
  // in `tool_execution_end`).
  const fileLocksByCallId = new Map<string, () => void>();
  const resourceLoader = new ctx.pi.DefaultResourceLoader({
      cwd,
      agentDir: ctx.agentDir,
      extensionFactories: [
        ...(toolSearchEnabled
          ? [
              {
                name: "tool-search",
                hidden: true,
                replaceable: true,
                factory: ctx.pi.createToolSearchExtension(),
              },
            ]
          : []),
        {
          name: "harbor-approvals",
          hidden: true,
          replaceable: true,
          factory: (pi: any) => {
            pi.on("tool_call", async (event: any) => {
              const toolName = String(event?.toolName || "tool");
              // Plan / Ask (read-only policy): write and shell tools never run.
              // A read-only sub-agent role may still shell out (test-runner).
              const shellAllowed =
                allowShellForChild && toolName === "bash";
              const roReason =
                readonlyMode && !shellAllowed
                  ? piReadonlyBlockReason(
                      toolName,
                      resolveUiLanguage(getConfig().language)
                    )
                  : undefined;
              if (roReason) {
                return { block: true, reason: roReason };
              }
              // Harbor git policy first: blocked commands never reach approval
              // (same order as the host `beforeTool` guard).
              const gitReason = harborBlockedToolCallReason(toolName, event?.input);
              if (gitReason) {
                return { block: true, reason: gitReason };
              }
              // Plugin hooks (contributes.hooks): declarative `block` actions,
              // before approval — the model sees the reason and continues.
              const pluginBlock = (
                await evaluatePluginToolHooks(
                  cwd,
                  "beforeTool",
                  toolName,
                  event?.input,
                  createPluginHookNotifier(options.callbacks)
                )
              ).block;
              if (pluginBlock) {
                return { block: true, reason: pluginBlock };
              }
              // The pre-run workspace snapshot must land before anything that
              // can touch files. Reads / todo / MCP metadata never wait for it.
              if (isWriteToolName(toolName)) {
                const pendingCheckpoint = checkpointBarrier.get();
                if (pendingCheckpoint) {
                  // Status: the write tool waits on the snapshot, not on the
                  // model. Sub-agents leave the parent's status alone.
                  if (spawnDepth === 0) {
                    options.callbacks.onPhase?.(
                      "thinking",
                      turnWaitLabel(
                        "checkpoint",
                        resolveUiLanguage(getConfig().language)
                      )
                    );
                  }
                  await pendingCheckpoint.catch(() => undefined);
                }
              }
              const approvalAgentLabel =
                spawnDepth > 0
                  ? [options.subagentRole, options.subagentName]
                      .map((part) => String(part || "").trim())
                      .filter(Boolean)
                      .join(" · ") || options.subagentId
                  : undefined;
              const decision = await requestHarborToolApproval({
                toolName,
                input: event?.input,
                cwd,
                ...(approvalAgentLabel
                  ? { agentLabel: approvalAgentLabel }
                  : {}),
                queueKey: `chat:${String(options.chatId || "default")}`,
              });
              if (!decision.approved) {
                return {
                  block: true,
                  reason: decision.reason || "Отклонено пользователем в Harbor Agents (approvals)",
                };
              }
              // Workspace file locks (FR-COORD-01): serialize write tools
              // across the root session and all spawned children in-process.
              const writePaths = extractWritePaths(toolName, event?.input, cwd);
              if (writePaths.length) {
                const owner =
                  spawnDepth > 0
                    ? String(options.subagentId || "subagent")
                    : "main";
                const callId = String(event?.toolCallId || "");
                try {
                  const release = await acquireWorkspaceLocks({
                    workspaceRoot: cwd,
                    paths: writePaths,
                    owner,
                    toolName,
                    callId,
                    signal: options.signal,
                    // Lock lifecycle → «Harbor Agent Timing»: who waited, who
                    // held, and which lock the stale watchdog had to cut.
                    onEvent: (lockEvent) =>
                      logTimingLine(`[file-lock] ${formatFileLockEvent(lockEvent)}`),
                  });
                  if (callId) {
                    fileLocksByCallId.set(callId, release);
                  } else {
                    release();
                  }
                } catch (error) {
                  if ((error as Error)?.name === "AbortError") {
                    return {
                      block: true,
                      reason:
                        resolveUiLanguage(getConfig().language) === "ru"
                          ? "Ожидание блокировки файла отменено"
                          : "File lock wait cancelled",
                    };
                  }
                  if (error instanceof FileLockTimeoutError) {
                    // Bounded wait (bug 2026-12-22): fail fast with the holder
                    // named instead of spinning the chat forever.
                    const lang = resolveUiLanguage(getConfig().language);
                    const ageS = Math.max(1, Math.round(error.waitMs / 1000));
                    return {
                      block: true,
                      reason:
                        lang === "ru"
                          ? `Не удалось получить блокировку файла за ${ageS} с: ${describeLockWaits(error.waits)}. Повтори вызов позже — или, если владелец завис, примени правку иным способом (powershell).`
                          : `Could not acquire the file lock within ${ageS} s: ${describeLockWaits(error.waits)}. Retry later — or, if the holder is stuck, change the file another way (powershell).`,
                    };
                  }
                  return {
                    block: true,
                    reason: String((error as Error)?.message || error),
                  };
                }
              }
              return undefined;
            });
            // Plugin hooks `afterTool` (contributes.hooks): actions after the
            // call finished; `input` is not available at this event, so a
            // hook with `when.inputMatches` never matches afterTool.
            pi.on("tool_execution_end", (event: any) => {
              const callId = String(event?.toolCallId || "");
              const release = callId
                ? fileLocksByCallId.get(callId)
                : undefined;
              if (release) {
                fileLocksByCallId.delete(callId);
                try {
                  release();
                } catch {
                  /* ignore */
                }
              }
              void evaluatePluginToolHooks(
                cwd,
                "afterTool",
                String(event?.toolName || ""),
                undefined,
                createPluginHookNotifier(options.callbacks)
              );
            });
          },
        },
        // «Context» popover: capture the real request of every root LLM call.
        // Child (spawn) sessions never register it — their requests are not
        // this chat's context window (legacy runtime skipped them too).
        ...(spawnDepth === 0 ? [createPiContextBreakdownInlineExtension()] : []),
        ...(mcpServers.length
        ? [
              {
                name: "harbor-mcp",
                hidden: true,
                replaceable: true,
                factory: ctx.pi.createMcpExtension({
                  loadConfig: () => ({
                    servers: mcpServers.map((server) => ({
                      name: server.id,
                      config: {
                        url: `harbor-inprocess://${server.id}`,
                        exposure: "direct",
                        description: server.name,
                      },
                      source: "harbor",
                      scope: "extension",
                    })),
                    errors: [],
                  }),
                  createTransport: (entry: any) => createHarborMcpTransport(String(entry?.name || ""), readonlyMode),
                  // Bound the pre-prompt wait for direct MCP servers: a slow
                  // server must not hold the first round trip (its tools
                  // become available once connected). The Harbor transport
                  // answers `initialize` / `tools/list` in-process, so the
                  // handshake normally settles in milliseconds — 500 ms only
                  // caps a cold lazy-runtime import or a stalled event loop.
                  startupWaitMs: 500,
                }),
              },
            ]
        : []),
      ],
      disabledBuiltinExtensions: ["mcp"],
      ...(skillDirs.length ? { additionalSkillPaths: skillDirs } : {}),
      noSkills: skillDirs.length === 0,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: false,
      appendSystemPrompt: buildPiAppendPrompt(options, readonlyMode, spawnDepth),
    });
    await resourceLoader.reload();

  const loadoutSessionRef: { session?: any } = {};
  const customTools: any[] = [
    ...extraTools,
    ...(enableAskQuestion
      ? [
          createAskQuestionTool(createPiTool, {
            chatId: String(options.chatId || "default"),
          }),
        ]
      : []),
    createFetchWebContentTool(createPiTool),
  ];
  for (const pluginTool of pluginToolRows) {
    customTools.push(createPluginTool(createPiTool, pluginTool, cwd));
  }
  // Pi's `tool_search` replaces our activation meta tool when enabled (only
  // one of them may drive the active-tool slot).
  if (loadoutState && !toolSearchEnabled) {
    customTools.push(createPiActivateTool(loadoutState, loadoutSessionRef));
  }
  if (spawnAgentEnabled) {
    customTools.push(
      createPiSpawnAgentTool(ctx, options, providerId, apiId, model, {
        readonlyMode,
        spawnDepth,
        emitStep: (event) => options.callbacks.onStep?.(event),
      })
    );
  }
  const created = await ctx.pi.createAgentSession({
    cwd,
    agentDir: ctx.agentDir,
    modelRuntime: ctx.runtime,
    model,
    sessionManager,
    resourceLoader,
    tools: toolNames,
    ...(customTools.length ? { customTools } : {}),
  });
  loadoutSessionRef.session = created.session;
  // codemode for sub-agents (`agentPanel.codemode.subagents`, default on):
  // off strips the tool from children only — the root keeps it. Same additive
  // narrowing as the loadout block below.
  if (spawnDepth > 0 && config.codemode?.subagents === false) {
    try {
      const active: string[] = created.session.getActiveToolNames() || [];
      created.session.setActiveToolsByName(
        active.filter((name: string) => name !== "codemode")
      );
    } catch {
      // Optimization only — the child runs with the full set.
    }
  }
  if (loadoutState && loadoutOptionalNames.length) {
    // Registered by the allowlist above, but declared only after activation.
    // Narrowing is additive-safe: it removes just the optional names.
    try {
      const active: string[] = created.session.getActiveToolNames() || [];
      created.session.setActiveToolsByName(
        active.filter((name: string) => !loadoutOptionalNames.includes(name))
      );
    } catch {
      // Optimization only — the session runs with the full set.
    }
  }
  try {
    await created.session.bindExtensions({});
  } catch {
    // MCP tools stay unavailable if the extension runtime cannot bind.
  }
  return {
    session: created.session,
    fingerprint: piSessionFingerprint(
      providerId,
      apiId,
      options.agentMode,
      loadoutEnabled,
      piInstructionsFingerprint(options),
      mcpFingerprint,
      pluginToolsFingerprint(cwd),
      cwd
    ),
    contextIdentity: contextIdentityKey(currentContextIdentity()),
    releaseFileLocks: () => {
      for (const [callId, release] of [...fileLocksByCallId]) {
        fileLocksByCallId.delete(callId);
        try {
          release();
        } catch {
          /* ignore */
        }
      }
    },
  };
}



/** Pi tool name → the card vocabulary the Harbor timeline already renders. */
const PI_TO_CARD_NAME: Record<string, string> = {
  read: "read_files",
  grep: "search_codebase",
  ls: "list_files",
  find: "search_codebase",
  bash: "run_commands",
  edit: "editor",
  write: "editor",
};

/** Reshape Pi arguments into the shapes the timeline labels read. */
function cardArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
  const path = String(args.path || args.file_path || args.relativePath || "").trim();
  if (name === "read") return { files: [{ path }] };
  if (name === "grep" || name === "find") {
    const pattern = String(args.pattern || args.query || "").trim();
    return { queries: [pattern], ...(path ? { path } : {}) };
  }
  if (name === "ls") return { path: path || "." };
  return args;
}

function toolResultText(result: unknown): string {
  if (result == null) return "";
  if (typeof result === "string") return result;
  const content = (result as any)?.content;
  if (Array.isArray(content)) {
    return content
      .map((block: any) => {
        if (block?.type === "text") return String(block.text || "");
        if (block?.type === "image") return "[image]";
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  try {
    return JSON.stringify(result);
  } catch {
    return String(result);
  }
}

function metricsForTool(
  name: string,
  args: Record<string, unknown>,
  text: string,
  isError: boolean
): Record<string, unknown> | undefined {
  if (isError || !text) return undefined;
  const path = String(args.path || args.file_path || args.relativePath || "").trim();
  if (name === "read" && path) {
    const lines = text ? text.split("\n").length : 0;
    return { files: [path], ...(lines > 0 ? { lines } : {}) };
  }
  if (name === "grep") {
    const matches = (text.match(/^[^\n:]+:\d+:/gm) || []).length;
    const files = Array.from(
      new Set(
        text
          .split("\n")
          .map((line) => line.match(/^([^\n:]+):\d+:/)?.[1])
          .filter((value): value is string => Boolean(value))
      )
    ).slice(0, 5);
    if (!matches && !files.length) return undefined;
    return { ...(matches ? { matches } : {}), ...(files.length ? { files } : {}) };
  }
  if (name === "ls") {
    const files = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 10);
    return files.length ? { files } : undefined;
  }
  return undefined;
}

function phaseForTool(name: string): "reading" | "running" | "editing" {
  if (name === "bash") return "running";
  if (name === "edit" || name === "write") return "editing";
  return "reading";
}

/**
 * Activation-time warm-up: import the Pi chunk and build the models context
 * while the user is still typing, so the first turn does not pay for it.
 * Best-effort — the first turn builds the context anyway on failure.
 */
export async function prewarmPiRuntime(): Promise<void> {
  try {
    await ensureContext();
  } catch {
    /* warm-up only */
  }
}

/**
 * Working directory of a Pi turn: the first workspace folder (the same rule
 * the MCP manager uses). `options.storageUri` is the extension's own storage
 * dir — as a session cwd it would run shell/file tools out of
 * `User/workspaceStorage/<hash>`, hide `.harbor/skills` and `AGENTS.md` (the
 * resource loader reads context files from cwd; turn context deliberately
 * omits AGENTS.md), and point project memory at the wrong root. Lazy require
 * so unit tests can load this module through the headless stub.
 */
export function workspaceCwd(options: AgentTurnOptions): string {
  // Worktree chat (SDD-WT-001): the turn's repository root is the chat's git
  // worktree. Missing directory → fall back to the workspace folder.
  const override = String(options.workspaceRoot || "").trim();
  if (override && fs.existsSync(override)) {
    return override;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vscode = require("vscode") as typeof import("vscode");
    const folder = vscode.workspace?.workspaceFolders?.[0]?.uri.fsPath;
    if (folder) return folder;
  } catch {
    /* no workspace folder (empty window / headless): fall back below */
  }
  return options.storageUri?.fsPath || process.cwd();
}

/** What a trivial turn may skip. */
export interface TrivialTurnPlan {
  /** No IDE snapshot (git / diagnostics / active file) in the prompt. */
  skipContext: boolean;
  /**
   * No tools this turn: one round trip instead of a tool-driven exploration.
   * Session history is kept, so the answer still follows the conversation.
   */
  noTools: boolean;
}

const TRIVIAL_NONE: TrivialTurnPlan = { skipContext: false, noTools: false };

/** Never needs tools or context: greetings, thanks, presence checks, small talk. */
const TRIVIAL_NO_TOOL_PATTERNS: RegExp[] = [
  /^(привет|приветик|здравствуй|здравствуйте|здрасте|хай|hello|hi|hey|добрый день|доброе утро|добрый вечер|доброй ночи|ку|алло)$/u,
  /^(пока|до свидания|прощай|bye|goodbye|спасибо|благодарю|спс|thanks|thank you)$/u,
  /^(тут|здесь|на месте|я тут|ты тут|ты здесь|на связи|ты меня слышишь)$/u,
  /^(как дела|как ты|как жизнь|что нового|как настроение|как поживаешь)$/u,
];

/**
 * Short acknowledgements: no IDE context either — but the model may still need
 * a tool («да» answers «запустить тесты?»), so tools stay.
 */
const TRIVIAL_ACK_PATTERNS: RegExp[] = [
  /^(ок|окей|ага|угу|понял|поняла|понятно|ясно|хорошо|ладно|да|нет|неа|жду|готово|отлично|супер)$/u,
];

/**
 * Trivial-turn detector for the fast path (greeting / «тут?» → one round trip
 * instead of five). Deliberately conservative: an anchored full-match
 * whitelist, so anything code-, file- or task-shaped — «посмотри в файл»,
 * «да, и запусти тесты» — takes the normal path. Attachments are excluded by
 * the caller.
 */
export function trivialTurnPlan(raw: string): TrivialTurnPlan {
  const text = String(raw || "");
  if (!text.trim() || /[\r\n]/.test(text)) return TRIVIAL_NONE;
  const normalized = text
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/[!?.,:;…]+$/u, "")
    .trim();
  if (!normalized || normalized.length > 80) return TRIVIAL_NONE;
  if (TRIVIAL_NO_TOOL_PATTERNS.some((re) => re.test(normalized))) {
    return { skipContext: true, noTools: true };
  }
  if (TRIVIAL_ACK_PATTERNS.some((re) => re.test(normalized))) {
    return { skipContext: true, noTools: false };
  }
  return TRIVIAL_NONE;
}

export async function runPiAgentTurn(options: AgentTurnOptions): Promise<ChatMessage[]> {
  // Git policy state for this turn (read by the `tool_call` guard) — the same
  // three values every Harbor turn sets.
  setHarborGitGuardUserText(options.userText || "");
  setHarborGitGuardChatUserTexts(
    (options.priorUiMessages || [])
      .filter((m) => m?.role === "user")
      .map((m) => String(m.text || ""))
  );
  setHarborGitGuardAllowShellGit(isToolGroupAutoApproved("commands"));
  // Plugin hooks (contributes.hooks): turnStart actions run first — their
  // appendPrompt text joins this turn's system prompt (fingerprint below).
  const pluginNotify = createPluginHookNotifier(options.callbacks);
  await runPluginTurnStart(workspaceCwd(options), pluginNotify);
  // A pasted Figma URL with Harbor Figma MCP disconnected → surface the
  // «connect in Settings» toast first, before anything else touches the turn
  // (same gate and priority the legacy runtime used: right after the guards).
  if (shouldNotifyFigmaNeedsConnect(options.userText)) {
    options.callbacks.onFigmaNeedsConnect?.();
  }
  // Same phase breakdown the «Harbor Agent Timing» log expects.
  const timing = new TurnTiming();
  // Lazy Figma connect + MCP tool fingerprint, started in parallel (the legacy
  // runtime fanned these out the same way): both settle before the session
  // fingerprint below — a turn without a Figma URL resolves immediately, a
  // Figma turn pays the bounded connect here so the session picks the tools up.
  timing.start("figma");
  const figmaConnectPromise = (async () => {
    if (!messageHasFigmaUrl(String(options.userText || ""))) {
      return false;
    }
    return !(await ensureHarborFigmaConnected());
  })();
  timing.start("fingerprint");
  const mcpFingerprintPromise = harborMcpToolFingerprint(
    piTurnReadonlyMode(options)
  );
  timing.start("context");
  // The turn waits here for the rotation if the config fingerprint changed
  // while other turns were streaming — a stale models.json is never handed to
  // a new turn (bug 2026-12-29).
  const contextIdentity = currentContextIdentity();
  const ctx = await contextRotator.acquire(contextIdentity);
  const contextKey = contextIdentityKey(contextIdentity);
  timing.end("context");
  timing.start("send");
  timing.start("ttft");
  logTurnRequestParams(options.chatId || "", {
    model: options.model,
    provider: resolveProviderId(options.model),
    protocol: "pi",
  });
  const providerId = resolveProviderId(options.model);
  const apiId = resolveApiModelId(options.model);
  const model =
    (providerId && ctx.runtime.getModel(providerId, apiId)) ||
    (providerId && ctx.runtime.getModel(providerId, options.model));
  if (!providerId || !model) {
    throw new Error(
      `Pi runtime: модель «${options.model}» не найдена у провайдера «${providerId || "?"}». ` +
        "Проверьте Settings → Models."
    );
  }

  const chatId = options.chatId || "default";
  // A new root turn starts with clean per-agent plan boards: child steps from
  // previous turns must never leak into this turn's cards.
  subagentCoordinator.clearBoard(chatId);
  // UI «уровень интеллекта» → Pi thinking level: resolve the run's
  // `reasoningEffort`, then Pi clamps it to what the model supports.
  const thinkingLevel = toPiThinkingLevel(
    resolveReasoningEffortForRun(options.model, options.reasoningEffort)
  );
  // Await the parallel phases: the session fingerprint must see the MCP tool
  // set (a Figma connect changes it), and the prompt needs the connect result
  // for the unavailable note. Neither promise can reject — both helpers
  // swallow their own errors.
  const figmaUnavailable = await figmaConnectPromise;
  timing.end("figma");
  const mcpFingerprint = await mcpFingerprintPromise;
  timing.end("fingerprint");
  timing.note(
    "mcpTools",
    mcpFingerprint ? mcpFingerprint.split(",").filter(Boolean).length : 0
  );
  const fingerprint = piSessionFingerprint(
    providerId,
    apiId,
    options.agentMode,
    getConfig().tools.onDemand !== false,
    piInstructionsFingerprint(options),
    mcpFingerprint,
    pluginToolsFingerprint(workspaceCwd(options)),
    workspaceCwd(options)
  );
  let live = sessions.get(chatId);
  const reusedSession = Boolean(
    live &&
      live.fingerprint === fingerprint &&
      live.contextIdentity === contextKey &&
      !options.resetSession
  );
  const callbacks = options.callbacks;
  // Trivial-turn fast path («тут?», «привет»): the answer comes from chat
  // history in one round trip — no IDE snapshot, no tools. Attachments always
  // take the normal path; see `trivialTurnPlan`. Pure, so it is decided here,
  // before the parallel phases below.
  const trivial = options.attachments?.length
    ? { skipContext: false, noTools: false }
    : trivialTurnPlan(options.userText);

  // The prompt is pure assembly — inlined attachments, @-mentions, IDE
  // context (active file, open tabs, git status, diagnostics), the pending-
  // MCP note — and never touches the session, so it starts here and runs in
  // parallel with session creation instead of after it: both land before the
  // send. Everything it needs is known already (reusedSession, the Figma
  // result, the pending-server snapshot). Timing note: "prompt" therefore
  // overlaps "session" in the timing log.
  const pendingMcp = trivial.noTools ? [] : pendingMcpServers();
  timing.start("prompt");
  const promptPromise = buildPiTurnPrompt({
    userText: options.userText,
    attachments: options.attachments,
    history: options.history,
    storageUri: options.storageUri,
    model: options.model,
    chatId,
    agentMode: options.agentMode,
    lastAgentEditedPaths: options.lastAgentEditedPaths,
    reusedSession,
    skipTurnContext: trivial.skipContext,
    // Tools of a still-connecting MCP server land mid-turn — say so, or the
    // model reports «нет доступа» and gives up. Trivial turns have no tools.
    pendingMcpServers: pendingMcp,
    // The turn referenced a Figma URL and the lazy connect failed — the
    // prompt tells the model how to get access (legacy runtime note).
    figmaConnectFailed: figmaUnavailable,
    signal: options.signal,
    onStep: (event) => callbacks.onStep?.(event),
  });
  // Session creation can reject first: keep the prompt rejection handled —
  // it is re-awaited (and surfaced) right before the send.
  void promptPromise.catch(() => undefined);

  if (
    !live ||
    live.fingerprint !== fingerprint ||
    live.contextIdentity !== contextKey ||
    options.resetSession
  ) {
    timing.start("session");
    // Recreating the root session (regenerate / mode change / reset) also
    // stops any spawned children still bound to the old turn.
    subagentCoordinator.abortAll(chatId);
    try {
      live?.releaseFileLocks?.();
    } catch {
      /* ignore */
    }
    try {
      await live?.session?.dispose?.();
    } catch {
      /* ignore */
    }
    live = await createLiveSession(
      ctx,
      options,
      providerId,
      apiId,
      model,
      0,
      mcpFingerprint
    );
    sessions.set(chatId, live);
    enforcePiSessionCap(chatId);
    timing.end("session");
    timing.note("newSession", 1);
  }

  const startedAt = Date.now();
  let lastAssistantText = "";
  let finalText = "";
  let finalReasoning = "";
  let errorText = "";
  // Private service rounds (reflection self-check / corrective nudge) stream
  // on the same Pi session: their deltas must never reach the chat bubble.
  let privateStream = false;
  // Tool-continue bookkeeping: a round that closes with zero tool calls or a
  // `length` truncation gets nudged — see the loop right after the send.
  let roundToolCalls = 0;
  // Turn-wide tool counter for the reflection policy (round-scoped
  // `roundToolCalls` resets on every tool-continue nudge round).
  let totalToolCalls = 0;
  let truncatedRound = false;
  let truncatedToolRetryScheduled = false;
  let downgradedThinkingLevel = false;
  const roundTexts: string[] = [];
  let ttftMs = 0;
  const toolStartedAt = new Map<string, number>();
  // tool_execution_end carries no args: keep them from the start event.
  const toolArgsById = new Map<string, { raw: Record<string, unknown>; preview: string }>();
  let compactionSeq = 0;

  // Root request captured for the «Context» popover (by the session's
  // `harbor.context-breakdown` extension) — consumed by the usage event that
  // answers it, exactly like the legacy runtime paired request → first usage.
  let pendingBreakdownRequest: CapturedModelRequest | undefined;

  // Workspace checkpoint before the run:
  // the card restores files, «Compare» opens the diffs. Best-effort — the turn
  // runs even when the snapshot fails — and gated by
  // `agentPanel.checkpoints.enabled`. Started here and awaited
  // right before the prompt, so it overlaps the prompt/context build instead
  // of adding its own delay. Skipped for tool-less trivial turns: nothing can
  // edit the workspace then.
  const checkpointPromise =
    !trivial.noTools &&
    getConfig().checkpoints.enabled !== false &&
    !isReadonlyPolicy(getModeById(options.agentMode).tools)
      ? (async (): Promise<void> => {
          timing.start("checkpoint");
          try {
            const manifest = await savePiCheckpoint({
              cwd: workspaceCwd(options),
              chatId,
            });
            if (manifest) {
              // `turn_diff` diffs the turn's edits against exactly this run.
              noteTurnCheckpointRunCount(chatId, manifest.runCount);
              callbacks.onStep?.({
                stepId: `checkpoint-${manifest.runCount}`,
                kind: "checkpoint",
                text: "Workspace checkpoint saved — click to restore files",
                checkpointRunCount: manifest.runCount,
              } as AgentStepEvent);
            }
          } catch {
            /* snapshot failure must not block the turn */
          } finally {
            timing.end("checkpoint");
          }
        })()
      : Promise.resolve();

  retention.setBusy(chatId, true);
  // Status text for the panel: «what are we waiting for» — without it a slow
  // first token, a hung git and a connecting MCP server look exactly the same.
  const waitLabel = (kind: TurnWaitKind, detail = ""): string =>
    turnWaitLabel(kind, resolveUiLanguage(getConfig().language), detail);

  const unsubscribe = live.session.subscribe((event: any) => {
    switch (event.type) {
      case "message_start":
        if (event.message?.role === "assistant") lastAssistantText = "";
        break;
      case "message_update": {
        if (event.message?.role !== "assistant") break;
        const full = textOfPiMessage(event.message);
        const delta = full.startsWith(lastAssistantText) ? full.slice(lastAssistantText.length) : full;
        lastAssistantText = full;
        if (delta) {
          if (!ttftMs) {
            ttftMs = Date.now() - startedAt;
            timing.end("ttft");
            callbacks.onTiming?.({ ttftMs });
            // Status: the first token is in — the model is answering, not stuck.
            callbacks.onPhase?.("thinking", waitLabel("answering"));
          }
          if (!privateStream) callbacks.onAssistantDelta?.(delta);
        }
        const reasoning = reasoningOfPiMessage(event.message);
        if (reasoning && !privateStream) callbacks.onReasoning?.(reasoning);
        break;
      }
      case "message_end": {
        if (event.message?.role !== "assistant") break;
        finalText = textOfPiMessage(event.message) || finalText;
        finalReasoning = reasoningOfPiMessage(event.message) || finalReasoning;
        if (event.message.stopReason === "error") {
          errorText = event.message.errorMessage || "Модель вернула ошибку";
        }
        // `length` = the output budget cut the reply mid-flight (reasoning
        // shares max_tokens with the answer). It is not a final answer — the
        // continue loop below resumes it instead of closing the turn. Only the
        // last message of the round counts (FR-AUT-09).
        truncatedRound = nextTruncatedRound(event.message.stopReason);
        truncatedToolRetryScheduled = false;
        const usage = event.message.usage;
        if (usage) {
          const info = piUsageToContextUsage(usage);
          // The captured request is consumed by the usage that answers it
          // (legacy runtime paired them the same way).
          const captured = pendingBreakdownRequest;
          pendingBreakdownRequest = undefined;
          callbacks.onUsage?.({
            ...info,
            ...(captured
              ? {
                  breakdown: buildPiContextBreakdown(captured, {
                    model: options.model,
                    readonlyMode: piTurnReadonlyMode(options),
                    sessionId: chatId,
                    autoCompact: getConfig().autoCompact,
                    usage: {
                      promptTokens: info.promptTokens,
                      completionTokens: info.completionTokens,
                    },
                  }),
                }
              : {}),
          });
        }
        break;
      }
      case "tool_execution_start": {
        const rawName = String(event.toolName || "tool");
        const name = PI_TO_CARD_NAME[rawName] || rawName;
        roundToolCalls += 1;
        totalToolCalls += 1;
        toolStartedAt.set(event.toolCallId, Date.now());
        callbacks.onPhase?.(phaseForTool(rawName));
        const rawArgs = (event.args ?? {}) as Record<string, unknown>;
        const argsPreview = previewText(JSON.stringify(cardArgs(rawName, rawArgs)), 400);
        toolArgsById.set(event.toolCallId, { raw: rawArgs, preview: argsPreview });
        // Structured step BEFORE its "⚙ name(args)" text twin: hosts suppress
        // the twin when a step message with identical text is already in the
        // run history (hasStepTwin) — one card per tool call, no duplicates.
        callbacks.onStep?.({
          stepId: toolStepId(event.toolCallId),
          kind: "tool",
          toolCallId: event.toolCallId,
          name,
          argsPreview,
          status: "running",
        } as AgentStepEvent);
        callbacks.onTool?.(`⚙ ${name}(${argsPreview})`);
        break;
      }
      case "tool_execution_end": {
        const rawName = String(event.toolName || "tool");
        const name = PI_TO_CARD_NAME[rawName] || rawName;
        const kept = toolArgsById.get(event.toolCallId);
        const rawArgs = kept?.raw ?? ((event.args ?? {}) as Record<string, unknown>);
        const argsPreview = kept?.preview ?? previewText(JSON.stringify(cardArgs(rawName, rawArgs)), 400);
        const resultText = toolResultText(event.result);
        const truncatedToolCall = Boolean(
          truncatedRound && event.isError && isOutputLimitToolError(resultText)
        );
        if (truncatedToolCall) {
          // Output budget ran out mid tool-call (thinking shares max_tokens).
          // Don't raise max_tokens: lower thinking for the automatic retry and
          // ask the model to re-issue the call with compact arguments. The
          // level is restored when the turn ends.
          const lowered = lowerPiThinkingLevel(thinkingLevel);
          if (lowered) {
            applyThinkingLevel(live.session, lowered);
            downgradedThinkingLevel = true;
          }
          if (!truncatedToolRetryScheduled) {
            truncatedToolRetryScheduled = true;
            const lang = resolveUiLanguage(getConfig().language);
            const draft = compactTruncatedToolArgsDraft(rawName, rawArgs);
            const nudge =
              lang === "ru"
                ? `Вызов ${rawName} не выполнен: лимит вывода исчерпан, аргументы обрезаны. Повтори его с сжатыми аргументами — тезисы без пересказа контекста и код-блоков.${draft ? `\nСжатый черновик аргументов (можно поправить и дополнить):\n${draft}` : ""}`
                : `The ${rawName} call did not run: the output limit cut its arguments. Re-issue it with compressed arguments — bullet points, no pasted context/code blocks.${draft ? `\nCompressed argument draft (you may fix and complete it):\n${draft}` : ""}`;
            try {
              void Promise.resolve(live.session.steer?.(nudge)).catch(() => undefined);
            } catch {
              /* retry still happens via Pi's error tool result */
            }
          }
        }
        const preview = truncatedToolCall
          ? resolveUiLanguage(getConfig().language) === "ru"
            ? "Лимит вывода исчерпан — повторяю вызов с краткими аргументами"
            : "Output limit reached — retrying with compact arguments"
          : previewText(resultText, 240);
        const metrics = metricsForTool(
          rawName,
          rawArgs,
          resultText,
          truncatedToolCall ? false : Boolean(event.isError)
        );
        // Spawn card: pull child identity/usage from the structured tool
        // result details so the final root tool step keeps them.
        const spawnDetails =
          rawName === TOOL_SPAWN_AGENT &&
          event.result &&
          typeof event.result === "object" &&
          (event.result as { details?: unknown }).details &&
          typeof (event.result as { details?: unknown }).details === "object"
            ? ((event.result as { details?: Record<string, unknown> }).details as Record<
                string,
                unknown
              >)
            : undefined;
        const spawnMeta = spawnDetails
          ? {
              ...(spawnDetails.agentId
                ? { agentId: String(spawnDetails.agentId) }
                : {}),
              ...(spawnDetails.name
                ? { agentName: String(spawnDetails.name) }
                : {}),
              ...(spawnDetails.role
                ? { agentRole: String(spawnDetails.role) }
                : {}),
              ...(typeof spawnDetails.depth === "number"
                ? { agentDepth: spawnDetails.depth }
                : {}),
              ...(spawnDetails.model
                ? { agentModel: String(spawnDetails.model) }
                : {}),
              ...(typeof spawnDetails.outputTokens === "number" ||
              typeof spawnDetails.durationMs === "number"
                ? {
                    agentUsage: {
                      ...(typeof spawnDetails.outputTokens === "number"
                        ? { outputTokens: spawnDetails.outputTokens }
                        : {}),
                      ...(typeof spawnDetails.durationMs === "number"
                        ? { durationMs: spawnDetails.durationMs }
                        : {}),
                    },
                  }
                : {}),
            }
          : undefined;
        callbacks.onStep?.({
          stepId: toolStepId(event.toolCallId),
          kind: "tool",
          toolCallId: event.toolCallId,
          name,
          argsPreview,
          status: truncatedToolCall ? "done" : event.isError ? "error" : "done",
          resultPreview: preview,
          ...(metrics ? { metrics } : {}),
          ...(spawnMeta || {}),
          durationMs: event.durationMs ?? Date.now() - (toolStartedAt.get(event.toolCallId) || Date.now()),
        } as AgentStepEvent);
        toolStartedAt.delete(event.toolCallId);
        toolArgsById.delete(event.toolCallId);
        callbacks.onPhase?.("thinking");
        break;
      }
      case "compaction_start": {
        compactionSeq += 1;
        callbacks.onStep?.({
          stepId: `compaction-${compactionSeq}`,
          kind: "compaction",
          text: "⚙ Compact context…",
        } as AgentStepEvent);
        break;
      }
      case "compaction_end": {
        compactionSeq += 1;
        callbacks.onStep?.({
          stepId: `compaction-${compactionSeq}`,
          kind: "compaction",
          text: event.errorMessage
            ? "⚙ Context compaction failed"
            : "⚙ Context compacted",
        } as AgentStepEvent);
        break;
      }
      default:
        break;
    }
  });

  const abortHandler = (): void => {
    void live?.session?.abort?.();
    // Killed tools never emit `tool_execution_end` — free their file locks now
    // instead of blocking every later write on those paths (bug 2026-12-22)…
    live?.releaseFileLocks?.();
    // …and drop their bookkeeping entries too (bounded memory).
    toolStartedAt.clear();
    toolArgsById.clear();
  };
  options.signal?.addEventListener("abort", abortHandler);
  callbacks.onPhase?.("running", `Pi · ${apiId}`);
  contextRotator.beginPrompt();
  // Trivial turn: declare no tools to the model for this turn only — the
  // previous loadout comes back in `finally`, so the next turn is unaffected.
  let restoreActiveTools: string[] | undefined;
  if (trivial.noTools) {
    try {
      const active = live.session.getActiveToolNames() || [];
      if (active.length) {
        restoreActiveTools = active;
        live.session.setActiveToolsByName([]);
      }
    } catch {
      restoreActiveTools = undefined;
    }
  }
  try {
    applyThinkingLevel(live.session, thinkingLevel);
    // Full turn prompt: inlined attachment files, @-mentions, IDE context
    // (active file, open tabs, git status, diagnostics) and images — the same
    // blocks `src/piTurnPrompt.ts` assembles. Trivial turns skip the IDE
    // snapshot block. Started before session creation (see above): only the
    // await lands here, so the two phases overlap instead of stacking.
    callbacks.onPhase?.("thinking", waitLabel("context"));
    const turnPrompt = await promptPromise;
    timing.end("prompt");
    timing.note("promptChars", turnPrompt.prompt.length, true);
    const turnEditedPaths = new Set<string>();
    // The checkpoint runs in parallel with the prompt build and is NOT awaited
    // here: holding it back would add its ~1 s to every first token. Write
    // tools wait for it instead (the `tool_call` hook below), so the snapshot
    // still lands before any file can change.
    // Status: a slow first token and a hang look the same without it.
    callbacks.onPhase?.(
      "thinking",
      pendingMcp.length
        ? waitLabel("mcp", pendingMcp.join(", "))
        : waitLabel("model")
    );
    await checkpointBarrier.run(checkpointPromise, () =>
      withTurnEditedPaths(turnEditedPaths, () =>
        withTodoStepEmitter(
          (step) => callbacks.onStep?.(step),
          () =>
            withInspectableImages(turnPrompt.imageDataUrls, () =>
              // ALS scope: the session's `harbor.context-breakdown` extension
              // pushes the real request of this prompt into the turn's sink.
              withContextBreakdownSink(
                (request) => {
                  pendingBreakdownRequest = request;
                },
                () =>
                  live.session.prompt(turnPrompt.prompt, {
                    images: turnPrompt.images,
                  })
              )
            )
        )
      )
    );
    // Flash-tier models often close a turn with text only («проверю…:» /
    // "I'll start by reading…") and zero tool calls, and a `length` stop cuts
    // the answer mid-sentence — Pi's loop treats both as the final answer and
    // ends. Nudge the same live session so the task actually runs instead of
    // closing on a dangling preamble (the previous runtime core did the
    // same; the detection lives on in src/toolContinue.ts).
    //
    // Everything from here through the reflection block runs AFTER the answer
    // has already streamed to the user: these are SERVICE rounds (nudge /
    // self-check / fix) and a failure inside one must never turn a finished
    // answer into a failed turn (P0, bug 2026-12-29). Each round is guarded by
    // `safeServiceRound`; the try/catch below is the last-resort guarantee for
    // the bookkeeping around them. Genuine turn errors are untouched: the
    // model's `errorText` still fails the turn below.
    const uiLang = resolveUiLanguage(getConfig().language);
    try {
      for (
        let attempt = 1;
        attempt <= MAX_TOOL_CONTINUE_ATTEMPTS;
        attempt += 1
      ) {
        if (options.signal?.aborted || errorText || trivial.noTools) {
          break;
        }
        const candidate = String(finalText || lastAssistantText || "").trim();
        // A truncated reply always resumes from the cut; a text-only round
        // continues only when its text is empty or promises tools — a round
        // that already called tools stops on its own text.
        const unfinished: UnfinishedTurnKind | null = truncatedRound
          ? "truncated"
          : roundToolCalls === 0
            ? detectUnfinishedAssistantTurn(candidate)
            : null;
        if (!unfinished) {
          break;
        }
        // The dangling preamble is intermediate, not the finale — keep it as a
        // text block so the continued stream can own the bubble.
        if (candidate) {
          roundTexts.push(candidate);
        }
        callbacks.onStep?.({
          stepId: `tool-continue-${attempt}`,
          kind: "retry",
          text:
            uiLang === "ru"
              ? `Продолжаю ход: ${
                  unfinished === "truncated"
                    ? "ответ обрезан по лимиту вывода"
                    : unfinished === "empty"
                      ? "ответ получился пустым"
                      : "обещал инструменты, но не вызвал ни одного"
                }, попытка ${attempt}/${MAX_TOOL_CONTINUE_ATTEMPTS}`
              : `Continuing turn: ${
                  unfinished === "truncated"
                    ? "reply cut off by the output limit"
                    : unfinished === "empty"
                      ? "empty reply"
                      : "announced tools but made no tool calls"
                }, attempt ${attempt}/${MAX_TOOL_CONTINUE_ATTEMPTS}`,
          attempt,
          maxAttempts: MAX_TOOL_CONTINUE_ATTEMPTS,
        } as AgentStepEvent);
        // Reset the trackers so the nudge round streams and detects cleanly.
        finalText = "";
        lastAssistantText = "";
        truncatedRound = false;
        roundToolCalls = 0;
        const nudge = await safeServiceRound(
          () =>
            withTurnEditedPaths(turnEditedPaths, () =>
              withTodoStepEmitter(
                (step) => callbacks.onStep?.(step),
                () =>
                  withContextBreakdownSink(
                    (request) => {
                      pendingBreakdownRequest = request;
                    },
                    () => live.session.prompt(toolContinueNudgePrompt(unfinished, uiLang))
                  )
              )
            ),
          {
            // The pre-round text is already a block of `roundTexts`; the
            // failed round's partial stream must not replace it.
            fallbackText: candidate,
            onCatch: (error) =>
              callbacks.onStep?.({
                stepId: `tool-continue-${attempt}`,
                kind: "retry",
                status: "error",
                text:
                  uiLang === "ru"
                    ? `Продолжение хода не удалось — ${describeError(error)}. Отдаю накопленный ответ`
                    : `Continuing the turn failed — ${describeError(error)}. Keeping the accumulated answer`,
                attempt,
                maxAttempts: MAX_TOOL_CONTINUE_ATTEMPTS,
              } as AgentStepEvent),
          }
        );
        if (!nudge.ok) {
          // The service round failed (network / abort / Pi internals): stop
          // nudging and finalize below with the text accumulated so far.
          finalText = "";
          lastAssistantText = "";
          break;
        }
      }
    } catch (error) {
      // Last-resort guard: nothing in the service-round bookkeeping may lose
      // the finished answer either.
      callbacks.onStep?.({
        stepId: `tool-continue-fallback-${Date.now()}`,
        kind: "retry",
        status: "error",
        text:
          uiLang === "ru"
            ? `Служебный раунд не удался — ${describeError(error)}. Отдаю накопленный ответ`
            : `A service round failed — ${describeError(error)}. Keeping the accumulated answer`,
      } as AgentStepEvent);
      finalText = "";
      lastAssistantText = "";
    }
    roundTexts.push(String(finalText || lastAssistantText || "").trim());
    // Explicit reflection (packages/harbor-core/src/reflection.ts): one
    // self-check round on the SAME live session before the answer is called
    // finished. Root Agent turns only — never sub-agents, never read-only
    // modes, never a turn that changed nothing (see `shouldReflect`). The
    // critique reply is parsed into a verdict and never shown to the user; only
    // a corrective round's text becomes part of the answer.
    //
    // Both rounds are SERVICE rounds (guarded, like the tool-continue nudge
    // above): an exception inside them fails open to the already finished
    // answer — verdict «ok», no corrective round — exactly like
    // `parseReflectionVerdict` fails open on a broken critique
    // (src/runtime/piServiceRounds.ts, tests/piTurnServiceRounds.test.js).
    const reflectionInput: ReflectionInput = {
      userText: options.userText,
      assistantText: String(finalText || lastAssistantText || "").trim(),
      editedPaths: [...turnEditedPaths],
      toolCallCount: totalToolCalls,
      mode: options.agentMode,
      readonly: piTurnReadonlyMode(options),
      aborted: Boolean(options.signal?.aborted || errorText),
    };
    const errorBeforeReflection = errorText;
    const answerReasoning = finalReasoning;
    try {
      if (
        !options.subagentId &&
        getConfig().reflection?.enabled !== false &&
        shouldReflect(reflectionInput)
      ) {
        const reflectStepId = `reflection-${Date.now()}`;
        // One extra model round on the live session — the same plumbing the
        // tool-continue nudge uses, so steps and usage stay consistent. Its
        // stream is private: deltas and reasoning are muted, so the strict-JSON
        // verdict (and the corrective nudge round) can never leak into the
        // user-visible chat. The answer bubble is NOT cleared: it keeps the
        // already streamed text (and its typewriter) while the check runs; the
        // authoritative `onAssistant` finale replaces it only if it changed.
        const reflectionRound = async (prompt: string): Promise<void> => {
          finalText = "";
          lastAssistantText = "";
          truncatedRound = false;
          roundToolCalls = 0;
          privateStream = true;
          try {
            await withTurnEditedPaths(turnEditedPaths, () =>
              withTodoStepEmitter(
                (step) => callbacks.onStep?.(step),
                () =>
                  withContextBreakdownSink(
                    (request) => {
                      pendingBreakdownRequest = request;
                    },
                    () => live.session.prompt(prompt)
                  )
              )
            );
          } finally {
            privateStream = false;
          }
        };
        await runGuardedReflection({
          stepId: reflectStepId,
          lang: uiLang,
          input: reflectionInput,
          runRound: reflectionRound,
          currentRoundText: () => String(finalText || lastAssistantText || ""),
          roundTexts,
          onStep: (event) => callbacks.onStep?.(event),
          // Durable project facts the check surfaced (pitfalls / commands /
          // conventions) → the same project memory `remember` writes, so later
          // chats start with them.
          onLearning: (learning) =>
            addProjectMemoryFact(resolveHarborProjectRoot(), learning, "fact"),
        });
      }
    } catch (error) {
      // Last-resort guard: nothing in the self-check bookkeeping may turn the
      // finished answer into a failed turn either.
      callbacks.onStep?.({
        stepId: `reflection-fallback-${Date.now()}`,
        kind: "reflection",
        status: "error",
        text:
          uiLang === "ru"
            ? `Самопроверка не удалась — ${describeError(error)}. Отдаю накопленный ответ`
            : `Self-check failed — ${describeError(error)}. Keeping the accumulated answer`,
      });
    } finally {
      // Reasoning of the private rounds is not the answer's reasoning: keep
      // the pre-reflection one so the critique doesn't show up as «Thinking».
      finalReasoning = answerReasoning;
      // A failure inside the reflection rounds must not turn an already
      // finished answer into a failed turn.
      if (!errorBeforeReflection && errorText) {
        errorText = "";
      }
    }
  } finally {
    // The snapshot finished during the turn in the normal case; this catch-up
    // await only matters for fast read-only turns (and never rejects).
    await checkpointPromise;
    contextRotator.endPrompt();
    if (restoreActiveTools) {
      try {
        live.session.setActiveToolsByName(restoreActiveTools);
      } catch {
        /* tools stay as they are */
      }
    }
    if (downgradedThinkingLevel) {
      applyThinkingLevel(live.session, thinkingLevel);
      downgradedThinkingLevel = false;
    }
    retention.setBusy(chatId, false);
    schedulePiChatIdleEvict(chatId);
    options.signal?.removeEventListener("abort", abortHandler);
    unsubscribe();
    // Tools killed together with the turn never emit `tool_execution_end` —
    // their bookkeeping entries are gone with the maps, but clear them anyway
    // so a long turn stays bounded (bug 2026-12-29).
    toolStartedAt.clear();
    toolArgsById.clear();
    timing.end("send");
    logTurnTiming(options.chatId || "", timing);
    // Plugin hooks `turnEnd` — fire-and-forget: a slow hook must not hold
    // the feed (turnEnd hooks may run commands with their own timeout).
    void runPluginTurnEnd(workspaceCwd(options), pluginNotify);
  }

  if (errorText) {
    throw new Error(errorText);
  }

  // Every continued round becomes a text block of the final answer, so the
  // bubble and the history keep the preamble plus what the nudge produced.
  // This runs even when a service round failed — with the pre-round text then
  // (P0: a nudge/self-check failure must never lose the finished answer).
  return finalizeAssistantAnswer({
    roundTexts,
    reasoning: finalReasoning,
    history: options.history,
    userText: options.userText,
    onAssistant: (text, meta) => callbacks.onAssistant(text, meta),
  });
}

/**
 * Live-session retention: LRU cap + idle-evict of live Pi sessions. The policy
 * lives in src/runtime/piSessionRetention.ts (unit-tested there); host
 * chat-lifecycle signals arrive through the host facade
 * (`retainChatSession` & co in src/runtime/chatSessions.ts forward here).
 */
export { PI_MAX_LIVE_SESSIONS } from "./piSessionRetention";

const retention = new PiSessionRetention<LiveSession>({
  sessions,
  dispose: (chatId) => disposePiChatSession(chatId),
  idleEvictMs: () => {
    const minutes = getConfig().sessions?.idleEvictMinutes;
    return Number.isFinite(minutes) && Number(minutes) > 0
      ? Number(minutes) * 60_000
      : PI_DEFAULT_SESSION_IDLE_EVICT_MS;
  },
});

/** Keep the live session (chat is viewed or about to run). */
export function retainPiChatSession(chatId: string | undefined): void {
  retention.retain(chatId);
}

/** Drop the live session after idle unless the chat is retained again. */
export function schedulePiChatIdleEvict(
  chatId: string | undefined,
  delayMs?: number
): void {
  retention.scheduleIdleEvict(chatId, delayMs);
}

/** User left `previousChatId` for `nextChatId` (policy: piSessionRetention). */
export function onPiActiveChatChanged(input: {
  previousChatId?: string;
  nextChatId?: string;
  previousStillRunning?: boolean;
}): void {
  retention.onActiveChatChanged(input);
}

/** LRU cap on the live pool (policy: piSessionRetention). */
export function enforcePiSessionCap(protectedChatId: string): void {
  retention.enforceCap(protectedChatId);
}

/** Drop a chat's live Pi session (eviction / new chat / dispose). */
export function disposePiChatSession(chatId: string | undefined): void {
  if (!chatId) return;
  // Chat discard / delete / idle-evict: cancel every spawned child first.
  subagentCoordinator.abortAll(chatId);
  subagentCoordinator.clearBoard(chatId);
  retention.noteDisposed(chatId);
  // Release the registered tool-loadout state — it lives in a module-level
  // map keyed by the same chat id (see createLiveSession).
  disposeSessionToolLoadout(chatId);
  const live = sessions.get(chatId);
  sessions.delete(chatId);
  // A disposed session's in-flight tools are gone for good — release their
  // file locks here too (same bug 2026-12-22 guarantee as on abort).
  try {
    live?.releaseFileLocks?.();
  } catch {
    /* ignore */
  }
  try {
    void live?.session?.dispose?.();
  } catch {
    /* ignore */
  }
}
/** Drop every live Pi session (chat list reset / workspace switch). */
export function disposeAllPiChatSessions(): void {
  for (const chatId of [...sessions.keys()]) disposePiChatSession(chatId);
}

/** Release every Pi session and loopback proxy (extension deactivate). */
export async function disposePiRuntime(): Promise<void> {
  await releaseContext();
}
