# OpenCode Desktop в новом плагине для WebStorm — исследование и план

Статус: исследование завершено (2026-11-23), код не писался.
Итоговые договорённости:

- **Цель:** плагин разворачивает у пользователя **полноценный OpenCode v2 с desktop**
  (CLI + desktop-приложение), кросс-платформенно с первого релиза.
- **Клиент предоставляете вы** — бинарии идут **бандлом внутри плагина**, не из
  официальных источников и не через пакетные менеджеры.
- **Распространение:** вы передаёте **ссылку**, пользователь ставит плагин **вручную**
  (Settings → Plugins → ⚙️ → Install Plugin from Disk). Marketplace не участвует.

## 1. Что такое OpenCode (факты)

- **OpenCode** («The open source coding agent», Anomaly; ранее `sst/opencode`,
  сейчас `github.com/anomalyco/opencode`, ветка `dev`), лицензия **MIT**, линейка V2.
- Поверхности: CLI/TUI, **официальное Desktop-приложение** (macOS/Windows/Linux),
  Web UI, Mobile, SDK, ACP. Текущий релиз на момент замера: **2.4.0**.
- **Фоновый shared-сервер** пользователя: порт `49374` (macOS/Linux/WSL) / `28894`
  (Windows), URL — `opencode service status`, режимы `--standalone` / `--server <url>`.
- **Web UI** с того же сервера, под паролем; доступ через `opencode pair`
  (одноразовая ссылка, 5 мин) или программно: `POST /api/pair` → `GET /auth/connect/{code}`
  (JSON) → **session token** (30 дней). Десктоп-приложение подключается к серверу
  полем server address (pairing-ссылкой).
- **HTTP API:** OpenAPI 3.1, 178 операций — `https://opencode.ai/openapi.json`,
  справка `opencode.ai/docs/api`. Есть `server.*`, `location.*` (каталог проекта),
  `session.*`, generate, events и др.
- **CLI-команды V2:** `run`, `mini`, `session`, `auth`, `models`, `mcp`, `plugin`,
  `stats`, `serve`, `pair`, `service`, `reload`, `api`, `acp`, `debug`, `upgrade`,
  `uninstall`. Команды `opencode desktop` нет — desktop запускается как приложение.
- Установка CLI официально: `curl -fsSL https://opencode.ai/v2/install | bash`
  (в `~/.opencode/bin`), npm `@opencode/cli`, brew `anomalyco/tap/opencode-v2`.
  **Наш плагин эти пути не использует** — клиент едет бандлом.
- Лицензия MIT → редистрибуция бинарей разрешена; нужно сохранить LICENSE/NOTICE
  в составе плагина.

## 2. Размерный аудит (реальные замеры, v2.4.0, 2026-11-23)

Источники: CDN `https://opencode.ai/update/api/latest/desktop/opencode/<file>`
(редирект на `opencode.ai/files/bin/2.4.0/...`), npm-тарболы
`registry.npmjs.org/@opencode/cli-<target>/-/cli-<target>-2.4.0.tgz`.

| Платформа | CLI (tgz) | Desktop | Итого≈ |
|-----------|-----------|---------|--------|
| macOS arm64 | 115 МБ | 329 МБ (dmg) | **444 МБ** |
| macOS x64 | ~116 МБ* | 338 МБ (dmg) | ~454 МБ |
| Windows x64 | 133 МБ | 263 МБ (exe) | **396 МБ** |
| Windows arm64 | ~120 МБ* | 250 МБ (exe) | ~370 МБ |
| Linux x64 | 130 МБ | 310 МБ (AppImage) / 247 МБ (deb) | 440 / 377 МБ |
| Linux arm64 | ~125 МБ* | 310 МБ / 237 МБ | ~435 / 362 МБ |

\* — экстраполяция (замерены только darwin-arm64, linux-x64, windows-x64).
Распакованный CLI: 229–265 МБ (бинарь на Bun runtime).

