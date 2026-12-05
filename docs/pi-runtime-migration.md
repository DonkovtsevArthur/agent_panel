# Миграция ядра Harbor с Cline на Pi — план

Статус: **этап 6 закрыт — Pi единственное ядро.** Переключателя `agentPanel.runtime` больше нет: настройка
удалена из `package.json`, `src/config.ts`, webview и `media/panel.shell.html`; stale-значение
`runtime: "cline"` в пользовательских settings игнорируется. При недоступном Pi-чанке `runAgentTurn` кидает
`PiUnavailableError` с диагностикой («npm run compile, шаг bundle-pi») — тихого отката на Cline нет, откат
только через git-тег / release. Cline-рантайм удалён (`src/clineRuntime.ts`, `src/clineMcpTools.ts`,
`src/figmaClineTurn.ts` → `src/figmaPiTurn.ts`); артефакты форка (`vendor/cline`, `@cline/sdk`,
`out/clineBundle.js`) уходят волной 2 того же этапа.
Этапы 0–6 реализованы (см. §13: guardrails, MCP-запись, ретенция живых сессий, компакция, checkpoints и
sub-agents на Pi). Документ — исторический план замены runtime-ядра Harbor Agents (`@cline/sdk` 0.0.75 +
форк `vendor/cline`) на Pi (`@earendil-works/pi-coding-agent`); актуальное состояние — `docs/architecture.md`
и `AGENTS.md`. Результаты этапа 0 — в [pi-runtime-spike.md](pi-runtime-spike.md).

Источники: [docs.pi.dev](https://docs.pi.dev/latest) (SDK, sessions, compaction, MCP, skills, extensions,
custom providers, RPC, security), `npm view @earendil-works/pi-coding-agent` (1.5.2, MIT, 24 МБ unpacked),
и текущий код репозитория.

## 1. Исходное состояние (проверено)

| Что | Значение |
|---|---|
| Ядро | `@cline/sdk` `^0.0.75`, форк в `vendor/cline` (~3.1 ГБ) |
| Бандл для extension host | `out/clineBundle.js` (~10 МБ, CJS, esbuild) |
| Адаптер VS Code / JetBrains | `src/clineRuntime.ts` — 3756 строк |
| Адаптер Figma | `src/figmaClineTurn.ts` — 1108 строк |
| Мост MCP → tools | `src/clineMcpTools.ts` — 347 строк |
| Упоминаний «cline» | 579 в 54 файлах `src/` + `packages/` |
| Патчи в форке | 9 файлов (см. `vendor/README.md`, таблица «Harbor patches in this fork») |
| Реальная поверхность API ядра | `ClineCore.create` + `start / send / stop / abort / restore / compareCheckpoint / subscribe / dispose` |
| Читаемые события ядра | 7 видов `agent_event`: `content_start`, `content_update`, `content_end`, `done`, `usage`, `notice`, `error` |

Вывод: связанность с ядром по API маленькая, но обвязка вокруг него (turn-context, fingerprint сессии,
approvals, карточки шагов, skills, MCP-каталог, checkpoints) — это и есть основной объём.

## 2. Целевое состояние

Pi как runtime-ядро; Harbor остаётся владельцем UI, сессий, настроек, MCP-клиентов и политики доступа.

Что Pi даёт из коробки и ложится на наши потребности (по докам):

- **SDK in-process**: `createAgentSession()` → `session.prompt / steer / followUp / abort / waitForIdle /
  subscribe / dispose`, `AgentSessionRuntime` (`newSession / switchSession / fork / importFromJsonl`).
- **Сессии**: JSONL-дерево с ветками, `SessionManager` авторитетен для модели-контекста,
  `SessionManager.inMemory()` для хостов без файлов.
- **Компакция**: авто по `contextTokens > contextWindow - reserveTokens` (16k) + `keepRecentTokens` (20k),
  hook `session_before_compact`, ручной `/compact`.
- **MCP**: встроенное расширение, exposure `direct / deferred / codemode`, `toolExposure` по паттернам,
  MCP-аннотации (`readOnlyHint`, `destructiveHint`), обрезка результатов > 20 KB с сохранением в файл.
