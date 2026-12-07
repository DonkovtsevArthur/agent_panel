#!/usr/bin/env node
// Scope-aware migration of the panel's shared mutable state
// (docs/ui-ts-module-plan.md, phase 3).
//
// media/src/panel/02-dom-refs.js and 04-i18n-apply.js declare the panel's
// top-level state as `let` bindings that are read *and rebound* from several
// modules at once (`editingUserText` alone is written from 6 files). ES modules
// forbid reassigning an imported binding, so those cannot become `export let` —
// they have to move onto a shared store object.
//
// Only *those* go to the store. Shared `const` (the DOM refs) and `function`
// declarations can never be rebound, and a `let` that is written from exactly
// one module can later move into that module and be exported from there — for
// both, plain `export`/`import` is enough and the store would only add noise.
// The report and `--apply` therefore split the bindings into four buckets and
// rewrite the store bucket only.
//
// The rewrite `name` -> `panelState.name` is only safe at *free* reference
// sites: a local variable or parameter with the same name inside some function
// must be left alone. Regexes cannot tell those apart (this repo has already
// been bitten by one breaking on a `/:\/\//` regex literal), so this script
// resolves symbols with the TypeScript compiler: an identifier is rewritten
// only when its symbol is exactly one of the top-level state declarations.
// Shorthand object properties (`{ name }`) are expanded to `name:
// panelState.name`, since the bare name would otherwise keep pointing at a
// binding that no longer exists.
//
// The store identifier is `panelState`, NOT `state`: 01-bootstrap-i18n.js:22
// declares `const state = host.getState()` (the persisted UI state) and seven
// more functions shadow that name locally.
//
// Usage:
//   node scripts/panel-state-migrate.js            # dry run: report only
//   node scripts/panel-state-migrate.js --apply    # rewrite the sources
//
// --apply is destructive to media/src/panel/*.js. It also creates
// media/src/panel/lib/panel-state.js (which must then be listed in MODULES in
// scripts/build-panel.js, before the first module that touches the store) and
// inserts an import line into every module that uses the store. Afterwards run
// `node scripts/build-panel.js`, `npm test` (incl. the DOM smoke) and
// `npm run lint`, and re-run the dry run — it must report zero shared bindings
// that are rebound from several modules.

const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const { MODULES, SRC_DIR, WRAP_PREFIX, buildScanBundle, stripModuleSyntax } = require("./build-panel");

const ROOT = path.join(__dirname, "..");
// The scanners read the concatenating build (see buildScanBundle) — the
// shipping bundle is the esbuild one and keeps no source layout.
const BUNDLE = buildScanBundle();
const STORE_MODULE = "lib/panel-state.js";
const STORE_NAME = "panelState";
const IMPORT_LINE = `  import { ${STORE_NAME} } from "./${STORE_MODULE}";`;

const apply = process.argv.includes("--apply");

// ------------------------------------------------------------ offset mapping

/**
 * Byte range of every module inside the bundle, plus an exact map from a
 * position in the bundle back to the same position in the source file. The
 * ES-module shim can drop or rewrite lines, so the map is built per line.
 */
function moduleRanges() {
  const ranges = [];
  let offset = WRAP_PREFIX.length;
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

/** `(function () { … })();` body — the scope every module shares. */
function findIifeBody(sf) {
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isCallExpression(st.expression)) continue;
    let callee = st.expression.expression;
    while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
    if (ts.isFunctionExpression(callee) && callee.body) return callee.body;
  }
  return null;
}

/** `let` / `const` / `var` of a VariableDeclarationList. */
function varKind(list) {
  if (list.flags & ts.NodeFlags.Let) return "let";
  if (list.flags & ts.NodeFlags.Const) return "const";
  return "var";
}

const ASSIGN_OPERATORS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

/**
 * Does this identifier *rebind* its variable (assignment target), as opposed to
 * merely reading it or mutating the object it points at? `a = 1`, `a += 1`,
 * `a++`, `[a] = xs`, `({ a } = o)`, `for (a of xs)` count; `a.b = 1` and
 * `a[i] = 1` are mutations of the value and do not.
 */
