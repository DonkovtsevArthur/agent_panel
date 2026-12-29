const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const fs = require("node:fs");
const path = require("node:path");

// `piTurnRunner` / `agentLoop` pull in the runtime config, which loads
// `vscode` — alias the headless stub exactly like scripts/bundle-sidecar.js does.
const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const {
  piRuntimeStatus,
  PI_REPAIR_HINT,
} = require(path.join(OUT, "runtime/piTurnRunner.js"));
const {
  piNodeVersionProblem,
  nodeVersionAtLeast,
  parseNodeVersion,
  PI_MIN_NODE,
} = require(path.join(OUT, "runtime/piNodeCompat.js"));
const {
  runAgentTurn,
  PiUnavailableError,
} = require(path.join(OUT, "agentLoop.js"));

/**
 * Seam for the "missing / broken Pi chunk" state: report the Pi entry
 * (`.../pi/pi.mjs`) as present/absent and optionally pin the running Node
 * version, restoring both afterwards. `piTurnRunner` resolves the chunk path
 * with `fs.existsSync` (through a live import getter) and the Node gate with
 * `process.versions.node`, so this drives `piRuntimeStatus` without ever
 * deleting, renaming or overwriting the real `out/pi/pi.mjs` the build/tests
 * need. Everything except the pi.mjs candidates is delegated to the real fs.
 */
async function withEnv({ chunkPresent, node }, fn) {
  const realExists = fs.existsSync;
  fs.existsSync = (p) =>
    String(p).endsWith("pi.mjs") ? Boolean(chunkPresent) : realExists(p);
  const nodeDesc = Object.getOwnPropertyDescriptor(process.versions, "node");
  const nodeChanged = node !== undefined;
  if (nodeChanged) {
    Object.defineProperty(process.versions, "node", {
      value: node,
      configurable: true,
    });
  }
  try {
    return await fn();
  } finally {
    fs.existsSync = realExists;
    if (nodeChanged) Object.defineProperty(process.versions, "node", nodeDesc);
  }
}

test("piRuntimeStatus: missing chunk → available:false with a reason naming the search paths", async () => {
  const status = await withEnv({ chunkPresent: false }, () => piRuntimeStatus());
  assert.equal(status.available, false);
  assert.ok(status.reason, "причина обязательна");
  assert.match(status.reason, /Pi chunk not found/);
  assert.match(status.reason, /pi\.mjs/, "в причине видно, где Pi должен лежать");
});

test("piRuntimeStatus: chunk present + good Node → available:true with the entry", async () => {
  const node = `${PI_MIN_NODE.major}.${PI_MIN_NODE.minor}.0`;
  const status = await withEnv({ chunkPresent: true, node }, () => piRuntimeStatus());
  assert.equal(status.available, true);
  assert.ok(status.entry && status.entry.endsWith("pi.mjs"), "entry указывает на pi.mjs");
  assert.equal(status.reason, undefined);
});

test("piRuntimeStatus: a too-old Node is reported even when the chunk is present", async () => {
  const node = `${PI_MIN_NODE.major - 2}.0.0`;
  const status = await withEnv({ chunkPresent: true, node }, () => piRuntimeStatus());
  assert.equal(status.available, false);
  assert.ok(status.entry, "чанк найден — недоступен из-за Node");
  assert.match(status.reason, /Node|не подходит/, status.reason);
});

test("piNodeVersionProblem gates on the Node line (pure)", () => {
  const min = `${PI_MIN_NODE.major}.${PI_MIN_NODE.minor}`;
  assert.equal(piNodeVersionProblem(`${min}.0`), undefined, "ровно на пороге — ок");
  assert.equal(piNodeVersionProblem(`v${min}`), undefined, "v-префикс — ок");
  assert.equal(
    piNodeVersionProblem(`${PI_MIN_NODE.major}.${PI_MIN_NODE.minor + 1}.5`),
    undefined,
    "новее порога — ок"
  );

  const tooOldMinor = piNodeVersionProblem(`${PI_MIN_NODE.major}.${PI_MIN_NODE.minor - 1}.9`);
  assert.ok(tooOldMinor, "чуть ниже минора — есть причина");
  assert.match(tooOldMinor, new RegExp(min.replace(".", "\\.")));
  assert.ok(piNodeVersionProblem(`${PI_MIN_NODE.major - 2}.11.0`), "старый мажор — причина");
  assert.ok(piNodeVersionProblem("garbage"), "нечитаемая версия — fail-safe причина");

  assert.equal(nodeVersionAtLeast(min), true);
  assert.equal(nodeVersionAtLeast(`${PI_MIN_NODE.major}.${PI_MIN_NODE.minor - 1}`), false);
  assert.equal(nodeVersionAtLeast(`${PI_MIN_NODE.major + 1}.0.0`), true);
  assert.deepEqual(parseNodeVersion("v22.13.1"), { major: 22, minor: 13 });
  assert.equal(parseNodeVersion("nope"), undefined);
});

test("runAgentTurn → PiUnavailableError carries the diagnostics + rebuild hint", async () => {
  await withEnv({ chunkPresent: false }, async () => {
    await assert.rejects(
      () =>
        runAgentTurn({
          model: "mimo-v2.6-pro",
          history: [],
          userText: "привет",
          callbacks: {},
        }),
      (error) => {
        assert.ok(
          error instanceof PiUnavailableError,
          `ожидали PiUnavailableError, получили ${error && error.name}`
        );
        assert.equal(error.name, "PiUnavailableError");
        assert.match(error.message, /Ядро Pi недоступно/);
        assert.ok(error.message.includes(PI_REPAIR_HINT), "сообщение несёт PI_REPAIR_HINT");
        assert.ok(
          error.message.includes("npm run compile"),
          "подсказка должна упоминать npm run compile"
        );
        return true;
      }
    );
  });
});
