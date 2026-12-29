/**
 * Generic provider sign-in for the VS Code host (Settings «Войти», the 401
 * prompt, the `gennadiyLogin` panel message). The host runs the row's
 * `auth.command.loginCommand` — a plugin script — as a child process and shows
 * its output: no provider secrets, SSO endpoints or token stores live in
 * Harbor. Legacy `keycloak-cli` rows stitched to a plugin by `inheritPluginAuth`
 * (`plugins/manifest.ts`) run the same script; without a plugin such a row only
 * gets the «установите плагин» hint (docs/plugins.md → «Мост старой
 * дистрибуции: keycloak-cli → плагин»).
 */

import * as vscode from "vscode";
import { resolveUiLanguage } from "./i18n";
import { findProviderByBaseUrl, getConfig } from "./config";
import type { AgentProvider } from "./config";
import {
  createProviderApiKeyResolver,
  providerAuthRecovery,
  providerHasInteractiveAuth,
} from "./providerAuth";
import {
  describePluginAuthFailure,
  resetPluginAuthCache,
  runPluginAuthScript,
} from "./plugins/authRuntime";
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

/** «Установите плагин» hint for a row the host cannot sign in itself. */
function installPluginHint(label: string, lang: string): string {
  return lang === "ru"
    ? `Провайдер «${label}»: авто-refresh токена даёт плагин gennadiy-provider — установите его в Settings → Plugins.`
    : `Provider “${label}”: auto token refresh comes with the gennadiy-provider plugin — install it in Settings → Plugins.`;
}

/**
 * Generic interactive sign-in for a provider row (Settings button / status
 * click / `gennadiyLogin`): the row's `auth.command.loginCommand` (the plugin
 * sign-in script). An empty `providerId` picks the first row with an
 * interactive login. Returns false when the row has none — legacy
 * `keycloak-cli` rows then get the «установите плагин» hint instead of a
 * sign-in the host cannot perform.
 */
export async function openProviderAuthLogin(
  providerId = ""
): Promise<boolean> {
  const id = String(providerId || "").trim();
  const providers = getConfig().providers;
  const provider = id
    ? providers.find((p) => String(p.id || "").trim() === id)
    : providers.find((p) => providerHasInteractiveAuth(p));
  if (!provider) {
    return false;
  }
  if (!provider.auth?.command?.loginCommand) {
    const lang = resolveUiLanguage(getConfig().language);
    const label = provider.name || provider.id;
    if (providerAuthRecovery(provider) === "install-plugin") {
      void vscode.window.showWarningMessage(installPluginHint(label, lang));
    }
    return false;
  }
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

/**
 * Wire the shared per-request key resolver for utility LLM calls (titles,
 * commit messages, …): they know only the endpoint — the provider row
 * supplies its auth declaration, so any provider with plugin auth gets a
 * live token per request.
 */
export function registerProviderAuthHooks(): void {
  setOpenAIApiKeyResolver(createProviderApiKeyResolver(findProviderByBaseUrl));
}

/**
 * 401/Unauthorized: each row gets the recovery its auth declares — the
 * plugin's `loginCommand` (`command`), or the «установите плагин / войдите»
 * hint for a legacy corporate row (refresh arrives with the plugin —
 * FR-AUT-01). Returns true when handled; `false` lets the caller open the
 * settings instead (FR-AUT-06, question #7 fixed: no prompt for another
 * provider's auth).
 */
export async function promptProviderAuthLogin(
  providerId = ""
): Promise<boolean> {
  const provider = getConfig().providers.find((p) => p.id === providerId);
  const recovery = provider ? providerAuthRecovery(provider) : "";
  if (recovery === "command-login" && provider) {
    return promptPluginCommandLogin(provider);
  }
  if (recovery !== "install-plugin") {
    return false;
  }
  const lang = resolveUiLanguage(getConfig().language);
  const settings = lang === "ru" ? "Настройки" : "Open settings";
  const label = provider?.name || provider?.id || "";
  const message =
    lang === "ru"
      ? `Провайдер «${label}»: ключ отклонён (401). Авто-refresh токена даёт плагин gennadiy-provider — установите его в Settings → Plugins.`
      : `Provider “${label}”: the key was rejected (401). Install the gennadiy-provider plugin (Settings → Plugins) for auto-refresh.`;
  await vscode.window.showErrorMessage(message, { modal: true }, settings);
  // «Настройки» / dismissed: the caller opens Settings → Plugins (the plugin
  // is the recovery), so this prompt never claims to have signed anything in.
  return false;
}

/**
 * `auth.command`: the plugin ships the sign-in script (`loginCommand`). The
 * host runs it as a child process and shows its output — no provider secrets
 * or gateway details live in Harbor.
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
