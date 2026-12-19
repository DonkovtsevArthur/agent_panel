/**
 * Per-provider API key resolution — the single place every host path asks for
 * a key: the Pi loopback proxy (`getKey`), utility LLM calls (titles, commit
 * messages), the JetBrains sidecar and the Figma host.
 *
 * Non-static auth kinds come from the provider row (`providers[].auth` of a
 * plugin manifest, see docs/plugins.md):
 *
 * - `keycloak-cli` — the host reads the `gennadiy` CLI store and refreshes the
 *   access token with the offline refresh token (no plugin code involved);
 * - `command` — the plugin ships the script that produces the token, the host
 *   only runs it (`plugins/authRuntime`).
 *
 * vscode-free: config rows are passed structurally, so the test runner and the
 * JetBrains sidecar use exactly the same logic.
 */
import {
  looksLikeGennadiyGateway,
  providerAuthKind,
  readGennadiyAccessToken,
  type ProviderAuthDeclaration,
  type GennadiyProviderProbe,
} from "./gennadiyAuth";
import {
  keycloakConfigFor,
  refreshGennadiyAccessToken,
} from "./gennadiyTokenRefresh";
import { pluginAuthToken } from "./plugins/authRuntime";

/** Structural provider row (AgentProvider / ModelEndpoint satisfy it). */
export interface ProviderAuthProbe extends GennadiyProviderProbe {
  id: string;
  apiKey?: string;
}

/** True when the row's key is not a static string but a live/plugin token. */
export function providerHasPluginAuth(provider: GennadiyProviderProbe): boolean {
  const kind = providerAuthKind(provider);
  return kind === "keycloak-cli" || kind === "command";
}

/** Login is needed when a provider with non-static auth gets a 401. */
export function providerNeedsAuthLogin(provider: GennadiyProviderProbe): boolean {
  return providerHasPluginAuth(provider);
}

/**
 * What a 401 on this row should offer ("" = just the API-key field):
 *
 * - `command-login`  — the plugin ships `auth.command.loginCommand`;
 * - `keycloak-login` — an explicit `keycloak-cli` declaration (legacy host
 *   path with its own device flow);
 * - `install-plugin` — a legacy corporate gateway row without an `auth` block:
 *   "refresh arrives with the plugin", so the 401 hint is «установите плагин /
 *   войдите» (FR-AUT-01) instead of a dead end;
 * - `""`             — a static-key row, or `command` without `loginCommand`
 *   (honest API-key hint, never a prompt for a missing script — FR-AUT-06).
 */
export type ProviderAuthRecovery =
  | "command-login"
  | "keycloak-login"
  | "install-plugin"
  | "";

export function providerAuthRecovery(
  provider: GennadiyProviderProbe
): ProviderAuthRecovery {
  const kind = providerAuthKind(provider);
  if (kind === "command") {
    return provider.auth?.command?.loginCommand ? "command-login" : "";
  }
  if (kind === "keycloak-cli") {
    return "keycloak-login";
  }
  // A bare row that merely *looks like* the gateway: point at the provider
  // plugin instead of a bare API-key field. This is the complement of
  // `inheritPluginAuth` — when a plugin is installed the row inherits its
  // `command` auth and gets a real `command-login` from the branch above.
  return looksLikeGennadiyGateway(provider) ? "install-plugin" : "";
}

/**
 * Recovery of the provider looked up **by id only**. An unknown id must never
 * fall back to "any provider with plugin auth" — that showed one provider's
 * sign-in prompt for another provider's 401 (question #7 in spec §8).
 */
export function providerAuthRecoveryForId(
  providers: readonly GennadiyProviderProbe[],
  providerId: string
): ProviderAuthRecovery {
  const id = String(providerId || "").trim();
  const provider = id
    ? providers.find((row) => String(row.id || "").trim() === id)
    : undefined;
  return provider ? providerAuthRecovery(provider) : "";
}

/**
 * True when the provider offers an interactive sign-in entry point: the
 * Keycloak device flow (`keycloak-cli`) or a plugin `command.loginCommand`.
 * Drives the Settings sign-in button in both hosts.
 */
export function providerHasInteractiveAuth(provider: GennadiyProviderProbe): boolean {
  const kind = providerAuthKind(provider);
  if (kind === "keycloak-cli") {
    return true;
  }
  return kind === "command" && Boolean(provider.auth?.command?.loginCommand);
}

/** Declared auth of a provider row (helper for callers without the type). */
export function providerAuth(
  provider: GennadiyProviderProbe
): ProviderAuthDeclaration | undefined {
  return provider.auth;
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
  const kind = providerAuthKind(provider);
  if (kind === "keycloak-cli") {
    // FR-AUT-04: only a live CLI-store token is served from cache — a pasted
    // static key must not shadow the refresh, or the row dies with a 401 on
    // the stale key once the store is empty or expired.
    const live = force ? "" : readGennadiyAccessToken();
    if (live) {
      return live;
    }
    const refreshed = await refreshGennadiyAccessToken({
      force: true,
      // FR-AUT-05: the row's own SSO endpoint; the synced global is only the
      // fallback for rows that declare none.
      keycloak: keycloakConfigFor(provider.auth),
    });
    if (refreshed) {
      return refreshed;
    }
    return String(provider.apiKey || "");
  }
  if (kind === "command") {
    const token = await pluginAuthToken(provider.id, provider.auth || {}, {
      force,
    });
    return token || String(provider.apiKey || "");
  }
  return String(provider.apiKey || "");
}

/**
 * openaiClient per-request key resolver: rows with a declared auth get the
 * resolved live token, everything else keeps its configured key.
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
