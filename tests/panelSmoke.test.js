// DOM smoke test for the webview panel.
//
// The panel ships as one concatenated script (media/panel.js) that expects a
// real DOM, a host bridge and a couple of browser globals. Nothing in the suite
// exercised that before — the rest of the tests cover extracted pure functions
// and greps — so a refactor of the panel could only be verified by hand. This
// test closes that hole: it loads the real shell (media/panel.shell.html) and
// the real bundle in jsdom, then checks the wiring end to end.
//
// It is the verification gate for phases 3–4 of docs/ui-ts-module-plan.md
// (unpacking shared state, esbuild bundling). Keep it green.
//
// Every test closes its window in `t.after`: the panel starts long-lived timers
// (live stopwatch, feed retries) and jsdom would otherwise hold the process
// open forever.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "..");
const SHELL = path.join(root, "media", "panel.shell.html");
const BUNDLE = path.join(root, "media", "panel.js");

/**
 * Boot the panel in jsdom and return the handles the assertions need.
 * `posted` collects everything the panel sends to the host.
 */
function bootPanel(t, options = {}) {
  const html = fs.readFileSync(SHELL, "utf8");
  const bundle = fs.readFileSync(BUNDLE, "utf8");

  const dom = new JSDOM(html, {
    url: "https://vscode-webview.test/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  // Terminates the panel's timers and rAF loops when the test ends — without
  // this the node process never exits.
  t.after(() => window.close());

  // Host bridge — must exist before the bundle runs.
  const posted = [];
  window.acquireVsCodeApi = () => ({
    postMessage: (m) => posted.push(m),
    getState: () => undefined,
    setState: () => undefined,
  });

  // Browser globals jsdom does not provide but the panel uses.
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!window.IntersectionObserver) {
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!window.matchMedia) {
    window.matchMedia = () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    });
  }
  // `marked` is optional at runtime (resolveMarked tolerates its absence), so
  // deliberately not stubbed: the panel must survive a host without it.

  if (options.beforeEval) {
    options.beforeEval(window);
  }
  window.eval(bundle);
  return { window, posted };
}

/** Feed one host -> webview message through the real router. */
function hostSays(window, message) {
  const event = new window.Event("message");
  Object.defineProperty(event, "data", { value: message });
  window.dispatchEvent(event);
}

test("panel bundle boots against the real shell without throwing", (t) => {
  const { window, posted } = bootPanel(t);
  // A throw inside the IIFE would have failed bootPanel already; assert the
  // shell actually provided what the bundle binds to.
  assert.ok(window.document.getElementById("messages"), "shell has #messages");
  assert.ok(window.document.getElementById("prompt"), "shell has #prompt");
  assert.ok(window.document.getElementById("agentsList"), "shell has #agentsList");
  assert.ok(posted.length > 0, "panel talked to the host during boot");
});

test("panel announces itself to the host on boot", (t) => {
  const { posted } = bootPanel(t);
  const ready = posted.find((m) => m && m.type === "ready");
  assert.ok(ready, `expected a "ready" message, got ${JSON.stringify(posted.map((m) => m.type))}`);
  assert.equal(ready.surface, "panel");
});

test("a host message drives the DOM: uiFontSize sets the panel font size", (t) => {
  const { window } = bootPanel(t);
  const { documentElement } = window.document;

  hostSays(window, { type: "uiFontSize", fontSize: 17 });
  const small = documentElement.style.getPropertyValue("--harbor-font-size");
  hostSays(window, { type: "uiFontSize", fontSize: 20 });
  const large = documentElement.style.getPropertyValue("--harbor-font-size");

  // The host value is clamped into the panel's own range, so assert the
  // contract — "the size reached the CSS variable and tracks the host" —
  // rather than one particular pixel number.
  assert.match(small, /^\d+px$/, `expected a px value, got ${JSON.stringify(small)}`);
  assert.match(large, /^\d+px$/, `expected a px value, got ${JSON.stringify(large)}`);
  assert.notEqual(small, large, "changing the host font size must change the panel's");
});

test("a host message drives the DOM: uiAppearance switches theme and brightness", (t) => {
  const { window } = bootPanel(t);
  const { documentElement } = window.document;

  hostSays(window, {
    type: "uiAppearance",
    appearanceTheme: "dark",
    appearanceBrightness: "mid",
    appearanceBackdrop: "none",
  });
  assert.equal(documentElement.getAttribute("data-harbor-theme"), "dark");
  assert.equal(documentElement.getAttribute("data-harbor-brightness"), "mid");
  assert.equal(documentElement.getAttribute("data-harbor-backdrop"), "none");

  hostSays(window, {
    type: "uiAppearance",
    appearanceTheme: "light",
    appearanceBrightness: "soft",
    appearanceBackdrop: "aurora",
  });
  assert.equal(documentElement.getAttribute("data-harbor-theme"), "light");
  assert.equal(documentElement.getAttribute("data-harbor-brightness"), "soft");
  assert.equal(documentElement.getAttribute("data-harbor-backdrop"), "aurora");

  // Unknown / legacy values fall back to the defaults instead of breaking.
  hostSays(window, {
    type: "uiAppearance",
    appearanceTheme: "sepia",
    appearanceBrightness: "neon",
    appearanceBackdrop: "plasma",
  });
  assert.equal(documentElement.getAttribute("data-harbor-theme"), "auto");
  assert.equal(documentElement.getAttribute("data-harbor-brightness"), "soft");
  assert.equal(documentElement.getAttribute("data-harbor-backdrop"), "aurora");
});

test("a host message drives the DOM: append renders into the feed", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, { type: "append", role: "user", text: "hello-from-smoke" });

  const feed = window.document.getElementById("messages");
  assert.ok(feed, "shell has #messages");
  assert.ok(
    feed.innerHTML.includes("hello-from-smoke"),
    "appended message text did not reach the feed"
  );
});

test("a host message drives the DOM: agentsList renders the rail", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "agentsList",
    agents: [{ id: "a1", name: "Agent One" }],
    archivedCount: 0,
    screen: "chat",
  });

  const rail = window.document.getElementById("agentsList");
  assert.ok(rail, "shell has #agentsList");
  assert.ok(
    rail.textContent.includes("Agent One"),
    "agent row did not reach the rail"
  );
});

