const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  RENDER_ARTIFACT_TOOL,
  RENDER_ARTIFACT_STEP_ID,
  createRenderArtifactTool,
  writeArtifact,
} = require("../out/renderArtifactTool.js");

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-artifacts-"));
}

test("writeArtifact writes HTML under .harbor/artifacts with a safe name", () => {
  const root = tmpRoot();
  const file = writeArtifact(
    { name: "my report.html", content: "<h1>hi</h1>" },
    root
  );
  assert.ok(file.includes(path.join(".harbor", "artifacts")));
  assert.ok(file.endsWith(".html"));
  assert.ok(!file.includes(" "));
  assert.equal(fs.readFileSync(file, "utf8"), "<h1>hi</h1>");
});

test("writeArtifact switches to .md for the markdown kind", () => {
  const root = tmpRoot();
  const file = writeArtifact(
    { name: "notes", kind: "markdown", content: "# Title" },
    root
  );
  assert.ok(file.endsWith(".md"));
  assert.equal(fs.readFileSync(file, "utf8"), "# Title");
});

test("writeArtifact rejects empty or oversized content", () => {
  const root = tmpRoot();
  assert.throws(() => writeArtifact({ name: "a.html", content: "  " }, root), /empty/);
  assert.throws(
    () => writeArtifact({ name: "a.html", content: "x".repeat(2_000_001) }, root),
    /too large/
  );
});

test("the tool is registered as render_artifact and reports the path", async () => {
  const root = tmpRoot();
  let captured = null;
  const tool = createRenderArtifactTool((config) => {
    captured = config;
    return config;
  }, root);
  assert.ok(tool);
  assert.equal(captured.name, RENDER_ARTIFACT_TOOL);
  assert.equal(RENDER_ARTIFACT_STEP_ID, "render-artifact");
  assert.deepEqual(captured.inputSchema.required, ["name", "content"]);

  const ok = await captured.execute({ name: "page.html", content: "<p>x</p>" }, {});
  assert.match(String(ok), /^Artifact written to /);
  const failed = await captured.execute({ name: "page.html", content: "" }, {});
  assert.match(String(failed), /render_artifact failed/);
});
