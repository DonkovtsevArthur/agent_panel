/**
 * Parser-based fallback backend for `code_nav` (see `codeNav.ts`).
 *
 * Pure Node (no `vscode` import): regex/line-based symbol extraction over the
 * workspace files, so code navigation keeps working when no IDE language
 * service is available — headless runs, the JetBrains sidecar without a live
 * RPC bridge, or an IDE backend that errors. Results are best-effort: names,
 * kinds and 1-based positions from declaration lines, no import resolution.
 * Never throws: fs errors and unreadable paths yield empty results.
 */
import * as fs from "fs";
import * as path from "path";

import type {
  CodeNavBackend,
  NavLocation,
  NavSymbol,
} from "./codeNav";
import { isIgnoredWorkspacePath } from "./workspaceIgnore";

// ---------------------------------------------------------------------------
// Bounds — keep the parser fast and predictable
// ---------------------------------------------------------------------------

const MAX_FILE_BYTES = 200 * 1024; // skip larger files entirely
const MAX_SCANNED_FILES = 2_000; // workspace walk cap
const MAX_SYMBOLS_PER_FILE = 500; // matches the `outline` limit ceiling
const MAX_LOCATIONS = 500; // references / implementations cap

const TS_EXTS = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
]);
const PY_EXTS = new Set([".py", ".pyi"]);
const CODE_EXTS = new Set([
  ...TS_EXTS,
  ...PY_EXTS,
  ".go", ".rs", ".java", ".kt", ".kts", ".rb", ".php", ".cs",
  ".c", ".h", ".cc", ".cpp", ".hpp", ".hh", ".scala", ".swift",
  ".lua", ".groovy", ".dart", ".ex", ".exs", ".erl", ".hs",
  ".clj", ".cljc", ".sh", ".bash", ".m", ".mm",
]);

// ---------------------------------------------------------------------------
// File access (all errors swallowed)
// ---------------------------------------------------------------------------

function readLines(absPath: string): string[] | undefined {
  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
      return undefined;
    }
    return fs.readFileSync(absPath, "utf8").split(/\r?\n/);
  } catch {
    return undefined;
  }
}

/** Workspace source files, sorted, skipping ignored/build/VCS directories. */
function listSourceFiles(root: string): string[] {
  const out: string[] = [];
  const queue: string[] = [root];
  while (queue.length && out.length < MAX_SCANNED_FILES) {
    const dir = queue.shift();
    if (!dir) {
      break;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (out.length >= MAX_SCANNED_FILES) {
        break;
      }
      const abs = path.join(dir, entry.name);
      if (isIgnoredWorkspacePath(path.relative(root, abs))) {
        continue;
      }
      if (entry.isDirectory()) {
        queue.push(abs);
      } else if (
        entry.isFile() &&
        CODE_EXTS.has(path.extname(entry.name).toLowerCase())
      ) {
        out.push(abs);
      }
    }
  }
  out.sort();
  return out;
}

// ---------------------------------------------------------------------------
// Line matchers — name is always the last thing matched, so its 1-based
// column is `match[0].length - name.length + 1`.
// ---------------------------------------------------------------------------

type SymbolHit = { name: string; kind: string; column: number };

function hitFromMatch(
  m: RegExpExecArray,
  nameGroup: number,
  kind: string
): SymbolHit {
  const name = m[nameGroup];
  return { name, kind, column: m[0].length - name.length + 1 };
}

// TS/JS declarations.
const RE_TS_CLASS =
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/;
const RE_TS_INTERFACE =
  /^\s*(?:export\s+)?(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/;
const RE_TS_ENUM =
  /^\s*(?:export\s+)?(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/;
const RE_TS_TYPE =
  /^\s*(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)/;
const RE_TS_FUNCTION =
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/;
const RE_TS_VAR =
  /^\s*(?:export\s+)?(?:default\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/;
// Rest-of-line after a `const NAME`: arrow / function expression?
const RE_VAR_FN =
  /^\s*(?::[^=]*)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]*)?=>|[A-Za-z_$][\w$]*\s*=>)/;

