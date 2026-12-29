/**
 * Guarded service rounds for the Pi turn runner.
 *
 * Service rounds run AFTER the answer has already streamed to the user:
 * the tool-continue nudges, the reflection self-check round and its single
 * corrective round. A failure inside one of them (network, abort, internal Pi
 * error) must never turn an already finished answer into a failed turn —
 * the exception is reported as an error step card and the turn finalizes with
 * the text accumulated so far (fail-open, the same contract
 * `parseReflectionVerdict` follows for a broken critique).
 *
 * Pure module — no `vscode`, no Pi runtime — so the guards are unit-testable
 * (tests/piTurnServiceRounds.test.js).
 */
import {
  buildReflectionPrompt,
  looksLikeReflectionVerdict,
  parseReflectionVerdict,
  reflectionNudge,
  type ReflectionInput,
  type ReflectionLang,
  type ReflectionVerdict,
} from "../../packages/harbor-core/dist/reflection";
import type { ChatMessage } from "../openaiTypes";
import { finalizeTurnPair } from "./turnTranscript";

export interface SafeServiceRoundOptions {
  /** Called exactly once when the round throws; the error never propagates. */
  onCatch?: (error: unknown) => void;
  /** Text kept when the round throws — the pre-round answer. */
  fallbackText?: string;
}

export interface SafeServiceRoundOutcome {
  /** `false` = the service round failed; the turn still finalizes normally. */
  ok: boolean;
  /** Produced text on success, `fallbackText` on failure. */
  text: string;
  error?: unknown;
}

/**
 * Run one service round without ever letting its failure escape. The caller
 * keeps its pre-round text and finishes the turn — the round is auxiliary by
 * definition (nudge / self-check / fix), so its exception carries no signal
 * the user needs beyond the error card `onCatch` renders.
 */
export async function safeServiceRound(
  run: () => Promise<string | void> | string | void,
  options: SafeServiceRoundOptions = {}
): Promise<SafeServiceRoundOutcome> {
  try {
    const produced = await run();
    return { ok: true, text: typeof produced === "string" ? produced : "" };
  } catch (error) {
    try {
      options.onCatch?.(error);
    } catch {
      /* the error reporter must not fail the turn either */
    }
    return { ok: false, text: options.fallbackText || "", error };
  }
}

/** Short human-readable error for a step card preview. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "");
}

export interface ReflectionStepEvent {
  stepId: string;
  kind: "reflection";
  status: "running" | "done" | "error";
  text: string;
  resultPreview?: string;
}

export interface GuardedReflectionOptions {
  /** Stable id of the reflection card (emitted on every state change). */
  stepId: string;
  lang: ReflectionLang;
  input: ReflectionInput;
  /**
   * One PRIVATE model round on the live session (its stream never reaches the
   * chat bubble). Throws on failure — the guard turns that into a fail-open
   * result instead of a failed turn.
   */
  runRound: (prompt: string) => Promise<string | void> | string | void;
  /** Answer text that round produced (`finalText || lastAssistantText`). */
  currentRoundText: () => string;
  /** The turn's answer blocks; a corrective fix replaces the last one. */
  roundTexts: string[];
  onStep: (event: ReflectionStepEvent) => void;
  /** Durable project facts the check surfaced (best-effort side effect). */
  onLearning?: (learning: string) => void;
}

export type GuardedReflectionOutcome =
  /** Verdict found no defects — the answer stands as-is. */
  | "checked"
  /** Corrective round ran and its text replaced the answer block. */
  | "fixed"
  /** The self-check round threw — fail-open verdict «ok», no fix round. */
  | "critique-failed"
  /** The corrective round threw — the original answer is kept. */
  | "fix-failed";

/**
 * The reflection flow of the turn runner (packages/harbor-core reflection
 * policy) wrapped in the service-round guard: every round failure degrades to
 * the already finished answer instead of an exception.
 */
