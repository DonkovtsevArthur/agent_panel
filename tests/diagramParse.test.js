const test = require("node:test");
const assert = require("node:assert/strict");

const {
  DIAGRAM_LAYERS,
  MAX_DIAGRAM_NODES,
  normalizeGraph,
  parseMermaidFlow,
  parseDiagramSource,
} = require("../media/src/panel/lib/diagram-parse.js");

test("mermaid: header, node shapes and labels", () => {
  const graph = parseMermaidFlow(
    "flowchart LR\nA[box] --> B(round) --> C{decision} --> D((start))"
  );
  assert.ok(graph);
  assert.equal(graph.direction, "LR");
  assert.deepEqual(
    graph.nodes.map((n) => [n.id, n.label, n.shape]),
    [
      ["A", "box", "box"],
      ["B", "round", "round"],
      ["C", "decision", "diamond"],
      ["D", "start", "stadium"],
    ]
  );
  assert.deepEqual(
    graph.edges.map((e) => `${e.from}->${e.to}`),
    ["A->B", "B->C", "C->D"]
  );
});

test("mermaid: edge forms, labels and styles", () => {
  const graph = parseMermaidFlow(
    "flowchart LR\nA -- go --> B -. wait .-> C == now ==> D -->|tag| E"
  );
  assert.ok(graph);
  assert.deepEqual(
    graph.edges.map((e) => [e.from, e.to, e.style || "solid", e.label || ""]),
    [
      ["A", "B", "solid", "go"],
      ["B", "C", "dashed", "wait"],
      ["C", "D", "bold", "now"],
      ["D", "E", "solid", "tag"],
    ]
  );
});

test("mermaid: chains with & groups and multi-edge statements", () => {
  const graph = parseMermaidFlow("flowchart TD\nT1 & T2 --> E[AgentStepEvent] --> P");
  assert.ok(graph);
  assert.deepEqual(
    graph.nodes.map((n) => `${n.id}=${n.label}`).sort(),
    ["E=AgentStepEvent", "P=P", "T1=T1", "T2=T2"]
  );
  assert.deepEqual(
    graph.edges.map((e) => `${e.from}->${e.to}`).sort(),
    ["E->P", "T1->E", "T2->E"]
  );
});

test("mermaid: plain arrows are not eaten by the label form", () => {
  const graph = parseMermaidFlow("flowchart TD\nA --> B --> C");
  assert.ok(graph);
  assert.deepEqual(
    graph.edges.map((e) => [e.from, e.to, e.label || ""]),
    [
      ["A", "B", ""],
      ["B", "C", ""],
    ]
  );
});

test("mermaid: bidirectional arrows, comments and subgraphs", () => {
  const graph = parseMermaidFlow(
    "flowchart TB\nA[\"Квота: 100%\"] <--> B\n%% комментарий\nsubgraph X\nC\nend"
  );
  assert.ok(graph);
  assert.equal(graph.nodes.find((n) => n.id === "A").label, "Квота: 100%");
  assert.equal(graph.edges[0].bidir, true);
  assert.ok(graph.nodes.some((n) => n.id === "C"));
});

test("mermaid: direction aliases", () => {
  assert.equal(parseMermaidFlow("graph TD\nA-->B").direction, "TB");
  assert.equal(parseMermaidFlow("graph BT\nA-->B").direction, "BT");
  assert.equal(parseMermaidFlow("graph RL\nA-->B").direction, "RL");
});

test("mermaid: no header or no nodes — null", () => {
  assert.equal(parseMermaidFlow("A --> B"), null);
  assert.equal(parseMermaidFlow("flowchart TD\n%% only a comment"), null);
  assert.equal(parseMermaidFlow(""), null);
});

test("graph JSON: normalize keeps layers, href and drops bad edges", () => {
  const graph = normalizeGraph({
    version: 1,
    direction: "LR",
    nodes: [
      { id: "a", label: "A", layer: "ui", href: "media/src/panel" },
      { id: "b", label: "B", layer: "no-such-layer" },
      { id: "a", label: "duplicate dropped" },
    ],
    edges: [
      { from: "a", to: "b", label: "go", style: "bold", bidir: true },
      { from: "a", to: "missing" },
    ],
  });
  assert.ok(graph);
  assert.deepEqual(graph.nodes.map((n) => [n.id, n.label]), [["a", "A"], ["b", "B"]]);
  assert.equal(graph.nodes[0].layer, "ui");
  assert.equal(graph.nodes[0].href, "media/src/panel");
  assert.equal(graph.nodes[1].layer, undefined, "unknown layer falls back to neutral");
  assert.equal(graph.edges.length, 1, "edge to a missing node is dropped");
  assert.equal(graph.edges[0].bidir, true);
  assert.equal(graph.edges[0].style, "bold");
});

test("normalizeGraph: empty / oversized inputs rejected", () => {
  assert.equal(normalizeGraph(null), null);
  assert.equal(normalizeGraph({ nodes: [] }), null);
  const many = Array.from({ length: MAX_DIAGRAM_NODES + 1 }, (_, i) => ({ id: `n${i}` }));
  assert.equal(normalizeGraph({ nodes: many }), null);
  assert.equal(DIAGRAM_LAYERS.includes("neutral"), true);
});

test("parseDiagramSource: JSON vs mermaid vs garbage", () => {
  const json = parseDiagramSource(
    '{"version":1,"direction":"LR","nodes":[{"id":"a","label":"A"},{"id":"b"}],"edges":[{"from":"a","to":"b"}]}'
  );
  assert.equal(json.kind, "graph");
  assert.equal(json.graph.direction, "LR");

  const mermaid = parseDiagramSource("flowchart TD\nA-->B");
  assert.equal(mermaid.kind, "mermaid");

  assert.equal(parseDiagramSource("just text"), null);
  assert.equal(parseDiagramSource("{ broken json"), null);
  assert.equal(parseDiagramSource(""), null);
});