// Class member heuristic: `  area(): number {`, `  get x(): T {`,
// `  handler = (req) => …` (statements like `foo(x);` do NOT match — the
// body variant needs `{`, the signature variant needs a return annotation).
const RE_METHOD_PREFIX =
  /^\s+(?!if\b|for\b|while\b|switch\b|catch\b|return\b|function\b|do\b|else\b|try\b|typeof\b|new\b|await\b|import\b|export\b|yield\b|delete\b|case\b|default\b|const\b|let\b|var\b|class\b|interface\b|type\b|enum\b)(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+|abstract\s+|override\s+|async\s+|get\s+|set\s+|\*\s*)*([A-Za-z_$][\w$]*)/;
const RE_METHOD_BODY = /^\s*(?:<[^<>]*>)?\([^)]*\)\s*(?::[^{;]*)?\{/;
const RE_METHOD_SIG = /^\s*(?:<[^<>]*>)?\([^)]*\)\s*:\s*[^;{]+;\s*$/;
const RE_METHOD_PROP =
  /^\s*(?::[^=]*)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]*)?=>|[A-Za-z_$][\w$]*\s*=>)/;

function isMemberRest(rest: string): boolean {
  return (
    RE_METHOD_BODY.test(rest) ||
    RE_METHOD_SIG.test(rest) ||
    RE_METHOD_PROP.test(rest)
  );
}

function matchTsLine(line: string): SymbolHit | undefined {
  const simple: Array<[RegExp, string]> = [
    [RE_TS_CLASS, "Class"],
    [RE_TS_INTERFACE, "Interface"],
    [RE_TS_ENUM, "Enum"],
    [RE_TS_TYPE, "Type"],
    [RE_TS_FUNCTION, "Function"],
  ];
  for (const [re, kind] of simple) {
    const m = re.exec(line);
    if (m) {
      return hitFromMatch(m, 1, kind);
    }
  }
  const v = RE_TS_VAR.exec(line);
  if (v && RE_VAR_FN.test(line.slice(v[0].length))) {
    return hitFromMatch(v, 1, "Function");
  }
  const p = RE_METHOD_PREFIX.exec(line);
  if (p && isMemberRest(line.slice(p[0].length))) {
    return hitFromMatch(p, 1, "Method");
  }
  return undefined;
}

// Python: `class Foo(Base):` / `def foo(…)` / `async def foo(…)`.
const RE_PY_CLASS = /^\s*class\s+([A-Za-z_][\w]*)/;
const RE_PY_DEF = /^\s*(?:async\s+)?def\s+([A-Za-z_][\w]*)/;

function matchPyLine(line: string): SymbolHit | undefined {
  const cls = RE_PY_CLASS.exec(line);
  if (cls) {
    return hitFromMatch(cls, 1, "Class");
  }
  const def = RE_PY_DEF.exec(line);
  return def ? hitFromMatch(def, 1, "Function") : undefined;
}

// Generic safety net: the same keyword list as the declaration heuristic in
// codeNav.ts, for languages with no dedicated pattern above.
const RE_GENERIC =
  /^\s*(?:export\s+|pub(?:lic)?\s+|private\s+|protected\s+|internal\s+|static\s+|final\s+|abstract\s+|open\s+|override\s+)*(function|class|interface|type|enum|const|let|var|def|fun|val|struct|trait|func|module|namespace|object)\s+([A-Za-z_$][\w$]*)/;
const GENERIC_KINDS: Record<string, string> = {
  function: "Function",
  fun: "Function",
  def: "Function",
  func: "Function",
  class: "Class",
  interface: "Interface",
  trait: "Interface",
  type: "Type",
  enum: "Enum",
  struct: "Struct",
  object: "Module",
  module: "Module",
  namespace: "Module",
  const: "Constant",
  val: "Constant",
  let: "Variable",
  var: "Variable",
};

