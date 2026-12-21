# Задачи: подготовка Harbor Agents к мульти-агентной оркестрации

- **ID:** SDD-ORCH-001 / Tasks
- **Связь:** [`spec.md`](spec.md), [`design.md`](design.md)
- **Легенда:** `[ ]` — не сделано; `deps` — зависимости; DoD — критерий
  готовности (что должно быть верно после выполнения).
- **Порядок работ (NFR-02):** для каждого FR сначала воспроизводящий тест
  (red), затем фикс (green). Тесты детерминированные, без сети/реальной
  модели/sleep; новые чистые модули не требуют `vscode` на верхнем уровне.
- **Коммиты (NFR-06):** раздельно по группам ISO / LIFE / DELEG / OBS /
  COORD / CFG; не смешивать зоны в одном коммите.
- **Паритет (NFR-03):** изменения общего слоя `src/`/`packages/`/`media/`
  действуют для VS Code и WebStorm; хост-специфичные правки дублируются в
  `src/agentPanelProvider.ts` и `src/headlessPanelHost.ts`.

## Phase 0 — Фиксация решений и тестовая инфраструктура

- [x] **T-0.1. Подтвердить решения `spec.md` §8 (ADR-1…ADR-6)**
  - deps: нет
  - файлы: [`spec.md`](spec.md) §8, [`design.md`](design.md) ADR-1…6
  - действия: зафиксировать дефолты (`maxConcurrent=4`, `timeoutMs=0`,
    `maxResultChars=16000`, `maxDepth=1`), профиль детских инструментов
    (дети без `suggest_next_steps`/`render_artifact`/`ask_question`/
    `remember`; `update_todo` off до Phase 5; `verify_edits` с собственным
    сетом), формат наблюдаемости через `UiMessageStep`, in-process
    файловые локи, owner-scoped доску, backlog FR-COORD-04/05.
  - DoD: каждый пункт §8 либо подтверждён, либо изменён вместе с
    соответствующим ADR/задачей до начала кода.

- [ ] **T-0.2. Скелет чистых модулей и тестовые хелперы**
  - deps: T-0.1
  - файлы: `src/subagentOrchestration.ts` (новый), `src/subagentCoordinator.ts`
    (новый), `src/workspaceFileLocks.ts` (новый, либо секция координатора),
    `tests/helpers/` (при необходимости)
  - действия: экспортировать будущие чистые API (заглушки/типы), убедиться,
    что они компилируются в `out/` и импортируются тестами без `vscode`
    (по образцу `tests/subagentRoles.test.js`); подготовить фейковую
    детскую сессию (`subscribe`/`prompt`/`abort`/`dispose`) и фейковый
    `ctx.pi`/`deps`-фабрику для `createPiSpawnAgentTool`; изолировать
    настройки в тестах (как `tests/subagents.test.js`).
  - DoD: `npm run compile` зелёный; скелетные тесты импортируют модули;
    новых зависимостей нет.

## Phase 1 — Кластер A: изоляция дочерних сессий (ISO)

Файлы: `src/subagentOrchestration.ts` (или `src/subagentRoles.ts`),
`src/runtime/piTurnRunner.ts`, `src/piTools.ts`, `src/todoStepContext.ts`/
`src/verifyEditsTool.ts` (при необходимости обёрток), `src/piTurnPrompt.ts`,
`src/i18n.ts`. Схема — `design.md` ADR-1, ADR-3, «Кластер A».

