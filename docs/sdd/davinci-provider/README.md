# SDD-пакет: плагин провайдера Davinci для Harbor Agents

Статус: **реализовано** (плагин `harbor-plugins/davinci-provider/`,
общий слой хоста и webview; в корпоративной сборке плагин поставляется
внутри расширения и автоматически сеется в `~/.harbor/plugins`; автотесты
зелёные; ручная проверка в IDE — по чек-листу `tasks.md` Phase 5)
Дата: 2026-12-17
Целевые платформы: **VS Code + WebStorm (общий слой `src/` / `packages/` / `media/src/panel/`)**
Прототип-источник: `~/.config/opencode/plugins/davinci` (OpenCode V2, `opencode-davinci` 0.2.0)

## Состав пакета

| Документ | Что внутри |
|---|---|
| [`spec.md`](spec.md) | Что и зачем делаем: контекст, цели, пользовательские истории, функциональные и нефункциональные требования, критерии приёмки, границы scope |
| [`design.md`](design.md) | Как устроим: архитектура, решения (ADR), файлы и контракты, потоки входа/обновления токена/401, протокол, безопасность, совместимость |
| [`tasks.md`](tasks.md) | Декомпозиция на задачи по фазам, зависимости, критерии готовности, тесты и релизный чек-лист, трассировка требований |

## Кратко о задаче

Нужен плагин для Harbor Agents, повторяющий возможности `opencode-davinci`:

- провайдер **Davinci** — OpenAI-совместимый шлюз LiteLLM
  `https://litellm.kube.severstal.severstalgroup.com/v1`;
- вход **«Войти через SSO»** — Keycloak prod-SSO Severstal, публичный клиент
  `DaVinci`, OAuth 2.0 authorization code + PKCE, браузер + loopback callback;
- автоматическая подстановка `Authorization: Bearer <access JWT>` и продление
  сессии offline refresh-токеном;
- каталог моделей Davinci (`deepseek-v4.1-flash`, `qwen3.8-27b`);
- корпоративные хосты и логика авторизации живут в **плагине**, а не в
  публичном VSIX (`HARBOR_CORPORATE=0`).

Основной механизм Harbor — уже существующий `providers[].auth.kind: "command"`
(скрипты входа/выдачи токена внутри плагина) + минимальные доработки хоста для
общего UX входа и статуса авторизации в VS Code и WebStorm.
