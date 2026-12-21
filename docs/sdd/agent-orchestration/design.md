# Design: подготовка Harbor Agents к мульти-агентной оркестрации

Спецификация: [`spec.md`](spec.md) (SDD-ORCH-001). Документ фиксирует
архитектурные решения (ADR) и схему реализации; задачи — `tasks.md`.

## ADR-1. Детский профиль инструментов — явная политика, а не наследование гейтов

**Статус:** предложено 2026-12-21 (T-0.1 — подтвердить).

**Контекст.** В `createLiveSession` (`src/runtime/piTurnRunner.ts`) гейты
`enableTodoTool = harborModeId !== "ask"`, `enableSuggestSteps = enableTodoTool && !readonlyMode`,
`enableArtifacts = enableSuggestSteps` и безусловный `ASK_QUESTION_TOOL` не
учитывают `spawnDepth`. В результате ребёнок в Agent-режиме получает
`update_todo`, `suggest_next_steps`, `render_artifact`, `ask_question`, а
`harborPiExtraTools` вдобавок всегда регистрирует `remember`, `verify_edits`,
`inspect_images`, `http_request`, `code_nav` (пишущие отфильтровываются
`isWriteToolName` при `readonlyMode`).

**Решение.** Ввести чистый модуль `src/subagentOrchestration.ts` (без
`vscode`, тестируется из `out/`):

```ts
export interface ChildToolProfile {
  readonly: boolean;
  allowShell: boolean;
  enableTodo: false;        // до Phase 5; owner-scoped — FR-COORD-02
  enableSuggestSteps: false;
  enableArtifacts: false;
  enableAskQuestion: false;
  enableRemember: false;
  enableVerifyEdits: boolean; // true, с собственным Set путей
  enableInspectImages: boolean;
}

export function childToolProfile(input: {
  parentReadonly: boolean;
  modeId: string;
  role?: string;            // SubagentRoleId
  spawnDepth: number;
  boardEnabled?: boolean;   // Phase 5, FR-COORD-02
}): ChildToolProfile;
```

Правила:

- `readonly = parentReadonly || rolePolicy?.readonly`;
- `allowShell = rolePolicy?.allowShell === true` (или `!readonly` без роли);
- UX/финишные инструменты корня (`suggest_next_steps`, `render_artifact`,
  `ask_question`) детям **никогда** не регистрируются;
- `remember` детям **никогда** не регистрируется (общая память проекта
  меняется только корнем — NFR-07);
- `update_todo` детям не регистрируется до Phase 5; в Phase 5 появляется
  только при `boardEnabled` и работает owner-scoped через координатор
  (ADR-6);
- `verify_edits` остаётся у детей (полезно `fixer`), но с собственным
  `Set` путей (ADR-3);
- `inspect_images` остаётся (дети не имеют vision-вложений, инструмент
  безопасен; описание уже запрещает `spawn_agent` ради vision);
- `spawn_agent` ребёнку регистрируется только при `spawnDepth < maxDepth`
  (FR-DELEG-02).

`createLiveSession` использует профиль в `spawnDepth > 0`; корневая ветка
остаётся прежней (только `spawnAgentEnabled` проверяет `maxDepth`).
`harborPiExtraTools` принимает явный флаг `enableRemember` (или
`extraTools` собираются с фильтром по профилю), чтобы не менять поведение
корня.

**Отклонённые альтернативы.**

| Вариант | Почему отклонён |
|---|---|
| Просто добавить `spawnDepth === 0` к существующим гейтам | Не покрывает `remember`, `ask_question` и будущую owner-scoped доску; политика размазана по `piTurnRunner` и не тестируется отдельно |
| Оставить инструменты, но фильтровать события в `onStep` | Ребёнок всё равно тратит ход на `update_todo`/`ask_question` и может ждать ответа пользователя; модель видит неверный тулсет |

## ADR-2. Координатор субагентов: реестр, семафор, таймаут, лимит результата

