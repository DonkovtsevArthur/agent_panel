/* ============================================================
   Harbor Agents landing — in-browser agent sandbox

   A tiny repository lives in memory, and a real agent loop runs
   against YOUR OpenAI-compatible endpoint:
   chat.completions + tool calls (list_files / read_file /
   write_file / grep) + a line diff of what changed.

   Privacy: the API key stays in this tab (never localStorage)
   and is sent only to the endpoint you typed. Nothing on this
   page has a backend.
   ============================================================ */
(function () {
  "use strict";

  var form = document.getElementById("sb-form");
  if (!form) return;

  var MAX_STEPS = 8;

  /* ---------------- UI strings (dynamic parts only) ---------------- */
  var STR = {
    ru: {
      thinking: "Модель думает…",
      tool: "Инструмент",
      answer: "Ответ модели",
      done: "Задача завершена",
      stopped: "Остановлено вами",
      limit: "Достигнут лимит шагов — останавливаюсь",
      changed: "изменён",
      created: "создан",
      unchanged: "без изменений",
      fileEmpty: "Файл пуст",
      needUrl: "Укажите baseUrl",
      needModel: "Укажите модель",
      cors: "Браузер не смог обратиться к endpoint (CORS или сеть). Попробуйте локальную модель, например Ollama, или endpoint, который разрешает запросы из браузера.",
      badJson: "Endpoint вернул ответ, который не разобрать как JSON",
      run: "Запустить агента",
    },
    en: {
      thinking: "The model is thinking…",
      tool: "Tool",
      answer: "Model answer",
      done: "Task finished",
      stopped: "Stopped by you",
      limit: "Step limit reached — stopping",
      changed: "changed",
      created: "created",
      unchanged: "unchanged",
      fileEmpty: "File is empty",
      needUrl: "baseUrl is required",
      needModel: "Model is required",
      cors: "The browser could not reach the endpoint (CORS or network). Try a local model such as Ollama, or an endpoint that allows browser requests.",
      badJson: "The endpoint returned a response that is not valid JSON",
      run: "Run the agent",
    },
  };

  function t(key) {
    var lang = document.documentElement.getAttribute("data-lang") || "ru";
    return (STR[lang] && STR[lang][key]) || STR.ru[key] || key;
  }

  /* ---------------- sandbox repository ---------------- */
  var SEED = {
    "server.js": [
      'import express from "express";',
      "",
      "const app = express();",
      "const port = 3000;",
      "",
      "const items = [",
      '  { id: 1, title: "Якорь", done: true },',
      '  { id: 2, title: "Швартовка", done: false },',
      '  { id: 3, title: "Маяк", done: true },',
      '  { id: 4, title: "Судно", done: false },',
      '  { id: 5, title: "Причал", done: true },',
      '  { id: 6, title: "Шторм", done: false },',
      "];",
      "",
      'app.get("/api/items", (req, res) => {',
      "  res.json(items);",
      "});",
      "",
      'app.get("/api/items/:id", (req, res) => {',
      "  const item = items.find((i) => i.id === Number(req.params.id));",
      "  if (!item) {",
      '    return res.status(404).json({ error: "item not found" });',
      "  }",
      "  res.json(item);",
      "});",
      "",
      "app.listen(port, () => {",
      "  console.log(`API listening on :${port}`);",
      "});",
      "",
    ].join("\n"),

    "package.json": [
      "{",
      '  "name": "harbor-demo-api",',
      '  "version": "1.0.0",',
      '  "type": "module",',
      '  "scripts": {',
      '    "start": "node server.js"',
      "  },",
      '  "dependencies": {',
      '    "express": "^4.19.0"',
      "  }",
      "}",
      "",
    ].join("\n"),

    "README.md": [
      "# harbor-demo-api",
      "",
      "Мини-API для демонстрации Harbor Agents.",
      "",
      "- `GET /api/items` — список задач",
      "- `GET /api/items/:id` — одна задача",
      "",
      "Запуск: `npm install && npm start`.",
      "",
    ].join("\n"),
  };

  function clone(obj) {
    var out = {};
    Object.keys(obj).forEach(function (k) {
      out[k] = obj[k];
    });
    return out;
  }

  var files = clone(SEED);

  /* ---------------- agent tools ---------------- */
  var SYSTEM = [
    "Ты работаешь в песочнице браузера: маленький репозиторий из трёх файлов (server.js, package.json, README.md).",
    "Инструменты: list_files, read_file, write_file, grep.",
    "Правила: сначала осмотри код, потом внеси минимальные правки.",
    "write_file записывает файл целиком — всегда передавай полное содержимое файла.",
    "Не добавляй новые зависимости. Отвечай коротко, без таблиц.",
    "Когда закончишь, одним-двумя предложениями опиши, что изменил.",
  ].join("\n");

  var TOOLS = [
    {
      type: "function",
      function: {
        name: "list_files",
        description: "Список файлов в песочнице",
        parameters: { type: "object", properties: {}, required: [] },
      },
    },
    {
      type: "function",
      function: {
        name: "read_file",
        description: "Прочитать файл целиком",
        parameters: {
          type: "object",
          properties: { path: { type: "string", description: "Имя файла" } },
          required: ["path"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "write_file",
        description: "Записать файл целиком (создать или заменить)",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "Имя файла" },
            content: { type: "string", description: "Полное содержимое файла" },
          },
          required: ["path", "content"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "grep",
        description: "Поиск подстроки по всем файлам",
        parameters: {
          type: "object",
          properties: { pattern: { type: "string", description: "Что искать" } },
          required: ["pattern"],
        },
      },
    },
  ];

  function runTool(name, args) {
    if (name === "list_files") {
      return Object.keys(files)
        .map(function (f) {
          return f + "  (" + files[f].split("\n").length + " lines)";
        })
        .join("\n");
    }
    if (name === "read_file") {
      var content = files[args.path];
      return content === undefined ? "no such file: " + args.path : content;
    }
    if (name === "write_file") {
      if (typeof args.path !== "string" || typeof args.content !== "string") {
        return "error: path and content are required";
      }
      files[args.path] = args.content;
      return "written: " + args.path + " (" + args.content.split("\n").length + " lines)";
    }
    if (name === "grep") {
      var needle = String(args.pattern || "");
      var hits = [];
      Object.keys(files).forEach(function (f) {
        files[f].split("\n").forEach(function (line, i) {
          if (line.toLowerCase().indexOf(needle.toLowerCase()) !== -1) {
            hits.push(f + ":" + (i + 1) + ": " + line.trim());
          }
        });
      });
      return hits.length ? hits.slice(0, 30).join("\n") : "no matches";
    }
    return "unknown tool: " + name;
  }

  /* ---------------- diff ---------------- */
  function diffLines(oldText, newText) {
    var a = oldText.split("\n");
    var b = newText.split("\n");
    var n = a.length;
    var m = b.length;
    var dp = [];
    var i;
    for (i = 0; i <= n; i++) dp.push(new Array(m + 1).fill(0));
    for (i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var out = [];
    i = 0;
    var k = 0;
    while (i < n && k < m) {
      if (a[i] === b[k]) {
        out.push({ t: " ", s: a[i] });
        i++;
        k++;
      } else if (dp[i + 1][k] >= dp[i][k + 1]) {
        out.push({ t: "-", s: a[i] });
        i++;
      } else {
        out.push({ t: "+", s: b[k] });
        k++;
      }
    }
    while (i < n) out.push({ t: "-", s: a[i++] });
    while (k < m) out.push({ t: "+", s: b[k++] });
    return out;
  }

  /* ---------------- DOM helpers ---------------- */
  function el(id) {
    return document.getElementById(id);
  }

  function node(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  var logEl = el("sb-log");
  var diffEl = el("sb-diff");
  var filesEl = el("sb-files");
  var runBtn = el("sb-run");
  var stopBtn = el("sb-stop");
  var activeFile = "server.js";

  function scrollLog() {
    logEl.scrollTop = logEl.scrollHeight;
  }

  function renderFiles() {
    filesEl.textContent = "";
    Object.keys(files).forEach(function (name) {
      var li = node("li");
      if (name === activeFile) li.className = "is-active";
      li.appendChild(node("span", null, name));
      if (files[name] !== SEED[name]) li.appendChild(node("span", "badge", "M"));
      li.addEventListener("click", function () {
        activeFile = name;
        renderFiles();
        showFile(name);
      });
      filesEl.appendChild(li);
    });
  }

  function showFile(name) {
    diffEl.textContent = "";
    var before = SEED[name];
    var after = files[name];

    if (before === undefined) {
      before = "";
    }
    if (before === after) {
      diffEl.appendChild(node("p", "diff__file", name + " — " + t("unchanged")));
      after.split("\n").slice(0, 40).forEach(function (line) {
        diffEl.appendChild(node("div", "diff__line", line));
      });
      return;
    }

    diffEl.appendChild(
      node("p", "diff__file", name + " — " + (before ? t("changed") : t("created")))
    );
    diffLines(before, after).forEach(function (part) {
      if (part.t === " ") return;
      var line = node("div", "diff__line diff__line--" + (part.t === "+" ? "add" : "del"), part.t + part.s);
      diffEl.appendChild(line);
    });
  }

  function addStep(opts) {
    var step = node("div", "log__step" + (opts.cls ? " " + opts.cls : ""));
    var head = node("div", "log__head");
    if (opts.tool) head.appendChild(node("span", "log__tool", opts.tool));
    head.appendChild(node("span", "log__text", opts.title));
    step.appendChild(head);
    if (opts.body !== undefined) {
      step.appendChild(node("pre", "log__body", opts.body));
    }
    if (opts.final) {
      step.appendChild(node("p", "log__final", opts.final));
    }
    logEl.appendChild(step);
    scrollLog();
    return step;
  }

  /* ---------------- API ---------------- */
  function chat(messages, signal, cfg) {
    var url = cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions";
    var headers = { "Content-Type": "application/json" };
    if (cfg.apiKey) headers.Authorization = "Bearer " + cfg.apiKey;

    return fetch(url, {
      method: "POST",
      headers: headers,
      signal: signal,
      body: JSON.stringify({
        model: cfg.model,
        messages: messages,
        tools: TOOLS,
        tool_choice: "auto",
        max_tokens: 1200,
      }),
    }).then(function (res) {
      return res.text().then(function (text) {
        if (!res.ok) throw new Error("HTTP " + res.status + ": " + text.slice(0, 300));
        try {
          return JSON.parse(text);
        } catch (e) {
          throw new Error(t("badJson"));
        }
      });
    });
  }

  /* ---------------- run loop ---------------- */
  var controller = null;
  var running = false;

  function setRunning(value) {
    running = value;
    runBtn.disabled = value;
    stopBtn.disabled = !value;
  }

  function finish(message, cls) {
    setRunning(false);
    controller = null;
    addStep({ title: message, cls: cls });
    renderFiles();
    showFile(activeFile);
  }

  function run() {
    if (running) return;

    var baseUrl = el("sb-baseurl").value.trim();
    var apiKey = el("sb-apikey").value.trim();
    var model = el("sb-model").value.trim();
    var task = el("sb-task").value.trim();

    if (!baseUrl) {
      addStep({ title: t("needUrl"), cls: "is-error" });
      return;
    }
    if (!model) {
      addStep({ title: t("needModel"), cls: "is-error" });
      return;
    }
    if (!task) return;

    logEl.textContent = "";
    setRunning(true);
    controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    var cfg = { baseUrl: baseUrl, apiKey: apiKey, model: model };
    var messages = [
      { role: "system", content: SYSTEM },
      { role: "user", content: task },
    ];

    var stepIndex = 0;

    function loop() {
      if (!running) return;
      if (stepIndex >= MAX_STEPS) {
        finish(t("limit"));
        return;
      }
      stepIndex += 1;

      var pending = addStep({ title: t("thinking"), cls: "is-running" });

      chat(messages, controller ? controller.signal : undefined, cfg)
        .then(function (data) {
          if (!running) return;
          pending.remove();

          var msg = data && data.choices && data.choices[0] && data.choices[0].message;
          if (!msg) throw new Error(t("badJson"));

          messages.push(msg);

          if (msg.content) {
            addStep({ title: t("answer"), final: msg.content });
          }

          var calls = msg.tool_calls || [];
          if (!calls.length) {
            finish(t("done"));
            return;
          }

          calls.forEach(function (call) {
            var fn = call.function || {};
            var args = {};
            try {
              args = JSON.parse(fn.arguments || "{}");
            } catch (e) {
              /* keep empty args */
            }
            var result = runTool(fn.name, args);
            addStep({
              tool: fn.name,
              title: (args.path || args.pattern || "").toString().slice(0, 60),
              body: String(result).slice(0, 1500),
            });
            messages.push({ role: "tool", tool_call_id: call.id, content: String(result).slice(0, 4000) });
            renderFiles();
          });

          var lastChanged = calls
            .filter(function (c) {
              return c.function && c.function.name === "write_file";
            })
            .pop();
          if (lastChanged) {
            try {
              activeFile = JSON.parse(lastChanged.function.arguments || "{}").path || activeFile;
            } catch (e) {
              /* keep previous selection */
            }
          }
          renderFiles();
          showFile(activeFile);
          scrollLog();
          loop();
        })
        .catch(function (err) {
          if (!running) return;
          pending.remove();
          var message = err && err.name === "AbortError" ? t("stopped") : t("cors");
          if (err && err.message && err.name !== "AbortError") {
            message = String(err.message).slice(0, 300);
            if (/Failed to fetch|NetworkError|Load failed/i.test(message)) message = t("cors");
          }
          setRunning(false);
          controller = null;
          addStep({ title: message, cls: "is-error" });
        });
    }

    loop();
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    run();
  });

  stopBtn.addEventListener("click", function () {
    if (!running) return;
    running = false;
    if (controller) controller.abort();
    controller = null;
    setRunning(false);
    addStep({ title: t("stopped") });
  });

  el("sb-reset").addEventListener("click", function () {
    if (running) return;
    files = clone(SEED);
    activeFile = "server.js";
    renderFiles();
    showFile(activeFile);
    logEl.textContent = "";
    logEl.appendChild(node("p", "log__empty", t("unchanged")));
  });

  renderFiles();
  showFile(activeFile);
})();
