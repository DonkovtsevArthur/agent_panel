# Дизайн: плагин провайдера Davinci для Harbor Agents

- **ID:** SDD-DAVINCI-001 / Design
- **Связь:** [`spec.md`](spec.md), [`tasks.md`](tasks.md)
- **Статус:** Draft (код не писался)

## 1. Архитектура (обзор)

```
┌────────────────────────── IDE shell ──────────────────────────┐
│ VS Code: src/agentPanelProvider.ts                            │
│ WebStorm: jetbrains/ → sidecar src/headlessPanelHost.ts        │
│   общий слой: src/config.ts · src/providerAuth.ts              │
│   src/plugins/{manifest,loader,authRuntime}.ts                 │
│   media/src/panel/* → media/panel.js (общий webview)           │
└───────────────┬───────────────────────────────┬────────────────┘
                │ spawn (child process)         │ HTTPS (Bearer JWT)
                ▼                               ▼
┌──────────────────────────────┐       ┌─────────────────────────┐
│ harbor-plugins/davinci-provider │       │ LiteLLM Davinci gateway │
│  harbor-plugin.json          │       │  /v1 (OpenAI-compatible)│
│  login.mjs   (PKCE + loopback)│      └─────────────────────────┘
│  auth.mjs    (token/refresh)  │                ▲
│  status.mjs  (read-only state)│                │ через piGatewayProxy /
│  http.mjs / oauth.mjs /       │                │ openaiClient (TLS, 401-retry)
│  store.mjs / lock.mjs / jwt.mjs│
│  auth-config.mjs · certs/     │
└───────────┬──────────────────┘
            │ чтение/запись 0600 + lock
            ▼
 ~/.harbor/auth/davinci/auth.json
            │
            ▼ (authorization code + PKCE, redirect localhost:3000|5050|8080)
   Keycloak prod-SSO (realm general, client DaVinci)
```

Ключевая идея: **вся логика Davinci (хосты, PKCE, refresh, стор) живёт в
плагине** как `auth.kind: "command"`. Хост Harbor только:

1. объявляет/валидирует скрипты (`exec`, `loginCommand`, `statusCommand`);
2. запускает их по запросу, отдавая JSON наружу (токен/статус) и передавая
   безопасное окружение;
3. даёт общий UI входа/статуса в VS Code и WebStorm.

Это повторяет модель `opencode-davinci` (плагин сам делает OAuth и refresh) и
уже существующий `gennadiy-provider`, но закрывает два пробела Harbor:
браузерный login-скрипт для `command`-провайдеров и отображение статуса/кнопки
входа для них в обеих IDE.

## 2. Решения (ADR)

### D-1. Механизм — `auth.kind: "command"`, а не новый host-native OAuth
**Контекст:** в Harbor уже есть `providers[].auth.kind: "command"` с
child-process контрактом и пример `gennadiy-provider`; OpenCode-плагин тоже
держит OAuth внутри плагина.

**Решение:** Davinci поставляется как Harbor-плагин с `auth.kind: "command"`.

**Почему:**
- обновление OAuth/хостов/каталога моделей — обновлением `.tgz` без релиза IDE;
- публичный VSIX не содержит корпоративных хостов (требование `HARBOR_CORPORATE=0`);
- host-изменения минимальны и переиспользуют существующие `providerAuth.ts`,
  `authRuntime.ts`, Pi loopback proxy и 401-retry;
- изоляция кода плагина от процесса расширения (безопасность/стабильность).

**Альтернатива (отклонена):** новый `auth.kind: "keycloak-browser-pkce"` в
хосте — потребовал бы дублировать OAuth/loopback/refresh в VS Code и sidecar,
протокол и стор в хосте, замедлил бы обновления и размыл границу «хосты в
плагине».

### D-2. Браузерный OAuth (code + PKCE) с loopback-сервером в `login.mjs`
**Почему:** для клиента `DaVinci` device flow отключён; Keycloak принимает
`redirect_uri` только `http://localhost:<3000|5050|8080>/davinci/auth/callback`
(проверено в OpenCode-плагине: случайный порт и `127.0.0.1` → 400
`Invalid parameter: redirect_uri`).

