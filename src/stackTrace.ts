/**
 * Stack trace parsing for the @logs mention: normalize frames from
 * Java/Kotlin, Python, Node, Go and generic `file.ext:line` mentions into a
 * deduped `file:line` list the model can open directly. Pure string work —
 * no vscode/fs.
 *
 * Matching is anchor-based and linear-ish: every pattern finds cheap
 * `file.ext:line` anchors first and reads the frame backwards from the anchor.
 * The previous lazy-regex scan was quadratic on long unmatched lines (an 80 KB
 * line of `file.js:` fragments blocked the event loop for seconds), so this
 * module is safe on arbitrary input: the scan is bounded to the first + last
 * chunk, file names are capped and no pattern re-scans from every offset.
 */

export interface StackFrame {
  /** Workspace-relative path when resolvable, otherwise as written. */
  file: string;
  line?: number;
}

const MAX_FRAMES = 30;
/** DoS guard: scan only the first + last chunk of oversized input. */
const MAX_SCAN_CHARS = 200_000;
/** DoS guard: longest file name read back from one anchor (real ones are shorter). */
const MAX_FILE_CHARS = 1024;

/** Receives a candidate frame; returns false once the frame budget is spent. */
type Sink = (file: string, line: number) => boolean;

/** One character of a captured file name. */
type CharRule = (ch: string) => boolean;

