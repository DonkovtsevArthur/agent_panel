import type { ContextBreakdown } from "./contextBreakdown";
import { randomUUID } from "crypto";
import type { MessageAttachment } from "./attachments";
import type { ChatMessage } from "./openaiTypes";
import type { ToolStepMetrics, TodoStepItem } from "./agentSteps";

export type UiMessageRole =
  | "user"
  | "assistant"
  | "system"
  | "tool"
  | "error"
  | "review";

export type { MessageAttachment };

/** Persisted structured step for tool / compaction / retry replay in the webview. */
export interface UiMessageStep {
  stepId: string;
  kind: "tool" | "compaction" | "checkpoint" | "retry" | "thinking" | "text" | "todo";
  toolCallId?: string;
  name?: string;
  argsPreview?: string;
  status?: "queued" | "running" | "done" | "error";
  resultPreview?: string;
  text?: string;
  attempt?: number;
  maxAttempts?: number;
  metrics?: ToolStepMetrics;
  checkpointRunCount?: number;
  /** `update_todo` plan items rendered as a progress card. */
  steps?: TodoStepItem[];
  /** Full turn duration (ms), stamped by the host on the last tool step. */
  runDurationMs?: number;
  /** Output tokens of the turn (sum of per-call completion tokens). */
  runOutputTokens?: number;
  /** Per-tool wall-clock duration (ms), from runtime TurnTiming. */
  durationMs?: number;
  /** Time-to-first-token (ms) for the turn, stamped with runDurationMs. */
  ttftMs?: number;
}

export interface UiMessage {
  role: UiMessageRole;
  text: string;
  attachments?: MessageAttachment[];
  /** Thinking / reasoning text (Kimi etc.), shown as a collapsible block. */
  reasoning?: string;
  /** Structured agent step (tool cards, compaction, retry) for history replay. */
  step?: UiMessageStep;
  /** Chat mode at send time (agent / plan / ask) — colors user bubble border. */
  mode?: string;
  /**
   * Engine the Auto mode resolved for this turn ("agent"/"plan"/"ask").
   * Present only when the picker was on auto — drives the «Авто → …» chip.
   */
  autoResolvedMode?: string;
  /**
   * Full provider/gateway payload for `error` bubbles.
   * Short `text` is shown by default; webview reveals this via the ? control.
   */
  detail?: string;
  /**
   * Full turn wall-clock duration (ms) for this assistant message.
   * Stamped by the host when the turn succeeds; shown as a small label
   * after the assistant bubble and persisted across chat switches.
   */
  runDurationMs?: number;
  /**
   * Time-to-first-token (ms) for this turn — send → first streamed token.
   * Stamped with runDurationMs; used in the status line / group summary.
   */
  ttftMs?: number;
  /**
   * Выходные токены этого хода (сумма completion tokens всех вызовов модели).
   * Штампуется вместе с runDurationMs — рядом со временем ответа показывается
   * скорость генерации («18,6 с · 62 ток/с»).
   */
  runOutputTokens?: number;
  /**
   * Когда сообщение появилось (ms). user — отправка, assistant — финал.
   * Подпись под ответом и разделители по времени в ленте.
   */
  ts?: number;
  /** Модель, ответившая этим сообщением (id) — подпись под ответом. */
  model?: string;
}

/** Cap persisted Thinking text so long Kimi/Claude traces do not bloat workspaceState. */
export const MAX_PERSISTED_UI_REASONING_CHARS = 8_000;

/** Keep this many newest tool cards; older ones collapse to one summary row. */
export const DEFAULT_KEEP_RECENT_TOOL_UI = 16;

/**
 * Truncate oversized `reasoning` fields in place (store / sync path).
 * Live streaming to the webview is unaffected until the next hydrate.
 */
export function capUiMessageReasoning(
  messages: UiMessage[],
  maxChars: number = MAX_PERSISTED_UI_REASONING_CHARS
): boolean {
  const limit = Math.max(256, Math.floor(maxChars));
  let changed = false;
  for (const msg of messages) {
    if (typeof msg.reasoning !== "string" || msg.reasoning.length <= limit) {
      continue;
    }
    msg.reasoning = `${msg.reasoning.slice(0, Math.max(0, limit - 1))}…`;
    changed = true;
  }
  return changed;
}

/**
 * Map the webview's edit target onto the host's `uiMessages`. The webview
 * cache does not hold live tool steps (and the host collapses/splices tool
 * rows), so a raw index drifts after a tool-using turn or Stop. User rows
 * exist on both sides — prefer the user ordinal, fall back to the raw index.
 * Returns -1 when no user row matches.
 */
export function resolveEditUserIndex(
  messages: UiMessage[],
  index: unknown,
  userOrdinal?: unknown
): number {
  const ordinal = Number(userOrdinal);
  if (userOrdinal !== undefined && Number.isInteger(ordinal) && ordinal >= 0) {
    let seen = 0;
    for (let i = 0; i < messages.length; i++) {
      if (messages[i]?.role !== "user") {
        continue;
      }
      if (seen === ordinal) {
        return i;
      }
      seen += 1;
    }
  }
  const raw = Number(index);
  if (Number.isInteger(raw) && raw >= 0 && messages[raw]?.role === "user") {
    return raw;
  }
  return -1;
}

/**
 * Collapse older `role: "tool"` UI rows into one compaction summary so the
 * 200-message window is not filled with explore noise. Does not touch
 * user/assistant/review/error — safe for history↔ui branching counts.
 */
export function collapseOldToolUiMessages(
  messages: UiMessage[],
  options?: { keepRecentTools?: number }
): UiMessage[] {
  const keepRecent = Math.max(
    0,
    Math.floor(options?.keepRecentTools ?? DEFAULT_KEEP_RECENT_TOOL_UI)
  );
  const toolIndexes: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === "tool") {
      toolIndexes.push(i);
    }
  }
  if (toolIndexes.length <= keepRecent) {
    return messages;
  }
  const isPinnedScreenshotPreflight = (msg: UiMessage): boolean => {
    const name = String(msg.step?.name || "");
    return (
      name === "vision_attached_screenshot" ||
      name === "vision_page_url" ||
      name === "screenshot_plan_explore"
    );
  };
  // Never drop tool steps that carry a runDurationMs stamp — there is at most
  // one per turn and losing it removes the wall-clock duration from the
  // collapsed group summary after history redraws.
  const hasDurationStamp = (msg: UiMessage): boolean => {
    const ms = msg.step?.runDurationMs;
    return typeof ms === "number" && ms > 0;
  };
  // Drop oldest tools first, but never pin-drop screenshot Plan preflight cards
  // or tool steps that carry a runDurationMs duration stamp.
  const droppable = toolIndexes.filter(
    (index) =>
      !isPinnedScreenshotPreflight(messages[index]) &&
      !hasDurationStamp(messages[index])
  );
  const pinnedCount = toolIndexes.length - droppable.length;
  const keepDroppable = Math.max(0, keepRecent - pinnedCount);
  if (droppable.length <= keepDroppable) {
    return messages;
  }
  const dropCount = droppable.length - keepDroppable;
  const dropSet = new Set(droppable.slice(0, dropCount));
  const out: UiMessage[] = [];
  let insertedSummary = false;
  for (let i = 0; i < messages.length; i++) {
    if (!dropSet.has(i)) {
      out.push(messages[i]);
      continue;
    }
    if (insertedSummary) {
      continue;
    }
    out.push({
      role: "tool",
      text: `⚙ earlier tools compacted (${dropCount})`,
      step: {
        stepId: `ui-tools-compacted-${dropCount}`,
        kind: "compaction",
        text: `Earlier tool cards compacted (${dropCount})`,
      },
    });
    insertedSummary = true;
  }
  return out;
}

