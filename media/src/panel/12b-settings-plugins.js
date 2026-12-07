  import { host, t } from "./01-bootstrap-i18n.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { pluginsCache } from "./20-message-router.js";
  /** Settings -> Plugins: installed plugins list with enable/disable toggles. */

  function pluginSourceLabel(source) {
    return source === "workspace"
      ? t("pluginsScopeWorkspace")
      : t("pluginsScopeGlobal");
  }

  export function renderPluginsSettings() {
    const list = document.getElementById("pluginsList");
    const empty = document.getElementById("pluginsEmpty");
    const plugins = Array.isArray(pluginsCache.plugins)
      ? pluginsCache.plugins
      : [];
    if (empty) {
      empty.hidden = plugins.length > 0;
    }
    if (!list) {
      return;
    }
    list.innerHTML = "";
    for (const plugin of plugins) {
      const card = document.createElement("article");
      card.className =
        "mcp-server-card plugin-card" +
        (plugin.enabled ? "" : " plugin-card--off");
      card.dataset.name = plugin.name;

      const contributes = [];
      const contrib = plugin.contributes || {};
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

      card.innerHTML =
        `<div class="mcp-server-icon"><span class="material-symbols-outlined" aria-hidden="true">extension</span></div>` +
        `<div class="mcp-server-main">` +
        `<div class="mcp-server-title-row">` +
        `<span class="mcp-server-name"></span>` +
        `<span class="mcp-badge"></span>` +
        `<span class="mcp-badge mcp-badge-tools"></span>` +
        `</div>` +
        `<p class="mcp-server-meta"></p>` +
        `<p class="plugin-error" hidden></p>` +
        `</div>` +
        `<div class="mcp-server-actions">` +
        `<label class="mcp-switch" title="${escapeHtml(t("pluginsSection"))}">` +
        `<input type="checkbox" class="plugin-enable-toggle" data-name="${escapeHtml(
          plugin.name
        )}" ${plugin.enabled ? "checked" : ""} />` +
        `<span class="mcp-switch-track"></span>` +
        `</label>` +
        `<button type="button" class="icon-btn plugin-open-btn" data-name="${escapeHtml(
          plugin.name
        )}" title="${escapeHtml(
          t("pluginsOpen")
        )}" aria-label="${escapeHtml(t("pluginsOpen"))}">` +
        `<span class="material-symbols-outlined" aria-hidden="true">folder_open</span>` +
        `</button>` +
        `<button type="button" class="icon-btn plugin-delete-btn" data-name="${escapeHtml(
          plugin.name
        )}" title="${escapeHtml(
          t("pluginsUninstall")
        )}" aria-label="${escapeHtml(t("pluginsUninstall"))}">` +
        `<span class="material-symbols-outlined" aria-hidden="true">delete</span>` +
        `</button>` +
        `</div>`;

      card.querySelector(".mcp-server-name").textContent =
        plugin.displayName || plugin.name;
      const badges = card.querySelectorAll(".mcp-badge");
      if (badges[0]) badges[0].textContent = pluginSourceLabel(plugin.source);
      if (badges[1]) badges[1].textContent = `v${plugin.version || "0.0.0"}`;
      card.querySelector(".mcp-server-meta").textContent =
        contributes.join(" · ");
      const errEl = card.querySelector(".plugin-error");
      const errors = Array.isArray(plugin.errors) ? plugin.errors : [];
      if (errors.length) {
        errEl.hidden = false;
        errEl.textContent = `${t("pluginsProblems")}: ${errors.join("; ")}`;
      }
      list.appendChild(card);
    }
  }

  function initPluginsSettings() {
    const installBtn = document.getElementById("pluginsInstallBtn");
    const installInput = document.getElementById("pluginsInstallInput");
    const scopeSelect = document.getElementById("pluginsScopeSelect");
    const refreshBtn = document.getElementById("pluginsRefreshBtn");
    const list = document.getElementById("pluginsList");

    const sendInstall = () => {
      const spec = installInput ? installInput.value.trim() : "";
      if (!spec) {
        return;
      }
      host.postMessage({
        type: "pluginsInstall",
        spec,
        scope:
          scopeSelect && scopeSelect.value === "workspace"
            ? "workspace"
            : "global",
      });
      if (installInput) {
        installInput.value = "";
      }
    };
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
      const openBtn = event.target.closest(".plugin-open-btn");
      if (openBtn) {
        const name = openBtn.getAttribute("data-name") || "";
        const plugin = (pluginsCache.plugins || []).find(
          (p) => p.name === name
        );
        if (plugin && plugin.rootDir) {
          host.postMessage({
            type: "pluginsOpenPath",
            path: plugin.rootDir,
          });
        }
        return;
      }
      const deleteBtn = event.target.closest(".plugin-delete-btn");
      if (deleteBtn) {
        const name = deleteBtn.getAttribute("data-name") || "";
        if (name) {
          host.postMessage({ type: "pluginsUninstall", name });
        }
      }
    });
    list.addEventListener("change", (event) => {
      const toggle = event.target.closest(".plugin-enable-toggle");
      if (toggle) {
        host.postMessage({
          type: "pluginsSetEnabled",
          name: toggle.getAttribute("data-name") || "",
          enabled: Boolean(toggle.checked),
        });
      }
    });
  }
  /**
   * Load-time side effects of 12b-settings-plugins.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init12bSettingsPlugins() {


  initPluginsSettings();  }