**Статус:** предложено 2026-12-21.

**Решение.** Отдельный чистый модуль `src/subagentCoordinator.ts` (без
`vscode`, singleton на процесс хоста; оба хоста — VS Code extension host и
JetBrains sidecar — получают его из общего `src/runtime/piTurnRunner.ts`):

```ts
export interface SubagentEntry {
  agentId: string;           // "sub-<seq>"
  chatId: string;
  name: string;
  role?: string;
  depth: number;
  status: "queued" | "running" | "done" | "error" | "aborted";
  startedAt: number;
  abort: () => void;
}

export class SubagentCoordinator {
  register(entry: Omit<SubagentEntry, "agentId" | "status" | "startedAt">): SubagentEntry;
  update(agentId: string, patch: Partial<Pick<SubagentEntry, "status" | "name" | "role">>): void;
  unregister(agentId: string): void;
  list(chatId: string): SubagentEntry[];
  abort(chatId: string, agentId: string): boolean;
  abortAll(chatId: string): void;
  acquireSlot(chatId: string, maxConcurrent: number, signal?: AbortSignal): Promise<() => void>;
  withTimeout? // реализуется в spawn-инструменте через AbortController + setTimeout
}
```

Поведение:

- **Слоты:** `acquireSlot` — FIFO-очередь на чат; при `active >= maxConcurrent`
  промис ждёт; освобождение слота будит следующего; `signal` (отмена
  родителя) снимает ожидающего и отклоняет с причиной `aborted`; слот
  освобождается идемпотентно (вызов release повторно безопасен).
- **Отмена:** `createPiSpawnAgentTool` регистрирует ребёнка с `abort`,
  который вызывает `child.session.abort?.()`. `abortAll(chatId)` вызывается:
  - в обработчике `AbortSignal` родителя (уже есть `onAbort` в spawn);
  - при сбросе/пересоздании/удалении/eviction чата — в `chatSessions.ts` /
    `piSessionRetention.ts` (экспорт `abortChatSubagents(chatId)` из
    координатора, вызов из точек жизненного цикла обоих хостов, если
    eviction живёт в общем слое).
- **Таймаут:** `timeoutMs > 0` → `setTimeout` вызывает `abort` и помечает
  причину `timeout`; таймер очищается в `finally`.
- **Результат:** `clampResultText(text, maxResultChars)` — чистая функция
  (обрезает и добавляет `\n…[truncated]`), применяется к `content[0].text` и
  `details`.
- **Ошибки:** ошибка/отмена/таймаут `child.session.prompt` ловится; текст
  результата: `Субагент ошибка: <причина>` / `Sub-agent error: <причина>`
  (панель уже срезает эти префиксы при показе ошибки); `details` — объект
  `{ agentId, name, role, status, durationMs, outputTokens, text? }` для
  контракта FR-DELEG-03 (при необходимости `details` остаётся строкой в
  существующих местах — проверить потребителей `details` в `piTurnRunner` и
  тестах; безопасный вариант: `details` — текст, метаданные едут в
  step-событиях).

**Тестируемость.** Координатор не импортирует `vscode` и Pi; тесты в
`tests/subagentCoordinator.test.js` используют фейковые промисы/сигналы.
Спавн-инструмент получает фабрику детской сессии через необязательный
параметр `deps` (по умолчанию `createLiveSession`) — тесты подменяют её
фейком с `subscribe`/`prompt`/`abort`/`dispose` и проверяют реестр,
таймаут, лимит, ошибки без реальной модели.

## ADR-3. ALS-изоляция детского запуска

**Статус:** предложено 2026-12-21.

