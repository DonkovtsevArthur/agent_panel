const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTools` pulls in the tool chain, which loads `vscode` — alias the headless
// stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  SUGGEST_NEXT_STEPS_TOOL,
  SUGGEST_STEP_ID,
  createSuggestNextStepsTool,
  normalizeNextSteps,
} = require(path.join(OUT, "suggestNextStepsTool.js"));
const { harborPiExtraTools } = require(path.join(OUT, "piTools.js"));

/** Capture the tool config the factory registers. */
function captureTool() {
  let captured = null;
  const tool = createSuggestNextStepsTool((config) => {
    captured = config;
    return config;
  });
  assert.ok(tool);
  assert.ok(captured);
  return captured;
}

test("normalizeNextSteps trims and keeps valid items", () => {
  const steps = normalizeNextSteps([
    { label: "  Run   tests  ", prompt: "  npm test  " },
  ]);
  assert.deepEqual(steps, [{ label: "Run tests", prompt: "npm test" }]);
});

test("normalizeNextSteps drops items without label or prompt", () => {
  assert.deepEqual(
    normalizeNextSteps([
      { label: "", prompt: "x" },
      { label: "Only label" },
      null,
      "string",
      { label: "Kept", prompt: "do it" },
    ]),
    [{ label: "Kept", prompt: "do it" }]
  );
  assert.deepEqual(normalizeNextSteps("nope"), []);
});

test("normalizeNextSteps limits labels to 6 words / 60 chars", () => {
  const steps = normalizeNextSteps([
    {
      label: "one two three four five six seven eight",
      prompt: "p",
    },
    { label: "x".repeat(120), prompt: "p2" },
  ]);
  assert.equal(steps[0].label, "one two three four five six");
  assert.equal(steps[1].label.length, 60);
});

test("normalizeNextSteps strips markdown decoration from labels", () => {
  const steps = normalizeNextSteps([
    { label: "**Bold** and `code` [link](http://x)", prompt: "p" },
  ]);
  assert.equal(steps[0].label, "Bold and code link");
});

test("normalizeNextSteps caps prompt at 2000 chars and keeps 3 items", () => {
  const steps = normalizeNextSteps([
    { label: "a", prompt: "p".repeat(5000) },
    { label: "b", prompt: "p" },
    { label: "c", prompt: "p" },
    { label: "d", prompt: "p" },
  ]);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].prompt.length, 2000);
  assert.deepEqual(
    steps.map((s) => s.label),
    ["a", "b", "c"]
  );
});

test("normalizeNextSteps merges duplicate labels (case-insensitive)", () => {
  const steps = normalizeNextSteps([
    { label: "Run tests", prompt: "first" },
    { label: "run  TESTS", prompt: "second" },
    { label: "Other", prompt: "x" },
  ]);
  assert.deepEqual(steps, [
    { label: "Run tests", prompt: "first" },
    { label: "Other", prompt: "x" },
  ]);
});

test("tool registers the documented name and guidance", () => {
  const config = captureTool();
  assert.equal(config.name, SUGGEST_NEXT_STEPS_TOOL);
  assert.equal(SUGGEST_STEP_ID, "suggest-next-steps");
  assert.match(config.description, /ONCE/);
  assert.deepEqual(config.inputSchema.required, ["steps"]);
});

test("execute echoes the normalized steps and rejects empty payloads", async () => {
  const config = captureTool();
  const empty = await config.execute({ steps: [] }, {});
  assert.match(String(empty), /No valid steps/);

  const ok = await config.execute(
    {
      steps: [
        { label: "Run tests", prompt: "npm test" },
        { label: "", prompt: "drop me" },
      ],
    },
    {}
  );
  const text = String(ok);
  assert.match(text, /Suggested next steps \(1\)/);
  assert.match(text, /npm test/);
  assert.ok(!text.includes("drop me"));
});

test("harborPiExtraTools registers suggest_next_steps only when enabled", () => {
  const base = {
    cwd: process.cwd(),
    memoryRoot: () => process.cwd(),
    allowRenameSymbol: false,
    enableTodo: true,
    plannerModelId: "model",
  };
  const withTool = harborPiExtraTools({ ...base, enableSuggestSteps: true });
  const withoutTool = harborPiExtraTools({ ...base, enableSuggestSteps: false });
  const names = (tools) =>
    tools.map((tool) => String((tool && tool.name) || ""));
  assert.ok(names(withTool).includes(SUGGEST_NEXT_STEPS_TOOL));
  assert.ok(!names(withoutTool).includes(SUGGEST_NEXT_STEPS_TOOL));
});