- [x] **T-1.1. FR-ISO-01 (H) + FR-ISO-03 (M): детский профиль инструментов**
  - deps: T-0.2
  - дефект/код: `src/runtime/piTurnRunner.ts` (`createLiveSession`:
    `enableTodoTool`, `enableSuggestSteps`, `enableArtifacts`,
    `toolNames` с `ASK_QUESTION_TOOL`, `toolNames`/`extraToolNames`),
    `src/piTools.ts` (`harborPiExtraTools` всегда добавляет `remember`)
  - red-тест: `tests/subagentOrchestration.test.js` —
    `childToolProfile({ parentReadonly: false, modeId: "agent" })` даёт
    `enableTodo/enableSuggestSteps/enableArtifacts/enableAskQuestion/
    enableRemember === false`, `verifyEdits === true`;
    readonly-роль → `readonly: true, allowShell: false`;
    `test-runner` → `readonly: true, allowShell: true`;
    контрактный grep `piTurnRunner.ts`/`piTools.ts` подтверждает, что
    гейты детей идут через профиль, а не только через `readonlyMode`.
  - действия: реализовать `childToolProfile` (ADR-1); в
    `createLiveSession` при `spawnDepth > 0` собирать `toolNames`/
    `extraTools` по профилю (убрать `update_todo`, `suggest_next_steps`,
    `render_artifact`, `ask_question`, `remember`; `verify_edits` оставить);
    в `harborPiExtraTools` добавить флаг/фильтр для `remember` без
    изменения корневого поведения; корневые гейты не менять.
  - DoD: red-тест зелёный; существующие `tests/piTools.test.js`,
    `tests/piPlanGate.test.js`, `tests/piWebAndQuestionTools.test.js`,
    `tests/subagentRoles.test.js` зелёные; ребёнок в Agent/Plan/Ask не
    получает UX-инструментов.

- [x] **T-1.2. FR-ISO-02 (H): ALS-изоляция детского запуска**
  - deps: T-0.2
  - дефект/код: `src/runtime/piTurnRunner.ts` (`createPiSpawnAgentTool`:
    `child.session.prompt(task)` внутри ALS родителя; `runPiAgentTurn`
    оборачивает в `withTodoStepEmitter`/`withTurnEditedPaths`),
    `src/todoStepContext.ts`, `src/verifyEditsTool.ts`,
    `src/turnScopedValue.ts`
  - red-тест: `tests/childScope.test.js` — внутри
    `withTodoStepEmitter(parentEmit, () => withTurnEditedPaths(parentSet,
    () => withChildTurnScope("sub-1", childEmit, async () => {
    emitTodoStep(...); noteTurnEditedPath("child.ts"); })))`
    `parentEmit` и `parentSet` не изменились, `childEmit`/детский сет —
    изменились; `getTurnEditedPaths()` внутри ребёнка не видит пути
    родителя и наоборот.
  - действия: реализовать `withChildTurnScope(agentId, emitChildStep, fn)`
    (или эквивалент на существующих примитивах: свой
    `withTodoStepEmitter`, `withTurnEditedPaths(new Set())`,
    `withInspectableImages([])`), обернуть вызов `child.session.prompt` в
    `createPiSpawnAgentTool`; в Phase 1 детский `update_todo` выключен
    (T-1.1), но обёртка обязательна как страховка и для Phase 5.
  - DoD: red-тест зелёный; корневой ход не изменил поведение плана/
    подсказок/`verify_edits` (`tests/piTools.test.js`,
    `tests/suggestNextSteps.test.js` и профильные тесты зелёные).

## Phase 2 — Кластер B1: реестр, лимиты, отмена (LIFE)

Файлы: `src/subagentCoordinator.ts`, `src/runtime/piTurnRunner.ts`,
`src/runtime/chatSessions.ts`, `src/runtime/piSessionRetention.ts`,
`src/config.ts`, `package.json`, `src/settingsPayload.ts`,
`src/vscodeHeadlessStub.ts`, `src/agentPanelProvider.ts` (saveSettings),
`src/headlessPanelHost.ts` (saveSettings). Схема — `design.md` ADR-2,
«Кластер B», таблица настроек.

- [x] **T-2.1. FR-LIFE-01 (H): реестр активных субагентов и каскадная отмена**
  - deps: T-0.2
  - red-тест: `tests/subagentCoordinator.test.js` — `register` выдаёт
    `agentId`, `list(chatId)` содержит запись; `unregister` удаляет;
    `abortAll(chatId)` вызывает `abort()` всех активных этого чата;
    `abort(chatId, agentId)` — только одного; записи других чатов не
    затронуты.
  - действия: реализовать реестр в `SubagentCoordinator`; в
    `createPiSpawnAgentTool.execute` регистрировать ребёнка и удалять в
    `finally`; подключить `abortChatSubagents(chatId)`/`abortAll` в
    обработку отмены родителя (`signal`), сброса/пересоздания/удаления/
    eviction чата (`chatSessions.ts`, `piSessionRetention.ts`, хосты —
    найти все точки жизненного цикла чата и продублировать по паритету).
  - DoD: red-тест зелёный; контрактный тест подтверждает вызовы
    `abortAll`/`abortChatSubagents` из точек сброса/удаления/eviction
    обоих хостов; существующие тесты ретеншна зелёные.

