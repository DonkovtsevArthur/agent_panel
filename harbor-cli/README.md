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
harbor                       # ОДНА КОМАНДА: сервер + URL + код/QR для телефона
harbor ~/src/my-project --open
harbor web --port 47801 --open
harbor web --localhost       # только localhost (без доступа из сети)
harbor web --no-pair         # без автоматического кода сопряжения

harbor desktop [папка]       # открыть установленный Harbor Desktop (без папки — без проекта)

harbor status                # запущен ли сервер, PID, URL, проект
harbor url                   # только URL (с токеном)
harbor logs                  # последние строки лога
harbor stop                  # остановить сервер
```

Если папка не указана, Harbor запускается без проекта — папку можно выбрать в интерфейсе
(папка, из которой запущен `harbor`, проектом не считается).

По умолчанию `harbor` слушает все интерфейсы (`0.0.0.0`), сразу печатает URL для браузера
на компьютере и создаёт **код сопряжения + QR-код** для телефона (на 10 минут). Сетевой
доступ возможен только по токену сопряжённого устройства — локальный токен из URL
с не-петлевых адресов не принимается; вернуть прежнее поведение — `--localhost`.
Порт по умолчанию 47800 (`--port` или `HARBOR_WEB_PORT`).
Файлы состояния — в `~/.harbor` (`HARBOR_WEB_STATE_DIR`): `desktop-web.log`,
`desktop-web.url` (chmod 600), `desktop-web.pid`, `desktop-web.json`.

### Доступ с телефона

```sh
harbor                       # сеть + URL + код/QR для телефона сразу
harbor --name Android        # сразу с меткой устройства

harbor web --tls-cert cert.pem --tls-key key.pem   # HTTPS (рекомендуется для сети)
harbor web --host 192.168.1.20 --allow-host tunnel.example

harbor pair                  # новый одноразовый код, ссылки и QR
harbor pair --name iPhone    # метка устройства подставится в форму
harbor pair --no-qr          # без QR-кода в терминале
harbor devices               # список сопряжённых устройств
harbor revoke <id>           # отключить устройство (токен и его SSE-потоки)
```

При запуске `harbor` / `harbor web` в терминале печатается памятка по доступным
командам. `harbor pair` рисует QR-код прямо в терминале (ANSI-полублоки, работает
на тёмной и светлой теме) — достаточно навести камеру телефона на экран: камера
откроет ссылку `/pair?code=…&auto=1`, страница сама отправит форму и сразу
подключит устройство (нажимать кнопку не нужно). Название устройства берётся из
`--name` или определяется по браузеру (iPhone/Android/…), если не задано. Для
каждого из локальных адресов печатается своя ссылка; QR строится для первой из
них (обычно основной LAN-адрес).

Телефон открывает `/pair`, вводит код — получает HttpOnly-cookie устройства (на диске
хранится только SHA-256 токена). Локальный токен из URL с не-петлевых адресов не
принимается, коды одноразовые и живут 10 минут, подбор ограничен, `Host`/`Origin`
проверяются (`/pair` принимает `Origin: null` от Android-сканеров и встроенных
браузеров). Для туннеля к localhost укажите имя туннеля в `--allow-host` (или
`HARBOR_WEB_ALLOW_HOSTS`) и откройте `https://<туннель>/pair` на телефоне.
Переменные: `HARBOR_WEB_HOST`, `HARBOR_WEB_ALLOW_HOSTS`, `HARBOR_WEB_TLS_CERT`, `HARBOR_WEB_TLS_KEY`.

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
