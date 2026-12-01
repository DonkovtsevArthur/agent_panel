/**
 * Activation-time warm-up: pay the one-time startup costs (MCP connects,
 * agent runtime import / creation) while the user is still typing, so the
 * first turn of a window does not wait for them.
 *
 * - MCP: `prewarmCustomServers()` starts the connects now — by the first turn
 *   `awaitPendingCustomServers` (≤20s after reload) rarely holds the turn.
 * - Runtime: Pi builds its models context (imports the pi chunk), Cline
 *   creates the shared core. The fallback runtime is not warmed — the chosen
 *   one covers the normal path.
 *
 * Fire-and-forget and best-effort: failures are dropped, the first turn pays
 * the cost itself as before. Dynamic imports keep activation from loading
 * both runtimes.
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
      const { describeAgentRuntime } = await import("./runtime/runtimeInfo");
      const info = describeAgentRuntime();
      if (info.kind === "pi" && info.piChunkBuilt) {
        const { prewarmPiRuntime } = await import("./runtime/piTurnRunner");
        await prewarmPiRuntime();
        return;
      }
      const { prewarmClineCore } = await import("./clineRuntime");
      prewarmClineCore();
    } catch {
      /* warm-up only */
    }
  })();
}
