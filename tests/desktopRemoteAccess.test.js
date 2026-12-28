"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const { startDesktopWebServer } = require("../out/desktopHost/server");
const remote = require("../out/desktopHost/remoteAccess");

function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `harbor-remote-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fakeRuntime() {
  const dir = tempDir("runtime");
  fs.writeFileSync(
    path.join(dir, "harborSidecar.js"),
    `let buf = "";
process.stdin.on("data", (chunk) => {
  buf += chunk.toString("utf8");
  let idx;
  while ((idx = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const req = JSON.parse(line);
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", method: "hostToWebview", params: { type: "echo", id: req.id } }) + "\\n");
  }
});
`,
  );
  return dir;
}

function fakeStatic() {
  const dir = tempDir("static");
  fs.writeFileSync(
    path.join(dir, "index.html"),
    '<!doctype html><html><head><script defer src="desktop.js"></script></head><body>desktop</body></html>',
  );
  fs.writeFileSync(path.join(dir, "desktop.js"), "console.log('desktop');");
  return dir;
}

async function startServer(extra = {}) {
  const dataDir = extra.dataDir || tempDir("data");
  const server = await startDesktopWebServer({
    staticDir: fakeStatic(),
    runtimeDir: fakeRuntime(),
    dataDir,
    ...extra,
  });
  const url = new URL(server.url);
  const localToken = url.searchParams.get("token");
  const localCookie = `harbor_desktop_token=${localToken}`;
  const rpc = async (cmd, body = {}, headers = { cookie: localCookie }) => {
    const response = await fetch(`${url.origin}/rpc/${cmd}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return response.json();
  };
  return { server, dataDir, url, localToken, localCookie, rpc };
}

function postPair(origin, body, options = {}) {
  const isJson = options.json !== false;
  const headers = isJson
    ? { "content-type": "application/json", accept: "application/json" }
    : { "content-type": "application/x-www-form-urlencoded" };
  return fetch(`${origin}/pair`, {
    method: "POST",
    headers: { ...headers, ...(options.headers || {}) },
    body: isJson ? JSON.stringify(body) : new URLSearchParams(body).toString(),
    redirect: "manual",
  });
}

test("remoteAccess: код сопряжения — формат, нормализация и алфавит", () => {
  const code = remote.generatePairCode();
  assert.equal(code.length, remote.PAIR_CODE_LENGTH);
  assert.match(code, /^[A-Z2-9]+$/);
  assert.doesNotMatch(code, /[OI01]/);
  assert.equal(remote.normalizePairCode(`${code.slice(0, 4)}-${code.slice(4)}`), code);
  assert.equal(remote.normalizePairCode(" abcd efgh "), "ABCDEFGH");
  assert.equal(remote.formatPairCode("abcdefgh"), "ABCD-EFGH");
});

test("remoteAccess: DeviceStore хранит только хеш токена и уважает простой", () => {
  const dir = tempDir("devices");
  const file = path.join(dir, "remote-devices.json");
  let now = 1_000_000;
  const store = new remote.DeviceStore(file, {
    idleTtlMs: 60_000,
    touchIntervalMs: 0,
    now: () => now,
  });
  const { device, token } = store.create("iPhone", "192.168.1.7");
  assert.equal(device.name, "iPhone");
  assert.ok(token.length >= 32);
  const raw = fs.readFileSync(file, "utf8");
  assert.ok(!raw.includes(token), "токен не должен лежать на диске в открытом виде");
  const parsed = JSON.parse(raw);
  assert.notEqual(parsed.devices[0].tokenHash, token);

  const found = store.findByToken(token);
  assert.equal(found && found.id, device.id);
  assert.equal(found && found.ip, "192.168.1.7");
  assert.equal(store.findByToken("wrong-token"), null);
  assert.equal(store.list().length, 1);

  // после простоя дольше TTL устройство исчезает и токен перестаёт работать
  now += 61_000;
  assert.equal(store.findByToken(token), null);
  assert.equal(store.list().length, 0);

  const second = store.create("Pixel");
  assert.equal(store.revoke(second.device.id), true);
  assert.equal(store.revoke(second.device.id), false);
  assert.equal(store.findByToken(second.token), null);
});

test("remoteAccess: ограничитель попыток блокирует после серии ошибок", () => {
  let now = 1000;
  const limiter = new remote.AttemptLimiter(3, 10_000, 5000, () => now);
  const key = "192.168.1.7";
  assert.equal(limiter.blockedUntil(key), null);
  limiter.fail(key);
  limiter.fail(key);
  assert.equal(limiter.blockedUntil(key), null);
  limiter.fail(key);
  const blocked = limiter.blockedUntil(key);
  assert.equal(blocked, now + 5000);
  now += 5001;
  assert.equal(limiter.blockedUntil(key), null);

  limiter.fail(key);
  limiter.reset(key);
  limiter.fail(key);
  limiter.fail(key);
  assert.equal(limiter.blockedUntil(key), null);
});

