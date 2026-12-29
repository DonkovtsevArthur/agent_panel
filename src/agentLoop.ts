import {
  MessageAttachment,
} from "./attachments";
import { FileEditStat } from "./diffStats";
import type { AgentLineEdits } from "./agentPendingDiff";
import {
  ChatMessage,
} from "./openaiTypes";
import {
  PiRuntimeUnavailableError,
  PI_REPAIR_HINT,
  piRuntimeStatus,
  runPiAgentTurn,
} from "./runtime/piTurnRunner";
import type * as vscode from "vscode";
import type { AgentStepEvent } from "./agentSteps";
import type { UiMessage } from "./sessionStore";
import type { ContextBreakdown } from "./contextBreakdown";
import { withTurnWorkspaceRoots } from "./workspaceRoot";

/**
 * Busy-line phase for Harbor hosts — legacy phases for host busy-line
 * mapping (`modePhaseStatusLabel`) and older UI branches.
 */
export type AgentPhase =
  | "thinking"
  | "reading"
  | "listing"
  | "running"
  | "editing"
  | "verifying"
  | "done";

export type {
  AgentStepEvent,
  AgentStepKind,
  AgentToolStepStatus,
} from "./agentSteps";

export interface ContextUsageInfo {
  /** Занято токенов в окне (prompt + completion последнего запроса). */
  used: number;
  /** Полный размер запроса последнего вызова — вместе с кешированными токенами. */
  promptTokens: number;
  completionTokens: number;
  /** Токены кешированного префикса, прочитанные за этот вызов (Anthropic cache_read / OpenAI cached_tokens). */
  cacheReadTokens?: number;
  /** Токены, записанные в кеш промпта за этот вызов (Anthropic cache_creation). */
  cacheWriteTokens?: number;
  /** Суммарные входные токены за все итерации сессии (для биллинга). */
  totalInputTokens?: number;
  /** Суммарные выходные токены за все итерации сессии (для биллинга). */
  totalOutputTokens?: number;
  /** Суммарные чтения кеша за все итерации сессии. */
  totalCacheReadTokens?: number;
  /** Суммарные записи кеша за все итерации сессии. */
  totalCacheWriteTokens?: number;
  /** Разбивка окна по категориям для попапа «Контекст» (запрос корневого агента). */
  breakdown?: ContextBreakdown;
}

export interface AgentRunCallbacks {
  onPhase: (phase: AgentPhase, detail?: string) => void;
  onTool: (text: string) => void;
  /** Структурированный шаг хода (размышление / текст / жизненный цикл инструмента / компактификация / повтор). */
  onStep?: (event: AgentStepEvent) => void;
  onFileEdit: (edit: FileEditStat) => void;
  /** Поток текста ассистента (SSE). */
  onAssistantDelta?: (text: string) => void;
  /** Сбросить незавершённый stream-бабл (tools / nudge). */
  onAssistantStreamClear?: () => void;
  onAssistant: (
    text: string,
    meta?: { reasoning?: string }
  ) => void;
  /** Накопительный текст размышления модели (thinking / reasoning_content). */
  onReasoning?: (text: string) => void;
  /** Может быть async (SCM check) — ждём, иначе review теряется в finally. */
  /** `lineEdits` — строки, которые агент сам изменил за ход («+N» в списке агентов). */
  onReview: (
    edits: FileEditStat[],
    lineEdits?: AgentLineEdits
  ) => void | Promise<void>;
  onUsage?: (usage: ContextUsageInfo) => void;
  /** Пользователь вставил URL Figma, но MCP не подключён. */
  onFigmaNeedsConnect?: () => void;
  /** Активная модель дополнения изменилась (напр. helper 5xx → выбранная). */
  onActiveModel?: (modelId: string) => void;
  /**
   * Turn timing milestones from the agent runtime (e.g. time-to-first-token).
   * Fired once when the first streamed content arrives; host may stamp it
   * onto the runDuration message / persisted assistant message.
   */
  onTiming?: (info: { ttftMs: number }) => void;
}

/**
 * Все модели: Pi — единственное ядро (`src/runtime/piTurnRunner.ts`).
 * Колбэки Harbor UI без изменений.
 */
export async function runAgentTurn(options: {
  model: string;
  /**
   * История чата **с текущей парой хода** `[user, assistant-слот]`
   * (SDD-HIST-001, FR-HST-01): хост коммитит пару синхронно на старте хода,
   * финал заполняет хвостовой assistant-слот (`finalizeAssistantAnswer`,
   * `src/runtime/piServiceRounds.ts`), слот финализируется на любом
   * терминальном пути (ответ / abort-notice / текст ошибки). Child-ходы
   * `spawn_agent` слотами не владеют (`history: []`) — для них действует
   * прежний контракт: пара дописывается в конец.
   */
  history: ChatMessage[];
  userText: string;
  attachments?: MessageAttachment[];
  storageUri?: vscode.Uri;
  signal?: AbortSignal;
  agentMode?: string;
  /** Уровень интеллекта Harbor UI → runtime reasoning effort. */
  reasoningEffort?: string;
  /** Composer TDD toggle: inject red-green-refactor rules into the system prompt. */
  tddMode?: boolean;
  callbacks: AgentRunCallbacks;
  /** Пути из предыдущего хода правок агента — отбрасываем «свои». */
  lastAgentEditedPaths?: string[];
  chatId?: string;
  resetSession?: boolean;
  /** Сохранённые UI-шаги (карточки инструментов) — используются для запуска новой сессии
   *  с компактным дайджестом действий инструментов (`buildActionsDigest`,
   *  `src/runtime/turnTranscript.ts`), когда живая сессия не может быть переиспользована
   *  (вытеснена по простаиванию / перезагружена / изменился fingerprint). */
  priorUiMessages?: UiMessage[];
  /** Worktree path for a worktree-bound chat (SDD-WT-001). */
  workspaceRoot?: string;
}): Promise<ChatMessage[]> {
  // Hard cut: Pi is the only agent core — a missing/broken chunk is a visible
  // error with rebuild instructions, never a silent fallback to another runtime.
  const status = piRuntimeStatus();
  if (!status.available) {
    throw new PiUnavailableError(
      `Ядро Pi недоступно: ${status.reason || "чанк не найден"}. ${PI_REPAIR_HINT}`
    );
  }
  try {
    if (options.workspaceRoot) {
      // Worktree chat: host helpers called during the turn (checkpoints, rules,
      // memory, turn-file stats) resolve the worktree as repo root and the
      // main workspace folder for shared Harbor data.
      return await withTurnWorkspaceRoots(
        { repoRoot: options.workspaceRoot },
        () => runPiAgentTurn(options)
      );
    }
    return await runPiAgentTurn(options);
  } catch (error) {
    if (!(error instanceof PiRuntimeUnavailableError)) {
      throw error;
    }
    throw new PiUnavailableError(
      error.message.includes("npm run compile")
        ? error.message
        : `${error.message} ${PI_REPAIR_HINT}`,
      { cause: error }
    );
  }
}

/**
 * The Pi core cannot run this turn (chunk missing / failed to import).
 * There is no fallback runtime — the message carries the diagnostics and the
 * rebuild hint so the failure is actionable.
 */
export class PiUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PiUnavailableError";
  }
}
