/**
 * Подбор «веса» модели и уровня рассуждений под задачу.
 *
 * Детерминированный классификатор (RU + EN) без вызова LLM — как `autoMode.ts`:
 * никакой задержки перед ходом и никакой зависимости от модели. Решение только
 * рекомендует: уровень рассуждений применяется на один ход (и виден в статусе),
 * «вес» модели — через подсказку пользователю. Явный выбор пользователя всегда
 * главнее: подсказка не срабатывает, когда уровень или модель выбраны вручную.
 */
import type { ReasoningEffortLevel } from "./reasoningEffort";
import { UTILITY_MODEL_PREFERENCE, looksLikeUtilityModel } from "./modelRouting";

export interface TaskComplexityInput {
  userText: string;
  /** Картинки/файлы в сообщении — работа почти никогда не «в одну строку». */
  hasAttachments?: boolean;
  /** @-упоминания: файлы, @problems, @terminal, @url. */
  mentionCount?: number;
  /** Файлы, которые агент уже менял в этом чате. */
  editedPathCount?: number;
}

export type TaskComplexity = "trivial" | "simple" | "complex";

/**
 * Маркеры непростой задачи: переделка, расследование, проектирование. Вес
 * маркеров ограничен в `taskComplexityScore`, чтобы одно слово не решало всё.
 */
const COMPLEX_MARKERS: RegExp[] = [
  /рефактор/iu,
  /архитектур/iu,
  /миграц/iu,
  /оптимиз/iu,
  /производительн/iu,
  /конкурентн/iu,
  /утечк/iu,
  /дедлок/iu,
  /бенчмарк/iu,
  /разберись/iu,
  /исследуй/iu,
  /почему\s+падает/iu,
  /\brefactor/i,
  /\bmigrat/i,
  /\boptimiz/i,
  /\barchitect/i,
  /\bconcurren/i,
  /\bperformance\b/i,
  /\binvestigat/i,
  /\broot\s+cause\b/i,
  /\bdebug/i,
  /\bimplement/i,
  /\bwhy\b/i,
];

/** Файловые упоминания вида `src/a.ts`, `docs/x.md`, `C:\repo\f.cs`. */
const PATH_LIKE_RE = /[\w./\\-]+\.\w{1,6}\b/g;
/** Пункты списка: «1.», «2)», «-», «*», «•». */
const LIST_ITEM_RE = /(^|\n)\s*(?:\d+[.)]|[-*•])\s+/g;

/** Сколько «веса» в задаче: 0 — просьба в одну строку, 8+ — крупная работа. */
export function taskComplexityScore(input: TaskComplexityInput): number {
  const text = String(input.userText || "").trim();
  if (!text) {
    return 0;
  }
  let score = 0;
  if (text.length >= 900) {
    score += 2;
  } else if (text.length >= 300) {
    score += 1;
  }
  const lines = text.split(/\r?\n/).filter((line) => line.trim()).length;
  if (lines >= 8) {
    score += 1;
  } else if (lines >= 3) {
    score += 1;
  }
  const paths = text.match(PATH_LIKE_RE) || [];
  if (paths.length >= 6) {
    score += 1;
  } else if (paths.length >= 2) {
    score += 1;
  }
  if ((input.mentionCount || 0) > 0) {
    score += 1;
  }
  if (input.hasAttachments) {
    score += 1;
  }
  if ((input.editedPathCount || 0) >= 3) {
    score += 1;
  }
  score += Math.min(3, COMPLEX_MARKERS.filter((re) => re.test(text)).length);
  if ((text.match(LIST_ITEM_RE) || []).length >= 2) {
    score += 1;
  }
  return score;
}

/** Степень сложности задачи — три грубых корзины, а не точный балл. */
export function classifyTaskComplexity(
  input: TaskComplexityInput
): TaskComplexity {
  const text = String(input.userText || "").trim();
  const score = taskComplexityScore(input);
  // «Пустяк» — просьба вообще без сигналов работы: ни файлов, ни @-упоминаний,
  // ни вложений, ни маркеров непростой задачи. Короткое «посмотри src/a.ts» —
  // уже работа, хотя и не крупная.
  const hasTaskSignals =
    (text.match(PATH_LIKE_RE) || []).length > 0 ||
    (input.mentionCount || 0) > 0 ||
    Boolean(input.hasAttachments) ||
    COMPLEX_MARKERS.some((re) => re.test(text));
  if (
    !hasTaskSignals &&
    score === 0 &&
    text.length <= 80 &&
    !/[\r\n]/.test(text)
  ) {
    return "trivial";
  }
  return score >= 5 ? "complex" : "simple";
}

/**
 * Уровень рассуждений на этот ход: `low` для пустяков (быстрый ответ),
 * `high`/`xhigh` для крупной работы. `undefined` — ничего не менять, пусть
 * действует выбор пользователя или уровень по умолчанию для модели.
 */
export function suggestReasoningEffort(
  input: TaskComplexityInput
): ReasoningEffortLevel | undefined {
  const kind = classifyTaskComplexity(input);
  if (kind === "trivial") {
    return "low";
  }
  if (kind !== "complex") {
    return undefined;
  }
  return taskComplexityScore(input) >= 8 ? "xhigh" : "high";
}

export type ModelTierHint = "fast" | "strong";

/**
 * Стоит ли предложить другую модель: задача не соответствует «весу» текущей.
 * `fast` — задача пустяковая, а модель тяжёлая; `strong` — задача крупная, а
 * модель лёгкая (риск ответить поверхам). Ничего не переключает сама.
 */
export function suggestModelTier(
  input: TaskComplexityInput,
  model: { id?: string; label?: string }
): ModelTierHint | undefined {
  const kind = classifyTaskComplexity(input);
  const light = looksLikeUtilityModel(model);
  if (kind === "complex" && light) {
    return "strong";
  }
  if (kind === "trivial" && !light) {
    return "fast";
  }
  return undefined;
}

/** Сколько @-упоминаний в сообщении (`@problems`, `@src/a.ts`, `@terminal`). */
export function countMentions(text: string): number {
  return (String(text || "").match(/@[\wА-Яа-яёЁ./\\-]+/g) || []).length;
}

/**
 * Модель под «вес» задачи из списка доступных: для `fast` — лёгкая (та же
 * категория, что для служебных вызовов), для `strong` — первая тяжёлая.
 * Текущая модель пропускается: подсказка всегда предлагает альтернативу.
 */
export function pickTierModel<T extends { id?: string; label?: string }>(
  tier: ModelTierHint,
  models: readonly T[],
  currentModelId?: string
): T | undefined {
  const current = String(currentModelId || "");
  const fits = (model: T): boolean =>
    tier === "fast"
      ? looksLikeUtilityModel(model)
      : !looksLikeUtilityModel(model);
  const candidates = models.filter(
    (model) => model.id !== current && fits(model)
  );
  if (!candidates.length) {
    return undefined;
  }
  if (tier === "fast") {
    for (const id of UTILITY_MODEL_PREFERENCE) {
      const found = candidates.find((model) => model.id === id);
      if (found) {
        return found;
      }
    }
  }
  return candidates[0];
}
