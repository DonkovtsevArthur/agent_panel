# Harbor Agents — установка на Windows

## Что передаём

- **`vscode-agent-panel-2.9.142-corporate.vsix`** (6.8 МБ) — корпоративная сборка:
  шлюз Gennadiy / Keycloak SSO и корпоративные хосты Jira/Confluence включены.
  Для пользователей в корпоративной сети.
- `vscode-agent-panel-2.9.142.vsix` — marketplace-сборка без корпоративных хостов
  (если шлюз и SSO не нужны).

Пакет кроссплатформенный: внутри зашит агент-рантайм Pi,
веб-панель и скиллы; нативных модулей нет — отдельно ставить нечего.

## Требования

- **VS Code 1.101 или новее** (именно VS Code, не Cursor). Проверить: Help → About.
- Доступ в корпоративную сеть / VPN — нужен для шлюза моделей и Jira.

## Установка

1. Скопируйте `.vsix` на машину.
2. VS Code → `Ctrl+Shift+X` → «…» (Views and More Actions…) →
   **Install from VSIX…** → выберите файл.
3. `Ctrl+Shift+P` → **Developer: Reload Window**.

Или из консоли (путь к `code` указывает на VS Code, не Cursor):

```powershell
code --install-extension .\vscode-agent-panel-2.9.142-corporate.vsix
```

## Первичная настройка

1. Иконка **Harbor Agents** в боковой панели → Settings → **Models**:
   провайдер и модель. Для корпоративного шлюза — вход через
   `Ctrl+Shift+P` → **Harbor Agents: Gennadiy Login** (Keycloak SSO).
2. **Jira** (по желанию): Settings → MCP Servers → Jira →
   URL `https://jira.severstal.com` + личный **PAT**
   (Jira → Profile → Personal Access Tokens).
   Токен хранится в защищённом хранилище VS Code и не попадает
   в настройки, логи и файлы проекта.
3. Язык интерфейса — Settings → Language (русский / english).

## Проверка, что всё живое

1. Новый чат → любое сообщение → агент отвечает.
2. Статус-бар справа внизу: **«Harbor: Pi»** (ядро по умолчанию).
3. **Output** (панель внизу) → выпадающий список справа → **Harbor Agent Timing**
   → после каждого хода строка `[turn] chat=… total=…ms ttft=…ms`.
   `ttft` — время до первого токена модели; по нему видно, как быстро агент
   начинает отвечать.

## Harbor Desktop из плагина

Если exe-установщики на ноуте заблокированы, Desktop работает в двух режимах:

**В браузере — без запуска exe (работает даже при полном запрете неподписанных бинарников).**
Плагин сам поднимает локальный сервер (только `127.0.0.1` + токен) и открывает
полноценный Desktop (дерево проектов, чаты, diff, Git, терминал) в системном браузере:
- VS Code: `Ctrl+Shift+P` → **Harbor Agents: Open Harbor Desktop in Browser**;
- WebStorm: **Tools → Open Harbor Desktop in Browser**.

Никаких exe не запускается — сервер работает внутри подписанного `Code.exe` / IDE,
а данные лежат в `%APPDATA%\com.harbor.agents.desktop` (как у Desktop-приложения).

**Портативный exe из плагина** (если политика разрешает запуск приложения из пользовательской папки):

1. Установите VSIX своей платформы (например `vscode-agent-panel-2.9.142-desktop-win-x64.vsix`)
   в VS Code или `harbor-agents-<ver>-win-x64.zip` в WebStorm.
2. VS Code: статус-бар **Harbor Desktop** или `Ctrl+Shift+P` → **Harbor Agents: Open Harbor Desktop**.
   WebStorm: **Tools → Open Harbor Desktop**.
3. Плагин проверяет sha256, распаковывает архив в `%LOCALAPPDATA%\HarborDesktop\<версия>`
   и открывает Desktop на текущей папке проекта.

## Возможные вопросы

- **«Jira не подключён»** — нет VPN либо неверный/просроченный PAT.
- **Инструмент `find`** (поиск файлов) требует утилиту `fd`:
  `winget install sharkdp.fd`. Необязательно — агент подключает его по
  требованию и сам скажет, если утилиты нет.
- **Агент зовёт `tools_activate`** — это нормально: он сам включает
  дополнительные инструменты (веб-запросы, память проекта и т.п.),
  когда они нужны задаче. Настройка — `agentPanel.tools.onDemand`.
- Расширение ставится именно в **VS Code**; если рядом установлен Cursor —
  следите, чтобы окно было `Code.exe`.