export interface ChatSession {
  id: string;
  title: string;
  selectedModel: string;
  /** Agent / Plan / Ask (или custom mode id) для этого чата. */
  selectedMode?: string;
  /**
   * Уровень reasoning/thinking для чата (low | medium | high | xhigh).
   * Имеет смысл для моделей с supportsReasoningEffort.
   */
  selectedReasoningEffort?: string;
  /** TDD-режим композера для этого чата (red-green-refactor). */
  tddMode?: boolean;
  lastTurnModel?: string;
  history: ChatMessage[];
  uiMessages: UiMessage[];
  updatedAt: number;
  /** Когда чат создан. Не меняется при persist / новых сообщениях. */
  createdAt?: number;
  /** Если задано — чат в архиве и скрыт из основного списка */
  archivedAt?: number;
  /** Последний известный расход контекста (токены). */
  contextTokens?: number;
  /** Разбивка окна по категориям последнего запроса — попап «Контекст». */
  contextBreakdown?: ContextBreakdown;
  /**
   * Накопленный биллинг по чату: суммарные input токены всех итераций
   * (включая повторы и спавны). Не то же, что contextTokens (занятость окна
   * последнего вызова). Обновляется из usage events рантайма с total* полями.
   */
  totalInputTokens?: number;
  /** Накопленный output по чату (биллинг). */
  totalOutputTokens?: number;
  /** Накопленные чтения из prompt-кэша по чату (Anthropic cache_read / OpenAI cached). */
  totalCacheReadTokens?: number;
  /** Накопленные записи в prompt-кэш по чату (Anthropic cache_creation). */
  totalCacheWriteTokens?: number;
  /** Чат, от которого ответвились. */
  parentChatId?: string;
  /** Индекс ui-сообщения в родителе, от которого создана ветка. */
  branchedFromUiIndex?: number;
  /** Короткое имя вкладки форка (utility-модель). Пока нет — обрезка промпта. */
  tabTitle?: string;
  /** Последняя позиция скролла в окне чата. */
  scrollTop?: number;
  /**
   * Paths edited/created in the last agent turn (review). Used to discard
   * «свои» изменения without wiping unrelated workspace dirty files.
   */
  lastAgentEditedPaths?: string[];
}

export interface AgentRecord {
  id: string;
  name: string;
  /**
   * How `name` was set. Missing on old stores — inferred by
   * {@link resolveAgentNameSource}.
   */
  nameSource?: AgentNameSource;
  /** Активный чат агента (текущая ветка). */
  chatId: string;
  /** Все чаты/ветки агента (включая chatId). */
  chatIds: string[];
  updatedAt: number;
  /** Когда агент создан. Не меняется при persist / новых сообщениях. */
  createdAt?: number;
  /** Если задано — агент в архиве и скрыт из основного списка */
  archivedAt?: number;
  /** Если задано — агент закреплён вверху списка (время закрепления). */
  pinnedAt?: number;
}

export type AgentNameSource =
  | "default"
  | "first_message"
  | "generated"
  | "user";

export type PanelScreen = "agents" | "chat" | "archive" | "settings";

export interface AgentsStoreV2 {
  version: 2;
  agents: AgentRecord[];
  chats: Record<string, ChatSession>;
  activeAgentId: string;
  activeChatId: string;
  screen: PanelScreen;
}

/** Старый формат одной сессии. */
export interface PersistedSessionV1 {
  selectedModel: string;
  history: ChatMessage[];
  uiMessages: UiMessage[];
  updatedAt: number;
}

