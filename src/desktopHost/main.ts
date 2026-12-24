/**
 * Standalone-запуск браузерного Harbor Desktop (JetBrains-плагин):
 *   node desktopServer.js --runtime-dir <dir> --static-dir <dir>
 *        [--data-dir <dir>] [--project <dir>]
 * Печатает в stdout JSON-строку {"url": "http://127.0.0.1:<port>/?token=..."};
 * выбор папки запрашивает строкой {"type":"pickFolder","id":"..."} и ждёт
 * ответа {"type":"pickFolderResult","id":"...","path":"..."|null} на stdin.
 */
import * as readline from "readline";
import { startDesktopWebServer, defaultDesktopDataDir } from "./server";

function arg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(`--${name}`);
  if (index < 0) return undefined;
  return argv[index + 1];
}

async function main(): Promise<void> {
  const runtimeDir = arg("runtime-dir");
  const staticDir = arg("static-dir");
  if (!runtimeDir || !staticDir) {
    process.stderr.write(
      "Usage: node desktopServer.js --runtime-dir <dir> --static-dir <dir> [--data-dir <dir>] [--project <dir>]\n",
    );
    process.exitCode = 2;
    return;
  }
  const pickers = new Map<string, (picked: string | null) => void>();
  let seq = 0;
  const pickFolder = (): Promise<string | null> =>
    new Promise((resolve) => {
      const id = String(++seq);
      pickers.set(id, resolve);
      process.stdout.write(`${JSON.stringify({ type: "pickFolder", id })}\n`);
    });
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

  const server = await startDesktopWebServer({
    staticDir,
    runtimeDir,
    dataDir: arg("data-dir") ?? defaultDesktopDataDir(),
    initialProject: arg("project") ?? null,
    pickFolder,
    log: (line) => process.stderr.write(`${line}\n`),
  });
  process.stdout.write(`${JSON.stringify({ url: server.url, port: server.port })}\n`);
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
