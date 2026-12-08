/**
 * Settings -> Plugins payload builder — shared by the VS Code host and the
 * JetBrains sidecar so both shells render identical data.
 */
import { HarborPluginInfo, listHarborPlugins, pluginsStateFilePath } from "./loader";
import { readPluginSettings } from "./settingsStore";

/** Mask for secret field values in UI payloads (never the real value). */
export const SECRET_SETTINGS_MASK = "••••••••";

export interface PluginSettingsFieldPayload {
  id: string;
  label: string;
  type: "text" | "number" | "toggle" | "select" | "file" | "multi";
  secret?: boolean;
  options?: string[];
  default?: string | number | boolean;
}

export interface PluginsListEntry {
  name: string;
  displayName: string;
  description: string;
  version: string;
  source: "workspace" | "global";
  enabled: boolean;
  rootDir: string;
  errors: string[];
  contributes: {
    skills: number;
    commands: number;
    rules: number;
    mcpServers: Array<{ id: string; name: string; transport: string }>;
    hooks: number;
    tools: number;
  };
  /** Settings page of the plugin (present when `contributes.settings` is set). */
  settings?: {
    fields: PluginSettingsFieldPayload[];
    /** Saved values; secret fields are masked with `SECRET_SETTINGS_MASK`. */
    values: Record<string, unknown>;
  };
}

export interface PluginsListPayload {
  plugins: PluginsListEntry[];
  stateFile: string;
}

export function pluginToListEntry(p: HarborPluginInfo): PluginsListEntry {
  return {
    name: p.name,
    displayName: p.displayName,
    description: p.description,
    version: p.version,
    source: p.source,
    enabled: p.enabled,
    rootDir: p.rootDir,
    errors: p.errors,
    contributes: {
      skills: p.contributions.skills.length,
      commands: p.contributions.commands.length,
      rules: p.contributions.rules.length,
      mcpServers: p.contributions.mcpServers.map((s) => ({
        id: s.id,
        name: s.name,
        transport: s.transport,
      })),
      hooks: p.contributions.hooks.length,
      tools: p.contributions.tools.length,
    },
    ...(p.contributions.settings
      ? {
          settings: {
            fields: p.contributions.settings.fields.map((f) => ({
              id: f.id,
              label: f.label,
              type: f.type,
              ...(f.secret ? { secret: true } : {}),
              ...(f.options ? { options: [...f.options] } : {}),
              ...(f.secret ? {} : f.default !== undefined ? { default: f.default } : {}),
            })),
            values: (() => {
              const saved = readPluginSettings(p.name);
              const masked: Record<string, unknown> = {};
              for (const f of p.contributions.settings.fields) {
                const value = saved[f.id];
                if (value === undefined) {
                  if (f.default !== undefined) {
                    masked[f.id] = f.default;
                  }
                  continue;
                }
                masked[f.id] = f.secret ? SECRET_SETTINGS_MASK : value;
              }
              return masked;
            })(),
          },
        }
      : {}),
  };
}

export function buildPluginsListPayload(cwd: string): PluginsListPayload {
  return {
    plugins: listHarborPlugins(cwd, { force: true }).map(pluginToListEntry),
    stateFile: pluginsStateFilePath(),
  };
}
