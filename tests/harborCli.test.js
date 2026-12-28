"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const cli = require("../harbor-cli/lib/cli.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harbor-cli-test-"));
}

test("parseArgs: по умолчанию start без проекта", () => {
  const args = cli.parseArgs([]);
  assert.equal(args.command, "start");
  assert.equal(args.project, null);
  assert.equal(args.port, null);
  assert.equal(args.open, false);
});

test("parseArgs: папка-позиционный аргумент запускает веб-версию", () => {
  const args = cli.parseArgs(["/tmp/project", "--port", "5001", "--open"]);
  assert.equal(args.command, "start");
  assert.equal(args.project, "/tmp/project");
  assert.equal(args.port, 5001);
  assert.equal(args.open, true);
});

test("parseArgs: web — алиас start, --port=N и -o", () => {
  const args = cli.parseArgs(["web", "folder", "--port=0", "-o"]);
  assert.equal(args.command, "web");
  assert.equal(args.project, "folder");
  assert.equal(args.port, 0);
  assert.equal(args.open, true);
});

test("parseArgs: команды desktop/status/url/stop/logs", () => {
  assert.equal(cli.parseArgs(["desktop"]).command, "desktop");
  assert.equal(cli.parseArgs(["desktop", "/p"]).project, "/p");
  assert.equal(cli.parseArgs(["status"]).command, "status");
  assert.equal(cli.parseArgs(["url"]).command, "url");
  assert.equal(cli.parseArgs(["stop"]).command, "stop");
  const logs = cli.parseArgs(["logs", "--lines", "15"]);
  assert.equal(logs.command, "logs");
  assert.equal(logs.lines, 15);
});

test("parseArgs: help/version", () => {
  assert.equal(cli.parseArgs(["--help"]).help, true);
  assert.equal(cli.parseArgs(["help"]).help, true);
  assert.equal(cli.parseArgs(["--version"]).version, true);
  assert.equal(cli.parseArgs(["version"]).version, true);
});

test("resolveProjectDir: без папки проект не подставляется из cwd", () => {
  assert.equal(cli.resolveProjectDir(null, "/some/cwd"), null);
  assert.equal(cli.resolveProjectDir(undefined, "/some/cwd"), null);
  assert.equal(cli.resolveProjectDir("", "/some/cwd"), null);
  assert.equal(cli.resolveProjectDir("my-project", "/some/cwd"), path.resolve("/some/cwd", "my-project"));
  assert.equal(cli.resolveProjectDir("/abs/path", "/some/cwd"), path.resolve("/abs/path"));
});