- [x] **T-2.2. FR-LIFE-02 (H): лимит параллелизма и FIFO-очередь**
  - deps: T-2.1
  - red-тест: `tests/subagentCoordinator.test.js` — при `maxConcurrent=2`
    третий `acquireSlot` не резолвится, пока не вызван release; release
    будит ожидающих в порядке FIFO; `AbortSignal` снимает ожидающего с
    причиной aborted; повторный release безопасен.
  - действия: реализовать семафор/очередь на чат в координаторе;
    подключить в `createPiSpawnAgentTool.execute` до создания сессии
    (ожидание слота abort-aware); освобождать слот в `finally`.
  - DoD: red-тест зелёный; при отмене/ошибке слот не теряется.

- [x] **T-2.3. FR-LIFE-03 (M) + FR-LIFE-04 (M) + FR-LIFE-05 (M): таймаут, лимит результата, ошибки**
  - deps: T-2.2
  - red-тест: `tests/subagentSpawn.test.js` (фейковая детская сессия через
    `deps`): `timeoutMs` → `child.session.abort` вызван, результат с
    префиксом `Субагент ошибка:`/`Sub-agent error:`, запись реестра
    удалена, слот свободен; `clampResultText`/результат длиннее
    `maxResultChars` обрезан с `…[truncated]` и в тексте, и в `details`;
    исключение `prompt` → текст ошибки с префиксом, `dispose` вызван;
    пустой ответ → `(sub-agent returned no text)`.
  - действия: `clampResultText` (чистая), таймер таймаута с `AbortController`
    и очисткой в `finally`, catch ошибок/отмены, единый формат `details`
    (FR-DELEG-03: `agentId`, `name`, `role`, `status`, `durationMs`,
    `outputTokens` — или текст + метаданные в step-событиях по design
    ADR-4; зафиксировать в тесте).
  - DoD: red-тесты зелёные; `finally` гарантирует `dispose`, очистку
    таймера, реестра и слота при любом исходе.

- [x] **T-2.4. FR-CFG-01 (H): настройки лимитов в конфиге и обоих хостах**
  - deps: T-2.2
  - red-тест: `tests/subagents.test.js` — `package.json`
    `contributes.configuration` объявляет ключи с дефолтами/clamp'ами;
    `getConfig().subagents` возвращает дефолты и clamp'ы
    (`maxConcurrent: 4`, `timeoutMs: 0`, `maxResultChars: 16000`,
    `maxDepth: 1`), нечисловые значения → дефолт;
    `settingsPayload`/`vscodeHeadlessStub` содержат новые поля/маппинги;
    `agentPanelProvider.ts`/`headlessPanelHost.ts` обрабатывают новые
    ключи при сохранении настроек (контрактные проверки).
  - действия: `config.ts` тип + чтение/clamp; `package.json` contributes;
    `settingsPayload.ts` тип + сборка; `vscodeHeadlessStub.ts` маппинг;
    обработчики saveSettings в обоих хостах.
  - DoD: red-тест зелёный; тесты настроек/панели зелёные.

## Phase 3 — Кластер B2: управляемая делегация (DELEG)

Файлы: `src/runtime/piTurnRunner.ts`, `src/i18n.ts`, `src/subagentRoles.ts`,
`tests/piSpawnAgent.test.js`, `tests/piInstructions.test.js`,
`tests/subagents.test.js`.

- [x] **T-3.1. FR-DELEG-01 (M): имя и идентификатор агента**
  - deps: T-2.3
  - red-тест: `tests/piSpawnAgent.test.js`/`tests/subagentSpawn.test.js` —
    `spawn_agent` схема принимает `name` (optional, строка);
    `name` очищается (`trim`, 1…40, без управляющих символов), пустое →
    `<role || "subagent">#<seq>`; результат/`details` содержат `agentId`,
    `name`, `role`.
  - действия: расширить `parameters.properties` и обработку `name`;
    подключить генерацию имени/`agentId` из координатора; обновить
    панельный человекочитаемый лейбл (в рамках OBS-04/T-4.3 — имя/роль в
    карточке).
  - DoD: red-тест зелёный; описание инструмента отражает `name`.

