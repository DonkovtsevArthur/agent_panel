const test = require("node:test");
const assert = require("node:assert/strict");

const {
  TOOL_ACTIVATE_TOOL,
  activateTools,
  buildActivateToolDescription,
  createToolLoadoutState,
  deferredToolDefs,
  describeActivation,
  describeLoadoutCatalog,
  hiddenOptionalTools,
  loadoutFingerprint,
  narrowDeclaredTools,
  notePresentTools,
  optionalToolsFor,
} = require("../out/toolLoadout.js");

const tool = (name, description = `${name} schema`) => ({ name, description });

const HARBOR_UNIVERSE = [
  tool("read_files"),
  tool("search_codebase"),
  tool("run_commands"),
  tool("editor"),
  tool("apply_patch"),
  tool("ask_question"),
  tool("submit_and_exit"),
  tool("update_todo"),
  tool("verify_edits"),
  tool("fetch_web_content"),
  tool("http_request"),
  tool("code_nav"),
  tool("rename_symbol"),
  tool("remember"),
  tool("spawn_agent"),
  tool(TOOL_ACTIVATE_TOOL),
  // MCP tools are never managed by the loadout.
  tool("mcp__figma__get_screenshot"),
];

function harborState() {
  const state = createToolLoadoutState("harbor", "linux");
  notePresentTools(state, HARBOR_UNIVERSE.map((t) => t.name));
  return state;
}

test("optional tool tables are runtime-specific and platform-aware", () => {
  const harbor = optionalToolsFor("harbor", "linux").map((t) => t.name);
  assert.ok(harbor.includes("fetch_web_content"));
  assert.ok(harbor.includes("remember"));
  assert.ok(!harbor.includes("read_files"));

  const piLinux = optionalToolsFor("pi", "linux").map((t) => t.name);
  assert.ok(piLinux.includes("find"));
  assert.ok(!piLinux.includes("powershell"));

  const piWin = optionalToolsFor("pi", "win32").map((t) => t.name);
  assert.ok(piWin.includes("powershell"));
});

test("narrowDeclaredTools hides the optional tail until activation", () => {
  const state = harborState();
  const declared = narrowDeclaredTools(HARBOR_UNIVERSE, state).map((t) => t.name);

  // Hot path, UX tools and the finish protocol stay.
  for (const name of [
    "read_files",
    "search_codebase",
    "run_commands",
    "editor",
    "apply_patch",
    "ask_question",
    "submit_and_exit",
    "update_todo",
    "verify_edits",
    TOOL_ACTIVATE_TOOL,
  ]) {
    assert.ok(declared.includes(name), `${name} must stay declared`);
  }
  // The tail is deferred.
  for (const name of ["fetch_web_content", "http_request", "code_nav", "rename_symbol", "remember", "spawn_agent"]) {
    assert.ok(!declared.includes(name), `${name} must be deferred`);
  }
  // Unmanaged tools are untouched.
  assert.ok(declared.includes("mcp__figma__get_screenshot"));
});

test("tools_activate carries a catalog of the deferred tools", () => {
  const state = harborState();
  const declared = narrowDeclaredTools(HARBOR_UNIVERSE, state);
  const meta = declared.find((t) => t.name === TOOL_ACTIVATE_TOOL);
  assert.ok(meta, "meta tool must stay declared");
  assert.match(meta.description, /Optional tools/);
  assert.match(meta.description, /remember/);
  assert.match(meta.description, /spawn_agent/);
  // Core tools never show up in the catalog.
  assert.doesNotMatch(meta.description, /read_files/);
});

test("activation is sticky and only for optional tools", () => {
  const state = harborState();
  narrowDeclaredTools(HARBOR_UNIVERSE, state);

  const first = activateTools(state, ["remember", "read_files", "nope"]);
  assert.deepEqual(first.activated, ["remember"]);
  assert.deepEqual(first.alreadyAvailable, ["read_files"]);
  assert.deepEqual(first.unknown, ["nope"]);

  const declared = narrowDeclaredTools(HARBOR_UNIVERSE, state).map((t) => t.name);
  assert.ok(declared.includes("remember"), "activated tool is now declared");
  assert.ok(!declared.includes("spawn_agent"), "the rest stays deferred");

  // Second activation of the same name reports it as already available.
  const second = activateTools(state, "remember");
  assert.deepEqual(second.activated, []);
  assert.deepEqual(second.alreadyAvailable, ["remember"]);
});

test("activation accepts a single name and ignores blanks", () => {
  const state = harborState();
  const result = activateTools(state, ["", "http_request", null]);
  assert.deepEqual(result.activated, ["http_request"]);
});

test("deferred tool defs shrink as tools are activated", () => {
  const state = harborState();
  narrowDeclaredTools(HARBOR_UNIVERSE, state);
  const before = deferredToolDefs(state).map((t) => t.name);
  assert.ok(before.includes("fetch_web_content"));
  assert.ok(before.includes("remember"));

  activateTools(state, ["remember"]);
  const after = deferredToolDefs(state).map((t) => t.name);
  assert.ok(!after.includes("remember"));
  assert.ok(after.includes("fetch_web_content"));
  assert.deepEqual(
    hiddenOptionalTools(state).map((t) => t.name),
    after
  );
});

test("activation result and catalog read as plain text", () => {
  const state = harborState();
  narrowDeclaredTools(HARBOR_UNIVERSE, state);
  const result = activateTools(state, ["code_nav", "editor", "ghost"]);
  const text = describeActivation(result);
  assert.match(text, /Activated: code_nav/);
  assert.match(text, /Already available.*editor/);
  assert.match(text, /Unknown tools.*ghost/);

  const catalog = describeLoadoutCatalog(state);
  assert.match(catalog, /code_nav: .* — on/);
  assert.match(catalog, /remember: .* — off/);
});

test("empty session reports no catalog and nothing to activate", () => {
  const state = createToolLoadoutState("pi", "linux");
  assert.match(describeLoadoutCatalog(state), /No optional tools/);
  assert.match(describeActivation(activateTools(state, [])), /Nothing to activate/);
  assert.match(buildActivateToolDescription(state), /Turn on optional tools/);
});

test("loadout fingerprint only tracks the setting", () => {
  assert.equal(loadoutFingerprint(true), "on");
  assert.equal(loadoutFingerprint(false), "off");
});
