/**
 * File-based permission rules (feature F4).
 *
 * Schema v1: `{"version":1, "rules":[{"action":"allow"|"deny", "tool":"<string>|*", "match"?: "<glob>"}]}`.
 * Rules live in `<workspace>/.harbor/permissions.json` (workspace) and
 * `~/.harbor/permissions.json` (global). Unlike the Pi Desktop reference,
 * rules from BOTH files are merged — a deny rule from either file beats an
 * allow rule from the other (see `evaluateRules`).
 *
 * Pure logic: imports only from `node:*`; `vscode` is lazy-required inside
 * `decidePermissionRule` (default `cwd` only), never at the top level.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { hasTurnWorkspaceOverride, resolveWorkspaceRoot } from "./workspaceRoot";

export const PERMISSION_RULES_VERSION = 1;
export const ANY_TOOL = "*";
export const WORKSPACE_RULES_DIR = ".harbor";
export const RULES_FILE_NAME = "permissions.json";

export type PermissionRuleAction = "allow" | "deny";

export interface PermissionRule {
  action: PermissionRuleAction;
  tool: string;
  match?: string;
}

export interface PermissionRulesFile {
  version: typeof PERMISSION_RULES_VERSION;
  rules: PermissionRule[];
}

export type RuleDecision =
  | { decision: "allow" | "deny"; rule: PermissionRule }
  | { decision: "default" };

export interface EffectiveRules {
  rules: PermissionRule[];
  source: "workspace" | "global" | "none";
  error?: string;
}

export type ToolCallDecision =
  | { action: "deny"; reason: string }
  | { action: "allow" }
  | { action: "prompt" };

export type PrimaryInputKind = "command" | "path" | "json";

export interface PrimaryInput {
  value: string;
  kind: PrimaryInputKind;
}

const FILE_KEYS = new Set(["version", "rules"]);
const RULE_KEYS = new Set(["action", "tool", "match"]);
const RULE_ACTIONS = new Set<PermissionRuleAction>(["allow", "deny"]);

/**
 * Validate untrusted JSON into a PermissionRulesFile. Throws on any problem:
 * non-object, unknown top-level or rule keys, `version !== 1`, non-array
 * `rules`, bad `action`, empty/non-string `tool`, non-string `match`.
 */
export function validatePermissionRulesFile(data: unknown): PermissionRulesFile {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("permission rules must be a JSON object");
  }
  const file = data as Record<string, unknown>;
  for (const key of Object.keys(file)) {
    if (!FILE_KEYS.has(key)) {
      throw new Error(`unknown key "${key}" in permission rules file`);
    }
  }
  if (file.version !== PERMISSION_RULES_VERSION) {
    throw new Error(
      `unsupported permission rules version (expected ${PERMISSION_RULES_VERSION})`
    );
  }
  if (!Array.isArray(file.rules)) {
    throw new Error('"rules" must be an array');
  }
  const rules: PermissionRule[] = file.rules.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`rule ${index + 1} must be an object`);
    }
    const rule = entry as Record<string, unknown>;
    for (const key of Object.keys(rule)) {
      if (!RULE_KEYS.has(key)) {
        throw new Error(`unknown key "${key}" in rule ${index + 1}`);
      }
    }
    if (
      typeof rule.action !== "string" ||
      !RULE_ACTIONS.has(rule.action as PermissionRuleAction)
    ) {
      throw new Error(`rule ${index + 1}: action must be "allow" or "deny"`);
    }
    if (typeof rule.tool !== "string" || rule.tool.length === 0) {
      throw new Error(`rule ${index + 1}: tool must be a non-empty string`);
    }
    if (rule.match !== undefined && typeof rule.match !== "string") {
      throw new Error(`rule ${index + 1}: match must be a string`);
    }
    const validated: PermissionRule = {
      action: rule.action as PermissionRuleAction,
      tool: rule.tool,
    };
    if (rule.match !== undefined) validated.match = rule.match;
    return validated;
  });
  return { version: PERMISSION_RULES_VERSION, rules };
}

const REGEXP_META = /[.*+?^${}()|[\]\\]/g;

function escapeRegExp(text: string): string {
  return text.replace(REGEXP_META, "\\$&");
}

