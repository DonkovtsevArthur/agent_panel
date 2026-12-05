const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does. The MCP manager
// arrives through the bundled `mcpBundle` (`getMcpManager` is a non-configurable
// getter there), so it is faked at the module boundary as well.
let activeManager;
// The warm-up tests reuse the same seam: the manager gains a prewarm counter
// (and can pretend to be missing / broken), and the Pi runner is swapped for a
// fake once `armPiRunnerFake` is set.
const calls = { mcpPrewarm: 0, piPrewarm: 0 };
let mcpMode = "manager"; // "manager" | "missing" | "throw"
let armPiRunnerFake = false;
const fakeMcpBundle = {
  getMcpManager: () => {
    if (mcpMode === "throw") throw new Error("manager not ready");
    if (mcpMode === "missing") return undefined;
    return {
      ...activeManager,
      prewarmCustomServers: () => {
        calls.mcpPrewarm += 1;
      },
    };
  },
};
const fakePiRunner = {
  prewarmPiRuntime: async () => {
    calls.piPrewarm += 1;
  },
};
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  if (/mcpBundle/.test(request)) return fakeMcpBundle;
  if (armPiRunnerFake && /runtime\/piTurnRunner/.test(request)) return fakePiRunner;
  return originalLoad.call(this, request, ...rest);
};

const { pickExposedMcpServers, pendingMcpServerNames } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));
const { buildPendingMcpNote } = require(path.join(OUT, "piTurnPrompt.js"));
const { harborMcpToolFingerprint } = require(path.join(
  OUT,
  "mcp/harborTools.js"
));
// Loaded here, but its dynamic imports resolve at call time — the Pi runner
// fake is armed by the warm-up tests below.
const { warmUpAgentRuntime } = require(path.join(OUT, "runtimeWarmup.js"));

test("native Atlassian servers reach Pi before they connect", () => {
  const ids = pickExposedMcpServers(
    [
      { id: "figma", name: "Figma", enabled: true, state: "connected", toolCount: 47 },
      { id: "jira", name: "Jira", enabled: true, state: "disconnected", toolCount: 0 },
    ],
    // Static tool list: the native client connects on the first call.
    ["jira"]
  ).map((server) => server.id);

  assert.deepEqual(ids, ["figma", "jira"]);
});

test("disabled, errored and tool-less servers stay out", () => {
  const ids = pickExposedMcpServers(
    [
      { id: "figma", name: "Figma", enabled: true, state: "connected", toolCount: 3 },
      { id: "custom", name: "Custom", enabled: true, state: "connected", toolCount: 0 },
      { id: "jira", name: "Jira", enabled: true, state: "error", toolCount: 0 },
      { id: "off", name: "Off", enabled: false, state: "connected", toolCount: 5 },
    ],
    []
  ).map((server) => server.id);

  assert.deepEqual(ids, ["figma"]);
});

test("server names fall back to the id", () => {
  assert.deepEqual(
    pickExposedMcpServers(
      [{ id: "jira", enabled: true, state: "disconnected" }],
      ["jira"]
    ),
    [{ id: "jira", name: "jira" }]
  );
});

test("servers still connecting reach Pi — their tools land mid-turn", () => {
  const ids = pickExposedMcpServers(
    [
      { id: "slow", name: "Slow", enabled: true, state: "connecting", toolCount: 0 },
      { id: "err", name: "Err", enabled: true, state: "error", toolCount: 0 },
      { id: "off", name: "Off", enabled: false, state: "connecting", toolCount: 0 },
    ],
    []
  ).map((server) => server.id);

  assert.deepEqual(ids, ["slow"]);
});

test("pending servers are the connecting ones without a static tool list", () => {
  const statuses = [
    { id: "slow", name: "Slow", enabled: true, state: "connecting", toolCount: 0 },
    { id: "jira", name: "Jira", enabled: true, state: "connecting", toolCount: 0 },
    { id: "up", name: "Up", enabled: true, state: "connected", toolCount: 5 },
    { id: "off", name: "Off", enabled: false, state: "connecting", toolCount: 0 },
  ];
  assert.deepEqual(pendingMcpServerNames(statuses, ["jira"]), ["Slow"]);
  assert.deepEqual(pendingMcpServerNames(statuses, []), ["Slow", "Jira"]);
});

test("the note makes the model wait for the tools instead of giving up", () => {
  assert.equal(buildPendingMcpNote([], "ru"), "");
  const ru = buildPendingMcpNote(["Jira", "Jira", ""], "ru");
  assert.match(ru, /Jira/);
  assert.match(ru, /дождись/);
  assert.equal(ru.match(/Jira/g).length, 1, "имя сервера без дублей");
  assert.match(buildPendingMcpNote(["Jira"], "en"), /wait and call them/);
});

