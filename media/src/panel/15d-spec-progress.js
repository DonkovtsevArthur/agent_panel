  /**
   * SDD spec progress widget above the composer (SDD progress ring + counter).
   * Data comes from hidden `.agent-step-spec` holders whose snapshots arrive
   * via the `spec` step (`update_spec_progress` tool) and are persisted in the
   * chat history, so the widget survives reloads and chat switches.
   */
  import { host, t, UI_LANG } from "./01-bootstrap-i18n.js";
  import { composerDockAnchor, composerEl, messagesEl } from "./02-dom-refs.js";
  import { panelState } from "./lib/panel-state.js";
  import { pulseElement } from "./lib/motion.js";

  const SPEC_RING_CIRCUMFERENCE = 2 * Math.PI * 7.5;

  /** @type {any} */
  let specDockEl = null;
  let specDockOpen = false;
  let specDockSyncQueued = false;
  /** User-toggled phase expand state, keyed by phase name. */
  const specPhaseOpen = new Map();

  function ensureSpecDock() {
    if (specDockEl) {
      return specDockEl;
    }
    if (!composerEl || !composerEl.parentNode) {
      return null;
    }
    specDockEl = document.createElement("div");
    specDockEl.id = "specDock";
    specDockEl.className = "spec-dock";
    specDockEl.hidden = true;
    const todoDock = document.getElementById("todoDock");
    const anchor =
      todoDock && todoDock.parentNode === composerEl.parentNode
        ? todoDock
        : composerDockAnchor();
    composerEl.parentNode.insertBefore(specDockEl, anchor);
    specDockEl.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) {
        return;
      }
      if (target.closest(".spec-dock-head")) {
        specDockOpen = !specDockOpen;
        syncSpecDock();
        return;
      }
      const phaseBtn = target.closest(".spec-phase-head");
      if (phaseBtn) {
        const phaseKey = phaseBtn.getAttribute("data-spec-phase") || "";
        const wasOpen = phaseBtn.getAttribute("aria-expanded") === "true";
        specPhaseOpen.set(phaseKey, !wasOpen);
        syncSpecDock();
        return;
      }
      const taskRow = target.closest(".spec-task");
      if (taskRow) {
        const path = taskRow.getAttribute("data-spec-path") || "";
        const line = Number(taskRow.getAttribute("data-spec-line") || "0");
        if (path) {
          host.postMessage(
            line > 0
              ? { type: "openFile", path, line }
              : { type: "openFile", path }
          );
        }
      }
    });
    return specDockEl;
  }

  /** Latest spec snapshot in the visible chat, if any. */
  function findLatestSpecStep() {
    const nodes = messagesEl.querySelectorAll(".agent-step-spec");
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const node = /** @type {any} */ (nodes[i]);
      const snapshot = node.__harborSpecProgress;
      if (
        snapshot &&
        Array.isArray(snapshot.phases) &&
        Number(snapshot.total) > 0
      ) {
        return {
          el: node,
          snapshot,
          status: String(node.dataset.status || "running"),
        };
      }
    }
    return null;
  }

  function specDockState(found) {
    const { el, snapshot, status } = found;
    if (status === "error") {
      return "failed";
    }
    const done = Number(snapshot.done) || 0;
    const total = Number(snapshot.total) || 0;
    if (total > 0 && done >= total) {
      return "done";
    }
    const turns = messagesEl.querySelectorAll(".chat-turn");
    const lastTurn = turns.length ? turns[turns.length - 1] : null;
    const ownTurn = el.closest ? el.closest(".chat-turn") : null;
    const working = Boolean(
      panelState.busy && lastTurn && ownTurn && ownTurn === lastTurn
    );
    return working ? "running" : "stale";
  }

  function findCurrentSpecTask(snapshot) {
    const flat = [];
    for (const phase of snapshot.phases || []) {
      for (const task of phase.tasks || []) {
        flat.push(task);
      }
    }
    return (
      flat.find((task) => task.status === "in_progress") ||
      flat.find((task) => task.status !== "done") ||
      null
    );
  }

  function hideSpecDock() {
    if (!specDockEl) {
      return;
    }
    specDockEl.hidden = true;
    specDockEl.innerHTML = "";
    specDockEl.__harborSpecSig = "";
    specDockEl.__harborSpecDone = undefined;
  }

  function specStatusPill(icon, text, extraClass) {
    const el = document.createElement("span");
    el.className = `spec-dock-status${extraClass || ""}`;
    el.innerHTML =
      `<span class="material-symbols-outlined spec-dock-status-icon" aria-hidden="true">${icon}</span>` +
      `<span class="spec-dock-status-text"></span>`;
    el.querySelector(".spec-dock-status-text").textContent = text;
    return el;
  }

  function buildSpecPanel(snapshot) {
    const panel = document.createElement("div");
    panel.className = "spec-dock-panel";
    panel.hidden = !specDockOpen;
    const phases = Array.isArray(snapshot.phases) ? snapshot.phases : [];
    for (const phase of phases) {
      const tasks = Array.isArray(phase.tasks) ? phase.tasks : [];
      if (!tasks.length) {
        continue;
      }
      let phaseDone = 0;
      for (const task of tasks) {
        if (String(task.status || "") === "done") {
          phaseDone += 1;
        }
      }
      const allDone = phaseDone === tasks.length;
      const phaseName = String(phase.name || "");
      const phaseKey = phaseName || "tasks";
      const expanded = specPhaseOpen.has(phaseKey)
        ? Boolean(specPhaseOpen.get(phaseKey))
        : !allDone;
      const phaseEl = document.createElement("div");
      phaseEl.className = "spec-phase";
      phaseEl.dataset.done = allDone ? "1" : "0";
      const head = document.createElement("button");
      head.type = "button";
      head.className = "spec-phase-head";
      head.dataset.specPhase = phaseKey;
      head.setAttribute("aria-expanded", expanded ? "true" : "false");
      head.innerHTML =
        `<span class="material-symbols-outlined spec-phase-chevron" aria-hidden="true">${expanded ? "expand_more" : "chevron_right"}</span>` +
        `<span class="spec-phase-name"></span>` +
        `<span class="spec-phase-count"></span>` +
        `<span class="spec-phase-bar"><i></i></span>`;
      const nameEl = head.querySelector(".spec-phase-name");
      if (nameEl) {
        nameEl.textContent = phaseName || t("specProgressTasks");
      }
      const countEl = head.querySelector(".spec-phase-count");
      if (countEl) {
        countEl.textContent = `${phaseDone}/${tasks.length}`;
      }
      const barEl = /** @type {HTMLElement} */ (head.querySelector(".spec-phase-bar > i"));
      if (barEl) {
        barEl.style.width = `${Math.round((phaseDone / tasks.length) * 100)}%`;
      }
      phaseEl.appendChild(head);
      if (expanded) {
        for (const task of tasks) {
          const status = String(task.status || "pending");
          const row = document.createElement("button");
          row.type = "button";
          row.className = "spec-task";
          row.dataset.status = status;
          if (snapshot.tasksPath) {
            row.dataset.specPath = String(snapshot.tasksPath);
          }
          if (typeof task.line === "number" && task.line > 0) {
            row.dataset.specLine = String(task.line);
          }
          row.title = t("specProgressOpenTask");
          const icon =
            status === "done"
              ? "check"
              : status === "in_progress"
                ? "progress_activity"
                : "schedule";
          row.innerHTML =
            `<span class="material-symbols-outlined spec-task-icon" aria-hidden="true">${icon}</span>` +
            `<span class="spec-task-id"></span>` +
            `<span class="spec-task-title"></span>`;
          const idEl = row.querySelector(".spec-task-id");
          if (idEl) {
            idEl.textContent = String(task.id || "");
          }
          const titleEl = row.querySelector(".spec-task-title");
          if (titleEl) {
            titleEl.textContent = String(task.title || "");
          }
          phaseEl.appendChild(row);
        }
      }
      panel.appendChild(phaseEl);
    }
    return panel;
  }

  function specDockSignature(dock) {
    const found = findLatestSpecStep();
    if (!found) {
      return "";
    }
    const { snapshot, status } = found;
    const state = specDockState(found);
    const current = findCurrentSpecTask(snapshot);
    return JSON.stringify([
      specDockOpen,
      UI_LANG,
      state,
      status,
      String(snapshot.specId || snapshot.slug || ""),
      Number(snapshot.done) || 0,
      Number(snapshot.total) || 0,
      snapshot.updatedAt || 0,
      current ? [String(current.id || ""), String(current.title || "")] : null,
      [...specPhaseOpen.entries()],
      (snapshot.phases || []).map((phase) => [
        String(phase.name || ""),
        (phase.tasks || []).map((task) => [String(task.id || ""), String(task.status || "")]),
      ]),
    ]);
  }

  function syncSpecDock() {
    const dock = ensureSpecDock();
    if (!dock) {
      return;
    }
    const found = findLatestSpecStep();
    if (!found) {
      hideSpecDock();
      return;
    }
    const { snapshot } = found;
    const state = specDockState(found);
    const label = String(snapshot.specId || snapshot.slug || "");
    const total = Math.max(0, Number(snapshot.total) || 0);
    const done = Math.min(total, Math.max(0, Number(snapshot.done) || 0));
    const pct = total ? Math.round((done / total) * 100) : 0;
    const current = findCurrentSpecTask(snapshot);

    const signature = specDockSignature(dock);
    if (dock.__harborSpecSig === signature && !dock.hidden) {
      return;
    }
    const prevDone = dock.__harborSpecDone;
    dock.__harborSpecSig = signature;
    dock.__harborSpecDone = done;

    const panel = buildSpecPanel(snapshot);

    const head = document.createElement("button");
    head.type = "button";
    head.className = "spec-dock-head";
    head.setAttribute("aria-expanded", specDockOpen ? "true" : "false");
    head.title = snapshot.tasksPath
      ? `${label} · ${snapshot.tasksPath}`
      : label;
    head.innerHTML =
      `<svg class="spec-ring" viewBox="0 0 20 20" aria-hidden="true">` +
      `<circle class="spec-ring-track" cx="10" cy="10" r="7.5"></circle>` +
      `<circle class="spec-ring-val" cx="10" cy="10" r="7.5"></circle>` +
      `</svg>` +
      `<span class="spec-dock-label"></span>` +
      `<span class="spec-dock-counter"></span>` +
      `<span class="material-symbols-outlined spec-dock-chevron" aria-hidden="true">${specDockOpen ? "expand_more" : "expand_less"}</span>`;
    const labelEl = head.querySelector(".spec-dock-label");
    if (labelEl) {
      labelEl.textContent = label;
    }
    const counterEl = head.querySelector(".spec-dock-counter");
    if (counterEl) {
      counterEl.textContent = `${done}/${total} · ${pct}%`;
    }
    const ringVal = head.querySelector(".spec-ring-val");
    if (ringVal) {
      ringVal.setAttribute(
        "stroke-dasharray",
        SPEC_RING_CIRCUMFERENCE.toFixed(2)
      );
      ringVal.setAttribute(
        "stroke-dashoffset",
        (SPEC_RING_CIRCUMFERENCE * (1 - pct / 100)).toFixed(2)
      );
    }

    const row = document.createElement("div");
    row.className = "spec-dock-row";
    row.appendChild(head);
    if (state === "done") {
      row.appendChild(specStatusPill("check_circle", t("specProgressDone"), " is-done"));
    } else if (state === "failed") {
      row.appendChild(specStatusPill("error", t("specProgressFailed"), " spec-dock-stale is-error"));
    } else if (state === "stale") {
      row.appendChild(specStatusPill("pause_circle", t("specProgressIncomplete"), " spec-dock-stale"));
    } else if (current) {
      const currentEl = document.createElement("span");
      currentEl.className = "spec-dock-current";
      currentEl.title = `${String(current.id || "")} — ${String(current.title || "")}`;
      currentEl.innerHTML =
        `<span class="material-symbols-outlined spec-dock-current-icon" aria-hidden="true">progress_activity</span>` +
        `<span class="spec-dock-current-id"></span>` +
        `<span class="spec-dock-current-text"></span>`;
      const curId = currentEl.querySelector(".spec-dock-current-id");
      if (curId) {
        curId.textContent = String(current.id || "");
      }
      const curText = currentEl.querySelector(".spec-dock-current-text");
      if (curText) {
        curText.textContent = String(current.title || "");
      }
      row.appendChild(currentEl);
    }

    dock.innerHTML = "";
    dock.appendChild(panel);
    dock.appendChild(row);
    dock.dataset.state = state;
    dock.classList.toggle("is-open", specDockOpen);
    dock.hidden = false;
    if (typeof prevDone === "number" && done > prevDone) {
      pulseElement(head);
    }
  }

  export function queueSpecDockSync() {
    if (specDockSyncQueued) {
      return;
    }
    specDockSyncQueued = true;
    requestAnimationFrame(() => {
      specDockSyncQueued = false;
      syncSpecDock();
    });
  }

  /**
   * Load-time side effects of 15d-spec-progress.js — called from
   * 23-panel-init.js in MODULES order (module bodies stay side-effect free).
   */
  export function initSpecProgressDock() {
    if (typeof MutationObserver !== "undefined" && messagesEl) {
      new MutationObserver(queueSpecDockSync).observe(messagesEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-status"],
      });
    }
    queueSpecDockSync();
  }
