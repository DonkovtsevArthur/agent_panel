/**
 * Scheduler persistence: `<dataDir>/scheduler.json`.
 *
 * Kept process-agnostic on purpose: the host service and the agent tool
 * (`schedule_task`) both read/write the same file. Writes go through
 * `writeJsonFileSync` (atomic tmp + rename with Windows retries).
 */
import * as fs from "fs";
import * as path from "path";
import { writeJsonFileSync } from "../atomicJsonFile";
import type { ScheduledRun, ScheduledTask, SchedulerState } from "./types";

export const SCHEDULER_FILE = "scheduler.json";
export const SCHEDULER_LOCK_DIR = "scheduler-locks";
const MAX_RUNS = 300;
const MAX_RUNS_PER_TASK = 40;

export function schedulerFilePath(dataDir: string): string {
  return path.join(dataDir, SCHEDULER_FILE);
}

export function defaultSchedulerState(): SchedulerState {
  return { version: 1, tasks: [], runs: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeRun(raw: unknown): ScheduledRun | null {
  if (!isRecord(raw)) return null;
  const taskId = String(raw.taskId ?? "").trim();
  const id = String(raw.id ?? "").trim();
  if (!id || !taskId) return null;
  return raw as unknown as ScheduledRun;
}

function normalizeTask(raw: unknown): ScheduledTask | null {
  if (!isRecord(raw)) return null;
  const id = String(raw.id ?? "").trim();
  const projectPath = String(raw.projectPath ?? "").trim();
  const schedule = String(raw.schedule ?? "").trim();
  if (!id || !projectPath || !schedule) return null;
  const action = isRecord(raw.action) ? (raw.action as unknown as ScheduledTask["action"]) : null;
  if (!action || (action.type !== "prompt" && action.type !== "shell")) return null;
  return {
    ...(raw as unknown as ScheduledTask),
    id,
    name: String(raw.name ?? "").trim() || "Задача",
    projectPath,
    schedule,
    enabled: raw.enabled !== false,
    overlapPolicy: raw.overlapPolicy === "queue" ? "queue" : "skip",
    missedPolicy: raw.missedPolicy === "run-once" ? "run-once" : "skip",
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function loadSchedulerState(filePath: string): SchedulerState {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return defaultSchedulerState();
    }
    throw error;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return defaultSchedulerState();
    const tasks = Array.isArray(parsed.tasks)
      ? parsed.tasks.map(normalizeTask).filter((t): t is ScheduledTask => t !== null)
      : [];
    const runs = Array.isArray(parsed.runs)
      ? parsed.runs.map(normalizeRun).filter((r): r is ScheduledRun => r !== null)
      : [];
    return { version: 1, tasks, runs };
  } catch {
    // Corrupt file: fail open with an empty schedule instead of breaking the app.
    return defaultSchedulerState();
  }
}

export function saveSchedulerState(filePath: string, state: SchedulerState): void {
  pruneStateRuns(state);
  writeJsonFileSync(filePath, state, { mode: 0o600 });
}

export function pruneStateRuns(state: SchedulerState): void {
  if (state.runs.length > MAX_RUNS) {
    state.runs = state.runs.slice(state.runs.length - MAX_RUNS);
  }
  const counts = new Map<string, number>();
  const keep: ScheduledRun[] = [];
  for (let i = state.runs.length - 1; i >= 0; i--) {
    const run = state.runs[i];
    const n = counts.get(run.taskId) || 0;
    if (n < MAX_RUNS_PER_TASK) {
      counts.set(run.taskId, n + 1);
      keep.push(run);
    }
  }
  state.runs = keep.reverse();
}

export function ensureSchedulerFile(filePath: string): void {
  if (!fs.existsSync(filePath)) {
    saveSchedulerState(filePath, defaultSchedulerState());
  }
}