**Детали:**
- PKCE `S256`, `verifier` — 32 случайных байта base64url, `state` — случайный
  UUID/32 байта; `scope = openid profile email offline_access`;
- bind `127.0.0.1` на первый свободный порт из `[3000, 5050, 8080]`
  (предпочтительный — из конфига/`DAVINCI_REDIRECT_PORT`), затем best-effort
  `::1` на тот же порт (браузер может выбрать IPv6 для `localhost`);
- в `redirect_uri` всегда `localhost`, не `127.0.0.1`;
- callback: запросы не на `redirectPath` → 404; запросы без `code`/`state`
  (favicon/prefetch) → 400 **без** завершения попытки; `error` от Keycloak,
  несовпадение `state`, отсутствие `code` → попытка завершается ошибкой;
  одновременно идёт только один обмен кода; HTML ответов экранируется;
- после успеха — страница «Готово» с `window.close()`; таймаут 5 минут
  (`callbackTimeoutMs`), отмена по сигналу/таймауту хоста убивает процесс.

### D-3. Отдельный стор сессии `~/.harbor/auth/davinci/auth.json`
**Почему:** стор `gennadiy` (`~/.local/share/gennadiy/auth.json`) принадлежит
CLI Gennadiy и клиенту `gennadiy-df`; смешивать сессии разных клиентов нельзя.
Дом `~/.harbor` — общий для VS Code/WebStorm (как `certs/pinned`, `plugins`,
`skills`).

**Формат:**
```json
{
  "version": 1,
  "clientId": "DaVinci",
  "access": "<jwt>",
  "refresh": "<opaque>",
  "expires": 1796824303656,
  "account": { "email": "user@severstal.com", "preferredUsername": "…", "sub": "…", "name": "…" },
  "updatedAt": 1796822503656
}
```
- каталог создаётся с `0700`, файл — `0600`; запись через временный файл в том
  же каталоге + `fs.renameSync` (атомарно);
- путь по умолчанию:
  `path.join(process.env.HARBOR_AUTH_DATA_DIR || ~/.harbor/auth/davinci, "auth.json")`,
  для тестов дополнительно `DAVINCI_AUTH_STORE` (прямой путь к файлу);
- `HARBOR_AUTH_DATA_DIR` передаёт хост (`~/.harbor/auth/<providerId>`) — не
  требует, чтобы плагин угадывал id.

### D-4. Обновление токена: один refresh на всех + файловая блокировка
**Почему:** offline refresh-токены Keycloak ротируются; два параллельных
`refresh_token` grant'а с одним токеном → второй получает `invalid_grant` и
пользователь теряет сессию. Одного in-flight хоста мало: VS Code и WebStorm
(или два процесса) могут ходить в один стор.

**Алгоритм `auth.mjs`:**
1. Прочитать стор. Если `!force` и `access` есть, `expires > now + 60_000` (или
   `expires` неизвестен и токен не помечен истёкшим) → напечатать
   `{"access","expiresAt"}`, выход 0, **без сети**.
2. Если `refresh` пуст → напечатать пусто, выход 0 (нужен вход).
3. Захватить lock-файл `<store>.lock` (`open(..., "wx")`, содержимое
   `pid + timestamp`; ожидание до ~15 с с шагом 50–100 мс; lock старше 20 с
   считается протухшим и перехватывается).
4. **Перечитать стор** под локом: если другой процесс уже обновил токен и он
   живой (и не `force`), отдать его без сети.
5. `POST token` (`grant_type=refresh_token`, `client_id=DaVinci`,
   `refresh_token`), таймаут 15 с.
   - 200: взять `access_token`, `refresh_token || старый`, `expires` из `exp`
     JWT (или `expires_in`), обновить `account`; атомарно записать стор;
     напечатать JSON.
   - `invalid_grant` / `unauthorized_client` / `invalid_client`: пометить стор
     `reauthRequired: true`, удалить `access`/`refresh` (или оставить только
     метаданные), напечатать пусто, выход 0.
   - сеть/5xx/таймаут: выход ≠ 0 с коротким сообщением в stderr; стор не
     трогаем (живой токен, если был, сохраняется; на 401-пути он всё равно
     уже не сработал).
