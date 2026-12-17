# Задачи: исправления ревью «плагины, auth провайдеров, параметры моделей»

- **ID:** SDD-FIXES-001 / Tasks
- **Связь:** [`spec.md`](spec.md), [`design.md`](design.md)
- **Легенда:** `[ ]` — не сделано; зависимости указаны в `deps`; критерий
  готовности (DoD) — что должно быть верно после выполнения.
- **Порядок работ (NFR-02):** для каждого дефекта сначала воспроизводящий тест
  (red), затем фикс (green). Гонки (FR-AUT-02, FR-PLG-04) — детерминированные
  моки (промисы-хэндшейки), без sleep-зависимости; все plugin-тесты изолируют
  `HOME`.
- **Коммиты (spec §7):** раздельно по группам MOD / AUT / SEC / PLG / HYG;
  смешивать зоны в одном коммите не брать.

## Phase 0 — Фиксация решений и тестовая инфраструктура

- [x] **T-0.1. Зафиксировать семантику персиста overrides (FR-MOD-01)**
  - deps: нет
  - файлы: [`design.md`](design.md) (Кластер C, п. 1)
  - действия: принять решение между вариантами design:
    (a) сохранять override-строки плагинных моделей в settings **без**
    `pluginId` в сохраняемой строке (хост фильтрует строки с `pluginId`) с
    явным правилом «user override wins» в `mergePluginModelContributions`;
    (б) персистить строки с `pluginId` в хосте — тогда нужна семантика
    «override поверх манифеста» при обновлении плагина (связано с открытым
    вопросом №6 спеки).
  - DoD: выбранное решение записано в `design.md` как явный ADR; поведение
    «пользовательская строка побеждает вклад манифеста» сохраняется
    (`tests/plugins.test.js:985` зелёный).

- [x] **T-0.2. Решить scope открытых вопросов `spec.md` §8**
  - deps: нет
  - действия: по вопросам №5 (`inheritPluginAuth` vs собственный `apiKey`
    пользователя), №6 (provisioned-строки моделей vs живая строка плагина),
    №9 (брать ли low-пункты FR-AUT-09/10, FR-PLG-03/04/05, FR-HYG-01/02 в
    пакет или в backlog), №10 (судьба хостового `keycloak-cli`-пути) —
    зафиксировать «в пакет / backlog / не чиним»; вопросы №1–3 и №7–8
    подтвердить как вне пакета либо утвердить отдельным решением (№7 уже
    решён в design: `providerNeedsAuthLogin` — только по id).
  - DoD: в `spec.md` §8 статус каждого вопроса обновлён; из scope ничего не
    выпало молча.

- [x] **T-0.3. Тестовая инфраструктура для гонок и изоляции**
  - deps: T-0.2
  - файлы: `tests/pluginAuthRuntime.test.js`, общие хелперы `tests/helpers/`
  - действия: хэндшейк-моки скриптов (промисы) для сценариев `inFlight`;
    изоляция `HOME` во всех plugin-тестах (включая существующий
    `tests/pluginAuthRuntime.test.js` без изоляции — вопрос №8 спеки).
  - DoD: моки переиспользуются задачами Phase 1/4; plugin-тесты не пишут в
    реальный `~/.harbor` при любом исходе.

## Phase 1 — Кластер A: критический путь `authRuntime` (AUT / SEC)

Файл-цель: `src/plugins/authRuntime.ts` (схема — `design.md` «Кластер A»).
Коммиты: AUT (T-1.1/1.2/1.4/1.5) и SEC (T-1.3) раздельно.

- [x] **T-1.1. FR-AUT-02 (H): `force` не присоединяется к не-forced in-flight**
  - deps: T-0.3
  - дефект: `src/plugins/authRuntime.ts:488-491`
  - red-тест: `tests/pluginAuthRuntime.test.js` — in-flight не-forced run
    висит на хэндшейке, forced-запрос стартует свой run с `--force` и не
    получает токен из `shared.token`; при падении shared-run возвращается
    валидный кэш, а не `""`.
  - действия: ключ кэша/inFlight разделяется по режиму (forced и не-forced
    запуски раздельно) либо forced-запрос всегда ждёт собственный run;
    fallback при ошибке shared-run — валидный кэш.
  - DoD: red-тест зелёный; `tests/gennadiyProviderPlugin.test.js`
    (live/refresh/azp/revoked) не сломан.

