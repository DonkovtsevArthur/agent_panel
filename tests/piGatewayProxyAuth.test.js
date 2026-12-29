// Auth / routing / body-cap regression tests for the loopback provider proxy
// (audit fix: the listener used to forward ANY path to the provider with the
// user's key, for any local process that found the port). The proxy must:
//   - reject everything that does not address /<secret>/<allowlisted api path>
//     with one generic 404, never reaching the upstream;
//   - forward /chat/completions under the secret with the injected key;
//   - cap the request body at 32 MiB (413, no unbounded buffering).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const { startProviderProxy } = require("../out/runtime/piGatewayProxy.js");

// Local self-signed fixture (same one tests/piGatewayProxy.test.js uses):
// the target is a loopback HTTPS server, so no network access is needed.
const KEY = fs.readFileSync(path.join(__dirname, "fixtures/localhost-test-key.pem"));
const CERT_PATH = path.join(__dirname, "fixtures/localhost-test-cert.pem");
const CERT = fs.readFileSync(CERT_PATH, "utf8");
const BODY = JSON.stringify({ model: "test-model", messages: [] });
const MAX_BODY_BYTES = 32 * 1024 * 1024;

/** Local HTTPS target; the handler sees every forwarded request. */
async function withTarget(handler, run) {
  const sockets = [];
  const hits = [];
  const server = https.createServer({ key: KEY, cert: CERT }, (req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      hits.push({ url: req.url, authorization: req.headers.authorization });
      handler(req, res, Buffer.concat(chunks).toString("utf8"));
    });
  });
  server.on("connection", (socket) => sockets.push(socket));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run({
      baseUrl: `https://localhost:${server.address().port}/v1`,
      hits,
    });
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Proxy against `targetBase` issuing a fresh key on every `getKey` call. */
async function startProxy(targetBase) {
  return startProviderProxy({
    targetBase,
    getKey: (force) => Promise.resolve(force ? "key-rotated" : "key-1"),
    caBundlePath: CERT_PATH,
    // TLS validation itself is machine-dependent (pinned CA, NODE_EXTRA_CA_CERTS,
    // fixture expiry), so it is disabled here on purpose — like in
    // tests/piGatewayProxy.test.js.
    rejectUnauthorized: false,
    log: () => {},
  });
}

/** `proxy.close()` with a deadline: a hanging teardown must fail, not stall. */
function closeProxy(proxy) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("proxy.close() timed out after 5s")), 5000);
    proxy.close().then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * One-shot request to an explicit path (secret or not). `connection: close`
 * plus a non-keep-alive agent close the socket with the response.
 */
function request(port, requestPath, { method = "POST", body = BODY, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(body, "utf8");
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: requestPath,
        method,
        headers: {
          "content-type": "application/json",
          "content-length": payload.length,
          connection: "close",
          ...headers,
        },
        agent: new http.Agent({ keepAlive: false }),
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode || 0,
            body: Buffer.concat(chunks).toString("utf8"),
          })
        );
      }
    );
    req.on("error", reject);
    req.end(payload);
  });
}

/** The secret path segment from the returned baseUrl (`/<secret>`). */
function secretOf(proxy) {
  return new URL(proxy.baseUrl).pathname;
}

function proxyPort(proxy) {
  return new URL(proxy.baseUrl).port;
}