- **Skills**: Agent Skills spec (каталог в системном промпте, `/skill:name`) — совпадает с нашим форматом.
- **Провайдеры**: `models.json` (`api: openai-completions`, `baseUrl`, `headers`, `thinkingFormat`,
  `promptCacheKeyMode`, `supportsCacheControlOnTools`), плюс provider-extension для кастомной авторизации.
- **Параллельные тулы**: по умолчанию, с `withFileMutationQueue()` (per-file очередь) —
  наш патч `executors/file-locks.ts` в Pi уже есть в апстриме.
- **`edit`** — точная замена текста без fuzzy-`apply_patch` → наши патчи про fuzz/EOF/дубли не нужны.
- **Интерфейсы**: SDK (in-process), RPC-сайдкар (JSONL, «for IDEs»), print, JSON-события.
- **Rebranding/форк** допускается (MIT), отдельный раздел в CLI Integration.

Что в Pi **не ядро, а примеры-расширения** (пишем сами):

- git-checkpoints (в примерах — `git-checkpoint.ts`: stash на turn, restore на ветку);
- approvals / permission gates (`tool_call` hook + `ctx.ui.confirm`, пример `permission-gate.ts`);
- plan mode (пример `plan-mode/`: `setActiveTools` + gate);
- subagents (пример `subagent/`: `registerTool` + `exec`);
- todo-план и наши UI-карточки.

## 3. Маппинг функций

| Функция Harbor | Где сейчас | В Pi | Работа |
|---|---|---|---|
| Один чат = одна живая сессия, эвикция по idle | `clineRuntime.ts` (live-session pool, `CLINE_MAX_LIVE_SESSIONS = 12`) | `AgentSession` + `dispose()` | порт (упрощается) |
| Регенерация / edit последнего сообщения (`resetSession` + digest) | `clineRuntime.ts` `toolActivityDigest` | ветки сессии / `importFromJsonl` | порт, возможно проще |
| Turn context (editor/git/diagnostics/env/`@`-mentions) | `src/turnContext.ts` | правила + `session.systemPrompt` transform | без изменений (host-side) |
| Agent → `act`, Plan/Ask → `plan` + command-guard | `src/modes.ts` | `setActiveTools` + `tool_call` gate | написать расширение |
| Approvals по группам (`reads/web/edits/commands/mcp/subagents`) | `src/toolApproval.ts` | `tool_call` hook + `ctx.ui.confirm` | политика — порт 1:1, транспорт — свой |
| Skills + каталог в rules-слоте | `src/harborSkills.ts`, `bundled-skills/` | нативный каталог skills | упрощается |
| MCP-каталог, lazy tools, Jira/Confluence native, large results | `src/mcp/*` (~1k строк), `src/clineMcpTools.ts` | встроенный MCP + exposure | сокращается, но наши native-клиенты надо подключить |
| `code_nav`, `rename_symbol`, `http_request`, Figma canvas tools | `src/codeNav.ts`, `src/httpTool.ts`, `src/figmaCanvasTools.ts` | `registerTool` / custom tools | адаптер ~1 файл |
| `spawn_agent` (наследование режима/thinking, MCP-тулы детям) | патч `spawn-tool.ts` | пример-расширение | написать самим |
| Auto-compact по 75% окна | `harborCompactionInputBudget` | `reserveTokens` / `keepRecentTokens` | конфиг вместо патча |
| Prompt cache маркеры | патч `handler-factory.ts` + `routing.promptCache` | `models.json` флаги совместимости | конфиг, нужен эмпирический тест |
| Model info (`knownModels`, `maxOutputTokens`) | `buildClineModelInfo` | `modelRuntime` / `models.json` | порт |
| **Checkpoints (git-снапшот на run + Compare/Restore)** | `restoreClineChatCheckpoint`, `compareClineChatCheckpoint` + `src/checkpointEditors.ts` | только пример-расширение | **написать самим** |
| Карточки шагов / review / todo | `src/agentSteps.ts`, `src/todo*.ts` | события богаче (`tool_execution_*`, `agent_settled`) | переписать маппинг |
| Langfuse/OTLP, NoOp telemetry | `src/clineNoopTelemetry.ts` | не нужен | удалить |
| git-guard (`beforeTool`) | `src/gitCommandGuardExtension.ts` | `tool_call` hook | порт |

