#!/usr/bin/env node
// Load-time hazard scan for docs/ui-ts-remaining-work.md §2.
//
// Moving `let x = …` into the writing module runs its initialiser *later* than
// before. A direct top-level read of `x` is easy to spot, but the real breakage
// comes through a call chain: `localizeStaticUi()` at load time (04) calls
// `syncAgentsRailToggleUi()` (10) which reads `agentsRailOpen` — now declared in
// 10, i.e. after the call has run.
//
// The reachability here is deliberately *synchronous*: identifiers inside a
// function passed to addEventListener do not run at load time and must not be
// counted, while an IIFE body does run and must be. So:
//
//   sync(node)   = identifiers of top-level bindings used by node, ignoring
//                  nested function bodies except immediately-invoked ones
//   direct(name) = sync(the declaration of the top-level binding `name`)
//   reach(start) = sync(start)  ∪  direct(every binding in it), transitively
//   hazard       = a load-time statement in module A reaches a binding declared
//                  in module B with index(B) > index(A)  →  TDZ
//
// Output: one line per (statement, binding).

const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const {
  MODULES,
  SRC_DIR,
  WRAP_PREFIX,
  buildScanBundle,
  stripModuleSyntax,
} = require(path.join(process.cwd(), "scripts", "build-panel"));

// The scanners read the concatenating build (see buildScanBundle) — the
// shipping bundle is the esbuild one and keeps no source layout.
const BUNDLE = buildScanBundle();

// ---------------------------------------------------------- offset mapping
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

function locate(ranges, offset) {
  for (const r of ranges) {
    if (offset < r.start || offset >= r.end) continue;
    const local = offset - r.start;
    const lineIdx = r.text.slice(0, local).split("\n").length - 1;
    return { range: r, line: lineIdx + 1 };
  }
  return null;
}

function findIifeBody(sf) {
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isCallExpression(st.expression)) continue;
    let callee = st.expression.expression;
    while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
    if (ts.isFunctionExpression(callee) && callee.body) return callee.body;
  }
  return null;
}

const isFnLike = (n) =>
  ts.isFunctionDeclaration(n) ||
  ts.isFunctionExpression(n) ||
  ts.isArrowFunction(n) ||
  ts.isClassDeclaration(n) ||
  ts.isClassExpression(n) ||
  ts.isMethodDeclaration(n) ||
  ts.isConstructorDeclaration(n) ||
  ts.isGetAccessorDeclaration(n) ||
  ts.isSetAccessorDeclaration(n);

/** `(() => { … })()` / `(function () { … })()` — the body runs right away. */
function isImmediatelyInvoked(fn) {
  let p = fn.parent;
  while (p && ts.isParenthesizedExpression(p)) p = p.parent;
  return !!p && ts.isCallExpression(p) && (p.expression === fn || p.expression === fn.parent);
}

