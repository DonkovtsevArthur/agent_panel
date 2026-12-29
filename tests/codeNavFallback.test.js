const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createParserCodeNavBackend,
} = require("../out/codeNavFallback.js");
const { createCodeNavTool } = require("../out/codeNav.js");

function tmpWorkspace(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-navfallback-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split("/"));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

const TS_SAMPLE = [
  "export interface Shape {", // 1
  "  area(): number;", // 2
  "}", // 3
  "", // 4
  "export class Circle implements Shape {", // 5
  "  constructor(radius: number) {", // 6
  "    this.radius = radius;", // 7
  "  }", // 8
  "  area(): number {", // 9
  "    return 3 * this.radius;", // 10
  "  }", // 11
  "}", // 12
  "", // 13
  "export const makeCircle = (r: number) => new Circle(r);", // 14
  "", // 15
  "export function fooBar(n: number) {", // 16
  "  return n * 2;", // 17
  "}", // 18
].join("\n");

const PY_SAMPLE = [
  "class Animal:", // 1
  '    """Docs', // 2
  "    def notReal(self):", // 3 (inside docstring — must be ignored)
  '    """', // 4
  "    def speak(self):", // 5
  "        return 42", // 6
  "", // 7
  "def feed(animal):", // 8
  "    animal.speak()", // 9
].join("\n");

function byName(symbols, name) {
  return symbols.filter((s) => s.name === name);
}

// ---------------------------------------------------------------------------
// documentSymbols
// ---------------------------------------------------------------------------

test("documentSymbols: TS kinds, lines, columns and nesting depth", async () => {
  const root = tmpWorkspace({ "src/sample.ts": TS_SAMPLE });
  const backend = createParserCodeNavBackend(root);
  const abs = path.join(root, "src", "sample.ts");
  const symbols = await backend.documentSymbols(abs);

  const shape = byName(symbols, "Shape");
  assert.equal(shape.length, 1);
  assert.deepEqual(
    { kind: shape[0].kind, line: shape[0].line, column: shape[0].column, depth: shape[0].depth },
    { kind: "Interface", line: 1, column: 18, depth: 0 }
  );
  assert.equal(shape[0].container, undefined);
  assert.equal(shape[0].path, abs);

  const circle = byName(symbols, "Circle");
  assert.equal(circle.length, 1);
  assert.deepEqual(
    { kind: circle[0].kind, line: circle[0].line, depth: circle[0].depth },
    { kind: "Class", line: 5, depth: 0 }
  );

  // Methods nest one level deep, with their class as container.
  const areas = byName(symbols, "area");
  assert.equal(areas.length, 2);
  assert.deepEqual(
    areas.map((s) => ({ kind: s.kind, line: s.line, column: s.column, depth: s.depth, container: s.container })),
    [
      { kind: "Method", line: 2, column: 3, depth: 1, container: "Shape" },
      { kind: "Method", line: 9, column: 3, depth: 1, container: "Circle" },
    ]
  );
  const ctor = byName(symbols, "constructor");
  assert.equal(ctor.length, 1);
  assert.equal(ctor[0].depth, 1);
  assert.equal(ctor[0].container, "Circle");

  const make = byName(symbols, "makeCircle");
  assert.equal(make.length, 1);
  assert.deepEqual(
    { kind: make[0].kind, line: make[0].line, column: make[0].column, depth: make[0].depth },
    { kind: "Function", line: 14, column: 14, depth: 0 }
  );

  const foo = byName(symbols, "fooBar");
  assert.equal(foo.length, 1);
  assert.deepEqual(
    { kind: foo[0].kind, line: foo[0].line, column: foo[0].column, depth: foo[0].depth },
    { kind: "Function", line: 16, column: 17, depth: 0 }
  );
});

test("documentSymbols: Python defs/classes, docstrings skipped", async () => {
  const root = tmpWorkspace({ "src/mod.py": PY_SAMPLE });
  const backend = createParserCodeNavBackend(root);
  const symbols = await backend.documentSymbols(path.join(root, "src", "mod.py"));

  const animal = byName(symbols, "Animal");
  assert.equal(animal.length, 1);
  assert.deepEqual(
    { kind: animal[0].kind, line: animal[0].line, depth: animal[0].depth },
    { kind: "Class", line: 1, depth: 0 }
  );

  const speak = byName(symbols, "speak");
  assert.equal(speak.length, 1);
  assert.deepEqual(
    { kind: speak[0].kind, line: speak[0].line, depth: speak[0].depth, container: speak[0].container },
    { kind: "Method", line: 5, depth: 1, container: "Animal" }
  );

  const feed = byName(symbols, "feed");
  assert.equal(feed.length, 1);
  assert.deepEqual(
    { kind: feed[0].kind, line: feed[0].line, depth: feed[0].depth },
    { kind: "Function", line: 8, depth: 0 }
  );

  // A def inside a docstring must not be reported.
  assert.equal(byName(symbols, "notReal").length, 0);
});

