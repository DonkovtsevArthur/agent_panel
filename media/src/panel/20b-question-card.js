  /**
   * Interactive `ask_question` card above the composer.
   *
   * The host posts `askQuestion` (requestId, chatId, question, options); the
   * panel renders numbered options and a free-text field, and answers with
   * `askQuestionResult` (`answer: null` = dismissed). The card lives in the
   * composer wrap (like the message queue), stays tied to its chat, and is
   * re-rendered on `init` / `showChat` so switching chats shows the question
   * of the chat that is waiting for an answer.
   */
  import { host, t } from "./01-bootstrap-i18n.js";
  import { composerDockAnchor, composerWrapEl } from "./02-dom-refs.js";
  import { panelState } from "./lib/panel-state.js";
  import { escapeHtml } from "./lib/markdown-prep.js";

  /** @typedef {{ label: string, description?: string }} AskQuestionOption */
  /** @typedef {{ requestId: string, chatId: string, question: string, options: AskQuestionOption[] }} AskQuestionPayload */

  /** @type {Map<string, AskQuestionPayload>} */
  const askQuestionPending = new Map();
  /** Last answered question of the current chat (shown until the turn ends). */
  /** @type {{ chatId: string, payload: AskQuestionPayload, answer: string } | null} */
  let askQuestionAnswered = null;
  /** @type {HTMLElement | null} */
  let askQuestionCardEl = null;
  /** @type {AskQuestionPayload | null} */
  let askQuestionCurrent = null;

  function askQuestionChatMatches(chatId) {
    const active = String(panelState.activeChatId || "");
    const id = String(chatId || "");
    if (!id || !active) {
      return true;
    }
    return id === active;
  }

  /** @returns {AskQuestionPayload | null} */
  function findAskQuestionForActiveChat() {
    const active = String(panelState.activeChatId || "");
    for (const payload of askQuestionPending.values()) {
      if (!payload.chatId || !active || payload.chatId === active) {
        return payload;
      }
    }
    return null;
  }

  /** Escape user-visible text and keep its line breaks. */
  function formatAskQuestionText(text) {
    return escapeHtml(String(text || "")).replace(/\n/g, "<br />");
  }

  function onAskQuestionKeydown(event) {
    if (!askQuestionCardEl || askQuestionCardEl.hidden) {
      return;
    }
    if (askQuestionCardEl.dataset.state !== "pending" || !askQuestionCurrent) {
      return;
    }
    if (event.isComposing) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      submitAskQuestionAnswer(null);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = /** @type {HTMLElement | null} */ (event.target);
    const inField = Boolean(
      target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
    );
    if (!inField && /^[1-5]$/.test(event.key)) {
      const option = (askQuestionCurrent.options || [])[Number(event.key) - 1];
      if (option) {
        event.preventDefault();
        event.stopPropagation();
        submitAskQuestionAnswer(option.label);
      }
    }
  }

  function ensureAskQuestionCardEl() {
    if (askQuestionCardEl && askQuestionCardEl.isConnected) {
      return askQuestionCardEl;
    }
    if (!composerWrapEl) {
      return null;
    }
    const el = document.createElement("div");
    el.id = "questionCard";
    el.className = "question-card";
    el.hidden = true;
    el.setAttribute("role", "group");
    el.innerHTML =
      `<div class="question-card-head">` +
      `<span class="question-card-icon" aria-hidden="true">` +
      `<span class="material-symbols-outlined" aria-hidden="true">help</span>` +
      `</span>` +
      `<div class="question-card-question"></div>` +
      `<span class="question-card-pill" hidden></span>` +
      `<button type="button" class="question-card-dismiss">` +
      `<span class="material-symbols-outlined" aria-hidden="true">close</span>` +
      `</button>` +
      `</div>` +
      `<div class="question-card-body">` +
      `<div class="question-card-options"></div>` +
      `<div class="question-card-answer" hidden></div>` +
      `<div class="question-card-input-row">` +
      `<input type="text" class="question-card-input" autocomplete="off" spellcheck="false" />` +
      `<button type="button" class="question-card-send primary">` +
      `<span class="material-symbols-outlined icon-send" aria-hidden="true">arrow_upward</span>` +
      `</button>` +
      `</div>` +
      `</div>`;

    el.querySelector(".question-card-dismiss")?.addEventListener("click", () => {
      submitAskQuestionAnswer(null);
    });
    el.querySelector(".question-card-options")?.addEventListener("click", (event) => {
      const rawTarget = /** @type {Element | null} */ (event.target);
      const target = /** @type {HTMLElement | null} */ (
        rawTarget && rawTarget.closest
          ? rawTarget.closest("[data-option-index]")
          : null
      );
      if (!target || !askQuestionCurrent) {
        return;
      }
      const option =
        askQuestionCurrent.options[Number(target.dataset.optionIndex)];
      if (option) {
        submitAskQuestionAnswer(option.label);
      }
    });
    const input = /** @type {HTMLInputElement | null} */ (
      el.querySelector(".question-card-input")
    );
    input?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) {
        return;
      }
      event.preventDefault();
      const text = String(input.value || "").trim();
      if (text) {
        submitAskQuestionAnswer(text);
      }
    });
    el.querySelector(".question-card-send")?.addEventListener("click", () => {
      const text = String(input?.value || "").trim();
      if (text) {
        submitAskQuestionAnswer(text);
      }
    });

    const anchor = composerDockAnchor();
    if (anchor && anchor.parentNode === composerWrapEl) {
      composerWrapEl.insertBefore(el, anchor);
    } else {
      composerWrapEl.appendChild(el);
    }
    window.addEventListener("keydown", onAskQuestionKeydown);
    askQuestionCardEl = el;
    return el;
  }

  function hideAskQuestionCard() {
    askQuestionCurrent = null;
    if (askQuestionCardEl) {
      askQuestionCardEl.hidden = true;
      askQuestionCardEl.dataset.state = "";
      askQuestionCardEl.dataset.requestId = "";
    }
  }

  /**
   * @param {{ chatId: string, payload: AskQuestionPayload, answer: string }} info
   */
  function renderAskQuestionAnswered(info) {
    const el = ensureAskQuestionCardEl();
    if (!el) {
      return;
    }
    askQuestionCurrent = null;
    el.dataset.state = "answered";
    el.dataset.requestId = info.payload.requestId;
    el.hidden = false;
    const questionEl = el.querySelector(".question-card-question");
    if (questionEl) {
      questionEl.innerHTML = formatAskQuestionText(info.payload.question);
    }
    const optionsEl = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-options")
    );
    if (optionsEl) {
      optionsEl.innerHTML = "";
      optionsEl.hidden = true;
    }
    const answerEl = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-answer")
    );
    if (answerEl) {
      answerEl.textContent = t("questionCardAnswered", info.answer);
      answerEl.hidden = false;
    }
    const inputRow = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-input-row")
    );
    if (inputRow) {
      inputRow.hidden = true;
    }
    const dismiss = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-dismiss")
    );
    if (dismiss) {
      dismiss.hidden = true;
    }
    const pill = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-pill")
    );
    if (pill) {
      pill.hidden = true;
      pill.textContent = "";
    }
  }

  /**
   * @param {{ focusInput?: boolean }} [opts]
   */
  function renderAskQuestionCard(opts) {
    const el = ensureAskQuestionCardEl();
    if (!el) {
      return;
    }
    const pending = findAskQuestionForActiveChat();
    if (!pending) {
      if (askQuestionAnswered && askQuestionChatMatches(askQuestionAnswered.chatId)) {
        renderAskQuestionAnswered(askQuestionAnswered);
        return;
      }
      hideAskQuestionCard();
      return;
    }

    askQuestionCurrent = pending;
    el.dataset.state = "pending";
    el.dataset.requestId = pending.requestId;
    el.hidden = false;

    const questionEl = el.querySelector(".question-card-question");
    if (questionEl) {
      questionEl.innerHTML = formatAskQuestionText(pending.question);
    }
    const dismiss = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-dismiss")
    );
    if (dismiss) {
      dismiss.hidden = false;
      const dismissLabel = t("questionCardDismiss");
      dismiss.title = dismissLabel;
      dismiss.setAttribute("aria-label", dismissLabel);
    }
    const pill = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-pill")
    );
    if (pill) {
      pill.textContent = t("questionCardWaiting");
      pill.hidden = false;
    }
    const answerEl = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-answer")
    );
    if (answerEl) {
      answerEl.hidden = true;
      answerEl.textContent = "";
    }
    const optionsEl = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-options")
    );
    if (optionsEl) {
      const options = pending.options || [];
      optionsEl.innerHTML = options
        .map(
          (option, index) =>
            `<button type="button" class="question-card-option" data-option-index="${index}">` +
            `<span class="question-card-badge">${index + 1}</span>` +
            `<span class="question-card-option-body">` +
            `<span class="question-card-option-label">${formatAskQuestionText(option.label)}</span>` +
            (option.description
              ? `<span class="question-card-option-desc">${formatAskQuestionText(option.description)}</span>`
              : "") +
            `</span>` +
            `</button>`
        )
        .join("");
      optionsEl.hidden = options.length === 0;
    }
    const inputRow = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-input-row")
    );
    if (inputRow) {
      inputRow.hidden = false;
    }
    const input = /** @type {HTMLInputElement | null} */ (
      el.querySelector(".question-card-input")
    );
    if (input) {
      const placeholder = t("questionCardPlaceholder");
      input.value = "";
      input.placeholder = placeholder;
      input.setAttribute("aria-label", placeholder);
      if (opts && opts.focusInput) {
        try {
          input.focus({ preventScroll: true });
        } catch {
          /* older webviews ignore options */
        }
      }
    }
    const send = /** @type {HTMLElement | null} */ (
      el.querySelector(".question-card-send")
    );
    if (send) {
      const sendLabel = t("questionCardSend");
      send.title = sendLabel;
      send.setAttribute("aria-label", sendLabel);
    }
  }

  /** @param {string | null} answer */
  function submitAskQuestionAnswer(answer) {
    const payload = askQuestionCurrent;
    if (!payload || askQuestionCardEl?.dataset.state !== "pending") {
      return;
    }
    askQuestionPending.delete(payload.requestId);
    askQuestionCurrent = null;
    host.postMessage({
      type: "askQuestionResult",
      requestId: payload.requestId,
      answer: answer == null ? null : String(answer),
    });
    if (answer == null) {
      askQuestionAnswered = null;
      hideAskQuestionCard();
      return;
    }
    askQuestionAnswered = {
      chatId: payload.chatId,
      payload,
      answer: String(answer),
    };
    renderAskQuestionAnswered(askQuestionAnswered);
  }

  /**
   * Host message `askQuestion`.
   * @param {{ requestId?: unknown, chatId?: unknown, question?: unknown, options?: unknown }} msg
   */
  export function handleAskQuestionMessage(msg) {
    const requestId = String(msg.requestId || "").trim();
    const question = String(msg.question || "").trim();
    if (!requestId || !question) {
      return;
    }
    const rawOptions = Array.isArray(msg.options) ? msg.options : [];
    const options = rawOptions
      .map((raw) => {
        if (typeof raw === "string") {
          return { label: raw.trim() };
        }
        if (raw && typeof raw === "object") {
          const obj = /** @type {{ label?: unknown, description?: unknown }} */ (raw);
          const label = String(obj.label || "").trim();
          const description = String(obj.description || "").trim();
          return description ? { label, description } : { label };
        }
        return { label: "" };
      })
      .filter((option) => option.label);
    const payload = {
      requestId,
      chatId: String(msg.chatId || ""),
      question,
      options,
    };
    askQuestionPending.set(requestId, payload);
    askQuestionAnswered = null;
    if (askQuestionChatMatches(payload.chatId)) {
      renderAskQuestionCard({ focusInput: true });
    }
  }

  /** Re-evaluate which card to show after `init` / `showChat` (chat switch). */
  export function refreshAskQuestionCard() {
    renderAskQuestionCard({ focusInput: false });
  }

  /**
   * Drop pending / answered question state for one chat (run ended, stop,
   * cleared) and update the card.
   * @param {string} [chatId]
   */
  export function clearAskQuestionCard(chatId) {
    const target = String(chatId || panelState.activeChatId || "");
    for (const [id, payload] of [...askQuestionPending.entries()]) {
      if (!target || !payload.chatId || payload.chatId === target) {
        askQuestionPending.delete(id);
      }
    }
    if (
      askQuestionAnswered &&
      (!target ||
        !askQuestionAnswered.chatId ||
        askQuestionAnswered.chatId === target)
    ) {
      askQuestionAnswered = null;
    }
    renderAskQuestionCard({ focusInput: false });
  }
