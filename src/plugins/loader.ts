/**
 * Harbor plugin discovery — vscode-free (works in the VS Code host, the
 * JetBrains sidecar and tests).
 *
 * Store layout:
 *   `~/.harbor/plugins/<name>/`      — global plugins (all workspaces)
 *   `<workspace>/.harbor/plugins/<name>/` — workspace plugins
 * A plugin directory contains `harbor-plugin.json` plus its contribution
 * files. Enable/disable state lives in `~/.harbor/plugins-state.json`
 * (shared by both IDE shells), so a toggle in Settings applies everywhere.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { McpServerConfig } from "../mcp/types";
import {
  normalizePluginHook,
  normalizePluginMcpServer,
  normalizePluginSettings,
  normalizePluginTool,
  parsePluginManifest,
  PLUGIN_MANIFEST_FILE,
  type PluginHookContribution,
  type PluginModelContribution,
  type PluginProviderContribution,
  type PluginSettingsContribution,
  type PluginToolContribution,
} from "./manifest";
import { expandOpenApiTool, type PluginToolWithOwner } from "./openapiTools";
import { workspaceIsTrusted } from "../piInstructions";

export type HarborPluginSource = "workspace" | "global";

export interface HarborPluginContributions {
  /** Absolute dirs whose one-level children are skills (SKILL.md). */
  skills: string[];
  /** Absolute dirs of `*.md` slash-command templates. */
  commands: string[];
  /** Absolute `*.md` rule files (merged into the turn system prompt). */
  rules: string[];
  /** Normalized MCP servers (ids namespaced with the plugin name). */
  mcpServers: McpServerConfig[];
  /** Providers declared in `contributes.providers` (normalized). */
  providers: PluginProviderContribution[];
  /** Models declared in `contributes.models` (providerId resolved). */
  models: PluginModelContribution[];
  /** Hooks declared in `contributes.hooks` (normalized). */
  hooks: PluginHookContribution[];
  /** Tools declared in `contributes.tools` (normalized). */
  tools: PluginToolContribution[];
  /** Settings page declared in `contributes.settings` (if any). */
  settings?: PluginSettingsContribution;
}

/** Provider row of an enabled plugin, tagged with its owner. */
export interface PluginProviderRow extends PluginProviderContribution {
  pluginId: string;
}

/** Model row of an enabled plugin, tagged with its owner. */
export interface PluginModelRow extends PluginModelContribution {
  pluginId: string;
}

export interface HarborPluginInfo {
  /** Plugin name — stable id used by the enable/disable state. */
  id: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  rootDir: string;
  source: HarborPluginSource;
  enabled: boolean;
  contributions: HarborPluginContributions;
  /** Manifest / contribution problems — surfaced in Settings -> Plugins. */
  errors: string[];
}

export interface ListPluginsOptions {
  /** Bypass the short-lived cache (Settings refresh / after install). */
  force?: boolean;
  /** Override the disabled-names state (tests). */
  disabled?: string[];
  /** Override the explicitly-enabled workspace plugin names (tests). */
  workspaceEnabled?: string[];
  /**
   * Workspace trust from the host (`vscode.workspace.isTrusted`). `false`
   * drops `<workspace>/.harbor/plugins` entirely — an untrusted workspace must
   * not contribute hooks / tools / rules (same rule as the project `.pi/`
   * copy). Defaults to `workspaceIsTrusted()`; headless hosts count as trusted.
   */
  isTrusted?: boolean;
}

const STATE_FILE = path.join(os.homedir(), ".harbor", "plugins-state.json");
const CACHE_TTL_MS = 1500;

const cache = new Map<
  string,
  {
    at: number;
    disabled: string[];
    workspaceEnabled: string[];
    isTrusted: boolean;
    plugins: HarborPluginInfo[];
  }
>();

export function globalPluginsRoot(): string {
  return path.join(os.homedir(), ".harbor", "plugins");
}

export function workspacePluginsRoot(cwd: string): string {
  return path.join(cwd, ".harbor", "plugins");
}

export function pluginsStateFilePath(): string {
  return STATE_FILE;
}

export function invalidatePluginsCache(): void {
  cache.clear();
}

/** Enable/disable + opt-in state persisted in `~/.harbor/plugins-state.json`. */
interface PluginStateFile {
  disabled: string[];
  workspaceEnabled: string[];
}

