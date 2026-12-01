const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  PI_CHECKPOINT_KEEP_RUNS,
  PI_CHECKPOINT_MAX_FILE_BYTES,
  comparePiChatCheckpoint,
  latestPiCheckpointRunCount,
  savePiCheckpoint,
  restorePiChatCheckpoint,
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
