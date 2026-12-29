const test = require("node:test");
const assert = require("node:assert/strict");

const { parseMermaidFlow, parseDiagramSource } = require("../media/src/panel/lib/diagram-parse.js");
const { layoutDiagram, textWidth } = require("../media/src/panel/lib/diagram-layout.js");
const { diagramToSvg, roundedPath } = require("../media/src/panel/lib/diagram-svg.js");

function nodeById(layout, id) {
  return layout.nodes.find((n) => n.id === id);
}

test("layout: layers stack on the main axis, nodes never overlap", () => {
  const graph = parseMermaidFlow("flowchart TD\nA --> B\nA --> C\nB --> D\nC --> D");
  const layout = layoutDiagram(graph);
  assert.ok(layout.width > 0 && layout.height > 0);

  // A is above B/C, which are above D.
  const a = nodeById(layout, "A");
  const b = nodeById(layout, "B");
  const c = nodeById(layout, "C");
  const d = nodeById(layout, "D");
  assert.ok(a.y + a.h <= b.y, "A above B");
  assert.ok(a.y + a.h <= c.y, "A above C");
  assert.ok(b.y + b.h <= d.y, "B above D");
  assert.ok(c.y + c.h <= d.y, "C above D");
  assert.ok(b.x + b.w <= c.x || c.x + c.w <= b.x, "B and C do not overlap");

  // Every node sits inside the reported bounding box.
  for (const node of layout.nodes) {
    assert.ok(node.x >= 0 && node.y >= 0, `${node.id} has non-negative coords`);
    assert.ok(node.x + node.w <= layout.width, `${node.id} inside width`);
    assert.ok(node.y + node.h <= layout.height, `${node.id} inside height`);
  }
});

test("layout: LR direction runs left to right", () => {
  const graph = parseMermaidFlow("graph LR\nA --> B --> C");
  const layout = layoutDiagram(graph);
  const a = nodeById(layout, "A");
  const b = nodeById(layout, "B");
  const c = nodeById(layout, "C");
  assert.ok(a.x + a.w <= b.x, "A left of B");
  assert.ok(b.x + b.w <= c.x, "B left of C");
});

test("layout: BT flips TB vertically", () => {
  const tb = layoutDiagram(parseMermaidFlow("graph TD\nA --> B"));
  const bt = layoutDiagram(parseMermaidFlow("graph BT\nA --> B"));
  const aTb = nodeById(tb, "A");
  const aBt = nodeById(bt, "A");
  const bBt = nodeById(bt, "B");
  assert.ok(aBt.y > bBt.y, "A below B in BT");
  assert.equal(tb.height, bt.height);
  assert.notEqual(aTb.y, aBt.y);
});

test("layout: barycenter keeps crossing-free diamond", () => {
  // A->{B,C}->{D} with clean order: B left of C in both layers.
  const graph = parseMermaidFlow("flowchart TD\nA --> B\nA --> C\nB --> D\nC --> D");
  const layout = layoutDiagram(graph);
  assert.ok(nodeById(layout, "B").x < nodeById(layout, "C").x);
  assert.ok(nodeById(layout, "B").x < nodeById(layout, "C").x);
});

test("layout: back edges and cycles still produce a finite layout", () => {
  const graph = parseMermaidFlow("flowchart TD\nA --> B --> C --> A\nB --> D");
  const layout = layoutDiagram(graph);
  assert.ok(layout.edges.length === 4);
  for (const node of layout.nodes) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y), `${node.id} finite`);
    assert.ok(node.x + node.w <= layout.width && node.y + node.h <= layout.height);
  }
  const loose = layout.edges.filter((e) => e.loose);
  assert.ok(loose.length >= 1, "the cycle edge is routed as a loose edge");
});

test("layout: node boxes grow with long labels and wrap", () => {
  const graph = parseDiagramSource(
    '{"nodes":[{"id":"a","label":"Очень длинная подпись узла которая должна перенестись на несколько строк"},{"id":"b","label":"B"}],"edges":[{"from":"a","to":"b"}]}'
  ).graph;
  const layout = layoutDiagram(graph);
  const a = nodeById(layout, "a");
  assert.ok(a.lines.length > 1, "long label wraps");
  assert.ok(a.w <= 280, "node width is capped");
  assert.ok(textWidth("Широкая") > textWidth("Wide"), "cyrillic glyphs measure wider");
});

test("layout: edge routes are orthogonal polylines with a label anchor", () => {
  const layout = layoutDiagram(parseMermaidFlow("graph TD\nA -- flow --> B"));
  const edge = layout.edges[0];
  assert.ok(edge.points.length >= 3, "routed edge has a jog");
  assert.ok(Number.isFinite(edge.labelX) && Number.isFinite(edge.labelY));
  for (const point of edge.points) {
    assert.ok(point.x <= layout.width && point.y <= layout.height, "route inside bbox");
  }
});

test("svg: standalone document with styles, layers and labels", () => {
  const graph = parseMermaidFlow('flowchart TD\nP[Панель: composer] --> H[Host]\nH -.-> T[Тул]');
  const svg = diagramToSvg(layoutDiagram(graph));
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /<style>/, "inline style keeps the copied SVG self-contained");
  assert.ok(svg.includes("dg-layer-"), "nodes carry layer classes");
  assert.ok(svg.includes("Панель: composer"), "cyrillic labels render");
  assert.ok(svg.includes("dg-edge dashed"), "edge styles are applied");
  assert.ok((svg.match(/<polygon class="dg-arrow/g) || []).length >= 2, "arrow heads drawn");
  assert.ok(svg.endsWith("</svg>"));
});

test("svg: bidirectional edges draw two arrow heads", () => {
  const graph = parseMermaidFlow("graph LR\nA <--> B");
  const svg = diagramToSvg(layoutDiagram(graph));
  assert.equal((svg.match(/<polygon class="dg-arrow/g) || []).length, 2);
});

test("svg: node hrefs become data attributes, labels are escaped", () => {
  const graph = parseDiagramSource(
    '{"nodes":[{"id":"a","label":"A <b> & \\"q\\"","href":"src/a.ts"},{"id":"b"}],"edges":[{"from":"a","to":"b"}]}'
  ).graph;
  const svg = diagramToSvg(layoutDiagram(graph));
  assert.ok(svg.includes('data-href="src/a.ts"'));
  assert.ok(svg.includes("dg-node-clickable"));
  assert.ok(!svg.includes("<b>"), "labels are escaped");
  assert.ok(svg.includes("\u0026amp;") && svg.includes("\u0026quot;"), "entities are escaped");
});

test("svg: roundedPath joins points with quadratic corners", () => {
  const d = roundedPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 40, y: 50 }], 12);
  assert.match(d, /^M 0,0 L /);
  assert.match(d, /Q /);
  assert.match(d, / L 40,50$/);
});
