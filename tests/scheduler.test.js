"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  validateSchedule,
  describeSchedule,
  nextRunAfter,
  nextRuns,
} = require("../out/scheduler/schedule");
const {
  loadSchedulerState,
  saveSchedulerState,
  schedulerFilePath,
  defaultSchedulerState,
} = require("../out/scheduler/store");
const { normalizeTaskInput } = require("../out/scheduler/task");
const { SchedulerService } = require("../out/scheduler/service");
const { createScheduleTaskTool, SCHEDULE_TASK_TOOL } = require("../out/scheduler/agentTool");
const { SCHEDULE_PRESETS, TASK_TEMPLATES } = require("../out/scheduler/presets");

function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `harbor-scheduler-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function waitFor(predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      try {
        const value = predicate();
        if (value) {
          clearInterval(timer);
          resolve(value);
          return;
        }
      } catch (error) {
        clearInterval(timer);
        reject(error);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error("waitFor timeout"));
      }
    }, 10);
  });
}

test("schedule: validates cron, describes in Russian, computes next runs", () => {
  const ok = validateSchedule("0 9 * * 1-5");
  assert.equal(ok.ok, true);
  assert.equal(ok.normalized, "0 9 * * 1-5");
  assert.match(describeSchedule("0 9 * * 1-5"), /09:00/);
  const base = new Date("2026-12-28T10:00:00");
  const next = nextRunAfter("*/5 * * * *", base);
  assert.equal(next, base.getTime() + 5 * 60_000);
  assert.equal(nextRuns("0 9 * * *", base, 3).length, 3);
  const bad = validateSchedule("not a cron");
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Некорректное расписание/);
  const empty = validateSchedule("  ");
  assert.equal(empty.ok, false);
  assert.equal(validateSchedule("99 99 * * *").ok, false);
});

test("presets and templates are valid schedules", () => {
  assert.ok(SCHEDULE_PRESETS.length >= 4);
  for (const preset of SCHEDULE_PRESETS) {
    assert.equal(validateSchedule(preset.cron).ok, true, preset.id);
  }
  assert.ok(TASK_TEMPLATES.length >= 3);
  for (const tpl of TASK_TEMPLATES) {
    assert.equal(validateSchedule(tpl.schedule).ok, true, tpl.id);
  }
});

test("normalizeTaskInput validates fields and projects", () => {
  const base = {
    name: "Утренняя сводка",
    projectPath: "/tmp/project",
    schedule: "0 9 * * 1-5",
    action: { type: "prompt", prompt: "Сделай сводку" },
  };
  const normalized = normalizeTaskInput(base, { registeredProjects: ["/tmp/project"] });
  assert.equal(normalized.name, "Утренняя сводка");
  assert.equal(normalized.action.type, "prompt");
  assert.equal(normalized.action.chatStrategy, "task-chat");
  assert.equal(normalized.overlapPolicy, "skip");
  assert.equal(normalized.missedPolicy, "skip");

  assert.throws(
    () => normalizeTaskInput({ ...base, projectPath: "/tmp/other" }, { registeredProjects: ["/tmp/project"] }),
    /не добавлен/
  );
  assert.throws(() => normalizeTaskInput({ ...base, schedule: "bad" }), /Некорректное расписание/);
  assert.throws(
    () => normalizeTaskInput({ ...base, action: { type: "prompt", prompt: "  " } }),
    /промпт/
  );
  assert.throws(
    () => normalizeTaskInput({ ...base, action: { type: "shell", command: "" } }),
    /команду/i
  );
  const flat = normalizeTaskInput(
    {
      name: "Git",
      projectPath: "/tmp/project",
      schedule: "*/30 * * * *",
      command: "git status --short",
      timeoutMs: 30_000,
    },
    { registeredProjects: null }
  );
  assert.equal(flat.action.type, "shell");
  assert.equal(flat.timeoutMs, 30_000);
});

test("store round-trips scheduler.json and ignores corrupt files", () => {
  const dir = tempDir("store");
  const file = schedulerFilePath(dir);
  assert.deepEqual(loadSchedulerState(file), defaultSchedulerState());
  const state = {
    version: 1,
    tasks: [
      {
        id: "task_1",
        name: "Test",
        projectPath: dir,
        enabled: true,
        schedule: "0 9 * * *",
        action: { type: "shell", command: "echo hi" },
        overlapPolicy: "skip",
        missedPolicy: "skip",
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    runs: [],
  };
  saveSchedulerState(file, state);
  const loaded = loadSchedulerState(file);
  assert.equal(loaded.tasks.length, 1);
  assert.equal(loaded.tasks[0].name, "Test");
  fs.writeFileSync(file, "{not json");
  assert.deepEqual(loadSchedulerState(file), defaultSchedulerState());
});

test("service fires due prompt task, records history and updates next run", async () => {
  const dataDir = tempDir("service");
  const project = tempDir("project");
  let fakeNow = new Date("2026-12-28T09:00:00").getTime();
  const events = [];
  const triggers = [];
  const service = new SchedulerService({
    dataDir,
    getProjects: () => [project],
    triggerPrompt: async (task, run) => {
      triggers.push({ task, run });
      return { ok: true, summary: "Готово", output: "Ответ агента", chatId: "chat_1", agentId: "agent_1" };
    },
    onChange: (payload) => events.push(payload),
    now: () => fakeNow,
    tickMs: 10,
  });
  test.after(() => service.stop());
  service.start();

  const task = service.saveTask({
    name: "Сводка",
    projectPath: project,
    schedule: "*/5 * * * *",
    action: { type: "prompt", prompt: "Сводка по проекту" },
  });
  assert.equal(task.nextRunAt, fakeNow + 5 * 60_000);
  fakeNow += 5 * 60_000 + 500;

  await waitFor(() => triggers.length === 1);
  assert.equal(triggers[0].task.name, "Сводка");
  assert.equal(triggers[0].task.action.prompt, "Сводка по проекту");

  await waitFor(() => {
    const state = service.getState();
    return state.runs.some((run) => run.status === "success");
  });
  const snapshot = service.getState();
  const run = snapshot.runs.find((item) => item.taskId === task.id);
  assert.equal(run.status, "success");
  assert.equal(run.summary, "Готово");
  assert.equal(run.output, "Ответ агента");
  assert.equal(run.chatId, "chat_1");
  const saved = snapshot.tasks.find((item) => item.id === task.id);
  assert.equal(saved.lastRunStatus, "success");
  assert.equal(saved.chatId, "chat_1");
  assert.equal(saved.agentId, "agent_1");
  assert.ok(saved.nextRunAt > fakeNow);
  assert.ok(events.some((event) => event.reason === "run-started"));
  assert.ok(events.some((event) => event.reason === "run-finished"));
});

test("service skips overlap and queues when configured", async () => {
  const dataDir = tempDir("overlap");
  const project = tempDir("project");
  let fakeNow = new Date("2026-12-28T09:00:00").getTime();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const service = new SchedulerService({
    dataDir,
    getProjects: () => [project],
    triggerPrompt: async () => {
      calls += 1;
      if (calls === 1) await gate;
      return { ok: true, summary: "ok" };
    },
    now: () => fakeNow,
    tickMs: 5,
  });
  test.after(() => service.stop());
  service.start();

  const task = service.saveTask({
    name: "Долгая",
    projectPath: project,
    schedule: "0 9 * * *",
    action: { type: "prompt", prompt: "Работай" },
  });
  const first = service.runNow(task.id);
  assert.equal(first.ok, true);
  const second = service.runNow(task.id);
  assert.equal(second.ok, false);
  assert.equal(second.skipped, true);
  await waitFor(() => service.getState().runs.some((run) => run.status === "skipped"));
  const skipped = service.getState().runs.find((run) => run.status === "skipped");
  assert.match(skipped.summary, /выполняется|Пропущено/);
  release();
  await waitFor(() => service.getState().runs.some((run) => run.status === "success"));
  assert.equal(calls, 1);

  // Queue policy: a due schedule tick during an in-flight manual run is queued
  // and starts as soon as the first run finishes.
  let release2;
  const gate2 = new Promise((resolve) => {
    release2 = resolve;
  });
  let queueCalls = 0;
  const data2 = tempDir("queue-data");
  const service2 = new SchedulerService({
    dataDir: data2,
    getProjects: () => [project],
    triggerPrompt: async () => {
      queueCalls += 1;
      if (queueCalls === 1) await gate2;
      return { ok: true, summary: "ok" };
    },
    now: () => fakeNow,
    tickMs: 5,
  });
  test.after(() => service2.stop());
  service2.start();
  const qTask = service2.saveTask({
    name: "Очередь",
    projectPath: project,
    schedule: "*/5 * * * *",
    overlapPolicy: "queue",
    action: { type: "prompt", prompt: "В очереди" },
  });
  const first2 = service2.runNow(qTask.id);
  assert.equal(first2.ok, true);
  fakeNow += 5 * 60_000 + 500;
  await waitFor(() => queueCalls === 1);
  // Give the tick a moment to enqueue the due run while the first is in flight.
  await new Promise((resolve) => setTimeout(resolve, 40));
  release2();
  await waitFor(() => queueCalls === 2, 3000);
  await waitFor(() => {
    const runs = service2.getState().runs.filter((run) => run.taskId === qTask.id);
    return runs.filter((run) => run.status === "success").length === 2;
  });
});

test("service runs shell task and records output", async () => {
  const dataDir = tempDir("shell");
  const project = tempDir("project");
  const service = new SchedulerService({
    dataDir,
    getProjects: () => [project],
    triggerPrompt: async () => {
      throw new Error("shell task must not call prompt trigger");
    },
    tickMs: 10,
  });
  test.after(() => service.stop());
  service.start();
  const task = service.saveTask({
    name: "Echo",
    projectPath: project,
    schedule: "0 9 * * *",
    action: { type: "shell", command: "echo harbor-scheduler-ok" },
  });
  const started = service.runNow(task.id);
  assert.equal(started.ok, true);
  await waitFor(() => {
    const snap = service.getState();
    return snap.runs.some((run) => run.taskId === task.id && run.status === "success");
  });
  const run = service.getState().runs.find((item) => item.taskId === task.id);
  assert.match(run.output, /harbor-scheduler-ok/);
});

test("service marks overdue missed run as skipped unless run-once", async () => {
  const dataDir = tempDir("missed");
  const project = tempDir("project");
  let calls = 0;
  let fakeNow = new Date("2026-12-28T09:00:00").getTime();
  const service = new SchedulerService({
    dataDir,
    getProjects: () => [project],
    triggerPrompt: async () => {
      calls += 1;
      return { ok: true, summary: "ok" };
    },
    now: () => fakeNow,
    tickMs: 10,
  });
  test.after(() => service.stop());
  service.start();
  const skipTask = service.saveTask({
    name: "Пропуск",
    projectPath: project,
    schedule: "*/5 * * * *",
    missedPolicy: "skip",
    action: { type: "prompt", prompt: "x" },
  });
  const runOnceTask = service.saveTask({
    name: "Догнать",
    projectPath: project,
    schedule: "*/5 * * * *",
    missedPolicy: "run-once",
    action: { type: "prompt", prompt: "y" },
  });
  // Jump far past both nextRunAt values (Harbor was closed).
  fakeNow += 60 * 60_000;
  await waitFor(() => calls >= 1);
  await waitFor(() => service.getState().runs.some((run) => run.taskId === runOnceTask.id && run.status === "success"));
  await waitFor(() => service.getState().runs.some((run) => run.taskId === skipTask.id && run.status === "skipped"));
  assert.equal(calls, 1);
});

test("service toggles and deletes tasks", () => {
  const dataDir = tempDir("crud");
  const project = tempDir("project");
  const service = new SchedulerService({
    dataDir,
    getProjects: () => [project],
    triggerPrompt: async () => ({ ok: true }),
    tickMs: 1000,
  });
  const task = service.saveTask({
    name: "CRUD",
    projectPath: project,
    schedule: "0 9 * * *",
    action: { type: "prompt", prompt: "x" },
  });
  const disabled = service.setEnabled(task.id, false);
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.nextRunAt, undefined);
  const enabled = service.setEnabled(task.id, true);
  assert.equal(enabled.enabled, true);
  assert.ok(enabled.nextRunAt > 0);
  service.deleteTask(task.id);
  assert.equal(service.getState().tasks.length, 0);
  assert.equal(service.getState().runs.filter((run) => run.taskId === task.id).length, 0);
  service.stop();
});

test("agent tool schedule_task creates a task from a preset id", async () => {
  const dir = tempDir("tool");
  const schedulerPath = schedulerFilePath(dir);
  const project = tempDir("project");
  let registered;
  const createTool = (config) => {
    registered = config;
    return config;
  };
  createScheduleTaskTool(createTool, {
    schedulerPath,
    projectPath: project,
    defaultModel: "gpt-test",
    defaultAgentMode: "agent",
  });
  assert.equal(registered.name, SCHEDULE_TASK_TOOL);
  const ok = await registered.execute({
    name: "Утренняя сводка",
    schedule: "weekdays-9",
    prompt: "Сделай сводку",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.task.type, "prompt");
  assert.equal(ok.task.schedule, "0 9 * * 1-5");
  const state = loadSchedulerState(schedulerPath);
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].action.model, "gpt-test");
  assert.equal(state.tasks[0].action.agentMode, "agent");
  assert.equal(state.tasks[0].projectPath, project);
  const bad = await registered.execute({
    name: "Плохая",
    schedule: "nope",
    prompt: "x",
  });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Некорректное расписание/);
  const shell = await registered.execute({
    name: "Git status",
    schedule: "*/30 * * * *",
    command: "git status --short",
  });
  assert.equal(shell.ok, true);
  assert.equal(shell.task.type, "shell");
  assert.equal(loadSchedulerState(schedulerPath).tasks.length, 2);
});


test("desktop web host exposes scheduler RPC and runs a prompt task via sidecar", async () => {
  const fsx = require("node:fs");
  const { startDesktopWebServer } = require("../out/desktopHost/server");
  const dataDir = tempDir("web-data");
  const project = fsx.realpathSync(tempDir("web-project"));
  fsx.writeFileSync(
    path.join(dataDir, "projects.json"),
    JSON.stringify({
      active: project,
      folders: [{ path: project, expanded: true, color: "" }],
    }),
  );
  const runtimeDir = tempDir("web-runtime");
  fsx.writeFileSync(
    path.join(runtimeDir, "harborSidecar.js"),
    `const fs = require("fs");
