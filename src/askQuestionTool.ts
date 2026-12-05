/**
 * Harbor extraTool: `ask_question` — ask the user a question and wait for the
 * answer (same contract as the previous host's built-in of the same name).
 *
 * The previous runtime bundled this tool; the Pi runtime has no
 * such tool, so Harbor implements it against the VS Code UI directly: an
 * optional list of suggested answers goes through a quick pick (free text via
 * «Другое…»), otherwise a plain input box. The answer comes back as the tool
 * result, so the model can continue with the user's words instead of guessing.
 */
import * as vscode from "vscode";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const ASK_QUESTION_TOOL = "ask_question";

const OTHER_ANSWER = {
  ru: "Другое…",
  en: "Other…",
};
const CANCELLED = {
  ru: "(пользователь не ответил — продолжай без ответа и не спрашивай повторно)",
  en: "(the user did not answer — continue without an answer and do not ask again)",
};

export function askQuestionInputSchema(): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      question: {
        type: "string",
        description: "The question to ask the user.",
      },
      options: {
        type: "array",
        items: { type: "string" },
        description:
          "Suggested answers (2–5). The user may still answer in their own words.",
      },
    },
    required: ["question"],
  };
}

function uiLanguage(): "ru" | "en" {
  try {
    return String(vscode.env.language || "").toLowerCase().startsWith("ru")
      ? "ru"
      : "en";
  } catch {
    return "en";
  }
}

export function createAskQuestionTool(createTool: CreateTool): unknown {
  return createTool({
    name: ASK_QUESTION_TOOL,
    description: [
      "Ask the user a clarifying question and wait for their answer.",
      "Use it when the request is ambiguous or a decision is genuinely the user's",
      "(credentials, destructive choices, business rules), not when you can find",
      "the answer in the code yourself.",
      "Pass 2–5 short `options` when the answer is a choice; the user may type",
      "their own answer either way. Do not finish the turn before the answer.",
    ].join(" "),
    inputSchema: askQuestionInputSchema(),
    timeoutMs: 300_000,
    execute: async (input: unknown) => {
      const args = (input || {}) as { question?: unknown; options?: unknown };
      const question = String(args.question || "").trim();
      if (!question) {
        return "ask_question: не задан вопрос (поле `question`).";
      }
      const lang = uiLanguage();
      const options = (Array.isArray(args.options) ? args.options : [])
        .map((option) => String(option || "").trim())
        .filter(Boolean)
        .slice(0, 5);
      try {
        if (options.length) {
          const picked = await vscode.window.showQuickPick(
            [...options, OTHER_ANSWER[lang]],
            {
              title: question,
              placeHolder: question,
              ignoreFocusOut: true,
            }
          );
          if (picked === undefined) {
            return CANCELLED[lang];
          }
          if (picked !== OTHER_ANSWER[lang]) {
            return picked;
          }
        }
        const answer = await vscode.window.showInputBox({
          title: question,
          prompt: question,
          ignoreFocusOut: true,
        });
        const text = String(answer || "").trim();
        return text || CANCELLED[lang];
      } catch (error) {
        return `ask_question: не удалось спросить пользователя (${
          error instanceof Error ? error.message : String(error)
        })`;
      }
    },
  });
}