**Решение (2026-11-23):** для Windows payload — **portable zip** (готовое дерево
файлов после установки), а не NSIS-инсталлятор: деплой = копирование файлов,
без запуска внешних exe (корп-политики AppLocker/WDAC блокируют чужие установщики).
Ожидаемый размер win-дистрибутива ≈ 300–350 МБ (NSIS-263 МБ сжимает LZMA лучше zip).

**Выводы:**

1. **Один zip на все платформы ≈ 2.4–2.6 ГБ — неприемлем.**
2. **Один zip на одну платформу ≈ 370–455 МБ** — укладывается в лимит Marketplace
   (400 МБ) только в лучшем варианте, но **Marketplace не участвует** (ручная
   установка) → лимит не блокер; блокер только размер скачивания для пользователя.
3. Desktop-дистрибутивы уже сжаты (dmg/exe/AppImage) — повторное zip-сжатие почти
   не даёт выигрыша.
4. CLI **не нужен в payload — подтверждено спайком (§5)**: desktop-приложение
   содержит полный CLI (`Contents/Resources/opencode-cli`, v2.4.0) и сам его
   распаковывает при работе. **Выкидываем CLI-плату → −115–133 МБ** на платформу.
   (Итоговые размеры zip — §5.)

## 3. Модель распространения: per-platform плагины

Раз «ссылка + ручная установка», собираем **отдельный zip на каждую платформу**
(один plugin id, одна версия плагина, разный payload):

```
opencode-deploy-<pluginVer>-mac-arm64.zip   ≈ 329 МБ (без CLI-платы, спайк §5)
opencode-deploy-<pluginVer>-mac-x64.zip
opencode-deploy-<pluginVer>-win-x64.zip
opencode-deploy-<pluginVer>-win-arm64.zip
opencode-deploy-<pluginVer>-linux-x64.zip
opencode-deploy-<pluginVer>-linux-arm64.zip
```

Структура zip (стандарт IntelliJ-plugin zip + payload):

```
opencode-deploy-<ver>-<platform>.zip
  lib/opencode-deploy-<ver>.jar     # классы плагина + plugin.xml
  payload/
    # cli/ не кладём — CLI уже внутри desktop (спайк §5)
    opencode-desktop.<dmg|exe|AppImage>
  LICENSE-OPENCODE.txt              # MIT notice
  payload/manifest.json            # версии payload, sha256, платформа (читает плагин)
```

Скрипт сборки (`scripts/build-opencode-plugin-zips.sh`): `./gradlew buildPlugin` →
подтягивает артефакты v2.4.0 по URL с CDN/npm (версия пиннится в манифесте) →
складывает в payload → пакует 6 zip с sha256.

## 4. Архитектура модуля

```
jetbrains-opencode/                # отдельный Gradle-проект (рядом с jetbrains/)
  build.gradle.kts                 # plugin id: com.harbor.opencode, sinceBuild 252
  settings.gradle.kts
  src/main/kotlin/…/
    OpenCodeDeployService.kt       # детект ОС/arch, развёртывание, кэш версий
    OpenCodeLauncher.kt            # запуск desktop, service status, pairing fallback
    actions/OpenOpenCodeAction.kt  # главное действие
    settings/…                     # страница настроек (каталог деплоя, режим)
  src/main/resources/META-INF/plugin.xml
```

- **Общие пути `media/`, `packages/`, `src/` не трогаем → VS Code regression gate
  не применяется** (только JetBrains-only сборка).
- Независим от `jetbrains/` (Harbor Agents): другой plugin id, стоят рядом.
- Зависимости: Kotlin + IntelliJ Platform Gradle plugin 2.x, JDK 21.

### Жизненный цикл развёртывания (first run)

1. **Детект платформы:** `os.name`/`os.arch` → сверка с `manifest.json` в payload
   (несовпадение → notification «не тот zip»).
