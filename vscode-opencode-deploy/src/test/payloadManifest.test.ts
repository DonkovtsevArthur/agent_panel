import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { test } from 'node:test';
import {
  currentPlatform,
  loadManifest,
  matchesCurrentPlatform,
  payloadRoot,
} from '../payloadManifest';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'oc-manifest-test-'));
}

test('currentPlatform: формат os-arch', () => {
  const platform = currentPlatform();
  assert.match(platform, /^(mac|win|linux)-(arm64|x64)$/);
});

test('matchesCurrentPlatform: свой манифест совпадает, чужой — нет', () => {
  assert.ok(matchesCurrentPlatform({ opencodeVersion: '1', platform: currentPlatform(), files: [] }));
  assert.ok(!matchesCurrentPlatform({ opencodeVersion: '1', platform: 'win-x64', files: [] }));
});

test('loadManifest читает payload/manifest.json', () => {
  const ext = tempDir();
  fs.mkdirSync(path.join(ext, 'payload'), { recursive: true });
  fs.writeFileSync(
    path.join(ext, 'payload', 'manifest.json'),
    JSON.stringify({
      opencodeVersion: '2.4.0',
      platform: currentPlatform(),
      files: [{ path: 'x.dmg', sha256: 'ab', size: 3 }],
    }),
  );
  const manifest = loadManifest(ext);
  assert.ok(manifest);
  assert.strictEqual(manifest.opencodeVersion, '2.4.0');
  assert.strictEqual(manifest.files.length, 1);
  assert.strictEqual(payloadRoot(ext), path.join(ext, 'payload'));
});

test('loadManifest: нет файла → null', () => {
  assert.strictEqual(loadManifest(tempDir()), null);
});

test('loadManifest: битый JSON → null', () => {
  const ext = tempDir();
  fs.mkdirSync(path.join(ext, 'payload'), { recursive: true });
  fs.writeFileSync(path.join(ext, 'payload', 'manifest.json'), '{oops');
  assert.strictEqual(loadManifest(ext), null);
});

test('loadManifest: нет обязательных полей → null', () => {
  const ext = tempDir();
  fs.mkdirSync(path.join(ext, 'payload'), { recursive: true });
  fs.writeFileSync(path.join(ext, 'payload', 'manifest.json'), JSON.stringify({ opencodeVersion: '1' }));
  assert.strictEqual(loadManifest(ext), null);
});
