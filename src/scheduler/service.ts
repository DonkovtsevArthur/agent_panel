/**
 * Harbor task scheduler service — timers, history, overlap/missed policies.
 *
 * One service instance runs inside the active host (Web server in-process or
 * the Tauri scheduler bridge). It reads `scheduler.json` from disk on every
 * mutation, so tasks created by the agent tool (`schedule_task`) show up
 * without a restart.
 */
import { randomUUID } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { describeSchedule, nextRunAfter, nextRuns, validateSchedule } from "./schedule";
import { SCHEDULE_PRESETS, TASK_TEMPLATES } from "./presets";
import { runShellTask } from "./shellRunner";
import {
  loadSchedulerState,
  saveSchedulerState,
  schedulerFilePath,
  SCHEDULER_LOCK_DIR,
  ensureSchedulerFile,
} from "./store";
import { normalizeTaskInput } from "./task";
import type {
  ScheduledRun,
  ScheduledTask,
  SchedulerEventPayload,
  SchedulerSnapshot,
  ScheduleDescribeResult,
  SchedulerState,
  SchedulerTrigger,
  SchedulerTriggerResult,
} from "./types";

const DEFAULT_TICK_MS = 1000;
const MISSED_GRACE_MS = 30_000;
const DEFAULT_PROMPT_TIMEOUT_MS = 20 * 60_000;
const DEFAULT_SHELL_TIMEOUT_MS = 2 * 60_000;
const LOCK_STALE_MS = 35 * 60_000;

export interface SchedulerServiceOptions {
  dataDir: string;
  /** Registered project folders (`projects.json`). */
  getProjects: () => string[];
  /** Executes a prompt task in the project (starts project sidecar/chat). */
  triggerPrompt: (
    task: ScheduledTask,
    run: ScheduledRun,
    signal: AbortSignal
  ) => Promise<SchedulerTriggerResult>;
  onChange?: (payload: SchedulerEventPayload) => void;
  log?: (line: string) => void;
  tickMs?: number;
  now?: () => number;
}

interface TaskLock {
  release: () => void;
}

export class SchedulerService {
  private readonly file: string;
  private readonly lockDir: string;
  private readonly tickMs: number;
  private readonly now: () => number;
  private timer: NodeJS.Timeout | undefined;
  private started = false;
  private disposed = false;
  private tickBusy = false;
  private readonly running = new Set<string>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly runTasks = new Map<string, string>();
  private readonly queued = new Map<string, ScheduledTask>();
  private lastFileStamp: string | null = null;