export async function runGuardedReflection(
  options: GuardedReflectionOptions
): Promise<{ outcome: GuardedReflectionOutcome; verdict?: ReflectionVerdict }> {
  const { lang, stepId } = options;
  options.onStep({
    stepId,
    kind: "reflection",
    status: "running",
    text:
      lang === "ru"
        ? "Самопроверка результата…"
        : "Self-checking the result…",
  });
  const critique = await safeServiceRound(
    () => options.runRound(buildReflectionPrompt(options.input, lang)),
    {
      onCatch: (error) =>
        options.onStep({
          stepId,
          kind: "reflection",
          status: "error",
          text:
            lang === "ru"
              ? "Самопроверка не удалась — ответ сохранён без изменений"
              : "Self-check failed — keeping the answer as is",
          resultPreview: describeError(error),
        }),
    }
  );
  // Fail-open: an exception inside the check round is treated exactly like an
  // unparseable critique — verdict «ok», no corrective round, no failed turn.
  if (!critique.ok) return { outcome: "critique-failed" };

  const verdict = parseReflectionVerdict(options.currentRoundText());
  // Durable project facts the check surfaced (pitfalls / commands /
  // conventions) → project memory. Best-effort: memory must never fail a turn.
  for (const learning of verdict.learnings) {
    try {
      options.onLearning?.(learning);
    } catch {
      /* ignore — memory is a side effect, not part of the answer */
    }
  }
  options.onStep({
    stepId,
    kind: "reflection",
    status: verdict.ok ? "done" : "error",
    text: verdict.ok
      ? lang === "ru"
        ? "Самопроверка: ответ закрывает запрос"
        : "Self-check: the answer covers the request"
      : lang === "ru"
        ? `Самопроверка: нашла проблем — ${verdict.issues.length || 1}, исправляю`
        : `Self-check: ${verdict.issues.length || 1} problem(s) found, fixing`,
    resultPreview: verdict.issues.join(" · "),
  });
  if (verdict.ok) return { outcome: "checked", verdict };

  const fix = await safeServiceRound(
    () => options.runRound(reflectionNudge(verdict, lang)),
    {
      onCatch: (error) =>
        options.onStep({
          stepId,
          kind: "reflection",
          status: "error",
          text:
            lang === "ru"
              ? "Исправление не удалось — оставляю исходный ответ"
              : "The fix round failed — keeping the original answer",
          resultPreview: describeError(error),
        }),
    }
  );
  if (!fix.ok) return { outcome: "fix-failed", verdict };

  const fixedRaw = String(options.currentRoundText() || "").trim();
  // Leak guard: a weak model sometimes answers the nudge by repeating the
  // verdict JSON instead of the fixed answer — that must never replace the
  // real answer in the chat/history.
  const fixed = looksLikeReflectionVerdict(fixedRaw) ? "" : fixedRaw;
  // The nudge asks for the full corrected answer, so it replaces the
  // pre-reflection text instead of being appended next to the defect.
  if (fixed && options.roundTexts.length) {
    options.roundTexts[options.roundTexts.length - 1] = fixed;
  }
  return { outcome: "fixed", verdict };
}

export interface AnswerFinalizeInput {
  /** Answer blocks of the turn (continued rounds stay separate blocks). */
  roundTexts: ReadonlyArray<string>;
  reasoning?: string;
  /**
   * Host history INCLUDING the current turn's committed pair
   * `[user, assistant-slot]` (FR-HST-01, SDD-HIST-001). The finale FILLS the
   * trailing assistant slot; it never appends the pair again. Without a
   * committed slot (child `spawn_agent` turns carry `history: []`) the legacy
   * behavior stands: the pair is appended at the end.
   */
  history: ChatMessage[];
  userText: string;
  /** The authoritative finale — called exactly once per turn. */
  onAssistant: (text: string, meta?: { reasoning?: string }) => void;
}

/**
 * The turn's finale: every continued round becomes a text block of the final
 * answer, so the bubble and the history keep the preamble plus what the nudges
 * produced. Runs after the guarded service rounds — a service-round failure
 * reaches this point with the pre-round text, which is why the finished answer
 * is never lost. The return is the full history with the turn's assistant slot
 * filled (SDD-HIST-001 ADR-1).
 */
export function finalizeAssistantAnswer(
  input: AnswerFinalizeInput
): ChatMessage[] {
  const assistantText = input.roundTexts.filter(Boolean).join("\n\n");
  input.onAssistant(
    assistantText,
    input.reasoning ? { reasoning: input.reasoning } : undefined
  );
  return finalizeTurnPair(
    input.history,
    input.userText,
    assistantText,
    input.reasoning
  );
}
