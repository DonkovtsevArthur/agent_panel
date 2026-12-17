# Задачи: плагин провайдера Davinci для Harbor Agents

- **ID:** SDD-DAVINCI-001 / Tasks
- **Связь:** [`spec.md`](spec.md), [`design.md`](design.md)
- **Легенда:** `[ ]` — не сделано; зависимости указаны в `deps`; критерий
  готовности (DoD) — что должно быть верно после выполнения.

## Phase 0 — Подготовка и фиксация решений

- [ ] **T-0.1. Подтвердить открытые вопросы из `spec.md` §8 / `design.md` §8**
  - deps: нет
  - действия: лимиты моделей; подпись кнопки (флаг в манифесте vs i18n);
    поведение после `invalid_grant`; отмена login в headless.
  - DoD: ответы записаны в `design.md` §8 (обновить статус вопросов).

- [ ] **T-0.2. Зафиксировать контракт `statusCommand` и env-переменных**
  - deps: T-0.1
  - файлы: `design.md` §D-5/§D-7 (уже черновик), при необходимости
    `docs/plugins.md`
  - DoD: единый текст контракта для host и plugin-скриптов; пример JSON
    статуса и список env.

- [ ] **T-0.3. Проверить доступность Keycloak/LiteLLM с корпоративным CA**
  - deps: нет
  - действия: убедиться, что `certs/severstal-ca.pem` из
    `gennadiy-provider` покрывает `sso-id-prod-int.severstal.com` и
    `litellm.kube.severstal.severstalgroup.com`; если нет — получить цепочку.
  - DoD: сертификат(ы) готовы для `harbor-plugins/davinci-provider/certs/`.

## Phase 1 — Плагин Davinci (скрипты и манифест)

- [ ] **T-1.1. Создать каркас `harbor-plugins/davinci-provider/`**
  - deps: T-0.2
  - файлы: `harbor-plugin.json`, `auth-config.mjs`, `README.md`
  - действия:
    - манифест: `name: davinci-provider`, провайдер `davinci`
      (`baseUrl` LiteLLM, `protocol: openai-compatible`, `auth.kind: command`,
      `exec: auth.mjs`, `loginCommand: login.mjs`, `statusCommand: status.mjs`,
      `timeoutMs: 20000`, `loginTimeoutMs: 300000`, allowlist env);
    - модели `deepseek-v4.1-flash`, `qwen3.8-27b` с `apiModelId`, лимитами,
      vision, enabled;
    - `auth-config.mjs`: SSO prod `https://sso-id-prod-int.severstal.com`,
      realm `general`, clientId `DaVinci`, scope
      `openid profile email offline_access`, gateway
      `https://litellm.kube.severstal.severstalgroup.com/v1`, redirect
      host/path/порты `[3000,5050,8080]`, env-overrides;
  - DoD: манифест проходит существующую валидацию (после T-2.1 —
    с `statusCommand`); grep по `src/`/`media/` не содержит хостов Davinci.

- [ ] **T-1.2. Реализовать `store.mjs`, `lock.mjs`, `jwt.mjs`**
  - deps: T-1.1
  - требования: `~/.harbor/auth/davinci/auth.json` (или
    `HARBOR_AUTH_DATA_DIR`), `DAVINCI_AUTH_STORE` override; каталог `0700`,
    файл `0600`, атомарная запись; lock `wx` с pid/ts, stale >20 с, ожидание
    с шагом 50–100 мс до ~15 с; JWT claims без верификации подписи (только
    `exp`, `email`, `preferred_username`, `sub`, `name`, `azp`).
  - DoD: модули не зависят от хоста; unit-тесты (T-5.1) покрывают права
    файла, конкуренцию lock и атомарность.

- [ ] **T-1.3. Реализовать `http.mjs` с доверием корпоративному CA**
  - deps: T-0.3, T-1.1
  - требования: `https.request` с `ca = tls.rootCertificates + plugin/certs +
    HARBOR_CA_BUNDLE/~/.harbor/certs/ca.pem`; таймаут 15 с; лимит ответа 1 МБ;
    понятная ошибка TLS с подсказкой про `agentPanel.caBundlePath`.
  - DoD: запросы к фейковому localhost-Keycloak в тестах и к реальному
    SSO/шлюзу работают; ошибка сертификата не маскируется.

