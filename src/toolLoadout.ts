/**
 * Tool loadout on demand — the agent itself picks which optional tools it
 * needs for the task instead of carrying every tool schema in every request.
 *
 * How it works (both runtimes):
 * - A small policy table splits the tool set into core (always declared) and
 *   optional (declared only after `tools_activate` names them). The policy is
 *   conservative: the hot path and the finish protocol stay direct, only the
 *   situational tail is opt-in.
 * - `tools_activate` is always declared; its description carries a compact
 *   catalog of the optional tools (name — one line), so the model knows what it
 *   can turn on. Activation is sticky for the session, so after the one-time
 *   activation the request (and the prompt cache prefix) stays stable.
 * - Host request rewrite: declarations are narrowed per request by the
 *   `harbor.tool-loadout` `beforeModel` extension (`src/toolLoadoutExtension.ts`); the registered
 *   tool set never changes, so the session is not recreated and approvals keep
 *   running on the real tool names.
 * - Pi: `session.setActiveToolsByName()` toggles the active set
 *   (`src/runtime/piTurnRunner.ts`).
 *
 * Pure and vscode-free (unit-tested in tests/toolLoadout.test.js).
 */

/** The meta tool the model uses to turn optional tools on. */
export const TOOL_ACTIVATE_TOOL = "tools_activate";

/** Pi's built-in search-and-load meta tool (`agentPanel.tools.toolSearch`). */
export const TOOL_SEARCH_TOOL = "tool_search";

/**
 * Which meta tool turns hidden optional tools on: Harbor's `tools_activate`
 * (default) or Pi's `tool_search` extension. Mutually exclusive — both drive
 * the same active-tool slot, so only one is ever declared to the model.
 */
export function metaActivationToolName(toolSearchEnabled: boolean): string {
  return toolSearchEnabled ? TOOL_SEARCH_TOOL : TOOL_ACTIVATE_TOOL;
}

/** Which optional-tools table a loadout state uses: `harbor` (legacy host tool set) or `pi`. */
export type LoadoutRuntime = "harbor" | "pi";

export interface LoadoutToolInfo {
  name: string;
  /** One-line catalog text — the full schema arrives with the activation. */
  description: string;
  /** Read-only tool (no write approval semantics). */
  readonly?: boolean;
  /**
   * Also available in read-only modes (Plan/Ask): the tool itself does not
   * write — e.g. `spawn_agent` delegates to a child that inherits the policy.
   */
  allowInReadonly?: boolean;
}

/**
 * Optional host tools hidden until `tools_activate` turns them on. Hot path
 * (`read_files`, `search_codebase`, `run_commands`, `editor`, `apply_patch`),
 * UX tools (`ask_question`, `submit_and_exit`, `skills`) and the finish
 * protocol (`update_todo`, `verify_edits`) stay core — only the situational
 * tail is opt-in.
 */
export const HARBOR_OPTIONAL_TOOLS: readonly LoadoutToolInfo[] = [
  {
    name: "fetch_web_content",
    description: "fetch a public web page as markdown",
    readonly: true,
  },
  {
    name: "http_request",
    description: "HTTP requests to the allowed hosts",
    readonly: true,
  },
  {
    name: "inspect_images",
    description: "inspect attached images in detail (vision)",
    readonly: true,
  },
  {
    name: "code_nav",
    description: "IDE code navigation: definitions, references, symbols",
    readonly: true,
  },
  {
    name: "rename_symbol",
    description: "rename a symbol across the project via the IDE",
    readonly: false,
  },
  {
    name: "remember",
    description: "save a short project fact to .harbor/memory.md",
    readonly: false,
  },
  {
    name: "recall",
    description: "search project memory and learned tool-failure history",
    readonly: true,
  },
  {
    name: "web_search",
    description: "search the public web (titles / URLs / snippets)",
    readonly: true,
  },
  {
    name: "spawn_agent",
    description: "delegate a sub-task to a sub-agent",
    readonly: false,
  },
];

/**
 * Pi built-ins that stay off until needed. The Pi set is small (read, grep,
 * ls, edit, write, bash), so here the loadout exposes the extra registry tools
 * on demand instead of hiding the hot path.
 */
