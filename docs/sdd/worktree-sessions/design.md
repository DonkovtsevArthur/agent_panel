# Дизайн: Worktree Sessions

- **ID:** SDD-WT-001
- **Дата:** 2026-12-28
- **Платформы:** VS Code + WebStorm (общий слой + sidecar-хост)
- **Спецификация:** [`spec.md`](spec.md)

## 1. Архитектура (обзор)

```
panel (media/src/panel/*)  ── worktreeAction / worktreeStatusRequest ──┐
                                                                       ▼
  ┌──────────────────────── VS Code host agentPanelProvider.ts ──────────────┐
  │  новые/дублированные чаты, ветки чата → attachWorktree(chatId)           │
  │  runAgentTurn({ ..., workspaceRoot: chatWorktreePath })                  │
  │  restore/compare checkpoint, review/commit — cwd из привязки чата        │
  └──────────────────────────────────────────────────────────────────────────┘
  ┌──────────────────────── JetBrains sidecar headlessPanelHost.ts ──────────┐
  │  те же вызовы общего слоя (onNewAgent / onDuplicateAgent / runAgentTurn) │
  └──────────────────────────────────────────────────────────────────────────┘
             │                                   │
             ▼                                   ▼
     src/worktreeSessions.ts            src/runtime/piTurnRunner.ts
     (привязка, состояние, действия)     workspaceCwd(options) → workspaceRoot
             │                           fingerprint включает cwd
             ▼
     src/gitWorktrees.ts  (git CLI, VS Code-free)
     create / inspect / merge / remove / list
```

Новый общий слой (без зависимостей от `vscode`, чтобы импортироваться в
юнит-тестах и sidecar):

| Файл | Роль |
|---|---|
| `src/gitWorktrees.ts` | Чистые + git-функции: slug/path/branch, `parseWorktreeListPorcelain`, `createChatWorktree`, `inspectChatWorktree`, `mergeChatWorktree`, `removeChatWorktree`, `repoWorktreeDirName`. Запуск git — локальный `execFile("git", ...)` с токенизированным argv (как в `src/piCheckpoints.ts`), таймаут 15 c. |
| `src/worktreeSessions.ts` | Оркестрация с хранилищем: `ensureWorktreeForNewChat(store, chat, opts)`, `resolveChatRoots(store, chatId)`, `worktreeAction(store, chatId, action, opts)` (результат — структура для панели/уведомления), `chatWorktreeState(store, chatId)`. Без `vscode`: пути `home`/`workspaceRoot` передаются параметрами. |
| `src/workspaceRoot.ts` | Единый resolver корней: `resolveWorkspaceRoot()` (repo-facing) / `resolveHarborProjectRoot()` (общие Harbor-данные) с ALS-переопределением `withTurnWorkspace({ repoRoot, harborRoot }, fn)` через `createTurnScopedValue` (`src/turnScopedValue.ts`). Без ALS возвращает первый workspace folder (текущее поведение хоста). Изменение не ломает тесты, где `vscode` стабится (`src/vscodeHeadlessStub.ts`). |

## 2. ADR (решения)