6. Освободить lock в `finally`.

Хост-обёртка `pluginAuthToken` уже делает in-flight внутри процесса и
`EXPIRY_SKEW_MS = 60_000`; `--force`/`HARBOR_AUTH_FORCE=1` приходит после 401.

### D-5. Статус входа: `statusCommand` в контракте `auth.command`
**Почему:** UI должен показать «Войти» / «Войти под другим» + email, не
запуская сетевой refresh и не заставляя хост читать чужие файлы.

**Контракт:**
- манифест: `auth.command.statusCommand = "status.mjs"` (путь внутри каталога
  плагина; валидация как у `loginCommand`);
- запуск: argv `["--status"]` (плюс env `HARBOR_AUTH_STATUS=1`), таймаут по
  умолчанию 5 с (не больше `timeoutMs`), shell не используется;
- stdout JSON: `{"signedIn":true,"email":"user@…","expiresAt":1796824303656}`
  или `{"signedIn":false}`;
- ошибка/невалидный JSON/таймаут → статус `unknown` (не ошибка UI, только
  лог); токены в выводе запрещены;
- `status.mjs` читает только стор (без сети, без refresh).

### D-6. Протокол и общий UI входа для обоих хостов
**Почему:** сейчас кнопка «Войти» есть только у `keycloak-cli`/Gennadiy, а
`gennadiyLogin` в headless жёстко запускает device flow; для Davinci
(`command`) нужен общий путь.

**Протокол** (`packages/harbor-host-protocol/src/index.ts`, аддитивно, версия
не бампается):
```ts
// WebviewToHost
| { type: "gennadiyLogin"; providerId: string }
| { type: "providerAuthStatusRequest"; providerId?: string }

// HostToWebview
| {
    type: "providerAuthStatus";
    providerId: string;
    signedIn: boolean | null; // null = статус неизвестен (нет statusCommand/ошибка)
    email?: string;
    expiresAt?: number;
    error?: string;
  }
```
- `gennadiyLogin` остаётся как алиас прежнего поведения (карточка Gennadiy,
  без providerId) — существующие тесты и плагины не ломаются;
- webview: `looksLikeGennadiyProvider` расширяется до
  `providerNeedsAuthButton(provider)` — `auth.kind === "keycloak-cli"` или
  (`auth.kind === "command"` && `auth.command.loginCommand`). Кнопка
  рендерится и у plugin-провайдера (бейдж «Плагин» её не скрывает);
- клик: `postMessage({ type: "gennadiyLogin", providerId })`; при
  открытии Settings хост шлёт `providerAuthStatus` для провайдеров с
  `statusCommand` (или в ответ на `providerAuthStatusRequest`);
- i18n: `providerSignIn` («Войти»/«Sign in»), `providerSignInSso` («Войти
  через SSO»/«Sign in with SSO»), `providerSignedInAs`, `providerSignInFailed` и
  подсказки; для `davinci`/`keycloak-cli` используется SSO-подпись.

**VS Code (`agentPanelProvider.ts`):**
- `gennadiyLogin`: найти провайдера в `getConfig().providers`; если
  `auth.kind === "command"` → `withProgress({ cancellable: true })` +
  `runPluginAuthScript(provider.id, provider.auth, { login: true, signal })`;
  на успех `resetPluginAuthCache()`, `recheckProvider`, `postProviderAuthStatus`;
  на ошибку — warning с коротким `error/output`; если `keycloak-cli` — текущий
  `openGennadiyAuthLogin()` (но с учётом `provider.id`).
- `promptPluginCommandLogin` (401) переводится на тот же общий helper, чтобы
  настройки и 401 вели себя одинаково.

**WebStorm/headless (`headlessPanelHost.ts`):**
- `gennadiyLogin`: по `providerId` взять `provider.auth`:
  - `command` → `runPluginAuthScript(..., { login: true })` (таймаут из
    манифеста), после — `resetPluginAuthCache()`, `postProviderAuthStatus`,
    `post({ type: "status", text })`; ошибка → `post({ type: "status" })` +
    `providerAuthStatus { error }`;
  - `keycloak-cli` / пустой id → текущий `runGennadiyDeviceLogin()`;
