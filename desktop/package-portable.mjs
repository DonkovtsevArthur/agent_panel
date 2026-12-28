// Портативный архив Harbor Desktop для развёртывания из плагина (без exe-установщика).
//
// Собирает zip из уже собранного приложения:
//   Windows: harbor-desktop.exe + runtime/ (node.exe, harborSidecar.js, pi/)
//   macOS:   Harbor Desktop.app (ditto сохраняет права и симлинки)
//
// Запускать после `npx @tauri-apps/cli@2 build --no-bundle` (Windows) или
// `--debug --bundles app` (macOS), когда desktop/src-tauri/runtime уже
// подготовлен `prepare.mjs` (beforeBuildCommand).
//
// Результат: desktop/build/releases/HarborDesktop-<version>-<platform>.zip

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktop = path.dirname(fileURLToPath(import.meta.url));
const tauri = path.join(desktop, "src-tauri");
const runtime = path.join(tauri, "runtime");
const out = path.join(desktop, "build", "releases");
const config = JSON.parse(readFileSync(path.join(tauri, "tauri.conf.json"), "utf8"));
const version = config.version;
const debug = process.argv.includes("--debug");
const profile = debug ? "debug" : "release";

const platform =
  process.platform === "win32"
    ? `win-${process.arch === "arm64" ? "arm64" : "x64"}`
    : process.platform === "darwin"
      ? `mac-${process.arch === "arm64" ? "arm64" : "x64"}`
      : null;
if (!platform) {
  throw new Error("Портативная сборка поддержана для Windows и macOS.");
}

for (const required of ["harborSidecar.js", "schedulerBridge.js", "pi"]) {
  if (!existsSync(path.join(runtime, required))) {
    throw new Error(`Нет desktop/src-tauri/runtime/${required}: выполните npm run compile и сборку Tauri.`);
  }
}
mkdirSync(out, { recursive: true });

const archive = path.join(out, `HarborDesktop-${version}-${platform}.zip`);
rmSync(archive, { force: true });

if (process.platform === "win32") {
  const exe = path.join(tauri, "target", profile, "harbor-desktop.exe");
  if (!existsSync(exe)) throw new Error(`Нет собранного ${exe}.`);
  const stage = path.join(desktop, "build", `stage-${platform}`);
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  cpSync(exe, path.join(stage, "harbor-desktop.exe"));
  cpSync(runtime, path.join(stage, "runtime"), { recursive: true });
  // bsdtar (tar.exe в Windows 10+) умеет создавать zip ключом -a.
  execFileSync("tar", ["-a", "-cf", archive, "harbor-desktop.exe", "runtime"], {
    cwd: stage,
    stdio: "inherit",
  });
  rmSync(stage, { recursive: true, force: true });
} else {
  const app = path.join(
    tauri,
    "target",
    profile,
    "bundle",
    "macos",
    "Harbor Desktop.app",
  );
  if (!existsSync(app)) throw new Error(`Нет собранного ${app}.`);
  execFileSync(
    "ditto",
    ["-c", "-k", "--sequesterRsrc", "--keepParent", app, archive],
    { stdio: "inherit" },
  );
}

console.log(archive);
