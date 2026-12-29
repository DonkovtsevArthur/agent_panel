/**
 * Per-provider API key resolution — the single place every host path asks for
 * a key: the Pi loopback proxy (`getKey`), utility LLM calls (titles, commit
 * messages), the JetBrains sidecar and the Figma host.
 *
 * Non-static auth kinds come from the provider row (`providers[].auth` of a
 * plugin manifest or a legacy user-settings row, see docs/plugins.md):
 *
 * - `command` — the plugin ships the script that produces the token, the host
 *   only runs it (`plugins/authRuntime`);
 * - `keycloak-cli` — a legacy declaration kept for old installs. The host no
 *   longer reads or refreshes any corporate token store itself: when a plugin
 *   with `command` auth covers the same provider/gateway, `inheritPluginAuth`
 *   (`plugins/manifest.ts`) routes the row to that plugin's scripts — the same
 *   store, so an old session keeps working without a re-login (docs/plugins.md
 *   → «Мост старой дистрибуции: keycloak-cli → плагин»). Without such a
 *   plugin the row keeps its configured static key and the 401 recovery points
 *   at the provider plugin.
 *
 * vscode-free: config rows are passed structurally, so the test runner and the
 * JetBrains sidecar use exactly the same logic.
 */
import { pluginAuthToken } from "./plugins/authRuntime";

/** One `auth.command` declaration (the plugin's token / login scripts). */
export interface ProviderCommandAuth {
  /** Resolved absolute script path (the loader resolves it inside the plugin). */
  exec?: string;
  /** Optional sign-in script run by «Войти». */
  loginCommand?: string;
  /** Optional read-only status script. */
  statusCommand?: string;
  /** Optional localized sign-in button label. */
  loginLabel?: { ru?: string; en?: string };
  timeoutMs?: number;
  loginTimeoutMs?: number;
  /** Env var names passed through to the script. */
  env?: string[];
}

/** Legacy `keycloak-cli` endpoint block (kept for old manifests / rows). */
export interface ProviderKeycloakDeclaration {
  url?: string;
  realm?: string;
  clientId?: string;
  clientSecretEnv?: string;
}

/**
 * Non-static auth declared by a provider row (`contributes.providers[].auth`
 * in a plugin manifest, or a legacy `auth` block in user settings). Structural
 * on purpose: this module stays vscode-free and must not depend on the plugin
 * loader.
 */
export interface ProviderAuthDeclaration {
  kind?: string;
  keycloak?: ProviderKeycloakDeclaration;
  command?: ProviderCommandAuth;
}

/** Provider rows that may carry an explicit auth declaration. */
export interface ProviderProbe {
  id?: string;
  name?: string;
  baseUrl?: string;
  auth?: ProviderAuthDeclaration;
}

/** Declared non-static auth kind of a provider row ("" = plain static key). */
export function providerAuthKind(provider: ProviderProbe): string {
  return String(provider?.auth?.kind || "").trim();
}

/**
 * Word-match probe used **only** for UX hints («установите плагин» on a 401):
 * the row merely *looks like* a gateway whose refresh arrives with a provider
 * plugin (id / name / baseUrl mention it) and declares no auth at all.
 *
 * This must never route tokens, login or refresh — those need the explicit
 * `auth` block (see {@link providerHasPluginAuth} / `inheritPluginAuth`).
 * Keeping the two apart is the whole point: the hint is harmless UX, taking
 * over a row's key is not.
 */
const GATEWAY_HINT = /gennadiy/i;

export function matchesGatewayHint(provider: ProviderProbe): boolean {
  const id = String(provider?.id || "").trim();
  const name = String(provider?.name || "").trim();
  const baseUrl = String(provider?.baseUrl || "").trim();
  return (
    GATEWAY_HINT.test(id) ||
    GATEWAY_HINT.test(name) ||
    GATEWAY_HINT.test(baseUrl)
  );
}