export interface AgentListItem {
  id: string;
  chatId: string;
  name: string;
  model: string;
  preview: string;
  updatedAt: number;
  createdAt: number;
  active: boolean;
  contextUsed: number;
  selectedModel: string;
  /** Нет пользовательских/assistant сообщений — можно удалить без архива. */
  empty: boolean;
  /** Закреплён вверху списка. */
  pinned: boolean;
  /** Режим активного чата агента (agent / plan / ask / custom id). */
  mode: string;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomUUID()
    .replace(/-/g, "")
    .slice(0, 8)}`;
}

export function chatHasMessages(uiMessages: UiMessage[] | undefined): boolean {
  if (!Array.isArray(uiMessages) || !uiMessages.length) {
    return false;
  }
  return uiMessages.some(
    (m) =>
      (m.role === "user" || m.role === "assistant") &&
      String(m.text || "").trim().length > 0
  );
}

function selectionFenceLabel(info: string): string {
  const match = String(info || "")
    .trim()
    .match(/^(\d+):(\d+):(\S+)/);
  if (!match) {
    return "";
  }
  const start = Number(match[1]);
  const end = Number(match[2]);
  const file = match[3];
  return start === end ? `${file}:${start}` : `${file}:${start}–${end}`;
}

/** Короткий plain-text текст для названий и превью в списках. */
export function summarizeMarkdownText(value: string): string {
  const source = String(value || "").replace(/\r\n?/g, "\n").trim();
  if (!source) {
    return "";
  }

  let fenceFallback = "";
  const withoutFences = source.replace(
    /```([^\n`]*)\n([\s\S]*?)```/g,
    (_match, info: string, body: string) => {
      if (!fenceFallback) {
        fenceFallback =
          selectionFenceLabel(info) ||
          String(body || "")
            .split("\n")
            .map((line) => line.trim())
            .find(Boolean) ||
          "";
      }
      return "\n";
    }
  );

  // Старые автозаголовки могли сохраниться уже обрезанными посреди code fence.
  const unmatchedSelection = withoutFences.match(
    /^\s*```(\d+:\d+:\S+)(?:\s+|$)/
  );
  if (unmatchedSelection && !fenceFallback) {
    fenceFallback = selectionFenceLabel(unmatchedSelection[1]);
  }

  const plain = withoutFences
    .replace(/^\s*```\d+:\d+:\S+(?:\s+|$)/, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return plain || fenceFallback;
}

function truncateSummary(value: string, maxLength: number): string {
  const text = summarizeMarkdownText(value);
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function previewFromMessages(uiMessages: UiMessage[]): string {
  for (let i = uiMessages.length - 1; i >= 0; i--) {
    const msg = uiMessages[i];
    if (msg.role === "assistant" || msg.role === "user") {
      const text = truncateSummary(msg.text, 80);
      if (text) {
        return text;
      }
    }
  }
  return "Empty chat";
}

function isDefaultTitle(value: string | undefined): boolean {
  const title = String(value || "").trim();
  return !title || title === "New Agent" || title === "New Chat";
}

function isMeaningfulTitle(value: string | undefined): boolean {
  return !isDefaultTitle(value) && String(value || "").trim() !== "Chat";
}

export function titleFromMessages(uiMessages: UiMessage[]): string {
  const firstUser = uiMessages.find(
    (m) =>
      m.role === "user" &&
      (m.text.trim() || (m.attachments && m.attachments.length))
  );
  if (!firstUser) {
    return "New Agent";
  }
  return truncateSummary(firstUser.text, 48) || "New Agent";
}

const NAME_SOURCES: ReadonlySet<string> = new Set([
  "default",
  "first_message",
  "generated",
  "user",
]);

function asNameSource(value: unknown): AgentNameSource | undefined {
  const id = String(value || "").trim();
  return NAME_SOURCES.has(id) ? (id as AgentNameSource) : undefined;
}

/** Effective name source, including inference for stores without the field. */
export function resolveAgentNameSource(
  agent: AgentRecord,
  chat?: ChatSession
): AgentNameSource {
  const stored = asNameSource(agent.nameSource);
  if (stored) {
    return stored;
  }
  if (isDefaultTitle(agent.name)) {
    return "default";
  }
  if (!chat || chat.parentChatId) {
    return "first_message";
  }
  const fromFirst = titleFromMessages(chat.uiMessages || []);
  if (String(agent.name || "").trim() === fromFirst) {
    return "first_message";
  }
  return "user";
}

function rewriteForkTitlesForRename(
  store: AgentsStoreV2,
  agent: AgentRecord,
  oldName: string,
  newName: string
): void {
  const prev = String(oldName || "").trim();
  const next = String(newName || "").trim();
  if (!prev || !next || prev === next) {
    return;
  }
  for (const id of getAgentChatIds(agent)) {
    const chat = store.chats[id];
    if (!chat?.parentChatId) {
      continue;
    }
    const title = String(chat.title || "").trim();
    const m = /^(.*) · (\d+)$/.exec(title);
    if (m && m[1] === prev) {
      chat.title = `${next} · ${m[2]}`;
    }
  }
}

/** Set agent name + lock source; rewrite `{old} · N` fork titles. */
export function applyAgentName(
  store: AgentsStoreV2,
  agentId: string,
  name: string,
  source: AgentNameSource
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  const next = String(name || "").trim().slice(0, 80);
  if (!agent || !next) {
    return false;
  }
  const oldName = String(agent.name || "").trim();
  const prevSource = agent.nameSource;
  agent.name = next;
  agent.nameSource = source;
  agent.updatedAt = Date.now();
  const ids = getAgentChatIds(agent);
  const rootId = ids.find((id) => !store.chats[id]?.parentChatId) || agent.chatId;
  const root = store.chats[rootId];
  if (root && !root.parentChatId) {
    root.title = next;
  }
  rewriteForkTitlesForRename(store, agent, oldName, next);
  return oldName !== next || prevSource !== source;
}

/** Имя вкладки форка; корень агента не трогает. */
export function applyBranchTabTitle(
  store: AgentsStoreV2,
  chatId: string,
  title: string
): boolean {
  const chat = store.chats[chatId];
  const next = String(title || "").trim().slice(0, 80);
  if (!chat?.parentChatId || !next) {
    return false;
  }
  if (String(chat.tabTitle || "").trim() === next) {
    return false;
  }
  chat.tabTitle = next;
  chat.updatedAt = Date.now();
  return true;
}

export function getAgentDisplayName(
  agent: AgentRecord,
  chat: ChatSession | undefined
): string {
  const rawName = String(agent.name || "");
  if (rawName.includes("```") && chat) {
    return titleFromMessages(chat.uiMessages);
  }
  return truncateSummary(rawName, 48) || "New Agent";
}

/** Нормализует id режима чата; пустое → agent. */
export function normalizeSelectedMode(mode: unknown): string {
  const id = typeof mode === "string" ? mode.trim() : "";
  return id || "agent";
}

function createEmptyChat(selectedModel = ""): ChatSession {
  const now = Date.now();
  return {
    id: uid("chat"),
    title: "New Agent",
    selectedModel,
    selectedMode: "auto",
    history: [],
    uiMessages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function getAgentChatIds(agent: AgentRecord): string[] {
  const fromList = Array.isArray(agent.chatIds) ? agent.chatIds : [];
  const ids = fromList.length
    ? fromList
    : agent.chatId
      ? [agent.chatId]
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(id);
  }
  if (agent.chatId && !seen.has(agent.chatId)) {
    out.unshift(agent.chatId);
  }
  return out;
}

export function findAgentByChatId(
  store: AgentsStoreV2,
  chatId: string
): AgentRecord | undefined {
  if (!chatId) {
    return undefined;
  }
  return store.agents.find((a) => getAgentChatIds(a).includes(chatId));
}

export function createEmptyAgent(selectedModel = ""): {
  agent: AgentRecord;
  chat: ChatSession;
} {
  const chat = createEmptyChat(selectedModel);
  const now = Date.now();
  return {
    agent: {
      id: uid("agent"),
      name: "New Agent",
      chatId: chat.id,
      chatIds: [chat.id],
      createdAt: now,
      updatedAt: now,
    },
    chat,
  };
}

type LegacyAgentRecord = Partial<AgentRecord> & {
  chatIds?: string[];
  chatId?: string;
};

function uniqueAgentId(id: string, used: Set<string>): string {
  let next = id || uid("agent");
  while (used.has(next)) {
    next = uid("agent");
  }
  used.add(next);
  return next;
}

function frozenCreatedAt(...candidates: Array<number | undefined>): number {
  for (const n of candidates) {
    if (typeof n === "number" && Number.isFinite(n) && n > 0) {
      return n;
    }
  }
  return Date.now();
}

/** Убирает null/примитивы из сохранённых списков сообщений — стор могли писать старые версии схемы. */
function sanitizeMessages<T>(list: unknown): T[] {
  return Array.isArray(list)
    ? (list.filter((m) => m && typeof m === "object") as T[])
    : [];
}

/**
 * Старые чаты (до 2.9.65) сохраняли сообщения без `ts`. Для разделителей
 * «Сегодня / Вчера» в ленте восстанавливаем две точно известные точки:
 * первый запрос — время создания чата, последнее сообщение — время
 * последней активности (`updatedAt` двигается только при новых сообщениях).
 * Ничего не трогаем, если хотя бы у одного сообщения время уже есть.
 * Возвращает true, если что-то проставлено.
 */
export function backfillLegacyMessageTimes(chat: ChatSession | undefined): boolean {
  const list = chat?.uiMessages;
  if (!chat || !Array.isArray(list) || !list.length) {
    return false;
  }
  if (list.some((m) => m && typeof m.ts === "number" && m.ts > 0)) {
    return false;
  }
  const createdAt = Number(chat.createdAt) || 0;
  const updatedAt = Number(chat.updatedAt) || 0;
  let changed = false;
  const firstUser = list.findIndex((m) => m?.role === "user");
  if (firstUser >= 0 && createdAt > 0) {
    list[firstUser] = { ...list[firstUser], ts: createdAt };
    changed = true;
  }
  let last = -1;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const role = list[i]?.role;
    if (role === "user" || role === "assistant") {
      last = i;
      break;
    }
  }
  if (last >= 0 && last !== firstUser && updatedAt > 0 && updatedAt >= createdAt) {
    list[last] = { ...list[last], ts: updatedAt };
    changed = true;
  }
  return changed;
}

function normalizeChat(chat: ChatSession, fallbackModel: string): ChatSession {
  const updatedAt = chat.updatedAt || Date.now();
  const uiMessages = sanitizeMessages<UiMessage>(chat.uiMessages);
  const next: ChatSession = {
    ...chat,
    title: chat.title || titleFromMessages(uiMessages),
    selectedModel: chat.selectedModel || fallbackModel,
    selectedMode: normalizeSelectedMode(chat.selectedMode),
    history: sanitizeMessages<ChatMessage>(chat.history),
    uiMessages,
    createdAt: frozenCreatedAt(chat.createdAt, updatedAt),
    updatedAt,
  };
  if (chat.parentChatId) {
    next.parentChatId = chat.parentChatId;
  }
  if (typeof chat.branchedFromUiIndex === "number") {
    next.branchedFromUiIndex = chat.branchedFromUiIndex;
  }
  const tabTitle = String(chat.tabTitle || "").trim();
  if (tabTitle) {
    next.tabTitle = tabTitle.slice(0, 80);
  }
  if (typeof chat.scrollTop === "number" && Number.isFinite(chat.scrollTop)) {
    next.scrollTop = chat.scrollTop;
  }
  backfillLegacyMessageTimes(next);
  if (Array.isArray(chat.lastAgentEditedPaths)) {
    next.lastAgentEditedPaths = chat.lastAgentEditedPaths
      .map((p) => String(p || "").trim())
      .filter(Boolean);
  }
  return next;
}

function normalizeAgents(
  rawAgents: LegacyAgentRecord[],
  chats: Record<string, ChatSession>,
  activeAgentId: string,
  activeChatId: string
): { agents: AgentRecord[]; activeAgentId: string } {
  const agents: AgentRecord[] = [];
  const used = new Set<string>();
  const referencedChatIds = new Set<string>();
  let nextActiveAgentId = activeAgentId;

  for (const rawAgent of rawAgents) {
    const rawIds = Array.isArray(rawAgent.chatIds)
      ? rawAgent.chatIds
      : rawAgent.chatId
        ? [rawAgent.chatId]
        : [];
    const chatIds = rawIds.filter((chatId) => {
      if (!chats[chatId]) {
        return false;
      }
      referencedChatIds.add(chatId);
      return true;
    });
    if (!chatIds.length) {
      continue;
    }

    const id = uniqueAgentId(rawAgent.id || "", used);
    let chatId =
      rawAgent.chatId && chatIds.includes(rawAgent.chatId)
        ? rawAgent.chatId
        : chatIds[0];
    if (rawAgent.id === activeAgentId) {
      nextActiveAgentId = id;
      if (chatIds.includes(activeChatId)) {
        chatId = activeChatId;
      }
    }

    const latestChatUpdated = Math.max(
      ...chatIds.map((cid) => chats[cid]?.updatedAt || 0),
      0
    );
    const earliestChatCreated = Math.min(
      ...chatIds.map((cid) =>
        frozenCreatedAt(chats[cid]?.createdAt, chats[cid]?.updatedAt)
      )
    );
    agents.push({
      id,
      name: rawAgent.name || "New Agent",
      chatId,
      chatIds,
      createdAt: frozenCreatedAt(rawAgent.createdAt, earliestChatCreated),
      updatedAt: Math.max(rawAgent.updatedAt || 0, latestChatUpdated),
      archivedAt: rawAgent.archivedAt,
      ...(typeof rawAgent.pinnedAt === "number" && rawAgent.pinnedAt > 0
        ? { pinnedAt: rawAgent.pinnedAt }
        : {}),
      ...(asNameSource(rawAgent.nameSource)
        ? { nameSource: asNameSource(rawAgent.nameSource) }
        : {}),
    });
  }

  for (const [chatId, chat] of Object.entries(chats)) {
    if (referencedChatIds.has(chatId)) {
      continue;
    }
    const id = uniqueAgentId(`agent_${chatId}`, used);
    if (chatId === activeChatId) {
      nextActiveAgentId = id;
    }
    agents.push({
      id,
      name: isMeaningfulTitle(chat.title) ? chat.title : "New Agent",
      chatId,
      chatIds: [chatId],
      createdAt: frozenCreatedAt(chat.createdAt, chat.updatedAt),
      updatedAt: chat.updatedAt || Date.now(),
      archivedAt: chat.archivedAt,
    });
  }

  return { agents, activeAgentId: nextActiveAgentId };
}

export function migrateToStoreV2(
  raw: unknown,
  fallbackModel = ""
): AgentsStoreV2 {
  if (raw && typeof raw === "object" && (raw as AgentsStoreV2).version === 2) {
    const store = raw as AgentsStoreV2 & { expandedAgentIds?: string[] };
    if (!Array.isArray(store.agents) || !store.chats || typeof store.chats !== "object") {
      return createDefaultStore(fallbackModel);
    }
    const chats = Object.fromEntries(
      Object.entries(store.chats || {}).map(([id, chat]) => [
        id,
        normalizeChat(chat as ChatSession, fallbackModel),
      ])
    );
    const normalized = normalizeAgents(
      store.agents as LegacyAgentRecord[],
      chats,
      store.activeAgentId || "",
      store.activeChatId || ""
    );
    return {
      version: 2,
      agents: normalized.agents,
      chats,
      activeAgentId: normalized.activeAgentId || normalized.agents[0]?.id || "",
      activeChatId: store.activeChatId || "",
      screen:
        store.screen === "chat"
          ? "chat"
          : store.screen === "archive"
            ? "archive"
            : store.screen === "settings"
              ? "settings"
              : "agents",
    };
  }

  const v1 = raw as PersistedSessionV1 | undefined;
  if (v1 && (Array.isArray(v1.history) || Array.isArray(v1.uiMessages))) {
    const v1UiMessages = sanitizeMessages<UiMessage>(v1.uiMessages);
    const chat: ChatSession = {
      id: uid("chat"),
      title: titleFromMessages(v1UiMessages),
      selectedModel: v1.selectedModel || fallbackModel,
      selectedMode: "agent",
      history: sanitizeMessages<ChatMessage>(v1.history),
      uiMessages: v1UiMessages,
      createdAt: v1.updatedAt || Date.now(),
      updatedAt: v1.updatedAt || Date.now(),
    };
    const agent: AgentRecord = {
      id: uid("agent"),
      name: isMeaningfulTitle(chat.title) ? chat.title : "New Agent",
      chatId: chat.id,
      chatIds: [chat.id],
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
    };
    return {
      version: 2,
      agents: [agent],
      chats: { [chat.id]: chat },
      activeAgentId: agent.id,
      activeChatId: chat.id,
      screen: "chat",
    };
  }

  return createDefaultStore(fallbackModel);
}

export function createDefaultStore(fallbackModel = ""): AgentsStoreV2 {
  const { agent, chat } = createEmptyAgent(fallbackModel);
  return {
    version: 2,
    agents: [agent],
    chats: { [chat.id]: chat },
    activeAgentId: agent.id,
    activeChatId: chat.id,
    screen: "chat",
  };
}

export function cloneStore(store: AgentsStoreV2): AgentsStoreV2 {
  return JSON.parse(JSON.stringify(store)) as AgentsStoreV2;
}

export function getActiveChat(store: AgentsStoreV2): ChatSession | undefined {
  return store.chats[store.activeChatId];
}

function uiActivityKey(msgs: UiMessage[] | undefined): string {
  const list = msgs || [];
  const last = list[list.length - 1];
  if (!last) {
    return "0";
  }
  return `${list.length}:${last.role}:${last.text}:${last.reasoning || ""}`;
}

function shouldBumpChatTime(
  chat: ChatSession,
  patch: Partial<ChatSession>
): boolean {
  if (
    Array.isArray(patch.uiMessages) &&
    uiActivityKey(chat.uiMessages) !== uiActivityKey(patch.uiMessages)
  ) {
    return true;
  }
  if (
    Array.isArray(patch.history) &&
    (chat.history?.length || 0) !== patch.history.length
  ) {
    return true;
  }
  return false;
}

export function touchChat(
  store: AgentsStoreV2,
  chatId: string,
  patch: Partial<ChatSession>
): void {
  const chat = store.chats[chatId];
  if (!chat) {
    return;
  }
  if (Array.isArray(patch.uiMessages)) {
    capUiMessageReasoning(patch.uiMessages);
  }
  const bumpTime = shouldBumpChatTime(chat, patch);
  const next: ChatSession = {
    ...chat,
    ...patch,
    createdAt: frozenCreatedAt(chat.createdAt, chat.updatedAt),
    updatedAt: bumpTime ? Date.now() : chat.updatedAt,
  };
  const agent = findAgentByChatId(store, chatId);
  const nameSource = agent
    ? resolveAgentNameSource(agent, next)
    : "default";
  // Ветки и ручные/сгенерированные имена не перетираем первым сообщением.
  if (
    !next.parentChatId &&
    Array.isArray(next.uiMessages) &&
    next.uiMessages.length &&
    nameSource !== "generated" &&
    nameSource !== "user"
  ) {
    next.title = titleFromMessages(next.uiMessages);
  }
  store.chats[chatId] = next;

  if (agent) {
    if (!agent.createdAt) {
      agent.createdAt = frozenCreatedAt(next.createdAt, agent.updatedAt);
    }
    if (bumpTime) {
      agent.updatedAt = next.updatedAt;
    }
    if (
      !next.parentChatId &&
      nameSource !== "generated" &&
      nameSource !== "user" &&
      isDefaultTitle(agent.name) &&
      isMeaningfulTitle(next.title)
    ) {
      agent.name = next.title;
      agent.nameSource = "first_message";
    }
  }
}

export function buildAgentsList(store: AgentsStoreV2): AgentListItem[] {
  return [...store.agents]
    .filter((agent) => {
      const chat = store.chats[agent.chatId];
      return Boolean(chat) && !agent.archivedAt && !chat.archivedAt;
    })
    .map((agent) => {
      const chat = store.chats[agent.chatId];
      return {
        id: agent.id,
        chatId: agent.chatId,
        name: getAgentDisplayName(agent, chat),
        model: chat?.selectedModel || "",
        preview: chat ? previewFromMessages(chat.uiMessages) : "Empty chat",
        updatedAt: agent.updatedAt,
        createdAt: frozenCreatedAt(
          chat?.createdAt,
          agent.createdAt,
          chat?.updatedAt,
          agent.updatedAt
        ),
        active: agent.id === store.activeAgentId,
        contextUsed:
          typeof chat?.contextTokens === "number" && chat.contextTokens > 0
            ? chat.contextTokens
            : 0,
        selectedModel: chat?.selectedModel || "",
        empty: !chatHasMessages(chat?.uiMessages),
        pinned: Boolean(agent.pinnedAt),
        mode: normalizeSelectedMode(chat?.selectedMode),
      };
    });
}

/** Закрепить / открепить агента. false — агента нет или он в архиве. */
export function setAgentPinnedInStore(
  store: AgentsStoreV2,
  agentId: string,
  pinned: boolean
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent || agent.archivedAt) {
    return false;
  }
  if (pinned) {
    agent.pinnedAt = Date.now();
  } else {
    delete agent.pinnedAt;
  }
  return true;
}

/**
 * Копия агента: новый агент с копией его текущего чата (ветки не копируются).
 * Ставится первым в списке. Вызывающий сначала сбрасывает живой чат в store
 * (чтобы копия получила последние сообщения), потом открывает копию.
 */
export function duplicateAgentInStore(
  store: AgentsStoreV2,
  agentId: string,
  nameSuffix: string
): { agent: AgentRecord; chat: ChatSession } | undefined {
  const source = store.agents.find((a) => a.id === agentId);
  if (!source || source.archivedAt) {
    return undefined;
  }
  const sourceChat = store.chats[source.chatId];
  if (!sourceChat || sourceChat.archivedAt) {
    return undefined;
  }
  const now = Date.now();
  const copy = JSON.parse(JSON.stringify(sourceChat)) as ChatSession;
  const chat: ChatSession = {
    ...copy,
    id: uid("chat"),
    createdAt: now,
    updatedAt: now,
  };
  delete chat.archivedAt;
  delete chat.parentChatId;
  delete chat.branchedFromUiIndex;
  delete chat.tabTitle;
  delete chat.scrollTop;
  // «Свои» правки для discard принадлежат исходному агенту.
  delete chat.lastAgentEditedPaths;
  const baseName = getAgentDisplayName(source, sourceChat);
  const agent: AgentRecord = {
    id: uid("agent"),
    name: `${baseName}${nameSuffix}`,
    nameSource: "user",
    chatId: chat.id,
    chatIds: [chat.id],
    createdAt: now,
    updatedAt: now,
  };
  store.chats[chat.id] = chat;
  store.agents.unshift(agent);
  // Активным не делаем: хост открывает копию своим openAgent, который
  // сначала сохраняет текущий живой чат в его собственный id.
  return { agent, chat };
}

function pickFallbackActive(store: AgentsStoreV2): void {
  const visible = store.agents.filter((a) => !a.archivedAt);
  for (const agent of visible) {
    const chat = store.chats[agent.chatId];
    if (chat && !chat.archivedAt) {
      store.activeAgentId = agent.id;
      store.activeChatId = agent.chatId;
      return;
    }
  }
  store.activeAgentId = visible[0]?.id || "";
  store.activeChatId = "";
}

/** Если активный агент/чат в архиве — переключает на видимый. */
export function ensureActiveVisible(store: AgentsStoreV2): void {
  const agent = store.agents.find((a) => a.id === store.activeAgentId);
  const chat = store.chats[store.activeChatId];
  const ids = agent ? getAgentChatIds(agent) : [];
  if (
    !agent ||
    agent.archivedAt ||
    !chat ||
    chat.archivedAt ||
    !ids.includes(store.activeChatId)
  ) {
    pickFallbackActive(store);
    return;
  }
  if (agent.chatId !== store.activeChatId) {
    agent.chatId = store.activeChatId;
  }
  if (!Array.isArray(agent.chatIds) || !agent.chatIds.length) {
    agent.chatIds = ids;
  }
}

/** Архивирует агента и все его чаты/ветки. */
export function archiveAgentInStore(
  store: AgentsStoreV2,
  agentId: string
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent || agent.archivedAt) {
    return false;
  }

  const now = Date.now();
  agent.archivedAt = now;
  agent.updatedAt = now;
  for (const chatId of getAgentChatIds(agent)) {
    const chat = store.chats[chatId];
    if (chat && !chat.archivedAt) {
      chat.archivedAt = now;
      chat.updatedAt = now;
    }
  }

  if (store.activeAgentId === agentId) {
    pickFallbackActive(store);
  }

  return true;
}

