/**
 * Standalone-запуск браузерного Harbor Desktop (JetBrains-плагин и запуск из
 * терминала/screen/фонового процесса):
 *   node desktopServer.js --runtime-dir <dir> --static-dir <dir>
 *        [--data-dir <dir>] [--project <dir>] [--port <n>]
 *        [--pick-folder auto|native|stdio]
 * Печатает в stdout JSON-строку {"url": "http://127.0.0.1:<port>/?token=..."};
 * выбор папки запрашивает строкой {"type":"pickFolder","id":"..."} и ждёт
 * ответа {"type":"pickFolderResult","id":"...","path":"..."|null} на stdin.
 * По умолчанию (`auto`) при stdin-терминале (запуск вручную / из screen) папка
 * выбирается нативным диалогом ОС (macOS: osascript, Windows: FolderBrowserDialog),
 * т.к. ответить на stdio-запрос некому; `native`/`stdio` задают режим явно
 * (нужно для фонового запуска на Windows, где stdin не терминал).
 */
import * as fs from "fs";
import * as readline from "readline";
import { spawn } from "child_process";
import { startDesktopWebServer, defaultDesktopDataDir } from "./server";

function arg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(`--${name}`);
  if (index < 0) return undefined;
  return argv[index + 1];
}

/** Все значения повторяемого флага (`--allow-host a --allow-host b` или через запятую). */
function argList(name: string): string[] {
  const argv = process.argv.slice(2);
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const current = argv[i];
    if (current === `--${name}`) {
      const value = argv[i + 1];
      if (value !== undefined) {
        for (const part of value.split(",")) {
          if (part.trim()) out.push(part.trim());
        }
      }
    } else if (current.startsWith(`--${name}=`)) {
      for (const part of current.slice(`--${name}=`.length).split(",")) {
        if (part.trim()) out.push(part.trim());
      }
    }
  }
  return out;
}

const WINDOWS_FOLDER_SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms | Out-Null",
  "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
  "$d.Description = 'Выберите папку проекта для Harbor Desktop'",
  "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }",
].join("; ");

/** Нативный выбор папки: macOS — Finder (osascript), Windows — FolderBrowserDialog. */
function pickFolderNative(): Promise<string | null> {
  return new Promise((resolve) => {
    let command: string;
    let args: string[];
    if (process.platform === "darwin") {
      command = "osascript";
      args = [
        "-e",
        'POSIX path of (choose folder with prompt "Выберите папку проекта для Harbor Desktop")',
      ];
    } else if (process.platform === "win32") {
      command = "powershell.exe";
      args = ["-NoProfile", "-STA", "-Command", WINDOWS_FOLDER_SCRIPT];
    } else {
      resolve(null);
      return;
    }
    const child = spawn(command, args, { windowsHide: true });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.on("error", () => resolve(null));
    child.on("close", (code) => {
      const raw = out.trim();
      if (code !== 0 || !raw) {
        resolve(null);
        return;
      }
      if (process.platform === "win32") {
        // "C:\" оставляем как есть, остальное без хвостового "\".
        const picked = /^[A-Za-z]:\\?$/.test(raw) ? `${raw[0].toUpperCase()}:\\` : raw.replace(/\\+$/, "");
        resolve(picked || null);
      } else {
        resolve(raw === "/" ? "/" : raw.replace(/\/+$/, "") || null);
      }
    });
  });
}

async function main(): Promise<void> {
  const runtimeDir = arg("runtime-dir");
  const staticDir = arg("static-dir");
  if (!runtimeDir || !staticDir) {
    process.stderr.write(
      "Usage: node desktopServer.js --runtime-dir <dir> --static-dir <dir> [--data-dir <dir>] [--project <dir>] [--port <n>] [--host <addr>] [--tls-cert <file> --tls-key <file>] [--allow-host <name>] [--pick-folder auto|native|stdio]\n",
    );
    process.exitCode = 2;
    return;
  }
  const portArg = arg("port");
  const port = portArg === undefined ? 0 : Number(portArg);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`Некорректный --port: ${String(portArg)}\n`);
    process.exitCode = 2;
    return;
  }
  const pickArg = arg("pick-folder") ?? "auto";
  if (pickArg !== "auto" && pickArg !== "native" && pickArg !== "stdio") {
    process.stderr.write(`Некорректный --pick-folder: ${pickArg}\n`);
    process.exitCode = 2;
    return;
  }

  const pickers = new Map<string, (picked: string | null) => void>();
  let seq = 0;
  const pickFolderStdio = (): Promise<string | null> =>
    new Promise((resolve) => {
      const id = String(++seq);
      pickers.set(id, resolve);
      process.stdout.write(`${JSON.stringify({ type: "pickFolder", id })}\n`);
    });
  const useNativePicker =
    pickArg === "native" || (pickArg === "auto" && Boolean(process.stdin.isTTY));
  if (!useNativePicker) {
    const rl = readline.createInterface({ input: process.stdin });
    rl.on("line", (line) => {
      try {
        const message = JSON.parse(line) as {
          type?: string;
          id?: string;
          path?: string | null;
        };
        if (message.type === "pickFolderResult") {
          const resolve = pickers.get(String(message.id));
          if (resolve) {
            pickers.delete(String(message.id));
            resolve(typeof message.path === "string" ? message.path : null);
          }
        }
      } catch {
        /* ignore malformed input */
      }
    });
  }

  const tlsCertPath = arg("tls-cert");
  const tlsKeyPath = arg("tls-key");
  let tls: { key: Buffer; cert: Buffer } | undefined;
  if (Boolean(tlsCertPath) !== Boolean(tlsKeyPath)) {
    process.stderr.write("Нужно указать оба флага: --tls-cert и --tls-key\n");
    process.exitCode = 2;
    return;
  }
  if (tlsCertPath && tlsKeyPath) {
    try {
      tls = { cert: fs.readFileSync(tlsCertPath), key: fs.readFileSync(tlsKeyPath) };
    } catch (error) {
      process.stderr.write(`Не удалось прочитать TLS-сертификат/ключ: ${(error as Error).message}\n`);
      process.exitCode = 2;
      return;
    }
  }
  const host = arg("host");
  const allowedHosts = argList("allow-host");

  const server = await startDesktopWebServer({
    staticDir,
    runtimeDir,
    dataDir: arg("data-dir") ?? defaultDesktopDataDir(),
    initialProject: arg("project") ?? null,
    pickFolder: useNativePicker ? pickFolderNative : pickFolderStdio,
    port,
    ...(host ? { host } : {}),
    ...(tls ? { tls } : {}),
    ...(allowedHosts.length ? { allowedHosts } : {}),
    log: (line) => process.stderr.write(`${line}\n`),
  });
  process.stdout.write(
    `${JSON.stringify({
      url: server.url,
      port: server.port,
      host: server.host,
      pairUrls: server.pairUrls,
    })}\n`,
  );
  const shutdown = (): void => {
    void server.close().finally(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  process.stderr.write(`Harbor Desktop server failed: ${(error as Error).message}\n`);
  process.exit(1);
});