- [ ] **T-1.4. Реализовать `oauth.mjs` + `login.mjs`**
  - deps: T-1.2, T-1.3
  - требования:
    - PKCE S256, `state`, authorization URL со всеми параметрами;
    - bind `127.0.0.1` + best-effort `::1` на `[3000,5050,8080]` по порядку,
      `redirect_uri` с `localhost`;
    - открытие браузера `open`/`start`/`xdg-open` best-effort + печать URL;
    - callback: маршрут, favicon/prefetch 400 без завершения попытки, `error`,
      `state`, `code`, один обмен кода, HTML-экранирование, страница успеха с
      `window.close()`, таймаут 5 мин;
    - обмен `authorization_code` на токены, проверка наличия `refresh_token`,
      сохранение стора, человекочитаемый вывод без токенов, exit-коды 0/≠0.
  - DoD: офлайн-тест фейкового Keycloak проходит все сценарии AC-2.x, AC-6.3.

- [ ] **T-1.5. Реализовать `auth.mjs` (токен и refresh)**
  - deps: T-1.2, T-1.3, T-1.4
  - требования:
    - live token без сети (skew 60 с); `--force`/`HARBOR_AUTH_FORCE=1` форсирует
      refresh;
    - `expiresAt` из `exp` JWT, fallback `expires_in`;
    - lock + reread под локом; in-flight не нужен внутри скрипта (процесс
      один), но корректная работа при параллельных процессах;
    - ротация `refresh_token` сохраняется; `invalid_grant`/`unauthorized_client`/
      `invalid_client` → очистка токенов/`reauthRequired`, пустой stdout, exit 0;
    - сеть/5xx/таймаут → exit ≠0, живой токен не затирается; stdout содержит
      только `{"access","expiresAt"}`.
  - DoD: тесты AC-3.x/AC-4.x зелёные; параллельный запуск 2–4 процессов —
    ровно один refresh-запрос к фейковому SSO.

- [ ] **T-1.6. Реализовать `status.mjs`**
  - deps: T-1.2
  - требования: `node status.mjs --status` → `{"signedIn":true,"email":…,"expiresAt":…}`
    или `{"signedIn":false}`; только чтение стора, без сети и токенов; exit 0
    всегда (ошибка чтения = `signedIn:false`).
  - DoD: тесты статуса для валидной/протухшей/пустой сессии.

- [ ] **T-1.7. README плагина и `.tgz`**
  - deps: T-1.1–T-1.6
  - содержание: установка (папка/git/tgz), что даёт, вход, обновление токена,
    `status`, CA/TLS (`agentPanel.caBundlePath`), ограничения портов,
    диагностика (`node auth.mjs`, `node status.mjs`), отсутствие секретов.
  - DoD: `davinci-provider-<version>.tgz` собран командой
    `COPYFILE_DISABLE=1 tar --no-xattrs -czf …`; установка из tgz в чистом
    профиле описана и проверена в T-5.4.

## Phase 2 — Общий слой хоста: контракт auth.command и runtime

- [ ] **T-2.1. Расширить манифест и загрузчик (`statusCommand`)**
  - deps: T-0.2
  - файлы: `src/plugins/manifest.ts`, `src/plugins/loader.ts`
  - действия: поле `statusCommand?: string` в `PluginProviderCommand`;
    валидация `isPluginScriptPath` и резолв внутри каталога плагина; ошибка
    манифеста при отсутствии файла/выходе за каталог; проброс в
    `ProviderRow.auth.command.statusCommand`.
  - DoD: `tests/plugins.test.js` дополнен кейсами (валидный/невалидный путь,
    отсутствующий файл, совместимость без `statusCommand`).