export interface ArchiveAgentItem {
  id: string;
  name: string;
  preview: string;
  archivedAt: number;
}

export function buildArchiveList(store: AgentsStoreV2): ArchiveAgentItem[] {
  return store.agents
    .filter((agent) => {
      const chat = store.chats[agent.chatId];
      return Boolean(chat) && (Boolean(agent.archivedAt) || Boolean(chat?.archivedAt));
    })
    .sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0))
    .map((agent) => {
      const chat = store.chats[agent.chatId];
      return {
        id: agent.id,
        name: getAgentDisplayName(agent, chat),
        preview: chat ? previewFromMessages(chat.uiMessages) : "",
        archivedAt: agent.archivedAt || chat?.archivedAt || agent.updatedAt,
      };
    });
}

/** Восстанавливает агента и все его чаты/ветки из архива. */
export function restoreAgentInStore(
  store: AgentsStoreV2,
  agentId: string
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) {
    return false;
  }
  const chatIds = getAgentChatIds(agent);
  const chats = chatIds
    .map((id) => store.chats[id])
    .filter((c): c is ChatSession => Boolean(c));
  if (!chats.length) {
    return false;
  }
  if (!agent.archivedAt && chats.every((c) => !c.archivedAt)) {
    return false;
  }
  const now = Date.now();
  agent.archivedAt = undefined;
  agent.updatedAt = now;
  for (const chat of chats) {
    chat.archivedAt = undefined;
    chat.updatedAt = now;
  }
  return true;
}