test("agents rail toggle animates via .is-rail-open and keeps the rail mounted on chat", (t) => {
  const { window } = bootPanel(t);
  const doc = window.document;
  hostSays(window, {
    type: "agentsList",
    agents: [{ id: "a1", name: "Agent One" }],
    archivedCount: 0,
    screen: "chat",
  });

  const shell = doc.getElementById("workspaceShell");
  const screen = doc.getElementById("agentsScreen");
  const backdrop = doc.getElementById("agentsRailBackdrop");
  const toggle = doc.getElementById("toggleAgentsRailBtn");
  assert.ok(toggle, "shell has #toggleAgentsRailBtn");
  assert.equal(
    toggle.querySelector(".material-symbols-outlined").textContent,
    "menu_open",
    "toggle icon is the mirrored menu_open glyph"
  );

  // Closed by default: the rail stays in the DOM (CSS collapses it), inert.
  assert.equal(screen.hidden, false, "rail stays mounted on the chat screen");
  assert.equal(shell.classList.contains("is-rail-open"), false);
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  assert.equal(screen.hasAttribute("inert"), true, "closed rail is inert");
  assert.equal(backdrop.hidden, false, "backdrop stays mounted for the fade transition");

  toggle.click();
  assert.equal(shell.classList.contains("is-rail-open"), true, "click opens the rail class");
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  assert.equal(screen.hidden, false);
  assert.equal(screen.hasAttribute("inert"), false, "open rail is interactive");

  toggle.click();
  assert.equal(shell.classList.contains("is-rail-open"), false, "click closes the rail class");
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  assert.equal(screen.hasAttribute("inert"), true);

  // Leaving the chat screen hides the rail (other screens do not show it).
  hostSays(window, { type: "showArchive" });
  assert.equal(screen.hidden, true, "rail is hidden outside the chat screen");
  assert.equal(backdrop.hidden, true, "backdrop is hidden outside the chat screen");
});


test("git panel: no header button; gitPanelData renders graph, files and branches", (t) => {
  const { window } = bootPanel(t);
  assert.equal(
    window.document.getElementById("openGitBtn"),
    null,
    "chat header has no Git button"
  );

  const hash = "a".repeat(40);
  hostSays(window, {
    type: "gitPanelData",
    state: {
      head: "main",
      branches: [
        { name: "main", current: true, remote: false, upstream: "origin/main" },
        { name: "feature", current: false, remote: false },
      ],
      files: [
        { path: "src/a.ts", status: " M", index: " ", worktree: "M" },
        { path: "new.txt", status: "??", index: "?", worktree: "?" },
      ],
      layout: {
        nodes: [
          {
            hash,
            shortHash: "aaaaaaa",
            parents: [],
            author: "Ann",
            date: "2026-12-24T10:00:00Z",
            subject: "initial commit",
            refs: [{ raw: "HEAD -> main", kind: "head", name: "main" }],
            row: 0,
            column: 0,
          },
        ],
        edges: [],
        laneRows: [{ lanes: [] }],
        columnCount: 1,
      },
    },
  });

  const graph = window.document.getElementById("gitGraphList");
  assert.ok(graph.querySelectorAll(".git-graph-row").length === 1, "graph row rendered");
  assert.ok(graph.textContent.includes("initial commit"), "commit subject rendered");
  const files = window.document.getElementById("gitFilesTree");
  assert.ok(files.textContent.includes("a.ts"), "file tree rendered");
  assert.ok(
    window.document.getElementById("gitFilesTree").querySelectorAll(".git-file-row").length === 2,
    "both changed files rendered"
  );
  const branches = window.document.getElementById("gitBranchList");
  assert.ok(branches.textContent.includes("feature"), "branches rendered");
});

test("agent rows keep the colored status badges (running / error / unread)", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "agentsList",
    agents: [
      {
        id: "a1",
        name: "Running",
        runState: "running",
        runMode: "plan",
        empty: false,
      },
      { id: "a2", name: "Failed", runState: "error", empty: false },
      { id: "a3", name: "Fresh", runState: "success", mode: "ask", empty: false },
      { id: "a4", name: "Waiting", runState: "question", empty: false },
    ],
    archivedCount: 0,
    screen: "chat",
  });

  const rail = window.document.getElementById("agentsList");
  const row = (id) => rail.querySelector(`.agent-block[data-agent="${id}"]`);

  // «Работает» — colored dot, its accent follows the chat mode (plan → --mode-plan).
  const running = row("a1").querySelector(".agent-list-status");
  assert.ok(running.classList.contains("is-running"), "running badge missing");
  assert.equal(
    running.dataset.mode,
    "plan",
    "running badge lost the mode accent"
  );
  assert.ok(
    running.querySelector(".agent-run-dot"),
    "running dot missing"
  );
  assert.ok(
    row("a1").querySelector(".agent-meta-running"),
    "blue «Работает» meta line missing"
  );

  // «Ждёт ответа» — yellow dot plus yellow meta line while an `ask_question` is open.
  const waiting = row("a4").querySelector(".agent-list-status");
  assert.ok(waiting.classList.contains("is-question"), "question badge missing");
  assert.ok(waiting.querySelector(".agent-run-dot"), "question dot missing");
  assert.ok(
    row("a4").querySelector(".agent-meta-question"),
    "yellow «Ждёт ответа» meta line missing"
  );

  // «Ошибка» — red dot plus the red meta line.
  const failed = row("a2").querySelector(".agent-list-status");
  assert.ok(failed.classList.contains("is-error"), "error badge missing");
  assert.ok(failed.querySelector(".agent-run-dot"), "error dot missing");
  assert.ok(
    row("a2").querySelector(".agent-meta-error"),
    "red «Ошибка» meta line missing"
  );

  // Green dot — the agent finished in the background (done indicator).
  const fresh = row("a3").querySelector(".agent-list-status");
  assert.ok(fresh.classList.contains("is-unread"), "unread badge missing");
  assert.ok(
    row("a3").querySelector(".agent-list-status.is-unread .agent-run-dot"),
    "done dot missing"
  );
  assert.ok(
    row("a3").classList.contains("is-unread"),
    "unread row state missing"
  );

  // Colored mode chip next to the chat name (Plan / Ask).
  const badge = row("a3").querySelector(".agent-mode-badge");
  assert.ok(badge, "mode badge missing");
  assert.equal(badge.dataset.mode, "ask", "mode badge lost its mode");
});

