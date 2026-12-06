#!/usr/bin/env node
// Scope-aware migration of the panel's shared mutable state
// (docs/ui-ts-module-plan.md, phase 3).
//
// media/src/panel/02-dom-refs.js and 04-i18n-apply.js declare ~133 top-level
// `let` bindings that are read *and rebound* from many modules at once
// (`editingUserText` alone is written from 7 files). ES modules forbid
// reassigning an imported binding, so those cannot simply become `export let` —
// they have to move onto a shared store object.
//
// The rewrite `name` -> `state.name` is only safe at *free* reference sites: a
// local variable or parameter with the same name inside some function must be
// left alone. Regexes cannot tell those apart (this repo has already been
// bitten by one breaking on a `/:\/\//` regex literal), so this script resolves
// symbols with the TypeScript compiler: an identifier is rewritten only when
// its symbol is exactly one of the top-level state declarations.
//
// Usage:
//   node scripts/panel-state-migrate.js            # dry run: report only
//   node scripts/panel-state-migrate.js --apply    # rewrite the sources
//
// --apply is destructive to media/src/panel/*.js. It also creates
// media/src/panel/lib/panel-state.js and inserts an import line into every
// module that uses the store. Afterwards run `npm test` (incl. the DOM smoke)
// and `npm run lint`, and re-run the dry run — it must report zero shared
// bindings left.

const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const { MODULES, SRC_DIR, stripModuleSyntax } = require("./build-panel");

const ROOT = path.join(__dirname, "..");
const BUNDLE = path.join(ROOT, "media", "panel.js");
const STORE_MODULE = "lib/panel-state.js";
const STORE_NAME = "state";
const IMPORT_LINE = `  import { ${STORE_NAME} } from "./lib/panel-state.js";`;

const apply = process.argv.includes("--apply");

// ------------------------------------------------------------ offset mapping

/**
 * Byte range of every module inside the bundle, plus an exact map from a
 * position in the bundle back to the same position in the source file. The
 * ES-module shim can drop or rewrite lines, so the map is built per line.
 */
function moduleRanges() {
  const ranges = [];
  let offset = 0;
  for (const name of MODULES) {
    const raw = fs.readFileSync(path.join(SRC_DIR, name), "utf8");
    const { text, lineMap } = stripModuleSyntax(raw);
    const rawLines = raw.split("\n");
    let cursor = 0;
    const rawLineStart = rawLines.map((l) => {
      const at = cursor;
      cursor += l.length + 1;
      return at;
    });
    const lines = text.split("\n").map((strippedLine, i) => {
      const rawIdx = (lineMap[i] === undefined ? i + 1 : lineMap[i]) - 1;
      return {
        rawStart: rawLineStart[rawIdx],
        colShift: rawLines[rawIdx].length - strippedLine.length,
      };
    });
    ranges.push({ name, start: offset, end: offset + text.length, text, lines });
    offset += text.length;
  }
  return ranges;
}

/** Bundle offset -> the same spot in the module's own source file. */
function locate(ranges, offset) {
  for (const r of ranges) {
    if (offset < r.start || offset >= r.end) continue;
    const local = offset - r.start;
    const lineIdx = r.text.slice(0, local).split("\n").length - 1;
    const col = local - (r.text.lastIndexOf("\n", local) + 1);
    const m = r.lines[lineIdx];
    return {
      range: r,
      local: m.rawStart + Math.max(0, col - m.colShift),
      line: lineIdx + 1,
      col: col + 1,
    };
  }
  return null;
}

// ------------------------------------------------------------- TS analysis

