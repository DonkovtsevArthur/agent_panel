import * as vscode from "vscode";
import {
  defaultCommitMessagePromptForLanguage,
  defaultProviderNameForLanguage,
  defaultSystemPromptForLanguage,
  isBuiltinCommitMessagePrompt,
  isBuiltinSystemPrompt,
  resolveUiLanguage,
} from "./i18n";
import {
  AgentModeDef,
  mergeModes,
  parseCustomModes,
  resolveMode,
} from "./modes";
import {
  resolveModelCapabilities,
  resolveModelContextWindow,
} from "./modelCapabilities";
import { readModelTokenLimits } from "./modelTokenLimits";
import { apiModelIdFromPicker } from "./apiModelId";
import {
  SUBAGENT_SETTING_DEFAULTS,
  SUBAGENT_SETTING_LIMITS,
  clampSubagentSetting,
} from "./subagentOrchestration";
import {
  clampReasoningEffortToLevels,
  normalizeReasoningEffort,
  type ReasoningEffortLevel,
} from "./reasoningEffort";
import { DEFAULT_DB_SCHEMA_GLOBS } from "./dbSchemaContext";
import {
  parseProviderAuthDeclaration,
  type ProviderAuthDeclaration,
} from "./providerAuth";
import {
  listHarborPlugins,
  mergePluginContributions,
  mergePluginModelContributions,
  pluginModels,
  pluginProviders,
} from "./plugins/loader";
import { inheritPluginAuth } from "./plugins/manifest";
import type { PluginProviderRow } from "./plugins/loader";
import { setPluginAuthCaBundlePath } from "./plugins/authRuntime";

export type { AgentModeDef } from "./modes";
export { mergeModes, resolveMode } from "./modes";

/** Tool groups for granular auto-approve (agentPanel.tools.approvals). */
export type ToolApprovalGroup =
  | "reads"
  | "web"
  | "edits"
  | "commands"
  | "mcp"
  | "subagents"
  | "plan";

export const TOOL_APPROVAL_GROUPS: ToolApprovalGroup[] = [
  "reads",
  "web",
  "edits",
  "commands",
  "mcp",
  "subagents",
  "plan",
];

/** Explicit per-group override; unset groups follow the master autoApprove flag. */
export type ToolApprovalsConfig = Partial<
  Record<ToolApprovalGroup, boolean>
>;

export interface AgentProvider {
  id: string;
  name?: string;
  baseUrl: string;
  apiKey?: string;
  /**
   * URL проверки соединения (GET).
   * Пусто или равен baseUrl → `{baseUrl}/models`.
   */
  statusUrl?: string;
  /**
   * Per-provider opt-in for Anthropic-style `cache_control` prompt-cache markers
   * on OpenAI-compatible chat turns. Overrides the global
   * `agentPanel.promptCache.enabled`:
   * - `true`  — emit markers (only safe for upstreams that accept them:
   *   LiteLLM / OpenRouter with Claude|Qwen upstreams, Anthropic-compatible
   *   endpoints).
   * - `false` — never emit, even if the global flag is on.
   * - unset  — follow `agentPanel.promptCache.enabled` (backward compatible).
   *
   * Strict OpenAI (`api.openai.com`) rejects the marker with 400, so leave it
   * off for plain OpenAI endpoints. Auto-suggested at "on" in Settings when the
   * baseUrl looks like litellm / openrouter / anthropic.
   */
  promptCache?: boolean;
  /**
   * Wire protocol the provider speaks.
   * - `"openai-compatible"` (default) — OpenAI Chat Completions (`/chat/completions`).
   * - `"anthropic"` — Anthropic Messages API (`/v1/messages`).
   */
  protocol?: "openai-compatible" | "anthropic";
  /** Set for providers contributed by an enabled Harbor plugin (read-only in Settings; managed in Settings -> Plugins). */
  pluginId?: string;
  /**
   * Non-static auth declaration (`contributes.providers[].auth` of a plugin,
   * or a legacy `auth` block in user settings). A row with declared auth gets
   * a live token per request from the plugin's scripts (`command`) — this is
   * how a Marketplace build reaches a corporate gateway without any corporate
   * hostnames inside the package. The legacy `keycloak-cli` kind is routed to
   * those scripts by `inheritPluginAuth` (docs/plugins.md → «Мост старой
   * дистрибуции: keycloak-cli → плагин»).
   */
  auth?: ProviderAuthDeclaration;
}

/**
 * Prompt cache is ON by default: `agentPanel.promptCache.enabled` defaults to
 * true and a new provider follows it. This helper only names the hosts that
 * must opt out — strict OpenAI rejects `cache_control` markers with 400, so its
 * endpoints (and only they) start with the checkbox off. Everything else
 * (LiteLLM, OpenRouter, corporate gateways, Anthropic-compatible endpoints)
 * accepts the markers and benefits from them: cached prompt prefixes are
 * several times cheaper and replies start faster.
 */
export function baseUrlSuggestsPromptCache(baseUrl: string): boolean {
  return !/api\.openai\.com/i.test(String(baseUrl || ""));
}

export interface AgentModel {
  id: string;
  label?: string;
  /**
   * Wire id sent to the gateway (`body.model`). When omitted, `id` is used.
   * Lets Harbor keep unique picker ids (`гена/deepseek-v4.1-flash`) while the
   * API still receives `deepseek-v4.1-flash`.
   */
  apiModelId?: string;
  /** id провайдера из agentPanel.providers */
  providerId?: string;
  /** Set for models contributed by an enabled Harbor plugin (read-only in Settings; managed in Settings -> Plugins). */
  pluginId?: string;
  /** Размер контекстного окна модели в токенах (max input) */
  contextWindow?: number;
  /** Лимит выходных токенов модели */
  maxOutputTokens?: number;
  /** false — скрыта из селектора чата; отсутствие = включена */
  enabled?: boolean;
  /** true — избранная: выше в селекторе чата */
  favorite?: boolean;
  /**
   * Явный флаг vision/multimodal.
   * Если не задан — берётся эвристика по id (см. resolveModelSupportsVision).
   */
  supportsVision?: boolean;
  /**
   * Уровень reasoning_effort для thinking-моделей (Claude 3.5+/4, Kimi,
   * GLM-4.5+ через OpenAI-compatible гейтвей). Пусто = глобальная настройка
   * agentPanel.reasoningEffort, затем default по capability ("medium").
   * Допустимо: "low" | "medium" | "high" | "xhigh".
   * Если задано — модель считается поддерживающей reasoning в UI селекторе.
   */
  reasoningEffort?: string;
  /**
   * Extra fields merged into every chat/completions body for this model
   * (opencode-style `options`, e.g. `chat_template_kwargs`). From Settings →
   * model JSON; global like the rest of the model list.
   */
  requestOptions?: Record<string, unknown>;
  /** Вычисляется при getEnabledModels — не из Settings. */
  supportsReasoningEffort?: boolean;
  /** Вычисляется при getEnabledModels — default для селектора. */
  reasoningEffortDefault?: string;
  /** Вычисляется при getEnabledModels — допустимые уровни (пусто = все). */
  reasoningEffortLevels?: string[];
}