- [x] **T-1.2. FR-AUT-03 (H): семантика `expiresAt: 0` = «не кэшировать»**
  - deps: T-0.3
  - дефект: `src/plugins/authRuntime.ts:48,483-486`
  - red-тест: `expiresAt: 0` / отсутствие значения — токен берётся на каждый
    запрос (скрипт дёргается каждый раз), «кэш навсегда» невозможен.
  - действия: кэш валиден только при `expiresAt > now + skew`; контракт
    модуля и `docs/plugins.md` уже это обещают — привести код в соответствие.
  - DoD: red-тест зелёный; e2e-тест «без сети» подтверждает дешевизну
    повторных вызовов.

- [x] **T-1.3. FR-SEC-01 (M): токены не попадают в UI/логи**
  - deps: T-0.3
  - дефект: `src/plugins/authRuntime.ts:334-337,364-371`,
    `src/gennadiyAuthLogin.ts:114-117,464-465`, `src/headlessPanelHost.ts:867`
  - решение: санитайз (не смена контракта модуля) — вопрос №4 спеки закрыт
    `design.md` «Кластер A», п. 3.
  - red-тест: `PluginAuthRun.output` при успехе не содержит access-токена
    (санитайз JSON-строк / `output: ""`); при падении login-скрипта,
    печатающего секрет, тост/статус ошибки (`result.error || result.output`)
    не показывает токен (отсечение токен-подобных строк).
  - действия: failure-хвосты санитайзятся до показа в обоих хостах
    (`gennadiyAuthLogin.ts`, `headlessPanelHost.ts:867`).
  - DoD: red-тесты зелёные; NFR-05 («токены не попадают в настройки/логи/UI»)
    выполнима проверкой grep-сценария из теста.

- [x] **T-1.4. FR-AUT-07 (M): JSON только из stdout**
  - deps: T-0.3
  - дефект: `src/plugins/authRuntime.ts:364-371,420,452`
  - red-тест: скрипт пишет валидный JSON в stdout и мусор со скобками в
    stderr — разбор успешен; наоборот — stderr-мусор не попадает в буфер.
  - DoD: red-тест зелёный; stderr остаётся диагностикой.

- [x] **T-1.5. FR-AUT-08 (L): пустой вывод при exit 0 = «нужен вход»**
  - deps: T-1.4
  - дефект: `src/plugins/authRuntime.ts:15-16,421-428`
  - red-тест: exit 0 + пустой stdout → ok-семантика без `error`
    («нужен вход»); ошибка «printed no access token» — только для непустого,
    но нераспознанного вывода.
  - DoD: red-тест зелёный; шапка модуля и `docs/plugins.md` соответствуют
    коду.

## Phase 2 — Кластер B: поставка и наследование auth плагина (PLG / AUT)

Схема — `design.md` «Кластер B». Коммиты: PLG (T-2.1) и AUT (T-2.2/2.3)
раздельно.

- [x] **T-2.1. FR-PLG-06 (H): «рефреш приезжает вместе с плагином»**
  - deps: T-0.2
  - дефект: `scripts/sync-bundled-plugins.js:20`, `src/plugins/seed.ts`
  - red-тест: `tests/bundledPlugins.test.js` — `BUNDLED` содержит
    `gennadiy-provider`; сид ставит его автоматически в корпоративной сборке.
  - действия: `BUNDLED = ["davinci-provider", "gennadiy-provider"]` (при
    `HARBOR_CORPORATE=0` ничего не копируем — как сейчас); сид существующим
    `seed.ts` при активации/старте сайдкара; в публичной сборке — установка
    вручную через Settings → Plugins (описать в `docs/plugins.md`);
    проверить, что записи сида не конфликтуют с ручной установкой
    пользователя (правила «user wins»; риск — `design.md` «Риски»).
  - DoD: red-тест зелёный; e2e-тест «ручная установка не затирается сидом»
    зелёный; `harbor-plugins/gennadiy-provider` собирается в
    `out/bundled-plugins` корпоративной сборки.

