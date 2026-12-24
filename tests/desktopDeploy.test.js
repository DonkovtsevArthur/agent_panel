"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  currentDesktopPlatform,
  deployDesktop,
  desktopPayloadRoot,
  findDesktopLaunchTarget,
  loadDesktopManifest,
  sha256File,
  verifyDesktopPayload,
} = require("../out/desktopDeploy");
const { desktopLaunchCommand } = require("../out/desktopLauncher");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Stored zip (без сжатия) — достаточно для распаковки bsdtar/unzip в тестах. */
function buildZipBytes(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content ?? "", "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralStart = offset;
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralStart, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `harbor-desktop-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fakePayload(platform, version = "0.1.0") {
  const ext = tempDir("payload");
  const entries =
    platform.startsWith("win")
      ? [
          { name: "harbor-desktop.exe", content: "MZ fake" },
          { name: "runtime/harborSidecar.js", content: "// sidecar" },
        ]
      : platform.startsWith("mac")
        ? [
            { name: "Harbor Desktop.app/Contents/MacOS/harbor-desktop", content: "#!/bin/sh\n" },
            { name: "Harbor Desktop.app/Contents/Info.plist", content: "<plist/>" },
          ]
        : [{ name: "harbor-desktop", content: "#!/bin/sh\n" }];
  const zipName = `HarborDesktop-${version}-${platform}.zip`;
  const zip = buildZipBytes(entries);
  fs.mkdirSync(path.join(ext, "payload"), { recursive: true });
  fs.writeFileSync(path.join(ext, "payload", zipName), zip);
  const manifest = {
    desktopVersion: version,
    platform,
    files: [{ path: zipName, sha256: sha256File(path.join(ext, "payload", zipName)), size: zip.length }],
  };
  fs.writeFileSync(path.join(ext, "payload", "manifest.json"), JSON.stringify(manifest));
  return { ext, manifest };
}

test("desktop manifest: load, verify and sha mismatch", () => {
  const platform = currentDesktopPlatform();
  const { ext, manifest } = fakePayload(platform);
  assert.deepEqual(loadDesktopManifest(ext), manifest);
  verifyDesktopPayload(desktopPayloadRoot(ext), manifest);

  const bad = {
    ...manifest,
    files: [{ ...manifest.files[0], sha256: "0".repeat(64) }],
  };
  assert.throws(() => verifyDesktopPayload(desktopPayloadRoot(ext), bad), /sha256/);
  assert.equal(loadDesktopManifest(tempDir("no-payload")), null);
});

test("desktop deploy: extracts portable archive, finds target and is idempotent", async () => {
  const platform = currentDesktopPlatform();
  const { ext, manifest } = fakePayload(platform);
  const baseDir = tempDir("deploy");
  const first = await deployDesktop(desktopPayloadRoot(ext), manifest, { baseDir });
  assert.equal(first.alreadyDeployed, false);
  assert.equal(first.installRoot, path.join(baseDir, manifest.desktopVersion));
  assert.ok(findDesktopLaunchTarget(first.installRoot), "launch target exists");
  assert.ok(fs.existsSync(path.join(first.installRoot, ".deployed")));

  const second = await deployDesktop(desktopPayloadRoot(ext), manifest, { baseDir });
  assert.equal(second.alreadyDeployed, true);
  assert.equal(second.installRoot, first.installRoot);
});

test("desktop deploy: rejects payload for another platform", async () => {
  const platform = currentDesktopPlatform();
  const other = platform.startsWith("win") ? "mac-x64" : "win-x64";
  const { ext, manifest } = fakePayload(other);
  await assert.rejects(
    () => deployDesktop(desktopPayloadRoot(ext), manifest, { baseDir: tempDir("wrong") }),
    /собран для/,
  );
});

test("desktop launch target: windows exe, mac app, linux binary", () => {
  const win = tempDir("win-target");
  fs.writeFileSync(path.join(win, "harbor-desktop.exe"), "MZ");
  assert.equal(findDesktopLaunchTarget(win, "win32"), path.join(win, "harbor-desktop.exe"));

  const mac = tempDir("mac-target");
  fs.mkdirSync(path.join(mac, "Harbor Desktop.app"), { recursive: true });
  assert.equal(findDesktopLaunchTarget(mac, "darwin"), path.join(mac, "Harbor Desktop.app"));

  const linux = tempDir("linux-target");
  const bin = path.join(linux, "harbor-desktop");
  fs.writeFileSync(bin, "#!/bin/sh\n");
  fs.chmodSync(bin, 0o755);
  assert.equal(findDesktopLaunchTarget(linux, "linux"), bin);
});

test("desktop launch command: --project on windows, open --args on macOS", () => {
  assert.deepEqual(
    desktopLaunchCommand("C:\\Harbor\\harbor-desktop.exe", "C:\\repo", "win32"),
    { command: "C:\\Harbor\\harbor-desktop.exe", args: ["--project", "C:\\repo"] },
  );
  assert.deepEqual(
    desktopLaunchCommand("/Applications/Harbor Desktop.app", "/repo", "darwin"),
    { command: "open", args: ["-a", "/Applications/Harbor Desktop.app", "--args", "--project", "/repo"] },
  );
  assert.deepEqual(
    desktopLaunchCommand("/opt/harbor/harbor-desktop", null, "linux"),
    { command: "/opt/harbor/harbor-desktop", args: [] },
  );
});
