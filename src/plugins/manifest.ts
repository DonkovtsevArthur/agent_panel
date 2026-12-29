/**
 * Harbor plugin manifest (`harbor-plugin.json`) — vscode-free.
 *
 * A plugin is a directory with a manifest plus contributed files/dirs:
 *   skills/    — one-level skill dirs with SKILL.md (like a skills root)
 *   commands/  — `*.md` slash-command templates ($ARGUMENTS supported)
 *   rules/     — `*.md` rule files merged into the turn system prompt
 *   mcpServers — declarative MCP server configs (stdio / http)
 *
 * Everything is data: a user writes JSON + markdown, no code runs in the
 * host process.
 */
import * as path from "path";
import {
  McpServerConfig,
  sanitizeMcpServerId,
  slugifyMcpServerId,
} from "../mcp/types";

export const PLUGIN_MANIFEST_FILE = "harbor-plugin.json";

const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** LLM provider contributed by a plugin (`contributes.providers` row). */
export interface PluginProviderContribution {
  id: string;
  name?: string;
  baseUrl: string;
  statusUrl?: string;
  /** Inline key — discouraged in manifests, prefer `apiKeyEnv`. */
  apiKey?: string;
  /** Env var read at config time; wins over `apiKey` when set. */
  apiKeyEnv?: string;
  promptCache?: boolean;
  protocol?: "openai-compatible" | "anthropic";
  /**
   * Materialize this provider and its models into the host's saved settings
   * when the plugin is installed/activated (see `plugins/provision.ts`).
   */
  provisionSettings?: boolean;
  /** Non-static auth (see {@link PluginProviderAuth}); omit for a plain key. */
  auth?: PluginProviderAuth;
}

/** Keycloak endpoints behind a CLI-store session (`gennadiy auth login`). */
export interface PluginProviderKeycloak {
  /** SSO base URL, e.g. `https://sso.example.com`. */
  url: string;
  /** Keycloak realm, e.g. `common`. */
  realm: string;
  /** Client the refresh_token grant runs as (usually the device-flow one). */
  clientId: string;
  /**
   * Env var holding a confidential client's secret — like `apiKeyEnv`, the
   * manifest only ever names the variable, never the value.
   */
  clientSecretEnv?: string;
}

/**
 * How a plugin provider authenticates. Two kinds are supported:
 *
 * - `keycloak-cli` — **legacy**, kept for old manifests and user-settings
 *   rows. The host runs no Keycloak store/refresh of its own any more: such a
 *   row is routed to a covering plugin's `command` scripts by
 *   {@link inheritPluginAuth} (docs/plugins.md → «Мост старой дистрибуции:
 *   keycloak-cli → плагин»). New plugins should declare `command`.
 * - `command` — the plugin ships its **own script** that produces the token
 *   (any gateway, any SSO). The host only runs it (`authRuntime`) and uses the
 *   JSON it prints; the refresh logic itself lives in the plugin. This is the
 *   piece that lets a Marketplace build reach a corporate gateway: the build
 *   ships no hostnames at all, the plugin carries them.
 */
export type PluginProviderAuth =
  | PluginProviderKeycloakAuth
  | PluginProviderCommandAuth;

export interface PluginProviderKeycloakAuth {
  kind: "keycloak-cli";
  keycloak: PluginProviderKeycloak;
}

/** Plugin-provided auth scripts (`auth.kind: "command"`). */
export interface PluginProviderCommand {
  /** Script run to obtain a token; relative to the plugin directory. */
  exec: string;
  /** Optional sign-in script (device flow / browser) run by «Войти». */
  loginCommand?: string;
  /** Optional read-only status script (`--status` → JSON signedIn/email/expiresAt). */
  statusCommand?: string;
  /** Optional localized sign-in button label (`auth.command.loginLabel`). */
  loginLabel?: { ru?: string; en?: string };
  /** Kill the token script after this long (default 20 s, max 5 min). */
  timeoutMs?: number;
  /** Budget for the sign-in script (default 3 min, max 10 min). */
  loginTimeoutMs?: number;
  /** Env vars passed through to the script besides the HARBOR_AUTH_* ones. */
  env?: string[];
}

export interface PluginProviderCommandAuth {
  kind: "command";
  command: PluginProviderCommand;
}

/** Model contributed by a plugin (`contributes.models` row). */
export interface PluginModelContribution {
  id: string;
  label?: string;
  /** Always resolved at parse time: explicit, or the plugin's only provider. */
  providerId: string;
  apiModelId?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  enabled?: boolean;
  favorite?: boolean;
  supportsVision?: boolean;
}

/** When a plugin hook fires. */
export type PluginHookEvent = "beforeTool" | "afterTool" | "turnStart" | "turnEnd";

/** One declarative action of a plugin hook (executed by the host). */
export type PluginHookAction =
  | { type: "block"; reason: string }
  | { type: "notify"; message: string }
  | { type: "appendPrompt"; text: string }
  | {
      type: "runCommand";
      command: string;
      cwd?: string;
      timeoutMs?: number;
      quiet?: boolean;
    };