test("desktop shell shows colored run-status dots in the chat list", (t) => {
  const { window } = bootPanel(t, {
    beforeEval: (win) => {
      win.document.documentElement.setAttribute("data-shell", "desktop");
    },
  });
  hostSays(window, {
    type: "agentsList",
    agents: [
      { id: "a1", name: "Running", runState: "running", runMode: "plan", empty: false },
      { id: "a2", name: "Failed", runState: "error", empty: false },
      { id: "a3", name: "Done", runState: "success", empty: false },
      { id: "a4", name: "Waiting", runState: "question", empty: false },
    ],
    archivedCount: 0,
    screen: "chat",
  });

  const rail = window.document.getElementById("agentsList");
  const row = (id) => rail.querySelector(`.agent-block[data-agent="${id}"]`);

  const running = row("a1").querySelector(".agent-list-status.is-running");
  assert.ok(running, "running status missing");
  assert.equal(running.dataset.mode, "plan", "running dot lost the mode accent");
  assert.ok(running.querySelector(".agent-run-dot"), "running dot missing");
  assert.ok(
    row("a4").querySelector(".agent-list-status.is-question .agent-run-dot"),
    "question dot missing"
  );
  assert.ok(
    row("a2").querySelector(".agent-list-status.is-error .agent-run-dot"),
    "error dot missing"
  );
  assert.ok(
    row("a3").querySelector(".agent-list-status.is-unread .agent-run-dot"),
    "done dot missing"
  );
  assert.equal(rail.querySelectorAll(".cube-bit").length, 0, "cube bits must be gone");
});

test("a host message drives the DOM: messagesReplaced renders the whole feed", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "replaced-user-text" },
      { role: "assistant", text: "replaced-assistant-text" },
    ],
    selectedModel: "m1",
    canRegenerate: true,
  });

  // The heaviest render path in the panel: it rebuilds the feed from a full
  // message list. If this passes, message rendering is wired end to end.
  const feed = window.document.getElementById("messages");
  assert.ok(feed.innerHTML.length > 0, "feed stayed empty");
  assert.ok(feed.textContent.includes("replaced-user-text"), "user row missing");
  assert.ok(
    feed.textContent.includes("replaced-assistant-text"),
    "assistant row missing"
  );
});

test("a host message drives the DOM: settings populates the settings form", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: { language: "en", fontSize: 15, systemPrompt: "SYS-PROMPT-TEXT", models: [] },
  });

  const systemPrompt = window.document.getElementById("settingsSystemPrompt");
  assert.ok(systemPrompt, "shell has #settingsSystemPrompt");
  assert.equal(
    systemPrompt.value,
    "SYS-PROMPT-TEXT",
    "host settings did not reach the settings form"
  );
});

test("plugin command provider card signs in and shows auth status", (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: {
      language: "en",
      fontSize: 15,
      systemPrompt: "",
      models: [],
      providers: [
        {
          id: "davinci",
          name: "Davinci",
          baseUrl: "https://litellm.example/v1",
          pluginId: "davinci-provider",
          auth: {
            kind: "command",
            command: {
              exec: "/plugin/auth.mjs",
              loginCommand: "/plugin/login.mjs",
              statusCommand: "/plugin/status.mjs",
              loginLabel: { ru: "Войти через SSO", en: "Sign in with SSO" },
            },
          },
        },
      ],
    },
  });
  hostSays(window, {
    type: "providerAuthStatus",
    providerId: "davinci",
    signedIn: true,
    email: "user@severstal.com",
  });
  const button = window.document.querySelector(
    ".settings-provider-login[data-provider-id='davinci']"
  );
  assert.ok(button, "plugin provider with auth.command.loginCommand has a sign-in button");
  assert.equal(button.textContent, "Sign in with SSO");
  const text = window.document.querySelector(
    ".settings-provider-head[data-provider-id='davinci'] .settings-provider-auth"
  );
  assert.ok(text && text.textContent.includes("user@severstal.com"));

  const before = posted.length;
  button.click();
  const login = posted.slice(before).find((m) => m && m.type === "gennadiyLogin");
  assert.ok(login, "clicking sign-in posts gennadiyLogin");
  assert.equal(login.providerId, "davinci");
});

test("clicking Send posts the composer text back to the host", (t) => {
  // The other direction: panel -> host. Exercises the composer, the send
  // button wiring and the message envelope in one go.
  const { window, posted } = bootPanel(t);
  const prompt = window.document.getElementById("prompt");
  const sendBtn = window.document.getElementById("sendBtn");
  assert.ok(prompt && sendBtn, "shell has #prompt and #sendBtn");

  prompt.value = "smoke-send-text";
  const before = posted.length;
  sendBtn.click();

  const sent = posted.slice(before).find((m) => m && m.type === "send");
  assert.ok(
    sent,
    `expected a "send" message, got ${JSON.stringify(posted.slice(before).map((m) => m.type))}`
  );
  assert.equal(sent.text, "smoke-send-text", "composer text was not sent verbatim");
});

test("an unknown host message is ignored, not thrown", (t) => {
  const { window } = bootPanel(t);
  // Must not throw — the webview has to survive a message from a newer host.
  hostSays(window, { type: "zzMessageFromTheFuture" });
  assert.ok(window.document.getElementById("messages"));
});

// FR-MOD-01 / US-1: the plugin model's editable overrides (context / output /
// vision) must reach the host's save payload as a plain row — a `pluginId`
// stamp makes the host drop the row and the edit is silently lost on reload.
test("plugin model overrides are saved without the pluginId stamp", async (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: {
      language: "en",
      fontSize: 15,
      systemPrompt: "",
      providers: [
        {
          id: "gw",
          name: "GW",
          baseUrl: "https://gw.example/v1",
          pluginId: "demo-plugin",
        },
      ],
      models: [
        {
          id: "plugin-model",
          label: "Plugin Model",
          providerId: "gw",
          pluginId: "demo-plugin",
          contextWindow: 64000,
          supportsVision: true,
        },
      ],
    },
  });
  const paramsBtn = window.document.querySelector(".settings-plugin-params");
  assert.ok(paramsBtn, "plugin model row renders the parameters button");
  paramsBtn.click();
  const popover = window.document.querySelector(".settings-model-params");
  assert.ok(popover && !popover.hidden, "parameters popover opens");
  popover.querySelector("#pluginModelParamsContext").value = "123456";
  popover.querySelector("#pluginModelParamsOutput").value = "7777";
  popover.querySelector("#pluginModelParamsVision").checked = false;
  popover
    .querySelector("#pluginModelParamsContext")
    .dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 30));

  const save = posted.filter((m) => m && m.type === "saveSettings").pop();
  assert.ok(save, "committing the popover saves settings");
  const row = (save.settings.models || []).find((m) => m.id === "plugin-model");
  assert.ok(row, "the plugin model row is part of the save payload");
  assert.equal(
    row.pluginId,
    undefined,
    "a pluginId stamp makes the host drop the row — the override must be plain"
  );
  assert.equal(row.contextWindow, 123456, "edited contextWindow must persist");
  assert.equal(row.maxOutputTokens, 7777, "edited output limit must persist");
  assert.equal(row.supportsVision, false, "edited vision flag must persist");
});

