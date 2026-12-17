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

**Корпоративная сборка** кладёт `davinci-provider` внутрь расширения
(`out/bundled-plugins` → `bundled-plugins` в VSIX / sidecar JetBrains) и при
первом запуске копирует его в `~/.harbor/plugins` (манифест посева
`.harbor-bundled-plugins.json`). Обновление расширения обновляет
нетронутую копию; правки/удаление пользователя не перезаписываются.
Публичная сборка (`HARBOR_CORPORATE=0`) плагин не содержит и не
копирует — корпоративных хостов в ней нет.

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
      },
      {
        "id": "gennadiy",
        "name": "Gennadiy",
        "baseUrl": "https://gw.example.com/gennadiy/v1",
        "auth": {
          "kind": "keycloak-cli",
          "keycloak": {
            "url": "https://sso.example.com",
            "realm": "common",
            "clientId": "my-df"
          }
        }
      }
    ],
    "models": [
      {
        "id": "corp-chat",
        "providerId": "corp",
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
- `provisionSettings: true` у провайдера — при установке/активации плагина
  хост записывает провайдера (с его собственным `id`) и его модели в
  сохранённые настройки (VS Code `agentPanel.providers/models`, WebStorm
  `~/.harbor/settings.json`), а старые модели с тем же `id`, но другим
  `providerId`, перевязывает на этот `id`. Повторный запуск идемпотентен,
  пользовательские `enabled`/`favorite`/лимиты сохраняются. Так
  `davinci-provider` при установке сам создаёт провайдера `davinci` и его
  модели.

### Авторизация провайдера (`providers[].auth`)

Статический ключ — не единственный способ. Есть два вида нестатической
авторизации: `keycloak-cli` (токен Keycloak из общего CLI-стора) и `command`
(**скрипт в плагине**, который сам печатает токен). В обоих случаях Harbor
берёт свежий ключ на каждый запрос и повторяет запрос один раз после `401`.

#### `kind: "keycloak-cli"`

Harbor читает ключ из CLI-стора `~/.local/share/gennadiy/auth.json` (общего с
`gennadiy auth login`) и сам продлевает его refresh-токеном:

```jsonc
"auth": {
  "kind": "keycloak-cli",
  "keycloak": {
    "url": "https://sso.example.com",   // SSO (Keycloak)
    "realm": "common",
    "clientId": "my-df",                // клиент device flow
    "clientSecretEnv": "MY_KC_SECRET"   // опционально: имя env с секретом клиента
  }
}
```

- `kind` — `"keycloak-cli"` или `"command"`; неизвестное значение ошибка
  манифеста (молча переключаться на статический ключ нельзя — провайдер
  выглядел бы настроенным и падал с `401`).
- `keycloak.url` — http(s) URL SSO; `realm` и `clientId` обязательны.
- Секреты в манифест не кладутся: `clientSecretEnv` — только **имя** переменной
  окружения, значение берётся из окружения IDE (как `apiKeyEnv`).
- Такой провайдер получает весь Gennadiy-путь (вход командой «Войти в
  Gennadiy (auth login)», авто-refresh, keep-alive сессии) **на любой сборке**,
  включая Marketplace: публичный VSIX не содержит корпоративных хостов, их
  приносит манифест плагина. Рабочий пример —
  `harbor-plugins/gennadiy-provider/` в этом репозитории.
- Провайдер, добавленный вручную (свой `id`, вклеенный токен), но смотрящий на
  **тот же шлюз** (совпадают origin и путь `baseUrl`; допускается вложенный
  путь), наследует `auth` плагина — иначе такой токен никогда не обновлялся бы
  и умирал бы с `401` через ~30 минут. Собственный `auth` строки не
  перетирается, остальные поля (`id`, `baseUrl`, `apiKey`) остаются
  пользовательскими.
- Наследование также срабатывает по **`id` провайдера плагина**: строка с
  `id` объявленного провайдера (например, `gennadiy`), но с другим написанием
  `baseUrl` (alias-хост, иной путь), получает `auth` плагина — это
  заменяет старый hostname-проб хоста (`/gennadiy/i` по id/name/baseUrl),
  который умел находить такие строки и не давал их токену умереть с `401`.
  Строки с чужим `id` и другим шлюзом `auth` не наследуют (токен плагина не
  уходит на посторонний адрес).
- Если refresh-токен в сторе выдан другому Keycloak-клиенту (например, после
  `gennadiy auth login`), grant отклоняется — рефреш один раз повторяется с
  клиентом из самого токена (`azp`), и сессия продолжает жить без повторного
  входа.

#### `kind: "command"` — код авторизации в плагине

Плагин кладёт свой скрипт и объявляет его; хост **не загружает код в процесс
расширения** — он запускает скрипт отдельным процессом и забирает JSON:

```jsonc
"auth": {
  "kind": "command",
  "command": {
    "exec": "auth.mjs",                  // путь внутри каталога плагина
    "loginCommand": "login.mjs",         // опционально: кнопка входа в карточке и по 401
    "statusCommand": "status.mjs",       // опционально: read-only статус входа
    "loginLabel": {                      // опционально: подпись кнопки (до 64 символов)
      "ru": "Войти через SSO",
      "en": "Sign in with SSO"
    },
    "timeoutMs": 20000,                  // бюджет токен-скрипта (1000..300000)
    "loginTimeoutMs": 180000,            // бюджет входа (1000..600000)
    "env": ["MY_CLIENT_SECRET"]          // какие env пробросить (кроме HARBOR_AUTH_*)
  }
}
```

Контракт запуска:

- argv: `--force`, когда токен надо обновить принудительно (после `401` или
  истёкшего кэша); `--status` для `statusCommand`;
- env: `HARBOR_AUTH_PROVIDER` (id провайдера), `HARBOR_AUTH_DATA_DIR`
  (`~/.harbor/auth/<providerId>`, каталог создаётся хостом с правами `0700`),
  `HARBOR_AUTH_STORE` (legacy: путь к CLI-стору Gennadiy), `HARBOR_AUTH_FORCE`
  (`"1"`), `HARBOR_AUTH_LOGIN` (`"1"` для `loginCommand`),
  `HARBOR_AUTH_STATUS` (`"1"` для `statusCommand`), `HARBOR_CA_BUNDLE` (путь к
  `agentPanel.caBundlePath` или `~/.harbor/certs/ca.pem`, если файл есть),
  плюс имена из `env`;
- stdout для `exec`: `{"access":"…","expiresAt":<ms>}` (допускается
  `expiresIn` в секундах); пустой вывод при коде 0 = входа нет, хост предложит
  войти;
- stdout для `statusCommand`: `{"signedIn":true,"email":"…","expiresAt":<ms>}`
  или `{"signedIn":false}` — без сети и без токенов; ошибка/мусор → статус
  `signedIn: null` (кнопка входа всё равно остаётся);
- `loginCommand` запускается кнопкой входа в карточке провайдера (Settings →
  Providers & Models) и из предложения войти после `401`; отмена в VS Code
  убивает дочерний процесс; успех сбрасывает кэш токена, а `statusCommand`
  обновляет email/статус в карточке;
- код возврата ≠ 0 = ошибка (сеть/SSO), хост показывает её и не подменяет ключ.

Ограничения: скрипт ищется только внутри каталога плагина (абсолютные пути и
`..` — ошибка манифеста), запускается без shell, с таймаутом и лимитом вывода;
токен не пишется в логи и настройки. `.js`/`.mjs`/`.cjs` запускаются Node из
IDE, `.sh` — через `sh`, остальное — напрямую.

Так рефреш приезжает **вместе с плагином**: чтобы поменять SSO/клиент/логику
токена, достаточно обновить `.tgz` — пересобирать расширение не нужно.

Рабочие примеры: `harbor-plugins/gennadiy-provider/` (Keycloak device flow) и
`harbor-plugins/davinci-provider/` (Keycloak OAuth authorization code + PKCE,
браузерный loopback callback, `statusCommand`).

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