2. **Каталог деплоя** (версионированный, не трогает `~/.opencode` официальный):
   - macOS: `~/Library/Application Support/OpenCodeDeploy/<ver>/`
   - Linux: `~/.local/share/opencode-deploy/<ver>/`
   - Windows: `%LOCALAPPDATA%\OpenCodeDeploy\<ver>\`
3. **Развёртывание** (если каталога с этой версией ещё нет, с прогрессом в IDE):
   - **macOS:** `hdiutil attach -nobrowse` → копирование `OpenCode.app` → detach →
     **снятие карантины** `xattr -dr com.apple.quarantine` (иначе Gatekeeper
     блокирует бинарии, скачанные через IDE) → запись чек-сумм.
   - **Windows (portable):** распаковка zip с готовым деревом файлов в
     `%LOCALAPPDATA%\OpenCodeDeploy\<ver>\` — без запуска инсталлятора
     (корп-политики блокируют чужие exe). Запуск — первый `.exe` в дереве.
   - **Linux:** AppImage → `chmod +x` → запуск; fallback при отсутствии FUSE:
     `--appimage-extract`. (deb-вариант не берём — требует sudo.)
4. **Верификация:** `opencode --version` (CLI) / запуск desktop, `opencode service
   status` → сервер поднят (порт 49374/28894). Успех → notification «OpenCode 2.4.0
   развёрнут».
5. **Запуск:** action **«Open OpenCode»** (toolbar + хоткей): открыть desktop на
   каталоге текущего проекта (spike: аргументы desktop-бинаря; fallback — просто
   запустить приложение) / альтернатива — Web UI в браузере через pairing-токен.
6. **Обновление:** новая версия плагина несёт новый payload → деплой рядом,
   старая версия каталога удаляется (или чистится по TTL). **Shared-сервер не
   убивать** — им пользуются все клиенты OpenCode пользователя.

## 5. Результаты спайка (macOS arm64, 2026-11-23, OpenCode 2.4.0)

Выполнено на macOS 15.7.7 arm64; на машине уже стояли CLI и `/Applications/OpenCode.app`,
плюс скачан и смонтирован свежий `opencode-desktop-mac-arm64.dmg` (329 МБ).

**① CLI внутри desktop-бандла — ПОДТВЕРЖДЕНО, CLI-плату не грузим.**

- `/Applications/OpenCode.app/Contents/Resources/opencode-cli` — Mach-O arm64,
  `opencode v2.4.0`; рядом `opencode-cli.version`.
- Desktop сам распаковывает CLI в
  `~/Library/Application Support/ai.opencode.desktop/cli/2.4.0-arm64/opencode-cli`
  и держит сервер командой `opencode-cli serve --service`.

**② Открытие desktop на каталоге проекта —рабочая схема (команды `open` у CLI нет).**

- У CLI нет команд `open`/`desktop`; deep-link `opencode://` зарегистрирован
  (`CFBundleURLSchemes` в Info.plist), но единственный найденный маршрут —
  `console/authorized`.
- **Рабочий путь:** `GET /api/location?location[directory]=<path>` (квадратные скобки
  обязательны: обычный JSON в query → `Expected object at ["location"]`) резолвит
  project и грузит каталог в shared-сервер; затем `open -a OpenCode`
  (single-instance — уже запущенное приложение подхватит состояние).
- Locations общие для сервера: `/api/debug/location` показывает каталоги, открытые
  и из desktop — плагин видит проекты пользователя и наоборот.
- Остаток: визуально подтвердить, что desktop отображает подгруженный каталог
  (ручной прогон).

**③ hdiutil + карантина — ПОДТВЕРЖДЕНО, риск ниже ожидаемого.**

- `hdiutil attach -nobrowse` → том содержит `OpenCode.app` (763 МБ unpacked) +
  симлинк `Applications`; `cp -R` работает, detach — штатно.
- `spctl --assess --type execute` → **accepted, source=Notarized Developer ID
  (Anomaly Innovations, Inc.)** — даже с эмулированной `com.apple.quarantine`
  приложение проходит оценку Gatekeeper. `xattr -dr com.apple.quarantine`
  оставляем как страховку.

