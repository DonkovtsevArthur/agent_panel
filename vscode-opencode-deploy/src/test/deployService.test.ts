import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { test } from 'node:test';
import {
  DeployException,
  defaultBaseDir,
  deploy,
  extractZip,
  findAppBundle,
  findAsar,
  isDeployedRootValid,
  isValidAsar,
  sha256,
  verifyDeployedAsar,
  verifyPayload,
} from '../deployService';
import { currentPlatform, PayloadManifest } from '../payloadManifest';
import { buildZipBytes } from './zipBuilder';

function tempDir(prefix = 'ocdeploy-test-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('sha256 is stable for known content', () => {
  const file = path.join(tempDir(), 'a.bin');
  fs.writeFileSync(file, 'hello');
  assert.strictEqual(
    sha256(file),
    '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
  );
});

test('verifyPayload rejects wrong sha256', () => {
  const payload = path.join(tempDir(), 'payload');
  fs.mkdirSync(payload, { recursive: true });
  fs.writeFileSync(path.join(payload, 'x.dmg'), 'data');
  const manifest: PayloadManifest = {
    opencodeVersion: '9.9.9',
    platform: currentPlatform(),
    files: [{ path: 'x.dmg', sha256: '0'.repeat(64) }],
  };
  assert.throws(() => verifyPayload(payload, manifest), DeployException);
});

test('verifyPayload rejects missing file and empty manifest', () => {
  const payload = tempDir();
  assert.throws(
    () => verifyPayload(payload, { opencodeVersion: '1', platform: currentPlatform(), files: [] }),
    DeployException,
  );
  assert.throws(
    () =>
      verifyPayload(payload, {
        opencodeVersion: '1',
        platform: currentPlatform(),
        files: [{ path: 'nope.dmg' }],
      }),
    DeployException,
  );
});

test('deploy rejects foreign platform', async () => {
  const manifest: PayloadManifest = {
    opencodeVersion: '9.9.9',
    platform: 'win-x64',
    files: [{ path: 'x.exe' }],
  };
  await assert.rejects(
    deploy(tempDir(), manifest, { baseDir: tempDir() }),
    DeployException,
  );
});

test('defaultBaseDir is version-agnostic and absolute', () => {
  const base = defaultBaseDir();
  assert.ok(path.isAbsolute(base));
  assert.ok(
    base.includes('OpenCodeDeploy') || base.includes('opencode-deploy'),
    `неожиданный каталог деплоя: ${base}`,
  );
});

test('extractZip unpacks entries into target dir', () => {
  const work = tempDir();
  const zip = path.join(work, 'payload.zip');
  fs.writeFileSync(zip, buildZipBytes([{ name: 'app/' }, { name: 'app/hello.txt', content: 'hi' }]));
  const target = path.join(work, 'out');
  extractZip(zip, target);
  assert.strictEqual(fs.readFileSync(path.join(target, 'app', 'hello.txt'), 'utf8'), 'hi');
});

test('extractZip rejects zip-slip entries', () => {
  const work = tempDir();
  const zip = path.join(work, 'evil.zip');
  fs.writeFileSync(zip, buildZipBytes([{ name: '../evil.txt', content: 'bad' }]));
  assert.throws(() => extractZip(zip, path.join(work, 'out')), DeployException);
  assert.ok(!fs.existsSync(path.join(work, 'evil.txt')), 'zip-slip: файл создался вне каталога');
});