- [x] **T-3.2. FR-DELEG-02 (M): настраиваемая глубина вложенности**
  - deps: T-2.4
  - red-тест: `tests/subagents.test.js`/`tests/piInstructions.test.js` —
    при `maxDepth = 1` поведение прежнее (ребёнок не получает
    `spawn_agent`), при `maxDepth = 2` ребёнок на глубине 1 получает
    инструмент, внук на глубине 2 — нет; правила/промпт упоминают лимит;
    изменение `maxDepth` меняет instruction fingerprint.
  - действия: заменить `spawnDepth === 0` в `buildPiAppendPrompt` и
    `createLiveSession` на `spawnDepth < maxDepth` (и
    `spawnAgentEnabled` с учётом `enabled`); обновить текст правил в
    `i18n.ts` (глубина/лимит) так, чтобы fingerprint менялся; обновить
    regex-контракты существующих тестов.
  - DoD: red-тесты зелёные; дефолт 1 сохраняет текущую одноуровневую
    делегацию; `tests/piPlanGate.test.js` (exclude spawn_agent каталога)
    остаётся зелёным.

- [x] **T-3.3. FR-DELEG-03 (L): контракт результата/ошибок и тесты**
  - deps: T-2.3, T-3.1
  - red-тест: `tests/subagentSpawn.test.js` — успех/ошибка/отмена/таймаут
    дают стабильные `status`/`details` (`agentId`, `name`, `role`,
    `durationMs`, `outputTokens`), префиксы ошибок совпадают с тем, что
    срезает панель (`Субагент ошибка:`/`Sub-agent error:`).
  - действия: довести формат `details`/статусов, синхронизировать с
    `09-timeline-tools.js` (`case "spawn_agent"` парсит префиксы ошибок) и
    design ADR-2/ADR-4.
  - DoD: red-тесты зелёные; тест панели на срез префикса зелёный.

## Phase 4 — Кластер C: наблюдаемость и UI (OBS)

Файлы: `src/agentSteps.ts`, `src/runtime/piTurnRunner.ts`,
`packages/harbor-host-protocol/src/index.ts`,
`src/agentPanelProvider.ts` (onStep), `src/headlessPanelHost.ts` (onStep),
`src/toolApproval.ts`, `media/src/panel/09-timeline-tools.js`,
`media/src/panel/01-bootstrap-i18n.js`, при необходимости другие
`media/src/panel/*.js`, `node scripts/build-panel.js`,
`scripts/panel-type-baseline.txt`. Схема — `design.md` ADR-4,
«Кластер C».

- [x] **T-4.1. FR-OBS-03 (M): расширение контрактов шагов и проброс в хостах**
  - deps: T-3.1
  - red-тест: `tests/panelProtocol.test.js` / `tests/agentSteps.test.js` —
    `UiMessageStep`/`AgentStepEvent` принимают опциональные
    `parentToolCallId`, `agentId`, `agentName`, `agentRole`, `agentDepth`,
    `agentUsage`; контрактные тесты `agentPanelProvider.ts` и
    `headlessPanelHost.ts` подтверждают копирование этих полей в
    `UiMessage.step` (оба хоста).
  - действия: добавить поля в `src/agentSteps.ts`,
    `packages/harbor-host-protocol/src/index.ts`, типы `sessionStore` при
    необходимости; расширить `onStep`-обработчики обоих хостов.
  - DoD: red-тесты зелёные; `npm run build:core` (если протокол
    пересобирается) и `tests/panelProtocol.test.js` зелёные.

- [x] **T-4.2. FR-OBS-01 (M) + FR-OBS-02 (M): поток шагов и usage ребёнка**
  - deps: T-4.1, T-1.2
  - red-тест: `tests/subagentSteps.test.js` — фейковая детская сессия
    испускает `tool_execution_start`/`tool_execution_end`/`message_end` с
    usage → `callbacks.onStep` получает события с
    `parentToolCallId = toolCallId spawn_agent`, `agentId`,
    namespaced `stepId = subagent:<agentId>:tool:<toolCallId>`, статусами
    running/done/error и `durationMs`; usage накапливается в
    `agentUsage.outputTokens` события завершения и не вызывает корневой
    `onUsage`.
  - действия: подписать `createPiSpawnAgentTool` на события ребёнка
    (расширить существующий `child.session.subscribe`); собрать usage из
    `message_end`; передать `emitChildStep`/`parentToolCallId`
    (`_toolCallId`) через policy/callbacks; в конце эмитить
    завершение/`agentUsage` и `durationMs`.
  - DoD: red-тест зелёный; отсутствие утечки usage в корневой
    `onUsage`/Context popover подтверждено тестом.

