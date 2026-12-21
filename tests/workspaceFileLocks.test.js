const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");
const {
  WorkspaceFileLockManager,
  extractWritePaths,
} = require(path.join(OUT, "workspaceFileLocks.js"));

const CWD = "/tmp/harbor-workspace";

test("extractWritePaths resolves, normalizes, dedupes and sorts write-tool paths", () => {
  assert.deepEqual(extractWritePaths("read", { path: "src/a.ts" }, CWD), []);
  assert.deepEqual(extractWritePaths("grep", { path: "src/a.ts" }, CWD), []);
  assert.deepEqual(extractWritePaths("bash", { command: "rm x" }, CWD), []);

  const paths = extractWritePaths(
    "edit",
    { path: "./src/b.ts", file_path: "src/a.ts" },
    CWD
  );
  assert.deepEqual(paths, [
    path.normalize(path.resolve(CWD, "src/a.ts")),
    path.normalize(path.resolve(CWD, "src/b.ts")),
  ]);

  const multi = extractWritePaths(
    "apply_patch",
    { paths: ["src/z.ts", "src/a.ts"], oldPath: "src/m.ts", newPath: "src/n.ts" },
    CWD
  );
  assert.equal(multi.length, 4);
  assert.deepEqual(multi, [...multi].sort());
  assert.equal(new Set(multi).size, 4);

  const files = extractWritePaths(
    "write",
    { files: [{ path: "src/one.ts" }, { filePath: "src/two.ts" }] },
    CWD
  );
  assert.deepEqual(files, [
    path.normalize(path.resolve(CWD, "src/one.ts")),
    path.normalize(path.resolve(CWD, "src/two.ts")),
  ]);
});

test("locks serialize two owners on the same path", async () => {
  const manager = new WorkspaceFileLockManager();
  const root = "/tmp/ws-serialize";
  const target = path.join(root, "src/a.ts");
  const r1 = await manager.acquire({ workspaceRoot: root, paths: [target], owner: "main" });
  let secondAcquired = false;
  const p2 = manager
    .acquire({ workspaceRoot: root, paths: [target], owner: "sub-1" })
    .then((release) => {
      secondAcquired = true;
      return release;
    });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(secondAcquired, false);
  r1();
  const r2 = await p2;
  assert.equal(secondAcquired, true);
  r2();
});

test("different paths proceed in parallel; reverse order does not deadlock", async () => {
  const manager = new WorkspaceFileLockManager();
  const root = "/tmp/ws-parallel";
  const a = path.join(root, "src/a.ts");
  const b = path.join(root, "src/b.ts");
  const rA = await manager.acquire({ workspaceRoot: root, paths: [a], owner: "main" });
  const rB = await manager.acquire({ workspaceRoot: root, paths: [b], owner: "sub-1" });
  assert.ok(rA && rB);
  rA();
  rB();

  const first = await manager.acquire({
    workspaceRoot: root,
    paths: [a, b].reverse(),
    owner: "main",
  });
  let secondDone = false;
  const second = manager
    .acquire({ workspaceRoot: root, paths: [b, a], owner: "sub-1" })
    .then((release) => {
      secondDone = true;
      return release;
    });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(secondDone, false);
  first();
  const releaseSecond = await second;
  assert.equal(secondDone, true);
  releaseSecond();
});

test("aborting a queued lock waiter rejects and leaves locks untouched", async () => {
  const manager = new WorkspaceFileLockManager();
  const root = "/tmp/ws-abort";
  const target = path.join(root, "src/a.ts");
  const releaseFirst = await manager.acquire({
    workspaceRoot: root,
    paths: [target],
    owner: "main",
  });
  const ac = new AbortController();
  const waiting = manager.acquire({
    workspaceRoot: root,
    paths: [target],
    owner: "sub-1",
    signal: ac.signal,
  });
  ac.abort();
  await assert.rejects(waiting, (err) => err && err.name === "AbortError");
  let secondAcquired = false;
  const second = manager
    .acquire({
      workspaceRoot: root,
      paths: [target],
      owner: "sub-2",
    })
    .then((release) => {
      secondAcquired = true;
      return release;
    });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(secondAcquired, false, "first owner still holds the lock");
  releaseFirst();
  const releaseSecond = await second;
  assert.equal(secondAcquired, true);
  releaseSecond();
});

test("already aborted signal rejects without taking a lock", async () => {
  const manager = new WorkspaceFileLockManager();
  const root = "/tmp/ws-preabort";
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    manager.acquire({
      workspaceRoot: root,
      paths: [path.join(root, "a.ts")],
      signal: ac.signal,
    }),
    (err) => err && err.name === "AbortError"
  );
  const release = await manager.acquire({
    workspaceRoot: root,
    paths: [path.join(root, "a.ts")],
  });
  release();
});

test("release is idempotent and does not free another owner's lock", async () => {
  const manager = new WorkspaceFileLockManager();
  const root = "/tmp/ws-idempotent";
  const target = path.join(root, "src/a.ts");
  const releaseFirst = await manager.acquire({
    workspaceRoot: root,
    paths: [target],
    owner: "main",
  });
  let releaseSecond;
  const second = manager
    .acquire({ workspaceRoot: root, paths: [target], owner: "sub-1" })
    .then((release) => {
      releaseSecond = release;
    });
  releaseFirst();
  releaseFirst();
  await second;
  let thirdDone = false;
  const third = manager
    .acquire({ workspaceRoot: root, paths: [target], owner: "sub-2" })
    .then((release) => {
      thirdDone = true;
      return release;
    });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(thirdDone, false);
  releaseSecond();
  const releaseThird = await third;
  assert.equal(thirdDone, true);
  releaseThird();
});

test("pi runner wires lock acquire into tool_call and release into tool_execution_end", () => {
  const src = fs.readFileSync(
    path.join(__dirname, "..", "src/runtime/piTurnRunner.ts"),
    "utf8"
  );
  assert.match(src, /extractWritePaths\(toolName, event\?\.input, cwd\)/);
  assert.match(src, /acquireWorkspaceLocks\(\{/);
  assert.match(src, /fileLocksByCallId\.set\(callId, release\)/);
  assert.match(src, /fileLocksByCallId\.get\(callId\)/);
  assert.match(src, /release\(\);/);
});
