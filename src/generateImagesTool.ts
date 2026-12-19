/**
 * Harbor extraTool: `generate_images` (PI-Desktop GenerateImages parity) —
 * one call to an OpenAI-compatible `POST /images/generations` endpoint, the
 * result is saved under `<workspace>/.harbor/generated/` and reported back with
 * a path. Declared only when `agentPanel.images.endpoint` is configured.
 *
 * The panel renders a thumbnail from the step payload (`text` = data URL) and
 * an «open file» button; the thumbnail is included only while it is small
 * enough to persist in the chat snapshot.
 */
import * as fs from "fs";
import * as path from "path";
import type { AgentStepEvent } from "./agentSteps";
import { emitTodoStep } from "./todoStepContext";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const GEN_IMAGES_TOOL = "generate_images";
/** Stable stepId — one image card per call, upserted by name. */
export const GEN_IMAGES_STEP_ID = "generate-images";
/** Thumbnail payload cap for the persisted step (base64 chars). */
const THUMB_LIMIT = 300_000;
/** Per-request socket timeout — the tool budget (`timeoutMs`) stays 120 s. */
const REQUEST_TIMEOUT_MS = 110_000;
const IMAGE_DOWNLOAD_TIMEOUT_MS = 60_000;
/** Hard caps on buffered response bodies (DoS guard). */
const API_MAX_BODY_BYTES = 10 * 1024 * 1024;
const IMAGE_MAX_BODY_BYTES = 20 * 1024 * 1024;

export interface GenerateImagesConfig {
  /** OpenAI-compatible endpoint (…/images/generations). */
  endpoint: string;
  apiKey?: string;
  model: string;
  size: string;
}

export interface GenerateImagesResult {
  path: string;
  bytes: number;
  /** `data:` URL for a small result — the panel thumbnail. */
  dataUrl?: string;
  prompt: string;
}

/** Build the request body: prompt + model + size (+ n for the count). */
export function buildImageRequest(
  input: { prompt?: unknown; size?: unknown },
  config: GenerateImagesConfig
): Record<string, unknown> {
  const prompt = String(input.prompt || "").trim();
  return {
    prompt: prompt.slice(0, 4000),
    model: config.model || "gpt-image-1",
    n: 1,
    size: String(input.size || config.size || "1024x1024"),
  };
}

function pickImageData(json: any): { base64?: string; url?: string } {
  const item = json && Array.isArray(json.data) ? json.data[0] : undefined;
  if (!item) {
    return {};
  }
  return {
    base64: typeof item.b64_json === "string" ? item.b64_json : undefined,
    url: typeof item.url === "string" ? item.url : undefined,
  };
}

function mb(bytes: number): string {
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}

/**
 * Read a response body with a hard byte cap while streaming (DoS guard):
 * Content-Length is honored when present and the stream is dropped as soon as
 * the cap is exceeded. Exported for tests.
 */
export async function readBodyCapped(
  response: Response,
  maxBytes: number,
  label: string
): Promise<Buffer> {
  const declared = Number(
    response.headers && typeof response.headers.get === "function"
      ? response.headers.get("content-length")
      : NaN
  );
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`${label} is larger than ${mb(maxBytes)}`);
  }
  const body = response.body;
  if (!body) {
    // Non-streaming stub / environment: buffer once and cap afterwards.
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new Error(`${label} is larger than ${mb(maxBytes)}`);
    }
    return buffer;
  }
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const chunk = Buffer.from(value);
    size += chunk.length;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`${label} is larger than ${mb(maxBytes)}`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function saveImage(
  workspaceRoot: string,
  prompt: string,
  bytes: Buffer
): string {
  const dir = path.join(workspaceRoot, ".harbor", "generated");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const slug =
    prompt
      .toLowerCase()
      .replace(/[^a-z0-9а-я]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "image";
  const ext = bytes.length > 8 && bytes[0] === 0x89 ? "png" : "jpg";
  const file = path.join(dir, `${stamp}-${slug}.${ext}`);
  // Write-then-rename: a failed write never leaves a partial image behind.
  const tmp = `${file}.part`;
  try {
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // already gone
    }
    throw error;
  }
  return file;
}