const path = require("path");
fs.writeFileSync(path.join(__dirname, "seen-scheduler-env.txt"), String(process.env.HARBOR_SCHEDULER_PATH || ""));
let buf = "";
process.stdin.on("data", (chunk) => {
  buf += chunk.toString("utf8");
  let idx;
  while ((idx = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const req = JSON.parse(line);
    if (req.method === "scheduler.turn") {
      process.stdout.write(JSON.stringify({
        jsonrpc: "2.0",
        id: req.id,
        result: {
          ok: true,
          chatId: "chat_web_1",
          agentId: "agent_web_1",
          assistantText: "Готово от агента через web"
        }
      }) + "\\n");
    }
  }
});
`,
  );
  const staticDir = tempDir("web-static");
  fsx.writeFileSync(path.join(staticDir, "index.html"), "<!doctype html><html><body>desktop</body></html>");
  fsx.writeFileSync(path.join(staticDir, "desktop.js"), "");
  const server = await startDesktopWebServer({ staticDir, runtimeDir, dataDir });
  try {
    const url = new URL(server.url);
    const cookie = `harbor_desktop_token=${url.searchParams.get("token")}`;
    const rpc = async (cmd, body = {}) => {
      const response = await fetch(`${url.origin}/rpc/${cmd}`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return response.json();
    };
    const state = await rpc("scheduler_state");
    assert.equal(state.ok, true);
    assert.ok(Array.isArray(state.result.presets));
    assert.ok(Array.isArray(state.result.templates));

    const desc = await rpc("scheduler_describe", { schedule: "0 9 * * 1-5" });
    assert.equal(desc.ok, true);
    assert.equal(desc.result.ok, true);
    assert.match(desc.result.description, /09:00/);
    assert.equal(desc.result.nextRuns.length, 3);

    const saved = await rpc("scheduler_save_task", {
      task: {
        name: "Web сводка",
        projectPath: project,
        schedule: "*/5 * * * *",
        action: { type: "prompt", prompt: "Сводка" },
      },
    });
    assert.equal(saved.ok, true);
    assert.ok(saved.result.id);
    const taskId = saved.result.id;

    const started = await rpc("scheduler_run_now", { id: taskId });
    assert.equal(started.ok, true);
    assert.equal(started.result.ok, true);
    let run;
    for (let i = 0; i < 100; i++) {
      const snap = await rpc("scheduler_state");
      run = snap.result.runs.find((item) => item.taskId === taskId && item.status === "success");
      if (run) break;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.ok(run, "run should finish");
    assert.equal(run.chatId, "chat_web_1");
    assert.equal(run.agentId, "agent_web_1");
    assert.match(run.summary, /Готово от агента/);
    const seenEnv = fsx.readFileSync(path.join(runtimeDir, "seen-scheduler-env.txt"), "utf8");
    assert.equal(seenEnv, schedulerFilePath(dataDir));

    const disabled = await rpc("scheduler_set_enabled", { id: taskId, enabled: false });
    assert.equal(disabled.ok, true);
    assert.equal(disabled.result.enabled, false);
    const removed = await rpc("scheduler_delete_task", { id: taskId });
    assert.equal(removed.ok, true);
  } finally {
    await server.close();
  }
});

test("tauri scheduler bridge handles RPC and trigger round-trip", async () => {
  const { spawn } = require("node:child_process");
  const readline = require("node:readline");
  const dataDir = tempDir("bridge");
  const project = tempDir("bridge-project");
  fs.writeFileSync(
    path.join(dataDir, "projects.json"),
    JSON.stringify({ active: project, folders: [{ path: project, expanded: true, color: "" }] }),
  );
  const child = spawn(
    process.execPath,
    [path.join(__dirname, "..", "out", "schedulerBridge.js"), "--data-dir", dataDir],
    { stdio: ["pipe", "pipe", "pipe"] }
  );
  const lines = [];
  const waiters = [];
  const rl = readline.createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    const message = JSON.parse(line);
    lines.push(message);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].predicate(message)) {
        const waiter = waiters.splice(i, 1)[0];
        waiter.resolve(message);
      }
    }
  });
  const waitMessage = (predicate, timeoutMs = 3000) =>
    new Promise((resolve, reject) => {
      const existing = lines.find(predicate);
      if (existing) return resolve(existing);
      const waiter = { predicate, resolve };
      waiters.push(waiter);
      setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        reject(new Error("bridge timeout"));
      }, timeoutMs).unref?.();
    });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  let nextId = 0;
  const rpc = async (method, params = {}) => {
    const id = ++nextId;
    send({ id, method, params });
    const reply = await waitMessage((message) => message.id === id);
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  };
  test.after(() => {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
  });
  await waitMessage((message) => message.event === "ready");
  const desc = await rpc("scheduler_describe", { schedule: "0 9 * * *" });
  assert.equal(desc.ok, true);
  const saved = await rpc("scheduler_save_task", {
    task: {
      name: "Bridge prompt",
      projectPath: project,
      schedule: "*/5 * * * *",
      action: { type: "prompt", prompt: "Работай" },
    },
  });
  const started = await rpc("scheduler_run_now", { id: saved.id });
  assert.equal(started.ok, true);
  const trigger = await waitMessage((message) => message.event === "trigger");
  assert.equal(trigger.task.name, "Bridge prompt");
  assert.equal(trigger.task.action.prompt, "Работай");
  send({
    type: "triggerResult",
    requestId: trigger.requestId,
    result: { ok: true, summary: "Готово", output: "Ответ", chatId: "chat_bridge", agentId: "agent_bridge" },
  });
  await waitMessage(
    (message) => message.event === "changed" && message.payload?.reason === "run-finished"
  );
  const state = await rpc("scheduler_state");
  const run = state.runs.find((item) => item.taskId === saved.id && item.status === "success");
  assert.ok(run);
  assert.equal(run.chatId, "chat_bridge");
  assert.equal(run.output, "Ответ");
});
