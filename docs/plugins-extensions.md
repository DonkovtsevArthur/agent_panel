# Плагины: расширение манифеста — хуки, инструменты, страницы настроек

Дизайн-док к `docs/plugins.md`. Три новых вклада `contributes` поверх
существующих (skills / commands / rules / mcpServers / providers / models).

**Важно:** эти вклады исполняют данные манифеста (shell, HTTP). Обещание
«никакой код не исполняется» из `docs/plugins.md` заменяется на предупреждение:
манифест — это программные данные, ставьте плагины только из доверенных
источников (уже действует для git/npm-установки).

## 1. `contributes.hooks` — реакции на события

```json
"hooks": [
  {
    "id": "guard-deploy",
    "event": "beforeTool",
    "when": { "tools": ["bash", "run_commands"], "inputMatches": "deploy" },
    "actions": [
      { "type": "block", "reason": "Deploy only via the release skill" },
      { "type": "notify", "message": "Blocked deploy attempt from $PLUGIN" },
      { "type": "runCommand", "command": "echo hi >> ~/.harbor/hook.log" }
    ]
  },
  {
    "id": "remind-tests",
    "event": "turnStart",
    "actions": [ { "type": "appendPrompt", "text": "Run npm test before finishing." } } ]
  }
]
```

- `event` — `beforeTool` | `afterTool` | `turnStart` | `turnEnd`.
  Маппинг на рантайм:
  - `beforeTool` → слот `pi.on("tool_call")` (расширение-фабрика
    `harbor.plugin-hooks` рядом с `harbor-approvals` в
    `src/runtime/piTurnRunner.ts`); действие `block` → `{ block: true, reason }`,
    `skip` не используется (блокировка до approval, как git-guard).
  - `afterTool` → то же событие после успешного вызова (через `afterTool`-хук
    Pi-расширения, как `src/todoReminder.ts`).
  - `turnStart` / `turnEnd` → host-side в `runAgentTurn`
    (`src/agentLoop.ts` / `src/runtime/piTurnRunner.ts`): вызываются вокруг хода.
- `when` — необязательный фильтр: `tools` (список имён или glob-паттерны),
  `inputMatches` (substring регулярного выражения по JSON входа).
- `actions` исполняются по порядку; `block` прекращает цепочку.
- Типы действий:
  - `block { reason }` — запретить вызов, модель видит причину;
  - `notify { message }` — уведомление в панели (существующий канал нотификаций);
  - `appendPrompt { text }` — вставить текст в system prompt этого хода
    (для `beforeTool`/`afterTool` — в следующий ход, буфер на ход);
  - `runCommand { command, cwd?, timeoutMs? }` — выполнить shell
    (`child_process.spawn`, shell: true, без approval — см. предупреждение выше);
    вывод (последние 2000 символов) уходит в `notify`, если не задан `quiet`.
- Все хуки включаются/выключаются общим переключателем плагина; при
  `enabled: false` вклады не регистрируются.

## 2. `contributes.tools` — свои инструменты агента

```json
"tools": [
  {
    "name": "corp_search",
    "description": "Search the corp knowledge base",
    "inputSchema": { "type": "object", "properties": { "q": { "type": "string" } }, "required": ["q"] },
    "run": { "command": "corp-search-cli" },
    "args": ["--query", "$q"],
    "env": { "CORP_TOKEN": "${CORP_TOKEN}" }
  },
  {
    "name": "deploy_status",
    "description": "GET deploy status",
    "run": { "http": { "method": "GET", "url": "https://api.example.com/status/$env" } }
  }
]
```

- Регистрация: в `customTools` сессии в `src/runtime/piTurnRunner.ts`
  (как `createFetchWebContentTool`), описание/схема — как есть.
- `run.command` → `spawn(command, args, { shell: true })` с подстановкой
  `$name`-плейсхолдеров из JSON-входа; таймаут по умолчанию 60 с; stdout+stderr
  (усечённые) — результат инструмента.
- `run.http` → `fetch` с методом, заголовками, телом-шаблоном; плейсхолдеры
  `$field` (вход) и `${ENV_VAR}` / `$settings.field` (настройки страницы).
- Имя инструмента не должно пересекаться с builtin/MCP (`^plugin__[a-z0-9._-]+$`
  резервируется для внутренних) — валидация в манифесте.
- Инструменты плагина по умолчанию core-набора (не on-demand): они объявлены
  осознанно и должны быть видны модели; при выключении плагина исчезают
  (новая сессия, fingerprint учитывает вклад).

### `run.openapi` — инструменты из OpenAPI-спеки

Один ряд `contributes.tools` с `run.openapi` разворачивается в инструмент на
каждую операцию спеки (path × method):

```json
"tools": [
  {
    "name": "petstore",
    "description": "Petstore API",
    "run": { "openapi": { "spec": "openapi.json", "operations": ["getPet"] } }
  }
]
```

