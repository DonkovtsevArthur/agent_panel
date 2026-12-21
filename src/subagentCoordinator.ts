/**
 * In-process coordinator for spawned sub-agents: active-agent registry,
 * per-chat concurrency slots (FIFO queue) and cancellation cascade.
 *
 * Pure module (no `vscode` / Pi imports): unit-tested in
 * tests/subagentCoordinator.test.js. The runtime uses the module singleton;
 * hosts call `abortChatSubagents` when a chat is discarded/evicted/reset.
 */

import type { TodoStepItem } from "./agentSteps";

export type SubagentStatus =
  | "queued"
  | "running"
  | "done"
  | "error"
  | "aborted";

export interface BoardUpdateResult {
  ok: boolean;
  steps: TodoStepItem[];
  error?: string;
}

export interface SubagentEntry {
  agentId: string;
  chatId: string;
  name: string;
  role?: string;
  depth: number;
  status: SubagentStatus;
  startedAt: number;
  abort: () => void;
}

export interface RegisterSubagentInput {
  chatId: string;
  name: string;
  role?: string;
  depth: number;
  abort: () => void;
  status?: SubagentStatus;
}

interface SlotWaiter {
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
  settled: boolean;
}

interface SlotState {
  active: number;
  queue: SlotWaiter[];
}

function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

function isTerminalStatus(status: SubagentStatus): boolean {
  return status === "done" || status === "error" || status === "aborted";
}

export class SubagentCoordinator {
  private readonly entries = new Map<string, SubagentEntry>();
  private readonly slots = new Map<string, SlotState>();
  /** Per-chat, per-owner plan boards: owner → steps (separate cards). */
  private readonly boards = new Map<string, Map<string, TodoStepItem[]>>();
  private seq = 0;

  constructor(private readonly now: () => number = () => Date.now()) {}

  register(input: RegisterSubagentInput): SubagentEntry {
    const agentId = `sub-${++this.seq}`;
    const entry: SubagentEntry = {
      agentId,
      chatId: String(input.chatId || "default"),
      name: String(input.name || "subagent"),
      ...(input.role ? { role: input.role } : {}),
      depth: Math.max(0, Math.floor(Number(input.depth) || 0)),
      status: input.status ?? "queued",
      startedAt: this.now(),
      abort: input.abort,
    };
    this.entries.set(agentId, entry);
    return entry;
  }

  get(agentId: string): SubagentEntry | undefined {
    const entry = this.entries.get(String(agentId || ""));
    return entry ? { ...entry } : undefined;
  }

  update(
    agentId: string,
    patch: Partial<Pick<SubagentEntry, "status" | "name" | "role">>
  ): void {
    const entry = this.entries.get(String(agentId || ""));
    if (!entry) return;
    if (patch.status) entry.status = patch.status;
    if (patch.name !== undefined) entry.name = String(patch.name);
    if (patch.role !== undefined) entry.role = patch.role || undefined;
  }

  unregister(agentId: string): void {
    this.entries.delete(String(agentId || ""));
  }