  constructor(private readonly opts: SchedulerServiceOptions) {
    this.file = schedulerFilePath(opts.dataDir);
    this.lockDir = path.join(opts.dataDir, SCHEDULER_LOCK_DIR);
    this.tickMs = Math.max(250, opts.tickMs ?? DEFAULT_TICK_MS);
    this.now = opts.now ?? (() => Date.now());
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    try {
      ensureSchedulerFile(this.file);
    } catch (error) {
      this.log(`scheduler: cannot ensure store: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, this.tickMs);
    this.timer.unref?.();
    void this.tick();
  }

  stop(): void {
    this.disposed = true;
    this.started = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    for (const controller of this.controllers.values()) {
      try {
        controller.abort("stopped");
      } catch {
        /* ignore */
      }
    }
    this.controllers.clear();
    this.runTasks.clear();
    this.queued.clear();
  }

  getState(): SchedulerSnapshot {
    const state = loadSchedulerState(this.file);
    const now = this.now();
    const tasks = state.tasks.map((task) => ({
      ...task,
      scheduleDescription: describeSchedule(task.schedule),
      nextRunAt: task.enabled
        ? task.nextRunAt && task.nextRunAt > now
          ? task.nextRunAt
          : nextRunAfter(task.schedule, new Date(now), task.timezone) ?? task.nextRunAt
        : undefined,
    }));
    return {
      tasks,
      runs: state.runs,
      presets: SCHEDULE_PRESETS,
      templates: TASK_TEMPLATES,
      now,
    };
  }

  describe(raw: Record<string, unknown>): ScheduleDescribeResult {
    const timezone =
      typeof raw.timezone === "string" && raw.timezone.trim()
        ? raw.timezone.trim()
        : undefined;
    const check = validateSchedule(raw.schedule, timezone);
    if (!check.ok || !check.normalized) {
      return { ok: false, error: check.error || "Некорректное расписание." };
    }
    return {
      ok: true,
      normalized: check.normalized,
      description: describeSchedule(check.normalized),
      nextRuns: nextRuns(check.normalized, new Date(this.now()), 3, timezone),
    };
  }

  saveTask(raw: Record<string, unknown>): ScheduledTask {
    const normalized = normalizeTaskInput(raw, {
      registeredProjects: this.safeProjects(),
      now: this.now(),
    });
    const now = this.now();
    let saved: ScheduledTask | undefined;
    this.mutateState((state) => {
      const existingIndex = normalized.id
        ? state.tasks.findIndex((task) => task.id === normalized.id)
        : -1;
      if (normalized.id && existingIndex < 0) {
        throw new Error("Задача не найдена.");
      }
      const existing = existingIndex >= 0 ? state.tasks[existingIndex] : undefined;
      const scheduleChanged =
        !existing ||
        existing.schedule !== normalized.schedule ||
        existing.timezone !== normalized.timezone ||
        existing.enabled !== normalized.enabled;
      const nextRunAt = normalized.enabled
        ? existing &&
          !scheduleChanged &&
          existing.nextRunAt &&
          existing.nextRunAt > now
          ? existing.nextRunAt
          : nextRunAfter(normalized.schedule, new Date(now), normalized.timezone) ?? undefined
        : undefined;
      const task: ScheduledTask = {
        id: existing?.id || `task_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
        name: normalized.name,
        projectPath: normalized.projectPath,
        enabled: normalized.enabled,
        schedule: normalized.schedule,
        ...(normalized.timezone ? { timezone: normalized.timezone } : {}),
        action: normalized.action,
        overlapPolicy: normalized.overlapPolicy,
        missedPolicy: normalized.missedPolicy,
        ...(normalized.timeoutMs ? { timeoutMs: normalized.timeoutMs } : {}),
        ...(normalized.templateId ? { templateId: normalized.templateId } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        ...(existing?.chatId ? { chatId: existing.chatId } : {}),
        ...(existing?.agentId ? { agentId: existing.agentId } : {}),
        ...(existing?.lastRunAt ? { lastRunAt: existing.lastRunAt } : {}),
        ...(existing?.lastRunStatus ? { lastRunStatus: existing.lastRunStatus } : {}),
        ...(existing?.lastError ? { lastError: existing.lastError } : {}),
        ...(existing?.lastSummary ? { lastSummary: existing.lastSummary } : {}),
        ...(typeof existing?.lastDurationMs === "number"
          ? { lastDurationMs: existing.lastDurationMs }
          : {}),
        ...(nextRunAt ? { nextRunAt } : {}),
      };
      if (existingIndex >= 0) state.tasks[existingIndex] = task;
      else state.tasks.push(task);
      saved = task;
      return state;
    });
    this.emit({ reason: "changed", task: saved });
    return saved!;
  }

  deleteTask(taskId: string): { ok: true } {
    const id = String(taskId || "").trim();
    if (!id) throw new Error("Не указана задача.");
    this.mutateState((state) => {
      const before = state.tasks.length;
      state.tasks = state.tasks.filter((task) => task.id !== id);
      if (state.tasks.length === before) throw new Error("Задача не найдена.");
      state.runs = state.runs.filter((run) => run.taskId !== id);
      return state;
    });
    this.queued.delete(id);
    for (const [runId, runTaskId] of this.runTasks) {
      if (runTaskId === id) {
        try {
          this.controllers.get(runId)?.abort("stopped");
        } catch {
          /* ignore */
        }
      }
    }
    this.emit({ reason: "changed" });
    return { ok: true };
  }

