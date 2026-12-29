/**
 * Harbor extraTool: `recall` — read-only search over what this workspace
 * already knows: long-term project memory facts (`<workspace>/.harbor/memory.md`,
 * written via the `remember` tool) and the workspace's learned tool-failure
 * history (`~/.harbor/workspaces/<name>-<hash>/learned-errors.json`).
 *
 * Pure Node (no `vscode` import) so unit tests can import it directly.
 */
import * as fs from "fs";
import * as path from "path";
import { readProjectMemory } from "./projectMemory";
import { workspaceStateDir, type RecurringFailure } from "./learnedErrors";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const RECALL_TOOL = "recall";
export const LEARNED_ERRORS_FILE = "learned-errors.json";

const DEFAULT_LIMIT = 10;
const MIN_LIMIT = 1;
const MAX_LIMIT = 20;
const MIN_QUERY_CHARS = 1;
const MAX_QUERY_CHARS = 200;
/** Compact output: no result line may exceed this many chars. */
export const MAX_LINE_CHARS = 300;

const RECALL_DESCRIPTION = [
  "Search long-term project memory and learned tool-failure history",
  "(facts saved via `remember`, failures the workspace has seen before);",
  "use before re-investigating something this project may already know.",
  "Read-only: it never writes anything and complements `remember` (which does the writing).",
].join(" ");

export interface RecallToolOptions {
  /** Where the workspace (and its `.harbor/memory.md`) lives. */
  workspaceRoot: string;
  /** Optional dynamic override for the memory root (e.g. a session worktree). */
  memoryRoot?: () => string;
  /** Test seam forwarded to `workspaceStateDir` for the learned-errors location. */
  baseDir?: string;
}

type RecallSource = "memory" | "failure";

interface RecallCandidate {
  source: RecallSource;
  /** Lowercased terms are matched as substrings of this text. */
  haystack: string;
  /** Result line shown to the model (before clipping). */
  display: string;
  /** Number of distinct query terms found in `haystack`. */
  score: number;
}

/** Query terms: whitespace-split, lowercased (matching is case-insensitive). */
function queryTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function matchedTermCount(haystack: string, terms: string[]): number {
  const lower = haystack.toLowerCase();
  let n = 0;
  for (const term of terms) {
    if (lower.includes(term)) {
      n += 1;
    }
  }
  return n;
}

/**
 * Rank candidates: require at least one matched term; when several terms are
 * present prefer items matching ≥ half the terms, falling back to any-term
 * matches. Sort by matched-term count desc; ties keep pool order, so memory
 * candidates (pooled first) win over failures.
 */
function rankCandidates(
  candidates: RecallCandidate[],
  termCount: number
): RecallCandidate[] {
  const matched = candidates.filter((c) => c.score > 0);
  const strongThreshold = Math.ceil(termCount / 2);
  const strong = matched.filter((c) => c.score >= strongThreshold);
  const picked = strong.length ? strong : matched;
  return [...picked].sort((a, b) => b.score - a.score);
}

/** One rendered line, whitespace-collapsed and clipped to MAX_LINE_CHARS. */
function clipLine(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_LINE_CHARS
    ? `${line.slice(0, MAX_LINE_CHARS - 3)}...`
    : line;
}

/**
 * Learned failures are read straight from the per-workspace JSON (the module's
 * `loadRecurring` is private and `getRecurringToolFailures` filters to entries
 * already promoted to turn context, which recall must not do). Parse
 * defensively — a corrupt file must never break a turn.
 */
