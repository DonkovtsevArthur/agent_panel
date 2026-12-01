/**
 * Pi adapter (first slice): a Harbor turn executed by @earendil-works/pi-coding-agent
 * instead of the Cline core.
 *
 * Scope of this slice: streaming text, read-only tools with tool cards, Stop,
 * usage/timing, live session per chat. Edits, shell, approvals, skills,
 * checkpoints and MCP servers are the next stages (see
 * docs/pi-runtime-migration.md §5, stages 3–5) — they are intentionally off.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import {
  getConfig,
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
  harborSubagentsRulesForLanguage,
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
  isGennadiyProvider,
  readGennadiyAccessTokenAllowExpired,
  readGennadiyRefreshToken,
  resolveGennadiyApiKey,
  writeGennadiyKeycloakEntry,
} from "../gennadiyAuth";
import { refreshKeycloakToken } from "../keycloakDeviceAuth";
import { GENNADIY_KEYCLOAK_REALM, GENNADIY_KEYCLOAK_URL } from "../buildFlags.generated";
import { refreshGennadiyAccessToken } from "../gennadiyTokenRefresh";
import { previewText, toolStepId } from "../agentSteps";
import type { AgentStepEvent } from "../agentSteps";
import type { AgentTurnOptions } from "./agentRuntime";
import type { ChatMessage } from "../openaiTypes";
import { startProviderProxy, type ProviderProxy } from "./piGatewayProxy";
import { toPiThinkingLevel } from "../reasoningEffort";
import { PiSessionRetention } from "./piSessionRetention";
import {
  PI_COMPACTION_KEEP_RECENT_TOKENS,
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
import { VERIFY_EDITS_TOOL, withTurnEditedPaths } from "../verifyEditsTool";
import { withInspectableImages } from "../inspectImagesContext";
import { withTodoStepEmitter } from "../todoStepContext";
import { buildPiTurnPrompt } from "../piTurnPrompt";
import { getMcpManager } from "../mcpBundle";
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
  notePresentTools,
  toolsActivateInputSchema,
  type ToolLoadoutState,
} from "../toolLoadout";
import { TurnTiming } from "../turnTiming";
import { logTurnRequestParams, logTurnTiming } from "../turnTimingLog";

/** Read-only Pi tools available in this slice. */
// `find` is omitted: Pi's find tool shells out to `fd`, which is not present on
// stock macOS/Windows — the card would always end red. `grep` covers content
// search and `ls` covers directory listing.
const READ_ONLY_TOOLS = ["read", "grep", "ls"];
const AGENT_TOOLS = ["read", "grep", "ls", "edit", "write", "bash"];
/** Sub-agent tool name (parity with Cline's `spawn_agent`). */
const TOOL_SPAWN_AGENT = "spawn_agent";

let piModule: unknown;
/** Native dynamic import: TS would downlevel `import()` to require() in CJS. */
const importEsm = new Function("s", "return import(s)") as (specifier: string) => Promise<any>;

const proxies = new Map<string, ProviderProxy>();
const sessions = new Map<string, LiveSession>();

interface PiContext {
  pi: any;
  runtime: any;
  agentDir: string;
  modelsPath: string;
}

interface LiveSession {
  session: any;
  fingerprint: string;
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
 * Thrown only when Pi cannot be loaded at all (chunk missing / import failed).
 * The runtime seam treats it as "fall back to Cline silently" — see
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
  if (entry) {
    return { available: true, entry };
  }
  return {
    available: false,
    reason: `Pi chunk not found (looked in ${piChunkCandidates().join(", ")})`,
  };
}

