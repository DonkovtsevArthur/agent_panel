# Остаток работ: TypeScript и модули UI-панели

Документ-передача. Что сделано, что осталось, как проверять и на что не наступить.
Основной план — `docs/ui-ts-module-plan.md`, здесь только остаток и накопленный опыт.

## Статус

| Фаза | Статус |
|---|---|
| 0 — страховочная сеть | ✅ гейт типов, базлайн, `npm run lint` |
| 1 — типы протокола | ✅ контракт в одном источнике, exhaustive-гард, `tests/panelProtocol.test.js` |
| 2 — типизация + тесты ядра рендера | ✅ 0 ошибок в ядре, поведенческие тесты |
| 3 — раскрутка состояния и ES-модули | ✅ состояние у модулей-писателей / в `panelState`, **27 из 27 модулей — валидный ESM** |
| 4 — сборка на esbuild | ✅ shipping-путь переключён (compile/package — esbuild), гейт обоих сборок зелёный; остался ручной смоук VS Code |

Проверки на текущий момент: `npm test` — 656/656 (esbuild-бандл, он же shipping),
`npm run test:builds` — 656/656 по обоим бандлам, `npm run lint` — 348 известных /
0 новых (гейт типов идёт по склейке в `media/.typecheck/panel.js`).

---

## Что сделано (проход по §1–§3)

### §1 — шесть мёртвых объявлений в `02-dom-refs.js`

Решение: **удалить переменные**, элементы и i18n-ключи не трогать.
`settingsMcpTitle` — элемент живой (пишется через `setText("settingsMcpTitle", …)`
в `04-i18n-apply.js`), мёртвая была только переменная-обёртка; `mcpSubtitle`
продолжает жить как i18n-ключ в `01-bootstrap-i18n.js`. Удалены:
`settingsDefaultModel`, `settingsMcpTitle`, `settingsMcpEntryTitle`,
`settingsMcpEntrySub`, `mcpScreenTitle`, `mcpSubtitle`. Их id нет ни в
`media/panel.shell.html`, ни в HTML хоста, так что ссылки всегда были `null`.

### Границы модулей — были нарезаны «внутри» конструкций

Сплит шёл не по границам операторов: 9 из 27 модулей не парсились сами по себе.
Починено **без изменения бандла** (строки просто переехали через границу файла):

| Стык | Что было | Сделано |
|---|---|---|
| весь конверт | `(function () {` жил в `01`, `})();` дописывал сборщик | обе половины обёртки теперь в `scripts/build-panel.js` (`WRAP_PREFIX`) |
| `05` / `06` | заголовок `function harborHostAvailable()` в конце `05`, тело в `06` | функция целиком в `06` |
| `08` / `09` | комментарий к `TOOL_NAME_ALIASES` разорван посередине | комментарий в `09`, у документируемой константы |
| `11` / `12` | `}` закрывающая функцию `11` стояла в `12` | скобка в `11` |
| `14` / `15` | хвост функции `14` в начале `15` | функция целиком в `14` |

Смещения модулей в бандле теперь считаются от `WRAP_PREFIX.length` —
`scripts/typecheck-panel.js` и `scripts/panel-state-migrate.js` об этом знают.
Критерий: `git diff media/panel.js` после пересборки пустой.

### §2 — 107 биндингов у модулей-писателей

- **98** перенесены объявлениями в модуль-писатель (как и планировалось: владение
  = единственный писатель, дальше `export let`);
- **9** оставлены на месте и переведены на `panelState` — это не отступление, а
  правило: если биндинг **читается синхронно во время загрузки** из более раннего
  модуля, `export let` этого выразить не может (инициализация обязана выполниться
  на старом месте). Таких девять:
  `agentsRailOpen`, `promptBasePlaceholder`, `pendingAttachments`,
  `settingsWorkspaceName`, `promptSuggestionsEnabled`, `busy`, `mcpSearchQuery`,
  `mcpServersCache`, `activeChatId`.

  Реальный сценарий: `localizeStaticUi()` (top-level вызов в `04`) →
  `syncAgentsRailToggleUi()` (10) → чтение `agentsRailOpen`. Обычный анализ
  «читается только из одного модуля» такое не видит — читает не модуль, а
  **цепочка вызовов на загрузке**. TDZ здесь выглядит так:
  `ReferenceError: Cannot access 'agentsRailOpen' before initialization`.

  Проверка, которой хватает: `node scripts/panel-load-time-risk.js` (после
  переносов обязано быть `hazards: 0`) плюс DOM-смоук — он исполняет весь
  top-level код бандла и первым же падает на TDZ.

