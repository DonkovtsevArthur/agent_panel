#!/usr/bin/env node
// docs/ui-ts-remaining-work.md §3: mark the panel modules as ES modules.
//
// For every module:
//   - `export` on the declarations that other modules read (so a bundler can
//     see the surface);
//   - `import { … } from "./owner.js"` for the names it uses from elsewhere.
//
// scripts/build-panel.js strips both (`stripModuleSyntax`) when it concatenates
// the bundle, so the emitted media/panel.js must stay byte-identical — that is
// the acceptance check for this step:
//
//   node panel-esm-marks.js --apply
//   node scripts/build-panel.js && diff <old bundle> media/panel.js   # empty
//
// Modules under lib/ (feed-time, markdown-prep, panel-state) stay dual-use
// CommonJS-guarded on purpose — tests `require()` them — so they are never
// given `export` here; imports still point at them (Node/esbuild resolve the
// named exports off `module.exports`, the same way the existing `import {
// panelState }` lines already do).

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

// The scanner reads the concatenating build (see buildScanBundle) — the
// shipping bundle is the esbuild one and keeps no source layout.
const BUNDLE = buildScanBundle();
const apply = process.argv.includes("--apply");
const NO_EXPORT = /^lib\//;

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
    const col = local - (r.text.lastIndexOf("\n", local) + 1);
    const m = r.lines[lineIdx];
    return { range: r, local: m.rawStart + Math.max(0, col - m.colShift), line: lineIdx + 1 };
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

const ranges = moduleRanges();
const source = fs.readFileSync(BUNDLE, "utf8");
const virtual = path.join(process.cwd(), "media", "panel.esm.virtual.js");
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

/** symbol -> { name, stmt, declFile } */
const decls = new Map();
const collect = (node) => {
  let stmt = null;
  let name = null;
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
    const s = node.parent && node.parent.parent;
    if (s && ts.isVariableStatement(s) && s.parent === iifeBody) {
      stmt = s;
      name = node.name.text;
    }
  } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
    if (node.parent === iifeBody) {
      stmt = node;
      name = node.name.text;
    }
  }
  if (stmt && name) {
    const sym = checker.getSymbolAtLocation(node.name);
    if (sym && !decls.has(sym)) {
      const at = locate(ranges, stmt.getStart());
      decls.set(sym, { name, stmt, declFile: at ? at.range.name : "?" });
    }
  }
  ts.forEachChild(node, collect);
};
collect(sf);

/** name -> Set<module> of the modules that reference it (excluding its own). */
const usedFrom = new Map();
const walk = (node) => {
  if (ts.isIdentifier(node)) {
    const parent = node.parent;
    const isShorthand = !!parent && ts.isShorthandPropertyAssignment(parent) && parent.name === node;
    const sym = isShorthand
      ? checker.getShorthandAssignmentValueSymbol(parent)
      : checker.getSymbolAtLocation(node);
    const d = sym && decls.get(sym);
    if (d) {
      const at = locate(ranges, node.getStart(sf));
      if (at && at.range.name !== d.declFile) {
        if (!usedFrom.has(d.name)) usedFrom.set(d.name, new Set());
        usedFrom.get(d.name).add(at.range.name);
      }
    }
  }
  ts.forEachChild(node, walk);
};
walk(sf);

// ------------------------------------------------------------------ plan
const byDecl = new Map(); // module -> [names to export]
const byUser = new Map(); // module -> Map(ownerModule -> [names to import])
for (const [, d] of decls) {
  const users = usedFrom.get(d.name);
  if (!users || !users.size) continue;
  if (!byDecl.has(d.declFile)) byDecl.set(d.declFile, new Map());
  byDecl.get(d.declFile).set(d.name, d);
  for (const user of users) {
    if (!byUser.has(user)) byUser.set(user, new Map());
    const perOwner = byUser.get(user);
    if (!perOwner.has(d.declFile)) perOwner.set(d.declFile, new Set());
    perOwner.get(d.declFile).add(d.name);
  }
}

const importPath = (owner) => (owner.startsWith("lib/") ? `./${owner}` : `./${owner}`);
const problems = [];
const edits = []; // { file, at, end, text }

for (const [file, names] of byDecl) {
  if (NO_EXPORT.test(file)) continue;
  const raw = fs.readFileSync(path.join(SRC_DIR, file), "utf8");
  for (const [name, d] of names) {
    const at = locate(ranges, d.stmt.getStart());
    const lineStart = raw.lastIndexOf("\n", at.local - 1) + 1;
    const before = raw.slice(lineStart, at.local);
    if (before.trim() !== "") {
      problems.push(`${file}: ${name} — declaration does not start its line, mark it by hand`);
      continue;
    }
    const lineEnd = raw.indexOf("\n", lineStart);
    const rawLine = raw.slice(lineStart, lineEnd === -1 ? raw.length : lineEnd);
    if (/^\s*export\s/.test(rawLine)) continue; // already marked
    edits.push({ file, at: at.local, end: at.local, text: "export " });
  }
}

for (const [file, perOwner] of byUser) {
  const raw = fs.readFileSync(path.join(SRC_DIR, file), "utf8");
  const already = new Set();
  for (const m of raw.matchAll(/import\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (name) already.add(name);
    }
  }
  const lines = [];
  for (const owner of MODULES) {
    if (!perOwner.has(owner)) continue;
    const names = [...perOwner.get(owner)]
      .filter((n) => !already.has(n))
      .sort((a, b) => a.localeCompare(b));
    if (!names.length) continue;
    lines.push(`  import { ${names.join(", ")} } from "${importPath(owner)}";`);
  }
  if (!lines.length) continue;
  // After the last import line at the head of the file (or at the very top).
  const fileLines = raw.split("\n");
  let insertAt = 0;
  for (let i = 0; i < fileLines.length; i++) {
    if (/^\s*import\s/.test(fileLines[i]) || /^\s*import["']/.test(fileLines[i])) insertAt = i + 1;
    else if (fileLines[i].trim() !== "") break;
    else if (i > 0 && !/^\s*import/.test(fileLines[i - 1])) break;
  }
  let offset = 0;
  for (let i = 0; i < insertAt; i++) offset += fileLines[i].length + 1;
  edits.push({ file, at: offset, end: offset, text: lines.join("\n") + "\n" });
}

console.log(`modules with exports to mark : ${byDecl.size}`);
console.log(`modules with imports to add  : ${byUser.size}`);
console.log(`edits                        : ${edits.length}`);
if (problems.length) {
  console.log("\nPROBLEMS (nothing written):");
  for (const p of problems) console.log(`  ! ${p}`);
  process.exit(1);
}
if (!apply) {
  for (const e of edits.slice(0, 40)) {
    console.log(`  ${e.file}@${e.at}: ${JSON.stringify(e.text.slice(0, 90))}`);
  }
  console.log("\n(dry run — pass --apply to rewrite the sources)");
  process.exit(0);
}

const byFile = new Map();
for (const e of edits) {
  if (!byFile.has(e.file)) byFile.set(e.file, []);
  byFile.get(e.file).push(e);
}
for (const [file, list] of byFile) {
  const filePath = path.join(SRC_DIR, file);
  let text = fs.readFileSync(filePath, "utf8");
  list.sort((a, b) => b.at - a.at);
  for (const e of list) text = text.slice(0, e.at) + e.text + text.slice(e.end);
  fs.writeFileSync(filePath, text, "utf8");
  console.log(`rewrote ${file}: ${list.length} edit(s)`);
}
console.log("\nverify: node scripts/build-panel.js && the bundle diff must be empty, then npm test && npm run lint");
