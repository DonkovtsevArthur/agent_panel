const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.join(__dirname, "..");
const out = path.join(root, "out");

// verifyEditsTool pulls in turnContext, which requires `vscode` at load time.
const stub = require(path.join(out, "vscodeHeadlessStub.js"));
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return stub;
  return originalLoad.call(this, request, ...rest);
};

const { withTodoStepEmitter, emitTodoStep } = require(
  path.join(out, "todoStepContext.js")
);
const {
  withTurnEditedPaths,
  noteTurnEditedPath,
  getTurnEditedPaths,
} = require(path.join(out, "verifyEditsTool.js"));
const {
  withInspectableImages,
  getInspectableImages,
} = require(path.join(out, "inspectImagesContext.js"));
const { withChildTurnScope } = require(path.join(out, "childTurnScope.js"));

test("child turn scope isolates todo emitter and edited paths from the parent", async () => {
  const parentSteps = [];
  const childSteps = [];
  const parentPaths = new Set();

  await withTodoStepEmitter(
    (step) => parentSteps.push(step),
    () =>
      withTurnEditedPaths(parentPaths, async () => {
        await withChildTurnScope(
          "sub-1",
          (step) => childSteps.push(step),
          async () => {
            emitTodoStep({
              stepId: "todo-plan",
              kind: "todo",
              name: "update_todo",
              status: "running",
            });
            noteTurnEditedPath("child-only.ts");
            assert.deepEqual(getTurnEditedPaths(), ["child-only.ts"]);
            assert.deepEqual(getInspectableImages(), []);
          }
        );
        // Parent scopes untouched by anything the child did.
        assert.equal(parentSteps.length, 0);
        assert.equal(parentPaths.size, 0);
        assert.deepEqual(getTurnEditedPaths(), []);
      })
  );

  assert.equal(parentSteps.length, 0);
  assert.equal(childSteps.length, 1);
  assert.equal(childSteps[0].stepId, "todo-plan");
  assert.equal(parentPaths.size, 0);
});

test("child turn scope hides parent inspectable images from the child", async () => {
  await withInspectableImages(
    ["data:image/png;base64,AAAA"],
    async () => {
      assert.deepEqual(getInspectableImages(), [
        "data:image/png;base64,AAAA",
      ]);
      await withChildTurnScope("sub-2", () => {}, async () => {
        assert.deepEqual(getInspectableImages(), []);
      });
      assert.deepEqual(getInspectableImages(), [
        "data:image/png;base64,AAAA",
      ]);
    }
  );
});

test("parent edits stay invisible inside a child scope", async () => {
  const parentPaths = new Set(["parent-only.ts"]);
  await withTurnEditedPaths(parentPaths, async () => {
    await withChildTurnScope("sub-3", () => {}, async () => {
      assert.deepEqual(getTurnEditedPaths(), []);
      noteTurnEditedPath("child.ts");
      assert.deepEqual(getTurnEditedPaths(), ["child.ts"]);
    });
    assert.deepEqual([...parentPaths], ["parent-only.ts"]);
  });
});

test("spawn_agent wraps child.session.prompt in the child turn scope", () => {
  const src = fs.readFileSync(
    path.join(root, "src/runtime/piTurnRunner.ts"),
    "utf8"
  );
  assert.match(src, /from "\.\.\/childTurnScope"/);
  assert.match(
    src,
    /withChildTurnScope\(\s*[^,]+,\s*[^,]+,\s*\(\)\s*=>\s*child!?\.session\.prompt\(task\)/
  );
});
