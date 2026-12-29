// Host <-> panel message contract stays in sync with the code that speaks it.
//
// The webview panel ships as a plain text concatenation of IIFE fragments
// (scripts/build-panel.js -> media/panel.js), so there is no import graph for a
// compiler to walk and no way to assert the contract structurally from the
// bundle. This test fills that gap: it reads the declared unions out of
// packages/harbor-host-protocol/src/index.ts and compares them in both
// directions with what the panel actually routes and sends.
//
// It is the phase-1 guard from docs/ui-ts-module-plan.md — a message added on
// one side of the wire without the other now fails here, instead of silently
// dropping at runtime. On top of the two «uses ⇒ declared» directions it also
// guards the reverse one («declared ⇒ used»): a type nobody sends is a dead
// contract entry and fails here too.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const PROTOCOL = path.join(root, "packages", "harbor-host-protocol", "src", "index.ts");
const PANEL_SRC = path.join(root, "media", "src", "panel");
const ROUTER = path.join(PANEL_SRC, "20-message-router.js");

/** Skip string literals and comments so brace/paren counting stays exact. */
function scanCode(text) {
  // Returns a mask array: true when the character at that index is real code.
  const code = new Array(text.length).fill(true);
  let inStr = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (inStr) {
      code[i] = false;
      if (c === "\\") {
        if (i + 1 < text.length) code[i + 1] = false;
        i++;
        continue;
      }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === "/" && next === "/") {
      code[i] = code[i + 1] = false;
      for (i += 2; i < text.length && text[i] !== "\n"; i++) code[i] = false;
      i--;
      continue;
    }
    if (c === "/" && next === "*") {
      code[i] = code[i + 1] = false;
      for (i += 2; i < text.length && !(text[i] === "*" && text[i + 1] === "/"); i++) code[i] = false;
      code[i] = false;
      code[i + 1] = false;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      code[i] = false;
      inStr = c;
    }
  }
  return code;
}

/** Text of the balanced region starting at `openIdx`, comments/strings blanked. */
function balancedBody(text, code, openIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (!code[i]) continue;
    if (text[i] === openCh) depth++;
    else if (text[i] === closeCh) {
      depth--;
      if (depth === 0) return text.slice(openIdx + 1, i);
    }
  }
  return null;
}

/** The `type` discriminators declared by one union in the protocol package. */
function declaredTypes(unionName) {
  const source = fs.readFileSync(PROTOCOL, "utf8");
  const head = `export type ${unionName} =`;
  const start = source.indexOf(head);
  assert.ok(
    start >= 0,
    `union ${unionName} not found in ${path.relative(root, PROTOCOL)} — did the contract move?`
  );
  const rest = source.slice(start + head.length);
  const end = rest.search(/\nexport /);
  const body = end >= 0 ? rest.slice(0, end) : rest;
  const names = [...body.matchAll(/type:\s*"([A-Za-z0-9_]+)"/g)].map((m) => m[1]);
  assert.ok(names.length > 0, `no type discriminators parsed out of ${unionName}`);
  assert.equal(new Set(names).size, names.length, `${unionName} declares a duplicate type`);
  return new Set(names);
}

/** Every `case "x":` inside the router's single `switch (msg.type)`. */
function routedTypes() {
  const text = fs.readFileSync(ROUTER, "utf8");
  const code = scanCode(text);
  const switches = [];
  for (let i = 0; i < text.length; i++) {
    if (code[i] && text.startsWith("switch (", i)) switches.push(i);
  }
  assert.equal(switches.length, 1, `${path.relative(root, ROUTER)} must have exactly one switch`);
  const openAt = text.indexOf("{", switches[0]);
  const body = balancedBody(text, code, openAt, "{", "}");
  assert.ok(body, "could not read the router's switch body");
  return new Set([...body.matchAll(/case\s+"([A-Za-z0-9_]+)"\s*:/g)].map((m) => m[1]));
}

/**
 * Every message type passed to `host.postMessage(...)`. Most payloads are
 * inline object literals; a few are built first and posted by identifier, so
 * an identifier argument is resolved back to its `const` declaration.
 */
