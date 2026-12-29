const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const bundle = fs.readFileSync(path.join(root, "media", "panel.js"), "utf8");
const css = fs.readFileSync(path.join(root, "media", "panel.css"), "utf8");

// Bundle-level checks (docs/sdd/diagrams-maps, tasks.md T-3.1) — in the spirit
// of tests/codeBlocks.test.js: both shipping bundles must carry the feature.

test("panel bundle carries the diagram engine and the mermaid fence branch", () => {
  assert.ok(bundle.includes("parseDiagramSource"), "parser bundled");
  assert.ok(bundle.includes("layoutDiagram"), "layout bundled");
  assert.ok(bundle.includes("diagramToSvg"), "svg builder bundled");
  assert.ok(bundle.includes("harbor-diagram"), "diagram card markup bundled");
  assert.ok(bundle.includes('"mermaid"') || bundle.includes("'mermaid'"), "mermaid fence branch");
  assert.ok(bundle.includes("init16Diagrams"), "diagram click handling is booted");
});

test("panel bundle carries the render_diagram step card", () => {
  assert.ok(bundle.includes("render_diagram"), "tool name present");
  assert.ok(bundle.includes("render-diagram"), "stable step id present");
  assert.ok(bundle.includes("generated-diagram"), "step card wrapper present");
  assert.ok(bundle.includes("harbor-diagram-copy-svg"), "copy-svg button present");
  assert.ok(bundle.includes("harbor-diagram-copy-src"), "copy-source button present");
});

test("panel bundle carries the diagram modal with zoom", () => {
  assert.ok(bundle.includes("openDiagramModal"), "modal builder bundled");
  assert.ok(bundle.includes("dg-modal"), "modal markup bundled");
  assert.ok(bundle.includes("harbor-diagram-expand"), "expand button present");
  assert.ok(bundle.includes("diagramZoomStep"), "zoom controls present");
});

test("panel css styles the diagram card", () => {
  assert.ok(css.includes(".harbor-diagram {"), "card shell styled");
  assert.ok(css.includes(".harbor-diagram-canvas"), "canvas styled");
  assert.ok(css.includes(".harbor-diagram-btn"), "buttons styled");
  assert.ok(css.includes(".harbor-diagram-source"), "source block styled");
});