// ---------------------------------------------------------------------------
// workspaceSymbols
// ---------------------------------------------------------------------------

test("workspaceSymbols: substring match across files, skips node_modules", async () => {
  const root = tmpWorkspace({
    "src/a.ts": "export function fooBar() {}\n",
    "src/nested/b.ts": "export function fooBar(n) {\n  return n;\n}\n",
    "node_modules/lib.js": "function fooHidden() {}\n",
  });
  const backend = createParserCodeNavBackend(root);
  const found = await backend.workspaceSymbols("foo", 10);

  assert.equal(found.length, 2);
  assert.ok(found.every((s) => s.name === "fooBar"));
  const paths = found.map((s) => path.relative(root, s.path).split(path.sep).join("/")).sort();
  assert.deepEqual(paths, ["src/a.ts", "src/nested/b.ts"]);
  assert.ok(found.every((s) => s.line === 1));
  assert.ok(!found.some((s) => s.name.includes("Hidden")));
});

test("workspaceSymbols: respects the limit", async () => {
  const lines = [];
  for (let i = 1; i <= 50; i += 1) {
    lines.push(`export function sym${String(i).padStart(2, "0")}() {}`);
  }
  const root = tmpWorkspace({ "src/many.ts": lines.join("\n") });
  const backend = createParserCodeNavBackend(root);

  assert.equal((await backend.workspaceSymbols("sym", 10)).length, 10);
  assert.equal((await backend.workspaceSymbols("sym", 50)).length, 50);
});

// ---------------------------------------------------------------------------
// definition / references / implementations / hover
// ---------------------------------------------------------------------------

const USE_SAMPLE = [
  'import { fooBar } from "./a";', // 1
  "export function run() {", // 2
  "  return fooBar(1);", // 3
  "}", // 4
].join("\n");

const IMPL_SAMPLE = [
  "export class Base {}",
  "export class Sub extends Base {}",
].join("\n");

function lookupWorkspace() {
  return tmpWorkspace({
    "src/a.ts": "export function fooBar() {}\n",
    "src/impl.ts": IMPL_SAMPLE + "\n",
    "src/use.ts": USE_SAMPLE + "\n",
  });
}

test("definition by name: first declaration, best-effort", async () => {
  const root = lookupWorkspace();
  const backend = createParserCodeNavBackend(root);
  const useAbs = path.join(root, "src", "use.ts");

  const locs = await backend.definition({ path: useAbs, line: 3, column: 10 });
  assert.equal(locs.length, 1);
  assert.deepEqual(locs[0], {
    path: path.join(root, "src", "a.ts"),
    line: 1,
    column: 17,
  });

  // On the declaration itself it resolves to the same line.
  const onDecl = await backend.definition({
    path: path.join(root, "src", "a.ts"),
    line: 1,
    column: 17,
  });
  assert.equal(onDecl.length, 1);
  assert.equal(onDecl[0].line, 1);
});

test("references by name: line matches across files", async () => {
  const root = lookupWorkspace();
  const backend = createParserCodeNavBackend(root);
  const useAbs = path.join(root, "src", "use.ts");

  const locs = await backend.references(
    { path: useAbs, line: 3, column: 10 },
    50
  );
  assert.equal(locs.length, 3);
  const key = (l) => `${path.basename(l.path)}:${l.line}`;
  assert.deepEqual(locs.map(key).sort(), ["a.ts:1", "use.ts:1", "use.ts:3"]);
});

test("implementations by name: extends/implements hits", async () => {
  const root = lookupWorkspace();
  const backend = createParserCodeNavBackend(root);
  const implAbs = path.join(root, "src", "impl.ts");

  const locs = await backend.implementations(
    { path: implAbs, line: 1, column: 14 },
    10
  );
  assert.equal(locs.length, 1);
  assert.equal(locs[0].line, 2);
  assert.equal(locs[0].path, implAbs);
  assert.equal(locs[0].column, "export class Sub extends Base {}".indexOf("Base") + 1);
});

test("hover returns the declaration line", async () => {
  const root = lookupWorkspace();
  const backend = createParserCodeNavBackend(root);
  const useAbs = path.join(root, "src", "use.ts");

  assert.equal(
    await backend.hover({ path: useAbs, line: 3, column: 10 }),
    "export function fooBar() {}"
  );
});

// ---------------------------------------------------------------------------
// Never throws
// ---------------------------------------------------------------------------

