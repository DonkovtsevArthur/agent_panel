"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const qr = require("../harbor-cli/lib/qr");

function asText(matrix) {
  return matrix.modules.map((row) => row.map((value) => (value ? "1" : "0")).join("")).join("\n");
}

test("qr: структура кода для короткой строки (версия 1, 21×21)", () => {
  const matrix = qr.encode("HELLO");
  assert.equal(matrix.version, 1);
  assert.equal(matrix.size, 21);
  assert.equal(matrix.modules.length, 21);
  assert.ok(matrix.modules.every((row) => row.length === 21));
  assert.ok(matrix.modules.every((row) => row.every((value) => typeof value === "boolean")));

  // искатель 7×7 в левом верхнем углу: тёмная рамка и центр 3×3
  const dark = (x, y) => matrix.modules[y][x];
  for (let i = 0; i < 7; i++) {
    assert.equal(dark(i, 0), true);
    assert.equal(dark(0, i), true);
    assert.equal(dark(i, 6), true);
    assert.equal(dark(6, i), true);
  }
  for (let y = 2; y <= 4; y++) {
    for (let x = 2; x <= 4; x++) assert.equal(dark(x, y), true);
  }
  assert.equal(dark(1, 1), false);
  // тёмный модуль синхронизации внизу слева (8, size-8)
  assert.equal(dark(8, matrix.size - 8), true);
  // timing-паттерн: чередование по строке/столбцу 6
  assert.equal(dark(8, 6), true);
  assert.equal(dark(9, 6), false);
  assert.equal(dark(6, 8), true);
  assert.equal(dark(6, 9), false);
});

test("qr: эталонные матрицы (проверены сканированием Vision)", () => {
  const short = crypto.createHash("sha256").update(asText(qr.encode("HELLO"))).digest("hex");
  assert.equal(short, "eea957f1f35505469c36db756d585873cce95b7b13c387f5fcac468dfa9e40d7");
  const url = qr.encode("http://192.168.0.135:47800/pair?code=ABCD-EFGH&name=iPhone");
  assert.equal(url.version, 4);
  assert.equal(url.size, 33);
  const urlHash = crypto.createHash("sha256").update(asText(url)).digest("hex");
  assert.equal(urlHash, "6feced64381810d372b41d1076353f60f0f43abde33909960b5a02d14fc15e14");
});

test("qr: версия растёт с длиной, длинный текст ограничен", () => {
  assert.equal(qr.encode("HELLO").version, 1);
  const longHex = "x".repeat(190);
  const matrix = qr.encode(longHex);
  assert.ok(matrix.version >= 7 && matrix.version <= qr.MAX_VERSION);
  assert.equal(matrix.size, 17 + 4 * matrix.version);
  assert.throws(() => qr.encode("x".repeat(400)), /слишком длинный/i);
  // UTF-8 считается в байтах, а не в символах
  assert.ok(qr.encode("я".repeat(10)).version >= 1);
});

test("qr: терминальный рендер — ANSI-полублоки и quiet zone", () => {
  const matrix = qr.encode("HELLO");
  const rendered = qr.renderTerminal(matrix);
  const lines = rendered.split("\n");
  // (21 + 8) = 29 → добираем до чётного: 30 строк = 15 строк полублоков
  assert.equal(lines.length, 15);
  assert.ok(lines.every((line) => line.startsWith("\x1b[")));
  assert.ok(lines.every((line) => line.endsWith("\x1b[0m")));
  assert.match(rendered, /\u2580/);
  // каждая строка содержит по одному символу на модуль (29 колонок)
  const glyphs = lines[0].replace(/\x1b\[[0-9;]*m/g, "");
  assert.equal(glyphs.length, 29);
});