// FR-MOD-02: «Saved» appears only when the host actually saved; a rejected
// save shows the error instead of a lie.
test("the save indicator reflects the host's save result", async (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: {
      language: "en",
      fontSize: 15,
      systemPrompt: "",
      providers: [{ id: "gw", name: "GW", baseUrl: "https://gw.example/v1" }],
      models: [{ id: "m1", label: "M1", providerId: "gw" }],
    },
  });
  const toggle = window.document.querySelector(".settings-model-toggle");
  assert.ok(toggle, "user model row renders the enabled toggle");
  toggle.checked = false;
  toggle.dispatchEvent(new window.Event("change", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 30));
  const save = posted.filter((m) => m && m.type === "saveSettings").pop();
  assert.ok(save, "toggling the model saves settings");

  const chip = window.document.getElementById("settingsSaveStatus");
  assert.ok(chip.hidden, "no optimistic «Saved» before the host answers");

  hostSays(window, {
    type: "settingsSaveResult",
    ok: false,
    error: "At least one provider with an id and base URL is required.",
  });
  assert.ok(!chip.hidden, "a failed save must be visible");
  assert.ok(
    chip.textContent.includes("At least one provider"),
    `the error must reach the indicator, got: ${chip.textContent}`
  );

  hostSays(window, { type: "settingsSaveResult", ok: true });
  assert.ok(!chip.hidden, "a successful save must be visible");
  assert.ok(!chip.textContent.includes("At least one provider"));
});

// FR-MOD-03: the vision override checkbox label must be localized — a missing
// i18n key renders the literal "undefined".
test("the vision override label is localized", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: {
      language: "en",
      fontSize: 15,
      systemPrompt: "",
      providers: [
        {
          id: "gw",
          name: "GW",
          baseUrl: "https://gw.example/v1",
          pluginId: "demo-plugin",
        },
      ],
      models: [
        {
          id: "plugin-model",
          label: "Plugin Model",
          providerId: "gw",
          pluginId: "demo-plugin",
        },
      ],
    },
  });
  window.document.querySelector(".settings-plugin-params").click();
  const popover = window.document.querySelector(".settings-model-params");
  assert.ok(popover && !popover.hidden, "parameters popover opens");
  const label = popover
    .querySelector("#pluginModelParamsVision")
    .closest("label")
    .querySelector(".settings-label");
  assert.ok(label, "the vision checkbox has a label");
  assert.notEqual(
    label.textContent,
    "undefined",
    "a missing i18n key renders its name literally"
  );
  assert.ok(label.textContent.trim().length > 0, "the label is not empty");
});

// FR-MOD-05: committing the popover on an outside `mousedown` must not
// re-render the model list under the cursor — the click that follows would
// land on a detached element and be swallowed.
test("the first click lands while the parameters popover is open", async (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: {
      language: "en",
      fontSize: 15,
      systemPrompt: "",
      providers: [
        {
          id: "gw",
          name: "GW",
          baseUrl: "https://gw.example/v1",
          pluginId: "demo-plugin",
        },
      ],
      models: [
        {
          id: "plugin-model",
          label: "Plugin Model",
          providerId: "gw",
          pluginId: "demo-plugin",
        },
        { id: "user-model", label: "User Model", providerId: "gw" },
      ],
    },
  });
  window.document.querySelector(".settings-plugin-params").click();
  const fav = window.document.querySelector(".settings-model-fav");
  assert.ok(fav, "user model row renders the favorite button");
  fav.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
  fav.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 30));
  const save = posted.filter((m) => m && m.type === "saveSettings").pop();
  assert.ok(save, "the interaction saves settings");
  const row = (save.settings.models || []).find((m) => m.id === "user-model");
  assert.ok(row, "the user model row is in the payload");
  assert.equal(row.favorite, true, "the click must reach the favorite button");
});

// FR-MOD-06: one resize listener for the model tip — a duplicate binds the
// same handler twice per resize.
test("the model tip hides on resize exactly once", (t) => {
  const resizeBindings = [];
  const { window } = bootPanel(t, {
    beforeEval: (w) => {
      const original = w.addEventListener.bind(w);
      w.addEventListener = (type, fn, ...rest) => {
        if (type === "resize" && fn && fn.name === "hideSettingsModelTip") {
          resizeBindings.push(fn);
        }
        return original(type, fn, ...rest);
      };
    },
  });
  assert.ok(window.document.getElementById("messages"), "panel booted");
  assert.equal(
    resizeBindings.length,
    1,
    "hideSettingsModelTip must bind to resize exactly once"
  );
});

// FR-HYG-01: the request lives in both directions — the panel sends
// `providerAuthStatusRequest` when Settings opens and after plugin list
// changes (install / uninstall / enable).
test("the panel requests provider auth statuses in the expected scenarios", (t) => {
  const { window, posted } = bootPanel(t);
  const before = posted.length;
  hostSays(window, { type: "showSettings" });
  assert.ok(
    posted
      .slice(before)
      .some((m) => m && m.type === "providerAuthStatusRequest"),
    "opening Settings requests the provider auth statuses"
  );

  const beforeList = posted.length;
  hostSays(window, { type: "pluginsList", plugins: [], stateFile: "" });
  assert.ok(
    posted
      .slice(beforeList)
      .some((m) => m && m.type === "providerAuthStatusRequest"),
    "a plugin list refresh requests the provider auth statuses"
  );
});

test("plugin install failures are shown in Settings -> Plugins", (t) => {
  const { window } = bootPanel(t);
  const status = window.document.getElementById("pluginsInstallStatus");
  assert.ok(status, "shell has #pluginsInstallStatus");

  hostSays(window, {
    type: "pluginsInstallResult",
    ok: false,
    error: "Plugin install failed: boom",
  });
  assert.equal(status.hidden, false);
  assert.ok(status.classList.contains("is-error"));
  assert.match(status.textContent, /boom/);

  hostSays(window, {
    type: "pluginsInstallResult",
    ok: true,
    name: "davinci-provider",
    replaced: false,
    rootDir: "/tmp/harbor/plugins/davinci-provider",
  });
  assert.equal(status.hidden, false);
  assert.equal(status.classList.contains("is-error"), false);
  assert.match(status.textContent, /davinci-provider/);
});

// FR-MOD-07: the popover lifecycle is wired through the document-level
// handlers — unused helpers must not ship in the bundle.
test("unused popover lifecycle helpers stay out of the bundle", () => {
  const bundle = fs.readFileSync(BUNDLE, "utf8");
  for (const name of [
    "bindPluginModelParamsPopover",
    "commitPluginModelParamsIfOpen",
    "pluginModelParamsOpenFor",
  ]) {
    assert.ok(!bundle.includes(name), `${name} is dead code and must not ship`);
  }
});

