/**
 * Harbor extraTool: `ask_question` — ask the user a question and wait for the
 * answer.
 *
 * The host installs an interactive hook (`setAskQuestionHook`) that renders the
 * question card in the panel and resolves with the user's answer (or `null`
 * when dismissed / timed out). When the hook is absent or reports that no
 * panel surface is available, the tool falls back to the native VS Code UI
 * (quick pick for suggested answers + input box for free text). The answer
 * comes back as the tool result, so the model can continue with the user's
 * words instead of guessing.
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
/** Tool timeout and the host-side wait share one budget (5 minutes). */
export const ASK_QUESTION_TIMEOUT_MS = 300_000;

const OTHER_ANSWER = {
  ru: "Другое…",
  en: "Other…",
};
const CANCELLED = {
  ru: "(пользователь не ответил — продолжай без ответа и не спрашивай повторно)",
  en: "(the user did not answer — continue without an answer and do not ask again)",
};

export type AskQuestionOption = {
  label: string;
  description?: string;
};

export type AskQuestionRequest = {
  chatId?: string;
  question: string;
  options: AskQuestionOption[];
};

/**
 * Host UI hook. `undefined` means "no panel UI available" — the tool falls
 * back to the native QuickPick/InputBox path. `null` means the user dismissed
 * the question (or it timed out).
 */
export type AskQuestionHook = (
  request: AskQuestionRequest
) => Promise<string | null | undefined>;

let externalHook: AskQuestionHook | undefined;

export function setAskQuestionHook(hook: AskQuestionHook | undefined): void {
  externalHook = hook;
}

type PendingAnswer = {
  resolve: (answer: string | null) => void;
  timer: ReturnType<typeof setTimeout>;
  chatId: string;
};

const pendingAnswers = new Map<string, PendingAnswer>();

export function waitForAskQuestionAnswer(
  requestId: string,
  timeoutMs = ASK_QUESTION_TIMEOUT_MS,
  chatId = ""
): Promise<string | null> {
  const id = String(requestId || "").trim();
  if (!id) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingAnswers.delete(id);
      resolve(null);
    }, timeoutMs);
    pendingAnswers.set(id, {
      resolve: (answer) => {
        clearTimeout(timer);
        resolve(answer);
      },
      timer,
      chatId: String(chatId || ""),
    });
  });
}

export function resolveAskQuestionAnswer(
  requestId: string,
  answer: string | null
): void {
  const id = String(requestId || "").trim();
  const row = pendingAnswers.get(id);
  if (!row) {
    return;
  }
  pendingAnswers.delete(id);
  row.resolve(answer == null ? null : String(answer));
}

/**
 * Resolve pending questions of one chat (or all chats when `chatId` is empty)
 * as cancelled — the run was stopped or the chat went away.
 */
export function cancelPendingAskQuestions(chatId?: string): void {
  const only = String(chatId || "");
  for (const [id, row] of [...pendingAnswers.entries()]) {
    if (only && row.chatId && row.chatId !== only) {
      continue;
    }
    pendingAnswers.delete(id);
    row.resolve(null);
  }
}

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
        items: {
          oneOf: [
            { type: "string" },
            {
              type: "object",
              properties: {
                label: { type: "string" },
                description: { type: "string" },
              },
              required: ["label"],
            },
          ],
        },
        description:
          "Suggested answers (2–5). A string is the option label; an object may add a short `description`. The user may still answer in their own words.",
      },
    },
    required: ["question"],
  };
}

/** Accept string options and `{ label, description }` objects from the model. */
export function parseAskQuestionOptions(raw: unknown): AskQuestionOption[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: AskQuestionOption[] = [];
  for (const item of raw) {
    let label = "";
    let description = "";
    if (typeof item === "string") {
      label = item.trim();
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      label = String(obj.label ?? obj.title ?? obj.text ?? "").trim();
      description = String(obj.description ?? "").trim();
    }
    if (!label) {
      continue;
    }
    const option: AskQuestionOption = { label };
    if (description) {
      option.description =
        description.length > 200
          ? `${description.slice(0, 197)}…`
          : description;
    }
    out.push(option);
    if (out.length >= 5) {
      break;
    }
  }
  return out;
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

export function createAskQuestionTool(
  createTool: CreateTool,
  options?: { chatId?: string }
): unknown {
  const toolChatId = String(options?.chatId || "");
  return createTool({
    name: ASK_QUESTION_TOOL,
    description: [
      "Ask the user a clarifying question and wait for their answer.",
      "Use it when the request is ambiguous or a decision is genuinely the user's",
      "(credentials, destructive choices, business rules), not when you can find",
      "the answer in the code yourself.",
      "Pass 2–5 short `options` when the answer is a choice; an option is a label",
      "string or `{ label, description }` for a one-line explanation. The user may",
      "type their own answer either way. Do not finish the turn before the answer.",
    ].join(" "),
    inputSchema: askQuestionInputSchema(),
    timeoutMs: ASK_QUESTION_TIMEOUT_MS,
    execute: async (input: unknown) => {
      const args = (input || {}) as { question?: unknown; options?: unknown };
      const question = String(args.question || "").trim();
      if (!question) {
        return "ask_question: не задан вопрос (поле `question`).";
      }
      const lang = uiLanguage();
      const parsedOptions = parseAskQuestionOptions(args.options);
      try {
        if (externalHook) {
          let answer: string | null | undefined;
          try {
            answer = await externalHook({
              ...(toolChatId ? { chatId: toolChatId } : {}),
              question,
              options: parsedOptions,
            });
          } catch {
            answer = undefined;
          }
          if (answer !== undefined) {
            const text = String(answer || "").trim();
            return text || CANCELLED[lang];
          }
        }
        if (parsedOptions.length) {
          const picked = await vscode.window.showQuickPick(
            [
              ...parsedOptions.map((option) => ({
                label: option.label,
                ...(option.description
                  ? { description: option.description }
                  : {}),
              })),
              { label: OTHER_ANSWER[lang] },
            ],
            {
              title: question,
              placeHolder: question,
              ignoreFocusOut: true,
            }
          );
          if (picked === undefined) {
            return CANCELLED[lang];
          }
          if (picked.label !== OTHER_ANSWER[lang]) {
            return picked.label;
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