/** Безвозвратно удаляет агента и все его чаты/ветки. */
export function deleteAgentFromStore(
  store: AgentsStoreV2,
  agentId: string
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) {
    return false;
  }
  for (const chatId of getAgentChatIds(agent)) {
    delete store.chats[chatId];
  }
  store.agents = store.agents.filter((a) => a.id !== agentId);
  if (store.activeAgentId === agentId) {
    pickFallbackActive(store);
  }
  return true;
}

/** Безвозвратно удаляет всех агентов из архива. Возвращает число удалённых. */
export function deleteAllArchivedAgentsFromStore(
  store: AgentsStoreV2
): number {
  const ids = buildArchiveList(store).map((a) => a.id);
  let deleted = 0;
  for (const id of ids) {
    if (deleteAgentFromStore(store, id)) {
      deleted += 1;
    }
  }
  return deleted;
}

export function formatListTime(
  ts: number,
  lang: "en" | "ru" = "en"
): string {
  const d = new Date(ts);
  const now = new Date();
  const locale = lang === "ru" ? "ru-RU" : "en-US";
  const diffMs = Math.max(0, now.getTime() - d.getTime());
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHour = Math.floor(diffMs / 3_600_000);
  const diffDay = Math.floor(diffMs / 86_400_000);
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();

  if (diffMin < 1) {
    return lang === "ru" ? "сейчас" : "now";
  }
  if (diffMin < 60) {
    return lang === "ru" ? `${diffMin} мин` : `${diffMin}m`;
  }
  if (sameDay) {
    const hours = Math.max(1, diffHour);
    return lang === "ru" ? `${hours} ч` : `${hours}h`;
  }
  if (isYesterday) {
    return lang === "ru" ? "вчера" : "yesterday";
  }
  if (diffDay < 7) {
    return lang === "ru" ? `${diffDay} дн` : `${diffDay}d`;
  }
  return d.toLocaleDateString(locale, { day: "numeric", month: "short" });
}

