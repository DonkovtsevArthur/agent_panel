import { displayAttachmentName } from "./attachments";
import {
  getConfig,
  getEnabledModels,
  resolveApiModelId,
  resolveModelEndpoint,
} from "./config";
import { resolveUiLanguage } from "./i18n";
import { selectUtilityModel } from "./modelRouting";
import { getOpenAICompatibleClient, type ChatCompletionRequest } from "./openaiClient";
import { endpointHasUsableKey } from "./providerAuth";
import {
  applyAgentName,
  applyBranchTabTitle,
  findAgentByChatId,
  resolveAgentNameSource,
  type AgentsStoreV2,
  type AgentNameSource,
  type ChatSession,
  type UiMessage,
} from "./sessionStore";

const SHORT_QUESTION_CHARS = 32;
const MAX_TITLE_CHARS = 40;
const MAX_TITLE_WORDS = 6;
const titleRetryChatIds = new Set<string>();
const tabTitleRetryChatIds = new Set<string>();
const MAX_ASSISTANT_EXCERPT = 500;
const MAX_USER_EXCERPT = 320;
/** Files the chat touches (attachments + tool metrics) fed to the titler. */
const MAX_TITLE_FILES = 6;
const inflightChatIds = new Set<string>();

/** A label that names nothing: drop it instead of keeping as a title. */
const GENERIC_TITLE_RE =
  /^(помощь( с кодом)?|помогите|вопрос(ы)?|чат|диалог|задача|обсуждение|нов(ый|ая)\s*(чат|диалог)|help( me( out)?)?|question(s)?|chat|discussion|task|assistance|new chat)$/i;

