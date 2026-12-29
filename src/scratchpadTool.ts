/**
 * Harbor extraTool: `scratchpad` — the turn's working memory that outlives
 * compaction. The model keeps short structured notes here (hypotheses, what
 * was checked, what failed, next step) and the turn context re-injects them on
 * every turn (`buildScratchpadMessage` in `src/turnContext.ts`), so a compacted
 * or resumed chat starts from the same working state instead of re-deriving it.
 *
 * Scope: one scratchpad per chat (`~/.harbor/workspaces/<ws>/scratchpad/
 * <chatId>.json` — outside the repo, no git noise), shared by the root agent
 * and its sub-agents exactly like the todo board: every entry carries an
 * `owner`, an agent may only overwrite/delete its own entries.
 *
 * Pure Node (no `vscode`) so tests and the sidecar can use it directly.
 */
import * as fs from "fs";
import * as path from "path";
import { workspaceStateDir } from "./learnedErrors";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const SCRATCHPAD_TOOL = "scratchpad";

/** Caps: working memory must stay cheap in the context and on disk. */
export const SCRATCHPAD_MAX_ENTRIES = 24;
export const SCRATCHPAD_MAX_VALUE_CHARS = 500;
export const SCRATCHPAD_MAX_KEY_CHARS = 40;
const SCRATCHPAD_CONTEXT_CHAR_CAP = 2_400;

export interface ScratchpadEntry {
  key: string;
  value: string;
  /** "main" for the root agent, a sub-agent's `agentId` for children. */
  owner: string;
  ts: number;
}

interface ScratchpadFile {
  entries: ScratchpadEntry[];
  updatedAt: number;
}

function scratchpadFile(
  root: string,
  chatId: string,
  baseDir?: string
): string {
  const id = String(chatId || "").trim().replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64) || "default";
  return path.join(workspaceStateDir(root, baseDir), "scratchpad", `${id}.json`);
}

/** Read the chat's entries (oldest first). Missing file → empty. */
export function loadScratchpad(
  root: string,
  chatId: string,
  baseDir?: string
): ScratchpadEntry[] {
  try {
    const raw = JSON.parse(fs.readFileSync(scratchpadFile(root, chatId, baseDir), "utf8"));
    const entries = Array.isArray(raw?.entries) ? raw.entries : [];
    return entries
      .filter(
        (entry: unknown): entry is ScratchpadEntry =>
          Boolean(entry) &&
          typeof (entry as { key?: unknown }).key === "string" &&
          typeof (entry as { value?: unknown }).value === "string"
      )
      .map((entry: ScratchpadEntry) => ({
        key: String(entry.key).slice(0, SCRATCHPAD_MAX_KEY_CHARS),
        value: String(entry.value).slice(0, SCRATCHPAD_MAX_VALUE_CHARS),
        owner: String(entry.owner || "main").slice(0, 40),
        ts: Number(entry.ts) || 0,
      }));
  } catch {
    return [];
  }
}

function saveScratchpad(
  root: string,
  chatId: string,
  entries: ScratchpadEntry[],
  baseDir?: string
): void {
  const file = scratchpadFile(root, chatId, baseDir);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const payload: ScratchpadFile = { entries, updatedAt: Date.now() };
    fs.writeFileSync(file, JSON.stringify(payload, null, 2));
  } catch {
    /* disk problems must not break the turn — the tool reports the state */
  }
}

function normalizeKey(raw: unknown): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, SCRATCHPAD_MAX_KEY_CHARS);
}

function normalizeValue(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .slice(0, SCRATCHPAD_MAX_VALUE_CHARS);
}

/** Compact rendering used by both the tool result and the turn context. */
export function renderScratchpad(entries: ScratchpadEntry[]): string {
  if (!entries.length) {
    return "Scratchpad (working notes for this chat) is empty.";
  }
  const lines = entries.map((entry) => {
    const owner = entry.owner && entry.owner !== "main" ? ` (${entry.owner})` : "";
    return `- ${entry.key}${owner}: ${entry.value}`;
  });
  return [`Scratchpad (working notes for this chat; update with \`${SCRATCHPAD_TOOL}\`):`, ...lines].join("\n");
}

/**
 * Turn-context block: the chat's current scratchpad. Returns "" when empty —
 * `buildTurnContextBlock` skips empty blocks. Capped: notes are pointers, not
 * a transcript.
 */
export function buildScratchpadMessage(
  root: string,
  chatId: string,
  baseDir?: string
): string {
  const text = renderScratchpad(loadScratchpad(root, chatId, baseDir));
  if (text.endsWith("is empty.")) return "";
  return text.length > SCRATCHPAD_CONTEXT_CHAR_CAP
    ? `${text.slice(0, SCRATCHPAD_CONTEXT_CHAR_CAP)}\n…(truncated)`
    : text;
}

