/**
 * Harbor → VS Code Language Model provider.
 *
 * Mirrors the providers/models configured in Harbor (Settings → Models &
 * providers, `agentPanel.providers` / `agentPanel.models`) into the VS Code
 * language model picker (`vscode.lm.registerLanguageModelChatProvider`), so
 * chat and agent sessions can pick a Harbor model and use tools with it.
 * Requests are proxied to the provider endpoint (OpenAI Chat Completions via
 * the shared pooled client, or native Anthropic Messages for `anthropic`
 * protocol providers).
 */
import * as http from "http";
import * as https from "https";
import * as vscode from "vscode";
import {
  findProviderByBaseUrl,
  getContextWindow,
  getConfig,
  getEnabledModels,
  resolveApiModelId,
  resolveModelEndpoint,
} from "./config";
import {
  getOpenAICompatibleClient,
  getOrCreateHttpAgent,
  HARBOR_USER_AGENT,
} from "./openaiClient";
import { createProviderApiKeyResolver } from "./providerAuth";
import type { ClientTlsOptions } from "./openaiTypes";
import * as core from "./lmProviderCore";

const LM_VENDOR = "harbor-agents";

const ANTHROPIC_VERSION = "2023-06-01";
const SOCKET_TIMEOUT_MS = 120_000;

type HarborLmModelInfo = vscode.LanguageModelChatInformation;

function tlsOptionsFromConfig(): ClientTlsOptions {
  const config = getConfig();
  return {
    rejectUnauthorized: config.rejectUnauthorized !== false,
    caBundlePath: config.caBundlePath || "",
  };
}

function listHarborModels(): HarborLmModelInfo[] {
  const out: HarborLmModelInfo[] = [];
  for (const model of getEnabledModels()) {
    const endpoint = resolveModelEndpoint(model.id);
    if (!endpoint.baseUrl) {
      continue;
    }
    out.push(
      core.buildLmModelInfo(
        {
          id: model.id,
          label: model.label,
          contextWindow: model.contextWindow,
          maxOutputTokens: model.maxOutputTokens,
          supportsVision: model.supportsVision,
        },
        {
          providerId: endpoint.providerId,
          providerName: endpoint.providerName,
          protocol: endpoint.protocol,
        },
        getContextWindow(model.id)
      ) as HarborLmModelInfo
    );
  }
  return out;
}

function requestMessagesToLm(
  messages: readonly vscode.LanguageModelChatRequestMessage[]
): core.LmRequestMessageLike[] {
  return messages.map((message) => ({
    role:
      message.role === vscode.LanguageModelChatMessageRole.Assistant
        ? ("assistant" as const)
        : ("user" as const),
    content: Array.from(message.content || []),
  }));
}

function reportPart(
  part: core.LmOutPart,
  progress: vscode.Progress<vscode.LanguageModelResponsePart>
): void {
  if (part.kind === "text") {
    progress.report(new vscode.LanguageModelTextPart(part.text));
  } else {
    progress.report(
      new vscode.LanguageModelToolCallPart(part.callId, part.name, part.input)
    );
  }
}

async function respondWithHarborModel(
  model: HarborLmModelInfo,
  messages: readonly vscode.LanguageModelChatRequestMessage[],
  options: vscode.ProvideLanguageModelChatResponseOptions,
  progress: vscode.Progress<vscode.LanguageModelResponsePart>,
  token: vscode.CancellationToken
): Promise<void> {
  const endpoint = resolveModelEndpoint(model.id);
  if (!endpoint.baseUrl) {
    throw new Error(
      `Harbor: нет провайдера для модели «${model.name}». Откройте Harbor Agents → Settings → Providers.`
    );
  }
  const wireModel = resolveApiModelId(model.id);
  const lmMessages = requestMessagesToLm(messages);
  const tools = options.tools?.length
    ? core.toOpenAiTools(
        options.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        }))
      )
    : undefined;

  const controller = new AbortController();
  const cancellation = token.onCancellationRequested(() => controller.abort());
  try {
    if (endpoint.protocol === "anthropic") {
      const body = core.toAnthropicRequest({
        messages: lmMessages,
        tools: options.tools?.length
          ? options.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema,
            }))
          : undefined,
        model: wireModel,
        maxTokens: model.maxOutputTokens || core.DEFAULT_LM_MAX_OUTPUT_TOKENS,
      });
      // Raw SSE transport (no `openaiClient`): resolve the live key here —
      // same shared resolver the OpenAI branch and the probe use, so rows
      // with plugin auth send their current token instead of the raw key.
      const resolveApiKey = createProviderApiKeyResolver(findProviderByBaseUrl);
      const apiKey =
        (await resolveApiKey(endpoint.baseUrl, endpoint.apiKey)) ||
        endpoint.apiKey;
      await streamAnthropicMessages(
        { baseUrl: endpoint.baseUrl, apiKey },
        body,
        tlsOptionsFromConfig(),
        controller.signal,
        (part) => reportPart(part, progress)
      );
      return;
    }

    const client = getOpenAICompatibleClient(
      endpoint.baseUrl,
      endpoint.apiKey,
      tlsOptionsFromConfig()
    );
    const result = await client.chatCompletions(
      {
        model: wireModel,
        messages: core.toOpenAiMessages(lmMessages),
        tools,
        tool_choice: tools?.length ? "auto" : undefined,
      },
      controller.signal,
      {
        onDelta: (delta) => {
          if (delta.content) {
            progress.report(new vscode.LanguageModelTextPart(delta.content));
          }
        },
      }
    );
    for (const part of core.toolCallsToLmParts(result.message.tool_calls || [])) {
      reportPart(part, progress);
    }
  } finally {
    cancellation.dispose();
  }
}

