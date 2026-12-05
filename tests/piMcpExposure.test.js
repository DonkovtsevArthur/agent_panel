const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");

// `piTurnRunner` pulls in the runtime config, which loads `vscode`, and the MCP
// manager through `mcpBundle`. Both are faked at the module boundary: the
// bundled out/mcpBundle.js exposes `getMcpManager` as a non-configurable
// getter, so the seam is the require itself.
let activeManager;
const fakeMcpBundle = {
  getMcpManager: () => activeManager,
};
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  if (/mcpBundle/.test(request)) return fakeMcpBundle;
  return originalLoad.call(this, request, ...rest);
};

const { createHarborMcpTransport } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));

const READ_ONLY_TOOL = "mcp__jira__search_issues";
const WRITE_TOOL = "mcp__jira__create_issue";

/** Fake MCP manager — records what exposure the transport asked for. */
let lastReadOnlyOnly;
const calls = [];
const fakeManager = {
  async listOpenAiTools(readOnlyOnly) {
    lastReadOnlyOnly = readOnlyOnly;
    const names = readOnlyOnly ? [READ_ONLY_TOOL] : [READ_ONLY_TOOL, WRITE_TOOL];
    return names.map((name) => ({
      function: { name, description: "", parameters: { type: "object", properties: {} } },
    }));
  },
  async callToolRaw(qualified, args) {
    calls.push({ qualified, args });
    return { content: [{ type: "text", text: "ok" }] };
  },
};

async function withFakeManager(manager, fn) {
  activeManager = manager;
  try {
    return await fn();
  } finally {
    activeManager = undefined;
  }
}

/** Drive the transport like Pi's MCP client does and collect one response. */
async function request(readOnlyOnly, message) {
  const transport = createHarborMcpTransport("jira", readOnlyOnly);
  const messages = [];
  transport.onMessage((row) => messages.push(row));
  await transport.send(message);
  await new Promise((resolve) => setImmediate(resolve));
  return messages.find((row) => row.id === message.id);
}

test("read-only mode lists only read-only MCP tools", async () => {
  await withFakeManager(fakeManager, async () => {
    const response = await request(true, { id: 1, method: "tools/list" });
    const names = (response?.result?.tools || []).map((tool) => tool.name);
    assert.deepEqual(names, ["search_issues"]);
    assert.equal(lastReadOnlyOnly, true, "транспорт обязан просить read-only набор");
  });
});

test("Agent mode lists write MCP tools too (gated by approvals at call time)", async () => {
  await withFakeManager(fakeManager, async () => {
    const response = await request(false, { id: 2, method: "tools/list" });
    const names = (response?.result?.tools || []).map((tool) => tool.name);
    assert.deepEqual(names, ["search_issues", "create_issue"]);
    assert.equal(lastReadOnlyOnly, false);
  });
});

test("tools/call reaches the manager with the qualified name", async () => {
  await withFakeManager(fakeManager, async () => {
    calls.length = 0;
    const response = await request(false, {
      id: 3,
      method: "tools/call",
      params: { name: "create_issue", arguments: { summary: "x" } },
    });
    assert.equal(response?.result?.content?.[0]?.text, "ok");
    assert.deepEqual(calls, [
      { qualified: "mcp__jira__create_issue", args: '{"summary":"x"}' },
    ]);
  });
});

test("tools of other servers are not exposed through this transport", async () => {
  const mixedManager = {
    ...fakeManager,
    async listOpenAiTools() {
      return [
        { function: { name: "mcp__figma__get_file", description: "" } },
        { function: { name: "mcp__jira__search_issues", description: "" } },
      ];
    },
  };
  await withFakeManager(mixedManager, async () => {
    const response = await request(false, { id: 4, method: "tools/list" });
    const names = (response?.result?.tools || []).map((tool) => tool.name);
    assert.deepEqual(names, ["search_issues"]);
  });
});

test("without a manager the transport answers instead of throwing", async () => {
  await withFakeManager(undefined, async () => {
    const response = await request(false, { id: 5, method: "tools/list" });
    assert.deepEqual(response?.result?.tools, []);
  });
});

test("initialize advertises tools/list_changed", async () => {
  await withFakeManager(fakeManager, async () => {
    const response = await request(false, {
      id: 6,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" },
    });
    assert.equal(response?.result?.capabilities?.tools?.listChanged, true);
  });
});

test("a server that lands mid-session announces its tools", async () => {
  const listeners = new Set();
  let statuses = [
    { id: "jira", name: "Jira", enabled: true, state: "connecting", toolCount: 0 },
  ];
  const manager = {
    ...fakeManager,
    listServerStatuses: () => statuses,
    onServersChanged(listener) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
  };
  await withFakeManager(manager, async () => {
    const transport = createHarborMcpTransport("jira", false);
    const messages = [];
    transport.onMessage((row) => messages.push(row));

    await transport.send({ id: 10, method: "tools/list" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      messages.filter((row) => row.method),
      [],
      "пока сервер подключается — тишина"
    );
    assert.equal(listeners.size, 1, "транспорт следит за статусом сервера");

    // Менеджер сообщает: сервер подключился и принёс инструменты.
    statuses = [
      { id: "jira", name: "Jira", enabled: true, state: "connected", toolCount: 2 },
    ];
    for (const listener of [...listeners]) listener();

    assert.deepEqual(
      messages.filter((row) => row.method).map((row) => row.method),
      ["notifications/tools/list_changed"]
    );

    // Pi перечитывает список — инструменты на месте.
    const response = await new Promise((resolve) => {
      transport.onMessage((row) => {
        if (row.id === 11) resolve(row);
      });
      void transport.send({ id: 11, method: "tools/list" });
    });
    assert.deepEqual(
      response.result.tools.map((tool) => tool.name),
      ["search_issues", "create_issue"]
    );

    await transport.close();
    assert.equal(listeners.size, 0, "наблюдатель снимается при закрытии");
  });
});
