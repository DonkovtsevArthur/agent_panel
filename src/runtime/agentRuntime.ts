/**
 * Runtime seam: the single place that names the agent core that executes a
 * Harbor turn. Pi is the only shipped core.
 */
import type * as vscode from "vscode";
import type { AgentRunCallbacks } from "../agentLoop";
import type { MessageAttachment } from "../attachments";
import type { ChatMessage } from "../openaiTypes";
import type { UiMessage } from "../sessionStore";

export interface AgentTurnOptions {
  model: string;
  history: ChatMessage[];
  userText: string;
  attachments?: MessageAttachment[];
  storageUri?: vscode.Uri;
  signal?: AbortSignal;
  agentMode?: string;
  reasoningEffort?: string;
  tddMode?: boolean;
  callbacks: AgentRunCallbacks;
  lastAgentEditedPaths?: string[];
  chatId?: string;
  resetSession?: boolean;
  priorUiMessages?: UiMessage[];
  /**
   * Repository-facing working root for the turn (SDD-WT-001): the chat's git
   * worktree when the chat is bound to one. Missing → the first workspace folder.
   */
  workspaceRoot?: string;
  /** Sub-agent delegation role (`spawn_agent` `role`) — narrows the tool policy. */
  subagentRole?: string;
  /** Spawned child identity/name/depth — used for approvals attribution. */
  subagentId?: string;
  subagentName?: string;
  subagentDepth?: number;
}

export type AgentTurnRunner = (options: AgentTurnOptions) => Promise<ChatMessage[]>;

export type AgentRuntimeKind = "pi";

/** The only agent core is Pi. */
export function agentRuntimeKind(): AgentRuntimeKind {
  return "pi";
}
