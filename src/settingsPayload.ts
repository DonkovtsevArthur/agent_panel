/**
 * Shared Settings webview payload built from Harbor `getConfig()`.
 * VS Code and JetBrains hosts add host-specific fields (modes serialization,
 * workspace name, Figma/provider status) on top.
 */
import {
  getConfig,
  modelDisplayLabel,
  resolveModelSupportsVision,
  type AgentPanelConfig,
  type AgentModel,
  type AgentProvider,
} from "./config";
import { resolveUiLanguage, type UiLanguage } from "./i18n";

export type HarborSettingsPayloadCore = {
  providers: Array<Record<string, unknown>>;
  models: Array<Record<string, unknown>>;
  defaultModel: string;
  language: AgentPanelConfig["language"];
  fontSize: number;
  /** Chat column width override in px; 0 = CSS default. */
  chatMaxWidth: number;
  /** Panel theme override: `auto` follows the IDE, `dark` / `light` force it. */
  appearanceTheme: AgentPanelConfig["appearance"]["theme"];
  /** Panel accent brightness: `soft` (calm) or `mid` (moderate). */
  appearanceBrightness: AgentPanelConfig["appearance"]["brightness"];
  /** Panel backdrop: `aurora` (soft glow + grid) or `none`. */
  appearanceBackdrop: AgentPanelConfig["appearance"]["backdrop"];
  resolvedLanguage: UiLanguage;
  defaultContextWindow: number;
  baseUrl: string;
  apiKey: string;
  rejectUnauthorized: boolean;
  caBundlePath: string;
  systemPrompt: string;
  soundNotificationsEnabled: boolean;
  subagentsEnabled: boolean;
  subagentsMaxConcurrent: number;
  subagentsTimeoutMs: number;
  subagentsMaxResultChars: number;
  subagentsMaxDepth: number;
  reflectionEnabled: boolean;
  parallelToolCallsEnabled: boolean;
  autoCompactEnabled: boolean;
  promptSuggestionsEnabled: boolean;
  toolsAutoApprove: boolean;
  toolsApprovals: AgentPanelConfig["tools"]["approvals"];
  turnContextFollowUps: AgentPanelConfig["turnContext"]["followUps"];
  checkpointsEnabled: boolean;
  worktreeEnabled: boolean;
  worktreeDirectory: string;
  worktreeBaseBranch: string;
  worktreeBranchPrefix: string;
  skillsEnabled: boolean;
  skillsWorkspaceEnabled: boolean;
  skillsGlobalEnabled: boolean;
  skillsExtraDirectories: string[];
  skillsDisabledExtraDirectories: string[];
  skillsDisabled: string[];
  selectionHintsEnabled: boolean;
  commitMessagePrompt: string;
  commitMessageLanguage: string;
  commitMessageModelIds: string[];
  commitMessageScope: AgentPanelConfig["commitMessage"]["scope"];
  /** Ordered preferred vision models for under-the-hood image describe. */
  visionRoutingPreferredModelIds: string[];
  figmaEnabled: boolean;
};

function modelRow(
  m: AgentModel,
  supportsVision: boolean | undefined,
  providers: readonly AgentProvider[] | undefined
): Record<string, unknown> {
  return {
    id: m.id,
    label: modelDisplayLabel(m, providers),
    providerId: m.providerId || "",
    ...(m.pluginId ? { pluginId: m.pluginId } : {}),
    ...(m.apiModelId ? { apiModelId: m.apiModelId } : {}),
    contextWindow: m.contextWindow || undefined,
    maxOutputTokens: m.maxOutputTokens || undefined,
    enabled: m.enabled !== false,
    favorite: m.favorite === true,
    supportsVision,
    ...(m.reasoningEffort ? { reasoningEffort: m.reasoningEffort } : {}),
    ...(m.requestOptions ? { requestOptions: m.requestOptions } : {}),
  };
}

/**
 * Core settings fields shared by VS Code `agentPanelProvider` and JetBrains
 * `headlessPanelHost`. Callers merge `modes`, `workspaceName`, `figma`, and
 * `providerConnStatuses`.
 */
export function buildHarborSettingsPayloadCore(
  config: AgentPanelConfig = getConfig(),
  options?: {
    /** When true (VS Code), resolve vision via capability helper; else use model flag. */
    resolveVision?: boolean;
  }
): HarborSettingsPayloadCore {
  const resolveVision = options?.resolveVision === true;
  return {
    providers: config.providers.map((p) => ({
      id: p.id,
      name: p.name || "",
      baseUrl: p.baseUrl,
      apiKey: p.apiKey || "",
      statusUrl: p.statusUrl || "",
      ...(p.protocol ? { protocol: p.protocol } : {}),
      ...(typeof p.promptCache === "boolean"
        ? { promptCache: p.promptCache }
        : {}),
      // Read-only marker: the host strips plugin rows on saveSettings.
      ...(p.pluginId ? { pluginId: p.pluginId } : {}),
      ...(p.auth ? { auth: p.auth } : {}),
    })),
    models: config.models.map((m) =>
      modelRow(
        m,
        resolveVision ? resolveModelSupportsVision(m) : m.supportsVision,
        config.providers
      )
    ),
    defaultModel: config.defaultModel,
    language: config.language,
    fontSize: config.fontSize,
    chatMaxWidth: config.chatMaxWidth,
    appearanceTheme: config.appearance.theme,
    appearanceBrightness: config.appearance.brightness,
    appearanceBackdrop: config.appearance.backdrop,
    resolvedLanguage: resolveUiLanguage(config.language),
    defaultContextWindow: config.defaultContextWindow,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    rejectUnauthorized: config.rejectUnauthorized,
    caBundlePath: config.caBundlePath,
    systemPrompt: config.systemPrompt,
    soundNotificationsEnabled: config.soundNotifications.enabled,
    subagentsEnabled: config.subagents.enabled,
    subagentsMaxConcurrent: config.subagents.maxConcurrent,
    subagentsTimeoutMs: config.subagents.timeoutMs,
    subagentsMaxResultChars: config.subagents.maxResultChars,
    subagentsMaxDepth: config.subagents.maxDepth,
    reflectionEnabled: config.reflection.enabled,
    parallelToolCallsEnabled: config.parallelToolCalls.enabled,
    autoCompactEnabled: config.autoCompact.enabled,
    promptSuggestionsEnabled: config.promptSuggestions.enabled,
    toolsAutoApprove: config.tools.autoApprove,
    toolsApprovals: config.tools.approvals,
    turnContextFollowUps: config.turnContext.followUps,
    checkpointsEnabled: config.checkpoints.enabled,
    worktreeEnabled: config.worktree.enabled,
    worktreeDirectory: config.worktree.directory,
    worktreeBaseBranch: config.worktree.baseBranch,
    worktreeBranchPrefix: config.worktree.branchPrefix,
    skillsEnabled: config.skills.enabled,
    skillsWorkspaceEnabled: config.skills.workspaceEnabled,
    skillsGlobalEnabled: config.skills.globalEnabled,
    skillsExtraDirectories: config.skills.extraDirectories,
    skillsDisabledExtraDirectories: config.skills.disabledExtraDirectories,
    skillsDisabled: config.skills.disabled,
    selectionHintsEnabled: config.selectionHints.enabled,
    commitMessagePrompt: config.commitMessage.prompt,
    commitMessageLanguage: config.commitMessage.language,
    commitMessageModelIds: config.commitMessage.modelIds,
    commitMessageScope: config.commitMessage.scope,
    visionRoutingPreferredModelIds: config.visionRouting.preferredModelIds,
    figmaEnabled: config.figma.enabled,
  };
}
