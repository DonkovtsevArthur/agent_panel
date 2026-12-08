const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `config` pulls in `vscode` — alias the headless stub exactly like
// scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  TOOL_ACTIVATE_TOOL,
  TOOL_SEARCH_TOOL,
  metaActivationToolName,
} = require(path.join(OUT, "toolLoadout.js"));
const { getConfig } = require(path.join(OUT, "config.js"));

function install(agentPanel) {
  stub.HarborHeadless.install({
    workspaceRoot: process.cwd(),
    settings: { agentPanel },
  });
}

test("meta tool is tools_activate unless tool_search is enabled", () => {
  assert.equal(TOOL_ACTIVATE_TOOL, "tools_activate");
  assert.equal(TOOL_SEARCH_TOOL, "tool_search");
  assert.equal(metaActivationToolName(false), "tools_activate");
  assert.equal(metaActivationToolName(true), "tool_search");
});

test("tool_search is off by default", () => {
  install({});
  assert.equal(getConfig().tools.toolSearch, false);
  assert.equal(metaActivationToolName(getConfig().tools.toolSearch), "tools_activate");
});

test("setting on → the meta tool becomes tool_search", () => {
  install({ tools: { toolSearch: true } });
  assert.equal(getConfig().tools.toolSearch, true);
  assert.equal(metaActivationToolName(getConfig().tools.toolSearch), "tool_search");
});

test("the setting is opt-in — any other value stays off", () => {
  install({ tools: { toolSearch: false } });
  assert.equal(getConfig().tools.toolSearch, false);
  install({ tools: { toolSearch: "yes" } });
  assert.equal(getConfig().tools.toolSearch, false);
});
