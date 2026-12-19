/**
 * Plugin hooks (`contributes.hooks`) — declarative reactions to turn and
 * tool events. Everything here is data-driven: the host executes the actions
 * the manifest declares (block / notify / appendPrompt / runCommand), no
 * plugin code runs in the process.
 *
 * Wiring (src/runtime/piTurnRunner.ts):
 * - `turnStart` / `turnEnd` → around the turn in `runPiAgentTurn`;
 * - `beforeTool` → the `tool_call` slot of the `harbor-approvals` factory
 *   (after the readonly + git guards, before approval);
 * - `afterTool` → the `tool_execution_end` event of the same factory.
 *
 * appendPrompt buffer: text queued by tool hooks lands in the NEXT turn's
 * system prompt (`peekPluginAppendPrompts` inside `buildPiAppendPrompt`);
 * turnStart hooks append to the CURRENT turn. Keep the text static — it is
 * part of the session fingerprint (a changing text recreates the session).
 */
import { spawn } from "child_process";

import type { PluginHookAction, PluginHookContribution } from "./manifest";
import { pluginHooks } from "./loader";
import { readPluginSettings } from "./settingsStore";

/** Channel for the `notify` action (host maps it to a visible message). */
export type PluginHookNotify = (
  pluginId: string,
  hookId: string,
  message: string
) => void;

const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
const OUTPUT_LIMIT = 2_000;

/** Prompts active for the current turn (assembled into the system prompt). */
let activePrompts: string[] = [];
/** Prompts queued by tool hooks — activated at the next `turnStart`. */
let pendingPrompts: string[] = [];

/** Prompts of the current turn (peek — the buffer survives until turnEnd). */
export function peekPluginAppendPrompts(): string[] {
  return activePrompts.slice();
}