**Контекст.** `runPiAgentTurn` оборачивает корневой `live.session.prompt` в
`withTodoStepEmitter(...)`, `withTurnEditedPaths(turnEditedPaths, ...)`,
`withInspectableImages(...)`, `withContextBreakdownSink(...)`. Дочерний
`child.session.prompt(task)` вызывается внутри `createPiSpawnAgentTool.execute`
и наследует текущий ALS-стор. `todoStepContext.emitTodoStep` берёт
`emitterAls.getStore() || fallback` — значит `update_todo` /
`suggest_next_steps` ребёнка вызывают корневой `callbacks.onStep` (и
перезаписывают `stepId: "todo-plan"`/`"suggest-next-steps"`).
`noteTurnEditedPath` из `piTools.harborPiExtraTools.onFilesChanged` добавляет
пути ребёнка в родительский `turnEditedPaths`.

**Решение.** В `src/piTools.ts`/`src/runtime/piTurnRunner.ts` ввести обёртку
`withChildTurnScope(agentId, emitChildStep, fn)` (или набор вызовов
существующих примитивов) вокруг `child.session.prompt(task)`:

```ts
await withTodoStepEmitter(
  (step) => emitChildStep(agentId, "todo", step), // в Phase 1 — no-op/child sink
  () => withTurnEditedPaths(new Set<string>(), () =>
    withInspectableImages([], () => child.session.prompt(task)))
);
```

- `emitterAls.getStore()` внутри ребёнка возвращает детский эмиттер —
  родительский `fallback` не используется; в Phase 1 детский `update_todo`
  вообще не зарегистрирован (ADR-1), обёртка нужна как страховка и для
  Phase 5;
- `turnEditedPaths` ребёнка — новый `Set` на запуск; `verify_edits` ребёнка
  видит только его правки, родительский `verify_edits` — только правки
  корня;
- `withInspectableImages([], ...)` — ребёнок не видит vision-вложения
  родителя;
- `withContextBreakdownSink` ребёнку не нужен: расширение
  `harbor.context-breakdown` регистрируется только при `spawnDepth === 0`.

**Тесты.** Чистый тест `tests/childScope.test.js`: запустить
`withTodoStepEmitter(parentEmit, () => withTurnEditedPaths(parentSet, () =>
withChildTurnScope("sub-1", childEmit, async () => { emitTodoStep(...);
noteTurnEditedPath("child.ts"); })))` и убедиться, что `parentEmit`/`parentSet`
не изменились, а `childEmit`/детский сет — изменились (для этого
`withChildTurnScope` должен пробрасывать детский `Set` наружу или
экспортировать геттер; детали реализации — в T-1.2).

## ADR-4. Наблюдаемость через расширение существующих step-событий

**Статус:** предложено 2026-12-21.

**Контекст.** `runPiAgentTurn` подписан только на корневую сессию; шаги
доходят до webview через `callbacks.onStep` → `step`-сообщения хоста
(`packages/harbor-host-protocol/src/index.ts`: `UiMessage`, `UiMessageStep`,
тип `"step"`) и сохраняются в `workspaceState` как `UiMessage.step`.
`createPiSpawnAgentTool` подписан на `message_update` ребёнка только ради
финального текста.

**Решение.** Не вводить новый канал/тип сообщения для шагов (только для
отмены из UI — FR-COORD-03). Расширить **опциональными** полями:

```ts
// src/agentSteps.ts — AgentStepEvent
parentToolCallId?: string;   // toolCallId родительского вызова spawn_agent
agentId?: string;            // "sub-1"
agentName?: string;
agentRole?: string;
agentDepth?: number;
agentUsage?: { outputTokens?: number; durationMs?: number };

// packages/harbor-host-protocol/src/index.ts — UiMessageStep
// те же опциональные поля (аддитивно; версия протокола не ломается)
```

Поток:

```
корневая Pi-сессия
  tool_execution_start(name=spawn_agent, toolCallId=T)
    → onStep(card spawn_agent running)                     [как сейчас]
  createPiSpawnAgentTool.execute:
    coordinator.register + acquireSlot (+ timeout)
    child.session.subscribe:
      tool_execution_start/end  → emitChildStep({ parentToolCallId: T,
          agentId, agentName, agentRole, agentDepth,
          stepId: `subagent:${agentId}:tool:${toolCallId}`,
          kind: "tool", name, argsPreview, status, resultPreview, durationMs })
      message_end(assistant).usage → накопить outputTokens
      message_update(assistant) → финальный текст (как сейчас)
    → onStep завершения spawn_agent done/error + agentUsage/durationMs
  родительский tool_execution_end(name=spawn_agent) → onStep(card done) [как сейчас]
```

