  /**
   * Worktree Sessions panel UI (SDD-WT-001): chat worktree chip with manual
   * lifecycle actions (open folder / copy path / merge / remove).
   */
  import { host, t } from "./01-bootstrap-i18n.js";
  import { showCopyToast } from "./17-message-render.js";

  /** @param {string} id */
  function wtEl(id) {
    return /** @type {any} */ (document.getElementById(id));
  }

  /** @type {any} */
  let worktreeState = null;
  let worktreeChatId = "";

  function renderWorktreeChip() {
    const root = wtEl("chatWorktree");
    const nameEl = wtEl("chatWorktreeName");
    if (!root || !nameEl) {
      return;
    }
    const state = worktreeState;
    if (!state || !state.branch) {
      root.hidden = true;
      nameEl.textContent = "";
      return;
    }
    const kind = String(state.state || "ready");
    nameEl.textContent = state.branch;
    root.hidden = false;
    root.dataset.state = kind;
    root.title = state.error || state.path || state.branch;
    const copyBtn = wtEl("worktreeCopyBtn");
    const openBtn = wtEl("worktreeOpenBtn");
    const mergeBtn = wtEl("worktreeMergeBtn");
    const removeBtn = wtEl("worktreeRemoveBtn");
    const usable = kind === "ready" || kind === "creating";
    if (openBtn) {
      openBtn.disabled = !usable;
    }
    if (mergeBtn) {
      mergeBtn.disabled = kind !== "ready";
    }
    if (removeBtn) {
      removeBtn.disabled = kind === "removed";
    }
    if (copyBtn) {
      copyBtn.disabled = !state.path;
    }
  }

  /**
   * @param {any} worktree
   * @param {string} [chatId]
   */
  export function applyWorktreeState(worktree, chatId) {
    if (typeof chatId === "string") {
      worktreeChatId = chatId;
    }
    worktreeState = worktree || null;
    renderWorktreeChip();
  }

  /** @param {any} msg */
  export function applyWorktreeResult(msg) {
    if (!msg) {
      return;
    }
    if (msg.worktree !== undefined) {
      applyWorktreeState(msg.worktree, msg.chatId);
    }
    const chatId = String(msg.chatId || worktreeChatId || "");
    if (!msg.ok && msg.needsForce && msg.action === "remove") {
      const confirmed =
        typeof window !== "undefined" &&
        window.confirm(`${t("worktreeRemove")}\n\n${msg.message || ""}\n\n${t("worktreeRemoveDirtyConfirm")}`);
      if (confirmed) {
        host.postMessage({
          type: "worktreeAction",
          chatId,
          action: "remove",
          force: true,
        });
      }
      return;
    }
    if (msg.action === "copyPath" && msg.ok) {
      const text = String(msg.message || "");
      try {
        if (navigator.clipboard && text) {
          void navigator.clipboard.writeText(text);
        }
      } catch {
        /* clipboard unavailable */
      }
      showCopyToast(text || t("worktreeCopied"));
      return;
    }
    const firstLine = String(msg.message || "").split(/\r?\n/)[0];
    if (!msg.ok) {
      showCopyToast(
        `${t("worktreeActionFailed")}: ${firstLine || ""}`
      );
      return;
    }
    if (firstLine) {
      showCopyToast(firstLine);
    }
  }

  export function initWorktreePanel() {
    const root = wtEl("chatWorktree");
    if (!root) {
      return;
    }
    const copyBtn = wtEl("worktreeCopyBtn");
    const openBtn = wtEl("worktreeOpenBtn");
    const mergeBtn = wtEl("worktreeMergeBtn");
    const removeBtn = wtEl("worktreeRemoveBtn");
    const titleEl = root.querySelector(".chat-worktree-label");
    if (titleEl) {
      titleEl.textContent = t("worktreeLabel");
    }
    if (copyBtn) {
      copyBtn.title = t("worktreeCopyPath");
      copyBtn.setAttribute("aria-label", t("worktreeCopyPath"));
      copyBtn.addEventListener("click", () => {
        if (!worktreeState) return;
        host.postMessage({
          type: "worktreeAction",
          chatId: worktreeChatId,
          action: "copyPath",
        });
      });
    }
    if (openBtn) {
      openBtn.title = t("worktreeOpenFolder");
      openBtn.setAttribute("aria-label", t("worktreeOpenFolder"));
      openBtn.addEventListener("click", () => {
        host.postMessage({
          type: "worktreeAction",
          chatId: worktreeChatId,
          action: "openFolder",
        });
      });
    }
    if (mergeBtn) {
      mergeBtn.title = t("worktreeMerge");
      mergeBtn.setAttribute("aria-label", t("worktreeMerge"));
      mergeBtn.addEventListener("click", () => {
        if (!worktreeState) return;
        const base = worktreeState.baseRef || "HEAD";
        const confirmed =
          typeof window !== "undefined" &&
          window.confirm(t("worktreeMergeConfirm", base));
        if (confirmed) {
          host.postMessage({
            type: "worktreeAction",
            chatId: worktreeChatId,
            action: "merge",
          });
        }
      });
    }
    if (removeBtn) {
      removeBtn.title = t("worktreeRemove");
      removeBtn.setAttribute("aria-label", t("worktreeRemove"));
      removeBtn.addEventListener("click", () => {
        if (!worktreeState) return;
        const confirmed =
          typeof window !== "undefined" &&
          window.confirm(t("worktreeRemoveConfirm"));
        if (confirmed) {
          host.postMessage({
            type: "worktreeAction",
            chatId: worktreeChatId,
            action: "remove",
          });
        }
      });
    }
    renderWorktreeChip();
  }