- [x] **T-2.2. FR-AUT-01 (H): legacy-строки получают живой токен через плагин**
  - deps: T-2.1
  - дефект: `src/providerAuth.ts:68-91`, `src/plugins/manifest.ts:606`,
    `scripts/sync-bundled-plugins.js:20`, `src/runtime/piTurnRunner.ts:280`
  - red-тест: `tests/plugins.test.js` — таблица кейсов `inheritPluginAuth`:
    legacy-строка без `auth` на шлюзе плагина получает
    `auth: { kind: "command", … }`; **alias-пути** шлюза (не только префиксный
    `sameGateway`) матчатся; чужой шлюз — не матчится; при недоступном
    плагине строка не получает command-auth.
  - действия: расширить матчинг шлюза на alias-пути (registrable-host /
    hint-токен шлюза); правило матчинга зафиксировать в `design.md`
    (те же критерии, что у старого `isGennadiyProvider` — риск FR-AUT-01
    из `spec.md` §7); фолбэк `isGennadiyProvider` в `resolveProviderApiKey`
    **не** восстанавливать (ADR-1); убедиться, что все ключевые пути (chat,
    тайтлы, commit message, warm-up, ретрай после 401 —
    `piTurnRunner.ts:280`) идут через `resolveProviderApiKey`.
  - DoD: red-тесты зелёные; `tests/gennadiyProviderPlugin.test.js` зелёный;
    таблица кейсов матчинга в `design.md` совпадает с тестами.

- [x] **T-2.3. FR-AUT-01 (H): 401-флоу при отсутствии плагина — не тихая смерть**
  - deps: T-2.2
  - дефект: `src/providerAuth.ts:68-91`, `src/gennadiyAuthLogin.ts`
  - red-тест: строка на шлюзе плагина без установленного плагина + 401 →
    пользователь видит подсказку «установите плагин / войдите», а не
    мёртвый 401 без пути восстановления.
  - действия: подсказка в обоих хостах; `providerNeedsAuthLogin` — только по
    id (решение из `design.md` «Кластер B», п. 3; вопрос №7 спеки).
  - DoD: red-тест зелёный; US-2 (spec §4) выполнена в части «401 с
    подсказкой».

## Phase 3 — Кластер C: плагинные модели (MOD)

Файлы: `media/src/panel/13-settings-persist-modes.js`,
`media/src/panel/11-settings-providers-models.js`,
`media/src/panel/19-clipboard-bindings.js`,
`media/src/panel/01-bootstrap-i18n.js`,
`src/agentPanelProvider.ts`, `src/headlessPanelHost.ts`
(схема — `design.md` «Кластер C»). Все задачи — webview правки только в
`media/src/panel/*` + пересборка `node scripts/build-panel.js` (NFR-06).
Коммиты группы MOD.

- [x] **T-3.1. FR-MOD-01 (H) + FR-MOD-02 (H): персист overrides и честный тост**
  - deps: T-0.1
  - дефект: `media/src/panel/13-settings-persist-modes.js:299`,
    `src/agentPanelProvider.ts:6352`, `src/headlessPanelHost.ts:1012`,
    `media/src/panel/11-settings-providers-models.js:774`
  - red-тесты:
    - хост-тест saveSettings: строки моделей с `pluginId` не отбрасываются
      (override-строки персистятся согласно T-0.1) и переживают «reload»;
    - `tests/panelSmoke.test.js`: тост «Saved» появляется только при реальном
      сохранении; при отбрасывании/ошибке — явная ошибка, не «Saved».
  - действия: фикс фильтрации строк по `pluginId` в обоих хостах
    (паритет NFR-03); правило «user override wins» сохранить
    (`tests/plugins.test.js:985`); US-1 (spec §4) выполнена.
  - DoD: red-тесты зелёные; правка context/output/vision переживает reload
    (ручной пункт §9); существующие override-строки пользователей не теряются
    (риск FR-MOD-01, `spec.md` §7).

