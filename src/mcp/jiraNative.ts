/**
 * Built-in Jira (Server / Data Center) tools: Harbor talks to the REST API
 * directly from Node — no Python, uv or PyPI download. Exposed through the
 * MCP manager as a client-like object (listTools / callTool / close), so
 * tool listing, approvals, Plan/Ask read-only filtering, large-result spill
 * and the Settings card work exactly like for a real MCP server.
 *
 * Corporate CA and VPN-only DNS come from `prepareJiraConnection`
 * (`ca` + `pinIp`), applied per request. vscode-free.
 */

import * as fs from "fs";
import * as https from "https";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { pinnedLookup } from "./jiraConnect";

/** Pseudo-command marking a Jira server handled in-process by Harbor. */
export const JIRA_NATIVE_COMMAND = "harbor-jira";

export interface JiraConn {
  baseUrl: string;
  token: string;
  ca: string | string[];
  pinIp?: string;
}

const REQUEST_TIMEOUT_MS = 30_000;
/** Hard cap on buffered REST responses (DoS guard); attachments stream via `jiraDownload`. */
const API_RESPONSE_MAX_BYTES = 20 * 1024 * 1024;

export class JiraApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | undefined>;

/** Bearer-PAT REST call with the pre-flight CA / VPN pin (shared with Confluence). */
export function jiraRequest(
  conn: JiraConn,
  method: string,
  apiPath: string,
  options: { query?: Query; body?: unknown } = {}
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const url = new URL(`${conn.baseUrl.replace(/\/+$/, "")}${apiPath}`);
    for (const [k, v] of Object.entries(options.query || {})) {
      if (v !== undefined && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
    const payload =
      options.body === undefined ? undefined : Buffer.from(JSON.stringify(options.body), "utf8");
    const req = https.request(
      url,
      {
        method,
        agent: false,
        ca: conn.ca,
        lookup: conn.pinIp ? pinnedLookup(conn.pinIp) : undefined,
        servername: url.hostname,
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          Authorization: `Bearer ${conn.token}`,
          Accept: "application/json",
          ...(payload
            ? { "Content-Type": "application/json", "Content-Length": String(payload.length) }
            : {}),
          // Jira DC rejects state-changing calls without it when XSRF checks are on.
          "X-Atlassian-Token": "no-check",
        },
      },
      (res) => {
        const tooBigError = () =>
          new Error(
            `Jira response is larger than ${Math.max(1, Math.round(API_RESPONSE_MAX_BYTES / 1024 / 1024))} MB`
          );
        if (Number(res.headers["content-length"]) > API_RESPONSE_MAX_BYTES) {
          res.resume();
          req.destroy();
          reject(tooBigError());
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let tooBig = false;
        res.on("data", (c: Buffer) => {
          if (tooBig) {
            return;
          }
          size += c.length;
          if (size > API_RESPONSE_MAX_BYTES) {
            tooBig = true;
            reject(tooBigError());
            req.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          if (tooBig) {
            return;
          }
          const status = res.statusCode || 0;
          const text = Buffer.concat(chunks).toString("utf8");
          let data: unknown = undefined;
          if (text.trim()) {
            try {
              data = JSON.parse(text);
            } catch {
              data = text;
            }
          }
          if (status >= 200 && status < 300) {
            resolve(data);
            return;
          }
          reject(new JiraApiError(describeApiError(status, data), status));
        });
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("Jira request timed out")));
    req.on("error", reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

export interface RawDownload {
  data: Buffer;
  contentType: string;
}

export interface DownloadOptions {
  maxBytes: number;
  /** Product name for error messages (default "Jira"). */
  label?: string;
  redirects?: number;
  /** The file itself is HTML — a `text/html` answer is then not a login page. */
  expectHtml?: boolean;
}

/** Attachment endpoints: a redirect that stays on one of these is never a login. */
const ATTACHMENT_PATH = /\/(download\/(attachments|thumbnails|temp)|secure\/(attachment|thumbnail))\//i;
/** Login / SSO endpoints of Jira, Confluence and common IdPs (Keycloak, SAML, OAuth). */
const LOGIN_PATH =
  /\/(login|dologin|signin)\.(action|jsp)$|\/plugins\/servlet\/(samlsso|saml|oauth|sso|external-login|login)(\/|$)|\/(saml2?|sso|oauth2?|auth|realms|adfs)\//i;

/** Redirect target looks like a sign-in page (not an attachment URL that merely mentions "sso"). */
export function isLoginUrl(url: URL): boolean {
  return !ATTACHMENT_PATH.test(url.pathname) && LOGIN_PATH.test(url.pathname);
}

function loginError(label: string, how: string): JiraApiError {
  return new JiraApiError(`${label} ${how} the login page instead of the file (token rejected or expired).`, 401);
}

/**
 * Bearer-PAT GET returning raw bytes (attachments; shared with Confluence).
 * `target` is an API path or an absolute URL on the connection host.
 * Redirects are followed; the token (and the VPN DNS pin) only go to the
 * connection host — another host (S3 / object storage pre-signed URL) is
 * fetched anonymously over HTTPS. A login page, redirected to or served as
 * HTML in place of the file, is reported as a rejected token. Stops past
 * `maxBytes` (Content-Length checked up front).
 */
export function jiraDownload(
  conn: JiraConn,
  target: string,
  options: DownloadOptions,
  redirected = false
): Promise<RawDownload> {
  const label = options.label || "Jira";
  const redirects = options.redirects ?? 3;
  const base = new URL(conn.baseUrl);
  const url = /^https?:\/\//i.test(target)
    ? new URL(target)
    : new URL(`${conn.baseUrl.replace(/\/+$/, "")}${target.startsWith("/") ? "" : "/"}${target}`);
  const sameHost = url.host === base.host;
  if (!sameHost && !redirected) {
    return Promise.reject(new Error(`Refusing to send the token to another host: ${url.host}`));
  }
  if (redirected && isLoginUrl(url)) {
    return Promise.reject(loginError(label, "redirected the download to"));
  }
  if (!sameHost && url.protocol !== "https:") {
    return Promise.reject(new Error(`${label} redirected the download to a non-HTTPS URL on ${url.host}.`));
  }
  const tooBigError = () =>
    new Error(`Attachment is larger than ${Math.max(1, Math.round(options.maxBytes / 1024 / 1024))} MB`);
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "GET",
        agent: false,
        ca: conn.ca,
        lookup: sameHost && conn.pinIp ? pinnedLookup(conn.pinIp) : undefined,
        // SNI takes host names only (an IP here throws).
        servername: net.isIP(url.hostname.replace(/^\[|\]$/g, "")) ? undefined : url.hostname,
        timeout: REQUEST_TIMEOUT_MS,
        headers: sameHost ? { Authorization: `Bearer ${conn.token}`, "X-Atlassian-Token": "no-check" } : {},
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location && redirects > 0) {
          res.resume();
          jiraDownload(
            conn,
            new URL(location, url).toString(),
            { ...options, redirects: redirects - 1 },
            true
          ).then(resolve, reject);
          return;
        }
        const contentType = String(res.headers["content-type"] || "");
        const ok = status >= 200 && status < 300;
        if (ok && !options.expectHtml && /^text\/html\b/i.test(contentType)) {
          res.resume();
          reject(loginError(label, "returned"));
          return;
        }
        if (ok && Number(res.headers["content-length"]) > options.maxBytes) {
          reject(tooBigError());
          req.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let tooBig = false;
        res.on("data", (c: Buffer) => {
          if (tooBig) {
            return;
          }
          size += c.length;
          if (size > options.maxBytes) {
            tooBig = true;
            reject(tooBigError());
            req.destroy();
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          if (tooBig) {
            return;
          }
          const data = Buffer.concat(chunks);
          if (ok) {
            resolve({ data, contentType });
            return;
          }
          let parsed: unknown = data.toString("utf8");
          try {
            parsed = JSON.parse(String(parsed));
          } catch {
            // keep text
          }
          reject(new JiraApiError(describeApiError(status, parsed, label), status));
        });
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error(`${label} request timed out`)));
    req.on("error", reject);
    req.end();
  });
}

const ATTACHMENT_TEXT_MAX_CHARS = 400_000;
const TEXT_EXTENSIONS =
  /\.(md|markdown|txt|text|csv|tsv|json|jsonc|ya?ml|xml|html?|css|scss|less|js|mjs|cjs|ts|tsx|jsx|py|java|kt|go|rs|rb|php|cs|sql|sh|bash|zsh|ps1|bat|ini|cfg|conf|toml|properties|env|log|diff|patch|puml|plantuml|mmd|drawio|svg|graphql|gql|proto|adoc|rst|tex|feature|gherkin)$/i;

/** Text attachment? By media type / extension, else no NUL in the first 8 KB of valid UTF-8. */
const TEXT_MEDIA_TYPES = new Set([
  "application/json",
  "application/x-ndjson",
  "application/xml",
  "application/javascript",
  "application/x-javascript",
  "application/ecmascript",
  "application/yaml",
  "application/x-yaml",
  "application/x-sh",
  "application/sql",
  "application/markdown",
  "application/csv",
  "application/graphql",
  "application/x-httpd-php",
]);

/** Text media type: `text/*`, a known textual application type or a `+json` / `+xml` / `+yaml` suffix. */
export function isTextMediaType(mediaType: string): boolean {
  const mt = mediaType.split(";")[0].trim().toLowerCase();
  return /^text\//.test(mt) || TEXT_MEDIA_TYPES.has(mt) || /\+(json|xml|yaml)$/.test(mt);
}

export function isTextAttachment(fileName: string, mediaType: string, data: Buffer): boolean {
  const mt = mediaType.split(";")[0].trim().toLowerCase();
  if (isTextMediaType(mt)) {
    return true;
  }
  if (TEXT_EXTENSIONS.test(fileName)) {
    return true;
  }
  if (mt && !/octet-stream|binary/.test(mt)) {
    return false;
  }
  const head = data.subarray(0, 8192);
  if (head.includes(0)) {
    return false;
  }
  try {
    // stream: a multi-byte character cut at the 8 KB edge is not an error.
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: data.length > head.length });
    return true;
  } catch {
    return false;
  }
}

