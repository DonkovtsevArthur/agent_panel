  /**
   * Diagram zoom controls (docs/sdd/diagrams-maps).
   *
   * Shared DOM helpers for the two diagram surfaces — the panel card
   * (media/src/panel/16b-diagrams.js) and the Desktop file viewer
   * (desktop/ui/diagramView.ts). The zoom state lives on the canvas element:
   * `dataset.zoom` is either "fit" (scale to width) or an explicit ratio.
   * The SVG keeps its natural size at 100% — wide diagrams scroll instead of
   * shrinking to unreadable text.
   */

  const DIAGRAM_ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2, 3];

  /** @param {Element | null} canvas @returns {number|null} null = fit */
  function diagramZoomValue(canvas) {
    const html = /** @type {HTMLElement | null} */ (canvas);
    const raw = html && html.dataset ? html.dataset.zoom : "";
    const num = Number(raw);
    return raw && Number.isFinite(num) && num > 0 ? num : null;
  }

  /**
   * Apply a zoom mode to the canvas: "fit" scales to width, a number scales
   * relative to the SVG's natural (viewBox) size.
   * @param {Element | null} canvas
   * @param {"fit"|number} mode
   */
  function diagramApplyZoom(canvas, mode) {
    const html = /** @type {HTMLElement | null} */ (canvas);
    const svg = /** @type {SVGSVGElement | null} */ (
      html && html.querySelector ? html.querySelector("svg") : null
    );
    if (!svg || !html) return;
    if (mode === "fit") {
      svg.style.width = "";
      svg.style.maxWidth = "";
      if (html.dataset) html.dataset.zoom = "fit";
      return;
    }
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const natural = (vb && vb.width) || svg.clientWidth || 0;
    if (!natural) return;
    svg.style.maxWidth = "none";
    svg.style.width = `${Math.round(natural * mode)}px`;
    if (html.dataset) html.dataset.zoom = String(mode);
  }

  /** Effective zoom right now (fit is measured from the rendered width). */
  function diagramEffectiveZoom(canvas) {
    const explicit = diagramZoomValue(canvas);
    if (explicit) return explicit;
    const html = /** @type {HTMLElement | null} */ (canvas);
    const svg = /** @type {SVGSVGElement | null} */ (
      html && html.querySelector ? html.querySelector("svg") : null
    );
    const vb = svg && svg.viewBox && svg.viewBox.baseVal;
    if (!svg || !vb || !vb.width) return 1;
    const rendered = svg.getBoundingClientRect ? svg.getBoundingClientRect().width : vb.width;
    return (rendered || vb.width) / vb.width;
  }

  /**
   * Step the zoom one level up (+1) or down (-1); returns the applied ratio.
   * @param {Element|null} canvas
   * @param {number} delta
   */
  function diagramZoomStep(canvas, delta) {
    const current = diagramEffectiveZoom(canvas);
    let level;
    if (delta > 0) {
      level = DIAGRAM_ZOOM_LEVELS.find((candidate) => candidate > current + 0.01);
      if (!level) level = DIAGRAM_ZOOM_LEVELS[DIAGRAM_ZOOM_LEVELS.length - 1];
    } else {
      const smaller = DIAGRAM_ZOOM_LEVELS.filter((candidate) => candidate < current - 0.01);
      level = smaller.length ? smaller[smaller.length - 1] : DIAGRAM_ZOOM_LEVELS[0];
    }
    diagramApplyZoom(canvas, level);
    return level;
  }

  /** Zoom label for the controls: "100%", "62%", … */
  function diagramZoomLabel(canvas) {
    return `${Math.round(diagramEffectiveZoom(canvas) * 100)}%`;
  }

  /**
   * Open a diagram in a modal overlay («Развернуть» / click on the diagram).
   * One DOM behaviour for both surfaces — the panel card and the Desktop file
   * viewer style `.dg-modal-*` themselves. The modal shows the SVG large with
   * zoom controls and drag-to-pan; nodes with `data-href` call `onOpenFile`.
   *
   * @param {{svgHtml: string, title?: string,
   *   onOpenFile?: (path: string) => void,
   *   labels?: {close?: string, zoomIn?: string, zoomOut?: string, zoomFit?: string}}} options
   * @returns {() => void} close
   */
  function openDiagramModal(options) {
    const doc = document;
    const labels = (options && options.labels) || {};
    const backdrop = doc.createElement("div");
    backdrop.className = "dg-modal-backdrop";
    const dialog = doc.createElement("div");
    dialog.className = "dg-modal";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");

    const head = doc.createElement("div");
    head.className = "dg-modal-head";
    const title = doc.createElement("div");
    title.className = "dg-modal-title";
    title.textContent = String((options && options.title) || "");
    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "dg-modal-close";
    closeBtn.title = labels.close || "Закрыть";
    closeBtn.setAttribute("aria-label", closeBtn.title);
    const closeIcon = doc.createElement("span");
    closeIcon.className = "material-symbols-outlined";
    closeIcon.setAttribute("aria-hidden", "true");
    closeIcon.textContent = "close";
    closeBtn.append(closeIcon);
    head.append(title, closeBtn);

    const tools = doc.createElement("div");
    tools.className = "dg-modal-tools";
    const canvas = doc.createElement("div");
    canvas.className = "dg-modal-canvas";
    canvas.innerHTML = String((options && options.svgHtml) || "");
    const zoomLabel = doc.createElement("span");
    zoomLabel.className = "dg-modal-zoom-label";
    /**
     * @param {string} iconName
     * @param {string} label
     * @param {() => void} action
     */
    const zoomButton = (iconName, label, action) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "dg-modal-tool-btn";
      button.title = label;
      button.setAttribute("aria-label", label);
      const icon = doc.createElement("span");
      icon.className = "material-symbols-outlined";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = iconName;
      button.append(icon);
      button.addEventListener("click", () => {
        action();
        zoomLabel.textContent = diagramZoomLabel(canvas);
      });
      return button;
    };
    tools.append(
      zoomButton("zoom_out", labels.zoomOut || "Уменьшить", () => void diagramZoomStep(canvas, -1)),
      zoomLabel,
      zoomButton("zoom_in", labels.zoomIn || "Увеличить", () => void diagramZoomStep(canvas, 1)),
      zoomButton("fit_screen", labels.zoomFit || "Вписать", () => diagramApplyZoom(canvas, "fit"))
    );
    zoomLabel.textContent = diagramZoomLabel(canvas);

    dialog.append(head, tools, canvas);
    backdrop.append(dialog);
    doc.body.append(backdrop);
    zoomLabel.textContent = diagramZoomLabel(canvas);

    // Drag-to-pan: the canvas scrolls under the pointer (grab / grabbing).
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    canvas.addEventListener("pointerdown", (event) => {
      dragging = true;
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
      startLeft = canvas.scrollLeft;
      startTop = canvas.scrollTop;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      canvas.scrollLeft = startLeft - dx;
      canvas.scrollTop = startTop - dy;
    });
    canvas.addEventListener("pointerup", () => {
      dragging = false;
    });

    canvas.addEventListener("click", (event) => {
      if (moved) return;
      const target = /** @type {Element | null} */ (event.target);
      const node = target && typeof target.closest === "function"
        ? target.closest(".dg-node[data-href]")
        : null;
      const href = node ? String(node.getAttribute("data-href") || "").trim() : "";
      if (href && options && options.onOpenFile) options.onOpenFile(href);
    });

    const close = () => {
      backdrop.remove();
      doc.removeEventListener("keydown", onKey);
    };
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    doc.addEventListener("keydown", onKey);
    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close();
    });
    return close;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      DIAGRAM_ZOOM_LEVELS,
      diagramApplyZoom,
      diagramEffectiveZoom,
      diagramZoomLabel,
      diagramZoomStep,
      diagramZoomValue,
      openDiagramModal,
    };
  }