/** Hook contributed by a plugin (`contributes.hooks` row). */
export interface PluginHookContribution {
  id: string;
  event: PluginHookEvent;
  when?: {
    /** Tool names or `*` glob patterns the hook applies to. */
    tools?: string[];
    /** Substring regexp matched against the JSON-serialized tool input. */
    inputMatches?: string;
  };
  actions: PluginHookAction[];
}

/** How a plugin tool runs: a shell command, an HTTP request or an OpenAPI spec. */
export type PluginToolRun =
  | { kind: "command"; command: string }
  | {
      kind: "http";
      method: string;
      url: string;
      headers?: Record<string, string>;
      body?: string;
    }
  | {
      /** One tool per OpenAPI operation; the spec is a local JSON file. */
      kind: "openapi";
      spec: string;
      operations?: string[];
    };

/** Tool contributed by a plugin (`contributes.tools` row). */
export interface PluginToolContribution {
  name: string;
  description: string;
  /** JSON Schema for the tool input (defaults to `{}`). */
  inputSchema: Record<string, unknown>;
  run: PluginToolRun;
  /** Argv tokens for `run.command`; `$field` is substituted from input. */
  args: string[];
  /** Extra env for `run.command`; `${VAR}` / `$settings.field` substituted. */
  env: Record<string, string>;
  timeoutMs?: number;
}

/** One field of a plugin settings page (`contributes.settings.fields`). */
export interface PluginSettingsField {
  id: string;
  label: string;
  type: "text" | "number" | "toggle" | "select" | "file" | "multi";
  /** Secrets are masked in the UI and never echoed in payloads. */
  secret?: boolean;
  options?: string[];
  default?: string | number | boolean;
}

/** Settings page contributed by a plugin (`contributes.settings`). */
export interface PluginSettingsContribution {
  fields: PluginSettingsField[];
}

export interface HarborPluginManifest {
  name: string;
  version: string;
  displayName: string;
  description: string;
  /** Relative contribution entries as declared (validation only). */
  contributes: {
    skills: string[];
    commands: string[];
    rules: string[];
    mcpServers: Record<string, unknown>[];
    /** Normalized in the manifest (loader copies them as-is). */
    providers: PluginProviderContribution[];
    models: PluginModelContribution[];
    hooks: PluginHookContribution[];
    tools: PluginToolContribution[];
    settings?: PluginSettingsContribution;
  };
}

export interface ManifestParseResult {
  manifest?: HarborPluginManifest;
  errors: string[];
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .filter((v, i, all) => all.indexOf(v) === i);
}

/**
 * Normalize one declared MCP server row into a `McpServerConfig`.
 * The server id is namespaced with the plugin name so a plugin can never
 * shadow a user-defined or builtin server.
 */
export function normalizePluginMcpServer(
  raw: unknown,
  pluginName: string
): { config?: McpServerConfig; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "mcpServers entry must be an object" };
  }
  const row = raw as Record<string, unknown>;
  const declaredId =
    typeof row.id === "string" && row.id.trim()
      ? sanitizeMcpServerId(row.id)
      : slugifyMcpServerId(String(row.name || ""));
  const name =
    typeof row.name === "string" && row.name.trim()
      ? row.name.trim()
      : declaredId;
  if (!declaredId) {
    return { error: "mcpServers entry needs a non-empty id or name" };
  }
  const transport = row.transport === "http" ? "http" : "stdio";
  const config: McpServerConfig = {
    id: sanitizeMcpServerId(`${pluginName}-${declaredId}`) || declaredId,
    name,
    enabled: true,
    transport,
    pluginId: pluginName,
  };
  if (transport === "http") {
    const url = typeof row.url === "string" ? row.url.trim() : "";
    if (!url) {
      return { error: `mcpServers.${declaredId}: url is required for http` };
    }
    config.url = url;
  } else {
    const command = typeof row.command === "string" ? row.command.trim() : "";
    if (!command) {
      return {
        error: `mcpServers.${declaredId}: command is required for stdio`,
      };
    }
    config.command = command;
    config.args = asStringArray(row.args);
    const env = row.env;
    if (env && typeof env === "object" && !Array.isArray(env)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(env as Record<string, unknown>)) {
        out[k] = String(v ?? "");
      }
      config.env = out;
    }
    if (typeof row.cwd === "string" && row.cwd.trim()) {
      config.cwd = row.cwd.trim();
    }
  }
  return { config };
}

/**
 * Normalize `providers[].auth` — the non-static key path (`keycloak-cli` or a
 * plugin `command` that prints a token). Strict on purpose: an unknown `kind`
 * is a manifest error rather than a silent fallback to a static key, which
 * would leave the provider looking configured and failing with a bare 401 on
 * every request.
 */
