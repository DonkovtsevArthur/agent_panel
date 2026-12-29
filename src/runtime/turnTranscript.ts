/**
 * Turn transcript slots — SDD-HIST-001 («непрерывность истории чата при
 * "продолжи"»), docs/sdd/history-continuity/.
 *
 * Владелец транскрипта — хост, запись — слотами (ADR-1): пара
 * `[user, assistant-слот]` пишется в `runHistory` синхронно на старте хода
 * (`commitTurnPair`), любой терминальный путь заполняет хвостовой assistant
 * (`fillTurnSlot` / `fillAbortedTurnSlot` / `finalizeTurnPair`). Слот всегда
 * парен user-сообщению — инварианта строгих пар (`slice(0, -2)`,
 * `userOrdinal * 2`, `history.length < 2`) сохраняется на всех путях.
 *
 * Здесь же — сид пересозданной Pi-сессии (ADR-3: `historyForSessionSeed`,
 * `sessionSeedMessages`, правило «хвост = текущий ход», `toPiMessage`),
 * дайджест действий из `priorUiMessages` (ADR-4) и сериализация запусков чата
 * (ADR-2: `ChatRunSerializer`, `planTurnTerminal`).
 *
 * Pure module — no `vscode`, no Pi runtime — unit-testable
 * (tests/turnHistoryContinuity.test.js, tests/piSessionSeed.test.js).
 */
import type { ChatMessage } from "../openaiTypes";
import type { UiMessage } from "../sessionStore";
import type { UiLanguage } from "../i18n";
import {
  formatAbortedAssistantText,
  harborAbortInfoFromCode,
} from "../abortReason";

// ---------------------------------------------------------------------------
// Слоты транскрипта (ADR-1)
// ---------------------------------------------------------------------------

/**
 * Пара текущего хода `[user, ""]` дописывается в историю синхронно на старте
 * хода — до первого await, вместе с user-буллом UI (FR-HST-01). Пока ход жив,
 * сообщение пользователя уже в истории; терминальный путь заполняет слот.
 * Возвращает индекс assistant-слота («по индексу пары, зафиксированному на
 * старте хода» — ADR-2).
 */
export function commitTurnPair(history: ChatMessage[], userText: string): number {
  history.push(
    { role: "user", content: userText },
    { role: "assistant", content: "" }
  );
  return history.length - 1;
}

/**
 * True, когда хвост истории — закоммиченная пара этого хода (пустой
 * assistant-слот парен user-сообщению с тем же текстом). Контракт
 * FR-HST-01: `options.history` передаётся в `runAgentTurn` с текущей парой,
 * `finalizeTurnPair` по этому признаку заполняет слот вместо дозаписи пары.
 * Child-ходы (`spawn_agent`, `history: []`) признак не несут — слоты только
 * для root-хода.
 */
export function hasCommittedTurnSlot(
  history: ChatMessage[],
  userText: string
): boolean {
  if (!Array.isArray(history) || history.length < 2) {
    return false;
  }
  const slot = history[history.length - 1];
  const user = history[history.length - 2];
  return (
    slot?.role === "assistant" &&
    !String(slot.content ?? "").trim() &&
    user?.role === "user" &&
    String(user.content ?? "") === String(userText ?? "")
  );
}

/**
 * Заполняет assistant-слот хода текстом (дельта-запись по индексу). Если слот
 * на индексе не найден (store разошёлся — таймаут-фолбэк сериализации),
 * пара дописывается в конец; уже записанная пара не дублируется. Возвращает
 * индекс фактически записанного слота.
 */
export function fillTurnSlot(
  history: ChatMessage[],
  slotIndex: number,
  text: string,
  options: { userText?: string; reasoning?: string } = {}
): number {
  const reasoningPatch = options.reasoning
    ? { reasoning_content: options.reasoning }
    : {};
  const slot = history[slotIndex];
  if (slot && slot.role === "assistant") {
    history[slotIndex] = { ...slot, content: text, ...reasoningPatch };
    return slotIndex;
  }
  // Слот уехал (store перезаписан другим раннером): сверяем хвост — своя пара
  // могла быть дозаписана предыдущим фолбэком.
  const last = history[history.length - 1];
  const prev = history[history.length - 2];
  if (
    last?.role === "assistant" &&
    prev?.role === "user" &&
    (options.userText === undefined ||
      String(prev.content ?? "") === String(options.userText))
  ) {
    history[history.length - 1] = { ...last, content: text, ...reasoningPatch };
    return history.length - 1;
  }
  history.push(
    { role: "user", content: options.userText ?? "" },
    { role: "assistant", content: text, ...reasoningPatch }
  );
  return history.length - 1;
}

