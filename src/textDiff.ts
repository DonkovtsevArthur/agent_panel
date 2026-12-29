/**
 * Line-based unified diff for `turn_diff` (and anything else that needs to
 * show the model a compact before/after). Pure Node, no deps: a classic LCS
 * edit script on lines with a common prefix/suffix trim first, so the DP only
 * runs on the genuinely changed middle.
 *
 * Bounded on purpose: an LCS table is O(n*m) — over {@link MAX_LCS_CELLS}
 * cells the function degrades to a coarse "whole block replaced" diff instead
 * of eating the event loop.
 */
export const MAX_LCS_CELLS = 2_000_000;
/** Context lines around a change hunk. */
const CONTEXT_LINES = 3;

export interface UnifiedDiffOptions {
  /** Label of the "before" side (default: `a/<filePath>`). */
  fromLabel?: string;
  /** Label of the "after" side (default: `b/<filePath>`). */
  toLabel?: string;
  context?: number;
}

type Op = { kind: "same" | "del" | "add"; text: string };

function splitLines(text: string): string[] {
  const normalized = String(text ?? "").replace(/\r\n/g, "\n");
  if (normalized === "") return [];
  // A trailing newline means a final empty element — drop it so "a\n" and "a"
  // diff as one line, not two.
  const lines = normalized.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Full LCS edit script (common prefix/suffix trimmed first). */
function editScript(before: string[], after: string[]): Op[] {
  let prefix = 0;
  while (
    prefix < before.length &&
    prefix < after.length &&
    before[prefix] === after[prefix]
  ) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  const midBefore = before.slice(prefix, before.length - suffix);
  const midAfter = after.slice(prefix, after.length - suffix);
  const ops: Op[] = [];
  for (const text of before.slice(0, prefix)) ops.push({ kind: "same", text });

  if (midBefore.length * midAfter.length > MAX_LCS_CELLS) {
    // Too big for the DP: report the whole middle as replaced. Coarse, but it
    // keeps the tool responsive instead of blocking the turn.
    for (const text of midBefore) ops.push({ kind: "del", text });
    for (const text of midAfter) ops.push({ kind: "add", text });
  } else if (midBefore.length && midAfter.length) {
    // LCS table: lcs[i][j] = LCS length of midBefore[i:] / midAfter[j:].
    const n = midBefore.length;
    const m = midAfter.length;
    const lcs: Uint32Array[] = [];
    for (let i = 0; i <= n; i++) lcs.push(new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i][j] =
          midBefore[i] === midAfter[j]
            ? lcs[i + 1][j + 1] + 1
            : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midBefore[i] === midAfter[j]) {
        ops.push({ kind: "same", text: midBefore[i] });
        i++;
        j++;
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
        ops.push({ kind: "del", text: midBefore[i] });
        i++;
      } else {
        ops.push({ kind: "add", text: midAfter[j] });
        j++;
      }
    }
    while (i < n) ops.push({ kind: "del", text: midBefore[i++] });
    while (j < m) ops.push({ kind: "add", text: midAfter[j++] });
  } else {
    for (const text of midBefore) ops.push({ kind: "del", text });
    for (const text of midAfter) ops.push({ kind: "add", text });
  }

  for (const text of before.slice(before.length - suffix)) {
    ops.push({ kind: "same", text });
  }
  return ops;
}

/**
 * Unified diff of two texts ("" for a missing side). Returns "" when the
 * texts are equal — callers use that to skip unchanged files.
 */
export function unifiedDiff(
  before: string,
  after: string,
  filePath: string,
  options: UnifiedDiffOptions = {}
): string {
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  if (before === after) return "";
  const context = Math.max(0, options.context ?? CONTEXT_LINES);
  const ops = editScript(beforeLines, afterLines);

  const fromLabel = options.fromLabel ?? `a/${filePath}`;
  const toLabel = options.toLabel ?? `b/${filePath}`;
  const out: string[] = [`--- ${fromLabel}`, `+++ ${toLabel}`];

  // Group ops into hunks: each hunk spans changed ops plus `context` lines.
  interface Hunk {
    beforeStart: number;
    afterStart: number;
    lines: string[];
    beforeCount: number;
    afterCount: number;
  }
  const hunks: Hunk[] = [];
  let beforeLine = 0;
  let afterLine = 0;
  let current: Hunk | undefined;
  let trailingSame = 0;
  const flushHunk = () => {
    if (!current) return;
    // Drop the trailing context beyond the cap when the hunk is closed.
    while (trailingSame > context && current.lines.length) {
      const dropped = current.lines.pop() as string;
      if (dropped.startsWith(" ")) current.afterCount--, current.beforeCount--;
      trailingSame--;
    }
    hunks.push(current);
    current = undefined;
    trailingSame = 0;
  };
  for (let index = 0; index < ops.length; index++) {
    const op = ops[index];
    if (op.kind === "same") {
      beforeLine++;
      afterLine++;
      if (current) {
        current.lines.push(` ${op.text}`);
        current.beforeCount++;
        current.afterCount++;
        trailingSame++;
        if (trailingSame > context * 2) flushHunk();
      }
      continue;
    }
    if (!current) {
      // Open a hunk `context` lines back (re-emit the skipped context).
      const skipped = ops
        .slice(0, index)
        .filter((candidate) => candidate.kind === "same")
        .slice(-context);
      current = {
        beforeStart: beforeLine - skipped.length,
        afterStart: afterLine - skipped.length,
        lines: skipped.map((candidate) => ` ${candidate.text}`),
        beforeCount: skipped.length,
        afterCount: skipped.length,
      };
    }
    trailingSame = 0;
    if (op.kind === "del") {
      current.lines.push(`-${op.text}`);
      current.beforeCount++;
      beforeLine++;
    } else {
      current.lines.push(`+${op.text}`);
      current.afterCount++;
      afterLine++;
    }
  }
  flushHunk();

  if (!hunks.length) return "";
  for (const hunk of hunks) {
    // Unified convention: an empty side starts at line 0.
    const beforeStart = hunk.beforeCount ? hunk.beforeStart + 1 : 0;
    const afterStart = hunk.afterCount ? hunk.afterStart + 1 : 0;
    out.push(`@@ -${beforeStart},${hunk.beforeCount} +${afterStart},${hunk.afterCount} @@`);
    out.push(...hunk.lines);
  }
  return out.join("\n");
}