Побочный и полезный эффект: ~57 «общих» биндингов после переноса стали
локальными для своего модуля (объявление и все использования оказались вместе) —
им экспорт не нужен вообще.

### §3 — экспорты/импорты

`node scripts/panel-esm-marks.js --apply` расставляет `export` на объявления,
которые читают другие модули, и `import { … } from "./owner.js"` на то, что
модуль берёт снаружи (642 правки, 27 модулей). Бандл не меняется —
`stripModuleSyntax` снимает и то и другое, критерий: дифф `media/panel.js` пустой.

Два исключения, которые сделаны осознанно:

- **`lib/feed-time.js`, `lib/markdown-prep.js`, `lib/panel-state.js` остаются
  dual-use** (CommonJS-guard `typeof module !== "undefined"`): их `require()`-ят
  `tests/feedTime.test.js` и `tests/markdownPrep.test.js`. ESM-экспорт им не
  добавлялся; импорты на них указывают и так разрешаются (как уже существующая
  строка `import { panelState } from "./lib/panel-state.js";`). Если захочется
  перевести их в ESM — это `media/src/panel/package.json` с `"type": "module"`
  либо переименование в `.mjs`, и тогда надо проверить, что `require()` в тестах
  проходит через `require(esm)` (нужен Node ≥ 22.12).
- **`corporate-config.js` генерируется** `scripts/gen-build-flags.js` — маркеры
  `export` добавлены в сам генератор, файл руками не правится.

---

## §4 — сборка на esbuild: сделано и что осталось

### Сделано

**Init-рефакторинг.** esbuild выполняет тела модулей в порядке обхода графа
импортов (один SCC из ~20 модулей), а не в порядке `MODULES`. Поэтому весь
load-time код вынесен из тел модулей в явные init-функции:

- **214 top-level статементов** с побочными эффектами (`addEventListener`,
  `installHarborClickPolyfill()`, `host.postMessage({type:"ready"})` и т.п.)
  переехали в `export function init<Модуль>() { … }` по модулям;
- `media/src/panel/23-panel-init.js` вызывает их в порядке `MODULES` — тот же
  порядок, что всегда была у склейки;
- четыре инизиализатора, читающие константы других модулей (`hostResolvedUiLang`,
  `DEFAULT_CHAT_MODES`, `models`, `dropRoot`), разрезаны на `let x;` + `x = …;`
  внутри init — иначе под esbuild они посчитали бы значение в другом месте
  загрузки;
- тела модулей остались только с объявлениями — это безопасно при любом порядке
  модулей. **Новые top-level побочки в тела модулей добавлять нельзя** — только в
  их `init…()`, иначе esbuild-сборка снова станет порядкозависимой.

Перенос проверен внутри склеивающей сборки: DOM-смоук 10/10, `npm test` 656/656 —
порядок загрузки сохранён точно.

**Сборка.** `scripts/build-panel-esbuild.js` собирает панель через esbuild
(`bundle: true`, `treeShaking: false`, `minify: false`, `keepNames: true`,
`format: "iife"`). Гейт — `npm run test:builds` (`scripts/verify-panel-builds.js`):
гоняет весь набор тестов **по обоим бандлам** (включая DOM-смоук — настоящий гейт
фазы). Сейчас **656/656 и на склейке, и на esbuild**.

**Тесты перестали резать бандл.** Парсеры, которые тесты вырезали из
`media/panel.js` по маркерам комментариев (esbuild эти маркеры выбрасывает),
перенесены в `lib/` и тестируются через `require()`:
`lib/narration-steps.js` (`narrationTodoStepNumber`, `stripNarrationStepPrefix`),
`lib/plan-summary.js` (`PLAN_SECTION_DEFS`, `PLAN_PATH_LINE_RE`,
`summarizePlanMarkdown`), `lib/i18n-plural.js` (`ruPlural`). Оставшиеся проверки
текста бандла идут через `tests/helpers/bundle-text.js`: он снимает esbuild-ные
написания (interop-вызовы `(0, import_x.y)(…)`, алиасы `import_x.`,
`/* @__PURE__ */`), и одно ожидание работает для обоих сборок.

### Shipping-путь переключён

