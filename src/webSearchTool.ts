/**
 * Harbor extraTool: `web_search` — search the public web via the DuckDuckGo
 * HTML endpoint and return titles / URLs / snippets. Complements
 * `fetch_web_content`, which needs a URL to read: search first, then fetch the
 * promising results.
 *
 * The real request path uses `harborFetch` so corporate TLS policy applies,
 * exactly like `fetch_web_content` (https only, timeout, bounded response read).
 * `harborFetch` is required lazily: the tlsPolicy module chain pulls in
 * `vscode`, and this tool must stay pure Node so tests can import it without a
 * stub. The result list is parsed with regexes (no DOM API) — `parseDdgResults`
 * is exported for tests.
 */

type CreateTool = (config: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: unknown, context: unknown) => Promise<unknown>;
  timeoutMs?: number;
}) => unknown;

export const WEB_SEARCH_TOOL = "web_search";

const DDG_HTML_ENDPOINT = "https://html.duckduckgo.com/html/";
const MAX_BODY_BYTES = 1 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_LIMIT = 8;
const MIN_QUERY_CHARS = 2;
const MAX_QUERY_CHARS = 200;
const TITLE_MAX_CHARS = 120;
const SNIPPET_MAX_CHARS = 300;

/**
 * Decode the handful of HTML entities DDG emits (ampersand sequences last:
 * ampersand is the escape character, so it must not be re-decoded). Built with
 * String.fromCharCode(38) like fetch_web_content's htmlToText — literal entity
 * text does not survive authoring.
 */
function decodeEntities(text: string): string {
  const amp = String.fromCharCode(38);
  return String(text || "")
    .replace(new RegExp(amp + "nbsp;", "gi"), " ")
    .replace(new RegExp(amp + "lt;", "gi"), "<")
    .replace(new RegExp(amp + "gt;", "gi"), ">")
    .replace(new RegExp(amp + "quot;", "gi"), "\"")
    .replace(new RegExp(amp + "#(?:39|x27);", "gi"), "'")
    .replace(new RegExp(amp + "amp;", "gi"), amp);
}

/** HTML fragment → plain text: drop tags, decode entities, collapse whitespace. */
function textFromHtml(html: string): string {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** Get one attribute value from a raw start-tag body (double/single quotes). */
function getAttr(attrs: string, name: string): string | undefined {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`,
    "i"
  ).exec(attrs);
  if (!match) {
    return undefined;
  }
  const value =
    match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3];
  return value || undefined;
}

/** Whether the class attribute contains the given class token. */
function hasClass(attrs: string, className: string): boolean {
  const value = getAttr(attrs, "class") || "";
  return value.split(/\s+/).some((token) => token === className);
}

/**
 * Resolve a result href to its real http(s) URL. DDG wraps targets in
 * `//duckduckgo.com/l/?uddg=<encoded>` redirect links — decode the `uddg`
 * parameter. Ads and page chrome link elsewhere (`y.js`, `javascript:`, …):
 * those are dropped along with every non-http(s) target. Exported for tests.
 */
export function resolveResultUrl(href: string): string | undefined {
  const cleaned = decodeEntities(String(href || "").trim());
  if (!cleaned) {
    return undefined;
  }
  const redirect = /[?&]uddg=([^&]*)/i.exec(cleaned);
  let candidate = cleaned;
  if (redirect) {
    try {
      candidate = decodeURIComponent(redirect[1]);
    } catch {
      candidate = redirect[1];
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate, "https://duckduckgo.com/");
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  // Without a `uddg` redirect, DuckDuckGo links are page chrome, not results.
  if (!redirect && /(^|\.)duckduckgo\.com$/i.test(parsed.hostname)) {
    return undefined;
  }
  return parsed.toString();
}

/** First `result__snippet` element in the window → plain text (300 chars max). */
function extractSnippet(windowHtml: string): string {
  const match = /<(\w+)\b[^>]*class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/\1\s*>/i.exec(
    windowHtml
  );
  return match ? textFromHtml(match[2]).slice(0, SNIPPET_MAX_CHARS) : "";
}

/**
 * DuckDuckGo HTML results → `{ title, url, snippet }[]` in page order.
 * Walks `result__a` anchors in document order: the href carries the real URL in
 * the `uddg` redirect parameter, the title is the anchor text and the snippet is
 * the first `result__snippet` element before the next result. Ads (marked with
 * `result--ad` on the result wrapper), non-http(s) targets and duplicate URLs
 * are dropped; `limit` caps the result count. Exported for tests.
 */
export function parseDdgResults(
  html: string,
  limit: number
): Array<{ title: string; url: string; snippet: string }> {
  const source = String(html || "");
  const max = Math.max(0, Math.floor(Number(limit)) || 0);
  const results: Array<{ title: string; url: string; snippet: string }> = [];
  if (max === 0) {
    return results;
  }
  // Pass 1: collect the result anchors in document order.
  const anchors: Array<{ start: number; end: number; attrs: string; titleHtml: string }> = [];
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(source)) !== null) {
    const attrs = match[1] || "";
    if (hasClass(attrs, "result__a")) {
      anchors.push({
        start: match.index,
        end: anchorRe.lastIndex,
        attrs,
        titleHtml: match[2] || "",
      });
    }
  }
  // Pass 2: resolve each result. The wrapper block of a result sits between the
  // previous result anchor and this one — an ad wrapper is marked `result--ad`.
  // Snippets are looked up only before the next result anchor so a result
  // without a snippet never borrows its neighbour's.
  const seen = new Set<string>();
  for (let i = 0; i < anchors.length; i += 1) {
    const anchor = anchors[i];
    const segment = source.slice(i === 0 ? 0 : anchors[i - 1].end, anchor.start);
    if (/result--ad|data-vertical="ad"/i.test(segment)) {
      continue;
    }
    const url = resolveResultUrl(getAttr(anchor.attrs, "href") || "");
    if (!url || seen.has(url)) {
      continue;
    }
    const title = textFromHtml(anchor.titleHtml).slice(0, TITLE_MAX_CHARS);
    if (!title) {
      continue;
    }
    const nextStart = i + 1 < anchors.length ? anchors[i + 1].start : source.length;
    seen.add(url);
    results.push({
      title,
      url,
      snippet: extractSnippet(source.slice(anchor.end, nextStart)),
    });
    if (results.length >= max) {
      break;
    }
  }
  return results;
}

/**
 * Read at most `maxBytes` of a response body while streaming (DoS guard), the
 * same contract as `fetch_web_content`'s helper — kept local so this module
 * stays pure Node.
 */
async function readBodyCapped(response: Response, maxBytes: number): Promise<string> {
  const body = response.body;
  if (!body) {
    // Non-streaming stub / environment: buffer once and cap afterwards.
    return Buffer.from(await response.arrayBuffer())
      .subarray(0, maxBytes)
      .toString("utf8");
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
      chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)));
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Real request path: `harborFetch` keeps the corporate TLS policy. */
function harborPolicyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  // Lazy require on purpose: `./tlsPolicy` → `./config` → `vscode`, and this
  // module must load in pure Node (tests) without a stub.
  const { harborFetch } = require("./tlsPolicy") as { harborFetch: typeof fetch };
  return harborFetch(input, init);
}

