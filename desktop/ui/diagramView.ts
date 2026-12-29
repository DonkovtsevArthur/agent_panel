// Блок-схемы в правой панели Harbor Desktop: файл диаграммы (.mmd или JSON-граф
// из .harbor/diagrams/) рендерится в SVG тем же движком, что и карточки диаграмм
// в чате (media/src/panel/lib/diagram-*.js — чистые функции, общий код).
// Под схемой — свёрнутый исходник; клик по блоку с href открывает файл.

import { parseDiagramSource } from "../../media/src/panel/lib/diagram-parse.js";
import { layoutDiagram } from "../../media/src/panel/lib/diagram-layout.js";
import { diagramToSvg } from "../../media/src/panel/lib/diagram-svg.js";
import {
  diagramApplyZoom,
  diagramZoomLabel,
  diagramZoomStep,
  openDiagramModal,
} from "../../media/src/panel/lib/diagram-dom.js";

/** Путь похож на файл диаграммы: расширение или каталог .harbor/diagrams/. */
export function looksLikeDiagramPath(file: string): boolean {
  const normalized = file.replace(/\\/g, "/").toLowerCase();
  return (
    normalized.endsWith(".mmd") ||
    normalized.endsWith(".mermaid") ||
    normalized.endsWith(".mm") ||
    normalized.includes("/.harbor/diagrams/") ||
    normalized.startsWith(".harbor/diagrams/")
  );
}

export type DiagramViewOptions = {
  /** Клик по блоку схемы с href → открыть файл (в правой панели). */
  onOpenFile?: (path: string) => void;
};

/**
 * Отрисовать блок-схему в контейнере просмотрщика. Возвращает false, когда
 * источник не разбирается — вызывающий показывает обычный текст файла.
 */
export function renderDiagramView(
  container: HTMLElement,
  source: string,
  options?: DiagramViewOptions
): boolean {
  const parsed = parseDiagramSource(String(source || ""));
  if (!parsed) return false;
  const layout = layoutDiagram(parsed.graph);
  if (!layout || !layout.nodes.length) return false;

  const wrap = document.createElement("div");
  wrap.className = "desktop-diagram";
  const title = parsed.graph.title;
  if (title) {
    const titleEl = document.createElement("div");
    titleEl.className = "desktop-diagram-title";
    titleEl.textContent = String(title);
    wrap.append(titleEl);
  }
  const canvas = document.createElement("div");
  canvas.className = "desktop-diagram-canvas";
  canvas.innerHTML = diagramToSvg(layout);
  // Контролы зума: схема не сжимается до нечитаемого размера — её можно
  // увеличить (100%) и листать, или вписать по ширине (по умолчанию).
  const controls = document.createElement("div");
  controls.className = "desktop-diagram-controls";
  const zoomLabel = document.createElement("span");
  zoomLabel.className = "desktop-diagram-zoom-label";
  const makeZoomButton = (label: string, title: string, action: () => void): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "desktop-diagram-zoom-btn";
    button.title = title;
    button.textContent = label;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      action();
      zoomLabel.textContent = diagramZoomLabel(canvas);
    });
    return button;
  };
  // Клик по схеме (или «Развернуть») — модалка с крупной схемой: зум и
  // панорама перетаскиванием; клик по блоку с href открывает файл.
  const openModal = (): void => {
    openDiagramModal({
      svgHtml: canvas.innerHTML,
      title: String(parsed.graph.title || "Блок-схема"),
      onOpenFile: options && options.onOpenFile ? options.onOpenFile : undefined,
      labels: {
        close: "Закрыть",
        zoomIn: "Увеличить",
        zoomOut: "Уменьшить",
        zoomFit: "Вписать",
      },
    });
  };
  canvas.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const node = target && typeof target.closest === "function"
      ? target.closest(".dg-node[data-href]")
      : null;
    const href = node ? String(node.getAttribute("data-href") || "").trim() : "";
    if (href && options && options.onOpenFile) {
      event.preventDefault();
      options.onOpenFile(href);
      return;
    }
    openModal();
  });

  controls.append(
    makeZoomButton("−", "Уменьшить", () => void diagramZoomStep(canvas, -1)),
    zoomLabel,
    makeZoomButton("+", "Увеличить", () => void diagramZoomStep(canvas, 1)),
    makeZoomButton("Вписать", "Вписать по ширине", () => diagramApplyZoom(canvas, "fit")),
    makeZoomButton("Развернуть", "Открыть схему в модалке", openModal)
  );
  zoomLabel.textContent = diagramZoomLabel(canvas);
  wrap.append(controls, canvas);

  const details = document.createElement("details");
  details.className = "desktop-diagram-details";
  const summary = document.createElement("summary");
  summary.textContent = "Исходник диаграммы";
  const pre = document.createElement("pre");
  pre.className = "desktop-file-code";
  pre.textContent = String(source || "");
  details.append(summary, pre);
  wrap.append(details);

  container.append(wrap);
  return true;
}
