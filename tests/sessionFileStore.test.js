const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

// harbor-core compiles to its committed `dist/` (npm run build:core) — the
// same entry the JetBrains sidecar ships.
const {
  createFileSessionStore,
} = require("../packages/harbor-core/dist/sessionFileStore.js");

// FR-AUT-10: a successful copy-fallback write must not be declared an error
// because a later `unlink(tmp)` failed — the session IS saved at that point.
test("copy-fallback save survives a failing tmp unlink", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-session-store-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "session.v2.json");
  const store = createFileSessionStore(file);

  const originalRename = fs.promises.rename;
  const originalUnlink = fs.promises.unlink;
  fs.promises.rename = async () => {
    throw new Error("rename denied");
  };
  fs.promises.unlink = async () => {
    throw new Error("unlink denied");
  };
  try {
    await store.save({ hello: "world" });
  } finally {
    fs.promises.rename = originalRename;
    fs.promises.unlink = originalUnlink;
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    hello: "world",
  });
});

// Файл машинный: save() пишет компактный JSON (без отступов) — до 2x меньше
// на диске и дешевле; читается он тем же JSON.parse, старые «pretty»-файлы
// тоже остаются читаемыми.
test("save() пишет компактный JSON, load() читает и его, и старый формат с отступами", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-session-store-compact-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "session.v2.json");
  const store = createFileSessionStore(file);
  const payload = {
    version: 2,
    agents: [{ id: "a1", name: "A", chatIds: ["c1"] }],
    chats: { c1: { id: "c1", title: "t", uiMessages: [{ role: "user", text: "hi" }] } },
    activeChatId: "c1",
  };

  await store.save(payload);
  const raw = fs.readFileSync(file, "utf8");
  assert.equal(raw, JSON.stringify(payload), "save() должен писать компактный JSON");
  assert.ok(!raw.includes("\n"), "в машинном файле не должно быть отступов/переводов строк");
  assert.deepEqual(await store.load(), payload);

  // Обратная совместимость: файл, записанный прежней версией с отступами.
  fs.writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
  assert.deepEqual(await store.load(), payload);
});