function isRebind(node) {
  let n = node;
  for (let p = n.parent; p; n = p, p = n.parent) {
    if (ts.isBinaryExpression(p)) {
      if (p.left !== n) return false;
      return ASSIGN_OPERATORS.has(p.operatorToken.kind);
    }
    if (ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) {
      return p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken;
    }
    if (ts.isForInStatement(p) || ts.isForOfStatement(p)) return p.initializer === n;
    // Destructuring assignment target — walk further up to the assignment.
    if (
      ts.isArrayLiteralExpression(p) ||
      ts.isObjectLiteralExpression(p) ||
      ts.isSpreadElement(p) ||
      ts.isPropertyAssignment(p) ||
      ts.isShorthandPropertyAssignment(p) ||
      ts.isParenthesizedExpression(p)
    ) {
      continue;
    }
    return false;
  }
  return false;
}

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

  const iifeBody = findIifeBody(sf);
  if (!iifeBody) throw new Error("no `(function () { … })();` found in media/panel.js");

  // Declarations living *directly* inside the shared IIFE. Anything nested
  // deeper is a function local and must be ignored — including locals that
  // shadow one of these names.
  /** symbol -> { name, kind, declNodes } */
  const decls = new Map();
  const noteDecl = (node, kind) => {
    const sym = checker.getSymbolAtLocation(node.name);
    if (!sym) return;
    const prev = decls.get(sym);
    if (prev) prev.declNodes.push(node);
    else decls.set(sym, { name: node.name.text, kind, declNodes: [node] });
  };
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const stmt = node.parent && node.parent.parent;
      if (stmt && ts.isVariableStatement(stmt) && stmt.parent === iifeBody) {
        noteDecl(node, varKind(node.parent));
      }
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
      if (node.parent === iifeBody) {
        noteDecl(node, ts.isFunctionDeclaration(node) ? "function" : "class");
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  /** symbol -> [ { file, line, col, start, end, isDecl, isRebind, isShorthand } ] */
  const refs = new Map();
  const walk = (node) => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const isDecl = !!parent && ts.isVariableDeclaration(parent) && parent.name === node;
      const isShorthand =
        !!parent && ts.isShorthandPropertyAssignment(parent) && parent.name === node;
      // `{ name }` resolves to the *property* symbol of that object literal;
      // the value it copies is the variable behind it, and that is the one that
      // has to be rewritten. (A plain `getSymbolAtLocation` silently misses
      // those sites and leaves a dangling bare name behind.)
      const sym = isShorthand
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node);
      const decl = sym && decls.get(sym);
      if (decl) {
        // A shorthand property is rewritten as a whole (`{ name }` becomes
        // `{ name: panelState.name }`), so its span is the rewrite range.
        const span = isShorthand ? parent : node;
        const at = locate(ranges, span.getStart(sf));
        if (at) {
          if (!refs.has(sym)) refs.set(sym, []);
          refs.get(sym).push({
            file: at.range.name,
            line: at.line,
            col: at.col,
            isDecl,
            isRebind: !isDecl && isRebind(node),
            isShorthand,
            start: at.local,
            end: at.local + span.getWidth(sf),
          });
        }
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);

  const bindings = [];
  for (const [sym, decl] of decls) {
    const sites = refs.get(sym) || [];
    bindings.push({ sym, ...decl, sites });
  }
  return { bindings };
}

// ------------------------------------------------------------------ report

const ranges = moduleRanges();
const { bindings } = analyze(ranges);

/** Files that reference the binding at all. */
const usedIn = (b) => new Set(b.sites.map((s) => s.file));
/** Files that *rebind* it (declaration does not count: one module always has it). */
const reboundIn = (b) => new Set(b.sites.filter((s) => s.isRebind).map((s) => s.file));

const store = [];
const sharedSingleWriter = [];
const sharedReadOnly = [];
const local = [];
for (const b of bindings) {
  const used = usedIn(b);
  const rebound = reboundIn(b);
  if (rebound.size >= 2) store.push(b);
  else if (used.size <= 1) local.push(b);
  else if (rebound.size === 1) sharedSingleWriter.push(b);
  else sharedReadOnly.push(b);
}
const byName = (a, b) => a.name.localeCompare(b.name);
store.sort(byName);
sharedSingleWriter.sort(byName);
sharedReadOnly.sort(byName);
local.sort(byName);

console.log(`top-level IIFE bindings           : ${bindings.length}`);
console.log(
  `  rebound from 2+ modules          : ${store.length}  -> move onto the store (${STORE_NAME})`
);
console.log(
  `  shared, rebound from 1 module    : ${sharedSingleWriter.length}  -> export/import later (move the binding into the writing module)`
);
console.log(
  `  shared, never rebound            : ${sharedReadOnly.length}  -> export/import later (const / function / read-only let)`
);
console.log(`  used in one module               : ${local.length}  -> can stay where they are`);

if (store.length) {
  console.log("\nstore bindings (rebound from 2+ modules):");
  for (const b of store) {
    console.log(`  ${b.name.padEnd(30)} ${b.kind} written in [${[...reboundIn(b)].join(", ")}]`);
  }
}