export const PI_OPTIONAL_TOOLS: readonly LoadoutToolInfo[] = [
  {
    name: "find",
    description: "find files by glob / name (needs `fd` installed)",
    readonly: true,
  },
  {
    name: "powershell",
    description: "run a PowerShell command (Windows)",
    readonly: false,
  },
  {
    name: "fetch_web_content",
    description: "fetch a public web page as plain text",
    readonly: true,
  },
  {
    name: "http_request",
    description: "HTTP requests to the allowed hosts",
    readonly: true,
  },
  {
    name: "inspect_images",
    description: "inspect attached images in detail (vision)",
    readonly: true,
  },
  {
    name: "rename_symbol",
    description: "rename a symbol across the project via the IDE",
    readonly: false,
  },
  {
    name: "remember",
    description: "save a short project fact to .harbor/memory.md",
    readonly: false,
  },
  {
    name: "recall",
    description: "search project memory and learned tool-failure history",
    readonly: true,
  },
  {
    name: "web_search",
    description: "search the public web (titles / URLs / snippets)",
    readonly: true,
  },
  {
    name: "schedule_task",
    description: "create a scheduled task (agent prompt or shell) for this project",
    readonly: false,
  },
  {
    name: "spawn_agent",
    description:
      "delegate a self-contained sub-task to a sub-agent (inherits this mode)",
    readonly: false,
    allowInReadonly: true,
  },
];

/** Optional tools of a runtime, narrowed to what can work on this platform. */
export function optionalToolsFor(
  runtime: LoadoutRuntime,
  platform: string = process.platform
): LoadoutToolInfo[] {
  const table = runtime === "pi" ? PI_OPTIONAL_TOOLS : HARBOR_OPTIONAL_TOOLS;
  return table.filter((tool) => tool.name !== "powershell" || platform === "win32");
}

export interface ToolLoadoutState {
  readonly runtime: LoadoutRuntime;
  /** Optional tools of this runtime (catalog source). */
  readonly optional: LoadoutToolInfo[];
  /** Whole tool universe of the live session (core + optional + unmanaged). */
  readonly present: Set<string>;
  /** Names the model turned on — sticky for the session. */
  readonly activated: Set<string>;
}

export function createToolLoadoutState(
  runtime: LoadoutRuntime,
  platform: string = process.platform,
  opts?: { readonly?: boolean; exclude?: string[] },
): ToolLoadoutState {
  return {
    runtime,
    optional: optionalToolsFor(runtime, platform)
      .filter((tool) => !opts?.exclude?.includes(tool.name))
      .filter(
        (tool) =>
          !opts?.readonly ||
          tool.readonly !== false ||
          tool.allowInReadonly === true
      ),
    present: new Set(),
    activated: new Set(),
  };
}

/**
 * Tools that write or run shell in some runtime — never available in a
 * read-only mode (Plan / Ask / `tools: "readonly"` custom modes). MCP tools
 * are filtered at exposure level instead (`listOpenAiTools(readonlyOnly)`).
 */
const WRITE_TOOL_NAMES = new Set([
  // Pi built-ins (src/runtime/piTurnRunner.ts).
  "edit",
  "write",
  "bash",
  "powershell",
  // Legacy host tool names (kept so isWriteToolName stays safe for old cards).
  "editor",
  "apply_patch",
  "rename_symbol",
  "remember",
  "schedule_task",
  "run_commands",
  "execute_command",
]);

export function isWriteToolName(name: string): boolean {
  return WRITE_TOOL_NAMES.has(String(name || "").trim());
}


/** Record the tool universe of the current request / registry. */
export function notePresentTools(
  state: ToolLoadoutState,
  names: Iterable<string>
): void {
  for (const name of names) {
    const trimmed = String(name || "").trim();
    if (trimmed) state.present.add(trimmed);
  }
}

function optionalByName(state: ToolLoadoutState, name: string): LoadoutToolInfo | undefined {
  return state.optional.find((tool) => tool.name === name);
}

/** Optional tools this session has but has not activated yet. */
export function hiddenOptionalTools(state: ToolLoadoutState): LoadoutToolInfo[] {
  return state.optional.filter(
    (tool) => state.present.has(tool.name) && !state.activated.has(tool.name)
  );
}

/** Optional tools whose schemas are not sent with the request (for the «Context» popover). */
export function deferredToolDefs(state: ToolLoadoutState): {
  name: string;
  description?: string;
}[] {
  return hiddenOptionalTools(state).map((tool) => ({
    name: tool.name,
    description: tool.description,
  }));
}

export interface ActivateToolsResult {
  /** Newly turned on. */
  activated: string[];
  /** Core or already activated — available right away. */
  alreadyAvailable: string[];
  /** Not a tool of this session. */
  unknown: string[];
}

/**
 * Turn optional tools on. Names that are already available (core or activated)
 * are reported back but never re-activated; unknown names are reported so the
 * model can correct itself.
 */
