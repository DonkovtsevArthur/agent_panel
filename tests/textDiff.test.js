const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");
const { unifiedDiff } = require(path.join(OUT, "textDiff.js"));

test("equal texts → empty diff", () => {
  assert.equal(unifiedDiff("a\nb\nc\n", "a\nb\nc\n", "x.txt"), "");
  assert.equal(unifiedDiff("", "", "x.txt"), "");
});

test("new file → whole content as additions with empty-side header", () => {
  const diff = unifiedDiff("", "one\ntwo\n", "new.txt");
  assert.match(diff, /^--- a\/new\.txt\n\+\+\+ b\/new\.txt/);
  assert.match(diff, /@@ -0,0 \+1,2 @@/);
  assert.match(diff, /\+one/);
  assert.match(diff, /\+two/);
  assert.ok(!diff.includes("-one"));
});

test("deleted file → whole content as removals", () => {
  const diff = unifiedDiff("gone\n", "", "old.txt");
  assert.match(diff, /@@ -1,1 \+0,0 @@/);
  assert.match(diff, /-gone/);
});

test("single line change keeps context and correct hunk header", () => {
  const before = "a\nb\nc\nd\ne\nf\ng\n";
  const after = "a\nb\nc\nX\ne\nf\ng\n";
  const diff = unifiedDiff(before, after, "f.txt");
  assert.match(diff, /@@ -1,7 \+1,7 @@/);
  assert.ok(diff.includes(" c"));
  assert.ok(diff.includes("-d"));
  assert.ok(diff.includes("+X"));
  assert.ok(diff.includes(" e"));
  // 3 lines of context each side: f and g are on the edge.
  assert.ok(diff.includes(" f"));
});

test("widely separated changes produce two hunks", () => {
  const before = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"].join("\n");
  const after = ["1", "X", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "Y", "15"].join("\n");
  const diff = unifiedDiff(before, after, "m.txt");
  assert.equal(diff.split("\n").filter((line) => line.startsWith("@@")).length, 2);
  assert.ok(diff.includes("-2"));
  assert.ok(diff.includes("+X"));
  assert.ok(diff.includes("-14"));
  assert.ok(diff.includes("+Y"));
});

test("crlf input is normalized, trailing newline does not add a phantom line", () => {
  const diff = unifiedDiff("a\r\nb", "a\nc", "w.txt");
  assert.ok(diff.includes("-b"));
  assert.ok(diff.includes("+c"));
  assert.ok(!diff.includes("+-"));
});

test("huge changed middle degrades to a coarse diff instead of exploding", () => {
  const before = Array.from({ length: 2000 }, (_, i) => `old-${i}`).join("\n");
  const after = Array.from({ length: 2000 }, (_, i) => `new-${i}`).join("\n");
  const started = Date.now();
  const diff = unifiedDiff(before, after, "big.txt");
  assert.ok(diff.includes("-old-0"));
  assert.ok(diff.includes("+new-0"));
  assert.ok(Date.now() - started < 5000, "coarse path must stay fast");
});
