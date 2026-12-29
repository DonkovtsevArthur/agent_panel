/**
 * Host-level chat session facade shared by the VS Code panel and the
 * headless (JetBrains sidecar) host: live-session retention / discard and
 * checkpoint restore / compare. The panel calls these whatever the active
 * agent core is — they forward to the Pi runtime
 * (`src/runtime/piTurnRunner.ts`, `src/piCheckpoints.ts`).
 */
import {
  comparePiChatCheckpoint,
  restorePiChatCheckpoint,
} from "../piCheckpoints";
import { resetTerminalSnapshot } from "../terminalContext";
import { resolveWorkspaceRoot } from "../workspaceRoot";
import { PI_MAX_LIVE_SESSIONS } from "./piSessionRetention";
import {
  disposeAllPiChatSessions,
  disposePiChatSession,
  disposePiRuntime,
  onPiActiveChatChanged,
  PI_DEFAULT_SESSION_IDLE_EVICT_MS,
  retainPiChatSession,
  schedulePiChatIdleEvict,
} from "./piTurnRunner";
import { subagentCoordinator } from "../subagentCoordinator";

/**
 * Fallback idle-evict delay. The real value comes from the
 * `agentPanel.sessions.idleEvictMinutes` setting (default 60) — see
 * `harborSessionIdleEvictMs`. The literal itself lives in the Pi retention
 * layer (`PI_DEFAULT_SESSION_IDLE_EVICT_MS` in ./piTurnRunner) — this is the
 * host-facing alias, kept for the existing callers.
 */
export const HARBOR_SESSION_IDLE_EVICT_MS = PI_DEFAULT_SESSION_IDLE_EVICT_MS;

/**
 * Hard cap on simultaneously live chat sessions (LRU). Enforced by the Pi
 * retention policy (`PI_MAX_LIVE_SESSIONS`), re-exported here as the
 * host-facing session-pool budget.
 */
export const HARBOR_MAX_LIVE_SESSIONS = PI_MAX_LIVE_SESSIONS;

/**
 * `agentPanel.sessions.idleEvictMinutes` (default 60). Lazy require: this
 * facade is host-shared and must not drag the `vscode` module (which
 * src/config.ts imports at module level) into hosts that load it without one —
 * the same reason src/workspaceRoot.ts lazy-requires vscode. An unloadable
 * config just falls back to the default delay.
 */
function harborSessionIdleEvictMinutes(): number | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getConfig } = require("../config") as typeof import("../config");
    const minutes = getConfig().sessions?.idleEvictMinutes;
    return Number.isFinite(minutes) && Number(minutes) > 0
      ? Number(minutes)
      : undefined;
  } catch {
    return undefined;
  }
}

function harborSessionIdleEvictMs(): number {
  const minutes = harborSessionIdleEvictMinutes();
  return minutes === undefined ? HARBOR_SESSION_IDLE_EVICT_MS : minutes * 60_000;
}

/**
 * Workspace root for checkpoint restore / compare when the caller passes no
 * `cwd`. Shared resolution order (src/workspaceRoot.ts): the turn's worktree
 * root while a turn runs there, otherwise the workspace folder, otherwise
 * `process.cwd()` — no direct `vscode` dependency in this facade.
 */
function workspaceCwd(): string {
  return resolveWorkspaceRoot();
}

/** Drop the live session for a Harbor chat (regenerate / edit / delete). */
export async function discardChatSession(
  chatId: string
): Promise<void> {
  const id = String(chatId || "").trim();
  if (!id) {
    return;
  }
  disposePiChatSession(id);
}

export async function discardChatSessions(
  chatIds: readonly string[]
): Promise<void> {
  for (const chatId of chatIds) {
    await discardChatSession(chatId);
  }
}

export async function discardAllChatSessions(): Promise<void> {
  disposeAllPiChatSessions();
}

/** Cancel one active/queued sub-agent of a chat (panel cancel button). */
export function cancelChatSubagent(
  chatId: string | undefined,
  agentId: string
): boolean {
  const id = String(chatId || "").trim() || "default";
  return subagentCoordinator.abort(id, String(agentId || "").trim());
}

/** Cancel every active/queued sub-agent of a chat (panel «Stop all»). */
export function cancelChatSubagents(chatId: string | undefined): void {
  const id = String(chatId || "").trim() || "default";
  subagentCoordinator.abortAll(id);
}

/** Keep the live session (chat is viewed or about to run). */
export function retainChatSession(chatId: string | undefined): void {
  retainPiChatSession(chatId);
}

/**
 * Stop the session after idle if the chat is not retained again.
 * No-op when there is no live session.
 */
export function scheduleChatIdleEvict(
  chatId: string | undefined,
  delayMs: number = harborSessionIdleEvictMs()
): void {
  schedulePiChatIdleEvict(chatId, delayMs);
}

/**
 * User left `previousChatId` for `nextChatId`. Idle-evict the previous
 * session unless a turn is still running there (host schedules after the run).
 */
export function onActiveChatChanged(input: {
  previousChatId?: string;
  nextChatId?: string;
  previousStillRunning?: boolean;
}): void {
  const prev = String(input.previousChatId || "").trim();
  const next = String(input.nextChatId || "").trim();
  if (prev && prev !== next) {
    // The module-level terminal snapshot still holds the previous chat's
    // last command output; a fresh chat must not inherit it.
    resetTerminalSnapshot();
  }
  // Host-level signal, so Pi keeps its own live sessions under the same
  // retention policy.
  onPiActiveChatChanged(input);
}

/** Restore workspace files from a checkpoint for this Harbor chat. */
export async function restoreChatCheckpoint(
  chatId: string,
  options?: { checkpointRunCount?: number; cwd?: string }
): Promise<{ ok: boolean; error?: string }> {
  const id = String(chatId || "").trim();
  retainChatSession(id);
  return restorePiChatCheckpoint(id, {
    cwd: options?.cwd || workspaceCwd(),
    checkpointRunCount: options?.checkpointRunCount,
  });
}

/**
 * Compare a checkpoint against the current workspace: returns per-file
 * content diffs (checkpoint snapshot on the left, worktree on the right).
 */
export async function compareChatCheckpoint(
  chatId: string,
  options?: { checkpointRunCount?: number; cwd?: string }
): Promise<{
  ok: boolean;
  diffs?: Array<{ filePath: string; leftContent: string; rightContent: string }>;
  error?: string;
}> {
  const id = String(chatId || "").trim();
  retainChatSession(id);
  return comparePiChatCheckpoint(id, {
    cwd: options?.cwd || workspaceCwd(),
    checkpointRunCount: options?.checkpointRunCount,
  });
}

/** Extension shutdown: stop every live chat session and release the runtime. */
export async function disposeChatRuntime(): Promise<void> {
  await discardAllChatSessions();
  await disposePiRuntime();
}