`npm run compile`, `npm run package` и `npm run package:corporate` собирают панель
через esbuild (`scripts/build-panel-esbuild.js`) — это `media/panel.js`, который
грузят VS Code и WebStorm.

Склеивающая сборка (`scripts/build-panel.js`) осталась эталоном гейта типов:
`scripts/typecheck-panel.js` собирает её в `media/.typecheck/panel.js` и мапит
диагностики на модули по дословной конкатенации — **ключи базлайна не
изменились** (это и было условие переключения). `npm run test:builds` гоняет весь
набор тестов по обоим бандлам, чтобы они не разъехались.

Перед мержем осталось:

- **ручной смоук в VS Code** (`docs/jetbrains-port.md`): Reload Window → панель
  открывается, send+Stop, Plan/Ask, настройки, переключение чатов. Правило того же
  документа: красный гейт — не мержить. JetBrains копирует `media/panel.js`
  дословно, так что бандл в WebStorm тот же.
- `npm run package` → `.vsix` и установка в VS Code — этим смоук и гоняется.

Как чинились сломавшиеся тесты (пригодится для следующих grep-тестов):

| Тест | Что ломалось | Как сделано |
|---|---|---|
| `feedTime`, `markdownPrep`, `feedUx` («module is part of the bundle») | esbuild переименовывает дубли: `feedDayKind` → `feedDayKind2` | `function ${fn}\\d*\\(` |
| `feedUx` («turn map ticks») | top-level `const` → `var` | `/(?:const\|var\|let) FEED_TICK_STEP = 8;/` |
| `planCard` | `/keepExisting,\n/` — esbuild снял висячую запятую; вырезка `summarizePlanMarkdown` через `// end …` | `/\bkeepExisting\b/`; парсер в `lib/plan-summary.js` + `require()` |
| `todoNarrationSync` | маркеры `// end …`, `/* @__PURE__ */ new Set()`, переносы строк | парсеры в `lib/narration-steps.js`; `\s+` вместо `\n\s+`; `bundleText()` |
| `stopwatchAndStop` | store-алиасы `import_panel_state.panelState.busy`, форматирование | `bundleText()` + store-устойчивые regex-ы |

Сейчас бандл grep-ят **8** тестов, не 11 (в `docs/ui-ts-module-plan.md` цифра
завышена): `discardPaths`, `projectMemory`, `repoPaths` поведенческие, esbuild им
безразличен. Новый код в них не добавлять — проверяемое поведение уходит в `lib/`
и тестируется экспортами.

---

## Ловушки (выводы из этой работы)

1. **Редактор правок ненадёжен при нескольких операциях за один вызов**: если
   строка-заголовок операции написана с `+` в начале, она приклеивается к телу
   предыдущей операции и попадает в файл как текст; диапазон строк может
   сдвинуться на одну. Править по одной операции за вызов и сверять diff из
   ответа; при сбое — переписывать файл целиком через `Write`.
2. **Скриптовая переписка опаснее, чем выглядит.** Скрипт удаления мёртвых
   функций снёс 46 КБ вместо одной: смешал круглые и фигурные скобки в одном
   счётчике глубины. Перед любым скриптовым изменением — страховочная копия в
   `$PI_SCRATCH_DIR`, после — просмотр диффа и `node --check`.
3. **Regex-сканеры ненадёжны для JS.** Ломаются на regex-литералах вида
   `/:\/\//` и на шортхенде `{ name }`. Для анализа — парсер `typescript`, уже
   есть в `node_modules`; готовый пример — `scripts/panel-state-migrate.js`.
4. **Имя store нельзя брать наугад.** `state` уже занят (`01-bootstrap-i18n.js`)
   и затенён локалами; используется `panelState`.
5. **Ключ базлайна панели включает номер строки и колонку**
   (`scripts/panel-type-baseline.txt`), поэтому любая вставка строки или
   `panelState.`-префикс сдвигают старые ключи, и гейт падает парами «new/fixed».
   Регулярный ответ — `npm run lint:media:update`, но перед этим сравнить базлайны
   без координат (`sed -E 's/\([0-9]+,[0-9]+\)//'`): мультимножество `файл: TSnnnn`
   обязано совпасть, иначе «новые» ошибки — настоящие.