test("missing / unreadable paths yield empty results, no throw", async () => {
  const root = tmpWorkspace({
    "src/a.ts": "export function fooBar() {}\n",
    "src/blank.ts": "\nconst x = 1;\n",
  });
  const backend = createParserCodeNavBackend(root);
  const missing = path.join(root, "src", "nope.ts");

  assert.deepEqual(await backend.documentSymbols(missing), []);
  // A directory is not a readable file either.
  assert.deepEqual(await backend.documentSymbols(root), []);
  assert.deepEqual(await backend.definition({ path: missing, line: 1, column: 1 }), []);
  assert.deepEqual(await backend.references({ path: missing, line: 1, column: 1 }, 10), []);
  assert.deepEqual(await backend.implementations({ path: missing, line: 1, column: 1 }, 10), []);
  assert.equal(await backend.hover({ path: missing, line: 1, column: 1 }), "");
  // Position on a blank line has no word → empty, not an error.
  assert.deepEqual(
    await backend.definition({
      path: path.join(root, "src", "blank.ts"),
      line: 1,
      column: 1,
    }),
    []
  );
  assert.deepEqual(await backend.rename({ path: missing, line: 1, column: 1 }, "x"), {
    files: [],
    edits: 0,
  });

  const emptyRoot = tmpWorkspace({});
  const empty = createParserCodeNavBackend(emptyRoot);
  assert.deepEqual(await empty.workspaceSymbols("foo", 10), []);
});

// ---------------------------------------------------------------------------
// Wiring: code_nav works without an IDE backend
// ---------------------------------------------------------------------------

function ideStub(overrides = {}) {
  return {
    id: "stub",
    definition: async () => [],
    references: async () => [],
    implementations: async () => [],
    hover: async () => "",
    workspaceSymbols: async () => [],
    documentSymbols: async () => [],
    rename: async () => ({ files: [], edits: 0 }),
    ...overrides,
  };
}

function makeTool(root, getBackend) {
  return createCodeNavTool((config) => config, { workspaceRoot: root, getBackend });
}

test("code_nav outline / symbols work with no IDE backend at all", async () => {
  const root = tmpWorkspace({ "src/sample.ts": TS_SAMPLE });
  const tool = makeTool(root, () => undefined);

  const outline = await tool.execute({ action: "outline", path: "src/sample.ts" });
  assert.match(outline, /Outline of src\/sample\.ts/);
  assert.match(outline, /function fooBar {2}:16/);

  const symbols = await tool.execute({ action: "symbols", query: "fooBar" });
  assert.match(symbols, /Workspace symbols matching "fooBar"/);
  assert.match(symbols, /src\/sample\.ts:16/);
});

test("code_nav works when getBackend() throws", async () => {
  const root = tmpWorkspace({ "src/sample.ts": TS_SAMPLE });
  const tool = makeTool(root, () => {
    throw new Error("no RPC bridge");
  });
  const outline = await tool.execute({ action: "outline", path: "src/sample.ts" });
  assert.match(outline, /Outline of src\/sample\.ts/);
});

test("code_nav prefers the IDE backend, falls back on empty or error", async () => {
  const root = tmpWorkspace({ "src/sample.ts": TS_SAMPLE });

  // IDE answers → its data is used.
  const fromIde = makeTool(
    root,
    () =>
      ideStub({
        documentSymbols: async () => [
          { name: "IdeOnly", kind: "Function", path: "src/sample.ts", line: 1, depth: 0 },
        ],
      })
  );
  const ideOut = await fromIde.execute({ action: "outline", path: "src/sample.ts" });
  assert.match(ideOut, /IdeOnly/);
  assert.ok(!ideOut.includes("fooBar"));

  // IDE returns nothing → parser fallback answers.
  const emptyIde = makeTool(root, () => ideStub());
  const emptyOut = await emptyIde.execute({ action: "outline", path: "src/sample.ts" });
  assert.match(emptyOut, /function fooBar/);

  // IDE throws → parser fallback answers.
  const brokenIde = makeTool(
    root,
    () =>
      ideStub({
        documentSymbols: async () => {
          throw new Error("boom");
        },
      })
  );
  const brokenOut = await brokenIde.execute({ action: "outline", path: "src/sample.ts" });
  assert.match(brokenOut, /function fooBar/);
});

test("code_nav keeps the IDE timeout error when both backends fail", async () => {
  const root = tmpWorkspace({ "src/sample.ts": TS_SAMPLE });
  const tool = makeTool(
    root,
    () =>
      ideStub({
        definition: async () => {
          throw new Error(
            "IDE did not answer definition within 20s (indexing or modal dialog?)"
          );
        },
      })
  );
  // `radius` has no declaration anywhere, so the parser also returns nothing.
  const out = await tool.execute({
    action: "definition",
    path: "src/sample.ts",
    symbol: "radius",
  });
  assert.match(out, /did not answer definition within 20s/);
  assert.match(out, /Fall back to search_codebase/);
});