/** Sentence-style openers: a title must name the topic, not ask for help. */
// Latin `\b` does not see Cyrillic letters (\w is ASCII-only), so the opener
// check uses an explicit "no letter follows" lookahead instead.
const REQUEST_OPENERS_RE =
  /^(помогите|помоги|подскажите|подскажи|давайте|давай|пожалуйста|расскажите|объясните|нужно|надо|хочу|можете|можешь|please|can you|could you|would you|i need|i want|let'?s|tell me|help me)(?![А-Яа-яЁёA-Za-z])/i;

export function titleNeedsRetry(title?: string): boolean {
  const text = String(title || "").trim();
  if (!text) {
    return true;
  }
  if (text.length > MAX_TITLE_CHARS) {
    return true;
  }
  if (
    /^(на скриншоте|on the screenshot|this (is|image|screenshot)|в этом (окне|скриншоте))/i.test(
      text
    )
  ) {
    return true;
  }
  if (/скриншот|screenshot/i.test(text)) {
    return true;
  }
  if (REQUEST_OPENERS_RE.test(text)) {
    return true;
  }
  if (/[—.!?]/.test(text)) {
    return true;
  }
  return text.split(/\s+/).filter(Boolean).length > MAX_TITLE_WORDS;
}

export function shouldGenerateChatTitle(input: {
  parentChatId?: string;
  nameSource: AgentNameSource;
  currentTitle?: string;
  chatId?: string;
  uiMessages: UiMessage[];
}): boolean {
  if (input.parentChatId) {
    return false;
  }
  if (input.nameSource === "user") {
    return false;
  }
  if (input.nameSource === "generated") {
    const id = String(input.chatId || "").trim();
    if (!titleNeedsRetry(input.currentTitle) || (id && titleRetryChatIds.has(id))) {
      return false;
    }
  } else if (
    input.nameSource !== "default" &&
    input.nameSource !== "first_message"
  ) {
    return false;
  }
  const users = (input.uiMessages || []).filter(
    (m) =>
      m.role === "user" &&
      (String(m.text || "").trim() || (m.attachments && m.attachments.length))
  );
  if (!users.length) {
    return false;
  }
  const hasAssistant = (input.uiMessages || []).some(
    (m) => m.role === "assistant" && String(m.text || "").trim()
  );
  if (!hasAssistant) {
    return false;
  }
  if (users.length >= 2) {
    return true;
  }
  const first = users[0];
  const text = String(first.text || "").trim();
  const hasFile =
    (first.attachments || []).length > 0 || /@[^\s@]+/.test(text);
  return hasFile || text.length < SHORT_QUESTION_CHARS;
}

function messagesAfterFork(
  uiMessages: UiMessage[] | undefined,
  branchedFromUiIndex?: number
): UiMessage[] {
  const ui = uiMessages || [];
  if (typeof branchedFromUiIndex === "number" && branchedFromUiIndex >= 0) {
    return ui.slice(branchedFromUiIndex + 1);
  }
  return ui;
}

export function shouldGenerateBranchTabTitle(input: {
  parentChatId?: string;
  tabTitle?: string;
  chatId?: string;
  uiMessages: UiMessage[];
  branchedFromUiIndex?: number;
}): boolean {
  if (!input.parentChatId) {
    return false;
  }
  const generated = String(input.tabTitle || "").trim();
  if (generated) {
    const id = String(input.chatId || "").trim();
    if (!titleNeedsRetry(generated) || (id && tabTitleRetryChatIds.has(id))) {
      return false;
    }
  }
  const after = messagesAfterFork(input.uiMessages, input.branchedFromUiIndex);
  const hasNewUser = after.some(
    (m) =>
      m.role === "user" &&
      (String(m.text || "").trim() || Boolean(m.attachments?.length))
  );
  const hasAssistantAfter = after.some(
    (m) => m.role === "assistant" && String(m.text || "").trim()
  );
  if (hasNewUser && hasAssistantAfter) {
    return true;
  }
  return (input.uiMessages || []).some(
    (m) =>
      m.role === "user" &&
      (String(m.text || "").trim() || Boolean(m.attachments?.length))
  );
}

export function cleanChatTitle(raw: string): string {
  let text = String(raw || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean) || "";
  // Markdown emphasis and labels like "Title: …" / "Заголовок: …" around the name.
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1").trim();
  text = text
    .replace(
      /^(title|chat title|заголовок( чата)?|название( чата)?)\s*[:\-–—]\s*/i,
      ""
    )
    .trim();
  // Bullets / numbering a model may prepend despite "no punctuation".
  text = text.replace(/^[•*·\-\u2022]\s+/, "").replace(/^\d+[.)]\s+/, "").trim();
  // Wrapping quotes and the trailing full stop come in any order ("«…»."),
  // so strip both twice: a quote may hide a stop and a stop may hide a quote.
  for (let pass = 0; pass < 2; pass += 1) {
    text = text
      .replace(/[.。:;!?,…]+$/g, "")
      .replace(/^["«»“”'`]+|["«»“”'`]+$/g, "")
      .trim();
  }
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > MAX_TITLE_WORDS) {
    text = words.slice(0, MAX_TITLE_WORDS).join(" ");
  }
  if (text.length > MAX_TITLE_CHARS) {
    text = `${text.slice(0, MAX_TITLE_CHARS - 1).trim()}…`;
  }
  if (
    !text ||
    GENERIC_TITLE_RE.test(text) ||
    /^new (agent|chat)$/i.test(text) ||
    text === "Chat"
  ) {
    return "";
  }
  return text;
}

function excerpt(text: string, max: number): string {
  const plain = String(text || "").replace(/\s+/g, " ").trim();
  if (plain.length <= max) {
    return plain;
  }
  return `${plain.slice(0, max - 1).trim()}…`;
}

function collectPromptLines(
  uiMessages: UiMessage[],
  maxUsers: number
): string[] {
  const lines: string[] = [];
  const userLines: string[] = [];
  let firstAssistant = "";
  let lastAssistant = "";
  for (const msg of uiMessages) {
    if (msg.role === "user") {
      const bits = [excerpt(msg.text, MAX_USER_EXCERPT)];
      for (const att of msg.attachments || []) {
        bits.push(`[${att.kind}: ${displayAttachmentName(att)}]`);
      }
      const body = bits.filter(Boolean).join(" ");
      if (!body) {
        continue;
      }
      userLines.push(`User: ${body}`);
    } else if (msg.role === "assistant" && String(msg.text || "").trim()) {
      const ex = excerpt(msg.text, MAX_ASSISTANT_EXCERPT);
      if (!firstAssistant) {
        firstAssistant = ex;
      }
      lastAssistant = ex;
    }
  }
  // Keep the opening asks and the latest one: once the context is established
  // the tail is where the real topic of the chat usually lands.
  if (userLines.length > maxUsers) {
    lines.push(...userLines.slice(0, Math.max(1, maxUsers - 1)), "…");
    lines.push(userLines[userLines.length - 1]);
  } else {
    lines.push(...userLines);
  }
  if (firstAssistant && firstAssistant !== lastAssistant) {
    lines.push(`Assistant: ${firstAssistant}`);
  }
  if (lastAssistant) {
    lines.push(`Assistant: ${lastAssistant}`);
  }
  return lines;
}

/**
 * Files the conversation is about: attachment names plus paths seen in tool
 * metrics (read_files / editor). One compact line so the titler can name the
 * module instead of guessing from prose.
 */
function collectFileMentions(uiMessages: UiMessage[]): string[] {
  const seen = new Map<string, string>();
  for (const msg of uiMessages) {
    for (const att of msg.attachments || []) {
      const name = displayAttachmentName(att);
      if (name) {
        seen.set(name, name);
      }
    }
    const step = msg.step;
    if (step?.kind === "tool") {
      for (const file of step.metrics?.files || []) {
        const path = String(file || "").trim();
        if (path) {
          seen.set(path, path);
        }
      }
    }
  }
  return [...seen.values()].slice(0, MAX_TITLE_FILES);
}

function titleLanguageInstruction(): string {
  const lang = resolveUiLanguage(getConfig().language);
  return lang === "ru"
    ? "Write the label in Russian, even if the chat text is in another language."
    : "Write the label in English, even if the chat text is in another language.";
}

/** Shared notebook-label style rules for chat and branch titles. */
function titleStyleInstruction(): string {
  return (
    "Reply with 2-5 words only, like a notebook label: a noun phrase naming the " +
    "concrete task or topic of the whole conversation, not just the first message. " +
    "Never a sentence and never a polite request ('Помогите…', 'Подскажите…', 'Help me…'). " +
    "No generic labels ('Помощь', 'Вопрос', 'Чат', 'Help', 'Question'). " +
    "No quotes, no punctuation. Never describe a screenshot and never start with " +
    "'На скриншоте' or 'On the screenshot'."
  );
}

function buildTitlePrompt(uiMessages: UiMessage[]): { system: string; user: string } {
  const lines = collectPromptLines(uiMessages, 4);
  const files = collectFileMentions(uiMessages);
  if (files.length) {
    lines.push(`Files: ${files.join(", ")}`);
  }
  return {
    system:
      `You write a short sidebar chat title. The excerpt shows the first and latest user asks, key assistant replies and the files the chat touches. ${titleStyleInstruction()} ${titleLanguageInstruction()}`,
    user: lines.join("\n") || "Name this chat.",
  };
}

function formatUiLine(msg: UiMessage | undefined): string {
  if (!msg) {
    return "";
  }
  if (msg.role === "user") {
    const bits = [excerpt(msg.text, MAX_USER_EXCERPT)];
    for (const att of msg.attachments || []) {
      bits.push(`[${att.kind}: ${displayAttachmentName(att)}]`);
    }
    const body = bits.filter(Boolean).join(" ");
    return body ? `User: ${body}` : "";
  }
  if (msg.role === "assistant" && String(msg.text || "").trim()) {
    return `Assistant: ${excerpt(msg.text, MAX_ASSISTANT_EXCERPT)}`;
  }
  return "";
}

function buildBranchTitlePrompt(chat: ChatSession): { system: string; user: string } {
  const ui = chat.uiMessages || [];
  const branchAt = chat.branchedFromUiIndex;
  const after = messagesAfterFork(ui, branchAt);
  const forkedAt =
    typeof branchAt === "number" && branchAt >= 0 ? formatUiLine(ui[branchAt]) : "";
  const before =
    typeof branchAt === "number" && branchAt >= 0
      ? ui.slice(Math.max(0, branchAt - 3), branchAt + 1)
      : ui;
  const original = collectPromptLines(before, 2);
  const branch = collectPromptLines(after, 3);
  const parts: string[] = [];
  if (original.length) {
    parts.push("Conversation:", ...original);
  }
  if (forkedAt) {
    parts.push("Forked at:", forkedAt);
  }
  if (branch.length) {
    parts.push("This branch:", ...branch);
  } else {
    parts.push("This branch: just created, no new messages yet.");
  }
  const files = collectFileMentions(ui);
  if (files.length) {
    parts.push(`Files: ${files.join(", ")}`);
  }
  return {
    system:
      `You write a short tab label for a conversation branch, created immediately when the user forks. Name the topic they forked from, or the new direction if this branch already has messages. ${titleStyleInstruction()} ${titleLanguageInstruction()}`,
    user: parts.join("\n"),
  };
}

function completionText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .map((part) =>
      part && typeof part === "object" && "text" in part
        ? String((part as { text?: string }).text || "")
        : ""
    )
    .join("");
}