- [x] **T-4.3. FR-OBS-04 (L) + FR-OBS-05 (L): панель, i18n, reload**
  - deps: T-4.2
  - red-тест: `tests/panelSmoke.test.js` — в ленте под `spawn_agent`
    отображаются дочерние шаги/подписи `name`/`role`/usage на ru и en;
    после «reload» (повторный рендер из `UiMessage.step`) шаги на месте;
    `scripts/panel-type-baseline.txt` не вырос.
  - действия: обновить `09-timeline-tools.js` (вложенные/сдвинутые строки
    для шагов с `parentToolCallId`, лейбл роли/имени, usage/длительность),
    добавить i18n-ключи ru/en в `01-bootstrap-i18n.js` (и применение в
    `04-i18n-apply.js` при необходимости); `node scripts/build-panel.js`.
  - DoD: red-тест зелёный; `media/panel.js` пересобран; `npm run
    lint:media` в пределах baseline; ручной smoke в VS Code/WebStorm
    (пункт чек-листа §9.2).

- [x] **T-4.4. FR-LIFE-06 (L): атрибуция и очередь approvals детей**
  - deps: T-3.1
  - red-тест: `tests/toolApproval.test.js` (или новый
    `tests/subagentApproval.test.js`) — запрос подтверждения от ребёнка
    содержит имя/роль агента в тексте; два одновременных запроса одного
    чата не показываются одновременно (второй ждёт завершения первого).
  - действия: опциональный `agentLabel` в `requestHarborToolApproval`,
    FIFO-очередь approvals на чат в координаторе/`toolApproval.ts`;
    прокинуть `agentLabel` из `tool_call`-хука для `spawnDepth > 0`;
    паритет хостов (VS Code modal / WebStorm dialog — оба используют
    `requestHarborToolApproval`).
  - DoD: red-тест зелёный; ручной smoke: подтверждение от ребёнка
    показывает, кто спрашивает; отклонение не ломает ход.

## Phase 5 — Кластер D: координация (COORD)

Файлы: `src/workspaceFileLocks.ts` (или `src/subagentCoordinator.ts`),
`src/runtime/piTurnRunner.ts` (`tool_call`/`tool_execution_end` хуки),
`src/todoTool.ts`, `src/agentSteps.ts`,
`packages/harbor-host-protocol/src/index.ts` (`cancelSubagent`),
`src/agentPanelProvider.ts`/`src/headlessPanelHost.ts`, `media/src/panel/*`,
`docs/architecture.md`. Схема — `design.md` ADR-5, ADR-6, «Кластер D».

- [x] **T-5.1. FR-COORD-01 (M): файловые локи пишущих инструментов**
  - deps: T-2.1
  - red-тест: `tests/workspaceFileLocks.test.js` — `extractWritePaths`
    резолвит относительные пути, нормализует, сортирует и отбрасывает
    не-пишущие инструменты; два владельца на один путь — второй ждёт
    release; разные пути — не блокируют; обратный порядок двух путей —
    без deadlock; abort ожидающего; повторный release безопасен.
  - действия: реализовать локи (ADR-5); подключить в `tool_call`-хук
    `createLiveSession`: после readonly/git/pluginBlock/approvals (чтобы
    отклонённый вызов не держал лок) захватывать пути и запоминать
    release по `toolCallId`; в `pi.on("tool_execution_end")` освобождать
    лок; корень и дети используют общий механизм. Задокументировать
    ограничение (`bash` и межпроцессная запись не покрываются).
  - DoD: red-тесты зелёные; существующие tool-тесты/hooks зелёные;
    `docs/architecture.md` содержит ограничение.