- Хосты (`agentPanelProvider.ts` onStep ~4400, `headlessPanelHost.ts`
  onStep ~3152) копируют новые поля в `UiMessage.step` (и в persisted
  историю) — иначе они потеряются при `syncRunChat`/reload.
- `stepId` ребёнка namespaced, чтобы upsert карточек (`findIndex` по
  `stepId`) не конфликтовал между детьми/родителем.
- Usage ребёнка не передаётся в `callbacks.onUsage` корня (Context popover
  и счётчики хода остаются корневыми); показывается на карточке ребёнка/
  spawn-карточке из `agentUsage`.
- `createPiSpawnAgentTool` получает `emitChildStep` и `parentToolCallId`
  через аргумент `execute` (`_toolCallId`) и policy/callback.

**Отклонённые альтернативы.**

| Вариант | Почему отклонён |
|---|---|
| Отдельные сообщения протокола `subagentStep`/`subagentDone` | Требует изменений в обе стороны протокола, роутере панели и обеих хостах ради того же payload; поля в `UiMessageStep` уже персистятся и рендерятся общим механизмом шагов |
| Стримить в ребёнок отдельный `UiMessage`-блок на агента | Ломает текущую модель «один ход — одна лента шагов» и сортировку/группировку таймлайна; вложенные шаги с `parentToolCallId` проще и совместимее |

## ADR-5. In-process файловые блокировки пишущих инструментов

**Статус:** предложено 2026-12-21.

**Контекст.** Pi держит per-session mutation queue, но родитель и дети —
разные сессии; два `fixer`-ребёнка или ребёнок + родитель могут писать один
файл одновременно.

**Решение.** В `src/subagentCoordinator.ts` (или отдельный чистый
`src/workspaceFileLocks.ts`) — таблица локированных путей на процесс:
`Map<workspaceRoot, Map<normalizedPath, LockEntry>>`. API:

```ts
export function extractWritePaths(toolName: string, input: unknown, cwd: string): string[];
export function acquireWorkspaceLocks(input: {
  workspaceRoot: string;
  paths: string[];
  owner: string;             // agentId || "main"
  signal?: AbortSignal;
}): Promise<() => void>;
```

- `extractWritePaths` — чистая функция: для `edit`/`write`/`apply_patch`/
  `rename_symbol` (и `createPluginTool` с path-полем, если применимо) берёт
  `path`/`file_path`/`paths`/`oldPath`/`newPath`, резолвит относительно
  `cwd`, нормализует `path.resolve` (и `toLowerCase` на win32), дедуплицирует;
  сортирует перед захватом (deadlock-free).
- Хук `tool_call` в `createLiveSession` (уже есть в `piTurnRunner.ts`):
  после readonly/git/plugin-block проверок и **до** approvals (или после
  approvals — решение: после approvals, чтобы отклонённый вызов не держал
  лок) выполняет `await acquireWorkspaceLocks(...)` и сохраняет release в
  `Map<toolCallId, release>`. Ожидание прерывается по `signal`/отмене хода.
- `tool_execution_end` в том же хуке (`pi.on("tool_execution_end", ...)`,
  событие уже слушается для plugin hooks) вызывает release по `toolCallId`
  (id есть в обоих событиях Pi SDK — см.
  `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`).
- `bash` не блокируется (нельзя надёжно извлечь пути из команды);
  ограничение документируется в `docs/architecture.md` и `fixer`-брифе.
- Межпроцессная координация (два окна IDE / IDE + sidecar) — вне scope:
  каждый процесс видит только свои сессии.