function cleanNameList(value: unknown): string[] {
  return (Array.isArray(value) ? value : [])
    .map((n: unknown) => String(n || "").trim())
    .filter(Boolean)
    .filter((n: string, i: number, all: string[]) => all.indexOf(n) === i);
}

function readPluginStateFile(): PluginStateFile {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      disabled: cleanNameList(raw?.disabled),
      workspaceEnabled: cleanNameList(raw?.workspaceEnabled),
    };
  } catch {
    return { disabled: [], workspaceEnabled: [] };
  }
}

function writePluginStateFile(state: PluginStateFile): void {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(
    STATE_FILE,
    `${JSON.stringify(
      { disabled: state.disabled, workspaceEnabled: state.workspaceEnabled },
      null,
      2
    )}\n`,
    "utf8"
  );
}

/** Disabled plugin names (enable/disable state shared by both IDEs). */
export function readPluginsState(): string[] {
  return readPluginStateFile().disabled;
}

/**
 * Workspace plugins the user explicitly enabled. A plugin shipped inside
 * `<workspace>/.harbor/plugins` starts **disabled**: checking out a repo must
 * never be enough to run its hooks / tools (they execute without approval) —
 * the user has to turn it on in Settings -> Plugins first.
 */
export function readWorkspacePluginsState(): string[] {
  return readPluginStateFile().workspaceEnabled;
}

/**
 * Toggle one plugin; returns the new disabled list. Workspace plugins need
 * `opts.source: "workspace"` (or `opts.cwd`) so that enabling one records the
 * explicit opt-in in `workspaceEnabled`.
 */
export function setPluginEnabled(
  name: string,
  enabled: boolean,
  opts: { source?: HarborPluginSource; cwd?: string } = {}
): string[] {
  const key = String(name || "").trim();
  if (!key) {
    return readPluginsState();
  }
  const state = readPluginStateFile();
  let source = opts.source;
  if (!source && opts.cwd) {
    source = findHarborPlugin(opts.cwd, key, { force: true })?.source;
  }
  const disabled = state.disabled.filter((n) => n !== key);
  if (!enabled) {
    disabled.push(key);
  }
  const workspaceEnabled = state.workspaceEnabled.filter((n) => n !== key);
  if (enabled && source === "workspace") {
    workspaceEnabled.push(key);
  }
  try {
    writePluginStateFile({ disabled, workspaceEnabled });
  } catch {
    /* state stays in-memory for this call */
  }
  invalidatePluginsCache();
  return disabled;
}

