/**
 * Validation / normalization of task input (UI form and `schedule_task` tool).
 */
import { validateSchedule, normalizeSchedule } from "./schedule";
import type {
  SchedulerMissedPolicy,
  SchedulerOverlapPolicy,
  SchedulerTaskAction,
} from "./types";

export interface TaskInputLike {
  id?: unknown;
  name?: unknown;
  projectPath?: unknown;
  enabled?: unknown;
  schedule?: unknown;
  timezone?: unknown;
  action?: unknown;
  overlapPolicy?: unknown;
  missedPolicy?: unknown;
  timeoutMs?: unknown;
  templateId?: unknown;
  /** Flat tool-friendly aliases. */
  prompt?: unknown;
  command?: unknown;
  type?: unknown;
  model?: unknown;
  mode?: unknown;
  agentMode?: unknown;
  reasoningEffort?: unknown;
  newChatEachRun?: unknown;
  chatStrategy?: unknown;
}

export interface NormalizedTaskInput {
  id?: string;
  name: string;
  projectPath: string;
  enabled: boolean;
  schedule: string;
  timezone?: string;
  action: SchedulerTaskAction;
  overlapPolicy: SchedulerOverlapPolicy;
  missedPolicy: SchedulerMissedPolicy;
  timeoutMs?: number;
  templateId?: string;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function optionalString(value: unknown): string | undefined {
  const t = text(value);
  return t || undefined;
}

export function normalizeTaskInput(
  raw: TaskInputLike,
  options?: { registeredProjects?: string[] | null; now?: number }
): NormalizedTaskInput {
  const errors: string[] = [];
  const name = text(raw.name).slice(0, 120);
  if (!name) errors.push("Укажите название задачи.");

  const projectPath = text(raw.projectPath);
  if (!projectPath) {
    errors.push("Не выбран проект.");
  } else if (
    options?.registeredProjects &&
    !options.registeredProjects.includes(projectPath)
  ) {
    errors.push("Этот проект не добавлен в список.");
  }

  const timezone = optionalString(raw.timezone);
  const scheduleCheck = validateSchedule(raw.schedule, timezone);
  if (!scheduleCheck.ok) errors.push(scheduleCheck.error || "Некорректное расписание.");
  const schedule = normalizeSchedule(raw.schedule);

  let action: SchedulerTaskAction | null = null;
  const rawAction =
    raw.action && typeof raw.action === "object" && !Array.isArray(raw.action)
      ? (raw.action as Record<string, unknown>)
      : undefined;

  if (rawAction) {
    const type = text(rawAction.type);
    if (type === "shell") {
      const command = text(rawAction.command ?? raw.command);
      if (!command) errors.push("Укажите shell-команду.");
      action = { type: "shell", command };
    } else {
      const prompt = text(rawAction.prompt ?? raw.prompt);
      if (!prompt) errors.push("Укажите промпт для агента.");
      const chatStrategyRaw = text(rawAction.chatStrategy ?? raw.chatStrategy);
      action = {
        type: "prompt",
        prompt,
        ...(optionalString(rawAction.model ?? raw.model)
          ? { model: optionalString(rawAction.model ?? raw.model) }
          : {}),
        ...(optionalString(rawAction.agentMode ?? rawAction.mode ?? raw.agentMode ?? raw.mode)
          ? {
              agentMode: optionalString(
                rawAction.agentMode ?? rawAction.mode ?? raw.agentMode ?? raw.mode
              ),
            }
          : {}),
        ...(optionalString(rawAction.reasoningEffort ?? raw.reasoningEffort)
          ? {
              reasoningEffort: optionalString(
                rawAction.reasoningEffort ?? raw.reasoningEffort
              ),
            }
          : {}),
        chatStrategy:
          chatStrategyRaw === "new-chat" || rawAction.newChatEachRun === true || raw.newChatEachRun === true
            ? "new-chat"
            : "task-chat",
      };
    }
  } else {
    const type = text(raw.type);
    if (type === "shell" || (text(raw.command) && !text(raw.prompt))) {
      const command = text(raw.command);
      if (!command) errors.push("Укажите shell-команду.");
      action = { type: "shell", command };
    } else {
      const prompt = text(raw.prompt);
      if (!prompt) errors.push("Укажите промпт для агента.");
      action = {
        type: "prompt",
        prompt,
        ...(optionalString(raw.model) ? { model: optionalString(raw.model) } : {}),
        ...(optionalString(raw.agentMode ?? raw.mode)
          ? { agentMode: optionalString(raw.agentMode ?? raw.mode) }
          : {}),
        ...(optionalString(raw.reasoningEffort)
          ? { reasoningEffort: optionalString(raw.reasoningEffort) }
          : {}),
        chatStrategy:
          text(raw.chatStrategy) === "new-chat" || raw.newChatEachRun === true
            ? "new-chat"
            : "task-chat",
      };
    }
  }

  let timeoutMs: number | undefined;
  if (raw.timeoutMs !== undefined && raw.timeoutMs !== null && raw.timeoutMs !== "") {
    const n = Number(raw.timeoutMs);
    if (Number.isFinite(n) && n >= 1000) {
      timeoutMs = Math.min(24 * 60 * 60 * 1000, Math.round(n));
    }
  }

  if (errors.length) {
    throw new Error(errors.join(" "));
  }

  return {
    ...(text(raw.id) ? { id: text(raw.id) } : {}),
    name,
    projectPath,
    enabled: raw.enabled !== false,
    schedule,
    ...(timezone ? { timezone } : {}),
    action: action!,
    overlapPolicy: raw.overlapPolicy === "queue" ? "queue" : "skip",
    missedPolicy: raw.missedPolicy === "run-once" ? "run-once" : "skip",
    ...(timeoutMs ? { timeoutMs } : {}),
    ...(optionalString(raw.templateId) ? { templateId: optionalString(raw.templateId) } : {}),
  };
}
