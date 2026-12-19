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
 * declares) — see the warning in docs/plugins.md. Tool input is model
 * controlled (and therefore reachable from prompt injection), so:
 *   - substituted values on a shell line are shell-quoted
 *     (`substitutePluginTemplate(…, { shellQuote: true })`), and argv-style
 *     rows (`run.command` + `args`) run without a shell at all;
 *   - `run.http` may fill path / query placeholders, but never the request
 *     host — see `assertPinnedUrl`.
 */
import {
  execPluginCommand,
  substitutePluginTemplate,
} from "./hooksRuntime";
import type { PluginToolRow } from "./loader";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

const HTTP_OUTPUT_LIMIT = 10_000;
/** Hard cap on a response body buffered in memory. */
const HTTP_BODY_LIMIT = 1024 * 1024;
const MAX_HTTP_REDIRECTS = 3;

/**
 * Substituted tool input must not re-aim the request (SSRF: cloud metadata,
 * localhost admin panels, the developer's intranet). Only the scheme / host /
 * port declared in the manifest survives, and only http(s).
 */
function assertPinnedUrl(templateUrl: string, resolved: string): URL {
  let template: URL;
  let url: URL;
  try {
    template = new URL(templateUrl);
    url = new URL(resolved);
  } catch {
    throw new Error(
      `plugin tool: run.http.url must be an absolute URL with a literal host (got "${resolved}")`
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`plugin tool: unsupported URL scheme "${url.protocol}"`);
  }
  if (
    url.protocol !== template.protocol ||
    url.hostname !== template.hostname ||
    url.port !== template.port
  ) {
    throw new Error(
      `plugin tool: tool input must not change the request host ` +
        `(declared ${template.protocol}//${template.host}, got ${url.protocol}//${url.host})`
    );
  }
  return url;
}

/** Stream a response body, refusing anything over `limit` bytes. */
async function readCappedBody(
  response: Response,
  limit: number
): Promise<string> {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > limit) {
    throw new Error(`plugin tool: response body exceeds ${limit} bytes`);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    return "";
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error(`plugin tool: response body exceeds ${limit} bytes`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function runHttp(
  tool: PluginToolRow,
  input: Record<string, unknown>
): Promise<string> {
  const run = tool.run;
  if (run.kind !== "http") {
    throw new Error(`plugin tool "${tool.name}": run.http is not configured`);
  }
  const url = substitutePluginTemplate(run.url, tool.pluginId, input);
  assertPinnedUrl(run.url, url);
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
    // Redirects are followed by hand so every hop keeps the pinned host; the
    // default `follow` would happily walk to any address the server names.
    let current = url;
    let method = run.method;
    let requestBody = body;
    for (let hop = 0; ; hop++) {
      const response = await fetch(current, {
        method,
        headers,
        ...(requestBody !== undefined ? { body: requestBody } : {}),
        redirect: "manual",
        signal: controller.signal,
      });
      const status = response.status;
      if (status >= 300 && status < 400) {
        const location = response.headers.get("location");
        if (!location || hop >= MAX_HTTP_REDIRECTS) {
          throw new Error(
            `plugin tool "${tool.name}": HTTP ${status} — redirect limit or missing Location`
          );
        }
        void response.body?.cancel?.();
        current = assertPinnedUrl(
          run.url,
          new URL(location, current).toString()
        ).toString();
        // 307/308 keep the request as-is; the others drop to a bodyless GET.
        if (status !== 307 && status !== 308) {
          method = "GET";
          requestBody = undefined;
        }
        continue;
      }
      const text = (await readCappedBody(response, HTTP_BODY_LIMIT)).slice(
        0,
        HTTP_OUTPUT_LIMIT
      );
      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status} ${response.statusText}: ${text}`
        );
      }
      return text;
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function runCommand(
  tool: PluginToolRow,
  input: Record<string, unknown>,
  cwd: string
): Promise<string> {
  const run = tool.run;
  if (run.kind !== "command") {
    // `run.openapi` is expanded into http tools in the loader — an
    // unexpanded row must never reach the runtime.
    throw new Error(
      `plugin tool "${tool.name}": run.${run.kind} is not executable here`
    );
  }
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(tool.env)) {
    env[k] = substitutePluginTemplate(v, tool.pluginId, input);
  }
  // `args` are argv tokens (manifest contract) — run them without a shell, so
  // substituted input is data, never syntax.
  let output: string;
  let code: number;
  if (tool.args.length) {
    const argv = [
      substitutePluginTemplate(run.command, tool.pluginId, input),
      ...tool.args.map((arg) =>
        substitutePluginTemplate(arg, tool.pluginId, input)
      ),
    ];
    ({ output, code } = await execPluginCommand(argv, {
      cwd,
      env,
      timeoutMs: tool.timeoutMs,
    }));
  } else {
    // `run.command` alone is documented as a shell line
    // (`"command": "curl -s https://…/$env"`) — quote every substituted value.
    const command = substitutePluginTemplate(run.command, tool.pluginId, input, {
      shellQuote: true,
    });
    ({ output, code } = await execPluginCommand(command, {
      cwd,
      timeoutMs: tool.timeoutMs,
    }));
  }
  if (code !== 0) {
    throw new Error(`exit ${code}${output.trim() ? `: ${output.trim()}` : ""}`);
  }
  return output.trim() || "(no output)";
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
      return tool.run.kind === "http"
        ? await runHttp(tool, input)
        : await runCommand(tool, input, cwd);
    },
  });
}
