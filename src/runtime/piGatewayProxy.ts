/**
 * Loopback proxy used by the Pi adapter (interim transport).
 *
 * Pi sends provider requests through `globalThis.fetch` and offers no hook for
 * a custom TLS agent, while Harbor's gateway uses an internal CA. This proxy
 * listens on 127.0.0.1, forwards to the real provider over HTTPS with the
 * pinned/NODE_EXTRA_CA_CERTS chain, injects a fresh key per request and retries
 * once on 401. Pi then talks to plain HTTP on loopback.
 *
 * Replaced on a later stage by a `globalThis.fetch` wrapper (see
 * docs/pi-runtime-spike.md §3.4).
 */
import * as fs from "fs";
import * as http from "http";
import * as https from "https";
import * as os from "os";
import * as path from "path";

export interface ProviderProxy {
  /** Base URL to put into models.json (already includes the provider path). */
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

export function startProviderProxy(options: ProviderProxyOptions): Promise<ProviderProxy> {
  const target = new URL(options.targetBase);
  const targetPath = target.pathname.replace(/\/+$/, "");
  const { ca, source } = loadCa(target.hostname, options.caBundlePath);
  // Same switch the other Harbor clients honor (Advanced → Validate TLS).
  const rejectUnauthorized = options.rejectUnauthorized !== false;
  // Socket idle timeout: a hung gateway must fail the turn in minutes, not
  // after 10 — streaming resets it on every chunk, so only a silent upstream
  // trips it.
  const timeoutMs = options.timeoutMs ?? 180000;

  const forward = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    body: Buffer,
    isRetry: boolean
  ): void => {
    void (async () => {
      let key = "";
      try {
        key = await options.getKey(isRetry);
      } catch (error) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: { message: error instanceof Error ? error.message : String(error) },
          })
        );
        return;
      }
      if (!key) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Нет API-ключа провайдера" } }));
        return;
      }

      const attempt = isRetry ? " retry" : "";
      let retriedWithoutCa = false;

      const sendAttempt = (useCustomCa: boolean): void => {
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
            `[proxy] ${req.method} ${targetPath}${req.url} bytes=${body.length} ` +
              `status=${status || "?"} ttfb=${ttfb === undefined ? "-" : ttfb}ms ` +
              `total=${Date.now() - t0}ms${attempt}${extra ? ` ${extra}` : ""}`
          );
        };

        const upstream = https.request(
          {
            hostname: target.hostname,
            port: target.port || 443,
            path: targetPath + req.url,
            method: req.method,
            headers: {
              "content-type": req.headers["content-type"] || "application/json",
              accept: req.headers.accept || "application/json",
              authorization: `Bearer ${key}`,
              "content-length": body.length,
            },
            ...(useCustomCa && ca ? { ca } : {}),
            rejectUnauthorized,
            timeout: timeoutMs,
          },
          (upstreamRes) => {
            ttfb = Date.now() - t0;
            status = upstreamRes.statusCode || 0;
            if (upstreamRes.statusCode === 401 && !isRetry) {
              upstreamRes.resume();
              emit("401-retry");
              forward(req, res, body, true);
              return;
            }
            const headers = { ...upstreamRes.headers };
            delete headers["transfer-encoding"];
            res.writeHead(upstreamRes.statusCode || 502, headers);
            res.on("finish", () => emit());
            res.on("close", () => emit("closed"));
            upstreamRes.pipe(res);
          }
        );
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
        upstream.on("close", () => clearTimeout(connectTimer));
        upstream.on("error", (error) => {
          // A chain that does not cover this host must not fail a request the
          // default trust store would accept — retry once without our CA.
          if (useCustomCa && ca && !retriedWithoutCa && isTrustChainError(error)) {
            retriedWithoutCa = true;
            emit(`tls-retry-without-ca ${error.message}`);
            sendAttempt(false);
            return;
          }
          emit(`error=${error.message}`);
          if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: error.message } }));
        });
        upstream.end(body);
      };
      sendAttempt(Boolean(ca));
    })();
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => forward(req, res, Buffer.concat(chunks), false));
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
        baseUrl: `http://127.0.0.1:${address.port}`,
        caSource: source,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}