const NODE_FILE_CHAR: CharRule = (ch) => !/[\s()]/.test(ch);
const GO_FILE_CHAR: CharRule = (ch) => !/[\s:]/.test(ch);
const GENERIC_FILE_CHAR: CharRule = (ch) => /[\w./\\-]/.test(ch);
const JVM_FILE_CHAR: CharRule = (ch) => !/[()/\\]/.test(ch);
/** Original generic pattern's `(?:^|[\s("'`])` start anchor. */
const GENERIC_START_DELIM = /[\s("'`]/;
const NAME_CHAR = /[\w$.]/;

interface AnchorSpec {
  /** `.ext:` anchor — the only place a frame can end its file name. */
  anchorRe: RegExp;
  /** Sticky match right after the anchor colon; group 1 = line number. */
  tailRe: RegExp;
  /** Characters allowed inside the captured file name. */
  fileChar: CharRule;
  /** The original pattern's anchor requirement before the file name. */
  startOk: (text: string, pos: number) => boolean;
  /** Extra structural check on the frame prefix (Java's `at name(dir/…)`). */
  prefixOk?: (text: string, start: number, floor: number) => boolean;
  /** Original `+` quantifier: at least one file char before the extension. */
  needsCharBeforeDot?: boolean;
  /** Original `(?:[A-Za-z]:)?` drive prefix before the file name. */
  drivePrefix?: boolean;
}

/** Walk back over file chars from the extension dot; bounded by `floor`/cap. */
function scanFileStart(
  text: string,
  dot: number,
  floor: number,
  isFileChar: CharRule
): number {
  const limit = Math.max(floor, dot - MAX_FILE_CHARS);
  let start = dot;
  while (start > limit && isFileChar(text[start - 1])) {
    start -= 1;
  }
  return start;
}

/** `C:` drive prefix — only when the drive letter itself is a legal start. */
function withDrivePrefix(
  text: string,
  start: number,
  floor: number,
  startOk: (pos: number) => boolean
): number {
  if (
    start - 2 >= floor &&
    text[start - 1] === ":" &&
    /[A-Za-z]/.test(text[start - 2]) &&
    startOk(start - 2)
  ) {
    return start - 2;
  }
  return start;
}

/** Java frame prefix: `at name(` optionally followed by a `dir/` part. */
function javaPrefixOk(text: string, start: number, floor: number): boolean {
  const sep = text[start - 1];
  if (sep !== "(" && sep !== "/" && sep !== "\\") {
    return false;
  }
  let paren = start - 1;
  if (sep !== "(") {
    const limit = Math.max(floor, paren - MAX_FILE_CHARS);
    while (paren > limit && text[paren] !== "(") {
      paren -= 1;
    }
    if (text[paren] !== "(") {
      return false;
    }
  }
  let name = paren;
  const nameLimit = Math.max(floor, name - MAX_FILE_CHARS);
  while (name > nameLimit && NAME_CHAR.test(text[name - 1])) {
    name -= 1;
  }
  if (name === paren) {
    return false;
  }
  let ws = name;
  const wsLimit = Math.max(0, ws - MAX_FILE_CHARS);
  while (ws > wsLimit && /\s/.test(text[ws - 1])) {
    ws -= 1;
  }
  if (ws === name || ws < 2 || text.slice(ws - 2, ws) !== "at") {
    return false;
  }
  // `\b` before `at`.
  return ws === 2 || !/\w/.test(text[ws - 3]);
}

/**
 * Scan one "file.ext:line" pattern over anchors found by a cheap prefilter.
 * `floor` mirrors the /g cursor of the original regex: a capture never starts
 * inside the previous match. Returns false when the frame budget is spent.
 */
function scanAnchored(scan: string, spec: AnchorSpec, sink: Sink): boolean {
  spec.anchorRe.lastIndex = 0;
  let floor = 0;
  let match: RegExpExecArray | null;
  while ((match = spec.anchorRe.exec(scan))) {
    if (match.index < floor) {
      continue;
    }
    // The anchor is `.ext:` — the capture ends after `ext`, before the colon.
    const extEnd = match.index + match[0].length - 1;
    spec.tailRe.lastIndex = extEnd + 1;
    const tail = spec.tailRe.exec(scan);
    if (!tail) {
      continue;
    }
    const end = spec.tailRe.lastIndex;
    const scanned = scanFileStart(scan, match.index, floor, spec.fileChar);
    const start = spec.drivePrefix
      ? withDrivePrefix(scan, scanned, floor, (pos) => spec.startOk(scan, pos))
      : scanned;
    if (spec.needsCharBeforeDot && start >= match.index) {
      continue;
    }
    if (!spec.startOk(scan, start)) {
      continue;
    }
    if (spec.prefixOk && !spec.prefixOk(scan, start, floor)) {
      continue;
    }
    if (!sink(scan.slice(start, extEnd), Number(tail[1]))) {
      return false;
    }
    floor = end;
  }
  return true;
}

// Ordered: specific formats first, generic file.ext:line last.

// Java / Kotlin / Scala / C#: `at com.x.Y.method(File.java:42)`, also
// `...at com.x.Y(File.java:42)`; `Caused by: ...` lines carry no frame.
function scanJvmFrame(scan: string, sink: Sink): boolean {
  return scanAnchored(
    scan,
    {
      anchorRe: /\.(?:scala|kts|java|kt|cs):/g,
      tailRe: /([0-9]+)\)/y,
      fileChar: JVM_FILE_CHAR,
      startOk: () => true,
      prefixOk: javaPrefixOk,
      needsCharBeforeDot: true,
    },
    sink
  );
}

// Python: `File "app/api.py", line 42, in handler`.
function scanPythonFrame(scan: string, sink: Sink): boolean {
  const openRe = /File\s+"/g;
  const tailRe = /,\s+line\s+([0-9]+)/y;
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(scan))) {
    const contentStart = match.index + match[0].length;
    const close = scan.indexOf('"', contentStart);
    if (close < 0 || close - contentStart > MAX_FILE_CHARS) {
      continue;
    }
    const file = scan.slice(contentStart, close);
    // `[^"]+?\.(py|pyw)` — the extension sits right before the closing quote,
    // with at least one capture character before the dot.
    const extLen = file.endsWith(".pyw") ? 4 : file.endsWith(".py") ? 3 : 0;
    if (!extLen || file.length < extLen + 1) {
      continue;
    }
    tailRe.lastIndex = close + 1; // the tail (`", line N`) starts after the quote
    const tail = tailRe.exec(scan);
    if (!tail) {
      continue;
    }
    if (!sink(file, Number(tail[1]))) {
      return false;
    }
  }
  return true;
}

