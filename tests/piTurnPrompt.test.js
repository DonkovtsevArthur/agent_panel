const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");

// `piTurnPrompt` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  buildPiTurnPrompt,
  collectTurnImageDataUrls,
  imageDataUrlToPiImage,
  userQuestionRefersToPriorImages,
} = require(path.join(OUT, "piTurnPrompt.js"));
const {
  buildRecentlyViewedMessage,
  listedEditorPaths,
} = require(path.join(OUT, "turnContext.js"));
const {
  harborEvidenceRulesForLanguage,
  harborVerifyRulesForLanguage,
  harborVisionInspectRulesForLanguage,
} = require(path.join(OUT, "i18n.js"));

const PNG_DATA_URL = "data:image/png;base64,aGVsbG8=";

test("data: URL becomes a Pi image block (raw base64 + mime)", () => {
  assert.deepEqual(imageDataUrlToPiImage(PNG_DATA_URL), {
    type: "image",
    data: "aGVsbG8=",
    mimeType: "image/png",
  });
  assert.equal(imageDataUrlToPiImage("https://example.com/a.png"), undefined);
  assert.equal(imageDataUrlToPiImage(""), undefined);
});

test("image follow-ups are detected, plain questions are not", () => {
  assert.equal(userQuestionRefersToPriorImages("что на скрине слева?"), true);
  assert.equal(userQuestionRefersToPriorImages("какая версия у проекта?"), false);
});

test("current-turn images come first, history images follow, duplicates drop", async () => {
  const current = [
    {
      kind: "image",
      name: "now.png",
      mime: "image/png",
      dataBase64: "bm93",
    },
  ];
  const history = [
    {
      role: "user",
      content: [
        { type: "text", text: "раньше" },
        { type: "image_url", image_url: { url: PNG_DATA_URL } },
      ],
    },
    {
      role: "user",
      attachments: [
        { kind: "image", name: "now.png", mime: "image/png", dataBase64: "bm93" },
      ],
      content: "дубль",
    },
    { role: "assistant", content: "ок" },
  ];
  const bundle = await collectTurnImageDataUrls(current, history);
  assert.equal(bundle.fromCurrent, 1);
  assert.equal(bundle.urls.length, 2, "дубль по имени отбрасывается");
  assert.ok(bundle.urls[0].includes("bm93"), "текущая картинка идёт первой");
  assert.ok(bundle.urls[1].includes("aGVsbG8="), "историческая — второй");
  assert.equal(bundle.fromHistory, 1);
});

test("buildPiTurnPrompt assembles the turn without images", async () => {
  const result = await buildPiTurnPrompt({
    userText: "посмотри на код",
    attachments: [],
    history: [],
    model: "some-plain-chat-model",
    chatId: "chat-1",
    agentMode: "agent",
    reusedSession: false,
  });
  assert.ok(result.prompt.includes("посмотри на код"));
  assert.deepEqual(result.images, []);
  assert.deepEqual(result.imageDataUrls, []);
  assert.equal(typeof result.modelSeesImages, "boolean");
});

test("an attached image file is inlined into the prompt text", async () => {
  const result = await buildPiTurnPrompt({
    userText: "что в файле?",
    attachments: [
      {
        kind: "file",
        name: "note.md",
        path: "note.md",
        mime: "text/markdown",
        dataBase64: Buffer.from("привет из файла").toString("base64"),
      },
    ],
    history: [],
    model: "some-plain-chat-model",
    chatId: "chat-1",
    agentMode: "agent",
    reusedSession: false,
  });
  assert.ok(result.prompt.includes("note.md"), "имя файла в промпте");
  assert.ok(result.prompt.includes("привет из файла"), "текст файла инлайнится");
});

test("figmaConnectFailed appends the Figma-unavailable note to the prompt", async () => {
  const base = {
    userText: "https://www.figma.com/design/abc/Frame?node-id=1-2",
    attachments: [],
    history: [],
    model: "some-plain-chat-model",
    chatId: "chat-1",
    agentMode: "agent",
    reusedSession: false,
  };
  const without = await buildPiTurnPrompt(base);
  assert.ok(
    !without.prompt.includes("[Harbor] Figma MCP"),
    "no note when the connect did not fail"
  );

  const failed = await buildPiTurnPrompt({ ...base, figmaConnectFailed: true });
  assert.ok(
    failed.prompt.includes("[Harbor] Figma MCP"),
    "failed connect appends the legacy runtime note"
  );
  assert.ok(failed.prompt.includes("figma.com/design/abc"), "user text kept");
});