  setEnabled(taskId: string, enabled: boolean): ScheduledTask {
    const id = String(taskId || "").trim();
    const now = this.now();
    let saved: ScheduledTask | undefined;
    this.mutateState((state) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) throw new Error("Задача не найдена.");
      task.enabled = enabled === true;
      task.updatedAt = now;
      if (task.enabled) {
        task.nextRunAt =
          nextRunAfter(task.schedule, new Date(now), task.timezone) ?? undefined;
      } else {
        delete task.nextRunAt;
      }
      saved = task;
      return state;
    });
    this.emit({ reason: "changed", task: saved });
    return saved!;
  }

  runNow(taskId: string): { ok: boolean; runId?: string; queued?: boolean; skipped?: boolean } {
    const id = String(taskId || "").trim();
    const state = loadSchedulerState(this.file);
    const task = state.tasks.find((item) => item.id === id);
    if (!task) throw new Error("Задача не найдена.");
    if (!this.safeProjects().includes(task.projectPath)) {
      throw new Error("Проект задачи не добавлен в список.");
    }
    return this.startTask({ ...task }, "manual");
  }

  stopRun(runId: string): { ok: boolean } {
    const controller = this.controllers.get(String(runId || ""));
    if (!controller) return { ok: false };
    controller.abort("stopped");
    return { ok: true };
  }

  // ---- internals --------------------------------------------------------

  private log(line: string): void {
    this.opts.log?.(line);
  }

  private emit(payload: SchedulerEventPayload): void {
    try {
      this.opts.onChange?.(payload);
    } catch (error) {
      this.log(`scheduler: onChange failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private fileStamp(): string {
    try {
      const stat = fs.statSync(this.file);
      return `${stat.mtimeMs}:${stat.size}`;
    } catch {
      return "";
    }
  }

  private safeProjects(): string[] {
    try {
      return this.opts.getProjects();
    } catch {
      return [];
    }
  }

  private mutateState(fn: (state: SchedulerState) => SchedulerState): SchedulerState {
    const state = loadSchedulerState(this.file);
    const next = fn(state);
    saveSchedulerState(this.file, next);
    this.lastFileStamp = this.fileStamp();
    return next;
  }

  private async tick(): Promise<void> {
    if (!this.started || this.disposed || this.tickBusy) return;
    this.tickBusy = true;
    try {
      const now = this.now();
      const projects = new Set(this.safeProjects());
      const due: { task: ScheduledTask; missed: boolean }[] = [];
      let changed = false;
      const stamp = this.fileStamp();
      const externalChange =
        this.lastFileStamp !== null && stamp !== this.lastFileStamp;
      this.lastFileStamp = stamp;
      const skippedMissed: ScheduledRun[] = [];
      const state = loadSchedulerState(this.file);
      for (const task of state.tasks) {
        if (!task.enabled) continue;
        if (!projects.has(task.projectPath)) continue;
        if (!task.nextRunAt) {
          const next = nextRunAfter(task.schedule, new Date(now), task.timezone);
          if (next) {
            task.nextRunAt = next;
            changed = true;
          }
          continue;
        }
        if (task.nextRunAt > now) continue;
        const overdue = now - task.nextRunAt;
        const missed = overdue > MISSED_GRACE_MS;
        const next = nextRunAfter(task.schedule, new Date(now), task.timezone);
        if (next) {
          task.nextRunAt = next;
        } else {
          delete task.nextRunAt;
        }
        changed = true;
        if (missed && task.missedPolicy !== "run-once") {
          skippedMissed.push({
            id: `srun_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
            taskId: task.id,
            taskName: task.name,
            projectPath: task.projectPath,
            trigger: "schedule",
            status: "skipped",
            startedAt: now,
            finishedAt: now,
            summary: "Пропущено: запуск был просрочен",
            error: "Harbor не был запущен в момент расписания.",
          });
          continue;
        }
        due.push({ task: { ...task }, missed });
      }
      if (skippedMissed.length) {
        state.runs.push(...skippedMissed);
        for (const run of skippedMissed) {
          const task = state.tasks.find((item) => item.id === run.taskId);
          if (task) {
            task.lastRunAt = run.startedAt;
            task.lastRunStatus = "skipped";
            task.lastError = run.error;
            task.lastSummary = run.summary;
          }
        }
      }
      if (changed) {
        saveSchedulerState(this.file, state);
        this.lastFileStamp = this.fileStamp();
      }
      if (skippedMissed.length) {
        const task = state.tasks.find((item) => item.id === skippedMissed[skippedMissed.length - 1].taskId);
        this.emit({
          reason: "run-skipped",
          task,
          run: skippedMissed[skippedMissed.length - 1],
        });
      } else if (changed || externalChange) {
        this.emit({ reason: "changed" });
      }
      for (const { task } of due) {
        if (this.disposed) break;
        this.startTask(task, "schedule");
      }
    } catch (error) {
      this.log(`scheduler: tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.tickBusy = false;
    }
  }

  private startTask(
    task: ScheduledTask,
    trigger: SchedulerTrigger
  ): { ok: boolean; runId?: string; queued?: boolean; skipped?: boolean } {
    if (this.disposed) return { ok: false, skipped: true };
    if (this.running.has(task.id)) {
      return this.handleBusy(task, trigger);
    }
    const lock = this.acquireLock(task);
    if (!lock) {
      return this.handleBusy(task, trigger);
    }
    this.running.add(task.id);
    const startedAt = this.now();
    const run: ScheduledRun = {
      id: `srun_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
      taskId: task.id,
      taskName: task.name,
      projectPath: task.projectPath,
      trigger,
      status: "running",
      startedAt,
    };
    try {
      this.mutateState((state) => {
        state.runs.push(run);
        const stored = state.tasks.find((item) => item.id === task.id);
        if (stored) {
          stored.lastRunAt = startedAt;
          stored.lastRunStatus = "running";
          delete stored.lastError;
          delete stored.lastSummary;
        }
        return state;
      });
    } catch (error) {
      this.running.delete(task.id);
      lock.release();
      this.log(`scheduler: failed to persist run start: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, skipped: true };
    }
    this.runTasks.set(run.id, task.id);
    this.emit({ reason: "run-started", task, run });
    void this.performRun(task, run, lock);
    return { ok: true, runId: run.id };
  }

  private handleBusy(
    task: ScheduledTask,
    trigger: SchedulerTrigger
  ): { ok: boolean; runId?: string; queued?: boolean; skipped?: boolean } {
    if (task.overlapPolicy === "queue" && trigger === "schedule") {
      this.queued.set(task.id, task);
      return { ok: true, queued: true };
    }
    const now = this.now();
    const run: ScheduledRun = {
      id: `srun_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
      taskId: task.id,
      taskName: task.name,
      projectPath: task.projectPath,
      trigger,
      status: "skipped",
      startedAt: now,
      finishedAt: now,
      summary: "Пропущено: предыдущий запуск ещё выполняется",
      error: "Предыдущий запуск ещё выполняется.",
    };
    try {
      this.mutateState((state) => {
        state.runs.push(run);
        const stored = state.tasks.find((item) => item.id === task.id);
        if (stored) {
          stored.lastRunAt = now;
          stored.lastRunStatus = "skipped";
          stored.lastError = run.error;
          stored.lastSummary = run.summary;
        }
        return state;
      });
    } catch (error) {
      this.log(`scheduler: failed to record skipped run: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.emit({ reason: "run-skipped", task, run });
    return { ok: false, skipped: true };
  }

  private async performRun(
    task: ScheduledTask,
    run: ScheduledRun,
    lock: TaskLock
  ): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(run.id, controller);
    const timeoutMs =
      task.timeoutMs ??
      (task.action.type === "prompt" ? DEFAULT_PROMPT_TIMEOUT_MS : DEFAULT_SHELL_TIMEOUT_MS);
    const timeout = setTimeout(() => {
      try {
        controller.abort("timeout");
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    timeout.unref?.();
    let result: SchedulerTriggerResult;
    try {
      if (task.action.type === "shell") {
        result = await runShellTask(task, controller.signal);
      } else {
        result = await this.opts.triggerPrompt(task, run, controller.signal);
      }
    } catch (error) {
      result = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeout);
      this.controllers.delete(run.id);
    }
    const finishedAt = this.now();
    const durationMs = Math.max(0, finishedAt - run.startedAt);
    const abortReason = controller.signal.aborted
      ? String(controller.signal.reason ?? "")
      : "";
    const status: ScheduledRun["status"] = abortReason
      ? abortReason === "timeout"
        ? "timeout"
        : "stopped"
      : result.ok
        ? "success"
        : "error";
    const errorText =
      status === "timeout"
        ? `Превышен таймаут (${Math.round(timeoutMs / 1000)} с)`
        : status === "stopped"
          ? "Запуск остановлен"
          : result.error;
    const summary =
      status === "success"
        ? result.summary || "Выполнено"
        : status === "error"
          ? result.summary || result.error || "Ошибка"
          : status === "timeout"
            ? "Таймаут"
            : "Остановлено";
    const output =
      result.output && result.output.length > 8000
        ? `${result.output.slice(0, 8000)}\n…`
        : result.output;
    let updatedTask: ScheduledTask | undefined;
    let updatedRun: ScheduledRun | undefined;
    try {
      this.mutateState((state) => {
        const storedRun = state.runs.find((item) => item.id === run.id);
        if (storedRun) {
          storedRun.status = status;
          storedRun.finishedAt = finishedAt;
          storedRun.durationMs = durationMs;
          storedRun.summary = summary;
          if (errorText) storedRun.error = errorText;
          else delete storedRun.error;
          if (output) storedRun.output = output;
          if (result.chatId) storedRun.chatId = result.chatId;
          if (result.agentId) storedRun.agentId = result.agentId;
          updatedRun = { ...storedRun };
        } else {
          updatedRun = {
            ...run,
            status,
            finishedAt,
            durationMs,
            summary,
            ...(errorText ? { error: errorText } : {}),
            ...(output ? { output } : {}),
            ...(result.chatId ? { chatId: result.chatId } : {}),
            ...(result.agentId ? { agentId: result.agentId } : {}),
          };
        }
        const storedTask = state.tasks.find((item) => item.id === task.id);
        if (storedTask) {
          storedTask.lastRunAt = run.startedAt;
          storedTask.lastRunStatus = status;
          storedTask.lastDurationMs = durationMs;
          if (errorText) storedTask.lastError = errorText;
          else delete storedTask.lastError;
          storedTask.lastSummary = summary;
          if (result.chatId) storedTask.chatId = result.chatId;
          if (result.agentId) storedTask.agentId = result.agentId;
          updatedTask = { ...storedTask };
        }
        return state;
      });
    } catch (error) {
      this.log(`scheduler: failed to persist run finish: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.running.delete(task.id);
    this.runTasks.delete(run.id);
    try {
      lock.release();
    } catch {
      /* ignore */
    }
    this.emit({
      reason: "run-finished",
      task: updatedTask || task,
      run: updatedRun || { ...run, status, finishedAt, durationMs, summary },
    });
    const queuedTask = this.queued.get(task.id);
    if (queuedTask && !this.disposed) {
      this.queued.delete(task.id);
      this.startTask({ ...queuedTask }, "schedule");
    }
  }

  private lockPath(taskId: string): string {
    const safe = String(taskId || "").replace(/[^a-zA-Z0-9_.-]/g, "_");
    return path.join(this.lockDir, `${safe}.lock`);
  }

  private acquireLock(task: ScheduledTask): TaskLock | null {
    const file = this.lockPath(task.id);
    try {
      fs.mkdirSync(this.lockDir, { recursive: true });
    } catch {
      /* ignore */
    }
    const tryOpen = (): number | null => {
      try {
        return fs.openSync(file, "wx", 0o600);
      } catch {
        return null;
      }
    };
    let fd = tryOpen();
    if (fd === null) {
      try {
        const stat = fs.statSync(file);
        const staleAfter = Math.max(
          LOCK_STALE_MS,
          (task.timeoutMs ?? DEFAULT_PROMPT_TIMEOUT_MS) + 5 * 60_000
        );
        if (this.now() - stat.mtimeMs > staleAfter) {
          fs.rmSync(file, { force: true });
          fd = tryOpen();
        }
      } catch {
        fd = tryOpen();
      }
    }
    if (fd === null) return null;
    try {
      fs.writeFileSync(
        fd,
        JSON.stringify({ pid: process.pid, taskId: task.id, startedAt: this.now() })
      );
    } catch {
      /* lock exists anyway */
    } finally {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
    return {
      release: () => {
        try {
          fs.rmSync(file, { force: true });
        } catch {
          /* ignore */
        }
      },
    };
  }
}

export function schedulerMetaDescription(): string {
  const presets = SCHEDULE_PRESETS.map((preset) => `${preset.id} — ${preset.label} (${preset.cron})`).join("; ");
  const templates = TASK_TEMPLATES.map((tpl) => `${tpl.id} — ${tpl.label} (${describeSchedule(tpl.schedule)})`).join("; ");
  return `Пресеты: ${presets}. Шаблоны: ${templates}.`;
}

/** Re-exported for tests/helpers that want a one-shot schedule validation. */
export { validateSchedule };