- [ ] **T-2.2. Расширить `authRuntime`: статус, отмена, env**
  - deps: T-2.1
  - файлы: `src/plugins/authRuntime.ts`
  - действия:
    - `runPluginAuthScript` принимает `signal?: AbortSignal` (kill child,
      результат `ok:false, error:"cancelled"`);
    - статус: `runPluginAuthStatus(providerId, auth)` → `{ signedIn: boolean |
      null; email?; expiresAt? }`; argv `--status`, env `HARBOR_AUTH_STATUS=1`,
      таймаут 5 с (≤ `timeoutMs`), ошибки/мусор → `signedIn: null`;
    - `scriptEnv`: `HARBOR_AUTH_DATA_DIR` (`~/.harbor/auth/<safeId>` с
      `0700`), `HARBOR_CA_BUNDLE` (путь из `agentPanel.caBundlePath`/кэша или
      `~/.harbor/certs/ca.pem`, если существует), legacy `HARBOR_AUTH_STORE`;
    - `cacheFingerprint` учитывает `exec`/`loginCommand`/`statusCommand`;
    - экспорт `resetPluginAuthCache` сохраняется.
  - DoD: `tests/pluginAuthRuntime.test.js` покрывает status/ok/error/timeout,
    cancel, env-переменные, пересоздание данных каталога; `npm run lint`
    проходит.

- [ ] **T-2.3. Helper'ы входа для провайдеров (`providerAuth`/`gennadiyAuthLogin`)**
  - deps: T-2.2
  - файлы: `src/providerAuth.ts`, `src/gennadiyAuthLogin.ts`
  - действия: `providerHasInteractiveAuth(provider)`; общий
    `runPluginCommandLogin(provider, { signal, onProgress? })` (запуск
    `loginCommand`, сброс кэша, возврат `{ ok, error?, output? }`);
    `openProviderAuthLogin(providerId)` (VS Code): `command` → скрипт с
    `withProgress`/отменой; `keycloak-cli`/Gennadiy → существующий
    device flow; `promptPluginCommandLogin` (401) использует тот же helper.
  - DoD: существующие тесты `providerAuth.test.js`/`gennadiyAuth.test.js`
    зелёные; новые unit-тесты на выбор ветки по auth.kind.

## Phase 3 — Протокол и VS Code UI

- [ ] **T-3.1. Протокол webview↔host**
  - deps: T-0.2
  - файлы: `packages/harbor-host-protocol/src/index.ts`
  - действия: добавить `gennadiyLogin { providerId }`,
    `providerAuthStatusRequest { providerId? }`, `providerAuthStatus { … }`;
    `gennadiyLogin` оставить.
  - DoD: `tests/panelProtocol.test.js` зелёный (router ↔ HostToWebview,
    `host.postMessage` ↔ WebviewToHost); версия протокола не изменена.

- [ ] **T-3.2. VS Code host: обработка входа и статуса**
  - deps: T-2.3, T-3.1
  - файлы: `src/agentPanelProvider.ts`
  - действия:
    - `case "gennadiyLogin"`: найти провайдера по id, вызвать
      `openProviderAuthLogin`;
    - `case "providerAuthStatusRequest"`: посчитать статусы провайдеров с
      `statusCommand`, отправить `providerAuthStatus`;
    - после успешного входа `resetPluginAuthCache()`, перепроверить провайдера
      (`recheckProvider`/probe), отправить статус и info-сообщение с email;
    - при `showSettings`/старте настроек отправить статусы авторизованных
      провайдеров (не блокируя первый рендер);
    - `gennadiyLogin` — прежнее поведение.
  - DoD: `npm run compile`; ручной smoke VS Code (T-5.4).

- [ ] **T-3.3. Webview: кнопка входа и статус для plugin/command провайдеров**
  - deps: T-3.1
  - файлы: `media/src/panel/01-bootstrap-i18n.js`,
    `media/src/panel/11-settings-providers-models.js`,
    `media/src/panel/19-clipboard-bindings.js`
  - действия:
    - `providerNeedsAuthButton(provider)`: `auth.kind === "keycloak-cli"` или
      `command.loginCommand`; кнопка видна и у `pluginId`-провайдера;
    - подпись/подсказка по auth.kind/метке (RU/EN), тултип;
    - клик → `gennadiyLogin { providerId }`; `gennadiyLogin` для
      Gennadiy-карточек без id оставить;
    - обработчик `providerAuthStatus`: показать `Вы вошли: email` / ошибку, не
      ломать вёрстку/ширину строки; при `signedIn:null` — просто кнопка;
    - i18n-строки добавить в оба языка;
    - пересобрать `media/panel.js` (`node scripts/build-panel.js`).
  - DoD: `npm run lint:media` (в пределах baseline) зелёный;
    `tests/panelSmoke.test.js` / `panelProtocol.test.js` зелёные; вёрстка
    карточки проверена в VS Code и WebStorm (JCEF).

