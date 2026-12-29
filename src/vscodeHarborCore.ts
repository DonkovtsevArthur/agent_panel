/**
 * VS Code in-process HarborCore facade.
 *
 * Wraps VsCodeHostPorts into a single object that agentPanelProvider.ts can
 * use for session management and settings / workspace access, without
 * importing from packages/harbor-core/ (which is outside tsconfig rootDir).
 *
 * This is the VS Code equivalent of the JetBrains sidecar's
 * `startSidecar()` port surface, but in-process.
 */
import * as vscode from "vscode";
import {
  createVsCodeHostPorts,
  type HarborHostPorts,
  type SessionPersistencePort,
} from "./vscodeHostPorts";

// ─── Facade ─────────────────────────────────────────────────────────────────

export class VsCodeHarborCore {
  readonly ports: HarborHostPorts;

  constructor(context: vscode.ExtensionContext) {
    this.ports = createVsCodeHostPorts(context);
  }

  // ─── Session persistence ────────────────────────────────────────────────

  /** Load the persisted store from workspaceState. */
  async loadSession(): Promise<unknown | undefined> {
    return this.ports.session.load();
  }

  /** Save the store to workspaceState. */
  async saveSession(store: unknown): Promise<void> {
    return this.ports.session.save(store);
  }

  // ─── Workspace helpers ──────────────────────────────────────────────────

  /** Current workspace root directory. */
  cwd(): string {
    return this.ports.workspace.cwd();
  }

  // ─── Settings helpers ───────────────────────────────────────────────────

  /** Read a setting from agentPanel.* configuration. */
  getSetting<T = unknown>(key: string): T | undefined {
    return this.ports.settings.get<T>(key);
  }

  /** Write a setting to agentPanel.* configuration (global scope). */
  async setSetting(key: string, value: unknown): Promise<void> {
    return this.ports.settings.set(key, value);
  }

  // ─── Disposal ───────────────────────────────────────────────────────────

  dispose(): void {}
}
