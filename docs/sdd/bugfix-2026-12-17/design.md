# Design: исправления ревью «плагины, auth провайдеров, параметры моделей»

Спецификация: [`spec.md`](spec.md) (SDD-FIXES-001). Документ фиксирует
принятые архитектурные решения (ADR) и схему исправлений; задачи — `tasks.md`
(составляется после ревью design).

## ADR-1. Keycloak-refresh живёт в плагине, не в хосте

**Статус:** принято 2026-12-17.

**Контекст.** Дефект №2 отчёта (high): корпоративная строка без блока `auth`
теряла live-токен и refresh. В изменении уже была заложена новая архитектура:
`harbor-plugins/gennadiy-provider` объявляет `providers[].auth.kind: "command"`
с `exec: auth.mjs`, `loginCommand: login.mjs` — вход, refresh и azp-retry
выполняются скриптами плагина, хост только запускает их через
`plugins/authRuntime` (то же, что у `davinci-provider`). Хостовый путь
`keycloak-cli` (CLI-store `gennadiy`, `gennadiyTokenRefresh` в хосте) остаётся
legacy.

**Решение.** Refresh — responsibility плагина:

- хост **не** восстанавливает свой фолбэк `isGennadiyProvider` в
  `resolveProviderApiKey` (вариант A из обсуждения отклонён);
- «рефреш приезжает вместе с плагином»: установка/сеяние `gennadiy-provider`
  полностью обеспечивает refresh всех путей (chat, тайтлы, commit message,
  ретрай после 401) без обновления хоста;
- legacy-строки без блока `auth` получают `command`-auth плагина через
  `inheritPluginAuth` (`plugins/manifest.ts:606`) при засеянном плагине;
- хостовый `keycloak-cli`-путь — legacy-совместимость для строк с явным
  `auth.keycloak` и старых конфигов (вопрос №10 спеки закрыт 2026-12-17:
  путь остаётся legacy, в этом пакете не мигрируется и не удаляется).

**Отклонённые альтернативы.**

| Вариант | Почему отклонён |
|---|---|
| A. Фолбэк `isGennadiyProvider` в `resolveProviderApiKey` (живой токен CLI-store + refresh в хосте) | Дублирует логику refresh в двух местах (хост + плагин); хост продолжает нести Keycloak-механику, обновления refresh приходят только с обновлением расширения |
| B. «Умный» `providerAuthKind` (возвращать `keycloak-cli` для hostname-строк) | Меняет смысл «объявленного kind» в местах, где различается `command` (статус-поллинг, login-флоу) |
| C. Полагаться только на `inheritPluginAuth` без правок | Оставляет дыры: alias-пути шлюза, тихая смерть при отсутствии плагина, гонки `authRuntime` |

**Следствия для приоритетов** (отражены в `spec.md` §5.2, §5.4):

- FR-AUT-02 (`force` vs in-flight) и FR-AUT-03 (`expiresAt: 0`) → **H**:
  `authRuntime` становится единственным путём рефреша, его гонки ломают
  ротацию токена напрямую.
- FR-PLG-06 (поставка/сеяние `gennadiy-provider`) → **H**: без плагина
  refresh-механизма нет вовсе.

## ADR-2. Персист overrides плагинных моделей — строки без `pluginId`

**Статус:** принято 2026-12-17 (T-0.1; вопрос №6 спеки).

**Контекст.** Дефект №1 отчёта (high): UI разрешает править
context/output/vision плагинной модели и показывает «Saved», но хост
отбрасывает строки с `pluginId` при сохранении — правки теряются при
перезагрузке (`13-settings-persist-modes.js:299`,
`agentPanelProvider.ts:6352`, `headlessPanelHost.ts:1012`).

**Решение.** Override-строки плагинных моделей сохраняются в settings
пользователя **без** `pluginId` в сохраняемой строке; хостовый фильтр строк с
`pluginId` не меняется; правило «user override wins» фиксируется явным
комментарием в `mergePluginModelContributions`. Существующие override-строки
пользователей не затрагиваются (без миграции — NFR-04).

**Следствие (вопрос №6 закрыт).** Provisioned-строки моделей продолжают
затенять живую строку плагина и не обновлять поля модели
(`apiModelId`/`contextWindow`/`label`) при обновлении плагина —
«overrides survive» признаётся осознанным поведением (пользовательские правки
главнее свежих полей манифеста) и документируется в `docs/plugins.md` /
`docs/providers-and-models.md`.

