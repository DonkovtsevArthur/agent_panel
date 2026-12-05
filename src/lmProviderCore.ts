/**
 * Pure conversions for the Harbor → VS Code Language Model provider.
 * No `vscode` import: the glue in `lmProvider.ts` maps these plain shapes to
 * `vscode.LanguageModel*` classes, tests exercise this module directly.
 *
 * Input parts are duck-typed structural mirrors of the `vscode` classes:
 * - text part      → { value: string }
 * - tool call part → { callId, name, input | parameters }
 * - tool result    → { callId, content: string | unknown[] }
 * - data part      → { mimeType, data: Uint8Array }
 */
import type {
  ChatMessage,
  ChatTool,
  ContentPart,
  ToolCall,
} from "./openaiTypes";

export interface HarborLmModelLike {
  id: string;
  label?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsVision?: boolean;
}

export interface HarborLmEndpointLike {
  providerId: string;
  providerName: string;
  protocol?: "openai-compatible" | "anthropic";
}

/** Structural mirror of `vscode.LanguageModelChatInformation`. */
export interface LmModelInfo {
  id: string;
  name: string;
  family: string;
  version: string;
  detail?: string;
  maxInputTokens: number;
  maxOutputTokens: number;
  capabilities: {
    imageInput?: boolean;
    toolCalling?: boolean | number;
  };
}

export const DEFAULT_LM_CONTEXT_WINDOW = 128_000;
export const DEFAULT_LM_MAX_OUTPUT_TOKENS = 16_384;

export function buildLmModelInfo(
  model: HarborLmModelLike,
  endpoint: HarborLmEndpointLike,
  fallbackContextWindow?: number
): LmModelInfo {
  const maxInputTokens =
    (Number.isFinite(model.contextWindow) &&
    (model.contextWindow as number) > 0
      ? Math.floor(model.contextWindow as number)
      : undefined) ??
    (Number.isFinite(fallbackContextWindow) &&
    (fallbackContextWindow as number) > 0
      ? Math.floor(fallbackContextWindow as number)
      : DEFAULT_LM_CONTEXT_WINDOW);
  const maxOutputTokens =
    Number.isFinite(model.maxOutputTokens) && (model.maxOutputTokens as number) > 0
      ? Math.floor(model.maxOutputTokens as number)
      : DEFAULT_LM_MAX_OUTPUT_TOKENS;
  const info: LmModelInfo = {
    id: model.id,
    name: model.label?.trim() || model.id,
    family: endpoint.providerId?.trim() || "harbor",
    version: "1",
    maxInputTokens,
    maxOutputTokens,
    capabilities: {
      // Agent sessions only offer models that accept tool calls.
      toolCalling: true,
      imageInput: model.supportsVision === true,
    },
  };
  const detail = endpoint.providerName?.trim();
  if (detail) {
    info.detail = detail;
  }
  return info;
}

export type LmPart =
  | { kind: "text"; text: string }
  | { kind: "toolCall"; callId: string; name: string; input: object }
  | { kind: "toolResult"; callId: string; content: string }
  | { kind: "data"; mimeType: string; data: Uint8Array };

export type LmOutPart =
  | { kind: "text"; text: string }
  | { kind: "toolCall"; callId: string; name: string; input: object };

export interface LmRequestMessageLike {
  role: "user" | "assistant";
  content: readonly unknown[];
  name?: string;
}

export interface LmChatToolLike {
  name: string;
  description?: string;
  inputSchema?: object | undefined;
}

function asRecord(part: unknown): Record<string, unknown> | undefined {
  return part && typeof part === "object"
    ? (part as Record<string, unknown>)
    : undefined;
}

export function safeJsonObject(raw: string | undefined): object {
  const text = String(raw || "").trim();
  if (!text) {
    return {};
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as object)
      : {};
  } catch {
    return {};
  }
}

export function toolResultContentToText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        const rec = asRecord(item);
        if (rec && typeof rec.value === "string") {
          return rec.value;
        }
        try {
          return JSON.stringify(item) ?? "";
        } catch {
          return "";
        }
      })
      .filter((chunk) => chunk.length > 0)
      .join("\n");
  }
  if (content === undefined || content === null) {
    return "";
  }
  try {
    return JSON.stringify(content) ?? "";
  } catch {
    return String(content);
  }
}

/** Duck-type a `vscode.LanguageModel*Part` into a plain tagged part. */
export function classifyLmPart(part: unknown): LmPart | undefined {
  const rec = asRecord(part);
  if (!rec) {
    return undefined;
  }
  if (
    typeof rec.mimeType === "string" &&
    rec.data instanceof Uint8Array
  ) {
    return {
      kind: "data",
      mimeType: rec.mimeType,
      data: rec.data,
    };
  }
  if (typeof rec.callId === "string") {
    // `input` is the stable field name; `parameters` is the older alias.
    if (
      (rec.input !== undefined && typeof rec.input === "object") ||
      (rec.parameters !== undefined && typeof rec.parameters === "object")
    ) {
      return {
        kind: "toolCall",
        callId: rec.callId,
        name: typeof rec.name === "string" ? rec.name : "",
        input: (rec.input ?? rec.parameters) as object,
      };
    }
    return {
      kind: "toolResult",
      callId: rec.callId,
      content: toolResultContentToText(rec.content),
    };
  }
  if (typeof rec.value === "string") {
    return { kind: "text", text: rec.value };
  }
  return undefined;
}

