/**
 * Plugin tools (`contributes.tools`) — agent tools declared as data: a shell
 * command or an HTTP request, registered next to Harbor's own custom tools
 * (src/runtime/piTurnRunner.ts `customTools`). Placeholders in args / env /
 * url / headers / body:
 *   `$field`         — top-level field of the tool input,
 *   `${ENV_VAR}`     — environment variable,
 *   `$settings.name` — value of the plugin's settings page field.
 *
 * The tool runs with no approval (same trust model as MCP tools the plugin
 * declares) — see the warning in docs/plugins.md.
 */
import { execPluginCommand, substitutePluginTemplate } from "./hooksRuntime";
import type { PluginToolRow } from "./loader";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

const HTTP_OUTPUT_LIMIT = 10_000;

async function runHttp(
  tool: PluginToolRow,
  input: Record<string, unknown>
): Promise<string> {
  const run = tool.run;
  if (run.kind !== "http") {
    throw new Error(`plugin tool "${tool.name}": run.http is not configured`);
  }
  const url = substitutePluginTemplate(run.url, tool.pluginId, input);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(run.headers || {})) {
    headers[k] = substitutePluginTemplate(v, tool.pluginId, input);
  }
  const body = run.body
    ? substitutePluginTemplate(run.body, tool.pluginId, input)
    : undefined;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    tool.timeoutMs && tool.timeoutMs > 0 ? tool.timeoutMs : 30_000
  );
  timeout.unref?.();
  try {
    const response = await fetch(url, {
      method: run.method,
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: controller.signal,
    });
    const text = (await response.text()).slice(0, HTTP_OUTPUT_LIMIT);
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} ${response.statusText}: ${text}`
      );
    }
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Build one plugin tool for the session's `customTools`. The execute result
 * is the tool's stdout / HTTP body; failures throw so the model sees them as
 * tool errors.
 */
export function createPluginTool(
  createTool: CreateTool,
  tool: PluginToolRow,
  cwd: string
): unknown {
  return createTool({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    execute: async (rawInput: unknown) => {
      const input =
        rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)
          ? (rawInput as Record<string, unknown>)
          : {};
      if (tool.run.kind === "http") {
        return await runHttp(tool, input);
      }
      if (tool.run.kind !== "command") {
        // `run.openapi` is expanded into http tools in the loader — an
        // unexpanded row must never reach the runtime.
        throw new Error(
          `plugin tool "${tool.name}": run.${tool.run.kind} is not executable here`
        );
      }
      const command = substitutePluginTemplate(
        tool.run.command,
        tool.pluginId,
        input
      );
      const args = tool.args.map((arg) =>
        substitutePluginTemplate(arg, tool.pluginId, input)
      );
      const env: NodeJS.ProcessEnv = { ...process.env };
      for (const [k, v] of Object.entries(tool.env)) {
        env[k] = substitutePluginTemplate(v, tool.pluginId, input);
      }
      const cmdline = [command, ...args].join(" ");
      const { output, code } = await execPluginCommand(cmdline, {
        cwd,
        timeoutMs: tool.timeoutMs,
      });
      if (code !== 0) {
        throw new Error(
          `exit ${code}${output.trim() ? `: ${output.trim()}` : ""}`
        );
      }
      return output.trim() || "(no output)";
    },
  });
}