/** Substitute `$settings.x` / `${ENV}` / `$field` placeholders in a template. */
export function substitutePluginTemplate(
  template: string,
  pluginId: string,
  input: unknown,
  opts: { shellQuote?: boolean } = {}
): string {
  const settings = readPluginSettings(pluginId);
  const inputRow =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  // Values substituted into a shell command line come from tool input — i.e.
  // from the model, and therefore from prompt injection. Quoting is the only
  // thing keeping `x; rm -rf ~` from becoming a second command.
  const out = (value: unknown): string => {
    const text = String(value);
    return opts.shellQuote ? shellQuoteValue(text) : text;
  };
  return String(template).replace(
    /\$settings\.([a-z][a-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([a-z][a-z0-9_]*)/g,
    (match, settingsKey, envKey, inputKey) => {
      if (settingsKey) {
        const value = settings[settingsKey];
        return value === undefined || value === null ? "" : out(value);
      }
      if (envKey) {
        return out(process.env[envKey] ?? "");
      }
      if (inputKey) {
        const value = inputRow[inputKey];
        if (value === undefined || value === null) {
          return match;
        }
        return out(
          typeof value === "object" ? JSON.stringify(value) : value
        );
      }
      return match;
    }
  );
}

/**
 * Quote one substituted value for a shell command line. POSIX gets single
 * quotes (only `'` needs escaping), Windows `cmd.exe` gets double quotes with
 * the documented `""` escape for embedded quotes.
 */
export function shellQuoteValue(value: string): string {
  const text = String(value ?? "");
  if (process.platform === "win32") {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/**
 * Run a manifest-declared command; resolves to the (truncated) output.
 *
 * Pass an argv array to run without a shell (the safe path: plugin tools),
 * or a single string for a manifest shell line (`hooks[].actions[].runCommand`)
 * — in that case every substituted placeholder must already be quoted via
 * `substitutePluginTemplate(…, { shellQuote: true })`.
 */
export function execPluginCommand(
  command: string | string[],
  opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<{ output: string; code: number }> {
  return new Promise((resolve) => {
    let output = "";
    let done = false;
    const finish = (code: number): void => {
      if (done) {
        return;
      }
      done = true;
      resolve({ output: output.slice(-OUTPUT_LIMIT), code });
    };
    try {
      const argv = Array.isArray(command) ? command : undefined;
      const child = argv
        ? spawn(argv[0], argv.slice(1), {
            shell: false,
            cwd: opts.cwd,
            env: opts.env ?? process.env,
            stdio: ["ignore", "pipe", "pipe"],
          })
        : spawn(String(command), {
            shell: true,
            cwd: opts.cwd,
            env: opts.env ?? process.env,
            stdio: ["ignore", "pipe", "pipe"],
          });
      const onChunk = (chunk: Buffer | string): void => {
        output += String(chunk);
        if (output.length > OUTPUT_LIMIT * 4) {
          output = output.slice(-OUTPUT_LIMIT * 2);
        }
      };
      child.stdout?.on("data", onChunk);
      child.stderr?.on("data", onChunk);
      const timeout = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          /* already gone */
        }
        finish(-1);
      }, opts.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_COMMAND_TIMEOUT_MS);
      timeout.unref?.();
      child.on("error", (err) => {
        clearTimeout(timeout);
        output += String((err as Error).message || err);
        finish(-1);
      });
      child.on("close", (code) => {
        clearTimeout(timeout);
        finish(code ?? 0);
      });
    } catch (err) {
      output += String((err as Error).message || err);
      finish(-1);
    }
  });
}

/** Does the hook's `when` filter admit this tool call? */
export function matchPluginHookWhen(
  hook: PluginHookContribution,
  toolName: string,
  input: unknown
): boolean {
  const when = hook.when;
  if (!when) {
    return true;
  }
  if (when.tools?.length) {
    const name = String(toolName || "");
    const hit = when.tools.some((pattern) =>
      pattern.endsWith("*")
        ? name.startsWith(pattern.slice(0, -1))
        : name === pattern
    );
    if (!hit) {
      return false;
    }
  }
  if (when.inputMatches) {
    let text: string;
    try {
      text = JSON.stringify(input ?? null) || "";
    } catch {
      text = "";
    }
    try {
      if (!new RegExp(when.inputMatches).test(text)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

async function runHookAction(
  action: PluginHookAction,
  ctx: {
    pluginId: string;
    hookId: string;
    cwd: string;
    input: unknown;
    notify: PluginHookNotify;
  }
): Promise<{ block?: string }> {
  switch (action.type) {
    case "block":
      return { block: action.reason };
    case "notify": {
      ctx.notify(
        ctx.pluginId,
        ctx.hookId,
        substitutePluginTemplate(action.message, ctx.pluginId, ctx.input)
      );
      return {};
    }
    case "appendPrompt": {
      const text = substitutePluginTemplate(action.text, ctx.pluginId, ctx.input).trim();
      if (text) {
        pendingPrompts.push(text);
      }
      return {};
    }
    case "runCommand": {
      // Shell line from the manifest; substituted values are quoted so tool
      // input cannot inject a second command.
      const command = substitutePluginTemplate(
        action.command,
        ctx.pluginId,
        ctx.input,
        { shellQuote: true }
      );
      try {
        const { output, code } = await execPluginCommand(command, {
          cwd: ctx.cwd,
          timeoutMs: action.timeoutMs,
        });
        if (!action.quiet) {
          ctx.notify(
            ctx.pluginId,
            ctx.hookId,
            output.trim()
              ? `${action.type}: exit ${code}\n${output.trim()}`
              : `${action.type}: exit ${code}`
          );
        }
      } catch (err) {
        if (!action.quiet) {
          ctx.notify(
            ctx.pluginId,
            ctx.hookId,
            `runCommand failed: ${String((err as Error).message || err)}`
          );
        }
      }
      return {};
    }
    default:
      return {};
  }
}

async function runHooksForEvent(
  cwd: string,
  event: PluginHookContribution["event"],
  base: {
    toolName?: string;
    input?: unknown;
    notify: PluginHookNotify;
  }
): Promise<{ block?: string }> {
  let block: string | undefined;
  for (const hook of pluginHooks(cwd)) {
    if (hook.event !== event) {
      continue;
    }
    if (
      (event === "beforeTool" || event === "afterTool") &&
      !matchPluginHookWhen(hook, String(base.toolName || ""), base.input)
    ) {
      continue;
    }
    for (const action of hook.actions) {
      const result = await runHookAction(action, {
        pluginId: hook.pluginId,
        hookId: hook.id,
        cwd,
        input: base.input,
        notify: base.notify,
      });
      if (result.block) {
        block = block || result.block;
        break; // a block ends this hook's action chain
      }
    }
    if (block) {
      break;
    }
  }
  return { block };
}

/**
 * `turnStart`: activate prompts queued last turn, then run turnStart hooks
 * (their appendPrompt text joins the current turn).
 */
export async function runPluginTurnStart(
  cwd: string,
  notify: PluginHookNotify
): Promise<void> {
  activePrompts = pendingPrompts;
  pendingPrompts = [];
  try {
    await runHooksForEvent(cwd, "turnStart", { notify });
  } catch {
    /* hooks never break the turn */
  }
}

/** `turnEnd`: drop the turn's prompt buffer, then run turnEnd hooks. */
export async function runPluginTurnEnd(
  cwd: string,
  notify: PluginHookNotify
): Promise<void> {
  // Synchronous drop first: the next turn's `turnStart` refills the buffer,
  // and a late turnEnd must not wipe prompts already activated there.
  activePrompts = [];
  try {
    await runHooksForEvent(cwd, "turnEnd", { notify });
  } catch {
    /* hooks never break the turn */
  }
}

/**
 * `beforeTool` / `afterTool` for one tool call. `beforeTool` returns a block
 * reason (the call never reaches approval); `afterTool` runs the actions and
 * never blocks.
 */
export async function evaluatePluginToolHooks(
  cwd: string,
  phase: "beforeTool" | "afterTool",
  toolName: string,
  input: unknown,
  notify: PluginHookNotify
): Promise<{ block?: string }> {
  try {
    return await runHooksForEvent(cwd, phase, { toolName, input, notify });
  } catch {
    return {};
  }
}

/** Test hook: reset the appendPrompt buffers. */
export function resetPluginPromptBuffers(): void {
  activePrompts = [];
  pendingPrompts = [];
}
