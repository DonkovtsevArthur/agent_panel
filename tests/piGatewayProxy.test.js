const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const { startProviderProxy } = require("../out/runtime/piGatewayProxy.js");

// Local self-signed fixture (same one tests/atlassianAttachments.test.js uses):
// the target is a loopback HTTPS server, so no network access is needed.
const KEY = fs.readFileSync(path.join(__dirname, "fixtures/localhost-test-key.pem"));
const CERT_PATH = path.join(__dirname, "fixtures/localhost-test-cert.pem");
const CERT = fs.readFileSync(CERT_PATH, "utf8");
const BODY = JSON.stringify({ model: "test-model", messages: [] });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Local HTTPS target; counts TCP connections so reuse can be asserted. */
async function withTarget(handler, run) {
  const sockets = [];
  let connections = 0;
  const server = https.createServer({ key: KEY, cert: CERT }, (req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => handler(req, res, Buffer.concat(chunks).toString("utf8")));
  });
  server.on("connection", (socket) => {
    connections += 1;
    sockets.push(socket);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run({
      baseUrl: `https://localhost:${server.address().port}/v1`,
      connections: () => connections,
    });
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
}

/**
 * One-shot loopback POST: a non-keep-alive agent plus an explicit
 * `connection: close` close the loopback socket with the response, so
 * `proxy.close()` never waits on a connection this test holds open.
 */
function post(baseUrl, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(baseUrl);
    const payload = Buffer.from(body, "utf8");
    const request = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        // The proxy URL carries the auth secret as its path; the API path is
        // appended after it (the same join the provider SDKs perform).
        path: `${url.pathname.replace(/\/+$/, "")}/chat/completions`,
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": payload.length,
          connection: "close",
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
    request.on("error", reject);
    request.end(payload);
  });
}

/** Proxy against `targetBase` issuing a fresh key on every `getKey` call. */
async function startProxy(targetBase) {
  const logs = [];
  const forces = [];
  let issued = 0;
  const proxy = await startProviderProxy({
    targetBase,
    getKey: (force) => {
      forces.push(force);
      issued += 1;
      return Promise.resolve(`key-${issued}`);
    },
    caBundlePath: CERT_PATH,
    // These tests isolate transport semantics (reuse / key injection / retry).
    // TLS validation itself is machine-dependent (pinned CA, NODE_EXTRA_CA_CERTS,
    // fixture expiry), so it is disabled here on purpose.
    rejectUnauthorized: false,
    log: (line) => logs.push(line),
  });
  return { proxy, logs, forces };
}

/** `proxy.close()` with a deadline: a hanging teardown must fail, not stall npm test. */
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

