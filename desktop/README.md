# Harbor Desktop

Harbor Desktop (macOS и Windows) использует Tauri, общую панель Harbor и Node.js-процесс с Pi. В приложении можно добавить несколько папок проектов. Каждый проект раскрывается отдельно и содержит свои чаты.

## Сборка

Нужны Rust и Node.js 22.19 или новее. Используйте Node.js той же архитектуры, для которой собираете приложение: `desktop/prepare.mjs` кладёт рядом с Pi бинарник текущего Node (`node`, на Windows — `node.exe`).

### macOS

Нужны Xcode Command Line Tools. Из корня репозитория:

```sh
npm run compile
cd desktop
npx --yes @tauri-apps/cli@2 build --debug --bundles app
```

Сборка находится в `desktop/src-tauri/target/debug/bundle/macos/Harbor Desktop.app`. В приложение включаются используемый при сборке Node.js и Pi.

### Windows

Нужны Visual Studio Build Tools (MSVC, «Desktop development with C++») и WebView2 Runtime (в Windows 10/11 обычно уже установлен). Из корня репозитория в PowerShell:

```powershell
npm run compile
cd desktop
npx --yes @tauri-apps/cli@2 build --no-bundle
node package-portable.mjs
```

Портативный архив — `desktop\build\releases\HarborDesktop-<version>-win-x64.zip` (внутри `harbor-desktop.exe` + `runtime\` с `node.exe`, sidecar и Pi). Установщик не нужен: на корп ноутах, где exe-установщики не запускаются, Desktop ставится плагином Harbor (VS Code / JetBrains) и запускается из него — см. `scripts/build-harbor-desktop-vsix.sh` и `scripts/build-harbor-desktop-jb-zips.sh`. Настройки Windows-бандла — в `desktop/src-tauri/tauri.windows.conf.json` (цель `nsis` для обычного установщика, иконка `icons/icon.ico`); CI-джоба `desktop-windows` (`.github/workflows/ci.yml`) собирает портативный архив и выкладывает zip артефактом.

Сборка собирается только на Windows: на macOS кросс-компиляция Windows-бандла Tauri не поддерживается.

Код оболочки (`desktop/ui`) — TypeScript: `desktop/prepare.mjs` проверяет типы (`tsc --noEmit -p desktop/tsconfig.json`, гейт — `npm run lint:desktop`) и собирает `dist/desktop.js` через esbuild.

## Первый запуск

1. Откройте Harbor Desktop и добавьте папку кнопкой **Добавить папку** над деревом проектов. Первая папка открывается сразу, следующие появляются в списке. В строке проекта нажмите имя, чтобы открыть проект, или шеврон, чтобы раскрыть и свернуть его чаты; кнопка **+** рядом с проектом (появляется при наведении) создаёт новый чат, а кнопка с шестерёнкой (тоже при наведении) открывает меню «Настройки папки» с пунктом «Цвет папки» и палитрой цветов. Новая папка сразу получает цвет из палитры, выбранный цвет сохраняется в `projects.json`.
2. Откройте **Настройки** — кнопка внизу левой панели, — добавьте OpenAI-совместимый провайдер и модель через **Модели и провайдеры**. Используйте HTTPS-адрес провайдера.
3. Нажмите **Вернуться к чату** вверху экрана настроек, выберите модель и отправьте сообщение. Повторное нажатие кнопки отправки во время ответа останавливает запрос.

### Запуск из плагина (VS Code / JetBrains)

Если на корп ноуте exe-установщики не запускаются, Desktop разворачивается из плагина Harbor: per-platform VSIX (`scripts/build-harbor-desktop-vsix.sh --win-x64 <zip>`) или плагин для JetBrains (`scripts/build-harbor-desktop-jb-zips.sh --win-x64 <zip>`). Команда в VS Code — **Harbor Agents: Open Harbor Desktop** (или кнопка `Harbor Desktop` в статус-баре), в JetBrains — **Tools → Open Harbor Desktop**. Плагин проверяет sha256 архива, распаковывает его в `%LOCALAPPDATA%\HarborDesktop\<версия>\` (`~/Library/Application Support/HarborDesktop/<версия>/` на macOS) и запускает на текущем проекте. Повторный запуск идемпотентен.

### Запуск в браузере (без exe)

Для ноутов, где заблокирован запуск любых неподписанных `.exe`, тот же Desktop UI
открывается в системном браузере: плагин поднимает локальный HTTP/SSE-сервер
(`src/desktopHost/server.ts`, 127.0.0.1 + токен в URL) и реализует команды Tauri
(проекты, git/diff, файлы, терминал). Команды:
- VS Code: **Harbor Agents: Open Harbor Desktop in Browser** (`agentPanel.openDesktopWeb`);
- JetBrains: **Tools → Open Harbor Desktop in Browser** (`HarborDesktopWebServer.kt`).

Ассеты `desktop/dist` собираются шагом `desktop/prepare.mjs --web-only` (в `npm run compile`),
сервер для JetBrains — `out/desktopServer.js` (`scripts/bundle-desktop-server.js`).
Данные общие с Desktop-приложением (`.../com.harbor.agents.desktop`). Терминал в браузерном
режиме — без PTY (обычные команды работают, интерактивные TUI-программы — нет).

Справа в окне открывается единая боковая панель, которая плавно выезжает из-за правого края; в правом верхнем углу её открывает кнопка с иконкой панели (повторный клик или крестик закрывает панель). При первом открытии панель показывает стартовый экран со списком того, что можно открыть; после выбора вкладки при следующих открытиях восстанавливается последняя использованная вкладка. Вверху панели — полоса вкладок с крестиком закрытия у каждой и кнопкой **+** с меню новых вкладок: **Обзор** (⌃⌘R — сводка по проекту и текущему чату), **Браузер** (⌃⌘B — встроенный iframe с адресной строкой), **Терминал** (⌃⌘T — можно открыть несколько, «Терминал 1», «Терминал 2», у каждого своя оболочка из `$SHELL` в папке активного проекта; на Windows — PowerShell, а если его нет — `COMSPEC`), **Открыть файл** (⌃⌘P — поиск файла проекта и просмотр текста), а также **Изменения чата** (⌃⌘H), **Изменения проекта** (⌃⌘A) и **Git** (⌃⌘G). Вкладка **Изменения** переключает область **Чат** (файлы из review-карточек текущего чата) и **Проект** (`git status`) — ниже список файлов и построчный diff (режимы «Рядом» и «Единый»): старая версия — из `HEAD`, новая — из рабочей копии. Вкладка **Git** показывает экран Git общей панели; если проект не является git-репозиторием, экран откроется и покажет ошибку. Переключение вкладок не завершает открытые оболочки терминалов, а закрытие панели завершает их все. При переключении проекта вкладки обзора, файлов, изменений и Git закрываются, терминалы перезапускаются в новой папке, вкладки браузера остаются.

Хоткеи вкладок: на macOS — ⌃⌘R/B/T/P/H/A/G, на Windows — Ctrl+Shift+R/B/T/P/H/A/G (подсказки в интерфейсе подменяются автоматически).

Из CLI можно сразу передать папку проекта:

```sh
open -a "src-tauri/target/debug/bundle/macos/Harbor Desktop.app" --args --project "/путь/к/проекту"
```

На Windows:

```powershell
& "desktop\src-tauri\target\debug\harbor-desktop.exe" --project "C:\путь\к\проекту"
```

Desktop восстанавливает список папок, активный проект, последний открытый чат проекта и раскрытые папки. При первом запуске окно открывается размером 1440×900, а затем запоминает размер, положение и развёрнутое состояние (`window-state.json` в папке данных Desktop). Можно переключать чаты и проекты во время ответа. Запрос продолжится в исходном чате, где его можно остановить. Поиск чатов расположен над деревом проектов.

Настройки, список проектов и чаты Desktop находятся в `~/Library/Application Support/com.harbor.agents.desktop` (macOS) и `%APPDATA%\com.harbor.agents.desktop` (Windows). Чтобы открыть чат из первой сборки Desktop, снова добавьте папку, в которой он был создан.