test("the bundle is still plain browser JavaScript", () => {
  // Regression guard for the JetBrains copy: it embeds media/panel.js verbatim,
  // so the file must never grow a module syntax or a Node-only global.
  const bundle = fs.readFileSync(BUNDLE, "utf8");
  assert.ok(!/^\s*import\s/m.test(bundle), "no ES import statements");
  assert.ok(!/^\s*export\s/m.test(bundle), "no ES export statements");
  assert.ok(!/\brequire\(/.test(bundle), "no require() in the shipped bundle");
});

test("a host message drives the DOM: sub-agent child steps render nested with identity and usage", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "delegate " },
      {
        role: "tool",
        text: "⚙ spawn_agent(...)",
        step: {
          stepId: "tool:call-root",
          kind: "tool",
          toolCallId: "call-root",
          name: "spawn_agent",
          argsPreview: JSON.stringify({ task: "inspect", role: "fixer", name: "api" }),
          status: "done",
          resultPreview: "child final answer",
          durationMs: 1200,
          agentId: "sub-1",
          agentName: "api",
          agentRole: "fixer",
          agentDepth: 1,
          agentUsage: { outputTokens: 9, durationMs: 1200 },
        },
      },
      {
        role: "tool",
        text: "⚙ read_files(...)",
        step: {
          stepId: "subagent:sub-1:tool:t1",
          kind: "tool",
          toolCallId: "t1",
          name: "read_files",
          argsPreview: JSON.stringify({ files: [{ path: "src/a.ts" }] }),
          status: "done",
          resultPreview: "file body",
          durationMs: 42,
          parentToolCallId: "call-root",
          agentId: "sub-1",
          agentName: "api",
          agentRole: "fixer",
          agentDepth: 1,
        },
      },
    ],
    selectedModel: "m1",
    canRegenerate: true,
  });
  const feed = window.document.getElementById("messages");
  const spawn = feed.querySelector('.agent-step[data-step-id="tool:call-root"]');
  assert.ok(spawn, "spawn card rendered");
  assert.ok(spawn.textContent.includes("fixer · api"), "spawn card badge shows role/name");
  assert.equal(spawn.dataset.agentId, "sub-1");
  assert.match(spawn.textContent, /tok/);
  const child = feed.querySelector(".agent-step.agent-step-subagent");
  assert.ok(child, "child step rendered nested");
  assert.equal(child.dataset.parentToolCallId, "call-root");
  assert.equal(child.dataset.agentName, "api");
  assert.ok(child.textContent.includes("fixer · api"));
});

test("a host message drives the DOM: active sub-agent card offers cancel", (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "delegate " },
      {
        role: "tool",
        text: "⚙ spawn_agent(...)",
        step: {
          stepId: "tool:call-cancel",
          kind: "tool",
          toolCallId: "call-cancel",
          name: "spawn_agent",
          argsPreview: JSON.stringify({ task: "long work" }),
          status: "running",
          agentId: "sub-7",
          agentName: "api",
          agentRole: "fixer",
          agentDepth: 1,
        },
      },
    ],
    selectedModel: "m1",
    canRegenerate: false,
  });
  const btn = window.document.querySelector(".agent-step-cancel-subagent");
  assert.ok(btn, "running spawn card shows a cancel button");
  btn.click();
  const cancel = posted.find((m) => m && m.type === "cancelSubagent");
  assert.ok(cancel, "cancelSubagent message posted");
  assert.equal(cancel.agentId, "sub-7");
});

test("a host message drives the DOM: sub-agent orchestration card summarizes parallel agents", (t) => {
  const { window, posted } = bootPanel(t);
  const spawnStep = (n, task, status, extra = {}) => ({
    role: "tool",
    text: "⚙ spawn_agent(...)",
    step: {
      stepId: `tool:call-${n}`,
      kind: "tool",
      toolCallId: `call-${n}`,
      name: "spawn_agent",
      argsPreview: JSON.stringify({ task, role: "explorer" }),
      status,
      agentId: `sub-${n}`,
      agentName: `explorer#${n}`,
      agentRole: "explorer",
      agentDepth: 1,
      agentModel: "mimo-v2.6-pro max",
      ...extra,
    },
  });
  const childStep = (n, toolIndex) => ({
    role: "tool",
    text: "⚙ read_files(...)",
    step: {
      stepId: `subagent:sub-${n}:tool:t${toolIndex}`,
      kind: "tool",
      toolCallId: `t${toolIndex}`,
      name: "read_files",
      argsPreview: JSON.stringify({ files: [{ path: "src/a.ts" }] }),
      status: "done",
      parentToolCallId: `call-${n}`,
      agentId: `sub-${n}`,
      agentName: `explorer#${n}`,
      agentRole: "explorer",
      agentDepth: 1,
    },
  });
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "delegate three areas" },
      spawnStep(1, "Агрегаты, возвраты, атрибуция — код", "running"),
      childStep(1, 1),
      childStep(1, 2),
      spawnStep(2, "Матрица публикации, статусы, API", "running"),
      childStep(2, 1),
      spawnStep(3, "Фронт-контракты K1-K8 и моки", "done", {
        durationMs: 2500,
        resultPreview: "done",
        agentUsage: { outputTokens: 12, durationMs: 2500 },
      }),
    ],
    selectedModel: "m1",
    canRegenerate: false,
  });
  const doc = window.document;
  const card = doc.querySelector(".subagent-orchestration");
  assert.ok(card, "orchestration card rendered");
  assert.equal(card.dataset.agentCount, "3");
  assert.equal(card.dataset.activeCount, "2");
  const head = card.querySelector(".subagent-orchestration-head");
  assert.ok(head.textContent.includes("Subagents working"));
  assert.ok(head.textContent.includes("3 subagents"));
  assert.ok(head.textContent.includes("1/3 finished"));
  const main = card.querySelector(".subagent-orchestration-main");
  assert.ok(main.textContent.includes("Main agent"));
  assert.ok(main.textContent.includes("Coordinating 3 delegated tasks"));
  const cards = [...card.querySelectorAll(".subagent-card")];
  assert.equal(cards.length, 3);
  const first = cards.find((el) => el.dataset.agentId === "sub-1");
  assert.ok(first);
  assert.ok(first.textContent.includes("explorer"));
  assert.ok(first.textContent.includes("mimo-v2.6-pro max"));
  assert.ok(first.textContent.includes("2 steps"));
  assert.ok(first.textContent.includes("Агрегаты, возвраты, атрибуция — код"));
  assert.ok(cards.find((el) => el.dataset.agentId === "sub-3").dataset.status === "done");
  // Per-agent Stop posts cancelSubagent for that child.
  const stop2 = card.querySelector('.subagent-card-stop[data-agent-id="sub-2"]');
  assert.ok(stop2, "running child offers Stop");
  stop2.click();
  const cancelOne = posted.find(
    (m) => m && m.type === "cancelSubagent" && m.agentId === "sub-2"
  );
  assert.ok(cancelOne, "cancelSubagent posted for sub-2");
  // Stop all posts cancelSubagents for the chat.
  const stopAll = card.querySelector(".subagent-orchestration-stop-all");
  assert.ok(stopAll, "Stop all shown while children are running");
  stopAll.click();
  assert.ok(posted.some((m) => m && m.type === "cancelSubagents"));
  // Collapse toggle hides the body without losing the header.
  const toggle = card.querySelector(".subagent-orchestration-toggle");
  toggle.click();
  assert.ok(card.classList.contains("is-collapsed"));
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  toggle.click();
  assert.ok(!card.classList.contains("is-collapsed"));
});