## Phase 4 — WebStorm / headless parity

- [ ] **T-4.1. Headless host: generic login + статус**
  - deps: T-2.3, T-3.1
  - файлы: `src/headlessPanelHost.ts`
  - действия:
    - `gennadiyLogin`: по `providerId` → `command` запускает
      `loginCommand` (таймаут из манифеста), `keycloak-cli`/пусто → текущий
      device flow с конфигом провайдера; после успеха сброс кэша, статус в
      чат, `providerAuthStatus`;
    - `providerAuthStatusRequest` → `runPluginAuthStatus` →
      `providerAuthStatus`;
    - `gennadiyLogin` при наличии providerId из карточки — общий путь;
    - 401-ветка `authKind === "command"`: текст про Settings → Providers &
      Models → Войти (без `gennadiy auth login`), отправить
      `providerAuthStatus { error }` и `showSettings`.
  - DoD: `npm run build:sidecar` проходит; smoke WebStorm (T-5.5).

- [ ] **T-4.2. Проверить JCEF-специфику кнопки/статуса**
  - deps: T-3.3, T-4.1
  - действия: кнопка входа в карточке нажимается с первого клика в JCEF OSR;
    обновление статуса не вызывает лишних ready/перерисовок; длинные email не
    ломают строку.
  - DoD: пункты WebStorm acceptance checklist пройдены.

## Phase 5 — Тесты, документация, приёмка

- [ ] **T-5.1. Офлайн-тесты плагина Davinci**
  - deps: T-1.7
  - файл: `tests/davinciProviderPlugin.test.js` (по образцу
    `tests/gennadiyProviderPlugin.test.js`) и/или
    `harbor-plugins/davinci-provider/test/`
  - сценарии:
    - манифест: валиден, модели/провайдер/auth настроены;
    - `auth.mjs`: live без сети, refresh + ротация, `--force`,
      exp/expires_in, parallel процессы → один refresh, `invalid_grant` →
      пусто/очистка, сеть 500 → exit ≠0;
    - `login.mjs`: authorize URL (PKCE/state/scope/redirect), callback
      favicon/prefetch 400 без срыва, state mismatch/error, успешный обмен
      и стор `0600`, таймаут, занятый порт → следующий;
    - `status.mjs`: signedIn true/false, email/expiresAt, без сети/токенов.
  - DoD: `npm test` зелёный на всех ОС; тесты не ходят в реальные
    SSO/шлюз, чистят временные файлы.

- [ ] **T-5.2. Host-тесты**
  - deps: T-2.2, T-3.1, T-3.2, T-4.1
  - файлы: `tests/pluginAuthRuntime.test.js`, `tests/plugins.test.js`,
    `tests/providerAuth.test.js`, `tests/panelProtocol.test.js`,
    `tests/panelSmoke.test.js`
  - DoD: покрыты statusCommand/loader, cancel, env, протокол, кнопка/статус
    в webview-smoke; `npm test` зелёный.

- [ ] **T-5.3. Документация**
  - deps: T-1.7, T-4.1
  - файлы: `docs/plugins.md` (контракт `statusCommand`, env, пример),
    `docs/providers-and-models.md` (вход через плагин, Davinci/CA),
    `docs/jetbrains-port.md` (кратко про parity), README плагина.
  - DoD: docs не содержат секретов; ссылки на `docs/sdd/davinci-provider/*`
    и README плагина корректны.