function sentTypes() {
  const out = new Set();
  for (const name of fs.readdirSync(PANEL_SRC).filter((f) => f.endsWith(".js"))) {
    const text = fs.readFileSync(path.join(PANEL_SRC, name), "utf8");
    const code = scanCode(text);
    for (let i = 0; i < text.length; i++) {
      if (!code[i] || !text.startsWith("postMessage(", i)) continue;
      const receiver = text.slice(Math.max(0, i - 20), i);
      if (!/host\.\s*$/.test(receiver)) continue;
      const openAt = i + "postMessage".length;
      const arg = balancedBody(text, code, openAt, "(", ")");
      assert.ok(arg, `${name}: could not read a host.postMessage(...) argument`);

      const inline = /type:\s*"([A-Za-z0-9_]+)"/.exec(arg);
      if (inline) {
        out.add(inline[1]);
        continue;
      }
      const ident = /^([A-Za-z_$][\w$]*)$/.exec(arg.trim());
      assert.ok(ident, `${name}: host.postMessage(...) has no literal type and no plain identifier`);
      const declRe = new RegExp(`(?:const|let|var)\\s+${ident[1]}\\s*=\\s*\\{`, "g");
      let decl = null;
      let m;
      const beforeCall = text.slice(0, openAt);
      while ((m = declRe.exec(beforeCall))) decl = m;
      assert.ok(decl, `${name}: cannot find \`${ident[1]} = {\` for a host.postMessage payload`);
      const braceAt = decl.index + decl[0].length - 1;
      const objBody = balancedBody(text, code, braceAt, "{", "}");
      const declared = objBody && /type:\s*"([A-Za-z0-9_]+)"/.exec(objBody);
      assert.ok(declared, `${name}: payload \`${ident[1]}\` carries no type discriminator`);
      out.add(declared[1]);
    }
  }
  assert.ok(out.size > 0, "no host.postMessage call sites found in media/src/panel");
  return out;
}

// ---------------------------------------------------------------------------
// «Объявлено ⇒ используется»: каждый объявленный type должен реально
// отправляться хотя бы одним клиентом (WebviewToHost) или хостом
// (HostToWebview), иначе это мёртвый тип контракта.
// ---------------------------------------------------------------------------

/** Source files under `dir` that can speak the wire protocol. */
function sourceFiles(dir) {
  const abs = path.join(root, dir);
  const out = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "out" || entry.name === "dist") {
        continue;
      }
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|jsx|kt)$/.test(entry.name)) out.push(p);
    }
  };
  walk(abs);
  return out;
}

// Клиенты WebviewToHost: исходники панели, JetBrains-оболочка (Kotlin шлёт
// сообщения как веб-клиент через `webview.handle` и внедрённый JS) и
// desktop-оболочка (её `postMessage`-адаптер и `panel_message`-действия).
const CLIENT_FILES = ["media/src/panel", "jetbrains", "desktop"].flatMap(sourceFiles);
// Хосты HostToWebview: VS Code / headless-хосты (`src/`), desktop-хост и
// JetBrains-мост (`postToWebview`) — все они строят сообщения для панели.
const HOST_FILES = ["src", "desktop", "jetbrains"].flatMap(sourceFiles);

/**
 * Строит ли кто-то из `files` сообщение с дискриминатором `name`: литерал
 * `type: "name"` / `"type": "name"` (объект, raw JSON, внедрённый JS), Kotlin
 * `mapOf("type" to "name")` или `addProperty("type", "name")`. Строки-комментарии
 * пропускаются; `case "name"`-обработчики не совпадают, поэтому попадание — это
 * производитель сообщения, а не потребитель.
 */
function constructsType(name, files) {
  const re = new RegExp(
    `type["']?\\s*:\\s*["']${name}["']` +
      `|"type"\\s+to\\s+"${name}"` +
      `|addProperty\\("type",\\s*"${name}"\\)`
  );
  for (const file of files) {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
        continue;
      }
      if (re.test(line)) return true;
    }
  }
  return false;
}

/**
 * Every `case "x":` of a host's message-dispatch switch (`switch (msg.type)`).
 * Only switches over a message discriminator are read, so unrelated switches
 * (settings sections, enums) do not pollute the contract check.
 */
