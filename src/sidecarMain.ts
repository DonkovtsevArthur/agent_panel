/**
 * JetBrains Node sidecar entry.
 * Installs vscode headless stub, starts HeadlessPanelHost + JSON-RPC stdio.
 */

// Node < 20 does not expose the File global. Vendored dependencies (Zod
// validators) use bare `instanceof File` in several places — these throw
// ReferenceError when File is undefined. Polyfill minimally so instanceof
// returns false.
if (typeof globalThis.File === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  (globalThis as Record<string, unknown>).File = class File extends Blob {
    name: string;
    lastModified: number;
    constructor(
      parts: BlobPart[],
      name: string,
      options?: FilePropertyBag,
    ) {
      super(parts, options);
      this.name = name;
      this.lastModified = options?.lastModified ?? Date.now();
    }
  };
}

import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import { startSidecar } from "../packages/harbor-core/src/sidecar";
import {
  createFileSessionStore,
  defaultIdeaHarborSessionPath,
  migrateLegacySessionFile,
  sharedSessionPath,
} from "../packages/harbor-core/src/sessionFileStore";
import {
  createMemorySecrets,
  createMemorySettings,
  type HarborHostPorts,
} from "../packages/harbor-core/src/ports";
import {
  HeadlessPanelHost,
  defaultHarborPaths,
} from "./headlessPanelHost";
import { HarborHeadless } from "./vscodeHeadlessStub";
import { applyHarborTlsPolicy } from "./tlsPolicy";
import { initMcpManager } from "./mcpBundle";
import { warmUpAgentRuntime } from "./runtimeWarmup";
import { composeCommitMessageText } from "./commitMessage";
import type * as vscode from "vscode";
import {
  setToolApprovalHook,
  waitForToolApprovalResult,
} from "./toolApproval";
import {
  ASK_QUESTION_TIMEOUT_MS,
  setAskQuestionHook,
  waitForAskQuestionAnswer,
} from "./askQuestionTool";
import { setPluginAuthLoginUrlOpener } from "./plugins/authRuntime";
import { importSharedMcpServers } from "./mcp/sharedImport";
import { seedDefaultHarborSkills } from "./harborSkills";
import { seedDefaultHarborPlugins } from "./plugins/seed";
import { provisionPluginSettingsFile } from "./plugins/provision";
import {
  createHostRpcCodeNavBackend,
  resolveIdeResponse,
  setCodeNavHostBackend,
  type IdeResponse,
} from "./codeNav";
import { ensureBrowserProxy } from "./browserProxy";

function writeNotification(method: string, params: unknown): void {
  process.stdout.write(
    `${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`
  );
}

