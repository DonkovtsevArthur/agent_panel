/**
 * Harbor UI «уровень интеллекта» → `reasoningEffort` / `thinking`.
 * Значения совпадают с OpenAI-style reasoning_effort.
 * `none` — рассуждения выключены; доступен только моделям, которые явно
 * перечисляют его в `reasoningEffortLevels` (GLM, например, на `none` 400-ит).
 */

export const REASONING_EFFORT_LEVELS = [
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
] as const;

export type ReasoningEffortLevel = (typeof REASONING_EFFORT_LEVELS)[number];

const LEVEL_SET = new Set<string>(REASONING_EFFORT_LEVELS);

/** Нормализация id уровня; пустое / неизвестное → undefined. */
export function normalizeReasoningEffort(
  value: unknown
): ReasoningEffortLevel | undefined {
  const id = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!id) {
    return undefined;
  }
  // Aliases from product UIs (zcode «Extra high», gateway UI labels).
  if (id === "extra" || id === "extra-high" || id === "extrahigh" || id === "extra_high") {
    return "xhigh";
  }
  if (id === "max") {
    return "xhigh";
  }
  if (id === "off" || id === "disabled") {
    return "none";
  }
  return LEVEL_SET.has(id) ? (id as ReasoningEffortLevel) : undefined;
}

/**
 * Подгоняет уровень под список, который принимает модель: неподдерживаемый
 * уровень → ближайший допустимый не ниже (иначе самый высокий из допустимых).
 * Пустой список — без ограничений.
 */
export function clampReasoningEffortToLevels(
  level: string | undefined,
  allowed: readonly string[] | undefined
): ReasoningEffortLevel | undefined {
  const normalized = normalizeReasoningEffort(level);
  const levels = (allowed || [])
    .map((item) => normalizeReasoningEffort(item))
    .filter((item): item is ReasoningEffortLevel => Boolean(item));
  if (!levels.length) {
    // Без явного списка `none` не предлагается — ближайший допустимый `low`.
    return normalized === "none" ? "low" : normalized;
  }
  if (!normalized || levels.includes(normalized)) {
    return normalized;
  }
  const rank = (item: ReasoningEffortLevel) =>
    REASONING_EFFORT_LEVELS.indexOf(item);
  const sorted = [...levels].sort((a, b) => rank(a) - rank(b));
  return (
    sorted.find((item) => rank(item) >= rank(normalized)) ||
    sorted[sorted.length - 1]
  );
}

/** Опции `thinking` / `reasoningEffort` для сессии рантайма. */
export function toRuntimeReasoningOptions(
  level: string | undefined
): { thinking?: boolean; reasoningEffort?: ReasoningEffortLevel } {
  const normalized = normalizeReasoningEffort(level);
  // `none`: выключенный reasoning не должен уходить на openai-compatible wire,
  // поэтому `reasoning_effort: "none"` дописывает Harbor fetch
  // (reasoningOffRequestOptions).
  if (!normalized || normalized === "none") {
    return {};
  }
  return { thinking: true, reasoningEffort: normalized };
}

/**
 * Поля тела chat/completions для уровня `none` (LiteLLM / vLLM DeepSeek V4,
 * Qwen3: `reasoning_effort: "none"` → 0 reasoning-токенов).
 */
export function reasoningOffRequestOptions(
  level: string | undefined
): Record<string, unknown> | undefined {
  return normalizeReasoningEffort(level) === "none"
    ? { reasoning_effort: "none" }
    : undefined;
}

/**
 * Harbor UI «уровень интеллекта» → Pi `ThinkingLevel`
 * (`off | minimal | low | medium | high | xhigh | max`, pi-agent-core).
 * Harbor не использует `minimal` / `max`: пять уровней продукта ложатся на
 * пять уровней Pi без подмены смысла.
 */
export function toPiThinkingLevel(
  level: string | undefined
): "off" | "low" | "medium" | "high" | "xhigh" | undefined {
  switch (normalizeReasoningEffort(level)) {
    case "none":
      return "off";
    case "low":
      return "low";
    case "medium":
      return "medium";
    case "high":
      return "high";
    case "xhigh":
      return "xhigh";
    default:
      return undefined;
  }
}
