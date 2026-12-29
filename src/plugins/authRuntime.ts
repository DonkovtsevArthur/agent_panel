/**
 * Plugin-provided auth scripts (`providers[].auth.kind: "command"`).
 *
 * The plugin ships the token producer (e.g. `auth.mjs`); the host only runs it
 * as a **child process** — no plugin code is loaded into the host — and uses
 * the JSON it prints. That keeps the refresh logic (any gateway, any SSO) in
 * the plugin: a plugin update can change it without a host release.
 *
 * Protocol (docs/plugins.md → `providers[].auth`):
 *   argv        `--force` when the token must be rotated (401 retry / stale cache)
 *   env         HARBOR_AUTH_PROVIDER  provider id
 *               HARBOR_AUTH_DATA_DIR  per-provider scratch dir
 *               HARBOR_AUTH_STORE     passthrough only (a user-set override of
 *                                     the plugin's own store path; the host
 *                                     never computes one)
 *               HARBOR_AUTH_FORCE     "1" when `--force`
 *               + the names listed in `auth.command.env` (values from the IDE env)
 *   stdout      `{"access":"…","expiresAt":<epoch ms>}` (or `expiresIn` sec);
 *               empty output / exit 0 = no token (sign-in required, not an error)
 *   stderr      diagnostics only — never parsed for tokens
 *   exit code   non-zero = failure
 *
 * Secrets never reach logs: `PluginAuthRun.output` is empty on success and
 * sanitized on failure (token JSON payloads, `Bearer …` values and JWT-shaped
 * blobs are redacted) before anything can show it in a toast or status line.
 */
import { spawn } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import {
  type ProviderAuthDeclaration,
} from "../providerAuth";

/** Default script budget; the manifest may raise it up to 5 minutes. */
export const PLUGIN_AUTH_TIMEOUT_MS = 20_000;
/** Sign-in scripts talk to the browser, so they get their own budget. */
export const PLUGIN_AUTH_LOGIN_TIMEOUT_MS = 180_000;
/** Status scripts must only read local state — short budget. */
export const PLUGIN_AUTH_STATUS_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 300_000;
const MAX_LOGIN_TIMEOUT_MS = 600_000;
/** stdout/stderr tail kept for diagnostics (never the whole token). */
const OUTPUT_TAIL = 2_000;
/** Refresh a cached token this long before it expires. */
const EXPIRY_SKEW_MS = 60_000;
/** JSON keys whose values are secrets — their lines/values never surface. */
const SECRET_JSON_KEYS = [
  "access",
  "access_token",
  "refresh",
  "refresh_token",
  "id_token",
  "token",
];

export interface PluginAuthRun {
  ok: boolean;
  /** Access token ("" when the script reported no session). */
  token: string;
  /** Epoch ms of expiry; 0 = unknown (no cache, resolve per request). */
  expiresAt: number;
  /** Short stdout/stderr tail for diagnostics; empty on success, sanitized. */
  output: string;
  error?: string;
}

export interface PluginAuthStatus {
  /** `null` — the provider has no statusCommand or it failed. */
  signedIn: boolean | null;
  email?: string;
  expiresAt?: number;
}

interface CacheEntry {
  token: string;
  expiresAt: number;
  /** Script + budget the token was produced by; a change drops the entry. */
  fingerprint: string;
  /** Plain (non-forced) run in flight; shared by plain callers. */
  inFlight?: Promise<PluginAuthRun>;
  /** Forced rotation in flight; never shared with plain callers. */
  forcedInFlight?: Promise<PluginAuthRun>;
}

const cache = new Map<string, CacheEntry>();

export function resetPluginAuthCache(): void {
  cache.clear();
}

function cacheFingerprint(auth: ProviderAuthDeclaration): string {
  const command = auth.command || {};
  // T-4.13: the env allowlist changes what the script sees — it belongs in
  // the fingerprint, or a changed allowlist would serve a stale token.
  return `${command.exec || ""}|${command.loginCommand || ""}|${
    command.statusCommand || ""
  }|${command.timeoutMs || 0}|${(command.env || []).join(",")}`;
}