| ID | Решение | Почему |
|---|---|---|
| ADR-1 | **Worktree на чат.** Привязка хранится в `ChatSession.worktree`. | Чат — единица контекста и ветки в Harbor (`branchChatFromMessage`, `duplicateAgent`); агент — набор чатов, у каждого может быть своя ветка. |
| ADR-2 | **Worktree вне репозитория.** По умолчанию `~/.harbor/worktrees/<repoName>-<hash8(repoRoot)>/<slug>`; `agentPanel.worktree.directory` может переопределить корень (поддерживается `~`). | Внутри репозитория каталог либо попадает в `git status`/`git clean`/снапшоты/вотчеры IDE, либо требует исключений в `.gitignore`; вне — изоляция бесплатная. `git worktree add` допускает путь вне репозитория. |
| ADR-3 | **Ветка на чат:** `<branchPrefix><slug>`, slug = 8 hex из `chatId` (санитайз `[a-z0-9-]`), при коллизии — суффикс `-2`, `-3`… | Уникально, не конфликтует с ветками пользователя, легко узнать в `git branch`. Ветка не переиспользуется между чатами. |
| ADR-4 | **Два корня на ход:** `repoRoot` = каталог worktree (код, git snapshot, правила `AGENTS.md`/`.cursor/rules`/`.pi/APPEND_SYSTEM.md`, чекпоинты, review), `harborProjectRoot` = основной workspace (`.harbor/memory.md`, глобальные/проектные навыки, `.harbor/commands`, `.harbor/plugins`, `learned-errors.json`, MCP-конфиги). | Worktree не наследует untracked-файлы; Harbor-данные должны быть общими для всех worktree, иначе память/навыки размножатся по веткам. Для `.harbor/skills` и `.harbor/commands` — сначала worktree (если каталог есть в ветке/checkout), иначе основной каталог. |
| ADR-5 | **Только новые чаты.** Включение настройки не переносит существующие чаты/агенты и не трогает их рабочий каталог. | Ноль сюрпризов для активной работы; миграция необратима и не нужна. |
| ADR-6 | **Merge — в основном каталоге.** `git merge --no-edit <branch>` запускается с `cwd = repoRoot` основного каталога; предусловия проверяются до: текущая ветка == `baseRef` (или `baseRef` пуст и ветка совпадает с записанной при создании), рабочее дерево чистое (`git status --porcelain` пусто). Конфликт → `git merge --abort`, статус `ok: false` + stderr в сообщение. | Слить в ветку, которая не checked out в worktree, нельзя; основной каталог — единственное место, где базовая ветка обычно активна. |
| ADR-7 | **Ручной жизненный цикл.** Удаление и merge — только явными действиями из панели. Удаление/архивация чата/агента worktree не удаляет. | Выбор пользователя; страховка от потери работы агента. |
| ADR-8 | **Fail-open.** Любая ошибка создания/проверки → чат без worktree (основной каталог) + `state: "error"`/`"missing"` + сообщение в панели и Output. | Чат обязан работать всегда; worktree — оптимизация изоляции, а не блокирующее условие. |
| ADR-9 | **Хост-независимость.** Git-вызовы и проверки — в `src/gitWorktrees.ts`; `child_process.execFile` с массивом argv (без shell-инъекций, пути с пробелами/кириллицей работают). | Тестируемость без IDE, паритет VS Code/JetBrains, безопасность. |
| ADR-10 | **Протокол аддитивный.** Новые типы сообщений и опциональные поля; версия протокола не ломается. | `tests/panelProtocol.test.js` требует объявления в `WebviewToHost`/`HostToWebview` с обеих сторон. |

## 3. Модель данных

`src/sessionStore.ts`:

```ts
export interface ChatWorktreeBinding {
  /** Основной каталог workspace (репозиторий). */
  repoRoot: string;
  /** Абсолютный путь каталога worktree. */
  path: string;
  /** Ветка worktree, напр. "harbor/1a2b3c4d". */
  branch: string;
  /** База ветвления: имя ветки/коммит или "HEAD". */
  baseRef: string;
  createdAt: number;
  /** Переходное состояние; отсутствует = ready. */
  state?: "creating" | "missing" | "removed" | "error";
  /** Последняя ошибка/пояснение (для state error/missing). */
  error?: string;
}

export interface ChatSession {
  // ... существующие поля
  /** Worktree-привязка чата (SDD-WT-001). Отсутствует — чат работает в основном каталоге. */
  worktree?: ChatWorktreeBinding;
}
```

- Миграция: поле опционально; `migrateToStoreV2` / чтение старых stores не
  меняются. `cloneStore`/`duplicateAgentInStore` копируют чат — при
  дублировании привязка **не** копируется: новый чат получает свой worktree
  (FR-WT-02) либо, если настройка выключена, остаётся без привязки.
