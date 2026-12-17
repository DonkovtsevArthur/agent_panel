const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { writeJsonFileSync } = require("../out/atomicJsonFile.js");

function makeDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-atomic-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function errnoError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

function listFiles(dir) {
  return fs.readdirSync(dir).sort();
}

test("writeJsonFileSync writes pretty JSON and leaves no tmp files", (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  writeJsonFileSync(file, { version: 2, agents: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    version: 2,
    agents: [],
  });
  assert.deepEqual(listFiles(dir), ["session.v2.json"]);

  // Overwrite an existing file (the rename-over-target path).
  writeJsonFileSync(file, { version: 2, agents: [{ id: "a1" }] });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).agents.length, 1);
  assert.deepEqual(listFiles(dir), ["session.v2.json"]);
});

test("writeJsonFileSync retries a transient EPERM on rename", (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const original = fs.renameSync;
  let calls = 0;
  fs.renameSync = (src, dest) => {
    calls += 1;
    if (calls <= 2) {
      throw errnoError("EPERM", "EPERM: operation not permitted, rename");
    }
    return original(src, dest);
  };
  try {
    writeJsonFileSync(file, { ok: true });
  } finally {
    fs.renameSync = original;
  }
  assert.equal(calls, 3, "rename should be attempted until it succeeds");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { ok: true });
  assert.deepEqual(listFiles(dir), ["session.v2.json"], "no tmp leftovers");
});

test("writeJsonFileSync uses a unique tmp name per write", (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const original = fs.renameSync;
  const seen = [];
  fs.renameSync = (src, dest) => {
    seen.push(path.basename(src));
    return original(src, dest);
  };
  try {
    writeJsonFileSync(file, { n: 1 });
    writeJsonFileSync(file, { n: 2 });
    writeJsonFileSync(file, { n: 3 });
  } finally {
    fs.renameSync = original;
  }
  assert.equal(seen.length, 3);
  assert.equal(new Set(seen).size, 3, "each write gets its own tmp file");
  assert.deepEqual(listFiles(dir), ["session.v2.json"]);
});

test("writeJsonFileSync falls back to copy when rename keeps failing", (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const originalRename = fs.renameSync;
  let renameCalls = 0;
  fs.renameSync = () => {
    renameCalls += 1;
    throw errnoError("EPERM", "EPERM: operation not permitted, rename");
  };
  try {
    writeJsonFileSync(file, { fallback: true });
  } finally {
    fs.renameSync = originalRename;
  }
  assert.equal(renameCalls, 3, "all rename attempts exhausted before fallback");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    fallback: true,
  });
  assert.deepEqual(listFiles(dir), ["session.v2.json"], "tmp removed");
});

test("writeJsonFileSync rethrows the rename error when copy fails too", (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const originalRename = fs.renameSync;
  const originalCopy = fs.copyFileSync;
  fs.renameSync = () => {
    throw errnoError("EIO", "rename exploded");
  };
  fs.copyFileSync = () => {
    throw errnoError("EIO", "copy exploded");
  };
  try {
    assert.throws(
      () => writeJsonFileSync(file, { x: 1 }),
      (err) => err.code === "EIO" && err.message === "rename exploded"
    );
  } finally {
    fs.renameSync = originalRename;
    fs.copyFileSync = originalCopy;
  }
  assert.deepEqual(listFiles(dir), [], "failed write leaves no tmp behind");
});

test("writeJsonFileSync honors the mode option (0600)", (t) => {
  if (process.platform === "win32") {
    t.skip("POSIX modes only");
    return;
  }
  const dir = makeDir(t);
  const file = path.join(dir, "secrets.json");
  writeJsonFileSync(file, { token: "x" }, { mode: 0o600 });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

// ─── packages/harbor-core session store (async path) ────────────────────────
// sessionFileStore.ts lives outside src/ (rootDir), so it never lands in out/;
// bundle it with esbuild — the same tool `npm run compile` already uses.

function loadSessionFileStore() {
  const esbuild = require("esbuild");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-sfs-"));
  const outfile = path.join(dir, "sessionFileStore.cjs");
  esbuild.buildSync({
    entryPoints: [
      path.join(
        __dirname,
        "..",
        "packages",
        "harbor-core",
        "src",
        "sessionFileStore.ts"
      ),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    logLevel: "silent",
  });
  return require(outfile);
}

test("createFileSessionStore: save/load roundtrip without tmp leftovers", async (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const { createFileSessionStore } = loadSessionFileStore();
  const store = createFileSessionStore(file);
  assert.equal(await store.load(), undefined, "missing file loads as undefined");
  await store.save({ version: 2, agents: [{ id: "a1" }] });
  assert.deepEqual(await store.load(), { version: 2, agents: [{ id: "a1" }] });
  assert.deepEqual(listFiles(dir), ["session.v2.json"]);
});

test("createFileSessionStore: retries transient EPERM on rename", async (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const { createFileSessionStore } = loadSessionFileStore();
  const store = createFileSessionStore(file);

  const original = fs.promises.rename;
  let calls = 0;
  fs.promises.rename = async (src, dest) => {
    calls += 1;
    if (calls <= 2) {
      throw errnoError("EPERM", "EPERM: operation not permitted, rename");
    }
    return original(src, dest);
  };
  try {
    await store.save({ version: 2 });
  } finally {
    fs.promises.rename = original;
  }
  assert.equal(calls, 3);
  assert.deepEqual(await store.load(), { version: 2 });
  assert.deepEqual(listFiles(dir), ["session.v2.json"], "no tmp leftovers");
});

test("createFileSessionStore: falls back to copy when rename keeps failing", async (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, "session.v2.json");
  const { createFileSessionStore } = loadSessionFileStore();
  const store = createFileSessionStore(file);

  const original = fs.promises.rename;
  let calls = 0;
  fs.promises.rename = async () => {
    calls += 1;
    throw errnoError("EPERM", "EPERM: operation not permitted, rename");
  };
  try {
    await store.save({ version: 2, via: "copy" });
  } finally {
    fs.promises.rename = original;
  }
  assert.equal(calls, 4, "rename attempts exhausted before fallback");
  assert.deepEqual(await store.load(), { version: 2, via: "copy" });
  assert.deepEqual(listFiles(dir), ["session.v2.json"], "tmp removed");
});
