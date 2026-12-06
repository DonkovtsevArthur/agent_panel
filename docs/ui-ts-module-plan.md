# План: TypeScript + разбивка UI на модули

Статус: в работе (фазы 0–1 выполнены, проверены). Дата: 2026-07.

## Зачем

UI-панель (`media/src/panel/`) — ~25 000 строк vanilla JS без type-checking и с
поведением, которое проверяют только grep-тесты по тексту бандла. Это главная
поверхность риска: любая правка может сломать VS Code, WebStorm и Figma-бандл
сразу, а компилятор об этом не скажет. План закрывает две дыры — типы и явные
модули — **без смены стека** (никаких фреймворков и Rust).

## Исходные данные (проверено)

- 24 модуля, ~25 000 строк, один общий IIFE: `01-bootstrap-i18n.js` открывает
  скобку, порядок модулей в `scripts/build-panel.js` (`MODULES`) критичен.
- Общее состояние — 310 top-level объявлений в `02-dom-refs.js` (DOM-рефы +
  `let`-состояние), видимых всем модулям через IIFE-скоуп.
- Вход — один `switch (msg.type)` с десятками `case` в `20-message-router.js`;
  наружу — ~111 точек `postMessage`. Хост принимает сообщения в 3 местах
  (`src/agentPanelProvider.ts`, `onDidReceiveMessage`).
- Жёсткие ограничения:
  - 11 тестов в `tests/*.test.js` grep-ают собранный `media/panel.js` по точному
    тексту (`function name(`, точные вызовы, CSS-классы);
  - JetBrains копирует `media/panel.js` дословно одним `<script src>`
    (`jetbrains/.../HarborWebviewHtml.kt`);
  - сборка сознательно plain-конкатенация (не bundler) именно ради этих двух
    пунктов;
  - Figma-бандл (`media/src/panel-figma/`) — отдельный cut, в план не входит;
  - CSP webview — nonce-based (`script-src 'nonce-...'`), inline-скрипты запрещены.

## Целевая архитектура

```
media/src/panel/
  types/         protocol.ts (union host→panel, panel→host), domain.ts (UiMessage, AgentsStoreV2, Settings…)
  bridge/        host.ts — типизированная обёртка postMessage
  state/         uiRefs.ts | composerState.ts | settingsState.ts | sessionState.ts | feedState.ts
  features/      composer/ feed/ timeline/ settings/ search/ archive/ plan-scm/ pickers/ clipboard/ popover/
  render/        render-utils.ts, message-render.ts
  core/          bootstrap.ts, i18n.ts, notifications.ts, router.ts
  index.ts       единственная точка входа
```

Сборка: **esbuild** (уже в devDependencies) → ровно один `media/panel.js`,
`minify: false`, `keepNames: true` — текст `function name(` сохраняется, поэтому
grep-тесты и verbatim-копирование в JetBrains продолжают работать без изменений.

## Фазы

### Фаза 0 — страховочная сеть (0.5–1 день)

1. `media/tsconfig.json`: `allowJs`, `checkJs`, `noEmit`; строгость включаем
   постепенно.
2. Базлайн ошибок зафиксировать списком, не чинить всё разом.
3. `npm run lint` расширить на `media/` — обязательный гейт.

Критерий готовности: сборка идентична текущей, ничего не сломано.

### Фаза 1 — типы протокола (1–2 дня, максимальная отдача)

1. `media/src/panel/types/protocol.ts`: дискриминированные union по всем `case`
   из `20-message-router.js` (host→panel) и всем `host.postMessage(...)`
   вызовам (panel→host).
2. Общий тип вынести в `packages/harbor-host-protocol` (там уже есть
   `protocol.ts`) — хост и UI говорят об одном типе.
3. `switch` по `msg.type` становится exhaustive — компилятор ловит пропущенные
   и лишние сообщения.

Критерий готовности: `tsc` ловит рассинхрон хост↔панель на уровне типов.

### Фаза 2 — типизация + тесты ядра рендера (2–3 дня)

1. JSDoc/TS для `16-render-utils`, `17-message-render`, `21-feed-ux`,
   `08-scroll-and-turns`.
2. Выделить чистые функции (препроцесс markdown, парсинг citation-fence,
   time-separators, сворачивание длинных сообщений) и покрыть поведенческими
   тестами через `node --test`.
3. Соответствующие grep-тесты точечно перевести на поведенческие — только после
   ручной проверки, что поведение не изменилось.

Критерий готовности: ядро рендера типизировано, логика покрыта реальными
тестами.

