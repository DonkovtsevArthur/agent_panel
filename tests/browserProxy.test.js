// Локальный прокси-аннотатор для вкладки «Браузер» Desktop:
// внедрение скрипта, снятие запрещающих встраивание заголовков, проксирование
// обычных запросов и WebSocket-upgrade (HMR дев-серверов).
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");

const {
  ensureBrowserProxy,
  stopBrowserProxies,
  browserProxySupported,
  browserProxyInternals,
} = require("../out/browserProxy.js");
const { BROWSER_ANNOTATOR_SCRIPT } = require("../out/annotatorScript.js");

test("скрипт-аннотатор синтаксически корректен", () => {
  assert.equal(typeof BROWSER_ANNOTATOR_SCRIPT, "string");
  assert.ok(BROWSER_ANNOTATOR_SCRIPT.includes("harbor-annotator-host"));
  assert.doesNotThrow(() => new Function(BROWSER_ANNOTATOR_SCRIPT));
});

test("browserProxySupported пропускает только loopback http(s)", () => {
  assert.equal(browserProxySupported("http://localhost:3000/"), true);
  assert.equal(browserProxySupported("http://127.0.0.1:5173/x"), true);
  assert.equal(browserProxySupported("http://[::1]:8080/"), true);
  assert.equal(browserProxySupported("https://example.com/"), false);
  assert.equal(browserProxySupported("file:///tmp/x.html"), false);
  assert.equal(browserProxySupported("not a url"), false);
});

test("injectAnnotator внедряет скрипт и переписывает ссылки на целевой origin", () => {
  const html =
    '<html><head><title>t</title></head><body><a href="http://localhost:3000/a">a</a><img src="/b.png"></body></html>';
  const out = browserProxyInternals.injectAnnotator(
    html,
    "http://localhost:3000",
    "http://127.0.0.1:5555",
  );
  assert.match(out, /<head[^>]*><script src="\/__harbor\/annotator\.js"><\/script>/);
  assert.ok(out.includes('href="http://127.0.0.1:5555/a"'));
  assert.ok(out.includes('src="/b.png"'));
  const noHead = browserProxyInternals.injectAnnotator("<p>x</p>", "http://localhost:3000", "http://127.0.0.1:5555");
  assert.ok(noHead.startsWith('<script src="/__harbor/annotator.js"></script>'));
});

test("rewriteSetCookie снимает Domain и Secure", () => {
  assert.equal(
    browserProxyInternals.rewriteSetCookie("sid=1; Domain=localhost; Path=/; Secure; HttpOnly"),
    "sid=1; Path=/; HttpOnly",
  );
  assert.deepEqual(
    browserProxyInternals.rewriteSetCookie(["a=1; Domain=x; Secure", "b=2; Path=/"]),
    ["a=1", "b=2; Path=/"],
  );
});

test("прокси отдаёт HTML с аннотатором и проксирует запросы/WS", async () => {
  const target = http.createServer((req, res) => {
    if (req.url === "/api") {
      res.writeHead(200, {
        "content-type": "application/json",
        "set-cookie": "sid=1; Domain=localhost; Path=/; Secure",
      });
      res.end(JSON.stringify({ ok: true, host: req.headers.host, cookie: req.headers.cookie }));
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'",
      "x-frame-options": "DENY",
    });
    res.end(
      `<!doctype html><html><head><title>t</title></head><body><a href="http://localhost:${target.address().port}/api">x</a><p id="a">hello</p></body></html>`,
    );
  });
  const targetUpgrades = new Set();
  target.on("upgrade", (req, socket) => {
    targetUpgrades.add(socket);
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
    socket.on("data", (chunk) => socket.write(Buffer.concat([Buffer.from("echo:"), chunk])));
  });
  await new Promise((resolve) => target.listen(0, "127.0.0.1", resolve));
  const targetPort = target.address().port;
  const pageUrl = `http://localhost:${targetPort}/`;

  try {
    const info = await ensureBrowserProxy(pageUrl);
    assert.equal(info.targetOrigin, `http://localhost:${targetPort}`);
    assert.match(info.origin, /^http:\/\/127\.0\.0\.1:\d+$/);

    // Повторный запрос для того же origin переиспользует прокси.
    const again = await ensureBrowserProxy(`http://localhost:${targetPort}/other`);
    assert.equal(again.origin, info.origin);

    const page = await fetch(`${info.origin}/`);
    const html = await page.text();
    assert.equal(page.headers.get("content-security-policy"), null);
    assert.equal(page.headers.get("x-frame-options"), null);
    assert.ok(html.includes('<script src="/__harbor/annotator.js"></script>'));
    assert.ok(html.includes(`href="${info.origin}/api"`));

    const script = await fetch(`${info.origin}/__harbor/annotator.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type"), /javascript/);
    const source = await script.text();
    assert.ok(source.includes("harbor-annotator"));

    const api = await fetch(`${info.origin}/api`, { headers: { cookie: "sid=1" } });
    assert.equal(api.headers.get("set-cookie"), "sid=1; Path=/");
    const body = await api.json();
    assert.equal(body.ok, true);
    assert.equal(body.host, `localhost:${targetPort}`);
    assert.equal(body.cookie, "sid=1");

    const wsPort = Number(new URL(info.origin).port);
    await new Promise((resolve, reject) => {
      const socket = net.connect(wsPort, "127.0.0.1", () => {
        socket.write(
          `GET /hmr HTTP/1.1\r\nHost: 127.0.0.1:${wsPort}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nOrigin: ${info.origin}\r\n\r\n`,
        );
      });
      let buffer = "";
      let sent = false;
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        if (!sent && buffer.includes("101")) {
          sent = true;
          socket.write("ping");
        }
        if (buffer.includes("echo:ping")) {
          socket.destroy();
          resolve();
        }
      });
      socket.on("error", reject);
      setTimeout(() => reject(new Error(`ws timeout: ${buffer}`)), 2000).unref();
    });
  } finally {
    await stopBrowserProxies();
    for (const socket of targetUpgrades) socket.destroy();
    targetUpgrades.clear();
    target.closeAllConnections?.();
    await new Promise((resolve) => target.close(resolve));
  }
});

test("не-loopback адрес прокси не поднимает", async () => {
  await assert.rejects(() => ensureBrowserProxy("https://example.com/"), /localhost/);
});