/** Structural provider row (AgentProvider / ModelEndpoint satisfy it). */
export interface ProviderAuthProbe extends ProviderProbe {
  id: string;
  apiKey?: string;
}

/**
 * True when the row's key is not a static string but a live/plugin token.
 */
export function providerHasPluginAuth(provider: ProviderProbe): boolean {
  const kind = providerAuthKind(provider);
  return kind === "keycloak-cli" || kind === "command";
}

/**
 * Whether an endpoint has usable key material at all: a configured static key
 * **or** a declared auth whose live token the shared resolver serves per
 * request. Rows with plugin auth often keep no static key — the token lives
 * with the plugin script — and must not look "unconfigured" to callers that
 * only know the endpoint (utility LLM calls, the LM provider).
 */
export function endpointHasUsableKey(endpoint: {
  apiKey?: string;
  auth?: ProviderAuthDeclaration;
}): boolean {
  return Boolean(String(endpoint.apiKey || "").trim() || endpoint.auth);
}

/** Login is needed when a provider with non-static auth gets a 401. */
export function providerNeedsAuthLogin(provider: ProviderProbe): boolean {
  return providerHasPluginAuth(provider);
}

/**
 * What a 401 on this row should offer ("" = just the API-key field):
 *
 * - `command-login`  — the row runs `auth.command.loginCommand` (the plugin's
 *   sign-in script; a legacy `keycloak-cli` row stitched to a plugin by
 *   `inheritPluginAuth` lands here too);
 * - `install-plugin` — a legacy corporate row the host cannot sign in itself
 *   (`keycloak-cli` without plugin scripts, or a row that merely looks like
 *   the gateway): "refresh arrives with the plugin", so the 401 hint is
 *   «установите плагин / войдите» (FR-AUT-01) instead of a dead end;
 * - `""`             — a static-key row, or `command` without `loginCommand`
 *   (honest API-key hint, never a prompt for a missing script — FR-AUT-06).
 */
export type ProviderAuthRecovery = "command-login" | "install-plugin" | "";

export function providerAuthRecovery(
  provider: ProviderProbe
): ProviderAuthRecovery {
  const kind = providerAuthKind(provider);
  if (provider.auth?.command?.loginCommand) {
    return "command-login";
  }
  if (kind === "command") {
    // FR-AUT-06: no `loginCommand` — the API-key field is the only honest
    // recovery; never a prompt for a script that does not exist.
    return "";
  }
  if (kind === "keycloak-cli") {
    // Legacy declaration: the host ships no sign-in for it any more — the
    // provider plugin does (same store). Point there.
    return "install-plugin";
  }
  // A bare row that merely *looks like* the gateway: point at the provider
  // plugin instead of a bare API-key field. This is the complement of
  // `inheritPluginAuth` — when a plugin is installed the row inherits its
  // `command` auth and gets a real `command-login` from the branch above.
  return matchesGatewayHint(provider) ? "install-plugin" : "";
}

/**
 * Recovery of the provider looked up **by id only**. An unknown id must never
 * fall back to "any provider with plugin auth" — that showed one provider's
 * sign-in prompt for another provider's 401 (question #7 in spec §8).
 */
export function providerAuthRecoveryForId(
  providers: readonly ProviderProbe[],
  providerId: string
): ProviderAuthRecovery {
  const id = String(providerId || "").trim();
  const provider = id
    ? providers.find((row) => String(row.id || "").trim() === id)
    : undefined;
  return provider ? providerAuthRecovery(provider) : "";
}

/**
 * True when the provider offers an interactive sign-in entry point: a plugin
 * `command.loginCommand` (also stitched onto legacy `keycloak-cli` rows by
 * `inheritPluginAuth`). Drives the Settings sign-in button in both hosts.
 */
export function providerHasInteractiveAuth(provider: ProviderProbe): boolean {
  return Boolean(provider.auth?.command?.loginCommand);
}

