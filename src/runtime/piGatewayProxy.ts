/**
 * Loopback proxy used by the Pi adapter (interim transport).
 *
 * Pi sends provider requests through `globalThis.fetch` and offers no hook for
 * a custom TLS agent, while Harbor's gateway uses an internal CA. This proxy
 * listens on 127.0.0.1, forwards to the real provider over HTTPS with the
 * pinned/NODE_EXTRA_CA_CERTS chain, injects a fresh key per request and retries
 * once on 401. Upstream sockets are pooled on keep-alive agents (one per trust
 * chain), so the TLS handshake runs once per pool instead of every request.
 * Pi then talks to plain HTTP on loopback.
 *
 * The listener is authenticated: `baseUrl` carries a one-shot random secret
 * path segment and every request must address `/<secret>/<api path>` — a
 * local process (or a browser tab POSTing at 127.0.0.1) that does not know the
 * secret gets a generic 404 and never reaches the provider key. Only a small
 * allowlist of chat API paths is forwarded (see `ALLOWED_API_PATHS`) and the
 * request body is buffered up to `MAX_BODY_BYTES`.
 *
 * Replaced on a later stage by a `globalThis.fetch` wrapper (see
 * docs/pi-runtime-spike.md §3.4).
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as https from "https";
import * as os from "os";
import * as path from "path";
import { isMiMoModelOrUrl, patchMiMoChatBody } from "../mimoOpenAiCompat";

export interface ProviderProxy {
  /**
   * Base URL to put into models.json: `http://127.0.0.1:<port>/<secret>`. The
   * secret path segment authenticates every request (the provider SDKs just
   * append their API path, e.g. `/chat/completions`, after it).
   */
  baseUrl: string;
  caSource?: string;
  close: () => Promise<void>;
}

export interface ProviderProxyOptions {
  /** Provider base URL, e.g. https://host/gennadiy/v1 */
  targetBase: string;
  /** Fresh credential for every request; `force` asks for a rotation. */
  getKey: (force: boolean) => Promise<string>;
  timeoutMs?: number;
  /** Diagnostics: one line per upstream attempt (bytes / ttfb / total). */
  log?: (line: string) => void;
  /**
   * Combined PEM bundle (`agentPanel.caBundlePath`): system CAs plus the
   * corporate root, so one file covers both public and internal hosts.
   */
  caBundlePath?: string;
  /** Advanced → «Validate TLS certificate»; mirrors the other Harbor clients. */
  rejectUnauthorized?: boolean;
}

const CA_CANDIDATES = [
  process.env.NODE_EXTRA_CA_CERTS,
  path.join(os.homedir(), ".harbor", "certs", "ca.pem"),
];

/**
 * A host that does not accept a TCP connection (VPN off, DNS dead) must fail
 * in seconds — Node/OS connect timeouts otherwise burn minutes, and Pi retries
 * the request several times on top of that.
 */
const CONNECT_TIMEOUT_MS = 10_000;

/**
 * Upstream keep-alive pool bounds: headroom for parallel turns (the connect
 * timeout clock starts when the request is created, so it must not cover a
 * queue wait) while keeping the number of idle gateway sockets small.
 */
const MAX_SOCKETS = 32;
const MAX_FREE_SOCKETS = 8;

/**
 * Hard cap on a proxied request body. The body is buffered (MiMo compat has to
 * rewrite JSON before forwarding), so buffering must stop at the cap: an
 * oversized upload gets 413 and its tail is discarded, never accumulated.
 */
const MAX_BODY_BYTES = 32 * 1024 * 1024;

/**
 * After the 413 the rest of the upload is drained (discarded, never buffered)
 * so the response can be delivered cleanly; a client that keeps streaming past
 * this drain budget is cut off outright.
 */
const MAX_OVERFLOW_DRAIN_BYTES = 8 * MAX_BODY_BYTES;

/**
 * API paths the loopback proxy forwards, after the secret segment is stripped.
 * Everything else is 404 — the proxy is a chat transport, not an open relay to
 * the provider with the user's key. Paths here are the ones Pi's provider SDKs
 * actually request against `baseUrl`:
 * - `/chat/completions` — openai-completions (OpenAI SDK `completions.create`);
 * - `/models` — OpenAI SDK model listing / provider availability probe;
 * - `/v1/chat/completions` — Pi's Mistral streaming path;
 * - `/v1/messages`, `/v1/messages/count_tokens` — anthropic-messages (Anthropic
 *   SDK `messages.create` / `countTokens`).
 */