test("requests without the secret get one generic 404 and never reach the upstream", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      try {
        const responses = [];
        responses.push(await request(proxyPort(proxy), "/chat/completions"));
        responses.push(await request(proxyPort(proxy), "/", { method: "GET", body: "" }));
        responses.push(await request(proxyPort(proxy), "/models", { method: "GET", body: "" }));
        for (const response of responses) {
          assert.equal(response.status, 404);
          // Generic body: no service name, no path hints, nothing that lets a
          // port-scanner tell a wrong secret from a wrong path.
          assert.equal(response.body, "Not Found");
        }
        assert.deepEqual(
          responses.map((r) => r.body),
          ["Not Found", "Not Found", "Not Found"]
        );
        assert.equal(target.hits.length, 0, "upstream must not be called for unauthenticated requests");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("a wrong secret (and a near-miss one) is rejected exactly like an unknown path", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      try {
        const secret = secretOf(proxy).slice(1);
        const wrongSecret = (secret[0] === "0" ? "1" : "0") + secret.slice(1);
        const paths = [
          `/${wrongSecret}/chat/completions`,
          // Longer segment that merely starts with the secret must not match.
          `/${secret}x/chat/completions`,
          // The bare secret without an API path is not routable either.
          `/${secret}`,
          `/${secret}/`,
        ];
        const responses = [];
        for (const requestPath of paths) {
          responses.push(await request(proxyPort(proxy), requestPath));
        }
        for (const response of responses) {
          assert.equal(response.status, 404);
          assert.equal(response.body, "Not Found");
        }
        assert.equal(target.hits.length, 0, "upstream must not be called for bad secrets");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("only allowlisted chat API paths pass under the secret; everything else is 404", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      try {
        const secret = secretOf(proxy);
        const paths = [
          `${secret}/admin/config`,
          `${secret}/v1/models`,
          `${secret}/secrets`,
          `${secret}/../chat/completions`,
          `${secret}//secrets`,
        ];
        for (const requestPath of paths) {
          const response = await request(proxyPort(proxy), requestPath);
          assert.equal(response.status, 404, `${requestPath} must be rejected`);
          assert.equal(response.body, "Not Found");
        }
        assert.equal(target.hits.length, 0, "upstream must not be called for off-allowlist paths");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("/chat/completions under the secret forwards with the injected key (slash/query normalization)", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      try {
        const secret = secretOf(proxy);
        const plain = await request(proxyPort(proxy), `${secret}/chat/completions`);
        // A naive `baseUrl + "/" + path` join produces a double slash — it
        // must route like the single-slash form and keep the query string.
        const slashed = await request(proxyPort(proxy), `${secret}//chat/completions?foo=bar`);
        assert.equal(plain.status, 200);
        assert.equal(slashed.status, 200);
        assert.equal(target.hits.length, 2);
        assert.equal(target.hits[0].url, "/v1/chat/completions");
        assert.equal(target.hits[1].url, "/v1/chat/completions?foo=bar");
        assert.equal(target.hits[0].authorization, "Bearer key-1");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

/**
 * Chunked streaming upload (no content-length): 1 MiB chunks per event-loop
 * turn until the proxy answers. `writtenAtResponse` is how much the client
 * managed to send before the 413 arrived — the cap is 32 MiB, so the server
 * answers around there and never accumulates (let alone buffers) the planned
 * total.
 */
function streamUntilResponse(port, requestPath, totalBytes) {
  return new Promise((resolve, reject) => {
    const chunk = Buffer.alloc(1024 * 1024, 0x61);
    let written = 0;
    let responded = false;
    let settled = false;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: requestPath,
        method: "POST",
        headers: { "content-type": "application/json", connection: "close" },
        agent: new http.Agent({ keepAlive: false }),
      },
      (response) => {
        responded = true;
        const writtenAtResponse = written;
        const chunks = [];
        response.on("data", (data) => chunks.push(data));
        response.on("end", () => {
          settled = true;
          resolve({
            status: response.statusCode || 0,
            body: Buffer.concat(chunks).toString("utf8"),
            writtenAtResponse,
            writtenTotal: written,
          });
          req.destroy();
        });
      }
    );
    // Errors after the response are expected: the test stops writing mid-upload.
    req.on("error", (error) => {
      if (!settled && !responded) {
        settled = true;
        reject(error);
      }
    });
    const pump = () => {
      if (responded) return;
      if (written >= totalBytes) {
        req.end();
        return;
      }
      written += chunk.length;
      if (req.write(chunk)) setImmediate(pump);
      else req.once("drain", pump);
    };
    pump();
    setTimeout(() => {
      if (!settled) {
        settled = true;
        req.destroy();
        reject(new Error(`no response after ${written} of ${totalBytes} bytes`));
      }
    }, 20_000).unref();
  });
}

test("an oversized body gets 413 near the cap instead of being buffered, and the upstream is never called", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      try {
        const secret = secretOf(proxy);
        const planned = 8 * MAX_BODY_BYTES;
        const response = await streamUntilResponse(
          proxyPort(proxy),
          `${secret}/chat/completions`,
          planned
        );
        assert.equal(response.status, 413);
        assert.equal(response.body, "Payload Too Large");
        // The 413 arrived while the client had sent only around the 32 MiB cap
        // (plus in-flight slack), i.e. the server stopped accumulating at the
        // cap instead of buffering the whole upload.
        assert.ok(
          response.writtenAtResponse <= 3 * MAX_BODY_BYTES,
          `expected the cutoff near the 32 MiB cap, but the response came after ${response.writtenAtResponse} bytes`
        );
        assert.ok(
          response.writtenTotal < planned,
          "the client must not have needed to send the whole planned body"
        );
        assert.equal(target.hits.length, 0, "an oversized body must never be forwarded");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("a declared oversized content-length is rejected without reading the body", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      const secret = secretOf(proxy);
      try {
        // Declare 256 MiB but only dribble 1 KiB: the proxy must answer on the
        // header alone without waiting for (or buffering) the body.
        const response = await new Promise((resolve, reject) => {
          const req = http.request(
            {
              hostname: "127.0.0.1",
              port: proxyPort(proxy),
              path: `${secret}/chat/completions`,
              method: "POST",
              headers: {
                "content-type": "application/json",
                "content-length": 256 * 1024 * 1024,
                connection: "close",
              },
              agent: new http.Agent({ keepAlive: false }),
            },
            (res) => {
              const chunks = [];
              res.on("data", (chunk) => chunks.push(chunk));
              res.on("end", () => {
                resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString("utf8") });
                req.destroy();
              });
            }
          );
          req.on("error", reject);
          req.write(Buffer.alloc(1024, 0x61));
        });
        assert.equal(response.status, 413);
        assert.equal(response.body, "Payload Too Large");
        assert.equal(target.hits.length, 0);
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("the proxy keeps serving valid requests after refusals", async () => {
  await withTarget(
    (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const proxy = await startProxy(target.baseUrl);
      try {
        const secret = secretOf(proxy);
        assert.equal((await request(proxyPort(proxy), "/chat/completions")).status, 404);
        assert.equal((await request(proxyPort(proxy), `${secret}/admin`)).status, 404);
        assert.equal((await request(proxyPort(proxy), `${secret}/chat/completions`)).status, 200);
        assert.equal((await request(proxyPort(proxy), "/nope")).status, 404);
        assert.equal((await request(proxyPort(proxy), `${secret}/chat/completions`)).status, 200);
        assert.equal(target.hits.length, 2, "only the two valid requests reach the upstream");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("chatSessions facade is vscode-free at its own edges (workspaceRoot helper covers the cwd)", async () => {
  // The shared workspace-cwd resolution lives in src/workspaceRoot.ts and must
  // load (and fall back to process.cwd()) without any `vscode` module around —
  // this is what src/runtime/chatSessions.ts now delegates to.
  const { resolveWorkspaceRoot } = require("../out/workspaceRoot.js");
  assert.equal(resolveWorkspaceRoot(), process.cwd());

  // The facade itself must not import `vscode` or ../config statically any more
  // (config pulls `vscode` at module level; the facade lazy-requires it).
  const facade = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/chatSessions.ts"),
    "utf8"
  );
  assert.doesNotMatch(facade, /import \* as vscode from "vscode"/);
  assert.doesNotMatch(facade, /from "\.\.\/config"/);
  assert.match(facade, /resolveWorkspaceRoot\(\)/);
});
