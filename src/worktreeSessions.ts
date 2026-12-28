/**
 * Chat ↔ git worktree orchestration (SDD-WT-001).
 *
 * Host-agnostic: VS Code (`agentPanelProvider`) and the JetBrains sidecar
 * (`headlessPanelHost`) call the same functions. No `vscode` import — the
 * caller passes the main workspace root and the settings snapshot.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import {
  chatWorktreePath,
  createChatWorktree,
  inspectChatWorktree,
  mergeChatWorktree,
  removeChatWorktree,
  sanitizeWorktreeSlug,
  worktreeBranchName,
  type WorktreeInspect,
} from "./gitWorktrees";
import type { ChatSession, ChatWorktreeBinding } from "./sessionStore";
import { withTurnWorkspaceRoots } from "./workspaceRoot";

export interface WorktreeSettings {
  enabled: boolean;
  directory: string;
  baseBranch: string;
  branchPrefix: string;
}

export type WorktreeStateKind = "ready" | "creating" | "missing" | "removed" | "error";

export interface ChatRoots {
  /** Root for code-facing work (worktree path when usable, else main root). */
  repoRoot: string;
  /** Root for shared Harbor project data (always the main workspace root). */
  harborRoot: string;
  /** True when the chat really runs inside its worktree. */
  isWorktree: boolean;
  binding?: ChatWorktreeBinding;
}

export interface ChatWorktreeView {
  branch: string;
  path: string;
  baseRef: string;
  state: WorktreeStateKind;
  dirty?: boolean;
  unmergedCommits?: number;
  error?: string;
}

export interface EnsureWorktreeOptions {
  /** Main workspace folder (repository root). */
  repoRoot: string;
  /** Shared Harbor project root; defaults to repoRoot. */
  harborRoot?: string;
  settings: WorktreeSettings;
  /** Explicit base ref (e.g. parent chat's worktree branch); overrides settings. */
  baseRef?: string;
}

export interface EnsureWorktreeResult {
  ok: boolean;
  binding?: ChatWorktreeBinding;
  error?: string;
}

export interface RemoveWorktreeOptions {
  force?: boolean;
  deleteBranch?: boolean;
}

export interface WorktreeActionResult {
  ok: boolean;
  message: string;
  /** Removal was refused because the worktree has uncommitted changes. */
  needsForce?: boolean;
  inspect?: WorktreeInspect;
  state?: ChatWorktreeView;
}

/** Binding is attached and its directory exists. */
export function chatWorktreeUsable(chat: ChatSession | undefined): boolean {
  const binding = chat?.worktree;
  if (!binding) {
    return false;
  }
  const state = binding.state || "ready";
  if (state === "removed" || state === "error" || state === "missing") {
    return false;
  }
  return Boolean(binding.path) && fs.existsSync(binding.path);
}

/** Effective roots for a chat (worktree when usable, otherwise main workspace). */
export function resolveChatRoots(
  chat: ChatSession | undefined,
  fallbackRoot: string
): ChatRoots {
  const root = path.resolve(String(fallbackRoot || process.cwd()));
  if (chatWorktreeUsable(chat) && chat?.worktree) {
    return {
      repoRoot: path.resolve(chat.worktree.path),
      harborRoot: root,
      isWorktree: true,
      binding: chat.worktree,
    };
  }
  return { repoRoot: root, harborRoot: root, isWorktree: false, binding: chat?.worktree };
}

/** Wrap a turn with the chat's roots (ALS override for host helpers). */
export function withChatWorkspaceRoots<T>(
  chat: ChatSession | undefined,
  fallbackRoot: string,
  fn: () => Promise<T> | T
): Promise<T> {
  const roots = resolveChatRoots(chat, fallbackRoot);
  return withTurnWorkspaceRoots(
    { repoRoot: roots.repoRoot, harborRoot: roots.harborRoot },
    fn
  );
}

/** Panel-facing state view (no git calls beyond what `inspect` carries). */
export function chatWorktreeView(
  chat: ChatSession | undefined,
  inspect?: WorktreeInspect
): ChatWorktreeView | undefined {
  const binding = chat?.worktree;
  if (!binding) {
    return undefined;
  }
  const state: WorktreeStateKind =
    binding.state === "creating" ||
    binding.state === "missing" ||
    binding.state === "removed" ||
    binding.state === "error"
      ? binding.state
      : "ready";
  const view: ChatWorktreeView = {
    branch: binding.branch,
    path: binding.path,
    baseRef: binding.baseRef,
    state,
  };
  if (binding.error && (state === "error" || state === "missing")) {
    view.error = binding.error;
  }
  if (inspect) {
    view.dirty = inspect.dirty;
    view.unmergedCommits = inspect.unmergedCommits;
  }
  return view;
}

/** Base ref for a new chat: parent worktree branch → configured branch → HEAD. */
export function baseRefForNewChat(
  parentChat: ChatSession | undefined,
  settings: WorktreeSettings
): string {
  if (chatWorktreeUsable(parentChat) && parentChat?.worktree?.branch) {
    return parentChat.worktree.branch;
  }
  const configured = String(settings.baseBranch || "").trim();
  return configured || "HEAD";
}

/**
 * Create the worktree+branch for a freshly created chat. Fail-open: on error
 * the binding is stored with `state: "error"` and the chat simply stays on
 * the main workspace root.
 */