export function activateTools(
  state: ToolLoadoutState,
  requested: unknown
): ActivateToolsResult {
  const raw: unknown[] = Array.isArray(requested)
    ? requested
    : requested === undefined || requested === null || requested === ""
      ? []
      : [requested];
  const result: ActivateToolsResult = {
    activated: [],
    alreadyAvailable: [],
    unknown: [],
  };
  for (const entry of raw) {
    const name = String(entry || "").trim();
    if (!name) continue;
    const known = state.present.has(name) || Boolean(optionalByName(state, name));
    if (!known) {
      result.unknown.push(name);
    } else if (state.activated.has(name) || !optionalByName(state, name)) {
      result.alreadyAvailable.push(name);
    } else {
      state.activated.add(name);
      result.activated.push(name);
    }
  }
  return result;
}

/** Shared input schema of `tools_activate` (plain JSON — both runtimes). */
export function toolsActivateInputSchema(): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      names: {
        type: "array",
        items: { type: "string" },
        description:
          "Optional tool names to turn on for this task (from the catalog in this tool's description).",
      },
      list: {
        type: "boolean",
        description:
          "Return the catalog and what is already on, without changing anything.",
      },
    },
  };
}

function catalogLine(tool: LoadoutToolInfo, activated: Set<string>): string {
  const kind = tool.readonly === false ? "write" : "read";
  const state = activated.has(tool.name) ? " [on]" : "";
  return `- ${tool.name} — ${tool.description} (${kind})${state}`;
}

/**
 * `tools_activate` description: what it does + the compact catalog of the
 * session's optional tools. Kept short — it rides in every request.
 */
export function buildActivateToolDescription(state: ToolLoadoutState): string {
  const lines = [
    "Turn on optional tools for this task: pass their names in `names` and their full schemas arrive with the next request (then call them directly). Most tools are already available — this only covers the catalog below. `list: true` shows the catalog and what is on. Activations last for the whole session.",
  ];
  const catalog = state.optional.filter((tool) => state.present.has(tool.name));
  if (catalog.length) {
    lines.push("", "Optional tools (off until activated):");
    for (const tool of catalog) {
      lines.push(catalogLine(tool, state.activated));
    }
  }
  return lines.join("\n");
}

/** Human summary of an activation result — the tool's output text. */
export function describeActivation(result: ActivateToolsResult): string {
  const lines: string[] = [];
  if (result.activated.length) {
    lines.push(
      `Activated: ${result.activated.join(", ")}. Their schemas are in the request now — call them directly.`
    );
  }
  if (result.alreadyAvailable.length) {
    lines.push(
      `Already available (no activation needed): ${result.alreadyAvailable.join(", ")}.`
    );
  }
  if (result.unknown.length) {
    lines.push(
      `Unknown tools (not in this session): ${result.unknown.join(", ")}. Call this tool with \`list: true\` for the catalog.`
    );
  }
  if (!lines.length) {
    lines.push("Nothing to activate. Call with `list: true` for the catalog.");
  }
  return lines.join("\n");
}

/** Catalog report for `list: true`. */
export function describeLoadoutCatalog(state: ToolLoadoutState): string {
  const lines: string[] = [];
  for (const tool of state.optional) {
    if (!state.present.has(tool.name)) continue;
    lines.push(
      `${tool.name}: ${tool.description} — ${state.activated.has(tool.name) ? "on" : "off"}`
    );
  }
  if (!lines.length) {
    return "No optional tools in this session — everything is already available.";
  }
  return lines.join("\n");
}

/**
 * Request rewrite: hide optional tools that are not activated and give
 * `tools_activate` its catalog description. The registered set never changes —
 * only the declarations of this request do.
 */
export function narrowDeclaredTools<T extends { name: string; description?: unknown }>(
  tools: readonly T[],
  state: ToolLoadoutState
): T[] {
  notePresentTools(state, tools.map((tool) => String(tool.name || "")));
  return tools
    .filter((tool) => {
      const name = String(tool.name || "");
      const optional = optionalByName(state, name);
      return !optional || state.activated.has(name) || name === TOOL_ACTIVATE_TOOL;
    })
    .map((tool) => {
      if (String(tool.name || "") !== TOOL_ACTIVATE_TOOL) return tool;
      return {
        ...tool,
        description: buildActivateToolDescription(state),
      };
    });
}

/**
 * Session fingerprint factor: the loadout only varies with the setting —
 * runtime activation must never recreate a session (it would reset the chat).
 */
export function loadoutFingerprint(enabled: boolean): string {
  return enabled ? "on" : "off";
}