async function loadPi(): Promise<any> {
  if (!piModule) {
    const status = piRuntimeStatus();
    if (!status.available || !status.entry) {
      throw new PiRuntimeUnavailableError(
        "Pi runtime не собран: " +
          (status.reason || "out/pi/pi.mjs отсутствует") +
          ". Выполните `npm run compile` (шаг bundle-pi) и перезагрузите окно."
      );
    }
    try {
      piModule = await importEsm(pathToFileURL(status.entry).href);
    } catch (error) {
      throw new PiRuntimeUnavailableError(
        `Pi runtime не загрузился (${status.entry}): ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }
  return piModule as any;
}


/** `azp` of an already-issued token — the client the refresh token belongs to. */
function tokenClientId(token: string): string {
  try {
    const payload = String(token || "").split(".")[1];
    if (!payload) return "";
    const json = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return String(json.azp || json.client_id || "");
  } catch {
    return "";
  }
}

/**
 * Fallback refresh for sessions created by the `gennadiy` CLI (`gennadiy-sf`):
 * Harbor's own refresh uses its device-flow client (`gennadiy-df`) and Keycloak
 * rejects a refresh token issued to another client. Retry with the token's azp.
 */
async function refreshWithStoredClient(): Promise<string> {
  const refresh = readGennadiyRefreshToken();
  const clientId = tokenClientId(readGennadiyAccessTokenAllowExpired());
  if (!refresh || !clientId) return "";
  try {
    const tokens = await refreshKeycloakToken(refresh, {
      url: GENNADIY_KEYCLOAK_URL,
      realm: GENNADIY_KEYCLOAK_REALM,
      clientId,
    });
    writeGennadiyKeycloakEntry({
      access: tokens.access,
      refresh: tokens.refresh,
      expires: tokens.expires,
    });
    return tokens.access;
  } catch {
    return "";
  }
}
function keyResolver(provider: AgentProvider): (force: boolean) => Promise<string> {
  return async (force: boolean): Promise<string> => {
    if (isGennadiyProvider(provider)) {
      const live = force ? "" : resolveGennadiyApiKey(provider.apiKey);
      if (live) return live;
      const refreshed = await refreshGennadiyAccessToken({ force: true });
      if (refreshed) return refreshed;
      return refreshWithStoredClient();
    }
    return String(provider.apiKey || "");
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

export function modelsForProvider(provider: AgentProvider, models: AgentModel[], fallbackContext: number): any[] {
  return models
    .filter((model) => (model.providerId || "") === provider.id)
    .map((model) => {
      const supportsReasoning = resolveModelSupportsReasoningEffort(model);
      const levels = resolveModelReasoningEffortLevels(model.id) || [];
      return {
        id: resolveApiModelId(model.id),
        name: model.label || model.id,
        contextWindow: model.contextWindow && model.contextWindow > 0 ? model.contextWindow : fallbackContext,
        maxTokens: model.maxOutputTokens && model.maxOutputTokens > 0 ? model.maxOutputTokens : 8192,
        // Pi drops every reasoning parameter unless the model declares it, and
        // `off` must reach the wire as `reasoning_effort: "none"` — the same
        // thing `reasoningOffRequestOptions` does on the Cline path.
        reasoning: supportsReasoning,
        ...(supportsReasoning && levels.includes("none")
          ? { thinkingLevelMap: { off: "none" } }
          : {}),
      };
    });
}

/**
 * Pi provider `compat` for prompt caching. Pi only emits Anthropic-style
 * `cache_control` markers on the OpenAI-compatible wire when the provider
 * declares `cacheControlFormat: "anthropic"`; the native `anthropic-messages`
 * transport already marks the system prompt, the last tool and the last
 * message on its own. Markerless is the safe default: strict OpenAI upstreams
 * reject the field with 400, so this follows the same opt-in flag as the Cline
 * runtime (`agentPanel.promptCache.enabled` / per-provider `promptCache`).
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
 * toggle would only take effect after a window reload — the Cline runtime gets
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
  promptCache?: { enabled?: boolean };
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

let contextPromise: Promise<PiContext> | undefined;
let contextFingerprint = "";
/** Turns currently streaming on the live context — never rebuild under them. */
let activePrompts = 0;

/** Drop live sessions and loopback proxies, keeping the module reusable. */
async function releaseContext(): Promise<void> {
  for (const chatId of [...sessions.keys()]) disposePiChatSession(chatId);
  for (const proxy of proxies.values()) {
    try {
      await proxy.close();
    } catch {
      /* ignore */
    }
  }
  proxies.clear();
  contextPromise = undefined;
  contextFingerprint = "";
}

async function ensureContext(): Promise<PiContext> {
  const fingerprint = piContextFingerprint(getConfig());
  if (contextPromise && contextFingerprint !== fingerprint && activePrompts === 0) {
    await releaseContext();
  }
  if (!contextPromise) {
    contextFingerprint = fingerprint;
    contextPromise = createContext();
  }
  try {
    return await contextPromise;
  } catch (error) {
    contextPromise = undefined;
    contextFingerprint = "";
    throw error;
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
  const agentDir = path.join(os.homedir(), ".harbor", "pi-agent");
  fs.mkdirSync(agentDir, { recursive: true });

  const providers: Record<string, unknown> = {};
  for (const provider of cfg.providers) {
    if (!provider.baseUrl) continue;
    let proxy = proxies.get(provider.id);
    if (!proxy) {
      proxy = await startProviderProxy({
        targetBase: provider.baseUrl,
        getKey: keyResolver(provider),
      });
      proxies.set(provider.id, proxy);
    }
    const models = modelsForProvider(provider, cfg.models, cfg.defaultContextWindow);
    if (!models.length) continue;
    const protocol = provider.protocol === "anthropic" ? "anthropic-messages" : "openai-completions";
    const cacheCompat = piPromptCacheCompat(provider.protocol, resolveProviderPromptCache(provider.id));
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

/** Harbor history → Pi messages; minimal shapes, seeded best-effort. */
function toPiMessage(
  message: ChatMessage,
  providerId: string,
  apiId: string
): unknown | undefined {
  const text =
    typeof message.content === "string"
      ? message.content
      : Array.isArray(message.content)
        ? message.content
            .map((part) => (part && (part as any).type === "text" ? String((part as any).text || "") : ""))
            .join("")
        : "";
  if (!text.trim()) return undefined;
  if (message.role === "user") {
    return { role: "user", content: text, timestamp: Date.now() };
  }
  if (message.role === "assistant") {
    return {
      role: "assistant",
      content: [{ type: "text", text }],
      api: "openai-completions",
      provider: providerId,
      model: apiId,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: Date.now(),
    };
  }
  return undefined;
}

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
 * tool list, or a native Atlassian server whose tool list is static
 * (`McpManager.serversWithStaticTools`). Filtering strictly by
 * `state === "connected"` used to hide Jira / Confluence for the whole turn —
 * a native server only connects on the first tool call, so its tools never
 * reached Pi at all.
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
              capabilities: { tools: { listChanged: false } },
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
 * Harbor settings that Cline receives through its rules slot: custom system
 * prompt, product/model identity, reasoning language, mode prompt, skills.
 * Pi's own base prompt (tool protocol) stays intact — this is appended to it.
 */
function buildPiAppendPrompt(options: AgentTurnOptions, readonlyMode: boolean): string[] {
  const config = getConfig();
  const lang = resolveUiLanguage(config.language);
  const modeDef = getModeById(options.agentMode);
  const harborModeId = String(options.agentMode || "agent").toLowerCase();
  const custom = String(config.systemPrompt || "").trim();
  const enableSpawnAgent = config.subagents?.enabled !== false;
  const enableTodoTool = harborModeId !== "ask";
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
    // After writes: collect IDE diagnostics before claiming done (Agent only).
    verifyRulesEnabled ? harborVerifyRulesForLanguage(lang) : "",
    // Finale needs path:line + real verify evidence — no fake «готово».
    verifyRulesEnabled ? harborEvidenceRulesForLanguage(lang) : "",
    // Composer TDD toggle: red-green-refactor before any behavior change.
    tddRulesEnabled ? harborTddModeRulesForLanguage(lang) : "",
    // When Parallel agents is on: rules nudge to actually use spawn_agent.
    enableSpawnAgent ? harborSubagentsRulesForLanguage(lang) : "",
    // update_todo plan card — Agent/Plan only (see enableTodoTool).
    enableTodoTool ? harborTodoRulesForLanguage(lang, harborModeId) : "",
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
  ];
  return parts.map((part) => String(part || "").trim()).filter(Boolean);
}
/**
 * Per-session fingerprint: provider / model / mode + the tool loadout setting
 * (toggling it must recreate the session — the declared set comes from it).
 * Runtime activation never lands here on purpose: it must not reset the chat.
 */
function piSessionFingerprint(
  providerId: string,
  apiId: string,
  agentMode: string | undefined,
  loadoutEnabled: boolean
): string {
  return [
    providerId,
    apiId,
    agentMode || "agent",
    `loadout:${loadoutFingerprint(loadoutEnabled)}`,
  ].join("|");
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
    ): Promise<{ output: string }> => {
      const input = (params || {}) as { names?: unknown; list?: unknown };
      if (input.list === true) {
        return { output: describeLoadoutCatalog(state) };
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
      return { output: describeActivation(result) };
    },
  };
}

/**
 * `spawn_agent` for Pi: run one nested Pi session on the same model and return
 * its final answer as the tool result. The child inherits the parent's mode
 * (Plan/Ask → read-only tools) and the connected MCP servers, and stays one
 * level deep — it cannot spawn further agents.
 */
export function createPiSpawnAgentTool(
  ctx: PiContext,
  options: AgentTurnOptions,
  providerId: string,
  apiId: string,
  model: any,
  policy: { readonlyMode: boolean; spawnDepth: number }
): any {
  return {
    name: TOOL_SPAWN_AGENT,
    description:
      "Delegate a self-contained sub-task to a sub-agent on the same model and " +
      "get its final answer back. The sub-agent inherits this mode's tool policy" +
      (policy.readonlyMode
        ? " (read-only: no edits, shell or writes)"
        : " (file edits and shell, under the same Harbor approvals)") +
      " and the connected MCP tools. One level deep: sub-agents cannot spawn more." +
      " Describe the goal, the context it needs and what to report back.",
    parameters: {
      type: "object",
      properties: {
        task: {
          type: "string",
          description: "Self-contained sub-task for the sub-agent.",
        },
      },
      required: ["task"],
    },
    execute: async (
      _toolCallId: string,
      params: unknown,
      signal?: AbortSignal
    ): Promise<{ output: string }> => {
      const task = String((params as { task?: unknown })?.task || "").trim();
      if (!task) {
        return {
          output: "spawn_agent: не передано описание задачи (поле `task`).",
        };
      }
      const childOptions: AgentTurnOptions = {
        ...options,
        history: [],
        userText: task,
        attachments: undefined,
      };
      const child = await createLiveSession(
        ctx,
        childOptions,
        providerId,
        apiId,
        model,
        policy.spawnDepth + 1
      );
      let text = "";
      const off = child.session.subscribe((event: any) => {
        if (
          event.type === "message_update" &&
          event.message?.role === "assistant"
        ) {
          text = textOfPiMessage(event.message) || text;
        }
      });
      const onAbort = () => {
        void child.session.abort?.();
      };
      signal?.addEventListener("abort", onAbort);
      try {
      applyThinkingLevel(
        child.session,
        toPiThinkingLevel(
          resolveReasoningEffortForRun(options.model, options.reasoningEffort)
        )
      );
        await child.session.prompt(task);
      } finally {
        signal?.removeEventListener("abort", onAbort);
        try {
          off?.();
        } catch {
          /* ignore */
        }
        try {
          await child.session.dispose?.();
        } catch {
          /* ignore */
        }
      }
      return { output: text || "(sub-agent returned no text)" };
    },
  };
}

async function createLiveSession(
  ctx: PiContext,
  options: AgentTurnOptions,
  providerId: string,
  apiId: string,
  model: any,
  spawnDepth = 0
): Promise<LiveSession> {
  const cwd = options.storageUri?.fsPath || process.cwd();
  const sessionManager = ctx.pi.SessionManager.inMemory(cwd);
  for (const message of options.history) {
    const piMessage = toPiMessage(message, providerId, apiId);
    if (!piMessage) continue;
    try {
      sessionManager.appendMessage(piMessage);
    } catch {
      // Shape mismatch on an old message: skip it, the turn still runs.
    }
  }
  const mcpServers = harborMcpServers();
  const config = getConfig();
  const modeDef = getModeById(options.agentMode);
  const readonlyMode = isReadonlyPolicy(modeDef.tools);
  // Tool loadout (agentPanel.tools.onDemand): optional registry tools (find /
  // powershell) are registered but stay undeclared until `tools_activate` turns
  // them on — the catalog rides in the meta tool's description.
  const loadoutEnabled = config.tools.onDemand !== false;
  // Sub-agents (parity with Cline's spawn_agent): one level deep — a child
  // session never spawns grandchildren.
  const spawnAgentEnabled =
    spawnDepth === 0 && config.subagents?.enabled !== false;
  const loadoutState = loadoutEnabled
    ? createToolLoadoutState("pi", process.platform, {
        readonly: readonlyMode,
        exclude: spawnAgentEnabled ? undefined : [TOOL_SPAWN_AGENT],
      })
    : undefined;
  const loadoutOptionalNames = loadoutState
    ? loadoutState.optional.map((tool) => tool.name)
    : [];
  const coreToolNames = readonlyMode ? READ_ONLY_TOOLS : AGENT_TOOLS;
  // Harbor extra tools (parity with Cline `extraTools`): plan card, verify
  // edits, http_request, project memory, code intelligence, vision inspect.
  // Implementations are registered below — here only the names join the list.
  const harborModeId = String(options.agentMode || "agent").toLowerCase();
  const enableTodoTool = harborModeId !== "ask";
  const enableVerifyEdits =
    harborModeId !== "ask" && harborModeId !== "plan" && !readonlyMode;
  const extraTools = harborPiExtraTools({
    cwd,
    memoryRoot: () => cwd,
    allowedHosts: config.http?.allowedHosts,
    allowRenameSymbol: !readonlyMode,
    enableTodo: enableTodoTool,
    plannerModelId: options.model,
  });
  const extraToolNames = extraTools
    .map((tool) => String((tool as { name?: string })?.name || ""))
    .filter(Boolean)
    .filter((name) => !readonlyMode || !isWriteToolName(name));
  const toolNames = [
    ...coreToolNames,
    ASK_QUESTION_TOOL,
    ...(enableTodoTool ? [TODO_TOOL] : []),
    ...(enableVerifyEdits ? [VERIFY_EDITS_TOOL] : []),
    ...(loadoutEnabled
      ? [...loadoutOptionalNames, TOOL_ACTIVATE_TOOL]
      : [...extraToolNames, FETCH_WEB_CONTENT_TOOL]),
    ...(spawnAgentEnabled && !loadoutOptionalNames.includes(TOOL_SPAWN_AGENT)
      ? [TOOL_SPAWN_AGENT]
      : []),
    "mcp__*",
  ];
  if (loadoutState) {
    notePresentTools(loadoutState, [
      ...coreToolNames,
      ...loadoutOptionalNames,
      ...extraToolNames,
      ...(enableTodoTool ? [TODO_TOOL] : []),
      ...(enableVerifyEdits ? [VERIFY_EDITS_TOOL] : []),
      ASK_QUESTION_TOOL,
      FETCH_WEB_CONTENT_TOOL,
      TOOL_ACTIVATE_TOOL,
      ...(spawnAgentEnabled ? [TOOL_SPAWN_AGENT] : []),
    ]);
  }
  const skillDirs =
    config.skills && config.skills.enabled !== false ? resolveSkillDirectories(cwd, config.skills) : [];
  const resourceLoader = new ctx.pi.DefaultResourceLoader({
      cwd,
      agentDir: ctx.agentDir,
      extensionFactories: [
        {
          name: "harbor-approvals",
          hidden: true,
          replaceable: true,
          factory: (pi: any) => {
            pi.on("tool_call", async (event: any) => {
              const toolName = String(event?.toolName || "tool");
              // Plan / Ask (read-only policy): write and shell tools never run.
              const roReason = readonlyMode
                ? piReadonlyBlockReason(toolName, resolveUiLanguage(getConfig().language))
                : undefined;
              if (roReason) {
                return { block: true, reason: roReason };
              }
              // Harbor git policy first: blocked commands never reach approval
              // (same order as Cline's `beforeTool` guard).
              const gitReason = harborBlockedToolCallReason(toolName, event?.input);
              if (gitReason) {
                return { block: true, reason: gitReason };
              }
              const decision = await requestHarborToolApproval({
                toolName,
                input: event?.input,
              });
              if (!decision.approved) {
                return { block: true, reason: "Отклонено пользователем в Harbor Agents (approvals)" };
              }
              return undefined;
            });
          },
        },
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
                  startupWaitMs: 5000,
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
      appendSystemPrompt: buildPiAppendPrompt(options, readonlyMode),
    });
    await resourceLoader.reload();

  const loadoutSessionRef: { session?: any } = {};
  const customTools: any[] = [
    ...extraTools,
    createAskQuestionTool(createPiTool),
    createFetchWebContentTool(createPiTool),
  ];
  if (loadoutState) {
    customTools.push(createPiActivateTool(loadoutState, loadoutSessionRef));
  }
  if (spawnAgentEnabled) {
    customTools.push(
      createPiSpawnAgentTool(ctx, options, providerId, apiId, model, {
        readonlyMode,
        spawnDepth,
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
      loadoutEnabled
    ),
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

/** Reshape Pi arguments into the Cline shapes the timeline labels read. */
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

export async function runPiAgentTurn(options: AgentTurnOptions): Promise<ChatMessage[]> {
  // Git policy state for this turn (read by the `tool_call` guard) — the same
  // three values the Cline path sets in `runClineAgentTurn`.
  setHarborGitGuardUserText(options.userText || "");
  setHarborGitGuardChatUserTexts(
    (options.priorUiMessages || [])
      .filter((m) => m?.role === "user")
      .map((m) => String(m.text || ""))
  );
  setHarborGitGuardAllowShellGit(isToolGroupAutoApproved("commands"));
  // Same phase breakdown the Cline path logs to «Harbor Agent Timing».
  const timing = new TurnTiming();
  timing.start("context");
  const ctx = await ensureContext();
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
  // UI «уровень интеллекта» → Pi thinking level. Cline gets the same value as
  // `reasoningEffort`; Pi clamps it to what the model supports.
  const thinkingLevel = toPiThinkingLevel(
    resolveReasoningEffortForRun(options.model, options.reasoningEffort)
  );
  const fingerprint = piSessionFingerprint(
    providerId,
    apiId,
    options.agentMode,
    getConfig().tools.onDemand !== false
  );
  let live = sessions.get(chatId);
  const reusedSession = Boolean(
    live && live.fingerprint === fingerprint && !options.resetSession
  );
  if (!live || live.fingerprint !== fingerprint || options.resetSession) {
    timing.start("session");
    try {
      await live?.session?.dispose?.();
    } catch {
      /* ignore */
    }
    live = await createLiveSession(ctx, options, providerId, apiId, model);
    sessions.set(chatId, live);
    enforcePiSessionCap(chatId);
    timing.end("session");
    timing.note("newSession", 1);
  }

  const callbacks = options.callbacks;
  const startedAt = Date.now();
  let lastAssistantText = "";
  let finalText = "";
  let finalReasoning = "";
  let errorText = "";
  let ttftMs = 0;
  const toolStartedAt = new Map<string, number>();
  // tool_execution_end carries no args: keep them from the start event.
  const toolArgsById = new Map<string, { raw: Record<string, unknown>; preview: string }>();
  let compactionSeq = 0;

  // Workspace checkpoint before the run (parity with Cline's git checkpoint):
  // the card restores files, «Compare» opens the diffs. Best-effort — the turn
  // runs even when the snapshot fails.
  if (!isReadonlyPolicy(getModeById(options.agentMode).tools)) {
    try {
      const manifest = await savePiCheckpoint({
        cwd: options.storageUri?.fsPath || process.cwd(),
        chatId,
      });
      if (manifest) {
        callbacks.onStep?.({
          stepId: `checkpoint-${manifest.runCount}`,
          kind: "checkpoint",
          text: "Workspace checkpoint saved — click to restore files",
          checkpointRunCount: manifest.runCount,
        } as AgentStepEvent);
      }
    } catch {
      /* snapshot failure must not block the turn */
    }
  }

  retention.setBusy(chatId, true);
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
          }
          callbacks.onAssistantDelta?.(delta);
        }
        const reasoning = reasoningOfPiMessage(event.message);
        if (reasoning) callbacks.onReasoning?.(reasoning);
        break;
      }
      case "message_end": {
        if (event.message?.role !== "assistant") break;
        finalText = textOfPiMessage(event.message) || finalText;
        finalReasoning = reasoningOfPiMessage(event.message) || finalReasoning;
        if (event.message.stopReason === "error") {
          errorText = event.message.errorMessage || "Модель вернула ошибку";
        }
        const usage = event.message.usage;
        if (usage) {
          callbacks.onUsage?.(piUsageToContextUsage(usage));
        }
        break;
      }
      case "tool_execution_start": {
        const rawName = String(event.toolName || "tool");
        const name = PI_TO_CARD_NAME[rawName] || rawName;
        toolStartedAt.set(event.toolCallId, Date.now());
        callbacks.onPhase?.(phaseForTool(rawName));
        const rawArgs = (event.args ?? {}) as Record<string, unknown>;
        const argsPreview = previewText(JSON.stringify(cardArgs(rawName, rawArgs)), 400);
        toolArgsById.set(event.toolCallId, { raw: rawArgs, preview: argsPreview });
        callbacks.onTool?.(`⚙ ${name}(${argsPreview})`);
        callbacks.onStep?.({
          stepId: toolStepId(event.toolCallId),
          kind: "tool",
          toolCallId: event.toolCallId,
          name,
          argsPreview,
          status: "running",
        } as AgentStepEvent);
        break;
      }
      case "tool_execution_end": {
        const rawName = String(event.toolName || "tool");
        const name = PI_TO_CARD_NAME[rawName] || rawName;
        const kept = toolArgsById.get(event.toolCallId);
        const rawArgs = kept?.raw ?? ((event.args ?? {}) as Record<string, unknown>);
        const argsPreview = kept?.preview ?? previewText(JSON.stringify(cardArgs(rawName, rawArgs)), 400);
        const resultText = toolResultText(event.result);
        const preview = previewText(resultText, 240);
        const metrics = metricsForTool(rawName, rawArgs, resultText, Boolean(event.isError));
        callbacks.onStep?.({
          stepId: toolStepId(event.toolCallId),
          kind: "tool",
          toolCallId: event.toolCallId,
          name,
          argsPreview,
          status: event.isError ? "error" : "done",
          resultPreview: preview,
          ...(metrics ? { metrics } : {}),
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
  };
  options.signal?.addEventListener("abort", abortHandler);
  callbacks.onPhase?.("cline", `Pi · ${apiId}`);
  activePrompts += 1;
  try {
    applyThinkingLevel(live.session, thinkingLevel);
    // Full turn prompt: inlined attachment files, @-mentions, IDE context
    // (active file, open tabs, git status, diagnostics) and images — the same
    // blocks the Cline path assembles (src/piTurnPrompt.ts).
    const turnPrompt = await buildPiTurnPrompt({
      userText: options.userText,
      attachments: options.attachments,
      history: options.history,
      storageUri: options.storageUri,
      model: options.model,
      chatId,
      agentMode: options.agentMode,
      lastAgentEditedPaths: options.lastAgentEditedPaths,
      reusedSession,
      signal: options.signal,
      onStep: (event) => callbacks.onStep?.(event),
    });
    const turnEditedPaths = new Set<string>();
    await withTurnEditedPaths(turnEditedPaths, () =>
      withTodoStepEmitter(
        (step) => callbacks.onStep?.(step),
        () =>
          withInspectableImages(turnPrompt.imageDataUrls, () =>
            live.session.prompt(turnPrompt.prompt, {
              images: turnPrompt.images,
            })
          )
      )
    );
  } finally {
    activePrompts -= 1;
    retention.setBusy(chatId, false);
    schedulePiChatIdleEvict(chatId);
    options.signal?.removeEventListener("abort", abortHandler);
    unsubscribe();
    timing.end("send");
    logTurnTiming(options.chatId || "", timing);
  }

  if (errorText) {
    throw new Error(errorText);
  }

  const assistantText = finalText || lastAssistantText;
  callbacks.onAssistant(assistantText, finalReasoning ? { reasoning: finalReasoning } : undefined);

  const nextHistory: ChatMessage[] = [
    ...options.history,
    { role: "user", content: options.userText },
    {
      role: "assistant",
      content: assistantText,
      ...(finalReasoning ? { reasoning_content: finalReasoning } : {}),
    },
  ];
  return nextHistory;
}

/**
 * Live-session retention: LRU cap + idle-evict of live Pi sessions. The policy
 * lives in src/runtime/piSessionRetention.ts (unit-tested there); host
 * chat-lifecycle signals arrive through the Cline exports
 * (`retainClineChatSession` & co in src/clineRuntime.ts forward here).
 */
export { PI_MAX_LIVE_SESSIONS } from "./piSessionRetention";

const retention = new PiSessionRetention<LiveSession>({
  sessions,
  dispose: (chatId) => disposePiChatSession(chatId),
  idleEvictMs: () => {
    const minutes = getConfig().sessions?.idleEvictMinutes;
    return Number.isFinite(minutes) && Number(minutes) > 0
      ? Number(minutes) * 60_000
      : 10 * 60 * 1000;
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
  retention.noteDisposed(chatId);
  const live = sessions.get(chatId);
  sessions.delete(chatId);
  try {
    void live?.session?.dispose?.();
  } catch {
    /* ignore */
  }
}

/** Release every Pi session and loopback proxy (extension deactivate). */
export async function disposePiRuntime(): Promise<void> {
  await releaseContext();
}