function safeFileName(name: string): string {
  const base = path.basename(name.replace(/\\/g, "/")).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim();
  return base && base !== "." && base !== ".." ? base : "attachment";
}

/**
 * Tool result for a downloaded attachment: text inline (capped), binary
 * saved under the OS temp dir (`harbor-<product>-<key>-XXXXXX/<file>`).
 */
export async function attachmentResult(
  product: string,
  dirKey: string,
  meta: Obj & { title: string },
  mediaType: string,
  data: Buffer
): Promise<Obj> {
  const out = { ...meta, media_type: mediaType, size: data.length };
  if (isTextAttachment(meta.title, mediaType, data)) {
    const text = data.toString("utf8");
    if (text.length <= ATTACHMENT_TEXT_MAX_CHARS) {
      return { ...out, encoding: "utf8", content: text };
    }
    let cut = ATTACHMENT_TEXT_MAX_CHARS;
    const code = text.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      cut -= 1;
    }
    return { ...out, encoding: "utf8", truncated: true, content: text.slice(0, cut) };
  }
  // Fresh private dir per download (mkdtemp → 0700) and an exclusive 0600 write:
  // a shared /tmp on Linux can neither read the file nor plant a symlink.
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `harbor-${product}-${safeFileName(dirKey || "attachment")}-`));
  const file = path.join(dir, safeFileName(meta.title));
  await fs.promises.writeFile(file, data, { flag: "wx", mode: 0o600 });
  return { ...out, saved_to: file };
}

function describeApiError(status: number, data: unknown, label = "Jira"): string {
  const parts: string[] = [];
  if (data && typeof data === "object") {
    const d = data as { errorMessages?: unknown; errors?: unknown; message?: unknown };
    if (Array.isArray(d.errorMessages)) {
      parts.push(...d.errorMessages.map(String));
    }
    if (d.errors && typeof d.errors === "object") {
      for (const [k, v] of Object.entries(d.errors as Record<string, unknown>)) {
        parts.push(`${k}: ${String(v)}`);
      }
    }
    if (typeof d.message === "string") {
      parts.push(d.message);
    }
  } else if (typeof data === "string" && data.trim()) {
    parts.push(data.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300));
  }
  const hint =
    status === 401
      ? " (token rejected or expired)"
      : status === 403
        ? " (no permission)"
        : status === 404
          ? " (not found or no access)"
          : "";
  return `${label} HTTP ${status}${hint}${parts.length ? `: ${parts.join("; ")}` : ""}`;
}

// —— shaping ——

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function user(v: unknown): string | null {
  const u = obj(v);
  if (!Object.keys(u).length) {
    return null;
  }
  const display = str(u.displayName);
  const name = str(u.name) || str(u.key);
  return display && name ? `${display} (${name})` : display || name || null;
}

function named(v: unknown): string | undefined {
  return str(obj(v).name) || str(obj(v).value);
}

function issueUrl(conn: JiraConn, key: string): string {
  return `${conn.baseUrl.replace(/\/+$/, "")}/browse/${key}`;
}

const BRIEF_FIELDS = ["summary", "status", "issuetype", "priority", "assignee", "updated"];

function briefIssue(issue: unknown, extraFields: string[] = []): Obj {
  const i = obj(issue);
  const f = obj(i.fields);
  const out: Obj = {
    key: i.key,
    summary: f.summary,
    status: named(f.status),
    type: named(f.issuetype),
    priority: named(f.priority),
    assignee: user(f.assignee),
    updated: f.updated,
  };
  for (const name of extraFields) {
    if (!BRIEF_FIELDS.includes(name) && name in f) {
      out[name] = simplifyFieldValue(f[name]);
    }
  }
  return out;
}

/** Collapse Jira field objects to readable values (names, keys, lists). */
function simplifyFieldValue(v: unknown): unknown {
  if (v === null || v === undefined || typeof v !== "object") {
    return v;
  }
  if (Array.isArray(v)) {
    return v.map(simplifyFieldValue);
  }
  const o = v as Obj;
  if ("displayName" in o) {
    return user(o);
  }
  if ("key" in o && "fields" in o) {
    return { key: o.key, summary: obj(o.fields).summary };
  }
  return str(o.name) ?? str(o.value) ?? str(o.key) ?? o;
}

function clampInt(v: unknown, def: number, min: number, max: number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

function requireStr(args: Obj, key: string): string {
  const v = String(args[key] ?? "").trim();
  if (!v) {
    throw new Error(`"${key}" is required`);
  }
  return v;
}

function listArg(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v.map((x) => String(x).trim()).filter(Boolean);
  }
  if (typeof v === "string") {
    return v.split(",").map((x) => x.trim()).filter(Boolean);
  }
  return [];
}

