  import { t } from "./01-bootstrap-i18n.js";
  import { chatScreen, messagesEl } from "./02-dom-refs.js";
  import { panelState } from "./lib/panel-state.js";

  // --- Resizable chat column (drag the side grips) ---
  // The whole reading column — messages, header and composer — is capped by
  // `--chat-max-width` (media/panel.css: 760px, 1080px on a fullscreen editor
  // tab). Desktop / web windows are much wider, so two grips on the column
  // edges let the user widen or narrow the column; the width is stored in
  // settings as `chatMaxWidth` px (0 = the CSS default). In narrow hosts the
  // drag clamps to the container width and the grips hide when there is no
  // room at all.

  export const CHAT_WIDTH_MIN = 420;
  export const CHAT_WIDTH_MAX = 4000;
  const CHAT_WIDTH_STEP = 40;
  const CHAT_WIDTH_HANDLE_WIDTH = 14;

  /** 0 = default CSS width; otherwise clamped to [CHAT_WIDTH_MIN, CHAT_WIDTH_MAX]. */
  export function clampChatMaxWidth(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      return 0;
    }
    return Math.min(CHAT_WIDTH_MAX, Math.max(CHAT_WIDTH_MIN, Math.round(n)));
  }

  /** @type {HTMLElement | null} */
  let chatWidthLeftHandle = null;
  /** @type {HTMLElement | null} */
  let chatWidthRightHandle = null;
  /** @type {{ pointerId: number, side: string, startX: number, startWidth: number, available: number, changed: boolean } | null} */
  let chatWidthDrag = null;
  /** @type {(() => void) | null} */
  let chatWidthPersist = null;

  /** Column `max-width` currently in effect (inline override or CSS default). */
  function currentChatMaxWidth() {
    if (!document.body) {
      return 760;
    }
    const raw = getComputedStyle(document.body).getPropertyValue("--chat-max-width");
    const n = parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? n : 760;
  }

  /** @returns {{ available: number, width: number, left: number, right: number, top: number, height: number } | null} */
  function chatColumnMetrics() {
    if (!messagesEl) {
      return null;
    }
    const style = getComputedStyle(messagesEl);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const rect = messagesEl.getBoundingClientRect();
    const available = Math.max(0, messagesEl.clientWidth - padL - padR);
    if (available <= 0 || rect.height <= 0) {
      return null;
    }
    const width = Math.min(currentChatMaxWidth(), available);
    const left = rect.left + padL + (available - width) / 2;
    return {
      available,
      width,
      left,
      right: left + width,
      top: rect.top,
      height: rect.height,
    };
  }

  /** Apply the column width (0 clears the override → CSS default). */
  export function applyChatMaxWidth(value) {
    const px = clampChatMaxWidth(value);
    panelState.chatMaxWidth = px;
    if (document.body) {
      if (px > 0) {
        document.body.style.setProperty("--chat-max-width", px + "px");
      } else {
        document.body.style.removeProperty("--chat-max-width");
      }
    }
    updateChatWidthHandles();
    return px;
  }

  /** Park the two grips on the current column edges (fixed to the viewport). */
  function updateChatWidthHandles() {
    if (!chatWidthLeftHandle || !chatWidthRightHandle) {
      return;
    }
    const label = t("chatWidthResize");
    const metrics =
      messagesEl && chatScreen && !chatScreen.hidden && chatScreen.offsetParent !== null
        ? chatColumnMetrics()
        : null;
    const show = Boolean(metrics && metrics.available >= CHAT_WIDTH_MIN);
    const grips = [
      { handle: chatWidthLeftHandle, side: "left" },
      { handle: chatWidthRightHandle, side: "right" },
    ];
    for (const { handle, side } of grips) {
      handle.hidden = !show;
      if (!show || !metrics) {
        continue;
      }
      const edge = side === "left" ? metrics.left : metrics.right;
      // Sit mostly in the gutter (or #messages padding) next to the column.
      const x = side === "left" ? edge - CHAT_WIDTH_HANDLE_WIDTH + 1 : edge - 1;
      const clampedX = Math.min(
        Math.max(0, x),
        Math.max(0, window.innerWidth - CHAT_WIDTH_HANDLE_WIDTH)
      );
      handle.style.left = Math.round(clampedX) + "px";
      handle.style.top = Math.round(metrics.top) + "px";
      handle.style.height = Math.round(metrics.height) + "px";
      if (handle.title !== label) {
        handle.title = label;
        handle.setAttribute("aria-label", label);
      }
      handle.setAttribute("aria-valuenow", String(Math.round(metrics.width)));
      handle.setAttribute("aria-valuemin", String(CHAT_WIDTH_MIN));
      handle.setAttribute(
        "aria-valuemax",
        String(Math.max(CHAT_WIDTH_MIN, Math.round(metrics.available)))
      );
    }
  }

  function onChatWidthPointerMove(event) {
    if (!chatWidthDrag || event.pointerId !== chatWidthDrag.pointerId) {
      return;
    }
    // The column stays centered, so the dragged edge moves with the pointer
    // only when the width changes twice as fast as the pointer.
    const dx = event.clientX - chatWidthDrag.startX;
    const delta = chatWidthDrag.side === "right" ? dx * 2 : -dx * 2;
    const max = Math.max(CHAT_WIDTH_MIN, chatWidthDrag.available);
    const next = Math.max(
      CHAT_WIDTH_MIN,
      Math.min(max, chatWidthDrag.startWidth + delta)
    );
    chatWidthDrag.changed = true;
    applyChatMaxWidth(next);
  }

  /** @returns {boolean} whether the drag actually moved the column edge. */
  function endChatWidthDrag() {
    if (!chatWidthDrag) {
      return false;
    }
    const changed = chatWidthDrag.changed;
    chatWidthDrag = null;
    window.removeEventListener("pointermove", onChatWidthPointerMove);
    window.removeEventListener("pointerup", onChatWidthPointerUp);
    window.removeEventListener("pointercancel", onChatWidthPointerUp);
    document.body.classList.remove("is-resizing-chat-width");
    if (chatWidthLeftHandle) {
      chatWidthLeftHandle.classList.remove("is-dragging");
    }
    if (chatWidthRightHandle) {
      chatWidthRightHandle.classList.remove("is-dragging");
    }
    return changed;
  }

  function onChatWidthPointerUp(event) {
    if (!chatWidthDrag || event.pointerId !== chatWidthDrag.pointerId) {
      return;
    }
    const changed = endChatWidthDrag();
    if (changed && chatWidthPersist) {
      chatWidthPersist();
    }
  }

  function onChatWidthPointerDown(side, handle, event) {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    if (!chatScreen || chatScreen.hidden) {
      return;
    }
    const metrics = chatColumnMetrics();
    if (!metrics || metrics.available < CHAT_WIDTH_MIN) {
      return;
    }
    event.preventDefault();
    chatWidthDrag = {
      pointerId: event.pointerId,
      side,
      startX: event.clientX,
      startWidth: metrics.width,
      available: metrics.available,
      changed: false,
    };
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optional */
    }
    handle.classList.add("is-dragging");
    document.body.classList.add("is-resizing-chat-width");
    window.addEventListener("pointermove", onChatWidthPointerMove);
    window.addEventListener("pointerup", onChatWidthPointerUp);
    window.addEventListener("pointercancel", onChatWidthPointerUp);
  }

  function onChatWidthDoubleClick(event) {
    event.preventDefault();
    event.stopPropagation();
    applyChatMaxWidth(0);
    if (chatWidthPersist) {
      chatWidthPersist();
    }
  }

  function onChatWidthKeyDown(side, event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    const metrics = chatColumnMetrics();
    if (!metrics || metrics.available <= 0) {
      return;
    }
    event.preventDefault();
    const grow =
      side === "left" ? event.key === "ArrowLeft" : event.key === "ArrowRight";
    const max = Math.max(CHAT_WIDTH_MIN, metrics.available);
    const next = Math.max(
      CHAT_WIDTH_MIN,
      Math.min(max, metrics.width + (grow ? CHAT_WIDTH_STEP : -CHAT_WIDTH_STEP))
    );
    applyChatMaxWidth(next);
    if (chatWidthPersist) {
      chatWidthPersist();
    }
  }

  function createChatWidthHandle(side) {
    const handle = document.createElement("div");
    handle.className = "chat-width-handle chat-width-handle-" + side;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("tabindex", "0");
    handle.setAttribute("data-chat-width-handle", side);
    handle.hidden = true;
    handle.addEventListener("pointerdown", (event) =>
      onChatWidthPointerDown(side, handle, event)
    );
    handle.addEventListener("dblclick", onChatWidthDoubleClick);
    handle.addEventListener("keydown", (event) =>
      onChatWidthKeyDown(side, event)
    );
    document.body.appendChild(handle);
    return handle;
  }

  /**
   * Load-time side effects of 24-chat-width.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   *
   * @param {{ persist?: () => void }} [options]
   */
  export function init24ChatWidth(options) {
    if (options && typeof options.persist === "function") {
      chatWidthPersist = options.persist;
    }
    if (chatWidthLeftHandle || chatWidthRightHandle || !document.body) {
      return;
    }
    if (!messagesEl) {
      return;
    }
    chatWidthLeftHandle = createChatWidthHandle("left");
    chatWidthRightHandle = createChatWidthHandle("right");
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => updateChatWidthHandles()).observe(messagesEl);
    }
    window.addEventListener("resize", updateChatWidthHandles);
    // `body.harbor-fullscreen` (fullscreen editor tab) changes the CSS default
    // width without resizing #messages, so watch the class list as well.
    if (typeof MutationObserver === "function") {
      new MutationObserver(() => updateChatWidthHandles()).observe(
        document.body,
        { attributes: true, attributeFilter: ["class"] }
      );
    }
    applyChatMaxWidth(panelState.chatMaxWidth);
  }