- [x] **T-3.2. FR-MOD-03 (M): подпись чекбокса vision вместо «undefined»**
  - deps: нет
  - дефект: `media/src/panel/11-settings-providers-models.js:675`
  - red-тест: `tests/panelSmoke.test.js` / i18n-тест — label не равен
    литералу «undefined»; ключ существует в en и ru словарях.
  - действия: использовать существующий ключ `supportsVision` или добавить
    новый в оба словаря (`01-bootstrap-i18n.js`).
  - DoD: red-тест зелёный; `npm run lint:media` в пределах baseline.

- [x] **T-3.3. FR-MOD-04 (M): экранирование tooltip plugin-бейджа**
  - deps: нет
  - дефект: `media/src/panel/11-settings-providers-models.js:782`,
    `media/src/panel/01-bootstrap-i18n.js:60-63`
  - red-тест: имя плагина `x" onmouseover="…"` в обоих вхождениях
    (провайдер и модель) рендерится как текст; кавычки в переводе не рвут
    `title`.
  - действия: `escapeProviderText` для значений в атрибутах; проверить оба
    вхождения.
  - DoD: red-тест зелёный; ручной пункт §9 (tooltip) пройден.

- [x] **T-3.4. FR-MOD-05 (M): первый клик при открытом поповере не «съедается»**
  - deps: T-3.1
  - дефект: `media/src/panel/19-clipboard-bindings.js:1375-1386`
  - red-тест: клик по кнопке edit / параметрам другой строки / элементу
    списка при открытом поповере доходит по назначению.
  - действия: коммит открытого поповера не перерисовывает список на
    `mousedown` (перерисовка — после `click`, либо коммит без полного
    `renderSettingsModels`).
  - DoD: red-тест зелёный; JCEF-поведение проверено (первый клик работает и
    в WebStorm).

- [x] **T-3.5. FR-MOD-06 (L): один обработчик `resize` для `hideSettingsModelTip`**
  - deps: нет
  - дефект: `media/src/panel/19-clipboard-bindings.js:1388,1390`
  - red-тест: количество `resize`-слушателей `hideSettingsModelTip` равно 1.
  - DoD: red-тест зелёный.

- [x] **T-3.6. FR-MOD-07 (L): мёртвый код жизненного цикла поповера**
  - deps: T-3.4
  - дефект: `media/src/panel/11-settings-providers-models.js:822-836`
  - действия: удалить `bindPluginModelParamsPopover`, `commitPluginModelParamsIfOpen`,
    `pluginModelParamsOpenFor` либо подключить их с поведением,
    согласованным с фактическим обработчиком (коммит, а не
    close-без-коммита); при удалении — убедиться, что нигде не вызываются.
  - DoD: grep по `media/src/panel/` не находит мёртвых вхождений; поведение
    поповера после T-3.4 не изменилось (ручной smoke).

- [x] **T-3.7. Пересборка панели после MOD-правок**
  - deps: T-3.1–T-3.6
  - действия: `node scripts/build-panel.js` (входит в `npm run compile`);
    `npm run lint:media` — бейзлайн `scripts/panel-type-baseline.txt` не
    растёт (NFR-01/06).
  - DoD: `media/panel.js` пересобран, вручную не редактировался; lint зелёный.

## Phase 4 — Кластер D: остальные дефекты (AUT / PLG / HYG)

Минимальные точечные правки по месту дефекта (колонка «Дефект» в `spec.md` §5).
Коммиты раздельно по группам.

- [x] **T-4.1. FR-AUT-04 (M): refresh вместо мёртвого статического ключа**
  - deps: T-2.2
  - дефект: `src/providerAuth.ts:74-82`
  - red-тест: `tests/providerAuth.test.js` — `keycloak-cli` с пустым/истёкшим
    CLI-стором выполняет refresh; кэш-ветка `resolveGennadiyApiKey(provider.apiKey)`
    не «побеждает» refresh.
  - DoD: red-тест зелёный.

