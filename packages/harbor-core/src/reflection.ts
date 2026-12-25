/**
 * Explicit reflection: a bounded self-check the agent runs on its own result
 * before the turn is called finished.
 *
 * Pure policy + prompt + verdict parsing — no `vscode`, no Pi, no host APIs —
 * so every IDE shell (VS Code / JetBrains sidecar) shares one implementation
 * and tests can drive it directly.
 *
 * Flow the host runs (see `src/runtime/piTurnRunner.ts`):
 *   1. `shouldReflect()`      — was this a turn worth checking at all?
 *   2. `buildReflectionPrompt()` → one extra model round with the same session.
 *   3. `parseReflectionVerdict()` — strict-JSON verdict, fail-open on garbage.
 *   4. `reflectionNudge()`    — one (and only one) corrective round when the
 *      verdict found real problems; its text becomes the user-visible answer.
 *
 * Cost guard: reflection never runs on read-only turns, trivial turns, aborted
 * turns, or turns that touched nothing — a Q&A answer costs exactly one round
 * trip as before.
 */

export type ReflectionLang = "ru" | "en";

export interface ReflectionInput {
  /** The user request of the turn. */
  userText: string;
  /** The answer the agent is about to show. */
  assistantText: string;
  /** Files this turn wrote/replaced (turn-scoped). */
  editedPaths?: readonly string[];
  /** Tool calls made during the turn. */
  toolCallCount?: number;
  /** Harbor mode id: reflection is an Agent-mode feature. */
  mode?: string;
  /** Plan / Ask turns are read-only: never reflect. */
  readonly?: boolean;
  /** Aborted or failed turns are not "finished results" to review. */
  aborted?: boolean;
  /** Hard stop for the caller: at most this many reflection rounds per turn. */
  roundsUsed?: number;
}

export interface ReflectionVerdict {
  /** `true` = the answer is fine as-is; `false` = fix before showing it. */
  ok: boolean;
  /** Concrete defects, max {@link VERDICT_MAX_ISSUES}, each short. */
  issues: string[];
  /** What to do about the issues (one line). */
  nextStep: string;
  /** Durable project facts worth remembering (pitfalls, commands, conventions). */
  learnings: string[];
}

/** At most this many reflection rounds per turn (1 check + 1 corrective fix). */
export const REFLECTION_MAX_ROUNDS = 1;
/** Reflect only when the turn actually did something (edits or real work). */
export const REFLECTION_MIN_TOOL_CALLS = 2;
export const VERDICT_MAX_ISSUES = 3;
export const VERDICT_MAX_LEARNINGS = 2;
export const VERDICT_MAX_CHARS = 240;

/**
 * Should this turn get a reflection pass?
 *
 * Deliberately narrow: Agent mode, not read-only, not aborted, and the turn
 * changed something (`editedPaths`) or made at least
 * {@link REFLECTION_MIN_TOOL_CALLS} tool calls. A greeting, a question, a
 * one-file read or an aborted run never pays for an extra round trip.
 */
export function shouldReflect(input: ReflectionInput): boolean {
  if (!input || input.aborted || input.readonly) return false;
  if ((input.roundsUsed ?? 0) >= REFLECTION_MAX_ROUNDS) return false;
  const mode = String(input.mode || "").trim().toLowerCase();
  if (mode && mode !== "agent") return false;
  // An empty answer is a failed turn (the tool-continue nudge owns that), not
  // a finished result to review: checking it would only produce a critique
  // with nothing to replace.
  if (!String(input.assistantText ?? "").trim()) return false;
  const edits = Array.isArray(input.editedPaths) ? input.editedPaths.length : 0;
  const calls = Number(input.toolCallCount) || 0;
  return edits > 0 || calls >= REFLECTION_MIN_TOOL_CALLS;
}

function clip(text: unknown, max: number): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Self-check prompt for the same live session. The reply must be a single JSON
 * object — {@link parseReflectionVerdict} only reads that object, so the
 * critique never leaks into the user-visible answer.
 */
export function buildReflectionPrompt(
  input: ReflectionInput,
  lang: ReflectionLang = "en"
): string {
  const request = clip(input.userText, 2_000) || "(no request text)";
  const answer = clip(input.assistantText, 4_000) || "(empty answer)";
  const edits = (input.editedPaths || []).slice(0, 20).map((p) => String(p));
  const calls = Number(input.toolCallCount) || 0;
  const fileList = edits.length
    ? edits.map((p) => `- ${p}`).join("\n")
    : lang === "ru"
      ? "(изменений файлов не было)"
      : "(no files changed)";

  if (lang === "ru") {
    return [
      "Самопроверка результата перед завершением хода. Это служебный шаг: пользователь твой текст разбора не увидит.",
      "",
      "Запрос пользователя:",
      request,
      "",
      "Твой готовый ответ:",
      answer,
      "",
      `Файлы, изменённые в этом ходе (${edits.length}):`,
      fileList,
      "",
      `Вызовов инструментов: ${calls}.`,
      "",
      "Проверь:",
      "1. Ответ полностью закрывает запрос пользователя — без обещаний «я сделаю» вместо сделанного.",
      "2. Каждое утверждение о коде/поведении подтверждено результатом инструмента, а не догадкой.",
      "3. Изменения не ломают соседний код: нет зависших заглушек, мёртвых импортов, несоответствий типов, пропущенных мест, которые просил пользователь.",
      "4. В ответе нет незакрытых вопросов, TODO и «дальше сами» там, где задача была закончена.",
      "",
      "Ответь СТРОГО одним объектом JSON без пояснений и без Markdown-обёртки:",
      '{"ok": true|false, "issues": ["короткий дефект, максимум 3"], "nextStep": "что исправить, одна строка", "learnings": ["до 2 устойчивых фактов о проекте: команда сборки/тестов, соглашение, ловушка"]}',
      'Правила: ok=false только если реально что-то не сделано или сломано; issues пустой при ok=true; learnings — только то, что пригодится в других задачах (без имён файлов этой задачи и без секретов).',
    ].join("\n");
  }

  return [
    "Self-check the result before the turn is finished. This is a private step: the user will not see your critique text.",
    "",
    "User request:",
    request,
    "",
    "Your ready answer:",
    answer,
    "",
    `Files changed in this turn (${edits.length}):`,
    fileList,
    "",
    `Tool calls: ${calls}.`,
    "",
    "Check:",
    "1. The answer fully covers the user's request — no promised-but-not-done work.",
    "2. Every claim about code/behaviour is backed by a tool result, not by assumption.",
    "3. The edits do not break neighbouring code: no leftover stubs, dead imports, type mismatches, or spots the user asked for that were skipped.",
    "4. The answer leaves no open questions, TODOs or " +
      '"do the rest yourself" where the task was meant to be finished.',
    "",
    "Reply with STRICTLY one JSON object, no prose, no Markdown wrapper:",
    '{"ok": true|false, "issues": ["short defect, max 3"], "nextStep": "what to fix, one line", "learnings": ["up to 2 durable project facts: build/test command, convention, pitfall"]}',
    "Rules: ok=false only when something is genuinely missing or broken; issues empty when ok=true; learnings only what helps in other tasks (no task-local file names, no secrets).",
  ].join("\n");
}

