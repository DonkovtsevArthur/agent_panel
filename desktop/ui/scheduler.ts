// Harbor Desktop — планировщик задач (отдельный UI-модуль).
//
// Панель создаёт свой DOM поверх оболочки и общается с хостом теми же
// командами Tauri (в веб-режиме их реализует desktopHost/server.ts):
// scheduler_state / scheduler_save_task / scheduler_describe / ...

export interface SchedulerProjectFolder {
  path: string;
  color?: string;
}

export interface SchedulerUiHost {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  getProjects(): SchedulerProjectFolder[];
  onEvent(name: string, handler: (payload: unknown) => void): void;
}

type TaskAction =
  | {
      type: "prompt";
      prompt: string;
      model?: string;
      agentMode?: string;
      reasoningEffort?: string;
      chatStrategy?: "task-chat" | "new-chat";
    }
  | { type: "shell"; command: string };

type ScheduledTask = {
  id: string;
  name: string;
  projectPath: string;
  enabled: boolean;
  schedule: string;
  timezone?: string;
  action: TaskAction;
  overlapPolicy: "skip" | "queue";
  missedPolicy: "skip" | "run-once";
  timeoutMs?: number;
  templateId?: string;
  createdAt: number;
  updatedAt: number;
  nextRunAt?: number;
  lastRunAt?: number;
  lastRunStatus?: string;
  lastError?: string;
  lastSummary?: string;
  lastDurationMs?: number;
  chatId?: string;
  agentId?: string;
  scheduleDescription?: string;
};

type ScheduledRun = {
  id: string;
  taskId: string;
  taskName: string;
  projectPath: string;
  trigger: "schedule" | "manual";
  status: string;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  summary?: string;
  error?: string;
  output?: string;
};

type Snapshot = {
  tasks: ScheduledTask[];
  runs: ScheduledRun[];
  presets: Array<{ id: string; label: string; cron: string }>;
  templates: Array<{
    id: string;
    label: string;
    description: string;
    schedule: string;
    action: TaskAction;
  }>;
  now: number;
};

type DescribeResult = {
  ok: boolean;
  normalized?: string;
  description?: string;
  nextRuns?: number[];
  error?: string;
};

type SchedulerEventPayload = {
  reason?: string;
  task?: ScheduledTask;
  run?: ScheduledRun;
};

type FormDraft = {
  id?: string;
  name: string;
  projectPath: string;
  enabled: boolean;
  schedule: string;
  action: TaskAction;
  overlapPolicy: "skip" | "queue";
  missedPolicy: "skip" | "run-once";
  timeoutMs?: number;
  templateId?: string;
};

const STATUS_LABELS: Record<string, string> = {
  running: "выполняется",
  success: "успешно",
  error: "ошибка",
  skipped: "пропущено",
  timeout: "таймаут",
  stopped: "остановлено",
};

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function projectName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || path;
}

function formatTime(ts: number | undefined): string {
  if (!ts) return "—";
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

function formatDuration(ms: number | undefined): string {
  if (typeof ms !== "number" || ms < 0) return "";
  if (ms < 1000) return `${ms} мс`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} с`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} мин ${Math.round(seconds % 60)} с`;
}

function statusClass(status: string | undefined): string {
  if (!status) return "is-idle";
  if (status === "success") return "is-success";
  if (status === "running") return "is-running";
  if (status === "skipped" || status === "stopped") return "is-muted";
  return "is-error";
}

function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`desktop scheduler: не найден ${selector}`);
  return el;
}

