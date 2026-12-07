# Плагины Harbor Agents

Плагин — папка с манифестом `harbor-plugin.json` и markdown/JSON-файлами, которая
расширяет агента: скиллы, slash-команды, правила (system prompt), MCP-серверы,
а также LLM-провайдеры и модели.
Пользователь пишет данные, Harbor их подключает.

Три вклада описывают исполняемое поведение — **хуки**, **инструменты** и
**страница настроек** (разделы ниже): они выполняют shell-команды и
HTTP-запросы без подтверждения, поэтому ставьте плагины только из
доверенных источников. Детальная схема: [plugins-extensions.md](plugins-extensions.md).

Управление: **Settings → Plugins** (VS Code и WebStorm — общие):

- список установленных плагинов с версией, источником и вкладами;
- переключатель **вкл/выкл** (состояние общее для обоих IDE, хранится в
  `~/.harbor/plugins-state.json`);
- установка из **локальной папки / git-репозитория / tarball (`.tgz`) /
  npm-пакета** — глобально (`~/.harbor/plugins`, все проекты) или в текущий
  проект (`<workspace>/.harbor/plugins`);
- удаление и открытие папки плагина.

Плагин с ошибками в манифесте показывается со списком проблем и ничего не
подключает.

## Структура плагина

```
my-plugin/
├── harbor-plugin.json      # манифест (см. ниже)
├── skills/                 # вклад: скиллы (каждая подпапка = SKILL.md)
│   └── deploy/
│       └── SKILL.md
├── commands/               # вклад: slash-команды, *.md → /имя-файла
│   └── release.md
├── rules/                  # вклад: правила, *.md → в system prompt
│   └── style.md
└── README.md
```

## Манифест

```json
{
  "name": "my-plugin",
  "version": "0.1.0",
  "displayName": "My plugin",
  "description": "Что делает плагин",
  "contributes": {
    "skills": ["skills"],
    "commands": ["commands"],
    "rules": ["rules/*.md"],
    "mcpServers": [
      {
        "id": "jira",
        "name": "Jira (corp)",
        "transport": "stdio",
        "command": "npx",
        "args": ["-y", "mcp-atlassian"],
        "env": { "JIRA_URL": "https://jira.example.com" }
      },
      {
        "id": "search",
        "name": "Search API",
        "transport": "http",
        "url": "https://mcp.example.com/mcp"
      }
    ],
    "providers": [
      {
        "id": "corp",
        "name": "Corp LLM Gateway",
        "baseUrl": "https://llm.example.com/v1/",
        "apiKeyEnv": "CORP_LLM_KEY"
      }
    ],
    "models": [
      {
        "id": "corp-chat",
        "label": "Corp Chat",
        "apiModelId": "chat-4",
        "contextWindow": 200000,
        "maxOutputTokens": 8192,
        "enabled": true
      }
    ]
  }
}
```

- `name` — обязателен, `^[a-z0-9][a-z0-9._-]{0,63}$`; это же id для вкл/выкл.
  Плагин с тем же `name` в проекте перекрывает глобальный.
- Пути в `contributes` — только относительные, внутри папки плагина.
- `skills` — каталоги, чьи прямые подпапки являются скиллами (`SKILL.md`),
  как `<workspace>/.harbor/skills`.
- `commands` — каталоги с `*.md`; шаблон поддерживает `$ARGUMENTS`
  (см. «slash-команды»); пользовательские команды из `.harbor/commands`
  имеют приоритет над плагинными.
- `rules` — файл `*.md`, каталог или `dir/*.md`; текст попадает в system prompt
  каждого хода (как `AGENTS.md`).
- `mcpServers` — декларативные MCP-серверы (`stdio` с `command`/`args`/`env`
  или `http` с `url`). Id сервера префиксуется именем плагина
  (`my-plugin-jira`), поэтому не конфликтует с пользовательскими серверами.
  Такой сервер виден в **Settings → MCP Servers**, но управляется только
  плагином: редактировать/удалять/выключать его оттуда нельзя.
- `providers` — LLM-провайдеры в формате **Settings → Providers & Models**:
  `id`, `name`, `baseUrl`, `statusUrl?`, `protocol?` (`openai`/`anthropic`),
  `promptCache?`. Секрет так не передаётся: укажите `apiKeyEnv` — имя
  переменной окружения (значение берётся из окружения IDE) — либо `apiKey`
  со ссылкой вида `${CORP_LLM_KEY}`. Провайдер подключается во всех проектах
  сразу (для глобальной установки) и виден в **Settings → Providers & Models**
  с бейджом «Плагин»: редактирование/удаление/«Получить модели» оттуда
  выключены — настройки правятся в манифесте.
- `models` — модели провайдеров: `id`, `providerId` (обязателен, если
  у плагина не ровно один провайдер; `apiModelId?`, `label?`,
  `contextWindow?`, `maxOutputTokens?`, `enabled?`, `favorite?`,
  `supportsVision?`). Видны в Settings с бейджом «Плагин» и тоже
  только для чтения.
