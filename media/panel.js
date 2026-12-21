(() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));

  // media/src/panel/lib/panel-state.js
  var require_panel_state = __commonJS({
    "media/src/panel/lib/panel-state.js"(exports, module) {
      var panelState20 = {};
      if (typeof module !== "undefined" && module.exports) {
        module.exports = { panelState: panelState20 };
      }
    }
  });

  // media/src/panel/lib/markdown-prep.js
  var require_markdown_prep = __commonJS({
    "media/src/panel/lib/markdown-prep.js"(exports, module) {
      var FILE_EXT2 = "ts|tsx|js|jsx|mjs|cjs|json|css|scss|less|sass|md|mdx|py|go|rs|java|kt|kts|vue|svelte|html|htm|yml|yaml|toml|xml|svg|sh|bash|zsh|env|lock|swift|dart|php|rb|cs|cpp|cc|cxx|h|hpp|sql|graphql|gql|proto|txt|csv|gitignore|dockerignore|editorconfig";
      function escapeHtml15(value) {
        return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      }
      __name(escapeHtml15, "escapeHtml");
      function isFilePath3(value) {
        const s = String(value || "").trim();
        if (!s || /\s/.test(s) || s.includes("://")) {
          return false;
        }
        if (/^https?:\/\//i.test(s)) {
          return false;
        }
        if (s.includes("/")) {
          if (new RegExp(`\\.(?:${FILE_EXT2})$`, "i").test(s)) {
            return true;
          }
          if (/^(?:\.\/|\.\.\/)?(?:[\w.\u2026-]+\/)+[\w.\u2026-]+$/.test(s)) {
            return true;
          }
          return false;
        }
        return new RegExp(`^[\\w.-]+\\.(?:${FILE_EXT2})$`, "i").test(s);
      }
      __name(isFilePath3, "isFilePath");
      function splitTrailingPunctuation2(url) {
        let href = String(url);
        let trailing = "";
        while (href.length > 8 && /[*_~.,);:!?]$/.test(href)) {
          trailing = href.slice(-1) + trailing;
          href = href.slice(0, -1);
        }
        return { href, trailing };
      }
      __name(splitTrailingPunctuation2, "splitTrailingPunctuation");
      function splitFilePathPunctuation2(path) {
        let href = String(path);
        let trailing = "";
        while (href.length > 4 && /[.,;:!?)\]]$/.test(href)) {
          trailing = href.slice(-1) + trailing;
          href = href.slice(0, -1);
        }
        return { href, trailing };
      }
      __name(splitFilePathPunctuation2, "splitFilePathPunctuation");
      function parseCodeFenceMeta2(langRaw) {
        const lang = String(langRaw || "").trim();
        if (!lang) {
          return { language: "", path: "", startLine: 0, endLine: 0 };
        }
        const langCite = lang.match(
          /^([\w.+#-]+)\s+(\d+)(?::(\d+))?:(.+)$/
        );
        if (langCite) {
          return {
            language: langCite[1],
            path: langCite[4].trim(),
            startLine: Number(langCite[2]),
            endLine: langCite[3] ? Number(langCite[3]) : Number(langCite[2])
          };
        }
        const cite = lang.match(/^(\d+)(?::(\d+))?:(.+)$/);
        if (cite) {
          const startLine = Number(cite[1]);
          const endLine = cite[2] ? Number(cite[2]) : startLine;
          return {
            language: "",
            path: cite[3].trim(),
            startLine,
            endLine
          };
        }
        const withPath = lang.match(
          /^([\w.+#-]+)\s+(.+?):(\d+)(?:-(\d+))?$/
        );
        if (withPath) {
          return {
            language: withPath[1],
            path: withPath[2].trim(),
            startLine: Number(withPath[3]),
            endLine: withPath[4] ? Number(withPath[4]) : Number(withPath[3])
          };
        }
        const langPath = lang.match(/^([\w.+#-]+)\s+(\S.+)$/);
        if (langPath && (langPath[2].includes("/") || langPath[2].includes("."))) {
          return {
            language: langPath[1],
            path: langPath[2].trim(),
            startLine: 0,
            endLine: 0
          };
        }
        return { language: lang, path: "", startLine: 0, endLine: 0 };
      }
      __name(parseCodeFenceMeta2, "parseCodeFenceMeta");
      function extractCitationFences2(raw) {
        const fences = [];
        const re = /(^|\n)[ \t]*(`{3,}|~{3,})[ \t]*(\d+:\d+:[^\n]+|\d+:[^\n]+)\r?\n([\s\S]*?)\r?\n?[ \t]*\2[ \t]*(?=\r?\n|$)/g;
        const text = String(raw || "").replace(
          re,
          (full, lead, _fence, meta, body) => {
            const id = fences.length;
            fences.push({
              meta: meta.trim(),
              body: body.replace(/\r/g, ""),
              lead
            });
            return `${lead}

CITE${id}

`;
          }
        );
        return { text, fences };
      }
      __name(extractCitationFences2, "extractCitationFences");
      function restoreCitationFences2(html, blocks) {
        if (!blocks.length) {
          return html;
        }
        return String(html || "").replace(/\u0002CITE(\d+)\u0002/g, (_, id) => {
          return blocks[Number(id)] || "";
        });
      }
      __name(restoreCitationFences2, "restoreCitationFences");
      if (typeof module !== "undefined" && module.exports) {
        module.exports = {
          FILE_EXT: FILE_EXT2,
          escapeHtml: escapeHtml15,
          isFilePath: isFilePath3,
          splitTrailingPunctuation: splitTrailingPunctuation2,
          splitFilePathPunctuation: splitFilePathPunctuation2,
          parseCodeFenceMeta: parseCodeFenceMeta2,
          extractCitationFences: extractCitationFences2,
          restoreCitationFences: restoreCitationFences2
        };
      }
    }
  });

  // media/src/panel/lib/feed-time.js
  var require_feed_time = __commonJS({
    "media/src/panel/lib/feed-time.js"(exports, module) {
      var FEED_LONG_USER_LINES = 10;
      var FEED_LONG_USER_CHARS = 900;
      var FEED_TIME_GAP_MS = 60 * 60 * 1e3;
      function feedDayStart(ts) {
        const d = new Date(ts);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      }
      __name(feedDayStart, "feedDayStart");
      function feedDayKind2(ts, now = Date.now()) {
        const today = feedDayStart(now);
        const day = feedDayStart(ts);
        if (day >= today) {
          return "today";
        }
        if (day >= today - 864e5) {
          return "yesterday";
        }
        return "other";
      }
      __name(feedDayKind2, "feedDayKind");
      function shouldInsertTimeSeparator2(ts, prev, isFirstTurn) {
        if (!prev && !isFirstTurn) {
          return false;
        }
        if (prev && ts - prev < FEED_TIME_GAP_MS && feedDayStart(ts) === feedDayStart(prev)) {
          return false;
        }
        return true;
      }
      __name(shouldInsertTimeSeparator2, "shouldInsertTimeSeparator");
      function shouldCollapseLongUser2({ isPlan, lines, charCount }) {
        if (!isPlan && lines <= FEED_LONG_USER_LINES && charCount <= FEED_LONG_USER_CHARS) {
          return false;
        }
        return true;
      }
      __name(shouldCollapseLongUser2, "shouldCollapseLongUser");
      if (typeof module !== "undefined" && module.exports) {
        module.exports = {
          FEED_LONG_USER_LINES,
          FEED_LONG_USER_CHARS,
          FEED_TIME_GAP_MS,
          feedDayStart,
          feedDayKind: feedDayKind2,
          shouldInsertTimeSeparator: shouldInsertTimeSeparator2,
          shouldCollapseLongUser: shouldCollapseLongUser2
        };
      }
    }
  });

  // media/src/panel/lib/plan-summary.js
  var require_plan_summary = __commonJS({
    "media/src/panel/lib/plan-summary.js"(exports, module) {
      var PLAN_SECTION_DEFS2 = [
        { key: "goal", re: /^(?:Цель|Goal)(?![\p{L}\p{N}])/iu, required: true },
        { key: "context", re: /^(?:Контекст|Context)(?![\p{L}\p{N}])/iu },
        {
          key: "steps",
          re: /^(?:Шаги|Steps|План\s+работ|Implementation\s+steps)(?![\p{L}\p{N}])/iu,
          required: true
        },
        {
          key: "files",
          re: /^(?:Затронутые|Затрагиваемые|Affected|Изменяемые\s+файлы|Files)(?![\p{L}\p{N}])/iu,
          required: true
        },
        {
          key: "verify",
          re: /^(?:Проверка|Verification|Тестирование|Testing|Acceptance)(?![\p{L}\p{N}])/iu,
          required: true
        },
        { key: "risks", re: /^(?:Риски|Risks)(?![\p{L}\p{N}])/iu },
        { key: "outOfScope", re: /^(?:Вне\s+рамок|Out\s+of\s+scope)(?![\p{L}\p{N}])/iu }
      ];
      var PLAN_PATH_LINE_RE2 = /^(.+?\.[A-Za-z0-9]+|(?:[\w.@-]+\/)+[\w.@-]+)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?$/;
      function summarizePlanMarkdown4(markdown) {
        const lines = String(markdown || "").split(/\r?\n/);
        const sections = {};
        let current = "";
        let goalInline = "";
        const plain = /* @__PURE__ */ __name((value) => String(value || "").replace(/[*_`]+/g, "").replace(/\s+/g, " ").trim(), "plain");
        for (const line of lines) {
          const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line) || /^\s{0,3}\*\*([^*]+?)\*\*\s*:?\s*(.*)$/.exec(line);
          if (heading) {
            const label = plain(heading[1]).replace(/:\s*$/, "");
            const def = PLAN_SECTION_DEFS2.find((d) => d.re.test(label));
            if (def) {
              current = def.key;
              sections[current] = sections[current] || [];
              const rest = plain(heading[2] || "") || plain(label.replace(def.re, "").replace(/^\s*[:—–-]\s*/, ""));
              if (current === "goal" && rest) {
                goalInline = rest;
              }
              continue;
            }
            if (/^\s{0,3}#{1,6}\s/.test(line)) {
              current = "";
              continue;
            }
          }
          if (current) {
            sections[current].push(line);
          }
        }
        const topNumbered = /* @__PURE__ */ __name((list) => list.filter((l) => /^\s{0,3}\d+[.)]\s+\S/.test(l)).length, "topNumbered");
        const topItems = /* @__PURE__ */ __name((list) => list.filter((l) => /^\s?(?:\d+[.)]|[-*+•])\s+\S/.test(l)).length, "topItems");
        let goal = goalInline;
        if (!goal && sections.goal) {
          const first = sections.goal.find((l) => l.trim());
          goal = plain(first ? first.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "") : "");
        }
        let steps = sections.steps ? topNumbered(sections.steps) || topItems(sections.steps) : 0;
        if (!sections.steps) {
          steps = topNumbered(lines);
        }
        const files = sections.files ? topItems(sections.files) : 0;
        const missing = PLAN_SECTION_DEFS2.filter(
          (d) => d.required && !(sections[d.key] && sections[d.key].some((l) => l.trim())) && !(d.key === "goal" && goal) && !(d.key === "steps" && steps > 0)
        ).map((d) => d.key);
        return { goal, steps, files, missing };
      }
      __name(summarizePlanMarkdown4, "summarizePlanMarkdown");
      if (typeof module !== "undefined" && module.exports) {
        module.exports = { PLAN_SECTION_DEFS: PLAN_SECTION_DEFS2, PLAN_PATH_LINE_RE: PLAN_PATH_LINE_RE2, summarizePlanMarkdown: summarizePlanMarkdown4 };
      }
    }
  });

  // media/src/panel/lib/narration-steps.js
  var require_narration_steps = __commonJS({
    "media/src/panel/lib/narration-steps.js"(exports, module) {
      function narrationTodoStepNumber2(text) {
        const m = /(?:^|[\n.;!?]\s*|\s)(?:Шаг|Этап|Step)\s*№?\s*(\d{1,2})(?!\d)(?:\s*(?:из|of|\/)\s*\d{1,2})?\s*(?:[—–:.-]|$)/i.exec(
          String(text || "")
        );
        return m ? Number(m[1]) : 0;
      }
      __name(narrationTodoStepNumber2, "narrationTodoStepNumber");
      function stripNarrationStepPrefix2(text) {
        const value = String(text || "");
        const m = /^\s*(?:Шаг|Этап|Step)\s*№?\s*\d{1,2}(?!\d)(?:\s*(?:из|of|\/)\s*\d{1,2})?\s*(?:[—–:.-]\s*|$)/i.exec(
          value
        );
        if (!m) {
          return value;
        }
        const rest = value.slice(m[0].length);
        return rest.charAt(0).toUpperCase() + rest.slice(1);
      }
      __name(stripNarrationStepPrefix2, "stripNarrationStepPrefix");
      if (typeof module !== "undefined" && module.exports) {
        module.exports = { narrationTodoStepNumber: narrationTodoStepNumber2, stripNarrationStepPrefix: stripNarrationStepPrefix2 };
      }
    }
  });

  // media/src/panel/lib/i18n-plural.js
  var require_i18n_plural = __commonJS({
    "media/src/panel/lib/i18n-plural.js"(exports, module) {
      function ruPlural2(n, one, few, many) {
        const abs = Math.abs(Number(n) || 0);
        const mod100 = abs % 100;
        const mod10 = abs % 10;
        if (mod100 >= 11 && mod100 <= 14) {
          return many;
        }
        if (mod10 === 1) {
          return one;
        }
        if (mod10 >= 2 && mod10 <= 4) {
          return few;
        }
        return many;
      }
      __name(ruPlural2, "ruPlural");
      if (typeof module !== "undefined" && module.exports) {
        module.exports = { ruPlural: ruPlural2 };
      }
    }
  });

  // media/src/panel/02-dom-refs.js
  var import_panel_state = __toESM(require_panel_state());
  var messagesEl = document.getElementById("messages");
  var promptEl = (
    /** @type {HTMLTextAreaElement | null} */
    document.getElementById("prompt")
  );
  var sendBtn = document.getElementById("sendBtn");
  var composerPlusEl = document.getElementById("composerPlus");
  var composerPlusBtn = document.getElementById("composerPlusBtn");
  var composerPlusMenu = document.getElementById("composerPlusMenu");
  var modePicker = document.getElementById("modePicker");
  var modeTrigger = document.getElementById("modeTrigger");
  var modeLabel = document.getElementById("modeLabel");
  var modeMenu = document.getElementById("modeMenu");
  var tddToggle = document.getElementById("tddToggle");
  var tddToggleLabel = document.getElementById("tddToggleLabel");
  var reasonPicker = document.getElementById("reasonPicker");
  var reasonTrigger = document.getElementById("reasonTrigger");
  var reasonLabel = document.getElementById("reasonLabel");
  var reasonMenu = document.getElementById("reasonMenu");
  var attachPreviewEl = document.getElementById("attachPreview");
  var selectionPreviewEl = document.getElementById("selectionPreview");
  var mentionMenuEl = document.getElementById("mentionMenu");
  var composerEl = document.getElementById("composer");
  var composerWrapEl = document.getElementById("composerWrap");
  var composerScmActionsEl = document.getElementById("composerScmActions");
  var composerPlanActionsEl = document.getElementById("composerPlanActions");
  var composerDropHintEl = document.getElementById("composerDropHint");
  var messageQueueEl = document.getElementById("messageQueue");
  var modelPicker = document.getElementById("modelPicker");
  var modelTrigger = document.getElementById("modelTrigger");
  var modelLabel = document.getElementById("modelLabel");
  var modelMenu = document.getElementById("modelMenu");
  var workspaceShell = document.getElementById("workspaceShell");
  var agentsRailBackdrop = document.getElementById("agentsRailBackdrop");
  var agentsScreen = document.getElementById("agentsScreen");
  var archiveScreen = document.getElementById("archiveScreen");
  var settingsScreen = document.getElementById("settingsScreen");
  var chatScreen = document.getElementById("chatScreen");
  var chatBranchesEl = document.getElementById("chatBranches");
  var agentsListEl = document.getElementById("agentsList");
  var archiveListEl = document.getElementById("archiveList");
  var settingsProvidersList = document.getElementById("settingsProvidersPane");
  var settingsModelsList = document.getElementById("settingsModelsPane");
  var newAgentBtn = document.getElementById("newAgentBtn");
  var chatNewAgentBtn = document.getElementById("chatNewAgentBtn");
  var openArchiveBtn = document.getElementById("openArchiveBtn");
  var openSettingsBtn = document.getElementById("openSettingsBtn");
  var backFromArchiveBtn = document.getElementById("backFromArchiveBtn");
  var deleteAllArchiveBtn = document.getElementById("deleteAllArchiveBtn");
  var settingsSaveStatus = document.getElementById("settingsSaveStatus");
  var addModelBtn = document.getElementById("addModelBtn");
  var settingsModelsHint = document.getElementById("settingsModelsHint");
  var settingsModelsJson = document.getElementById("settingsModelsJson");
  var importModelsJsonBtn = document.getElementById("importModelsJsonBtn");
  var exportModelsJsonBtn = document.getElementById("exportModelsJsonBtn");
  var settingsJsonHint = document.getElementById("settingsJsonHint");
  var modelEditApiPane = document.getElementById("modelEditApiPane");
  var modelEditApiNote = document.getElementById("modelEditApiNote");
  var modelEditApiFetchBtn = document.getElementById("modelEditApiFetchBtn");
  var modelEditApiSelectNewBtn = document.getElementById(
    "modelEditApiSelectNewBtn"
  );
  var modelEditApiStatus = document.getElementById("modelEditApiStatus");
  var modelEditApiSearchWrap = document.getElementById(
    "modelEditApiSearchWrap"
  );
  var modelEditApiSearchLabel = document.getElementById(
    "modelEditApiSearchLabel"
  );
  var modelEditApiSearch = document.getElementById("modelEditApiSearch");
  var modelEditApiList = document.getElementById("modelEditApiList");
  var fetchModelsModal = document.getElementById("fetchModelsModal");
  var fetchModelsTitle = document.getElementById("fetchModelsTitle");
  var fetchModelsNote = document.getElementById("fetchModelsNote");
  var fetchModelsStatus = document.getElementById("fetchModelsStatus");
  var fetchModelsSearchWrap = document.getElementById("fetchModelsSearchWrap");
  var fetchModelsSearchLabel = document.getElementById(
    "fetchModelsSearchLabel"
  );
  var fetchModelsSearch = document.getElementById("fetchModelsSearch");
  var fetchModelsSelectWrap = document.getElementById(
    "fetchModelsSelectWrap"
  );
  var fetchModelsSelectNewBtn = document.getElementById(
    "fetchModelsSelectNewBtn"
  );
  var fetchModelsList = document.getElementById("fetchModelsList");
  var fetchModelsCloseBtn = document.getElementById("fetchModelsCloseBtn");
  var fetchModelsCancelBtn = document.getElementById("fetchModelsCancelBtn");
  var fetchModelsAddBtn = document.getElementById("fetchModelsAddBtn");
  var modelEditModal = document.getElementById("modelEditModal");
  var modelEditTitle = document.getElementById("modelEditTitle");
  var modelEditTabs = document.getElementById("modelEditTabs");
  var modelEditManualPane = document.getElementById("modelEditManualPane");
  var modelEditJsonPane = document.getElementById("modelEditJsonPane");
  var modelEditId = document.getElementById("modelEditId");
  var modelEditLabel = document.getElementById("modelEditLabel");
  var modelEditContext = document.getElementById("modelEditContext");
  var modelEditOutput = document.getElementById("modelEditOutput");
  var modelEditVision = document.getElementById("modelEditVision");
  var modelEditProvider = document.getElementById("modelEditProvider");
  var modelEditNewProvider = document.getElementById("modelEditNewProvider");
  var modelEditNewProviderId = document.getElementById(
    "modelEditNewProviderId"
  );
  var modelEditNewProviderName = document.getElementById(
    "modelEditNewProviderName"
  );
  var modelEditNewProviderUrl = document.getElementById(
    "modelEditNewProviderUrl"
  );
  var modelEditNewProviderKey = document.getElementById(
    "modelEditNewProviderKey"
  );
  var NEW_PROVIDER_VALUE = "__new__";
  var modelEditCloseBtn = document.getElementById("modelEditCloseBtn");
  var modelEditCancelBtn = document.getElementById("modelEditCancelBtn");
  var modelEditDoneBtn = document.getElementById("modelEditDoneBtn");
  var settingsProvidersHint = document.getElementById("settingsProvidersHint");
  var addProviderBtn = document.getElementById("addProviderBtn");
  var providerEditModal = document.getElementById("providerEditModal");
  var providerEditTitle = document.getElementById("providerEditTitle");
  var providerEditId = document.getElementById("providerEditId");
  var providerEditName = document.getElementById("providerEditName");
  var providerEditBaseUrl = document.getElementById("providerEditBaseUrl");
  var providerEditStatusUrl = document.getElementById("providerEditStatusUrl");
  var providerEditApiKey = document.getElementById("providerEditApiKey");
  var providerEditProtocol = document.getElementById("providerEditProtocol");
  var providerEditPromptCache = document.getElementById("providerEditPromptCache");
  var providerEditCloseBtn = document.getElementById("providerEditCloseBtn");
  var providerEditCancelBtn = document.getElementById("providerEditCancelBtn");
  var providerEditDoneBtn = document.getElementById("providerEditDoneBtn");
  var toggleAgentsRailBtn = document.getElementById("toggleAgentsRailBtn");
  var chatAgentNameEl = document.getElementById("chatAgentName");
  var chatTitleEl = document.getElementById("chatTitle");
  var providerConnStatusEl = document.getElementById("providerConnStatus");
  var openChatSearchBtn = document.getElementById("openChatSearchBtn");
  var chatSearchPanel = document.getElementById("chatSearchPanel");
  var chatSearchInput = (
    /** @type {HTMLInputElement | null} */
    document.getElementById("chatSearchInput")
  );
  var closeChatSearchBtn = document.getElementById("closeChatSearchBtn");
  var chatSearchResults = document.getElementById("chatSearchResults");
  var contextRingEl = document.getElementById("contextRing");
  var contextRingValueEl = contextRingEl ? contextRingEl.querySelector(".context-ring-value") : null;
  var settingsLanguage = document.getElementById("settingsLanguage");
  var settingsFontSize = document.getElementById("settingsFontSize");
  var settingsFontSizeValue = document.getElementById("settingsFontSizeValue");
  var FONT_SIZE_MIN = 11;
  var FONT_SIZE_MAX = 20;
  var FONT_SIZE_DEFAULT = 13;
  function clampUiFontSize(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return FONT_SIZE_DEFAULT;
    }
    return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)));
  }
  __name(clampUiFontSize, "clampUiFontSize");
  function applyUiFontSize(value) {
    const px = clampUiFontSize(value);
    const fill = (px - FONT_SIZE_MIN) / (FONT_SIZE_MAX - FONT_SIZE_MIN) * 100;
    document.documentElement.style.setProperty("--harbor-font-size", px + "px");
    if (settingsFontSize) {
      if (settingsFontSize.value !== String(px)) {
        settingsFontSize.value = String(px);
      }
      settingsFontSize.style.setProperty("--harbor-range-fill", fill + "%");
    }
    if (settingsFontSizeValue) {
      settingsFontSizeValue.textContent = t("fontSizeValue", px);
    }
    return px;
  }
  __name(applyUiFontSize, "applyUiFontSize");
  var settingsRejectUnauthorized = document.getElementById(
    "settingsRejectUnauthorized"
  );
  var settingsSoundNotificationsEnabled = document.getElementById(
    "settingsSoundNotificationsEnabled"
  );
  var settingsSubagentsEnabled = document.getElementById(
    "settingsSubagentsEnabled"
  );
  var settingsSubagentsMaxConcurrent = (
    /** @type {HTMLInputElement | null} */
    document.getElementById("settingsSubagentsMaxConcurrent")
  );
  var settingsSubagentsTimeoutMs = (
    /** @type {HTMLInputElement | null} */
    document.getElementById("settingsSubagentsTimeoutMs")
  );
  var settingsSubagentsMaxResultChars = (
    /** @type {HTMLInputElement | null} */
    document.getElementById("settingsSubagentsMaxResultChars")
  );
  var settingsSubagentsMaxDepth = (
    /** @type {HTMLInputElement | null} */
    document.getElementById("settingsSubagentsMaxDepth")
  );
  var settingsParallelToolCallsEnabled = document.getElementById(
    "settingsParallelToolCallsEnabled"
  );
  var settingsAutoCompactEnabled = document.getElementById(
    "settingsAutoCompactEnabled"
  );
  var settingsPromptSuggestionsEnabled = document.getElementById(
    "settingsPromptSuggestionsEnabled"
  );
  var settingsToolsAutoApprove = document.getElementById(
    "settingsToolsAutoApprove"
  );
  var settingsApprovalSelects = {
    reads: document.getElementById("settingsApprovalReads"),
    web: document.getElementById("settingsApprovalWeb"),
    edits: document.getElementById("settingsApprovalEdits"),
    commands: document.getElementById("settingsApprovalCommands"),
    mcp: document.getElementById("settingsApprovalMcp"),
    subagents: document.getElementById("settingsApprovalSubagents"),
    plan: document.getElementById("settingsApprovalPlan")
  };
  var settingsTurnContextFollowUps = document.getElementById(
    "settingsTurnContextFollowUps"
  );
  var settingsCheckpointsEnabled = document.getElementById(
    "settingsCheckpointsEnabled"
  );
  var settingsSelectionHintsEnabled = document.getElementById(
    "settingsSelectionHintsEnabled"
  );
  var settingsSystemPrompt = document.getElementById("settingsSystemPrompt");
  var settingsSystemPromptToggle = document.getElementById(
    "settingsSystemPromptToggle"
  );
  var settingsSystemPromptCard = document.getElementById(
    "settingsSystemPromptCard"
  );
  var settingsSystemPromptBody = document.getElementById(
    "settingsSystemPromptBody"
  );
  var settingsSystemPromptPreview = document.getElementById(
    "settingsSystemPromptPreview"
  );
  function updateSystemPromptPreview() {
    if (!settingsSystemPromptPreview) {
      return;
    }
    const raw = String(settingsSystemPrompt?.value || "").replace(/\s+/g, " ").trim();
    settingsSystemPromptPreview.textContent = raw || t("systemPromptEmpty");
  }
  __name(updateSystemPromptPreview, "updateSystemPromptPreview");
  var settingsCommitScope = document.getElementById("settingsCommitScope");
  var settingsCommitLanguage = document.getElementById(
    "settingsCommitLanguage"
  );
  var settingsCommitModelList = document.getElementById("settingsCommitModelList");
  var settingsVisionModelList = document.getElementById("settingsVisionModelList");
  var settingsVisionRoutingTitle = document.getElementById("settingsVisionRoutingTitle");
  var settingsVisionRoutingNote = document.getElementById("settingsVisionRoutingNote");
  var settingsVisionModelsLabel = document.getElementById("settingsVisionModelsLabel");
  var settingsCommitPrompt = document.getElementById("settingsCommitPrompt");
  var settingsCommitPromptToggle = document.getElementById(
    "settingsCommitPromptToggle"
  );
  var settingsCommitPromptCard = document.getElementById(
    "settingsCommitPromptCard"
  );
  var settingsCommitPromptBody = document.getElementById(
    "settingsCommitPromptBody"
  );
  var settingsCommitPromptPreview = document.getElementById(
    "settingsCommitPromptPreview"
  );
  var settingsCommitNote = document.getElementById("settingsCommitNote");
  var settingsCommitScopeLabel = document.getElementById(
    "settingsCommitScopeLabel"
  );
  var settingsCommitLanguageLabel = document.getElementById(
    "settingsCommitLanguageLabel"
  );
  var settingsCommitModelsLabel = document.getElementById(
    "settingsCommitModelsLabel"
  );
  var settingsCommitPromptLabel = document.getElementById(
    "settingsCommitPromptLabel"
  );
  function updateCommitPromptPreview() {
    if (!settingsCommitPromptPreview) {
      return;
    }
    const raw = String(settingsCommitPrompt?.value || "").replace(/\s+/g, " ").trim();
    settingsCommitPromptPreview.textContent = raw || t("commitPromptEmpty");
  }
  __name(updateCommitPromptPreview, "updateCommitPromptPreview");
  function updateCommitScopeWorkspaceOption() {
    if (!settingsCommitScope) {
      return;
    }
    const workspaceOpt = settingsCommitScope.querySelector(
      'option[value="workspace"]'
    );
    if (workspaceOpt) {
      workspaceOpt.textContent = t(
        "commitScopeWorkspaceNamed",
        import_panel_state.panelState.settingsWorkspaceName
      );
    }
  }
  __name(updateCommitScopeWorkspaceOption, "updateCommitScopeWorkspaceOption");
  var settingsMcpNote = document.getElementById("settingsMcpNote");
  var openMcpServersBtn = document.getElementById("openMcpServersBtn");
  var mcpScreen = document.getElementById("mcpScreen");
  var backFromMcpBtn = document.getElementById("backFromMcpBtn");
  var mcpSearchInput = document.getElementById("mcpSearchInput");
  var mcpAddBtn = document.getElementById("mcpAddBtn");
  var mcpPresetsLabel = document.getElementById("mcpPresetsLabel");
  var mcpPresetsNote = document.getElementById("mcpPresetsNote");
  var mcpPresetPlaywright = document.getElementById("mcpPresetPlaywright");
  var mcpPresetGithub = document.getElementById("mcpPresetGithub");
  var mcpPresetJira = document.getElementById("mcpPresetJira");
  var mcpPresetConfluence = document.getElementById("mcpPresetConfluence");
  var mcpPresetChromeDevtools = document.getElementById(
    "mcpPresetChromeDevtools"
  );
  var mcpConfiguredTitle = document.getElementById("mcpConfiguredTitle");
  var mcpConfiguredCount = document.getElementById("mcpConfiguredCount");
  var mcpServersList = document.getElementById("mcpServersList");
  var mcpEmpty = document.getElementById("mcpEmpty");
  var mcpEditModal = document.getElementById("mcpEditModal");
  var mcpEditTitle = document.getElementById("mcpEditTitle");
  var mcpEditCloseBtn = document.getElementById("mcpEditCloseBtn");
  var mcpEditNote = document.getElementById("mcpEditNote");
  var mcpEditStatus = document.getElementById("mcpEditStatus");
  var mcpCustomEditModal = document.getElementById("mcpCustomEditModal");
  var mcpCustomEditTitle = document.getElementById("mcpCustomEditTitle");
  var mcpCustomEditCloseBtn = document.getElementById(
    "mcpCustomEditCloseBtn"
  );
  var mcpCustomEditCancelBtn = document.getElementById(
    "mcpCustomEditCancelBtn"
  );
  var mcpCustomEditSaveBtn = document.getElementById("mcpCustomEditSaveBtn");
  var mcpCustomEditId = document.getElementById("mcpCustomEditId");
  var mcpCustomName = document.getElementById("mcpCustomName");
  var mcpCustomTransport = document.getElementById("mcpCustomTransport");
  var mcpCustomStdioFields = document.getElementById("mcpCustomStdioFields");
  var mcpCustomHttpFields = document.getElementById("mcpCustomHttpFields");
  var mcpCustomCommand = document.getElementById("mcpCustomCommand");
  var mcpCustomArgs = document.getElementById("mcpCustomArgs");
  var mcpCustomEnv = document.getElementById("mcpCustomEnv");
  var mcpCustomCwd = document.getElementById("mcpCustomCwd");
  var mcpCustomUrl = document.getElementById("mcpCustomUrl");
  var mcpCustomToken = document.getElementById("mcpCustomToken");
  var mcpCustomJiraFields = document.getElementById("mcpCustomJiraFields");
  var mcpCustomJiraUrl = document.getElementById("mcpCustomJiraUrl");
  var mcpCustomJiraUrlLabel = document.getElementById("mcpCustomJiraUrlLabel");
  var mcpCustomJiraAdvancedBtn = document.getElementById(
    "mcpCustomJiraAdvancedBtn"
  );
  var mcpCustomTransportRow = document.getElementById("mcpCustomTransportRow");
  var mcpCustomJiraToken = document.getElementById("mcpCustomJiraToken");
  var mcpCustomJiraTokenLabel = document.getElementById(
    "mcpCustomJiraTokenLabel"
  );
  var mcpCustomNameLabel = document.getElementById("mcpCustomNameLabel");
  var mcpCustomTransportLabel = document.getElementById(
    "mcpCustomTransportLabel"
  );
  var mcpCustomCommandLabel = document.getElementById(
    "mcpCustomCommandLabel"
  );
  var mcpCustomArgsLabel = document.getElementById("mcpCustomArgsLabel");
  var mcpCustomEnvLabel = document.getElementById("mcpCustomEnvLabel");
  var mcpCustomCwdLabel = document.getElementById("mcpCustomCwdLabel");
  var mcpCustomUrlLabel = document.getElementById("mcpCustomUrlLabel");
  var mcpCustomTokenLabel = document.getElementById("mcpCustomTokenLabel");
  var skillsRefreshBtn = document.getElementById("skillsRefreshBtn");
  var skillsFoldersList = document.getElementById("skillsFoldersList");
  var settingsFigmaStatus = mcpEditStatus;
  var settingsFigmaConnectBtn = document.getElementById(
    "settingsFigmaConnectBtn"
  );
  var settingsFigmaDisconnectBtn = document.getElementById(
    "settingsFigmaDisconnectBtn"
  );
  var settingsFigmaPatBlock = document.getElementById(
    "settingsFigmaPatBlock"
  );
  var settingsFigmaPatNote = document.getElementById("settingsFigmaPatNote");
  var settingsFigmaPatLabel = document.getElementById(
    "settingsFigmaPatLabel"
  );
  var settingsFigmaPat = document.getElementById("settingsFigmaPat");
  var settingsFigmaPatConnectBtn = document.getElementById(
    "settingsFigmaPatConnectBtn"
  );
  var settingsFigmaPatHelpBtn = document.getElementById(
    "settingsFigmaPatHelpBtn"
  );
  var settingsModesList = document.getElementById("settingsModesList");
  var addModeBtn = document.getElementById("addModeBtn");
  var modeEditModal = document.getElementById("modeEditModal");
  var modeEditTitle = document.getElementById("modeEditTitle");
  var modeEditLabel = document.getElementById("modeEditLabel");
  var modeEditDescription = document.getElementById("modeEditDescription");
  var modeEditTools = document.getElementById("modeEditTools");
  var modeEditPrompt = document.getElementById("modeEditPrompt");
  var modeEditColor = document.getElementById("modeEditColor");
  var modeEditColorRow = document.getElementById("modeEditColorRow");
  var modeEditCloseBtn = document.getElementById("modeEditCloseBtn");
  var modeEditCancelBtn = document.getElementById("modeEditCancelBtn");
  var modeEditDoneBtn = document.getElementById("modeEditDoneBtn");
  var promptSuggestions = /* @__PURE__ */ new Map();
  var promptSuggestionRequested = /* @__PURE__ */ new Set();
  var providerConnById = {};
  function init02DomRefs() {
    import_panel_state.panelState.lastOpenedPlanKey = "";
    import_panel_state.panelState.agentsRailOpen = Boolean(state.agentsRailOpen);
    import_panel_state.panelState.mcpServersCache = [];
    import_panel_state.panelState.skillsCache = { enabled: true, directories: [], skills: [] };
    import_panel_state.panelState.figmaStatus = { state: "disconnected", enabled: true };
    import_panel_state.panelState.mcpSearchQuery = "";
    import_panel_state.panelState.activeChatId = "";
    import_panel_state.panelState.promptBasePlaceholder = "";
    import_panel_state.panelState.promptSuggestionsEnabled = true;
    import_panel_state.panelState.settingsModels = [];
    import_panel_state.panelState.selectedSettingsProviderKey = "";
    import_panel_state.panelState.settingsDefaultModelId = "";
    import_panel_state.panelState.settingsLanguageValue = "auto";
    import_panel_state.panelState.settingsWorkspaceName = "";
  }
  __name(init02DomRefs, "init02DomRefs");

  // media/src/panel/03-notifications.js
  var notificationAudioContext = null;
  function ensureNotificationAudioContext() {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }
    if (!notificationAudioContext || notificationAudioContext.state === "closed") {
      notificationAudioContext = new AudioContextCtor();
    }
    return notificationAudioContext;
  }
  __name(ensureNotificationAudioContext, "ensureNotificationAudioContext");
  function unlockNotificationAudio() {
    const ctx = ensureNotificationAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {
      });
    }
  }
  __name(unlockNotificationAudio, "unlockNotificationAudio");
  function scheduleNotificationTone(ctx, frequency, start, duration) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(1e-4, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(
      1e-4,
      start + Math.max(0.05, duration)
    );
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }
  __name(scheduleNotificationTone, "scheduleNotificationTone");
  function playRunFinishedSound(outcome) {
    const ctx = ensureNotificationAudioContext();
    if (!ctx) {
      return;
    }
    const play = /* @__PURE__ */ __name(() => {
      const start = ctx.currentTime + 0.02;
      if (outcome === "error") {
        scheduleNotificationTone(ctx, 220, start, 0.16);
        scheduleNotificationTone(ctx, 165, start + 0.17, 0.24);
      } else {
        scheduleNotificationTone(ctx, 523.25, start, 0.12);
        scheduleNotificationTone(ctx, 659.25, start + 0.13, 0.2);
      }
    }, "play");
    if (ctx.state === "suspended") {
      void ctx.resume().then(play).catch(() => {
      });
    } else {
      play();
    }
  }
  __name(playRunFinishedSound, "playRunFinishedSound");
  function init03Notifications() {
    document.addEventListener("pointerdown", unlockNotificationAudio, {
      once: true,
      capture: true
    });
    document.addEventListener("keydown", unlockNotificationAudio, {
      once: true,
      capture: true
    });
  }
  __name(init03Notifications, "init03Notifications");

  // media/src/panel/12b-settings-plugins.js
  var import_markdown_prep = __toESM(require_markdown_prep());
  function pluginSourceLabel(source) {
    return source === "workspace" ? t("pluginsScopeWorkspace") : t("pluginsScopeGlobal");
  }
  __name(pluginSourceLabel, "pluginSourceLabel");
  function pluginSettingFieldHtml(field, savedValue) {
    const name = String(field.id || "");
    const label = String(field.label || name);
    const value = savedValue !== void 0 ? savedValue : field.default !== void 0 ? field.default : field.type === "toggle" ? false : "";
    if (field.type === "toggle") {
      return `<label class="plugin-setting-row"><input type="checkbox" class="plugin-setting-input" data-field="${(0, import_markdown_prep.escapeHtml)(name)}" ${value ? "checked" : ""} /> <span>${(0, import_markdown_prep.escapeHtml)(label)}</span></label>`;
    }
    if (field.type === "select") {
      const options = (field.options || []).map((opt) => {
        const o = typeof opt === "string" ? { value: opt, label: opt } : opt;
        const optValue = String(o.value ?? "");
        return `<option value="${(0, import_markdown_prep.escapeHtml)(optValue)}" ${optValue === String(value) ? "selected" : ""}>${(0, import_markdown_prep.escapeHtml)(String(o.label ?? optValue))}</option>`;
      }).join("");
      return `<label class="plugin-setting-row"><span>${(0, import_markdown_prep.escapeHtml)(label)}</span><select class="plugin-setting-input" data-field="${(0, import_markdown_prep.escapeHtml)(name)}">${options}</select></label>`;
    }
    if (field.type === "multi") {
      return `<label class="plugin-setting-row plugin-setting-row-stack"><span>${(0, import_markdown_prep.escapeHtml)(label)}</span><textarea class="plugin-setting-input" rows="4" data-field="${(0, import_markdown_prep.escapeHtml)(name)}">${(0, import_markdown_prep.escapeHtml)(String(value ?? ""))}</textarea></label>`;
    }
    if (field.type === "file") {
      return `<label class="plugin-setting-row"><span>${(0, import_markdown_prep.escapeHtml)(label)}</span><input type="text" class="plugin-setting-input plugin-setting-file" placeholder="${(0, import_markdown_prep.escapeHtml)(t("pluginsSettingFilePath"))}" data-field="${(0, import_markdown_prep.escapeHtml)(name)}" value="${(0, import_markdown_prep.escapeHtml)(String(value ?? ""))}" /></label>`;
    }
    const type = field.type === "number" ? "number" : field.secret ? "password" : "text";
    const shown = type === "password" ? "" : String(value ?? "");
    return `<label class="plugin-setting-row"><span>${(0, import_markdown_prep.escapeHtml)(label)}</span><input type="${type}" class="plugin-setting-input" data-field="${(0, import_markdown_prep.escapeHtml)(name)}" value="${(0, import_markdown_prep.escapeHtml)(shown)}" /></label>`;
  }
  __name(pluginSettingFieldHtml, "pluginSettingFieldHtml");
  function setPluginsInstallResult(result) {
    const status = document.getElementById("pluginsInstallStatus");
    if (!status) {
      return;
    }
    const ok = !result || result.ok !== false;
    if (ok) {
      const name = String(result && result.name || "");
      const rootDir = String(result && result.rootDir || "");
      status.textContent = t(
        result && result.replaced ? "pluginsUpdated" : "pluginsInstalled",
        name,
        rootDir
      );
    } else {
      const error = String(result && result.error || "");
      status.textContent = t("pluginsInstallFailed", error);
    }
    status.dataset.state = ok ? "ok" : "error";
    status.classList.toggle("is-error", !ok);
    status.hidden = false;
  }
  __name(setPluginsInstallResult, "setPluginsInstallResult");
  function clearPluginsInstallResult() {
    const status = document.getElementById("pluginsInstallStatus");
    if (!status) {
      return;
    }
    status.hidden = true;
    status.textContent = "";
    status.classList.remove("is-error");
    delete status.dataset.state;
  }
  __name(clearPluginsInstallResult, "clearPluginsInstallResult");
  function renderPluginsSettings() {
    const list = document.getElementById("pluginsList");
    const empty = document.getElementById("pluginsEmpty");
    const plugins = Array.isArray(pluginsCache.plugins) ? pluginsCache.plugins : [];
    if (empty) {
      empty.hidden = plugins.length > 0;
    }
    if (!list) {
      return;
    }
    list.innerHTML = "";
    for (const plugin of plugins) {
      const card = document.createElement("article");
      card.className = "mcp-server-card plugin-card" + (plugin.enabled ? "" : " plugin-card--off");
      card.dataset.name = plugin.name;
      const contributes = [];
      const contrib = plugin.contributes || {};
      const settingsPage = plugin.settings && Array.isArray(plugin.settings.fields) ? plugin.settings : null;
      const settingsFields = settingsPage ? settingsPage.fields : [];
      const settingsBtnHtml = settingsFields.length ? `<button type="button" class="icon-btn plugin-settings-btn" data-name="${(0, import_markdown_prep.escapeHtml)(plugin.name)}" title="${(0, import_markdown_prep.escapeHtml)(t("pluginsSettings"))}" aria-label="${(0, import_markdown_prep.escapeHtml)(t("pluginsSettings"))}"><span class="material-symbols-outlined" aria-hidden="true">settings</span></button>` : "";
      if (contrib.skills) {
        contributes.push(`${contrib.skills} ${t("pluginsLabelSkills")}`);
      }
      if (contrib.commands) {
        contributes.push(`${contrib.commands} ${t("pluginsLabelCommands")}`);
      }
      if (contrib.rules) {
        contributes.push(`${contrib.rules} ${t("pluginsLabelRules")}`);
      }
      if (Array.isArray(contrib.mcpServers) && contrib.mcpServers.length) {
        contributes.push(
          `${contrib.mcpServers.length} ${t("pluginsLabelMcp")}`
        );
      }
      card.innerHTML = `<div class="mcp-server-icon"><span class="material-symbols-outlined" aria-hidden="true">extension</span></div><div class="mcp-server-main"><div class="mcp-server-title-row"><span class="mcp-server-name"></span><span class="mcp-badge"></span><span class="mcp-badge mcp-badge-tools"></span></div><p class="mcp-server-meta"></p><p class="plugin-error" hidden></p><div class="plugin-settings-block" hidden></div></div><div class="mcp-server-actions"><label class="mcp-switch" title="${(0, import_markdown_prep.escapeHtml)(t("pluginsSection"))}"><input type="checkbox" class="plugin-enable-toggle" data-name="${(0, import_markdown_prep.escapeHtml)(
        plugin.name
      )}" ${plugin.enabled ? "checked" : ""} /><span class="mcp-switch-track"></span></label><button type="button" class="icon-btn plugin-open-btn" data-name="${(0, import_markdown_prep.escapeHtml)(
        plugin.name
      )}" title="${(0, import_markdown_prep.escapeHtml)(
        t("pluginsOpen")
      )}" aria-label="${(0, import_markdown_prep.escapeHtml)(t("pluginsOpen"))}"><span class="material-symbols-outlined" aria-hidden="true">folder_open</span></button>` + settingsBtnHtml + `<button type="button" class="icon-btn plugin-delete-btn" data-name="${(0, import_markdown_prep.escapeHtml)(
        plugin.name
      )}" title="${(0, import_markdown_prep.escapeHtml)(
        t("pluginsUninstall")
      )}" aria-label="${(0, import_markdown_prep.escapeHtml)(t("pluginsUninstall"))}"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button></div>`;
      card.querySelector(".mcp-server-name").textContent = plugin.displayName || plugin.name;
      const badges = card.querySelectorAll(".mcp-badge");
      if (badges[0]) badges[0].textContent = pluginSourceLabel(plugin.source);
      if (badges[1]) badges[1].textContent = `v${plugin.version || "0.0.0"}`;
      const metaParts = [...contributes];
      if (plugin.source === "workspace" && !plugin.enabled) {
        metaParts.unshift(t("pluginsWorkspaceOptIn"));
      }
      card.querySelector(".mcp-server-meta").textContent = metaParts.join(" \xB7 ");
      const errEl = (
        /** @type {HTMLElement | null} */
        card.querySelector(".plugin-error")
      );
      const errors = Array.isArray(plugin.errors) ? plugin.errors : [];
      if (errors.length) {
        errEl.hidden = false;
        errEl.textContent = `${t("pluginsProblems")}: ${errors.join("; ")}`;
      }
      if (settingsFields.length) {
        const block = card.querySelector(".plugin-settings-block");
        if (block) {
          const saved = settingsPage && settingsPage.values || {};
          block.innerHTML = settingsFields.map(
            (field) => pluginSettingFieldHtml(field, saved[String(field.id || "")])
          ).join("") + `<button type="button" class="text-btn plugin-save-btn" data-name="${(0, import_markdown_prep.escapeHtml)(plugin.name)}">${(0, import_markdown_prep.escapeHtml)(t("pluginsSave"))}</button>`;
        }
      }
      list.appendChild(card);
    }
  }
  __name(renderPluginsSettings, "renderPluginsSettings");
  function closestFrom(target, selector) {
    return target instanceof Element ? target.closest(selector) : null;
  }
  __name(closestFrom, "closestFrom");
  function initPluginsSettings() {
    const installBtn = document.getElementById("pluginsInstallBtn");
    const installInput = (
      /** @type {HTMLInputElement | null} */
      document.getElementById("pluginsInstallInput")
    );
    const scopeSelect = (
      /** @type {HTMLSelectElement | null} */
      document.getElementById("pluginsScopeSelect")
    );
    const refreshBtn = document.getElementById("pluginsRefreshBtn");
    const list = document.getElementById("pluginsList");
    const sendInstall = /* @__PURE__ */ __name(() => {
      const spec = installInput ? installInput.value.trim() : "";
      if (!spec) {
        return;
      }
      clearPluginsInstallResult();
      host.postMessage({
        type: "pluginsInstall",
        spec,
        scope: scopeSelect && scopeSelect.value === "workspace" ? "workspace" : "global"
      });
      if (installInput) {
        installInput.value = "";
      }
    }, "sendInstall");
    if (installBtn) {
      installBtn.addEventListener("click", sendInstall);
    }
    if (installInput) {
      installInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          sendInstall();
        }
      });
    }
    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => {
        host.postMessage({ type: "pluginsRefreshList" });
      });
    }
    if (!list) {
      return;
    }
    list.addEventListener("click", (event) => {
      const openBtn = closestFrom(event.target, ".plugin-open-btn");
      if (openBtn) {
        const name = openBtn.getAttribute("data-name") || "";
        const plugin = (pluginsCache.plugins || []).find(
          (p) => p.name === name
        );
        if (plugin && plugin.rootDir) {
          host.postMessage({
            type: "pluginsOpenPath",
            path: plugin.rootDir
          });
        }
        return;
      }
      const settingsBtn = closestFrom(event.target, ".plugin-settings-btn");
      if (settingsBtn) {
        const card = settingsBtn.closest(".plugin-card");
        const block = card && card.querySelector(".plugin-settings-block");
        if (block) {
          block.hidden = !block.hidden;
        }
        return;
      }
      const saveBtn = closestFrom(event.target, ".plugin-save-btn");
      if (saveBtn) {
        const name = saveBtn.getAttribute("data-name") || "";
        const card = saveBtn.closest(".plugin-card");
        const block = card && card.querySelector(".plugin-settings-block");
        if (name && block) {
          const values = {};
          for (const input of block.querySelectorAll(".plugin-setting-input")) {
            const field = input.getAttribute("data-field") || "";
            if (input.type === "checkbox") {
              values[field] = input.checked;
            } else if (input.type === "password" && !input.value) {
              continue;
            } else if (input.type === "number") {
              values[field] = input.value === "" ? null : Number(input.value);
            } else {
              values[field] = input.value;
            }
          }
          host.postMessage({ type: "pluginsSaveSettings", name, values });
        }
        return;
      }
      const deleteBtn = closestFrom(event.target, ".plugin-delete-btn");
      if (deleteBtn) {
        const name = deleteBtn.getAttribute("data-name") || "";
        if (name) {
          host.postMessage({ type: "pluginsUninstall", name });
        }
      }
    });
    list.addEventListener("change", (event) => {
      const toggle = closestFrom(event.target, ".plugin-enable-toggle");
      if (toggle) {
        host.postMessage({
          type: "pluginsSetEnabled",
          name: toggle.getAttribute("data-name") || "",
          enabled: Boolean(toggle.checked)
        });
      }
    });
  }
  __name(initPluginsSettings, "initPluginsSettings");
  function init12bSettingsPlugins() {
    initPluginsSettings();
  }
  __name(init12bSettingsPlugins, "init12bSettingsPlugins");

  // media/src/panel/19-clipboard-bindings.js
  var import_panel_state2 = __toESM(require_panel_state());
  var harborAgentNavAt = 0;
  var preventFileDragDefault = /* @__PURE__ */ __name((event) => {
    if (isFileDrag(event.dataTransfer)) {
      event.preventDefault();
    }
  }, "preventFileDragDefault");
  function extractClipboardImages(clipboardData) {
    const files = [];
    const seen = /* @__PURE__ */ new Set();
    const push = /* @__PURE__ */ __name((file) => {
      if (!file) {
        return;
      }
      const key = `${file.name}:${file.size}:${file.type}:${file.lastModified || 0}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      files.push(file);
    }, "push");
    if (clipboardData?.files?.length) {
      for (const file of Array.from(clipboardData.files)) {
        push(file);
      }
    }
    const items = files.length ? null : clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item && item.type && item.type.startsWith("image/")) {
          push(item.getAsFile());
        }
      }
    }
    return files;
  }
  __name(extractClipboardImages, "extractClipboardImages");
  async function readClipboardImagesFallback() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
      return [];
    }
    try {
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        for (const type of item.types) {
          if (!type.startsWith("image/")) {
            continue;
          }
          const blob = await item.getType(type);
          const ext = type.split("/")[1] || "png";
          files.push(
            new File([blob], `clipboard.${ext}`, {
              type,
              lastModified: Date.now()
            })
          );
        }
      }
      return files;
    } catch {
      return [];
    }
  }
  __name(readClipboardImagesFallback, "readClipboardImagesFallback");
  var lastHostClipboardImageRequestAt = 0;
  var hostClipboardPasteFallback = null;
  function requestHostClipboardImage(fallbackFiles) {
    if (Array.isArray(fallbackFiles) && fallbackFiles.length) {
      hostClipboardPasteFallback = fallbackFiles;
    }
    const now = Date.now();
    if (now - lastHostClipboardImageRequestAt < 400) {
      return;
    }
    lastHostClipboardImageRequestAt = now;
    host.postMessage({ type: "requestClipboardImage" });
  }
  __name(requestHostClipboardImage, "requestHostClipboardImage");
  function handleHostClipboardImageResult(msg) {
    const fallback = hostClipboardPasteFallback;
    hostClipboardPasteFallback = null;
    if (msg && msg.found) {
      return;
    }
    if (fallback && fallback.length) {
      void ingestDroppedFiles(fallback);
    }
  }
  __name(handleHostClipboardImageResult, "handleHostClipboardImageResult");
  async function handleChatImagePaste(event) {
    if (!chatScreen || chatScreen.hidden) {
      return;
    }
    let imageFiles = extractClipboardImages(event.clipboardData);
    if (harborHostAvailable()) {
      if (imageFiles.length) {
        event.preventDefault();
        event.stopPropagation();
      }
      requestHostClipboardImage(imageFiles);
      return;
    }
    if (!imageFiles.length) {
      imageFiles = await readClipboardImagesFallback();
    }
    if (!imageFiles.length) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    await ingestDroppedFiles(imageFiles);
    if (promptEl && typeof promptEl.focus === "function") {
      promptEl.focus();
    }
  }
  __name(handleChatImagePaste, "handleChatImagePaste");
  function isEditableClipboardTarget(el) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      return true;
    }
    return Boolean(el && el.isContentEditable);
  }
  __name(isEditableClipboardTarget, "isEditableClipboardTarget");
  function selectedPlainText() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      return "";
    }
    return selection.toString();
  }
  __name(selectedPlainText, "selectedPlainText");
  function writeTextToClipboard(text) {
    const done = /* @__PURE__ */ __name(() => showCopyToast(t("copied")), "done");
    if (harborHostAvailable()) {
      host.postMessage({ type: "copyText", text });
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text).catch(() => {
        });
      }
      return;
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        host.postMessage({ type: "copyText", text });
      });
      return;
    }
    host.postMessage({ type: "copyText", text });
  }
  __name(writeTextToClipboard, "writeTextToClipboard");
  function copyWebviewSelection() {
    if (isEditableClipboardTarget(document.activeElement)) {
      return false;
    }
    const text = selectedPlainText();
    if (!text) {
      return false;
    }
    writeTextToClipboard(text);
    return true;
  }
  __name(copyWebviewSelection, "copyWebviewSelection");
  var editContextMenuEl = null;
  var pendingClipboardTextReqs = /* @__PURE__ */ new Map();
  var clipboardTextReqSeq = 0;
  function ensureEditContextMenu() {
    if (editContextMenuEl) {
      return editContextMenuEl;
    }
    editContextMenuEl = document.createElement("div");
    editContextMenuEl.className = "edit-context-menu model-menu is-fixed";
    editContextMenuEl.setAttribute("role", "menu");
    editContextMenuEl.hidden = true;
    document.body.appendChild(editContextMenuEl);
    return editContextMenuEl;
  }
  __name(ensureEditContextMenu, "ensureEditContextMenu");
  function closeEditContextMenu() {
    if (editContextMenuEl) {
      editContextMenuEl.hidden = true;
    }
  }
  __name(closeEditContextMenu, "closeEditContextMenu");
  function editableSelectionRange(el) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const start = typeof el.selectionStart === "number" ? el.selectionStart : 0;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : start;
      return end > start ? { start, end } : null;
    }
    return null;
  }
  __name(editableSelectionRange, "editableSelectionRange");
  function contextEditTarget(eventTarget) {
    if (isEditableClipboardTarget(eventTarget)) {
      return eventTarget;
    }
    if (isEditableClipboardTarget(document.activeElement)) {
      return document.activeElement;
    }
    return null;
  }
  __name(contextEditTarget, "contextEditTarget");
  function selectedTextFor(target) {
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      const range = editableSelectionRange(target);
      return range ? target.value.slice(range.start, range.end) : "";
    }
    return selectedPlainText();
  }
  __name(selectedTextFor, "selectedTextFor");
  function insertTextAt(el, text) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const start = typeof el.selectionStart === "number" ? el.selectionStart : el.value.length;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : start;
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      const caret = start + text.length;
      el.selectionStart = el.selectionEnd = caret;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    if (el && el.isContentEditable) {
      el.focus();
      return document.execCommand("insertText", false, text);
    }
    return false;
  }
  __name(insertTextAt, "insertTextAt");
  function insertTextAtActive(text) {
    return insertTextAt(document.activeElement, text);
  }
  __name(insertTextAtActive, "insertTextAtActive");
  function deleteEditableSelection(target) {
    if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) {
      return false;
    }
    const range = editableSelectionRange(target);
    if (!range) {
      return false;
    }
    target.value = target.value.slice(0, range.start) + target.value.slice(range.end);
    target.selectionStart = target.selectionEnd = range.start;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  __name(deleteEditableSelection, "deleteEditableSelection");
  function selectAllContextContent(target) {
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      target.focus();
      target.select();
      return;
    }
    if (target && target.isContentEditable) {
      target.focus();
      document.execCommand("selectAll");
      return;
    }
    const root = document.body;
    const selection = window.getSelection();
    if (selection && root) {
      const range = document.createRange();
      range.selectNodeContents(root);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  __name(selectAllContextContent, "selectAllContextContent");
  function requestClipboardTextFromHost() {
    return new Promise((resolve) => {
      const requestId = `clipText${++clipboardTextReqSeq}`;
      pendingClipboardTextReqs.set(requestId, resolve);
      host.postMessage({ type: "requestClipboardText", requestId });
      setTimeout(() => {
        if (pendingClipboardTextReqs.has(requestId)) {
          pendingClipboardTextReqs.delete(requestId);
          resolve("");
        }
      }, 2e3);
    });
  }
  __name(requestClipboardTextFromHost, "requestClipboardTextFromHost");
  function resolveClipboardTextFromHost(msg) {
    const resolve = pendingClipboardTextReqs.get(msg.requestId);
    if (resolve) {
      pendingClipboardTextReqs.delete(msg.requestId);
      resolve(String(msg.text || ""));
    }
  }
  __name(resolveClipboardTextFromHost, "resolveClipboardTextFromHost");
  async function readClipboardTextForMenu() {
    const hostText = harborHostAvailable() ? await requestClipboardTextFromHost() : "";
    if (hostText) {
      return hostText;
    }
    if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          return text;
        }
      } catch {
      }
    }
    return "";
  }
  __name(readClipboardTextForMenu, "readClipboardTextForMenu");
  function runContextMenuCut(target) {
    const text = selectedTextFor(target);
    if (text) {
      writeTextToClipboard(text);
    }
    if (target && target.isContentEditable) {
      document.execCommand("delete");
      return;
    }
    deleteEditableSelection(target);
  }
  __name(runContextMenuCut, "runContextMenuCut");
  function runContextMenuCopy(target) {
    const text = selectedTextFor(target);
    if (!text) {
      return;
    }
    writeTextToClipboard(text);
  }
  __name(runContextMenuCopy, "runContextMenuCopy");
  async function runContextMenuPaste(target) {
    const text = await readClipboardTextForMenu();
    if (text) {
      if (target && isEditableClipboardTarget(target)) {
        target.focus();
        if (insertTextAt(target, text)) {
          return;
        }
      }
      if (promptEl && chatScreen && !chatScreen.hidden) {
        promptEl.focus();
        insertTextAt(promptEl, text);
        return;
      }
      insertTextAtActive(text);
      return;
    }
    if (harborHostAvailable()) {
      requestHostClipboardImage();
    }
  }
  __name(runContextMenuPaste, "runContextMenuPaste");
  function showEditContextMenu(x, y, target) {
    const menu = ensureEditContextMenu();
    menu.innerHTML = "";
    const editable = isEditableClipboardTarget(target);
    const hasSel = Boolean(selectedTextFor(target));
    const items = [];
    if (editable && hasSel) {
      items.push({
        id: "cut",
        label: t("cut"),
        run: /* @__PURE__ */ __name(() => runContextMenuCut(target), "run")
      });
    }
    if (hasSel) {
      items.push({
        id: "copy",
        label: t("copy"),
        run: /* @__PURE__ */ __name(() => runContextMenuCopy(target), "run")
      });
    }
    if (editable || chatScreen && !chatScreen.hidden) {
      items.push({
        id: "paste",
        label: t("paste"),
        run: /* @__PURE__ */ __name(() => runContextMenuPaste(target), "run")
      });
    }
    items.push({
      id: "selectAll",
      label: t("selectAll"),
      run: /* @__PURE__ */ __name(() => selectAllContextContent(target), "run")
    });
    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option edit-context-item";
      btn.setAttribute("role", "menuitem");
      btn.textContent = item.label;
      btn.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeEditContextMenu();
        item.run();
      });
      menu.appendChild(btn);
    }
    menu.hidden = false;
    menu.style.position = "fixed";
    menu.style.left = "0px";
    menu.style.top = "0px";
    menu.style.right = "auto";
    menu.style.bottom = "auto";
    menu.style.zIndex = "10000";
    menu.style.visibility = "hidden";
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;
    const edgePad = 4;
    const maxLeft = Math.max(edgePad, window.innerWidth - menuWidth - edgePad);
    const maxTop = Math.max(edgePad, window.innerHeight - menuHeight - edgePad);
    const left = Math.min(Math.max(edgePad, x), maxLeft);
    const top = Math.min(Math.max(edgePad, y), maxTop);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = "visible";
    menu.hidden = false;
    if (typeof forceHarborUiRepaint === "function") {
      forceHarborUiRepaint();
      setTimeout(forceHarborUiRepaint, 32);
    }
  }
  __name(showEditContextMenu, "showEditContextMenu");
  var settingsBody = document.getElementById("settingsBody");
  var settingsNav = document.getElementById("settingsNav");
  function bindFetchModelsDismiss(el) {
    if (!el) {
      return;
    }
    el.addEventListener("click", () => {
      closeFetchModelsModal();
    });
  }
  __name(bindFetchModelsDismiss, "bindFetchModelsDismiss");
  function bindModelModalDismiss(el) {
    if (!el) {
      return;
    }
    el.addEventListener("click", () => {
      closeModelEditModal();
    });
  }
  __name(bindModelModalDismiss, "bindModelModalDismiss");
  function bindProviderModalDismiss(el) {
    if (!el) {
      return;
    }
    el.addEventListener("click", () => {
      closeProviderEditModal();
    });
  }
  __name(bindProviderModalDismiss, "bindProviderModalDismiss");
  function init19ClipboardBindings() {
    window.addEventListener("dragend", clearComposerDropState);
    window.addEventListener("blur", clearComposerDropState);
    window.addEventListener("dragenter", preventFileDragDefault, true);
    window.addEventListener("dragover", preventFileDragDefault, true);
    window.addEventListener("drop", (event) => {
      event.preventDefault();
      clearComposerDropState();
    });
    document.addEventListener(
      "paste",
      (event) => {
        void handleChatImagePaste(event);
      },
      true
    );
    document.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      closeEditContextMenu();
      showEditContextMenu(event.clientX, event.clientY, contextEditTarget(event.target));
    });
    document.addEventListener(
      "mousedown",
      (event) => {
        if (editContextMenuEl && !editContextMenuEl.hidden && !editContextMenuEl.contains(event.target)) {
          closeEditContextMenu();
        }
      },
      true
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          closeEditContextMenu();
        }
      },
      true
    );
    window.addEventListener("blur", closeEditContextMenu);
    document.addEventListener("keydown", (event) => {
      const isCopy = (event.key === "c" || event.key === "C" || event.code === "KeyC") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      if (!isCopy) {
        return;
      }
      if (isEditableClipboardTarget(document.activeElement)) {
        return;
      }
      const text = selectedPlainText();
      if (!text) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      writeTextToClipboard(text);
    });
    document.addEventListener("keydown", (event) => {
      const isPaste = (event.key === "v" || event.key === "V" || event.code === "KeyV") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      if (!isPaste || !chatScreen || chatScreen.hidden) {
        return;
      }
      const active = document.activeElement;
      const inPrompt = active === promptEl;
      if (inPrompt) {
        if (harborHostAvailable()) {
          setTimeout(requestHostClipboardImage, 0);
        }
        return;
      }
      if (harborHostAvailable()) {
        requestHostClipboardImage();
        return;
      }
      void (async () => {
        const imageFiles = await readClipboardImagesFallback();
        if (imageFiles.length) {
          event.preventDefault();
          await ingestDroppedFiles(imageFiles);
          if (promptEl && typeof promptEl.focus === "function") {
            promptEl.focus();
          }
        }
      })();
    });
    if (newAgentBtn) {
      newAgentBtn.addEventListener("click", () => {
        host.postMessage({ type: "newAgent" });
      });
    }
    if (chatNewAgentBtn) {
      chatNewAgentBtn.addEventListener("click", () => {
        host.postMessage({ type: "newAgent" });
      });
    }
    if (openArchiveBtn) {
      openArchiveBtn.addEventListener("click", () => {
        host.postMessage({ type: "showArchive" });
      });
    }
    if (openSettingsBtn) {
      openSettingsBtn.addEventListener("click", () => {
        host.postMessage({ type: "showSettings" });
      });
    }
    if (backFromArchiveBtn) {
      backFromArchiveBtn.addEventListener("click", () => {
        host.postMessage({ type: "showAgents" });
      });
    }
    if (deleteAllArchiveBtn) {
      deleteAllArchiveBtn.addEventListener("click", () => {
        host.postMessage({ type: "deleteAllArchived" });
      });
    }
    if (settingsSystemPromptToggle && settingsSystemPromptCard) {
      settingsSystemPromptToggle.addEventListener("click", () => {
        const open = !settingsSystemPromptCard.classList.contains("is-open");
        settingsSystemPromptCard.classList.toggle("is-open", open);
        settingsSystemPromptToggle.setAttribute(
          "aria-expanded",
          open ? "true" : "false"
        );
        if (settingsSystemPromptBody) {
          settingsSystemPromptBody.hidden = !open;
        }
        if (open && settingsSystemPrompt) {
          settingsSystemPrompt.focus();
        }
      });
    }
    if (settingsCommitPromptToggle && settingsCommitPromptCard) {
      settingsCommitPromptToggle.addEventListener("click", () => {
        const open = !settingsCommitPromptCard.classList.contains("is-open");
        settingsCommitPromptCard.classList.toggle("is-open", open);
        settingsCommitPromptToggle.setAttribute(
          "aria-expanded",
          open ? "true" : "false"
        );
        if (settingsCommitPromptBody) {
          settingsCommitPromptBody.hidden = !open;
        }
        if (open && settingsCommitPrompt) {
          settingsCommitPrompt.focus();
        }
      });
    }
    if (settingsBody) {
      settingsBody.addEventListener("scroll", hideSettingsModelTip, { passive: true });
      settingsBody.addEventListener("input", (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) {
          return;
        }
        if (target.closest(
          "#settingsSystemPrompt, #settingsCommitPrompt, #settingsFontSize"
        )) {
          if (target.closest("#settingsSystemPrompt")) {
            updateSystemPromptPreview();
          }
          if (target.closest("#settingsCommitPrompt")) {
            updateCommitPromptPreview();
          }
          if (target.closest("#settingsFontSize")) {
            applyUiFontSize(settingsFontSize.value);
          }
          schedulePersistSettings();
        }
      });
      settingsBody.addEventListener("change", (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) {
          return;
        }
        if (target.closest(
          "#settingsRejectUnauthorized, #settingsSoundNotificationsEnabled, #settingsSubagentsEnabled, #settingsSubagentsMaxConcurrent, #settingsSubagentsTimeoutMs, #settingsSubagentsMaxResultChars, #settingsSubagentsMaxDepth, #settingsParallelToolCallsEnabled, #settingsAutoCompactEnabled, #settingsPromptSuggestionsEnabled, #settingsToolsAutoApprove, #settingsApprovalReads, #settingsApprovalWeb, #settingsApprovalEdits, #settingsApprovalCommands, #settingsApprovalMcp, #settingsApprovalSubagents, #settingsApprovalPlan, #settingsCheckpointsEnabled, #settingsSelectionHintsEnabled, #settingsCommitScope, #settingsCommitLanguage, #settingsCommitModelList, #settingsVisionModelList"
        )) {
          if (target.closest("#settingsCommitModelList")) {
            readCommitMessageModelIdsFromDom();
          }
          if (target.closest("#settingsVisionModelList")) {
            readVisionModelIdsFromDom();
          }
          persistSettingsNow();
        }
      });
    }
    if (skillsRefreshBtn) {
      skillsRefreshBtn.addEventListener("click", () => {
        host.postMessage({ type: "skillsRefreshList" });
      });
    }
    if (skillsFoldersList) {
      skillsFoldersList.addEventListener("click", (event) => {
        const openBtn = event.target.closest("[data-skills-open]");
        if (openBtn) {
          const path = openBtn.getAttribute("data-skills-open") || "";
          if (path) {
            host.postMessage({ type: "skillsOpenPath", path });
          }
          return;
        }
        const removeBtn = event.target.closest("[data-skills-remove-dir]");
        if (removeBtn) {
          const path = removeBtn.getAttribute("data-skills-remove-dir") || "";
          if (path) {
            host.postMessage({ type: "skillsRemoveDirectory", path });
          }
        }
      });
      skillsFoldersList.addEventListener("change", (event) => {
        const toggle = event.target.closest("[data-skills-source-toggle]");
        if (!toggle) {
          return;
        }
        const source = toggle.getAttribute("data-skills-source-toggle") || "";
        const path = toggle.getAttribute("data-skills-source-path") || "";
        host.postMessage({
          type: "skillsSetSourceEnabled",
          source,
          path,
          enabled: toggle.checked === true
        });
      });
    }
    if (openMcpServersBtn) {
      openMcpServersBtn.addEventListener("click", () => {
        showScreen("settings");
        showSettingsCategory("mcp");
      });
    }
    if (settingsNav) {
      settingsNav.addEventListener("click", (event) => {
        const btn = event.target.closest(".settings-nav-item");
        if (!btn) {
          return;
        }
        const cat = btn.getAttribute("data-settings-cat");
        if (cat) {
          showSettingsCategory(cat);
        }
      });
    }
    if (backFromMcpBtn) {
      backFromMcpBtn.addEventListener("click", () => {
        closeMcpEditModal();
        showSettingsCategory("models");
      });
    }
    if (mcpSearchInput) {
      mcpSearchInput.addEventListener("input", () => {
        import_panel_state2.panelState.mcpSearchQuery = mcpSearchInput.value || "";
        renderMcpServersList();
      });
    }
    if (mcpAddBtn) {
      mcpAddBtn.addEventListener("click", () => {
        openMcpCustomEditModal("");
      });
    }
    if (mcpPresetPlaywright) {
      mcpPresetPlaywright.addEventListener("click", () => {
        openMcpPreset("playwright");
      });
    }
    if (mcpPresetChromeDevtools) {
      mcpPresetChromeDevtools.addEventListener("click", () => {
        openMcpPreset("chrome-devtools");
      });
    }
    if (mcpPresetGithub) {
      mcpPresetGithub.addEventListener("click", () => {
        openMcpPreset("github");
      });
    }
    if (mcpPresetJira) {
      mcpPresetJira.addEventListener("click", () => {
        openMcpPreset("jira");
      });
    }
    if (mcpPresetConfluence) {
      mcpPresetConfluence.addEventListener("click", () => {
        openMcpPreset("confluence");
      });
    }
    if (mcpServersList) {
      mcpServersList.addEventListener("click", (event) => {
        const editBtn = event.target.closest(".mcp-edit-btn");
        if (editBtn) {
          openMcpEditModal(editBtn.dataset.id || "figma");
          return;
        }
        const deleteBtn = event.target.closest(".mcp-delete-btn");
        if (deleteBtn) {
          const id = deleteBtn.dataset.id || "";
          host.postMessage({ type: "mcpDeleteServer", id });
        }
      });
      mcpServersList.addEventListener("change", (event) => {
        const toggle = event.target.closest(".mcp-enable-toggle");
        if (!toggle) {
          return;
        }
        const id = toggle.dataset.id || "";
        const enabled = Boolean(toggle.checked);
        if (!enabled) {
          if (id === "figma") {
            import_panel_state2.panelState.figmaStatus = { ...import_panel_state2.panelState.figmaStatus, enabled: false };
          }
          host.postMessage({ type: "mcpSetEnabled", id, enabled: false });
          return;
        }
        if (id === "figma") {
          const server = getMcpServers().find((s) => s.id === "figma");
          const hasCreds = Boolean(server && server.hasCredentials) || Boolean(import_panel_state2.panelState.figmaStatus.hasPat);
          if (!hasCreds) {
            toggle.checked = false;
            openMcpEditModal("figma");
            return;
          }
          import_panel_state2.panelState.figmaStatus = { ...import_panel_state2.panelState.figmaStatus, enabled: true };
        }
        host.postMessage({ type: "mcpSetEnabled", id, enabled: true });
      });
    }
    if (mcpEditCloseBtn) {
      mcpEditCloseBtn.addEventListener("click", () => closeMcpEditModal());
    }
    if (mcpEditModal) {
      mcpEditModal.addEventListener("click", (event) => {
        if (event.target?.dataset?.mcpDismiss === "1") {
          closeMcpEditModal();
        }
      });
    }
    if (mcpCustomEditCloseBtn) {
      mcpCustomEditCloseBtn.addEventListener(
        "click",
        () => closeMcpCustomEditModal()
      );
    }
    if (mcpCustomEditCancelBtn) {
      mcpCustomEditCancelBtn.addEventListener(
        "click",
        () => closeMcpCustomEditModal()
      );
    }
    if (mcpCustomEditSaveBtn) {
      mcpCustomEditSaveBtn.addEventListener("click", () => saveMcpCustomServer());
    }
    if (mcpCustomTransport) {
      mcpCustomTransport.addEventListener(
        "change",
        () => syncMcpCustomTransportFields()
      );
    }
    for (const el of [mcpCustomCommand, mcpCustomArgs, mcpCustomEnv]) {
      if (el) {
        el.addEventListener("input", () => syncMcpCustomTransportFields());
      }
    }
    if (mcpCustomJiraAdvancedBtn) {
      mcpCustomJiraAdvancedBtn.addEventListener("click", () => {
        import_panel_state2.panelState.mcpJiraAdvancedOpen = !import_panel_state2.panelState.mcpJiraAdvancedOpen;
        syncMcpCustomTransportFields();
      });
    }
    if (mcpCustomEditModal) {
      mcpCustomEditModal.addEventListener("click", (event) => {
        if (event.target?.dataset?.mcpCustomDismiss === "1") {
          closeMcpCustomEditModal();
        }
      });
    }
    if (settingsFigmaConnectBtn) {
      settingsFigmaConnectBtn.addEventListener("click", () => {
        host.postMessage({ type: "figmaConnect" });
      });
    }
    if (settingsFigmaDisconnectBtn) {
      settingsFigmaDisconnectBtn.addEventListener("click", () => {
        host.postMessage({ type: "figmaDisconnect" });
      });
    }
    if (settingsFigmaPatConnectBtn) {
      settingsFigmaPatConnectBtn.addEventListener("click", () => {
        const token = settingsFigmaPat ? settingsFigmaPat.value.trim() : "";
        host.postMessage({ type: "figmaConnectPat", token });
        if (settingsFigmaPat) {
          settingsFigmaPat.value = "";
        }
      });
    }
    if (settingsFigmaPatHelpBtn) {
      settingsFigmaPatHelpBtn.addEventListener("click", () => {
        host.postMessage({
          type: "openExternal",
          url: "https://www.figma.com/settings"
        });
      });
    }
    if (addModelBtn) {
      addModelBtn.addEventListener("click", () => {
        setModelsHint("");
        openModelEditModal(-1);
      });
    }
    if (addModeBtn) {
      addModeBtn.addEventListener("click", () => {
        openModeEditModal(-1, "settings");
      });
    }
    if (settingsModesList) {
      settingsModesList.addEventListener("click", (event) => {
        const editBtn = event.target.closest(".settings-mode-edit");
        if (editBtn) {
          const index = Number(editBtn.dataset.index);
          if (Number.isInteger(index)) {
            openModeEditModal(index, "settings");
          }
          return;
        }
        const removeBtn = event.target.closest(".settings-mode-remove");
        if (removeBtn) {
          const index = Number(removeBtn.dataset.index);
          if (!Number.isInteger(index) || !settingsModes[index] || settingsModes[index].builtin) {
            return;
          }
          settingsModes.splice(index, 1);
          import_panel_state2.panelState.chatModes = settingsModes.filter((m) => m.enabled !== false);
          syncModeAccentStyles();
          renderSettingsModes();
          renderModeMenu();
          if (!import_panel_state2.panelState.chatModes.some((m) => m.id === import_panel_state2.panelState.agentMode)) {
            setAgentMode(import_panel_state2.panelState.chatModes[0]?.id || "agent", { close: false });
          }
          persistModesNow();
        }
      });
    }
    if (modeEditDoneBtn) {
      modeEditDoneBtn.addEventListener("click", () => commitModeEdit());
    }
    if (modeEditCancelBtn) {
      modeEditCancelBtn.addEventListener("click", () => closeModeEditModal());
    }
    if (modeEditCloseBtn) {
      modeEditCloseBtn.addEventListener("click", () => closeModeEditModal());
    }
    if (modeEditColorRow) {
      modeEditColorRow.addEventListener("click", (event) => {
        const swatch = event.target instanceof Element ? event.target.closest(".mode-color-swatch") : null;
        if (swatch && modeEditColorRow.contains(swatch)) {
          event.preventDefault();
          setModeEditColor(swatch.getAttribute("data-color") || "");
        }
      });
    }
    if (modeEditColor) {
      modeEditColor.addEventListener("input", () => {
        const color = normalizeModeColorUi(modeEditColor.value);
        if (!modeEditColorRow || !color) {
          return;
        }
        modeEditColorRow.dataset.customActive = "1";
        modeEditColorRow.querySelectorAll(".mode-color-swatch").forEach((btn) => btn.classList.remove("is-active"));
      });
    }
    if (modeEditModal) {
      modeEditModal.addEventListener("click", (event) => {
        if (event.target?.dataset?.modeDismiss === "1") {
          closeModeEditModal();
        }
      });
    }
    if (addProviderBtn) {
      addProviderBtn.addEventListener("click", () => {
        setProvidersHint("");
        openProviderEditModal(-1);
      });
    }
    if (modelEditProvider) {
      modelEditProvider.addEventListener("change", () => {
        syncModelNewProviderFields();
        if (modelEditProvider.value === NEW_PROVIDER_VALUE) {
          modelEditNewProviderId?.focus();
        }
        if (modelEditMode === "api" && modelEditIndex === -1) {
          setModelEditMode("api");
        }
      });
    }
    if (modelEditApiFetchBtn) {
      modelEditApiFetchBtn.addEventListener("click", () => {
        const providerId = modelEditProvider?.value?.trim() || "";
        if (!providerId || providerId === NEW_PROVIDER_VALUE) {
          setFetchModelsHint(
            modelEditApiStatus,
            t("fetchModelsNeedProvider"),
            true
          );
          return;
        }
        requestProviderModels(providerId, "editApi");
      });
    }
    if (modelEditApiSelectNewBtn) {
      modelEditApiSelectNewBtn.addEventListener("click", () => {
        selectNewFetchModels();
      });
    }
    if (modelEditApiSearch) {
      modelEditApiSearch.addEventListener("input", () => {
        renderFetchModelsPicker();
      });
    }
    bindFetchModelsDismiss(fetchModelsCloseBtn);
    bindFetchModelsDismiss(fetchModelsCancelBtn);
    if (fetchModelsAddBtn) {
      fetchModelsAddBtn.addEventListener("click", () => {
        if (applyFetchedModels()) {
          closeFetchModelsModal();
        }
      });
    }
    if (fetchModelsSelectNewBtn) {
      fetchModelsSelectNewBtn.addEventListener("click", () => {
        selectNewFetchModels();
      });
    }
    if (fetchModelsSearch) {
      fetchModelsSearch.addEventListener("input", () => {
        renderFetchModelsPicker();
      });
    }
    if (fetchModelsModal) {
      fetchModelsModal.addEventListener("click", (event) => {
        if (event.target?.getAttribute?.("data-fetch-models-dismiss") === "1") {
          closeFetchModelsModal();
        }
      });
      fetchModelsModal.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          closeFetchModelsModal();
        }
      });
    }
    if (settingsProvidersList) {
      settingsProvidersList.addEventListener("click", (event) => {
        const selectRow = event.target.closest(".settings-provider-select");
        if (selectRow) {
          const key = selectRow.dataset.providerKey || "";
          if (key) {
            selectSettingsProvider(key);
          }
        }
        const loginBtn = event.target.closest(".settings-provider-login");
        if (loginBtn) {
          const providerId = String(loginBtn.dataset.providerId || "").trim();
          const index2 = Number(loginBtn.dataset.index);
          const provider = Number.isFinite(index2) ? settingsProviders[index2] : null;
          const id = providerId || String(provider?.id || "").trim();
          host.postMessage(
            id ? { type: "gennadiyLogin", providerId: id } : { type: "gennadiyLogin" }
          );
          return;
        }
        const fetchBtn = event.target.closest(".settings-provider-fetch");
        if (fetchBtn) {
          const index2 = Number(fetchBtn.dataset.index);
          if (Number.isFinite(index2)) {
            openFetchModelsModal(index2);
          }
          return;
        }
        const editBtn = event.target.closest(".settings-provider-edit");
        if (editBtn) {
          const index2 = Number(editBtn.dataset.index);
          if (Number.isFinite(index2)) {
            openProviderEditModal(index2);
          }
          return;
        }
        const removeBtn = event.target.closest(".settings-provider-remove");
        if (!removeBtn) {
          return;
        }
        const index = Number(removeBtn.dataset.index);
        if (Number.isFinite(index) && index >= 0 && index < settingsProviders.length) {
          const removedId = settingsProviders[index].id;
          settingsProviders.splice(index, 1);
          const fallback = primaryProviderId();
          for (const model of import_panel_state2.panelState.settingsModels) {
            if (model.providerId === removedId) {
              model.providerId = fallback;
            }
          }
          if (import_panel_state2.panelState.selectedSettingsProviderKey === String(removedId || "").trim()) {
            import_panel_state2.panelState.selectedSettingsProviderKey = "";
          }
          renderSettingsProviders();
          renderSettingsModels();
          fillModelProviderSelect(modelEditProvider?.value || fallback);
          schedulePersistSettings(0);
        }
      });
      settingsProvidersList.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") {
          return;
        }
        const selectRow = event.target.closest(".settings-provider-select");
        if (!selectRow) {
          return;
        }
        event.preventDefault();
        const key = selectRow.dataset.providerKey || "";
        if (key) {
          selectSettingsProvider(key);
        }
      });
    }
    if (importModelsJsonBtn) {
      importModelsJsonBtn.addEventListener("click", () => {
        if (importModelsFromJson()) {
          schedulePersistSettings(0);
        }
      });
    }
    if (exportModelsJsonBtn) {
      exportModelsJsonBtn.addEventListener("click", () => {
        exportModelsToJson();
      });
    }
    if (modelEditTabs) {
      modelEditTabs.addEventListener("click", (event) => {
        const tab = event.target.closest("[data-model-mode]");
        if (!tab) {
          return;
        }
        setModelEditMode(tab.getAttribute("data-model-mode"));
        if (modelEditMode === "json") {
          settingsModelsJson?.focus();
        } else if (modelEditMode === "api") {
          modelEditApiFetchBtn?.focus();
        } else {
          modelEditId?.focus();
        }
      });
    }
    if (settingsModelsList) {
      settingsModelsList.addEventListener("pointerover", (event) => {
        const btn = event.target.closest(".settings-model-info-btn");
        if (!btn || !settingsModelsList.contains(btn)) {
          return;
        }
        const related = event.relatedTarget;
        if (related instanceof Node && btn.contains(related)) {
          return;
        }
        const index = Number(btn.dataset.index);
        if (!Number.isFinite(index) || !import_panel_state2.panelState.settingsModels[index]) {
          return;
        }
        showSettingsModelTip(btn, import_panel_state2.panelState.settingsModels[index], index);
      });
      settingsModelsList.addEventListener("pointerout", (event) => {
        const btn = event.target.closest(".settings-model-info-btn");
        if (!btn || !settingsModelsList.contains(btn)) {
          return;
        }
        const related = event.relatedTarget;
        if (related instanceof Node && btn.contains(related)) {
          return;
        }
        scheduleHideSettingsModelTip();
      });
      settingsModelsList.addEventListener("focusin", (event) => {
        const btn = event.target.closest(".settings-model-info-btn");
        if (!btn || !settingsModelsList.contains(btn)) {
          return;
        }
        const index = Number(btn.dataset.index);
        if (!Number.isFinite(index) || !import_panel_state2.panelState.settingsModels[index]) {
          return;
        }
        showSettingsModelTip(btn, import_panel_state2.panelState.settingsModels[index], index);
      });
      settingsModelsList.addEventListener("focusout", (event) => {
        const btn = event.target.closest(".settings-model-info-btn");
        if (!btn || !settingsModelsList.contains(btn)) {
          return;
        }
        scheduleHideSettingsModelTip();
      });
      settingsModelsList.addEventListener("scroll", hideSettingsModelTip, true);
      settingsModelsList.addEventListener("click", (event) => {
        const favBtn = event.target.closest(".settings-model-fav");
        if (favBtn) {
          const index2 = Number(favBtn.dataset.index);
          if (Number.isFinite(index2) && import_panel_state2.panelState.settingsModels[index2]) {
            import_panel_state2.panelState.settingsModels[index2].favorite = import_panel_state2.panelState.settingsModels[index2].favorite !== true;
            renderSettingsModels();
            schedulePersistSettings(0);
          }
          return;
        }
        const pluginParamsBtn = event.target.closest(".settings-plugin-params");
        if (pluginParamsBtn) {
          hideSettingsModelTip();
          const index2 = Number(pluginParamsBtn.dataset.index);
          if (Number.isFinite(index2) && import_panel_state2.panelState.settingsModels[index2]) {
            openPluginModelParamsPublic(
              pluginParamsBtn,
              import_panel_state2.panelState.settingsModels[index2],
              index2
            );
          }
          return;
        }
        const editBtn = event.target.closest(".settings-model-edit");
        if (editBtn) {
          hideSettingsModelTip();
          const index2 = Number(editBtn.dataset.index);
          if (Number.isFinite(index2)) {
            openModelEditModal(index2);
          }
          return;
        }
        const removeBtn = event.target.closest(".settings-model-remove");
        if (!removeBtn) {
          return;
        }
        const index = Number(removeBtn.dataset.index);
        if (Number.isFinite(index) && index >= 0 && index < import_panel_state2.panelState.settingsModels.length) {
          import_panel_state2.panelState.settingsModels.splice(index, 1);
          renderSettingsModels();
          schedulePersistSettings(0);
        }
      });
      settingsModelsList.addEventListener("change", (event) => {
        const toggle = event.target.closest(".settings-model-toggle");
        if (!toggle) {
          return;
        }
        const index = Number(toggle.dataset.index);
        if (Number.isFinite(index) && import_panel_state2.panelState.settingsModels[index]) {
          import_panel_state2.panelState.settingsModels[index].enabled = Boolean(toggle.checked);
          renderSettingsModels();
          schedulePersistSettings(0);
        }
      });
    }
    document.addEventListener(
      "keydown",
      (event) => {
        if (!(event.target instanceof HTMLElement)) {
          return;
        }
        if (!event.target.closest(".settings-model-params")) {
          return;
        }
        if (event.key === "Escape") {
          closePluginModelParamsPopoverPublic();
        } else if (event.key === "Enter") {
          event.preventDefault();
          commitPluginModelParamsPublic();
        }
      },
      true
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        if (!(event.target instanceof HTMLElement)) {
          return;
        }
        if (event.target.closest(".settings-model-params")) {
          return;
        }
        commitPluginModelParamsPublic({ render: false });
      },
      true
    );
    window.addEventListener("resize", hideSettingsModelTip);
    bindModelModalDismiss(modelEditCloseBtn);
    bindModelModalDismiss(modelEditCancelBtn);
    if (modelEditDoneBtn) {
      modelEditDoneBtn.addEventListener("click", () => {
        applyModelEditModal();
      });
    }
    if (modelEditModal) {
      modelEditModal.addEventListener("click", (event) => {
        if (event.target.closest("[data-modal-dismiss]")) {
          closeModelEditModal();
        }
      });
      modelEditModal.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          closeModelEditModal();
          return;
        }
        if (event.key === "Enter" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.isComposing) {
          const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
          if (tag === "TEXTAREA" || tag === "BUTTON" || tag === "SELECT") {
            return;
          }
          event.preventDefault();
          applyModelEditModal();
        }
      });
    }
    bindProviderModalDismiss(providerEditCloseBtn);
    bindProviderModalDismiss(providerEditCancelBtn);
    if (providerEditDoneBtn) {
      providerEditDoneBtn.addEventListener("click", () => {
        applyProviderEditModal();
      });
    }
    if (providerEditModal) {
      providerEditModal.addEventListener("click", (event) => {
        if (event.target.closest("[data-provider-dismiss]")) {
          closeProviderEditModal();
        }
      });
      providerEditModal.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          closeProviderEditModal();
          return;
        }
        if (event.key === "Enter" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.isComposing) {
          const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
          if (tag === "TEXTAREA" || tag === "BUTTON") {
            return;
          }
          event.preventDefault();
          applyProviderEditModal();
        }
      });
    }
    if (settingsLanguage) {
      settingsLanguage.addEventListener("change", () => {
        import_panel_state2.panelState.settingsLanguageValue = settingsLanguage.value || "auto";
        applyUiLanguage(effectiveUiLangFromSetting(import_panel_state2.panelState.settingsLanguageValue));
        schedulePersistSettings(0);
        if (harborHostAvailable()) {
          showCopyToast(t("saved"));
        } else {
          showCopyToast(
            UI_LANG === "ru" ? "\u041F\u0435\u0440\u0435\u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043E\u043A\u043D\u0430\u2026" : "Reloading window\u2026"
          );
        }
      });
    }
    if (toggleAgentsRailBtn) {
      toggleAgentsRailBtn.addEventListener("click", () => {
        setAgentsRailOpen(!import_panel_state2.panelState.agentsRailOpen);
      });
    }
    if (agentsRailBackdrop) {
      agentsRailBackdrop.addEventListener("click", () => {
        setAgentsRailOpen(false);
      });
    }
    if (workspaceShell && typeof ResizeObserver === "function") {
      const shellRo = new ResizeObserver(() => {
        updateWorkspaceNarrow();
        updateComposerCompact();
      });
      shellRo.observe(workspaceShell);
    }
    updateWorkspaceNarrow();
    updateComposerCompact();
    applyAgentsRailVisibility();
    if (chatBranchesEl) {
      const onBranchClosePointer = /* @__PURE__ */ __name((event) => {
        if (event.button != null && event.button !== 0) {
          return;
        }
        const closeBtn = event.target.closest(".chat-branch-close");
        if (!closeBtn || !chatBranchesEl.contains(closeBtn)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const chatId = closeBtn.getAttribute("data-chat-id") || "";
        if (!chatId) {
          return;
        }
        clearMessageQueue(chatId);
        host.postMessage({ type: "deleteBranch", chatId });
      }, "onBranchClosePointer");
      const onBranchSwitchPointer = /* @__PURE__ */ __name((event) => {
        if (!harborHostAvailable()) {
          return;
        }
        if (event.button != null && event.button !== 0) {
          return;
        }
        if (event.target.closest(".chat-branch-close")) {
          return;
        }
        const pill = event.target.closest(".chat-branch-pill");
        if (!pill || !chatBranchesEl.contains(pill)) {
          return;
        }
        const chatId = pill.getAttribute("data-chat-id") || "";
        if (!chatId || chatId === import_panel_state2.panelState.activeChatId) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        host.postMessage({ type: "switchBranch", chatId });
        if (typeof forceHarborUiRepaint === "function") {
          forceHarborUiRepaint();
        }
      }, "onBranchSwitchPointer");
      const onBranchClick = /* @__PURE__ */ __name((event) => {
        if (event.target.closest(".chat-branch-close")) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (Date.now() - harborAgentNavAt < 400) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const pill = event.target.closest(".chat-branch-pill");
        if (!pill || !chatBranchesEl.contains(pill)) {
          return;
        }
        event.preventDefault();
        const chatId = pill.getAttribute("data-chat-id") || "";
        if (!chatId || chatId === import_panel_state2.panelState.activeChatId) {
          return;
        }
        host.postMessage({ type: "switchBranch", chatId });
      }, "onBranchClick");
      chatBranchesEl.addEventListener("pointerdown", onBranchClosePointer, true);
      chatBranchesEl.addEventListener("pointerdown", onBranchSwitchPointer, true);
      chatBranchesEl.addEventListener("click", onBranchClick);
    }
    if (openChatSearchBtn) {
      openChatSearchBtn.addEventListener("click", () => {
        openChatSearch({ fromAgents: false });
      });
    }
    if (closeChatSearchBtn) {
      closeChatSearchBtn.addEventListener("click", () => {
        closeChatSearch();
      });
    }
    if (chatSearchInput) {
      chatSearchInput.addEventListener("input", () => {
        scheduleChatSearch();
      });
      chatSearchInput.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeChatSearch();
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          if (chatSearchMatchEls.length) {
            focusChatSearchMatch(chatSearchMatchIndex + 1, true);
          } else {
            setChatSearchActiveIndex(chatSearchActiveIndex + 1);
          }
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          if (chatSearchMatchEls.length) {
            focusChatSearchMatch(chatSearchMatchIndex - 1, true);
          } else {
            setChatSearchActiveIndex(chatSearchActiveIndex - 1);
          }
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          if (chatSearchMatchEls.length) {
            focusChatSearchMatch(
              chatSearchMatchIndex >= 0 ? chatSearchMatchIndex : 0,
              true
            );
            return;
          }
          if (chatSearchActiveIndex >= 0 && chatSearchHits[chatSearchActiveIndex]) {
            openSearchHit(chatSearchHits[chatSearchActiveIndex]);
          }
        }
      });
    }
    if (chatSearchPanel) {
      chatSearchPanel.addEventListener("click", (event) => {
        const hit = event.target.closest(".chat-search-hit");
        if (!hit) {
          return;
        }
        const index = Number(hit.dataset.index);
        if (!Number.isInteger(index) || !chatSearchHits[index]) {
          return;
        }
        openSearchHit(chatSearchHits[index]);
      });
    }
    if (chatSearchResults) {
      chatSearchResults.addEventListener("click", (event) => {
        const hit = event.target.closest(".chat-search-hit");
        if (!hit) {
          return;
        }
        const index = Number(hit.dataset.index);
        if (!Number.isInteger(index) || !chatSearchHits[index]) {
          return;
        }
        openSearchHit(chatSearchHits[index]);
      });
    }
    document.addEventListener("mousedown", (event) => {
      if (!chatSearchOpen) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (chatSearchPanel && chatSearchPanel.contains(target)) {
        return;
      }
      if (chatSearchResults && chatSearchResults.contains(target)) {
        return;
      }
      if (openChatSearchBtn && openChatSearchBtn.contains(target)) {
        return;
      }
      closeChatSearch();
    });
    window.addEventListener("keydown", (event) => {
      if (chatSearchOpen && event.key === "Escape") {
        event.preventDefault();
        closeChatSearch();
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") {
        return;
      }
      if (settingsScreen && !settingsScreen.hidden && !chatSearchOpen) {
        return;
      }
      if (archiveScreen && !archiveScreen.hidden && !chatSearchOpen) {
        return;
      }
      event.preventDefault();
      if (chatSearchOpen) {
        if (chatSearchInput) {
          chatSearchInput.focus();
          chatSearchInput.select();
        }
        return;
      }
      const fromAgents = Boolean(agentsScreen && !agentsScreen.hidden);
      openChatSearch({ fromAgents });
    });
    if (archiveListEl) {
      const onArchivePointer = /* @__PURE__ */ __name((event) => {
        if (!harborHostAvailable()) {
          return;
        }
        if (event.button != null && event.button !== 0) {
          return;
        }
        const deleteBtn = event.target.closest(".row-delete");
        if (deleteBtn && archiveListEl.contains(deleteBtn)) {
          event.preventDefault();
          event.stopPropagation();
          harborAgentNavAt = Date.now();
          if (deleteBtn.dataset.deleteAgent) {
            host.postMessage({
              type: "deleteAgent",
              agentId: deleteBtn.dataset.deleteAgent
            });
          }
          return;
        }
        const restoreBtn = event.target.closest(".row-restore");
        if (restoreBtn && archiveListEl.contains(restoreBtn)) {
          event.preventDefault();
          event.stopPropagation();
          harborAgentNavAt = Date.now();
          if (restoreBtn.dataset.restoreAgent) {
            host.postMessage({
              type: "restoreAgent",
              agentId: restoreBtn.dataset.restoreAgent
            });
          }
        }
      }, "onArchivePointer");
      archiveListEl.addEventListener("pointerdown", onArchivePointer, true);
      archiveListEl.addEventListener("click", (event) => {
        if (Date.now() - harborAgentNavAt < 400) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const deleteBtn = event.target.closest(".row-delete");
        if (deleteBtn) {
          event.preventDefault();
          event.stopPropagation();
          if (deleteBtn.dataset.deleteAgent) {
            host.postMessage({
              type: "deleteAgent",
              agentId: deleteBtn.dataset.deleteAgent
            });
          }
          return;
        }
        const restoreBtn = event.target.closest(".row-restore");
        if (!restoreBtn) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (restoreBtn.dataset.restoreAgent) {
          host.postMessage({
            type: "restoreAgent",
            agentId: restoreBtn.dataset.restoreAgent
          });
        }
      });
    }
    if (agentsListEl) {
      const onAgentsPointer = /* @__PURE__ */ __name((event) => {
        if (!harborHostAvailable()) {
          return;
        }
        if (event.button != null && event.button !== 0) {
          return;
        }
        if (event.target.closest(".agent-name-input")) {
          return;
        }
        const moreBtnJb = event.target.closest(".agent-more");
        if (moreBtnJb && agentsListEl.contains(moreBtnJb)) {
          event.preventDefault();
          event.stopPropagation();
          harborAgentNavAt = Date.now();
          openAgentMenu(moreBtnJb.dataset.agentMenu, moreBtnJb);
          return;
        }
        const deleteBtn = event.target.closest(".row-delete");
        if (deleteBtn && agentsListEl.contains(deleteBtn)) {
          event.preventDefault();
          event.stopPropagation();
          harborAgentNavAt = Date.now();
          if (deleteBtn.dataset.deleteAgent) {
            host.postMessage({
              type: "deleteAgent",
              agentId: deleteBtn.dataset.deleteAgent
            });
          }
          return;
        }
        const archiveBtn = event.target.closest(".row-archive");
        if (archiveBtn && agentsListEl.contains(archiveBtn)) {
          event.preventDefault();
          event.stopPropagation();
          harborAgentNavAt = Date.now();
          if (archiveBtn.dataset.archiveAgent) {
            host.postMessage({
              type: "archiveAgent",
              agentId: archiveBtn.dataset.archiveAgent
            });
          }
          return;
        }
        const agentRow = event.target.closest(".agent-row");
        if (!agentRow || !agentsListEl.contains(agentRow)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        harborAgentNavAt = Date.now();
        if (workspaceNarrow) {
          setAgentsRailOpen(false);
        }
        host.postMessage({
          type: "openAgent",
          agentId: agentRow.dataset.agent || agentRow.getAttribute("data-agent")
        });
        if (typeof forceHarborUiRepaint === "function") {
          forceHarborUiRepaint();
          setTimeout(forceHarborUiRepaint, 32);
        }
      }, "onAgentsPointer");
      agentsListEl.addEventListener("pointerdown", onAgentsPointer, true);
      agentsListEl.addEventListener("click", (event) => {
        if (Date.now() - harborAgentNavAt < 400) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const moreBtn = event.target.closest(".agent-more");
        if (moreBtn) {
          event.preventDefault();
          event.stopPropagation();
          openAgentMenu(moreBtn.dataset.agentMenu, moreBtn);
          return;
        }
        if (event.target.closest(".agent-name-input")) {
          return;
        }
        const deleteBtn = event.target.closest(".row-delete");
        if (deleteBtn) {
          event.preventDefault();
          event.stopPropagation();
          if (deleteBtn.dataset.deleteAgent) {
            host.postMessage({
              type: "deleteAgent",
              agentId: deleteBtn.dataset.deleteAgent
            });
          }
          return;
        }
        const archiveBtn = event.target.closest(".row-archive");
        if (archiveBtn) {
          event.preventDefault();
          event.stopPropagation();
          if (archiveBtn.dataset.archiveAgent) {
            host.postMessage({
              type: "archiveAgent",
              agentId: archiveBtn.dataset.archiveAgent
            });
          }
          return;
        }
        const agentRow = event.target.closest(".agent-row");
        if (agentRow) {
          event.preventDefault();
          if (workspaceNarrow) {
            setAgentsRailOpen(false);
          }
          host.postMessage({
            type: "openAgent",
            agentId: agentRow.dataset.agent
          });
        }
      });
      agentsListEl.addEventListener("keydown", (event) => {
        if (onAgentsListKeyNav(event)) {
          return;
        }
        if (event.key !== "Enter" && event.key !== " ") {
          return;
        }
        const agentRow = event.target.closest(".agent-row");
        if (!agentRow || !agentsListEl.contains(agentRow)) {
          return;
        }
        if (event.target.closest(".agent-name-input")) {
          return;
        }
        event.preventDefault();
        if (workspaceNarrow) {
          setAgentsRailOpen(false);
        }
        host.postMessage({
          type: "openAgent",
          agentId: agentRow.dataset.agent
        });
      });
    }
    if (chatAgentNameEl) {
      chatAgentNameEl.title = t("rename");
      chatAgentNameEl.setAttribute("role", "button");
      chatAgentNameEl.tabIndex = 0;
      chatAgentNameEl.addEventListener("click", () => {
        if (!activeAgentId || renamingAgentId) {
          return;
        }
        startAgentRename(activeAgentId, chatAgentNameEl);
      });
      chatAgentNameEl.addEventListener("keydown", (event) => {
        if (renamingAgentId) {
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (activeAgentId) {
            startAgentRename(activeAgentId, chatAgentNameEl);
          }
        }
      });
    }
    messagesEl.addEventListener(
      "pointerdown",
      (event) => {
        trySubmitEditedUserMessageFromPointer(event);
      },
      true
    );
    messagesEl.addEventListener("click", (event) => {
      const previewBtn = event.target.closest(".msg-attach-image[data-preview-src]");
      if (previewBtn && messagesEl.contains(previewBtn)) {
        event.preventDefault();
        event.stopPropagation();
        openImgLightbox(previewBtn.getAttribute("data-preview-src") || "");
        return;
      }
      const codeTool = event.target.closest("[data-code-action]");
      if (codeTool && messagesEl.contains(codeTool)) {
        event.preventDefault();
        event.stopPropagation();
        handleCodeBlockAction(codeTool);
        return;
      }
      const codeToggle = event.target.closest(".md-pre-toggle");
      if (codeToggle && messagesEl.contains(codeToggle) && !event.target.closest("a.md-file")) {
        event.preventDefault();
        event.stopPropagation();
        toggleCodeBlock(codeToggle);
        return;
      }
      const toolToggle = event.target.closest(".tool-group-toggle");
      if (toolToggle && messagesEl.contains(toolToggle)) {
        event.preventDefault();
        event.stopPropagation();
        const group = toolToggle.closest(".tool-group");
        if (!group || !toolGroupHasContent(group)) {
          return;
        }
        const collapsed = group.classList.toggle("is-collapsed");
        toolToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
        updateToolGroupSummary(group);
        return;
      }
      const reasoningToggle = event.target.closest(".reasoning-group-toggle");
      if (reasoningToggle && messagesEl.contains(reasoningToggle)) {
        event.preventDefault();
        event.stopPropagation();
        const group = reasoningToggle.closest(".reasoning-group");
        if (!group) {
          return;
        }
        const collapsed = group.classList.toggle("is-collapsed");
        reasoningToggle.setAttribute(
          "aria-expanded",
          collapsed ? "false" : "true"
        );
        updateReasoningGroupSummary(group);
        return;
      }
      const thinkingHead = event.target.closest(".agent-step-thinking .agent-step-head");
      const thinkingToggle = event.target.closest(".agent-step-thinking-toggle") || (thinkingHead ? thinkingHead.querySelector(".agent-step-thinking-toggle:not([hidden])") : null);
      if (thinkingToggle && messagesEl.contains(thinkingToggle)) {
        event.preventDefault();
        event.stopPropagation();
        const step = thinkingToggle.closest(".agent-step");
        if (!step) {
          return;
        }
        const collapsed = step.classList.toggle("is-thinking-collapsed");
        step.dataset.thinkingOpen = collapsed ? "0" : "1";
        thinkingToggle.setAttribute(
          "aria-expanded",
          collapsed ? "false" : "true"
        );
        const label = thinkingToggle.querySelector(
          ".agent-step-thinking-toggle-label"
        );
        if (label) {
          label.textContent = collapsed ? t("showThinking") : t("hideThinking");
          thinkingToggle.title = label.textContent;
        }
        return;
      }
      const planToggleBtn = event.target.closest("[data-plan-action='toggle']");
      if (planToggleBtn && messagesEl.contains(planToggleBtn)) {
        event.preventDefault();
        event.stopPropagation();
        const card = planToggleBtn.closest(".proposed-plan-card");
        if (card) {
          const collapsed = !card.classList.contains("is-collapsed");
          planCardUserCollapsed.set(planCardKey(card.dataset.planRaw || ""), collapsed);
          setProposedPlanCollapsed(card, collapsed);
        }
        return;
      }
      const planFoldBtn = event.target.closest("[data-plan-action='fold']");
      if (planFoldBtn && messagesEl.contains(planFoldBtn)) {
        event.preventDefault();
        event.stopPropagation();
        const sec = planFoldBtn.closest(".proposed-plan-sec");
        if (sec) {
          sec.classList.toggle("is-folded");
        }
        return;
      }
      const planCardActionBtn = event.target.closest(
        "[data-plan-action='build'], [data-plan-action='continue'], [data-plan-action='copy'], [data-plan-action='complete'], [data-plan-action='edit']"
      );
      if (planCardActionBtn && messagesEl.contains(planCardActionBtn)) {
        event.preventDefault();
        event.stopPropagation();
        const card = planCardActionBtn.closest(".proposed-plan-card");
        const action = planCardActionBtn.getAttribute("data-plan-action");
        if (!card || planCardActionBtn.disabled) {
          return;
        }
        if (action === "copy") {
          copyPlanFromCard(card);
        } else if (action === "continue") {
          sendPlanContinue();
        } else if (action === "complete") {
          sendPlanComplete(card);
        } else if (action === "edit") {
          const raw = stripPlanImplementWrapper(card.dataset.planRaw || "");
          if (raw) {
            const key = planCardKey(raw);
            const keepExisting = key === import_panel_state2.panelState.lastOpenedPlanKey;
            import_panel_state2.panelState.lastOpenedPlanKey = key;
            host.postMessage({
              type: "openPlanMarkdown",
              text: raw,
              reveal: "editor",
              keepExisting
            });
          }
        } else if (action === "build") {
          sendImplementPlan(card.dataset.planRaw || "");
        }
        return;
      }
      const planOpenTabBtn = event.target.closest("[data-plan-action='open-tab']");
      if (planOpenTabBtn && messagesEl.contains(planOpenTabBtn)) {
        event.preventDefault();
        event.stopPropagation();
        const card = planOpenTabBtn.closest(".proposed-plan-card");
        if (card) {
          openProposedPlanInTab(card);
        }
        return;
      }
      const editModeTrigger = event.target.closest(".msg-edit-mode-trigger");
      if (editModeTrigger && messagesEl.contains(editModeTrigger)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - harborEditPickerOpenedAt < 450) {
          return;
        }
        toggleEditModeMenu();
        return;
      }
      const editModelTrigger = event.target.closest(".msg-edit-model-trigger");
      if (editModelTrigger && messagesEl.contains(editModelTrigger)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - harborEditPickerOpenedAt < 450) {
          return;
        }
        toggleEditModelMenu();
        return;
      }
      const editPlusTrigger = event.target.closest(".msg-edit-plus-btn");
      if (editPlusTrigger && messagesEl.contains(editPlusTrigger)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - harborEditPickerOpenedAt < 450) {
          return;
        }
        toggleEditPlusMenu();
        return;
      }
      const editReasonTrigger = event.target.closest(".msg-edit-reason-trigger");
      if (editReasonTrigger && messagesEl.contains(editReasonTrigger)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - harborEditPickerOpenedAt < 450) {
          return;
        }
        toggleEditReasonMenu();
        return;
      }
      const editAttachRemove = event.target.closest(
        ".msg-edit-attach-preview .attach-chip-remove"
      );
      if (editAttachRemove && messagesEl.contains(editAttachRemove)) {
        event.preventDefault();
        event.stopPropagation();
        removeEditingAttachment(editAttachRemove.getAttribute("data-id"));
        return;
      }
      const saveEditTarget = eventTargetElement(event);
      const saveEditBtn = saveEditTarget ? saveEditTarget.closest(".msg-edit-save") : null;
      if (saveEditBtn && messagesEl.contains(saveEditBtn)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - import_panel_state2.panelState.harborEditSaveAt < 450) {
          return;
        }
        submitEditedUserMessage();
        return;
      }
      const copyBtn = event.target.closest(".msg-copy");
      if (copyBtn && messagesEl.contains(copyBtn)) {
        event.preventDefault();
        event.stopPropagation();
        copyAssistantFromButton(copyBtn);
        return;
      }
      const regenBtn = event.target.closest(".msg-regenerate");
      if (regenBtn && messagesEl.contains(regenBtn)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - import_panel_state2.panelState.harborEditSaveAt < 450) {
          return;
        }
        if (!canRegenerate) {
          return;
        }
        pinChatToBottom();
        setBusy(true, { restartRun: true });
        host.postMessage({
          type: "regenerate",
          agentMode: import_panel_state2.panelState.agentMode,
          reasoningEffort: selectedReasoningEffort || void 0
        });
        return;
      }
      const branchBtn = event.target.closest(".msg-branch");
      if (branchBtn && messagesEl.contains(branchBtn)) {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() - import_panel_state2.panelState.harborEditSaveAt < 450) {
          return;
        }
        const index = Number(branchBtn.dataset.index);
        if (!Number.isInteger(index) || index < 0) {
          return;
        }
        host.postMessage({ type: "branchFromMessage", messageIndex: index });
        return;
      }
      const mentionBtn = event.target.closest(".msg-mention");
      if (mentionBtn && messagesEl.contains(mentionBtn)) {
        event.preventDefault();
        event.stopPropagation();
        const path = mentionBtn.getAttribute("data-path");
        if (path) {
          host.postMessage({ type: "openFile", path });
        }
        return;
      }
      const userMsg = event.target.closest(".msg.user");
      if (userMsg && messagesEl.contains(userMsg) && !userMsg.classList.contains("is-editing") && // Opened plan under the «Build plan» chip: links / reading, not edit.
      !event.target.closest(".plan-implement-plan")) {
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && userMsg.contains(selection.anchorNode)) {
          return;
        }
        event.preventDefault();
        if (import_panel_state2.panelState.busy) {
          showCopyToast(
            UI_LANG === "ru" ? "\u0414\u043E\u0436\u0434\u0438\u0442\u0435\u0441\u044C \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0445\u043E\u0434\u0430 \u0438\u043B\u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u0435 \u0435\u0433\u043E." : "Wait for the current turn to finish, or stop it."
          );
          return;
        }
        const editIndex = Number(userMsg.dataset.index);
        if (Number.isInteger(editIndex) && editIndex >= 0) {
          startEditingUserMessage(editIndex);
        }
        return;
      }
      const file = event.target.closest("a.md-file");
      if (file) {
        event.preventDefault();
        event.stopPropagation();
        const path = file.getAttribute("data-path");
        const line = Number(file.getAttribute("data-line")) || 0;
        if (path) {
          host.postMessage(
            line > 0 ? { type: "openFile", path, line } : { type: "openFile", path }
          );
        }
        return;
      }
      const link = event.target.closest("a.md-link");
      if (!link) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const href = link.getAttribute("data-href") || link.getAttribute("href");
      if (href) {
        host.postMessage({ type: "openExternal", url: href });
      }
    });
    messagesEl.addEventListener("input", (event) => {
      const input = event.target.closest(".msg-edit-input");
      if (!(input instanceof HTMLTextAreaElement)) {
        return;
      }
      import_panel_state2.panelState.editingUserText = input.value;
      onMentionInput(input);
    });
    messagesEl.addEventListener("keydown", (event) => {
      const codeToggle = event.target.closest(".md-pre-toggle");
      if (codeToggle && event.target === codeToggle && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        toggleCodeBlock(codeToggle);
        return;
      }
      const input = event.target.closest(".msg-edit-input");
      if (!(input instanceof HTMLTextAreaElement)) {
        return;
      }
      if (onMentionKeydown(event, input)) {
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        submitEditedUserMessage();
        return;
      }
      if (event.key === "Escape" && editModeMenuOpen) {
        event.preventDefault();
        closeEditModeMenu();
        return;
      }
      if (event.key === "Escape" && editModelMenuOpen) {
        event.preventDefault();
        closeEditModelMenu();
      }
    });
    promptEl.addEventListener("input", () => {
      autoResizePrompt();
      persistDraftPrompt();
      updateSendButton();
      if (!onSlashInput(promptEl)) {
        onMentionInput(promptEl);
      }
    });
    promptEl.addEventListener("keydown", (event) => {
      if (onSlashKeydown(event, promptEl)) {
        return;
      }
      if (onMentionKeydown(event, promptEl)) {
        return;
      }
      if (event.key === " " && tryCommitComposerMention(promptEl)) {
        event.preventDefault();
        return;
      }
      if (event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && acceptPromptSuggestion()) {
        event.preventDefault();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendPrompt();
      }
    });
    messagesEl.addEventListener(
      "scroll",
      () => {
        if (editModelMenuOpen) {
          closeEditModelMenu();
        }
        if (!restoringChatScroll) {
          import_panel_state2.panelState.stickToBottom = isNearBottom();
        }
        if (!restoringChatScroll && chatScreen && !chatScreen.hidden && import_panel_state2.panelState.activeChatId) {
          syncChatScroll(import_panel_state2.panelState.activeChatId);
        }
      },
      { passive: true }
    );
    if (typeof ResizeObserver !== "undefined") {
      const keepPinnedOnResize = /* @__PURE__ */ __name(() => {
        if (import_panel_state2.panelState.stickToBottom && !restoringChatScroll) {
          scrollToBottom();
        }
        try {
          relpinAllTodoTops();
        } catch (_) {
        }
      }, "keepPinnedOnResize");
      const resizePin = new ResizeObserver(keepPinnedOnResize);
      resizePin.observe(messagesEl);
      if (composerWrapEl) {
        resizePin.observe(composerWrapEl);
      }
    }
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(() => {
        if (import_panel_state2.panelState.stickToBottom && !restoringChatScroll) {
          scrollToBottom();
        }
      }).observe(messagesEl, { childList: true, subtree: true });
    }
    if (mentionMenuEl) {
      mentionMenuEl.addEventListener("mousedown", (event) => {
        event.preventDefault();
        const slashOption = event.target.closest("[data-slash-index]");
        if (slashOption) {
          const index2 = Number(slashOption.getAttribute("data-slash-index"));
          if (Number.isInteger(index2)) {
            applySlashSelection(index2);
          }
          return;
        }
        const option = event.target.closest(".mention-option");
        if (!option) {
          return;
        }
        const index = Number(option.getAttribute("data-index"));
        if (Number.isInteger(index)) {
          applyMentionSelection(index);
        }
      });
    }
    window.addEventListener("focus", () => {
      requestLivePlanStatus();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        requestLivePlanStatus();
      }
    });
  }
  __name(init19ClipboardBindings, "init19ClipboardBindings");

  // media/src/panel/21-feed-ux.js
  var import_panel_state3 = __toESM(require_panel_state());
  var import_feed_time = __toESM(require_feed_time());
  var import_markdown_prep2 = __toESM(require_markdown_prep());
  var import_plan_summary = __toESM(require_plan_summary());
  var FEED_TICK_STEP = 8;
  var FEED_MAP_MIN_HEIGHT = 80;
  var feedMapRetryTimer = 0;
  var FEED_JUMP_DISTANCE_PX = 240;
  var feedOverlayEl = null;
  var feedStickyEl = null;
  var feedMapEl = null;
  var feedTipEl = null;
  var feedJumpEl = null;
  var feedUpdateRaf = 0;
  var feedSeenHeight = 0;
  var feedHasNew = false;
  var feedJumpShown = false;
  function feedLocale() {
    return UI_LANG === "ru" ? "ru-RU" : "en-US";
  }
  __name(feedLocale, "feedLocale");
  function feedClock(ts) {
    try {
      return new Date(ts).toLocaleTimeString(feedLocale(), {
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return "";
    }
  }
  __name(feedClock, "feedClock");
  function feedShortDate(ts) {
    try {
      return new Date(ts).toLocaleDateString(feedLocale(), {
        day: "numeric",
        month: "short"
      });
    } catch {
      return "";
    }
  }
  __name(feedShortDate, "feedShortDate");
  function feedSeparatorLabel(ts) {
    const kind = (0, import_feed_time.feedDayKind)(ts);
    const day = kind === "today" ? t("agentsGroupToday") : kind === "yesterday" ? t("agentsGroupYesterday") : feedShortDate(ts);
    return `${day}, ${feedClock(ts)}`;
  }
  __name(feedSeparatorLabel, "feedSeparatorLabel");
  function feedPrevTs(index) {
    for (let i = index - 1; i >= 0; i -= 1) {
      const ts = Number(import_panel_state3.panelState.uiMessagesCache[i]?.ts) || 0;
      if (ts > 0) {
        return ts;
      }
    }
    return 0;
  }
  __name(feedPrevTs, "feedPrevTs");
  function maybeInsertTimeSeparator(turnEl, index, live) {
    if (!turnEl || typeof index !== "number") {
      return;
    }
    const item = import_panel_state3.panelState.uiMessagesCache[index];
    if (!item) {
      return;
    }
    let ts = Number(item.ts) || 0;
    if (!ts && live) {
      ts = Date.now();
      item.ts = ts;
    }
    if (!ts) {
      return;
    }
    const prev = feedPrevTs(index);
    let prevTurn = turnEl.previousElementSibling;
    while (prevTurn && !prevTurn.classList.contains("chat-turn")) {
      prevTurn = prevTurn.previousElementSibling;
    }
    const isFirstTurn = !prevTurn;
    if (!(0, import_feed_time.shouldInsertTimeSeparator)(ts, prev, isFirstTurn)) {
      return;
    }
    const prevEl = turnEl.previousElementSibling;
    if (prevEl && prevEl.classList.contains("feed-time-sep")) {
      return;
    }
    const sep = document.createElement("div");
    sep.className = "feed-time-sep";
    sep.setAttribute("role", "separator");
    const label = document.createElement("span");
    label.textContent = feedSeparatorLabel(ts);
    sep.appendChild(label);
    turnEl.before(sep);
  }
  __name(maybeInsertTimeSeparator, "maybeInsertTimeSeparator");
  function feedUserSummary(msg) {
    const raw = String(msg?.dataset.raw || msg?.textContent || "");
    if (looksLikePlanImplementDisplay(raw)) {
      const goal = (0, import_plan_summary.summarizePlanMarkdown)(stripPlanImplementWrapper(raw)).goal;
      const label = t("proposedPlanImplementBubble");
      return goal ? `${label} \xB7 ${goal}` : label;
    }
    return raw.replace(/\[\[harbor:[a-z_]+\]\]\s*/gi, "").replace(/\s+/g, " ").trim();
  }
  __name(feedUserSummary, "feedUserSummary");
  function maybeCollapseLongUserMessage(el, text) {
    if (!el) {
      return;
    }
    const raw = String(text || "");
    const isPlan = el.classList.contains("is-plan-implement");
    if (isPlan && !el.querySelector(".plan-implement-plan")) {
      return;
    }
    const lines = isPlan ? stripPlanImplementWrapper(raw).split("\n").length : raw.split("\n").length;
    if (!(0, import_feed_time.shouldCollapseLongUser)({ isPlan, lines, charCount: raw.length })) {
      return;
    }
    if (el.querySelector(":scope > .msg-expand")) {
      return;
    }
    el.classList.add("is-long", "is-long-collapsed");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "msg-expand";
    btn.dataset.lines = String(lines);
    btn.setAttribute("aria-expanded", "false");
    if (isPlan) {
      btn.dataset.plan = "1";
    }
    btn.textContent = isPlan ? t("feedShowPlan", lines) : t("feedShowAll", lines);
    el.appendChild(btn);
  }
  __name(maybeCollapseLongUserMessage, "maybeCollapseLongUserMessage");
  function toggleLongUserMessage(btn) {
    const el = btn?.closest(".msg.user");
    if (!el) {
      return;
    }
    const collapsed = el.classList.toggle("is-long-collapsed");
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    const showKey = btn.dataset.plan === "1" ? "feedShowPlan" : "feedShowAll";
    btn.textContent = collapsed ? t(showKey, Number(btn.dataset.lines) || 0) : t("feedCollapse");
    if (collapsed) {
      const r = el.getBoundingClientRect();
      const m = messagesEl.getBoundingClientRect();
      if (r.top < m.top) {
        messagesEl.scrollTop += r.top - m.top - 8;
      }
    }
    scheduleFeedUpdate();
  }
  __name(toggleLongUserMessage, "toggleLongUserMessage");
  function paintAssistantMeta(index) {
    if (typeof index !== "number" || !messagesEl) {
      return;
    }
    const el = messagesEl.querySelector(
      `.msg.assistant[data-index="${index}"]`
    );
    const wrap = el ? el.closest(".msg-wrap-assistant") : null;
    wrap?.querySelector(":scope > .msg-actions > .msg-meta")?.remove();
  }
  __name(paintAssistantMeta, "paintAssistantMeta");
  function paintLatestAssistantMeta() {
    for (let i = import_panel_state3.panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
      if (import_panel_state3.panelState.uiMessagesCache[i]?.role === "assistant") {
        paintAssistantMeta(i);
        return;
      }
    }
  }
  __name(paintLatestAssistantMeta, "paintLatestAssistantMeta");
  function feedUserWraps() {
    if (!messagesEl) {
      return [];
    }
    return [...messagesEl.querySelectorAll(".chat-turn > .msg-wrap-user")];
  }
  __name(feedUserWraps, "feedUserWraps");
  function feedCurrentTurnIndex(wraps, top) {
    let current = -1;
    for (let i = 0; i < wraps.length; i += 1) {
      if (wraps[i].getBoundingClientRect().top <= top + 12) {
        current = i;
      } else {
        break;
      }
    }
    return current;
  }
  __name(feedCurrentTurnIndex, "feedCurrentTurnIndex");
  function scrollFeedToTurn(wrap) {
    if (!wrap || !messagesEl) {
      return;
    }
    const top = messagesEl.getBoundingClientRect().top;
    const offset = wrap.getBoundingClientRect().top - top - 8;
    messagesEl.scrollTop += offset;
    import_panel_state3.panelState.stickToBottom = isNearBottom();
    scheduleFeedUpdate();
  }
  __name(scrollFeedToTurn, "scrollFeedToTurn");
  function ensureFeedChrome() {
    if (!messagesEl) {
      return false;
    }
    if (!feedOverlayEl || !feedOverlayEl.isConnected) {
      feedOverlayEl = document.createElement("div");
      feedOverlayEl.className = "feed-overlay";
      feedStickyEl = document.createElement("button");
      feedStickyEl.type = "button";
      feedStickyEl.className = "feed-sticky-question";
      feedStickyEl.hidden = true;
      feedStickyEl.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span><span class="feed-sticky-text"></span><span class="feed-sticky-count"></span>`;
      feedStickyEl.addEventListener("click", () => {
        const wraps = feedUserWraps();
        const idx = Number(feedStickyEl.dataset.turn);
        if (Number.isInteger(idx) && wraps[idx]) {
          scrollFeedToTurn(wraps[idx]);
        }
      });
      feedOverlayEl.appendChild(feedStickyEl);
      feedMapEl = document.createElement("div");
      feedMapEl.className = "feed-turn-map";
      feedMapEl.hidden = true;
      feedMapEl.addEventListener("click", (event) => {
        const tick = (
          /** @type {HTMLElement | null} */
          event.target.closest("[data-turn]")
        );
        if (!tick) {
          return;
        }
        const wraps = feedUserWraps();
        const wrap = wraps[Number(tick.getAttribute("data-turn"))];
        if (wrap) {
          scrollFeedToTurn(wrap);
        }
      });
      feedOverlayEl.appendChild(feedMapEl);
      feedTipEl = document.createElement("div");
      feedTipEl.className = "feed-turn-tip";
      feedTipEl.hidden = true;
      feedTipEl.setAttribute("role", "tooltip");
      feedTipEl.innerHTML = `<span class="feed-turn-tip-num"></span><span class="feed-turn-tip-text"></span>`;
      feedOverlayEl.appendChild(feedTipEl);
      const showTip = /* @__PURE__ */ __name((event) => {
        const tick = event.target.closest?.(".feed-turn-tick");
        if (!tick || !feedMapEl.contains(tick)) {
          return;
        }
        const expected = Math.max(
          0,
          (Math.round(messagesEl.getBoundingClientRect().height) || messagesEl.clientHeight) - 16
        );
        if (Math.abs(parseFloat(feedMapEl.style.height || "0") - expected) > 2) {
          scheduleFeedUpdate();
          return;
        }
        feedTipEl.querySelector(".feed-turn-tip-num").textContent = `${Number(tick.getAttribute("data-turn")) + 1}`;
        feedTipEl.querySelector(".feed-turn-tip-text").textContent = tick.dataset.tip || "";
        feedTipEl.style.top = `${feedMapEl.offsetTop + tick.offsetTop + tick.offsetHeight / 2}px`;
        feedTipEl.hidden = false;
      }, "showTip");
      const hideTip = /* @__PURE__ */ __name(() => {
        feedTipEl.hidden = true;
      }, "hideTip");
      feedMapEl.addEventListener("mouseover", showTip);
      feedMapEl.addEventListener("focusin", showTip);
      feedMapEl.addEventListener("mouseout", (event) => {
        const next = (
          /** @type {HTMLElement | null} */
          event.relatedTarget
        );
        if (!next || !next.closest?.(".feed-turn-tick")) {
          hideTip();
        }
      });
      feedMapEl.addEventListener("focusout", hideTip);
      feedMapEl.addEventListener("click", hideTip);
      messagesEl.before(feedOverlayEl);
    }
    if ((!feedJumpEl || !feedJumpEl.isConnected) && composerWrapEl) {
      feedJumpEl = document.createElement("button");
      feedJumpEl.type = "button";
      feedJumpEl.className = "feed-jump";
      feedJumpEl.hidden = true;
      feedJumpEl.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span><span class="feed-jump-label"></span><span class="feed-jump-dot" aria-hidden="true"></span>`;
      feedJumpEl.addEventListener("click", () => {
        feedHasNew = false;
        pinChatToBottom();
        scheduleFeedUpdate();
      });
      composerWrapEl.appendChild(feedJumpEl);
    }
    return true;
  }
  __name(ensureFeedChrome, "ensureFeedChrome");
  function updateFeed() {
    feedUpdateRaf = 0;
    if (!ensureFeedChrome() || !chatScreen || chatScreen.hidden) {
      return;
    }
    const mRect = messagesEl.getBoundingClientRect();
    const top = mRect.top;
    const distance = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
    const showJump = distance > FEED_JUMP_DISTANCE_PX;
    if (showJump && !feedJumpShown) {
      feedSeenHeight = messagesEl.scrollHeight;
      feedHasNew = false;
    } else if (showJump && messagesEl.scrollHeight > feedSeenHeight + 8) {
      feedHasNew = true;
    }
    if (!showJump) {
      feedHasNew = false;
    }
    feedJumpShown = showJump;
    if (feedJumpEl) {
      feedJumpEl.hidden = !showJump;
      feedJumpEl.classList.toggle("has-new", feedHasNew);
      const label = feedHasNew ? t("feedJumpNew") : t("feedJumpLatest");
      feedJumpEl.querySelector(".feed-jump-label").textContent = feedHasNew ? label : "";
      feedJumpEl.title = t("feedJumpLatest");
      feedJumpEl.setAttribute("aria-label", t("feedJumpLatest"));
    }
    const wraps = feedUserWraps();
    const current = feedCurrentTurnIndex(wraps, top);
    let showSticky = false;
    if (current >= 0) {
      const wrap = wraps[current];
      const turn = wrap.parentElement;
      const wrapBottom = wrap.getBoundingClientRect().bottom;
      const turnBottom = turn ? turn.getBoundingClientRect().bottom : 0;
      if (wrapBottom < top + 2 && turnBottom > top + 56) {
        const msg = wrap.querySelector(".msg.user");
        const raw = feedUserSummary(msg);
        if (raw) {
          showSticky = true;
          feedStickyEl.dataset.turn = String(current);
          feedStickyEl.querySelector(".feed-sticky-text").textContent = raw;
          feedStickyEl.querySelector(".feed-sticky-count").textContent = wraps.length > 1 ? `${current + 1} / ${wraps.length}` : "";
          feedStickyEl.title = t("feedStickyTitle");
        }
      }
    }
    if (feedStickyEl) {
      feedStickyEl.hidden = !showSticky;
    }
    const scrollable = messagesEl.scrollHeight > messagesEl.clientHeight * 1.3;
    const mapHeight = Math.round(mRect.height) || messagesEl.clientHeight;
    const tooLow = mapHeight < FEED_MAP_MIN_HEIGHT;
    if (tooLow && wraps.length >= 3 && scrollable) {
      clearTimeout(feedMapRetryTimer);
      feedMapRetryTimer = setTimeout(scheduleFeedUpdate, 300);
    }
    const showMap = wraps.length >= 3 && scrollable && !tooLow;
    if (feedMapEl) {
      feedMapEl.hidden = !showMap;
      if (showMap) {
        const h = mapHeight;
        feedMapEl.style.height = `${Math.max(0, h - 16)}px`;
        feedMapEl.setAttribute("aria-label", t("feedTurnMap"));
        const track = Math.max(1, h - 16);
        const step = Math.max(
          4,
          Math.min(FEED_TICK_STEP, track * 0.7 / Math.max(1, wraps.length))
        );
        const stackHeight = step * (wraps.length - 1) + 3;
        const stackTop = Math.max(0, (track - stackHeight) / 2);
        let html = "";
        const tickTops = [];
        wraps.forEach((wrap, i) => {
          const y = Math.min(track - 3, stackTop + i * step);
          tickTops.push(Math.round(y));
          const raw = feedUserSummary(wrap.querySelector(".msg.user")).slice(
            0,
            80
          );
          html += `<button type="button" class="feed-turn-tick${i === Math.max(0, current) ? " is-current" : ""}" data-turn="${i}" data-tip="${(0, import_markdown_prep2.escapeHtml)(raw)}" aria-label="${(0, import_markdown_prep2.escapeHtml)(`${i + 1}. ${raw}`)}"></button>`;
        });
        feedMapEl.innerHTML = html;
        feedMapEl.querySelectorAll(".feed-turn-tick").forEach((tick, i) => {
          tick.style.top = `${tickTops[i] || 0}px`;
        });
      }
    }
    const assistants = messagesEl.querySelectorAll(".msg-wrap-assistant");
    assistants.forEach((el, i) => {
      el.classList.toggle("is-latest", i === assistants.length - 1);
    });
  }
  __name(updateFeed, "updateFeed");
  function scheduleFeedUpdate() {
    if (feedUpdateRaf) {
      return;
    }
    feedUpdateRaf = requestAnimationFrame(updateFeed);
  }
  __name(scheduleFeedUpdate, "scheduleFeedUpdate");
  function onFeedTurnKey(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
      return;
    }
    if (!chatScreen || chatScreen.hidden || !messagesEl) {
      return;
    }
    const target = event.target;
    if ((target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) && target.value) {
      return;
    }
    const wraps = feedUserWraps();
    if (!wraps.length) {
      return;
    }
    event.preventDefault();
    const top = messagesEl.getBoundingClientRect().top;
    const current = feedCurrentTurnIndex(wraps, top);
    if (event.key === "ArrowUp") {
      const midTurn = current >= 0 && wraps[current].getBoundingClientRect().top < top - 4;
      const next2 = midTurn ? current : current - 1;
      scrollFeedToTurn(wraps[Math.max(0, next2)]);
      return;
    }
    const next = current + 1;
    if (next >= wraps.length) {
      pinChatToBottom();
      scheduleFeedUpdate();
      return;
    }
    scrollFeedToTurn(wraps[next]);
  }
  __name(onFeedTurnKey, "onFeedTurnKey");
  function init21FeedUx() {
    if (messagesEl) {
      messagesEl.addEventListener("scroll", scheduleFeedUpdate, {
        passive: true
      });
      if (typeof MutationObserver !== "undefined") {
        new MutationObserver(scheduleFeedUpdate).observe(messagesEl, {
          childList: true,
          subtree: true,
          characterData: true
        });
      }
      if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(scheduleFeedUpdate).observe(messagesEl);
      }
      messagesEl.addEventListener(
        "click",
        (event) => {
          const expand = (
            /** @type {HTMLElement | null} */
            event.target.closest?.(".msg-expand")
          );
          if (expand && messagesEl.contains(expand)) {
            event.preventDefault();
            event.stopPropagation();
            toggleLongUserMessage(expand);
          }
        },
        true
      );
    }
    document.addEventListener("keydown", onFeedTurnKey);
    window.addEventListener("resize", scheduleFeedUpdate);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        scheduleFeedUpdate();
      }
    });
  }
  __name(init21FeedUx, "init21FeedUx");

  // media/src/panel/22-context-popover.js
  var import_markdown_prep3 = __toESM(require_markdown_prep());
  var CONTEXT_CATEGORY_LABEL_KEYS = {
    messages: "contextCatMessages",
    systemTools: "contextCatSystemTools",
    mcpTools: "contextCatMcpTools",
    systemPrompt: "contextCatSystemPrompt",
    skills: "contextCatSkills",
    memoryFiles: "contextCatMemoryFiles",
    mcpInstructions: "contextCatMcpInstructions",
    autocompactBuffer: "contextCatAutocompactBuffer",
    freeSpace: "contextCatFreeSpace"
  };
  var CONTEXT_USED_CATEGORIES = [
    "messages",
    "systemTools",
    "mcpTools",
    "systemPrompt",
    "skills",
    "memoryFiles",
    "mcpInstructions"
  ];
  var contextBreakdownData = null;
  var contextPopoverEl = null;
  var contextPopoverCollapsed = false;
  var contextPopoverExpanded = { mcpTools: false, memoryFiles: false };
  function setContextBreakdown(breakdown) {
    contextBreakdownData = breakdown && typeof breakdown === "object" && Array.isArray(breakdown.categories) ? breakdown : null;
    if (isContextPopoverOpen()) {
      renderContextPopover();
    }
  }
  __name(setContextBreakdown, "setContextBreakdown");
  function isContextPopoverOpen() {
    return Boolean(contextPopoverEl && !contextPopoverEl.hidden);
  }
  __name(isContextPopoverOpen, "isContextPopoverOpen");
  function formatContextPercent(tokens, max, digits) {
    const value = Math.max(0, Number(tokens) || 0) / Math.max(1, Number(max) || 1) * 100;
    return value.toLocaleString(UI_LANG === "ru" ? "ru-RU" : "en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }
  __name(formatContextPercent, "formatContextPercent");
  function formatContextTokens(n) {
    const value = Math.max(0, Math.round(Number(n) || 0));
    if (value >= 1e6) {
      return `${(value / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    }
    if (value >= 1e3) {
      return `${(value / 1e3).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(value);
  }
  __name(formatContextTokens, "formatContextTokens");
  function contextMcpToolLabel(name) {
    const match = /^mcp__(.+?)__(.+)$/.exec(String(name || ""));
    return match ? `${match[1]} \xB7 ${match[2]}` : String(name || "");
  }
  __name(contextMcpToolLabel, "contextMcpToolLabel");
  function contextRowHtml(id, label, tokens, max, opts) {
    const options = opts || {};
    const cls = ["context-pop-row"];
    if (options.muted) {
      cls.push("is-muted");
    }
    const pct = options.noPct ? "\u2014" : `${formatContextPercent(tokens, max, 1)} %`;
    const title = options.title ? ` title="${(0, import_markdown_prep3.escapeHtml)(options.title)}"` : "";
    return `<div class="${cls.join(" ")}"${title}><span class="context-pop-swatch ctx-c-${(0, import_markdown_prep3.escapeHtml)(id)}" aria-hidden="true"></span><span class="context-pop-name">${(0, import_markdown_prep3.escapeHtml)(label)}</span><span class="context-pop-tokens">${(0, import_markdown_prep3.escapeHtml)(formatContextTokens(tokens))}</span><span class="context-pop-pct">${(0, import_markdown_prep3.escapeHtml)(pct)}</span></div>`;
  }
  __name(contextRowHtml, "contextRowHtml");
  function contextListHtml(key, label, items) {
    const open = contextPopoverExpanded[key] === true;
    const rows = open ? `<div class="context-pop-list-body">` + items.map(
      (item) => `<div class="context-pop-list-item${item.deferred ? " is-muted" : ""}"${item.deferred ? ` title="${(0, import_markdown_prep3.escapeHtml)(t("contextDeferredHint"))}"` : ""}><span class="context-pop-list-name">${(0, import_markdown_prep3.escapeHtml)(
        key === "mcpTools" ? contextMcpToolLabel(item.name) : item.name
      )}</span><span class="context-pop-tokens">${(0, import_markdown_prep3.escapeHtml)(formatContextTokens(item.tokens))}</span></div>`
    ).join("") + `</div>` : "";
    return `<div class="context-pop-list"><button type="button" class="context-pop-list-toggle" data-ctx-list="${key}" aria-expanded="${open}"${items.length ? "" : " disabled"}><span class="material-symbols-outlined" aria-hidden="true">${open ? "expand_more" : "chevron_right"}</span><span class="context-pop-name">${(0, import_markdown_prep3.escapeHtml)(label)}</span><span class="context-pop-count">${items.length}</span></button>` + rows + `</div>`;
  }
  __name(contextListHtml, "contextListHtml");
  function contextUsageStatsHtml() {
    const rows = [];
    if (lastPromptTokens > 0) {
      const cached = Math.min(lastCacheReadTokens, lastPromptTokens);
      rows.push([
        t("contextStatLastRequest"),
        t(
          "contextStatCached",
          formatContextTokens(lastPromptTokens),
          formatContextTokens(cached),
          Math.round(cached / lastPromptTokens * 100)
        )
      ]);
    }
    if (totalInputTokens > 0 || totalOutputTokens > 0) {
      const parts = [
        `${t("contextStatIn")} ${formatContextTokens(totalInputTokens)}`,
        `${t("contextStatOut")} ${formatContextTokens(totalOutputTokens)}`
      ];
      if (totalCacheReadTokens > 0 || totalCacheWriteTokens > 0) {
        parts.push(
          `${t("contextStatCacheRead")} ${formatContextTokens(totalCacheReadTokens)}`,
          `${t("contextStatCacheWrite")} ${formatContextTokens(totalCacheWriteTokens)}`
        );
      }
      rows.push([t("contextStatChatTotal"), parts.join(" \xB7 ")]);
    }
    if (!rows.length) {
      return "";
    }
    return `<div class="context-pop-stats">` + rows.map(
      ([label, value]) => `<div class="context-pop-stat"><span>${(0, import_markdown_prep3.escapeHtml)(label)}</span><span class="context-pop-tokens">${(0, import_markdown_prep3.escapeHtml)(value)}</span></div>`
    ).join("") + `</div>`;
  }
  __name(contextUsageStatsHtml, "contextUsageStatsHtml");
  function renderContextPopover() {
    if (!contextPopoverEl) {
      return;
    }
    const data = contextBreakdownData;
    const windowTokens = data ? data.contextWindow : contextMax;
    const used = data ? data.used : contextUsed;
    const byId = {};
    for (const c of data ? data.categories : []) {
      byId[c.id] = Math.max(0, Number(c.tokens) || 0);
    }
    const trigger = data ? contextCompactTrigger(data, byId) : 0;
    const max = trigger > 0 ? trigger : windowTokens;
    const head = `<button type="button" class="context-pop-head" data-ctx-collapse aria-expanded="${!contextPopoverCollapsed}"><span class="context-pop-title">${(0, import_markdown_prep3.escapeHtml)(t("contextPopTitle"))}</span><span class="material-symbols-outlined" aria-hidden="true">${contextPopoverCollapsed ? "expand_more" : "expand_less"}</span></button>`;
    const usedPct = formatContextPercent(used, max, 0);
    const summary = `<div class="context-pop-summary"><span>${(0, import_markdown_prep3.escapeHtml)(
      trigger > 0 ? t("contextPopUsedBeforeCompact", usedPct) : t("contextPopUsed", usedPct)
    )}</span><span class="context-pop-total">${(0, import_markdown_prep3.escapeHtml)(
      `${formatContextTokens(used)} / ${formatContextTokens(max)}`
    )}</span></div>` + (trigger > 0 ? `<div class="context-pop-budget">${(0, import_markdown_prep3.escapeHtml)(
      t("contextPopBudget", formatContextTokens(trigger), formatContextTokens(windowTokens))
    )}</div>` : "");
    const barIds = data ? CONTEXT_USED_CATEGORIES : ["messages"];
    const barTokens = data ? byId : { messages: used };
    const bar = `<div class="context-pop-bar" aria-hidden="true">` + barIds.filter((id) => (barTokens[id] || 0) > 0).map((id) => {
      const width = Math.min(100, (barTokens[id] || 0) / Math.max(1, max) * 100);
      return `<span class="context-pop-seg ctx-c-${id}" data-ctx-width="${Math.max(0.6, width).toFixed(2)}"></span>`;
    }).join("") + `</div>`;
    if (contextPopoverCollapsed) {
      setContextPopoverHtml(head + summary + bar);
      return;
    }
    if (!data) {
      setContextPopoverHtml(
        head + summary + bar + contextUsageStatsHtml() + `<div class="context-pop-note">${(0, import_markdown_prep3.escapeHtml)(t("contextPopEmpty"))}</div>`
      );
      return;
    }
    const rows = data.categories.filter((c) => c.id !== "autocompactBuffer" || c.tokens > 0).map(
      (c) => contextRowHtml(
        c.id,
        t(CONTEXT_CATEGORY_LABEL_KEYS[c.id] || c.id),
        c.tokens,
        max,
        c.id === "autocompactBuffer" ? { noPct: true, title: t("contextBufferHint") } : void 0
      )
    ).join("");
    const deferred = data.deferred || {};
    const deferredRows = (deferred.mcpTools > 0 ? contextRowHtml("deferred", t("contextCatMcpToolsDeferred"), deferred.mcpTools, max, {
      muted: true,
      noPct: true,
      title: t("contextDeferredHint")
    }) : "") + (deferred.systemTools > 0 ? contextRowHtml(
      "deferred",
      t("contextCatSystemToolsDeferred"),
      deferred.systemTools,
      max,
      { muted: true, noPct: true, title: t("contextDeferredHint") }
    ) : "");
    const lists = contextListHtml("mcpTools", t("contextListMcpTools"), data.mcpTools || []) + contextListHtml("memoryFiles", t("contextListMemoryFiles"), data.memoryFiles || []);
    setContextPopoverHtml(
      head + summary + bar + `<div class="context-pop-rows">${rows}</div>` + (deferredRows ? `<div class="context-pop-rows context-pop-deferred">${deferredRows}</div>` : "") + `<div class="context-pop-lists">${lists}</div>` + contextUsageStatsHtml() + `<div class="context-pop-note">${(0, import_markdown_prep3.escapeHtml)(
        data.calibrated ? t("contextPopCalibrated") : t("contextPopEstimated")
      )}</div>`
    );
  }
  __name(renderContextPopover, "renderContextPopover");
  function setContextPopoverHtml(html) {
    contextPopoverEl.innerHTML = html;
    for (const seg of contextPopoverEl.querySelectorAll("[data-ctx-width]")) {
      seg.style.width = `${seg.getAttribute("data-ctx-width")}%`;
    }
  }
  __name(setContextPopoverHtml, "setContextPopoverHtml");
  function contextCompactTrigger(data, byId) {
    const trigger = Number(data.compactTriggerTokens) || 0;
    if (trigger > 0) {
      return trigger;
    }
    const buffer = byId.autocompactBuffer || 0;
    return buffer > 0 ? Math.max(1, data.contextWindow - buffer) : 0;
  }
  __name(contextCompactTrigger, "contextCompactTrigger");
  function ensureContextPopover() {
    if (contextPopoverEl || !contextRingEl || !contextRingEl.parentElement) {
      return contextPopoverEl;
    }
    contextPopoverEl = document.createElement("div");
    contextPopoverEl.className = "context-popover";
    contextPopoverEl.id = "contextPopover";
    contextPopoverEl.setAttribute("role", "dialog");
    contextPopoverEl.hidden = true;
    contextPopoverEl.addEventListener("click", (event) => {
      event.stopPropagation();
      const target = event.target instanceof Element ? event.target : null;
      if (!target) {
        return;
      }
      if (target.closest("[data-ctx-collapse]")) {
        contextPopoverCollapsed = !contextPopoverCollapsed;
        renderContextPopover();
        return;
      }
      const toggle = target.closest("[data-ctx-list]");
      if (toggle) {
        const key = toggle.getAttribute("data-ctx-list");
        contextPopoverExpanded[key] = !contextPopoverExpanded[key];
        renderContextPopover();
      }
    });
    contextRingEl.parentElement.appendChild(contextPopoverEl);
    return contextPopoverEl;
  }
  __name(ensureContextPopover, "ensureContextPopover");
  var contextPopoverPinned = false;
  var contextHoverOpenTimer = 0;
  var contextHoverCloseTimer = 0;
  var CONTEXT_HOVER_OPEN_MS = 150;
  var CONTEXT_HOVER_CLOSE_MS = 250;
  function clearContextHoverTimers() {
    clearTimeout(contextHoverOpenTimer);
    clearTimeout(contextHoverCloseTimer);
    contextHoverOpenTimer = 0;
    contextHoverCloseTimer = 0;
  }
  __name(clearContextHoverTimers, "clearContextHoverTimers");
  function setContextPopoverOpen(open, pinned) {
    const el = ensureContextPopover();
    if (!el) {
      return;
    }
    clearContextHoverTimers();
    contextPopoverPinned = open && pinned === true;
    el.hidden = !open;
    contextRingEl.classList.toggle("is-open", open);
    contextRingEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      renderContextPopover();
    }
  }
  __name(setContextPopoverOpen, "setContextPopoverOpen");
  function onContextHoverEnter(event) {
    if (event.pointerType && event.pointerType !== "mouse") {
      return;
    }
    clearTimeout(contextHoverCloseTimer);
    contextHoverCloseTimer = 0;
    if (isContextPopoverOpen() || contextHoverOpenTimer) {
      return;
    }
    contextHoverOpenTimer = setTimeout(() => {
      contextHoverOpenTimer = 0;
      setContextPopoverOpen(true, false);
    }, CONTEXT_HOVER_OPEN_MS);
  }
  __name(onContextHoverEnter, "onContextHoverEnter");
  function onContextHoverLeave(event) {
    if (event.pointerType && event.pointerType !== "mouse") {
      return;
    }
    clearTimeout(contextHoverOpenTimer);
    contextHoverOpenTimer = 0;
    if (!isContextPopoverOpen() || contextPopoverPinned) {
      return;
    }
    clearTimeout(contextHoverCloseTimer);
    contextHoverCloseTimer = setTimeout(() => {
      contextHoverCloseTimer = 0;
      if (!contextPopoverPinned) {
        setContextPopoverOpen(false);
      }
    }, CONTEXT_HOVER_CLOSE_MS);
  }
  __name(onContextHoverLeave, "onContextHoverLeave");
  function init22ContextPopover() {
    if (contextRingEl) {
      contextRingEl.setAttribute("aria-haspopup", "dialog");
      contextRingEl.setAttribute("aria-expanded", "false");
      contextRingEl.addEventListener("click", (event) => {
        event.stopPropagation();
        if (isContextPopoverOpen() && contextPopoverPinned) {
          setContextPopoverOpen(false);
        } else {
          setContextPopoverOpen(true, true);
        }
      });
      contextRingEl.addEventListener("pointerenter", onContextHoverEnter);
      contextRingEl.addEventListener("pointerleave", onContextHoverLeave);
      const popover = ensureContextPopover();
      if (popover) {
        popover.addEventListener("pointerenter", onContextHoverEnter);
        popover.addEventListener("pointerleave", onContextHoverLeave);
      }
    }
    document.addEventListener("click", (event) => {
      if (!isContextPopoverOpen()) {
        return;
      }
      const target = event.target instanceof Node ? event.target : null;
      if (target && contextPopoverEl.contains(target)) {
        return;
      }
      setContextPopoverOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && isContextPopoverOpen()) {
        setContextPopoverOpen(false);
        contextRingEl?.focus();
      }
    });
  }
  __name(init22ContextPopover, "init22ContextPopover");

  // media/src/panel/20-message-router.js
  var import_panel_state4 = __toESM(require_panel_state());
  var userSlashCommands = [];
  var agentsData = [];
  var archiveAgentsData = [];
  var activeAgentId = "";
  var pluginsCache = { plugins: [], stateFile: "" };
  var agentsArchivedCount = 0;
  var settingsShownAt = 0;
  var STREAM_RENDER_MIN_INTERVAL_MS = 100;
  var streamingLastRenderAt = 0;
  function settingsSwitchSuppressed() {
    if (typeof harborHostAvailable !== "function" || !harborHostAvailable() || !settingsScreen || settingsScreen.hidden) {
      return false;
    }
    return Date.now() - settingsShownAt < 4e3;
  }
  __name(settingsSwitchSuppressed, "settingsSwitchSuppressed");
  function init20MessageRouter() {
    let initStateApplied = false;
    window.addEventListener("message", (event) => {
      const msg = event.data;
      switch (msg.type) {
        case "init":
          if (msg.chatId) {
            import_panel_state4.panelState.activeChatId = msg.chatId;
          }
          fillModels(msg.models, msg.selectedModel, true);
          if (msg.fontSize != null) {
            applyUiFontSize(msg.fontSize);
          }
          if (msg.modes) {
            applyModes(msg.modes);
          }
          applySelectedMode(msg.selectedMode, { notify: false });
          applySelectedTddMode(msg.selectedTddMode, { notify: false });
          applySelectedReasoningEffort(msg.selectedReasoningEffort, {
            notify: false
          });
          import_panel_state4.panelState.editingUserIndex = null;
          import_panel_state4.panelState.editingUserText = "";
          import_panel_state4.panelState.editingModelId = "";
          import_panel_state4.panelState.editingModeId = "";
          import_panel_state4.panelState.editingReasoningEffort = "";
          import_panel_state4.panelState.editingAttachments = [];
          import_panel_state4.panelState.pickAttachmentsForEdit = false;
          clearPendingAttachments();
          clearPendingMentions();
          setCanRegenerate(msg.canRegenerate);
          applyAgentStatusState(
            msg.status?.text || "",
            Boolean(msg.status?.hidden),
            msg.status?.phase,
            msg.status?.modelLabel || ""
          );
          renderMessages(msg.uiMessages || [], "restore", msg.scrollTop);
          if (msg.agentId) {
            activeAgentId = msg.agentId;
          }
          if (chatAgentNameEl && msg.agentName && renamingAgentId !== activeAgentId) {
            chatAgentNameEl.textContent = msg.agentName;
          }
          if (chatTitleEl && msg.chatTitle) {
            chatTitleEl.textContent = msg.chatTitle;
          }
          if (msg.contextMax !== void 0 || msg.contextUsed !== void 0) {
            setContextUsage(msg.contextUsed || 0, msg.contextMax || contextMax, {
              totalInputTokens: msg.totalInputTokens,
              totalOutputTokens: msg.totalOutputTokens,
              totalCacheReadTokens: msg.totalCacheReadTokens,
              totalCacheWriteTokens: msg.totalCacheWriteTokens,
              lastPromptTokens: msg.lastPromptTokens || 0,
              lastCacheReadTokens: msg.lastCacheReadTokens || 0
            });
            setContextBreakdown(msg.contextBreakdown || null);
          }
          renderChatBranches(msg.branches);
          if (!settingsSwitchSuppressed()) {
            showScreen(msg.screen || "agents");
          }
          setBusy(Boolean(msg.busy), {
            runStartedAt: typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0
          });
          renderMessageQueue();
          initStateApplied = true;
          host.postMessage({ type: "initApplied", surface: UI_SURFACE });
          break;
        case "attachUrisEmpty":
          handleAttachUrisEmpty(msg);
          break;
        case "clipboardImageResult":
          handleHostClipboardImageResult(msg);
          break;
        case "attachmentsAdded":
          if (import_panel_state4.panelState.pickAttachmentsForEdit) {
            import_panel_state4.panelState.pickAttachmentsForEdit = false;
            mergeEditingAttachments(msg.attachments || []);
          } else {
            mergePendingAttachments(msg.attachments || []);
          }
          break;
        case "fileSearchResults":
          handleMentionResults(msg);
          break;
        case "chatSearchResults":
          if (!chatSearchOpen || chatSearchPendingRequestId && msg.requestId && msg.requestId !== chatSearchPendingRequestId) {
            break;
          }
          renderChatSearchResults(
            msg.hits || [],
            chatSearchInput ? chatSearchInput.value : ""
          );
          break;
        case "agentsList":
          agentsData = Array.isArray(msg.agents) ? msg.agents : [];
          if (typeof msg.archivedCount === "number") {
            agentsArchivedCount = Math.max(0, msg.archivedCount);
          }
          {
            const active = agentsData.find((a) => a.active);
            if (active) {
              activeAgentId = active.id;
            }
          }
          renderAgentsList();
          if (messagesEl.querySelector(".chat-welcome")) {
            renderChatWelcome();
          }
          if (!settingsSwitchSuppressed() && (msg.screen === "agents" || msg.screen === "chat")) {
            showScreen(msg.screen);
          }
          break;
        case "archiveList":
          archiveAgentsData = Array.isArray(msg.agents) ? msg.agents : [];
          renderArchiveList();
          showScreen("archive");
          break;
        case "showAgents":
          showScreen("agents");
          setBusy(Boolean(msg.busy), {
            runStartedAt: typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0
          });
          break;
        case "showArchive":
          showScreen("archive");
          setBusy(Boolean(msg.busy), {
            runStartedAt: typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0
          });
          break;
        case "showSettings":
          settingsShownAt = Date.now();
          showScreen("settings");
          if (msg.openMcp) {
            showSettingsCategory("mcp");
          } else if (typeof msg.settingsCategory === "string" && msg.settingsCategory) {
            showSettingsCategory(msg.settingsCategory);
          }
          forceHarborUiRepaint();
          setBusy(Boolean(msg.busy), {
            runStartedAt: typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0
          });
          break;
        case "openChatSearch":
          openChatSearch({ fromAgents: false });
          break;
        case "settings":
          fillSettings(msg.settings);
          if (UI_SURFACE === "settings" && settingsScreen && settingsScreen.hidden) {
            showScreen("settings");
          }
          initStateApplied = true;
          host.postMessage({ type: "initApplied", surface: UI_SURFACE });
          break;
        case "settingsSaveResult":
          showSettingsSaveResult(msg);
          break;
        case "fullscreenState":
          document.body.classList.toggle(
            "harbor-fullscreen",
            Boolean(msg.enabled)
          );
          break;
        case "uiFontSize":
          applyUiFontSize(msg.fontSize);
          break;
        case "providerModelsListed":
          onProviderModelsListed(msg);
          break;
        case "figmaStatus":
          renderFigmaStatus(msg.status || {});
          break;
        case "providerConnStatus":
          renderProviderConnStatus(msg.status || {});
          break;
        case "providerAuthStatus":
          onProviderAuthStatus(msg);
          break;
        case "mcpServers":
          import_panel_state4.panelState.mcpServersCache = Array.isArray(msg.servers) ? msg.servers : [];
          renderMcpServersList();
          break;
        case "mcpNotice":
          if (msg.text) {
            showCopyToast(String(msg.text));
          }
          break;
        case "skillsList":
          import_panel_state4.panelState.skillsCache = {
            enabled: msg.enabled !== false,
            directories: Array.isArray(msg.directories) ? msg.directories : [],
            skills: Array.isArray(msg.skills) ? msg.skills : []
          };
          renderSkillsSettings();
          break;
        case "pluginsList":
          pluginsCache = {
            plugins: Array.isArray(msg.plugins) ? msg.plugins : [],
            stateFile: String(msg.stateFile || "")
          };
          renderPluginsSettings();
          host.postMessage({ type: "providerAuthStatusRequest" });
          break;
        case "pluginsInstallResult":
          setPluginsInstallResult(msg);
          break;
        case "slashCommandsList":
          userSlashCommands = Array.isArray(msg.commands) ? msg.commands : [];
          break;
        case "figmaNeedsConnect":
          showCopyToast(t("figmaNeedsConnectToast"));
          break;
        case "promptSuggestion":
          if (msg.chatId) {
            setPromptSuggestion(msg.chatId, msg.text);
          }
          host.postMessage({
            type: "promptSuggestionDebug",
            text: `received chat=${msg.chatId} active=${import_panel_state4.panelState.activeChatId} busy=${import_panel_state4.panelState.busy} enabled=${import_panel_state4.panelState.promptSuggestionsEnabled} valueLen=${String(promptEl.value || "").length} attachments=${import_panel_state4.panelState.pendingAttachments.length} visible=${promptSuggestionVisible()} placeholder=${JSON.stringify(promptEl.placeholder)}`
          });
          break;
        case "showChat": {
          const chatChanged = Boolean(msg.chatId) && msg.chatId !== import_panel_state4.panelState.activeChatId;
          const prevChatId = import_panel_state4.panelState.activeChatId;
          if (chatChanged) {
            persistDraftPrompt();
          }
          if (msg.chatId) {
            import_panel_state4.panelState.activeChatId = msg.chatId;
          }
          if (chatChanged) {
            refreshPromptSuggestion();
            clearPendingAttachments();
            applyDraftPromptForChat(msg.chatId, { adoptCurrent: !prevChatId });
          }
          if (msg.models) {
            fillModels(msg.models, msg.selectedModel, true);
          }
          if (msg.fontSize != null) {
            applyUiFontSize(msg.fontSize);
          }
          applySelectedMode(msg.selectedMode, { notify: false });
          applySelectedTddMode(msg.selectedTddMode, { notify: false });
          applySelectedReasoningEffort(msg.selectedReasoningEffort, {
            notify: false
          });
          import_panel_state4.panelState.editingUserIndex = null;
          import_panel_state4.panelState.editingUserText = "";
          import_panel_state4.panelState.editingModelId = "";
          import_panel_state4.panelState.editingModeId = "";
          setCanRegenerate(msg.canRegenerate);
          applyAgentStatusState(
            msg.status?.text || "",
            Boolean(msg.status?.hidden),
            msg.status?.phase,
            msg.status?.modelLabel || ""
          );
          if (msg.providerConnStatus) {
            renderProviderConnStatus(msg.providerConnStatus);
          }
          if (msg.uiMessages) {
            renderMessages(msg.uiMessages, "restore", msg.scrollTop);
          }
          if (msg.agentId) {
            activeAgentId = msg.agentId;
          }
          syncActiveAgentHighlight();
          renderChatBranches(msg.branches);
          if (chatAgentNameEl && msg.agentName && renamingAgentId !== activeAgentId) {
            chatAgentNameEl.textContent = msg.agentName;
          }
          if (chatTitleEl && msg.chatTitle) {
            chatTitleEl.textContent = msg.chatTitle;
          }
          if (msg.contextMax !== void 0 || msg.contextUsed !== void 0) {
            setContextUsage(msg.contextUsed || 0, msg.contextMax || contextMax, {
              totalInputTokens: msg.totalInputTokens,
              totalOutputTokens: msg.totalOutputTokens,
              totalCacheReadTokens: msg.totalCacheReadTokens,
              totalCacheWriteTokens: msg.totalCacheWriteTokens,
              lastPromptTokens: msg.lastPromptTokens || 0,
              lastCacheReadTokens: msg.lastCacheReadTokens || 0
            });
            setContextBreakdown(msg.contextBreakdown || null);
          }
          if (!settingsSwitchSuppressed()) {
            showScreen("chat");
          }
          setBusy(Boolean(msg.busy) || awaitingQueuedSendAck(), {
            runStartedAt: typeof msg.runStartedAt === "number" ? msg.runStartedAt : 0
          });
          if (chatChanged) {
            requestPromptSuggestionIfMissing();
          }
          renderMessageQueue();
          {
            const highlight = typeof msg.highlightMessageIndex === "number" ? msg.highlightMessageIndex : import_panel_state4.panelState.pendingHighlightIndex;
            import_panel_state4.panelState.pendingHighlightIndex = null;
            if (import_panel_state4.panelState.pendingOpenSearch) {
              const opts = import_panel_state4.panelState.pendingOpenSearch;
              import_panel_state4.panelState.pendingOpenSearch = null;
              openChatSearch(opts);
            } else if (typeof highlight === "number") {
              requestAnimationFrame(() => {
                highlightMessageByIndex(highlight);
              });
            }
          }
          break;
        }
        case "insertComposerText":
          insertComposerText(msg.text || "");
          syncIdleAfterComposerInsert();
          break;
        case "insertComposerMentions":
          insertComposerMentions(msg.paths);
          syncIdleAfterComposerInsert();
          forceHarborUiRepaint();
          break;
        case "insertComposerSelection":
          addPendingSelection(msg.selection);
          syncIdleAfterComposerInsert();
          forceHarborUiRepaint();
          break;
        case "agentRenamed":
          if (msg.agentId && msg.name) {
            const item = agentsData.find((a) => a.id === msg.agentId);
            if (item) {
              item.name = msg.name;
            }
            if (msg.agentId === activeAgentId && chatAgentNameEl) {
              if (renamingAgentId !== msg.agentId) {
                chatAgentNameEl.textContent = msg.name;
              }
            }
            if (msg.agentId === activeAgentId && chatTitleEl && msg.name) {
              chatTitleEl.textContent = msg.name;
            }
            if (msg.agentId === activeAgentId && Array.isArray(msg.branches)) {
              renderChatBranches(msg.branches);
            }
            if (renamingAgentId !== msg.agentId) {
              renderAgentsList();
            }
          }
          break;
        case "contextUsage":
          setContextUsage(msg.used || 0, msg.max || contextMax, {
            totalInputTokens: msg.totalInputTokens,
            totalOutputTokens: msg.totalOutputTokens,
            totalCacheReadTokens: msg.totalCacheReadTokens,
            totalCacheWriteTokens: msg.totalCacheWriteTokens,
            // Per-call fields (promptTokens / cacheReadTokens) — both hosts.
            lastPromptTokens: msg.promptTokens,
            lastCacheReadTokens: msg.cacheReadTokens
          });
          if (msg.breakdown !== void 0) {
            setContextBreakdown(msg.breakdown);
          }
          break;
        case "modelsUpdated":
          fillModels(msg.models, msg.selectedModel);
          if (msg.selectedReasoningEffort !== void 0) {
            applySelectedReasoningEffort(msg.selectedReasoningEffort, {
              notify: false
            });
          } else {
            updateReasonPickerVisibility();
          }
          break;
        case "modesUpdated":
          applyModes(msg.modes);
          break;
        case "regenerateState":
          if (msg.selectedModel) {
            fillModels(models, msg.selectedModel, true);
          }
          setCanRegenerate(msg.canRegenerate);
          ensureRegenerateButton();
          break;
        case "messagesReplaced":
          if (msg.selectedModel) {
            fillModels(models, msg.selectedModel, true);
          }
          import_panel_state4.panelState.editingUserIndex = null;
          import_panel_state4.panelState.editingUserText = "";
          import_panel_state4.panelState.editingModelId = "";
          import_panel_state4.panelState.editingModeId = "";
          import_panel_state4.panelState.editingReasoningEffort = "";
          import_panel_state4.panelState.editingAttachments = [];
          import_panel_state4.panelState.pickAttachmentsForEdit = false;
          setCanRegenerate(msg.canRegenerate);
          renderMessages(msg.uiMessages || []);
          if (import_panel_state4.panelState.busy) {
            ensureActiveToolGroup();
            scrollToBottom();
          }
          break;
        case "copied":
          showCopyToast(t("copied"));
          break;
        case "clipboardText":
          if (typeof resolveClipboardTextFromHost === "function") {
            resolveClipboardTextFromHost(msg);
          }
          break;
        case "copySelection":
          copyWebviewSelection();
          break;
        case "runFinished":
          playRunFinishedSound(msg.outcome === "error" ? "error" : "success");
          break;
        case "runFailed":
          if (msg.chatId && !import_panel_state4.panelState.activeChatId) {
            import_panel_state4.panelState.activeChatId = msg.chatId;
          }
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          finishRunWithError(msg.text || "", msg.detail || "");
          break;
        case "append":
          if (msg.chatId && !import_panel_state4.panelState.activeChatId) {
            import_panel_state4.panelState.activeChatId = msg.chatId;
          }
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          if (msg.role === "error") {
            finishRunWithError(msg.text || "", msg.detail || "");
            break;
          }
          import_panel_state4.panelState.uiMessagesCache.push({
            role: msg.role,
            text: msg.text,
            attachments: msg.attachments,
            ...msg.reasoning ? { reasoning: msg.reasoning } : {},
            ...msg.step ? { step: msg.step } : {},
            ...msg.detail ? { detail: msg.detail } : {}
          });
          appendMessage(
            msg.role,
            msg.text,
            import_panel_state4.panelState.uiMessagesCache.length - 1,
            -1,
            msg.attachments,
            true,
            msg.reasoning,
            msg.step,
            msg.detail
          );
          if (msg.role === "assistant") {
            if (!presentProposedPlan(msg.text || "", {
              openEditor: true,
              reveal: "editor"
            })) {
              syncComposerPlanFromCache({ openEditor: false });
            }
          }
          break;
        case "livePlanStatus":
          applyLivePlanStatus(msg.text || "");
          break;
        case "livePlanForBuild": {
          const text = stripPlanImplementWrapper(msg.text || "");
          if (!text) {
            break;
          }
          sendImplementPlanWithText(text);
          break;
        }
        case "turnStep":
        case "step":
          upsertAgentStep(msg);
          if (typeof msg.runDurationMs === "number" && msg.runDurationMs > 0) {
            for (let i = import_panel_state4.panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
              const cached = import_panel_state4.panelState.uiMessagesCache[i];
              if (cached && cached.role === "tool" && cached.step && cached.step.stepId === msg.stepId) {
                cached.step = {
                  ...cached.step,
                  runDurationMs: msg.runDurationMs,
                  ...typeof msg.ttftMs === "number" && msg.ttftMs > 0 ? { ttftMs: msg.ttftMs } : {},
                  ...typeof msg.runOutputTokens === "number" && msg.runOutputTokens > 0 ? { runOutputTokens: msg.runOutputTokens } : {},
                  ...typeof msg.durationMs === "number" && msg.durationMs >= 0 ? { durationMs: msg.durationMs } : {}
                };
                break;
              }
            }
          } else if (typeof msg.durationMs === "number" && msg.durationMs >= 0) {
            for (let i = import_panel_state4.panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
              const cached = import_panel_state4.panelState.uiMessagesCache[i];
              if (cached && cached.role === "tool" && cached.step && cached.step.stepId === msg.stepId) {
                cached.step = {
                  ...cached.step,
                  durationMs: msg.durationMs
                };
                break;
              }
            }
          }
          break;
        case "status":
          if (!msg.chatId || msg.chatId === import_panel_state4.panelState.activeChatId) {
            setAgentStatus(
              msg.text || "",
              Boolean(msg.hidden),
              msg.phase,
              msg.modelLabel || ""
            );
          }
          break;
        case "review":
          import_panel_state4.panelState.uiMessagesCache.push({
            role: "review",
            text: JSON.stringify({ files: msg.files || [], showScm: msg.showScm })
          });
          appendReview(msg.files || [], msg.showScm);
          break;
        case "scmButtons":
          applyScmButtons(msg.reviews || []);
          break;
        case "turnDelta":
        case "assistantDelta":
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          if (import_panel_state4.panelState.streamingEl && !import_panel_state4.panelState.streamingEl.isConnected) {
            import_panel_state4.panelState.streamingEl = null;
          }
          if (!import_panel_state4.panelState.streamingEl) {
            import_panel_state4.panelState.streamingEl = appendMessage("assistant", "");
            import_panel_state4.panelState.streamingEl.dataset.raw = "";
          }
          import_panel_state4.panelState.streamingEl.dataset.raw = (import_panel_state4.panelState.streamingEl.dataset.raw || "") + msg.text;
          if (!import_panel_state4.panelState.streamingRenderScheduled) {
            import_panel_state4.panelState.streamingRenderScheduled = true;
            const delay = Math.max(
              0,
              streamingLastRenderAt + STREAM_RENDER_MIN_INTERVAL_MS - Date.now()
            );
            setTimeout(() => {
              import_panel_state4.panelState.streamingRenderScheduled = false;
              if (import_panel_state4.panelState.streamingEl && import_panel_state4.panelState.streamingEl.isConnected) {
                streamingLastRenderAt = Date.now();
                setMessageContent(
                  import_panel_state4.panelState.streamingEl,
                  "assistant",
                  import_panel_state4.panelState.streamingEl.dataset.raw || ""
                );
                scrollToBottom();
              }
            }, delay);
          }
          break;
        case "assistantStreamClear":
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          if (import_panel_state4.panelState.streamingEl) {
            const wrap = import_panel_state4.panelState.streamingEl.closest(".msg-wrap-assistant");
            (wrap || import_panel_state4.panelState.streamingEl).remove();
            import_panel_state4.panelState.streamingEl = null;
          }
          import_panel_state4.panelState.streamingRenderScheduled = false;
          break;
        case "assistantDone": {
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          if (awaitingQueuedSendAck()) {
            break;
          }
          if (import_panel_state4.panelState.streamingEl && !import_panel_state4.panelState.streamingEl.isConnected) {
            import_panel_state4.panelState.streamingEl = null;
          }
          const incomingText = String(msg.text || "");
          const alreadyCached = import_panel_state4.panelState.uiMessagesCache.some(
            (m, i) => i >= Math.max(0, import_panel_state4.panelState.uiMessagesCache.length - 6) && m?.role === "assistant" && String(m.text || "") === incomingText && Boolean(incomingText)
          );
          let assistantDoneText = "";
          if (alreadyCached) {
            assistantDoneText = incomingText;
            if (import_panel_state4.panelState.streamingEl) {
              if (import_panel_state4.panelState.streamingEl.isConnected) {
                setMessageContent(
                  import_panel_state4.panelState.streamingEl,
                  "assistant",
                  incomingText || import_panel_state4.panelState.streamingEl.dataset.raw || ""
                );
              }
              import_panel_state4.panelState.streamingEl = null;
            }
            sealToolGroups();
            cleanSealedThinkingPlaceholders();
          } else if (!import_panel_state4.panelState.streamingEl && incomingText) {
            assistantDoneText = incomingText;
            import_panel_state4.panelState.uiMessagesCache.push({
              role: "assistant",
              text: incomingText,
              ...msg.reasoning ? { reasoning: msg.reasoning } : {}
            });
            appendMessage(
              "assistant",
              incomingText,
              import_panel_state4.panelState.uiMessagesCache.length - 1,
              canRegenerate ? import_panel_state4.panelState.uiMessagesCache.length - 1 : -1,
              void 0,
              true,
              void 0
            );
            sealToolGroups();
            cleanSealedThinkingPlaceholders();
          } else if (import_panel_state4.panelState.streamingEl) {
            const raw = incomingText || import_panel_state4.panelState.streamingEl.dataset.raw || "";
            assistantDoneText = raw;
            setMessageContent(import_panel_state4.panelState.streamingEl, "assistant", raw);
            import_panel_state4.panelState.uiMessagesCache.push({
              role: "assistant",
              text: raw,
              ...msg.reasoning ? { reasoning: msg.reasoning } : {}
            });
            import_panel_state4.panelState.streamingEl.dataset.index = String(import_panel_state4.panelState.uiMessagesCache.length - 1);
            sealToolGroups();
            cleanSealedThinkingPlaceholders();
          }
          import_panel_state4.panelState.streamingEl = null;
          import_panel_state4.panelState.streamingRenderScheduled = false;
          for (let i = import_panel_state4.panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
            const cached = import_panel_state4.panelState.uiMessagesCache[i];
            if (cached?.role !== "assistant") {
              continue;
            }
            if (typeof msg.ts === "number" && !cached.ts) {
              cached.ts = msg.ts;
            } else if (!cached.ts) {
              cached.ts = Date.now();
            }
            if (msg.model && !cached.model) {
              cached.model = msg.model;
            }
            paintAssistantMeta(i);
            break;
          }
          completeRunningTodoPlans();
          if (!Number.isInteger(import_panel_state4.panelState.editingUserIndex)) {
            import_panel_state4.panelState.editingUserIndex = null;
            import_panel_state4.panelState.editingUserText = "";
            import_panel_state4.panelState.editingModelId = "";
            import_panel_state4.panelState.editingModeId = "";
          }
          setBusy(false);
          armQueueDrainFallback();
          ensureRegenerateButton();
          if (assistantDoneText && !presentProposedPlan(assistantDoneText, {
            openEditor: true,
            reveal: "editor"
          })) {
            syncComposerPlanFromCache({ openEditor: false });
          } else if (!assistantDoneText) {
            syncComposerPlanFromCache({ openEditor: false });
          }
          break;
        }
        case "runDuration": {
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          if (awaitingQueuedSendAck()) {
            break;
          }
          if (typeof msg.runDurationMs === "number" && msg.runDurationMs > 0) {
            import_panel_state4.panelState.lastRunDurationMs = msg.runDurationMs;
            import_panel_state4.panelState.lastRunDurationChatId = String(import_panel_state4.panelState.activeChatId || "");
            if (typeof msg.ttftMs === "number" && msg.ttftMs > 0) {
              import_panel_state4.panelState.lastTtftMs = msg.ttftMs;
            }
            if (typeof msg.runOutputTokens === "number" && msg.runOutputTokens > 0) {
              import_panel_state4.panelState.lastRunOutputTokens = msg.runOutputTokens;
            }
            for (let i = import_panel_state4.panelState.uiMessagesCache.length - 1; i >= 0; i -= 1) {
              if (import_panel_state4.panelState.uiMessagesCache[i]?.role === "assistant") {
                import_panel_state4.panelState.uiMessagesCache[i] = {
                  ...import_panel_state4.panelState.uiMessagesCache[i],
                  runDurationMs: msg.runDurationMs,
                  ...typeof msg.ttftMs === "number" && msg.ttftMs > 0 ? { ttftMs: msg.ttftMs } : {},
                  ...typeof msg.runOutputTokens === "number" && msg.runOutputTokens > 0 ? { runOutputTokens: msg.runOutputTokens } : {}
                };
                break;
              }
            }
            applyRunDurationToTimeline(
              msg.runDurationMs,
              msg.ttftMs,
              msg.runOutputTokens
            );
            paintLatestAssistantMeta();
            armQueueDrainFallback();
          }
          break;
        }
        case "turnReasoning":
        case "reasoning":
          if (msg.text) {
            upsertReasoning(msg.text);
            dedupeTurnTimelines();
            scrollToBottom();
          }
          break;
        case "sendAccepted":
          if (import_panel_state4.panelState.pendingQueuedSend && String(msg.clientSendId || "") === import_panel_state4.panelState.pendingQueuedSend.id) {
            import_panel_state4.panelState.pendingQueuedSend = null;
          }
          break;
        case "idle":
          if (msg.chatId && !import_panel_state4.panelState.activeChatId) {
            import_panel_state4.panelState.activeChatId = msg.chatId;
          }
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          if (awaitingQueuedSendAck()) {
            break;
          }
          try {
            if (import_panel_state4.panelState.streamingEl && import_panel_state4.panelState.streamingEl.isConnected) {
              const raw = String(import_panel_state4.panelState.streamingEl.dataset.raw || "").trim();
              if (raw) {
                const last = import_panel_state4.panelState.uiMessagesCache[import_panel_state4.panelState.uiMessagesCache.length - 1];
                if (!(last?.role === "assistant" && String(last.text || "") === raw)) {
                  import_panel_state4.panelState.uiMessagesCache.push({ role: "assistant", text: raw });
                  import_panel_state4.panelState.streamingEl.dataset.index = String(import_panel_state4.panelState.uiMessagesCache.length - 1);
                }
              }
            }
            import_panel_state4.panelState.streamingEl = null;
            import_panel_state4.panelState.streamingRenderScheduled = false;
            sealToolGroups();
            markFailedToolGroups();
            if (import_panel_state4.panelState.busy && !import_panel_state4.panelState.uiMessagesCache.some(
              (m, i) => i >= import_panel_state4.panelState.uiMessagesCache.length - 3 && m && m.role === "error"
            )) {
              const failedGroup = [...messagesEl.querySelectorAll(".tool-group")].find(
                /** @param {HTMLElement} g */
                (g) => g.dataset.failed === "1" || timelineLooksLikeTransportFailure(g)
              );
              if (failedGroup) {
                finishRunWithError(t("runFailedTransport"));
                break;
              }
            }
            completeRunningTodoPlans();
          } finally {
            setIdleAndDrain();
            setAgentStatus("", true);
          }
          break;
        case "stopped":
          if (msg.chatId && !import_panel_state4.panelState.activeChatId) {
            import_panel_state4.panelState.activeChatId = msg.chatId;
          }
          if (msg.chatId && import_panel_state4.panelState.activeChatId && msg.chatId !== import_panel_state4.panelState.activeChatId) {
            break;
          }
          try {
            clearStoppedRunArtifacts();
            sealToolGroups();
          } finally {
            setAgentStatus("", true);
            setIdleAndDrain();
          }
          break;
        case "discardStarted":
          setBusy(true);
          break;
        case "discardCancelled":
          setBusy(false);
          break;
        case "cleared":
          messagesEl.innerHTML = "";
          import_panel_state4.panelState.uiMessagesCache = [];
          renderChatWelcome();
          import_panel_state4.panelState.editingUserIndex = null;
          import_panel_state4.panelState.editingUserText = "";
          import_panel_state4.panelState.editingModelId = "";
          import_panel_state4.panelState.editingModeId = "";
          import_panel_state4.panelState.streamingEl = null;
          setComposerPlanBuild("", false);
          import_panel_state4.panelState.lastOpenedPlanKey = "";
          setAgentStatus("", true);
          setContextUsage(0, contextMax, {
            totalInputTokens: 0,
            totalOutputTokens: 0,
            totalCacheReadTokens: 0,
            totalCacheWriteTokens: 0,
            lastPromptTokens: 0,
            lastCacheReadTokens: 0
          });
          setContextBreakdown(null);
          clearMessageQueue(import_panel_state4.panelState.activeChatId || msg.chatId);
          setBusy(false);
          break;
        default: {
          const _unhandled = msg;
          void _unhandled;
          break;
        }
      }
    });
    host.postMessage({ type: "ready", surface: UI_SURFACE });
    setContextUsage(0, contextMax);
    restoreDraftPrompt();
    [400, 2600, 5200].forEach((ms) => {
      setTimeout(() => {
        if (!initStateApplied) {
          host.postMessage({ type: "ready", surface: UI_SURFACE });
        }
      }, ms);
    });
  }
  __name(init20MessageRouter, "init20MessageRouter");

  // media/src/panel/14-agents-archive.js
  var import_markdown_prep4 = __toESM(require_markdown_prep());
  var renamingAgentId = null;
  function renderArchiveList() {
    if (!archiveListEl) {
      return;
    }
    const agents = archiveAgentsData || [];
    if (deleteAllArchiveBtn) {
      deleteAllArchiveBtn.hidden = agents.length === 0;
    }
    if (!agents.length) {
      archiveListEl.innerHTML = `<div class="agents-empty">${t("archiveEmpty")}</div>`;
      return;
    }
    archiveListEl.innerHTML = agents.map(
      (a) => `<div class="agent-block archive-block" data-agent="${a.id}"><div class="agent-row-wrap archive-row-wrap"><div class="agent-row flat"><div class="agent-main"><div class="agent-name-row"><div class="agent-name-wrap"><div class="agent-name"></div></div><div class="agent-trailing"><span class="agent-time"></span><div class="row-actions"><button type="button" class="row-action row-restore" data-restore-agent="${a.id}" title="${t("restore")}" aria-label="${t("restore")}">` + RESTORE_ICON + `</button><button type="button" class="row-action row-delete" data-delete-agent="${a.id}" title="${t("delete")}" aria-label="${t("delete")}">` + DELETE_ICON + `</button></div></div></div><div class="agent-preview"></div></div></div></div></div>`
    ).join("");
    agents.forEach((a, index) => {
      const block = archiveListEl.children[index];
      if (!block) {
        return;
      }
      block.querySelector(".agent-name").textContent = a.name || t("agent");
      block.querySelector(".agent-preview").innerHTML = renderPreviewMarkdown(
        a.preview
      );
      block.querySelector(".agent-time").textContent = a.time || "";
    });
  }
  __name(renderArchiveList, "renderArchiveList");
  function shortModelChip(raw) {
    const s = String(raw || "").trim();
    if (!s || s === "\u2014") {
      return "\u2014";
    }
    const last = s.includes("/") ? s.slice(s.lastIndexOf("/") + 1) : s;
    if (/^claude-sonnet-/i.test(last)) {
      return last.replace(/^claude-sonnet-/i, "Sonnet ");
    }
    if (/^claude-opus-/i.test(last)) {
      return last.replace(/^claude-opus-/i, "Opus ");
    }
    if (/^claude-haiku-/i.test(last)) {
      return last.replace(/^claude-haiku-/i, "Haiku ");
    }
    if (/^glm-/i.test(last)) {
      return last.replace(/^glm-/i, "GLM ");
    }
    if (/^gpt-/i.test(last)) {
      return last.replace(/^gpt-/i, "GPT-");
    }
    return last;
  }
  __name(shortModelChip, "shortModelChip");
  var agentsFilterQuery = "";
  var agentsFilterEl = null;
  var agentsFooterEl = null;
  var agentMenuEl = null;
  var agentMenuAgentId = "";
  var AGENT_MORE_ICON = `<span class="material-symbols-outlined" aria-hidden="true">more_horiz</span>`;
  function agentDayStart(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  __name(agentDayStart, "agentDayStart");
  function agentDateGroup(ts) {
    const n = Number(ts) || 0;
    if (n <= 0) {
      return "earlier";
    }
    const today = agentDayStart(/* @__PURE__ */ new Date());
    const day = agentDayStart(new Date(n));
    const dayMs = 864e5;
    if (day >= today) {
      return "today";
    }
    if (day >= today - dayMs) {
      return "yesterday";
    }
    if (day >= today - 6 * dayMs) {
      return "week";
    }
    return "earlier";
  }
  __name(agentDateGroup, "agentDateGroup");
  function agentTimeLabel(a, group) {
    const n = Number(a.ts) || 0;
    if (n <= 0) {
      return a.time || "";
    }
    const locale = UI_LANG === "ru" ? "ru-RU" : "en-US";
    const d = new Date(n);
    try {
      if (group === "today" || group === "yesterday") {
        return d.toLocaleTimeString(locale, {
          hour: "2-digit",
          minute: "2-digit"
        });
      }
      if (group === "week") {
        return d.toLocaleDateString(locale, { weekday: "short" });
      }
      return d.toLocaleDateString(locale, { day: "numeric", month: "short" });
    } catch {
      return a.time || "";
    }
  }
  __name(agentTimeLabel, "agentTimeLabel");
  function agentStatusHtml(a) {
    if (a.runState === "running") {
      const mode = String(a.runMode || "").trim();
      return `<span class="agent-list-status is-running"${mode ? ` data-mode="${(0, import_markdown_prep4.escapeHtml)(mode)}"` : ""} role="img" aria-label="${(0, import_markdown_prep4.escapeHtml)(t("agentRunRunning"))}" title="${(0, import_markdown_prep4.escapeHtml)(t("agentRunRunning"))}"><span class="material-symbols-outlined" aria-hidden="true">progress_activity</span></span>`;
    }
    if (a.runState === "error") {
      return `<span class="agent-list-status is-error" role="img" aria-label="${(0, import_markdown_prep4.escapeHtml)(t("agentRunError"))}" title="${(0, import_markdown_prep4.escapeHtml)(t("agentRunError"))}"><span class="material-symbols-outlined" aria-hidden="true">error</span></span>`;
    }
    if (a.runState === "success") {
      return `<span class="agent-list-status is-unread" role="img" aria-label="${(0, import_markdown_prep4.escapeHtml)(t("agentUnread"))}" title="${(0, import_markdown_prep4.escapeHtml)(t("agentUnread"))}"><span class="agent-unread-dot"></span></span>`;
    }
    if (a.pinned) {
      return `<span class="agent-list-status is-pinned" role="img" aria-label="${(0, import_markdown_prep4.escapeHtml)(t("agentPinned"))}" title="${(0, import_markdown_prep4.escapeHtml)(t("agentPinned"))}"><span class="material-symbols-outlined" aria-hidden="true">keep</span></span>`;
    }
    return `<span class="agent-list-status" aria-hidden="true"></span>`;
  }
  __name(agentStatusHtml, "agentStatusHtml");
  function fillAgentMeta(metaEl, a, group) {
    metaEl.replaceChildren();
    const parts = [];
    const add = /* @__PURE__ */ __name((text, cls) => {
      const span = document.createElement("span");
      if (cls) {
        span.className = cls;
      }
      span.textContent = text;
      parts.push(span);
    }, "add");
    const model = shortModelChip(a.model);
    const hasModel = model && model !== "\u2014";
    if (a.runState === "running") {
      add(t("agentRunRunning"), "agent-meta-running");
      if (hasModel) {
        add(model);
      }
    } else if (a.runState === "error") {
      add(t("agentRunErrorShort"), "agent-meta-error");
      add(agentTimeLabel(a, group));
    } else {
      if (hasModel) {
        add(model);
      }
      add(agentTimeLabel(a, group));
    }
    const added = Number(a.diffAdded) || 0;
    const removed = Number(a.diffRemoved) || 0;
    if (added > 0 || removed > 0) {
      const diff = document.createElement("span");
      diff.className = "agent-meta-diff";
      diff.innerHTML = `<span class="add">+${added}</span> <span class="del">\u2212${removed}</span>`;
      parts.push(diff);
    }
    parts.filter((el) => el.textContent).forEach((el, i) => {
      if (i > 0) {
        metaEl.appendChild(document.createTextNode(" \xB7 "));
      }
      metaEl.appendChild(el);
    });
  }
  __name(fillAgentMeta, "fillAgentMeta");
  function agentMatchesFilter(a, query) {
    if (!query) {
      return true;
    }
    const hay = `${a.name || ""}
${a.preview || ""}`.toLowerCase();
    return hay.includes(query);
  }
  __name(agentMatchesFilter, "agentMatchesFilter");
  function ensureAgentsChrome() {
    if (!agentsScreen || !agentsListEl) {
      return;
    }
    agentsListEl.classList.add("is-v2");
    if (!agentsFilterEl) {
      const wrap = document.createElement("label");
      wrap.className = "agents-filter";
      wrap.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">search</span><input type="text" class="agents-filter-input" autocomplete="off" spellcheck="false">`;
      const input = wrap.querySelector("input");
      input.addEventListener("input", () => {
        agentsFilterQuery = input.value.trim().toLowerCase();
        renderAgentsList();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && input.value) {
          event.preventDefault();
          event.stopPropagation();
          input.value = "";
          agentsFilterQuery = "";
          renderAgentsList();
        } else if (event.key === "ArrowDown") {
          const first = agentsListEl.querySelector(".agent-row[data-agent]");
          if (first) {
            event.preventDefault();
            first.focus();
          }
        }
      });
      agentsListEl.before(wrap);
      agentsFilterEl = wrap;
    }
    const filterInput = agentsFilterEl.querySelector("input");
    if (filterInput) {
      filterInput.placeholder = t("agentsFilter");
      filterInput.setAttribute("aria-label", t("agentsFilter"));
    }
    if (!agentsFooterEl) {
      const footer = document.createElement("button");
      footer.type = "button";
      footer.className = "agents-footer-archive";
      footer.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">inventory_2</span><span class="agents-footer-label"></span><span class="agents-footer-count"></span>`;
      footer.addEventListener("click", () => {
        openArchiveBtn?.click();
      });
      agentsListEl.after(footer);
      agentsFooterEl = footer;
    }
    agentsFooterEl.querySelector(".agents-footer-label").textContent = t("archive");
    agentsFooterEl.querySelector(".agents-footer-count").textContent = String(
      agentsArchivedCount
    );
    agentsFooterEl.hidden = !(agentsArchivedCount > 0);
  }
  __name(ensureAgentsChrome, "ensureAgentsChrome");
  function renderAgentsList() {
    if (!agentsListEl) {
      return;
    }
    if (renamingAgentId) {
      syncActiveAgentHighlight();
      return;
    }
    ensureAgentsChrome();
    const visible = agentsData.filter((a) => !a.empty || a.active);
    if (!visible.length) {
      agentsListEl.innerHTML = `<div class="agents-empty">${t("noAgentsYet")}</div>`;
      return;
    }
    const query = agentsFilterQuery;
    const shown = visible.filter((a) => agentMatchesFilter(a, query));
    if (!shown.length) {
      agentsListEl.innerHTML = `<div class="agents-empty">${(0, import_markdown_prep4.escapeHtml)(t("agentsFilterEmpty"))}</div>`;
      return;
    }
    const order = ["pinned", "today", "yesterday", "week", "earlier"];
    const titles = {
      pinned: t("agentsGroupPinned"),
      today: t("agentsGroupToday"),
      yesterday: t("agentsGroupYesterday"),
      week: t("agentsGroupWeek"),
      earlier: t("agentsGroupEarlier")
    };
    const groups = new Map(order.map((key) => [key, []]));
    for (const a of shown) {
      const dateGroup = agentDateGroup(a.ts);
      groups.get(a.pinned ? "pinned" : dateGroup).push({ a, dateGroup });
    }
    const frag = document.createDocumentFragment();
    for (const key of order) {
      const items = groups.get(key);
      if (!items.length) {
        continue;
      }
      const head = document.createElement("div");
      head.className = "agents-group-title";
      head.textContent = titles[key];
      frag.appendChild(head);
      for (const { a, dateGroup } of items) {
        const block = document.createElement("div");
        block.className = "agent-block";
        block.dataset.agent = a.id;
        block.classList.toggle("is-active", Boolean(a.active));
        block.classList.toggle("is-unread", a.runState === "success");
        block.classList.toggle("is-running", a.runState === "running");
        const showBadge = a.mode && a.mode !== "agent" && a.mode !== "auto";
        block.innerHTML = `<div class="agent-row-wrap"><div class="agent-row flat" role="button" tabindex="0" data-agent="${(0, import_markdown_prep4.escapeHtml)(a.id)}">` + agentStatusHtml(a) + `<div class="agent-text"><div class="agent-name-row"><div class="agent-name"></div>` + (showBadge ? `<span class="agent-mode-badge" data-mode="${(0, import_markdown_prep4.escapeHtml)(a.mode)}"></span>` : "") + `</div><div class="agent-meta"></div><div class="agent-preview"></div></div></div><button type="button" class="agent-more" data-agent-menu="${(0, import_markdown_prep4.escapeHtml)(a.id)}" title="${(0, import_markdown_prep4.escapeHtml)(t("agentMenu"))}" aria-label="${(0, import_markdown_prep4.escapeHtml)(t("agentMenu"))}" aria-haspopup="menu" aria-expanded="false">` + AGENT_MORE_ICON + `</button></div>`;
        block.querySelector(".agent-name").textContent = a.name || t("agent");
        const badge = block.querySelector(".agent-mode-badge");
        if (badge) {
          badge.textContent = modeDisplayName(a.mode);
        }
        fillAgentMeta(block.querySelector(".agent-meta"), a, dateGroup);
        const preview = block.querySelector(".agent-preview");
        if (a.active && a.preview && !a.empty) {
          preview.innerHTML = renderPreviewMarkdown(a.preview);
        } else {
          preview.remove();
        }
        if (a.active) {
          block.querySelector(".agent-row").setAttribute("aria-current", "true");
        }
        frag.appendChild(block);
      }
    }
    agentsListEl.replaceChildren(frag);
    if (agentMenuEl && !agentMenuEl.hidden) {
      closeAgentMenu();
    }
  }
  __name(renderAgentsList, "renderAgentsList");
  function agentRowById(agentId) {
    if (!agentsListEl || !agentId) {
      return null;
    }
    return agentsListEl.querySelector(
      `.agent-block[data-agent="${CSS.escape(agentId)}"]`
    );
  }
  __name(agentRowById, "agentRowById");
  function closeAgentMenu() {
    if (!agentMenuEl) {
      return;
    }
    agentMenuEl.hidden = true;
    const btn = agentsListEl?.querySelector(
      `.agent-more[aria-expanded="true"]`
    );
    btn?.setAttribute("aria-expanded", "false");
    agentMenuAgentId = "";
  }
  __name(closeAgentMenu, "closeAgentMenu");
  function runAgentMenuAction(action, agentId) {
    const a = agentsData.find((item) => item.id === agentId);
    closeAgentMenu();
    if (!a) {
      return;
    }
    if (action === "rename") {
      const nameEl = agentRowById(agentId)?.querySelector(".agent-name");
      if (nameEl) {
        startAgentRename(agentId, nameEl);
      }
    } else if (action === "pin") {
      host.postMessage({ type: "pinAgent", agentId, pinned: !a.pinned });
    } else if (action === "duplicate") {
      if (workspaceNarrow) {
        setAgentsRailOpen(false);
      }
      host.postMessage({ type: "duplicateAgent", agentId });
    } else if (action === "archive") {
      host.postMessage({ type: "archiveAgent", agentId });
    } else if (action === "delete") {
      host.postMessage({ type: "deleteAgent", agentId });
    }
  }
  __name(runAgentMenuAction, "runAgentMenuAction");
  function openAgentMenu(agentId, anchor) {
    const a = agentsData.find((item2) => item2.id === agentId);
    if (!a || !agentsScreen) {
      return;
    }
    if (agentMenuAgentId === agentId && agentMenuEl && !agentMenuEl.hidden) {
      closeAgentMenu();
      return;
    }
    closeAgentMenu();
    if (!agentMenuEl) {
      agentMenuEl = document.createElement("div");
      agentMenuEl.className = "agent-menu";
      agentMenuEl.setAttribute("role", "menu");
      agentMenuEl.hidden = true;
      agentMenuEl.addEventListener("click", (event) => {
        const item2 = event.target.closest("[data-agent-action]");
        if (!item2) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        runAgentMenuAction(
          item2.getAttribute("data-agent-action"),
          agentMenuAgentId
        );
      });
      agentMenuEl.addEventListener("keydown", (event) => {
        const items = [...agentMenuEl.querySelectorAll("[data-agent-action]")];
        const idx = items.indexOf(document.activeElement);
        if (event.key === "Escape") {
          event.preventDefault();
          const back = agentMenuAgentId;
          closeAgentMenu();
          agentRowById(back)?.querySelector(".agent-more")?.focus();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          items[(idx + step + items.length) % items.length]?.focus();
        }
      });
      agentsScreen.appendChild(agentMenuEl);
    }
    const item = /* @__PURE__ */ __name((action, icon, label, extra = "") => `<button type="button" class="agent-menu-item${extra}" role="menuitem" data-agent-action="${action}"><span class="material-symbols-outlined" aria-hidden="true">${icon}</span><span class="agent-menu-label">${(0, import_markdown_prep4.escapeHtml)(label)}</span>` + (action === "rename" ? `<span class="agent-menu-key">F2</span>` : "") + `</button>`, "item");
    agentMenuEl.setAttribute("aria-label", t("agentMenu"));
    agentMenuEl.innerHTML = item("rename", "edit", t("agentRename")) + item("pin", "keep", a.pinned ? t("agentUnpin") : t("agentPin")) + (a.empty ? "" : item("duplicate", "content_copy", t("agentDuplicate"))) + `<div class="agent-menu-sep" role="separator"></div>` + (a.empty ? item("delete", "delete", t("agentDelete"), " is-danger") : item("archive", "inventory_2", t("agentArchive")));
    agentMenuAgentId = agentId;
    agentMenuEl.hidden = false;
    anchor?.setAttribute("aria-expanded", "true");
    const r = (anchor || agentRowById(agentId))?.getBoundingClientRect();
    if (r) {
      const menuH = agentMenuEl.offsetHeight;
      let top = r.bottom + 4;
      if (top + menuH > window.innerHeight - 4) {
        top = Math.max(4, r.top - menuH - 4);
      }
      agentMenuEl.style.top = `${Math.round(top)}px`;
      agentMenuEl.style.right = `${Math.max(6, Math.round(window.innerWidth - r.right))}px`;
    }
    agentMenuEl.querySelector("[data-agent-action]")?.focus();
  }
  __name(openAgentMenu, "openAgentMenu");
  function onAgentsListKeyNav(event) {
    const row = event.target.closest?.(".agent-row[data-agent]");
    if (!row || !agentsListEl.contains(row)) {
      return false;
    }
    if (event.target.closest(".agent-name-input")) {
      return false;
    }
    const agentId = row.getAttribute("data-agent");
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const rows = [...agentsListEl.querySelectorAll(".agent-row[data-agent]")];
      const idx = rows.indexOf(row);
      const next = rows[idx + (event.key === "ArrowDown" ? 1 : -1)];
      event.preventDefault();
      if (next) {
        next.focus();
      } else if (event.key === "ArrowUp") {
        agentsFilterEl?.querySelector("input")?.focus();
      }
      return true;
    }
    if (event.key === "F2") {
      event.preventDefault();
      runAgentMenuAction("rename", agentId);
      return true;
    }
    if (event.key === "ContextMenu" || event.key === "F10" && event.shiftKey) {
      event.preventDefault();
      openAgentMenu(
        agentId,
        agentRowById(agentId)?.querySelector(".agent-more")
      );
      return true;
    }
    return false;
  }
  __name(onAgentsListKeyNav, "onAgentsListKeyNav");
  function syncActiveAgentHighlight() {
    if (!agentsListEl) {
      return;
    }
    for (const a of agentsData) {
      a.active = Boolean(activeAgentId) && a.id === activeAgentId;
    }
    agentsListEl.querySelectorAll(".agent-block[data-agent]").forEach((el) => {
      el.classList.toggle(
        "is-active",
        Boolean(activeAgentId) && el.getAttribute("data-agent") === activeAgentId
      );
    });
  }
  __name(syncActiveAgentHighlight, "syncActiveAgentHighlight");
  function getAgentNameById(agentId) {
    const row = agentsData.find((a) => a.id === agentId);
    return row && row.name || t("agent");
  }
  __name(getAgentNameById, "getAgentNameById");
  function startAgentRename(agentId, nameEl) {
    if (!agentId || !nameEl || renamingAgentId) {
      return;
    }
    if (nameEl.tagName === "INPUT" || nameEl.querySelector(".agent-name-input")) {
      return;
    }
    const previous = (nameEl.textContent || "").trim() || getAgentNameById(agentId);
    renamingAgentId = agentId;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "agent-name-input";
    input.value = previous;
    input.maxLength = 80;
    input.setAttribute("aria-label", UI_LANG === "ru" ? "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0430\u0433\u0435\u043D\u0442\u0430" : "Agent name");
    input.spellcheck = false;
    const isChat = nameEl === chatAgentNameEl;
    if (isChat) {
      input.classList.add("is-chat");
    }
    const fitInputWidth = /* @__PURE__ */ __name(() => {
      input.style.width = "0px";
      input.style.width = `${Math.max(input.scrollWidth, 1)}px`;
    }, "fitInputWidth");
    const measured = Math.ceil(nameEl.getBoundingClientRect().width);
    input.style.width = `${Math.max(measured, 1)}px`;
    nameEl.classList.add("is-renaming");
    nameEl.after(input);
    requestAnimationFrame(() => {
      fitInputWidth();
      input.focus();
      input.setSelectionRange(0, input.value.length);
    });
    let finished = false;
    const cleanup = /* @__PURE__ */ __name(() => {
      input.removeEventListener("keydown", onKeyDown);
      input.removeEventListener("blur", onBlur);
      input.removeEventListener("input", fitInputWidth);
      input.remove();
      nameEl.classList.remove("is-renaming");
      if (renamingAgentId === agentId) {
        renamingAgentId = null;
      }
    }, "cleanup");
    const finish = /* @__PURE__ */ __name((save) => {
      if (finished || renamingAgentId !== agentId) {
        return;
      }
      finished = true;
      const next = input.value.replace(/\s+/g, " ").trim().slice(0, 80);
      cleanup();
      if (!save || !next || next === previous) {
        nameEl.textContent = previous;
        return;
      }
      nameEl.textContent = next;
      const item = agentsData.find((a) => a.id === agentId);
      if (item) {
        item.name = next;
      }
      if (agentId === activeAgentId && chatAgentNameEl) {
        chatAgentNameEl.textContent = next;
      }
      host.postMessage({
        type: "renameAgent",
        agentId,
        name: next
      });
    }, "finish");
    const onKeyDown = /* @__PURE__ */ __name((event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    }, "onKeyDown");
    const onBlur = /* @__PURE__ */ __name(() => {
      finish(true);
    }, "onBlur");
    input.addEventListener("keydown", onKeyDown);
    input.addEventListener("blur", onBlur);
    input.addEventListener("input", fitInputWidth);
  }
  __name(startAgentRename, "startAgentRename");
  function init14AgentsArchive() {
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (agentMenuEl && !agentMenuEl.hidden && !agentMenuEl.contains(event.target) && !event.target.closest?.(".agent-more")) {
          closeAgentMenu();
        }
      },
      true
    );
  }
  __name(init14AgentsArchive, "init14AgentsArchive");

  // media/src/panel/18-pickers-and-send.js
  var import_panel_state5 = __toESM(require_panel_state());
  var import_markdown_prep5 = __toESM(require_markdown_prep());
  var drainScheduled = false;
  var models;
  var selectedModelId = "";
  var menuOpen = false;
  var plusMenuOpen = false;
  var modeMenuOpen = false;
  var reasonMenuOpen = false;
  var selectedReasoningEffort = "medium";
  var selectedTddMode = false;
  var composerDragDepth = 0;
  var runStartedAt = 0;
  var runStopwatchInterval = 0;
  function getSelectedModel() {
    return selectedModelId;
  }
  __name(getSelectedModel, "getSelectedModel");
  function updateTriggerLabel() {
    if (!modelLabel) {
      return;
    }
    const model = models.find((m) => m.id === selectedModelId);
    const full = model ? model.label || model.id : selectedModelId || t("noModels");
    modelLabel.textContent = shortModelChip(full);
    if (modelTrigger) {
      modelTrigger.title = full;
    }
  }
  __name(updateTriggerLabel, "updateTriggerLabel");
  function updateVisionUi() {
    if (!composerPlusMenu) {
      return;
    }
    const fileItem = composerPlusMenu.querySelector(
      '.composer-plus-item[data-action="file"]'
    );
    if (fileItem) {
      fileItem.title = t("attachFile");
    }
  }
  __name(updateVisionUi, "updateVisionUi");
  var localModelChangeAt = 0;
  var LOCAL_MODEL_GUARD_MS = 5e3;
  function setSelectedModel(id, notify) {
    const next = String(id || "").trim();
    selectedModelId = next;
    state.selectedModel = selectedModelId;
    if (import_panel_state5.panelState.activeChatId) {
      state.modelByChat[import_panel_state5.panelState.activeChatId] = selectedModelId;
    }
    host.setState(state);
    updateTriggerLabel();
    updateVisionUi();
    applySelectedReasoningEffort(
      import_panel_state5.panelState.activeChatId ? state.reasonByChat[import_panel_state5.panelState.activeChatId] : selectedReasoningEffort,
      { notify: false }
    );
    if (notify && selectedModelId) {
      localModelChangeAt = Date.now();
      host.postMessage({
        type: "modelChanged",
        model: selectedModelId,
        chatId: import_panel_state5.panelState.activeChatId || ""
      });
    }
  }
  __name(setSelectedModel, "setSelectedModel");
  function resolvePreferredModelId(preferredId, forceHost = false) {
    const fromHost = String(preferredId || "").trim();
    if (forceHost) {
      localModelChangeAt = 0;
      if (fromHost && models.some((m) => m.id === fromHost)) {
        return fromHost;
      }
      if (import_panel_state5.panelState.activeChatId && state.modelByChat[import_panel_state5.panelState.activeChatId]) {
        const fromChat = String(state.modelByChat[import_panel_state5.panelState.activeChatId] || "").trim();
        if (fromChat && models.some((m) => m.id === fromChat)) {
          return fromChat;
        }
      }
      return selectedModelId && models.some((m) => m.id === selectedModelId) ? selectedModelId : fromHost;
    }
    const localIsFresh = localModelChangeAt > 0 && Date.now() - localModelChangeAt < LOCAL_MODEL_GUARD_MS && selectedModelId && models.some((m) => m.id === selectedModelId);
    if (localIsFresh) {
      return selectedModelId;
    }
    if (fromHost && models.some((m) => m.id === fromHost)) {
      return fromHost;
    }
    if (import_panel_state5.panelState.activeChatId && state.modelByChat[import_panel_state5.panelState.activeChatId]) {
      const fromChat = String(state.modelByChat[import_panel_state5.panelState.activeChatId] || "").trim();
      if (fromChat && models.some((m) => m.id === fromChat)) {
        return fromChat;
      }
    }
    if (selectedModelId && models.some((m) => m.id === selectedModelId)) {
      return selectedModelId;
    }
    if (fromHost) {
      return models[0]?.id || "";
    }
    return models[0]?.id || "";
  }
  __name(resolvePreferredModelId, "resolvePreferredModelId");
  function fillModels(nextModels, preferredId, forceHost = false) {
    const incoming = Array.isArray(nextModels) ? nextModels : [];
    models = incoming.length ? incoming : DEFAULT_MODELS.slice();
    const preferred = resolvePreferredModelId(preferredId, forceHost);
    setSelectedModel(preferred, false);
    if (menuOpen) {
      renderMenu();
    }
  }
  __name(fillModels, "fillModels");
  function renderMenu() {
    modelMenu.innerHTML = "";
    if (!models.length) {
      const empty = document.createElement("div");
      empty.className = "model-option is-empty";
      empty.textContent = t("noModelsInSettings");
      modelMenu.appendChild(empty);
      return;
    }
    for (const model of models) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option" + (model.id === selectedModelId ? " is-active" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("data-model-id", model.id);
      btn.dataset.id = model.id;
      const label = document.createElement("span");
      label.className = "model-option-label";
      label.textContent = model.label || model.id;
      btn.appendChild(label);
      if (model.id === selectedModelId) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.innerHTML = CHECK_ICON;
        btn.appendChild(check);
      }
      if (model.favorite === true) {
        const heart = document.createElement("span");
        heart.className = "model-option-fav";
        heart.innerHTML = HEART_ICON;
        heart.setAttribute("aria-hidden", "true");
        btn.appendChild(heart);
      }
      modelMenu.appendChild(btn);
    }
  }
  __name(renderMenu, "renderMenu");
  function openMenu() {
    closePlusMenu();
    closeModeMenu();
    closeReasonMenu();
    menuOpen = true;
    renderMenu();
    modelPicker.classList.add("is-open");
    modelTrigger.setAttribute("aria-expanded", "true");
    modelMenu.hidden = false;
    placeModelMenu(modelPicker, modelMenu, chatScreen);
  }
  __name(openMenu, "openMenu");
  function closeMenu() {
    menuOpen = false;
    modelPicker.classList.remove("is-open");
    modelTrigger.setAttribute("aria-expanded", "false");
    modelMenu.hidden = true;
    resetModelMenuPlacement(modelPicker, modelMenu);
  }
  __name(closeMenu, "closeMenu");
  function closePlusMenu() {
    plusMenuOpen = false;
    if (composerPlusEl) {
      composerPlusEl.classList.remove("is-open");
    }
    if (composerPlusBtn) {
      composerPlusBtn.setAttribute("aria-expanded", "false");
    }
    if (composerPlusMenu) {
      composerPlusMenu.hidden = true;
    }
    resetModelMenuPlacement(composerPlusEl, composerPlusMenu);
  }
  __name(closePlusMenu, "closePlusMenu");
  function openPlusMenu() {
    closeMenu();
    closeModeMenu();
    closeReasonMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    closeEditPlusMenu();
    closeEditReasonMenu();
    plusMenuOpen = true;
    if (composerPlusEl) {
      composerPlusEl.classList.add("is-open");
    }
    if (composerPlusBtn) {
      composerPlusBtn.setAttribute("aria-expanded", "true");
    }
    if (composerPlusMenu) {
      composerPlusMenu.hidden = false;
      placeModelMenu(composerPlusEl, composerPlusMenu, chatScreen);
    }
  }
  __name(openPlusMenu, "openPlusMenu");
  function togglePlusMenu() {
    if (plusMenuOpen) {
      closePlusMenu();
    } else {
      openPlusMenu();
    }
  }
  __name(togglePlusMenu, "togglePlusMenu");
  function toggleMenu() {
    if (menuOpen) {
      closeMenu();
    } else {
      closePlusMenu();
      closeModeMenu();
      openMenu();
    }
  }
  __name(toggleMenu, "toggleMenu");
  function renderModeMenu() {
    if (!modeMenu) {
      return;
    }
    modeMenu.innerHTML = "";
    const modes = import_panel_state5.panelState.chatModes.length ? import_panel_state5.panelState.chatModes : DEFAULT_CHAT_MODES;
    for (const sourceMode of modes) {
      const mode = localizeModeMeta(sourceMode);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option" + (mode.id === import_panel_state5.panelState.agentMode ? " is-active" : "");
      btn.dataset.mode = mode.id;
      applyModeAccentToElement(btn, mode.id);
      btn.setAttribute("role", "option");
      const text = document.createElement("span");
      text.className = "mode-option-text";
      const title = document.createElement("span");
      title.className = "model-option-label";
      title.textContent = mode.label || mode.id;
      text.appendChild(title);
      if (mode.description) {
        const desc = document.createElement("span");
        desc.className = "mode-option-desc";
        desc.textContent = mode.description;
        text.appendChild(desc);
      }
      btn.appendChild(text);
      if (mode.id === import_panel_state5.panelState.agentMode) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.innerHTML = CHECK_ICON;
        btn.appendChild(check);
      }
      modeMenu.appendChild(btn);
    }
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "model-option mode-option-add";
    addBtn.dataset.action = "add-mode";
    addBtn.setAttribute("role", "option");
    const addLabel = document.createElement("span");
    addLabel.className = "model-option-label";
    addLabel.textContent = t("addMode");
    addBtn.appendChild(addLabel);
    modeMenu.appendChild(addBtn);
  }
  __name(renderModeMenu, "renderModeMenu");
  function normalizeAgentModeUi(value) {
    const modes = import_panel_state5.panelState.chatModes.length ? import_panel_state5.panelState.chatModes : DEFAULT_CHAT_MODES;
    if (modes.some((m) => m.id === value)) {
      return value;
    }
    return modes[0]?.id || "agent";
  }
  __name(normalizeAgentModeUi, "normalizeAgentModeUi");
  function closeModeMenu() {
    modeMenuOpen = false;
    if (modePicker) {
      modePicker.classList.remove("is-open");
    }
    if (modeTrigger) {
      modeTrigger.setAttribute("aria-expanded", "false");
    }
    if (modeMenu) {
      modeMenu.hidden = true;
    }
    resetModelMenuPlacement(modePicker, modeMenu);
  }
  __name(closeModeMenu, "closeModeMenu");
  function openModeMenu() {
    closeMenu();
    closePlusMenu();
    closeReasonMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    renderModeMenu();
    modeMenuOpen = true;
    if (modePicker) {
      modePicker.classList.add("is-open");
    }
    if (modeTrigger) {
      modeTrigger.setAttribute("aria-expanded", "true");
    }
    if (modeMenu) {
      modeMenu.hidden = false;
      placeModelMenu(modePicker, modeMenu, chatScreen);
    }
  }
  __name(openModeMenu, "openModeMenu");
  function toggleModeMenu() {
    if (modeMenuOpen) {
      closeModeMenu();
    } else {
      openModeMenu();
    }
  }
  __name(toggleModeMenu, "toggleModeMenu");
  function setAgentMode(next, { focus = false, close = true, notify = true } = {}) {
    import_panel_state5.panelState.agentMode = normalizeAgentModeUi(next);
    const modes = import_panel_state5.panelState.chatModes.length ? import_panel_state5.panelState.chatModes : DEFAULT_CHAT_MODES;
    const meta = localizeModeMeta(
      modes.find((m) => m.id === import_panel_state5.panelState.agentMode) || modes[0] || {
        id: "agent",
        label: t("agent"),
        placeholder: t("taskPlaceholder")
      }
    );
    if (import_panel_state5.panelState.activeChatId) {
      state.modeByChat[import_panel_state5.panelState.activeChatId] = import_panel_state5.panelState.agentMode;
      host.setState(state);
    }
    if (modePicker) {
      applyModeAccentToElement(modePicker, import_panel_state5.panelState.agentMode);
    }
    if (composerEl) {
      applyModeAccentToElement(composerEl, import_panel_state5.panelState.agentMode);
    }
    if (modeLabel) {
      modeLabel.textContent = meta.label || meta.id;
    }
    if (modeTrigger) {
      modeTrigger.title = meta.description ? `${meta.label}: ${meta.description}` : meta.label || t("mode");
    }
    if (modeMenu && !modeMenu.hidden) {
      renderModeMenu();
      placeModelMenu(modePicker, modeMenu, chatScreen);
    }
    if (promptEl) {
      setPromptBasePlaceholder(meta.placeholder || t("taskPlaceholder"));
    }
    if (close) {
      closeModeMenu();
    }
    if (focus && promptEl && typeof promptEl.focus === "function") {
      promptEl.focus();
    }
    if (notify && import_panel_state5.panelState.agentMode) {
      host.postMessage({
        type: "modeChanged",
        mode: import_panel_state5.panelState.agentMode,
        chatId: import_panel_state5.panelState.activeChatId || ""
      });
    }
  }
  __name(setAgentMode, "setAgentMode");
  function resolvePreferredModeId(preferredId) {
    const modes = import_panel_state5.panelState.chatModes.length ? import_panel_state5.panelState.chatModes : DEFAULT_CHAT_MODES;
    const fromHost = String(preferredId || "").trim();
    if (fromHost && modes.some((m) => m.id === fromHost)) {
      return fromHost;
    }
    if (import_panel_state5.panelState.activeChatId && state.modeByChat[import_panel_state5.panelState.activeChatId]) {
      const fromChat = String(state.modeByChat[import_panel_state5.panelState.activeChatId] || "").trim();
      if (fromChat && modes.some((m) => m.id === fromChat)) {
        return fromChat;
      }
    }
    if (fromHost) {
      return modes.find((m) => m.id === "auto")?.id || modes[0]?.id || "auto";
    }
    return modes.find((m) => m.id === "auto")?.id || modes[0]?.id || "auto";
  }
  __name(resolvePreferredModeId, "resolvePreferredModeId");
  function applySelectedMode(preferredId, { notify = false } = {}) {
    setAgentMode(resolvePreferredModeId(preferredId), {
      close: false,
      notify
    });
  }
  __name(applySelectedMode, "applySelectedMode");
  var REASON_LEVELS = [
    // Только для моделей, которые явно перечисляют `none` (DeepSeek V4).
    { id: "none", labelKey: "reasonOff" },
    { id: "low", labelKey: "reasonLow" },
    { id: "medium", labelKey: "reasonMedium" },
    { id: "high", labelKey: "reasonHigh" },
    { id: "xhigh", labelKey: "reasonExtraHigh" }
  ];
  function normalizeReasonLevel(value) {
    const id = String(value || "").trim().toLowerCase();
    if (id === "extra" || id === "extra-high" || id === "extrahigh" || id === "extra_high" || id === "max") {
      return "xhigh";
    }
    if (id === "off" || id === "disabled") {
      return "none";
    }
    return REASON_LEVELS.some((item) => item.id === id) ? id : "";
  }
  __name(normalizeReasonLevel, "normalizeReasonLevel");
  function reasonLevelLabel(id) {
    const level = REASON_LEVELS.find((item) => item.id === id);
    return level ? t(level.labelKey) : t("reasonMedium");
  }
  __name(reasonLevelLabel, "reasonLevelLabel");
  function modelSupportsReasoning(modelId) {
    const id = String(modelId || selectedModelId || "").trim();
    const model = models.find((m) => m.id === id);
    return model?.supportsReasoningEffort === true;
  }
  __name(modelSupportsReasoning, "modelSupportsReasoning");
  function reasonLevelsForModel(modelId) {
    const id = String(modelId || selectedModelId || "").trim();
    const model = models.find((m) => m.id === id);
    const allowed = Array.isArray(model?.reasoningEffortLevels) ? model.reasoningEffortLevels.map(normalizeReasonLevel).filter(Boolean) : [];
    return allowed.length ? REASON_LEVELS.filter((level) => allowed.includes(level.id)) : REASON_LEVELS.filter((level) => level.id !== "none");
  }
  __name(reasonLevelsForModel, "reasonLevelsForModel");
  function clampReasonLevel(levelId, modelId) {
    const id = normalizeReasonLevel(levelId);
    const levels = reasonLevelsForModel(modelId);
    if (!id || levels.some((level) => level.id === id)) {
      return id;
    }
    const rank = /* @__PURE__ */ __name((value) => REASON_LEVELS.findIndex((level) => level.id === value), "rank");
    const higher = levels.find((level) => rank(level.id) >= rank(id));
    return (higher || levels[levels.length - 1]).id;
  }
  __name(clampReasonLevel, "clampReasonLevel");
  function defaultReasonForModel(modelId) {
    const id = String(modelId || selectedModelId || "").trim();
    const model = models.find((m) => m.id === id);
    return clampReasonLevel(
      normalizeReasonLevel(model?.reasoningEffortDefault) || normalizeReasonLevel(model?.reasoningEffort) || "medium",
      id
    );
  }
  __name(defaultReasonForModel, "defaultReasonForModel");
  function resolvePreferredReasonLevel(preferredId, modelId) {
    if (!modelSupportsReasoning(modelId || selectedModelId)) {
      return "";
    }
    const targetModel = modelId || selectedModelId;
    const fromHost = clampReasonLevel(preferredId, targetModel);
    if (fromHost) {
      return fromHost;
    }
    if (import_panel_state5.panelState.activeChatId && state.reasonByChat[import_panel_state5.panelState.activeChatId]) {
      const fromChat = clampReasonLevel(
        state.reasonByChat[import_panel_state5.panelState.activeChatId],
        targetModel
      );
      if (fromChat) {
        return fromChat;
      }
    }
    const current = clampReasonLevel(selectedReasoningEffort, targetModel);
    if (current) {
      return current;
    }
    return defaultReasonForModel(modelId || selectedModelId);
  }
  __name(resolvePreferredReasonLevel, "resolvePreferredReasonLevel");
  function updateReasonPickerVisibility() {
    if (!reasonPicker) {
      return;
    }
    const supported = modelSupportsReasoning(selectedModelId);
    reasonPicker.hidden = !supported;
    if (!supported) {
      closeReasonMenu();
    }
  }
  __name(updateReasonPickerVisibility, "updateReasonPickerVisibility");
  function renderReasonMenu() {
    if (!reasonMenu) {
      return;
    }
    reasonMenu.innerHTML = "";
    for (const level of reasonLevelsForModel(selectedModelId)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option" + (level.id === selectedReasoningEffort ? " is-active" : "");
      btn.setAttribute("role", "option");
      btn.dataset.reason = level.id;
      const label = document.createElement("span");
      label.className = "model-option-label";
      label.textContent = t(level.labelKey);
      btn.appendChild(label);
      if (level.id === selectedReasoningEffort) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.innerHTML = CHECK_ICON;
        btn.appendChild(check);
      }
      reasonMenu.appendChild(btn);
    }
  }
  __name(renderReasonMenu, "renderReasonMenu");
  function closeReasonMenu() {
    reasonMenuOpen = false;
    if (reasonPicker) {
      reasonPicker.classList.remove("is-open");
    }
    if (reasonTrigger) {
      reasonTrigger.setAttribute("aria-expanded", "false");
    }
    if (reasonMenu) {
      reasonMenu.hidden = true;
      resetModelMenuPlacement(reasonPicker, reasonMenu);
    }
  }
  __name(closeReasonMenu, "closeReasonMenu");
  function openReasonMenu() {
    if (!reasonPicker || reasonPicker.hidden) {
      return;
    }
    closePlusMenu();
    closeMenu();
    closeModeMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    renderReasonMenu();
    reasonMenuOpen = true;
    reasonPicker.classList.add("is-open");
    if (reasonTrigger) {
      reasonTrigger.setAttribute("aria-expanded", "true");
    }
    if (reasonMenu) {
      reasonMenu.hidden = false;
      placeModelMenu(reasonPicker, reasonMenu, chatScreen);
    }
  }
  __name(openReasonMenu, "openReasonMenu");
  function toggleReasonMenu() {
    if (reasonMenuOpen) {
      closeReasonMenu();
    } else {
      openReasonMenu();
    }
  }
  __name(toggleReasonMenu, "toggleReasonMenu");
  function setReasoningEffort(next, { close = true, notify = true, modelId } = {}) {
    if (!modelSupportsReasoning(modelId || selectedModelId)) {
      selectedReasoningEffort = "";
      updateReasonPickerVisibility();
      if (close) {
        closeReasonMenu();
      }
      return;
    }
    const level = clampReasonLevel(next, modelId || selectedModelId) || defaultReasonForModel(modelId || selectedModelId);
    selectedReasoningEffort = level;
    if (import_panel_state5.panelState.activeChatId) {
      state.reasonByChat[import_panel_state5.panelState.activeChatId] = level;
      host.setState(state);
    }
    if (reasonLabel) {
      reasonLabel.textContent = reasonLevelLabel(level);
    }
    if (reasonTrigger) {
      reasonTrigger.title = `${t("intelligence")}: ${reasonLevelLabel(level)}`;
    }
    if (reasonMenu && !reasonMenu.hidden) {
      renderReasonMenu();
    }
    updateReasonPickerVisibility();
    if (close) {
      closeReasonMenu();
    }
    if (notify && level) {
      host.postMessage({
        type: "reasoningEffortChanged",
        reasoningEffort: level,
        chatId: import_panel_state5.panelState.activeChatId || ""
      });
    }
  }
  __name(setReasoningEffort, "setReasoningEffort");
  function applySelectedReasoningEffort(preferredId, { notify = false } = {}) {
    setReasoningEffort(resolvePreferredReasonLevel(preferredId), {
      close: false,
      notify
    });
  }
  __name(applySelectedReasoningEffort, "applySelectedReasoningEffort");
  function setTddMode(next, { notify = true } = {}) {
    selectedTddMode = next === true;
    if (import_panel_state5.panelState.activeChatId) {
      state.tddByChat[import_panel_state5.panelState.activeChatId] = selectedTddMode;
      host.setState(state);
    }
    if (tddToggle) {
      tddToggle.classList.toggle("is-active", selectedTddMode);
      tddToggle.setAttribute("aria-pressed", selectedTddMode ? "true" : "false");
    }
    if (notify) {
      host.postMessage({
        type: "tddChanged",
        tddMode: selectedTddMode,
        chatId: import_panel_state5.panelState.activeChatId || ""
      });
    }
  }
  __name(setTddMode, "setTddMode");
  function applySelectedTddMode(preferred, { notify = false } = {}) {
    let next = preferred;
    if (next === void 0 && import_panel_state5.panelState.activeChatId && state.tddByChat[import_panel_state5.panelState.activeChatId] !== void 0) {
      next = state.tddByChat[import_panel_state5.panelState.activeChatId] === true;
    }
    setTddMode(next === true, { notify });
  }
  __name(applySelectedTddMode, "applySelectedTddMode");
  function startRunStopwatch(chatId, restart, hostStartedAt) {
    const key = String(chatId || "");
    let startedAt = restart ? 0 : runStartedAtByChat.get(key);
    if (!startedAt && !restart && typeof hostStartedAt === "number" && hostStartedAt > 0) {
      startedAt = hostStartedAt;
      runStartedAtByChat.set(key, startedAt);
      import_panel_state5.panelState.lastRunDurationMs = 0;
      import_panel_state5.panelState.lastTtftMs = 0;
      import_panel_state5.panelState.lastRunOutputTokens = 0;
      import_panel_state5.panelState.lastRunDurationChatId = "";
    }
    if (!startedAt) {
      startedAt = Date.now();
      runStartedAtByChat.set(key, startedAt);
      import_panel_state5.panelState.lastRunDurationMs = 0;
      import_panel_state5.panelState.lastTtftMs = 0;
      import_panel_state5.panelState.lastRunOutputTokens = 0;
      import_panel_state5.panelState.lastRunDurationChatId = "";
    }
    runStartedAt = startedAt;
    if (runStopwatchInterval) {
      clearInterval(runStopwatchInterval);
    }
    runStopwatchInterval = setInterval(updateLiveStopwatch, 1e3);
    updateLiveStopwatch();
  }
  __name(startRunStopwatch, "startRunStopwatch");
  function setBusy(nextBusy, opts) {
    import_panel_state5.panelState.busy = nextBusy;
    if (nextBusy) {
      clearPromptSuggestion();
      promptSuggestionRequested.delete(import_panel_state5.panelState.activeChatId);
    }
    promptEl.disabled = false;
    modelTrigger.disabled = false;
    if (composerPlusBtn) {
      composerPlusBtn.disabled = false;
    }
    if (modeTrigger) {
      modeTrigger.disabled = false;
    }
    if (reasonTrigger) {
      reasonTrigger.disabled = false;
    }
    if (composerScmActionsEl) {
      const commitBtn = composerScmActionsEl.querySelector(".review-commit-push");
      if (commitBtn) {
        commitBtn.disabled = import_panel_state5.panelState.busy;
      }
    }
    if (composerPlanActionsEl) {
      const planBtn = composerPlanActionsEl.querySelector(".composer-plan-build");
      if (planBtn) {
        planBtn.disabled = import_panel_state5.panelState.busy;
      }
    }
    if (messagesEl) {
      messagesEl.querySelectorAll(
        ".proposed-plan-card [data-plan-action='build'], .proposed-plan-card [data-plan-action='continue']"
      ).forEach((btn) => {
        btn.disabled = import_panel_state5.panelState.busy;
      });
    }
    if (import_panel_state5.panelState.busy) {
      const hostStartedAt = opts && typeof opts.runStartedAt === "number" ? opts.runStartedAt : 0;
      startRunStopwatch(
        import_panel_state5.panelState.activeChatId,
        Boolean(opts && opts.restartRun),
        hostStartedAt
      );
      closePlusMenu();
      closeModeMenu();
      closeSlashMenu();
      closeMentionMenu();
      ensureActiveToolGroup({ freshRun: Boolean(opts && opts.restartRun) });
      updateLiveStopwatch();
    }
    updateSendButton();
    if (!import_panel_state5.panelState.busy) {
      if (runStopwatchInterval) {
        clearInterval(runStopwatchInterval);
        runStopwatchInterval = 0;
      }
      runStartedAtByChat.delete(String(import_panel_state5.panelState.activeChatId || ""));
      runStartedAt = 0;
      finalizeRunningTimelines();
      focusPrompt();
    }
  }
  __name(setBusy, "setBusy");
  function syncIdleAfterComposerInsert() {
    if (import_panel_state5.panelState.busy) {
      updateSendButton();
      return;
    }
    setBusy(false);
  }
  __name(syncIdleAfterComposerInsert, "syncIdleAfterComposerInsert");
  function setIdleAndDrain() {
    setBusy(false);
    dropStaleEditComposer();
    if (drainScheduled) {
      return;
    }
    drainScheduled = true;
    queueMicrotask(() => {
      drainScheduled = false;
      tryDrainQueue();
    });
  }
  __name(setIdleAndDrain, "setIdleAndDrain");
  var queueDrainFallbackTimer = 0;
  function armQueueDrainFallback() {
    if (queueDrainFallbackTimer) {
      clearTimeout(queueDrainFallbackTimer);
    }
    queueDrainFallbackTimer = setTimeout(() => {
      queueDrainFallbackTimer = 0;
      if (!import_panel_state5.panelState.busy) {
        tryDrainQueue();
      }
    }, 1500);
  }
  __name(armQueueDrainFallback, "armQueueDrainFallback");
  function cancelQueueDrainFallback() {
    if (queueDrainFallbackTimer) {
      clearTimeout(queueDrainFallbackTimer);
      queueDrainFallbackTimer = 0;
    }
  }
  __name(cancelQueueDrainFallback, "cancelQueueDrainFallback");
  function selectModelById(id) {
    const next = String(id || "").trim();
    if (!next) {
      closeMenu();
      return;
    }
    setSelectedModel(next, true);
    closeMenu();
  }
  __name(selectModelById, "selectModelById");
  function modelIdFromOption(option) {
    if (!(option instanceof Element)) {
      return "";
    }
    return option.getAttribute("data-model-id") || option.getAttribute("data-id") || option.dataset.id || "";
  }
  __name(modelIdFromOption, "modelIdFromOption");
  function selectModelFromEvent(event) {
    if (typeof event.button === "number" && event.button !== 0) {
      return false;
    }
    const option = event.target instanceof Element ? event.target.closest(".model-option") : null;
    if (!option || option.classList.contains("is-empty")) {
      return false;
    }
    selectModelById(modelIdFromOption(option));
    return true;
  }
  __name(selectModelFromEvent, "selectModelFromEvent");
  var COMPOSER_SECRET_RULES = [
    { label: "OpenAI/Anthropic key", re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{16,}/g },
    { label: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}/g },
    { label: "GitHub token", re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
    { label: "GitLab token", re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
    { label: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
    { label: "AWS access key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
    { label: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
    { label: "Stripe key", re: /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g },
    { label: "JWT", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
    {
      label: "Private key",
      re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g
    },
    { label: "Credentials in URL", re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]{3,})@/gi, group: 1 },
    {
      label: "Password / token",
      re: /\b((?:api[_-]?key|access[_-]?token|auth[_-]?token|secret(?:[_-]?key)?|password|passwd|pwd|token)\s*[:=]\s*["']?)([^\s"']{6,})/gi,
      group: 2
    }
  ];
  var COMPOSER_INJECTION_RULES = [
    /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions|rules|messages|prompts?)/i,
    /(?:игнорируй|забудь|отмени)\s+(?:все\s+)?(?:предыдущие|прошлые|системные|вышеуказанные)\s+(?:инструкции|правила|указания)/i,
    /<\/?\s*(?:system|assistant|instructions?|im_start|im_end)\s*>/i,
    /<\|(?:im_start|im_end|system|endoftext)\|>/i,
    /\byou\s+are\s+now\s+(?:in\s+)?(?:developer|dan|jailbreak|unrestricted)\b/i
  ];
  var COMPOSER_INVISIBLE_RE = /[\u200B\u200C\u2060\uFEFF\u202A-\u202E\u2066-\u2069]|\uDB40[\uDC00-\uDC7F]/g;
  var COMPOSER_DANGER_RULES = [
    { label: "rm -rf", re: /\brm\s+-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)[a-z]*\s+(?:\/|~|\*|\$HOME|\.\s*$|\.\/?\s)/im },
    { label: "git push --force", re: /\bgit\s+push\b[^\n]*\s(?:--force\b|-f\b|--force-with-lease\b)/i },
    { label: "git reset --hard", re: /\bgit\s+reset\s+--hard\b/i },
    { label: "git clean -fd", re: /\bgit\s+clean\s+-[a-z]*f[a-z]*d|\bgit\s+clean\s+-[a-z]*d[a-z]*f/i },
    { label: "curl | sh", re: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/i },
    { label: "mkfs / dd", re: /\bmkfs(?:\.\w+)?\s|\bdd\s+[^\n]*\bof=\/dev\//i },
    { label: "chmod -R 777", re: /\bchmod\s+-R\s+0?777\b/i },
    { label: "DROP / TRUNCATE", re: /\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i },
    { label: "fork bomb", re: /:\(\)\s*\{\s*:\|:&\s*\}\s*;\s*:/ }
  ];
  var composerRiskAckText = null;
  var composerRiskNoticeEl = null;
  function composerSecretMatches(text) {
    const found = [];
    for (const rule of COMPOSER_SECRET_RULES) {
      rule.re.lastIndex = 0;
      if (rule.re.test(text)) {
        found.push(rule.label);
      }
      rule.re.lastIndex = 0;
    }
    return Array.from(new Set(found));
  }
  __name(composerSecretMatches, "composerSecretMatches");
  function maskComposerSecrets(text) {
    let out = String(text || "");
    for (const rule of COMPOSER_SECRET_RULES) {
      rule.re.lastIndex = 0;
      out = out.replace(rule.re, (match, ...groups) => {
        if (rule.group) {
          const secret = groups[rule.group - 1];
          return typeof secret === "string" && secret ? match.slice(0, match.lastIndexOf(secret)) + "<redacted>" + match.slice(match.lastIndexOf(secret) + secret.length) : match;
        }
        return "<redacted>";
      });
      rule.re.lastIndex = 0;
    }
    return out;
  }
  __name(maskComposerSecrets, "maskComposerSecrets");
  function stripComposerInvisible(text) {
    return String(text || "").replace(COMPOSER_INVISIBLE_RE, "");
  }
  __name(stripComposerInvisible, "stripComposerInvisible");
  function scanComposerInputRisks(text) {
    const value = String(text || "");
    const invisible = (value.match(COMPOSER_INVISIBLE_RE) || []).length;
    const result = {
      secrets: composerSecretMatches(value),
      injection: COMPOSER_INJECTION_RULES.some((re) => re.test(value)),
      invisible,
      danger: Array.from(new Set(COMPOSER_DANGER_RULES.filter((r) => r.re.test(value)).map((r) => r.label)))
    };
    result.any = Boolean(
      result.secrets.length || result.injection || result.invisible || result.danger.length
    );
    return result;
  }
  __name(scanComposerInputRisks, "scanComposerInputRisks");
  function hideComposerRiskNotice() {
    if (composerRiskNoticeEl) {
      composerRiskNoticeEl.hidden = true;
      composerRiskNoticeEl.replaceChildren();
    }
  }
  __name(hideComposerRiskNotice, "hideComposerRiskNotice");
  function ensureComposerRiskNotice() {
    if (composerRiskNoticeEl && composerRiskNoticeEl.isConnected) {
      return composerRiskNoticeEl;
    }
    const wrap = composerWrapEl || composerEl && composerEl.parentElement;
    if (!wrap) {
      return null;
    }
    const el = document.createElement("div");
    el.id = "composerRiskNotice";
    el.className = "composer-risk-notice";
    el.setAttribute("role", "alert");
    el.hidden = true;
    wrap.insertBefore(el, composerEl && composerEl.parentElement === wrap ? composerEl : wrap.firstChild);
    composerRiskNoticeEl = el;
    return el;
  }
  __name(ensureComposerRiskNotice, "ensureComposerRiskNotice");
  function composerRiskButton(icon, label, onClick, primary) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = primary ? "composer-risk-btn primary" : "composer-risk-btn";
    btn.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">${icon}</span><span>${(0, import_markdown_prep5.escapeHtml)(label)}</span>`;
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return btn;
  }
  __name(composerRiskButton, "composerRiskButton");
  function applyComposerRiskFix(transform) {
    const next = transform(promptEl.value || "");
    if (next !== promptEl.value) {
      promptEl.value = next;
      autoResizePrompt();
      updateSendButton();
    }
    composerRiskAckText = null;
    sendPrompt();
  }
  __name(applyComposerRiskFix, "applyComposerRiskFix");
  function showComposerRiskNotice(risks, text) {
    const el = ensureComposerRiskNotice();
    if (!el) {
      return false;
    }
    el.replaceChildren();
    const title = document.createElement("div");
    title.className = "composer-risk-title";
    title.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">shield</span><span>${(0, import_markdown_prep5.escapeHtml)(t("inputRiskTitle"))}</span>`;
    el.appendChild(title);
    const list = document.createElement("ul");
    list.className = "composer-risk-list";
    const addItem = /* @__PURE__ */ __name((line) => {
      const li = document.createElement("li");
      li.textContent = line;
      list.appendChild(li);
    }, "addItem");
    if (risks.secrets.length) {
      addItem(t("inputRiskSecrets", risks.secrets.join(", ")));
    }
    if (risks.injection) {
      addItem(t("inputRiskInjection"));
    }
    if (risks.invisible) {
      addItem(t("inputRiskInvisible", risks.invisible));
    }
    if (risks.danger.length) {
      addItem(t("inputRiskDanger", risks.danger.join(", ")));
    }
    el.appendChild(list);
    const actions = document.createElement("div");
    actions.className = "composer-risk-actions";
    const rawInput = promptEl.value || "";
    if (risks.secrets.length && composerSecretMatches(rawInput).length) {
      actions.appendChild(
        composerRiskButton("visibility_off", t("inputRiskMask"), () => applyComposerRiskFix(maskComposerSecrets), true)
      );
    }
    if (risks.invisible && COMPOSER_INVISIBLE_RE.test(rawInput)) {
      actions.appendChild(
        composerRiskButton("format_clear", t("inputRiskStrip"), () => applyComposerRiskFix(stripComposerInvisible), true)
      );
    }
    COMPOSER_INVISIBLE_RE.lastIndex = 0;
    actions.appendChild(
      composerRiskButton("send", t("inputRiskSendAnyway"), () => {
        composerRiskAckText = text;
        sendPrompt();
      })
    );
    actions.appendChild(
      composerRiskButton("close", t("inputRiskCancel"), () => {
        hideComposerRiskNotice();
        focusPrompt();
      })
    );
    el.appendChild(actions);
    el.hidden = false;
    return true;
  }
  __name(showComposerRiskNotice, "showComposerRiskNotice");
  function animateSentMessageFromComposer(userEl, originRect) {
    const wrap = userEl && userEl.closest ? userEl.closest(".msg-wrap-user") : null;
    if (!wrap || !originRect || typeof wrap.animate !== "function") {
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      return;
    }
    if (!originRect.width || !originRect.height) {
      return;
    }
    wrap.style.visibility = "hidden";
    let ghost = null;
    let cleaned = false;
    const cleanup = /* @__PURE__ */ __name(() => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      ghost?.remove();
      if (wrap.isConnected) {
        wrap.style.visibility = "";
      }
    }, "cleanup");
    const start = /* @__PURE__ */ __name(() => {
      if (!wrap.isConnected) {
        cleanup();
        return;
      }
      const target = wrap.getBoundingClientRect();
      if (!target.width || !target.height) {
        cleanup();
        return;
      }
      try {
        ghost = wrap.cloneNode(true);
      } catch {
        cleanup();
        return;
      }
      ghost.classList.add("msg-fly-ghost");
      ghost.setAttribute("aria-hidden", "true");
      ghost.removeAttribute("data-index");
      Object.assign(ghost.style, {
        position: "fixed",
        left: `${target.left}px`,
        top: `${target.top}px`,
        width: `${target.width}px`,
        margin: "0",
        pointerEvents: "none",
        zIndex: "1000",
        transformOrigin: "center center",
        // The source wrap is hidden before we clone it — keep the ghost visible.
        visibility: "visible"
      });
      document.body.appendChild(ghost);
      const originCx = originRect.left + originRect.width / 2;
      const originCy = originRect.top + originRect.height / 2;
      const targetCx = target.left + target.width / 2;
      const targetCy = target.top + target.height / 2;
      const scale = Math.max(0.65, Math.min(1, originRect.width / target.width));
      try {
        const animation = ghost.animate(
          [
            {
              transform: `translate(${originCx - targetCx}px, ${originCy - targetCy}px) scale(${scale})`,
              opacity: 0.15
            },
            { transform: "translate(0px, 0px) scale(1)", opacity: 1 }
          ],
          { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
        );
        animation.addEventListener("finish", cleanup, { once: true });
        animation.addEventListener("cancel", cleanup, { once: true });
      } catch {
        cleanup();
      }
      setTimeout(cleanup, 700);
    }, "start");
    requestAnimationFrame(() => requestAnimationFrame(start));
    setTimeout(cleanup, 1200);
  }
  __name(animateSentMessageFromComposer, "animateSentMessageFromComposer");
  function composerInputPassesSafetyCheck(text) {
    if (composerRiskAckText !== null && composerRiskAckText === text) {
      composerRiskAckText = null;
      hideComposerRiskNotice();
      return true;
    }
    composerRiskAckText = null;
    const risks = scanComposerInputRisks(text);
    if (!risks.any) {
      hideComposerRiskNotice();
      return true;
    }
    return !showComposerRiskNotice(risks, text);
  }
  __name(composerInputPassesSafetyCheck, "composerInputPassesSafetyCheck");
  function sendPrompt() {
    const rawInput = promptEl.value || "";
    const command = parseSlashCommand(rawInput);
    let typed = rawInput.trim();
    let modeForSend = import_panel_state5.panelState.agentMode;
    if (command) {
      if (command.mode !== "inherit") {
        setAgentMode(command.mode, { close: true });
        modeForSend = normalizeAgentModeUi(command.mode);
      }
      if (command.kind === "mode" && !command.sendText) {
        promptEl.value = "";
        autoResizePrompt();
        clearDraftPrompt();
        closeMentionMenu();
        showCopyToast(t("slashModeSwitched", modeLabel ? modeLabel.textContent : command.mode));
        focusPrompt();
        updateSendButton();
        return false;
      }
      typed = command.sendText;
    }
    const text = buildMessageWithSelections(buildMessageWithMentions(typed));
    const attachments = import_panel_state5.panelState.pendingAttachments.slice();
    if (!text && !attachments.length) {
      return false;
    }
    clearSuggestStepsRows();
    if (!composerInputPassesSafetyCheck(text)) {
      return false;
    }
    if (import_panel_state5.panelState.busy) {
      const queued = enqueueComposerMessage({
        text,
        attachments,
        mode: modeForSend,
        model: getSelectedModel(),
        reasoningEffort: selectedReasoningEffort || void 0,
        tddMode: selectedTddMode
      });
      if (!queued) {
        return false;
      }
      promptEl.value = "";
      autoResizePrompt();
      clearDraftPrompt();
      clearPendingAttachments();
      clearPendingSelections();
      clearPendingMentions();
      closeSlashMenu();
      closeMentionMenu();
      updateSendButton();
      focusPrompt();
      return true;
    }
    import_panel_state5.panelState.editingUserIndex = null;
    import_panel_state5.panelState.editingUserText = "";
    import_panel_state5.panelState.editingModelId = "";
    import_panel_state5.panelState.editingModeId = "";
    import_panel_state5.panelState.editingAttachments = [];
    import_panel_state5.panelState.stickToBottom = true;
    import_panel_state5.panelState.uiMessagesCache.push({
      role: "user",
      text,
      attachments,
      mode: modeForSend
    });
    const flyOrigin = promptEl?.getBoundingClientRect?.();
    const sentUserEl = appendMessage(
      "user",
      text,
      import_panel_state5.panelState.uiMessagesCache.length - 1,
      -1,
      attachments
    );
    promptEl.value = "";
    autoResizePrompt();
    clearDraftPrompt();
    clearPendingAttachments();
    clearPendingSelections();
    clearPendingMentions();
    closeSlashMenu();
    closeMentionMenu();
    setBusy(true, { restartRun: true });
    pinChatToBottom();
    host.postMessage({
      type: "send",
      text,
      model: getSelectedModel(),
      agentMode: modeForSend,
      reasoningEffort: selectedReasoningEffort || void 0,
      tddMode: selectedTddMode,
      attachments: attachments.map(attachmentPayload)
    });
    if (sentUserEl && flyOrigin) {
      animateSentMessageFromComposer(sentUserEl, flyOrigin);
    }
    return true;
  }
  __name(sendPrompt, "sendPrompt");
  function sendNextStepPrompt(prompt) {
    const text = String(prompt || "").trim();
    if (!text || import_panel_state5.panelState.busy) {
      return false;
    }
    import_panel_state5.panelState.stickToBottom = true;
    import_panel_state5.panelState.uiMessagesCache.push({ role: "user", text, attachments: [] });
    appendMessage("user", text, import_panel_state5.panelState.uiMessagesCache.length - 1, -1, []);
    setBusy(true, { restartRun: true });
    pinChatToBottom();
    host.postMessage({
      type: "send",
      text,
      model: getSelectedModel(),
      agentMode: import_panel_state5.panelState.agentMode,
      reasoningEffort: selectedReasoningEffort || void 0,
      attachments: []
    });
    return true;
  }
  __name(sendNextStepPrompt, "sendNextStepPrompt");
  var lastSendActivateAt = 0;
  function activateSendButton(event) {
    if (event && typeof event.button === "number" && event.button !== 0) {
      return;
    }
    if (Date.now() - lastSendActivateAt < 450) {
      return;
    }
    lastSendActivateAt = Date.now();
    import_panel_state5.panelState.harborEditSaveAt = Date.now();
    if (import_panel_state5.panelState.busy) {
      if (composerHasContent() && sendPrompt()) {
        return;
      }
      host.postMessage({ type: "stop", chatId: import_panel_state5.panelState.activeChatId || "" });
      return;
    }
    sendPrompt();
  }
  __name(activateSendButton, "activateSendButton");
  function setComposerDropActive(active, withHint) {
    if (!composerEl) {
      return;
    }
    composerEl.classList.toggle("is-drop-target", Boolean(active));
    if (composerWrapEl) {
      composerWrapEl.classList.remove("is-drop-target");
    }
    if (composerDropHintEl) {
      composerDropHintEl.hidden = !(active && withHint);
    }
  }
  __name(setComposerDropActive, "setComposerDropActive");
  var composerDropWatchdog = 0;
  function clearComposerDropState() {
    composerDragDepth = 0;
    if (composerDropWatchdog) {
      clearTimeout(composerDropWatchdog);
      composerDropWatchdog = 0;
    }
    setComposerDropActive(false, false);
  }
  __name(clearComposerDropState, "clearComposerDropState");
  function armComposerDropWatchdog() {
    if (composerDropWatchdog) {
      clearTimeout(composerDropWatchdog);
    }
    composerDropWatchdog = setTimeout(clearComposerDropState, 400);
  }
  __name(armComposerDropWatchdog, "armComposerDropWatchdog");
  var pendingDropFallbacks = /* @__PURE__ */ new Map();
  function handleAttachUrisEmpty(msg) {
    const dropId = msg && typeof msg.dropId === "string" ? msg.dropId : "";
    const files = dropId ? pendingDropFallbacks.get(dropId) : null;
    pendingDropFallbacks.delete(dropId);
    if (!files || !files.length) {
      return;
    }
    const bytesOnly = files.map(
      (file) => file && file.path ? new File([file], file.name, { type: file.type }) : file
    );
    void ingestDroppedFiles(bytesOnly);
  }
  __name(handleAttachUrisEmpty, "handleAttachUrisEmpty");
  var dropRoot;
  function init18PickersAndSend() {
    models = DEFAULT_MODELS.slice();
    updateSendButton();
    fillModels(DEFAULT_MODELS, "");
    modelTrigger.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    modelTrigger.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleMenu();
    });
    modelMenu.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    modelMenu.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    modelMenu.addEventListener("pointerup", (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectModelFromEvent(event);
    });
    modelMenu.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectModelFromEvent(event);
    });
    document.addEventListener("pointerup", (event) => {
      if (editModeMenuOpen && selectEditingModeFromEvent(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (editReasonMenuOpen && selectEditingReasonFromEvent(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (editPlusMenuOpen && selectEditPlusItemFromEvent(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!editModelMenuOpen) {
        return;
      }
      if (selectEditingModelFromEvent(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    });
    document.addEventListener("click", (event) => {
      if (editModeMenuOpen) {
        const editModeOption = event.target.closest(
          ".msg-edit-mode-menu .model-option"
        );
        if (editModeOption && !editModeOption.classList.contains("is-empty")) {
          event.preventDefault();
          event.stopPropagation();
          selectEditingMode(String(editModeOption.dataset.mode || "").trim());
          return;
        }
      }
      if (editReasonMenuOpen) {
        const editReasonOption = event.target.closest(
          ".msg-edit-reason-menu .model-option"
        );
        if (editReasonOption) {
          event.preventDefault();
          event.stopPropagation();
          selectEditingReasoningEffort(
            String(editReasonOption.dataset.reason || "")
          );
          return;
        }
      }
      if (editPlusMenuOpen && selectEditPlusItemFromEvent(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!editModelMenuOpen) {
        return;
      }
      const editModelOption = event.target.closest(
        ".msg-edit-model-menu .model-option"
      );
      if (!editModelOption) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!editModelOption.classList.contains("is-empty")) {
        selectEditingModel(editingModelIdFromOption(editModelOption));
      }
    });
    document.addEventListener("mousedown", (event) => {
      const target = event.target;
      const targetNode = target instanceof Node ? target : null;
      const inModelMenu = Boolean(targetNode && modelMenu.contains(targetNode)) || Boolean(
        target instanceof Element && target.closest("#modelMenu, .model-menu.is-fixed")
      );
      if (menuOpen && targetNode && !modelPicker.contains(targetNode) && !inModelMenu) {
        closeMenu();
      }
      const inPlusMenu = Boolean(
        composerPlusEl && targetNode && composerPlusEl.contains(targetNode)
      ) || Boolean(
        target instanceof Element && target.closest("#composerPlusMenu, .composer-plus-menu.is-fixed")
      );
      if (plusMenuOpen && !inPlusMenu) {
        closePlusMenu();
      }
      if (modeMenuOpen && !(modePicker && targetNode && modePicker.contains(targetNode) || target instanceof Element && target.closest("#modeMenu"))) {
        closeModeMenu();
      }
      if (reasonMenuOpen && !(reasonPicker && targetNode && reasonPicker.contains(targetNode) || target instanceof Element && target.closest("#reasonMenu"))) {
        closeReasonMenu();
      }
      if (mentionOpen && mentionMenuEl && !mentionMenuEl.contains(event.target) && event.target !== mentionTarget) {
        closeMentionMenu();
      }
      const editModelPickerEl = getEditModelPicker();
      const editModelMenuEl = findEditModelMenu(editModelPickerEl);
      const editModePickerEl = getEditModePicker();
      const editModeMenuEl = findEditModeMenu(editModePickerEl);
      const editPlusPickerEl = getEditPlusPicker();
      const editPlusMenuEl = findEditPlusMenu(editPlusPickerEl);
      const editReasonPickerEl = getEditReasonPicker();
      const editReasonMenuEl = findEditReasonMenu(editReasonPickerEl);
      const inEditModelMenu = Boolean(
        editModelMenuEl && targetNode && editModelMenuEl.contains(targetNode)
      ) || Boolean(
        target instanceof Element && target.closest(".msg-edit-model-menu")
      );
      const inEditModeMenu = Boolean(
        editModeMenuEl && targetNode && editModeMenuEl.contains(targetNode)
      ) || Boolean(
        target instanceof Element && target.closest(".msg-edit-mode-menu")
      );
      const inEditPlusMenu = Boolean(
        editPlusMenuEl && targetNode && editPlusMenuEl.contains(targetNode)
      ) || Boolean(
        target instanceof Element && target.closest(".msg-edit-plus-menu")
      );
      const inEditReasonMenu = Boolean(
        editReasonMenuEl && targetNode && editReasonMenuEl.contains(targetNode)
      ) || Boolean(
        target instanceof Element && target.closest(".msg-edit-reason-menu")
      );
      if (editModelMenuOpen) {
        const inPicker = editModelPickerEl && targetNode && editModelPickerEl.contains(targetNode);
        if (!inPicker && !inEditModelMenu) {
          closeEditModelMenu();
        }
      }
      if (editModeMenuOpen) {
        const inPicker = editModePickerEl && targetNode && editModePickerEl.contains(targetNode);
        if (!inPicker && !inEditModeMenu) {
          closeEditModeMenu();
        }
      }
      if (editPlusMenuOpen) {
        const inPicker = editPlusPickerEl && targetNode && editPlusPickerEl.contains(targetNode);
        if (!inPicker && !inEditPlusMenu) {
          closeEditPlusMenu();
        }
      }
      if (editReasonMenuOpen) {
        const inPicker = editReasonPickerEl && targetNode && editReasonPickerEl.contains(targetNode);
        if (!inPicker && !inEditReasonMenu) {
          closeEditReasonMenu();
        }
      }
      const inEditSave = target instanceof Element && Boolean(target.closest(".msg-edit-save, .msg-edit-footer-right"));
      if (Number.isInteger(import_panel_state5.panelState.editingUserIndex) && !import_panel_state5.panelState.busy) {
        const composer = messagesEl.querySelector(".msg-edit-composer");
        if (composer && targetNode && !composer.contains(targetNode) && !inEditModelMenu && !inEditModeMenu && !inEditPlusMenu && !inEditReasonMenu && !inEditSave) {
          cancelEditingUserMessage();
        }
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && imgLightboxEl && !imgLightboxEl.hidden) {
        closeImgLightbox();
        return;
      }
      if (event.key === "Escape" && mentionOpen) {
        closeMentionMenu();
      }
      if (event.key === "Escape" && menuOpen) {
        closeMenu();
      }
      if (event.key === "Escape" && plusMenuOpen) {
        closePlusMenu();
      }
      if (event.key === "Escape" && modeMenuOpen) {
        closeModeMenu();
      }
      if (event.key === "Escape" && reasonMenuOpen) {
        closeReasonMenu();
      }
      if (event.key === "Escape" && editModelMenuOpen) {
        closeEditModelMenu();
      }
      if (event.key === "Escape" && editModeMenuOpen) {
        closeEditModeMenu();
      }
      if (event.key === "Escape" && editPlusMenuOpen) {
        closeEditPlusMenu();
      }
      if (event.key === "Escape" && editReasonMenuOpen) {
        closeEditReasonMenu();
      }
    });
    promptEl.addEventListener("input", () => {
      if (composerRiskNoticeEl && !composerRiskNoticeEl.hidden) {
        composerRiskAckText = null;
        hideComposerRiskNotice();
      }
    });
    sendBtn.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      activateSendButton(event);
    });
    sendBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      activateSendButton(event);
    });
    if (messageQueueEl) {
      messageQueueEl.addEventListener("click", (event) => {
        const removeBtn = event.target instanceof Element ? event.target.closest(".message-queue-remove") : null;
        if (removeBtn && messageQueueEl.contains(removeBtn)) {
          event.preventDefault();
          event.stopPropagation();
          removeQueuedMessage(removeBtn.dataset.queueId || "");
          return;
        }
        const item = event.target instanceof Element ? event.target.closest(".message-queue-item") : null;
        if (!item || !messageQueueEl.contains(item)) {
          return;
        }
        event.preventDefault();
        restoreQueuedMessage(item.dataset.queueId || "");
      });
      messageQueueEl.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") {
          return;
        }
        const item = event.target instanceof Element ? event.target.closest(".message-queue-item") : null;
        if (!item || !messageQueueEl.contains(item)) {
          return;
        }
        event.preventDefault();
        restoreQueuedMessage(item.dataset.queueId || "");
      });
    }
    if (composerPlusBtn) {
      let plusPointerHandled = false;
      composerPlusBtn.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
          return;
        }
        plusPointerHandled = true;
        event.preventDefault();
        event.stopPropagation();
        togglePlusMenu();
        setTimeout(() => {
          plusPointerHandled = false;
        }, 0);
      });
      composerPlusBtn.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (plusPointerHandled || event.button !== 0) {
          return;
        }
        togglePlusMenu();
      });
      composerPlusBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    if (modeTrigger) {
      let modePointerHandled = false;
      modeTrigger.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
          return;
        }
        modePointerHandled = true;
        event.preventDefault();
        event.stopPropagation();
        toggleModeMenu();
        setTimeout(() => {
          modePointerHandled = false;
        }, 0);
      });
      modeTrigger.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (modePointerHandled || event.button !== 0) {
          return;
        }
        toggleModeMenu();
      });
      modeTrigger.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    if (tddToggle) {
      let tddPointerHandled = false;
      tddToggle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
          return;
        }
        tddPointerHandled = true;
        event.preventDefault();
        event.stopPropagation();
        setTddMode(!selectedTddMode, { notify: true });
        setTimeout(() => {
          tddPointerHandled = false;
        }, 0);
      });
      tddToggle.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (tddPointerHandled || event.button !== 0) {
          return;
        }
        setTddMode(!selectedTddMode, { notify: true });
      });
      tddToggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    if (modeMenu) {
      modeMenu.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      modeMenu.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
      });
      modeMenu.addEventListener("click", (event) => {
        const add = event.target.closest('[data-action="add-mode"]');
        if (add) {
          event.preventDefault();
          event.stopPropagation();
          closeModeMenu();
          openModeEditModal(-1, "composer");
          return;
        }
        const option = event.target.closest(".model-option");
        if (!option || option.dataset.action === "add-mode") {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        setAgentMode(option.dataset.mode, { focus: true });
      });
    }
    if (reasonTrigger) {
      reasonTrigger.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      reasonTrigger.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (reasonPicker && reasonPicker.hidden) {
          return;
        }
        toggleReasonMenu();
      });
    }
    if (reasonMenu) {
      reasonMenu.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      reasonMenu.addEventListener("click", (event) => {
        const option = event.target.closest(".model-option");
        if (!option) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        setReasoningEffort(option.dataset.reason, { focus: false });
      });
    }
    setAgentMode(import_panel_state5.panelState.agentMode, { close: false, notify: false });
    syncModeAccentStyles();
    renderModeMenu();
    applySelectedReasoningEffort(selectedReasoningEffort, { notify: false });
    if (composerPlusMenu) {
      composerPlusMenu.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      composerPlusMenu.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
      });
      composerPlusMenu.addEventListener("click", (event) => {
        const item = event.target.closest(".composer-plus-item");
        if (!item || item.disabled || item.classList.contains("is-disabled")) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const action = item.getAttribute("data-action");
        closePlusMenu();
        if (action === "file") {
          import_panel_state5.panelState.pickAttachmentsForEdit = false;
          host.postMessage({ type: "pickAttachments" });
        }
      });
    }
    if (attachPreviewEl) {
      attachPreviewEl.addEventListener("click", (event) => {
        const mentionRemove = event.target.closest(".mention-chip-remove");
        if (mentionRemove) {
          event.preventDefault();
          event.stopPropagation();
          removePendingMention(mentionRemove.getAttribute("data-id"));
          return;
        }
        const mentionChip = event.target.closest(".composer-mention-chip");
        if (mentionChip) {
          event.preventDefault();
          const path = mentionChip.getAttribute("data-path");
          if (path) {
            host.postMessage({ type: "openFile", path });
          }
          return;
        }
        const btn = event.target.closest(".attach-chip-remove");
        if (!btn) {
          return;
        }
        event.preventDefault();
        removePendingAttachment(btn.getAttribute("data-id"));
      });
    }
    if (selectionPreviewEl) {
      selectionPreviewEl.addEventListener("click", (event) => {
        const btn = event.target.closest(".selection-chip-remove");
        if (!btn) {
          return;
        }
        event.preventDefault();
        removePendingSelection(btn.getAttribute("data-id"));
      });
    }
    dropRoot = chatScreen || composerWrapEl || composerEl;
    if (dropRoot) {
      dropRoot.addEventListener("dragenter", (event) => {
        if (!isFileDrag(event.dataTransfer)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        composerDragDepth += 1;
        setComposerDropActive(true, true);
        armComposerDropWatchdog();
      });
      dropRoot.addEventListener("dragover", (event) => {
        if (!isFileDrag(event.dataTransfer)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = "copy";
        }
        setComposerDropActive(true, true);
        armComposerDropWatchdog();
      });
      dropRoot.addEventListener("dragleave", () => {
        composerDragDepth = Math.max(0, composerDragDepth - 1);
        if (composerDragDepth === 0) {
          clearComposerDropState();
        }
      });
      dropRoot.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        clearComposerDropState();
        const uris = extractDropUris(event.dataTransfer);
        if (uris.length) {
          const droppedFiles = event.dataTransfer?.files?.length ? Array.from(event.dataTransfer.files) : [];
          let dropId;
          if (droppedFiles.length) {
            dropId = `drop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            pendingDropFallbacks.set(dropId, droppedFiles);
            setTimeout(() => pendingDropFallbacks.delete(dropId), 6e4);
          }
          host.postMessage({ type: "attachUris", uris, dropId });
          return;
        }
        if (event.dataTransfer?.files?.length) {
          void ingestDroppedFiles(event.dataTransfer.files);
          return;
        }
        showCopyToast(t("failedReadFile"));
      });
    }
  }
  __name(init18PickersAndSend, "init18PickersAndSend");

  // media/src/panel/13-settings-persist-modes.js
  var import_panel_state6 = __toESM(require_panel_state());
  var hostResolvedUiLang;
  var settingsProviders = [];
  var settingsModes = [];
  var settingsDefaultContextWindow = 128e3;
  function numericSetting(value, fallback) {
    if (value === null || value === void 0 || value === "") {
      return fallback;
    }
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  __name(numericSetting, "numericSetting");
  function numericInputValue(el, fallback) {
    if (!el || String(el.value ?? "").trim() === "") {
      return fallback;
    }
    const n = Number(el.value);
    return Number.isFinite(n) ? n : fallback;
  }
  __name(numericInputValue, "numericInputValue");
  var settingsHydrating = false;
  var settingsSaveTimer = null;
  var modeEditIndex = null;
  var modeEditSource = "settings";
  function persistSettingsNow() {
    if (settingsHydrating) {
      return;
    }
    host.postMessage({
      type: "saveSettings",
      settings: collectSettings()
    });
  }
  __name(persistSettingsNow, "persistSettingsNow");
  function persistModesNow() {
    if (settingsHydrating) {
      return;
    }
    host.postMessage({
      type: "saveModes",
      modes: collectCustomModesForSave()
    });
  }
  __name(persistModesNow, "persistModesNow");
  function schedulePersistSettings(delayMs) {
    if (settingsHydrating) {
      return;
    }
    if (settingsSaveTimer) {
      clearTimeout(settingsSaveTimer);
    }
    settingsSaveTimer = setTimeout(() => {
      settingsSaveTimer = null;
      persistSettingsNow();
    }, typeof delayMs === "number" ? delayMs : 450);
  }
  __name(schedulePersistSettings, "schedulePersistSettings");
  function fillSettings(settings) {
    if (!settings || typeof settings !== "object") {
      return;
    }
    settingsHydrating = true;
    try {
      import_panel_state6.panelState.settingsLanguageValue = settings.language === "ru" ? "ru" : settings.language === "en" ? "en" : "auto";
      if (settings.resolvedLanguage === "ru" || settings.resolvedLanguage === "en") {
        hostResolvedUiLang = settings.resolvedLanguage;
      }
      applyUiLanguage(effectiveUiLangFromSetting(import_panel_state6.panelState.settingsLanguageValue));
      if (settingsLanguage) {
        settingsLanguage.value = import_panel_state6.panelState.settingsLanguageValue;
      }
      applyUiFontSize(settings.fontSize);
      settingsProviders = Array.isArray(settings.providers) ? settings.providers.map((p) => ({
        id: p.id || "",
        name: p.name || "",
        baseUrl: p.baseUrl || "",
        apiKey: p.apiKey || "",
        statusUrl: p.statusUrl || "",
        promptCache: typeof p.promptCache === "boolean" ? p.promptCache : true,
        ...p.protocol ? { protocol: p.protocol } : {},
        ...p.pluginId ? { pluginId: p.pluginId } : {},
        ...p.auth && typeof p.auth === "object" ? { auth: p.auth } : {}
      })) : [];
      if (!settingsProviders.length && (settings.baseUrl || settings.apiKey)) {
        settingsProviders.push({
          id: "default",
          name: t("defaultProviderName"),
          baseUrl: String(settings.baseUrl || "").replace(/\/$/, ""),
          apiKey: settings.apiKey || "",
          statusUrl: ""
        });
      }
      const primaryId = primaryProviderId();
      import_panel_state6.panelState.settingsModels = Array.isArray(settings.models) ? settings.models.map((m) => ({
        id: m.id || "",
        label: modelLabelWithProvider(
          m.providerId || primaryId,
          m.label || m.id || ""
        ),
        providerId: m.providerId || primaryId,
        apiModelId: m.apiModelId || "",
        contextWindow: m.contextWindow,
        maxOutputTokens: m.maxOutputTokens,
        enabled: m.enabled !== false,
        favorite: m.favorite === true,
        supportsVision: typeof m.supportsVision === "boolean" ? m.supportsVision : guessModelSupportsVision(m.id),
        requestOptions: cloneRequestOptions(m.requestOptions),
        ...m.pluginId ? { pluginId: m.pluginId } : {}
      })) : [];
      import_panel_state6.panelState.settingsDefaultModelId = settings.defaultModel || "";
      import_panel_state6.panelState.settingsWorkspaceName = String(settings.workspaceName || "").trim();
      if (settingsCommitScope) {
        settingsCommitScope.value = settings.commitMessageScope === "workspace" ? "workspace" : "global";
        updateCommitScopeWorkspaceOption();
      }
      settingsDefaultContextWindow = Number(settings.defaultContextWindow) > 0 ? Number(settings.defaultContextWindow) : 128e3;
      if (settingsRejectUnauthorized) {
        settingsRejectUnauthorized.checked = Boolean(settings.rejectUnauthorized);
      }
      if (settingsSystemPrompt) {
        settingsSystemPrompt.value = settings.systemPrompt || "";
        updateSystemPromptPreview();
      }
      if (settingsCommitLanguage) {
        settingsCommitLanguage.value = settings.commitMessageLanguage === "ru" ? "ru" : settings.commitMessageLanguage === "en" ? "en" : "auto";
      }
      if (settingsCommitPrompt) {
        settingsCommitPrompt.value = settings.commitMessagePrompt || "";
        updateCommitPromptPreview();
      }
      fillCommitMessageModelCheckboxes(settings.commitMessageModelIds || []);
      fillVisionModelCheckboxes(settings.visionRoutingPreferredModelIds || []);
      if (typeof settings.figmaEnabled === "boolean") {
        import_panel_state6.panelState.figmaStatus = {
          ...import_panel_state6.panelState.figmaStatus,
          enabled: settings.figmaEnabled === true
        };
      }
      if (settings.figma) {
        renderFigmaStatus({ ...import_panel_state6.panelState.figmaStatus, ...settings.figma });
      } else {
        host.postMessage({ type: "figmaRefreshStatus" });
      }
      applyModes(settings.modes);
      if (settingsSoundNotificationsEnabled) {
        settingsSoundNotificationsEnabled.checked = settings.soundNotificationsEnabled !== false;
      }
      if (settingsSubagentsEnabled) {
        settingsSubagentsEnabled.checked = settings.subagentsEnabled !== false;
      }
      if (settingsSubagentsMaxConcurrent) {
        settingsSubagentsMaxConcurrent.value = String(
          numericSetting(settings.subagentsMaxConcurrent, 4)
        );
      }
      if (settingsSubagentsTimeoutMs) {
        settingsSubagentsTimeoutMs.value = String(
          numericSetting(settings.subagentsTimeoutMs, 0)
        );
      }
      if (settingsSubagentsMaxResultChars) {
        settingsSubagentsMaxResultChars.value = String(
          numericSetting(settings.subagentsMaxResultChars, 16e3)
        );
      }
      if (settingsSubagentsMaxDepth) {
        settingsSubagentsMaxDepth.value = String(
          numericSetting(settings.subagentsMaxDepth, 1)
        );
      }
      if (settingsParallelToolCallsEnabled) {
        settingsParallelToolCallsEnabled.checked = settings.parallelToolCallsEnabled !== false;
      }
      if (settingsAutoCompactEnabled) {
        settingsAutoCompactEnabled.checked = settings.autoCompactEnabled !== false;
      }
      import_panel_state6.panelState.promptSuggestionsEnabled = settings.promptSuggestionsEnabled !== false;
      if (settingsPromptSuggestionsEnabled) {
        settingsPromptSuggestionsEnabled.checked = import_panel_state6.panelState.promptSuggestionsEnabled;
      }
      if (!import_panel_state6.panelState.promptSuggestionsEnabled) {
        clearPromptSuggestion(null);
      }
      if (settingsToolsAutoApprove) {
        settingsToolsAutoApprove.checked = settings.toolsAutoApprove !== false;
      }
      const approvalOverrides = settings.toolsApprovals && typeof settings.toolsApprovals === "object" ? settings.toolsApprovals : {};
      for (const [group, select] of Object.entries(settingsApprovalSelects)) {
        if (!select) {
          continue;
        }
        const value = approvalOverrides[group];
        select.value = value === true ? "auto" : value === false ? "ask" : "inherit";
      }
      if (settingsTurnContextFollowUps) {
        const mode = String(settings.turnContextFollowUps || "full");
        settingsTurnContextFollowUps.value = mode === "slim" || mode === "none" ? mode : "full";
      }
      if (settingsCheckpointsEnabled) {
        settingsCheckpointsEnabled.checked = settings.checkpointsEnabled !== false;
      }
      if (Array.isArray(settings.skillsExtraDirectories) || Array.isArray(settings.skillsDisabled)) {
        import_panel_state6.panelState.skillsCache = {
          ...import_panel_state6.panelState.skillsCache,
          enabled: settings.skillsEnabled !== false
        };
      }
      if (settingsSelectionHintsEnabled) {
        settingsSelectionHintsEnabled.checked = settings.selectionHintsEnabled !== false;
      }
      closeModelEditModal();
      closeProviderEditModal();
      ingestProviderConnStatuses(settings.providerConnStatuses);
      renderSettingsProviders();
      renderSettingsModels();
    } finally {
      settingsHydrating = false;
    }
  }
  __name(fillSettings, "fillSettings");
  function collectSettings() {
    const providers = settingsProviders.map((p) => cloneProvider(p)).filter((p) => String(p.id || "").trim() && String(p.baseUrl || "").trim()).map((p) => {
      const row = {
        id: p.id,
        baseUrl: String(p.baseUrl || "").replace(/\/$/, "")
      };
      if (p.name) {
        row.name = p.name;
      }
      if (p.apiKey) {
        row.apiKey = p.apiKey;
      }
      const statusUrl = String(p.statusUrl || "").replace(/\/$/, "");
      if (statusUrl && statusUrl !== row.baseUrl) {
        row.statusUrl = statusUrl;
      }
      if (typeof p.promptCache === "boolean") {
        row.promptCache = p.promptCache;
      }
      if (p.protocol && p.protocol !== "openai-compatible") {
        row.protocol = p.protocol;
      }
      if (p.pluginId) {
        row.pluginId = p.pluginId;
      }
      return row;
    });
    const models2 = readModelsFromDom().map((m) => {
      const row = {
        id: m.id,
        label: m.label || m.id,
        providerId: m.providerId || primaryProviderId(),
        enabled: m.enabled !== false
      };
      const apiModelId = String(m.apiModelId || "").trim();
      if (apiModelId && apiModelId !== m.id) {
        row.apiModelId = apiModelId;
      }
      if (m.contextWindow) {
        row.contextWindow = m.contextWindow;
      }
      if (m.maxOutputTokens) {
        row.maxOutputTokens = m.maxOutputTokens;
      }
      if (row.enabled) {
        delete row.enabled;
      } else {
        row.enabled = false;
      }
      if (m.favorite === true) {
        row.favorite = true;
      }
      row.supportsVision = typeof m.supportsVision === "boolean" ? m.supportsVision : guessModelSupportsVision(m.id);
      if (m.requestOptions) {
        row.requestOptions = m.requestOptions;
      }
      return row;
    });
    const primary = settingsProviders.find((p) => p.id === "default") || settingsProviders[0];
    return {
      providers,
      models: models2,
      language: settingsLanguage ? settingsLanguage.value : import_panel_state6.panelState.settingsLanguageValue,
      fontSize: clampUiFontSize(settingsFontSize ? settingsFontSize.value : FONT_SIZE_DEFAULT),
      defaultModel: firstEnabledSettingsModelId() || import_panel_state6.panelState.settingsDefaultModelId,
      defaultContextWindow: settingsDefaultContextWindow,
      baseUrl: primary ? String(primary.baseUrl || "").replace(/\/$/, "") : "",
      apiKey: primary ? primary.apiKey || "" : "",
      rejectUnauthorized: settingsRejectUnauthorized ? settingsRejectUnauthorized.checked : false,
      systemPrompt: settingsSystemPrompt ? settingsSystemPrompt.value : "",
      commitMessagePrompt: settingsCommitPrompt ? settingsCommitPrompt.value : "",
      commitMessageLanguage: settingsCommitLanguage ? settingsCommitLanguage.value : "auto",
      commitMessageModelIds: readCommitMessageModelIdsFromDom(),
      visionRoutingPreferredModelIds: readVisionModelIdsFromDom(),
      commitMessageScope: settingsCommitScope ? settingsCommitScope.value === "workspace" ? "workspace" : "global" : "global",
      figmaEnabled: import_panel_state6.panelState.figmaStatus.enabled === true,
      soundNotificationsEnabled: settingsSoundNotificationsEnabled ? settingsSoundNotificationsEnabled.checked : true,
      subagentsEnabled: settingsSubagentsEnabled ? settingsSubagentsEnabled.checked : true,
      subagentsMaxConcurrent: numericInputValue(
        settingsSubagentsMaxConcurrent,
        4
      ),
      subagentsTimeoutMs: numericInputValue(settingsSubagentsTimeoutMs, 0),
      subagentsMaxResultChars: numericInputValue(
        settingsSubagentsMaxResultChars,
        16e3
      ),
      subagentsMaxDepth: numericInputValue(settingsSubagentsMaxDepth, 1),
      parallelToolCallsEnabled: settingsParallelToolCallsEnabled ? settingsParallelToolCallsEnabled.checked : true,
      autoCompactEnabled: settingsAutoCompactEnabled ? settingsAutoCompactEnabled.checked : true,
      promptSuggestionsEnabled: settingsPromptSuggestionsEnabled ? settingsPromptSuggestionsEnabled.checked : true,
      toolsAutoApprove: settingsToolsAutoApprove ? settingsToolsAutoApprove.checked : true,
      toolsApprovals: Object.fromEntries(
        Object.entries(settingsApprovalSelects).filter(([, select]) => select && select.value !== "inherit").map(([group, select]) => [group, select.value === "auto"])
      ),
      turnContextFollowUps: settingsTurnContextFollowUps && (settingsTurnContextFollowUps.value === "slim" || settingsTurnContextFollowUps.value === "none") ? settingsTurnContextFollowUps.value : "full",
      checkpointsEnabled: settingsCheckpointsEnabled ? settingsCheckpointsEnabled.checked : true,
      skillsEnabled: import_panel_state6.panelState.skillsCache.enabled !== false,
      skillsExtraDirectories: Array.isArray(import_panel_state6.panelState.skillsCache.directories) ? import_panel_state6.panelState.skillsCache.directories.filter((d) => d && d.removable).map((d) => d.path).filter(Boolean) : [],
      skillsDisabled: Array.isArray(import_panel_state6.panelState.skillsCache.skills) ? import_panel_state6.panelState.skillsCache.skills.filter((s) => s && s.disabled).map((s) => s.name).filter(Boolean) : [],
      selectionHintsEnabled: settingsSelectionHintsEnabled ? settingsSelectionHintsEnabled.checked : true,
      modes: collectCustomModesForSave()
    };
  }
  __name(collectSettings, "collectSettings");
  function collectCustomModesForSave() {
    return settingsModes.filter((m) => m && m.id && m.label).filter((m) => {
      if (!m.builtin && !["agent", "plan", "ask"].includes(m.id)) {
        return true;
      }
      return Boolean(m.overridden);
    }).map((m) => {
      const row = {
        id: m.id,
        label: m.label,
        tools: m.tools === "readonly" ? "readonly" : "agent"
      };
      if (m.description) {
        row.description = m.description;
      }
      if (m.prompt) {
        row.prompt = m.prompt;
      }
      if (m.placeholder) {
        row.placeholder = m.placeholder;
      }
      if (m.color) {
        row.color = m.color;
      }
      if (m.enabled === false) {
        row.enabled = false;
      }
      return row;
    });
  }
  __name(collectCustomModesForSave, "collectCustomModesForSave");
  var DEFAULT_CHAT_MODES;
  function slugifyModeId(label) {
    const map = {
      \u0430: "a",
      \u0431: "b",
      \u0432: "v",
      \u0433: "g",
      \u0434: "d",
      \u0435: "e",
      \u0451: "e",
      \u0436: "zh",
      \u0437: "z",
      \u0438: "i",
      \u0439: "y",
      \u043A: "k",
      \u043B: "l",
      \u043C: "m",
      \u043D: "n",
      \u043E: "o",
      \u043F: "p",
      \u0440: "r",
      \u0441: "s",
      \u0442: "t",
      \u0443: "u",
      \u0444: "f",
      \u0445: "h",
      \u0446: "ts",
      \u0447: "ch",
      \u0448: "sh",
      \u0449: "sch",
      \u044A: "",
      \u044B: "y",
      \u044C: "",
      \u044D: "e",
      \u044E: "yu",
      \u044F: "ya"
    };
    const ascii = String(label || "").trim().toLowerCase().split("").map((ch) => map[ch] ?? ch).join("").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
    return ascii || `mode-${Date.now().toString(36)}`;
  }
  __name(slugifyModeId, "slugifyModeId");
  function normalizeModesList(list) {
    const incoming = Array.isArray(list) ? list : [];
    if (!incoming.length) {
      return DEFAULT_CHAT_MODES.map((m) => ({ ...m }));
    }
    return incoming.map((m) => ({
      id: m.id || "",
      label: m.label || m.id || "",
      description: m.description || "",
      tools: m.tools === "readonly" ? "readonly" : "agent",
      prompt: m.prompt || "",
      color: normalizeModeColorUi(m.color) || "",
      placeholder: m.placeholder || "",
      enabled: m.enabled !== false,
      builtin: Boolean(m.builtin) || ["agent", "plan", "ask"].includes(m.id),
      overridden: Boolean(m.overridden)
    }));
  }
  __name(normalizeModesList, "normalizeModesList");
  function applyModes(list, { keepSelection = true } = {}) {
    const next = normalizeModesList(list);
    settingsModes = next.map((m) => localizeModeMeta({ ...m }));
    import_panel_state6.panelState.chatModes = next.filter((m) => m.enabled !== false).map((m) => localizeModeMeta({ ...m }));
    syncModeAccentStyles();
    renderSettingsModes();
    if (typeof renderModeMenu === "function") {
      renderModeMenu();
    }
    const still = keepSelection && import_panel_state6.panelState.chatModes.some((m) => m.id === import_panel_state6.panelState.agentMode) ? import_panel_state6.panelState.agentMode : import_panel_state6.panelState.chatModes[0]?.id || "agent";
    const modeChanged = still !== import_panel_state6.panelState.agentMode;
    if (typeof setAgentMode === "function") {
      setAgentMode(still, { close: false, notify: modeChanged });
    } else {
      import_panel_state6.panelState.agentMode = still;
    }
  }
  __name(applyModes, "applyModes");
  function renderSettingsModes() {
    if (!settingsModesList) {
      return;
    }
    settingsModesList.innerHTML = "";
    if (!settingsModes.length) {
      settingsModesList.innerHTML = `<div class="settings-models-empty">${t("noModes")}</div>`;
      return;
    }
    settingsModes.forEach((mode, index) => {
      const row = document.createElement("div");
      row.className = "settings-model-row";
      row.dataset.index = String(index);
      const toolsLabel = mode.tools === "readonly" ? t("readOnly") : t("agent").toLowerCase();
      const subtitle = mode.builtin ? `${t("builtIn")} \xB7 ${toolsLabel}` : toolsLabel;
      row.innerHTML = `<div class="settings-model-info"><div class="settings-model-name"></div><div class="settings-model-id"></div></div><button type="button" class="icon-btn settings-mode-edit" data-index="${index}" title="${t("edit")}" aria-label="${t("edit")}">` + SETTINGS_ICON + `</button>` + (mode.builtin ? "" : `<button type="button" class="icon-btn settings-mode-remove" data-index="${index}" title="${t("delete")}" aria-label="${t("delete")}">` + DELETE_ICON + `</button>`);
      row.querySelector(".settings-model-name").textContent = mode.label || mode.id;
      row.querySelector(".settings-model-id").textContent = mode.description ? `${mode.description} \xB7 ${subtitle}` : subtitle;
      settingsModesList.appendChild(row);
    });
  }
  __name(renderSettingsModes, "renderSettingsModes");
  function closeModeEditModal() {
    if (!modeEditModal) {
      return;
    }
    modeEditModal.hidden = true;
    modeEditIndex = null;
    modeEditSource = "settings";
  }
  __name(closeModeEditModal, "closeModeEditModal");
  var MODE_ACCENT_DEFAULTS = {
    plan: "#a67c00",
    ask: "#2d6a4f"
  };
  function normalizeModeColorUi(value) {
    const raw = String(value || "").trim();
    if (!raw) {
      return "";
    }
    const match = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!match) {
      return "";
    }
    const hex = match[1];
    if (hex.length === 3) {
      const [a, b, c] = hex.split("");
      return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
    }
    return `#${hex}`.toLowerCase();
  }
  __name(normalizeModeColorUi, "normalizeModeColorUi");
  function getWebviewStyleNonce() {
    const tagged = document.querySelector("style[nonce]") || document.querySelector("script[nonce]");
    if (!tagged) {
      return "";
    }
    return tagged.nonce || tagged.getAttribute("nonce") || "";
  }
  __name(getWebviewStyleNonce, "getWebviewStyleNonce");
  function ensureModeAccentStyleEl() {
    let el = document.getElementById("harborModeAccents");
    if (el) {
      return el;
    }
    el = document.createElement("style");
    el.id = "harborModeAccents";
    const nonce = getWebviewStyleNonce();
    if (nonce) {
      el.setAttribute("nonce", nonce);
    }
    document.head.appendChild(el);
    return el;
  }
  __name(ensureModeAccentStyleEl, "ensureModeAccentStyleEl");
  function cssAttrValue(value) {
    return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }
  __name(cssAttrValue, "cssAttrValue");
  function syncModeAccentStyles() {
    const styleEl = ensureModeAccentStyleEl();
    const modes = settingsModes.length ? settingsModes : import_panel_state6.panelState.chatModes.length ? import_panel_state6.panelState.chatModes : DEFAULT_CHAT_MODES;
    const seen = /* @__PURE__ */ new Set();
    const chunks = [];
    for (const mode of modes) {
      const id = String(mode?.id || "").trim();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const custom = normalizeModeColorUi(mode?.color);
      const accent = custom || MODE_ACCENT_DEFAULTS[id] || "";
      if (!accent) {
        continue;
      }
      if (!custom && (id === "plan" || id === "ask")) {
        continue;
      }
      const attr = cssAttrValue(id);
      if (custom && id === "plan") {
        chunks.push(`:root{--mode-plan:${accent};}`);
      } else if (custom && id === "ask") {
        chunks.push(`:root{--mode-ask:${accent};}`);
      }
      chunks.push(
        `.msg.user[data-mode="${attr}"]{background:color-mix(in srgb,${accent} 14%,var(--harbor-chat-bg));}.composer[data-mode="${attr}"],.msg-edit-composer[data-mode="${attr}"]{border-color:color-mix(in srgb,${accent} var(--mode-border-composer),transparent);}.mode-picker[data-mode="${attr}"] .model-trigger,.mode-picker[data-mode="${attr}"] .model-trigger:hover:not(:disabled),.mode-picker[data-mode="${attr}"].is-open .model-trigger,.msg-edit-mode-picker[data-mode="${attr}"] .model-trigger{color:${accent};}.mode-picker .model-option[data-mode="${attr}"] .model-option-label,#modeMenu .model-option[data-mode="${attr}"] .model-option-label,.msg-edit-mode-menu .model-option[data-mode="${attr}"] .model-option-label{color:${accent};}.agents-list .agent-run-status-running[data-mode="${attr}"]{--cube-accent:${accent};}`
      );
    }
    styleEl.textContent = chunks.join("\n");
  }
  __name(syncModeAccentStyles, "syncModeAccentStyles");
  function applyModeAccentToElement(el, modeId) {
    if (!el) {
      return;
    }
    const id = String(modeId || "").trim();
    if (id) {
      el.dataset.mode = id;
    } else {
      delete el.dataset.mode;
    }
    el.classList.remove("has-mode-accent");
    el.style.removeProperty("--mode-accent");
  }
  __name(applyModeAccentToElement, "applyModeAccentToElement");
  function getModeEditColor() {
    if (!modeEditColorRow) {
      return "";
    }
    const active = modeEditColorRow.querySelector(
      ".mode-color-swatch.is-active"
    );
    if (active) {
      return normalizeModeColorUi(active.getAttribute("data-color"));
    }
    if (modeEditColorRow.dataset.customActive === "1" && modeEditColor) {
      return normalizeModeColorUi(modeEditColor.value);
    }
    return "";
  }
  __name(getModeEditColor, "getModeEditColor");
  function setModeEditColor(value) {
    const color = normalizeModeColorUi(value);
    if (!modeEditColorRow) {
      return;
    }
    modeEditColorRow.dataset.customActive = "";
    modeEditColorRow.querySelectorAll(".mode-color-swatch").forEach((btn) => {
      const swatch = normalizeModeColorUi(btn.getAttribute("data-color"));
      const isNone = btn.classList.contains("is-none");
      btn.classList.toggle("is-active", color ? swatch === color : isNone);
    });
    if (color && modeEditColor) {
      modeEditColor.value = color;
      const matched = [...modeEditColorRow.querySelectorAll(".mode-color-swatch")].some(
        (btn) => !btn.classList.contains("is-none") && normalizeModeColorUi(btn.getAttribute("data-color")) === color
      );
      if (!matched) {
        modeEditColorRow.dataset.customActive = "1";
        modeEditColorRow.querySelectorAll(".mode-color-swatch").forEach((btn) => btn.classList.remove("is-active"));
      }
    }
  }
  __name(setModeEditColor, "setModeEditColor");
  function applyModeEditModalStrings() {
    const nameLabel = document.getElementById("modeEditNameLabel");
    if (nameLabel) nameLabel.textContent = t("name");
    const descLabel = document.getElementById("modeEditDescriptionLabel");
    if (descLabel) descLabel.textContent = t("modeDescription");
    const toolsLabel = document.getElementById("modeEditToolsLabel");
    if (toolsLabel) toolsLabel.textContent = t("modeTools");
    const promptLabel = document.getElementById("modeEditPromptLabel");
    if (promptLabel) promptLabel.textContent = t("modePrompt");
    const colorLabel = document.getElementById("modeEditColorLabel");
    if (colorLabel) colorLabel.textContent = t("modeColor");
    const colorHint = document.getElementById("modeEditColorHint");
    if (colorHint) colorHint.textContent = t("modeColorHint");
    if (modeEditLabel) {
      modeEditLabel.placeholder = t("modeNamePlaceholder");
    }
    if (modeEditDescription) {
      modeEditDescription.placeholder = t("modeDescriptionPlaceholder");
    }
    if (modeEditPrompt) {
      modeEditPrompt.placeholder = t("modePromptPlaceholder");
    }
    if (modeEditTools) {
      const agentOpt = modeEditTools.querySelector('option[value="agent"]');
      const roOpt = modeEditTools.querySelector('option[value="readonly"]');
      if (agentOpt) agentOpt.textContent = t("modeToolsAgent");
      if (roOpt) roOpt.textContent = t("modeToolsReadonly");
    }
    if (modeEditColorRow) {
      const noneBtn = modeEditColorRow.querySelector(
        ".mode-color-swatch.is-none"
      );
      if (noneBtn) {
        noneBtn.title = t("modeColorNone");
        noneBtn.setAttribute("aria-label", t("modeColorNone"));
      }
      const custom = modeEditColorRow.querySelector(".mode-color-custom");
      if (custom) {
        custom.title = t("modeColorCustom");
      }
      if (modeEditColor) {
        modeEditColor.setAttribute("aria-label", t("modeColorCustom"));
      }
    }
    if (modeEditCancelBtn) modeEditCancelBtn.textContent = t("cancel");
    if (modeEditDoneBtn) modeEditDoneBtn.textContent = t("done");
    if (modeEditCloseBtn) {
      modeEditCloseBtn.title = t("close");
      modeEditCloseBtn.setAttribute("aria-label", t("close"));
    }
  }
  __name(applyModeEditModalStrings, "applyModeEditModalStrings");
  function openModeEditModal(index, source) {
    if (!modeEditModal) {
      return;
    }
    applyModeEditModalStrings();
    modeEditSource = source || "settings";
    modeEditIndex = Number.isInteger(index) ? index : -1;
    const existing = modeEditIndex >= 0 ? settingsModes[modeEditIndex] : null;
    if (modeEditTitle) {
      modeEditTitle.textContent = existing ? t("mode") : t("newMode");
    }
    if (modeEditLabel) {
      modeEditLabel.value = existing ? existing.label || "" : "";
    }
    if (modeEditDescription) {
      modeEditDescription.value = existing ? existing.description || "" : "";
    }
    if (modeEditTools) {
      modeEditTools.value = existing && existing.tools === "readonly" ? "readonly" : "agent";
    }
    if (modeEditPrompt) {
      modeEditPrompt.value = existing ? existing.prompt || "" : "";
    }
    setModeEditColor(existing?.color || "");
    modeEditModal.hidden = false;
    if (modeEditLabel) {
      modeEditLabel.focus();
    }
  }
  __name(openModeEditModal, "openModeEditModal");
  function commitModeEdit() {
    const label = modeEditLabel ? modeEditLabel.value.trim() : "";
    if (!label) {
      showCopyToast(t("enterModeName"));
      return;
    }
    const description = modeEditDescription ? modeEditDescription.value.trim() : "";
    const tools = modeEditTools && modeEditTools.value === "readonly" ? "readonly" : "agent";
    const prompt = modeEditPrompt ? modeEditPrompt.value.trim() : "";
    const color = getModeEditColor();
    const existing = modeEditIndex >= 0 ? settingsModes[modeEditIndex] : null;
    let id = existing && existing.id ? existing.id : slugifyModeId(label);
    const isBuiltin = Boolean(existing?.builtin) || ["agent", "plan", "ask"].includes(id);
    if (!existing) {
      const taken = new Set(settingsModes.map((m) => m.id));
      const base = id;
      let n = 2;
      while (taken.has(id) || ["agent", "plan", "ask"].includes(id)) {
        id = `${base}-${n}`;
        n += 1;
      }
    }
    const next = {
      id,
      label,
      description,
      tools,
      prompt,
      color,
      enabled: true,
      builtin: isBuiltin,
      overridden: true,
      placeholder: existing?.placeholder || (tools === "readonly" ? `${label}... (@ for file)` : `Task (${label})... (@ for file)`)
    };
    if (existing && modeEditIndex >= 0) {
      settingsModes[modeEditIndex] = next;
    } else {
      settingsModes.push(next);
    }
    import_panel_state6.panelState.chatModes = settingsModes.filter((m) => m.enabled !== false);
    syncModeAccentStyles();
    renderSettingsModes();
    if (typeof renderModeMenu === "function") {
      renderModeMenu();
    }
    closeModeEditModal();
    persistModesNow();
    if (modeEditSource === "composer" && typeof setAgentMode === "function") {
      setAgentMode(id, { focus: true });
    } else if (typeof setAgentMode === "function" && import_panel_state6.panelState.agentMode === id) {
      setAgentMode(id, { close: false, notify: false });
    }
  }
  __name(commitModeEdit, "commitModeEdit");
  function init13SettingsPersistModes() {
    hostResolvedUiLang = UI_LANG;
    DEFAULT_CHAT_MODES = [
      {
        id: "agent",
        label: t("agent"),
        description: UI_LANG === "ru" ? "\u0427\u0438\u0442\u0430\u0435\u0442 \u0438 \u043F\u0440\u0430\u0432\u0438\u0442 \u043A\u043E\u0434" : "Reads and edits code",
        tools: "agent",
        builtin: true,
        placeholder: t("taskPlaceholder")
      },
      {
        id: "plan",
        label: t("plan"),
        description: UI_LANG === "ru" ? "\u0422\u043E\u043B\u044C\u043A\u043E \u043F\u043B\u0430\u043D, \u0431\u0435\u0437 \u043F\u0440\u0430\u0432\u043E\u043A" : "Plan only, no edits",
        tools: "readonly",
        builtin: true,
        placeholder: UI_LANG === "ru" ? "\u041E\u043F\u0438\u0448\u0438\u0442\u0435 \u0437\u0430\u0434\u0430\u0447\u0443 \u2014 \u0430\u0433\u0435\u043D\u0442 \u0441\u043E\u0441\u0442\u0430\u0432\u0438\u0442 \u043F\u043B\u0430\u043D \u0431\u0435\u0437 \u043F\u0440\u0430\u0432\u043E\u043A\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)" : "Describe the task \u2014 the agent will draft a plan without edits... (@ for file)"
      },
      {
        id: "ask",
        label: t("ask"),
        description: UI_LANG === "ru" ? "\u041E\u0442\u0432\u0435\u0442\u044B \u0438 \u043E\u0431\u044A\u044F\u0441\u043D\u0435\u043D\u0438\u044F" : "Answers and explanations",
        tools: "readonly",
        builtin: true,
        placeholder: UI_LANG === "ru" ? "\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043F\u0440\u043E \u043A\u043E\u0434 \u0438\u043B\u0438 \u0437\u0430\u0434\u0430\u0447\u0443\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)" : "Ask about code or a task... (@ for file)"
      },
      {
        id: "auto",
        label: t("auto"),
        description: UI_LANG === "ru" ? "\u0421\u0430\u043C \u0432\u044B\u0431\u0438\u0440\u0430\u0435\u0442 \u0410\u0433\u0435\u043D\u0442/\u041F\u043B\u0430\u043D/\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043F\u043E\u0434 \u0437\u0430\u043F\u0440\u043E\u0441" : "Picks Agent/Plan/Ask per request",
        tools: "agent",
        builtin: true,
        placeholder: UI_LANG === "ru" ? "\u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u0447\u0442\u043E \u0443\u0433\u043E\u0434\u043D\u043E \u2014 \u0440\u0435\u0436\u0438\u043C \u043F\u043E\u0434\u0431\u0435\u0440\u0451\u0442\u0441\u044F \u0441\u0430\u043C\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)" : "Type anything \u2014 the mode is picked per request... (@ for file)"
      }
    ];
    if (!import_panel_state6.panelState.chatModes.length) {
      import_panel_state6.panelState.chatModes = DEFAULT_CHAT_MODES.slice();
    }
    if (!settingsModes.length) {
      settingsModes = DEFAULT_CHAT_MODES.map((m) => ({ ...m }));
    }
  }
  __name(init13SettingsPersistModes, "init13SettingsPersistModes");

  // media/src/panel/11-settings-providers-models.js
  var import_panel_state7 = __toESM(require_panel_state());
  var modelEditIndex = null;
  var modelEditMode = "manual";
  var providerEditIndex = null;
  var fetchModelsRequestId = 0;
  var fetchModelsActiveRequestId = "";
  var fetchModelsProviderId = "";
  var fetchModelsIds = [];
  var fetchModelsById = /* @__PURE__ */ new Map();
  var fetchModelsSelected = /* @__PURE__ */ new Set();
  var fetchModelsExisting = /* @__PURE__ */ new Set();
  var fetchModelsLoading = false;
  var fetchModelsError = "";
  var fetchModelsTarget = "modal";
  var settingsCommitMessageModelIds = [];
  var settingsVisionModelIds = [];
  var settingsSaveStatusTimer = null;
  var settingsModelTipEl = null;
  var settingsModelTipRows = null;
  var settingsModelTipIndex = null;
  var settingsModelTipHideTimer = null;
  var pluginModelParamsPopover = null;
  var pluginModelParamsIndex = null;
  function setModelsHint(text, isError) {
    if (!settingsModelsHint) {
      return;
    }
    if (!text) {
      settingsModelsHint.hidden = true;
      settingsModelsHint.textContent = "";
      settingsModelsHint.classList.remove("is-error");
      return;
    }
    settingsModelsHint.hidden = false;
    settingsModelsHint.textContent = text;
    settingsModelsHint.classList.toggle("is-error", Boolean(isError));
  }
  __name(setModelsHint, "setModelsHint");
  function setProvidersHint(text, isError) {
    if (!settingsProvidersHint) {
      return;
    }
    if (!text) {
      settingsProvidersHint.hidden = true;
      settingsProvidersHint.textContent = "";
      settingsProvidersHint.classList.remove("is-error");
      return;
    }
    settingsProvidersHint.hidden = false;
    settingsProvidersHint.textContent = text;
    settingsProvidersHint.classList.toggle("is-error", Boolean(isError));
  }
  __name(setProvidersHint, "setProvidersHint");
  function baseUrlSuggestsPromptCache(baseUrl) {
    return !/api\.openai\.com/i.test(String(baseUrl || ""));
  }
  __name(baseUrlSuggestsPromptCache, "baseUrlSuggestsPromptCache");
  function providerLabel(providerId) {
    const provider = settingsProviders.find((p) => p.id === providerId);
    return provider ? provider.name || provider.id : providerId || "\u2014";
  }
  __name(providerLabel, "providerLabel");
  function modelLabelWithProvider(providerId, name) {
    const base = String(name || "").trim();
    if (!base) {
      return "";
    }
    const provider = providerLabel(providerId);
    if (!provider || provider === "\u2014") {
      return base;
    }
    const prefix = `${provider} \xB7 `;
    return base.startsWith(prefix) ? base : prefix + base;
  }
  __name(modelLabelWithProvider, "modelLabelWithProvider");
  function primaryProviderId() {
    const def = settingsProviders.find((p) => p.id === "default");
    return def?.id || settingsProviders[0]?.id || "";
  }
  __name(primaryProviderId, "primaryProviderId");
  function cloneProvider(provider) {
    return {
      id: provider.id || "",
      name: provider.name || "",
      baseUrl: provider.baseUrl || "",
      apiKey: provider.apiKey || "",
      statusUrl: provider.statusUrl || "",
      ...typeof provider.promptCache === "boolean" ? { promptCache: provider.promptCache } : {},
      ...provider.protocol ? { protocol: provider.protocol } : {},
      ...provider.pluginId ? { pluginId: provider.pluginId } : {}
    };
  }
  __name(cloneProvider, "cloneProvider");
  function fillModelProviderSelect(selectedId) {
    if (!modelEditProvider) {
      return;
    }
    const fallback = primaryProviderId();
    const current = selectedId || fallback || NEW_PROVIDER_VALUE;
    modelEditProvider.innerHTML = "";
    for (const provider of settingsProviders) {
      const id = String(provider.id || "").trim();
      if (!id) {
        continue;
      }
      const option = document.createElement("option");
      option.value = id;
      option.textContent = provider.name ? `${provider.name} (${id})` : id;
      modelEditProvider.appendChild(option);
    }
    const createOpt = document.createElement("option");
    createOpt.value = NEW_PROVIDER_VALUE;
    createOpt.textContent = t("newProviderOption");
    modelEditProvider.appendChild(createOpt);
    if (current && Array.from(modelEditProvider.options).some((o) => o.value === current)) {
      modelEditProvider.value = current;
    } else if (modelEditProvider.options.length) {
      modelEditProvider.selectedIndex = 0;
    }
    syncModelNewProviderFields();
  }
  __name(fillModelProviderSelect, "fillModelProviderSelect");
  function syncModelNewProviderFields() {
    const show = Boolean(modelEditNewProvider) && modelEditProvider && modelEditProvider.value === NEW_PROVIDER_VALUE;
    if (modelEditNewProvider) {
      modelEditNewProvider.hidden = !show;
    }
  }
  __name(syncModelNewProviderFields, "syncModelNewProviderFields");
  function clearModelNewProviderFields() {
    if (modelEditNewProviderId) modelEditNewProviderId.value = "";
    if (modelEditNewProviderName) modelEditNewProviderName.value = "";
    if (modelEditNewProviderUrl) modelEditNewProviderUrl.value = "";
    if (modelEditNewProviderKey) modelEditNewProviderKey.value = "";
  }
  __name(clearModelNewProviderFields, "clearModelNewProviderFields");
  function createProviderFromModelForm() {
    const id = modelEditNewProviderId ? modelEditNewProviderId.value.trim() : "";
    const baseUrl = modelEditNewProviderUrl ? modelEditNewProviderUrl.value.trim().replace(/\/$/, "") : "";
    const fail = /* @__PURE__ */ __name((msg) => {
      setModelsHint(msg, true);
      setJsonHint(msg, true);
    }, "fail");
    if (!id) {
      fail(t("providerIdRequired"));
      modelEditNewProviderId?.focus();
      return null;
    }
    if (!baseUrl) {
      fail(t("providerBaseUrlRequired"));
      modelEditNewProviderUrl?.focus();
      return null;
    }
    if (settingsProviders.some((p) => p.id === id)) {
      fail(t("providerExists", id));
      modelEditNewProviderId?.focus();
      return null;
    }
    const name = modelEditNewProviderName ? modelEditNewProviderName.value.trim() : "";
    const apiKey = modelEditNewProviderKey ? modelEditNewProviderKey.value : "";
    const next = {
      id,
      name: name || id,
      baseUrl,
      apiKey,
      promptCache: baseUrlSuggestsPromptCache(baseUrl)
    };
    settingsProviders.push(next);
    import_panel_state7.panelState.selectedSettingsProviderKey = id;
    return id;
  }
  __name(createProviderFromModelForm, "createProviderFromModelForm");
  function openProviderEditModal(index, preset) {
    if (!providerEditModal) {
      return;
    }
    providerEditIndex = index;
    const isNew = index === -1;
    const provider = isNew ? preset || { id: "", name: "", baseUrl: "", apiKey: "", statusUrl: "" } : settingsProviders[index] || {
      id: "",
      name: "",
      baseUrl: "",
      apiKey: "",
      statusUrl: ""
    };
    if (providerEditTitle) {
      providerEditTitle.textContent = isNew ? t("newProvider") : t("providerTitle");
    }
    if (providerEditId) {
      providerEditId.value = provider.id || "";
      providerEditId.readOnly = !isNew;
    }
    if (providerEditName) {
      providerEditName.value = provider.name || "";
    }
    if (providerEditBaseUrl) {
      providerEditBaseUrl.value = provider.baseUrl || "";
    }
    if (providerEditStatusUrl) {
      providerEditStatusUrl.value = provider.statusUrl || "";
      providerEditStatusUrl.placeholder = provider.baseUrl ? `${String(provider.baseUrl).replace(/\/$/, "")}/models` : "https://\u2026/models";
    }
    if (providerEditApiKey) {
      providerEditApiKey.value = provider.apiKey || "";
    }
    if (providerEditPromptCache) {
      const stored = provider.promptCache;
      if (typeof stored === "boolean") {
        providerEditPromptCache.checked = stored;
      } else if (isNew) {
        providerEditPromptCache.checked = baseUrlSuggestsPromptCache(
          provider.baseUrl || ""
        );
      } else {
        providerEditPromptCache.checked = true;
      }
    }
    if (providerEditProtocol) {
      providerEditProtocol.value = provider.protocol || "openai-compatible";
    }
    providerEditModal.hidden = false;
    (isNew ? providerEditId : providerEditName)?.focus();
  }
  __name(openProviderEditModal, "openProviderEditModal");
  function closeProviderEditModal() {
    if (!providerEditModal) {
      return;
    }
    providerEditModal.hidden = true;
    providerEditIndex = null;
  }
  __name(closeProviderEditModal, "closeProviderEditModal");
  function applyProviderEditModal() {
    const id = providerEditId ? providerEditId.value.trim() : "";
    const baseUrl = providerEditBaseUrl ? providerEditBaseUrl.value.trim().replace(/\/$/, "") : "";
    if (!id) {
      setProvidersHint(t("providerIdRequired"), true);
      providerEditId?.focus();
      return;
    }
    if (!baseUrl) {
      setProvidersHint(t("providerBaseUrlRequired"), true);
      providerEditBaseUrl?.focus();
      return;
    }
    const name = providerEditName ? providerEditName.value.trim() : "";
    const apiKey = providerEditApiKey ? providerEditApiKey.value : "";
    const statusUrl = providerEditStatusUrl ? providerEditStatusUrl.value.trim().replace(/\/$/, "") : "";
    const promptCache = providerEditPromptCache ? providerEditPromptCache.checked === true : false;
    const protocol = providerEditProtocol ? providerEditProtocol.value : "openai-compatible";
    const next = { id, name: name || id, baseUrl, apiKey, promptCache };
    if (protocol && protocol !== "openai-compatible") {
      next.protocol = protocol;
    }
    if (statusUrl && statusUrl !== baseUrl) {
      next.statusUrl = statusUrl;
    }
    if (providerEditIndex === -1) {
      if (settingsProviders.some((p) => p.id === id)) {
        setProvidersHint(t("providerExists", id), true);
        return;
      }
      settingsProviders.push(next);
    } else if (Number.isFinite(providerEditIndex) && providerEditIndex >= 0 && providerEditIndex < settingsProviders.length) {
      settingsProviders[providerEditIndex] = next;
    }
    closeProviderEditModal();
    setProvidersHint("");
    if (next.id) {
      import_panel_state7.panelState.selectedSettingsProviderKey = String(next.id).trim();
    }
    renderSettingsProviders();
    renderSettingsModels();
    fillModelProviderSelect(modelEditProvider?.value || "");
    schedulePersistSettings(0);
    if (next.id) {
      host.postMessage({
        type: "gennadiyLogin",
        providerId: String(next.id).trim()
      });
    }
  }
  __name(applyProviderEditModal, "applyProviderEditModal");
  function renderSettingsProviders() {
    renderSettingsCatalog();
  }
  __name(renderSettingsProviders, "renderSettingsProviders");
  var ORPHANS_PROVIDER_KEY = "__orphans__";
  function providerSelectionKey(provider) {
    return String(provider?.id || "").trim();
  }
  __name(providerSelectionKey, "providerSelectionKey");
  function modelsForProviderKey(key) {
    if (key === ORPHANS_PROVIDER_KEY) {
      const usedIds = new Set(
        settingsProviders.map((p) => String(p.id || "").trim()).filter(Boolean)
      );
      return import_panel_state7.panelState.settingsModels.map((model, index) => ({ model, index })).filter(({ model }) => {
        const pid = String(model.providerId || "").trim();
        return !pid || !usedIds.has(pid);
      });
    }
    return import_panel_state7.panelState.settingsModels.map((model, index) => ({ model, index })).filter(
      ({ model }) => String(model.providerId || "").trim() === key
    );
  }
  __name(modelsForProviderKey, "modelsForProviderKey");
  function listProviderSelectionKeys() {
    const keys = settingsProviders.map(providerSelectionKey).filter(Boolean);
    if (modelsForProviderKey(ORPHANS_PROVIDER_KEY).length) {
      keys.push(ORPHANS_PROVIDER_KEY);
    }
    return keys;
  }
  __name(listProviderSelectionKeys, "listProviderSelectionKeys");
  function ensureSelectedSettingsProvider() {
    const keys = listProviderSelectionKeys();
    if (!keys.length) {
      import_panel_state7.panelState.selectedSettingsProviderKey = "";
      return;
    }
    if (!keys.includes(import_panel_state7.panelState.selectedSettingsProviderKey)) {
      import_panel_state7.panelState.selectedSettingsProviderKey = keys[0];
    }
  }
  __name(ensureSelectedSettingsProvider, "ensureSelectedSettingsProvider");
  function selectSettingsProvider(key) {
    const next = String(key || "");
    if (next && next === import_panel_state7.panelState.selectedSettingsProviderKey) {
      return;
    }
    import_panel_state7.panelState.selectedSettingsProviderKey = next;
    renderSettingsCatalog();
  }
  __name(selectSettingsProvider, "selectSettingsProvider");
  function selectedProviderLabel() {
    if (!import_panel_state7.panelState.selectedSettingsProviderKey) {
      return "";
    }
    if (import_panel_state7.panelState.selectedSettingsProviderKey === ORPHANS_PROVIDER_KEY) {
      return t("otherProvider");
    }
    return providerLabel(import_panel_state7.panelState.selectedSettingsProviderKey);
  }
  __name(selectedProviderLabel, "selectedProviderLabel");
  function escapeProviderText(value) {
    return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  __name(escapeProviderText, "escapeProviderText");
  function providerAuthInfo(provider) {
    const auth = provider && provider.auth && typeof provider.auth === "object" ? provider.auth : null;
    if (!auth) {
      return null;
    }
    const kind = String(auth.kind || "");
    if (kind === "keycloak-cli") {
      return { kind, command: {}, label: "", hint: t("gennadiyLoginHint") };
    }
    if (kind !== "command") {
      return null;
    }
    const command = auth.command && typeof auth.command === "object" ? auth.command : {};
    if (!command.loginCommand) {
      return null;
    }
    const lang = document.documentElement.lang.startsWith("ru") ? "ru" : "en";
    const custom = command.loginLabel && typeof command.loginLabel === "object" ? String(command.loginLabel[lang] || "").trim() : "";
    const label = custom || t("providerSignIn");
    const hint = custom || t("providerSignInHint");
    return { kind, command, label, hint };
  }
  __name(providerAuthInfo, "providerAuthInfo");
  function providerAuthStatus(providerId) {
    if (!import_panel_state7.panelState.providerAuthById) {
      import_panel_state7.panelState.providerAuthById = {};
    }
    return import_panel_state7.panelState.providerAuthById[String(providerId || "")] || null;
  }
  __name(providerAuthStatus, "providerAuthStatus");
  function applyProviderAuthState(row, provider) {
    const el = row?.querySelector?.(".settings-provider-auth");
    if (!el) {
      return;
    }
    const info = providerAuthInfo(provider);
    if (!info) {
      el.hidden = true;
      el.textContent = "";
      el.dataset.authState = "none";
      return;
    }
    const status = providerAuthStatus(String(provider.id || ""));
    let state2 = "unknown";
    let text = "";
    if (status && status.pending) {
      state2 = "pending";
      text = t("providerSigningIn");
    } else if (status && status.signedIn === true) {
      state2 = "signed-in";
      text = t("providerSignedInAs", status.email || "");
    } else if (status && status.signedIn === false) {
      state2 = status.error ? "error" : "signed-out";
      text = status.error ? t("providerSignInFailed", String(status.error)) : t("providerAuthRequired");
    }
    el.dataset.authState = state2;
    el.hidden = !text;
    el.textContent = text;
    el.title = text;
  }
  __name(applyProviderAuthState, "applyProviderAuthState");
  function onProviderAuthStatus(message) {
    const id = String(message?.providerId || "").trim();
    if (!id) {
      return;
    }
    if (!import_panel_state7.panelState.providerAuthById) {
      import_panel_state7.panelState.providerAuthById = {};
    }
    import_panel_state7.panelState.providerAuthById[id] = message;
    const provider = settingsProviders.find(
      (p) => String(p.id || "").trim() === id
    );
    if (!provider) {
      return;
    }
    document.querySelectorAll(".settings-provider-head[data-provider-id]").forEach((row) => {
      if (String(row.getAttribute("data-provider-id") || "") === id) {
        applyProviderAuthState(row, provider);
      }
    });
  }
  __name(onProviderAuthStatus, "onProviderAuthStatus");
  function appendProviderHead(listEl, provider, index) {
    const row = document.createElement("div");
    const providerId = String(provider.id || "").trim();
    const selectionKey = providerId || ORPHANS_PROVIDER_KEY;
    const selected = import_panel_state7.panelState.selectedSettingsProviderKey === selectionKey;
    const authInfo = providerAuthInfo(provider);
    row.className = "settings-provider-head settings-provider-select" + (selected ? " is-selected" : "");
    row.dataset.providerIndex = String(index);
    row.dataset.providerKey = selectionKey;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", selected ? "true" : "false");
    row.tabIndex = 0;
    if (providerId) {
      row.dataset.providerId = providerId;
    }
    const title = provider.name || provider.id || t("providerTitle");
    const modelCount = modelsForProviderKey(selectionKey).length;
    const pluginId = String(provider.pluginId || "").trim();
    if (pluginId) {
      row.classList.add("settings-provider-plugin");
    }
    const loginLabel = authInfo ? authInfo.label || (authInfo.kind === "keycloak-cli" ? t("providerSignInSso") : t("providerSignIn")) : "";
    const loginHint = authInfo ? authInfo.hint || loginLabel : "";
    const loginBtn = authInfo ? `<button type="button" class="text-btn settings-provider-login" data-index="${index}" data-provider-id="${escapeProviderText(
      providerId
    )}" title="${escapeProviderText(loginHint)}" aria-label="${escapeProviderText(
      loginLabel
    )}">${escapeProviderText(loginLabel)}</button>` : "";
    const controls = pluginId ? `<span class="settings-plugin-badge" title="${t(
      "pluginManagedNote",
      pluginId
    )}">${t("pluginBadge")}</span>` : `<button type="button" class="icon-btn settings-provider-fetch" data-index="${index}" title="${t("fetchModels")}" aria-label="${t("fetchModels")}">` + CLOUD_DOWNLOAD_ICON + `</button><button type="button" class="icon-btn settings-provider-edit" data-index="${index}" title="${t("settings")}" aria-label="${t("settings")}">` + SETTINGS_ICON + `</button><button type="button" class="icon-btn settings-provider-remove" data-index="${index}" title="${t("delete")}" aria-label="${t("delete")}">` + DELETE_ICON + `</button>`;
    row.innerHTML = `<div class="settings-model-info"><div class="settings-model-name"><span class="provider-status-dot" data-state="unknown" aria-hidden="true"></span><span class="provider-status-title"></span><span class="provider-status-text" data-state="unknown"></span></div><div class="settings-model-id"></div><div class="settings-provider-auth" data-auth-state="none" hidden></div></div><div class="settings-provider-actions"><div class="settings-provider-actions-row"><span class="settings-provider-count" aria-hidden="true"></span>` + controls + `</div>` + loginBtn + `</div>`;
    row.querySelector(".provider-status-title").textContent = title;
    row.querySelector(".settings-model-id").textContent = provider.baseUrl || provider.id || "";
    const countEl = row.querySelector(".settings-provider-count");
    if (countEl) {
      countEl.textContent = String(modelCount);
    }
    listEl.appendChild(row);
    applyProviderHeadStatus(row, providerConnById[providerId]);
    applyProviderAuthState(row, provider);
  }
  __name(appendProviderHead, "appendProviderHead");
  function providerConnShortLabel(state2, message) {
    if (state2 === "connecting") {
      return t("providerConnShortConnecting");
    }
    if (state2 === "connected") {
      return t("providerConnShortConnected");
    }
    if (state2 === "error") {
      return t("providerConnShortError", message || "");
    }
    return t("providerConnShortUnknown");
  }
  __name(providerConnShortLabel, "providerConnShortLabel");
  function applyProviderHeadStatus(row, status) {
    if (!row) {
      return;
    }
    const state2 = status?.state || "unknown";
    const message = status?.message || "";
    const label = providerConnShortLabel(state2, message);
    const dot = row.querySelector(".provider-status-dot");
    const text = row.querySelector(".provider-status-text");
    if (dot) {
      dot.dataset.state = state2;
    }
    if (text) {
      text.dataset.state = state2;
      text.textContent = label;
    }
    row.title = label;
  }
  __name(applyProviderHeadStatus, "applyProviderHeadStatus");
  function applyProviderStatusDots() {
    document.querySelectorAll(".settings-provider-head[data-provider-id]").forEach((row) => {
      const id = row.dataset.providerId || "";
      applyProviderHeadStatus(row, providerConnById[id]);
    });
  }
  __name(applyProviderStatusDots, "applyProviderStatusDots");
  function ingestProviderConnStatuses(list) {
    if (!Array.isArray(list)) {
      return;
    }
    for (const status of list) {
      const id = String(status?.providerId || "").trim();
      if (!id) {
        continue;
      }
      providerConnById[id] = status;
    }
    applyProviderStatusDots();
  }
  __name(ingestProviderConnStatuses, "ingestProviderConnStatuses");
  function pluginModelParamsPopoverHtml() {
    const field = /* @__PURE__ */ __name((label, input) => `<label class="settings-field"><span class="settings-label">${label}</span>${input}</label>`, "field");
    const number = /* @__PURE__ */ __name((id, placeholder) => `<input id="${id}" class="settings-input" type="number" placeholder="${placeholder}" />`, "number");
    return field(
      t("contextInput"),
      number("pluginModelParamsContext", "max_input")
    ) + field(
      t("responseOutput"),
      number("pluginModelParamsOutput", "max_output")
    ) + `<label class="settings-field settings-check"><span class="settings-label">${t("supportsVision")}</span><span class="mcp-switch"><input id="pluginModelParamsVision" type="checkbox" /><span class="mcp-switch-track"></span></span></label>`;
  }
  __name(pluginModelParamsPopoverHtml, "pluginModelParamsPopoverHtml");
  function closePluginModelParamsPopover() {
    if (pluginModelParamsPopover) {
      pluginModelParamsPopover.hidden = true;
    }
    pluginModelParamsPopover = null;
    pluginModelParamsIndex = null;
  }
  __name(closePluginModelParamsPopover, "closePluginModelParamsPopover");
  function ensurePluginModelParamsPopover() {
    if (pluginModelParamsPopover) {
      return pluginModelParamsPopover;
    }
    const el = document.createElement("div");
    el.className = "settings-model-tip settings-model-params";
    el.hidden = true;
    el.setAttribute("role", "group");
    el.innerHTML = pluginModelParamsPopoverHtml();
    document.body.appendChild(el);
    pluginModelParamsPopover = el;
    return el;
  }
  __name(ensurePluginModelParamsPopover, "ensurePluginModelParamsPopover");
  function openPluginModelParams(anchor, model, index) {
    if (!anchor || !model) {
      return;
    }
    const el = ensurePluginModelParamsPopover();
    const context = el.querySelector("#pluginModelParamsContext");
    const output = el.querySelector("#pluginModelParamsOutput");
    const vision = el.querySelector("#pluginModelParamsVision");
    if (context) {
      context.value = model.contextWindow && Number(model.contextWindow) > 0 ? String(model.contextWindow) : "";
    }
    if (output) {
      output.value = model.maxOutputTokens && Number(model.maxOutputTokens) > 0 ? String(model.maxOutputTokens) : "";
    }
    if (vision) {
      vision.checked = typeof model.supportsVision === "boolean" ? model.supportsVision : guessModelSupportsVision(model.id);
    }
    el.hidden = false;
    pluginModelParamsIndex = index;
    const rect = anchor.getBoundingClientRect();
    const margin = 8;
    const width = el.offsetWidth || 220;
    const height = el.offsetHeight || 120;
    const left = Math.min(
      Math.max(margin, rect.left),
      Math.max(margin, window.innerWidth - width - margin)
    );
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - height - 6);
    }
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
  __name(openPluginModelParams, "openPluginModelParams");
  function commitPluginModelParams(options) {
    if (pluginModelParamsIndex === null) {
      return;
    }
    const model = import_panel_state7.panelState.settingsModels[pluginModelParamsIndex];
    if (!model) {
      return;
    }
    const el = pluginModelParamsPopover;
    const contextEl = el ? el.querySelector("#pluginModelParamsContext") : null;
    const outputEl = el ? el.querySelector("#pluginModelParamsOutput") : null;
    const visionEl = el ? el.querySelector("#pluginModelParamsVision") : null;
    const context = Number(contextEl ? contextEl.value : NaN);
    const output = Number(outputEl ? outputEl.value : NaN);
    if (Number.isFinite(context) && context > 0) {
      model.contextWindow = Math.floor(context);
    } else {
      delete model.contextWindow;
    }
    if (Number.isFinite(output) && output > 0) {
      model.maxOutputTokens = Math.floor(output);
    } else {
      delete model.maxOutputTokens;
    }
    model.supportsVision = Boolean(visionEl && visionEl.checked);
    closePluginModelParamsPopover();
    if (!options || options.render !== false) {
      renderSettingsModels();
    }
    schedulePersistSettings(0);
  }
  __name(commitPluginModelParams, "commitPluginModelParams");
  function appendPluginModelRow(listEl, model, index) {
    const row = document.createElement("div");
    row.className = "settings-model-row is-plugin";
    row.dataset.index = String(index);
    const pluginId = String(model.pluginId || "").trim();
    const badge = `<span class="settings-plugin-badge" title="${t(
      "pluginManagedNote",
      pluginId
    )}">${t("pluginBadge")}</span>`;
    const infoBtn = `<button type="button" class="icon-btn settings-plugin-params" data-index="${index}" title="${t(
      "modelParameters"
    )}" aria-label="${t(
      "modelParameters"
    )}">${INFO_ICON}</button>`;
    row.innerHTML = `<div class="settings-model-info"><div class="settings-model-title"><div class="settings-model-name"></div>` + badge + `</div><div class="settings-model-id"></div></div><div class="settings-model-row-actions">${infoBtn}</div>`;
    row.querySelector(".settings-model-name").textContent = model.label || model.id;
    row.querySelector(".settings-model-id").textContent = model.id;
    listEl.appendChild(row);
  }
  __name(appendPluginModelRow, "appendPluginModelRow");
  function closePluginModelParamsPopoverPublic() {
    closePluginModelParamsPopover();
  }
  __name(closePluginModelParamsPopoverPublic, "closePluginModelParamsPopoverPublic");
  function openPluginModelParamsPublic(anchor, model, index) {
    openPluginModelParams(anchor, model, index);
  }
  __name(openPluginModelParamsPublic, "openPluginModelParamsPublic");
  function commitPluginModelParamsPublic(options) {
    commitPluginModelParams(options);
  }
  __name(commitPluginModelParamsPublic, "commitPluginModelParamsPublic");
  function appendModelRow(listEl, model, index, nested) {
    const row = document.createElement("div");
    const enabled = model.enabled !== false;
    const favorite = model.favorite === true;
    row.className = "settings-model-row" + (enabled ? "" : " is-disabled") + (nested ? " is-under-provider" : "");
    row.dataset.index = String(index);
    const title = model.label || model.id || t("noId");
    const parts = [];
    if (model.label && model.id && model.label !== model.id) {
      parts.push(model.id);
    }
    if (!nested) {
      parts.push(providerLabel(model.providerId));
    }
    const subtitle = parts.join(" \xB7 ");
    const pluginId = String(model.pluginId || "").trim();
    const badge = `<span class="settings-plugin-badge" title="${t(
      "pluginManagedNote",
      pluginId
    )}">${t("pluginBadge")}</span>`;
    const toggleHtml = pluginId ? "" : `<label class="settings-model-switch" title="${enabled ? t("disable") : t("enable")}"><input type="checkbox" class="settings-model-toggle" data-index="${index}" ${enabled ? "checked" : ""} /><span class="settings-model-switch-ui" aria-hidden="true"></span></label>`;
    const titleControls = pluginId ? badge : `<button type="button" class="icon-btn settings-model-info-btn" data-index="${index}" title="${t("modelParameters")}" aria-label="${t("modelParameters")}">` + INFO_ICON + `</button>`;
    const rowControls = pluginId ? "" : `<button type="button" class="icon-btn settings-model-fav${favorite ? " is-on" : ""}" data-index="${index}" title="${favorite ? t("removeFromFavorites") : t("addToFavorites")}" aria-label="${favorite ? t("removeFromFavorites") : t("addToFavorites")}" aria-pressed="${favorite ? "true" : "false"}">` + HEART_ICON + `</button><button type="button" class="icon-btn settings-model-edit" data-index="${index}" title="${t("settings")}" aria-label="${t("settings")}">` + SETTINGS_ICON + `</button><button type="button" class="icon-btn settings-model-remove" data-index="${index}" title="${t("delete")}" aria-label="${t("delete")}">` + DELETE_ICON + `</button>`;
    row.innerHTML = toggleHtml + `<div class="settings-model-info"><div class="settings-model-title"><div class="settings-model-name"></div>` + titleControls + `</div><div class="settings-model-id"></div></div>` + rowControls;
    row.querySelector(".settings-model-name").textContent = title;
    row.querySelector(".settings-model-id").textContent = subtitle;
    listEl.appendChild(row);
  }
  __name(appendModelRow, "appendModelRow");
  function appendOrphanProviderHead(listEl) {
    const selected = import_panel_state7.panelState.selectedSettingsProviderKey === ORPHANS_PROVIDER_KEY;
    const modelCount = modelsForProviderKey(ORPHANS_PROVIDER_KEY).length;
    const row = document.createElement("div");
    row.className = "settings-provider-head settings-provider-select" + (selected ? " is-selected" : "");
    row.dataset.providerKey = ORPHANS_PROVIDER_KEY;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", selected ? "true" : "false");
    row.tabIndex = 0;
    row.innerHTML = `<div class="settings-model-info"><div class="settings-model-name"><span class="provider-status-title"></span></div><div class="settings-model-id"></div></div><span class="settings-provider-count" aria-hidden="true"></span>`;
    row.querySelector(".provider-status-title").textContent = t("otherProvider");
    row.querySelector(".settings-model-id").textContent = "";
    const countEl = row.querySelector(".settings-provider-count");
    if (countEl) {
      countEl.textContent = String(modelCount);
    }
    listEl.appendChild(row);
  }
  __name(appendOrphanProviderHead, "appendOrphanProviderHead");
  var PROVIDER_ONBOARDING_PRESETS = [
    { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1" },
    { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
    { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1" },
    { id: "ollama", name: "Ollama", baseUrl: "http://localhost:11434/v1" },
    { id: "lmstudio", name: "LM Studio", baseUrl: "http://localhost:1234/v1" }
  ];
  function buildProvidersOnboarding() {
    const card = document.createElement("div");
    card.className = "providers-onboarding";
    const title = document.createElement("div");
    title.className = "providers-onboarding-title";
    title.textContent = t("providersEmptyTitle");
    const note = document.createElement("div");
    note.className = "providers-onboarding-note";
    note.textContent = t("providersEmptyNote");
    const presets = document.createElement("div");
    presets.className = "providers-onboarding-presets";
    const addPreset = /* @__PURE__ */ __name((label, preset) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "text-btn providers-onboarding-preset";
      btn.textContent = label;
      btn.addEventListener("click", () => {
        setProvidersHint("");
        openProviderEditModal(
          -1,
          preset ? {
            id: preset.id,
            name: preset.name,
            baseUrl: preset.baseUrl,
            apiKey: "",
            statusUrl: ""
          } : void 0
        );
      });
      presets.appendChild(btn);
    }, "addPreset");
    for (const preset of PROVIDER_ONBOARDING_PRESETS) {
      addPreset(preset.name, preset);
    }
    addPreset(t("providersEmptyCustom"), null);
    card.append(title, note, presets);
    return card;
  }
  __name(buildProvidersOnboarding, "buildProvidersOnboarding");
  function renderSettingsCatalog() {
    if (!settingsProvidersList || !settingsModelsList) {
      return;
    }
    hideSettingsModelTip();
    sortSettingsModels();
    ensureSelectedSettingsProvider();
    settingsProvidersList.innerHTML = "";
    settingsModelsList.innerHTML = "";
    if (!settingsProviders.length && !import_panel_state7.panelState.settingsModels.length) {
      settingsProvidersList.innerHTML = "";
      settingsProvidersList.appendChild(buildProvidersOnboarding());
      settingsModelsList.innerHTML = `<div class="settings-models-empty">${t("selectProviderToSeeModels")}</div>`;
      syncDefaultModelSelect();
      return;
    }
    if (!settingsProviders.length) {
      settingsProvidersList.innerHTML = `<div class="settings-models-empty">${t("noProvidersOrModels")}</div>`;
    } else {
      settingsProvidersList.setAttribute("role", "listbox");
      settingsProviders.forEach((provider, providerIndex) => {
        appendProviderHead(settingsProvidersList, provider, providerIndex);
      });
    }
    const orphanEntries = modelsForProviderKey(ORPHANS_PROVIDER_KEY);
    if (orphanEntries.length) {
      appendOrphanProviderHead(settingsProvidersList);
    }
    const header = document.createElement("div");
    header.className = "settings-catalog-models-head";
    const titleEl = document.createElement("div");
    titleEl.className = "settings-catalog-models-title";
    titleEl.textContent = import_panel_state7.panelState.selectedSettingsProviderKey === ORPHANS_PROVIDER_KEY ? t("otherProvider") : selectedProviderLabel() || t("models");
    header.appendChild(titleEl);
    const countEl = document.createElement("div");
    countEl.className = "settings-catalog-models-count";
    const entries = import_panel_state7.panelState.selectedSettingsProviderKey ? modelsForProviderKey(import_panel_state7.panelState.selectedSettingsProviderKey) : [];
    countEl.textContent = String(entries.length);
    header.appendChild(countEl);
    if (entries.length) {
      appendDeleteAllModelsControl(header, entries.length);
    } else {
      settingsModelsDeleteAllConfirmKey = "";
    }
    settingsModelsList.appendChild(header);
    if (!import_panel_state7.panelState.selectedSettingsProviderKey) {
      const empty = document.createElement("div");
      empty.className = "settings-models-empty";
      empty.textContent = t("selectProviderToSeeModels");
      settingsModelsList.appendChild(empty);
    } else if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "settings-models-empty";
      empty.textContent = t("noModelsForProvider");
      settingsModelsList.appendChild(empty);
    } else {
      for (const { model, index } of entries) {
        if (String(model.pluginId || "").trim()) {
          appendPluginModelRow(settingsModelsList, model, index);
        } else {
          appendModelRow(settingsModelsList, model, index, true);
        }
      }
    }
    syncDefaultModelSelect();
  }
  __name(renderSettingsCatalog, "renderSettingsCatalog");
  var settingsModelsDeleteAllConfirmKey = "";
  function appendDeleteAllModelsControl(header, count) {
    const confirming = settingsModelsDeleteAllConfirmKey === import_panel_state7.panelState.selectedSettingsProviderKey;
    if (!confirming) {
      settingsModelsDeleteAllConfirmKey = "";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "icon-btn settings-models-delete-all";
      btn.title = t("deleteAllModels");
      btn.setAttribute("aria-label", t("deleteAllModels"));
      btn.innerHTML = DELETE_SWEEP_ICON;
      btn.addEventListener("click", () => {
        settingsModelsDeleteAllConfirmKey = import_panel_state7.panelState.selectedSettingsProviderKey;
        renderSettingsCatalog();
      });
      header.appendChild(btn);
      return;
    }
    const wrap = document.createElement("div");
    wrap.className = "settings-models-delete-all-confirm";
    const text = document.createElement("span");
    text.className = "settings-models-delete-all-text";
    text.textContent = t("deleteAllModelsConfirm", count);
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "text-btn settings-models-delete-all-yes";
    yes.textContent = t("delete");
    yes.addEventListener("click", () => {
      deleteAllModelsOfSelectedProvider();
    });
    const no = document.createElement("button");
    no.type = "button";
    no.className = "text-btn";
    no.textContent = t("cancel");
    no.addEventListener("click", () => {
      settingsModelsDeleteAllConfirmKey = "";
      renderSettingsCatalog();
    });
    wrap.append(text, yes, no);
    header.appendChild(wrap);
  }
  __name(appendDeleteAllModelsControl, "appendDeleteAllModelsControl");
  function deleteAllModelsOfSelectedProvider() {
    const key = import_panel_state7.panelState.selectedSettingsProviderKey;
    settingsModelsDeleteAllConfirmKey = "";
    if (!key) {
      return;
    }
    const drop = new Set(modelsForProviderKey(key).map(({ index }) => index));
    if (!drop.size) {
      renderSettingsCatalog();
      return;
    }
    import_panel_state7.panelState.settingsModels = import_panel_state7.panelState.settingsModels.filter((_, index) => !drop.has(index));
    setModelsHint("");
    renderSettingsModels();
    schedulePersistSettings(0);
  }
  __name(deleteAllModelsOfSelectedProvider, "deleteAllModelsOfSelectedProvider");
  function renderSettingsModels() {
    renderSettingsCatalog();
    fillCommitMessageModelCheckboxes(readCommitMessageModelIdsFromDom());
    fillVisionModelCheckboxes(readVisionModelIdsFromDom());
  }
  __name(renderSettingsModels, "renderSettingsModels");
  function fillCommitMessageModelCheckboxes(selectedIds) {
    if (!settingsCommitModelList) {
      return;
    }
    const selected = new Set(
      (Array.isArray(selectedIds) ? selectedIds : []).map((v) => String(v || "").trim()).filter(Boolean)
    );
    settingsCommitMessageModelIds = [...selected];
    const enabled = import_panel_state7.panelState.settingsModels.filter((m) => m && m.id && m.enabled !== false).slice().sort(
      (a, b) => String(a.label || a.id).localeCompare(String(b.label || b.id))
    );
    settingsCommitModelList.innerHTML = "";
    for (const model of enabled) {
      const label = document.createElement("label");
      label.className = "settings-fetch-model-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.modelId = model.id;
      if (selected.has(model.id)) {
        cb.checked = true;
      }
      const span = document.createElement("span");
      span.className = "settings-fetch-model-id";
      span.textContent = model.label || model.id;
      label.appendChild(cb);
      label.appendChild(span);
      settingsCommitModelList.appendChild(label);
    }
  }
  __name(fillCommitMessageModelCheckboxes, "fillCommitMessageModelCheckboxes");
  function readCommitMessageModelIdsFromDom() {
    if (!settingsCommitModelList) {
      return settingsCommitMessageModelIds.slice();
    }
    const fromDom = [
      ...settingsCommitModelList.querySelectorAll("input:checked")
    ].map((el) => String(el.dataset.modelId || "").trim()).filter(Boolean);
    if (fromDom.length === 0 && settingsCommitModelList.querySelectorAll("input").length === 0 && settingsCommitMessageModelIds.length > 0) {
      return settingsCommitMessageModelIds.slice();
    }
    settingsCommitMessageModelIds = fromDom;
    return fromDom;
  }
  __name(readCommitMessageModelIdsFromDom, "readCommitMessageModelIdsFromDom");
  function fillVisionModelCheckboxes(selectedIds) {
    if (!settingsVisionModelList) {
      return;
    }
    const selected = new Set(
      (Array.isArray(selectedIds) ? selectedIds : []).map((v) => String(v || "").trim()).filter(Boolean)
    );
    settingsVisionModelIds = [...selected];
    const enabled = import_panel_state7.panelState.settingsModels.filter((m) => m && m.id && m.enabled !== false).slice().sort((a, b) => {
      const aVis = mSupportsVision(a);
      const bVis = mSupportsVision(b);
      if (aVis !== bVis) {
        return aVis ? -1 : 1;
      }
      return String(a.label || a.id).localeCompare(String(b.label || b.id));
    });
    settingsVisionModelList.innerHTML = "";
    for (const model of enabled) {
      const label = document.createElement("label");
      label.className = "settings-fetch-model-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.modelId = model.id;
      if (selected.has(model.id)) {
        cb.checked = true;
      }
      const span = document.createElement("span");
      span.className = "settings-fetch-model-id";
      const name = model.label || model.id;
      span.textContent = mSupportsVision(model) ? name : name + " \xB7 text";
      label.appendChild(cb);
      label.appendChild(span);
      settingsVisionModelList.appendChild(label);
    }
  }
  __name(fillVisionModelCheckboxes, "fillVisionModelCheckboxes");
  function mSupportsVision(model) {
    if (!model) {
      return false;
    }
    if (typeof model.supportsVision === "boolean") {
      return model.supportsVision;
    }
    return Boolean(guessModelSupportsVision && guessModelSupportsVision(model.id));
  }
  __name(mSupportsVision, "mSupportsVision");
  function readVisionModelIdsFromDom() {
    if (!settingsVisionModelList) {
      return settingsVisionModelIds.slice();
    }
    const fromDom = [
      ...settingsVisionModelList.querySelectorAll("input:checked")
    ].map((el) => String(el.dataset.modelId || "").trim()).filter(Boolean);
    if (fromDom.length === 0 && settingsVisionModelList.querySelectorAll("input").length === 0 && settingsVisionModelIds.length > 0) {
      return settingsVisionModelIds.slice();
    }
    settingsVisionModelIds = fromDom;
    return fromDom;
  }
  __name(readVisionModelIdsFromDom, "readVisionModelIdsFromDom");
  function setJsonHint(text, isError) {
    if (!settingsJsonHint) {
      return;
    }
    if (!text) {
      settingsJsonHint.hidden = true;
      settingsJsonHint.textContent = "";
      settingsJsonHint.classList.remove("is-error");
      return;
    }
    settingsJsonHint.hidden = false;
    settingsJsonHint.textContent = text;
    settingsJsonHint.classList.toggle("is-error", Boolean(isError));
  }
  __name(setJsonHint, "setJsonHint");
  function pickField(raw, keys) {
    if (!raw || typeof raw !== "object") {
      return void 0;
    }
    const entries = Object.entries(raw);
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(raw, key) && raw[key] != null) {
        return raw[key];
      }
    }
    const lowerMap = new Map(
      entries.map(([k, v]) => [String(k).toLowerCase(), v])
    );
    for (const key of keys) {
      const value = lowerMap.get(String(key).toLowerCase());
      if (value != null) {
        return value;
      }
    }
    return void 0;
  }
  __name(pickField, "pickField");
  function readVisionFromArchitecture(raw) {
    if (!raw || typeof raw !== "object") {
      return void 0;
    }
    const nested = [raw.architecture, raw.model_info, raw.modelInfo, raw.info];
    for (const src of nested) {
      if (!src || typeof src !== "object") {
        continue;
      }
      const modalities2 = src.input_modalities || src.inputModalities || src.modality;
      if (Array.isArray(modalities2)) {
        if (modalities2.some((item) => /image/i.test(String(item)))) {
          return true;
        }
      } else if (typeof modalities2 === "string" && /image/i.test(modalities2)) {
        return true;
      }
    }
    const modalities = raw.modalities;
    if (modalities && typeof modalities === "object" && !Array.isArray(modalities)) {
      const input = modalities.input;
      if (Array.isArray(input)) {
        return input.some((item) => /image/i.test(String(item)));
      }
    }
    return void 0;
  }
  __name(readVisionFromArchitecture, "readVisionFromArchitecture");
  var RESERVED_REQUEST_OPTION_KEYS = /* @__PURE__ */ new Set([
    "model",
    "messages",
    "tools",
    "tool_choice",
    "stream",
    "stream_options"
  ]);
  function readModelRequestOptions(raw) {
    const value = pickField(raw, [
      "requestOptions",
      "options",
      "extra_body",
      "extraBody"
    ]);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return void 0;
    }
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (!key || RESERVED_REQUEST_OPTION_KEYS.has(key) || item === void 0) {
        continue;
      }
      out[key] = item;
    }
    return Object.keys(out).length ? out : void 0;
  }
  __name(readModelRequestOptions, "readModelRequestOptions");
  function cloneRequestOptions(options) {
    if (!options || typeof options !== "object" || Array.isArray(options)) {
      return void 0;
    }
    try {
      const copy = JSON.parse(JSON.stringify(options));
      return Object.keys(copy).length ? copy : void 0;
    } catch {
      return void 0;
    }
  }
  __name(cloneRequestOptions, "cloneRequestOptions");
  function pickPositiveIntField(raw, keys) {
    if (!raw || typeof raw !== "object") {
      return void 0;
    }
    const lowerMap = new Map(
      Object.entries(raw).map(([k, v]) => [String(k).toLowerCase(), v])
    );
    for (const key of keys) {
      const value = Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : lowerMap.get(String(key).toLowerCase());
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) {
        return Math.floor(n);
      }
    }
    return void 0;
  }
  __name(pickPositiveIntField, "pickPositiveIntField");
  function collectTokenLimitSources(raw) {
    const sources = [raw];
    for (const value of Object.values(raw)) {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        sources.push(value);
      }
    }
    return sources;
  }
  __name(collectTokenLimitSources, "collectTokenLimitSources");
  function pickTokenLimitFromSources(sources, keys) {
    for (const source of sources) {
      const value = pickPositiveIntField(source, keys);
      if (value != null) {
        return value;
      }
    }
    return void 0;
  }
  __name(pickTokenLimitFromSources, "pickTokenLimitFromSources");
  function readModelTokenLimits(raw) {
    if (!raw || typeof raw !== "object") {
      return {};
    }
    const sources = collectTokenLimitSources(raw);
    const contextWindow = pickTokenLimitFromSources(sources, [
      "max_input_tokens",
      "maxInputTokens",
      "max_input",
      "maxInput",
      "input_tokens",
      "inputTokens",
      "context_window",
      "contextWindow",
      "context_length",
      "contextLength",
      "max_context_tokens",
      "maxContextTokens",
      "max_context",
      "maxContext",
      "context"
    ]);
    const maxOutputTokens = pickTokenLimitFromSources(sources, [
      "max_output_tokens",
      "maxOutputTokens",
      "max_output",
      "maxOutput",
      "max_completion_tokens",
      "maxCompletionTokens",
      "output_tokens",
      "outputTokens",
      "completion_tokens",
      "completionTokens",
      "output"
    ]) ?? pickTokenLimitFromSources(sources, ["max_tokens", "maxTokens"]);
    const limits = {};
    if (contextWindow != null && contextWindow >= 1024) {
      limits.contextWindow = contextWindow;
    }
    if (maxOutputTokens != null) {
      limits.maxOutputTokens = maxOutputTokens;
    }
    return limits;
  }
  __name(readModelTokenLimits, "readModelTokenLimits");
  function normalizeModelEntry(raw) {
    if (typeof raw === "string") {
      const id2 = raw.trim();
      return id2 ? { id: id2, label: id2 } : null;
    }
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const id = String(
      pickField(raw, [
        "id",
        "model",
        "model_id",
        "modelId",
        "modelID",
        "slug",
        "value",
        "key"
      ]) || ""
    ).trim();
    if (!id) {
      return null;
    }
    const label = String(
      pickField(raw, [
        "label",
        "title",
        "name",
        "displayName",
        "display_name",
        "display",
        "text",
        "description"
      ]) || ""
    ).trim() || id;
    const limits = readModelTokenLimits(raw);
    const visionRaw = pickField(raw, [
      "supportsVision",
      "supports_vision",
      "vision",
      "multimodal"
    ]);
    const visionFromArchitecture = readVisionFromArchitecture(raw);
    const requestOptions = readModelRequestOptions(raw);
    const providerId = String(
      pickField(raw, [
        "providerId",
        "provider_id",
        "provider",
        "providerID"
      ]) || ""
    ).trim();
    const model = { id, label, enabled: true };
    if (providerId) {
      model.providerId = providerId;
    }
    if (limits.contextWindow) {
      model.contextWindow = limits.contextWindow;
    }
    if (limits.maxOutputTokens) {
      model.maxOutputTokens = limits.maxOutputTokens;
    }
    if (requestOptions) {
      model.requestOptions = requestOptions;
    }
    if (visionRaw === true || visionRaw === "true" || visionRaw === 1 || visionFromArchitecture === true) {
      model.supportsVision = true;
    } else if ((visionRaw === false || visionRaw === "false" || visionRaw === 0) && !guessModelSupportsVision(id) || // Explicit opencode modalities without "image" — text-only model.
    visionRaw == null && visionFromArchitecture === false) {
      model.supportsVision = false;
    }
    return model;
  }
  __name(normalizeModelEntry, "normalizeModelEntry");
  function wireModelId(model) {
    const explicit = String(model?.apiModelId || "").trim();
    if (explicit) {
      return explicit;
    }
    const id = String(model?.id || "").trim();
    const provider = String(model?.providerId || "").trim();
    const prefix = provider ? `${provider}/` : "";
    return prefix && id.startsWith(prefix) && id.length > prefix.length ? id.slice(prefix.length) : id;
  }
  __name(wireModelId, "wireModelId");
  function cloneModel(model) {
    return {
      id: model.id || "",
      label: model.label || "",
      providerId: model.providerId || "",
      apiModelId: model.apiModelId || "",
      contextWindow: model.contextWindow,
      maxOutputTokens: model.maxOutputTokens,
      enabled: model.enabled !== false,
      favorite: model.favorite === true,
      supportsVision: typeof model.supportsVision === "boolean" ? model.supportsVision : guessModelSupportsVision(model.id),
      requestOptions: cloneRequestOptions(model.requestOptions),
      ...model.pluginId ? { pluginId: model.pluginId } : {}
    };
  }
  __name(cloneModel, "cloneModel");
  function sortSettingsModels() {
    import_panel_state7.panelState.settingsModels.sort((a, b) => {
      const favA = a.favorite === true ? 0 : 1;
      const favB = b.favorite === true ? 0 : 1;
      if (favA !== favB) {
        return favA - favB;
      }
      const labelA = String(a.label || a.id || "").trim();
      const labelB = String(b.label || b.id || "").trim();
      const byLabel = labelA.localeCompare(labelB, "ru", {
        sensitivity: "base",
        numeric: true
      });
      if (byLabel !== 0) {
        return byLabel;
      }
      return String(a.id || "").localeCompare(String(b.id || ""), "ru", {
        sensitivity: "base",
        numeric: true
      });
    });
  }
  __name(sortSettingsModels, "sortSettingsModels");
  function upsertModels(incoming, defaultProviderId) {
    const fallbackProvider = String(defaultProviderId || "").trim();
    const byId = /* @__PURE__ */ new Map();
    const rowKey = /* @__PURE__ */ __name((m) => `${String(m.providerId || "").trim()}|${String(m.id || "").trim()}`, "rowKey");
    for (const model of import_panel_state7.panelState.settingsModels) {
      const id = String(model.id || "").trim();
      if (id) {
        byId.set(rowKey(model), cloneModel(model));
      }
    }
    let added = 0;
    let updated = 0;
    for (const item of incoming) {
      const model = normalizeModelEntry(item);
      if (!model) {
        continue;
      }
      const providerId = String(model.providerId || "").trim() || fallbackProvider;
      const key = `${providerId}|${model.id}`;
      if (byId.has(key)) {
        const prev = byId.get(key);
        byId.set(key, {
          id: model.id,
          label: modelLabelWithProvider(
            providerId,
            model.label || prev.label || model.id
          ),
          apiModelId: model.apiModelId || prev.apiModelId || "",
          providerId: providerId || prev.providerId || "",
          contextWindow: model.contextWindow || prev.contextWindow || void 0,
          maxOutputTokens: model.maxOutputTokens || prev.maxOutputTokens || void 0,
          enabled: prev.enabled !== false,
          favorite: prev.favorite === true,
          supportsVision: typeof model.supportsVision === "boolean" ? model.supportsVision : typeof prev.supportsVision === "boolean" ? prev.supportsVision : guessModelSupportsVision(model.id),
          requestOptions: cloneRequestOptions(
            model.requestOptions || prev.requestOptions
          )
        });
        updated += 1;
      } else {
        const next = cloneModel(model);
        next.providerId = providerId || next.providerId || "";
        next.label = modelLabelWithProvider(
          next.providerId,
          next.label || next.id
        );
        next.enabled = false;
        byId.set(`${next.providerId || ""}|${model.id}`, next);
        added += 1;
      }
    }
    import_panel_state7.panelState.settingsModels = Array.from(byId.values());
    sortSettingsModels();
    renderSettingsModels();
    return { added, updated, total: import_panel_state7.panelState.settingsModels.filter((m) => m.id).length };
  }
  __name(upsertModels, "upsertModels");
  function addMissingModelsFromIds(ids, providerId) {
    const provider = String(providerId || "").trim();
    const existing = new Set(
      import_panel_state7.panelState.settingsModels.map((m) => `${String(m.providerId || "").trim()}|${String(m.id || "").trim()}`).filter((k) => !k.endsWith("|"))
    );
    const incoming = [];
    let skipped = 0;
    for (const raw of ids) {
      const id = String(raw || "").trim();
      if (!id) {
        continue;
      }
      const key = `${provider}|${id}`;
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      const extra = fetchModelsById.get(id) || {};
      const idTaken = import_panel_state7.panelState.settingsModels.some(
        (m) => String(m.id || "").trim() === id
      );
      const pickerId = idTaken ? `${provider}/${id}` : id;
      incoming.push({
        id: pickerId,
        apiModelId: idTaken ? id : "",
        label: modelLabelWithProvider(provider, extra.label || id),
        providerId: provider,
        contextWindow: extra.contextWindow,
        maxOutputTokens: extra.maxOutputTokens,
        enabled: true,
        supportsVision: guessModelSupportsVision(id)
      });
      existing.add(key);
    }
    if (!incoming.length) {
      return { added: 0, skipped, total: import_panel_state7.panelState.settingsModels.filter((m) => m.id).length };
    }
    const result = upsertModels(incoming, provider);
    return { added: result.added, skipped, total: result.total };
  }
  __name(addMissingModelsFromIds, "addMissingModelsFromIds");
  function fillExistingModelLimitsFromFetch() {
    const provider = String(fetchModelsProviderId || "").trim();
    let changed = 0;
    for (const model of import_panel_state7.panelState.settingsModels) {
      const id = String(model.id || "").trim();
      if (!id) {
        continue;
      }
      const extra = fetchModelsById.get(id);
      if (!extra) {
        continue;
      }
      const modelProvider = String(model.providerId || "").trim();
      if (provider && modelProvider && modelProvider !== provider) {
        continue;
      }
      if (!model.contextWindow && extra.contextWindow) {
        model.contextWindow = extra.contextWindow;
        changed += 1;
      }
      if (!model.maxOutputTokens && extra.maxOutputTokens) {
        model.maxOutputTokens = extra.maxOutputTokens;
        changed += 1;
      }
    }
    if (changed) {
      renderSettingsModels();
      schedulePersistSettings(0);
    }
    return changed;
  }
  __name(fillExistingModelLimitsFromFetch, "fillExistingModelLimitsFromFetch");
  function providerById(providerId) {
    const id = String(providerId || "").trim();
    if (!id) {
      return null;
    }
    return settingsProviders.find((p) => p.id === id) || null;
  }
  __name(providerById, "providerById");
  function setFetchModelsHint(el, text, isError) {
    if (!el) {
      return;
    }
    if (!text) {
      el.hidden = true;
      el.textContent = "";
      el.classList.remove("is-error");
      return;
    }
    el.hidden = false;
    el.textContent = text;
    el.classList.toggle("is-error", Boolean(isError));
  }
  __name(setFetchModelsHint, "setFetchModelsHint");
  function resetFetchModelsState() {
    fetchModelsIds = [];
    fetchModelsById = /* @__PURE__ */ new Map();
    fetchModelsSelected = /* @__PURE__ */ new Set();
    fetchModelsExisting = /* @__PURE__ */ new Set();
    fetchModelsLoading = false;
    fetchModelsError = "";
  }
  __name(resetFetchModelsState, "resetFetchModelsState");
  function currentFetchListEls() {
    if (fetchModelsTarget === "editApi") {
      return {
        list: modelEditApiList,
        status: modelEditApiStatus,
        searchWrap: modelEditApiSearchWrap,
        search: modelEditApiSearch,
        selectBtn: modelEditApiSelectNewBtn,
        selectWrap: null
      };
    }
    return {
      list: fetchModelsList,
      status: fetchModelsStatus,
      searchWrap: fetchModelsSearchWrap,
      search: fetchModelsSearch,
      selectBtn: fetchModelsSelectNewBtn,
      selectWrap: fetchModelsSelectWrap
    };
  }
  __name(currentFetchListEls, "currentFetchListEls");
  function renderFetchModelsPicker() {
    const els = currentFetchListEls();
    const filter = String(els.search?.value || "").trim().toLowerCase();
    const newIds = fetchModelsIds.filter((id) => !fetchModelsExisting.has(id));
    const ids = filter ? newIds.filter((id) => id.toLowerCase().includes(filter)) : newIds.slice();
    const staleIds = fetchStaleModelIds();
    const staleShown = filter ? staleIds.filter((id) => id.toLowerCase().includes(filter)) : staleIds;
    const hasNew = newIds.length > 0;
    const hasChanges = hasNew || staleIds.length > 0;
    const showList = hasChanges && !fetchModelsLoading && !fetchModelsError;
    if (els.searchWrap) {
      els.searchWrap.hidden = !showList;
    }
    if (els.selectWrap) {
      els.selectWrap.hidden = true;
    }
    if (els.selectBtn) {
      els.selectBtn.hidden = true;
    }
    if (els.list) {
      els.list.hidden = !showList;
      els.list.innerHTML = "";
    }
    if (fetchModelsLoading) {
      setFetchModelsHint(els.status, t("fetchModelsLoading"), false);
      if (fetchModelsAddBtn && fetchModelsTarget === "modal") {
        fetchModelsAddBtn.disabled = true;
      }
      syncFetchModelsAddEnabled();
      return;
    }
    if (fetchModelsError) {
      setFetchModelsHint(
        els.status,
        t("fetchModelsFailed", fetchModelsError),
        true
      );
      if (fetchModelsAddBtn && fetchModelsTarget === "modal") {
        fetchModelsAddBtn.disabled = true;
      }
      syncFetchModelsAddEnabled();
      return;
    }
    if (!fetchModelsIds.length) {
      setFetchModelsHint(els.status, t("fetchModelsEmpty"), false);
      if (fetchModelsAddBtn && fetchModelsTarget === "modal") {
        fetchModelsAddBtn.disabled = true;
      }
      syncFetchModelsAddEnabled();
      return;
    }
    if (!hasChanges) {
      setFetchModelsHint(
        els.status,
        t("fetchModelsNoneNew", fetchModelsIds.length),
        false
      );
      syncFetchModelsAddEnabled();
      return;
    }
    setFetchModelsHint(
      els.status,
      t("fetchModelsCount", fetchModelsIds.length, newIds.length, staleIds.length),
      false
    );
    if (!els.list) {
      syncFetchModelsAddEnabled();
      return;
    }
    for (const id of ids) {
      const row = document.createElement("div");
      row.className = "settings-fetch-model-row is-readonly";
      row.innerHTML = `<span class="settings-fetch-model-id"></span>`;
      row.querySelector(".settings-fetch-model-id").textContent = id;
      els.list.appendChild(row);
    }
    for (const id of staleShown) {
      const row = document.createElement("div");
      row.className = "settings-fetch-model-row is-readonly is-removed";
      row.title = t("fetchModelsWillRemove");
      row.innerHTML = DELETE_ICON + `<span class="settings-fetch-model-id"></span>`;
      row.querySelector(".settings-fetch-model-id").textContent = id;
      els.list.appendChild(row);
    }
    syncFetchModelsAddEnabled();
  }
  __name(renderFetchModelsPicker, "renderFetchModelsPicker");
  function fetchStaleModelIds() {
    const provider = String(fetchModelsProviderId || "").trim();
    if (!provider || fetchModelsLoading || fetchModelsError || !fetchModelsIds.length) {
      return [];
    }
    const listed = new Set(fetchModelsIds.map((id) => String(id || "").trim()));
    return import_panel_state7.panelState.settingsModels.filter((m) => String(m.providerId || "").trim() === provider).map((m) => wireModelId(m)).filter((id) => id && !listed.has(id));
  }
  __name(fetchStaleModelIds, "fetchStaleModelIds");
  function syncFetchModelsAddEnabled() {
    const selectedNew = Array.from(fetchModelsSelected).filter(
      (id) => !fetchModelsExisting.has(id)
    );
    const hasChanges = selectedNew.length > 0 || fetchStaleModelIds().length > 0;
    if (fetchModelsAddBtn && fetchModelsTarget === "modal") {
      fetchModelsAddBtn.disabled = fetchModelsLoading || Boolean(fetchModelsError) || !hasChanges;
    }
    if (modelEditDoneBtn && fetchModelsTarget === "editApi" && modelEditMode === "api") {
      modelEditDoneBtn.disabled = fetchModelsLoading || Boolean(fetchModelsError) || !hasChanges;
      if (!fetchModelsLoading && !fetchModelsError && fetchModelsIds.length === 0) {
        modelEditDoneBtn.disabled = true;
      }
    }
  }
  __name(syncFetchModelsAddEnabled, "syncFetchModelsAddEnabled");
  function selectNewFetchModels() {
    fetchModelsSelected = new Set(
      fetchModelsIds.filter((id) => !fetchModelsExisting.has(id))
    );
    renderFetchModelsPicker();
  }
  __name(selectNewFetchModels, "selectNewFetchModels");
  function requestProviderModels(providerId, target) {
    const provider = providerById(providerId);
    if (!provider) {
      setModelsHint(t("fetchModelsNeedProvider"), true);
      return false;
    }
    const baseUrl = String(provider.baseUrl || "").trim().replace(/\/$/, "");
    if (!baseUrl) {
      setModelsHint(t("fetchModelsNeedBaseUrl"), true);
      return false;
    }
    fetchModelsTarget = target === "editApi" ? "editApi" : "modal";
    fetchModelsProviderId = provider.id;
    fetchModelsRequestId += 1;
    const requestId = `fetch-models-${fetchModelsRequestId}`;
    fetchModelsActiveRequestId = requestId;
    resetFetchModelsState();
    fetchModelsLoading = true;
    fetchModelsExisting = new Set(
      import_panel_state7.panelState.settingsModels.filter((m) => String(m.providerId || "").trim() === provider.id).map((m) => wireModelId(m)).filter(Boolean)
    );
    renderFetchModelsPicker();
    host.postMessage({
      type: "listProviderModels",
      requestId,
      providerId: provider.id,
      baseUrl,
      apiKey: provider.apiKey || "",
      rejectUnauthorized: settingsRejectUnauthorized ? settingsRejectUnauthorized.checked : false
    });
    return requestId;
  }
  __name(requestProviderModels, "requestProviderModels");
  function openFetchModelsModal(providerIndex) {
    if (!fetchModelsModal) {
      return;
    }
    const provider = settingsProviders[providerIndex];
    if (!provider) {
      return;
    }
    if (fetchModelsTitle) {
      const name = provider.name || provider.id || t("providerTitle");
      fetchModelsTitle.textContent = `${t("fetchModelsTitle")} \xB7 ${name}`;
    }
    if (fetchModelsSearch) {
      fetchModelsSearch.value = "";
    }
    fetchModelsModal.hidden = false;
    if (!requestProviderModels(provider.id, "modal")) {
      closeFetchModelsModal();
    }
  }
  __name(openFetchModelsModal, "openFetchModelsModal");
  function closeFetchModelsModal() {
    if (!fetchModelsModal) {
      return;
    }
    fetchModelsModal.hidden = true;
    if (fetchModelsTarget === "modal") {
      resetFetchModelsState();
      fetchModelsProviderId = "";
    }
  }
  __name(closeFetchModelsModal, "closeFetchModelsModal");
  function applyFetchedModels() {
    const selectedNew = Array.from(fetchModelsSelected).filter(
      (id) => !fetchModelsExisting.has(id)
    );
    const stale = new Set(fetchStaleModelIds());
    if (!selectedNew.length && !stale.size) {
      if (fetchModelsTarget === "editApi") {
        setFetchModelsHint(modelEditApiStatus, t("fetchModelsNoneSelected"), true);
      } else {
        setFetchModelsHint(fetchModelsStatus, t("fetchModelsNoneSelected"), true);
      }
      return false;
    }
    const provider = String(fetchModelsProviderId || "").trim();
    let removed = 0;
    if (stale.size) {
      const before = import_panel_state7.panelState.settingsModels.length;
      import_panel_state7.panelState.settingsModels = import_panel_state7.panelState.settingsModels.filter(
        (m) => String(m.providerId || "").trim() !== provider || !stale.has(wireModelId(m))
      );
      removed = before - import_panel_state7.panelState.settingsModels.length;
    }
    const result = selectedNew.length ? addMissingModelsFromIds(selectedNew, fetchModelsProviderId) : { added: 0, skipped: 0 };
    if (removed) {
      renderSettingsModels();
    }
    setModelsHint(t("fetchModelsDone", result.added, result.skipped, removed));
    schedulePersistSettings(0);
    return true;
  }
  __name(applyFetchedModels, "applyFetchedModels");
  function normalizeListedProviderModel(item) {
    if (typeof item === "string") {
      const id2 = item.trim();
      return id2 ? { id: id2 } : null;
    }
    if (!item || typeof item !== "object") {
      return null;
    }
    const id = String(item.id || "").trim();
    if (!id) {
      return null;
    }
    const model = { id };
    const label = String(item.label || "").trim();
    if (label && label !== id) {
      model.label = label;
    }
    const limits = readModelTokenLimits(item);
    if (limits.contextWindow) {
      model.contextWindow = limits.contextWindow;
    }
    if (limits.maxOutputTokens) {
      model.maxOutputTokens = limits.maxOutputTokens;
    }
    return model;
  }
  __name(normalizeListedProviderModel, "normalizeListedProviderModel");
  function onProviderModelsListed(msg) {
    const requestId = String(msg?.requestId || "");
    if (!requestId || requestId !== fetchModelsActiveRequestId) {
      return;
    }
    if (String(msg.providerId || "") !== fetchModelsProviderId) {
      return;
    }
    fetchModelsLoading = false;
    if (msg.error) {
      fetchModelsError = String(msg.error);
      fetchModelsIds = [];
      fetchModelsById = /* @__PURE__ */ new Map();
      fetchModelsSelected = /* @__PURE__ */ new Set();
    } else {
      fetchModelsError = "";
      const listed = Array.isArray(msg.models) ? msg.models.map(normalizeListedProviderModel).filter(Boolean) : [];
      fetchModelsById = new Map(listed.map((model) => [model.id, model]));
      fetchModelsIds = listed.map((model) => model.id);
      fetchModelsSelected = new Set(
        fetchModelsIds.filter((id) => !fetchModelsExisting.has(id))
      );
      fillExistingModelLimitsFromFetch();
    }
    renderFetchModelsPicker();
  }
  __name(onProviderModelsListed, "onProviderModelsListed");
  function looksLikeModelEntry(item) {
    if (typeof item === "string") {
      return Boolean(item.trim());
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return false;
    }
    return Boolean(
      pickField(item, [
        "id",
        "model",
        "model_id",
        "modelId",
        "modelID",
        "slug",
        "value",
        "key",
        "name"
      ])
    );
  }
  __name(looksLikeModelEntry, "looksLikeModelEntry");
  function extractModelsList(parsed) {
    if (Array.isArray(parsed)) {
      return parsed;
    }
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    if (looksLikeModelEntry(parsed)) {
      return [parsed];
    }
    const wrapperKeys = [
      "models",
      "data",
      "items",
      "results",
      "list",
      "model_list",
      "modelList",
      "available_models",
      "availableModels",
      "choices",
      "entries",
      "values",
      "records",
      "payload",
      "response",
      "body",
      "result"
    ];
    for (const key of wrapperKeys) {
      const value = pickField(parsed, [key]);
      if (Array.isArray(value)) {
        return value;
      }
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const nested = extractModelsList(value);
        if (nested) {
          return nested;
        }
      }
    }
    for (const value of Object.values(parsed)) {
      if (!Array.isArray(value) || !value.length) {
        continue;
      }
      if (value.some(looksLikeModelEntry)) {
        return value;
      }
    }
    return modelsFromKeyedMap(parsed);
  }
  __name(extractModelsList, "extractModelsList");
  function modelsFromKeyedMap(parsed) {
    const provider = pickField(parsed, ["provider", "providers"]);
    if (provider && typeof provider === "object" && !Array.isArray(provider)) {
      const fromProviders = [];
      for (const entry of Object.values(provider)) {
        const models2 = entry && typeof entry === "object" ? pickField(entry, ["models"]) : null;
        if (models2 && typeof models2 === "object" && !Array.isArray(models2)) {
          fromProviders.push(...modelsFromKeyedMap(models2) || []);
        }
      }
      if (fromProviders.length) {
        return fromProviders;
      }
    }
    const entries = Object.entries(parsed);
    if (!entries.length || !entries.every(
      ([key, value]) => String(key).trim() && (value === true || value && typeof value === "object" && !Array.isArray(value))
    )) {
      return null;
    }
    return entries.map(([key, value]) => {
      const body = value && typeof value === "object" ? value : {};
      const ownId = pickField(body, ["id", "model", "model_id", "modelId"]);
      return { ...body, id: String(ownId || key).trim() };
    });
  }
  __name(modelsFromKeyedMap, "modelsFromKeyedMap");
  function parseLooseKeyedModels(text) {
    let inner = text;
    if (inner.startsWith("[") && inner.endsWith("]")) {
      inner = inner.slice(1, -1).trim();
    }
    inner = inner.replace(/,\s*$/, "");
    if (!inner.startsWith('"')) {
      return void 0;
    }
    try {
      const parsed = JSON.parse(`{${inner}}`);
      return parsed && typeof parsed === "object" ? parsed : void 0;
    } catch {
      return void 0;
    }
  }
  __name(parseLooseKeyedModels, "parseLooseKeyedModels");
  function parseModelsJson(raw) {
    const text = String(raw || "").trim();
    if (!text) {
      throw new Error(t("pasteModelJson"));
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = parseLooseKeyedModels(text);
      if (parsed === void 0) {
        throw new Error(t("invalidJson"));
      }
    }
    const items = extractModelsList(parsed);
    if (!items) {
      throw new Error(t("noModelListInJson"));
    }
    return items;
  }
  __name(parseModelsJson, "parseModelsJson");
  function resolveProviderFromModelForm() {
    let providerId = modelEditProvider ? modelEditProvider.value.trim() : "";
    if (providerId === NEW_PROVIDER_VALUE) {
      const createdId = createProviderFromModelForm();
      if (!createdId) {
        return null;
      }
      providerId = createdId;
      clearModelNewProviderFields();
      fillModelProviderSelect(providerId);
    }
    if (!providerId) {
      return null;
    }
    return providerId;
  }
  __name(resolveProviderFromModelForm, "resolveProviderFromModelForm");
  function importModelsFromJson() {
    try {
      const providerId = resolveProviderFromModelForm();
      if (!providerId) {
        if (modelEditProvider?.value === NEW_PROVIDER_VALUE) {
          return false;
        }
        throw new Error(t("providerRequired"));
      }
      const items = parseModelsJson(settingsModelsJson?.value || "");
      const normalized = items.map((item) => normalizeModelEntry(item)).filter(Boolean);
      if (!normalized.length) {
        throw new Error(t("noModelsWithId"));
      }
      const result = upsertModels(normalized, providerId);
      setJsonHint(t("doneImport", result.added, result.updated, result.total));
      return true;
    } catch (error) {
      setJsonHint(error.message || t("importFailed"), true);
      return false;
    }
  }
  __name(importModelsFromJson, "importModelsFromJson");
  function exportModelsToJson() {
    const payload = import_panel_state7.panelState.settingsModels.filter((m) => String(m.id || "").trim()).map((m) => {
      const row = {
        id: m.id,
        label: m.label || m.id
      };
      if (m.contextWindow) {
        row.contextWindow = m.contextWindow;
      }
      if (m.maxOutputTokens) {
        row.maxOutputTokens = m.maxOutputTokens;
      }
      if (typeof m.supportsVision === "boolean") {
        row.supportsVision = m.supportsVision;
      }
      if (m.requestOptions) {
        row.options = m.requestOptions;
      }
      return row;
    });
    const text = JSON.stringify(payload, null, 2);
    if (settingsModelsJson) {
      settingsModelsJson.value = text;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => setJsonHint(t("listCopied")),
        () => setJsonHint(t("jsonFilledBelow"))
      );
    } else {
      setJsonHint(t("jsonFilledBelow"));
    }
  }
  __name(exportModelsToJson, "exportModelsToJson");
  function firstEnabledSettingsModelId() {
    const model = import_panel_state7.panelState.settingsModels.find(
      (m) => String(m.id || "").trim() && m.enabled !== false
    );
    return model ? String(model.id).trim() : "";
  }
  __name(firstEnabledSettingsModelId, "firstEnabledSettingsModelId");
  function syncDefaultModelSelect() {
    import_panel_state7.panelState.settingsDefaultModelId = firstEnabledSettingsModelId();
  }
  __name(syncDefaultModelSelect, "syncDefaultModelSelect");
  function setModelEditMode(mode) {
    modelEditMode = mode === "json" ? "json" : mode === "api" ? "api" : "manual";
    if (modelEditTabs) {
      modelEditTabs.querySelectorAll("[data-model-mode]").forEach((btn) => {
        btn.classList.toggle(
          "is-active",
          btn.getAttribute("data-model-mode") === modelEditMode
        );
      });
    }
    if (modelEditManualPane) {
      modelEditManualPane.hidden = modelEditMode !== "manual";
    }
    if (modelEditJsonPane) {
      modelEditJsonPane.hidden = modelEditMode !== "json";
    }
    if (modelEditApiPane) {
      modelEditApiPane.hidden = modelEditMode !== "api";
    }
    if (modelEditDoneBtn) {
      modelEditDoneBtn.disabled = false;
      if (modelEditMode === "json") {
        modelEditDoneBtn.textContent = t("apply");
      } else if (modelEditMode === "api") {
        modelEditDoneBtn.textContent = t("fetchModelsAddSelected");
      } else {
        modelEditDoneBtn.textContent = t("done");
      }
    }
    if (modelEditMode === "api") {
      fetchModelsTarget = "editApi";
      if (modelEditApiSearch) {
        modelEditApiSearch.value = "";
      }
      const providerId = modelEditProvider?.value?.trim() || "";
      if (providerId && providerId !== NEW_PROVIDER_VALUE) {
        requestProviderModels(providerId, "editApi");
      } else {
        resetFetchModelsState();
        setFetchModelsHint(
          modelEditApiStatus,
          t("fetchModelsNeedProvider"),
          true
        );
        if (modelEditApiList) {
          modelEditApiList.hidden = true;
          modelEditApiList.innerHTML = "";
        }
        if (modelEditApiSearchWrap) modelEditApiSearchWrap.hidden = true;
        if (modelEditApiSelectNewBtn) modelEditApiSelectNewBtn.hidden = true;
        if (modelEditDoneBtn) modelEditDoneBtn.disabled = true;
      }
    }
  }
  __name(setModelEditMode, "setModelEditMode");
  function openModelEditModal(index) {
    if (!modelEditModal) {
      return;
    }
    modelEditIndex = index;
    const isNew = index === -1;
    const model = isNew ? {
      id: "",
      label: "",
      providerId: "",
      contextWindow: void 0,
      maxOutputTokens: void 0
    } : import_panel_state7.panelState.settingsModels[index] || { id: "", label: "", providerId: "" };
    if (modelEditTitle) {
      modelEditTitle.textContent = isNew ? t("addModels") : t("modelSettings");
    }
    if (modelEditTabs) {
      modelEditTabs.hidden = !isNew;
    }
    setModelEditMode("manual");
    setJsonHint("");
    clearModelNewProviderFields();
    if (modelEditId) {
      modelEditId.value = model.id || "";
    }
    if (modelEditLabel) {
      modelEditLabel.value = model.label || "";
    }
    const preferredProvider = isNew ? (import_panel_state7.panelState.selectedSettingsProviderKey && import_panel_state7.panelState.selectedSettingsProviderKey !== ORPHANS_PROVIDER_KEY ? import_panel_state7.panelState.selectedSettingsProviderKey : primaryProviderId()) || NEW_PROVIDER_VALUE : model.providerId || primaryProviderId() || NEW_PROVIDER_VALUE;
    fillModelProviderSelect(preferredProvider);
    syncModelNewProviderFields();
    if (modelEditContext) {
      modelEditContext.value = model.contextWindow && Number(model.contextWindow) > 0 ? String(model.contextWindow) : "";
    }
    if (modelEditOutput) {
      modelEditOutput.value = model.maxOutputTokens && Number(model.maxOutputTokens) > 0 ? String(model.maxOutputTokens) : "";
    }
    if (modelEditVision) {
      modelEditVision.checked = typeof model.supportsVision === "boolean" ? model.supportsVision : guessModelSupportsVision(model.id);
    }
    if (isNew && settingsModelsJson && !settingsModelsJson.value.trim()) {
      settingsModelsJson.value = "";
    }
    modelEditModal.hidden = false;
    if (modelEditProvider?.value === NEW_PROVIDER_VALUE) {
      modelEditNewProviderId?.focus();
    } else {
      modelEditId?.focus();
    }
  }
  __name(openModelEditModal, "openModelEditModal");
  function closeModelEditModal() {
    if (!modelEditModal) {
      return;
    }
    modelEditModal.hidden = true;
    modelEditIndex = null;
    setModelEditMode("manual");
    setJsonHint("");
    clearModelNewProviderFields();
    if (modelEditDoneBtn) {
      modelEditDoneBtn.disabled = false;
      modelEditDoneBtn.textContent = t("done");
    }
    if (modelEditNewProvider) {
      modelEditNewProvider.hidden = true;
    }
  }
  __name(closeModelEditModal, "closeModelEditModal");
  function applyModelEditModal() {
    if (modelEditIndex === -1 && modelEditMode === "json") {
      if (importModelsFromJson()) {
        closeModelEditModal();
        setModelsHint(t("modelsAddedFromJson"));
        schedulePersistSettings(0);
      }
      return;
    }
    if (modelEditIndex === -1 && modelEditMode === "api") {
      if (applyFetchedModels()) {
        closeModelEditModal();
      }
      return;
    }
    const id = modelEditId ? modelEditId.value.trim() : "";
    if (!id) {
      setModelsHint(t("modelIdRequired"), true);
      setModelEditMode("manual");
      modelEditId?.focus();
      return;
    }
    const providerId = resolveProviderFromModelForm();
    if (!providerId) {
      setModelsHint(t("providerRequired"), true);
      setModelEditMode("manual");
      if (modelEditProvider?.value === NEW_PROVIDER_VALUE) {
        modelEditNewProviderId?.focus();
      } else {
        modelEditProvider?.focus();
      }
      return;
    }
    const label = modelEditLabel ? modelEditLabel.value.trim() : "";
    const contextWindow = Number(modelEditContext?.value);
    const maxOutputTokens = Number(modelEditOutput?.value);
    const next = {
      id,
      label: modelLabelWithProvider(providerId, label || id),
      providerId,
      enabled: true,
      supportsVision: modelEditVision ? Boolean(modelEditVision.checked) : false
    };
    if (Number.isFinite(contextWindow) && contextWindow >= 1024) {
      next.contextWindow = Math.floor(contextWindow);
    }
    if (Number.isFinite(maxOutputTokens) && maxOutputTokens > 0) {
      next.maxOutputTokens = Math.floor(maxOutputTokens);
    }
    if (modelEditIndex === -1) {
      const existing = import_panel_state7.panelState.settingsModels.findIndex((m) => m.id === id);
      if (existing >= 0) {
        const prev = import_panel_state7.panelState.settingsModels[existing];
        import_panel_state7.panelState.settingsModels[existing] = {
          ...next,
          enabled: prev.enabled !== false,
          favorite: prev.favorite === true,
          requestOptions: cloneRequestOptions(prev.requestOptions)
        };
      } else {
        import_panel_state7.panelState.settingsModels.push({ ...next, enabled: false });
      }
    } else if (Number.isFinite(modelEditIndex) && modelEditIndex >= 0 && modelEditIndex < import_panel_state7.panelState.settingsModels.length) {
      const prev = import_panel_state7.panelState.settingsModels[modelEditIndex];
      const duplicate = import_panel_state7.panelState.settingsModels.findIndex(
        (m, i) => i !== modelEditIndex && m.id === id
      );
      if (duplicate >= 0) {
        setModelsHint(`A model with id "${id}" already exists.`, true);
        return;
      }
      import_panel_state7.panelState.settingsModels[modelEditIndex] = {
        ...next,
        enabled: prev.enabled !== false,
        favorite: prev.favorite === true,
        // Manual form has no field for model JSON `options` — keep them.
        requestOptions: cloneRequestOptions(prev.requestOptions)
      };
    }
    closeModelEditModal();
    setModelsHint("");
    setProvidersHint("");
    sortSettingsModels();
    renderSettingsCatalog();
    schedulePersistSettings(0);
  }
  __name(applyModelEditModal, "applyModelEditModal");
  function formatModelTokens(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) {
      return "\u2014";
    }
    return Math.floor(n).toLocaleString("ru-RU");
  }
  __name(formatModelTokens, "formatModelTokens");
  function ensureSettingsModelTip() {
    if (settingsModelTipEl) {
      return settingsModelTipEl;
    }
    settingsModelTipEl = document.createElement("div");
    settingsModelTipEl.className = "settings-model-tip";
    settingsModelTipEl.hidden = true;
    settingsModelTipEl.setAttribute("role", "tooltip");
    const labels = [
      "ID",
      t("name"),
      t("provider"),
      t("contextInput"),
      t("responseOutput"),
      t("status"),
      t("favorite"),
      "Vision"
    ];
    settingsModelTipRows = labels.map((label) => {
      const line = document.createElement("div");
      line.className = "settings-model-tip-row";
      const key = document.createElement("span");
      key.className = "settings-model-tip-key";
      key.textContent = label;
      const val = document.createElement("span");
      val.className = "settings-model-tip-val";
      line.appendChild(key);
      line.appendChild(val);
      settingsModelTipEl.appendChild(line);
      return val;
    });
    document.body.appendChild(settingsModelTipEl);
    return settingsModelTipEl;
  }
  __name(ensureSettingsModelTip, "ensureSettingsModelTip");
  function hideSettingsModelTip() {
    if (settingsModelTipHideTimer) {
      clearTimeout(settingsModelTipHideTimer);
      settingsModelTipHideTimer = null;
    }
    settingsModelTipIndex = null;
    if (settingsModelTipEl) {
      settingsModelTipEl.hidden = true;
    }
  }
  __name(hideSettingsModelTip, "hideSettingsModelTip");
  function fillSettingsModelTip(model) {
    const vals = [
      model.id || "\u2014",
      model.label || model.id || "\u2014",
      providerLabel(model.providerId),
      formatModelTokens(model.contextWindow),
      formatModelTokens(model.maxOutputTokens),
      model.enabled !== false ? t("enabled") : t("disabled"),
      model.favorite === true ? t("yes") : t("no"),
      resolveModelSupportsVision(model) ? t("yes") : t("no")
    ];
    ensureSettingsModelTip();
    for (let i = 0; i < settingsModelTipRows.length; i += 1) {
      settingsModelTipRows[i].textContent = vals[i];
    }
  }
  __name(fillSettingsModelTip, "fillSettingsModelTip");
  function positionSettingsModelTip(anchor) {
    const tip = ensureSettingsModelTip();
    if (!anchor || tip.hidden) {
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const margin = 8;
    const tipWidth = tip.offsetWidth || 220;
    const tipHeight = tip.offsetHeight || 120;
    let left = rect.left;
    if (left + tipWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - tipWidth - margin);
    }
    let top = rect.bottom + 6;
    if (top + tipHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - tipHeight - 6);
    }
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
  __name(positionSettingsModelTip, "positionSettingsModelTip");
  function showSettingsModelTip(anchor, model, index) {
    if (!anchor || !model) {
      return;
    }
    if (settingsModelTipHideTimer) {
      clearTimeout(settingsModelTipHideTimer);
      settingsModelTipHideTimer = null;
    }
    const tip = ensureSettingsModelTip();
    if (settingsModelTipIndex !== index) {
      fillSettingsModelTip(model);
      settingsModelTipIndex = index;
    }
    tip.hidden = false;
    positionSettingsModelTip(anchor);
  }
  __name(showSettingsModelTip, "showSettingsModelTip");
  function scheduleHideSettingsModelTip() {
    if (settingsModelTipHideTimer) {
      clearTimeout(settingsModelTipHideTimer);
    }
    settingsModelTipHideTimer = setTimeout(() => {
      settingsModelTipHideTimer = null;
      hideSettingsModelTip();
    }, 40);
  }
  __name(scheduleHideSettingsModelTip, "scheduleHideSettingsModelTip");
  function readModelsFromDom() {
    return import_panel_state7.panelState.settingsModels.map((m) => cloneModel(m)).filter((m) => String(m.id || "").trim());
  }
  __name(readModelsFromDom, "readModelsFromDom");
  function showSettingsSaveResult(result) {
    if (!settingsSaveStatus) {
      return;
    }
    const ok = !result || result.ok !== false;
    settingsSaveStatus.textContent = ok ? t("saved") : String(result && result.error ? result.error : t("saveFailed"));
    settingsSaveStatus.dataset.state = ok ? "saved" : "error";
    settingsSaveStatus.hidden = false;
    if (settingsSaveStatusTimer) {
      clearTimeout(settingsSaveStatusTimer);
    }
    settingsSaveStatusTimer = setTimeout(() => {
      settingsSaveStatus.hidden = true;
    }, ok ? 1200 : 4e3);
  }
  __name(showSettingsSaveResult, "showSettingsSaveResult");
  function renderProviderConnStatus(status) {
    const id = String(status?.providerId || "").trim();
    if (id) {
      providerConnById[id] = status || providerConnById[id] || {};
      applyProviderStatusDots();
    }
    if (!providerConnStatusEl) {
      return;
    }
    const state2 = status?.state || "unknown";
    const name = String(status?.providerName || status?.providerId || "").trim();
    let text = t("providerConnUnknown");
    if (state2 === "connecting") {
      text = t("providerConnConnecting");
    } else if (state2 === "connected") {
      text = t("providerConnConnected", name);
    } else if (state2 === "error") {
      text = t("providerConnError", status?.message || "");
    }
    providerConnStatusEl.hidden = false;
    providerConnStatusEl.dataset.state = state2;
    providerConnStatusEl.textContent = text;
    providerConnStatusEl.title = name ? `${name}${status?.message ? ` \u2014 ${status.message}` : ""}` : text;
  }
  __name(renderProviderConnStatus, "renderProviderConnStatus");
  function renderFigmaStatus(status) {
    import_panel_state7.panelState.figmaStatus = status || import_panel_state7.panelState.figmaStatus || { state: "disconnected", enabled: true };
    const state2 = import_panel_state7.panelState.figmaStatus.state || "disconnected";
    const mode = import_panel_state7.panelState.figmaStatus.mode || "";
    const toolCount = import_panel_state7.panelState.figmaStatus.toolCount;
    if (settingsFigmaStatus) {
      if (state2 === "connected") {
        settingsFigmaStatus.textContent = t(
          "figmaStatusConnected",
          mode,
          toolCount
        );
      } else if (state2 === "connecting") {
        settingsFigmaStatus.textContent = t("figmaStatusConnecting");
      } else if (state2 === "error") {
        settingsFigmaStatus.textContent = t(
          "figmaStatusError",
          import_panel_state7.panelState.figmaStatus.message || ""
        );
      } else {
        settingsFigmaStatus.textContent = t("figmaStatusDisconnected");
      }
    }
    const connected = state2 === "connected";
    const connecting = state2 === "connecting";
    if (settingsFigmaConnectBtn) {
      settingsFigmaConnectBtn.hidden = connected;
      settingsFigmaConnectBtn.disabled = connecting;
    }
    if (settingsFigmaDisconnectBtn) {
      settingsFigmaDisconnectBtn.hidden = !connected && state2 !== "error";
      settingsFigmaDisconnectBtn.disabled = connecting;
    }
    if (settingsFigmaPatBlock) {
      settingsFigmaPatBlock.hidden = false;
    }
    if (settingsFigmaPatConnectBtn) {
      settingsFigmaPatConnectBtn.disabled = connecting;
    }
    renderMcpServersList();
  }
  __name(renderFigmaStatus, "renderFigmaStatus");

  // media/src/panel/12-settings-mcp-skills.js
  var import_panel_state8 = __toESM(require_panel_state());
  var import_markdown_prep6 = __toESM(require_markdown_prep());
  function getMcpServers() {
    if (Array.isArray(import_panel_state8.panelState.mcpServersCache) && import_panel_state8.panelState.mcpServersCache.length) {
      return import_panel_state8.panelState.mcpServersCache.map((s) => ({
        id: s.id,
        name: s.name || s.id,
        enabled: s.enabled !== false,
        state: s.state || "disconnected",
        mode: s.transport || "",
        tools: Number(s.toolCount) || 0,
        transport: s.detail || String(s.transport || ""),
        error: s.state === "error" ? s.message || "" : "",
        builtin: Boolean(s.builtin),
        hasCredentials: Boolean(s.hasCredentials)
      }));
    }
    const tools = Number(import_panel_state8.panelState.figmaStatus.toolCount) || 0;
    const state2 = import_panel_state8.panelState.figmaStatus.state || "disconnected";
    const mode = import_panel_state8.panelState.figmaStatus.mode || "remote";
    const transport = mode === "pat" ? "stdio \xB7 figma-developer-mcp" : "http \xB7 https://mcp.figma.com/mcp";
    return [
      {
        id: "figma",
        name: t("figma"),
        enabled: import_panel_state8.panelState.figmaStatus.enabled !== false,
        state: state2,
        mode,
        tools,
        transport,
        error: state2 === "error" ? import_panel_state8.panelState.figmaStatus.message || "" : "",
        builtin: true,
        hasCredentials: Boolean(import_panel_state8.panelState.figmaStatus.hasPat)
      }
    ];
  }
  __name(getMcpServers, "getMcpServers");
  function renderMcpServersList() {
    if (!mcpServersList) {
      return;
    }
    const q = String(import_panel_state8.panelState.mcpSearchQuery || "").trim().toLowerCase();
    const servers = getMcpServers().filter((s) => {
      if (!q) {
        return true;
      }
      return s.name.toLowerCase().includes(q) || s.transport.toLowerCase().includes(q) || String(s.error || "").toLowerCase().includes(q);
    });
    if (mcpConfiguredCount) {
      mcpConfiguredCount.textContent = t("mcpConfiguredCount", servers.length);
    }
    if (mcpEmpty) {
      mcpEmpty.hidden = servers.length > 0;
      mcpEmpty.textContent = t("mcpEmpty");
    }
    mcpServersList.innerHTML = "";
    for (const server of servers) {
      const card = document.createElement("article");
      card.className = "mcp-server-card";
      card.dataset.id = server.id;
      const statusClass = server.state === "connected" ? "is-connected" : server.state === "error" ? "is-error" : server.state === "connecting" ? "is-connecting" : "";
      const switchOn = server.state === "connected" || server.state === "connecting";
      card.innerHTML = `<div class="mcp-server-icon"><span class="material-symbols-outlined" aria-hidden="true">electrical_services</span></div><div class="mcp-server-main"><div class="mcp-server-title-row"><span class="mcp-status-dot ${statusClass}" aria-hidden="true"></span><span class="mcp-server-name"></span><span class="mcp-badge"></span><span class="mcp-badge mcp-badge-tools"></span></div><p class="mcp-server-meta"></p><p class="mcp-server-error" hidden></p></div><div class="mcp-server-actions"><label class="mcp-switch" title="${(0, import_markdown_prep6.escapeHtml)(t("mcpEnable"))}"><input type="checkbox" class="mcp-enable-toggle" data-id="${(0, import_markdown_prep6.escapeHtml)(
        server.id
      )}" ${switchOn ? "checked" : ""} /><span class="mcp-switch-track"></span></label><button type="button" class="icon-btn mcp-edit-btn" data-id="${(0, import_markdown_prep6.escapeHtml)(
        server.id
      )}" title="${(0, import_markdown_prep6.escapeHtml)(t("settings"))}" aria-label="${(0, import_markdown_prep6.escapeHtml)(
        t("settings")
      )}"><span class="material-symbols-outlined" aria-hidden="true">settings</span></button><button type="button" class="icon-btn mcp-delete-btn" data-id="${(0, import_markdown_prep6.escapeHtml)(
        server.id
      )}" title="${(0, import_markdown_prep6.escapeHtml)(t("delete"))}" aria-label="${(0, import_markdown_prep6.escapeHtml)(
        t("delete")
      )}"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button></div>`;
      card.querySelector(".mcp-server-name").textContent = server.name;
      const badges = card.querySelectorAll(".mcp-badge");
      if (badges[0]) badges[0].textContent = t("mcpBadgeUser");
      if (badges[1]) badges[1].textContent = t("mcpBadgeTools", server.tools);
      card.querySelector(".mcp-server-meta").textContent = server.transport;
      const errEl = card.querySelector(".mcp-server-error");
      if (server.error) {
        errEl.hidden = false;
        errEl.textContent = server.error;
      }
      mcpServersList.appendChild(card);
    }
  }
  __name(renderMcpServersList, "renderMcpServersList");
  function skillSourceLabel(source) {
    if (source === "workspace") return t("skillsSourceWorkspace");
    if (source === "global") return t("skillsSourceGlobal");
    return t("skillsSourceExtra");
  }
  __name(skillSourceLabel, "skillSourceLabel");
  function renderSkillsSettings() {
    const directories = Array.isArray(import_panel_state8.panelState.skillsCache.directories) ? import_panel_state8.panelState.skillsCache.directories : [];
    if (skillsFoldersList) {
      skillsFoldersList.innerHTML = "";
      for (const dir of directories) {
        const source = dir.source || (dir.removable ? "extra" : "workspace");
        const enabled = dir.enabled !== false;
        const displayPath = dir.displayPath || dir.path || "";
        const absPath = dir.path || "";
        const row = document.createElement("div");
        row.className = "skills-folder-row" + (enabled ? "" : " skills-folder-row--off");
        row.dataset.source = source;
        row.dataset.path = absPath;
        const titles = document.createElement("div");
        titles.className = "skills-folder-titles";
        const title = document.createElement("div");
        title.className = "skills-folder-title";
        title.textContent = skillSourceLabel(source);
        const pathEl = document.createElement("code");
        pathEl.className = "skills-folder-path";
        pathEl.textContent = displayPath;
        pathEl.title = absPath || displayPath;
        titles.appendChild(title);
        titles.appendChild(pathEl);
        const actions = document.createElement("div");
        actions.className = "skills-folder-actions";
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "icon-btn";
        openBtn.setAttribute("data-skills-open", absPath);
        openBtn.title = t("skillsOpen");
        openBtn.setAttribute("aria-label", t("skillsOpen"));
        const openIcon = document.createElement("span");
        openIcon.className = "material-symbols-outlined";
        openIcon.setAttribute("aria-hidden", "true");
        openIcon.textContent = "folder_open";
        openBtn.appendChild(openIcon);
        actions.appendChild(openBtn);
        if (dir.removable) {
          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "icon-btn";
          removeBtn.setAttribute("data-skills-remove-dir", absPath);
          removeBtn.title = t("skillsRemoveFolder");
          removeBtn.setAttribute("aria-label", t("skillsRemoveFolder"));
          const removeIcon = document.createElement("span");
          removeIcon.className = "material-symbols-outlined";
          removeIcon.setAttribute("aria-hidden", "true");
          removeIcon.textContent = "delete";
          removeBtn.appendChild(removeIcon);
          actions.appendChild(removeBtn);
        }
        const toggleLabel = document.createElement("label");
        toggleLabel.className = "mcp-switch";
        toggleLabel.title = t("skillsEnabled");
        const toggle = document.createElement("input");
        toggle.type = "checkbox";
        toggle.checked = enabled;
        toggle.setAttribute("data-skills-source-toggle", source);
        toggle.setAttribute("data-skills-source-path", absPath);
        const track = document.createElement("span");
        track.className = "mcp-switch-track";
        toggleLabel.appendChild(toggle);
        toggleLabel.appendChild(track);
        actions.appendChild(toggleLabel);
        row.appendChild(titles);
        row.appendChild(actions);
        skillsFoldersList.appendChild(row);
      }
    }
  }
  __name(renderSkillsSettings, "renderSkillsSettings");
  function openMcpEditModal(serverId) {
    if (serverId && serverId !== "figma") {
      openMcpCustomEditModal(serverId);
      return;
    }
    if (!mcpEditModal) {
      return;
    }
    if (mcpEditTitle) {
      mcpEditTitle.textContent = t("figma");
    }
    renderFigmaStatus(import_panel_state8.panelState.figmaStatus);
    mcpEditModal.hidden = false;
  }
  __name(openMcpEditModal, "openMcpEditModal");
  function closeMcpEditModal() {
    if (mcpEditModal) {
      mcpEditModal.hidden = true;
    }
  }
  __name(closeMcpEditModal, "closeMcpEditModal");
  function mcpCustomAtlassianKind() {
    const isHttp = mcpCustomTransport && mcpCustomTransport.value === "http";
    if (isHttp) {
      return "";
    }
    const cmd = `${mcpCustomCommand ? mcpCustomCommand.value : ""} ${mcpCustomArgs ? mcpCustomArgs.value : ""}`;
    const env = mcpCustomEnv ? mcpCustomEnv.value : "";
    if (/harbor-confluence/i.test(cmd)) {
      return "confluence";
    }
    const hasJiraUrl = /^\s*JIRA_URL\s*=/m.test(env);
    if (/^\s*CONFLUENCE_URL\s*=/m.test(env) && !hasJiraUrl) {
      return "confluence";
    }
    return /mcp-atlassian|harbor-jira/i.test(cmd) || hasJiraUrl ? "jira" : "";
  }
  __name(mcpCustomAtlassianKind, "mcpCustomAtlassianKind");
  function isMcpCustomJiraForm() {
    return Boolean(mcpCustomAtlassianKind());
  }
  __name(isMcpCustomJiraForm, "isMcpCustomJiraForm");
  function atlassianKey(suffix) {
    return mcpCustomAtlassianKind() === "confluence" ? `mcpConfluence${suffix}` : `mcpJira${suffix}`;
  }
  __name(atlassianKey, "atlassianKey");
  function atlassianUrlEnv() {
    return mcpCustomAtlassianKind() === "confluence" ? "CONFLUENCE_URL" : "JIRA_URL";
  }
  __name(atlassianUrlEnv, "atlassianUrlEnv");
  function jiraUrlFromEnvText(envText) {
    const key = atlassianUrlEnv();
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, "m").exec(String(envText || ""));
    return m ? m[1].trim() : "";
  }
  __name(jiraUrlFromEnvText, "jiraUrlFromEnvText");
  function mergeJiraUrlIntoEnvText(envText, url) {
    const key = atlassianUrlEnv();
    const rest = String(envText || "").split(/\r?\n/).filter((line) => !new RegExp(`^\\s*${key}\\s*=`).test(line));
    return [`${key}=${url}`, ...rest].join("\n").replace(/\n+$/, "");
  }
  __name(mergeJiraUrlIntoEnvText, "mergeJiraUrlIntoEnvText");
  function syncMcpCustomTransportFields() {
    const isHttp = mcpCustomTransport && mcpCustomTransport.value === "http";
    const isJira = isMcpCustomJiraForm();
    const hideAdvanced = isJira && !import_panel_state8.panelState.mcpJiraAdvancedOpen;
    if (mcpCustomStdioFields) {
      mcpCustomStdioFields.hidden = Boolean(isHttp) || hideAdvanced;
    }
    if (mcpCustomHttpFields) {
      mcpCustomHttpFields.hidden = !isHttp;
    }
    if (mcpCustomTransportRow) {
      mcpCustomTransportRow.hidden = hideAdvanced;
    }
    if (mcpCustomJiraFields) {
      mcpCustomJiraFields.hidden = !isJira;
    }
    if (mcpCustomJiraAdvancedBtn) {
      mcpCustomJiraAdvancedBtn.textContent = import_panel_state8.panelState.mcpJiraAdvancedOpen ? t("mcpJiraAdvancedHide") : t("mcpJiraAdvancedShow");
    }
    if (isJira) {
      if (mcpCustomJiraUrlLabel) {
        mcpCustomJiraUrlLabel.textContent = t(atlassianKey("UrlLabel"));
      }
      if (mcpCustomJiraTokenLabel) {
        mcpCustomJiraTokenLabel.textContent = t(atlassianKey("TokenLabel"));
      }
    }
  }
  __name(syncMcpCustomTransportFields, "syncMcpCustomTransportFields");
  function openMcpCustomEditModal(serverId, presetPrefill) {
    if (!mcpCustomEditModal) {
      return;
    }
    const existing = (import_panel_state8.panelState.mcpServersCache || []).find((s) => s.id === serverId);
    if (mcpCustomEditTitle) {
      mcpCustomEditTitle.textContent = existing ? t("mcpCustomTitleEdit") : t("mcpCustomTitleNew");
    }
    if (mcpCustomEditId) {
      mcpCustomEditId.value = existing ? existing.id : "";
    }
    if (mcpCustomName) {
      mcpCustomName.value = existing ? existing.name || "" : presetPrefill?.name || "";
    }
    if (mcpCustomTransport) {
      mcpCustomTransport.value = existing && existing.transport === "http" ? "http" : presetPrefill?.transport === "http" ? "http" : "stdio";
    }
    if (mcpCustomCommand) {
      mcpCustomCommand.value = existing?.command || presetPrefill?.command || "";
    }
    if (mcpCustomArgs) {
      mcpCustomArgs.value = Array.isArray(existing?.args) ? existing.args.join(" ") : presetPrefill?.argsText || "";
    }
    if (mcpCustomEnv) {
      const env = existing?.env || {};
      mcpCustomEnv.value = existing ? Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") : presetPrefill?.envText || "";
    }
    if (mcpCustomCwd) {
      mcpCustomCwd.value = existing?.cwd || "";
    }
    if (mcpCustomUrl) {
      mcpCustomUrl.value = existing?.url || presetPrefill?.url || "";
    }
    if (mcpCustomToken) {
      mcpCustomToken.value = "";
    }
    import_panel_state8.panelState.mcpJiraAdvancedOpen = false;
    if (mcpCustomJiraUrl) {
      mcpCustomJiraUrl.value = jiraUrlFromEnvText(
        mcpCustomEnv ? mcpCustomEnv.value : ""
      );
    }
    if (mcpCustomJiraUrlLabel) {
      mcpCustomJiraUrlLabel.textContent = t(atlassianKey("UrlLabel"));
    }
    if (mcpCustomJiraUrl) {
      mcpCustomJiraUrl.placeholder = mcpCustomAtlassianKind() === "confluence" ? "https://confluence.company.ru" : "https://jira.company.ru";
    }
    if (mcpCustomJiraToken) {
      mcpCustomJiraToken.value = "";
      mcpCustomJiraToken.placeholder = existing?.hasSecretToken ? t("mcpJiraTokenSaved") : t(atlassianKey("TokenEmpty"));
    }
    if (mcpCustomJiraTokenLabel) {
      mcpCustomJiraTokenLabel.textContent = t(atlassianKey("TokenLabel"));
    }
    if (existing) {
      if (mcpCustomTransport) {
        mcpCustomTransport.value = existing.transport === "http" ? "http" : "stdio";
      }
    } else if (mcpCustomTransport && !presetPrefill) {
      mcpCustomTransport.value = "stdio";
    }
    if (existing?.detail && !existing.command && !existing.url) {
      if (String(existing.transport) === "http" || existing.detail.startsWith("http")) {
        const url = existing.detail.replace(/^http\s*·\s*/i, "").trim();
        if (mcpCustomUrl) mcpCustomUrl.value = url;
        if (mcpCustomTransport) mcpCustomTransport.value = "http";
      } else {
        const rest = existing.detail.replace(/^stdio\s*·\s*/i, "").trim();
        const parts = rest.split(/\s+/).filter(Boolean);
        if (mcpCustomCommand) mcpCustomCommand.value = parts[0] || "";
        if (mcpCustomArgs) mcpCustomArgs.value = parts.slice(1).join(" ");
        if (mcpCustomTransport) mcpCustomTransport.value = "stdio";
      }
    }
    if (mcpCustomNameLabel) mcpCustomNameLabel.textContent = t("mcpCustomName");
    if (mcpCustomTransportLabel) {
      mcpCustomTransportLabel.textContent = t("mcpCustomTransport");
    }
    if (mcpCustomCommandLabel) {
      mcpCustomCommandLabel.textContent = t("mcpCustomCommand");
    }
    if (mcpCustomArgsLabel) mcpCustomArgsLabel.textContent = t("mcpCustomArgs");
    if (mcpCustomEnvLabel) mcpCustomEnvLabel.textContent = t("mcpCustomEnv");
    if (mcpCustomCwdLabel) mcpCustomCwdLabel.textContent = t("mcpCustomCwd");
    if (mcpCustomUrlLabel) mcpCustomUrlLabel.textContent = t("mcpCustomUrl");
    if (mcpCustomTokenLabel) {
      mcpCustomTokenLabel.textContent = t("mcpCustomToken");
    }
    if (mcpCustomEditSaveBtn) {
      mcpCustomEditSaveBtn.textContent = t("mcpCustomSave");
    }
    if (mcpCustomEditCancelBtn) {
      mcpCustomEditCancelBtn.textContent = t("cancel");
    }
    if (mcpPresetsNote) {
      if (presetPrefill?.note) {
        mcpPresetsNote.hidden = false;
        mcpPresetsNote.textContent = presetPrefill.note;
      } else {
        mcpPresetsNote.hidden = true;
        mcpPresetsNote.textContent = "";
      }
    }
    syncMcpCustomTransportFields();
    mcpCustomEditModal.hidden = false;
    if (presetPrefill?.needsBearerToken && mcpCustomToken) {
      mcpCustomToken.focus();
    } else if (mcpCustomName) {
      mcpCustomName.focus();
    }
  }
  __name(openMcpCustomEditModal, "openMcpCustomEditModal");
  var MCP_PRESET_DEFS = {
    playwright: {
      name: "Playwright Browser",
      transport: "stdio",
      command: "npx",
      argsText: "-y @playwright/mcp@latest --headless",
      envText: "",
      url: "",
      needsBearerToken: false,
      noteKey: "mcpPresetPlaywrightNote",
      matchIds: ["playwright", "playwright-browser"]
    },
    "chrome-devtools": {
      name: "Chrome DevTools",
      transport: "stdio",
      command: "npx",
      argsText: "-y chrome-devtools-mcp@latest",
      envText: "",
      url: "",
      needsBearerToken: false,
      noteKey: "mcpPresetChromeDevtoolsNote",
      matchIds: ["chrome-devtools", "chrome-devtools-mcp"]
    },
    github: {
      name: "GitHub",
      transport: "http",
      command: "",
      argsText: "",
      envText: "",
      url: "https://api.githubcopilot.com/mcp/",
      needsBearerToken: true,
      noteKey: "mcpPresetGithubNote",
      matchIds: ["github"]
    },
    confluence: {
      name: "Confluence",
      transport: "stdio",
      command: "harbor-confluence",
      argsText: "",
      envText: "",
      url: "",
      needsBearerToken: false,
      noteKey: "mcpPresetConfluenceNote",
      matchIds: ["confluence"]
    },
    jira: {
      name: "Jira",
      transport: "stdio",
      command: "harbor-jira",
      argsText: "",
      envText: "",
      url: "",
      needsBearerToken: false,
      noteKey: "mcpPresetJiraNote",
      matchIds: ["jira", "mcp-atlassian", "atlassian"]
    }
  };
  function openMcpPreset(presetId) {
    const def = MCP_PRESET_DEFS[presetId];
    if (!def) {
      return;
    }
    const existing = (import_panel_state8.panelState.mcpServersCache || []).find((s) => {
      const id = String(s.id || "").toLowerCase();
      const name = String(s.name || "").toLowerCase();
      return def.matchIds.includes(id) || name === def.name.toLowerCase() || name === String(presetId).toLowerCase();
    });
    if (existing) {
      showCopyToast(t("mcpPresetAlready", existing.name || existing.id));
      openMcpCustomEditModal(existing.id);
      return;
    }
    openMcpCustomEditModal("", {
      name: def.name,
      transport: def.transport,
      command: def.command,
      argsText: def.argsText,
      envText: def.envText,
      url: def.url,
      needsBearerToken: def.needsBearerToken,
      note: t(def.noteKey)
    });
  }
  __name(openMcpPreset, "openMcpPreset");
  function closeMcpCustomEditModal() {
    if (mcpCustomEditModal) {
      mcpCustomEditModal.hidden = true;
    }
    if (mcpPresetsNote) {
      mcpPresetsNote.hidden = true;
      mcpPresetsNote.textContent = "";
    }
  }
  __name(closeMcpCustomEditModal, "closeMcpCustomEditModal");
  function saveMcpCustomServer() {
    const name = mcpCustomName ? mcpCustomName.value.trim() : "";
    if (!name) {
      showCopyToast(t("mcpNameRequired"));
      return;
    }
    const isJira = isMcpCustomJiraForm();
    if (isJira) {
      const jiraUrl = mcpCustomJiraUrl ? mcpCustomJiraUrl.value.trim() : "";
      if (!jiraUrl) {
        showCopyToast(t(atlassianKey("UrlRequired")));
        return;
      }
      const editingId = mcpCustomEditId ? mcpCustomEditId.value.trim() : "";
      const existing = (import_panel_state8.panelState.mcpServersCache || []).find((s) => s.id === editingId);
      const token = mcpCustomJiraToken ? mcpCustomJiraToken.value.trim() : "";
      if (!token && !existing?.hasSecretToken) {
        showCopyToast(t(atlassianKey("TokenRequired")));
        return;
      }
      if (mcpCustomEnv) {
        mcpCustomEnv.value = mergeJiraUrlIntoEnvText(mcpCustomEnv.value, jiraUrl);
      }
    }
    const transport = mcpCustomTransport && mcpCustomTransport.value === "http" ? "http" : "stdio";
    if (transport === "stdio") {
      const command = mcpCustomCommand ? mcpCustomCommand.value.trim() : "";
      if (!command) {
        showCopyToast(t("mcpCommandRequired"));
        return;
      }
    } else {
      const url = mcpCustomUrl ? mcpCustomUrl.value.trim() : "";
      if (!url) {
        showCopyToast(t("mcpUrlRequired"));
        return;
      }
    }
    host.postMessage({
      type: "mcpUpsertServer",
      server: {
        id: mcpCustomEditId ? mcpCustomEditId.value.trim() : "",
        name,
        transport,
        command: mcpCustomCommand ? mcpCustomCommand.value.trim() : "",
        argsText: mcpCustomArgs ? mcpCustomArgs.value : "",
        envText: mcpCustomEnv ? mcpCustomEnv.value : "",
        cwd: mcpCustomCwd ? mcpCustomCwd.value.trim() : "",
        url: mcpCustomUrl ? mcpCustomUrl.value.trim() : "",
        bearerToken: mcpCustomToken ? mcpCustomToken.value : "",
        jiraToken: mcpCustomJiraToken && isJira ? mcpCustomJiraToken.value : "",
        enabled: true,
        connect: true
      }
    });
    closeMcpCustomEditModal();
  }
  __name(saveMcpCustomServer, "saveMcpCustomServer");
  function init12SettingsMcpSkills() {
    import_panel_state8.panelState.mcpJiraAdvancedOpen = false;
  }
  __name(init12SettingsMcpSkills, "init12SettingsMcpSkills");

  // media/src/panel/10-navigation-search.js
  var import_panel_state9 = __toESM(require_panel_state());
  var import_markdown_prep7 = __toESM(require_markdown_prep());
  var workspaceNarrow = false;
  var currentScreen = "chat";
  var mcpScreenOpen = false;
  var chatSearchOpen = false;
  var chatSearchScope = "current";
  var chatSearchRequestId = 0;
  var chatSearchTimer = null;
  var chatSearchHits = [];
  var chatSearchActiveIndex = -1;
  var chatSearchHighlightTimer = null;
  var chatSearchPendingRequestId = "";
  var chatSearchMatchEls = [];
  var chatSearchMatchIndex = -1;
  function activeSettingsCategory() {
    const btn = document.querySelector(
      "#settingsNav .settings-nav-item.is-active"
    );
    return btn && btn.getAttribute("data-settings-cat") || "models";
  }
  __name(activeSettingsCategory, "activeSettingsCategory");
  function showSettingsCategory(category) {
    const allowed = [
      "models",
      "vision",
      "modes",
      "language",
      "appearance",
      "commit",
      "mcp",
      "skills",
      "plugins",
      "agent",
      "advanced"
    ];
    const cat = allowed.includes(category) ? category : "models";
    const nav = document.getElementById("settingsNav");
    if (nav) {
      nav.querySelectorAll(".settings-nav-item").forEach((btn) => {
        btn.classList.toggle(
          "is-active",
          btn.getAttribute("data-settings-cat") === cat
        );
      });
      const activeBtn = nav.querySelector(".settings-nav-item.is-active");
      if (activeBtn && nav.scrollWidth > nav.clientWidth + 1) {
        try {
          activeBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
        } catch {
        }
      }
    }
    document.querySelectorAll("[data-settings-panel]").forEach((panel) => {
      panel.hidden = panel.getAttribute("data-settings-panel") !== cat;
    });
    mcpScreenOpen = cat === "mcp";
    if (cat === "mcp") {
      renderMcpServersList();
      host.postMessage({ type: "figmaRefreshStatus" });
      host.postMessage({ type: "mcpRefreshList" });
    } else {
      closeMcpEditModal();
      closeMcpCustomEditModal();
    }
    if (cat === "skills") {
      renderSkillsSettings();
      host.postMessage({ type: "skillsRefreshList" });
    }
    if (cat === "plugins") {
      renderPluginsSettings();
      host.postMessage({ type: "pluginsRefreshList" });
    }
    if (settingsBody) {
      settingsBody.scrollTop = 0;
    }
  }
  __name(showSettingsCategory, "showSettingsCategory");
  function syncAgentsRailToggleUi() {
    if (!toggleAgentsRailBtn) {
      return;
    }
    const label = import_panel_state9.panelState.agentsRailOpen ? t("hideAgentsList") : t("showAgentsList");
    toggleAgentsRailBtn.title = label;
    toggleAgentsRailBtn.setAttribute("aria-label", label);
    toggleAgentsRailBtn.setAttribute(
      "aria-pressed",
      import_panel_state9.panelState.agentsRailOpen ? "true" : "false"
    );
    const icon = toggleAgentsRailBtn.querySelector(".material-symbols-outlined");
    if (icon) {
      icon.textContent = import_panel_state9.panelState.agentsRailOpen ? "menu_open" : "menu";
    }
  }
  __name(syncAgentsRailToggleUi, "syncAgentsRailToggleUi");
  function persistAgentsRailOpen() {
    state.agentsRailOpen = import_panel_state9.panelState.agentsRailOpen;
    host.setState(state);
  }
  __name(persistAgentsRailOpen, "persistAgentsRailOpen");
  function applyAgentsRailVisibility() {
    if (workspaceShell) {
      workspaceShell.classList.toggle("is-rail-open", import_panel_state9.panelState.agentsRailOpen);
      workspaceShell.classList.toggle("is-narrow", workspaceNarrow);
    }
    if (agentsScreen) {
      agentsScreen.hidden = !(currentScreen === "chat" && import_panel_state9.panelState.agentsRailOpen);
    }
    if (agentsRailBackdrop) {
      agentsRailBackdrop.hidden = !(currentScreen === "chat" && import_panel_state9.panelState.agentsRailOpen && workspaceNarrow);
    }
    syncAgentsRailToggleUi();
  }
  __name(applyAgentsRailVisibility, "applyAgentsRailVisibility");
  function setAgentsRailOpen(open, opts) {
    const next = Boolean(open);
    if (import_panel_state9.panelState.agentsRailOpen === next && !(opts && opts.force)) {
      applyAgentsRailVisibility();
      return;
    }
    import_panel_state9.panelState.agentsRailOpen = next;
    persistAgentsRailOpen();
    applyAgentsRailVisibility();
  }
  __name(setAgentsRailOpen, "setAgentsRailOpen");
  function updateWorkspaceNarrow() {
    if (!workspaceShell) {
      return;
    }
    const width = workspaceShell.getBoundingClientRect().width;
    const nextNarrow = width > 0 && width < 600;
    if (nextNarrow === workspaceNarrow) {
      return;
    }
    workspaceNarrow = nextNarrow;
    applyAgentsRailVisibility();
  }
  __name(updateWorkspaceNarrow, "updateWorkspaceNarrow");
  function updateComposerCompact() {
    if (!composerEl) {
      return;
    }
    const w = composerEl.getBoundingClientRect().width;
    composerEl.classList.toggle("is-compact", w > 0 && w < 360);
  }
  __name(updateComposerCompact, "updateComposerCompact");
  function showScreen(name) {
    let screen = name === "chat" || name === "archive" || name === "settings" || name === "mcp" ? name : "agents";
    if (screen === "agents") {
      setAgentsRailOpen(true);
      screen = "chat";
    }
    const settingsAlreadyVisible = currentScreen === "settings" || currentScreen === "mcp";
    currentScreen = screen;
    const settingsVisible = screen === "settings" || screen === "mcp";
    if (settingsVisible && !settingsAlreadyVisible) {
      host.postMessage({ type: "providerAuthStatusRequest" });
    }
    mcpScreenOpen = screen === "mcp";
    if (workspaceShell) {
      workspaceShell.hidden = screen !== "chat";
    }
    if (screen === "chat") {
      updateComposerCompact();
    }
    if (archiveScreen) {
      archiveScreen.hidden = screen !== "archive";
    }
    if (settingsScreen) {
      settingsScreen.hidden = !settingsVisible;
    }
    if (mcpScreen) {
      mcpScreen.hidden = true;
    }
    if (chatScreen) {
      chatScreen.hidden = screen !== "chat";
    }
    applyAgentsRailVisibility();
    if (screen === "chat") {
      setContextUsage(contextUsed, contextMax);
      if (!chatSearchOpen) {
        focusPrompt();
      }
      updateWorkspaceNarrow();
    }
    if (settingsVisible) {
      showSettingsCategory(
        screen === "mcp" ? "mcp" : settingsAlreadyVisible ? activeSettingsCategory() : "models"
      );
    } else {
      closeMcpEditModal();
      closeMcpCustomEditModal();
    }
    if (screen !== "chat" && chatSearchOpen) {
      closeChatSearch();
    }
  }
  __name(showScreen, "showScreen");
  function highlightQueryInText(text, query) {
    const raw = String(text || "");
    const q = String(query || "").trim();
    if (!q) {
      return (0, import_markdown_prep7.escapeHtml)(raw);
    }
    const lower = raw.toLowerCase();
    const qLower = q.toLowerCase();
    let out = "";
    let cursor = 0;
    let idx = lower.indexOf(qLower, cursor);
    while (idx !== -1) {
      out += (0, import_markdown_prep7.escapeHtml)(raw.slice(cursor, idx));
      out += `<mark class="chat-search-mark">` + (0, import_markdown_prep7.escapeHtml)(raw.slice(idx, idx + q.length)) + `</mark>`;
      cursor = idx + q.length;
      idx = lower.indexOf(qLower, cursor);
    }
    out += (0, import_markdown_prep7.escapeHtml)(raw.slice(cursor));
    return out;
  }
  __name(highlightQueryInText, "highlightQueryInText");
  function getMsgRole(el) {
    if (!el) {
      return "assistant";
    }
    if (el.classList.contains("user")) {
      return "user";
    }
    if (el.classList.contains("error")) {
      return "error";
    }
    if (el.classList.contains("system")) {
      return "system";
    }
    if (el.classList.contains("tool")) {
      return "tool";
    }
    return "assistant";
  }
  __name(getMsgRole, "getMsgRole");
  function wrapMatchesInTextNode(textNode, query) {
    const text = textNode.nodeValue;
    if (!text || !textNode.parentNode) {
      return false;
    }
    const qLower = query.toLowerCase();
    const lower = text.toLowerCase();
    let idx = lower.indexOf(qLower);
    if (idx === -1) {
      return false;
    }
    const frag = document.createDocumentFragment();
    let cursor = 0;
    const qLen = qLower.length;
    while (idx !== -1) {
      if (idx > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, idx)));
      }
      const mark = document.createElement("mark");
      mark.className = "chat-search-mark";
      mark.textContent = text.slice(idx, idx + qLen);
      frag.appendChild(mark);
      cursor = idx + qLen;
      idx = lower.indexOf(qLower, cursor);
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
    return true;
  }
  __name(wrapMatchesInTextNode, "wrapMatchesInTextNode");
  function highlightTextInElement(root, query) {
    if (!root || !query) {
      return false;
    }
    const qLower = query.toLowerCase();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let current;
    while (current = walker.nextNode()) {
      const parent = current.parentElement;
      if (!parent) {
        continue;
      }
      if (parent.closest("textarea, input, .msg-edit-composer, .msg-actions")) {
        continue;
      }
      if (parent.closest("mark.chat-search-mark")) {
        continue;
      }
      if (!current.nodeValue || !current.nodeValue.toLowerCase().includes(qLower)) {
        continue;
      }
      nodes.push(current);
    }
    let found = false;
    for (const node of nodes) {
      if (wrapMatchesInTextNode(node, query)) {
        found = true;
      }
    }
    return found;
  }
  __name(highlightTextInElement, "highlightTextInElement");
  function focusChatSearchMatch(index, scrollIntoView) {
    if (!messagesEl || !chatSearchMatchEls.length) {
      chatSearchMatchIndex = -1;
      return;
    }
    messagesEl.querySelectorAll(".msg.is-search-current").forEach((el2) => {
      el2.classList.remove("is-search-current");
    });
    const len = chatSearchMatchEls.length;
    chatSearchMatchIndex = (index % len + len) % len;
    const el = chatSearchMatchEls[chatSearchMatchIndex];
    if (!el) {
      return;
    }
    el.classList.add("is-search-current");
    if (scrollIntoView !== false) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  __name(focusChatSearchMatch, "focusChatSearchMatch");
  function applyInChatSearchHighlights(query) {
    if (!messagesEl) {
      return;
    }
    const q = String(query || "").trim();
    const msgs = messagesEl.querySelectorAll(
      ".msg.user, .msg.assistant, .msg.error"
    );
    chatSearchMatchEls = [];
    chatSearchMatchIndex = -1;
    msgs.forEach((el) => {
      el.classList.remove(
        "has-search-match",
        "is-search-current",
        "is-search-hit"
      );
      const existingBody = el.querySelector(".msg-body");
      if (existingBody) {
        existingBody.classList.remove("has-search-match-fallback");
      }
      if (el.classList.contains("is-editing")) {
        return;
      }
      const raw = el.dataset.raw;
      if (raw == null) {
        return;
      }
      const role = getMsgRole(el);
      setMessageContent(el, role, raw);
      if (!chatSearchOpen || q.length < 1) {
        return;
      }
      if (!raw.toLowerCase().includes(q.toLowerCase())) {
        return;
      }
      const body = el.querySelector(".msg-body");
      const marked2 = highlightTextInElement(body, q);
      el.classList.add("has-search-match");
      chatSearchMatchEls.push(el);
      if (!marked2 && body) {
        body.classList.add("has-search-match-fallback");
      }
    });
    if (chatSearchMatchEls.length) {
      focusChatSearchMatch(0, true);
    }
  }
  __name(applyInChatSearchHighlights, "applyInChatSearchHighlights");
  function clearMessageSearchHighlight() {
    if (chatSearchHighlightTimer) {
      clearTimeout(chatSearchHighlightTimer);
      chatSearchHighlightTimer = null;
    }
    if (!messagesEl) {
      return;
    }
    messagesEl.querySelectorAll(".is-search-hit").forEach((el) => el.classList.remove("is-search-hit"));
  }
  __name(clearMessageSearchHighlight, "clearMessageSearchHighlight");
  function highlightMessageByIndex(index) {
    clearMessageSearchHighlight();
    if (!messagesEl || !Number.isInteger(index) || index < 0) {
      return;
    }
    const el = messagesEl.querySelector(`.msg[data-index="${index}"]`);
    if (!el) {
      return;
    }
    const target = el.closest(".msg-wrap") || el;
    target.classList.add("is-search-hit");
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    chatSearchHighlightTimer = setTimeout(() => {
      target.classList.remove("is-search-hit");
      chatSearchHighlightTimer = null;
    }, 2400);
  }
  __name(highlightMessageByIndex, "highlightMessageByIndex");
  function syncChatSearchBody() {
    const query = chatSearchInput ? String(chatSearchInput.value || "").trim() : "";
    const showResults = chatSearchOpen && chatSearchScope === "all" && query.length >= 1;
    if (chatSearchResults) {
      chatSearchResults.hidden = !showResults;
    }
    if (messagesEl) {
      messagesEl.hidden = false;
    }
    if (chatScreen) {
      chatScreen.classList.toggle("is-searching", chatSearchOpen);
    }
  }
  __name(syncChatSearchBody, "syncChatSearchBody");
  function renderChatSearchResults(hits, query) {
    if (!chatSearchResults) {
      return;
    }
    chatSearchHits = Array.isArray(hits) ? hits : [];
    chatSearchActiveIndex = chatSearchHits.length ? 0 : -1;
    const q = String(query || "").trim();
    syncChatSearchBody();
    if (chatSearchScope !== "all" || q.length < 1) {
      chatSearchResults.innerHTML = "";
      return;
    }
    if (!chatSearchHits.length) {
      chatSearchResults.innerHTML = `<div class="chat-search-empty">${t("nothingFound")}</div>`;
      return;
    }
    chatSearchResults.innerHTML = chatSearchHits.map((hit, index) => {
      const roleLabel = hit.role === "user" ? t("you") : t("agent");
      return `<button type="button" class="chat-search-hit${index === chatSearchActiveIndex ? " is-active" : ""}" role="option" data-index="${index}"><div class="chat-search-hit-meta"><span class="chat-search-hit-role">${(0, import_markdown_prep7.escapeHtml)(roleLabel)}</span><span class="chat-search-hit-agent">${(0, import_markdown_prep7.escapeHtml)(
        hit.agentName || t("agent")
      )}</span><span class="chat-search-hit-time">${(0, import_markdown_prep7.escapeHtml)(
        hit.time || ""
      )}</span></div><div class="chat-search-hit-snippet">${highlightQueryInText(
        hit.snippet || "",
        q
      )}</div></button>`;
    }).join("");
  }
  __name(renderChatSearchResults, "renderChatSearchResults");
  function setChatSearchActiveIndex(next) {
    if (!chatSearchHits.length || !chatSearchResults) {
      return;
    }
    const max = chatSearchHits.length - 1;
    chatSearchActiveIndex = Math.max(0, Math.min(max, next));
    chatSearchResults.querySelectorAll(".chat-search-hit").forEach((el, i) => {
      el.classList.toggle("is-active", i === chatSearchActiveIndex);
    });
    const active = chatSearchResults.querySelector(
      `.chat-search-hit[data-index="${chatSearchActiveIndex}"]`
    );
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest" });
    }
  }
  __name(setChatSearchActiveIndex, "setChatSearchActiveIndex");
  function requestChatSearch() {
    if (!chatSearchOpen) {
      return;
    }
    const query = chatSearchInput ? String(chatSearchInput.value || "") : "";
    applyInChatSearchHighlights(query);
    syncChatSearchBody();
    if (String(query).trim().length < 1) {
      renderChatSearchResults([], query);
      return;
    }
    if (chatSearchScope !== "all") {
      renderChatSearchResults([], query);
      return;
    }
    const requestId = `cs_${Date.now().toString(36)}_${++chatSearchRequestId}`;
    host.postMessage({
      type: "searchChat",
      requestId,
      query,
      scope: "all",
      role: "all",
      date: "any"
    });
    chatSearchPendingRequestId = requestId;
  }
  __name(requestChatSearch, "requestChatSearch");
  function scheduleChatSearch() {
    const query = chatSearchInput ? String(chatSearchInput.value || "") : "";
    applyInChatSearchHighlights(query);
    syncChatSearchBody();
    if (chatSearchTimer) {
      clearTimeout(chatSearchTimer);
    }
    chatSearchTimer = setTimeout(() => {
      chatSearchTimer = null;
      requestChatSearch();
    }, 160);
  }
  __name(scheduleChatSearch, "scheduleChatSearch");
  function openSearchHit(hit) {
    if (!hit || !hit.agentId) {
      return;
    }
    const messageIndex = Number(hit.messageIndex);
    if (!Number.isInteger(messageIndex) || messageIndex < 0) {
      return;
    }
    closeChatSearch();
    if (hit.agentId === activeAgentId && (!hit.chatId || hit.chatId === import_panel_state9.panelState.activeChatId) && chatScreen && !chatScreen.hidden) {
      highlightMessageByIndex(messageIndex);
      return;
    }
    import_panel_state9.panelState.pendingHighlightIndex = messageIndex;
    const payload = {
      type: "openSearchHit",
      agentId: hit.agentId,
      messageIndex
    };
    if (hit.chatId) {
      payload.chatId = hit.chatId;
    }
    host.postMessage(payload);
  }
  __name(openSearchHit, "openSearchHit");
  function openChatSearch(opts) {
    if (!chatSearchPanel) {
      return;
    }
    const fromAgents = Boolean(opts && opts.fromAgents);
    if (chatScreen && chatScreen.hidden) {
      import_panel_state9.panelState.pendingOpenSearch = opts || { fromAgents: true };
      if (activeAgentId) {
        host.postMessage({ type: "openAgent", agentId: activeAgentId });
      }
      return;
    }
    chatSearchOpen = true;
    chatSearchPanel.hidden = false;
    if (fromAgents || !activeAgentId) {
      chatSearchScope = "all";
    } else if (!opts || opts.scope == null) {
      chatSearchScope = "current";
    } else {
      chatSearchScope = opts.scope;
    }
    syncChatSearchBody();
    if (chatSearchInput) {
      chatSearchInput.focus();
      chatSearchInput.select();
    }
    scheduleChatSearch();
  }
  __name(openChatSearch, "openChatSearch");
  function closeChatSearch() {
    chatSearchOpen = false;
    if (chatSearchTimer) {
      clearTimeout(chatSearchTimer);
      chatSearchTimer = null;
    }
    if (chatSearchPanel) {
      chatSearchPanel.hidden = true;
    }
    chatSearchHits = [];
    chatSearchActiveIndex = -1;
    chatSearchPendingRequestId = "";
    if (chatSearchResults) {
      chatSearchResults.innerHTML = "";
    }
    applyInChatSearchHighlights("");
    syncChatSearchBody();
  }
  __name(closeChatSearch, "closeChatSearch");

  // media/src/panel/15-plan-build-scm.js
  var import_panel_state10 = __toESM(require_panel_state());
  var import_markdown_prep8 = __toESM(require_markdown_prep());
  var import_plan_summary2 = __toESM(require_plan_summary());
  var pendingPlanText = "";
  function focusPrompt() {
    requestAnimationFrame(() => {
      promptEl.focus();
    });
  }
  __name(focusPrompt, "focusPrompt");
  function insertComposerText(text) {
    if (!promptEl) {
      return;
    }
    const snippet = String(text || "");
    if (!snippet) {
      return;
    }
    showScreen("chat");
    const cur = promptEl.value || "";
    const start = typeof promptEl.selectionStart === "number" ? promptEl.selectionStart : cur.length;
    const end = typeof promptEl.selectionEnd === "number" ? promptEl.selectionEnd : start;
    const before = cur.slice(0, start);
    const after = cur.slice(end);
    let padBefore = "";
    if (before.length && !/\n$/.test(before)) {
      padBefore = "\n\n";
    } else if (before.length && !/\n\n$/.test(before) && before.endsWith("\n")) {
      padBefore = "\n";
    }
    const padAfter = after.length && !after.startsWith("\n") ? "\n" : "";
    const next = before + padBefore + snippet + padAfter + after;
    const caret = (before + padBefore + snippet).length;
    promptEl.value = next;
    promptEl.disabled = false;
    promptEl.focus();
    promptEl.setSelectionRange(caret, caret);
    promptEl.dispatchEvent(new Event("input", { bubbles: true }));
  }
  __name(insertComposerText, "insertComposerText");
  function insertComposerMentions(paths) {
    const list = (Array.isArray(paths) ? paths : []).map((p) => String(p || "").trim().replace(/^@+/, "")).filter(Boolean);
    if (!list.length) {
      return;
    }
    showScreen("chat");
    for (const path of list) {
      addPendingMention(path);
    }
    if (promptEl) {
      promptEl.disabled = false;
      promptEl.focus();
    }
  }
  __name(insertComposerMentions, "insertComposerMentions");
  function parseReviewData(raw) {
    if (Array.isArray(raw)) {
      return { files: raw, showScm: false };
    }
    if (raw && typeof raw === "object") {
      return {
        files: Array.isArray(raw.files) ? raw.files : [],
        showScm: Boolean(raw.showScm)
      };
    }
    if (typeof raw === "string") {
      try {
        return parseReviewData(JSON.parse(raw));
      } catch {
        return { files: [], showScm: false };
      }
    }
    return { files: [], showScm: false };
  }
  __name(parseReviewData, "parseReviewData");
  function appendReview(filesOrPayload, showScmFlag) {
    let parsed = parseReviewData(filesOrPayload);
    if (Array.isArray(filesOrPayload)) {
      parsed = {
        files: filesOrPayload,
        showScm: showScmFlag === void 0 ? parsed.showScm : Boolean(showScmFlag)
      };
    } else if (showScmFlag !== void 0) {
      parsed = { ...parsed, showScm: Boolean(showScmFlag) };
    }
    const list = Array.isArray(parsed.files) ? parsed.files : [];
    if (!list.length) {
      return;
    }
    const card = document.createElement("div");
    card.className = "review-card";
    const title = document.createElement("div");
    title.className = "review-title";
    card.appendChild(title);
    const fileList = document.createElement("div");
    fileList.className = "review-files";
    card.appendChild(fileList);
    const mount = ensureChatTurn();
    mount.appendChild(card);
    renderReviewCardBody(card, list);
    if (parsed.showScm) {
      setComposerScmActions(
        collectChatScmFiles([
          ...reviewEntriesFromCache(),
          { files: list, showScm: true }
        ]),
        true
      );
    } else {
      syncComposerScmFromCache();
    }
    syncComposerPlanFromCache({ openEditor: false });
    keepStatusAtEnd();
    scrollToBottom();
  }
  __name(appendReview, "appendReview");
  function stripPlanImplementWrapper(text) {
    let value = String(text || "").replace(/^\uFEFF/, "").trim();
    if (!value) {
      return "";
    }
    value = value.replace(/\[\[harbor:implement_plan\]\]\s*/gi, "");
    value = value.replace(
      /^(?:Implement the following plan(?:\s+exactly)?[^\n]*|Реализуй следующий план(?:\s+точно)?[^\n]*)\s*/i,
      ""
    );
    return value.trim();
  }
  __name(stripPlanImplementWrapper, "stripPlanImplementWrapper");
  function looksLikePlanImplementDisplay(text) {
    const value = String(text || "").trim();
    if (!value) {
      return false;
    }
    if (/\[\[harbor:implement_plan\]\]/i.test(value)) {
      return true;
    }
    return /^(?:Implement the following plan|Реализуй следующий план)/i.test(
      value
    );
  }
  __name(looksLikePlanImplementDisplay, "looksLikePlanImplementDisplay");
  function extractLatestProposedPlan(raw) {
    const text = String(raw || "");
    const re = /(?:<proposed_plan>|&lt;proposed_plan&gt;)\s*([\s\S]*?)\s*(?:<\/proposed_plan>|&lt;\/proposed_plan&gt;)/gi;
    let last = "";
    let match;
    while ((match = re.exec(text)) !== null) {
      last = String(match[1] || "").trim();
    }
    if (!last) {
      const openRe = /(?:<proposed_plan>|&lt;proposed_plan&gt;)\s*([\s\S]*)/i;
      const openMatch = openRe.exec(text);
      if (openMatch) {
        last = String(openMatch[1] || "").replace(/\n*\[ответ обрезан[^\]]*\]\s*$/i, "").trim();
      }
    }
    return stripPlanImplementWrapper(last);
  }
  __name(extractLatestProposedPlan, "extractLatestProposedPlan");
  var livePlanBuildRequestId = 0;
  function sendImplementPlanWithText(planText) {
    const text = stripPlanImplementWrapper(planText);
    if (!text || import_panel_state10.panelState.busy) {
      return;
    }
    const payload = `[[harbor:implement_plan]]
${t("proposedPlanImplementPrefix")}

${text}`;
    setAgentMode("agent", { notify: true });
    import_panel_state10.panelState.stickToBottom = true;
    import_panel_state10.panelState.uiMessagesCache.push({ role: "user", text: payload, attachments: [] });
    appendMessage("user", payload, import_panel_state10.panelState.uiMessagesCache.length - 1, -1, []);
    setBusy(true, { restartRun: true });
    setComposerPlanBuild("", false);
    host.postMessage({
      type: "send",
      text: payload,
      model: getSelectedModel(),
      agentMode: "agent",
      reasoningEffort: selectedReasoningEffort || void 0,
      attachments: []
    });
  }
  __name(sendImplementPlanWithText, "sendImplementPlanWithText");
  function sendImplementPlan(planText) {
    if (import_panel_state10.panelState.busy) {
      return;
    }
    const fallback = stripPlanImplementWrapper(planText || pendingPlanText);
    livePlanBuildRequestId += 1;
    const requestId = `plan-build-${livePlanBuildRequestId}`;
    host.postMessage({
      type: "requestLivePlanForBuild",
      requestId,
      fallbackText: fallback
    });
  }
  __name(sendImplementPlan, "sendImplementPlan");
  var planCardUserCollapsed = /* @__PURE__ */ new Map();
  var livePlanEditorText = null;
  function planCardKey(text) {
    return stripPlanImplementWrapper(text).replace(/\s+/g, " ").trim();
  }
  __name(planCardKey, "planCardKey");
  function syncPlanCardStates() {
    if (!messagesEl) {
      return;
    }
    const list = Array.isArray(import_panel_state10.panelState.uiMessagesCache) ? import_panel_state10.panelState.uiMessagesCache : [];
    let latestIndex = -1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i]?.role === "assistant" && extractLatestProposedPlan(list[i].text)) {
        latestIndex = i;
        break;
      }
    }
    const cards = Array.from(messagesEl.querySelectorAll(".proposed-plan-card"));
    cards.forEach((card) => {
      const msgEl = card.closest(".msg");
      const index = Number(msgEl?.dataset.index);
      const isStreaming = Boolean(
        msgEl && typeof import_panel_state10.panelState.streamingEl !== "undefined" && import_panel_state10.panelState.streamingEl === msgEl
      );
      let state2 = "ready";
      if (isStreaming) {
        state2 = "streaming";
      } else if (Number.isInteger(index) && index >= 0 && list[index]) {
        if (planIsAlreadyExecuted(list, index)) {
          state2 = "done";
        } else if (latestIndex >= 0 && index !== latestIndex) {
          state2 = "superseded";
        }
      }
      card.dataset.planState = state2;
      card.classList.toggle(
        "is-truncated",
        card.classList.contains("is-partial") && state2 !== "streaming"
      );
      const key = planCardKey(card.dataset.planRaw || "");
      const edited = state2 === "ready" && livePlanEditorText !== null && key === import_panel_state10.panelState.lastOpenedPlanKey && Boolean(planCardKey(livePlanEditorText)) && planCardKey(livePlanEditorText) !== key;
      card.classList.toggle("is-edited", edited);
      const buildBtn = card.querySelector("[data-plan-action='build']");
      if (buildBtn instanceof HTMLButtonElement) {
        buildBtn.disabled = import_panel_state10.panelState.busy;
      }
      const continueBtn = card.querySelector("[data-plan-action='continue']");
      if (continueBtn instanceof HTMLButtonElement) {
        continueBtn.disabled = import_panel_state10.panelState.busy;
      }
      const collapsed = planCardUserCollapsed.has(key) ? planCardUserCollapsed.get(key) : state2 === "done" || state2 === "superseded";
      setProposedPlanCollapsed(card, collapsed);
    });
  }
  __name(syncPlanCardStates, "syncPlanCardStates");
  function requestLivePlanStatus() {
    if (!import_panel_state10.panelState.lastOpenedPlanKey || !messagesEl) {
      return;
    }
    if (!messagesEl.querySelector(".proposed-plan-card[data-plan-state='ready']")) {
      return;
    }
    host.postMessage({ type: "requestLivePlanStatus" });
  }
  __name(requestLivePlanStatus, "requestLivePlanStatus");
  function applyLivePlanStatus(text) {
    livePlanEditorText = String(text || "");
    syncPlanCardStates();
  }
  __name(applyLivePlanStatus, "applyLivePlanStatus");
  function copyPlanFromCard(card) {
    const raw = stripPlanImplementWrapper(card?.dataset.planRaw || "");
    if (!raw) {
      return;
    }
    const done = /* @__PURE__ */ __name(() => showCopyToast(t("copied")), "done");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(raw).then(done).catch(() => {
        host.postMessage({ type: "copyText", text: raw });
      });
      return;
    }
    host.postMessage({ type: "copyText", text: raw });
  }
  __name(copyPlanFromCard, "copyPlanFromCard");
  function sendPlanContinue() {
    sendPlanFollowup(t("proposedPlanContinuePrompt"));
  }
  __name(sendPlanContinue, "sendPlanContinue");
  function sendPlanComplete(card) {
    const summary = (0, import_plan_summary2.summarizePlanMarkdown)(card?.dataset.planRaw || "");
    const keys = summary.missing.length ? summary.missing : ["verify"];
    const names = keys.map((key) => t(`proposedPlanSection_${key}`)).join(", ");
    sendPlanFollowup(t("proposedPlanCompletePrompt", names));
  }
  __name(sendPlanComplete, "sendPlanComplete");
  function sendPlanFollowup(text) {
    if (import_panel_state10.panelState.busy || !text) {
      return;
    }
    const mode = import_panel_state10.panelState.agentMode;
    import_panel_state10.panelState.stickToBottom = true;
    import_panel_state10.panelState.uiMessagesCache.push({ role: "user", text, attachments: [], mode });
    appendMessage("user", text, import_panel_state10.panelState.uiMessagesCache.length - 1, -1, []);
    setBusy(true, { restartRun: true });
    host.postMessage({
      type: "send",
      text,
      model: getSelectedModel(),
      agentMode: mode,
      reasoningEffort: selectedReasoningEffort || void 0,
      attachments: []
    });
  }
  __name(sendPlanFollowup, "sendPlanFollowup");
  function setComposerPlanBuild(planText, show) {
    syncPlanCardStates();
    if (!composerPlanActionsEl) {
      return;
    }
    const text = stripPlanImplementWrapper(planText);
    composerPlanActionsEl.replaceChildren();
    if (!show || !text) {
      composerPlanActionsEl.hidden = true;
      pendingPlanText = "";
      return;
    }
    pendingPlanText = text;
    composerPlanActionsEl.hidden = false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "composer-plan-build";
    btn.title = t("proposedPlanBuild");
    btn.disabled = import_panel_state10.panelState.busy;
    btn.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">construction</span><span>${(0, import_markdown_prep8.escapeHtml)(t("proposedPlanBuild"))}</span>`;
    btn.addEventListener("click", () => {
      sendImplementPlan(pendingPlanText);
    });
    composerPlanActionsEl.appendChild(btn);
  }
  __name(setComposerPlanBuild, "setComposerPlanBuild");
  function precedingUserIndex(list, index) {
    for (let j = index - 1; j >= 0; j--) {
      if (list[j]?.role === "user") {
        return j;
      }
    }
    return -1;
  }
  __name(precedingUserIndex, "precedingUserIndex");
  function assistantPlanIsExecutedRecap(list, planIndex) {
    const userIndex = precedingUserIndex(list, planIndex);
    if (userIndex < 0) {
      return false;
    }
    if (looksLikePlanImplementDisplay(list[userIndex].text)) {
      return true;
    }
    for (let j = userIndex + 1; j < planIndex; j++) {
      if (list[j]?.role === "review") {
        return true;
      }
    }
    return false;
  }
  __name(assistantPlanIsExecutedRecap, "assistantPlanIsExecutedRecap");
  function planAlreadyImplementedAfter(list, planIndex) {
    for (let j = planIndex + 1; j < list.length; j++) {
      const item = list[j];
      if (item?.role === "user" && looksLikePlanImplementDisplay(item.text)) {
        return true;
      }
      if (item?.role === "review") {
        return true;
      }
    }
    return false;
  }
  __name(planAlreadyImplementedAfter, "planAlreadyImplementedAfter");
  function planIsAlreadyExecuted(list, planIndex) {
    return assistantPlanIsExecutedRecap(list, planIndex) || planAlreadyImplementedAfter(list, planIndex);
  }
  __name(planIsAlreadyExecuted, "planIsAlreadyExecuted");
  function presentProposedPlan(raw, { openEditor = false, forceOpen = false, reveal = "editor" } = {}) {
    const plan = extractLatestProposedPlan(raw);
    if (!plan) {
      return false;
    }
    const list = Array.isArray(import_panel_state10.panelState.uiMessagesCache) ? import_panel_state10.panelState.uiMessagesCache : [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i]?.role === "assistant" && extractLatestProposedPlan(list[i].text) === plan) {
        if (planIsAlreadyExecuted(list, i)) {
          setComposerPlanBuild("", false);
          return false;
        }
        break;
      }
    }
    setComposerPlanBuild(plan, true);
    if (openEditor) {
      const key = plan.replace(/\s+/g, " ").trim();
      if (forceOpen || key !== import_panel_state10.panelState.lastOpenedPlanKey) {
        import_panel_state10.panelState.lastOpenedPlanKey = key;
        host.postMessage({
          type: "openPlanMarkdown",
          text: plan,
          reveal: reveal === "preview" ? "preview" : "editor"
        });
      }
    }
    return true;
  }
  __name(presentProposedPlan, "presentProposedPlan");
  function syncComposerPlanFromCache({ openEditor = false } = {}) {
    const list = Array.isArray(import_panel_state10.panelState.uiMessagesCache) ? import_panel_state10.panelState.uiMessagesCache : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (item?.role !== "assistant") {
        continue;
      }
      const plan = extractLatestProposedPlan(item.text);
      if (!plan) {
        continue;
      }
      if (planIsAlreadyExecuted(list, i)) {
        continue;
      }
      presentProposedPlan(item.text, { openEditor });
      return;
    }
    setComposerPlanBuild("", false);
    import_panel_state10.panelState.lastOpenedPlanKey = "";
  }
  __name(syncComposerPlanFromCache, "syncComposerPlanFromCache");
  function setComposerScmActions(filesOrPaths, show) {
    if (!composerScmActionsEl) {
      return;
    }
    const files = [];
    const seen = /* @__PURE__ */ new Set();
    for (const item of Array.isArray(filesOrPaths) ? filesOrPaths : []) {
      if (!item) {
        continue;
      }
      const path = typeof item === "string" ? item : String(item.path || "").trim();
      if (!path || seen.has(path)) {
        continue;
      }
      seen.add(path);
      files.push({
        path,
        added: Number(item.added) || 0,
        removed: Number(item.removed) || 0
      });
    }
    composerScmActionsEl.replaceChildren();
    if (!show || !files.length) {
      composerScmActionsEl.hidden = true;
      composerScmActionsEl.dataset.paths = "";
      return;
    }
    const paths = files.map((f) => f.path);
    const totalAdd = files.reduce((s, f) => s + (f.added || 0), 0);
    const totalDel = files.reduce((s, f) => s + (f.removed || 0), 0);
    composerScmActionsEl.hidden = false;
    composerScmActionsEl.dataset.paths = paths.join("\n");
    const commitPushBtn = document.createElement("button");
    commitPushBtn.type = "button";
    commitPushBtn.className = "review-commit-push";
    commitPushBtn.title = t("commitAndPush");
    commitPushBtn.disabled = import_panel_state10.panelState.busy;
    commitPushBtn.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">commit</span><span>${(0, import_markdown_prep8.escapeHtml)(t("commitAndPushShort"))}</span>`;
    commitPushBtn.addEventListener("click", () => {
      if (import_panel_state10.panelState.busy) {
        return;
      }
      setBusy(true, { restartRun: true });
      host.postMessage({
        type: "commitAndPush",
        paths
      });
    });
    const split = document.createElement("div");
    split.className = "composer-scm-split";
    split.setAttribute("role", "group");
    split.appendChild(commitPushBtn);
    composerScmActionsEl.appendChild(split);
    const scmBtn = document.createElement("button");
    scmBtn.type = "button";
    scmBtn.className = "review-scm-stats";
    scmBtn.title = t("openSourceControl");
    scmBtn.setAttribute("aria-label", t("openSourceControl"));
    scmBtn.innerHTML = `<span class="label">${(0, import_markdown_prep8.escapeHtml)(t("changesTag"))}</span><span class="add">+${totalAdd}</span><span class="del">\u2212${totalDel}</span>`;
    scmBtn.addEventListener("click", () => {
      host.postMessage({ type: "openScm" });
    });
    split.appendChild(scmBtn);
  }
  __name(setComposerScmActions, "setComposerScmActions");
  function findReviewFilesByPaths(paths) {
    const wanted = [...new Set((paths || []).map(String).filter(Boolean))].slice().sort().join("\n");
    if (!wanted) {
      return [];
    }
    const list = Array.isArray(import_panel_state10.panelState.uiMessagesCache) ? import_panel_state10.panelState.uiMessagesCache : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (item?.role !== "review") {
        continue;
      }
      const parsed = parseReviewData(item.text);
      const files = Array.isArray(parsed.files) ? parsed.files : [];
      const key = files.map((f) => String(f.path || "")).filter(Boolean).sort().join("\n");
      if (key === wanted) {
        return files;
      }
    }
    return (paths || []).map((path) => ({ path, added: 0, removed: 0 }));
  }
  __name(findReviewFilesByPaths, "findReviewFilesByPaths");
  function renderReviewCardBody(card, files) {
    const list = Array.isArray(files) ? files : [];
    const title = card.querySelector(".review-title");
    const fileList = card.querySelector(".review-files");
    if (!title || !fileList) {
      return;
    }
    const totalAdd = list.reduce((s, f) => s + (f.added || 0), 0);
    const totalDel = list.reduce((s, f) => s + (f.removed || 0), 0);
    title.textContent = t("changedFiles", list.length, totalAdd, totalDel);
    const turn = card.closest(".chat-turn");
    if (turn) {
      const timelines = turn.querySelectorAll(
        ".tool-group.agent-timeline[data-sealed='1']"
      );
      const timeline = timelines[timelines.length - 1];
      if (timeline) {
        timeline.dataset.reviewAdded = String(totalAdd);
        timeline.dataset.reviewRemoved = String(totalDel);
        updateToolGroupSummary(timeline);
      }
    }
    fileList.replaceChildren();
    for (const file of list) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "review-file";
      row.title = t("openChanges");
      row.innerHTML = `<span class="review-file-path"></span><span class="review-file-stats"><span class="add">+${file.added || 0}</span> <span class="del">\u2212${file.removed || 0}</span></span>`;
      row.querySelector(".review-file-path").textContent = file.path;
      row.addEventListener("click", () => {
        host.postMessage({ type: "openFileDiff", path: file.path });
      });
      fileList.appendChild(row);
    }
    card.dataset.paths = list.map((f) => f.path).join("\n");
  }
  __name(renderReviewCardBody, "renderReviewCardBody");
  function syncReviewCardsFromScm(reviews) {
    const cards = Array.from(
      document.querySelectorAll(".review-card")
    );
    const entries = Array.isArray(reviews) ? reviews : [];
    const count = Math.min(cards.length, entries.length);
    for (let i = 0; i < count; i++) {
      const entry = entries[i];
      const files = Array.isArray(entry?.files) ? entry.files : [];
      if (!files.length && !(entry?.paths || []).length) {
        continue;
      }
      const nextFiles = files.length ? files : (entry.paths || []).map((path) => ({
        path,
        added: 0,
        removed: 0
      }));
      renderReviewCardBody(cards[i], nextFiles);
    }
    let reviewIdx = 0;
    for (let i = 0; i < import_panel_state10.panelState.uiMessagesCache.length; i++) {
      const item = import_panel_state10.panelState.uiMessagesCache[i];
      if (item?.role !== "review") {
        continue;
      }
      const entry = entries[reviewIdx++];
      if (!entry) {
        break;
      }
      const files = Array.isArray(entry.files) ? entry.files : (entry.paths || []).map((path) => ({
        path,
        added: 0,
        removed: 0
      }));
      import_panel_state10.panelState.uiMessagesCache[i] = {
        ...item,
        text: JSON.stringify({
          files,
          showScm: Boolean(entry.showScm)
        })
      };
    }
  }
  __name(syncReviewCardsFromScm, "syncReviewCardsFromScm");
  function reviewEntriesFromCache() {
    const list = Array.isArray(import_panel_state10.panelState.uiMessagesCache) ? import_panel_state10.panelState.uiMessagesCache : [];
    const entries = [];
    for (const item of list) {
      if (item?.role !== "review") {
        continue;
      }
      const parsed = parseReviewData(item.text);
      entries.push({
        files: Array.isArray(parsed.files) ? parsed.files : [],
        showScm: Boolean(parsed.showScm)
      });
    }
    return entries;
  }
  __name(reviewEntriesFromCache, "reviewEntriesFromCache");
  function collectChatScmFiles(entries) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const list = Array.isArray(entries) ? entries : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (!entry?.showScm) {
        continue;
      }
      for (const f of Array.isArray(entry.files) ? entry.files : []) {
        const path = String(f?.path || "").trim();
        if (!path || seen.has(path)) {
          continue;
        }
        seen.add(path);
        out.push(f);
      }
    }
    return out;
  }
  __name(collectChatScmFiles, "collectChatScmFiles");
  function syncComposerScmFromCache() {
    const files = collectChatScmFiles(reviewEntriesFromCache());
    setComposerScmActions(files, files.length > 0);
  }
  __name(syncComposerScmFromCache, "syncComposerScmFromCache");
  function applyScmButtons(reviews) {
    const list = Array.isArray(reviews) ? reviews : [];
    syncReviewCardsFromScm(list);
    const entries = list.map((entry) => {
      const files2 = Array.isArray(entry?.files) ? entry.files : (entry?.paths || []).map((path) => ({
        path: String(path),
        added: 0,
        removed: 0
      }));
      const paths = files2.map((f) => String(f.path || "")).filter(Boolean);
      return {
        files: files2.length ? files2 : findReviewFilesByPaths(paths),
        showScm: Boolean(entry?.showScm)
      };
    });
    const files = collectChatScmFiles(entries);
    setComposerScmActions(files, files.length > 0);
  }
  __name(applyScmButtons, "applyScmButtons");

  // media/src/panel/16-render-utils.js
  var import_panel_state11 = __toESM(require_panel_state());
  var import_markdown_prep9 = __toESM(require_markdown_prep());
  var import_plan_summary3 = __toESM(require_plan_summary());
  function fileLinkHtml(path) {
    const full = String(path || "");
    const safePath = (0, import_markdown_prep9.escapeHtml)(full);
    const label = (0, import_markdown_prep9.escapeHtml)(pathBasename(full));
    return `<a class="md-file" href="#" data-path="${safePath}" title="${safePath}">${label}</a>`;
  }
  __name(fileLinkHtml, "fileLinkHtml");
  function linkifyPlainText(raw, alreadyEscaped) {
    const tokens = [];
    let text = String(raw || "");
    text = text.replace(/@([^\s@]+)/g, (full, path) => {
      const id = tokens.length;
      tokens.push(renderMentionChip(path));
      return `T${id}`;
    });
    text = text.replace(/(https?:\/\/[^\s<>"'`]+)/g, (url) => {
      const { href, trailing } = (0, import_markdown_prep9.splitTrailingPunctuation)(url);
      if (!/^https?:\/\/\S+$/i.test(href)) {
        return url;
      }
      const id = tokens.length;
      tokens.push(
        `<a class="md-link" href="${(0, import_markdown_prep9.escapeHtml)(href)}" data-href="${(0, import_markdown_prep9.escapeHtml)(
          href
        )}">${(0, import_markdown_prep9.escapeHtml)(href)}</a>`
      );
      return `T${id}${trailing}`;
    });
    text = text.replace(
      new RegExp(
        `(?<![\\w./-])((?:\\.?\\.?/)?(?:[\\w.\\u2026-]+/)+[\\w.\\u2026-]+(?:\\.(?:${import_markdown_prep9.FILE_EXT}))?|[\\w.\\u2026-]+\\.(?:${import_markdown_prep9.FILE_EXT}))(?![\\w./-])`,
        "gi"
      ),
      (full, path) => {
        const { href, trailing } = (0, import_markdown_prep9.splitFilePathPunctuation)(path);
        if (!(0, import_markdown_prep9.isFilePath)(href)) {
          return full;
        }
        const id = tokens.length;
        tokens.push(fileLinkHtml(href));
        return `T${id}${trailing}`;
      }
    );
    const html = (alreadyEscaped ? text : (0, import_markdown_prep9.escapeHtml)(text)).replace(
      /\u0001T(\d+)\u0001/g,
      (_, id) => tokens[Number(id)] || ""
    );
    return html;
  }
  __name(linkifyPlainText, "linkifyPlainText");
  function renderUserFileChip(meta) {
    const path = meta.path || "file";
    const suffix = meta.startLine > 0 ? meta.startLine === meta.endLine ? `:${meta.startLine}` : `:${meta.startLine}-${meta.endLine}` : "";
    return renderMentionChip(`${path}${suffix}`);
  }
  __name(renderUserFileChip, "renderUserFileChip");
  function extractUserFileChips(raw) {
    const chips = [];
    const cited = replaceCitationFences(String(raw || ""), true);
    for (const html of cited.blocks) {
      if (html) {
        chips.push(html);
      }
    }
    let text = cited.text.replace(/\u0002CITE\d+\u0002/g, "");
    text = text.replace(/@([^\s@]+)/g, (full, path) => {
      if (String(path).includes("://")) {
        return full;
      }
      chips.push(renderMentionChip(path));
      return "";
    });
    text = text.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    return { chips, text };
  }
  __name(extractUserFileChips, "extractUserFileChips");
  function replaceCitationFences(raw, compact) {
    const { text, fences } = (0, import_markdown_prep9.extractCitationFences)(raw);
    const blocks = fences.map(
      (f) => compact ? renderUserFileChip((0, import_markdown_prep9.parseCodeFenceMeta)(f.meta)) : renderCodeBlockHtml(f.body, f.meta)
    );
    return { text, blocks };
  }
  __name(replaceCitationFences, "replaceCitationFences");
  function replaceProposedPlanBlocks(raw) {
    const blocks = [];
    const re = /(?:<proposed_plan>|&lt;proposed_plan&gt;)\s*([\s\S]*?)\s*(?:<\/proposed_plan>|&lt;\/proposed_plan&gt;)/gi;
    let text = String(raw || "");
    const allMatches = [];
    text.replace(re, (...args) => {
      allMatches.push(args);
      return "";
    });
    if (!allMatches.length) {
      const openRe = /(?:<proposed_plan>|&lt;proposed_plan&gt;)\s*([\s\S]*)/i;
      const openMatch = openRe.exec(text);
      if (openMatch) {
        allMatches.push(openMatch);
      }
    }
    const lastIdx = allMatches.length - 1;
    let matchIdx = 0;
    let out = text;
    if (allMatches.length) {
      let usedRecovery = !re.test(text);
      if (usedRecovery) {
        const body = allMatches[0][1];
        const id = blocks.length;
        blocks.push(
          renderProposedPlanCard(String(body || "").trim(), { partial: true })
        );
        out = text.replace(
          /(?:<proposed_plan>|&lt;proposed_plan&gt;)\s*([\s\S]*)/i,
          `

PLAN${id}

`
        );
      } else {
        out = text.replace(re, (_full, body) => {
          const isLast = matchIdx === lastIdx;
          matchIdx += 1;
          if (!isLast) {
            return "";
          }
          const id = blocks.length;
          blocks.push(renderProposedPlanCard(body.trim()));
          return `

PLAN${id}

`;
        });
      }
    }
    return { text: out, blocks };
  }
  __name(replaceProposedPlanBlocks, "replaceProposedPlanBlocks");
  function restoreProposedPlanBlocks(html, blocks) {
    if (!blocks.length) {
      return html;
    }
    return String(html || "").replace(/\u0002PLAN(\d+)\u0002/g, (_, id) => {
      return blocks[Number(id)] || "";
    });
  }
  __name(restoreProposedPlanBlocks, "restoreProposedPlanBlocks");
  var PLAN_SECTION_NEXT_RE = /^(Цель|Goal|Контекст|Context|Шаги|Steps|Затрагиваемые(?:\s+файлы)?|Затронутые(?:\s+файлы)?|Affected(?:\s+files)?|Проверка|Verification|Риски|Risks|Вне\s+рамок|Out\s+of\s+scope|Acceptance)/i;
  function stripEmptyPlanBlocks(root) {
    if (!(root instanceof HTMLElement)) {
      return;
    }
    root.querySelectorAll(".md-p").forEach((el) => {
      if (!(el instanceof HTMLElement)) {
        return;
      }
      const text = String(el.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
      if (text) {
        return;
      }
      el.remove();
    });
    root.querySelectorAll("br").forEach((br) => {
      const prev = br.previousSibling;
      const next = br.nextSibling;
      const onlyPad = (!prev || prev.nodeType === 3 && !String(prev.textContent || "").trim()) && (!next || next.nodeType === 3 && !String(next.textContent || "").trim());
      if (onlyPad && br.parentElement && br.parentElement.children.length === 1) {
        br.parentElement.remove();
        return;
      }
      if (prev && prev.nodeName === "BR" && br.parentElement && br.parentElement.classList.contains("md-p")) {
        br.remove();
      }
    });
  }
  __name(stripEmptyPlanBlocks, "stripEmptyPlanBlocks");
  function enhancePlanBodyHtml(html) {
    const raw = String(html || "");
    if (!raw.trim()) {
      return raw;
    }
    const root = document.createElement("div");
    root.innerHTML = raw;
    stripEmptyPlanBlocks(root);
    const kids = Array.from(root.children);
    let implStart = -1;
    for (let i = 0; i < kids.length; i++) {
      const label = String(kids[i].textContent || "").trim().replace(/^#+\s*/, "");
      if (/^Implementation\b/i.test(label)) {
        implStart = i;
        break;
      }
    }
    if (implStart >= 0) {
      let implEnd = kids.length;
      for (let j = implStart + 1; j < kids.length; j++) {
        const label = String(kids[j].textContent || "").trim().replace(/^#+\s*/, "");
        if (PLAN_SECTION_NEXT_RE.test(label) && label.length < 96) {
          implEnd = j;
          break;
        }
      }
      const wrap = document.createElement("div");
      wrap.className = "proposed-plan-impl";
      const heading = document.createElement("div");
      heading.className = "proposed-plan-impl-label";
      heading.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">code</span><span>${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanCodeSection"))}</span>`;
      const body = document.createElement("div");
      body.className = "proposed-plan-impl-body";
      const anchor = kids[implStart];
      root.insertBefore(wrap, anchor);
      wrap.appendChild(heading);
      wrap.appendChild(body);
      for (let k = implStart; k < implEnd; k++) {
        body.appendChild(kids[k]);
      }
    }
    decoratePlanSections(root);
    return root.innerHTML;
  }
  __name(enhancePlanBodyHtml, "enhancePlanBodyHtml");
  function renderPlanBodyHtml(planBody) {
    const text = String(planBody || "");
    if (!text) {
      return "";
    }
    const extracted = replaceCitationFences(text);
    const api = getMarkedApi();
    if (ensureMarkdownRenderer() && api) {
      try {
        const html = api.parse(extracted.text, { async: false });
        return enhancePlanBodyHtml(
          (0, import_markdown_prep9.restoreCitationFences)(html, extracted.blocks)
        );
      } catch {
      }
    }
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br />");
  }
  __name(renderPlanBodyHtml, "renderPlanBodyHtml");
  function planSectionLabelText(el) {
    return String(el && el.textContent || "").trim().replace(/^#+\s*/, "").replace(/[*_`:]+/g, "").trim();
  }
  __name(planSectionLabelText, "planSectionLabelText");
  function planFileActionIcon(text) {
    const value = String(text || "").toLowerCase();
    if (/(?:созда|нов(?:ый|ая|ое)|добав|\bcreate|\bnew\b|\badd)/.test(value)) {
      return { icon: "add_circle", cls: "is-create" };
    }
    if (/(?:удал|\bdelete|\bremove)/.test(value)) {
      return { icon: "remove_circle", cls: "is-delete" };
    }
    return { icon: "edit", cls: "is-modify" };
  }
  __name(planFileActionIcon, "planFileActionIcon");
  function planFileChipHtml(path, line, lineEnd) {
    const full = String(path || "");
    const lineLabel = line ? `:${line}${lineEnd ? `\u2013${lineEnd}` : ""}` : "";
    const title = (0, import_markdown_prep9.escapeHtml)(full + lineLabel);
    return `<a class="md-file plan-file-chip" href="#" data-path="${(0, import_markdown_prep9.escapeHtml)(full)}"` + (line ? ` data-line="${(0, import_markdown_prep9.escapeHtml)(line)}"` : "") + ` title="${title}">${(0, import_markdown_prep9.escapeHtml)(pathBasename(full))}` + (lineLabel ? `<em>${(0, import_markdown_prep9.escapeHtml)(lineLabel)}</em>` : "") + `</a>`;
  }
  __name(planFileChipHtml, "planFileChipHtml");
  function chipifyPlanPaths(root) {
    root.querySelectorAll("code.md-code").forEach((code) => {
      const m = import_plan_summary3.PLAN_PATH_LINE_RE.exec(String(code.textContent || "").trim());
      if (!m || !(0, import_markdown_prep9.isFilePath)(m[1])) {
        return;
      }
      const tmp = document.createElement("span");
      tmp.innerHTML = planFileChipHtml(m[1], m[2], m[3]);
      code.replaceWith(tmp.firstChild);
    });
    root.querySelectorAll("a.md-file:not(.plan-file-chip)").forEach((a) => {
      a.classList.add("plan-file-chip");
    });
  }
  __name(chipifyPlanPaths, "chipifyPlanPaths");
  function planHeadingEl(el) {
    if (!(el instanceof HTMLElement)) {
      return false;
    }
    if (/^H[1-6]$/.test(el.tagName) || el.classList.contains("md-h")) {
      return true;
    }
    return el.classList.contains("md-p") && el.children.length === 1 && el.firstElementChild.tagName === "STRONG" && planSectionLabelText(el).length < 48 && planSectionLabelText(el) === planSectionLabelText(el.firstElementChild);
  }
  __name(planHeadingEl, "planHeadingEl");
  function planSectionKey(label) {
    const def = import_plan_summary3.PLAN_SECTION_DEFS.find((d) => d.re.test(label));
    return def ? def.key : "";
  }
  __name(planSectionKey, "planSectionKey");
  function groupPlanFiles(list) {
    const groups = /* @__PURE__ */ new Map();
    const order = [];
    Array.from(list.children).forEach((li) => {
      if (li.tagName !== "LI") {
        return;
      }
      const link = li.querySelector("a.md-file");
      const path = link ? String(link.getAttribute("data-path") || "") : "";
      if (!path) {
        return;
      }
      const slash = path.lastIndexOf("/");
      const folder = slash > 0 ? path.slice(0, slash + 1) : "";
      if (!groups.has(folder)) {
        groups.set(folder, []);
        order.push(folder);
      }
      groups.get(folder).push({ path, action: planFileActionIcon(li.textContent) });
    });
    if (!order.length) {
      return null;
    }
    const wrap = document.createElement("div");
    wrap.className = "proposed-plan-files";
    order.forEach((folder) => {
      const group = document.createElement("div");
      group.className = "proposed-plan-files-group";
      if (folder) {
        const label = document.createElement("div");
        label.className = "proposed-plan-files-folder";
        const parts = folder.split("/").filter(Boolean);
        label.textContent = parts.length > 3 ? `\u2026/${parts.slice(-3).join("/")}/` : folder;
        label.title = folder;
        group.appendChild(label);
      }
      const row = document.createElement("div");
      row.className = "proposed-plan-files-row";
      groups.get(folder).forEach(({ path, action }) => {
        const tmp = document.createElement("span");
        tmp.innerHTML = planFileChipHtml(path);
        const chip = (
          /** @type {HTMLElement | null} */
          tmp.firstChild
        );
        chip.classList.add(action.cls);
        const icon = document.createElement("span");
        icon.className = "material-symbols-outlined proposed-plan-file-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = action.icon;
        chip.insertBefore(icon, chip.firstChild);
        row.appendChild(chip);
      });
      group.appendChild(row);
      wrap.appendChild(group);
    });
    return wrap;
  }
  __name(groupPlanFiles, "groupPlanFiles");
  function decoratePlanSections(root) {
    chipifyPlanPaths(root);
    const kids = Array.from(root.children);
    const sections = [];
    let current = null;
    kids.forEach((el) => {
      if (planHeadingEl(el)) {
        const label = planSectionLabelText(el);
        current = { label, key: planSectionKey(label), head: el, nodes: [] };
        sections.push(current);
        return;
      }
      if (!current) {
        current = { label: "", key: "intro", head: null, nodes: [] };
        sections.push(current);
      }
      current.nodes.push(el);
    });
    root.replaceChildren();
    const seen = /* @__PURE__ */ new Set();
    sections.forEach((sec) => {
      seen.add(sec.key);
      const box = document.createElement("section");
      box.className = "proposed-plan-sec";
      if (sec.key) {
        box.dataset.sec = sec.key;
      }
      const body = document.createElement("div");
      body.className = "proposed-plan-sec-body";
      sec.nodes.forEach((node) => body.appendChild(node));
      if (sec.key === "steps") {
        const ol = body.querySelector("ol");
        if (ol) {
          ol.classList.add("proposed-plan-steps");
          Array.from(ol.children).forEach((li) => {
            const host2 = li.firstElementChild && li.firstElementChild.classList.contains("md-p") ? li.firstElementChild : li;
            const strong = host2.firstChild;
            if (!strong || strong.nodeName !== "STRONG") {
              return;
            }
            const next = strong.nextSibling;
            if (next && next.nodeType === 3) {
              next.textContent = next.textContent.replace(/^\s*(?:[—–-]|:)\s*/, "");
            }
          });
        }
      }
      if (sec.key === "files") {
        const list = body.querySelector("ul, ol");
        const grouped = list ? groupPlanFiles(list) : null;
        if (grouped) {
          list.replaceWith(grouped);
        }
      }
      if (sec.head) {
        const head = document.createElement("button");
        head.type = "button";
        head.className = "proposed-plan-sec-head";
        head.setAttribute("data-plan-action", "fold");
        let count = "";
        if (sec.key === "context") {
          const n = body.querySelectorAll(".plan-file-chip").length;
          count = n ? t("proposedPlanContextCount", n) : "";
          box.classList.add("is-folded");
        }
        head.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">expand_more</span><span>${(0, import_markdown_prep9.escapeHtml)(sec.label)}</span>` + (count ? `<span class="proposed-plan-sec-count">\xB7 ${(0, import_markdown_prep9.escapeHtml)(count)}</span>` : "");
        box.appendChild(head);
      }
      box.appendChild(body);
      root.appendChild(box);
    });
    ["verify"].forEach((key) => {
      if (seen.has(key) || !sections.some((sec) => sec.head)) {
        return;
      }
      const box = document.createElement("section");
      box.className = "proposed-plan-sec is-missing";
      box.dataset.sec = key;
      box.innerHTML = `<div class="proposed-plan-sec-head is-static"><span class="material-symbols-outlined" aria-hidden="true">expand_more</span><span>${(0, import_markdown_prep9.escapeHtml)(t(`proposedPlanSection_${key}`))}</span></div><div class="proposed-plan-missing"><span class="material-symbols-outlined" aria-hidden="true">warning</span><span class="proposed-plan-missing-text">${(0, import_markdown_prep9.escapeHtml)(t(`proposedPlanMissingText_${key}`))}</span><button type="button" class="proposed-plan-missing-btn" data-plan-action="complete">${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanComplete"))}</button></div>`;
      root.appendChild(box);
    });
  }
  __name(decoratePlanSections, "decoratePlanSections");
  function planCountLabel(n, kind) {
    return t(kind === "files" ? "proposedPlanFilesCount" : "proposedPlanStepsCount", n);
  }
  __name(planCountLabel, "planCountLabel");
  function renderProposedPlanCard(planBody, opts) {
    const raw = stripPlanImplementWrapper(planBody);
    const partial = Boolean(opts && opts.partial);
    const summary = (0, import_plan_summary3.summarizePlanMarkdown)(raw);
    const title = (0, import_markdown_prep9.escapeHtml)(t("proposedPlanTitle"));
    const openTab = (0, import_markdown_prep9.escapeHtml)(t("proposedPlanOpenTab"));
    const collapse = (0, import_markdown_prep9.escapeHtml)(t("proposedPlanCollapse"));
    const build = (0, import_markdown_prep9.escapeHtml)(t("proposedPlanBuild"));
    const copy = (0, import_markdown_prep9.escapeHtml)(t("proposedPlanCopy"));
    const icon = /* @__PURE__ */ __name((name) => `<span class="material-symbols-outlined" aria-hidden="true">${name}</span>`, "icon");
    const chips = [];
    if (summary.steps > 0) {
      chips.push(
        `<span class="proposed-plan-chip">${icon("format_list_numbered")}${(0, import_markdown_prep9.escapeHtml)(planCountLabel(summary.steps, "steps"))}</span>`
      );
    }
    if (summary.files > 0) {
      chips.push(
        `<span class="proposed-plan-chip">${icon("description")}${(0, import_markdown_prep9.escapeHtml)(planCountLabel(summary.files, "files"))}</span>`
      );
    }
    if (summary.missing.length) {
      const names = summary.missing.map((key) => t(`proposedPlanSection_${key}`)).join(", ");
      chips.push(
        `<span class="proposed-plan-chip is-warn" title="${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanIncompleteHint"))}">${icon("warning")}${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanMissing", names))}</span>`
      );
    }
    chips.push(
      `<span class="proposed-plan-chip is-warn proposed-plan-truncated-chip">${icon("content_cut")}${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanTruncated"))}</span>`
    );
    chips.push(
      `<span class="proposed-plan-chip is-info proposed-plan-edited-chip" title="${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanEditedHint"))}">${icon("edit_note")}${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanEdited"))}</span>`
    );
    const status = /* @__PURE__ */ __name((state2, name, label) => `<span class="proposed-plan-pill proposed-plan-pill-${state2}">${name ? icon(name) : ""}${(0, import_markdown_prep9.escapeHtml)(label)}</span>`, "status");
    return `<div class="proposed-plan-card${partial ? " is-partial" : ""}${summary.goal ? " has-goal" : ""}" data-plan-raw="${(0, import_markdown_prep9.escapeHtml)(raw)}" data-plan-state="draft"><div class="proposed-plan-head"><button class="proposed-plan-toggle" type="button" data-plan-action="toggle" aria-expanded="true" title="${collapse}"><span class="material-symbols-outlined proposed-plan-title-icon" aria-hidden="true">checklist</span><span class="proposed-plan-title">${title}</span></button>` + status("ready", "", t("proposedPlanStatusReady")) + status("streaming", "", t("proposedPlanStatusStreaming")) + status("done", "check_circle", t("proposedPlanStatusDone")) + status("superseded", "history", t("proposedPlanStatusSuperseded")) + `<span class="proposed-plan-head-spacer"></span><div class="proposed-plan-actions"><button class="proposed-plan-icon-btn" type="button" data-plan-action="copy" title="${copy}" aria-label="${copy}">${icon("content_copy")}</button><button class="proposed-plan-icon-btn" type="button" data-plan-action="open-tab" title="${openTab}" aria-label="${openTab}">${icon("preview")}</button><button class="proposed-plan-icon-btn proposed-plan-chevron-btn" type="button" data-plan-action="toggle" title="${collapse}" aria-label="${collapse}"><span class="material-symbols-outlined proposed-plan-chevron" aria-hidden="true">expand_less</span></button></div></div>` + (summary.goal ? `<div class="proposed-plan-goal" title="${(0, import_markdown_prep9.escapeHtml)(summary.goal)}">${(0, import_markdown_prep9.escapeHtml)(summary.goal)}</div>` : "") + `<div class="proposed-plan-meta">${chips.join("")}</div><div class="proposed-plan-body">${renderPlanBodyHtml(raw)}</div><div class="proposed-plan-foot"><span class="proposed-plan-foot-hint">${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanFootHint"))}</span><button class="proposed-plan-secondary-btn proposed-plan-continue" type="button" data-plan-action="continue" title="${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanContinueHint"))}">${icon("play_arrow")}<span>${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanContinue"))}</span></button><button class="proposed-plan-secondary-btn proposed-plan-edit" type="button" data-plan-action="edit" title="${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanEditHint"))}">${icon("edit")}<span>${(0, import_markdown_prep9.escapeHtml)(t("proposedPlanEditBtn"))}</span></button><button class="proposed-plan-build" type="button" data-plan-action="build" title="${build}">${icon("construction")}<span>${build}</span></button></div></div>`;
  }
  __name(renderProposedPlanCard, "renderProposedPlanCard");
  function setProposedPlanCollapsed(card, collapsed) {
    if (!(card instanceof HTMLElement)) {
      return;
    }
    const body = (
      /** @type {HTMLElement | null} */
      card.querySelector(".proposed-plan-body")
    );
    if (!body) {
      return;
    }
    card.classList.toggle("is-collapsed", collapsed);
    body.hidden = collapsed;
    card.querySelectorAll("[data-plan-action='toggle']").forEach((toggle) => {
      toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      toggle.title = collapsed ? t("proposedPlanExpand") : t("proposedPlanCollapse");
    });
  }
  __name(setProposedPlanCollapsed, "setProposedPlanCollapsed");
  function openProposedPlanInTab(card) {
    if (!(card instanceof HTMLElement)) {
      return;
    }
    const raw = stripPlanImplementWrapper(card.dataset.planRaw || "");
    if (!raw) {
      return;
    }
    const key = raw.replace(/\s+/g, " ").trim();
    import_panel_state11.panelState.lastOpenedPlanKey = key;
    host.postMessage({
      type: "openPlanMarkdown",
      text: raw,
      reveal: "preview"
    });
  }
  __name(openProposedPlanInTab, "openProposedPlanInTab");
  function getMarkedApi() {
    if (typeof marked === "undefined") {
      return null;
    }
    if (marked && typeof marked.parse === "function" && marked.Renderer) {
      return marked;
    }
    if (marked && typeof marked.marked === "function") {
      return {
        parse: marked.marked.parse || marked.marked,
        parseInline: marked.marked.parseInline || marked.parseInline,
        Renderer: marked.Renderer || marked.marked.Renderer,
        use: marked.use || marked.marked.use
      };
    }
    return null;
  }
  __name(getMarkedApi, "getMarkedApi");
  var CODE_KEYWORDS = /* @__PURE__ */ new Set([
    "as",
    "async",
    "await",
    "any",
    "boolean",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "def",
    "default",
    "delete",
    "do",
    "elif",
    "else",
    "enum",
    "export",
    "extends",
    "finally",
    "for",
    "from",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "keyof",
    "let",
    "new",
    "never",
    "number",
    "of",
    "private",
    "protected",
    "public",
    "return",
    "static",
    "string",
    "switch",
    "throw",
    "try",
    "type",
    "typeof",
    "unknown",
    "var",
    "void",
    "while",
    "with",
    "yield"
  ]);
  var CODE_LITERALS = /* @__PURE__ */ new Set([
    "false",
    "None",
    "null",
    "super",
    "this",
    "true",
    "undefined"
  ]);
  function inferCodeLanguage(meta) {
    const explicit = String(meta?.language || "").trim().toLowerCase();
    if (explicit) {
      return explicit;
    }
    const path = String(meta?.path || "").split(/[?#]/)[0];
    const ext = path.match(/\.([^.\\/]+)$/)?.[1]?.toLowerCase() || "";
    const aliases = {
      cjs: "javascript",
      htm: "html",
      js: "javascript",
      jsonc: "json",
      jsx: "javascript",
      mjs: "javascript",
      py: "python",
      rb: "ruby",
      sh: "shell",
      ts: "typescript",
      tsx: "typescript",
      yml: "yaml"
    };
    return aliases[ext] || ext;
  }
  __name(inferCodeLanguage, "inferCodeLanguage");
  function codeTokenClass(token, language, precedingText, followingText) {
    if (token.startsWith("//") || token.startsWith("/*") || language === "python" && token.startsWith("#")) {
      return "comment";
    }
    if (/^['"`]/.test(token)) {
      return "string";
    }
    if (/^\d/.test(token)) {
      return "number";
    }
    if (CODE_KEYWORDS.has(token)) {
      return "keyword";
    }
    if (CODE_LITERALS.has(token)) {
      return "literal";
    }
    if (/^[A-Z][A-Za-z0-9_$]*$/.test(token)) {
      return "type";
    }
    if (/\.\s*$/.test(precedingText)) {
      return "property";
    }
    if (/^\s*\(/.test(followingText)) {
      return "function";
    }
    return "variable";
  }
  __name(codeTokenClass, "codeTokenClass");
  function dotContextBefore(source, index) {
    let i = index;
    while (i > 0 && /\s/.test(source[i - 1])) {
      i -= 1;
    }
    return source.slice(i > 0 ? i - 1 : 0, index);
  }
  __name(dotContextBefore, "dotContextBefore");
  function parenContextAfter(source, index) {
    let i = index;
    while (i < source.length && /\s/.test(source[i])) {
      i += 1;
    }
    return source.slice(index, source[i] === "(" ? i + 1 : i);
  }
  __name(parenContextAfter, "parenContextAfter");
  function highlightCode(text, language) {
    const source = String(text || "");
    const commentPattern = language === "python" || language === "ruby" || language === "shell" ? "#[^\\n]*" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
    const tokenRe = new RegExp(
      "(" + commentPattern + "|'(?:\\\\.|[^'\\\\])*'|\"(?:\\\\.|[^\"\\\\])*\"|`(?:\\\\.|[^`\\\\])*`|\\b\\d+(?:\\.\\d+)?\\b|\\b[A-Za-z_$][\\w$]*\\b)",
      "g"
    );
    const parts = [];
    let cursor = 0;
    let match;
    while (match = tokenRe.exec(source)) {
      parts.push((0, import_markdown_prep9.escapeHtml)(source.slice(cursor, match.index)));
      const token = match[0];
      const kind = codeTokenClass(
        token,
        language,
        dotContextBefore(source, match.index),
        parenContextAfter(source, match.index + token.length)
      );
      parts.push(
        kind ? `<span class="syntax-${kind}">${(0, import_markdown_prep9.escapeHtml)(token)}</span>` : (0, import_markdown_prep9.escapeHtml)(token)
      );
      cursor = match.index + token.length;
    }
    parts.push((0, import_markdown_prep9.escapeHtml)(source.slice(cursor)));
    return parts.join("");
  }
  __name(highlightCode, "highlightCode");
  var MARKDOWN_FENCE_LANGS = /* @__PURE__ */ new Set(["markdown", "md", "gfm", "mdx"]);
  function looksLikeMarkdownProse(text) {
    const lines = String(text || "").split("\n");
    const nonEmpty = lines.filter((l) => l.trim());
    if (nonEmpty.length < 3) {
      return false;
    }
    const hasHeading = nonEmpty.some((l) => /^#{1,6}\s+\S/.test(l));
    const items = nonEmpty.filter((l) => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(l));
    if (!hasHeading || !items.length) {
      return false;
    }
    const yamlItems = items.filter((l) => /^\s*-\s+[\w.-]+:(?:\s|$)/.test(l));
    if (yamlItems.length * 2 >= items.length) {
      return false;
    }
    const codeish = nonEmpty.filter((l) => /[;{}]\s*$|^\s*(?:import|export|const|let|function|def|class)\s/.test(l));
    return codeish.length * 10 < nonEmpty.length;
  }
  __name(looksLikeMarkdownProse, "looksLikeMarkdownProse");
  function renderMarkdownFenceHtml(inner) {
    const api = getMarkedApi();
    let previewHtml = "";
    try {
      previewHtml = api ? api.parse(inner, { async: false }) : "";
    } catch {
      previewHtml = "";
    }
    if (!previewHtml) {
      return "";
    }
    const sourceLabel = (0, import_markdown_prep9.escapeHtml)(t("codeSource"));
    const copyLabel = (0, import_markdown_prep9.escapeHtml)(t("codeCopy"));
    return `<div class="md-pre-wrap is-md-preview"><div class="md-pre-box"><div class="md-pre-tools"><button type="button" class="md-pre-tool" data-code-action="source" aria-pressed="false" title="${sourceLabel}" aria-label="${sourceLabel}"><span class="material-symbols-outlined" aria-hidden="true">code</span></button><button type="button" class="md-pre-tool" data-code-action="copy" title="${copyLabel}" aria-label="${copyLabel}"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span></button></div><div class="md-md-preview">${previewHtml}</div><pre class="md-pre md-md-source"><code>${(0, import_markdown_prep9.escapeHtml)(inner)}</code></pre></div></div>
`;
  }
  __name(renderMarkdownFenceHtml, "renderMarkdownFenceHtml");
  function renderCodeBlockHtml(text, langRaw) {
    const inner = String(text || "").replace(/\n$/, "");
    if ((0, import_markdown_prep9.isFilePath)(inner.trim()) && !inner.includes("\n")) {
      return fileLinkHtml(inner.trim());
    }
    const meta = (0, import_markdown_prep9.parseCodeFenceMeta)(langRaw);
    const language = inferCodeLanguage(meta);
    if (!meta.path && !meta.startLine && (MARKDOWN_FENCE_LANGS.has(language) || !language && looksLikeMarkdownProse(inner))) {
      const mdHtml = renderMarkdownFenceHtml(inner);
      if (mdHtml) {
        return mdHtml;
      }
    }
    const lines = inner.split("\n");
    const showLines = meta.startLine > 0 && Number.isFinite(meta.startLine) && lines.length > 0;
    const codeHtml = showLines ? lines.map((line, i) => {
      const n = meta.startLine + i;
      return `<span class="md-line"><span class="md-ln" aria-hidden="true">${n}</span><span class="md-line-text">${highlightCode(line, language)}</span></span>`;
    }).join("\n") : highlightCode(inner, language);
    let metaHtml = "";
    if (meta.path || showLines) {
      const fileType = selectionFileType({
        path: meta.path,
        language: meta.language
      });
      const fileTypePart = meta.path ? `<span class="selection-file-icon md-file-icon selection-file-icon-${fileType.className}" aria-hidden="true">${(0, import_markdown_prep9.escapeHtml)(fileType.label)}</span>` : "";
      const pathPart = meta.path ? (0, import_markdown_prep9.isFilePath)(meta.path) || meta.path.includes("/") ? fileLinkHtml(meta.path) : `<span class="md-pre-path">${(0, import_markdown_prep9.escapeHtml)(meta.path)}</span>` : "";
      const linesPart = showLines ? `<span class="md-pre-lines">${meta.startLine === meta.endLine ? `line ${meta.startLine}` : `lines ${meta.startLine}\u2013${meta.endLine}`}</span>` : "";
      metaHtml = `<div class="md-pre-meta${showLines ? " md-pre-toggle" : ""}"` + (showLines ? ` role="button" tabindex="0" aria-expanded="false" aria-label="${UI_LANG === "ru" ? "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u043B\u0438 \u0441\u043A\u0440\u044B\u0442\u044C \u043A\u043E\u0434" : "Show or hide code"}">` : `>`) + `<span class="md-pre-meta-main">` + fileTypePart + pathPart + (pathPart && linesPart ? `<span class="md-pre-meta-sep">\xB7</span>` : "") + linesPart + `</span>` + (showLines ? `<span class="material-symbols-outlined md-pre-chevron" aria-hidden="true">expand_more</span>` : "") + `</div>`;
    }
    const wrapLabel = (0, import_markdown_prep9.escapeHtml)(t("codeWrap"));
    const copyLabel = (0, import_markdown_prep9.escapeHtml)(t("codeCopy"));
    const toolsHtml = `<div class="md-pre-tools"><button type="button" class="md-pre-tool" data-code-action="wrap" aria-pressed="false" title="${wrapLabel}" aria-label="${wrapLabel}"><span class="material-symbols-outlined" aria-hidden="true">wrap_text</span></button><button type="button" class="md-pre-tool" data-code-action="copy" title="${copyLabel}" aria-label="${copyLabel}"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span></button></div>`;
    return `<div class="md-pre-wrap${showLines ? " has-lines is-collapsible is-collapsed" : ""}">` + metaHtml + `<div class="md-pre-box">` + toolsHtml + `<pre class="md-pre"><code>${codeHtml}</code></pre></div></div>
`;
  }
  __name(renderCodeBlockHtml, "renderCodeBlockHtml");
  function codeBlockPlainText(wrap) {
    const code = wrap?.querySelector(".md-pre code");
    if (!code) {
      return "";
    }
    const lines = code.querySelectorAll(".md-line-text");
    if (lines.length) {
      return Array.from(lines, (el) => el.textContent || "").join("\n");
    }
    return code.textContent || "";
  }
  __name(codeBlockPlainText, "codeBlockPlainText");
  function handleCodeBlockAction(btn) {
    const wrap = btn?.closest(".md-pre-wrap");
    if (!wrap) {
      return;
    }
    const action = btn.getAttribute("data-code-action");
    if (action === "wrap") {
      const on = wrap.classList.toggle("is-wrapped");
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      return;
    }
    if (action === "source") {
      const on = wrap.classList.toggle("is-source");
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      return;
    }
    if (action === "copy") {
      const text = codeBlockPlainText(wrap);
      if (!text) {
        return;
      }
      const done = /* @__PURE__ */ __name(() => showCopyToast(t("copied")), "done");
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => {
          host.postMessage({ type: "copyText", text });
        });
        return;
      }
      host.postMessage({ type: "copyText", text });
    }
  }
  __name(handleCodeBlockAction, "handleCodeBlockAction");
  function toggleCodeBlock(toggle) {
    const wrap = toggle?.closest(".md-pre-wrap.is-collapsible");
    if (!wrap) {
      return;
    }
    const collapsed = wrap.classList.toggle("is-collapsed");
    toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
  }
  __name(toggleCodeBlock, "toggleCodeBlock");
  var markdownReady = false;
  function ensureMarkdownRenderer() {
    const api = getMarkedApi();
    if (markdownReady) {
      return Boolean(api);
    }
    if (!api || !api.Renderer) {
      return false;
    }
    markdownReady = true;
    const renderer = new api.Renderer();
    renderer.code = function(token) {
      return renderCodeBlockHtml(token.text, token.lang);
    };
    renderer.codespan = function({ text }) {
      const value = String(text || "");
      if ((0, import_markdown_prep9.isFilePath)(value)) {
        return fileLinkHtml(value);
      }
      if (/^https?:\/\/\S+$/i.test(value.trim())) {
        const href = value.trim();
        return `<a class="md-link" href="${(0, import_markdown_prep9.escapeHtml)(
          href
        )}" data-href="${(0, import_markdown_prep9.escapeHtml)(href)}"><code class="md-code">${(0, import_markdown_prep9.escapeHtml)(
          value
        )}</code></a>`;
      }
      return `<code class="md-code">${(0, import_markdown_prep9.escapeHtml)(value)}</code>`;
    };
    renderer.heading = function({ tokens, depth }) {
      const level = Math.min(3, Math.max(1, depth || 1));
      return `<div class="md-h md-h${level}">${this.parser.parseInline(
        tokens
      )}</div>
`;
    };
    renderer.paragraph = function({ tokens }) {
      return `<div class="md-p">${this.parser.parseInline(tokens)}</div>
`;
    };
    renderer.blockquote = function({ tokens }) {
      return `<blockquote class="md-quote">${this.parser.parse(
        tokens
      )}</blockquote>
`;
    };
    renderer.list = function({ items, ordered, start }) {
      const tag = ordered ? "ol" : "ul";
      const startAttr = ordered && start !== 1 ? ` start="${start}"` : "";
      const body = items.map((item) => this.listitem(item)).join("");
      return `<${tag} class="md-list md-${tag}"${startAttr}>${body}</${tag}>
`;
    };
    renderer.listitem = function(item) {
      let body = "";
      if (item.task) {
        const checked = item.checked ? " checked" : "";
        body += `<input class="md-task" type="checkbox" disabled${checked} /> `;
      }
      body += this.parser.parse(item.tokens, !!item.loose);
      return `<li class="md-li">${body}</li>
`;
    };
    renderer.checkbox = function() {
      return "";
    };
    renderer.strong = function({ tokens }) {
      return `<strong class="md-strong">${this.parser.parseInline(
        tokens
      )}</strong>`;
    };
    renderer.em = function({ tokens }) {
      return `<em class="md-em">${this.parser.parseInline(tokens)}</em>`;
    };
    renderer.del = function({ tokens }) {
      return `<del class="md-del">${this.parser.parseInline(tokens)}</del>`;
    };
    renderer.link = function({ href, title, tokens }) {
      const label = this.parser.parseInline(tokens);
      const safeHref = String(href || "");
      if (!/^https?:\/\//i.test(safeHref)) {
        if ((0, import_markdown_prep9.isFilePath)(safeHref)) {
          return fileLinkHtml(safeHref);
        }
        return label;
      }
      const t2 = title ? ` title="${(0, import_markdown_prep9.escapeHtml)(title)}"` : "";
      return `<a class="md-link" href="${(0, import_markdown_prep9.escapeHtml)(
        safeHref
      )}" data-href="${(0, import_markdown_prep9.escapeHtml)(safeHref)}"${t2}>${label}</a>`;
    };
    renderer.image = function({ text, href }) {
      return (0, import_markdown_prep9.escapeHtml)(text || href || "");
    };
    renderer.html = function({ text }) {
      return (0, import_markdown_prep9.escapeHtml)(text || "");
    };
    renderer.hr = function() {
      return '<hr class="md-hr" />\n';
    };
    renderer.br = function() {
      return "<br />";
    };
    renderer.table = function(token) {
      let header = "";
      for (const cell of token.header) {
        header += this.tablecell(cell);
      }
      let body = "";
      for (const row of token.rows) {
        let cells = "";
        for (const cell of row) {
          cells += this.tablecell(cell);
        }
        body += this.tablerow({ text: cells });
      }
      return `<div class="md-table-wrap"><table class="md-table"><thead>${this.tablerow(
        { text: header }
      )}</thead><tbody>${body}</tbody></table></div>
`;
    };
    renderer.tablerow = function({ text }) {
      return `<tr>${text}</tr>
`;
    };
    renderer.tablecell = function(cell) {
      const tag = cell.header ? "th" : "td";
      const align = cell.align ? ` style="text-align:${cell.align}"` : "";
      return `<${tag} class="md-td"${align}>${this.parser.parseInline(
        cell.tokens
      )}</${tag}>`;
    };
    renderer.text = function(token) {
      if (token.tokens && token.tokens.length) {
        return this.parser.parseInline(token.tokens);
      }
      return linkifyPlainText(String(token.text || ""), !!token.escaped);
    };
    api.use({
      renderer,
      gfm: true,
      breaks: true,
      pedantic: false
    });
    return true;
  }
  __name(ensureMarkdownRenderer, "ensureMarkdownRenderer");
  function renderInlineMarkdown(text, opts) {
    const raw = String(text || "");
    if (!raw) {
      return "";
    }
    const extracted = replaceCitationFences(raw, Boolean(opts && opts.userChrome));
    const plans = replaceProposedPlanBlocks(extracted.text);
    const api = getMarkedApi();
    if (ensureMarkdownRenderer() && api) {
      try {
        const html = api.parse(plans.text, { async: false });
        return restoreProposedPlanBlocks(
          (0, import_markdown_prep9.restoreCitationFences)(html, extracted.blocks),
          plans.blocks
        );
      } catch {
      }
    }
    if (extracted.blocks.length || plans.blocks.length) {
      return restoreProposedPlanBlocks(
        (0, import_markdown_prep9.restoreCitationFences)(
          `<div class="md-p">${linkifyPlainText(plans.text, false).replace(
            /\n/g,
            "<br />"
          )}</div>`,
          extracted.blocks
        ),
        plans.blocks
      );
    }
    return `<div class="md-p">${linkifyPlainText(raw, false).replace(
      /\n/g,
      "<br />"
    )}</div>`;
  }
  __name(renderInlineMarkdown, "renderInlineMarkdown");
  var TODO_PLAN_HEADING_RE = /^(?:#{1,6}[ \t]*)?(?:План(?:\s+(?:работ|реализации|действий|изменений|выполнения))?|Plan(?:\s+(?:of\s+work|of\s+action|implementation|changes|execution))?|Implementation\s+plan|Что\s+(?:я\s+)?буду\s+делать|What\s+(?:I\s+)?(?:will|'ll)\s+do|Действия|Actions|Шаги|Steps)\s*:?\s*$/i;
  var TODO_PLAN_ITEM_RE = /^[ \t]*(?:\d+[.)]|[-*+•])\s+\S/;
  function stripTodoDuplicatedPlanText(text) {
    const value = String(text || "");
    if (!value.trim()) {
      return "";
    }
    if (/(?:<proposed_plan>|&lt;proposed_plan&gt;)/i.test(value)) {
      return value;
    }
    const lines = value.split(/\r?\n/);
    const out = [];
    let i = 0;
    let strippedAny = false;
    while (i < lines.length) {
      if (TODO_PLAN_HEADING_RE.test(lines[i].trim())) {
        i += 1;
        while (i < lines.length && !lines[i].trim()) {
          i += 1;
        }
        let sawItem = false;
        while (i < lines.length) {
          if (TODO_PLAN_ITEM_RE.test(lines[i])) {
            sawItem = true;
            i += 1;
            continue;
          }
          if (!lines[i].trim()) {
            let j = i;
            while (j < lines.length && !lines[j].trim()) {
              j += 1;
            }
            if (j < lines.length && TODO_PLAN_ITEM_RE.test(lines[j])) {
              i = j;
              continue;
            }
          }
          break;
        }
        if (sawItem) {
          strippedAny = true;
        }
        continue;
      }
      out.push(lines[i]);
      i += 1;
    }
    if (!strippedAny) {
      return value;
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  __name(stripTodoDuplicatedPlanText, "stripTodoDuplicatedPlanText");
  function maybeStripTodoPlanText(el, text) {
    const value = String(text || "");
    if (!value.trim()) {
      return value;
    }
    const turn = el && el.closest && el.closest(".chat-turn") || (typeof currentChatTurnEl !== "undefined" && currentChatTurnEl && typeof messagesEl !== "undefined" && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null);
    const hasTodoCard = Boolean(
      turn && turn.querySelector && turn.querySelector(".agent-step-todo")
    );
    if (!hasTodoCard) {
      return value;
    }
    return stripTodoDuplicatedPlanText(value);
  }
  __name(maybeStripTodoPlanText, "maybeStripTodoPlanText");
  function renderPreviewMarkdown(text) {
    const raw = String(text || "");
    if (!raw) {
      return "";
    }
    const api = getMarkedApi();
    if (ensureMarkdownRenderer() && api && typeof api.parseInline === "function") {
      try {
        return api.parseInline(raw, { async: false });
      } catch {
      }
    }
    return (0, import_markdown_prep9.escapeHtml)(raw);
  }
  __name(renderPreviewMarkdown, "renderPreviewMarkdown");

  // media/src/panel/09-timeline-tools.js
  var import_panel_state12 = __toESM(require_panel_state());
  var import_markdown_prep10 = __toESM(require_markdown_prep());
  var import_narration_steps = __toESM(require_narration_steps());
  var TOOL_NAME_ALIASES = {
    read_file: "read_files",
    write_file: "editor",
    search_replace: "editor",
    search_text: "search_codebase",
    run_command: "run_commands",
    list_files: "list_files",
    fetch_url: "fetch_web_content",
    // Pi SDK built-in tools (src/runtime/piTurnRunner.ts).
    read: "read_files",
    grep: "search_codebase",
    find: "search_codebase",
    ls: "list_files",
    bash: "run_commands",
    edit: "editor",
    write: "editor"
  };
  function canonicalToolName(raw) {
    const n = String(raw || "").trim();
    return TOOL_NAME_ALIASES[n] || n;
  }
  __name(canonicalToolName, "canonicalToolName");
  function fileBase(p) {
    const s = String(p || "").trim().replace(/[\\/]+$/, "");
    if (!s) {
      return "";
    }
    const parts = s.split(/[\\/]/).filter(Boolean);
    return parts[parts.length - 1] || s;
  }
  __name(fileBase, "fileBase");
  function argsPreviewFromToolText(text) {
    const raw = String(text || "").replace(/^⚙\s*/, "").trim();
    const match = raw.match(/^[a-zA-Z0-9_]+\(([\s\S]*)\)$/);
    return match ? match[1] : "";
  }
  __name(argsPreviewFromToolText, "argsPreviewFromToolText");
  function toolStepMatchKey(name, argsPreview, label) {
    const tool = canonicalToolName(name || parseToolName(label) || "");
    let path = "";
    const rawArgs = String(argsPreview || "").trim();
    if (rawArgs) {
      let pathMatch = rawArgs.match(
        /"(?:relativePath|path|file_path|command|query|queries|url|task|skill|question)"\s*:\s*"((?:\\.|[^"\\])*)"/
      );
      if (!pathMatch) {
        pathMatch = rawArgs.match(
          /"(?:relativePath|path|file_path|command|query|queries|url|task|skill|question)"\s*:\s*"((?:\\.|[^"\\])*)/
        );
      }
      if (pathMatch) {
        path = pathMatch[1].replace(/\\"/g, '"');
      }
      if (!path) {
        const arrayMatch = rawArgs.match(
          /"(?:commands|paths|file_paths|files|queries)"\s*:\s*\["((?:\\.|[^"\\])*)"/
        );
        if (arrayMatch) {
          path = arrayMatch[1].replace(/\\"/g, '"');
        }
      }
      if (!path) {
        const requestMatch = rawArgs.match(
          /"requests"\s*:\s*\[\s*\{\s*"url"\s*:\s*"((?:\\.|[^"\\])*)/
        );
        if (requestMatch) {
          path = requestMatch[1].replace(/\\"/g, '"');
        }
      }
    }
    if (!path && label) {
      path = String(label).replace(/^(чтение|запись|правка|список|поиск|команда|read|write|edit|list|search|run)\s+/i, "").replace(/\s*·\s*\d+\s+\S+$/u, "").replace(/\s*\(\+\d+\)\s*$/, "").trim();
    }
    return `${tool}::${fileBase(path)}`;
  }
  __name(toolStepMatchKey, "toolStepMatchKey");
  function formatCmdEntry(entry) {
    if (typeof entry === "string") return entry;
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      if (typeof entry.command === "string") {
        const a = Array.isArray(entry.args) ? entry.args.map(String) : [];
        return a.length > 0 ? `${entry.command} ${a.join(" ")}` : entry.command;
      }
    }
    return String(entry);
  }
  __name(formatCmdEntry, "formatCmdEntry");
  function formatToolHumanLabel(name, argsPreview, metrics, status, resultPreview) {
    const toolName = canonicalToolName(name);
    let args = {};
    const rawArgs = String(argsPreview || "").trim();
    if (rawArgs) {
      try {
        args = JSON.parse(rawArgs);
      } catch {
        let pathMatch = rawArgs.match(
          /"(?:relativePath|path|file_path|pattern)"\s*:\s*"((?:\\.|[^"\\])*)"/
        );
        if (!pathMatch) {
          pathMatch = rawArgs.match(
            /"(?:relativePath|path|file_path|pattern)"\s*:\s*"((?:\\.|[^"\\])*)/
          );
        }
        if (pathMatch) {
          args.path = pathMatch[1].replace(/\\"/g, '"');
          args.relativePath = args.path;
        }
        const cmdMatch = rawArgs.match(/"command"\s*:\s*"((?:\\.|[^"\\])*)"/);
        if (cmdMatch) {
          args.command = cmdMatch[1].replace(/\\"/g, '"');
        } else {
          const cmdPartial = rawArgs.match(/"command"\s*:\s*"((?:\\.|[^"\\])*)/);
          if (cmdPartial) {
            args.command = cmdPartial[1].replace(/\\"/g, '"');
          }
        }
        if (!cmdMatch && !args.command) {
          const cmdsStr = rawArgs.match(/"commands"\s*:\s*"((?:\\.|[^"\\])*)/);
          if (cmdsStr) {
            args.commands = cmdsStr[1].replace(/\\"/g, '"');
          }
        }
        if (!cmdMatch && typeof args.commands !== "string") {
          const cmdsMatch = rawArgs.match(
            /"commands"\s*:\s*\[((?:[^\]]{0,200}))/
          );
          if (cmdsMatch) {
            const inner = cmdsMatch[1];
            const items = [];
            const re = /"((?:\\.|[^"\\])*)"/g;
            let m2;
            while ((m2 = re.exec(inner)) !== null) {
              items.push(m2[1].replace(/\\"/g, '"'));
            }
            if (!items.length) {
              const partial = inner.match(/"((?:\\.|[^"\\])*)/);
              if (partial) {
                items.push(partial[1].replace(/\\"/g, '"'));
              }
            }
            if (items.length) {
              args.commands = items;
            }
          }
        }
        const queryMatch = rawArgs.match(
          /"(?:query|queries)"\s*:\s*"((?:\\.|[^"\\])*)"/
        );
        if (queryMatch) {
          args.query = queryMatch[1].replace(/\\"/g, '"');
        }
        const taskMatch = rawArgs.match(/"task"\s*:\s*"((?:\\.|[^"\\])*)/);
        if (taskMatch) {
          args.task = taskMatch[1].replace(/\\"/g, '"');
        }
        const systemPromptMatch = rawArgs.match(
          /"systemPrompt"\s*:\s*"((?:\\.|[^"\\])*)/
        );
        if (systemPromptMatch) {
          args.systemPrompt = systemPromptMatch[1].replace(/\\"/g, '"');
        }
        if (!args.names) {
          const namesMatch = rawArgs.match(/"names"\s*:\s*\[([^\]]{0,400})/);
          if (namesMatch) {
            const items = [];
            const re = /"((?:\\.|[^"\\])*)"/g;
            let nm;
            while ((nm = re.exec(namesMatch[1])) !== null) {
              items.push(nm[1].replace(/\\"/g, '"'));
            }
            if (items.length) {
              args.names = items;
            }
          }
        }
        const startLineMatch = rawArgs.match(/"start_line"\s*:\s*(\d+)/);
        if (startLineMatch && args.start_line == null) {
          args.start_line = Number(startLineMatch[1]);
        }
        const endLineMatch = rawArgs.match(/"end_line"\s*:\s*(\d+)/);
        if (endLineMatch && args.end_line == null) {
          args.end_line = Number(endLineMatch[1]);
        }
      }
    }
    const firstString = /* @__PURE__ */ __name((v) => typeof v === "string" ? v.trim() : Array.isArray(v) && v.length ? String(v[0] || "").trim() : "", "firstString");
    const filesFromArgs = /* @__PURE__ */ __name(() => {
      const out = [];
      const push = /* @__PURE__ */ __name((v) => {
        if (typeof v === "string" && v.trim()) out.push(v.trim());
        else if (v && typeof v === "object") {
          const p = v.path || v.relativePath || v.file_path;
          if (typeof p === "string" && p.trim()) out.push(p.trim());
        }
      }, "push");
      for (const key of ["files", "paths", "file_paths"]) {
        const v = args[key];
        if (Array.isArray(v)) v.forEach(push);
        else if (v) push(v);
      }
      if (!out.length && (args.path || args.relativePath)) {
        out.push(String(args.path || args.relativePath).trim());
      }
      return out;
    }, "filesFromArgs");
    const m = metrics || {};
    const asPositiveLine = /* @__PURE__ */ __name((v) => {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
      return Number.isFinite(n) && n > 0 ? n : 0;
    }, "asPositiveLine");
    const formatLineRange = /* @__PURE__ */ __name((startLine, endLine) => {
      const sl = asPositiveLine(startLine);
      if (!sl) return "";
      const el = asPositiveLine(endLine);
      return el ? ` (${sl}\u2013${el})` : ` (${sl}+)`;
    }, "formatLineRange");
    switch (toolName) {
      case "read_files": {
        const paths = m.files && m.files.length ? m.files : filesFromArgs();
        const names = paths.map((p) => fileBase(String(p || ""))).filter(Boolean);
        if (!names.length) {
          return t("toolHumanRead", "");
        }
        const shown = names.slice(0, 3).join(", ");
        const extra = names.length > 3 ? ` +${names.length - 3}` : "";
        let lineRange = "";
        if (names.length === 1) {
          const firstFile = Array.isArray(args.files) && args.files[0];
          lineRange = formatLineRange(
            firstFile?.start_line ?? args.start_line,
            firstFile?.end_line ?? args.end_line
          );
        }
        return t("toolHumanRead", shown) + extra + lineRange;
      }
      case "editor": {
        const filePath = m.files && m.files[0] || args.path || args.relativePath || "";
        const isCreate = m.created === true || !args.old_text && !args.insert_line && !!args.new_text;
        return isCreate ? t("toolHumanCreate", fileBase(filePath)) : t("toolHumanReplace", fileBase(filePath));
      }
      case "list_files":
        return t("toolHumanList", fileBase(args.path || args.relativePath) || ".");
      case "search_codebase": {
        const query = firstString(args.queries || args.query || args.pattern);
        const previewMatches = typeof m.matches === "number" ? m.matches : (String(resultPreview || "").match(/:\d+:/g) || []).length;
        const countSuffix = status === "done" && previewMatches > 0 ? ` (${previewMatches})` : "";
        return t("toolHumanSearch", query) + countSuffix;
      }
      case "run_commands": {
        let cmd = "";
        if (Array.isArray(args.commands) && args.commands.length) {
          cmd = args.commands.map(formatCmdEntry).join(" && ");
        } else if (args.commands && typeof args.commands === "object") {
          cmd = formatCmdEntry(args.commands);
        } else if (typeof args.commands === "string") {
          cmd = args.commands;
        } else if (Array.isArray(args) && args.length) {
          cmd = args.map(formatCmdEntry).join(" && ");
        } else if (typeof args.command === "string") {
          cmd = args.command;
        } else if (typeof args.cmd === "string") {
          cmd = args.cmd;
        } else if (typeof args === "string") {
          cmd = args;
        }
        const exitSuffix = status === "error" && typeof m.exitCode === "number" ? ` \xB7 ${t("toolMetricExit")} ${m.exitCode}` : "";
        return t("toolHumanRun", cmd) + exitSuffix;
      }
      case "fetch_web_content":
      case "fetch_url":
        return t("toolHumanFetch", String(args.url || firstString(args.requests && args.requests[0] && args.requests[0].url) || "").trim());
      case "screenshot_url":
        return t("toolHumanScreenshot", String(args.url || "").trim());
      case "open_external":
        return t("toolHumanOpen", String(args.url || "").trim());
      case "http_request": {
        const method = String(args.method || "GET").toUpperCase();
        const statusSuffix = typeof m.httpStatus === "number" ? ` \xB7 ${m.httpStatus}` : "";
        return t("toolHumanHttp", `${method} ${String(args.url || "").trim()}`.trim()) + statusSuffix;
      }
      case "browser_navigate":
        return t("toolHumanBrowserNav", String(args.url || "").trim());
      case "browser_snapshot":
        return t("toolHumanBrowserSnap");
      case "browser_click":
        return t("toolHumanBrowserClick");
      case "browser_type":
        return t("toolHumanBrowserType");
      case "browser_close":
        return t("toolHumanBrowserClose");
      case "get_diagnostics":
        return t("toolHumanDiagnostics");
      case "ask_question":
        return t("toolHumanAskQuestion", String(args.question || "").trim());
      case "submit_and_exit":
        return t("toolHumanSubmitExit");
      case "skills":
        return t("toolHumanSkill", String(args.skill || "").trim());
      case "apply_patch":
        return t("toolHumanApplyPatch");
      case "spawn_agent": {
        const task = String(
          args.task || args.prompt || args.systemPrompt || ""
        ).trim();
        const short = task.length > 80 ? `${task.slice(0, 77)}\u2026` : task;
        const base = t("toolHumanSpawn", short);
        if (status === "error") {
          const err = String(resultPreview || "").replace(/^Субагент ошибка:\s*/i, "").replace(/^Sub-agent error:\s*/i, "").trim();
          if (err) {
            const errShort = err.length > 100 ? `${err.slice(0, 97)}\u2026` : err;
            return `${base} \xB7 ${t("toolSpawnError", errShort)}`;
          }
          return `${base} \xB7 ${t("toolSpawnError", "")}`;
        }
        return base;
      }
      case "vision_attached_screenshot":
        return t("toolHumanVisionAttached");
      case "vision_page_url":
        return t("toolHumanVisionPageUrl");
      case "tools_activate": {
        let names = Array.isArray(args.names) ? args.names.map((n) => String(n || "").trim()).filter(Boolean) : [];
        if (!names.length && status === "done") {
          const am = String(resultPreview || "").match(/Activated:\s*([^.]+)/);
          if (am) {
            names = am[1].split(",").map((s) => s.trim()).filter(Boolean);
          }
        }
        if (names.length) {
          const shown = names.slice(0, 3).join(", ");
          const extra = names.length > 3 ? ` +${names.length - 3}` : "";
          return t("toolHumanActivate", shown) + extra;
        }
        if (args.list === true) {
          return t("toolHumanActivateList");
        }
        return t("toolHumanActivate", "");
      }
      case "screenshot_plan_explore":
        return t("toolHumanScreenshotExplore");
      default: {
        if (toolName.startsWith("mcp__")) {
          const short = toolName.replace(/^mcp__[^_]+__/, "") || toolName;
          return t("toolHumanMcp", short);
        }
        if (toolName.startsWith("subagent_")) {
          return t("toolHumanSpawn", toolName.replace(/^subagent_/, ""));
        }
        return t("toolHumanTool", toolName);
      }
    }
  }
  __name(formatToolHumanLabel, "formatToolHumanLabel");
  function formatToolLine(text) {
    const raw = String(text || "").replace(/^⚙\s*/, "").trim();
    const match = raw.match(/^([a-zA-Z0-9_]+)\(([\s\S]*)\)$/);
    if (!match) {
      return raw;
    }
    return formatToolHumanLabel(match[1], match[2]);
  }
  __name(formatToolLine, "formatToolLine");
  function parseToolName(text) {
    const raw = String(text || "").replace(/^⚙\s*/, "").trim();
    const match = raw.match(/^([a-zA-Z0-9_]+)\(/);
    if (match) {
      return match[1];
    }
    const line = String(text || "");
    const prefix = line.split("\xB7")[0].trim().toLowerCase();
    if (prefix === "read" || prefix === t("toolKindRead").toLowerCase()) {
      return "read_file";
    }
    if (prefix === "write" || prefix === t("toolKindWrite").toLowerCase()) {
      return "write_file";
    }
    if (prefix === "replace" || prefix === t("toolKindReplace").toLowerCase()) {
      return "search_replace";
    }
    if (prefix === "list" || prefix === t("toolKindList").toLowerCase()) {
      return "list_files";
    }
    if (prefix === "search" || prefix === t("toolKindSearch").toLowerCase()) {
      return "search_text";
    }
    if (prefix === "run" || prefix === t("toolKindRun").toLowerCase()) {
      return "run_command";
    }
    if (prefix === "fetch" || prefix === t("toolKindFetch").toLowerCase()) {
      return "fetch_url";
    }
    if (prefix === "open" || prefix === t("toolKindOpen").toLowerCase()) {
      return "open_external";
    }
    if (prefix === "mcp" || prefix === t("toolKindMcp").toLowerCase()) {
      return "mcp__tool";
    }
    return "";
  }
  __name(parseToolName, "parseToolName");
  function toolKind(name) {
    const n = canonicalToolName(name);
    if (n === "read_files") {
      return "read";
    }
    if (n === "editor" || n === "apply_patch") {
      return "replace";
    }
    if (n === "list_files") {
      return "list";
    }
    if (n === "search_codebase") {
      return "search";
    }
    if (n === "run_commands") {
      return "run";
    }
    if (n === "http_request") {
      return "fetch";
    }
    if (n === "fetch_web_content" || n === "fetch_url") {
      return "fetch";
    }
    if (n === "open_external") {
      return "open";
    }
    if (n === "vision" || n === "inspect_images" || n === "vision_attached_screenshot" || n === "vision_page_url" || n === "vision_figma_screenshot" || n === "vision_page_screenshot") {
      return "vision";
    }
    if (n === "screenshot_plan_explore" || n === "delegate_task") {
      return "explore";
    }
    if (n === "spawn_agent" || n.startsWith("subagent_")) {
      return "explore";
    }
    if (n === "ask_question") {
      return "open";
    }
    if (n.startsWith("mcp__")) {
      return "mcp";
    }
    return n ? "tool" : "";
  }
  __name(toolKind, "toolKind");
  function toolKindLabel(kind) {
    switch (kind) {
      case "read":
        return t("toolKindRead");
      case "list":
        return t("toolKindList");
      case "write":
        return t("toolKindWrite");
      case "replace":
        return t("toolKindReplace");
      case "run":
        return t("toolKindRun");
      case "fetch":
        return t("toolKindFetch");
      case "open":
        return t("toolKindOpen");
      case "mcp":
        return t("toolKindMcp");
      case "vision":
        return t("toolKindVision");
      case "explore":
        return t("toolKindExplore");
      case "search":
        return t("toolKindSearch");
      default:
        return t("toolKindTool");
    }
  }
  __name(toolKindLabel, "toolKindLabel");
  function toolTypeLabels(group) {
    const counts = /* @__PURE__ */ new Map();
    for (const el of group.querySelectorAll(".msg.tool")) {
      if (el.classList.contains("agent-step")) {
        const stepKind = el.dataset.stepKind || "";
        if (stepKind && stepKind !== "tool") {
          continue;
        }
      }
      const name = el.dataset.toolName || parseToolName(el.dataset.raw || "");
      const kind = toolKind(name) || "tool";
      counts.set(kind, (counts.get(kind) || 0) + 1);
    }
    const order = [
      "vision",
      "read",
      "search",
      "list",
      "write",
      "replace",
      "run",
      "fetch",
      "open",
      "mcp",
      "explore"
    ];
    const parts = [];
    for (const kind of order) {
      const n = counts.get(kind);
      if (!n) {
        continue;
      }
      if (kind === "read") {
        parts.push(t("toolFiles", n));
        continue;
      }
      parts.push(t("toolTypeCount", toolKindLabel(kind), n));
    }
    for (const [kind, n] of counts) {
      if (!order.includes(kind) && n) {
        parts.push(t("toolTypeCount", toolKindLabel(kind), n));
      }
    }
    return parts;
  }
  __name(toolTypeLabels, "toolTypeLabels");
  function toolTypesSummary(group) {
    return toolTypeLabels(group).join(" \xB7 ");
  }
  __name(toolTypesSummary, "toolTypesSummary");
  function countAgentSteps(group) {
    if (!group) {
      return 0;
    }
    let n = 0;
    for (const el of group.querySelectorAll(".msg.tool")) {
      if (el.classList.contains("agent-step")) {
        const kind = el.dataset.stepKind || "";
        if (kind === "text") {
          continue;
        }
        n += 1;
        continue;
      }
      n += 1;
    }
    return n;
  }
  __name(countAgentSteps, "countAgentSteps");
  function stepsCountLabel(n) {
    if (n <= 0) {
      return "";
    }
    if (n === 1) {
      return t("stepsOne");
    }
    return t("stepsMany", n);
  }
  __name(stepsCountLabel, "stepsCountLabel");
  function timelineToolErrorsCount(group) {
    if (!group) {
      return 0;
    }
    return group.querySelectorAll(
      '.agent-step[data-step-kind="tool"][data-status="error"]'
    ).length;
  }
  __name(timelineToolErrorsCount, "timelineToolErrorsCount");
  function timelineToolStepsCount(group) {
    if (!group) {
      return 0;
    }
    return group.querySelectorAll(
      ".agent-step[data-step-kind='tool']"
    ).length;
  }
  __name(timelineToolStepsCount, "timelineToolStepsCount");
  function timelineEditedFilesCount(group) {
    if (!group) {
      return 0;
    }
    const files = /* @__PURE__ */ new Set();
    for (const el of group.querySelectorAll(
      ".agent-step[data-step-kind='tool'][data-tool-name]"
    )) {
      const name = canonicalToolName(el.dataset.toolName || "");
      if (name !== "editor" && name !== "apply_patch") {
        continue;
      }
      let metrics = null;
      try {
        metrics = JSON.parse(el.dataset.metrics || "null");
      } catch {
        metrics = null;
      }
      for (const f of Array.isArray(metrics?.files) ? metrics.files : []) {
        const p = String(f || "").trim();
        if (p) {
          files.add(p);
        }
      }
    }
    return files.size;
  }
  __name(timelineEditedFilesCount, "timelineEditedFilesCount");
  function timelineLooksLikeTransportFailure(group) {
    if (!group) {
      return false;
    }
    const body = group.querySelector(".tool-group-body");
    const steps = agentStepsInBody(body);
    if (!steps.length) {
      return false;
    }
    return steps.some((el) => {
      if (el.dataset.stepKind !== "retry") {
        return false;
      }
      const label = String(
        el.querySelector(".agent-step-label")?.textContent || el.dataset.raw || ""
      );
      return /API\s*5\d\d\b|Internal Server Error|ECONNRESET|fetch failed/i.test(
        label
      );
    });
  }
  __name(timelineLooksLikeTransportFailure, "timelineLooksLikeTransportFailure");
  function markFailedToolGroups() {
    for (const group of messagesEl.querySelectorAll(
      ".tool-group.agent-timeline"
    )) {
      if (!timelineLooksLikeTransportFailure(group)) {
        continue;
      }
      const summary = group.querySelector(".tool-group-summary");
      if (summary) {
        summary.textContent = t("runFailedSummary");
      }
      group.dataset.failed = "1";
    }
  }
  __name(markFailedToolGroups, "markFailedToolGroups");
  function finishRunWithError(text, detail) {
    const msg = String(text || "").trim();
    const full = String(detail || "").trim();
    sealToolGroups();
    markFailedToolGroups();
    if (msg) {
      const last = import_panel_state12.panelState.uiMessagesCache[import_panel_state12.panelState.uiMessagesCache.length - 1];
      const same = last && last.role === "error" && String(last.text || "") === msg && String(last.detail || "") === full;
      if (!same) {
        import_panel_state12.panelState.uiMessagesCache.push({
          role: "error",
          text: msg,
          ...full ? { detail: full } : {}
        });
        appendMessage(
          "error",
          msg,
          import_panel_state12.panelState.uiMessagesCache.length - 1,
          -1,
          void 0,
          true,
          void 0,
          void 0,
          full || void 0
        );
      }
    }
    setAgentStatus("", true);
    setIdleAndDrain();
    scrollToBottom();
  }
  __name(finishRunWithError, "finishRunWithError");
  function finalizeRunningTimelines() {
    for (const group of messagesEl.querySelectorAll(
      ".tool-group.agent-timeline.is-run-working"
    )) {
      group.classList.remove("is-run-working");
      updateToolGroupSummary(group);
    }
    if (import_panel_state12.panelState.lastRunDurationMs > 0 && import_panel_state12.panelState.lastRunDurationChatId === String(import_panel_state12.panelState.activeChatId || "")) {
      applyRunDurationToTimeline(import_panel_state12.panelState.lastRunDurationMs, import_panel_state12.panelState.lastTtftMs, import_panel_state12.panelState.lastRunOutputTokens);
    }
  }
  __name(finalizeRunningTimelines, "finalizeRunningTimelines");
  function sealToolGroups() {
    for (const group of messagesEl.querySelectorAll(
      ".tool-group:not([data-sealed])"
    )) {
      if (countAgentSteps(group) === 0) {
        group.remove();
        continue;
      }
      dedupeThinkingSteps(group);
      dropPlaceholderThinkingSteps(group);
      if (countAgentSteps(group) === 0) {
        group.remove();
        continue;
      }
      group.dataset.sealed = "1";
      dropRawToolRows(group);
      if (import_panel_state12.panelState.busy && !restoringChatScroll) {
        const turn = group.closest(".chat-turn");
        if (!currentChatTurnEl || !turn || turn === currentChatTurnEl) {
          group.classList.add("is-run-working");
        }
      }
      group.classList.add("is-collapsed");
      const toggle = group.querySelector(".tool-group-toggle");
      if (toggle) {
        toggle.hidden = false;
        toggle.setAttribute("aria-expanded", "false");
      }
      if (timelineLooksLikeTransportFailure(group)) {
        const summary = group.querySelector(".tool-group-summary");
        if (summary) {
          summary.textContent = t("runFailedSummary");
        }
        group.dataset.failed = "1";
      } else {
        updateToolGroupSummary(group);
      }
      collapseLongThinkingSteps(group);
    }
    for (const group of messagesEl.querySelectorAll(
      ".reasoning-group:not([data-sealed])"
    )) {
      const turn = group.closest(".chat-turn") || messagesEl;
      const timeline = turn.querySelector(
        ".tool-group.agent-timeline .agent-step[data-step-kind='thinking']"
      );
      if (timeline) {
        group.remove();
        continue;
      }
      const legacyRaw = String(group.dataset.raw || "").trim();
      if (!legacyRaw || isThinkingPlaceholder(legacyRaw)) {
        group.remove();
        continue;
      }
      group.dataset.sealed = "1";
      updateReasoningGroupSummary(group);
    }
    collapseTurnThinkingDuplicates();
  }
  __name(sealToolGroups, "sealToolGroups");
  function normalizeThinkingKey(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }
  __name(normalizeThinkingKey, "normalizeThinkingKey");
  function thinkingStepsIn(scope) {
    if (!scope) {
      return [];
    }
    return [...scope.querySelectorAll(".agent-step[data-step-kind='thinking']")];
  }
  __name(thinkingStepsIn, "thinkingStepsIn");
  function agentStepsInBody(body) {
    if (!body) {
      return [];
    }
    return [...body.children].filter(
      (el) => el.classList && el.classList.contains("agent-step")
    );
  }
  __name(agentStepsInBody, "agentStepsInBody");
  function collapseTurnThinkingDuplicates() {
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : messagesEl;
    const seen = /* @__PURE__ */ new Set();
    for (const el of thinkingStepsIn(turn)) {
      const key = normalizeThinkingKey(el.dataset.raw);
      if (!key || isThinkingPlaceholder(key)) {
        continue;
      }
      if (seen.has(key)) {
        el.remove();
      } else {
        seen.add(key);
      }
    }
    dedupeTurnTimelines();
  }
  __name(collapseTurnThinkingDuplicates, "collapseTurnThinkingDuplicates");
  function dedupeThinkingSteps(group) {
    if (!group) {
      return;
    }
    const body = group.querySelector(".tool-group-body");
    if (!body) {
      return;
    }
    const seenThinking = /* @__PURE__ */ new Set();
    for (const el of agentStepsInBody(body)) {
      if (el.dataset.stepKind !== "thinking") {
        continue;
      }
      const key = normalizeThinkingKey(el.dataset.raw);
      if (!key || isThinkingPlaceholder(key)) {
        continue;
      }
      if (seenThinking.has(key)) {
        el.remove();
      } else {
        seenThinking.add(key);
      }
    }
  }
  __name(dedupeThinkingSteps, "dedupeThinkingSteps");
  function dropPlaceholderThinkingSteps(group) {
    if (!group) {
      return;
    }
    const body = group.querySelector(".tool-group-body");
    if (!body) {
      return;
    }
    const steps = agentStepsInBody(body);
    const thinkingSteps = steps.filter(
      (el) => el.dataset.stepKind === "thinking"
    );
    if (!thinkingSteps.length) {
      return;
    }
    const hasRealInGroup = thinkingSteps.some((el) => !isThinkingPlaceholder(el.dataset.raw)) || steps.some((el) => el.dataset.stepKind !== "thinking");
    const turn = group.closest(".chat-turn") || messagesEl;
    const hasAssistantText = Boolean(
      [...turn.querySelectorAll(".msg-wrap-assistant .msg")].some(
        (el) => String(el.dataset.raw || "").trim()
      )
    );
    if (!hasRealInGroup && !hasAssistantText) {
      return;
    }
    for (const el of thinkingSteps) {
      if (isThinkingPlaceholder(el.dataset.raw)) {
        el.remove();
      }
    }
  }
  __name(dropPlaceholderThinkingSteps, "dropPlaceholderThinkingSteps");
  function cleanSealedThinkingPlaceholders() {
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    if (!turn) {
      return;
    }
    const hasAssistantText = Boolean(
      [...turn.querySelectorAll(".msg-wrap-assistant .msg")].some(
        (el) => String(el.dataset.raw || "").trim()
      )
    );
    if (!hasAssistantText) {
      return;
    }
    for (const group of turn.querySelectorAll(
      ".tool-group.agent-timeline[data-sealed='1']"
    )) {
      const body = group.querySelector(".tool-group-body");
      if (!body) {
        continue;
      }
      const thinkingSteps = [
        ...body.querySelectorAll(
          ".agent-step[data-step-kind='thinking']"
        )
      ];
      if (!thinkingSteps.length) {
        continue;
      }
      const hasRealInGroup = thinkingSteps.some((el) => !isThinkingPlaceholder(el.dataset.raw)) || Boolean(
        body.querySelector(
          ".agent-step:not([data-step-kind='thinking'])"
        )
      );
      void hasRealInGroup;
      for (const el of thinkingSteps) {
        if (isThinkingPlaceholder(el.dataset.raw)) {
          el.remove();
        }
      }
      if (countAgentSteps(group) === 0) {
        group.remove();
      }
    }
  }
  __name(cleanSealedThinkingPlaceholders, "cleanSealedThinkingPlaceholders");
  function findTurnThinkingByText(text) {
    const key = normalizeThinkingKey(text);
    if (!key || isThinkingPlaceholder(key)) {
      return null;
    }
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : messagesEl;
    for (const el of thinkingStepsIn(turn)) {
      if (normalizeThinkingKey(el.dataset.raw) === key) {
        return el;
      }
    }
    return null;
  }
  __name(findTurnThinkingByText, "findTurnThinkingByText");
  function findLatestTurnThinking() {
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : messagesEl;
    const all = thinkingStepsIn(turn);
    return all.length ? all[all.length - 1] : null;
  }
  __name(findLatestTurnThinking, "findLatestTurnThinking");
  function hasCommittedToolAfter(el) {
    if (!el) {
      return false;
    }
    const turn = el.closest(".chat-turn") || messagesEl;
    const steps = [...turn.querySelectorAll(".agent-step")];
    const ix = steps.indexOf(el);
    if (ix < 0) {
      return false;
    }
    for (let i = ix + 1; i < steps.length; i += 1) {
      if (steps[i].dataset.stepKind === "tool" && steps[i].dataset.status && steps[i].dataset.status !== "queued") {
        return true;
      }
    }
    return false;
  }
  __name(hasCommittedToolAfter, "hasCommittedToolAfter");
  function dedupeTurnTimelines() {
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    if (!turn) {
      return;
    }
    const groups = [...turn.querySelectorAll(".tool-group.agent-timeline")];
    if (groups.length < 2) {
      return;
    }
    const primary = groups[0];
    const primaryBody = primary.querySelector(".tool-group-body");
    if (!primaryBody) {
      return;
    }
    const known = new Set(
      [...primaryBody.querySelectorAll(".agent-step[data-step-kind='thinking']")].map(
        (el) => normalizeThinkingKey(el.dataset.raw)
      )
    );
    for (let i = 1; i < groups.length; i += 1) {
      const body = groups[i].querySelector(".tool-group-body");
      if (!body) {
        groups[i].remove();
        continue;
      }
      for (const el of agentStepsInBody(body)) {
        if (el.dataset.stepKind === "thinking") {
          const key = normalizeThinkingKey(el.dataset.raw);
          if (key && known.has(key)) {
            el.remove();
            continue;
          }
          if (key) {
            known.add(key);
          }
        }
        primaryBody.appendChild(el);
      }
      groups[i].remove();
    }
    dedupeThinkingSteps(primary);
  }
  __name(dedupeTurnTimelines, "dedupeTurnTimelines");
  function updateReasoningGroupSummary(group) {
    if (!group) {
      return;
    }
    const summary = group.querySelector(".reasoning-group-summary");
    const raw = String(group.dataset.raw || "").trim();
    if (summary) {
      summary.textContent = raw ? t("thinkingLabel") : t("thinkingWorking");
    }
    group.title = "";
    const toggle = group.querySelector(".reasoning-group-toggle");
    if (toggle) {
      toggle.title = group.classList.contains("is-collapsed") ? t("showThinking") : t("hideThinking");
    }
  }
  __name(updateReasoningGroupSummary, "updateReasoningGroupSummary");
  function isThinkingPlaceholder(text) {
    const raw = String(text || "").trim();
    return !raw || raw === "Thinking\u2026" || raw === "Thinking..." || raw === "Planning\u2026" || raw === "Planning..." || raw === "Reviewing\u2026" || raw === "Reviewing..." || raw === "Reason\u2026" || raw === "Reason..." || raw === "Thoughts\u2026" || raw === "Thoughts..." || raw === "\u0420\u0430\u0437\u0443\u043C\u2026" || raw === "\u0420\u0430\u0437\u0443\u043C..." || raw === "\u041C\u044B\u0441\u043B\u0438\u2026" || raw === "\u041C\u044B\u0441\u043B\u0438..." || raw === "\u0414\u0443\u043C\u0430\u044E\u2026" || raw === "\u0414\u0443\u043C\u0430\u044E..." || raw === "\u041F\u043B\u0430\u043D\u0438\u0440\u0443\u044E\u2026" || raw === "\u041F\u043B\u0430\u043D\u0438\u0440\u0443\u044E..." || raw === "\u0418\u0437\u0443\u0447\u0430\u044E\u2026" || raw === "\u0418\u0437\u0443\u0447\u0430\u044E..." || raw === "Continuing\u2026" || raw === "Continuing...";
  }
  __name(isThinkingPlaceholder, "isThinkingPlaceholder");
  function upsertReasoning(text, options = {}) {
    const raw = String(text || "").trim();
    if (!raw) {
      return null;
    }
    return upsertAgentStep({
      stepId: options.stepId || "thinking-live",
      kind: "thinking",
      text: raw
    });
  }
  __name(upsertReasoning, "upsertReasoning");
  function clearStoppedRunArtifacts() {
    if (import_panel_state12.panelState.streamingEl) {
      const wrap = import_panel_state12.panelState.streamingEl.closest(".msg-wrap-assistant");
      (wrap || import_panel_state12.panelState.streamingEl).remove();
      import_panel_state12.panelState.streamingEl = null;
    }
    import_panel_state12.panelState.streamingRenderScheduled = false;
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    if (turn) {
      for (const group of turn.querySelectorAll(".tool-group")) {
        group.remove();
      }
      for (const group of turn.querySelectorAll(".reasoning-group")) {
        group.remove();
      }
    } else {
      for (const group of messagesEl.querySelectorAll(
        ".tool-group:not([data-sealed])"
      )) {
        group.remove();
      }
      for (const group of messagesEl.querySelectorAll(
        ".reasoning-group:not([data-sealed])"
      )) {
        group.remove();
      }
    }
    while (import_panel_state12.panelState.uiMessagesCache.length && import_panel_state12.panelState.uiMessagesCache[import_panel_state12.panelState.uiMessagesCache.length - 1]?.role === "tool") {
      import_panel_state12.panelState.uiMessagesCache.pop();
    }
    cancelRunningTodoPlans();
  }
  __name(clearStoppedRunArtifacts, "clearStoppedRunArtifacts");
  function cancelRunningTodoPlans() {
    const cards = messagesEl.querySelectorAll(
      '.agent-step-todo[data-status="running"]'
    );
    if (!cards.length) {
      return;
    }
    const cancelledText = t("cancelledByUser") || "Cancelled by user";
    for (const el of cards) {
      const items = el.querySelectorAll(".todo-plan-item");
      const steps = [];
      items.forEach((row) => {
        const titleEl = row.querySelector(".todo-plan-item-title");
        const rawStatus = row.getAttribute("data-todo-status") || "pending";
        const status = rawStatus === "done" ? "done" : rawStatus === "in_progress" ? "pending" : "pending";
        steps.push({
          title: titleEl ? titleEl.textContent || "" : "",
          status
        });
      });
      el.dataset.status = "error";
      el.dataset.cancelled = "1";
      renderTodoStep(el, {
        stepId: el.getAttribute("data-step-id") || "",
        kind: "todo",
        name: "update_todo",
        status: "error",
        steps,
        resultPreview: cancelledText,
        ...el.getAttribute("data-agent-id") ? { agentId: el.getAttribute("data-agent-id") } : {},
        ...el.getAttribute("data-agent-name") ? { agentName: el.getAttribute("data-agent-name") } : {},
        ...el.getAttribute("data-agent-role") ? { agentRole: el.getAttribute("data-agent-role") } : {}
      });
    }
  }
  __name(cancelRunningTodoPlans, "cancelRunningTodoPlans");
  function completeRunningTodoPlans() {
    const cards = messagesEl.querySelectorAll(
      '.agent-step-todo[data-status="running"]'
    );
    if (!cards.length) {
      return;
    }
    for (const el of cards) {
      const card = (
        /** @type {any} */
        el
      );
      const stored = Array.isArray(card.__harborTodoSteps) ? card.__harborTodoSteps : [];
      const steps = stored.length ? stored.map((item) => ({ ...item, status: "done" })) : [...el.querySelectorAll(".todo-plan-item")].map((row) => {
        const titleEl = row.querySelector(".todo-plan-item-title");
        return {
          title: titleEl ? titleEl.textContent || "" : "",
          status: "done"
        };
      });
      el.setAttribute("data-status", "done");
      el.setAttribute("data-todo-card-collapsed", "1");
      renderTodoStep(el, {
        stepId: el.getAttribute("data-step-id") || "",
        kind: "todo",
        name: "update_todo",
        status: "done",
        steps,
        ...el.getAttribute("data-agent-id") ? { agentId: el.getAttribute("data-agent-id") } : {},
        ...el.getAttribute("data-agent-name") ? { agentName: el.getAttribute("data-agent-name") } : {},
        ...el.getAttribute("data-agent-role") ? { agentRole: el.getAttribute("data-agent-role") } : {}
      });
    }
  }
  __name(completeRunningTodoPlans, "completeRunningTodoPlans");
  function toolGroupHasContent(group) {
    const body = group?.querySelector(".tool-group-body");
    if (!body) {
      return false;
    }
    for (const el of agentStepsInBody(body)) {
      const kind = el.dataset.stepKind || "";
      if (kind === "text") {
        continue;
      }
      if (kind === "thinking") {
        if (!isThinkingPlaceholder(el.dataset.raw)) {
          return true;
        }
        continue;
      }
      return true;
    }
    return Boolean(body.querySelector(".msg.tool:not(.agent-step)"));
  }
  __name(toolGroupHasContent, "toolGroupHasContent");
  function groupRunDurationMs(group) {
    const el = (group.matches("[data-run-duration-ms]") ? group : null) || group.querySelector("[data-run-duration-ms]");
    if (!el) {
      return 0;
    }
    const ms = Number(el.getAttribute("data-run-duration-ms")) || 0;
    return ms > 0 ? ms : 0;
  }
  __name(groupRunDurationMs, "groupRunDurationMs");
  function groupTtftMs(group) {
    const el = (group.matches("[data-ttft-ms]") ? group : null) || group.querySelector("[data-ttft-ms]") || (group.matches("[data-run-duration-ms]") ? group : null) || group.querySelector("[data-run-duration-ms]");
    if (!el) {
      return 0;
    }
    const ms = Number(el.getAttribute("data-ttft-ms")) || 0;
    return ms > 0 ? ms : 0;
  }
  __name(groupTtftMs, "groupTtftMs");
  function groupOutputTokens(group) {
    const el = (group.matches("[data-output-tokens]") ? group : null) || group.querySelector("[data-output-tokens]");
    if (!el) {
      return 0;
    }
    const n = Number(el.getAttribute("data-output-tokens")) || 0;
    return n > 0 ? n : 0;
  }
  __name(groupOutputTokens, "groupOutputTokens");
  function applyRunDurationToTimeline(runDurationMs, ttftMs, runOutputTokens) {
    if (!(runDurationMs > 0)) {
      return;
    }
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    const scope = turn || messagesEl;
    const groups = scope.querySelectorAll(
      ".tool-group.agent-timeline"
    );
    const group = groups[groups.length - 1];
    if (!group) {
      return;
    }
    if (groupRunDurationMs(group) <= 0) {
      group.setAttribute("data-run-duration-ms", String(Math.round(runDurationMs)));
    }
    if (ttftMs > 0 && groupTtftMs(group) <= 0) {
      group.setAttribute("data-ttft-ms", String(Math.round(ttftMs)));
    }
    if (runOutputTokens > 0 && groupOutputTokens(group) <= 0) {
      group.setAttribute(
        "data-output-tokens",
        String(Math.round(runOutputTokens))
      );
    }
    if (!group.dataset.sealed) {
      group.dataset.sealed = "1";
    }
    group.classList.remove("is-run-working");
    updateToolGroupSummary(group);
  }
  __name(applyRunDurationToTimeline, "applyRunDurationToTimeline");
  function formatRunDuration(ms) {
    const seconds = ms / 1e3;
    if (UI_LANG === "ru") {
      return seconds >= 90 ? `${Math.floor(seconds / 60)} \u043C\u0438\u043D ${Math.round(seconds % 60)} \u0441` : `${seconds.toFixed(1).replace(".", ",")} \u0441`;
    }
    return seconds >= 90 ? `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s` : `${seconds.toFixed(1)} s`;
  }
  __name(formatRunDuration, "formatRunDuration");
  function formatTokenSpeed(outputTokens, ms) {
    if (!(outputTokens > 0) || !(ms > 0)) {
      return "";
    }
    const speed = outputTokens / (ms / 1e3);
    const value = speed >= 10 ? String(Math.round(speed)) : speed.toFixed(1);
    return `${UI_LANG === "ru" ? value.replace(".", ",") : value} ${t(
      "tokenSpeedUnit"
    )}`;
  }
  __name(formatTokenSpeed, "formatTokenSpeed");
  function updateLiveStopwatch() {
    if (!runStartedAt) {
      return;
    }
    const group = getLiveStopwatchGroup();
    if (!group) {
      return;
    }
    paintLiveStopwatch(group);
  }
  __name(updateLiveStopwatch, "updateLiveStopwatch");
  function paintLiveStopwatch(group) {
    if (!group || !runStartedAt) {
      return false;
    }
    if (groupRunDurationMs(group) > 0) {
      return false;
    }
    let durationEl = group.querySelector(".tool-group-duration");
    if (!durationEl) {
      const toggle = group.querySelector(".tool-group-toggle");
      if (toggle) {
        durationEl = document.createElement("span");
        durationEl.className = "tool-group-duration";
        toggle.appendChild(durationEl);
      }
    }
    if (!durationEl) {
      return false;
    }
    const elapsed = Date.now() - runStartedAt;
    durationEl.hidden = false;
    durationEl.textContent = formatRunDuration(elapsed);
    return true;
  }
  __name(paintLiveStopwatch, "paintLiveStopwatch");
  function formatTurnTiming(ttftMs, totalMs) {
    if (!(totalMs > 0)) {
      return "";
    }
    const total = formatRunDuration(totalMs);
    if (ttftMs > 0 && ttftMs < totalMs) {
      const ttftRaw = formatRunDuration(ttftMs).replace(/\s*(с|s|мин|min).*$/, "");
      return t("runTiming", ttftRaw, total);
    }
    return total;
  }
  __name(formatTurnTiming, "formatTurnTiming");
  function formatTurnTimingDetail(ttftMs, totalMs) {
    if (!(totalMs > 0) || !(ttftMs > 0) || ttftMs >= totalMs) {
      return "";
    }
    return formatTurnTiming(ttftMs, totalMs);
  }
  __name(formatTurnTimingDetail, "formatTurnTimingDetail");
  function updateToolGroupSummary(group) {
    if (!group) {
      return;
    }
    const hasSteps = toolGroupHasContent(group);
    group.classList.toggle("has-steps", hasSteps);
    const toggle = group.querySelector(".tool-group-toggle");
    const chevron = group.querySelector(".tool-group-chevron");
    if (toggle) {
      toggle.hidden = false;
      toggle.disabled = !hasSteps;
      toggle.setAttribute(
        "aria-expanded",
        hasSteps && !group.classList.contains("is-collapsed") ? "true" : "false"
      );
    }
    if (chevron) {
      chevron.hidden = !hasSteps;
    }
    const summary = group.querySelector(".tool-group-summary");
    let durationEl = group.querySelector(".tool-group-duration");
    if (!durationEl && toggle) {
      durationEl = document.createElement("span");
      durationEl.className = "tool-group-duration";
      durationEl.hidden = true;
      toggle.appendChild(durationEl);
    }
    const runDurationMs = groupRunDurationMs(group);
    const ttftMs = groupTtftMs(group);
    const timingDetail = formatTurnTimingDetail(ttftMs, runDurationMs);
    if (summary) {
      const types = toolTypesSummary(group);
      if (group.dataset.failed === "1") {
        summary.textContent = t("runFailedSummary");
        summary.removeAttribute("title");
      } else if (group.dataset.sealed === "1") {
        const base = group.classList.contains("is-run-working") ? t("runWorking") : t("runDone");
        const parts = [stepsCountLabel(timelineToolStepsCount(group))].filter(
          Boolean
        );
        const files = timelineEditedFilesCount(group);
        if (files > 0) {
          parts.push(t("toolFiles", files));
        }
        const reviewAdd = Number(group.dataset.reviewAdded) || 0;
        const reviewDel = Number(group.dataset.reviewRemoved) || 0;
        if (reviewAdd > 0 || reviewDel > 0) {
          parts.push(`+${reviewAdd} \u2212${reviewDel}`);
        }
        const stepErrors = timelineToolErrorsCount(group);
        group.classList.toggle("has-step-errors", stepErrors > 0);
        if (stepErrors > 0) {
          parts.push(t("runErrors", stepErrors));
        }
        summary.textContent = `${base}${parts.length ? ` \xB7 ${parts.join(" \xB7 ")}` : ""}`;
        summary.removeAttribute("title");
      } else {
        const base = t("runWorking");
        summary.textContent = types ? `${base} \xB7 ${types}` : base;
        summary.removeAttribute("title");
      }
    }
    if (durationEl) {
      if (group.dataset.sealed === "1" && group.dataset.failed !== "1" && runDurationMs > 0) {
        durationEl.hidden = false;
        const tokenSpeed = formatTokenSpeed(
          groupOutputTokens(group),
          runDurationMs
        );
        durationEl.textContent = tokenSpeed ? `${formatRunDuration(runDurationMs)} \xB7 ${tokenSpeed}` : formatRunDuration(runDurationMs);
        if (timingDetail) {
          durationEl.title = timingDetail;
        } else {
          durationEl.removeAttribute("title");
        }
      } else if (!paintLiveStopwatch(group)) {
        durationEl.hidden = true;
        durationEl.textContent = "";
        durationEl.removeAttribute("title");
      }
    }
    if (toggle) {
      const sealedTypes = group.dataset.sealed === "1" && group.dataset.failed !== "1" ? toolTypesSummary(group) : "";
      const tipParts = [];
      if (!hasSteps) {
        toggle.title = "";
      } else if (group.classList.contains("is-collapsed")) {
        tipParts.push(
          sealedTypes ? `${t("showSteps")} \xB7 ${sealedTypes}` : t("showSteps")
        );
        if (timingDetail) {
          tipParts.push(timingDetail);
        }
        toggle.title = tipParts.join(" \xB7 ");
      } else {
        tipParts.push(t("hideSteps"));
        if (timingDetail) {
          tipParts.push(timingDetail);
        }
        toggle.title = tipParts.join(" \xB7 ");
      }
    }
  }
  __name(updateToolGroupSummary, "updateToolGroupSummary");
  function createToolGroup() {
    const group = document.createElement("div");
    group.className = "tool-group agent-timeline is-collapsed";
    group.innerHTML = `<button type="button" class="tool-group-toggle" aria-expanded="false" disabled><span class="tool-group-summary">${(0, import_markdown_prep10.escapeHtml)(t("runWorking"))}</span><span class="material-symbols-outlined tool-group-chevron" aria-hidden="true" hidden>expand_more</span><span class="tool-group-duration" hidden></span></button><div class="tool-group-live-note"></div><div class="tool-group-body agent-timeline-body"></div>`;
    return group;
  }
  __name(createToolGroup, "createToolGroup");
  function getActiveToolGroup() {
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    const scope = turn || messagesEl;
    const open = scope.querySelectorAll(".tool-group:not([data-sealed])");
    if (open.length > 0) {
      return open[open.length - 1];
    }
    return null;
  }
  __name(getActiveToolGroup, "getActiveToolGroup");
  function getLiveStopwatchGroup() {
    const open = getActiveToolGroup();
    if (open) {
      return open;
    }
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    const scope = turn || messagesEl;
    const working = scope.querySelectorAll(".tool-group.is-run-working");
    return working.length > 0 ? working[working.length - 1] : null;
  }
  __name(getLiveStopwatchGroup, "getLiveStopwatchGroup");
  function findOpenThinkingStep(body) {
    if (!body) {
      return null;
    }
    const steps = agentStepsInBody(body);
    let lastToolIx = -1;
    for (let i = 0; i < steps.length; i += 1) {
      if (steps[i].dataset.stepKind === "tool" && steps[i].dataset.status && steps[i].dataset.status !== "queued") {
        lastToolIx = i;
      }
    }
    for (let i = steps.length - 1; i > lastToolIx; i -= 1) {
      if (steps[i].dataset.stepKind === "thinking") {
        return steps[i];
      }
    }
    return null;
  }
  __name(findOpenThinkingStep, "findOpenThinkingStep");
  function ensureActiveToolGroup(opts) {
    const existing = getActiveToolGroup();
    if (existing) {
      return existing;
    }
    const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
    const scope = turn || messagesEl;
    const reopenable = [
      ...scope.querySelectorAll(
        ".tool-group.agent-timeline.is-run-working[data-sealed]"
      )
    ];
    if (!reopenable.length && import_panel_state12.panelState.busy && !(opts && opts.freshRun)) {
      const undated = [
        ...scope.querySelectorAll(
          ".tool-group.agent-timeline[data-sealed]:not([data-run-duration-ms])"
        )
      ];
      if (undated.length) {
        reopenable.push(undated[undated.length - 1]);
      }
    }
    if (reopenable.length) {
      const group2 = reopenable[reopenable.length - 1];
      group2.classList.remove("is-run-working");
      delete group2.dataset.sealed;
      updateToolGroupSummary(group2);
      keepStatusAtEnd();
      return group2;
    }
    const group = createToolGroup();
    const turnEl = ensureChatTurn();
    const textCard = findTurnTextStep(turnEl);
    if (textCard) {
      turnEl.insertBefore(group, textCard);
    } else {
      turnEl.appendChild(group);
    }
    keepStatusAtEnd();
    return group;
  }
  __name(ensureActiveToolGroup, "ensureActiveToolGroup");
  function agentStepStatusIcon(status, kind) {
    if (kind === "thinking") {
      return "psychology";
    }
    if (kind === "compaction") {
      return "compress";
    }
    if (kind === "checkpoint") {
      return "restore";
    }
    if (kind === "retry") {
      return "replay";
    }
    if (kind === "todo") {
      return "checklist";
    }
    if (kind === "tool" || !kind) {
      const nameHint = "";
      void nameHint;
    }
    if (status === "done") {
      return "check";
    }
    if (status === "error") {
      return "error";
    }
    if (status === "running") {
      return "progress_activity";
    }
    if (status === "queued") {
      return "schedule";
    }
    return "info";
  }
  __name(agentStepStatusIcon, "agentStepStatusIcon");
  function toolStepIcon(name, status) {
    if (status === "error") {
      return "error";
    }
    if (status === "running") {
      return "progress_activity";
    }
    const toolName = canonicalToolName(name);
    switch (toolName) {
      case "read_files":
        return "draft";
      case "list_files":
        return "folder_open";
      case "editor":
      case "apply_patch":
        return "edit";
      case "run_commands":
        return "terminal";
      case "http_request":
        return "http";
      case "search_codebase":
        return "search";
      case "fetch_web_content":
      case "fetch_url":
      case "open_external":
      case "screenshot_url":
        return "link";
      case "browser_navigate":
      case "browser_snapshot":
      case "browser_click":
      case "browser_type":
      case "browser_close":
        return "web";
      case "get_diagnostics":
        return "bug_report";
      case "ask_question":
        return "help";
      case "submit_and_exit":
        return "check_circle";
      case "skills":
        return "bolt";
      case "spawn_agent":
        return "account_tree";
      default:
        if (toolName.startsWith("mcp__")) {
          return "extension";
        }
        if (toolName.startsWith("subagent_")) {
          return "account_tree";
        }
        return status === "queued" ? "schedule" : "build";
    }
  }
  __name(toolStepIcon, "toolStepIcon");
  function findTurnTextStep(turnScope) {
    for (const card of turnScope.querySelectorAll(".agent-step-text-outside")) {
      if (card.parentElement === turnScope) {
        return card;
      }
    }
    return null;
  }
  __name(findTurnTextStep, "findTurnTextStep");
  function positionTextStepAfterTimeline(turnScope, el) {
    const group = turnScope.querySelector(".tool-group.agent-timeline");
    if (!group) {
      return;
    }
    const after = group.nextSibling;
    if (el !== after) {
      turnScope.insertBefore(el, after);
    }
  }
  __name(positionTextStepAfterTimeline, "positionTextStepAfterTimeline");
  function upsertTextBlockStep(step) {
    const raw = String(step.text || "").trim();
    if (!raw) {
      return null;
    }
    const turnScope = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : messagesEl;
    let el = findTurnTextStep(turnScope);
    if (!el) {
      el = document.createElement("div");
      el.className = "msg tool agent-step agent-step-text-outside";
      turnScope.appendChild(el);
    }
    el.dataset.stepId = String(step.stepId || "");
    el.dataset.stepKind = "text";
    el.dataset.status = "done";
    el.classList.add("agent-step-text");
    el.innerHTML = `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">subject</span><span class="agent-step-label agent-step-text-label"></span>`;
    const textLabel = el.querySelector(".agent-step-text-label");
    if (textLabel) {
      const shown = findDockableTodoCard() ? raw : (0, import_narration_steps.stripNarrationStepPrefix)(raw) || raw;
      textLabel.innerHTML = renderInlineMarkdown(shown);
    }
    advanceTodoPlanFromNarration(raw);
    positionTextStepAfterTimeline(turnScope, el);
    keepStatusAtEnd();
    scrollToBottom();
    return el;
  }
  __name(upsertTextBlockStep, "upsertTextBlockStep");
  function upsertAgentStep(step) {
    if (!step || !step.stepId) {
      return null;
    }
    if (step.kind === "text") {
      return upsertTextBlockStep(step);
    }
    if (step.kind === "tool" && (step.name === SUGGEST_STEPS_TOOL || step.stepId === SUGGEST_STEPS_STEP_ID)) {
      return upsertSuggestSteps(step);
    }
    if (step.kind === "tool" && GENERATED_ARTIFACT_TOOLS.includes(step.name) && !GENERATED_STEP_IDS.includes(step.stepId)) {
      return null;
    }
    if (step.kind === "todo") {
      const turnScope = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : messagesEl;
      const todoSel = `.agent-step[data-step-id="${String(step.stepId).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
      let todoEl = turnScope.querySelector(todoSel);
      const todoSteps = Array.isArray(step.steps) ? step.steps : [];
      if (todoSteps.length === 0) {
        if (todoEl) {
          todoEl.remove();
        }
        return null;
      }
      if (!todoEl) {
        todoEl = document.createElement("div");
        todoEl.className = "msg tool agent-step";
        todoEl.dataset.stepId = step.stepId;
        ensureChatTurn().appendChild(todoEl);
      }
      if (todoEl.dataset.cancelled === "1") {
        return todoEl;
      }
      todoEl.dataset.stepKind = "todo";
      if (step.status) {
        todoEl.dataset.status = step.status;
      }
      if (step.agentId) todoEl.dataset.agentId = String(step.agentId);
      if (step.agentName) todoEl.dataset.agentName = String(step.agentName);
      if (step.agentRole) todoEl.dataset.agentRole = String(step.agentRole);
      const isSubagentPlan = Boolean(
        step.agentId && String(step.agentId) !== "main" || step.agentName || step.agentRole
      );
      if (isSubagentPlan) {
        todoEl.dataset.subagentCard = "1";
      } else {
        delete todoEl.dataset.subagentCard;
      }
      todoEl.classList.add("agent-step-todo");
      todoEl.classList.toggle("agent-step-todo-subagent", isSubagentPlan);
      todoEl.__harborEditIds = /* @__PURE__ */ new Set();
      renderTodoStep(todoEl, step);
      positionTodoPlanAfterUser(turnScope, todoEl);
      keepStatusAtEnd();
      scrollToBottom();
      return todoEl;
    }
    if (step.kind === "thinking") {
      const incoming = String(step.text || "").trim();
      const incomingKey = normalizeThinkingKey(incoming);
      const sameText = findTurnThinkingByText(incoming);
      if (sameText) {
        sameText.dataset.stepId = step.stepId;
        renderThinkingStep(sameText, incoming);
        collapseTurnThinkingDuplicates();
        keepStatusAtEnd();
        scrollToBottom();
        return sameText;
      }
      const latest = findLatestTurnThinking();
      if (latest && !hasCommittedToolAfter(latest)) {
        latest.dataset.stepId = step.stepId;
        renderThinkingStep(latest, incoming);
        collapseTurnThinkingDuplicates();
        keepStatusAtEnd();
        scrollToBottom();
        return latest;
      }
    }
    if (step.kind === "tool") {
      noteEditForTodoPlan(step);
    }
    const stepIdSel = `.agent-step[data-step-id="${String(step.stepId).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
    let existingEl = messagesEl.querySelector(stepIdSel);
    let group;
    let body;
    if (existingEl) {
      group = existingEl.closest(".tool-group") || ensureActiveToolGroup();
    } else {
      group = ensureActiveToolGroup();
    }
    body = group && group.querySelector(".tool-group-body");
    if (!body) {
      return null;
    }
    let el = existingEl || body.querySelector(stepIdSel);
    if (!el && step.kind === "tool") {
      const key = toolStepMatchKey(step.name, step.argsPreview, "");
      const match = findMatchingToolStep(body, key);
      if (match && String(match.dataset.stepId || "").startsWith("tool-text-")) {
        el = match;
        el.dataset.stepId = step.stepId;
      }
    }
    if (step.kind === "thinking") {
      const openThinking = findOpenThinkingStep(body);
      if (openThinking) {
        el = openThinking;
        el.dataset.stepId = step.stepId;
      } else if (!el) {
        el = document.createElement("div");
        el.className = "msg tool agent-step";
        el.dataset.stepId = step.stepId;
        body.appendChild(el);
      }
    } else if (!el) {
      el = document.createElement("div");
      el.className = "msg tool agent-step";
      el.dataset.stepId = step.stepId;
      body.appendChild(el);
    }
    el.dataset.stepKind = step.kind || "tool";
    if (step.status) {
      el.dataset.status = step.status;
    }
    if (step.name) {
      el.dataset.toolName = step.name;
    }
    if (step.parentToolCallId) {
      el.classList.add("agent-step-subagent");
      el.dataset.parentToolCallId = String(step.parentToolCallId);
    } else {
      el.classList.remove("agent-step-subagent");
    }
    if (step.agentId) {
      el.dataset.agentId = String(step.agentId);
    }
    if (step.agentName) {
      el.dataset.agentName = String(step.agentName);
    }
    if (step.agentRole) {
      el.dataset.agentRole = String(step.agentRole);
    }
    if (typeof step.agentDepth === "number") {
      el.dataset.agentDepth = String(step.agentDepth);
    }
    if (step.metrics) {
      try {
        el.dataset.metrics = JSON.stringify(step.metrics);
      } catch {
      }
    }
    if (typeof step.runDurationMs === "number" && step.runDurationMs > 0) {
      el.setAttribute("data-run-duration-ms", String(Math.round(step.runDurationMs)));
      if (typeof step.ttftMs === "number" && step.ttftMs > 0) {
        el.setAttribute("data-ttft-ms", String(Math.round(step.ttftMs)));
      }
      if (typeof step.runOutputTokens === "number" && step.runOutputTokens > 0) {
        el.setAttribute(
          "data-output-tokens",
          String(Math.round(step.runOutputTokens))
        );
      }
      const ownerGroup = el.closest(".tool-group");
      if (ownerGroup) {
        if (!ownerGroup.dataset.sealed) {
          ownerGroup.dataset.sealed = "1";
        }
        updateToolGroupSummary(ownerGroup);
      }
    }
    if (typeof step.durationMs === "number" && step.durationMs >= 0) {
      el.setAttribute("data-duration-ms", String(Math.round(step.durationMs)));
    }
    if (step.kind === "tool") {
      el.dataset.toolMatchKey = toolStepMatchKey(
        step.name,
        step.argsPreview,
        // Same label the "⚙ name(args)" text line derives its key from —
        // without it url/skill/mcp tools get an empty key and never merge
        // with their text twin.
        formatToolHumanLabel(
          step.name,
          step.argsPreview,
          step.metrics,
          step.status,
          step.resultPreview || ""
        )
      );
    }
    if (step.kind === "thinking") {
      renderThinkingStep(el, String(step.text || "").trim());
      collapseTurnThinkingDuplicates();
    } else if (step.kind === "tool") {
      el.classList.remove("agent-step-thinking");
      if (step.resultPreview) {
        el.dataset.resultPreview = String(step.resultPreview);
      }
      const icon = toolStepIcon(step.name, step.status);
      el.innerHTML = `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">${icon}</span><span class="agent-step-label"></span>`;
      const labelEl = el.querySelector(".agent-step-label");
      if (labelEl) {
        const toolName = String(step.name || "");
        const isSpawn = toolName === "spawn_agent" || toolName.startsWith("subagent_");
        if (isSpawn && step.status === "error") {
          let task = "";
          try {
            const args = JSON.parse(String(step.argsPreview || "{}"));
            task = String(
              args.task || args.prompt || args.systemPrompt || ""
            ).trim();
          } catch {
            const m = String(step.argsPreview || "").match(
              /"task"\s*:\s*"((?:\\.|[^"\\])*)/
            );
            if (m) {
              task = m[1].replace(/\\"/g, '"');
            }
            if (!task) {
              const sp = String(step.argsPreview || "").match(
                /"systemPrompt"\s*:\s*"((?:\\.|[^"\\])*)/
              );
              if (sp) {
                task = sp[1].replace(/\\"/g, '"');
              }
            }
          }
          const short = task.length > 80 ? `${task.slice(0, 77)}\u2026` : task;
          const title = t("toolHumanSpawn", short);
          let err = String(step.resultPreview || el.dataset.resultPreview || "").replace(/^Субагент ошибка:\s*/i, "").replace(/^Sub-agent error:\s*/i, "").trim();
          if (err.length > 100) {
            err = `${err.slice(0, 97)}\u2026`;
          }
          labelEl.textContent = "";
          const titleSpan = document.createElement("span");
          titleSpan.className = "agent-step-title";
          titleSpan.textContent = title;
          labelEl.appendChild(titleSpan);
          const errSpan = document.createElement("span");
          errSpan.className = "agent-step-error";
          errSpan.textContent = ` \xB7 ${t("toolSpawnError", err)}`;
          labelEl.appendChild(errSpan);
        } else {
          labelEl.textContent = formatToolHumanLabel(
            step.name,
            step.argsPreview,
            step.metrics,
            step.status,
            step.resultPreview || el.dataset.resultPreview || ""
          );
        }
        const toolMs = typeof step.durationMs === "number" && step.durationMs >= 0 ? step.durationMs : Number(el.getAttribute("data-duration-ms")) || 0;
        if (toolMs > 0 && (step.status === "done" || step.status === "error")) {
          const dur = document.createElement("span");
          dur.className = "agent-step-duration";
          dur.textContent = formatRunDuration(toolMs);
          labelEl.appendChild(dur);
        }
        const agentName = String(step.agentName || "").trim();
        const agentRole = String(step.agentRole || "").trim();
        if (agentName || agentRole) {
          const badge = document.createElement("span");
          badge.className = "agent-step-agent-badge";
          badge.textContent = `${t("subagentBadge", agentName, agentRole)} \xB7 `;
          labelEl.prepend(badge);
        }
        const agentTokens = Number(step.agentUsage && step.agentUsage.outputTokens);
        if (agentTokens > 0) {
          const usage = document.createElement("span");
          usage.className = "agent-step-usage";
          usage.textContent = ` \xB7 ${t("subagentUsage", agentTokens)}`;
          labelEl.appendChild(usage);
        }
        if (step.name === "spawn_agent" && step.status === "running" && step.agentId) {
          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "agent-step-cancel-subagent";
          cancelBtn.title = t("cancelSubagent");
          cancelBtn.setAttribute("aria-label", t("cancelSubagent"));
          cancelBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">stop_circle</span>';
          cancelBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            host.postMessage({
              type: "cancelSubagent",
              chatId: import_panel_state12.panelState.activeChatId || "",
              agentId: String(step.agentId)
            });
          });
          labelEl.appendChild(cancelBtn);
        }
      }
    } else {
      el.classList.remove("agent-step-thinking");
      const icon = agentStepStatusIcon(step.status, step.kind);
      const label = step.kind === "compaction" ? step.text || "Context compacted" : step.kind === "checkpoint" ? step.text || "Workspace checkpoint" : step.kind === "retry" ? step.text || `Retry ${step.attempt || "?"}/${step.maxAttempts || "?"}` : step.text || step.kind || "";
      el.innerHTML = `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">${icon}</span><span class="agent-step-label"></span>`;
      const labelEl = el.querySelector(".agent-step-label");
      if (labelEl) {
        labelEl.textContent = label;
      }
    }
    renderGeneratedExtras(el, step);
    if (step.kind === "checkpoint") {
      el.classList.add("agent-step-checkpoint");
      el.style.cursor = "pointer";
      el.title = t("checkpointRestore");
      if (!el.querySelector(".agent-step-checkpoint-compare")) {
        const compareBtn = document.createElement("button");
        compareBtn.type = "button";
        compareBtn.className = "agent-step-checkpoint-compare";
        compareBtn.title = t("checkpointCompare");
        compareBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">difference</span>';
        compareBtn.onclick = (event) => {
          event.stopPropagation();
          host.postMessage({
            type: "compareCheckpoint",
            chatId: import_panel_state12.panelState.activeChatId || "",
            checkpointRunCount: Number(step.checkpointRunCount) || void 0
          });
        };
        el.appendChild(compareBtn);
      }
      el.onclick = () => {
        if (!window.confirm(t("checkpointRestore"))) {
          return;
        }
        host.postMessage({
          type: "restoreCheckpoint",
          chatId: import_panel_state12.panelState.activeChatId || "",
          checkpointRunCount: Number(step.checkpointRunCount) || void 0
        });
      };
    }
    updateToolGroupSummary(group);
    dropRawToolRows(group);
    keepStatusAtEnd();
    scrollToBottom();
    return el;
  }
  __name(upsertAgentStep, "upsertAgentStep");
  function positionTodoPlanAfterUser(turnScope, todoEl) {
    const users = turnScope.querySelectorAll(".msg-wrap-user");
    const user = users.length ? users[users.length - 1] : null;
    if (user) {
      const after = user.nextSibling;
      if (todoEl !== after) {
        turnScope.insertBefore(todoEl, after);
      }
    } else if (turnScope.firstChild !== todoEl) {
      turnScope.insertBefore(todoEl, turnScope.firstChild);
    }
  }
  __name(positionTodoPlanAfterUser, "positionTodoPlanAfterUser");
  function relpinAllTodoTops() {
    for (const todoEl of messagesEl.querySelectorAll(".agent-step-todo")) {
      const turnScope = todoEl.closest(".chat-turn") || messagesEl;
      positionTodoPlanAfterUser(turnScope, todoEl);
    }
    for (const suggestEl of messagesEl.querySelectorAll(".agent-step-suggest")) {
      const turnScope = suggestEl.closest(".chat-turn") || messagesEl;
      positionSuggestStepsAfterAssistant(turnScope, suggestEl);
    }
  }
  __name(relpinAllTodoTops, "relpinAllTodoTops");
  var SUGGEST_STEPS_TOOL = "suggest_next_steps";
  var SUGGEST_STEPS_STEP_ID = "suggest-next-steps";
  function suggestStepsSelector(stepId) {
    return `.agent-step[data-step-id="${String(stepId).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
  }
  __name(suggestStepsSelector, "suggestStepsSelector");
  function suggestStepsFrom(step) {
    const raw = Array.isArray(step && step.nextSteps) ? step.nextSteps : [];
    const out = [];
    for (const item of raw) {
      const label = String(item && item.label || "").trim().slice(0, 60);
      const prompt = String(item && item.prompt || "").trim().slice(0, 2e3);
      if (label && prompt) {
        out.push({ label, prompt });
      }
      if (out.length >= 3) {
        break;
      }
    }
    return out;
  }
  __name(suggestStepsFrom, "suggestStepsFrom");
  function positionSuggestStepsAfterAssistant(turnScope, el) {
    const answers = turnScope.querySelectorAll(".msg-wrap-assistant");
    const answer = answers.length ? answers[answers.length - 1] : null;
    if (answer) {
      const after = answer.nextSibling;
      if (el !== after) {
        turnScope.insertBefore(el, after);
      }
    } else if (turnScope.lastChild !== el) {
      turnScope.appendChild(el);
    }
  }
  __name(positionSuggestStepsAfterAssistant, "positionSuggestStepsAfterAssistant");
  function upsertSuggestSteps(step) {
    const turnScope = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : messagesEl;
    const existing = turnScope.querySelector(suggestStepsSelector(step.stepId)) || messagesEl.querySelector(suggestStepsSelector(step.stepId));
    const steps = suggestStepsFrom(step);
    if (!steps.length) {
      if (step.stepId === SUGGEST_STEPS_STEP_ID && existing) {
        existing.remove();
      }
      return null;
    }
    const row = existing || document.createElement("div");
    row.className = "msg agent-step agent-step-suggest";
    row.dataset.stepId = step.stepId;
    row.dataset.stepKind = "tool";
    row.textContent = "";
    const title = document.createElement("div");
    title.className = "suggest-steps-title";
    title.textContent = t("suggestStepsTitle");
    row.appendChild(title);
    const buttons = document.createElement("div");
    buttons.className = "suggest-steps-buttons";
    for (const item of steps) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "suggest-step-btn";
      btn.textContent = item.label;
      btn.title = item.prompt;
      btn.dataset.prompt = item.prompt;
      buttons.appendChild(btn);
    }
    row.appendChild(buttons);
    if (!existing) {
      turnScope.appendChild(row);
    }
    positionSuggestStepsAfterAssistant(turnScope, row);
    keepStatusAtEnd();
    scrollToBottom();
    return row;
  }
  __name(upsertSuggestSteps, "upsertSuggestSteps");
  function clearSuggestStepsRows() {
    for (const el of messagesEl.querySelectorAll(".agent-step-suggest")) {
      el.remove();
    }
  }
  __name(clearSuggestStepsRows, "clearSuggestStepsRows");
  function onSuggestStepsClick(event) {
    const target = event && event.target;
    const btn = target && typeof target.closest === "function" ? target.closest(".suggest-step-btn") : null;
    if (!btn || !messagesEl.contains(btn)) {
      return;
    }
    const prompt = String(btn.dataset.prompt || "").trim();
    if (!prompt) {
      return;
    }
    clearSuggestStepsRows();
    sendNextStepPrompt(prompt);
  }
  __name(onSuggestStepsClick, "onSuggestStepsClick");
  var GENERATED_ARTIFACT_TOOLS = ["generate_images", "render_artifact"];
  var GENERATED_STEP_IDS = ["generate-images", "render-artifact"];
  function renderGeneratedExtras(el, step) {
    if (!step || !GENERATED_ARTIFACT_TOOLS.includes(step.name)) {
      return;
    }
    const dataUrl = String(step.text || "").trim();
    const filePath = String(step.resultPreview || "").trim();
    if (step.name === "generate_images" && dataUrl.startsWith("data:image")) {
      const img = document.createElement("img");
      img.className = "generated-image";
      img.alt = String(step.argsPreview || "").slice(0, 120);
      img.src = dataUrl;
      el.appendChild(img);
    }
    if (filePath) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "generated-open-btn";
      btn.textContent = t("openGeneratedFile");
      btn.dataset.path = filePath;
      el.appendChild(btn);
    }
  }
  __name(renderGeneratedExtras, "renderGeneratedExtras");
  function onGeneratedOpenClick(event) {
    const target = event && event.target;
    const btn = target && typeof target.closest === "function" ? target.closest(".generated-open-btn") : null;
    if (!btn || !messagesEl.contains(btn)) {
      return;
    }
    const filePath = String(btn.dataset.path || "").trim();
    if (!filePath) {
      return;
    }
    host.postMessage({ type: "openFile", path: filePath });
  }
  __name(onGeneratedOpenClick, "onGeneratedOpenClick");
  function renderTodoStep(el, step) {
    const steps = Array.isArray(step.steps) ? step.steps : [];
    el.__harborTodoSteps = steps;
    const failed = String(step.status || "") === "error";
    let doneCount = 0;
    let currentTitle = "";
    for (const item of steps) {
      if (String(item.status || "") === "done") {
        doneCount += 1;
      } else if (!currentTitle && String(item.status || "") === "in_progress") {
        currentTitle = String(item.title || "");
      }
    }
    if (!currentTitle) {
      const next = steps.find(
        (item) => String(item.status || "") !== "done" && item.title
      );
      currentTitle = next ? String(next.title) : "";
    }
    const counter = steps.length ? `${doneCount}/${steps.length}` : "";
    if (!failed && steps.length && doneCount < steps.length) {
      el.dataset.todoIncomplete = "1";
    } else {
      delete el.dataset.todoIncomplete;
    }
    const planName = String(step.agentName || "").trim();
    const planRole = String(step.agentRole || "").trim();
    const isChildPlan = Boolean(
      step.agentId && String(step.agentId) !== "main" || planName || planRole
    );
    const planLabel = isChildPlan ? `${t("todoPlanTitle")} \xB7 ${t("subagentBadge", planName, planRole)}` : t("todoPlanTitle");
    const cardCollapsed = el.dataset.todoCardCollapsed === "1";
    const collapseLabel = t(cardCollapsed ? "todoPlanExpand" : "todoPlanMinimize");
    const head = document.createElement("div");
    head.className = "todo-plan-head";
    head.setAttribute("role", "button");
    head.setAttribute("aria-expanded", cardCollapsed ? "false" : "true");
    const statusIcon = failed ? "error" : steps.length && doneCount === steps.length ? "check" : "checklist";
    head.innerHTML = `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">${statusIcon}</span><span class="todo-plan-title"></span><span class="todo-plan-counter"></span><span class="todo-plan-stale"></span><button type="button" class="todo-plan-collapse-btn" title="${(0, import_markdown_prep10.escapeHtml)(collapseLabel)}" aria-label="${(0, import_markdown_prep10.escapeHtml)(collapseLabel)}"><span class="material-symbols-outlined todo-plan-chevron" aria-hidden="true">expand_less</span></button>`;
    const titleEl = head.querySelector(".todo-plan-title");
    if (titleEl) {
      titleEl.textContent = planLabel;
    }
    const counterEl = head.querySelector(".todo-plan-counter");
    if (counterEl) {
      counterEl.textContent = counter;
    }
    const staleEl = head.querySelector(".todo-plan-stale");
    if (staleEl) {
      staleEl.textContent = t("todoPlanIncomplete");
    }
    head.addEventListener("click", () => {
      const collapsed = el.dataset.todoCardCollapsed === "1";
      el.dataset.todoCardCollapsed = collapsed ? "0" : "1";
      head.setAttribute("aria-expanded", collapsed ? "true" : "false");
      const label = t(collapsed ? "todoPlanMinimize" : "todoPlanExpand");
      const btn = head.querySelector(".todo-plan-collapse-btn");
      btn?.setAttribute("title", label);
      btn?.setAttribute("aria-label", label);
    });
    const body = document.createElement("div");
    body.className = "todo-plan-body";
    const bodyInner = document.createElement("div");
    bodyInner.className = "todo-plan-body-inner";
    const list = document.createElement("div");
    list.className = "todo-plan-list";
    steps.forEach((item) => {
      const status = failed ? "pending" : String(item.status || "pending");
      const icon = failed ? "schedule" : status === "done" ? "check" : status === "in_progress" ? "progress_activity" : "schedule";
      const row = document.createElement("div");
      row.className = "todo-plan-item";
      row.dataset.todoStatus = status;
      row.title = t(
        status === "done" ? "todoPlanStepDone" : status === "in_progress" ? "todoPlanStepInProgress" : "todoPlanStepPending"
      );
      row.innerHTML = `<span class="material-symbols-outlined todo-plan-item-icon" aria-hidden="true">${icon}</span><span class="todo-plan-item-title"></span>`;
      const rowTitle = row.querySelector(".todo-plan-item-title");
      if (rowTitle) {
        rowTitle.textContent = String(item.title || "");
        const owner = String(item.owner || "").trim();
        if (owner && owner !== "main" && owner !== String(step.agentId || "")) {
          const ownerEl = document.createElement("span");
          ownerEl.className = "todo-plan-item-owner";
          ownerEl.textContent = ` \xB7 ${owner}`;
          rowTitle.appendChild(ownerEl);
        }
      }
      list.appendChild(row);
    });
    bodyInner.appendChild(list);
    if (failed && step.resultPreview) {
      const err = document.createElement("div");
      err.className = "todo-plan-error";
      err.textContent = String(step.resultPreview);
      bodyInner.appendChild(err);
    }
    body.appendChild(bodyInner);
    el.innerHTML = "";
    el.appendChild(head);
    el.appendChild(body);
  }
  __name(renderTodoStep, "renderTodoStep");
  function renderThinkingStep(el, incoming) {
    if (!el) {
      return;
    }
    const prev = String(el.dataset.raw || "").trim();
    let full = isThinkingPlaceholder(incoming) && prev && !isThinkingPlaceholder(prev) ? prev : incoming;
    if (!isThinkingPlaceholder(incoming) && !isThinkingPlaceholder(prev) && incoming.length < prev.length && prev.startsWith(incoming)) {
      full = prev;
    } else if (!isThinkingPlaceholder(incoming) && !isThinkingPlaceholder(prev) && prev.length < incoming.length && incoming.startsWith(prev)) {
      full = incoming;
    } else if (!isThinkingPlaceholder(incoming) && !isThinkingPlaceholder(prev) && incoming === prev) {
      full = prev;
    }
    el.dataset.stepKind = "thinking";
    el.dataset.raw = full;
    el.classList.add("agent-step-thinking");
    const userOpened = el.dataset.thinkingOpen === "1";
    el.innerHTML = `<div class="agent-step-head"><span class="material-symbols-outlined agent-step-icon" aria-hidden="true">psychology</span><span class="agent-step-label">${(0, import_markdown_prep10.escapeHtml)(t("thinkingLabel"))}</span><button type="button" class="agent-step-thinking-toggle" hidden><span class="agent-step-thinking-toggle-label"></span><span class="material-symbols-outlined agent-step-thinking-chevron" aria-hidden="true">expand_more</span></button></div><div class="agent-step-thinking-text"></div>`;
    const textEl = el.querySelector(".agent-step-thinking-text");
    if (textEl) {
      textEl.textContent = isThinkingPlaceholder(full) ? "" : full;
    }
    if (userOpened) {
      el.dataset.thinkingOpen = "1";
    }
    updateThinkingCollapse(el, full);
  }
  __name(renderThinkingStep, "renderThinkingStep");
  function updateThinkingCollapse(el, text) {
    const toggle = el.querySelector(".agent-step-thinking-toggle");
    const toggleLabel = el.querySelector(
      ".agent-step-thinking-toggle-label"
    );
    if (!toggle || !toggleLabel) {
      return;
    }
    const raw = String(text || "").trim();
    const isPlaceholder = !raw || isThinkingPlaceholder(raw);
    if (isPlaceholder) {
      el.classList.add("is-thinking-collapsed");
      toggle.hidden = true;
      return;
    }
    const open = el.dataset.thinkingOpen === "1";
    el.classList.toggle("is-thinking-collapsed", !open);
    toggle.hidden = false;
    toggleLabel.textContent = open ? t("hideThinking") : t("showThinking");
    toggle.title = toggleLabel.textContent;
    toggle.setAttribute("aria-expanded", String(open));
  }
  __name(updateThinkingCollapse, "updateThinkingCollapse");
  function collapseLongThinkingSteps(scope) {
    const root = scope || messagesEl;
    for (const el of root.querySelectorAll(
      ".agent-step[data-step-kind='thinking']"
    )) {
      if (el.dataset.thinkingOpen === "1") {
        continue;
      }
      const raw = String(el.dataset.raw || "").trim();
      if (raw && !isThinkingPlaceholder(raw)) {
        el.classList.add("is-thinking-collapsed");
        updateThinkingCollapse(el, raw);
      }
    }
  }
  __name(collapseLongThinkingSteps, "collapseLongThinkingSteps");
  function findMatchingToolStep(body, key) {
    if (!body || !key || key.endsWith("::")) {
      return null;
    }
    for (const el of body.querySelectorAll(
      ".agent-step[data-step-kind='tool']"
    )) {
      if (el.dataset.toolMatchKey === key) {
        return el;
      }
    }
    return null;
  }
  __name(findMatchingToolStep, "findMatchingToolStep");
  function dropRawToolRows(group) {
    const body = group?.querySelector(".tool-group-body");
    if (!body) {
      return;
    }
    for (const el of [...body.querySelectorAll(".msg.tool:not(.agent-step)")]) {
      el.remove();
    }
  }
  __name(dropRawToolRows, "dropRawToolRows");
  function appendToolToGroup(text, index, step) {
    if (step && step.stepId) {
      const el2 = upsertAgentStep(step);
      if (el2 && typeof index === "number") {
        el2.dataset.index = String(index);
      }
      dropRawToolRows(el2?.closest(".tool-group"));
      return el2;
    }
    if (parseToolName(text) === SUGGEST_STEPS_TOOL || GENERATED_ARTIFACT_TOOLS.includes(parseToolName(text))) {
      return null;
    }
    const toolName = parseToolName(text);
    const argsPreview = argsPreviewFromToolText(text);
    const key = toolStepMatchKey(toolName, argsPreview, formatToolLine(text));
    const group = ensureActiveToolGroup();
    const body = group.querySelector(".tool-group-body");
    const existing = findMatchingToolStep(body, key);
    if (existing) {
      if (typeof index === "number") {
        existing.dataset.index = String(index);
      }
      dropRawToolRows(group);
      return existing;
    }
    const el = upsertAgentStep({
      stepId: `tool-text-${index ?? Date.now()}`,
      kind: "tool",
      name: toolName,
      argsPreview,
      status: "done"
    });
    if (el && typeof index === "number") {
      el.dataset.index = String(index);
    }
    dropRawToolRows(group);
    return el;
  }
  __name(appendToolToGroup, "appendToolToGroup");
  var todoDockEl = null;
  var todoDockOpen = false;
  var todoDockedCard = null;
  var todoDockSyncQueued = false;
  function ensureTodoDock() {
    if (todoDockEl) {
      return todoDockEl;
    }
    if (!composerEl || !composerEl.parentNode) {
      return null;
    }
    todoDockEl = document.createElement("div");
    todoDockEl.id = "todoDock";
    todoDockEl.className = "todo-dock";
    todoDockEl.hidden = true;
    composerEl.parentNode.insertBefore(todoDockEl, composerEl);
    todoDockEl.addEventListener("click", (event) => {
      if (!event.target.closest(".todo-dock-head")) {
        return;
      }
      todoDockOpen = !todoDockOpen;
      syncTodoDock();
    });
    return todoDockEl;
  }
  __name(ensureTodoDock, "ensureTodoDock");
  function findDockableTodoCard() {
    const turns = messagesEl.querySelectorAll(".chat-turn");
    const lastTurn = turns.length ? turns[turns.length - 1] : null;
    const scope = lastTurn || messagesEl;
    const cards = scope.querySelectorAll(
      '.agent-step-todo[data-status="running"]:not([data-subagent-card="1"])'
    );
    const card = cards.length ? cards[cards.length - 1] : null;
    if (!card || card.dataset.cancelled === "1") {
      return null;
    }
    const steps = Array.isArray(card.__harborTodoSteps) ? card.__harborTodoSteps : [];
    return steps.length ? { card, steps } : null;
  }
  __name(findDockableTodoCard, "findDockableTodoCard");
  function advanceTodoPlanFromNarration(text) {
    const n = (0, import_narration_steps.narrationTodoStepNumber)(text);
    if (!n) {
      return;
    }
    const found = findDockableTodoCard();
    if (!found || n > found.steps.length) {
      return;
    }
    const { card, steps } = found;
    const firstOpen = steps.findIndex(
      (item) => String(item.status || "") !== "done"
    );
    const target = n - 1;
    if (firstOpen < 0 || target < firstOpen) {
      return;
    }
    if (target === firstOpen && String(steps[target].status || "") === "in_progress") {
      return;
    }
    const next = steps.map((item, index) => {
      if (index < target) {
        return { ...item, status: "done" };
      }
      if (index === target) {
        return { ...item, status: "in_progress" };
      }
      return String(item.status || "") === "in_progress" ? { ...item, status: "pending" } : item;
    });
    renderTodoStep(card, {
      stepId: card.getAttribute("data-step-id") || "",
      kind: "todo",
      name: "update_todo",
      status: card.dataset.status || "running",
      steps: next
    });
    card.__harborEditIds = /* @__PURE__ */ new Set();
    queueTodoDockSync();
  }
  __name(advanceTodoPlanFromNarration, "advanceTodoPlanFromNarration");
  var TODO_STALE_EDITS = 3;
  function noteEditForTodoPlan(step) {
    const name = canonicalToolName(step.name);
    if (name !== "editor" && name !== "apply_patch" || step.status === "error") {
      return;
    }
    const found = findDockableTodoCard();
    if (!found || !found.card.__harborEditIds) {
      return;
    }
    const ids = found.card.__harborEditIds;
    const before = ids.size;
    ids.add(String(step.stepId));
    if (ids.size !== before) {
      queueTodoDockSync();
    }
  }
  __name(noteEditForTodoPlan, "noteEditForTodoPlan");
  function hideTodoDock() {
    if (todoDockedCard) {
      todoDockedCard.classList.remove("is-docked");
      todoDockedCard = null;
    }
    if (todoDockEl) {
      todoDockEl.hidden = true;
      todoDockEl.innerHTML = "";
      todoDockEl.__harborDockSig = "";
      todoDockEl.__harborDockCurrent = "";
    }
  }
  __name(hideTodoDock, "hideTodoDock");
  function syncTodoDock() {
    const dock = ensureTodoDock();
    if (!dock) {
      return;
    }
    const found = findDockableTodoCard();
    if (!found) {
      hideTodoDock();
      return;
    }
    const { card, steps } = found;
    if (todoDockedCard && todoDockedCard !== card) {
      todoDockedCard.classList.remove("is-docked");
    }
    todoDockedCard = card;
    card.classList.add("is-docked");
    let doneCount = 0;
    let current = null;
    for (const item of steps) {
      const status = String(item.status || "");
      if (status === "done") {
        doneCount += 1;
      } else if (!current && status === "in_progress") {
        current = item;
      }
    }
    if (!current) {
      current = steps.find((item) => String(item.status || "") !== "done") || null;
    }
    const list = document.createElement("div");
    list.className = "todo-dock-list";
    list.hidden = !todoDockOpen;
    for (const item of steps) {
      const status = String(item.status || "pending");
      const row2 = document.createElement("div");
      row2.className = "todo-plan-item";
      row2.dataset.todoStatus = status;
      const icon = status === "done" ? "check" : status === "in_progress" ? "progress_activity" : "schedule";
      row2.innerHTML = `<span class="material-symbols-outlined todo-plan-item-icon" aria-hidden="true">${icon}</span><span class="todo-plan-item-title"></span>`;
      row2.querySelector(".todo-plan-item-title").textContent = String(
        item.title || ""
      );
      list.appendChild(row2);
    }
    const currentTitle = current ? String(current.title || "") : "";
    const head = document.createElement("button");
    head.type = "button";
    head.className = "todo-dock-head";
    head.setAttribute("aria-expanded", todoDockOpen ? "true" : "false");
    head.title = currentTitle ? `${t("todoPlanTitle")}: ${currentTitle}` : t("todoPlanTitle");
    head.innerHTML = `<span class="material-symbols-outlined todo-dock-icon" aria-hidden="true">checklist</span><span class="todo-plan-counter"></span><span class="material-symbols-outlined todo-plan-chevron" aria-hidden="true">${todoDockOpen ? "expand_more" : "expand_less"}</span>`;
    head.querySelector(".todo-plan-counter").textContent = `${doneCount}/${steps.length}`;
    const panel = document.createElement("div");
    panel.className = "todo-dock-panel";
    panel.hidden = !todoDockOpen;
    const panelTitle = document.createElement("div");
    panelTitle.className = "todo-dock-panel-title";
    panelTitle.innerHTML = `<span class="todo-plan-title"></span><span class="todo-plan-counter"></span>`;
    panelTitle.querySelector(".todo-plan-title").textContent = t("todoPlanTitle");
    panelTitle.querySelector(".todo-plan-counter").textContent = `${doneCount}/${steps.length}`;
    list.hidden = false;
    panel.appendChild(panelTitle);
    panel.appendChild(list);
    const row = document.createElement("div");
    row.className = "todo-dock-row";
    row.appendChild(head);
    if (currentTitle) {
      const currentEl = document.createElement("span");
      currentEl.className = "todo-dock-current";
      currentEl.title = currentTitle;
      currentEl.innerHTML = `<span class="material-symbols-outlined todo-dock-current-icon" aria-hidden="true">progress_activity</span><span class="todo-dock-current-text"></span>`;
      currentEl.querySelector(".todo-dock-current-text").textContent = currentTitle;
      row.appendChild(currentEl);
    }
    const staleEdits = card.__harborEditIds ? card.__harborEditIds.size : 0;
    if (staleEdits >= TODO_STALE_EDITS && doneCount < steps.length) {
      const staleEl = document.createElement("span");
      staleEl.className = "todo-dock-stale";
      staleEl.title = t("todoPlanStale", staleEdits);
      staleEl.innerHTML = `<span class="material-symbols-outlined todo-dock-stale-icon" aria-hidden="true">update</span><span class="todo-dock-stale-text"></span>`;
      staleEl.querySelector(".todo-dock-stale-text").textContent = t(
        "todoPlanStale",
        staleEdits
      );
      row.appendChild(staleEl);
    }
    const signature = JSON.stringify([
      todoDockOpen,
      UI_LANG,
      staleEdits >= TODO_STALE_EDITS && doneCount < steps.length ? staleEdits : 0,
      steps.map((item) => [String(item.title || ""), String(item.status || "")])
    ]);
    if (dock.__harborDockSig === signature && !dock.hidden) {
      return;
    }
    const prevList = dock.querySelector(".todo-dock-list");
    const prevScroll = prevList ? prevList.scrollTop : 0;
    const prevCurrent = dock.__harborDockCurrent || "";
    dock.__harborDockSig = signature;
    dock.__harborDockCurrent = currentTitle;
    dock.innerHTML = "";
    dock.appendChild(panel);
    dock.appendChild(row);
    dock.classList.toggle("is-open", todoDockOpen);
    dock.hidden = false;
    list.scrollTop = prevScroll;
    if (todoDockOpen && currentTitle && currentTitle !== prevCurrent) {
      const rows = list.querySelectorAll(".todo-plan-item");
      const index = current ? steps.indexOf(current) : -1;
      const rowEl = index >= 0 ? rows[index] : null;
      if (rowEl) {
        const top = rowEl.offsetTop - list.offsetTop;
        const bottom = top + rowEl.offsetHeight;
        if (top < list.scrollTop) {
          list.scrollTop = top;
        } else if (bottom > list.scrollTop + list.clientHeight) {
          list.scrollTop = bottom - list.clientHeight;
        }
      }
    }
  }
  __name(syncTodoDock, "syncTodoDock");
  function queueTodoDockSync() {
    if (todoDockSyncQueued) {
      return;
    }
    todoDockSyncQueued = true;
    requestAnimationFrame(() => {
      todoDockSyncQueued = false;
      syncTodoDock();
    });
  }
  __name(queueTodoDockSync, "queueTodoDockSync");
  function init09TimelineTools() {
    if (typeof MutationObserver !== "undefined" && messagesEl) {
      new MutationObserver(queueTodoDockSync).observe(messagesEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-status", "data-cancelled"]
      });
    }
    if (messagesEl) {
      messagesEl.addEventListener("click", onSuggestStepsClick);
      messagesEl.addEventListener("click", onGeneratedOpenClick);
    }
  }
  __name(init09TimelineTools, "init09TimelineTools");

  // media/src/panel/17-message-render.js
  var import_panel_state13 = __toESM(require_panel_state());
  var import_markdown_prep11 = __toESM(require_markdown_prep());
  var restoringChatScroll = false;
  var copyToastEl = null;
  var copyToastTimer = null;
  function ensureCopyToast() {
    if (copyToastEl) {
      return copyToastEl;
    }
    copyToastEl = document.createElement("div");
    copyToastEl.className = "copy-toast";
    copyToastEl.hidden = true;
    document.body.appendChild(copyToastEl);
    return copyToastEl;
  }
  __name(ensureCopyToast, "ensureCopyToast");
  function showCopyToast(text) {
    const toast = ensureCopyToast();
    toast.textContent = text || t("copied");
    toast.hidden = false;
    if (copyToastTimer) {
      clearTimeout(copyToastTimer);
    }
    copyToastTimer = setTimeout(() => {
      copyToastTimer = null;
      toast.hidden = true;
    }, 1200);
  }
  __name(showCopyToast, "showCopyToast");
  function setMessageContent(el, role, text) {
    let raw = text || "";
    if (role === "assistant" || role === "error") {
      raw = maybeStripTodoPlanText(el, raw);
    }
    el.dataset.raw = raw;
    let body = el.querySelector(".msg-body");
    if (!body) {
      body = document.createElement("div");
      body.className = "msg-body";
      el.insertBefore(body, el.firstChild);
    }
    if (role === "user" && looksLikePlanImplementDisplay(raw)) {
      el.classList.add("is-plan-implement");
      const planText = stripPlanImplementWrapper(raw);
      body.innerHTML = `<span class="plan-implement-chip"><span class="material-symbols-outlined" aria-hidden="true">construction</span><span>${(0, import_markdown_prep11.escapeHtml)(t("proposedPlanImplementBubble"))}</span></span>` + (planText ? `<div class="plan-implement-plan msg-text">${renderInlineMarkdown(planText)}</div>` : "");
      return;
    }
    if (role === "user") {
      const extracted = extractUserFileChips(raw);
      const md = extracted.text ? renderInlineMarkdown(extracted.text, { userChrome: true }) : "";
      const chipsHtml = extracted.chips.length ? `<div class="msg-attachments">${extracted.chips.join("")}</div>` : "";
      if (extracted.chips.length) {
        el.classList.add("has-attach");
      }
      body.innerHTML = chipsHtml + (md ? `<div class="msg-text">${md}</div>` : "");
      return;
    }
    if (role === "assistant" || role === "error") {
      body.innerHTML = renderInlineMarkdown(raw);
      return;
    }
    if (role === "tool") {
      const formatted = formatToolLine(raw);
      if (/https?:\/\//i.test(formatted) || /`[^`]+`/.test(formatted)) {
        body.innerHTML = `<div class="tool-output">${linkifyPlainText(
          formatted,
          false
        ).replace(/\n/g, "<br />")}</div>`;
      } else {
        body.textContent = formatted;
      }
      return;
    }
    body.textContent = raw;
  }
  __name(setMessageContent, "setMessageContent");
  function appendMessage(role, text, index, regenAssistantIndex, attachments, shouldScroll = true, reasoning, step, detail) {
    if (role === "review") {
      sealToolGroups();
      try {
        appendReview(parseReviewData(text));
      } catch {
      }
      return null;
    }
    if (role === "tool") {
      return appendToolToGroup(text, index, step);
    }
    sealToolGroups();
    if (role === "assistant" && String(reasoning || "").trim()) {
      const turn = currentChatTurnEl && messagesEl.contains(currentChatTurnEl) ? currentChatTurnEl : null;
      const alreadyHasThinking = Boolean(
        turn?.querySelector(".agent-step[data-step-kind='thinking']")
      );
      if (!alreadyHasThinking) {
        upsertReasoning(String(reasoning).trim());
        sealToolGroups();
      }
    }
    const el = document.createElement("div");
    el.className = `msg ${role}`;
    if (typeof index === "number") {
      el.dataset.index = String(index);
    }
    if (role === "user") {
      const cachedMode = typeof index === "number" ? String(import_panel_state13.panelState.uiMessagesCache[index]?.mode || "").trim() : "";
      if (cachedMode) {
        applyModeAccentToElement(el, cachedMode);
      }
    }
    const body = document.createElement("div");
    body.className = "msg-body";
    el.appendChild(body);
    setMessageContent(el, role, text);
    if (role === "user") {
      const isEditing = index === import_panel_state13.panelState.editingUserIndex;
      const msgAttachments = isEditing ? import_panel_state13.panelState.editingAttachments : Array.isArray(attachments) ? attachments : [];
      if (isEditing) {
        el.classList.add("is-editing");
        const editModeId = normalizeAgentModeUi(import_panel_state13.panelState.editingModeId || import_panel_state13.panelState.agentMode);
        const editModeLabel = modeDisplayName(editModeId);
        const editModelFull = modelDisplayName(
          import_panel_state13.panelState.editingModelId || selectedModelId
        );
        const editModelLabel = shortModelChip(editModelFull);
        const editReasonSupported = modelSupportsReasoning(
          import_panel_state13.panelState.editingModelId || selectedModelId
        );
        const editReasonLabel = editReasonSupported ? reasonLevelLabel(
          clampReasonLevel(
            import_panel_state13.panelState.editingReasoningEffort,
            import_panel_state13.panelState.editingModelId || selectedModelId
          ) || defaultReasonForModel(import_panel_state13.panelState.editingModelId || selectedModelId)
        ) : "";
        body.innerHTML = `<div class="msg-edit-composer">` + (msgAttachments.length ? renderMessageAttachments(msgAttachments) : "") + `<textarea class="msg-edit-input" data-index="${index}" rows="3" aria-label="${t("editMessage")}"></textarea><div class="msg-edit-footer"><div class="msg-edit-footer-left"><div class="composer-plus msg-edit-plus"><button type="button" class="icon-btn msg-edit-plus-btn" aria-haspopup="menu" aria-expanded="false" title="${t("add")}" aria-label="${t("add")}"><span class="material-symbols-outlined" aria-hidden="true">add</span></button><div class="composer-plus-menu msg-edit-plus-menu" role="menu" hidden><button type="button" class="composer-plus-item" data-action="file" role="menuitem"><span class="material-symbols-outlined" aria-hidden="true">attach_file</span><span>${(0, import_markdown_prep11.escapeHtml)(t("file"))}</span></button></div></div><div class="model-picker mode-picker msg-edit-mode-picker" data-mode="${(0, import_markdown_prep11.escapeHtml)(
          editModeId
        )}"><button type="button" class="model-trigger msg-edit-mode-trigger" aria-haspopup="listbox" aria-expanded="false" title="${t("mode")}"><span class="model-label msg-edit-mode-label">${(0, import_markdown_prep11.escapeHtml)(
          editModeLabel
        )}</span><span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span></button><div class="model-menu msg-edit-mode-menu" role="listbox" hidden></div></div></div><div class="msg-edit-footer-right"><div class="model-picker msg-edit-model-picker" id="msgEditModelPicker"><button type="button" class="model-trigger msg-edit-model-trigger" aria-haspopup="listbox" aria-expanded="false" title="${(0, import_markdown_prep11.escapeHtml)(
          editModelFull
        )}"><span class="model-label msg-edit-model-label">${(0, import_markdown_prep11.escapeHtml)(
          editModelLabel
        )}</span><span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span></button><div class="model-menu msg-edit-model-menu" role="listbox" hidden></div></div>` + (editReasonSupported ? `<div class="model-picker reason-picker msg-edit-reason-picker"><button type="button" class="model-trigger msg-edit-reason-trigger" aria-haspopup="listbox" aria-expanded="false" title="${(0, import_markdown_prep11.escapeHtml)(
          t("intelligence")
        )}"><span class="material-symbols-outlined reason-icon" aria-hidden="true">neurology</span><span class="model-label msg-edit-reason-label">${(0, import_markdown_prep11.escapeHtml)(
          editReasonLabel
        )}</span><span class="material-symbols-outlined model-chevron" aria-hidden="true">expand_more</span></button><div class="model-menu msg-edit-reason-menu" role="listbox" hidden></div></div>` : "") + `<button type="button" class="primary msg-edit-save" data-index="${index}" title="${t("saveAndResend")}" aria-label="${t("saveAndResend")}"><span class="material-symbols-outlined icon-send" aria-hidden="true">arrow_upward</span></button></div></div></div>`;
        const editModePicker = body.querySelector(".msg-edit-mode-picker");
        if (editModePicker) {
          applyModeAccentToElement(editModePicker, editModeId);
        }
        const editComposer = body.querySelector(".msg-edit-composer");
        if (editComposer) {
          applyModeAccentToElement(editComposer, editModeId);
        }
        const input = (
          /** @type {HTMLTextAreaElement | HTMLInputElement | null} */
          body.querySelector(".msg-edit-input")
        );
        if (input) {
          input.value = import_panel_state13.panelState.editingUserText;
        }
        if (msgAttachments.length) {
          refreshEditingAttachmentsPreview();
        }
        const saveBtn = body.querySelector(".msg-edit-save");
        if (saveBtn) {
          saveBtn.addEventListener("pointerdown", (event) => {
            trySubmitEditedUserMessageFromPointer(event);
          });
        }
      } else if (msgAttachments.length) {
        const attachHtml = renderMessageAttachments(msgAttachments);
        if (attachHtml) {
          el.classList.add("has-attach");
          const existing = body.querySelector(".msg-attachments");
          if (existing) {
            const tmp = document.createElement("div");
            tmp.innerHTML = attachHtml;
            const incoming = tmp.querySelector(".msg-attachments");
            if (incoming) {
              existing.insertAdjacentHTML("afterbegin", incoming.innerHTML);
            }
          } else {
            const textHtml = body.innerHTML;
            body.innerHTML = attachHtml + (String(text || "").trim() ? `<div class="msg-text">${textHtml}</div>` : "");
          }
        }
      }
      if (!isEditing) {
        maybeCollapseLongUserMessage(el, text);
      }
      const wrap = document.createElement("div");
      wrap.className = "msg-wrap msg-wrap-user";
      wrap.appendChild(el);
      const turnEl = startChatTurn();
      turnEl.appendChild(wrap);
      maybeInsertTimeSeparator(turnEl, index, shouldScroll);
      keepStatusAtEnd();
      if (shouldScroll) {
        scrollToBottom();
      }
      return el;
    }
    if (role === "assistant" && typeof index === "number") {
      const wrap = document.createElement("div");
      wrap.className = "msg-wrap msg-wrap-assistant";
      const actions = document.createElement("div");
      actions.className = "msg-actions";
      const showRegen = regenAssistantIndex >= 0 && index === regenAssistantIndex && canRegenerate;
      actions.innerHTML = assistantActionsHtml(index, showRegen);
      wrap.appendChild(el);
      wrap.appendChild(actions);
      ensureChatTurn().appendChild(wrap);
      paintAssistantMeta(index);
      keepStatusAtEnd();
      if (shouldScroll) {
        scrollToBottom();
      }
      return el;
    }
    ensureChatTurn().appendChild(el);
    keepStatusAtEnd();
    if (shouldScroll) {
      scrollToBottom();
    }
    return el;
  }
  __name(appendMessage, "appendMessage");
  function renderChatWelcome() {
    if (!messagesEl) {
      return;
    }
    messagesEl.querySelector(".chat-welcome")?.remove();
    const root = document.createElement("div");
    root.className = "chat-welcome";
    const title = document.createElement("div");
    title.className = "chat-welcome-title";
    title.textContent = t("welcomeTitle");
    root.appendChild(title);
    const suggestions = [
      ["travel_explore", "welcomeSuggestExplain"],
      ["bug_report", "welcomeSuggestFix"],
      ["science", "welcomeSuggestTests"],
      ["checklist", "welcomeSuggestPlan"]
    ];
    const list = document.createElement("div");
    list.className = "chat-welcome-suggestions";
    for (const [icon, key] of suggestions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-welcome-suggestion";
      btn.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">${icon}</span><span class="chat-welcome-suggestion-text"></span>`;
      const text = t(key);
      btn.querySelector(".chat-welcome-suggestion-text").textContent = text;
      btn.addEventListener("click", () => {
        if (!promptEl) {
          return;
        }
        promptEl.value = text;
        promptEl.dispatchEvent(new Event("input", { bubbles: true }));
        promptEl.focus();
        const end = promptEl.value.length;
        try {
          promptEl.setSelectionRange(end, end);
        } catch {
        }
      });
      list.appendChild(btn);
    }
    root.appendChild(list);
    const hints = document.createElement("div");
    hints.className = "chat-welcome-hints";
    const isMac = /Mac|iPhone|iPad/i.test(
      navigator.platform || navigator.userAgent || ""
    );
    const hintItems = [
      ["@", t("welcomeHintMention")],
      ["/", t("welcomeHintSlash")]
    ];
    const jetbrains = typeof harborHostAvailable === "function" && harborHostAvailable();
    if (!jetbrains) {
      hintItems.push([isMac ? "\u2318\u21E7L" : "Ctrl+Shift+L", t("welcomeHintSelection")]);
    }
    for (const [key, label] of hintItems) {
      const item = document.createElement("span");
      item.className = "chat-welcome-hint";
      const kbd = document.createElement("kbd");
      kbd.textContent = key;
      item.appendChild(kbd);
      item.appendChild(document.createTextNode(` ${label}`));
      hints.appendChild(item);
    }
    root.appendChild(hints);
    const recent = (Array.isArray(agentsData) ? agentsData : []).filter((a) => a && !a.empty && a.id && a.id !== activeAgentId).slice(0, 3);
    if (recent.length) {
      const recentTitle = document.createElement("div");
      recentTitle.className = "chat-welcome-section";
      recentTitle.textContent = t("welcomeRecent");
      root.appendChild(recentTitle);
      const recentList = document.createElement("div");
      recentList.className = "chat-welcome-recent";
      for (const a of recent) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chat-welcome-agent";
        btn.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">history</span><span class="chat-welcome-agent-name"></span><span class="chat-welcome-agent-time"></span>`;
        btn.querySelector(".chat-welcome-agent-name").textContent = a.name || t("agent");
        btn.querySelector(".chat-welcome-agent-time").textContent = a.time || "";
        btn.addEventListener("click", () => {
          host.postMessage({ type: "openAgent", agentId: a.id });
        });
        recentList.appendChild(btn);
      }
      root.appendChild(recentList);
    }
    messagesEl.appendChild(root);
  }
  __name(renderChatWelcome, "renderChatWelcome");
  function renderMessages(list, scrollMode = "bottom", restoredScrollTop) {
    restoringChatScroll = true;
    import_panel_state13.panelState.streamingEl = null;
    import_panel_state13.panelState.streamingRenderScheduled = false;
    messagesEl.innerHTML = "";
    resetChatTurns();
    import_panel_state13.panelState.uiMessagesCache = Array.isArray(list) ? list : [];
    if (!Array.isArray(list)) {
      restoringChatScroll = false;
      return;
    }
    if (!list.length) {
      renderChatWelcome();
    }
    let regenAssistantIndex = -1;
    if (canRegenerate) {
      for (let i = list.length - 1; i >= 0; i--) {
        const item = list[i];
        if (item?.role === "assistant" && String(item?.text || "").trim()) {
          regenAssistantIndex = i;
          break;
        }
      }
    }
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      appendMessage(
        item.role,
        item.text,
        i,
        regenAssistantIndex,
        item.attachments,
        false,
        item.reasoning,
        item.step,
        item.detail
      );
      const msgRunMs = typeof item.runDurationMs === "number" && item.runDurationMs > 0 ? item.runDurationMs : 0;
      const stepRunMs = item.step && typeof item.step.runDurationMs === "number" && item.step.runDurationMs > 0 ? item.step.runDurationMs : 0;
      const runMs = msgRunMs > 0 ? msgRunMs : stepRunMs;
      if (runMs > 0) {
        const ttft = (typeof item.ttftMs === "number" && item.ttftMs > 0 ? item.ttftMs : 0) || (item.step && typeof item.step.ttftMs === "number" && item.step.ttftMs > 0 ? item.step.ttftMs : 0);
        const runTokens = (typeof item.runOutputTokens === "number" && item.runOutputTokens > 0 ? item.runOutputTokens : 0) || (item.step && typeof item.step.runOutputTokens === "number" && item.step.runOutputTokens > 0 ? item.step.runOutputTokens : 0);
        applyRunDurationToTimeline(
          runMs,
          ttft || void 0,
          runTokens || void 0
        );
      }
    }
    restoreAgentStatus();
    syncComposerScmFromCache();
    syncComposerPlanFromCache({ openEditor: false });
    focusEditingInput();
    requestAnimationFrame(() => {
      if (scrollMode === "restore") {
        restoreChatScroll(restoredScrollTop);
      } else {
        scrollToBottom({ force: true });
      }
      restoringChatScroll = false;
    });
    if (chatSearchOpen && chatSearchInput) {
      applyInChatSearchHighlights(chatSearchInput.value);
    }
  }
  __name(renderMessages, "renderMessages");

  // media/src/panel/07-composer-dom.js
  var import_panel_state14 = __toESM(require_panel_state());
  var import_markdown_prep12 = __toESM(require_markdown_prep());
  var mentionOpen = false;
  var mentionItems = [];
  var mentionActiveIndex = 0;
  var mentionRequestId = 0;
  var mentionQuery = "";
  var mentionStart = -1;
  var mentionTarget = null;
  var mentionSearchTimer = null;
  var slashOpen = false;
  var slashItems = [];
  var slashActiveIndex = 0;
  var slashQuery = "";
  var slashStart = -1;
  function attachmentLooksLikeImage(att) {
    const mime = String(att?.mime || "").toLowerCase();
    if (mime.startsWith("image/") && mime !== "image/svg+xml") {
      return true;
    }
    if (att?.kind === "image") {
      return true;
    }
    return /\.(png|jpe?g|gif|webp|bmp)$/i.test(
      String(att?.name || att?.path || "")
    );
  }
  __name(attachmentLooksLikeImage, "attachmentLooksLikeImage");
  function attachmentPreviewSrc(att) {
    if (att?.previewDataUrl) {
      return String(att.previewDataUrl);
    }
    if (att?.dataBase64) {
      return `data:${att.mime || "image/png"};base64,${att.dataBase64}`;
    }
    return "";
  }
  __name(attachmentPreviewSrc, "attachmentPreviewSrc");
  function renderFileTypeChip(att, extraClass, extraHtml) {
    const full = String(att.path || att.name || "file");
    const label = displayAttachmentName(att);
    const fileType = selectionFileType({ path: full });
    return `<div class="msg-file-chip ${extraClass || ""}" data-id="${(0, import_markdown_prep12.escapeHtml)(
      att.id || ""
    )}" title="${(0, import_markdown_prep12.escapeHtml)(full)}"><span class="selection-file-icon selection-file-icon-${fileType.className}" aria-hidden="true">${(0, import_markdown_prep12.escapeHtml)(
      fileType.label
    )}</span><span class="msg-file-chip-name">${(0, import_markdown_prep12.escapeHtml)(label)}</span>` + (extraHtml || "") + `</div>`;
  }
  __name(renderFileTypeChip, "renderFileTypeChip");
  function renderAttachPreview() {
    if (!attachPreviewEl) {
      return;
    }
    const mentionHtml = pendingMentions.map(renderComposerMentionChip).join("");
    if (!import_panel_state14.panelState.pendingAttachments.length && !mentionHtml) {
      attachPreviewEl.hidden = true;
      attachPreviewEl.innerHTML = "";
      updateSendButton();
      forceHarborUiRepaint();
      return;
    }
    attachPreviewEl.hidden = false;
    attachPreviewEl.innerHTML = mentionHtml + import_panel_state14.panelState.pendingAttachments.map((att) => {
      const full = String(att.path || att.name || "file");
      const title = (0, import_markdown_prep12.escapeHtml)(full);
      const src = attachmentPreviewSrc(att);
      const remove = `<button type="button" class="attach-chip-remove" data-id="${(0, import_markdown_prep12.escapeHtml)(
        att.id
      )}" title="${t("remove")}" aria-label="${t("remove")}"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>`;
      if (attachmentLooksLikeImage(att) && src) {
        return `<div class="attach-chip attach-chip-image" data-id="${(0, import_markdown_prep12.escapeHtml)(att.id)}" title="${title}"><img class="attach-thumb" src="${src}" alt="" decoding="sync" /><span class="msg-attach-image-badge" aria-hidden="true"><span class="material-symbols-outlined">image</span></span>` + remove + `</div>`;
      }
      return renderFileTypeChip(att, "attach-chip", remove);
    }).join("");
    attachPreviewEl.querySelectorAll("img.attach-thumb").forEach((img) => {
      if (img.complete) {
        return;
      }
      img.addEventListener(
        "load",
        () => {
          forceHarborUiRepaint();
        },
        { once: true }
      );
    });
    updateSendButton();
    forceHarborUiRepaint();
    setTimeout(forceHarborUiRepaint, 32);
    setTimeout(forceHarborUiRepaint, 120);
  }
  __name(renderAttachPreview, "renderAttachPreview");
  function closeMentionMenu() {
    mentionOpen = false;
    mentionItems = [];
    mentionActiveIndex = 0;
    mentionQuery = "";
    mentionStart = -1;
    mentionTarget = null;
    if (mentionSearchTimer) {
      clearTimeout(mentionSearchTimer);
      mentionSearchTimer = null;
    }
    if (mentionMenuEl) {
      mentionMenuEl.hidden = true;
      mentionMenuEl.innerHTML = "";
    }
  }
  __name(closeMentionMenu, "closeMentionMenu");
  function closeSlashMenu() {
    slashOpen = false;
    slashItems = [];
    slashActiveIndex = 0;
    slashQuery = "";
    slashStart = -1;
    if (!mentionOpen && mentionMenuEl) {
      mentionMenuEl.hidden = true;
      mentionMenuEl.innerHTML = "";
    }
  }
  __name(closeSlashMenu, "closeSlashMenu");
  function renderSlashMenu() {
    if (!mentionMenuEl) {
      return;
    }
    if (!slashOpen) {
      if (!mentionOpen) {
        mentionMenuEl.hidden = true;
        mentionMenuEl.innerHTML = "";
      }
      return;
    }
    if (!slashItems.length) {
      mentionMenuEl.hidden = false;
      mentionMenuEl.innerHTML = `<div class="mention-empty">${UI_LANG === "ru" ? "\u041D\u0435\u0442 \u043A\u043E\u043C\u0430\u043D\u0434" : "No commands"}</div>`;
      return;
    }
    mentionMenuEl.hidden = false;
    mentionMenuEl.innerHTML = slashItems.map((item, index) => {
      const active = index === slashActiveIndex ? " is-active" : "";
      return `<button type="button" class="mention-option${active}" role="option" data-slash-index="${index}" data-command="${(0, import_markdown_prep12.escapeHtml)(
        item.id
      )}" aria-selected="${index === slashActiveIndex ? "true" : "false"}"><span class="mention-option-text"><span class="mention-option-name">${(0, import_markdown_prep12.escapeHtml)(item.label)}</span><span class="mention-option-path">${(0, import_markdown_prep12.escapeHtml)(
        item.description || ""
      )}</span></span></button>`;
    }).join("");
    const activeEl = mentionMenuEl.querySelector(".mention-option.is-active");
    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }
  __name(renderSlashMenu, "renderSlashMenu");
  function renderMentionMenu() {
    if (!mentionMenuEl) {
      return;
    }
    if (!mentionOpen) {
      mentionMenuEl.hidden = true;
      mentionMenuEl.innerHTML = "";
      return;
    }
    if (!mentionItems.length) {
      mentionMenuEl.hidden = false;
      mentionMenuEl.innerHTML = `<div class="mention-empty">No files</div>`;
      return;
    }
    mentionMenuEl.hidden = false;
    mentionMenuEl.innerHTML = mentionItems.map((item, index) => {
      const active = index === mentionActiveIndex ? " is-active" : "";
      if (item.special) {
        const hint = (0, import_markdown_prep12.escapeHtml)(item.hint || "");
        return `<button type="button" class="mention-option${active}" role="option" data-index="${index}" data-special="${(0, import_markdown_prep12.escapeHtml)(item.special)}" aria-selected="${index === mentionActiveIndex ? "true" : "false"}"><span class="material-symbols-outlined mention-option-icon" aria-hidden="true">${item.icon || "draft"}</span><span class="mention-option-text"><span class="mention-option-name">${(0, import_markdown_prep12.escapeHtml)(item.name)}</span><span class="mention-option-path">${hint}</span></span></button>`;
      }
      const name = (0, import_markdown_prep12.escapeHtml)(item.name || pathBasename(item.path));
      const filePath = (0, import_markdown_prep12.escapeHtml)(item.path || "");
      return `<button type="button" class="mention-option${active}" role="option" data-index="${index}" data-path="${filePath}" aria-selected="${index === mentionActiveIndex ? "true" : "false"}"><span class="material-symbols-outlined mention-option-icon" aria-hidden="true">draft</span><span class="mention-option-text"><span class="mention-option-name">${name}</span><span class="mention-option-path">${filePath}</span></span></button>`;
    }).join("");
    const activeEl = mentionMenuEl.querySelector(".mention-option.is-active");
    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }
  __name(renderMentionMenu, "renderMentionMenu");
  function pathBasename(filePath) {
    const parts = String(filePath || "").split("/");
    return parts[parts.length - 1] || filePath || "file";
  }
  __name(pathBasename, "pathBasename");
  function findMentionAtCursor(textarea) {
    if (!(textarea instanceof HTMLTextAreaElement)) {
      return null;
    }
    const value = textarea.value;
    const cursor = textarea.selectionStart;
    const before = value.slice(0, cursor);
    const match = before.match(/(^|[\s\n])@([^\s@]*)$/);
    if (!match) {
      return null;
    }
    const query = match[2] || "";
    if (query.includes("://") || query.includes(":")) {
      return null;
    }
    const atIndex = before.length - match[2].length - 1;
    return {
      start: atIndex,
      query,
      end: cursor
    };
  }
  __name(findMentionAtCursor, "findMentionAtCursor");
  function findSlashAtCursor(textarea) {
    if (textarea !== promptEl) {
      return null;
    }
    const value = textarea.value;
    const cursor = textarea.selectionStart;
    const before = value.slice(0, cursor);
    const match = before.match(/^\s*\/([^\s]*)$/);
    if (!match) {
      return null;
    }
    const query = match[1] || "";
    const slashIndex = before.lastIndexOf("/");
    if (slashIndex < 0) {
      return null;
    }
    return {
      start: slashIndex,
      query,
      end: cursor
    };
  }
  __name(findSlashAtCursor, "findSlashAtCursor");
  function openSlashMenu(start, query) {
    closeMentionMenu();
    slashOpen = true;
    slashStart = start;
    slashQuery = String(query || "").toLowerCase();
    slashItems = getSlashCommands().filter(
      (item) => !slashQuery ? true : item.id.toLowerCase().includes(slashQuery) || item.label.toLowerCase().includes(slashQuery)
    );
    slashActiveIndex = 0;
    closePlusMenu();
    closeMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    renderSlashMenu();
  }
  __name(openSlashMenu, "openSlashMenu");
  function applySlashSelection(index) {
    const item = slashItems[index];
    if (!item || !(promptEl instanceof HTMLTextAreaElement) || slashStart < 0) {
      closeSlashMenu();
      return;
    }
    if (item.kind === "mode") {
      const nextMode = item.id === "compose" ? "agent" : item.id;
      setAgentMode(nextMode, { focus: true, close: true });
      promptEl.value = "";
      promptEl.dispatchEvent(new Event("input", { bubbles: true }));
      closeSlashMenu();
      showCopyToast(
        t("slashModeSwitched", modeLabel ? modeLabel.textContent : item.label)
      );
      return;
    }
    const value = promptEl.value;
    const cursor = typeof promptEl.selectionStart === "number" ? promptEl.selectionStart : value.length;
    const insert = `/${item.id} `;
    const next = value.slice(0, slashStart) + insert + value.slice(cursor);
    const caret = slashStart + insert.length;
    promptEl.value = next;
    promptEl.focus();
    promptEl.setSelectionRange(caret, caret);
    autoResizePrompt();
    closeSlashMenu();
  }
  __name(applySlashSelection, "applySlashSelection");
  function requestMentionSearch(query) {
    mentionRequestId += 1;
    const requestId = String(mentionRequestId);
    host.postMessage({
      type: "searchFiles",
      query: String(query || ""),
      requestId
    });
  }
  __name(requestMentionSearch, "requestMentionSearch");
  function specialMentionItems(query) {
    const q = String(query || "").toLowerCase();
    const specials = [
      {
        special: "problems",
        name: "@problems",
        hint: UI_LANG === "ru" ? "\u0412\u0441\u0435 \u043E\u0448\u0438\u0431\u043A\u0438 \u0438 \u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F workspace" : "All workspace errors and warnings",
        icon: "error"
      },
      {
        special: "terminal",
        name: "@terminal",
        hint: UI_LANG === "ru" ? "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0432\u044B\u0432\u043E\u0434 \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B\u0430 / Run" : "Last terminal / Run output",
        icon: "terminal"
      },
      {
        special: "logs",
        name: "@logs",
        hint: UI_LANG === "ru" ? "\u0425\u0432\u043E\u0441\u0442 \u043B\u043E\u0433\u043E\u0432 \u0438 \u0440\u0430\u0437\u0431\u043E\u0440 \u0441\u0442\u0435\u043A\u0442\u0440\u0435\u0439\u0441\u0430: @logs [\u043F\u0443\u0442\u044C]" : "Log tails + stack trace frames: @logs [path]",
        icon: "receipt_long"
      },
      {
        special: "db",
        name: "@db",
        hint: UI_LANG === "ru" ? "\u0421\u0445\u0435\u043C\u0430 \u0411\u0414 \u0438\u0437 \u0440\u0435\u043F\u043E\u0437\u0438\u0442\u043E\u0440\u0438\u044F (Prisma, \u043C\u0438\u0433\u0440\u0430\u0446\u0438\u0438)" : "DB schema from the repo (Prisma, migrations)",
        icon: "database"
      },
      {
        special: "url",
        name: "@url",
        hint: UI_LANG === "ru" ? "\u0412\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0443: @url https://\u2026" : "Fetch a page: @url https://\u2026",
        icon: "language"
      }
    ];
    return specials.filter(
      (item) => !q || item.name.toLowerCase().includes(q) || item.special.includes(q)
    );
  }
  __name(specialMentionItems, "specialMentionItems");
  function openMentionMenu(textarea, start, query) {
    mentionOpen = true;
    mentionTarget = textarea;
    mentionStart = start;
    mentionQuery = query;
    mentionItems = [];
    mentionActiveIndex = 0;
    closePlusMenu();
    closeMenu();
    closeEditModelMenu();
    if (mentionMenuEl) {
      mentionMenuEl.hidden = false;
      mentionMenuEl.innerHTML = `<div class="mention-empty">Searching...</div>`;
    }
    const specials = specialMentionItems(query);
    if (specials.length) {
      mentionItems = specials;
      renderMentionMenu();
    }
    if (mentionSearchTimer) {
      clearTimeout(mentionSearchTimer);
    }
    mentionSearchTimer = setTimeout(() => {
      mentionSearchTimer = null;
      requestMentionSearch(query);
    }, 80);
  }
  __name(openMentionMenu, "openMentionMenu");
  function applyMentionSelection(index) {
    const item = mentionItems[index];
    const textarea = mentionTarget;
    if (!item || !(textarea instanceof HTMLTextAreaElement) || mentionStart < 0) {
      closeMentionMenu();
      return;
    }
    if (item.special) {
      const value2 = textarea.value;
      const cursor2 = textarea.selectionStart;
      const insert2 = item.special === "url" ? "@url " : `${item.name} `;
      const next2 = value2.slice(0, mentionStart) + insert2 + value2.slice(cursor2);
      const caret2 = mentionStart + insert2.length;
      textarea.value = next2;
      textarea.focus();
      textarea.setSelectionRange(caret2, caret2);
      if (textarea.classList.contains("msg-edit-input")) {
        import_panel_state14.panelState.editingUserText = next2;
      }
      autoResizePrompt();
      persistDraftPrompt();
      closeMentionMenu();
      return;
    }
    const value = textarea.value;
    const cursor = textarea.selectionStart;
    if (textarea === promptEl) {
      const next2 = value.slice(0, mentionStart) + value.slice(cursor);
      textarea.value = next2;
      textarea.focus();
      textarea.setSelectionRange(mentionStart, mentionStart);
      addPendingMention(item.path);
      autoResizePrompt();
      persistDraftPrompt();
      closeMentionMenu();
      return;
    }
    const insert = `@${item.path} `;
    const next = value.slice(0, mentionStart) + insert + value.slice(cursor);
    const caret = mentionStart + insert.length;
    textarea.value = next;
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
    if (textarea.classList.contains("msg-edit-input")) {
      import_panel_state14.panelState.editingUserText = next;
    }
    closeMentionMenu();
  }
  __name(applyMentionSelection, "applyMentionSelection");
  function handleMentionResults(msg) {
    if (!mentionOpen) {
      return;
    }
    if (String(msg.requestId || "") !== String(mentionRequestId)) {
      return;
    }
    mentionItems = [
      ...specialMentionItems(mentionQuery),
      ...Array.isArray(msg.files) ? msg.files : []
    ];
    mentionActiveIndex = 0;
    renderMentionMenu();
  }
  __name(handleMentionResults, "handleMentionResults");
  function onMentionInput(textarea) {
    const mention = findMentionAtCursor(textarea);
    if (!mention) {
      if (mentionOpen && mentionTarget === textarea) {
        closeMentionMenu();
      }
      return;
    }
    openMentionMenu(textarea, mention.start, mention.query);
  }
  __name(onMentionInput, "onMentionInput");
  function onSlashInput(textarea) {
    const slash = findSlashAtCursor(textarea);
    if (!slash) {
      if (slashOpen) {
        closeSlashMenu();
      }
      return false;
    }
    openSlashMenu(slash.start, slash.query);
    return true;
  }
  __name(onSlashInput, "onSlashInput");
  function onSlashKeydown(event, textarea) {
    if (!slashOpen || textarea !== promptEl) {
      return false;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeSlashMenu();
      return true;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!slashItems.length) {
        return true;
      }
      slashActiveIndex = (slashActiveIndex + 1) % slashItems.length;
      renderSlashMenu();
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!slashItems.length) {
        return true;
      }
      slashActiveIndex = (slashActiveIndex - 1 + slashItems.length) % slashItems.length;
      renderSlashMenu();
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      if (!slashItems.length) {
        closeSlashMenu();
        return false;
      }
      event.preventDefault();
      applySlashSelection(slashActiveIndex);
      return true;
    }
    return false;
  }
  __name(onSlashKeydown, "onSlashKeydown");
  function onMentionKeydown(event, textarea) {
    if (!mentionOpen || mentionTarget !== textarea) {
      return false;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeMentionMenu();
      return true;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!mentionItems.length) {
        return true;
      }
      mentionActiveIndex = (mentionActiveIndex + 1) % mentionItems.length;
      renderMentionMenu();
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!mentionItems.length) {
        return true;
      }
      mentionActiveIndex = (mentionActiveIndex - 1 + mentionItems.length) % mentionItems.length;
      renderMentionMenu();
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      if (mentionItems.length) {
        event.preventDefault();
        applyMentionSelection(mentionActiveIndex);
        return true;
      }
      closeMentionMenu();
      return false;
    }
    return false;
  }
  __name(onMentionKeydown, "onMentionKeydown");
  function parseMentionTarget(raw) {
    const s = String(raw || "").trim();
    const m = s.match(
      /^(.*?)(?::(\d+)(?:-(\d+))?|#L(\d+)(?:-L?(\d+))?)?$/
    );
    if (!m) {
      return { path: s, startLine: 0, endLine: 0 };
    }
    const startLine = Number(m[2] || m[4] || 0);
    const endLine = Number(m[3] || m[5] || startLine);
    return { path: m[1] || s, startLine, endLine };
  }
  __name(parseMentionTarget, "parseMentionTarget");
  function renderMentionChip(pathRaw) {
    const parsed = parseMentionTarget(pathRaw);
    const name = pathBasename(parsed.path);
    const fileType = selectionFileType({ path: parsed.path });
    const line = parsed.startLine > 0 ? parsed.startLine === parsed.endLine ? `\xB7 ${parsed.startLine}` : `\xB7 ${parsed.startLine}\u2013${parsed.endLine}` : "";
    return `<button type="button" class="msg-mention msg-file-chip" data-path="${(0, import_markdown_prep12.escapeHtml)(
      parsed.path
    )}" title="${(0, import_markdown_prep12.escapeHtml)(parsed.path)}"><span class="selection-file-icon selection-file-icon-${fileType.className}" aria-hidden="true">${(0, import_markdown_prep12.escapeHtml)(
      fileType.label
    )}</span><span class="msg-file-chip-name">${(0, import_markdown_prep12.escapeHtml)(name)}</span>` + (line ? `<span class="msg-file-chip-line">${(0, import_markdown_prep12.escapeHtml)(line)}</span>` : "") + `</button>`;
  }
  __name(renderMentionChip, "renderMentionChip");
  function displayAttachmentName(att) {
    const kind = String(att?.kind || "");
    const raw = String(att?.name || att?.path || "").trim();
    const base = raw.split(/[/\\]/).pop() || raw;
    const extMatch = base.match(/(\.[a-z0-9]{1,8})$/i);
    const ext = extMatch ? extMatch[1] : "";
    let stem = ext ? base.slice(0, -ext.length) : base;
    stem = stem.replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      " "
    );
    stem = stem.replace(/[0-9a-f]{16,}/gi, " ");
    stem = stem.replace(/^[_-\s]+|[_-\s]+$/g, "").replace(/[_-\s]{2,}/g, " ");
    stem = stem.replace(/\s+/g, " ").trim();
    if (!stem) {
      return kind === "image" ? `image${ext || ".png"}` : ext ? `file${ext}` : "file";
    }
    const name = `${stem}${ext}`;
    return name.length > 42 ? `${stem.slice(0, 28)}\u2026${ext}` : name;
  }
  __name(displayAttachmentName, "displayAttachmentName");
  function renderMessageAttachments(attachments) {
    if (!Array.isArray(attachments) || !attachments.length) {
      return "";
    }
    return `<div class="msg-attachments">` + attachments.map((att) => {
      const full = String(att.path || att.name || "file");
      const title = (0, import_markdown_prep12.escapeHtml)(full);
      const src = attachmentPreviewSrc(att);
      if (attachmentLooksLikeImage(att) && src) {
        return `<button type="button" class="msg-attach msg-attach-image" data-preview-src="${(0, import_markdown_prep12.escapeHtml)(
          src
        )}" title="${title}" aria-label="${t("zoomImage")}"><img src="${src}" alt="" /><span class="msg-attach-image-badge" aria-hidden="true"><span class="material-symbols-outlined">zoom_in</span></span></button>`;
      }
      return renderFileTypeChip(att, "msg-attach");
    }).join("") + `</div>`;
  }
  __name(renderMessageAttachments, "renderMessageAttachments");
  var imgLightboxEl = null;
  function ensureImgLightbox() {
    if (imgLightboxEl) {
      return imgLightboxEl;
    }
    imgLightboxEl = document.createElement("div");
    imgLightboxEl.className = "img-lightbox";
    imgLightboxEl.hidden = true;
    imgLightboxEl.innerHTML = `<button type="button" class="img-lightbox-close" title="${t("close")}" aria-label="${t("close")}"><span class="material-symbols-outlined" aria-hidden="true">close</span></button><img class="img-lightbox-img" alt="" />`;
    imgLightboxEl.addEventListener("click", (event) => {
      if (event.target.closest(".img-lightbox-close") || event.target === imgLightboxEl) {
        closeImgLightbox();
      }
    });
    document.body.appendChild(imgLightboxEl);
    return imgLightboxEl;
  }
  __name(ensureImgLightbox, "ensureImgLightbox");
  function openImgLightbox(src) {
    const url = String(src || "").trim();
    if (!url) {
      return;
    }
    const box = ensureImgLightbox();
    const img = box.querySelector(".img-lightbox-img");
    if (img) {
      img.src = url;
    }
    box.hidden = false;
  }
  __name(openImgLightbox, "openImgLightbox");
  function closeImgLightbox() {
    if (!imgLightboxEl) {
      return;
    }
    imgLightboxEl.hidden = true;
    const img = imgLightboxEl.querySelector(".img-lightbox-img");
    if (img) {
      img.removeAttribute("src");
    }
  }
  __name(closeImgLightbox, "closeImgLightbox");
  function readFileAsAttachment(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const comma = result.indexOf(",");
        const dataBase64 = comma >= 0 ? result.slice(comma + 1) : result;
        const mime = file.type || "application/octet-stream";
        const kind = mime.startsWith("image/") ? "image" : "file";
        resolve({
          id: `local_${Date.now()}_${cryptoToken(7)}`,
          kind,
          name: file.name || (kind === "image" ? "image.png" : "file"),
          mime,
          size: file.size,
          dataBase64,
          previewDataUrl: kind === "image" ? result : void 0
        });
      };
      reader.onerror = () => reject(reader.error || new Error("read failed"));
      reader.readAsDataURL(file);
    });
  }
  __name(readFileAsAttachment, "readFileAsAttachment");
  function fsPathToFileUri(fsPath) {
    const raw = String(fsPath || "").trim();
    if (!raw) {
      return "";
    }
    if (/^[a-zA-Z]:[\\/]/.test(raw)) {
      return `file:///${raw.replace(/\\/g, "/")}`;
    }
    if (raw.startsWith("\\\\")) {
      return `file://${raw.replace(/\\/g, "/")}`;
    }
    if (raw.startsWith("/")) {
      return `file://${raw}`;
    }
    return "";
  }
  __name(fsPathToFileUri, "fsPathToFileUri");
  function parseUriCandidates(raw) {
    const text = String(raw || "").trim();
    if (!text) {
      return [];
    }
    const out = [];
    for (const line of text.split(/\r?\n/)) {
      const value = line.trim();
      if (!value || value.startsWith("#")) {
        continue;
      }
      if (/^(file|vscode-remote|vscode-vfs):/i.test(value)) {
        out.push(value);
        continue;
      }
      const asFile = fsPathToFileUri(value);
      if (asFile) {
        out.push(asFile);
      }
    }
    return out;
  }
  __name(parseUriCandidates, "parseUriCandidates");
  function extractDropUris(dataTransfer) {
    if (!dataTransfer) {
      return [];
    }
    const found = [];
    const seen = /* @__PURE__ */ new Set();
    const add = /* @__PURE__ */ __name((uri) => {
      const value = String(uri || "").trim();
      if (!value || seen.has(value)) {
        return;
      }
      seen.add(value);
      found.push(value);
    }, "add");
    const types = Array.from(dataTransfer.types || []);
    for (const type of [
      "text/uri-list",
      "text/plain",
      "application/vnd.code.uri-list",
      "resourceurls"
    ]) {
      if (!types.includes(type)) {
        continue;
      }
      let raw = "";
      try {
        raw = dataTransfer.getData(type);
      } catch {
        raw = "";
      }
      if (!raw && type === "resourceurls") {
        try {
          raw = dataTransfer.getData("ResourceURLs");
        } catch {
          raw = "";
        }
      }
      if (raw) {
        if (raw.trim().startsWith("[")) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              for (const item of parsed) {
                add(String(item));
              }
              continue;
            }
          } catch {
          }
        }
        for (const uri of parseUriCandidates(raw)) {
          add(uri);
        }
      }
    }
    const files = dataTransfer.files ? Array.from(dataTransfer.files) : [];
    for (const file of files) {
      if (file && file.path) {
        add(fsPathToFileUri(file.path));
      }
    }
    return found;
  }
  __name(extractDropUris, "extractDropUris");
  function isFileDrag(dataTransfer) {
    if (!dataTransfer) {
      return false;
    }
    const types = Array.from(dataTransfer.types || []);
    return types.includes("Files") || types.includes("text/uri-list") || types.includes("application/vnd.code.uri-list") || types.includes("resourceurls") || dataTransfer.files && dataTransfer.files.length > 0;
  }
  __name(isFileDrag, "isFileDrag");
  async function ingestDroppedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) {
      return;
    }
    const withPath = [];
    const withoutPath = [];
    for (const file of files) {
      if (import_panel_state14.panelState.pendingAttachments.length + withPath.length + withoutPath.length >= MAX_PENDING_ATTACHMENTS) {
        break;
      }
      if (file && file.path) {
        const uri = fsPathToFileUri(file.path);
        if (uri) {
          withPath.push(uri);
          continue;
        }
      }
      withoutPath.push(file);
    }
    if (withPath.length) {
      host.postMessage({ type: "attachUris", uris: withPath });
    }
    if (!withoutPath.length) {
      return;
    }
    const parsed = [];
    for (const file of withoutPath) {
      if (import_panel_state14.panelState.pendingAttachments.length + parsed.length >= MAX_PENDING_ATTACHMENTS) {
        break;
      }
      try {
        parsed.push(await readFileAsAttachment(file));
      } catch {
      }
    }
    if (parsed.length) {
      host.postMessage({
        type: "attachFiles",
        files: parsed.map(attachmentPayload)
      });
    }
  }
  __name(ingestDroppedFiles, "ingestDroppedFiles");
  function init07ComposerDom() {
    installHarborClickPolyfill();
  }
  __name(init07ComposerDom, "init07ComposerDom");

  // media/src/panel/08-scroll-and-turns.js
  var import_panel_state15 = __toESM(require_panel_state());
  var import_markdown_prep13 = __toESM(require_markdown_prep());
  var agentStatusEl = null;
  var agentStatusState = { text: "", hidden: true, phase: "", modelLabel: "" };
  var chatBranches = [];
  var contextUsed = 0;
  var contextMax = 128e3;
  var totalInputTokens = 0;
  var totalOutputTokens = 0;
  var totalCacheReadTokens = 0;
  var totalCacheWriteTokens = 0;
  var lastPromptTokens = 0;
  var lastCacheReadTokens = 0;
  var pendingScrollSync = 0;
  var scrollBottomRaf = 0;
  var canRegenerate = false;
  var editModelMenuOpen = false;
  var editModeMenuOpen = false;
  var editPlusMenuOpen = false;
  var editReasonMenuOpen = false;
  function isNearBottom(threshold = NEAR_BOTTOM_PX) {
    if (!messagesEl) {
      return true;
    }
    const distance = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
    return distance <= threshold;
  }
  __name(isNearBottom, "isNearBottom");
  function applyScrollToBottom() {
    if (!messagesEl) {
      return;
    }
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
  __name(applyScrollToBottom, "applyScrollToBottom");
  function scrollToBottom(options) {
    const force = Boolean(options && options.force);
    if (!force && !import_panel_state15.panelState.stickToBottom) {
      return;
    }
    import_panel_state15.panelState.stickToBottom = true;
    applyScrollToBottom();
    if (scrollBottomRaf) {
      return;
    }
    scrollBottomRaf = requestAnimationFrame(() => {
      applyScrollToBottom();
      requestAnimationFrame(() => {
        applyScrollToBottom();
        scrollBottomRaf = 0;
      });
    });
  }
  __name(scrollToBottom, "scrollToBottom");
  function pinChatToBottom() {
    import_panel_state15.panelState.stickToBottom = true;
    scrollToBottom({ force: true });
  }
  __name(pinChatToBottom, "pinChatToBottom");
  function persistUiState() {
    host.setState(state);
  }
  __name(persistUiState, "persistUiState");
  function draftPromptSlots() {
    if (!state.draftPromptByChat || typeof state.draftPromptByChat !== "object") {
      state.draftPromptByChat = {};
    }
    return state.draftPromptByChat;
  }
  __name(draftPromptSlots, "draftPromptSlots");
  function persistDraftPrompt() {
    if (!promptEl) {
      return;
    }
    const value = promptEl.value || "";
    if (import_panel_state15.panelState.activeChatId) {
      draftPromptSlots()[import_panel_state15.panelState.activeChatId] = value;
    } else {
      state.draftPrompt = value;
    }
    persistUiState();
  }
  __name(persistDraftPrompt, "persistDraftPrompt");
  function autoResizePrompt() {
    if (!(promptEl instanceof HTMLTextAreaElement)) {
      return;
    }
    promptEl.style.height = "auto";
    const styles = window.getComputedStyle(promptEl);
    const minHeight = parseFloat(styles.minHeight);
    const maxHeight = parseFloat(styles.maxHeight);
    const contentHeight = promptEl.scrollHeight;
    let next = contentHeight;
    if (Number.isFinite(minHeight)) {
      next = Math.max(next, minHeight);
    }
    if (Number.isFinite(maxHeight)) {
      next = Math.min(next, maxHeight);
    }
    promptEl.style.height = `${Math.ceil(next)}px`;
  }
  __name(autoResizePrompt, "autoResizePrompt");
  function restoreDraftPrompt() {
    if (!promptEl || UI_SURFACE !== "panel") {
      return;
    }
    let draft = "";
    if (import_panel_state15.panelState.activeChatId) {
      const own = draftPromptSlots()[import_panel_state15.panelState.activeChatId];
      draft = typeof own === "string" ? own : "";
    } else if (typeof state.draftPrompt === "string") {
      draft = state.draftPrompt;
    }
    if (draft && !promptEl.value) {
      promptEl.value = draft;
    }
    autoResizePrompt();
  }
  __name(restoreDraftPrompt, "restoreDraftPrompt");
  function applyDraftPromptForChat(chatId, options) {
    if (!promptEl || UI_SURFACE !== "panel") {
      return;
    }
    const slots = draftPromptSlots();
    const own = chatId ? slots[chatId] : "";
    let draft = typeof own === "string" ? own : "";
    if (!draft && options && options.adoptCurrent && promptEl.value && chatId) {
      draft = promptEl.value;
      slots[chatId] = draft;
      persistUiState();
    }
    promptEl.value = draft;
    autoResizePrompt();
  }
  __name(applyDraftPromptForChat, "applyDraftPromptForChat");
  function clearDraftPrompt() {
    if (import_panel_state15.panelState.activeChatId) {
      delete draftPromptSlots()[import_panel_state15.panelState.activeChatId];
    }
    state.draftPrompt = "";
    persistUiState();
  }
  __name(clearDraftPrompt, "clearDraftPrompt");
  function syncChatScroll(chatId) {
    if (!chatId || !messagesEl || restoringChatScroll) {
      return;
    }
    const scrollTop = messagesEl.scrollTop;
    window.clearTimeout(pendingScrollSync);
    pendingScrollSync = window.setTimeout(() => {
      host.postMessage({
        type: "chatScroll",
        chatId,
        scrollTop
      });
    }, 120);
  }
  __name(syncChatScroll, "syncChatScroll");
  function restoreChatScroll(scrollTop) {
    if (typeof scrollTop === "number" && Number.isFinite(scrollTop)) {
      messagesEl.scrollTop = scrollTop;
      import_panel_state15.panelState.stickToBottom = isNearBottom();
    } else {
      scrollToBottom({ force: true });
    }
  }
  __name(restoreChatScroll, "restoreChatScroll");
  var currentChatTurnEl = null;
  function resetChatTurns() {
    currentChatTurnEl = null;
  }
  __name(resetChatTurns, "resetChatTurns");
  function startChatTurn() {
    currentChatTurnEl = document.createElement("div");
    currentChatTurnEl.className = "chat-turn";
    const status = messagesEl.querySelector(
      "#agentStatus, .agent-status-in-messages"
    );
    if (status && status.parentElement === messagesEl) {
      messagesEl.insertBefore(currentChatTurnEl, status);
    } else {
      messagesEl.appendChild(currentChatTurnEl);
    }
    return currentChatTurnEl;
  }
  __name(startChatTurn, "startChatTurn");
  function ensureChatTurn() {
    if (currentChatTurnEl && messagesEl.contains(currentChatTurnEl)) {
      return currentChatTurnEl;
    }
    return startChatTurn();
  }
  __name(ensureChatTurn, "ensureChatTurn");
  function ensureAgentStatusEl() {
    if (agentStatusEl && messagesEl.contains(agentStatusEl)) {
      return agentStatusEl;
    }
    agentStatusEl = document.createElement("div");
    agentStatusEl.id = "agentStatus";
    agentStatusEl.className = "agent-status agent-status-in-messages";
    agentStatusEl.hidden = true;
    messagesEl.appendChild(agentStatusEl);
    return agentStatusEl;
  }
  __name(ensureAgentStatusEl, "ensureAgentStatusEl");
  function applyAgentStatusState(text, hidden, phase, modelLabel2) {
    const nextHidden = Boolean(hidden || !text);
    agentStatusState = {
      text: nextHidden ? "" : text,
      hidden: nextHidden,
      phase: nextHidden ? "" : phase || "",
      modelLabel: nextHidden ? "" : modelLabel2 || ""
    };
  }
  __name(applyAgentStatusState, "applyAgentStatusState");
  function isAgentTimelineBusy() {
    return Boolean(
      currentChatTurnEl?.querySelector?.(
        ".tool-group.agent-timeline:not([data-sealed])"
      )
    );
  }
  __name(isAgentTimelineBusy, "isAgentTimelineBusy");
  function shouldSuppressStatusPhase(phase) {
    return !phase || phase === "reading" || phase === "listing" || phase === "editing" || phase === "running" || phase === "thinking" || phase === "verifying";
  }
  __name(shouldSuppressStatusPhase, "shouldSuppressStatusPhase");
  function setAgentStatus(text, hidden, phase, modelLabel2) {
    const suppressPhase = !hidden && (import_panel_state15.panelState.busy || isAgentTimelineBusy() || shouldSuppressStatusPhase(phase || ""));
    if (suppressPhase) {
      applyAgentStatusState(text, false, phase, modelLabel2);
      if (agentStatusEl) {
        agentStatusEl.hidden = true;
      }
      return;
    }
    applyAgentStatusState(text, hidden, phase, modelLabel2);
    if (agentStatusState.hidden) {
      if (agentStatusEl) {
        agentStatusEl.hidden = true;
        agentStatusEl.textContent = "";
        agentStatusEl.removeAttribute("data-phase");
      }
      return;
    }
    const el = ensureAgentStatusEl();
    el.hidden = false;
    el.replaceChildren();
    const label = document.createElement("span");
    label.className = "agent-status-text";
    label.textContent = agentStatusState.text;
    el.appendChild(label);
    if (agentStatusState.phase) {
      el.dataset.phase = agentStatusState.phase;
    } else {
      el.removeAttribute("data-phase");
    }
    messagesEl.appendChild(el);
    scrollToBottom();
  }
  __name(setAgentStatus, "setAgentStatus");
  function restoreAgentStatus() {
    if (agentStatusState.hidden) {
      agentStatusEl = null;
      return;
    }
    agentStatusEl = null;
    setAgentStatus(
      agentStatusState.text,
      false,
      agentStatusState.phase,
      agentStatusState.modelLabel
    );
  }
  __name(restoreAgentStatus, "restoreAgentStatus");
  function keepStatusAtEnd() {
    if (agentStatusState.hidden) {
      return;
    }
    if (import_panel_state15.panelState.busy || isAgentTimelineBusy() || shouldSuppressStatusPhase(agentStatusState.phase || "")) {
      if (agentStatusEl) {
        agentStatusEl.hidden = true;
      }
      return;
    }
    if (agentStatusEl && agentStatusEl.hidden) {
      return;
    }
    messagesEl.appendChild(ensureAgentStatusEl());
  }
  __name(keepStatusAtEnd, "keepStatusAtEnd");
  function setCanRegenerate(nextValue) {
    canRegenerate = Boolean(nextValue);
  }
  __name(setCanRegenerate, "setCanRegenerate");
  function focusEditingInput() {
    if (!Number.isInteger(import_panel_state15.panelState.editingUserIndex)) {
      return;
    }
    const input = messagesEl.querySelector(
      `.msg-edit-input[data-index="${import_panel_state15.panelState.editingUserIndex}"]`
    );
    if (!(input instanceof HTMLTextAreaElement)) {
      return;
    }
    requestAnimationFrame(() => {
      input.focus();
      const pos = input.value.length;
      input.setSelectionRange(pos, pos);
    });
  }
  __name(focusEditingInput, "focusEditingInput");
  function startEditingUserMessage(index) {
    const item = import_panel_state15.panelState.uiMessagesCache[index];
    if (!item || item.role !== "user" || import_panel_state15.panelState.busy) {
      return;
    }
    const preservedScrollTop = messagesEl.scrollTop;
    closeMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    closeEditPlusMenu();
    closeEditReasonMenu();
    import_panel_state15.panelState.pickAttachmentsForEdit = false;
    import_panel_state15.panelState.editingUserIndex = index;
    import_panel_state15.panelState.editingUserText = String(item.text || "");
    import_panel_state15.panelState.editingModelId = selectedModelId || models[0]?.id || "";
    import_panel_state15.panelState.editingModeId = normalizeAgentModeUi(item.mode || import_panel_state15.panelState.agentMode || "agent");
    import_panel_state15.panelState.editingReasoningEffort = modelSupportsReasoning(import_panel_state15.panelState.editingModelId) ? clampReasonLevel(selectedReasoningEffort, import_panel_state15.panelState.editingModelId) || defaultReasonForModel(import_panel_state15.panelState.editingModelId) : "";
    import_panel_state15.panelState.editingAttachments = Array.isArray(item.attachments) ? item.attachments.slice() : [];
    const uiMessagesCache = import_panel_state15.panelState.uiMessagesCache;
    renderMessages(uiMessagesCache, "restore", preservedScrollTop);
  }
  __name(startEditingUserMessage, "startEditingUserMessage");
  function cancelEditingUserMessage() {
    const preservedScrollTop = messagesEl.scrollTop;
    closeEditModelMenu();
    closeEditModeMenu();
    closeEditPlusMenu();
    closeEditReasonMenu();
    import_panel_state15.panelState.pickAttachmentsForEdit = false;
    import_panel_state15.panelState.editingUserIndex = null;
    import_panel_state15.panelState.editingUserText = "";
    import_panel_state15.panelState.editingModelId = "";
    import_panel_state15.panelState.editingModeId = "";
    import_panel_state15.panelState.editingReasoningEffort = "";
    import_panel_state15.panelState.editingAttachments = [];
    const uiMessagesCache = import_panel_state15.panelState.uiMessagesCache;
    renderMessages(uiMessagesCache, "restore", preservedScrollTop);
  }
  __name(cancelEditingUserMessage, "cancelEditingUserMessage");
  function submitEditedUserMessage() {
    if (!Number.isInteger(import_panel_state15.panelState.editingUserIndex)) {
      return;
    }
    if (import_panel_state15.panelState.busy) {
      showCopyToast(
        UI_LANG === "ru" ? "\u0414\u043E\u0436\u0434\u0438\u0442\u0435\u0441\u044C \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0445\u043E\u0434\u0430 \u0438\u043B\u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u0435 \u0435\u0433\u043E." : "Wait for the current turn to finish, or stop it."
      );
      return;
    }
    const input = messagesEl.querySelector(
      `.msg-edit-input[data-index="${import_panel_state15.panelState.editingUserIndex}"]`
    );
    if (input instanceof HTMLTextAreaElement) {
      import_panel_state15.panelState.editingUserText = input.value;
    }
    const nextText = import_panel_state15.panelState.editingUserText.trim();
    const attachments = import_panel_state15.panelState.editingAttachments.slice();
    if (!nextText && !attachments.length) {
      showCopyToast(
        UI_LANG === "ru" ? "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0442\u0435\u043A\u0441\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F." : "Enter a message."
      );
      return;
    }
    const model = import_panel_state15.panelState.editingModelId || selectedModelId || models[0]?.id || "";
    const mode = normalizeAgentModeUi(import_panel_state15.panelState.editingModeId || import_panel_state15.panelState.agentMode);
    if (model && model !== selectedModelId) {
      setSelectedModel(model, true);
    }
    if (mode && mode !== import_panel_state15.panelState.agentMode) {
      setAgentMode(mode, { close: true, notify: true, focus: false });
    }
    closeEditModelMenu();
    closeEditModeMenu();
    closeEditPlusMenu();
    closeEditReasonMenu();
    import_panel_state15.panelState.pickAttachmentsForEdit = false;
    import_panel_state15.panelState.harborEditSaveAt = Date.now();
    import_panel_state15.panelState.stickToBottom = true;
    let userOrdinal = 0;
    for (let i = 0; i < import_panel_state15.panelState.editingUserIndex; i++) {
      if (import_panel_state15.panelState.uiMessagesCache[i]?.role === "user") {
        userOrdinal += 1;
      }
    }
    setBusy(true, { restartRun: true });
    host.postMessage({
      type: "editUserMessage",
      index: import_panel_state15.panelState.editingUserIndex,
      userOrdinal,
      text: nextText,
      model,
      agentMode: mode,
      reasoningEffort: import_panel_state15.panelState.editingReasoningEffort || selectedReasoningEffort || void 0,
      attachments: attachments.map(attachmentPayload)
    });
    import_panel_state15.panelState.editingUserIndex = null;
    import_panel_state15.panelState.editingUserText = "";
    import_panel_state15.panelState.editingModelId = "";
    import_panel_state15.panelState.editingModeId = "";
    import_panel_state15.panelState.editingReasoningEffort = "";
    import_panel_state15.panelState.editingAttachments = [];
  }
  __name(submitEditedUserMessage, "submitEditedUserMessage");
  function dropStaleEditComposer() {
    if (Number.isInteger(import_panel_state15.panelState.editingUserIndex) || !messagesEl) {
      return;
    }
    if (!messagesEl.querySelector(".msg-edit-composer")) {
      return;
    }
    renderMessages(import_panel_state15.panelState.uiMessagesCache, "restore", messagesEl.scrollTop);
  }
  __name(dropStaleEditComposer, "dropStaleEditComposer");
  function eventTargetElement(event) {
    const target = event.target;
    if (target instanceof Element) {
      return target;
    }
    if (target && target.parentElement instanceof Element) {
      return target.parentElement;
    }
    return null;
  }
  __name(eventTargetElement, "eventTargetElement");
  function trySubmitEditedUserMessageFromPointer(event) {
    if (event.button != null && event.button !== 0) {
      return false;
    }
    const target = eventTargetElement(event);
    if (!target || !messagesEl) {
      return false;
    }
    const saveBtn = target.closest(".msg-edit-save");
    if (!saveBtn || !messagesEl.contains(saveBtn) || saveBtn.disabled) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    if (Date.now() - import_panel_state15.panelState.harborEditSaveAt < 450) {
      return true;
    }
    submitEditedUserMessage();
    return true;
  }
  __name(trySubmitEditedUserMessageFromPointer, "trySubmitEditedUserMessageFromPointer");
  function modelDisplayName(id) {
    const model = models.find((m) => m.id === id);
    return model ? model.label || model.id : id || t("noModels");
  }
  __name(modelDisplayName, "modelDisplayName");
  function modeDisplayName(id) {
    const modes = import_panel_state15.panelState.chatModes.length ? import_panel_state15.panelState.chatModes : DEFAULT_CHAT_MODES;
    const wanted = String(id || "").trim();
    const raw = modes.find((m) => m.id === wanted) || modes.find((m) => m.id === "agent") || modes[0];
    if (!raw) {
      return t("mode");
    }
    const mode = localizeModeMeta(raw);
    return mode.label || mode.id || t("mode");
  }
  __name(modeDisplayName, "modeDisplayName");
  function renderEditModelMenu(menuEl) {
    if (!menuEl) {
      return;
    }
    menuEl.innerHTML = "";
    if (!models.length) {
      const empty = document.createElement("div");
      empty.className = "model-option is-empty";
      empty.textContent = t("noModelsInSettings");
      menuEl.appendChild(empty);
      return;
    }
    for (const model of models) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option" + (model.id === import_panel_state15.panelState.editingModelId ? " is-active" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("data-model-id", model.id);
      btn.dataset.id = model.id;
      const label = document.createElement("span");
      label.className = "model-option-label";
      label.textContent = model.label || model.id;
      btn.appendChild(label);
      if (model.id === import_panel_state15.panelState.editingModelId) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.innerHTML = CHECK_ICON;
        btn.appendChild(check);
      }
      if (model.favorite === true) {
        const heart = document.createElement("span");
        heart.className = "model-option-fav";
        heart.innerHTML = HEART_ICON;
        heart.setAttribute("aria-hidden", "true");
        btn.appendChild(heart);
      }
      menuEl.appendChild(btn);
    }
  }
  __name(renderEditModelMenu, "renderEditModelMenu");
  function getEditModelPicker() {
    return messagesEl.querySelector(".msg-edit-model-picker");
  }
  __name(getEditModelPicker, "getEditModelPicker");
  var modelMenuHomes = /* @__PURE__ */ new WeakMap();
  function ensureModelMenuFloated(menu) {
    if (!menu || menu.parentElement === document.body) {
      return;
    }
    if (!modelMenuHomes.has(menu)) {
      modelMenuHomes.set(menu, {
        parent: menu.parentElement,
        next: menu.nextSibling
      });
    }
    document.body.appendChild(menu);
  }
  __name(ensureModelMenuFloated, "ensureModelMenuFloated");
  function restoreModelMenuHome(menu) {
    if (!menu) {
      return;
    }
    const home = modelMenuHomes.get(menu);
    modelMenuHomes.delete(menu);
    if (!home || !home.parent || !home.parent.isConnected) {
      return;
    }
    if (home.next && home.next.parentNode === home.parent) {
      home.parent.insertBefore(menu, home.next);
    } else {
      home.parent.appendChild(menu);
    }
  }
  __name(restoreModelMenuHome, "restoreModelMenuHome");
  function findEditModelMenu(picker) {
    if (picker) {
      const nested = picker.querySelector(".msg-edit-model-menu");
      if (nested) {
        return nested;
      }
    }
    return document.body.querySelector(":scope > .msg-edit-model-menu");
  }
  __name(findEditModelMenu, "findEditModelMenu");
  function clearModelMenuPlacementStyles(menu) {
    if (!menu) {
      return;
    }
    menu.classList.remove("opens-down", "is-fixed");
    menu.style.position = "";
    menu.style.top = "";
    menu.style.left = "";
    menu.style.right = "";
    menu.style.bottom = "";
    menu.style.width = "";
    menu.style.minWidth = "";
    menu.style.maxHeight = "";
    menu.style.zIndex = "";
    menu.style.visibility = "";
  }
  __name(clearModelMenuPlacementStyles, "clearModelMenuPlacementStyles");
  function resetModelMenuPlacement(picker, menu) {
    if (picker) {
      picker.classList.remove("opens-down");
    }
    clearModelMenuPlacementStyles(menu);
    restoreModelMenuHome(menu);
  }
  __name(resetModelMenuPlacement, "resetModelMenuPlacement");
  function placeModelMenu(picker, menu, boundaryEl) {
    if (!picker || !menu || menu.hidden) {
      return;
    }
    if (picker) {
      picker.classList.remove("opens-down");
    }
    clearModelMenuPlacementStyles(menu);
    const gap = 6;
    const cssMax = 240;
    const edgePad = 8;
    const boundary = boundaryEl || chatScreen || document.documentElement;
    const trigger = picker.querySelector(".model-trigger") || picker;
    const triggerRect = trigger.getBoundingClientRect();
    const boundaryRect = boundary.getBoundingClientRect();
    ensureModelMenuFloated(menu);
    menu.classList.add("is-fixed");
    menu.style.position = "fixed";
    menu.style.left = "0px";
    menu.style.top = "0px";
    menu.style.right = "auto";
    menu.style.bottom = "auto";
    menu.style.visibility = "hidden";
    menu.style.zIndex = "10000";
    menu.style.minWidth = Math.round(Math.max(220, triggerRect.width)) + "px";
    const naturalHeight = Math.min(
      Math.max(menu.scrollHeight, 1),
      cssMax
    );
    const menuWidth = Math.min(
      320,
      Math.max(220, triggerRect.width, menu.offsetWidth || 0)
    );
    const availAbove = Math.min(
      triggerRect.top - boundaryRect.top,
      triggerRect.top
    ) - gap;
    const availBelow = Math.min(
      boundaryRect.bottom - triggerRect.bottom,
      window.innerHeight - triggerRect.bottom
    ) - gap;
    const openDown = availAbove < naturalHeight && availBelow > availAbove;
    let left = triggerRect.left;
    const maxLeft = window.innerWidth - menuWidth - edgePad;
    if (left > maxLeft) {
      left = Math.max(edgePad, maxLeft);
    }
    if (left < edgePad) {
      left = edgePad;
    }
    menu.style.visibility = "";
    menu.style.left = Math.round(left) + "px";
    const minMenu = 120;
    if (openDown) {
      picker.classList.add("opens-down");
      menu.classList.add("opens-down");
      menu.style.top = Math.round(triggerRect.bottom + gap) + "px";
      menu.style.bottom = "auto";
      let below = Math.floor(availBelow);
      if (below < minMenu) {
        below = Math.min(
          cssMax,
          Math.max(minMenu, window.innerHeight - triggerRect.bottom - gap - edgePad)
        );
      }
      menu.style.maxHeight = Math.max(minMenu, Math.min(cssMax, below)) + "px";
    } else {
      menu.style.top = "auto";
      menu.style.bottom = Math.round(window.innerHeight - triggerRect.top + gap) + "px";
      let above = Math.floor(availAbove);
      if (above < minMenu) {
        above = Math.min(
          cssMax,
          Math.max(minMenu, triggerRect.top - gap - edgePad)
        );
      }
      menu.style.maxHeight = Math.max(minMenu, Math.min(cssMax, above)) + "px";
    }
    if (typeof forceHarborUiRepaint === "function") {
      forceHarborUiRepaint();
      setTimeout(forceHarborUiRepaint, 32);
    }
  }
  __name(placeModelMenu, "placeModelMenu");
  function closeEditModelMenu() {
    editModelMenuOpen = false;
    const picker = getEditModelPicker();
    const menu = findEditModelMenu(picker);
    if (picker) {
      picker.classList.remove("is-open");
      const trigger = picker.querySelector(".msg-edit-model-trigger");
      if (trigger) {
        trigger.setAttribute("aria-expanded", "false");
      }
    }
    if (menu) {
      menu.hidden = true;
    }
    resetModelMenuPlacement(picker, menu);
  }
  __name(closeEditModelMenu, "closeEditModelMenu");
  function openEditModelMenu() {
    const picker = getEditModelPicker();
    if (!picker) {
      return;
    }
    if (import_panel_state15.panelState.busy) {
      showCopyToast(
        UI_LANG === "ru" ? "\u0414\u043E\u0436\u0434\u0438\u0442\u0435\u0441\u044C \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0445\u043E\u0434\u0430 \u0438\u043B\u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u0435 \u0435\u0433\u043E." : "Wait for the current turn to finish, or stop it."
      );
      return;
    }
    closeMenu();
    closeEditModeMenu();
    editModelMenuOpen = true;
    const trigger = picker.querySelector(".msg-edit-model-trigger");
    const menu = findEditModelMenu(picker);
    renderEditModelMenu(menu);
    picker.classList.add("is-open");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "true");
    }
    if (menu) {
      menu.hidden = false;
      placeModelMenu(picker, menu, chatScreen);
    }
  }
  __name(openEditModelMenu, "openEditModelMenu");
  function toggleEditModelMenu() {
    if (editModelMenuOpen) {
      closeEditModelMenu();
    } else {
      openEditModelMenu();
    }
  }
  __name(toggleEditModelMenu, "toggleEditModelMenu");
  function selectEditingModel(id) {
    const next = String(id || "").trim();
    if (!next) {
      closeEditModelMenu();
      return;
    }
    import_panel_state15.panelState.editingModelId = next;
    if (modelSupportsReasoning(import_panel_state15.panelState.editingModelId)) {
      import_panel_state15.panelState.editingReasoningEffort = clampReasonLevel(import_panel_state15.panelState.editingReasoningEffort, import_panel_state15.panelState.editingModelId) || defaultReasonForModel(import_panel_state15.panelState.editingModelId);
    } else {
      import_panel_state15.panelState.editingReasoningEffort = "";
    }
    const picker = getEditModelPicker();
    const label = picker ? picker.querySelector(".msg-edit-model-label") : null;
    const trigger = picker ? picker.querySelector(".msg-edit-model-trigger") : null;
    const full = modelDisplayName(import_panel_state15.panelState.editingModelId);
    if (label) {
      label.textContent = shortModelChip(full);
    }
    if (trigger) {
      trigger.title = full;
    }
    updateEditReasonPickerUI();
    closeEditModelMenu();
  }
  __name(selectEditingModel, "selectEditingModel");
  function editingModelIdFromOption(option) {
    if (!(option instanceof Element)) {
      return "";
    }
    return option.getAttribute("data-model-id") || option.getAttribute("data-id") || /** @type {HTMLElement} */
    option.dataset.id || "";
  }
  __name(editingModelIdFromOption, "editingModelIdFromOption");
  function selectEditingModelFromEvent(event) {
    if (typeof event.button === "number" && event.button !== 0) {
      return false;
    }
    const option = event.target instanceof Element ? event.target.closest(".msg-edit-model-menu .model-option") : null;
    if (!option || option.classList.contains("is-empty")) {
      return false;
    }
    selectEditingModel(editingModelIdFromOption(option));
    return true;
  }
  __name(selectEditingModelFromEvent, "selectEditingModelFromEvent");
  function getEditModePicker() {
    return messagesEl.querySelector(".msg-edit-mode-picker");
  }
  __name(getEditModePicker, "getEditModePicker");
  function findEditModeMenu(picker) {
    if (picker) {
      const nested = picker.querySelector(".msg-edit-mode-menu");
      if (nested) {
        return nested;
      }
    }
    return document.body.querySelector(":scope > .msg-edit-mode-menu");
  }
  __name(findEditModeMenu, "findEditModeMenu");
  function renderEditModeMenu(menuEl) {
    if (!menuEl) {
      return;
    }
    menuEl.innerHTML = "";
    const modes = import_panel_state15.panelState.chatModes.length ? import_panel_state15.panelState.chatModes : DEFAULT_CHAT_MODES;
    if (!modes.length) {
      const empty = document.createElement("div");
      empty.className = "model-option is-empty";
      empty.textContent = t("noModes");
      menuEl.appendChild(empty);
      return;
    }
    const activeId = normalizeAgentModeUi(import_panel_state15.panelState.editingModeId || import_panel_state15.panelState.agentMode);
    for (const sourceMode of modes) {
      const mode = localizeModeMeta(sourceMode);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option" + (mode.id === activeId ? " is-active" : "");
      btn.dataset.mode = mode.id;
      btn.setAttribute("role", "option");
      const text = document.createElement("span");
      text.className = "mode-option-text";
      const title = document.createElement("span");
      title.className = "model-option-label";
      title.textContent = mode.label || mode.id;
      text.appendChild(title);
      if (mode.description) {
        const desc = document.createElement("span");
        desc.className = "mode-option-desc";
        desc.textContent = mode.description;
        text.appendChild(desc);
      }
      btn.appendChild(text);
      if (mode.id === activeId) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.innerHTML = CHECK_ICON;
        btn.appendChild(check);
      }
      menuEl.appendChild(btn);
    }
  }
  __name(renderEditModeMenu, "renderEditModeMenu");
  function closeEditModeMenu() {
    editModeMenuOpen = false;
    const picker = getEditModePicker();
    const menu = findEditModeMenu(picker);
    if (picker) {
      picker.classList.remove("is-open");
      const trigger = picker.querySelector(".msg-edit-mode-trigger");
      if (trigger) {
        trigger.setAttribute("aria-expanded", "false");
      }
    }
    if (menu) {
      menu.hidden = true;
    }
    resetModelMenuPlacement(picker, menu);
  }
  __name(closeEditModeMenu, "closeEditModeMenu");
  function openEditModeMenu() {
    const picker = getEditModePicker();
    if (!picker) {
      return;
    }
    if (import_panel_state15.panelState.busy) {
      showCopyToast(
        UI_LANG === "ru" ? "\u0414\u043E\u0436\u0434\u0438\u0442\u0435\u0441\u044C \u043E\u043A\u043E\u043D\u0447\u0430\u043D\u0438\u044F \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0445\u043E\u0434\u0430 \u0438\u043B\u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u0435 \u0435\u0433\u043E." : "Wait for the current turn to finish, or stop it."
      );
      return;
    }
    closeMenu();
    closeModeMenu();
    closeEditModelMenu();
    editModeMenuOpen = true;
    const trigger = picker.querySelector(".msg-edit-mode-trigger");
    const menu = findEditModeMenu(picker);
    renderEditModeMenu(menu);
    picker.classList.add("is-open");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "true");
    }
    if (menu) {
      menu.hidden = false;
      placeModelMenu(picker, menu, chatScreen);
    }
  }
  __name(openEditModeMenu, "openEditModeMenu");
  function toggleEditModeMenu() {
    if (editModeMenuOpen) {
      closeEditModeMenu();
    } else {
      openEditModeMenu();
    }
  }
  __name(toggleEditModeMenu, "toggleEditModeMenu");
  function selectEditingMode(id) {
    const next = normalizeAgentModeUi(id);
    import_panel_state15.panelState.editingModeId = next;
    const picker = getEditModePicker();
    const label = picker ? picker.querySelector(".msg-edit-mode-label") : null;
    if (label) {
      label.textContent = modeDisplayName(import_panel_state15.panelState.editingModeId);
    }
    if (picker) {
      applyModeAccentToElement(picker, import_panel_state15.panelState.editingModeId);
    }
    const editComposer = messagesEl ? messagesEl.querySelector(".msg-edit-composer") : null;
    if (editComposer) {
      applyModeAccentToElement(editComposer, import_panel_state15.panelState.editingModeId);
    }
    closeEditModeMenu();
  }
  __name(selectEditingMode, "selectEditingMode");
  function selectEditingModeFromEvent(event) {
    if (typeof event.button === "number" && event.button !== 0) {
      return false;
    }
    const option = event.target instanceof Element ? event.target.closest(".msg-edit-mode-menu .model-option") : null;
    if (!option || option.classList.contains("is-empty")) {
      return false;
    }
    const modeId = String(option.dataset.mode || "").trim();
    if (!modeId) {
      return false;
    }
    selectEditingMode(modeId);
    return true;
  }
  __name(selectEditingModeFromEvent, "selectEditingModeFromEvent");
  function getEditPlusPicker() {
    return messagesEl.querySelector(".msg-edit-plus");
  }
  __name(getEditPlusPicker, "getEditPlusPicker");
  function findEditPlusMenu(picker) {
    if (picker) {
      const nested = picker.querySelector(".msg-edit-plus-menu");
      if (nested) {
        return nested;
      }
    }
    return document.body.querySelector(":scope > .msg-edit-plus-menu");
  }
  __name(findEditPlusMenu, "findEditPlusMenu");
  function closeEditPlusMenu() {
    editPlusMenuOpen = false;
    const picker = getEditPlusPicker();
    const menu = findEditPlusMenu(picker);
    if (picker) {
      picker.classList.remove("is-open");
      const trigger = picker.querySelector(".msg-edit-plus-btn");
      if (trigger) {
        trigger.setAttribute("aria-expanded", "false");
      }
    }
    if (menu) {
      menu.hidden = true;
    }
    resetModelMenuPlacement(picker, menu);
  }
  __name(closeEditPlusMenu, "closeEditPlusMenu");
  function openEditPlusMenu() {
    const picker = getEditPlusPicker();
    if (!picker) {
      return;
    }
    closeMenu();
    closeModeMenu();
    closeReasonMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    closeEditReasonMenu();
    editPlusMenuOpen = true;
    const trigger = picker.querySelector(".msg-edit-plus-btn");
    const menu = findEditPlusMenu(picker);
    picker.classList.add("is-open");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "true");
    }
    if (menu) {
      menu.hidden = false;
      placeModelMenu(picker, menu, chatScreen);
    }
  }
  __name(openEditPlusMenu, "openEditPlusMenu");
  function toggleEditPlusMenu() {
    if (editPlusMenuOpen) {
      closeEditPlusMenu();
    } else {
      openEditPlusMenu();
    }
  }
  __name(toggleEditPlusMenu, "toggleEditPlusMenu");
  function getEditReasonPicker() {
    return messagesEl.querySelector(".msg-edit-reason-picker");
  }
  __name(getEditReasonPicker, "getEditReasonPicker");
  function findEditReasonMenu(picker) {
    if (picker) {
      const nested = picker.querySelector(".msg-edit-reason-menu");
      if (nested) {
        return nested;
      }
    }
    return document.body.querySelector(":scope > .msg-edit-reason-menu");
  }
  __name(findEditReasonMenu, "findEditReasonMenu");
  function updateEditReasonPickerUI() {
    const picker = getEditReasonPicker();
    if (!picker) {
      return;
    }
    const supported = modelSupportsReasoning(
      import_panel_state15.panelState.editingModelId || selectedModelId
    );
    picker.hidden = !supported;
    if (!supported) {
      closeEditReasonMenu();
      return;
    }
    const level = clampReasonLevel(import_panel_state15.panelState.editingReasoningEffort, import_panel_state15.panelState.editingModelId || selectedModelId) || defaultReasonForModel(import_panel_state15.panelState.editingModelId || selectedModelId);
    const label = picker.querySelector(".msg-edit-reason-label");
    const trigger = picker.querySelector(".msg-edit-reason-trigger");
    if (label) {
      label.textContent = reasonLevelLabel(level);
    }
    if (trigger) {
      trigger.title = `${t("intelligence")}: ${reasonLevelLabel(level)}`;
    }
  }
  __name(updateEditReasonPickerUI, "updateEditReasonPickerUI");
  function renderEditReasonMenu(menuEl) {
    if (!menuEl) {
      return;
    }
    menuEl.innerHTML = "";
    const editModelId = import_panel_state15.panelState.editingModelId || selectedModelId;
    const activeLevel = clampReasonLevel(import_panel_state15.panelState.editingReasoningEffort, editModelId);
    for (const level of reasonLevelsForModel(editModelId)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-option" + (level.id === activeLevel ? " is-active" : "");
      btn.setAttribute("role", "option");
      btn.dataset.reason = level.id;
      const label = document.createElement("span");
      label.className = "model-option-label";
      label.textContent = t(level.labelKey);
      btn.appendChild(label);
      if (level.id === activeLevel) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.innerHTML = CHECK_ICON;
        btn.appendChild(check);
      }
      menuEl.appendChild(btn);
    }
  }
  __name(renderEditReasonMenu, "renderEditReasonMenu");
  function closeEditReasonMenu() {
    editReasonMenuOpen = false;
    const picker = getEditReasonPicker();
    const menu = findEditReasonMenu(picker);
    if (picker) {
      picker.classList.remove("is-open");
      const trigger = picker.querySelector(".msg-edit-reason-trigger");
      if (trigger) {
        trigger.setAttribute("aria-expanded", "false");
      }
    }
    if (menu) {
      menu.hidden = true;
    }
    resetModelMenuPlacement(picker, menu);
  }
  __name(closeEditReasonMenu, "closeEditReasonMenu");
  function openEditReasonMenu() {
    const picker = getEditReasonPicker();
    if (!picker || /** @type {HTMLElement} */
    picker.hidden) {
      return;
    }
    closeMenu();
    closeModeMenu();
    closeReasonMenu();
    closeEditModelMenu();
    closeEditModeMenu();
    closeEditPlusMenu();
    editReasonMenuOpen = true;
    const trigger = picker.querySelector(".msg-edit-reason-trigger");
    const menu = findEditReasonMenu(picker);
    renderEditReasonMenu(menu);
    picker.classList.add("is-open");
    if (trigger) {
      trigger.setAttribute("aria-expanded", "true");
    }
    if (menu) {
      menu.hidden = false;
      placeModelMenu(picker, menu, chatScreen);
    }
  }
  __name(openEditReasonMenu, "openEditReasonMenu");
  function toggleEditReasonMenu() {
    if (editReasonMenuOpen) {
      closeEditReasonMenu();
    } else {
      openEditReasonMenu();
    }
  }
  __name(toggleEditReasonMenu, "toggleEditReasonMenu");
  function selectEditingReasoningEffort(id) {
    const next = normalizeReasonLevel(id);
    if (!modelSupportsReasoning(import_panel_state15.panelState.editingModelId || selectedModelId)) {
      import_panel_state15.panelState.editingReasoningEffort = "";
      updateEditReasonPickerUI();
      closeEditReasonMenu();
      return;
    }
    import_panel_state15.panelState.editingReasoningEffort = next || defaultReasonForModel(import_panel_state15.panelState.editingModelId || selectedModelId);
    updateEditReasonPickerUI();
    closeEditReasonMenu();
  }
  __name(selectEditingReasoningEffort, "selectEditingReasoningEffort");
  function refreshEditingAttachmentsPreview() {
    const composer = messagesEl.querySelector(".msg-edit-composer");
    if (!composer) {
      return;
    }
    composer.querySelectorAll(
      ".msg-attachments:not(.msg-edit-attach-preview)"
    ).forEach((el) => el.remove());
    let container = composer.querySelector(
      ".msg-attachments.msg-edit-attach-preview"
    );
    if (!import_panel_state15.panelState.editingAttachments.length) {
      if (container) {
        container.remove();
      }
      return;
    }
    if (!container) {
      container = document.createElement("div");
      container.className = "msg-attachments msg-edit-attach-preview";
      const textarea = composer.querySelector(".msg-edit-input");
      if (textarea) {
        composer.insertBefore(container, textarea);
      } else {
        composer.prepend(container);
      }
    }
    container.innerHTML = import_panel_state15.panelState.editingAttachments.map((att) => {
      const full = String(att.path || att.name || "file");
      const title = (0, import_markdown_prep13.escapeHtml)(full);
      const src = attachmentPreviewSrc(att);
      const remove = `<button type="button" class="attach-chip-remove" data-id="${(0, import_markdown_prep13.escapeHtml)(
        att.id
      )}" title="${t("remove")}" aria-label="${t("remove")}"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>`;
      if (attachmentLooksLikeImage(att) && src) {
        return `<div class="attach-chip attach-chip-image" data-id="${(0, import_markdown_prep13.escapeHtml)(
          att.id
        )}" title="${title}"><img class="attach-thumb" src="${src}" alt="" decoding="sync" /><span class="msg-attach-image-badge" aria-hidden="true"><span class="material-symbols-outlined">image</span></span>` + remove + `</div>`;
      }
      return renderFileTypeChip(att, "attach-chip", remove);
    }).join("");
  }
  __name(refreshEditingAttachmentsPreview, "refreshEditingAttachmentsPreview");
  function mergeEditingAttachments(list) {
    if (!Array.isArray(list) || !list.length) {
      return;
    }
    let changed = false;
    for (const item of list) {
      if (import_panel_state15.panelState.editingAttachments.length >= MAX_PENDING_ATTACHMENTS) {
        break;
      }
      const id = item.id || `local_${Date.now()}_${cryptoToken(7)}`;
      if (import_panel_state15.panelState.editingAttachments.some((a) => a.id === id)) {
        continue;
      }
      const kind = attachmentLooksLikeImage(item) ? "image" : item.kind || "file";
      import_panel_state15.panelState.editingAttachments.push({
        id,
        kind,
        name: item.name || "file",
        mime: item.mime || "application/octet-stream",
        path: item.path,
        storageKey: item.storageKey,
        size: item.size,
        dataBase64: item.dataBase64,
        previewDataUrl: item.previewDataUrl
      });
      changed = true;
    }
    if (changed) {
      refreshEditingAttachmentsPreview();
    }
  }
  __name(mergeEditingAttachments, "mergeEditingAttachments");
  function removeEditingAttachment(id) {
    const before = import_panel_state15.panelState.editingAttachments.length;
    import_panel_state15.panelState.editingAttachments = import_panel_state15.panelState.editingAttachments.filter((a) => a.id !== id);
    if (import_panel_state15.panelState.editingAttachments.length !== before) {
      refreshEditingAttachmentsPreview();
    }
  }
  __name(removeEditingAttachment, "removeEditingAttachment");
  function selectEditingReasonFromEvent(event) {
    if (typeof event.button === "number" && event.button !== 0) {
      return false;
    }
    const option = event.target instanceof Element ? event.target.closest(".msg-edit-reason-menu .model-option") : null;
    if (!option) {
      return false;
    }
    selectEditingReasoningEffort(String(option.dataset.reason || ""));
    return true;
  }
  __name(selectEditingReasonFromEvent, "selectEditingReasonFromEvent");
  function selectEditPlusItemFromEvent(event) {
    if (typeof event.button === "number" && event.button !== 0) {
      return false;
    }
    const item = event.target instanceof Element ? event.target.closest(".msg-edit-plus-menu .composer-plus-item") : null;
    if (!item || item.disabled || item.classList.contains("is-disabled")) {
      return false;
    }
    const action = item.getAttribute("data-action");
    closeEditPlusMenu();
    if (action === "file") {
      import_panel_state15.panelState.pickAttachmentsForEdit = true;
      host.postMessage({ type: "pickAttachments" });
    }
    return true;
  }
  __name(selectEditPlusItemFromEvent, "selectEditPlusItemFromEvent");
  function removeRegenerateButtons() {
    const btns = messagesEl.querySelectorAll(".msg-regenerate");
    btns.forEach((b) => b.remove());
  }
  __name(removeRegenerateButtons, "removeRegenerateButtons");
  function branchButtonHtml(index) {
    return `<button type="button" class="icon-btn msg-branch" data-index="${index}" title="${t("branch")}" aria-label="${t("branch")}">` + BRANCH_ICON + `</button>`;
  }
  __name(branchButtonHtml, "branchButtonHtml");
  function copyAssistantFromButton(btn) {
    const wrap = btn.closest(".msg-wrap-assistant");
    const msg = wrap?.querySelector(".msg.assistant");
    const raw = String(msg?.dataset.raw || msg?.querySelector(".msg-body")?.innerText || "").trim();
    if (!raw) {
      return;
    }
    const done = /* @__PURE__ */ __name(() => showCopyToast(t("copied")), "done");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(raw).then(done).catch(() => {
        host.postMessage({ type: "copyText", text: raw });
      });
      return;
    }
    host.postMessage({ type: "copyText", text: raw });
  }
  __name(copyAssistantFromButton, "copyAssistantFromButton");
  function assistantActionsHtml(index, showRegen) {
    const copyHtml = `<button type="button" class="icon-btn msg-copy" data-index="${index}" title="${t("copy")}" aria-label="${t("copy")}">` + COPY_ICON + `</button>`;
    const branchHtml = Number.isInteger(index) ? branchButtonHtml(index) : "";
    const regenHtml = showRegen ? `<button type="button" class="icon-btn msg-regenerate" title="${t("regenerateLast")}" aria-label="${t("regenerateLast")}">` + REGENERATE_ICON + `</button>` : "";
    return copyHtml + branchHtml + regenHtml;
  }
  __name(assistantActionsHtml, "assistantActionsHtml");
  function ensureRegenerateButton() {
    removeRegenerateButtons();
    if (!canRegenerate) {
      return;
    }
    const all = messagesEl.querySelectorAll(".msg.assistant");
    const last = all.length ? all[all.length - 1] : null;
    if (!last) {
      return;
    }
    const index = Number(
      /** @type {HTMLElement} */
      last.dataset.index
    );
    const actionsHtml = assistantActionsHtml(index, true);
    const parent = last.parentElement;
    if (parent && parent.classList.contains("msg-wrap-assistant")) {
      let actions2 = parent.querySelector(".msg-actions");
      if (!actions2) {
        actions2 = document.createElement("div");
        actions2.className = "msg-actions";
        parent.appendChild(actions2);
      }
      actions2.innerHTML = actionsHtml;
      return;
    }
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    actions.innerHTML = actionsHtml;
    const wrap = document.createElement("div");
    wrap.className = "msg-wrap msg-wrap-assistant";
    (parent || messagesEl).insertBefore(wrap, last);
    wrap.appendChild(last);
    wrap.appendChild(actions);
  }
  __name(ensureRegenerateButton, "ensureRegenerateButton");
  function renderChatBranches(list) {
    chatBranches = Array.isArray(list) ? list : [];
    if (!chatBranchesEl) {
      return;
    }
    if (chatBranches.length < 2) {
      chatBranchesEl.hidden = true;
      chatBranchesEl.innerHTML = "";
      forceHarborUiRepaint();
      return;
    }
    chatBranchesEl.hidden = false;
    chatBranchesEl.innerHTML = chatBranches.map((b) => {
      const active = b.active ? " is-active" : "";
      const selected = b.active ? "true" : "false";
      const closeBtn = b.canDelete ? `<button type="button" class="chat-branch-close" data-chat-id="${(0, import_markdown_prep13.escapeHtml)(
        b.id || ""
      )}" title="${t("deleteBranch")}" aria-label="${t("deleteBranch")}"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>` : "";
      return `<div class="chat-branch-item${active}" role="presentation"><button type="button" class="chat-branch-pill${active}" role="tab" aria-selected="${selected}" data-chat-id="${(0, import_markdown_prep13.escapeHtml)(
        b.id || ""
      )}" title="${(0, import_markdown_prep13.escapeHtml)(b.label || t("branchDefault"))}">` + (0, import_markdown_prep13.escapeHtml)(b.label || t("branchDefault")) + `</button>` + closeBtn + `</div>`;
    }).join("");
    forceHarborUiRepaint();
  }
  __name(renderChatBranches, "renderChatBranches");
  function formatTokenCount(n) {
    const value = Math.max(0, Math.round(Number(n) || 0));
    if (value >= 1e6) {
      return `${(value / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    }
    if (value >= 1e4) {
      return `${Math.round(value / 1e3)}k`;
    }
    if (value >= 1e3) {
      return `${(value / 1e3).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(value);
  }
  __name(formatTokenCount, "formatTokenCount");
  function contextPct(used, max) {
    const u = Math.max(0, Number(used) || 0);
    const m = Math.max(1, Number(max) || 128e3);
    return Math.min(1, u / m);
  }
  __name(contextPct, "contextPct");
  function setContextUsage(used, max, totals) {
    if (!contextRingEl || !contextRingValueEl) {
      return;
    }
    contextUsed = Math.max(0, Number(used) || 0);
    contextMax = Math.max(1, Number(max) || 128e3);
    if (totals && typeof totals === "object") {
      if (typeof totals.totalInputTokens === "number") {
        totalInputTokens = Math.max(0, totals.totalInputTokens);
      }
      if (typeof totals.totalOutputTokens === "number") {
        totalOutputTokens = Math.max(0, totals.totalOutputTokens);
      }
      if (typeof totals.totalCacheReadTokens === "number") {
        totalCacheReadTokens = Math.max(0, totals.totalCacheReadTokens);
      }
      if (typeof totals.totalCacheWriteTokens === "number") {
        totalCacheWriteTokens = Math.max(0, totals.totalCacheWriteTokens);
      }
      if (typeof totals.lastPromptTokens === "number") {
        lastPromptTokens = Math.max(0, totals.lastPromptTokens);
      }
      if (typeof totals.lastCacheReadTokens === "number") {
        lastCacheReadTokens = Math.max(0, totals.lastCacheReadTokens);
      }
    }
    const pct = contextPct(contextUsed, contextMax);
    const filled = Math.max(pct > 0 ? 1.5 : 0, Math.round(pct * 1e3) / 10);
    const pctLabel = Math.round(pct * 100);
    contextRingValueEl.setAttribute(
      "stroke-dasharray",
      `${filled} ${100 - filled}`
    );
    contextRingEl.classList.toggle("is-warn", pct >= 0.7 && pct < 0.9);
    contextRingEl.classList.toggle("is-danger", pct >= 0.9);
    let pctEl = contextRingEl.querySelector(".context-pct");
    if (!pctEl) {
      pctEl = document.createElement("span");
      pctEl.className = "context-pct";
      pctEl.setAttribute("aria-hidden", "true");
      contextRingEl.insertBefore(pctEl, contextRingEl.firstChild);
    }
    const showPct = pct >= 0.5;
    pctEl.hidden = !showPct;
    pctEl.textContent = showPct ? `${pctLabel}%` : "";
    contextRingEl.classList.toggle("has-pct", showPct);
    const usedLabel = formatTokenCount(contextUsed);
    const maxLabel = formatTokenCount(contextMax);
    const tip = buildContextRingTip(usedLabel, maxLabel, pctLabel);
    contextRingEl.setAttribute(
      "aria-label",
      `Context: ${tip.replace(/\n/g, " \xB7 ")}`
    );
    contextRingEl.hidden = false;
    if (import_panel_state15.panelState.stickToBottom) {
      scrollToBottom();
    }
  }
  __name(setContextUsage, "setContextUsage");
  function buildLastRequestTip() {
    if (lastPromptTokens <= 0) {
      return "";
    }
    const cached = Math.min(lastCacheReadTokens, lastPromptTokens);
    const pct = Math.round(cached / lastPromptTokens * 100);
    return `last request ${formatTokenCount(lastPromptTokens)} \xB7 cached ${formatTokenCount(cached)} (${pct}%)`;
  }
  __name(buildLastRequestTip, "buildLastRequestTip");
  function buildContextRingTip(usedLabel, maxLabel, pctLabel) {
    const lines = [`${usedLabel} / ${maxLabel} \xB7 ${pctLabel}%`];
    const lastRequest = buildLastRequestTip();
    if (lastRequest) {
      lines.push(lastRequest);
    }
    const hasTotals = totalInputTokens > 0 || totalOutputTokens > 0;
    if (!hasTotals) {
      return lines.join("\n");
    }
    const inLabel = formatTokenCount(totalInputTokens);
    const outLabel = formatTokenCount(totalOutputTokens);
    const parts = [`in ${inLabel}`, `out ${outLabel}`];
    if (totalCacheReadTokens > 0 || totalCacheWriteTokens > 0) {
      const cacheRead = formatTokenCount(totalCacheReadTokens);
      const cacheWrite = formatTokenCount(totalCacheWriteTokens);
      parts.push(`cache read ${cacheRead}`, `cache write ${cacheWrite}`);
    }
    lines.push(`chat total: ${parts.join(" / ")}`);
    return lines.join("\n");
  }
  __name(buildContextRingTip, "buildContextRingTip");

  // media/src/panel/06-jetbrains-polyfills.js
  var import_panel_state16 = __toESM(require_panel_state());
  var harborEditPickerOpenedAt = 0;
  function harborHostAvailable() {
    return Boolean(
      typeof globalThis !== "undefined" && globalThis.__harborHost
    );
  }
  __name(harborHostAvailable, "harborHostAvailable");
  function applyJetBrainsSettingsVisibility() {
    if (!harborHostAvailable()) {
      return;
    }
    document.documentElement.setAttribute("data-harbor-host", "jetbrains");
  }
  __name(applyJetBrainsSettingsVisibility, "applyJetBrainsSettingsVisibility");
  function installJetBrainsChromeUx() {
    if (!harborHostAvailable()) {
      return;
    }
    let lastCursor = "";
    let tipTimer = 0;
    let tipEl = document.getElementById("harborJcefTip");
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.id = "harborJcefTip";
      tipEl.setAttribute("role", "tooltip");
      tipEl.hidden = true;
      document.body.appendChild(tipEl);
    }
    function resolveCursor(el) {
      let node = el;
      while (node && node.nodeType === 1) {
        const value = window.getComputedStyle(node).cursor;
        if (value && value !== "auto") {
          return value;
        }
        node = node.parentElement;
      }
      return "default";
    }
    __name(resolveCursor, "resolveCursor");
    function resolveTitle(el) {
      const titled = el && el.closest ? el.closest("[title]") : null;
      if (!titled) {
        return "";
      }
      return String(titled.getAttribute("title") || "").trim();
    }
    __name(resolveTitle, "resolveTitle");
    function hideTip() {
      if (tipTimer) {
        clearTimeout(tipTimer);
        tipTimer = 0;
      }
      tipEl.hidden = true;
      tipEl.textContent = "";
    }
    __name(hideTip, "hideTip");
    function placeTip(x, y) {
      const pad = 12;
      const rect = tipEl.getBoundingClientRect();
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      let left = x + pad;
      let top = y + 18;
      if (left + rect.width > vw - 4) {
        left = Math.max(4, x - rect.width - pad);
      }
      if (top + rect.height > vh - 4) {
        top = Math.max(4, y - rect.height - 8);
      }
      tipEl.style.left = `${Math.round(left)}px`;
      tipEl.style.top = `${Math.round(top)}px`;
    }
    __name(placeTip, "placeTip");
    function showTip(text, x, y) {
      if (!text) {
        hideTip();
        return;
      }
      if (tipTimer) {
        clearTimeout(tipTimer);
      }
      tipTimer = window.setTimeout(() => {
        tipTimer = 0;
        tipEl.textContent = text;
        tipEl.hidden = false;
        placeTip(x, y);
        requestAnimationFrame(() => placeTip(x, y));
      }, 450);
    }
    __name(showTip, "showTip");
    function publishCursor(cursor) {
      if (cursor === lastCursor) {
        return;
      }
      lastCursor = cursor;
      try {
        host.postMessage({ type: "jcefChrome", cursor });
      } catch {
      }
    }
    __name(publishCursor, "publishCursor");
    let raf = 0;
    let pending = null;
    function onPointer(event) {
      const el = event.target && event.target.nodeType === 1 ? event.target : document.elementFromPoint(event.clientX, event.clientY);
      if (!el) {
        return;
      }
      const cursor = resolveCursor(el);
      const title = resolveTitle(el);
      const x = event.clientX;
      const y = event.clientY;
      pending = { cursor, title, x, y };
      if (raf) {
        return;
      }
      raf = requestAnimationFrame(() => {
        raf = 0;
        const next = pending;
        pending = null;
        if (!next) {
          return;
        }
        publishCursor(next.cursor);
        if (next.title) {
          if (tipEl.hidden || tipEl.textContent !== next.title) {
            showTip(next.title, next.x, next.y);
          } else {
            placeTip(next.x, next.y);
          }
        } else {
          hideTip();
        }
      });
    }
    __name(onPointer, "onPointer");
    document.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerdown", hideTip, { passive: true });
    document.addEventListener(
      "pointerleave",
      () => {
        hideTip();
        publishCursor("default");
      },
      { passive: true }
    );
  }
  __name(installJetBrainsChromeUx, "installJetBrainsChromeUx");
  function forceHarborUiRepaint() {
    if (!harborHostAvailable()) {
      return;
    }
    const root = document.documentElement;
    root.classList.add("harbor-force-paint");
    void (attachPreviewEl && attachPreviewEl.offsetHeight);
    void (selectionPreviewEl && selectionPreviewEl.offsetHeight);
    void root.offsetHeight;
    requestAnimationFrame(() => {
      root.classList.remove("harbor-force-paint");
      void document.body.offsetHeight;
      try {
        host.postMessage({ type: "uiRepaint" });
      } catch {
      }
    });
  }
  __name(forceHarborUiRepaint, "forceHarborUiRepaint");
  function installHarborSelectPolyfill() {
    let activePicker = null;
    let nativeMenuEl = null;
    let nativeSelect = null;
    let pointerHandled = false;
    let suppressDismiss = false;
    const pickerMenus = /* @__PURE__ */ new WeakMap();
    function armDismissGuard() {
      suppressDismiss = true;
      const clear = /* @__PURE__ */ __name(() => {
        suppressDismiss = false;
        document.removeEventListener("pointerup", clear, true);
        document.removeEventListener("mouseup", clear, true);
      }, "clear");
      document.addEventListener("pointerup", clear, true);
      document.addEventListener("mouseup", clear, true);
      setTimeout(clear, 400);
    }
    __name(armDismissGuard, "armDismissGuard");
    function demoteFieldLabel(select) {
      const field = select.closest("label.settings-field");
      if (!field || field.tagName !== "LABEL") {
        return;
      }
      const div = document.createElement("div");
      div.className = field.className;
      Array.from(field.attributes).forEach((attr) => {
        if (attr.name === "class" || attr.name === "for") {
          return;
        }
        div.setAttribute(attr.name, attr.value);
      });
      while (field.firstChild) {
        div.appendChild(field.firstChild);
      }
      field.replaceWith(div);
    }
    __name(demoteFieldLabel, "demoteFieldLabel");
    const valueDesc = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value"
    );
    const indexDesc = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "selectedIndex"
    );
    function selectedOptionLabel(select) {
      const opt = select && select.options && select.options[select.selectedIndex] || null;
      if (!opt) {
        return "";
      }
      return String(opt.label || opt.textContent || opt.value || "").trim();
    }
    __name(selectedOptionLabel, "selectedOptionLabel");
    function syncPicker(select) {
      const picker = select && select.closest(".settings-select-picker");
      if (!picker) {
        return;
      }
      const trigger = picker.querySelector(".model-trigger");
      const label = picker.querySelector(".model-label");
      if (label) {
        label.textContent = selectedOptionLabel(select) || "\xA0";
      }
      if (trigger) {
        trigger.disabled = Boolean(select.disabled);
        trigger.title = selectedOptionLabel(select);
      }
      if (select.disabled && picker.classList.contains("is-open")) {
        closePicker(picker);
      }
    }
    __name(syncPicker, "syncPicker");
    function patchSelectAccessors(select) {
      if (!valueDesc || !valueDesc.get || !valueDesc.set) {
        return;
      }
      Object.defineProperty(select, "value", {
        configurable: true,
        enumerable: true,
        get() {
          return valueDesc.get.call(this);
        },
        set(next) {
          valueDesc.set.call(this, next);
          syncPicker(this);
        }
      });
      if (indexDesc && indexDesc.get && indexDesc.set) {
        Object.defineProperty(select, "selectedIndex", {
          configurable: true,
          enumerable: true,
          get() {
            return indexDesc.get.call(this);
          },
          set(next) {
            indexDesc.set.call(this, next);
            syncPicker(this);
          }
        });
      }
    }
    __name(patchSelectAccessors, "patchSelectAccessors");
    function applySelectValue(select, value) {
      if (!select) {
        return;
      }
      const previous = select.value;
      const wanted = value == null ? "" : String(value);
      select.value = wanted;
      if (select.value !== previous || wanted !== previous) {
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    __name(applySelectValue, "applySelectValue");
    function menuForPicker(picker) {
      if (!picker) {
        return null;
      }
      return pickerMenus.get(picker) || picker.querySelector(".settings-select-menu");
    }
    __name(menuForPicker, "menuForPicker");
    function closePicker(picker) {
      if (!picker) {
        return;
      }
      const trigger = picker.querySelector(".model-trigger");
      const menu = menuForPicker(picker);
      picker.classList.remove("is-open");
      if (trigger) {
        trigger.setAttribute("aria-expanded", "false");
      }
      if (menu) {
        menu.hidden = true;
        if (typeof resetModelMenuPlacement === "function") {
          resetModelMenuPlacement(picker, menu);
        }
      }
      if (activePicker === picker) {
        activePicker = null;
      }
    }
    __name(closePicker, "closePicker");
    function closeActivePicker() {
      if (activePicker) {
        closePicker(activePicker);
      }
      closeNativeHarborSelectMenu();
    }
    __name(closeActivePicker, "closeActivePicker");
    function fillPickerMenu(select, menu) {
      menu.innerHTML = "";
      const options = Array.from(select.options || []);
      for (const opt of options) {
        if (opt.hidden || opt.disabled && opt.hidden) {
          continue;
        }
        const btn = document.createElement("button");
        btn.type = "button";
        const isActive = opt.selected || opt.value === select.value;
        btn.className = "model-option" + (isActive ? " is-active" : "");
        btn.setAttribute("role", "option");
        btn.setAttribute("data-harbor-value", opt.value);
        btn.dataset.value = opt.value;
        if (opt.disabled) {
          btn.disabled = true;
        }
        if (isActive) {
          btn.setAttribute("aria-selected", "true");
        }
        const label = document.createElement("span");
        label.className = "model-option-label";
        label.textContent = opt.label || opt.textContent || opt.value || "";
        btn.appendChild(label);
        if (isActive) {
          const check = document.createElement("span");
          check.className = "model-check";
          check.innerHTML = CHECK_ICON;
          btn.appendChild(check);
        }
        menu.appendChild(btn);
      }
    }
    __name(fillPickerMenu, "fillPickerMenu");
    function placeSettingsMenu(picker, menu, trigger) {
      if (typeof placeModelMenu !== "function" || !picker || !menu || !trigger) {
        return;
      }
      placeModelMenu(picker, menu, document.documentElement);
    }
    __name(placeSettingsMenu, "placeSettingsMenu");
    function openPicker(picker) {
      const select = picker.querySelector("select");
      const trigger = picker.querySelector(".model-trigger");
      const menu = menuForPicker(picker);
      if (!select || !trigger || !menu || select.disabled) {
        return;
      }
      if (activePicker && activePicker !== picker) {
        closePicker(activePicker);
      }
      fillPickerMenu(select, menu);
      picker.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      menu.hidden = false;
      activePicker = picker;
      armDismissGuard();
      placeSettingsMenu(picker, menu, trigger);
      forceHarborUiRepaint();
    }
    __name(openPicker, "openPicker");
    function togglePicker(picker) {
      if (!picker) {
        return;
      }
      if (picker.classList.contains("is-open")) {
        closePicker(picker);
      } else {
        openPicker(picker);
      }
    }
    __name(togglePicker, "togglePicker");
    function wrapSelect(select) {
      if (!select || select.closest(".settings-select-picker")) {
        return;
      }
      demoteFieldLabel(select);
      const picker = document.createElement("div");
      picker.className = "model-picker settings-select-picker";
      picker.dataset.selectId = select.id || `select-${cryptoToken(9)}`;
      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "model-trigger";
      trigger.setAttribute("aria-haspopup", "listbox");
      trigger.setAttribute("aria-expanded", "false");
      const field = select.closest(".settings-field");
      const fieldLabel = field && field.querySelector(".settings-label");
      if (fieldLabel && fieldLabel.textContent) {
        trigger.setAttribute("aria-label", fieldLabel.textContent.trim());
      }
      const label = document.createElement("span");
      label.className = "model-label";
      const chevron = document.createElement("span");
      chevron.className = "material-symbols-outlined model-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "expand_more";
      trigger.appendChild(label);
      trigger.appendChild(chevron);
      const menu = document.createElement("div");
      menu.className = "model-menu settings-select-menu";
      menu.setAttribute("role", "listbox");
      menu.dataset.selectId = picker.dataset.selectId;
      menu.hidden = true;
      select.classList.add("settings-select-native");
      select.setAttribute("tabindex", "-1");
      select.setAttribute("aria-hidden", "true");
      const parent = select.parentNode;
      parent.insertBefore(picker, select);
      picker.appendChild(trigger);
      picker.appendChild(select);
      picker.appendChild(menu);
      pickerMenus.set(picker, menu);
      patchSelectAccessors(select);
      syncPicker(select);
      const observer = new MutationObserver(() => {
        syncPicker(select);
        if (picker.classList.contains("is-open")) {
          const liveMenu = menuForPicker(picker);
          if (liveMenu) {
            fillPickerMenu(select, liveMenu);
            placeSettingsMenu(picker, liveMenu, trigger);
          }
        }
      });
      observer.observe(select, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "hidden"],
        characterData: true
      });
      select.addEventListener("change", () => syncPicker(select));
      let triggerPointerHandled = false;
      trigger.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) {
          return;
        }
        triggerPointerHandled = true;
        event.preventDefault();
        event.stopPropagation();
        togglePicker(picker);
        setTimeout(() => {
          triggerPointerHandled = false;
        }, 0);
      });
      trigger.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (triggerPointerHandled || event.button !== 0) {
          return;
        }
        togglePicker(picker);
      });
      trigger.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      trigger.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
          event.preventDefault();
          openPicker(picker);
        } else if (event.key === "Escape" && picker.classList.contains("is-open")) {
          event.preventDefault();
          closePicker(picker);
        }
      });
      const onMenuOption = /* @__PURE__ */ __name((event) => {
        const option = event.target && event.target.closest ? event.target.closest(".model-option") : null;
        if (!option || !menu.contains(option) || option.disabled) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const value = option.getAttribute("data-harbor-value") != null ? option.getAttribute("data-harbor-value") : option.dataset.value !== void 0 ? option.dataset.value : "";
        applySelectValue(select, value);
        closePicker(picker);
        forceHarborUiRepaint();
      }, "onMenuOption");
      menu.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
        onMenuOption(event);
      });
      menu.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      menu.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    __name(wrapSelect, "wrapSelect");
    document.querySelectorAll("select.settings-input").forEach(wrapSelect);
    function closeNativeHarborSelectMenu() {
      if (nativeMenuEl) {
        nativeMenuEl.remove();
        nativeMenuEl = null;
      }
      if (nativeSelect) {
        nativeSelect.classList.remove("harbor-select-open");
      }
      nativeSelect = null;
    }
    __name(closeNativeHarborSelectMenu, "closeNativeHarborSelectMenu");
    function openNativeHarborSelectMenu(select) {
      closeNativeHarborSelectMenu();
      if (!select || select.disabled) {
        return;
      }
      nativeSelect = select;
      select.classList.add("harbor-select-open");
      nativeMenuEl = document.createElement("div");
      nativeMenuEl.className = "harbor-select-menu";
      nativeMenuEl.setAttribute("role", "listbox");
      const options = Array.from(select.options || []);
      for (const opt of options) {
        if (opt.disabled && opt.hidden) {
          continue;
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "harbor-select-option";
        btn.setAttribute("role", "option");
        btn.setAttribute("data-harbor-value", opt.value);
        btn.dataset.value = opt.value;
        if (opt.selected || opt.value === select.value) {
          btn.classList.add("is-selected");
          btn.setAttribute("aria-selected", "true");
        }
        btn.textContent = opt.label || opt.textContent || opt.value || "";
        nativeMenuEl.appendChild(btn);
      }
      document.body.appendChild(nativeMenuEl);
      const rect = select.getBoundingClientRect();
      const maxH = Math.min(280, Math.max(120, window.innerHeight - 24));
      nativeMenuEl.style.maxHeight = `${maxH}px`;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const openUp = spaceBelow < 140 && spaceAbove > spaceBelow;
      const width = Math.max(rect.width, 180);
      nativeMenuEl.style.minWidth = `${Math.min(width, window.innerWidth - 16)}px`;
      nativeMenuEl.style.left = `${Math.max(
        8,
        Math.min(rect.left, window.innerWidth - width - 8)
      )}px`;
      if (openUp) {
        nativeMenuEl.classList.add("opens-up");
        nativeMenuEl.style.bottom = `${Math.max(
          8,
          window.innerHeight - rect.top + 4
        )}px`;
        nativeMenuEl.style.top = "auto";
      } else {
        nativeMenuEl.style.top = `${Math.min(
          rect.bottom + 4,
          window.innerHeight - 40
        )}px`;
        nativeMenuEl.style.bottom = "auto";
      }
      forceHarborUiRepaint();
    }
    __name(openNativeHarborSelectMenu, "openNativeHarborSelectMenu");
    const onPointer = /* @__PURE__ */ __name((event) => {
      const target = event.target;
      if (!target || !target.closest) {
        return;
      }
      const pickerOption = target.closest(
        ".settings-select-menu .model-option"
      );
      if (pickerOption) {
        return;
      }
      if (target.closest(".settings-select-menu")) {
        event.stopPropagation();
        return;
      }
      if (target.closest(".settings-select-picker .model-trigger")) {
        return;
      }
      if (target.closest(".settings-field > .settings-label")) {
        return;
      }
      const nativeOption = target.closest(".harbor-select-option");
      if (nativeOption && nativeMenuEl && nativeMenuEl.contains(nativeOption)) {
        event.preventDefault();
        event.stopPropagation();
        const select = nativeSelect;
        const value = nativeOption.getAttribute("data-harbor-value") != null ? nativeOption.getAttribute("data-harbor-value") : nativeOption.dataset.value !== void 0 ? nativeOption.dataset.value : "";
        applySelectValue(select, value);
        closeNativeHarborSelectMenu();
        forceHarborUiRepaint();
        return;
      }
      if (nativeMenuEl && nativeMenuEl.contains(target)) {
        event.stopPropagation();
        return;
      }
      const pathSelect = target.closest("select");
      if (pathSelect && harborHostAvailable() && !pathSelect.closest(".settings-select-picker")) {
        event.preventDefault();
        event.stopPropagation();
        if (nativeSelect === pathSelect && nativeMenuEl) {
          closeNativeHarborSelectMenu();
        } else {
          closeActivePicker();
          openNativeHarborSelectMenu(pathSelect);
        }
        return;
      }
      if (!suppressDismiss && activePicker && !target.closest(".settings-select-picker")) {
        closePicker(activePicker);
      }
      if (nativeMenuEl) {
        closeNativeHarborSelectMenu();
      }
    }, "onPointer");
    document.addEventListener(
      "pointerdown",
      (event) => {
        pointerHandled = true;
        onPointer(event);
        setTimeout(() => {
          pointerHandled = false;
        }, 0);
      },
      true
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        if (pointerHandled) {
          return;
        }
        onPointer(event);
      },
      true
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          closeActivePicker();
          return;
        }
        const el = document.activeElement;
        if (harborHostAvailable() && el && el.tagName === "SELECT" && !el.closest(".settings-select-picker") && (event.key === "Enter" || event.key === " " || event.key === "ArrowDown")) {
          event.preventDefault();
          openNativeHarborSelectMenu(el);
        }
      },
      true
    );
    window.addEventListener("resize", closeActivePicker);
    document.addEventListener(
      "scroll",
      (event) => {
        if (suppressDismiss || !activePicker && !nativeMenuEl) {
          return;
        }
        const scrolled = event.target;
        if (nativeMenuEl && (scrolled === nativeMenuEl || nativeMenuEl.contains(scrolled))) {
          return;
        }
        if (activePicker) {
          const menu = menuForPicker(activePicker);
          if (menu && (scrolled === menu || menu.contains(scrolled))) {
            return;
          }
        }
        closeActivePicker();
      },
      true
    );
  }
  __name(installHarborSelectPolyfill, "installHarborSelectPolyfill");
  function installHarborClickPolyfill() {
    if (!harborHostAvailable()) {
      return;
    }
    const SELECTOR = "#sendBtn, .msg-edit-save, .msg-regenerate, .msg-copy, .msg-branch, .msg-edit-mode-trigger, .msg-edit-model-trigger, .msg-edit-plus-btn, .msg-edit-reason-trigger, .composer-plan-build, .proposed-plan-build, .proposed-plan-continue";
    const POINTER_ACTION_SELECTOR = ".msg-edit-mode-trigger, .msg-edit-model-trigger, .msg-edit-plus-btn, .msg-edit-reason-trigger, .msg-edit-save, .msg-regenerate, .msg-copy, .msg-branch, .composer-plan-build, #sendBtn";
    let downEl = null;
    let clickSeen = false;
    function runPointerAction(el) {
      if (!el || el.disabled) {
        return false;
      }
      if (el.classList.contains("msg-edit-mode-trigger")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        harborEditPickerOpenedAt = Date.now();
        toggleEditModeMenu();
        return true;
      }
      if (el.classList.contains("msg-edit-model-trigger")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        harborEditPickerOpenedAt = Date.now();
        toggleEditModelMenu();
        return true;
      }
      if (el.classList.contains("msg-edit-plus-btn")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        harborEditPickerOpenedAt = Date.now();
        toggleEditPlusMenu();
        return true;
      }
      if (el.classList.contains("msg-edit-reason-trigger")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        harborEditPickerOpenedAt = Date.now();
        toggleEditReasonMenu();
        return true;
      }
      if (el.classList.contains("msg-edit-save")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        import_panel_state16.panelState.harborEditSaveAt = Date.now();
        submitEditedUserMessage();
        return true;
      }
      if (el.classList.contains("msg-copy")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        copyAssistantFromButton(el);
        return true;
      }
      if (el.classList.contains("msg-regenerate")) {
        if (!messagesEl || !messagesEl.contains(el) || !canRegenerate) {
          return false;
        }
        import_panel_state16.panelState.harborEditSaveAt = Date.now();
        pinChatToBottom();
        setBusy(true, { restartRun: true });
        host.postMessage({
          type: "regenerate",
          agentMode: import_panel_state16.panelState.agentMode,
          reasoningEffort: selectedReasoningEffort || void 0
        });
        return true;
      }
      if (el.classList.contains("msg-branch")) {
        if (!messagesEl || !messagesEl.contains(el)) {
          return false;
        }
        const index = Number(el.dataset.index);
        if (!Number.isInteger(index) || index < 0) {
          return false;
        }
        import_panel_state16.panelState.harborEditSaveAt = Date.now();
        host.postMessage({ type: "branchFromMessage", messageIndex: index });
        return true;
      }
      if (el.classList.contains("composer-plan-build") || el.id === "sendBtn") {
        try {
          el.click();
        } catch {
        }
        return true;
      }
      return false;
    }
    __name(runPointerAction, "runPointerAction");
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0) {
          return;
        }
        const actionEl = event.target && event.target.closest ? event.target.closest(POINTER_ACTION_SELECTOR) : null;
        if (actionEl && runPointerAction(actionEl)) {
          event.preventDefault();
          event.stopPropagation();
          downEl = null;
          clickSeen = true;
          forceHarborUiRepaint();
          setTimeout(forceHarborUiRepaint, 32);
          setTimeout(forceHarborUiRepaint, 120);
          return;
        }
        const el = event.target && event.target.closest ? event.target.closest(SELECTOR) : null;
        downEl = el && !el.disabled ? el : null;
        clickSeen = false;
      },
      true
    );
    document.addEventListener(
      "click",
      () => {
        if (downEl) {
          clickSeen = true;
        }
      },
      true
    );
    document.addEventListener(
      "pointerup",
      (event) => {
        if (event.button !== 0 || !downEl) {
          downEl = null;
          return;
        }
        const start = downEl;
        downEl = null;
        const el = event.target && event.target.closest ? event.target.closest(SELECTOR) : null;
        if (!el || el !== start && !start.contains(el) && !el.contains(start)) {
          return;
        }
        if (el.matches(POINTER_ACTION_SELECTOR)) {
          return;
        }
        window.setTimeout(() => {
          if (clickSeen) {
            return;
          }
          try {
            el.click();
          } catch {
          }
          forceHarborUiRepaint();
        }, 40);
      },
      true
    );
  }
  __name(installHarborClickPolyfill, "installHarborClickPolyfill");
  function init06JetbrainsPolyfills() {
    applyJetBrainsSettingsVisibility();
    installJetBrainsChromeUx();
    installHarborSelectPolyfill();
  }
  __name(init06JetbrainsPolyfills, "init06JetbrainsPolyfills");

  // media/src/panel/05-composer-core.js
  var import_panel_state17 = __toESM(require_panel_state());
  var import_markdown_prep14 = __toESM(require_markdown_prep());
  var pendingSelections = [];
  var pendingMentions = [];
  var drainingQueue = false;
  function buildSlashCompactPrompt(args) {
    const target = String(args || "").trim();
    return target ? t("slashCompactWithTarget", target) : t("slashCompactDefault");
  }
  __name(buildSlashCompactPrompt, "buildSlashCompactPrompt");
  function parseSlashCommand(raw) {
    const text = String(raw || "").trim();
    if (!text.startsWith("/")) {
      return null;
    }
    const match = text.match(/^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i);
    if (!match) {
      return null;
    }
    const name = String(match[1] || "").toLowerCase();
    const args = String(match[2] || "").trim();
    switch (name) {
      case "agent":
        return { kind: "mode", mode: "agent", sendText: args };
      case "plan":
        return { kind: "mode", mode: "plan", sendText: args };
      case "ask":
        return { kind: "mode", mode: "ask", sendText: args };
      case "init":
        return {
          kind: "prompt",
          mode: "agent",
          sendText: buildSlashInitPrompt(args)
        };
      case "compact":
        return {
          kind: "prompt",
          mode: "ask",
          sendText: buildSlashCompactPrompt(args)
        };
      default:
        if (Array.isArray(userSlashCommands) && userSlashCommands.some((c) => c.name === name)) {
          return { kind: "user", mode: "inherit", sendText: text };
        }
        return null;
    }
  }
  __name(parseSlashCommand, "parseSlashCommand");
  function getSlashCommands() {
    const builtins = [
      {
        id: "agent",
        label: "/agent",
        description: UI_LANG === "ru" ? "\u041F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0432 \u0440\u0435\u0436\u0438\u043C Agent" : "Switch to Agent mode",
        kind: "mode"
      },
      {
        id: "plan",
        label: "/plan",
        description: UI_LANG === "ru" ? "\u041F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0432 \u0440\u0435\u0436\u0438\u043C Plan" : "Switch to Plan mode",
        kind: "mode"
      },
      {
        id: "ask",
        label: "/ask",
        description: UI_LANG === "ru" ? "\u041F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0432 \u0440\u0435\u0436\u0438\u043C Ask" : "Switch to Ask mode",
        kind: "mode"
      },
      {
        id: "init",
        label: "/init",
        description: UI_LANG === "ru" ? "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0438\u043B\u0438 \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C AGENTS.md \u2014 \u043E\u0440\u0438\u0435\u043D\u0442\u0438\u0440 \u0434\u043B\u044F \u0430\u0433\u0435\u043D\u0442\u0430" : "Create or update AGENTS.md agent orientation guide",
        kind: "prompt"
      },
      {
        id: "compact",
        label: "/compact",
        description: UI_LANG === "ru" ? "\u0421\u0436\u0430\u0442\u044C \u0442\u0435\u043A\u0443\u0449\u0438\u0439 \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442 \u0447\u0430\u0442\u0430" : "Compact current chat context",
        kind: "prompt"
      }
    ];
    const users = (Array.isArray(userSlashCommands) ? userSlashCommands : []).map((c) => ({
      id: String(c.name || "").toLowerCase(),
      label: `/${c.name}`,
      description: String(c.description || "").slice(0, 80),
      kind: "user"
    }));
    return [...builtins, ...users];
  }
  __name(getSlashCommands, "getSlashCommands");
  function attachmentPayload(att) {
    const row = {
      id: att.id,
      kind: att.kind,
      name: att.name,
      mime: att.mime,
      path: att.path,
      storageKey: att.storageKey,
      size: att.size
    };
    const data = att.dataBase64;
    const MAX_JSQUERY_BASE64 = 4e5;
    if (!harborHostAvailable()) {
      row.dataBase64 = data;
    } else if (typeof data === "string" && data.length > 0 && data.length <= MAX_JSQUERY_BASE64) {
      row.dataBase64 = data;
    }
    return row;
  }
  __name(attachmentPayload, "attachmentPayload");
  function mergePendingAttachments(list) {
    if (!Array.isArray(list) || !list.length) {
      return;
    }
    for (const item of list) {
      if (import_panel_state17.panelState.pendingAttachments.length >= MAX_PENDING_ATTACHMENTS) {
        break;
      }
      const id = item.id || `local_${Date.now()}_${cryptoToken(7)}`;
      if (import_panel_state17.panelState.pendingAttachments.some((a) => a.id === id)) {
        continue;
      }
      const kind = attachmentLooksLikeImage(item) ? "image" : item.kind || "file";
      import_panel_state17.panelState.pendingAttachments.push({
        id,
        kind,
        name: item.name || "file",
        mime: item.mime || "application/octet-stream",
        path: item.path,
        storageKey: item.storageKey,
        size: item.size,
        dataBase64: item.dataBase64,
        previewDataUrl: item.previewDataUrl
      });
    }
    showScreen("chat");
    renderAttachPreview();
    focusPrompt();
  }
  __name(mergePendingAttachments, "mergePendingAttachments");
  function removePendingAttachment(id) {
    import_panel_state17.panelState.pendingAttachments = import_panel_state17.panelState.pendingAttachments.filter((a) => a.id !== id);
    renderAttachPreview();
  }
  __name(removePendingAttachment, "removePendingAttachment");
  function clearPendingAttachments() {
    import_panel_state17.panelState.pendingAttachments = [];
    renderAttachPreview();
  }
  __name(clearPendingAttachments, "clearPendingAttachments");
  function composerHasContent() {
    return Boolean(
      String(promptEl.value || "").trim() || import_panel_state17.panelState.pendingAttachments.length || pendingSelections.length || pendingMentions.length
    );
  }
  __name(composerHasContent, "composerHasContent");
  function queueChipId() {
    return `q_${Date.now().toString(36)}_${cryptoToken(7)}`;
  }
  __name(queueChipId, "queueChipId");
  function getQueueForChat(chatId) {
    const id = String(chatId || "").trim();
    if (!id) {
      return [];
    }
    if (!messageQueues.has(id)) {
      messageQueues.set(id, []);
    }
    return messageQueues.get(id);
  }
  __name(getQueueForChat, "getQueueForChat");
  function getActiveQueue() {
    return getQueueForChat(import_panel_state17.panelState.activeChatId);
  }
  __name(getActiveQueue, "getActiveQueue");
  function clearMessageQueue(chatId) {
    const id = String(chatId || "").trim();
    if (!id) {
      return;
    }
    messageQueues.delete(id);
    if (id === import_panel_state17.panelState.activeChatId) {
      renderMessageQueue();
    }
  }
  __name(clearMessageQueue, "clearMessageQueue");
  function queuePreviewText(text) {
    const plain = String(text || "").replace(/\s+/g, " ").trim();
    if (!plain) {
      return UI_LANG === "ru" ? "(\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435)" : "(attachment)";
    }
    return plain.length > 80 ? `${plain.slice(0, 80)}\u2026` : plain;
  }
  __name(queuePreviewText, "queuePreviewText");
  function renderMessageQueue() {
    if (!messageQueueEl) {
      return;
    }
    const queue = getActiveQueue();
    if (!queue.length) {
      messageQueueEl.hidden = true;
      messageQueueEl.replaceChildren();
      return;
    }
    messageQueueEl.hidden = false;
    messageQueueEl.setAttribute("aria-label", t("queuePending"));
    messageQueueEl.replaceChildren();
    for (const item of queue) {
      const row = document.createElement("div");
      row.className = "message-queue-item";
      row.setAttribute("role", "listitem");
      row.dataset.queueId = item.id;
      row.title = t("queue");
      row.tabIndex = 0;
      const icon = document.createElement("span");
      icon.className = "material-symbols-outlined message-queue-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "schedule";
      const textEl = document.createElement("span");
      textEl.className = "message-queue-text";
      textEl.textContent = queuePreviewText(item.text);
      row.appendChild(icon);
      row.appendChild(textEl);
      const attCount = Array.isArray(item.attachments) ? item.attachments.length : 0;
      if (attCount > 0) {
        const meta = document.createElement("span");
        meta.className = "message-queue-meta";
        meta.textContent = `\xD7${attCount}`;
        row.appendChild(meta);
      }
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "message-queue-remove";
      removeBtn.title = t("queueRemove");
      removeBtn.setAttribute("aria-label", t("queueRemove"));
      removeBtn.dataset.queueId = item.id;
      const removeIcon = document.createElement("span");
      removeIcon.className = "material-symbols-outlined";
      removeIcon.setAttribute("aria-hidden", "true");
      removeIcon.textContent = "close";
      removeBtn.appendChild(removeIcon);
      row.appendChild(removeBtn);
      messageQueueEl.appendChild(row);
    }
  }
  __name(renderMessageQueue, "renderMessageQueue");
  function removeQueuedMessage(queueId) {
    const queue = getActiveQueue();
    const next = queue.filter((item) => item.id !== queueId);
    if (next.length === queue.length) {
      return;
    }
    if (import_panel_state17.panelState.activeChatId) {
      messageQueues.set(import_panel_state17.panelState.activeChatId, next);
    }
    renderMessageQueue();
  }
  __name(removeQueuedMessage, "removeQueuedMessage");
  function restoreQueuedMessage(queueId) {
    const queue = getActiveQueue();
    const index = queue.findIndex((item2) => item2.id === queueId);
    if (index < 0) {
      return;
    }
    const [item] = queue.splice(index, 1);
    if (import_panel_state17.panelState.activeChatId) {
      messageQueues.set(import_panel_state17.panelState.activeChatId, queue);
    }
    renderMessageQueue();
    promptEl.value = String(item.text || "");
    autoResizePrompt();
    persistDraftPrompt();
    clearPendingAttachments();
    clearPendingMentions();
    pullMentionsFromPrompt();
    if (Array.isArray(item.attachments) && item.attachments.length) {
      mergePendingAttachments(item.attachments);
    }
    if (item.mode) {
      setAgentMode(item.mode, { close: true, notify: false });
    }
    updateSendButton();
    focusPrompt();
  }
  __name(restoreQueuedMessage, "restoreQueuedMessage");
  function enqueueComposerMessage({
    text,
    attachments,
    mode,
    model,
    reasoningEffort,
    tddMode
  }) {
    if (!import_panel_state17.panelState.activeChatId) {
      return false;
    }
    const queue = getActiveQueue();
    if (queue.length >= MAX_MESSAGE_QUEUE) {
      showCopyToast(t("queueFull"));
      return false;
    }
    queue.push({
      id: queueChipId(),
      text,
      attachments: (attachments || []).map((att) => ({ ...att })),
      mode,
      model: model || getSelectedModel(),
      reasoningEffort: reasoningEffort || void 0,
      tddMode: tddMode === true
    });
    messageQueues.set(import_panel_state17.panelState.activeChatId, queue);
    renderMessageQueue();
    return true;
  }
  __name(enqueueComposerMessage, "enqueueComposerMessage");
  function dispatchQueuedSend(item) {
    const text = String(item.text || "").trim();
    const attachments = Array.isArray(item.attachments) ? item.attachments.slice() : [];
    if (!text && !attachments.length) {
      return;
    }
    const modeForSend = normalizeAgentModeUi(item.mode || import_panel_state17.panelState.agentMode);
    import_panel_state17.panelState.editingUserIndex = null;
    import_panel_state17.panelState.editingUserText = "";
    import_panel_state17.panelState.editingModelId = "";
    import_panel_state17.panelState.editingModeId = "";
    import_panel_state17.panelState.editingAttachments = [];
    import_panel_state17.panelState.stickToBottom = true;
    import_panel_state17.panelState.uiMessagesCache.push({
      role: "user",
      text,
      attachments,
      mode: modeForSend
    });
    appendMessage("user", text, import_panel_state17.panelState.uiMessagesCache.length - 1, -1, attachments);
    setBusy(true, { restartRun: true });
    cancelQueueDrainFallback();
    const clientSendId = `qs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    import_panel_state17.panelState.pendingQueuedSend = {
      id: clientSendId,
      chatId: String(import_panel_state17.panelState.activeChatId || ""),
      at: Date.now()
    };
    host.postMessage({
      type: "send",
      text,
      model: item.model || getSelectedModel(),
      agentMode: modeForSend,
      reasoningEffort: item.reasoningEffort || void 0,
      tddMode: item.tddMode === true,
      attachments: attachments.map(attachmentPayload),
      clientSendId
    });
  }
  __name(dispatchQueuedSend, "dispatchQueuedSend");
  function awaitingQueuedSendAck() {
    if (!import_panel_state17.panelState.pendingQueuedSend) {
      return false;
    }
    if (Date.now() - import_panel_state17.panelState.pendingQueuedSend.at > PENDING_QUEUED_SEND_TTL_MS || import_panel_state17.panelState.pendingQueuedSend.chatId !== String(import_panel_state17.panelState.activeChatId || "")) {
      import_panel_state17.panelState.pendingQueuedSend = null;
      return false;
    }
    return true;
  }
  __name(awaitingQueuedSendAck, "awaitingQueuedSendAck");
  function tryDrainQueue() {
    if (import_panel_state17.panelState.busy || drainingQueue || awaitingQueuedSendAck()) {
      return;
    }
    const queue = getActiveQueue();
    if (!queue.length) {
      return;
    }
    drainingQueue = true;
    try {
      const item = queue.shift();
      if (import_panel_state17.panelState.activeChatId) {
        messageQueues.set(import_panel_state17.panelState.activeChatId, queue);
      }
      renderMessageQueue();
      if (item) {
        dispatchQueuedSend(item);
      }
    } finally {
      drainingQueue = false;
    }
  }
  __name(tryDrainQueue, "tryDrainQueue");
  function activePromptSuggestionText() {
    return import_panel_state17.panelState.activeChatId && promptSuggestions.get(import_panel_state17.panelState.activeChatId) || "";
  }
  __name(activePromptSuggestionText, "activePromptSuggestionText");
  function promptSuggestionVisible() {
    return Boolean(
      import_panel_state17.panelState.promptSuggestionsEnabled && activePromptSuggestionText() && !import_panel_state17.panelState.busy && promptEl && !String(promptEl.value || "") && !import_panel_state17.panelState.pendingAttachments.length
    );
  }
  __name(promptSuggestionVisible, "promptSuggestionVisible");
  function refreshPromptSuggestion() {
    if (!promptEl) {
      return;
    }
    const visible = promptSuggestionVisible();
    const next = visible ? `${activePromptSuggestionText()}   \u21E5 Tab` : import_panel_state17.panelState.promptBasePlaceholder || promptEl.placeholder;
    if (promptEl.placeholder !== next) {
      promptEl.placeholder = next;
    }
  }
  __name(refreshPromptSuggestion, "refreshPromptSuggestion");
  function setPromptBasePlaceholder(text) {
    import_panel_state17.panelState.promptBasePlaceholder = String(text || "");
    refreshPromptSuggestion();
  }
  __name(setPromptBasePlaceholder, "setPromptBasePlaceholder");
  function setPromptSuggestion(chatId, text) {
    if (!chatId) {
      return;
    }
    const value = String(text || "").trim();
    if (value) {
      promptSuggestions.set(chatId, value);
    } else {
      promptSuggestions.delete(chatId);
    }
    refreshPromptSuggestion();
  }
  __name(setPromptSuggestion, "setPromptSuggestion");
  function requestPromptSuggestionIfMissing() {
    const chatId = import_panel_state17.panelState.activeChatId;
    if (!chatId || !import_panel_state17.panelState.promptSuggestionsEnabled || import_panel_state17.panelState.busy || promptSuggestions.has(chatId) || promptSuggestionRequested.has(chatId)) {
      return;
    }
    promptSuggestionRequested.add(chatId);
    host.postMessage({ type: "requestPromptSuggestion", chatId });
  }
  __name(requestPromptSuggestionIfMissing, "requestPromptSuggestionIfMissing");
  function clearPromptSuggestion(chatId) {
    if (chatId === null) {
      promptSuggestions.clear();
    } else {
      promptSuggestions.delete(chatId === void 0 ? import_panel_state17.panelState.activeChatId : chatId);
    }
    refreshPromptSuggestion();
  }
  __name(clearPromptSuggestion, "clearPromptSuggestion");
  function acceptPromptSuggestion() {
    if (!promptSuggestionVisible()) {
      return false;
    }
    const text = activePromptSuggestionText();
    promptSuggestions.delete(import_panel_state17.panelState.activeChatId);
    promptEl.value = text;
    promptEl.setSelectionRange(text.length, text.length);
    promptEl.dispatchEvent(new Event("input", { bubbles: true }));
    refreshPromptSuggestion();
    return true;
  }
  __name(acceptPromptSuggestion, "acceptPromptSuggestion");
  function updateSendButton() {
    if (!sendBtn) {
      return;
    }
    sendBtn.classList.remove("is-stop", "is-queue");
    if (!import_panel_state17.panelState.busy) {
      sendBtn.dataset.mode = "send";
      sendBtn.title = t("send");
      sendBtn.setAttribute("aria-label", t("send"));
      return;
    }
    if (composerHasContent()) {
      sendBtn.dataset.mode = "queue";
      sendBtn.classList.add("is-queue");
      sendBtn.title = t("queue");
      sendBtn.setAttribute("aria-label", t("queue"));
      return;
    }
    sendBtn.dataset.mode = "stop";
    sendBtn.classList.add("is-stop");
    sendBtn.title = t("stop");
    sendBtn.setAttribute("aria-label", t("stop"));
  }
  __name(updateSendButton, "updateSendButton");
  function selectionChipId() {
    return `sel_${Date.now().toString(36)}_${cryptoToken(7)}`;
  }
  __name(selectionChipId, "selectionChipId");
  function formatSelectionLabel(sel) {
    const path = sel.path || "file";
    const start = Number(sel.startLine) || 0;
    const end = Number(sel.endLine) || start;
    if (!start) {
      return path;
    }
    return start === end ? `${path}:${start}` : `${path}:${start}\u2013${end}`;
  }
  __name(formatSelectionLabel, "formatSelectionLabel");
  function selectionFileType(sel) {
    const path = String(sel.path || "");
    const fileName = path.split(/[\\/]/).pop() || "";
    const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
    const languageAliases = {
      typescript: "ts",
      typescriptreact: "tsx",
      javascript: "js",
      javascriptreact: "jsx",
      shellscript: "sh",
      plaintext: "txt",
      markdown: "md",
      python: "py",
      rust: "rs",
      csharp: "cs"
    };
    const language = String(sel.language || "").toLowerCase();
    const extension = match && match[1] || languageAliases[language] || language || "code";
    const normalized = extension.replace(/[^a-z0-9]/g, "").slice(0, 8) || "code";
    const labels = {
      javascript: "JS",
      javascriptreact: "JSX",
      typescript: "TS",
      typescriptreact: "TSX",
      markdown: "MD",
      plaintext: "TXT",
      shellscript: "SH",
      yaml: "YML"
    };
    return {
      className: normalized,
      label: (labels[normalized] || normalized).slice(0, 4).toUpperCase()
    };
  }
  __name(selectionFileType, "selectionFileType");
  function selectionToFence(sel) {
    const start = Number(sel.startLine) || 1;
    const end = Number(sel.endLine) || start;
    const path = sel.path || "file";
    const body = String(sel.text || "").replace(/\n$/, "");
    return `\`\`\`${start}:${end}:${path}
${body}
\`\`\``;
  }
  __name(selectionToFence, "selectionToFence");
  function mentionChipId() {
    return `mn_${Date.now().toString(36)}_${cryptoToken(7)}`;
  }
  __name(mentionChipId, "mentionChipId");
  function addPendingMention(pathRaw) {
    const parsed = parseMentionTarget(String(pathRaw || "").replace(/^@+/, ""));
    const path = String(parsed.path || "").trim();
    if (!path) {
      return false;
    }
    const startLine = Number(parsed.startLine) || 0;
    const endLine = Number(parsed.endLine) || startLine;
    const dup = pendingMentions.find(
      (m) => m.path === path && m.startLine === startLine && m.endLine === endLine
    );
    if (dup) {
      return false;
    }
    if (pendingMentions.length >= MAX_PENDING_MENTIONS) {
      showCopyToast(t("tooManySelections"));
      return false;
    }
    pendingMentions.push({
      id: mentionChipId(),
      path,
      startLine,
      endLine
    });
    renderAttachPreview();
    updateSendButton();
    return true;
  }
  __name(addPendingMention, "addPendingMention");
  function removePendingMention(id) {
    pendingMentions = pendingMentions.filter((m) => m.id !== id);
    renderAttachPreview();
    updateSendButton();
  }
  __name(removePendingMention, "removePendingMention");
  function clearPendingMentions() {
    pendingMentions = [];
    renderAttachPreview();
  }
  __name(clearPendingMentions, "clearPendingMentions");
  function mentionToken(meta) {
    const suffix = meta.startLine > 0 ? meta.startLine === meta.endLine ? `:${meta.startLine}` : `:${meta.startLine}-${meta.endLine}` : "";
    return `@${meta.path}${suffix}`;
  }
  __name(mentionToken, "mentionToken");
  function buildMessageWithMentions(userText) {
    const chips = pendingMentions.map(mentionToken);
    const text = String(userText || "").trim();
    if (!chips.length) {
      return text;
    }
    if (!text) {
      return chips.join(" ");
    }
    return `${chips.join(" ")} ${text}`;
  }
  __name(buildMessageWithMentions, "buildMessageWithMentions");
  function renderComposerMentionChip(meta) {
    const path = String(meta.path || "file");
    const fileType = selectionFileType({ path });
    const name = pathBasename(path);
    const line = meta.startLine > 0 ? meta.startLine === meta.endLine ? `\xB7 ${meta.startLine}` : `\xB7 ${meta.startLine}\u2013${meta.endLine}` : "";
    const remove = `<button type="button" class="attach-chip-remove mention-chip-remove" data-id="${(0, import_markdown_prep14.escapeHtml)(
      meta.id
    )}" title="${t("remove")}" aria-label="${t("remove")}"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>`;
    return `<div class="msg-file-chip composer-mention-chip" data-id="${(0, import_markdown_prep14.escapeHtml)(
      meta.id
    )}" data-path="${(0, import_markdown_prep14.escapeHtml)(path)}" title="${(0, import_markdown_prep14.escapeHtml)(path)}"><span class="selection-file-icon selection-file-icon-${fileType.className}" aria-hidden="true">${(0, import_markdown_prep14.escapeHtml)(
      fileType.label
    )}</span><span class="msg-file-chip-name">${(0, import_markdown_prep14.escapeHtml)(name)}</span>` + (line ? `<span class="msg-file-chip-line">${(0, import_markdown_prep14.escapeHtml)(line)}</span>` : "") + remove + `</div>`;
  }
  __name(renderComposerMentionChip, "renderComposerMentionChip");
  function tryCommitComposerMention(textarea) {
    if (textarea !== promptEl) {
      return false;
    }
    const mention = findMentionAtCursor(textarea);
    if (!mention || !mention.query) {
      return false;
    }
    const parsed = parseMentionTarget(mention.query);
    if (!(0, import_markdown_prep14.isFilePath)(parsed.path)) {
      return false;
    }
    if (!addPendingMention(mention.query)) {
      return false;
    }
    const value = textarea.value;
    const next = value.slice(0, mention.start) + value.slice(mention.end);
    textarea.value = next;
    textarea.setSelectionRange(mention.start, mention.start);
    autoResizePrompt();
    persistDraftPrompt();
    closeMentionMenu();
    return true;
  }
  __name(tryCommitComposerMention, "tryCommitComposerMention");
  function pullMentionsFromPrompt() {
    if (!(promptEl instanceof HTMLTextAreaElement)) {
      return;
    }
    const re = /@([^\s@]+)/g;
    let value = promptEl.value || "";
    const hits = [];
    let match;
    while (match = re.exec(value)) {
      const path = match[1];
      if (path.includes("://") || path.includes(":")) {
        continue;
      }
      if (!(0, import_markdown_prep14.isFilePath)(path) && !path.includes("/")) {
        continue;
      }
      hits.push({
        start: match.index,
        end: match.index + match[0].length,
        path
      });
    }
    if (!hits.length) {
      return;
    }
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      const hit = hits[i];
      if (!addPendingMention(hit.path)) {
        continue;
      }
      value = `${value.slice(0, hit.start)}${value.slice(hit.end)}`;
    }
    promptEl.value = value.replace(/[ \t]{2,}/g, " ").replace(/^ +| +$/gm, "");
    autoResizePrompt();
    persistDraftPrompt();
  }
  __name(pullMentionsFromPrompt, "pullMentionsFromPrompt");
  function addPendingSelection(sel) {
    if (!sel || !String(sel.text || "").trim()) {
      return;
    }
    if (pendingSelections.length >= MAX_PENDING_SELECTIONS) {
      showCopyToast(t("tooManySelections"));
      return;
    }
    const path = String(sel.path || "").trim() || "file";
    const startLine = Number(sel.startLine) || 1;
    const endLine = Number(sel.endLine) || startLine;
    const text = String(sel.text || "").replace(/\n$/, "");
    const dup = pendingSelections.find(
      (s) => s.path === path && s.startLine === startLine && s.endLine === endLine && s.text === text
    );
    if (dup) {
      showScreen("chat");
      focusPrompt();
      return;
    }
    pendingSelections.push({
      id: selectionChipId(),
      path,
      startLine,
      endLine,
      text,
      language: sel.language || ""
    });
    renderSelectionPreview();
    showScreen("chat");
    focusPrompt();
  }
  __name(addPendingSelection, "addPendingSelection");
  function removePendingSelection(id) {
    pendingSelections = pendingSelections.filter((s) => s.id !== id);
    renderSelectionPreview();
  }
  __name(removePendingSelection, "removePendingSelection");
  function clearPendingSelections() {
    pendingSelections = [];
    renderSelectionPreview();
  }
  __name(clearPendingSelections, "clearPendingSelections");
  function renderSelectionPreview() {
    if (!selectionPreviewEl) {
      return;
    }
    if (!pendingSelections.length) {
      selectionPreviewEl.hidden = true;
      selectionPreviewEl.innerHTML = "";
      updateSendButton();
      forceHarborUiRepaint();
      return;
    }
    selectionPreviewEl.hidden = false;
    selectionPreviewEl.innerHTML = pendingSelections.map((sel) => {
      const label = (0, import_markdown_prep14.escapeHtml)(formatSelectionLabel(sel));
      const fileType = selectionFileType(sel);
      const lines = sel.startLine === sel.endLine ? `line ${sel.startLine}` : `lines ${sel.startLine}\u2013${sel.endLine}`;
      return `<div class="selection-chip" data-id="${(0, import_markdown_prep14.escapeHtml)(sel.id)}" title="${label}"><span class="selection-file-icon selection-file-icon-${fileType.className}" aria-hidden="true">${(0, import_markdown_prep14.escapeHtml)(fileType.label)}</span><span class="selection-chip-body"><span class="selection-chip-path">${(0, import_markdown_prep14.escapeHtml)(sel.path || "file")}</span><span class="selection-chip-lines">${(0, import_markdown_prep14.escapeHtml)(lines)}</span></span><button type="button" class="selection-chip-remove" data-id="${(0, import_markdown_prep14.escapeHtml)(
        sel.id
      )}" title="${t("remove")}" aria-label="${t("remove")}"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div>`;
    }).join("");
    updateSendButton();
    forceHarborUiRepaint();
    setTimeout(forceHarborUiRepaint, 32);
    setTimeout(forceHarborUiRepaint, 120);
  }
  __name(renderSelectionPreview, "renderSelectionPreview");
  function buildMessageWithSelections(userText) {
    const fences = pendingSelections.map(selectionToFence);
    const text = String(userText || "").trim();
    if (!fences.length) {
      return text;
    }
    if (!text) {
      return fences.join("\n\n");
    }
    return `${fences.join("\n\n")}

${text}`;
  }
  __name(buildMessageWithSelections, "buildMessageWithSelections");

  // media/src/panel/04-i18n-apply.js
  var import_panel_state18 = __toESM(require_panel_state());
  var RESTORE_ICON = '<span class="material-symbols-outlined" aria-hidden="true">unarchive</span>';
  var DELETE_ICON = '<span class="material-symbols-outlined" aria-hidden="true">delete</span>';
  var DELETE_SWEEP_ICON = '<span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span>';
  var CHECK_ICON = '<span class="material-symbols-outlined" aria-hidden="true">check</span>';
  var SETTINGS_ICON = '<span class="material-symbols-outlined" aria-hidden="true">settings</span>';
  var CLOUD_DOWNLOAD_ICON = '<span class="material-symbols-outlined" aria-hidden="true">cloud_download</span>';
  var INFO_ICON = '<span class="material-symbols-outlined" aria-hidden="true">info</span>';
  var HEART_ICON = '<span class="material-symbols-outlined" aria-hidden="true">favorite</span>';
  var REGENERATE_ICON = '<span class="material-symbols-outlined" aria-hidden="true">refresh</span>';
  var BRANCH_ICON = '<span class="material-symbols-outlined" aria-hidden="true">fork_right</span>';
  var COPY_ICON = '<span class="material-symbols-outlined" aria-hidden="true">content_copy</span>';
  var NEAR_BOTTOM_PX = 80;
  function localizeStaticUi() {
    document.title = "Harbor Agents";
    const agentTitles = document.querySelectorAll(".agents-title");
    if (agentTitles[0]) agentTitles[0].textContent = t("agents");
    if (agentTitles[1]) agentTitles[1].textContent = t("archive");
    if (openSettingsBtn) {
      openSettingsBtn.title = openSettingsBtn.setAttribute("aria-label", t("settings")) || t("settings");
    }
    if (openArchiveBtn) {
      openArchiveBtn.title = openArchiveBtn.setAttribute("aria-label", t("archive")) || t("archive");
    }
    if (newAgentBtn) {
      newAgentBtn.title = newAgentBtn.setAttribute("aria-label", t("newAgent")) || t("newAgent");
    }
    if (chatNewAgentBtn) {
      chatNewAgentBtn.title = chatNewAgentBtn.setAttribute("aria-label", t("newAgent")) || t("newAgent");
    }
    if (backFromArchiveBtn) {
      backFromArchiveBtn.title = backFromArchiveBtn.setAttribute("aria-label", t("backToAgents")) || t("backToAgents");
    }
    if (deleteAllArchiveBtn) {
      deleteAllArchiveBtn.textContent = t("deleteAll");
      deleteAllArchiveBtn.title = deleteAllArchiveBtn.setAttribute("aria-label", t("deleteAll")) || t("deleteAll");
    }
    syncAgentsRailToggleUi();
    if (settingsSaveStatus) {
      settingsSaveStatus.textContent = t("saved");
    }
    if (openChatSearchBtn) {
      openChatSearchBtn.title = openChatSearchBtn.setAttribute("aria-label", t("searchChat")) || t("searchChat");
    }
    if (closeChatSearchBtn) {
      closeChatSearchBtn.title = closeChatSearchBtn.setAttribute("aria-label", t("close")) || t("close");
    }
    chatBranchesEl.setAttribute("aria-label", UI_LANG === "ru" ? "\u0412\u0435\u0442\u043A\u0438 \u0434\u0438\u0430\u043B\u043E\u0433\u0430" : "Conversation branches");
    if (chatSearchInput) {
      chatSearchInput.placeholder = t("search");
      chatSearchInput.setAttribute("aria-label", t("searchChat"));
    }
    if (chatSearchResults) {
      chatSearchResults.setAttribute("aria-label", t("searchResults"));
    }
    setPromptBasePlaceholder(t("taskPlaceholder"));
    composerPlusBtn.title = composerPlusBtn.setAttribute("aria-label", t("add")) || t("add");
    composerPlusMenu.querySelectorAll(".composer-plus-item").forEach((item) => {
      const action = item.getAttribute("data-action");
      const label = item.querySelector("span:last-child");
      if (!label) {
        return;
      }
      if (action === "file") {
        label.textContent = t("file");
        item.title = t("attachFile");
      }
    });
    modeTrigger.title = t("mode");
    modelTrigger.title = t("model");
    modeLabel.textContent = t("agent");
    modelLabel.textContent = t("model");
    if (tddToggle) {
      tddToggle.title = tddToggle.setAttribute("aria-label", t("tddToggleTitle")) || t("tddToggleTitle");
    }
    if (tddToggleLabel) {
      tddToggleLabel.textContent = t("tddToggle");
    }
    if (reasonTrigger) {
      reasonTrigger.title = t("intelligence");
    }
    if (reasonLabel) {
      reasonLabel.textContent = t("reasonMedium");
    }
    sendBtn.title = sendBtn.setAttribute("aria-label", t("send")) || t("send");
    if (messageQueueEl) {
      messageQueueEl.setAttribute("aria-label", t("queuePending"));
    }
    composerDropHintEl.querySelector(".composer-drop-hint-text").textContent = UI_LANG === "ru" ? "\u041E\u0442\u043F\u0443\u0441\u0442\u0438\u0442\u0435 \u0444\u0430\u0439\u043B, \u0447\u0442\u043E\u0431\u044B \u043F\u0440\u0438\u043A\u0440\u0435\u043F\u0438\u0442\u044C" : "Drop file to attach";
    contextRingEl.setAttribute("aria-label", t("contextUsage"));
    chatAgentNameEl.textContent = t("agent");
    const setText = /* @__PURE__ */ __name((id, key) => {
      const el = document.getElementById(id);
      if (el) el.textContent = t(key);
    }, "setText");
    setText("settingsModelsProvidersTitle", "modelsProviders");
    setText("settingsModesTitle", "modes");
    setText("settingsLanguageTitle", "languageSection");
    setText("settingsAppearanceTitle", "appearanceSection");
    setText("settingsAppearanceNote", "appearanceNote");
    setText("settingsFontSizeLabel", "fontSize");
    setText("settingsFontSizeHint", "fontSizeHint");
    setText("settingsFontPreview", "fontSizePreview");
    setText("settingsCommitTitle", "commitMessages");
    setText("settingsCommitGenerationTitle", "commitGeneration");
    setText("settingsCommitStorageTitle", "commitStorage");
    setText("settingsCommitScopeHint", "commitScopeHint");
    setText("settingsMcpTitle", "mcpServers");
    setText("settingsSkillsTitle", "skillsSection");
    setText("settingsAgentTitle", "agentBehavior");
    setText("settingsExecutionTitle", "agentExecution");
    setText("settingsInterfaceTitle", "agentInterface");
    setText("settingsAdvancedTitle", "advancedSettings");
    document.querySelectorAll("[data-i18n-nav]").forEach((el) => {
      const key = el.getAttribute("data-i18n-nav");
      if (key && t(key)) el.textContent = t(key);
    });
    const settingsProvidersNote = document.getElementById(
      "settingsProvidersNote"
    );
    if (settingsProvidersNote) {
      settingsProvidersNote.textContent = t("providersNote");
    }
    if (addProviderBtn) addProviderBtn.textContent = t("addProvider");
    if (addModelBtn) addModelBtn.textContent = t("addModel");
    const newProviderIdLabel = document.getElementById(
      "modelEditNewProviderIdLabel"
    );
    const newProviderNameLabel = document.getElementById(
      "modelEditNewProviderNameLabel"
    );
    const newProviderUrlLabel = document.getElementById(
      "modelEditNewProviderUrlLabel"
    );
    const newProviderKeyLabel = document.getElementById(
      "modelEditNewProviderKeyLabel"
    );
    if (newProviderIdLabel) newProviderIdLabel.textContent = t("providerIdLabel");
    if (newProviderNameLabel) {
      newProviderNameLabel.textContent = t("providerNameLabel");
    }
    if (newProviderUrlLabel) newProviderUrlLabel.textContent = t("baseUrl");
    if (newProviderKeyLabel) newProviderKeyLabel.textContent = t("apiKey");
    const providerEditStatusUrlLabel = document.getElementById(
      "providerEditStatusUrlLabel"
    );
    const providerEditStatusUrlHint = document.getElementById(
      "providerEditStatusUrlHint"
    );
    if (providerEditStatusUrlLabel) {
      providerEditStatusUrlLabel.textContent = t("statusUrl");
    }
    if (providerEditStatusUrlHint) {
      providerEditStatusUrlHint.textContent = t("statusUrlHint");
    }
    const providerEditPromptCacheLabel = document.getElementById(
      "providerEditPromptCacheLabel"
    );
    const providerEditPromptCacheHint = document.getElementById(
      "providerEditPromptCacheHint"
    );
    if (providerEditPromptCacheLabel) {
      providerEditPromptCacheLabel.textContent = t("promptCacheLabel");
    }
    if (providerEditPromptCacheHint) {
      providerEditPromptCacheHint.textContent = t("promptCacheHint");
    }
    const providerEditProtocolLabel = document.getElementById(
      "providerEditProtocolLabel"
    );
    const providerEditProtocolHint = document.getElementById(
      "providerEditProtocolHint"
    );
    if (providerEditProtocolLabel) {
      providerEditProtocolLabel.textContent = t("protocolLabel");
    }
    if (providerEditProtocolHint) {
      providerEditProtocolHint.textContent = t("protocolHint");
    }
    const modelEditProviderLabel = document.getElementById(
      "modelEditProviderLabel"
    );
    if (modelEditProviderLabel) {
      modelEditProviderLabel.textContent = t("provider");
    }
    if (modelEditTabs) {
      const manualTab = modelEditTabs.querySelector('[data-model-mode="manual"]');
      const apiTab = modelEditTabs.querySelector('[data-model-mode="api"]');
      const jsonTab = modelEditTabs.querySelector('[data-model-mode="json"]');
      if (manualTab) manualTab.textContent = t("fetchModelsManual");
      if (apiTab) apiTab.textContent = t("fetchModelsFromApi");
      if (jsonTab) jsonTab.textContent = t("fetchModelsJson");
    }
    if (modelEditApiNote) modelEditApiNote.textContent = t("fetchModelsApiNote");
    if (modelEditApiFetchBtn) {
      modelEditApiFetchBtn.textContent = t("fetchModels");
    }
    if (modelEditApiSelectNewBtn) {
      modelEditApiSelectNewBtn.textContent = t("fetchModelsSelectNew");
    }
    if (modelEditApiSearchLabel) {
      modelEditApiSearchLabel.textContent = t("fetchModelsFilter");
    }
    if (fetchModelsTitle) fetchModelsTitle.textContent = t("fetchModelsTitle");
    if (fetchModelsNote) fetchModelsNote.textContent = t("fetchModelsNote");
    if (fetchModelsSearchLabel) {
      fetchModelsSearchLabel.textContent = t("fetchModelsFilter");
    }
    if (fetchModelsSelectNewBtn) {
      fetchModelsSelectNewBtn.textContent = t("fetchModelsSelectNew");
    }
    if (fetchModelsAddBtn) {
      fetchModelsAddBtn.textContent = t("fetchModelsAddSelected");
    }
    if (fetchModelsCancelBtn) fetchModelsCancelBtn.textContent = t("cancel");
    const settingsModesNote = document.getElementById("settingsModesNote");
    if (settingsModesNote) settingsModesNote.textContent = t("modesNote");
    const addModeBtnEl = document.getElementById("addModeBtn");
    if (addModeBtnEl) addModeBtnEl.textContent = t("addModeShort");
    applyModeEditModalStrings();
    const settingsLanguageLabel = document.getElementById(
      "settingsLanguageLabel"
    );
    if (settingsLanguageLabel) {
      settingsLanguageLabel.textContent = t("pluginUiLanguage");
    }
    if (settingsLanguage) {
      const autoOpt = settingsLanguage.querySelector('option[value="auto"]');
      const enOpt = settingsLanguage.querySelector('option[value="en"]');
      const ruOpt = settingsLanguage.querySelector('option[value="ru"]');
      if (autoOpt) {
        autoOpt.textContent = harborHostAvailable() ? UI_LANG === "ru" ? "\u0410\u0432\u0442\u043E (\u043A\u0430\u043A \u0432 IDE)" : "Auto (follow IDE)" : t("languageAuto");
      }
      if (enOpt) enOpt.textContent = t("languageEn");
      if (ruOpt) ruOpt.textContent = t("languageRu");
    }
    if (settingsFontSize) {
      applyUiFontSize(settingsFontSize.value);
    }
    const settingsTlsValidateLabel = document.getElementById(
      "settingsTlsValidateLabel"
    );
    if (settingsTlsValidateLabel) {
      settingsTlsValidateLabel.textContent = t("validateTls");
    }
    const modelEditVisionLabel = document.getElementById(
      "modelEditVisionLabel"
    );
    if (modelEditVisionLabel) {
      modelEditVisionLabel.textContent = t("supportsVision");
    }
    const settingsSystemPromptLabel = document.getElementById(
      "settingsSystemPromptLabel"
    );
    if (settingsSystemPromptLabel) {
      settingsSystemPromptLabel.textContent = t("systemPrompt");
    }
    const settingsSoundNotificationsLabel = document.getElementById(
      "settingsSoundNotificationsLabel"
    );
    if (settingsSoundNotificationsLabel) {
      settingsSoundNotificationsLabel.textContent = t("soundNotifications");
    }
    setText("settingsSoundNotificationsNote", "soundNotificationsNote");
    const settingsSubagentsLabel = document.getElementById(
      "settingsSubagentsLabel"
    );
    if (settingsSubagentsLabel) {
      settingsSubagentsLabel.textContent = t("parallelAgents");
    }
    const settingsSubagentsNote = document.getElementById(
      "settingsSubagentsNote"
    );
    if (settingsSubagentsNote) {
      settingsSubagentsNote.textContent = t("parallelAgentsNote");
    }
    setText("settingsSubagentsMaxConcurrentLabel", "subagentsMaxConcurrentLabel");
    setText("settingsSubagentsTimeoutLabel", "subagentsTimeoutLabel");
    setText("settingsSubagentsMaxResultCharsLabel", "subagentsMaxResultCharsLabel");
    setText("settingsSubagentsMaxDepthLabel", "subagentsMaxDepthLabel");
    const settingsParallelToolCallsLabel = document.getElementById(
      "settingsParallelToolCallsLabel"
    );
    if (settingsParallelToolCallsLabel) {
      settingsParallelToolCallsLabel.textContent = t("parallelToolCalls");
    }
    const settingsParallelToolCallsNote = document.getElementById(
      "settingsParallelToolCallsNote"
    );
    if (settingsParallelToolCallsNote) {
      settingsParallelToolCallsNote.textContent = t("parallelToolCallsNote");
    }
    const settingsAutoCompactLabel = document.getElementById(
      "settingsAutoCompactLabel"
    );
    if (settingsAutoCompactLabel) {
      settingsAutoCompactLabel.textContent = t("autoCompact");
    }
    const settingsAutoCompactNote = document.getElementById(
      "settingsAutoCompactNote"
    );
    if (settingsAutoCompactNote) {
      settingsAutoCompactNote.textContent = t("autoCompactNote");
    }
    const settingsPromptSuggestionsLabel = document.getElementById(
      "settingsPromptSuggestionsLabel"
    );
    if (settingsPromptSuggestionsLabel) {
      settingsPromptSuggestionsLabel.textContent = t("promptSuggestions");
    }
    const settingsPromptSuggestionsNote = document.getElementById(
      "settingsPromptSuggestionsNote"
    );
    if (settingsPromptSuggestionsNote) {
      settingsPromptSuggestionsNote.textContent = t("promptSuggestionsNote");
    }
    const settingsToolsAutoApproveLabel = document.getElementById(
      "settingsToolsAutoApproveLabel"
    );
    if (settingsToolsAutoApproveLabel) {
      settingsToolsAutoApproveLabel.textContent = t("toolsAutoApprove");
    }
    const settingsToolsAutoApproveNote = document.getElementById(
      "settingsToolsAutoApproveNote"
    );
    if (settingsToolsAutoApproveNote) {
      settingsToolsAutoApproveNote.textContent = t("toolsAutoApproveNote");
    }
    const approvalGroups = [
      "Reads",
      "Web",
      "Edits",
      "Commands",
      "Mcp",
      "Subagents",
      "Plan"
    ];
    const approvalKeyByGroup = {
      Reads: "approvalReads",
      Web: "approvalWeb",
      Edits: "approvalEdits",
      Commands: "approvalCommands",
      Mcp: "approvalMcp",
      Subagents: "approvalSubagents",
      Plan: "approvalPlan"
    };
    const approvalOptionLabels = {
      inherit: t("approvalInherit"),
      auto: t("approvalAuto"),
      ask: t("approvalAsk")
    };
    for (const group of approvalGroups) {
      const label = document.getElementById(`settingsApproval${group}Label`);
      if (label) {
        label.textContent = t(approvalKeyByGroup[group]);
      }
      const note = document.getElementById(`settingsApproval${group}Note`);
      if (note) {
        note.textContent = t(`${approvalKeyByGroup[group]}Note`);
      }
      const select = document.getElementById(
        `settingsApproval${group}`
      );
      if (select) {
        for (const option of select.options || []) {
          const optionLabel = approvalOptionLabels[option.value];
          if (optionLabel) {
            option.textContent = optionLabel;
          }
        }
      }
    }
    const settingsTurnContextLabel = document.getElementById(
      "settingsTurnContextLabel"
    );
    if (settingsTurnContextLabel) {
      settingsTurnContextLabel.textContent = t("turnContext");
    }
    const settingsTurnContextNote = document.getElementById(
      "settingsTurnContextNote"
    );
    if (settingsTurnContextNote) {
      settingsTurnContextNote.textContent = t("turnContextNote");
    }
    const turnContextOptionLabels = {
      full: t("turnContextFull"),
      slim: t("turnContextSlim"),
      none: t("turnContextNone")
    };
    const settingsTurnContextSelect = document.getElementById(
      "settingsTurnContextFollowUps"
    );
    if (settingsTurnContextSelect) {
      for (const option of settingsTurnContextSelect.options || []) {
        const optionLabel = turnContextOptionLabels[option.value];
        if (optionLabel) {
          option.textContent = optionLabel;
        }
      }
    }
    const settingsCheckpointsLabel = document.getElementById(
      "settingsCheckpointsLabel"
    );
    if (settingsCheckpointsLabel) {
      settingsCheckpointsLabel.textContent = t("checkpoints");
    }
    const settingsCheckpointsNote = document.getElementById(
      "settingsCheckpointsNote"
    );
    if (settingsCheckpointsNote) {
      settingsCheckpointsNote.textContent = t("checkpointsNote");
    }
    const settingsSelectionHintsLabel = document.getElementById(
      "settingsSelectionHintsLabel"
    );
    if (settingsSelectionHintsLabel) {
      settingsSelectionHintsLabel.textContent = t("selectionHints");
    }
    setText("settingsSelectionHintsNote", "selectionHintsNote");
    updateSystemPromptPreview();
    if (settingsMcpNote) settingsMcpNote.textContent = t("mcpServersNote");
    const settingsSkillsNote = document.getElementById("settingsSkillsNote");
    if (settingsSkillsNote) settingsSkillsNote.textContent = t("skillsNote");
    setText("skillsRefreshLabel", "skillsRefresh");
    setText("skillsFoldersTitle", "skillsFoldersTitle");
    setText("skillsFoldersDisabledHint", "skillsFoldersDisabledHint");
    setText("settingsPluginsTitle", "pluginsSection");
    const settingsPluginsNote = document.getElementById("settingsPluginsNote");
    if (settingsPluginsNote) settingsPluginsNote.textContent = t("pluginsNote");
    setText("pluginsInstallLabel", "pluginsInstall");
    setText("pluginsRefreshLabel", "pluginsRefresh");
    const pluginsInstallInput = document.getElementById("pluginsInstallInput");
    if (pluginsInstallInput) {
      pluginsInstallInput.placeholder = t("pluginsInstallPlaceholder");
    }
    const pluginsScopeSelect = document.getElementById("pluginsScopeSelect");
    if (pluginsScopeSelect && pluginsScopeSelect.options.length >= 2) {
      pluginsScopeSelect.options[0].textContent = t("pluginsScopeGlobal");
      pluginsScopeSelect.options[1].textContent = t("pluginsScopeWorkspace");
    }
    const pluginsEmpty = document.getElementById("pluginsEmpty");
    if (pluginsEmpty) pluginsEmpty.textContent = t("pluginsEmpty");
    const pluginsStateHint = document.getElementById("pluginsStateHint");
    if (pluginsStateHint) pluginsStateHint.textContent = t("pluginsStateHint");
    if (mcpConfiguredTitle) mcpConfiguredTitle.textContent = t("mcpConfigured");
    if (mcpSearchInput) {
      mcpSearchInput.placeholder = t("mcpSearchPlaceholder");
    }
    if (mcpAddBtn) {
      mcpAddBtn.title = mcpAddBtn.setAttribute("aria-label", t("add")) || t("add");
    }
    if (mcpPresetsLabel) mcpPresetsLabel.textContent = t("mcpPresetsLabel");
    if (mcpPresetPlaywright) {
      const label = mcpPresetPlaywright.querySelector(".mcp-preset-btn-label");
      if (label) label.textContent = t("mcpPresetPlaywright");
    }
    if (mcpPresetChromeDevtools) {
      const label = mcpPresetChromeDevtools.querySelector(".mcp-preset-btn-label");
      if (label) label.textContent = t("mcpPresetChromeDevtools");
    }
    if (mcpPresetGithub) {
      const label = mcpPresetGithub.querySelector(".mcp-preset-btn-label");
      if (label) label.textContent = t("mcpPresetGithub");
    }
    if (mcpPresetJira) {
      const label = mcpPresetJira.querySelector(".mcp-preset-btn-label");
      if (label) label.textContent = t("mcpPresetJira");
    }
    if (mcpPresetConfluence) {
      const label = mcpPresetConfluence.querySelector(".mcp-preset-btn-label");
      if (label) label.textContent = t("mcpPresetConfluence");
    }
    if (mcpEditNote) mcpEditNote.textContent = t("mcpEditNote");
    if (settingsFigmaConnectBtn) {
      settingsFigmaConnectBtn.textContent = t("figmaConnect");
    }
    if (settingsFigmaDisconnectBtn) {
      settingsFigmaDisconnectBtn.textContent = t("figmaDisconnect");
    }
    if (settingsFigmaPatNote) {
      settingsFigmaPatNote.textContent = t("figmaPatNote");
    }
    if (settingsFigmaPatLabel) {
      settingsFigmaPatLabel.textContent = t("figmaPatLabel");
    }
    if (settingsFigmaPatConnectBtn) {
      settingsFigmaPatConnectBtn.textContent = t("figmaPatConnect");
    }
    if (settingsFigmaPatHelpBtn) {
      settingsFigmaPatHelpBtn.textContent = t("figmaOpenTokenHelp");
    }
    renderFigmaStatus(import_panel_state18.panelState.figmaStatus);
    if (settingsCommitNote) {
      settingsCommitNote.textContent = t("commitMessagesNote");
    }
    if (settingsCommitScopeLabel) {
      settingsCommitScopeLabel.textContent = t("commitScope");
    }
    if (settingsCommitLanguageLabel) {
      settingsCommitLanguageLabel.textContent = t("commitLanguage");
    }
    if (settingsCommitModelsLabel) {
      settingsCommitModelsLabel.textContent = t("commitModels");
    }
    if (settingsVisionRoutingTitle) {
      settingsVisionRoutingTitle.textContent = t("visionRoutingTitle");
    }
    if (settingsVisionRoutingNote) {
      settingsVisionRoutingNote.textContent = t("visionRoutingNote");
    }
    if (settingsVisionModelsLabel) {
      settingsVisionModelsLabel.textContent = t("visionModels");
    }
    if (settingsCommitPromptLabel) {
      settingsCommitPromptLabel.textContent = t("commitPrompt");
    }
    if (settingsCommitPrompt) {
      settingsCommitPrompt.placeholder = t("commitPromptPlaceholder");
    }
    updateCommitPromptPreview();
    if (settingsCommitScope) {
      const globalOpt = settingsCommitScope.querySelector(
        'option[value="global"]'
      );
      if (globalOpt) globalOpt.textContent = t("commitScopeGlobal");
      updateCommitScopeWorkspaceOption();
    }
    if (settingsCommitLanguage) {
      const autoOpt = settingsCommitLanguage.querySelector(
        'option[value="auto"]'
      );
      const enOpt = settingsCommitLanguage.querySelector('option[value="en"]');
      const ruOpt = settingsCommitLanguage.querySelector('option[value="ru"]');
      if (autoOpt) autoOpt.textContent = t("commitLanguageAuto");
      if (enOpt) enOpt.textContent = t("languageEn");
      if (ruOpt) ruOpt.textContent = t("languageRu");
    }
  }
  __name(localizeStaticUi, "localizeStaticUi");
  function localizeModeMeta(meta) {
    if (!meta || typeof meta !== "object") {
      return meta;
    }
    if (meta.id === "agent") {
      return {
        ...meta,
        label: t("agent"),
        description: UI_LANG === "ru" ? "\u0427\u0438\u0442\u0430\u0435\u0442 \u0438 \u043F\u0440\u0430\u0432\u0438\u0442 \u043A\u043E\u0434" : "Reads and edits code",
        placeholder: t("taskPlaceholder")
      };
    }
    if (meta.id === "plan") {
      return {
        ...meta,
        label: t("plan"),
        description: UI_LANG === "ru" ? "\u0422\u043E\u043B\u044C\u043A\u043E \u043F\u043B\u0430\u043D, \u0431\u0435\u0437 \u043F\u0440\u0430\u0432\u043E\u043A" : "Plan only, no edits",
        placeholder: UI_LANG === "ru" ? "\u041E\u043F\u0438\u0448\u0438\u0442\u0435 \u0437\u0430\u0434\u0430\u0447\u0443 \u2014 \u0430\u0433\u0435\u043D\u0442 \u0441\u043E\u0441\u0442\u0430\u0432\u0438\u0442 \u043F\u043B\u0430\u043D \u0431\u0435\u0437 \u043F\u0440\u0430\u0432\u043E\u043A\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)" : "Describe the task \u2014 the agent will draft a plan without edits... (@ for file)"
      };
    }
    if (meta.id === "ask") {
      return {
        ...meta,
        label: t("ask"),
        description: UI_LANG === "ru" ? "\u041E\u0442\u0432\u0435\u0442\u044B \u0438 \u043E\u0431\u044A\u044F\u0441\u043D\u0435\u043D\u0438\u044F" : "Answers and explanations",
        placeholder: UI_LANG === "ru" ? "\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043F\u0440\u043E \u043A\u043E\u0434 \u0438\u043B\u0438 \u0437\u0430\u0434\u0430\u0447\u0443\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)" : "Ask about code or a task... (@ for file)"
      };
    }
    if (meta.id === "auto") {
      return {
        ...meta,
        label: t("auto"),
        description: UI_LANG === "ru" ? "\u0421\u0430\u043C \u0432\u044B\u0431\u0438\u0440\u0430\u0435\u0442 \u0410\u0433\u0435\u043D\u0442/\u041F\u043B\u0430\u043D/\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043F\u043E\u0434 \u0437\u0430\u043F\u0440\u043E\u0441" : "Picks Agent/Plan/Ask per request",
        placeholder: UI_LANG === "ru" ? "\u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u0447\u0442\u043E \u0443\u0433\u043E\u0434\u043D\u043E \u2014 \u0440\u0435\u0436\u0438\u043C \u043F\u043E\u0434\u0431\u0435\u0440\u0451\u0442\u0441\u044F \u0441\u0430\u043C\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)" : "Type anything \u2014 the mode is picked per request... (@ for file)"
      };
    }
    return meta;
  }
  __name(localizeModeMeta, "localizeModeMeta");
  var DEFAULT_MODELS = [
    {
      id: "DeepSeek-V4-Flash",
      label: "DeepSeek V4 Flash",
      supportsVision: false
    },
    {
      id: "Qwen3-Coder-Next",
      label: "Qwen3 Coder Next",
      supportsVision: false
    },
    { id: "Gemma-4-31b", label: "Gemma 4 31B", supportsVision: false },
    {
      id: "claude-sonnet-4-5",
      label: "Claude Sonnet 4.5",
      supportsVision: true
    },
    { id: "gpt-4.1", label: "GPT-4.1", supportsVision: true },
    {
      id: "Gemini 2.5 Flash",
      label: "Gemini 2.5 Flash",
      supportsVision: true
    }
  ];
  var KNOWN_VISION_SUPPORT = {
    "DeepSeek-V4-Flash": false,
    "Qwen3-Coder-Next": false,
    "Gemma-4-31b": false,
    "claude-sonnet-4-5": true,
    "gpt-4.1": true,
    "Gemini 2.5 Flash": true
  };
  function guessModelSupportsVision(modelId) {
    const id = String(modelId || "").trim();
    if (!id) {
      return false;
    }
    if (Object.prototype.hasOwnProperty.call(KNOWN_VISION_SUPPORT, id)) {
      return KNOWN_VISION_SUPPORT[id];
    }
    const lower = id.toLowerCase();
    if (/deepseek|coder|codestral|codellama|code-llama|starcoder|qwen3-coder/.test(
      lower
    )) {
      return false;
    }
    if (/gpt-4o|gpt-4\.1|gpt-5|o[1-9]|claude|gemini|llava|vision|pixtral|gpt-image/.test(
      lower
    )) {
      return true;
    }
    if (/gemma-3|gemma3/.test(lower)) {
      return true;
    }
    return false;
  }
  __name(guessModelSupportsVision, "guessModelSupportsVision");
  function resolveModelSupportsVision(model) {
    if (!model) {
      return false;
    }
    const id = typeof model === "string" ? model : model.id;
    const stored = typeof model === "string" ? models.find((m) => m.id === model)?.supportsVision : model.supportsVision;
    if (stored === true) {
      return true;
    }
    return guessModelSupportsVision(id);
  }
  __name(resolveModelSupportsVision, "resolveModelSupportsVision");
  var messageQueues = /* @__PURE__ */ new Map();
  var MAX_MESSAGE_QUEUE = 10;
  var PENDING_QUEUED_SEND_TTL_MS = 15e3;
  var runStartedAtByChat = /* @__PURE__ */ new Map();
  var MAX_PENDING_ATTACHMENTS = 8;
  var MAX_PENDING_SELECTIONS = 8;
  var MAX_PENDING_MENTIONS = 8;
  function buildSlashInitPrompt(args) {
    const target = String(args || "").trim();
    return target ? t("slashInitWithTarget", target) : t("slashInitDefault");
  }
  __name(buildSlashInitPrompt, "buildSlashInitPrompt");
  function init04I18nApply() {
    import_panel_state18.panelState.pendingHighlightIndex = null;
    import_panel_state18.panelState.pendingOpenSearch = null;
    import_panel_state18.panelState.stickToBottom = true;
    localizeStaticUi();
    import_panel_state18.panelState.busy = false;
    import_panel_state18.panelState.uiMessagesCache = [];
    import_panel_state18.panelState.pendingAttachments = [];
    import_panel_state18.panelState.pendingQueuedSend = null;
    import_panel_state18.panelState.editingUserIndex = null;
    import_panel_state18.panelState.editingUserText = "";
    import_panel_state18.panelState.editingModelId = "";
    import_panel_state18.panelState.editingModeId = "";
    import_panel_state18.panelState.editingReasoningEffort = "";
    import_panel_state18.panelState.editingAttachments = [];
    import_panel_state18.panelState.pickAttachmentsForEdit = false;
    import_panel_state18.panelState.harborEditSaveAt = 0;
    import_panel_state18.panelState.agentMode = "auto";
    import_panel_state18.panelState.chatModes = [];
    import_panel_state18.panelState.streamingEl = null;
    import_panel_state18.panelState.streamingRenderScheduled = false;
    import_panel_state18.panelState.lastRunDurationMs = 0;
    import_panel_state18.panelState.lastTtftMs = 0;
    import_panel_state18.panelState.lastRunOutputTokens = 0;
    import_panel_state18.panelState.lastRunDurationChatId = "";
  }
  __name(init04I18nApply, "init04I18nApply");

  // media/src/panel/01-bootstrap-i18n.js
  var import_panel_state19 = __toESM(require_panel_state());
  var import_i18n_plural = __toESM(require_i18n_plural());
  var host = typeof globalThis !== "undefined" && globalThis.__harborHost || acquireVsCodeApi();
  function cryptoToken(len) {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(36).padStart(2, "0");
    }
    return out.slice(0, len);
  }
  __name(cryptoToken, "cryptoToken");
  var state = host.getState() || {
    selectedModel: null,
    draftPrompt: "",
    draftPromptByChat: {},
    modelByChat: {},
    modeByChat: {},
    reasonByChat: {},
    tddByChat: {},
    agentsRailOpen: false
  };
  var UI_LANG = document.documentElement.lang.startsWith("ru") ? "ru" : "en";
  var UI_SURFACE = document.documentElement.getAttribute("data-surface") === "settings" ? "settings" : "panel";
  var UI_STRINGS = {
    en: {
      agents: "Agents",
      settings: "Settings",
      archive: "Archive",
      newAgent: "New Agent",
      backToAgents: "Back to agents",
      showAgentsList: "Show agents",
      hideAgentsList: "Hide agents",
      closeSettings: "Close settings",
      toggleFullscreen: "Full window",
      exitFullscreen: "Exit full window",
      saved: "Saved",
      saveFailed: "Save failed",
      providers: "Providers",
      providersNote: "Base URL and API key for each OpenAI-compatible API. Select a provider to see its models.",
      pluginBadge: "Plugin",
      pluginManagedNote: /* @__PURE__ */ __name((name) => name ? `Provided by the "${name}" plugin \u2014 change it in Settings \u2192 Plugins` : "Provided by a plugin \u2014 change it in Settings \u2192 Plugins", "pluginManagedNote"),
      addProvider: "+ Provider",
      models: "Models",
      modelsProviders: "Models & providers",
      defaultModel: "Default model",
      addModel: "+ Model",
      newProviderOption: "+ New provider\u2026",
      providerIdLabel: "Provider ID",
      providerNameLabel: "Provider name",
      otherProvider: "Other",
      noProvidersOrModels: "No providers yet \u2014 add a provider or a model.",
      selectProviderToSeeModels: "Select a provider to see its models.",
      noModelsForProvider: "No models for this provider yet.",
      deleteAllModels: "Delete all models of this provider",
      deleteAllModelsConfirm: /* @__PURE__ */ __name((n) => `Delete all ${n} models?`, "deleteAllModelsConfirm"),
      baseUrl: "Base URL",
      statusUrl: "Status URL",
      statusUrlHint: "Empty = Base URL + /models",
      apiKey: "API Key",
      modes: "Modes",
      modesNote: "Agent, Plan, and Ask are built in and can also be edited. Custom modes can be added and removed.",
      addModeShort: "+ Mode",
      languageSection: "Language",
      pluginUiLanguage: "Plugin UI language",
      languageAuto: "Auto (follow VS Code)",
      languageEn: "English",
      languageRu: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439",
      appearanceSection: "Appearance",
      appearanceNote: "Chat text and composer size in the panel.",
      fontSize: "Font size",
      fontSizeHint: "Applies to messages and the input field.",
      fontSizeValue: /* @__PURE__ */ __name((n) => `${n} px`, "fontSizeValue"),
      fontSizePreview: "The agent will reply at this size.",
      tls: "TLS",
      validateTls: "Validate TLS certificate",
      supportsVision: "Supports images (vision)",
      agentBehavior: "Agent behavior",
      advancedSettings: "Advanced",
      commitMessages: "Commit messages",
      commitMessagesNote: "Generate SCM commit messages from the diff. Pick at least one model below.",
      commitGeneration: "Generation",
      commitStorage: "Save location",
      commitScope: "Apply to",
      commitScopeGlobal: "All workspaces",
      commitScopeWorkspace: "This workspace",
      commitScopeWorkspaceNamed: /* @__PURE__ */ __name((name) => name ? `This workspace (${name})` : "This workspace", "commitScopeWorkspaceNamed"),
      commitScopeHint: "Where these settings are saved.",
      commitLanguage: "Language",
      commitLanguageAuto: "Auto (follow UI language)",
      commitModel: "Model",
      commitModels: "Models",
      commitModelEmpty: "Auto (light model)",
      visionRoutingTitle: "Images (vision)",
      visionRoutingNote: "Preferred models that describe screenshots when the chat model is text-only or weak at vision (flash / mini). First enabled match wins.",
      visionModels: "Preferred vision models",
      commitPrompt: "Prompt / rule",
      commitPromptEmpty: "Empty \u2014 project rules, then the built-in default.",
      commitPromptPlaceholder: "Optional. Example: write short English commit messages focused on why.",
      figma: "Figma",
      mcpServers: "MCP Servers",
      mcpServersNote: "Manage MCP connections used by Harbor Agents (Figma and more).",
      skillsSection: "Skills",
      skillsNote: "Skills are SKILL.md packs that load when relevant. Put them in the project or global folders listed below.",
      skillsEnabled: "Enable skills",
      skillsRefresh: "Refresh",
      skillsAddFolder: "Add folder",
      skillsOpenHarbor: "Open workspace folder",
      skillsOpenGlobal: "Open global folder",
      skillsListTitle: "Installed skills",
      skillsFoldersTitle: "Where Harbor looks",
      skillsFoldersDisabledHint: "A disabled folder is not sent to the model.",
      skillsEmpty: "",
      skillsSourceWorkspace: "This workspace",
      skillsSourceGlobal: "All workspaces",
      skillsSourceExtra: "Extra folder",
      skillsOpen: "Open",
      skillsRemoveFolder: "Remove",
      skillsBuiltinFolder: "Built-in",
      pluginsSection: "Plugins",
      pluginsNote: "Plugins extend Harbor with skills, slash commands, rules and MCP servers. Write your own: a folder with harbor-plugin.json plus markdown. Install from a local folder, git repo, tarball or npm package.",
      pluginsInstall: "Install",
      pluginsRefresh: "Refresh",
      pluginsInstallPlaceholder: "Local folder, git URL, .tgz or npm package",
      pluginsScopeGlobal: "All workspaces",
      pluginsScopeWorkspace: "This workspace",
      pluginsWorkspaceOptIn: "Off until you turn it on \u2014 its hooks and tools run without approval",
      pluginsEmpty: "No plugins installed.",
      pluginsStateHint: "A disabled plugin contributes nothing. On/off state is shared between VS Code and WebStorm.",
      pluginsUninstall: "Remove",
      pluginsOpen: "Open folder",
      pluginsSettings: "Plugin settings",
      pluginsSave: "Save",
      pluginsProblems: "Problems",
      pluginsInstalled: /* @__PURE__ */ __name((name, path) => `Plugin "${name}" installed${path ? ` \u2192 ${path}` : ""}`, "pluginsInstalled"),
      pluginsUpdated: /* @__PURE__ */ __name((name, path) => `Plugin "${name}" updated${path ? ` \u2192 ${path}` : ""}`, "pluginsUpdated"),
      pluginsInstallFailed: /* @__PURE__ */ __name((error) => `Plugin install failed${error ? `: ${error}` : ""}`, "pluginsInstallFailed"),
      pluginsLabelSkills: "skills",
      pluginsLabelCommands: "commands",
      pluginsLabelRules: "rules",
      pluginsLabelMcp: "MCP servers",
      mcpServersOpen: "Open connection list",
      mcpSubtitle: "Manage MCP server configurations used by Harbor Agents.",
      mcpSearchPlaceholder: "Search MCP servers...",
      mcpConfigured: "Configured MCP servers",
      mcpConfiguredCount: /* @__PURE__ */ __name((n) => n === 1 ? "1 item" : `${n} items`, "mcpConfiguredCount"),
      mcpEmpty: "No MCP servers yet.",
      mcpBadgeUser: "User",
      mcpBadgeTools: /* @__PURE__ */ __name((n) => `${n} tools`, "mcpBadgeTools"),
      mcpEditNote: "Connect Figma via browser OAuth. Personal Access Token is an optional fallback.",
      mcpCustomTitleNew: "Add MCP server",
      mcpCustomTitleEdit: "Edit MCP server",
      mcpCustomName: "Name",
      mcpCustomTransport: "Transport",
      mcpCustomCommand: "Command",
      mcpCustomArgs: "Args",
      mcpCustomEnv: "Env (KEY=value per line)",
      mcpCustomCwd: "Working directory (optional)",
      mcpCustomUrl: "URL",
      mcpCustomToken: "Bearer token (optional)",
      mcpJiraTokenLabel: "Jira Personal Access Token",
      mcpJiraUrlLabel: "Jira URL",
      mcpConfluenceUrlLabel: "Confluence URL",
      mcpConfluenceTokenLabel: "Confluence Personal Access Token",
      mcpConfluenceUrlRequired: "Enter the Confluence URL.",
      mcpConfluenceTokenRequired: "Paste the Confluence Personal Access Token.",
      mcpConfluenceTokenEmpty: "Paste the PAT (Confluence profile \u2192 Personal Access Tokens)",
      mcpPresetConfluence: "Confluence",
      mcpPresetConfluenceNote: "Enter the Confluence URL and a Personal Access Token \u2014 Harbor connects to Confluence itself (built-in tools: search, read pages as Markdown, create / update pages, comments, labels; nothing to install), trusts the corporate certificate and finds the internal address via the VPN. After a successful check it writes a Confluence section to AGENTS.md and token-free MCP configs for other agent tools.",
      mcpJiraAdvancedShow: "Advanced settings",
      mcpJiraAdvancedHide: "Hide advanced settings",
      mcpJiraUrlRequired: "Enter the Jira URL.",
      mcpJiraTokenRequired: "Paste the Jira Personal Access Token.",
      mcpJiraTokenSaved: "Saved \u2014 leave empty to keep, paste a new one to replace",
      mcpJiraTokenEmpty: "Paste the PAT (Jira profile \u2192 Personal Access Tokens)",
      mcpCustomSave: "Save & Connect",
      mcpNameRequired: "Enter a server name.",
      mcpCommandRequired: "Enter a command for stdio.",
      mcpUrlRequired: "Enter a URL for HTTP.",
      mcpPresetsLabel: "Quick add",
      mcpPresetPlaywright: "Playwright",
      mcpPresetGithub: "GitHub",
      mcpPresetJira: "Jira",
      mcpPresetChromeDevtools: "Chrome DevTools",
      mcpPresetJiraNote: "Enter the Jira URL and a Personal Access Token \u2014 Harbor connects to Jira itself (built-in tools, nothing to install), trusts the corporate certificate and finds the internal address via the VPN. After a successful check it writes a Jira section to AGENTS.md and token-free MCP configs for other agent tools.",
      mcpPresetPlaywrightNote: "Browser via Playwright MCP (navigate, snapshot, click). Needs Node.js / npx. To drive your own Chrome/Edge with its logins, install the \u201CPlaywright Extension\u201D and replace --headless with --extension.",
      mcpPresetChromeDevtoolsNote: "Chrome DevTools MCP: console, network, performance, screenshots, clicks. Needs Node.js / npx. To attach to your open Chrome (144+), enable chrome://inspect/#remote-debugging and add --autoConnect.",
      mcpPresetGithubNote: "GitHub remote MCP. Paste a Personal Access Token into Bearer token, then Save & Connect.",
      mcpPresetAlready: /* @__PURE__ */ __name((name) => `\xAB${name}\xBB is already in the list \u2014 open settings on the card to edit.`, "mcpPresetAlready"),
      mcpEnable: "Enable",
      mcpReconnect: "Reconnect",
      figmaEnable: "Enable Figma MCP",
      figmaStatusDisconnected: "Status: Disconnected",
      figmaStatusConnecting: "Status: Connecting\u2026",
      figmaStatusConnected: /* @__PURE__ */ __name((mode, n) => `Status: Connected (${mode || "MCP"}${typeof n === "number" ? `, ${n} tools` : ""})`, "figmaStatusConnected"),
      figmaStatusError: /* @__PURE__ */ __name((msg) => msg ? `Status: Error \u2014 ${msg}` : "Status: Error", "figmaStatusError"),
      providerConnUnknown: "Status: Unknown",
      providerConnConnecting: "Status: Connecting\u2026",
      providerConnConnected: /* @__PURE__ */ __name((name) => name ? `Status: Connected \xB7 ${name}` : "Status: Connected", "providerConnConnected"),
      providerConnError: /* @__PURE__ */ __name((msg) => msg ? `Status: Offline (${msg})` : "Status: Offline", "providerConnError"),
      providerConnShortUnknown: "Unknown",
      providerConnShortConnecting: "Connecting\u2026",
      providerConnShortConnected: "Connected",
      providerConnShortError: /* @__PURE__ */ __name((msg) => msg ? `Offline (${msg})` : "Offline", "providerConnShortError"),
      figmaConnect: "Connect Figma",
      figmaDisconnect: "Disconnect",
      figmaPatNote: "Optional fallback: create a token in Figma \u2192 Settings \u2192 Security \u2192 Personal access tokens, paste it here, then Connect with token.",
      figmaPatLabel: "Personal Access Token",
      figmaPatConnect: "Connect with token",
      figmaNeedsConnectToast: "Figma is not connected \u2014 open Settings \u2192 MCP Servers \u2192 Connect Figma",
      figmaOpenTokenHelp: "Open token settings",
      backToSettings: "Back to settings",
      systemPrompt: "System prompt",
      systemPromptEmpty: "Empty",
      agentExecution: "Execution",
      agentInterface: "Interface",
      soundNotifications: "Sound notifications",
      soundNotificationsNote: "Signal when the agent finishes a turn.",
      parallelAgents: "Parallel agents",
      parallelAgentsNote: "Child agents. In Plan and Ask they only read.",
      subagentsMaxConcurrentLabel: "Max parallel agents",
      subagentsTimeoutLabel: "Timeout per agent (ms, 0 = off)",
      subagentsMaxResultCharsLabel: "Result limit (chars)",
      subagentsMaxDepthLabel: "Max nesting depth",
      parallelToolCalls: "Parallel tool calls",
      parallelToolCallsNote: "Independent tools from one response run together.",
      autoCompact: "Auto compact",
      autoCompactNote: "Compress the chat at 75% of the model window.",
      promptSuggestions: "Prompt suggestions",
      promptSuggestionsNote: "Suggest your next message in the empty composer. Tab accepts.",
      toolsAutoApprove: "Auto-approve tools",
      toolsAutoApproveNote: "No prompt. Off \u2014 ask every time.",
      approvalReads: "Reads",
      approvalReadsNote: "read_files, search_codebase, skills",
      approvalWeb: "Web fetch",
      approvalWebNote: "fetch_web_content",
      approvalEdits: "Edits",
      approvalEditsNote: "editor, apply_patch",
      approvalCommands: "Commands",
      approvalCommandsNote: "run_commands (terminal)",
      approvalMcp: "MCP tools",
      approvalMcpNote: "Figma and custom MCP servers",
      approvalSubagents: "Subagents",
      approvalSubagentsNote: "spawn_agent",
      approvalPlan: "Plan tools",
      approvalPlanNote: "update_todo, inspect_images",
      approvalInherit: "Follow main",
      approvalAuto: "Always allow",
      approvalAsk: "Always ask",
      turnContext: "Turn context on follow-ups",
      turnContextNote: "IDE block re-sent with every follow-up turn. Slim keeps git + diagnostics + editor state.",
      turnContextFull: "Full",
      turnContextSlim: "Slim",
      turnContextNone: "None",
      checkpoints: "Workspace checkpoints",
      checkpointsNote: "Git snapshot at the start of a turn. The card rolls back files.",
      checkpointRestore: "Restore workspace files from this checkpoint?",
      checkpointCompare: "Compare checkpoint with workspace",
      todoPlanTitle: "Plan",
      todoPlanStepDone: "done",
      todoPlanStepInProgress: "in progress",
      todoPlanStepPending: "pending",
      cancelledByUser: "Cancelled by user",
      selectionHints: "Selection hints",
      selectionHintsNote: "Action chip over selected code.",
      model: "Model",
      provider: "Provider",
      mode: "Mode",
      intelligence: "Intelligence",
      tddToggle: "TDD",
      tddToggleTitle: "TDD mode: red-green-refactor \u2014 tests first for behavior changes",
      reasonOff: "Off",
      reasonLow: "Low",
      reasonMedium: "Medium",
      reasonHigh: "High",
      reasonExtraHigh: "Extra high",
      close: "Close",
      cancel: "Cancel",
      done: "Done",
      search: "Search",
      searchChat: "Search chat",
      searchResults: "Search results",
      taskPlaceholder: "Task for the agent... (@ for file)",
      add: "Add",
      file: "File",
      send: "Send",
      stop: "Stop",
      queue: "Queue",
      queueRemove: "Remove from queue",
      queueFull: "Message queue is full (10).",
      queuePending: "Queued messages",
      runFailedSummary: "Error",
      runFailedTransport: "Model server error: API 500. Send the request again.",
      errorShowDetail: "Show full error",
      errorHideDetail: "Hide full error",
      contextUsage: "Context usage",
      contextPopTitle: "Context",
      contextPopUsed: /* @__PURE__ */ __name((pct) => `Used: ${pct} %`, "contextPopUsed"),
      contextPopUsedBeforeCompact: /* @__PURE__ */ __name((pct) => `Used: ${pct} % before auto compact`, "contextPopUsedBeforeCompact"),
      contextPopBudget: /* @__PURE__ */ __name((trigger, win) => `Auto compact at ${trigger} of the ${win} window`, "contextPopBudget"),
      contextBufferHint: "The part of the window above the auto-compact threshold: the chat never gets there \u2014 the runtime compacts the history at the threshold.",
      contextCatMessages: "Messages",
      contextCatSystemTools: "System tools",
      contextCatMcpTools: "MCP tools",
      contextCatSystemPrompt: "System prompt",
      contextCatSkills: "Skills",
      contextCatMemoryFiles: "Memory files",
      contextCatMcpInstructions: "MCP server instructions",
      contextCatAutocompactBuffer: "Autocompact buffer",
      contextCatFreeSpace: "Free space",
      contextCatMcpToolsDeferred: "MCP tools (deferred)",
      contextCatSystemToolsDeferred: "System tools (deferred)",
      contextDeferredHint: "Behind the <server>_read / _write dispatchers: not sent with requests, the full schema is loaded on demand.",
      contextListMcpTools: "MCP tools",
      contextListMemoryFiles: "Memory files",
      contextPopEmpty: "The breakdown appears after the next model request in this chat.",
      contextPopCalibrated: "Character-based estimate, scaled to the prompt tokens reported by the API.",
      contextPopEstimated: "Character-based estimate: the API did not report usage.",
      contextStatLastRequest: "Last request",
      contextStatCached: /* @__PURE__ */ __name((total, cached, pct) => `${total} \xB7 cached ${cached} (${pct} %)`, "contextStatCached"),
      contextStatChatTotal: "Chat total",
      contextStatIn: "in",
      contextStatOut: "out",
      contextStatCacheRead: "cache read",
      contextStatCacheWrite: "cache write",
      noModels: "No models",
      noModelsInSettings: "No models in settings",
      noFiles: "No files",
      searching: "Searching...",
      copied: "Copied",
      copy: "Copy",
      cut: "Cut",
      paste: "Paste",
      selectAll: "Select all",
      agent: "Agent",
      plan: "Plan",
      ask: "Ask",
      auto: "Auto",
      branch: "Branch",
      branchDefault: "Branch",
      regenerateLast: "Regenerate last answer",
      deleteBranch: "Delete branch",
      nothingFound: "Nothing found",
      you: "You",
      addProviderFirst: "Add a provider first",
      newProvider: "New Provider",
      gennadiyLogin: "Sign in",
      gennadiyLoginHint: "Corporate login via Keycloak (gennadiy auth login).",
      providerSignIn: "Sign in",
      providerSignInHint: "Sign in to this provider (plugin script).",
      providerSignInSso: "Sign in with SSO",
      providerSigningIn: "Signing in\u2026",
      providerSignedInAs: /* @__PURE__ */ __name((email) => email ? `Signed in: ${email}` : "Signed in", "providerSignedInAs"),
      providerSignInFailed: /* @__PURE__ */ __name((message) => message ? `Sign-in failed: ${message}` : "Sign-in failed", "providerSignInFailed"),
      providerAuthRequired: "Sign-in required",
      providerTitle: "Provider",
      promptCacheLabel: "Prompt cache",
      promptCacheHint: "Emit Anthropic-style cache_control markers \u2014 on by default: cached prompt prefixes are cheaper and replies start faster. Turn off for strict OpenAI (it rejects the marker with 400).",
      protocolLabel: "Protocol",
      protocolHint: 'Wire format the endpoint speaks. Use "Anthropic" for proxies that accept only the Messages API.',
      providerIdRequired: "Enter a provider id.",
      providerBaseUrlRequired: "Enter a base URL.",
      noProvidersYet: "No providers yet \u2014 add at least one.",
      providerExists: /* @__PURE__ */ __name((id) => `Provider "${id}" already exists.`, "providerExists"),
      pasteModelJson: "Paste JSON with a model list.",
      invalidJson: "Invalid JSON.",
      noModelListInJson: "No model list found in the JSON.",
      noModelsWithId: "The JSON does not contain any model with an id.",
      importFailed: "Import failed.",
      listCopied: "List copied to clipboard.",
      jsonFilledBelow: "JSON filled into the field below.",
      apply: "Apply",
      addModels: "Add Models",
      modelSettings: "Model Settings",
      modelsAddedFromJson: "Models from JSON were added.",
      modelIdRequired: "Enter a model id.",
      providerRequired: "Choose a provider (or add one first).",
      fetchModels: "Fetch models",
      fetchModelsTitle: "Fetch models",
      fetchModelsNote: "Select models to add from the provider API.",
      fetchModelsFromApi: "From API",
      fetchModelsManual: "Manual",
      fetchModelsJson: "JSON",
      fetchModelsApiNote: "Loads model ids from the provider\u2019s /models endpoint.",
      fetchModelsLoading: "Loading models\u2026",
      fetchModelsEmpty: "No models returned by the API.",
      fetchModelsNoneNew: /* @__PURE__ */ __name((n) => n === 1 ? "The only model from the API is already in the list." : `All ${n} models from the API are already in the list.`, "fetchModelsNoneNew"),
      fetchModelsNoneSelected: "Select at least one new model.",
      fetchModelsNeedProvider: "Choose a provider with a base URL first.",
      fetchModelsNeedBaseUrl: "Set a base URL for this provider first.",
      fetchModelsAlready: "Already added",
      fetchModelsSelectNew: "Select new",
      fetchModelsAddSelected: "Sync",
      fetchModelsWillRemove: "No longer listed by the provider \u2014 will be removed",
      fetchModelsFilter: "Filter",
      fetchModelsCount: /* @__PURE__ */ __name((total, neu, removed) => [
        neu > 0 ? `${neu} new` : "",
        removed > 0 ? `${removed} to remove` : "",
        `${total} from API`
      ].filter(Boolean).join(" \xB7 "), "fetchModelsCount"),
      fetchModelsDone: /* @__PURE__ */ __name((a, skipped, removed) => `Added ${a} model(s).` + (removed > 0 ? ` Removed ${removed}.` : "") + (skipped > 0 ? ` ${skipped} already in the list.` : ""), "fetchModelsDone"),
      fetchModelsFailed: /* @__PURE__ */ __name((msg) => `Could not fetch models: ${msg}`, "fetchModelsFailed"),
      name: "Name",
      contextInput: "Context (input)",
      responseOutput: "Response (output)",
      status: "Status",
      favorite: "Favorite",
      enabled: "Enabled",
      disabled: "Disabled",
      yes: "Yes",
      no: "No",
      listEmptyAddModel: "List is empty \u2014 add a model.",
      noId: "No id",
      enable: "Enable",
      disable: "Disable",
      modelParameters: "Model parameters",
      addToFavorites: "Add to favorites",
      removeFromFavorites: "Remove from favorites",
      defaultProviderName: "Default",
      noModes: "No modes.",
      readOnly: "read only",
      builtIn: "built-in",
      edit: "Edit",
      newMode: "New Mode",
      enterModeName: "Enter a mode name",
      modeDescription: "Description",
      modeTools: "Tools",
      modeToolsAgent: "Agent \u2014 read and edit",
      modeToolsReadonly: "Read only",
      modePrompt: "Mode prompt",
      modePromptPlaceholder: "Instructions for this mode...",
      modeNamePlaceholder: "e.g. Review",
      modeDescriptionPlaceholder: "Short tooltip text",
      modeColor: "Color",
      modeColorNone: "None",
      modeColorCustom: "Custom",
      modeColorHint: "Composer border and user messages in this mode.",
      archiveEmpty: "Archive is empty.",
      restore: "Restore",
      delete: "Delete",
      deleteAll: "Delete all",
      noAgentsYet: "No agents yet. Click + to create one.",
      rename: "Rename",
      openFile: "Open file",
      openChanges: "Open changes",
      openSourceControl: "Open Source Control",
      editMessage: "Edit message",
      saveAndResend: "Save and resend",
      attachFile: "Attach file",
      currentModelNoImages: "Current model does not support images",
      addMode: "+ Add mode",
      modelNoImages: "This model does not support images",
      tooManySelections: "Too many selections",
      remove: "Remove",
      contextLabel: /* @__PURE__ */ __name((tip) => `Context: ${tip}`, "contextLabel"),
      line: /* @__PURE__ */ __name((n) => `line ${n}`, "line"),
      lines: /* @__PURE__ */ __name((a, b) => `lines ${a}\u2013${b}`, "lines"),
      stepsZero: "0 steps",
      showSteps: "Show steps",
      hideSteps: "Hide steps",
      showThinking: "Show thoughts",
      hideThinking: "Hide thoughts",
      runErrors: /* @__PURE__ */ __name((n) => n === 1 ? "1 error" : `${n} errors`, "runErrors"),
      todoPlanMinimize: "Collapse plan to a chip",
      todoPlanExpand: "Expand plan",
      todoPlanIncomplete: "not finished",
      todoPlanStale: /* @__PURE__ */ __name((n) => `Plan not updated \xB7 ${n} ${n === 1 ? "edit" : "edits"} since`, "todoPlanStale"),
      codeWrap: "Wrap lines",
      codeCopy: "Copy code",
      codeSource: "Show source",
      welcomeTitle: "What are we working on?",
      welcomeSuggestExplain: "Explain how this project is structured",
      welcomeSuggestFix: "Find and fix problems in the open file",
      welcomeSuggestTests: "Write tests for the selected code",
      welcomeSuggestPlan: "Plan a new feature step by step",
      welcomeHintMention: "attach a file",
      welcomeHintSlash: "commands",
      welcomeHintSelection: "selection to chat",
      welcomeRecent: "Recent agents",
      feedShowAll: /* @__PURE__ */ __name((n) => n > 0 ? `Show all \xB7 ${n} lines` : "Show all", "feedShowAll"),
      feedCollapse: "Collapse",
      feedShowPlan: /* @__PURE__ */ __name((n) => n > 0 ? `Show plan \xB7 ${n} lines` : "Show plan", "feedShowPlan"),
      feedJumpNew: "New",
      feedJumpLatest: "Jump to latest",
      feedStickyTitle: "Back to the start of this turn",
      feedTurnMap: "Chat turns",
      agentsGroupPinned: "Pinned",
      agentsGroupToday: "Today",
      agentsGroupYesterday: "Yesterday",
      agentsGroupWeek: "This week",
      agentsGroupEarlier: "Earlier",
      agentsFilter: "Filter agents",
      agentsFilterEmpty: "No agents match",
      agentMenu: "Agent actions",
      agentRename: "Rename",
      agentPin: "Pin",
      agentUnpin: "Unpin",
      agentDuplicate: "Duplicate",
      agentArchive: "Archive",
      agentDelete: "Delete",
      agentUnread: "New result",
      agentPinned: "Pinned",
      agentRunErrorShort: "Error",
      agentRunRunning: "Running",
      agentRunDone: "Done",
      agentRunError: "Finished with an error",
      providersEmptyTitle: "Connect your first model",
      providersEmptyNote: "Pick a provider to prefill its address \u2014 then add an API key. Requests go only to the API you choose.",
      providersEmptyCustom: "Other OpenAI-compatible",
      thinkingLabel: "Thoughts",
      thinkingWorking: "Thoughts\u2026",
      textStepLabel: "Note",
      visionDescTitle: "Screenshot description",
      zoomImage: "Zoom image",
      stepsOne: "1 step",
      stepsMany: /* @__PURE__ */ __name((n) => `${n} steps`, "stepsMany"),
      toolHumanRead: /* @__PURE__ */ __name((path) => path ? `read ${path}` : "read", "toolHumanRead"),
      toolHumanWrite: /* @__PURE__ */ __name((path) => path ? `write ${path}` : "write", "toolHumanWrite"),
      toolHumanReplace: /* @__PURE__ */ __name((path) => path ? `edit ${path}` : "edit", "toolHumanReplace"),
      toolHumanList: /* @__PURE__ */ __name((path) => path ? `list ${path}` : "list", "toolHumanList"),
      toolHumanSearch: /* @__PURE__ */ __name((query) => query ? `search ${query}` : "search", "toolHumanSearch"),
      toolHumanRun: /* @__PURE__ */ __name((cmd) => cmd ? `run ${cmd}` : "run", "toolHumanRun"),
      toolHumanFetch: /* @__PURE__ */ __name((url) => url ? `Fetch ${url}` : "Fetch URL", "toolHumanFetch"),
      toolHumanHttp: /* @__PURE__ */ __name((s) => s ? `HTTP ${s}` : "HTTP request", "toolHumanHttp"),
      toolHumanOpen: /* @__PURE__ */ __name((url) => url ? `Open ${url}` : "Open URL", "toolHumanOpen"),
      toolHumanScreenshot: /* @__PURE__ */ __name((url) => url ? `Screenshot ${url}` : "Screenshot URL", "toolHumanScreenshot"),
      toolHumanBrowserNav: /* @__PURE__ */ __name((url) => url ? `Browser \xB7 ${url}` : "Browser navigate", "toolHumanBrowserNav"),
      toolHumanBrowserSnap: "Browser snapshot",
      toolHumanBrowserClick: "Browser click",
      toolHumanBrowserType: "Browser type",
      toolHumanBrowserClose: "Browser close",
      toolHumanDiagnostics: "Diagnostics",
      toolHumanVisionAttached: "Vision \xB7 attached screenshot",
      toolHumanVisionPageUrl: "Vision \xB7 page URL",
      toolHumanScreenshotExplore: "Explore \xB7 screenshot probes",
      toolHumanSpawn: /* @__PURE__ */ __name((task) => task ? `Sub-agent \xB7 ${task}` : "Sub-agent", "toolHumanSpawn"),
      toolSpawnError: /* @__PURE__ */ __name((err) => err ? `error: ${err}` : "error", "toolSpawnError"),
      subagentBadge: /* @__PURE__ */ __name((name, role) => {
        const n = String(name || "").trim();
        const r = String(role || "").trim();
        if (n && r && n !== r) return `${r} \xB7 ${n}`;
        return n || r || "Sub-agent";
      }, "subagentBadge"),
      subagentUsage: /* @__PURE__ */ __name((tokens) => Number(tokens) > 0 ? `${Math.round(Number(tokens))} tok` : "", "subagentUsage"),
      cancelSubagent: "Cancel sub-agent",
      toolHumanMcp: /* @__PURE__ */ __name((name) => name ? `MCP \xB7 ${name}` : "MCP", "toolHumanMcp"),
      toolHumanTool: /* @__PURE__ */ __name((name) => name || "Tool", "toolHumanTool"),
      toolHumanCreate: /* @__PURE__ */ __name((path) => path ? `Create ${path}` : "Create file", "toolHumanCreate"),
      toolHumanAskQuestion: /* @__PURE__ */ __name((q) => q ? `Ask: ${q}` : "Ask question", "toolHumanAskQuestion"),
      toolHumanSubmitExit: "Submit final answer",
      toolHumanSkill: /* @__PURE__ */ __name((name) => name ? `Skill \xB7 ${name}` : "Skill", "toolHumanSkill"),
      toolHumanActivate: /* @__PURE__ */ __name((names) => names ? `Activate \xB7 ${names}` : "Activate tools", "toolHumanActivate"),
      toolHumanActivateList: "Tool catalog",
      toolHumanApplyPatch: "Apply patch",
      toolMetricLines: "lines",
      toolMetricExit: "exit",
      toolWorking: "Working\u2026",
      runWorking: "Running",
      runDone: "Done",
      /** Tooltip: TTFT → total (e.g. "1.2 → 18.6 s"). Summary shows total only. */
      runTiming: /* @__PURE__ */ __name((ttft, total) => `${ttft} \u2192 ${total}`, "runTiming"),
      /** Unit for the turn's output-token speed next to the run time. */
      tokenSpeedUnit: "tok/s",
      toolReading: "Reading\u2026",
      toolListing: "Listing\u2026",
      toolSearching: "Searching\u2026",
      toolWriting: "Writing\u2026",
      toolRunning: "Running\u2026",
      toolFetching: "Fetching\u2026",
      toolOpening: "Opening\u2026",
      toolMcp: "MCP\u2026",
      toolVision: "Vision\u2026",
      toolExploring: "Exploring\u2026",
      toolKindRead: "read",
      toolKindWrite: "write",
      toolKindReplace: "replace",
      toolKindList: "list",
      toolKindSearch: "search",
      toolKindRun: "run",
      toolKindFetch: "fetch",
      toolKindOpen: "open",
      toolKindMcp: "mcp",
      toolKindVision: "Vision",
      toolKindExplore: "explore",
      toolKindTool: "tool",
      toolTypeCount: /* @__PURE__ */ __name((kind, n) => n > 1 ? `${kind} \xD7${n}` : kind, "toolTypeCount"),
      toolFiles: /* @__PURE__ */ __name((n) => n === 1 ? "1 file" : `${n} files`, "toolFiles"),
      doneImport: /* @__PURE__ */ __name((a, u, t2) => `Done: +${a}, updated ${u}, total ${t2}.`, "doneImport"),
      changedFiles: /* @__PURE__ */ __name((n, a, d) => `Changed files: ${n} \xB7 +${a} \u2212${d}`, "changedFiles"),
      commitAndPush: "Commit and push",
      commitAndPushShort: "Commit",
      changesTag: "Changes",
      taskForMode: /* @__PURE__ */ __name((label) => `Task (${label})... (@ for file)`, "taskForMode"),
      modePlaceholder: /* @__PURE__ */ __name((label) => `${label}... (@ for file)`, "modePlaceholder"),
      failedReadFile: "Failed to read file",
      slashModeSwitched: /* @__PURE__ */ __name((label) => `Mode: ${label}`, "slashModeSwitched"),
      inputRiskTitle: "Check before sending",
      inputRiskSecrets: /* @__PURE__ */ __name((kinds) => `Looks like a secret: ${kinds}. It would be sent to the model provider.`, "inputRiskSecrets"),
      inputRiskInjection: "The text contains instruction-override markers (prompt injection) \u2014 typical for pasted content.",
      inputRiskInvisible: /* @__PURE__ */ __name((n) => `Hidden Unicode characters: ${n} (zero-width / bidi / tag characters).`, "inputRiskInvisible"),
      inputRiskDanger: /* @__PURE__ */ __name((kinds) => `Destructive command: ${kinds}. The agent may actually run it.`, "inputRiskDanger"),
      inputRiskMask: "Mask secrets",
      inputRiskStrip: "Remove hidden characters",
      inputRiskSendAnyway: "Send as is",
      inputRiskCancel: "Cancel",
      slashInitDefault: "Inspect this repository and create or update AGENTS.md at the workspace root. Start from what exists: if AGENTS.md or similar agent docs (CLAUDE.md, .cursor/rules) are already present, read them first and update in place \u2014 keep valid hand-written sections, fix only what is stale or missing; do not overwrite useful content. Explore briefly and with purpose \u2014 a few tool rounds, not the whole tree: manifests (package.json and similar), README, top-level folder layout, docs/, build/test/CI configs, and 2\u20133 key entry-point files. Write AGENTS.md as a dense orientation guide for a coding agent: what the project is (1\u20132 lines); an area \u2192 where table (entry points, main folders, key files); exact build/run/test commands taken from configs; non-obvious architecture/runtime notes; conventions and hard constraints, especially what the agent must NOT do; gotchas and the best next steps. Every line must be specific and non-obvious \u2014 no generic advice, no restating the README. Match the language of the existing docs (or the user's language if none). Use write_file or search_replace, then briefly confirm in chat what you wrote.",
      slashInitWithTarget: /* @__PURE__ */ __name((target) => `Inspect ${target} in this repository and create or update AGENTS.md at the workspace root with a focus on that part. Start from what exists: if AGENTS.md or similar agent docs (CLAUDE.md, .cursor/rules) already cover this area, read them first and update in place \u2014 keep valid hand-written sections, fix only what is stale or missing. Explore briefly and with purpose \u2014 a few tool rounds, not the whole tree: ${target} layout, related manifests and build/test configs, and 2\u20133 key files. Write a dense orientation guide for a coding agent: what this part does (1\u20132 lines); an area \u2192 where table for ${target}; exact commands taken from configs; how it fits the rest of the project; non-obvious architecture/runtime notes; conventions and hard constraints, especially what the agent must NOT do; risks, gotchas and the best next steps. Every line must be specific and non-obvious \u2014 no generic advice, no restating the README. Match the language of the existing docs (or the user's language if none). Use write_file or search_replace, then briefly confirm in chat what you wrote.`, "slashInitWithTarget"),
      slashCompactDefault: "Compact this chat into a short working summary. Include: goal, what is already done, important files/symbols, current constraints, open questions, and the exact next step. Keep it concise and easy to continue from.",
      slashCompactWithTarget: /* @__PURE__ */ __name((target) => `Compact this chat into a short working summary focused on ${target}. Include: goal, what is already done, important files/symbols, current constraints, open questions, and the exact next step. Keep it concise and easy to continue from.`, "slashCompactWithTarget"),
      proposedPlanTitle: "Plan",
      proposedPlanBuild: "Build",
      proposedPlanOpenTab: "Preview",
      proposedPlanExpand: "Show plan",
      proposedPlanCollapse: "Hide plan",
      proposedPlanCodeSection: "Plan code",
      proposedPlanCodeBlock: "Code",
      proposedPlanCodeLines: /* @__PURE__ */ __name((n) => n === 1 ? "1 line" : `${n} lines`, "proposedPlanCodeLines"),
      proposedPlanCodeToggle: "Show or hide code",
      proposedPlanCopy: "Copy plan",
      proposedPlanStepsCount: /* @__PURE__ */ __name((n) => n === 1 ? "1 step" : `${n} steps`, "proposedPlanStepsCount"),
      proposedPlanFilesCount: /* @__PURE__ */ __name((n) => n === 1 ? "1 file" : `${n} files`, "proposedPlanFilesCount"),
      proposedPlanMissing: /* @__PURE__ */ __name((names) => `Missing: ${names}`, "proposedPlanMissing"),
      proposedPlanIncompleteHint: "Required plan sections are missing \u2014 ask the agent to complete the plan before Build.",
      proposedPlanSection_goal: "Goal",
      proposedPlanSection_steps: "Steps",
      proposedPlanSection_files: "Affected files",
      proposedPlanSection_verify: "Verification",
      proposedPlanTruncated: "Plan is cut off",
      proposedPlanContinue: "Continue plan",
      proposedPlanContinueHint: "Ask the agent to finish the cut-off plan",
      proposedPlanContinuePrompt: "The plan was cut off. Output the full plan again inside <proposed_plan>\u2026</proposed_plan>, with every section.",
      proposedPlanEdited: "Edited in editor",
      proposedPlanEditedHint: "Plan.md differs from this card \u2014 Build will use the editor version.",
      proposedPlanStatusDone: "Done",
      proposedPlanStatusReady: "Ready to build",
      proposedPlanStatusStreaming: "Writing\u2026",
      proposedPlanContextCount: /* @__PURE__ */ __name((n) => n === 1 ? "1 code location" : `${n} code locations`, "proposedPlanContextCount"),
      proposedPlanMissingText_verify: "The agent didn't say how to verify the changes",
      proposedPlanComplete: "Complete",
      proposedPlanCompletePrompt: /* @__PURE__ */ __name((names) => `Complete the plan: add the missing sections (${names}). Output the full plan again inside <proposed_plan>\u2026</proposed_plan>.`, "proposedPlanCompletePrompt"),
      proposedPlanFootHint: "Editable in Plan.md",
      proposedPlanEditBtn: "Edit",
      proposedPlanEditHint: "Open Plan.md in the editor",
      proposedPlanStatusSuperseded: "Superseded",
      proposedPlanImplementBubble: "Build plan",
      proposedPlanImplementPrefix: "Implement the following plan exactly (components, paths, and steps as written \u2014 do not substitute your own):",
      suggestStepsTitle: "Next steps",
      openGeneratedFile: "Open file",
      pluginsSettingFilePath: "path to a file"
    },
    ru: {
      agents: "\u0410\u0433\u0435\u043D\u0442\u044B",
      settings: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438",
      archive: "\u0410\u0440\u0445\u0438\u0432",
      newAgent: "\u041D\u043E\u0432\u044B\u0439 \u0430\u0433\u0435\u043D\u0442",
      backToAgents: "\u041A \u0441\u043F\u0438\u0441\u043A\u0443 \u0430\u0433\u0435\u043D\u0442\u043E\u0432",
      showAgentsList: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0430\u0433\u0435\u043D\u0442\u043E\u0432",
      hideAgentsList: "\u0421\u043A\u0440\u044B\u0442\u044C \u0430\u0433\u0435\u043D\u0442\u043E\u0432",
      closeSettings: "\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438",
      toggleFullscreen: "\u041F\u043E\u043B\u043D\u044B\u0439 \u044D\u043A\u0440\u0430\u043D",
      exitFullscreen: "\u0412\u044B\u0439\u0442\u0438 \u0438\u0437 \u043F\u043E\u043B\u043D\u043E\u0433\u043E \u044D\u043A\u0440\u0430\u043D\u0430",
      saved: "\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E",
      saveFailed: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C",
      providers: "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u044B",
      providersNote: "Base URL \u0438 API key \u0434\u043B\u044F \u043A\u0430\u0436\u0434\u043E\u0433\u043E OpenAI-compatible API. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430, \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u0435\u0433\u043E \u043C\u043E\u0434\u0435\u043B\u0438.",
      pluginBadge: "\u041F\u043B\u0430\u0433\u0438\u043D",
      pluginManagedNote: /* @__PURE__ */ __name((name) => name ? `\u0414\u0430\u0451\u0442 \u043F\u043B\u0430\u0433\u0438\u043D \xAB${name}\xBB \u2014 \u043C\u0435\u043D\u044F\u0435\u0442\u0441\u044F \u0432 Settings \u2192 Plugins` : "\u0414\u0430\u0451\u0442 \u043F\u043B\u0430\u0433\u0438\u043D \u2014 \u043C\u0435\u043D\u044F\u0435\u0442\u0441\u044F \u0432 Settings \u2192 Plugins", "pluginManagedNote"),
      addProvider: "+ \u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440",
      models: "\u041C\u043E\u0434\u0435\u043B\u0438",
      modelsProviders: "\u041C\u043E\u0434\u0435\u043B\u0438 \u0438 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u044B",
      defaultModel: "\u041C\u043E\u0434\u0435\u043B\u044C \u043F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E",
      addModel: "+ \u041C\u043E\u0434\u0435\u043B\u044C",
      newProviderOption: "+ \u041D\u043E\u0432\u044B\u0439 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u2026",
      providerIdLabel: "ID \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430",
      providerNameLabel: "\u0418\u043C\u044F \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430",
      otherProvider: "\u0414\u0440\u0443\u0433\u043E\u0435",
      noProvidersOrModels: "\u041D\u0435\u0442 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u043E\u0432 \u2014 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u0438\u043B\u0438 \u043C\u043E\u0434\u0435\u043B\u044C.",
      selectProviderToSeeModels: "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430, \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u0435\u0433\u043E \u043C\u043E\u0434\u0435\u043B\u0438.",
      noModelsForProvider: "\u0423 \u044D\u0442\u043E\u0433\u043E \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043C\u043E\u0434\u0435\u043B\u0435\u0439.",
      deleteAllModels: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0432\u0441\u0435 \u043C\u043E\u0434\u0435\u043B\u0438 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430",
      deleteAllModelsConfirm: /* @__PURE__ */ __name((n) => `\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0432\u0441\u0435 \u043C\u043E\u0434\u0435\u043B\u0438 (${n})?`, "deleteAllModelsConfirm"),
      baseUrl: "Base URL",
      statusUrl: "URL \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u0430",
      statusUrlHint: "\u041F\u0443\u0441\u0442\u043E = Base URL + /models",
      apiKey: "API Key",
      modes: "\u0420\u0435\u0436\u0438\u043C\u044B",
      modesNote: "Agent, Plan \u0438 Ask \u0432\u0441\u0442\u0440\u043E\u0435\u043D\u044B \u0438 \u0442\u043E\u0436\u0435 \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u0443\u044E\u0442\u0441\u044F. \u041C\u043E\u0436\u043D\u043E \u0434\u043E\u0431\u0430\u0432\u043B\u044F\u0442\u044C \u0438 \u0443\u0434\u0430\u043B\u044F\u0442\u044C \u0441\u0432\u043E\u0438 \u0440\u0435\u0436\u0438\u043C\u044B.",
      addModeShort: "+ \u0420\u0435\u0436\u0438\u043C",
      languageSection: "\u042F\u0437\u044B\u043A",
      pluginUiLanguage: "\u042F\u0437\u044B\u043A \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430 \u043F\u043B\u0430\u0433\u0438\u043D\u0430",
      languageAuto: "\u0410\u0432\u0442\u043E (\u043A\u0430\u043A \u0432 VS Code)",
      languageEn: "English",
      languageRu: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439",
      appearanceSection: "\u0412\u043D\u0435\u0448\u043D\u0438\u0439 \u0432\u0438\u0434",
      appearanceNote: "\u0420\u0430\u0437\u043C\u0435\u0440 \u0442\u0435\u043A\u0441\u0442\u0430 \u0447\u0430\u0442\u0430 \u0438 \u043F\u043E\u043B\u044F \u0432\u0432\u043E\u0434\u0430 \u0432 \u043F\u0430\u043D\u0435\u043B\u0438.",
      fontSize: "\u0420\u0430\u0437\u043C\u0435\u0440 \u0448\u0440\u0438\u0444\u0442\u0430",
      fontSizeHint: "\u0414\u0435\u0439\u0441\u0442\u0432\u0443\u0435\u0442 \u043D\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0438 \u043F\u043E\u043B\u0435 \u0432\u0432\u043E\u0434\u0430.",
      fontSizeValue: /* @__PURE__ */ __name((n) => `${n} px`, "fontSizeValue"),
      fontSizePreview: "\u0410\u0433\u0435\u043D\u0442 \u0431\u0443\u0434\u0435\u0442 \u043E\u0442\u0432\u0435\u0447\u0430\u0442\u044C \u0442\u0430\u043A\u0438\u043C \u0440\u0430\u0437\u043C\u0435\u0440\u043E\u043C.",
      tls: "TLS",
      validateTls: "\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0442\u044C TLS-\u0441\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0442",
      supportsVision: "\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u043A\u0430 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0439 (vision)",
      agentBehavior: "\u041F\u043E\u0432\u0435\u0434\u0435\u043D\u0438\u0435 \u0430\u0433\u0435\u043D\u0442\u0430",
      advancedSettings: "\u0414\u043E\u043F. \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438",
      commitMessages: "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u043A\u043E\u043C\u043C\u0438\u0442\u043E\u0432",
      commitMessagesNote: "\u0413\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043A\u043E\u043C\u043C\u0438\u0442\u0430 \u0432 SCM \u043F\u043E diff. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u043D\u0443 \u043C\u043E\u0434\u0435\u043B\u044C \u043D\u0438\u0436\u0435.",
      commitGeneration: "\u0413\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F",
      commitStorage: "\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F",
      commitScope: "\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C \u043A",
      commitScopeGlobal: "\u0412\u0441\u0435 workspace",
      commitScopeWorkspace: "\u042D\u0442\u043E\u0442 workspace",
      commitScopeWorkspaceNamed: /* @__PURE__ */ __name((name) => name ? `\u042D\u0442\u043E\u0442 workspace (${name})` : "\u042D\u0442\u043E\u0442 workspace", "commitScopeWorkspaceNamed"),
      commitScopeHint: "\u041A\u0443\u0434\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u044D\u0442\u0438 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438.",
      commitLanguage: "\u042F\u0437\u044B\u043A",
      commitLanguageAuto: "\u0410\u0432\u0442\u043E (\u043A\u0430\u043A \u044F\u0437\u044B\u043A \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430)",
      commitModel: "\u041C\u043E\u0434\u0435\u043B\u044C",
      commitModels: "\u041C\u043E\u0434\u0435\u043B\u0438",
      commitModelEmpty: "\u0410\u0432\u0442\u043E (\u043B\u0451\u0433\u043A\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C)",
      visionRoutingTitle: "\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F (vision)",
      visionRoutingNote: "\u041F\u0440\u0435\u0434\u043F\u043E\u0447\u0438\u0442\u0430\u0435\u043C\u044B\u0435 \u043C\u043E\u0434\u0435\u043B\u0438 \u0434\u043B\u044F \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u044F \u0441\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u043E\u0432, \u0435\u0441\u043B\u0438 \u043C\u043E\u0434\u0435\u043B\u044C \u0447\u0430\u0442\u0430 \u0442\u0435\u043A\u0441\u0442\u043E\u0432\u0430\u044F \u0438\u043B\u0438 \u0441\u043B\u0430\u0431\u0430\u044F \u0432 vision (flash / mini). \u0411\u0435\u0440\u0451\u0442\u0441\u044F \u043F\u0435\u0440\u0432\u0430\u044F \u0432\u043A\u043B\u044E\u0447\u0451\u043D\u043D\u0430\u044F.",
      visionModels: "\u041F\u0440\u0435\u0434\u043F\u043E\u0447\u0438\u0442\u0430\u0435\u043C\u044B\u0435 vision-\u043C\u043E\u0434\u0435\u043B\u0438",
      commitPrompt: "\u041F\u0440\u043E\u043C\u043F\u0442 / \u043F\u0440\u0430\u0432\u0438\u043B\u043E",
      commitPromptEmpty: "\u041F\u0443\u0441\u0442\u043E \u2014 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u043F\u0440\u043E\u0435\u043A\u0442\u0430, \u0437\u0430\u0442\u0435\u043C \u0432\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439 \u0434\u0435\u0444\u043E\u043B\u0442.",
      commitPromptPlaceholder: "\u041D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E. \u041F\u0440\u0438\u043C\u0435\u0440: \u043F\u0438\u0448\u0438 \u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0435 \u0440\u0443\u0441\u0441\u043A\u0438\u0435 commit message \u0441 \u0430\u043A\u0446\u0435\u043D\u0442\u043E\u043C \u043D\u0430 \u0437\u0430\u0447\u0435\u043C.",
      figma: "Figma",
      mcpServers: "MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u044B",
      mcpServersNote: "\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F\u043C\u0438 Harbor Agents (Figma \u0438 \u0434\u0440\u0443\u0433\u0438\u0435).",
      skillsSection: "\u0421\u043A\u0438\u043B\u043B\u044B",
      skillsNote: "Skills \u2014 \u043F\u0430\u043A\u0435\u0442\u044B SKILL.md, \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u044E\u0442\u0441\u044F \u043A\u043E\u0433\u0434\u0430 \u043D\u0443\u0436\u043D\u044B. \u041A\u043B\u0430\u0434\u0438\u0442\u0435 \u0438\u0445 \u0432 \u043F\u0430\u043F\u043A\u0438 \u043F\u0440\u043E\u0435\u043A\u0442\u0430 \u0438\u043B\u0438 \u0433\u043B\u043E\u0431\u0430\u043B\u044C\u043D\u0443\u044E \u2014 \u0441\u043F\u0438\u0441\u043E\u043A \u043D\u0438\u0436\u0435.",
      skillsEnabled: "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C skills",
      skillsRefresh: "\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C",
      skillsAddFolder: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043F\u0430\u043F\u043A\u0443",
      skillsOpenHarbor: "\u041F\u0430\u043F\u043A\u0430 \u043F\u0440\u043E\u0435\u043A\u0442\u0430",
      skillsOpenGlobal: "\u0413\u043B\u043E\u0431\u0430\u043B\u044C\u043D\u0430\u044F \u043F\u0430\u043F\u043A\u0430",
      skillsListTitle: "\u0423\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u043D\u044B\u0435 skills",
      skillsFoldersTitle: "\u0413\u0434\u0435 Harbor \u0438\u0449\u0435\u0442",
      skillsFoldersDisabledHint: "\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043D\u0430\u044F \u043F\u0430\u043F\u043A\u0430 \u043D\u0435 \u043E\u0442\u0434\u0430\u0451\u0442\u0441\u044F \u043C\u043E\u0434\u0435\u043B\u0438.",
      skillsEmpty: "",
      skillsSourceWorkspace: "\u042D\u0442\u043E\u0442 \u043F\u0440\u043E\u0435\u043A\u0442",
      skillsSourceGlobal: "\u0412\u0441\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u044B",
      skillsSourceExtra: "\u0414\u043E\u043F. \u043F\u0430\u043F\u043A\u0430",
      skillsOpen: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C",
      skillsRemoveFolder: "\u0423\u0431\u0440\u0430\u0442\u044C",
      skillsBuiltinFolder: "\u0412\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u0430\u044F",
      pluginsSection: "\u041F\u043B\u0430\u0433\u0438\u043D\u044B",
      pluginsNote: "\u041F\u043B\u0430\u0433\u0438\u043D\u044B \u0440\u0430\u0441\u0448\u0438\u0440\u044F\u044E\u0442 Harbor \u0441\u043A\u0438\u043B\u043B\u0430\u043C\u0438, slash-\u043A\u043E\u043C\u0430\u043D\u0434\u0430\u043C\u0438, \u043F\u0440\u0430\u0432\u0438\u043B\u0430\u043C\u0438 \u0438 MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u0430\u043C\u0438. \u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u0441\u0432\u043E\u0439: \u043F\u0430\u043F\u043A\u0430 \u0441 harbor-plugin.json \u0438 markdown-\u0444\u0430\u0439\u043B\u0430\u043C\u0438. \u0423\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0430 \u0438\u0437 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u043F\u0430\u043F\u043A\u0438, git-\u0440\u0435\u043F\u043E\u0437\u0438\u0442\u043E\u0440\u0438\u044F, tarball \u0438\u043B\u0438 npm-\u043F\u0430\u043A\u0435\u0442\u0430.",
      pluginsInstall: "\u0423\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C",
      pluginsRefresh: "\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C",
      pluginsInstallPlaceholder: "\u041F\u0430\u043F\u043A\u0430, git URL, .tgz \u0438\u043B\u0438 npm-\u043F\u0430\u043A\u0435\u0442",
      pluginsScopeGlobal: "\u0412\u0441\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u044B",
      pluginsScopeWorkspace: "\u042D\u0442\u043E\u0442 \u043F\u0440\u043E\u0435\u043A\u0442",
      pluginsWorkspaceOptIn: "\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D, \u043F\u043E\u043A\u0430 \u0432\u044B \u043D\u0435 \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u0435: \u0445\u0443\u043A\u0438 \u0438 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442 \u0431\u0435\u0437 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F",
      pluginsEmpty: "\u041F\u043B\u0430\u0433\u0438\u043D\u044B \u043D\u0435 \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u044B.",
      pluginsStateHint: "\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043D\u044B\u0439 \u043F\u043B\u0430\u0433\u0438\u043D \u043D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u044F\u0435\u0442. \u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0432\u043A\u043B/\u0432\u044B\u043A\u043B \u043E\u0431\u0449\u0435\u0435 \u0434\u043B\u044F VS Code \u0438 WebStorm.",
      pluginsUninstall: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C",
      pluginsOpen: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0430\u043F\u043A\u0443",
      pluginsSettings: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043F\u043B\u0430\u0433\u0438\u043D\u0430",
      pluginsSave: "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C",
      pluginsProblems: "\u041F\u0440\u043E\u0431\u043B\u0435\u043C\u044B",
      pluginsInstalled: /* @__PURE__ */ __name((name, path) => `\u041F\u043B\u0430\u0433\u0438\u043D \xAB${name}\xBB \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D${path ? ` \u2192 ${path}` : ""}`, "pluginsInstalled"),
      pluginsUpdated: /* @__PURE__ */ __name((name, path) => `\u041F\u043B\u0430\u0433\u0438\u043D \xAB${name}\xBB \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D${path ? ` \u2192 ${path}` : ""}`, "pluginsUpdated"),
      pluginsInstallFailed: /* @__PURE__ */ __name((error) => `\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u043F\u043B\u0430\u0433\u0438\u043D${error ? `: ${error}` : ""}`, "pluginsInstallFailed"),
      pluginsLabelSkills: "\u0441\u043A\u0438\u043B\u043B\u043E\u0432",
      pluginsLabelCommands: "\u043A\u043E\u043C\u0430\u043D\u0434",
      pluginsLabelRules: "\u043F\u0440\u0430\u0432\u0438\u043B",
      pluginsLabelMcp: "MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432",
      mcpServersOpen: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0441\u043F\u0438\u0441\u043E\u043A \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0439",
      mcpSubtitle: "\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u044F\u043C\u0438 MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432 \u0434\u043B\u044F Harbor Agents.",
      mcpSearchPlaceholder: "\u041F\u043E\u0438\u0441\u043A MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432...",
      mcpConfigured: "\u041D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0435 MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u044B",
      mcpConfiguredCount: /* @__PURE__ */ __name((n) => n === 1 ? "1 \u0448\u0442." : n < 5 ? `${n} \u0448\u0442.` : `${n} \u0448\u0442.`, "mcpConfiguredCount"),
      mcpEmpty: "\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432.",
      mcpBadgeUser: "User",
      mcpBadgeTools: /* @__PURE__ */ __name((n) => `${n} tools`, "mcpBadgeTools"),
      mcpEditNote: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0439\u0442\u0435 Figma \u0447\u0435\u0440\u0435\u0437 Connect Figma (OAuth \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435). Personal Access Token \u2014 \u0437\u0430\u043F\u0430\u0441\u043D\u043E\u0439 \u0432\u0430\u0440\u0438\u0430\u043D\u0442.",
      mcpCustomTitleNew: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C MCP-\u0441\u0435\u0440\u0432\u0435\u0440",
      mcpCustomTitleEdit: "\u0420\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C MCP-\u0441\u0435\u0440\u0432\u0435\u0440",
      mcpCustomName: "\u0418\u043C\u044F",
      mcpCustomTransport: "\u0422\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442",
      mcpCustomCommand: "\u041A\u043E\u043C\u0430\u043D\u0434\u0430",
      mcpCustomArgs: "\u0410\u0440\u0433\u0443\u043C\u0435\u043D\u0442\u044B",
      mcpCustomEnv: "Env (KEY=value \u043F\u043E \u0441\u0442\u0440\u043E\u043A\u0430\u043C)",
      mcpCustomCwd: "\u0420\u0430\u0431\u043E\u0447\u0430\u044F \u043F\u0430\u043F\u043A\u0430 (\u043E\u043F\u0446\u0438\u043E\u043D\u0430\u043B\u044C\u043D\u043E)",
      mcpCustomUrl: "URL",
      mcpCustomToken: "Bearer token (\u043E\u043F\u0446\u0438\u043E\u043D\u0430\u043B\u044C\u043D\u043E)",
      mcpJiraTokenLabel: "Jira Personal Access Token",
      mcpJiraUrlLabel: "\u0410\u0434\u0440\u0435\u0441 Jira",
      mcpConfluenceUrlLabel: "\u0410\u0434\u0440\u0435\u0441 Confluence",
      mcpConfluenceTokenLabel: "Confluence Personal Access Token",
      mcpConfluenceUrlRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 Confluence.",
      mcpConfluenceTokenRequired: "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 Personal Access Token Confluence.",
      mcpConfluenceTokenEmpty: "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 PAT (\u043F\u0440\u043E\u0444\u0438\u043B\u044C Confluence \u2192 Personal Access Tokens)",
      mcpPresetConfluence: "Confluence",
      mcpPresetConfluenceNote: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 Confluence \u0438 Personal Access Token \u2014 Harbor \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0435\u0442\u0441\u044F \u043A Confluence \u0441\u0430\u043C (\u0432\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B: \u043F\u043E\u0438\u0441\u043A, \u0447\u0442\u0435\u043D\u0438\u0435 \u0441\u0442\u0440\u0430\u043D\u0438\u0446 \u0432 Markdown, \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u0435 \u0438 \u043F\u0440\u0430\u0432\u043A\u0430 \u0441\u0442\u0440\u0430\u043D\u0438\u0446, \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438, \u043C\u0435\u0442\u043A\u0438; \u043D\u0438\u0447\u0435\u0433\u043E \u0443\u0441\u0442\u0430\u043D\u0430\u0432\u043B\u0438\u0432\u0430\u0442\u044C \u043D\u0435 \u043D\u0443\u0436\u043D\u043E), \u0434\u043E\u0432\u0435\u0440\u044F\u0435\u0442 \u043A\u043E\u0440\u043F\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u043E\u043C\u0443 \u0441\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u0443 \u0438 \u043D\u0430\u0445\u043E\u0434\u0438\u0442 \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0438\u0439 \u0430\u0434\u0440\u0435\u0441 \u0447\u0435\u0440\u0435\u0437 VPN. \u041F\u043E\u0441\u043B\u0435 \u0443\u0441\u043F\u0435\u0448\u043D\u043E\u0439 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u0437\u0430\u043F\u0438\u0448\u0435\u0442 \u0440\u0430\u0437\u0434\u0435\u043B Confluence \u0432 AGENTS.md \u0438 MCP-\u043A\u043E\u043D\u0444\u0438\u0433\u0438 \u0431\u0435\u0437 \u0442\u043E\u043A\u0435\u043D\u0430 \u0434\u043B\u044F \u0434\u0440\u0443\u0433\u0438\u0445 \u0430\u0433\u0435\u043D\u0442\u0441\u043A\u0438\u0445 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432.",
      mcpJiraAdvancedShow: "\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u043E",
      mcpJiraAdvancedHide: "\u0421\u043A\u0440\u044B\u0442\u044C \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0435",
      mcpJiraUrlRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 Jira.",
      mcpJiraTokenRequired: "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 Personal Access Token Jira.",
      mcpJiraTokenSaved: "\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u2014 \u043E\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043F\u0443\u0441\u0442\u044B\u043C \u0438\u043B\u0438 \u0432\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043D\u043E\u0432\u044B\u0439, \u0447\u0442\u043E\u0431\u044B \u0437\u0430\u043C\u0435\u043D\u0438\u0442\u044C",
      mcpJiraTokenEmpty: "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 PAT (\u043F\u0440\u043E\u0444\u0438\u043B\u044C Jira \u2192 Personal Access Tokens)",
      mcpCustomSave: "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0438 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C",
      mcpNameRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0438\u043C\u044F \u0441\u0435\u0440\u0432\u0435\u0440\u0430.",
      mcpCommandRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u0443 \u0434\u043B\u044F stdio.",
      mcpUrlRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 URL \u0434\u043B\u044F HTTP.",
      mcpPresetsLabel: "\u0411\u044B\u0441\u0442\u0440\u043E \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C",
      mcpPresetPlaywright: "Playwright",
      mcpPresetGithub: "GitHub",
      mcpPresetJira: "Jira",
      mcpPresetChromeDevtools: "Chrome DevTools",
      mcpPresetJiraNote: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 Jira \u0438 Personal Access Token \u2014 Harbor \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0435\u0442\u0441\u044F \u043A Jira \u0441\u0430\u043C (\u0432\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B, \u043D\u0438\u0447\u0435\u0433\u043E \u0443\u0441\u0442\u0430\u043D\u0430\u0432\u043B\u0438\u0432\u0430\u0442\u044C \u043D\u0435 \u043D\u0443\u0436\u043D\u043E), \u0434\u043E\u0432\u0435\u0440\u044F\u0435\u0442 \u043A\u043E\u0440\u043F\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u043E\u043C\u0443 \u0441\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u0443 \u0438 \u043D\u0430\u0445\u043E\u0434\u0438\u0442 \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0438\u0439 \u0430\u0434\u0440\u0435\u0441 \u0447\u0435\u0440\u0435\u0437 VPN. \u041F\u043E\u0441\u043B\u0435 \u0443\u0441\u043F\u0435\u0448\u043D\u043E\u0439 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u0437\u0430\u043F\u0438\u0448\u0435\u0442 \u0440\u0430\u0437\u0434\u0435\u043B Jira \u0432 AGENTS.md \u0438 MCP-\u043A\u043E\u043D\u0444\u0438\u0433\u0438 \u0431\u0435\u0437 \u0442\u043E\u043A\u0435\u043D\u0430 \u0434\u043B\u044F \u0434\u0440\u0443\u0433\u0438\u0445 \u0430\u0433\u0435\u043D\u0442\u0441\u043A\u0438\u0445 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432.",
      mcpPresetPlaywrightNote: "\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u0447\u0435\u0440\u0435\u0437 Playwright MCP (navigate, snapshot, click). \u041D\u0443\u0436\u0435\u043D Node.js / npx. \u0427\u0442\u043E\u0431\u044B \u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C \u0432 \u0432\u0430\u0448\u0435\u043C Chrome/Edge \u0441 \u0432\u0430\u0448\u0438\u043C\u0438 \u043B\u043E\u0433\u0438\u043D\u0430\u043C\u0438, \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u0435 \xABPlaywright Extension\xBB \u0438 \u0437\u0430\u043C\u0435\u043D\u0438\u0442\u0435 --headless \u043D\u0430 --extension.",
      mcpPresetChromeDevtoolsNote: "Chrome DevTools MCP: \u043A\u043E\u043D\u0441\u043E\u043B\u044C, \u0441\u0435\u0442\u044C, \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C, \u0441\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u044B, \u043A\u043B\u0438\u043A\u0438. \u041D\u0443\u0436\u0435\u043D Node.js / npx. \u0427\u0442\u043E\u0431\u044B \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C\u0441\u044F \u043A \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u043C\u0443 Chrome (144+), \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u0435 chrome://inspect/#remote-debugging \u0438 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 --autoConnect.",
      mcpPresetGithubNote: "\u0423\u0434\u0430\u043B\u0451\u043D\u043D\u044B\u0439 GitHub MCP. \u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 Personal Access Token \u0432 Bearer token, \u0437\u0430\u0442\u0435\u043C Save & Connect.",
      mcpPresetAlready: /* @__PURE__ */ __name((name) => `\xAB${name}\xBB \u0443\u0436\u0435 \u0432 \u0441\u043F\u0438\u0441\u043A\u0435 \u2014 \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043D\u0430 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0435, \u0447\u0442\u043E\u0431\u044B \u043F\u0440\u0430\u0432\u0438\u0442\u044C.`, "mcpPresetAlready"),
      mcpEnable: "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C",
      mcpReconnect: "\u041F\u0435\u0440\u0435\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C",
      figmaEnable: "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C Figma MCP",
      figmaStatusDisconnected: "\u0421\u0442\u0430\u0442\u0443\u0441: \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E",
      figmaStatusConnecting: "\u0421\u0442\u0430\u0442\u0443\u0441: \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435\u2026",
      figmaStatusConnected: /* @__PURE__ */ __name((mode, n) => `\u0421\u0442\u0430\u0442\u0443\u0441: \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E (${mode || "MCP"}${typeof n === "number" ? `, ${n} tools` : ""})`, "figmaStatusConnected"),
      figmaStatusError: /* @__PURE__ */ __name((msg) => msg ? `\u0421\u0442\u0430\u0442\u0443\u0441: \u043E\u0448\u0438\u0431\u043A\u0430 \u2014 ${msg}` : "\u0421\u0442\u0430\u0442\u0443\u0441: \u043E\u0448\u0438\u0431\u043A\u0430", "figmaStatusError"),
      providerConnUnknown: "\u0421\u0442\u0430\u0442\u0443\u0441: \u043D\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u043E",
      providerConnConnecting: "\u0421\u0442\u0430\u0442\u0443\u0441: \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435\u2026",
      providerConnConnected: /* @__PURE__ */ __name((name) => name ? `\u0421\u0442\u0430\u0442\u0443\u0441: \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E \xB7 ${name}` : "\u0421\u0442\u0430\u0442\u0443\u0441: \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E", "providerConnConnected"),
      providerConnError: /* @__PURE__ */ __name((msg) => msg ? `\u0421\u0442\u0430\u0442\u0443\u0441: \u043D\u0435 \u0432 \u0441\u0435\u0442\u0438 (${msg})` : "\u0421\u0442\u0430\u0442\u0443\u0441: \u043D\u0435 \u0432 \u0441\u0435\u0442\u0438", "providerConnError"),
      providerConnShortUnknown: "\u041D\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u043E",
      providerConnShortConnecting: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435\u2026",
      providerConnShortConnected: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E",
      providerConnShortError: /* @__PURE__ */ __name((msg) => msg ? `\u041D\u0435 \u0432 \u0441\u0435\u0442\u0438 (${msg})` : "\u041D\u0435 \u0432 \u0441\u0435\u0442\u0438", "providerConnShortError"),
      figmaConnect: "Connect Figma",
      figmaDisconnect: "\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C",
      figmaPatNote: "\u0417\u0430\u043F\u0430\u0441\u043D\u043E\u0439 \u0432\u0430\u0440\u0438\u0430\u043D\u0442: \u0441\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u0442\u043E\u043A\u0435\u043D \u0432 Figma \u2192 Settings \u2192 Security \u2192 Personal access tokens, \u0432\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u0441\u044E\u0434\u0430 \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043F\u043E \u0442\u043E\u043A\u0435\u043D\u0443\xBB.",
      figmaPatLabel: "Personal Access Token",
      figmaPatConnect: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043F\u043E \u0442\u043E\u043A\u0435\u043D\u0443",
      figmaNeedsConnectToast: "Figma \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u2014 \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 Settings \u2192 MCP Servers \u2192 Connect Figma",
      figmaOpenTokenHelp: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0442\u043E\u043A\u0435\u043D\u0430",
      backToSettings: "\u041A \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u043C",
      systemPrompt: "\u0421\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0439 \u043F\u0440\u043E\u043C\u043F\u0442",
      systemPromptEmpty: "\u041F\u0443\u0441\u0442\u043E",
      agentExecution: "\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435",
      agentInterface: "\u0418\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441",
      soundNotifications: "\u0417\u0432\u0443\u043A\u043E\u0432\u044B\u0435 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F",
      soundNotificationsNote: "\u0421\u0438\u0433\u043D\u0430\u043B, \u043A\u043E\u0433\u0434\u0430 \u0430\u0433\u0435\u043D\u0442 \u0437\u0430\u043A\u043E\u043D\u0447\u0438\u043B \u0445\u043E\u0434.",
      parallelAgents: "\u041F\u0430\u0440\u0430\u043B\u043B\u0435\u043B\u044C\u043D\u044B\u0435 \u0430\u0433\u0435\u043D\u0442\u044B",
      parallelAgentsNote: "\u0414\u043E\u0447\u0435\u0440\u043D\u0438\u0435 \u0430\u0433\u0435\u043D\u0442\u044B. \u0412 Plan \u0438 Ask \u2014 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u0435\u043D\u0438\u0435.",
      subagentsMaxConcurrentLabel: "\u041C\u0430\u043A\u0441. \u043F\u0430\u0440\u0430\u043B\u043B\u0435\u043B\u044C\u043D\u044B\u0445 \u0430\u0433\u0435\u043D\u0442\u043E\u0432",
      subagentsTimeoutLabel: "\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u0430\u0433\u0435\u043D\u0442\u0430 (\u043C\u0441, 0 \u2014 \u0432\u044B\u043A\u043B.)",
      subagentsMaxResultCharsLabel: "\u041B\u0438\u043C\u0438\u0442 \u043E\u0442\u0432\u0435\u0442\u0430 (\u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432)",
      subagentsMaxDepthLabel: "\u041C\u0430\u043A\u0441. \u0433\u043B\u0443\u0431\u0438\u043D\u0430 \u0432\u043B\u043E\u0436\u0435\u043D\u043D\u043E\u0441\u0442\u0438",
      parallelToolCalls: "\u041F\u0430\u0440\u0430\u043B\u043B\u0435\u043B\u044C\u043D\u044B\u0435 tool calls",
      parallelToolCallsNote: "\u041D\u0435\u0437\u0430\u0432\u0438\u0441\u0438\u043C\u044B\u0435 tools \u0438\u0437 \u043E\u0434\u043D\u043E\u0433\u043E \u043E\u0442\u0432\u0435\u0442\u0430 \u2014 \u0441\u0440\u0430\u0437\u0443.",
      autoCompact: "\u0410\u0432\u0442\u043E\u0441\u0436\u0430\u0442\u0438\u0435 \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u0430",
      autoCompactNote: "\u0421\u0436\u0438\u043C\u0430\u0442\u044C \u0434\u0438\u0430\u043B\u043E\u0433 \u043D\u0430 75% \u043E\u043A\u043D\u0430 \u043C\u043E\u0434\u0435\u043B\u0438.",
      promptSuggestions: "\u041F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438 \u0432\u0432\u043E\u0434\u0430",
      promptSuggestionsNote: "\u041F\u0440\u0435\u0434\u043B\u0430\u0433\u0430\u0442\u044C \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0432 \u043F\u0443\u0441\u0442\u043E\u043C \u043F\u043E\u043B\u0435. Tab \u2014 \u043F\u0440\u0438\u043D\u044F\u0442\u044C.",
      toolsAutoApprove: "\u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 tools",
      toolsAutoApproveNote: "\u0411\u0435\u0437 \u0437\u0430\u043F\u0440\u043E\u0441\u0430. \u0412\u044B\u043A\u043B. \u2014 \u0441\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u0442\u044C \u043A\u0430\u0436\u0434\u044B\u0439 \u0440\u0430\u0437.",
      approvalReads: "\u0427\u0442\u0435\u043D\u0438\u0435",
      approvalReadsNote: "read_files, search_codebase, skills",
      approvalWeb: "\u0412\u0435\u0431-\u0437\u0430\u043F\u0440\u043E\u0441\u044B",
      approvalWebNote: "fetch_web_content",
      approvalEdits: "\u041F\u0440\u0430\u0432\u043A\u0438",
      approvalEditsNote: "editor, apply_patch",
      approvalCommands: "\u041A\u043E\u043C\u0430\u043D\u0434\u044B",
      approvalCommandsNote: "run_commands (\u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B)",
      approvalMcp: "MCP-\u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B",
      approvalMcpNote: "Figma \u0438 \u043A\u0430\u0441\u0442\u043E\u043C\u043D\u044B\u0435 MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u044B",
      approvalSubagents: "\u0421\u0443\u0431\u0430\u0433\u0435\u043D\u0442\u044B",
      approvalSubagentsNote: "spawn_agent",
      approvalPlan: "Plan-\u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B",
      approvalPlanNote: "update_todo, inspect_images",
      approvalInherit: "\u041A\u0430\u043A \u043E\u0431\u0449\u0430\u044F",
      approvalAuto: "\u0412\u0441\u0435\u0433\u0434\u0430 \u0440\u0430\u0437\u0440\u0435\u0448\u0430\u0442\u044C",
      approvalAsk: "\u0412\u0441\u0435\u0433\u0434\u0430 \u0441\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u0442\u044C",
      turnContext: "IDE-\u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442 \u0432 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0445 \u0445\u043E\u0434\u0430\u0445",
      turnContextNote: "\u0411\u043B\u043E\u043A IDE-\u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u0430 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0441 \u043A\u0430\u0436\u0434\u044B\u043C \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u043C \u0445\u043E\u0434\u043E\u043C. \xAB\u0422\u043E\u0449\u0438\u0439\xBB \u043E\u0441\u0442\u0430\u0432\u043B\u044F\u0435\u0442 git + \u0434\u0438\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0443 + \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0430.",
      turnContextFull: "\u041F\u043E\u043B\u043D\u044B\u0439",
      turnContextSlim: "\u0422\u043E\u0449\u0438\u0439",
      turnContextNone: "\u041D\u0435\u0442",
      checkpoints: "\u0427\u0435\u043A\u043F\u043E\u0438\u043D\u0442\u044B workspace",
      checkpointsNote: "Git-\u0441\u043D\u0438\u043C\u043E\u043A \u0432 \u043D\u0430\u0447\u0430\u043B\u0435 \u0445\u043E\u0434\u0430. \u041A\u0430\u0440\u0442\u043E\u0447\u043A\u0430 \u043E\u0442\u043A\u0430\u0442\u044B\u0432\u0430\u0435\u0442 \u0444\u0430\u0439\u043B\u044B.",
      checkpointRestore: "\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0444\u0430\u0439\u043B\u044B \u0438\u0437 \u044D\u0442\u043E\u0433\u043E \u0447\u0435\u043A\u043F\u043E\u0438\u043D\u0442\u0430?",
      checkpointCompare: "\u0421\u0440\u0430\u0432\u043D\u0438\u0442\u044C \u0447\u0435\u043A\u043F\u043E\u0438\u043D\u0442 \u0441 \u0442\u0435\u043A\u0443\u0449\u0438\u043C\u0438 \u0444\u0430\u0439\u043B\u0430\u043C\u0438",
      todoPlanTitle: "\u041F\u043B\u0430\u043D",
      todoPlanStepDone: "\u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E",
      todoPlanStepInProgress: "\u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F",
      todoPlanStepPending: "\u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438",
      cancelledByUser: "\u041E\u0442\u043C\u0435\u043D\u0435\u043D\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C",
      selectionHints: "\u041F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438 \u043F\u0440\u0438 \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u0438\u0438 \u043A\u043E\u0434\u0430",
      selectionHintsNote: "\u0427\u0438\u043F \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0439 \u043D\u0430\u0434 \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u043D\u044B\u043C \u043A\u043E\u0434\u043E\u043C.",
      model: "\u041C\u043E\u0434\u0435\u043B\u044C",
      provider: "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440",
      mode: "\u0420\u0435\u0436\u0438\u043C",
      intelligence: "Intelligence",
      tddToggle: "TDD",
      tddToggleTitle: "\u0420\u0435\u0436\u0438\u043C TDD: red-green-refactor \u2014 \u0441\u043D\u0430\u0447\u0430\u043B\u0430 \u0442\u0435\u0441\u0442\u044B \u0434\u043B\u044F \u0441\u043C\u0435\u043D\u044B \u043F\u043E\u0432\u0435\u0434\u0435\u043D\u0438\u044F",
      reasonOff: "Off",
      reasonLow: "Low",
      reasonMedium: "Medium",
      reasonHigh: "High",
      reasonExtraHigh: "Extra high",
      close: "\u0417\u0430\u043A\u0440\u044B\u0442\u044C",
      cancel: "\u041E\u0442\u043C\u0435\u043D\u0430",
      done: "\u0413\u043E\u0442\u043E\u0432\u043E",
      search: "\u041F\u043E\u0438\u0441\u043A",
      searchChat: "\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0447\u0430\u0442\u0443",
      searchResults: "\u0420\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442\u044B \u043F\u043E\u0438\u0441\u043A\u0430",
      taskPlaceholder: "\u0417\u0430\u0434\u0430\u0447\u0430 \u0434\u043B\u044F \u0430\u0433\u0435\u043D\u0442\u0430... (@ \u2014 \u0444\u0430\u0439\u043B)",
      add: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C",
      file: "\u0424\u0430\u0439\u043B",
      image: "\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435",
      send: "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C",
      stop: "\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C",
      queue: "\u0412 \u043E\u0447\u0435\u0440\u0435\u0434\u044C",
      queueRemove: "\u0423\u0431\u0440\u0430\u0442\u044C \u0438\u0437 \u043E\u0447\u0435\u0440\u0435\u0434\u0438",
      queueFull: "\u041E\u0447\u0435\u0440\u0435\u0434\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u0437\u0430\u043F\u043E\u043B\u043D\u0435\u043D\u0430 (10).",
      queuePending: "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438",
      runFailedSummary: "\u041E\u0448\u0438\u0431\u043A\u0430",
      runFailedTransport: "\u041E\u0448\u0438\u0431\u043A\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u043C\u043E\u0434\u0435\u043B\u0438: API 500. \u041E\u0442\u043F\u0440\u0430\u0432\u044C\u0442\u0435 \u0437\u0430\u043F\u0440\u043E\u0441 \u0435\u0449\u0451 \u0440\u0430\u0437.",
      errorShowDetail: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u043E\u043B\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442",
      errorHideDetail: "\u0421\u043A\u0440\u044B\u0442\u044C \u043F\u043E\u043B\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442",
      contextUsage: "\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435 \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u0430",
      contextPopTitle: "\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442",
      contextPopUsed: /* @__PURE__ */ __name((pct) => `\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E: ${pct} %`, "contextPopUsed"),
      contextPopUsedBeforeCompact: /* @__PURE__ */ __name((pct) => `\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E: ${pct} % \u0434\u043E \u0430\u0432\u0442\u043E\u0441\u0436\u0430\u0442\u0438\u044F`, "contextPopUsedBeforeCompact"),
      contextPopBudget: /* @__PURE__ */ __name((trigger, win) => `\u0410\u0432\u0442\u043E\u0441\u0436\u0430\u0442\u0438\u0435 \u043D\u0430 ${trigger} \u0438\u0437 \u043E\u043A\u043D\u0430 ${win}`, "contextPopBudget"),
      contextBufferHint: "\u0427\u0430\u0441\u0442\u044C \u043E\u043A\u043D\u0430 \u0432\u044B\u0448\u0435 \u043F\u043E\u0440\u043E\u0433\u0430 \u0430\u0432\u0442\u043E\u0441\u0436\u0430\u0442\u0438\u044F: \u0447\u0430\u0442 \u0434\u043E \u043D\u0435\u0451 \u043D\u0435 \u0434\u043E\u0439\u0434\u0451\u0442 \u2014 \u043D\u0430 \u043F\u043E\u0440\u043E\u0433\u0435 \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0441\u043E\u0436\u043C\u0451\u0442\u0441\u044F.",
      contextCatMessages: "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F",
      contextCatSystemTools: "\u0421\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B",
      contextCatMcpTools: "MCP-\u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B",
      contextCatSystemPrompt: "\u0421\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0439 \u043F\u0440\u043E\u043C\u043F\u0442",
      contextCatSkills: "\u0421\u043A\u0438\u043B\u043B\u044B",
      contextCatMemoryFiles: "\u0424\u0430\u0439\u043B\u044B \u043F\u0430\u043C\u044F\u0442\u0438",
      contextCatMcpInstructions: "\u0418\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0438 MCP-\u0441\u0435\u0440\u0432\u0435\u0440\u043E\u0432",
      contextCatAutocompactBuffer: "\u0411\u0443\u0444\u0435\u0440 \u0430\u0432\u0442\u043E\u0441\u0436\u0430\u0442\u0438\u044F",
      contextCatFreeSpace: "\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u043E",
      contextCatMcpToolsDeferred: "MCP-\u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B (\u043E\u0442\u043B\u043E\u0436\u0435\u043D\u043D\u044B\u0435)",
      contextCatSystemToolsDeferred: "\u0421\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B (\u043E\u0442\u043B\u043E\u0436\u0435\u043D\u043D\u044B\u0435)",
      contextDeferredHint: "\u0417\u0430 \u0434\u0438\u0441\u043F\u0435\u0442\u0447\u0435\u0440\u0430\u043C\u0438 <server>_read / _write: \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0442\u0441\u044F \u0441 \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u043C, \u043F\u043E\u043B\u043D\u0430\u044F \u0441\u0445\u0435\u043C\u0430 \u043F\u043E\u0434\u0433\u0440\u0443\u0436\u0430\u0435\u0442\u0441\u044F \u043F\u043E \u0442\u0440\u0435\u0431\u043E\u0432\u0430\u043D\u0438\u044E.",
      contextListMcpTools: "\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B MCP",
      contextListMemoryFiles: "\u0424\u0430\u0439\u043B\u044B \u043F\u0430\u043C\u044F\u0442\u0438",
      contextPopEmpty: "\u0420\u0430\u0437\u0431\u0438\u0432\u043A\u0430 \u043F\u043E\u044F\u0432\u0438\u0442\u0441\u044F \u043F\u043E\u0441\u043B\u0435 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0433\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u0430 \u043A \u043C\u043E\u0434\u0435\u043B\u0438 \u0432 \u044D\u0442\u043E\u043C \u0447\u0430\u0442\u0435.",
      contextPopCalibrated: "\u041E\u0446\u0435\u043D\u043A\u0430 \u043F\u043E \u0441\u0438\u043C\u0432\u043E\u043B\u0430\u043C, \u043F\u0440\u0438\u0432\u0435\u0434\u0451\u043D\u043D\u0430\u044F \u043A \u0447\u0438\u0441\u043B\u0443 \u0442\u043E\u043A\u0435\u043D\u043E\u0432 \u043F\u0440\u043E\u043C\u043F\u0442\u0430 \u0438\u0437 \u043E\u0442\u0432\u0435\u0442\u0430 API.",
      contextPopEstimated: "\u041E\u0446\u0435\u043D\u043A\u0430 \u043F\u043E \u0441\u0438\u043C\u0432\u043E\u043B\u0430\u043C: API \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B usage.",
      contextStatLastRequest: "\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0437\u0430\u043F\u0440\u043E\u0441",
      contextStatCached: /* @__PURE__ */ __name((total, cached, pct) => `${total} \xB7 \u0438\u0437 \u043A\u044D\u0448\u0430 ${cached} (${pct} %)`, "contextStatCached"),
      contextStatChatTotal: "\u0412\u0441\u0435\u0433\u043E \u0432 \u0447\u0430\u0442\u0435",
      contextStatIn: "\u0432\u0445\u043E\u0434",
      contextStatOut: "\u0432\u044B\u0445\u043E\u0434",
      contextStatCacheRead: "\u0447\u0442\u0435\u043D\u0438\u0435 \u043A\u044D\u0448\u0430",
      contextStatCacheWrite: "\u0437\u0430\u043F\u0438\u0441\u044C \u0432 \u043A\u044D\u0448",
      noModels: "\u041D\u0435\u0442 \u043C\u043E\u0434\u0435\u043B\u0435\u0439",
      noModelsInSettings: "\u041D\u0435\u0442 \u043C\u043E\u0434\u0435\u043B\u0435\u0439 \u0432 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u0445",
      noFiles: "\u041D\u0435\u0442 \u0444\u0430\u0439\u043B\u043E\u0432",
      searching: "\u041F\u043E\u0438\u0441\u043A\u2026",
      copied: "\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u043E",
      copy: "\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
      cut: "\u0412\u044B\u0440\u0435\u0437\u0430\u0442\u044C",
      paste: "\u0412\u0441\u0442\u0430\u0432\u0438\u0442\u044C",
      selectAll: "\u0412\u044B\u0434\u0435\u043B\u0438\u0442\u044C \u0432\u0441\u0451",
      agent: "\u0410\u0433\u0435\u043D\u0442",
      plan: "\u041F\u043B\u0430\u043D",
      ask: "\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u044C",
      auto: "\u0410\u0432\u0442\u043E",
      branch: "\u041E\u0442\u0432\u0435\u0442\u0432\u0438\u0442\u044C",
      branchDefault: "\u0412\u0435\u0442\u043A\u0430",
      regenerateLast: "\u041F\u0435\u0440\u0435\u0433\u0435\u043D\u0435\u0440\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u043E\u0442\u0432\u0435\u0442",
      deleteBranch: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0432\u0435\u0442\u043A\u0443",
      nothingFound: "\u041D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E",
      you: "\u0412\u044B",
      addProviderFirst: "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430",
      newProvider: "\u041D\u043E\u0432\u044B\u0439 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440",
      gennadiyLogin: "\u0412\u043E\u0439\u0442\u0438",
      gennadiyLoginHint: "\u041A\u043E\u0440\u043F\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u044B\u0439 \u0432\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Keycloak (gennadiy auth login).",
      providerSignIn: "\u0412\u043E\u0439\u0442\u0438",
      providerSignInHint: "\u0412\u043E\u0439\u0442\u0438 \u0432 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 (\u0441\u043A\u0440\u0438\u043F\u0442 \u043F\u043B\u0430\u0433\u0438\u043D\u0430).",
      providerSignInSso: "\u0412\u043E\u0439\u0442\u0438 \u0447\u0435\u0440\u0435\u0437 SSO",
      providerSigningIn: "\u0412\u0445\u043E\u0434\u2026",
      providerSignedInAs: /* @__PURE__ */ __name((email) => email ? `\u0412\u0445\u043E\u0434 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D: ${email}` : "\u0412\u0445\u043E\u0434 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D", "providerSignedInAs"),
      providerSignInFailed: /* @__PURE__ */ __name((message) => message ? `\u0412\u0445\u043E\u0434 \u043D\u0435 \u0443\u0434\u0430\u043B\u0441\u044F: ${message}` : "\u0412\u0445\u043E\u0434 \u043D\u0435 \u0443\u0434\u0430\u043B\u0441\u044F", "providerSignInFailed"),
      providerAuthRequired: "\u041D\u0443\u0436\u0435\u043D \u0432\u0445\u043E\u0434",
      providerTitle: "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440",
      promptCacheLabel: "\u041A\u0435\u0448 \u043F\u0440\u043E\u043C\u043F\u0442\u0430",
      promptCacheHint: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0442\u044C Anthropic-\u0441\u043E\u0432\u043C\u0435\u0441\u0442\u0438\u043C\u044B\u0435 \u043A\u0435\u0448-\u043C\u0430\u0440\u043A\u0435\u0440\u044B cache_control \u2014 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u043F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E: \u043A\u044D\u0448\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u043F\u0440\u0435\u0444\u0438\u043A\u0441 \u0434\u0435\u0448\u0435\u0432\u043B\u0435, \u043E\u0442\u0432\u0435\u0442 \u043D\u0430\u0447\u0438\u043D\u0430\u0435\u0442\u0441\u044F \u0431\u044B\u0441\u0442\u0440\u0435\u0435. \u0412\u044B\u043A\u043B\u044E\u0447\u0430\u0439\u0442\u0435 \u0434\u043B\u044F \u0441\u0442\u0440\u043E\u0433\u043E\u0433\u043E OpenAI (\u043E\u043D \u043E\u0442\u043A\u043B\u043E\u043D\u044F\u0435\u0442 \u043C\u0430\u0440\u043A\u0435\u0440 \u0441 \u043E\u0448\u0438\u0431\u043A\u043E\u0439 400).",
      protocolLabel: "\u041F\u0440\u043E\u0442\u043E\u043A\u043E\u043B",
      protocolHint: "\u0424\u043E\u0440\u043C\u0430\u0442 \u044D\u043D\u0434\u043F\u043E\u0438\u043D\u0442\u0430. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \xABAnthropic\xBB \u0434\u043B\u044F \u043F\u0440\u043E\u043A\u0441\u0438, \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0449\u0438\u0445 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 Messages API.",
      providerIdRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 id \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430.",
      providerBaseUrlRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 base URL.",
      noProvidersYet: "\u041D\u0435\u0442 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u043E\u0432 \u2014 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u0438\u043D.",
      providerExists: /* @__PURE__ */ __name((id) => `\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \xAB${id}\xBB \u0443\u0436\u0435 \u0435\u0441\u0442\u044C.`, "providerExists"),
      pasteModelJson: "\u0412\u0441\u0442\u0430\u0432\u044C\u0442\u0435 JSON \u0441\u043E \u0441\u043F\u0438\u0441\u043A\u043E\u043C \u043C\u043E\u0434\u0435\u043B\u0435\u0439.",
      invalidJson: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 JSON.",
      noModelListInJson: "\u0412 JSON \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0441\u043F\u0438\u0441\u043E\u043A \u043C\u043E\u0434\u0435\u043B\u0435\u0439.",
      noModelsWithId: "\u0412 JSON \u043D\u0435\u0442 \u043D\u0438 \u043E\u0434\u043D\u043E\u0439 \u043C\u043E\u0434\u0435\u043B\u0438 \u0441 id.",
      importFailed: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0438\u043C\u043F\u043E\u0440\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C.",
      listCopied: "\u0421\u043F\u0438\u0441\u043E\u043A \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D \u0432 \u0431\u0443\u0444\u0435\u0440.",
      jsonFilledBelow: "JSON \u0437\u0430\u043F\u043E\u043B\u043D\u0435\u043D \u0432 \u043F\u043E\u043B\u0435 \u043D\u0438\u0436\u0435.",
      apply: "\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C",
      addModels: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043C\u043E\u0434\u0435\u043B\u0438",
      modelSettings: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043C\u043E\u0434\u0435\u043B\u0438",
      modelsAddedFromJson: "\u041C\u043E\u0434\u0435\u043B\u0438 \u0438\u0437 JSON \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u044B.",
      modelIdRequired: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 id \u043C\u043E\u0434\u0435\u043B\u0438.",
      providerRequired: "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 (\u0438\u043B\u0438 \u0441\u043D\u0430\u0447\u0430\u043B\u0430 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u0435\u0433\u043E).",
      fetchModels: "\u041F\u043E\u0434\u0442\u044F\u043D\u0443\u0442\u044C \u043C\u043E\u0434\u0435\u043B\u0438",
      fetchModelsTitle: "\u041F\u043E\u0434\u0442\u044F\u043D\u0443\u0442\u044C \u043C\u043E\u0434\u0435\u043B\u0438",
      fetchModelsNote: "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043C\u043E\u0434\u0435\u043B\u0438, \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0438\u0437 API \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430.",
      fetchModelsFromApi: "\u0418\u0437 API",
      fetchModelsManual: "\u0412\u0440\u0443\u0447\u043D\u0443\u044E",
      fetchModelsJson: "JSON",
      fetchModelsApiNote: "\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u0442 id \u043C\u043E\u0434\u0435\u043B\u0435\u0439 \u0441 endpoint /models \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430.",
      fetchModelsLoading: "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043C\u043E\u0434\u0435\u043B\u0435\u0439\u2026",
      fetchModelsEmpty: "API \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0438 \u043E\u0434\u043D\u043E\u0439 \u043C\u043E\u0434\u0435\u043B\u0438.",
      fetchModelsNoneNew: /* @__PURE__ */ __name((n) => n === 1 ? "\u0415\u0434\u0438\u043D\u0441\u0442\u0432\u0435\u043D\u043D\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C \u0438\u0437 API \u0443\u0436\u0435 \u0432 \u0441\u043F\u0438\u0441\u043A\u0435." : `\u0412\u0441\u0435 ${n} \u043C\u043E\u0434\u0435\u043B\u0435\u0439 \u0438\u0437 API \u0443\u0436\u0435 \u0432 \u0441\u043F\u0438\u0441\u043A\u0435.`, "fetchModelsNoneNew"),
      fetchModelsNoneSelected: "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u043D\u0443 \u043D\u043E\u0432\u0443\u044E \u043C\u043E\u0434\u0435\u043B\u044C.",
      fetchModelsNeedProvider: "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u0441 base URL.",
      fetchModelsNeedBaseUrl: "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0443\u043A\u0430\u0436\u0438\u0442\u0435 base URL \u0443 \u044D\u0442\u043E\u0433\u043E \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430.",
      fetchModelsAlready: "\u0423\u0436\u0435 \u0435\u0441\u0442\u044C",
      fetchModelsSelectNew: "\u0412\u044B\u0431\u0440\u0430\u0442\u044C \u043D\u043E\u0432\u044B\u0435",
      fetchModelsAddSelected: "\u0421\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
      fetchModelsWillRemove: "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435 \u043E\u0442\u0434\u0430\u0451\u0442 \u044D\u0442\u0443 \u043C\u043E\u0434\u0435\u043B\u044C \u2014 \u043E\u043D\u0430 \u0431\u0443\u0434\u0435\u0442 \u0443\u0434\u0430\u043B\u0435\u043D\u0430",
      fetchModelsFilter: "\u0424\u0438\u043B\u044C\u0442\u0440",
      fetchModelsCount: /* @__PURE__ */ __name((total, neu, removed) => [
        neu > 0 ? `${neu} \u043D\u043E\u0432\u044B\u0445` : "",
        removed > 0 ? `${removed} \u0431\u0443\u0434\u0443\u0442 \u0443\u0434\u0430\u043B\u0435\u043D\u044B` : "",
        `${total} \u0441 API`
      ].filter(Boolean).join(" \xB7 "), "fetchModelsCount"),
      fetchModelsDone: /* @__PURE__ */ __name((a, skipped, removed) => `\u0414\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E \u043C\u043E\u0434\u0435\u043B\u0435\u0439: ${a}.` + (removed > 0 ? ` \u0423\u0434\u0430\u043B\u0435\u043D\u043E: ${removed}.` : "") + (skipped > 0 ? ` \u0423\u0436\u0435 \u0432 \u0441\u043F\u0438\u0441\u043A\u0435: ${skipped}.` : ""), "fetchModelsDone"),
      fetchModelsFailed: /* @__PURE__ */ __name((msg) => `\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043C\u043E\u0434\u0435\u043B\u0438: ${msg}`, "fetchModelsFailed"),
      name: "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435",
      contextInput: "\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442 (\u0432\u0445\u043E\u0434)",
      responseOutput: "\u041E\u0442\u0432\u0435\u0442 (\u0432\u044B\u0445\u043E\u0434)",
      status: "\u0421\u0442\u0430\u0442\u0443\u0441",
      favorite: "\u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435",
      enabled: "\u0412\u043A\u043B\u044E\u0447\u0435\u043D\u0430",
      disabled: "\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u0430",
      yes: "\u0414\u0430",
      no: "\u041D\u0435\u0442",
      listEmptyAddModel: "\u0421\u043F\u0438\u0441\u043E\u043A \u043F\u0443\u0441\u0442 \u2014 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u043C\u043E\u0434\u0435\u043B\u044C.",
      noId: "\u0411\u0435\u0437 id",
      enable: "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C",
      disable: "\u0412\u044B\u043A\u043B\u044E\u0447\u0438\u0442\u044C",
      modelParameters: "\u041F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u043C\u043E\u0434\u0435\u043B\u0438",
      addToFavorites: "\u0412 \u0438\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435",
      removeFromFavorites: "\u0423\u0431\u0440\u0430\u0442\u044C \u0438\u0437 \u0438\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0433\u043E",
      defaultProviderName: "\u041E\u0441\u043D\u043E\u0432\u043D\u043E\u0439",
      noModes: "\u041D\u0435\u0442 \u0440\u0435\u0436\u0438\u043C\u043E\u0432.",
      readOnly: "\u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u0435\u043D\u0438\u0435",
      builtIn: "\u0432\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439",
      edit: "\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C",
      newMode: "\u041D\u043E\u0432\u044B\u0439 \u0440\u0435\u0436\u0438\u043C",
      enterModeName: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0440\u0435\u0436\u0438\u043C\u0430",
      modeDescription: "\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435",
      modeTools: "\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B",
      modeToolsAgent: "Agent \u2014 \u0447\u0442\u0435\u043D\u0438\u0435 \u0438 \u043F\u0440\u0430\u0432\u043A\u0438",
      modeToolsReadonly: "\u0422\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u0435\u043D\u0438\u0435",
      modePrompt: "\u041F\u0440\u043E\u043C\u043F\u0442 \u0440\u0435\u0436\u0438\u043C\u0430",
      modePromptPlaceholder: "\u0418\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0438 \u0434\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u0440\u0435\u0436\u0438\u043C\u0430\u2026",
      modeNamePlaceholder: "\u043D\u0430\u043F\u0440\u0438\u043C\u0435\u0440, Review",
      modeDescriptionPlaceholder: "\u041A\u0440\u0430\u0442\u043A\u0438\u0439 \u0442\u0435\u043A\u0441\u0442 \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0438",
      modeColor: "\u0426\u0432\u0435\u0442",
      modeColorNone: "\u0411\u0435\u0437 \u0446\u0432\u0435\u0442\u0430",
      modeColorCustom: "\u0421\u0432\u043E\u0439",
      modeColorHint: "\u041E\u0431\u0432\u043E\u0434\u043A\u0430 \u043A\u043E\u043C\u043F\u043E\u0437\u0435\u0440\u0430 \u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0432 \u044D\u0442\u043E\u043C \u0440\u0435\u0436\u0438\u043C\u0435.",
      archiveEmpty: "\u0410\u0440\u0445\u0438\u0432 \u043F\u0443\u0441\u0442.",
      restore: "\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C",
      delete: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C",
      deleteAll: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0432\u0441\u0435",
      noAgentsYet: "\u041D\u0435\u0442 \u0430\u0433\u0435\u043D\u0442\u043E\u0432. \u041D\u0430\u0436\u043C\u0438\u0442\u0435 +, \u0447\u0442\u043E\u0431\u044B \u0441\u043E\u0437\u0434\u0430\u0442\u044C.",
      rename: "\u041F\u0435\u0440\u0435\u0438\u043C\u0435\u043D\u043E\u0432\u0430\u0442\u044C",
      openFile: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0444\u0430\u0439\u043B",
      openChanges: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F",
      openSourceControl: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C Source Control",
      editMessage: "\u0420\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F",
      saveAndResend: "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0438 \u043F\u0435\u0440\u0435\u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C",
      attachFile: "\u041F\u0440\u0438\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u0444\u0430\u0439\u043B",
      currentModelNoImages: "\u0422\u0435\u043A\u0443\u0449\u0430\u044F \u043C\u043E\u0434\u0435\u043B\u044C \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F",
      addMode: "+ \u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C",
      modelNoImages: "\u041C\u043E\u0434\u0435\u043B\u044C \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u044F",
      tooManySelections: "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u0438\u0439",
      remove: "\u0423\u0431\u0440\u0430\u0442\u044C",
      contextLabel: /* @__PURE__ */ __name((tip) => `\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442: ${tip}`, "contextLabel"),
      line: /* @__PURE__ */ __name((n) => `\u0441\u0442\u0440. ${n}`, "line"),
      lines: /* @__PURE__ */ __name((a, b) => `\u0441\u0442\u0440. ${a}\u2013${b}`, "lines"),
      stepsZero: "0 \u0448\u0430\u0433\u043E\u0432",
      showSteps: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0448\u0430\u0433\u0438",
      hideSteps: "\u0421\u043A\u0440\u044B\u0442\u044C \u0448\u0430\u0433\u0438",
      showThinking: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043C\u044B\u0441\u043B\u0438",
      hideThinking: "\u0421\u043A\u0440\u044B\u0442\u044C \u043C\u044B\u0441\u043B\u0438",
      runErrors: /* @__PURE__ */ __name((n) => {
        const abs = Math.abs(n) % 100;
        const d = abs % 10;
        if (abs > 10 && abs < 20) {
          return `${n} \u043E\u0448\u0438\u0431\u043E\u043A`;
        }
        if (d === 1) {
          return `${n} \u043E\u0448\u0438\u0431\u043A\u0430`;
        }
        if (d >= 2 && d <= 4) {
          return `${n} \u043E\u0448\u0438\u0431\u043A\u0438`;
        }
        return `${n} \u043E\u0448\u0438\u0431\u043E\u043A`;
      }, "runErrors"),
      todoPlanMinimize: "\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C \u043F\u043B\u0430\u043D \u0432 \u0447\u0438\u043F",
      todoPlanExpand: "\u0420\u0430\u0437\u0432\u0435\u0440\u043D\u0443\u0442\u044C \u043F\u043B\u0430\u043D",
      todoPlanIncomplete: "\u043D\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D",
      todoPlanStale: /* @__PURE__ */ __name((n) => {
        const d = n % 10;
        const h = n % 100;
        const word = d === 1 && h !== 11 ? "\u043F\u0440\u0430\u0432\u043A\u0430" : d >= 2 && d <= 4 && (h < 12 || h > 14) ? "\u043F\u0440\u0430\u0432\u043A\u0438" : "\u043F\u0440\u0430\u0432\u043E\u043A";
        return `\u041F\u043B\u0430\u043D \u043D\u0435 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u043B\u0441\u044F \xB7 \u0441 \u0442\u0435\u0445 \u043F\u043E\u0440 ${n} ${word}`;
      }, "todoPlanStale"),
      codeWrap: "\u041F\u0435\u0440\u0435\u043D\u043E\u0441\u0438\u0442\u044C \u0441\u0442\u0440\u043E\u043A\u0438",
      codeCopy: "\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043A\u043E\u0434",
      codeSource: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u0441\u0445\u043E\u0434\u043D\u0438\u043A",
      welcomeTitle: "\u041D\u0430\u0434 \u0447\u0435\u043C \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u043C?",
      welcomeSuggestExplain: "\u041E\u0431\u044A\u044F\u0441\u043D\u0438, \u043A\u0430\u043A \u0443\u0441\u0442\u0440\u043E\u0435\u043D \u044D\u0442\u043E\u0442 \u043F\u0440\u043E\u0435\u043A\u0442",
      welcomeSuggestFix: "\u041D\u0430\u0439\u0434\u0438 \u0438 \u0438\u0441\u043F\u0440\u0430\u0432\u044C \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u044B \u0432 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u043C \u0444\u0430\u0439\u043B\u0435",
      welcomeSuggestTests: "\u041D\u0430\u043F\u0438\u0448\u0438 \u0442\u0435\u0441\u0442\u044B \u0434\u043B\u044F \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u043D\u043E\u0433\u043E \u043A\u043E\u0434\u0430",
      welcomeSuggestPlan: "\u0421\u043E\u0441\u0442\u0430\u0432\u044C \u043F\u043E\u0448\u0430\u0433\u043E\u0432\u044B\u0439 \u043F\u043B\u0430\u043D \u043D\u043E\u0432\u043E\u0439 \u0444\u0438\u0447\u0438",
      welcomeHintMention: "\u043F\u0440\u0438\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u0444\u0430\u0439\u043B",
      welcomeHintSlash: "\u043A\u043E\u043C\u0430\u043D\u0434\u044B",
      welcomeHintSelection: "\u0432\u044B\u0434\u0435\u043B\u0435\u043D\u0438\u0435 \u0432 \u0447\u0430\u0442",
      welcomeRecent: "\u041D\u0435\u0434\u0430\u0432\u043D\u0438\u0435 \u0430\u0433\u0435\u043D\u0442\u044B",
      feedShowAll: /* @__PURE__ */ __name((n) => {
        if (!(n > 0)) {
          return "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0432\u0441\u0451";
        }
        const abs = Math.abs(n) % 100;
        const d = abs % 10;
        const word = abs > 10 && abs < 20 ? "\u0441\u0442\u0440\u043E\u043A" : d === 1 ? "\u0441\u0442\u0440\u043E\u043A\u0430" : d >= 2 && d <= 4 ? "\u0441\u0442\u0440\u043E\u043A\u0438" : "\u0441\u0442\u0440\u043E\u043A";
        return `\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0432\u0441\u0451 \xB7 ${n} ${word}`;
      }, "feedShowAll"),
      feedCollapse: "\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C",
      feedShowPlan: /* @__PURE__ */ __name((n) => n > 0 ? `\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u043B\u0430\u043D \xB7 ${n} ${(0, import_i18n_plural.ruPlural)(n, "\u0441\u0442\u0440\u043E\u043A\u0430", "\u0441\u0442\u0440\u043E\u043A\u0438", "\u0441\u0442\u0440\u043E\u043A")}` : "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u043B\u0430\u043D", "feedShowPlan"),
      feedJumpNew: "\u041D\u043E\u0432\u043E\u0435",
      feedJumpLatest: "\u041A \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u043C\u0443 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044E",
      feedStickyTitle: "\u041A \u043D\u0430\u0447\u0430\u043B\u0443 \u044D\u0442\u043E\u0433\u043E \u0445\u043E\u0434\u0430",
      feedTurnMap: "\u0425\u043E\u0434\u044B \u0447\u0430\u0442\u0430",
      agentsGroupPinned: "\u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0435\u043D\u043E",
      agentsGroupToday: "\u0421\u0435\u0433\u043E\u0434\u043D\u044F",
      agentsGroupYesterday: "\u0412\u0447\u0435\u0440\u0430",
      agentsGroupWeek: "\u041D\u0430 \u044D\u0442\u043E\u0439 \u043D\u0435\u0434\u0435\u043B\u0435",
      agentsGroupEarlier: "\u0420\u0430\u043D\u044C\u0448\u0435",
      agentsFilter: "\u0424\u0438\u043B\u044C\u0442\u0440 \u0430\u0433\u0435\u043D\u0442\u043E\u0432",
      agentsFilterEmpty: "\u041D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E",
      agentMenu: "\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0441 \u0430\u0433\u0435\u043D\u0442\u043E\u043C",
      agentRename: "\u041F\u0435\u0440\u0435\u0438\u043C\u0435\u043D\u043E\u0432\u0430\u0442\u044C",
      agentPin: "\u0417\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C",
      agentUnpin: "\u041E\u0442\u043A\u0440\u0435\u043F\u0438\u0442\u044C",
      agentDuplicate: "\u0414\u0443\u0431\u043B\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
      agentArchive: "\u0412 \u0430\u0440\u0445\u0438\u0432",
      agentDelete: "\u0423\u0434\u0430\u043B\u0438\u0442\u044C",
      agentUnread: "\u0415\u0441\u0442\u044C \u043D\u043E\u0432\u044B\u0439 \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442",
      agentPinned: "\u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D",
      agentRunErrorShort: "\u041E\u0448\u0438\u0431\u043A\u0430",
      agentRunRunning: "\u0420\u0430\u0431\u043E\u0442\u0430\u0435\u0442",
      agentRunDone: "\u0413\u043E\u0442\u043E\u0432\u043E",
      agentRunError: "\u0417\u0430\u0432\u0435\u0440\u0448\u0451\u043D \u0441 \u043E\u0448\u0438\u0431\u043A\u043E\u0439",
      providersEmptyTitle: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u0435 \u043F\u0435\u0440\u0432\u0443\u044E \u043C\u043E\u0434\u0435\u043B\u044C",
      providersEmptyNote: "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u2014 \u0430\u0434\u0440\u0435\u0441 \u043F\u043E\u0434\u0441\u0442\u0430\u0432\u0438\u0442\u0441\u044F \u0441\u0430\u043C, \u043E\u0441\u0442\u0430\u043D\u0435\u0442\u0441\u044F \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C API-\u043A\u043B\u044E\u0447. \u0417\u0430\u043F\u0440\u043E\u0441\u044B \u0443\u0445\u043E\u0434\u044F\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0432 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 API.",
      providersEmptyCustom: "\u0414\u0440\u0443\u0433\u043E\u0439 OpenAI-\u0441\u043E\u0432\u043C\u0435\u0441\u0442\u0438\u043C\u044B\u0439",
      thinkingLabel: "\u041C\u044B\u0441\u043B\u0438",
      thinkingWorking: "\u041C\u044B\u0441\u043B\u0438\u2026",
      textStepLabel: "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435",
      visionDescTitle: "\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u0441\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u0430",
      zoomImage: "\u0423\u0432\u0435\u043B\u0438\u0447\u0438\u0442\u044C \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435",
      stepsOne: "1 \u0448\u0430\u0433",
      stepsMany: /* @__PURE__ */ __name((n) => {
        const abs = Math.abs(n) % 100;
        const last = abs % 10;
        if (abs > 10 && abs < 20) {
          return `${n} \u0448\u0430\u0433\u043E\u0432`;
        }
        if (last > 1 && last < 5) {
          return `${n} \u0448\u0430\u0433\u0430`;
        }
        return `${n} \u0448\u0430\u0433\u043E\u0432`;
      }, "stepsMany"),
      toolHumanRead: /* @__PURE__ */ __name((path) => path ? `\u0447\u0442\u0435\u043D\u0438\u0435 ${path}` : "\u0447\u0442\u0435\u043D\u0438\u0435", "toolHumanRead"),
      toolHumanWrite: /* @__PURE__ */ __name((path) => path ? `\u0437\u0430\u043F\u0438\u0441\u044C ${path}` : "\u0437\u0430\u043F\u0438\u0441\u044C", "toolHumanWrite"),
      toolHumanReplace: /* @__PURE__ */ __name((path) => path ? `\u043F\u0440\u0430\u0432\u043A\u0430 ${path}` : "\u043F\u0440\u0430\u0432\u043A\u0430", "toolHumanReplace"),
      toolHumanList: /* @__PURE__ */ __name((path) => path ? `\u0441\u043F\u0438\u0441\u043E\u043A ${path}` : "\u0441\u043F\u0438\u0441\u043E\u043A", "toolHumanList"),
      toolHumanSearch: /* @__PURE__ */ __name((query) => query ? `\u043F\u043E\u0438\u0441\u043A ${query}` : "\u043F\u043E\u0438\u0441\u043A", "toolHumanSearch"),
      toolHumanRun: /* @__PURE__ */ __name((cmd) => cmd ? `\u043A\u043E\u043C\u0430\u043D\u0434\u0430 ${cmd}` : "\u043A\u043E\u043C\u0430\u043D\u0434\u0430", "toolHumanRun"),
      toolHumanFetch: /* @__PURE__ */ __name((url) => url ? `Fetch ${url}` : "Fetch URL", "toolHumanFetch"),
      toolHumanHttp: /* @__PURE__ */ __name((s) => s ? `HTTP-\u0437\u0430\u043F\u0440\u043E\u0441 ${s}` : "HTTP-\u0437\u0430\u043F\u0440\u043E\u0441", "toolHumanHttp"),
      toolHumanOpen: /* @__PURE__ */ __name((url) => url ? `Open ${url}` : "Open URL", "toolHumanOpen"),
      toolHumanScreenshot: /* @__PURE__ */ __name((url) => url ? `Screenshot ${url}` : "Screenshot URL", "toolHumanScreenshot"),
      toolHumanBrowserNav: /* @__PURE__ */ __name((url) => url ? `Browser \xB7 ${url}` : "Browser navigate", "toolHumanBrowserNav"),
      toolHumanBrowserSnap: "Browser snapshot",
      toolHumanBrowserClick: "Browser click",
      toolHumanBrowserType: "Browser type",
      toolHumanBrowserClose: "Browser close",
      toolHumanDiagnostics: "Diagnostics",
      toolHumanVisionAttached: "Vision \xB7 attached screenshot",
      toolHumanVisionPageUrl: "Vision \xB7 page URL",
      toolHumanScreenshotExplore: "Explore \xB7 screenshot probes",
      toolHumanSpawn: /* @__PURE__ */ __name((task) => task ? `\u0421\u0443\u0431\u0430\u0433\u0435\u043D\u0442 \xB7 ${task}` : "\u0421\u0443\u0431\u0430\u0433\u0435\u043D\u0442", "toolHumanSpawn"),
      toolSpawnError: /* @__PURE__ */ __name((err) => err ? `\u043E\u0448\u0438\u0431\u043A\u0430: ${err}` : "\u043E\u0448\u0438\u0431\u043A\u0430", "toolSpawnError"),
      subagentBadge: /* @__PURE__ */ __name((name, role) => {
        const n = String(name || "").trim();
        const r = String(role || "").trim();
        if (n && r && n !== r) return `${r} \xB7 ${n}`;
        return n || r || "\u0421\u0443\u0431\u0430\u0433\u0435\u043D\u0442";
      }, "subagentBadge"),
      subagentUsage: /* @__PURE__ */ __name((tokens) => Number(tokens) > 0 ? `${Math.round(Number(tokens))} \u0442\u043E\u043A.` : "", "subagentUsage"),
      cancelSubagent: "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0441\u0443\u0431\u0430\u0433\u0435\u043D\u0442\u0430",
      toolHumanMcp: /* @__PURE__ */ __name((name) => name ? `MCP \xB7 ${name}` : "MCP", "toolHumanMcp"),
      toolHumanTool: /* @__PURE__ */ __name((name) => name || "Tool", "toolHumanTool"),
      toolHumanCreate: /* @__PURE__ */ __name((path) => path ? `\u0421\u043E\u0437\u0434\u0430\u0442\u044C ${path}` : "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0444\u0430\u0439\u043B", "toolHumanCreate"),
      toolHumanAskQuestion: /* @__PURE__ */ __name((q) => q ? `\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u044C: ${q}` : "\u0417\u0430\u0434\u0430\u0442\u044C \u0432\u043E\u043F\u0440\u043E\u0441", "toolHumanAskQuestion"),
      toolHumanSubmitExit: "\u0424\u0438\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442",
      toolHumanSkill: /* @__PURE__ */ __name((name) => name ? `\u0421\u043A\u0438\u043B\u043B \xB7 ${name}` : "\u0421\u043A\u0438\u043B\u043B", "toolHumanSkill"),
      toolHumanActivate: /* @__PURE__ */ __name((names) => names ? `\u0410\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F \xB7 ${names}` : "\u0410\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432", "toolHumanActivate"),
      toolHumanActivateList: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432",
      toolHumanApplyPatch: "\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C \u043F\u0430\u0442\u0447",
      toolMetricLines: "\u0441\u0442\u0440\u043E\u043A",
      toolMetricExit: "exit",
      toolWorking: "\u0420\u0430\u0431\u043E\u0442\u0430\u044E\u2026",
      runWorking: "\u0432\u044B\u043F\u043E\u043B\u043D\u044F\u044E",
      runDone: "\u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E",
      /** Тултип: TTFT → всего (напр. «1,2 → 18,6 с»). В сводке — только итог. */
      runTiming: /* @__PURE__ */ __name((ttft, total) => `${ttft} \u2192 ${total}`, "runTiming"),
      /** Единица скорости выходных токенов рядом со временем хода. */
      tokenSpeedUnit: "\u0442\u043E\u043A/\u0441",
      toolReading: "\u0427\u0438\u0442\u0430\u044E\u2026",
      toolListing: "\u0421\u043C\u043E\u0442\u0440\u044E\u2026",
      toolSearching: "\u0418\u0449\u0443\u2026",
      toolWriting: "\u041F\u0438\u0448\u0443\u2026",
      toolRunning: "\u0417\u0430\u043F\u0443\u0441\u043A\u0430\u044E\u2026",
      toolFetching: "\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u044E\u2026",
      toolOpening: "\u041E\u0442\u043A\u0440\u044B\u0432\u0430\u044E\u2026",
      toolMcp: "MCP\u2026",
      toolVision: "Vision\u2026",
      toolExploring: "\u0418\u0441\u0441\u043B\u0435\u0434\u0443\u044E\u2026",
      toolKindRead: "\u0447\u0442\u0435\u043D\u0438\u0435",
      toolKindWrite: "\u0437\u0430\u043F\u0438\u0441\u044C",
      toolKindReplace: "\u0437\u0430\u043C\u0435\u043D\u0430",
      toolKindList: "\u0441\u043F\u0438\u0441\u043E\u043A",
      toolKindSearch: "\u043F\u043E\u0438\u0441\u043A",
      toolKindRun: "\u043A\u043E\u043C\u0430\u043D\u0434\u0430",
      toolKindFetch: "\u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0430",
      toolKindOpen: "\u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0435",
      toolKindMcp: "mcp",
      toolKindVision: "Vision",
      toolKindExplore: "explore",
      toolKindTool: "tool",
      toolTypeCount: /* @__PURE__ */ __name((kind, n) => n > 1 ? `${kind} \xD7${n}` : kind, "toolTypeCount"),
      toolFiles: /* @__PURE__ */ __name((n) => {
        const abs = Math.abs(n) % 100;
        const d = abs % 10;
        if (abs > 10 && abs < 20) {
          return `${n} \u0444\u0430\u0439\u043B\u043E\u0432`;
        }
        if (d === 1) {
          return `${n} \u0444\u0430\u0439\u043B`;
        }
        if (d >= 2 && d <= 4) {
          return `${n} \u0444\u0430\u0439\u043B\u0430`;
        }
        return `${n} \u0444\u0430\u0439\u043B\u043E\u0432`;
      }, "toolFiles"),
      doneImport: /* @__PURE__ */ __name((a, u, t2) => `\u0413\u043E\u0442\u043E\u0432\u043E: +${a}, \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u043E ${u}, \u0432\u0441\u0435\u0433\u043E ${t2}.`, "doneImport"),
      changedFiles: /* @__PURE__ */ __name((n, a, d) => `\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u043E \u0444\u0430\u0439\u043B\u043E\u0432: ${n} \xB7 +${a} \u2212${d}`, "changedFiles"),
      commitAndPush: "\u0417\u0430\u043A\u043E\u043C\u043C\u0438\u0442\u0438\u0442\u044C \u0438 \u0437\u0430\u043F\u0443\u0448\u0438\u0442\u044C",
      commitAndPushShort: "\u0417\u0430\u043A\u043E\u043C\u043C\u0438\u0442\u0438\u0442\u044C",
      changesTag: "\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F",
      taskForMode: /* @__PURE__ */ __name((label) => `\u0417\u0430\u0434\u0430\u0447\u0430 (${label})\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)`, "taskForMode"),
      modePlaceholder: /* @__PURE__ */ __name((label) => `${label}\u2026 (@ \u2014 \u0444\u0430\u0439\u043B)`, "modePlaceholder"),
      failedReadFile: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0442\u044C \u0444\u0430\u0439\u043B",
      slashModeSwitched: /* @__PURE__ */ __name((label) => `\u0420\u0435\u0436\u0438\u043C: ${label}`, "slashModeSwitched"),
      inputRiskTitle: "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0435\u0440\u0435\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439",
      inputRiskSecrets: /* @__PURE__ */ __name((kinds) => `\u041F\u043E\u0445\u043E\u0436\u0435 \u043D\u0430 \u0441\u0435\u043A\u0440\u0435\u0442: ${kinds}. \u041E\u043D \u0443\u0439\u0434\u0451\u0442 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0443 \u043C\u043E\u0434\u0435\u043B\u0438.`, "inputRiskSecrets"),
      inputRiskInjection: "\u0412 \u0442\u0435\u043A\u0441\u0442\u0435 \u0435\u0441\u0442\u044C \u043F\u043E\u043F\u044B\u0442\u043A\u0430 \u043F\u0435\u0440\u0435\u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0438 (prompt injection) \u2014 \u0442\u0438\u043F\u0438\u0447\u043D\u043E \u0434\u043B\u044F \u0432\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043D\u043E\u0433\u043E \u0442\u0435\u043A\u0441\u0442\u0430.",
      inputRiskInvisible: /* @__PURE__ */ __name((n) => `\u0421\u043A\u0440\u044B\u0442\u044B\u0435 Unicode-\u0441\u0438\u043C\u0432\u043E\u043B\u044B: ${n} (zero-width / bidi / tag).`, "inputRiskInvisible"),
      inputRiskDanger: /* @__PURE__ */ __name((kinds) => `\u0420\u0430\u0437\u0440\u0443\u0448\u0438\u0442\u0435\u043B\u044C\u043D\u0430\u044F \u043A\u043E\u043C\u0430\u043D\u0434\u0430: ${kinds}. \u0410\u0433\u0435\u043D\u0442 \u043C\u043E\u0436\u0435\u0442 \u0435\u0451 \u0440\u0435\u0430\u043B\u044C\u043D\u043E \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C.`, "inputRiskDanger"),
      inputRiskMask: "\u0417\u0430\u043C\u0430\u0441\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u044B",
      inputRiskStrip: "\u0423\u0431\u0440\u0430\u0442\u044C \u0441\u043A\u0440\u044B\u0442\u044B\u0435 \u0441\u0438\u043C\u0432\u043E\u043B\u044B",
      inputRiskSendAnyway: "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043A\u0430\u043A \u0435\u0441\u0442\u044C",
      inputRiskCancel: "\u041E\u0442\u043C\u0435\u043D\u0430",
      slashInitDefault: "\u0418\u0437\u0443\u0447\u0438 \u044D\u0442\u043E\u0442 \u0440\u0435\u043F\u043E\u0437\u0438\u0442\u043E\u0440\u0438\u0439 \u0438 \u0441\u043E\u0437\u0434\u0430\u0439 \u0438\u043B\u0438 \u043E\u0431\u043D\u043E\u0432\u0438 \u0444\u0430\u0439\u043B AGENTS.md \u0432 \u043A\u043E\u0440\u043D\u0435 workspace. \u041D\u0430\u0447\u043D\u0438 \u0441 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0435\u0433\u043E: \u0435\u0441\u043B\u0438 AGENTS.md \u0438\u043B\u0438 \u043F\u043E\u0445\u043E\u0436\u0438\u0435 \u0444\u0430\u0439\u043B\u044B \u0434\u043B\u044F \u0430\u0433\u0435\u043D\u0442\u043E\u0432 (CLAUDE.md, .cursor/rules) \u0443\u0436\u0435 \u0435\u0441\u0442\u044C \u2014 \u0441\u043D\u0430\u0447\u0430\u043B\u0430 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0439 \u0438\u0445 \u0438 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0439 \u043D\u0430 \u043C\u0435\u0441\u0442\u0435, \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044F \u043F\u043E\u043B\u0435\u0437\u043D\u044B\u0435 \u0440\u0443\u043A\u043E\u043F\u0438\u0441\u043D\u044B\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u044B; \u0447\u0438\u043D\u0438 \u0442\u043E\u043B\u044C\u043A\u043E \u0443\u0441\u0442\u0430\u0440\u0435\u0432\u0448\u0435\u0435 \u0438\u043B\u0438 \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u044E\u0449\u0435\u0435, \u043D\u0435 \u0437\u0430\u0442\u0438\u0440\u0430\u0439 \u043F\u043E\u043B\u0435\u0437\u043D\u043E\u0435. \u0418\u0441\u0441\u043B\u0435\u0434\u0443\u0439 \u043A\u043E\u0440\u043E\u0442\u043A\u043E \u0438 \u043F\u043E \u0434\u0435\u043B\u0443 \u2014 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0440\u0430\u0443\u043D\u0434\u043E\u0432 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432, \u043D\u0435 \u0432\u0441\u0451 \u0434\u0435\u0440\u0435\u0432\u043E: \u043C\u0430\u043D\u0438\u0444\u0435\u0441\u0442\u044B (package.json \u0438 \u043F\u043E\u0434\u043E\u0431\u043D\u044B\u0435), README, \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0443 \u043F\u0430\u043F\u043E\u043A \u0432\u0435\u0440\u0445\u043D\u0435\u0433\u043E \u0443\u0440\u043E\u0432\u043D\u044F, docs/, \u043A\u043E\u043D\u0444\u0438\u0433\u0438 \u0441\u0431\u043E\u0440\u043A\u0438/\u0442\u0435\u0441\u0442\u043E\u0432/CI \u0438 2\u20133 \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0445 entry point. \u0417\u0430\u043F\u0438\u0448\u0438 AGENTS.md \u043A\u0430\u043A \u043F\u043B\u043E\u0442\u043D\u044B\u0439 \u043E\u0440\u0438\u0435\u043D\u0442\u0438\u0440 \u0434\u043B\u044F \u043A\u043E\u0434\u0438\u043D\u0433-\u0430\u0433\u0435\u043D\u0442\u0430: \u0447\u0442\u043E \u0437\u0430 \u043F\u0440\u043E\u0435\u043A\u0442 (1\u20132 \u0441\u0442\u0440\u043E\u043A\u0438); \u0442\u0430\u0431\u043B\u0438\u0446\u0443 \xAB\u043E\u0431\u043B\u0430\u0441\u0442\u044C \u2192 \u0433\u0434\u0435 \u0438\u0441\u043A\u0430\u0442\u044C\xBB (entry points, \u043E\u0441\u043D\u043E\u0432\u043D\u044B\u0435 \u043F\u0430\u043F\u043A\u0438, \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0435 \u0444\u0430\u0439\u043B\u044B); \u0442\u043E\u0447\u043D\u044B\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u044B \u0441\u0431\u043E\u0440\u043A\u0438/\u0437\u0430\u043F\u0443\u0441\u043A\u0430/\u0442\u0435\u0441\u0442\u043E\u0432 \u0438\u0437 \u043A\u043E\u043D\u0444\u0438\u0433\u043E\u0432; \u043D\u0435\u043E\u0447\u0435\u0432\u0438\u0434\u043D\u044B\u0435 \u0437\u0430\u043C\u0435\u0442\u043A\u0438 \u043F\u0440\u043E \u0430\u0440\u0445\u0438\u0442\u0435\u043A\u0442\u0443\u0440\u0443/\u0440\u0430\u043D\u0442\u0430\u0439\u043C; \u0441\u043E\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0438 \u0436\u0451\u0441\u0442\u043A\u0438\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F \u2014 \u043E\u0441\u043E\u0431\u0435\u043D\u043D\u043E \u0447\u0442\u043E \u0430\u0433\u0435\u043D\u0442\u0443 \u0434\u0435\u043B\u0430\u0442\u044C \u041D\u0415\u041B\u042C\u0417\u042F; \u043F\u043E\u0434\u0432\u043E\u0434\u043D\u044B\u0435 \u043A\u0430\u043C\u043D\u0438 \u0438 \u0441 \u0447\u0435\u0433\u043E \u043B\u0443\u0447\u0448\u0435 \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u0442\u044C. \u041A\u0430\u0436\u0434\u0430\u044F \u0441\u0442\u0440\u043E\u043A\u0430 \u2014 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u0430\u044F \u0438 \u043D\u0435\u043E\u0447\u0435\u0432\u0438\u0434\u043D\u0430\u044F: \u0431\u0435\u0437 \u043E\u0431\u0449\u0438\u0445 \u0441\u043B\u043E\u0432 \u0438 \u043F\u0435\u0440\u0435\u0441\u043A\u0430\u0437\u0430 README. \u041F\u0438\u0448\u0438 \u043D\u0430 \u044F\u0437\u044B\u043A\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0445 \u0434\u043E\u043A\u043E\u0432 (\u0438\u043B\u0438 \u043D\u0430 \u044F\u0437\u044B\u043A\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F, \u0435\u0441\u043B\u0438 \u0438\u0445 \u043D\u0435\u0442). \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 write_file \u0438\u043B\u0438 search_replace, \u0437\u0430\u0442\u0435\u043C \u043A\u043E\u0440\u043E\u0442\u043A\u043E \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438 \u0432 \u0447\u0430\u0442\u0435, \u0447\u0442\u043E \u0438\u043C\u0435\u043D\u043D\u043E \u0437\u0430\u043F\u0438\u0441\u0430\u043B.",
      slashInitWithTarget: /* @__PURE__ */ __name((target) => `\u0418\u0437\u0443\u0447\u0438 ${target} \u0432 \u044D\u0442\u043E\u043C \u0440\u0435\u043F\u043E\u0437\u0438\u0442\u043E\u0440\u0438\u0438 \u0438 \u0441\u043E\u0437\u0434\u0430\u0439 \u0438\u043B\u0438 \u043E\u0431\u043D\u043E\u0432\u0438 \u0444\u0430\u0439\u043B AGENTS.md \u0432 \u043A\u043E\u0440\u043D\u0435 workspace \u0441 \u0444\u043E\u043A\u0443\u0441\u043E\u043C \u043D\u0430 \u044D\u0442\u0443 \u0447\u0430\u0441\u0442\u044C. \u041D\u0430\u0447\u043D\u0438 \u0441 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0435\u0433\u043E: \u0435\u0441\u043B\u0438 AGENTS.md \u0438\u043B\u0438 \u043F\u043E\u0445\u043E\u0436\u0438\u0435 \u0444\u0430\u0439\u043B\u044B \u0434\u043B\u044F \u0430\u0433\u0435\u043D\u0442\u043E\u0432 (CLAUDE.md, .cursor/rules) \u0443\u0436\u0435 \u043E\u043F\u0438\u0441\u044B\u0432\u0430\u044E\u0442 \u044D\u0442\u0443 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u2014 \u0441\u043D\u0430\u0447\u0430\u043B\u0430 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0439 \u0438\u0445 \u0438 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0439 \u043D\u0430 \u043C\u0435\u0441\u0442\u0435, \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044F \u043F\u043E\u043B\u0435\u0437\u043D\u044B\u0435 \u0440\u0443\u043A\u043E\u043F\u0438\u0441\u043D\u044B\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u044B. \u0418\u0441\u0441\u043B\u0435\u0434\u0443\u0439 \u043A\u043E\u0440\u043E\u0442\u043A\u043E \u0438 \u043F\u043E \u0434\u0435\u043B\u0443 \u2014 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0440\u0430\u0443\u043D\u0434\u043E\u0432 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432, \u043D\u0435 \u0432\u0441\u0451 \u0434\u0435\u0440\u0435\u0432\u043E: \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0443 ${target}, \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u0435 \u043C\u0430\u043D\u0438\u0444\u0435\u0441\u0442\u044B \u0438 \u043A\u043E\u043D\u0444\u0438\u0433\u0438 \u0441\u0431\u043E\u0440\u043A\u0438/\u0442\u0435\u0441\u0442\u043E\u0432 \u0438 2\u20133 \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0445 \u0444\u0430\u0439\u043B\u0430. \u0417\u0430\u043F\u0438\u0448\u0438 \u043F\u043B\u043E\u0442\u043D\u044B\u0439 \u043E\u0440\u0438\u0435\u043D\u0442\u0438\u0440 \u0434\u043B\u044F \u043A\u043E\u0434\u0438\u043D\u0433-\u0430\u0433\u0435\u043D\u0442\u0430: \u0447\u0442\u043E \u0434\u0435\u043B\u0430\u0435\u0442 \u044D\u0442\u0430 \u0447\u0430\u0441\u0442\u044C (1\u20132 \u0441\u0442\u0440\u043E\u043A\u0438); \u0442\u0430\u0431\u043B\u0438\u0446\u0443 \xAB\u043E\u0431\u043B\u0430\u0441\u0442\u044C \u2192 \u0433\u0434\u0435 \u0438\u0441\u043A\u0430\u0442\u044C\xBB \u043F\u043E ${target}; \u0442\u043E\u0447\u043D\u044B\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u044B \u0438\u0437 \u043A\u043E\u043D\u0444\u0438\u0433\u043E\u0432; \u043A\u0430\u043A \u044D\u0442\u0430 \u0447\u0430\u0441\u0442\u044C \u0441\u0432\u044F\u0437\u0430\u043D\u0430 \u0441 \u043E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u043C \u043A\u043E\u0434\u043E\u043C; \u043D\u0435\u043E\u0447\u0435\u0432\u0438\u0434\u043D\u044B\u0435 \u0437\u0430\u043C\u0435\u0442\u043A\u0438 \u043F\u0440\u043E \u0430\u0440\u0445\u0438\u0442\u0435\u043A\u0442\u0443\u0440\u0443/\u0440\u0430\u043D\u0442\u0430\u0439\u043C; \u0441\u043E\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0438 \u0436\u0451\u0441\u0442\u043A\u0438\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F \u2014 \u043E\u0441\u043E\u0431\u0435\u043D\u043D\u043E \u0447\u0442\u043E \u0430\u0433\u0435\u043D\u0442\u0443 \u0434\u0435\u043B\u0430\u0442\u044C \u041D\u0415\u041B\u042C\u0417\u042F; \u0440\u0438\u0441\u043A\u0438, \u043F\u043E\u0434\u0432\u043E\u0434\u043D\u044B\u0435 \u043A\u0430\u043C\u043D\u0438 \u0438 \u0441 \u0447\u0435\u0433\u043E \u043B\u0443\u0447\u0448\u0435 \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u0442\u044C. \u041A\u0430\u0436\u0434\u0430\u044F \u0441\u0442\u0440\u043E\u043A\u0430 \u2014 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u0430\u044F \u0438 \u043D\u0435\u043E\u0447\u0435\u0432\u0438\u0434\u043D\u0430\u044F: \u0431\u0435\u0437 \u043E\u0431\u0449\u0438\u0445 \u0441\u043B\u043E\u0432 \u0438 \u043F\u0435\u0440\u0435\u0441\u043A\u0430\u0437\u0430 README. \u041F\u0438\u0448\u0438 \u043D\u0430 \u044F\u0437\u044B\u043A\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0445 \u0434\u043E\u043A\u043E\u0432 (\u0438\u043B\u0438 \u043D\u0430 \u044F\u0437\u044B\u043A\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F, \u0435\u0441\u043B\u0438 \u0438\u0445 \u043D\u0435\u0442). \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 write_file \u0438\u043B\u0438 search_replace, \u0437\u0430\u0442\u0435\u043C \u043A\u043E\u0440\u043E\u0442\u043A\u043E \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438 \u0432 \u0447\u0430\u0442\u0435, \u0447\u0442\u043E \u0438\u043C\u0435\u043D\u043D\u043E \u0437\u0430\u043F\u0438\u0441\u0430\u043B.`, "slashInitWithTarget"),
      slashCompactDefault: "\u0421\u043E\u0436\u043C\u0438 \u0442\u0435\u043A\u0443\u0449\u0438\u0439 \u0447\u0430\u0442 \u0432 \u043A\u043E\u0440\u043E\u0442\u043A\u043E\u0435 \u0440\u0430\u0431\u043E\u0447\u0435\u0435 \u0440\u0435\u0437\u044E\u043C\u0435. \u0412\u043A\u043B\u044E\u0447\u0438: \u0446\u0435\u043B\u044C, \u0447\u0442\u043E \u0443\u0436\u0435 \u0441\u0434\u0435\u043B\u0430\u043D\u043E, \u0432\u0430\u0436\u043D\u044B\u0435 \u0444\u0430\u0439\u043B\u044B/\u0441\u0438\u043C\u0432\u043E\u043B\u044B, \u0442\u0435\u043A\u0443\u0449\u0438\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F, \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u044B \u0438 \u0442\u043E\u0447\u043D\u044B\u0439 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u0448\u0430\u0433. \u041F\u0438\u0448\u0438 \u043A\u043E\u0440\u043E\u0442\u043A\u043E, \u0447\u0442\u043E\u0431\u044B \u043F\u043E summary \u043C\u043E\u0436\u043D\u043E \u0431\u044B\u043B\u043E \u0441\u0440\u0430\u0437\u0443 \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443.",
      slashCompactWithTarget: /* @__PURE__ */ __name((target) => `\u0421\u043E\u0436\u043C\u0438 \u0442\u0435\u043A\u0443\u0449\u0438\u0439 \u0447\u0430\u0442 \u0432 \u043A\u043E\u0440\u043E\u0442\u043A\u043E\u0435 \u0440\u0430\u0431\u043E\u0447\u0435\u0435 \u0440\u0435\u0437\u044E\u043C\u0435 \u0441 \u0444\u043E\u043A\u0443\u0441\u043E\u043C \u043D\u0430 ${target}. \u0412\u043A\u043B\u044E\u0447\u0438: \u0446\u0435\u043B\u044C, \u0447\u0442\u043E \u0443\u0436\u0435 \u0441\u0434\u0435\u043B\u0430\u043D\u043E, \u0432\u0430\u0436\u043D\u044B\u0435 \u0444\u0430\u0439\u043B\u044B/\u0441\u0438\u043C\u0432\u043E\u043B\u044B, \u0442\u0435\u043A\u0443\u0449\u0438\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F, \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u044B \u0438 \u0442\u043E\u0447\u043D\u044B\u0439 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u0448\u0430\u0433. \u041F\u0438\u0448\u0438 \u043A\u043E\u0440\u043E\u0442\u043A\u043E, \u0447\u0442\u043E\u0431\u044B \u043F\u043E summary \u043C\u043E\u0436\u043D\u043E \u0431\u044B\u043B\u043E \u0441\u0440\u0430\u0437\u0443 \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443.`, "slashCompactWithTarget"),
      proposedPlanTitle: "\u041F\u043B\u0430\u043D",
      proposedPlanBuild: "\u0421\u043E\u0431\u0440\u0430\u0442\u044C",
      proposedPlanOpenTab: "\u041F\u0440\u043E\u0441\u043C\u043E\u0442\u0440",
      proposedPlanExpand: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u043B\u0430\u043D",
      proposedPlanCollapse: "\u0421\u043A\u0440\u044B\u0442\u044C \u043F\u043B\u0430\u043D",
      proposedPlanCodeSection: "\u041A\u043E\u0434 \u043F\u043B\u0430\u043D\u0430",
      proposedPlanCodeBlock: "\u041A\u043E\u0434",
      proposedPlanCodeLines: /* @__PURE__ */ __name((n) => n === 1 ? "1 \u0441\u0442\u0440\u043E\u043A\u0430" : n < 5 ? `${n} \u0441\u0442\u0440\u043E\u043A\u0438` : `${n} \u0441\u0442\u0440\u043E\u043A`, "proposedPlanCodeLines"),
      proposedPlanCodeToggle: "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u043B\u0438 \u0441\u043A\u0440\u044B\u0442\u044C \u043A\u043E\u0434",
      proposedPlanCopy: "\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043B\u0430\u043D",
      proposedPlanStepsCount: /* @__PURE__ */ __name((n) => `${n} ${(0, import_i18n_plural.ruPlural)(n, "\u0448\u0430\u0433", "\u0448\u0430\u0433\u0430", "\u0448\u0430\u0433\u043E\u0432")}`, "proposedPlanStepsCount"),
      proposedPlanFilesCount: /* @__PURE__ */ __name((n) => `${n} ${(0, import_i18n_plural.ruPlural)(n, "\u0444\u0430\u0439\u043B", "\u0444\u0430\u0439\u043B\u0430", "\u0444\u0430\u0439\u043B\u043E\u0432")}`, "proposedPlanFilesCount"),
      proposedPlanMissing: /* @__PURE__ */ __name((names) => `\u041D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442: ${names}`, "proposedPlanMissing"),
      proposedPlanIncompleteHint: "\u0412 \u043F\u043B\u0430\u043D\u0435 \u043D\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0445 \u0440\u0430\u0437\u0434\u0435\u043B\u043E\u0432 \u2014 \u043F\u043E\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u0430\u0433\u0435\u043D\u0442\u0430 \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043F\u043B\u0430\u043D \u043F\u0435\u0440\u0435\u0434 \xAB\u0421\u043E\u0431\u0440\u0430\u0442\u044C\xBB.",
      proposedPlanSection_goal: "\u0426\u0435\u043B\u044C",
      proposedPlanSection_steps: "\u0428\u0430\u0433\u0438",
      proposedPlanSection_files: "\u0417\u0430\u0442\u0440\u043E\u043D\u0443\u0442\u044B\u0435 \u0444\u0430\u0439\u043B\u044B",
      proposedPlanSection_verify: "\u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430",
      proposedPlanTruncated: "\u041F\u043B\u0430\u043D \u043E\u0431\u0440\u0435\u0437\u0430\u043D",
      proposedPlanContinue: "\u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C \u043F\u043B\u0430\u043D",
      proposedPlanContinueHint: "\u041F\u043E\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u0430\u0433\u0435\u043D\u0442\u0430 \u0434\u043E\u043F\u0438\u0441\u0430\u0442\u044C \u043E\u0431\u0440\u0435\u0437\u0430\u043D\u043D\u044B\u0439 \u043F\u043B\u0430\u043D",
      proposedPlanContinuePrompt: "\u041F\u043B\u0430\u043D \u043E\u0431\u0440\u0435\u0437\u0430\u043B\u0441\u044F. \u0412\u044B\u0434\u0430\u0439 \u0435\u0433\u043E \u0437\u0430\u043D\u043E\u0432\u043E \u0446\u0435\u043B\u0438\u043A\u043E\u043C \u0432\u043D\u0443\u0442\u0440\u0438 <proposed_plan>\u2026</proposed_plan>, \u0441\u043E \u0432\u0441\u0435\u043C\u0438 \u0440\u0430\u0437\u0434\u0435\u043B\u0430\u043C\u0438.",
      proposedPlanEdited: "\u0418\u0437\u043C\u0435\u043D\u0451\u043D \u0432 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0435",
      proposedPlanEditedHint: "\u041F\u043B\u0430\u043D.md \u043E\u0442\u043B\u0438\u0447\u0430\u0435\u0442\u0441\u044F \u043E\u0442 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0438 \u2014 \xAB\u0421\u043E\u0431\u0440\u0430\u0442\u044C\xBB \u0432\u043E\u0437\u044C\u043C\u0451\u0442 \u0432\u0435\u0440\u0441\u0438\u044E \u0438\u0437 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0430.",
      proposedPlanStatusDone: "\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D",
      proposedPlanStatusReady: "\u0413\u043E\u0442\u043E\u0432 \u043A \u0441\u0431\u043E\u0440\u043A\u0435",
      proposedPlanStatusStreaming: "\u041F\u0438\u0448\u0435\u0442\u0441\u044F\u2026",
      proposedPlanContextCount: /* @__PURE__ */ __name((n) => `${n} ${(0, import_i18n_plural.ruPlural)(n, "\u043C\u0435\u0441\u0442\u043E", "\u043C\u0435\u0441\u0442\u0430", "\u043C\u0435\u0441\u0442")} \u0432 \u043A\u043E\u0434\u0435`, "proposedPlanContextCount"),
      proposedPlanMissingText_verify: "\u0410\u0433\u0435\u043D\u0442 \u043D\u0435 \u0443\u043A\u0430\u0437\u0430\u043B, \u043A\u0430\u043A \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F",
      proposedPlanComplete: "\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u044C",
      proposedPlanCompletePrompt: /* @__PURE__ */ __name((names) => `\u0414\u043E\u043F\u043E\u043B\u043D\u0438 \u043F\u043B\u0430\u043D: \u0434\u043E\u0431\u0430\u0432\u044C \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u044E\u0449\u0438\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u044B (${names}). \u0412\u044B\u0434\u0430\u0439 \u043F\u043B\u0430\u043D \u0437\u0430\u043D\u043E\u0432\u043E \u0446\u0435\u043B\u0438\u043A\u043E\u043C \u0432\u043D\u0443\u0442\u0440\u0438 <proposed_plan>\u2026</proposed_plan>.`, "proposedPlanCompletePrompt"),
      proposedPlanFootHint: "\u041C\u043E\u0436\u043D\u043E \u043F\u043E\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0432 \u041F\u043B\u0430\u043D.md",
      proposedPlanEditBtn: "\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C",
      proposedPlanEditHint: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u041F\u043B\u0430\u043D.md \u0432 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0435",
      proposedPlanStatusSuperseded: "\u0417\u0430\u043C\u0435\u043D\u0451\u043D",
      proposedPlanImplementBubble: "\u0421\u043E\u0431\u0440\u0430\u0442\u044C \u043F\u043B\u0430\u043D",
      proposedPlanImplementPrefix: "\u0420\u0435\u0430\u043B\u0438\u0437\u0443\u0439 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u043F\u043B\u0430\u043D \u0442\u043E\u0447\u043D\u043E (\u043A\u043E\u043C\u043F\u043E\u043D\u0435\u043D\u0442\u044B, \u043F\u0443\u0442\u0438 \u0438 \u0448\u0430\u0433\u0438 \u2014 \u043A\u0430\u043A \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u043E, \u0431\u0435\u0437 \u043F\u043E\u0434\u043C\u0435\u043D\u044B \u0441\u0432\u043E\u0438\u043C\u0438):",
      pluginsSettingFilePath: "\u043F\u0443\u0442\u044C \u043A \u0444\u0430\u0439\u043B\u0443",
      openGeneratedFile: "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0444\u0430\u0439\u043B",
      suggestStepsTitle: "\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0435 \u0448\u0430\u0433\u0438"
    }
  };
  var STR = UI_STRINGS[UI_LANG];
  var t = /* @__PURE__ */ __name((key, ...args) => {
    const value = STR[key];
    return typeof value === "function" ? value(...args) : value;
  }, "t");
  function effectiveUiLangFromSetting(setting) {
    if (setting === "ru" || setting === "en") {
      return setting;
    }
    return hostResolvedUiLang === "ru" ? "ru" : "en";
  }
  __name(effectiveUiLangFromSetting, "effectiveUiLangFromSetting");
  function applyUiLanguage(nextLang) {
    const lang = nextLang === "ru" ? "ru" : "en";
    const changed = UI_LANG !== lang;
    UI_LANG = lang;
    STR = UI_STRINGS[lang];
    document.documentElement.lang = lang;
    if (!changed) {
      return;
    }
    localizeStaticUi();
    try {
      if (typeof applySelectedMode === "function") {
        applySelectedMode(
          typeof import_panel_state19.panelState.agentMode === "string" && import_panel_state19.panelState.agentMode ? import_panel_state19.panelState.agentMode : "agent",
          { notify: false }
        );
      }
    } catch {
    }
    try {
      if (typeof updateReasonPickerVisibility === "function") {
        updateReasonPickerVisibility();
      }
    } catch {
    }
    try {
      if (typeof setTddMode === "function" && typeof selectedTddMode === "boolean") {
        setTddMode(selectedTddMode, { notify: false });
      }
    } catch {
    }
    try {
      if (typeof forceHarborUiRepaint === "function") {
        forceHarborUiRepaint();
      }
    } catch {
    }
  }
  __name(applyUiLanguage, "applyUiLanguage");
  function init01BootstrapI18n() {
    if (typeof state.draftPrompt !== "string") {
      state.draftPrompt = "";
    }
    if (!state.draftPromptByChat || typeof state.draftPromptByChat !== "object") {
      state.draftPromptByChat = {};
    }
    if (!state.modelByChat || typeof state.modelByChat !== "object") {
      state.modelByChat = {};
    }
    if (!state.modeByChat || typeof state.modeByChat !== "object") {
      state.modeByChat = {};
    }
    if (!state.reasonByChat || typeof state.reasonByChat !== "object") {
      state.reasonByChat = {};
    }
    if (!state.tddByChat || typeof state.tddByChat !== "object") {
      state.tddByChat = {};
    }
    if (typeof state.agentsRailOpen !== "boolean") {
      state.agentsRailOpen = false;
    }
  }
  __name(init01BootstrapI18n, "init01BootstrapI18n");

  // media/src/panel/23-panel-init.js
  init01BootstrapI18n();
  init02DomRefs();
  init03Notifications();
  init04I18nApply();
  init06JetbrainsPolyfills();
  init07ComposerDom();
  init09TimelineTools();
  init12SettingsMcpSkills();
  init12bSettingsPlugins();
  init13SettingsPersistModes();
  init14AgentsArchive();
  init18PickersAndSend();
  init19ClipboardBindings();
  init20MessageRouter();
  init21FeedUx();
  init22ContextPopover();

  // <stdin>
  var import_panel_state20 = __toESM(require_panel_state());
  var import_feed_time2 = __toESM(require_feed_time());
  var import_markdown_prep15 = __toESM(require_markdown_prep());
  var import_narration_steps2 = __toESM(require_narration_steps());
  var import_plan_summary4 = __toESM(require_plan_summary());
  var import_i18n_plural2 = __toESM(require_i18n_plural());
})();
