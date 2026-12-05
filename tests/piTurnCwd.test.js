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

const { workspaceCwd } = require(path.join(OUT, "runtime/piTurnRunner.js"));

const originalFolders = stub.workspace.workspaceFolders;

test.after(() => {
  stub.workspace.workspaceFolders = originalFolders;
});

test("a Pi turn runs in the workspace folder, not the extension storage", () => {
  stub.workspace.workspaceFolders = [
    { uri: { fsPath: "/repo/project" }, name: "project", index: 0 },
  ];
  assert.equal(
    workspaceCwd({ storageUri: { fsPath: "/ext/workspaceStorage/abc" } }),
    "/repo/project",
    "shell/файловые инструменты, скиллы и AGENTS.md берутся из репозитория"
  );
});

test("without a workspace folder it falls back to storageUri", () => {
  stub.workspace.workspaceFolders = [];
  assert.equal(
    workspaceCwd({ storageUri: { fsPath: "/ext/workspaceStorage/abc" } }),
    "/ext/workspaceStorage/abc"
  );
});