- [x] **T-4.2. FR-AUT-05 (M): SSO-endpoint per-provider**
  - deps: T-2.2
  - дефект: `src/config.ts` (`syncKeycloakEndpoint`),
    `src/gennadiyTokenRefresh.ts:57-65`, `src/providerAuth.ts:78`,
    `src/gennadiyAuthLogin.ts`
  - red-тест: два провайдера `keycloak-cli` с разными `auth.keycloak` —
    refresh и device-login каждого идут в свой SSO (e2e с двумя фейковыми
    SSO); in-flight refresh не шарит результат между провайдерами.
  - действия: для legacy-строк `keycloak-cli` — `auth.keycloak` конкретной
    строки передаётся в refresh и device-login; для `command`-провайдеров —
    конфиг внутри плагина (`auth-config.mjs` + allowlist env);
    `syncKeycloakEndpoint` — только fallback для строк без своего эндпоинта
    (риск регрессии single-SSO — `spec.md` §7).
  - DoD: red-тесты зелёные; US-3 (spec §4) выполнена.

- [x] **T-4.3. FR-AUT-06 (M): `command` без `loginCommand` — честная подсказка**
  - deps: T-2.3
  - дефект: `src/gennadiyAuthLogin.ts`, `src/headlessPanelHost.ts:838-887`
  - red-тест: 401-флоу и кнопка «Войти» не предлагают несуществующий скрипт
    и не запускают чужой device-flow; одинаковый текст/поведение в VS Code
    (`openProviderAuthLogin`) и WebStorm (`runProviderAuthLogin`).
  - действия: честная подсказка (поле API-ключа / «не обработано») в обоих
    хостах; US-4 (spec §4).
  - DoD: red-тест зелёный; паритет NFR-03 проверен сравнением обработчиков.

- [x] **T-4.4. FR-AUT-09 (L): `truncatedRound` только для последнего сообщения**
  - deps: нет
  - дефект: `src/runtime/piTurnRunner.ts:2131-2134`
  - red-тест: обрыв по `length` у промежуточного сообщения не внедряет
    «Продолжи с места обрыва» в завершённый ответ.
  - DoD: red-тест зелёный.

- [x] **T-4.5. FR-AUT-10 (L): `createFileSessionStore.save` — unlink в отдельном try**
  - deps: нет
  - дефект: `packages/harbor-core/src/sessionFileStore.ts:84-92`
  - red-тест: успешная copy-fallback-запись не объявляется ошибкой из-за
    сбоя последующего `unlink(tmp)` (по образцу `atomicJsonFile.ts`).
  - DoD: red-тест зелёный.

- [x] **T-4.6. FR-PLG-01 (M): опциональный скрипт не выключает плагин**
  - deps: нет
  - дефект: `src/plugins/loader.ts:300-354,437-439`
  - red-тест: отсутствие/ошибка `statusCommand`/`loginCommand` — мягкое
    деградирование (`signedIn: null`, кнопка входа по docs/plugins.md);
    фатально только отсутствие обязательного `exec`.
  - DoD: red-тест зелёный; `tests/plugins.test.js` дополнен кейсами.

- [x] **T-4.7. FR-PLG-02 (M): атомарная запись `~/.harbor/settings.json` в provision**
  - deps: нет
  - дефект: `src/plugins/provision.ts:228-233`
  - red-тест: запись через tmp + rename с ретраями (`writeJsonFileSync`), при
    первом создании файл получает `0600` — как остальные писатели этого файла.
  - DoD: red-тест зелёный.

- [x] **T-4.8. FR-PLG-03 (L): сид adopt при совпадении хэшей**
  - deps: T-2.1
  - дефект: `src/plugins/seed.ts:238-260`
  - red-тест: при `destHash === srcHash` с устаревшим seed-манифестом манифест
    догоняет реальность (adopt), плагин не остаётся «пользовательским»
    навсегда.
  - DoD: red-тест зелёный.

