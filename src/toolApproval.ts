/**
 * Per-tool approval when Settings → Auto-approve tools is off.
 */
import * as vscode from "vscode";
import {
  getConfig,
  TOOL_APPROVAL_GROUPS,
  type ToolApprovalGroup,
} from "./config";
import { resolveUiLanguage } from "./i18n";
import { workspaceIsTrusted } from "./piInstructions";
import { decidePermissionRule } from "./permissionRules";

/** Builtin tool names grouped for granular auto-approve. */
const TOOL_GROUP_BY_NAME: Record<string, ToolApprovalGroup> = {
  read_files: "reads",
  search_codebase: "reads",
  skills: "reads",
  verify_edits: "reads",
  code_nav: "reads",
  // Declaration switch only (tool loadout, src/toolLoadout.ts) — never a write.
  tools_activate: "reads",
  // Writes .harbor/memory.md — follows the edits group, so with manual
  // approval the user reviews every fact before it is saved.
  remember: "edits",
  update_todo: "plan",
  update_spec_progress: "plan",
  inspect_images: "plan",
  fetch_web_content: "web",
  http_request: "web",
  editor: "edits",
  apply_patch: "edits",
  rename_symbol: "edits",
  run_commands: "commands",
  spawn_agent: "subagents",
  // Scheduler task creation (Desktop Tauri / Web) — mutates scheduler.json.
  schedule_task: "commands",
  // Pi built-in tools (src/runtime/piTurnRunner.ts): grouped like the host tools.
  read: "reads",
  grep: "reads",
  find: "reads",
  ls: "reads",
  edit: "edits",
  write: "edits",
  bash: "commands",
  powershell: "commands",
};

/**
 * Which approval group a tool belongs to. Everything not in a builtin group
 * (MCP tools, inspect_images, …) falls back to `mcp`.
 */
export function harborToolApprovalGroup(toolName: string): ToolApprovalGroup {
  return TOOL_GROUP_BY_NAME[String(toolName || "")] || "mcp";
}

/** Effective auto-approve for one group: explicit override wins over master. */
export function isToolGroupAutoApproved(group: ToolApprovalGroup): boolean {
  const config = getConfig();
  const override = config.tools.approvals?.[group];
  return typeof override === "boolean" ? override : config.tools.autoApprove;
}

/** Effective auto-approve for a concrete tool call. */
export function isToolAutoApproved(toolName: string): boolean {
  return isToolGroupAutoApproved(harborToolApprovalGroup(toolName));
}

function approvalsFingerprintPart(): string {
  const approvals = getConfig().tools.approvals || {};
  return TOOL_APPROVAL_GROUPS.map(
    (group) => `${group}:${approvals[group] === undefined ? "-" : approvals[group] ? "1" : "0"}`
  ).join(",");
}

/**
 * Tool policies built from the master flag + per-group overrides.
 * The host only prompts when `autoApprove === false`; missing/`{}` means allow,
 * so Harbor always emits explicit entries for the known tool names. Unknown
 * names (MCP tools) are covered by `"*"`, which carries the `mcp` group value.
 */
export function harborToolPolicies(): Record<string, unknown> {
  const byGroup = Object.fromEntries(
    TOOL_APPROVAL_GROUPS.map((group) => [
      group,
      isToolGroupAutoApproved(group),
    ])
  ) as Record<ToolApprovalGroup, boolean>;
  const policy = (autoApprove: boolean) => ({
    enabled: true,
    autoApprove,
  });
  const policies: Record<string, unknown> = {
    "*": policy(byGroup.mcp),
  };
  for (const [toolName, group] of Object.entries(TOOL_GROUP_BY_NAME)) {
    policies[toolName] = policy(byGroup[group]);
  }
  return policies;
}

/** Fingerprint component so sessions restart when approval groups change. */
export function harborToolApprovalsFingerprint(): string {
  return `${isToolsAutoApproveEnabled() ? "1" : "0"}|${approvalsFingerprintPart()}`;
}

export type ToolApprovalRequest = {
  toolName: string;
  preview?: string;
  /** Spawned child attribution (role/name) when the call comes from a sub-agent. */
  agentLabel?: string;
};

type ApprovalHook = (request: ToolApprovalRequest) => Promise<boolean>;

