# Pi-фичи: план внедрения (бриф новой сессии)

> Самодостаточный бриф для свежей сессии. Контекст предыдущей сессии потерян —
> читай этот файл как единственный источник. После чтения действуй по разделу
> «План волн» без дополнительных вопросов.

## Контекст

- Репозиторий: Harbor Agents (VS Code-расширение), корень workspace. Правила — `AGENTS.md`
  (никаких git commit/push, без сравнений с Cursor, focused diffs, RU/EN тексты синхронно,
  `media/panel.js` не редактировать — только исходники `media/src/panel/` → сборка скриптом).
- Предыдущая сессия: сделаны 5 фиксов скорости (промпт, reasoning effort дефолт medium +
  настройка `agentPanel.reasoningEffort`, keep-alive прокси, фазы до отправки, fingerprint
  dedup), собран и установлен VSIX **2.9.164** (корпоративная сборка `package:corporate`).
  НЕ откатывай эти правки.
- Эта сессия: внедрить 6 фич, взятых у Pi Desktop / Pi-engine. Нумерация — из исследования:
  **1, 2, 3, 4, 7, 8**. Фичи 5 (linked tasks/worktrees) и 6 (голос) — ВНЕ ЗАДАЧИ.

## Жёсткие уроки прошлой сессии (соблюдай!)

1. Fixer-делегат со `scope.write` НЕ имеет Bash. Не проси его запускать npm/скрипты замера —
   он проверяет статически (перечитывание правок), линт/тесты гоняет координатор (я).
2. Брифы делегатам — ограниченные; требуй отчёт, даже если что-то проверить нельзя.
3. После КАЖДОЙ волны: `npm run lint && npm test`; падения чинить до следующей волны.
4. Один делегат в прошлый раз завис (91 вызов без прогресса) — в брифах требуй
   timebox-расследование и минимальные диффы; при зависании — останавливаю.

## Фичи (спеки)

### F1 — cache lifetime + cache warming (п.1)
- Цель: prompt cache держится тёплым между ходами. В бандле Pi есть `cacheWarming`
  (default `"idle"`, до 30 мин), но eligibility требует lifetime у модели в models.json.
- Фикс: `modelsForProvider` (`src/runtime/piTurnRunner.ts` ~стр.306) эмитить
  `promptCache: { short: 300, long: 3600 }` (консервативно, см. docs/models.md:106-112
  в node_modules/@earendil-works/pi-coding-agent).
- `piContextFingerprint` (~стр.369) обязан включать lifetime — иначе переключение не
  пересоберёт контекст (файл models.json кэшируется по fingerprint).
- Проверить, что `writePiCompactionSettings` не затирает чужие ключи settings.json и что
  нигде cacheWarming не выключен; если нужен Settings-тумблер — `agentPanel.promptCache.warming`
  (иначе документируй default-on в отчёте).
- Тесты: modelsForProvider эмитит promptCache; fingerprint меняется при смене lifetime.

### F2 — Anthropic message threads (п.2)
- Цель: каждый запрос шлёт только новые сообщения (`compat.supportsMessageThreads`).
- ⚠️ ОПАСНОСТЬ: включение на гейтвее, который НЕ прокидывает поле `thread`, теряет историю
  (сервер не видит старые сообщения). **Default OFF**, только явный opt-in.
- Фикс: per-provider булев флаг (напр. `messageThreads` в схеме `agentPanel.providers`
  в package.json + nls EN/RU) → в models.json `compat.supportsMessageThreads: true` только
  для этого провайдера; имеет смысл только при `protocol: "anthropic"` (задокументируй,
  при желании жёстко заゲить на anthropic-protocol).
- Где compat собирается: `createContext` (~573-596) / `piProviderCompat` (~294).
- Тесты: compat эмитится только при flag+anthropic; по умолчанию off.

### F3 — `suggest_next_steps`: кнопки «следующие шаги» под ответом (п.3)
- Инструмент: `steps: [{label (≤6 слов, ≤60 симв), prompt (≤2000 симв)}]`, 1..3 шт;
  execute эхо-возвращает; GUI читает payload из tool-call и рисует кнопки под последним
  ответом ассистента; клик → отправка prompt как user-сообщение; сырую tool-карточку
  скрыть/свернуть; RU/EN i18n (паттерн `media/src/panel/01-bootstrap-i18n.js`).
- Бэкенд: найти `harborPiExtraTools` и подключиться через extra-tools путь, НЕ трогая
  piTurnRunner, если возможно (в wave 1 piTurnRunner занят F1/F2; если правка неизбежна —
  отложи её в wave 2 и скажи координатору).
- Гайданс модели — в description/promptSnippet инструмента («вызывай один раз в конце
  завершённого хода, когда есть очевидные продолжения; никогда не вместо ответа»).
- Хост→панель: события tool-call уже доходят до панели, но `argsPreview` обрезан (400 симв) —
  может не хватить; при необходимости выдели отдельное сообщение протокола в
  `src/agentPanelProvider.ts` (в wave 1 этот файл у F3).
- Гейтинг: режимы, где есть todo-tool (не ask); по простоте — не в Plan/Ask.
- Тесты: нормализация/тримминг на бэке; панель собирается — проверяет координатор
  (`node scripts/build-panel.js` входит в compile/package).

### F4 — файловые permission rules `.harbor/permissions.json` (п.4)
- Схема v1: `{version:1, rules:[{action:"allow"|"deny", tool:string, match?:glob}]}`;
  строгая валидация (неизвестные ключи/version mismatch → throw), как
  `validatePermissionRulesFile` у Pi Desktop (см. resources/permission-rules.ts в
  /Applications/Pi Desktop.app/Contents/Resources/resources — референс можно прочитать).
