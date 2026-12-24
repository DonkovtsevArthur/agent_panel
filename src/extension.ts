import { describeAgentRuntime } from "./runtime/runtimeInfo";
import * as vscode from "vscode";
import { AgentPanelProvider } from "./agentPanelProvider";
import { VsCodeHarborCore } from "./vscodeHarborCore";
import { generateCommitMessage } from "./commitMessage";
import { startEditorContextTracking } from "./editorContext";
import { startTerminalOutputTracking } from "./terminalContext";
import { registerGitDiffProvider } from "./gitDiff";
import { initMcpManager } from "./mcpBundle";
import { applyFigmaTlsCaFromSettings } from "./mcp/tlsCa";
import {
  applyHarborTlsPolicy,
  setHarborTlsTrustPrompt,
  type HarborTlsTrustRequest,
} from "./tlsPolicy";
import { getConfig } from "./config";
import { resolveUiLanguage } from "./i18n";
import { registerSelectionCodeLens } from "./selectionCodeLens";
import { seedDefaultHarborSkills } from "./harborSkills";
import { seedDefaultHarborPlugins } from "./plugins/seed";
import {
  registerGennadiyRefreshHooks,
  startGennadiyTokenKeepAlive,
} from "./gennadiyAuthLogin";
import { warmUpAgentRuntime } from "./runtimeWarmup";
import { registerHarborLanguageModelProvider } from "./lmProvider";
import { setPluginAuthLoginUrlOpener } from "./plugins/authRuntime";
import {
  deployDesktop,
  desktopPayloadRoot,
  loadDesktopManifest,
} from "./desktopDeploy";
import { launchDesktop } from "./desktopLauncher";
import { openWebDesktop } from "./webDesktop";

