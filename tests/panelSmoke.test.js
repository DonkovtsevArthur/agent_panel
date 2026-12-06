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
function bootPanel(t) {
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

test("the bundle is still plain browser JavaScript", () => {
  // Regression guard for the JetBrains copy: it embeds media/panel.js verbatim,
  // so the file must never grow a module syntax or a Node-only global.
  const bundle = fs.readFileSync(BUNDLE, "utf8");
  assert.ok(!/^\s*import\s/m.test(bundle), "no ES import statements");
  assert.ok(!/^\s*export\s/m.test(bundle), "no ES export statements");
  assert.ok(!/\brequire\(/.test(bundle), "no require() in the shipped bundle");
});