/**
 * Финализация обмена (контракт `runAgentTurn`, ADR-1): хвостовой
 * assistant-слот заполняется ответом, пара НЕ дописывается. Если слота нет
 * (child-ход `spawn_agent` с `history: []`, старый вызывающий) — работает
 * прежнее поведение: пара `[user, assistant]` дописывается в конец.
 * Возврат — всегда полная история.
 */
export function finalizeTurnPair(
  history: ChatMessage[],
  userText: string,
  assistantText: string,
  reasoning?: string
): ChatMessage[] {
  const reasoningPatch = reasoning ? { reasoning_content: reasoning } : {};
  if (hasCommittedTurnSlot(history, userText)) {
    const next = history.slice();
    next[next.length - 1] = {
      ...next[next.length - 1],
      content: assistantText,
      ...reasoningPatch,
    };
    return next;
  }
  return [
    ...history,
    { role: "user", content: userText },
    { role: "assistant", content: assistantText, ...reasoningPatch },
  ];
}

// ---------------------------------------------------------------------------
// Сид пересозданной сессии (ADR-3)
// ---------------------------------------------------------------------------

/** Harbor history → Pi messages; minimal shapes, seeded best-effort. */
export function toPiMessage(
  message: ChatMessage,
  providerId: string,
  apiId: string
): unknown | undefined {
  const text =
    typeof message.content === "string"
      ? message.content
      : Array.isArray(message.content)
        ? message.content
            .map((part) =>
              part && (part as any).type === "text"
                ? String((part as any).text || "")
                : ""
            )
            .join("")
        : "";
  if (!text.trim()) return undefined;
  if (message.role === "user") {
    return { role: "user", content: text, timestamp: Date.now() };
  }
  if (message.role === "assistant") {
    return {
      role: "assistant",
      content: [{ type: "text", text }],
      api: "openai-completions",
      provider: providerId,
      model: apiId,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp: Date.now(),
    };
  }
  return undefined;
}

/** Лимит сида (NFR-06, решение №1): последние N пар истории. */
export const SEED_MAX_PAIRS = 20;

/** Пометка усечённой истории сида (решение №1). */
export const SEED_TRUNCATED_MARKER = "…ранее";

/**
 * История для сида пересозданной сессии (FR-HST-04/08): без хвостовой
 * текущей пары хода («хвост = текущий ход» — её несёт `session.prompt`,
 * дублировать нельзя). Пустые assistant-слоты отсекает `toPiMessage`
 * («пустой текст = пропустить»). Рост токенов ограничен (NFR-06): старые
 * пары отсекаются до {@link SEED_MAX_PAIRS} с пометкой
 * {@link SEED_TRUNCATED_MARKER}.
 */
export function historyForSessionSeed(history: ChatMessage[]): ChatMessage[] {
  const messages = Array.isArray(history) ? history : [];
  let end = messages.length;
  if (end >= 2) {
    const slot = messages[end - 1];
    const user = messages[end - 2];
    if (
      slot?.role === "assistant" &&
      !String(slot.content ?? "").trim() &&
      user?.role === "user"
    ) {
      end -= 2;
    }
  }
  const kept = messages.slice(0, end);
  const maxMessages = SEED_MAX_PAIRS * 2;
  if (kept.length <= maxMessages) {
    return kept;
  }
  return [
    { role: "user", content: SEED_TRUNCATED_MARKER },
    ...kept.slice(kept.length - maxMessages),
  ];
}

/**
 * Собранный сид Pi-сессии: текстовые user/assistant-сообщения прошлых обменов
 * (best-effort: tool-вызовы, результаты и вложения не переносятся).
 */
