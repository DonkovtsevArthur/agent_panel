/* ============================================================
   Harbor Agents landing — settings.json builder
   Assembles a real config from the real setting schema
   (agentPanel.providers / models / defaultModel / subagents /
   tools.onDemand). The key never leaves the page.
   ============================================================ */
(function () {
  "use strict";

  var jsonEl = document.getElementById("cfg-json");
  if (!jsonEl) return;

  var PROVIDERS = {
    openai: { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    azure: {
      id: "azure",
      name: "Azure OpenAI",
      baseUrl: "https://<resource>.openai.azure.com/openai/deployments/<deployment>",
      model: "gpt-4o-mini",
    },
    local: { id: "local", name: "Local model", baseUrl: "http://localhost:11434/v1", model: "qwen3-coder" },
    custom: { id: "custom", name: "My gateway", baseUrl: "https://llm.example.com/v1", model: "gpt-4o-mini" },
  };

  var MODES = {
    agent: { label: "Agent", tools: "read · grep · ls · edit · write · bash" },
    plan: { label: "Plan", tools: "read · grep · ls" },
    ask: { label: "Ask", tools: "read · grep · ls" },
  };

  var state = {
    provider: "openai",
    baseUrl: PROVIDERS.openai.baseUrl,
    apiKey: "",
    models: PROVIDERS.openai.model,
    mode: "agent",
    subagents: true,
    ondemand: false,
  };

  function el(id) {
    return document.getElementById(id);
  }

  function chips(rootId, onPick) {
    var root = el(rootId);
    if (!root) return;
    root.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".chip") : null;
      if (!btn || !root.contains(btn)) return;
      Array.prototype.forEach.call(root.querySelectorAll(".chip"), function (c) {
        c.classList.toggle("is-active", c === btn);
      });
      onPick(btn.getAttribute("data-value"));
    });
  }

  /* ---- JSON with lightweight syntax colouring ---- */
  function highlight(text) {
    var frag = document.createDocumentFragment();
    var re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?)|(true|false|null)/g;
    var last = 0;
    var m;
    while ((m = re.exec(text))) {
      if (m.index > last) {
        frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      }
      var span = document.createElement("span");
      if (m[1] !== undefined) {
        span.className = m[2] ? "tok-k" : "tok-s";
        span.textContent = m[1] + (m[2] || "");
      } else if (m[3] !== undefined) {
        span.className = "tok-n";
        span.textContent = m[3];
      } else {
        span.className = "tok-n";
        span.textContent = m[4];
      }
      frag.appendChild(span);
      last = re.lastIndex;
    }
    frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }

  function buildConfig() {
    var provider = PROVIDERS[state.provider] || PROVIDERS.custom;
    var models = state.models
      .split(",")
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);

    if (!models.length) models = [provider.model];

    var config = {
      "agentPanel.providers": [
        {
          id: provider.id,
          name: provider.name,
          baseUrl: state.baseUrl.trim() || provider.baseUrl,
          apiKey: state.apiKey.trim() || "sk-...",
          protocol: "openai-compatible",
        },
      ],
      "agentPanel.models": models.map(function (id) {
        return { id: id, providerId: provider.id };
      }),
      "agentPanel.defaultModel": models[0],
      "agentPanel.subagents.enabled": !!state.subagents,
      "agentPanel.tools.onDemand": !!state.ondemand,
    };

    return { config: config, models: models, provider: provider };
  }

  function render() {
    var built = buildConfig();
    var text = JSON.stringify(built.config, null, 2);
    jsonEl.textContent = "";
    jsonEl.appendChild(highlight(text));

    el("pv-provider").textContent = built.provider.id;
    el("pv-baseurl").textContent = built.config["agentPanel.providers"][0].baseUrl;
    el("pv-model").textContent = built.models[0];
    el("pv-mode").textContent = MODES[state.mode].label;
    el("pv-tools").textContent = MODES[state.mode].tools;
  }

  /* ---- wiring ---- */
  chips("cfg-provider", function (value) {
    state.provider = value;
    var preset = PROVIDERS[value];
    if (preset) {
      state.baseUrl = preset.baseUrl;
      state.models = preset.model;
      el("cfg-baseurl").value = preset.baseUrl;
      el("cfg-models").value = preset.model;
    }
    render();
  });

  chips("cfg-mode", function (value) {
    state.mode = value;
    render();
  });

  [
    ["cfg-baseurl", "baseUrl"],
    ["cfg-apikey", "apiKey"],
    ["cfg-models", "models"],
  ].forEach(function (pair) {
    var input = el(pair[0]);
    if (!input) return;
    input.addEventListener("input", function () {
      state[pair[1]] = input.value;
      render();
    });
  });

  [
    ["cfg-subagents", "subagents"],
    ["cfg-ondemand", "ondemand"],
  ].forEach(function (pair) {
    var input = el(pair[0]);
    if (!input) return;
    input.addEventListener("change", function () {
      state[pair[1]] = input.checked;
      render();
    });
  });

  var copyBtn = el("cfg-copy");
  if (copyBtn) {
    copyBtn.addEventListener("click", function () {
      var text = JSON.stringify(buildConfig().config, null, 2);
      var done = function () {
        var label = copyBtn.querySelector("span:last-child");
        if (!label) return;
        var original = label.textContent;
        label.textContent = label.getAttribute("data-copied") || "OK";
        setTimeout(function () {
          label.textContent = original;
        }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand("copy");
        } catch (e) {
          /* ignore */
        }
        document.body.removeChild(ta);
        done();
      }
    });
  }

  // initial field values match the default preset
  el("cfg-baseurl").value = state.baseUrl;
  el("cfg-models").value = state.models;
  render();
})();
