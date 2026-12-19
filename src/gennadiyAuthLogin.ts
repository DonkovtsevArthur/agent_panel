/**
 * VS Code side of Gennadiy corporate login.
 *
 * Preferred: native Keycloak **device flow** (same SSO form as
 * `gennadiy auth login`) opened in the system browser — no CLI, no terminal.
 * Fallback: run `gennadiy auth login` in a terminal when the browser flow
 * cannot start.
 */

import * as vscode from "vscode";
import { resolveUiLanguage } from "./i18n";
import { findProviderByBaseUrl, getConfig } from "./config";
import type { AgentProvider } from "./config";
import {
  gennadiyAuthEmail,
  isGennadiyProvider,
  providerAuthKind,
  type ProviderKeycloakAuth,
  readGennadiyAccessToken,
} from "./gennadiyAuth";
import {
  gennadiyDeviceLoginHint,
  pollKeycloakDeviceToken,
  startKeycloakDeviceFlow,
  writeGennadiyAuthStore,
  type KeycloakDeviceConfig,
} from "./keycloakDeviceAuth";
import {
  gennadiyKeycloakConfig,
  keycloakConfigFor,
  refreshGennadiyAccessToken,
  setGennadiyRefreshHooks,
  startGennadiyKeepAlive,
} from "./gennadiyTokenRefresh";
import {
  createProviderApiKeyResolver,
  providerAuthRecovery,
  providerAuthRecoveryForId,
} from "./providerAuth";
import { describePluginAuthFailure, resetPluginAuthCache, runPluginAuthScript } from "./plugins/authRuntime";
import { setOpenAIApiKeyResolver } from "./openaiClient";

export interface PluginCommandLoginResult {
  ok: boolean;
  error?: string;
  output?: string;
  cancelled?: boolean;
}

/**
 * Run a plugin provider's `auth.command.loginCommand` (generic helper for
 * Settings «Войти» and the 401 prompt). Clears the token cache afterwards so
 * the next request picks up the fresh session.
 */
const pluginCommandLoginsInFlight = new Set<string>();

export async function runPluginCommandLogin(
  provider: AgentProvider,
  options: { signal?: AbortSignal } = {}
): Promise<PluginCommandLoginResult> {
  const key = String(provider.id || "").trim() || "__default__";
  if (pluginCommandLoginsInFlight.has(key)) {
    return {
      ok: false,
      error: "sign-in is already in progress",
      output: "",
      cancelled: false,
    };
  }
  pluginCommandLoginsInFlight.add(key);
  try {
    const result = await runPluginAuthScript(
      provider.id,
      provider.auth || {},
      { login: true, signal: options.signal }
    );
    resetPluginAuthCache();
    return {
      ok: result.ok,
      error: result.error,
      output: result.output,
      cancelled: !result.ok && /cancel/i.test(String(result.error || "")),
    };
  } finally {
    pluginCommandLoginsInFlight.delete(key);
  }
}

/**
 * Generic interactive sign-in for a provider row (Settings button / status
 * click): plugin `command.loginCommand` or the Gennadiy Keycloak device flow.
 * Returns false when the provider has no interactive login.
 */
export async function openProviderAuthLogin(
  providerId: string
): Promise<boolean> {
  const provider = getConfig().providers.find((p) => p.id === providerId);
  if (!provider) {
    return false;
  }
  const kind = providerAuthKind(provider);
  if (kind === "command" && provider.auth?.command?.loginCommand) {
    const lang = resolveUiLanguage(getConfig().language);
    const label = provider.name || provider.id;
    const result = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title:
          lang === "ru"
            ? `Провайдер «${label}»: вход…`
            : `Provider “${label}”: signing in…`,
        cancellable: true,
      },
      (_progress, cancel) => {
        const abort = new AbortController();
        cancel.onCancellationRequested(() => abort.abort());
        return runPluginCommandLogin(provider, { signal: abort.signal });
      }
    );
    if (result.ok) {
      void vscode.window.showInformationMessage(
        lang === "ru"
          ? `Провайдер «${label}»: вход выполнен.`
          : `Provider “${label}”: signed in.`
      );
    } else if (result.cancelled) {
      void vscode.window.showInformationMessage(
        lang === "ru"
          ? `Провайдер «${label}»: вход отменён.`
          : `Provider “${label}”: sign-in cancelled.`
      );
    } else {
      const detail =
        describePluginAuthFailure(result) ||
        (lang === "ru" ? "нет вывода скрипта" : "the script printed nothing");
      void vscode.window.showWarningMessage(
        lang === "ru"
          ? `Провайдер «${label}»: вход не удался — ${detail}`
          : `Provider “${label}”: sign-in failed — ${detail}`
      );
    }
    return true;
  }
  if (kind === "keycloak-cli" || isGennadiyProvider(provider)) {
    await openGennadiyAuthLogin({ keycloak: keycloakConfigFor(provider?.auth) });
    return true;
  }
  return false;
}