test("parseArgs: ошибки использования", () => {
  assert.throws(() => cli.parseArgs(["--port"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["--port", "abc"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["--port", "70000"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["--unknown"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["status", "extra", "more"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["--lines", "0"]), cli.CliUsageError);
});

test("parseUrlFromLog: вытаскивает URL из stdout-строки сервера", () => {
  const log = [
    "server starting...",
    '{"url":"http://127.0.0.1:47800/?token=deadbeef","port":47800}',
  ].join("\n");
  assert.equal(cli.parseUrlFromLog(log), "http://127.0.0.1:47800/?token=deadbeef");
  assert.equal(cli.parseUrlFromLog("no url here"), null);
  assert.equal(cli.parseUrlFromLog(""), null);
  assert.equal(cli.parseUrlFromLog(null), null);
});

test("compareVersions: сортирует номера как числа", () => {
  const list = ["0.1.0", "0.10.0", "0.2.9", "2.9.215", "2.9.99"];
  const sorted = [...list].sort(cli.compareVersions);
  assert.deepEqual(sorted, ["0.1.0", "0.2.9", "0.10.0", "2.9.99", "2.9.215"]);
  assert.equal(cli.compareVersions("1.0.0", "1.0.0"), 0);
});

test("tailLines: последние строки без пустого хвоста", () => {
  assert.equal(cli.tailLines("a\nb\nc\n", 2), "b\nc");
  assert.equal(cli.tailLines("a", 5), "a");
  assert.equal(cli.tailLines("", 5), "");
});

test("findDesktopTarget: mac/win/linux раскладка", () => {
  const base = tempDir();
  try {
    const macRoot = path.join(base, "mac");
    fs.mkdirSync(path.join(macRoot, "Harbor Desktop.app", "Contents"), { recursive: true });
    assert.equal(cli.findDesktopTarget(macRoot, "darwin"), path.join(macRoot, "Harbor Desktop.app"));
    assert.equal(cli.findDesktopTarget(path.join(base, "nope"), "darwin"), null);

    const winRoot = path.join(base, "win");
    fs.mkdirSync(path.join(winRoot, "runtime"), { recursive: true });
    fs.writeFileSync(path.join(winRoot, "harbor-desktop.exe"), "");
    assert.equal(cli.findDesktopTarget(winRoot, "win32"), path.join(winRoot, "harbor-desktop.exe"));

    const linuxRoot = path.join(base, "linux");
    fs.mkdirSync(linuxRoot, { recursive: true });
    fs.writeFileSync(path.join(linuxRoot, "harbor-desktop"), "");
    assert.equal(cli.findDesktopTarget(linuxRoot, "linux"), path.join(linuxRoot, "harbor-desktop"));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("locateDesktop: берёт самую новую версию из развёрнутых плагином", () => {
  const base = tempDir();
  try {
    const oldRoot = path.join(base, "HarborDesktop", "0.1.0");
    const newRoot = path.join(base, "HarborDesktop", "0.2.0");
    fs.mkdirSync(oldRoot, { recursive: true });
    fs.mkdirSync(newRoot, { recursive: true });
    fs.writeFileSync(path.join(oldRoot, "harbor-desktop.exe"), "");
    fs.writeFileSync(path.join(newRoot, "harbor-desktop.exe"), "");
    const found = cli.locateDesktop({
      platform: "win32",
      baseDir: path.join(base, "HarborDesktop"),
      systemCandidates: [],
    });
    assert.equal(found, path.join(newRoot, "harbor-desktop.exe"));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("locateDesktop: системный кандидат, когда развёрнутых версий нет", () => {
  const base = tempDir();
  try {
    const app = path.join(base, "Harbor Desktop.app");
    fs.mkdirSync(app, { recursive: true });
    const found = cli.locateDesktop({
      platform: "darwin",
      baseDir: path.join(base, "empty"),
      systemCandidates: [app],
    });
    assert.equal(found, app);
    const none = cli.locateDesktop({
      platform: "darwin",
      baseDir: path.join(base, "empty"),
      systemCandidates: [],
    });
    assert.equal(none, null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("harbor-cli/package.json: файлы и bin на месте", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "harbor-cli", "package.json"), "utf8"));
  assert.equal(pkg.bin.harbor, "bin/harbor.js");
  assert.ok(pkg.files.includes("bin"));
  assert.ok(pkg.files.includes("lib"));
  assert.ok(pkg.files.includes("dist"));
  assert.ok(fs.existsSync(path.join(__dirname, "..", "harbor-cli", "bin", "harbor.js")));
});

test("parseArgs: удалённый доступ (--lan/--host/--allow-host/--tls-*)", () => {
  const lan = cli.parseArgs(["web", "--lan", "--port", "5001"]);
  assert.equal(lan.host, "0.0.0.0");
  assert.equal(lan.port, 5001);
  assert.deepEqual(lan.allowHosts, []);

  const host = cli.parseArgs(["web", "--host=192.168.1.20", "--allow-host", "a.example,*.b.example"]);
  assert.equal(host.host, "192.168.1.20");
  assert.deepEqual(host.allowHosts, ["a.example", "*.b.example"]);

  const tls = cli.parseArgs(["web", "--tls-cert", "/c.pem", "--tls-key=/k.pem"]);
  assert.equal(tls.tlsCert, "/c.pem");
  assert.equal(tls.tlsKey, "/k.pem");
});

test("parseArgs: pair/devices/revoke", () => {
  const pair = cli.parseArgs(["pair", "--name", "iPhone"]);
  assert.equal(pair.command, "pair");
  assert.equal(pair.name, "iPhone");
  const pairPositional = cli.parseArgs(["pair", "Pixel"]);
  assert.equal(pairPositional.name, "Pixel");
  assert.equal(cli.parseArgs(["devices"]).command, "devices");
  const revoke = cli.parseArgs(["revoke", "abcd1234"]);
  assert.equal(revoke.command, "revoke");
  assert.equal(revoke.deviceId, "abcd1234");
});

test("parseArgs: ошибки удалённого доступа", () => {
  assert.throws(() => cli.parseArgs(["web", "--tls-cert", "/c.pem"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["web", "--host"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["revoke"]), cli.CliUsageError);
  assert.throws(() => cli.parseArgs(["revoke", "id1", "extra"]), cli.CliUsageError);
});

test("parseServerInfoFromLog: достаёт host/pairUrls/scheme", () => {
  const log = [
    "starting...",
    JSON.stringify({ url: "http://127.0.0.1:47800/?token=t", port: 47800, host: "0.0.0.0", pairUrls: ["http://192.168.1.5:47800/pair"] }),
  ].join("\n");
  const info = cli.parseServerInfoFromLog(log);
  assert.equal(info.host, "0.0.0.0");
  assert.deepEqual(info.pairUrls, ["http://192.168.1.5:47800/pair"]);
  assert.equal(cli.parseServerInfoFromLog("no json"), null);
});

test("parseArgs: --no-qr и памятка по командам", () => {
  const pair = cli.parseArgs(["pair", "--name", "iPhone", "--no-qr"]);
  assert.equal(pair.noQr, true);
  assert.equal(pair.name, "iPhone");
  assert.equal(cli.parseArgs(["pair"]).noQr, false);
  const help = cli.usage();
  for (const command of ["harbor pair", "harbor devices", "harbor revoke", "harbor stop"]) {
    assert.ok(help.includes(command), `usage should mention ${command}`);
  }
  assert.match(help, /QR/);
});

test("parseArgs: --localhost и --no-pair (запуск одной командой)", () => {
  assert.equal(cli.parseArgs(["web", "--localhost"]).host, "127.0.0.1");
  assert.equal(cli.parseArgs(["web", "--local"]).host, "127.0.0.1");
  assert.equal(cli.parseArgs(["web"]).host, null);
  assert.equal(cli.parseArgs(["web", "--no-pair"]).noPair, true);
  assert.equal(cli.parseArgs(["web"]).noPair, false);
  // без флагов host не задан — startWeb выбирает сеть (0.0.0.0) по умолчанию
  assert.ok(cli.usage().includes("0.0.0.0"));
});
