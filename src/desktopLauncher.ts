import { spawn } from "child_process";
import { DesktopDeployError, findDesktopLaunchTarget } from "./desktopDeploy";

export interface DesktopLaunchOutcome {
  /** Что запускали: .app / .exe / бинарь. */
  target: string;
}

/** Команда запуска Desktop на каталоге проекта (`--project` разбирает main.rs). */
export function desktopLaunchCommand(
  target: string,
  projectDir: string | null,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform === "darwin" && target.endsWith(".app")) {
    const args = ["-a", target];
    if (projectDir) args.push("--args", "--project", projectDir);
    return { command: "open", args };
  }
  return { command: target, args: projectDir ? ["--project", projectDir] : [] };
}

/** Запускает развёрнутый Harbor Desktop (detached, без ожидания выхода). */
export function launchDesktop(
  installRoot: string,
  projectDir: string | null,
): DesktopLaunchOutcome {
  const target = findDesktopLaunchTarget(installRoot);
  if (!target) {
    throw new DesktopDeployError("Harbor Desktop не найден в каталоге развёртывания.");
  }
  const { command, args } = desktopLaunchCommand(target, projectDir);
  const child = spawn(command, args, {
    detached: true,
    stdio: "ignore",
    cwd: installRoot,
  });
  child.on("error", () => undefined);
  child.unref();
  return { target };
}
