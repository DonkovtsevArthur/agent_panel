import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { AddressInfo } from 'net';
import { test } from 'node:test';
import {
  authMissing,
  cliBinary,
  evictLocation,
  findLaunchTarget,
  pairLink,
  redeem,
  registerLocation,
  serviceStatus,
} from '../launcher';

function tempDir(prefix = 'oc-launch-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeScript(file: string, body: string): string {
  fs.writeFileSync(file, body, { mode: 0o755 });
  return file;
}

test('findLaunchTarget prefers app bundle', () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, 'Fake.app', 'Contents'), { recursive: true });
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(root, 'sub', 'tool.exe'), 'x');
  assert.strictEqual(findLaunchTarget(root), path.join(root, 'Fake.app'));
});

test('findLaunchTarget finds exe at depth', () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a', 'b', 'OpenCode.exe'), 'x');
  assert.strictEqual(findLaunchTarget(root), path.join(root, 'a', 'b', 'OpenCode.exe'));
});

test('findLaunchTarget finds AppImage at depth', () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'opencode-desktop.AppImage'), 'x');
  assert.strictEqual(findLaunchTarget(root), path.join(root, 'dist', 'opencode-desktop.AppImage'));
});

test('findLaunchTarget: пустой каталог → null', () => {
  assert.strictEqual(findLaunchTarget(tempDir()), null);
});

test('cliBinary finds mac cli inside app bundle', () => {
  const root = tempDir();
  const contents = path.join(root, 'Fake.app', 'Contents', 'Resources');
  fs.mkdirSync(contents, { recursive: true });
  const cli = path.join(contents, 'opencode-cli');
  fs.writeFileSync(cli, '#!/bin/sh\n');
  assert.strictEqual(cliBinary(root), cli);
});

test('cliBinary finds extensionless opencode binary at depth (linux layout)', () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, 'usr', 'bin'), { recursive: true });
  const cli = path.join(root, 'usr', 'bin', 'opencode');
  fs.writeFileSync(cli, '#!/bin/sh\n');
  assert.strictEqual(cliBinary(root), cli);
});

test('authMissing: нет файла / пустой файл / есть данные', () => {
  const home = tempDir();
  assert.strictEqual(authMissing(home), true);
  const auth = path.join(home, '.local', 'share', 'opencode');
  fs.mkdirSync(auth, { recursive: true });
  // как в Kotlin: размер <= 2 байт считается пустыми данными
  fs.writeFileSync(path.join(auth, 'auth.json'), '{}');
  assert.strictEqual(authMissing(home), true);
  fs.writeFileSync(path.join(auth, 'auth.json'), '{"provider":"test"}');
  assert.strictEqual(authMissing(home), false);
});

// --- цепочка pairing → redeem → location против фейкового сервера ----------

interface Captured {
  method: string;
  url: string;
  authorization?: string;
}

function startFakeServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ server: http.Server; url: string; captured: Captured[] }> {
  const captured: Captured[] = [];
  const server = http.createServer((req, res) => {
    captured.push({ method: req.method ?? '', url: req.url ?? '', authorization: req.headers.authorization });
    handler(req, res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${addr.port}`, captured });
    });
  });
}

test('registerLocation: GET /api/location?location[directory]=… + Basic opencode:token', async () => {
  const { server, url, captured } = await startFakeServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ directory: '/tmp/proj' }));
  });
  try {
    const dir = path.join(tempDir(), 'my project'); // пробел проверяет кодирование
    const ok = await registerLocation(url, 'tok123', dir);
    assert.strictEqual(ok, true);
    const hit = captured.find((c) => c.url.startsWith('/api/location?'));
    assert.ok(hit, `нет запроса: ${JSON.stringify(captured)}`);
    assert.strictEqual(
      decodeURIComponent(hit.url.replace(/\+/g, '%20')).includes(
        `location[directory]=${dir}`,
      ),
      true,
      `неожиданный query: ${hit.url}`,
    );
    assert.strictEqual(hit.authorization, `Basic ${Buffer.from('opencode:tok123').toString('base64')}`);
  } finally {
    server.close();
  }
});

test('registerLocation: API отверг каталог → false', async () => {
  const { server, url } = await startFakeServer((_req, res) => {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end('{"error":"bad directory"}');
  });
  try {
    assert.strictEqual(await registerLocation(url, 't', tempDir()), false);
  } finally {
    server.close();
  }
});

test('evictLocation: DELETE /api/debug/location → 2xx', async () => {
  const { server, url } = await startFakeServer((_req, res) => {
    res.writeHead(204);
    res.end();
  });
  try {
    assert.strictEqual(await evictLocation(url, 't', tempDir()), true);
  } finally {
    server.close();
  }
});

test('redeem: JSON с token → токен, не-200 → null', async () => {
  const { server, url } = await startFakeServer((req, res) => {
    assert.strictEqual(req.headers.accept, 'application/json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"token":"abc-123"}');
  });
  try {
    assert.strictEqual(await redeem(`${url}/auth/connect/xyz`), 'abc-123');
  } finally {
    server.close();
  }

  const bad = await startFakeServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  try {
    assert.strictEqual(await redeem(`${bad.url}/auth/connect/xyz`), null);
  } finally {
    bad.server.close();
  }
});

test(
  'pairLink: фейковый CLI печатает ссылку и ждёт — чтение обрывается досрочно',
  { skip: process.platform === 'win32' },
  async () => {
    const cli = writeScript(
      path.join(tempDir(), 'opencode-cli'),
      '#!/bin/sh\necho "waiting for browser..."\necho "http://127.0.0.1:49374/auth/connect/AbC_123-x"\nsleep 30\n',
    );
    const started = Date.now();
    const link = await pairLink(cli);
    const elapsed = Date.now() - started;
    assert.strictEqual(link, 'http://127.0.0.1:49374/auth/connect/AbC_123-x');
    assert.ok(elapsed < 8000, `pairLink не оборвал чтение: ${elapsed} мс`);
  },
);

test(
  'serviceStatus: фейковый CLI отвечает URL сервера',
  { skip: process.platform === 'win32' },
  async () => {
    const cli = writeScript(
      path.join(tempDir(), 'opencode-cli'),
      '#!/bin/sh\necho "service running at http://127.0.0.1:28894"\n',
    );
    assert.strictEqual(await serviceStatus(cli), 'http://127.0.0.1:28894');
  },
);

test(
  'serviceStatus: молчащий CLI → null',
  { skip: process.platform === 'win32' },
  async () => {
    const cli = writeScript(path.join(tempDir(), 'opencode-cli'), '#!/bin/sh\nexit 3\n');
    assert.strictEqual(await serviceStatus(cli), null);
  },
);

// --- интеграционный тест против живого локального сервера OpenCode --------

test(
  'pair redeem register and evict against local server (mac, живой desktop)',
  {
    skip:
      process.platform !== 'darwin' ||
      !fs.existsSync('/Applications/OpenCode.app/Contents/Resources/opencode-cli'),
  },
  async () => {
    const cli = '/Applications/OpenCode.app/Contents/Resources/opencode-cli';
    const server = await serviceStatus(cli);
    assert.ok(server, 'локальный сервер OpenCode не запущен');

    const link = await pairLink(cli);
    assert.ok(link, 'pair не дал одноразовую ссылку');
    const token = await redeem(link);
    assert.ok(token, 'redeem не вернул токен');
    const dir = tempDir('oc-loc-test-');
    try {
      assert.strictEqual(
        await registerLocation(server, token, dir),
        true,
        'registerLocation не принял каталог',
      );
    } finally {
      await evictLocation(server, token, dir);
    }
  },
);