function matchGenericLine(line: string): SymbolHit | undefined {
  const m = RE_GENERIC.exec(line);
  if (!m) {
    return undefined;
  }
  return hitFromMatch(m, 2, GENERIC_KINDS[m[1].toLowerCase()] || "Variable");
}

// ---------------------------------------------------------------------------
// Symbol extraction with indent-based nesting
// ---------------------------------------------------------------------------

type RawHit = SymbolHit & { line: number; indent: number };

function extractSymbols(lines: string[], ext: string): NavSymbol[] {
  const isPy = PY_EXTS.has(ext);
  const match = TS_EXTS.has(ext)
    ? matchTsLine
    : isPy
      ? matchPyLine
      : matchGenericLine;
  const raw: RawHit[] = [];
  let inBlockComment = false;
  let inDocString = false;
  for (let i = 0; i < lines.length && raw.length < MAX_SYMBOLS_PER_FILE; i += 1) {
    const text = lines[i];
    const trimmed = text.trim();
    if (inBlockComment) {
      if (trimmed.includes("*/")) {
        inBlockComment = false;
      }
      continue;
    }
    if (isPy) {
      // Crude `"""…"""` state so defs inside docstrings are ignored.
      const quotes = (trimmed.match(/"""/g) || []).length;
      if (inDocString) {
        if (quotes % 2 === 1) {
          inDocString = false;
        }
        continue;
      }
      if (quotes % 2 === 1) {
        inDocString = true;
        continue;
      }
      if (trimmed.startsWith("#")) {
        continue;
      }
    } else {
      if (trimmed.includes("/*") && !trimmed.includes("*/")) {
        inBlockComment = true;
        continue;
      }
      if (
        trimmed.startsWith("//") ||
        trimmed.startsWith("*") ||
        trimmed.startsWith("/*") ||
        trimmed.startsWith("#")
      ) {
        continue;
      }
    }
    const hit = match(text);
    if (hit) {
      raw.push({
        ...hit,
        line: i + 1,
        indent: text.length - text.trimStart().length,
      });
    }
  }
  // Nesting by indent: a symbol is a child of the closest preceding symbol
  // indented less (works for brace languages and Python alike).
  const out: NavSymbol[] = [];
  const stack: Array<{ indent: number; name: string; kind: string }> = [];
  for (const r of raw) {
    while (stack.length && stack[stack.length - 1].indent >= r.indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    out.push({
      name: r.name,
      kind:
        r.kind === "Function" && parent && parent.kind === "Class"
          ? "Method"
          : r.kind,
      line: r.line,
      column: r.column,
      depth: stack.length,
      ...(parent ? { container: parent.name } : {}),
    });
    stack.push({ indent: r.indent, name: r.name, kind: r.kind });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Word / declaration lookup
// ---------------------------------------------------------------------------

const ID_CHAR = /[\p{L}\p{N}_$]/u;

/** Whole identifier under a 1-based line/column (UTF-16), or "". */
function wordAt(lineText: string | undefined, column: number): string {
  if (!lineText) {
    return "";
  }
  let idx = Math.min(
    Math.max(0, Math.floor(column) - 1),
    Math.max(0, lineText.length - 1)
  );
  if (
    !ID_CHAR.test(lineText[idx] || "") &&
    idx > 0 &&
    ID_CHAR.test(lineText[idx - 1])
  ) {
    idx -= 1;
  }
  if (!ID_CHAR.test(lineText[idx] || "")) {
    return "";
  }
  let start = idx;
  let end = idx;
  while (start > 0 && ID_CHAR.test(lineText[start - 1])) {
    start -= 1;
  }
  while (end + 1 < lineText.length && ID_CHAR.test(lineText[end + 1])) {
    end += 1;
  }
  return lineText.slice(start, end + 1);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordRegExp(name: string): RegExp {
  return new RegExp(
    `(?<![A-Za-z0-9_$])${escapeRegExp(name)}(?![A-Za-z0-9_$])`,
    "g"
  );
}

/** Same keyword-before-name heuristic as the declaration hint in codeNav.ts. */
const DECL_KEYWORD =
  /\b(function\s*\*?|class|interface|type|enum|const|let|var|def|fun|val|struct|trait|func|module|namespace|object)\s+$/;

/** Line looks like a member definition of `name` (e.g. `  area(): number {`). */
function isMemberDefinitionLine(line: string, name: string): boolean {
  const prefix = new RegExp(
    `^\\s+(?!if\\b|for\\b|while\\b|switch\\b|catch\\b|return\\b|function\\b|do\\b|else\\b|try\\b|typeof\\b|new\\b|await\\b|import\\b|export\\b|const\\b|let\\b|var\\b|class\\b)(?:public\\s+|private\\s+|protected\\s+|static\\s+|readonly\\s+|abstract\\s+|override\\s+|async\\s+|get\\s+|set\\s+|\\*\\s*)*${escapeRegExp(name)}\\b`
  );
  const m = prefix.exec(line);
  return !!m && isMemberRest(line.slice(m[0].length));
}

/** 1-based line/column of `name`'s declaration in a file — best-effort. */
function findDeclaration(
  lines: string[],
  name: string
): { line: number; column: number } | undefined {
  const re = wordRegExp(name);
  let memberHit: { line: number; column: number } | undefined;
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i];
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (DECL_KEYWORD.test(text.slice(0, m.index))) {
        return { line: i + 1, column: m.index + 1 };
      }
      if (!memberHit && isMemberDefinitionLine(text, name)) {
        memberHit = { line: i + 1, column: m.index + 1 };
      }
    }
  }
  return memberHit;
}

// ---------------------------------------------------------------------------
// Backend
// ---------------------------------------------------------------------------

export function createParserCodeNavBackend(workspaceRoot: string): CodeNavBackend {
  const root = path.resolve(workspaceRoot || process.cwd());

  const definitionOf = (
    posPath: string,
    posLine: number,
    posColumn: number
  ): { name: string; lines: string[] } => {
    const lines = readLines(posPath) || [];
    return { name: wordAt(lines[posLine - 1], posColumn), lines };
  };

  return {
    id: "parser",

    async definition(pos) {
      try {
        const { name, lines } = definitionOf(pos.path, pos.line, pos.column);
        if (!name) {
          return [];
        }
        const local = findDeclaration(lines, name);
        if (local) {
          return [{ path: pos.path, line: local.line, column: local.column }];
        }
        for (const file of listSourceFiles(root)) {
          if (path.normalize(file) === path.normalize(pos.path)) {
            continue;
          }
          const fileLines = readLines(file);
          if (!fileLines) {
            continue;
          }
          const hit = findDeclaration(fileLines, name);
          if (hit) {
            return [{ path: file, line: hit.line, column: hit.column }];
          }
        }
        return [];
      } catch {
        return [];
      }
    },

    async references(pos, limit) {
      try {
        const { name, lines } = definitionOf(pos.path, pos.line, pos.column);
        if (!name) {
          return [];
        }
        const cap = Math.min(Math.max(1, Math.floor(limit) || 100), MAX_LOCATIONS);
        const out: NavLocation[] = [];
        const re = wordRegExp(name);
        for (const file of listSourceFiles(root)) {
          const fileLines = readLines(file);
          if (!fileLines) {
            continue;
          }
          for (let i = 0; i < fileLines.length && out.length < cap; i += 1) {
            re.lastIndex = 0;
            const m = re.exec(fileLines[i]);
            if (m) {
              out.push({ path: file, line: i + 1, column: m.index + 1 });
            }
          }
          if (out.length >= cap) {
            break;
          }
        }
        return out;
      } catch {
        return [];
      }
    },

    async implementations(pos, limit) {
      try {
        const { name, lines } = definitionOf(pos.path, pos.line, pos.column);
        if (!name) {
          return [];
        }
        const cap = Math.min(Math.max(1, Math.floor(limit) || 50), 100);
        const esc = escapeRegExp(name);
        const implRe = new RegExp(
          `\\b(?:extends|implements|inherits)\\s+${esc}\\b|\\bclass\\s+[\\w$]+\\s*\\([^)]*\\b${esc}\\b|:\\s*${esc}\\s*\\(`
        );
        const out: NavLocation[] = [];
        const re = wordRegExp(name);
        for (const file of listSourceFiles(root)) {
          const fileLines = readLines(file);
          if (!fileLines) {
            continue;
          }
          for (let i = 0; i < fileLines.length && out.length < cap; i += 1) {
            const text = fileLines[i];
            if (!implRe.test(text)) {
              continue;
            }
            re.lastIndex = 0;
            const m = re.exec(text);
            if (m) {
              out.push({ path: file, line: i + 1, column: m.index + 1 });
            }
          }
          if (out.length >= cap) {
            break;
          }
        }
        return out;
      } catch {
        return [];
      }
    },

    async hover(pos) {
      try {
        const { name, lines } = definitionOf(pos.path, pos.line, pos.column);
        if (!name) {
          return "";
        }
        let decl = findDeclaration(lines, name);
        let declLines = lines;
        if (!decl) {
          for (const file of listSourceFiles(root)) {
            const fileLines = readLines(file);
            if (!fileLines) {
              continue;
            }
            const hit = findDeclaration(fileLines, name);
            if (hit) {
              decl = hit;
              declLines = fileLines;
              break;
            }
          }
        }
        const text = decl ? (declLines[decl.line - 1] || "").trim() : "";
        return text.length > 200 ? `${text.slice(0, 197)}…` : text;
      } catch {
        return "";
      }
    },

    async workspaceSymbols(query, limit) {
      try {
        const q = String(query || "").trim().toLowerCase();
        const cap = Math.max(0, Math.floor(Number(limit)) || 0);
        if (!q || !cap) {
          return [];
        }
        type Ranked = NavSymbol & { rank: number };
        const out: Ranked[] = [];
        for (const file of listSourceFiles(root)) {
          if (out.length >= MAX_LOCATIONS) {
            break;
          }
          const fileLines = readLines(file);
          if (!fileLines) {
            continue;
          }
          for (const s of extractSymbols(fileLines, path.extname(file))) {
            const lower = s.name.toLowerCase();
            const idx = lower.indexOf(q);
            if (idx < 0) {
              continue;
            }
            out.push({
              ...s,
              path: file,
              rank: idx === 0 ? (lower === q ? 0 : 1) : 2,
            });
            if (out.length >= MAX_LOCATIONS) {
              break;
            }
          }
        }
        out.sort(
          (a, b) =>
            a.rank - b.rank ||
            (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
            (a.path! < b.path! ? -1 : a.path! > b.path! ? 1 : 0) ||
            (a.line || 0) - (b.line || 0)
        );
        return out.slice(0, cap).map(({ rank: _rank, ...s }) => s);
      } catch {
        return [];
      }
    },

    async documentSymbols(absPath) {
      try {
        const fileLines = readLines(absPath);
        if (!fileLines) {
          return [];
        }
        return extractSymbols(fileLines, path.extname(absPath)).map((s) => ({
          ...s,
          path: absPath,
        }));
      } catch {
        return [];
      }
    },

    // Renaming through regex edits is unsafe — always report "no changes"
    // (runRenameSymbol then points the model at code_nav references + edits).
    async rename() {
      return { files: [], edits: 0 };
    },
  };
}
