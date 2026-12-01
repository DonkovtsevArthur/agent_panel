# OpenCode Deploy (VS Code extension)

Расширение для VS Code, которое **разворачивает у пользователя полный
OpenCode v2 (Desktop)** из бинарей, поставляемых вместе с расширением, и открывает
его на текущем проекте. VS Code-партнёр JetBrains-плагина `jetbrains-opencode/`;
структура payload, каталоги деплоя и pairing-цепочка общие
(`docs/opencode-desktop-plugin-research.md`, §9).

Часть репозитория Harbor Agents; общий код с корневым расширением не используется
(отдельный `package.json`, общий regression gate не применяется).

## Как это работает

1. Пользователь получает **ссылку на vsix** своей платформы и ставит через
   Command Palette → `Extensions: Install from VSIX...`.
2. **Command Palette → «OpenCode Deploy: Open OpenCode»** или кнопка
   **$(rocket) OpenCode** в статусной строке:
   - первый запуск: payload проверяется (sha256/размер/платформа) и
     развёртывается в локальный per-user каталог
     (macOS `~/Library/Application Support/OpenCodeDeploy/<ver>/`,
     Linux `~/.local/share/opencode-deploy/<ver>/`,
     Windows `%LOCALAPPDATA%\OpenCodeDeploy\<ver>\`);
   - macOS: dmg → `hdiutil` → копирование `.app` через `ditto` (сохраняет
     exec-права) → снятие карантины; Windows: portable-zip (без запуска
     внешних exe — дружит с корп-политиками); Linux: AppImage (+x,
     fallback `--appimage-extract` при отсутствии FUSE);
   - запускается OpenCode Desktop, дожидается локального сервера;
   - каталог проекта (первый workspace folder) привязывается через
     pairing-API (`pair` → redeem → HTTP Basic → `GET /api/location`),
     после чего проект появляется в desktop;
   - итог — уведомление: версия, путь деплоя, адрес сервера, статус
     привязки, подсказка `opencode auth login`, если нет учётных данных моделей.
3. Повторные запуски идемпотентны (маркер `.deployed` + проверка
   исполнимости бинаря).

Тексты уведомлений и прогресса локализованы (ru/en, `package.nls.json` /
`package.nls.ru.json` — те же файлы, что VS Code использует для `%ключей%`).

## Сборка и тесты

```bash
cd vscode-opencode-deploy
npm install
npm run compile          # tsc → out/
npm test                 # compile + node --test (35 тестов):
                         #  sha256 / verifyPayload / zip-slip / фейковый dmg
                         #  (hdiutil) / pairing-цепочка против фейкового сервера /
                         #  интеграционный тест против живого локального сервера
                         #  (пропускается, если desktop не установлен)
npx vsce package         # dev-сборка vsix без payload
```

## Релизные vsix (per-platform)

```bash
# все платформы (win-x64/arm64 — из portable-zip, см. ниже):
scripts/build-opencode-vscode-vsix.sh

# одна платформа:
scripts/build-opencode-vscode-vsix.sh --only mac-arm64

# Windows: эталонная машина НЕ нужна — NSIS распаковывается 7z (brew install p7zip):
#   7z x opencode-desktop-win-x64.exe -oout
#   7z x 'out/$PLUGINSDIR/'*.7z -otree      # app-64.7z или staged.7z
#   (cd tree && zip -qr -9 portable-win-x64.zip .), затем:
scripts/build-opencode-vscode-vsix.sh --win-x64 ~/portable-win-x64.zip
```

Результат: `vscode-opencode-deploy/build/releases/opencode-deploy-<ver>-<platform>.vsix`
+ `SHA256SUMS`. Кэш артефактов и функция сборки payload общие с
`scripts/build-opencode-plugin-zips.sh` (`scripts/lib/opencode-payload.sh`);
каждый vsix содержит `payload/` (артефакт + `manifest.json` с sha256) и
`LICENSE-OPENCODE.txt` (MIT).

## Структура

```
vscode-opencode-deploy/
  package.json               # отдельный манифест (не трогает корневой Harbor)
  package.nls(.ru).json      # строки en/ru (вкладка утилит + рантайм-ключи)
  src/
    extension.ts             # activate, команда opencodeDeploy.open, статусная строка
    payloadManifest.ts       # чтение payload/manifest.json, детект платформы
    deployService.ts         # деплой: sha256, hdiutil/ditto, portable-unzip, AppImage
    launcher.ts              # запуск, service status, pairing → location, фолбэки
    l10n.ts                  # ru/en (package.nls*, MessageFormat-плейсхолдеры)
    test/                    # node:test: 35 тестов, zipBuilder — фейковый zip-slip
scripts/lib/opencode-payload.sh          # общий payload-код обоих релизов
scripts/build-opencode-vscode-vsix.sh    # → build/releases/*.vsix + SHA256SUMS
```

## Проверено

- macOS arm64: `npm test` — 35/35, включая интеграционный
  pair → redeem → register → evict против живого локального сервера;
- `scripts/build-opencode-vscode-vsix.sh --only mac-arm64` — vsix собран,
  payload/manifest.json внутри, sha256 совпадает;
- `scripts/build-opencode-plugin-zips.sh --only mac-arm64` — после выноса
  общих функций в `scripts/lib/opencode-payload.sh` собирается без изменений.

## Статус / известные ограничения

- **Windows / Linux**: код портирован и покрыт юнит-тестами; ручной прогон
  на реальной машине не выполнялся (та же очередь, что у JetBrains-плагина).
- План и результаты исследований: `docs/opencode-desktop-plugin-research.md`.