test("two sequential requests reuse one upstream connection", async () => {
  const seen = [];
  await withTarget(
    (req, res) => {
      seen.push(req.socket);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: seen.length }));
    },
    async (target) => {
      const { proxy } = await startProxy(target.baseUrl);
      try {
        const first = await post(proxy.baseUrl, BODY);
        // Give the first response time to finish and its socket to return to the pool.
        await sleep(50);
        const second = await post(proxy.baseUrl, BODY);
        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        assert.equal(seen.length, 2);
        assert.equal(target.connections(), 1, "second request must reuse the pooled socket");
        assert.equal(seen[0], seen[1], "both requests must arrive on the same target socket");
        // The base URL now ends with the per-proxy auth secret path segment.
        assert.match(proxy.baseUrl, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}$/);
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("a fresh key is injected into every request", async () => {
  const seenAuth = [];
  await withTarget(
    (req, res) => {
      seenAuth.push(req.headers.authorization);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const { proxy, forces } = await startProxy(target.baseUrl);
      try {
        const first = await post(proxy.baseUrl, BODY);
        const second = await post(proxy.baseUrl, BODY);
        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        assert.deepEqual(seenAuth, ["Bearer key-1", "Bearer key-2"]);
        assert.deepEqual(forces, [false, false], "getKey runs per request, never forced");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("a 401 from the gateway is retried exactly once with a fresh key", async () => {
  const hits = [];
  await withTarget(
    (req, res) => {
      hits.push(req.headers.authorization);
      if (hits.length === 1) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "expired" } }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const { proxy, forces, logs } = await startProxy(target.baseUrl);
      try {
        const response = await post(proxy.baseUrl, BODY);
        assert.equal(response.status, 200);
        assert.equal(JSON.parse(response.body).ok, true);
        assert.equal(hits.length, 2, "401 must trigger exactly one retry");
        assert.deepEqual(hits, ["Bearer key-1", "Bearer key-2"]);
        assert.deepEqual(forces, [false, true], "the retry asks getKey for a rotation");
        assert.ok(logs.some((line) => line.includes("401-retry")), logs.join("\n"));
        assert.ok(
          logs.some((line) =>
            /\[proxy\] POST \/v1\/chat\/completions bytes=\d+ status=200 ttfb=\d+ms total=\d+ms/.test(
              line
            )
          ),
          logs.join("\n")
        );
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("a persistent 401 is surfaced after the single retry", async () => {
  const hits = [];
  await withTarget(
    (req, res) => {
      hits.push(req.headers.authorization);
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "expired" } }));
    },
    async (target) => {
      const { proxy, forces } = await startProxy(target.baseUrl);
      try {
        const response = await post(proxy.baseUrl, BODY);
        assert.equal(response.status, 401);
        assert.equal(hits.length, 2, "exactly two upstream attempts, never a third");
        assert.deepEqual(forces, [false, true]);
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("closing the client stream cancels the upstream response", async () => {
  let upstreamClosed;
  const cancelled = new Promise((resolve) => { upstreamClosed = resolve; });
  await withTarget(
    (_req, res) => {
      res.once("close", () => upstreamClosed(!res.writableEnded));
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: first\n\n");
    },
    async (target) => {
      const { proxy } = await startProxy(target.baseUrl);
      const controller = new AbortController();
      try {
        const response = await fetch(`${proxy.baseUrl}/chat/completions`, {
          method: "POST",
          body: BODY,
          signal: controller.signal,
        });
        const first = await response.body.getReader().read();
        assert.match(Buffer.from(first.value).toString(), /data: first/);
        controller.abort();
        assert.equal(await Promise.race([cancelled, sleep(2000).then(() => false)]), true);
      } finally {
        controller.abort();
        await closeProxy(proxy);
      }
    }
  );
});

test("MiMo chat history gets reasoning_content on assistant tool_calls", async () => {
  const seen = [];
  await withTarget(
    (_req, res, body) => {
      seen.push(JSON.parse(body));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const { proxy } = await startProxy(target.baseUrl);
      try {
        const payload = {
          model: "mimo-v2.6-flash",
          messages: [
            { role: "user", content: "hi" },
            {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c1", type: "function", function: { name: "read", arguments: "{}" } }],
            },
            { role: "tool", tool_call_id: "c1", content: "ok" },
            {
              role: "assistant",
              content: null,
              reasoning_content: "already there",
              tool_calls: [{ id: "c2", type: "function", function: { name: "ls", arguments: "{}" } }],
            },
          ],
        };
        const response = await post(proxy.baseUrl, JSON.stringify(payload));
        assert.equal(response.status, 200);
        assert.equal(seen.length, 1);
        assert.equal(seen[0].messages[1].reasoning_content, "");
        assert.equal(seen[0].messages[3].reasoning_content, "already there");
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("non-MiMo chat history is forwarded byte-for-byte", async () => {
  const seen = [];
  await withTarget(
    (_req, res, body) => {
      seen.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    },
    async (target) => {
      const { proxy } = await startProxy(target.baseUrl);
      try {
        const payload = JSON.stringify({
          model: "deepseek-v4.1-flash",
          messages: [
            {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c1", type: "function", function: { name: "read", arguments: "{}" } }],
            },
          ],
        });
        const response = await post(proxy.baseUrl, payload);
        assert.equal(response.status, 200);
        assert.equal(seen[0], payload);
      } finally {
        await closeProxy(proxy);
      }
    }
  );
});

test("an unreachable upstream fails fast with 502", async () => {
  // Reserve a port, then drop the listener: nothing answers there anymore.
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const deadPort = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));

  const { proxy, logs } = await startProxy(`https://localhost:${deadPort}/v1`);
  try {
    const started = Date.now();
    const response = await post(proxy.baseUrl, BODY);
    const elapsed = Date.now() - started;
    assert.equal(response.status, 502);
    assert.match(response.body, /ECONNREFUSED/);
    assert.ok(elapsed < 5000, `must fail fast, took ${elapsed}ms`);
    assert.ok(logs.some((line) => line.includes("error=")), logs.join("\n"));
  } finally {
    await closeProxy(proxy);
  }
});