/** Jira worklog "started": yyyy-MM-dd'T'HH:mm:ss.SSSZ in local offset. */
function jiraDateTime(input: unknown): string | undefined {
  if (!input) {
    return undefined;
  }
  const d = new Date(String(input));
  if (Number.isNaN(d.getTime())) {
    throw new Error(`invalid date: ${String(input)}`);
  }
  const pad = (n: number, w = 2) => String(Math.abs(n)).padStart(w, "0");
  const off = -d.getTimezoneOffset();
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}` +
    `${off >= 0 ? "+" : "-"}${pad(Math.floor(Math.abs(off) / 60))}${pad(Math.abs(off) % 60)}`
  );
}

/** Jira duration ("1h 30m", "45m", "1d", "2700s") → seconds (1d = 8h, 1w = 5d). */
export function parseJiraDuration(input: unknown): number {
  const text = String(input ?? "").trim().toLowerCase();
  if (/^\d+$/.test(text)) {
    return Number(text) * 60; // bare number = minutes
  }
  const units: Record<string, number> = { w: 5 * 8 * 3600, d: 8 * 3600, h: 3600, m: 60, s: 1 };
  let total = 0;
  let matched = "";
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*([wdhms])/g)) {
    total += Number(m[1].replace(",", ".")) * units[m[2]];
    matched += m[0];
  }
  if (!total || matched.replace(/\s/g, "") !== text.replace(/\s/g, "")) {
    throw new Error(`invalid duration "${String(input)}" — use e.g. "45m", "1h 30m", "1d"`);
  }
  return Math.round(total);
}

// —— Tempo Timesheets (Server / DC) ——

const TEMPO_MISSING =
  "Tempo Timesheets REST API is not available on this Jira (plugin not installed or no access).";

async function tempoRequest(
  conn: JiraConn,
  method: string,
  apiPath: string,
  options: { query?: Query; body?: unknown } = {}
): Promise<unknown> {
  try {
    return await jiraRequest(conn, method, apiPath, options);
  } catch (error) {
    if (error instanceof JiraApiError && error.status === 404 && method === "GET") {
      throw new Error(`${TEMPO_MISSING} ${error.message}`);
    }
    throw error;
  }
}

async function tempoAttributes(conn: JiraConn, cache: Caches): Promise<Obj[]> {
  cache.tempoAttributes ??= tempoRequest(conn, "GET", "/rest/tempo-core/1/work-attribute").then((r) =>
    arr(r).map(obj)
  );
  return cache.tempoAttributes;
}

function tempoOptions(attr: Obj): Obj[] {
  return arr(attr.staticListValues)
    .map(obj)
    .filter((o) => o.removed !== true);
}

function tempoTypeOf(attr: Obj): string {
  return String(obj(attr.type).value || attr.type || "");
}

function shapeTempoAccount(a: unknown): Obj {
  const x = obj(a);
  return {
    id: x.id,
    key: x.key,
    name: x.name,
    status: x.status,
    global: x.global,
    customer: named(x.customer) ?? null,
    category: named(x.category) ?? null,
    lead: user(x.lead),
  };
}

/**
 * Tempo Accounts. With a project: only accounts linked to it (what Tempo
 * allows on that project's worklogs) + global ones; tries the project
 * endpoint first, then account links.
 */
async function tempoAccounts(conn: JiraConn, projectKey?: string): Promise<Obj[]> {
  if (!projectKey) {
    return arr(await tempoRequest(conn, "GET", "/rest/tempo-accounts/1/account")).map(obj);
  }
  const project = obj(await jiraRequest(conn, "GET", `/rest/api/2/project/${encodeURIComponent(projectKey)}`));
  const projectId = String(project.id || "");
  let linked: Obj[] = [];
  try {
    linked = arr(await jiraRequest(conn, "GET", `/rest/tempo-accounts/1/account/project/${projectId}`)).map(obj);
  } catch (error) {
    if (!(error instanceof JiraApiError && error.status === 404)) {
      throw error;
    }
    const links = arr(
      await tempoRequest(conn, "GET", `/rest/tempo-accounts/1/link/project/${projectId}`)
    ).map(obj);
    const all = arr(await tempoRequest(conn, "GET", "/rest/tempo-accounts/1/account")).map(obj);
    const ids = new Set(links.map((l) => String(l.accountId ?? obj(l.account).id)));
    linked = all.filter((a) => ids.has(String(a.id)) || a.global === true);
  }
  return linked;
}

/**
 * Attribute (by key / name / id) + value (option label or code for static
 * lists) → Tempo `attributes` entry. Never guesses: unknown options error
 * with the allowed list.
 */
async function resolveTempoAttribute(
  conn: JiraConn,
  cache: Caches,
  keyOrName: string,
  value: unknown,
  projectKey?: string
): Promise<[string, Obj]> {
  const attrs = await tempoAttributes(conn, cache);
  const k = keyOrName.trim().toLowerCase();
  const attr = attrs.find(
    (a) =>
      String(a.key || "").toLowerCase() === k ||
      String(a.name || "").toLowerCase() === k ||
      String(a.id) === keyOrName.trim()
  );
  if (!attr) {
    throw new Error(
      `Tempo attribute "${keyOrName}" not found. Available: ${attrs.map((a) => `${a.name} (${a.key})`).join(", ") || "none"}`
    );
  }
  const key = String(attr.key);
  const options = tempoOptions(attr);
  let stored = value === null || value === undefined ? "" : String(value).trim();
  if (tempoTypeOf(attr).toUpperCase() === "ACCOUNT" && stored) {
    // Values live in Tempo Accounts; the worklog stores the account key.
    let accounts = await tempoAccounts(conn, projectKey);
    if (!accounts.length && projectKey) {
      accounts = await tempoAccounts(conn);
    }
    const lower = stored.toLowerCase();
    const open = accounts.filter(
      (a) => !["CLOSED", "ARCHIVED"].includes(String(a.status || "OPEN").toUpperCase())
    );
    const acc =
      open.find((a) => String(a.key).toLowerCase() === lower) ||
      open.find((a) => String(a.name).toLowerCase() === lower) ||
      open.find((a) => String(a.id) === stored);
    if (!acc) {
      throw new Error(
        `"${stored}" is not an account allowed for "${attr.name}"${projectKey ? ` in ${projectKey}` : ""}. Allowed: ${open
          .slice(0, 60)
          .map((a) => `${a.name} (key ${a.key})`)
          .join("; ") || "none"}`
      );
    }
    return [key, { name: attr.name, workAttributeId: attr.id, value: String(acc.key) }];
  }
  if (options.length && stored) {
    const lower = stored.toLowerCase();
    const opt =
      options.find((o) => String(o.value).toLowerCase() === lower) ||
      options.find((o) => String(o.name).toLowerCase() === lower);
    if (!opt) {
      throw new Error(
        `"${stored}" is not an allowed value of "${attr.name}". Allowed: ${options
          .map((o) => `${o.name} (value ${o.value})`)
          .join("; ")}`
      );
    }
    stored = String(opt.value);
  }
  return [key, { name: attr.name, workAttributeId: attr.id, value: stored }];
}

function shapeTempoWorklog(w: unknown): Obj {
  const x = obj(w);
  const issue = obj(x.issue);
  return {
    tempo_worklog_id: x.tempoWorklogId ?? x.id,
    jira_worklog_id: x.jiraWorklogId,
    issue: issue.key ?? x.originTaskId,
    worker: x.worker,
    started: x.started,
    time_spent: x.timeSpent,
    time_spent_seconds: x.timeSpentSeconds,
    comment: x.comment,
    attributes: Object.fromEntries(
      Object.entries(obj(x.attributes)).map(([key, a]) => [
        `${String(obj(a).name || key)} (${key})`,
        obj(a).value,
      ])
    ),
  };
}

// —— per-connection caches ——

interface Caches {
  fields?: Promise<Obj[]>;
  myself?: Promise<Obj>;
  tempoAttributes?: Promise<Obj[]>;
}

async function allFields(conn: JiraConn, cache: Caches): Promise<Obj[]> {
  cache.fields ??= jiraRequest(conn, "GET", "/rest/api/2/field").then((r) => arr(r).map(obj));
  return cache.fields;
}

async function epicLinkFieldId(conn: JiraConn, cache: Caches): Promise<string | undefined> {
  const fields = await allFields(conn, cache);
  const hit =
    fields.find((f) => str(obj(f.schema).custom) === "com.pyxis.greenhopper.jira:gh-epic-link") ||
    fields.find((f) => String(f.name || "").toLowerCase() === "epic link");
  return str(hit?.id);
}

async function myself(conn: JiraConn, cache: Caches): Promise<Obj> {
  cache.myself ??= jiraRequest(conn, "GET", "/rest/api/2/myself").then(obj);
  return cache.myself;
}

async function resolveUserName(conn: JiraConn, cache: Caches, v: unknown): Promise<string | null> {
  const s = String(v ?? "").trim();
  if (!s || s.toLowerCase() === "none" || s.toLowerCase() === "unassigned") {
    return null;
  }
  if (s.toLowerCase() === "me" || s === "currentUser()") {
    return str((await myself(conn, cache)).name) || null;
  }
  return s;
}

/** Field id by id or (case-insensitive) display name; error lists close names. */
async function resolveFieldId(conn: JiraConn, cache: Caches, keyOrName: string): Promise<Obj> {
  const fields = await allFields(conn, cache);
  const k = keyOrName.trim();
  const lower = k.toLowerCase();
  const hit =
    fields.find((f) => String(f.id) === k) ||
    fields.find((f) => String(f.name || "").toLowerCase() === lower);
  if (hit) {
    return hit;
  }
  const similar = fields
    .filter((f) => String(f.name || "").toLowerCase().includes(lower) || lower.includes(String(f.name || "").toLowerCase()))
    .slice(0, 10)
    .map((f) => `${f.name} (${f.id})`);
  throw new Error(
    `Field "${keyOrName}" not found.${similar.length ? ` Similar: ${similar.join(", ")}.` : ""} Use jira_get_edit_fields / jira_get_fields.`
  );
}

/**
 * Plain value → Jira REST shape by field schema, so the model can pass
 * "High", "ivan", "2026-10-07", 5, ["a","b"], "Parent / Child".
 * Objects are passed through unchanged; null / "" clears the field.
 */
export function convertFieldValue(schemaRaw: unknown, value: unknown): unknown {
  if (value === null || value === "") {
    return null;
  }
  const sc = obj(schemaRaw);
  const type = String(sc.type || "");
  const items = String(sc.items || "");
  const custom = String(sc.custom || "");
  const one = (itemType: string, v: unknown): unknown => {
    if (v && typeof v === "object") {
      return v;
    }
    const sv = String(v).trim();
    switch (itemType) {
      case "option":
        // number → option id, text → option label
        return typeof v === "number" ? { id: sv } : { value: sv };
      case "user":
      case "group":
      case "version":
      case "component":
      case "priority":
      case "resolution":
      case "issuetype":
        return { name: sv };
      case "project":
        return { key: sv };
      case "number":
        return Number(sv);
      case "date":
        return sv.slice(0, 10);
      case "datetime":
        return jiraDateTime(sv);
      default:
        return v;
    }
  };
  if (custom === "com.pyxis.greenhopper.jira:gh-sprint") {
    return typeof value === "object" ? value : Number(value);
  }
  if (type === "option-with-child") {
    if (typeof value === "object") {
      return value;
    }
    const [parent, child] = String(value).split(/\s*(?:\/|->|→)\s*/);
    return child ? { value: parent, child: { value: child } } : { value: parent };
  }
  if (type === "array") {
    const list = Array.isArray(value) ? value : listArg(value);
    return items === "string" ? list.map(String) : list.map((v) => one(items, v));
  }
  if (type === "string" || type === "any") {
    return typeof value === "object" ? value : String(value);
  }
  return one(type, value);
}

async function buildCustomFields(conn: JiraConn, cache: Caches, raw: unknown): Promise<Obj> {
  const out: Obj = {};
  for (const [keyOrName, value] of Object.entries(obj(raw))) {
    const field = await resolveFieldId(conn, cache, keyOrName);
    out[String(field.id)] = convertFieldValue(field.schema, value);
  }
  return out;
}

/** Shared create/update field builder. */
async function buildIssueFields(conn: JiraConn, cache: Caches, args: Obj): Promise<Obj> {
  const fields: Obj = {};
  if (args.summary !== undefined) fields.summary = String(args.summary);
  if (args.description !== undefined) fields.description = String(args.description);
  if (args.priority) fields.priority = { name: String(args.priority) };
  if (args.labels !== undefined) fields.labels = listArg(args.labels);
  if (args.components !== undefined) {
    fields.components = listArg(args.components).map((name) => ({ name }));
  }
  if (args.fix_versions !== undefined) {
    fields.fixVersions = listArg(args.fix_versions).map((name) => ({ name }));
  }
  if (args.due_date !== undefined) fields.duedate = args.due_date ? String(args.due_date) : null;
  if (args.assignee !== undefined) {
    const name = await resolveUserName(conn, cache, args.assignee);
    fields.assignee = name ? { name } : null;
  }
  if (args.epic_key) {
    const id = await epicLinkFieldId(conn, cache);
    if (!id) {
      throw new Error('This Jira has no "Epic Link" field; use parent_key or fields instead.');
    }
    fields[id] = String(args.epic_key);
  }
  Object.assign(fields, await buildCustomFields(conn, cache, args.custom_fields));
  Object.assign(fields, obj(args.fields));
  return fields;
}

// —— tools ——

export const ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024;

/** The attachment itself is an HTML page (so `text/html` is expected). */
export function isHtmlFile(fileName: string, mediaType: string): boolean {
  return /\.(html?|xhtml)$/i.test(fileName) || /html/i.test(mediaType);
}

async function findJiraAttachment(
  conn: JiraConn,
  a: Obj
): Promise<{ id: string; filename: string; mimeType: string; issueKey?: string }> {
  const shape = (at: Obj, issueKey?: string) => ({
    id: String(at.id ?? ""),
    filename: String(at.filename ?? "attachment"),
    mimeType: String(at.mimeType ?? ""),
    issueKey,
  });
  const attId = String(a.attachment_id ?? "").trim();
  if (attId) {
    return shape(obj(await jiraRequest(conn, "GET", `/rest/api/2/attachment/${encodeURIComponent(attId)}`)));
  }
  const key = String(a.issue_key ?? "").trim();
  const fileName = String(a.filename ?? "").trim();
  if (!key || !fileName) {
    throw new Error('Pass "attachment_id", or "issue_key" + "filename".');
  }
  const r = obj(
    await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(key)}`, { query: { fields: "attachment" } })
  );
  const all = arr(obj(r.fields).attachment).map(obj);
  const hit =
    all.find((x) => String(x.filename ?? "") === fileName) ||
    all.find((x) => String(x.filename ?? "").toLowerCase() === fileName.toLowerCase());
  if (!hit) {
    const names = all.map((x) => String(x.filename ?? "")).filter(Boolean);
    throw new Error(
      `Attachment "${fileName}" not found on ${key}.${names.length ? ` Available: ${names.slice(0, 30).join(", ")}` : " The issue has no attachments."}`
    );
  }
  return shape(hit, String(r.key ?? key));
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Obj;
  run: (conn: JiraConn, cache: Caches, args: Obj) => Promise<unknown>;
}

