  import { host, t } from "./01-bootstrap-i18n.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { parseDiagramSource } from "./lib/diagram-parse.js";
  import { layoutDiagram } from "./lib/diagram-layout.js";
  import { diagramToSvg } from "./lib/diagram-svg.js";
  import { diagramApplyZoom, diagramZoomLabel, diagramZoomStep, openDiagramModal } from "./lib/diagram-dom.js";
  import { showCopyToast } from "./17-message-render.js";

  /**
   * Diagram cards (docs/sdd/diagrams-maps, tasks.md T-3.1 / T-3.2).
   *
   * One renderer for both surfaces: ```mermaid / ```diagram code fences in
   * message text (via `renderCodeBlockHtml`) and the `render_diagram` tool step
   * card (via `renderGeneratedExtras`). Pipeline is fully synchronous —
   * parse (lib/diagram-parse.js) → layout (lib/diagram-layout.js) → SVG string
   * (lib/diagram-svg.js) — so the HTML comes back in one pass, no post-processing
   * of the message innerHTML.
   */

  /**
   * Build the diagram card HTML. Returns "" when the source does not parse —
   * callers fall back to a plain code block.
   * @param {string} rawSource Mermaid flowchart subset or a v1 graph JSON
   * @param {{filePath?: string}} [opts] adds an «open file» button when set
   */
  export function renderDiagramHtml(rawSource, opts) {
    const options = opts || {};
    const source = String(rawSource || "").replace(/\n$/, "");
    const parsed = parseDiagramSource(source);
    if (!parsed) {
      return "";
    }
    const layout = layoutDiagram(parsed.graph);
    if (!layout || !layout.nodes.length) {
      return "";
    }
    const svg = diagramToSvg(layout);
    const title = parsed.graph.title
      ? `<div class="harbor-diagram-title">${escapeHtml(parsed.graph.title)}</div>`
      : "";
    const copySvgLabel = escapeHtml(t("diagramCopySvg"));
    const copySrcLabel = escapeHtml(t("diagramCopySource"));
    const srcLabel = escapeHtml(t("diagramSource"));
    const zoomInLabel = escapeHtml(t("diagramZoomIn"));
    const zoomOutLabel = escapeHtml(t("diagramZoomOut"));
    const zoomFitLabel = escapeHtml(t("diagramZoomFit"));
    const expandLabel = escapeHtml(t("diagramExpand"));
    const filePath = String(options.filePath || "").trim();
    const openBtn = filePath
      ? `<button type="button" class="generated-open-btn" data-path="${escapeHtml(filePath)}">` +
        `<span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>` +
        `${escapeHtml(t("openGeneratedFile"))}</button>`
      : "";
    return (
      `<div class="harbor-diagram" data-lang="${parsed.kind}">` +
      title +
      `<div class="harbor-diagram-canvas">${svg}</div>` +
      `<div class="harbor-diagram-actions">` +
      `<button type="button" class="harbor-diagram-btn harbor-diagram-zoom-out" title="${zoomOutLabel}">` +
      `<span class="material-symbols-outlined" aria-hidden="true">zoom_out</span></button>` +
      `<span class="harbor-diagram-zoom-label">100%</span>` +
      `<button type="button" class="harbor-diagram-btn harbor-diagram-zoom-in" title="${zoomInLabel}">` +
      `<span class="material-symbols-outlined" aria-hidden="true">zoom_in</span></button>` +
      `<button type="button" class="harbor-diagram-btn harbor-diagram-zoom-fit" title="${zoomFitLabel}">` +
      `<span class="material-symbols-outlined" aria-hidden="true">fit_screen</span></button>` +
      `<button type="button" class="harbor-diagram-btn harbor-diagram-expand" title="${expandLabel}">` +
      `<span class="material-symbols-outlined" aria-hidden="true">open_in_full</span></button>` +
      `<button type="button" class="harbor-diagram-btn harbor-diagram-copy-svg" title="${copySvgLabel}">${copySvgLabel}</button>` +
      `<button type="button" class="harbor-diagram-btn harbor-diagram-copy-src" title="${copySrcLabel}">${copySrcLabel}</button>` +
      openBtn +
      `</div>` +
      `<details class="harbor-diagram-details">` +
      `<summary>${srcLabel}</summary>` +
      `<pre class="harbor-diagram-source"><code>${escapeHtml(source)}</code></pre>` +
      `</details>` +
      `</div>\n`
    );
  }

  /** Открыть схему карточки в модалке (крупный вид, зум, панорама). */
  function openCardDiagramModal(card) {
    const canvas = card ? card.querySelector(".harbor-diagram-canvas") : null;
    if (!canvas) {
      return;
    }
    const titleEl = card.querySelector(".harbor-diagram-title");
    openDiagramModal({
      svgHtml: canvas.innerHTML,
      title: titleEl ? titleEl.textContent || "" : "",
      onOpenFile: (path) => host.postMessage({ type: "openFile", path }),
      labels: {
        close: t("diagramClose"),
        zoomIn: t("diagramZoomIn"),
        zoomOut: t("diagramZoomOut"),
        zoomFit: t("diagramZoomFit"),
      },
    });
  }

  /** Clicks inside diagram cards: block → open file, buttons → copyText. */
  function onDiagramClick(event) {
    const target = event && event.target;
    if (!target || typeof target.closest !== "function") {
      return;
    }
    const node = target.closest(".dg-node[data-href]");
    if (node) {
      const href = String(node.getAttribute("data-href") || "").trim();
      if (href) {
        event.preventDefault();
        host.postMessage({ type: "openFile", path: href });
        return;
      }
    }
    const zoomInBtn = target.closest(".harbor-diagram-zoom-in");
    const zoomOutBtn = target.closest(".harbor-diagram-zoom-out");
    const zoomFitBtn = target.closest(".harbor-diagram-zoom-fit");
    const zoomBtn = zoomInBtn || zoomOutBtn || zoomFitBtn;
    if (zoomBtn) {
      const card = zoomBtn.closest(".harbor-diagram");
      const canvas = card ? card.querySelector(".harbor-diagram-canvas") : null;
      if (canvas) {
        if (zoomFitBtn) diagramApplyZoom(canvas, "fit");
        else diagramZoomStep(canvas, zoomInBtn ? 1 : -1);
        const label = card.querySelector(".harbor-diagram-zoom-label");
        if (label) label.textContent = diagramZoomLabel(canvas);
      }
      return;
    }
    const expandBtn = target.closest(".harbor-diagram-expand");
    const canvasEl = target.closest(".harbor-diagram-canvas");
    if (expandBtn || canvasEl) {
      // Клик по самой схеме или «Развернуть» → модалка с крупной схемой.
      openCardDiagramModal((expandBtn || canvasEl).closest(".harbor-diagram"));
      return;
    }
    const copySvgBtn = target.closest(".harbor-diagram-copy-svg");
    const copySrcBtn = target.closest(".harbor-diagram-copy-src");
    const btn = copySvgBtn || copySrcBtn;
    if (!btn) {
      return;
    }
    const card = btn.closest(".harbor-diagram");
    if (!card) {
      return;
    }
    if (copySvgBtn) {
      const svg = card.querySelector(".harbor-diagram-canvas svg");
      if (svg) {
        host.postMessage({ type: "copyText", text: svg.outerHTML });
        showCopyToast(t("copied"));
      }
      return;
    }
    const sourceEl = card.querySelector(".harbor-diagram-source");
    if (sourceEl) {
      host.postMessage({ type: "copyText", text: sourceEl.textContent || "" });
      showCopyToast(t("copied"));
    }
  }

  export function init16Diagrams() {
    document.addEventListener("click", onDiagramClick);
  }