function normalizePluginProviderAuth(
  raw: unknown,
  providerId: string
): { auth?: PluginProviderAuth; error?: string } {
  const at = `providers.${providerId}.auth`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: `${at}: must be an object` };
  }
  const row = raw as Record<string, unknown>;
  const kind = asNonEmptyString(row.kind);
  if (kind === "command") {
    return normalizePluginProviderCommandAuth(row.command, at);
  }
  if (kind !== "keycloak-cli") {
    return { error: `${at}: "kind" must be "keycloak-cli" or "command"` };
  }
  const kcRaw = row.keycloak;
  if (!kcRaw || typeof kcRaw !== "object" || Array.isArray(kcRaw)) {
    return { error: `${at}: "keycloak" must be an object` };
  }
  const kc = kcRaw as Record<string, unknown>;
  const url = asNonEmptyString(kc.url).replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) {
    return { error: `${at}.keycloak: "url" must be an http(s) URL` };
  }
  const realm = asNonEmptyString(kc.realm);
  if (!realm) {
    return { error: `${at}.keycloak: "realm" is required` };
  }
  const clientId = asNonEmptyString(kc.clientId);
  if (!clientId) {
    return { error: `${at}.keycloak: "clientId" is required` };
  }
  const keycloak: PluginProviderKeycloak = { url, realm, clientId };
  const clientSecretEnv = asNonEmptyString(kc.clientSecretEnv);
  if (clientSecretEnv) {
    if (!ENV_NAME_RE.test(clientSecretEnv)) {
      return {
        error: `${at}.keycloak: "clientSecretEnv" "${clientSecretEnv}" is not a valid environment variable name`,
      };
    }
    keycloak.clientSecretEnv = clientSecretEnv;
  }
  return { auth: { kind: "keycloak-cli", keycloak } };
}

/** Relative script path of a plugin auth command — no absolute, no escape. */
function isPluginScriptPath(value: string): boolean {
  if (!value || value.length > 512) {
    return false;
  }
  if (path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value)) {
    return false;
  }
  const parts = value.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 && !parts.includes("..");
}

/**
 * Normalize `auth.kind: "command"` — the plugin ships the token producer.
 * Paths stay relative here: the loader resolves them inside the plugin
 * directory (and reports an error when a script is missing or escapes it).
 */
function normalizePluginProviderCommandAuth(
  raw: unknown,
  at: string
): { auth?: PluginProviderAuth; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: `${at}: "command" must be an object` };
  }
  const row = raw as Record<string, unknown>;
  const exec = asNonEmptyString(row.exec);
  if (!exec) {
    return { error: `${at}.command: "exec" is required` };
  }
  if (!isPluginScriptPath(exec)) {
    return {
      error: `${at}.command: "exec" must be a path inside the plugin directory`,
    };
  }
  const command: PluginProviderCommand = { exec };
  const loginCommand = asNonEmptyString(row.loginCommand);
  if (loginCommand) {
    if (!isPluginScriptPath(loginCommand)) {
      return {
        error: `${at}.command: "loginCommand" must be a path inside the plugin directory`,
      };
    }
    command.loginCommand = loginCommand;
  }
  const statusCommand = asNonEmptyString(row.statusCommand);
  if (statusCommand) {
    if (!isPluginScriptPath(statusCommand)) {
      return {
        error: `${at}.command: "statusCommand" must be a path inside the plugin directory`,
      };
    }
    command.statusCommand = statusCommand;
  }
  if (row.loginLabel !== undefined) {
    if (
      !row.loginLabel ||
      typeof row.loginLabel !== "object" ||
      Array.isArray(row.loginLabel)
    ) {
      return { error: `${at}.command: "loginLabel" must be an object` };
    }
    const rawLabel = row.loginLabel as Record<string, unknown>;
    const label: { ru?: string; en?: string } = {};
    for (const lang of ["ru", "en"] as const) {
      const value = asNonEmptyString(rawLabel[lang]);
      if (rawLabel[lang] !== undefined && !value) {
        return {
          error: `${at}.command.loginLabel.${lang} must be a non-empty string`,
        };
      }
      if (value) {
        if (value.length > 64) {
          return {
            error: `${at}.command.loginLabel.${lang} must be at most 64 chars`,
          };
        }
        label[lang] = value;
      }
    }
    if (label.ru || label.en) {
      command.loginLabel = label;
    }
  }
  const timeoutMs = Number(row.timeoutMs);
  if (row.timeoutMs !== undefined) {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 300_000) {
      return {
        error: `${at}.command: "timeoutMs" must be 1000..300000`,
      };
    }
    command.timeoutMs = Math.floor(timeoutMs);
  }
  const loginTimeoutMs = Number(row.loginTimeoutMs);
  if (row.loginTimeoutMs !== undefined) {
    if (
      !Number.isFinite(loginTimeoutMs) ||
      loginTimeoutMs < 1_000 ||
      loginTimeoutMs > 600_000
    ) {
      return {
        error: `${at}.command: "loginTimeoutMs" must be 1000..600000`,
      };
    }
    command.loginTimeoutMs = Math.floor(loginTimeoutMs);
  }
  if (row.env !== undefined) {
    if (!Array.isArray(row.env)) {
      return { error: `${at}.command: "env" must be an array of env names` };
    }
    const env: string[] = [];
    for (const entry of row.env) {
      const name = asNonEmptyString(entry);
      if (!ENV_NAME_RE.test(name)) {
        return {
          error: `${at}.command: "env" name "${name}" is not a valid environment variable name`,
        };
      }
      if (!env.includes(name)) {
        env.push(name);
      }
    }
    if (env.length > 20) {
      return { error: `${at}.command: "env" accepts at most 20 names` };
    }
    if (env.length) {
      command.env = env;
    }
  }
  return { auth: { kind: "command", command } };
}

