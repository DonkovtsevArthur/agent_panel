/**
 * Orchestration policy for spawned sub-agents: pure helpers shared by the Pi
 * runner and tests (no `vscode` / Pi imports on the top level).
 *
 * Children must not inherit the root agent's UX/finish tools or shared-memory
 * writes: `update_todo`, `suggest_next_steps`, `render_artifact`,
 * `ask_question` and `remember` belong to the root turn only (see
 * docs/sdd/agent-orchestration, FR-ISO-01/03).
 */
import { subagentRolePolicy } from "./subagentRoles";

export const SUBAGENT_SETTING_DEFAULTS = {
  maxConcurrent: 4,
  timeoutMs: 0,
  maxResultChars: 16000,
  maxDepth: 1,
} as const;

export const SUBAGENT_SETTING_LIMITS = {
  maxConcurrent: { min: 1, max: 16 },
  timeoutMs: { min: 0, max: 3_600_000 },
  maxResultChars: { min: 1_000, max: 200_000 },
  maxDepth: { min: 1, max: 2 },
} as const;

/** Clamp a numeric subagent setting; missing/non-numeric values use `fallback`. */
export function clampSubagentSetting(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }
  const n = typeof value === "number" ? value : Number(value);
  if (typeof value === "boolean" || !Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/**
 * Normalize `spawn_agent` `name`: strip control chars, collapse whitespace,
 * cap at 40 chars; empty value falls back to `<role || "subagent">#<seq>`.
 */
export function normalizeSubagentName(
  raw: unknown,
  role: string | undefined,
  seq: number
): string {
  const cleaned = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
  if (cleaned) {
    return cleaned;
  }
  const base = String(role || "subagent").trim() || "subagent";
  return `${base}#${Math.max(1, Math.floor(Number(seq) || 1))}`;
}

/** Whether a session at `spawnDepth` may register `spawn_agent`. */
export function subagentSpawnEnabled(input: {
  enabled: boolean;
  spawnDepth: number;
  maxDepth: number;
}): boolean {
  const maxDepth = Math.max(
    1,
    Math.floor(Number(input.maxDepth) || SUBAGENT_SETTING_DEFAULTS.maxDepth)
  );
  const depth = Math.max(0, Math.floor(Number(input.spawnDepth) || 0));
  return Boolean(input.enabled) && depth < maxDepth;
}

/** Bound the child's final answer before it enters the parent context. */
export function clampResultText(text: string, maxChars: number): string {
  const raw = String(text ?? "");
  const limit = Math.floor(Number(maxChars));
  if (!Number.isFinite(limit) || limit <= 0 || raw.length <= limit) {
    return raw;
  }
  const marker = "\n…[truncated]";
  if (limit <= marker.length) {
    return marker.slice(0, limit);
  }
  return `${raw.slice(0, limit - marker.length)}${marker}`;
}

export interface ChildToolProfile {
  /** Child cannot edit/write files. */
  readonly: boolean;
  /** Child may run the shell (`test-runner` in read-only mode). */
  allowShell: boolean;
  /** `update_todo` stays off until the owner-scoped board exists (Phase 5). */
  enableTodo: boolean;
  enableSuggestSteps: boolean;
  enableArtifacts: boolean;
  enableDiagrams: boolean;
  enableAskQuestion: boolean;
  /** Project memory (`remember`) is written by the root agent only. */
  enableRemember: boolean;
  /** Kept for edit-capable children; uses the child's own edited-paths set. */
  enableVerifyEdits: boolean;
  enableInspectImages: boolean;
}

export interface ChildToolProfileInput {
  /** Parent mode policy is read-only (Plan / Ask / custom readonly). */
  parentReadonly: boolean;
  modeId: string;
  /** `spawn_agent` role id (optional). */
  role?: string;
  spawnDepth?: number;
  /** True once the shared owner-scoped task board is wired (Phase 5). */
  boardEnabled?: boolean;
}

export function childToolProfile(input: ChildToolProfileInput): ChildToolProfile {
  const rolePolicy = subagentRolePolicy(input.role);
  const readonly =
    Boolean(input.parentReadonly) || Boolean(rolePolicy?.readonly);
  // Matches the pre-profile runner: a read-only role may keep the shell only
  // when its policy allows it (`test-runner`), otherwise non-readonly children
  // already have bash through AGENT_TOOLS.
  const allowShell = !readonly || Boolean(rolePolicy?.allowShell);
  const modeId = String(input.modeId || "agent").toLowerCase();
  const verifyEditsAllowed =
    !readonly && modeId !== "ask" && modeId !== "plan";
  return {
    readonly,
    allowShell,
    enableTodo: Boolean(input.boardEnabled) && modeId !== "ask",
    enableSuggestSteps: false,
    enableArtifacts: false,
    enableDiagrams: false,
    enableAskQuestion: false,
    enableRemember: false,
    enableVerifyEdits: verifyEditsAllowed,
    enableInspectImages: true,
  };
}
