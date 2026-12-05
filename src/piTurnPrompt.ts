/**
 * Turn prompt for the Pi runtime — the full per-turn prompt assembly
 * (attachments, mentions, IDE context, nudges):
 *
 * - inlined attachment files (`buildInlinedAttachmentsPrompt`);
 * - special @-mentions (@problems / @terminal / @url live snapshots);
 * - IDE context: active file, open tabs, git status, diagnostics
 *   (`buildTurnContextBlock`), slimmed on follow-up turns per
 *   `agentPanel.turnContext.followUps`;
 * - images: pixels to a vision-capable model, otherwise a description from the
 *   vision helper (`describeChatImagesForMainModel`) with the raw pixels dropped;
 * - per-turn nudges: verify edits, sub-agents, todo plan card,
 *   history-images reminder, Figma runtime note (vision-inspect rules stay in
 *   the append system prompt — no per-turn copy).
 *
 * Pure turn assembly — the runtime owns session/tools. The turn runner keeps
 * its own inline version (it interleaves ALS sinks and timing phases); both
 * call the same primitives, so the blocks cannot drift in content.
 */
import type * as vscode from "vscode";
import {
  MAX_ATTACHMENTS,
  MAX_IMAGE_BYTES,
  attachmentLooksLikeImage,
  attachmentPreviewDataUrl,
  buildInlinedAttachmentsPrompt,
  type MessageAttachment,
} from "./attachments";
import type { AgentStepEvent } from "./agentSteps";
import { needsPlanCard, needsVerifyNudge } from "./autoMode";
import { appendFigmaRuntimeNudge } from "./mcp/harborTools";
import {
  getConfig,
  getModeById,
  resolveModelNeedsVisionHelper,
  resolveModelSupportsVision,
} from "./config";
import { describeChatImagesForMainModel } from "./figmaVisionHelper";
import {
  appendSubagentsRuntimeNudge,
  appendTodoRuntimeNudge,
  appendVerifyRuntimeNudge,
  harborFigmaUnavailableNoteForLanguage,
  resolveUiLanguage,
} from "./i18n";
import { buildSpecialMentionsPrompt } from "./mentions";
import { isReadonlyPolicy } from "./modes";
import type { ChatMessage } from "./openaiTypes";
import {
  activeFileAlreadyInlined,
  buildTurnContextBlock,
} from "./turnContext";

/** Image data URL limits — same budget as before. */
const MAX_TURN_IMAGES = MAX_ATTACHMENTS;
const MAX_IMAGE_CHARS = Math.ceil(MAX_IMAGE_BYTES * (4 / 3)) + 128;

/** Pi `ImageContent`: `data` is raw base64 (Pi builds the data URL itself). */
export interface PiImageContent {
  type: "image";
  data: string;
  mimeType: string;
}

export interface PiTurnPromptInput {
  userText: string;
  attachments?: MessageAttachment[];
  history: ChatMessage[];
  storageUri?: vscode.Uri;
  model: string;
  chatId: string;
  /** Harbor mode id (agent / plan / ask / custom) — gates the per-turn nudges. */
  agentMode?: string;
  lastAgentEditedPaths?: string[];
  /** A live session is reused — follow-up turns may slim the IDE context. */
  reusedSession: boolean;
  /**
   * Trivial turn (greeting / «тут?»): skip the IDE snapshot block entirely —
   * the turn answers from chat history in one round trip.
   */
  skipTurnContext?: boolean;
  /** MCP servers still connecting — the prompt tells the model they are coming. */
  pendingMcpServers?: string[];
  /**
   * The turn referenced a Figma URL but the lazy Harbor Figma MCP connect
   * failed — the prompt tells the model how to get access instead of letting
   * it claim Figma is impossible (same note the legacy runtime appended).
   */
  figmaConnectFailed?: boolean;
  signal?: AbortSignal;
  /** Vision-helper cards land in the same timeline as tool cards. */
  onStep?: (event: AgentStepEvent) => void;
}
export interface PiTurnPromptResult {
  /** User prompt text (already carries context blocks and nudges). */
  prompt: string;
  /** `data:...` URLs of the images that go to the model. */
  imageDataUrls: string[];
  /** The same images as Pi `ImageContent` blocks. */
  images: PiImageContent[];
  /** The model can see pixels at all (false → text-only models). */
  modelSeesImages: boolean;
}

/** data: URL → Pi `ImageContent` (Pi re-encodes `data` as base64 itself). */
export function imageDataUrlToPiImage(
  url: string
): PiImageContent | undefined {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(String(url || ""));
  if (!match) {
    return undefined;
  }
  return { type: "image", data: match[2], mimeType: match[1] };
}

function isUsableImageDataUrl(url: string | undefined): url is string {
  return Boolean(
    url && url.startsWith("data:image/") && url.length <= MAX_IMAGE_CHARS
  );
}