const S = (type: string, description: string, extra: Obj = {}): Obj => ({ type, description, ...extra });
const schema = (properties: Obj, required: string[] = []): Obj => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
});

const ISSUE_KEY = S("string", "Issue key, e.g. PROJ-123");

export const JIRA_NATIVE_TOOLS: ToolDef[] = [
  // ——— read ———
  {
    name: "jira_search",
    description:
      "Search issues with JQL (e.g. 'project = PROJ AND assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC'). Returns key, summary, status, type, priority, assignee, updated (+ requested extra fields). Page with start_at.",
    inputSchema: schema(
      {
        jql: S("string", "JQL query"),
        fields: S("string", "Extra comma-separated fields to include (e.g. 'labels,duedate,customfield_10002')"),
        limit: S("number", "Max issues (1-100, default 25)"),
        start_at: S("number", "Offset for paging (default 0)"),
      },
      ["jql"]
    ),
    run: async (conn, _c, a) => {
      const extra = listArg(a.fields);
      const r = obj(
        await jiraRequest(conn, "POST", "/rest/api/2/search", {
          body: {
            jql: requireStr(a, "jql"),
            startAt: clampInt(a.start_at, 0, 0, 1_000_000),
            maxResults: clampInt(a.limit, 25, 1, 100),
            fields: [...BRIEF_FIELDS, ...extra],
          },
        })
      );
      const issues = arr(r.issues).map((i) => briefIssue(i, extra));
      return { total: r.total, startAt: r.startAt, returned: issues.length, issues };
    },
  },
  {
    name: "jira_get_issue",
    description:
      "Full issue: summary, description, status, type, priority, people, dates, labels, components, versions, epic/parent, subtasks, links, attachments, latest comments; optional status history.",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        comment_limit: S("number", "Latest comments to include (0-100, default 20)"),
        include_history: S("boolean", "Include status/assignee change history (default false)"),
        fields: S("string", "Extra comma-separated fields (e.g. custom fields) to include"),
      },
      ["issue_key"]
    ),
    run: async (conn, cache, a) => {
      const key = requireStr(a, "issue_key");
      const r = obj(
        await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(key)}`, {
          query: { expand: a.include_history ? "names,changelog" : "names" },
        })
      );
      const f = obj(r.fields);
      const epicId = await epicLinkFieldId(conn, cache).catch(() => undefined);
      const commentLimit = clampInt(a.comment_limit, 20, 0, 100);
      const comments = arr(obj(f.comment).comments);
      const out: Obj = {
        key: r.key,
        url: issueUrl(conn, String(r.key)),
        summary: f.summary,
        status: named(f.status),
        type: named(f.issuetype),
        priority: named(f.priority),
        resolution: named(f.resolution) || null,
        assignee: user(f.assignee),
        reporter: user(f.reporter),
        created: f.created,
        updated: f.updated,
        due: f.duedate || null,
        labels: f.labels,
        components: arr(f.components).map(named),
        fix_versions: arr(f.fixVersions).map(named),
        epic: epicId ? f[epicId] || null : undefined,
        parent: f.parent ? simplifyFieldValue(f.parent) : undefined,
        description: f.description || "",
        subtasks: arr(f.subtasks).map((s) => briefIssue(s)),
        links: arr(f.issuelinks).map((l) => {
          const link = obj(l);
          const type = obj(link.type);
          return link.outwardIssue
            ? { relation: type.outward, issue: briefIssue(link.outwardIssue) }
            : { relation: type.inward, issue: briefIssue(link.inwardIssue) };
        }),
        attachments: arr(f.attachment).map((x) => {
          const at = obj(x);
          return { id: at.id, filename: at.filename, size: at.size, created: at.created, url: at.content };
        }),
        comments_total: obj(f.comment).total ?? comments.length,
        comments: comments.slice(-commentLimit).map((x) => {
          const c = obj(x);
          return { id: c.id, author: user(c.author), created: c.created, body: c.body };
        }),
      };
      for (const name of listArg(a.fields)) {
        out[name] = simplifyFieldValue(f[name]);
      }
      // Filled custom fields with their display names.
      const names = obj(r.names);
      const custom: Obj = {};
      for (const [id, value] of Object.entries(f)) {
        if (!id.startsWith("customfield_") || id === epicId) {
          continue;
        }
        if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) {
          continue;
        }
        custom[`${String(names[id] || id)} (${id})`] = simplifyFieldValue(value);
      }
      if (Object.keys(custom).length) {
        out.custom_fields = custom;
      }
      if (a.include_history) {
        out.history = arr(obj(r.changelog).histories)
          .slice(-50)
          .map((h) => {
            const hh = obj(h);
            return {
              at: hh.created,
              by: user(hh.author),
              changes: arr(hh.items).map((it) => {
                const i = obj(it);
                return `${i.field}: ${i.fromString ?? ""} → ${i.toString ?? ""}`;
              }),
            };
          });
      }
      return out;
    },
  },
  {
    name: "jira_get_projects",
    description: "List projects visible to the user (key, name, type, category). Optional substring filter.",
    inputSchema: schema({ query: S("string", "Filter by key or name (case-insensitive)") }),
    run: async (conn, _c, a) => {
      const q = String(a.query || "").toLowerCase();
      const projects = arr(await jiraRequest(conn, "GET", "/rest/api/2/project"))
        .map(obj)
        .map((p) => ({
          key: p.key,
          name: p.name,
          type: p.projectTypeKey,
          category: named(p.projectCategory),
        }))
        .filter((p) => !q || `${p.key} ${p.name}`.toLowerCase().includes(q));
      return { total: projects.length, projects };
    },
  },
  {
    name: "jira_get_project",
    description: "Project details: lead, issue types, components and versions.",
    inputSchema: schema({ project_key: S("string", "Project key") }, ["project_key"]),
    run: async (conn, _c, a) => {
      const p = obj(
        await jiraRequest(conn, "GET", `/rest/api/2/project/${encodeURIComponent(requireStr(a, "project_key"))}`)
      );
      return {
        key: p.key,
        name: p.name,
        description: p.description || "",
        lead: user(p.lead),
        issue_types: arr(p.issueTypes).map((t) => ({ name: obj(t).name, subtask: obj(t).subtask })),
        components: arr(p.components).map(named),
        versions: arr(p.versions)
          .map(obj)
          .slice(-40)
          .map((v) => ({ name: v.name, released: v.released, releaseDate: v.releaseDate })),
      };
    },
  },
  {
    name: "jira_get_create_fields",
    description:
      "Fields for creating an issue: without issue_type lists the project's issue types; with issue_type lists its fields (required flag, allowed values).",
    inputSchema: schema(
      {
        project_key: S("string", "Project key"),
        issue_type: S("string", "Issue type name or id"),
      },
      ["project_key"]
    ),
    run: async (conn, _c, a) => {
      const project = encodeURIComponent(requireStr(a, "project_key"));
      const wanted = String(a.issue_type || "").trim().toLowerCase();
      const shapeField = (fid: string, fd: Obj) => ({
        id: fid,
        name: fd.name,
        required: fd.required,
        type: obj(fd.schema).type,
        allowed: arr(fd.allowedValues).slice(0, 50).map(named).filter(Boolean),
      });
      try {
        // Jira 8.4+ / 9.x
        const types = arr(obj(await jiraRequest(conn, "GET", `/rest/api/2/issue/createmeta/${project}/issuetypes`)).values).map(obj);
        if (!wanted) {
          return { issue_types: types.map((t) => ({ id: t.id, name: t.name, subtask: t.subtask })) };
        }
        const type = types.find((t) => String(t.id) === wanted || String(t.name).toLowerCase() === wanted);
        if (!type) {
          throw new Error(`Issue type "${a.issue_type}" not found. Available: ${types.map((t) => t.name).join(", ")}`);
        }
        const fields = arr(
          obj(await jiraRequest(conn, "GET", `/rest/api/2/issue/createmeta/${project}/issuetypes/${type.id}`, { query: { maxResults: 200 } })).values
        ).map(obj);
        return { issue_type: type.name, fields: fields.map((fd) => shapeField(String(fd.fieldId), fd)) };
      } catch (error) {
        if (!(error instanceof JiraApiError && error.status === 404)) {
          throw error;
        }
      }
      // Older Jira
      const meta = obj(
        await jiraRequest(conn, "GET", "/rest/api/2/issue/createmeta", {
          query: { projectKeys: decodeURIComponent(project), expand: "projects.issuetypes.fields" },
        })
      );
      const types = arr(obj(arr(meta.projects)[0]).issuetypes).map(obj);
      if (!wanted) {
        return { issue_types: types.map((t) => ({ id: t.id, name: t.name, subtask: t.subtask })) };
      }
      const type = types.find((t) => String(t.id) === wanted || String(t.name).toLowerCase() === wanted);
      if (!type) {
        throw new Error(`Issue type "${a.issue_type}" not found. Available: ${types.map((t) => t.name).join(", ")}`);
      }
      return {
        issue_type: type.name,
        fields: Object.entries(obj(type.fields)).map(([fid, fd]) => shapeField(fid, obj(fd))),
      };
    },
  },
  {
    name: "jira_get_edit_fields",
    description:
      "Fields of an issue that can be edited (incl. custom fields): id, name, type, required, allowed values. Use before jira_update_issue custom_fields.",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        query: S("string", "Filter by part of the field name or id"),
        custom_only: S("boolean", "Only custom fields (default false)"),
      },
      ["issue_key"]
    ),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const q = String(a.query || "").toLowerCase();
      const meta = obj(
        obj(await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(key)}/editmeta`)).fields
      );
      return Object.entries(meta)
        .filter(([id, fd]) => (!a.custom_only || id.startsWith("customfield_")) && (!q || `${id} ${obj(fd).name}`.toLowerCase().includes(q)))
        .map(([id, fdRaw]) => {
          const fd = obj(fdRaw);
          const sc = obj(fd.schema);
          const allowed = arr(fd.allowedValues)
            .slice(0, 60)
            .map((v) => {
              const o = obj(v);
              const children = arr(o.children).map(named).filter(Boolean);
              const label = named(o) ?? str(o.key);
              return children.length ? `${label} / [${children.join(", ")}]` : label;
            })
            .filter(Boolean);
          return {
            id,
            name: fd.name,
            type: sc.items ? `${sc.type}<${sc.items}>` : sc.type,
            required: fd.required,
            ...(allowed.length ? { allowed } : {}),
          };
        });
    },
  },
  {
    name: "jira_download_attachment",
    description:
      "Download an issue attachment with the connected account (no curl / env token needed). Text files (.md, .txt, .json, .csv, code…) are returned as content; binary files are saved to a temp folder and the local path is returned.",
    inputSchema: schema({
      issue_key: ISSUE_KEY,
      filename: S("string", "Attachment file name (with issue_key)"),
      attachment_id: S("string", "Attachment id from jira_get_issue (instead of issue_key + filename)"),
    }),
    run: async (conn, _c, a) => {
      const att = await findJiraAttachment(conn, a);
      // Path from the id on our base URL: `content` carries Jira's own base URL, which may differ.
      const { data, contentType } = await jiraDownload(
        conn,
        `/secure/attachment/${encodeURIComponent(att.id)}/${encodeURIComponent(att.filename)}`,
        { maxBytes: ATTACHMENT_MAX_BYTES, expectHtml: isHtmlFile(att.filename, att.mimeType) }
      );
      return attachmentResult(
        "jira",
        att.id,
        { id: att.id, title: att.filename, issue_key: att.issueKey },
        att.mimeType || contentType.split(";")[0].trim(),
        data
      );
    },
  },
  {
    name: "jira_get_transitions",
    description: "Available workflow transitions for an issue (id, name, target status).",
    inputSchema: schema({ issue_key: ISSUE_KEY }, ["issue_key"]),
    run: async (conn, _c, a) => {
      const r = obj(
        await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(requireStr(a, "issue_key"))}/transitions`)
      );
      return arr(r.transitions).map((t) => ({ id: obj(t).id, name: obj(t).name, to: named(obj(t).to) }));
    },
  },
  {
    name: "jira_search_users",
    description:
      "Find users by name/login/email (for assignee, mentions). With issue_key or project_key returns only users assignable there.",
    inputSchema: schema(
      {
        query: S("string", "Part of name, login or email"),
        issue_key: S("string", "Only users assignable to this issue"),
        project_key: S("string", "Only users assignable in this project"),
      },
      ["query"]
    ),
    run: async (conn, _c, a) => {
      const q = requireStr(a, "query");
      const assignable = a.issue_key || a.project_key;
      const r = await jiraRequest(
        conn,
        "GET",
        assignable ? "/rest/api/2/user/assignable/search" : "/rest/api/2/user/search",
        {
          query: {
            username: q,
            issueKey: str(a.issue_key),
            project: a.issue_key ? undefined : str(a.project_key),
            maxResults: 20,
          },
        }
      );
      return arr(r).map((u) => {
        const x = obj(u);
        return { name: x.name, display_name: x.displayName, email: x.emailAddress, active: x.active };
      });
    },
  },
  {
    name: "jira_get_myself",
    description: "The connected user (login name, display name, email, time zone).",
    inputSchema: schema({}),
    run: async (conn, cache) => {
      const me = await myself(conn, cache);
      return { name: me.name, display_name: me.displayName, email: me.emailAddress, time_zone: me.timeZone };
    },
  },
  {
    name: "jira_get_fields",
    description: "Find field ids by name (custom fields like Story Points, Epic Link, Sprint) for search/create/update.",
    inputSchema: schema({ query: S("string", "Part of the field name or id") }),
    run: async (conn, cache, a) => {
      const q = String(a.query || "").toLowerCase();
      return (await allFields(conn, cache))
        .filter((f) => !q || `${f.id} ${f.name}`.toLowerCase().includes(q))
        .slice(0, 80)
        .map((f) => ({ id: f.id, name: f.name, custom: f.custom, type: obj(f.schema).type }));
    },
  },
  {
    name: "jira_get_link_types",
    description: "Issue link types (name, inward, outward) for jira_link_issues.",
    inputSchema: schema({}),
    run: async (conn) =>
      arr(obj(await jiraRequest(conn, "GET", "/rest/api/2/issueLinkType")).issueLinkTypes).map((t) => ({
        name: obj(t).name,
        inward: obj(t).inward,
        outward: obj(t).outward,
      })),
  },
  {
    name: "jira_get_worklogs",
    description:
      "Work log entries of an issue (id, author, time spent, started, comment). To fix an entry use jira_update_worklog, to remove one use jira_delete_worklog — do not add a correcting entry. Tempo attributes (work type / «Вид работ») are not here: use jira_get_tempo_worklogs / jira_update_tempo_worklog.",
    inputSchema: schema({ issue_key: ISSUE_KEY }, ["issue_key"]),
    run: async (conn, _c, a) => {
      const r = obj(
        await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(requireStr(a, "issue_key"))}/worklog`)
      );
      return {
        total: r.total,
        worklogs: arr(r.worklogs).map((w) => {
          const x = obj(w);
          return { id: x.id, author: user(x.author), time_spent: x.timeSpent, started: x.started, comment: x.comment };
        }),
      };
    },
  },
  {
    name: "jira_get_boards",
    description: "Agile boards (id, name, type), optionally for one project or by name.",
    inputSchema: schema({
      project_key: S("string", "Project key"),
      name: S("string", "Part of the board name"),
    }),
    run: async (conn, _c, a) => {
      const r = obj(
        await jiraRequest(conn, "GET", "/rest/agile/1.0/board", {
          query: { projectKeyOrId: str(a.project_key), name: str(a.name), maxResults: 50 },
        })
      );
      return arr(r.values).map((b) => ({ id: obj(b).id, name: obj(b).name, type: obj(b).type }));
    },
  },
  {
    name: "jira_get_sprints",
    description: "Sprints of a board (id, name, state, dates). Default: active and future.",
    inputSchema: schema(
      {
        board_id: S("number", "Board id (from jira_get_boards)"),
        state: S("string", "Comma-separated: active, future, closed (default 'active,future')"),
      },
      ["board_id"]
    ),
    run: async (conn, _c, a) => {
      const r = obj(
        await jiraRequest(conn, "GET", `/rest/agile/1.0/board/${clampInt(a.board_id, 0, 0, Number.MAX_SAFE_INTEGER)}/sprint`, {
          query: { state: str(a.state) || "active,future", maxResults: 50 },
        })
      );
      return arr(r.values).map((s) => {
        const x = obj(s);
        return { id: x.id, name: x.name, state: x.state, start: x.startDate, end: x.endDate, goal: x.goal };
      });
    },
  },
  {
    name: "jira_get_sprint_issues",
    description: "Issues in a sprint (optionally filtered by JQL).",
    inputSchema: schema(
      {
        sprint_id: S("number", "Sprint id"),
        jql: S("string", "Extra JQL filter, e.g. 'assignee = currentUser()'"),
        limit: S("number", "Max issues (1-100, default 50)"),
        start_at: S("number", "Offset for paging"),
      },
      ["sprint_id"]
    ),
    run: async (conn, _c, a) => {
      const r = obj(
        await jiraRequest(conn, "GET", `/rest/agile/1.0/sprint/${clampInt(a.sprint_id, 0, 0, Number.MAX_SAFE_INTEGER)}/issue`, {
          query: {
            jql: str(a.jql),
            fields: BRIEF_FIELDS.join(","),
            maxResults: clampInt(a.limit, 50, 1, 100),
            startAt: clampInt(a.start_at, 0, 0, 1_000_000),
          },
        })
      );
      return { total: r.total, issues: arr(r.issues).map((i) => briefIssue(i)) };
    },
  },
  {
    name: "jira_get_dev_info",
    description:
      "Development info linked to an issue via the Git integration (GitLab / Bitbucket / GitHub): branches, merge/pull requests, recent commits.",
    inputSchema: schema({ issue_key: ISSUE_KEY }, ["issue_key"]),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const issue = obj(
        await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(key)}`, { query: { fields: "summary" } })
      );
      const issueId = String(issue.id || "");
      const summary = obj(
        obj(await jiraRequest(conn, "GET", "/rest/dev-status/1.0/issue/summary", { query: { issueId } })).summary
      );
      const appTypes = new Set<string>();
      for (const part of Object.values(summary)) {
        for (const t of Object.keys(obj(obj(part).byInstanceType))) {
          appTypes.add(t);
        }
      }
      const out: Obj = { issue: key, branches: [], merge_requests: [], commits: [] };
      for (const applicationType of appTypes) {
        for (const dataType of ["branch", "pullrequest", "repository"]) {
          let detail: Obj;
          try {
            detail = obj(
              await jiraRequest(conn, "GET", "/rest/dev-status/1.0/issue/detail", {
                query: { issueId, applicationType, dataType },
              })
            );
          } catch {
            continue;
          }
          for (const d of arr(detail.detail).map(obj)) {
            for (const b of arr(d.branches).map(obj)) {
              (out.branches as Obj[]).push({ name: b.name, repo: named(b.repository), url: b.url });
            }
            for (const p of arr(d.pullRequests).map(obj)) {
              (out.merge_requests as Obj[]).push({
                title: p.name,
                status: p.status,
                author: named(p.author),
                source: named(p.source),
                destination: named(p.destination),
                url: p.url,
              });
            }
            for (const r of arr(d.repositories).map(obj)) {
              for (const c of arr(r.commits).map(obj).slice(0, 20)) {
                (out.commits as Obj[]).push({
                  id: c.displayId || c.id,
                  message: String(c.message || "").split("\n")[0],
                  author: named(c.author),
                  at: c.authorTimestamp,
                  repo: r.name,
                  url: c.url,
                });
              }
            }
          }
        }
      }
      return out;
    },
  },
  // ——— write ———
  {
    name: "jira_add_comment",
    description: "Add a comment to an issue (Jira wiki markup).",
    inputSchema: schema({ issue_key: ISSUE_KEY, body: S("string", "Comment text") }, ["issue_key", "body"]),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const r = obj(
        await jiraRequest(conn, "POST", `/rest/api/2/issue/${encodeURIComponent(key)}/comment`, {
          body: { body: requireStr(a, "body") },
        })
      );
      return { ok: true, issue: key, comment_id: r.id, url: issueUrl(conn, key) };
    },
  },
  {
    name: "jira_create_issue",
    description:
      "Create an issue or sub-task. Use jira_get_create_fields first when the project has required custom fields.",
    inputSchema: schema(
      {
        project_key: S("string", "Project key"),
        issue_type: S("string", "Issue type name (e.g. Задача / Task / Bug / Sub-task)"),
        summary: S("string", "Title"),
        description: S("string", "Description (Jira wiki markup)"),
        assignee: S("string", "Login name, or 'me'"),
        priority: S("string", "Priority name"),
        labels: S("array", "Labels", { items: { type: "string" } }),
        components: S("array", "Component names", { items: { type: "string" } }),
        fix_versions: S("array", "Fix version names", { items: { type: "string" } }),
        due_date: S("string", "YYYY-MM-DD"),
        parent_key: S("string", "Parent issue key (for sub-tasks)"),
        epic_key: S("string", "Epic issue key (sets Epic Link)"),
        custom_fields: S(
          "object",
          "Custom (or any) fields by display NAME or id with plain values; Harbor converts by field type. E.g. {\"Story Points\": 5, \"Команда\": \"Frontend\", \"Срок\": \"2026-10-20\", \"Тестировщик\": \"ivan\", \"Метки клиента\": [\"A\",\"B\"]}. null clears. See jira_get_edit_fields for names and allowed values."
        ),
        fields: S("object", "Raw REST fields (already in Jira format), e.g. {\"customfield_10002\": 3}"),
      },
      ["project_key", "issue_type", "summary"]
    ),
    run: async (conn, cache, a) => {
      const fields = await buildIssueFields(conn, cache, a);
      fields.project = { key: requireStr(a, "project_key") };
      const type = requireStr(a, "issue_type");
      fields.issuetype = /^\d+$/.test(type) ? { id: type } : { name: type };
      if (a.parent_key) {
        fields.parent = { key: String(a.parent_key) };
      }
      const r = obj(await jiraRequest(conn, "POST", "/rest/api/2/issue", { body: { fields } }));
      return { ok: true, key: r.key, url: issueUrl(conn, String(r.key)) };
    },
  },
  {
    name: "jira_update_issue",
    description:
      "Update issue fields, including custom fields (custom_fields by name). Only passed fields change. labels/components replace the list; use labels_add / labels_remove to edit it.",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        summary: S("string", "New title"),
        description: S("string", "New description (Jira wiki markup)"),
        assignee: S("string", "Login name, 'me', or 'none' to unassign"),
        priority: S("string", "Priority name"),
        labels: S("array", "Replace labels", { items: { type: "string" } }),
        labels_add: S("array", "Labels to add", { items: { type: "string" } }),
        labels_remove: S("array", "Labels to remove", { items: { type: "string" } }),
        components: S("array", "Replace components", { items: { type: "string" } }),
        fix_versions: S("array", "Replace fix versions", { items: { type: "string" } }),
        due_date: S("string", "YYYY-MM-DD, or empty to clear"),
        epic_key: S("string", "Epic issue key (sets Epic Link)"),
        custom_fields: S(
          "object",
          "Custom (or any) fields by display NAME or id with plain values; Harbor converts by field type. E.g. {\"Story Points\": 5, \"Команда\": \"Frontend\", \"Срок\": \"2026-10-20\", \"Тестировщик\": \"ivan\", \"Метки клиента\": [\"A\",\"B\"]}. null clears. See jira_get_edit_fields for names and allowed values."
        ),
        fields: S("object", "Raw REST fields (already in Jira format)"),
      },
      ["issue_key"]
    ),
    run: async (conn, cache, a) => {
      const key = requireStr(a, "issue_key");
      const fields = await buildIssueFields(conn, cache, a);
      const update: Obj = {};
      const labelOps = [
        ...listArg(a.labels_add).map((l) => ({ add: l })),
        ...listArg(a.labels_remove).map((l) => ({ remove: l })),
      ];
      if (labelOps.length) {
        update.labels = labelOps;
      }
      if (!Object.keys(fields).length && !labelOps.length) {
        throw new Error("Nothing to update — pass at least one field.");
      }
      await jiraRequest(conn, "PUT", `/rest/api/2/issue/${encodeURIComponent(key)}`, {
        body: { ...(Object.keys(fields).length ? { fields } : {}), ...(labelOps.length ? { update } : {}) },
      });
      return { ok: true, issue: key, updated: [...Object.keys(fields), ...(labelOps.length ? ["labels"] : [])], url: issueUrl(conn, key) };
    },
  },
  {
    name: "jira_transition_issue",
    description:
      "Change issue status. 'transition' = transition id, transition name or target status name (see jira_get_transitions). Optional comment and fields (e.g. resolution).",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        transition: S("string", "Transition id / name / target status"),
        comment: S("string", "Comment to add with the transition"),
        fields: S("object", "Fields required by the transition screen, e.g. {\"resolution\": {\"name\": \"Done\"}}"),
      },
      ["issue_key", "transition"]
    ),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const wanted = requireStr(a, "transition").toLowerCase();
      const transitions = arr(
        obj(await jiraRequest(conn, "GET", `/rest/api/2/issue/${encodeURIComponent(key)}/transitions`)).transitions
      ).map(obj);
      const hit =
        transitions.find((t) => String(t.id) === wanted) ||
        transitions.find((t) => String(t.name).toLowerCase() === wanted) ||
        transitions.find((t) => String(named(t.to) || "").toLowerCase() === wanted);
      if (!hit) {
        throw new Error(
          `Transition "${a.transition}" is not available for ${key}. Available: ${transitions
            .map((t) => `${t.name} → ${named(t.to)} (id ${t.id})`)
            .join("; ") || "none"}`
        );
      }
      await jiraRequest(conn, "POST", `/rest/api/2/issue/${encodeURIComponent(key)}/transitions`, {
        body: {
          transition: { id: hit.id },
          ...(a.fields ? { fields: obj(a.fields) } : {}),
          ...(a.comment ? { update: { comment: [{ add: { body: String(a.comment) } }] } } : {}),
        },
      });
      return { ok: true, issue: key, transition: hit.name, status: named(hit.to), url: issueUrl(conn, key) };
    },
  },
  {
    name: "jira_assign_issue",
    description: "Assign an issue: login name, 'me', or 'none' to unassign.",
    inputSchema: schema(
      { issue_key: ISSUE_KEY, assignee: S("string", "Login name (see jira_search_users), 'me' or 'none'") },
      ["issue_key", "assignee"]
    ),
    run: async (conn, cache, a) => {
      const key = requireStr(a, "issue_key");
      const name = await resolveUserName(conn, cache, a.assignee);
      await jiraRequest(conn, "PUT", `/rest/api/2/issue/${encodeURIComponent(key)}/assignee`, { body: { name } });
      return { ok: true, issue: key, assignee: name, url: issueUrl(conn, key) };
    },
  },
  {
    name: "jira_link_issues",
    description:
      "Link two issues. 'type' is a link type name (see jira_get_link_types); outward_issue <outward phrase> inward_issue, e.g. Blocks: outward blocks inward.",
    inputSchema: schema(
      {
        type: S("string", "Link type name, e.g. Blocks / Relates / Duplicate"),
        outward_issue: S("string", "Issue on the outward side (e.g. the blocker)"),
        inward_issue: S("string", "Issue on the inward side (e.g. the blocked one)"),
        comment: S("string", "Optional comment"),
      },
      ["type", "outward_issue", "inward_issue"]
    ),
    run: async (conn, _c, a) => {
      await jiraRequest(conn, "POST", "/rest/api/2/issueLink", {
        body: {
          type: { name: requireStr(a, "type") },
          outwardIssue: { key: requireStr(a, "outward_issue") },
          inwardIssue: { key: requireStr(a, "inward_issue") },
          ...(a.comment ? { comment: { body: String(a.comment) } } : {}),
        },
      });
      return { ok: true };
    },
  },
  {
    name: "jira_add_worklog",
    description:
      "Log NEW work on an issue (time_spent like '1h 30m', optional started date-time and comment). To change an existing entry use jira_update_worklog; to remove one use jira_delete_worklog.",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        time_spent: S("string", "Jira duration, e.g. '2h', '1h 30m', '1d'"),
        started: S("string", "When the work started (ISO date-time; default now)"),
        comment: S("string", "Work description"),
      },
      ["issue_key", "time_spent"]
    ),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const r = obj(
        await jiraRequest(conn, "POST", `/rest/api/2/issue/${encodeURIComponent(key)}/worklog`, {
          body: {
            timeSpent: requireStr(a, "time_spent"),
            ...(a.comment ? { comment: String(a.comment) } : {}),
            ...(a.started ? { started: jiraDateTime(a.started) } : {}),
          },
        })
      );
      return { ok: true, issue: key, worklog_id: r.id, time_spent: r.timeSpent };
    },
  },
  {
    name: "jira_update_worklog",
    description:
      "Change an existing work log entry (time spent, comment, start). Get worklog_id from jira_get_worklogs. Only passed values change.",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        worklog_id: S("string", "Worklog id (from jira_get_worklogs)"),
        time_spent: S("string", "New Jira duration, e.g. '45m', '1h 30m'"),
        started: S("string", "New start (ISO date-time)"),
        comment: S("string", "New work description"),
      },
      ["issue_key", "worklog_id"]
    ),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const id = requireStr(a, "worklog_id");
      const body: Obj = {
        ...(a.time_spent ? { timeSpent: String(a.time_spent) } : {}),
        ...(a.comment !== undefined ? { comment: String(a.comment) } : {}),
        ...(a.started ? { started: jiraDateTime(a.started) } : {}),
      };
      if (!Object.keys(body).length) {
        throw new Error("Nothing to update — pass time_spent, comment or started.");
      }
      const r = obj(
        await jiraRequest(
          conn,
          "PUT",
          `/rest/api/2/issue/${encodeURIComponent(key)}/worklog/${encodeURIComponent(id)}`,
          { query: { adjustEstimate: "auto" }, body }
        )
      );
      return { ok: true, issue: key, worklog_id: r.id ?? id, time_spent: r.timeSpent, started: r.started };
    },
  },
  {
    name: "jira_delete_worklog",
    description:
      "Delete a work log entry (remaining estimate is adjusted automatically). Get worklog_id from jira_get_worklogs.",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        worklog_id: S("string", "Worklog id (from jira_get_worklogs)"),
      },
      ["issue_key", "worklog_id"]
    ),
    run: async (conn, _c, a) => {
      const key = requireStr(a, "issue_key");
      const id = requireStr(a, "worklog_id");
      await jiraRequest(
        conn,
        "DELETE",
        `/rest/api/2/issue/${encodeURIComponent(key)}/worklog/${encodeURIComponent(id)}`,
        { query: { adjustEstimate: "auto" } }
      );
      return { ok: true, issue: key, deleted_worklog_id: id };
    },
  },
  {
    name: "jira_get_tempo_attributes",
    description:
      "Tempo Timesheets work attributes (e.g. «Вид работ» / work type): key, name, type, required and allowed list values (label + code). Use before jira_update_tempo_worklog.",
    inputSchema: schema({}),
    run: async (conn, cache) =>
      (await tempoAttributes(conn, cache)).map((a) => ({
        id: a.id,
        key: a.key,
        name: a.name,
        type: tempoTypeOf(a),
        required: a.required,
        ...(tempoOptions(a).length
          ? { allowed: tempoOptions(a).map((o) => ({ label: o.name, value: o.value })) }
          : {}),
        ...(tempoTypeOf(a).toUpperCase() === "ACCOUNT"
          ? { values_from: "Tempo Accounts — jira_get_tempo_accounts(project_key); the worklog stores the account key" }
          : {}),
      })),
  },
  {
    name: "jira_get_tempo_accounts",
    description:
      "Tempo Accounts (values of ACCOUNT-type work attributes such as «Вид работ»): key, name, status, customer, category. With project_key — only accounts linked to that project (allowed on its worklogs). Optional text filter.",
    inputSchema: schema({
      project_key: S("string", "Only accounts linked to this project"),
      query: S("string", "Filter by part of name or key"),
      include_archived: S("boolean", "Include closed / archived accounts (default false)"),
    }),
    run: async (conn, _c, a) => {
      const q = String(a.query || "").toLowerCase();
      const accounts = (await tempoAccounts(conn, str(a.project_key)))
        .filter((x) => a.include_archived || !["CLOSED", "ARCHIVED"].includes(String(x.status || "").toUpperCase()))
        .filter((x) => !q || `${x.key} ${x.name}`.toLowerCase().includes(q))
        .map(shapeTempoAccount);
      return { total: accounts.length, accounts };
    },
  },
  {
    name: "jira_get_tempo_worklogs",
    description:
      "Tempo worklogs of an issue with their Tempo attributes (work type etc.) and Tempo/Jira worklog ids. Optional date range YYYY-MM-DD (default: last 90 days).",
    inputSchema: schema(
      {
        issue_key: ISSUE_KEY,
        from: S("string", "From date YYYY-MM-DD"),
        to: S("string", "To date YYYY-MM-DD"),
      },
      ["issue_key"]
    ),
    run: async (conn, _c, a) => {
      const day = (d: Date) => d.toISOString().slice(0, 10);
      const to = str(a.to) || day(new Date());
      const from = str(a.from) || day(new Date(Date.now() - 90 * 24 * 3600 * 1000));
      const r = await tempoRequest(conn, "POST", "/rest/tempo-timesheets/4/worklogs/search", {
        body: { from, to, taskKey: [requireStr(a, "issue_key")] },
      });
      return arr(r).map(shapeTempoWorklog);
    },
  },
  {
    name: "jira_update_tempo_worklog",
    description:
      "Change a Tempo worklog: work attributes (by attribute name/key → option label or code, see jira_get_tempo_attributes), time spent, comment, start. worklog_id = Tempo or Jira worklog id (see jira_get_tempo_worklogs). Other values stay as they are.",
    inputSchema: schema(
      {
        worklog_id: S("string", "Tempo worklog id (or Jira worklog id)"),
        attributes: S(
          "object",
          "E.g. {\"Вид работ\": \"Разработка\"} — attribute name/key → allowed label or code; for ACCOUNT attributes an account name or key (see jira_get_tempo_accounts)"
        ),
        time_spent: S("string", "New duration, e.g. '45m', '1h 30m'"),
        comment: S("string", "New work description"),
        started: S("string", "New start date-time (ISO)"),
      },
      ["worklog_id"]
    ),
    run: async (conn, cache, a) => {
      const id = requireStr(a, "worklog_id");
      const current = obj(
        await tempoRequest(conn, "GET", `/rest/tempo-timesheets/4/worklogs/${encodeURIComponent(id)}`)
      );
      if (!Object.keys(current).length) {
        throw new Error(`Tempo worklog ${id} not found`);
      }
      const attributes: Obj = { ...obj(current.attributes) };
      const issueKey = String(obj(current.issue).key ?? current.originTaskId ?? "");
      const projectKey =
        str(obj(current.issue).projectKey) ??
        (issueKey.includes("-") ? issueKey.slice(0, issueKey.lastIndexOf("-")) : undefined);
      for (const [k, v] of Object.entries(obj(a.attributes))) {
        const [key, entry] = await resolveTempoAttribute(conn, cache, k, v, projectKey);
        attributes[key] = entry;
      }
      const timeSpentSeconds = a.time_spent
        ? parseJiraDuration(a.time_spent)
        : Number(current.timeSpentSeconds);
      const body: Obj = {
        originTaskId: obj(current.issue).key ?? current.originTaskId,
        worker: current.worker,
        started: a.started ? String(jiraDateTime(a.started)).slice(0, 23).replace("T", " ") : current.started,
        timeSpentSeconds,
        billableSeconds:
          a.time_spent || current.billableSeconds === undefined ? timeSpentSeconds : current.billableSeconds,
        comment: a.comment !== undefined ? String(a.comment) : current.comment,
        attributes,
      };
      const r = await tempoRequest(
        conn,
        "PUT",
        `/rest/tempo-timesheets/4/worklogs/${encodeURIComponent(String(current.tempoWorklogId ?? id))}`,
        { body }
      );
      return { ok: true, worklog: shapeTempoWorklog(Array.isArray(r) ? r[0] : r) };
    },
  },
  {
    name: "jira_add_issues_to_sprint",
    description: "Move issues into a sprint.",
    inputSchema: schema(
      {
        sprint_id: S("number", "Sprint id (from jira_get_sprints)"),
        issue_keys: S("array", "Issue keys", { items: { type: "string" } }),
      },
      ["sprint_id", "issue_keys"]
    ),
    run: async (conn, _c, a) => {
      const issues = listArg(a.issue_keys);
      if (!issues.length) {
        throw new Error('"issue_keys" is required');
      }
      await jiraRequest(conn, "POST", `/rest/agile/1.0/sprint/${clampInt(a.sprint_id, 0, 0, Number.MAX_SAFE_INTEGER)}/issue`, {
        body: { issues },
      });
      return { ok: true, moved: issues };
    },
  },
  {
    name: "jira_move_issues_to_backlog",
    description: "Move issues out of their sprint into the backlog.",
    inputSchema: schema(
      { issue_keys: S("array", "Issue keys", { items: { type: "string" } }) },
      ["issue_keys"]
    ),
    run: async (conn, _c, a) => {
      const issues = listArg(a.issue_keys);
      if (!issues.length) {
        throw new Error('"issue_keys" is required');
      }
      await jiraRequest(conn, "POST", "/rest/agile/1.0/backlog/issue", { body: { issues } });
      return { ok: true, moved: issues };
    },
  },
];

/** Tool names that change Jira (hidden in Plan / Ask). */
export const JIRA_NATIVE_WRITE_TOOLS = new Set([
  "jira_add_comment",
  "jira_create_issue",
  "jira_update_issue",
  "jira_transition_issue",
  "jira_assign_issue",
  "jira_link_issues",
  "jira_add_worklog",
  "jira_update_worklog",
  "jira_delete_worklog",
  "jira_update_tempo_worklog",
  "jira_add_issues_to_sprint",
  "jira_move_issues_to_backlog",
]);

/** MCP-client-shaped wrapper used by McpManager (no child process). */
export function createJiraNativeClient(conn: JiraConn): {
  listTools(): Promise<{ tools: Array<{ name: string; description: string; inputSchema: Obj }> }>;
  callTool(req: { name: string; arguments?: Record<string, unknown> }): Promise<{
    content: Array<{ type: "text"; text: string }>;
    isError?: boolean;
  }>;
  close(): Promise<void>;
} {
  const cache: Caches = {};
  const byName = new Map(JIRA_NATIVE_TOOLS.map((t) => [t.name, t]));
  return {
    async listTools() {
      return {
        tools: JIRA_NATIVE_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      };
    },
    async callTool(req) {
      const tool = byName.get(req.name);
      if (!tool) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: `Unknown Jira tool: ${req.name}` }) }],
          isError: true,
        };
      }
      try {
        const result = await tool.run(conn, cache, obj(req.arguments));
        return { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { content: [{ type: "text", text: JSON.stringify({ error: message }) }], isError: true };
      }
    },
    async close() {
      // stateless HTTP — nothing to close
    },
  };
}