export async function ensureWorktreeForNewChat(
  chat: ChatSession,
  options: EnsureWorktreeOptions
): Promise<EnsureWorktreeResult> {
  const settings = options.settings;
  const repoRoot = path.resolve(String(options.repoRoot || ""));
  if (!settings?.enabled || !repoRoot) {
    delete chat.worktree;
    return { ok: true };
  }
  const baseRef = String(options.baseRef || "").trim() || baseRefForNewChat(undefined, settings);
  const slug = sanitizeWorktreeSlug(chat.id);
  const branch = worktreeBranchName(settings.branchPrefix, slug);
  const targetPath = chatWorktreePath(repoRoot, settings.directory, chat.id);
  const createdAt = Date.now();
  const placeholder: ChatWorktreeBinding = {
    repoRoot,
    path: targetPath,
    branch,
    baseRef,
    createdAt,
    state: "creating",
  };
  chat.worktree = placeholder;

  const result = await createChatWorktree({
    repoRoot,
    path: targetPath,
    branch,
    baseRef,
  });
  if (!result.ok) {
    chat.worktree = {
      ...placeholder,
      state: "error",
      error: result.error,
    };
    return { ok: false, error: result.error, binding: chat.worktree };
  }
  chat.worktree = {
    repoRoot,
    path: result.path,
    branch: result.branch,
    baseRef: result.baseRef,
    createdAt,
  };
  return { ok: true, binding: chat.worktree };
}

/**
 * Re-check a stored binding against the filesystem/git. Marks a vanished
 * worktree as `missing` (the chat then falls back to the main workspace).
 */
export async function refreshChatWorktree(
  chat: ChatSession,
  fallbackRoot: string
): Promise<WorktreeInspect | undefined> {
  const binding = chat.worktree;
  if (!binding || binding.state === "removed" || binding.state === "error") {
    return undefined;
  }
  const inspect = await inspectChatWorktree({
    repoRoot: binding.repoRoot || fallbackRoot,
    path: binding.path,
    branch: binding.branch,
    baseRef: binding.baseRef,
  });
  if (!inspect.exists || !inspect.registered) {
    chat.worktree = {
      ...binding,
      state: "missing",
      error: !inspect.exists
        ? "worktree directory is missing"
        : "worktree is not registered in git",
    };
  } else if (binding.state === "missing") {
    const next = { ...binding };
    delete next.state;
    delete next.error;
    chat.worktree = next;
  }
  return inspect;
}

/** Merge the chat branch into the base branch (runs in the main workspace). */
export async function mergeWorktreeForChat(
  chat: ChatSession,
  fallbackRoot: string
): Promise<WorktreeActionResult> {
  const binding = chat.worktree;
  if (!binding) {
    return { ok: false, message: "chat has no worktree" };
  }
  if (binding.state === "removed") {
    return { ok: false, message: "worktree was removed" };
  }
  const result = await mergeChatWorktree({
    repoRoot: binding.repoRoot || fallbackRoot,
    branch: binding.branch,
    baseRef: binding.baseRef,
  });
  if (!result.ok) {
    return { ok: false, message: result.error };
  }
  const inspect = await inspectChatWorktree({
    repoRoot: binding.repoRoot || fallbackRoot,
    path: binding.path,
    branch: binding.branch,
    baseRef: binding.baseRef,
  });
  return {
    ok: true,
    message: result.output || `merged ${binding.branch}`,
    inspect,
    state: chatWorktreeView(chat, inspect),
  };
}

/**
 * Remove the chat worktree. Dirty worktrees require `force`; an unmerged
 * branch is kept unless `deleteBranch: true` is passed explicitly.
 */
export async function removeWorktreeForChat(
  chat: ChatSession,
  fallbackRoot: string,
  options?: RemoveWorktreeOptions
): Promise<WorktreeActionResult> {
  const binding = chat.worktree;
  if (!binding) {
    return { ok: false, message: "chat has no worktree" };
  }
  const repoRoot = binding.repoRoot || fallbackRoot;
  if (binding.state === "removed") {
    return { ok: true, message: "worktree already removed", state: chatWorktreeView(chat) };
  }
  const inspect = await inspectChatWorktree({
    repoRoot,
    path: binding.path,
    branch: binding.branch,
    baseRef: binding.baseRef,
  });
  if (inspect.dirty && !options?.force) {
    return {
      ok: false,
      needsForce: true,
      message: `worktree has ${inspect.dirtyFiles} uncommitted change(s)`,
      inspect,
      state: chatWorktreeView(chat, inspect),
    };
  }
  const deleteBranch =
    options?.deleteBranch !== undefined
      ? options.deleteBranch
      : inspect.unmergedCommits === 0;
  const result = await removeChatWorktree({
    repoRoot,
    path: binding.path,
    branch: binding.branch,
    force: Boolean(options?.force),
    deleteBranch,
  });
  if (!result.ok) {
    return { ok: false, message: result.error, inspect, state: chatWorktreeView(chat, inspect) };
  }
  const removedBinding: ChatWorktreeBinding = { ...binding, state: "removed" };
  delete removedBinding.error;
  chat.worktree = removedBinding;
  return {
    ok: true,
    message: result.message,
    inspect,
    state: chatWorktreeView(chat, inspect),
  };
}

/** Bindings present on chats of a deleted/archived agent (for the notice). */
export function worktreeBindingsOfChats(
  chats: ReadonlyArray<ChatSession | undefined>
): ChatWorktreeBinding[] {
  const out: ChatWorktreeBinding[] = [];
  for (const chat of chats) {
    const binding = chat?.worktree;
    if (binding && (binding.state || "ready") !== "removed") {
      out.push(binding);
    }
  }
  return out;
}
