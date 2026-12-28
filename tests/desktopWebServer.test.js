"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { startDesktopWebServer } = require("../out/desktopHost/server");

function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `harbor-webdesk-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fakeRuntime() {
  const dir = tempDir("runtime");
  // Фейковый sidecar: на каждый JSON-RPC-запрос отвечает hostToWebview.
  fs.writeFileSync(
    path.join(dir, "harborSidecar.js"),
    `let buf = "";
process.stdin.on("data", (chunk) => {
  buf += chunk.toString("utf8");
  let idx;
  while ((idx = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const req = JSON.parse(line);
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", method: "hostToWebview", params: { type: "echo", id: req.id } }) + "\\n");
  }
});
process.stderr.write("fake sidecar ready\\n");
`,
  );
  return dir;
}

function fakeStatic() {
  const dir = tempDir("static");
  fs.writeFileSync(
    path.join(dir, "index.html"),
    '<!doctype html><html><head><script defer src="desktop.js"></script></head><body>desktop</body></html>',
  );
  fs.writeFileSync(path.join(dir, "desktop.js"), "console.log('desktop');");
  return dir;
}

test("web desktop server: перестановка и удаление проекта из списка", async () => {
  const dataDir = tempDir("data");
  const alpha = fs.realpathSync(tempDir("alpha"));
  const beta = fs.realpathSync(tempDir("beta"));
  const gamma = fs.realpathSync(tempDir("gamma"));
  fs.writeFileSync(
    path.join(dataDir, "projects.json"),
    JSON.stringify({
      active: alpha,
      folders: [
        { path: alpha, expanded: true, color: "" },
        { path: beta, expanded: false, color: "#3b82c4" },
        { path: gamma, expanded: true, color: "" },
      ],
    }),
  );
  const server = await startDesktopWebServer({
    staticDir: fakeStatic(),
    runtimeDir: fakeRuntime(),
    dataDir,
  });
  try {
    const url = new URL(server.url);
    const cookie = `harbor_desktop_token=${url.searchParams.get("token")}`;
    const rpc = async (cmd, body = {}) => {
      const response = await fetch(`${url.origin}/rpc/${cmd}`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return response.json();
    };

    const initial = await rpc("initial_workspace");
    assert.equal(initial.ok, true);
    assert.equal(initial.result.path, alpha);

    const moved = await rpc("move_project", { path: gamma, index: 0 });
    assert.equal(moved.ok, true);
    const afterMove = await rpc("get_projects");
    assert.deepEqual(
      afterMove.result.folders.map((folder) => folder.path),
      [gamma, alpha, beta],
    );
    assert.equal(afterMove.result.folders[2].color, "#3b82c4");

    const removed = await rpc("remove_project", { path: alpha });
    assert.equal(removed.ok, true);
    assert.equal(removed.result.active, null);
    assert.deepEqual(
      removed.result.folders.map((folder) => folder.path),
      [gamma, beta],
    );
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, "projects.json"), "utf8"));
    assert.equal(stored.active, null);
    assert.deepEqual(stored.folders.map((folder) => folder.path), [gamma, beta]);

    assert.equal((await rpc("remove_project", { path: alpha })).ok, false);
    assert.equal((await rpc("move_project", { path: alpha, index: 0 })).ok, false);
  } finally {
    await server.close();
  }
});

test("web desktop server: вкладки правой панели по сессиям сохраняются на диск", async () => {
  const dataDir = tempDir("data");
  const server = await startDesktopWebServer({
    staticDir: fakeStatic(),
    runtimeDir: fakeRuntime(),
    dataDir,
  });
  try {
    const url = new URL(server.url);
    const cookie = `harbor_desktop_token=${url.searchParams.get("token")}`;
    const rpc = async (cmd, body = {}) => {
      const response = await fetch(`${url.origin}/rpc/${cmd}`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return response.json();
    };

    const empty = await rpc("load_dock_state");
    assert.equal(empty.ok, true);
    assert.deepEqual(empty.result, {});

    const state = {
      "/tmp/project\u0000chat-1": {
        tabs: [{ kind: "terminal", title: "Терминал 1" }],
        active: 0,
        lastKind: "terminal",
        open: true,
      },
    };
    const saved = await rpc("save_dock_state", { sessions: state });
    assert.equal(saved.ok, true);
    const loaded = await rpc("load_dock_state");
    assert.equal(loaded.ok, true);
    assert.deepEqual(loaded.result, state);
    const raw = fs.readFileSync(path.join(dataDir, "dock-state.json"), "utf8");
    assert.match(raw, /Терминал 1/);
  } finally {
    await server.close();
  }
});

test("web desktop server: auth, static shim, rpc projects and sidecar events", async () => {
  const dataDir = tempDir("data");
  const projectDir = tempDir("project");
  const server = await startDesktopWebServer({
    staticDir: fakeStatic(),
    runtimeDir: fakeRuntime(),
    dataDir,
    initialProject: projectDir,
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const url = new URL(server.url);
    const token = url.searchParams.get("token");
    assert.ok(token && token.length >= 32);

    const denied = await fetch(`${base}/`);
    assert.equal(denied.status, 403);

    const indexRes = await fetch(server.url);
    assert.equal(indexRes.status, 200);
    const index = await indexRes.text();
    assert.match(index, /window\.__TAURI__/);
    assert.match(index, /\/rpc\//);
    const cookie = (indexRes.headers.get("set-cookie") || "").split(";")[0];
    assert.match(cookie, /^harbor_desktop_token=/);

    const asset = await fetch(`${base}/desktop.js`, { headers: { cookie } });
    assert.equal(asset.status, 200);
    assert.match(await asset.text(), /console\.log/);

    const projects = await (
      await fetch(`${base}/rpc/get_projects`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: "{}",
      })
    ).json();
    assert.deepEqual(projects, { ok: true, result: { active: null, folders: [] } });

    const initial = await (
      await fetch(`${base}/rpc/initial_workspace`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: "{}",
      })
    ).json();
    assert.equal(initial.ok, true);
    assert.equal(initial.result.generation, 1);
    assert.equal(initial.result.projects.active, fs.realpathSync(projectDir));

    // SSE-события: panel_message → фейковый sidecar → harbor-sidecar event.
    const controller = new AbortController();
    const eventsRes = await fetch(`${base}/events`, {
      headers: { cookie },
      signal: controller.signal,
    });
    assert.equal(eventsRes.status, 200);
    const reader = eventsRes.body.getReader();
    const decoder = new TextDecoder();
    await fetch(`${base}/rpc/panel_message`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        generation: 1,
        message: { type: "ready", surface: "panel" },
      }),
    });
    let buffer = "";
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !buffer.includes("hostToWebview")) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
    }
    controller.abort();
    assert.match(buffer, /"harbor-sidecar"|harbor-sidecar/);
    assert.match(buffer, /hostToWebview/);

    const badColor = await (
      await fetch(`${base}/rpc/set_project_color`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ path: initial.result.path, color: "red" }),
      })
    ).json();
    assert.equal(badColor.ok, false);
  } finally {
    await server.close();
  }
});

test("web desktop server: изменение общего файла сессии рассылает harbor-sessions-changed", async () => {
  const dataDir = tempDir("data");
  const projectDir = fs.realpathSync(tempDir("project"));
  fs.writeFileSync(
    path.join(dataDir, "projects.json"),
    JSON.stringify({
      active: null,
      folders: [{ path: projectDir, expanded: true, color: "" }],
    }),
  );
  const { projectKey } = require("../out/desktopHost/projects");
  const sessionsDir = path.join(dataDir, "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const sessionFile = path.join(sessionsDir, `${projectKey(projectDir)}.json`);
  fs.writeFileSync(sessionFile, JSON.stringify({ agents: [], chats: {} }));

  const server = await startDesktopWebServer({
    staticDir: fakeStatic(),
    runtimeDir: fakeRuntime(),
    dataDir,
  });
  const controller = new AbortController();
  try {
    const url = new URL(server.url);
    const cookie = `harbor_desktop_token=${url.searchParams.get("token")}`;
    const eventsRes = await fetch(`${url.origin}/events`, {
      headers: { cookie },
      signal: controller.signal,
    });
    const reader = eventsRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const want = `"path":"${projectDir}"`;
    const deadline = Date.now() + 2500;
    setTimeout(() => {
      // Пишем как «другая версия» — через временный файл и rename.
      const tmp = `${sessionFile}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({
          agents: [{ id: "a1", name: "A", chatId: "c1", chatIds: ["c1"] }],
          chats: { c1: { id: "c1", updatedAt: 1 } },
        }),
      );
      fs.renameSync(tmp, sessionFile);
    }, 80);
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.includes("harbor-sessions-changed") && buffer.includes(want)) {
        break;
      }
    }
    assert.match(buffer, /harbor-sessions-changed/);
    assert.ok(buffer.includes(want), `SSE payload does not contain path: ${buffer}`);
  } finally {
    controller.abort();
    await server.close();
  }
});