**④ Pairing → session token — ПОДТВЕРЖДЕНО.**

- `opencode-cli pair` → одноразовая ссылка `http://127.0.0.1:49374/auth/connect/<code>`;
- `curl -H 'Accept: application/json' <ссылка>` → `{"token":"<ts>.<secret>"}`;
- **авторизация API: HTTP Basic, пользователь `opencode`, пароль = токен**
  (Bearer / пустой пользователь → 401);
- проверено на практике: `/api/info` (версия 2.4.0, urls), `/api/debug/location`,
  `/api/session?location[directory]=…` (сессии проекта отдаются).

**⑤ Не проверяемо на macOS:** сборка portable-zip для Windows (дерево файлов
собирается на эталонной машине/CI) и AppImage без FUSE (Linux) — ручной прогон.

## 6. Фазы работ

| Фаза | Содержание | Результат |
|------|-----------|-----------|
| 0. Спайк | macOS arm64 закрыт 2026-11-23 (§5); **win закрыт 2026-11-24**: NSIS-инсталлятор распакован 7z на mac, CLI в `resources/opencode-cli.exe`, `OpenCode.exe` в корне; остаются только ручные прогоны на реальной Windows/Linux (AppImage/FUSE) | все интеграционные вопросы закрыты |
| 1. Каркас | Gradle-модуль `jetbrains-opencode/`, plugin.xml, action + notification, manifest payload | `./gradlew buildPlugin`, action в WebStorm |
| 2. Деплой-сервис | Детект платформы, версионированный каталог, распаковка/установка, чек-суммы, прогресс | **Готово 2026-11-23:** `OpenCodeDeployService` (mac hdiutil/xattr, win portable-unzip, linux AppImage) + action с прогрессом; 5 тестов, 0 падений (mac-деплой на реальном dmg); e2e в WebStorm — после payload (фаза 4) |
| 3. Запуск и статус | «Open OpenCode» (desktop на каталог проекта), `service status`, фолбэк pairing→браузер, подсказка `opencode auth login` | **Готово 2026-11-23:** `OpenCodeLauncher` (открытие, ожидание сервера ≤15 с, pairing→location, фолбэк в браузер, AppImage-FUSE fallback) + action связывает deploy→launch; **11 тестов, 0 падений**, включая интеграционный pair→redeem→register→evict против живого локального сервера; e2e в WebStorm — после payload (фаза 4) |
| 4. Сборка релиза | Скрипт 6 per-platform zip + sha256 + LICENSE | **Готово 2026-11-24:** `scripts/build-opencode-plugin-zips.sh`; **собраны все 6 zip** (mac-arm64/x64, linux-x64/arm64, win-x64/arm64) + SHA256SUMS; win-payload получен распаковкой NSIS через 7z (эталонная Win-машина не нужна); manifest/sha256/LICENSE проверены |
| 5. Полировка | Хоткей, Material Symbols иконка, ru/en nls, README/CHANGELOG | **Готово 2026-11-24:** хоткей Ctrl+Alt+Shift+O, иконка Material Symbols Outlined (`rocket_launch`, `icons/openOpenCode.svg`), полная ru/en локализация (L10n + 43 ключа ×2, все тексты уведомлений/прогресса/ошибок), README и CHANGELOG модуля; `test` 11/0, `verifyPluginStructure` ок |

**Ход e2e-проверки (2026-11-23):** первый прогон в WebStorm поймал баг —
kotlin `copyRecursively` терял exec-права при копировании `.app`, LaunchServices
отказывался запускать (`RBSRequestErrorDomain Code=5`). Исправлено: копирование
через **ditto**, валидация «есть бинарь с +x» после копирования, маркер
`.deployed` теперь проверяет исполнимость (битый остаток переразворачивается),
добавлен регресс-тест; права в уже развёрнутом каталоге восстановлены вручную.

## 7. Риски / открытые вопросы