- `branchChatFromMessage`: новый чат наследует базой HEAD ветки
  родительского worktree-чата (если у родителя была привязка и she enabled).

## 4. Контракты протокола (`packages/harbor-host-protocol/src/index.ts`)

Webview → Host:

```ts
| { type: "worktreeAction"; chatId?: string;
    action: "openFolder" | "reveal" | "copyPath" | "merge" | "remove";
    force?: boolean }
| { type: "worktreeStatusRequest"; chatId?: string }
```

Host → Webview:

```ts
/** Компактное состояние для бейджа. */
export interface UiWorktreeState {
  branch: string;
  path: string;
  state: "ready" | "creating" | "missing" | "removed" | "error";
  dirty?: boolean;
  unmergedCommits?: number;
  error?: string;
}
| { type: "worktreeState"; chatId: string; worktree?: UiWorktreeState }

/** Результат действия (показывается тостом панели). */
| { type: "worktreeResult"; chatId: string; action: string; ok: boolean;
    message: string; state?: UiWorktreeState }
```

Расширения существующих типов:
- `ChatSurfaceState` (`init`/`showChat`): `worktree?: UiWorktreeState` для
  активного чата;
- `UiAgentLike` (`agentsList`/`archiveList`): `worktreeBranch?: string`,
  `worktreeState?: UiWorktreeState["state"]`.

## 5. Потоки

### 5.1 Создание нового чата (FR-WT-02, FR-WT-12)

1. Хост создаёт запись чата (`createEmptyAgent`, `onNewAgent`,
   `duplicateAgent`, `branchChatFromMessage`).
2. Если `getConfig().worktree.enabled`:
   - `chat.worktree = { ..., state: "creating" }`; store сохраняется, панель
     сразу получает `worktreeState` (`creating`);
   - `await ensureWorktreeForNewChat(store, chat, { repoRoot, harborHome: harborPiAgentDir()/harbor(), config })`:
     - проверка: `git -C repoRoot rev-parse --is-inside-work-tree`; есть ли HEAD (`git rev-parse --verify HEAD`);
     - база: `config.worktree.baseBranch || родительская ветка || "HEAD"`;
     - ветка: `branchPrefix + slug` (коллизия → суффикс);
     - путь: `<worktreeDir>/<repoName>-<hash8>/<slug>`; `mkdir -p` родителя;
     - `git -C repoRoot worktree add -b <branch> <path> <baseRef>` (таймаут 15 c);
   - успех → `state: undefined` (ready), сохранение, `postAgentsList` +
     `postChatScreen` (`worktreeState`);
   - ошибка → `state: "error"`, `error: <message>`, лог в «Harbor Worktrees»,
     уведомление (RU/EN) «Чат создан без worktree: <причина>».
3. Хост продолжает обычный сценарий (чат открывается; первый ход уже видит
   `workspaceRoot`).

### 5.2 Ход чата (FR-WT-04..07)

1. `runAgentTurn` options получает `workspaceRoot: resolveChatRoots(...).repoRoot`
   (для обычного чата не задаётся → прежнее поведение). Прокидывается в
   обоих хостах: `agentPanelProvider.ts` (вызов `runAgentTurn` ~стр. 4772) и
   `headlessPanelHost.ts` (~стр. 3652); также `vscodeTurnRunner.ts` /
   `harborCoreInProcess.ts` — поле `workspaceRoot?` в `AgentTurnOptions`
   (`src/runtime/agentRuntime.ts`).
2. `runPiAgentTurn` оборачивает ход в
   `withTurnWorkspace({ repoRoot, harborRoot }, fn)`; `workspaceCwd(options)`
   (`piTurnRunner.ts` ~стр. 2418) возвращает `options.workspaceRoot` (если
   каталог существует, иначе fallback + warning).