- `gennadiyLogin` при вызове из карточки с providerId делегирует в общий путь;
  без providerId — прежний device flow;
- 401-ошибка (`authKind === "command"`) в чате: сообщение «Войдите в Settings →
  Providers & Models → Davinci → Войти через SSO», плюс `providerAuthStatus`
  с ошибкой; без упоминания `gennadiy auth login`.

### D-7. Переменные окружения дочерних скриптов
`src/plugins/authRuntime.ts` (`scriptEnv`) сейчас передаёт только
`HARBOR_AUTH_PROVIDER/STORE/FORCE/LOGIN` и allowlist из манифеста. Расширяем:

| Переменная | Значение | Зачем |
|---|---|---|
| `HARBOR_AUTH_PROVIDER` | id провайдера | как сейчас |
| `HARBOR_AUTH_STORE` | путь CLI-стора Gennadiy | legacy-совместимость `gennadiy-provider` |
| `HARBOR_AUTH_DATA_DIR` | `<harbor-home>/auth/<providerId>` (создаётся хостом, `0700`) | новый стор command-провайдеров |
| `HARBOR_AUTH_FORCE` | `"1"` / `"0"` | как сейчас |
| `HARBOR_AUTH_LOGIN` | `"1"` для loginCommand | как сейчас |
| `HARBOR_AUTH_STATUS` | `"1"` для statusCommand | статус |
| `HARBOR_CA_BUNDLE` | путь к `agentPanel.caBundlePath` или `~/.harbor/certs/ca.pem`, если файл есть | доверие корпоративному CA в скриптах |
| `env` из манифеста | allowlist (`DAVINCI_SSO_URL`, `DAVINCI_SSO_REALM`, `DAVINCI_CLIENT_ID`, `DAVINCI_REDIRECT_PORT`, `DAVINCI_AUTH_STORE`, …) | dev/тесты/переопределения |

`providerId` санитизируется для имени каталога (`[a-z0-9._-]`), иначе
используется хэш — защита от `..`/`/` в id.

### D-8. TLS для скриптов плагина
Шлюз и SSO используют корпоративный CA. `fetch` Node не принимает `ca` без
undici dispatcher, поэтому скрипты используют общий `http.mjs` на
`https.request`:
- `ca` = `tls.rootCertificates` + `certs/severstal-ca.pem` из плагина +
  `HARBOR_CA_BUNDLE`/`~/.harbor/certs/ca.pem` (если читается);
- редиректы не следуются автоматически (для token/callback они не нужны);
- таймаут 15 с, ответ ≤ 1 МБ; при ошибке TLS сообщение содержит подсказку про
  `agentPanel.caBundlePath` и `certs/severstal-ca.pem`.

Хост-запросы к шлюзу (Pi proxy, `openaiClient`, `probe`) уже используют
`agentPanel.caBundlePath` / TOFU-пиннинг `~/.harbor/certs/pinned/<host>.pem` —
их не меняем; в README плагина указываем, что для Davinci нужно доверие тому же
CA (или `caBundlePath` на `certs/severstal-ca.pem`).

### D-9. Каталог моделей
В `harbor-plugin.json`:
- `davinci/deepseek-v4.1-flash` → `apiModelId: deepseek-v4.1-flash`,
  `contextWindow: 1048576`, `maxOutputTokens: 1048576`, `supportsVision: true`,
  `enabled: true` (из OpenCode-конфига);
- `davinci/qwen3.8-27b` → `apiModelId: qwen3.8-27b`, `262144/262144`,
  `supportsVision: true`, `enabled: true`.

Модели — read-only вклад плагина; пользователь может добавить свои модели,
указав `providerId: davinci`, через обычный Settings (существующий механизм).
`promptCache` не включаем по умолчанию (строгие апстримы могут отвечать 400);
при необходимости включается флагом провайдера/пользовательской настройкой.

