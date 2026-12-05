/**
 * Harbor extraTool: `fetch_web_content` — fetch a public web page and return it
 * as plain text (same contract as the previous host's built-in of the same name).
 *
 * Uses `harborFetch` so corporate TLS policy applies; SSRF guard mirrors
 * `http_request`: only http(s) URLs, no credentials in the URL, size-capped
 * body. HTML is reduced to readable text (scripts/styles dropped, block tags
 * become line breaks) — enough for docs and blog posts, not a DOM API.
 */
import { harborFetch } from "./tlsPolicy";

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const FETCH_WEB_CONTENT_TOOL = "fetch_web_content";

const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_FETCH_TEXT_CHARS = 40_000;
const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * HTML → readable text: drop script/style/head noise, turn block tags into
 * breaks, strip the remaining tags and collapse blank runs. Exported for tests.
 */
export function htmlToText(html: string): string {
  const text = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<\s*(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
      " "
    )
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(
      /<\s*\/\s*(p|div|section|article|header|footer|li|tr|h[1-6]|pre|blockquote|table|ul|ol)\s*>/gi,
      "\n"
    )
    .replace(/<[^>]+>/g, " ")
    .replace(/ /gi, " ")
    .replace(new RegExp(String.fromCharCode(38) + "amp;", "gi"), String.fromCharCode(38))
    .replace(new RegExp(String.fromCharCode(38) + "lt;", "gi"), "<")
    .replace(new RegExp(String.fromCharCode(38) + "gt;", "gi"), ">")
    .replace(new RegExp(String.fromCharCode(38) + "quot;", "gi"), "\"")
    .replace(new RegExp(String.fromCharCode(38) + "#(?:39|x27);", "gi"), "'")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
  return text.length > MAX_FETCH_TEXT_CHARS
    ? `${text.slice(0, MAX_FETCH_TEXT_CHARS)}\n…(truncated)`
    : text;
}

function validateWebUrl(raw: unknown): string | undefined {
  const value = String(raw || "").trim();
  if (!value) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  if (parsed.username || parsed.password) {
    return undefined;
  }
  return parsed.toString();
}

export function createFetchWebContentTool(createTool: CreateTool): unknown {
  return createTool({
    name: FETCH_WEB_CONTENT_TOOL,
    description:
      "Fetch a public web page and return it as plain text. Use for documentation, " +
      "changelogs or articles the user points at; for JSON APIs the agent changed, " +
      "use http_request instead.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "http(s) URL of the page to read.",
        },
      },
      required: ["url"],
    },
    timeoutMs: DEFAULT_TIMEOUT_MS,
    execute: async (input: unknown) => {
      const url = validateWebUrl((input as { url?: unknown } | null)?.url);
      if (!url) {
        return "fetch_web_content: нужен корректный http(s) URL (поле `url`).";
      }
      try {
        const response = await harborFetch(url, {
          method: "GET",
          redirect: "follow",
          signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
        });
        if (!response.ok) {
          return `fetch_web_content: HTTP ${response.status} ${response.statusText}`;
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        const body = buffer.subarray(0, MAX_BODY_BYTES).toString("utf8");
        const contentType = String(response.headers.get("content-type") || "");
        const text = /html|xml/.test(contentType) || /^\s*</.test(body)
          ? htmlToText(body)
          : body;
        return text.trim() || "(пустая страница)";
      } catch (error) {
        return `fetch_web_content: не удалось загрузить страницу (${
          error instanceof Error ? error.message : String(error)
        })`;
      }
    },
  });
}