**Отклонённые альтернативы.**

| Вариант | Почему отклонён |
|---|---|
| Б. Персистить строки с `pluginId` в хосте как явный override поверх манифеста | Требует семантики «override поверх манифеста» при обновлении плагина (вопрос №6) и правок фильтра в обоих хостах; риск потери/дублей существующих override-строк пользователей (риск FR-MOD-01, `spec.md` §7) |

## ADR-3. Наследование auth: токен плагина побеждает собственный `apiKey`

**Статус:** принято 2026-12-17 (T-0.2; вопрос №5 спеки).

**Решение.** `inheritPluginAuth` на шлюзе плагина перекрывает личность **всех**
строк на этом шлюзе, включая строки с собственным `apiKey` пользователя на
вложенном пути: «auth-токен плагина всегда побеждает». Правило фиксируется в
тест-таблице `inheritPluginAuth` (T-2.2) и документируется в
`docs/plugins.md`. Матчинг шлюза (identity → gateway → hint-тир, в т.ч.
alias-пути) — см. «Правило матчинга шлюза» ниже; без упоминания id
провайдера плагина чужая строка не наследует auth никогда.

## Правило матчинга шлюза (FR-AUT-01, реализовано в T-2.2)

`inheritPluginAuth` отдаёт строке `auth` плагина по трём тирам (порядок
важен); строка с собственным `auth` не трогается никогда.

| # | Строка | Кейс (`tests/plugins.test.js`) | Наследует? |
|---|---|---|---|
| 1 | свой id, точный URL шлюза плагина | «гена» + `llm.corp.local/gennadiy/v1` | да |
| 2 | чужой id, чужой URL | «other» + `api.other/v1` | нет |
| 3 | чужой id, тот же хост, другой gateway-путь | «other-path» + `llm.corp.local/other/v1` | нет |
| 4 | вложенный путь шлюза | «nested» + `…/gennadiy/v1/extra` | да |
| 5 | id = id провайдера плагина | «gennadiy» + любой URL | да |
| 6 | своя строка с явным `auth` | «own» | нет (не трогается) |
| 7 | alias-хост + id провайдера плагина | «gennadiy» + `gennadiy-alias…/openai/v1` | да |
| 8 | чужой id + чужой URL без упоминаний | «stranger» + `evil.example` | нет |
| 9 | hint: id содержит id провайдера словом | «мой gennadiy ручной» | да |
| 10 | hint: name содержит id провайдера словом | «handmade» / «Gennadiy VIP» | да |
| 11 | hint: alias-URL содержит id провайдера словом | «alias-foreign-id» + `gennadiy-alias…` | да |
| 12 | фрагмент слова — не hint | «notgennadiy» | нет |

Тиры: **identity** (id строки = id провайдера плагина) → **gateway**
(`sameGateway`: точный URL шлюза или вложенный путь) → **hint** (id/name/baseUrl
строки содержат id провайдера плагина как слово: граница — не буква/цифра;
id провайдера короче 4 символов как hint не используется).

**Принятый риск (spec §7, FR-AUT-01; решение 2026-12-17).** Hint-тир повторяет
критерии старого `isGennadiyProvider` (`/gennadiy/i` по id/name/baseUrl):
чужая строка, лишь упоминающая id провайдера (строки 9–11 таблицы), получает
живой токен плагина и отправляет запросы со своим `baseUrl`. Границы правила
зафиксированы таблицей выше (строка 12: фрагмент слова не считается hint-ом) и
покрыты `tests/plugins.test.js`.

## Схема цепочки auth после фикса

```
установка / сид gennadiy-provider  (seed.ts, sync-bundled-plugins.js → BUNDLED)
        │
        ▼
inheritPluginAuth: строки на шлюзе плагина (вкл. legacy без auth)
получают providers[].auth = { kind: "command", command: { exec, loginCommand, … } }
        │
запрос ключа: resolveProviderApiKey(provider, force)
        │  kind === "command"
        ▼
pluginAuthToken → authRuntime.runPluginAuthScript → auth.mjs [--force]
        │  stdout: {"access":"…","expiresAt":<ms>}   (токен не в логи/UI)
        ▼
Authorization: Bearer <access>   (chat-прокси, openaiClient utility-вызовы)
```