/** Normalize one declared provider row of `contributes.providers`. */
export function normalizePluginProvider(
  raw: unknown
): { provider?: PluginProviderContribution; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "providers entry must be an object" };
  }
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  if (!id) {
    return { error: "id is required" };
  }
  const baseUrl =
    typeof row.baseUrl === "string"
      ? row.baseUrl.trim().replace(/\/$/, "")
      : "";
  if (!baseUrl) {
    return { error: `providers.${id}: baseUrl is required` };
  }
  const provider: PluginProviderContribution = { id, baseUrl };
  if (typeof row.name === "string" && row.name.trim()) {
    provider.name = row.name.trim();
  }
  const statusUrl =
    typeof row.statusUrl === "string"
      ? row.statusUrl.trim().replace(/\/$/, "")
      : "";
  if (statusUrl && statusUrl !== baseUrl) {
    provider.statusUrl = statusUrl;
  }
  if (typeof row.apiKey === "string" && row.apiKey) {
    provider.apiKey = row.apiKey;
  }
  if (typeof row.apiKeyEnv === "string" && row.apiKeyEnv.trim()) {
    const envName = row.apiKeyEnv.trim();
    if (!ENV_NAME_RE.test(envName)) {
      return {
        error: `providers.${id}: apiKeyEnv "${envName}" is not a valid environment variable name`,
      };
    }
    provider.apiKeyEnv = envName;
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
  if (row.provisionSettings === true) {
    provider.provisionSettings = true;
  }
  if (row.auth !== undefined) {
    const { auth, error } = normalizePluginProviderAuth(row.auth, id);
    if (error) {
      return { error };
    }
    if (auth) {
      provider.auth = auth;
    }
  }
  return { provider };
}

/**
 * Gateway address of a base URL (`scheme://host[:port]/path`, no trailing
 * slash). Two rows on the same gateway — even with a different id or a
 * pasted token — share this key.
 */