export interface ModelEndpoint {
  baseUrl: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  /** Полный URL для GET-проверки статуса (см. resolveProviderProbeUrl). */
  statusUrl?: string;
  /** Wire protocol: `"openai-compatible"` (default) or `"anthropic"`. */
  protocol?: "openai-compatible" | "anthropic";
  /** Auth declaration of the provider row (plugin scripts / legacy), when present. */
  auth?: ProviderAuthDeclaration;
}

/** URL для проверки доступности провайдера. */
export function resolveProviderProbeUrl(provider: {
  baseUrl: string;
  statusUrl?: string;
}): string {
  const base = normalizeBaseUrl(provider.baseUrl);
  if (!base) {
    return "";
  }
  const status = normalizeBaseUrl(provider.statusUrl || "");
  if (!status || status === base) {
    return `${base}/models`;
  }
  return status;
}

const DEFAULT_CONTEXT_WINDOW = 128_000;

export const UI_FONT_SIZE_MIN = 11;
export const UI_FONT_SIZE_MAX = 20;
export const UI_FONT_SIZE_DEFAULT = 13;

export function clampUiFontSize(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) {
    return UI_FONT_SIZE_DEFAULT;
  }
  return Math.min(UI_FONT_SIZE_MAX, Math.max(UI_FONT_SIZE_MIN, Math.round(n)));
}

/** Chat column (messages + composer) width override, px. 0 = CSS default. */
export const CHAT_MAX_WIDTH_MIN = 420;
export const CHAT_MAX_WIDTH_LIMIT = 4000;

export function clampChatMaxWidth(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.min(CHAT_MAX_WIDTH_LIMIT, Math.max(CHAT_MAX_WIDTH_MIN, Math.round(n)));
}

/** Panel theme override (Settings → Appearance); `auto` follows the IDE. */
export type AppearanceTheme = "auto" | "dark" | "light";
/** Panel accent brightness (Settings → Appearance). */
export type AppearanceBrightness = "soft" | "mid";
export const APPEARANCE_BRIGHTNESS_DEFAULT: AppearanceBrightness = "soft";
/** Panel backdrop (Settings → Appearance): soft aurora wash or plain. */
export type AppearanceBackdrop = "aurora" | "none";
export const APPEARANCE_BACKDROP_DEFAULT: AppearanceBackdrop = "aurora";

export function normalizeAppearanceTheme(value: unknown): AppearanceTheme {
  return value === "dark" || value === "light" ? value : "auto";
}

export function normalizeAppearanceBrightness(
  value: unknown
): AppearanceBrightness {
  return value === "mid" ? "mid" : APPEARANCE_BRIGHTNESS_DEFAULT;
}

export function normalizeAppearanceBackdrop(
  value: unknown
): AppearanceBackdrop {
  return value === "none" ? "none" : APPEARANCE_BACKDROP_DEFAULT;
}

export const DEFAULT_PROVIDER_ID = "default";

const DEFAULT_MODELS: AgentModel[] = [
  {
    id: "DeepSeek-V4-Flash",
    label: "DeepSeek V4 Flash",
  },
  {
    id: "Qwen3-Coder-Next",
    label: "Qwen3 Coder Next",
  },
  {
    id: "Gemma-4-31b",
    label: "Gemma 4 31B",
  },
  {
    id: "claude-sonnet-4-5",
    label: "Claude Sonnet 4.5",
  },
  {
    id: "gpt-4.1",
    label: "GPT-4.1",
  },
  {
    id: "Gemini 2.5 Flash",
    label: "Gemini 2.5 Flash",
  },
];