1. **Размер скачивания 247–338 МБ на платформу** (без CLI-платы: mac-arm64 329,
   win-x64 263, linux 247–310 МБ) — проговорить честно; общий zip отклонён (≈1.8 ГБ).
2. **Карантина (macOS) — риск ниже ожидаемого:** приложение нотаризовано (spctl
   accepted и с эмулированной quarantine, спайк §5); `xattr -dr` — страховка
   для файлов payload.
3. **Windows: portable zip вместо NSIS** — решение 2026-11-23 (корп-машины:
   не запускаем чужие exe, деплой = копирование). Сборка дерева **без
   Windows-машины**: NSIS-инсталлятор распаковывается 7z (2 слоя: внешний +
   `$PLUGINSDIR/*.7z`), размер ≈ 350–360 МБ на zip.
4. **AppImage и FUSE** на современных Linux — fallback `--appimage-extract`.
5. **CLI-плату убираем из payload** — закрытый спайк (§5): desktop сам содержит
   и распаковывает CLI; экономим 115–133 МБ на платформу.
6. Обновления payload жёстко привязаны к версии плагина (нет отдельного канала
   обновления клиента) — допустимо для модели «ссылка → ручная установка».
7. Если захочется публиковать в Marketplace позже — лимит 400 МБ и правило
   раскрытия исполняемых файлов/EULA становятся актуальны (см. §2: не все платформы
   влезают в один zip).

## 8. Проверка (acceptance MVP)

- [x] Скрипт сборки даёт per-platform zip с sha256 + LICENSE: **собраны все 6**
      (mac-arm64/x64, linux-x64/arm64, win-x64/arm64), SHA256SUMS на 6 строк;
      win-payload — через 7z-распаковку NSIS (см. §7 п.3).
- [x] `./gradlew buildPlugin` собирает zip; `verifyPluginStructure` +
      `verifyPluginProjectConfiguration` проходят (warning про Kotlin stdlib —
      тот же, что у jetbrains/ Harbor Agents).
- [x] Zip ставится в WebStorm 2025.2+ через Install Plugin from Disk,
      не конфликтует с Harbor Agents; Tools → Open OpenCode показывает balloon
      (проверено пользователем 2026-11-23).
- [ ] Первый run на macOS arm64: развёртывание → `OpenCode.app` в каталоге деплоя,
      без карантины, desktop открывается.
- [ ] Те же сценарии на Windows x64 и Linux x64 (ручной прогон).
- [ ] «Open OpenCode» открывает desktop на каталоге текущего проекта; при
      отсутствии/поломке payload — notification с причиной.
- [x] Общие пути (`media/`, `packages/`, `src/`) не изменены (работа велась в
      новых `jetbrains-opencode/`, `scripts/`, `docs/`).

## 9. Следующая сессия: VS Code-версия (решение 2026-11-24)

**Решено:** делаем VS Code-расширение в этом же репо. JetBrains-плагин
(`jetbrains-opencode/`) считать готовым MVP (фазы 1–5, §6–§8).

> **2026-12-25:** VS Code-расширение `vscode-opencode-deploy/` и его скрипт релиза
> `scripts/build-opencode-vscode-vsix.sh` удалены из репозитория. Раздел оставлен
> как исторический план/справка; актуальна только JetBrains-линия (`jetbrains-opencode/`,
> `scripts/build-opencode-plugin-zips.sh`, `scripts/lib/opencode-payload.sh`).

### Размещение и принципы

- Новый каталог `vscode-opencode-deploy/` — **отдельный** `package.json`
  (корневой репозитория — это Harbor Agents, его не трогать).
- Порт фаз 2–4 на TypeScript; общие с JetBrains факты уже проверены и
  переиспользуются как есть (см. ниже).

### Карта переноса