export interface ChatBranchItem {
  id: string;
  label: string;
  active: boolean;
  canDelete: boolean;
  parentChatId?: string;
}

function cloneUiMessage(msg: UiMessage): UiMessage {
  const next: UiMessage = { role: msg.role, text: msg.text };
  if (msg.attachments?.length) {
    next.attachments = msg.attachments.map((a) => ({ ...a }));
  }
  if (msg.reasoning) {
    next.reasoning = msg.reasoning;
  }
  if (msg.mode) {
    next.mode = msg.mode;
  }
  if (msg.step) {
    next.step = { ...msg.step };
  }
  // Подпись под ответом и разделители по времени — тоже в ветку.
  if (typeof msg.ts === "number") {
    next.ts = msg.ts;
  }
  if (msg.model) {
    next.model = msg.model;
  }
  if (typeof msg.runDurationMs === "number") {
    next.runDurationMs = msg.runDurationMs;
  }
  if (typeof msg.runOutputTokens === "number") {
    next.runOutputTokens = msg.runOutputTokens;
  }
  return next;
}

function cloneHistoryMessage(msg: ChatMessage): ChatMessage {
  const next: ChatMessage = { ...msg };
  if (msg.attachments?.length) {
    next.attachments = msg.attachments.map((a) => ({ ...a }));
  }
  if (Array.isArray(msg.tool_calls)) {
    next.tool_calls = msg.tool_calls.map((t) => ({
      ...t,
      function: { ...t.function },
    }));
  }
  return next;
}