export const GENNADIY_AUTH_LOGIN_COMMAND = "gennadiy auth login";

/** Terminal name shown in the panel while the device-flow login runs. */
const GENNADIY_AUTH_TERMINAL = "Harbor: Gennadiy Auth";

let nativeLoginInFlight = false;
/** One "session expired" toast until the next successful sign-in. */
let expiredPromptShown = false;

/**
 * Refresh the Keycloak access token via the offline refresh token (30 min
 * access). Safe to call before every run; concurrent callers share one
 * network refresh. Settings sync runs from the refresh hooks.
 */
export async function ensureGennadiyAccessToken(): Promise<string> {
  return refreshGennadiyAccessToken();
}

/**
 * Wire seamless refresh for the extension host: settings copy of the token
 * after each refresh, a sign-in prompt once the offline session is gone, and
 * per-request keys for utility LLM calls (titles, commit messages, …).
 */
export function registerGennadiyRefreshHooks(): void {
  setGennadiyRefreshHooks({
    onRefreshed: async () => {
      expiredPromptShown = false;
      await syncGennadiyTokenToSettings();
    },
    onRejected: () => {
      void promptGennadiySessionExpired();
    },
  });
  // Utility calls (titles, commit messages, …) know only the endpoint — the
  // provider row supplies its auth declaration, so both `keycloak-cli` and
  // plugin `command` providers get a live token.
  setOpenAIApiKeyResolver(createProviderApiKeyResolver(findProviderByBaseUrl));
}

/**
 * Keep the Keycloak offline session alive while VS Code is open so the
 * sign-in form only returns after a long idle stretch.
 */
export function startGennadiyTokenKeepAlive(): vscode.Disposable {
  const stop = startGennadiyKeepAlive({
    shouldRun: () =>
      getConfig().providers.some((p) => isGennadiyProvider(p)),
  });
  return new vscode.Disposable(stop);
}

async function promptGennadiySessionExpired(): Promise<void> {
  if (expiredPromptShown || nativeLoginInFlight) {
    return;
  }
  expiredPromptShown = true;
  const lang = resolveUiLanguage(getConfig().language);
  const login = lang === "ru" ? "Войти (Keycloak)" : "Sign in (Keycloak)";
  const pick = await vscode.window.showWarningMessage(
    lang === "ru"
      ? "Gennadiy: сессия Keycloak истекла, автообновление токена невозможно. Войдите заново."
      : "Gennadiy: the Keycloak session has expired and the token cannot be refreshed. Sign in again.",
    login
  );
  if (pick === login) {
    // Session expiry is not tied to one row — the synced global endpoint.
    await openGennadiyAuthLogin();
  }
}

/**
 * True when the failing provider gets a sign-in prompt instead of a bare
 * API-key field: non-static auth (`keycloak-cli` / plugin `command` with a
 * login script) or a legacy corporate gateway row («установите плагин /
 * войдите»). Looked up **by id only** — never another provider's auth.
 */
export function providerNeedsAuthLogin(providerId: string): boolean {
  return providerAuthRecoveryForId(getConfig().providers, providerId) !== "";
}

/**
 * `keycloak-cli` only: the pre-turn warm-up refreshes the CLI-store token.
 * Plugin `command` providers resolve their own key per request (the script
 * decides when to rotate), so they are not warmed here.
 */
export function providerNeedsKeycloakRefresh(providerId: string): boolean {
  const provider = getConfig().providers.find((p) => p.id === providerId);
  return Boolean(provider && providerAuthKind(provider) === "keycloak-cli");
}

/**
 * After a successful CLI login, copy the live access token into
 * `agentPanel.providers[].apiKey` for Gennadiy rows so every host path
 * (chat turns, commit message, autocomplete) uses it even without live lookup.
 */