- [x] **T-4.9. FR-PLG-04 (L): гонки двух процессов (IDE + sidecar)**
  - deps: T-0.3, T-4.7
  - дефект: `src/plugins/seed.ts:187,263`, `src/plugins/provision.ts:186-233`
  - действия: целевое поведение (блокировка / перечитывание перед записью)
    зафиксировать в `design.md`, затем реализовать как минимум
    документированным поведением; детерминированные тесты на конкуренцию —
    по инфраструктуре из T-0.3.
  - DoD: поведение зафиксировано в `design.md`; red-тест(ы) зелёные.

- [x] **T-4.10. FR-PLG-05 (L): обновление плагина не удаляет пользовательские файлы**
  - deps: T-4.8
  - дефект: `src/plugins/seed.ts` (`hashPluginDir` / `copyPluginDir`)
  - действия: правило для `.harbor-*` и имён вне хэша зафиксировать в
    `design.md`, затем реализовать; red-тест на сохранение пользовательских
    файлов внутри каталога плагина при обновлении.
  - DoD: правило в `design.md`; red-тест зелёный.

- [x] **T-4.11. FR-HYG-01 (L): судьба `providerAuthStatusRequest`**
  - deps: T-2.3
  - дефект: `packages/harbor-host-protocol/src/index.ts:285`,
    `src/agentPanelProvider.ts:2740`, `src/headlessPanelHost.ts:709`
  - действия: либо панель отправляет сообщение в ожидаемых сценариях
    (открытие Settings, после установки плагина), либо оно удаляется из
    протокола и обработчиков; контракт «каждое сообщение живёт в обе
    стороны» выполняется.
  - DoD: `tests/panelProtocol.test.js` зелёный; версия протокола при
    удалении — по правилам протокола (изменения аддитивны — NFR-04).

- [x] **T-4.12. FR-HYG-02 (L): чистка публичного VSIX**
  - deps: нет
  - дефект: `.vscodeignore`
  - действия: исключить `landing/`, `docs/sdd/`, `.pi/**` и прочее по списку;
    проверку «`vsce ls` / распаковка VSIX не содержит внутренних каталогов»
    включить в релизный чек-лист (T-5.4).
  - DoD: `vsce ls` (или распаковка VSIX) не содержит `landing/` и внутренних
    каталогов.

- [x] **T-4.13. Мелкие контракты (только если утверждены в T-0.2)**
  - deps: T-0.2
  - дефекты (вопрос №8 спеки): склейка id в `pluginAuthDataDir` (`a/b` и `a_b`
    → один каталог); `cacheFingerprint` без `env`; `PI_MIN_NODE = 22.19`
    строже фактического минимума zstd (22.15).
  - DoD: каждое либо исправлено с red-тестом, либо явно отложено в
    `spec.md` §8 с обоснованием.

## Phase 5 — Паритет, приёмка, упаковка

- [x] **T-5.1. Полный прогон гейтов**
  - deps: Phase 1–4
  - команды: `npm run compile`, `npm test`, `npm run lint`
    (+ `npm run lint:media` — baseline не растёт).
  - DoD: `npm test` — существующие 759 + новые зелёные; `npm run lint` — 0
    новых ошибок панели (NFR-01).

- [ ] **T-5.2. Паритет VS Code / WebStorm**
  - deps: Phase 1–4
  - действия: проверить, что все правки общего слоя продублированы в
    `src/agentPanelProvider.ts` и `src/headlessPanelHost.ts` (NFR-03);
    `npm run build:core`, `npm run build:sidecar`; regression gate из
    `docs/jetbrains-port.md` перед мержем.
  - DoD: чекбоксы regression gate отмечены; sidecar собирается.

- [ ] **T-5.3. Ручной чек-лист приёмки (`spec.md` §9.2)**
  - deps: T-5.1, T-5.2
  - пункты:
    - правка context/output/vision плагинной модели переживает reload;
    - корпоративная строка без `auth` работает после истечения access-токена
      и восстанавливается через «Войти» после 401;
    - два SSO-провайдера — каждый refresh/login в своём SSO;
    - «Войти» у `command` без `loginCommand` в VS Code и WebStorm ведёт себя
      одинаково и честно;
    - tooltip plugin-бейджа с именем `x" onmouseover="..."` отображается как
      текст;
    - `vsce ls` (или распаковка VSIX) не содержит `landing/`.
  - DoD: каждый пункт пройден и записан в отчёт приёмки (для непройденных —
    зафиксирован дефект с заведённой задачей).