test("remoteAccess: проверка Host и Origin (DNS rebinding / CSRF)", () => {
  const opts = { allowedHosts: ["tunnel.example", "*.harbor.test"], serverHostname: "my-mac" };
  assert.equal(remote.isAllowedRequestHost("localhost:47800", opts), true);
  assert.equal(remote.isAllowedRequestHost("127.0.0.1:47800", opts), true);
  assert.equal(remote.isAllowedRequestHost("[::1]:47800", opts), true);
  assert.equal(remote.isAllowedRequestHost("192.168.1.5:47800", opts), true);
  assert.equal(remote.isAllowedRequestHost("my-mac.local", opts), true);
  assert.equal(remote.isAllowedRequestHost("tunnel.example", opts), true);
  assert.equal(remote.isAllowedRequestHost("a.harbor.test", opts), true);
  assert.equal(remote.isAllowedRequestHost("evil.example:47800", opts), false);
  assert.equal(remote.isAllowedRequestHost("harbor.test", opts), false);
  assert.equal(remote.isAllowedRequestHost("", opts), false);

  assert.equal(remote.isAllowedOrigin(undefined, "127.0.0.1:47800"), true);
  assert.equal(remote.isAllowedOrigin("http://127.0.0.1:47800", "127.0.0.1:47800"), true);
  assert.equal(remote.isAllowedOrigin("https://evil.example", "127.0.0.1:47800"), false);
  assert.equal(remote.isAllowedOrigin("null", "127.0.0.1:47800"), false);
  // туннель/прокси: Host переписан на localhost, а браузер — на имени туннеля
  assert.equal(
    remote.isAllowedOrigin("https://tunnel.example", "127.0.0.1:47800", opts),
    true,
  );
  assert.equal(
    remote.isAllowedOrigin("https://a.harbor.test", "localhost:47800", opts),
    true,
  );
  // IPv6 (URL.hostname отдаёт скобки, Host — тоже)
  assert.equal(
    remote.isAllowedOrigin("http://[::1]:47800", "[::1]:47800", opts),
    true,
  );
  // Origin с произвольным доменом по-прежнему отклоняется
  assert.equal(
    remote.isAllowedOrigin("https://evil.example", "tunnel.example", opts),
    false,
  );
});

test("remoteAccess: отбор LAN-адресов (VPN/виртуальные и link-local — в конце/скрыты)", () => {
  const selected = remote.selectLanAddresses({
    utun3: [{ address: "198.18.0.1", family: "IPv4", internal: false }],
    en0: [
      { address: "fe80::1234", family: "IPv6", internal: false },
      { address: "192.168.0.135", family: "IPv4", internal: false },
    ],
    bridge100: [{ address: "10.126.36.74", family: "IPv4", internal: false }],
    en1: [{ address: "169.254.10.20", family: "IPv4", internal: false }],
    lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
    wlan0: [{ address: "192.168.1.20", family: "IPv4", internal: false }],
  });
  assert.equal(selected[0], "192.168.0.135");
  assert.ok(selected.includes("192.168.1.20"));
  assert.ok(selected.indexOf("192.168.0.135") < selected.indexOf("10.126.36.74"));
  assert.ok(selected.indexOf("10.126.36.74") < selected.indexOf("198.18.0.1"));
  assert.ok(!selected.includes("169.254.10.20"));
  assert.ok(!selected.includes("127.0.0.1"));
});