/**
 * Anthropic Messages API streaming (`protocol: "anthropic"` providers).
 * SSE events are folded into text / tool-call parts via the pure reducer.
 */
function streamAnthropicMessages(
  endpoint: { baseUrl: string; apiKey: string },
  body: core.AnthropicRequestBody,
  tls: ClientTlsOptions,
  signal: AbortSignal,
  onPart: (part: core.LmOutPart) => void
): Promise<void> {
  const url = core.anthropicMessagesUrl(endpoint.baseUrl);
  const payload = JSON.stringify(body);
  return new Promise<void>((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload).toString(),
      "anthropic-version": ANTHROPIC_VERSION,
      "User-Agent": HARBOR_USER_AGENT,
    };
    if (endpoint.apiKey) {
      headers["x-api-key"] = endpoint.apiKey;
    }

    let settled = false;
    const fail = (error: Error): void => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    };
    const done = (): void => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        headers,
        agent: getOrCreateHttpAgent(parsed, tls),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            fail(
              new Error(
                `API ${status}: ${Buffer.concat(chunks)
                  .toString("utf8")
                  .slice(0, 800)}`
              )
            );
          });
          return;
        }
        const state = new core.AnthropicStreamState();
        let buffer = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          buffer += chunk;
          let index = buffer.indexOf("\n");
          while (index >= 0) {
            const line = buffer.slice(0, index).replace(/\r$/, "");
            buffer = buffer.slice(index + 1);
            index = buffer.indexOf("\n");
            if (!line.startsWith("data:")) {
              continue;
            }
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") {
              continue;
            }
            let event: unknown;
            try {
              event = JSON.parse(data);
            } catch {
              continue;
            }
            const rec = event as { type?: string; error?: { message?: string } };
            if (rec?.type === "error") {
              fail(
                new Error(
                  `Anthropic API error: ${rec.error?.message || "unknown"}`
                )
              );
              return;
            }
            try {
              for (const part of state.push(event)) {
                onPart(part);
              }
            } catch (error) {
              fail(error instanceof Error ? error : new Error(String(error)));
              return;
            }
          }
        });
        res.on("end", () => {
          for (const part of state.finish()) {
            onPart(part);
          }
          done();
        });
        res.on("error", (error) => fail(error));
      }
    );

    req.setTimeout(SOCKET_TIMEOUT_MS, () => {
      req.destroy(
        new Error(`socket timeout: no response for ${SOCKET_TIMEOUT_MS / 1000}s`)
      );
    });
    const onAbort = (): void => {
      req.destroy(new Error("Harbor LM request aborted"));
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    req.on("error", (error) => fail(error));
    req.on("close", () => signal.removeEventListener("abort", onAbort));
    req.write(payload);
    req.end();
  });
}

function flattenMessageText(
  message: vscode.LanguageModelChatRequestMessage
): string {
  return (message.content || [])
    .map((part) => {
      const rec = part as { value?: unknown };
      return typeof rec?.value === "string" ? rec.value : "";
    })
    .join("");
}

/**
 * Register the Harbor model provider. No-op on VS Code builds without the
 * language model provider API (guarded — engines allow older versions).
 */
export function registerHarborLanguageModelProvider(): vscode.Disposable {
  const register = (
    vscode.lm as unknown as {
      registerLanguageModelChatProvider?: (
        vendor: string,
        provider: vscode.LanguageModelChatProvider
      ) => vscode.Disposable;
    }
  ).registerLanguageModelChatProvider;
  if (typeof register !== "function") {
    return new vscode.Disposable(() => undefined);
  }

  const changeEmitter = new vscode.EventEmitter<void>();
  const provider: vscode.LanguageModelChatProvider = {
    onDidChangeLanguageModelChatInformation: changeEmitter.event,
    provideLanguageModelChatInformation: () => listHarborModels(),
    provideLanguageModelChatResponse: (model, messages, options, progress, token) =>
      respondWithHarborModel(model, messages, options, progress, token),
    provideTokenCount: (_model, text) => {
      const value =
        typeof text === "string" ? text : flattenMessageText(text);
      return Promise.resolve(core.estimateTokenCount(value));
    },
  };
  const registration = register.call(vscode.lm, LM_VENDOR, provider);
  const configListener = vscode.workspace.onDidChangeConfiguration((event) => {
    if (
      event.affectsConfiguration("agentPanel.providers") ||
      event.affectsConfiguration("agentPanel.models") ||
      event.affectsConfiguration("agentPanel.baseUrl") ||
      event.affectsConfiguration("agentPanel.apiKey")
    ) {
      changeEmitter.fire();
    }
  });
  return vscode.Disposable.from(
    registration,
    configListener,
    changeEmitter
  );
}
