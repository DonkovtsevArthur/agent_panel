  /**
   * Layered graph layout (iteration 1, design.md ADR-2 / tasks.md T-1.2).
   *
   * Pure geometry — no DOM. Input is the normalized `DiagramGraph` from
   * `lib/diagram-parse.js`; output is placed nodes and routed edge points for
   * `lib/diagram-svg.js`. Sugiyama-lite: longest-path layering (back edges
   * ignored), barycenter ordering (two sweeps), row/column packing.
   *
   * Directions: TB (top→bottom), LR (left→right); BT/RL are TB/LR with flipped
   * coordinates. Edge routes are orthogonal polylines with one jog; "loose"
   * edges (back edges, same-layer, self loops) fall back to a straight bow.
   */

  /** @param {string} label @param {number} charsPerLine */
  function measureLabelLines(label, charsPerLine) {
    const out = [];
    for (const raw of String(label || "").split("\n")) {
      if (raw.length <= charsPerLine) {
        out.push(raw);
        continue;
      }
      let rest = raw;
      while (rest.length > charsPerLine) {
        let cut = rest.lastIndexOf(" ", charsPerLine);
        if (cut < Math.floor(charsPerLine * 0.5)) cut = charsPerLine;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut).replace(/^\s+/, "");
      }
      if (rest) out.push(rest);
    }
    return out.length ? out : [""];
  }

  /** Rough text width: Cyrillic/Greek glyphs are wider than Latin. */
  function textWidth(text) {
    let w = 0;
    for (const ch of String(text || "")) {
      w += ch.charCodeAt(0) > 0x400 ? 8.4 : 7.2;
    }
    return w;
  }

  /**
   * @param {{direction?: string, nodes?: any[], edges?: any[]}} graph
   * @param {Object} [opts]
   * @param {number} [opts.gapX] horizontal gap between nodes
   * @param {number} [opts.gapY] vertical gap between layers
   * @param {number} [opts.maxNodeWidth]
   * @param {number} [opts.margin]
   * @returns {{direction: string, width: number, height: number,
   *   nodes: Array<any>, edges: Array<any>}}
   */
  function layoutDiagram(graph, opts) {
    const options = opts || {};
    const gapX = options.gapX == null ? 56 : options.gapX;
    const gapY = options.gapY == null ? 60 : options.gapY;
    const maxNodeWidth = options.maxNodeWidth == null ? 280 : options.maxNodeWidth;
    const margin = options.margin == null ? 24 : options.margin;
    const direction = graph && graph.direction ? graph.direction : "TB";
    const vertical = direction === "TB" || direction === "BT";

    const nodes = (graph && graph.nodes ? graph.nodes : []).map((node) => {
      const labelLines = measureLabelLines(node.label, Math.floor((maxNodeWidth - 28) / 7.2));
      const subLines = node.sub ? measureLabelLines(node.sub, Math.floor((maxNodeWidth - 28) / 7.2)) : [];
      const textW = Math.max(
        ...labelLines.map(textWidth),
        ...subLines.map(textWidth),
        40
      );
      const w = Math.min(maxNodeWidth, Math.max(96, Math.ceil(textW) + 28));
      const h = labelLines.length * 17 + subLines.length * 14 + 22;
      return {
        ...node,
        layer: node.layer || "neutral",
        lines: labelLines,
        subLines,
        w,
        h,
        order: 0,
        rank: 0,
        x: 0,
        y: 0,
      };
    });
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const edges = (graph && graph.edges ? graph.edges : []).filter(
      (edge) => byId.has(edge.from) && byId.has(edge.to)
    );

    // --- 1. Layering: longest path from roots, back edges (DFS) ignored. ---
    /** @type {Map<string, string[]>} */
    const out = new Map(nodes.map((node) => [node.id, []]));
    /** @type {Map<string, number>} */
    const inDegree = new Map(nodes.map((node) => [node.id, 0]));
    for (const edge of edges) {
      if (edge.from === edge.to) continue;
      out.get(edge.from).push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1);
    }
    /** @type {Set<string>} */
    const backEdges = new Set();
    {
      const color = new Map(nodes.map((node) => [node.id, 0])); // 0 new, 1 open, 2 done
      const visit = (id) => {
        color.set(id, 1);
        for (const next of out.get(id) || []) {
          const state = color.get(next);
          if (state === 1) backEdges.add(id + "\u0000" + next);
          else if (state === 0) visit(next);
        }
        color.set(id, 2);
      };
      for (const node of nodes) {
        if (color.get(node.id) === 0) visit(node.id);
      }
    }
    const rank = new Map(nodes.map((node) => [node.id, 0]));
    {
      const queue = nodes.filter((node) => (inDegree.get(node.id) || 0) === 0).map((node) => node.id);
      const remaining = new Map(inDegree);
      const seen = new Set(queue);
      while (queue.length) {
        const id = queue.shift();
        for (const next of out.get(id) || []) {
          const key = id + "\u0000" + next;
          if (backEdges.has(key)) continue;
          rank.set(next, Math.max(rank.get(next) || 0, (rank.get(id) || 0) + 1));
          remaining.set(next, (remaining.get(next) || 1) - 1);
          if (remaining.get(next) === 0 && !seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      // Cycle leftovers (pure cycles have no roots): assign along one pass.
      for (const node of nodes) {
        if (!seen.has(node.id)) {
          rank.set(node.id, (rank.get(node.id) || 0));
        }
      }
    }

    // --- 2. Ordering inside layers: barycenter, two sweeps. ---
    /** @type {Array<Array<any>>} */
    const layers = [];
    for (const node of nodes) {
      const r = rank.get(node.id) || 0;
      if (!layers[r]) layers[r] = [];
      node.rank = r;
      node.order = layers[r].length;
      layers[r].push(node);
    }
    const rankIndexOf = (node) => {
      const layer = layers[node.rank] || [];
      for (let i = 0; i < layer.length; i += 1) if (layer[i].id === node.id) return i;
      return 0;
    };
    const barycenter = (node, dir) => {
      const peers = edges
        .filter((edge) =>
          dir < 0 ? edge.to === node.id && !backEdges.has(edge.from + "\u0000" + edge.to)
                  : edge.from === node.id && !backEdges.has(edge.from + "\u0000" + edge.to)
        )
        .map((edge) => byId.get(dir < 0 ? edge.from : edge.to))
        .filter(Boolean);
      if (!peers.length) return null;
      return peers.reduce((sum, peer) => sum + rankIndexOf(peer), 0) / peers.length;
    };
    for (let sweep = 0; sweep < 2; sweep += 1) {
      for (let r = 1; r < layers.length; r += 1) {
        layers[r].sort((a, b) => {
          const ba = barycenter(a, -1);
          const bb = barycenter(b, -1);
          return (ba == null ? a.order : ba) - (bb == null ? b.order : bb);
        });
        layers[r].forEach((node, i) => {
          node.order = i;
        });
      }
      for (let r = layers.length - 2; r >= 0; r -= 1) {
        layers[r].sort((a, b) => {
          const ba = barycenter(a, 1);
          const bb = barycenter(b, 1);
          return (ba == null ? a.order : ba) - (bb == null ? b.order : bb);
        });
        layers[r].forEach((node, i) => {
          node.order = i;
        });
      }
    }

    // --- 3. Coordinates. ---
    let cross = 0; // perpendicular extent of a layer
    let main = 0; // main axis extent across layers
    for (const layer of layers) {
      let cursor = 0;
      let layerCross = 0;
      for (const node of layer) {
        const nodeCross = vertical ? node.w : node.h;
        const nodeMain = vertical ? node.h : node.w;
        if (vertical) {
          node.x = cursor;
          node.y = main;
        } else {
          node.x = main;
          node.y = cursor;
        }
        cursor += nodeCross + gapX;
        layerCross = Math.max(layerCross, cursor - gapX);
        node._main = nodeMain;
      }
      const layerMain = Math.max(0, ...layer.map((node) => node._main));
      cross = Math.max(cross, layerCross);
      main += layerMain + gapY;
    }
    main = Math.max(0, main - gapY);
    // Center every layer on the cross axis.
    for (const layer of layers) {
      const layerCross = Math.max(0, ...layer.map((node) => (vertical ? node.w : node.h) + node.x)) -
        gapX + gapX;
      const width = layerCross;
      const offset = (cross - width) / 2;
      for (const node of layer) {
        if (vertical) node.x += offset;
        else node.y += offset;
      }
    }
    // Margin offset + BT/RL flips.
    const flip = direction === "BT" || direction === "RL";
    for (const node of nodes) {
      node.x += margin;
      node.y += margin;
      if (flip) {
        if (vertical) node.y = margin + main - (node.y - margin) - node.h;
        else node.x = margin + cross - (node.x - margin) - node.w;
      }
    }
    const width = (vertical ? cross : main) + margin * 2;
    const height = (vertical ? main : cross) + margin * 2;

    // --- 4. Edge routing. ---
    const routed = edges.map((edge) => {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      const sameRank = from.rank === to.rank;
      const loose = sameRank || edge.from === edge.to || backEdges.has(edge.from + "\u0000" + edge.to);
      /** @type {Array<{x: number, y: number}>} */
      let points;
      let labelX;
      let labelY;
      if (loose) {
        points = [
          { x: from.x + from.w / 2, y: from.y + from.h / 2 },
          { x: to.x + to.w / 2, y: to.y + to.h / 2 },
        ];
        labelX = (points[0].x + points[1].x) / 2;
        labelY = (points[0].y + points[1].y) / 2 - 8;
      } else if (vertical) {
        const startDown = to.y > from.y; // TB: start at bottom; BT: at top
        const sx = from.x + from.w / 2;
        const sy = startDown ? from.y + from.h : from.y;
        const tx = to.x + to.w / 2;
        const ty = startDown ? to.y : to.y + to.h;
        const midY = (sy + ty) / 2;
        points = [{ x: sx, y: sy }, { x: sx, y: midY }, { x: tx, y: midY }, { x: tx, y: ty }];
        labelX = (sx + tx) / 2;
        labelY = midY - 6;
      } else {
        const startRight = to.x > from.x; // LR: start at right; RL: at left
        const sx = startRight ? from.x + from.w : from.x;
        const sy = from.y + from.h / 2;
        const tx = startRight ? to.x : to.x + to.w;
        const ty = to.y + to.h / 2;
        const midX = (sx + tx) / 2;
        points = [{ x: sx, y: sy }, { x: midX, y: sy }, { x: midX, y: ty }, { x: tx, y: ty }];
        labelX = midX;
        labelY = (sy + ty) / 2 - 6;
      }
      return {
        ...edge,
        loose,
        points,
        labelX,
        labelY,
      };
    });

    return {
      direction,
      width,
      height,
      nodes: nodes.map(({ lines, subLines, order, rank: nodeRank, _main, ...node }) => ({
        ...node,
        lines,
        subLines,
      })),
      edges: routed,
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { layoutDiagram, measureLabelLines, textWidth };
  }
