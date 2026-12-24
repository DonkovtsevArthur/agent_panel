  import { host, t, UI_LANG } from "./01-bootstrap-i18n.js";
  import { gitScreen, openGitBtn } from "./02-dom-refs.js";
  import { showScreen } from "./10-navigation-search.js";
  import { escapeHtml } from "./lib/markdown-prep.js";

  /** @param {string} id */
  function gitEl(id) {
    return /** @type {any} */ (document.getElementById(id));
  }

  /** @type {any} */
  let gitState = null;
  let gitActiveTab = "graph";
  let gitSelectedHash = "";
  let gitStatusIsError = false;
  /** @type {null | (() => void)} */
  let gitPendingConfirm = null;

  const GIT_LANE_COLORS = [
    "#4f9cf9",
    "#e5a23b",
    "#4caf50",
    "#c16cf0",
    "#e5534b",
    "#39c5cf",
  ];
  const GIT_ROW_H = 26;
  const GIT_LANE_W = 14;
  const GIT_PAD_X = 8;

  function gitLaneColor(column) {
    return GIT_LANE_COLORS[Math.abs(Number(column) || 0) % GIT_LANE_COLORS.length];
  }

  function gitShortDate(raw) {
    const d = new Date(String(raw || ""));
    if (Number.isNaN(d.getTime())) {
      return "";
    }
    try {
      return d.toLocaleDateString(UI_LANG === "ru" ? "ru-RU" : "en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  function setGitStatus(text, isError = false) {
    const el = gitEl("gitStatusLine");
    if (!el) {
      return;
    }
    const msg = String(text || "").trim();
    el.textContent = msg;
    el.hidden = !msg;
    el.classList.toggle("is-error", Boolean(isError));
  }

  function updateGitTabs() {
    const root = gitEl("gitScreen");
    if (!root) {
      return;
    }
    root.querySelectorAll(".git-tab").forEach((btn) => {
      btn.classList.toggle(
        "is-active",
        btn.getAttribute("data-git-tab") === gitActiveTab
      );
    });
    const panes = {
      graph: gitEl("gitPaneGraph"),
      files: gitEl("gitPaneFiles"),
      branches: gitEl("gitPaneBranches"),
    };
    Object.keys(panes).forEach((key) => {
      if (panes[key]) {
        panes[key].hidden = key !== gitActiveTab;
      }
    });
  }

  function renderGitGraph() {
    const list = gitEl("gitGraphList");
    if (!list) {
      return;
    }
    const layout =
      (gitState && gitState.layout) || {
        nodes: [],
        edges: [],
        laneRows: [],
        columnCount: 0,
      };
    const nodes = Array.isArray(layout.nodes) ? layout.nodes : [];
    if (!nodes.length) {
      list.innerHTML = `<div class="git-empty">${escapeHtml(t("gitNoCommits"))}</div>`;
      return;
    }
    const columnCount = Math.max(1, Number(layout.columnCount) || 1);
    const svgWidth = Math.max(
      28,
      columnCount * GIT_LANE_W + GIT_PAD_X * 2 - 4
    );
    const edgesByRow = new Map();
    for (const edge of Array.isArray(layout.edges) ? layout.edges : []) {
      const row = Number(edge.fromRow);
      if (!edgesByRow.has(row)) {
        edgesByRow.set(row, []);
      }
      edgesByRow.get(row).push(edge);
    }

    const rows = nodes
      .map((node) => {
        const row = Number(node.row);
        const col = Number(node.column);
        const cx = GIT_PAD_X + col * GIT_LANE_W;
        const laneRow = (layout.laneRows || [])[row];
        const lanes = laneRow && Array.isArray(laneRow.lanes) ? laneRow.lanes : [];
        const parts = [];
        lanes.forEach((expected, lane) => {
          if (!expected) {
            return;
          }
          const x = GIT_PAD_X + lane * GIT_LANE_W;
          const color = gitLaneColor(lane);
          parts.push(
            `<line x1="${x}" y1="0" x2="${x}" y2="${GIT_ROW_H}" stroke="${color}" stroke-width="1.6" stroke-opacity="0.75" />`
          );
        });
        for (const edge of edgesByRow.get(row) || []) {
          const xTo = GIT_PAD_X + Number(edge.toColumn) * GIT_LANE_W;
          if (Number(edge.toColumn) === col) {
            continue;
          }
          parts.push(
            `<path d="M ${cx} 13 C ${cx + (xTo > cx ? 6 : -6)} 13, ${
              xTo + (xTo > cx ? -6 : 6)
            } 13, ${xTo} 13" fill="none" stroke="${gitLaneColor(
              Number(edge.toColumn)
            )}" stroke-width="1.6" stroke-opacity="0.9" />`
          );
        }
        const hasHead =
          Array.isArray(node.refs) &&
          node.refs.some((r) => r && r.kind === "head");
        const headRing = hasHead
          ? ` stroke="var(--vscode-editor-foreground, #ffffff)" stroke-width="1.5"`
          : "";
        parts.push(
          `<circle cx="${cx}" cy="13" r="4.5" fill="${gitLaneColor(col)}"${headRing} />`
        );
        const refsHtml = (Array.isArray(node.refs) ? node.refs : [])
          .map(
            (ref) =>
              `<span class="git-ref git-ref-${escapeHtml(
                String(ref.kind || "other")
              )}">${escapeHtml(String(ref.name || ref.raw || ""))}</span>`
          )
          .join(" ");
        const selected =
          node.hash && node.hash === gitSelectedHash
            ? " is-selected"
            : "";
        const subject = escapeHtml(String(node.subject || ""));
        const meta = [
          String(node.shortHash || String(node.hash || "").slice(0, 7)),
          String(node.author || ""),
          gitShortDate(node.date),
        ]
          .filter(Boolean)
          .map((s) => escapeHtml(s))
          .join(" · ");
        return (
          `<div class="git-graph-row${selected}" data-git-commit="${escapeHtml(
            String(node.hash || "")
          )}" role="button" tabindex="0">` +
          `<svg class="git-graph-svg" width="${svgWidth}" height="${GIT_ROW_H}" viewBox="0 0 ${svgWidth} ${GIT_ROW_H}" aria-hidden="true">${parts.join(
            ""
          )}</svg>` +
          `<div class="git-commit-meta">` +
          `<div class="git-commit-subject">${refsHtml ? `${refsHtml} ` : ""}${subject}</div>` +
          `<div class="git-commit-sub">${meta}</div>` +
          `</div></div>`
        );
      })
      .join("");
    list.innerHTML = rows;
  }

  function gitStatusLabel(file) {
    const status = String((file && file.status) || "  ");
    if (status === "??") {
      return "U";
    }
    const ch = status.trim();
    return ch || "M";
  }

  function buildGitFileTree(files) {
    const root = { dirs: new Map(), files: [] };
    for (const file of files) {
      const parts = String(file.path || "").split("/").filter(Boolean);
      if (!parts.length) {
        continue;
      }
      let node = root;
      for (let i = 0; i < parts.length - 1; i += 1) {
        const dir = parts[i];
        if (!node.dirs.has(dir)) {
          node.dirs.set(dir, { dirs: new Map(), files: [] });
        }
        node = node.dirs.get(dir);
      }
      node.files.push({ file, name: parts[parts.length - 1] });
    }
    return root;
  }

  function renderGitFileTree(node) {
    let html = "";
    for (const [dir, child] of node.dirs) {
      html +=
        `<div class="git-tree-dir">` +
        `<div class="git-tree-dirname"><span class="material-symbols-outlined" aria-hidden="true">folder</span>${escapeHtml(
          dir
        )}</div>` +
        `<div class="git-tree-children">${renderGitFileTree(child)}</div>` +
        `</div>`;
    }
    for (const { file, name } of node.files) {
      const pathAttr = escapeHtml(String(file.path || ""));
      const canStage =
        file.index === " " || file.index === "?" || file.worktree !== " ";
      const canUnstage = file.index !== " " && file.index !== "?";
      const canDiscard = file.worktree !== " " || file.index === "?";
      html +=
        `<div class="git-file-row" data-git-file="${pathAttr}">` +
        `<span class="git-file-status git-file-status-${escapeHtml(
          gitStatusLabel(file)
        )}">${escapeHtml(gitStatusLabel(file))}</span>` +
        `<button type="button" class="git-file-name" data-git-file-open="${pathAttr}" title="${
          file.origPath
            ? `${escapeHtml(String(file.origPath))} → ${pathAttr}`
            : pathAttr
        }">${escapeHtml(name)}</button>` +
        `<span class="git-file-actions">` +
        (canStage
          ? `<button type="button" class="git-file-action" data-git-file-action="stage" data-git-path="${pathAttr}" title="${escapeHtml(
              t("gitStage")
            )}" aria-label="${escapeHtml(t("gitStage"))}"><span class="material-symbols-outlined" aria-hidden="true">add</span></button>`
          : "") +
        (canUnstage
          ? `<button type="button" class="git-file-action" data-git-file-action="unstage" data-git-path="${pathAttr}" title="${escapeHtml(
              t("gitUnstage")
            )}" aria-label="${escapeHtml(t("gitUnstage"))}"><span class="material-symbols-outlined" aria-hidden="true">remove</span></button>`
          : "") +
        (canDiscard
          ? `<button type="button" class="git-file-action" data-git-file-action="discard" data-git-path="${pathAttr}" title="${escapeHtml(
              t("gitDiscard")
            )}" aria-label="${escapeHtml(t("gitDiscard"))}"><span class="material-symbols-outlined" aria-hidden="true">undo</span></button>`
          : "") +
        `</span></div>`;
    }
    return html;
  }

  function renderGitFiles() {
    const treeEl = gitEl("gitFilesTree");
    if (!treeEl) {
      return;
    }
    const files = (gitState && Array.isArray(gitState.files) && gitState.files) || [];
    if (!files.length) {
      treeEl.innerHTML = `<div class="git-empty">${escapeHtml(
        t("gitNoChanges")
      )}</div>`;
      return;
    }
    treeEl.innerHTML = renderGitFileTree(buildGitFileTree(files));
  }

  function renderGitBranches() {
    const list = gitEl("gitBranchList");
    if (!list) {
      return;
    }
    const branches =
      (gitState && Array.isArray(gitState.branches) && gitState.branches) || [];
    if (!branches.length) {
      list.innerHTML = `<div class="git-empty">${escapeHtml(
        t("gitNoBranches")
      )}</div>`;
      return;
    }
    list.innerHTML = branches
      .map((branch) => {
        const name = String(branch.name || "");
        const nameAttr = escapeHtml(name);
        const current = Boolean(branch.current);
        const remote = Boolean(branch.remote);
        const actions = [];
        if (!current && !remote) {
          actions.push(
            `<button type="button" class="text-btn git-branch-btn" data-git-branch-action="checkout" data-git-branch="${nameAttr}">${escapeHtml(
              t("gitCheckout")
            )}</button>`,
            `<button type="button" class="text-btn git-branch-btn" data-git-branch-action="merge" data-git-branch="${nameAttr}">${escapeHtml(
              t("gitMerge")
            )}</button>`,
            `<button type="button" class="text-btn git-branch-btn" data-git-branch-action="rebase" data-git-branch="${nameAttr}">${escapeHtml(
              t("gitRebase")
            )}</button>`,
            `<button type="button" class="text-btn git-branch-btn git-branch-danger" data-git-branch-action="delete" data-git-branch="${nameAttr}">${escapeHtml(
              t("gitDelete")
            )}</button>`
          );
        }
        return (
          `<div class="git-branch-row${current ? " is-current" : ""}">` +
          `<span class="git-branch-name">` +
          (current
            ? `<span class="material-symbols-outlined" aria-hidden="true">check</span>`
            : "") +
          `${nameAttr}` +
          (remote ? ` <span class="git-branch-remote">${escapeHtml(t("gitRemote"))}</span>` : "") +
          `</span>` +
          `<span class="git-branch-upstream">${escapeHtml(
            String(branch.upstream || "")
          )}</span>` +
          `<span class="git-branch-actions">${actions.join("")}</span>` +
          `</div>`
        );
      })
      .join("");
  }

  export function renderGitPanel() {
    const root = gitEl("gitScreen");
    if (!root) {
      return;
    }
    const branchEl = gitEl("gitCurrentBranch");
    if (branchEl) {
      const head = gitState && gitState.head;
      branchEl.textContent = head ? head : t("gitDetachedHead");
    }
    const error = gitState && gitState.error;
    if (error && !gitStatusIsError) {
      setGitStatus(String(error), true);
    }
    renderGitGraph();
    renderGitFiles();
    renderGitBranches();
    updateGitTabs();
  }

  export function applyGitBranch(/** @type {any} */ branch, /** @type {any} */ available) {
    const chip = gitEl("chatGitBranch");
    const nameEl = gitEl("chatGitBranchName");
    const openBtn = gitEl("openGitBtn");
    const name = String(branch || "").trim();
    const hasGit = available !== false;
    if (openBtn) {
      openBtn.hidden = !hasGit;
    }
    if (!chip || !nameEl) {
      return;
    }
    if (!hasGit || !name) {
      chip.hidden = true;
      nameEl.textContent = "";
      return;
    }
    nameEl.textContent = name;
    chip.title = `${t("gitBranchLabel")}: ${name}`;
    chip.setAttribute("aria-label", `${t("gitBranchLabel")}: ${name}`);
    chip.hidden = false;
  }

  export function applyGitPanelData(/** @type {any} */ state) {
    gitState = state || { branches: [], files: [], layout: { nodes: [], edges: [], laneRows: [], columnCount: 0 } };
    if (gitState.head !== undefined || Array.isArray(gitState.branches)) {
      const available =
        !gitState.error ||
        Boolean(gitState.head) ||
        (Array.isArray(gitState.branches) && gitState.branches.length > 0);
      applyGitBranch(gitState.head, available);
    }
    if (gitSelectedHash) {
      const nodes = (gitState.layout && gitState.layout.nodes) || [];
      if (!nodes.some((n) => n && n.hash === gitSelectedHash)) {
        gitSelectedHash = "";
      }
    }
    renderGitPanel();
  }

  export function applyGitCommitDiff(/** @type {any} */ msg) {
    const panel = gitEl("gitDiffPanel");
    const title = gitEl("gitDiffTitle");
    const body = gitEl("gitDiffBody");
    if (!panel || !body) {
      return;
    }
    gitSelectedHash = String((msg && msg.hash) || "");
    if (title) {
      title.textContent = gitSelectedHash.slice(0, 7);
    }
    body.textContent =
      msg && msg.error
        ? `${t("gitDiffError")}: ${msg.error}`
        : String((msg && msg.text) || "");
    panel.hidden = false;
    renderGitGraph();
  }

  export function applyGitOpResult(/** @type {any} */ msg) {
    const action = String((msg && msg.action) || "");
    if (!msg || !msg.ok) {
      gitStatusIsError = true;
      setGitStatus(
        `${t("gitActionFailed")}${action ? ` (${action})` : ""}: ${
          (msg && msg.error) || ""
        }`,
        true
      );
      return;
    }
    gitStatusIsError = false;
    if (action === "commit") {
      const input = gitEl("gitCommitMessage");
      if (input) {
        input.value = "";
      }
    }
    const firstLine = String((msg.output || "").split(/\r?\n/)[0] || "").trim();
    setGitStatus(firstLine || t("gitDone"), false);
  }

  function openGitConfirm(text, run) {
    const modal = gitEl("gitConfirmModal");
    const textEl = gitEl("gitConfirmText");
    if (!modal) {
      if (typeof window !== "undefined" && window.confirm(text)) {
        run();
      }
      return;
    }
    gitPendingConfirm = run;
    if (textEl) {
      textEl.textContent = text;
    }
    modal.hidden = false;
  }

  function closeGitConfirm() {
    const modal = gitEl("gitConfirmModal");
    if (modal) {
      modal.hidden = true;
    }
    gitPendingConfirm = null;
  }

  function requestStage(paths, stage) {
    const list = (Array.isArray(paths) ? paths : []).filter(Boolean);
    if (!list.length) {
      return;
    }
    host.postMessage({ type: "gitStagePaths", paths: list, stage: Boolean(stage) });
  }

  function confirmDiscard(paths) {
    const list = (Array.isArray(paths) ? paths : []).filter(Boolean);
    if (!list.length) {
      return;
    }
    openGitConfirm(
      t("gitConfirmDiscard", list.length),
      () => host.postMessage({ type: "gitDiscardPaths", paths: list })
    );
  }

  function requestBranchAction(action, name) {
    const branch = String(name || "").trim();
    if (!action || !branch) {
      return;
    }
    if (action === "checkout") {
      host.postMessage({ type: "gitCheckoutBranch", name: branch });
    } else if (action === "merge") {
      host.postMessage({ type: "gitMergeBranch", name: branch });
    } else if (action === "rebase") {
      host.postMessage({ type: "gitRebaseBranch", name: branch });
    } else if (action === "delete") {
      openGitConfirm(t("gitConfirmDeleteBranch", branch), () =>
        host.postMessage({ type: "gitDeleteBranch", name: branch })
      );
    }
  }

  export function initGitPanel() {
    const root = gitEl("gitScreen");
    if (!root) {
      return;
    }
    if (openGitBtn) {
      openGitBtn.title = t("git");
      openGitBtn.setAttribute("aria-label", t("git"));
      openGitBtn.addEventListener("click", () => showScreen("git"));
    }
    const titleEl = gitEl("gitScreenTitle");
    if (titleEl) {
      titleEl.textContent = t("git");
    }
    const backBtn = gitEl("gitBackBtn");
    if (backBtn) {
      backBtn.title = t("backToChat");
      backBtn.setAttribute("aria-label", t("backToChat"));
      backBtn.addEventListener("click", () => showScreen("chat"));
    }
    const refreshBtn = gitEl("gitRefreshBtn");
    if (refreshBtn) {
      refreshBtn.title = t("gitRefresh");
      refreshBtn.setAttribute("aria-label", t("gitRefresh"));
      refreshBtn.addEventListener("click", () =>
        host.postMessage({ type: "gitPanelRequest" })
      );
    }

    root.querySelectorAll(".git-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.getAttribute("data-git-tab") || "graph";
        gitActiveTab = tab;
        updateGitTabs();
      });
    });

    const graphList = gitEl("gitGraphList");
    if (graphList) {
      const openCommit = (target) => {
        const row = target && target.closest ? target.closest("[data-git-commit]") : null;
        if (!row) {
          return;
        }
        const hash = row.getAttribute("data-git-commit") || "";
        if (!hash) {
          return;
        }
        gitSelectedHash = hash;
        renderGitGraph();
        host.postMessage({ type: "gitShowCommit", hash });
      };
      graphList.addEventListener("click", (event) => openCommit(event.target));
      graphList.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openCommit(event.target);
        }
      });
    }

    const diffCloseBtn = gitEl("gitDiffCloseBtn");
    if (diffCloseBtn) {
      diffCloseBtn.addEventListener("click", () => {
        const panel = gitEl("gitDiffPanel");
        if (panel) {
          panel.hidden = true;
        }
        gitSelectedHash = "";
        renderGitGraph();
      });
    }

    const resetBtn = gitEl("gitResetBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        const hash = gitSelectedHash;
        const modeEl = gitEl("gitResetMode");
        const mode =
          modeEl && modeEl.value === "soft"
            ? "soft"
            : modeEl && modeEl.value === "mixed"
            ? "mixed"
            : "hard";
        if (!hash) {
          return;
        }
        openGitConfirm(
          t("gitConfirmReset", mode, hash.slice(0, 7)),
          () => host.postMessage({ type: "gitReset", hash, mode })
        );
      });
    }

    const cherryPickBtn = gitEl("gitCherryPickFromDiffBtn");
    if (cherryPickBtn) {
      cherryPickBtn.addEventListener("click", () => {
        const hash = gitSelectedHash;
        if (hash) {
          host.postMessage({ type: "gitCherryPick", hash });
        }
      });
    }

    const filesTree = gitEl("gitFilesTree");
    if (filesTree) {
      filesTree.addEventListener("click", (event) => {
        const target = event.target;
        const openBtn =
          target && target.closest ? target.closest("[data-git-file-open]") : null;
        if (openBtn) {
          const filePath = openBtn.getAttribute("data-git-file-open") || "";
          if (filePath) {
            host.postMessage({ type: "openFile", path: filePath });
          }
          return;
        }
        const actionBtn =
          target && target.closest ? target.closest("[data-git-file-action]") : null;
        if (!actionBtn) {
          return;
        }
        const action = actionBtn.getAttribute("data-git-file-action");
        const filePath = actionBtn.getAttribute("data-git-path") || "";
        if (!filePath) {
          return;
        }
        if (action === "stage") {
          requestStage([filePath], true);
        } else if (action === "unstage") {
          requestStage([filePath], false);
        } else if (action === "discard") {
          confirmDiscard([filePath]);
        }
      });
    }

    const stageAllBtn = gitEl("gitStageAllBtn");
    if (stageAllBtn) {
      stageAllBtn.addEventListener("click", () => {
        const files = (gitState && gitState.files) || [];
        requestStage(
          files.map((f) => f && f.path),
          true
        );
      });
    }
    const unstageAllBtn = gitEl("gitUnstageAllBtn");
    if (unstageAllBtn) {
      unstageAllBtn.addEventListener("click", () => {
        const files = (gitState && gitState.files) || [];
        requestStage(
          files.map((f) => f && f.path),
          false
        );
      });
    }

    const commitBtn = gitEl("gitCommitBtn");
    if (commitBtn) {
      commitBtn.addEventListener("click", () => {
        const input = gitEl("gitCommitMessage");
        const message = String((input && input.value) || "").trim();
        if (!message) {
          setGitStatus(t("gitCommitMessageRequired"), true);
          return;
        }
        host.postMessage({ type: "gitCommit", message });
      });
    }

    const createBranchBtn = gitEl("gitCreateBranchBtn");
    if (createBranchBtn) {
      createBranchBtn.addEventListener("click", () => {
        const input = gitEl("gitNewBranchName");
        const name = String((input && input.value) || "").trim();
        if (!name) {
          setGitStatus(t("gitBranchNameRequired"), true);
          return;
        }
        host.postMessage({ type: "gitCreateBranch", name });
        if (input) {
          input.value = "";
        }
      });
    }

    const branchList = gitEl("gitBranchList");
    if (branchList) {
      branchList.addEventListener("click", (event) => {
        const btn =
          event.target && event.target.closest
            ? event.target.closest("[data-git-branch-action]")
            : null;
        if (!btn) {
          return;
        }
        requestBranchAction(
          btn.getAttribute("data-git-branch-action"),
          btn.getAttribute("data-git-branch")
        );
      });
    }

    const cherryPickBtn2 = gitEl("gitCherryPickBtn");
    if (cherryPickBtn2) {
      cherryPickBtn2.addEventListener("click", () => {
        const input = gitEl("gitCherryPickInput");
        const hash = String((input && input.value) || "").trim();
        if (!hash) {
          setGitStatus(t("gitHashRequired"), true);
          return;
        }
        host.postMessage({ type: "gitCherryPick", hash });
        if (input) {
          input.value = "";
        }
      });
    }

    const mergeBtn = gitEl("gitMergeBtn");
    if (mergeBtn) {
      mergeBtn.addEventListener("click", () => {
        const input = gitEl("gitMergeInput");
        const name = String((input && input.value) || "").trim();
        if (name) {
          host.postMessage({ type: "gitMergeBranch", name });
          input.value = "";
        }
      });
    }
    const rebaseBtn = gitEl("gitRebaseBtn");
    if (rebaseBtn) {
      rebaseBtn.addEventListener("click", () => {
        const input = gitEl("gitRebaseInput");
        const name = String((input && input.value) || "").trim();
        if (name) {
          host.postMessage({ type: "gitRebaseBranch", name });
          input.value = "";
        }
      });
    }

    const pushBtn = gitEl("gitPushBtn");
    if (pushBtn) {
      pushBtn.addEventListener("click", () => {
        const setUpstreamEl = gitEl("gitPushSetUpstream");
        host.postMessage({
          type: "gitPush",
          setUpstream: Boolean(setUpstreamEl && setUpstreamEl.checked),
        });
      });
    }
    const pullBtn = gitEl("gitPullBtn");
    if (pullBtn) {
      pullBtn.addEventListener("click", () =>
        host.postMessage({ type: "gitPull" })
      );
    }
    const fetchBtn = gitEl("gitFetchBtn");
    if (fetchBtn) {
      fetchBtn.addEventListener("click", () =>
        host.postMessage({ type: "gitFetch" })
      );
    }

    const confirmOkBtn = gitEl("gitConfirmOkBtn");
    if (confirmOkBtn) {
      confirmOkBtn.addEventListener("click", () => {
        const run = gitPendingConfirm;
        closeGitConfirm();
        if (run) {
          run();
        }
      });
    }
    const confirmCancelBtn = gitEl("gitConfirmCancelBtn");
    if (confirmCancelBtn) {
      confirmCancelBtn.addEventListener("click", closeGitConfirm);
    }
    const confirmModal = gitEl("gitConfirmModal");
    if (confirmModal) {
      confirmModal.addEventListener("click", (event) => {
        if (event.target && event.target.getAttribute && event.target.getAttribute("data-git-confirm-dismiss") === "1") {
          closeGitConfirm();
        }
      });
    }

    // Static labels (i18n).
    const labels = {
      gitTabGraph: ".git-tab[data-git-tab='graph']",
      gitTabFiles: ".git-tab[data-git-tab='files']",
      gitTabBranches: ".git-tab[data-git-tab='branches']",
      gitStageAll: "#gitStageAllBtn",
      gitUnstageAll: "#gitUnstageAllBtn",
      gitCommit: "#gitCommitBtn",
      gitCreateBranch: "#gitCreateBranchBtn",
      gitMerge: "#gitMergeBtn",
      gitRebase: "#gitRebaseBtn",
      gitCherryPick: "#gitCherryPickBtn",
      gitPush: "#gitPushBtn",
      gitPull: "#gitPullBtn",
      gitFetch: "#gitFetchBtn",
      gitReset: "#gitResetBtn",
      gitConfirmOk: "#gitConfirmOkBtn",
      gitCancel: "#gitConfirmCancelBtn",
      gitConfirmTitle: "#gitConfirmTitle",
    };
    Object.entries(labels).forEach(([key, selector]) => {
      const node = document.querySelector(selector);
      if (node) {
        node.textContent = t(key);
      }
    });
    const placeholders = {
      gitCommitPlaceholder: "#gitCommitMessage",
      gitNewBranchPlaceholder: "#gitNewBranchName",
      gitCherryPickPlaceholder: "#gitCherryPickInput",
      gitMergePlaceholder: "#gitMergeInput",
      gitRebasePlaceholder: "#gitRebaseInput",
    };
    Object.entries(placeholders).forEach(([key, selector]) => {
      const node = document.querySelector(selector);
      if (node) {
        node.setAttribute("placeholder", t(key));
      }
    });
  }
