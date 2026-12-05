/**
 * Live Figma host turn on Pi (no IDE workspace tools).
 * Loads out/pi/pi.mjs and runs an interactive Pi AgentSession with the Figma
 * canvas tools registered as custom tools (see src/figmaCanvasTools.ts).
 *
 * Like VS Code: one Harbor Figma chat → one live Pi session so follow-ups
 * ("delete that column") reuse prior tool results / node ids.
 *
 * The HTTP contract with the plugin UI is unchanged:
 * (FigmaTurnEvent / FigmaTurnParams).
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { createHash } from "crypto";
import {
  buildSelectionContextText,
  createFigmaCanvasPiTools,
  designSystemPrompt,
  designSystemPromptFollowUp,
  type FigmaToolRpc,
} from "./figmaCanvasTools";
import { resolveFigmaSkillDirectories } from "./figmaSkills";
import { expandUserSlashCommand } from "./harborCommands";
import {
  resolveModelCapabilities,
  resolveModelContextWindow,
  resolveModelRequestMaxTokens,
} from "./modelCapabilities";
import { isMiMoModelOrUrl, wrapFetchForMiMoCompat } from "./mimoOpenAiCompat";

/** Pi `ImageContent`: `data` is raw base64 (Pi builds the data URL itself). */
type PiImageContent = { type: "image"; data: string; mimeType: string };

export type FigmaTurnEvent =
  | { type: "assistantDelta"; text: string }
  | {
      type: "step";
      stepId: string;
      name: string;
      label?: string;
      status: "running" | "done" | "ok" | "error";
      error?: string;
      durationMs?: number;
    }
  | {
      type: "toolRequest";
      requestId: string;
      name: string;
      args: Record<string, unknown>;
    }
  | { type: "status"; text: string }
  | { type: "timing"; ttftMs?: number; durationMs?: number }
  | { type: "done"; text: string; ttftMs?: number; durationMs?: number }
  | { type: "error"; message: string };

export type FigmaTurnParams = {
  model: string;
  apiKey: string;
  baseUrl: string;
  agentMode?: string;
  userText: string;
  history?: Array<{ role: string; text?: string }>;
  selection?: unknown;
  previewPngDataUrl?: string;
  /** Harbor Figma agent/chat id — enables interactive session reuse. */
  chatId?: string;
  /** Drop the live session and start fresh (e.g. regenerate). */
  resetSession?: boolean;
  /** Model can consume images (userImages). */
  supportsVision?: boolean;
  /**
   * Emit Anthropic-style cache_control markers (LiteLLM / OpenRouter / Anthropic).
   * Off for strict OpenAI endpoints.
   */
  promptCache?: boolean;
  /** Optional context window override from Figma Settings. */
  contextWindow?: number;
  /** Optional max output tokens from Figma Settings. */
  maxOutputTokens?: number;
  /** UI language ("ru" | "en") — controls model response language. */
  language?: string;
  /** Internal: one auto-retry after empty turn or provider param error. */
  _retriedOnce?: boolean;
  signal?: AbortSignal;
  /** Called when the host needs a canvas tool; must resolve with tool result. */
  invokeTool: FigmaToolRpc;
  onEvent: (event: FigmaTurnEvent) => void;
};

type LiveFigmaChat = {
  session: any;
  fingerprint: string;
  /** Mutable so each HTTP turn can rebind canvas RPC without recreating tools. */
  rpcHolder: { rpc: FigmaToolRpc };
  lastUsedAt: number;
};

/** Hard cap on live sessions kept warm per process. */
export const FIGMA_LIVE_SESSION_CAP = 12;
const FIGMA_MAX_PARALLEL_TOOLS = 8;
const DEFAULT_CONTEXT_WINDOW = 128_000;
/** Single synthetic provider id in the sidecar's models.json. */
const PI_PROVIDER_ID = "figma";
/** Distinct provider wire configs (base URL + key) kept alive side by side. */
const MAX_WIRE_CONTEXTS = 4;

const liveByChatId = new Map<string, LiveFigmaChat>();

let piModule: any;
/** Native dynamic import: TS would downlevel `import()` to require() in CJS. */
const importEsm = new Function("s", "return import(s)") as (
  specifier: string
) => Promise<any>;

function piChunkCandidates(): string[] {
  // out/figmaSidecar.js → out/pi/pi.mjs (bundled host); the tsc build of this
  // module lives in out/ too, so the same first candidate covers tests.
  return [
    path.join(__dirname, "pi", "pi.mjs"),
    path.join(__dirname, "..", "pi", "pi.mjs"),
    path.join(__dirname, "..", "..", "out", "pi", "pi.mjs"),
  ];
}

