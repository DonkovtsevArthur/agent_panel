import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { test } from 'node:test';
import { initL10n, m } from '../l10n';

test('ru-локаль: подстановка параметров', () => {
  initL10n('ru');
  assert.strictEqual(m('action.notify.server', 'http://127.0.0.1:49374'), 'Сервер: http://127.0.0.1:49374');
  assert.strictEqual(
    m('deploy.error.processFailed', 'hdiutil attach', 1, 'boom'),
    'hdiutil attach завершился с кодом 1: boom',
  );
});

test('en-локаль: базовый набор', () => {
  initL10n('en');
  assert.strictEqual(m('action.notify.locationBound'), 'Project directory bound');
  assert.strictEqual(
    m('deploy.error.platform', 'win-x64', 'mac-arm64'),
    'Distribution was built for "win-x64", but this machine is "mac-arm64"',
  );
});

test('ключи nls есть в обеих локалях', () => {
  const root = path.join(__dirname, '..', '..');
  const en = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.json'), 'utf8')) as Record<string, string>;
  const ru = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.ru.json'), 'utf8')) as Record<string, string>;
  const missing = Object.keys(en).filter((key) => !(key in ru));
  assert.deepStrictEqual(missing, [], `нет ru-перевода: ${missing.join(', ')}`);
  const extra = Object.keys(ru).filter((key) => !(key in en));
  assert.deepStrictEqual(extra, [], `нет en-оригинала: ${extra.join(', ')}`);
});

test('неизвестный ключ возвращается как есть', () => {
  initL10n('en');
  assert.strictEqual(m('no.such.key'), 'no.such.key');
});

test('нет nls-файлов — не падаем (dev-сборка)', () => {
  // init с несуществующей локалью грузит en-базу; ключ отсутствует → сам ключ
  initL10n('de');
  assert.strictEqual(typeof m('action.notify.deployed', '1.0.0', '/tmp'), 'string');
});

test('плейсхолдер без параметра остаётся нетронутым', () => {
  initL10n('en');
  assert.strictEqual(m('action.task.title'), 'Deploying and launching OpenCode {0}');
});
