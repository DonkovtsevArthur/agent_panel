// Desktop/веб/JetBrains: навигация локальна — фоновое обновление списка
// агентов и синхронизация общего файла сессии не должны выкидывать из
// открытых «Настроек» в чат.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { HeadlessPanelHost } = require(path.join(OUT, "headlessPanelHost.js"));

function waitFor(predicate, timeoutMs = 1500) {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      if (predicate() || Date.now() - started >= timeoutMs) {
        resolve();
        return;
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

test("settings stay open across agentsList refresh and session sync", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-settings-"));
  const sessionPath = path.join(dir, "session.json");
  const emitted = [];
  const host = new HeadlessPanelHost({
    workspaceRoot: dir,
    sessionPath,
    settingsPath: path.join(dir, "settings.json"),
    emit: (message) => emitted.push(message),
  });
  try {
    await host.handleWebviewMessage({ type: "ready", surface: "panel" });
    await host.handleWebviewMessage({ type: "newAgent" });
    const store = JSON.parse(fs.readFileSync(sessionPath, "utf8"));
    const agentId = store.activeAgentId;

    emitted.length = 0;
    await host.handleWebviewMessage({ type: "showSettings" });
    assert.ok(
      emitted.some((message) => message.type === "showSettings"),
      "settings screen is requested"
    );

    // A background list refresh (rename/persist) must report screen=settings
    // and must not navigate the single-window panel back to chat.
    emitted.length = 0;
    await host.handleWebviewMessage({
      type: "renameAgent",
      agentId,
      name: "Renamed",
    });
    const lists = emitted.filter((message) => message.type === "agentsList");
    assert.ok(lists.length > 0, "rename refreshes the agents list");
    assert.equal(lists[lists.length - 1].screen, "settings");
    assert.ok(
      !emitted.some((message) => message.type === "showChat"),
      "agentsList refresh must not yank out of settings"
    );

    // Another Harbor version (VS Code / web / Desktop) updates the shared
    // session file while settings are open.
    emitted.length = 0;
    const remote = JSON.parse(fs.readFileSync(sessionPath, "utf8"));
    const chat = remote.chats[remote.activeChatId];
    chat.title = "External update";
    chat.updatedAt = Date.now() + 1000;
    fs.writeFileSync(sessionPath, JSON.stringify(remote, null, 2));
    await waitFor(() =>
      emitted.some((message) => message.type === "agentsList")
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(
      !emitted.some(
        (message) =>
          message.type === "showChat" ||
          (message.type === "agentsList" && message.screen === "chat")
      ),
      "session sync must not navigate away from settings"
    );

    // Deliberate navigation (back to chat) still works.
    emitted.length = 0;
    await host.handleWebviewMessage({ type: "openAgent", agentId });
    assert.ok(
      emitted.some((message) => message.type === "showChat"),
      "opening a chat still navigates to the chat screen"
    );
  } finally {
    host.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
