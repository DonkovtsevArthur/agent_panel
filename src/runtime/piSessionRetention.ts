/**
 * Live-session retention policy for the Pi runner: an LRU cap on the live pool
 * plus idle-evict after `agentPanel.sessions.idleEvictMinutes`.
 *
 * Same policy the host facade forwards (`HARBOR_MAX_LIVE_SESSIONS` /
 * `scheduleChatIdleEvict` in src/runtime/chatSessions.ts), kept here so it is
 * testable without the runtime: the runner injects its session map and the
 * dispose callback. Host chat-lifecycle signals (chat viewed / chat switched)
 * arrive as `retain` / `onActiveChatChanged`.
 */
export interface PiSessionRetentionOptions<T> {
  /** Live sessions by chat id — insertion order is least- to most-recent. */
  sessions: Map<string, T>;
  /** Drop one live session (dispose + map removal). */
  dispose: (chatId: string) => void;
  /** Idle-evict delay in ms. */
  idleEvictMs: () => number;
  /** Hard cap on simultaneously live sessions. */
  maxSessions?: number;
}

export const PI_MAX_LIVE_SESSIONS = 12;

export class PiSessionRetention<T> {
  private readonly sessions: Map<string, T>;
  private readonly disposeOne: (chatId: string) => void;
  private readonly idleEvictMs: () => number;
  private readonly maxSessions: number;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Chats with a turn in flight — cap eviction must never stop these. */
  private readonly busy = new Set<string>();
  /** Last chat retained by the host — proxy for the chat the user is viewing. */
  private lastRetainedChatId: string | undefined;

  constructor(options: PiSessionRetentionOptions<T>) {
    this.sessions = options.sessions;
    this.disposeOne = options.dispose;
    this.idleEvictMs = options.idleEvictMs;
    this.maxSessions = options.maxSessions ?? PI_MAX_LIVE_SESSIONS;
  }

  /** Keep the live session (chat is viewed or about to run). */
  retain(chatId: string | undefined): void {
    const id = this.normalize(chatId);
    if (!id) return;
    this.clearTimer(id);
    this.lastRetainedChatId = id;
    this.touch(id);
  }

  /** Drop the live session after idle unless the chat is retained again. */
  scheduleIdleEvict(chatId: string | undefined, delayMs?: number): void {
    const id = this.normalize(chatId);
    if (!id || !this.sessions.has(id)) return;
    this.clearTimer(id);
    const wait = Math.max(0, Math.floor(delayMs ?? this.idleEvictMs()));
    const timer = setTimeout(() => {
      this.timers.delete(id);
      this.disposeOne(id);
    }, wait);
    const nodeTimer = timer as NodeJS.Timeout;
    if (typeof nodeTimer.unref === "function") {
      nodeTimer.unref();
    }
    this.timers.set(id, timer);
  }

  /**
   * User left `previousChatId` for `nextChatId`: idle-evict the previous
   * session unless a turn is still running there (the host schedules after
   * the run).
   */
  onActiveChatChanged(input: {
    previousChatId?: string;
    nextChatId?: string;
    previousStillRunning?: boolean;
  }): void {
    const prev = this.normalize(input.previousChatId);
    const next = this.normalize(input.nextChatId);
    if (prev && prev !== next && !input.previousStillRunning) {
      this.scheduleIdleEvict(prev);
    }
    if (next) {
      this.retain(next);
    }
  }

  /** Turn in flight: the session must survive idle-evict and the LRU cap. */
  setBusy(chatId: string | undefined, busy: boolean): void {
    const id = this.normalize(chatId);
    if (!id) return;
    if (busy) {
      this.busy.add(id);
    } else {
      this.busy.delete(id);
    }
  }

  /**
   * LRU cap: drop the least-recently-used idle sessions above the cap.
   * Running turns, the protected chat and the last retained chat stay —
   * while only those remain, the cap is soft.
   */
  enforceCap(protectedChatId: string): void {
    const protect = this.normalize(protectedChatId);
    while (this.sessions.size > this.maxSessions) {
      const victim = [...this.sessions.keys()].find(
        (id) =>
          id !== protect && id !== this.lastRetainedChatId && !this.busy.has(id)
      );
      if (!victim) break;
      this.disposeOne(victim);
    }
  }

  /** A session was dropped (dispose / replacement): cancel its pending evict. */
  noteDisposed(chatId: string | undefined): void {
    const id = this.normalize(chatId);
    if (id) this.clearTimer(id);
  }

  /** Cancel every pending idle-evict (extension deactivate). */
  clearAllTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private normalize(chatId: string | undefined): string {
    return String(chatId || "").trim();
  }

  private clearTimer(chatId: string): void {
    const timer = this.timers.get(chatId);
    if (!timer) return;
    clearTimeout(timer);
    this.timers.delete(chatId);
  }

  /** Map preserves insertion order: delete+set moves the chat to the MRU end. */
  private touch(chatId: string): void {
    const entry = this.sessions.get(chatId);
    if (entry !== undefined || this.sessions.has(chatId)) {
      this.sessions.delete(chatId);
      this.sessions.set(chatId, entry as T);
    }
  }
}
