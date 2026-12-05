const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  PI_CHECKPOINT_KEEP_RUNS,
  PI_CHECKPOINT_MAX_FILE_BYTES,
  PI_CHECKPOINT_LINK_MIN_BYTES,
  comparePiChatCheckpoint,
  latestPiCheckpointRunCount,
  savePiCheckpoint,
  restorePiChatCheckpoint,
  sweepPiCheckpoints,
} = require("../out/piCheckpoints.js");

/** Temp workspace + temp checkpoint store for one test. */
function fixture({ git = true } = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-pi-cp-ws-"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-pi-cp-store-"));
  if (git) {
    execFileSync("git", ["init", "-q"], { cwd });
    fs.writeFileSync(path.join(cwd, ".gitignore"), "ignored.txt\nnode_modules/\n");
  }
  return {
    cwd,
    root,
    chatId: "chat-1",
    write(rel, content) {
      const target = path.join(cwd, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
      return target;
    },
    read(rel) {
      return fs.readFileSync(path.join(cwd, rel), "utf8");
    },
    exists(rel) {
      return fs.existsSync(path.join(cwd, rel));
    },
  };
}

test("save snapshots git-known files only", async () => {
  const fx = fixture();
  fx.write("src/a.ts", "a1");
  fx.write("untracked.md", "u1");
  fx.write("ignored.txt", "secret");
  fx.write("node_modules/pkg/index.js", "junk");

  const manifest = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  assert.deepEqual([...manifest.files].sort(), [".gitignore", "src/a.ts", "untracked.md"]);
  assert.equal(manifest.runCount, 1);
});

test("restore brings files back and drops files created since", async () => {
  const fx = fixture();
  fx.write("src/a.ts", "a1");
  await savePiCheckpoint({ cwd: fx.cwd, chatId: fx.chatId, root: fx.root });

  fx.write("src/a.ts", "a2 — agent edit");
  fx.write("src/new.ts", "created by the agent");
  fx.write("ignored.txt", "user file, git-ignored");

  const result = await restorePiChatCheckpoint(fx.chatId, {
    cwd: fx.cwd,
    root: fx.root,
  });
  assert.equal(result.ok, true);
  assert.equal(fx.read("src/a.ts"), "a1");
  assert.equal(fx.exists("src/new.ts"), false, "созданный файл удаляется");
  assert.equal(fx.exists("ignored.txt"), true, "git-ignored файлы не трогаются");
});