export async function syncGennadiyTokenToSettings(): Promise<boolean> {
  const token = readGennadiyAccessToken();
  if (!token) {
    return false;
  }
  const cfg = vscode.workspace.getConfiguration("agentPanel");
  const raw = cfg.get<Array<Record<string, unknown>>>("providers");
  if (!Array.isArray(raw) || !raw.length) {
    return false;
  }
  let changed = false;
  const next = raw.map((row) => {
    if (
      !isGennadiyProvider({
        id: String(row?.id || ""),
        name: String(row?.name || ""),
        baseUrl: String(row?.baseUrl || ""),
        auth: row?.auth as ProviderKeycloakAuth | undefined,
      })
    ) {
      return row;
    }
    if (String(row?.apiKey || "") === token) {
      return row;
    }
    changed = true;
    return { ...row, apiKey: token };
  });
  if (changed) {
    await cfg.update("providers", next, vscode.ConfigurationTarget.Global);
  }
  return changed;
}

/**
 * Native Keycloak device flow: open the corporate SSO form in the browser
 * (same page as `gennadiy auth login`), poll tokens, persist them. `keycloak`
 * selects the SSO of the failing provider row (FR-AUT-05).
 */
export async function openGennadiyAuthLoginNative(options?: {
  keycloak?: KeycloakDeviceConfig;
}): Promise<boolean> {
  const lang = resolveUiLanguage(getConfig().language);
  if (nativeLoginInFlight) {
    void vscode.window.showInformationMessage(
      lang === "ru"
        ? "Gennadiy: вход уже выполняется — завершите его в браузере."
        : "Gennadiy: sign-in already in progress — finish it in the browser."
    );
    return true;
  }
  // Endpoint comes from the provider declaration (plugin manifest), not from
  // build flags: Marketplace builds ship none.
  const keycloak = options?.keycloak ?? gennadiyKeycloakConfig();
  if (!keycloak.url) {
    void vscode.window.showWarningMessage(
      lang === "ru"
        ? "Gennadiy: не задан endpoint Keycloak — установите плагин с провайдером (auth.keycloak) или войдите через gennadiy auth login."
        : "Gennadiy: no Keycloak endpoint configured — install the provider plugin (auth.keycloak) or sign in with gennadiy auth login."
    );
    return false;
  }
  nativeLoginInFlight = true;
  try {
    const start = await startKeycloakDeviceFlow(keycloak);
    await vscode.env.openExternal(vscode.Uri.parse(start.verificationUriComplete));
    // Progress notification: shows the code while waiting, Cancel aborts the
    // poll, and it closes by itself once Keycloak confirms (no stale toast).
    const tokens = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title:
          lang === "ru"
            ? "Gennadiy: подтвердите вход в браузере"
            : "Gennadiy: confirm sign-in in the browser",
        cancellable: true,
      },
      (progress, cancel) => {
        progress.report({
          message: gennadiyDeviceLoginHint(start, lang),
        });
        const abort = new AbortController();
        cancel.onCancellationRequested(() => abort.abort());
        return pollKeycloakDeviceToken(start, keycloak, {
          signal: abort.signal,
        });
      }
    );
    writeGennadiyAuthStore(tokens);
    expiredPromptShown = false;
    await syncGennadiyTokenToSettings();
    void vscode.window.showInformationMessage(
      lang === "ru"
        ? `Gennadiy: вход выполнен${tokens.email ? ` (${tokens.email})` : ""}. Токен сохранён.`
        : `Gennadiy: signed in${tokens.email ? ` (${tokens.email})` : ""}. Token saved.`
    );
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // User pressed Cancel — handled, no CLI terminal fallback.
    if (/aborted/i.test(message)) {
      return true;
    }
    void vscode.window.showWarningMessage(
      lang === "ru"
        ? `Gennadiy: не удалось войти через браузер (${message}). Запускаю gennadiy auth login.`
        : `Gennadiy: browser sign-in failed (${message}). Falling back to gennadiy auth login.`
    );
    return false;
  } finally {
    nativeLoginInFlight = false;
  }
}

/**
 * Open Gennadiy login: native Keycloak form first, CLI terminal as fallback.
 * `keycloak` selects the SSO of the failing provider row (FR-AUT-05).
 */
export async function openGennadiyAuthLogin(options?: {
  keycloak?: KeycloakDeviceConfig;
}): Promise<void> {
  const ok = await openGennadiyAuthLoginNative(options);
  if (ok) {
    return;
  }
  const lang = resolveUiLanguage(getConfig().language);
  const terminal =
    vscode.window.terminals.find((t) => t.name === GENNADIY_AUTH_TERMINAL) ||
    vscode.window.createTerminal({
      name: GENNADIY_AUTH_TERMINAL,
      cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
      env: {},
    });
  terminal.show();
  terminal.sendText(GENNADIY_AUTH_LOGIN_COMMAND);

  void vscode.window.showInformationMessage(
    lang === "ru"
      ? "Gennadiy: выполните вход в терминале (Keycloak). После успеха токен подхватится автоматически."
      : "Gennadiy: complete sign-in in the terminal (Keycloak). The token is applied automatically after success.",
    { modal: false }
  );

  void syncGennadiyTokenToSettings();
  void (async () => {
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 5_000));
      if (await syncGennadiyTokenToSettings()) {
        return;
      }
    }
  })();
}