export function bytesToBase64(data: Uint8Array): string {
  return Buffer.from(data).toString("base64");
}

function partsToContent(texts: string[], datas: LmPart[]): string | ContentPart[] {
  const text = texts.join("");
  const dataParts = datas.filter(
    (p): p is Extract<LmPart, { kind: "data" }> => p.kind === "data"
  );
  if (!dataParts.length) {
    return text;
  }
  const out: ContentPart[] = [];
  if (text) {
    out.push({ type: "text", text });
  }
  for (const part of dataParts) {
    out.push({
      type: "image_url",
      image_url: {
        url: `data:${part.mimeType};base64,${bytesToBase64(part.data)}`,
      },
    });
  }
  return out;
}

/**
 * VS Code request messages → OpenAI Chat Completions messages.
 * Tool results become `role: "tool"` rows (OpenAI keeps them as separate
 * messages keyed by `tool_call_id`), tool calls become `tool_calls` on the
 * assistant row.
 */
export function toOpenAiMessages(messages: LmRequestMessageLike[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const message of messages) {
    const parts = (message.content || [])
      .map((part) => classifyLmPart(part))
      .filter((part): part is LmPart => Boolean(part));
    if (message.role === "assistant") {
      const toolCalls: ToolCall[] = parts
        .filter(
          (part): part is Extract<LmPart, { kind: "toolCall" }> =>
            part.kind === "toolCall"
        )
        .map((part) => ({
          id: part.callId,
          type: "function" as const,
          function: {
            name: part.name,
            arguments: JSON.stringify(part.input ?? {}),
          },
        }));
      const content = partsToContent(
        parts
          .filter((part) => part.kind === "text")
          .map((part) => (part as Extract<LmPart, { kind: "text" }>).text),
        parts
      );
      const row: ChatMessage = {
        role: "assistant",
        content: toolCalls.length && content === "" ? null : content,
      };
      if (toolCalls.length) {
        row.tool_calls = toolCalls;
      }
      out.push(row);
      continue;
    }
    // User row: tool results first (they answer the preceding assistant
    // tool_calls), then the remaining text/image content as a user message.
    for (const part of parts) {
      if (part.kind === "toolResult") {
        out.push({
          role: "tool",
          content: part.content,
          tool_call_id: part.callId,
        });
      }
    }
    const rest = parts.filter(
      (part) => part.kind === "text" || part.kind === "data"
    );
    if (rest.length) {
      out.push({
        role: "user",
        content: partsToContent(
          rest
            .filter((part) => part.kind === "text")
            .map((part) => (part as Extract<LmPart, { kind: "text" }>).text),
          rest
        ),
      });
    }
  }
  return out;
}

export function toOpenAiTools(tools: LmChatToolLike[]): ChatTool[] {
  return tools
    .filter((tool) => tool && typeof tool.name === "string" && tool.name)
    .map((tool) => ({
      type: "function" as const,
      function: {
        name: tool.name,
        description: tool.description || "",
        parameters:
          tool.inputSchema && typeof tool.inputSchema === "object"
            ? (tool.inputSchema as Record<string, unknown>)
            : ({ type: "object", properties: {} } as Record<string, unknown>),
      },
    }));
}

/** Final OpenAI tool_calls → plain parts for the VS Code progress stream. */
export function toolCallsToLmParts(toolCalls: ToolCall[]): LmOutPart[] {
  return toolCalls.map((call, index) => ({
    kind: "toolCall",
    callId: call.id || `call_${index}`,
    name: call.function?.name || "",
    input: safeJsonObject(call.function?.arguments),
  }));
}

export function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(String(text || "").length / 4));
}

/* ----------------------------- Anthropic ----------------------------- */

/**
 * Anthropic Messages endpoint for a provider Base URL.
 * Base URLs follow the Harbor convention «API root, usually ends with /v1»
 * (the standard Anthropic root: `https://api.anthropic.com/v1` + `/messages`).
 */
export function anthropicMessagesUrl(baseUrl: string): string {
  const base = String(baseUrl || "").replace(/\/+$/, "");
  if (!base) {
    return "";
  }
  if (/\/messages$/i.test(base)) {
    return base;
  }
  return /\/v1$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
}

export type AnthropicBlock = Record<string, unknown>;

export interface AnthropicRequestBody {
  model: string;
  max_tokens: number;
  stream: true;
  messages: Array<{ role: "user" | "assistant"; content: AnthropicBlock[] }>;
  tools?: Array<{
    name: string;
    description: string;
    input_schema: object;
  }>;
}