test("a host message drives the DOM: sub-agent cards show role chips, live activity, digest and transcript", (t) => {
  const { window } = bootPanel(t);
  const spawnStep = (n, extra = {}) => ({
    role: "tool",
    text: "⚙ spawn_agent(...)",
    step: {
      stepId: `tool:call-${n}`,
      kind: "tool",
      toolCallId: `call-${n}`,
      name: "spawn_agent",
      argsPreview: JSON.stringify({ task: `task ${n}`, role: "explorer" }),
      status: "running",
      agentId: `sub-${n}`,
      agentName: `agent-${n}`,
      agentRole: n === 1 ? "explorer" : "code-reviewer",
      agentDepth: 1,
      agentModel: "mimo-v2.6-pro max",
      ...extra,
    },
  });
  const childStep = (n, i, extra = {}) => ({
    role: "tool",
    text: "⚙ tool(...)",
    step: {
      stepId: `subagent:sub-${n}:tool:t${i}`,
      kind: "tool",
      toolCallId: `t${i}`,
      name: "mcp__jira__jira_get_issue",
      argsPreview: JSON.stringify({ issueKey: "MFO-1" }),
      status: "done",
      parentToolCallId: `call-${n}`,
      agentId: `sub-${n}`,
      agentName: `agent-${n}`,
      agentRole: n === 1 ? "explorer" : "code-reviewer",
      agentDepth: 1,
      ...extra,
    },
  });
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "delegate" },
      spawnStep(1),
      childStep(1, 1),
      childStep(1, 2, { status: "running", durationMs: 0 }),
      spawnStep(2, {
        status: "done",
        durationMs: 2500,
        resultPreview: "Found 2 defects",
        agentUsage: { outputTokens: 12, durationMs: 2500 },
      }),
      childStep(2, 1, { durationMs: 42, resultPreview: "ok" }),
    ],
    selectedModel: "m1",
    canRegenerate: false,
  });
  const doc = window.document;
  const card = doc.querySelector(".subagent-orchestration");
  assert.ok(card, "orchestration card rendered");
  const first = card.querySelector('.subagent-card[data-agent-id="sub-1"]');
  const firstIcon = first.querySelector(".subagent-card-icon");
  assert.ok(
    firstIcon.classList.contains("role-explorer"),
    "role icon carries the explorer colour class"
  );
  assert.ok(
    first.textContent.includes("read-only"),
    "read-only role shows a capability chip"
  );
  const activity = first.querySelector(".sa-activity");
  assert.ok(activity, "running card renders the live activity line");
  assert.ok(
    activity.querySelector(".sa-tool").textContent.includes("jira_get_issue"),
    "activity shows the current tool name"
  );
  assert.ok(
    activity.textContent.includes("MFO-1"),
    "activity falls back to the tool argument hint"
  );
  assert.ok(
    card.querySelector(".subagent-orchestration-wait").textContent.includes(
      "Waiting for 1 agent"
    ),
    "main agent shows how many children it waits for"
  );
  const second = card.querySelector('.subagent-card[data-agent-id="sub-2"]');
  assert.ok(
    second.querySelector(".sa-result-text").textContent.includes("Found 2 defects"),
    "done card shows the result digest"
  );
  assert.ok(second.textContent.includes("12 tok"), "done card shows token usage");
  assert.ok(
    second.querySelector(".subagent-card-icon").classList.contains("role-reviewer"),
    "code-reviewer role icon has its own class"
  );
  const transcript = second.querySelector(".sa-transcript");
  assert.ok(transcript, "done card renders the child transcript");
  assert.equal(transcript.hidden, true, "transcript starts collapsed");
  assert.ok(
    transcript.textContent.includes("jira_get_issue"),
    "transcript lists the child tool steps"
  );
  const btn = second.querySelector("[data-toggle-subagent-transcript]");
  assert.ok(btn, "transcript toggle exists");
  btn.click();
  assert.equal(transcript.hidden, false, "click expands the transcript");
  assert.equal(btn.getAttribute("aria-expanded"), "true");
  btn.click();
  assert.equal(transcript.hidden, true, "second click collapses it");
});

test("a host message drives the DOM: finished sub-agent group becomes a compact pill", (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "delegate" },
      {
        role: "tool",
        text: "⚙ spawn_agent(...)",
        step: {
          stepId: "tool:call-1",
          kind: "tool",
          toolCallId: "call-1",
          name: "spawn_agent",
          argsPreview: JSON.stringify({ task: "done task", role: "fixer" }),
          status: "done",
          durationMs: 1500,
          resultPreview: "patched",
          agentId: "sub-1",
          agentName: "fixer-1",
          agentRole: "fixer",
          agentDepth: 1,
        },
      },
      {
        role: "tool",
        text: "⚙ read_files(...)",
        step: {
          stepId: "subagent:sub-1:tool:t1",
          kind: "tool",
          toolCallId: "t1",
          name: "read_files",
          argsPreview: JSON.stringify({ path: "src/a.ts" }),
          status: "done",
          parentToolCallId: "call-1",
          agentId: "sub-1",
          agentName: "fixer-1",
          agentRole: "fixer",
          agentDepth: 1,
        },
      },
    ],
    selectedModel: "m1",
    canRegenerate: false,
  });
  const doc = window.document;
  const card = doc.querySelector(".subagent-orchestration");
  assert.ok(card, "orchestration card rendered");
  assert.ok(card.classList.contains("is-collapsed"), "finished group starts collapsed");
  assert.ok(card.classList.contains("is-pill"), "collapsed finished group is a pill");
  const head = card.querySelector(".subagent-orchestration-head");
  assert.ok(head.textContent.includes("1/1 finished"));
  assert.ok(head.textContent.includes("1 step"));
  const fixerCard = card.querySelector('.subagent-card[data-agent-id="sub-1"]');
  assert.ok(fixerCard.textContent.includes("edits"), "edit role shows its capability");
  assert.ok(fixerCard.textContent.includes("shell"));
  const toggle = card.querySelector(".subagent-orchestration-toggle");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  toggle.click();
  assert.ok(!card.classList.contains("is-collapsed"), "click expands the group");
  assert.ok(!card.classList.contains("is-pill"));
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
});

