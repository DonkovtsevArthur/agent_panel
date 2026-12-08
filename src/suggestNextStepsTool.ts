/**
 * Harbor extraTool: `suggest_next_steps` — at the end of a finished turn the
 * model offers 1-3 concrete follow-ups. The panel renders them as buttons under
 * the last assistant message; a click sends that step's `prompt` as the next
 * user message (PI-Desktop parity, spec F3 in docs/pi-features-adoption.md).
 *
 * The structured payload rides on the turn step (`AgentStepEvent.nextSteps`),
 * not on the truncated `argsPreview`, so the buttons survive a reload.
 */
import type { AgentStepEvent, NextStepItem } from "./agentSteps";
import { emitTodoStep } from "./todoStepContext";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const SUGGEST_NEXT_STEPS_TOOL = "suggest_next_steps";
/** Stable stepId — one suggestion row per turn, upserted in place. */
export const SUGGEST_STEP_ID = "suggest-next-steps";

const MAX_STEPS = 3;
const MAX_LABEL_CHARS = 60;
const MAX_LABEL_WORDS = 6;
const MAX_PROMPT_CHARS = 2000;

/** Strip markdown decoration so the label is a plain button caption. */
function plainLabel(raw: unknown): string {
  const text = String(raw ?? "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text
    .split(" ")
    .filter(Boolean)
    .slice(0, MAX_LABEL_WORDS)
    .join(" ")
    .slice(0, MAX_LABEL_CHARS)
    .trim();
}

/**
 * Deterministic normalization: 1-3 items, trimmed/limited label and prompt,
 * markdown-free labels, duplicates by label merged (first wins). Items without
 * a label or a prompt are dropped.
 */
export function normalizeNextSteps(raw: unknown): NextStepItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const steps: NextStepItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (steps.length >= MAX_STEPS) {
      break;
    }
    if (!item || typeof item !== "object") {
      continue;
    }
    const label = plainLabel((item as { label?: unknown }).label);
    const prompt = String((item as { prompt?: unknown }).prompt ?? "")
      .trim()
      .slice(0, MAX_PROMPT_CHARS)
      .trim();
    if (!label || !prompt) {
      continue;
    }
    const key = label.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    steps.push({ label, prompt });
  }
  return steps;
}

export function createSuggestNextStepsTool(createTool: CreateTool): unknown {
  return createTool({
    name: SUGGEST_NEXT_STEPS_TOOL,
    description: [
      "Offer 1-3 concrete next steps the user can run with one click after this turn.",
      "Call it ONCE, at the very end of a finished turn, when obvious continuations exist (run tests, commit, open a PR, extend the feature).",
      "Never call it instead of answering, never in the middle of work, and never when the user just asked a question.",
      "Each step needs a short button label and the full message to send when clicked.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          description: "1-3 follow-ups, most useful first.",
          items: {
            type: "object",
            properties: {
              label: {
                type: "string",
                description:
                  "Short button caption, plain text (no markdown), up to 60 chars / 6 words.",
              },
              prompt: {
                type: "string",
                description:
                  "The message to send when the button is clicked (up to 2000 chars).",
              },
            },
            required: ["label", "prompt"],
          },
        },
      },
      required: ["steps"],
    },
    execute: async (input: unknown) => {
      const raw = (input as { steps?: unknown } | null)?.steps;
      const steps = normalizeNextSteps(raw);
      if (!steps.length) {
        return "No valid steps provided. Pass steps: [{label, prompt}].";
      }
      const event: AgentStepEvent = {
        stepId: SUGGEST_STEP_ID,
        kind: "tool",
        name: SUGGEST_NEXT_STEPS_TOOL,
        status: "done",
        argsPreview: `${steps.length}`,
        nextSteps: steps,
      };
      emitTodoStep(event);
      return `Suggested next steps (${steps.length}): ${JSON.stringify(steps)}`;
    },
    timeoutMs: 5_000,
  });
}