test(
  'mac deploy from dmg installs app and is idempotent',
  { skip: process.platform !== 'darwin' },
  async () => {
    const work = tempDir();

    // Фейковый .app-бандл…
    const appContents = path.join(work, 'src', 'FakeCode.app', 'Contents');
    fs.mkdirSync(appContents, { recursive: true });
    fs.writeFileSync(path.join(appContents, 'Info.plist'), '<plist/>');
    // Исполняемый бинарь — регресс-тест на потерю exec-прав при копировании
    // (пофайловый copy терял; сейчас копирование через ditto).
    const binDir = path.join(appContents, 'MacOS');
    fs.mkdirSync(binDir, { recursive: true });
    const bin = path.join(binDir, 'FakeCode');
    fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(bin, 0o755);

    // …и настоящий dmg, собранный hdiutil (та же цепочка, что у реального дистрибутива).
    const dmg = path.join(work, 'fake.dmg');
    execFileSync('hdiutil', [
      'create', '-volname', 'FakeCode',
      '-srcfolder', path.join(work, 'src'),
      '-ov', '-format', 'UDZO', dmg,
    ], { stdio: 'pipe', timeout: 5 * 60_000 });

    const payload = path.join(work, 'payload');
    fs.mkdirSync(payload, { recursive: true });
    const payloadFile = path.join(payload, 'fake.dmg');
    fs.copyFileSync(dmg, payloadFile);
    const manifest: PayloadManifest = {
      opencodeVersion: '9.9.9-test',
      platform: currentPlatform(),
      files: [{ path: 'fake.dmg', sha256: sha256(payloadFile), size: fs.statSync(payloadFile).size }],
    };

    const base = path.join(work, 'base');
    const first = await deploy(payload, manifest, { baseDir: base });
    assert.strictEqual(first.alreadyDeployed, false);
    const app = findAppBundle(first.installRoot);
    assert.ok(app, `после деплоя .app отсутствует в ${first.installRoot}`);
    const deployedBin = path.join(app, 'Contents', 'MacOS', 'FakeCode');
    fs.accessSync(deployedBin, fs.constants.X_OK);
    assert.ok(
      isDeployedRootValid(first.installRoot),
      'exec-бит потерян при копировании (регресс copyRecursively → ditto)',
    );
    assert.ok(fs.statSync(path.join(first.installRoot, '.deployed')).isFile());

    const second = await deploy(payload, manifest, { baseDir: base });
    assert.strictEqual(second.alreadyDeployed, true);
    assert.strictEqual(first.installRoot, second.installRoot);
  },
);

// --- app.asar (инцидент «Invalid package» на Windows, 2026-11-26) ----------

/** Мини-конструктор asar: заголовок-pickle, JSON со смещения 16. */
function buildAsar(header: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const buf = Buffer.alloc(16 + json.length);
  buf.writeUInt32LE(4, 0);
  buf.writeUInt32LE(json.length + 9, 4);
  buf.writeUInt32LE(json.length + 5, 8);
  buf.writeUInt32LE(json.length, 12);
  json.copy(buf, 16);
  return buf;
}

test('isValidAsar: валидный заголовок ок, мусор/обрезка — нет', () => {
  const dir = tempDir();
  const good = path.join(dir, 'good.asar');
  fs.writeFileSync(good, buildAsar({ files: { 'main.js': { size: 3, offset: '0' } } }));
  assert.strictEqual(isValidAsar(good), true);

  const garbage = path.join(dir, 'garbage.asar');
  fs.writeFileSync(garbage, Buffer.alloc(100, 7));
  assert.strictEqual(isValidAsar(garbage), false);

  const tiny = path.join(dir, 'tiny.asar');
  fs.writeFileSync(tiny, 'asar');
  assert.strictEqual(isValidAsar(tiny), false);

  const full = buildAsar({ files: {} });
  const truncated = path.join(dir, 'truncated.asar');
  fs.writeFileSync(truncated, full.subarray(0, full.length - 5));
  assert.strictEqual(isValidAsar(truncated), false);

  assert.strictEqual(isValidAsar(path.join(dir, 'missing.asar')), false);
});

test('verifyDeployedAsar: нет/битый app.asar → ошибка, валиден → ок', () => {
  const root = tempDir();
  fs.writeFileSync(path.join(root, 'OpenCode.exe'), 'MZ');
  fs.mkdirSync(path.join(root, 'resources'), { recursive: true });
  assert.throws(() => verifyDeployedAsar(root), DeployException);
  fs.writeFileSync(path.join(root, 'resources', 'app.asar'), Buffer.alloc(100, 7));
  assert.throws(() => verifyDeployedAsar(root), DeployException);
  fs.writeFileSync(path.join(root, 'resources', 'app.asar'), buildAsar({ files: {} }));
  assert.doesNotThrow(() => verifyDeployedAsar(root));
  assert.strictEqual(findAsar(root), path.join(root, 'resources', 'app.asar'));
});

test('isDeployedRootValid: Windows-ветка требует валидный app.asar', () => {
  const root = tempDir();
  fs.writeFileSync(path.join(root, 'OpenCode.exe'), 'MZ');
  assert.strictEqual(isDeployedRootValid(root, false), true);
  assert.strictEqual(isDeployedRootValid(root, true), false);
  fs.mkdirSync(path.join(root, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(root, 'resources', 'app.asar'), Buffer.alloc(100, 7));
  assert.strictEqual(isDeployedRootValid(root, true), false);
  fs.writeFileSync(path.join(root, 'resources', 'app.asar'), buildAsar({ files: {} }));
  assert.strictEqual(isDeployedRootValid(root, true), true);
});