test("a host message drives the DOM: root and child plans render as separate cards", async (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "messagesReplaced",
    uiMessages: [
      { role: "user", text: "plan" },
      {
        role: "tool",
        text: "⚙ plan 1/2",
        step: {
          stepId: "todo-plan",
          kind: "todo",
          name: "update_todo",
          status: "running",
          argsPreview: "1/2",
          steps: [
            { title: "Root step", status: "in_progress", owner: "main" },
          ],
        },
      },
      {
        role: "tool",
        text: "⚙ plan 0/1",
        step: {
          stepId: "todo-plan:sub-1",
          kind: "todo",
          name: "update_todo",
          status: "running",
          argsPreview: "0/1",
          agentId: "sub-1",
          agentName: "api",
          agentRole: "fixer",
          agentDepth: 1,
          steps: [
            { title: "Child step", status: "in_progress", owner: "sub-1" },
          ],
        },
      },
    ],
    selectedModel: "m1",
    canRegenerate: false,
  });
  const cards = [...window.document.querySelectorAll(".agent-step-todo")];
  assert.equal(cards.length, 2, "root and child plans are separate cards");
  const rootCard = cards.find((el) => el.dataset.stepId === "todo-plan");
  const childCard = cards.find((el) => el.dataset.stepId === "todo-plan:sub-1");
  assert.ok(rootCard && childCard);
  assert.equal(childCard.dataset.subagentCard, "1");
  assert.ok(childCard.classList.contains("agent-step-todo-subagent"));
  assert.ok(childCard.textContent.includes("fixer · api"));
  assert.equal(rootCard.dataset.subagentCard, undefined);
  assert.equal(
    childCard.querySelectorAll(".todo-plan-item-owner").length,
    0,
    "child card rows do not repeat their own owner"
  );
  // A single chevron collapses the whole card to a chip and restores it,
  // keeping the agent label and never revealing owner suffixes.
  assert.equal(childCard.querySelector(".todo-plan-minimize"), null);
  const collapseBtn = childCard.querySelector(".todo-plan-collapse-btn");
  assert.ok(collapseBtn, "one collapse/expand button");
  assert.equal(childCard.querySelectorAll(".todo-plan-collapse-btn").length, 1);
  collapseBtn.click();
  assert.equal(childCard.dataset.todoCardCollapsed, "1");
  assert.match(childCard.textContent, /fixer · api/);
  assert.equal(childCard.querySelectorAll(".todo-plan-item-owner").length, 0);
  childCard.querySelector(".todo-plan-head").click();
  assert.equal(childCard.dataset.todoCardCollapsed, "0");
  assert.equal(childCard.querySelectorAll(".todo-plan-item").length, 1);
  assert.match(childCard.textContent, /fixer · api/);
  // The composer dock tracks the main plan card, not a child card (the dock
  // sync is queued via rAF/mutation observer).
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(rootCard.classList.contains("is-docked"), true);
  assert.equal(childCard.classList.contains("is-docked"), false);
  void posted;
});

test("settings: sub-agent limit inputs hydrate and save", (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "settings",
    settings: {
      language: "en",
      resolvedLanguage: "en",
      fontSize: 15,
      systemPrompt: "",
      models: [],
      subagentsEnabled: true,
      subagentsMaxConcurrent: 2,
      subagentsTimeoutMs: 500,
      subagentsMaxResultChars: 20000,
      subagentsMaxDepth: 2,
    },
  });
  const maxConcurrent = window.document.getElementById("settingsSubagentsMaxConcurrent");
  const timeoutMs = window.document.getElementById("settingsSubagentsTimeoutMs");
  const maxResult = window.document.getElementById("settingsSubagentsMaxResultChars");
  const maxDepth = window.document.getElementById("settingsSubagentsMaxDepth");
  assert.ok(maxConcurrent && timeoutMs && maxResult && maxDepth, "limit inputs rendered");
  assert.equal(maxConcurrent.value, "2");
  assert.equal(timeoutMs.value, "500");
  assert.equal(maxResult.value, "20000");
  assert.equal(maxDepth.value, "2");

  maxConcurrent.value = "3";
  maxConcurrent.dispatchEvent(new window.Event("change", { bubbles: true }));
  const save = [...posted].reverse().find((m) => m && m.type === "saveSettings");
  assert.ok(save, "saveSettings posted");
  assert.equal(save.settings.subagentsMaxConcurrent, 3);
  assert.equal(save.settings.subagentsTimeoutMs, 500);
  assert.equal(save.settings.subagentsMaxResultChars, 20000);
  assert.equal(save.settings.subagentsMaxDepth, 2);
});

// Регрессия: меню «⋯» у агента — `position: fixed`, но лежит внутри
// #agentsScreen. Если анимация открытия экрана оставляет на экране inline
// `transform`, экран становится containing block для этого fixed-меню, и его
// top/right (в координатах вьюпорта) уносят меню за край — визуально «меню не
// работает».
test("ask_question card renders options and posts click / text / dismiss answers", (t) => {
  const { window, posted } = bootPanel(t);
  const answersOf = () =>
    posted.filter((m) => m && m.type === "askQuestionResult");

  hostSays(window, {
    type: "askQuestion",
    requestId: "q1",
    chatId: "c1",
    question: "Что делаем?",
    options: [
      { label: "Первый", description: "С описанием" },
      "Второй",
    ],
  });
  const card = window.document.getElementById("questionCard");
  assert.ok(card, "question card is created");
  assert.equal(card.hidden, false, "question card is visible");
  assert.ok(
    card.querySelector(".question-card-send .icon-send"),
    "send button shows the arrow icon"
  );
  assert.match(
    card.querySelector(".question-card-question").textContent,
    /Что делаем\?/
  );
  const options = card.querySelectorAll(".question-card-option");
  assert.equal(options.length, 2);
  assert.equal(options[0].querySelector(".question-card-badge").textContent, "1");
  assert.match(
    options[0].querySelector(".question-card-option-desc").textContent,
    /С описанием/
  );

  options[0].dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, cancelable: true })
  );
  assert.equal(answersOf().length, 1);
  assert.deepEqual(
    { requestId: answersOf()[0].requestId, answer: answersOf()[0].answer },
    { requestId: "q1", answer: "Первый" }
  );
  assert.equal(card.querySelector(".question-card-answer").hidden, false);

  hostSays(window, {
    type: "askQuestion",
    requestId: "q2",
    chatId: "c1",
    question: "Уточните детали",
    options: ["Один"],
  });
  const input = card.querySelector(".question-card-input");
  input.value = "Свой ответ";
  input.dispatchEvent(
    new window.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    })
  );
  assert.equal(answersOf().length, 2);
  assert.equal(answersOf()[1].answer, "Свой ответ");

  hostSays(window, {
    type: "askQuestion",
    requestId: "q3",
    chatId: "c1",
    question: "Ещё вопрос",
  });
  card.querySelector(".question-card-dismiss").dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, cancelable: true })
  );
  assert.equal(answersOf().length, 3);
  assert.equal(answersOf()[2].answer, null);
  assert.equal(card.hidden, true, "dismiss hides the card");
});

