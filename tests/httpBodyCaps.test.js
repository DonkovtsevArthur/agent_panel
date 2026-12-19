// DoS-hardening regression tests for HTTP body buffering (audit fix #5):
// fetch_web_content / http_request must stop buffering at the cap while
// streaming instead of downloading the whole body first.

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
  readBodyCappedBytes: readFetchWebBody,
} = require(path.join(OUT, "fetchWebTool.js"));
const {
  readBodyCappedBytes: readHttpBody,
} = require(path.join(OUT, "httpTool.js"));

/** Fake streaming `Response`: `body.getReader()` + a cancel flag. */
function fakeStreamResponse(chunks) {
  let i = 0;
  const state = { cancelled: false };
  return {
    state,
    response: {
      headers: { get: () => null },
      body: {
        getReader: () => ({
          read: async () =>
            i < chunks.length
              ? { done: false, value: chunks[i++] }
              : { done: true, value: undefined },
          cancel: async () => {
            state.cancelled = true;
          },
        }),
      },
    },
  };
}

for (const [name, readBodyCappedBytes] of [
  ["fetch_web_content", readFetchWebBody],
  ["http_request", readHttpBody],
]) {
  test(`${name}: the body reader caps the stream and drops the rest`, async () => {
    const oneMb = Buffer.alloc(1024 * 1024, 0x41);
    const { response, state } = fakeStreamResponse([oneMb, oneMb, oneMb]);
    const body = await readBodyCappedBytes(response, 2 * 1024 * 1024);
    assert.equal(body.length, 2 * 1024 * 1024);
    assert.ok(body.every((b) => b === 0x41));
    assert.equal(state.cancelled, true);
  });

  test(`${name}: small bodies pass through unchanged`, async () => {
    const { response, state } = fakeStreamResponse([
      Buffer.from("abc"),
      Buffer.from("def"),
    ]);
    const body = await readBodyCappedBytes(response, 1024);
    assert.equal(body.toString("utf8"), "abcdef");
    assert.equal(state.cancelled, false);
  });

  test(`${name}: non-streaming responses are capped after buffering`, async () => {
    const body = await readBodyCappedBytes(
      {
        headers: { get: () => null },
        arrayBuffer: async () => Buffer.from("0123456789"),
      },
      4
    );
    assert.equal(body.toString("utf8"), "0123");
  });
}
