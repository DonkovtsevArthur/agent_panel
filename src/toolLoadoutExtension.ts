/**
 * Host wiring for the tool loadout (`src/toolLoadout.ts`):
 *
 * - `tools_activate` — extraTool that turns optional tools on for the session;
 * - `harbor.tool-loadout` — a `beforeModel` extension that narrows the tool
 *   declarations of every request to core + activated, and gives `tools_activate`
 *   its catalog description.
 *
 * Only declarations change, per request: the registered tool set never changes,
 * so the session is not recreated, approvals keep running on the real tool
 * names and activation never asks for a confirmation. Sub-agents keep their own
 * tool set (same rule as the context breakdown extension).
 */
import type { ContextToolDef } from "./contextBreakdown";
import {
  TOOL_ACTIVATE_TOOL,
  activateTools,
  buildActivateToolDescription,
  createToolLoadoutState,
  deferredToolDefs,
  describeActivation,
  describeLoadoutCatalog,
  narrowDeclaredTools,
  toolsActivateInputSchema,
  type ToolLoadoutState,
} from "./toolLoadout";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const HARBOR_TOOL_LOADOUT_EXTENSION_NAME = "harbor.tool-loadout";

/** One loadout state per session (created at session start). */
const statesBySession = new Map<string, ToolLoadoutState>();

export function createSessionToolLoadout(sessionId: string): ToolLoadoutState {
  const state = createToolLoadoutState("harbor");
  const key = String(sessionId || "").trim();
  if (key) {
    statesBySession.set(key, state);
  }
  return state;
}

export function disposeSessionToolLoadout(sessionId: string): void {
  const key = String(sessionId || "").trim();
  if (key) {
    statesBySession.delete(key);
  }
}

export function getSessionToolLoadout(
  sessionId: string
): ToolLoadoutState | undefined {
  return statesBySession.get(String(sessionId || "").trim());
}

/** Register a loadout state the runtime built itself (the Pi runner does). */
export function setSessionToolLoadout(
  sessionId: string,
  state: ToolLoadoutState
): void {
  const key = String(sessionId || "").trim();
  if (key) {
    statesBySession.set(key, state);
  }
}

/** Schemas the loadout keeps out of the request (Context popover input). */
export function listHarborDeferredSystemTools(sessionId: string): ContextToolDef[] {
  const state = getSessionToolLoadout(sessionId);
  return state ? (deferredToolDefs(state) as ContextToolDef[]) : [];
}

type BeforeModelContext = {
  snapshot?: { parentAgentId?: string };
  request?: { tools?: unknown };
};

export function createHarborToolLoadoutExtension(state: ToolLoadoutState): {
  name: string;
  manifest: { capabilities: string[] };
  hooks: { beforeModel: (context: BeforeModelContext) => { tools: unknown[] } | undefined };
} {
  return {
    name: HARBOR_TOOL_LOADOUT_EXTENSION_NAME,
    manifest: { capabilities: ["hooks"] },
    hooks: {
      beforeModel(context) {
        // Spawned sub-agents configure their own tools — never narrow them.
        if (context.snapshot?.parentAgentId) {
          return undefined;
        }
        const tools = Array.isArray(context.request?.tools)
          ? (context.request?.tools as { name: string; description?: unknown }[])
          : [];
        if (!tools.length) {
          return undefined;
        }
        try {
          return { tools: narrowDeclaredTools(tools, state) };
        } catch {
          // Loadout is an optimization — never break the model call.
          return undefined;
        }
      },
    },
  };
}

/**
 * Merge the extension into a session `extensions` array (idempotent).
 * Prepended on purpose: it must run before `harbor.context-breakdown`, so the
 * «Context» popover measures the narrowed list that is actually sent.
 */
export function withHarborToolLoadoutExtension(
  prior: unknown,
  state: ToolLoadoutState
): unknown[] {
  const list = Array.isArray(prior) ? [...prior] : [];
  const filtered = list.filter(
    (entry) =>
      !entry ||
      typeof entry !== "object" ||
      String((entry as { name?: unknown }).name || "") !==
        HARBOR_TOOL_LOADOUT_EXTENSION_NAME
  );
  filtered.unshift(createHarborToolLoadoutExtension(state));
  return filtered;
}

/**
 * The `tools_activate` extraTool. Its request-level description is rewritten by
 * the loadout extension (catalog of the session's optional tools) — the text
 * here is only the fallback before the first request is built.
 */
export function createToolActivateTool(
  createTool: CreateTool,
  state: ToolLoadoutState
): unknown {
  return createTool({
    name: TOOL_ACTIVATE_TOOL,
    description: buildActivateToolDescription(state),
    inputSchema: toolsActivateInputSchema(),
    execute: async (input: unknown) => {
      const params = (input || {}) as { names?: unknown; list?: unknown };
      if (params.list === true) {
        return describeLoadoutCatalog(state);
      }
      return describeActivation(activateTools(state, params.names));
    },
  });
}