export function activate(context: vscode.ExtensionContext): void {
  setPluginAuthLoginUrlOpener((url) => {
    void vscode.env.openExternal(vscode.Uri.parse(url));
  });
  applyFigmaTlsCaFromSettings();
  applyHarborTlsPolicy();
  setHarborTlsTrustPrompt(handleTlsTrustPrompt);
  // Gennadiy Keycloak token (~30 min): settings sync + per-request refresh,
  // plus a background keep-alive of the offline session.
  registerGennadiyRefreshHooks();
  context.subscriptions.push(startGennadiyTokenKeepAlive());
  // Idempotent: copies packaged defaults into ~/.harbor/skills (never overwrites).
  try {
    seedDefaultHarborSkills(context.extensionPath);
  } catch {
    /* ignore seed failures — skills remain optional */
  }
  // Bundled provider plugins (corporate build): seed into ~/.harbor/plugins
  // automatically so providers appear without a manual tarball install.
  try {
    seedDefaultHarborPlugins(context.extensionPath);
  } catch (error) {
    // Keep working with already-installed plugins, but leave a trace: a
    // failed seed also means the bundled provider auth (refresh scripts)
    // did not reach the user's gateway rows.
    console.error("[harbor] bundled plugin seeding failed:", error);
  }
  // Harbor providers/models → VS Code language model picker (chat + agent
  // sessions can use Harbor gateways as BYOK-style models).
  context.subscriptions.push(registerHarborLanguageModelProvider());
  const mcpManager = initMcpManager(context);
  // Pay the one-time startup costs (MCP connects, runtime import/creation)
  // now, while the user is still typing — the first turn of the window stays
  // fast. As early as activation allows: the MCP prewarm is a no-op before
  // `initMcpManager` (it needs `getMcpManager()`), and `onStartupFinished`
  // guarantees this runs before the panel exists, hence before any turn.
  // Fire-and-forget — activation never awaits it.
  warmUpAgentRuntime();

  // Create the HarborCore facade — session persistence, settings, workspace,
  // and turn execution all go through this port abstraction. JetBrains
  // sidecar creates the same surface via startSidecar() + HeadlessPanelHost.
  const harborCore = new VsCodeHarborCore(context, {
    getHistory: () => [],   // wired by provider after construction
    setHistory: () => {},   // wired by provider after construction
  });

  const provider = new AgentPanelProvider(
    context.extensionUri,
    context,
    harborCore
  );

  // Wire the turn runner's history accessors to the provider's live state.
  harborCore.setTurnCallbacks({
    getHistory: () => provider.getHistory(),
    setHistory: (_chatId, history) => provider.setHistory(history),
    getPriorUiMessages: (chatId) => provider.getPriorUiMessages(chatId),
    getLastAgentEditedPaths: (chatId) =>
      provider.getLastAgentEditedPaths(chatId),
  });
  harborCore.setEventHandler((event, params) => {
    provider.handleCoreEvent(event, params);
  });
  // Persistent indicator: Pi is the only agent core (warns when its chunk is missing).
  const runtimeItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  runtimeItem.command = "agentPanel.showRuntime";
  const updateRuntimeItem = (): void => {
    const info = describeAgentRuntime();
    runtimeItem.text = "$(beaker) Harbor: Pi";
    runtimeItem.tooltip = `Harbor Agents: Pi SDK (${info.piChunkBuilt ? "чанк собран" : "чанк НЕ собран"}). Клик — подробности.`;
    runtimeItem.backgroundColor = info.piChunkBuilt
      ? undefined
      : new vscode.ThemeColor("statusBarItem.warningBackground");
    runtimeItem.show();
  };
  updateRuntimeItem();
  context.subscriptions.push(runtimeItem);

  // Кнопка запуска Harbor Desktop — только если VSIX собран с payload Desktop
  // (per-platform vsix из scripts/build-harbor-desktop-vsix.sh).
  const desktopManifest = loadDesktopManifest(context.extensionPath);
  if (desktopManifest) {
    const desktopItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      95
    );
    desktopItem.command = "agentPanel.openDesktop";
    desktopItem.text = "$(device-desktop) Harbor Desktop";
    desktopItem.tooltip = `Harbor Desktop ${desktopManifest.desktopVersion}: развернуть и открыть на текущем проекте`;
    desktopItem.show();
    context.subscriptions.push(desktopItem);
  }

  startEditorContextTracking(context.subscriptions);
  startTerminalOutputTracking(context.subscriptions);
  registerGitDiffProvider(context.subscriptions);
  registerSelectionCodeLens(context.subscriptions);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      AgentPanelProvider.viewType,
      provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true,
        },
      }
    ),
    vscode.commands.registerCommand("agentPanel.open", async () => {
      await vscode.commands.executeCommand("agentPanel.chat.focus");
    }),
    vscode.commands.registerCommand("agentPanel.openSettings", () => {
      provider.openSettingsEditor();
    }),
    vscode.commands.registerCommand("agentPanel.showRuntime", async () => {
      const info = describeAgentRuntime();
      const lines = [
        "Ядро: Pi (@earendil-works/pi-coding-agent)",
        `Провайдеров: ${info.providers}, включённых моделей: ${info.models}`,
        `Pi-чанк: ${info.piChunkBuilt ? "найден" : "НЕ собран (npm run build:pi)"}`,
      ];
      const choice = await vscode.window.showInformationMessage(
        `Harbor Agents — ${lines.join(" · ")}`,
        "Открыть настройки"
      );
      if (choice) {
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          "agentPanel"
        );
      }
    }),
    vscode.commands.registerCommand("agentPanel.gennadiyLogin", async () => {
      const { openGennadiyAuthLogin } = await import("./gennadiyAuthLogin");
      await openGennadiyAuthLogin();
    }),
    vscode.commands.registerCommand("agentPanel.openDesktop", async () => {
      await openHarborDesktop(context);
    }),
    vscode.commands.registerCommand("agentPanel.openDesktopWeb", async () => {
      await openWebDesktop(context);
    }),
    vscode.commands.registerCommand(
      "agentPanel.openCommitMessageSettings",
      () => {
        provider.openSettingsEditor({ section: "commit" });
      }
    ),
    vscode.commands.registerCommand("agentPanel.newChat", () => {
      provider.newChat();
    }),
    vscode.commands.registerCommand("agentPanel.searchChat", () => {
      void provider.openChatSearch();
    }),
    vscode.commands.registerCommand("agentPanel.toggleFullscreen", () => {
      provider.toggleFullscreenChat();
    }),
    vscode.commands.registerCommand("agentPanel.clearChat", () => {
      provider.newChat();
    }),
    vscode.commands.registerCommand("agentPanel.pickAttachments", () =>
      provider.pickAttachmentsFromUi()
    ),
    vscode.commands.registerCommand("agentPanel.addSelectionToChat", () =>
      provider.addSelectionToChat()
    ),
    vscode.commands.registerCommand("agentPanel.addSelectionToNewChat", () =>
      provider.addSelectionToNewChat()
    ),
    vscode.commands.registerCommand(
      "agentPanel.addFileToChat",
      (uri?: vscode.Uri, uris?: vscode.Uri[]) => provider.addFileToChat(uri, uris)
    ),
    vscode.commands.registerCommand(
      "agentPanel.addFileToNewChat",
      (uri?: vscode.Uri, uris?: vscode.Uri[]) =>
        provider.addFileToNewChat(uri, uris)
    ),
    vscode.commands.registerCommand(
      "agentPanel.generateCommitMessage",
      (...args: unknown[]) => generateCommitMessage(args[0])
    ),
    { dispose: () => mcpManager.dispose() },
    { dispose: () => provider.dispose() }
  );

  void mcpManager.refreshSecretFlags().then(() => {
    void mcpManager.tryQuietReconnect();
  });
}

