/**
 * One-time import of MCP servers from the shared headless settings
 * (`~/.harbor/settings.json`, used by JetBrains / CLI) into a host-local
 * settings file (Harbor Desktop / веб-версия keeps its own
 * `com.harbor.agents.desktop/settings.json`).
 *
 * Only servers whose id is missing locally are added; local rows always win.
 * Secret env / bearer tokens for those servers are copied from the shared
 * `~/.harbor/secrets.json` into the host-local `secrets.json`, because the
 * headless secret store is also per data dir.
 *
 * The import is marked in the target settings (`mcp.sharedServersImported`),
 * so deleting an imported server in Desktop does not resurrect it on the
 * next start. When the target file *is* the shared file (JetBrains sidecar)
 * the import is a no-op.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { writeJsonFileSync } from "../atomicJsonFile";
import { normalizeMcpServerConfig } from "./serverConfig";
import { sanitizeMcpServerId, slugifyMcpServerId } from "./types";

const IMPORT_MARKER = "mcp.sharedServersImported";
const SECRET_PREFIXES = ["agentPanel.mcp.env.", "agentPanel.mcp.token."];

type Row = Record<string, unknown>;

export interface ImportSharedMcpResult {
  changed: boolean;
  serversAdded: number;
  secretsAdded: number;
}

function isPlainObject(value: unknown): value is Row {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** JSON object from disk; `null` when the file exists but is not a JSON object. */
function readSettingsObject(filePath: string): Row | undefined | null {
  if (!fs.existsSync(filePath)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function serversFromSettings(settings: Row): unknown[] {
  const ap = isPlainObject(settings.agentPanel) ? settings.agentPanel : undefined;
  const candidates: unknown[] = [
    ap?.["mcp.servers"],
    isPlainObject(ap?.mcp) ? ap!.mcp.servers : undefined,
    settings["mcp.servers"],
    isPlainObject(settings.mcp) ? settings.mcp.servers : undefined,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }
  return [];
}

function rowId(row: unknown): string {
  if (!isPlainObject(row)) {
    return "";
  }
  const id = typeof row.id === "string" ? row.id.trim() : "";
  if (id) {
    return sanitizeMcpServerId(id);
  }
  const name = typeof row.name === "string" ? row.name.trim() : "";
  return name ? slugifyMcpServerId(name) : "";
}

function writeServers(settings: Row, servers: unknown[]): Row {
  const next: Row = { ...settings, [IMPORT_MARKER]: true, "mcp.servers": servers };
  const ap: Row = isPlainObject(settings.agentPanel)
    ? { ...settings.agentPanel }
    : {};
  if ("mcp.servers" in ap) {
    ap["mcp.servers"] = servers;
  }
  const mcp: Row = isPlainObject(ap.mcp) ? { ...ap.mcp } : {};
  mcp.servers = servers;
  ap.mcp = mcp;
  next.agentPanel = ap;
  return next;
}

function importSecrets(
  settingsPath: string,
  sharedDir: string
): number {
  const sharedSecrets = readSettingsObject(path.join(sharedDir, "secrets.json"));
  if (!isPlainObject(sharedSecrets)) {
    return 0;
  }
  const targetPath = path.join(path.dirname(settingsPath), "secrets.json");
  const localRaw = readSettingsObject(targetPath);
  if (localRaw === null) {
    return 0;
  }
  const local: Row = isPlainObject(localRaw) ? { ...localRaw } : {};
  let added = 0;
  for (const [key, value] of Object.entries(sharedSecrets)) {
    if (!SECRET_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      continue;
    }
    if (typeof value !== "string" || !value.trim()) {
      continue;
    }
    if (typeof local[key] === "string" && String(local[key]).trim()) {
      continue;
    }
    local[key] = value;
    added += 1;
  }
  if (added > 0) {
    writeJsonFileSync(targetPath, local, { mode: 0o600 });
  }
  return added;
}

export function importSharedMcpServers(
  settingsPath: string,
  opts: { sharedDir?: string } = {}
): ImportSharedMcpResult {
  const sharedDir = opts.sharedDir ?? path.join(os.homedir(), ".harbor");
  const sharedSettingsPath = path.join(sharedDir, "settings.json");
  const result: ImportSharedMcpResult = {
    changed: false,
    serversAdded: 0,
    secretsAdded: 0,
  };
  if (path.resolve(settingsPath) === path.resolve(sharedSettingsPath)) {
    return result;
  }
  const local = readSettingsObject(settingsPath);
  if (local === null) {
    return result;
  }
  const target: Row = local ?? {};
  if (target[IMPORT_MARKER] === true) {
    return result;
  }
  const shared = readSettingsObject(sharedSettingsPath);
  if (!isPlainObject(shared)) {
    return result;
  }
  const sharedServers = serversFromSettings(shared);
  if (!sharedServers.length) {
    return result;
  }

  const existing = serversFromSettings(target);
  const merged: unknown[] = [...existing];
  const seen = new Set<string>(["figma"]);
  for (const row of existing) {
    const id = rowId(row);
    if (id) {
      seen.add(id);
    }
  }
  let added = 0;
  for (const raw of sharedServers) {
    const cfg = normalizeMcpServerConfig(raw, new Set<string>());
    if (!cfg || seen.has(cfg.id)) {
      continue;
    }
    seen.add(cfg.id);
    merged.push(cfg);
    added += 1;
  }

  writeJsonFileSync(settingsPath, writeServers(target, merged));
  result.changed = true;
  result.serversAdded = added;
  try {
    result.secretsAdded = importSecrets(settingsPath, sharedDir);
  } catch {
    /* secrets are best-effort — config still migrates */
  }
  return result;
}