function analyze(ranges) {
  const source = fs.readFileSync(BUNDLE, "utf8");
  const virtual = path.join(ROOT, "media", "panel.state-migrate.virtual.js");
  const base = ts.createCompilerHost({ allowJs: true, noEmit: true });
  const program = ts.createProgram({
    rootNames: [virtual],
    options: {
      allowJs: true,
      checkJs: false,
      noEmit: true,
      target: ts.ScriptTarget.ES2022,
    },
    host: {
      ...base,
      getSourceFile: (n, lang) =>
        n === virtual
          ? ts.createSourceFile(n, source, lang, true)
          : base.getSourceFile(n, lang),
      fileExists: (n) => n === virtual || base.fileExists(n),
      readFile: (n) => (n === virtual ? source : base.readFile(n)),
      writeFile: () => {},
    },
  });
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(virtual);
  if (!sf) throw new Error("virtual source file was not created");

  // Top-level `let`/`const` declarations living directly inside the shared IIFE.
  // `let x = 1` there is a VariableStatement whose parent is the IIFE's Block;
  // anything nested deeper is a function local and must be ignored.
  const decls = new Map(); // name -> symbol
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const stmt = node.parent && node.parent.parent;
      if (stmt && stmt.parent && ts.isBlock(stmt.parent)) {
        const sym = checker.getSymbolAtLocation(node.name);
        if (sym) decls.set(node.name.text, sym);
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  const symbols = new Set(decls.values());
  /** name -> [{ file, line, col, isDecl, start, end }] */
  const refs = new Map();
  const walk = (node) => {
    if (ts.isIdentifier(node)) {
      const sym = checker.getSymbolAtLocation(node);
      if (sym && symbols.has(sym)) {
        const at = locate(ranges, node.getStart(sf));
        if (at) {
          const isDecl =
            node.parent && ts.isVariableDeclaration(node.parent) && node.parent.name === node;
          if (!refs.has(node.text)) refs.set(node.text, []);
          refs.get(node.text).push({
            file: at.range.name,
            line: at.line,
            col: at.col,
            isDecl,
            start: at.local,
            end: at.local + node.getWidth(sf),
          });
        }
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);

  return { refs };
}

// ------------------------------------------------------------------ report

const ranges = moduleRanges();
const { refs } = analyze(ranges);

const shared = [];
const owned = [];
for (const [name, users] of refs) {
  (new Set(users.map((u) => u.file)).size > 1 ? shared : owned).push(name);
}
shared.sort();
owned.sort();

console.log(`state bindings found     : ${refs.size}`);
console.log(`  shared across modules  : ${shared.length}  -> move onto the store`);
console.log(`  used in one module     : ${owned.length}  -> can stay where they are`);

const perFile = new Map();
for (const name of shared) {
  for (const u of refs.get(name)) {
    if (u.isDecl) continue;
    perFile.set(u.file, (perFile.get(u.file) || 0) + 1);
  }
}
console.log("\nrewrite sites per module:");
for (const [file, n] of [...perFile.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${file.padEnd(32)} ${n}`);
}
console.log(`  ${"TOTAL".padEnd(32)} ${[...perFile.values()].reduce((a, b) => a + b, 0)}`);

if (!apply) {
  console.log("\n(dry run — pass --apply to rewrite the sources)");
  process.exit(0);
}

// ------------------------------------------------------------------- apply

fs.mkdirSync(path.dirname(path.join(SRC_DIR, STORE_MODULE)), { recursive: true });
fs.writeFileSync(
  path.join(SRC_DIR, STORE_MODULE),
  [
    "",
    "  /**",
    "   * Shared mutable panel state (docs/ui-ts-module-plan.md, phase 3).",
    "   *",
    "   * The panel used to keep this state in top-level `let` bindings spread over",
    "   * 02-dom-refs.js and 04-i18n-apply.js and rebound from many modules at once.",
    "   * ES modules cannot reassign an imported binding, so the state lives on one",
    "   * object that every module reads and writes through.",
    "   */",
    `  const ${STORE_NAME} = {};`,
    "",
    '  if (typeof module !== "undefined" && module.exports) {',
    `    module.exports = { ${STORE_NAME} };`,
    "  }",
    "",
  ].join("\n")
);

const touched = new Map();
for (const name of shared) {
  for (const u of refs.get(name)) {
    if (!touched.has(u.file)) touched.set(u.file, []);
    touched.get(u.file).push({ ...u, name });
  }
}

for (const [file, sites] of touched) {
  const filePath = path.join(SRC_DIR, file);
  let text = fs.readFileSync(filePath, "utf8");
  sites.sort((a, b) => b.start - a.start); // keep earlier offsets valid
  let needsImport = false;
  for (const s of sites) {
    if (s.isDecl) {
      // `  let name = init;` -> `  state.name = init;`
      const lineStart = text.lastIndexOf("\n", s.start - 1) + 1;
      const decl = /(\s*)(?:let|const|var)\s+$/.exec(text.slice(lineStart, s.start));
      if (!decl) continue;
      text = text.slice(0, lineStart) + decl[1] + `${STORE_NAME}.${s.name}` + text.slice(s.end);
    } else {
      text = text.slice(0, s.start) + `${STORE_NAME}.${s.name}` + text.slice(s.end);
    }
    needsImport = true;
  }
  if (needsImport && !text.includes(IMPORT_LINE.trim())) {
    text = IMPORT_LINE + "\n" + text;
  }
  fs.writeFileSync(filePath, text, "utf8");
  console.log(`rewrote ${file}: ${sites.length} site(s)`);
}

console.log(`\nwrote ${STORE_MODULE} with ${shared.length} fields`);
console.log("verify: node scripts/build-panel.js && npm test && npm run lint");
console.log("then:   node scripts/panel-state-migrate.js   # must report 0 shared");