const perFile = new Map();
for (const b of store) {
  for (const u of b.sites) {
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

// ------------------------------------------------------------------ checks

// Nothing is written until every rewrite site is known to be mechanical: a
// declaration the script cannot turn into `panelState.name = init` would leave
// a half-migrated binding behind, which is worse than not migrating at all.
const problems = [];
for (const b of store) {
  if (b.kind === "function" || b.kind === "class") {
    problems.push(
      `${b.name}: a ${b.kind} declaration cannot be moved onto the store — split it by hand`
    );
    continue;
  }
  for (const d of b.declNodes) {
    // `let a = 1, b = 2` cannot be rewritten mechanically: dropping the
    // keywords would turn the rest into a comma expression that assigns to an
    // undeclared name. `let name;` is fine — it becomes `panelState.name;`,
    // which reads back as `undefined` just like the binding did.
    if (d.parent.declarations.length > 1) {
      problems.push(
        `${b.name}: several names in one declaration list — split it by hand (line: ${d.parent.parent
          .getText()
          .trim()
          .slice(0, 60)})`
      );
    }
  }
}
if (problems.length) {
  console.error("\nrefusing to apply — these sites are not mechanical:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

// ------------------------------------------------------------------- apply

const storePath = path.join(SRC_DIR, STORE_MODULE);
fs.mkdirSync(path.dirname(storePath), { recursive: true });
fs.writeFileSync(
  storePath,
  [
    "",
    "  /**",
    "   * Shared mutable panel state (docs/ui-ts-module-plan.md, phase 3).",
    "   *",
    "   * The panel used to keep this state in top-level `let` bindings spread over",
    "   * 02-dom-refs.js and 04-i18n-apply.js and rebound from several modules at",
    "   * once. ES modules cannot reassign an imported binding, so those live on one",
    "   * object that every module reads and writes through. Bindings that are",
    "   * rebound from a single module (and everything `const`) stay where they are",
    "   * and move to plain `export`/`import` later — the store only holds what",
    "   * `export let` cannot express.",
    "   *",
    "   * The name is `panelState` on purpose: `state` is 01-bootstrap-i18n.js'",
    "   * persisted-UI-state object and is shadowed by seven locals. This module has",
    "   * to be concatenated ahead of every fragment that assigns `panelState.x = …`",
    "   * at load time (02-dom-refs.js, 04-i18n-apply.js) — the object must exist",
    "   * before the first of those statements runs.",
    "   */",
    "  /** @type {Record<string, any>} */",
    `  const ${STORE_NAME} = {};`,
    "",
    '  if (typeof module !== "undefined" && module.exports) {',
    `    module.exports = { ${STORE_NAME} };`,
    "  }",
    "",
  ].join("\n")
);
console.log(`\nwrote ${STORE_MODULE}`);

const touched = new Map();
for (const b of store) {
  for (const u of b.sites) {
    if (!touched.has(u.file)) touched.set(u.file, []);
    touched.get(u.file).push({ ...u, name: b.name });
  }
}

for (const [file, sites] of touched) {
  const filePath = path.join(SRC_DIR, file);
  let text = fs.readFileSync(filePath, "utf8");
  sites.sort((a, b) => b.start - a.start); // keep earlier offsets valid
  let needsImport = false;
  for (const s of sites) {
    if (s.isDecl) {
      // `  let name = init;` -> `  panelState.name = init;`
      const lineStart = text.lastIndexOf("\n", s.start - 1) + 1;
      const decl = /(\s*)(?:export\s+)?(?:let|const|var)\s+$/.exec(text.slice(lineStart, s.start));
      if (!decl) {
        throw new Error(`cannot rewrite the declaration of ${s.name} at ${file}:${s.line}`);
      }
      text = text.slice(0, lineStart) + decl[1] + `${STORE_NAME}.${s.name}` + text.slice(s.end);
    } else if (s.isShorthand) {
      // `{ name }` -> `{ name: panelState.name }` (the bare name would be gone).
      text =
        text.slice(0, s.start) + `${s.name}: ${STORE_NAME}.${s.name}` + text.slice(s.end);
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

console.log(`\n${store.length} binding(s) moved onto ${STORE_NAME}.`);
if (!MODULES.includes(STORE_MODULE)) {
  console.log(
    `IMPORTANT: add "${STORE_MODULE}" to MODULES in scripts/build-panel.js, ` +
      "before the first module that touches the store."
  );
}
console.log("verify: node scripts/build-panel.js && npm test && npm run lint");
console.log("then:   node scripts/panel-state-migrate.js   # must report 0 rebound from 2+ modules");