export function initSchedulerUi(host: SchedulerUiHost): {
  open(): void;
  close(): void;
} {
  let snapshot: Snapshot | null = null;
  let selectedTaskId: string | null = null;
  let filterProject = "";
  let editing: FormDraft | null = null;
  let previewTimer: number | null = null;
  let previewSeq = 0;
  const isTauri = "__TAURI_INTERNALS__" in window;

  const overlay = document.createElement("div");
  overlay.className = "desktop-scheduler-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="desktop-scheduler-dialog" role="dialog" aria-modal="true" aria-label="Планировщик задач">
      <header class="desktop-scheduler-head">
        <div class="desktop-scheduler-head-titles">
          <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
          <div>
            <div class="desktop-scheduler-title">Планировщик задач</div>
            <div class="desktop-scheduler-sub">Задачи выполняются, пока Harbor запущен</div>
          </div>
        </div>
        <div class="desktop-scheduler-head-actions">
          <button type="button" class="desktop-scheduler-btn" id="schedNotifyBtn" hidden></button>
          <button type="button" class="desktop-scheduler-icon-btn" id="schedCloseBtn" aria-label="Закрыть" title="Закрыть">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
      </header>
      <div class="desktop-scheduler-toolbar">
        <button type="button" class="desktop-scheduler-btn desktop-scheduler-btn-primary" id="schedNewBtn">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          <span>Новая задача</span>
        </button>
        <label class="desktop-scheduler-filter">
          <span>Проект:</span>
          <select id="schedFilterProject"></select>
        </label>
      </div>
      <div class="desktop-scheduler-layout">
        <aside class="desktop-scheduler-list" id="schedList" aria-label="Список задач"></aside>
        <main class="desktop-scheduler-content" id="schedContent"></main>
      </div>
    </div>
  `;
  document.body.append(overlay);

  const toastHost = document.createElement("div");
  toastHost.className = "desktop-scheduler-toasts";
  document.body.append(toastHost);

  const closeBtn = q<HTMLButtonElement>(overlay, "#schedCloseBtn");
  const newBtn = q<HTMLButtonElement>(overlay, "#schedNewBtn");
  const notifyBtn = q<HTMLButtonElement>(overlay, "#schedNotifyBtn");
  const filterSelect = q<HTMLSelectElement>(overlay, "#schedFilterProject");
  const listEl = q<HTMLElement>(overlay, "#schedList");
  const contentEl = q<HTMLElement>(overlay, "#schedContent");

  function showToast(title: string, body: string, isError = false): void {
    const toast = document.createElement("div");
    toast.className = `desktop-scheduler-toast${isError ? " is-error" : ""}`;
    toast.innerHTML = `
      <div class="desktop-scheduler-toast-title">${esc(title)}</div>
      <div class="desktop-scheduler-toast-body">${esc(body)}</div>
    `;
    toastHost.append(toast);
    window.setTimeout(() => {
      toast.classList.add("is-hiding");
      window.setTimeout(() => toast.remove(), 300);
    }, 6000);
  }

  function notifySystem(title: string, body: string): void {
    if (isTauri) {
      void host.invoke("scheduler_notify", { title, body }).catch(() => {
        /* системные уведомления недоступны */
      });
      return;
    }
    try {
      const Ctor = (window as unknown as { Notification?: typeof Notification }).Notification;
      if (Ctor && Ctor.permission === "granted") {
        new Ctor(title, { body });
      }
    } catch {
      /* системные уведомления недоступны в этом webview */
    }
  }

  function updateNotifyButton(): void {
    if (isTauri) {
      notifyBtn.hidden = true;
      return;
    }
    const Ctor = (window as unknown as { Notification?: typeof Notification }).Notification;
    if (!Ctor) {
      notifyBtn.hidden = true;
      return;
    }
    notifyBtn.hidden = false;
    if (Ctor.permission === "granted") {
      notifyBtn.textContent = "Уведомления включены";
      notifyBtn.disabled = true;
    } else if (Ctor.permission === "denied") {
      notifyBtn.textContent = "Уведомления запрещены";
      notifyBtn.disabled = true;
    } else {
      notifyBtn.textContent = "Включить уведомления";
      notifyBtn.disabled = false;
    }
  }

  notifyBtn.addEventListener("click", () => {
    const Ctor = (window as unknown as { Notification?: typeof Notification }).Notification;
    if (!Ctor) return;
    void Promise.resolve(Ctor.requestPermission())
      .then(() => updateNotifyButton())
      .catch(() => undefined);
  });

  function projects(): SchedulerProjectFolder[] {
    try {
      return host.getProjects();
    } catch {
      return [];
    }
  }

  function refreshFilterOptions(): void {
    const folders = projects();
    const current = filterProject;
    const options = [
      `<option value="">Все проекты (${folders.length})</option>`,
      ...folders.map(
        (folder) =>
          `<option value="${esc(folder.path)}">${esc(projectName(folder.path))}</option>`,
      ),
    ];
    filterSelect.innerHTML = options.join("");
    filterSelect.value = folders.some((f) => f.path === current) ? current : "";
    if (filterSelect.value !== current) filterProject = filterSelect.value;
  }

  filterSelect.addEventListener("change", () => {
    filterProject = filterSelect.value;
    renderList();
  });

  async function refresh(): Promise<void> {
    try {
      const next = await host.invoke<Snapshot>("scheduler_state");
      snapshot = next;
      refreshFilterOptions();
      renderList();
      if (!editing) renderContent();
    } catch (error) {
      showToast(
        "Планировщик",
        error instanceof Error ? error.message : String(error),
        true,
      );
    }
  }

  function visibleTasks(): ScheduledTask[] {
    if (!snapshot) return [];
    const order = new Map(projects().map((folder, index) => [folder.path, index]));
    return snapshot.tasks
      .filter((task) => !filterProject || task.projectPath === filterProject)
      .sort((a, b) => {
        const oa = order.get(a.projectPath) ?? 999;
        const ob = order.get(b.projectPath) ?? 999;
        if (oa !== ob) return oa - ob;
        if (a.projectPath !== b.projectPath)
          return a.projectPath.localeCompare(b.projectPath);
        return a.createdAt - b.createdAt;
      });
  }

  function renderList(): void {
    const tasks = visibleTasks();
    if (!tasks.length) {
      listEl.innerHTML = `
        <div class="desktop-scheduler-empty">
          <span class="material-symbols-outlined" aria-hidden="true">event_repeat</span>
          <div>Задач пока нет.</div>
          <div class="desktop-scheduler-empty-sub">Создайте задачу или попросите агента: «создавай сводку по будням в 9:00».</div>
        </div>
      `;
      return;
    }
    const folderPaths = new Set(projects().map((folder) => folder.path));
    listEl.innerHTML = tasks
      .map((task) => {
        const active = task.id === selectedTaskId ? " is-selected" : "";
        const missing = folderPaths.has(task.projectPath) ? "" : `<span class="desktop-scheduler-chip is-warn">нет в списке</span>`;
        const status = task.lastRunStatus
          ? `<span class="desktop-scheduler-status ${statusClass(task.lastRunStatus)}">${esc(STATUS_LABELS[task.lastRunStatus] || task.lastRunStatus)}</span>`
          : "";
        const typeLabel = task.action.type === "prompt" ? "Агент" : "Команда";
        return `
          <div class="desktop-scheduler-card${active}" data-task-id="${esc(task.id)}">
            <div class="desktop-scheduler-card-top">
              <label class="desktop-scheduler-switch" title="Включена">
                <input type="checkbox" data-action="toggle" ${task.enabled ? "checked" : ""}>
                <span></span>
              </label>
              <button type="button" class="desktop-scheduler-card-main" data-action="open">
                <span class="desktop-scheduler-card-name">${esc(task.name)}</span>
                <span class="desktop-scheduler-card-meta">
                  <span class="desktop-scheduler-chip">${esc(projectName(task.projectPath))}</span>
                  <span class="desktop-scheduler-chip">${typeLabel}</span>
                  ${missing}
                </span>
                <span class="desktop-scheduler-card-schedule">${esc(task.scheduleDescription || task.schedule)}</span>
              </button>
            </div>
            <div class="desktop-scheduler-card-foot">
              <span class="desktop-scheduler-next">${task.enabled ? `Следующий: ${formatTime(task.nextRunAt)}` : "На паузе"}</span>
              ${status}
              <span class="desktop-scheduler-card-actions">
                <button type="button" class="desktop-scheduler-icon-btn" data-action="run" title="Запустить сейчас" aria-label="Запустить сейчас">
                  <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
                </button>
              </span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  listEl.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("label.desktop-scheduler-switch")) return;
    const card = target.closest<HTMLElement>(".desktop-scheduler-card");
    const actionEl = target.closest<HTMLElement>("[data-action]");
    if (!card || !actionEl) return;
    const taskId = card.dataset.taskId || "";
    const action = actionEl.dataset.action;
    if (action === "open") {
      editing = null;
      selectedTaskId = taskId;
      renderList();
      renderContent();
    } else if (action === "run") {
      void runNow(taskId);
    }
  });

  listEl.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.action !== "toggle") return;
    const card = input.closest<HTMLElement>(".desktop-scheduler-card");
    const taskId = card?.dataset.taskId || "";
    if (!taskId) return;
    void setEnabled(taskId, input.checked);
  });

  async function runNow(taskId: string): Promise<void> {
    try {
      const result = await host.invoke<{ ok?: boolean; skipped?: boolean; queued?: boolean }>(
        "scheduler_run_now",
        { id: taskId },
      );
      if (result?.skipped) {
        showToast("Планировщик", "Предыдущий запуск ещё выполняется.");
      } else if (result?.queued) {
        showToast("Планировщик", "Задача поставлена в очередь.");
      }
      await refresh();
    } catch (error) {
      showToast(
        "Планировщик",
        error instanceof Error ? error.message : String(error),
        true,
      );
    }
  }

  async function setEnabled(taskId: string, enabled: boolean): Promise<void> {
    try {
      await host.invoke("scheduler_set_enabled", { id: taskId, enabled });
      await refresh();
    } catch (error) {
      showToast(
        "Планировщик",
        error instanceof Error ? error.message : String(error),
        true,
      );
      await refresh();
    }
  }

  function selectedTask(): ScheduledTask | undefined {
    return snapshot?.tasks.find((task) => task.id === selectedTaskId);
  }

  function renderContent(): void {
    if (editing) {
      renderEditor();
      return;
    }
    const task = selectedTask();
    if (!task) {
      contentEl.innerHTML = `
        <div class="desktop-scheduler-empty desktop-scheduler-empty--content">
          <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>
          <div>${snapshot?.tasks.length ? "Выберите задачу слева" : "Создайте первую задачу"}</div>
          <div class="desktop-scheduler-empty-sub">Задачи привязаны к папкам проекта из списка слева.</div>
        </div>
      `;
      return;
    }
    const runs = (snapshot?.runs || [])
      .filter((run) => run.taskId === task.id)
      .slice()
      .sort((a, b) => b.startedAt - a.startedAt);
    const actionHtml =
      task.action.type === "prompt"
        ? `
          <div class="desktop-scheduler-kv">
            <div class="desktop-scheduler-k">Промпт</div>
            <pre class="desktop-scheduler-pre">${esc(task.action.prompt)}</pre>
          </div>
          <div class="desktop-scheduler-kv-row">
            <div><span class="desktop-scheduler-k">Модель:</span> ${esc(task.action.model || "по умолчанию")}</div>
            <div><span class="desktop-scheduler-k">Режим:</span> ${esc(task.action.agentMode || "по умолчанию")}</div>
            <div><span class="desktop-scheduler-k">Чат:</span> ${task.action.chatStrategy === "new-chat" ? "новый на каждый запуск" : "выделенный чат задачи"}</div>
          </div>
        `
        : `
          <div class="desktop-scheduler-kv">
            <div class="desktop-scheduler-k">Команда</div>
            <pre class="desktop-scheduler-pre">${esc(task.action.command)}</pre>
          </div>
        `;
    const historyHtml = runs.length
      ? runs
          .map((run) => {
            const duration = formatDuration(run.durationMs);
            const output = run.output
              ? `<details class="desktop-scheduler-run-output"><summary>Вывод</summary><pre>${esc(run.output)}</pre></details>`
              : "";
            return `
              <div class="desktop-scheduler-run">
                <div class="desktop-scheduler-run-head">
                  <span class="desktop-scheduler-status ${statusClass(run.status)}">${esc(STATUS_LABELS[run.status] || run.status)}</span>
                  <span class="desktop-scheduler-run-time">${formatTime(run.startedAt)}</span>
                  <span class="desktop-scheduler-run-meta">${run.trigger === "manual" ? "вручную" : "по расписанию"}${duration ? ` · ${esc(duration)}` : ""}</span>
                  ${
                    run.status === "running"
                      ? `<button type="button" class="desktop-scheduler-link" data-stop-run="${esc(run.id)}">Остановить</button>`
                      : ""
                  }
                </div>
                ${
                  run.summary || run.error
                    ? `<div class="desktop-scheduler-run-summary${run.status === "error" || run.status === "timeout" ? " is-error" : ""}">${esc(run.error || run.summary)}</div>`
                    : ""
                }
                ${output}
              </div>
            `;
          })
          .join("")
      : `<div class="desktop-scheduler-empty-sub">Запусков ещё не было.</div>`;
    contentEl.innerHTML = `
      <div class="desktop-scheduler-detail">
        <div class="desktop-scheduler-detail-head">
          <div>
            <div class="desktop-scheduler-detail-title">${esc(task.name)}</div>
            <div class="desktop-scheduler-detail-sub">${esc(projectName(task.projectPath))} · ${esc(task.projectPath)}</div>
          </div>
          <div class="desktop-scheduler-detail-actions">
            <button type="button" class="desktop-scheduler-btn desktop-scheduler-btn-primary" data-detail-action="run">
              <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
              <span>Запустить сейчас</span>
            </button>
            <button type="button" class="desktop-scheduler-btn" data-detail-action="edit">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
              <span>Изменить</span>
            </button>
            <button type="button" class="desktop-scheduler-btn desktop-scheduler-btn-danger" data-detail-action="delete">
              <span class="material-symbols-outlined" aria-hidden="true">delete</span>
              <span>Удалить</span>
            </button>
          </div>
        </div>
        <div class="desktop-scheduler-section">
          <div class="desktop-scheduler-kv-row">
            <div><span class="desktop-scheduler-k">Расписание:</span> ${esc(task.scheduleDescription || task.schedule)} <code>${esc(task.schedule)}</code></div>
            <div><span class="desktop-scheduler-k">Статус:</span> ${task.enabled ? "включена" : "на паузе"}</div>
            <div><span class="desktop-scheduler-k">Следующий запуск:</span> ${task.enabled ? formatTime(task.nextRunAt) : "—"}</div>
          </div>
          <div class="desktop-scheduler-kv-row">
            <div><span class="desktop-scheduler-k">Если идёт предыдущий:</span> ${task.overlapPolicy === "queue" ? "в очередь" : "пропустить"}</div>
            <div><span class="desktop-scheduler-k">Пропущенный запуск:</span> ${task.missedPolicy === "run-once" ? "выполнить один раз" : "пропустить"}</div>
            ${task.timeoutMs ? `<div><span class="desktop-scheduler-k">Таймаут:</span> ${Math.round(task.timeoutMs / 1000)} с</div>` : ""}
          </div>
        </div>
        <div class="desktop-scheduler-section">
          ${actionHtml}
        </div>
        ${
          task.lastRunAt
            ? `<div class="desktop-scheduler-section">
                <div class="desktop-scheduler-k">Последний запуск</div>
                <div class="desktop-scheduler-last">
                  <span class="desktop-scheduler-status ${statusClass(task.lastRunStatus)}">${esc(STATUS_LABELS[task.lastRunStatus || ""] || task.lastRunStatus || "")}</span>
                  <span>${formatTime(task.lastRunAt)}</span>
                  ${task.lastDurationMs ? `<span>${esc(formatDuration(task.lastDurationMs))}</span>` : ""}
                  <span class="${task.lastError ? "is-error-text" : ""}">${esc(task.lastError || task.lastSummary || "")}</span>
                </div>
              </div>`
            : ""
        }
        <div class="desktop-scheduler-section">
          <div class="desktop-scheduler-k">История запусков</div>
          <div class="desktop-scheduler-history">${historyHtml}</div>
        </div>
      </div>
    `;
    contentEl.querySelectorAll<HTMLButtonElement>("[data-stop-run]").forEach((button) => {
      button.addEventListener("click", () => {
        const runId = button.dataset.stopRun || "";
        void host
          .invoke("scheduler_stop_run", { runId })
          .then(() => refresh())
          .catch((error) =>
            showToast("Планировщик", error instanceof Error ? error.message : String(error), true),
          );
      });
    });
  }

  contentEl.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const actionEl = target.closest<HTMLElement>("[data-detail-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.detailAction;
    const task = selectedTask();
    if (!task) return;
    if (action === "run") {
      void runNow(task.id);
    } else if (action === "edit") {
      editing = draftFromTask(task);
      renderContent();
    } else if (action === "delete") {
      if (!window.confirm(`Удалить задачу «${task.name}»?`)) return;
      void host
        .invoke("scheduler_delete_task", { id: task.id })
        .then(() => {
          selectedTaskId = null;
          return refresh();
        })
        .catch((error) =>
          showToast("Планировщик", error instanceof Error ? error.message : String(error), true),
        );
    }
  });

  function draftFromTask(task: ScheduledTask): FormDraft {
    return {
      id: task.id,
      name: task.name,
      projectPath: task.projectPath,
      enabled: task.enabled,
      schedule: task.schedule,
      action:
        task.action.type === "prompt"
          ? {
              ...task.action,
              prompt: task.action.prompt,
              chatStrategy: task.action.chatStrategy || "task-chat",
            }
          : { ...task.action },
      overlapPolicy: task.overlapPolicy,
      missedPolicy: task.missedPolicy,
      timeoutMs: task.timeoutMs,
      templateId: task.templateId,
    };
  }

  function blankDraft(): FormDraft {
    const folders = projects();
    return {
      name: "",
      projectPath: filterProject || folders[0]?.path || "",
      enabled: true,
      schedule: snapshot?.presets[0]?.cron || "0 9 * * *",
      action: { type: "prompt", prompt: "", chatStrategy: "task-chat" },
      overlapPolicy: "skip",
      missedPolicy: "skip",
    };
  }

  function renderEditor(): void {
    if (!editing) return;
    const draft = editing;
    const folders = projects();
    const presets = snapshot?.presets || [];
    const templates = snapshot?.templates || [];
    const presetMatch = presets.find((preset) => preset.cron === draft.schedule);
    const selectedPreset = presetMatch ? presetMatch.id : "custom";
    const folderOptions = folders
      .map(
        (folder) =>
          `<option value="${esc(folder.path)}"${folder.path === draft.projectPath ? " selected" : ""}>${esc(projectName(folder.path))} — ${esc(folder.path)}</option>`,
      )
      .join("");
    const templateOptions = templates
      .map((tpl) => `<option value="${esc(tpl.id)}">${esc(tpl.label)}</option>`)
      .join("");
    const presetOptions = [
      ...presets.map(
        (preset) =>
          `<option value="${esc(preset.cron)}"${preset.cron === draft.schedule ? " selected" : ""}>${esc(preset.label)}</option>`,
      ),
      `<option value="custom"${selectedPreset === "custom" ? " selected" : ""}>Своё cron-выражение</option>`,
    ].join("");
    const mode = draft.action.type === "prompt" ? draft.action.agentMode || "" : "";
    contentEl.innerHTML = `
      <form class="desktop-scheduler-form" id="schedForm">
        <div class="desktop-scheduler-detail-head">
          <div class="desktop-scheduler-detail-title">${draft.id ? "Редактирование задачи" : "Новая задача"}</div>
          <div class="desktop-scheduler-detail-actions">
            <button type="button" class="desktop-scheduler-btn" id="schedCancelBtn">Отмена</button>
            <button type="submit" class="desktop-scheduler-btn desktop-scheduler-btn-primary">Сохранить</button>
          </div>
        </div>
        ${
          draft.id
            ? ""
            : `<label class="desktop-scheduler-field">
                <span>Шаблон</span>
                <select id="schedTemplate"><option value="">— без шаблона —</option>${templateOptions}</select>
              </label>`
        }
        <label class="desktop-scheduler-field">
          <span>Название</span>
          <input id="schedName" type="text" maxlength="120" value="${esc(draft.name)}" placeholder="Например: Утренняя сводка" required>
        </label>
        <label class="desktop-scheduler-field">
          <span>Проект</span>
          <select id="schedProject" required>${folderOptions || `<option value="">Нет добавленных проектов</option>`}</select>
        </label>
        <div class="desktop-scheduler-field-row">
          <label class="desktop-scheduler-field">
            <span>Тип задачи</span>
            <select id="schedType">
              <option value="prompt"${draft.action.type === "prompt" ? " selected" : ""}>Промпт агенту</option>
              <option value="shell"${draft.action.type === "shell" ? " selected" : ""}>Shell-команда</option>
            </select>
          </label>
          <label class="desktop-scheduler-field">
            <span>Режим (prompt)</span>
            <select id="schedMode">
              <option value=""${mode === "" ? " selected" : ""}>По умолчанию</option>
              <option value="agent"${mode === "agent" ? " selected" : ""}>Agent</option>
              <option value="auto"${mode === "auto" ? " selected" : ""}>Auto</option>
              <option value="plan"${mode === "plan" ? " selected" : ""}>Plan</option>
              <option value="ask"${mode === "ask" ? " selected" : ""}>Ask</option>
            </select>
          </label>
        </div>
        <div id="schedPromptWrap" class="desktop-scheduler-field"${draft.action.type === "prompt" ? "" : " hidden"}>
          <span>Промпт для агента</span>
          <textarea id="schedPrompt" rows="4" placeholder="Что агент должен сделать при запуске?">${esc(draft.action.type === "prompt" ? draft.action.prompt : "")}</textarea>
        </div>
        <div id="schedCommandWrap" class="desktop-scheduler-field"${draft.action.type === "shell" ? "" : " hidden"}>
          <span>Shell-команда (выполняется в папке проекта)</span>
          <input id="schedCommand" type="text" value="${esc(draft.action.type === "shell" ? draft.action.command : "")}" placeholder="git status --short">
        </div>
        <div class="desktop-scheduler-field-row">
          <label class="desktop-scheduler-field">
            <span>Модель (prompt)</span>
            <input id="schedModel" type="text" value="${esc(draft.action.type === "prompt" ? draft.action.model || "" : "")}" placeholder="По умолчанию">
          </label>
          <label class="desktop-scheduler-field">
            <span>Чат</span>
            <select id="schedChatStrategy">
              <option value="task-chat"${draft.action.type !== "prompt" || draft.action.chatStrategy !== "new-chat" ? " selected" : ""}>Выделенный чат задачи (продолжать)</option>
              <option value="new-chat"${draft.action.type === "prompt" && draft.action.chatStrategy === "new-chat" ? " selected" : ""}>Новый чат на каждый запуск</option>
            </select>
          </label>
        </div>
        <div class="desktop-scheduler-field-row">
          <label class="desktop-scheduler-field">
            <span>Расписание (пресет)</span>
            <select id="schedPreset">${presetOptions}</select>
          </label>
          <label class="desktop-scheduler-field">
            <span>Cron-выражение</span>
            <input id="schedSchedule" type="text" value="${esc(draft.schedule)}" placeholder="0 9 * * 1-5" required>
          </label>
        </div>
        <div class="desktop-scheduler-preview" id="schedPreview"></div>
        <div class="desktop-scheduler-field-row">
          <label class="desktop-scheduler-field">
            <span>Если предыдущий запуск ещё идёт</span>
            <select id="schedOverlap">
              <option value="skip"${draft.overlapPolicy === "skip" ? " selected" : ""}>Пропустить</option>
              <option value="queue"${draft.overlapPolicy === "queue" ? " selected" : ""}>Поставить в очередь</option>
            </select>
          </label>
          <label class="desktop-scheduler-field">
            <span>Пропущенный запуск (Harbor был закрыт)</span>
            <select id="schedMissed">
              <option value="skip"${draft.missedPolicy === "skip" ? " selected" : ""}>Пропустить</option>
              <option value="run-once"${draft.missedPolicy === "run-once" ? " selected" : ""}>Выполнить один раз</option>
            </select>
          </label>
        </div>
        <div class="desktop-scheduler-field-row">
          <label class="desktop-scheduler-field">
            <span>Таймаут, секунд (0 — по умолчанию)</span>
            <input id="schedTimeout" type="number" min="0" step="1" value="${draft.timeoutMs ? Math.round(draft.timeoutMs / 1000) : 0}">
          </label>
          <label class="desktop-scheduler-check">
            <input id="schedEnabled" type="checkbox"${draft.enabled ? " checked" : ""}>
            <span>Задача включена</span>
          </label>
        </div>
        <div class="desktop-scheduler-form-error" id="schedFormError" hidden></div>
      </form>
    `;

    const form = q<HTMLFormElement>(contentEl, "#schedForm");
    const nameInput = q<HTMLInputElement>(contentEl, "#schedName");
    const projectSelect = q<HTMLSelectElement>(contentEl, "#schedProject");
    const typeSelect = q<HTMLSelectElement>(contentEl, "#schedType");
    const promptWrap = q<HTMLElement>(contentEl, "#schedPromptWrap");
    const commandWrap = q<HTMLElement>(contentEl, "#schedCommandWrap");
    const promptInput = q<HTMLTextAreaElement>(contentEl, "#schedPrompt");
    const commandInput = q<HTMLInputElement>(contentEl, "#schedCommand");
    const modeSelect = q<HTMLSelectElement>(contentEl, "#schedMode");
    const modelInput = q<HTMLInputElement>(contentEl, "#schedModel");
    const chatSelect = q<HTMLSelectElement>(contentEl, "#schedChatStrategy");
    const presetSelect = q<HTMLSelectElement>(contentEl, "#schedPreset");
    const scheduleInput = q<HTMLInputElement>(contentEl, "#schedSchedule");
    const previewEl = q<HTMLElement>(contentEl, "#schedPreview");
    const overlapSelect = q<HTMLSelectElement>(contentEl, "#schedOverlap");
    const missedSelect = q<HTMLSelectElement>(contentEl, "#schedMissed");
    const timeoutInput = q<HTMLInputElement>(contentEl, "#schedTimeout");
    const enabledInput = q<HTMLInputElement>(contentEl, "#schedEnabled");
    const errorEl = q<HTMLElement>(contentEl, "#schedFormError");

    const syncTypeVisibility = (): void => {
      const isPrompt = typeSelect.value === "prompt";
      promptWrap.hidden = !isPrompt;
      commandWrap.hidden = isPrompt;
      modeSelect.disabled = !isPrompt;
      modelInput.disabled = !isPrompt;
      chatSelect.disabled = !isPrompt;
    };
    syncTypeVisibility();
    typeSelect.addEventListener("change", syncTypeVisibility);

    const presetForSchedule = () =>
      presets.find((preset) => preset.cron === scheduleInput.value.trim());

    let describeSeq = 0;
    const updatePreview = (): void => {
      const schedule = scheduleInput.value.trim();
      const preset = presetForSchedule();
      presetSelect.value = preset ? preset.cron : "custom";
      if (previewTimer) window.clearTimeout(previewTimer);
      previewTimer = window.setTimeout(() => {
        const seq = ++describeSeq;
        previewSeq = seq;
        if (!schedule) {
          previewEl.textContent = "Укажите расписание.";
          previewEl.classList.add("is-error");
          return;
        }
        void host
          .invoke<DescribeResult>("scheduler_describe", { schedule })
          .then((result) => {
            if (seq !== describeSeq || previewSeq !== seq) return;
            if (!result?.ok) {
              previewEl.textContent = result?.error || "Некорректное расписание.";
              previewEl.classList.add("is-error");
              return;
            }
            previewEl.classList.remove("is-error");
            const next = (result.nextRuns || []).map((ts) => formatTime(ts)).join(" · ");
            previewEl.textContent = `${result.description || schedule}${next ? ` — далее: ${next}` : ""}`;
          })
          .catch((error) => {
            if (seq !== describeSeq) return;
            previewEl.textContent = error instanceof Error ? error.message : String(error);
            previewEl.classList.add("is-error");
          });
      }, 250);
    };

    presetSelect.addEventListener("change", () => {
      if (presetSelect.value !== "custom") {
        scheduleInput.value = presetSelect.value;
      }
      updatePreview();
    });
    scheduleInput.addEventListener("input", () => {
      const preset = presetForSchedule();
      presetSelect.value = preset ? preset.cron : "custom";
      updatePreview();
    });

    const templateSelect = contentEl.querySelector<HTMLSelectElement>("#schedTemplate");
    if (templateSelect) {
      templateSelect.addEventListener("change", () => {
        const tpl = templates.find((item) => item.id === templateSelect.value);
        if (!tpl) return;
        if (!nameInput.value.trim()) nameInput.value = tpl.label;
        scheduleInput.value = tpl.schedule;
        typeSelect.value = tpl.action.type;
        if (tpl.action.type === "prompt") {
          promptInput.value = tpl.action.prompt;
          if (tpl.action.model) modelInput.value = tpl.action.model;
          if (tpl.action.agentMode) modeSelect.value = tpl.action.agentMode;
          chatSelect.value = tpl.action.chatStrategy === "new-chat" ? "new-chat" : "task-chat";
        } else {
          commandInput.value = tpl.action.command;
        }
        syncTypeVisibility();
        updatePreview();
      });
    }

    q<HTMLButtonElement>(contentEl, "#schedCancelBtn").addEventListener("click", () => {
      editing = null;
      renderContent();
    });

    const showFormError = (message: string): void => {
      errorEl.textContent = message;
      errorEl.hidden = !message;
    };

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      showFormError("");
      const type = typeSelect.value === "shell" ? "shell" : "prompt";
      const timeoutSeconds = Number(timeoutInput.value);
      const action: TaskAction =
        type === "prompt"
          ? {
              type: "prompt",
              prompt: promptInput.value.trim(),
              ...(modelInput.value.trim() ? { model: modelInput.value.trim() } : {}),
              ...(modeSelect.value ? { agentMode: modeSelect.value } : {}),
              chatStrategy: chatSelect.value === "new-chat" ? "new-chat" : "task-chat",
            }
          : { type: "shell", command: commandInput.value.trim() };
      const task: Record<string, unknown> = {
        ...(draft.id ? { id: draft.id } : {}),
        name: nameInput.value.trim(),
        projectPath: projectSelect.value,
        enabled: enabledInput.checked,
        schedule: scheduleInput.value.trim(),
        action,
        overlapPolicy: overlapSelect.value === "queue" ? "queue" : "skip",
        missedPolicy: missedSelect.value === "run-once" ? "run-once" : "skip",
        ...(Number.isFinite(timeoutSeconds) && timeoutSeconds > 0
          ? { timeoutMs: Math.round(timeoutSeconds * 1000) }
          : {}),
        ...(templateSelect?.value ? { templateId: templateSelect.value } : draft.templateId ? { templateId: draft.templateId } : {}),
      };
      void host
        .invoke<ScheduledTask>("scheduler_save_task", { task })
        .then((saved) => {
          editing = null;
          if (saved?.id) selectedTaskId = saved.id;
          return refresh();
        })
        .catch((error) => {
          showFormError(error instanceof Error ? error.message : String(error));
        });
    });

    updatePreview();
  }

  newBtn.addEventListener("click", () => {
    editing = blankDraft();
    renderContent();
  });

  closeBtn.addEventListener("click", () => close());

  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) close();
  });

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape" && !overlay.hidden) close();
  }
  window.addEventListener("keydown", onKeyDown);

  function open(): void {
    overlay.hidden = false;
    updateNotifyButton();
    refreshFilterOptions();
    void refresh();
  }

  function close(): void {
    overlay.hidden = true;
    editing = null;
  }

  host.onEvent("harbor-scheduler", (raw) => {
    const payload = (raw && typeof raw === "object" ? raw : {}) as SchedulerEventPayload;
    if (payload.reason === "run-finished" && payload.run) {
      const run = payload.run;
      const statusText = STATUS_LABELS[run.status] || run.status;
      const title = `Harbor: ${run.taskName || payload.task?.name || "задача"} — ${statusText}`;
      const body = run.error || run.summary || "";
      const isError = run.status === "error" || run.status === "timeout";
      showToast(title, body, isError);
      notifySystem(title, body);
    }
    void refresh();
  });

  return { open, close };
}