function loadLearnedFailures(
  root: string,
  baseDir?: string
): RecurringFailure[] {
  try {
    const file = path.join(workspaceStateDir(root, baseDir), LEARNED_ERRORS_FILE);
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
      failures?: unknown;
    };
    const list = Array.isArray(raw?.failures) ? raw.failures : [];
    const out: RecurringFailure[] = [];
    for (const item of list) {
      const failure = toRecurringFailure(item);
      if (failure) {
        out.push(failure);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function toRecurringFailure(raw: unknown): RecurringFailure | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const r = raw as Record<string, unknown>;
  const toolName = String(r.toolName || "").trim();
  const error = String(r.error || "").trim();
  if (!toolName && !error) {
    return undefined;
  }
  return {
    sig: String(r.sig || ""),
    toolName: toolName || "tool",
    error,
    paths: Array.isArray(r.paths)
      ? r.paths.map((p) => String(p)).slice(0, 3)
      : [],
    count: Number.isFinite(Number(r.count)) ? Math.max(0, Number(r.count)) : 0,
    chats: Array.isArray(r.chats) ? r.chats.map((c) => String(c)).slice(0, 5) : [],
    firstTs: Number(r.firstTs) || 0,
    lastTs: Number(r.lastTs) || 0,
  };
}

function normalizeLimit(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.floor(n)));
}

function safeReadMemory(root: string): string[] {
  try {
    return readProjectMemory(root);
  } catch {
    return [];
  }
}

function resolveMemoryRoot(options: RecallToolOptions): string {
  try {
    return options.memoryRoot?.() || options.workspaceRoot;
  } catch {
    return options.workspaceRoot;
  }
}

function renderSection(
  title: string,
  lines: string[],
  emptyText: string,
  limit: number
): string[] {
  const out = [`## ${title}`];
  if (!lines.length) {
    out.push(emptyText);
    return out;
  }
  for (const line of lines.slice(0, limit)) {
    out.push(clipLine(line));
  }
  return out;
}

export function createRecallTool(
  createTool: CreateTool,
  options: RecallToolOptions
): unknown {
  return createTool({
    name: RECALL_TOOL,
    description: RECALL_DESCRIPTION,
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: `What to look for, 1-${MAX_QUERY_CHARS} chars. Words are matched separately; entries matching more of them rank higher.`,
        },
        limit: {
          type: "integer",
          minimum: MIN_LIMIT,
          maximum: MAX_LIMIT,
          default: DEFAULT_LIMIT,
          description: `Max results per section (default ${DEFAULT_LIMIT}).`,
        },
      },
      required: ["query"],
    },
    execute: async (input: unknown) => {
      const args = (input || {}) as { query?: unknown; limit?: unknown };
      const query = String(args.query ?? "").trim();
      if (
        query.length < MIN_QUERY_CHARS ||
        query.length > MAX_QUERY_CHARS
      ) {
        return `recall: \`query\` must be ${MIN_QUERY_CHARS}-${MAX_QUERY_CHARS} characters.`;
      }
      const limit = normalizeLimit(args.limit);
      const terms = queryTerms(query);

      // Pool memory candidates first: on score ties memory wins (source order).
      const candidates: RecallCandidate[] = [];
      for (const fact of safeReadMemory(resolveMemoryRoot(options))) {
        candidates.push({
          source: "memory",
          haystack: fact,
          display: `- ${fact}`,
          score: matchedTermCount(fact, terms),
        });
      }
      for (const failure of loadLearnedFailures(
        options.workspaceRoot,
        options.baseDir
      )) {
        const haystack = [
          failure.sig,
          failure.toolName,
          failure.error,
          ...(failure.paths || []),
        ].join(" ");
        candidates.push({
          source: "failure",
          haystack,
          display: `- ${failure.toolName}: ${failure.error} (×${failure.count})`,
          score: matchedTermCount(haystack, terms),
        });
      }

      const ranked = rankCandidates(candidates, terms.length);
      const memoryLines = ranked
        .filter((c) => c.source === "memory")
        .map((c) => c.display);
      const failureLines = ranked
        .filter((c) => c.source === "failure")
        .map((c) => c.display);

      return [
        ...renderSection(
          "Project memory",
          memoryLines,
          "No matches in project memory.",
          limit
        ),
        "",
        ...renderSection(
          "Learned tool failures",
          failureLines,
          "No matches in learned failures.",
          limit
        ),
      ].join("\n");
    },
    timeoutMs: 5_000,
  });
}
