const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `chatTitle` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  cleanChatTitle,
  titleNeedsRetry,
  shouldGenerateChatTitle,
} = require(path.join(OUT, "chatTitle.js"));

function chat(uiMessages) {
  return {
    parentChatId: undefined,
    nameSource: "default",
    currentTitle: "",
    chatId: "c1",
    uiMessages,
  };
}

test("cleanChatTitle keeps a short noun-phrase label", () => {
  assert.equal(cleanChatTitle("Настройка Jira MCP"), "Настройка Jira MCP");
});

test("cleanChatTitle strips quotes, bullets, numbering and label prefixes", () => {
  assert.equal(cleanChatTitle("«Авторизация OAuth»."), "Авторизация OAuth");
  assert.equal(cleanChatTitle("- Исправление диффа"), "Исправление диффа");
  assert.equal(cleanChatTitle("1. Тесты панели"), "Тесты панели");
  assert.equal(cleanChatTitle("**Заголовок чата**: Рефакторинг"), "Рефакторинг");
  assert.equal(cleanChatTitle("Title: Fix build pipeline"), "Fix build pipeline");
  assert.equal(cleanChatTitle("Заголовок: Пагинация списка"), "Пагинация списка");
});

test("cleanChatTitle drops generic labels and sentences", () => {
  assert.equal(cleanChatTitle("Помощь"), "");
  assert.equal(cleanChatTitle("Помощь с кодом"), "");
  assert.equal(cleanChatTitle("Help me"), "");
  assert.equal(cleanChatTitle("Вопросы"), "");
  assert.equal(cleanChatTitle("Новый чат"), "");
});

test("cleanChatTitle caps words and chars", () => {
  const words = cleanChatTitle("один два три четыре пять шесть семь восемь");
  assert.equal(words, "один два три четыре пять шесть");
  const chars = cleanChatTitle("а".repeat(60));
  assert.ok(chars.length <= 40);
  assert.ok(chars.endsWith("…"));
});

test("titleNeedsRetry accepts a clean label", () => {
  assert.equal(titleNeedsRetry("Настройка Jira MCP"), false);
  assert.equal(titleNeedsRetry("Fix build pipeline"), false);
});

test("titleNeedsRetry flags sentences, screenshots and help requests", () => {
  assert.equal(titleNeedsRetry("На скриншоте — ошибка"), true);
  assert.equal(titleNeedsRetry("Разбор скриншота"), true);
  assert.equal(titleNeedsRetry("Подскажите как настроить Jira"), true);
  assert.equal(titleNeedsRetry("Help me fix the login"), true);
  assert.equal(titleNeedsRetry("Исправление — падение сборки"), true);
  assert.equal(titleNeedsRetry("Слишком длинное название не помещается в список"), true);
});

test("shouldGenerateChatTitle waits for an assistant reply", () => {
  const input = chat([
    { role: "user", text: "привет" },
    { role: "assistant", text: "" },
  ]);
  assert.equal(shouldGenerateChatTitle(input), false);
});

test("shouldGenerateChatTitle names short first asks", () => {
  const input = chat([
    { role: "user", text: "почини сборку" },
    { role: "assistant", text: "Сейчас посмотрю." },
  ]);
  assert.equal(shouldGenerateChatTitle(input), true);
});

test("shouldGenerateChatTitle skips a long first ask without files", () => {
  const text = "хочу разобраться с тем как устроена пагинация в списке агентов панели";
  const input = chat([
    { role: "user", text },
    { role: "assistant", text: "Пагинация живёт в…" },
  ]);
  assert.equal(shouldGenerateChatTitle(input), false);
});

test("shouldGenerateChatTitle fires once the chat has several asks", () => {
  const long = "хочу разобраться с тем как устроена пагинация в списке агентов панели";
  const input = chat([
    { role: "user", text: long },
    { role: "assistant", text: "Пагинация живёт в…" },
    { role: "user", text: long },
    { role: "assistant", text: "Ещё раз:" },
  ]);
  assert.equal(shouldGenerateChatTitle(input), true);
});

test("shouldGenerateChatTitle respects user names and forks", () => {
  assert.equal(
    shouldGenerateChatTitle({ ...chat([]), nameSource: "user" }),
    false
  );
  assert.equal(
    shouldGenerateChatTitle({
      ...chat([
        { role: "user", text: "привет" },
        { role: "assistant", text: "Здравствуйте." },
      ]),
      parentChatId: "root",
    }),
    false
  );
});