- [x] **T-5.2. FR-COORD-02 (M): общая доска задач с владельцами**
  - deps: T-4.1, T-5.1
  - red-тест: `tests/sharedTaskBoard.test.js` — `update_todo` шаги с
    `owner`; merged-доска сохраняет шаги корня и детей; ребёнок не может
    обновить чужой шаг (ошибка инструмента); событие `todo` содержит
    merged-шаги с owner; корневой `update_todo` работает как раньше при
    выключенной доске.
  - действия: `owner` в `TodoStepItem`/`UiMessageStep.steps`; доска в
    координаторе (`setBoard`/`updateBoard`); owner-scoped `update_todo`
    для детей включается в `createLiveSession`/`childToolProfile` только
    здесь (ADR-1); эмит merged-доски в корневой `onStep`; панель —
    бейдж владельца + i18n, `node scripts/build-panel.js`.
  - DoD: red-тесты зелёные; `tests/subagentOrchestration.test.js`
    обновлён (owner-scoped `update_todo` доступен ребёнку при
    `boardEnabled`); ручной smoke: родитель видит шаги ребёнка.

- [x] **T-5.3. FR-COORD-03 (L): отмена отдельного ребёнка из панели**
  - deps: T-2.1, T-4.3
  - red-тест: `tests/panelProtocol.test.js` — сообщение `cancelSubagent`
    (`chatId`, `agentId`) объявлено в `WebviewToHost`, роутер панели его
    отправляет, хост-обработчики (`agentPanelProvider.ts`,
    `headlessPanelHost.ts`) вызывают `coordinator.abort(chatId, agentId)`;
    панель показывает кнопку только у активного ребёнка.
  - действия: добавить сообщение в протокол (аддитивно), обработчики в
    обоих хостах, кнопку в `09-timeline-tools.js` + i18n ru/en, пересборка
    панели; обновить `scripts/panel-type-baseline.txt` только при
    необходимости (не растёт).
  - DoD: red-тесты зелёные; ручной smoke: отмена одного ребёнка не
    отменяет родителя и других детей.

## Phase 6 — Паритет, приёмка, финализация (CFG)

- [x] **T-6.1. FR-CFG-02 (M): UI настроек новых лимитов**
  - deps: T-2.4
  - red-тест: `tests/panelSmoke.test.js` — поля `maxConcurrent`,
    `timeoutMs`, `maxResultChars`, `maxDepth` рендерятся в Settings →
    Sub-agents с локализованными подписями ru/en, сохраняются через
    `saveSettings` и переживают reload; `npm run lint:media` в пределах
    baseline.
  - действия: `agentPanelProvider.ts`/`headlessPanelHost.ts` (разметка/
    обработка), `media/src/panel/13-settings-persist-modes.js`,
    `02-dom-refs.js`, `04-i18n-apply.js`, `01-bootstrap-i18n.js`;
    `node scripts/build-panel.js`.
  - DoD: red-тест зелёный; ручной smoke в VS Code и WebStorm: значения
    сохраняются и применяются к следующему `spawn_agent`.

- [x] **T-6.2. FR-CFG-03 (M): документация**
  - deps: Phase 1–5
  - файлы: `docs/architecture.md` (Sub-agents, tool loadout, approvals),
    `AGENTS.md` (строки про субагентов/режимы при необходимости),
    `CHANGELOG.md`, [`README.md`](README.md)/[`spec.md`](spec.md) статусы
  - действия: описать лимиты/дефолты, глубину, профиль детских
    инструментов, наблюдаемость, файловые локи и их ограничения, доску
    задач, новые настройки; обновить статус SDD-пакета после реализации.
  - DoD: документация соответствует коду; grep ключей настроек совпадает с
    `package.json`/`config.ts`.

- [x] **T-6.3. FR-CFG-04 (M): полный прогон гейтов и паритет**
  - deps: Phase 1–5
  - команды: `npm run compile`, `npm test`, `npm run lint`,
    `npm run lint:media`, `npm run build:core`, `npm run build:sidecar`
  - действия: прогнать все гейты; паритет VS Code / WebStorm по
    `docs/jetbrains-port.md` (regression gate); проверить, что все
    хост-правки продублированы в `agentPanelProvider.ts` и
    `headlessPanelHost.ts`; `media/panel.js` пересобран.
  - DoD: все гейты зелёные; baseline не вырос; sidecar собирается;
    чекбоксы regression gate отмечены.