| JetBrains (готово) | VS Code (сделать) |
|---|---|
| `PayloadManifest.kt` | чтение `extensionPath/payload/manifest.json`, sha256 через `node:crypto` |
| `OpenCodeDeployService.kt` | каталоги деплоя те же (mac `~/Library/Application Support/OpenCodeDeploy/<ver>`, linux `~/.local/share/opencode-deploy/<ver>`, win `%LOCALAPPDATA%\OpenCodeDeploy\<ver>`); mac: `hdiutil` → `ditto` → `xattr` через `child_process`; win: распаковка portable-zip (библиотека `yauzl`/`adm-zip`); linux: copy + `chmod`, fallback `--appimage-extract` |
| `OpenCodeLauncher.kt` | `open <app>` / `spawn(exe)` / AppImage; `opencode-cli pair` → fetch redeem → Basic → `GET /api/location?location[directory]=…` (тот же `resources/opencode-cli.exe` на win) |
| `L10n.kt` + properties | `package.nls.json` / `package.nls.ru.json` |
| Action + balloon | команда `opencodeDeploy.open` (Command Palette + кнопка), `vscode.window.showInformationMessage` / `withProgress` |
| `verifyPluginStructure` | `vsce package` |

### Переиспользуемые проверенные факты (не исследовать заново)

- **Спайк §5:** pairing-цепочка (`pair` → `Accept: application/json` →
  токен → **HTTP Basic, юзер `opencode`**), `location[directory]` (квадратные
  скобки обязательны), порты 49374/28894, CLI внутри desktop
  (`Contents/Resources/opencode-cli` mac, `resources/opencode-cli.exe` win).
- **Структура payload и manifest** (§3) — **одинакова для обоих плагинов**;
  релизные zip из `jetbrains-opencode/build/releases/` (§4, 6/6) можно
  переиспользовать: payload лежит в `opencode-deploy/payload/`, для vsix он
  копируется в `extension/payload/`.
- **Сборка win-payload без Windows** — NSIS → 7z (§7 п.3, README
  `jetbrains-opencode/README.md`).
- **Баг-фикс exec-прав** (§5 «Ход e2e»): на mac копировать только через
  `ditto`, не через пофайловый copy без сохранения прав.

### Фазы VS Code-сессии — выполнены 2026-11-25

1. ✅ Каркас: `vscode-opencode-deploy/` (отдельный `package.json`), команда
   `opencodeDeploy.open` (Command Palette + кнопка в статусной строке),
   уведомления, nls (ru/en, `package.nls(.ru).json`).
2. ✅ Деплой-сервис (`src/deployService.ts`) + тесты `node:test` —
   переиспользована схема тестов JetBrains: фейковый dmg через `hdiutil`,
   zip-slip; всего 35/35, все зелёные.
3. ✅ Лаунчер (`src/launcher.ts`) + тесты: pair→redeem→location против
   фейкового HTTP-сервера и фейкового CLI, плюс интеграционный тест против
   живого локального сервера (пропускается без desktop).
4. ✅ Скрипт релиза `scripts/build-opencode-vscode-vsix.sh`:
   `vsce package` c payload → `opencode-deploy-<ver>-<platform>.vsix`
   (6 платформ); общий payload-код вынесен в `scripts/lib/opencode-payload.sh`
   — используют оба скрипта (`build-opencode-plugin-zips.sh` и этот).
   Проверено: vsix mac-arm64 собран (payload + manifest внутри), JetBrains-скрипт
   после выноса собирается без изменений.
5. ✅ Полировка: статусная строка, ru/en, README/CHANGELOG расширения.

### Остатки по VS Code-линии

- Ручной прогон на реальной Windows и Linux (AppImage/FUSE) — та же очередь,
  что у JetBrains-плагина.
- Установка `vscode-opencode-deploy/build/releases/opencode-deploy-0.1.0-<platform>.vsix`
  в VS Code и полный UI-e2e (deploy → запуск → привязка проекта): логика
  покрыта тестами, сам UI-прогон не выполнялся.

### Остатки по текущей (JetBrains) линии

- Ручной прогон на реальной Windows и Linux (AppImage/FUSE).
- Финальный e2e пользователя в WebStorm после переустановки zip
  (balloon + проект в desktop) — ждём скрин.
