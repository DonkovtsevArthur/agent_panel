/**
 * Shell action runner for the scheduler (cwd = project folder).
 * Output is capped so `scheduler.json` history stays compact.
 */
import { spawn } from "child_process";
import type { ScheduledTask, SchedulerTriggerResult } from "./types";

const MAX_OUTPUT_CHARS = 8000;

function shellInvocation(command: string): { command: string; args: string[] } {
  if (process.platform === "win32") {
    return {
      command: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", command],
    };
  }
  const shell = process.env.SHELL || "/bin/sh";
  return { command: shell, args: ["-c", command] };
}

export function runShellTask(
  task: ScheduledTask,
  signal: AbortSignal
): Promise<SchedulerTriggerResult> {
  return new Promise((resolve) => {
    if (task.action.type !== "shell") {
      resolve({ ok: false, error: "Задача не является shell-командой." });
      return;
    }
    if (signal.aborted) {
      resolve({ ok: false, error: "Запуск отменён." });
      return;
    }
    let output = "";
    let settled = false;
    const append = (chunk: Buffer | string) => {
      if (output.length >= MAX_OUTPUT_CHARS) return;
      output += chunk.toString();
      if (output.length > MAX_OUTPUT_CHARS) {
        output = output.slice(0, MAX_OUTPUT_CHARS) + "\n…";
      }
    };
    let child;
    try {
      const inv = shellInvocation(task.action.command);
      child = spawn(inv.command, inv.args, {
        cwd: task.projectPath,
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      resolve({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    const finish = (result: SchedulerTriggerResult) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => {
      try {
        child?.kill();
      } catch {
        /* ignore */
      }
      finish({ ok: false, error: "Запуск отменён (таймаут)." });
    };
    signal.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    child.on("error", (error) => {
      finish({ ok: false, error: error.message, output: output.trim() });
    });
    child.on("close", (code) => {
      const trimmed = output.trim();
      const ok = code === 0;
      finish({
        ok,
        summary: ok
          ? "Команда выполнена (код 0)"
          : `Команда завершилась с кодом ${code ?? "?"}`,
        ...(ok ? {} : { error: `Код выхода: ${code ?? "?"}` }),
        ...(trimmed ? { output: trimmed } : {}),
      });
    });
  });
}