### Фаза 3 — раскрутка общего состояния (3–5 дней)

1. `02-dom-refs` → доменные store-модули с явными импортами/экспортами.
2. Миграция модуль за модулем: сначала leaf (`03`, `04`, `06`), потом средние,
   в конце тяжёлые (`09`, `11`, `18`, `19`).
3. Порядок файлов перестаёт что-либо значить.

Критерий готовности: нет неиспользуемых глобалов, каждый модуль — изолированный
ES-модуль.

### Фаза 4 — сборка на esbuild (1 день + буфер на регресс)

1. `scripts/build-panel.js` → esbuild-бандл (один файл, без минификации,
   `keepNames`).
2. Прогон: `npm test` (все 11 grep-тестов), ручной smoke в VS Code + WebStorm,
   сравнение размера бандла.
3. Старый конкатенационный путь держим до прохождения регресса, потом удаляем.

Критерий готовности: тесты зелёные, панель работает в обоих IDE.

### Фаза 5 — непрерывная (правило «дедушкиного ножа»)

Каждый файл, который трогает агент/разработчик, уходит в TS с типами к
затронутым функциям. Без отдельного проекта миграции.

## Риски и митигации

| Риск | Митигация |
|---|---|
| esbuild меняет текст → падают grep-тесты | `minify: false` + `keepNames`; править тесты точечно и только после подтверждения, что поведение не изменилось |
| Копия для JetBrains ломается | бандл остаётся одним `media/panel.js`, формат не меняется |
| Скрытая порядко-зависимость при раскрутке IIFE | миграция по одному модулю + smoke после каждого шага |
| Слом parity VS Code ↔ WebStorm | изменения в `media/` общие по определению; после фаз 3–4 — обязательный VS Code regression gate (`docs/vscode-regression-gate.md`) |
| Figma-бандл | вне плана, не затрагивается |

## Оценка

- фазы 0–2 ≈ одна неделя;
- фазы 3–4 ≈ 1–2 недели;
- фаза 5 — фоново, правилом при любой правке.

## Прогресс

### Фаза 0 — страховочная сеть ✅ (выполнена)

- `media/tsconfig.json`: `allowJs` + `checkJs` + `noEmit`, строгость выключена
  по флагам (включается по одному вместе с чисткой базлайна).
- Проверять приходится **собранный бандл**, а не исходники: модули — фрагменты
  одного IIFE (`01-bootstrap-i18n.js` открывает скобку) и поодиночке не
  парсятся. `scripts/typecheck-panel.js` запускает сборку, гоняет `tsc` по
  `media/panel.js` и отображает каждую ошибку обратно в модуль и строку
  (конкатенация дословная — отображение точное и проверяется перед гонкой).
- Базлайн: `scripts/panel-type-baseline.txt` — **432** известные ошибки,
  ключ `file(line,col): TSnnnn` без текста сообщения (обновление TS не ломает
  гейт). Новая ошибка = падение; `npm run lint:media:update` принимает текущие.
- Гейт: `npm run lint` = `tsc --noEmit && npm run lint:media`. Проверено: сборка
  `media/panel.js` байт-в-байт не изменилась, храповик ловит новую ошибку и
  показывает строку модуля.

### Фаза 1 — типы протокола ✅ (выполнена полностью)

- Инвентаризация фактического словаря: 55 `case` в `20-message-router.js` и
  **69** типов в 108 вызовах `host.postMessage(...)` (включая payload,
  собираемый в переменную).
- Контракт дополнен **19** недостающими сообщениями в
  `packages/harbor-host-protocol/src/index.ts`: 11 в `WebviewToHost`
  (`compareCheckpoint`, `restoreCheckpoint`, `duplicateAgent`, `pinAgent`,
  `requestClipboardImage`, `requestLivePlanStatus`, `tddChanged`,
  `promptSuggestionDebug`, `jcefChrome`, `uiRepaint`, `gennadiyLogin`) и 8 в
  `HostToWebview` (`attachUrisEmpty`, `clipboardImageResult`, `settings`,
  `slashCommandsList`, `copySelection`, `livePlanStatus`, `sendAccepted`,
  `cleared`). Только добавления — ничего не удалено.
- `media/src/panel/types/protocol.ts` — единственная точка импорта типов для
  панели, JSDoc через алиас `@panel/*` (имя, а не относительный путь: после
  конкатенации относительный путь резолвился бы от бандла).
