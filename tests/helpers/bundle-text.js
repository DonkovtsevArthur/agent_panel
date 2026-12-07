// Normalized view of the built panel bundle (media/panel.js) for tests that
// assert on its text.
//
// Two builds pass through this repo: the concatenating one
// (scripts/build-panel.js) and the esbuild one (phase 4,
// docs/ui-ts-remaining-work.md). esbuild reprints the code, so the same
// expectation has to survive both spellings:
//   - CommonJS interop calls: `(0, import_markdown_prep.escapeHtml)(raw)` is
//     the same call as `escapeHtml(raw)`;
//   - interop aliases: `import_panel_state.panelState.busy` is `panelState.busy`;
//   - pure annotations: `/* @__PURE__ */ new Set()` is `new Set()`.
// Numeric suffixes on renamed declarations (`function feedDayKind2(`) are NOT
// normalized away — match those with `\\d*` in the pattern instead.

/**
 * Strip the build-specific spellings so one assertion text covers both bundles.
 * @param {string} source raw bundle text
 * @returns {string}
 */
function bundleText(source) {
  return String(source)
    .replace(/\(0, ([\w$]+(?:\.[\w$]+)*)\)/g, "$1")
    .replace(/\bimport_[\w$]+\./g, "")
    .replace(/\/\*\s*@__PURE__\s*\*\/\s*/g, "");
}

module.exports = { bundleText };
