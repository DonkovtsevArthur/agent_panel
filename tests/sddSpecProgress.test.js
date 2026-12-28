const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const OUT = path.join(root, "out");
const { parseSddTasks, resolveSddSpec } = require(path.join(OUT, "sddSpec.js"));
const {
  createSpecProgressTool,
  resetSpecProgressState,
  SPEC_PROGRESS_STEP_ID,
  SPEC_PROGRESS_TOOL,
} = require(path.join(OUT, "specProgressTool.js"));

function tempWorkspace(tasksMarkdown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harbor-sdd-"));
  const specDir = path.join(dir, "docs", "sdd", "demo-spec");
  fs.mkdirSync(specDir, { recursive: true });
  fs.writeFileSync(path.join(specDir, "tasks.md"), tasksMarkdown, "utf8");
  return dir;
}

const DEMO_TASKS = [
  "# Задачи: Demo Spec",
  "",
  "- **ID:** SDD-DM-001",
  "- **Дата:** 2026-12-28",
  "",
  "## Фазы",
  "",
  "### Phase 0 — Фундамент",
  "",
  "| ID | Задача | Файлы | DoD |",
  "|---|---|---|---|",
  "| T-0.1 | Ввести `src/demo.ts` | `src/demo.ts` | Тесты зелёные |",
  "| T-0.2 | Настроить сборку | `package.json` | Сборка идёт |",
  "",
  "### Phase 1 — UI",
  "",
  "| ID | Задача | Файлы | DoD |",
  "|---|---|---|---|",
  "| T-1.1 | Виджет прогресса | `media/x.js` | Виден в панели |",
  "| T-1.2 | Кнопка закрытия | `media/x.js` | Скрывает виджет |",
  "",
].join("\n");

test("parseSddTasks: phases, tasks, IDs and line numbers", () => {
  const doc = parseSddTasks(DEMO_TASKS);
  assert.equal(doc.specId, "SDD-DM-001");
  assert.equal(doc.title, "Demo Spec");
  assert.equal(doc.total, 4);
  assert.equal(doc.phases.length, 2);
  assert.equal(doc.phases[0].name, "Phase 0 — Фундамент");
  assert.deepEqual(
    doc.phases[0].tasks.map((task) => task.id),
    ["T-0.1", "T-0.2"]
  );
  assert.equal(doc.phases[0].tasks[0].title, "Ввести src/demo.ts");
  assert.equal(doc.phases[0].tasks[0].line, 12);
  assert.equal(doc.phases[1].tasks[1].id, "T-1.2");
});

test("parseSddTasks: bullet checklist tasks", () => {
  const doc = parseSddTasks(
    [
      "# Tasks: Bullet",
      "- **ID:** SDD-B-1",
      "## Шаги",
      "- [ ] T-1 — Первая задача",
      "- [x] T-2: Вторая задача",
    ].join("\n")
  );
  assert.equal(doc.specId, "SDD-B-1");
  assert.equal(doc.title, "Bullet");
  assert.equal(doc.total, 2);
  assert.deepEqual(
    doc.phases[0].tasks.map((task) => task.id),
    ["T-1", "T-2"]
  );
});

const repoWorktreeSpec = path.join(
  root,
  "docs",
  "sdd",
  "worktree-sessions",
  "tasks.md"
);
test(
  "parseSddTasks: repo worktree-sessions tasks.md parses all tasks",
  { skip: !fs.existsSync(repoWorktreeSpec) },
  () => {
    const doc = parseSddTasks(fs.readFileSync(repoWorktreeSpec, "utf8"));
    assert.equal(doc.specId, "SDD-WT-001");
    assert.equal(doc.title, "Worktree Sessions");
    assert.equal(doc.total, 26);
    assert.equal(doc.phases.length, 6);
    assert.equal(doc.phases[0].tasks[0].id, "T-0.1");
  }
);

