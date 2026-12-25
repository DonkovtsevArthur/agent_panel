#!/usr/bin/env node
/**
 * Кросс-платформенная обёртка запуска браузерного Harbor Desktop:
 *   macOS/Linux — bash scripts/start-desktop-web.sh (screen);
 *   Windows     — PowerShell scripts/start-desktop-web.ps1 (скрытый фоновый процесс).
 */
"use strict";

const { spawnSync } = require("child_process");
const path = require("path");

const args = process.argv.slice(2);
const scriptDir = __dirname;
const result =
  process.platform === "win32"
    ? spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          path.join(scriptDir, "start-desktop-web.ps1"),
          ...args,
        ],
        { stdio: "inherit" },
      )
    : spawnSync("bash", [path.join(scriptDir, "start-desktop-web.sh"), ...args], {
        stdio: "inherit",
      });

if (result.error) {
  console.error(`Не удалось запустить сервер: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