**Тесты.** `tests/workspaceFileLocks.test.js`: два владельца на один путь —
второй ждёт; разные пути — параллельно; обратный порядок двух путей — нет
deadlock; abort ожидающего; release идемпотентен; `extractWritePaths`
нормализует относительные пути и отбрасывает не-пишущие инструменты.

## ADR-6. Общая доска задач с владельцами (Phase 5)

**Статус:** предложено 2026-12-21.

**Контекст.** `update_todo` (`src/todoTool.ts`) — один инструмент и
стабильный `stepId: "todo-plan"` на ход; `emitTodoStep` пишет в эмиттер
родителя. Для оркестрации корню нужно видеть шаги детей и назначать им
работу, не позволяя детям перетирать чужой план.

**Решение.**

- `TodoStepItem` (`src/agentSteps.ts`, `UiMessageStep.steps`) получает
  опциональное `owner?: string` (`"main"` — шаги корня, `agentId` — шаги
  ребёнка); панель рисует бейдж владельца (i18n ru/en).
- Координатор хранит merged-доску на чат: `setBoard(chatId, steps)` /
  `updateBoard(chatId, agentId, steps)`. Корень заменяет свои шаги
  (`owner === "main"`), сохраняя шаги детей; ребёнок может обновлять только
  шаги с `owner === agentId`, попытка тронуть чужие — ошибка инструмента
  с понятным текстом.
- Детский `update_todo` регистрируется в `createLiveSession` только при
  `spawnDepth > 0 && boardEnabled` (см. ADR-1); его `execute` получает
  контекст `agentId` и вызывает `updateBoard`; событие `todo` эмитится в
  **корневой** эмиттер (через `emitChildStep`/родительский callback) с
  merged-шагами — карточка плана в панели обновляется в реальном времени.
- Родительский `update_todo` при включённой доске тоже проходит через
  `setBoard` с `owner: "main"`.

**Тесты.** `tests/sharedTaskBoard.test.js`: ребёнок не может обновить чужие
шаги; merged-доска сохраняет шаги обоих; событие содержит owner.

## Схема прохождения задачи через оркестратор

```
модель (root)
  │  batch tool_calls: [spawn_agent(T1, name="api", role="fixer"),
  │                     spawn_agent(T2, name="tests", role="test-runner")]
  ▼
createPiSpawnAgentTool (T1/T2, параллельно)
  ├─ валидация task/name/role; childToolProfile(...)            [ADR-1]
  ├─ coordinator.acquireSlot(chatId, maxConcurrent, signal)     [ADR-2]
  ├─ coordinator.register({agentId, name, role, depth, abort})
  ├─ timeoutMs → AbortController                                [ADR-2]
  ├─ createLiveSession(depth+1): toolNames по профилю,
  │     spawn_agent только при depth < maxDepth                 [ADR-1]
  ├─ child.session.prompt(task) внутри
  │     withChildTurnScope(agentId, ...)                        [ADR-3]
  │     ├─ tool_call hook: readonly/git/pluginBlock →
  │     │     approvals → acquireWorkspaceLocks(paths)          [ADR-5]
  │     ├─ tool_execution_end → release lock, emitChildStep     [ADR-4/5]
  │     └─ message_end usage → накопление outputTokens
  ├─ clampResultText(maxResultChars); errors → префикс          [ADR-2]
  └─ finally: unregister, release slot, clearTimeout, dispose
  ▼
root onStep: spawn-карточка + вложенные шаги детей (parentToolCallId,
agentId/role/depth/usage) → panel/host/persistence                 [ADR-4]
```

## Кластеры изменений

### Кластер A — ISO: изоляция (FR-ISO-01…03)

Файлы: `src/subagentOrchestration.ts` (новый или расширение
`src/subagentRoles.ts`), `src/piTools.ts`, `src/runtime/piTurnRunner.ts`,
`src/piTurnPrompt.ts`/`src/i18n.ts` (если текст правил меняется), тесты
`tests/subagentOrchestration.test.js`, `tests/childScope.test.js`.

