// Desktop / веб: headless-хост должен принимать вложения из панели —
// байты (input[type=file], drag&drop, вставка из буфера → attachFiles) и
// file://-URI из drop (attachUris). Раньше оба сообщения молча уходили в
// default, и «добавить файл» не работало ни одним способом.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const OUT = path.join(__dirname, "..", "out");
const stub = require(path.join(OUT, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { HeadlessPanelHost } = require(path.join(OUT, "headlessPanelHost.js"));

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-attach-"));
  const emitted = [];
  const host = new HeadlessPanelHost({
    workspaceRoot: dir,
    sessionPath: path.join(dir, "session.json"),
    settingsPath: path.join(dir, "settings.json"),
    emit: (message) => emitted.push(message),
  });
  return { dir, emitted, host };
}

test("attachFiles persists base64 bytes and emits attachmentsAdded", async () => {
  const { dir, emitted, host } = setup();
  try {
    const result = await host.handleWebviewMessage({
      type: "attachFiles",
      files: [
        {
          // attachmentPayload с вебвью приходит без id и storageKey
          kind: "file",
          name: "note.txt",
          mime: "text/plain",
          size: 11,
          dataBase64: Buffer.from("hello harbor").toString("base64"),
        },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.count, 1);
    const added = emitted.find((message) => message.type === "attachmentsAdded");
    assert.ok(added, "host answers with attachmentsAdded");
    assert.equal(added.attachments.length, 1);
    const [att] = added.attachments;
    assert.equal(att.name, "note.txt");
    assert.equal(att.kind, "file");
    assert.ok(att.storageKey, "bytes are persisted to the storage");
    const stored = path.join(
      dir, // storageDir = dirname(settingsPath) = dir
      "storage",
      ...att.storageKey.split("/")
    );
    assert.equal(fs.readFileSync(stored, "utf8"), "hello harbor");
  } finally {
    host.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("attachUris reads dropped file:// URIs inside the workspace", async () => {
  const { dir, emitted, host } = setup();
  try {
    const target = path.join(dir, "dropped.md");
    fs.writeFileSync(target, "# dropped");
    const result = await host.handleWebviewMessage({
      type: "attachUris",
      uris: [`file://${target}`],
    });
    assert.equal(result.ok, true);
    assert.equal(result.count, 1);
    const added = emitted.find((message) => message.type === "attachmentsAdded");
    assert.ok(added);
    assert.equal(added.attachments[0].name, "dropped.md");
    assert.equal(added.attachments[0].path, "dropped.md");
  } finally {
    host.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("attachUris reports attachUrisEmpty so the panel falls back to bytes", async () => {
  const { dir, emitted, host } = setup();
  try {
    const missing = path.join(
      os.tmpdir(),
      `harbor-missing-${process.pid}-${Date.now()}.png`
    );
    const result = await host.handleWebviewMessage({
      type: "attachUris",
      uris: [`file://${missing}`],
      dropId: "drop-1",
    });
    assert.equal(result.ok, true);
    assert.equal(result.count, 0);
    assert.ok(
      !emitted.some((message) => message.type === "attachmentsAdded"),
      "unreadable URI must not add a broken attachment"
    );
    const empty = emitted.find((message) => message.type === "attachUrisEmpty");
    assert.ok(empty);
    assert.equal(empty.dropId, "drop-1");
  } finally {
    host.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
