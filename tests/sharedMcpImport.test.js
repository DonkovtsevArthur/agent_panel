const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { importSharedMcpServers } = require("../out/mcp/sharedImport.js");

function tmp(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `harbor-shared-mcp-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

test("imports MCP servers from shared ~/.harbor/settings.json once", () => {
  const sharedDir = tmp("shared");
  const dataDir = tmp("desktop");
  writeJson(path.join(sharedDir, "settings.json"), {
    "mcp.servers": [
      { id: "jira", name: "Jira", enabled: true, transport: "stdio", command: "harbor-jira", args: [], env: { JIRA_URL: "https://jira.example" } },
    ],
    agentPanel: {
      mcp: {
        servers: [
          { id: "jira", name: "Jira", enabled: true, transport: "stdio", command: "harbor-jira", args: [] },
        ],
      },
    },
  });
  writeJson(path.join(sharedDir, "secrets.json"), {
    "agentPanel.mcp.env.jira": '{"JIRA_PERSONAL_TOKEN":"tok"}',
    "agentPanel.figma.oauth.tokens": "unrelated",
  });
  const settingsPath = path.join(dataDir, "settings.json");
  writeJson(settingsPath, { providers: [], models: [] });

  const result = importSharedMcpServers(settingsPath, { sharedDir });
  assert.equal(result.changed, true);
  assert.equal(result.serversAdded, 1);
  assert.equal(result.secretsAdded, 1);

  const saved = readJson(settingsPath);
  const servers = saved["mcp.servers"];
  assert.equal(servers.length, 1);
  assert.equal(servers[0].id, "jira");
  assert.equal(servers[0].command, "harbor-jira");
  assert.equal(saved.agentPanel.mcp.servers.length, 1);
  assert.equal(saved.providers.length, 0, "other settings survive");
  assert.equal(saved["mcp.sharedServersImported"], true);

  const secrets = readJson(path.join(dataDir, "secrets.json"));
  assert.equal(secrets["agentPanel.mcp.env.jira"], '{"JIRA_PERSONAL_TOKEN":"tok"}');
  assert.equal(secrets["agentPanel.figma.oauth.tokens"], undefined);

  // Second run does not re-add a server the user deleted in Desktop.
  saved["mcp.servers"] = [];
  saved.agentPanel.mcp.servers = [];
  writeJson(settingsPath, saved);
  const second = importSharedMcpServers(settingsPath, { sharedDir });
  assert.equal(second.changed, false);
  assert.equal(readJson(settingsPath)["mcp.servers"].length, 0);
});

test("local Desktop servers win over shared rows with the same id", () => {
  const sharedDir = tmp("shared");
  const dataDir = tmp("desktop");
  writeJson(path.join(sharedDir, "settings.json"), {
    "mcp.servers": [
      { id: "jira", name: "Jira (shared)", enabled: true, transport: "stdio", command: "harbor-jira" },
      { id: "confluence", name: "Confluence", enabled: true, transport: "stdio", command: "harbor-confluence" },
    ],
  });
  const settingsPath = path.join(dataDir, "settings.json");
  writeJson(settingsPath, {
    "mcp.servers": [
      { id: "jira", name: "My Jira", enabled: false, transport: "stdio", command: "my-jira" },
    ],
  });

  const result = importSharedMcpServers(settingsPath, { sharedDir });
  assert.equal(result.serversAdded, 1);
  const saved = readJson(settingsPath);
  assert.deepEqual(
    saved["mcp.servers"].map((s) => [s.id, s.name]),
    [
      ["jira", "My Jira"],
      ["confluence", "Confluence"],
    ]
  );
});

test("no-op when the target is the shared file or has no shared servers", () => {
  const sharedDir = tmp("shared");
  const sharedPath = path.join(sharedDir, "settings.json");
  writeJson(sharedPath, {
    "mcp.servers": [{ id: "jira", name: "Jira", transport: "stdio", command: "harbor-jira" }],
  });
  const same = importSharedMcpServers(sharedPath, { sharedDir });
  assert.equal(same.changed, false);
  assert.deepEqual(readJson(sharedPath)["mcp.servers"].length, 1);

  const otherShared = tmp("empty-shared");
  const settingsPath = path.join(tmp("desktop"), "settings.json");
  writeJson(settingsPath, {});
  const empty = importSharedMcpServers(settingsPath, { sharedDir: otherShared });
  assert.equal(empty.changed, false);
  assert.equal(readJson(settingsPath)["mcp.servers"], undefined);
});