/** Copy image/file chips from UI user bubbles onto matching history user rows. */
export function copyUiAttachmentsOntoHistory(
  history: ChatMessage[],
  uiMessages: UiMessage[]
): ChatMessage[] {
  const uiUsers = uiMessages.filter((m) => m.role === "user");
  let u = 0;
  return history.map((msg) => {
    if (msg.role !== "user") {
      return msg;
    }
    const ui = uiUsers[u];
    u += 1;
    if (msg.attachments?.length || !ui?.attachments?.length) {
      return msg;
    }
    return {
      ...msg,
      attachments: ui.attachments.map((a) => ({ ...a })),
    };
  });
}

/** Префикс истории/UI до сообщения включительно — для новой ветки. */
export function historyPrefixForBranch(
  history: ChatMessage[],
  uiMessages: UiMessage[],
  endInclusive: number
): { history: ChatMessage[]; uiMessages: UiMessage[] } | undefined {
  if (
    !Number.isInteger(endInclusive) ||
    endInclusive < 0 ||
    endInclusive >= uiMessages.length
  ) {
    return undefined;
  }
  const target = uiMessages[endInclusive];
  if (!target || (target.role !== "user" && target.role !== "assistant")) {
    return undefined;
  }
  if (target.role === "assistant" && !String(target.text || "").trim()) {
    return undefined;
  }

  const uiSlice = uiMessages.slice(0, endInclusive + 1).map(cloneUiMessage);
  let users = 0;
  let lastPairRole: "user" | "assistant" | null = null;
  for (const m of uiSlice) {
    if (m.role === "user") {
      users += 1;
      lastPairRole = "user";
    } else if (m.role === "assistant" && String(m.text || "").trim()) {
      lastPairRole = "assistant";
    }
  }
  if (users === 0) {
    return undefined;
  }
  const histLen =
    lastPairRole === "assistant" ? users * 2 : Math.max(0, users * 2 - 1);
  return {
    history: history
      .slice(0, Math.min(histLen, history.length))
      .map(cloneHistoryMessage),
    uiMessages: uiSlice,
  };
}

const BRANCH_TAB_LABEL_MAX = 80;

function userPromptTabLabel(msg: UiMessage | undefined): string {
  if (!msg || msg.role !== "user") {
    return "";
  }
  const fromText = truncateSummary(msg.text, BRANCH_TAB_LABEL_MAX);
  if (fromText) {
    return fromText;
  }
  const attName = String(msg.attachments?.[0]?.name || "").trim();
  return attName ? truncateSummary(attName, BRANCH_TAB_LABEL_MAX) : "";
}

function firstUserMessage(messages: UiMessage[]): UiMessage | undefined {
  return messages.find(
    (m) =>
      m.role === "user" &&
      (String(m.text || "").trim() || Boolean(m.attachments?.length))
  );
}

/** Подпись вкладки: сгенерированное имя форка, иначе обрезка промпта. */
function branchTabLabel(chat: ChatSession): string {
  const generated = String(chat.tabTitle || "").trim();
  if (generated) {
    return generated;
  }
  const ui = chat.uiMessages || [];
  const branchAt = chat.branchedFromUiIndex;
  if (typeof branchAt === "number" && branchAt >= 0) {
    const afterFork = userPromptTabLabel(firstUserMessage(ui.slice(branchAt + 1)));
    if (afterFork) {
      return afterFork;
    }
    const atPoint = userPromptTabLabel(ui[branchAt]);
    if (atPoint) {
      return atPoint;
    }
  }
  return userPromptTabLabel(firstUserMessage(ui));
}

export function buildBranchesList(
  store: AgentsStoreV2,
  agentId: string
): ChatBranchItem[] {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent) {
    return [];
  }
  const ids = getAgentChatIds(agent);
  const canDelete =
    ids.filter((id) => {
      const chat = store.chats[id];
      return Boolean(chat) && !chat.archivedAt;
    }).length > 1;
  return ids
    .map((id) => {
      const chat = store.chats[id];
      if (!chat || chat.archivedAt) {
        return null;
      }
      const item: ChatBranchItem = {
        id,
        label: branchTabLabel(chat),
        active: id === store.activeChatId,
        canDelete,
      };
      if (chat.parentChatId) {
        item.parentChatId = chat.parentChatId;
      }
      return item;
    })
    .filter((b): b is ChatBranchItem => Boolean(b));
}

/**
 * Создаёт ветку от сообщения: копия префикса диалога, исходный чат не трогается.
 */
export function branchChatFromMessage(
  store: AgentsStoreV2,
  agentId: string,
  fromChatId: string,
  uiIndex: number,
  sourceHistory: ChatMessage[],
  sourceUi: UiMessage[]
): ChatSession | undefined {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent || agent.archivedAt) {
    return undefined;
  }
  const ids = getAgentChatIds(agent);
  if (!ids.includes(fromChatId)) {
    return undefined;
  }
  const source = store.chats[fromChatId];
  if (!source || source.archivedAt) {
    return undefined;
  }

  const prefix = historyPrefixForBranch(sourceHistory, sourceUi, uiIndex);
  if (!prefix || !prefix.uiMessages.length) {
    return undefined;
  }

  const now = Date.now();
  const agentName = String(agent.name || "").trim() || "Agent";
  // Next ordinal = max existing «· N» in titles (and list length), so deleting
  // ·2 then forking again yields ·4 rather than reusing ·3 / looking undeleted.
  let maxBranch = ids.length;
  for (const id of ids) {
    const title = String(store.chats[id]?.title || "");
    const m = /·\s*(\d+)\s*$/.exec(title);
    if (m) {
      maxBranch = Math.max(maxBranch, Number(m[1]) || 0);
    }
  }
  const branchIndex = maxBranch + 1;
  const chat: ChatSession = {
    id: uid("chat"),
    title: `${agentName} · ${branchIndex}`,
    selectedModel: source.selectedModel || "",
    selectedMode: normalizeSelectedMode(source.selectedMode),
    ...(source.selectedReasoningEffort
      ? { selectedReasoningEffort: source.selectedReasoningEffort }
      : {}),
    ...(source.tddMode ? { tddMode: true } : {}),
    history: copyUiAttachmentsOntoHistory(prefix.history, prefix.uiMessages),
    uiMessages: prefix.uiMessages,
    createdAt: now,
    updatedAt: now,
    parentChatId: fromChatId,
    branchedFromUiIndex: uiIndex,
    contextTokens: source.contextTokens,
  };
  if (source.lastTurnModel) {
    chat.lastTurnModel = source.lastTurnModel;
  }

  store.chats[chat.id] = chat;
  agent.chatIds = [...ids, chat.id];
  agent.chatId = chat.id;
  agent.updatedAt = now;
  store.activeAgentId = agentId;
  store.activeChatId = chat.id;
  return chat;
}