function hostRoutedTypes(file) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const code = scanCode(text);
  const out = new Set();
  let dispatchers = 0;
  for (let i = 0; i < text.length; i++) {
    if (!code[i] || !text.startsWith("switch (", i)) continue;
    const openParen = text.indexOf("(", i);
    const discriminant = balancedBody(text, code, openParen, "(", ")");
    if (!discriminant || !/\b(?:msg|message|payload|data)\.type\b/.test(discriminant)) {
      continue;
    }
    dispatchers++;
    const openAt = text.indexOf("{", openParen);
    const body = balancedBody(text, code, openAt, "{", "}");
    assert.ok(body, `${file}: could not read a switch body`);
    for (const m of body.matchAll(/case\s+"([A-Za-z0-9_]+)"\s*:/g)) out.add(m[1]);
  }
  assert.ok(dispatchers > 0, `${file}: no message-dispatch switch found`);
  return out;
}

/**
 * Сознательные исключения для проверки «объявлено ⇒ используется».
 * Не добавляйте сюда мёртвые типы — их нужно удалять из контракта.
 */
const WEBVIEW_TO_HOST_UNSENT = new Map([
  // Сейчас пуст: каждый тип WebviewToHost отправляет хотя бы один клиент.
]);
const HOST_TO_WEBVIEW_UNSENT = new Map([
  [
    "turnStep",
    "Формат-драйф turn*/step*: унификация отложена — оба формата легальны, " +
      "панель принимает их парными case-ветками (см. комментарий у " +
      "turnStep/turnDelta/turnReasoning в packages/harbor-host-protocol/src/index.ts)",
  ],
  ["turnDelta", "см. комментарий у turnStep"],
  ["turnReasoning", "см. комментарий у turnStep"],
]);

const hostToWebview = declaredTypes("HostToWebview");
const webviewToHost = declaredTypes("WebviewToHost");
const routed = routedTypes();
const sent = sentTypes();

const diff = (a, b) => [...a].filter((x) => !b.has(x)).sort();

test("every message the panel routes is declared in HostToWebview", () => {
  assert.deepEqual(
    diff(routed, hostToWebview),
    [],
    "20-message-router.js handles a message the contract does not declare — " +
      "add it to HostToWebview in packages/harbor-host-protocol/src/index.ts"
  );
});

test("every declared host message is routed", () => {
  assert.deepEqual(
    diff(hostToWebview, routed),
    [],
    "HostToWebview declares a message the panel silently drops — " +
      "add a case to 20-message-router.js"
  );
});

test("every message the panel sends is declared in WebviewToHost", () => {
  assert.deepEqual(
    diff(sent, webviewToHost),
    [],
    "media/src/panel sends a message the contract does not declare — " +
      "add it to WebviewToHost in packages/harbor-host-protocol/src/index.ts"
  );
});

test("every declared WebviewToHost type is sent by at least one client", () => {
  const missing = [...webviewToHost]
    .filter((name) => !WEBVIEW_TO_HOST_UNSENT.has(name) && !constructsType(name, CLIENT_FILES))
    .sort();
  assert.deepEqual(
    missing,
    [],
    "WebviewToHost declares a message no client (media/src/panel, jetbrains, desktop) sends — " +
      "это мёртвый тип: удалите его и его case-ветки в обработчиках, " +
      "либо внесите в WEBVIEW_TO_HOST_UNSENT с комментарием, почему он сознательно остаётся"
  );
});

test("every declared HostToWebview type is sent by at least one host", () => {
  const missing = [...hostToWebview]
    .filter((name) => !HOST_TO_WEBVIEW_UNSENT.has(name) && !constructsType(name, HOST_FILES))
    .sort();
  assert.deepEqual(
    missing,
    [],
    "HostToWebview declares a message no host (src, desktop, jetbrains) sends — " +
      "это мёртвый тип: удалите его и его case-ветку в 20-message-router.js, " +
      "либо внесите в HOST_TO_WEBVIEW_UNSENT с комментарием, почему он сознательно остаётся"
  );
});

test("every host router case is declared in WebviewToHost", () => {
  for (const file of ["src/agentPanelProvider.ts", "src/headlessPanelHost.ts"]) {
    assert.deepEqual(
      diff(hostRoutedTypes(file), webviewToHost),
      [],
      `${file} handles a message the contract does not declare — ` +
        "add it to WebviewToHost in packages/harbor-host-protocol/src/index.ts"
    );
  }
});
