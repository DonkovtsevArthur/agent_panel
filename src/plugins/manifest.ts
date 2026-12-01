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
  return { provider };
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

  if (errors.length) {
    return { errors };
  }
  return {
    manifest: {
      name,
      version,
      displayName,
      description,
      contributes: { skills, commands, rules, mcpServers, providers, models },
    },
    errors: [],
  };
}
