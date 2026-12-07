
  /**
   * Russian plural forms for the i18n layer — 1 шаг, 2 шага, 5 шагов.
   *
   * Extracted from 01-bootstrap-i18n.js so tests/planCard.test.js covers the
   * forms behaviorally instead of slicing the function out of media/panel.js —
   * the esbuild build rewrites that text. Loaded both into the bundle and
   * directly by tests; the CommonJS export is inert inside the webview. See
   * docs/ui-ts-module-plan.md, phase 2.
   */

  /** Russian plural: 1 шаг, 2 шага, 5 шагов (11–14 → many). */
  function ruPlural(n, one, few, many) {
    const abs = Math.abs(Number(n) || 0);
    const mod100 = abs % 100;
    const mod10 = abs % 10;
    if (mod100 >= 11 && mod100 <= 14) {
      return many;
    }
    if (mod10 === 1) {
      return one;
    }
    if (mod10 >= 2 && mod10 <= 4) {
      return few;
    }
    return many;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { ruPlural };
  }
