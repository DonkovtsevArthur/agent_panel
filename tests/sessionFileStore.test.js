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