1. `childToolProfile(...)` — чистая функция (ADR-1) и её подключение в
   `createLiveSession`: `enableTodoTool`, `enableSuggestSteps`,
   `enableArtifacts`, `ASK_QUESTION_TOOL`, `remember`, `verify_edits` для
   `spawnDepth > 0`; `coreToolNames`/`extraToolNames`/`toolNames` собираются
   по профилю.
2. `withChildTurnScope` (ADR-3) вокруг `child.session.prompt(task)` в
   `createPiSpawnAgentTool`.
3. `harborPiExtraTools` — флаг `enableRemember`/фильтр профиля, корневое
   поведение без изменений.

### Кластер B — LIFE/DELEG: координатор, лимиты, имена, глубина (FR-LIFE-01…05, FR-DELEG-01…03)

Файлы: `src/subagentCoordinator.ts` (новый), `src/runtime/piTurnRunner.ts`
(`createPiSpawnAgentTool`, `createLiveSession`, `buildPiAppendPrompt`),
`src/runtime/chatSessions.ts` / `src/runtime/piSessionRetention.ts`
(`abortChatSubagents`), `src/config.ts`, `package.json`,
`src/settingsPayload.ts`, `src/vscodeHeadlessStub.ts`, хосты сохранения
настроек, `src/i18n.ts`.

1. Координатор (ADR-2) с реестром/семафором/отменой; подключение в спавн и
   каскадную отмену из `chatSessions.ts` / `piSessionRetention.ts` /
   `resetSession` (проверить, где живёт сброс сессии чата в обоих хостах).
2. Таймаут, лимит результата, перехват ошибок/отмены, `agentId`/`name`,
   валидация имени, `details`/статус.
3. `maxDepth`: `spawnAgentEnabled = enabled && spawnDepth < maxDepth` в
   `buildPiAppendPrompt` и `createLiveSession`; текст правил в `i18n.ts`
   содержит глубину/лимит (это меняет instruction fingerprint — сессия
   пересоздаётся при изменении настройки); обновить `tests/subagents.test.js`
   и `tests/piInstructions.test.js` (там есть regex-контракт на
   `spawnDepth === 0` — заменить на `spawnDepth < maxDepth`/новый гейт).

### Кластер C — OBS: наблюдаемость и панель (FR-OBS-01…05, FR-LIFE-06)

Файлы: `src/agentSteps.ts`, `src/runtime/piTurnRunner.ts` (подписка на
события ребёнка, `emitChildStep`, usage), `packages/harbor-host-protocol/src/index.ts`,
`src/agentPanelProvider.ts` (onStep-копирование полей),
`src/headlessPanelHost.ts` (то же), `src/sessionStore.ts` (если типы шага
дублируются), `src/toolApproval.ts` (атрибуция/очередь approvals),
`media/src/panel/09-timeline-tools.js`, `01-bootstrap-i18n.js`,
`04-i18n-apply.js`/DOM-модули при необходимости, сборка
`node scripts/build-panel.js`, `scripts/panel-type-baseline.txt` (не
растёт).

1. Поля `parentToolCallId`/`agentId`/`agentName`/`agentRole`/`agentDepth`/
   `agentUsage` в `AgentStepEvent` и `UiMessageStep`; проброс в обоих хостах.
2. Подписка на `tool_execution_start`/`tool_execution_end` ребёнка в
   `createPiSpawnAgentTool`, namespaced `stepId`, накопление usage из
   `message_end`.
3. Панель: вложенные/сдвинутые строки под `spawn_agent` (визуально внутри
   группы или с классом `is-subagent`), подпись `name`/`role`/usage,
   i18n-ключи ru/en.
4. Approvals: `requestHarborToolApproval` принимает опциональный
   `agentLabel` и показывает его в тексте подтверждения; очередь на чат
   (простая FIFO-обёртка вокруг вызова), чтобы модалки не наслаивались.

