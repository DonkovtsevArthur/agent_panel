/**
 * Rotation policy + bookkeeping for the process-wide Pi context of
 * `piTurnRunner.ts` (models.json + `ModelRuntime` + loopback proxies).
 *
 * One context lives per process; its identity has two layers:
 *
 * - `content`  — everything `createContext` bakes into `models.json` and the Pi
 *   settings file (`piContextFingerprint`): model list, windows, output caps,
 *   prompt-cache lifetimes, codemode.
 * - `proxies`  — the loopback-proxy layer (`piProxyFingerprint`): provider
 *   targets and TLS trust. Rebuilding it rebinds the loopback listeners, so a
 *   proxy change invalidates the ports every live session talks through.
 *
 * Rotation rules (bug 2026-12-29):
 *
 * 1. A changed fingerprint is never silently ignored: the next `acquire` waits
 *    for the turns still streaming on the context (`activePrompts`) and only
 *    then rebuilds — a new turn never gets a stale `models.json`.
 * 2. Rebuilding keeps live sessions alive unless the proxy layer changed
 *    (`hard`): sessions bind `modelRuntime` at creation and keep running on the
 *    runtime + proxy ports they were created with, so a soft swap kills
 *    nothing. Only a proxy-layer change disposes them — their requests would
 *    otherwise hit a dead loopback port.
 *
 * Pure module — no `vscode`, no Pi — so the policy is unit-testable
 * (tests/piContextRotation.test.js).
 */

export interface PiContextIdentity {
  /** `piContextFingerprint(cfg)` — the models.json content. */
  content: string;
  /** `piProxyFingerprint(cfg)` — the loopback-proxy layer. */
  proxies: string;
}

export interface ContextRotationPlan {
  /** The cached context is stale and must be rebuilt. */
  rotate: boolean;
  /**
   * The rebuild must also tear down live sessions and loopback proxies — only
   * for proxy-layer changes (provider URL / TLS), never for models.json-only
   * edits.
   */
  hard: boolean;
}

/** Rotate when either layer changed; only proxy-layer changes are hard. */
export function planContextRotation(input: {
  current: PiContextIdentity;
  next: PiContextIdentity;
}): ContextRotationPlan {
  const proxiesChanged = input.current.proxies !== input.next.proxies;
  const contentChanged = input.current.content !== input.next.content;
  return {
    rotate: contentChanged || proxiesChanged,
    hard: proxiesChanged,
  };
}

/** Stable per-session key of a context identity (session reuse checks). */
export function contextIdentityKey(identity: PiContextIdentity): string {
  return `${identity.content}\u0000${identity.proxies}`;
}

/**
 * Fingerprint of the loopback-proxy layer: what `startProviderProxy` bakes in
 * (provider target, TLS trust). Auth keys are NOT part of it — the proxy
 * resolves a fresh key per request from the live config, and model list /
 * cache / codemode changes only touch `models.json` (the `content` layer).
 */
export function piProxyFingerprint(cfg: {
  providers: ReadonlyArray<{ id: string; baseUrl?: string }>;
  caBundlePath?: string;
  rejectUnauthorized?: boolean;
}): string {
  return JSON.stringify({
    providers: cfg.providers.map((provider) => [
      provider.id,
      provider.baseUrl || "",
    ]),
    caBundlePath: cfg.caBundlePath || "",
    rejectUnauthorized: cfg.rejectUnauthorized === true,
  });
}

export interface RotatingContextOptions<T> {
  /** Build a fresh context (models.json + ModelRuntime). */
  create: () => Promise<T> | T;
  /** Close the loopback proxies of a torn-down context. */
  closeProxies: () => Promise<void> | void;
  /** Dispose every live Pi session — hard rotations and full teardown only. */
  disposeLiveSessions: () => void;
}

/**
 * The process-wide context with rotation-on-demand. `acquire` is called at
 * turn start (before the turn counts as active), so waiting for the current
 * turns there can never deadlock.
 */
export class RotatingContext<T> {
  private readonly options: RotatingContextOptions<T>;
  private entry?: { identity: PiContextIdentity; promise: Promise<T> };
  /** Serializes rotations: two turns starting together rebuild only once. */
  private rotation?: Promise<void>;
  private activePrompts = 0;
  private idleWaiters: Array<() => void> = [];

  constructor(options: RotatingContextOptions<T>) {
    this.options = options;
  }

  /** Turns currently streaming on the live context. */
  get activeCount(): number {
    return this.activePrompts;
  }

  /** A turn starts streaming on the live context. */
  beginPrompt(): void {
    this.activePrompts += 1;
  }

  /** A turn finished (or aborted) — wakes rotation waiters when idle. */
  endPrompt(): void {
    this.activePrompts = Math.max(0, this.activePrompts - 1);
    if (this.activePrompts === 0) {
      const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
      for (const wake of waiters) wake();
    }
  }

  /** Resolves once no turn streams on the context (immediately when idle). */
  waitForIdle(): Promise<void> {
    if (this.activePrompts === 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  /**
   * The context for a new turn. If the config identity changed while turns
   * were streaming, this waits for those turns and rotates first — the stale
   * context is never handed out to a new turn (bug 2026-12-29).
   */
  async acquire(identity: PiContextIdentity): Promise<T> {
    for (;;) {
      const rotating = this.rotation;
      if (rotating) {
        await rotating;
        continue;
      }
      const entry = this.entry;
      if (!entry) {
        return this.awaitEntry({ identity, promise: this.startCreate() });
      }
      const plan = planContextRotation({ current: entry.identity, next: identity });
      if (!plan.rotate) {
        return this.awaitEntry(entry);
      }
      if (this.activePrompts > 0) {
        // Safe rotation is impossible while a turn streams on the context:
        // wait for it to finish instead of rebuilding under it or handing
        // the stale config to this turn.
        await this.waitForIdle();
        continue;
      }
      // Idle: rotate now. Serialized through `this.rotation` so concurrent
      // acquires cannot both rebuild.
      const rotation = this.rotate(plan.hard);
      this.rotation = rotation;
      try {
        await rotation;
      } finally {
        if (this.rotation === rotation) this.rotation = undefined;
      }
      continue;
    }
  }

  /** Extension deactivate / workspace switch: full teardown, no rotation. */
  async releaseAll(): Promise<void> {
    this.entry = undefined;
    this.options.disposeLiveSessions();
    await this.options.closeProxies();
  }

  private startCreate(): Promise<T> {
    return Promise.resolve().then(() => this.options.create());
  }

  private async awaitEntry(entry: {
    identity: PiContextIdentity;
    promise: Promise<T>;
  }): Promise<T> {
    this.entry = entry;
    try {
      return await entry.promise;
    } catch (error) {
      // A failed build must not stick: the next acquire rebuilds from scratch.
      if (this.entry === entry) this.entry = undefined;
      throw error;
    }
  }

  private async rotate(hard: boolean): Promise<void> {
    this.entry = undefined;
    if (hard) {
      // The loopback listeners are rebuilt, so every live session would keep
      // sending to a dead port — dispose them (rare: provider URL / TLS).
      this.options.disposeLiveSessions();
      await this.options.closeProxies();
      return;
    }
    // Soft: only models.json content changed. Live sessions keep running on
    // the runtime + proxies they were created with and are recreated lazily
    // by `runPiAgentTurn` when their own fingerprint (which includes the
    // context identity) no longer matches — nothing to tear down here.
  }
}