3. `createLiveSession`: `createAgentSession({ cwd })` уже берёт `cwd =
   workspaceCwd(options)`; `SessionManager.inMemory(cwd)`,
   `toolNames`-инструменты, MCP-транспорты и `pluginTools(cwd)` получают
   worktree-каталог. Дочерние сессии (`createPiSpawnAgentTool` →
   `withChildTurnScope`) получают `options` родителя → тот же `workspaceRoot`.
4. `piSessionFingerprint(...)` (`piTurnRunner.ts` ~стр. 1271): добавить
   `workspace:${cwd}` (и `branch` при наличии) — смена привязки
   пересоздаёт сессию.
5. Инструкции: `piInstructionsFingerprint(options)` /
   `buildPiAppendPrompt` (`src/piInstructions.ts`, опция `workspaceRoot`) —
   искать `APPEND_SYSTEM.md` в worktree, fallback в основной каталог.
6. Turn context (`src/turnContext.ts`): git snapshot, recently viewed/edited
   пути, workspace rules — по `resolveWorkspaceRoot()` (ALS уже установлен).
7. `verify_edits` / `lastAgentEditedPaths` / review-статистика
   (`src/turnFileChanges.ts`): дефолт `workspaceCwd()` → `resolveWorkspaceRoot()`.
8. Чекпоинты (`src/runtime/chatSessions.ts` `restoreChatCheckpoint` /
   `compareChatCheckpoint` ~стр. 129–159): `cwd` = worktree-каталог чата
   (`resolveChatRoots(store, chatId).repoRoot`) вместо `workspaceCwd()`.
9. Проверка целостности: перед первым ходом чата после загрузки/переключения
   — `inspectChatWorktree`; пропал → `state: "missing"`, warning, ход в
   основном каталоге (ALS-корни тоже основной каталог).

### 5.3 Действия пользователя (FR-WT-09..11)

| action | Что делает хост | Ответ |
|---|---|---|
| `openFolder` | VS Code: `vscode.commands.executeCommand("vscode.openFolder", Uri.file(path), true)` (новое окно). Sidecar/headless: RPC плагина/`openExternal` — при недоступности `reveal`. | `worktreeResult` |
| `reveal` | Показать каталог в файловом менеджере (`vscode.env.openExternal(Uri.file(path))` — VS Code откроет папку; headless — `revealFileInOS`-аналог) | `worktreeResult` |
| `copyPath` | Хост возвращает `message: path` (или панель копирует из `worktreeState.path`) | `worktreeResult` |
| `merge` | `mergeChatWorktree({ repoRoot, branch, baseRef })`: предусловия (ADR-6), затем `git merge --no-edit <branch>`; при конфликте — `git merge --abort`; успех → обновить state (`dirty`/`unmergedCommits` пересчитать, ветка worktree остаётся до удаления) | `worktreeResult` + `worktreeState` |
| `remove` | `inspectChatWorktree` (dirty, unmergedCommits); без `force` и есть потери → `ok: false, message: "нужно подтверждение"` (панель показывает диалог и повторяет с `force: true`); иначе `git worktree remove [--force] <path>`, `git branch -D <branch>`, `git worktree prune`; `state: "removed"` | `worktreeResult` + `worktreeState` |

Маршрутизация в хостах:
- VS Code: `agentPanelProvider.ts` `onMessage` — новые `case "worktreeAction"`,
  `case "worktreeStatusRequest"`; хелперы `postWorktreeState(chatId)`,
  `postAgentsList()` с полем ветки.
- Sidecar/WebStorm: `headlessPanelHost.ts` `handleMessage` — те же кейсы
  (аналогично `newAgent`/`restoreCheckpoint` на ~стр. 874–900).
- JCEF/Kotlin: не меняется, кроме `openFolder`-опции (если понадобится — RPC
  `host.ideRequest`-паттерн из `docs/jetbrains-port.md`).

### 5.4 Удаление / архивация чата (FR-WT-10)