function clipList(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const s = clip(item, VERDICT_MAX_CHARS);
    if (s) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function coerceBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (["false", "no", "нет", "0"].includes(v)) return false;
    if (["true", "yes", "да", "1"].includes(v)) return true;
  }
  return Boolean(value);
}

/** Pull the first JSON object out of a model reply (fenced or inline). */
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/**
 * Parse the reflection round's reply into a verdict.
 *
 * Fail-open: anything that is not a parseable object with an explicit `ok`
 * counts as "fine" — a broken critique must never cost the user a corrective
 * round or hide a finished answer.
 */
export function parseReflectionVerdict(text: unknown): ReflectionVerdict {
  const raw = extractJson(String(text ?? ""));
  const clean: ReflectionVerdict = { ok: true, issues: [], nextStep: "", learnings: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return clean;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.ok !== "boolean" && typeof obj.ok !== "string") return clean;
  clean.ok = coerceBool(obj.ok);
  clean.issues = clipList(obj.issues ?? obj.problems ?? obj.defects, VERDICT_MAX_ISSUES);
  clean.nextStep = clip(obj.nextStep ?? obj.next_step ?? obj.fix ?? "", VERDICT_MAX_CHARS);
  clean.learnings = clipList(
    obj.learnings ?? obj.lessons ?? obj.facts,
    VERDICT_MAX_LEARNINGS
  );
  // A verdict that claims "not ok" but names no defect is noise, not a signal.
  if (!clean.ok && clean.issues.length === 0 && !clean.nextStep) {
    clean.ok = true;
  }
  return clean;
}

/**
 * True when a model reply IS a reflection verdict object itself (bare or
 * fenced JSON with `ok` plus at least one verdict field).
 *
 * Leak guard: the private verdict must never become the user-visible answer —
 * a weak model sometimes repeats the JSON to the corrective nudge instead of
 * writing the fixed answer.
 */
export function looksLikeReflectionVerdict(text: unknown): boolean {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return false;
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const body = (fenced ? fenced[1] : trimmed).trim();
  if (!body.startsWith("{") || !body.endsWith("}")) return false;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return false;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (!("ok" in obj)) return false;
  if (typeof obj.ok !== "boolean" && typeof obj.ok !== "string") return false;
  const keys = Object.keys(obj);
  return (
    keys.length === 1 ||
    "issues" in obj ||
    "problems" in obj ||
    "defects" in obj ||
    "nextStep" in obj ||
    "next_step" in obj ||
    "fix" in obj ||
    "learnings" in obj ||
    "lessons" in obj ||
    "facts" in obj
  );
}

/**
 * Corrective prompt for the single follow-up round. Its text is what the user
 * finally sees, so the model is told to give the fixed answer, not the critique.
 */
export function reflectionNudge(
  verdict: ReflectionVerdict,
  lang: ReflectionLang = "en"
): string {
  const issues = (verdict.issues || []).map((s) => `- ${s}`).join("\n");
  const nextStep = clip(verdict.nextStep, VERDICT_MAX_CHARS);
  if (lang === "ru") {
    return [
      "Ты самопроверил свой ответ и нашёл проблемы. Исправь их сейчас и выдай итоговый ответ пользователю целиком (не пересказывай саму проверку):",
      issues || "- результат не полностью закрывает запрос",
      nextStep ? `Что сделать: ${nextStep}` : "",
      "",
      "Не начинай разбор заново: применяй точечные правки, проверь их инструментами и дай готовый ответ.",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    "You self-checked your answer and found problems. Fix them now and give the user the final answer in full (do not restate the critique):",
    issues || "- the result does not fully cover the request",
    nextStep ? `What to do: ${nextStep}` : "",
    "",
    "Do not restart the analysis: apply the targeted fixes, verify them with tools and give the ready answer.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * One-line human summary for the panel's reflection card.
 * The host owns the localised copy; this keeps the shape stable.
 */
export function reflectionSummary(verdict: ReflectionVerdict): {
  ok: boolean;
  issueCount: number;
  learningCount: number;
} {
  return {
    ok: verdict.ok,
    issueCount: (verdict.issues || []).length,
    learningCount: (verdict.learnings || []).length,
  };
}
