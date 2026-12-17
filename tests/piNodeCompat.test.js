"use strict";
/**
 * src/runtime/piNodeCompat.ts — the Node.js gate for importing the Pi chunk.
 * Regression pin: Node 22.13.1 crashes `out/pi/pi.mjs` at import (undici 8
 * binds `zlib.createZstdDecompress` at module init, present since Node 22.15),
 * so the version check must reject 22.x below 22.19 and let modern Node pass.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const {
  PI_MIN_NODE,
  parseNodeVersion,
  nodeVersionAtLeast,
  piNodeVersionProblem,
} = require("../out/runtime/piNodeCompat.js");

test("piNodeCompat: minimum is Node 22.19 (undici zlib zstd in the chunk)", () => {
  assert.deepEqual(PI_MIN_NODE, { major: 22, minor: 19 });
});

test("piNodeCompat: parses plain and v-prefixed versions", () => {
  assert.deepEqual(parseNodeVersion("22.13.1"), { major: 22, minor: 13 });
  assert.deepEqual(parseNodeVersion("v22.13.1"), { major: 22, minor: 13 });
  assert.deepEqual(parseNodeVersion("  24.4.0 "), { major: 24, minor: 4 });
  assert.equal(parseNodeVersion("not-a-version"), undefined);
  assert.equal(parseNodeVersion(""), undefined);
});

test("piNodeCompat: accepts modern Node lines", () => {
  assert.equal(nodeVersionAtLeast("22.19.0"), true);
  assert.equal(nodeVersionAtLeast("22.24.0"), true);
  assert.equal(nodeVersionAtLeast("v23.8.0"), true);
  assert.equal(nodeVersionAtLeast("24.4.0"), true);
});

test("piNodeCompat: rejects the field regression Node 22.13.1 and older", () => {
  assert.equal(nodeVersionAtLeast("22.13.1"), false);
  assert.equal(nodeVersionAtLeast("22.14.0"), false);
  assert.equal(nodeVersionAtLeast("22.18.9"), false);
  assert.equal(nodeVersionAtLeast("20.19.0"), false);
  assert.equal(nodeVersionAtLeast("18.20.8"), false);
});

test("piNodeCompat: unparsable runtime versions fail safe (no bare TypeError later)", () => {
  assert.equal(nodeVersionAtLeast("weird"), false);
});

test("piNodeCompat: problem message names the found and required versions", () => {
  assert.equal(piNodeVersionProblem("22.24.0"), undefined);
  const problem = piNodeVersionProblem("22.13.1");
  assert.ok(problem);
  assert.match(problem, /22\.13\.1/);
  assert.match(problem, /22\.19/);
});