export interface AgentPanelConfig {
  language: "auto" | "en" | "ru";
  /** Panel chat + composer font size in pixels. */
  fontSize: number;
  /** Chat column (messages + composer) width override in px; 0 = CSS default. */
  chatMaxWidth: number;
  /** Panel look (Settings → Appearance): theme override + accent brightness. */
  appearance: {
    theme: AppearanceTheme;
    brightness: AppearanceBrightness;
    backdrop: AppearanceBackdrop;
  };
  /** @deprecated legacy mirror of primary provider.baseUrl */
  baseUrl: string;
  /** @deprecated legacy mirror of primary provider.apiKey */
  apiKey: string;
  providers: AgentProvider[];
  models: AgentModel[];
  /** Пользовательские режимы (Агент/План/Спросить — встроенные) */
  modes: AgentModeDef[];
  defaultModel: string;
  defaultContextWindow: number;
  systemPrompt: string;
  /**
   * Preferred vision models for under-the-hood image describe when the
   * selected chat model cannot view images (e.g. GLM-5.2). Also used for
   * Figma MCP screenshots.
   */
  visionRouting: {
    /** Ordered preferred vision model ids. */
    preferredModelIds: string[];
  };
  soundNotifications: {
    enabled: boolean;
  };
  /**
   * Parallel sub-agents (`spawn_agent`).
   * Children inherit the parent mode preset (Agent → act tools; Plan/Ask → read-focused).
   */
  subagents: {
    enabled: boolean;
    /** Max concurrently running children per chat; extra spawns wait in FIFO. */
    maxConcurrent: number;
    /** Per-child timeout (ms); 0 = disabled. */
    timeoutMs: number;
    /** Child result cap before it enters the parent context. */
    maxResultChars: number;
    /** Max nesting depth; 1 = current one-level delegation. */
    maxDepth: number;
  };
  /**
   * Explicit reflection: one self-check round after a turn that changed files
   * or did real work (Agent mode, root turn only). `false` keeps every turn at
   * exactly one round trip.
   */
  reflection: {
    enabled: boolean;
  };
  /**
   * Run multiple tool calls from one model response concurrently
   * (`maxParallelToolCalls` → parallel tool execution).
   */
  parallelToolCalls: {
    enabled: boolean;
  };
  /**
   * Automatically compress the conversation context when the request
   * approaches the model input budget (`compaction.enabled`).
   */
  autoCompact: {
    enabled: boolean;
    /**
     * Compact once the request reaches this many tokens (0 = the model's own
     * input budget). Keeps long chats on 1M-window models from re-sending
     * hundreds of thousands of tokens per step.
     */
    thresholdTokens: number;
  };
  /**
   * After each successful turn, ask the utility model for the user's likely
   * next message and show it as ghost text in the empty composer (Tab accepts).
   */
  promptSuggestions: {
    enabled: boolean;
  };
  /**
   * Emit Anthropic-style prompt-cache markers (`cache_control`) on chat turns
   * for OpenAI-compatible upstreams that accept them (LiteLLM/OpenRouter with
   * Claude/Qwen upstreams, Anthropic-compatible endpoints). Off by default:
   * strict OpenAI endpoints reject the unknown content-part field.
   */
  promptCache: {
    enabled: boolean;
  };
  /**
   * Pi's `codemode` tool: the model writes a JS script that runs in a QuickJS
   * sandbox, calls the session's tools in parallel and returns only the script
   * output to the context. Off by default — it changes model behavior, and a
   * script reaches every callable tool (including hidden / deferred ones via
   * `ALL_TOOLS`), which widens the tool surface a prompt can exercise. Nested
   * calls still run through the agent loop's `tool_call` hooks, so Harbor
   * approvals / git guard apply exactly as for direct calls.
   */
  codemode: {
    enabled: boolean;
    /**
     * Pi `codemode.mode` (`agentPanel.codemode.mode`, default "on"): "on"
     * keeps direct tools declared and annotates them for script calls;
     * "only" hides them and lists everything inside codemode — the strongest
     * context saving, all tool traffic goes through scripts.
     */
    mode: "on" | "only";
    /**
     * Whether spawned sub-agents get codemode too (`agentPanel.codemode.
     * subagents`, default on). Off strips the tool from every child session.
     */
    subagents: boolean;
  };
  /**
   * Auto-approve agent tools (current Harbor default). Off → confirm each tool.
   * `approvals` groups override the master flag per tool group
   * (unset = follow the master flag).
   */
  tools: {
    autoApprove: boolean;
    approvals: ToolApprovalsConfig;
    /**
     * Tool loadout on demand (`agentPanel.tools.onDemand`, default on): the
     * situational tool tail stays off until the model turns it on via
     * `tools_activate` (src/toolLoadout.ts).
     */
    onDemand: boolean;
    /**
     * Pi's `tool_search` extension instead of Harbor's `tools_activate`
     * (`agentPanel.tools.toolSearch`, default off).
     */
    toolSearch: boolean;
  };
  /**
   * `generate_images` (agentPanel.images.*): OpenAI-compatible image endpoint.
   * The tool is declared only when `endpoint` is set.
   */
  images: {
    endpoint: string;
    apiKey: string;
    model: string;
    size: string;
  };
  /**
   * `@db` mention: workspace globs for DB schema files (Prisma schema, SQL
   * migrations, changelogs) injected into the turn when the user types @db.
   */
  db: {
    schemaGlobs: string[];
  };
  /**
   * `http_request` extra tool: hosts it may call besides localhost/127.0.0.1.
   * Entries like `.corp.example` allow the host and all its subdomains.
   */
  http: {
    allowedHosts: string[];
  };
  /**
   * `[Harbor turn context]` IDE block on follow-up turns of a live
   * chat session. The session's first turn always gets the full block; follow-ups
   * re-send it and the old blocks stay in the session history, which is what
   * inflates long chats. `full` keeps the legacy behavior, `slim` drops the
   * heavy parts (active-file prefetch, workspace rules, terminal snapshot,
   * recently viewed files), `none` sends no block on follow-ups.
   */
  turnContext: {
    followUps: "full" | "slim" | "none";
  };
  /**
   * Workspace git checkpoints at the start of each root-agent run (restore via UI).
   */
  checkpoints: {
    enabled: boolean;
  };
  /**
   * Worktree Sessions (SDD-WT-001): every new chat gets its own git worktree
   * and branch outside the repository; merge/remove are manual panel actions.
   */
  worktree: {
    enabled: boolean;
    /** Root directory for Harbor-managed worktrees ("" → ~/.harbor/worktrees). */
    directory: string;
    /** Base branch/ref for new worktrees ("" → current HEAD). */
    baseBranch: string;
    /** Branch prefix for chat worktree branches (default "harbor/"). */
    branchPrefix: string;
  };
  /**
   * Live chat session retention: an idle session is stopped after this many
   * minutes; the next message in that chat starts a fresh session replayed
   * from Harbor history (cold prompt cache). Higher values keep more sessions
   * alive in memory (hard cap `HARBOR_MAX_LIVE_SESSIONS` still applies).
   */
  sessions: {
    idleEvictMinutes: number;
  };
  /**
   * Agent Skills (SKILL.md). Discovery is Harbor-only:
   * `<workspace>/.harbor/skills`, `~/.harbor/skills`, plus extraDirectories.
   * Does not auto-scan `.agents` / `.cline` / `.cursor` skill trees.
   */
  skills: {
    enabled: boolean;
    /** Scan `<workspace>/.harbor/skills` */
    workspaceEnabled: boolean;
    /** Scan `~/.harbor/skills` */
    globalEnabled: boolean;
    /** Absolute paths added in Settings → Skills. */
    extraDirectories: string[];
    /** Extra directories toggled off in Settings. */
    disabledExtraDirectories: string[];
    /** Skill names (frontmatter name or dirname) excluded from the tool. */
    disabled: string[];
  };
  /** Floating CodeLens «Add to Chat» above a non-empty selection. */
  selectionHints: {
    enabled: boolean;
  };
  rejectUnauthorized: boolean;
  caBundlePath: string;
  /**
   * `agentPanel.maxTokens` — hard cap on the output tokens of one model
   * request (0 / unset → the model row's own limit, 8192 by default). Keeps a
   * chatty round from running for minutes at the model's token rate.
   */
  maxTokens: number;
  /** Trust-on-first-use: prompt + pin internal CA chains per host on strict-verification failure. */
  tls: {
    autoTrustInternalCa: boolean;
  };
  commitMessage: {
    prompt: string;
    /** Ordered model ids for commit generation. Empty = prompt user to select. */
    modelIds: string[];
    language: "auto" | "en" | "ru";
    /** Откуда сейчас действуют настройки commit message. */
    scope: "global" | "workspace";
  };
  figma: {
    enabled: boolean;
  };
}

function normalizeBaseUrl(raw: string): string {
  return String(raw || "").trim().replace(/\/$/, "");
}

/**
 * Workspace root for Harbor plugin discovery — same rule as the MCP manager:
 * first workspace folder, falling back to the process cwd (headless host).
 */
function pluginsCwd(): string {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
}

/**
 * Point the Gennadiy refresh path at the Keycloak endpoint a configured
 * provider declares (`providers[].auth.keycloak`). Marketplace builds ship no
 * endpoint of their own, so the plugin manifest is the only source there;
 * without a declared row the build default (corporate builds) is restored.
 */
function syncPluginAuthCaBundle(cfg: vscode.WorkspaceConfiguration): void {
  setPluginAuthCaBundlePath(cfg.get<string>("caBundlePath") || "");
}

/** Providers contributed by enabled plugins, as `AgentProvider` rows. */
function pluginProviderRows(rows: readonly PluginProviderRow[]): AgentProvider[] {
  return rows.map((row) => {
    const provider: AgentProvider = {
      id: row.id,
      baseUrl: row.baseUrl,
      pluginId: row.pluginId,
    };
    if (row.name) provider.name = row.name;
    if (row.statusUrl) provider.statusUrl = row.statusUrl;
    if (typeof row.promptCache === "boolean") {
      provider.promptCache = row.promptCache;
    }
    if (row.protocol) provider.protocol = row.protocol;
    if (row.auth) provider.auth = row.auth;
    // Secrets stay out of the manifest: apiKeyEnv wins over an inline apiKey.
    const apiKey =
      (row.apiKeyEnv ? process.env[row.apiKeyEnv] : undefined) || row.apiKey;
    if (apiKey) provider.apiKey = apiKey;
    return provider;
  });
}

