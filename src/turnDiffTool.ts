/**
 * Harbor extraTool: `turn_diff` — before the model claims the task is done it
 * reviews exactly what this turn changed: a unified diff of every file edited
 * in the turn against the workspace checkpoint taken at the start of the run
 * (`src/piCheckpoints.ts`). Read-only — it only reads the snapshot and the
 * worktree, so no write approval and no git commands.
 *
 * Why not `bash git diff`: Harbor's git guard blocks bare `git add/commit`,
 * approvals kick in for shell, and the checkpoint is the more truthful
 * baseline — it covers files git does not know yet.
 */
import { diffPiCheckpointFiles, latestPiCheckpointRunCount } from "./piCheckpoints";
import { unifiedDiff } from "./textDiff";
import { getTurnEditedPaths } from "./verifyEditsTool";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const TURN_DIFF_TOOL = "turn_diff";

/** Files / diff lines per call — the model asked for a review, not a dump. */
const MAX_FILES = 40;
const MAX_DIFF_CHARS = 16_000;

/**
 * The run count of the turn's own checkpoint, keyed by chatId. A turn writes
 * it when the snapshot lands (the tool falls back to the newest run when the
 * snapshot failed or the caller never noted one).
 */
const turnCheckpointRuns = new Map<string, number>();

export function noteTurnCheckpointRunCount(chatId: string, runCount: number): void {
  const id = String(chatId || "").trim();
  if (id && Number.isFinite(runCount) && runCount > 0) {
    turnCheckpointRuns.set(id, runCount);
  }
}

export function createTurnDiffTool(
  createTool: CreateTool,
  options: { chatId: string; cwd: string; checkpointRoot?: string }
): unknown {
  const chatId = String(options.chatId || "default");
  return createTool({
    name: TURN_DIFF_TOOL,
    description: [
      "Review the exact changes made in the current turn before claiming the task is done.",
      "Returns a unified diff of every file edited in this turn against the workspace checkpoint saved at the start of the run (so it also covers files git does not track yet).",
      "Call it after edits and read it carefully: look for accidental deletions, half-finished renames, debug leftovers. Pass `files` to review specific paths only.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        files: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional subset of paths to diff (workspace-relative or absolute). Default: every file edited in this turn.",
        },
      },
      required: [],
    },
    execute: async (input: unknown) => {
      const args = (input || {}) as { files?: unknown };
      const requested = Array.isArray(args.files)
        ? args.files.map((value) => String(value || "").trim()).filter(Boolean)
        : [];
      const edited = getTurnEditedPaths();
      const wanted = requested.length ? requested : edited;
      if (!wanted.length) {
        return "No files were edited in this turn — nothing to diff. (The turn's own writes are what `turn_diff` reviews; use the checkpoint 'Compare' for the whole run.)";
      }
      const runCount =
        turnCheckpointRuns.get(chatId) ??
        (await latestPiCheckpointRunCount(chatId, options.cwd, options.checkpointRoot));
      const result = await diffPiCheckpointFiles(chatId, {
        cwd: options.cwd,
        files: wanted.slice(0, MAX_FILES),
        checkpointRunCount: runCount,
        ...(options.checkpointRoot ? { root: options.checkpointRoot } : {}),
      });
      if (!result.ok || !result.diffs) {
        return `Cannot diff against a checkpoint: ${result.error || "unknown error"}. Review the edits with read/verify_edits instead.`;
      }
      if (!result.diffs.length) {
        return "No differences against the run checkpoint — the turn's edits match the snapshot (or the files were not changed).";
      }
      const parts: string[] = [];
      let budget = MAX_DIFF_CHARS;
      for (const diff of result.diffs) {
        const body =
          diff.leftContent === diff.rightContent
            ? ""
            : unifiedDiff(diff.leftContent, diff.rightContent, diff.filePath, {
                fromLabel: `a/${diff.filePath} (checkpoint)`,
                toLabel: `b/${diff.filePath} (worktree)`,
              });
        const header = diff.inSnapshot
          ? `## ${diff.filePath}`
          : `## ${diff.filePath} (new file — not in the checkpoint)`;
        const block = body ? `${header}\n${body}` : `${header}\n(no content difference)`;
        if (budget <= 0) {
          parts.push(`…(diff output truncated at ${MAX_DIFF_CHARS} chars — call again with \`files\` for the rest)`);
          break;
        }
        parts.push(block.length > budget ? `${block.slice(0, budget)}\n…(truncated)` : block);
        budget -= block.length;
      }
      return parts.join("\n\n");
    },
  });
}