/**
 * Call the endpoint and save the image. Exported for tests: `fetchImpl` is
 * injectable, `workspaceRoot` decides where the file lands.
 */
export async function generateImage(
  input: { prompt?: unknown; size?: unknown },
  config: GenerateImagesConfig,
  workspaceRoot: string,
  fetchImpl: typeof fetch = fetch
): Promise<GenerateImagesResult> {
  const prompt = String(input.prompt || "").trim();
  if (!prompt) {
    throw new Error("generate_images: empty prompt");
  }
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (config.apiKey) {
    headers.authorization = `Bearer ${config.apiKey}`;
  }
  const response = await fetchImpl(config.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(buildImageRequest({ ...input, prompt }, config)),
    // Abort the socket too — a tool-level timeout alone never kills the request.
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const raw = (
    await readBodyCapped(response, API_MAX_BODY_BYTES, "generate_images: API response")
  ).toString("utf8");
  if (!response.ok) {
    throw new Error(
      `generate_images: HTTP ${response.status} ${response.statusText}: ${raw.slice(0, 300)}`
    );
  }
  let json: any;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("generate_images: response is not JSON");
  }
  const { base64, url } = pickImageData(json);
  let bytes: Buffer;
  if (base64) {
    bytes = Buffer.from(base64, "base64");
  } else if (url) {
    const image = await fetchImpl(url, {
      signal: AbortSignal.timeout(IMAGE_DOWNLOAD_TIMEOUT_MS),
    });
    if (!image.ok) {
      throw new Error(`generate_images: image download failed (${image.status})`);
    }
    bytes = await readBodyCapped(image, IMAGE_MAX_BODY_BYTES, "generate_images: image download");
  } else {
    throw new Error("generate_images: no image in the response");
  }
  if (bytes.length > IMAGE_MAX_BODY_BYTES) {
    throw new Error(`generate_images: image is larger than ${mb(IMAGE_MAX_BODY_BYTES)}`);
  }
  const file = saveImage(workspaceRoot, prompt, bytes);
  const dataUrl = base64 && base64.length <= THUMB_LIMIT
    ? `data:image/png;base64,${base64}`
    : undefined;
  return { path: file, bytes: bytes.length, dataUrl, prompt };
}

export function createGenerateImagesTool(
  createTool: CreateTool,
  config: GenerateImagesConfig,
  workspaceRoot: string
): unknown {
  return createTool({
    name: GEN_IMAGES_TOOL,
    description:
      "Generate an image from a text prompt and save it to .harbor/generated/ " +
      "in the workspace. Returns the file path. Use for illustrations, banners " +
      "and diagrams when the user asks for a picture.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "What to draw (up to 4000 chars).",
        },
        size: {
          type: "string",
          description: "Optional size, e.g. 1024x1024 (defaults to the setting).",
        },
      },
      required: ["prompt"],
    },
    execute: async (input: unknown) => {
      const params = (input || {}) as { prompt?: unknown; size?: unknown };
      try {
        const result = await generateImage(params, config, workspaceRoot);
        const event: AgentStepEvent = {
          stepId: GEN_IMAGES_STEP_ID,
          kind: "tool",
          name: GEN_IMAGES_TOOL,
          status: "done",
          argsPreview: String(params.prompt || "").trim().slice(0, 120),
          text: result.dataUrl,
          resultPreview: result.path,
        };
        emitTodoStep(event);
        return `Image saved to ${result.path} (${result.bytes} bytes).`;
      } catch (error) {
        const message = String((error && (error as Error).message) || error);
        emitTodoStep({
          stepId: GEN_IMAGES_STEP_ID,
          kind: "tool",
          name: GEN_IMAGES_TOOL,
          status: "error",
          argsPreview: String(params.prompt || "").trim().slice(0, 120),
          resultPreview: message,
        });
        return `generate_images failed: ${message}`;
      }
    },
    timeoutMs: 120_000,
  });
}
