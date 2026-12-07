
  /**
   * Plan card header facts — the self-contained plan summary parser.
   *
   * Extracted from 16-render-utils.js so tests/planCard.test.js covers the rules
   * behaviorally instead of slicing the parser out of media/panel.js — the
   * esbuild build rewrites that text and comment markers cannot survive it.
   * Loaded both into the bundle and directly by tests; the CommonJS export is
   * inert inside the webview. See docs/ui-ts-module-plan.md, phase 2.
   */

  /**
   * Plan template sections (Harbor Plan-mode rules, src/planImplement.ts).
   * Required ones feed the «incomplete plan» chip on the card.
   * No `\b`: JS word boundaries are ASCII-only and never match after «Цель».
   */
  const PLAN_SECTION_DEFS = [
    { key: "goal", re: /^(?:Цель|Goal)(?![\p{L}\p{N}])/iu, required: true },
    { key: "context", re: /^(?:Контекст|Context)(?![\p{L}\p{N}])/iu },
    {
      key: "steps",
      re: /^(?:Шаги|Steps|План\s+работ|Implementation\s+steps)(?![\p{L}\p{N}])/iu,
      required: true,
    },
    {
      key: "files",
      re: /^(?:Затронутые|Затрагиваемые|Affected|Изменяемые\s+файлы|Files)(?![\p{L}\p{N}])/iu,
      required: true,
    },
    {
      key: "verify",
      re: /^(?:Проверка|Verification|Тестирование|Testing|Acceptance)(?![\p{L}\p{N}])/iu,
      required: true,
    },
    { key: "risks", re: /^(?:Риски|Risks)(?![\p{L}\p{N}])/iu },
    { key: "outOfScope", re: /^(?:Вне\s+рамок|Out\s+of\s+scope)(?![\p{L}\p{N}])/iu },
  ];

  /** `src/a/b.ts:53-71` → path plus optional line range. */
  const PLAN_PATH_LINE_RE =
    /^(.+?\.[A-Za-z0-9]+|(?:[\w.@-]+\/)+[\w.@-]+)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?$/;

  /**
   * Header facts for the plan card: goal line, step / file counts and missing
   * required sections. Self-contained (no outer helpers).
   */
  function summarizePlanMarkdown(markdown) {
    const lines = String(markdown || "").split(/\r?\n/);
    const sections = {};
    let current = "";
    let goalInline = "";
    const plain = (value) =>
      String(value || "")
        .replace(/[*_`]+/g, "")
        .replace(/\s+/g, " ")
        .trim();
    for (const line of lines) {
      const heading =
        /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line) ||
        /^\s{0,3}\*\*([^*]+?)\*\*\s*:?\s*(.*)$/.exec(line);
      if (heading) {
        const label = plain(heading[1]).replace(/:\s*$/, "");
        const def = PLAN_SECTION_DEFS.find((d) => d.re.test(label));
        if (def) {
          current = def.key;
          sections[current] = sections[current] || [];
          // «## Цель: текст» / «**Цель:** текст» — goal on the heading line.
          const rest =
            plain(heading[2] || "") ||
            plain(label.replace(def.re, "").replace(/^\s*[:—–-]\s*/, ""));
          if (current === "goal" && rest) {
            goalInline = rest;
          }
          continue;
        }
        if (/^\s{0,3}#{1,6}\s/.test(line)) {
          current = "";
          continue;
        }
      }
      if (current) {
        sections[current].push(line);
      }
    }
    const topNumbered = (list) =>
      list.filter((l) => /^\s{0,3}\d+[.)]\s+\S/.test(l)).length;
    // Nested items under «1.» are indented 3 spaces — top level is ≤ 1.
    const topItems = (list) =>
      list.filter((l) => /^\s?(?:\d+[.)]|[-*+•])\s+\S/.test(l)).length;
    let goal = goalInline;
    if (!goal && sections.goal) {
      const first = sections.goal.find((l) => l.trim());
      goal = plain(first ? first.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "") : "");
    }
    let steps = sections.steps
      ? topNumbered(sections.steps) || topItems(sections.steps)
      : 0;
    if (!sections.steps) {
      steps = topNumbered(lines);
    }
    const files = sections.files ? topItems(sections.files) : 0;
    const missing = PLAN_SECTION_DEFS.filter(
      (d) =>
        d.required &&
        !(sections[d.key] && sections[d.key].some((l) => l.trim())) &&
        !(d.key === "goal" && goal) &&
        !(d.key === "steps" && steps > 0)
    ).map((d) => d.key);
    return { goal, steps, files, missing };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { PLAN_SECTION_DEFS, PLAN_PATH_LINE_RE, summarizePlanMarkdown };
  }
