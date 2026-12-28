/**
 * Scheduler presets and task templates shown in the UI / offered to the agent.
 */
import type { SchedulePreset, TaskTemplate } from "./types";

export const SCHEDULE_PRESETS: SchedulePreset[] = [
  { id: "daily-9", label: "Каждый день в 09:00", cron: "0 9 * * *" },
  { id: "weekdays-9", label: "По будням в 09:00", cron: "0 9 * * 1-5" },
  { id: "hourly", label: "Каждый час", cron: "0 * * * *" },
  { id: "every-30m", label: "Каждые 30 минут", cron: "*/30 * * * *" },
  { id: "every-15m", label: "Каждые 15 минут", cron: "*/15 * * * *" },
  { id: "weekly-mon", label: "Каждый понедельник в 10:00", cron: "0 10 * * 1" },
  { id: "monthly-1", label: "1-го числа в 09:00", cron: "0 9 1 * *" },
];

export const TASK_TEMPLATES: TaskTemplate[] = [
  {
    id: "morning-digest",
    label: "Утренняя сводка",
    description: "По будням утром: короткая сводка состояния проекта и изменений.",
    schedule: "0 9 * * 1-5",
    action: {
      type: "prompt",
      prompt:
        "Сделай короткую утреннюю сводку по проекту: последние коммиты, незакоммиченные изменения, открытые TODO/проблемы сборки. Ничего не меняй в коде, только отчёт.",
      chatStrategy: "task-chat",
    },
  },
  {
    id: "weekly-report",
    label: "Недельный отчёт",
    description: "По понедельникам: отчёт о том, что изменилось за неделю.",
    schedule: "0 10 * * 1",
    action: {
      type: "prompt",
      prompt:
        "Подготовь недельный отчёт по проекту: что изменилось в git за последние 7 дней, какие риски и что стоит сделать на этой неделе. Только анализ, без правок.",
      chatStrategy: "task-chat",
    },
  },
  {
    id: "check-tests",
    label: "Проверка сборки и тестов",
    description: "По будням вечером: запустить проверку и сообщить о поломках.",
    schedule: "0 18 * * 1-5",
    action: {
      type: "prompt",
      prompt:
        "Проверь текущее состояние проекта: запусти доступные линтеры/тесты/сборку и кратко перечисли найденные проблемы. Исправления не вноси, только отчёт.",
      chatStrategy: "task-chat",
    },
  },
  {
    id: "git-status",
    label: "Git status (shell)",
    description: "По будням утром: команда git status --short в папке проекта.",
    schedule: "0 9 * * 1-5",
    action: {
      type: "shell",
      command: "git status --short",
    },
  },
];
