/**
 * Panel-side entry point for the shared domain types (chat/session model).
 *
 * The declarations themselves live in `packages/harbor-host-protocol` so that
 * the IDE host (`src/sessionStore.ts` re-exports them under the same names) and
 * this webview agree on a single source of truth — the same arrangement that
 * already backs the message contract in `types/protocol.ts`. This module is the
 * one place the panel pulls the domain model from: add panel-local convenience
 * aliases here, never new domain field definitions.
 *
 * TYPE-ONLY. Nothing here is ever bundled: the panel still ships as a plain
 * text concatenation (scripts/build-panel.js -> media/panel.js), so a runtime
 * `import` would break the bundle. Panel modules consume these types through
 * JSDoc, e.g.
 *
 *     // @ts-check
 *     /** @param {import("@panel/types/domain").UiMessage} msg *\/
 *
 * Note the `@panel/*` alias rather than a relative path: a JSDoc import is
 * resolved relative to the *bundle* (media/panel.js) once concatenated, not
 * relative to the source module. The alias resolves identically from both, so
 * the annotation keeps working before and after `npm run build:panel`.
 * See media/tsconfig.json and docs/ui-ts-module-plan.md (`types/domain.ts`).
 */

export type {
  // chat rows painted in the feed / persisted in the session store
  UiMessage,
  UiMessageStep,
  UiMessageRole,
  // attachments carried by a UiMessage
  MessageAttachment,
  AttachmentKind,
  // shapes a UiMessageStep stands on (tool cards / `update_todo` plan card)
  TodoStepItem,
  ToolStepMetrics,
  // SDD spec progress widget (`update_spec_progress`)
  SpecTaskStatus,
  SpecProgressTask,
  SpecPhaseProgress,
  SpecProgressSnapshot,
} from "../../../../packages/harbor-host-protocol/src/index";
