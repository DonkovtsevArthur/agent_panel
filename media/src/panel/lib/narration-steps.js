
  /**
   * Narration step numbers for the running plan card — pure regex helpers.
   *
   * Extracted from 09-timeline-tools.js so the rules are covered by real
   * behavioral tests (tests/todoNarrationSync.test.js) instead of slicing the
   * source out of media/panel.js — the esbuild build rewrites that text and the
   * markers cannot survive it. Loaded both into the bundle and directly by
   * tests; the CommonJS export is inert inside the webview. See
   * docs/ui-ts-module-plan.md, phase 2.
   */

  /**
   * «Шаг 9 — правлю тесты» / «Step 3: …» in the agent's narration → step
   * number (1-based), or 0.
   */
  function narrationTodoStepNumber(text) {
    const m = /(?:^|[\n.;!?]\s*|\s)(?:Шаг|Этап|Step)\s*№?\s*(\d{1,2})(?!\d)(?:\s*(?:из|of|\/)\s*\d{1,2})?\s*(?:[—–:.-]|$)/i.exec(
      String(text || "")
    );
    return m ? Number(m[1]) : 0;
  }

  /**
   * Leading «Шаг 7 — » / «Step 3: » removed from a note (first letter
   * re-capitalised); text without such a prefix is returned as is.
   */
  function stripNarrationStepPrefix(text) {
    const value = String(text || "");
    const m = /^\s*(?:Шаг|Этап|Step)\s*№?\s*\d{1,2}(?!\d)(?:\s*(?:из|of|\/)\s*\d{1,2})?\s*(?:[—–:.-]\s*|$)/i.exec(
      value
    );
    if (!m) {
      return value;
    }
    const rest = value.slice(m[0].length);
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { narrationTodoStepNumber, stripNarrationStepPrefix };
  }
