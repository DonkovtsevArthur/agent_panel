  /**
   * Motion layer for the webview panel (VS Code + JetBrains).
   *
   * anime.js is bundled into the shipping (esbuild) panel bundle and exposed
   * through `globalThis.__harborPanelAnime` by scripts/build-panel-esbuild.js.
   * The concatenating reference build has no library bundled — every helper
   * here degrades to a no-op there (and with `prefers-reduced-motion: reduce`),
   * so both builds stay loadable and testable.
   *
   * Rules of thumb:
   * - animate only `transform`/`opacity` (measured height for expandables);
   * - never touch streaming text token-by-token;
   * - cancel a previous animation on the same element before starting a new one;
   * - do not animate while history is being remounted (beginMotionBatch).
   */

  const MOTION = Object.freeze({
    fast: 120,
    base: 190,
    slow: 260,
    stagger: 32,
    easeOut: "outQuart",
    easeSoft: "outCubic",
  });

  /** @type {WeakMap<Element, any>} */
  const activeAnimations = new WeakMap();
  /** @type {WeakMap<Element, any>} */
  const activeNumberAnimations = new WeakMap();
  /** Elements that already played their "enter" animation. */
  const enteredElements = new WeakSet();
  let motionSuppressDepth = 0;
  let motionStarted = false;

  function getAnime() {
    const g = /** @type {any} */ (globalThis);
    return g.__harborPanelAnime || null;
  }

  /**
   * Inline `transform` an element had before its animation started.
   *
   * anime.js writes its own transform and leaves it behind when the tween
   * ends. A leftover `transform: translate(...)` is never `none`, so the
   * element silently becomes the containing block for its `position: fixed`
   * descendants — the `.agent-menu` (a child of `#agentsScreen`) is placed
   * from viewport coordinates and jumped off-screen as soon as the screen
   * open animation started leaving `translateY(0px)` on the screen. It also
   * overrides CSS transforms used for centering. Put the previous value back
   * when the tween ends or is cancelled.
   *
   * @type {WeakMap<Element, string>}
   */
  const transformRestore = new WeakMap();

  /** True when the tween animates a `transform`-based property. */
  function animatesTransform(params) {
    const p = /** @type {Record<string, any>} */ (params || {});
    return ["x", "y", "z", "scale", "rotate", "translate"].some((key) =>
      Object.prototype.hasOwnProperty.call(p, key)
    );
  }

  /** @param {any} el */
  function rememberInlineTransform(el) {
    if (!el) {
      return;
    }
    transformRestore.set(el, el.style.transform);
  }

  /** @param {any} el */
  function restoreInlineTransform(el) {
    if (!el || !transformRestore.has(el)) {
      return;
    }
    const prev = transformRestore.get(el);
    transformRestore.delete(el);
    el.style.transform = prev;
  }

  /** True when the user asked the OS/IDE to reduce motion. */
  export function prefersReducedMotion() {
    try {
      return Boolean(
        typeof window !== "undefined" &&
          window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    } catch {
      return false;
    }
  }

  /** Explicit motion helpers work even while an automatic batch is pending. */
  function motionActive() {
    return !prefersReducedMotion();
  }

  /**
   * Suppress automatic (observer-driven) enter animations while a batch
   * (history restore / messagesReplaced) renders.
   *
   * MutationObserver callbacks run as microtasks *after* the synchronous
   * render ends, so the release itself is deferred by one microtask: the
   * observer callback queued during the render still sees the suppression
   * flag, while explicit animations called right after renderMessages keep
   * working.
   */
  export function beginMotionBatch() {
    motionSuppressDepth += 1;
  }

  export function endMotionBatch() {
    const release = () => {
      motionSuppressDepth = Math.max(0, motionSuppressDepth - 1);
    };
    if (typeof queueMicrotask === "function") {
      queueMicrotask(release);
    } else {
      setTimeout(release, 0);
    }
  }

  function cancelElementMotion(el) {
    if (!el) {
      return;
    }
    const prev = activeAnimations.get(el);
    if (prev) {
      activeAnimations.delete(el);
      try {
        prev.cancel();
      } catch {
        /* ignore */
      }
    }
    restoreInlineTransform(el);
  }

  /**
   * @param {any} el
   * @param {Record<string, any>} params
   */
  function play(el, params) {
    if (!el || !motionActive()) {
      return null;
    }
    const anime = getAnime();
    if (!anime) {
      return null;
    }
    cancelElementMotion(el);
    if (animatesTransform(params)) {
      rememberInlineTransform(el);
    }
    const userOnComplete = params ? params.onComplete : undefined;
    try {
      const animation = anime.animate(el, {
        ...params,
        onComplete: () => {
          restoreInlineTransform(el);
          if (typeof userOnComplete === "function") {
            userOnComplete();
          }
        },
      });
      activeAnimations.set(el, animation);
      return animation;
    } catch {
      restoreInlineTransform(el);
      return null;
    }
  }

  /**
   * @param {Iterable<any>} elements
   * @param {Record<string, any>} params
   * @param {number} [staggerMs]
   */
  function playMany(elements, params, staggerMs) {
    if (!motionActive()) {
      return null;
    }
    const anime = getAnime();
    if (!anime) {
      return null;
    }
    const list = Array.from(elements || []).filter(Boolean);
    if (!list.length) {
      return null;
    }
    list.forEach(cancelElementMotion);
    if (animatesTransform(params)) {
      list.forEach(rememberInlineTransform);
    }
    const userOnComplete = params ? params.onComplete : undefined;
    try {
      const animation = anime.animate(list, {
        ...params,
        delay: anime.stagger(staggerMs == null ? MOTION.stagger : staggerMs),
        onComplete: () => {
          list.forEach(restoreInlineTransform);
          if (typeof userOnComplete === "function") {
            userOnComplete();
          }
        },
      });
      list.forEach((el) => activeAnimations.set(el, animation));
      return animation;
    } catch {
      list.forEach(restoreInlineTransform);
      return null;
    }
  }

  /** Fade + short lift for a newly appended message. */
  export function animateMessageIn(el) {
    if (!el || enteredElements.has(el)) {
      return;
    }
    enteredElements.add(el);
    play(el, {
      opacity: [0, 1],
      y: [6, 0],
      duration: 200,
      ease: MOTION.easeOut,
    });
  }

  /** Fade + short lift for a new timeline step / tool card. */
  export function animateStepIn(el) {
    if (!el || enteredElements.has(el)) {
      return;
    }
    enteredElements.add(el);
    play(el, {
      opacity: [0, 1],
      y: [4, 0],
      duration: 180,
      ease: MOTION.easeOut,
    });
  }

  /** Fade + slight lift for a new card/group (tool group, welcome, plan card). */
  export function animateCardIn(el) {
    if (!el || enteredElements.has(el)) {
      return;
    }
    enteredElements.add(el);
    play(el, {
      opacity: [0, 1],
      y: [6, 0],
      scale: [0.992, 1],
      duration: MOTION.base,
      ease: MOTION.easeOut,
    });
  }

  /** Stagger a freshly rendered list (agents, archive, options). */
  export function animateStaggerIn(elements, staggerMs) {
    const all = Array.from(elements || []).filter(Boolean);
    const list = all.filter((el) => !enteredElements.has(el));
    list.forEach((el) => enteredElements.add(el));
    // Harbor Desktop swaps the shared chat list between projects inside one
    // frame; the host marks the container to keep that remount silent, so the
    // list does not fade/lift in on every project switch.
    if (all.some((el) => el.closest?.("[data-no-enter-anim]"))) {
      return;
    }
    playMany(
      list,
      {
        opacity: [0, 1],
        y: [5, 0],
        duration: 180,
        ease: MOTION.easeOut,
      },
      staggerMs == null ? MOTION.stagger : staggerMs
    );
  }

  /** Subtle scale confirmation for a state-changing control (send/stop, counter). */
  export function pulseElement(el) {
    if (!el) {
      return;
    }
    play(el, {
      scale: [1, 1.06, 1],
      duration: 260,
      ease: "inOutSine",
    });
  }

  /** Short emphasis for a focused search hit / jump target. */
  export function flashElement(el) {
    if (!el) {
      return;
    }
    play(el, {
      opacity: [0.62, 1],
      scale: [1.015, 1],
      duration: 280,
      ease: MOTION.easeSoft,
    });
  }

  /**
   * Animate an expandable container from 0 to its measured height.
   * Used for accordions / timeline bodies toggled via the `hidden` attribute
   * or a class.
   */
  export function animateExpand(el) {
    if (!el || !motionActive()) {
      return;
    }
    const anime = getAnime();
    if (!anime) {
      return;
    }
    let height = 0;
    try {
      height = el.scrollHeight || 0;
    } catch {
      height = 0;
    }
    if (!height) {
      play(el, {
        opacity: [0, 1],
        duration: MOTION.base,
        ease: MOTION.easeOut,
      });
      return;
    }
    cancelElementMotion(el);
    el.style.height = "0px";
    el.style.overflow = "hidden";
    try {
      const animation = anime.animate(el, {
        height: [0, height],
        opacity: [0, 1],
        duration: MOTION.base,
        ease: MOTION.easeSoft,
        onComplete: () => {
          activeAnimations.delete(el);
          el.style.height = "";
          el.style.overflow = "";
          el.style.opacity = "";
        },
      });
      activeAnimations.set(el, animation);
    } catch {
      el.style.height = "";
      el.style.overflow = "";
    }
  }

  /**
   * Animate an expanded container down to 0, then run `done` (which usually
   * applies the class/hidden attribute that collapses it in CSS).
   */
  export function animateCollapse(el, done) {
    if (!el || !motionActive()) {
      if (done) {
        done();
      }
      return null;
    }
    const anime = getAnime();
    if (!anime) {
      if (done) {
        done();
      }
      return null;
    }
    let height = 0;
    try {
      height = el.getBoundingClientRect().height || el.scrollHeight || 0;
    } catch {
      height = 0;
    }
    if (!height) {
      if (done) {
        done();
      }
      return null;
    }
    cancelElementMotion(el);
    el.style.height = `${height}px`;
    el.style.overflow = "hidden";
    try {
      const animation = anime.animate(el, {
        height: [height, 0],
        opacity: [1, 0],
        duration: MOTION.fast,
        ease: MOTION.easeSoft,
        onComplete: () => {
          activeAnimations.delete(el);
          el.style.height = "";
          el.style.overflow = "";
          el.style.opacity = "";
          if (done) {
            done();
          }
        },
      });
      activeAnimations.set(el, animation);
      return animation;
    } catch {
      el.style.height = "";
      el.style.overflow = "";
      if (done) {
        done();
      }
      return null;
    }
  }

  /**
   * Tween a numeric value through anime.js and feed it to `onUpdate`.
   * Cancels a previous tween keyed by `keyEl` (e.g. an SVG ring / counter).
   */
  export function animateNumber(keyEl, from, to, duration, onUpdate) {
    const start = Number.isFinite(Number(from)) ? Number(from) : 0;
    const end = Number.isFinite(Number(to)) ? Number(to) : start;
    if (typeof onUpdate !== "function") {
      return null;
    }
    if (!motionActive()) {
      onUpdate(end);
      return null;
    }
    const anime = getAnime();
    if (!anime) {
      onUpdate(end);
      return null;
    }
    if (keyEl) {
      const prev = activeNumberAnimations.get(keyEl);
      if (prev) {
        activeNumberAnimations.delete(keyEl);
        try {
          prev.cancel();
        } catch {
          /* ignore */
        }
      }
    }
    const state = { value: start };
    try {
      if (start !== end) {
        onUpdate(start);
      }
      const animation = anime.animate(state, {
        value: end,
        duration: duration == null ? MOTION.base : duration,
        ease: MOTION.easeOut,
        onUpdate: () => onUpdate(state.value),
        onComplete: () => {
          if (keyEl) {
            activeNumberAnimations.delete(keyEl);
          }
          onUpdate(end);
        },
      });
      if (keyEl) {
        activeNumberAnimations.set(keyEl, animation);
      }
      return animation;
    } catch {
      onUpdate(end);
      return null;
    }
  }

  /** Fade an element out, then run `done` (or immediately when motion is off). */
  export function animateOut(el, done) {
    if (!el || !motionActive()) {
      if (done) {
        done();
      }
      return null;
    }
    const anime = getAnime();
    if (!anime) {
      if (done) {
        done();
      }
      return null;
    }
    cancelElementMotion(el);
    try {
      const animation = anime.animate(el, {
        opacity: [1, 0],
        duration: MOTION.fast,
        ease: MOTION.easeSoft,
        onComplete: () => {
          activeAnimations.delete(el);
          if (done) {
            done();
          }
        },
      });
      activeAnimations.set(el, animation);
      return animation;
    } catch {
      if (done) {
        done();
      }
      return null;
    }
  }

  /** Popovers, menus, modals, screens — matched by their existing classes. */
  const OPEN_TARGETS = [
    ".model-menu",
    ".composer-plus-menu",
    ".mention-menu",
    ".context-popover",
    ".settings-modal",
    ".settings-panel",
    ".screen",
    ".copy-toast",
    ".settings-save-status",
    ".agent-status",
    ".proposed-plan-body",
    ".chat-search-panel",
    ".chat-search-results",
    ".img-lightbox",
    ".agent-menu",
    ".todo-dock",
    ".todo-dock-panel",
    ".todo-plan-list",
    ".spec-dock",
    ".spec-dock-panel",
    ".settings-prompt-body",
    ".tool-group-body",
    ".agent-chats",
    ".composer-plan-actions",
    ".composer-scm-actions",
    ".message-queue",
    ".attach-preview",
    ".selection-preview",
    ".composer-drop-hint",
    ".feed-jump",
    ".feed-turn-tip",
    ".settings-model-tip",
  ].join(",");

  const EXPAND_TARGETS = [
    ".tool-group-body",
    ".todo-dock-panel",
    ".todo-plan-list",
    ".spec-dock-panel",
    ".settings-prompt-body",
    ".agent-chats",
    ".proposed-plan-body",
    ".context-pop-list-body",
  ].join(",");

  const MENU_OPTION_SELECTOR = [
    ".model-option",
    ".composer-plus-item",
    ".agent-menu-item",
    ".chat-search-result",
    ".context-pop-row",
    ".context-pop-list-toggle",
    ".context-pop-stat",
  ].join(",");

  function animateOpenSurface(el) {
    if (!el || !motionActive()) {
      return;
    }
    if (el.matches(".settings-modal")) {
      const backdrop = el.querySelector(".settings-modal-backdrop");
      const card = el.querySelector(".settings-modal-card");
      if (backdrop) {
        play(backdrop, {
          opacity: [0, 1],
          duration: 160,
          ease: MOTION.easeOut,
        });
      }
      if (card) {
        play(card, {
          opacity: [0, 1],
          y: [8, 0],
          scale: [0.97, 1],
          duration: 200,
          ease: MOTION.easeOut,
        });
      }
      return;
    }
    if (el.matches(".img-lightbox")) {
      const img = el.querySelector(".img-lightbox-img");
      play(el, {
        opacity: [0, 1],
        duration: 160,
        ease: MOTION.easeOut,
      });
      if (img) {
        play(img, {
          scale: [0.96, 1],
          duration: 200,
          ease: MOTION.easeOut,
        });
      }
      return;
    }
    if (
      el.matches(
        ".copy-toast, .settings-save-status, .feed-jump, .feed-turn-tip"
      )
    ) {
      // These elements use CSS transforms for centering/positioning
      // (translateX(-50%) / translateY(-50%)) — opacity only, never `y`/`scale`,
      // or anime's inline transform would overwrite the CSS one and break layout.
      play(el, {
        opacity: [0, 1],
        duration: 160,
        ease: MOTION.easeOut,
      });
      return;
    }
    if (el.matches(".agents-rail")) {
      // The agents rail has its own CSS slide/fade transition keyed off
      // `.is-rail-open` on .workspace-shell; animating it here would fight the
      // transition and could leave an inline opacity/transform on the parent of
      // the `position: fixed` .agent-menu.
      return;
    }
    if (el.matches(".screen")) {
      // Opacity only: a screen hosts `position: fixed` UI (`.agent-menu` in
      // #agentsScreen), and any transform on the screen makes it the
      // containing block for those descendants — the menu is placed from
      // viewport coordinates and flies off-screen. Same rule as the
      // centered popovers above: never `y`/`scale` here.
      play(el, {
        opacity: [0, 1],
        duration: MOTION.base,
        ease: MOTION.easeOut,
      });
      return;
    }
    if (el.matches(EXPAND_TARGETS)) {
      animateExpand(el);
      return;
    }
    if (el.matches(".settings-panel")) {
      play(el, {
        opacity: [0, 1],
        y: [4, 0],
        duration: MOTION.base,
        ease: MOTION.easeOut,
      });
      return;
    }
    if (
      el.matches(
        ".todo-dock, .spec-dock, .composer-plan-actions, .composer-scm-actions, .message-queue, .attach-preview, .selection-preview, .agent-status"
      )
    ) {
      play(el, {
        opacity: [0, 1],
        y: [4, 0],
        duration: MOTION.base,
        ease: MOTION.easeOut,
      });
      return;
    }
    // Menus, popovers, search panels, tooltips.
    play(el, {
      opacity: [0, 1],
      y: [4, 0],
      scale: [0.98, 1],
      duration: MOTION.fast + 30,
      ease: MOTION.easeOut,
    });
    const options = el.querySelectorAll(MENU_OPTION_SELECTOR);
    if (options.length && options.length <= 40) {
      playMany(
        options,
        {
          opacity: [0, 1],
          y: [3, 0],
          duration: MOTION.fast,
          ease: MOTION.easeOut,
        },
        16
      );
    }
  }

  /** Auto-enter rules for newly added DOM nodes (history remount is suppressed). */
  function handleAddedNode(node) {
    if (!node || node.nodeType !== 1) {
      return;
    }
    const el = /** @type {Element} */ (node);
    if (el.matches(".msg-wrap")) {
      // The send fly-ghost has its own WAAPI flight animation; animating it
      // again from the observer fights that transform and makes it jitter.
      // A live streaming answer also must not fade in as an empty bubble —
      // its text is painted synchronously on the first delta and the reveal
      // mask owns the motion.
      if (
        !el.classList.contains("msg-fly-ghost") &&
        !el.querySelector(".msg.assistant.is-streaming")
      ) {
        animateMessageIn(el);
      }
      return;
    }
    if (el.matches(".agent-step")) {
      animateStepIn(el);
      return;
    }
    if (el.matches(".context-pop-list-body")) {
      animateExpand(el);
      return;
    }
    if (el.matches(".context-pop-lists")) {
      const listBody = el.querySelector(".context-pop-list-body");
      if (listBody) {
        animateExpand(listBody);
      }
      return;
    }
    if (
      el.matches(
        ".tool-group, .chat-welcome, .proposed-plan-card, .mcp-server-card, .plugin-settings-block"
      )
    ) {
      animateCardIn(el);
      return;
    }
    if (
      el.matches(
        ".attach-preview > *, .selection-preview > *, .message-queue > .message-queue-item"
      )
    ) {
      animateStepIn(el);
    }
  }

  function handleClassMutation(el, oldValue) {
    if (!el || !el.matches) {
      return;
    }
    if (el.matches(".tool-group.agent-timeline")) {
      const wasCollapsed = String(oldValue || "").includes("is-collapsed");
      const isCollapsed = el.classList.contains("is-collapsed");
      if (wasCollapsed && !isCollapsed) {
        const body = el.querySelector(".tool-group-body");
        if (body) {
          animateExpand(body);
        }
      } else if (!wasCollapsed && isCollapsed) {
        const body = el.querySelector(".tool-group-body");
        if (body) {
          cancelElementMotion(body);
        }
      }
      return;
    }
    if (el.matches(".agent-block")) {
      const wasOpen = String(oldValue || "").includes("is-open");
      const isOpen = el.classList.contains("is-open");
      if (!wasOpen && isOpen) {
        const chats = el.querySelector(".agent-chats");
        if (chats) {
          animateExpand(chats);
        }
      }
      return;
    }
    if (el.matches(".mcp-status-dot")) {
      const wasConnected = String(oldValue || "").includes("is-connected");
      const wasError = String(oldValue || "").includes("is-error");
      const isConnected = el.classList.contains("is-connected");
      const isError = el.classList.contains("is-error");
      if (
        (wasConnected !== isConnected || wasError !== isError) &&
        (isConnected || isError)
      ) {
        pulseElement(el);
      }
    }
  }

  /**
   * Install one observer for the whole panel: surfaces opening via `hidden`
   * and nodes entering the feed/timeline. Called from 23-panel-init.js.
   */
  export function initPanelMotion() {
    if (motionStarted) {
      return;
    }
    motionStarted = true;
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") {
      return;
    }
    const root = document.body || document.documentElement;
    if (!root) {
      return;
    }
    const observer = new MutationObserver((mutations) => {
      if (motionSuppressDepth > 0) {
        return;
      }
      for (const mutation of mutations) {
        if (mutation.type === "attributes") {
          const el = /** @type {Element} */ (mutation.target);
          if (!el || !el.matches) {
            continue;
          }
          if (mutation.attributeName === "hidden") {
            const isHidden = el.hasAttribute("hidden");
            if (!isHidden && el.matches(OPEN_TARGETS)) {
              animateOpenSurface(el);
            } else if (isHidden) {
              cancelElementMotion(el);
            }
          } else if (mutation.attributeName === "class") {
            handleClassMutation(el, mutation.oldValue);
          } else if (mutation.attributeName === "data-status") {
            const status = el.getAttribute("data-status");
            if (
              status === "done" &&
              mutation.oldValue !== "done" &&
              el.matches(".agent-step")
            ) {
              const icon = el.querySelector(".agent-step-icon, .todo-plan-item-icon");
              if (icon) {
                pulseElement(icon);
              }
            }
          }
        } else if (mutation.type === "childList") {
          for (const node of mutation.addedNodes) {
            handleAddedNode(node);
          }
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "data-status"],
      attributeOldValue: true,
    });
  }
