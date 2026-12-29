  /**
   * SVG builder for laid-out diagrams (design.md ADR-2 / tasks.md T-1.3).
   *
   * Pure string output — no DOM. The SVG is self-contained: layer colours and
   * text styles ship in an inline `<style>`, arrow heads are drawn as polygons
   * (no marker ids → no collisions between several inline SVGs on the page,
   * and a copied SVG stays valid on its own).
   */

  /** Layer → fill/stroke pair: light «paper» blocks (readable on any theme). */
  const DIAGRAM_LAYER_COLORS = {
    ui: { fill: "#e8f0fb", stroke: "#5b8fc9" },
    host: { fill: "#f0ecfa", stroke: "#8b7cc9" },
    pi: { fill: "#e9f6ef", stroke: "#5aa57e" },
    tool: { fill: "#faf2e2", stroke: "#c99a4e" },
    data: { fill: "#f9ecf5", stroke: "#c279ac" },
    shell: { fill: "#eef0f3", stroke: "#8a93a3" },
    neutral: { fill: "#f3f4f6", stroke: "#6b7480" },
  };

  const DIAGRAM_SVG_STYLE =
    ".dg-label{fill:#22262d;font:600 13px -apple-system,'Segoe UI',sans-serif}" +
    ".dg-sub{fill:#5c6672;font:400 11px -apple-system,'Segoe UI',sans-serif}" +
    ".dg-edge{fill:none;stroke:#98a2ae;stroke-width:1.2}" +
    ".dg-edge.dashed{stroke-dasharray:5 4}" +
    ".dg-edge.bold{stroke:#4a76b8;stroke-width:1.6}" +
    ".dg-arrow{fill:#98a2ae}" +
    ".dg-arrow.bold{fill:#4a76b8}" +
    ".dg-edge-label{fill:#4c5561;font:400 10.5px -apple-system,'Segoe UI',sans-serif}" +
    ".dg-edge-label-bg{fill:#f7f8fa;stroke:#c9ced6;stroke-width:0.7;rx:5}" +
    Object.entries(DIAGRAM_LAYER_COLORS)
      .map(([name, colors]) => `.dg-layer-${name}{fill:${colors.fill};stroke:${colors.stroke}}`)
      .join("");

  /** @param {string} raw */
  function escapeXml(raw) {
    // Built from unicode escapes so the entity text survives any transport.
    const amp = "\u0026amp;";
    const lt = "\u0026lt;";
    const gt = "\u0026gt;";
    const quot = "\u0026quot;";
    const apos = "\u0026#39;";
    return String(raw == null ? "" : raw)
      .replace(/&/g, amp)
      .replace(/</g, lt)
      .replace(/>/g, gt)
      .replace(/"/g, quot)
      .replace(/'/g, apos);
  }

  /**
   * Polyline path with rounded corners.
   * @param {Array<{x: number, y: number}>} points
   * @param {number} radius
   */
  function roundedPath(points, radius) {
    if (points.length < 3) {
      return `M ${points[0].x},${points[0].y} L ${points[points.length - 1].x},${points[points.length - 1].y}`;
    }
    let d = `M ${points[0].x},${points[0].y}`;
    for (let i = 1; i < points.length - 1; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      const next = points[i + 1];
      const inLen = Math.hypot(curr.x - prev.x, curr.y - prev.y) || 1;
      const outLen = Math.hypot(next.x - curr.x, next.y - curr.y) || 1;
      const r = Math.min(radius, inLen / 2, outLen / 2);
      const inX = curr.x - ((curr.x - prev.x) / inLen) * r;
      const inY = curr.y - ((curr.y - prev.y) / inLen) * r;
      const outX = curr.x + ((next.x - curr.x) / outLen) * r;
      const outY = curr.y + ((next.y - curr.y) / outLen) * r;
      d += ` L ${inX},${inY} Q ${curr.x},${curr.y} ${outX},${outY}`;
    }
    const last = points[points.length - 1];
    d += ` L ${last.x},${last.y}`;
    return d;
  }

  /**
   * Arrow-head triangle at `tip`, pointing along the last segment.
   * @param {Array<{x: number, y: number}>} points
   */
  function arrowHead(points) {
    const tip = points[points.length - 1];
    const prev = points[points.length - 2] || tip;
    const len = Math.hypot(tip.x - prev.x, tip.y - prev.y) || 1;
    const ux = (tip.x - prev.x) / len;
    const uy = (tip.y - prev.y) / len;
    const px = -uy;
    const py = ux;
    const baseX = tip.x - ux * 8;
    const baseY = tip.y - uy * 8;
    return [
      { x: tip.x, y: tip.y },
      { x: baseX + px * 3.6, y: baseY + py * 3.6 },
      { x: baseX - px * 3.6, y: baseY - py * 3.6 },
    ];
  }

  /**
   * Build a standalone SVG for a laid-out diagram.
   * @param {{width: number, height: number, nodes: Array<any>, edges: Array<any>}} layout
   * @returns {string}
   */
  function diagramToSvg(layout) {
    const parts = [];
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(layout.width)} ${Math.ceil(layout.height)}" ` +
        `class="harbor-diagram-svg" role="img">`
    );
    parts.push(`<style>${DIAGRAM_SVG_STYLE}</style>`);

    // Edges under the nodes so node boxes cover the line ends.
    for (const edge of layout.edges) {
      const styleClass = edge.style && edge.style !== "solid" ? ` ${edge.style}` : "";
      const points = edge.points;
      if (edge.loose && points.length === 2 && points[0].x === points[1].x && points[0].y === points[1].y) {
        // self loop
        const x = points[0].x;
        const y = points[0].y;
        const loop = [{ x: x - 16, y: y }, { x: x - 28, y: y - 34 }, { x: x + 28, y: y - 34 }, { x: x + 16, y: y }];
        parts.push(`<path class="dg-edge${styleClass}" d="${roundedPath(loop, 12)}"/>`);
        const head = arrowHead(loop);
        parts.push(`<polygon class="dg-arrow${styleClass}" points="${head.map((p) => `${p.x},${p.y}`).join(" ")}"/>`);
      } else if (edge.loose && points.length === 2) {
        const [a, b] = points;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const bow = [{ x: a.x, y: a.y }, { x: mx - dy * 0.18, y: my + dx * 0.18 }, { x: b.x, y: b.y }];
        parts.push(
          `<path class="dg-edge${styleClass}" d="M ${a.x},${a.y} Q ${bow[1].x},${bow[1].y} ${b.x},${b.y}"/>`
        );
        const head = arrowHead(bow);
        parts.push(`<polygon class="dg-arrow${styleClass}" points="${head.map((p) => `${p.x},${p.y}`).join(" ")}"/>`);
      } else {
        parts.push(`<path class="dg-edge${styleClass}" d="${roundedPath(points, 12)}"/>`);
        const head = arrowHead(points);
        parts.push(`<polygon class="dg-arrow${styleClass}" points="${head.map((p) => `${p.x},${p.y}`).join(" ")}"/>`);
        if (edge.bidir && points.length >= 2) {
          const tail = arrowHead([points[1], points[0]]);
          parts.push(`<polygon class="dg-arrow${styleClass}" points="${tail.map((p) => `${p.x},${p.y}`).join(" ")}"/>`);
        }
      }
      if (edge.label) {
        const labelW = Math.min(200, edge.label.length * 5.6 + 12);
        parts.push(
          `<rect class="dg-edge-label-bg" x="${edge.labelX - labelW / 2}" y="${edge.labelY - 11}" width="${labelW}" height="17"/>` +
            `<text class="dg-edge-label" x="${edge.labelX}" y="${edge.labelY}" text-anchor="middle">${escapeXml(edge.label)}</text>`
        );
      }
    }

    for (const node of layout.nodes) {
      const layer = DIAGRAM_LAYER_COLORS[node.layer] ? node.layer : "neutral";
      const href = node.href ? ` data-href="${escapeXml(node.href)}"` : "";
      const clickable = node.href ? ` dg-node-clickable` : "";
      parts.push(`<g class="dg-node dg-layer-${layer}${clickable}"${href}>`);
      if (node.shape === "diamond") {
        const cx = node.x + node.w / 2;
        const cy = node.y + node.h / 2;
        parts.push(
          `<polygon points="${cx},${node.y} ${node.x + node.w},${cy} ${cx},${node.y + node.h} ${node.x},${cy}"/>`
        );
      } else {
        const rx = node.shape === "stadium" ? node.h / 2 : node.shape === "round" ? 18 : 10;
        parts.push(`<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${rx}"/>`);
      }
      const labelStart = node.y + 22;
      node.lines.forEach((line, i) => {
        parts.push(
          `<text class="dg-label" x="${node.x + node.w / 2}" y="${labelStart + i * 17}" text-anchor="middle">${escapeXml(line)}</text>`
        );
      });
      const subStart = labelStart + node.lines.length * 17 - 4;
      node.subLines.forEach((line, i) => {
        parts.push(
          `<text class="dg-sub" x="${node.x + node.w / 2}" y="${subStart + i * 14}" text-anchor="middle">${escapeXml(line)}</text>`
        );
      });
      parts.push("</g>");
    }

    parts.push("</svg>");
    return parts.join("");
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { DIAGRAM_LAYER_COLORS, DIAGRAM_SVG_STYLE, diagramToSvg, escapeXml, roundedPath };
  }