/**
 * One short chat completion: `modelId` when given (e.g. the chat's selected
 * model), else the lightweight utility model, falling back to the chat model.
 * Returns raw text; "" when no model is configured. Throws on transport
 * errors — callers decide how to degrade.
 */
export async function completeUtilityText(
  prompts: { system: string; user: string },
  options: {
    fallbackModelId?: string;
    chatModelId?: string;
    signal?: AbortSignal;
    /** Exact model to call; skips utility-model selection. */
    modelId?: string;
    maxTokens?: number;
    temperature?: number;
  }
): Promise<string> {
  const enabled = getEnabledModels().filter((m) => {
    const endpoint = resolveModelEndpoint(m.id);
    return Boolean(endpoint.baseUrl && endpointHasUsableKey(endpoint));
  });
  const fallback = String(
    options.fallbackModelId || options.chatModelId || ""
  ).trim();
  const modelId =
    String(options.modelId || "").trim() ||
    selectUtilityModel(enabled, { fallbackModelId: fallback })?.modelId ||
    fallback;
  if (!modelId) {
    return "";
  }
  const endpoint = resolveModelEndpoint(modelId);
  if (!endpoint.baseUrl || !endpointHasUsableKey(endpoint)) {
    return "";
  }
  const config = getConfig();
  const client = getOpenAICompatibleClient(endpoint.baseUrl, endpoint.apiKey, {
    rejectUnauthorized: config.rejectUnauthorized,
    caBundlePath: config.caBundlePath,
  });
  const requestBody: ChatCompletionRequest = {
    model: resolveApiModelId(modelId),
    messages: [
      { role: "system", content: prompts.system },
      { role: "user", content: prompts.user },
    ],
    temperature: options.temperature ?? 0.2,
    max_tokens: options.maxTokens ?? 48,
  };
  // Short label/one-liner: thinking off so the small token budget goes to the
  // answer. Sent regardless of the capability flag — always-thinking models
  // otherwise spend all of max_tokens on reasoning_content and return empty
  // content. `reasoning_effort` covers OpenAI-style gateways (mimo-v2.5);
  // vLLM DeepSeek/Qwen ignore it and need `chat_template_kwargs`. A gateway
  // that rejects a field falls through to the next, plainer attempt.
  const attempts: ChatCompletionRequest[] = [
    {
      ...requestBody,
      reasoning_effort: "none",
      chat_template_kwargs: { thinking: false, enable_thinking: false },
    },
    { ...requestBody, reasoning_effort: "none" },
  ];
  for (const attempt of attempts) {
    try {
      const result = await client.chatCompletions(attempt, options.signal);
      return completionText(result.message.content);
    } catch (error) {
      if (options.signal?.aborted) {
        throw error;
      }
    }
  }
  const result = await client.chatCompletions(requestBody, options.signal);
  return completionText(result.message.content);
}

