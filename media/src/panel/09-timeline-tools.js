  import { panelState } from "./lib/panel-state.js";
  import { host, t, UI_LANG } from "./01-bootstrap-i18n.js";
  import { composerDockAnchor, composerEl, messagesEl } from "./02-dom-refs.js";
  import { currentChatTurnEl, ensureChatTurn, keepStatusAtEnd, scrollToBottom, setAgentStatus } from "./08-scroll-and-turns.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { renderInlineMarkdown } from "./16-render-utils.js";
  import { renderDiagramHtml } from "./16b-diagrams.js";
  import { appendMessage, restoringChatScroll } from "./17-message-render.js";
  import { runStartedAt, sendNextStepPrompt, setIdleAndDrain } from "./18-pickers-and-send.js";
  import { narrationTodoStepNumber, stripNarrationStepPrefix } from "./lib/narration-steps.js";
  import { pulseElement } from "./lib/motion.js";
  import { queueSpecDockSync } from "./15d-spec-progress.js";
  /**
   * Map legacy tool names to current tool names so labels stay correct even
   * if a stale bundle is loaded. Keys are old Harbor names; values are the
   * canonical tool name.
   */
  const TOOL_NAME_ALIASES = {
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
    write: "editor",
  };

  function canonicalToolName(raw) {
    const n = String(raw || "").trim();
    return TOOL_NAME_ALIASES[n] || n;
  }

  /** Basename only — option C timeline rows. */
  function fileBase(p) {
    const s = String(p || "").trim().replace(/[\\/]+$/, "");
    if (!s) {
      return "";
    }
    const parts = s.split(/[\\/]/).filter(Boolean);
    return parts[parts.length - 1] || s;
  }

  function argsPreviewFromToolText(text) {
    const raw = String(text || "").replace(/^⚙\s*/, "").trim();
    const match = raw.match(/^[a-zA-Z0-9_]+\(([\s\S]*)\)$/);
    if (match) {
      return match[1];
    }
    // Truncated preview ("⚙ name({...…") — no closing paren. Keep the raw
    // tail so the twin carries the exact args preview of its structured step
    // (the adoption fallback in upsertAgentStep matches on that string).
    const partial = raw.match(/^[a-zA-Z0-9_]+\(([\s\S]*)/);
    return partial ? partial[1] : "";
  }

  function toolStepMatchKey(name, argsPreview, label) {
    const tool = canonicalToolName(name || parseToolName(label) || "");
    let path = "";
    const rawArgs = String(argsPreview || "").trim();
    if (rawArgs) {
      // Scalar field: "path":"...", "command":"...", "url":"...", etc.
      // url/task/skill/question cover fetch/open/skills/ask/spawn cards whose
      // args carry no path — with an empty key their "⚙ name(args)" text twin
      // renders as a duplicate card instead of merging into the step.
      let pathMatch = rawArgs.match(
        /"(?:relativePath|path|file_path|command|query|queries|url|task|skill|question)"\s*:\s*"((?:\\.|[^"\\])*)"/
      );
      // Truncated preview: opening quote present, closing quote cut off.
      if (!pathMatch) {
        pathMatch = rawArgs.match(
          /"(?:relativePath|path|file_path|command|query|queries|url|task|skill|question)"\s*:\s*"((?:\\.|[^"\\])*)/
        );
      }
      if (pathMatch) {
        path = pathMatch[1].replace(/\\"/g, '"');
      }
      // Array field: "commands":["..."], "paths":["..."], "files":["..."], etc.
      // Take the first element so two cards for the same tool_use collapse into
      // one (onStep + onTool both produce the same non-empty key → merge).
      if (!path) {
        const arrayMatch = rawArgs.match(
          /"(?:commands|paths|file_paths|files|queries)"\s*:\s*\["((?:\\.|[^"\\])*)"/
        );
        if (arrayMatch) {
          path = arrayMatch[1].replace(/\\"/g, '"');
        }
      }
      // fetch_web_content ships urls as "requests":[{"url":"..."}].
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
      path = String(label)
        .replace(/^(чтение|запись|правка|список|поиск|команда|read|write|edit|list|search|run)\s+/i, "")
        .replace(/\s*·\s*\d+\s+\S+$/u, "")
        .replace(/\s*\(\+\d+\)\s*$/, "")
        .trim();
    }
    return `${tool}::${fileBase(path)}`;
  }

  /** Format a single command entry — string or {command, args?} object. */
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

  function formatToolHumanLabel(name, argsPreview, metrics, status, resultPreview) {
    const toolName = canonicalToolName(name);
    let args = {};
    const rawArgs = String(argsPreview || "").trim();
    if (rawArgs) {
      try {
        args = JSON.parse(rawArgs);
      } catch {
        // Truncated JSON from step preview — try to pull common fields by regex.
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
          // Truncated mid-string: opening quote present but closing quote cut off.
          const cmdPartial = rawArgs.match(/"command"\s*:\s*"((?:\\.|[^"\\])*)/);
          if (cmdPartial) {
            args.command = cmdPartial[1].replace(/\\"/g, '"');
          }
        }
        // run_commands also accepts a single string: {"commands":"…"}.
        if (!cmdMatch && !args.command) {
          const cmdsStr = rawArgs.match(/"commands"\s*:\s*"((?:\\.|[^"\\])*)/);
          if (cmdsStr) {
            args.commands = cmdsStr[1].replace(/\\"/g, '"');
          }
        }
        // Also try "commands" array for run_commands with truncated JSON.
        if (!cmdMatch && typeof args.commands !== "string") {
          const cmdsMatch = rawArgs.match(
            /"commands"\s*:\s*\[((?:[^\]]{0,200}))/
          );
          if (cmdsMatch) {
            const inner = cmdsMatch[1];
            const items = [];
            const re = /"((?:\\.|[^"\\])*)"/g;
            let m;
            while ((m = re.exec(inner)) !== null) {
              items.push(m[1].replace(/\\"/g, '"'));
            }
            // If no complete quoted string matched (truncated mid-string),
            // try to grab the first quoted prefix.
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
        // No trailing quote requirement: task is often truncated mid-string.
        const taskMatch = rawArgs.match(/"task"\s*:\s*"((?:\\.|[^"\\])*)/);
        if (taskMatch) {
          args.task = taskMatch[1].replace(/\\"/g, '"');
        }
        // Legacy previews truncated inside systemPrompt before task appeared.
        const systemPromptMatch = rawArgs.match(
          /"systemPrompt"\s*:\s*"((?:\\.|[^"\\])*)/
        );
        if (systemPromptMatch) {
          args.systemPrompt = systemPromptMatch[1].replace(/\\"/g, '"');
        }
        // tools_activate: {"names":["a","b"...]} (truncated mid-array).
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
        // Truncated read_files JSON often still has start_line/end_line as bare numbers.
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

    // Helpers to read common tool input shapes.
    const firstString = (v) =>
      typeof v === "string" ? v.trim() : Array.isArray(v) && v.length ? String(v[0] || "").trim() : "";
    const filesFromArgs = () => {
      const out = [];
      const push = (v) => {
        if (typeof v === "string" && v.trim()) out.push(v.trim());
        else if (v && typeof v === "object") {
          const p = v.path || v.relativePath || v.file_path;
          if (typeof p === "string" && p.trim()) out.push(p.trim());
        }
      };
      for (const key of ["files", "paths", "file_paths"]) {
        const v = args[key];
        if (Array.isArray(v)) v.forEach(push);
        else if (v) push(v);
      }
      if (!out.length && (args.path || args.relativePath)) {
        out.push(String(args.path || args.relativePath).trim());
      }
      return out;
    };
    const m = metrics || {};
    const asPositiveLine = (v) => {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const formatLineRange = (startLine, endLine) => {
      const sl = asPositiveLine(startLine);
      if (!sl) return "";
      const el = asPositiveLine(endLine);
      return el ? ` (${sl}–${el})` : ` (${sl}+)`;
    };

    switch (toolName) {
      case "read_files": {
        const paths = (m.files && m.files.length ? m.files : filesFromArgs());
        const names = paths
          .map((p) => fileBase(String(p || "")))
          .filter(Boolean);
        if (!names.length) {
          return t("toolHumanRead", "");
        }
        // Правило батчинга поощряет multi-file чтения — показываем каждый файл
        // батча; после трёх имён остаток сворачиваем в +N, чтобы карточка
        // оставалась компактной.
        const shown = names.slice(0, 3).join(", ");
        const extra = names.length > 3 ? ` +${names.length - 3}` : "";
        // Range only when a single file is shown — otherwise `(12–40)` after a
        // multi-name list looks like it applies to every file.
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
        const filePath =
          (m.files && m.files[0]) || args.path || args.relativePath || "";
        const isCreate = m.created === true || (!args.old_text && !args.insert_line && !!args.new_text);
        return isCreate
          ? t("toolHumanCreate", fileBase(filePath))
          : t("toolHumanReplace", fileBase(filePath));
      }
      case "list_files":
        return t("toolHumanList", fileBase(args.path || args.relativePath) || ".");
      case "search_codebase": {
        const query = firstString(args.queries || args.query || args.pattern);
        const previewMatches =
          typeof m.matches === "number"
            ? m.matches
            : (String(resultPreview || "").match(/:\d+:/g) || []).length;
        const countSuffix =
          status === "done" && previewMatches > 0 ? ` (${previewMatches})` : "";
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
        const exitSuffix =
          status === "error" && typeof m.exitCode === "number"
            ? ` · ${t("toolMetricExit")} ${m.exitCode}`
            : "";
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
        const statusSuffix =
          typeof m.httpStatus === "number" ? ` · ${m.httpStatus}` : "";
        return (
          t("toolHumanHttp", `${method} ${String(args.url || "").trim()}`.trim()) +
          statusSuffix
        );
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
        const short = task.length > 80 ? `${task.slice(0, 77)}…` : task;
        const base = t("toolHumanSpawn", short);
        if (status === "error") {
          const err = String(resultPreview || "")
            .replace(/^Субагент ошибка:\s*/i, "")
            .replace(/^Sub-agent error:\s*/i, "")
            .trim();
          if (err) {
            const errShort = err.length > 100 ? `${err.slice(0, 97)}…` : err;
            return `${base} · ${t("toolSpawnError", errShort)}`;
          }
          return `${base} · ${t("toolSpawnError", "")}`;
        }
        return base;
      }
      case "vision_attached_screenshot":
        return t("toolHumanVisionAttached");
      case "vision_page_url":
        return t("toolHumanVisionPageUrl");
      case "tools_activate": {
        let names = Array.isArray(args.names)
          ? args.names.map((n) => String(n || "").trim()).filter(Boolean)
          : [];
        // Result text: "Activated: a, b. Their schemas are…" — when the args
        // preview lost the array, the outcome still names the tools.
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

  export function formatToolLine(text) {
    const raw = String(text || "").replace(/^⚙\s*/, "").trim();
    const match = raw.match(/^([a-zA-Z0-9_]+)\(([\s\S]*)\)$/);
    if (!match) {
      return raw;
    }
    return formatToolHumanLabel(match[1], match[2]);
  }

  function parseToolName(text) {
    const raw = String(text || "").replace(/^⚙\s*/, "").trim();
    const match = raw.match(/^([a-zA-Z0-9_]+)\(/);
    if (match) {
      return match[1];
    }
    const line = String(text || "");
    const prefix = line.split("·")[0].trim().toLowerCase();
    if (
      prefix === "read" ||
      prefix === t("toolKindRead").toLowerCase()
    ) {
      return "read_file";
    }
    if (
      prefix === "write" ||
      prefix === t("toolKindWrite").toLowerCase()
    ) {
      return "write_file";
    }
    if (
      prefix === "replace" ||
      prefix === t("toolKindReplace").toLowerCase()
    ) {
      return "search_replace";
    }
    if (
      prefix === "list" ||
      prefix === t("toolKindList").toLowerCase()
    ) {
      return "list_files";
    }
    if (
      prefix === "search" ||
      prefix === t("toolKindSearch").toLowerCase()
    ) {
      return "search_text";
    }
    if (
      prefix === "run" ||
      prefix === t("toolKindRun").toLowerCase()
    ) {
      return "run_command";
    }
    if (
      prefix === "fetch" ||
      prefix === t("toolKindFetch").toLowerCase()
    ) {
      return "fetch_url";
    }
    if (
      prefix === "open" ||
      prefix === t("toolKindOpen").toLowerCase()
    ) {
      return "open_external";
    }
    if (prefix === "mcp" || prefix === t("toolKindMcp").toLowerCase()) {
      return "mcp__tool";
    }
    return "";
  }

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
    if (
      n === "vision" ||
      n === "inspect_images" ||
      n === "vision_attached_screenshot" ||
      n === "vision_page_url" ||
      n === "vision_figma_screenshot" ||
      n === "vision_page_screenshot"
    ) {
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

  function toolTypeLabels(group) {
    const counts = new Map();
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
      "explore",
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

  function toolTypesSummary(group) {
    return toolTypeLabels(group).join(" · ");
  }

  /** Count timeline steps: tools + thinking + compaction/retry (not text deltas). */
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

  function stepsCountLabel(n) {
    if (n <= 0) {
      return "";
    }
    if (n === 1) {
      return t("stepsOne");
    }
    return t("stepsMany", n);
  }

  /** Tool steps that ended with status «error» (shown in the run summary). */
  function timelineToolErrorsCount(group) {
    if (!group) {
      return 0;
    }
    return group.querySelectorAll(
      '.agent-step[data-step-kind="tool"][data-status="error"]'
    ).length;
  }

  /** Steps users perceive as actions: tool calls only (no thinking/text). */
  function timelineToolStepsCount(group) {
    if (!group) {
      return 0;
    }
    return group.querySelectorAll(
      ".agent-step[data-step-kind='tool']"
    ).length;
  }

  /** Unique edited-file count across write/edit steps (for the sealed summary). */
  function timelineEditedFilesCount(group) {
    if (!group) {
      return 0;
    }
    const files = new Set();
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

  export function timelineLooksLikeTransportFailure(group) {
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
        el.querySelector(".agent-step-label")?.textContent ||
          el.dataset.raw ||
          ""
      );
      return /API\s*5\d\d\b|Internal Server Error|ECONNRESET|fetch failed/i.test(
        label
      );
    });
  }

  export function markFailedToolGroups() {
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

  /**
   * End a failed run in the live UI: seal «Работаю…», show error bubble, clear busy.
   * Idempotent — safe if host also sent append/idle.
   */
  export function finishRunWithError(text, detail) {
    const msg = String(text || "").trim();
    const full = String(detail || "").trim();
    sealToolGroups();
    markFailedToolGroups();
    if (msg) {
      const last = panelState.uiMessagesCache[panelState.uiMessagesCache.length - 1];
      const same =
        last &&
        last.role === "error" &&
        String(last.text || "") === msg &&
        String(last.detail || "") === full;
      if (!same) {
        panelState.uiMessagesCache.push({
          role: "error",
          text: msg,
          ...(full ? { detail: full } : {}),
        });
        appendMessage(
          "error",
          msg,
          panelState.uiMessagesCache.length - 1,
          -1,
          undefined,
          true,
          undefined,
          undefined,
          full || undefined
        );
      }
    }
    setAgentStatus("", true);
    setIdleAndDrain();
    scrollToBottom();
  }

  /**
   * Run finished (idle/stopped/error): flip timelines that were sealed
   * mid-run from «выполняю» to «выполнено» and stop their pulsing dot.
   */
  export function finalizeRunningTimelines() {
    for (const group of messagesEl.querySelectorAll(
      ".tool-group.agent-timeline.is-run-working"
    )) {
      group.classList.remove("is-run-working");
      updateToolGroupSummary(group);
    }
    refreshAllSubagentOrchestration();
    // Host `runDuration` may arrive after finalize hid the time (no step
    // stamp yet) — paint it so «выполнено · … · 18,6 с» is not lost.
    if (
      panelState.lastRunDurationMs > 0 &&
      panelState.lastRunDurationChatId === String(panelState.activeChatId || "")
    ) {
      applyRunDurationToTimeline(panelState.lastRunDurationMs, panelState.lastTtftMs, panelState.lastRunOutputTokens);
    }
  }

  export function sealToolGroups() {    for (const group of messagesEl.querySelectorAll(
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
      // Промежуточный текст модели запечатывает ленту посреди хода —
      // ход ещё идёт, поэтому сводка остаётся «выполняю» до конца всего
      // запуска (idle/stopped снимает флаг через finalizeRunningTimelines).
      // Флаг — только лентам ТЕКУЩЕГО хода и только ЖИВОМУ потоку:
      // при перерисовке истории (редактирование/повторная отправка,
      // messagesReplaced, init/showChat) restoringChatScroll = true и
      // запечатанные ленты прошлых ходов остаются «выполнено».
      if (panelState.busy && !restoringChatScroll) {
        const turn = group.closest(".chat-turn");
        if (!currentChatTurnEl || !turn || turn === currentChatTurnEl) {
          group.classList.add("is-run-working");
        }
      }
      // Collapse the whole work timeline into a single header («N шагов»).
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
      // Auto-collapse long Thinking blocks once the turn advances to tools/text.
      collapseLongThinkingSteps(group);
    }
    // Legacy separate reasoning blocks: drop if timeline already has thinking,
    // or if the legacy block itself never received real reasoning content.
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
    // Merge leftover duplicate timelines / identical Thinking in the same turn.
    collapseTurnThinkingDuplicates();
    refreshAllSubagentOrchestration();
  }

  function normalizeThinkingKey(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function thinkingStepsIn(scope) {
    if (!scope) {
      return [];
    }
    return [...scope.querySelectorAll(".agent-step[data-step-kind='thinking']")];
  }

  function agentStepsInBody(body) {
    if (!body) {
      return [];
    }
    return [...body.children].filter(
      (el) => el.classList && el.classList.contains("agent-step")
    );
  }

  /** Drop identical Thinking cards across the whole turn (keep first). */
  function collapseTurnThinkingDuplicates() {
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : messagesEl;
    const seen = new Set();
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
    // Also merge leftover empty / duplicate timeline groups.
    dedupeTurnTimelines();
  }

  function dedupeThinkingSteps(group) {
    if (!group) {
      return;
    }
    const body = group.querySelector(".tool-group-body");
    if (!body) {
      return;
    }
    const seenThinking = new Set();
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

  /**
   * Drop Thinking steps that never received real reasoning content (still on
   * the «Thinking…» / «Continuing…» placeholder). At seal time the turn is
   * complete — if real reasoning had been streamed, it would have replaced the
   * placeholder during streaming. A placeholder at seal means no reasoning was
   * produced, so we remove it when the turn has other real content (assistant
   * text in .msg-wrap-assistant, tool/compaction/retry steps, or non-placeholder
   * thinking). Text answer lives outside the tool-group (.msg-wrap-assistant),
   * so we check the parent .chat-turn too. Fixes the empty Thinking card shown
   * for models that don't stream reasoning_content (e.g. Qwen3-Coder-Next).
   */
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
    // Non-placeholder thinking or non-thinking steps (tools/compaction/retry)
    // inside the timeline count as real content.
    const hasRealInGroup =
      thinkingSteps.some((el) => !isThinkingPlaceholder(el.dataset.raw)) ||
      steps.some((el) => el.dataset.stepKind !== "thinking");
    // Assistant text answer lives in .msg-wrap-assistant (outside the tool-group),
    // so check the parent .chat-turn. Covers both committed and streaming text.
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

  /**
   * Clean placeholder-only Thinking cards from ALREADY-SEALED groups in the
   * current turn. sealToolGroups() runs inside appendMessage BEFORE the
   * assistant text element is appended to the DOM, so dropPlaceholderThinkingSteps
   * can't see the text at seal time. This second pass runs after the text is in
   * the DOM and removes placeholders that should have been dropped at seal.
   */
  export function cleanSealedThinkingPlaceholders() {
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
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
        ),
      ];
      if (!thinkingSteps.length) {
        continue;
      }
      const hasRealInGroup =
        thinkingSteps.some((el) => !isThinkingPlaceholder(el.dataset.raw)) ||
        Boolean(
          body.querySelector(
            ".agent-step:not([data-step-kind='thinking'])"
          )
        );
      // Remove placeholder thinking steps regardless of whether the group
      // has other real content (tools, non-placeholder thinking). The
      // placeholder means no reasoning was streamed for that round — it
      // should not stay visible next to tool calls or the final answer.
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

  function findTurnThinkingByText(text) {
    const key = normalizeThinkingKey(text);
    if (!key || isThinkingPlaceholder(key)) {
      return null;
    }
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : messagesEl;
    for (const el of thinkingStepsIn(turn)) {
      if (normalizeThinkingKey(el.dataset.raw) === key) {
        return el;
      }
    }
    return null;
  }

  function findLatestTurnThinking() {
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : messagesEl;
    const all = thinkingStepsIn(turn);
    return all.length ? all[all.length - 1] : null;
  }

  /** True if a committed (non-queued) tool appears after `el` in the turn. */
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
      if (
        steps[i].dataset.stepKind === "tool" &&
        steps[i].dataset.status &&
        steps[i].dataset.status !== "queued"
      ) {
        return true;
      }
    }
    return false;
  }

  export function dedupeTurnTimelines() {
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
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

  export function updateReasoningGroupSummary(group) {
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
      toggle.title = group.classList.contains("is-collapsed")
        ? t("showThinking")
        : t("hideThinking");
    }
  }

  function isThinkingPlaceholder(text) {
    const raw = String(text || "").trim();
    return (
      !raw ||
      raw === "Thinking…" ||
      raw === "Thinking..." ||
      raw === "Planning…" ||
      raw === "Planning..." ||
      raw === "Reviewing…" ||
      raw === "Reviewing..." ||
      raw === "Reason…" ||
      raw === "Reason..." ||
      raw === "Thoughts…" ||
      raw === "Thoughts..." ||
      raw === "Разум…" ||
      raw === "Разум..." ||
      raw === "Мысли…" ||
      raw === "Мысли..." ||
      raw === "Думаю…" ||
      raw === "Думаю..." ||
      raw === "Планирую…" ||
      raw === "Планирую..." ||
      raw === "Изучаю…" ||
      raw === "Изучаю..." ||
      raw === "Continuing…" ||
      raw === "Continuing..."
    );
  }

  /**
   * Reasoning goes into the unified timeline (Zed-like), not a separate card.
   */
  export function upsertReasoning(text, options = {}) {
    const raw = String(text || "").trim();
    if (!raw) {
      return null;
    }
    return upsertAgentStep({
      stepId: options.stepId || "thinking-live",
      kind: "thinking",
      text: raw,
    });
  }

  export function clearStoppedRunArtifacts() {
    if (panelState.streamingEl) {
      const wrap = panelState.streamingEl.closest(".msg-wrap-assistant");
      (wrap || panelState.streamingEl).remove();
      panelState.streamingEl = null;
    }
    panelState.streamingRenderScheduled = false;

    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
    if (turn) {
      for (const group of turn.querySelectorAll(".tool-group")) {
        group.remove();
      }
      for (const card of turn.querySelectorAll(".subagent-orchestration")) {
        card.remove();
      }
      for (const group of turn.querySelectorAll(".reasoning-group")) {
        group.remove();
      }
    } else {
      // Fallback для старой/восстановленной разметки: незапечатанная группа
      // всегда относится к текущему незавершённому запуску.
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

    while (
      panelState.uiMessagesCache.length &&
      panelState.uiMessagesCache[panelState.uiMessagesCache.length - 1]?.role === "tool"
    ) {
      panelState.uiMessagesCache.pop();
    }

    // Stop button: the host may not succeed in re-posting the todo card with
    // an "error" status (postToRunChat is gated on isChatRunCurrent, which is
    // false after abort). As a client-side fallback, force any still-running
    // todo plan cards into a cancelled state so the header spinner and the
    // in_progress item spinners stop immediately.
    cancelRunningTodoPlans();
  }

  /**
   * Force every visible todo plan card that's still "running" into a
   * cancelled/error state. Recovers the step list from the rendered item DOM
   * (data attributes) so it doesn't depend on the host re-posting anything.
   */
  function cancelRunningTodoPlans() {
    const cards = messagesEl.querySelectorAll(
      '.agent-step-todo[data-status="running"]'
    );
    if (!cards.length) {
      return;
    }
    const cancelledText = t("cancelledByUser") || "Cancelled by user";
    for (const el of cards) {
      // Rebuild steps[] from rendered item DOM: data-todo-status / title.
      const items = el.querySelectorAll(".todo-plan-item");
      const steps = [];
      items.forEach((row) => {
        const titleEl = row.querySelector(".todo-plan-item-title");
        const rawStatus =
          row.getAttribute("data-todo-status") || "pending";
        const status =
          rawStatus === "done"
            ? "done"
            : rawStatus === "in_progress"
              ? "pending" // turn the in_progress one into pending on cancel
              : "pending";
        steps.push({
          title: titleEl ? titleEl.textContent || "" : "",
          status,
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
        ...(el.getAttribute("data-agent-id")
          ? { agentId: el.getAttribute("data-agent-id") }
          : {}),
        ...(el.getAttribute("data-agent-name")
          ? { agentName: el.getAttribute("data-agent-name") }
          : {}),
        ...(el.getAttribute("data-agent-role")
          ? { agentRole: el.getAttribute("data-agent-role") }
          : {}),
      });
    }
  }

  /**
   * When the assistant finishes successfully without a final update_todo call
   * that marks every step "done", auto-complete any still-running todo plan
   * cards so the user sees a finished checklist instead of a stuck spinner.
   */
  export function completeRunningTodoPlans() {
    const cards = messagesEl.querySelectorAll(
      '.agent-step-todo[data-status="running"]'
    );
    if (!cards.length) {
      return;
    }
    for (const el of cards) {
      const card = /** @type {any} */ (el);
      const stored = Array.isArray(card.__harborTodoSteps) ? card.__harborTodoSteps : [];
      const steps = stored.length
        ? stored.map((item) => ({ ...item, status: "done" }))
        : [...el.querySelectorAll(".todo-plan-item")].map((row) => {
            const titleEl = row.querySelector(".todo-plan-item-title");
            return {
              title: titleEl ? titleEl.textContent || "" : "",
              status: "done",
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
        ...(el.getAttribute("data-agent-id")
          ? { agentId: el.getAttribute("data-agent-id") }
          : {}),
        ...(el.getAttribute("data-agent-name")
          ? { agentName: el.getAttribute("data-agent-name") }
          : {}),
        ...(el.getAttribute("data-agent-role")
          ? { agentRole: el.getAttribute("data-agent-role") }
          : {}),
      });
    }
  }

  export function toolGroupHasContent(group) {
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

  /** Full-turn duration stamped on a step (or the group) by the host (0 when unknown). */
  function groupRunDurationMs(group) {
    const el =
      (group.matches("[data-run-duration-ms]") ? group : null) ||
      group.querySelector("[data-run-duration-ms]");
    if (!el) {
      return 0;
    }
    const ms = Number(el.getAttribute("data-run-duration-ms")) || 0;
    return ms > 0 ? ms : 0;
  }

  /** TTFT stamped with run duration (0 when unknown). */
  function groupTtftMs(group) {
    const el =
      (group.matches("[data-ttft-ms]") ? group : null) ||
      group.querySelector("[data-ttft-ms]") ||
      (group.matches("[data-run-duration-ms]") ? group : null) ||
      group.querySelector("[data-run-duration-ms]");
    if (!el) {
      return 0;
    }
    const ms = Number(el.getAttribute("data-ttft-ms")) || 0;
    return ms > 0 ? ms : 0;
  }

  /** Выходные токены хода, штампованные хостом (0 когда неизвестны). */
  function groupOutputTokens(group) {
    const el =
      (group.matches("[data-output-tokens]") ? group : null) ||
      group.querySelector("[data-output-tokens]");
    if (!el) {
      return 0;
    }
    const n = Number(el.getAttribute("data-output-tokens")) || 0;
    return n > 0 ? n : 0;
  }

  /**
   * Stamp the collapsed timeline of the current turn with the full run
   * duration (host `runDuration` message / late step stamp). Also used when
   * the step-level stamp never landed — otherwise «выполнено» renders
   * without the time.
   */
  export function applyRunDurationToTimeline(runDurationMs, ttftMs, runOutputTokens) {
    if (!(runDurationMs > 0)) {
      return;
    }
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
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

  function formatRunDuration(ms) {
    const seconds = ms / 1000;
    if (UI_LANG === "ru") {
      return seconds >= 90
        ? `${Math.floor(seconds / 60)} мин ${Math.round(seconds % 60)} с`
        : `${seconds.toFixed(1).replace(".", ",")} с`;
    }
    return seconds >= 90
      ? `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`
      : `${seconds.toFixed(1)} s`;
  }

  /**
   * Скорость генерации хода — выходные токены в секунду:
   * «18,6 с · 62 ток/с». Пусто, когда токены хода неизвестны.
   */
  function formatTokenSpeed(outputTokens, ms) {
    if (!(outputTokens > 0) || !(ms > 0)) {
      return "";
    }
    const speed = outputTokens / (ms / 1000);
    const value = speed >= 10 ? String(Math.round(speed)) : speed.toFixed(1);
    return `${UI_LANG === "ru" ? value.replace(".", ",") : value} ${t(
      "tokenSpeedUnit"
    )}`;
  }

  /**
   * Live stopwatch: update the .tool-group-duration element of the active
   * tool group with the elapsed wall-clock time since runStartedAt.
   * Called every second by the interval started in setBusy(true).
   */
  export function updateLiveStopwatch() {
    if (!runStartedAt) {
      return;
    }
    const group = getLiveStopwatchGroup();
    if (!group) {
      return;
    }
    paintLiveStopwatch(group);
    updateSubagentOrchestrationElapsed();
  }

  /**
   * Paint the live elapsed time into one group's .tool-group-duration.
   * Returns false when the slot is owned by a host stamp / has no target —
   * the caller must then leave (or hide) the element alone.
   */
  function paintLiveStopwatch(group) {
    if (!group || !runStartedAt) {
      return false;
    }
    // Never clobber the final host stamp («выполнено · 18,6 с»).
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

  /** Status / tooltip: "1,2 → 18,6 с" when TTFT known, else just total. */
  function formatTurnTiming(ttftMs, totalMs) {
    if (!(totalMs > 0)) {
      return "";
    }
    const total = formatRunDuration(totalMs);
    if (ttftMs > 0 && ttftMs < totalMs) {
      // Drop the unit from the TTFT side so the arrow reads "1,2 → 18,6 с".
      const ttftRaw = formatRunDuration(ttftMs).replace(/\s*(с|s|мин|min).*$/, "");
      return t("runTiming", ttftRaw, total);
    }
    return total;
  }

  /** Hover detail only when both TTFT and total are known. */
  function formatTurnTimingDetail(ttftMs, totalMs) {
    if (!(totalMs > 0) || !(ttftMs > 0) || ttftMs >= totalMs) {
      return "";
    }
    return formatTurnTiming(ttftMs, totalMs);
  }

  export function updateToolGroupSummary(group) {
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
        hasSteps && !group.classList.contains("is-collapsed")
          ? "true"
          : "false"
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
        // Тихая лента: «выполнено · 4 шага · 2 файла» + шеврон +
        // итоговое время справа от «>»; TTFT→всего — в title при hover.
        const base = group.classList.contains("is-run-working")
          ? t("runWorking")
          : t("runDone");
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
          parts.push(`+${reviewAdd} −${reviewDel}`);
        }
        // Шаги с ошибкой (упавшая команда, неудачная правка) не должны
        // прятаться за зелёным «выполнено»: число ошибок — в сводку,
        // класс — для янтарной точки.
        const stepErrors = timelineToolErrorsCount(group);
        group.classList.toggle("has-step-errors", stepErrors > 0);
        if (stepErrors > 0) {
          parts.push(t("runErrors", stepErrors));
        }
        summary.textContent = `${base}${
          parts.length ? ` · ${parts.join(" · ")}` : ""
        }`;
        summary.removeAttribute("title");
      } else {
        const base = t("runWorking");
        summary.textContent = types ? `${base} · ${types}` : base;
        summary.removeAttribute("title");
      }
    }
    if (durationEl) {
      if (
        group.dataset.sealed === "1" &&
        group.dataset.failed !== "1" &&
        runDurationMs > 0
      ) {
        durationEl.hidden = false;
        const tokenSpeed = formatTokenSpeed(
          groupOutputTokens(group),
          runDurationMs
        );
        durationEl.textContent = tokenSpeed
          ? `${formatRunDuration(runDurationMs)} · ${tokenSpeed}`
          : formatRunDuration(runDurationMs);
        if (timingDetail) {
          durationEl.title = timingDetail;
        } else {
          durationEl.removeAttribute("title");
        }
      } else if (!paintLiveStopwatch(group)) {
        // Mid-run (no host stamp yet) the live stopwatch owns this slot —
        // hiding it here is what made «сколько он работает» disappear.
        durationEl.hidden = true;
        durationEl.textContent = "";
        durationEl.removeAttribute("title");
      }
    }
    if (toggle) {
      const sealedTypes =
        group.dataset.sealed === "1" && group.dataset.failed !== "1"
          ? toolTypesSummary(group)
          : "";
      const tipParts = [];
      if (!hasSteps) {
        toggle.title = "";
      } else if (group.classList.contains("is-collapsed")) {
        tipParts.push(
          sealedTypes ? `${t("showSteps")} · ${sealedTypes}` : t("showSteps")
        );
        if (timingDetail) {
          tipParts.push(timingDetail);
        }
        toggle.title = tipParts.join(" · ");
      } else {
        tipParts.push(t("hideSteps"));
        if (timingDetail) {
          tipParts.push(timingDetail);
        }
        toggle.title = tipParts.join(" · ");
      }
    }
  }

  function createToolGroup() {
    const group = document.createElement("div");
    group.className = "tool-group agent-timeline is-collapsed";
    group.innerHTML =
      `<button type="button" class="tool-group-toggle" aria-expanded="false" disabled>` +
      `<span class="tool-group-summary">${escapeHtml(t("runWorking"))}</span>` +
      `<span class="material-symbols-outlined tool-group-chevron" aria-hidden="true" hidden>expand_more</span>` +
      `<span class="tool-group-duration" hidden></span>` +
      `</button>` +
      `<div class="tool-group-live-note"></div>` +
      `<div class="tool-group-body agent-timeline-body"></div>`;
    return group;
  }

  function getActiveToolGroup() {
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
    const scope = turn || messagesEl;
    // Keep one open timeline for the turn even if assistant stream
    // was inserted after it (otherwise we spawn a second «Работаю…»).
    const open = scope.querySelectorAll(".tool-group:not([data-sealed])");
    if (open.length > 0) {
      return open[open.length - 1];
    }
    return null;
  }

  /**
   * Paint target for the live stopwatch. Prefers the open timeline of the
   * run, but intermediate model text seals that timeline mid-run
   * (sealToolGroups) — then the group is kept as «is-run-working» and still
   * owns the clock. Without this fallback «сколько он работает» disappeared
   * for the rest of the run.
   */
  function getLiveStopwatchGroup() {
    const open = getActiveToolGroup();
    if (open) {
      return open;
    }
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
    const scope = turn || messagesEl;
    const working = scope.querySelectorAll(".tool-group.is-run-working");
    return working.length > 0 ? working[working.length - 1] : null;
  }

  /** Latest thinking step after the last committed tool in this timeline body. */
  function findOpenThinkingStep(body) {
    if (!body) {
      return null;
    }
    const steps = agentStepsInBody(body);
    let lastToolIx = -1;
    for (let i = 0; i < steps.length; i += 1) {
      // Early stream "queued" tools must not open a new Thinking phase —
      // the model often abandons them and only answers in text.
      if (
        steps[i].dataset.stepKind === "tool" &&
        steps[i].dataset.status &&
        steps[i].dataset.status !== "queued"
      ) {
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

  export function ensureActiveToolGroup(opts) {
    const existing = getActiveToolGroup();
    if (existing) {
      return existing;
    }
    // Промежуточный текст модели запечатал ленту, но ход продолжается:
    // переоткрываем её вместо создания второй строки «выполняю» —
    // один ход, одна лента (итог сводки считается по всем раундам).
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
    const scope = turn || messagesEl;
    const reopenable = [
      ...scope.querySelectorAll(
        ".tool-group.agent-timeline.is-run-working[data-sealed]"
      ),
    ];
    // Mid-run history remount (init/showChat) seals the live group without
    // is-run-working (restoringChatScroll). Reopen the last group that has no
    // final duration stamp instead of spawning a second «выполняю».
    // Skip for a fresh user-initiated run — that must start a new timeline.
    if (!reopenable.length && panelState.busy && !(opts && opts.freshRun)) {
      const undated = [
        ...scope.querySelectorAll(
          ".tool-group.agent-timeline[data-sealed]:not([data-run-duration-ms])"
        ),
      ];
      if (undated.length) {
        reopenable.push(undated[undated.length - 1]);
      }
    }
    if (reopenable.length) {
      const group = reopenable[reopenable.length - 1];
      group.classList.remove("is-run-working");
      delete group.dataset.sealed;
      updateToolGroupSummary(group);
      keepStatusAtEnd();
      return group;
    }
    // Always start collapsed; user can expand via the toggle. Summary still
    // updates with the current step while the run is live.
    const group = createToolGroup();
    const turnEl = ensureChatTurn();
    // Новая лента — ВЫШЕ карточки рассуждений: карточка должна идти после
    // строки «выполняю/выполнено», а не над ней.
    const textCard = findTurnTextStep(turnEl);
    if (textCard) {
      turnEl.insertBefore(group, textCard);
    } else {
      turnEl.appendChild(group);
    }
    keepStatusAtEnd();
    return group;
  }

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
    if (kind === "reflection") {
      return "fact_check";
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

  function toolStepIcon(name, status) {
    if (status === "error") {
      return "error";
    }
    // Running: spinner glyph (the row icon spins via agent-step-spin) — a
    // rotating type icon (account_tree, terminal, …) looks broken.
    if (status === "running") {
      return "progress_activity";
    }
    // Type icon stays after done — option C rows, not checkmarks.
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

  /** Direct-child reasoning/text card of the turn scope (не из вложенных ходов). */
  function findTurnTextStep(turnScope) {
    for (const card of turnScope.querySelectorAll(".agent-step-text-outside")) {
      if (card.parentElement === turnScope) {
        return card;
      }
    }
    return null;
  }

  /** Карточка рассуждений идёт ПОСЛЕ строки «выполняю…/выполнено · …». */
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

  /**
   * Intermediate assistant text (a completed text block from an earlier
   * model round of this turn). ONE card per turn: each new portion replaces
   * the previous content instead of stacking another paragraph, and the card
   * stays after the collapsed «выполняю/выполнено» timeline line — right
   * before the answer, not above the steps.
   */
  function upsertTextBlockStep(step) {
    const raw = String(step.text || "").trim();
    if (!raw) {
      return null;
    }
    const turnScope =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : messagesEl;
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
    el.innerHTML =
      `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">subject</span>` +
      `<span class="agent-step-label agent-step-text-label"></span>`;
    const textLabel = el.querySelector(".agent-step-text-label");
    if (textLabel) {
      // «Шаг N — …» only makes sense next to a plan card; without one the
      // number points nowhere — show the note without it.
      const shown = findDockableTodoCard()
        ? raw
        : stripNarrationStepPrefix(raw) || raw;
      textLabel.innerHTML = renderInlineMarkdown(shown);
    }
    advanceTodoPlanFromNarration(raw);
    positionTextStepAfterTimeline(turnScope, el);
    keepStatusAtEnd();
    scrollToBottom();
    return el;
  }

  // ── Sub-agent orchestration card ─────────────────────────────────────────
  // Aggregated «Subagents working» card of a turn: the main agent node plus
  // one card per spawned sub-agent (role/name, model, status, step count,
  // per-agent Stop) and a «Stop all» action cancelling every active child.
  // Derived purely from the step DOM already in the turn (spawn_agent cards
  // + nested child steps), so it survives reload / history restore.
  const subagentStartedAtByKey = new Map();
  // Agent ids whose child transcript is expanded in the orchestration card.
  // Module-level so the state survives the card's innerHTML re-renders.
  const expandedSubagentTranscripts = new Set();

  // Role visuals + capability chips mirror src/subagentRoles.ts (the child's
  // tool policy: read-only roles never edit; test-runner keeps the shell).
  const SUBAGENT_ROLE_META = {
    explorer: {
      icon: "travel_explore",
      cls: "explorer",
      known: true,
      readonly: true,
      shell: false,
    },
    "code-reviewer": {
      icon: "fact_check",
      cls: "reviewer",
      known: true,
      readonly: true,
      shell: false,
    },
    "test-runner": {
      icon: "science",
      cls: "tester",
      known: true,
      readonly: true,
      shell: true,
    },
    fixer: {
      icon: "build",
      cls: "fixer",
      known: true,
      readonly: false,
      shell: true,
    },
    "ui-designer": {
      icon: "palette",
      cls: "designer",
      known: true,
      readonly: false,
      shell: true,
    },
  };

  function subagentRoleMeta(role) {
    const key = String(role || "")
      .trim()
      .toLowerCase();
    return (
      SUBAGENT_ROLE_META[key] || {
        icon: "smart_toy",
        cls: "generic",
        known: false,
        readonly: false,
        shell: false,
      }
    );
  }

  function subagentCapabilityChips(role) {
    const meta = subagentRoleMeta(role);
    if (!meta.known) {
      return [];
    }
    const chips = [
      meta.readonly ? t("subagentCapReadonly") : t("subagentCapEdit"),
    ];
    if (meta.shell) {
      chips.push(t("subagentCapShell"));
    }
    return chips;
  }

  /** Human tool name without the `mcp__<server>__` prefix. */
  function subagentToolShortName(name) {
    const raw = String(name || "");
    if (raw.startsWith("mcp__")) {
      const parts = raw.split("__");
      return parts.slice(2).join("__") || parts[parts.length - 1] || raw;
    }
    return raw;
  }

  /** Best-effort short arg hint (task/query/jql/url/path/command/…) from argsPreview. */
  function subagentArgHint(argsPreview) {
    const raw = String(argsPreview || "").trim();
    if (!raw) {
      return "";
    }
    const keys = [
      "task",
      "query",
      "queries",
      "jql",
      "url",
      "path",
      "relativePath",
      "file_path",
      "command",
      "commands",
      "prompt",
      "question",
      "issueKey",
      "key",
      "id",
    ];
    let args = null;
    try {
      args = JSON.parse(raw);
    } catch {
      const m = raw.match(
        /"(?:task|query|jql|url|path|relativePath|file_path|command|prompt|question|issueKey|key|id)"\s*:\s*"((?:\\.|[^"\\])*)/
      );
      if (m) {
        return m[1].replace(/\\"/g, '"').trim();
      }
      return "";
    }
    if (!args || typeof args !== "object") {
      return "";
    }
    for (const key of keys) {
      const v = args[key];
      if (typeof v === "string" && v.trim()) {
        return v.trim();
      }
      if (Array.isArray(v) && v.length) {
        const first = v[0];
        if (typeof first === "string" && first.trim()) {
          return first.trim();
        }
        if (first && typeof first === "object") {
          const p = first.path || first.file_path || first.url;
          if (typeof p === "string" && p.trim()) {
            return p.trim();
          }
        }
      }
    }
    return "";
  }

  /** Readable description of one child tool step for the activity line/transcript. */
  function subagentStepLabel(child) {
    const human = String(
      formatToolHumanLabel(
        child.name,
        child.argsPreview,
        child.metrics,
        child.status,
        child.resultPreview
      ) || ""
    ).trim();
    const short = subagentToolShortName(child.name);
    let text = human.replace(/^MCP\s*·\s*/i, "").trim();
    if (!text || text === short) {
      const hint = subagentArgHint(child.argsPreview);
      if (hint) {
        text = hint;
      }
    }
    return shortSubagentText(text, 80);
  }

  function parseMetricsAttr(raw) {
    if (!raw) {
      return undefined;
    }
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  function subagentUsageOf(el) {
    const raw = String(el.dataset.agentUsage || "");
    if (!raw) {
      return null;
    }
    try {
      const usage = JSON.parse(raw);
      return usage && typeof usage === "object" ? usage : null;
    } catch {
      return null;
    }
  }

  function cleanSubagentResult(raw) {
    return String(raw || "")
      .replace(/^Субагент ошибка:\s*/i, "")
      .replace(/^Sub-agent error:\s*/i, "")
      .replace(/^Subagent error:\s*/i, "")
      .trim();
  }

  function spawnTaskFromPreview(argsPreview) {
    const raw = String(argsPreview || "").trim();
    if (!raw) {
      return "";
    }
    try {
      const args = JSON.parse(raw);
      const task = String(
        args.task || args.prompt || args.systemPrompt || ""
      ).trim();
      if (task) {
        return task;
      }
    } catch {
      const m = raw.match(/"task"\s*:\s*"((?:\\.|[^"\\])*)/);
      if (m) {
        return m[1].replace(/\\"/g, '"').trim();
      }
    }
    return "";
  }

  function shortSubagentText(text, max = 72) {
    const s = String(text || "").replace(/\s+/g, " ").trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  }

  function subagentStatusKeyOf(el) {
    const status = String(el.dataset.status || "");
    if (status === "running") {
      return "running";
    }
    if (!status || status === "queued" || status === "pending") {
      return "queued";
    }
    if (status === "done") {
      return "done";
    }
    const preview = String(el.dataset.resultPreview || "");
    if (/отменён|cancelled/i.test(preview)) {
      return "cancelled";
    }
    return "error";
  }

  function spawnStepsInTurn(turn) {
    if (!turn) {
      return [];
    }
    return [
      ...turn.querySelectorAll(
        '.agent-step[data-step-kind="tool"][data-tool-name="spawn_agent"]'
      ),
    ];
  }

  function collectSubagentModels(turn) {
    const spawns = spawnStepsInTurn(turn);
    const childrenByAgent = new Map();
    for (const child of turn.querySelectorAll(
      ".agent-step[data-parent-tool-call-id][data-agent-id]"
    )) {
      const id = String(child.dataset.agentId || "");
      if (!id) {
        continue;
      }
      // Only tool steps belong to the transcript; the child's own plan card
      // has no parentToolCallId and is filtered by step kind.
      if (String(child.dataset.stepKind || "tool") !== "tool") {
        continue;
      }
      const list = childrenByAgent.get(id) || [];
      list.push({
        stepId: String(child.dataset.stepId || ""),
        name: String(child.dataset.toolName || ""),
        argsPreview: String(child.dataset.argsPreview || ""),
        resultPreview: String(child.dataset.resultPreview || ""),
        status: String(child.dataset.status || "done"),
        durationMs: Number(child.getAttribute("data-duration-ms")) || 0,
        metrics: parseMetricsAttr(child.dataset.metrics),
      });
      childrenByAgent.set(id, list);
    }
    const now = Date.now();
    const agents = spawns.map((el, index) => {
      const agentId = String(el.dataset.agentId || el.dataset.stepId || "");
      const stepKey = `${agentId}|${String(el.dataset.stepId || index)}`;
      const statusKey = subagentStatusKeyOf(el);
      const active = statusKey === "running" || statusKey === "queued";
      let startedAt = subagentStartedAtByKey.get(stepKey);
      if (active && !startedAt) {
        startedAt = now;
        subagentStartedAtByKey.set(stepKey, startedAt);
      }
      const doneMs = Number(el.dataset.durationMs);
      let elapsedMs = 0;
      if (active && startedAt) {
        elapsedMs = Math.max(0, now - startedAt);
      } else if (Number.isFinite(doneMs) && doneMs > 0) {
        elapsedMs = doneMs;
      } else if (startedAt) {
        elapsedMs = Math.max(0, now - startedAt);
      }
      const children = childrenByAgent.get(agentId) || [];
      // Current activity of a running child: the tool step in flight (or the
      // most recent one) powers the live line on the card.
      const latest =
        [...children].reverse().find((c) => c.status === "running") ||
        children[children.length - 1] ||
        null;
      const activity = active && latest
        ? {
            tool: subagentToolShortName(latest.name),
            text: subagentStepLabel(latest),
          }
        : null;
      return {
        index,
        agentId,
        stepKey,
        name: String(el.dataset.agentName || ""),
        role: String(el.dataset.agentRole || ""),
        model: String(el.dataset.agentModel || ""),
        task: shortSubagentText(spawnTaskFromPreview(el.dataset.argsPreview)),
        statusKey,
        active,
        stepCount: children.length,
        children,
        activity,
        resultPreview: cleanSubagentResult(el.dataset.resultPreview),
        usage: subagentUsageOf(el),
        transcriptOpen: expandedSubagentTranscripts.has(agentId),
        elapsedMs,
        startedAt: startedAt || 0,
      };
    });
    const total = agents.length;
    const finished = agents.filter((a) => !a.active).length;
    const activeCount = total - finished;
    const totalSteps = agents.reduce((sum, a) => sum + a.stepCount, 0);
    let overallMs = 0;
    if (activeCount > 0) {
      const starts = agents
        .filter((a) => a.active && a.startedAt > 0)
        .map((a) => a.startedAt);
      if (starts.length) {
        overallMs = Math.max(0, now - Math.min(...starts));
      }
    } else if (total > 0) {
      overallMs = agents.reduce((max, a) => Math.max(max, a.elapsedMs), 0);
    }
    return { agents, total, finished, activeCount, overallMs, totalSteps };
  }

  function subagentStatusLabel(statusKey) {
    switch (statusKey) {
      case "running":
        return t("subagentsStatusRunning");
      case "queued":
        return t("subagentsStatusQueued");
      case "done":
        return t("subagentsStatusDone");
      case "cancelled":
        return t("subagentsStatusCancelled");
      default:
        return t("subagentsStatusError");
    }
  }

  function renderTranscriptStepHtml(child) {
    const status = child.status || "done";
    const icon =
      status === "error"
        ? "error"
        : status === "running"
          ? "progress_activity"
          : "check_circle";
    const short = subagentToolShortName(child.name);
    const label = subagentStepLabel(child);
    const duration =
      child.durationMs > 0 ? formatRunDuration(child.durationMs) : "";
    return (
      `<div class="sa-step" data-status="${escapeHtml(status)}">` +
      `<span class="material-symbols-outlined sa-step-icon${
        status === "running" ? " is-spinning" : ""
      }" aria-hidden="true">${icon}</span>` +
      (short ? `<span class="sa-step-tool">${escapeHtml(short)}</span>` : "") +
      (label ? `<span class="sa-step-arg">${escapeHtml(label)}</span>` : "") +
      (duration
        ? `<span class="sa-step-ms">${escapeHtml(duration)}</span>`
        : "") +
      `</div>`
    );
  }

  function renderSubagentCardHtml(a) {
    const role = subagentRoleMeta(a.role);
    const active = a.active;
    const statusIcon = active
      ? "progress_activity"
      : a.statusKey === "error"
        ? "error"
        : a.statusKey === "cancelled"
          ? "block"
          : "check_circle";
    const icon = role.known ? role.icon : statusIcon;
    const title = a.role || a.name || t("toolHumanSpawn", "");
    const badge = a.role && a.name && a.name !== a.role ? a.name : "";
    const duration =
      a.elapsedMs > 0
        ? `<span class="subagent-card-duration" data-subagent-idx="${a.index}"> · ${escapeHtml(
            formatRunDuration(a.elapsedMs)
          )}</span>`
        : `<span class="subagent-card-duration" data-subagent-idx="${a.index}"></span>`;
    const statusDot =
      `<span class="sa-status-dot${active ? " is-live" : ""}${
        a.statusKey === "error" ? " is-error" : ""
      }" aria-hidden="true"></span>`;
    const caps = subagentCapabilityChips(a.role)
      .map((label) => `<span class="sa-chip">${escapeHtml(label)}</span>`)
      .join("");
    const activityHtml = active
      ? `<div class="sa-activity">` +
        `<span class="sa-spinner" aria-hidden="true"></span>` +
        (a.activity && a.activity.tool
          ? `<span class="sa-tool">${escapeHtml(a.activity.tool)}</span>`
          : "") +
        `<span class="sa-activity-text">${escapeHtml(
          a.activity && a.activity.text
            ? a.activity.text
            : a.statusKey === "queued"
              ? t("subagentsStatusQueued")
              : t("subagentThinking")
        )}</span>` +
        (a.stepCount > 0
          ? `<span class="sa-activity-time">${escapeHtml(
              t("subagentsStepNo", a.stepCount)
            )}</span>`
          : "") +
        `</div>`
      : "";
    const resultText = !active
      ? shortSubagentText(a.resultPreview, 160)
      : "";
    const resultHtml = resultText
      ? `<div class="sa-result" data-status="${escapeHtml(a.statusKey)}">` +
        `<span class="material-symbols-outlined sa-result-icon" aria-hidden="true">${statusIcon}</span>` +
        `<span class="sa-result-text">${escapeHtml(resultText)}</span>` +
        `</div>`
      : "";
    const tokens = Number(a.usage && a.usage.outputTokens);
    const tokenChip =
      tokens > 0
        ? `<span class="sa-chip sa-tokens">${escapeHtml(
            t("subagentUsage", tokens)
          )}</span>`
        : "";
    const transcriptHtml = a.children.length
      ? `<div class="sa-transcript" data-subagent-transcript="${escapeHtml(
          a.agentId
        )}"${a.transcriptOpen ? "" : " hidden"}>` +
        a.children.map(renderTranscriptStepHtml).join("") +
        `</div>`
      : "";
    const transcriptBtn = a.children.length
      ? `<button type="button" class="sa-foot-btn" data-toggle-subagent-transcript="${escapeHtml(
          a.agentId
        )}" aria-expanded="${a.transcriptOpen ? "true" : "false"}">` +
        `<span>${escapeHtml(t("subagentsTranscript"))}</span>` +
        `<span class="material-symbols-outlined sa-foot-chevron" aria-hidden="true">${
          a.transcriptOpen ? "expand_less" : "expand_more"
        }</span>` +
        `</button>`
      : "";
    return (
      `<div class="subagent-card" data-agent-id="${escapeHtml(a.agentId)}" data-status="${escapeHtml(a.statusKey)}">` +
      `<div class="subagent-card-head">` +
      `<span class="subagent-card-icon role-${escapeHtml(role.cls)}" aria-hidden="true">` +
      `<span class="material-symbols-outlined">${icon}</span>` +
      `</span>` +
      `<span class="subagent-card-title">${escapeHtml(title)}</span>` +
      (badge
        ? `<span class="subagent-card-badge">${escapeHtml(badge)}</span>`
        : "") +
      (a.model
        ? `<span class="subagent-card-model">${escapeHtml(a.model)}</span>`
        : "") +
      `<span class="subagent-card-status">${statusDot}${escapeHtml(
        subagentStatusLabel(a.statusKey)
      )}${duration}</span>` +
      `</div>` +
      (a.task
        ? `<div class="subagent-card-task">${escapeHtml(a.task)}</div>`
        : "") +
      activityHtml +
      resultHtml +
      `<div class="subagent-card-foot">` +
      caps +
      `<span class="subagent-card-steps">${escapeHtml(
        t("subagentsSteps", a.stepCount)
      )}</span>` +
      tokenChip +
      `<span class="sa-foot-actions">` +
      transcriptBtn +
      (active
        ? `<button type="button" class="subagent-card-stop" data-agent-id="${escapeHtml(
            a.agentId
          )}">${escapeHtml(t("stopSubagent"))}</button>`
        : "") +
      `</span>` +
      `</div>` +
      transcriptHtml +
      `</div>`
    );
  }

  function renderSubagentOrchestration(turn) {
    if (!turn) {
      return;
    }
    const spawns = spawnStepsInTurn(turn);
    let card = null;
    for (const child of [...turn.children]) {
      if (
        child.classList &&
        child.classList.contains("subagent-orchestration")
      ) {
        card = child;
        break;
      }
    }
    if (!spawns.length) {
      if (card) {
        card.remove();
      }
      return;
    }
    const { agents, total, finished, activeCount, overallMs, totalSteps } =
      collectSubagentModels(turn);
    if (!card) {
      card = document.createElement("div");
      card.className = "subagent-orchestration";
      const group = spawns[0].closest(".tool-group");
      if (group && group.parentElement === turn) {
        turn.insertBefore(card, group);
      } else {
        turn.appendChild(card);
      }
    }
    const doneAll = activeCount === 0 && total > 0;
    // Default state: expanded while work is in flight, compact pill once the
    // whole group is done — until the user toggles it explicitly.
    if (card.dataset.collapsedTouched !== "1") {
      card.dataset.collapsed = doneAll ? "1" : "0";
    }
    const collapsed = card.dataset.collapsed === "1";
    const title =
      activeCount > 0 ? t("subagentsWorking") : t("subagentsIdleTitle");
    const meta =
      activeCount > 0
        ? `${t("subagentsCount", total)} · ${t(
            "subagentsFinished",
            finished,
            total
          )}`
        : `${t("subagentsFinished", finished, total)}${
            totalSteps > 0 ? ` · ${t("subagentsSteps", totalSteps)}` : ""
          }`;
    const overall =
      overallMs > 0
        ? `<span class="subagent-orchestration-elapsed" data-subagent-overall> · ${escapeHtml(
            formatRunDuration(overallMs)
          )}</span>`
        : `<span class="subagent-orchestration-elapsed" data-subagent-overall></span>`;
    const pillMinis = doneAll
      ? `<span class="sa-pill-minis">` +
        agents
          .map((a) => {
            const m = subagentRoleMeta(a.role);
            return (
              `<span class="sa-role-mini role-${escapeHtml(m.cls)}" aria-hidden="true">` +
              `<span class="material-symbols-outlined">${m.icon}</span>` +
              `</span>`
            );
          })
          .join("") +
        `</span>`
      : "";
    const waitHtml =
      activeCount > 0
        ? `<div class="subagent-orchestration-wait">` +
          `<span class="sa-spinner" aria-hidden="true"></span>` +
          `<span>${escapeHtml(
            t("subagentsWaitingAgents", activeCount)
          )}</span>` +
          `</div>`
        : "";
    card.innerHTML =
      `<div class="subagent-orchestration-head">` +
      `<button type="button" class="subagent-orchestration-toggle" aria-expanded="${
        collapsed ? "false" : "true"
      }">` +
      `<span class="material-symbols-outlined subagent-orchestration-icon${
        doneAll ? " is-done" : ""
      }" aria-hidden="true">${doneAll ? "check_circle" : "account_tree"}</span>` +
      `<span class="subagent-orchestration-title">${escapeHtml(title)}</span>` +
      `<span class="subagent-orchestration-meta">${escapeHtml(meta)}${overall}</span>` +
      pillMinis +
      `<span class="material-symbols-outlined subagent-orchestration-chevron" aria-hidden="true">${
        collapsed ? "expand_more" : "expand_less"
      }</span>` +
      `</button>` +
      (activeCount > 0
        ? `<button type="button" class="subagent-orchestration-stop-all">` +
          `<span class="material-symbols-outlined" aria-hidden="true">stop_circle</span>` +
          `<span>${escapeHtml(t("stopAllSubagents"))}</span>` +
          `</button>`
        : "") +
      `</div>` +
      `<div class="subagent-orchestration-body">` +
      `<div class="subagent-orchestration-main">` +
      `<span class="material-symbols-outlined" aria-hidden="true">smart_toy</span>` +
      `<div class="subagent-orchestration-main-text">` +
      `<div class="subagent-card-title">${escapeHtml(t("subagentsMainAgent"))}</div>` +
      `<div class="subagent-card-sub">${escapeHtml(
        t("subagentsCoordinating", total)
      )}</div>` +
      waitHtml +
      `</div>` +
      `</div>` +
      `<div class="subagent-orchestration-children">` +
      agents.map(renderSubagentCardHtml).join("") +
      `</div>` +
      `</div>`;
    card.dataset.agentCount = String(total);
    card.dataset.activeCount = String(activeCount);
    card.dataset.finished = doneAll ? "1" : "0";
    card.classList.toggle("is-collapsed", collapsed);
    card.classList.toggle("is-pill", doneAll && collapsed);
    const toggle = card.querySelector(".subagent-orchestration-toggle");
    if (toggle) {
      toggle.addEventListener("click", () => {
        const next = card.dataset.collapsed === "1" ? "0" : "1";
        card.dataset.collapsed = next;
        card.dataset.collapsedTouched = "1";
        card.classList.toggle("is-collapsed", next === "1");
        card.classList.toggle(
          "is-pill",
          next === "1" && card.dataset.finished === "1"
        );
        toggle.setAttribute("aria-expanded", next === "0" ? "true" : "false");
        const chevron = card.querySelector(".subagent-orchestration-chevron");
        if (chevron) {
          chevron.textContent = next === "1" ? "expand_more" : "expand_less";
        }
      });
    }
    const stopAll = card.querySelector(".subagent-orchestration-stop-all");
    if (stopAll) {
      stopAll.addEventListener("click", (event) => {
        event.stopPropagation();
        host.postMessage({
          type: "cancelSubagents",
          chatId: panelState.activeChatId || "",
        });
      });
    }
    for (const btn of card.querySelectorAll(".subagent-card-stop")) {
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        const agentId = String(btn.dataset.agentId || "").trim();
        if (!agentId) {
          return;
        }
        host.postMessage({
          type: "cancelSubagent",
          chatId: panelState.activeChatId || "",
          agentId,
        });
      });
    }
    for (const btn of card.querySelectorAll(
      "[data-toggle-subagent-transcript]"
    )) {
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        const agentId = String(
          btn.getAttribute("data-toggle-subagent-transcript") || ""
        );
        if (!agentId) {
          return;
        }
        const next = btn.getAttribute("aria-expanded") !== "true";
        btn.setAttribute("aria-expanded", String(next));
        const chev = btn.querySelector(".sa-foot-chevron");
        if (chev) {
          chev.textContent = next ? "expand_less" : "expand_more";
        }
        for (const panel of card.querySelectorAll(".sa-transcript")) {
          if (
            panel.getAttribute("data-subagent-transcript") === agentId
          ) {
            panel.hidden = !next;
          }
        }
        if (next) {
          expandedSubagentTranscripts.add(agentId);
        } else {
          expandedSubagentTranscripts.delete(agentId);
        }
      });
    }
  }

  function refreshSubagentOrchestrationFor(el) {
    if (!el) {
      return;
    }
    const turn =
      el.closest(".chat-turn") ||
      (currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null);
    if (turn) {
      renderSubagentOrchestration(turn);
    }
  }

  function refreshAllSubagentOrchestration() {
    for (const turn of messagesEl.querySelectorAll(".chat-turn")) {
      renderSubagentOrchestration(turn);
    }
  }

  /** Live tick: refresh only the elapsed labels of the open orchestration card. */
  function updateSubagentOrchestrationElapsed() {
    const turn =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : null;
    if (!turn) {
      return;
    }
    const card = turn.querySelector(".subagent-orchestration");
    if (!card) {
      return;
    }
    const { agents, overallMs } = collectSubagentModels(turn);
    for (const a of agents) {
      const el = card.querySelector(`[data-subagent-idx="${a.index}"]`);
      if (el) {
        el.textContent =
          a.elapsedMs > 0 ? ` · ${formatRunDuration(a.elapsedMs)}` : "";
      }
    }
    const totalEl = card.querySelector("[data-subagent-overall]");
    if (totalEl) {
      totalEl.textContent =
        overallMs > 0 ? ` · ${formatRunDuration(overallMs)}` : "";
    }
  }

  export function upsertAgentStep(step) {
    if (!step || !step.stepId) {
      return null;
    }
    if (step.kind === "text") {
      return upsertTextBlockStep(step);
    }
    // suggest_next_steps: the raw tool card stays hidden — its payload is
    // rendered as a button row under the assistant answer instead.
    if (
      step.kind === "tool" &&
      (step.name === SUGGEST_STEPS_TOOL ||
        step.stepId === SUGGEST_STEPS_STEP_ID)
    ) {
      return upsertSuggestSteps(step);
    }
    // generate_images / render_artifact raw twin: hidden — the payload step
    // (stable id) renders the rich card with the thumbnail / open button.
    if (
      step.kind === "tool" &&
      GENERATED_ARTIFACT_TOOLS.includes(step.name) &&
      !GENERATED_STEP_IDS.includes(step.stepId)
    ) {
      return null;
    }

    // Spec progress (update_spec_progress) — hidden data holder inside the
    // turn; the visible ring widget above the composer is rendered by
    // 15d-spec-progress.js from this node (snapshot survives reloads).
    if (step.kind === "spec") {
      const turnScope =
        currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
          ? currentChatTurnEl
          : messagesEl;
      const specSel = `.agent-step-spec[data-step-id="${String(step.stepId).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
      let specEl = turnScope.querySelector(specSel);
      const progress = step.specProgress;
      if (!progress || !Number(progress.total)) {
        if (specEl) {
          specEl.remove();
        }
        queueSpecDockSync();
        return null;
      }
      if (!specEl) {
        specEl = document.createElement("div");
        specEl.className = "msg tool agent-step agent-step-spec";
        specEl.dataset.stepId = step.stepId;
        ensureChatTurn().appendChild(specEl);
      }
      specEl.dataset.stepKind = "spec";
      specEl.dataset.status = step.status || "running";
      specEl.__harborSpecProgress = progress;
      queueSpecDockSync();
      return specEl;
    }

    // Plan card (update_todo) lives OUTSIDE the collapsed tool group — it must
    // stay visible while the steps timeline is folded. Upsert into the turn.
    if (step.kind === "todo") {
      const turnScope = currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : messagesEl;
      const todoSel = `.agent-step[data-step-id="${String(step.stepId).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
      let todoEl = turnScope.querySelector(todoSel);
      // No tasks → no plan card. Avoids an empty «План» placeholder
      // (e.g. a failed update_todo that carried no step items).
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
      // A plan card cancelled by Stop must not be revived by a late/queued
      // "step" message still in the host pipe after the abort.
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
        (step.agentId && String(step.agentId) !== "main") ||
          step.agentName ||
          step.agentRole
      );
      if (isSubagentPlan) {
        todoEl.dataset.subagentCard = "1";
      } else {
        delete todoEl.dataset.subagentCard;
      }
      todoEl.classList.add("agent-step-todo");
      todoEl.classList.toggle("agent-step-todo-subagent", isSubagentPlan);
      // Fresh update_todo → the plan is in sync again; the dock's stale
      // hint counts edits from here (see noteEditForTodoPlan).
      todoEl.__harborEditIds = new Set();
      renderTodoStep(todoEl, step);
      // Pin the plan card right under the user's prompt, above the step /
      // thinking timeline, regardless of the order events arrive in.
      positionTodoPlanAfterUser(turnScope, todoEl);
      keepStatusAtEnd();
      scrollToBottom();
      return todoEl;
    }

    // Thinking: resolve target node BEFORE opening a new timeline group.
    if (step.kind === "thinking") {
      const incoming = String(step.text || "").trim();
      const incomingKey = normalizeThinkingKey(incoming);

      // Same text already on screen → update that card, never clone.
      const sameText = findTurnThinkingByText(incoming);
      if (sameText) {
        sameText.dataset.stepId = step.stepId;
        renderThinkingStep(sameText, incoming);
        collapseTurnThinkingDuplicates();
        keepStatusAtEnd();
        scrollToBottom();
        return sameText;
      }

      // Reuse latest Thinking when still in the same phase (no committed tool after it).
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
    // Late stamps (runDurationMs) arrive after assistantDone sealed the
    // original group. Find that step FIRST — ensureActiveToolGroup would
    // otherwise spawn an empty «Работаю…» card next to the finished timeline.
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
      } else if (!step.parentToolCallId) {
        // Adoption fallback: "⚙ name(args)" twins of tools whose args carry no
        // path-like field (tools_activate, mcp, …) get an empty match key and
        // never merge above — the twin and its structured step would render as
        // two identical cards. The twin is created from the very same host line
        // that carries this args preview, so match it exactly.
        const twin = findToolStepByArgsPreview(
          body,
          step.name,
          step.argsPreview,
          true
        );
        if (twin) {
          el = twin;
          el.dataset.stepId = step.stepId;
        }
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
      // Сгенерированный контент (render_diagram, generate_images,
      // render_artifact) — содержимое сообщения, а не процесс: рисуем карточку
      // в теле сообщения рядом с группой шагов, чтобы блок-схема была видна
      // без раскрытия «выполнено · N шагов» (docs/sdd/diagrams-maps).
      if (group && GENERATED_ARTIFACT_TOOLS.includes(String(step.name || ""))) {
        el.classList.add("agent-step-content");
        const holder = group.parentElement;
        const lastContent = holder
          ? Array.from(holder.children)
              .filter((node) => node.classList && node.classList.contains("agent-step-content"))
              .pop()
          : null;
        (lastContent || group).insertAdjacentElement("afterend", el);
      } else {
        body.appendChild(el);
      }
    }
    el.dataset.stepKind = step.kind || "tool";
    if (step.status) {
      el.dataset.status = step.status;
    }
    if (step.name) {
      el.dataset.toolName = step.name;
    }
    // Sub-agent child steps: indented under the parent spawn_agent card.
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
    if (step.agentModel) {
      el.dataset.agentModel = String(step.agentModel);
    }
    if (step.agentUsage) {
      try {
        el.dataset.agentUsage = JSON.stringify(step.agentUsage);
      } catch {
        /* usage is an optional display hint — ignore unparsable payloads */
      }
    }
    if (step.kind === "tool") {
      el.dataset.argsPreview = String(step.argsPreview || "");
    }
    if (step.metrics) {
      try {
        el.dataset.metrics = JSON.stringify(step.metrics);
      } catch {
        /* metrics are optional display hints — ignore unparsable payloads */
      }
    }
    // Host stamps the full turn duration (ms) on the turn's last tool step
    // when the run succeeds — the group summary renders it after «выполнено».
    if (typeof step.runDurationMs === "number" && step.runDurationMs > 0) {
      // Use setAttribute — dataset.runDurationMs produces "data-run-duration-m-s"
      // (hyphen before each capital), but groupRunDurationMs queries
      // "[data-run-duration-ms]".  setAttribute keeps the name literal.
      el.setAttribute("data-run-duration-ms", String(Math.round(step.runDurationMs)));
      if (typeof step.ttftMs === "number" && step.ttftMs > 0) {
        el.setAttribute("data-ttft-ms", String(Math.round(step.ttftMs)));
      }
      if (
        typeof step.runOutputTokens === "number" &&
        step.runOutputTokens > 0
      ) {
        el.setAttribute(
          "data-output-tokens",
          String(Math.round(step.runOutputTokens))
        );
      }
      const ownerGroup = el.closest(".tool-group");
      if (ownerGroup) {
        // Late duration stamps arrive after assistantDone has sealed the group.
        // ensureActiveToolGroup may have reopened it (is-run-working → unseal)
        // — re-seal so updateToolGroupSummary renders the "выполнено" branch
        // which includes the duration.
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
      el.innerHTML =
        `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">${icon}</span>` +
        `<span class="agent-step-label"></span>`;
      const labelEl = el.querySelector(".agent-step-label");
      if (labelEl) {
        const toolName = String(step.name || "");
        const isSpawn =
          toolName === "spawn_agent" || toolName.startsWith("subagent_");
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
          const short = task.length > 80 ? `${task.slice(0, 77)}…` : task;
          const title = t("toolHumanSpawn", short);
          let err = String(step.resultPreview || el.dataset.resultPreview || "")
            .replace(/^Субагент ошибка:\s*/i, "")
            .replace(/^Sub-agent error:\s*/i, "")
            .trim();
          if (err.length > 100) {
            err = `${err.slice(0, 97)}…`;
          }
          labelEl.textContent = "";
          const titleSpan = document.createElement("span");
          titleSpan.className = "agent-step-title";
          titleSpan.textContent = title;
          labelEl.appendChild(titleSpan);
          const errSpan = document.createElement("span");
          errSpan.className = "agent-step-error";
          errSpan.textContent = ` · ${t("toolSpawnError", err)}`;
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
        // Per-tool wall-clock duration (from runtime TurnTiming).
        const toolMs =
          typeof step.durationMs === "number" && step.durationMs >= 0
            ? step.durationMs
            : Number(el.getAttribute("data-duration-ms")) || 0;
        if (
          toolMs > 0 &&
          (step.status === "done" || step.status === "error")
        ) {
          const dur = document.createElement("span");
          dur.className = "agent-step-duration";
          dur.textContent = formatRunDuration(toolMs);
          labelEl.appendChild(dur);
        }
        // Sub-agent identity (role · name) and usage summary (spawn card +
        // nested child steps); values arrive through AgentStepEvent/UiMessageStep.
        const agentName = String(step.agentName || "").trim();
        const agentRole = String(step.agentRole || "").trim();
        if (agentName || agentRole) {
          const badge = document.createElement("span");
          badge.className = "agent-step-agent-badge";
          badge.textContent = `${t("subagentBadge", agentName, agentRole)} · `;
          labelEl.prepend(badge);
        }
        const agentTokens = Number(step.agentUsage && step.agentUsage.outputTokens);
        if (agentTokens > 0) {
          const usage = document.createElement("span");
          usage.className = "agent-step-usage";
          usage.textContent = ` · ${t("subagentUsage", agentTokens)}`;
          labelEl.appendChild(usage);
        }
        // Active sub-agents can be cancelled individually (FR-COORD-03).
        if (
          step.name === "spawn_agent" &&
          step.status === "running" &&
          step.agentId
        ) {
          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "agent-step-cancel-subagent";
          cancelBtn.title = t("cancelSubagent");
          cancelBtn.setAttribute("aria-label", t("cancelSubagent"));
          cancelBtn.innerHTML =
            '<span class="material-symbols-outlined" aria-hidden="true">stop_circle</span>';
          cancelBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            host.postMessage({
              type: "cancelSubagent",
              chatId: panelState.activeChatId || "",
              agentId: String(step.agentId),
            });
          });
          labelEl.appendChild(cancelBtn);
        }
      }
      if (
        step.name === "spawn_agent" ||
        String(step.name || "").startsWith("subagent_") ||
        step.parentToolCallId ||
        step.agentId
      ) {
        refreshSubagentOrchestrationFor(el);
      }
      // Комментарий модели («Нашёл версию, правлю…») остаётся
      // самостоятельной строкой ленты ПЕРЕД инструментом — хронологичный
      // список: текст, затем шаг. Раньше текст приклеивался описанием
      // в карточку инструмента.
    } else {
      el.classList.remove("agent-step-thinking");
      const icon = agentStepStatusIcon(step.status, step.kind);
      const label =
        step.kind === "compaction"
          ? step.text || "Context compacted"
          : step.kind === "checkpoint"
            ? step.text || "Workspace checkpoint"
            : step.kind === "retry"
            ? step.text ||
              `Retry ${step.attempt || "?"}/${step.maxAttempts || "?"}`
            : step.kind === "reflection"
              ? [step.text || "Self-check", step.resultPreview || ""]
                  .filter(Boolean)
                  .join(" · ")
              : step.text || step.kind || "";
      el.innerHTML =
        `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">${icon}</span>` +
        `<span class="agent-step-label"></span>`;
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
        compareBtn.innerHTML =
          '<span class="material-symbols-outlined" aria-hidden="true">difference</span>';
        compareBtn.onclick = (event) => {
          event.stopPropagation();
          host.postMessage({
            type: "compareCheckpoint",
            chatId: panelState.activeChatId || "",
            checkpointRunCount: Number(step.checkpointRunCount) || undefined,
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
          chatId: panelState.activeChatId || "",
          checkpointRunCount: Number(step.checkpointRunCount) || undefined,
        });
      };
    }

    updateToolGroupSummary(group);
    dropRawToolRows(group);
    keepStatusAtEnd();
    scrollToBottom();
    return el;
  }

  /**
   * Keep the update_todo plan card pinned as the first element of the turn's
   * work area — directly under the user prompt and above the tool/thinking
   * timeline. Repeated calls are safe (same-position moves are no-ops) and the
   * card is re-pinned on every update so an assistant message or tool group
   * appended later never pushes it down.
   */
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

  /**
   * Re-pin every update_todo plan card under its user prompt. Safe to call
   * repeatedly — positionTodoPlanAfterUser is a same-position no-op. Wired to
   * the ResizeObserver in 19-clipboard-bindings.js: a reflow can change a user
   * bubble's height, and the plan card must stay directly under it.
   */
  export function relpinAllTodoTops() {
    for (const todoEl of messagesEl.querySelectorAll(".agent-step-todo")) {
      const turnScope = todoEl.closest(".chat-turn") || messagesEl;
      positionTodoPlanAfterUser(turnScope, todoEl);
    }
    for (const suggestEl of messagesEl.querySelectorAll(".agent-step-suggest")) {
      const turnScope = suggestEl.closest(".chat-turn") || messagesEl;
      positionSuggestStepsAfterAssistant(turnScope, suggestEl);
    }
  }

  /* ------------------------------------------------------------------
   * suggest_next_steps (PI-Desktop parity): the tool call itself is not
   * rendered — its payload becomes a row of 1-3 buttons under the last
   * assistant answer; a click sends the step prompt as the next user turn.
   * ------------------------------------------------------------------ */
  const SUGGEST_STEPS_TOOL = "suggest_next_steps";
  /** Stable stepId of the payload step (src/suggestNextStepsTool.ts). */
  const SUGGEST_STEPS_STEP_ID = "suggest-next-steps";

  function suggestStepsSelector(stepId) {
    return `.agent-step[data-step-id="${String(stepId)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')}"]`;
  }

  /** Sanitized copy of the payload for rendering (1-3 valid items). */
  function suggestStepsFrom(step) {
    const raw = Array.isArray(step && step.nextSteps) ? step.nextSteps : [];
    const out = [];
    for (const item of raw) {
      const label = String((item && item.label) || "").trim().slice(0, 60);
      const prompt = String((item && item.prompt) || "").trim().slice(0, 2000);
      if (label && prompt) {
        out.push({ label, prompt });
      }
      if (out.length >= 3) {
        break;
      }
    }
    return out;
  }

  /** Keep the row right under the turn's last assistant answer. */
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

  /** Hide / (re)draw the buttons row of one `suggest_next_steps` payload. */
  function upsertSuggestSteps(step) {
    const turnScope =
      currentChatTurnEl && messagesEl.contains(currentChatTurnEl)
        ? currentChatTurnEl
        : messagesEl;
    const existing =
      turnScope.querySelector(suggestStepsSelector(step.stepId)) ||
      messagesEl.querySelector(suggestStepsSelector(step.stepId));
    const steps = suggestStepsFrom(step);
    if (!steps.length) {
      // The raw tool-call twin (no payload) stays hidden; only our own step
      // with an empty payload removes a row that is already on screen.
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

  /** Buttons live until the next user message (click or typed send). */
  export function clearSuggestStepsRows() {
    for (const el of messagesEl.querySelectorAll(".agent-step-suggest")) {
      el.remove();
    }
  }

  /** Button click → send the step prompt as the next user turn. */
  function onSuggestStepsClick(event) {
    const target = event && event.target;
    const btn =
      target && typeof target.closest === "function"
        ? target.closest(".suggest-step-btn")
        : null;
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

  /* ------------------------------------------------------------------
   * generate_images / render_artifact: the card shows the generated
   * thumbnail (when the payload carries one) and an «open file» button.
   * The raw runtime twin of the call is hidden — only our payload step
   * renders. (src/generateImagesTool.ts / src/renderArtifactTool.ts)
   * ------------------------------------------------------------------ */
  const GENERATED_ARTIFACT_TOOLS = ["generate_images", "render_artifact", "render_diagram"];
  const GENERATED_STEP_IDS = ["generate-images", "render-artifact", "render-diagram"];

  /** Thumbnail + «open file» button inside the tool card. */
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
    if (step.name === "render_diagram" && dataUrl) {
      // The tool payload (mermaid / graph JSON) rides in `text` — render it
      // inline on the card; the «open file» button below opens the saved copy.
      const holder = document.createElement("div");
      holder.className = "generated-diagram";
      holder.innerHTML = renderDiagramHtml(dataUrl);
      if (holder.firstChild) {
        el.appendChild(holder);
      }
    }
    if (filePath) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "generated-open-btn";
      const icon = document.createElement("span");
      icon.className = "material-symbols-outlined";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = isHtmlArtifact(filePath) ? "open_in_browser" : "open_in_new";
      btn.appendChild(icon);
      btn.appendChild(document.createTextNode(t("openGeneratedFile")));
      btn.dataset.path = filePath;
      el.appendChild(btn);
    }
  }

  /** HTML-артефакт (`render_artifact`) — самодостаточная страница для браузера. */
  function isHtmlArtifact(filePath) {
    return /\.html?$/i.test(String(filePath || "").trim());
  }

  /** Open the generated file / artifact: HTML in the system browser, the rest in the editor. */
  function onGeneratedOpenClick(event) {
    const target = event && event.target;
    const btn =
      target && typeof target.closest === "function"
        ? target.closest(".generated-open-btn")
        : null;
    if (!btn || !messagesEl.contains(btn)) {
      return;
    }
    const filePath = String(btn.dataset.path || "").trim();
    if (!filePath) {
      return;
    }
    if (isHtmlArtifact(filePath)) {
      host.postMessage({ type: "openArtifact", path: filePath });
      return;
    }
    host.postMessage({ type: "openFile", path: filePath });
  }

  /** update_todo plan card: «План · 1/4» header + step list, one collapse button. */
  function renderTodoStep(el, step) {
    const steps = Array.isArray(step.steps) ? step.steps : [];
    // The composer plan dock (syncTodoDock) reads the steps from here — the
    // card DOM may be a collapsed chip without rows.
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
    // Незакрытый план: CSS показывает «не завершён», когда ход уже
    // закончился (лента запечатана и не is-run-working).
    if (!failed && steps.length && doneCount < steps.length) {
      el.dataset.todoIncomplete = "1";
    } else {
      delete el.dataset.todoIncomplete;
    }

    const planName = String(step.agentName || "").trim();
    const planRole = String(step.agentRole || "").trim();
    const isChildPlan = Boolean(
      (step.agentId && String(step.agentId) !== "main") ||
        planName ||
        planRole
    );
    const planLabel = isChildPlan
      ? `${t("todoPlanTitle")} · ${t("subagentBadge", planName, planRole)}`
      : t("todoPlanTitle");

    const cardCollapsed = el.dataset.todoCardCollapsed === "1";
    const collapseLabel = t(cardCollapsed ? "todoPlanExpand" : "todoPlanMinimize");
    const head = document.createElement("div");
    head.className = "todo-plan-head";
    head.setAttribute("role", "button");
    head.setAttribute("aria-expanded", cardCollapsed ? "false" : "true");
    const statusIcon = failed
      ? "error"
      : steps.length && doneCount === steps.length
        ? "check"
        : "checklist";
    head.innerHTML =
      `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">${statusIcon}</span>` +
      `<span class="todo-plan-title"></span>` +
      `<span class="todo-plan-counter"></span>` +
      `<span class="todo-plan-stale"></span>` +
      `<button type="button" class="todo-plan-collapse-btn" title="${escapeHtml(collapseLabel)}" aria-label="${escapeHtml(collapseLabel)}"><span class="material-symbols-outlined todo-plan-chevron" aria-hidden="true">expand_less</span></button>`;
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
      const icon = failed
        ? "schedule"
        : status === "done"
          ? "check"
          : status === "in_progress"
            ? "progress_activity"
            : "schedule";
      const row = document.createElement("div");
      row.className = "todo-plan-item";
      row.dataset.todoStatus = status;
      row.title = t(
        status === "done"
          ? "todoPlanStepDone"
          : status === "in_progress"
            ? "todoPlanStepInProgress"
            : "todoPlanStepPending"
      );
      row.innerHTML =
        `<span class="material-symbols-outlined todo-plan-item-icon" aria-hidden="true">${icon}</span>` +
        `<span class="todo-plan-item-title"></span>`;
      const rowTitle = row.querySelector(".todo-plan-item-title");
      if (rowTitle) {
        rowTitle.textContent = String(item.title || "");
        const owner = String(item.owner || "").trim();
        if (owner && owner !== "main" && owner !== String(step.agentId || "")) {
          const ownerEl = document.createElement("span");
          ownerEl.className = "todo-plan-item-owner";
          ownerEl.textContent = ` · ${owner}`;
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

  function renderThinkingStep(el, incoming) {
    if (!el) {
      return;
    }
    const prev = String(el.dataset.raw || "").trim();
    let full =
      isThinkingPlaceholder(incoming) && prev && !isThinkingPlaceholder(prev)
        ? prev
        : incoming;
    if (
      !isThinkingPlaceholder(incoming) &&
      !isThinkingPlaceholder(prev) &&
      incoming.length < prev.length &&
      prev.startsWith(incoming)
    ) {
      full = prev;
    } else if (
      !isThinkingPlaceholder(incoming) &&
      !isThinkingPlaceholder(prev) &&
      prev.length < incoming.length &&
      incoming.startsWith(prev)
    ) {
      full = incoming;
    } else if (
      !isThinkingPlaceholder(incoming) &&
      !isThinkingPlaceholder(prev) &&
      incoming === prev
    ) {
      full = prev;
    }
    el.dataset.stepKind = "thinking";
    el.dataset.raw = full;
    el.classList.add("agent-step-thinking");
    const userOpened = el.dataset.thinkingOpen === "1";
    el.innerHTML =
      `<div class="agent-step-head">` +
      `<span class="material-symbols-outlined agent-step-icon" aria-hidden="true">psychology</span>` +
      `<span class="agent-step-label">${escapeHtml(t("thinkingLabel"))}</span>` +
      `<button type="button" class="agent-step-thinking-toggle" hidden>` +
      `<span class="agent-step-thinking-toggle-label"></span>` +
      `<span class="material-symbols-outlined agent-step-thinking-chevron" aria-hidden="true">expand_more</span>` +
      `</button>` +
      `</div>` +
      `<div class="agent-step-thinking-text"></div>`;
    const textEl = el.querySelector(".agent-step-thinking-text");
    if (textEl) {
      textEl.textContent = isThinkingPlaceholder(full) ? "" : full;
    }
    if (userOpened) {
      el.dataset.thinkingOpen = "1";
    }
    updateThinkingCollapse(el, full);
  }

  /** Thoughts stay a plain row; full text only after «Показать мысли». */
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

  /** Collapse thinking rows when the turn seals (unless the user opened one). */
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

  /**
   * Tool card with exactly this name + args preview. Used when the match key
   * is empty (args carry no path-like field — tools_activate, mcp, …) and the
   * key-based merge cannot work. Newest match first: the twin of the current
   * call is always the latest one. Sub-agent child cards are never matched —
   * their steps carry parentToolCallId and have no text twins.
   */
  function findToolStepByArgsPreview(body, name, argsPreview, twinsOnly) {
    if (!body || !name) {
      return null;
    }
    const wantName = canonicalToolName(name);
    const wantArgs = String(argsPreview || "");
    const cards = body.querySelectorAll(
      ".agent-step[data-step-kind='tool'][data-tool-name]"
    );
    for (let i = cards.length - 1; i >= 0; i -= 1) {
      const el = cards[i];
      if (
        twinsOnly &&
        !String(el.dataset.stepId || "").startsWith("tool-text-")
      ) {
        continue;
      }
      if (el.dataset.parentToolCallId) {
        continue;
      }
      if (canonicalToolName(el.dataset.toolName) !== wantName) {
        continue;
      }
      if (String(el.dataset.argsPreview || "") !== wantArgs) {
        continue;
      }
      return el;
    }
    return null;
  }

  function dropRawToolRows(group) {
    const body = group?.querySelector(".tool-group-body");
    if (!body) {
      return;
    }
    for (const el of [...body.querySelectorAll(".msg.tool:not(.agent-step)")]) {
      el.remove();
    }
  }

  export function appendToolToGroup(text, index, step) {
    if (step && step.stepId) {
      const el = upsertAgentStep(step);
      if (el && typeof index === "number") {
        el.dataset.index = String(index);
      }
      dropRawToolRows(el?.closest(".tool-group"));
      return el;
    }
    // suggest_next_steps raw text twin — hidden; the buttons row is rendered
    // from the structured payload step instead.
    if (
      parseToolName(text) === SUGGEST_STEPS_TOOL ||
      GENERATED_ARTIFACT_TOOLS.includes(parseToolName(text))
    ) {
      return null;
    }
    const toolName = parseToolName(text);
    const argsPreview = argsPreviewFromToolText(text);
    const key = toolStepMatchKey(toolName, argsPreview, formatToolLine(text));
    const group = ensureActiveToolGroup();
    const body = group.querySelector(".tool-group-body");
    const existing =
      findMatchingToolStep(body, key) ||
      findToolStepByArgsPreview(body, toolName, argsPreview, false);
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
      status: "done",
    });
    if (el && typeof index === "number") {
      el.dataset.index = String(index);
    }
    dropRawToolRows(group);
    return el;
  }

  // ── Plan dock above the composer ─────────────────────────────────────────
  // The running plan card of the active chat is mirrored into a one-line bar
  // right above the composer («План 3/7 · current step»), click → full list.
  // While the dock shows it, the inline card STAYS visible in the turn (the
  // dock is an extra summary); the card stays in the history after the turn.
  // Driven by a MutationObserver on the timeline, so every path (update_todo,
  // Stop, turn end, chat switch, history restore) keeps it in sync.
  let todoDockEl = null;
  let todoDockOpen = false;
  let todoDockedCard = null;
  let todoDockSyncQueued = false;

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
    composerEl.parentNode.insertBefore(todoDockEl, composerDockAnchor());
    todoDockEl.addEventListener("click", (event) => {
      if (!event.target.closest(".todo-dock-head")) {
        return;
      }
      todoDockOpen = !todoDockOpen;
      syncTodoDock();
    });
    return todoDockEl;
  }

  /** Running plan card of the last turn in the visible chat, if any. */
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
    const steps = Array.isArray(card.__harborTodoSteps)
      ? card.__harborTodoSteps
      : [];
    return steps.length ? { card, steps } : null;
  }


  /**
   * Keep the running plan card in step with the work: when the agent says
   * «Шаг N — …» and N is ahead of the card, mark 1…N-1 done and N in progress
   * right away instead of waiting for its next update_todo (models often
   * forget it on long Build turns). Forward only; the next real update_todo
   * replaces the card as usual.
   */
  function advanceTodoPlanFromNarration(text) {
    const n = narrationTodoStepNumber(text);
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
    if (
      target === firstOpen &&
      String(steps[target].status || "") === "in_progress"
    ) {
      return;
    }
    const next = steps.map((item, index) => {
      if (index < target) {
        return { ...item, status: "done" };
      }
      if (index === target) {
        return { ...item, status: "in_progress" };
      }
      return String(item.status || "") === "in_progress"
        ? { ...item, status: "pending" }
        : item;
    });
    renderTodoStep(card, {
      stepId: card.getAttribute("data-step-id") || "",
      kind: "todo",
      name: "update_todo",
      status: card.dataset.status || "running",
      steps: next,
    });
    // The card now matches the narration — restart the «not updated» count.
    card.__harborEditIds = new Set();
    queueTodoDockSync();
  }

  /** Edits (editor / apply_patch) since the plan card's last update_todo. */
  const TODO_STALE_EDITS = 3;

  function noteEditForTodoPlan(step) {
    const name = canonicalToolName(step.name);
    if ((name !== "editor" && name !== "apply_patch") || step.status === "error") {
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
      todoDockEl.__harborDoneCount = undefined;
    }
  }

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
      const row = document.createElement("div");
      row.className = "todo-plan-item";
      row.dataset.todoStatus = status;
      const icon =
        status === "done"
          ? "check"
          : status === "in_progress"
            ? "progress_activity"
            : "schedule";
      row.innerHTML =
        `<span class="material-symbols-outlined todo-plan-item-icon" aria-hidden="true">${icon}</span>` +
        `<span class="todo-plan-item-title"></span>`;
      row.querySelector(".todo-plan-item-title").textContent = String(
        item.title || ""
      );
      list.appendChild(row);
    }

    // Collapsed: a small pill (icon + counter, current step in the tooltip).
    // Click → the full plan opens above it.
    const currentTitle = current ? String(current.title || "") : "";
    const head = document.createElement("button");
    head.type = "button";
    head.className = "todo-dock-head";
    head.setAttribute("aria-expanded", todoDockOpen ? "true" : "false");
    head.title = currentTitle
      ? `${t("todoPlanTitle")}: ${currentTitle}`
      : t("todoPlanTitle");
    head.innerHTML =
      `<span class="material-symbols-outlined todo-dock-icon" aria-hidden="true">checklist</span>` +
      `<span class="todo-plan-counter"></span>` +
      `<span class="material-symbols-outlined todo-plan-chevron" aria-hidden="true">${todoDockOpen ? "expand_more" : "expand_less"}</span>`;
    head.querySelector(".todo-plan-counter").textContent = `${doneCount}/${steps.length}`;

    const panel = document.createElement("div");
    panel.className = "todo-dock-panel";
    panel.hidden = !todoDockOpen;
    const panelTitle = document.createElement("div");
    panelTitle.className = "todo-dock-panel-title";
    panelTitle.innerHTML =
      `<span class="todo-plan-title"></span><span class="todo-plan-counter"></span>`;
    panelTitle.querySelector(".todo-plan-title").textContent = t("todoPlanTitle");
    panelTitle.querySelector(".todo-plan-counter").textContent = `${doneCount}/${steps.length}`;
    list.hidden = false;
    panel.appendChild(panelTitle);
    panel.appendChild(list);

    // What the model is doing right now — next to the pill.
    const row = document.createElement("div");
    row.className = "todo-dock-row";
    row.appendChild(head);
    if (currentTitle) {
      const currentEl = document.createElement("span");
      currentEl.className = "todo-dock-current";
      currentEl.title = currentTitle;
      currentEl.innerHTML =
        `<span class="material-symbols-outlined todo-dock-current-icon" aria-hidden="true">progress_activity</span>` +
        `<span class="todo-dock-current-text"></span>`;
      currentEl.querySelector(".todo-dock-current-text").textContent = currentTitle;
      row.appendChild(currentEl);
    }
    // The model keeps editing but never advances update_todo — say so
    // instead of silently showing a frozen step as «in progress».
    const staleEdits = card.__harborEditIds ? card.__harborEditIds.size : 0;
    if (staleEdits >= TODO_STALE_EDITS && doneCount < steps.length) {
      const staleEl = document.createElement("span");
      staleEl.className = "todo-dock-stale";
      staleEl.title = t("todoPlanStale", staleEdits);
      staleEl.innerHTML =
        `<span class="material-symbols-outlined todo-dock-stale-icon" aria-hidden="true">update</span>` +
        `<span class="todo-dock-stale-text"></span>`;
      staleEl.querySelector(".todo-dock-stale-text").textContent = t(
        "todoPlanStale",
        staleEdits
      );
      row.appendChild(staleEl);
    }

    // The observer fires on every chat mutation (stream, run timer…): skip
    // the rebuild when nothing in the dock changed, and keep the list's
    // scroll position when it does — a rebuild used to jump it to the top.
    const signature = JSON.stringify([
      todoDockOpen,
      UI_LANG,
      staleEdits >= TODO_STALE_EDITS && doneCount < steps.length ? staleEdits : 0,
      steps.map((item) => [String(item.title || ""), String(item.status || "")]),
    ]);
    if (dock.__harborDockSig === signature && !dock.hidden) {
      return;
    }
    const prevList = dock.querySelector(".todo-dock-list");
    const prevScroll = prevList ? prevList.scrollTop : 0;
    const prevCurrent = dock.__harborDockCurrent || "";
    const wasHidden = dock.hidden;
    const prevDoneCount = dock.__harborDoneCount;
    dock.__harborDockSig = signature;
    dock.__harborDockCurrent = currentTitle;
    dock.__harborDoneCount = doneCount;
    dock.innerHTML = "";
    // Panel above the pill: the pill stays next to the composer and the
    // opened plan grows upward.
    dock.appendChild(panel);
    dock.appendChild(row);
    dock.classList.toggle("is-open", todoDockOpen);
    dock.hidden = false;
    if (!wasHidden && prevDoneCount !== doneCount) {
      pulseElement(head);
    }
    list.scrollTop = prevScroll;
    // Current step moved → bring it into the list's view (list only, the
    // chat scroll is untouched).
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
  /**
   * Load-time side effects of 09-timeline-tools.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init09TimelineTools() {


  if (typeof MutationObserver !== "undefined" && messagesEl) {
    new MutationObserver(queueTodoDockSync).observe(messagesEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-status", "data-cancelled"],
    });
  }
  if (messagesEl) {
    messagesEl.addEventListener("click", onSuggestStepsClick);
    messagesEl.addEventListener("click", onGeneratedOpenClick);
  }
  }

