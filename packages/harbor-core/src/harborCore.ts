import type {
  HostToWebview,
  SidecarEventName,
  SidecarMethod,
} from "./protocol";
import type { HarborHostPorts } from "./ports";

export type CoreEventHandler = (
  event: SidecarEventName,
  params: unknown
) => void;

export interface TurnStartParams {
  model: string;
  text: string;
  agentMode?: string;
  reasoningEffort?: string;
  history?: unknown[];
  attachments?: unknown[];
  workspaceRoot?: string;
}

/**
 * Host-agnostic Harbor core facade.
 *
 * VS Code runs the same surface in-process (see `src/vscodeHarborCore.ts`);
 * JetBrains talks to it through the stdio sidecar (`sidecar.ts`).
 *
 * Full agent turns still run through the host's agent bundle when a
 * `turnRunner` is provided; otherwise turn.start returns a structured
 * "not wired" error (skeleton / smoke).
 */
export type TurnRunner = (
  params: TurnStartParams,
  emit: CoreEventHandler,
  signal: AbortSignal
) => Promise<{ ok: true } | { ok: false; error: string }>;

/**
 * Typed parameter error. `handleMethod` throws this for missing / mistyped
 * `params` instead of letting a deep call site crash; the sidecar maps it to
 * JSON-RPC `-32602 Invalid params` via `rpcCode`.
 */
export class InvalidParamsError extends Error {
  readonly code = "invalidParams";
  readonly rpcCode = -32602;

  constructor(message: string) {
    super(message);
    this.name = "InvalidParamsError";
  }
}

type TurnOutcome = { ok: true } | { ok: false; error: string };
type TurnIdleReason = "done" | "failed" | "abort";

/**
 * One live turn. `completed` is the single-emission guard for `turn.idle`:
 * whichever path terminates the turn first (runner settle or turn.abort)
 * reports it exactly once, later paths become no-ops.
 */
interface TurnState {
  readonly ac: AbortController;
  completed: boolean;
}

export class HarborCore {
  private readonly ports: HarborHostPorts;
  private turnRunner?: TurnRunner;
  private activeTurn?: TurnState;
  private emit: CoreEventHandler;
  /**
   * Promise chain serializing method entry sections. `handleMethod` may be
   * called concurrently (the sidecar dispatches every JSON-RPC line as it
   * arrives), so each method runs its decision part only after the previous
   * one released the chain. A running turn does not hold the chain: `turn.start`
   * releases right before awaiting its runner, so `turn.abort` / `config.*`
   * stay responsive while a turn is in flight.
   */
  private methodChain: Promise<void> = Promise.resolve();

  constructor(
    ports: HarborHostPorts,
    options?: { turnRunner?: TurnRunner; onEvent?: CoreEventHandler }
  ) {
    this.ports = ports;
    this.turnRunner = options?.turnRunner;
    this.emit = options?.onEvent ?? (() => undefined);
  }

  setTurnRunner(runner: TurnRunner | undefined): void {
    this.turnRunner = runner;
  }

  setEventHandler(handler: CoreEventHandler): void {
    this.emit = handler;
  }

  getPorts(): HarborHostPorts {
    return this.ports;
  }

  async handleMethod(
    method: SidecarMethod | string,
    params: unknown
  ): Promise<unknown> {
    let releaseEntry: () => void = () => undefined;
    const entryDone = new Promise<void>((resolve) => {
      releaseEntry = resolve;
    });
    const prev = this.methodChain;
    this.methodChain = prev.then(() => entryDone);
    await prev;
    try {
      return await this.dispatch(method, params, releaseEntry);
    } finally {
      releaseEntry();
    }
  }

  /**
   * Explicit `turn.abort` (also used by `dispose` and the sidecar shutdown).
   * Never silently kills a turn from `turn.start`: a parallel `turn.start`
   * is rejected with a structured "busy" result instead. Returns
   * `aborted: false` when no turn is active.
   */
  abortTurn(): { ok: true; aborted: boolean } {
    const turn = this.activeTurn;
    if (!turn) {
      return { ok: true, aborted: false };
    }
    turn.ac.abort();
    // Terminate the turn here (not in the runner's settle path): the runner got
    // its signal and the host gets exactly one `turn.idle` even if the runner
    // never settles. The settle path is guarded by `turn.completed`.
    this.completeTurn(turn, { ok: true }, "abort");
    return { ok: true, aborted: true };
  }

  /**
   * Graceful shutdown (sidecar stdin end, host dispose): abort the active turn
   * so it ends with its events instead of being cut mid-flight. Does not arm
   * timers — callers wait for their own I/O flush and then exit.
   */
  dispose(): void {
    this.abortTurn();
  }