### Кластер D — COORD: локи, доска, отмена из UI (FR-COORD-01…03)

Файлы: `src/workspaceFileLocks.ts` (новый чистый) или секция
`src/subagentCoordinator.ts`, `src/runtime/piTurnRunner.ts` (`tool_call`/
`tool_execution_end` хуки), `src/todoTool.ts`, `src/agentSteps.ts`,
`packages/harbor-host-protocol/src/index.ts` (`cancelSubagent`),
`src/agentPanelProvider.ts`/`src/headlessPanelHost.ts` (обработчики),
`media/src/panel/09-timeline-tools.js`/роутер панели, i18n, тесты
`tests/workspaceFileLocks.test.js`, `tests/sharedTaskBoard.test.js`,
`tests/panelProtocol.test.js`.

1. Файловые локи (ADR-5) на всех сессиях воркспейса (корень + дети).
2. Owner-scoped доска задач (ADR-6) и возврат `update_todo` детям в
   owner-scoped режиме.
3. Отмена отдельного ребёнка: WebviewToHost `cancelSubagent { chatId, agentId }`
   (аддитивно, `tests/panelProtocol.test.js` — обе стороны), кнопка на
   карточке активного ребёнка/`spawn_agent`, вызов
   `coordinator.abort(chatId, agentId)` в хостах.

### Кластер E — CFG: настройки, UI, документация (FR-CFG-01…04)

Файлы: `package.json`, `src/config.ts`, `src/settingsPayload.ts`,
`src/vscodeHeadlessStub.ts`, `src/agentPanelProvider.ts` (saveSettings +
разметка настроек), `src/headlessPanelHost.ts` (saveSettings),
`media/src/panel/13-settings-persist-modes.js`, `02-dom-refs.js`,
`04-i18n-apply.js`, `01-bootstrap-i18n.js`, `docs/architecture.md`,
`AGENTS.md` (при необходимости), `CHANGELOG.md`.

## Настройки (контракт FR-CFG-01)

| Ключ VS Code | Поле payload (`settingsPayload.ts`) | Тип | Default | Clamp | Чтение |
|---|---|---|---|---|---|
| `agentPanel.subagents.enabled` (есть) | `subagentsEnabled` | boolean | `true` | — | `config.subagents.enabled` |
| `agentPanel.subagents.maxConcurrent` | `subagentsMaxConcurrent` | number | `4` | `1…16` | `Math.min(16, Math.max(1, Math.floor(v)))`, нечисловое → default |
| `agentPanel.subagents.timeoutMs` | `subagentsTimeoutMs` | number | `0` | `0…3_600_000` | `Math.max(0, Math.min(3_600_000, Math.floor(v)))` |
| `agentPanel.subagents.maxResultChars` | `subagentsMaxResultChars` | number | `16000` | `1_000…200_000` | такой же clamp |
| `agentPanel.subagents.maxDepth` | `subagentsMaxDepth` | number | `1` | `1…2` | такой же clamp |

`vscodeHeadlessStub.ts` — добавить обратные маппинги ключей
(`subagents.maxConcurrent` → поля `settingsPayload`), как для
`subagents.enabled`. `settingsPayload.ts` — тип `Settings` + сборка из
`getConfig()`. Хосты: `saveSettings` принимают новые flat-поля и пишут в
`vscode.ConfigurationTarget`; `config.ts` читает `cfg.get<number>(...)`.
UI: числовые поля в Settings → Sub-agents с подписями/подсказками ru/en;
`13-settings-persist-modes.js` читает/пишет значения, `04-i18n-apply.js`
локализует.

## Тесты (red → green)

