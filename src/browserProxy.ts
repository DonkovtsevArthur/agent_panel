/**
 * Локальный прокси-аннотатор для вкладки «Браузер» в Harbor Desktop.
 *
 * Зачем: страницы на `http://localhost:<port>` открываются во iframe, чужом
 * для origin оболочки (`tauri://localhost` в Tauri, `http://127.0.0.1:<ui>` в
 * браузерном режиме), поэтому родитель не может ни прочитать DOM, ни внедрить
 * туда скрипт. Прокси отдаёт целевую страницу на отдельном локальном порту
 * (целый origin → root-relative пути, Vite-импорты, WebSocket HMR работают),
 * внедряет в HTML `annotatorScript` и снимает заголовки, мешающие встраиванию.
 *
 * Живёт в Node-хосте: и в Tauri-sidecar (`src/sidecarMain.ts`), и в
 * браузерном сервере (`src/desktopHost/server.ts`) через RPC `browser.proxy`.
 */
import * as http from "http";
import * as https from "https";
import * as net from "net";
import * as tls from "tls";
import { BROWSER_ANNOTATOR_SCRIPT } from "./annotatorScript";

export interface BrowserProxyInfo {
  /** Origin прокси, например `http://127.0.0.1:51234`. */
  origin: string;
  /** Origin целевой страницы, например `http://localhost:3000`. */
  targetOrigin: string;
}

const ANNOTATOR_PATH = "/__harbor/annotator.js";

/** Прокси обслуживает только loopback-страницы (`localhost`, `127.*`, `[::1]`). */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "[::1]") return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

/** Можно ли открыть URL через прокси-аннотатор. */
export function browserProxySupported(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}

const running = new Map<string, Promise<BrowserProxyInfo>>();

/** Поднять (или переиспользовать) прокси для origin указанного URL. */
export function ensureBrowserProxy(rawUrl: string): Promise<BrowserProxyInfo> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return Promise.reject(new Error("Некорректный адрес страницы."));
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return Promise.reject(new Error("Прокси поддерживает только HTTP и HTTPS."));
  }
  if (!isLoopbackHost(url.hostname)) {
    return Promise.reject(new Error("Комментарии доступны только для страниц на localhost."));
  }
  const targetOrigin = url.origin;
  const existing = running.get(targetOrigin);
  if (existing) return existing;
  const created = startProxy(url).catch((error: unknown) => {
    running.delete(targetOrigin);
    throw error;
  });
  running.set(targetOrigin, created);
  return created;
}

/** Остановить все прокси (тесты / завершение процесса). */
export async function stopBrowserProxies(): Promise<void> {
  const entries = [...running.values()];
  running.clear();
  for (const entry of entries) {
    try {
      const info = await entry;
      const record = servers.get(info.origin);
      servers.delete(info.origin);
      if (record) {
        for (const socket of record.sockets) socket.destroy();
        record.sockets.clear();
        for (const upstream of record.upstreams) upstream.destroy();
        record.upstreams.clear();
        record.agent.destroy();
        await new Promise<void>((resolve) => {
          record.server.close(() => resolve());
          record.server.closeAllConnections?.();
        });
      }
    } catch {
      /* прокси не поднялся — закрывать нечего */
    }
  }
}

type ProxyRecord = {
  server: http.Server;
  sockets: Set<net.Socket>;
  /** Апстримы WebSocket-туннелей (их не отслеживает серверный `connection`). */
  upstreams: Set<net.Socket>;
  agent: http.Agent;
};

const servers = new Map<string, ProxyRecord>();

function rewriteLocation(value: string, targetOrigin: string, proxyOrigin: string): string {
  if (value.startsWith(targetOrigin)) return proxyOrigin + value.slice(targetOrigin.length);
  return value;
}

function rewriteSetCookie(value: string | string[]): string | string[] {
  const list = Array.isArray(value) ? value : [value];
  const out = list.map((cookie) =>
    cookie
      .replace(/;\s*Domain=[^;]*/gi, "")
      .replace(/;\s*Secure(?=;|$)/gi, ""),
  );
  return Array.isArray(value) ? out : out[0];
}