/** Models contributed by enabled plugins, as `AgentModel` rows. */
function pluginModelRows(cwd: string): AgentModel[] {
  return pluginModels(cwd).map((row) => {
    const model: AgentModel = {
      id: row.id,
      providerId: row.providerId,
      pluginId: row.pluginId,
    };
    if (row.label) model.label = row.label;
    if (row.apiModelId) model.apiModelId = row.apiModelId;
    if (row.contextWindow) model.contextWindow = row.contextWindow;
    if (row.maxOutputTokens) model.maxOutputTokens = row.maxOutputTokens;
    if (typeof row.enabled === "boolean") model.enabled = row.enabled;
    if (typeof row.favorite === "boolean") model.favorite = row.favorite;
    if (typeof row.supportsVision === "boolean") {
      model.supportsVision = row.supportsVision;
    }
    return model;
  });
}

function readProviders(cfg: vscode.WorkspaceConfiguration): AgentProvider[] {
  const raw = cfg.get<unknown>("providers");
  const list = Array.isArray(raw) ? raw : [];
  const providers: AgentProvider[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = item as {
      id?: unknown;
      name?: unknown;
      baseUrl?: unknown;
      apiKey?: unknown;
      statusUrl?: unknown;
      promptCache?: unknown;
      protocol?: unknown;
    };
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const baseUrl = normalizeBaseUrl(
      typeof row.baseUrl === "string" ? row.baseUrl : ""
    );
    if (!id || !baseUrl || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const provider: AgentProvider = { id, baseUrl };
    if (typeof row.name === "string" && row.name.trim()) {
      provider.name = row.name.trim();
    }
    if (typeof row.apiKey === "string" && row.apiKey) {
      provider.apiKey = row.apiKey;
    }
    const statusUrl = normalizeBaseUrl(
      typeof row.statusUrl === "string" ? row.statusUrl : ""
    );
    if (statusUrl && statusUrl !== baseUrl) {
      provider.statusUrl = statusUrl;
    }
    if (typeof row.promptCache === "boolean") {
      provider.promptCache = row.promptCache;
    }
    if (
      typeof row.protocol === "string" &&
      (row.protocol === "openai-compatible" || row.protocol === "anthropic")
    ) {
      provider.protocol = row.protocol;
    }
    // Legacy rows carry a non-static `auth` block (old corporate installs:
    // `auth.kind: "keycloak-cli"` + `auth.keycloak`) — keep the declaration so
    // `inheritPluginAuth` can route it to provider-plugin scripts and the 401
    // recovery knows what to offer (docs/plugins.md → «Мост старой дистрибуции»).
    const auth = parseProviderAuthDeclaration(
      (item as Record<string, unknown>).auth
    );
    if (auth) {
      provider.auth = auth;
    }
    providers.push(provider);
  }
  return providers;
}

/** Если providers пуст — поднять legacy baseUrl/apiKey как провайдер «Основной». */
export function ensureProviders(
  providers: AgentProvider[],
  legacyBaseUrl: string,
  legacyApiKey: string,
  language: "auto" | "en" | "ru" = "auto"
): AgentProvider[] {
  if (providers.length > 0) {
    return providers;
  }
  const baseUrl = normalizeBaseUrl(legacyBaseUrl);
  if (!baseUrl) {
    return [];
  }
  const provider: AgentProvider = {
    id: DEFAULT_PROVIDER_ID,
    name: defaultProviderNameForLanguage(resolveUiLanguage(language)),
    baseUrl,
  };
  if (legacyApiKey) {
    provider.apiKey = legacyApiKey;
  }
  return [provider];
}

export function primaryProvider(
  providers: AgentProvider[]
): AgentProvider | undefined {
  return (
    providers.find((p) => p.id === DEFAULT_PROVIDER_ID) || providers[0]
  );
}

/** Моделям без валидного providerId назначить primary. */
export function assignMissingProviderIds(
  models: AgentModel[],
  providers: AgentProvider[]
): AgentModel[] {
  const primaryId = primaryProvider(providers)?.id;
  if (!primaryId) {
    return models;
  }
  const valid = new Set(providers.map((p) => p.id));
  return models.map((model) => {
    if (model.providerId && valid.has(model.providerId)) {
      return model;
    }
    return { ...model, providerId: primaryId };
  });
}

/** Request body keys Harbor owns — a model `options` block must not replace them. */
const RESERVED_REQUEST_OPTION_KEYS = new Set([
  "model",
  "messages",
  "tools",
  "tool_choice",
  "stream",
  "stream_options",
]);

/**
 * Model `requestOptions` as stored in settings: a plain JSON object without
 * the reserved request keys, ≤8 KB serialized; anything else → undefined.
 */
export function normalizeModelRequestOptions(
  raw: unknown
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const k = String(key || "").trim();
    if (!k || RESERVED_REQUEST_OPTION_KEYS.has(k) || value === undefined) {
      continue;
    }
    out[k] = value;
  }
  if (!Object.keys(out).length) {
    return undefined;
  }
  try {
    const text = JSON.stringify(out);
    if (!text || text.length > 8_192) {
      return undefined;
    }
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function readModels(cfg: vscode.WorkspaceConfiguration): AgentModel[] {
  const raw = cfg.get<unknown>("models");
  const list = Array.isArray(raw) ? raw : [];
  const models: AgentModel[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = item as {
      id?: unknown;
      label?: unknown;
      apiModelId?: unknown;
      providerId?: unknown;
      enabled?: unknown;
      favorite?: unknown;
      supportsVision?: unknown;
      reasoningEffort?: unknown;
      requestOptions?: unknown;
    };
    const id = typeof row.id === "string" ? row.id.trim() : "";
    if (!id) {
      continue;
    }
    const label =
      typeof row.label === "string" && row.label.trim()
        ? row.label.trim()
        : undefined;
    const providerId =
      typeof row.providerId === "string" && row.providerId.trim()
        ? row.providerId.trim()
        : undefined;
    const limits = readModelTokenLimits(item);
    const contextWindow = limits.contextWindow;
    const maxOutputTokens = limits.maxOutputTokens;
    const model: AgentModel = { id };
    if (label) {
      model.label = label;
    }
    const apiModelId =
      typeof row.apiModelId === "string" && row.apiModelId.trim()
        ? row.apiModelId.trim()
        : undefined;
    if (apiModelId && apiModelId !== id) {
      model.apiModelId = apiModelId;
    }
    if (providerId) {
      model.providerId = providerId;
    }
    if (contextWindow) {
      model.contextWindow = contextWindow;
    }
    if (maxOutputTokens) {
      model.maxOutputTokens = maxOutputTokens;
    }
    if (row.enabled === false) {
      model.enabled = false;
    }
    if (row.favorite === true) {
      model.favorite = true;
    }
    if (row.supportsVision === true) {
      model.supportsVision = true;
    } else if (row.supportsVision === false) {
      model.supportsVision = false;
    }
    if (
      typeof row.reasoningEffort === "string" &&
      row.reasoningEffort.trim()
    ) {
      model.reasoningEffort = row.reasoningEffort.trim();
    }
    const requestOptions = normalizeModelRequestOptions(row.requestOptions);
    if (requestOptions) {
      model.requestOptions = requestOptions;
    }
    models.push(model);
  }

  // An explicitly saved empty list (user deleted every model) stays empty.
  if (Array.isArray(raw) && raw.length === 0) {
    return models;
  }
  return models.length > 0 ? models : DEFAULT_MODELS;
}

function compareModelsByFavoriteThenLabel(a: AgentModel, b: AgentModel): number {
  const favA = a.favorite === true ? 0 : 1;
  const favB = b.favorite === true ? 0 : 1;
  if (favA !== favB) {
    return favA - favB;
  }
  const labelA = String(a.label || a.id || "").trim();
  const labelB = String(b.label || b.id || "").trim();
  const byLabel = labelA.localeCompare(labelB, "ru", {
    sensitivity: "base",
    numeric: true,
  });
  if (byLabel !== 0) {
    return byLabel;
  }
  return String(a.id || "").localeCompare(String(b.id || ""), "ru", {
    sensitivity: "base",
    numeric: true,
  });
}

/**
 * Display name always carries the provider prefix: `гена · glm-5.3`.
 * Shared by VS Code / JetBrains UI payloads and the settings webview.
 */
export function modelLabelWithProvider(
  providerName: string | undefined,
  providerId: string | undefined,
  name: string | undefined
): string {
  const base = String(name || "").trim();
  if (!base) {
    return "";
  }
  const provider = String(providerName || providerId || "").trim();
  if (!provider) {
    return base;
  }
  const prefix = `${provider} · `;
  return base.startsWith(prefix) ? base : prefix + base;
}

/** Prefixed label for a stored model row (any provider). */
export function modelDisplayLabel(
  model: Pick<AgentModel, "id" | "label" | "providerId">,
  providers: readonly AgentProvider[] | undefined
): string {
  const providerId = String(model.providerId || "").trim();
  const provider = providers?.find((p) => p.id === providerId);
  return modelLabelWithProvider(
    provider?.name,
    provider?.id || providerId,
    model.label || model.id
  );
}

function readCommitMessageLanguage(
  value: unknown
): "auto" | "en" | "ru" {
  if (value === "ru" || value === "en" || value === "auto") {
    return value;
  }
  return "auto";
}

function resolveCommitMessageScope(
  cfg: vscode.WorkspaceConfiguration
): "global" | "workspace" {
  // JetBrains / headless persist an explicit UI flag (VS Code derives scope
  // from ConfigurationTarget via inspect below).
  const explicit = String(
    cfg.get<string>("commitMessageScope") ||
      cfg.get<string>("commitMessage.scope") ||
      ""
  )
    .trim()
    .toLowerCase();
  if (explicit === "workspace" || explicit === "global") {
    return explicit;
  }
  for (const key of [
    "commitMessage.prompt",
    "commitMessage.language",
    "commitMessage.modelIds",
    "commitMessage.modelId",
  ]) {
    const info = cfg.inspect(key);
    if (
      info?.workspaceValue !== undefined ||
      info?.workspaceFolderValue !== undefined
    ) {
      return "workspace";
    }
  }
  return "global";
}

export function getConfig(): AgentPanelConfig {
  const cfg = vscode.workspace.getConfiguration("agentPanel");
  const legacyBaseUrl = normalizeBaseUrl(cfg.get<string>("baseUrl") ?? "");
  const legacyApiKey = cfg.get<string>("apiKey") ?? "";
  const language =
    cfg.get<"auto" | "en" | "ru">("language") === "ru"
      ? "ru"
      : cfg.get<"auto" | "en" | "ru">("language") === "en"
        ? "en"
        : "auto";
  const userProviders = ensureProviders(
    readProviders(cfg),
    legacyBaseUrl,
    legacyApiKey,
    language
  );
  // Plugin providers merge after the legacy fallback: user rows (and the
  // legacy baseUrl/apiKey provider) always shadow plugin defaults by id.
  const declaredPluginProviders = pluginProviders(pluginsCwd());
  const providers = inheritPluginAuth(
    mergePluginContributions(
      userProviders,
      pluginProviderRows(declaredPluginProviders)
    ),
    declaredPluginProviders
  );
  syncPluginAuthCaBundle(cfg);
  const models = assignMissingProviderIds(
    mergePluginModelContributions(readModels(cfg), pluginModelRows(pluginsCwd())),
    providers
  );
  const modes = parseCustomModes(cfg.get<unknown>("modes"));
  const primary = primaryProvider(providers);
  const defaultContextWindowRaw = cfg.get<number>("defaultContextWindow");
  const defaultContextWindow =
    typeof defaultContextWindowRaw === "number" &&
    Number.isFinite(defaultContextWindowRaw) &&
    defaultContextWindowRaw > 0
      ? Math.floor(defaultContextWindowRaw)
      : DEFAULT_CONTEXT_WINDOW;
  const maxTokensRaw = Number(cfg.get<number>("maxTokens"));
  const maxTokens =
    Number.isFinite(maxTokensRaw) && maxTokensRaw > 0
      ? Math.floor(maxTokensRaw)
      : 0;

  return {
    language,
    fontSize: clampUiFontSize(cfg.get<number>("fontSize")),
    chatMaxWidth: clampChatMaxWidth(cfg.get<number>("chatMaxWidth")),
    appearance: {
      theme: normalizeAppearanceTheme(cfg.get<string>("appearance.theme")),
      brightness: normalizeAppearanceBrightness(
        cfg.get<string>("appearance.brightness")
      ),
      backdrop: normalizeAppearanceBackdrop(
        cfg.get<string>("appearance.backdrop")
      ),
    },
    baseUrl: primary?.baseUrl || legacyBaseUrl,
    apiKey: primary?.apiKey || legacyApiKey,
    providers,
    models,
    modes,
    defaultModel:
      models.find((m) => m.enabled !== false)?.id || models[0]?.id || "",
    defaultContextWindow,
    maxTokens,
    systemPrompt: (() => {
      const stored = String(cfg.get<string>("systemPrompt") || "").trim();
      if (isBuiltinSystemPrompt(stored)) {
        return defaultSystemPromptForLanguage(resolveUiLanguage(language));
      }
      return stored;
    })(),
    visionRouting: (() => {
      const rawIds = cfg.get<unknown>("visionRouting.preferredModelIds");
      const fromArray = Array.isArray(rawIds)
        ? rawIds
            .map((id) => String(id || "").trim())
            .filter(Boolean)
            .filter((id, index, all) => all.indexOf(id) === index)
        : [];
      const legacy = String(
        cfg.get<string>("visionRouting.preferredModelId") || ""
      ).trim();
      return {
        preferredModelIds:
          fromArray.length > 0 ? fromArray : legacy ? [legacy] : [],
      };
    })(),
    soundNotifications: {
      enabled: cfg.get<boolean>("soundNotifications.enabled") !== false,
    },
    subagents: {
      enabled: cfg.get<boolean>("subagents.enabled") !== false,
      maxConcurrent: clampSubagentSetting(
        cfg.get<number>("subagents.maxConcurrent"),
        SUBAGENT_SETTING_LIMITS.maxConcurrent.min,
        SUBAGENT_SETTING_LIMITS.maxConcurrent.max,
        SUBAGENT_SETTING_DEFAULTS.maxConcurrent
      ),
      timeoutMs: clampSubagentSetting(
        cfg.get<number>("subagents.timeoutMs"),
        SUBAGENT_SETTING_LIMITS.timeoutMs.min,
        SUBAGENT_SETTING_LIMITS.timeoutMs.max,
        SUBAGENT_SETTING_DEFAULTS.timeoutMs
      ),
      maxResultChars: clampSubagentSetting(
        cfg.get<number>("subagents.maxResultChars"),
        SUBAGENT_SETTING_LIMITS.maxResultChars.min,
        SUBAGENT_SETTING_LIMITS.maxResultChars.max,
        SUBAGENT_SETTING_DEFAULTS.maxResultChars
      ),
      maxDepth: clampSubagentSetting(
        cfg.get<number>("subagents.maxDepth"),
        SUBAGENT_SETTING_LIMITS.maxDepth.min,
        SUBAGENT_SETTING_LIMITS.maxDepth.max,
        SUBAGENT_SETTING_DEFAULTS.maxDepth
      ),
    },
    reflection: {
      enabled: cfg.get<boolean>("reflection.enabled") !== false,
    },
    parallelToolCalls: {
      enabled: cfg.get<boolean>("parallelToolCalls.enabled") !== false,
    },
    autoCompact: {
      enabled: cfg.get<boolean>("autoCompact.enabled") !== false,
      thresholdTokens: Math.max(
        0,
        Math.floor(Number(cfg.get<number>("autoCompact.thresholdTokens") ?? 0) || 0)
      ),
    },
    promptSuggestions: {
      enabled: cfg.get<boolean>("promptSuggestions.enabled") !== false,
    },
    promptCache: {
      enabled: cfg.get<boolean>("promptCache.enabled") === true,
    },
    codemode: {
      enabled: cfg.get<boolean>("codemode.enabled") === true,
      mode: cfg.get<string>("codemode.mode") === "only" ? "only" : "on",
      subagents: cfg.get<boolean>("codemode.subagents") !== false,
    },
    tools: (() => {
      const raw = cfg.get<unknown>("tools.approvals");
      const approvals: ToolApprovalsConfig = {};
      if (raw && typeof raw === "object") {
        for (const group of TOOL_APPROVAL_GROUPS) {
          const value = (raw as Record<string, unknown>)[group];
          if (typeof value === "boolean") {
            approvals[group] = value;
          }
        }
      }
      return {
        autoApprove: cfg.get<boolean>("tools.autoApprove") !== false,
        approvals,
        onDemand: cfg.get<boolean>("tools.onDemand") !== false,
        toolSearch: cfg.get<boolean>("tools.toolSearch") === true,
      };
    })(),
    images: {
      endpoint: String(cfg.get<string>("images.endpoint") || "").trim(),
      apiKey: String(cfg.get<string>("images.apiKey") || "").trim(),
      model: String(cfg.get<string>("images.model") || "").trim(),
      size: String(cfg.get<string>("images.size") || "").trim(),
    },
    db: {
      schemaGlobs: (() => {
        const raw = cfg.get<unknown>("db.schemaGlobs");
        const list = Array.isArray(raw)
          ? raw.map((g) => String(g || "").trim()).filter(Boolean)
          : [];
        return list.length ? list : DEFAULT_DB_SCHEMA_GLOBS;
      })(),
    },
    http: {
      allowedHosts: (() => {
        const raw = cfg.get<unknown>("http.allowedHosts");
        return Array.isArray(raw)
          ? raw.map((h) => String(h || "").trim()).filter(Boolean)
          : [];
      })(),
    },
    turnContext: {
      // Default slim: full IDE block only on the first turn of a chat.
      followUps: (() => {
        const raw = cfg.get("turnContext.followUps");
        return raw === "none" ? "none" : raw === "full" ? "full" : "slim";
      })(),
    },
    checkpoints: {
      enabled: cfg.get<boolean>("checkpoints.enabled") !== false,
    },
    worktree: {
      enabled: cfg.get<boolean>("worktree.enabled") === true,
      directory: String(cfg.get<string>("worktree.directory") || "").trim(),
      baseBranch: String(cfg.get<string>("worktree.baseBranch") || "").trim(),
      branchPrefix: (() => {
        const raw = cfg.get<string>("worktree.branchPrefix");
        if (raw === undefined || raw === null) {
          return "harbor/";
        }
        const value = String(raw).trim();
        return value || "harbor/";
      })(),
    },
    sessions: (() => {
      const raw = Number(cfg.get<unknown>("sessions.idleEvictMinutes"));
      return {
        idleEvictMinutes:
          Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 60,
      };
    })(),
    skills: (() => {
      const extraRaw = cfg.get<unknown>("skills.extraDirectories");
      const extraDirectories = Array.isArray(extraRaw)
        ? extraRaw
            .map((p) => String(p || "").trim())
            .filter(Boolean)
            .filter((p, i, all) => all.indexOf(p) === i)
        : [];
      const disabledExtraRaw = cfg.get<unknown>("skills.disabledExtraDirectories");
      const disabledExtraDirectories = Array.isArray(disabledExtraRaw)
        ? disabledExtraRaw
            .map((p) => String(p || "").trim())
            .filter(Boolean)
            .filter((p, i, all) => all.indexOf(p) === i)
        : [];
      const disabledRaw = cfg.get<unknown>("skills.disabled");
      const disabled = Array.isArray(disabledRaw)
        ? disabledRaw
            .map((n) => String(n || "").trim())
            .filter(Boolean)
            .filter((n, i, all) => all.indexOf(n) === i)
        : [];
      return {
        enabled: cfg.get<boolean>("skills.enabled") !== false,
        workspaceEnabled: cfg.get<boolean>("skills.workspaceEnabled") !== false,
        globalEnabled: cfg.get<boolean>("skills.globalEnabled") !== false,
        extraDirectories,
        disabledExtraDirectories,
        disabled,
      };
    })(),
    selectionHints: {
      enabled: cfg.get<boolean>("selectionHints.enabled") !== false,
    },
    rejectUnauthorized: cfg.get<boolean>("rejectUnauthorized") ?? true,
    // Not contributed in the Settings UI (removed 2026-08-11) but still read:
    // a leftover `agentPanel.caBundlePath` covers public + corporate hosts in
    // one PEM (system CAs plus the internal root).
    caBundlePath: String(cfg.get("caBundlePath") || "").trim(),
    tls: {
      autoTrustInternalCa:
        cfg.get<boolean>("tls.autoTrustInternalCa") !== false,
    },
    commitMessage: (() => {
      const commitLanguage = readCommitMessageLanguage(
        cfg.get("commitMessage.language")
      );
      const commitLangResolved =
        commitLanguage === "ru" || commitLanguage === "en"
          ? commitLanguage
          : resolveUiLanguage(language);
      const storedPrompt = String(
        cfg.get<string>("commitMessage.prompt") || ""
      ).trim();
      const rawModelIds = cfg.get<unknown>("commitMessage.modelIds");
      const modelIds = Array.isArray(rawModelIds)
        ? rawModelIds
            .map((v) => String(v || "").trim())
            .filter(Boolean)
            .filter((id, i, all) => all.indexOf(id) === i)
        : [];
      // Backward compat: if modelIds is empty, try the old single-modelId string.
      const legacyModelId = String(
        cfg.get<string>("commitMessage.modelId") || ""
      ).trim();
      return {
        prompt: isBuiltinCommitMessagePrompt(storedPrompt)
          ? defaultCommitMessagePromptForLanguage(commitLangResolved)
          : storedPrompt,
        modelIds: modelIds.length > 0 ? modelIds : legacyModelId ? [legacyModelId] : [],
        language: commitLanguage,
        scope: resolveCommitMessageScope(cfg),
      };
    })(),
    figma: {
      enabled: cfg.get<boolean>("figma.enabled") === true,
    },
  };
}

export function getResolvedModes(): AgentModeDef[] {
  return mergeModes(getConfig().modes);
}

export function getModeById(id: unknown): AgentModeDef {
  return resolveMode(id, getConfig().modes);
}

/** Контекстное окно для модели: settings → capability registry → default. */
export function getContextWindow(modelId: string): number {
  const config = getConfig();
  const fromSettings = config.models.find((m) => m.id === modelId)?.contextWindow;
  return resolveModelContextWindow(
    modelId,
    fromSettings,
    config.defaultContextWindow
  );
}

/** Эвристика vision по id, если флаг не задан в settings. */
export function guessModelSupportsVision(modelId: string): boolean {
  return resolveModelCapabilities(modelId).supportsVision;
}

/**
 * Итоговое supportsVision.
 * Явный `true` в Settings включает vision у неизвестных id.
 * Эвристика по id (claude / gpt-4o / gemini / …) не должна гаситься
 * устаревшим `supportsVision: false` из API — иначе рантайм подменяет
 * пиксели плейсхолдером «this model cannot view images».
 */
export function resolveModelSupportsVision(
  modelOrId: AgentModel | string | undefined
): boolean {
  if (!modelOrId) {
    return false;
  }
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId.id;
  const stored =
    typeof modelOrId === "string"
      ? getConfig().models.find((m) => m.id === modelOrId)?.supportsVision
      : modelOrId.supportsVision;
  if (stored === true) {
    return true;
  }
  return resolveModelCapabilities(id).supportsVision;
}

/**
 * True when images must go through `describeChatImagesForMainModel`
 * instead of raw pixels: text-only models, or vision-weak flash-tier
 * (accepts images but hallucinates on dense UI).
 */
export function resolveModelNeedsVisionHelper(
  modelOrId: AgentModel | string | undefined
): boolean {
  if (!modelOrId) {
    return true;
  }
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId.id;
  if (!resolveModelSupportsVision(modelOrId)) {
    return true;
  }
  return resolveModelCapabilities(id).weakVision === true;
}

/**
 * Глобальный дефолт уровня (`agentPanel.reasoningEffort`).
 * undefined — настройка пустая / значение не из REASONING_EFFORT_LEVELS.
 */
function globalReasoningEffort(): ReasoningEffortLevel | undefined {
  return normalizeReasoningEffort(
    vscode.workspace
      .getConfiguration("agentPanel")
      .get<string>("reasoningEffort")
  );
}

/**
 * reasoning_effort для модели: явный из конфига → глобальная настройка
 * agentPanel.reasoningEffort → default по capability → "medium".
 * undefined — модель не поддерживает reasoning_effort (не отправляем поле).
 */
export function resolveModelReasoningEffort(
  modelOrId: string | AgentModel
): string | undefined {
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId.id;
  const fromConfig =
    typeof modelOrId === "string"
      ? getConfig().models.find((m) => m.id === id)
      : modelOrId;
  const capabilities = resolveModelCapabilities(id, {
    reasoningEffort: fromConfig?.reasoningEffort,
  });
  if (!capabilities.supportsReasoningEffort) {
    return undefined;
  }
  // Явный reasoningEffort модели в Settings лежит в
  // capabilities.reasoningEffortDefault (resolveModelCapabilities кладёт
  // override туда же), поэтому читаем его напрямую, а registry-дефолт —
  // уже без override: иначе глобальная настройка не встала бы между ними.
  const registryDefault = normalizeReasoningEffort(
    resolveModelCapabilities(id).reasoningEffortDefault
  );
  return clampReasoningEffortToLevels(
    normalizeReasoningEffort(fromConfig?.reasoningEffort) ||
      globalReasoningEffort() ||
      registryDefault ||
      "medium",
    capabilities.reasoningEffortLevels
  );
}

/** Уровни reasoning_effort, которые принимает модель (undefined — все). */
export function resolveModelReasoningEffortLevels(
  modelOrId: string | AgentModel
): string[] | undefined {
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId.id;
  return resolveModelCapabilities(id).reasoningEffortLevels;
}

/**
 * Уровень для запроса: выбранный в UI → default модели, подогнанный под
 * допустимые уровни. undefined — модель без reasoning_effort.
 */
export function resolveReasoningEffortForRun(
  modelId: string,
  preferred?: string
): ReasoningEffortLevel | undefined {
  if (!resolveModelSupportsReasoningEffort(modelId)) {
    return undefined;
  }
  return clampReasoningEffortToLevels(
    normalizeReasoningEffort(preferred) ||
      normalizeReasoningEffort(resolveModelReasoningEffort(modelId)),
    resolveModelReasoningEffortLevels(modelId)
  );
}

/** Модель принимает reasoning_effort (Claude 3.5+/4, Kimi, GLM-4.5+ или override в Settings). */
export function resolveModelSupportsReasoningEffort(
  modelOrId: string | AgentModel
): boolean {
  const id = typeof modelOrId === "string" ? modelOrId : modelOrId.id;
  const fromConfig =
    typeof modelOrId === "string"
      ? getConfig().models.find((m) => m.id === id)
      : modelOrId;
  return resolveModelCapabilities(id, {
    reasoningEffort: fromConfig?.reasoningEffort,
  }).supportsReasoningEffort;
}

/**
 * Сырой ключ настроек, от которых зависит getEnabledModels(): models/providers
 * (providerId моделей) + legacy baseUrl/apiKey (fallback-провайдер) + глобальный
 * reasoningEffort (кормит reasoningEffortDefault селектора). Смена любого
 * значения → пересчёт; чтение пяти значений и сравнение строк дешевле
 * полного парса конфига, поэтому инвалидация по событиям не нужна.
 */
let enabledModelsCache: AgentModel[] | undefined;
let enabledModelsCacheKey: string | undefined;

function enabledModelsSettingsKey(
  cfg: vscode.WorkspaceConfiguration
): string {
  return JSON.stringify([
    cfg.get<unknown>("models"),
    cfg.get<unknown>("providers"),
    cfg.get<unknown>("baseUrl"),
    cfg.get<unknown>("apiKey"),
    // Глобальный дефолт уровня кормит reasoningEffortDefault селектора.
    cfg.get<unknown>("reasoningEffort"),
    // Plugin installs/toggles do not touch settings — include the plugin
    // state so a new contributed provider/model invalidates this cache
    // (listHarborPlugins is itself cached with a short TTL).
    pluginContributionsStateKey(),
  ]);
}

function pluginContributionsStateKey(): string {
  try {
    return JSON.stringify(
      listHarborPlugins(pluginsCwd()).map((p) => [
        p.name,
        p.version,
        p.enabled,
        p.errors.length,
      ])
    );
  } catch {
    return "";
  }
}

/**
 * Модели, доступные в селекторе чата (enabled !== false). Избранные — сверху.
 * Мемоизировано: до смены models/providers возвращается тот же массив —
 * результат read-only, не сортировать и не мутировать на месте.
 */
export function getEnabledModels(): AgentModel[] {
  const cfg = vscode.workspace.getConfiguration("agentPanel");
  const key = enabledModelsSettingsKey(cfg);
  if (enabledModelsCache && key === enabledModelsCacheKey) {
    return enabledModelsCache;
  }
  const config = getConfig();
  const models = config.models
    .filter((m) => m.enabled !== false)
    .slice()
    .sort(compareModelsByFavoriteThenLabel)
    .map((m) => ({
      ...m,
      label: modelDisplayLabel(m, config.providers),
      supportsVision: resolveModelSupportsVision(m),
      supportsReasoningEffort: resolveModelSupportsReasoningEffort(m),
      reasoningEffortDefault: resolveModelReasoningEffort(m),
      reasoningEffortLevels: resolveModelReasoningEffortLevels(m),
    }));
  enabledModelsCache = models;
  enabledModelsCacheKey = key;
  return models;
}

/**
 * Provider row by base URL (utility LLM calls know only the endpoint).
 * The returned row carries the `auth` declaration, so the caller can resolve
 * a live token for rows with plugin auth.
 */
export function findProviderByBaseUrl(
  baseUrl: string
): AgentProvider | undefined {
  const wanted = normalizeBaseUrl(baseUrl);
  if (!wanted) {
    return undefined;
  }
  return getConfig().providers.find(
    (p) => normalizeBaseUrl(p.baseUrl) === wanted
  );
}

/**
 * Endpoint провайдера: нормализованный адрес + статический API-ключ строки.
 *
 * Живой ключ (плагиновые `command`-скрипты) здесь **не** резолвится: короткие
 * токены достаются на каждый запрос общим резолвером (`OpenAICompatibleClient`
 * → `createProviderApiKeyResolver`, Pi-прокси → `resolveProviderApiKey`) —
 * проба доступности и чат идут через один и тот же `getOpenAICompatibleClient`
 * и потому получают один и тот же живой ключ. Строки с `auth` без статического
 * ключа считаются настроенными (ключи достаёт резолвер).
 */
export function resolveProviderEndpoint(provider: AgentProvider): ModelEndpoint {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const statusUrl = normalizeBaseUrl(provider.statusUrl || "");
  return {
    baseUrl,
    apiKey: provider.apiKey || "",
    providerId: provider.id,
    providerName: provider.name || provider.id,
    statusUrl: statusUrl && statusUrl !== baseUrl ? statusUrl : undefined,
    protocol: provider.protocol,
    ...(provider.auth ? { auth: provider.auth } : {}),
  };
}

/** Endpoint для модели через её провайдера (или primary). */
export function resolveModelEndpoint(modelId: string): ModelEndpoint {
  const config = getConfig();
  const model = config.models.find((m) => m.id === modelId);
  const wantedId = model?.providerId?.trim() || "";
  const provider =
    (wantedId
      ? config.providers.find((p) => p.id === wantedId)
      : undefined) || primaryProvider(config.providers);

  if (!provider) {
    return {
      baseUrl: "",
      apiKey: "",
      providerId: "",
      providerName: "нет провайдера",
    };
  }

  return resolveProviderEndpoint(provider);
}

/**
 * Wire model id for the API request. Picker ids may be unique per provider
 * (`гена/deepseek-v4.1-flash`) while the gateway expects `deepseek-v4.1-flash`.
 */
export function resolveApiModelId(modelId: string): string {
  const id = String(modelId || "").trim();
  if (!id) {
    return id;
  }
  const stored = getConfig().models.find((m) => m.id === id);
  return apiModelIdFromPicker(id, stored);
}

/**
 * Effective prompt-cache flag for a model: provider override → global setting.
 * - `true` emits Anthropic-style `cache_control` markers on chat turns for
 *   upstreams that accept them (LiteLLM / OpenRouter / Anthropic-compatible).
 * - `false` (default) keeps the legacy markerless behavior.
 *
 * Used to set the `prompt-cache` model capability and the gateway
 * `routing.promptCache` metadata (part of the session fingerprint, so
 * toggling restarts the session for that provider only) and by
 * `piTurnRunner` to emit provider `compat.cacheControlFormat` into its
 * `models.json`.
 */
export function resolveModelPromptCache(modelId: string): boolean {
  const config = getConfig();
  const model = config.models.find((m) => m.id === modelId);
  return resolveProviderPromptCache(model?.providerId?.trim() || "");
}

/**
 * Effective prompt-cache flag for a provider. Same resolution as
 * `resolveModelPromptCache`, but scoped to the provider — used where config is
 * applied per provider rather than per model (the Pi runtime writes one
 * `compat` block per provider into its `models.json`).
 *
 * An empty `providerId` falls back to the primary provider.
 */
export function resolveProviderPromptCache(providerId?: string): boolean {
  const config = getConfig();
  const provider = providerId
    ? config.providers.find((p) => p.id === providerId)
    : primaryProvider(config.providers);
  if (provider && typeof provider.promptCache === "boolean") {
    return provider.promptCache;
  }
  return config.promptCache.enabled === true;
}