export function sessionSeedMessages(
  history: ChatMessage[],
  providerId: string,
  apiId: string
): unknown[] {
  const out: unknown[] = [];
  for (const message of historyForSessionSeed(history)) {
    const piMessage = toPiMessage(message, providerId, apiId);
    if (piMessage) {
      out.push(piMessage);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Терминальные пути (ADR-2, FR-HST-02/03/06)
// ---------------------------------------------------------------------------

export type TurnOutcome = "success" | "abort" | "error";

export interface TurnTerminalPlan {
  /**
   * Слот хода к концу пути заполнен: success — это делает
   * `finalizeAssistantAnswer`, abort/error — хост (`fillAbortedTurnSlot` /
   * `fillTurnSlot`), потому что на этих путях финал рантайма не выполнялся.
   */
  fillSlot: boolean;
  /**
   * `delta` — superseded-ход пишет только свой слот (дельтой по индексу пары),
   * `wholesale` — обычный персист снапшота хода, как раньше.
   */
  persist: "wholesale" | "delta";
  /**
   * `silent` — superseded-ход не постит в webview (зона race guard нового
   * раннера: никаких assistantDone / runFinished / idle / splice шагов).
   */
  ui: "normal" | "silent";
}

/**
 * План терминального пути хода (Д-3): единая семантика success / abort /
 * error / superseded для обоих хостов (FR-HST-06) — VS Code раньше молча
 * `return`-ил без записи транскрипта, WebStorm пытался finalize, но сам
 * выходил при живом новом раннере.
 */
export function planTurnTerminal(input: {
  outcome: TurnOutcome;
  /** Этот запуск всё ещё владеет чатом (не superseded и не снят). */
  owned: boolean;
  /** В чате уже зарегистрирован более новый запуск. */
  hasNewRun: boolean;
}): TurnTerminalPlan {
  const superseded = input.hasNewRun && !input.owned;
  if (superseded) {
    return { fillSlot: true, persist: "delta", ui: "silent" };
  }
  return { fillSlot: true, persist: "wholesale", ui: "normal" };
}

/** Abort-notice уже в конце слота — повторная финализация ничего не пишет. */
const ABORT_NOTICE_TAIL = /\((?:остановлено|stopped)(?:: [^)]*)?\)\s*$/i;

/**
 * Финализация слота прерванного хода (Stop / new-run / regenerate …):
 * частичный ответ прерванного хода не выбрасывается (US-1 — best-effort
 * «ответ/уведомление»), под ним — существующий abort-notice
 * (`formatAbortedAssistantText`, тот же текст, что видит пользователь).
 * Идемпотентно: notice у хвоста слота не дублируется.
 */
export function fillAbortedTurnSlot(
  history: ChatMessage[],
  slotIndex: number,
  options: { userText?: string; lang: UiLanguage; code: string }
): number {
  const current = String(history[slotIndex]?.content ?? "").trim();
  const notice = formatAbortedAssistantText(
    options.lang,
    harborAbortInfoFromCode(options.code || "unknown")
  );
  const text = !current
    ? notice
    : ABORT_NOTICE_TAIL.test(current)
      ? current
      : `${current}\n\n${notice}`;
  return fillTurnSlot(history, slotIndex, text, { userText: options.userText });
}

/**
 * Bound ожидания терминального персиста предыдущего хода (NFR-05, ~2 с):
 * по таймауту новый запуск идёт дальше со старым поведением + диагностикой.
 */
export const CHAT_TURN_DRAIN_WAIT_MS = 2000;

export interface ChatRunTicket {
  /**
   * Дождаться терминального персиста предыдущего запуска этого чата
   * (FR-HST-03). Ожидание ограничено `timeoutMs` (по умолчанию
   * {@link CHAT_TURN_DRAIN_WAIT_MS}); `timedOut` — сигнал диагностике.
   */
  awaitPrevious(timeoutMs?: number): Promise<{ waitedMs: number; timedOut: boolean }>;
  /**
   * Запуск дозаписал свой транскрипт (вызывается в `finally` после
   * терминального персиста). Идемпотентно.
   */
  settle(): void;
}

/**
 * Сериализация запусков одного чата (ADR-2): каждый запуск резолвит
 * `settled` в своём `finally` ПОСЛЕ финализации транскрипта, следующий
 * запуск дожидается его (bounded) и только затем снапшотит историю — гонка
 * «продолжи» устранена сериализацией, а не персистом.
 */
export class ChatRunSerializer {
  private readonly tail = new Map<
    string,
    { promise: Promise<void>; resolve: () => void }
  >();

  begin(chatId: string): ChatRunTicket {
    const previous = this.tail.get(chatId);
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    this.tail.set(chatId, { promise, resolve });
    let settled = false;
    return {
      awaitPrevious: async (timeoutMs = CHAT_TURN_DRAIN_WAIT_MS) => {
        const startedAt = Date.now();
        if (!previous) {
          return { waitedMs: 0, timedOut: false };
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<"timeout">((r) => {
          timer = setTimeout(() => r("timeout"), Math.max(0, timeoutMs));
        });
        const outcome = await Promise.race([
          previous.promise.then(() => "settled" as const),
          timeout,
        ]);
        if (timer) {
          clearTimeout(timer);
        }
        return {
          waitedMs: Date.now() - startedAt,
          timedOut: outcome === "timeout",
        };
      },
      settle: () => {
        if (settled) {
          return;
        }
        settled = true;
        resolve();
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Дайджест действий из priorUiMessages (ADR-4, FR-HST-05)
// ---------------------------------------------------------------------------

export interface ActionsDigestOptions {
  lang?: UiLanguage;
  /** Сколько последних шагов сохранить (по умолчанию {@link DIGEST_MAX_STEPS}). */
  maxSteps?: number;
  /** Потолок размера текста (по умолчанию {@link DIGEST_MAX_CHARS}). */
  maxChars?: number;
}

export const DIGEST_MAX_STEPS = 20;
export const DIGEST_MAX_CHARS = 2000;

/** Путь → имя файла: полные пути не растят токены сида (ADR-4). */
function shortenPaths(text: string): string {
  return text
    .replace(/(?:[A-Za-z]:)?(?:\/[\w.@+-]+)+\/([\w.@+-]+)/g, "$1")
    .replace(/(?:\\[\w.@ -]+)+\\([\w.@+-]+)/g, "$1");
}

function compactWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Компактный дайджест действий прошлых ходов (реализация задокументированного
 * контракта `priorUiMessages`, `agentLoop.ts`): tool-карточки прошлых ходов
 * сворачиваются в стабильный текст «команды/правки/чтения, изменённые пути» —
 * «продолжи» после tool-тяжёлого хода помнит действия и после пересоздания
 * сессии. Текст стабилен (без таймстемпов, порядок карточек сохраняется) —
 * не сдвигает отпечаток сессии и prompt-cache. Пусто, когда карточек нет.
 */
export function buildActionsDigest(
  priorUiMessages: readonly UiMessage[] | undefined,
  options: ActionsDigestOptions = {}
): string {
  const steps = (Array.isArray(priorUiMessages) ? priorUiMessages : []).filter(
    (m) => m?.role === "tool" && m.step?.kind === "tool" && m.step.name
  );
  if (!steps.length) {
    return "";
  }
  const lang: UiLanguage = options.lang === "en" ? "en" : "ru";
  const maxSteps = Math.max(1, options.maxSteps ?? DIGEST_MAX_STEPS);
  const maxChars = Math.max(200, options.maxChars ?? DIGEST_MAX_CHARS);
  const kept = steps.slice(Math.max(0, steps.length - maxSteps));
  const lines = kept.map((m) => {
    const step = m.step as NonNullable<UiMessage["step"]>;
    const status =
      step.status === "error"
        ? lang === "ru"
          ? " (ошибка)"
          : " (error)"
        : "";
    const args = compactWhitespace(shortenPaths(String(step.argsPreview || "")))
      .slice(0, 160);
    return `• ${step.name}${args ? `: ${args}` : ""}${status}`;
  });
  const header =
    lang === "ru"
      ? "Действия прошлых ходов (восстановлено после пересоздания сессии):"
      : "Actions from earlier turns (restored after session recreation):";
  // Потолок размера: влезают последние шаги (новые важнее старых).
  const selected: string[] = [];
  let budget = maxChars - header.length;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (selected.length && line.length + 1 > budget) {
      break;
    }
    selected.unshift(line);
    budget -= line.length + 1;
    if (budget <= 0) {
      break;
    }
  }
  return [header, ...selected].join("\n");
}