test("remoteAccess: локальные адреса и ссылки сопряжения", () => {
  const urls = remote.remotePairUrls({
    scheme: "http",
    port: 47800,
    host: "0.0.0.0",
    addresses: ["192.168.1.5", "10.0.0.2"],
  });
  assert.deepEqual(urls, [
    "http://192.168.1.5:47800/pair",
    "http://10.0.0.2:47800/pair",
  ]);
  assert.deepEqual(
    remote.remotePairUrls({ scheme: "https", port: 8443, host: "192.168.1.5" }),
    ["https://192.168.1.5:8443/pair"],
  );
  assert.deepEqual(remote.remotePairUrls({ scheme: "http", port: 47800, host: "127.0.0.1" }), []);
  assert.equal(remote.isLoopbackAddress("127.0.0.1"), true);
  assert.equal(remote.isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.equal(remote.isLoopbackAddress("::1"), true);
  assert.equal(remote.isLoopbackAddress("192.168.1.5"), false);
  assert.equal(remote.isLoopbackAddress(""), false);
});

test("web server: сопряжение по коду, cookie устройства, список и отзыв", async () => {
  const { server, dataDir, url, rpc } = await startServer();
  try {
    const origin = url.origin;
    const created = await rpc("remote_pair_create");
    assert.equal(created.ok, true);
    assert.match(created.result.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(created.result.loopbackOnly, true);
    assert.deepEqual(created.result.pairUrls, []);

    // страница сопряжения доступна без токена
    const page = await fetch(`${origin}/pair`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /name="code"/);
    const prefilled = await fetch(`${origin}/pair?code=${encodeURIComponent(created.result.code)}&name=iPhone`);
    const prefilledHtml = await prefilled.text();
    assert.match(prefilledHtml, /value="iPhone"/);
    assert.doesNotMatch(prefilledHtml, /form\.submit\(\)/);

    // QR-ссылка (auto=1): страница сама отправляет форму без нажатия кнопки
    const autoPage = await fetch(
      `${origin}/pair?code=${encodeURIComponent(created.result.code)}&name=iPhone&auto=1`,
    );
    const autoHtml = await autoPage.text();
    assert.match(autoHtml, /id="pairForm"/);
    assert.match(autoHtml, /form\.submit\(\)/);

    // неверный код отклоняется
    const wrong = await postPair(origin, { code: "AAAA-AAAA", name: "iPhone" }, { json: false });
    assert.equal(wrong.status, 401);

    // верный код — 303 и HttpOnly cookie устройства (HTML-форма с телефона)
    const ok = await postPair(origin, { code: created.result.code, name: "iPhone" }, { json: false });
    assert.equal(ok.status, 303);
    const setCookie = ok.headers.get("set-cookie") || "";
    assert.match(setCookie, /^harbor_device_token=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const deviceCookie = setCookie.split(";")[0];

    // одноразовость кода
    const reused = await postPair(origin, { code: created.result.code }, { json: false });
    assert.equal(reused.status, 401);

    // устройство работает: статика и RPC
    const index = await fetch(`${origin}/`, { headers: { cookie: deviceCookie } });
    assert.equal(index.status, 200);
    assert.match(index.headers.get("set-cookie") || "", /^harbor_device_token=.*Max-Age=/);
    const projects = await rpc("get_projects", {}, { cookie: deviceCookie });
    assert.equal(projects.ok, true);

    const devices = await rpc("remote_devices_list");
    assert.equal(devices.ok, true);
    assert.equal(devices.result.length, 1);
    assert.equal(devices.result[0].name, "iPhone");
    assert.equal(devices.result[0].current, false);

    const fromDevice = await rpc("remote_devices_list", {}, { cookie: deviceCookie });
    assert.equal(fromDevice.result[0].current, true);

    // хеш в файле, не токен
    const stored = fs.readFileSync(path.join(dataDir, "remote-devices.json"), "utf8");
    assert.ok(!stored.includes(deviceCookie.split("=")[1]));

    // отзыв отключает устройство
    const revoked = await rpc("remote_device_revoke", { id: devices.result[0].id });
    assert.equal(revoked.ok, true);
    const afterRevoke = await fetch(`${origin}/rpc/get_projects`, {
      method: "POST",
      headers: { cookie: deviceCookie, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(afterRevoke.status, 403);
    assert.equal((await rpc("remote_device_revoke", { id: devices.result[0].id })).ok, false);
  } finally {
    await server.close();
  }
});

test("web server: сопряжение через JSON и Bearer-токен", async () => {
  const { server, url, rpc } = await startServer();
  try {
    const origin = url.origin;
    const created = await rpc("remote_pair_create");
    const code = created.result.code.replace("-", "");
    // без имени — определяется по User-Agent (iPhone)
    const res = await postPair(origin, { code }, { headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.device.name, "iPhone");
    const token = (res.headers.get("set-cookie") || "").split(";")[0].split("=")[1];
    assert.ok(token.length >= 32);
    const decoded = decodeURIComponent(token);
    const rpcBearer = await fetch(`${origin}/rpc/get_projects`, {
      method: "POST",
      headers: { authorization: `Bearer ${decoded}`, "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(rpcBearer.status, 200);
    assert.equal((await rpcBearer.json()).ok, true);
  } finally {
    await server.close();
  }
});

test("web server: код истекает, а подбор ограничивается по частоте", async () => {
  const { server, url, rpc } = await startServer({ pairCodeTtlMs: 40 });
  try {
    const origin = url.origin;
    const created = await rpc("remote_pair_create");
    await new Promise((resolve) => setTimeout(resolve, 80));
    const expired = await postPair(origin, { code: created.result.code });
    assert.equal(expired.status, 401);
    assert.match((await expired.json()).error, /истёк/);

    // перебор: после PAIR_MAX_FAILURES неудач (истёкший код уже одна) — 429 даже на правильный код
    for (let i = 0; i < remote.PAIR_MAX_FAILURES - 1; i++) {
      const bad = await postPair(origin, { code: "ZZZZ-ZZZZ" });
      assert.equal(bad.status, 401);
    }
    const fresh = await rpc("remote_pair_create");
    const blocked = await postPair(origin, { code: fresh.result.code });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  } finally {
    await server.close();
  }
});

test("web server: Android-браузер с Origin: null может пройти /pair", async () => {
  const { server, url, rpc } = await startServer();
  try {
    const origin = url.origin;
    const created = await rpc("remote_pair_create");
    const res = await postPair(
      origin,
      { code: created.result.code, name: "Android Phone" },
      { headers: { origin: "null" } },
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.device.name, "Android Phone");

    // чужой Origin всё ещё отклоняется
    const second = await rpc("remote_pair_create");
    const evil = await postPair(
      origin,
      { code: second.result.code },
      { headers: { origin: "https://evil.example" } },
    );
    assert.equal(evil.status, 403);
  } finally {
    await server.close();
  }
});

test("web server: чужой Host и cross-origin POST отклоняются", async () => {
  const { server, url, localCookie } = await startServer();
  try {
    const port = url.port;
    const rawGet = (headers) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { host: "127.0.0.1", port, path: "/", method: "GET", headers },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
          },
        );
        req.on("error", reject);
        req.end();
      });

    assert.equal(await rawGet({ host: "evil.example", cookie: localCookie }), 403);
    assert.equal(await rawGet({ host: `127.0.0.1:${port}`, cookie: localCookie }), 200);

    const crossOrigin = await fetch(`${url.origin}/rpc/get_projects`, {
      method: "POST",
      headers: {
        cookie: localCookie,
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(crossOrigin.status, 403);
    const sameOrigin = await fetch(`${url.origin}/rpc/get_projects`, {
      method: "POST",
      headers: {
        cookie: localCookie,
        origin: url.origin,
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(sameOrigin.status, 200);
  } finally {
    await server.close();
  }
});

test("web server: POST /pair через туннель (Host переписан прокси) проходит Origin-проверку", async () => {
  const { server, url } = await startServer({ allowedHosts: ["tunnel.example"] });
  try {
    const port = Number(url.port);
    const rawPair = (headers) =>
      new Promise((resolve, reject) => {
        const body = new URLSearchParams({ code: "AAAA-AAAA", name: "iPhone" }).toString();
        const req = http.request(
          {
            host: "127.0.0.1",
            port,
            path: "/pair",
            method: "POST",
            headers: {
              "content-type": "application/x-www-form-urlencoded",
              "content-length": Buffer.byteLength(body),
              ...headers,
            },
          },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
          },
        );
        req.on("error", reject);
        req.end(body);
      });

    // браузер на https://tunnel.example, прокси присылает Host: 127.0.0.1:port
    const viaTunnel = await rawPair({
      host: `127.0.0.1:${port}`,
      origin: "https://tunnel.example",
    });
    assert.equal(viaTunnel, 401, "неверный код — 401, а не 403 cross-origin");

    const viaEvil = await rawPair({
      host: `127.0.0.1:${port}`,
      origin: "https://evil.example",
    });
    assert.equal(viaEvil, 403);
  } finally {
    await server.close();
  }
});

test("web server: привязка к сети (0.0.0.0) отдаёт ссылки сопряжения", async () => {
  const { server, url, rpc } = await startServer({ host: "0.0.0.0" });
  try {
    assert.equal(server.host, "0.0.0.0");
    assert.match(url.hostname, /^127\.0\.0\.1$/);
    const info = await rpc("remote_info");
    assert.equal(info.ok, true);
    assert.equal(info.result.loopbackOnly, false);
    assert.equal(info.result.host, "0.0.0.0");
    const created = await rpc("remote_pair_create");
    assert.equal(created.result.loopbackOnly, false);
    assert.ok(Array.isArray(created.result.pairUrls));
    for (const pairUrl of created.result.pairUrls) {
      assert.match(pairUrl, /^http:\/\/.+:\d+\/pair$/);
    }
    if (Array.isArray(server.pairUrls)) {
      assert.deepEqual(created.result.pairUrls, server.pairUrls);
    }
  } finally {
    await server.close();
  }
});
