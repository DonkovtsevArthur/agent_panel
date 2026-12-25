  import { panelState } from "./lib/panel-state.js";
  import { host, t } from "./01-bootstrap-i18n.js";
  import { chatSearchInput, messagesEl, promptEl } from "./02-dom-refs.js";
  import { harborHostAvailable } from "./06-jetbrains-polyfills.js";
  import { renderMessageAttachments } from "./07-composer-dom.js";
  import { assistantActionsHtml, canRegenerate, currentChatTurnEl, ensureChatTurn, focusEditingInput, keepStatusAtEnd, modeDisplayName, modelDisplayName, refreshEditingAttachmentsPreview, resetChatTurns, restoreAgentStatus, restoreChatScroll, scrollToBottom, startChatTurn, trySubmitEditedUserMessageFromPointer } from "./08-scroll-and-turns.js";
  import { appendToolToGroup, applyRunDurationToTimeline, formatToolLine, sealToolGroups, upsertReasoning } from "./09-timeline-tools.js";
  import { applyInChatSearchHighlights, chatSearchOpen } from "./10-navigation-search.js";
  import { applyModeAccentToElement } from "./13-settings-persist-modes.js";
  import { shortModelChip } from "./14-agents-archive.js";
  import { appendReview, looksLikePlanImplementDisplay, parseReviewData, stripPlanImplementWrapper, syncComposerPlanFromCache, syncComposerScmFromCache } from "./15-plan-build-scm.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { animateOut, beginMotionBatch, endMotionBatch, prefersReducedMotion } from "./lib/motion.js";
  import { extractUserFileChips, linkifyPlainText, maybeStripTodoPlanText, renderInlineMarkdown } from "./16-render-utils.js";
  import { clampReasonLevel, defaultReasonForModel, modelSupportsReasoning, normalizeAgentModeUi, reasonLevelLabel, selectedModelId } from "./18-pickers-and-send.js";
  import { activeAgentId, agentsData } from "./20-message-router.js";
  import { maybeCollapseLongUserMessage, maybeInsertTimeSeparator, paintAssistantMeta } from "./21-feed-ux.js";
  export let restoringChatScroll = false;

  let copyToastEl = null;
  let copyToastTimer = null;
  let copyToastToken = 0;

  /* Streaming typewriter: markdown is re-rendered from a growing prefix of the
     accumulated raw text, so text appears character-by-character (~30fps for
     short/medium answers, slower for huge ones) instead of 100ms jumps. */
  const STREAM_TYPE_STATES = new WeakMap();
  const STREAM_FIRST_VISIBLE_CHARS = 10;
  const STREAM_BASE_CHARS_PER_SEC = 52;
  const STREAM_FAST_CHARS_PER_SEC = 220;
  const STREAM_HUGE_CHARS_PER_SEC = 420;

  function streamRenderInterval(rawLength) {
    if (rawLength > 12000) {
      return 100;
    }
    if (rawLength > 4000) {
      return 66;
    }
    if (rawLength > 2000) {
      return 40;
    }
    return 24;
  }

  /** Softly highlight the newest ~2 words so the typing edge is visible. */
  function decorateStreamTail(body) {
    if (!body) {
      return;
    }
    const walker = document.createTreeWalker(body, 4);
    const textNodes = [];
    let node = walker.nextNode();
    while (node) {
      textNodes.push(node);
      node = walker.nextNode();
    }
    for (let i = textNodes.length - 1; i >= 0; i -= 1) {
      const textNode = textNodes[i];
      const value = textNode.nodeValue || "";
      if (!value.trim()) {
        continue;
      }
      const parent = textNode.parentElement;
      if (
        !parent ||
        parent.closest(".md-pre-wrap, pre, code, .md-pre-meta, .md-pre-tools")
      ) {
        continue;
      }
      let idx = value.length;
      let words = 0;
      while (idx > 0 && words < 2) {
        while (idx > 0 && /\s/.test(value[idx - 1])) {
          idx -= 1;
        }
        while (idx > 0 && !/\s/.test(value[idx - 1])) {
          idx -= 1;
        }
        words += 1;
      }
      const start = Math.max(idx, value.length - 32);
      const tailText = value.slice(start);
      if (!tailText) {
        return;
      }
      const prefix = value.slice(0, start);
      if (prefix) {
        parent.insertBefore(document.createTextNode(prefix), textNode);
      }
      const span = document.createElement("span");
      span.className = "harbor-stream-tail";
      span.textContent = tailText;
      parent.replaceChild(span, textNode);
      return;
    }
  }

  const STREAM_EDGE_BLOCKS = "p, .md-p, h1, h2, h3, h4, h5, h6, .md-h, .md-quote";

  /** Last item of a list, descending into the last nested list when present. */
  function lastListItem(list) {
    const items = Array.from(list.children).filter((child) => child.tagName === "LI");
    const item = items[items.length - 1];
    if (!item) {
      return null;
    }
    const nested = Array.from(item.children).filter(
      (child) => child.tagName === "UL" || child.tagName === "OL"
    );
    return nested.length ? lastListItem(nested[nested.length - 1]) || item : item;
  }

  /**
   * Mark the single block where the typing edge is (the caret is CSS ::after on
   * `.harbor-stream-edge`). Without the mark every paragraph and every list got
   * its own blinking blue bar while the answer streamed.
   */
  function decorateStreamEdge(body) {
    if (!body) {
      return;
    }
    for (const prev of body.querySelectorAll(".harbor-stream-edge")) {
      prev.classList.remove("harbor-stream-edge");
    }
    const children = Array.from(body.children);
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const child = children[i];
      let edge = null;
      if (child.matches("ul, ol")) {
        edge = lastListItem(child);
      } else if (child.matches(STREAM_EDGE_BLOCKS)) {
        edge = child;
      }
      if (edge) {
        edge.classList.add("harbor-stream-edge");
        return;
      }
    }
  }

  function stopAssistantStreaming(el) {
    if (!el) {
      return;
    }
    const state = STREAM_TYPE_STATES.get(el);
    if (state) {
      STREAM_TYPE_STATES.delete(el);
      if (state.raf && typeof cancelAnimationFrame === "function") {
        try {
          cancelAnimationFrame(state.raf);
        } catch {
          /* ignore */
        }
      }
      state.raf = 0;
    }
    try {
      el.classList.remove("is-streaming");
    } catch {
      /* ignore */
    }
  }

  function renderStreamingPrefix(el, state, shown) {
    if (!state.body) {
      return;
    }
    const len = Math.max(0, Math.min(state.raw.length, Math.floor(shown)));
    if (len === state.renderedLen && state.raw === state.renderedRaw) {
      return;
    }
    state.renderedLen = len;
    state.renderedRaw = state.raw;
    state.body.innerHTML = renderInlineMarkdown(state.raw.slice(0, len));
    decorateStreamTail(state.body);
    decorateStreamEdge(state.body);
    if (panelState.stickToBottom) {
      scrollToBottom();
    }
  }

  function streamTypeTick(el, state, ts) {
    state.raf = 0;
    if (!el || !el.isConnected) {
      stopAssistantStreaming(el);
      return;
    }
    if (!state.body) {
      state.body = el.querySelector(".msg-body");
      if (!state.body) {
        stopAssistantStreaming(el);
        return;
      }
    }
    const dt = state.lastTs
      ? Math.min(0.05, Math.max(0.001, (ts - state.lastTs) / 1000))
      : 0.016;
    state.lastTs = ts;
    const backlog = state.targetLen - state.shown;
    if (backlog <= 0) {
      if (state.finishing) {
        state.body.innerHTML = renderInlineMarkdown(state.raw);
        stopAssistantStreaming(el);
        return;
      }
      if (state.renderedLen < state.targetLen || state.renderedRaw !== state.raw) {
        state.shown = state.targetLen;
        renderStreamingPrefix(el, state, state.shown);
      }
      state.lastTs = 0;
      return;
    }
    // Deliberate typing cadence: ~52 chars/s for normal stream, gently faster
    // only when a large backlog builds up. A small wobble keeps it human.
    let speed = STREAM_BASE_CHARS_PER_SEC;
    if (state.finishing) {
      if (backlog > 16000) {
        // Only a truly huge burst is settled instantly — a gateway that
        // buffers the whole answer still gets the typewriter (bounded ~1.5s).
        state.body.innerHTML = renderInlineMarkdown(state.raw);
        stopAssistantStreaming(el);
        return;
      }
      speed = Math.max(180, Math.min(8000, backlog / 1.4));
    } else if (backlog > 120) {
      speed = STREAM_BASE_CHARS_PER_SEC + (backlog - 120) * 0.8;
      speed = Math.min(speed, STREAM_FAST_CHARS_PER_SEC);
    }
    if (!state.finishing && backlog > 600) {
      speed = STREAM_HUGE_CHARS_PER_SEC;
    }
    const wobble = state.finishing
      ? 1
      : 0.88 + 0.24 * (0.5 + 0.5 * Math.sin(state.shown * 0.9 + ts * 0.004));
    state.shown = Math.min(
      state.targetLen,
      state.shown + Math.max(0.25, speed * wobble * dt)
    );
    const interval = streamRenderInterval(state.raw.length);
    if (ts - state.lastRenderTs >= interval || state.shown >= state.targetLen) {
      renderStreamingPrefix(el, state, state.shown);
      state.lastRenderTs = ts;
    }
    state.raf = requestAnimationFrame((nextTs) => streamTypeTick(el, state, nextTs));
  }

  function applyAssistantStreamingContent(el, raw, body, final = false) {
    const target = String(raw || "");
    let state = STREAM_TYPE_STATES.get(el);
    if (!state) {
      const initial = Math.min(target.length, STREAM_FIRST_VISIBLE_CHARS);
      state = {
        body,
        raw: target,
        shown: initial,
        targetLen: target.length,
        renderedLen: -1,
        renderedRaw: "",
        raf: 0,
        lastTs: 0,
        lastRenderTs: 0,
        finishing: Boolean(final),
      };
      STREAM_TYPE_STATES.set(el, state);
      if (state.finishing && state.shown >= state.targetLen) {
        // Nothing to type out — paint the finished answer without the caret.
        stopAssistantStreaming(el);
        body.innerHTML = renderInlineMarkdown(target);
        return;
      }
      el.classList.add("is-streaming");
      // Never show an empty assistant bubble: paint the first characters in
      // this same task, then continue typing the rest.
      renderStreamingPrefix(el, state, state.shown);
      if (state.shown < state.targetLen && typeof requestAnimationFrame === "function") {
        state.raf = requestAnimationFrame((ts) => streamTypeTick(el, state, ts));
      } else if (state.shown < state.targetLen) {
        state.shown = state.targetLen;
        renderStreamingPrefix(el, state, state.shown);
      }
      return;
    }
    state.body = body;
    state.raw = target;
    state.targetLen = target.length;
    state.finishing = Boolean(final);
    if (state.shown > target.length) {
      state.shown = target.length;
      renderStreamingPrefix(el, state, state.shown);
    }
    if (state.finishing && state.shown >= state.targetLen && !state.raf) {
      stopAssistantStreaming(el);
      body.innerHTML = renderInlineMarkdown(state.raw);
      return;
    }
    el.classList.add("is-streaming");
    if (state.shown < state.targetLen) {
      if (!state.raf && typeof requestAnimationFrame === "function") {
        state.lastTs = 0;
        state.raf = requestAnimationFrame((ts) => streamTypeTick(el, state, ts));
      } else if (!state.raf) {
        state.shown = state.targetLen;
        renderStreamingPrefix(el, state, state.shown);
      }
    } else if (state.renderedLen !== state.targetLen || state.renderedRaw !== state.raw) {
      renderStreamingPrefix(el, state, state.shown);
    }
  }

  function ensureCopyToast() {
    if (copyToastEl) {
      return copyToastEl;
    }
    copyToastEl = document.createElement("div");
    copyToastEl.className = "copy-toast";
    copyToastEl.hidden = true;
    document.body.appendChild(copyToastEl);
    return copyToastEl;
  }

  export function showCopyToast(text) {
    const toast = ensureCopyToast();
    const token = ++copyToastToken;
    toast.textContent = text || t("copied");
    toast.hidden = false;
    if (copyToastTimer) {
      clearTimeout(copyToastTimer);
    }
    copyToastTimer = setTimeout(() => {
      copyToastTimer = null;
      animateOut(toast, () => {
        if (token !== copyToastToken) {
          return;
        }
        toast.hidden = true;
      });
    }, 1200);
  }


  export function setMessageContent(el, role, text, opts) {
    let raw = text || "";
    // Assistant bubble: drop a text plan that duplicates the visible
    // update_todo checklist card (same turn). Keeps dataset.raw clean for copy.
    if (role === "assistant" || role === "error") {
      raw = maybeStripTodoPlanText(el, raw);
    }
    el.dataset.raw = raw;
    let body = el.querySelector(".msg-body");
    if (!body) {
      body = document.createElement("div");
      body.className = "msg-body";
      el.insertBefore(body, el.firstChild);
    }
    if (role === "user" && looksLikePlanImplementDisplay(raw)) {
      // Keep full Build payload in dataset.raw for the model / edit-resend;
      // in chat show a short handoff chip — not a second copy of the plan.
      el.classList.add("is-plan-implement");
      // The plan itself sits under the chip, hidden until «Show plan»
      // (maybeCollapseLongUserMessage adds the toggle).
      const planText = stripPlanImplementWrapper(raw);
      body.innerHTML =
        `<span class="plan-implement-chip">` +
        `<span class="material-symbols-outlined" aria-hidden="true">construction</span>` +
        `<span>${escapeHtml(t("proposedPlanImplementBubble"))}</span>` +
        `</span>` +
        (planText
          ? `<div class="plan-implement-plan msg-text">${renderInlineMarkdown(planText)}</div>`
          : "");
      return;
    }
    if (role === "user") {
      const extracted = extractUserFileChips(raw);
      const md = extracted.text
        ? renderInlineMarkdown(extracted.text, { userChrome: true })
        : "";
      const chipsHtml = extracted.chips.length
        ? `<div class="msg-attachments">${extracted.chips.join("")}</div>`
        : "";
      if (extracted.chips.length) {
        el.classList.add("has-attach");
      }
      body.innerHTML =
        chipsHtml + (md ? `<div class="msg-text">${md}</div>` : "");
      return;
    }
    if (role === "assistant" || role === "error") {
      if (role === "assistant" && !prefersReducedMotion()) {
        if (opts && (opts.streaming || opts.final)) {
          applyAssistantStreamingContent(el, raw, body, Boolean(opts.final));
          return;
        }
        // assistantDone arriving while the typewriter still has untyped tail
        // (or right after the last delta in the same frame): finish typing
        // instead of snapping the whole answer into the DOM at once.
        const existing = STREAM_TYPE_STATES.get(el);
        if (existing) {
          existing.body = body;
          existing.raw = raw;
          existing.targetLen = raw.length;
          existing.finishing = true;
          if (existing.shown > raw.length) {
            existing.shown = raw.length;
          }
          el.classList.add("is-streaming");
          if (existing.shown >= existing.targetLen) {
            stopAssistantStreaming(el);
            body.innerHTML = renderInlineMarkdown(raw);
            return;
          }
          if (!existing.raf && typeof requestAnimationFrame === "function") {
            existing.lastTs = 0;
            existing.raf = requestAnimationFrame((ts) =>
              streamTypeTick(el, existing, ts)
            );
          }
          return;
        }
      }
      if (role === "assistant") {
        stopAssistantStreaming(el);
      }
      body.innerHTML = renderInlineMarkdown(raw);
      return;
    }
    if (role === "tool") {
      const formatted = formatToolLine(raw);
      // Сырой вывод (git remote, MR URL) — с кликабельными ссылками.
      if (/https?:\/\//i.test(formatted) || /`[^`]+`/.test(formatted)) {
        body.innerHTML = `<div class="tool-output">${linkifyPlainText(
          formatted,
          false
        ).replace(/\n/g, "<br />")}</div>`;
      } else {
        body.textContent = formatted;
      }
      return;
    }
    body.textContent = raw;
  }

  export function appendMessage(
    role,
    text,
    index,
    regenAssistantIndex,
    attachments,
    shouldScroll = true,
    reasoning,
    step,
    detail
  ) {
    if (role === "review") {
      sealToolGroups();
      try {
        appendReview(parseReviewData(text));
      } catch {
        // ignore bad payload
      }
      return null;
    }

    if (role === "tool") {
      return appendToolToGroup(text, index, step);
    }

    sealToolGroups();

    // History restore only — live turns already painted Thinking via steps.
    if (role === "assistant" && String(reasoning || "").trim()) {
      const turn =
        currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
          ? currentChatTurnEl
          : null;
      const alreadyHasThinking = Boolean(
        turn?.querySelector(".agent-step[data-step-kind='thinking']")
      );
      if (!alreadyHasThinking) {
        upsertReasoning(String(reasoning).trim());
        sealToolGroups();
      }
    }

    const el = document.createElement("div");
    el.className = `msg ${role}`;
    if (typeof index === "number") {
      el.dataset.index = String(index);
    }
    if (role === "user") {
      const cachedMode =
        typeof index === "number"
          ? String(panelState.uiMessagesCache[index]?.mode || "").trim()
          : "";
      if (cachedMode) {
        applyModeAccentToElement(el, cachedMode);
      }
    }

    const body = document.createElement("div");
    body.className = "msg-body";
    el.appendChild(body);
    setMessageContent(el, role, text);

    if (role === "user") {
      const isEditing = index === panelState.editingUserIndex;
      const msgAttachments = isEditing
        ? panelState.editingAttachments
        : Array.isArray(attachments)
          ? attachments
          : [];
      if (isEditing) {
        el.classList.add("is-editing");
        const editModeId = normalizeAgentModeUi(panelState.editingModeId || panelState.agentMode);
        const editModeLabel = modeDisplayName(editModeId);
        const editModelFull = modelDisplayName(
          panelState.editingModelId || selectedModelId
        );
        const editModelLabel = shortModelChip(editModelFull);
        const editReasonSupported = modelSupportsReasoning(
          panelState.editingModelId || selectedModelId
        );
        const editReasonLabel = editReasonSupported
          ? reasonLevelLabel(
              clampReasonLevel(
                panelState.editingReasoningEffort,
                panelState.editingModelId || selectedModelId
              ) || defaultReasonForModel(panelState.editingModelId || selectedModelId)
            )
          : "";
        body.innerHTML =
          `<div class="msg-edit-composer">` +
          (msgAttachments.length
            ? renderMessageAttachments(msgAttachments)
            : "") +
          `<textarea class="msg-edit-input" data-index="${index}" rows="3" aria-label="${t("editMessage")}"></textarea>` +
          `<div class="msg-edit-footer">` +
          `<div class="msg-edit-footer-left">` +
          `<div class="composer-plus msg-edit-plus">` +
          `<button type="button" class="icon-btn msg-edit-plus-btn" aria-haspopup="menu" aria-expanded="false" title="${t("add")}" aria-label="${t("add")}">` +
          `<span class="material-symbols-outlined" aria-hidden="true">add</span>` +
          `</button>` +
          `<div class="composer-plus-menu msg-edit-plus-menu" role="menu" hidden>` +
          `<button type="button" class="composer-plus-item" data-action="file" role="menuitem">` +
          `<span class="material-symbols-outlined" aria-hidden="true">attach_file</span>` +
          `<span>${escapeHtml(t("file"))}</span>` +
          `</button>` +
          `</div>` +
          `</div>` +
          `<div class="model-picker mode-picker msg-edit-mode-picker" data-mode="${escapeHtml(
            editModeId
          )}">` +
          `<button type="button" class="model-trigger msg-edit-mode-trigger" aria-haspopup="listbox" aria-expanded="false" title="${t("mode")}">` +
          `<span class="model-label msg-edit-mode-label">${escapeHtml(
            editModeLabel
          )}</span>` +
          `<span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span>` +
          `</button>` +
          `<div class="model-menu msg-edit-mode-menu" role="listbox" hidden></div>` +
          `</div>` +
          `</div>` +
          `<div class="msg-edit-footer-right">` +
          `<div class="model-picker msg-edit-model-picker" id="msgEditModelPicker">` +
          `<button type="button" class="model-trigger msg-edit-model-trigger" aria-haspopup="listbox" aria-expanded="false" title="${escapeHtml(
            editModelFull
          )}">` +
          `<span class="model-label msg-edit-model-label">${escapeHtml(
            editModelLabel
          )}</span>` +
          `<span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span>` +
          `</button>` +
          `<div class="model-menu msg-edit-model-menu" role="listbox" hidden></div>` +
          `</div>` +
          (editReasonSupported
            ? `<div class="model-picker reason-picker msg-edit-reason-picker">` +
              `<button type="button" class="model-trigger msg-edit-reason-trigger" aria-haspopup="listbox" aria-expanded="false" title="${escapeHtml(
                t("intelligence")
              )}">` +
              `<span class="material-symbols-outlined reason-icon" aria-hidden="true">neurology</span>` +
              `<span class="model-label msg-edit-reason-label">${escapeHtml(
                editReasonLabel
              )}</span>` +
              `<span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span>` +
              `</button>` +
              `<div class="model-menu msg-edit-reason-menu" role="listbox" hidden></div>` +
              `</div>`
            : "") +
          `<button type="button" class="primary msg-edit-save" data-index="${index}" title="${t("saveAndResend")}" aria-label="${t("saveAndResend")}">` +
          `<span class="material-symbols-outlined icon-send" aria-hidden="true">arrow_upward</span>` +
          `</button>` +
          `</div>` +
          `</div>` +
          `</div>`;
        const editModePicker = body.querySelector(".msg-edit-mode-picker");
        if (editModePicker) {
          applyModeAccentToElement(editModePicker, editModeId);
        }
        const editComposer = body.querySelector(".msg-edit-composer");
        if (editComposer) {
          applyModeAccentToElement(editComposer, editModeId);
        }
        const input = /** @type {HTMLTextAreaElement | HTMLInputElement | null} */ (body.querySelector(".msg-edit-input"));
        if (input) {
          input.value = panelState.editingUserText;
        }
        // Removable attachment chips replace the read-only preview in edit mode.
        if (msgAttachments.length) {
          refreshEditingAttachmentsPreview();
        }
        const saveBtn = body.querySelector(".msg-edit-save");
        if (saveBtn) {
          saveBtn.addEventListener("pointerdown", (event) => {
            trySubmitEditedUserMessageFromPointer(event);
          });
        }
      } else if (msgAttachments.length) {
        const attachHtml = renderMessageAttachments(msgAttachments);
        if (attachHtml) {
          el.classList.add("has-attach");
          const existing = body.querySelector(".msg-attachments");
          if (existing) {
            const tmp = document.createElement("div");
            tmp.innerHTML = attachHtml;
            const incoming = tmp.querySelector(".msg-attachments");
            if (incoming) {
              existing.insertAdjacentHTML("afterbegin", incoming.innerHTML);
            }
          } else {
            const textHtml = body.innerHTML;
            body.innerHTML =
              attachHtml +
              (String(text || "").trim()
                ? `<div class="msg-text">${textHtml}</div>`
                : "");
          }
        }
      }
      if (!isEditing) {
        maybeCollapseLongUserMessage(el, text);
      }
      const wrap = document.createElement("div");
      wrap.className = "msg-wrap msg-wrap-user";
      wrap.appendChild(el);
      const turnEl = startChatTurn();
      turnEl.appendChild(wrap);
      maybeInsertTimeSeparator(turnEl, index, shouldScroll);
      keepStatusAtEnd();
      if (shouldScroll) {
        scrollToBottom();
      }
      return el;
    }

    if (role === "assistant" && typeof index === "number") {
      const wrap = document.createElement("div");
      wrap.className = "msg-wrap msg-wrap-assistant";
      const actions = document.createElement("div");
      actions.className = "msg-actions";
      const showRegen =
        regenAssistantIndex >= 0 &&
        index === regenAssistantIndex &&
        canRegenerate;
      actions.innerHTML = assistantActionsHtml(index, showRegen);
      wrap.appendChild(el);
      wrap.appendChild(actions);
      ensureChatTurn().appendChild(wrap);
      paintAssistantMeta(index);
      keepStatusAtEnd();
      if (shouldScroll) {
        scrollToBottom();
      }
      return el;
    }

    ensureChatTurn().appendChild(el);
    keepStatusAtEnd();
    if (shouldScroll) {
      scrollToBottom();
    }
    return el;
  }

  /**
   * Стартовый экран пустого чата: подсказки-задачи, горячие клавиши,
   * недавние агенты. Живёт внутри #messages и прячется CSS-ом, как только
   * появляется первое сообщение (.chat-turn / .msg) — без отдельного
   * состояния, которое могло бы разойтись с лентой.
   */
  export function renderChatWelcome() {
    if (!messagesEl) {
      return;
    }
    messagesEl.querySelector(".chat-welcome")?.remove();
    const root = document.createElement("div");
    root.className = "chat-welcome";

    const title = document.createElement("div");
    title.className = "chat-welcome-title";
    title.textContent = t("welcomeTitle");
    root.appendChild(title);

    const suggestions = [
      ["travel_explore", "welcomeSuggestExplain"],
      ["bug_report", "welcomeSuggestFix"],
      ["science", "welcomeSuggestTests"],
      ["checklist", "welcomeSuggestPlan"],
    ];
    const list = document.createElement("div");
    list.className = "chat-welcome-suggestions";
    for (const [icon, key] of suggestions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-welcome-suggestion";
      btn.innerHTML =
        `<span class="material-symbols-outlined" aria-hidden="true">${icon}</span>` +
        `<span class="chat-welcome-suggestion-text"></span>`;
      const text = t(key);
      btn.querySelector(".chat-welcome-suggestion-text").textContent = text;
      btn.addEventListener("click", () => {
        if (!promptEl) {
          return;
        }
        promptEl.value = text;
        promptEl.dispatchEvent(new Event("input", { bubbles: true }));
        promptEl.focus();
        const end = promptEl.value.length;
        try {
          promptEl.setSelectionRange(end, end);
        } catch {
          /* ignore */
        }
      });
      list.appendChild(btn);
    }
    root.appendChild(list);

    const hints = document.createElement("div");
    hints.className = "chat-welcome-hints";
    const isMac = /Mac|iPhone|iPad/i.test(
      navigator.platform || navigator.userAgent || ""
    );
    const hintItems = [
      ["@", t("welcomeHintMention")],
      ["/", t("welcomeHintSlash")],
    ];
    // Хоткей выделения — команда VS Code; в JetBrains свой keymap.
    const jetbrains =
      typeof harborHostAvailable === "function" && harborHostAvailable();
    if (!jetbrains) {
      hintItems.push([isMac ? "⌘⇧L" : "Ctrl+Shift+L", t("welcomeHintSelection")]);
    }
    for (const [key, label] of hintItems) {
      const item = document.createElement("span");
      item.className = "chat-welcome-hint";
      const kbd = document.createElement("kbd");
      kbd.textContent = key;
      item.appendChild(kbd);
      item.appendChild(document.createTextNode(` ${label}`));
      hints.appendChild(item);
    }
    root.appendChild(hints);

    const recent = (Array.isArray(agentsData) ? agentsData : [])
      .filter((a) => a && !a.empty && a.id && a.id !== activeAgentId)
      .slice(0, 3);
    if (recent.length) {
      const recentTitle = document.createElement("div");
      recentTitle.className = "chat-welcome-section";
      recentTitle.textContent = t("welcomeRecent");
      root.appendChild(recentTitle);
      const recentList = document.createElement("div");
      recentList.className = "chat-welcome-recent";
      for (const a of recent) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chat-welcome-agent";
        btn.innerHTML =
          `<span class="material-symbols-outlined" aria-hidden="true">history</span>` +
          `<span class="chat-welcome-agent-name"></span>` +
          `<span class="chat-welcome-agent-time"></span>`;
        btn.querySelector(".chat-welcome-agent-name").textContent =
          a.name || t("agent");
        btn.querySelector(".chat-welcome-agent-time").textContent =
          a.time || "";
        btn.addEventListener("click", () => {
          host.postMessage({ type: "openAgent", agentId: a.id });
        });
        recentList.appendChild(btn);
      }
      root.appendChild(recentList);
    }

    messagesEl.appendChild(root);
  }

  export function renderMessages(list, scrollMode = "bottom", restoredScrollTop) {
    restoringChatScroll = true;
    beginMotionBatch();
    // Full remount destroys DOM nodes — drop the streaming ref so later
    // assistantDelta/Done do not paint into a detached element (invisible
    // until the next chat remount from store).
    panelState.streamingEl = null;
    panelState.streamingRenderScheduled = false;
    messagesEl.innerHTML = "";
    resetChatTurns();
    panelState.uiMessagesCache = Array.isArray(list) ? list : [];
    if (!Array.isArray(list)) {
      endMotionBatch();
      restoringChatScroll = false;
      return;
    }
    if (!list.length) {
      renderChatWelcome();
    }

    let regenAssistantIndex = -1;
    if (canRegenerate) {
      for (let i = list.length - 1; i >= 0; i--) {
        const item = list[i];
        if (
          item?.role === "assistant" &&
          String(item?.text || "").trim()
        ) {
          regenAssistantIndex = i;
          break;
        }
      }
    }

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      appendMessage(
        item.role,
        item.text,
        i,
        regenAssistantIndex,
        item.attachments,
        false,
        item.reasoning,
        item.step,
        item.detail
      );
      // History redraw: thinking-only / text-only turns carry the full-run
      // duration on the assistant message (no tool step to stamp). Paint it
      // on the sealed timeline so «выполнено» is never missing the time.
      const msgRunMs =
        typeof item.runDurationMs === "number" && item.runDurationMs > 0
          ? item.runDurationMs
          : 0;
      const stepRunMs =
        item.step &&
        typeof item.step.runDurationMs === "number" &&
        item.step.runDurationMs > 0
          ? item.step.runDurationMs
          : 0;
      const runMs = msgRunMs > 0 ? msgRunMs : stepRunMs;
      if (runMs > 0) {
        const ttft =
          (typeof item.ttftMs === "number" && item.ttftMs > 0
            ? item.ttftMs
            : 0) ||
          (item.step &&
          typeof item.step.ttftMs === "number" &&
          item.step.ttftMs > 0
            ? item.step.ttftMs
            : 0);
        // Выходные токены хода — для «62 ток/с» рядом со временем.
        const runTokens =
          (typeof item.runOutputTokens === "number" && item.runOutputTokens > 0
            ? item.runOutputTokens
            : 0) ||
          (item.step &&
          typeof item.step.runOutputTokens === "number" &&
          item.step.runOutputTokens > 0
            ? item.step.runOutputTokens
            : 0);
        applyRunDurationToTimeline(
          runMs,
          ttft || undefined,
          runTokens || undefined
        );
      }
    }
    endMotionBatch();
    restoreAgentStatus();
    syncComposerScmFromCache();
    syncComposerPlanFromCache({ openEditor: false });
    focusEditingInput();
    requestAnimationFrame(() => {
      if (scrollMode === "restore") {
        restoreChatScroll(restoredScrollTop);
      } else {
        scrollToBottom({ force: true });
      }
      restoringChatScroll = false;
    });
    if (chatSearchOpen && chatSearchInput) {
      applyInChatSearchHighlights(chatSearchInput.value);
    }
  }

