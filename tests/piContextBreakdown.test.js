const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` pulls in the runtime config, which loads `vscode`, and the MCP
// manager through `mcpBundle` — both are faked at the module boundary: the
// bundled out/mcpBundle.js exposes `getMcpManager` as a non-configurable
// getter, so the seam is the require itself (same as piMcpExposure.test.js).
const OUT = path.join(__dirname, "..", "out");
let activeMcpManager;
const fakeMcpBundle = {
  getMcpManager: () => activeMcpManager,
};
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  if (/mcpBundle/.test(request)) return fakeMcpBundle;
  return originalLoad.call(this, request, ...rest);
};

const {
  buildPiContextBreakdown,
  disposePiChatSession,
} = require(path.join(OUT, "runtime/piTurnRunner.js"));
const {
  createToolLoadoutState,
  notePresentTools,
} = require(path.join(OUT, "toolLoadout.js"));
const {
  setSessionToolLoadout,
  listHarborDeferredSystemTools,
} = require(path.join(OUT, "toolLoadoutExtension.js"));

/** A loadout state whose whole optional catalog is present but not activated. */
function hiddenLoadoutState() {
  const state = createToolLoadoutState("pi");
  notePresentTools(
    state,
    state.optional.map((tool) => tool.name)
  );
  return state;
}

const REQUEST = {
  systemPrompt: "sys",
  tools: [{ name: "read", description: "Read files", inputSchema: {} }],
  messages: [{ role: "user", content: "hi" }],
};

function breakdownOptions(overrides = {}) {
  return {
    model: "some-plain-chat-model",
    readonlyMode: false,
    sessionId: "chat-b4",
    autoCompact: { enabled: true, thresholdTokens: 0 },
    usage: { promptTokens: 100, completionTokens: 10 },
    ...overrides,
  };
}

test("buildPiContextBreakdown carries deferred MCP and system tools", () => {
  // Fake MCP manager: one tools-on-demand dispatcher the request never sends.
  activeMcpManager = {
    listDeferredOpenAiTools: () => [
      {
        function: {
          name: "mcp__figma__get_code_connect_map",
          description: "deferred dispatcher",
          parameters: {},
        },
      },
    ],
  };
  try {
    setSessionToolLoadout("chat-b4", hiddenLoadoutState());
    const breakdown = buildPiContextBreakdown(REQUEST, breakdownOptions());

    // deferredMcpTools: hidden behind dispatchers, counted separately.
    assert.ok(breakdown.deferred.mcpTools > 0, "deferred MCP tokens counted");
    assert.ok(
      breakdown.mcpTools.some(
        (tool) => tool.deferred && tool.name === "mcp__figma__get_code_connect_map"
      ),
      "deferred MCP tool listed with the deferred flag"
    );

    // deferredSystemTools: the session's hidden loadout tools.
    const expected = listHarborDeferredSystemTools("chat-b4");
    assert.ok(expected.length > 0, "loadout state registered under the session key");
    assert.ok(breakdown.deferred.systemTools > 0, "deferred system tokens counted");

    // The request snapshot itself still lands in the breakdown.
    assert.equal(breakdown.contextWindow > 0, true);
    assert.equal(breakdown.calibrated, true);
  } finally {
    activeMcpManager = undefined;
    disposePiChatSession("chat-b4");
  }
});

test("buildPiContextBreakdown uses the registered session key (B4d ↔ B5)", () => {
  setSessionToolLoadout("chat-b4", hiddenLoadoutState());
  try {
    // Same key the runtime registers under → the hidden tools are found.
    const withKey = buildPiContextBreakdown(REQUEST, breakdownOptions());
    assert.ok(withKey.deferred.systemTools > 0);

    // An unknown key contributes nothing — proves the lookup is keyed.
    const withoutKey = buildPiContextBreakdown(
      REQUEST,
      breakdownOptions({ sessionId: "no-such-chat" })
    );
    assert.equal(withoutKey.deferred.systemTools, 0);
  } finally {
    disposePiChatSession("chat-b4");
  }
});

test("disposePiChatSession releases the registered tool-loadout state", () => {
  setSessionToolLoadout("chat-b5", hiddenLoadoutState());
  assert.ok(listHarborDeferredSystemTools("chat-b5").length > 0);

  disposePiChatSession("chat-b5");

  assert.deepEqual(
    listHarborDeferredSystemTools("chat-b5"),
    [],
    "state gone after discard/evict"
  );
});