/**
 * 401/Unauthorized: each row gets the recovery its auth declares — the
 * plugin's `loginCommand` (`command`), the corporate Keycloak form
 * (`keycloak-cli`), or the «установите плагин / войдите» hint for a legacy
 * corporate row (refresh arrives with the plugin — FR-AUT-01). Returns true
 * when handled; `false` lets the caller open the API-key settings instead
 * (FR-AUT-06, question #7 fixed: no prompt for another provider's auth).
 */
export async function promptGennadiyAuthLogin(
  providerId = ""
): Promise<boolean> {
  const provider = getConfig().providers.find((p) => p.id === providerId);
  const recovery = provider ? providerAuthRecovery(provider) : "";
  if (recovery === "command-login" && provider) {
    return promptPluginCommandLogin(provider);
  }
  if (recovery !== "install-plugin" && recovery !== "keycloak-login") {
    return false;
  }
  const lang = resolveUiLanguage(getConfig().language);
  const login =
    lang === "ru" ? "Войти (Keycloak)" : "Sign in (Keycloak)";
  const settings = lang === "ru" ? "Настройки" : "Open settings";
  const label = provider?.name || provider?.id || "";
  const already =
    readGennadiyAccessToken() && gennadiyAuthEmail()
      ? gennadiyAuthEmail()
      : "";
  const message =
    recovery === "install-plugin"
      ? lang === "ru"
        ? `Провайдер «${label}»: ключ отклонён (401). Авто-refresh токена даёт плагин gennadiy-provider — установите его в Settings → Plugins — или войдите через Keycloak сейчас.`
        : `Provider “${label}”: the key was rejected (401). Install the gennadiy-provider plugin (Settings → Plugins) for auto-refresh — or sign in via Keycloak now.`
      : already
        ? lang === "ru"
          ? `Gennadiy: ключ отклонён (401). Текущий вход: ${already}. Войти заново?`
          : `Gennadiy: the API key was rejected (401). Signed in as ${already}. Sign in again?`
        : lang === "ru"
          ? "Gennadiy: требуется авторизация (401). Войдите через Keycloak."
          : "Gennadiy: authorization required (401). Sign in with Keycloak.";

  const pick = await vscode.window.showErrorMessage(
    message,
    { modal: true },
    login,
    settings
  );
  if (pick === login) {
    await openGennadiyAuthLogin({ keycloak: keycloakConfigFor(provider?.auth) });
    return true;
  }
  return false;
}

/**
 * `auth.kind: "command"`: the plugin ships the sign-in script (`loginCommand`).
 * The host runs it as a child process and shows its output — no provider
 * secrets or gateway details live in Harbor.
 */
async function promptPluginCommandLogin(
  provider: AgentProvider
): Promise<boolean> {
  const lang = resolveUiLanguage(getConfig().language);
  const login = lang === "ru" ? "Войти" : "Sign in";
  const label = provider.name || provider.id;
  const pick = await vscode.window.showErrorMessage(
    lang === "ru"
      ? `Провайдер «${label}»: ключ отклонён (401). Выполнить вход скриптом плагина?`
      : `Provider “${label}”: the key was rejected (401). Run the plugin sign-in script?`,
    { modal: true },
    login
  );
  if (pick !== login) {
    return false;
  }
  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title:
        lang === "ru"
          ? `Провайдер «${label}»: вход…`
          : `Provider “${label}”: signing in…`,
      cancellable: true,
    },
    (_progress, cancel) => {
      const abort = new AbortController();
      cancel.onCancellationRequested(() => abort.abort());
      return runPluginCommandLogin(provider, { signal: abort.signal });
    }
  );
  if (result.ok) {
    void vscode.window.showInformationMessage(
      lang === "ru"
        ? `Провайдер «${label}»: вход выполнен. Повторите запрос.`
        : `Provider “${label}”: signed in. Retry the request.`
    );
    return true;
  }
  if (result.cancelled) {
    return false;
  }
  const detail =
    describePluginAuthFailure(result) ||
    (lang === "ru" ? "нет вывода скрипта" : "the script printed nothing");
  void vscode.window.showWarningMessage(
    lang === "ru"
      ? `Провайдер «${label}»: вход не удался — ${detail}`
      : `Provider “${label}”: sign-in failed — ${detail}`
  );
  return false;
}
