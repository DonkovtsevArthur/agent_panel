/**
 * Runtime-agnostic Harbor MCP helpers: Figma connect / nudge / needs-connect
 * notification, the stable tool fingerprint used for session restarts and the
 * deferred tool catalog shown as «Context» popover entries. Hosts and the Pi
 * turn runner share these — nothing here knows about a specific agent core.
 */
import { getMcpManager } from "../mcpBundle";
import {
  figmaUserTurnNudge,
  messageHasFigmaUrl,
  parseFigmaUrl,
  qualifyToolName,
} from "./figma";

/**
 * MCP tool schemas hidden behind tools-on-demand dispatchers (not sent) —
 * the «Context» popover shows them as deferred.
 */
export function listHarborDeferredMcpTools(readonlyOnly: boolean): Array<{
  name: string;
  description?: string;
  inputSchema?: unknown;
}> {
  const mcp = getMcpManager();
  if (!mcp) {
    return [];
  }
  try {
    return mcp.listDeferredOpenAiTools(readonlyOnly).map((tool) => ({
      name: String(tool.function?.name || ""),
      description: tool.function?.description,
      inputSchema: tool.function?.parameters,
    }));
  } catch {
    return [];
  }
}

/** Append Figma call instructions to the runtime user prompt (UI text unchanged). */
export function appendFigmaRuntimeNudge(userText: string): string {
  const base = String(userText || "").trim();
  const mcp = getMcpManager();
  if (!mcp) {
    return base;
  }
  const status = mcp.getStatus();
  if (status.enabled === false || status.state !== "connected") {
    return base;
  }
  const parsed = parseFigmaUrl(base);
  if (!parsed) {
    return base;
  }
  const nudge = figmaUserTurnNudge(parsed);
  return base ? `${base}\n\n${nudge}` : nudge;
}

/** True when the user pasted a Figma URL but Harbor Figma MCP is not connected. */
export function shouldNotifyFigmaNeedsConnect(userText: string): boolean {
  if (!messageHasFigmaUrl(userText)) {
    return false;
  }
  const mcp = getMcpManager();
  if (!mcp) {
    return true;
  }
  const status = mcp.getStatus();
  if (status.enabled === false) {
    return true;
  }
  return status.state !== "connected";
}

/**
 * Lazy Figma connect for a turn that references a Figma URL: bounded by a
 * hard timeout, cooled down after failures. Never touches custom servers.
 */
export async function ensureHarborFigmaConnected(
  timeoutMs?: number
): Promise<boolean> {
  const mcp = getMcpManager();
  if (!mcp) {
    return false;
  }
  try {
    return await mcp.ensureFigmaConnected(timeoutMs);
  } catch {
    return false;
  }
}

/** Stable fingerprint of connected MCP tools — session restart when this changes. */
export async function harborMcpToolFingerprint(
  readonlyOnly: boolean
): Promise<string> {
  const mcp = getMcpManager();
  if (!mcp) {
    return "";
  }
  try {
    // Same wait as the tool list, so the session is not created without
    // servers that are still connecting after a reload.
    await mcp.awaitPendingCustomServers();
    const tools = await mcp.listOpenAiTools(readonlyOnly);
    // Dedup before sorting: the same name listed twice (a server re-announcing
    // its tools mid-reconnect, two exposures of one tool) is the same effective
    // tool set, so it must not move the fingerprint and recreate the session
    // for nothing. Trim + drop blanks keep empty entries out of the string.
    return Array.from(
      new Set(
        tools
          .map((tool) => String(tool.function?.name || "").trim())
          .filter(Boolean)
      )
    )
      .sort()
      .join(",");
  } catch {
    return "";
  }
}

export { messageHasFigmaUrl, parseFigmaUrl, qualifyToolName };