- [x] **T-5.4. Релизная упаковка (VS Code VSIX)**
  - deps: T-5.3
  - действия:
    - bump `version` в `package.json` (webview/host менялись);
    - удалить старые `vscode-agent-panel-*.vsix`; `npm run package`
      (публичная сборка, `HARBOR_CORPORATE=0` — гейт FR-HYG-02 входит в
      проверку);
    - установить VSIX только в VS Code явным бинарём
      `/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code`;
      проверить `ls ~/.vscode/extensions | grep agent-panel` (в Cursor не
      ставить и не проверять);
    - Developer: Reload Window.
  - DoD: установленный VSIX соответствует коммиту; внутренних каталогов в
    артефакте нет; отчёт с версией/путём.

- [ ] **T-5.5. Финализация SDD-пакета**
  - deps: T-5.4
  - действия: обновить статусы `README.md`/`spec.md` (Draft → реализовано),
    закрыть/перенести открытые вопросы §8, проверить трассировку
    «дефект → требование → задача → тест».
  - DoD: трассировка ниже актуальна; чек-лист готовности пакета закрыт.

## Трассировка требований

| Требование spec | Реализация (design) | Задачи |
|---|---|---|
| FR-MOD-01/02, US-1 | Кластер C, п. 1 | T-0.1, T-3.1, T-5.3 |
| FR-MOD-03…07 | Кластер C, п. 2 | T-3.2–T-3.7 |
| FR-AUT-01, US-2, FR-PLG-06 | ADR-1, Кластер B | T-2.1–T-2.3, T-5.3 |
| FR-AUT-02/03 | Кластер A, п. 1–2 | T-1.1, T-1.2 |
| FR-SEC-01, NFR-05 | Кластер A, п. 3 | T-1.3 |
| FR-AUT-07/08 | Кластер A, п. 4–5 | T-1.4, T-1.5 |
| FR-AUT-04/05, US-3 | Кластер D | T-4.1, T-4.2 |
| FR-AUT-06, US-4 | Кластер D | T-4.3 |
| FR-AUT-09/10 | Кластер D | T-4.4, T-4.5 |
| FR-PLG-01…05 | Кластер D | T-4.6–T-4.10 |
| FR-HYG-01 | Кластер D | T-4.11 |
| FR-HYG-02, US-5 | Кластер D | T-4.12, T-5.3, T-5.4 |
| NFR-01…06 | `design.md` «Тесты», «Риски» | T-0.3, T-3.7, T-5.1–T-5.4 |
| Открытые вопросы §8 | ADR-1 + решения к фиксации | T-0.1, T-0.2, T-4.13 |

## Чек-лист готовности пакета (Definition of Done для SDD)

- [ ] Все задачи Phase 0–5 закрыты или явно перенесены с обоснованием.
- [ ] Каждый дефект раздела 5 спеки имел воспроизводящий тест до фикса
      (NFR-02); трассировка «дефект → требование → задача → тест» полная.
- [ ] `npm run compile`, `npm test`, `npm run lint` зелёные; бейзлайн
      `scripts/panel-type-baseline.txt` не растёт; `media/panel.js`
      пересобран `scripts/build-panel.js`.
- [ ] Паритет VS Code / WebStorm: хост-обработки продублированы, regression
      gate из `docs/jetbrains-port.md` пройден.
- [ ] Ручной чек-лист `spec.md` §9.2 пройден и записан.
- [ ] Публичный VSIX без `landing/`, `docs/sdd/`, `.pi/**` и прочих внутренних
      каталогов; проверка включена в релизный чек-лист.
- [ ] Токены не попадают в UI/логи/настройки/VSIX; имена плагинов и переводы
      экранированы в HTML-атрибутах.
- [ ] Коммиты раздельно по группам MOD / AUT / SEC / PLG / HYG.
- [ ] Открытые вопросы `spec.md` §8 закрыты или явно перенесены в backlog.
