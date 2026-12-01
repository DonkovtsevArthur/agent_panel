const test = require("node:test");
const assert = require("node:assert/strict");

const {
  DEFAULT_LM_CONTEXT_WINDOW,
  DEFAULT_LM_MAX_OUTPUT_TOKENS,
  AnthropicStreamState,
  anthropicMessagesUrl,
  buildLmModelInfo,
  classifyLmPart,
  estimateTokenCount,
  safeJsonObject,
  toAnthropicRequest,
  toOpenAiMessages,
  toOpenAiTools,
  toolCallsToLmParts,
} = require("../out/lmProviderCore.js");

test("buildLmModelInfo maps Harbor model + endpoint to LM info", () => {
  const info = buildLmModelInfo(
    {
      id: "гена/deepseek-v4.1-flash",
      label: "DeepSeek V4 Flash",
      contextWindow: 200_000,
      maxOutputTokens: 8_192,
      supportsVision: true,
    },
    { providerId: "gennadiy", providerName: "Gennadiy", protocol: "openai-compatible" }
  );
  assert.equal(info.id, "гена/deepseek-v4.1-flash");
  assert.equal(info.name, "DeepSeek V4 Flash");
  assert.equal(info.family, "gennadiy");
  assert.equal(info.detail, "Gennadiy");
  assert.equal(info.maxInputTokens, 200_000);
  assert.equal(info.maxOutputTokens, 8_192);
  assert.deepEqual(info.capabilities, { toolCalling: true, imageInput: true });
});

test("buildLmModelInfo falls back to defaults and hides vision", () => {
  const info = buildLmModelInfo(
    { id: "m1" },
    { providerId: "", providerName: "  " }
  );
  assert.equal(info.name, "m1");
  assert.equal(info.family, "harbor");
  assert.equal(info.detail, undefined);
  assert.equal(info.maxInputTokens, DEFAULT_LM_CONTEXT_WINDOW);
  assert.equal(info.maxOutputTokens, DEFAULT_LM_MAX_OUTPUT_TOKENS);
  assert.equal(info.capabilities.toolCalling, true);
  assert.equal(info.capabilities.imageInput, false);

  const withFallback = buildLmModelInfo(
    { id: "m2" },
    { providerId: "p", providerName: "P" },
    64_000
  );
  assert.equal(withFallback.maxInputTokens, 64_000);
});

test("classifyLmPart duck-types text, tool call, tool result, data", () => {
  assert.deepEqual(classifyLmPart({ value: "hi" }), {
    kind: "text",
    text: "hi",
  });
  assert.deepEqual(
    classifyLmPart({ callId: "c1", name: "read", input: { path: "a" } }),
    { kind: "toolCall", callId: "c1", name: "read", input: { path: "a" } }
  );
  // Older `parameters` alias is accepted.
  assert.deepEqual(
    classifyLmPart({ callId: "c2", name: "x", parameters: { a: 1 } }),
    { kind: "toolCall", callId: "c2", name: "x", input: { a: 1 } }
  );
  assert.deepEqual(classifyLmPart({ callId: "c3", content: [{ value: "ok" }] }), {
    kind: "toolResult",
    callId: "c3",
    content: "ok",
  });
  const data = new Uint8Array([1, 2, 3]);
  assert.deepEqual(classifyLmPart({ mimeType: "image/png", data }), {
    kind: "data",
    mimeType: "image/png",
    data,
  });
  assert.equal(classifyLmPart({ something: true }), undefined);
  assert.equal(classifyLmPart(null), undefined);
});