let externalHook: ApprovalHook | undefined;
/** FIFO per chat: parallel children/parent must not stack modal dialogs. */
const approvalQueues = new Map<string, Promise<void>>();

function enqueueApproval<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = approvalQueues.get(key) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const marker = next.then(
    () => undefined,
    () => undefined
  );
  approvalQueues.set(key, marker);
  void marker.finally(() => {
    if (approvalQueues.get(key) === marker) {
      approvalQueues.delete(key);
    }
  });
  return next;
}
const pending = new Map<
  string,
  { resolve: (approved: boolean) => void }
>();

export function setToolApprovalHook(hook: ApprovalHook | undefined): void {
  externalHook = hook;
}

export function resolveToolApproval(
  requestId: string,
  approved: boolean
): void {
  const row = pending.get(String(requestId || ""));
  if (!row) {
    return;
  }
  pending.delete(String(requestId || ""));
  row.resolve(approved === true);
}

export function isToolsAutoApproveEnabled(): boolean {
  return getConfig().tools.autoApprove !== false;
}

function previewText(input: unknown): string {
  try {
    const raw = JSON.stringify(input ?? {});
    return raw.length > 280 ? `${raw.slice(0, 280)}…` : raw;
  } catch {
    return "";
  }
}

export async function requestHarborToolApproval(request: {
  toolName?: string;
  input?: unknown;
  /** Run workspace root — where `<cwd>/.harbor/permissions.json` is read from. */
  cwd?: string | null;
  /** Spawned child attribution (role/name) shown in the approval prompt. */
  agentLabel?: string;
  /** Approval queue key (usually the chat id) — serializes modal dialogs. */
  queueKey?: string;
}): Promise<{ approved: boolean; reason?: string }> {
  const toolName = String(request.toolName || "tool").trim() || "tool";
  // File-based permission rules (`.harbor/permissions.json`) run before any
  // approval prompt: a deny blocks the call outright — even for a group that
  // auto-approves — an allow skips the prompt, and no matching rule falls
  // through to the regular approval flow.
  const ruleDecision = decidePermissionRule(toolName, request.input, {
    cwd: request.cwd,
    workspaceTrusted: workspaceIsTrusted(),
  });
  if (ruleDecision.action === "deny") {
    return { approved: false, reason: ruleDecision.reason };
  }
  if (toolName === "inspect_images") {
    return { approved: true };
  }
  if (ruleDecision.action === "allow" || isToolAutoApproved(toolName)) {
    return { approved: true };
  }
  const preview = previewText(request.input);
  const agentLabel = String(request.agentLabel || "").trim() || undefined;
  const ask = async (): Promise<{ approved: boolean }> => {
    if (externalHook) {
      const approved = await externalHook({
        toolName,
        preview,
        ...(agentLabel ? { agentLabel } : {}),
      });
      return { approved };
    }
    const lang = resolveUiLanguage(getConfig().language);
    const approve = lang === "ru" ? "Разрешить" : "Approve";
    const deny = lang === "ru" ? "Отклонить" : "Deny";
    const from = agentLabel ? ` (${agentLabel})` : "";
    const title =
      lang === "ru"
        ? `Harbor Agents${from} хочет выполнить «${toolName}»`
        : `Harbor Agents${from} wants to run ${toolName}`;
    const detail = [agentLabel ? `${lang === "ru" ? "Агент" : "Agent"}: ${agentLabel}` : "", preview]
      .filter(Boolean)
      .join("\n");
    const pick = await vscode.window.showWarningMessage(
      title,
      { modal: true, ...(detail ? { detail } : {}) },
      approve,
      deny
    );
    if (pick === approve || pick === deny) {
      return { approved: pick === approve };
    }
    // Headless stub returns undefined — wait is not possible without a hook.
    return { approved: false };
  };
  const queueKey = String(request.queueKey || "").trim();
  if (queueKey) {
    return enqueueApproval(queueKey, ask);
  }
  return ask();
}

export function waitForToolApprovalResult(
  requestId: string,
  timeoutMs = 120_000
): Promise<boolean> {
  const id = String(requestId || "").trim();
  if (!id) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(false);
    }, timeoutMs);
    pending.set(id, {
      resolve: (approved) => {
        clearTimeout(timer);
        resolve(approved);
      },
    });
  });
}
