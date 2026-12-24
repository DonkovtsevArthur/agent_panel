import * as path from "path";
import * as vscode from "vscode";
import { startDesktopWebServer, type DesktopWebServer } from "./desktopHost/server";

let server: DesktopWebServer | null = null;

/**
 * Открывает Harbor Desktop в системном браузере (тот же UI и функции, что у
 * Tauri-приложения, но без запуска exe — для корп ноутов с блокировкой exe).
 * Сервер и sidecar работают внутри extension host (подписанный Code.exe).
 */
export async function openWebDesktop(context: vscode.ExtensionContext): Promise<void> {
  try {
    if (server) {
      await vscode.env.openExternal(vscode.Uri.parse(server.url));
      return;
    }
    const staticDir = path.join(context.extensionPath, "desktop", "dist");
    const runtimeDir = path.join(context.extensionPath, "out");
    const projectDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
    server = await startDesktopWebServer({
      staticDir,
      runtimeDir,
      initialProject: projectDir,
      pickFolder: async () => {
        const picked = await vscode.window.showOpenDialog({
          canSelectFiles: false,
          canSelectFolders: true,
          canSelectMany: false,
          openLabel: "Открыть в Harbor Desktop",
          title: "Выберите папку проекта",
        });
        return picked?.[0]?.fsPath ?? null;
      },
      log: (line) => console.log(`[harbor-desktop-web] ${line}`),
    });
    context.subscriptions.push({
      dispose: () => {
        const current = server;
        server = null;
        void current?.close();
      },
    });
    await vscode.env.openExternal(vscode.Uri.parse(server.url));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Harbor Desktop (браузер): ${message}`);
  }
}
