// Rendering regression tests for `highlightCode` (audit fix #5): the webview
// highlighter re-copied the source per token (O(n²)); after the fix it must
// stay linear and produce the same HTML for the same input.
//
// `highlightCode` lives in a webview module with imports, so it cannot be
// require()-d directly — extract its self-contained region (token sets +
// codeTokenClass + context helpers + highlightCode) and run it with the
// shared `escapeHtml` from media/src/panel/lib/markdown-prep.js.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { escapeHtml } = require("../media/src/panel/lib/markdown-prep.js");

const source = fs.readFileSync(
  path.join(__dirname, "..", "media", "src", "panel", "16-render-utils.js"),
  "utf8"
);
const start = source.indexOf("  const CODE_KEYWORDS");
const end = source.indexOf("  const MARKDOWN_FENCE_LANGS", start);
assert.ok(start >= 0 && end > start, "highlightCode region markers changed");
const region = source.slice(start, end);
const highlightCode = new Function(
  "escapeHtml",
  `${region}\nreturn highlightCode;`
)(escapeHtml);

test("highlightCode keeps syntax classes for plain code", () => {
  assert.equal(
    highlightCode("const x = 1;", "javascript"),
    '<span class="syntax-keyword">const</span> ' +
      '<span class="syntax-variable">x</span> = ' +
      '<span class="syntax-number">1</span>;'
  );
});

test("highlightCode resolves property / function / type contexts", () => {
  assert.equal(
    highlightCode("foo.bar(1)", "javascript"),
    '<span class="syntax-variable">foo</span>.' +
      '<span class="syntax-property">bar</span>' +
      '(<span class="syntax-number">1</span>)'
  );
  assert.equal(
    highlightCode("fn (x)", "javascript"),
    '<span class="syntax-function">fn</span> ' +
      '(<span class="syntax-variable">x</span>)'
  );
  assert.equal(
    highlightCode("Foo", "javascript"),
    '<span class="syntax-type">Foo</span>'
  );
});

test("highlightCode styles strings and comments", () => {
  assert.equal(
    highlightCode("'a' // c", "javascript"),
    `<span class="syntax-string">'a'</span> ` +
      '<span class="syntax-comment">// c</span>'
  );
  assert.equal(
    highlightCode("# c", "python"),
    '<span class="syntax-comment"># c</span>'
  );
});

test("highlightCode escapes HTML in code and between tokens", () => {
  const html = highlightCode("a < b", "javascript");
  assert.ok(!html.includes(" < "), "raw < must never reach the DOM");
  assert.equal(
    html,
    '<span class="syntax-variable">a</span> ' +
      escapeHtml("<") +
      ' <span class="syntax-variable">b</span>'
  );
});

test("highlightCode stays linear on large code blocks", () => {
  const big = "foo.bar(1); ".repeat(30_000); // ~330 KB, many tokens
  const started = Date.now();
  const html = highlightCode(big, "javascript");
  const elapsed = Date.now() - started;
  assert.ok(html.includes('syntax-property">bar<'));
  assert.ok(elapsed < 1500, `rendering took ${elapsed}ms`);
});
