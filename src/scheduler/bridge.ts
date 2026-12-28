/**
 * Tauri scheduler bridge (Node child of Harbor Desktop).
 *
 * Owns the SchedulerService in the Tauri shell: reads/writes `scheduler.json`,
 * computes timers via croner, runs shell tasks itself and asks the Rust host
 * to execute prompt tasks through the project's Pi sidecar.
 *
 * Protocol (newline-delimited JSON over stdio):
 *   in  {"id":1,"method":"scheduler_state","params":{}}
 *       {"type":"triggerResult","requestId":2,"result":{...}}
 *   out {"id":1,"result":{...}} | {"id":1,"error":{"message":"..."}}
 *       {"event":"changed","payload":{...}}
 *       {"event":"trigger","requestId":2,"task":{...},"run":{...}}
 *       {"event":"triggerAbort","requestId":2,"taskId":"..."}
 */
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { SchedulerService } from "./service";
import type { ScheduledTask, SchedulerTriggerResult } from "./types";

function arg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(`--${name}`);
  return index < 0 ? undefined : argv[index + 1];
}

function writeLine(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function readProjects(dataDir: string): string[] {
  try {
    const raw = fs.readFileSync(path.join(dataDir, "projects.json"), "utf8");
    const parsed = JSON.parse(raw) as { folders?: Array<{ path?: string }> };
    return Array.isArray(parsed.folders)
      ? parsed.folders
          .map((folder) => (typeof folder?.path === "string" ? folder.path : ""))
          .filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

async function main(): Promise<void> {
  const dataDir = arg("data-dir");
  if (!dataDir) {
    process.stderr.write("schedulerBridge: --data-dir is required\n");
    process.exitCode = 2;
    return;
  }
  fs.mkdirSync(dataDir, { recursive: true });

  let nextTriggerId = 0;
  const pendingTriggers = new Map<number, (result: SchedulerTriggerResult) => void>();

  const service = new SchedulerService({
    dataDir,
    getProjects: () => readProjects(dataDir),
    triggerPrompt: (task, run, signal) =>
      new Promise<SchedulerTriggerResult>((resolve) => {
        const requestId = ++nextTriggerId;
        let finished = false;
        let abortFallback: NodeJS.Timeout | undefined;
        const finish = (result: SchedulerTriggerResult): void => {
          if (finished) return;
          finished = true;
          if (abortFallback) clearTimeout(abortFallback);
          signal.removeEventListener("abort", onAbort);
          pendingTriggers.delete(requestId);
          resolve(result);
        };
        pendingTriggers.set(requestId, finish);
        const onAbort = (): void => {
          writeLine({
            event: "triggerAbort",
            requestId,
            taskId: task.id,
            reason: String(signal.reason ?? "stopped"),
          });
          abortFallback = setTimeout(() => {
            finish({
              ok: false,
              error:
                String(signal.reason ?? "") === "timeout"
                  ? "Превышен таймаут"
                  : "Запуск остановлен",
            });
          }, 10_000);
          abortFallback.unref?.();
        };
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
        writeLine({
          event: "trigger",
          requestId,
          task,
          run,
          timeoutMs:
            task.timeoutMs ??
            (task.action.type === "prompt" ? 20 * 60_000 : 2 * 60_000),
        });
      }),
    onChange: (payload) => {
      writeLine({ event: "changed", payload });
    },
    log: (line) => process.stderr.write(`[scheduler-bridge] ${line}\n`),
  });

  const callService = (
    method: string,
    params: Record<string, unknown>
  ): unknown => {
    switch (method) {
      case "scheduler_state":
        return service.getState();
      case "scheduler_describe":
        return service.describe(params);
      case "scheduler_save_task":
        return service.saveTask((params.task as Record<string, unknown>) ?? params);
      case "scheduler_delete_task":
        return service.deleteTask(String(params.id ?? ""));
      case "scheduler_set_enabled":
        return service.setEnabled(String(params.id ?? ""), params.enabled === true);
      case "scheduler_run_now":
        return service.runNow(String(params.id ?? ""));
      case "scheduler_stop_run":
        return service.stopRun(String(params.runId ?? ""));
      default:
        throw new Error(`Неизвестная команда планировщика: ${method}`);
    }
  };

  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }
    if (message.type === "triggerResult") {
      const requestId = Number(message.requestId);
      const finish = pendingTriggers.get(requestId);
      if (finish) {
        const result =
          message.result && typeof message.result === "object"
            ? (message.result as SchedulerTriggerResult)
            : { ok: false, error: "Некорректный ответ хоста." };
        finish(result);
      }
      return;
    }
    if (typeof message.method === "string" && message.id !== undefined) {
      const id = message.id;
      const params =
        message.params && typeof message.params === "object"
          ? (message.params as Record<string, unknown>)
          : {};
      try {
        const result = callService(message.method, params);
        writeLine({ id, result: result === undefined ? null : result });
      } catch (error) {
        writeLine({
          id,
          error: { message: error instanceof Error ? error.message : String(error) },
        });
      }
    }
  });
  rl.on("close", () => {
    service.stop();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    service.stop();
    process.exit(0);
  });
  process.on("SIGINT", () => {
    service.stop();
    process.exit(0);
  });

  service.start();
  writeLine({ event: "ready" });
}

main().catch((error) => {
  process.stderr.write(
    `schedulerBridge failed: ${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exit(1);
});

export type { ScheduledTask };
