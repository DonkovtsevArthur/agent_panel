const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Node-gate parity between the TS runtime and the JetBrains Kotlin host. The Pi
// chunk (`out/pi/pi.mjs`) only imports on a minimum Node line; the runtime side
// declares it in `src/runtime/piNodeCompat.ts` (`PI_MIN_NODE`), while the Kotlin
// host enforces it in `HarborSidecarProcess.kt` (`MIN_NODE`) and downloads a
// portable runtime in `NodeProvisioner.kt` (`NODE_VERSION`). If these drift, one
// shell runs Pi on a Node that cannot import the chunk (a bare TypeError from
// undici's zstd binding) while the other is fine. The sources are read as text
// (same approach as tests/panelProtocol.test.js) so a renamed constant is caught
// by a clear assertion instead of silently matching nothing.
const root = path.resolve(__dirname, "..");
const PI_NODE_COMPAT = path.join(root, "src", "runtime", "piNodeCompat.ts");
const SIDECAR_PROCESS = path.join(
  root,
  "jetbrains",
  "src",
  "main",
  "kotlin",
  "com",
  "harbor",
  "agents",
  "HarborSidecarProcess.kt"
);
const DESKTOP_WEB_SERVER = path.join(
  root,
  "jetbrains",
  "src",
  "main",
  "kotlin",
  "com",
  "harbor",
  "agents",
  "HarborDesktopWebServer.kt"
);
const NODE_PROVISIONER = path.join(
  root,
  "jetbrains",
  "src",
  "main",
  "kotlin",
  "com",
  "harbor",
  "agents",
  "NodeProvisioner.kt"
);

function read(file) {
  return fs.readFileSync(file, "utf8");
}

/** `export const PI_MIN_NODE = { major: 22, minor: 19 };` */
function parseTsGate(source, file) {
  const m = /PI_MIN_NODE\s*=\s*\{\s*major:\s*(\d+)\s*,\s*minor:\s*(\d+)\s*\}/.exec(source);
  assert.ok(m, `PI_MIN_NODE не найден в ${path.relative(root, file)}`);
  return { major: Number(m[1]), minor: Number(m[2]) };
}

/** `private val MIN_NODE = "22.19"` / `private const val NODE_VERSION = "22.24.0"` */
function parseKotlinVersion(source, name, file) {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([0-9]+)\\.([0-9]+)(?:\\.[0-9]+)?"`).exec(source);
  assert.ok(m, `${name} не найден в ${path.relative(root, file)}`);
  return { major: Number(m[1]), minor: Number(m[2]) };
}

const gate = parseTsGate(read(PI_NODE_COMPAT), PI_NODE_COMPAT);
const sidecarMinNode = parseKotlinVersion(read(SIDECAR_PROCESS), "MIN_NODE", SIDECAR_PROCESS);
const desktopMinNode = parseKotlinVersion(read(DESKTOP_WEB_SERVER), "MIN_NODE", DESKTOP_WEB_SERVER);
const provisionedNode = parseKotlinVersion(read(NODE_PROVISIONER), "NODE_VERSION", NODE_PROVISIONER);

function fmt(v) {
  return `${v.major}.${v.minor}`;
}

test("Kotlin MIN_NODE matches the TS PI_MIN_NODE gate (major.minor)", () => {
  assert.deepEqual(
    sidecarMinNode,
    gate,
    `рассинхрон Node-гейта: src/runtime/piNodeCompat.ts PI_MIN_NODE = ${fmt(gate)}, ` +
      `HarborSidecarProcess.kt MIN_NODE = ${fmt(sidecarMinNode)}`
  );
  assert.deepEqual(
    desktopMinNode,
    gate,
    `рассинхрон Node-гейта: src/runtime/piNodeCompat.ts PI_MIN_NODE = ${fmt(gate)}, ` +
      `HarborDesktopWebServer.kt MIN_NODE = ${fmt(desktopMinNode)}`
  );
});

test("NodeProvisioner downloads a Node on the same line that satisfies the gate", () => {
  assert.equal(
    provisionedNode.major,
    gate.major,
    `NodeProvisioner.kt NODE_VERSION = ${fmt(provisionedNode)} — другая мажорная линия Node, ` +
      `чем PI_MIN_NODE = ${fmt(gate)}`
  );
  // `NODE_VERSION` is a concrete downloadable release, not the minimum — so it
  // must sit on the same major line and be >= the gate (minor may be newer).
  assert.ok(
    provisionedNode.major > gate.major ||
      (provisionedNode.major === gate.major && provisionedNode.minor >= gate.minor),
    `NodeProvisioner.kt NODE_VERSION = ${fmt(provisionedNode)} ниже ` +
      `PI_MIN_NODE = ${fmt(gate)} — скачиваемый Node не пройдёт гейт`
  );
});