/** Safe per-provider directory under `~/.harbor/auth/<id>` (`0700`). */
export function pluginAuthDataDir(providerId: string): string {
  const raw = String(providerId || "").trim();
  const sanitized =
    raw
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .replace(/\.{2,}/g, "_")
      .replace(/^\.+$/, "") || "provider";
  // T-4.13: sanitization must never glue two ids into one dir (`a/b` vs
  // `a_b`) — ids that lose characters get a short content-hash suffix.
  const safe =
    sanitized === raw
      ? sanitized
      : `${sanitized}-${createHash("sha1").update(raw).digest("hex").slice(0, 8)}`;
  const dir = path.join(os.homedir(), ".harbor", "auth", safe);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    ensureMode(dir, 0o700);
  } catch {
    /* script can create its own store */
  }
  return dir;
}

function ensureMode(target: string, mode: number): void {
  try {
    fs.chmodSync(target, mode);
  } catch {
    /* best effort (Windows) */
  }
}

let caBundleOverride = "";

/** Host-configured `agentPanel.caBundlePath`, passed to auth scripts. */
export function setPluginAuthCaBundlePath(file: string | undefined): void {
  caBundleOverride = String(file || "").trim();
}

/**
 * Optional host opener for the sign-in URL printed by a login script. The IDE
 * shell (`BrowserUtil.browse` in JetBrains, `vscode.env.openExternal` in
 * VS Code) opens the browser reliably on Windows/macOS/Linux instead of the
 * script guessing a platform command. When set, the script is told not to
 * launch the browser itself (`HARBOR_AUTH_NO_BROWSER=1`) and the host opens
 * the first URL streamed to stderr.
 */
let authLoginUrlOpener: ((url: string) => void) | undefined;

export function setPluginAuthLoginUrlOpener(
  opener: ((url: string) => void) | undefined
): void {
  authLoginUrlOpener = opener;
}

function openLoginUrlFromStderr(stderr: string): boolean {
  if (!authLoginUrlOpener) {
    return false;
  }
  const match = /https?:\/\/[^\s"'<>]+/i.exec(stderr);
  if (!match) {
    return false;
  }
  try {
    authLoginUrlOpener(match[0]);
    return true;
  } catch {
    return false;
  }
}

function resolveCaBundle(): string {
  const candidates = [
    caBundleOverride,
    String(process.env.HARBOR_CA_BUNDLE || "").trim(),
    path.join(os.homedir(), ".harbor", "certs", "ca.pem"),
  ];
  for (const file of candidates) {
    if (!file) continue;
    try {
      if (fs.statSync(file).isFile()) {
        return file;
      }
    } catch {
      /* try next */
    }
  }
  return "";
}

function interpreterFor(script: string): { command: string; args: string[] } {
  const lower = script.toLowerCase();
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    // ELECTRON_RUN_AS_NODE keeps `process.execPath` usable from an Electron
    // host; plain Node ignores the variable.
    return { command: process.execPath, args: [script] };
  }
  if (lower.endsWith(".sh")) {
    return { command: "sh", args: [script] };
  }
  return { command: script, args: [] };
}