  list(chatId: string): SubagentEntry[] {
    const id = String(chatId || "default");
    const out: SubagentEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.chatId === id) {
        out.push({ ...entry });
      }
    }
    return out;
  }

  abort(chatId: string, agentId: string): boolean {
    const entry = this.entries.get(String(agentId || ""));
    if (!entry || entry.chatId !== String(chatId || "default")) {
      return false;
    }
    if (isTerminalStatus(entry.status)) {
      return false;
    }
    entry.status = "aborted";
    try {
      entry.abort();
    } catch {
      /* abort callback must not break the caller */
    }
    return true;
  }

  abortAll(chatId: string): void {
    const id = String(chatId || "default");
    for (const entry of [...this.entries.values()]) {
      if (entry.chatId !== id || isTerminalStatus(entry.status)) continue;
      entry.status = "aborted";
      try {
        entry.abort();
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * Acquire a concurrency slot for `chatId` (FIFO). Resolves with an
   * idempotent release function. Aborting `signal` while waiting rejects with
   * an AbortError and removes the waiter from the queue.
   */
  acquireSlot(
    chatId: string,
    maxConcurrent: number,
    signal?: AbortSignal
  ): Promise<() => void> {
    const id = String(chatId || "default");
    const limit = Math.max(1, Math.floor(Number(maxConcurrent) || 1));
    if (signal?.aborted) {
      return Promise.reject(abortError());
    }
    let state = this.slots.get(id);
    if (!state) {
      state = { active: 0, queue: [] };
      this.slots.set(id, state);
    }
    if (state.active < limit) {
      state.active += 1;
      return Promise.resolve(this.createRelease(id, state));
    }
    return new Promise<() => void>((resolve, reject) => {
      const waiter: SlotWaiter = {
        resolve,
        reject,
        signal,
        settled: false,
      };
      const onAbort = () => {
        if (waiter.settled) return;
        waiter.settled = true;
        const ix = state!.queue.indexOf(waiter);
        if (ix >= 0) {
          state!.queue.splice(ix, 1);
        }
        this.cleanupSlot(id, state!);
        reject(abortError());
      };
      waiter.onAbort = onAbort;
      signal?.addEventListener("abort", onAbort, { once: true });
      state!.queue.push(waiter);
    });
  }

  /** All owners' steps for a chat (merged view, main first). */
  getBoard(chatId: string): TodoStepItem[] {
    const id = String(chatId || "default");
    const byOwner = this.boards.get(id);
    if (!byOwner) return [];
    const main = byOwner.get("main") || [];
    const rest: TodoStepItem[] = [];
    for (const [owner, steps] of byOwner.entries()) {
      if (owner === "main") continue;
      rest.push(...steps);
    }
    return [...main, ...rest].map((step) => ({
      ...step,
      ...(step.owner ? { owner: step.owner } : {}),
    }));
  }

  /** Own steps of one agent (main or a child agentId). */
  getOwnerSteps(chatId: string, owner: string): TodoStepItem[] {
    const id = String(chatId || "default");
    const who = String(owner || "main").trim() || "main";
    return (this.boards.get(id)?.get(who) || []).map((step) => ({
      ...step,
      ...(step.owner ? { owner: step.owner } : {}),
    }));
  }

  setBoard(chatId: string, steps: TodoStepItem[]): void {
    const id = String(chatId || "default");
    const byOwner = new Map<string, TodoStepItem[]>();
    for (const step of Array.isArray(steps) ? steps : []) {
      const who = String(step.owner || "main").trim() || "main";
      const list = byOwner.get(who) || [];
      list.push({
        title: String(step.title || ""),
        status:
          step.status === "done" || step.status === "in_progress"
            ? step.status
            : "pending",
        owner: who,
      });
      byOwner.set(who, list);
    }
    if (byOwner.size) {
      this.boards.set(id, byOwner);
    } else {
      this.boards.delete(id);
    }
  }

  /**
   * Owner-scoped update: each agent owns its own list/card (the root `"main"`
   * or a child `agentId`). Steps explicitly marked with a foreign owner are
   * rejected; the caller gets back only its own steps for its card.
   */
  updateBoard(
    chatId: string,
    owner: string,
    steps: TodoStepItem[]
  ): BoardUpdateResult {
    const id = String(chatId || "default");
    const who = String(owner || "main").trim() || "main";
    const incoming: TodoStepItem[] = [];
    for (const raw of Array.isArray(steps) ? steps : []) {
      if (!raw || typeof raw !== "object") continue;
      const title = String(raw.title || "").replace(/\s+/g, " ").trim();
      if (!title) continue;
      const rawOwner = String(raw.owner || "").trim();
      const stepOwner = rawOwner || who;
      if (stepOwner !== who) {
        return {
          ok: false,
          steps: this.getOwnerSteps(id, who),
          error: `update_todo: шаг «${title}» принадлежит другому агенту (${stepOwner})`,
        };
      }
      incoming.push({
        title: title.slice(0, 200),
        status:
          raw.status === "done" || raw.status === "in_progress"
            ? raw.status
            : "pending",
        owner: who,
      });
    }
    let byOwner = this.boards.get(id);
    if (!byOwner) {
      byOwner = new Map();
      this.boards.set(id, byOwner);
    }
    if (incoming.length) {
      byOwner.set(who, incoming);
    } else {
      byOwner.delete(who);
    }
    if (byOwner.size === 0) {
      this.boards.delete(id);
    }
    return { ok: true, steps: this.getOwnerSteps(id, who) };
  }

  clearOwner(chatId: string, owner: string): void {
    const id = String(chatId || "default");
    const who = String(owner || "main").trim() || "main";
    const byOwner = this.boards.get(id);
    if (!byOwner) return;
    byOwner.delete(who);
    if (byOwner.size === 0) {
      this.boards.delete(id);
    }
  }

  clearBoard(chatId: string): void {
    this.boards.delete(String(chatId || "default"));
  }

  /** Number of active slots for a chat (diagnostics / tests). */
  activeCount(chatId: string): number {
    return this.slots.get(String(chatId || "default"))?.active ?? 0;
  }

  /** Number of waiters queued for a chat (diagnostics / tests). */
  queuedCount(chatId: string): number {
    return this.slots.get(String(chatId || "default"))?.queue.length ?? 0;
  }

  private createRelease(chatId: string, state: SlotState): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.releaseSlot(chatId, state);
    };
  }

  private releaseSlot(chatId: string, state: SlotState): void {
    while (state.queue.length) {
      const waiter = state.queue.shift()!;
      if (waiter.settled) continue;
      waiter.settled = true;
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener("abort", waiter.onAbort);
      }
      if (waiter.signal?.aborted) {
        waiter.reject(abortError());
        continue;
      }
      // Hand the slot off directly — `active` stays unchanged.
      waiter.resolve(this.createRelease(chatId, state));
      return;
    }
    state.active = Math.max(0, state.active - 1);
    this.cleanupSlot(chatId, state);
  }

  private cleanupSlot(chatId: string, state: SlotState): void {
    if (state.active <= 0 && state.queue.length === 0) {
      this.slots.delete(chatId);
    }
  }
}

/** Runtime-wide coordinator (one per host process: VS Code host / sidecar). */
export const subagentCoordinator = new SubagentCoordinator();

/** Abort every active/queued child of a chat (chat discard / eviction / reset). */
export function abortChatSubagents(chatId: string | undefined): void {
  const id = String(chatId || "").trim();
  if (!id) return;
  subagentCoordinator.abortAll(id);
}
