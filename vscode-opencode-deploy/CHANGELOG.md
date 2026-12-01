# Changelog — OpenCode Deploy (VS Code)

## 0.1.1 — 2026-11-26

- Windows: проверка `resources/app.asar` сразу после распаковки и в маркере
  «уже развёрнут» — битый/удалённый файл больше не приводит к загадочной
  ошибке Electron «Invalid package …app.asar», а даёт понятное уведомление
  и автопереразворачивание при следующем запуске (инцидент 2026-11-26).

## 0.1.0 — 2026-11-25
Первый выпуск. Порт JetBrains-плагина `jetbrains-opencode/` на TypeScript
(план: `docs/opencode-desktop-plugin-research.md`, §9).

- Команда `opencodeDeploy.open` (Command Palette) и кнопка в статусной строке.
- Деплой bundled OpenCode Desktop: sha256/размер/платформа, macOS
  (hdiutil → ditto → xattr), Windows (portable-unzip, защита от zip-slip),
  Linux (AppImage + chmod, fallback `--appimage-extract`).
- Запуск и привязка проекта: `service status` → pair → redeem →
  HTTP Basic → `GET /api/location`; фолбэк на Web UI в браузере.
- Идемпотентность: маркер `.deployed` + проверка исполнимости бинаря.
- Локализация ru/en (package.nls*), уведомления об ошибке/подсказках.
- Релиз: `scripts/build-opencode-vscode-vsix.sh` → per-platform vsix
  (общий с JetBrains-скриптом кэш и функция payload).
- Тесты: `node:test`, 35 шт. (в т.ч. фейковый dmg через hdiutil, zip-slip,
  pairing-цепочка против фейкового сервера и живой интеграционный тест).
