// Behavioral tests for the pure markdown/text preparation helpers.
//
// These live in media/src/panel/lib/markdown-prep.js and are require()-able
// directly, so they can be covered by real assertions instead of greps over
// the built bundle (docs/ui-ts-module-plan.md, phase 2).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  escapeHtml,
  isFilePath,
  splitTrailingPunctuation,
  splitFilePathPunctuation,
  parseCodeFenceMeta,
  extractCitationFences,
  restoreCitationFences,
} = require("../media/src/panel/lib/markdown-prep.js");

const root = path.resolve(__dirname, "..");
const { bundleText } = require("./helpers/bundle-text");
const panel = bundleText(fs.readFileSync(path.join(root, "media/panel.js"), "utf8"));
const build = fs.readFileSync(path.join(root, "scripts/build-panel.js"), "utf8");

test("markdown-prep module is part of the panel bundle", () => {
  assert.match(build, /"lib\/markdown-prep\.js"/);
  // The same declarations must still be reachable from the shared IIFE scope.
  for (const fn of ["escapeHtml", "isFilePath", "parseCodeFenceMeta"]) {
    assert.match(panel, new RegExp(`function ${fn}\\d*\\(`));
  }
});

test("the CommonJS export guard is inert in the webview", () => {
  // `module` is undefined inside the webview, so the export block must never
  // throw there — and it must not leak a bare `module.exports =` either.
  assert.match(panel, /typeof module !== "undefined" && module\.exports/);
});

// ---------------------------------------------------------------- escapeHtml

test("escapeHtml escapes the four HTML metacharacters", () => {
  assert.equal(escapeHtml("<b>&\"x\"</b>"), "&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;");
});

test("escapeHtml coerces non-strings and leaves plain text alone", () => {
  assert.equal(escapeHtml(42), "42");
  assert.equal(escapeHtml("plain text"), "plain text");
  // Order matters: & must be escaped first or entities get double-escaped.
  assert.equal(escapeHtml("&lt;"), "&amp;lt;");
});

test("escapeHtml escapes every occurrence, not just the first", () => {
  assert.equal(escapeHtml("<<>>&&"), "&lt;&lt;&gt;&gt;&amp;&amp;");
});

// --------------------------------------------------------------- isFilePath

test("isFilePath accepts bare and nested source files", () => {
  assert.equal(isFilePath("README.md"), true);
  assert.equal(isFilePath("src/foo.ts"), true);
  assert.equal(isFilePath("./src/foo.ts"), true);
  assert.equal(isFilePath("a/b/c.py"), true);
});

test("isFilePath accepts a directory-ish path without an extension", () => {
  assert.equal(isFilePath("src/foo"), true);
  assert.equal(isFilePath("src/foo/bar"), true);
});

test("isFilePath rejects URLs, whitespace and bare words", () => {
  assert.equal(isFilePath("https://example.com/a.ts"), false);
  assert.equal(isFilePath("hello world.ts"), false);
  assert.equal(isFilePath("src/foo bar.ts"), false);
  assert.equal(isFilePath("plainword"), false);
  assert.equal(isFilePath(""), false);
  assert.equal(isFilePath("   "), false);
});

test("isFilePath treats any slash-separated token as a path", () => {
  // A slash is what makes something look like a path — the extension does not
  // have to be known. Note `example.com/a.ts` is not recognized as a URL
  // (there is no `://`), so it counts as a path. Shipped behavior, preserved.
  assert.equal(isFilePath("src/archive.zip"), true);
  assert.equal(isFilePath("example.com/a.ts"), true);
});

test("isFilePath rejects an unknown extension without a separator", () => {
  assert.equal(isFilePath("archive.zip"), false);
  // A known extension further along still qualifies the token.
  assert.equal(isFilePath("archive.zip.txt"), true);
});

// -------------------------------------------------- punctuation disambiguation

test("splitTrailingPunctuation keeps sentence punctuation out of the link", () => {
  assert.deepEqual(splitTrailingPunctuation("https://example.com/a)."), {
    href: "https://example.com/a",
    trailing: ").",
  });
  assert.deepEqual(splitTrailingPunctuation("https://example.com/x,"), {
    href: "https://example.com/x",
    trailing: ",",
  });
});

test("splitTrailingPunctuation never trims below the URL minimum", () => {
  // The guard `href.length > 8` protects short URLs from being eaten alive.
  assert.deepEqual(splitTrailingPunctuation("http://a"), {
    href: "http://a",
    trailing: "",
  });
});

test("splitFilePathPunctuation only trims what glues onto the path", () => {
  assert.deepEqual(splitFilePathPunctuation("foo.ts."), {
    href: "foo.ts",
    trailing: ".",
  });
  assert.deepEqual(splitFilePathPunctuation("src/a.ts);"), {
    href: "src/a.ts",
    trailing: ");",
  });
  // Too short to trim — a 4-char name would lose real characters.
  assert.deepEqual(splitFilePathPunctuation("a.ts"), {
    href: "a.ts",
    trailing: "",
  });
});

// ---------------------------------------------------------- parseCodeFenceMeta