test("resolveSddSpec: by slug, by SDD-ID and by path", () => {
  const dir = tempWorkspace(DEMO_TASKS);
  try {
    const bySlug = resolveSddSpec(dir, "demo-spec");
    assert.ok(bySlug);
    assert.equal(bySlug.specId, "SDD-DM-001");
    assert.equal(bySlug.tasksRelPath, "docs/sdd/demo-spec/tasks.md");
    const byId = resolveSddSpec(dir, "sdd-dm-001");
    assert.ok(byId);
    assert.equal(byId.slug, "demo-spec");
    const byPath = resolveSddSpec(dir, "docs/sdd/demo-spec/tasks.md");
    assert.ok(byPath);
    assert.equal(resolveSddSpec(dir, "nope"), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("update_spec_progress: emits snapshot, merges partial updates, completes", async () => {
  resetSpecProgressState();
  const dir = tempWorkspace(DEMO_TASKS);
  const events = [];
  try {
    const tool = createSpecProgressTool(
      (config) => config,
      { cwd: dir, emit: (event) => events.push(event) }
    );
    assert.equal(tool.name, SPEC_PROGRESS_TOOL);

    const start = await tool.execute({
      spec: "demo-spec",
      tasks: [{ id: "T-0.1", status: "in_progress" }],
    });
    assert.match(start, /0\/4 done/);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "spec");
    assert.equal(events[0].stepId, SPEC_PROGRESS_STEP_ID);
    assert.equal(events[0].status, "running");
    assert.equal(events[0].specProgress.done, 0);
    assert.equal(events[0].specProgress.total, 4);
    assert.equal(
      events[0].specProgress.phases[0].tasks[0].status,
      "in_progress"
    );

    // Delta update: only the changed tasks; previous statuses are kept.
    const mid = await tool.execute({
      spec: "SDD-DM-001",
      tasks: [
        { id: "t-0.1", status: "done" },
        { id: "T-0.2", status: "done" },
        { id: "T-1.1", status: "in_progress" },
      ],
    });
    assert.match(mid, /2\/4 done/);
    assert.match(mid, /Current: T-1\.1/);
    const midSnap = events[1].specProgress;
    assert.equal(midSnap.done, 2);
    assert.equal(midSnap.phases[0].tasks[0].status, "done");
    assert.equal(midSnap.phases[1].tasks[0].status, "in_progress");
    assert.equal(midSnap.phases[1].tasks[1].status, "pending");

    const unknown = await tool.execute({
      spec: "demo-spec",
      tasks: [{ id: "T-9.9", status: "done" }],
    });
    assert.match(unknown, /Unknown task ids ignored: T-9\.9/);

    const done = await tool.execute({
      spec: "demo-spec",
      tasks: [
        { id: "T-1.1", status: "done" },
        { id: "T-1.2", status: "done" },
      ],
    });
    assert.match(done, /4\/4 done/);
    const last = events[events.length - 1];
    assert.equal(last.status, "done");
    assert.equal(last.specProgress.done, 4);
    assert.equal(last.specProgress.total, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("update_spec_progress: missing spec returns a message, no event", async () => {
  resetSpecProgressState();
  const dir = tempWorkspace(DEMO_TASKS);
  const events = [];
  try {
    const tool = createSpecProgressTool(
      (config) => config,
      { cwd: dir, emit: (event) => events.push(event) }
    );
    const res = await tool.execute({
      spec: "does-not-exist",
      tasks: [{ id: "T-0.1", status: "done" }],
    });
    assert.match(res, /not found/);
    assert.equal(events.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("panel bundle wires the spec progress widget", () => {
  const panel = fs.readFileSync(path.join(root, "media", "panel.js"), "utf8");
  assert.match(panel, /function syncSpecDock\(/);
  assert.match(panel, /function ensureSpecDock\(/);
  assert.match(panel, /queueSpecDockSync\(\);/);
  assert.match(panel, /if \(step\.kind === "spec"\) \{/);
  assert.match(panel, /spec-dock-panel/);
});
