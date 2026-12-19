  import { host, t } from "./01-bootstrap-i18n.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { pluginsCache } from "./20-message-router.js";
  /** Settings -> Plugins: installed plugins list with enable/disable toggles. */

  function pluginSourceLabel(source) {
    return source === "workspace"
      ? t("pluginsScopeWorkspace")
      : t("pluginsScopeGlobal");
  }

  /** One field of a plugin settings page (contributes.settings.fields). */
  function pluginSettingFieldHtml(field, savedValue) {
    const name = String(field.id || "");
    const label = String(field.label || name);
    const value =
      savedValue !== undefined
        ? savedValue
        : field.default !== undefined
          ? field.default
          : field.type === "toggle"
            ? false
            : "";
    if (field.type === "toggle") {
      return (
        `<label class="plugin-setting-row">` +
        `<input type="checkbox" class="plugin-setting-input" data-field="${escapeHtml(name)}" ${value ? "checked" : ""} /> ` +
        `<span>${escapeHtml(label)}</span></label>`
      );
    }
    if (field.type === "select") {
      const options = (field.options || [])
        .map((opt) => {
          const o = typeof opt === "string" ? { value: opt, label: opt } : opt;
          const optValue = String(o.value ?? "");
          return `<option value="${escapeHtml(optValue)}" ${optValue === String(value) ? "selected" : ""}>${escapeHtml(String(o.label ?? optValue))}</option>`;
        })
        .join("");
      return (
        `<label class="plugin-setting-row"><span>${escapeHtml(label)}</span>` +
        `<select class="plugin-setting-input" data-field="${escapeHtml(name)}">${options}</select></label>`
      );
    }
    if (field.type === "multi") {
      return (
        `<label class="plugin-setting-row plugin-setting-row-stack"><span>${escapeHtml(label)}</span>` +
        `<textarea class="plugin-setting-input" rows="4" data-field="${escapeHtml(name)}">${escapeHtml(String(value ?? ""))}</textarea></label>`
      );
    }
    if (field.type === "file") {
      // A workspace path — plain text entry (the host resolves it on use).
      return (
        `<label class="plugin-setting-row"><span>${escapeHtml(label)}</span>` +
        `<input type="text" class="plugin-setting-input plugin-setting-file" placeholder="${escapeHtml(t("pluginsSettingFilePath"))}" data-field="${escapeHtml(name)}" value="${escapeHtml(String(value ?? ""))}" /></label>`
      );
    }
    const type =
      field.type === "number" ? "number" : field.secret ? "password" : "text";
    // Secret values are masked in payloads — never echo the mask back; an
    // empty secret field on Save means "keep the stored value".
    const shown = type === "password" ? "" : String(value ?? "");
    return (
      `<label class="plugin-setting-row"><span>${escapeHtml(label)}</span>` +
      `<input type="${type}" class="plugin-setting-input" data-field="${escapeHtml(name)}" value="${escapeHtml(shown)}" /></label>`
    );
  }

  export function setPluginsInstallResult(result) {
    const status = document.getElementById("pluginsInstallStatus");
    if (!status) {
      return;
    }
    const ok = !result || result.ok !== false;
    if (ok) {
      const name = String((result && result.name) || "");
      const rootDir = String((result && result.rootDir) || "");
      status.textContent = t(
        result && result.replaced ? "pluginsUpdated" : "pluginsInstalled",
        name,
        rootDir
      );
    } else {
      const error = String((result && result.error) || "");
      status.textContent = t("pluginsInstallFailed", error);
    }
    status.dataset.state = ok ? "ok" : "error";
    status.classList.toggle("is-error", !ok);
    status.hidden = false;
  }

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
      const settingsPage =
        plugin.settings && Array.isArray(plugin.settings.fields)
          ? plugin.settings
          : null;
      const settingsFields = settingsPage ? settingsPage.fields : [];
      const settingsBtnHtml = settingsFields.length
        ? `<button type="button" class="icon-btn plugin-settings-btn" data-name="${escapeHtml(plugin.name)}" title="${escapeHtml(t("pluginsSettings"))}" aria-label="${escapeHtml(t("pluginsSettings"))}"><span class="material-symbols-outlined" aria-hidden="true">settings</span></button>`
        : "";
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
        `<div class="plugin-settings-block" hidden></div>` +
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
        settingsBtnHtml +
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
      const metaParts = [...contributes];
      if (plugin.source === "workspace" && !plugin.enabled) {
        // A repo-shipped plugin stays off until the user opts in.
        metaParts.unshift(t("pluginsWorkspaceOptIn"));
      }
      card.querySelector(".mcp-server-meta").textContent =
        metaParts.join(" · ");
      const errEl = /** @type {HTMLElement | null} */ (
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
          const saved = (settingsPage && settingsPage.values) || {};
          block.innerHTML =
            settingsFields
              .map((field) =>
                pluginSettingFieldHtml(field, saved[String(field.id || "")])
              )
              .join("") +
            `<button type="button" class="text-btn plugin-save-btn" data-name="${escapeHtml(plugin.name)}">${escapeHtml(t("pluginsSave"))}</button>`;
        }
      }
      list.appendChild(card);
    }
  }

  /** event.target → Element, so .closest() type-checks in handlers. */
  function closestFrom(target, selector) {
    return target instanceof Element ? target.closest(selector) : null;
  }

  function initPluginsSettings() {
    const installBtn = document.getElementById("pluginsInstallBtn");
    const installInput = /** @type {HTMLInputElement | null} */ (
      document.getElementById("pluginsInstallInput")
    );
    const scopeSelect = /** @type {HTMLSelectElement | null} */ (
      document.getElementById("pluginsScopeSelect")
    );
    const refreshBtn = document.getElementById("pluginsRefreshBtn");
    const list = document.getElementById("pluginsList");

    const sendInstall = () => {
      const spec = installInput ? installInput.value.trim() : "";
      if (!spec) {
        return;
      }
      clearPluginsInstallResult();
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
      const openBtn = closestFrom(event.target, ".plugin-open-btn");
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
              // unchanged secret — keep the stored value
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

