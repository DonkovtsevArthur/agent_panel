  /**
   * Diagram source parsing (iteration 1, design.md §3 / tasks.md T-1.1).
   *
   * Pure module — no DOM, require()-able from tests/*.test.js (CJS guard at the
   * bottom, same pattern as lib/markdown-prep.js).
   *
   * Input: either a v1 graph JSON (design.md §3.1) or a Mermaid flowchart subset
   * (§3.2). Output: a normalized `DiagramGraph` — the single model the layout
   * (`lib/diagram-layout.js`) and SVG builder (`lib/diagram-svg.js`) consume,
   * shared with the future project maps (iteration 2).
   */

  /** Layer → colour group; unknown layers fall back to "neutral". */
  const DIAGRAM_LAYERS = ["ui", "host", "pi", "tool", "data", "shell", "neutral"];

  /** Guard rail: bigger graphs render as a plain code block (design.md ADR-4). */
  const MAX_DIAGRAM_NODES = 200;

  /**
   * @typedef {Object} DiagramNode
   * @property {string} id
   * @property {string} label
   * @property {string} [sub]     secondary line under the label
   * @property {string} [layer]   one of DIAGRAM_LAYERS
   * @property {string} [href]    workspace path/URI opened on click
   * @property {string} [shape]   box | round | stadium | diamond
   */
  /**
   * @typedef {Object} DiagramEdge
   * @property {string} from
   * @property {string} to
   * @property {string} [label]
   * @property {string} [style]  solid | dashed | bold
   * @property {boolean} [bidir] draw an arrow head at both ends
   */
  /**
   * @typedef {Object} DiagramGraph
   * @property {number} version
   * @property {string} direction  TB | LR | BT | RL
   * @property {string} [title]
   * @property {DiagramNode[]} nodes
   * @property {DiagramEdge[]} edges
   */

  /** @param {string} raw @returns {string} */
  function cleanLabel(raw) {
    let s = String(raw == null ? "" : raw).trim();
    if (
      (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
      (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
    ) {
      s = s.slice(1, -1);
    }
    return s.replace(/\\n/g, "\n").replace(/\s+/g, " ").trim();
  }

  /** @param {string} raw @returns {string} */
  function normalizeDirection(raw) {
    const d = String(raw || "").toUpperCase();
    if (d === "TD" || d === "TB") return "TB";
    if (d === "LR") return "LR";
    if (d === "BT") return "BT";
    if (d === "RL") return "RL";
    return "TB";
  }

  /**
   * Validate + normalize a raw object into a DiagramGraph (design.md §3.1).
   * Unknown node ids on edges are dropped; duplicate ids keep the first node.
   * @param {any} raw
   * @returns {DiagramGraph|null}
   */
  function normalizeGraph(raw) {
    if (!raw || typeof raw !== "object") return null;
    const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : null;
    if (!rawNodes || rawNodes.length === 0) return null;
    if (rawNodes.length > MAX_DIAGRAM_NODES) return null;

    /** @type {Map<string, DiagramNode>} */
    const nodes = new Map();
    for (const entry of rawNodes) {
      if (!entry || typeof entry !== "object") continue;
      const id = String(entry.id || "").trim();
      if (!id || nodes.has(id)) continue;
      const layer = String(entry.layer || "").trim().toLowerCase();
      /** @type {DiagramNode} */
      const node = {
        id,
        label: cleanLabel(entry.label) || id,
      };
      const sub = cleanLabel(entry.sub);
      if (sub) node.sub = sub;
      if (DIAGRAM_LAYERS.includes(layer)) node.layer = layer;
      const href = String(entry.href || "").trim();
      if (href) node.href = href;
      const shape = String(entry.shape || "").trim().toLowerCase();
      if (shape === "box" || shape === "round" || shape === "stadium" || shape === "diamond") {
        node.shape = shape;
      }
      nodes.set(id, node);
    }
    if (nodes.size === 0) return null;

    /** @type {DiagramEdge[]} */
    const edges = [];
    const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
    for (const entry of rawEdges) {
      if (!entry || typeof entry !== "object") continue;
      const from = String(entry.from || "").trim();
      const to = String(entry.to || "").trim();
      if (!from || !to || !nodes.has(from) || !nodes.has(to)) continue;
      const label = cleanLabel(entry.label);
      const style = String(entry.style || "").trim().toLowerCase();
      /** @type {DiagramEdge} */
      const edge = { from, to };
      if (label) edge.label = label;
      if (style === "solid" || style === "dashed" || style === "bold") edge.style = style;
      if (entry.bidir) edge.bidir = true;
      edges.push(edge);
    }

    return {
      version: 1,
      direction: normalizeDirection(raw.direction),
      ...(raw.title ? { title: cleanLabel(raw.title) } : {}),
      nodes: [...nodes.values()],
      edges,
    };
  }

  /**
   * Scan one balanced bracket pair starting at `open` ("[", "(" or "{").
   * `((...))` is the Mermaid "circle/stadium" shape — a doubled pair.
   * Returns the inner text and the index after the closing bracket, or null.
   * @param {string} text
   * @param {number} open
   * @returns {{inner: string, end: number, shape: string}|null}
   */
  function readBracket(text, open) {
    const opener = text[open];
    const doubled = opener === "(" && text[open + 1] === "(";
    const innerStart = open + (doubled ? 2 : 1);
    const closer = opener === "[" ? "]" : opener === "{" ? "}" : ")";
    const shape = opener === "[" ? "box" : opener === "{" ? "diamond" : doubled ? "stadium" : "round";
    let depth = 1;
    let quote = "";
    let j = innerStart;
    while (j < text.length) {
      const ch = text[j];
      if (quote) {
        if (ch === "\\" && j + 1 < text.length) j += 2;
        else {
          if (ch === quote) quote = "";
          j += 1;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        j += 1;
        continue;
      }
      const dblOpen = doubled && ch === opener && text[j + 1] === opener;
      const sglOpen = !doubled && ch === opener;
      if (dblOpen || sglOpen) {
        depth += 1;
        j += dblOpen ? 2 : 1;
        continue;
      }
      const dblClose = doubled && ch === closer && text[j + 1] === closer;
      const sglClose = !doubled && ch === closer;
      if (dblClose || sglClose) {
        depth -= 1;
        const end = j;
        j += dblClose ? 2 : 1;
        if (depth === 0) return { inner: text.slice(innerStart, end), end: j, shape };
        continue;
      }
      j += 1;
    }
    return null;
  }

  /**
   * Mermaid flowchart subset parser (design.md §3.2).
   * Supports: `flowchart|graph <DIR>` header, node atoms `A`, `A[label]`,
   * `A(label)`, `A{label}`, `A((label))`, `&`-chains, edges `-->`, `---`,
   * `-.->`, `==>`, with labels as `-- text -->`, `-. text .->`, `== text ==>`
   * or `-->|text|`. `subgraph`/`end`/`%%` lines are skipped.
   * @param {string} text
   * @returns {DiagramGraph|null}
   */
  function parseMermaidFlow(text) {
    const src = String(text || "");
    const header = /(?:^|\n)\s*(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i.exec(src);
    if (!header) return null;
    const direction = normalizeDirection(header[1]);

    /** @type {Map<string, DiagramNode>} */
    const nodes = new Map();
    /** @type {DiagramEdge[]} */
    const edges = [];

    /** @param {string} id @param {string} label @param {string} shape */
    const upsertNode = (id, label, shape) => {
      const existing = nodes.get(id);
      const cleaned = cleanLabel(label);
      if (existing) {
        if (cleaned && (existing.label === id || !existing.label)) existing.label = cleaned;
        if (shape && !existing.shape) existing.shape = shape;
        return;
      }
      /** @type {DiagramNode} */
      const node = { id, label: cleaned || id };
      if (shape) node.shape = shape;
      nodes.set(id, node);
    };

    for (const rawLine of src.split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("%%") || /^subgraph\b/i.test(line) || /^end$/i.test(line)) continue;
      if (/^(?:flowchart|graph|direction)\b/i.test(line)) continue;

      // Split the statement into operand groups separated by edges. A group is
      // one or more node atoms joined by `&` (`A & B --> C`).
      /** @type {Array<{nodes: Array<{id: string, label: string, shape: string}>}>} */
      const groups = [];
      /** @type {Array<{label: string, style: string, bidir: boolean}>} */
      const edgeDefs = [];
      let rest = line;
      let bad = false;

      const readGroup = () => {
        /** @type {Array<{id: string, label: string, shape: string}>} */
        const atoms = [];
        for (;;) {
          rest = rest.replace(/^\s+/, "");
          const idMatch = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(rest);
          if (!idMatch) return null;
          const id = idMatch[1];
          rest = rest.slice(id.length);
          let label = id;
          let shape = "";
          if (/^[[({]/.test(rest)) {
            const bracket = readBracket(rest, 0);
            if (!bracket) return null;
            label = bracket.inner;
            shape = bracket.shape;
            rest = rest.slice(bracket.end);
          }
          atoms.push({ id, label, shape });
          rest = rest.replace(/^\s+/, "");
          if (rest.startsWith("&")) {
            rest = rest.slice(1);
            continue;
          }
          return atoms;
        }
      };

      const readEdge = () => {
        rest = rest.replace(/^\s+/, "");
        const bidir = /^<(-\.->|-->)\s*/.exec(rest);
        if (bidir) {
          rest = rest.slice(bidir[0].length);
          return { label: "", style: bidir[1] === "-.->" ? "dashed" : "solid", bidir: true };
        }
        const forms = [
          // `(?!>)` / `(?!-)`: `-- text -->` must not swallow a plain `-->`
          // arrow followed by more statement text.
          { re: /^--(?!>)\s*([\s\S]*?)\s*-->/, style: "solid", labelGroup: 1 },
          { re: /^-\.(?!-)\s*([\s\S]*?)\s*\.->/, style: "dashed", labelGroup: 1 },
          { re: /^==(?!=)\s*([\s\S]*?)\s*==>/, style: "bold", labelGroup: 1 },
          { re: /^(-\.->|-->)\s*\|([^|]*)\|/, style: "", labelGroup: 2, styleFromGroup: 1 },
          { re: /^(==>|===)/, style: "bold", labelGroup: 0 },
          { re: /^(-\.->|-\.--)/, style: "dashed", labelGroup: 0 },
          { re: /^(-->|---)/, style: "solid", labelGroup: 0 },
        ];
        for (const form of forms) {
          const m = form.re.exec(rest);
          if (!m) continue;
          const label = form.labelGroup ? cleanLabel(m[form.labelGroup]) : "";
          let style = form.style;
          if (form.styleFromGroup) {
            style = m[form.styleFromGroup] === "-.->" ? "dashed" : "solid";
          }
          rest = rest.slice(m[0].length);
          return { label, style, bidir: false };
        }
        return null;
      };

      const first = readGroup();
      if (!first) continue;
      groups.push({ nodes: first });
      for (;;) {
        rest = rest.replace(/^\s+/, "");
        if (!rest) break;
        const edge = readEdge();
        if (!edge) {
          bad = true;
          break;
        }
        const next = readGroup();
        if (!next) {
          bad = true;
          break;
        }
        edgeDefs.push(edge);
        groups.push({ nodes: next });
      }
      if (bad || groups.length === 0) continue;

      for (const group of groups) {
        for (const atom of group.nodes) upsertNode(atom.id, atom.label, atom.shape);
      }
      for (let i = 0; i < edgeDefs.length; i += 1) {
        const def = edgeDefs[i];
        for (const from of groups[i].nodes) {
          for (const to of groups[i + 1].nodes) {
            /** @type {DiagramEdge} */
            const edge = { from: from.id, to: to.id };
            if (def.label) edge.label = def.label;
            if (def.style && def.style !== "solid") edge.style = def.style;
            if (def.bidir) edge.bidir = true;
            edges.push(edge);
          }
        }
      }
    }

    if (nodes.size === 0) return null;
    return normalizeGraph({
      version: 1,
      direction,
      nodes: [...nodes.values()],
      edges,
    });
  }

  /**
   * Parse any supported diagram source (graph JSON or Mermaid subset).
   * @param {string} text
   * @returns {{kind: "graph"|"mermaid", graph: DiagramGraph}|null}
   */
  function parseDiagramSource(text) {
    const src = String(text || "").trim();
    if (!src) return null;
    if (src.startsWith("{")) {
      try {
        const graph = normalizeGraph(JSON.parse(src));
        return graph ? { kind: "graph", graph } : null;
      } catch {
        return null;
      }
    }
    const graph = parseMermaidFlow(src);
    return graph ? { kind: "mermaid", graph } : null;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      DIAGRAM_LAYERS,
      MAX_DIAGRAM_NODES,
      normalizeGraph,
      parseMermaidFlow,
      parseDiagramSource,
    };
  }
