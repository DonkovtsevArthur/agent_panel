# Плагины Harbor Agents

Плагин — папка с манифестом `harbor-plugin.json` и markdown/JSON-файлами, которая
расширяет агента: скиллы, slash-команды, правила (system prompt), MCP-серверы,
а также LLM-провайдеры и модели.
**Никакой код не исполняется** — пользователь пишет данные, Harbor их подключает.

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

- Плагин не добавляет исполняемый код и UI-страницы; свои инструменты для агента
  удобнее всего давать через `mcpServers` (или скилл, который зовёт штатные
  инструменты).
- Секреты (API-ключи) в манифест не кладите: `env` в `mcpServers` — обычные
  переменные; секретные значения настраиваются в Settings → MCP Servers, как
  для пользовательских серверов. Для провайдеров используйте `apiKeyEnv` /
  `${VAR}`: в манифест попадает только имя переменной.
- Установка из git/npm выполняет `git clone` / `npm pack` вашим окружением —
  ставьте плагины из доверенных источников.