export function createScratchpadTool(
  createTool: CreateTool,
  options: {
    workspaceRoot: string;
    chatId: string;
    /** "main" for the root agent, the child's `agentId` for sub-agents. */
    owner?: string;
    baseDir?: string;
  }
): unknown {
  const root = options.workspaceRoot;
  const chatId = String(options.chatId || "default");
  const owner = String(options.owner || "main").slice(0, 40);
  const baseDir = options.baseDir;
  return createTool({
    name: SCRATCHPAD_TOOL,
    description: [
      "Keep the chat's working memory here: hypotheses, what was already checked (and its result), what is known to be broken, the next step.",
      "The notes are re-injected into every turn of this chat (they survive compaction and resume), so use it whenever a task is long enough to lose track — instead of re-deriving state from the history.",
      'Actions: "set" to write/overwrite notes (`notes` = {key: value}), "get" to read (all, or just `keys`), "clear" to drop `keys` (or everything).',
      "Short values (one line, few words per key); never store secrets or whole code blocks. Each agent writes its own entries and only its own can be overwritten.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["set", "get", "clear"],
          description: 'Default "get".',
        },
        notes: {
          type: "object",
          description: 'For action "set": map of note key (≤ 40 chars) → short value (≤ 500 chars).',
        },
        keys: {
          type: "array",
          items: { type: "string" },
          description: 'For "get" (subset to show) and "clear" (entries to drop; omit to clear everything).',
        },
      },
      required: [],
    },
    execute: async (input: unknown) => {
      const args = (input || {}) as {
        action?: unknown;
        notes?: unknown;
        keys?: unknown;
      };
      const action = String(args.action || "get").toLowerCase();
      const keys = Array.isArray(args.keys)
        ? args.keys.map(normalizeKey).filter(Boolean)
        : [];
      const entries = loadScratchpad(root, chatId, baseDir);

      if (action === "set") {
        const notes =
          args.notes && typeof args.notes === "object"
            ? (args.notes as Record<string, unknown>)
            : {};
        const updates = Object.entries(notes)
          .map(([key, value]) => ({ key: normalizeKey(key), value: normalizeValue(value) }))
          .filter((entry) => entry.key && entry.value);
        if (!updates.length) {
          return "Nothing to save: `notes` needs at least one non-empty {key: value} pair.";
        }
        const dropped: string[] = [];
        for (const update of updates) {
          const existing = entries.find(
            (entry) => entry.key === update.key && entry.owner === owner
          );
          if (existing) {
            // An entry the user put under another owner is not ours to touch.
            existing.value = update.value;
            existing.ts = Date.now();
            continue;
          }
          const foreign = entries.find((entry) => entry.key === update.key);
          if (foreign && foreign.owner !== owner) {
            dropped.push(`${update.key} (owned by ${foreign.owner})`);
            continue;
          }
          entries.push({ key: update.key, value: update.value, owner, ts: Date.now() });
        }
        // Over the cap: drop the oldest entries of this owner first (working
        // memory may churn; the notice keeps the eviction visible).
        const evicted: string[] = [];
        while (entries.length > SCRATCHPAD_MAX_ENTRIES) {
          const index = entries
            .map((entry, i) => ({ entry, i }))
            .filter(({ entry }) => entry.owner === owner)
            .sort((a, b) => a.entry.ts - b.entry.ts)[0]?.i;
          if (index === undefined) break;
          evicted.push(entries[index].key);
          entries.splice(index, 1);
        }
        saveScratchpad(root, chatId, entries, baseDir);
        const notes_out = [
          `Saved ${updates.length - dropped.length} note(s).`,
          dropped.length ? `Skipped (another owner): ${dropped.join(", ")}.` : "",
          evicted.length ? `Evicted oldest: ${evicted.join(", ")}.` : "",
          "",
          renderScratchpad(entries),
        ].filter(Boolean);
        return notes_out.join("\n");
      }

      if (action === "clear") {
        const target = keys.length
          ? entries.filter((entry) => keys.includes(entry.key))
          : [...entries];
        const removable = target.filter((entry) => entry.owner === owner || !keys.length);
        const kept = entries.filter((entry) => !removable.includes(entry));
        saveScratchpad(root, chatId, kept, baseDir);
        const blocked = target.filter((entry) => entry.owner !== owner && keys.length);
        return [
          `Cleared ${removable.length} note(s).`,
          blocked.length
            ? `Not cleared (owned by another agent): ${blocked.map((entry) => entry.key).join(", ")}.`
            : "",
          "",
          renderScratchpad(kept),
        ]
          .filter(Boolean)
          .join("\n");
      }

      // get
      const wanted = keys.length
        ? entries.filter((entry) => keys.includes(entry.key))
        : entries;
      return renderScratchpad(wanted);
    },
  });
}