function scriptEnv(
  providerId: string,
  auth: ProviderAuthDeclaration,
  flags: { force: boolean; login: boolean; status?: boolean }
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ELECTRON_RUN_AS_NODE: "1",
    HARBOR_AUTH_PROVIDER: providerId,
    HARBOR_AUTH_DATA_DIR: pluginAuthDataDir(providerId),
    HARBOR_AUTH_FORCE: flags.force ? "1" : "0",
    HARBOR_AUTH_LOGIN: flags.login ? "1" : "0",
    HARBOR_AUTH_STATUS: flags.status ? "1" : "0",
  };
  // `HARBOR_AUTH_STORE` is a passthrough, never computed here: the plugin
  // script knows its own token store (docs/plugins.md → `auth.command`), and
  // a user who sets the variable themselves keeps full control over it.
  const authStore = process.env.HARBOR_AUTH_STORE;
  if (authStore !== undefined) {
    env.HARBOR_AUTH_STORE = authStore;
  }
  if (flags.login && authLoginUrlOpener) {
    env.HARBOR_AUTH_NO_BROWSER = "1";
  }
  const caBundle = resolveCaBundle();
  if (caBundle) {
    env.HARBOR_CA_BUNDLE = caBundle;
  }
  // Bare minimum a script needs to find its home / tools.
  for (const name of [
    "PATH",
    "HOME",
    "USERPROFILE",
    "SystemRoot",
    "TMPDIR",
    "TEMP",
    "TMP",
    "LANG",
  ]) {
    const value = process.env[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  for (const name of auth.command?.env || []) {
    const value = process.env[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  return env;
}

function parseScriptJson(raw: string): Record<string, unknown> | undefined {
  const text = String(raw || "").trim();
  if (!text) {
    return undefined;
  }
  const candidates = [text];
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) {
    candidates.push(text.slice(first, last + 1));
  }
  for (const candidate of candidates) {
    try {
      const json = JSON.parse(candidate);
      if (json && typeof json === "object" && !Array.isArray(json)) {
        return json as Record<string, unknown>;
      }
    } catch {
      /* try the next candidate */
    }
  }
  return undefined;
}

function parseScriptOutput(raw: string): { token: string; expiresAt: number } {
  const json = parseScriptJson(raw);
  if (!json) {
    return { token: "", expiresAt: 0 };
  }
  const access = String(json.access || json.access_token || "").trim();
  if (!access) {
    return { token: "", expiresAt: 0 };
  }
  const expiresAt = Number(json.expiresAt);
  const expiresIn = Number(json.expiresIn);
  return {
    token: access,
    expiresAt: Number.isFinite(expiresAt) && expiresAt > 0
      ? Math.floor(expiresAt)
      : Number.isFinite(expiresIn) && expiresIn > 0
        ? Date.now() + Math.floor(expiresIn) * 1000
        : 0,
  };
}

/**
 * Redact token-shaped content from a diagnostics tail ("Secrets never reach
 * logs"): single-line JSON token payloads are dropped, secret JSON values,
 * `Bearer …` values and JWT-shaped blobs are masked.
 */
export function sanitizeAuthDiagnostics(text: string): string {
  const kept = String(text || "")
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
        return true;
      }
      try {
        const json = JSON.parse(trimmed);
        if (json && typeof json === "object" && !Array.isArray(json)) {
          return !SECRET_JSON_KEYS.some((name) => name in json);
        }
      } catch {
        /* not a one-line JSON payload — keep the line */
      }
      return true;
    })
    .join("\n");
  return kept
    .replace(
      /("(?:access|access_token|refresh|refresh_token|id_token|token)"\s*:\s*)"[^"]*"/gi,
      '$1"«redacted»"'
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, "Bearer «redacted»")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]{10,})+/g, "«redacted»")
    .slice(-OUTPUT_TAIL);
}

interface RawPluginAuthRun {
  /** Sanitized result for consumers — never carries secrets. */
  run: PluginAuthRun;
  /** Raw stdout for internal parsing (status JSON); never leaves the module. */
  stdout: string;
}