### D-10. Состав плагина
```
harbor-plugins/davinci-provider/
├── harbor-plugin.json       # провайдер, auth.command, модели
├── auth-config.mjs          # SSO/redirect/gateway/scope, env-overrides, whitelist портов
├── auth.mjs                 # выдача токена + refresh (--force), lock, JSON в stdout
├── login.mjs                # PKCE + loopback + браузер + обмен code → стор
├── status.mjs               # чтение стора → JSON статуса (--status)
├── http.mjs                 # https.request с CA, таймауты, лимит ответа
├── oauth.mjs                # endpoints, PKCE, exchange, refresh, JWT-claims
├── store.mjs                # чтение/атомарная запись 0600, path, reauth-флаги
├── lock.mjs                 # файловая блокировка refresh
├── browser.mjs              # open/start/xdg-open best-effort
├── certs/severstal-ca.pem   # корпоративный CA (как в gennadiy-provider)
└── README.md                # установка, вход, CA, диагностика, ограничения
```
Плюс архив `davinci-provider-<version>.tgz` (без `package.json`, как у
`gennadiy-provider`; `COPYFILE_DISABLE=1 tar --no-xattrs -czf …`).

## 3. Изменения хоста (файлы и контракты)

| Файл | Изменение |
|---|---|
| `packages/harbor-host-protocol/src/index.ts` | Аддитивные сообщения `gennadiyLogin`, `providerAuthStatusRequest`, `providerAuthStatus` (см. D-6) |
| `src/plugins/manifest.ts` | `PluginProviderCommand.statusCommand?: string`; валидация пути как `loginCommand`; проброс в `PluginProviderRow` |
| `src/plugins/loader.ts` | Резолв `statusCommand` внутри каталога плагина; ошибка манифеста при выходе за каталог/отсутствии файла |
| `src/plugins/authRuntime.ts` | `runPluginAuthScript` для login/status: `--status`, `HARBOR_AUTH_STATUS`, `signal` (kill child), таймаут статуса; `runPluginAuthStatus(providerId, auth)` → `{ signedIn, email?, expiresAt? }`; `HARBOR_AUTH_DATA_DIR`, `HARBOR_CA_BUNDLE` в `scriptEnv`; `cacheFingerprint` включает login/status paths; `PluginAuthRun` при отмене |
| `src/providerAuth.ts` | Без изменения контракта; при необходимости helper `providerHasInteractiveAuth(provider)` (есть `command.loginCommand` или `keycloak-cli`) |
| `src/agentPanelProvider.ts` | `case "gennadiyLogin"`, `case "providerAuthStatusRequest"`; общий helper `runProviderAuthLogin(providerId)`; отправка `providerAuthStatus` при `showSettings`/после входа; 401-prompt для `command` через helper |
| `src/headlessPanelHost.ts` | `gennadiyLogin` / `gennadiyLogin` по `auth.kind`; `runProviderAuthLogin`, `postProviderAuthStatus`; обновление текста 401-ошибки для `command` |
| `src/gennadiyAuthLogin.ts` | Экспорт общих helper'ов `runPluginCommandLogin(provider, hooks?)` / `openProviderAuthLogin(providerId)`; существующие Gennadiy-функции не ломаются |
| `media/src/panel/01-bootstrap-i18n.js` | Строки RU/EN: `providerSignIn`, `providerSignInSso`, `providerSignedInAs`, `providerSignedOut`, `providerSignInFailed`, `providerSignInCancelled` |
| `media/src/panel/11-settings-providers-models.js` | Кнопка входа для `command.loginCommand`/`keycloak-cli` (и у plugin-провайдера), отображение email/ошибки из `providerAuthStatus`, клик → `gennadiyLogin` |
| `media/src/panel/19-clipboard-bindings.js` | Обработчик `providerAuthStatus` (обновление карточки) и клика с `providerId` |
| `media/panel.js` | Пересборка `node scripts/build-panel.js` (не редактировать вручную) |
| `tests/*.test.js` | `pluginAuthRuntime.test.js`, `providerAuth.test.js`, `plugins.test.js`, `davinciProviderPlugin.test.js`, `panelProtocol.test.js`, `panelSmoke.test.js` — см. `tasks.md` |
| `docs/plugins.md` | Раздел `providers[].auth.command`: `statusCommand`, env-переменные, пример davinci |
| `docs/jetbrains-port.md` / `docs/providers-and-models.md` | Параграф про вход через плагин и Davinci/CA (кратко, со ссылкой на README плагина) |

