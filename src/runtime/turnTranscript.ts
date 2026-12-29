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

/**
 * История для сида пересозданной сессии (FR-HST-04/08): без хвостовой
 * текущей пары хода («хвост = текущий ход» — её несёт `session.prompt`,
 * дублировать нельзя). Пустые assistant-слоты отсекает `toPiMessage`
 * («пустой текст = пропустить» — поведение не менялось).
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
  return messages.slice(0, end);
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
