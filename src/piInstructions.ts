/**
 * PI-Desktop-style instruction files: one `APPEND_SYSTEM.md` addendum that
 * feeds the system prompt of either runtime.
 *
 * Discovery mirrors pi-SDK `resource-loader.discoverAppendSystemPromptFile`:
 * `<workspace>/.pi/APPEND_SYSTEM.md` wins for a trusted workspace, otherwise
 * (untrusted, no workspace root, file missing) the agent-dir copy
 * `~/.harbor/pi-agent/APPEND_SYSTEM.md`. Exactly one file — same-named sources
 * are never merged. Entries behave like pi-SDK `resolvePromptInput`: an
 * existing path is read as a file, anything else is inline text.
 *
 * Pure logic on purpose (lazy `vscode` require only in `workspaceIsTrusted`)
 * so `tests/piInstructions.test.js` can load this through the headless stub.
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/** Harbor's pi agent dir — the global instruction / models / settings root. */
export function harborPiAgentDir(homeDir: string = os.homedir()): string {
  return path.join(homeDir, ".harbor", "pi-agent");
}

export interface AppendSystemPromptDiscoveryOptions {
  /** Workspace root (folder of the chat). Empty → only the agent-dir copy applies. */
  workspaceRoot?: string;
  /** Overrides `harborPiAgentDir()` (tests, custom installs). */
  agentDir?: string;
  /**
   * `false` — untrusted workspace: the project `.pi/` copy is ignored.
   * Anything else (including `undefined`, the headless/JetBrains case where no
   * trust API exists) counts as trusted, matching pi-SDK's default.
   */
  isTrusted?: boolean;
  /** Overrides the home dir for `harborPiAgentDir()` (tests). */
  homeDir?: string;
}

function isFile(filePath: string): boolean {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * The single winning instruction file, or `undefined` when none exists.
 * Project copy (trusted only) beats the agent-dir copy; no merging.
 */
export function discoverAppendSystemPromptFile(
  options: AppendSystemPromptDiscoveryOptions = {}
): string | undefined {
  const agentDir = options.agentDir || harborPiAgentDir(options.homeDir);
  const root = String(options.workspaceRoot || "").trim();
  if (root && options.isTrusted !== false) {
    const projectPath = path.join(root, ".pi", "APPEND_SYSTEM.md");
    if (isFile(projectPath)) return projectPath;
  }
  const globalPath = path.join(agentDir, "APPEND_SYSTEM.md");
  return isFile(globalPath) ? globalPath : undefined;
}

/**
 * Effective content of one addendum entry: an existing path is read from disk,
 * anything else stays inline text (pi-SDK `resolvePromptInput` semantics).
 */
export function instructionSourceContent(source: string): string {
  const text = String(source || "");
  if (!text) return "";
  if (isFile(text)) {
    try {
      return fs.readFileSync(text, "utf8");
    } catch {
      return text;
    }
  }
  return text;
}

/**
 * Stable hash of the instruction payload for session fingerprints: a change
 * to any part (instruction file, custom system prompt, mode prompt) must
 * recreate the runtime session, like PI-Desktop's `projectInstructions`.
 */
export function instructionFingerprint(parts: string[]): string {
  const hash = crypto.createHash("sha1");
  for (const part of parts || []) {
    hash.update(instructionSourceContent(String(part || "")), "utf8");
    hash.update("\u0000");
  }
  return hash.digest("hex");
}

/**
 * Workspace trust gate for the project `.pi/` copy. Lazy require so this
 * module still loads under the Node test runner; no trust API (headless hosts,
 * JetBrains sidecar) counts as trusted.
 */
export function workspaceIsTrusted(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vscode = require("vscode") as typeof import("vscode");
    return vscode.workspace?.isTrusted !== false;
  } catch {
    return true;
  }
}