6. **Перенос объявления в более поздний модуль = TDZ на загрузке.** Ловится не
   grep-ом «где читается», а цепочками вызовов, которые реально исполняются при
   загрузке (`localizeStaticUi()` → `syncAgentsRailToggleUi()` → `agentsRailOpen`).
   Два способа поймать: `scripts/panel-load-time-risk.js` (синхронная достижимость,
   колбэки `addEventListener` не считаются, IIFE считаются) и DOM-смоук.
7. **`export`-префикс ломает сопоставление колонок** между бандлом и исходником
   (`stripModuleSyntax` снимает 7 символов, `colShift` уводит позицию в начало
   строки). Перед вставкой `export` проверять **сырую** строку на `/^\s*export\s/`,
   иначе получится `export   export function …`.
8. **Тесты, grep-ящие бандл, ломаются на любых переименованиях** — включая
   `panelState.`-префикс. Regex-ы вида `/if \(busy\)/` делать устойчивыми:
   `/if \((?:panelState\.)?busy\)/`.
9. **Тела модулей должны быть без побочек.** esbuild выполняет их в порядке
   обхода графа импортов (цикл!), поэтому `addEventListener`, вызовы и присвоения
   на верхнем уровне живут только в `init…()`, а их порядок задаёт
   `23-panel-init.js`. Новая top-level побочка в теле модуля — это порядок,
   зависящий от сборщика.
10. **Не вырезать код из бандла в тестах.** Маркеры комментариев (`// end …`)
    исчезают под esbuild, имена переименовываются (`fn2`), `const` → `var`.
    Проверяемое поведение уходит в `lib/` и тестируется экспортами; для текстовых
    проверок есть `tests/helpers/bundle-text.js`.
11. **Regex-ы по тексту бандла падают на переформатировании.** `\n\s+` в паттернах
    заменять на `\s+`, `const X =` на `(?:const|var|let) X =`, имена функций
    допускать с суффиксом (`function ${fn}\\d*\\(`).
12. **Режим чата — это политика инструментов.** `modeByChat` переживает перезапуск
    и смену сборки: чат в «Плане»/«Ask» остаётся read-only (по дизайну там только
    `read`/`grep`/`ls`, MCP-записи отфильтровываются через
    `isAllowedMcpInReadonlyMode`). Если агент пишет «нет доступа к git, только
    чтение файлов» — это режим, а не поломка: переключите режим в композере на
    «Агент».
13. **Бандл должен быть воспроизводимым.** esbuild пишет в выход путь entry-файла:
    entry во временной папке даёт случайный комментарий и дифф на каждом билде.
    Сборка отдаёт entry через `stdin` (`scripts/build-panel-esbuild.js`) — два
    прогона дают одинаковый байт-в-байт результат.
14. **Замер памяти в jsdom врёт.** jsdom сам удерживает узлы с обработчиками
    (контроль: 100 из 100 узлов живы после удаления из DOM и GC), поэтому рост
    «~42 КБ на сообщение» в jsdom — артефакт измерения, а не утечка. Проверять
    память в реальном Chrome: `Performance.getMetrics` (`JSHeapUsedSize`,
    `JSEventListeners`) на загруженной панели. Контрольная точка: 600 сообщений
    в ленте → 1,7 МБ JS-кучи, слушатели 323 и не растут.

---

## Команды проверки

```bash
npm run build:protocol       # пакет контракта (нужен до tsc из src/)
npm run build:core           # контракт + ядро
npm test                     # 656 тестов, включая DOM-смоук панели
npm run lint                 # tsc + гейт панели (базлайн)
npm run lint:media:update    # принять текущие ошибки панели после сдвига строк
node scripts/build-panel.js  # пересборка бандла (склейка)
node scripts/panel-state-migrate.js   # dry-run: что осталось на store
node scripts/panel-load-time-risk.js  # TDZ-риски переносов (цель: hazards: 0)
node scripts/panel-esm-marks.js       # dry-run экспортов/импортов (§3)
node scripts/build-panel-esbuild.js   # shipping-бандл панели (esbuild)
npm run test:builds                   # весь набор тестов по обоим бандлам
node --check media/panel.js  # бандл — валидный standalone JS
```

Критерий любого изменения в панели: `npm test` зелёный, `npm run lint` без новых
ошибок, `media/panel.js` остаётся валидным standalone JS (его дословно копирует
JetBrains). Для правок §3 критерий строже: склеивающий бандл не меняется
(`node scripts/build-panel.js --out …` и diff).