/**
 * Compile a permission glob to an anchored `^...$` RegExp. `*` and `**` both
 * match any sequence (the `s` flag makes `.` span newlines, so globs can match
 * multi-line bash commands); `?` matches exactly one character; every other
 * character (including regex metacharacters) is literal.
 */
export function globToRegExp(pattern: string, caseInsensitive: boolean): RegExp {
  let body = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === ANY_TOOL) {
      // `**` collapses into the same "any sequence" wildcard as `*`.
      if (pattern[i + 1] === ANY_TOOL) i += 1;
      body += ".*";
    } else if (ch === "?") {
      body += ".";
    } else {
      body += escapeRegExp(ch);
    }
  }
  return new RegExp(`^${body}$`, caseInsensitive ? "is" : "s");
}

const SHELL_TOOLS = new Set(["bash", "powershell"]);

/**
 * The single string a rule's glob is tested against: the shell command for
 * `bash`/`powershell`, a file tool's path, or (for anything else) the
 * JSON-stringified input.
 */
export function getPrimaryInput(toolName: string, input: unknown): PrimaryInput {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const data = input as Record<string, unknown>;
    if (SHELL_TOOLS.has(toolName) && typeof data.command === "string") {
      return { value: data.command, kind: "command" };
    }
    if (typeof data.path === "string") {
      return { value: data.path, kind: "path" };
    }
  }
  return { value: JSON.stringify(input ?? null), kind: "json" };
}

// Platforms whose default filesystems are case-insensitive; path globs match
// case-insensitively there so a deny on "*.env*" also catches ".ENV".
const CASE_INSENSITIVE_PATH_PLATFORMS = new Set(["win32", "darwin"]);
const BACKSLASH = /\\/g;

function ruleMatches(
  rule: PermissionRule,
  toolName: string,
  primary: PrimaryInput,
  platform: string
): boolean {
  if (rule.tool !== ANY_TOOL && rule.tool !== toolName) return false;
  if (rule.match === undefined) return true;
  let value = primary.value;
  let pattern = rule.match;
  const caseInsensitive =
    primary.kind === "path" && CASE_INSENSITIVE_PATH_PLATFORMS.has(platform);
  if (primary.kind === "path") {
    value = value.replace(BACKSLASH, "/");
    pattern = pattern.replace(BACKSLASH, "/");
  }
  return globToRegExp(pattern, caseInsensitive).test(value);
}

/**
 * Match one tool call against the rules. A matching deny rule beats a matching
 * allow rule regardless of rule order (and of which file the rule came from);
 * otherwise a matching allow wins, otherwise `{decision: "default"}`.
 */
export function evaluateRules(
  rules: PermissionRule[],
  toolName: string,
  input: unknown,
  platform: string
): RuleDecision {
  const primary = getPrimaryInput(toolName, input);
  const deny = rules.find(
    (rule) => rule.action === "deny" && ruleMatches(rule, toolName, primary, platform)
  );
  if (deny) return { decision: "deny", rule: deny };
  const allow = rules.find(
    (rule) => rule.action === "allow" && ruleMatches(rule, toolName, primary, platform)
  );
  if (allow) return { decision: "allow", rule: allow };
  return { decision: "default" };
}

interface CachedRulesFile {
  mtimeMs: number;
  rules: PermissionRule[];
  error?: string;
}

const rulesFileCache = new Map<string, CachedRulesFile>();

/** Test isolation only. */
export function clearRulesCache(): void {
  rulesFileCache.clear();
}

/**
 * Read + validate one rules file, re-parsing only when its mtime changes.
 * Returns null when the file does not exist (or cannot be stat-ed) — a missing
 * file is "no rules", not an error. A malformed file is cached as
 * "no rules + error" instead of throwing.
 */
function loadRulesFile(filePath: string): CachedRulesFile | null {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(filePath).mtimeMs;
  } catch {
    rulesFileCache.delete(filePath);
    return null;
  }
  const cached = rulesFileCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs) return cached;

  let entry: CachedRulesFile;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf-8"));
    entry = { mtimeMs, rules: validatePermissionRulesFile(parsed).rules };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    entry = { mtimeMs, rules: [], error: message };
  }
  rulesFileCache.set(filePath, entry);
  return entry;
}

