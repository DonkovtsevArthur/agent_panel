
  /**
   * Shared mutable panel state (docs/ui-ts-module-plan.md, phase 3).
   *
   * The panel used to keep this state in top-level `let` bindings spread over
   * 02-dom-refs.js and 04-i18n-apply.js and rebound from several modules at
   * once. ES modules cannot reassign an imported binding, so those live on one
   * object that every module reads and writes through. Bindings that are
   * rebound from a single module (and everything `const`) stay where they are
   * and move to plain `export`/`import` later — the store only holds what
   * `export let` cannot express.
   *
   * The name is `panelState` on purpose: `state` is 01-bootstrap-i18n.js'
   * persisted-UI-state object and is shadowed by seven locals. This module has
   * to be concatenated ahead of every fragment that assigns `panelState.x = …`
   * at load time (02-dom-refs.js, 04-i18n-apply.js) — the object must exist
   * before the first of those statements runs.
   */
  /** @type {Record<string, any>} */
  const panelState = {};

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { panelState };
  }