401 → `resolveProviderApiKey(provider, true)` → `auth.mjs --force` (FR-AUT-02);
`invalid_grant` → пустой вывод → «Войти» → `login.mjs` (device/PKCE-флоу
плагина). Хост не знает ни SSO-хостов, ни refresh-механики.

## Схема исправлений

### Кластер A — критический путь `authRuntime` (FR-AUT-02/03, FR-SEC-01, FR-AUT-07/08)

Файл: `src/plugins/authRuntime.ts`.

1. **`force` не присоединяется к не-forced in-flight** (FR-AUT-02):
   ключ кэша разделяется по режиму — `inFlight` хранится отдельно для forced и
   не-forced запусков (или forced-запрос ждёт свой run: при висящем
   не-forced run стартовать с `--force`, не переиспользовать `shared.token`);
   при падении shared-run — возвращать валидный кэш, а не `""`.
2. **`expiresAt: 0` = не кэшировать** (FR-AUT-03): ветка
   `if (!entry.expiresAt || …)` меняется на «кэш валиден только при
   `expiresAt > now + skew`»; отсутствие `expiresAt` → каждый запрос дёргает
   скрипт (без сети он дешёвый — см. e2e-тест «без сети»).
3. **Секреты** (FR-SEC-01): `output` при успехе не содержит токена
   (санитайз JSON-строк / `output: ""`); failure-хвосты очищаются от
   токен-подобных строк до показа в UI (`gennadiyAuthLogin.ts:114`,
   `headlessPanelHost.ts:867`).
4. **stdout/stderr раздельно** (FR-AUT-07): JSON парсится только по stdout;
   stderr — диагностика.
5. **Пустой вывод exit 0 = «нужен вход»** (FR-AUT-08): ok-семантика без
   `error`.

### Кластер B — поставка и покрытие плагина (FR-PLG-06, FR-AUT-01)

1. `scripts/sync-bundled-plugins.js`: `BUNDLED = ["davinci-provider",
   "gennadiy-provider"]` (корпоративная сборка; при `HARBOR_CORPORATE=0` —
   как сейчас, ничего не копируем). Сид — существующий `seed.ts`.
2. `inheritPluginAuth` (`plugins/manifest.ts`): правило наследования —
   **тот же шлюз** (как было: origin + путь, вложенный путь ок) **или `id`
   провайдера плагина** (alias-хосты / иные пути со старым id — случай,
   который находил hostname-проб `/gennadiy/i`) **или hint-тир** (id/name/baseUrl
   строки содержат id провайдера плагина словом — критерии старого
   hostname-проба целиком, US-2); чужой id + чужой шлюз без упоминаний —
   токен плагина не уходит. Полное правило, таблица кейсов и принятый риск —
   «Правило матчинга шлюза» ниже; контракт закреплён в `tests/plugins.test.js`
   и `docs/plugins.md`.
3. Отсутствие плагина → не тихая смерть: 401-флоу показывает подсказку
   «установите плагин / войдите» (`providerNeedsAuthLogin` — открытый вопрос
   №7 спеки про fallback «любой plugin-auth»; решение — только по id).
4. Хостовый `keycloak-cli` не трогаем функционально (FR-AUT-05 — только
   per-provider endpoint и in-flight изоляция для legacy-строк).

### Кластер C — плагинные модели (FR-MOD-01…07)

Файлы: `media/src/panel/13-settings-persist-modes.js`,
`src/agentPanelProvider.ts` / `src/headlessPanelHost.ts` (saveSettings),
`media/src/panel/11-settings-providers-models.js`, `19-clipboard-bindings.js`.

1. Персист overrides (FR-MOD-01) — **решение принято (ADR-2)**: сохраняются
   override-строки плагинных моделей в settings **без** `pluginId` в
   сохраняемой строке (хост фильтрует строки с `pluginId`), с явным
   комментарием «user override wins» в `mergePluginModelContributions`;
   provisioned-строки продолжают затенять живую строку плагина (вопрос №6
   закрыт — «overrides survive» осознанно, документируется).
2. Остальное — точечные правки: i18n-ключ (FR-MOD-03), экранирование tooltip
   (FR-MOD-04), порядок commit/render при клике (FR-MOD-05), дубль resize
   (FR-MOD-06), мёртвый код (FR-MOD-07).

