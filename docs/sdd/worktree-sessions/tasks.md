# Задачи: Worktree Sessions

- **ID:** SDD-WT-001
- **Дата:** 2026-12-28
- **Спецификация:** [`spec.md`](spec.md) · **Дизайн:** [`design.md`](design.md)

Правила репо из `AGENTS.md` обязательны: только `media/src/panel/*` + сборка
esbuild (не править `media/panel.js`), аддитивный протокол, RU/EN тексты
синхронно, никаких git commit/push без явной просьбы пользователя, focused
diffs, после каждой фазы — `npm run lint && npm test`.

## Фазы

### Phase 0 — Фундамент: git-слой и resolver корней (без изменения поведения)

| ID | Задача | Файлы | DoD |
|---|---|---|---|
| T-0.1 | Ввести `src/workspaceRoot.ts`: `resolveWorkspaceRoot()`, `resolveHarborProjectRoot()`, `withTurnWorkspace({repoRoot, harborRoot}, fn)` на `createTurnScopedValue`; по умолчанию — первый workspace folder (как сейчас). Юнит-тест на ALS-переопределение/fallback/параллельные ходы. | `src/workspaceRoot.ts` (new), `tests/workspaceRoot.test.js` (new) | Тесты зелёные, поведение не изменилось (ничего не подключено) |
| T-0.2 | `src/gitWorktrees.ts`: чистые функции (`sanitizeWorktreeSlug`, `worktreeBranchName`, `worktreeDirName`, `parseWorktreeListPorcelain`) + git-операции `createChatWorktree`, `inspectChatWorktree`, `mergeChatWorktree`, `removeChatWorktree`, `isGitRepo`. Без `vscode`; таймаут 15 c; токенизированный argv. | `src/gitWorktrees.ts` (new), `tests/gitWorktrees.test.js` (new) | Интеграционный тест на временном репо: create → inspect (clean/dirty/unmerged) → merge → remove; ошибки: не репо, нет HEAD, ветка занята, каталог занят |
| T-0.3 | Output-канал «Harbor Worktrees» (по образцу `turnTimingLog.ts`): лог операций/ошибок, без секретов. | `src/worktreeLog.ts` (new) или внутри `gitWorktrees.ts` | Канал создаётся лениво (не в unit-тестах без vscode) |

Зависимости: нет. Гейт: `npm run lint && npm test`.

### Phase 1 — Модель и создание привязки (хост, без UI)

| ID | Задача | Файлы | DoD |
|---|---|---|---|
| T-1.1 | `ChatWorktreeBinding` в `ChatSession` (`worktree?`), толерантное чтение/запись; `duplicateAgentInStore` / `branchChatFromMessage` не копируют привязку. | `src/sessionStore.ts`, `tests/sessionStore.test.js` (расширить при наличии) | Старые store читаются; при дубле привязка отсутствует |
| T-1.2 | `src/worktreeSessions.ts`: `ensureWorktreeForNewChat`, `resolveChatRoots`, `chatWorktreeState`, `worktreeAction` (openFolder/reveal/copyPath/merge/remove), переходы `creating` → ready/error/missing/removed; fail-open. | `src/worktreeSessions.ts` (new), `tests/worktreeSessions.test.js` (new) | Юнит-тесты: enabled/disabled, ошибка git → `state:"error"` и чат без worktree, ветвление/дубль worktree-чата → база = HEAD ветки родителя |
| T-1.3 | Настройки: `agentPanel.worktree.{enabled,directory,baseBranch,branchPrefix}` (default false/""/""/"harbor/") + nls RU/EN. | `package.json`, `package.nls.json`, `package.nls.ru.json`, `src/config.ts`, `src/settingsPayload.ts`, `src/vscodeHeadlessStub.ts` | `getConfig().worktree` содержит поля; тест настроек зелёный |
| T-1.4 | Хук создания в VS Code: `createAgent`, `newChat`, `duplicateAgent`, `branchFromMessage` → при enabled повесить `worktree` (async, `creating` → результат), сохранить, обновить список агентов. | `src/agentPanelProvider.ts` | Вручную: enabled=true → новый агент получает запись с path/branch, `git worktree list` показывает каталог; ошибка → уведомление, чат открыт |
| T-1.5 | Хук создания в sidecar: `onNewAgent`, `onDuplicateAgent`, ветвление чата. | `src/headlessPanelHost.ts` | То же через sidecar (WebStorm) |
| T-1.6 | Уведомления о сохранённых worktree при архивации/удалении чата/агента (FR-WT-10): worktree не удаляется, показывается путь/ветка. | `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts` | Архивация/удаление не трогает каталог; уведомление с путём |

Гейт: `npm run lint && npm test`.

### Phase 2 — Рантайм хода в worktree

