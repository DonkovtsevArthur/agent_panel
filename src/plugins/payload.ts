/**
 * Settings -> Plugins payload builder — shared by the VS Code host and the
 * JetBrains sidecar so both shells render identical data.
 */
import { HarborPluginInfo, listHarborPlugins, pluginsStateFilePath } from "./loader";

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
    },
  };
}

export function buildPluginsListPayload(cwd: string): PluginsListPayload {
  return {
    plugins: listHarborPlugins(cwd, { force: true }).map(pluginToListEntry),
    stateFile: pluginsStateFilePath(),
  };
}