async function completeUtilityTitle(
  prompts: { system: string; user: string },
  options: {
    fallbackModelId?: string;
    chatModelId?: string;
    signal?: AbortSignal;
  }
): Promise<string> {
  // Same model as the chat: a separate utility endpoint may be offline.
  const modelId = String(
    options.chatModelId || options.fallbackModelId || ""
  ).trim();
  if (!modelId) {
    return "";
  }
  return cleanChatTitle(
    await completeUtilityText(prompts, { ...options, modelId })
  );
}

/**
 * One short utility-model call. Does not throw to callers: returns undefined
 * when skipped, already named, or the model failed.
 * Forks get a tab label; the root chat still names the agent.
 */
export async function maybeGenerateChatTitle(
  store: AgentsStoreV2,
  chatId: string,
  options?: { signal?: AbortSignal; fallbackModelId?: string }
): Promise<string | undefined> {
  const id = String(chatId || "").trim();
  if (!id || inflightChatIds.has(id)) {
    return undefined;
  }
  const chat = store.chats[id];
  const agent = findAgentByChatId(store, id);
  if (!chat || !agent) {
    return undefined;
  }
  if (chat.parentChatId) {
    return generateBranchTabTitle(store, chat, options);
  }
  const nameSource = resolveAgentNameSource(agent, chat);
  if (
    !shouldGenerateChatTitle({
      parentChatId: chat.parentChatId,
      nameSource,
      currentTitle: agent.name,
      chatId: id,
      uiMessages: chat.uiMessages || [],
    })
  ) {
    return undefined;
  }
  if (nameSource === "generated") {
    titleRetryChatIds.add(id);
  }

  inflightChatIds.add(id);
  try {
    const title = await completeUtilityTitle(buildTitlePrompt(chat.uiMessages || []), {
      fallbackModelId: options?.fallbackModelId,
      chatModelId: chat.selectedModel,
      signal: options?.signal,
    });
    if (!title || titleNeedsRetry(title)) {
      return undefined;
    }
    const latest = store.chats[id];
    const latestAgent = findAgentByChatId(store, id);
    if (!latest || !latestAgent) {
      return undefined;
    }
    const source = resolveAgentNameSource(latestAgent, latest);
    if (source === "user" || source === "generated") {
      return undefined;
    }
    if (!applyAgentName(store, latestAgent.id, title, "generated")) {
      return undefined;
    }
    return title;
  } catch {
    return undefined;
  } finally {
    inflightChatIds.delete(id);
  }
}

