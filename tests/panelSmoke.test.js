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
