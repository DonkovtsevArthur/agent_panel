const test = require("node:test");
const assert = require("node:assert/strict");

const {
  parseRefs,
  parseGitLog,
  gitLogArgs,
  buildGitGraphLayout,
} = require("../out/gitGraph.js");

function line(fields) {
  return fields.join("\x1f");
}

test("parseRefs classifies HEAD, branch, remote and tag decorations", () => {
  const refs = parseRefs(
    "HEAD -> main, tag: v1.0.0, origin/main, origin/HEAD -> origin/main, feature/x",
    ["origin"]
  );
  assert.deepEqual(
    refs.map((r) => [r.kind, r.name]),
    [
      ["head", "main"],
      ["tag", "v1.0.0"],
      ["remote", "origin/main"],
      ["remote", "origin/main"],
      ["branch", "feature/x"],
    ]
  );
  assert.deepEqual(parseRefs(""), []);
});

test("parseGitLog skips blank lines and splits fields", () => {
  const raw = [
    line(["b".repeat(40), "a".repeat(40), "Ann", "2026-12-24T10:00:00+03:00", "HEAD -> main", "merge: fix | pipe"]),
    "",
    line(["a".repeat(40), "", "Bob", "2026-12-23T09:00:00+03:00", "", "root"]),
  ].join("\n");
  const commits = parseGitLog(raw);
  assert.equal(commits.length, 2);
  assert.equal(commits[0].shortHash, "bbbbbbb");
  assert.deepEqual(commits[0].parents, ["a".repeat(40)]);
  assert.equal(commits[0].subject, "merge: fix | pipe");
  assert.equal(commits[0].refs[0].kind, "head");
  assert.deepEqual(commits[1].parents, []);
  assert.deepEqual(commits[1].refs, []);
});

test("buildGitGraphLayout places linear history in one column", () => {
  const commits = parseGitLog(
    [
      line(["c3", "c2", "A", "2026-01-03", "", "third"]),
      line(["c2", "c1", "A", "2026-01-02", "", "second"]),
      line(["c1", "", "A", "2026-01-01", "", "first"]),
    ].join("\n")
  );
  const layout = buildGitGraphLayout(commits);
  assert.equal(layout.columnCount, 1);
  assert.deepEqual(layout.nodes.map((n) => n.column), [0, 0, 0]);
  assert.deepEqual(
    layout.edges.map((e) => [e.fromRow, e.toRow, e.firstParent]),
    [
      [0, 1, true],
      [1, 2, true],
    ]
  );
  assert.deepEqual(layout.laneRows.map((r) => r.lanes), [["c2"], ["c1"], []]);
});

test("buildGitGraphLayout splits lanes on a merge commit", () => {
  // m merges b (first parent) into branch, parent feature: f
  const commits = parseGitLog(
    [
      line(["m", "b f", "A", "2026-01-04", "HEAD -> main", "merge feature"]),
      line(["f", "a", "B", "2026-01-03", "feature", "feature work"]),
      line(["b", "a", "A", "2026-01-02", "", "main work"]),
      line(["a", "", "A", "2026-01-01", "", "root"]),
    ].join("\n")
  );
  const layout = buildGitGraphLayout(commits);
  assert.equal(layout.nodes[0].column, 0);
  assert.equal(layout.nodes[1].column, 1); // feature lane created as extra parent
  assert.equal(layout.nodes[2].column, 0); // first parent continues lane 0
  assert.equal(layout.nodes[3].column, 0); // both lanes converge on root
  assert.equal(layout.columnCount, 2);
  const mergeEdges = layout.edges.filter((e) => e.fromRow === 0);
  assert.deepEqual(
    mergeEdges.map((e) => [e.toRow, e.toColumn, e.firstParent]),
    [
      [2, 0, true],
      [1, 1, false],
    ]
  );
  assert.deepEqual(layout.laneRows[0].lanes, ["b", "f"]);
  assert.deepEqual(layout.laneRows[1].lanes, ["b", "a"]);
  assert.deepEqual(layout.laneRows[2].lanes, ["a"]);
  assert.deepEqual(layout.laneRows[3].lanes, []);
});

test("gitLogArgs bounds the commit limit", () => {
  assert.ok(gitLogArgs(10).includes("10"));
  assert.ok(gitLogArgs(0).includes("300"));
  assert.ok(gitLogArgs(1e9).includes("5000"));
  assert.ok(gitLogArgs(50).some((a) => a.startsWith("--format=")));
});