export function deactivate(): void {}

/**
 * Разворачивает и запускает Harbor Desktop из payload расширения
 * (портативный архив: у пользователя не запускается exe-установщик).
 */
async function openHarborDesktop(context: vscode.ExtensionContext): Promise<void> {
  let ru = true;
  try {
    ru = resolveUiLanguage(getConfig().language) === "ru";
  } catch {
    /* default to Russian on config errors */
  }
  const t = (ruText: string, enText: string): string => (ru ? ruText : enText);
  try {
    const manifest = loadDesktopManifest(context.extensionPath);
    if (!manifest) {
      void vscode.window.showWarningMessage(
        t(
          "В этом VSIX нет Harbor Desktop. Установите сборку вашей платформы (…-desktop-win-x64.vsix).",
          "This VSIX has no Harbor Desktop payload. Install the build for your platform (…-desktop-win-x64.vsix)."
        )
      );
      return;
    }
    const projectDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
    const outcome = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Harbor Desktop ${manifest.desktopVersion}`,
        cancellable: false,
      },
      async (progress) => {
        const deployed = await deployDesktop(
          desktopPayloadRoot(context.extensionPath),
          manifest,
          { progress: (message) => progress.report({ message }) }
        );
        const launched = launchDesktop(deployed.installRoot, projectDir);
        return { deployed, launched };
      }
    );
    void vscode.window.showInformationMessage(
      outcome.deployed.alreadyDeployed
        ? t(
            `Harbor Desktop ${outcome.deployed.version} уже развёрнут: ${outcome.deployed.installRoot}`,
            `Harbor Desktop ${outcome.deployed.version} is already deployed: ${outcome.deployed.installRoot}`
          )
        : t(
            `Harbor Desktop ${outcome.deployed.version} развёрнут и запущен: ${outcome.deployed.installRoot}`,
            `Harbor Desktop ${outcome.deployed.version} deployed and launched: ${outcome.deployed.installRoot}`
          )
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Harbor Desktop: ${message}`);
  }
}

/**
 * Trust-on-first-use consent for internal CAs (tlsPolicy): modal with the
 * chain's identities; "Trust" pins the chain per host, strict validation
 * stays on. Declining keeps the original verification error.
 */
async function handleTlsTrustPrompt(
  req: HarborTlsTrustRequest
): Promise<boolean> {
  let ru = true;
  try {
    ru = resolveUiLanguage(getConfig().language) === "ru";
  } catch {
    /* default to Russian on config errors */
  }
  const accept = ru ? "Доверять" : "Trust";
  const title = req.changed
    ? ru
      ? `Сертификат хоста ${req.host} изменился`
      : `Certificate chain for ${req.host} changed`
    : ru
      ? "Обнаружен внутренний сертификат"
      : "Internal certificate detected";
  const rootLabel = req.rootCn || req.issuerCn;
  const detail = req.changed
    ? ru
      ? `${req.host} предъявляет новую цепочку (CA «${req.issuerCn}», корень «${rootLabel}»), которая не совпадает с сохранённой. Обновить доверие для этого хоста?`
      : `${req.host} now presents a different chain (CA "${req.issuerCn}", root "${rootLabel}") than the pinned one. Update trust for this host?`
    : ru
      ? `${req.host} использует сертификат, подписанный внутренним CA «${req.issuerCn}» (корень: ${rootLabel}), который не входит в доверенные Node. Доверять этому CA только для ${req.host}? Цепочка сохранится в ~/.harbor/certs/pinned/, проверка сертификатов останется включённой.`
      : `${req.host} presents a certificate signed by an internal CA "${req.issuerCn}" (root: ${rootLabel}) that Node does not trust. Trust this CA for ${req.host} only? The chain is pinned under ~/.harbor/certs/pinned/; certificate validation stays on.`;
  const answer = await vscode.window.showWarningMessage(title, {
    modal: true,
    detail,
  }, accept);
  return answer === accept;
}