async function loadPi(): Promise<any> {
  if (piModule) {
    return piModule;
  }
  const entry = piChunkCandidates().find((candidate) =>
    fs.existsSync(candidate)
  );
  if (!entry) {
    throw new Error(
      "Pi runtime is not built: out/pi/pi.mjs is missing (looked in " +
        piChunkCandidates().join(", ") +
        "). Run `npm run compile` (bundle-pi step) and reload the plugin."
    );
  }
  try {
    piModule = await importEsm(pathToFileURL(entry).href);
  } catch (error) {
    throw new Error(
      `Pi runtime failed to load (${entry}): ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  return piModule;
}

// ---------------------------------------------------------------------------
// Provider context (models.json + ModelRuntime) — one per wire config
// ---------------------------------------------------------------------------

type ProviderConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  apiModelId: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  promptCache: boolean;
  vision: boolean;
};

type FigmaPiContext = {
  pi: any;
  runtime: any;
  agentDir: string;
  modelsPath: string;
};

type WireContext = {
  promise: Promise<FigmaPiContext>;
  /** Model catalog written into this wire's models.json. */
  models: Record<string, unknown>;
  lastUsedAt: number;
  modelsPath: string;
};

const contextsByWire = new Map<string, WireContext>();

function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

/** Base URL + API key: the values baked into models.json at context build. */
function wireFingerprint(cfg: ProviderConfig): string {
  return shortHash(`${cfg.baseUrl}\n${cfg.apiKey}`);
}

function buildModelEntry(cfg: ProviderConfig): Record<string, unknown> {
  const contextWindow = resolveModelContextWindow(
    cfg.model,
    cfg.contextWindow,
    DEFAULT_CONTEXT_WINDOW
  );
  const maxOutputTokens = resolveModelRequestMaxTokens(
    cfg.model,
    cfg.maxOutputTokens
  );
  return {
    id: cfg.apiModelId,
    name: cfg.model || cfg.apiModelId,
    ...(Number.isFinite(contextWindow) && contextWindow > 0
      ? { contextWindow }
      : {}),
    ...(maxOutputTokens ? { maxTokens: maxOutputTokens } : {}),
    // Do not advertise reasoning — Anthropic-shaped thinking breaks LiteLLM
    // (the original adapter needed the same rule).
    reasoning: false,
    input: cfg.vision ? ["text", "image"] : ["text"],
    ...(cfg.promptCache
      ? {
          compat: {
            cacheControlFormat: "anthropic",
            promptCacheKeyMode: "enabled",
          },
        }
      : {}),
  };
}

function writeModelsJson(
  modelsPath: string,
  baseUrl: string,
  apiKey: string,
  models: Record<string, unknown>
): void {
  const providers = {
    [PI_PROVIDER_ID]: {
      name: "Harbor Figma",
      baseUrl,
      api: "openai-completions",
      apiKey: apiKey || "no-key",
      authHeader: true,
      models: Object.values(models),
    },
  };
  fs.mkdirSync(path.dirname(modelsPath), { recursive: true });
  fs.writeFileSync(modelsPath, JSON.stringify({ providers }, null, 2), "utf8");
}

function figmaPiAgentDir(): string {
  const home =
    process.env.HARBOR_FIGMA_HOME ||
    path.join(os.homedir(), ".harbor", "figma");
  return path.join(home, "pi");
}

/** Drop the oldest wire context; live sessions keep their own runtime refs. */
function evictStaleContexts(keepWire: string): void {
  while (contextsByWire.size > MAX_WIRE_CONTEXTS) {
    let victim: string | undefined;
    let victimAt = Infinity;
    for (const [key, value] of contextsByWire) {
      if (key === keepWire) continue;
      if (value.lastUsedAt < victimAt) {
        victim = key;
        victimAt = value.lastUsedAt;
      }
    }
    if (!victim) break;
    contextsByWire.delete(victim);
  }
}

/**
 * Context for one provider wire config (base URL + key). The model catalog is
 * merged per wire, so switching models between chats does not rebuild the
 * runtime; a real param change rewrites models.json and recreates the runtime
 * (sessions already running keep the runtime they were created with).
 */
async function ensureContext(cfg: ProviderConfig): Promise<FigmaPiContext> {
  const wireFp = wireFingerprint(cfg);
  let entry = contextsByWire.get(wireFp);
  if (!entry) {
    const agentDir = path.join(figmaPiAgentDir(), wireFp);
    const modelsPath = path.join(agentDir, "models.json");
    const models: Record<string, unknown> = {
      [cfg.apiModelId]: buildModelEntry(cfg),
    };
    const promise = (async (): Promise<FigmaPiContext> => {
      const pi = await loadPi();
      fs.mkdirSync(agentDir, { recursive: true });
      writeModelsJson(modelsPath, cfg.baseUrl, cfg.apiKey, models);
      const runtime = await pi.ModelRuntime.create({
        modelsPath,
        refreshOnCreate: false,
      });
      return { pi, runtime, agentDir, modelsPath };
    })();
    entry = {
      promise,
      models,
      lastUsedAt: Date.now(),
      modelsPath,
    };
    contextsByWire.set(wireFp, entry);
    evictStaleContexts(wireFp);
  }
  entry.lastUsedAt = Date.now();

  let ctx: FigmaPiContext;
  try {
    ctx = await entry.promise;
  } catch (error) {
    contextsByWire.delete(wireFp);
    throw error;
  }

  const nextEntry = buildModelEntry(cfg);
  const prevEntry = entry.models[cfg.apiModelId];
  if (JSON.stringify(prevEntry) !== JSON.stringify(nextEntry)) {
    entry.models[cfg.apiModelId] = nextEntry;
    writeModelsJson(entry.modelsPath, cfg.baseUrl, cfg.apiKey, entry.models);
    try {
      const pi = ctx.pi;
      const runtime = await pi.ModelRuntime.create({
        modelsPath: entry.modelsPath,
        refreshOnCreate: false,
      });
      ctx = { ...ctx, runtime };
      entry.promise = Promise.resolve(ctx);
    } catch {
      // Keep the previous runtime — sessions built on it still work; the next
      // session creation retries the refresh.
    }
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Turn helpers
// ---------------------------------------------------------------------------

function countTurnToolCalls(
  turnToolCalls: readonly unknown[] | undefined
): number {
  return Array.isArray(turnToolCalls) ? turnToolCalls.length : 0;
}

function mergeAssistantFromTurnResult(
  assistantText: string,
  turnResult: { text?: string } | undefined
): string {
  const fromResult = String(turnResult?.text || "").trim();
  if (!fromResult) {
    return assistantText;
  }
  if (!assistantText.trim()) {
    return fromResult;
  }
  if (assistantText.includes(fromResult)) {
    return assistantText;
  }
  return assistantText;
}

/** The host can finish with no streamed text — surface that to the UI. */
function resolveSilentTurnFailure(input: {
  assistantText: string;
  lastStatus: string;
  turnError: string;
  canvasToolSteps: number;
  toolCallCount: number;
}): string | undefined {
  if (input.assistantText.trim()) {
    return undefined;
  }
  if (input.turnError.trim()) {
    return input.turnError.trim();
  }
  if (input.lastStatus === "failed") {
    return (
      "Turn failed — check Settings → provider (base URL, API key, model). " +
      "If the host was updated: npm run figma:host:ensure, then reload the Figma plugin."
    );
  }
  const toolActivity = input.canvasToolSteps + input.toolCallCount;
  if (toolActivity === 0) {
    const finished =
      input.lastStatus === "completed" ||
      input.lastStatus === "idle" ||
      !input.lastStatus;
    if (finished) {
      return (
        "Model returned an empty response (no text, no tools). " +
        "Try again, pick another model, or verify provider base URL and model id in Settings."
      );
    }
  }
  return undefined;
}

/** MiMo / Xiaomi APIs often reject follow-up turns that carry tool-call history. */
function providerPrefersColdTurns(baseUrl: string, model: string): boolean {
  const blob = `${String(baseUrl || "")} ${String(model || "")}`.toLowerCase();
  return /xiaomi|mimo|xiaomimimo/.test(blob);
}

function resolveFigmaMaxParallelTools(baseUrl: string, model: string): number {
  if (providerPrefersColdTurns(baseUrl, model)) {
    return 1;
  }
  return FIGMA_MAX_PARALLEL_TOOLS;
}

export function isLikelyProviderParamError(text: string): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  if (lower === "param incorrect" || lower.includes("param incorrect")) {
    return true;
  }
  if (/invalid parameter|invalid_request|upstream 400\b/.test(lower)) {
    return true;
  }
  return false;
}

export function formatProviderParamErrorMessage(
  model: string,
  baseUrl: string
): string {
  const cold = providerPrefersColdTurns(baseUrl, model);
  const modelHint = String(model || "").trim() || "(model id)";
  let msg =
    `Provider rejected the request ("Param Incorrect"). ` +
    `Check Settings → provider: base URL, API key, and model id (${modelHint}).`;
  if (cold) {
    msg +=
      " MiMo/Xiaomi often needs the exact model slug from the provider docs " +
      "(e.g. mimo-v2.5-pro on the matching token-plan base URL).";
  }
  return msg;
}

function modelIdForApi(modelId: string): string {
  const id = String(modelId || "");
  if (id.indexOf("/") === -1) {
    return id;
  }
  return id.slice(id.lastIndexOf("/") + 1);
}

function figmaWorkspaceRoot(): string {
  return (
    process.env.HARBOR_FIGMA_WORKSPACE ||
    path.join(os.homedir(), ".harbor", "figma", "workspace")
  );
}

/** Expand `/figma-*` commands from workspace, repo, or bundled out/figma-commands. */
async function resolveFigmaUserText(text: string, cwd: string): Promise<string> {
  const trimmed = String(text || "").trim();
  const fromWorkspace = await expandUserSlashCommand(trimmed, cwd);
  if (fromWorkspace) {
    return fromWorkspace.prompt;
  }
  const fromRepo = await expandUserSlashCommand(
    trimmed,
    path.join(__dirname, "..")
  );
  if (fromRepo) {
    return fromRepo.prompt;
  }
  const match = trimmed.match(/^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i);
  if (!match || !String(match[1] || "").toLowerCase().startsWith("figma-")) {
    return trimmed;
  }
  const name = String(match[1] || "").toLowerCase();
  const args = String(match[2] || "").trim();
  const bundledDir = path.join(__dirname, "figma-commands");
  const bundledPath = path.join(bundledDir, `${name}.md`);
  try {
    const raw = await fs.promises.readFile(bundledPath, "utf8");
    const template = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
    if (!template) {
      return trimmed;
    }
    return template.includes("$ARGUMENTS")
      ? template.replace(/\$ARGUMENTS/g, args)
      : args
        ? `${template}\n\n${args}`
        : template;
  } catch {
    return trimmed;
  }
}

/** Per-chat session fingerprint — a change recreates the live session. */
export function sessionFingerprint(params: {
  mode: string;
  model: string;
  baseUrl: string;
  promptCache: boolean;
}): string {
  return [
    String(params.mode || "").toLowerCase(),
    String(params.model || ""),
    String(params.baseUrl || "").replace(/\/+$/, ""),
    params.promptCache ? "pc1" : "pc0",
  ].join("|");
}

function isUnusableSessionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || "");
  return /session_not_found|session_run_in_progress|already processing|not found|unknown session/i.test(
    msg
  );
}

async function disposeSession(session: any): Promise<void> {
  if (!session) return;
  try {
    // Bounded: an abort of a stuck run must not hang /v1/discardChat.
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => resolve(), 1500);
      (timer as unknown as { unref?: () => void }).unref?.();
      Promise.resolve()
        .then(() => session.abort?.())
        .catch(() => undefined)
        .then(() => {
          clearTimeout(timer);
          resolve();
        });
    });
  } catch {
    /* already gone */
  }
  try {
    session.dispose?.();
  } catch {
    /* ignore */
  }
}

async function discardLiveChat(chatId: string): Promise<void> {
  const id = String(chatId || "").trim();
  if (!id) return;
  const live = liveByChatId.get(id);
  if (!live) return;
  liveByChatId.delete(id);
  await disposeSession(live.session);
}

function enforceLiveCap(keepChatId: string): void {
  if (liveByChatId.size <= FIGMA_LIVE_SESSION_CAP) return;
  const entries = [...liveByChatId.entries()]
    .filter(([id]) => id !== keepChatId)
    .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt);
  const overflow = liveByChatId.size - FIGMA_LIVE_SESSION_CAP;
  for (let i = 0; i < overflow && i < entries.length; i++) {
    void discardLiveChat(entries[i][0]);
  }
}

/** Live session bookkeeping — exported for tests. */
export function liveFigmaChatCount(): number {
  return liveByChatId.size;
}

export function hasLiveFigmaChat(chatId: string): boolean {
  return liveByChatId.has(String(chatId || ""));
}

function resolveFigmaVision(params: FigmaTurnParams): boolean {
  // Flash-tier accepts pixels but invents UI content — route through the
  // vision helper instead (same as IDE resolveModelNeedsVisionHelper).
  const caps = resolveModelCapabilities(params.model);
  if (caps.weakVision) {
    return false;
  }
  if (params.supportsVision === true) return true;
  if (params.supportsVision === false) {
    // Still honor id heuristics when Settings left the flag off for a known
    // vision model (same rationale as IDE resolveModelSupportsVision).
    return caps.supportsVision;
  }
  return caps.supportsVision;
}

/** data: URL → Pi `ImageContent` (Pi re-encodes `data` as base64 itself). */
function toPiImage(dataUrl: string): PiImageContent | undefined {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(String(dataUrl || ""));
  if (!match) {
    return undefined;
  }
  return { type: "image", data: match[2], mimeType: match[1] };
}

function toolLabel(name: string, args: Record<string, unknown>): string {
  if (name === "figma_set_prototype_flow" && args.links) {
    const n = Array.isArray(args.links) ? args.links.length : 0;
    if (n > 0) {
      return `Prototype flow (${n})`;
    }
  }
  if (name === "figma_apply_edits" && Array.isArray(args.edits)) {
    const n = args.edits.length;
    if (n > 0) {
      return `Apply edits (${n})`;
    }
  }
  const map: Record<string, string> = {
    figma_list_children: "List children",
    figma_apply_to_children: "Edit children batch",
    figma_nudge_nodes: "Nudge nodes",
    figma_inspect_node: "Inspect node",
    figma_focus_node: "Focus node",
    figma_list_frames: "List frames",
    figma_get_reactions: "Get reactions",
    figma_set_name: "Rename",
    figma_set_text: "Set text",
    figma_set_fills: "Set fills",
    figma_set_auto_layout: "Auto layout",
    figma_set_prototype_link: "Prototype link",
    figma_set_prototype_flow: "Prototype flow",
    figma_clear_reactions: "Clear reactions",
    figma_create_node: "Create node",
    figma_duplicate_node: "Duplicate",
    figma_delete_node: "Delete",
    figma_set_geometry: "Set geometry",
    figma_reparent_node: "Reparent",
    figma_set_opacity: "Set opacity",
    figma_set_corner_radius: "Corner radius",
    figma_copy_styles: "Copy styles",
    figma_set_stroke: "Set stroke",
    figma_set_font: "Set font",
    figma_apply_edits: "Apply edits",
    figma_list_components: "List components",
    figma_list_variables: "List variables",
    figma_list_fonts: "List fonts",
    figma_swap_component: "Swap component",
    figma_bind_variable: "Bind variable",
    figma_subtree_summary: "Subtree summary",
    figma_style_audit: "Style audit",
    figma_normalize_styles: "Normalize styles",
    figma_smart_duplicate: "Smart duplicate",
    skills: "Load skill",
  };
  const base = map[name] || name;
  const bits: string[] = [];
  const push = (value: unknown, max = 40) => {
    const s = String(value ?? "").trim();
    if (!s) return;
    bits.push(s.length > max ? s.slice(0, max - 1) + "…" : s);
  };
  if (args.type != null) push(args.type, 16);
  if (args.name != null) push(args.name, 28);
  if (args.styleFromId != null) push("style←" + String(args.styleFromId), 28);
  if (args.fromNodeId != null && args.toNodeId != null) {
    push(String(args.fromNodeId) + "→" + String(args.toNodeId), 36);
  }
  if (args.characters != null) push(`“${String(args.characters)}”`, 32);
  if (args.nodeId != null) push(args.nodeId, 24);
  if (Array.isArray(args.nodeIds) && args.nodeIds.length) {
    push(`${args.nodeIds.length} nodes`, 16);
  }
  if (args.parentId != null) push(`in ${String(args.parentId)}`, 28);
  if (args.destinationId != null) push(`→ ${String(args.destinationId)}`, 28);
  if (args.width != null || args.height != null) {
    push(`${args.width ?? "?"}×${args.height ?? "?"}`, 16);
  }
  return bits.length ? `${base}: ${bits.join(" · ")}` : base;
}

function buildUserPrompt(
  params: FigmaTurnParams,
  opts: { includeHistory: boolean; fullSelection?: boolean }
): string {
  const userPrompt = String(params.userText || "").trim() || "(empty)";
  // For follow-up turns on a reused session, skip the full selection JSON —
  // the model already has it from the prior turn. Send only a brief ref.
  if (opts.fullSelection === false && params.selection) {
    const sel = params.selection as {
      primaryNodeId?: string;
      selectedCount?: number;
      fileName?: string;
    };
    const ref = sel.primaryNodeId
      ? `[Selection: node ${sel.primaryNodeId}${
          sel.selectedCount ? `, ${sel.selectedCount} root(s)` : ""
        }]`
      : "";
    return ref ? `${userPrompt}\n\n${ref}` : userPrompt;
  }
  const selectionBlock = buildSelectionContextText(params.selection);
  let full = `${userPrompt}\n\n${selectionBlock}`;
  if (opts.includeHistory) {
    const historyBlock =
      Array.isArray(params.history) && params.history.length
        ? params.history
            .slice(-12)
            .map((m) => `${m.role}: ${String(m.text || "").slice(0, 2000)}`)
            .join("\n")
        : "";
    if (historyBlock) {
      full = `Recent chat (for context):\n${historyBlock}\n\n---\n\n${full}`;
    }
  }
  return full;
}

function textOfPiMessage(message: any): string {
  if (!message || !Array.isArray(message.content)) return "";
  return message.content
    .filter((block: any) => block?.type === "text")
    .map((block: any) => block.text)
    .join("");
}

function textOfToolResult(result: any): string {
  const content = result?.content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block: any) => block?.type === "text")
    .map((block: any) => String(block.text || ""))
    .join("\n");
}

function argsFromInput(input: unknown): Record<string, unknown> {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

/**
 * Bounded concurrency for canvas RPCs — max 8 in flight, 1 for cold-turn
 * providers.
 */
function createSemaphore(
  limit: number
): <T>(fn: () => Promise<T>) => Promise<T> {
  const max = Math.max(1, limit);
  let active = 0;
  const waiters: Array<() => void> = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= max) {
      // Wait for release() to hand the slot over, then take it over.
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await fn();
    } finally {
      const next = waiters.shift();
      if (next) {
        next(); // transfer the slot to the next waiter
      } else {
        active -= 1;
      }
    }
  };
}

/**
 * MiMo / Xiaomi wire quirk (reasoning_content passthrough) — the same fetch
 * wrap, re-applied when the turn's provider changes.
 */
let mimoFetchKey = "";
/** The pristine fetch captured before the first MiMo wrap. */
let mimoBaseFetch: typeof fetch | undefined;
function ensureProviderFetch(model: string, baseUrl: string): void {
  const key = isMiMoModelOrUrl(model, baseUrl)
    ? `${model}|${String(baseUrl || "")}`
    : "";
  if (key === mimoFetchKey) return;
  // Restore the fetch we wrapped before wrapping for the new provider, so a
  // non-MiMo turn after a MiMo turn unwraps instead of stacking wrappers.
  const base = mimoBaseFetch || globalThis.fetch.bind(globalThis);
  globalThis.fetch = key
    ? wrapFetchForMiMoCompat(base, { model, baseUrl })
    : base;
  mimoBaseFetch = base;
  mimoFetchKey = key;
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

async function createLiveSession(
  ctx: FigmaPiContext,
  model: any,
  input: {
    mode: string;
    language?: string;
    cwd: string;
    rpcHolder: { rpc: FigmaToolRpc };
    fingerprint: string;
  }
): Promise<LiveFigmaChat> {
  const { pi } = ctx;
  const cwd = input.cwd;
  const skillDirs = resolveFigmaSkillDirectories();
  const resourceLoader = new pi.DefaultResourceLoader({
    cwd,
    agentDir: ctx.agentDir,
    // No MCP servers and no IDE approvals in the Figma host.
    extensionFactories: [],
    disabledBuiltinExtensions: ["mcp"],
    ...(skillDirs.length ? { additionalSkillPaths: skillDirs } : {}),
    noSkills: skillDirs.length === 0,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: false,
    appendSystemPrompt: [designSystemPrompt(input.mode, input.language)],
  });
  await resourceLoader.reload();

  // Canvas tools execute in the plugin over the HTTP RPC; read tools for
  // Ask/Plan, read + write for Agent.
  const canvasTools = createFigmaCanvasPiTools(
    (name, args) => input.rpcHolder.rpc(name, args),
    input.mode
  );
  // Explicit allowlist: IDE builtins (read/bash/edit/write) stay out of the
  // Figma host — only canvas tools and the skills tool are declared.
  const tools = ["skills", ...canvasTools.map((tool) => tool.name)];

  const created = await pi.createAgentSession({
    cwd,
    agentDir: ctx.agentDir,
    modelRuntime: ctx.runtime,
    model,
    resourceLoader,
    sessionManager: pi.SessionManager.inMemory(cwd),
    tools,
    customTools: canvasTools,
  });
  try {
    await created.session.bindExtensions({});
  } catch {
    // MCP tools stay unavailable if the extension runtime cannot bind.
  }
  return {
    session: created.session,
    fingerprint: input.fingerprint,
    rpcHolder: input.rpcHolder,
    lastUsedAt: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// The turn
// ---------------------------------------------------------------------------

/**
 * Run one Figma chat turn through Pi (local).
 * With chatId: interactive session — follow-ups keep prior tool memory.
 */
export async function runFigmaPiTurn(
  params: FigmaTurnParams
): Promise<string> {
  const mode = String(params.agentMode || "ask").toLowerCase();
  const cwd = figmaWorkspaceRoot();
  const chatId = String(params.chatId || "").trim();
  const persistSession = Boolean(chatId);
  const promptCache = params.promptCache === true;
  const fingerprint = sessionFingerprint({
    mode,
    model: params.model,
    baseUrl: params.baseUrl || "",
    promptCache,
  });
  const coldTurnProvider = providerPrefersColdTurns(
    params.baseUrl || "",
    params.model
  );
  const maxParallelTools = resolveFigmaMaxParallelTools(
    params.baseUrl || "",
    params.model
  );
  const apiModelId = modelIdForApi(params.model);
  const seesImages = resolveFigmaVision(params);
  ensureProviderFetch(params.model, params.baseUrl || "");

  const maybeRetryTurn = (): Promise<string> | undefined => {
    if (params._retriedOnce || params.signal?.aborted) {
      return undefined;
    }
    return runFigmaPiTurn({
      ...params,
      resetSession: true,
      _retriedOnce: true,
    });
  };

  let assistantText = "";
  let stepSeq = 0;
  const turnStartedAt = Date.now();
  let ttftMs: number | undefined;
  let ttftReported = false;
  let lastStatus = "";
  let turnError = "";
  let piToolSteps = 0;
  const turnToolCalls: string[] = [];
  const toolStartedAt = new Map<string, number>();

  const emit = (event: FigmaTurnEvent) => {
    try {
      params.onEvent(event);
    } catch {
      /* ignore UI handler errors */
    }
  };

  const noteTtft = () => {
    if (ttftReported) return;
    ttftMs = Date.now() - turnStartedAt;
    ttftReported = true;
    emit({ type: "timing", ttftMs });
  };

  const wrapRpc = (rpc: FigmaToolRpc): FigmaToolRpc => {
    return async (name, args) => {
      stepSeq += 1;
      const stepId = `figma-tool-${stepSeq}`;
      const label = toolLabel(name, args);
      const toolStartedAtMs = Date.now();
      emit({
        type: "step",
        stepId,
        name,
        label,
        status: "running",
      });
      try {
        const result = await rpc(name, args);
        emit({
          type: "step",
          stepId,
          name,
          label,
          status: "ok",
          durationMs: Date.now() - toolStartedAtMs,
        });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit({
          type: "step",
          stepId,
          name,
          label,
          status: "error",
          error: message,
          durationMs: Date.now() - toolStartedAtMs,
        });
        throw error;
      }
    };
  };

  if (persistSession && (params.resetSession || params._retriedOnce)) {
    await discardLiveChat(chatId);
  }

  let live =
    persistSession && !params._retriedOnce
      ? liveByChatId.get(chatId)
      : undefined;
  if (live && live.fingerprint !== fingerprint) {
    await discardLiveChat(chatId);
    live = undefined;
  }
  if (coldTurnProvider && live) {
    await discardLiveChat(chatId);
    live = undefined;
  }

  const rpcHolder = live?.rpcHolder || { rpc: wrapRpc(params.invokeTool) };
  // Fresh per-turn concurrency budget + step instrumentation; the holder is
  // shared with the session's tools, so a follow-up rebinds without a rebuild.
  const gateRpc = createSemaphore(maxParallelTools);
  rpcHolder.rpc = wrapRpc((name, args) =>
    gateRpc(() => params.invokeTool(name, args))
  );

  const userImages: PiImageContent[] = [];
  if (seesImages) {
    const preview = String(params.previewPngDataUrl || "").trim();
    const image = preview.startsWith("data:image/")
      ? toPiImage(preview)
      : undefined;
    if (image) {
      userImages.push(image);
    }
  }

  // Expand user slash commands (~/.harbor/commands, repo .harbor/commands).
  let userText = String(params.userText || "").trim();
  try {
    userText = await resolveFigmaUserText(userText, cwd);
  } catch {
    /* ignore missing commands dir */
  }

  let reusedSession = Boolean(live) && !coldTurnProvider;
  // Follow-up on a live session: only new user text + brief selection ref +
  // the condensed follow-up instructions (Pi bakes the system prompt when the
  // session is created, so it rides the user message on later turns).
  // Cold start: include full selection JSON + truncated text history.
  const basePrompt = buildUserPrompt(
    { ...params, userText },
    {
      includeHistory: !reusedSession,
      fullSelection: !reusedSession,
    }
  );
  const userPrompt = reusedSession
    ? `${designSystemPromptFollowUp(mode, params.language)}\n\n${basePrompt}`
    : basePrompt;

  const providerCfg: ProviderConfig = {
    baseUrl: String(params.baseUrl || "").replace(/\/+$/, ""),
    apiKey: params.apiKey || "",
    model: params.model,
    apiModelId,
    contextWindow: params.contextWindow,
    maxOutputTokens: params.maxOutputTokens,
    promptCache,
    vision: seesImages,
  };

  const onSessionEvent = (event: any) => {
    switch (event?.type) {
      case "message_start":
        if (event.message?.role === "assistant") {
          assistantText = "";
        }
        break;
      case "message_update": {
        if (event.message?.role !== "assistant") break;
        const full = textOfPiMessage(event.message);
        const delta = full.startsWith(assistantText)
          ? full.slice(assistantText.length)
          : "";
        if (delta) {
          noteTtft();
          assistantText = full;
          emit({ type: "assistantDelta", text: delta });
        }
        break;
      }
      case "message_end": {
        if (event.message?.role !== "assistant") break;
        const full = textOfPiMessage(event.message);
        assistantText = mergeAssistantFromTurnResult(assistantText, {
          text: full,
        });
        const stopReason = String(event.message.stopReason || "");
        if (stopReason === "error") {
          turnError = String(
            event.message.errorMessage || turnError || "Model turn failed"
          );
          lastStatus = "failed";
          emit({ type: "status", text: "failed" });
        } else if (stopReason === "aborted") {
          lastStatus = "aborted";
        } else if (stopReason) {
          lastStatus = "completed";
        }
        break;
      }
      case "tool_execution_start": {
        const name = String(event.toolName || "tool");
        // Canvas steps come from wrapRpc — skip to avoid duplicate cards.
        if (name.startsWith("figma_")) break;
        piToolSteps += 1;
        const stepId = String(event.toolCallId || `pi-tool-${piToolSteps}`);
        turnToolCalls.push(stepId);
        toolStartedAt.set(stepId, Date.now());
        emit({
          type: "step",
          stepId,
          name,
          label: toolLabel(name, argsFromInput(event.args)),
          status: "running",
        });
        break;
      }
      case "tool_execution_end": {
        const name = String(event.toolName || "tool");
        if (name.startsWith("figma_")) break;
        const stepId = String(event.toolCallId || `pi-tool-${piToolSteps}`);
        const startedAt = toolStartedAt.get(stepId) ?? Date.now();
        toolStartedAt.delete(stepId);
        const errMsg = event.isError
          ? textOfToolResult(event.result) || "Tool failed"
          : "";
        emit({
          type: "step",
          stepId,
          name,
          label: toolLabel(name, argsFromInput(event.args)),
          status: errMsg ? "error" : "ok",
          error: errMsg || undefined,
          durationMs:
            typeof event.durationMs === "number"
              ? event.durationMs
              : Date.now() - startedAt,
        });
        break;
      }
      default:
        break;
    }
  };

  const promptOnce = async (session: any): Promise<void> => {
    const off = session.subscribe(onSessionEvent);
    try {
      await session.prompt(userPrompt, {
        ...(userImages.length ? { images: userImages } : {}),
        // Slash commands were expanded host-side; keep the text verbatim.
        expandPromptTemplates: false,
      });
    } finally {
      try {
        off?.();
      } catch {
        /* already gone */
      }
    }
  };

  let newSession: any;
  const onAbort = () => {
    const session = live?.session || newSession;
    void Promise.resolve(session?.abort?.()).catch(() => undefined);
  };
  if (params.signal) {
    if (params.signal.aborted) {
      onAbort();
    } else {
      params.signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  let stored = false;
  try {
    const ctx = await ensureContext(providerCfg);
    const model =
      ctx.runtime.getModel(PI_PROVIDER_ID, apiModelId) ||
      ctx.runtime.getModel(PI_PROVIDER_ID, params.model);
    if (!model) {
      throw new Error(
        `Pi runtime: model «${params.model}» was not found for the configured ` +
          "provider. Check Settings → provider (base URL and model id)."
      );
    }

    emit({ type: "status", text: reusedSession ? "pi-continue" : "pi" });

    if (reusedSession && live) {
      try {
        await promptOnce(live.session);
      } catch (error) {
        if (params.signal?.aborted) {
          const durationMs = Date.now() - turnStartedAt;
          emit({ type: "done", text: assistantText, ttftMs, durationMs });
          return assistantText;
        }
        if (!isUnusableSessionError(error)) {
          throw error;
        }
        // Queued on a busy/stuck session — discard and cold-start.
        await discardLiveChat(chatId);
        reusedSession = false;
        live = undefined;
      }
    }

    if (!reusedSession) {
      const created = await createLiveSession(ctx, model, {
        mode,
        language: params.language,
        cwd,
        rpcHolder,
        fingerprint,
      });
      newSession = created.session;
      await promptOnce(newSession);
    } else if (live) {
      live.lastUsedAt = Date.now();
    }

    const failureMessage = resolveSilentTurnFailure({
      assistantText,
      lastStatus,
      turnError,
      canvasToolSteps: stepSeq,
      toolCallCount: countTurnToolCalls(turnToolCalls),
    });
    if (failureMessage) {
      const retry = maybeRetryTurn();
      if (retry) {
        return retry;
      }
      throw new Error(failureMessage);
    }

    if (isLikelyProviderParamError(assistantText)) {
      const retry = maybeRetryTurn();
      if (retry) {
        return retry;
      }
      throw new Error(
        formatProviderParamErrorMessage(params.model, params.baseUrl || "")
      );
    }

    if (persistSession) {
      const sessionToStore = reusedSession && live ? live.session : newSession;
      if (sessionToStore) {
        liveByChatId.set(chatId, {
          session: sessionToStore,
          fingerprint,
          rpcHolder,
          lastUsedAt: Date.now(),
        });
        stored = true;
        enforceLiveCap(chatId);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (params.signal?.aborted) {
      const durationMs = Date.now() - turnStartedAt;
      emit({ type: "done", text: assistantText, ttftMs, durationMs });
      return assistantText;
    }
    if (isLikelyProviderParamError(message)) {
      const retry = maybeRetryTurn();
      if (retry) {
        return retry;
      }
      throw new Error(
        formatProviderParamErrorMessage(params.model, params.baseUrl || "")
      );
    }
    throw new Error(message);
  } finally {
    params.signal?.removeEventListener("abort", onAbort);
    // A session that never made it into the live map must not leak: failed
    // turns and chat-less (single-shot) turns dispose it here.
    if (newSession && !stored) {
      void disposeSession(newSession);
    }
  }

  const durationMs = Date.now() - turnStartedAt;
  emit({ type: "timing", ttftMs, durationMs });
  emit({ type: "done", text: assistantText, ttftMs, durationMs });
  return assistantText;
}

/** Drop a Figma chat's live Pi session (agent deleted / regenerate). */
export async function discardFigmaPiChatSession(
  chatId: string
): Promise<void> {
  await discardLiveChat(chatId);
}
