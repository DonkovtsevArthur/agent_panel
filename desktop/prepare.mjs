import { execFileSync } from "node:child_process";
import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";


const desktop = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(desktop);
const out = path.join(root, "out");
const media = path.join(root, "media");
const dist = path.join(desktop, "dist");
const runtime = path.join(desktop, "src-tauri", "runtime");
// На Windows Node.js запускается как node.exe (main.rs ищет то же имя).
const nodeBinary = process.platform === "win32" ? "node.exe" : "node";
// --web-only: собрать только статику desktop/dist (для плагина/браузерного режима),
// без копирования runtime и Node-бинарника.
const webOnly = process.argv.includes("--web-only");
const [major, minor] = process.versions.node.split(".").map(Number);

if (!webOnly && (major < 22 || (major === 22 && minor < 19))) {
  throw new Error("Harbor Desktop requires Node.js 22.19 or later.");
}

await Promise.all([
  mkdir(dist, { recursive: true }),
  ...(webOnly ? [] : [mkdir(runtime, { recursive: true })]),
]);
const shell = await readFile(path.join(media, "panel.shell.html"), "utf8");
const index = await readFile(path.join(desktop, "ui", "index.html"), "utf8");
execFileSync(process.execPath, [
  path.join(root, "scripts", "build-panel-esbuild.js"),
  "--out",
  path.join(dist, "panel.js"),
], { stdio: "inherit" });

// Оболочка desktop — TypeScript: типы (esbuild их не проверяет) и бандл
// одним IIFE-скриптом вместо копирования desktop.js.
execFileSync(process.execPath, [
  path.join(root, "node_modules", "typescript", "lib", "tsc.js"),
  "--noEmit",
  "-p",
  path.join(desktop, "tsconfig.json"),
], { stdio: "inherit" });
buildSync({
  entryPoints: [path.join(desktop, "ui", "desktop.ts")],
  outfile: path.join(dist, "desktop.js"),
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: false,
  keepNames: true,
});
buildSync({
  entryPoints: [path.join(root, "node_modules", "@xterm", "xterm", "css", "xterm.css")],
  outfile: path.join(dist, "xterm.css"),
  minify: true,
});

try {
  await Promise.all([
    writeFile(path.join(dist, "index.html"), index.replace("<!-- PANEL -->", () => shell)),
    copyFile(path.join(desktop, "ui", "desktop.css"), path.join(dist, "desktop.css")),
    ...["panel.css", "marked.js"].map((file) => copyFile(path.join(media, file), path.join(dist, file))),
    cp(path.join(media, "fonts"), path.join(dist, "fonts"), { recursive: true }),
    ...(webOnly
      ? []
      : [
          copyFile(path.join(out, "harborSidecar.js"), path.join(runtime, "harborSidecar.js")),
          copyFile(path.join(out, "schedulerBridge.js"), path.join(runtime, "schedulerBridge.js")),
          cp(path.join(out, "pi"), path.join(runtime, "pi"), { recursive: true, filter: (file) => !file.endsWith(".map") }),
          copyFile(process.execPath, path.join(runtime, nodeBinary)),
        ]),
  ]);
} catch (error) {
  if (error.code === "ENOENT") {
    throw new Error("Run npm run compile from the repository root before preparing Harbor Desktop.", { cause: error });
  }
  throw error;
}