test("compare reports changed files with snapshot on the left", async () => {
  const fx = fixture();
  fx.write("src/a.ts", "a1");
  fx.write("src/b.ts", "same");
  await savePiCheckpoint({ cwd: fx.cwd, chatId: fx.chatId, root: fx.root });

  fx.write("src/a.ts", "a2");
  const result = await comparePiChatCheckpoint(fx.chatId, {
    cwd: fx.cwd,
    root: fx.root,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.diffs.map((diff) => diff.filePath),
    ["src/a.ts"]
  );
  assert.equal(result.diffs[0].leftContent, "a1");
  assert.equal(result.diffs[0].rightContent, "a2");
});

test("run counts grow and restore accepts an explicit run", async () => {
  const fx = fixture();
  fx.write("f.txt", "v1");
  const first = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  fx.write("f.txt", "v2");
  const second = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  assert.deepEqual([first.runCount, second.runCount], [1, 2]);
  assert.equal(
    await latestPiCheckpointRunCount(fx.chatId, fx.cwd, fx.root),
    2
  );

  await restorePiChatCheckpoint(fx.chatId, {
    cwd: fx.cwd,
    root: fx.root,
    checkpointRunCount: 1,
  });
  assert.equal(fx.read("f.txt"), "v1", "restore берёт указанный run");
});

test("restore without a checkpoint reports it instead of failing silently", async () => {
  const fx = fixture();
  const result = await restorePiChatCheckpoint(fx.chatId, {
    cwd: fx.cwd,
    root: fx.root,
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /No checkpoint yet/);
});

test("only the newest runs are kept", async () => {
  const fx = fixture();
  fx.write("f.txt", "v");
  for (let i = 0; i < PI_CHECKPOINT_KEEP_RUNS + 2; i += 1) {
    fx.write("f.txt", `v${i}`);
    await savePiCheckpoint({ cwd: fx.cwd, chatId: fx.chatId, root: fx.root });
  }
  const runs = fs
    .readdirSync(
      path.join(
        fx.root,
        fs.readdirSync(fx.root)[0],
        fx.chatId
      )
    )
    .map((name) => Number(name))
    .sort((a, b) => a - b);
  assert.equal(runs.length, PI_CHECKPOINT_KEEP_RUNS);
  assert.equal(runs[runs.length - 1], PI_CHECKPOINT_KEEP_RUNS + 2);
});

test("oversized files are skipped, not lost on restore", async () => {
  const fx = fixture();
  fx.write("small.txt", "keep");
  fx.write("big.bin", "x".repeat(PI_CHECKPOINT_MAX_FILE_BYTES + 1));

  const manifest = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  assert.deepEqual(manifest.files, [".gitignore", "small.txt"]);
  assert.deepEqual(manifest.skipped.map((entry) => entry.path), ["big.bin"]);

  const result = await restorePiChatCheckpoint(fx.chatId, {
    cwd: fx.cwd,
    root: fx.root,
  });
  assert.equal(result.ok, true);
  assert.equal(fx.exists("big.bin"), true, "файл вне квоты не удаляется");
});

test("non-git workspace falls back to a tree walk", async () => {
  const fx = fixture({ git: false });
  fx.write("notes.md", "n1");
  fx.write("node_modules/pkg/index.js", "junk");
  const manifest = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  assert.deepEqual(manifest.files, ["notes.md"]);
});

test("budget overrun drops the snapshot instead of stalling the turn", async () => {
  const fx = fixture();
  fx.write("src/a.ts", "a1");

  const manifest = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
    budgetMs: -1,
  });
  assert.equal(manifest, undefined, "нет частичного чекпоинта");
  const leftover = [];
  for (const ws of fs.readdirSync(fx.root)) {
    const wsPath = path.join(fx.root, ws);
    for (const chat of fs.readdirSync(wsPath)) {
      leftover.push(...fs.readdirSync(path.join(wsPath, chat)));
    }
  }
  assert.deepEqual(leftover, [], "наполовину скопированный run убран");
});

test("parallel copy lands every file with its content and the caps intact", async () => {
  const fx = fixture();
  const expected = new Map();
  for (let i = 0; i < 120; i += 1) {
    const rel = `src/m${i % 7}/f${i}.ts`;
    expected.set(rel, `content ${i}`);
    fx.write(rel, `content ${i}`);
  }
  fx.write("big.bin", "x".repeat(PI_CHECKPOINT_MAX_FILE_BYTES + 1));

  const manifest = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  assert.deepEqual(
    [...manifest.files].sort(),
    [".gitignore", ...expected.keys()].sort(),
    "все файлы попали в снапшот"
  );
  assert.deepEqual(manifest.skipped.map((entry) => entry.path), ["big.bin"]);
  const expectedBytes =
    [...expected.values()].reduce((sum, body) => sum + Buffer.byteLength(body), 0) +
    fs.readFileSync(path.join(fx.cwd, ".gitignore")).length;
  assert.equal(manifest.totalBytes, expectedBytes);

  const runDir = path.join(fx.root, fs.readdirSync(fx.root)[0], fx.chatId, "1");
  for (const [rel, body] of expected) {
    assert.equal(fs.readFileSync(path.join(runDir, rel), "utf8"), body, rel);
  }
});

test("two saves pick the same files in the same order", async () => {
  const fx = fixture();
  for (let i = 0; i < 40; i += 1) {
    fx.write(`src/f${i}.ts`, `v${i}`);
  }
  const first = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  const second = await savePiCheckpoint({
    cwd: fx.cwd,
    chatId: fx.chatId,
    root: fx.root,
  });
  assert.deepEqual(first.files, second.files, "параллельный copy детерминирован");
  assert.deepEqual(first.skipped, second.skipped);
});