/** Внедрить скрипт-аннотатор и переписать абсолютные ссылки на целевой origin. */
export function injectAnnotator(html: string, targetOrigin: string, proxyOrigin: string): string {
  let out = html.replace(
    /\b(src|href|action|poster|data-src)\s*=\s*(["'])([^"']*)\2/gi,
    (whole, attr: string, quote: string, value: string) => {
      if (!value.startsWith(targetOrigin)) return whole;
      return `${attr}=${quote}${proxyOrigin}${value.slice(targetOrigin.length)}${quote}`;
    },
  );
  const tag = `<script src="${ANNOTATOR_PATH}"></script>`;
  if (/<head(\s[^>]*)?>/i.test(out)) {
    out = out.replace(/<head(\s[^>]*)?>/i, (open) => `${open}${tag}`);
    return out;
  }
  if (/<html(\s[^>]*)?>/i.test(out)) {
    out = out.replace(/<html(\s[^>]*)?>/i, (open) => `${open}${tag}`);
    return out;
  }
  return `${tag}${out}`;
}

function startProxy(target: URL): Promise<BrowserProxyInfo> {
  const targetOrigin = target.origin;
  const secure = target.protocol === "https:";
  const targetPort = Number(target.port || (secure ? 443 : 80));
  const connectHost = target.hostname.replace(/^\[/, "").replace(/\]$/, "");
  const targetHostHeader = target.host;
  let proxyOrigin = "";
  const upstreamModule = secure ? https : http;
  const agent = secure ? new https.Agent({ keepAlive: true }) : new http.Agent({ keepAlive: true });
  const sockets = new Set<net.Socket>();
  const upstreams = new Set<net.Socket>();

  const rewriteReferer = (value: string): string => {
    if (!proxyOrigin) return value;
    return value.startsWith(proxyOrigin) ? targetOrigin + value.slice(proxyOrigin.length) : value;
  };

  const server = http.createServer((req, res) => {
    const rawUrl = req.url || "/";
    if (rawUrl === ANNOTATOR_PATH || rawUrl.startsWith(`${ANNOTATOR_PATH}?`)) {
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(BROWSER_ANNOTATOR_SCRIPT);
      return;
    }

    const headers: http.OutgoingHttpHeaders = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lower = name.toLowerCase();
      if (
        lower === "host" ||
        lower === "accept-encoding" ||
        lower === "origin" ||
        lower === "referer" ||
        lower === "connection" ||
        lower === "upgrade" ||
        lower === "proxy-connection"
      ) {
        continue;
      }
      headers[name] = value;
    }
    headers.host = targetHostHeader;
    headers["accept-encoding"] = "identity";
    if (req.headers.origin) headers.origin = targetOrigin;
    if (req.headers.referer) headers.referer = rewriteReferer(req.headers.referer);

    const upstream = upstreamModule.request(
      {
        host: connectHost,
        port: targetPort,
        method: req.method,
        path: rawUrl,
        headers,
        agent,
      },
      (upRes) => {
        const status = upRes.statusCode || 502;
        const contentType = String(upRes.headers["content-type"] || "");
        const encoding = String(upRes.headers["content-encoding"] || "").toLowerCase();
        const isHtml =
          req.method !== "HEAD" &&
          status === 200 &&
          /\btext\/html\b|\bapplication\/xhtml\+xml\b/i.test(contentType);
        const canInject = isHtml && (!encoding || encoding === "identity");

        const outHeaders: http.OutgoingHttpHeaders = {};
        for (const [name, value] of Object.entries(upRes.headers)) {
          if (value === undefined) continue;
          const lower = name.toLowerCase();
          if (
            lower === "content-security-policy" ||
            lower === "content-security-policy-report-only" ||
            lower === "x-frame-options" ||
            lower === "cross-origin-opener-policy" ||
            lower === "cross-origin-embedder-policy" ||
            lower === "cross-origin-resource-policy" ||
            lower === "strict-transport-security" ||
            lower === "permissions-policy" ||
            lower === "content-length" ||
            lower === "transfer-encoding" ||
            lower === "connection"
          ) {
            continue;
          }
          if (lower === "location" && typeof value === "string") {
            outHeaders[name] = rewriteLocation(value, targetOrigin, proxyOrigin);
            continue;
          }
          if (lower === "set-cookie") {
            outHeaders[name] = rewriteSetCookie(value);
            continue;
          }
          outHeaders[name] = value;
        }

        if (canInject) {
          const chunks: Buffer[] = [];
          upRes.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
          upRes.on("end", () => {
            const html = injectAnnotator(Buffer.concat(chunks).toString("utf8"), targetOrigin, proxyOrigin);
            const body = Buffer.from(html, "utf8");
            outHeaders["content-type"] = contentType || "text/html; charset=utf-8";
            outHeaders["content-length"] = String(body.length);
            res.writeHead(status, outHeaders);
            res.end(body);
          });
          return;
        }

        res.writeHead(status, outHeaders);
        upRes.pipe(res);
      },
    );
    upstream.on("error", (error) => {
      if (!res.headersSent) {
        res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
        res.end(`Прокси не смог открыть ${targetOrigin}: ${error.message}`);
        return;
      }
      res.destroy();
    });
    req.pipe(upstream);
  });

  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  server.on("upgrade", (req, socket, head) => {
    const rawUrl = req.url || "/";
    const upstream: net.Socket = secure
      ? tls.connect({
          host: connectHost,
          port: targetPort,
          servername: net.isIP(connectHost) === 0 ? connectHost : undefined,
        })
      : net.connect({ host: connectHost, port: targetPort });
    upstreams.add(upstream);
    socket.on("error", () => upstream.destroy());
    socket.on("close", () => upstream.destroy());
    upstream.on("error", () => socket.destroy());
    upstream.on("close", () => {
      upstreams.delete(upstream);
      socket.destroy();
    });

    const onConnect = () => {
      const lines = [`${req.method || "GET"} ${rawUrl} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        const value = req.rawHeaders[i + 1];
        const lower = name.toLowerCase();
        if (lower === "host") {
          lines.push(`Host: ${targetHostHeader}`);
          continue;
        }
        if (lower === "origin") {
          lines.push(`Origin: ${targetOrigin}`);
          continue;
        }
        if (lower === "referer") {
          lines.push(`Referer: ${rewriteReferer(value)}`);
          continue;
        }
        lines.push(`${name}: ${value}`);
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    };
    if (secure) (upstream as tls.TLSSocket).once("secureConnect", onConnect);
    else upstream.once("connect", onConnect);
  });

  return new Promise<BrowserProxyInfo>((resolve, reject) => {
    server.once("error", (error) => reject(error));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address !== "object") {
        reject(new Error("Не удалось определить порт прокси."));
        return;
      }
      proxyOrigin = `http://127.0.0.1:${address.port}`;
      servers.set(proxyOrigin, { server, sockets, upstreams, agent });
      resolve({ origin: proxyOrigin, targetOrigin });
    });
  });
}

/** Внутренности прокси — для юнит-тестов. */
export const browserProxyInternals = { injectAnnotator, rewriteSetCookie };
