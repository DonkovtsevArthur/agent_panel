const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

// `config` loads `vscode` — alias the headless stub first.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { baseUrlSuggestsPromptCache } = require(path.join(OUT, "config.js"));

test("prompt cache is on by default — unknown gateways keep it", () => {
  for (const url of [
    "https://ai-platform.kube.severstal.severstalgroup.com/openai",
    "https://gennadiy-test.kube.severstal.severstalgroup.com/gennadiy/v1",
    "https://token-plan-sgp.xiaomimimo.com/v1",
    "https://api.z.ai/api/anthropic/v1",
    "http://localhost:4000/v1",
    "",
  ]) {
    assert.equal(
      baseUrlSuggestsPromptCache(url),
      true,
      `дефолт включён для ${url || "(пустой url)"}`
    );
  }
});

test("strict OpenAI endpoints are the only opt-out", () => {
  for (const url of [
    "https://api.openai.com/v1",
    "https://API.OPENAI.COM/v1/chat/completions",
  ]) {
    assert.equal(baseUrlSuggestsPromptCache(url), false, url);
  }
});