function imageDedupKey(
  att: MessageAttachment | undefined,
  url: string
): string {
  return String(att?.path || att?.name || url.slice(-96));
}

/**
 * Current-turn images first, then earlier chat attachments — follow-ups like
 * «что на картинке?» otherwise get no image and the model invents a scene.
 */
export async function collectTurnImageDataUrls(
  current: MessageAttachment[] | undefined,
  history: ChatMessage[],
  storageUri?: vscode.Uri
): Promise<{ urls: string[]; fromCurrent: number; fromHistory: number }> {
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = async (
    att: MessageAttachment | undefined,
    url: string | undefined
  ): Promise<void> => {
    if (!isUsableImageDataUrl(url) || urls.length >= MAX_TURN_IMAGES) {
      return;
    }
    const key = imageDedupKey(att, url);
    if (seen.has(key) || seen.has(url.slice(-96))) {
      return;
    }
    seen.add(key);
    seen.add(url.slice(-96));
    urls.push(url);
  };
  for (const att of current || []) {
    if (!attachmentLooksLikeImage(att)) {
      continue;
    }
    await push(att, await attachmentPreviewDataUrl(att, storageUri));
  }
  const fromCurrent = urls.length;
  for (const msg of history) {
    if (msg.role !== "user") {
      continue;
    }
    for (const att of msg.attachments || []) {
      if (!attachmentLooksLikeImage(att)) {
        continue;
      }
      await push(att, await attachmentPreviewDataUrl(att, storageUri));
    }
    if (!Array.isArray(msg.content)) {
      continue;
    }
    for (const part of msg.content) {
      if (!part || typeof part !== "object" || part.type !== "image_url") {
        continue;
      }
      const url = String(
        (part as { image_url?: { url?: string } }).image_url?.url || ""
      ).trim();
      await push(undefined, url);
    }
  }
  return {
    urls,
    fromCurrent,
    fromHistory: Math.max(0, urls.length - fromCurrent),
  };
}

function historyVisionNudge(lang: "en" | "ru"): string {
  return lang === "ru"
    ? "К этому сообщению снова приложены изображения из более ранних реплик чата. Если вопрос про картинку — смотри их, не выдумывай другую сцену."
    : "Images from earlier in this conversation are attached again. If the question refers to a picture, use those images; do not invent a different scene.";
}

/** Follow-up like «что на скрине слева?» — not «какая версия у проекта». */
export function userQuestionRefersToPriorImages(text: string): boolean {
  return /картинк|изображен|скрин(?:шот)?|вложен|макет|на фото|это фото|аттач|attachments?|screenshots?|mockups?|\bimages?\b|\bpictures?\b|\bphotos?\b|\bdiagrams?\b/i.test(
    String(text || "")
  );
}

/** Ask / Plan / readonly custom modes never edit — see `src/modes.ts`. */
function isReadonlyModeId(modeId: string): boolean {
  return isReadonlyPolicy(getModeById(modeId).tools);
}

/** One line about MCP servers that are still connecting (`pendingMcpServers`). */
export function buildPendingMcpNote(
  serverNames: string[],
  lang: string = "ru"
): string {
  const names = [
    ...new Set(
      serverNames.map((name) => String(name || "").trim()).filter(Boolean)
    ),
  ];
  if (!names.length) {
    return "";
  }
  const list = names.join(", ");
  return lang === "ru"
    ? `# MCP-серверы подключаются\nЕщё подключаются: ${list}. Их инструменты появятся прямо в этом ходе — если задача их требует, дождись их и вызови, а не сообщай, что доступа нет.`
    : `# MCP servers still connecting\nStill connecting: ${list}. Their tools land during this turn — if the task needs them, wait and call them rather than reporting them unavailable.`;
}