function analyze(ranges) {
  const source = fs.readFileSync(BUNDLE, "utf8");
  const virtual = path.join(process.cwd(), "media", "panel.risk.virtual.js");
  const base = ts.createCompilerHost({ allowJs: true, noEmit: true });
  const program = ts.createProgram({
    rootNames: [virtual],
    options: { allowJs: true, checkJs: false, noEmit: true, target: ts.ScriptTarget.ES2022 },
    host: {
      ...base,
      getSourceFile: (n, lang) =>
        n === virtual ? ts.createSourceFile(n, source, lang, true) : base.getSourceFile(n, lang),
      fileExists: (n) => n === virtual || base.fileExists(n),
      readFile: (n) => (n === virtual ? source : base.readFile(n)),
      writeFile: () => {},
    },
  });
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(virtual);
  const iifeBody = findIifeBody(sf);

  /** top-level symbol -> { name, stmt } where stmt is the declaration statement */
  const decls = new Map();
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const stmt = node.parent && node.parent.parent;
      if (stmt && ts.isVariableStatement(stmt) && stmt.parent === iifeBody) {
        const sym = checker.getSymbolAtLocation(node.name);
        if (sym) decls.set(sym, { name: node.name.text, stmt });
      }
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
      if (node.parent === iifeBody) {
        const sym = checker.getSymbolAtLocation(node.name);
        if (sym) decls.set(sym, { name: node.name.text, stmt: node });
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  const nameAt = (node) => {
    const parent = node.parent;
    const isShorthand = !!parent && ts.isShorthandPropertyAssignment(parent) && parent.name === node;
    const sym = isShorthand
      ? checker.getShorthandAssignmentValueSymbol(parent)
      : checker.getSymbolAtLocation(node);
    const d = sym && decls.get(sym);
    return d ? d.name : null;
  };

  /** Top-level binding names used while `root` runs synchronously. */
  const syncMentions = (root) => {
    const out = new Set();
    const visit = (node) => {
      if (node !== root && isFnLike(node)) {
        // A nested function body only runs when called — unless it is an IIFE.
        if (!isImmediatelyInvoked(node)) return;
      }
      if (ts.isIdentifier(node)) {
        const name = nameAt(node);
        if (name) out.add(name);
      }
      ts.forEachChild(node, visit);
    };
    visit(root);
    out.delete(rootName(root) || "");
    return out;
  };

  const rootName = (node) => {
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
      return node.name.text;
    }
    return null;
  };

  // direct(name) for every top-level binding, plus every load-time statement.
  const direct = new Map();
  for (const [, d] of decls) {
    direct.set(d.name, syncMentions(d.stmt));
  }
  const statements = [];
  for (const st of iifeBody.statements) {
    // A declaration runs nothing but its initialiser (already in `direct`), and
    // a function/class body only runs when called — neither is load-time code.
    if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) continue;
    // Declarations do not execute anything except their initialiser, which is
    // already covered by `direct`; everything else is load-time code.
    const key = `@${st.getStart()}`;
    const names = syncMentions(st);
    if (!names.size) continue;
    const at = locate(ranges, st.getStart());
    statements.push({
      key,
      file: at ? at.range.name : "?",
      line: at ? at.line : 0,
      direct: names,
    });
    direct.set(key, names);
  }

  const closure = (start) => {
    const seen = new Set();
    const stack = [...(direct.get(start) || [])];
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of direct.get(cur) || []) stack.push(nxt);
    }
    return seen;
  };

  return { statements: statements.map((s) => ({ ...s, reach: closure(s.key) })) };
}

const ranges = moduleRanges();
const { statements } = analyze(ranges);
const modIndex = new Map(MODULES.map((n, i) => [n, i]));

// Where is each top-level binding declared now (module + line)?
const declWhere = new Map();
for (const name of MODULES) {
  const stripped = stripModuleSyntax(fs.readFileSync(path.join(SRC_DIR, name), "utf8")).text;
  const sf2 = ts.createSourceFile("x.js", stripped, ts.ScriptTarget.ES2022, true);
  for (const st of sf2.statements) {
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) {
          declWhere.set(d.name.text, {
            file: name,
            line: sf2.getLineAndCharacterOfPosition(st.getStart()).line + 1,
          });
        }
      }
    } else if (ts.isClassDeclaration(st) && st.name) {
      declWhere.set(st.name.text, {
        file: name,
        line: sf2.getLineAndCharacterOfPosition(st.getStart()).line + 1,
      });
    }
  }
}

const hazards = [];
for (const st of statements) {
  const a = modIndex.get(st.file);
  for (const n of st.reach) {
    const d = declWhere.get(n);
    if (!d) continue;
    const b = modIndex.get(d.file);
    if (b > a) hazards.push({ stmt: st, name: n, decl: d, gap: b - a });
  }
}
hazards.sort((x, y) => x.gap - y.gap || x.stmt.file.localeCompare(y.stmt.file));
console.log(`load-time statements with synchronous reach: ${statements.length}`);
console.log(`hazards (read before declaration): ${hazards.length}\n`);
for (const h of hazards) {
  console.log(
    `  ${h.stmt.file}:${h.stmt.line} runs before \`${h.name}\` (${h.decl.file}:${h.decl.line})`
  );
}
