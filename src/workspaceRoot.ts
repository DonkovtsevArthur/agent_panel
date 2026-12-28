/**
 * Single resolver for workspace roots (SDD-WT-001).
 *
 * A worktree chat runs its turn in two roots at once:
 * - `repoRoot`    — the chat's git worktree (code, git snapshot, checkpoints);
 * - `harborRoot`  — the main workspace folder (shared Harbor project data:
 *                   memory, skills, commands, plugins, learned errors).
 *
 * `withTurnWorkspaceRoots` installs the pair for the duration of a turn via
 * AsyncLocalStorage; without it both resolvers return the first workspace
 * folder exactly like the host code did before this module existed.
 */
import * as path from "node:path";
import { createTurnScopedValue } from "./turnScopedValue";

export interface TurnWorkspaceRoots {
  repoRoot: string;
  harborRoot: string;
}

const turnRoots = createTurnScopedValue<TurnWorkspaceRoots>();

function defaultWorkspaceRoot(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vscode = require("vscode") as typeof import("vscode");
    const folder = vscode.workspace?.workspaceFolders?.[0]?.uri?.fsPath;
    if (folder) {
      return folder;
    }
  } catch {
    /* no vscode (unit tests / headless without stub) */
  }
  return process.cwd();
}

/** Install worktree-aware roots for a turn. Empty fields fall back to default. */
export function withTurnWorkspaceRoots<T>(
  roots: Partial<TurnWorkspaceRoots> | undefined,
  fn: () => Promise<T> | T
): Promise<T> {
  const base = defaultWorkspaceRoot();
  const repoRoot = String(roots?.repoRoot || "").trim() || base;
  const harborRoot = String(roots?.harborRoot || "").trim() || base;
  return turnRoots.run(
    { repoRoot: path.resolve(repoRoot), harborRoot: path.resolve(harborRoot) },
    async () => fn()
  );
}

/** Repository-facing root of the current turn: worktree path or workspace folder. */
export function resolveWorkspaceRoot(): string {
  const roots = turnRoots.get();
  return roots?.repoRoot || defaultWorkspaceRoot();
}

/** Root of shared Harbor project data (memory, skills, commands, plugins). */
export function resolveHarborProjectRoot(): string {
  const roots = turnRoots.get();
  return roots?.harborRoot || defaultWorkspaceRoot();
}

/** True while a turn installed an explicit (worktree) root override. */
export function hasTurnWorkspaceOverride(): boolean {
  return Boolean(turnRoots.get());
}