export function switchAgentBranch(
  store: AgentsStoreV2,
  agentId: string,
  chatId: string
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent || agent.archivedAt) {
    return false;
  }
  const ids = getAgentChatIds(agent);
  if (!ids.includes(chatId)) {
    return false;
  }
  const chat = store.chats[chatId];
  if (!chat || chat.archivedAt) {
    return false;
  }
  agent.chatId = chatId;
  agent.chatIds = ids;
  agent.updatedAt = Date.now();
  store.activeAgentId = agentId;
  store.activeChatId = chatId;
  return true;
}

/** Удаляет ветку. Последнюю ветку агента удалить нельзя. */
export function deleteAgentBranch(
  store: AgentsStoreV2,
  agentId: string,
  chatId: string
): boolean {
  const agent = store.agents.find((a) => a.id === agentId);
  if (!agent || agent.archivedAt) {
    return false;
  }
  const ids = getAgentChatIds(agent);
  if (!ids.includes(chatId) || ids.length < 2) {
    return false;
  }
  const chat = store.chats[chatId];
  if (!chat) {
    return false;
  }

  const remaining = ids.filter((id) => id !== chatId);
  delete store.chats[chatId];

  // Перенаправить дочерние ветки на родителя удалённой (или на первую оставшуюся).
  const fallbackParent = chat.parentChatId && remaining.includes(chat.parentChatId)
    ? chat.parentChatId
    : remaining[0];
  for (const id of remaining) {
    const child = store.chats[id];
    if (child?.parentChatId === chatId) {
      if (fallbackParent && fallbackParent !== id) {
        child.parentChatId = fallbackParent;
      } else {
        delete child.parentChatId;
        delete child.branchedFromUiIndex;
      }
    }
  }

  const nextActive =
    store.activeChatId === chatId || agent.chatId === chatId
      ? chat.parentChatId && remaining.includes(chat.parentChatId)
        ? chat.parentChatId
        : remaining[0]
      : store.activeChatId && remaining.includes(store.activeChatId)
        ? store.activeChatId
        : remaining[0];

  agent.chatIds = remaining;
  agent.chatId = nextActive;
  agent.updatedAt = Date.now();
  store.activeAgentId = agentId;
  store.activeChatId = nextActive;
  return true;
}

export type ChatSearchScope = "current" | "all";
export type ChatSearchRole = "all" | "user" | "assistant";
export type ChatSearchDate = "any" | "today" | "week" | "month";

export interface ChatSearchHit {
  agentId: string;
  agentName: string;
  chatId: string;
  messageIndex: number;
  role: "user" | "assistant";
  snippet: string;
  updatedAt: number;
}

export interface ChatSearchOptions {
  query: string;
  scope?: ChatSearchScope;
  role?: ChatSearchRole;
  date?: ChatSearchDate;
  /** Для scope=current */
  activeAgentId?: string;
  limit?: number;
}

function dateFilterSinceMs(date: ChatSearchDate, now = Date.now()): number | undefined {
  if (date === "any") {
    return undefined;
  }
  const start = new Date(now);
  if (date === "today") {
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  if (date === "week") {
    return now - 7 * 24 * 60 * 60 * 1000;
  }
  return now - 30 * 24 * 60 * 60 * 1000;
}

function makeSearchSnippet(text: string, query: string, radius = 48): string {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (!flat) {
    return "";
  }
  const lower = flat.toLowerCase();
  const q = query.toLowerCase();
  const idx = lower.indexOf(q);
  if (idx < 0) {
    return flat.length > radius * 2 ? `${flat.slice(0, radius * 2)}…` : flat;
  }
  const start = Math.max(0, idx - radius);
  const end = Math.min(flat.length, idx + q.length + radius);
  let snip = flat.slice(start, end);
  if (start > 0) {
    snip = `…${snip}`;
  }
  if (end < flat.length) {
    snip = `${snip}…`;
  }
  return snip;
}

/**
 * Поиск по тексту сообщений агентов workspace.
 * Фильтр по дате опирается на updatedAt чата (у сообщений нет своей метки времени).
 */
export function searchChatMessages(
  store: AgentsStoreV2,
  options: ChatSearchOptions
): ChatSearchHit[] {
  const query = String(options.query || "").trim();
  if (query.length < 2) {
    return [];
  }

  const scope: ChatSearchScope = options.scope === "current" ? "current" : "all";
  const roleFilter: ChatSearchRole =
    options.role === "user" || options.role === "assistant"
      ? options.role
      : "all";
  const date: ChatSearchDate =
    options.date === "today" ||
    options.date === "week" ||
    options.date === "month"
      ? options.date
      : "any";
  const sinceMs = dateFilterSinceMs(date);
  const limit = Math.max(1, Math.min(100, options.limit ?? 50));
  const qLower = query.toLowerCase();
  const hits: ChatSearchHit[] = [];

  const agents =
    scope === "current" && options.activeAgentId
      ? store.agents.filter((a) => a.id === options.activeAgentId)
      : store.agents;

  for (const agent of agents) {
    if (agent.archivedAt) {
      continue;
    }
    for (const chatId of getAgentChatIds(agent)) {
      const chat = store.chats[chatId];
      if (!chat || chat.archivedAt) {
        continue;
      }
      if (typeof sinceMs === "number" && chat.updatedAt < sinceMs) {
        continue;
      }

      const messages = Array.isArray(chat.uiMessages) ? chat.uiMessages : [];
      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        if (!msg || (msg.role !== "user" && msg.role !== "assistant")) {
          continue;
        }
        if (roleFilter !== "all" && msg.role !== roleFilter) {
          continue;
        }
        const text = String(msg.text || "");
        if (!text.toLowerCase().includes(qLower)) {
          continue;
        }
        hits.push({
          agentId: agent.id,
          agentName: agent.name || "Agent",
          chatId: chat.id,
          messageIndex: i,
          role: msg.role,
          snippet: makeSearchSnippet(text, query),
          updatedAt: frozenCreatedAt(chat.createdAt, chat.updatedAt),
        });
        if (hits.length >= limit) {
          return hits;
        }
      }
    }
  }

  return hits;
}