### Кластер D — прочее (FR-AUT-04/06/09/10, FR-SEC, FR-PLG-02…05, FR-HYG)

Согласно `spec.md` §5; каждое — минимальная точечная правка по месту
дефекта (см. колонку «Дефект» в спеке).

## Мультипроцессная безопасность сида и provision (FR-PLG-04, T-4.9)

Гонка: два процесса (IDE + сайдкар) сеют плагины и пишут
`~/.harbor/settings.json` одновременно. Целевое поведение (зафиксировано
2026-12-17):

1. **Копия плагина атомарна**: `copyPluginDir` собирает временный каталог
   `<dest>.tmp-<pid>-<ts>` и подменяет его `renameSync` — читатель видит либо
   старую, либо новую версию целиком (потерять файлы обновления нельзя).
2. **Seed-манифест** (`.harbor-bundled-plugins.json`) — last writer wins;
   записи идемпотентны (одинаковый бандл → одинаковый хэш), поэтому потеря
   параллельного обновления манифеста не теряет данные: следующий запуск сида
   повторно adopt/обновит запись (FR-PLG-03 закрывает «залипание»).
3. **`~/.harbor/settings.json` в provision** — запись через `writeJsonFileSync`
   (tmp + rename с ретраями, `0600`, FR-PLG-02); read-modify-write целиком не
   сериализован — последняя запись побеждает. Провизия идемпотентна (те же
   строки), поэтому конфликт не портит JSON и не теряет пользовательские
   строки, кроме параллельно отредактированных тем же мгновением.
4. **Полная сериализация (lock-файл + перечитывание перед записью)** —
   целевой механизм, отложенный до появления воспроизводимых конфликтов:
   текущая идемпотентность покрывает наблюдаемые гонки. Если на практике
   параллельные правки начнут теряться — заводим lock по образцу
   `harbor-plugins/*/lock` (store-локи плагинов уже так делают).

Проверка: атомарность записи покрыта тестами
«provisionPluginSettingsFile writes atomically with 0600» и «a bundle update
preserves user .harbor-* files» / сценариями сида в
`tests/bundledPlugins.test.js`; сами межпроцессные гонки детерминированно не
воспроизводимы в unit-тестах — подтверждаются инвариантами выше.

## Правило сохранения пользовательских файлов плагина (FR-PLG-05, T-4.10)

Имена вне хэша (`hashPluginDir` пропускает их на любом уровне): `.harbor-*`
(локальное состояние плагина / пользователя) и `.DS_Store`. Правило обновления:

- содержимое бандла заменяет каталог плагина целиком;
- `.harbor-*` файлы и каталоги **переносятся** из старой копии в новую
  (пользовательское состояние побеждает одноимённый файл из бандла);
- `.DS_Store` отбрасывается.

Итог: обновление плагина не удаляет пользовательские файлы внутри каталога
(баг №22 закрыт; тест «a bundle update preserves user .harbor-* files»).

## Тесты (red → green)

| Кластер | Тесты |
|---|---|
| A | `tests/pluginAuthRuntime.test.js`: force-vs-inFlight (мок-скрипт с промисом-хэндшейком), `expiresAt: 0`, секреты в `output`, stdout/stderr, пустой вывод |
| B | `tests/bundledPlugins.test.js`: `gennadiy-provider` в `BUNDLED`; `tests/plugins.test.js`: таблица кейсов `inheritPluginAuth` (alias/путь/чужой шлюз); `tests/gennadiyProviderPlugin.test.js` — уже покрывает `auth.mjs` (live/refresh/azp/revoked/unreachable) |
| C | `tests/panelSmoke.test.js` + хост-тесты saveSettings: override персистится, `pluginId`-строки не теряются; i18n-ключи панели |
| D | по месту (`tests/providerAuth.test.js`, `tests/autoMode.test.js`…, распаковка VSIX для FR-HYG-02) |

## Совместимость и риски

- Существующие пользователи с host-side `keycloak-cli`-строками: путь остаётся
  рабочим (open question №10 — его будущее).
- Пользователи с legacy-строками и **без** плагина: поведение честно
  деградирует (401 + подсказка), работоспособность возвращается установкой
  плагина — это и есть требование «рефреш приезжает вместе с плагином».
- Риск FR-PLG-06: сид `gennadiy-provider` затирает ручную установку пользователя
  — правила сида (`user wins`) это покрывают; проверить e2e-тестом.