export async function buildPiTurnPrompt(
  input: PiTurnPromptInput
): Promise<PiTurnPromptResult> {
  const config = getConfig();
  const lang = resolveUiLanguage(config.language);
  const model = String(input.model || "");

  const [imageBundle, inlined, specialMentions] = await Promise.all([
    collectTurnImageDataUrls(
      input.attachments,
      input.history,
      input.storageUri
    ),
    buildInlinedAttachmentsPrompt(
      input.userText,
      input.attachments,
      input.storageUri
    ),
    buildSpecialMentionsPrompt(String(input.userText || "")),
  ]);

  const currentImageUrls = imageBundle.urls.slice(0, imageBundle.fromCurrent);
  const currentHasImage = currentImageUrls.length > 0;
  const modelSeesImages = resolveModelSupportsVision(model);
  // Flash-tier accepts pixels but invents UI content — describe via helper.
  const needsVisionHelper = resolveModelNeedsVisionHelper(model);
  let imageDataUrls = imageBundle.urls;

  let prompt = String(input.userText || "").trim();
  if (inlined.text) {
    prompt = prompt ? `${prompt}\n\n${inlined.text}` : inlined.text;
  }
  // Special @problems / @terminal / @url mentions inject live snapshots.
  if (specialMentions) {
    prompt = prompt ? `${prompt}\n\n${specialMentions}` : specialMentions;
  }

  // IDE context (active file, tabs, git status, diagnostics) — skip when the
  // turn is about images, when the message is trivial («тут?»), and slim it on
  // follow-ups of a live session.
  const followUpContextMode = input.reusedSession
    ? config.turnContext.followUps
    : "full";
  const turnContext =
    currentHasImage ||
    input.skipTurnContext ||
    followUpContextMode === "none"
      ? ""
      : await buildTurnContextBlock({
          skipActiveFilePrefetch: activeFileAlreadyInlined(inlined.paths),
          lastAgentEditedPaths: input.lastAgentEditedPaths,
          chatId: input.chatId,
          slim: followUpContextMode === "slim",
        });
  if (turnContext) {
    prompt = prompt ? `${prompt}\n\n${turnContext}` : turnContext;
  }
  // MCP servers that are still connecting: their tools land mid-turn (the
  // transport announces them). Without this line the model reports the server
  // as unavailable and gives up instead of waiting for the tools.
  const mcpNote = buildPendingMcpNote(input.pendingMcpServers || [], lang);
  if (mcpNote) {
    prompt = prompt ? `${prompt}\n\n${mcpNote}` : mcpNote;
  }
  if (!prompt) {
    prompt = "Look at the attached image(s) and answer.";
  }

  if (needsVisionHelper) {
    const describeHistoryFollowUp =
      !currentHasImage &&
      imageBundle.fromHistory > 0 &&
      userQuestionRefersToPriorImages(String(input.userText || ""));
    const describeUrls = currentHasImage
      ? currentImageUrls
      : describeHistoryFollowUp
        ? imageBundle.urls
        : [];
    if (describeUrls.length) {
      input.onStep?.({
        stepId: "vision-helper",
        kind: "tool",
        name: "vision",
        status: "running",
        argsPreview: model,
      });
      try {
        const helper = await describeChatImagesForMainModel({
          imageDataUrls: describeUrls,
          userQuestion: String(input.userText || "").trim(),
          chatModelId: model,
          signal: input.signal,
        });
        input.onStep?.({
          stepId: "vision-helper",
          kind: "tool",
          name: "vision",
          status: helper.text ? "done" : "error",
          argsPreview: helper.visionModelId || model,
          resultPreview: (helper.text || "").slice(0, 400),
          text: helper.description || undefined,
        });
        if (helper.text) {
          prompt = `${helper.text}\n\n${prompt}`;
          // Helper description is the source of truth — drop raw pixels so
          // flash-tier cannot invent content from a half-readable screenshot.
          imageDataUrls = [];
        } else if (!modelSeesImages) {
          imageDataUrls = [];
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        input.onStep?.({
          stepId: "vision-helper",
          kind: "tool",
          name: "vision",
          status: "error",
          resultPreview: message.slice(0, 400),
        });
        if (!modelSeesImages) {
          imageDataUrls = [];
        }
      }
    } else if (!modelSeesImages) {
      imageDataUrls = [];
    }
  }

  prompt = appendFigmaRuntimeNudge(prompt);
  if (input.figmaConnectFailed) {
    const note = harborFigmaUnavailableNoteForLanguage(lang);
    prompt = prompt ? `${prompt}\n\n${note}` : note;
  }
  // Per-turn nudges — same gates as the host rules.
  const harborModeId = String(input.agentMode || "agent").toLowerCase();
  const enableTodoTool = harborModeId !== "ask";
  const verifyRulesEnabled =
    harborModeId !== "ask" &&
    harborModeId !== "plan" &&
    !isReadonlyModeId(harborModeId);
  prompt = appendVerifyRuntimeNudge(
    prompt,
    verifyRulesEnabled && needsVerifyNudge(input.userText || ""),
    lang
  );
  prompt = appendSubagentsRuntimeNudge(
    prompt,
    config.subagents.enabled !== false,
    lang
  );
  // Vision-inspect rules ride in the append system prompt
  // (`harborVisionInspectRulesForLanguage`, same `needsVisionHelper` gate),
  // so no per-turn copy here.
  prompt = appendTodoRuntimeNudge(
    prompt,
    enableTodoTool && needsPlanCard(input.userText || ""),
    lang,
    harborModeId
  );
  if (
    !needsVisionHelper &&
    modelSeesImages &&
    imageBundle.fromHistory > 0 &&
    !currentHasImage
  ) {
    prompt = `${historyVisionNudge(lang)}\n\n${prompt}`;
  }

  return {
    prompt,
    imageDataUrls,
    images: imageDataUrls
      .map(imageDataUrlToPiImage)
      .filter((image): image is PiImageContent => Boolean(image)),
    modelSeesImages,
  };
}
