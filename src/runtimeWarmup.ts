/**
 * Activation-time warm-up: pay the one-time startup costs (MCP connects,
 * agent runtime import / creation) while the user is still typing, so the
 * first turn of a window does not wait for them.
 *
 * - MCP: `prewarmCustomServers()` starts the connects now — by the first turn
 *   `awaitPendingCustomServers` (≤20s after reload) rarely holds the turn.
 *   Call only after `initMcpManager`: before it `getMcpManager()` is
 *   undefined and this half is skipped.
 * - Runtime: Pi builds its models context (imports the pi chunk).
 *
 * Fire-and-forget and best-effort: failures are dropped, the first turn pays
 * the cost itself as before. Dynamic imports keep activation from loading
 * the runtime eagerly.
 */
export function warmUpAgentRuntime(): void {
  void (async () => {
    try {
      const { getMcpManager } = await import("./mcpBundle");
      getMcpManager()?.prewarmCustomServers();
    } catch {
      /* warm-up only */
    }
    try {
      const { prewarmPiRuntime } = await import("./runtime/piTurnRunner");
      await prewarmPiRuntime();
    } catch {
      /* warm-up only */
    }
  })();
}
