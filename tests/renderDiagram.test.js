const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  RENDER_DIAGRAM_TOOL,
  RENDER_DIAGRAM_STEP_ID,
  createRenderDiagramTool,
  writeDiagram,
} = require("../out/renderDiagramTool.js");

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-diagrams-"));
}

test("writeDiagram writes Mermaid under .harbor/diagrams with a safe name", () => {
  const root = tmpRoot();
  const file = writeDiagram(
    { name: "my flow.mmd", content: "flowchart TD\nA-->B" },
    root
  );
  assert.ok(file.includes(path.join(".harbor", "diagrams")));
  assert.ok(file.endsWith(".mmd"));
  assert.ok(!file.includes(" "));
  assert.equal(fs.readFileSync(file, "utf8"), "flowchart TD\nA-->B");
});

test("writeDiagram switches to .json for a JSON graph", () => {
  const root = tmpRoot();
  const file = writeDiagram(
    { name: "arch", content: '{"version":1,"nodes":[{"id":"a"}]}' },
    root
  );
  assert.ok(file.endsWith(".json"));
});

test("writeDiagram fixes a wrong extension and has a default name", () => {
  const root = tmpRoot();
  const asJson = writeDiagram({ name: "g.mmd", content: "{ \"nodes\": [] }" }, root);
  assert.ok(asJson.endsWith(".json"));
  const fallback = writeDiagram({ content: "flowchart TD\nA-->B" }, root);
  assert.ok(fallback.endsWith("diagram.mmd"));
});

test("writeDiagram rejects empty or oversized content", () => {
  const root = tmpRoot();
  assert.throws(() => writeDiagram({ name: "a.mmd", content: "  " }, root), /empty/);
  assert.throws(
    () => writeDiagram({ name: "a.mmd", content: "x".repeat(2_000_001) }, root),
    /too large/
  );
});

test("the tool is registered as render_diagram and reports the path", async () => {
  const root = tmpRoot();
  let captured = null;
  const tool = createRenderDiagramTool((config) => {
    captured = config;
    return config;
  }, root);
  assert.ok(tool);
  assert.equal(captured.name, RENDER_DIAGRAM_TOOL);
  assert.equal(RENDER_DIAGRAM_STEP_ID, "render-diagram");
  assert.deepEqual(captured.inputSchema.required, ["content"]);
  assert.match(captured.description, /Mermaid/);
  assert.match(captured.description, /direction/);

  const result = await captured.execute(
    { name: "flow", content: "flowchart TD\nA-->B" },
    {}
  );
  assert.match(result, /^Diagram written to /);
  const file = result.replace("Diagram written to ", "");
  assert.ok(fs.existsSync(file));
});

test("execute failures return a render_diagram failed message", async () => {
  const root = tmpRoot();
  let captured = null;
  createRenderDiagramTool((config) => {
    captured = config;
    return config;
  }, root);
  const result = await captured.execute({ name: "flow", content: "" }, {});
  assert.match(result, /^render_diagram failed: /);
});
