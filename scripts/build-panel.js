// Concatenates media/src/panel/*.js (in the fixed order below) into one script —
// the reference build for the webview panel.
//
// The shipping bundle is the esbuild one (scripts/build-panel-esbuild.js, phase 4
// of docs/ui-ts-module-plan.md). This concatenation stays for two jobs:
// - the type gate (scripts/typecheck-panel.js) maps every diagnostic back to the
//   module and line it came from, which only works on a verbatim concatenation —
//   it builds into media/.typecheck/panel.js;
// - scripts/verify-panel-builds.js runs the test suite on this bundle next to
//   the esbuild one, so the two builds cannot drift apart.
//
// It stays a plain text concatenation on purpose (no renaming, no rewriting):
// tests under tests/*.test.js grep the bundle by exact function name/text.
//
// Run manually after editing files under media/src/panel/:
//   node scripts/build-panel.js              # media/panel.js
//   node scripts/build-panel.js --out <file> # anywhere else

const fs = require("fs");
const path = require("path");

const SRC_DIR = path.join(__dirname, "..", "media", "src", "panel");
const OUT_FILE = path.join(__dirname, "..", "media", "panel.js");

// Fixed order — mirrors the original media/panel.js top-to-bottom layout.
// The build wraps the concatenation in the shared `(function () { … })();` IIFE
// (WRAP_PREFIX and the closing line), so every module stays a plain top-level
// fragment that parses on its own.
const MODULES = [
  "01-bootstrap-i18n.js",
  // Shared mutable panel state (phase 3). Must stay ahead of every fragment
  // that assigns `panelState.x = …` at load time — the object has to exist
  // before the first of those statements runs.
  "lib/panel-state.js",
  // Motion layer (anime.js bridge + reduced-motion guards). Pure helper, safe
  // to require from tests via the concatenating build (no-op fallback there).
  "lib/motion.js",
  "02-dom-refs.js",
  "03-notifications.js",
  "04-i18n-apply.js",
  "05-composer-core.js",
  "06-jetbrains-polyfills.js",
  "07-composer-dom.js",
  "08-scroll-and-turns.js",
  "09-timeline-tools.js",
  "10-navigation-search.js",
  "11-settings-providers-models.js",
  "12-settings-mcp-skills.js",
  "12b-settings-plugins.js",
  "13-settings-persist-modes.js",
  "14-agents-archive.js",
  "15-plan-build-scm.js",
  "15b-git-panel.js",
  "15c-worktree.js",
  "15d-spec-progress.js",
  // Pure helpers — also require()-able by tests/*.test.js (phase 2).
  "lib/feed-time.js",
  "lib/markdown-prep.js",
  "lib/narration-steps.js",
  "lib/plan-summary.js",
  "lib/i18n-plural.js",
  // Diagram engine (docs/sdd/diagrams-maps): parse → layout → SVG, pure.
  "lib/diagram-parse.js",
  "lib/diagram-layout.js",
  "lib/diagram-svg.js",
  // Shared DOM helpers (zoom) — also imported by desktop/ui/diagramView.ts.
  "lib/diagram-dom.js",
  "16-render-utils.js",
  "16b-diagrams.js",
  "17-message-render.js",
  "18-pickers-and-send.js",
  "19-clipboard-bindings.js",
  "20-message-router.js",
  "20b-question-card.js",
  "21-feed-ux.js",
  "22-context-popover.js",
  "24-chat-width.js",
  // Boot order (phase 4): calls every module's init…() in the order above.
  "23-panel-init.js",
];

/**
 * ES-module syntax shim (docs/ui-ts-module-plan.md, phase 3).
 *
 * Modules are being migrated to real ES modules one at a time. Until the whole
 * panel is converted and the build switches to esbuild (phase 4), this
 * concatenating build strips the module syntax: inside the shared IIFE the
 * names are already in scope, so an import/export there would be a no-op — and
 * `import` is not even legal outside a module.
 *
 * Modules that have not been converted yet contain no such syntax, so their
 * bytes reach the bundle exactly as before: the migration stays invisible in
 * the output until phase 4.
 *
 * Returns the stripped text plus `lineMap`, where `lineMap[i]` is the 1-based
 * line the i-th emitted line had in the source module — scripts/typecheck-panel.js
 * needs it to report diagnostics against the file the developer edits.
 */
function stripModuleSyntax(source) {
  const out = [];
  const lineMap = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*import\s/.test(line)) continue;
    if (/^\s*import["']/.test(line)) continue;
    if (/^\s*export\s*\{[^}]*\}\s*;?\s*$/.test(line)) continue;
    out.push(
      line.replace(
        /^(\s*)export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/,
        "$1"
      )
    );
    lineMap.push(i + 1);
  }
  return { text: out.join("\n"), lineMap };
}

/**
 * The shared IIFE wrapper. It used to live at the top of 01-bootstrap-i18n.js,
 * which made that fragment unparseable on its own (phase 3 wants every module
 * to be a standalone ES module). The build owns both halves of the wrapper now
 * — the emitted bytes are unchanged: the same `function () {` line at the top
 * and the same `})();` at the bottom.
 */
const WRAP_PREFIX = "(function () {\n";
function build(outFile = OUT_FILE) {
  const parts = [];
  for (const name of MODULES) {
    const filePath = path.join(SRC_DIR, name);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing panel module: ${filePath}`);
    }
    // Read verbatim — no whitespace normalization. Blank lines at module
    // boundaries are meaningful (they reproduce the original file's
    // spacing); trimming them here previously dropped 10 separator blank
    // lines across the file.
    parts.push(stripModuleSyntax(fs.readFileSync(filePath, "utf8")).text);
  }
  const body = parts.join("");
  const out =
    WRAP_PREFIX + (body.endsWith("\n") ? `${body}})();\n` : `${body}\n})();\n`);
  fs.writeFileSync(outFile, out, "utf8");
  console.log(`Wrote ${outFile} from ${MODULES.length} modules in ${SRC_DIR}`);
}

/**
 * Side build for the scanners and the type gate: the *concatenation*, not the
 * shipping bundle (that is the esbuild one). Scanners map bundle offsets back
 * to module sources, which needs the verbatim concatenation this produces.
 * Returns the path of the built file.
 */
function buildScanBundle() {
  const out = path.join(__dirname, "..", "media", ".typecheck", "panel.js");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  build(out);
  return out;
}

// Exported for scripts/typecheck-panel.js, which rebuilds the bundle and maps
// type-check diagnostics back to the module they came from. The build output
// itself is unchanged by this.
module.exports = { MODULES, SRC_DIR, OUT_FILE, WRAP_PREFIX, build, buildScanBundle, stripModuleSyntax };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const outIndex = argv.indexOf("--out");
  build(outIndex === -1 ? undefined : path.resolve(argv[outIndex + 1]));
}