| Кластер / FR | Файл теста | Что проверяется |
|---|---|---|
| ISO-01/03 | `tests/subagentOrchestration.test.js` | `childToolProfile`: дети не получают `suggest_next_steps`/`render_artifact`/`ask_question`/`remember`; `update_todo` off до Phase 5 (в Phase 5 — owner-scoped on); роли readonly/shell; контрактный grep `piTurnRunner.ts` на использование профиля |
| ISO-02 | `tests/childScope.test.js` | `withChildTurnScope`: дочерний `emitTodoStep`/`noteTurnEditedPath` не трогают родительские emitter/`Set`, и наоборот |
| LIFE-01/02 | `tests/subagentCoordinator.test.js` | реестр (register/list/abort/unregister), FIFO-очередь слотов, abort ожидающего, идемпотентный release, `abortAll`, timeout-причина |
| LIFE-03/04/05, DELEG-01/03 | `tests/subagentSpawn.test.js` (или расширение `tests/piSpawnAgent.test.js`) | фейковая детская сессия через `deps`: имя/agentId, таймаут → abort, ограничение результата, ошибка → префикс, `finally` чистит реестр/слот/`dispose`, usage/длительность |
| DELEG-02 | `tests/subagents.test.js`, `tests/piInstructions.test.js` | `maxDepth` в `getConfig`/package.json; гейт `spawnDepth < maxDepth`; правила/fingerprint; дефолт 1 сохраняет одноуровневость |
| OBS-01/02 | `tests/subagentSteps.test.js` | фейковые события ребёнка → `onStep`-события с `parentToolCallId`/`agentId`/namespaced `stepId`/`agentUsage`; usage не уходит в корневой `onUsage` |
| OBS-03/05 | `tests/panelProtocol.test.js`, `tests/panelSmoke.test.js`, `npm run lint:media` | поля `UiMessageStep` аддитивны; хост-копирование в `agentPanelProvider.ts`/`headlessPanelHost.ts` (контрактные проверки); панель рендерит подписи ru/en; бейзлайн не растёт |
| COORD-01 | `tests/workspaceFileLocks.test.js` | захват/ожидание/abort/сортировка путей/`extractWritePaths`; release идемпотентен |
| COORD-02 | `tests/sharedTaskBoard.test.js` | merged-доска, owner-scoped update, запрет чужих шагов, событие с owner |
| COORD-03 | `tests/panelProtocol.test.js` | сообщение `cancelSubagent` в обеих сторонах контракта; хост вызывает `coordinator.abort` |
| CFG-01/02 | `tests/subagents.test.js`, `tests/panelSmoke.test.js` | дефолты/clamp в `getConfig`, package.json contributes, `settingsPayload`/`vscodeHeadlessStub` паритет, UI-поля и persist |

## Совместимость и риски

- Дефолты (`maxDepth = 1`, `timeoutMs = 0`, `maxConcurrent = 4`,
  `maxResultChars = 16000`) сохраняют текущее поведение одиночного и
  параллельного `spawn_agent`; существующие настройки и сессии не ломаются.
- Существующие тесты `tests/subagents.test.js` и
  `tests/piInstructions.test.js` содержат regex-контракт на
  `spawnDepth === 0` — задача T-2.4 обновляет их вместе с кодом.
- `UiMessageStep` расширяется только опциональными полями; старые записи в
  `workspaceState` читаются без миграции.
- Межпроцессная координация и `bash`-запись не покрываются — ограничения
  фиксируются в `docs/architecture.md`, чтобы не создавать ложного чувства
  защиты.

## Backlog-эскиз (FR-COORD-04/05, не реализуется в этом пакете)

- **Межагентные сообщения/blackboard:** неблокирующий `spawn_agent`
  (`async: true`) с `agentId`, инструменты `wait_agent`, `send_message`,
  `check_messages`; mailbox в координаторе per chat; события дочерних
  сообщений через `onStep`/панель. Отдельный SDD-пакет после стабилизации
  реестра/наблюдаемости.
- **Кастомные роли и модель на роль:** загрузчик ролей из
  `<workspace>/.harbor/agents/*.md` (frontmatter) или вклада плагинов;
  поле `model` в политике роли → выбор модели в `createLiveSession`;
  тесты валидации/приоритета встроенные vs пользовательские.