- Файлы: `<workspace>/.harbor/permissions.json` + глобальный `~/.harbor/permissions.json`.
  Строжайший выигрывает: deny > allow между файлами.
- Trust: allow-правила workspace действуют только когда VS Code workspace trusted
  (хелпер `workspaceIsTrusted()` уже есть, используется в buildPiAppendPrompt); deny — всегда.
- Перечитывание на каждый tool-call с mtime-кэшем (правка файла применяется без рестарта).
- Интеграция: `src/toolApproval.ts` → `requestHarborToolApproval` (её вызывает
  harbor-approvals factory в piTurnRunner ПОСЛЕ readonly/git-гардов): deny → block(reason);
  allow → пропустить UI-промпт (approved); нет совпадения → текущий флоу approvals.
  piTurnRunner НЕ трогать.
- Новое: `src/permissionRules.ts` + `tests/permissionRules.test.js` (валидация, glob→regex,
  прецеденсы, trust-гейт, mtime-reload).
- Семантика match: правило `{tool, match}` — `tool` (или `*`) против имени инструмента,
  `match` против input: path для файловых инструментов, command для bash, и т.п.
  (как decideToolCall у Pi Desktop). Glob: `*`, `**`, `?` с экранированием мета.

### F7 — codemode (п.7)
- Pi codemode: модель пишет JS (QuickJS-песочница), зовёт инструменты параллельно,
  в контекст только вывод. Зависимость `pi-codemode` уже в бандле (105 упоминаний
  в out/pi/pi.mjs).
- Выяснить механизм включения (docs/codemode.md + cli.md «Enable codemode» в
  node_modules/@earendil-works/pi-coding-agent/docs) — вероятно, ключ settings.json
  (наш писатель `writePiCompactionSettings`-подобный) или tools-лист сессии.
- Настройка `agentPanel.codemode.enabled`, default **off** (поведенческое изменение,
  корпоративная безопасность) + nls EN/RU; при on — инструмент доступен.
- Взаимодействие с tool loadout onDemand: выяснить, видит ли codemode скрытые тулы
  (ALL_TOOLS) — задокументируй.
- Тесты: wiring настройки; инструмент объявлен iff enabled.

### F8 — virtual models (п.8)
- Цель: выбираемая «виртуальная модель» роутит каждый запрос на физическую по задаче.
- Минимальный дизайн: запись модели с полем вида `virtual: {cheap: "<modelId>",
  heavy: "<modelId>"}` (имена уточни по коду); на старте хода классификация через
  существующий `src/taskComplexity.ts` (trivial/simple → cheap, complex → heavy).
- Резолв ДО `runPiAgentTurn` — там, где собирается `AgentTurnOptions.model`
  (agentPanelProvider / headlessHost / резолвер в `src/modelRouting.ts`); piTurnRunner
  НЕ трогать, если можно.
- Явный выбор пользователем физической модели всегда главнее (роутинг не применяется).
- В статусе и timing-логе показывать РЕЗОЛВЕННУЮ модель (`logTurnRequestParams` уже
  печатает model — убедись, что печатается resolved).
- Пикер в панели: показывать virtual-записи (media/src/panel — эти правки в wave 3,
  когда F3 освободит панель).
- Схема в config.ts (`getEnabledModels` + `enabledModelsSettingsKey` кэш — не сломай;
  config в wave 1 занят F1/F2, поэтому F8 позже).
- Тесты: роутер-классификация, precedence (explicit > virtual), инвалидация кэша.

## План волн (координатор выполняет)

- **Wave 1 (параллельно, файлы не пересекаются):**
  - **A = F4**: `src/permissionRules.ts` (новый), `src/toolApproval.ts`,
    `tests/permissionRules.test.js`. Запрещено: piTurnRunner, config, package.json, media.
  - **B = F1+F2**: `src/runtime/piTurnRunner.ts` (modelsForProvider, piContextFingerprint,
    createContext/compat), `src/config.ts` (флаг провайдера), `package.json`
    (только contributes.configuration + nls-ключи; version НЕ трогать), `package.nls.json`,
    `package.nls.ru.json`, тесты `tests/piPromptCache.test.js`,
    `tests/promptCacheDefaults.test.js`, `tests/turnRequestParams.test.js`.
    Запрещено: media, toolApproval, permissionRules.
  - **C = F3**: исходники `media/src/panel/**`, `src/agentPanelProvider.ts` (протокол,
    если нужен), при необходимости хост-i18n + тесты бэка инструмента (если бэкенд-модуль
    вне piTurnRunner — в нём же). Запрещено: piTurnRunner, config, package.json, toolApproval.
- Координатор: `npm run lint && npm test` → чинить/возвращать.
- **Wave 2: D = F7** (piTurnRunner освободился: config + nls + piTurnRunner + тесты).
- Координатор: verify.
- **Wave 3: E = F8** (config свободен после D, панель свободна после C).
- **Финал**: lint+test; `npm run compile`; бамп version → 2.9.165; удалить старый
  `vscode-agent-panel-*.vsix`; `npm run package:corporate`; удалить установленные
  `donkovtsevarthur.vscode-agent-panel-*` в ~/.vscode/extensions; установить через
  `/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code`
  (НЕ `/usr/local/bin/code` — это Cursor, запрещено); сказать пользователю про
  `Developer: Reload Window`.

## Вне scope

- F5 (linked tasks/worktrees), F6 (голос) — НЕ в этой сессии.
- Никаких git commit/push, drive-by чисток, сравнений с Cursor.
