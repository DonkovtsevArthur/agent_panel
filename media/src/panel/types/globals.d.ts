/**
 * Ambient globals the webview host provides through `<script>` tags.
 *
 * These are not modules — the panel is a single concatenated script — so they
 * cannot be imported and must be declared here. Keep this list short: anything
 * that can live in a lib/ module belongs there instead (see
 * media/src/panel/lib/). See docs/ui-ts-module-plan.md, phase 2.
 */

/**
 * `marked` markdown renderer, loaded by the webview host before the panel
 * script. The panel only ever touches it through `resolveMarked()`, which
 * tolerates both the UMD (`marked.marked`) and the global shapes.
 */
declare const marked: any;

/** VS Code webview API. Absent in JetBrains JCEF — see `host` in 01-bootstrap. */
declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};
