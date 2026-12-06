/**
 * Protocol types for harbor-core.
 *
 * The contract itself lives in `@harbor/host-protocol` and is shared by the IDE
 * hosts (`src/agentPanelProvider.ts`, JetBrains JCEF), the webview panel
 * (`media/src/panel/types/protocol.ts`) and this core. It is re-exported here so
 * that every consumer speaks one union — a hand-kept copy used to live in this
 * file and could silently drift from the wire.
 *
 * Type-only re-exports: nothing here is emitted at runtime.
 */
export type {
  // webview <-> host messages
  WebviewToHost,
  HostToWebview,
  IncomingAttachment,
  ChatSearchScope,
  ChatSearchRole,
  ChatSearchDate,
  // JetBrains Kotlin <-> Node sidecar
  SidecarMethod,
  SidecarEventName,
  SidecarRequest,
  SidecarResponse,
  SidecarNotification,
} from "@harbor/host-protocol";