export function providerBaseUrlKey(raw: string): string {
  try {
    const url = new URL(String(raw || "").trim());
    const origin = url.origin && url.origin !== "null" ? url.origin : "";
    if (!origin) {
      return "";
    }
    return `${origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}

/** Same gateway address, tolerating one path being a prefix of the other. */
function sameGateway(a: string, b: string): boolean {
  if (!a || !b) {
    return false;
  }
  if (a === b) {
    return true;
  }
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.startsWith(`${short}/`);
}

/**
 * Auth a plugin declared for the same gateway as `baseUrl` (any kind:
 * `keycloak-cli` or `command`).
 *
 * A provider row that was added by hand before the plugin existed (own id,
 * pasted access token) points at the same gateway — without the plugin's
 * `auth` block nothing refreshes that key and the row dies with a 401 after
 * the access token expires (~30 min). See docs/plugins.md → `providers[].auth`.
 */
export function pluginAuthForBaseUrl(
  pluginRows: readonly PluginProviderContribution[],
  baseUrl: string
): PluginProviderAuth | undefined {
  const key = providerBaseUrlKey(baseUrl);
  if (!key) {
    return undefined;
  }
  for (const row of pluginRows) {
    if (!row.auth) {
      continue;
    }
    if (sameGateway(providerBaseUrlKey(row.baseUrl), key)) {
      return row.auth;
    }
  }
  return undefined;
}

/**
 * Auth a plugin declared for the same **provider identity** as the row: same
 * `id` as a plugin provider that declares auth. Covers the alias-hostname
 * case the old hostname probe (`/gennadiy/i` over id/name/baseUrl) used to
 * match — a hand-made row keeping the plugin's provider id points at the same
 * provider even when its `baseUrl` is spelled differently (host alias, another
 * path). The row's own `auth`, when declared, still wins (checked by the
 * caller).
 */
export function pluginAuthForProviderId(
  pluginRows: readonly PluginProviderContribution[],
  providerId: string
): PluginProviderAuth | undefined {
  const id = String(providerId || "").trim();
  if (!id) {
    return undefined;
  }
  for (const row of pluginRows) {
    if (row.auth && row.id === id) {
      return row.auth;
    }
  }
  return undefined;
}

/**
 * Hint match — the old `isGennadiyProvider` criteria anchored to the plugin's
 * own provider id: a row whose id / name / baseUrl contains the provider id as
 * a word («id/name/baseUrl со словом gennadiy», US-2) points at that provider.
 * This covers alias hosts and hand-made rows whose gateway URL is spelled
 * differently. Accepted risk (spec §7, FR-AUT-01): a foreign row that merely
 * mentions the provider id inherits the plugin auth — the same boundary the
 * old hostname probe had; the case table in design.md pins it down. Ids
 * shorter than 4 characters are never used as hints.
 */
export function pluginAuthForHint<
  T extends { id?: string; name?: string; baseUrl?: string }
>(
  pluginRows: readonly PluginProviderContribution[],
  row: T
): PluginProviderAuth | undefined {
  const haystack = [row.id, row.name, row.baseUrl]
    .filter((part) => String(part || "").trim())
    .join("\n");
  for (const pluginRow of pluginRows) {
    if (!pluginRow.auth) {
      continue;
    }
    const hint = hintWordRegExp(pluginRow.id);
    if (hint && hint.test(haystack)) {
      return pluginRow.auth;
    }
  }
  return undefined;
}

function hintWordRegExp(id: string): RegExp | undefined {
  const word = String(id || "").trim();
  if (word.length < 4) {
    return undefined;
  }
  return new RegExp(
    `(?<![A-Za-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`,
    "i"
  );
}

/**
 * Give provider rows on a plugin-declared gateway the plugin's `auth` block
 * (the live token + refresh path). A row that declares its own auth is left
 * untouched — with one exception: the legacy `keycloak-cli` kind. The host
 * runs no Keycloak store/refresh of its own any more, so such a row (old
 * installs declare it in user settings) is routed to the same plugin scripts
 * when a plugin covers that provider/gateway. The plugin scripts read the same
 * CLI token store the old host path read, so an already-signed-in session
 * keeps working without a re-login (docs/plugins.md → «Мост старой
 * дистрибуции: keycloak-cli → плагин»). A user row keeps its id / baseUrl /
 * apiKey and only inherits the non-static auth, so "user row wins" still
 * holds for everything else.
 *
 * Match order: provider identity (same id) → gateway URL (prefix/nested) →
 * hint word in id/name/baseUrl (FR-AUT-01, alias rows).
 */
export function inheritPluginAuth<
  T extends { id: string; name?: string; baseUrl?: string; auth?: { kind?: string } }
>(
  rows: readonly T[],
  pluginRows: readonly PluginProviderContribution[]
): T[] {
  return rows.map((row) => {
    const declaredKind = String(row.auth?.kind || "").trim();
    if (row.auth && declaredKind !== "keycloak-cli") {
      return row;
    }
    const auth =
      pluginAuthForProviderId(pluginRows, row.id) ??
      pluginAuthForBaseUrl(pluginRows, String(row.baseUrl || "")) ??
      pluginAuthForHint(pluginRows, row);
    // `PluginProviderAuth` fits the row's structural `auth` field.
    return auth ? ({ ...row, auth } as T) : row;
  });
}

/** Normalize one declared model row of `contributes.models`. */
export function normalizePluginModel(
  raw: unknown,
  providerIds: ReadonlySet<string>,
  soleProviderId: string | undefined
): { model?: PluginModelContribution; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "models entry must be an object" };
  }
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  if (!id) {
    return { error: "id is required" };
  }
  const declared =
    typeof row.providerId === "string" ? row.providerId.trim() : "";
  let providerId = declared;
  if (!providerId) {
    if (!soleProviderId) {
      return {
        error: `models.${id}: providerId is required when the plugin declares ${providerIds.size} providers`,
      };
    }
    providerId = soleProviderId;
  } else if (!providerIds.has(providerId)) {
    return {
      error: `models.${id}: providerId "${providerId}" is not declared by this plugin`,
    };
  }
  const model: PluginModelContribution = { id, providerId };
  if (typeof row.label === "string" && row.label.trim()) {
    model.label = row.label.trim();
  }
  if (typeof row.apiModelId === "string" && row.apiModelId.trim()) {
    model.apiModelId = row.apiModelId.trim();
  }
  for (const key of ["contextWindow", "maxOutputTokens"] as const) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      model[key] = Math.floor(value);
    }
  }
  for (const key of ["enabled", "favorite", "supportsVision"] as const) {
    if (typeof row[key] === "boolean") {
      model[key] = row[key] as boolean;
    }
  }
  return { model };
}

/** Tool names Harbor ships itself — a plugin may not shadow them. */
const BUILTIN_TOOL_NAMES = new Set([
  "read",
  "grep",
  "ls",
  "edit",
  "write",
  "bash",
  "run_commands",
  "ask_question",
  "update_todo",
  "update_spec_progress",
  "verify_edits",
  "spawn_agent",
  "inspect_images",
  "code_nav",
  "rename_symbol",
  "remember",
  "fetch_web_content",
  "http_request",
  "tools_activate",
  "find",
  "team_spawn",
  "team_update",
]);

const TOOL_NAME_RE = /^[a-z][a-z0-9_]{0,63}$/;
const HOOK_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HOOK_EVENTS: readonly PluginHookEvent[] = [
  "beforeTool",
  "afterTool",
  "turnStart",
  "turnEnd",
];

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Normalize one declared hook row of `contributes.hooks`. */
export function normalizePluginHook(
  raw: unknown
): { hook?: PluginHookContribution; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "hooks entry must be an object" };
  }
  const row = raw as Record<string, unknown>;
  const id = asNonEmptyString(row.id);
  if (!HOOK_ID_RE.test(id)) {
    return { error: `hooks entry needs an "id" matching ${HOOK_ID_RE}` };
  }
  const event = asNonEmptyString(row.event) as PluginHookEvent;
  if (!HOOK_EVENTS.includes(event)) {
    return {
      error: `hooks.${id}: "event" must be one of ${HOOK_EVENTS.join(", ")}`,
    };
  }
  const actionsRaw = row.actions;
  if (!Array.isArray(actionsRaw) || !actionsRaw.length) {
    return { error: `hooks.${id}: "actions" must be a non-empty array` };
  }
  const actions: PluginHookAction[] = [];
  for (let i = 0; i < actionsRaw.length; i++) {
    const rawAction = actionsRaw[i];
    if (!rawAction || typeof rawAction !== "object" || Array.isArray(rawAction)) {
      return { error: `hooks.${id}.actions[${i}] must be an object` };
    }
    const action = rawAction as Record<string, unknown>;
    const type = asNonEmptyString(action.type);
    if (type === "block") {
      const reason = asNonEmptyString(action.reason);
      if (!reason) {
        return { error: `hooks.${id}.actions[${i}]: block needs "reason"` };
      }
      actions.push({ type: "block", reason });
    } else if (type === "notify") {
      const message = asNonEmptyString(action.message);
      if (!message) {
        return { error: `hooks.${id}.actions[${i}]: notify needs "message"` };
      }
      actions.push({ type: "notify", message });
    } else if (type === "appendPrompt") {
      const text = asNonEmptyString(action.text);
      if (!text) {
        return { error: `hooks.${id}.actions[${i}]: appendPrompt needs "text"` };
      }
      actions.push({ type: "appendPrompt", text });
    } else if (type === "runCommand") {
      const command = asNonEmptyString(action.command);
      if (!command) {
        return { error: `hooks.${id}.actions[${i}]: runCommand needs "command"` };
      }
      const runAction: Extract<PluginHookAction, { type: "runCommand" }> = {
        type: "runCommand",
        command,
      };
      const cwd = asNonEmptyString(action.cwd);
      if (cwd) {
        runAction.cwd = cwd;
      }
      if (typeof action.timeoutMs === "number" && action.timeoutMs > 0) {
        runAction.timeoutMs = Math.floor(action.timeoutMs);
      }
      if (action.quiet === true) {
        runAction.quiet = true;
      }
      actions.push(runAction);
    } else {
      return {
        error: `hooks.${id}.actions[${i}]: unknown action type "${type}"`,
      };
    }
  }
  const hook: PluginHookContribution = { id, event, actions };
  if (row.when !== undefined) {
    if (!row.when || typeof row.when !== "object" || Array.isArray(row.when)) {
      return { error: `hooks.${id}: "when" must be an object` };
    }
    const when = row.when as Record<string, unknown>;
    const tools = asStringArray(when.tools);
    const inputMatches = asNonEmptyString(when.inputMatches);
    if (when.tools !== undefined && !tools.length) {
      return { error: `hooks.${id}: "when.tools" must be a non-empty array` };
    }
    if (inputMatches) {
      try {
        new RegExp(inputMatches);
      } catch {
        return { error: `hooks.${id}: "when.inputMatches" is not a valid regexp` };
      }
    }
    const whenFilter: NonNullable<PluginHookContribution["when"]> = {};
    if (tools.length) {
      whenFilter.tools = tools;
    }
    if (inputMatches) {
      whenFilter.inputMatches = inputMatches;
    }
    hook.when = whenFilter;
  }
  return { hook };
}

/** Normalize one declared tool row of `contributes.tools`. */
export function normalizePluginTool(
  raw: unknown
): { tool?: PluginToolContribution; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "tools entry must be an object" };
  }
  const row = raw as Record<string, unknown>;
  const name = asNonEmptyString(row.name);
  if (!TOOL_NAME_RE.test(name)) {
    return { error: `tools entry needs a "name" matching ${TOOL_NAME_RE}` };
  }
  if (name.startsWith("plugin__")) {
    return { error: `tools.${name}: the "plugin__" prefix is reserved` };
  }
  if (BUILTIN_TOOL_NAMES.has(name) || name.startsWith("mcp__")) {
    return { error: `tools.${name}: name shadows a built-in tool` };
  }
  const description = asNonEmptyString(row.description);
  if (!description) {
    return { error: `tools.${name}: "description" is required` };
  }
  const runRaw = row.run;
  if (!runRaw || typeof runRaw !== "object" || Array.isArray(runRaw)) {
    return { error: `tools.${name}: "run" must be an object` };
  }
  const runRow = runRaw as Record<string, unknown>;
  let run: PluginToolRun;
  if (typeof runRow.command === "string" && runRow.command.trim()) {
    run = { kind: "command", command: runRow.command.trim() };
  } else if (
    runRow.http &&
    typeof runRow.http === "object" &&
    !Array.isArray(runRow.http)
  ) {
    const http = runRow.http as Record<string, unknown>;
    const url = asNonEmptyString(http.url);
    if (!url) {
      return { error: `tools.${name}: run.http.url is required` };
    }
    const httpRun: Extract<PluginToolRun, { kind: "http" }> = {
      kind: "http",
      method: asNonEmptyString(http.method).toUpperCase() || "GET",
      url,
    };
    if (http.headers && typeof http.headers === "object" && !Array.isArray(http.headers)) {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(http.headers as Record<string, unknown>)) {
        headers[k] = String(v ?? "");
      }
      httpRun.headers = headers;
    }
    if (typeof http.body === "string" && http.body) {
      httpRun.body = http.body;
    }
    run = httpRun;
  } else if (
    runRow.openapi &&
    typeof runRow.openapi === "object" &&
    !Array.isArray(runRow.openapi)
  ) {
    const openapi = runRow.openapi as Record<string, unknown>;
    const spec = asNonEmptyString(openapi.spec);
    if (!spec) {
      return { error: `tools.${name}: run.openapi.spec is required` };
    }
    run = {
      kind: "openapi",
      spec,
      ...(Array.isArray(openapi.operations)
        ? { operations: asStringArray(openapi.operations) }
        : {}),
    };
  } else {
    return {
      error: `tools.${name}: "run" needs "command", "http.url" or "openapi.spec"`,
    };
  }
  const inputSchema =
    row.inputSchema &&
    typeof row.inputSchema === "object" &&
    !Array.isArray(row.inputSchema)
      ? (row.inputSchema as Record<string, unknown>)
      : {};
  const tool: PluginToolContribution = {
    name,
    description,
    inputSchema,
    run,
    args: asStringArray(row.args),
    env:
      row.env && typeof row.env === "object" && !Array.isArray(row.env)
        ? Object.fromEntries(
            Object.entries(row.env as Record<string, unknown>).map(([k, v]) => [
              k,
              String(v ?? ""),
            ])
          )
        : {},
  };
  if (typeof row.timeoutMs === "number" && row.timeoutMs > 0) {
    tool.timeoutMs = Math.floor(row.timeoutMs);
  }
  return { tool };
}

const SETTINGS_FIELD_ID_RE = /^[a-z][a-z0-9_]{0,63}$/;
const SETTINGS_FIELD_TYPES: readonly PluginSettingsField["type"][] = [
  "text",
  "number",
  "toggle",
  "select",
  "file",
  "multi",
];

/** Normalize `contributes.settings` (a plugin's Settings page). */
export function normalizePluginSettings(
  raw: unknown
): { settings?: PluginSettingsContribution; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "settings must be an object" };
  }
  const row = raw as Record<string, unknown>;
  const fieldsRaw = row.fields;
  if (!Array.isArray(fieldsRaw) || !fieldsRaw.length) {
    return { error: "settings.fields must be a non-empty array" };
  }
  const fields: PluginSettingsField[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < fieldsRaw.length; i++) {
    const rawField = fieldsRaw[i];
    if (!rawField || typeof rawField !== "object" || Array.isArray(rawField)) {
      return { error: `settings.fields[${i}] must be an object` };
    }
    const field = rawField as Record<string, unknown>;
    const id = asNonEmptyString(field.id);
    if (!SETTINGS_FIELD_ID_RE.test(id)) {
      return {
        error: `settings.fields[${i}]: "id" must match ${SETTINGS_FIELD_ID_RE}`,
      };
    }
    if (seen.has(id)) {
      return { error: `settings.fields[${i}]: duplicate id "${id}"` };
    }
    seen.add(id);
    const type = asNonEmptyString(field.type) as PluginSettingsField["type"];
    if (!SETTINGS_FIELD_TYPES.includes(type)) {
      return {
        error: `settings.fields.${id}: "type" must be one of ${SETTINGS_FIELD_TYPES.join(", ")}`,
      };
    }
    const out: PluginSettingsField = {
      id,
      label: asNonEmptyString(field.label) || id,
      type,
    };
    if (field.secret === true) {
      out.secret = true;
    }
    if (type === "select") {
      const options = asStringArray(field.options);
      if (options.length < 2) {
        return {
          error: `settings.fields.${id}: select needs at least two options`,
        };
      }
      out.options = options;
    }
    const def = field.default;
    if (type === "toggle" && typeof def === "boolean") {
      out.default = def;
    } else if (type === "number" && typeof def === "number" && Number.isFinite(def)) {
      out.default = def;
    } else if ((type === "text" || type === "select") && typeof def === "string") {
      out.default = def;
    }
    if (type === "select" && typeof out.default === "string" && out.options && !out.options.includes(out.default)) {
      return {
        error: `settings.fields.${id}: default "${out.default}" is not one of the options`,
      };
    }
    fields.push(out);
  }
  return { settings: { fields } };
}

/** Parse + validate a raw `harbor-plugin.json` object. */
export function parsePluginManifest(
  raw: unknown
): ManifestParseResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errors: ["manifest must be a JSON object"] };
  }
  const row = raw as Record<string, unknown>;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!NAME_RE.test(name)) {
    errors.push(
      `"name" must match ${NAME_RE} (lowercase letters, digits, dot, dash, underscore)`
    );
  }
  const version =
    typeof row.version === "string" && row.version.trim()
      ? row.version.trim()
      : "0.0.0";
  const displayName =
    typeof row.displayName === "string" && row.displayName.trim()
      ? row.displayName.trim()
      : name;
  const description =
    typeof row.description === "string" ? row.description.trim() : "";

  const contributesRaw =
    row.contributes && typeof row.contributes === "object"
      ? (row.contributes as Record<string, unknown>)
      : {};
  const skills = asStringArray(contributesRaw.skills);
  const commands = asStringArray(contributesRaw.commands);
  const rules = asStringArray(contributesRaw.rules);
  const mcpServers: Record<string, unknown>[] = [];

  const providers: PluginProviderContribution[] = [];
  if (contributesRaw.providers !== undefined) {
    if (!Array.isArray(contributesRaw.providers)) {
      errors.push(`"contributes.providers" must be an array`);
    } else {
      const seenProviderIds = new Set<string>();
      contributesRaw.providers.forEach((entry, i) => {
        const { provider, error } = normalizePluginProvider(entry);
        if (error) {
          errors.push(`contributes.providers[${i}]: ${error}`);
          return;
        }
        if (provider && seenProviderIds.has(provider.id)) {
          errors.push(`contributes.providers[${i}]: duplicate id "${provider.id}"`);
          return;
        }
        if (provider) {
          seenProviderIds.add(provider.id);
          providers.push(provider);
        }
      });
    }
  }

  const models: PluginModelContribution[] = [];
  if (contributesRaw.models !== undefined) {
    if (!Array.isArray(contributesRaw.models)) {
      errors.push(`"contributes.models" must be an array`);
    } else {
      const seenModelIds = new Set<string>();
      const soleProviderId =
        providers.length === 1 ? providers[0].id : undefined;
      const providerIds = new Set(providers.map((p) => p.id));
      contributesRaw.models.forEach((entry, i) => {
        const { model, error } = normalizePluginModel(
          entry,
          providerIds,
          soleProviderId
        );
        if (error) {
          errors.push(`contributes.models[${i}]: ${error}`);
          return;
        }
        if (model && seenModelIds.has(model.id)) {
          errors.push(`contributes.models[${i}]: duplicate id "${model.id}"`);
          return;
        }
        if (model) {
          seenModelIds.add(model.id);
          models.push(model);
        }
      });
    }
  }
  if (contributesRaw.mcpServers !== undefined) {
    const list = contributesRaw.mcpServers;
    if (!Array.isArray(list)) {
      errors.push(`"contributes.mcpServers" must be an array`);
    } else {
      list.forEach((entry, i) => {
        const { config, error } = normalizePluginMcpServer(entry, name);
        if (error) {
          errors.push(`contributes.mcpServers[${i}]: ${error}`);
        } else if (config) {
          mcpServers.push(entry as Record<string, unknown>);
        }
      });
    }
  }

  for (const entry of [...skills, ...commands, ...rules]) {
    if (path.isAbsolute(entry) || entry.split(/[\\/]/).includes("..")) {
      errors.push(
        `"${entry}" must be a relative path inside the plugin directory`
      );
    }
  }

  const hooks: PluginHookContribution[] = [];
  if (contributesRaw.hooks !== undefined) {
    if (!Array.isArray(contributesRaw.hooks)) {
      errors.push(`"contributes.hooks" must be an array`);
    } else {
      const seenHookIds = new Set<string>();
      contributesRaw.hooks.forEach((entry, i) => {
        const { hook, error } = normalizePluginHook(entry);
        if (error) {
          errors.push(`contributes.hooks[${i}]: ${error}`);
          return;
        }
        if (hook && seenHookIds.has(hook.id)) {
          errors.push(`contributes.hooks[${i}]: duplicate id "${hook.id}"`);
          return;
        }
        if (hook) {
          seenHookIds.add(hook.id);
          hooks.push(hook);
        }
      });
    }
  }

  const tools: PluginToolContribution[] = [];
  if (contributesRaw.tools !== undefined) {
    if (!Array.isArray(contributesRaw.tools)) {
      errors.push(`"contributes.tools" must be an array`);
    } else {
      const seenToolNames = new Set<string>();
      contributesRaw.tools.forEach((entry, i) => {
        const { tool, error } = normalizePluginTool(entry);
        if (error) {
          errors.push(`contributes.tools[${i}]: ${error}`);
          return;
        }
        if (tool && seenToolNames.has(tool.name)) {
          errors.push(`contributes.tools[${i}]: duplicate name "${tool.name}"`);
          return;
        }
        if (tool) {
          seenToolNames.add(tool.name);
          tools.push(tool);
        }
      });
    }
  }

  let settings: PluginSettingsContribution | undefined;
  if (contributesRaw.settings !== undefined) {
    const { settings: parsedSettings, error } = normalizePluginSettings(
      contributesRaw.settings
    );
    if (error) {
      errors.push(`contributes.settings: ${error}`);
    } else {
      settings = parsedSettings;
    }
  }

  if (errors.length) {
    return { errors };
  }
  return {
    manifest: {
      name,
      version,
      displayName,
      description,
      contributes: {
        skills,
        commands,
        rules,
        mcpServers,
        providers,
        models,
        hooks,
        tools,
        ...(settings ? { settings } : {}),
      },
    },
    errors: [],
  };
}