- [ ] **T-6.4. Ручной чек-лист приёмки (`spec.md` §9.2)**
  - deps: T-6.3
  - пункты: два `fixer`-ребёнка на разные файлы параллельно; один файл —
    по очереди; `maxConcurrent=2` + 4 вызова → очередь; отмена хода
    отменяет всех детей; таймаут зависшего; `update_todo`/
    `suggest_next_steps` ребёнка не перетирают родительские; вложенные
    шаги/имя/роль/usage под `spawn_agent` и после reload; настройки
    лимитов переживают reload в VS Code и WebStorm.
  - DoD: каждый пункт пройден и записан в отчёт приёмки; для непройденных
    заведён дефект с задачей.

- [ ] **T-6.5. Финализация SDD-пакета**
  - deps: T-6.4
  - действия: обновить статусы `README.md`/`spec.md` (Draft → реализовано),
    закрыть/перенести открытые вопросы §8, проверить трассировку
    «FR → design → задача → тест», отметить DoD ниже.
  - DoD: трассировка актуальна; чек-лист готовности пакета закрыт.

## Трассировка требований

| Требование spec | Реализация (design) | Задачи |
|---|---|---|
| FR-ISO-01, FR-ISO-03 | ADR-1, Кластер A | T-1.1 |
| FR-ISO-02 | ADR-3, Кластер A | T-1.2 |
| FR-LIFE-01, US-3 | ADR-2, Кластер B | T-2.1 |
| FR-LIFE-02, US-1 | ADR-2, Кластер B | T-2.2 |
| FR-LIFE-03/04/05 | ADR-2, Кластер B | T-2.3 |
| FR-LIFE-06 | ADR-4, Кластер C | T-4.4 |
| FR-DELEG-01 | ADR-2/4, Кластер B/C | T-3.1, T-4.3 |
| FR-DELEG-02 | ADR-1, Кластер B | T-3.2 |
| FR-DELEG-03 | ADR-2/4 | T-2.3, T-3.3 |
| FR-OBS-01/02, US-2 | ADR-4, Кластер C | T-4.2 |
| FR-OBS-03 | ADR-4, Кластер C | T-4.1 |
| FR-OBS-04/05, US-2 | ADR-4, Кластер C | T-4.3 |
| FR-COORD-01, US-4 | ADR-5, Кластер D | T-5.1 |
| FR-COORD-02 | ADR-6, Кластер D | T-5.2 |
| FR-COORD-03 | ADR-2/4, Кластер D | T-5.3 |
| FR-COORD-04/05 | Backlog-эскиз design | вне фаз (T-0.1) |
| FR-CFG-01 | Таблица настроек, Кластер E | T-2.4 |
| FR-CFG-02 | Кластер E, Кластер C | T-6.1 |
| FR-CFG-03 | Кластер E | T-6.2 |
| FR-CFG-04, NFR-01…07 | «Тесты», «Совместимость и риски» | T-0.2, T-6.3–T-6.5 |

## Чек-лист готовности пакета (Definition of Done для SDD)

- [ ] Все задачи Phase 0–6 закрыты или явно перенесены с обоснованием.
- [ ] Каждый FR раздела 5 спеки имел воспроизводящий тест до фикса
      (NFR-02); трассировка «FR → дизайн → задача → тест» полная.
- [ ] `npm run compile`, `npm test`, `npm run lint` зелёные; базлайн
      `scripts/panel-type-baseline.txt` не растёт; `media/panel.js`
      пересобран `scripts/build-panel.js`.
- [ ] Паритет VS Code / WebStorm: хост-обработки продублированы,
      `npm run build:sidecar` собирается, regression gate из
      `docs/jetbrains-port.md` пройден.
- [ ] Ручной чек-лист `spec.md` §9.2 пройден и записан.
- [ ] Обратная совместимость: дефолты (`maxDepth=1`, `timeoutMs=0`,
      `maxConcurrent=4`, `maxResultChars=16000`) не ломают существующие
      сценарии; старые `UiMessage` читаются без миграции.
- [ ] Ограничения (in-process локи, `bash`/межпроцессная запись не
      отслеживаются) задокументированы в `docs/architecture.md`.
- [ ] Коммиты раздельно по группам ISO / LIFE / DELEG / OBS / COORD / CFG.
- [ ] Открытые вопросы `spec.md` §8 подтверждены или изменены вместе с
      ADR/задачами; backlog FR-COORD-04/05 явно перенесён.