/** Declared auth of a provider row (helper for callers without the type). */
export function providerAuth(
  provider: ProviderProbe
): ProviderAuthDeclaration | undefined {
  return provider.auth;
}

/**
 * Parse a structural `auth` block off a raw user-settings row (old corporate
 * installs store `auth.kind: "keycloak-cli"` + `auth.keycloak` there). Keeps
 * the shape that `ProviderAuthDeclaration` declares; anything unrecognized is
 * dropped rather than guessed at.
 */
export function parseProviderAuthDeclaration(
  raw: unknown
): ProviderAuthDeclaration | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const row = raw as Record<string, unknown>;
  const kind = String(row.kind || "").trim();
  if (!kind) {
    return undefined;
  }
  const auth: ProviderAuthDeclaration = { kind };
  const kc = row.keycloak;
  if (kc && typeof kc === "object" && !Array.isArray(kc)) {
    const source = kc as Record<string, unknown>;
    const keycloak: ProviderKeycloakDeclaration = {};
    for (const key of ["url", "realm", "clientId", "clientSecretEnv"] as const) {
      const value = String(source[key] || "").trim();
      if (value) {
        keycloak[key] = value;
      }
    }
    auth.keycloak = keycloak;
  }
  const command = row.command;
  if (command && typeof command === "object" && !Array.isArray(command)) {
    const source = command as Record<string, unknown>;
    const parsed: ProviderCommandAuth = {};
    for (const key of ["exec", "loginCommand", "statusCommand"] as const) {
      const value = String(source[key] || "").trim();
      if (value) {
        parsed[key] = value;
      }
    }
    for (const key of ["timeoutMs", "loginTimeoutMs"] as const) {
      const value = Number(source[key]);
      if (Number.isFinite(value) && value > 0) {
        parsed[key] = Math.floor(value);
      }
    }
    const label = source.loginLabel;
    if (label && typeof label === "object" && !Array.isArray(label)) {
      const next: { ru?: string; en?: string } = {};
      for (const lang of ["ru", "en"] as const) {
        const value = String((label as Record<string, unknown>)[lang] || "").trim();
        if (value) {
          next[lang] = value;
        }
      }
      if (next.ru || next.en) {
        parsed.loginLabel = next;
      }
    }
    const env = source.env;
    if (Array.isArray(env)) {
      const names = env.map((name) => String(name || "").trim()).filter(Boolean);
      if (names.length) {
        parsed.env = names;
      }
    }
    auth.command = parsed;
  }
  return auth;
}

/**
 * Current key for one request. `force` asks for a rotation after a 401.
 * Never throws: on failure returns the provider's configured static key (or
 * ""), so the request fails with a normal 401 instead of a broken turn.
 */
export async function resolveProviderApiKey(
  provider: ProviderAuthProbe,
  force = false
): Promise<string> {
  const auth = provider.auth;
  if (auth?.command?.exec) {
    // The plugin's script owns the token store and the refresh (FR-AUT-04:
    // the pasted static key never shadows the live session).
    const token = await pluginAuthToken(provider.id, auth, { force });
    return token || String(provider.apiKey || "");
  }
  // `keycloak-cli` without plugin scripts: nothing the host may run — the
  // configured key stands and the 401 recovery names the provider plugin.
  return String(provider.apiKey || "");
}

/**
 * Live key for an endpoint known only by its base URL (utility LLM calls,
 * the VS Code LM provider): rows with a declared auth get the resolved live
 * token, everything else keeps its configured key.
 */
export function createProviderApiKeyResolver(
  findProviderByBaseUrl: (baseUrl: string) => ProviderAuthProbe | undefined
): (baseUrl: string, apiKey: string) => Promise<string> {
  return async (baseUrl, apiKey) => {
    const provider = findProviderByBaseUrl(baseUrl);
    if (!provider || !providerHasPluginAuth(provider)) {
      return apiKey;
    }
    return (await resolveProviderApiKey(provider)) || apiKey;
  };
}