const ALLOWED_API_PATHS: ReadonlySet<string> = new Set([
  "/chat/completions",
  "/models",
  "/v1/chat/completions",
  "/v1/messages",
  "/v1/messages/count_tokens",
]);

/** Collapse duplicate slashes so `<secret>//chat` routes like `<secret>/chat`. */
function normalizePathSlashes(pathname: string): string {
  return pathname.replace(/\/{2,}/g, "/");
}

function expandHome(p: string): string {
  return p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p;
}

/**
 * Trust chain for one host: the TOFU pin first, then the configured bundle,
 * then the environment / default Harbor CA. A missing file just falls through
 * to the next candidate (and finally to Node's default store).
 */
function loadCa(host: string, bundlePath?: string): { ca?: string; source?: string } {
  const pinned = path.join(os.homedir(), ".harbor", "certs", "pinned", `${host}.pem`);
  const candidates = [
    pinned,
    bundlePath ? expandHome(bundlePath.trim()) : "",
    ...CA_CANDIDATES,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const pem = fs.readFileSync(candidate, "utf8");
      if (pem.includes("BEGIN CERTIFICATE")) return { ca: pem, source: candidate };
    } catch {
      /* try next */
    }
  }
  return {};
}

/** Chain/verification failures a retry against the default store can fix. */
function isTrustChainError(error: unknown): boolean {
  const code = String((error as { code?: string } | undefined)?.code || "");
  const message = String((error as Error | undefined)?.message || "");
  return (
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    /unable to get local issuer certificate|self-signed certificate in certificate chain/i.test(
      message
    )
  );
}
 const describeError = (error: unknown): string => {
   const err = error as
     | (Error & { code?: string; errors?: ReadonlyArray<unknown> })
     | undefined;
   const own = String(err?.message || "").trim();
   if (own) return own;
   // Node ≥20 resolves `localhost` to IPv4+IPv6 and reports a refused
   // connection as an AggregateError with an EMPTY message — the code and the
   // per-address reasons live on the aggregate only. Surface them, or the 502
   // body and the `error=` log line would carry nothing useful.
   const code = String(err?.code || "").trim();
   const inner = (Array.isArray(err?.errors) ? err.errors : [])
     .map((entry) => {
       const e = entry as { code?: string; message?: string } | undefined;
       return String(e?.message || e?.code || "").trim();
     })
     .filter(Boolean);
   const parts = [code, ...inner].filter(Boolean);
   return [...new Set(parts)].join(": ") || "unknown upstream error";
 };

