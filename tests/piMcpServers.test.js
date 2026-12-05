const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { pickExposedMcpServers, pendingMcpServerNames } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));
const { buildPendingMcpNote } = require(path.join(OUT, "piTurnPrompt.js"));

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