test("assistantDone without a live stream still types the answer out", async (t) => {
  const { window } = bootPanel(t);
  hostSays(window, { type: "showChat", chatId: "c1", uiMessages: [], models: [], busy: true });
  const full =
    "Финальный ответ пришёл одним пакетом после самопроверки — он всё равно должен напечататься, а не появиться целиком.";
  hostSays(window, { type: "assistantDone", chatId: "c1", text: full });

  const el = () => window.document.querySelector(".msg.assistant");
  const shown = () => el()?.querySelector(".msg-body")?.textContent || "";
  // The first frame paints only the leading characters with the caret.
  assert.ok(el(), "assistant bubble is appended");
  assert.ok(el().classList.contains("is-streaming"), "typewriter state is active");
  assert.ok(shown().length > 0 && shown().length < full.length, "answer is revealed progressively");

  await new Promise((resolve) => setTimeout(resolve, 1400));
  assert.equal(shown(), full, "the full answer lands after typing");
  assert.equal(el().classList.contains("is-streaming"), false, "caret stops at the end");
});

test("the agents ⋯ menu opens and no screen keeps a leftover transform", async (t) => {
  const { window, posted } = bootPanel(t);
  hostSays(window, {
    type: "agentsList",
    agents: [
      { id: "a1", name: "Agent One", active: true, empty: false, ts: Date.now() },
      { id: "a2", name: "Agent Two", empty: false, ts: Date.now() - 1000 },
    ],
    archivedCount: 0,
    screen: "agents",
  });
  // Анимация открытия экрана ~200 мс — ждём, пока все твины закончатся.
  await new Promise((resolve) => setTimeout(resolve, 500));

  const screen = window.document.getElementById("agentsScreen");
  assert.equal(
    screen.style.transform,
    "",
    "the screen must not become a containing block for position: fixed"
  );

  const more = window.document.querySelector("#agentsList .agent-more");
  assert.ok(more, "the row exposes its ⋯ button");
  more.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

  const menu = window.document.querySelector(".agent-menu");
  assert.ok(menu, "the menu renders");
  assert.equal(menu.hidden, false, "the menu opens");
  assert.equal(menu.parentElement, screen, "the menu stays tied to the agents screen");
  const actions = [...menu.querySelectorAll("[data-agent-action]")].map((item) =>
    item.getAttribute("data-agent-action")
  );
  assert.ok(actions.includes("archive"), `expected an archive action, got ${actions}`);

  menu.querySelector('[data-agent-action="archive"]').dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, cancelable: true })
  );
  assert.ok(
    posted.some((m) => m && m.type === "archiveAgent" && m.agentId === "a1"),
    "archiving the row reaches the host"
  );
});

test("hovering a chat row shows the info card with mode, status, model, folder and date", async (t) => {
  const { window } = bootPanel(t);
  hostSays(window, {
    type: "agentsList",
    agents: [
      {
        id: "a1",
        name: "Fix the build",
        active: true,
        empty: false,
        ts: Date.UTC(2026, 11, 28, 17, 3),
        model: "MiMo-V2.6-Pro",
        mode: "plan",
        runState: "",
        folder: "dobroe_delo",
      },
    ],
    archivedCount: 0,
    screen: "agents",
  });

  const doc = window.document;
  const row = doc.querySelector('#agentsList .agent-block[data-agent="a1"]');
  assert.ok(row, "the chat row renders");
  row.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));

  // Карточка появляется с небольшой задержкой, чтобы не мелькать при
  // прохождении курсора по списку.
  assert.equal(doc.querySelector(".agent-hover-card"), null, "no card before the delay");
  await new Promise((resolve) => setTimeout(resolve, 450));

  const card = doc.querySelector(".agent-hover-card");
  assert.ok(card, "hover card is created");
  assert.equal(card.hidden, false, "hover card is visible");
  assert.equal(card.querySelector(".agent-hover-title").textContent, "Fix the build");
  assert.equal(card.querySelector(".agent-hover-mode").getAttribute("data-mode"), "plan");
  assert.equal(
    card.querySelector(".agent-hover-status").getAttribute("data-state"),
    "completed"
  );
  assert.equal(card.querySelector(".agent-hover-status-label").textContent, "Completed");
  assert.equal(card.querySelector(".agent-hover-model").textContent, "MiMo-V2.6-Pro");
  assert.equal(card.querySelector(".agent-hover-folder-text").textContent, "dobroe_delo");
  assert.match(
    card.querySelector(".agent-hover-updated-text").textContent,
    /Updated .*2026/
  );

  row.dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true }));
  assert.equal(card.hidden, true, "leaving the row hides the card");
});

test("hovering a Desktop project-tree chat row shows the info card from data-hover-info", async (t) => {
  const { window } = bootPanel(t);
  const doc = window.document;
  const screen = doc.getElementById("agentsScreen");
  const block = doc.createElement("div");
  block.className = "agent-block";
  block.dataset.chatId = "c9";
  block.dataset.hoverInfo = JSON.stringify({
    name: "Saved chat",
    model: "",
    mode: "ask",
    runState: "",
    empty: true,
    folder: "dobroe_delo",
    ts: Date.UTC(2026, 11, 28, 17, 3),
  });
  const wrap = doc.createElement("div");
  wrap.className = "agent-row-wrap";
  wrap.textContent = "Saved chat";
  block.append(wrap);
  screen.append(block);

  wrap.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 450));
  const card = doc.querySelector(".agent-hover-card");
  assert.ok(card, "hover card is created for a Desktop tree row");
  assert.equal(card.hidden, false, "hover card is visible");
  assert.equal(card.querySelector(".agent-hover-title").textContent, "Saved chat");
  assert.equal(card.querySelector(".agent-hover-mode").getAttribute("data-mode"), "ask");
  assert.equal(card.querySelector(".agent-hover-status-label").textContent, "New chat");
  assert.equal(card.querySelector(".agent-hover-model").hidden, true, "empty model line is hidden");
  assert.equal(card.querySelector(".agent-hover-folder-text").textContent, "dobroe_delo");

  wrap.dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true }));
  assert.equal(card.hidden, true, "leaving the row hides the card");
});
