const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MCP_PRESETS,
  getMcpPreset,
  mcpPresetToModalPrefill,
} = require("../out/mcp/presets.js");

test("MCP_PRESETS includes Playwright, Chrome DevTools (stdio), GitHub / GitLab (http), Jira and Confluence", () => {
  assert.deepEqual(
    MCP_PRESETS.map((p) => p.id),
    ["playwright", "chrome-devtools", "github", "jira", "confluence", "gitlab"]
  );
  const cd = getMcpPreset("chrome-devtools");
  assert.equal(cd.transport, "stdio");
  assert.equal(cd.command, "npx");
  assert.ok(cd.args.includes("chrome-devtools-mcp@latest"));

  const pw = getMcpPreset("playwright");
  assert.ok(pw);
  assert.equal(pw.transport, "stdio");
  assert.equal(pw.command, "npx");
  assert.ok(pw.args.includes("@playwright/mcp@latest"));
  assert.ok(pw.args.includes("--headless"));

  const gh = getMcpPreset("github");
  assert.ok(gh);
  assert.equal(gh.transport, "http");
  assert.match(gh.url, /api\.githubcopilot\.com/);
  assert.equal(gh.needsBearerToken, true);

  const gl = getMcpPreset("gitlab");
  assert.ok(gl);
  assert.equal(gl.transport, "http");
  assert.match(gl.url, /\/api\/mcp$/);
  assert.equal(gl.needsBearerToken, true);
});

test("mcpPresetToModalPrefill maps fields for the edit modal", () => {
  const pw = getMcpPreset("playwright");
  const prefill = mcpPresetToModalPrefill(pw);
  assert.equal(prefill.transport, "stdio");
  assert.equal(prefill.command, "npx");
  assert.match(prefill.argsText, /@playwright\/mcp@latest/);
  assert.equal(prefill.needsBearerToken, false);

  const gh = getMcpPreset("github");
  const ghPrefill = mcpPresetToModalPrefill(gh);
  assert.equal(ghPrefill.transport, "http");
  assert.ok(ghPrefill.url.startsWith("https://"));
  assert.equal(ghPrefill.needsBearerToken, true);
});