## 4. Архитектура порта

```
src/runtime/
  agentRuntime.ts        // интерфейс (единственная точка, которую знает UI-слой)
  clineRuntimeAdapter.ts // обёртка над текущим src/clineRuntime.ts (этап 1, поведение 1:1)
  piRuntimeAdapter.ts    // Pi SDK (этап 2+)
  stepEvents.ts          // общий маппинг runtime-событий → Harbor AgentStepEvent
```

Интерфейс (черновик, уточняется на этапе 1):

```ts
export interface AgentRuntime {
  start(input: AgentTurnInput, cb: AgentRunCallbacks): Promise<AgentTurnResult>;
  send(chatId: string, text: string, cb: AgentRunCallbacks): Promise<AgentTurnResult>;
  steer(chatId: string, text: string): Promise<"queued" | "handled">;
  abort(chatId: string): void;
  dispose(chatId?: string): Promise<void>;
  restoreCheckpoint?(chatId: string, run?: number): Promise<CheckpointResult>;
  compareCheckpoint?(chatId: string): Promise<CheckpointDiff[]>;
}
```

Настройка `agentPanel.runtime` (`"cline" | "pi"`) была механизмом отката до этапа 6; сейчас её нет —
ядро одно (Pi), см. §7. До закрытия этапа 6 оба адаптера жили в одной сборке — это и был откат флагом.

## 5. Этапы

Объёмы — оценка одного разработчика, не обязательство.

### Этап 0 — спайк (2–3 дня)

Цель: получить ответы на три вопроса, которые нельзя закрыть чтением доков.

1. **ESM в extension host VS Code 1.101.** Pi — ESM-пакет (`@earendil-works/pi-coding-agent`).
   Проверить: `import()` из CJS-extension в host; если нельзя — sidecar по RPC
   (у нас уже есть схема `out/harborSidecar.js` для JetBrains).
2. **Наши in-process MCP-клиенты.** `createJiraNativeClient` / `createConfluenceNativeClient`
   (`src/mcp/jiraNative.ts`, `confluenceNative.ts`) — объекты формы MCP-клиента. У Pi серверы
   описываются как `command`/`url`; выяснить, регистрируется ли готовый in-process клиент
   (через extension-API или stdio-обёртку).
3. **Prompt cache на корпоративном шлюзе.** Какие флаги `models.json`
   (`promptCacheKeyMode`, `supportsCacheControlOnTools`, `sessionAffinityFormat`) реально принимает
   LiteLLM Severstal и растёт ли cache-hit; сравнить с текущим поведением Cline.

Артефакт: `docs/pi-runtime-spike.md` — результаты, логи, решение go/no-go.
Гейт: если хотя бы (1) и (2) не решаются без переписывания наших MCP-клиентов — пересматриваем объём.

### Этап 1 — извлечение порта (3–5 дней, без изменения поведения)

- Вынести интерфейс `AgentRuntime` + `stepEvents.ts`; `clineRuntime.ts` становится
  `clineRuntimeAdapter.ts` (тело не меняется, только подпись).
- `agentPanelProvider.ts` / `vscodeTurnRunner.ts` / `agentLoop.ts` / `headlessPanelHost.ts` перевести на порт.
  `figmaClineTurn.ts` на этом этапе не трогаем.
