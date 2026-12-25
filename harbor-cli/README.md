# Harbor Agents CLI (`harbor-agents`)

Терминальный запуск Harbor Agents на рабочей машине: локальная веб-версия Harbor Desktop
или установленное приложение Harbor Desktop — на папке текущего проекта.

Пакет самодостаточный: внутри собранный локальный сервер (`desktopServer.js`), рантайм
(`harborSidecar.js`, Pi) и UI Desktop. Нужен только Node.js 20+ (рекомендуется 22.19+,
как и для Harbor Desktop).

## Установка

Из файла `.tgz`, который собрал `npm run pack:cli` в корне репозитория
(`desktop/build/releases/harbor-agents-<версия>.tgz`):

```sh
npm i -g ./harbor-agents-2.9.215.tgz
```

Или из внутреннего npm registry, если он у вас есть:

```sh
npm i -g harbor-agents
```

Проверка: `harbor --version`.

## Использование

```sh
harbor                       # веб-версия на текущей папке, печатает URL
harbor ~/src/my-project --open
harbor web --port 47801 --open

harbor desktop [папка]       # открыть установленный Harbor Desktop на папке

harbor status                # запущен ли сервер, PID, URL, проект
harbor url                   # только URL (с токеном)
harbor logs                  # последние строки лога
harbor stop                  # остановить сервер
```

Сервер слушает только `127.0.0.1`; порт по умолчанию 47800 (`--port` или `HARBOR_WEB_PORT`).
Файлы состояния — в `~/.harbor` (`HARBOR_WEB_STATE_DIR`): `desktop-web.log`,
`desktop-web.url` (chmod 600), `desktop-web.pid`, `desktop-web.json`.

## Плагины и данные

- Провайдеры (корпоративный шлюз, SSO-плагины) подключаются через **Settings → Plugins** —
  так же, как в VS Code / JetBrains. Каталог `~/.harbor/plugins` общий для всех хостов,
  поэтому плагин, установленный в веб-версии, сразу виден в плагине IDE, и наоборот.
- Чаты, настройки и проекты — в общем каталоге данных Desktop
  (`~/Library/Application Support/com.harbor.agents.desktop` на macOS,
  `%APPDATA%\com.harbor.agents.desktop` на Windows) — переносятся между веб-версией,
  приложением Harbor Desktop и плагинами IDE.

## Примечания

- `harbor desktop` не скачивает приложение: он ищет уже установленный Harbor Desktop
  (развёрнутый плагином Harbor Agents в `~/Library/Application Support/HarborDesktop/<версия>` /
  `%LOCALAPPDATA%\HarborDesktop\<версия>` или установленный в `/Applications`, `Programs` и т.п.).
  Если Desktop не найден — используйте `harbor web` или установите Desktop из плагина.
- На машинах, где заблокирован запуск неподписанных `.exe`, используйте веб-версию (`harbor web`):
  она не запускает собственные exe, только Node.js и браузер.
