  import { panelState } from "./lib/panel-state.js";
  import { host, t } from "./01-bootstrap-i18n.js";
  import { mcpConfiguredCount, mcpCustomArgs, mcpCustomArgsLabel, mcpCustomCommand, mcpCustomCommandLabel, mcpCustomCwd, mcpCustomCwdLabel, mcpCustomEditCancelBtn, mcpCustomEditId, mcpCustomEditModal, mcpCustomEditSaveBtn, mcpCustomEditTitle, mcpCustomEnv, mcpCustomEnvLabel, mcpCustomHttpFields, mcpCustomJiraAdvancedBtn, mcpCustomJiraFields, mcpCustomJiraToken, mcpCustomJiraTokenLabel, mcpCustomJiraUrl, mcpCustomJiraUrlLabel, mcpCustomName, mcpCustomNameLabel, mcpCustomStdioFields, mcpCustomToken, mcpCustomTokenLabel, mcpCustomTransport, mcpCustomTransportLabel, mcpCustomTransportRow, mcpCustomUrl, mcpCustomUrlLabel, mcpEditModal, mcpEditTitle, mcpEmpty, mcpPresetsNote, mcpServersList, skillsFoldersList } from "./02-dom-refs.js";
  import { renderFigmaStatus } from "./11-settings-providers-models.js";
  import { escapeHtml } from "./lib/markdown-prep.js";
  import { showCopyToast } from "./17-message-render.js";

  export function getMcpServers() {
    if (Array.isArray(panelState.mcpServersCache) && panelState.mcpServersCache.length) {
      return panelState.mcpServersCache.map((s) => ({
        id: s.id,
        name: s.name || s.id,
        enabled: s.enabled !== false,
        state: s.state || "disconnected",
        mode: s.transport || "",
        tools: Number(s.toolCount) || 0,
        transport: s.detail || String(s.transport || ""),
        error: s.state === "error" ? s.message || "" : "",
        builtin: Boolean(s.builtin),
        hasCredentials: Boolean(s.hasCredentials),
      }));
    }
    const tools = Number(panelState.figmaStatus.toolCount) || 0;
    const state = panelState.figmaStatus.state || "disconnected";
    const mode = panelState.figmaStatus.mode || "remote";
    const transport =
      mode === "pat"
        ? "stdio · figma-developer-mcp"
        : "http · https://mcp.figma.com/mcp";
    return [
      {
        id: "figma",
        name: t("figma"),
        enabled: panelState.figmaStatus.enabled !== false,
        state,
        mode,
        tools,
        transport,
        error: state === "error" ? panelState.figmaStatus.message || "" : "",
        builtin: true,
        hasCredentials: Boolean(panelState.figmaStatus.hasPat),
      },
    ];
  }

  export function renderMcpServersList() {
    if (!mcpServersList) {
      return;
    }
    const q = String(panelState.mcpSearchQuery || "")
      .trim()
      .toLowerCase();
    const servers = getMcpServers().filter((s) => {
      if (!q) {
        return true;
      }
      return (
        s.name.toLowerCase().includes(q) ||
        s.transport.toLowerCase().includes(q) ||
        String(s.error || "")
          .toLowerCase()
          .includes(q)
      );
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

      const statusClass =
        server.state === "connected"
          ? "is-connected"
          : server.state === "error"
            ? "is-error"
            : server.state === "connecting"
              ? "is-connecting"
              : "";

      const switchOn =
        server.state === "connected" || server.state === "connecting";

      card.innerHTML =
        `<div class="mcp-server-icon"><span class="material-symbols-outlined" aria-hidden="true">electrical_services</span></div>` +
        `<div class="mcp-server-main">` +
        `<div class="mcp-server-title-row">` +
        `<span class="mcp-status-dot ${statusClass}" aria-hidden="true"></span>` +
        `<span class="mcp-server-name"></span>` +
        `<span class="mcp-badge"></span>` +
        `<span class="mcp-badge mcp-badge-tools"></span>` +
        `</div>` +
        `<p class="mcp-server-meta"></p>` +
        `<p class="mcp-server-error" hidden></p>` +
        `</div>` +
        `<div class="mcp-server-actions">` +
        `<label class="mcp-switch" title="${escapeHtml(t("mcpEnable"))}">` +
        `<input type="checkbox" class="mcp-enable-toggle" data-id="${escapeHtml(
          server.id
        )}" ${switchOn ? "checked" : ""} />` +
        `<span class="mcp-switch-track"></span>` +
        `</label>` +
        `<button type="button" class="icon-btn mcp-edit-btn" data-id="${escapeHtml(
          server.id
        )}" title="${escapeHtml(t("settings"))}" aria-label="${escapeHtml(
          t("settings")
        )}">` +
        `<span class="material-symbols-outlined" aria-hidden="true">settings</span>` +
        `</button>` +
        `<button type="button" class="icon-btn mcp-delete-btn" data-id="${escapeHtml(
          server.id
        )}" title="${escapeHtml(t("delete"))}" aria-label="${escapeHtml(
          t("delete")
        )}">` +
        `<span class="material-symbols-outlined" aria-hidden="true">delete</span>` +
        `</button>` +
        `</div>`;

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

  function skillSourceLabel(source) {
    if (source === "workspace") return t("skillsSourceWorkspace");
    if (source === "global") return t("skillsSourceGlobal");
    return t("skillsSourceExtra");
  }

  export function renderSkillsSettings() {
    const directories = Array.isArray(panelState.skillsCache.directories)
      ? panelState.skillsCache.directories
      : [];
    if (skillsFoldersList) {
      skillsFoldersList.innerHTML = "";
      for (const dir of directories) {
        const source = dir.source || (dir.removable ? "extra" : "workspace");
        const enabled = dir.enabled !== false;
        const displayPath = dir.displayPath || dir.path || "";
        const absPath = dir.path || "";
        const row = document.createElement("div");
        row.className =
          "skills-folder-row" + (enabled ? "" : " skills-folder-row--off");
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

  export function openMcpEditModal(serverId) {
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
    renderFigmaStatus(panelState.figmaStatus);
    mcpEditModal.hidden = false;
  }

  export function closeMcpEditModal() {
    if (mcpEditModal) {
      mcpEditModal.hidden = true;
    }
  }

  /** "jira" | "confluence" | "" — Atlassian server edited in the MCP form. */
  function mcpCustomAtlassianKind() {
    const isHttp = mcpCustomTransport && mcpCustomTransport.value === "http";
    if (isHttp) {
      return "";
    }
    const cmd = `${mcpCustomCommand ? mcpCustomCommand.value : ""} ${
      mcpCustomArgs ? mcpCustomArgs.value : ""
    }`;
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

  function isMcpCustomJiraForm() {
    return Boolean(mcpCustomAtlassianKind());
  }

  /** i18n key for the current Atlassian product ("mcpJira…" / "mcpConfluence…"). */
  function atlassianKey(suffix) {
    return mcpCustomAtlassianKind() === "confluence"
      ? `mcpConfluence${suffix}`
      : `mcpJira${suffix}`;
  }

  function atlassianUrlEnv() {
    return mcpCustomAtlassianKind() === "confluence" ? "CONFLUENCE_URL" : "JIRA_URL";
  }

  function jiraUrlFromEnvText(envText) {
    const key = atlassianUrlEnv();
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, "m").exec(String(envText || ""));
    return m ? m[1].trim() : "";
  }

  function mergeJiraUrlIntoEnvText(envText, url) {
    const key = atlassianUrlEnv();
    const rest = String(envText || "")
      .split(/\r?\n/)
      .filter((line) => !new RegExp(`^\\s*${key}\\s*=`).test(line));
    return [`${key}=${url}`, ...rest].join("\n").replace(/\n+$/, "");
  }

  export function syncMcpCustomTransportFields() {
    const isHttp = mcpCustomTransport && mcpCustomTransport.value === "http";
    const isJira = isMcpCustomJiraForm();
    const hideAdvanced = isJira && !panelState.mcpJiraAdvancedOpen;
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
      mcpCustomJiraAdvancedBtn.textContent = panelState.mcpJiraAdvancedOpen
        ? t("mcpJiraAdvancedHide")
        : t("mcpJiraAdvancedShow");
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

  export function openMcpCustomEditModal(serverId, presetPrefill) {
    if (!mcpCustomEditModal) {
      return;
    }
    const existing = (panelState.mcpServersCache || []).find((s) => s.id === serverId);
    if (mcpCustomEditTitle) {
      mcpCustomEditTitle.textContent = existing
        ? t("mcpCustomTitleEdit")
        : t("mcpCustomTitleNew");
    }
    if (mcpCustomEditId) {
      mcpCustomEditId.value = existing ? existing.id : "";
    }
    if (mcpCustomName) {
      mcpCustomName.value = existing
        ? existing.name || ""
        : presetPrefill?.name || "";
    }
    if (mcpCustomTransport) {
      mcpCustomTransport.value =
        existing && existing.transport === "http"
          ? "http"
          : presetPrefill?.transport === "http"
            ? "http"
            : "stdio";
    }
    if (mcpCustomCommand) {
      mcpCustomCommand.value =
        existing?.command || presetPrefill?.command || "";
    }
    if (mcpCustomArgs) {
      mcpCustomArgs.value = Array.isArray(existing?.args)
        ? existing.args.join(" ")
        : presetPrefill?.argsText || "";
    }
    if (mcpCustomEnv) {
      const env = existing?.env || {};
      mcpCustomEnv.value = existing
        ? Object.entries(env)
            .map(([k, v]) => `${k}=${v}`)
            .join("\n")
        : presetPrefill?.envText || "";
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
    panelState.mcpJiraAdvancedOpen = false;
    if (mcpCustomJiraUrl) {
      mcpCustomJiraUrl.value = jiraUrlFromEnvText(
        mcpCustomEnv ? mcpCustomEnv.value : ""
      );
    }
    if (mcpCustomJiraUrlLabel) {
      mcpCustomJiraUrlLabel.textContent = t(atlassianKey("UrlLabel"));
    }
    if (mcpCustomJiraUrl) {
      mcpCustomJiraUrl.placeholder =
        mcpCustomAtlassianKind() === "confluence"
          ? "https://confluence.company.ru"
          : "https://jira.company.ru";
    }
    if (mcpCustomJiraToken) {
      mcpCustomJiraToken.value = "";
      mcpCustomJiraToken.placeholder = existing?.hasSecretToken
        ? t("mcpJiraTokenSaved")
        : t(atlassianKey("TokenEmpty"));
    }
    if (mcpCustomJiraTokenLabel) {
      mcpCustomJiraTokenLabel.textContent = t(atlassianKey("TokenLabel"));
    }
    if (existing) {
      if (mcpCustomTransport) {
        mcpCustomTransport.value =
          existing.transport === "http" ? "http" : "stdio";
      }
    } else if (mcpCustomTransport && !presetPrefill) {
      mcpCustomTransport.value = "stdio";
    }
    // Prefill from detail string when config fields are missing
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

  const MCP_PRESET_DEFS = {
    playwright: {
      name: "Playwright Browser",
      transport: "stdio",
      command: "npx",
      argsText: "-y @playwright/mcp@latest --headless",
      envText: "",
      url: "",
      needsBearerToken: false,
      noteKey: "mcpPresetPlaywrightNote",
      matchIds: ["playwright", "playwright-browser"],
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
      matchIds: ["chrome-devtools", "chrome-devtools-mcp"],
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
      matchIds: ["github"],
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
      matchIds: ["confluence"],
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
      matchIds: ["jira", "mcp-atlassian", "atlassian"],
    },
  };

  export function openMcpPreset(presetId) {
    const def = MCP_PRESET_DEFS[presetId];
    if (!def) {
      return;
    }
    const existing = (panelState.mcpServersCache || []).find((s) => {
      const id = String(s.id || "").toLowerCase();
      const name = String(s.name || "").toLowerCase();
      return (
        def.matchIds.includes(id) ||
        name === def.name.toLowerCase() ||
        name === String(presetId).toLowerCase()
      );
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
      note: t(def.noteKey),
    });
  }

  export function closeMcpCustomEditModal() {
    if (mcpCustomEditModal) {
      mcpCustomEditModal.hidden = true;
    }
    if (mcpPresetsNote) {
      mcpPresetsNote.hidden = true;
      mcpPresetsNote.textContent = "";
    }
  }

  export function saveMcpCustomServer() {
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
      const existing = (panelState.mcpServersCache || []).find((s) => s.id === editingId);
      const token = mcpCustomJiraToken ? mcpCustomJiraToken.value.trim() : "";
      if (!token && !existing?.hasSecretToken) {
        showCopyToast(t(atlassianKey("TokenRequired")));
        return;
      }
      if (mcpCustomEnv) {
        mcpCustomEnv.value = mergeJiraUrlIntoEnvText(mcpCustomEnv.value, jiraUrl);
      }
    }
    const transport =
      mcpCustomTransport && mcpCustomTransport.value === "http"
        ? "http"
        : "stdio";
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
        connect: true,
      },
    });
    closeMcpCustomEditModal();
  }
  /**
   * Load-time side effects of 12-settings-mcp-skills.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init12SettingsMcpSkills() {


  /** Jira / Confluence form: only URL + token; command/env stay under "Advanced". */
  panelState.mcpJiraAdvancedOpen = false;  }


