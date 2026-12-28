/**
 * Cron helpers for the Harbor scheduler (croner + cronstrue, MIT).
 */
import { Cron } from "croner";
import cronstrue from "cronstrue/i18n";

export interface ScheduleValidation {
  ok: boolean;
  normalized?: string;
  error?: string;
}

export function normalizeSchedule(expr: unknown): string {
  return String(expr ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function makeCron(expr: string, timezone?: string): Cron {
  const normalized = normalizeSchedule(expr);
  if (!normalized) {
    throw new Error("Расписание не задано.");
  }
  return new Cron(normalized, {
    paused: true,
    ...(timezone ? { timezone } : {}),
  });
}

export function validateSchedule(expr: unknown, timezone?: string): ScheduleValidation {
  const normalized = normalizeSchedule(expr);
  if (!normalized) {
    return { ok: false, error: "Расписание не задано." };
  }
  if (normalized.length > 120) {
    return { ok: false, error: "Слишком длинное cron-выражение." };
  }
  try {
    const cron = makeCron(normalized, timezone);
    const next = cron.nextRun(new Date());
    if (!next) {
      return { ok: false, error: "Расписание не даёт будущих запусков." };
    }
    return { ok: true, normalized };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Некорректное расписание: ${message}` };
  }
}

/** Human-readable Russian description of a cron expression. */
export function describeSchedule(expr: string): string {
  const normalized = normalizeSchedule(expr);
  try {
    return cronstrue.toString(normalized, {
      locale: "ru",
      use24HourTimeFormat: true,
      throwExceptionOnParseError: true,
    });
  } catch {
    return normalized;
  }
}

/** First fire strictly after `from`, or null when the expression never fires. */
export function nextRunAfter(
  expr: string,
  from: Date,
  timezone?: string
): number | null {
  try {
    const cron = makeCron(expr, timezone);
    const next = cron.nextRun(from);
    return next ? next.getTime() : null;
  } catch {
    return null;
  }
}

export function nextRuns(
  expr: string,
  from: Date,
  count = 3,
  timezone?: string
): number[] {
  try {
    const cron = makeCron(expr, timezone);
    const list = cron.nextRuns(Math.max(1, Math.min(20, count)), from);
    return list.map((date) => date.getTime());
  } catch {
    return [];
  }
}