test("savedChats returns the hover-card fields for the project tree", () => {
  const { projectKey, savedChats } = require("../out/desktopHost/projects");
  const dataDir = tempDir("data");
  const projectDir = fs.realpathSync(tempDir("my-project"));
  fs.mkdirSync(path.join(dataDir, "sessions"), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, "sessions", `${projectKey(projectDir)}.json`),
    JSON.stringify({
      agents: [
        { id: "a1", name: "Worktree chat", chatId: "c1" },
        { id: "a2", name: "Fresh chat", chatId: "c2" },
      ],
      chats: {
        c1: {
          updatedAt: 20,
          selectedModel: "deepseek-v4.1-flash",
          selectedMode: "plan",
          worktree: { path: "/tmp/worktrees/dobroe_delo" },
          uiMessages: [{ role: "user", text: "привет" }],
        },
        c2: { updatedAt: 10, selectedMode: "ask", uiMessages: [] },
      },
    }),
  );
  const chats = savedChats(dataDir, projectDir);
  const worktreeChat = chats.find((chat) => chat.id === "a1");
  assert.ok(worktreeChat, "worktree chat is listed");
  assert.equal(worktreeChat.model, "deepseek-v4.1-flash");
  assert.equal(worktreeChat.mode, "plan");
  assert.equal(worktreeChat.folder, "dobroe_delo");
  assert.equal(worktreeChat.empty, false);
  const freshChat = chats.find((chat) => chat.id === "a2");
  assert.ok(freshChat, "fresh chat is listed");
  assert.equal(freshChat.mode, "ask");
  assert.equal(freshChat.folder, path.basename(projectDir));
  assert.equal(freshChat.empty, true);
});