/** Drop a workspace plugin's explicit opt-in (used when a plugin is removed). */
export function clearWorkspacePluginConsent(name: string): void {
  const key = String(name || "").trim();
  if (!key) {
    return;
  }
  const state = readPluginStateFile();
  const workspaceEnabled = state.workspaceEnabled.filter((n) => n !== key);
  if (workspaceEnabled.length === state.workspaceEnabled.length) {
    return;
  }
  try {
    writePluginStateFile({ ...state, workspaceEnabled });
  } catch {
    /* state stays in-memory for this call */
  }
  invalidatePluginsCache();
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function resolveInside(rootDir: string, entry: string): string | undefined {
  const abs = path.resolve(rootDir, entry);
  return isInside(rootDir, abs) ? abs : undefined;
}

/** Expand one `contributes.rules` entry: file, dir, or `dir/*.md` glob. */
function expandRuleEntry(rootDir: string, entry: string): string[] {
  const withGlob = entry.match(/^(.*)[/\\]\*\.md$/i);
  const dirOnly = withGlob ? withGlob[1] : entry;
  const abs = resolveInside(rootDir, dirOnly);
  if (!abs) {
    return [];
  }
  if (!withGlob) {
    return fs.existsSync(abs) && fs.statSync(abs).isFile() ? [abs] : [];
  }
  let names: string[] = [];
  try {
    names = fs.readdirSync(abs);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.toLowerCase().endsWith(".md"))
    .sort()
    .map((n) => path.join(abs, n))
    .filter((p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    });
}

function readPluginDir(
  dir: string,
  source: HarborPluginSource,
  disabled: string[],
  workspaceEnabled: string[]
): HarborPluginInfo | undefined {
  const manifestPath = path.join(dir, PLUGIN_MANIFEST_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (err) {
    // No manifest → not a plugin dir (skip silently); broken JSON → report.
    if (!fs.existsSync(manifestPath)) {
      return undefined;
    }
    return {
      id: path.basename(dir),
      name: path.basename(dir),
      displayName: path.basename(dir),
      description: "",
      version: "0.0.0",
      rootDir: dir,
      source,
      enabled: false,
      contributions: { skills: [], commands: [], rules: [], mcpServers: [], providers: [], models: [], hooks: [], tools: [] },
      errors: [
        `${PLUGIN_MANIFEST_FILE} is not valid JSON: ${(err as Error).message}`,
      ],
    };
  }
  const { manifest, errors } = parsePluginManifest(raw);
  if (!manifest) {
    return {
      id: path.basename(dir),
      name: path.basename(dir),
      displayName: path.basename(dir),
      description: "",
      version: "0.0.0",
      rootDir: dir,
      source,
      enabled: false,
      contributions: { skills: [], commands: [], rules: [], mcpServers: [], providers: [], models: [], hooks: [], tools: [] },
      errors,
    };
  }

  const contributions: HarborPluginContributions = {
    skills: [],
    commands: [],
    rules: [],
    mcpServers: [],
    providers: [...manifest.contributes.providers],
    models: [...manifest.contributes.models],
    hooks: [...manifest.contributes.hooks],
    tools: [...manifest.contributes.tools],
    ...(manifest.contributes.settings
      ? { settings: manifest.contributes.settings }
      : {}),
  };
  const loadErrors = [...errors];

  for (const entry of manifest.contributes.skills) {
    const abs = resolveInside(dir, entry);
    if (!abs) {
      loadErrors.push(`skills: "${entry}" escapes the plugin directory`);
      continue;
    }
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
      loadErrors.push(`skills: "${entry}" is not a directory`);
      continue;
    }
    contributions.skills.push(abs);
  }

  for (const entry of manifest.contributes.commands) {
    const abs = resolveInside(dir, entry);
    if (!abs) {
      loadErrors.push(`commands: "${entry}" escapes the plugin directory`);
      continue;
    }
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
      loadErrors.push(`commands: "${entry}" is not a directory`);
      continue;
    }
    contributions.commands.push(abs);
  }

  for (const entry of manifest.contributes.rules) {
    const files = expandRuleEntry(dir, entry);
    if (!files.length) {
      loadErrors.push(`rules: "${entry}" matched no .md files`);
      continue;
    }
    contributions.rules.push(...files);
  }

  for (const entry of manifest.contributes.mcpServers) {
    const { config, error } = normalizePluginMcpServer(entry, manifest.name);
    if (error || !config) {
      loadErrors.push(`mcpServers: ${error || "invalid entry"}`);
      continue;
    }
    contributions.mcpServers.push(config);
  }

  // `auth.kind: "command"` — the plugin ships the token script. Resolve it
  // inside the plugin directory; a missing/escaping script is a manifest error
  // that disables the plugin (a provider without a working auth would only
  // fail with a bare 401).
  contributions.providers = contributions.providers.map((provider) => {
    const auth = provider.auth;
    if (!auth || auth.kind !== "command") {
      return provider;
    }
    const command = auth.command;
    const resolved = (entry: string): string | undefined => {
      const abs = resolveInside(dir, entry);
      if (!abs) {
        return undefined;
      }
      try {
        return fs.statSync(abs).isFile() ? abs : undefined;
      } catch {
        return undefined;
      }
    };
    const exec = resolved(command.exec);
    if (!exec) {
      loadErrors.push(
        `providers.${provider.id}.auth.command: "${command.exec}" is not a file inside the plugin directory`
      );
      return provider;
    }
    // FR-PLG-01: optional scripts degrade softly — a missing `loginCommand`
    // drops the sign-in button and a missing `statusCommand` leaves
    // `signedIn: null`; only `exec` is fatal (a provider without working auth
    // just fails with a bare 401).
    const loginCommand = command.loginCommand
      ? resolved(command.loginCommand)
      : undefined;
    const statusCommand = command.statusCommand
      ? resolved(command.statusCommand)
      : undefined;
    return {
      ...provider,
      auth: {
        kind: "command",
        // FR-PLG-01: an unresolved optional script drops the feature entirely
        // — the declared placeholder must not survive as a broken path.
        command: {
          ...command,
          exec,
          loginCommand,
          statusCommand,
        },
      },
    };
  });

  return {
    id: manifest.name,
    name: manifest.name,
    displayName: manifest.displayName,
    description: manifest.description,
    version: manifest.version,
    rootDir: dir,
    source,
    // Global plugins are on unless disabled; workspace plugins are opt-in
    // (`workspaceEnabled`) — see readWorkspacePluginsState().
    enabled:
      !disabled.includes(manifest.name) &&
      (source === "global" || workspaceEnabled.includes(manifest.name)),
    contributions,
    errors: loadErrors,
  };
}