test("toOpenAiMessages converts assistant tool calls", () => {
  const out = toOpenAiMessages([
    { role: "user", content: [{ value: "fix it" }] },
    {
      role: "assistant",
      content: [
        { value: "let me look" },
        { callId: "call_1", name: "read_file", input: { path: "src/a.ts" } },
      ],
    },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { role: "user", content: "fix it" });
  assert.equal(out[1].role, "assistant");
  assert.equal(out[1].content, "let me look");
  assert.deepEqual(out[1].tool_calls, [
    {
      id: "call_1",
      type: "function",
      function: {
        name: "read_file",
        arguments: JSON.stringify({ path: "src/a.ts" }),
      },
    },
  ]);
});

test("toOpenAiMessages: assistant tool-call-only message has null content", () => {
  const out = toOpenAiMessages([
    {
      role: "assistant",
      content: [{ callId: "c1", name: "run", input: {} }],
    },
  ]);
  assert.equal(out[0].content, null);
  assert.equal(out[0].tool_calls.length, 1);
});

test("toOpenAiMessages emits tool rows before the user text row", () => {
  const out = toOpenAiMessages([
    {
      role: "user",
      content: [
        { callId: "c1", content: "42" },
        { callId: "c2", content: [{ value: "done" }] },
        { value: "and now fix the bug" },
      ],
    },
  ]);
  assert.deepEqual(out, [
    { role: "tool", content: "42", tool_call_id: "c1" },
    { role: "tool", content: "done", tool_call_id: "c2" },
    { role: "user", content: "and now fix the bug" },
  ]);
});

test("toOpenAiMessages turns data parts into image_url content", () => {
  const out = toOpenAiMessages([
    {
      role: "user",
      content: [
        { value: "look: " },
        { mimeType: "image/png", data: new Uint8Array([1, 2, 3]) },
      ],
    },
  ]);
  assert.ok(Array.isArray(out[0].content));
  assert.deepEqual(out[0].content[0], { type: "text", text: "look: " });
  assert.equal(out[0].content[1].type, "image_url");
  assert.equal(
    out[0].content[1].image_url.url,
    `data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}`
  );
});

test("toOpenAiTools maps VS Code tools to function tools", () => {
  const tools = toOpenAiTools([
    { name: "read", description: "Read a file", inputSchema: { type: "object" } },
    { name: "noSchema" },
    { name: "" },
  ]);
  assert.equal(tools.length, 2);
  assert.deepEqual(tools[0], {
    type: "function",
    function: {
      name: "read",
      description: "Read a file",
      parameters: { type: "object" },
    },
  });
  assert.deepEqual(tools[1].function.parameters, {
    type: "object",
    properties: {},
  });
});

test("toolCallsToLmParts parses arguments and survives bad JSON", () => {
  const parts = toolCallsToLmParts([
    {
      id: "a",
      type: "function",
      function: { name: "run", arguments: '{"cmd":"ls"}' },
    },
    { id: "", type: "function", function: { name: "x", arguments: "not json" } },
  ]);
  assert.deepEqual(parts[0], {
    kind: "toolCall",
    callId: "a",
    name: "run",
    input: { cmd: "ls" },
  });
  assert.equal(parts[1].callId, "call_1");
  assert.deepEqual(parts[1].input, {});
  assert.deepEqual(safeJsonObject("[1]"), {});
});

test("anthropicMessagesUrl follows the /v1 Base URL convention", () => {
  assert.equal(
    anthropicMessagesUrl("https://api.anthropic.com/v1"),
    "https://api.anthropic.com/v1/messages"
  );
  assert.equal(
    anthropicMessagesUrl("https://gw.corp/v1/"),
    "https://gw.corp/v1/messages"
  );
  assert.equal(
    anthropicMessagesUrl("https://gw.corp"),
    "https://gw.corp/v1/messages"
  );
  assert.equal(
    anthropicMessagesUrl("https://gw.corp/v1/messages"),
    "https://gw.corp/v1/messages"
  );
  assert.equal(anthropicMessagesUrl(""), "");
});

test("toAnthropicRequest builds blocks, merges same-role rows", () => {
  const body = toAnthropicRequest({
    messages: [
      { role: "user", content: [{ value: "hi" }] },
      { role: "user", content: [{ value: " again" }] },
      {
        role: "assistant",
        content: [{ callId: "c1", name: "run", input: { cmd: "ls" } }],
      },
      {
        role: "user",
        content: [{ callId: "c1", content: "file.ts" }, { value: "go on" }],
      },
    ],
    tools: [{ name: "run", description: "Run", inputSchema: { type: "object" } }],
    model: "claude-x",
    maxTokens: 4096,
  });
  assert.equal(body.model, "claude-x");
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.stream, true);
  assert.equal(body.messages.length, 3);
  // Consecutive user rows merged.
  assert.deepEqual(body.messages[0].content, [
    { type: "text", text: "hi" },
    { type: "text", text: " again" },
  ]);
  assert.deepEqual(body.messages[1].content, [
    { type: "tool_use", id: "c1", name: "run", input: { cmd: "ls" } },
  ]);
  // tool_result comes first in the user turn.
  assert.deepEqual(body.messages[2].content, [
    { type: "tool_result", tool_use_id: "c1", content: "file.ts" },
    { type: "text", text: "go on" },
  ]);
  assert.deepEqual(body.tools, [
    { name: "run", description: "Run", input_schema: { type: "object" } },
  ]);
});

test("AnthropicStreamState streams text per delta and tool calls at stop", () => {
  const state = new AnthropicStreamState();
  const emitted = [];
  const push = (event) => emitted.push(...state.push(event));

  push({
    type: "content_block_start",
    index: 0,
    content_block: { type: "text", text: "" },
  });
  push({
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: "Hel" },
  });
  push({
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: "lo" },
  });
  push({ type: "content_block_stop", index: 0 });

  push({
    type: "content_block_start",
    index: 1,
    content_block: { type: "tool_use", id: "tu_1", name: "read", input: {} },
  });
  push({
    type: "content_block_delta",
    index: 1,
    delta: { type: "input_json_delta", partial_json: '{"path"' },
  });
  push({
    type: "content_block_delta",
    index: 1,
    delta: { type: "input_json_delta", partial_json: ':"a.ts"}' },
  });
  push({ type: "content_block_stop", index: 1 });

  assert.deepEqual(emitted, [
    { kind: "text", text: "Hel" },
    { kind: "text", text: "lo" },
    { kind: "toolCall", callId: "tu_1", name: "read", input: { path: "a.ts" } },
  ]);
  // finish() after stops emits nothing more.
  assert.deepEqual(state.finish(), []);
});

test("AnthropicStreamState.finish flushes an unterminated tool_use", () => {
  const state = new AnthropicStreamState();
  state.push({
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "tu_2", name: "run", input: {} },
  });
  state.push({
    type: "content_block_delta",
    index: 0,
    delta: { type: "input_json_delta", partial_json: '{"cmd":"ls"}' },
  });
  assert.deepEqual(state.finish(), [
    { kind: "toolCall", callId: "tu_2", name: "run", input: { cmd: "ls" } },
  ]);
});

test("estimateTokenCount is a chars/4 heuristic", () => {
  assert.equal(estimateTokenCount("abcd"), 1);
  assert.equal(estimateTokenCount("a".repeat(400)), 100);
  assert.equal(estimateTokenCount(""), 1);
});
