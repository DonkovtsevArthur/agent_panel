const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `piTurnRunner` pulls in the runtime config, which loads `vscode` — alias the
// headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { trivialTurnPlan, turnWaitLabel } = require(path.join(
  OUT,
  "runtime/piTurnRunner.js"
));

test("greetings, thanks and presence checks skip context and tools", () => {
  for (const text of ["тут?", "тут", "привет", "Спасибо!", "как дела?", "пока", "на связи"]) {
    assert.deepEqual(
      trivialTurnPlan(text),
      { skipContext: true, noTools: true },
      text
    );
  }
});

test("bare acknowledgements skip context but keep tools", () => {
  for (const text of ["да", "ок", "Понял.", "ага"]) {
    assert.deepEqual(
      trivialTurnPlan(text),
      { skipContext: true, noTools: false },
      text
    );
  }
});

test("anything code- or task-shaped takes the normal path", () => {
  for (const text of [
    "посмотри в файл src/a.ts",
    "да, и запусти тесты",
    "почини ошибку в сборке",
    "что изменилось в репозитории?",
    "тут?\nи ещё покажи логи",
    "",
    " ".repeat(10),
    "x".repeat(200),
  ]) {
    assert.deepEqual(
      trivialTurnPlan(text),
      { skipContext: false, noTools: false },
      JSON.stringify(text)
    );
  }
});

test("turnWaitLabel names what the turn is waiting for", () => {
  assert.match(turnWaitLabel("context", "ru"), /Готовлю контекст/);
  assert.match(turnWaitLabel("model", "ru"), /Ждём ответ модели/);
  assert.match(turnWaitLabel("model", "en"), /Waiting for the model/);
  assert.match(turnWaitLabel("answering", "ru"), /отвечает/);
  assert.match(turnWaitLabel("checkpoint", "ru"), /снимок/);
  assert.match(turnWaitLabel("mcp", "ru", "Jira"), /Jira/);
  assert.match(
    turnWaitLabel("mcp", "en", "Jira"),
    /tools land during this turn/
  );
});