function runPluginAuthScriptRaw(
  providerId: string,
  auth: ProviderAuthDeclaration,
  flags: { force?: boolean; login?: boolean; status?: boolean; signal?: AbortSignal } = {}
): Promise<RawPluginAuthRun> {
  const command = auth.command || {};
  const login = Boolean(flags.login);
  const status = Boolean(flags.status) && !login;
  const script = login
    ? command.loginCommand || ""
    : status
      ? command.statusCommand || ""
      : command.exec || "";
  const fail = (error: string, output = ""): RawPluginAuthRun => ({
    run: {
      ok: false,
      token: "",
      expiresAt: 0,
      output: sanitizeAuthDiagnostics(output),
      error,
    },
    stdout: "",
  });
  if (!script) {
    return Promise.resolve(
      fail(
        login
          ? "the provider declares no auth.command.loginCommand"
          : status
            ? "the provider declares no auth.command.statusCommand"
            : "the provider declares no auth.command.exec"
      )
    );
  }
  if (flags.signal?.aborted) {
    return Promise.resolve(fail("cancelled"));
  }
  if (!fs.existsSync(script)) {
    return Promise.resolve(fail(`auth script not found: ${script}`));
  }
  const timeoutMs = login
    ? Math.min(
        MAX_LOGIN_TIMEOUT_MS,
        Math.max(
          1_000,
          Number(command.loginTimeoutMs) > 0
            ? Number(command.loginTimeoutMs)
            : PLUGIN_AUTH_LOGIN_TIMEOUT_MS
        )
      )
    : status
      ? Math.min(
          PLUGIN_AUTH_STATUS_TIMEOUT_MS,
          Math.max(
            1_000,
            Number(command.timeoutMs) > 0
              ? Number(command.timeoutMs)
              : PLUGIN_AUTH_STATUS_TIMEOUT_MS
          )
        )
      : Math.min(
          MAX_TIMEOUT_MS,
          Math.max(
            1_000,
            Number(command.timeoutMs) > 0
              ? Number(command.timeoutMs)
              : PLUGIN_AUTH_TIMEOUT_MS
          )
        );
  const force = Boolean(flags.force) && !login && !status;
  const { command: bin, args } = interpreterFor(script);
  const argv = [
    ...args,
    ...(force ? ["--force"] : []),
    ...(status ? ["--status"] : []),
  ];

  return new Promise<RawPluginAuthRun>((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let loginUrlOpened = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const diagnosticsTail = (): string =>
      [stdout, stderr]
        .filter((part) => part.trim())
        .join("\n")
        .slice(-OUTPUT_TAIL);
    const finish = (result: PluginAuthRun): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      if (onAbort && flags.signal) {
        flags.signal.removeEventListener("abort", onAbort);
      }
      resolve({
        run: { ...result, output: sanitizeAuthDiagnostics(result.output) },
        stdout,
      });
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, argv, {
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
        env: scriptEnv(providerId, auth, { force, login, status }),
        windowsHide: true,
      });
    } catch (error) {
      finish({
        ok: false,
        token: "",
        expiresAt: 0,
        output: "",
        error: `failed to start auth script: ${String((error as Error).message || error)}`,
      });
      return;
    }
    const killChild = (): void => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    };
    // FR-AUT-07: stdout and stderr never share a buffer — stdout is the only
    // parse surface; stderr is diagnostics.
    const onChunk =
      (target: "stdout" | "stderr") =>
      (chunk: Buffer | string): void => {
        const text = String(chunk);
        if (target === "stdout") {
          stdout += text;
          if (stdout.length > OUTPUT_TAIL * 4) {
            stdout = stdout.slice(-OUTPUT_TAIL * 2);
          }
        } else {
          stderr += text;
          if (stderr.length > OUTPUT_TAIL * 4) {
            stderr = stderr.slice(-OUTPUT_TAIL * 2);
          }
          if (login && !loginUrlOpened) {
            loginUrlOpened = openLoginUrlFromStderr(stderr);
          }
        }
      };
    child.stdout?.on("data", onChunk("stdout"));
    child.stderr?.on("data", onChunk("stderr"));
    timer = setTimeout(() => {
      killChild();
      finish({
        ok: false,
        token: "",
        expiresAt: 0,
        output: diagnosticsTail(),
        error: `auth script timed out after ${timeoutMs} ms`,
      });
    }, timeoutMs);
    timer.unref?.();
    if (flags.signal) {
      onAbort = () => {
        killChild();
        finish({
          ok: false,
          token: "",
          expiresAt: 0,
          output: "",
          error: "cancelled",
        });
      };
      flags.signal.addEventListener("abort", onAbort, { once: true });
    }
    child.on("error", (error) => {
      finish({
        ok: false,
        token: "",
        expiresAt: 0,
        output: "",
        error: String((error as Error).message || error),
      });
    });
    child.on("close", (code) => {
      if (code !== 0) {
        finish({
          ok: false,
          token: "",
          expiresAt: 0,
          output: diagnosticsTail(),
          error: `auth script exited with code ${code ?? "?"}`,
        });
        return;
      }
      if (status) {
        finish({ ok: true, token: "", expiresAt: 0, output: "" });
        return;
      }
      if (login) {
        // Sign-in scripts print progress text (never secrets) — keep it.
        finish({ ok: true, token: "", expiresAt: 0, output: diagnosticsTail() });
        return;
      }
      // FR-AUT-08: empty stdout at exit 0 is "sign-in required", not an error;
      // "printed no access token" is reserved for unrecognized non-empty output.
      if (!stdout.trim()) {
        finish({ ok: true, token: "", expiresAt: 0, output: "" });
        return;
      }
      const parsed = parseScriptOutput(stdout);
      if (!parsed.token) {
        finish({
          ok: false,
          token: "",
          expiresAt: 0,
          output: diagnosticsTail(),
          error: "auth script printed no access token",
        });
        return;
      }
      // Success carries no diagnostics: stdout is the token payload itself.
      finish({ ok: true, token: parsed.token, expiresAt: parsed.expiresAt, output: "" });
    });
  });
}

/**
 * Human-readable failure detail for a non-zero auth script run. `error` is
 * only the generic exit reason ("auth script exited with code 1"); the actual
 * cause is the script's sanitized stderr (`output`). Drop the always-printed
 * "open this URL" banner so the toast/tooltip shows the real error line.
 */