- `archiveAgent` / `confirmDeleteAgent` (VS Code) и аналоги в
  `headlessPanelHost.ts`: дискард live-сессии как раньше; **worktree не
  трогаем**. Если в удаляемых/архивируемых чатах есть привязки — одно
  уведомление: «Worktrees сохранены: <path> (ветка <branch>) — удалить можно
  вручную (`git worktree remove`)». В архивном списке ветка/путь остаются
  видимы (бейдж), действия доступны из архивного чата.
- Кнопка «Удалить worktree» не удаляет чат; чат перестаёт быть
  worktree-чатом (`state: "removed"`) и продолжает работать в основном
  каталоге.

## 6. Инвентаризация мест с корнем workspace

Что переводим на resolver (ALS `withTurnWorkspace` или явный параметр):

| Файл | Что | Корень |
|---|---|---|
| `src/runtime/piTurnRunner.ts` (`workspaceCwd` ~2418, `createLiveSession` ~1808, calls ~1257, ~2107, fingerptint ~1271) | cwd Pi, children, fingerprint | `repoRoot` |
| `src/piInstructions.ts` | `APPEND_SYSTEM.md`, `appendSystemPrompt` | `repoRoot` (fallback `harborProjectRoot`) |
| `src/turnContext.ts` (~382, ~419) | git snapshot, правила, недавние пути | `repoRoot` |
| `src/turnFileChanges.ts` (`workspaceCwd` ~34, ~153, ~289, ~350, ~421, ~434) | статистика правок хода, `verify_edits` | `repoRoot` |
| `src/runtime/chatSessions.ts` (~47, ~136, ~156) | чекпоинты restore/compare | `repoRoot` чата |
| `src/workspaceRules.ts`, `src/piInstructions.ts`(.cursor/rules) | правила workspace | `repoRoot` (fallback `harborProjectRoot`) |
| `src/projectMemory.ts`, `src/learnedErrors.ts` | `.harbor/memory.md`, `~/.harbor/workspaces/<name>-<hash>/` | `harborProjectRoot` (id репо = основной root) |
| `src/harborSkills.ts`, `src/harborCommands.ts`, `src/plugins/*` | `.harbor/skills`, `.harbor/commands`, `.harbor/plugins` | `harborProjectRoot` (сначала worktree, если есть) |
| `src/permissionRules.ts` (~319), `src/gitCommandGuardExtension.ts` | нормализация путей guard/approval | `repoRoot` |
| `src/commitAndPush.ts` (~304), `src/gitDiff.ts`, `src/discardPaths.ts`, `src/checkpointEditors.ts` | review/commit/discard/diff файлов чата | `repoRoot` чата (передавать cwd/`chatId`) |
| `src/mcp/manager.ts` (~308, ~1270–1314) | MCP-конфиги/серверы | `harborProjectRoot` (без изменений) |
| `src/gitPanel.ts`, `src/gitStatus.ts`, `src/gitGraph.ts` | обзор репозитория (git-панель) | основной каталог (без изменений; вне scope) |
| `src/editorContext.ts`, `src/attachments.ts`, `src/fileMentions.ts` | активный редактор / файлы IDE / `@`-меншены | остаются по IDE-workspace; пути, указывающие в worktree, работают как обычные abs-пути (проверить нормализацию в `toRepoRelativePath`) |

## 7. Настройки

`package.json` → `contributes.configuration.properties`:

```jsonc
"agentPanel.worktree.enabled": { "type": "boolean", "default": false,
  "description": "%config.worktree.enabled.description%" },
"agentPanel.worktree.directory": { "type": "string", "default": "",
  "description": "%config.worktree.directory.description%" },
"agentPanel.worktree.baseBranch": { "type": "string", "default": "",
  "description": "%config.worktree.baseBranch.description%" },
"agentPanel.worktree.branchPrefix": { "type": "string", "default": "harbor/",
  "description": "%config.worktree.branchPrefix.description%" }
```