test("a deleted chat loses its snapshots", async () => {
  const fx = fixture();
  fx.write("a.txt", "1");
  await savePiCheckpoint({ cwd: fx.cwd, chatId: "chat-gone", root: fx.root });
  await savePiCheckpoint({ cwd: fx.cwd, chatId: "chat-live", root: fx.root });

  const removed = await sweepPiCheckpoints({
    root: fx.root,
    deleteChatIds: ["chat-gone"],
  });
  assert.equal(removed, 1);
  const ws = fs.readdirSync(fx.root)[0];
  assert.deepEqual(fs.readdirSync(path.join(fx.root, ws)), ["chat-live"]);
});

test("orphan chats of this workspace go, other workspaces stay", async () => {
  const fx = fixture();
  const otherCwd = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-pi-cp-ws2-"));
  fx.write("a.txt", "1");
  await savePiCheckpoint({ cwd: fx.cwd, chatId: "live-chat", root: fx.root });
  await savePiCheckpoint({ cwd: fx.cwd, chatId: "orphan-chat", root: fx.root });
  await savePiCheckpoint({ cwd: otherCwd, chatId: "orphan-chat", root: fx.root });

  const removed = await sweepPiCheckpoints({
    root: fx.root,
    cwd: fx.cwd,
    liveChatIds: ["live-chat"],
  });
  assert.equal(removed, 1, "только осиротевший чат этого workspace");
  const remaining = [];
  for (const wsKey of fs.readdirSync(fx.root)) {
    for (const chatId of fs.readdirSync(path.join(fx.root, wsKey))) {
      remaining.push(chatId);
    }
  }
  assert.deepEqual(
    remaining.sort(),
    ["live-chat", "orphan-chat"],
    "чужой workspace со своим чатом не тронут"
  );
});

test("the store budget drops the oldest runs and keeps one per chat", async () => {
  const fx = fixture();
  for (const chatId of ["chat-a", "chat-b"]) {
    for (let i = 0; i < 3; i += 1) {
      fx.write("f.txt", "x".repeat(10));
      await savePiCheckpoint({ cwd: fx.cwd, chatId, root: fx.root });
    }
  }

  const removed = await sweepPiCheckpoints({ root: fx.root, budgetBytes: 1 });
  assert.equal(removed, 4, "по последнему run на чат остаётся");
  const ws = fs.readdirSync(fx.root)[0];
  for (const chatId of ["chat-a", "chat-b"]) {
    assert.deepEqual(
      fs.readdirSync(path.join(fx.root, ws, chatId)),
      ["3"],
      `${chatId} держит только свежий run`
    );
  }
});

test("unchanged big files are linked to the previous run, changed ones are copied", async () => {
  const fx = fixture();
  const big = (fill) => Buffer.alloc(PI_CHECKPOINT_LINK_MIN_BYTES, fill);
  fx.write("keep.bin", big(1));
  fx.write("change.bin", big(2));
  fx.write("small.txt", "мелкий файл");
  await savePiCheckpoint({ cwd: fx.cwd, chatId: fx.chatId, root: fx.root });

  fx.write("change.bin", big(3));
  await savePiCheckpoint({ cwd: fx.cwd, chatId: fx.chatId, root: fx.root });

  const ws = fs.readdirSync(fx.root)[0];
  const runFile = (run, rel) =>
    path.join(fx.root, ws, fx.chatId, String(run), rel);
  const sameInode = (rel) =>
    fs.statSync(runFile(1, rel)).ino === fs.statSync(runFile(2, rel)).ino;

  assert.equal(sameInode("keep.bin"), true, "неизменённый большой файл — один inode");
  assert.equal(sameInode("change.bin"), false, "изменённый файл скопирован заново");
  assert.equal(sameInode("small.txt"), false, "мелкие файлы копируются");
  assert.equal(
    fs.readFileSync(runFile(1, "change.bin")).equals(big(2)),
    true,
    "прошлый снапшот не изменился"
  );
  assert.equal(fs.readFileSync(runFile(2, "change.bin")).equals(big(3)), true);
});