export function startProviderProxy(options: ProviderProxyOptions): Promise<ProviderProxy> {
  const target = new URL(options.targetBase);
  // Provider path prefix for the forward (e.g. `/gennadiy/v1`): no trailing
  // and no duplicate slashes, so request paths join onto it predictably.
  const targetPath = normalizePathSlashes(target.pathname.replace(/\/+$/, ""));
  // Per-proxy secret: the loopback port is guessable and any local process can
  // POST at 127.0.0.1, so the URL itself must carry a credential. 256 random
  // bits, fresh per proxy (per models.json rebuild), never logged.
  const secret = crypto.randomBytes(32).toString("hex");
  const secretPrefix = `/${secret}`;
  const { ca, source } = loadCa(target.hostname, options.caBundlePath);
  // Same switch the other Harbor clients honor (Advanced → Validate TLS).
  const rejectUnauthorized = options.rejectUnauthorized !== false;
  // Socket idle timeout: a hung gateway must fail the turn in minutes, not
  // after 10 — streaming resets it on every chunk, so only a silent upstream
  // trips it.
  const timeoutMs = options.timeoutMs ?? 180000;

  // TLS options live on the agents, not on each request: one keep-alive pool
  // per trust chain (the configured CA vs the default store), so a reused
  // socket never carries another chain's context and the handshake — along
  // with building the secure context — runs per pool, not per request.
  const poolOptions = {
    keepAlive: true,
    maxSockets: MAX_SOCKETS,
    maxFreeSockets: MAX_FREE_SOCKETS,
    rejectUnauthorized,
  };
  const caAgent = ca ? new https.Agent({ ...poolOptions, ca }) : undefined;
  const storeAgent = new https.Agent({ ...poolOptions });

  /**
   * Authenticate + allowlist one request URL. Returns the provider-relative
   * path to forward and the query string, or `undefined` when the request must
   * be rejected with the generic 404. Duplicate slashes are collapsed first so
   * both `<secret>/chat/completions` and `<secret>//chat/completions` (a naive
   * `baseUrl + "/" + path` join in a client) route the same way. The secret
   * must be a full path segment (`/<secret>/...`) — a longer segment that only
   * starts with the secret is not a match.
   */
  const routeRequest = (
    rawUrl: string
  ): { forwardPath: string; search: string } | undefined => {
    const queryIndex = rawUrl.search(/[?#]/);
    const rawPath = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex);
    const search = queryIndex === -1 ? "" : rawUrl.slice(queryIndex);
    const cleanPath = normalizePathSlashes(rawPath);
    if (cleanPath !== secretPrefix && !cleanPath.startsWith(`${secretPrefix}/`)) {
      return undefined;
    }
    const forwardPath = normalizePathSlashes(cleanPath.slice(secretPrefix.length)) || "/";
    if (!ALLOWED_API_PATHS.has(forwardPath)) return undefined;
    return { forwardPath, search };
  };

  /**
   * Uniform rejection (unknown secret, off-allowlist path, oversized body):
   * one generic response that reveals nothing — the same 404 whether the
   * secret is wrong or the path is, so the listener does not confirm its own
   * existence to a port-scanning process.
   *
   * `req.destroy()` runs only once the request has drained AND the response is
   * flushed: destroying mid-upload resets the socket (close with unread data),
   * and on macOS that discards a response still sitting unread in the client's
   * receive queue — the caller would see ECONNRESET instead of the status.
   * Keeping the socket alive until the drain also stops Node's own premature
   * `destroySoon()` for `connection: close` responses, which is the same RST.
   * The request body is discarded, never buffered, so a huge unauthorized
   * upload costs bandwidth, not memory.
   */
  const rejectRequest = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    status: number,
    message: string
  ): void => {
    if (res.destroyed) return;
    const body = Buffer.from(message, "utf8");
    res.shouldKeepAlive = true;
    res.writeHead(status, {
      "content-type": "text/plain",
      "content-length": body.length,
      connection: "keep-alive",
    });
    let flushed = false;
    let ended = req.readableEnded;
    const destroyWhenDone = (): void => {
      if (flushed && ended && !req.destroyed) req.destroy();
    };
    res.end(body, () => {
      flushed = true;
      destroyWhenDone();
    });
    req.on("end", () => {
      ended = true;
      destroyWhenDone();
    });
    req.resume();
  };

  const forward = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    upstreamPath: string,
    body: Buffer,
    isRetry: boolean
  ): void => {
    void (async () => {
      let key = "";
      try {
        key = await options.getKey(isRetry);
      } catch (error) {
        if (res.destroyed) return;
        res.writeHead(502, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: { message: describeError(error) },
          })
        );
        return;
      }
      if (res.destroyed) return;
      if (!key) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Нет API-ключа провайдера" } }));
        return;
      }

      const attempt = isRetry ? " retry" : "";
      let retriedWithoutCa = false;

      const sendAttempt = (useCustomCa: boolean): void => {
        if (res.destroyed) return;
        const t0 = Date.now();
        let ttfb: number | undefined;
        let status = 0;
        let logged = false;
        // One line per upstream attempt: separates gateway latency from the
        // turn's own preparation when a chat feels slow.
        const emit = (extra = ""): void => {
          if (logged) return;
          logged = true;
          options.log?.(
            `[proxy] ${req.method} ${upstreamPath} bytes=${body.length} ` +
              `status=${status || "?"} ttfb=${ttfb === undefined ? "-" : ttfb}ms ` +
              `total=${Date.now() - t0}ms${attempt}${extra ? ` ${extra}` : ""}`
          );
        };

        const upstream = https.request(
          {
            hostname: target.hostname,
            port: target.port || 443,
            path: upstreamPath,
            method: req.method,
            headers: {
              "content-type": req.headers["content-type"] || "application/json",
              accept: req.headers.accept || "application/json",
              authorization: `Bearer ${key}`,
              "content-length": body.length,
            },
            // Reuse a pooled socket for this trust chain; a fresh TLS
            // handshake happens only when the pool has no free socket.
            agent: useCustomCa && caAgent ? caAgent : storeAgent,
            timeout: timeoutMs,
          },
          (upstreamRes) => {
            ttfb = Date.now() - t0;
            status = upstreamRes.statusCode || 0;
            if (upstreamRes.statusCode === 401 && !isRetry) {
              upstreamRes.resume();
              emit("401-retry");
              forward(req, res, upstreamPath, body, true);
              return;
            }
            const headers = { ...upstreamRes.headers };
            delete headers["transfer-encoding"];
            res.writeHead(upstreamRes.statusCode || 502, headers);
            res.on("finish", () => emit());
            res.on("close", () => emit("closed"));
            upstreamRes.on("error", () => res.destroy());
            upstreamRes.pipe(res);
          }
        );
        const abortUpstream = (): void => {
          if (!res.writableFinished) upstream.destroy();
        };
        res.once("close", abortUpstream);
        upstream.on("timeout", () => upstream.destroy(new Error("gateway timeout")));
        const connectTimer = setTimeout(() => {
          const error = new Error("connect timeout") as Error & { code?: string };
          error.code = "ETIMEDOUT";
          upstream.destroy(error);
        }, CONNECT_TIMEOUT_MS);
        connectTimer.unref?.();
        upstream.on("socket", (socket) => {
          const connected = (): void => clearTimeout(connectTimer);
          if (socket.connecting) socket.once("connect", connected);
          else connected();
        });
        upstream.on("close", () => {
          clearTimeout(connectTimer);
          res.off("close", abortUpstream);
        });
        upstream.on("error", (error) => {
          if (res.destroyed) return;
          // A chain that does not cover this host must not fail a request the
          // default trust store would accept — retry once without our CA.
          if (useCustomCa && ca && !retriedWithoutCa && isTrustChainError(error)) {
            retriedWithoutCa = true;
            emit(`tls-retry-without-ca ${error.message}`);
            sendAttempt(false);
            return;
          }
          const detail = describeError(error);
          emit(`error=${detail}`);
          if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: detail } }));
        });
        upstream.end(body);
      };
      sendAttempt(Boolean(ca));
    })();
  };

  /**
   * Xiaomi MiMo rejects replayed assistant tool-call turns unless they carry
   * `reasoning_content` (even ""). Pi only adds it when the model declares
   * reasoning support, so apply the same body patch the old fetch wrapper did.
   */
  const applyMiMoCompat = (
    method: string | undefined,
    forwardPath: string,
    body: Buffer
  ): Buffer => {
    if (method !== "POST") return body;
    if (!/\/chat\/completions\b/i.test(forwardPath)) return body;
    const targetIsMiMo = isMiMoModelOrUrl("", target.href);
    if (!targetIsMiMo) {
      const raw = body.toString("utf8");
      if (!/mimo|xiaomi/i.test(raw)) return body;
    }
    try {
      const json = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
      if (!json || typeof json !== "object" || Array.isArray(json)) return body;
      if (!isMiMoModelOrUrl(String(json.model || ""), target.href)) return body;
      const patched = patchMiMoChatBody(json);
      if (patched === json) return body;
      return Buffer.from(JSON.stringify(patched), "utf8");
    } catch {
      return body;
    }
  };

  const server = http.createServer((req, res) => {
    // Auth + allowlist first, on the URL alone: an unauthenticated request is
    // rejected before a single body byte is buffered.
    const route = routeRequest(req.url || "/");
    if (!route) {
      rejectRequest(req, res, 404, "Not Found");
      return;
    }
    // Cheap pre-check for the cap: reject a huge declared upload without
    // reading a single byte of it. Chunked uploads fall through to the
    // streaming cap below.
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      rejectRequest(req, res, 413, "Payload Too Large");
      return;
    }

    const chunks: Buffer[] = [];
    let received = 0;
    let overflow = false;
    req.on("data", (chunk) => {
      const buffer = chunk as Buffer;
      received += buffer.length;
      if (overflow) {
        // Already rejected: the tail is discarded, never accumulated. Cut a
        // client that streams past the drain budget outright.
        if (received > MAX_BODY_BYTES + MAX_OVERFLOW_DRAIN_BYTES) req.destroy();
        return;
      }
      if (received > MAX_BODY_BYTES) {
        overflow = true;
        chunks.length = 0;
        rejectRequest(req, res, 413, "Payload Too Large");
        return;
      }
      chunks.push(buffer);
    });
    req.on("end", () => {
      if (overflow) return;
      const body = applyMiMoCompat(req.method, route.forwardPath, Buffer.concat(chunks));
      forward(req, res, `${targetPath}${route.forwardPath}${route.search}`, body, false);
    });
    req.on("error", () => {
      // Client aborted mid-upload; nothing to answer on a dead socket.
      if (!res.headersSent) res.destroy();
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Не удалось поднять loopback-прокси"));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}/${secret}`,
        caSource: source,
        close: () =>
          new Promise<void>((done) => {
            // Free pooled upstream sockets first, then stop the loopback
            // listener — otherwise keep-alive connections outlive the proxy.
            caAgent?.destroy();
            storeAgent.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}