| ID | Задача | Файлы | DoD |
|---|---|---|---|
| T-2.1 | `AgentTurnOptions.workspaceRoot?: string`; прокинуть из привязки чата в обоих хостах (`runAgentTurn` VS Code + headless, `vscodeTurnRunner`, `harborCoreInProcess`). | `src/runtime/agentRuntime.ts`, `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts`, `src/vscodeTurnRunner.ts`, `src/harborCoreInProcess.ts`, `src/agentLoop.ts` | Обычные чаты не меняются; worktree-чат передаёт путь |
| T-2.2 | `piTurnRunner.ts`: `workspaceCwd(options)` учитывает `workspaceRoot` (проверка существования → fallback + warning); обёртка хода `withTurnWorkspace`; дети наследуют; `piSessionFingerprint` включает `workspace:<cwd>`; `createLiveSession` cwd/sessionManager/pluginTools — от него. | `src/runtime/piTurnRunner.ts` | Тесты: fingerprint меняется при смене workspaceRoot; `createAgentSession` получает cwd worktree (мок); дети в том же cwd |
| T-2.3 | Инструкции и правила: `src/piInstructions.ts` (`workspaceRoot` опция, fallback `harborProjectRoot`), `src/turnContext.ts`, `src/workspaceRules.ts`. | `src/piInstructions.ts`, `src/turnContext.ts`, `src/workspaceRules.ts` | `APPEND_SYSTEM.md`/`AGENTS.md` читаются из worktree с fallback |
| T-2.4 | Review/правки: `src/turnFileChanges.ts` (дефолт — `resolveWorkspaceRoot()`), `verify_edits`, `lastAgentEditedPaths` относительно worktree; `src/permissionRules.ts`, `src/gitCommandGuardExtension.ts` — нормализация по `repoRoot`; `commitAndPush`/`discardPaths`/`gitDiff` — cwd worktree-чата для review-кнопок worktree-чата. | `src/turnFileChanges.ts`, `src/permissionRules.ts`, `src/gitCommandGuardExtension.ts`, `src/commitAndPush.ts`, `src/discardPaths.ts`, `src/gitDiff.ts`, `src/checkpointEditors.ts` | В worktree-чате stats/verify_edits/commit идут по worktree; git guard действует так же (тесты `gitCommandPolicy.test.js` зелёные) |
| T-2.5 | Чекпоинты: `restoreChatCheckpoint` / `compareChatCheckpoint` — `cwd` = `resolveChatRoots(store, chatId).repoRoot` (для чата без привязки — как раньше). | `src/runtime/chatSessions.ts` | Восстановление/сравнение worktree-чата работает по worktree; обычного — по основному каталогу |
| T-2.6 | Общие Harbor-данные из `harborProjectRoot` (MEMORY/SKILLS/COMMANDS/PLUGINS/learned-errors) + fallback `.harbor/skills|commands` из worktree, если есть. | `src/projectMemory.ts`, `src/learnedErrors.ts`, `src/harborSkills.ts`, `src/harborCommands.ts`, `src/plugins/*` | Память/навыки общие для всех worktree; правки навыка в worktree-ветке видны |
| T-2.7 | Проверка целостности на старте/ходе: `state:"missing"` + warning при пропавшем worktree; ход в основном каталоге. | `src/worktreeSessions.ts`, хосты | Симуляция удаления каталога → чат открывается с предупреждением и работает |

Гейт: `npm run lint && npm test`; ручной smoke в VS Code (turn, checkpoint, commit, spawn_agent).

### Phase 3 — Протокол и панель

| ID | Задача | Файлы | DoD |
|---|---|---|---|
| T-3.1 | Протокол: `UiWorktreeState`, `worktreeState`, `worktreeResult`, `worktreeAction`, `worktreeStatusRequest`; `ChatSurfaceState.worktree?`, `UiAgentLike.worktreeBranch?`/`worktreeState?`. | `packages/harbor-host-protocol/src/index.ts` | `tests/panelProtocol.test.js` зелёный |
| T-3.2 | Панель: чип в шапке чата + меню действий, бейдж в списке агентов, confirm-диалоги merge/remove, i18n RU/EN. Сборка esbuild + concat-порядок. | `media/src/panel/15c-worktree.js` (new), `14-agents-archive.js`, `07-composer-dom.js`/`16-render-utils.js`, `01-bootstrap-i18n.js`, `04-i18n-apply.js`, `02-dom-refs.js`, `scripts/build-panel-esbuild.js`, `scripts/build-panel.js` | `npm run lint:media` зелёный; `npm run test:builds` зелёный; UI показывает ветку/состояние |
| T-3.3 | Host-обработчики: `worktreeAction` + `worktreeStatusRequest` в VS Code и sidecar; наполнение `ChatSurfaceState.worktree` в `init`/`showChat`; `postAgentsList`. | `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts`, `src/settingsPayload.ts` (если нужно) | Кнопки работают в обоих хостах |

Гейт: `npm run lint && npm test && npm run test:builds`.

### Phase 4 — Действия merge / remove / open