  private async dispatch(
    method: SidecarMethod | string,
    params: unknown,
    releaseEntry: () => void
  ): Promise<unknown> {
    switch (method) {
      case "ping":
        return {
          ok: true,
          protocol: 1,
          cwd: this.ports.workspace.cwd(),
        };
      case "session.get":
        return { store: await this.ports.session.load() };
      case "session.save": {
        const store = (params as { store?: unknown } | null)?.store;
        if (!store || typeof store !== "object") {
          throw new InvalidParamsError(
            "session.save requires params.store (a JSON object)"
          );
        }
        await this.ports.session.save(store);
        return { ok: true };
      }
      case "config.get": {
        const key = requireParamString(params, "config.get", "key");
        return { value: this.ports.settings.get(key) };
      }
      case "config.set": {
        const key = requireParamString(params, "config.set", "key");
        const value = (params as { value?: unknown }).value;
        await this.ports.settings.set(key, value);
        return { ok: true };
      }
      case "turn.start":
        return this.startTurn(params as TurnStartParams, releaseEntry);
      case "turn.abort":
        return this.abortTurn();
      case "mcp.list":
      case "mcp.refresh":
        return { servers: [] };
      case "commit.andPush":
        return {
          ok: false,
          error:
            "commit.andPush is handled by the IDE host / extension adapter",
        };
      case "commit.message":
        return {
          ok: false,
          error:
            "commit.message is handled by the IDE host / extension adapter",
        };
      case "webview.handle":
        // Both live hosts route webview traffic themselves (the sidecar
        // monkey-patches handleMethod in `src/sidecarMain.ts`; VS Code routes
        // in agentPanelProvider) — the core does not own webview routing.
        return {
          ok: false,
          error: "webview routing is handled by the IDE host adapter",
        };
      default:
        throw new Error(`Unknown sidecar method: ${method}`);
    }
  }

  private async startTurn(
    params: TurnStartParams,
    releaseEntry: () => void
  ): Promise<unknown> {
    const model = requireParamString(params, "turn.start", "model");
    const text = requireParamString(params, "turn.start", "text");

    // A parallel turn.start must never silently abort the running turn — the
    // host decides (explicit `turn.abort` or dropping the request).
    if (this.activeTurn) {
      const error =
        "a turn is already running: abort it with turn.abort or wait for turn.idle";
      this.emit("turn.busy", { error, code: "turnBusy" });
      return { ok: false, error, code: "turnBusy" };
    }

    const turn: TurnState = { ac: new AbortController(), completed: false };
    this.activeTurn = turn;

    const workspaceRoot =
      params.workspaceRoot || this.ports.workspace.cwd();

    if (!this.turnRunner) {
      const err =
        "Harbor turn runner is not wired in this process. " +
        "The host adapter must provide one via setTurnRunner " +
        "(the JetBrains sidecar loads the extension turn runner when bundled).";
      this.completeTurn(turn, { ok: false, error: err }, "failed");
      return { ok: false, error: err };
    }

    // The turn must not hold the method chain: release before awaiting the
    // runner so turn.abort / config.* can be dispatched mid-turn.
    releaseEntry();

    try {
      const result = await this.turnRunner(
        { ...params, model, text, workspaceRoot },
        this.emit,
        turn.ac.signal
      );
      if (turn.ac.signal.aborted) {
        // The abort path already reported `turn.idle` — never a second one.
        return { ok: false, error: "turn aborted" };
      }
      this.completeTurn(turn, result, result.ok ? "done" : "failed");
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (turn.ac.signal.aborted) {
        return { ok: false, error: "turn aborted" };
      }
      this.completeTurn(turn, { ok: false, error: message }, "failed");
      return { ok: false, error: message };
    }
  }

  /**
   * The single source of `turn.idle`: at most one per turn (guarded by
   * `turn.completed`), whichever path terminates it — runner success,
   * runner failure, or `turn.abort`. A runner that keeps going after an abort
   * cannot produce a second idle, and its late completion cannot touch a newer
   * turn (only `this.activeTurn === turn` is ever cleared here).
   */
  private completeTurn(
    turn: TurnState,
    outcome: TurnOutcome,
    reason: TurnIdleReason
  ): void {
    if (turn.completed) {
      return;
    }
    turn.completed = true;
    if (this.activeTurn === turn) {
      this.activeTurn = undefined;
    }
    if (!outcome.ok) {
      this.emit("turn.failed", { error: outcome.error });
      this.postToWebview({
        type: "runFailed",
        // The panel reads `msg.text` — `message` was dropped on the floor, so
        // JetBrains never showed the failure reason.
        text: String(outcome.error),
      });
    }
    this.emit("turn.idle", { reason });
    this.postToWebview({ type: "idle" });
  }

  private postToWebview(message: HostToWebview): void {
    this.emit("hostToWebview", message);
  }
}

function requireParamString(
  params: unknown,
  method: string,
  name: string
): string {
  const value = (params as Record<string, unknown> | null | undefined)?.[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new InvalidParamsError(
      `${method} requires params.${name} (non-empty string)`
    );
  }
  return value;
}