function readSettingsFile(settingsPath: string): Record<string, unknown> {
  try {
    const raw = fs.readFileSync(settingsPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* missing / invalid — empty settings */
  }
  return {};
}

function rejectUnauthorizedFromSettings(settings: Record<string, unknown>): boolean {
  if (typeof settings.rejectUnauthorized === "boolean") {
    return settings.rejectUnauthorized;
  }
  const ap = settings.agentPanel;
  if (ap && typeof ap === "object" && !Array.isArray(ap)) {
    const v = (ap as Record<string, unknown>).rejectUnauthorized;
    if (typeof v === "boolean") {
      return v;
    }
  }
  return true;
}

async function handleCommitMessage(
  workspaceRoot: string,
  settingsPath: string,
  params: { paths?: unknown; cwd?: unknown; diff?: unknown }
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const fresh = readSettingsFile(settingsPath);
  HarborHeadless.install({
    workspaceRoot,
    settings: fresh,
    settingsPath,
    storageDir: path.dirname(settingsPath),
  });
  applyHarborTlsPolicy(rejectUnauthorizedFromSettings(fresh));

  const cwd =
    typeof params.cwd === "string" && params.cwd.trim()
      ? params.cwd.trim()
      : workspaceRoot;
  const paths = Array.isArray(params.paths)
    ? params.paths.map((p) => String(p || "").trim()).filter(Boolean)
    : [];
  const ideDiffRaw =
    typeof params.diff === "string" ? String(params.diff).trim() : "";
  const ideDiff =
    ideDiffRaw.length > 90_000
      ? `${ideDiffRaw.slice(0, 90_000)}\n\n[diff truncated]`
      : ideDiffRaw;
  const collected = ideDiff
    ? ({ diff: ideDiff, source: "unstaged" } as const)
    : undefined;

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 55_000);
  try {
    // Prefer IDE-provided diff (Rider Change content); else git collectCommitDiff.
    const message = await composeCommitMessageText(
      cwd,
      collected,
      abort.signal,
      paths
    );
    if (!String(message || "").trim()) {
      return {
        ok: false,
        error: "No changes to commit (empty diff).",
        message: "",
      };
    }
    return { ok: true, message };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (abort.signal.aborted || /aborted/i.test(text)) {
      return {
        ok: false,
        error: "Commit message generation timed out (55s).",
        message: "",
      };
    }
    return { ok: false, error: text, message: "" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Abort-family rejections are expected cancel noise, not fatal faults.
 * When a user stops a turn, in-flight provider streams
 * reject on floating promises after the run has settled (AbortError /
 * ABORT_ERR / AgentRuntimeAbortError). Node would kill the sidecar process,
 * wedging the panel until an IDE restart — VS Code's extension host
 * survives these, the bare sidecar must too.
 */
function installUnhandledRejectionGuard(): void {
  process.on("unhandledRejection", (reason: unknown) => {
    const err = reason instanceof Error ? reason : undefined;
    const abortFamily =
      err?.name === "AbortError" ||
      err?.name === "AgentRuntimeAbortError" ||
      (err as { code?: unknown } | undefined)?.code === "ABORT_ERR";
    const label = err ? `${err.name}: ${err.message}` : String(reason);
    process.stderr.write(
      `[harbor-sidecar] unhandled rejection${
        abortFamily ? " (abort noise)" : ""
      }: ${label}\n`
    );
  });
}

function main(): void {
  installUnhandledRejectionGuard();
  const workspaceRoot = process.env.HARBOR_WORKSPACE || process.cwd();
  const paths = defaultHarborPaths(workspaceRoot);
  // Единый для всех версий файл сессии проекта; HARBOR_SESSION_PATH остаётся
  // явным переопределением (его передают Desktop/веб-сервер/CLI).
  const sessionPath =
    process.env.HARBOR_SESSION_PATH || sharedSessionPath(workspaceRoot);
  if (!process.env.HARBOR_SESSION_PATH) {
    migrateLegacySessionFile(
      defaultIdeaHarborSessionPath(workspaceRoot),
      sessionPath
    );
  }
  const settingsPath =
    process.env.HARBOR_SETTINGS_PATH || paths.settingsPath;
  // Desktop / веб-версия keeps its own settings file: pull MCP servers (and
  // their secret env) once from the shared ~/.harbor store. No-op when the
  // sidecar already uses the shared file (JetBrains).
  try {
    importSharedMcpServers(settingsPath);
  } catch {
    /* best-effort migration — host still runs with existing settings */
  }
  let settings = readSettingsFile(settingsPath);

  // Same defaults as VS Code activate — package lives next to harborSidecar.js.
  try {
    seedDefaultHarborSkills(path.dirname(__filename));
  } catch {
    /* ignore */
  }
  try {
    seedDefaultHarborPlugins(path.dirname(__filename));
  } catch {
    /* ignore */
  }
  try {
    if (provisionPluginSettingsFile(settingsPath, workspaceRoot)) {
      settings = readSettingsFile(settingsPath);
    }
  } catch {
    /* ignore provisioning errors — host still runs with existing settings */
  }

  HarborHeadless.install({
    workspaceRoot,
    settings,
    settingsPath,
    storageDir: path.dirname(settingsPath),
  });
  HarborHeadless.setOpenExternalHook(async (url) => {
    writeNotification("host.openExternal", { url });
  });
  setPluginAuthLoginUrlOpener((url) => {
    writeNotification("host.openExternal", { url });
  });
  setToolApprovalHook(async (request) => {
    const requestId = `appr-${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    writeNotification("host.requestToolApproval", {
      requestId,
      toolName: request.toolName,
      preview: request.preview || "",
    });
    return waitForToolApprovalResult(requestId);
  });
  // `ask_question` renders as an interactive card inside the webview.
  const pendingAskQuestions = new Map<string, Record<string, unknown>>();
  const scheduledRuns = new Map<string, { aborted: boolean; chatId: string }>();
  // code_nav / rename_symbol: ask the Kotlin host (PSI) instead of the
  // headless vscode stub, whose executeCommand is a no-op. Host answers with
  // the `ide.response` method (see HarborCodeNav.kt).
  setCodeNavHostBackend(createHostRpcCodeNavBackend(writeNotification));
  // Before undici touches the network — honor Advanced → Validate TLS.
  applyHarborTlsPolicy(rejectUnauthorizedFromSettings(settings));

  const mcp = initMcpManager(
    HarborHeadless.getExtensionContext() as unknown as vscode.ExtensionContext
  );
  void mcp.refreshSecretFlags().then(() => {
    void mcp.tryQuietReconnect();
  });
  // One-time startup costs (MCP connects, runtime import) while the user
  // types — same warm-up the VS Code activation does.
  warmUpAgentRuntime();

  const ports: HarborHostPorts = {
    secrets: createMemorySecrets(),
    settings: createMemorySettings(),
    workspace: { cwd: () => workspaceRoot },
    session: createFileSessionStore(sessionPath),
  };

  const panel = new HeadlessPanelHost({
    workspaceRoot,
    sessionPath,
    settingsPath,
    emit: (message) => {
      writeNotification("hostToWebview", message);
      if (message.type === "review" && Array.isArray(message.edits)) {
        const filePaths = (message.edits as Array<{ path?: string }>)
          .map((e) => e.path)
          .filter((p): p is string => !!p);
        if (filePaths.length) {
          writeNotification("vfs.refresh", { paths: filePaths });
          writeNotification("turn.review", {
            paths: filePaths,
            edits: message.edits,
          });
        }
      }
    },
    onVfsRefresh: (filePaths) => {
      writeNotification("vfs.refresh", { paths: filePaths });
    },
    onPanelReady: () => {
      for (const payload of pendingAskQuestions.values()) {
        writeNotification("hostToWebview", payload);
      }
    },
  });

  // `ask_question` card + yellow "waiting for answer" status in the chat list.
  setAskQuestionHook(async (request) => {
    const requestId = `ask-${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const chatId = String(request.chatId || "");
    const payload = {
      type: "askQuestion",
      requestId,
      ...(chatId ? { chatId } : {}),
      question: request.question,
      options: request.options,
    };
    pendingAskQuestions.set(requestId, payload);
    panel.markAskQuestionPending(chatId, true);
    writeNotification("hostToWebview", payload);
    try {
      return await waitForAskQuestionAnswer(
        requestId,
        ASK_QUESTION_TIMEOUT_MS,
        chatId
      );
    } finally {
      pendingAskQuestions.delete(requestId);
      panel.markAskQuestionPending(chatId, false);
    }
  });

  const core = startSidecar({
    ports,
    workspaceRoot,
    // Disable default stdout event handler — we write notifications ourselves
    // for panel messages. Re-enable by wrapping:
  });

  // Replace default event handler: still forward any core events
  core.setEventHandler((event, params) => {
    writeNotification(event, params);
  });

  const original = core.handleMethod.bind(core);
  core.handleMethod = async (method, params) => {
    if (method === "webview.reveal") {
      return panel.revealPanel();
    }
    if (method === "webview.handle") {
      return panel.handleWebviewMessage(
        params as { type: string; [key: string]: unknown }
      );
    }
    if (method === "browser.proxy") {
      const p = (params || {}) as { url?: unknown };
      return ensureBrowserProxy(String(p.url || ""));
    }
    if (method === "turn.start") {
      const p = (params || {}) as {
        text?: string;
        model?: string;
        agentMode?: string;
        reasoningEffort?: string;
        attachments?: unknown;
      };
      return panel.handleWebviewMessage({
        type: "send",
        text: p.text,
        model: p.model,
        agentMode: p.agentMode,
        reasoningEffort: p.reasoningEffort,
        attachments: p.attachments,
      });
    }
    if (method === "ide.response") {
      return resolveIdeResponse((params || {}) as IdeResponse);
    }
    if (method === "turn.abort") {
      const p = (params || {}) as { chatId?: unknown };
      return panel.handleWebviewMessage({
        type: "stop",
        ...(p.chatId ? { chatId: String(p.chatId) } : {}),
      });
    }
    if (method === "scheduler.turn") {
      const p = (params || {}) as {
        taskId?: unknown;
        taskName?: unknown;
        text?: unknown;
        model?: unknown;
        agentMode?: unknown;
        reasoningEffort?: unknown;
        chatId?: unknown;
        newChat?: unknown;
        hideUser?: unknown;
      };
      const taskId = String(p.taskId || "");
      const row = taskId ? { aborted: false, chatId: "" } : undefined;
      if (taskId && row) scheduledRuns.set(taskId, row);
      try {
        return await panel.runScheduledTurn(
          {
            text: p.text,
            model: p.model,
            agentMode: p.agentMode,
            reasoningEffort: p.reasoningEffort,
            chatId: p.chatId,
            newChat: p.newChat,
            taskName: p.taskName,
            hideUser: p.hideUser,
          },
          (chatId) => {
            const current = scheduledRuns.get(taskId);
            if (current) current.chatId = chatId;
            if (current?.aborted) {
              void panel.handleWebviewMessage({ type: "stop", chatId });
            }
          }
        );
      } finally {
        if (taskId) scheduledRuns.delete(taskId);
      }
    }
    if (method === "scheduler.abort") {
      const p = (params || {}) as { taskId?: unknown };
      const taskId = String(p.taskId || "");
      const current = scheduledRuns.get(taskId);
      if (current) {
        current.aborted = true;
        if (current.chatId) {
          await panel.handleWebviewMessage({ type: "stop", chatId: current.chatId });
        }
      }
      return { ok: true };
    }
    if (method === "commit.message") {
      return handleCommitMessage(
        workspaceRoot,
        settingsPath,
        (params || {}) as { paths?: unknown; cwd?: unknown }
      );
    }
    return original(method, params);
  };

  process.stderr.write(
    `[harbor-sidecar] ready workspace=${workspaceRoot} ` +
      `session=${path.basename(sessionPath)}\n`
  );
}

main();
