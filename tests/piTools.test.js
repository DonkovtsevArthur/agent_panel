const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTools` pulls in the Harbor tool factories, which load `vscode` through
// config / turnContext / codeNavVscode — alias the headless stub exactly like
// scripts/bundle-sidecar.js and the other Pi tests do.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { createPiTool, harborPiExtraTools } = require(path.join(OUT, "piTools.js"));

// Registry check (src/modelCapabilities.ts): `gpt-4o` matches the vision
// pattern; `some-plain-chat-model` matches no rule → no vision.
const VISION_MODEL = "gpt-4o";
const TEXT_MODEL = "some-plain-chat-model";

function toolNames(tools) {
  return tools.map((tool) => tool.name);
}

function extraInput(overrides = {}) {
  return {
    cwd: "/tmp/pi-tools-test",
    memoryRoot: () => "/tmp/pi-tools-test",
    allowedHosts: ["api.example.test"],
    allowRenameSymbol: true,
    enableTodo: true,
    plannerModelId: TEXT_MODEL,
    ...overrides,
  };
}

test("createPiTool passes name/description/parameters through and wraps a string result as AgentToolResult content", async () => {
  let seenInput;
  let seenContext;
  const schema = {
    type: "object",
    properties: { q: { type: "string" } },
    required: ["q"],
  };
  const tool = createPiTool({
    name: "fake_tool",
    description: "A fake tool.",
    inputSchema: schema,
    timeoutMs: 5_000,
    execute: async (input, context) => {
      seenInput = input;
      seenContext = context;
      return "plain string result";
    },
  });

  assert.equal(tool.name, "fake_tool");
  assert.equal(tool.description, "A fake tool.");
  assert.equal(tool.parameters, schema);
  assert.equal(tool.timeoutMs, 5_000);

  const controller = new AbortController();
  const result = await tool.execute("call-1", { q: "x" }, controller.signal);
  assert.deepEqual(result, {
    content: [{ type: "text", text: "plain string result" }],
    details: "plain string result",
  });
  assert.equal(result.content[0].type, "text");
  assert.equal(result.content[0].text, "plain string result");
  assert.deepEqual(seenInput, { q: "x" });
  assert.equal(seenContext.signal, controller.signal);
});

test("createPiTool JSON-stringifies non-string details and maps nullish to empty content text", async () => {
  const objectTool = createPiTool({
    name: "object_tool",
    description: "",
    inputSchema: { type: "object", properties: {} },
    execute: async () => ({ ok: true, count: 2 }),
  });
  const objectResult = await objectTool.execute("call-2", {});
  assert.deepEqual(objectResult, {
    content: [{ type: "text", text: '{"ok":true,"count":2}' }],
    details: { ok: true, count: 2 },
  });

  const nullishTool = createPiTool({
    name: "nullish_tool",
    description: "",
    inputSchema: { type: "object", properties: {} },
    execute: async () => undefined,
  });
  assert.deepEqual(await nullishTool.execute("call-3", {}), {
    content: [{ type: "text", text: "" }],
    details: undefined,
  });
});

test("harborPiExtraTools assembles the full Harbor tool set", () => {
  assert.deepEqual(
    toolNames(harborPiExtraTools(extraInput())),
    [
      "update_todo",
      "verify_edits",
      "http_request",
      "web_search",
      "recall",
      "remember",
      "code_nav",
      "rename_symbol",
      "inspect_images",
    ]
  );
});

test("enableTodo: false drops update_todo", () => {
  const names = toolNames(harborPiExtraTools(extraInput({ enableTodo: false })));
  assert.equal(names.includes("update_todo"), false);
  assert.deepEqual(names, [
    "verify_edits",
    "http_request",
    "web_search",
    "recall",
    "remember",
    "code_nav",
    "rename_symbol",
    "inspect_images",
  ]);
});

test("allowRenameSymbol: false drops rename_symbol", () => {
  const names = toolNames(
    harborPiExtraTools(extraInput({ allowRenameSymbol: false }))
  );
  assert.equal(names.includes("rename_symbol"), false);
  assert.deepEqual(names, [
    "update_todo",
    "verify_edits",
    "http_request",
    "web_search",
    "recall",
    "remember",
    "code_nav",
    "inspect_images",
  ]);
});

test("a vision-capable plannerModelId drops inspect_images", () => {
  const names = toolNames(
    harborPiExtraTools(extraInput({ plannerModelId: VISION_MODEL }))
  );
  assert.equal(names.includes("inspect_images"), false);
  assert.deepEqual(names, [
    "update_todo",
    "verify_edits",
    "http_request",
    "web_search",
    "recall",
    "remember",
    "code_nav",
    "rename_symbol",
  ]);
});
