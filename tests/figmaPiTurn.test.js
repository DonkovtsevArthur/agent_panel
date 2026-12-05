const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `figmaPiTurn` pulls in Harbor model / skills / command helpers, which load
// `vscode` through config — alias the headless stub exactly like
// scripts/bundle-sidecar.js and the other Pi tests do.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const figmaTurn = require(path.join(OUT, "figmaPiTurn.js"));

const {
  FIGMA_LIVE_SESSION_CAP,
  sessionFingerprint,
  liveFigmaChatCount,
  hasLiveFigmaChat,
  discardFigmaPiChatSession,
  isLikelyProviderParamError,
  formatProviderParamErrorMessage,
} = figmaTurn;

test("figma host turn module exposes the Pi turn contract", () => {
  assert.equal(typeof figmaTurn.runFigmaPiTurn, "function");
  assert.equal(typeof discardFigmaPiChatSession, "function");
  assert.equal(typeof sessionFingerprint, "function");
  assert.equal(typeof liveFigmaChatCount, "function");
  assert.equal(typeof hasLiveFigmaChat, "function");
});

test("live session cap keeps the host policy (12 per process)", () => {
  assert.equal(FIGMA_LIVE_SESSION_CAP, 12);
});

test("sessionFingerprint is stable for the same chat and keys on its inputs", () => {
  const base = {
    mode: "agent",
    model: "gpt-4o",
    baseUrl: "https://api.example.test/v1",
    promptCache: false,
  };

  // Trailing slashes must not churn the live session.
  assert.equal(
    sessionFingerprint(base),
    sessionFingerprint({ ...base, baseUrl: "https://api.example.test/v1/" })
  );
  assert.equal(
    sessionFingerprint(base),
    "agent|gpt-4o|https://api.example.test/v1|pc0"
  );

  // Every input that changes the wire must recreate the session.
  assert.notEqual(
    sessionFingerprint(base),
    sessionFingerprint({ ...base, mode: "plan" })
  );
  assert.notEqual(
    sessionFingerprint(base),
    sessionFingerprint({ ...base, model: "gpt-4o-mini" })
  );
  assert.notEqual(
    sessionFingerprint(base),
    sessionFingerprint({ ...base, baseUrl: "https://other.example.test/v1" })
  );
  assert.notEqual(
    sessionFingerprint(base),
    sessionFingerprint({ ...base, promptCache: true })
  );
});

test("discarding an unknown or empty chat id is a no-op", async () => {
  await discardFigmaPiChatSession("");
  await discardFigmaPiChatSession("no-such-chat");
  assert.equal(liveFigmaChatCount(), 0);
  assert.equal(hasLiveFigmaChat("no-such-chat"), false);
});

test("provider param errors are recognised and formatted with a MiMo hint", () => {
  assert.equal(isLikelyProviderParamError("Param Incorrect"), true);
  assert.equal(isLikelyProviderParamError("upstream 400: bad request"), true);
  assert.equal(isLikelyProviderParamError("invalid_request"), true);
  assert.equal(isLikelyProviderParamError("all good"), false);
  assert.equal(isLikelyProviderParamError(""), false);

  const plain = formatProviderParamErrorMessage(
    "gpt-4o",
    "https://api.example.test/v1"
  );
  assert.match(plain, /Param Incorrect/);
  assert.ok(!plain.includes("MiMo/Xiaomi"));

  // Cold-turn providers (mimo/xiaomi in model or base URL) get the extra hint.
  const mimo = formatProviderParamErrorMessage(
    "mimo-v2.5-pro",
    "https://token-plan.example.test/v1"
  );
  assert.match(mimo, /MiMo\/Xiaomi/);
});
