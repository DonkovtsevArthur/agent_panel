export type {
  HarborHostPorts,
  SecretsPort,
  SettingsPort,
  WorkspacePort,
  SessionPersistencePort,
} from "./ports";
export {
  createMemorySecrets,
  createMemorySettings,
} from "./ports";
export {
  createFileSessionStore,
  defaultIdeaHarborSessionPath,
  defaultHarborDataDir,
  canonicalProjectFolder,
  sessionFileKey,
  sharedSessionPath,
  migrateLegacySessionFile,
} from "./sessionFileStore";
export {
  stableJson,
  syncableSessionJson,
  readSessionStoreFile,
  mergeSessionStores,
  watchSessionFile,
} from "./sessionSync";
export { HarborCore, type TurnRunner, type TurnStartParams, type CoreEventHandler } from "./harborCore";
export {
  REFLECTION_MAX_ROUNDS,
  REFLECTION_MIN_TOOL_CALLS,
  VERDICT_MAX_ISSUES,
  VERDICT_MAX_LEARNINGS,
  VERDICT_MAX_CHARS,
  shouldReflect,
  buildReflectionPrompt,
  parseReflectionVerdict,
  reflectionNudge,
  reflectionSummary,
  type ReflectionInput,
  type ReflectionVerdict,
  type ReflectionLang,
} from "./reflection";
export { startSidecar, main as startSidecarMain } from "./sidecar";
export type {
  SidecarMethod,
  SidecarEventName,
  SidecarRequest,
  SidecarResponse,
  SidecarNotification,
} from "./protocol";