export function describePluginAuthFailure(result: {
  error?: string;
  output?: string;
  ok?: boolean;
}): string {
  const error = String(result?.error || "").trim();
  const lines = sanitizeAuthDiagnostics(String(result?.output || ""))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^https?:\/\//i.test(line))
    .filter((line) => !/open this URL/i.test(line))
    .filter((line) => !/^\[davinci-plugin\]\s*$/i.test(line));
  const detail = lines.slice(-3).join(" | ");
  if (!detail) {
    return error;
  }
  if (!error || detail.includes(error)) {
    return detail;
  }
  return `${error}: ${detail}`;
}

/**
 * Run one `auth.command` script to completion. Never throws.
 *
 * `--force` (and `HARBOR_AUTH_FORCE=1`) is passed when the caller knows a
 * cached token is stale; `login` switches to `loginCommand`; `status` switches
 * to `statusCommand` (`--status`). `signal` kills the child process
 * (cancelled sign-in). The result's `output` is sanitized — it never carries
 * an access token.
 */
export function runPluginAuthScript(
  providerId: string,
  auth: ProviderAuthDeclaration,
  flags: { force?: boolean; login?: boolean; status?: boolean; signal?: AbortSignal } = {}
): Promise<PluginAuthRun> {
  return runPluginAuthScriptRaw(providerId, auth, flags).then(({ run }) => run);
}

/**
 * Read-only auth status of a `command` provider (`statusCommand`).
 * Never throws; missing script/error/invalid JSON → `{ signedIn: null }`.
 */
export async function runPluginAuthStatus(
  providerId: string,
  auth: ProviderAuthDeclaration
): Promise<PluginAuthStatus> {
  const command = auth.command || {};
  if (!command.statusCommand) {
    return { signedIn: null };
  }
  const { run, stdout } = await runPluginAuthScriptRaw(providerId, auth, {
    status: true,
  });
  if (!run.ok) {
    return { signedIn: null };
  }
  const json = parseScriptJson(stdout);
  if (!json || typeof json.signedIn !== "boolean") {
    return { signedIn: null };
  }
  const email = String(json.email || "").trim();
  const expiresAt = Number(json.expiresAt);
  return {
    signedIn: json.signedIn,
    ...(email ? { email } : {}),
    ...(Number.isFinite(expiresAt) && expiresAt > 0
      ? { expiresAt: Math.floor(expiresAt) }
      : {}),
  };
}

/**
 * Cached token of a plugin-auth provider, refreshed by its own script.
 *
 * Concurrent callers share one run per mode (FR-AUT-02: a forced rotation
 * never consumes a plain in-flight run); a failed run falls back to the valid
 * cache entry instead of "" (FR-AUT-02). A changed script drops the cache, and
 * `expiresAt: 0` (unknown expiry) is never cached — the script answers every
 * request (FR-AUT-03).
 */
export async function pluginAuthToken(
  providerId: string,
  auth: ProviderAuthDeclaration,
  options: { force?: boolean } = {}
): Promise<string> {
  const key = String(providerId || "").trim();
  const fingerprint = cacheFingerprint(auth);
  const force = Boolean(options.force);
  let entry = cache.get(key);
  if (entry && entry.fingerprint !== fingerprint) {
    cache.delete(key);
    entry = undefined;
  }
  if (!force && entry?.token && entry.expiresAt > Date.now() + EXPIRY_SKEW_MS) {
    return entry.token;
  }
  const pending = force ? entry?.forcedInFlight : entry?.inFlight;
  if (pending) {
    const shared = await pending;
    if (shared.ok) {
      return shared.token;
    }
    return cache.get(key)?.token || "";
  }
  const run = runPluginAuthScript(key, auth, { force });
  cache.set(key, {
    token: entry?.token || "",
    expiresAt: entry?.expiresAt || 0,
    fingerprint,
    inFlight: force ? entry?.inFlight : run,
    forcedInFlight: force ? run : entry?.forcedInFlight,
  });
  const result = await run;
  const latest = cache.get(key);
  if (latest && latest.fingerprint === fingerprint) {
    cache.set(key, {
      // A failed run keeps the live token (transient script failures must not
      // kill a session); "sign-in required" (ok, no token) wipes it.
      token: result.ok ? result.token : latest.token,
      expiresAt: result.ok ? result.expiresAt : latest.expiresAt,
      fingerprint,
      inFlight: latest.inFlight === run ? undefined : latest.inFlight,
      forcedInFlight:
        latest.forcedInFlight === run ? undefined : latest.forcedInFlight,
    });
  }
  if (!result.ok) {
    return cache.get(key)?.token || "";
  }
  return result.token;
}