/** Workspace rules file path: `<cwd>/.harbor/permissions.json`. */
export function workspaceRulesPath(cwd: string): string {
  return join(cwd, WORKSPACE_RULES_DIR, RULES_FILE_NAME);
}

/**
 * Resolve the effective rules by merging the workspace and global files.
 *
 * Unlike the Pi Desktop reference (where a trusted workspace file replaces the
 * global one), rules from both files are always combined — `evaluateRules`
 * makes a deny from either file beat an allow from the other. A workspace file
 * may come from an untrusted cloned repository, so its `allow` rules (which
 * could silently bypass approvals) take effect only when the workspace is
 * trusted (`options.workspaceTrusted`); its `deny` rules always apply (a repo
 * may tighten, never grant). Global rules (both actions) always apply.
 *
 * A missing file contributes no rules and no error. A malformed file
 * contributes no rules and carries its error (the workspace error wins if both
 * files are malformed). `source` names the highest-precedence file that
 * contributed rules: "workspace" / "global" / "none".
 */
export function loadEffectiveRules(
  cwd: string | null,
  globalPath: string | null,
  options?: { workspaceTrusted?: boolean }
): EffectiveRules {
  const workspaceTrusted = options?.workspaceTrusted ?? false;
  const rules: PermissionRule[] = [];
  let source: EffectiveRules["source"] = "none";
  let workspaceError: string | undefined;
  let globalError: string | undefined;

  if (cwd) {
    const workspace = loadRulesFile(workspaceRulesPath(cwd));
    if (workspace) {
      workspaceError = workspace.error;
      // Untrusted: keep only deny rules (a repo may tighten, never grant).
      const usable = workspaceTrusted
        ? workspace.rules
        : workspace.rules.filter((rule) => rule.action === "deny");
      if (usable.length > 0) {
        rules.push(...usable);
        source = "workspace";
      }
    }
  }
  if (globalPath) {
    const global = loadRulesFile(globalPath);
    if (global) {
      globalError = global.error;
      if (global.rules.length > 0) {
        rules.push(...global.rules);
        if (source === "none") source = "global";
      }
    }
  }

  const error = workspaceError ?? globalError;
  return { rules, source, ...(error ? { error } : {}) };
}

/** Default `cwd`: the turn's repo root (worktree) or the first workspace folder. */
function defaultWorkspaceCwd(): string | null {
  if (hasTurnWorkspaceOverride()) {
    return resolveWorkspaceRoot();
  }
  try {
    const vscode = require("vscode") as typeof import("vscode");
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
  } catch {
    return null;
  }
}

/** Default global rules path: `~/.harbor/permissions.json`. */
export function defaultGlobalRulesPath(): string {
  return join(homedir(), WORKSPACE_RULES_DIR, RULES_FILE_NAME);
}

/**
 * The full pipeline for one tool call: load the effective rules (workspace +
 * global) and evaluate them. `deny` → `{action: "deny"}` with a
 * `Blocked by permission rule: …` reason; `allow` → `{action: "allow"}`;
 * otherwise `{action: "prompt"}` (the normal approval flow continues).
 *
 * `cwd`/`globalPath` default to the first workspace folder (lazy `vscode`) /
 * `~/.harbor/permissions.json` only when `undefined` — pass `null` to skip a
 * file explicitly. `platform` defaults to `process.platform`.
 */
export function decidePermissionRule(
  toolName: string,
  input: unknown,
  options?: {
    cwd?: string | null;
    globalPath?: string | null;
    workspaceTrusted?: boolean;
    platform?: string;
  }
): ToolCallDecision {
  const platform = options?.platform ?? process.platform;
  const cwd = options?.cwd === undefined ? defaultWorkspaceCwd() : options.cwd;
  const globalPath =
    options?.globalPath === undefined ? defaultGlobalRulesPath() : options.globalPath;
  const effective = loadEffectiveRules(cwd, globalPath, {
    workspaceTrusted: options?.workspaceTrusted,
  });
  const result = evaluateRules(effective.rules, toolName, input, platform);
  if (result.decision === "deny") {
    const suffix = result.rule.match === undefined ? "" : ` ${result.rule.match}`;
    return {
      action: "deny",
      reason: `Blocked by permission rule: deny ${result.rule.tool}${suffix}`,
    };
  }
  if (result.decision === "allow") return { action: "allow" };
  return { action: "prompt" };
}
