import * as vscode from 'vscode';
import { deploy } from './deployService';
import { initL10n, m } from './l10n';
import { launch } from './launcher';
import { currentPlatform, loadManifest, matchesCurrentPlatform, payloadRoot } from './payloadManifest';
const COMMAND_ID = 'opencodeDeploy.open';

export function activate(context: vscode.ExtensionContext): void {
  initL10n(vscode.env.language);

  // Статусная строка (фаза 5): кнопка запуска рядом с остальными индикаторами.
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.text = '$(rocket) OpenCode';
  status.tooltip = m('statusbar.tooltip');
  status.command = COMMAND_ID;
  status.show();

  context.subscriptions.push(status);
  context.subscriptions.push(vscode.commands.registerCommand(COMMAND_ID, () => runOpen(context)));
}

export function deactivate(): void {
  // ресурсы отпускаются через context.subscriptions
}

async function runOpen(context: vscode.ExtensionContext): Promise<void> {
  const extensionPath = context.extensionPath;
  try {
    const manifest = loadManifest(extensionPath);
    if (!manifest) {
      void vscode.window.showWarningMessage(m('action.notify.noPayload'));
      return;
    }
    if (!matchesCurrentPlatform(manifest)) {
      void vscode.window.showErrorMessage(
        m('action.notify.wrongPlatform', manifest.platform, currentPlatform()),
      );
      return;
    }

    const root = payloadRoot(extensionPath);
    const projectDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;

    const result = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: m('action.task.title', manifest.opencodeVersion),
        cancellable: false,
      },
      async (progress) => {
        const report = (message: string) => progress.report({ message });
        const d = await deploy(root, manifest, { progress: report });
        const o = await launch(d.installRoot, projectDir, report);
        return { d, o };
      },
    );

    const { d, o } = result;
    const lines: string[] = [
      m(d.alreadyDeployed ? 'action.notify.alreadyDeployed' : 'action.notify.deployed', d.version, d.installRoot),
    ];
    if (o.serverUrl) lines.push(m('action.notify.server', o.serverUrl));
    if (o.locationRegistered) lines.push(m('action.notify.locationBound'));
    if (o.usedBrowserFallback) lines.push(m('action.notify.browserFallback'));
    for (const note of o.notes) lines.push(`— ${note}`);
    if (o.authMissing) lines.push(m('action.notify.authMissing'));

    const body = lines.join('\n');
    if (o.notes.length > 0 || o.authMissing) {
      void vscode.window.showWarningMessage(body);
    } else {
      void vscode.window.showInformationMessage(body);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    void vscode.window.showErrorMessage(m('action.notify.error', message));
  }
}