function scanRoot(
  root: string,
  source: HarborPluginSource,
  disabled: string[],
  workspaceEnabled: string[]
): HarborPluginInfo[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: HarborPluginInfo[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) {
      continue;
    }
    const plugin = readPluginDir(
      path.join(root, entry.name),
      source,
      disabled,
      workspaceEnabled
    );
    if (plugin) {
      out.push(plugin);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * All plugins found for `cwd` (workspace shadows global on name collision).
 * Broken manifests are included with `errors` so Settings can show them.
 *
 * Workspace plugins are ignored in an untrusted workspace and start disabled
 * until the user opts in — a checked-out repo must not be able to run
 * commands just by shipping `.harbor/plugins/`.
 */
export function listHarborPlugins(
  cwd: string,
  opts: ListPluginsOptions = {}
): HarborPluginInfo[] {
  const disabled = opts.disabled ?? readPluginsState();
  const workspaceEnabled = opts.workspaceEnabled ?? readWorkspacePluginsState();
  const isTrusted = opts.isTrusted ?? workspaceIsTrusted();
  const cached = cache.get(cwd);
  if (
    !opts.force &&
    !opts.disabled &&
    !opts.workspaceEnabled &&
    opts.isTrusted === undefined &&
    cached &&
    Date.now() - cached.at < CACHE_TTL_MS &&
    JSON.stringify(cached.disabled) === JSON.stringify(disabled) &&
    JSON.stringify(cached.workspaceEnabled) ===
      JSON.stringify(workspaceEnabled) &&
    cached.isTrusted === isTrusted
  ) {
    return cached.plugins;
  }
  const byName = new Map<string, HarborPluginInfo>();
  // Global first — workspace entries overwrite on collision.
  for (const plugin of scanRoot(
    globalPluginsRoot(),
    "global",
    disabled,
    workspaceEnabled
  )) {
    byName.set(plugin.name, plugin);
  }
  // When the workspace root *is* the home dir there is only one store — do not
  // re-read the same plugins as workspace ones (that would shadow them and
  // demand a workspace opt-in for the user's own global installs).
  const workspaceRoot = path.resolve(workspacePluginsRoot(cwd));
  const globalRoot = path.resolve(globalPluginsRoot());
  if (isTrusted && workspaceRoot !== globalRoot) {
    for (const plugin of scanRoot(
      workspaceRoot,
      "workspace",
      disabled,
      workspaceEnabled
    )) {
      byName.set(plugin.name, plugin);
    }
  }
  const plugins = [...byName.values()].sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  cache.set(cwd, {
    at: Date.now(),
    disabled,
    workspaceEnabled,
    isTrusted,
    plugins,
  });
  return plugins;
}

/** Enabled plugins with contributions (the usual consumer path). */
export function enabledHarborPlugins(
  cwd: string,
  opts: ListPluginsOptions = {}
): HarborPluginInfo[] {
  return listHarborPlugins(cwd, opts).filter(
    (p) => p.enabled && !p.errors.length
  );
}

export function findHarborPlugin(
  cwd: string,
  name: string,
  opts: ListPluginsOptions = {}
): HarborPluginInfo | undefined {
  return listHarborPlugins(cwd, opts).find((p) => p.name === name);
}

export function pluginSkillDirectories(
  cwd: string,
  opts?: ListPluginsOptions
): string[] {
  return enabledHarborPlugins(cwd, opts).flatMap((p) => p.contributions.skills);
}

export function pluginCommandDirectories(
  cwd: string,
  opts?: ListPluginsOptions
): string[] {
  return enabledHarborPlugins(cwd, opts).flatMap(
    (p) => p.contributions.commands
  );
}

export function pluginRuleFiles(
  cwd: string,
  opts?: ListPluginsOptions
): string[] {
  return enabledHarborPlugins(cwd, opts).flatMap((p) => p.contributions.rules);
}

export function pluginMcpServers(
  cwd: string,
  opts?: ListPluginsOptions
): McpServerConfig[] {
  return enabledHarborPlugins(cwd, opts).flatMap(
    (p) => p.contributions.mcpServers
  );
}

/** Providers contributed by enabled plugins (tagged with the owner name). */
export function pluginProviders(
  cwd: string,
  opts?: ListPluginsOptions
): PluginProviderRow[] {
  return enabledHarborPlugins(cwd, opts).flatMap((p) =>
    p.contributions.providers.map((row) => ({
      ...row,
      pluginId: p.name,
    }))
  );
}

/** Models contributed by enabled plugins (tagged with the owner name). */
export function pluginModels(
  cwd: string,
  opts?: ListPluginsOptions
): PluginModelRow[] {
  return enabledHarborPlugins(cwd, opts).flatMap((p) =>
    p.contributions.models.map((row) => ({
      ...row,
      pluginId: p.name,
    }))
  );
}

/**
 * Merge user settings rows with plugin-contributed rows. A user row with the
 * same id always wins — a plugin can only add providers/models the user has
 * not defined themselves (workspace settings shadow plugin defaults).
 */
export function mergePluginContributions<T extends { id: string }>(
  userRows: readonly T[],
  pluginRows: readonly T[]
): T[] {
  const out = userRows.slice();
  const seen = new Set(out.map((row) => row.id));
  for (const row of pluginRows) {
    if (seen.has(row.id)) {
      continue;
    }
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

/**
 * Merge saved user models with plugin-contributed models. A user row with the
 * same id normally wins (user override), but an old Settings save could copy a
 * plugin model into user settings under the wrong provider (for example
 * `providerId: "default"` before `pluginId` was preserved). Such a stale copy
 * must not shadow the live plugin row — otherwise the plugin provider card
 * shows 0 models. Same-provider user rows still win.
 */
export function mergePluginModelContributions<
  T extends { id: string; providerId?: string }
>(userRows: readonly T[], pluginRows: readonly T[]): T[] {
  const pluginById = new Map(pluginRows.map((row) => [row.id, row]));
  const kept = userRows.filter((row) => {
    const pluginRow = pluginById.get(row.id);
    if (!pluginRow) {
      return true;
    }
    return String(row.providerId || "") === String(pluginRow.providerId || "");
  });
  return mergePluginContributions(kept, pluginRows);
}

/** Plugin that owns an MCP server id (for UI routing / guard rails). */
export function pluginByMcpServerId(
  cwd: string,
  serverId: string
): HarborPluginInfo | undefined {
  return enabledHarborPlugins(cwd).find((p) =>
    p.contributions.mcpServers.some((s) => s.id === serverId)
  );
}

/** Hook row of an enabled plugin, tagged with its owner name. */
export interface PluginHookRow extends PluginHookContribution {
  pluginId: string;
}

/** Tool row of an enabled plugin, tagged with its owner name. */
export interface PluginToolRow extends PluginToolContribution {
  pluginId: string;
}

/** Hooks contributed by enabled plugins (for the runtime hook extension). */
export function pluginHooks(
  cwd: string,
  opts?: ListPluginsOptions
): PluginHookRow[] {
  return enabledHarborPlugins(cwd, opts).flatMap((p) =>
    p.contributions.hooks.map((hook) => ({ ...hook, pluginId: p.name }))
  );
}

/** Tools contributed by enabled plugins (registered as custom tools). */
export function pluginTools(
  cwd: string,
  opts?: ListPluginsOptions
): PluginToolRow[] {
  return enabledHarborPlugins(cwd, opts).flatMap((p) =>
    p.contributions.tools.flatMap((tool) => {
      const row: PluginToolRow = { ...tool, pluginId: p.name };
      if (tool.run.kind !== "openapi") {
        return [row];
      }
      try {
        return expandOpenApiTool(row, p.rootDir);
      } catch {
        // Unreadable / broken spec: skip the row instead of breaking the turn
        // (the manifest error surfaces in Settings → Plugins).
        return [];
      }
    })
  );
}

/** Settings page contributed by an enabled plugin (if any). */
export function pluginSettingsPage(
  cwd: string,
  pluginName: string,
  opts?: ListPluginsOptions
): PluginSettingsContribution | undefined {
  return enabledHarborPlugins(cwd, opts).find((p) => p.name === pluginName)
    ?.contributions.settings;
}