Проводка: `package.json` + `package.nls.json` + `package.nls.ru.json`;
`src/config.ts` (`getConfig().worktree`); `src/settingsPayload.ts`;
`src/vscodeHeadlessStub.ts`; UI Settings → Execution
(`media/src/panel/13-settings-persist-modes.js`,
`01-bootstrap-i18n.js` EN+RU, `04-i18n-apply.js`, `02-dom-refs.js`);
`saveSettings` обоих хостов. `directory` раскрывает `~` через `os.homedir()`.

## 8. Панель (UI)

- `media/src/panel/14-agents-archive.js` — бейдж ветки в списке агентов
  (`worktreeBranch` в `UiAgentLike`) и действия в меню чата/агента.
- Шапка чата (`media/src/panel/07-composer-dom.js` / `16-render-utils.js` —
  уточнить существующий DOM заголовка): чип `⎇ harbor/1a2b3c4d` +
  статус (`creating`/`missing`/`error`) + кнопка-меню с действиями.
- Новый небольшой модуль `media/src/panel/15c-worktree.js` (подключить в
  `scripts/build-panel-esbuild.js` и `scripts/build-panel.js` в фиксированном
  порядке) — рендер чипа, локальный confirm-диалог для remove/merge
  (переиспользовать существующий паттерн подтверждений панели), отправка
  `worktreeAction`.
- i18n: RU/EN ключи в `01-bootstrap-i18n.js` (patchwork с текущими:
  «Открыть папку», «Скопировать путь», «Слить в ветку {base}», «Удалить
  worktree», предупреждения о dirty/незакоммиченных правках).

## 9. Совместимость и миграция

- Протокол: только опциональные поля и новые union-варианты; обновить
  `tests/panelProtocol.test.js`-ожидания (тест сам проверит обе стороны).
- Хранилище: `worktree?` опционально; store v2 не меняет версию.
- `agentPanel.worktree.enabled=false` (default) — ни одна ветка кода не
  исполняется; существующие тесты не затрагиваются.
- Headless/desktop хосты (`src/desktopHost/*`, `src/webDesktop.ts`) — получают
  `workspaceRoot` только если чат-привязка есть; при отсутствии — как раньше.

## 10. Тесты

| Файл | Что покрывает |
|---|---|
| `tests/gitWorktrees.test.js` (новый) | slug/ветка/путь (кириллица/пробелы/коллизии), `parseWorktreeListPorcelain`, `inspectChatWorktree` (clean/dirty/unmerged), `createChatWorktree` → `mergeChatWorktree` → `removeChatWorktree` на временном git-репозитории (`mktemp` + `git init` + commit), ошибки (не репо, нет HEAD, ветка занята) |
| `tests/worktreeSessions.test.js` (новый) | `ensureWorktreeForNewChat` при enabled/disabled, старые чаты без поля, state-переходы, `resolveChatRoots`, fail-open при ошибке git, ветвление от родительского worktree |
| `tests/worktreeSettings.test.js` или существующие тесты настроек | config → settingsPayload → headless stub: новые ключи, дефолты |
| `tests/panelProtocol.test.js` | новые сообщения объявлены в обоих направлениях |
| `tests/piTurnRunner` / `tests/checkpoints` (расширить существующие, где есть) | `workspaceCwd` с `workspaceRoot`, fingerprint меняется при смене worktree, чекпоинт `cwd` = worktree |

Команда-гейт: `npm run lint && npm test` (включая `lint:media`).

## 11. Документация после реализации

- `AGENTS.md` → таблица «Orientation»: строка `Worktree Sessions` →
  `src/worktreeSessions.ts`, `src/gitWorktrees.ts`.
- `docs/architecture.md` → «Runtime wiring»: абзац про worktree-чаты,
  настройки и ограничения (untracked-файлы не переносятся, ручной merge/remove).
- `docs/jetbrains-port.md` — если меняется Kotlin-часть (открытие папки).