- [ ] **T-5.4. VS Code приёмка (обязательный regression gate)**
  - deps: T-5.1, T-5.2, T-5.3
  - команды: `npm run compile`, `npm test`, `npm run lint`,
    `npm run package`; проверка отсутствия хостов Davinci в публичной сборке
    (`grep -R` по `out/`, `media/panel.js`, распакованному VSIX).
  - ручной smoke после Reload Window:
    установить `davinci-provider` (папка/tgz), Settings → Providers & Models →
    Davinci → «Войти через SSO» → вход в браузере → email в карточке → выбрать
    `deepseek-v4.1-flash` → чат/стрим/Stop → проверка Bearer-запроса (или
    успешный ответ) → повторный вход/смена аккаунта → перезапуск окна →
    сессия жива → Plan/Ask/Settings save/новый чат не сломаны.
  - DoD: все чекбоксы regression gate из `docs/jetbrains-port.md` отмечены;
    `package.json` `main` = `./out/extension.js`; VS Code-путь без sidecar.

- [ ] **T-5.5. WebStorm приёмка**
  - deps: T-5.4 (или параллельно smoke)
  - команды: `npm run build:core`, `npm run build:sidecar`,
    `cd jetbrains && ./gradlew buildPlugin` (JDK 21).
  - ручной smoke: WebStorm acceptance checklist + Davinci: установка плагина,
    кнопка входа в JCEF, открытие браузера, статус email, чат с Davinci,
    refresh (истёкший/принудительный 401) → повтор, перезапуск IDE, сообщение
    401 ведёт в Settings, а не в терминал.
  - DoD: чек-лист WebStorm пройден и записан в отчёт приёмки.

- [ ] **T-5.6. Релизная упаковка**
  - deps: T-5.4, T-5.5
  - действия:
    - bump `version` в `package.json` (если менялся host/webview);
    - удалить старые `vscode-agent-panel-*.vsix`; `npm run package`;
    - установить VSIX только в VS Code явным бинарём
      `/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code`,
      проверить `ls ~/.vscode/extensions | grep agent-panel` (в Cursor не
      ставить);
    - собрать `davinci-provider-<version>.tgz`; при необходимости
      `harbor-agents-*.zip` для JetBrains;
    - Developer: Reload Window.
  - DoD: установленный VSIX и `.tgz` соответствуют коммиту; отчёт с
    версиями/путями.

## Трассировка требований

| Требование spec | Реализация (design) | Задачи |
|---|---|---|
| FR-PLG-01..05, US-1 | D-1, D-9, D-10 | T-1.1, T-1.7, T-5.1 |
| FR-AUTH-01..08, US-2 | D-2, D-3, D-6 | T-1.2–T-1.4, T-2.3, T-3.2–T-3.3, T-4.1, T-5.1, T-5.4–T-5.5 |
| FR-TOK-01..07, US-3/4 | D-3, D-4, D-5 | T-1.2–T-1.6, T-2.2, T-5.1–T-5.2 |
| FR-HOST-01..12, US-5 | D-5, D-6, D-7 | T-2.1–T-2.3, T-3.1–T-3.3, T-4.1–T-4.2, T-5.2, T-5.4–T-5.5 |
| FR-ERR-01..03 | §4 design | T-3.2–T-4.1, T-5.3 |
| NFR-01..06 | D-2..D-8, §5–§7 design | T-1.2–T-1.6, T-5.1–T-5.6 |
| US-6 / AC-6.1..6.4 | D-1, D-2, D-3, §5 design | T-1.1–T-1.4, T-5.1, T-5.4 |

## Чек-лист готовности пакета (Definition of Done для SDD)

- [ ] Все задачи Phase 0–5 закрыты или явно перенесены с обоснованием.
- [ ] `npm run compile`, `npm test`, `npm run lint` зелёные.
- [ ] VS Code regression gate и WebStorm smoke пройдены и записаны.
- [ ] Публичная сборка не содержит хостов Davinci/Keycloak (проверено grep).
- [ ] Плагин установлен из `.tgz`/папки в чистый профиль, вход и чат работают
      в обеих IDE.
- [ ] Документация (`docs/plugins.md`, README плагина, SDD-пакет) актуальна;
      открытые вопросы из §8 закрыты.