async function generateBranchTabTitle(
  store: AgentsStoreV2,
  chat: ChatSession,
  options?: { signal?: AbortSignal; fallbackModelId?: string }
): Promise<string | undefined> {
  const id = chat.id;
  if (inflightChatIds.has(id)) {
    return undefined;
  }
  if (
    !shouldGenerateBranchTabTitle({
      parentChatId: chat.parentChatId,
      tabTitle: chat.tabTitle,
      chatId: id,
      uiMessages: chat.uiMessages || [],
      branchedFromUiIndex: chat.branchedFromUiIndex,
    })
  ) {
    return undefined;
  }
  if (String(chat.tabTitle || "").trim()) {
    tabTitleRetryChatIds.add(id);
  }

  inflightChatIds.add(id);
  try {
    const title = await completeUtilityTitle(buildBranchTitlePrompt(chat), {
      fallbackModelId: options?.fallbackModelId,
      chatModelId: chat.selectedModel,
      signal: options?.signal,
    });
    if (!title || titleNeedsRetry(title)) {
      return undefined;
    }
    const latest = store.chats[id];
    if (!latest?.parentChatId) {
      return undefined;
    }
    if (!applyBranchTabTitle(store, id, title)) {
      return undefined;
    }
    return title;
  } catch {
    return undefined;
  } finally {
    inflightChatIds.delete(id);
  }
}