export function toAnthropicRequest(params: {
  messages: LmRequestMessageLike[];
  tools?: LmChatToolLike[];
  model: string;
  maxTokens: number;
}): AnthropicRequestBody {
  const rows: Array<{ role: "user" | "assistant"; content: AnthropicBlock[] }> =
    [];
  for (const message of params.messages) {
    const parts = (message.content || [])
      .map((part) => classifyLmPart(part))
      .filter((part): part is LmPart => Boolean(part));
    const blocks: AnthropicBlock[] = [];
    if (message.role === "user") {
      // Anthropic requires tool_result blocks first in the user turn.
      for (const part of parts) {
        if (part.kind === "toolResult") {
          blocks.push({
            type: "tool_result",
            tool_use_id: part.callId,
            content: part.content,
          });
        }
      }
    }
    for (const part of parts) {
      if (part.kind === "text" && part.text) {
        blocks.push({ type: "text", text: part.text });
      } else if (part.kind === "data") {
        blocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: part.mimeType,
            data: bytesToBase64(part.data),
          },
        });
      } else if (part.kind === "toolCall") {
        blocks.push({
          type: "tool_use",
          id: part.callId,
          name: part.name,
          input: part.input ?? {},
        });
      }
    }
    if (!blocks.length) {
      continue;
    }
    // Anthropic messages must alternate roles — merge consecutive same-role rows.
    const last = rows[rows.length - 1];
    if (last && last.role === message.role) {
      last.content.push(...blocks);
    } else {
      rows.push({ role: message.role, content: blocks });
    }
  }

  const body: AnthropicRequestBody = {
    model: params.model,
    max_tokens: Math.max(1, Math.floor(params.maxTokens)),
    stream: true,
    messages: rows,
  };
  const tools = (params.tools || []).filter(
    (tool) => tool && typeof tool.name === "string" && tool.name
  );
  if (tools.length) {
    body.tools = tools.map((tool) => ({
      name: tool.name,
      description: tool.description || "",
      input_schema:
        tool.inputSchema && typeof tool.inputSchema === "object"
          ? tool.inputSchema
          : { type: "object", properties: {} },
    }));
  }
  return body;
}

interface AnthropicBlockAcc {
  type: "text" | "tool_use";
  id?: string;
  name?: string;
  text: string;
  json: string;
  emitted: boolean;
}

/**
 * Incremental reducer for Anthropic Messages SSE events
 * (`content_block_start` / `content_block_delta` / `content_block_stop`).
 * Emits text parts per delta and one tool-call part per finished `tool_use`.
 */
export class AnthropicStreamState {
  private readonly blocks = new Map<number, AnthropicBlockAcc>();

  push(event: unknown): LmOutPart[] {
    const rec = asRecord(event);
    if (!rec) {
      return [];
    }
    const out: LmOutPart[] = [];
    const type = typeof rec.type === "string" ? rec.type : "";
    if (type === "content_block_start") {
      const index = typeof rec.index === "number" ? rec.index : 0;
      const block = asRecord(rec.content_block) || {};
      const blockType = block.type === "tool_use" ? "tool_use" : "text";
      const acc: AnthropicBlockAcc = {
        type: blockType,
        text: "",
        json: "",
        emitted: false,
      };
      if (blockType === "tool_use") {
        acc.id = typeof block.id === "string" ? block.id : undefined;
        acc.name = typeof block.name === "string" ? block.name : "";
      } else if (typeof block.text === "string") {
        acc.text = block.text;
        if (acc.text) {
          out.push({ kind: "text", text: acc.text });
        }
      }
      this.blocks.set(index, acc);
      return out;
    }
    if (type === "content_block_delta") {
      const index = typeof rec.index === "number" ? rec.index : 0;
      const acc = this.blocks.get(index);
      const delta = asRecord(rec.delta) || {};
      if (!acc) {
        return out;
      }
      if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
        acc.json += delta.partial_json;
      } else if (delta.type === "text_delta" && typeof delta.text === "string") {
        acc.text += delta.text;
        if (delta.text) {
          out.push({ kind: "text", text: delta.text });
        }
      }
      return out;
    }
    if (type === "content_block_stop") {
      const index = typeof rec.index === "number" ? rec.index : 0;
      const acc = this.blocks.get(index);
      if (acc) {
        const part = this.finalize(acc);
        if (part) {
          out.push(part);
        }
      }
      return out;
    }
    return out;
  }

  /** Flush blocks that never got a `content_block_stop` (truncated stream). */
  finish(): LmOutPart[] {
    const out: LmOutPart[] = [];
    for (const acc of this.blocks.values()) {
      const part = this.finalize(acc);
      if (part) {
        out.push(part);
      }
    }
    return out;
  }

  private finalize(acc: AnthropicBlockAcc): LmOutPart | undefined {
    if (acc.emitted) {
      return undefined;
    }
    acc.emitted = true;
    if (acc.type === "tool_use") {
      return {
        kind: "toolCall",
        callId: acc.id || `call_${this.blocks.size}`,
        name: acc.name || "",
        input: safeJsonObject(acc.json),
      };
    }
    // Text was already emitted per delta (or at content_block_start).
    return undefined;
  }
}