function normalizeLimit(raw: unknown): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(10, Math.max(1, Math.floor(value)));
}

export function createWebSearchTool(
  createTool: CreateTool,
  options?: { fetchImpl?: typeof fetch }
): unknown {
  return createTool({
    name: WEB_SEARCH_TOOL,
    description:
      "Search the public web and return titles, URLs and short snippets. Use for " +
      "current facts, docs, versions or anything the workspace does not contain. " +
      "Complements fetch_web_content, which needs a specific URL to read: search " +
      "first, then fetch the most promising URLs with fetch_web_content.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: `Search query (${MIN_QUERY_CHARS}-${MAX_QUERY_CHARS} characters).`,
          minLength: MIN_QUERY_CHARS,
          maxLength: MAX_QUERY_CHARS,
        },
        limit: {
          type: "integer",
          description: `Maximum number of results to return (1-10, default ${DEFAULT_LIMIT}).`,
          minimum: 1,
          maximum: 10,
          default: DEFAULT_LIMIT,
        },
      },
      required: ["query"],
    },
    timeoutMs: DEFAULT_TIMEOUT_MS,
    execute: async (input: unknown) => {
      const query = String((input as { query?: unknown } | null)?.query ?? "").trim();
      if (query.length < MIN_QUERY_CHARS || query.length > MAX_QUERY_CHARS) {
        return `web_search: нужен поисковый запрос длиной от ${MIN_QUERY_CHARS} до ${MAX_QUERY_CHARS} символов (поле \`query\`).`;
      }
      const limit = normalizeLimit((input as { limit?: unknown } | null)?.limit);
      const doFetch = options?.fetchImpl ?? harborPolicyFetch;
      try {
        const response = await doFetch(
          `${DDG_HTML_ENDPOINT}?q=${encodeURIComponent(query)}`,
          {
            method: "GET",
            redirect: "follow",
            signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
            headers: {
              accept: "text/html",
              // The endpoint serves a bot-check page to bare client UAs.
              "user-agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
            },
          }
        );
        if (!response.ok) {
          return `web_search: HTTP ${response.status} ${response.statusText} — возможно, поиск DuckDuckGo заблокирован в корпоративной сети.`;
        }
        const html = await readBodyCapped(response, MAX_BODY_BYTES);
        const items = parseDdgResults(html, limit);
        if (!items.length) {
          return "web_search: по запросу ничего не найдено — попробуйте уточнить или переформулировать запрос.";
        }
        return items
          .map((item, index) => `${index + 1}. ${item.title}\n   ${item.url}\n   ${item.snippet}`)
          .join("\n");
      } catch (error) {
        return `web_search: не удалось выполнить поиск (${
          error instanceof Error ? error.message : String(error)
        }) — возможно, поиск DuckDuckGo заблокирован в корпоративной сети; проверьте доступ к ${DDG_HTML_ENDPOINT}`;
      }
    },
  });
}