test("the fingerprint waits out servers still connecting after a reload", async () => {
  // The guarantee `harborMcpToolFingerprint` is written around: the session
  // must not be created without servers that are still connecting — so the
  // tool list is read only after `awaitPendingCustomServers` settled.
  let waited = false;
  let askedReadonly;
  activeManager = {
    async awaitPendingCustomServers() {
      await new Promise((resolve) => setTimeout(resolve, 20));
      waited = true;
    },
    async listOpenAiTools(readonlyOnly) {
      assert.equal(waited, true, "tool list after the wait, never before");
      askedReadonly = readonlyOnly;
      return [
        { function: { name: "mcp__jira__jira_search" } },
        { function: { name: "mcp__confluence__search_pages" } },
      ];
    },
  };
  try {
    const fingerprint = await harborMcpToolFingerprint(true);
    assert.equal(askedReadonly, true, "readonly mode reaches the tool list");
    assert.equal(
      fingerprint,
      "mcp__confluence__search_pages,mcp__jira__jira_search",
      "sorted names — the fingerprint must be order-independent"
    );
  } finally {
    activeManager = undefined;
  }
});

test("fingerprint never moves: order, duplicates and blank names are normalized", async () => {
  // Same effective tool set, different listings — the session must not be
  // recreated because a server re-announced a tool or reordered its list.
  const listA = [
    { function: { name: "mcp__jira__jira_search" } },
    { function: { name: "mcp__confluence__search_pages" } },
    { function: { name: "   " } },
    { function: {} },
  ];
  const listB = [
    { function: { name: "mcp__confluence__search_pages" } },
    { function: { name: " mcp__jira__jira_search " } },
    { function: { name: "mcp__jira__jira_search" } },
    { function: { name: "" } },
  ];
  activeManager = {
    async awaitPendingCustomServers() {},
    async listOpenAiTools() {
      return listA;
    },
  };
  try {
    const first = await harborMcpToolFingerprint(false);
    activeManager.listOpenAiTools = async () => listB;
    const second = await harborMcpToolFingerprint(false);
    assert.equal(
      first,
      "mcp__confluence__search_pages,mcp__jira__jira_search",
      "trimmed, sorted, blank names dropped"
    );
    assert.equal(second, first, "reordered + duplicated listing gives the same fingerprint");
    assert.equal(second.split(",").length, 2, "a repeated name collapses to one entry");
  } finally {
    activeManager = undefined;
  }
});

test("without an MCP manager the fingerprint is empty, not an error", async () => {
  mcpMode = "missing";
  try {
    assert.equal(await harborMcpToolFingerprint(false), "");
  } finally {
    mcpMode = "manager";
  }
});

test("a broken wait degrades to an empty fingerprint", async () => {
  activeManager = {
    async awaitPendingCustomServers() {
      throw new Error("connect failed");
    },
    async listOpenAiTools() {
      throw new Error("must not be reached");
    },
  };
  try {
    assert.equal(await harborMcpToolFingerprint(false), "");
  } finally {
    activeManager = undefined;
  }
});

/** The warm-up is intentionally async — wait until its counters move. */
async function settle(predicate, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(predicate(), "warm-up did not finish in time");
}

test("warm-up is fire-and-forget and runs both prewarms", async () => {
  armPiRunnerFake = true;
  try {
    // Activation must never await this: the call returns nothing to await
    // and the MCP connects + Pi runtime import continue in the background.
    assert.equal(warmUpAgentRuntime(), undefined);
    await settle(() => calls.mcpPrewarm === 1 && calls.piPrewarm === 1);
  } finally {
    armPiRunnerFake = false;
  }
});

test("without an MCP manager the Pi prewarm still runs", async () => {
  // Called before `initMcpManager` (or after a failed init): the MCP half is
  // skipped instead of throwing, the Pi half still warms the runtime.
  armPiRunnerFake = true;
  mcpMode = "missing";
  try {
    warmUpAgentRuntime();
    await settle(() => calls.piPrewarm === 2);
    assert.equal(calls.mcpPrewarm, 1, "no manager → no MCP prewarm");
  } finally {
    mcpMode = "manager";
    armPiRunnerFake = false;
  }
});

test("a failing MCP prewarm does not stop the Pi prewarm", async () => {
  armPiRunnerFake = true;
  mcpMode = "throw";
  try {
    warmUpAgentRuntime();
    await settle(() => calls.piPrewarm === 3);
    assert.equal(calls.mcpPrewarm, 1, "the failure is contained");
  } finally {
    mcpMode = "manager";
    armPiRunnerFake = false;
  }
});