### 3.1. Последовательность: вход

```
Webview (Settings card Davinci)                Host (VS Code / headless sidecar)
   │ click «Войти через SSO»                       │
   ├─ gennadiyLogin {providerId:"davinci"} ──►│ provider = config.providers["davinci"]
   │                                              │ auth.kind === "command"
   │                                              ├─ spawn node login.mjs (env: HARBOR_AUTH_*)
   │                                              │        │
   │                                              │        ├─ bind 127.0.0.1:3000|5050|8080 (+::1)
   │                                              │        ├─ open browser → Keycloak auth URL
   │                                              │        │      (PKCE S256, state, redirect_uri)
   │                                              │        │◄─ GET /davinci/auth/callback?code&state
   │                                              │        ├─ validate state, POST token (code+verifier)
   │                                              │        ├─ write ~/.harbor/auth/davinci/auth.json 0600
   │                                              │        └─ print «signed in as …», exit 0
   │                                              ├─ resetPluginAuthCache()
   │                                              ├─ probe provider / recheck status
   │◄─ providerAuthStatus {signedIn:true,email,…} │
   │ render «Вы вошли: email»                     │
```

### 3.2. Последовательность: запрос к модели и refresh

```
Pi / openaiClient → resolveProviderApiKey(provider, force?)
   → pluginAuthToken(providerId, auth, {force})
       → кэш жив? (expiresAt > now+60s) → вернуть token (без процесса)
       → иначе spawn node auth.mjs [--force]
            → read store → live? print JSON
            → acquire lock → reread → refresh_token grant → atomic write → print JSON
            → invalid_grant → clear tokens, print "", exit 0
   → Authorization: Bearer <token> → LiteLLM /v1/chat/completions
   → 401 → proxy/клиент повторяет с force=true → auth.mjs --force → один refresh → retry
   → снова 401/пусто → auth-like error → UI-сообщение «нужен вход» + providerAuthStatus
```

## 4. Ошибки и сообщения

| Ситуация | Источник | Текст RU / EN (пример) |
|---|---|---|
| Успех входа | host после login+status | «Davinci: вход выполнен (user@severstal.com)» / “Davinci: signed in (…)” |
| Отмена/таймаут | login.mjs / AbortSignal | «Davinci: вход отменён» / «Davinci: вход не завершён за 5 минут» + EN |
| Ошибка SSO | login.mjs exit ≠ 0 | «Davinci: не удалось войти — <короткий хвост>» |
| Нужен вход (401/пусто) | providerAuth / чат | «Davinci: требуется авторизация. Войдите в Settings → Providers & Models → Davinci → Войти через SSO.» |
| Сессия истекла | auth.mjs invalid_grant | «Davinci: сессия истекла. Войдите заново.» |
| Нет порта | login.mjs | «Не удалось открыть loopback-сервер на портах 3000, 5050, 8080: <причина>» |
| TLS CA | http.mjs | «Не удалось проверить сертификат <host>. Укажите agentPanel.caBundlePath на certs/severstal-ca.pem плагина…» |

Тексты не содержат `access`/`refresh`/`code_verifier`; `output` скрипта
обрезается до 2000 символов и не логирует stdout с токеном.

## 5. Безопасность (краткий threat model)

| Угроза | Мера |
|---|---|
| CSRF/подмена callback | криптослучайный `state`, сравнение strict; ошибка закрывает попытку |
| Перехват authorization code | PKCE S256; `code_verifier` не покидает процесс login.mjs; loopback только 127.0.0.1/::1 |
| Слушанье сети | bind только loopback; `redirect_uri` на whitelisted портах |
| Кража токенов с диска | `~/.harbor/auth` `0700`, файл `0600`, атомарная запись; токены не в settings/logs |
| Параллельный refresh ломает ротацию | lock + reread + in-flight хоста |
| Утечка секретов в UI/логи | status/JSON без токенов; ошибки — короткий хвост без `Bearer`; скрипты не печатают токены |
| Повторное использование чужого стора | отдельный каталог `~/.harbor/auth/davinci`, `clientId` фиксирован; `gennadiy` стор не читается |
| Вредоносный манифест/пути скриптов | существующая валидация `isPluginScriptPath` (внутри каталога плагина, без `..`/абсолютных путей) применяется к `statusCommand` |