// Node: `at fn (/abs/path/file.js:12:34)`, `at /abs/path/file.js:12:34`.
function scanNodeFrame(scan: string, sink: Sink): boolean {
  return scanAnchored(
    scan,
    {
      anchorRe: /\.(?:tsx|jsx|mjs|cjs|ts|js):/g,
      tailRe: /([0-9]+):([0-9]+)\)?/y,
      fileChar: NODE_FILE_CHAR,
      startOk: () => true,
    },
    sink
  );
}

// Go: `\t/path/to/file.go:42 +0x1a`.
function scanGoFrame(scan: string, sink: Sink): boolean {
  return scanAnchored(
    scan,
    {
      anchorRe: /\.go:/g,
      tailRe: /([0-9]+)\s/y,
      fileChar: GO_FILE_CHAR,
      startOk: (text, pos) => pos > 0 && /\s/.test(text[pos - 1]),
      drivePrefix: true,
    },
    sink
  );
}

// Generic fallback: `src/api/service.py:12` / `service.py:12` in prose or
// tracebacks the specific formats missed.
function scanGenericFrame(scan: string, sink: Sink): boolean {
  return scanAnchored(
    scan,
    {
      anchorRe: /\.(?:tsx|jsx|mjs|cjs|java|kt|kts|php|py|ts|js|rb|go|cs|rs):/g,
      tailRe: /([0-9]+)(?![\w.])/y,
      fileChar: GENERIC_FILE_CHAR,
      startOk: (text, pos) => pos === 0 || GENERIC_START_DELIM.test(text[pos - 1]),
      drivePrefix: true,
    },
    sink
  );
}

/** Extract unique frames in order of first appearance, capped. */
export function extractStackFrames(text: string): StackFrame[] {
  const raw = String(text || "");
  const scan =
    raw.length > MAX_SCAN_CHARS
      ? `${raw.slice(0, MAX_SCAN_CHARS / 2)}\n${raw.slice(-MAX_SCAN_CHARS / 2)}`
      : raw;
  const frames: StackFrame[] = [];
  const seen = new Set<string>();
  const sink: Sink = (file, line) => {
    const f = String(file || "").replace(/\\/g, "/").replace(/^\.\//, "");
    const n = Number(line);
    if (!f || !Number.isFinite(n) || n <= 0) {
      return true;
    }
    // Node internals carry no useful file to open.
    if (/node:internal|^internal[/\\]/.test(f)) {
      return true;
    }
    const key = `${f}:${n}`;
    if (seen.has(key)) {
      return true;
    }
    seen.add(key);
    frames.push({ file: f, line: n });
    return frames.length < MAX_FRAMES;
  };
  const scanners = [
    scanJvmFrame,
    scanPythonFrame,
    scanNodeFrame,
    scanGoFrame,
    scanGenericFrame,
  ];
  for (const scanOne of scanners) {
    if (!scanOne(scan, sink)) {
      break;
    }
  }
  return frames;
}

/** Relativize absolute frame paths that live under one of the roots. */
export function resolveFramePaths(
  frames: StackFrame[],
  roots: string[]
): StackFrame[] {
  const normalizedRoots = roots
    .map((r) => String(r || "").trim())
    .filter(Boolean);
  if (!normalizedRoots.length) {
    return frames;
  }
  return frames.map((frame) => {
    let f = frame.file;
    if (/^([A-Za-z]:)?\//.test(f) || /^[A-Za-z]:[\\/]/.test(f)) {
      const unix = f.replace(/\\/g, "/");
      for (const root of normalizedRoots) {
        const rootUnix = root.replace(/\\/g, "/").replace(/\/+$/, "");
        if (unix.startsWith(`${rootUnix}/`)) {
          f = unix.slice(rootUnix.length + 1);
          break;
        }
      }
    }
    return f === frame.file ? frame : { ...frame, file: f };
  });
}

/** `[Harbor mentions]` sub-block: resolved frames the model can open. */
export function buildStackFramesMessage(frames: StackFrame[]): string {
  if (!frames.length) {
    return "";
  }
  const rows = frames.map((f) => `- ${f.file}${f.line ? `:${f.line}` : ""}`);
  return [
    "Stack trace frames (workspace-relative where possible):",
    ...rows,
  ].join("\n");
}
