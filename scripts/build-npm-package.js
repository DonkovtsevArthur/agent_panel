#!/usr/bin/env node
/**
 * Сборка npm-пакета Harbor Agents (`harbor-agents`, бинарь `harbor`):
 * веб-версия Harbor Desktop (локальный сервер 127.0.0.1) + запуск
 * установленного Desktop из терминала.
 *
 * Собирает аддитивный payload в harbor-cli/dist:
 *   dist/desktopServer.js        — бандл локального сервера (out/desktopServer.js)
 *   dist/runtime/                — harborSidecar.js, pi/ (без .map), bundled-skills
 *   dist/static/                 — UI Desktop (desktop/dist)
 * затем синхронизирует версию с корневым package.json и пакует:
 *   desktop/build/releases/harbor-agents-<version>.tgz
 *
 * Требуется предварительный `npm run compile`. Запуск:
 *   npm run pack:cli
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const pkgDir = path.join(root, "harbor-cli");
const distDir = path.join(pkgDir, "dist");
const releaseDir = path.join(root, "desktop", "build", "releases");

function fail(message) {
  console.error(`build-npm-package: ${message}`);
  process.exit(1);
}

function copyDirFiltered(from, to, filter) {
  fs.cpSync(from, to, { recursive: true, filter: (src) => filter(path.relative(from, src)) });
}

function sha256File(file) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(file));
  return hash.digest("hex");
}

const required = {
  "out/desktopServer.js": path.join(root, "out", "desktopServer.js"),
  "out/harborSidecar.js": path.join(root, "out", "harborSidecar.js"),
  "out/pi/pi.mjs": path.join(root, "out", "pi", "pi.mjs"),
  "desktop/dist/index.html": path.join(root, "desktop", "dist", "index.html"),
};
const missing = Object.entries(required).filter(([, file]) => !fs.existsSync(file));
if (missing.length > 0) {
  fail(
    `нет собранных файлов (${missing.map(([name]) => name).join(", ")}). ` +
      "Сначала выполните `npm run compile` в корне репозитория.",
  );
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const cliPkgFile = path.join(pkgDir, "package.json");
const cliPkg = JSON.parse(fs.readFileSync(cliPkgFile, "utf8"));
if (cliPkg.version !== rootPkg.version) {
  cliPkg.version = rootPkg.version;
  fs.writeFileSync(cliPkgFile, `${JSON.stringify(cliPkg, null, 2)}\n`);
}

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

fs.copyFileSync(required["out/desktopServer.js"], path.join(distDir, "desktopServer.js"));

const runtimeDir = path.join(distDir, "runtime");
fs.mkdirSync(runtimeDir, { recursive: true });
fs.copyFileSync(required["out/harborSidecar.js"], path.join(runtimeDir, "harborSidecar.js"));
copyDirFiltered(path.join(root, "out", "pi"), path.join(runtimeDir, "pi"), (rel) => !rel.endsWith(".map"));
const bundledSkills = path.join(root, "out", "bundled-skills");
if (fs.existsSync(bundledSkills)) {
  fs.cpSync(bundledSkills, path.join(runtimeDir, "bundled-skills"), { recursive: true });
}

fs.cpSync(path.join(root, "desktop", "dist"), path.join(distDir, "static"), { recursive: true });

// bin должен быть исполняемым и в распакованном виде (npm выставит права и сам).
const binFile = path.join(pkgDir, "bin", "harbor.js");
fs.chmodSync(binFile, 0o755);

fs.mkdirSync(releaseDir, { recursive: true });
const packed = execFileSync("npm", ["pack", "--pack-destination", releaseDir], {
  cwd: pkgDir,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
})
  .trim()
  .split(/\r?\n/)
  .pop();
const tgz = path.join(releaseDir, path.basename(packed));
if (!fs.existsSync(tgz)) fail(`npm pack не создал архив: ${packed}`);

console.log(`==> Готово: ${tgz}  ${fs.statSync(tgz).size} байт  sha256=${sha256File(tgz)}`);
console.log(`    установка: npm i -g "${tgz}"`);
console.log("    запуск:    harbor [папка] [--open]  |  harbor desktop [папка]");
