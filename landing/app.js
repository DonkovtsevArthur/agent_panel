/* ============================================================
   Harbor Agents landing — i18n (RU / EN) + language switch
   ============================================================ */
(function () {
  "use strict";

  const STORAGE_KEY = "harbor-landing-lang";

  const dict = {
    ru: {
      "meta.title": "Harbor Agents — локальная панель агентов для VS Code",
      "meta.description":
        "Локальная панель агентов для VS Code. Свой OpenAI-compatible API — чаты остаются у вас, без бэкенда, аналитики и телеметрии.",

      "nav.features": "Возможности",
      "nav.modes": "Режимы",
      "nav.privacy": "Приватность",
      "nav.quickstart": "Быстрый старт",
      "nav.plugins": "Плагины",
      "nav.install": "Установить",

      "hero.badge": "VS Code · MIT · работает локально",
      "hero.title": "AI-агент в вашем VS&nbsp;Code. <em>Только ваш API.</em>",
      "hero.subtitle":
        "Harbor Agents — локальная панель агентов в sidebar: чаты, ключи и история остаются на вашей машине. У Harbor нет своего бэкенда, аналитики и телеметрии.",
      "hero.ctaInstall": "Установить из Marketplace",
      "hero.ctaGithub": "Исходники на GitHub",
      "hero.fact1": "серверов Harbor",
      "hero.fact2": "любой endpoint и модель",
      "hero.fact3": "версия VS Code",
      "hero.mockAgent": "Изучаю кодовую базу… <code>grep</code> → <code>read</code> → правка 2 файлов",

      "why.title": "Зачем Harbor Agents",
      "why.lead": "Агент, который живёт в редакторе и не живёт на чужих серверах.",
      "why.1.title": "Только ваш API",
      "why.1.text":
        "OpenAI, Azure, корпоративные gateway, локальные модели — любой OpenAI-compatible endpoint: <code>baseUrl</code> + <code>apiKey</code> и список моделей.",
      "why.2.title": "Приватность по умолчанию",
      "why.2.text":
        "Никаких серверов Harbor, аналитики или телеметрии. Сетевые запросы идут только в endpoint, которые вы сами настроили.",
      "why.3.title": "Панель в sidebar",
      "why.3.text":
        "Несколько агентов (чатов), архив, поиск по сообщениям и ветки ответов без потери основной нити диалога.",
      "why.4.title": "Агент по проекту",
      "why.4.text":
        "Поиск по кодовой базе, чтение и правка файлов, команды в терминале, <code>@file</code>, выделение из редактора и вложения.",
      "why.5.title": "MCP и браузер",
      "why.5.text":
        "Figma и свои MCP-серверы (stdio / HTTP), пресеты Playwright и Chrome DevTools — headless или ваш Chrome.",
      "why.6.title": "Плагины",
      "why.6.text":
        "Хуки, свои инструменты и страницы настроек поверх агента; расширение описывается данными в <code>harbor-plugin.json</code>.",

      "modes.title": "Режимы под задачу",
      "modes.lead": "От полного цикла до вопросов без правок — плюс собственные режимы в Settings.",
      "modes.agent.title": "Полный цикл",
      "modes.agent.text":
        "Исследовать, править файлы, запускать команды. Read / grep / ls + edit / write / bash, делегирование подзадач.",
      "modes.plan.title": "План без правок",
      "modes.plan.text":
        "Исследовать и составить implementation plan, не меняя код. Дальше — переключение в реализацию (Build).",
      "modes.ask.title": "Вопросы по коду",
      "modes.ask.text": "Ответы и объяснения без единой правки: только read-only инструменты.",

      "features.title": "Возможности",
      "features.lead": "Всё, что нужно агенту в ежедневной работе — и ничего лишнего.",
      "features.1.title": "Diff review",
      "features.1.text": "Карточка правок с переходом в Source Control",
      "features.2.title": "Коммит-сообщения",
      "features.2.text": "Генерация вашей моделью: промпт и язык для всех workspace или текущего",
      "features.3.title": "@file и картинки",
      "features.3.text": "Multimodal-вложения: vision, если модель поддерживает",
      "features.4.title": "Контекст редактора",
      "features.4.text": "CodeLens «Добавить в чат» над выделением, индикатор context window",
      "features.5.title": "Ветки ответов",
      "features.5.text": "Разветвляйте диалог, не теряя основную нить",
      "features.6.title": "Контроль хода",
      "features.6.text": "Остановка, edit &amp; resend, regenerate, поиск по чату",
      "features.7.title": "Figma",
      "features.7.text": "OAuth или PAT — агент читает дизайн по ссылке figma.com",
      "features.8.title": "Сессии по workspace",
      "features.8.text": "История хранится локально и разделена по проектам",

      "privacy.title": "Приватность — не обещание, а архитектура",
      "privacy.lead": "У Harbor Agents физически нет сервера, куда мог бы утечь ваш код.",
      "privacy.1": "История чатов, агенты и ключи живут в вашем VS Code storage / settings",
      "privacy.2": "Код и чаты не отправляются ни в какой Harbor service — его не существует",
      "privacy.3": "Сетевые запросы идут только в endpoint, которые вы настроили (LLM API и MCP)",
      "privacy.4": "Что хранит ваш API / MCP, зависит от него — используйте доверенные сервисы",

      "quickstart.title": "Быстрый старт",
      "quickstart.lead": "Четыре шага от установки до первого хода агента.",
      "quickstart.1.title": "Установите Harbor Agents",
      "quickstart.1.text": "Из VS Code Marketplace — или установите <code>.vsix</code> из релизов GitHub.",
      "quickstart.2.title": "Добавьте провайдера",
      "quickstart.2.text": "Settings → Harbor Agents: <code>baseUrl</code>, <code>apiKey</code> и хотя бы одна модель.",
      "quickstart.3.title": "Откройте панель",
      "quickstart.3.text": "Command Palette → <strong>Harbor Agents: Open</strong> — панель появится в sidebar.",
      "quickstart.4.title": "Поработайте с кодом",
      "quickstart.4.text":
        "Выделите код → <strong>Add Selection to Chat</strong> (<kbd>Cmd/Ctrl+Shift+L</kbd>) и задайте задачу.",
      "quickstart.note": "Требования: VS Code 1.101+ и OpenAI-compatible API",

      "plugins.title": "Плагины: агент как платформа",
      "plugins.lead":
        "Settings → Plugins: расширение данными из репозитория (<code>.harbor/plugins</code>) или глобально (<code>~/.harbor/plugins</code>).",
      "plugins.1.title": "Хуки",
      "plugins.1.text":
        "Реакции на события хода (<code>beforeTool</code>, <code>afterTool</code>, <code>turnStart</code>, <code>turnEnd</code>): фильтры вызовов, уведомления, дополнения к system prompt, shell-команды.",
      "plugins.2.title": "Инструменты",
      "plugins.2.text":
        "Свои инструменты агента на shell или HTTP с подстановками <code>$field</code> / <code>${ENV}</code> / <code>$settings.id</code>.",
      "plugins.3.title": "Страницы настроек",
      "plugins.3.text":
        "Форма настроек плагина в Settings → Plugins; значения хранятся локально и видят его хуки и инструменты.",
      "plugins.warning":
        "Хуки и инструменты выполняют команды без подтверждения — ставьте плагины из доверенных источников.",

      "final.title": "Заберите агента в свою гавань",
      "final.lead": "Локально. С вашим API. Без телеметрии.",

      "footer.ruName": "Гавань агентов",
      "footer.issues": "Issues",
      "footer.note": "Не аффилировано с Microsoft. Visual Studio Code — товарный знак Microsoft.",
      "nav.demo": "Демо",
      "nav.configure": "Настройка",

      "trust.map.title": "Где физически живут данные",
      "trust.map.local": "Ваша машина",
      "trust.map.local1": "История чатов, агенты, ветки ответов",
      "trust.map.local2": "API-ключи в ваших settings",
      "trust.map.local3": "Код, файлы и терминал проекта",
      "trust.map.wire": "только ваш endpoint",
      "trust.map.net": "Интернет",
      "trust.map.net1": "Ваш LLM endpoint (baseUrl)",
      "trust.map.net2": "Ваши MCP-серверы",
      "trust.map.net3": "Серверов Harbor — не существует",

      "trust.net.title": "Сетевые запросы этой страницы",
      "trust.net.external": "внешних доменов",
      "trust.net.empty": "Собираем список запросов…",
      "trust.net.hint": "Откройте вкладку Network в DevTools и обновите страницу — увидите тот же список. Шрифты и сцена лежат рядом со страницей: наружу не уходит ничего.",

      "demo.title": "Попробуйте агента до установки",
      "demo.lead": "Здесь живёт мини-репозиторий, а агент работает по-настоящему: читает файлы, ищет по коду, правит и показывает diff. Запросы идут только на ваш endpoint.",
      "demo.model": "Модель",
      "demo.task": "Задача для агента",
      "demo.run": "Запустить агента",
      "demo.stop": "Остановить",
      "demo.reset": "Сбросить файлы",
      "demo.note": "Ключ живёт только в памяти этой вкладки (не в localStorage) и уходит исключительно на указанный вами endpoint. Если endpoint запретит запросы из браузера (CORS) — попробуйте локальную модель, например Ollama.",
      "demo.files": "Файлы песочницы",
      "demo.log": "Ход агента",
      "demo.diff": "Изменения",
      "demo.idle": "Задача ещё не запущена. В песочнице три файла маленького API-сервера — их можно вернуть кнопкой «Сбросить файлы».",
      "demo.diffEmpty": "Правки появятся здесь.",

      "cfg.title": "Соберите свой settings.json",
      "cfg.lead": "Выберите провайдера, модель и режимы — конфиг соберётся сам и его можно сразу скопировать. Ключ попадает в файл как есть; если не хотите видеть его в буфере обмена, оставьте поле пустым — встанет заглушка.",
      "cfg.provider": "Провайдер",
      "cfg.provider.local": "Локальная модель",
      "cfg.provider.custom": "Свой gateway",
      "cfg.models": "Модели через запятую",
      "cfg.mode": "Режим",
      "cfg.tools": "Инструменты",
      "cfg.subagents": "Подагенты",
      "cfg.ondemand": "Инструменты по требованию",
      "cfg.copy": "Скопировать",
      "cfg.preview.provider": "Провайдер",
      "cfg.preview.baseUrl": "Endpoint",
      "cfg.preview.model": "Модель",
      "cfg.preview.mode": "Режим",
      "cfg.preview.tools": "Инструменты",
      "cfg.hint": "Режим выбирается в панели и сохраняется в чате — здесь видно, какие инструменты он даёт. Свои режимы описываются в agentPanel.modes.",
    },

    en: {
      "meta.title": "Harbor Agents — local agent panel for VS Code",
      "meta.description":
        "Local agent panel for VS Code. Bring your own OpenAI-compatible API — chats stay on your machine, no Harbor backend, analytics, or telemetry.",

      "nav.features": "Features",
      "nav.modes": "Modes",
      "nav.privacy": "Privacy",
      "nav.quickstart": "Quick start",
      "nav.plugins": "Plugins",
      "nav.install": "Install",

      "hero.badge": "VS Code · MIT · runs locally",
      "hero.title": "An AI agent in your VS&nbsp;Code. <em>Your API only.</em>",
      "hero.subtitle":
        "Harbor Agents is a local agent panel in the sidebar: chats, keys, and history stay on your machine. Harbor has no backend, no analytics, and no telemetry.",
      "hero.ctaInstall": "Install from Marketplace",
      "hero.ctaGithub": "Source on GitHub",
      "hero.fact1": "Harbor servers",
      "hero.fact2": "any endpoint and model",
      "hero.fact3": "VS Code version",
      "hero.mockAgent": "Exploring the codebase… <code>grep</code> → <code>read</code> → editing 2 files",

      "why.title": "Why Harbor Agents",
      "why.lead": "An agent that lives in your editor — and not on someone else's servers.",
      "why.1.title": "Your API only",
      "why.1.text":
        "OpenAI, Azure, corporate gateways, local models — any OpenAI-compatible endpoint: <code>baseUrl</code> + <code>apiKey</code> and a list of models.",
      "why.2.title": "Private by default",
      "why.2.text":
        "No Harbor servers, no analytics, no telemetry. Network calls go only to endpoints you configured yourself.",
      "why.3.title": "Sidebar panel",
      "why.3.text":
        "Multiple agents (chats), archive, message search, and conversation branches without losing the main thread.",
      "why.4.title": "Project agent",
      "why.4.text":
        "Codebase search, reading and editing files, terminal commands, <code>@file</code>, editor selection, and attachments.",
      "why.5.title": "MCP and browser",
      "why.5.text":
        "Figma and your own MCP servers (stdio / HTTP), Playwright and Chrome DevTools presets — headless or your own Chrome.",
      "why.6.title": "Plugins",
      "why.6.text":
        "Hooks, custom tools, and settings pages on top of the agent; extensions are declared as data in <code>harbor-plugin.json</code>.",

      "modes.title": "Modes for every task",
      "modes.lead": "From a full loop to read-only questions — plus custom modes in Settings.",
      "modes.agent.title": "Full loop",
      "modes.agent.text":
        "Explore, edit files, run commands. Read / grep / ls + edit / write / bash, subtask delegation.",
      "modes.plan.title": "Plan without edits",
      "modes.plan.text":
        "Explore and draft an implementation plan without touching code. Then switch to implementation (Build).",
      "modes.ask.title": "Questions about code",
      "modes.ask.text": "Answers and explanations with zero edits: read-only tools only.",

      "features.title": "Features",
      "features.lead": "Everything the agent needs for daily work — and nothing extra.",
      "features.1.title": "Diff review",
      "features.1.text": "A changes card with a jump to Source Control",
      "features.2.title": "Commit messages",
      "features.2.text": "Generated by your model: prompt and language per all workspaces or the current one",
      "features.3.title": "@file and images",
      "features.3.text": "Multimodal attachments: vision when the model supports it",
      "features.4.title": "Editor context",
      "features.4.text": "Floating Add to Chat above selections, context-window indicator",
      "features.5.title": "Response branches",
      "features.5.text": "Branch the dialogue without losing the main thread",
      "features.6.title": "Run control",
      "features.6.text": "Stop, edit &amp; resend, regenerate, search within the chat",
      "features.7.title": "Figma",
      "features.7.text": "OAuth or PAT — the agent reads designs from figma.com links",
      "features.8.title": "Sessions per workspace",
      "features.8.text": "History is stored locally and split per project",

      "privacy.title": "Privacy is architecture, not a promise",
      "privacy.lead": "Harbor Agents physically has no server your code could leak to.",
      "privacy.1": "Chat history, agents, and keys live in your VS Code storage / settings",
      "privacy.2": "Code and chats are never sent to a Harbor service — there is none",
      "privacy.3": "Network calls go only to endpoints you configured (LLM API and MCP)",
      "privacy.4": "What your API / MCP stores is up to them — use trusted services",

      "quickstart.title": "Quick start",
      "quickstart.lead": "Four steps from install to the agent's first turn.",
      "quickstart.1.title": "Install Harbor Agents",
      "quickstart.1.text": "From the VS Code Marketplace — or install the <code>.vsix</code> from GitHub releases.",
      "quickstart.2.title": "Add a provider",
      "quickstart.2.text": "Settings → Harbor Agents: <code>baseUrl</code>, <code>apiKey</code>, and at least one model.",
      "quickstart.3.title": "Open the panel",
      "quickstart.3.text": "Command Palette → <strong>Harbor Agents: Open</strong> — the panel appears in the sidebar.",
      "quickstart.4.title": "Put it to work",
      "quickstart.4.text":
        "Select code → <strong>Add Selection to Chat</strong> (<kbd>Cmd/Ctrl+Shift+L</kbd>) and give it a task.",
      "quickstart.note": "Requirements: VS Code 1.101+ and an OpenAI-compatible API",

      "plugins.title": "Plugins: the agent as a platform",
      "plugins.lead":
        "Settings → Plugins: extend it with data from your repo (<code>.harbor/plugins</code>) or globally (<code>~/.harbor/plugins</code>).",
      "plugins.1.title": "Hooks",
      "plugins.1.text":
        "Reactions to turn events (<code>beforeTool</code>, <code>afterTool</code>, <code>turnStart</code>, <code>turnEnd</code>): call filters, notifications, system-prompt additions, shell commands.",
      "plugins.2.title": "Tools",
      "plugins.2.text":
        "Your own agent tools backed by shell or HTTP with <code>$field</code> / <code>${ENV}</code> / <code>$settings.id</code> placeholders.",
      "plugins.3.title": "Settings pages",
      "plugins.3.text":
        "A plugin settings form in Settings → Plugins; values are stored locally and seen by its hooks and tools.",
      "plugins.warning":
        "Hooks and tools run commands without approval — install plugins from trusted sources.",

      "final.title": "Bring the agent into your harbor",
      "final.lead": "Local. With your API. No telemetry.",

      "footer.ruName": "Гавань агентов (in Russian)",
      "footer.issues": "Issues",
      "footer.note": "Not affiliated with Microsoft. Visual Studio Code is a trademark of Microsoft.",

      "nav.demo": "Demo",
      "nav.configure": "Configure",

      "trust.map.title": "Where the data physically lives",
      "trust.map.local": "Your machine",
      "trust.map.local1": "Chat history, agents, answer branches",
      "trust.map.local2": "API keys in your settings",
      "trust.map.local3": "Code, files and the project terminal",
      "trust.map.wire": "your endpoint only",
      "trust.map.net": "Internet",
      "trust.map.net1": "Your LLM endpoint (baseUrl)",
      "trust.map.net2": "Your MCP servers",
      "trust.map.net3": "Harbor servers — do not exist",

      "trust.net.title": "Network requests of this page",
      "trust.net.external": "external domains",
      "trust.net.empty": "Collecting the request list…",
      "trust.net.hint": "Open the Network tab in DevTools and reload — you will see the same list. Fonts and the 3D scene live next to the page: nothing goes out.",

      "demo.title": "Try the agent before installing",
      "demo.lead": "A tiny repository lives here and the agent works for real: reads files, searches the code, edits and shows a diff. Requests go only to your endpoint.",
      "demo.model": "Model",
      "demo.task": "Task for the agent",
      "demo.run": "Run the agent",
      "demo.stop": "Stop",
      "demo.reset": "Reset files",
      "demo.note": "The key lives only in this tab's memory (never localStorage) and goes exclusively to the endpoint you typed. If the endpoint blocks browser requests (CORS) — try a local model such as Ollama.",
      "demo.files": "Sandbox files",
      "demo.log": "Agent log",
      "demo.diff": "Changes",
      "demo.idle": "No task yet. The sandbox holds three files of a small API server — bring them back with «Reset files».",
      "demo.diffEmpty": "Edits will appear here.",

      "cfg.title": "Build your settings.json",
      "cfg.lead": "Pick a provider, models and modes — the config builds itself and can be copied right away. The key goes into the file as typed; leave the field empty to keep a placeholder out of your clipboard.",
      "cfg.provider": "Provider",
      "cfg.provider.local": "Local model",
      "cfg.provider.custom": "Custom gateway",
      "cfg.models": "Models, comma separated",
      "cfg.mode": "Mode",
      "cfg.tools": "Tools",
      "cfg.subagents": "Sub-agents",
      "cfg.ondemand": "Tools on demand",
      "cfg.copy": "Copy",
      "cfg.preview.provider": "Provider",
      "cfg.preview.baseUrl": "Endpoint",
      "cfg.preview.model": "Model",
      "cfg.preview.mode": "Mode",
      "cfg.preview.tools": "Tools",
      "cfg.hint": "The mode is picked in the panel and stored with the chat — here you can see which tools it gives. Custom modes are described in agentPanel.modes.",
    },
  };

  function apply(lang) {
    const table = dict[lang];
    if (!table) return;

    document.documentElement.lang = lang;
    document.documentElement.setAttribute("data-lang", lang);

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      const value = table[key];
      if (value === undefined) return;
      if (el.tagName === "META") {
        el.setAttribute("content", value);
      } else if (el.tagName === "TITLE") {
        document.title = value;
      } else {
        el.innerHTML = value;
      }
    });

    document.querySelectorAll("[data-set-lang]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-set-lang") === lang);
    });

    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch (_) {
      /* private mode — ignore */
    }
  }

  document.querySelectorAll("[data-set-lang]").forEach((btn) => {
    btn.addEventListener("click", () => apply(btn.getAttribute("data-set-lang")));
  });

  let initial = "ru";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "ru" || saved === "en") initial = saved;
  } catch (_) {
    /* ignore */
  }
  apply(initial);
})();