| ID | Задача | Файлы | DoD |
|---|---|---|---|
| T-4.1 | `merge` в хостах: предусловия (base-ветка checked out, чистое дерево), `git merge --no-edit`, `merge --abort` при конфликте, обновление state, сообщение в панель/уведомление. | `src/worktreeSessions.ts`, `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts` | Ручной чек-лист: успешный merge, грязное дерево, не та ветка, конфликт (откат) |
| T-4.2 | `remove`: inspect dirty/незакоммиченных, повтор с `force`, `git worktree remove [--force]`, `git branch -D`, `git worktree prune`, `state:"removed"`; чат продолжает работать в основном каталоге. | `src/worktreeSessions.ts`, `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts` | Ручной чек-лист: чистый remove, грязный — двойное подтверждение, после remove чат работает |
| T-4.3 | `openFolder` / `reveal` / `copyPath` в VS Code (`vscode.openFolder` новое окно) и sidecar (RPC/`openExternal`/reveal; при необходимости — Kotlin `Harbor*` хост-операция по `docs/jetbrains-port.md`). | `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts`, при необходимости `jetbrains/` | Открытие пути работает в обеих IDE |
| T-4.4 | Уведомление при включении настройки / подсказка в Settings: «незакоммиченные правки основного каталога в worktree не переносятся; merge/remove — вручную». | UI Settings, nls | Текст RU/EN, без Cursor-упоминаний |

Гейт: `npm run lint && npm test && npm run test:builds`.

### Phase 5 — Настройки UI, документация, релиз

| ID | Задача | Файлы | DoD |
|---|---|---|---|
| T-5.1 | Settings → Execution: чекбокс/поля `worktree.*`; сохранение в обоих хостах; `settingsPayload` round-trip. | `media/src/panel/13-settings-persist-modes.js`, `02-dom-refs.js`, `04-i18n-apply.js`, `01-bootstrap-i18n.js`, `src/settingsPayload.ts`, `src/agentPanelProvider.ts`, `src/headlessPanelHost.ts` | Значения сохраняются/читаются; дефолты совпадают с package.json |
| T-5.2 | Документация: `AGENTS.md` (строка карты), `docs/architecture.md` (Runtime wiring — worktree-чаты, настройки, ограничения), `docs/sdd/worktree-sessions/README.md` (статус → реализовано). | `AGENTS.md`, `docs/architecture.md`, `docs/sdd/worktree-sessions/README.md` | Ссылки/описания актуальны |
| T-5.3 | Релизный чек-лист (по `AGENTS.md`): bump `version` в `package.json`, удалить старый VSIX, `vsce package`, установить в **VS Code** явным бинарём `/Applications/Visual Studio Code.app/.../code --install-extension`, проверить `ls ~/.vscode/extensions`, Developer: Reload Window; проверить в WebStorm; синхронизация версии package.json / VSIX / changelog. | — | Версии совпадают; ручной чек-лист §7 spec пройден в обеих IDE |

## Трассировка требований → задачи

| Требование | Задачи |
|---|---|
| FR-WT-01 | T-1.3, T-5.1 |
| FR-WT-02 | T-0.2, T-1.2, T-1.4, T-1.5 |
| FR-WT-03 | T-1.1, T-1.2 |
| FR-WT-04 | T-2.1..T-2.6 |
| FR-WT-05 | T-0.1, T-2.3, T-2.6 |
| FR-WT-06 | T-2.2 |
| FR-WT-07 | T-1.2, T-2.7 |
| FR-WT-08 | T-3.1, T-3.2 |
| FR-WT-09 | T-4.1 |
| FR-WT-10 | T-1.6, T-4.2 |
| FR-WT-11 | T-4.3 |
| FR-WT-12 | T-1.2, T-1.4, T-1.5 |
| FR-WT-13 | T-1.3, T-5.1 |
| FR-WT-14 | T-1.5, T-3.3, T-4.3 |
| FR-WT-15 | T-2.4 |
| FR-WT-16 | T-0.2, T-1.2 |
| NFR-WT-01 | T-0.2 (таймаут), T-1.2 (fail-open) |
| NFR-WT-02 | T-1.2 |
| NFR-WT-03 | T-3.1, T-3.2 |
| NFR-WT-04 | T-0.2 (тесты с путями) |
| NFR-WT-05 | T-0.1, T-0.2, T-1.1, T-1.2, T-2.2, T-3.1 |
| NFR-WT-06 | T-0.3 |

## Открытые вопросы (подтвердить до Phase 1)

1. **`branchPrefix`** по умолчанию `harbor/` — ок?
2. **База ветвления** по умолчанию — текущий HEAD основного каталога (а не,
   например, `main`/`master`)? Предложение: `""` → HEAD, пользователь может
   задать `agentPanel.worktree.baseBranch: "main"`.
3. **Confirm при remove**: удалять ветку вместе с worktree по умолчанию
   (`git branch -D`), или оставлять ветку, если есть невлитые коммиты?
   Предложение: при невлитых коммитах — второй чекбокс в диалоге «удалить и
   ветку», по умолчанию ветка остаётся.
4. **Открытие папки в VS Code** — новое окно (`vscode.openFolder ... true`);
   в WebStorm — reveal/системный файловый менеджер (или нативная RPC-операция,
   если согласны на правку Kotlin).