- Гейт: `npm run compile`, `npm test`, `npm run lint`, ручной smoke по
  [VS Code regression gate](jetbrains-port.md#vs-code-regression-gate). Поведение не меняется —
  ни одной новой фичи.

### Этап 2 — Pi-адаптер, Agent-режим (5–8 дней)

- `npm i @earendil-works/pi-coding-agent`; `piRuntimeAdapter.ts` на `createAgentSession` (+ `SessionManager`
  поверх нашего `workspaceState`-стора либо рядом с ним).
- Маппинг событий → `AgentStepEvent`; tool mapping наших extraTools (code_nav, http_request, Figma canvas,
  commit tools) через `registerTool`/customTools.
- Turn-context, `@`-mentions, vision (включая `figmaVisionHelper` fallback) — host-side, без изменений.
- Гейт: Agent-турн целиком (стрим, Stop, tool-карточки, ошибки, повтор) на флаге `runtime: "pi"`
  при `runtime: "cline"` по умолчанию.

### Этап 3 — guardrails: approvals, Plan/Ask, todo, skills (4–6 дней)

- Approvals: политика из `src/toolApproval.ts` 1:1, транспорт — `tool_call` hook + `ctx.ui.confirm`
  → наш модал VS Code / диалог WebStorm.
- Plan/Ask: `setActiveTools` (read/grep/find/ls) + блокировка write-тулов и опасных bash-команд
  в `tool_call`; git-guard (`src/gitCommandGuardExtension.ts`) — тем же hook-ом.
- todo/plan-карточка и nudge-правила.
- Skills: нативный каталог Pi + наши источники (`bundled-skills/`, `.harbor/skills`, extra dirs),
  сохранить per-source тоглы и лог `skill-usage.jsonl`.
- Гейт: те же smoke-сценарии + проверка, что Plan-режим не может писать/шеллить.

### Этап 4 — checkpoints (4–6 дней)

- Свой git-слой: снапшот на run (worktree/stash в отдельный ref), `restore`, `compare` → `vscode.diff`
  (переиспользовать `src/checkpointEditors.ts`).
- UI-карточка checkpoint'а без изменений формата.
- Гейт: restore возвращает файлы, compare открывает диффы, «давние» checkpoint'ы чистятся.
- Риск: это единственный крупный блок, который в Pi пишется с нуля — если этап 0 покажет, что
  pi-пример `git-checkpoint.ts` покрывает 80 %, объём падает.

### Этап 5 — MCP, провайдеры, компакция (4–6 дней)

- Jira/Confluence native + кастомные серверы через MCP-расширение Pi; сохранить
  `agentPanel.mcp.lazyTools` / `toolsOnDemand` семантику на exposure Pi.
- `src/mcp/largeResult.ts` заменить штатной обрезкой Pi (> 20 KB → файл), проверив формат пути для модели.
- Providers Setting → `models.json` (или custom `ModelRuntime`); `harborCompactionInputBudget` → `reserveTokens`.
- Гейт: Jira search/issue/worklog, Confluence page, Figma MCP, `http_request`, компакция на длинной сессии,
  prompt cache (результат этапа 0).

### Этап 6 — WebStorm, Figma, упаковка, выпиливание форка (5–8 дней)
✅ **Статус: этап выполнен (закрыт).** JetBrains-сайдкар и Figma-хост бегут на Pi (`src/figmaPiTurn.ts` →
`out/figmaSidecar.js`), дефолт переключён, `agentPanel.runtime` и Cline-адаптер (`src/clineRuntime.ts`)
сняты; `agentLoop.ts` при недоступном Pi-чанке кидает `PiUnavailableError`. Удаление артефактов форка
(`vendor/cline`, `@cline/sdk`, `scripts/bundle-cline.js`, `out/clineBundle.js`, `.harbor/skills/cline-sdk`)
и переезд архива патчей в `docs/cline-fork-patches.md` — волна 2 этапа. Гейт: `npm run lint` чистый,
522/522 тестов; полный регресс-гейт / WebStorm / Figma smoke — см. «Не проверялось» в §6.

- JetBrains: Pi по RPC-режиму (или тот же in-process путь, что на этапе 0) → `packages/harbor-core` /
  `out/harborSidecar.js`; зеркалить host-only фиксы по [jetbrains-port.md](jetbrains-port.md).
- Figma: `figmaClineTurn.ts` → порт; canvas tools через `registerTool`.
- Переключить дефолт `agentPanel.runtime = "pi"`, снять Cline-адаптер, удалить `vendor/cline`,
  `node_modules/@cline/*`, `scripts/bundle-cline.js`, патчи из `vendor/README.md`; обновить
  `docs/architecture.md`, `AGENTS.md` (runtime-раздел), `package.json` deps.
- Гейт: полный регресс-гейт VS Code + WebStorm acceptance checklist + Figma smoke; один релиз на флаге
  «прожить» до удаления форка.

## 6. Критерии паритета (Definition of Done)

- [x] Agent / Plan / Ask: режимы, стрим, Stop, ошибки, повтор, regenerate/edit — host-смоки §13 + `npm test`
- [x] Approvals: master-флаг + 6 групп, модал/диалог (`tool_call` → `requestHarborToolApproval`, §13)
- [x] Checkpoints: снапшот на run, restore, compare, карточка (`src/piCheckpoints.ts`, §13)
- [x] Skills: каталог и per-source тоглы на Pi (`additionalSkillPaths`); JSONL usage-log больше не пишется (легаси-хелпер)
- [x] MCP: Jira/Confluence native (чтение + запись + Tempo), Figma, custom, lazy/on-demand (`tests/piMcpExposure.test.js`)
- [x] Компакция: порог на нашем trigger (`reserveTokens`), карточка в UI (§13)
- [x] Prompt cache: маркеры принимает шлюз, cache-hit у Pi и Cline одинаковый (spike, `docs/pi-runtime-spike.md`)
- [x] `code_nav` / `rename_symbol` / `http_request` / `@`-mentions / vision-fallback (§13)
- [x] Под-агенты (`spawn_agent`) с наследованием режима и MCP-тулов (§13)
- [x] Ретенция сессий: `HARBOR_MAX_LIVE_SESSIONS` (env-алиас `CLINE_MAX_LIVE_SESSIONS` сохранён), idle-evict
- [x] VS Code нативный путь без sidecar-процесса (`src/harborCoreInProcess.ts`)

Не проверялось в этом документе: полный регресс-гейт VS Code + WebStorm acceptance checklist + Figma smoke
после снятия флага (гейт этапа 6 в §5), замер памяти процесса, поведение `steer` при активной компакции.

## 7. Откат

- Флага `agentPanel.runtime` больше нет: настройка удалена из `package.json`, `src/config.ts`, webview и
  `media/panel.shell.html`; stale-значение `runtime: "cline"` в пользовательских settings игнорируется.
- **Откат — только через git-тег / release.** Cline-рантайм из репозитория удалён (`src/clineRuntime.ts`,
  `@cline/sdk`, форк `vendor/cline`, `out/clineBundle.js`), отката настройкой нет.
- Если Pi-чанк недоступен, `runAgentTurn` кидает `PiUnavailableError` с диагностикой и подсказкой
  «Выполните `npm run compile` (шаг bundle-pi)» — чат не «тихо» уходит в другой рантайм.
- Стоп-условие миграции (считаем эксперимент неудачным): этап 3 или 4 выходит за 2× оценку, либо prompt
  cache / компакция деградируют более чем на 10 % на реальных сессиях. *(Условие осталось историческим:
  этапы закрыты.)*

## 8. Риски и открытые вопросы

Статус рисков (этап 6 закрыт): ESM в extension host, in-process MCP-клиенты, checkpoint-паритет, компакция
и prompt cache закрыты на практике (§13). Открытые количественные вопросы: память процесса на живых
сессиях, поведение `steer` при активной компакции, повторные порты при обновлении Pi. Экспертиза по форку:
архив патчей должен переехать из `vendor/README.md` в `docs/cline-fork-patches.md` (волна 2 этапа 6).

| Риск | Влияние | Проверка |
|---|---|---|
| Pi ESM не грузится в VS Code extension host | sidecar-процесс → конфликт с требованием «VS Code path does **not** require a sidecar» | этап 0, вопрос 1 |
| In-process MCP-клиенты Jira/Confluence не подключаются | переписывание `jiraNative.ts` / `confluenceNative.ts` на stdio-мост | этап 0, вопрос 2 |
| Checkpoint-паритет дороже ожидаемого | +4–6 дней | этап 4, пилот на 3 сценариях |
| Компакция/кэш на 1M-окнах и LiteLLM ведут себя иначе | деградация качества и стоимости | этапы 0 и 5 на реальных чатах |
| Pi < 1.5.2 меняет API (SDK помечен как развивающийся) | повторные порты | зафиксировать версию, следить за changelog пакета |
| Расхождение с WebStorm/Figma при переносе порта | двойная работа | порт в `packages/`/`src/runtime/`, гейт после каждого этапа |
| Потеря накопленной экспертизы по форку (9 патчей) | вернувшиеся баги | часть закрыта в апстриме Pi; остальное — зафиксировать в `vendor/README.md` перед удалением |

Не проверено (и не утверждается): наличие в Pi нативных todo/plan-инструментов, точная семантика
`SessionManager` при внешнем сторе, поведение `steer` при активном compaction.

## 9. Сводная оценка

| Этап | Дни (оценка) |
|---|---|
| 0 — спайк | 2–3 |
| 1 — порт | 3–5 |
| 2 — Pi-адаптер Agent | 5–8 |
| 3 — guardrails | 4–6 |
| 4 — checkpoints | 4–6 |
| 5 — MCP/провайдеры/компакция | 4–6 |
| 6 — WebStorm/Figma/упаковка | 5–8 |
| **Итого** | **27–42** (≈ 6–8 недель одного разработчика) |

Оценка выше изначальной (3–5 недель) намеренно: разбор доков показал, что checkpoints, approvals,
plan-mode и subagents в Pi — примеры-расширения, а не ядро, и их придётся поддерживать самим.

## 10. Что в скоуп не входит

- Замена собственных UI-компонентов и стора сессий на Pi-формат (JSONL) — только адаптация, не переезд.
- Переход на codemode/tool_search как обязательный режим (можно включить позже отдельно).
- Мультипровайдерные плюшки Pi (image/classifier-модели, `models.generateImages`) — вне задачи.
- Изменения в Figma-плагине сверх адаптера runtime.

## 11. Лицензия и third-party notices

Проверено на пакете `@earendil-works/pi-coding-agent@1.5.2` и репозитории `github.com/earendil-works/pi`:

- Лицензия **MIT**, `Copyright (c) 2025 Mario Zechner`. Тот же MIT у `pi-agent-core` и `pi-ai`.
- Разрешено использование, модификация, распространение, сублицензирование и продажа, в том числе в закрытом
  корпоративном продукте; copyleft и требования открывать наши изменения нет; ребрендинг допускается
  (в доках Pi есть раздел «Fork and rebrand Pi»).
- **Нюанс:** в npm-тарболе файла `LICENSE` нет (`files` включает только `dist`, `docs`, `examples`,
  `schemas`, `CHANGELOG.md`). MIT требует сохранять copyright-notice в копиях и «substantial portions»,
  поэтому при бандлинге Pi в VSIX обязан появиться notice с текстом из репозитория.
- Сервисы Pi (`radius.pi.dev`: `/share`, `/bug`, OAuth-логин Radius) — не код и нами не используются.
- 22 runtime-зависимости (`pi-mcp`, `pi-codemode`, `quickjs-wasi`, `typebox`, `undici`, `diff`, `minimatch`, …) —
  обычный OSS (MIT / Apache-2.0 / ISC), их notices собраны в `THIRD-PARTY-NOTICES` (корень репозитория).

✅ **Сделано (этап 6):** Pi и его runtime-зависимости описаны в `THIRD-PARTY-NOTICES` в корне репозитория —
полный текст MIT + copyright-строка; в npm-тарболе `@earendil-works/*` файла LICENSE нет (нюанс выше),
поэтому текст взят из репозитория github.com/earendil-works/pi. Файл — источник для раздела лицензий VSIX / плагина.

## 12. С чего начинается новая сессия

_Исторический раздел: этап 0 уже выполнен (спайк закрыт, результаты — `docs/pi-runtime-spike.md`); как стартовую инструкцию его использовать нельзя._ Стартовая задача для агента в новой сессии (этап 0 из §5):

> Реализуем [docs/pi-runtime-migration.md](pi-runtime-migration.md), этап 0 — спайк. Нужно ответить на три
> вопроса: (1) грузится ли ESM-пакет `@earendil-works/pi-coding-agent` в VS Code extension host 1.101
> через `import()` из CJS-extension; (2) можно ли подключить наши in-process MCP-клиенты
> (`src/mcp/jiraNative.ts`, `confluenceNative.ts`) как серверы Pi; (3) какие флаги `models.json`
> (`promptCacheKeyMode`, `supportsCacheControlOnTools`, `sessionAffinityFormat`) принимает корпоративный
> шлюз Severstal. Результат — `docs/pi-runtime-spike.md` и решение go/no-go. Платформа: VS Code.
> Поведение продукта не меняем, код в `src/` — только в изолированной ветке спайка.

## 13. Первый срез Pi-адаптера (реализовано)

Переключение ядра (исторически): до этапа 6 ядро выбиралось настройкой `agentPanel.runtime` (`cline` / `pi`);
сейчас переключателя нет — `runAgentTurn` в `src/agentLoop.ts` всегда идёт в `runPiAgentTurn`, через него
ходят и VS Code-панель, и headless-хост. Stale-значение `runtime: "cline"` в settings игнорируется.

Что уже работает на Pi (проверено в extension host VS Code 1.101, Node 22.15.1):

| Блок | Где | Статус |
|---|---|---|
| Типы хода и выбор рантайма | `src/runtime/agentRuntime.ts` | ✓ |
| Pi-раннер: живая сессия на чат, стрим, Stop, usage, TTFT, tool-карточки | `src/runtime/piTurnRunner.ts` | ✓ |
| Loopback-прокси: CA из `~/.harbor/certs/pinned` / `NODE_EXTRA_CA_CERTS`, ключ на запрос (Keycloak-refresh для Gennady), 401-retry | `src/runtime/piGatewayProxy.ts` | ✓ |
| Сборка Pi в один ESM-чанк (`createRequire`-баннер) | `scripts/bundle-pi.js` → `out/pi/pi.mjs` | ✓ |
| Диспетчер в `runAgentTurn`, освобождение ресурсов в `dispose()` | `src/agentLoop.ts`, `src/agentPanelProvider.ts` | ✓ |
| Настройки Harbor в промпте: кастомный system prompt, identity продукта/модели, язык рассуждений, prompt режима | `buildPiAppendPrompt` в `piTurnRunner.ts` (через `src/i18n.ts`) | ✓ |
| Правила воркспейса (AGENTS.md / project context files) | `DefaultResourceLoader` с `noContextFiles: false` | ✓ |
| Skills: каталог из `~/.harbor/skills`, `.harbor/skills`, extra dirs | `additionalSkillPaths` (SKILL.md — тот же формат) | ✓ |
| MCP: Jira/Confluence native, Figma, custom — read-only, с учётом lazy/on-demand | `createHarborMcpTransport` + `getMcpManager()` | ✓ |
| Approvals: master-флаг + группы (`tools.autoApprove`, `tools.approvals`) + модал | inline-extension `tool_call` → `requestHarborToolApproval` | ✓ |
| Agent-режим: `edit`, `write`, `bash` (read-only режимы — без них) | `AGENT_TOOLS` / `READ_ONLY_TOOLS` по `modeDef.tools` | ✓ |

Сборка и проверка:

```bash
npm i @earendil-works/pi-coding-agent@1.5.2   # теперь — обязательная зависимость package.json
npm run build:pi                              # out/pi/pi.mjs (14 МБ)
npm run lint && npm test                      # tsc + 350 тестов
```

Host-прогоны (VS Code 1.101):

- «прочитай version из package.json» → `version: 2.9.x`, tool-шаги `grep`/`read` с файлами и числом совпадений;
- «выполни echo harbor-pi-ok» → карточка `run_commands`, в результате `harbor-pi-ok`;
- «создай note.txt с текстом hello» → карточка `editor`, файл создан с нужным содержимым.

Ограничения среза (сознательно):

- `find` по умолчанию не активен: Pi-тул требует `fd`, которого нет в системе по умолчанию
  (включается через `tools_activate`, когда `agentPanel.tools.onDemand` не выключен);
- карточки инструментов Pi маппятся на Cline-имена (`read→read_files`, `grep→search_codebase`,
  `ls→list_files`) и получают `metrics` (файлы, число совпадений, строки), поэтому в ленте видно
  «прочитал X», «искал Y (N)», а у ошибок — текст причины;
- история сидируется best-effort через `SessionManager.appendMessage`, а не из JSONL;
- `npm run compile` включает `bundle-pi` (после `clean-out`), поэтому чанк `out/pi/pi.mjs` всегда в `out/`.

Закрыто сверх первого среза (этапы 3–5, паритет из §6):

- **git-guard**: `harborBlockedGitCommandReason` в `tool_call`-хуке Pi — commit / push / широкие
  add / discard блокируются до approvals, включая многострочные bash-скрипты
  (`src/gitCommandGuardExtension.ts`, `tests/piGitGuard.test.js`);
- **Plan / Ask**: read-only политика закрывает write/shell тулы (`piReadonlyBlockReason`), loadout
  не предлагает `powershell` в read-only режимах, MCP отдаётся только read-only;
- **MCP-запись**: в Agent-режиме отдаются и write-инструменты, каждый вызов проходит approvals
  (`mcp`-группа) — `tests/piMcpExposure.test.js`;
- **Ретенция живых сессий**: LRU-кап `PI_MAX_LIVE_SESSIONS = 12` + idle-evict по
  `agentPanel.sessions.idleEvictMinutes` (`src/runtime/piSessionRetention.ts`); host-сигналы
  жизненного цикла чата приходят через фасад `src/runtime/chatSessions.ts` и форвардятся в Pi;
- **Компакция**: порог `agentPanel.autoCompact` выражен как `reserveTokens` в
  `~/.harbor/pi-agent/settings.json` (`compaction.modelOverrides`, `src/compactionBudget.ts`),
  карточки «⚙ Compact context…» / «⚙ Context compacted» в ленте;
- **Checkpoints**: снапшот воркспейса до хода (`git ls-files -co --exclude-standard`, fallback —
  обход дерева), restore и compare с диффами в `vscode.diff` (`src/piCheckpoints.ts`), карточка
  `checkpoint` в том же формате, что у Cline;
- **Sub-agents**: `spawn_agent` — вложенная Pi-сессия на той же модели, наследует режим
  (Plan / Ask → read-only тулы) и MCP-серверы, один уровень вложенности, gate
  `agentPanel.subagents.enabled`.
- **Контекст хода**: `src/piTurnPrompt.ts` собирает тот же блок, что Cline-путь — инлайн файлов из
  вложений, спец-упоминания (@problems / @terminal / @url), IDE-контекст (активный файл, вкладки,
  git status, диагностика) с режимом `agentPanel.turnContext.followUps` на follow-up-ходах;
- **Vision**: картинки уходят в Pi как `ImageContent` (пиксели), для flash-моделей — описание
  vision-хелпером с отбрасыванием пикселей; тулы `inspect_images` и `ask_question`;
- **Extra-тулы хоста на Pi** (`src/piTools.ts` — адаптер `createTool` → Pi custom tool):
  `update_todo` (план-карточка через `withTodoStepEmitter`), `verify_edits`, `http_request`,
  `remember`, `code_nav` / `rename_symbol`, `inspect_images`, `fetch_web_content`, `ask_question`
  (диалог с пользователем через QuickPick / InputBox);
- **Prompt-правила**: полный набор (сохранён из прежнего рантайма) — full paths, batch reads, output tokens, verify + 
  evidence, TDD, sub-agents, todo-нарратив, vision inspect, Plan (`<proposed_plan>`), Ask и
  кастомные read-only режимы (`buildPiAppendPrompt`).

- Откат флагом (`agentPanel.runtime = "cline"`) недоступен: настройка удалена, откат только через git-тег / release (см. §7).

### Как проверить, что включён Pi

0. **Статус-бар VS Code**, справа: `Harbor: Pi` (жёлтый фон, пока чанк `out/pi/pi.mjs` не собран; клик — подробности).
1. **Command Palette → «Harbor Agents: Show agent core»** (`agentPanel.showRuntime`) — показывает ядро
   (`Pi (@earendil-works/pi-coding-agent)`), число провайдеров/моделей и наличие собранного Pi-чанка.
2. **Busy-line панели** в начале хода: `Pi · <model>`.
3. Настройки `agentPanel.runtime` больше нет: переключателя ядра в Settings нет, stale-значение
   `runtime: "cline"` в settings.json игнорируется.
4. Косвенно: после первого Pi-хода появляется `~/.harbor/pi-agent/models.json` (и `probe`-подобный
   loopback-прокси в процессе хоста), а в режимах Plan / Ask в чате доступны только read-only инструменты.