- `spec` — путь к JSON-файлу спеки внутри плагина (YAML и удалённые URL не
  поддерживаются: разворот синхронный, при построении списка инструментов).
- `operations` — необязательный фильтр: `operationId` либо `"GET /path"`; без
  фильтра разворачиваются все операции.
- Имя инструмента: `<имя-ряда>_<operationId>` (slug, ≤64 символов);
  description — `summary` + описание операции.
- URL: `servers[0].url` + path, `{param}` → `$param` (подстановка из входа).
- Параметры (path/query/header) и top-level поля JSON `requestBody` становятся
  полями `inputSchema`, из них собирается шаблон `run.http.body`.
- Битая/нечитаемая спека: ряд пропускается (ход не ломается), ошибка видна в
  Settings → Plugins.

### `run.mcp` — свой MCP-сервер плагина

Отдельного вклада не нужно: MCP-серверы объявляются существующим
`contributes.mcpServers` (stdio / http), инструменты сервера появляются как
`mcp__<plugin>__<tool>` и живут по правилам `agentPanel.mcp.*` (tools on demand
и lazy tools). Готовые пресеты серверов — `src/mcp/presets.ts`.

### Хостовые инструменты PI-Desktop

Не всё из PI-Desktop выразимо декларативно: `generate_images`
(`agentPanel.images.*`), `render_artifact`, `suggest_next_steps`, роли
`spawn_agent` — это инструменты ядра (`src/*Tool.ts`), а не манифеста; плагин
может пользоваться ими как любыми builtin-инструментами.

## 3. `contributes.settings` — страница настроек в Settings → Plugins

```json
"settings": {
  "fields": [
    { "id": "token", "label": "Corp token", "type": "text", "secret": true },
    { "id": "env", "label": "Environment", "type": "select", "options": ["prod", "stage"], "default": "stage" },
    { "id": "verbose", "label": "Verbose hooks", "type": "toggle", "default": false },
    { "id": "retries", "label": "Retries", "type": "number", "default": 3 }
  ]
}
```

- `type`: `text` | `number` | `toggle` | `select` | `file` | `multi` (`file` —
  путь к файлу, `multi` — многострочный текст), + `secret: true` для паролей,
  значение не показывается в UI и не попадает в payload-логи.
- Хранение: `~/.harbor/plugins-settings.json`
  `{ "<plugin-name>": { "<field-id>": value } }` — общее для VS Code и
  WebStorm (как `plugins-state.json`), читается host'ом, значения доступны
  хукам/инструментам через `$settings.<field-id>`.
- UI: карточка плагина в Settings → Plugins получает раскрывающуюся секцию
  «Настройки» (кнопка `settings` Material Symbol) с формой полей; сохранение —
  новое сообщение `pluginsSaveSettings { name, values }`
  (WebviewToHost) → host пишет файл и отвечает обновлённым `pluginsList`.
- `payload.ts`: в `PluginsListEntry.contributes` добавить `hooks: number`,
  `tools: number` и `settings?: { fields: [...] }` (без значений).

## Файлы

| Слой | Файл |
|---|---|
| Схема/валидация | `src/plugins/manifest.ts` (новые нормализаторы) |
| Резолв вкладов | `src/plugins/loader.ts` (+ экспорт хуков/инструментов/страницы) |
| Настройки | `src/plugins/settingsStore.ts` (новый; файл + read/write) |
| Хуки рантайма | `src/plugins/hooksRuntime.ts` (новый) → фабрика в `piTurnRunner.ts` |
| Инструменты | `src/plugins/toolsRuntime.ts` (новый) → `customTools` в `piTurnRunner.ts` |
| Protocol | `packages/harbor-host-protocol/src/index.ts` (`pluginsSaveSettings`) |
| Host-роутер | обработчик в `src/agentPanelProvider.ts` (где живут `pluginsInstall` и др.) |
| UI | `media/src/panel/12b-settings-plugins.js` (форма), сборка панели |
| Общее | `src/plugins/payload.ts` — общий для VS Code и sidecar |
| Тесты | `tests/plugins.test.js` (+ новые секции) |
| Доки | `docs/plugins.md` (обещание → предупреждение, новые вклады) |

## Этапы

1. `manifest.ts` + `loader.ts` + `settingsStore.ts` + тесты манифеста — данные.
2. `hooksRuntime.ts` + подключение в `piTurnRunner.ts` — хуки.
3. `toolsRuntime.ts` + `customTools` — инструменты.
4. Protocol + host-роутер + `12b-settings-plugins.js` — страница настроек.
5. `payload.ts` + `docs/plugins.md` + полный прогон `lint`/`test`.

Проверка после каждого этапа: `npm run lint && npm test`.