test("parseCodeFenceMeta handles an empty meta", () => {
  assert.deepEqual(parseCodeFenceMeta(""), {
    language: "",
    path: "",
    startLine: 0,
    endLine: 0,
  });
  assert.deepEqual(parseCodeFenceMeta("   "), {
    language: "",
    path: "",
    startLine: 0,
    endLine: 0,
  });
});

test("parseCodeFenceMeta reads `lang start:end:path` citations", () => {
  assert.deepEqual(parseCodeFenceMeta("css 27:29:src/foo.module.css"), {
    language: "css",
    path: "src/foo.module.css",
    startLine: 27,
    endLine: 29,
  });
  // No end line → the range collapses onto the start line.
  assert.deepEqual(parseCodeFenceMeta("ts 12:src/a.ts"), {
    language: "ts",
    path: "src/a.ts",
    startLine: 12,
    endLine: 12,
  });
});

test("parseCodeFenceMeta reads `start:end:path` without a language", () => {
  assert.deepEqual(parseCodeFenceMeta("12:20:src/a.ts"), {
    language: "",
    path: "src/a.ts",
    startLine: 12,
    endLine: 20,
  });
});

test("parseCodeFenceMeta reads `lang path:start-end`", () => {
  assert.deepEqual(parseCodeFenceMeta("css src/a.css:10-20"), {
    language: "css",
    path: "src/a.css",
    startLine: 10,
    endLine: 20,
  });
});

test("parseCodeFenceMeta reads `lang path`", () => {
  assert.deepEqual(parseCodeFenceMeta("css src/a.css"), {
    language: "css",
    path: "src/a.css",
    startLine: 0,
    endLine: 0,
  });
});

test("parseCodeFenceMeta falls back to a bare language", () => {
  assert.deepEqual(parseCodeFenceMeta("typescript"), {
    language: "typescript",
    path: "",
    startLine: 0,
    endLine: 0,
  });
});

// ------------------------------------------------------- citation-fence split

test("extractCitationFences pulls a citation fence out of the text", () => {
  const raw = "before\n```27:29:src/a.css\nbody line\n```\nafter";
  const { text, fences } = extractCitationFences(raw);

  assert.equal(fences.length, 1);
  assert.deepEqual(fences[0], {
    meta: "27:29:src/a.css",
    body: "body line",
    lead: "\n",
  });
  // The fence is gone from the text and a numbered placeholder took its place.
  assert.ok(!text.includes("```"));
  assert.ok(text.includes("\u0002CITE0\u0002"));
  assert.ok(text.startsWith("before"));
  assert.ok(text.endsWith("after"));
});

test("extractCitationFences numbers several fences in order", () => {
  const raw =
    "```1:2:src/a.ts\nAAA\n```\nmiddle\n```3:4:src/b.ts\nBBB\n```";
  const { text, fences } = extractCitationFences(raw);

  assert.equal(fences.length, 2);
  assert.deepEqual(
    fences.map((f) => f.body),
    ["AAA", "BBB"]
  );
  assert.ok(text.indexOf("\u0002CITE0\u0002") < text.indexOf("\u0002CITE1\u0002"));
});

test("extractCitationFences accepts tilde fences", () => {
  const { fences } = extractCitationFences("~~~1:1:src/a.ts\nX\n~~~");
  assert.equal(fences.length, 1);
  assert.equal(fences[0].body, "X");
});

test("extractCitationFences leaves a fence without a line range alone", () => {
  // A plain ```lang fence is markdown's own, not a citation.
  const raw = "```js\nconst x = 1;\n```";
  const { text, fences } = extractCitationFences(raw);
  assert.equal(fences.length, 0);
  assert.equal(text, raw);
});

test("extractCitationFences normalizes CRLF in the body", () => {
  const { fences } = extractCitationFences("```1:1:src/a.ts\r\nA\r\nB\r\n```");
  assert.equal(fences.length, 1);
  assert.equal(fences[0].body, "A\nB");
});

test("extractCitationFences tolerates empty and non-string input", () => {
  assert.deepEqual(extractCitationFences(""), { text: "", fences: [] });
  assert.deepEqual(extractCitationFences(null), { text: "", fences: [] });
  assert.deepEqual(extractCitationFences(undefined), { text: "", fences: [] });
});

// ------------------------------------------------------------------- restore

test("restoreCitationFences splices rendered blocks back in order", () => {
  assert.equal(
    restoreCitationFences("x\u0002CITE0\u0002y\u0002CITE1\u0002z", ["A", "B"]),
    "xAyBz"
  );
});

test("restoreCitationFences is a no-op with no blocks", () => {
  assert.equal(restoreCitationFences("untouched", []), "untouched");
});

test("restoreCitationFences drops placeholders with no matching block", () => {
  assert.equal(restoreCitationFences("x\u0002CITE5\u0002y", ["A"]), "xy");
});

test("extract + restore round-trips through a placeholder", () => {
  const raw = "head\n```1:2:src/a.ts\nBODY\n```\ntail";
  const { text, fences } = extractCitationFences(raw);
  const blocks = fences.map((f) => `[rendered:${f.meta}:${f.body}]`);
  const out = restoreCitationFences(text, blocks);

  assert.ok(out.includes("[rendered:1:2:src/a.ts:BODY]"));
  assert.ok(!out.includes("\u0002CITE"));
  assert.ok(out.startsWith("head"));
  assert.ok(out.endsWith("tail"));
});
