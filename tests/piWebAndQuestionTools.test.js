const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// Both tools touch `vscode` / TLS policy — alias the headless stub first.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  askQuestionInputSchema,
  createAskQuestionTool,
} = require(path.join(OUT, "askQuestionTool.js"));
const {
  createFetchWebContentTool,
  htmlToText,
} = require(path.join(OUT, "fetchWebTool.js"));

/** Fake `createTool`: keeps the config so tests can inspect and call it. */
const created = [];
const createTool = (config) => {
  created.push(config);
  return config;
};

test("ask_question schema: question is required, options are optional", () => {
  const schema = askQuestionInputSchema();
  assert.deepEqual(schema.required, ["question"]);
  assert.ok(schema.properties.options);
});

test("ask_question asks through the tool contract", async () => {
  created.length = 0;
  const tool = createAskQuestionTool(createTool);
  assert.equal(tool.name, "ask_question");
  assert.match(tool.description, /Ask the user/);
  assert.match(tool.description, /options/);

  const missing = await tool.execute({ options: ["a"] });
  assert.match(String(missing), /не задан вопрос/);

  // Headless stub: no quick pick / input box → cancelled answer, no throw.
  const cancelled = await tool.execute({ question: "Что делаем?" });
  assert.match(String(cancelled), /не ответил|did not answer|не удалось/);
});

test("fetch_web_content rejects non-http URLs without touching the network", async () => {
  created.length = 0;
  const tool = createFetchWebContentTool(createTool);
  assert.equal(tool.name, "fetch_web_content");
  for (const url of ["file:///etc/passwd", "ftp://x/y", "not a url", ""]) {
    const result = await tool.execute({ url });
    assert.match(String(result), /нужен корректный/, url);
  }
});

test("htmlToText keeps readable text and drops the chrome", () => {
  const html = [
    "<html><head><title>t</title><style>.a{color:red}</style></head>",
    "<body><!-- comment -->",
    "<h1>Заголовок</h1><p>Первый абзац & второй</p>",
    "<script>alert(1)</script>",
    "<ul><li>раз</li><li>два</li></ul>",
    "</body></html>",
  ].join("");
  const text = htmlToText(html);
  assert.match(text, /Заголовок/);
  assert.match(text, /Первый абзац & второй/);
  assert.match(text, /раз/);
  assert.match(text, /два/);
  assert.doesNotMatch(text, /alert\(1\)/, "script вырезается");
  assert.doesNotMatch(text, /color:red/, "style вырезается");
  assert.doesNotMatch(text, /comment/, "комментарии вырезаются");
});

test("htmlToText caps very long pages", () => {
  const text = htmlToText(`<p>${"a".repeat(100_000)}</p>`);
  assert.ok(text.length < 50_000, "страница обрезается по бюджету");
  assert.match(text, /truncated/);
});
