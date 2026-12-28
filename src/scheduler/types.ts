/**
 * Harbor task scheduler — shared data model (Desktop Tauri / Web host).
 *
 * Pure types, no fs / vscode. See `service.ts` for the scheduling loop and
 * `store.ts` for persistence (`scheduler.json` in the Desktop data dir).
 */

export type SchedulerTrigger = "schedule" | "manual";

export type SchedulerRunStatus =
  | "running"
  | "success"
  | "error"
  | "skipped"
  | "timeout"
  | "stopped";

export type SchedulerOverlapPolicy = "skip" | "queue";
export type SchedulerMissedPolicy = "skip" | "run-once";

export interface PromptTaskAction {
  type: "prompt";
  prompt: string;
  model?: string;
  agentMode?: string;
  reasoningEffort?: string;
  /** Keep a dedicated chat per task (default) or create a new chat each run. */
  chatStrategy?: "task-chat" | "new-chat";
}

export interface ShellTaskAction {
  type: "shell";
  command: string;
}

export type SchedulerTaskAction = PromptTaskAction | ShellTaskAction;

export interface ScheduledTask {
  id: string;
  name: string;
  /** Canonical project folder path from `projects.json`. */
  projectPath: string;
  enabled: boolean;
  /** Cron expression (5 or 6 fields, local timezone unless `timezone` set). */
  schedule: string;
  timezone?: string;
  action: SchedulerTaskAction;
  overlapPolicy: SchedulerOverlapPolicy;
  missedPolicy: SchedulerMissedPolicy;
  timeoutMs?: number;
  /** Preset/template the task was created from (optional metadata). */
  templateId?: string;
  createdAt: number;
  updatedAt: number;
  /** Next planned fire time (epoch ms). */
  nextRunAt?: number;
  lastRunAt?: number;
  lastRunStatus?: SchedulerRunStatus;
  lastError?: string;
  lastSummary?: string;
  lastDurationMs?: number;
  /** Dedicated chat owned by this task (prompt tasks, task-chat strategy). */
  chatId?: string;
  agentId?: string;
  /** Computed by the host in `scheduler_state` (never persisted). */
  scheduleDescription?: string;
}

export interface ScheduledRun {
  id: string;
  taskId: string;
  taskName: string;
  projectPath: string;
  trigger: SchedulerTrigger;
  status: SchedulerRunStatus;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  summary?: string;
  error?: string;
  /** Truncated shell output or assistant reply tail. */
  output?: string;
  chatId?: string;
  agentId?: string;
}

export interface SchedulerState {
  version: 1;
  tasks: ScheduledTask[];
  runs: ScheduledRun[];
}

export interface SchedulePreset {
  id: string;
  label: string;
  cron: string;
}

export interface TaskTemplate {
  id: string;
  label: string;
  description: string;
  schedule: string;
  action: SchedulerTaskAction;
}

/** Payload of `scheduler_state` (host → UI). */
export interface SchedulerSnapshot {
  tasks: ScheduledTask[];
  runs: ScheduledRun[];
  presets: SchedulePreset[];
  templates: TaskTemplate[];
  now: number;
}

export interface ScheduleDescribeResult {
  ok: boolean;
  normalized?: string;
  description?: string;
  nextRuns?: number[];
  error?: string;
}

export interface SchedulerTriggerResult {
  ok: boolean;
  summary?: string;
  error?: string;
  output?: string;
  chatId?: string;
  agentId?: string;
}

export interface SchedulerEventPayload {
  reason: "changed" | "run-started" | "run-finished" | "run-skipped";
  task?: ScheduledTask;
  run?: ScheduledRun;
}