## 6. Совместимость и миграция

- Протокол аддитивный: старые webview/host без новых сообщений работают;
  `HARBOR_HOST_PROTOCOL_VERSION` не меняется.
- `gennadiyLogin` и `keycloak-cli`-путь не меняются; `gennadiy-provider`
  продолжает работать (для него `statusCommand` опционален — статус
  `unknown`, кнопка «Войти» уже есть по `keycloak-cli`-условию? для его
  `command`-провайдера кнопка появится по новому общему правилу).
- `HARBOR_AUTH_STORE` сохраняется; новые `HARBOR_AUTH_DATA_DIR` и
  `HARBOR_CA_BUNDLE` не конфликтуют с существующими скриптами.
- Публичная сборка: `scripts/gen-build-flags.js` не трогаем; Davinci-хосты
  только в файлах плагина. Проверка — grep по `out/`/`media/panel.js`/VSIX после
  `npm run package`.
- Figma-хост использует общий слой `providerAuth`/`authRuntime` (если
  подключён к тем же провайдерам), изменений протокола Figma не требуется;
  UI-кнопка входа в Figma-панели — вне scope (spec §3).

## 7. Проверка (стратегия)

1. **Офлайн unit-тесты плагина** (`tests/davinciProviderPlugin.test.js` или
   `harbor-plugins/davinci-provider/test`): фейковый Keycloak на localhost,
   временный стор/порты через env; сценарии из `spec.md` AC-2..AC-6, AC-4.1..4.4.
2. **Host unit-тесты** (Node test runner против `out/`): манифест/loader
   (`statusCommand`), `authRuntime` (кэш/force/status/cancel/env/lock не в
   хосте), `providerAuth`, `panelProtocol` (оба направления),
   `panelSmoke`.
3. **Сборка и линт:** `npm run compile`, `npm test`, `npm run lint`.
4. **VS Code regression gate** (`docs/jetbrains-port.md`): автоматические
   проверки + ручной smoke после Reload Window (панель, чат/стрим/Stop, Plan/
   Ask, Settings save, новый чат/переключение агента; Davinci: установка
   плагина → вход → чат → 401-сценарий → перезапуск).
5. **WebStorm:** `npm run build:sidecar`, `cd jetbrains && ./gradlew buildPlugin`,
   установка/запуск, smoke-чеклист WebStorm + сценарий Davinci (вход через
   системный браузер, статус email, чат, refresh после 30 мин / принудительный
   401, перезапуск IDE).
6. **Упаковка:** `npm run package` (публичная) + grep на отсутствие
   `litellm.kube.severstal`/`sso-id-prod-int.severstal` в `out/`, `media/panel.js`,
   VSIX; сборка `.tgz` плагина.

## 8. Открытые технические вопросы (закрыть в Phase 0)

1. **Подпись кнопки для `command`:** нужен ли явный флаг в манифесте
   (`auth.label`/`loginLabel`) или достаточно i18n по `provider.id ===
   "davinci"`/`keycloak-cli`? Предпочтительно без хардкода id — добавить
   опциональный `loginLabel?: { ru?: string; en?: string }` в `auth.command`
   (или общий `auth.label`), чтобы плагин сам задавал «Войти через SSO».
2. **Сохранение `reauthRequired`:** после `invalid_grant` стирать токены
   полностью в `{}` (статус `signedIn:false`) — достаточно для v1; отдельное
   поле `lastError` в сторе не отображаем, чтобы не светить детали SSO.
3. **Отмена login в headless:** UI-кнопки «Отмена» в WebStorm нет; отмену
   обеспечивает таймаут `loginTimeoutMs` (5 мин) и закрытие браузера
   пользователем. Добавлять ли отдельное уведомление с действием «Отменить» —
   вне scope v1.
4. **Лимиты моделей:** подтвердить значения из OpenCode-конфига
   (1 048 576 / 262 144) или урезать до политики Harbor (`gennadiy-provider`
   использует 120k/65536) — это правка манифеста, не кода; зафиксировать до
   релиза плагина.
