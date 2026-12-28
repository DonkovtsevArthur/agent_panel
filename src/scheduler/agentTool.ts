/**
 * Agent tool `schedule_task`: creates a scheduler task for the current project.
 *
 * Registered by Pi only when the host passed `HARBOR_SCHEDULER_PATH`
 * (Harbor Desktop Tauri/Web); the VS Code / JetBrains native panel does not
 * set it, so the tool stays out of those hosts.
 */
import { nextRunAfter, describeSchedule } from "./schedule";
import { SCHEDULE_PRESETS, TASK_TEMPLATES } from "./presets";
import { loadSchedulerState, saveSchedulerState } from "./store";
import { normalizeTaskInput, type TaskInputLike } from "./task";
import type { ScheduledTask } from "./types";

export const SCHEDULE_TASK_TOOL = "schedule_task";

type CreateToolConfig = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
};

export interface ScheduleTaskToolConfig {
  /** Full path to `scheduler.json`. */
  schedulerPath: string;
  /** Current project folder (cwd of the turn). */
  projectPath: string;
  defaultModel?: string;
  defaultAgentMode?: string;
}

export function createScheduleTaskTool(
  createTool: (config: CreateToolConfig) => unknown,
  config: ScheduleTaskToolConfig
): unknown {
  const presetList = SCHEDULE_PRESETS.map(
    (preset) => `${preset.id} (${preset.cron}) — ${preset.label}`
  ).join("; ");
  const templateList = TASK_TEMPLATES.map(
    (tpl) => `${tpl.id} — ${tpl.label} (${describeSchedule(tpl.schedule)})`
  ).join("; ");
  return createTool({
    name: SCHEDULE_TASK_TOOL,
    description:
      "Создать задачу в планировщике Harbor для текущего проекта. " +
      "Задача может запускать промпт агенту или shell-команду по cron-расписанию. " +
      "Используй, когда пользователь просит напоминать/делать что-то регулярно. " +
      `Пресеты расписания (можно передать id вместо cron): ${presetList}. ` +
      `Шаблоны: ${templateList}.`,
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Короткое название задачи (до 120 символов).",
        },
        schedule: {
          type: "string",
          description:
            "Cron-выражение (5 или 6 полей, локальное время) или id пресета: " +
            SCHEDULE_PRESETS.map((p) => p.id).join(", ") +
            ".",
        },
        type: {
          type: "string",
          enum: ["prompt", "shell"],
          description:
            "Тип задачи: prompt (ход агента, по умолчанию) или shell (команда в папке проекта).",
        },
        prompt: {
          type: "string",
          description: "Промпт для агента (для type=prompt).",
        },
        command: {
          type: "string",
          description: "Shell-команда (для type=shell).",
        },
        model: {
          type: "string",
          description:
            "Опционально: id модели для промпта (по умолчанию модель текущего чата).",
        },
        mode: {
          type: "string",
          description: "Опционально: режим агента (agent / plan / ask / auto).",
        },
        newChatEachRun: {
          type: "boolean",
          description:
            "true — создавать новый чат на каждый запуск; false (по умолчанию) — продолжать выделенный чат задачи.",
        },
        overlapPolicy: {
          type: "string",
          enum: ["skip", "queue"],
          description: "Что делать, если предыдущий запуск ещё идёт (по умолчанию skip).",
        },
        missedPolicy: {
          type: "string",
          enum: ["skip", "run-once"],
          description:
            "Что делать с пропущенным запуском, если Harbor был закрыт (по умолчанию skip).",
        },
        enabled: {
          type: "boolean",
          description: "Включена ли задача (по умолчанию true).",
        },
      },
      required: ["name", "schedule"],
      additionalProperties: false,
    },
    execute: async (input) => {
      const raw =
        input && typeof input === "object" && !Array.isArray(input)
          ? (input as Record<string, unknown>)
          : {};
      try {
        const scheduleRaw = String(raw.schedule ?? "").trim();
        const preset = SCHEDULE_PRESETS.find(
          (item) => item.id === scheduleRaw || item.cron === scheduleRaw
        );
        const schedule = preset ? preset.cron : scheduleRaw;
        const typeRaw = String(raw.type ?? "").trim();
        const command = typeof raw.command === "string" ? raw.command.trim() : "";
        const prompt = typeof raw.prompt === "string" ? raw.prompt.trim() : "";
        const resolvedType =
          typeRaw === "shell" || (!typeRaw && command && !prompt) ? "shell" : "prompt";
        const taskInput: TaskInputLike = {
          name: raw.name,
          projectPath: config.projectPath,
          enabled: raw.enabled !== false,
          schedule,
          type: resolvedType,
          prompt: resolvedType === "prompt" ? prompt : undefined,
          command: resolvedType === "shell" ? command : undefined,
          model:
            typeof raw.model === "string" && raw.model.trim()
              ? raw.model.trim()
              : resolvedType === "prompt"
                ? config.defaultModel
                : undefined,
          agentMode:
            typeof raw.mode === "string" && raw.mode.trim()
              ? raw.mode.trim()
              : resolvedType === "prompt"
                ? config.defaultAgentMode
                : undefined,
          newChatEachRun: raw.newChatEachRun === true,
          overlapPolicy: raw.overlapPolicy,
          missedPolicy: raw.missedPolicy,
        };
        const normalized = normalizeTaskInput(taskInput, { registeredProjects: null });
        const now = Date.now();
        const nextRunAt = normalized.enabled
          ? nextRunAfter(normalized.schedule, new Date(now), normalized.timezone) ?? undefined
          : undefined;
        const task: ScheduledTask = {
          id: `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          name: normalized.name,
          projectPath: normalized.projectPath,
          enabled: normalized.enabled,
          schedule: normalized.schedule,
          ...(normalized.timezone ? { timezone: normalized.timezone } : {}),
          action: normalized.action,
          overlapPolicy: normalized.overlapPolicy,
          missedPolicy: normalized.missedPolicy,
          ...(normalized.timeoutMs ? { timeoutMs: normalized.timeoutMs } : {}),
          createdAt: now,
          updatedAt: now,
          ...(nextRunAt ? { nextRunAt } : {}),
        };
        const state = loadSchedulerState(config.schedulerPath);
        state.tasks.push(task);
        saveSchedulerState(config.schedulerPath, state);
        return {
          ok: true,
          task: {
            id: task.id,
            name: task.name,
            type: task.action.type,
            schedule: task.schedule,
            description: describeSchedule(task.schedule),
            nextRunAt: task.nextRunAt ?? null,
            nextRunAtIso: task.nextRunAt
              ? new Date(task.nextRunAt).toISOString()
              : null,
            enabled: task.enabled,
            projectPath: task.projectPath,
          },
          note: "Задача добавлена в планировщик Harbor. Показывать в панели «Задачи».",
        };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });
}