- Пользовательские провайдеры/модели с тем же `id` имеют приоритет:
  плагин только добавляет новые строки и не перетирает чужие.

## Хуки (`contributes.hooks`)

Декларативные реакции на события хода, без кода плагина:

- события: `beforeTool`, `afterTool`, `turnStart`, `turnEnd`;
- фильтр `when`: `tools` (имена или `*`-паттерны) и `inputMatches`
  (regexp по JSON-входу инструмента);
- действия: `block` (запретить вызов с причиной — модель видит и продолжает),
  `notify` (сообщение в ленту), `appendPrompt` (текст в system prompt),
  `runCommand` (shell, таймаут по умолчанию 60 с).

```jsonc
"hooks": [
  {
    "id": "no-force-push",
    "event": "beforeTool",
    "when": { "tools": ["bash"] },
    "actions": [{ "type": "block", "reason": "force push запрещён правилами проекта" }]
  }
]
```

## Инструменты (`contributes.tools`)

Свои инструменты агента, объявленные данными: shell-команда или HTTP-запрос.
Имя — `^[a-z][a-z0-9_]{0,63}$`, без пересечений со встроенными (`read`,
`bash`, …) и префиксом `mcp__`. Подстановки в `args` / `env` / `url` /
`headers` / `body`: `$field` (поле входа), `${ENV_VAR}` (окружение),
`$settings.id` (страница настроек). В Plan/Ask такие инструменты не
регистрируются; в Agent работают без approval.

```jsonc
"tools": [
  {
    "name": "deploy_status",
    "description": "Статус последнего деплоя окружения",
    "inputSchema": { "type": "object", "properties": { "env": { "type": "string" } } },
    "run": { "command": "curl -s https://deploy.example.com/status/$env" },
    "timeoutMs": 30000
  }
]
```

## Страница настроек (`contributes.settings`)

Форма в карточке плагина (Settings → Plugins, кнопка «настройки»): поля
`text` (секрет — `secret`), `number`, `toggle`, `select`. Значения хранятся в
`~/.harbor/plugins-settings.json` (общий для VS Code и WebStorm), маскируются
в списках и доступны хукам/инструментам через `$settings.<id>`.

```jsonc
"settings": {
  "fields": [
    { "id": "api_token", "label": "API token", "type": "text", "secret": true },
    { "id": "retries", "label": "Повторы", "type": "number", "default": 3 }
  ]
}
```

## Установка

**Settings → Plugins → поле установки** (слева направо: поле, область, кнопка
«Установить»):

| Источник | Пример |
|---|---|
| Локальная папка | `/home/me/harbor-plugins/my-plugin` |
| Git-репозиторий | `https://github.com/org/repo.git` |
| Tarball | `/home/me/my-plugin-0.2.0.tgz` или `https://…/my-plugin.tgz` |
| npm-пакет | `@acme/harbor-plugin` |

Область **«Все проекты»** ставит плагин в `~/.harbor/plugins`, **«Этот
проект»** — в `<workspace>/.harbor/plugins` (можно закоммитить в репозиторий и
раздать команде). Повторная установка того же `name` обновляет плагин.

Из каталога плагина можно положить его в нужный корень и вручную — Harbor
подхватит его при следующем обновлении списка.

## Проверка

1. Установите плагин из локальной папки.
2. Settings → Plugins: плагин в списке, вклады посчитаны, ошибок нет.
3. Скилл виден в **Settings → Skills**, команда — в подсказках composer
   (`/release`), правило — в system prompt, MCP-сервер — в **Settings → MCP
   Servers**, провайдер и модели — в **Settings → Providers & Models**
   (с бейджом «Плагин»).
4. Выключите переключатель плагина — все вклады исчезают; включите —
   возвращаются. Повторите в WebStorm: состояние то же.

## Ограничения

- Произвольного JavaScript в процессе по-прежнему нет — всё описывается JSON.
  Исполняемое поведение дают только хуки и инструменты (shell / HTTP) плюс
  `mcpServers`; свои UI-страницы плагин не рисует — только форма из
  `contributes.settings` в карточке плагина.
- Хуки и инструменты выполняют команды **без подтверждения approval** (как
  MCP-инструменты плагина). Выключение плагина в Settings снимает и хуки,
  и инструменты, и страницу настроек.
- Секреты (API-ключи) в манифест не кладите: `env` в `mcpServers` — обычные
  переменные; секретные значения настраиваются в Settings → MCP Servers, как
  для пользовательских серверов. Для провайдеров используйте `apiKeyEnv` /
  `${VAR}`: в манифест попадает только имя переменной.
- Установка из git/npm выполняет `git clone` / `npm pack` вашим окружением —
  ставьте плагины из доверенных источников.
