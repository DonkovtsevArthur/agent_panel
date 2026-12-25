/**
 * Pure MCP server config normalization — vscode-free so it can be used by the
 * headless hosts, migrations and tests without the headless vscode stub.
 */
import {
  McpServerConfig,
  sanitizeMcpServerId,
  slugifyMcpServerId,
} from "./types";

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((v) => String(v || "").trim())
    .filter(Boolean);
}

export function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = String(k || "").trim();
    if (!key) {
      continue;
    }
    out[key] = String(v ?? "");
  }
  return out;
}

export function normalizeMcpServerConfig(
  raw: unknown,
  reservedIds: Set<string> = new Set(["figma"])
): McpServerConfig | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const row = raw as Record<string, unknown>;
  const name =
    typeof row.name === "string" && row.name.trim()
      ? row.name.trim()
      : "";
  if (!name) {
    return undefined;
  }
  let id =
    typeof row.id === "string" && row.id.trim()
      ? sanitizeMcpServerId(row.id)
      : slugifyMcpServerId(name);
  if (!id || reservedIds.has(id)) {
    id = slugifyMcpServerId(`${name}-${Date.now().toString(36)}`);
  }
  const transport = row.transport === "http" ? "http" : "stdio";
  const cfg: McpServerConfig = {
    id,
    name,
    enabled: row.enabled !== false,
    transport,
  };
  if (transport === "http") {
    const url = typeof row.url === "string" ? row.url.trim() : "";
    if (!url) {
      return undefined;
    }
    cfg.url = url;
  } else {
    const command = typeof row.command === "string" ? row.command.trim() : "";
    if (!command) {
      return undefined;
    }
    cfg.command = command;
    cfg.args = asStringArray(row.args);
    cfg.env = asStringRecord(row.env);
    if (typeof row.cwd === "string" && row.cwd.trim()) {
      cfg.cwd = row.cwd.trim();
    }
  }
  return cfg;
}
