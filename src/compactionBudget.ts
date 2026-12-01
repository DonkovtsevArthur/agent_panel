/**
 * Auto-compact budget for agent sessions (Cline and Pi). Pure helpers (no
 * `vscode`) so unit tests can import them from `out/`.
 */

/** Cline auto-compacts at this share of `maxInputTokens` (COMPACTION_TRIGGER_RATIO). */
export const CLINE_COMPACTION_TRIGGER_RATIO = 0.9;

/** Harbor's default auto-compact trigger as a share of the model's context window. */
export const HARBOR_COMPACTION_WINDOW_RATIO = 0.75;

/** Pi keeps this much of the tail unsummarized (Pi's own default). */
export const PI_COMPACTION_KEEP_RECENT_TOKENS = 20_000;

/**
 * Request size (tokens) at which Harbor starts compaction. `agentPanel
 * .autoCompact.thresholdTokens` (> 0) additionally caps the trigger at that
 * size — on 1M-window models long chats otherwise re-send hundreds of
 * thousands of tokens per step and time-to-first-token grows every turn. The
 * model's real `contextWindow` is unchanged.
 */
export function harborCompactionTriggerTokens(
  contextWindow: number,
  autoCompact: { enabled: boolean; thresholdTokens: number }
): number {
  if (!autoCompact.enabled || !(contextWindow > 0)) {
    return contextWindow;
  }
  let trigger = Math.floor(contextWindow * HARBOR_COMPACTION_WINDOW_RATIO);
  const threshold = autoCompact.thresholdTokens;
  if (threshold > 0) {
    trigger = Math.min(trigger, threshold);
  }
  return trigger;
}

/**
 * `maxInputTokens` for Cline's compaction budget. Cline compacts at 90% of it;
 * Harbor lowers the budget so compaction fires at its own trigger
 * (`harborCompactionTriggerTokens`).
 */
export function harborCompactionInputBudget(
  contextWindow: number,
  autoCompact: { enabled: boolean; thresholdTokens: number }
): number {
  if (!autoCompact.enabled || !(contextWindow > 0)) {
    return contextWindow;
  }
  const trigger = harborCompactionTriggerTokens(contextWindow, autoCompact);
  return Math.min(
    contextWindow,
    Math.ceil(trigger / CLINE_COMPACTION_TRIGGER_RATIO)
  );
}

/**
 * Pi compaction settings for one model window. Pi auto-compacts when
 * `contextTokens > contextWindow - reserveTokens` (its `shouldCompact`), so
 * Harbor's trigger is expressed as `reserveTokens = contextWindow - trigger`.
 * Goes into `~/.harbor/pi-agent/settings.json` (`compaction.modelOverrides`).
 */
export function harborPiCompactionSettings(
  contextWindow: number,
  autoCompact: { enabled: boolean; thresholdTokens: number },
  keepRecentTokens: number = PI_COMPACTION_KEEP_RECENT_TOKENS
): { enabled: boolean; reserveTokens: number; keepRecentTokens: number } {
  const trigger = harborCompactionTriggerTokens(contextWindow, autoCompact);
  return {
    enabled: autoCompact.enabled !== false && contextWindow > 0,
    reserveTokens: Math.max(0, contextWindow - trigger),
    keepRecentTokens: Math.max(0, Math.floor(keepRecentTokens)),
  };
}
