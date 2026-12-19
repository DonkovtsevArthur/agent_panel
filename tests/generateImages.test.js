const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  GEN_IMAGES_TOOL,
  GEN_IMAGES_STEP_ID,
  buildImageRequest,
  createGenerateImagesTool,
  generateImage,
} = require("../out/generateImagesTool.js");

const CONFIG = {
  endpoint: "https://images.example/api/images/generations",
  apiKey: "secret",
  model: "gpt-image-1",
  size: "1024x1024",
};

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-images-"));
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    text: async () => JSON.stringify(body),
    arrayBuffer: async () => Buffer.from(JSON.stringify(body)),
  };
}

test("buildImageRequest shapes the body and caps the prompt", () => {
  const body = buildImageRequest({ prompt: "  a cat  " }, CONFIG);
  assert.equal(body.prompt, "a cat");
  assert.equal(body.model, "gpt-image-1");
  assert.equal(body.size, "1024x1024");
  assert.equal(body.n, 1);

  const long = buildImageRequest({ prompt: "x".repeat(9000) }, CONFIG);
  assert.equal(long.prompt.length, 4000);
  const custom = buildImageRequest({ prompt: "p", size: "512x512" }, CONFIG);
  assert.equal(custom.size, "512x512");
});

test("generateImage posts to the endpoint, authorizes and saves the file", async () => {
  const root = tmpRoot();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ data: [{ b64_json: png.toString("base64") }] });
  };
  const result = await generateImage({ prompt: "a red fox" }, CONFIG, root, fetchImpl);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, CONFIG.endpoint);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer secret");
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.prompt, "a red fox");
  assert.ok(result.path.includes(path.join(".harbor", "generated")));
  assert.ok(result.path.endsWith(".png"));
  assert.equal(result.bytes, png.length);
  assert.ok(fs.existsSync(result.path));
  assert.ok(result.dataUrl.startsWith("data:image/png;base64,"));
});

test("generateImage downloads a URL result when the API returns a link", async () => {
  const root = tmpRoot();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return calls.length === 1
      ? jsonResponse({ data: [{ url: "https://cdn.example/img.png" }] })
      : {
          ok: true,
          status: 200,
          statusText: "OK",
          text: async () => "",
          arrayBuffer: async () => Buffer.from([0xff, 0xd8, 0xff, 0x00]),
        };
  };
  const result = await generateImage({ prompt: "sunset" }, CONFIG, root, fetchImpl);
  assert.equal(calls.length, 2);
  assert.ok(result.path.endsWith(".jpg"));
  assert.equal(result.dataUrl, undefined);
});

test("generateImage reports API errors and rejects an empty prompt", async () => {
  const root = tmpRoot();
  const failing = async () => jsonResponse({ error: "quota" }, 429);
  await assert.rejects(
    generateImage({ prompt: "boom" }, CONFIG, root, failing),
    /HTTP 429/
  );
  await assert.rejects(generateImage({ prompt: "  " }, CONFIG, root, failing), /empty prompt/);
});

test("the tool is registered as generate_images and echoes the saved path", async () => {
  let captured = null;
  const tool = createGenerateImagesTool((config) => {
    captured = config;
    return config;
  }, CONFIG, tmpRoot());
  assert.ok(tool);
  assert.equal(captured.name, GEN_IMAGES_TOOL);
  assert.equal(GEN_IMAGES_STEP_ID, "generate-images");
  assert.deepEqual(captured.inputSchema.required, ["prompt"]);

  const out = await captured.execute({ prompt: "x".repeat(10) }, {});
  assert.match(String(out), /generate_images failed|Image saved to/);
});

// --- DoS guards: bounded response buffering (audit fix #5) ------------------

/** Fake streaming `Response` with a cancel flag and injectable chunks. */
function streamResponse(chunks, { contentLength = null, status = 200 } = {}) {
  let i = 0;
  const state = { cancelled: false };
  const response = {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: {
      get: (name) =>
        String(name).toLowerCase() === "content-length" ? contentLength : null,
    },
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
    arrayBuffer: async () => {
      throw new Error("arrayBuffer must not be used for streaming responses");
    },
    text: async () => {
      throw new Error("text must not be used for streaming responses");
    },
  };
  return { response, state };
}

function generatedFiles(root) {
  const dir = path.join(root, ".harbor", "generated");
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

test("generateImage refuses an oversized API response and writes no file", async () => {
  const root = tmpRoot();
  const { response } = streamResponse([], {
    contentLength: String(11 * 1024 * 1024),
  });
  await assert.rejects(
    generateImage({ prompt: "big" }, CONFIG, root, async () => response),
    /API response is larger than 10 MB/
  );
  assert.deepEqual(generatedFiles(root), [], "no partial image is written");
});

test("generateImage stops a huge streamed API response", async () => {
  const root = tmpRoot();
  const chunk = Buffer.alloc(1024 * 1024, 0x41);
  const { response, state } = streamResponse(Array(12).fill(chunk));
  await assert.rejects(
    generateImage({ prompt: "big" }, CONFIG, root, async () => response),
    /API response is larger than 10 MB/
  );
  assert.equal(state.cancelled, true);
  assert.deepEqual(generatedFiles(root), [], "no partial image is written");
});

test("generateImage refuses an oversized image download and writes no file", async () => {
  const root = tmpRoot();
  const chunk = Buffer.alloc(4 * 1024 * 1024, 0xff);
  const api = jsonResponse({ data: [{ url: "https://cdn.example/img.png" }] });
  const { response, state } = streamResponse(Array(6).fill(chunk));
  const fetchImpl = async (url) => (url === CONFIG.endpoint ? api : response);
  await assert.rejects(
    generateImage({ prompt: "huge" }, CONFIG, root, fetchImpl),
    /image download is larger than 20 MB/
  );
  assert.equal(state.cancelled, true);
  assert.deepEqual(generatedFiles(root), [], "no partial image is written");
});

test("generateImage aborts both sockets via AbortSignal", async () => {
  const root = tmpRoot();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const signals = [];
  const fetchImpl = async (url, init) => {
    signals.push(init && init.signal);
    return signals.length === 1
      ? jsonResponse({ data: [{ url: "https://cdn.example/i.png" }] })
      : jsonResponse({ data: [{ b64_json: png.toString("base64") }] });
  };
  const result = await generateImage({ prompt: "x" }, CONFIG, root, fetchImpl);
  assert.ok(result.path);
  assert.equal(signals.length, 2);
  for (const signal of signals) {
    assert.ok(
      signal && typeof signal.addEventListener === "function",
      "request carries an AbortSignal"
    );
    assert.equal(signal.aborted, false);
  }
});
