/**
 * Panel-side entry point for the host <-> webview message contract.
 *
 * The vocabulary itself lives in `packages/harbor-host-protocol` so that the
 * IDE host (`src/agentPanelProvider.ts`, `src/headlessPanelHost.ts`) and this
 * webview agree on a single source of truth. This module is the one place the
 * panel pulls it from — add panel-local convenience types here, not new message
 * definitions.
 *
 * TYPE-ONLY. Nothing here is ever bundled: the panel still ships as a plain
 * text concatenation (scripts/build-panel.js -> media/panel.js), so a runtime
 * `import` would break the bundle. Panel modules consume these types through
 * JSDoc, e.g.
 *
 *     // @ts-check
 *     /** @param {import("@panel/types/protocol").HostToWebview} msg *\/
 *
 * Note the `@panel/*` alias rather than a relative path: a JSDoc import is
 * resolved relative to the *bundle* (media/panel.js) once concatenated, not
 * relative to the source module. The alias resolves identically from both, so
 * the annotation keeps working before and after `npm run build:panel`.
 * See media/tsconfig.json and docs/ui-ts-module-plan.md (phase 1).
 */

export type {
  WebviewToHost,
  HostToWebview,
  IncomingAttachment,
  ChatSearchScope,
  ChatSearchRole,
  ChatSearchDate,
  HarborHostApi,
  HarborHostGlobal,
} from "../../../../packages/harbor-host-protocol/src/index";

import type {
  WebviewToHost,
  HostToWebview,
} from "../../../../packages/harbor-host-protocol/src/index";

/** Host (IDE) -> webview. Alias kept short for JSDoc annotations. */
export type HostMessage = HostToWebview;

/** Webview -> host. Alias kept short for JSDoc annotations. */
export type PanelMessage = WebviewToHost;

/** Every `type` discriminator the host may send. */
export type HostMessageType = HostToWebview["type"];

/** Every `type` discriminator the panel may send. */
export type PanelMessageType = WebviewToHost["type"];

/** Narrow a host message to a single variant by its `type`. */
export type HostMessageOfType<T extends HostMessageType> = Extract<
  HostToWebview,
  { type: T }
>;

/** Narrow a panel message to a single variant by its `type`. */
export type PanelMessageOfType<T extends PanelMessageType> = Extract<
  WebviewToHost,
  { type: T }
>;

/**
 * Host -> webview messages this IDE panel router handles.
 *
 * The four Figma-cut messages are delivered only to media/src/panel-figma/, a
 * separate bundle, so this router never sees them and must not be forced to
 * handle them. tests/panelProtocol.test.js records the same split in
 * FIGMA_SURFACE_MESSAGES and fails if the two lists drift apart.
 */
export type PanelHostMessage = Exclude<
  HostMessage,
  | { type: "figmaSelectionChanged" }
  | { type: "figmaToolResult" }
  | { type: "figmaClientStorageValue" }
  | { type: "figmaClientStorageSaved" }
>;

/**
 * Exhaustiveness for `switch (msg.type)` — type-level only.
 *
 * This module must stay free of runtime code: it is never bundled (see the
 * header). Use the standard `never` assignment in the router's `default`
 * branch instead of a helper call:
 *
 *     default: {
 *       // Adding a message to HostToWebview without a `case` above fails here.
 *       /** @type {never} *\/
 *       const _unhandled = msg;
 *       void _unhandled;
 *       break;
 *     }
 *
 * When `msg` still carries a live union member, that assignment is a compile
 * error naming the message the switch forgot. At runtime an unknown message is
 * simply ignored — the webview must not throw on a message from a newer host.
 */

/** `true` when `T` is `never`; handy in JSDoc to assert full coverage. */
export type IsNever<T> = [T] extends [never] ? true : false;