- `tests/panelProtocol.test.js` — хранитель контракта в обе стороны: router
  `case` ↔ `HostToWebview`, `host.postMessage` ↔ `WebviewToHost`, с отдельным
  списком `FIGMA_SURFACE_MESSAGES` для Figma-ката. Проверен негативной пробой
  (лишнее сообщение в контракте валит тест и называет его).

- Payload-формы расписаны по доказательствам: как хост собирает каждое
  сообщение (`src/agentPanelProvider.ts`, `src/headlessPanelHost.ts`) и какие
  поля читает панель. Общие снимки вынесены в `UiMessageLike` / `UiModelLike` /
  `UiAgentLike` / `UiStatusLike` / `ChatSurfaceState`; вариант остаётся
  «закрытым», если хост не спредит в него открытый объект.
- `msg` в роутере типизирован как `PanelHostMessage` (= `HostToWebview` без
  четырёх Figma-сообщений — их получает только отдельный бандл
  `media/src/panel-figma/`). Exhaustive-гард — `default`-ветка с JSDoc
  `@type {never}` над `const _unhandled = msg;`. Проверен пробой: добавление
  варианта в контракт без `case` даёт `TS2322: Type '{ type: "zzGuardProbe" }'
  is not assignable to type 'never'` прямо на этой строке.
- Побочный выигрыш: типизация `promptEl` / `chatSearchInput` в `02-dom-refs.js`
  закрыла каскад ошибок в пяти модулях — базлайн сократился **432 → 386**.

- Контракт сведён к одному источнику: `packages/harbor-core/src/protocol.ts`
  держал локальную копию (`{ type: string }`-заглушки) — теперь ре-экспортирует
  `@harbor/host-protocol` (резолюшн через `paths`, чтобы `build:core` остался
  самодостаточным без `npm install`).
- Сведение к реальному контракту сразу нашло **4 рассинхрона в `harbor-core`**:
  `runFailed` шлётся с полем `message`, а панель читает `text` (текст ошибки
  терялся на JetBrains), и `figmaStatus` шлётся с `connected`, а панель читает
  `status` (`FigmaStatusPayload`). Исправлено на отправке.
- В контракт добавлены 3 типа, которые панель шлёт, а VS Code-хост принимает,
  но контракт не объявлял: `slashCommandsRefresh`, `toggleFullscreen`,
  `toolApprovalResult`.
- Дописан роутинг для 4 сообщений, которые шлись в никуда: `turnStep` /
  `turnDelta` / `turnReasoning` — алиасы на `step` / `assistantDelta` /
  `reasoning` (те же обработчики, fallthrough-метки), `fullscreenState` —
  класс `body.harbor-fullscreen` и расширение `--chat-max-width` в
  `media/panel.css`. Проверено: exhaustive-гард зелёный, значит у каждого
  варианта контракта есть `case`.

### Дальше

- `types/domain.ts` (`UiMessage`, `AgentsStoreV2`, `Settings`) — перенос общих
  доменных типов из `src/sessionStore.ts`; логично делать в фазе 3 вместе с
  раскруткой состояния.
- ✅ **Третья копия контракта сведена**: локальный `type WebviewToHost` в
  `src/agentPanelProvider.ts` заменён импортом `@harbor/host-protocol`. Понадобился
  резолюшн на **собранные `.d.ts`** — корневой `rootDir: "src"` не пропускает
  `.ts` из `packages/` на эмите (проверено: TS6059), поэтому добавлен
  `npm run build:protocol`, подключённый в `compile` и `lint`.
- ✅ **`postChat(message: HostToWebview)` типизирован** — 85+ точек отправки
  проверяются контрактом. Это сразу нашло и починило: `ChatSearchRole` в каноне
  был `"any"`, а панель шлёт `"all"`; `tddChanged.tddMode` был `string` при
  фактическом `boolean`; не хватало `send.tddMode` / `send.clientSendId` /
  `openFile.line` / `openPlanMarkdown.keepExisting`; и ещё два сообщения
  `discardStarted` / `discardCancelled`, которые шлись, но не рутились.
- `discardStarted` / `discardCancelled` теперь рутятся в `setBusy(true/false)` —
  SCM-лента не залипает в disabled (см. комментарий хоста в
  `handleDiscardChanges`).

### Дальше

- Дотянуть типы там, где сообщение собирается инкрементально: 6 точек ходят через
  `as HostToWebview` (замыкания `postToRunChat`, `renamed`, `payload`). Это
  осознанная граница — точный тип там требует переписывания сборщиков.
- `types/domain.ts` (`UiMessage`, `AgentsStoreV2`, `Settings`) — вместе с фазой 3.
- Фазы 2–4 по плану без изменений.
