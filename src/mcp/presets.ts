/**
 * One-click MCP server presets for Settings → MCP Servers.
 * vscode-free so unit tests can import without the VS Code module.
 */

export type McpPresetId =
  | "playwright"
  | "chrome-devtools"
  | "github"
  | "jira"
  | "confluence"
  | "gitlab";

export interface McpPresetDef {
  id: McpPresetId;
  /** Display name for the server card / modal. */
  name: string;
  transport: "stdio" | "http";
  /** stdio */
  command?: string;
  args?: string[];
  /** Non-secret env hint lines (KEY=value); empty values prompt the user. */
  envHint?: Record<string, string>;
  /** http */
  url?: string;
  /** True when the user must paste a bearer token before connect. */
  needsBearerToken?: boolean;
  /** Short note shown when opening the prefilled modal. */
  noteEn: string;
  noteRu: string;
}

export const MCP_PRESETS: readonly McpPresetDef[] = [
  {
    id: "playwright",
    name: "Playwright Browser",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest", "--headless"],
    noteEn:
      "Browser via Playwright MCP (navigate, snapshot, click). Needs Node.js / npx. To drive your own Chrome/Edge with its logins, install the “Playwright Extension” and replace --headless with --extension.",
    noteRu:
      "Браузер через Playwright MCP (navigate, snapshot, click). Нужен Node.js / npx. Чтобы работать в вашем Chrome/Edge с вашими логинами, установите «Playwright Extension» и замените --headless на --extension.",
  },
  {
    id: "chrome-devtools",
    name: "Chrome DevTools",
    transport: "stdio",
    command: "npx",
    args: ["-y", "chrome-devtools-mcp@latest"],
    noteEn:
      "Chrome DevTools MCP: console, network, performance, screenshots, clicks. Needs Node.js / npx. To attach to your open Chrome (144+), enable chrome://inspect/#remote-debugging and add --autoConnect.",
    noteRu:
      "Chrome DevTools MCP: консоль, сеть, производительность, скриншоты, клики. Нужен Node.js / npx. Чтобы подключиться к открытому Chrome (144+), включите chrome://inspect/#remote-debugging и добавьте --autoConnect.",
  },
  {
    id: "github",
    name: "GitHub",
    transport: "http",
    url: "https://api.githubcopilot.com/mcp/",
    needsBearerToken: true,
    noteEn:
      "GitHub remote MCP. Paste a Personal Access Token (repo / issues / PRs scopes) into Bearer token, then Save & Connect.",
    noteRu:
      "Удалённый GitHub MCP. Вставьте Personal Access Token (scopes: repo / issues / PRs) в Bearer token, затем Save & Connect.",
  },
  {
    id: "jira",
    name: "Jira",
    transport: "stdio",
    // Built-in REST client (src/mcp/jiraNative.ts) — no Python / uv.
    command: "harbor-jira",
    args: [],
    envHint: { JIRA_URL: "" },
    noteEn:
      "Jira Server / Data Center, built-in tools (no Python / uv). Enter the Jira URL and a Personal Access Token. After a verified connection Harbor writes a Jira section to AGENTS.md and token-free MCP configs for other agent tools.",
    noteRu:
      "Jira Server / Data Center, встроенные инструменты (без Python / uv). Укажите адрес Jira и Personal Access Token. После проверки подключения Harbor запишет раздел Jira в AGENTS.md и MCP-конфиги без токена для других агентских инструментов.",
  },
  {
    id: "confluence",
    name: "Confluence",
    transport: "stdio",
    // Built-in REST client (src/mcp/confluenceNative.ts) — no Python / uv.
    command: "harbor-confluence",
    args: [],
    envHint: { CONFLUENCE_URL: "" },
    noteEn:
      "Confluence Server / Data Center, built-in tools (no Python / uv). Enter the Confluence URL and a Personal Access Token. After a verified connection Harbor writes a Confluence section to AGENTS.md and token-free MCP configs for other agent tools.",
    noteRu:
      "Confluence Server / Data Center, встроенные инструменты (без Python / uv). Укажите адрес Confluence и Personal Access Token. После проверки подключения Harbor запишет раздел Confluence в AGENTS.md и MCP-конфиги без токена для других агентских инструментов.",
  },
  {
    id: "gitlab",
    name: "GitLab",
    transport: "http",
    url: "https://gitlab.com/api/mcp",
    needsBearerToken: true,
    noteEn:
      "GitLab remote MCP (API endpoint /api/mcp). Paste a Personal Access Token (api / read_api scopes) into Bearer token, then Save & Connect. For a self-hosted instance replace the URL with https://<your-gitlab-host>/api/mcp.",
    noteRu:
      "Удалённый GitLab MCP (эндпоинт API /api/mcp). Вставьте Personal Access Token (scopes: api / read_api) в Bearer token, затем Save & Connect. Для собственного GitLab замените URL на https://<ваш-хост>/api/mcp.",
  },
];

export function getMcpPreset(id: string): McpPresetDef | undefined {
  return MCP_PRESETS.find((p) => p.id === id);
}

/** Prefill payload for the custom MCP edit modal / upsert. */
export function mcpPresetToModalPrefill(preset: McpPresetDef): {
  name: string;
  transport: "stdio" | "http";
  command: string;
  argsText: string;
  envText: string;
  url: string;
  note: string;
  needsBearerToken: boolean;
} {
  return {
    name: preset.name,
    transport: preset.transport,
    command: preset.command || "",
    argsText: Array.isArray(preset.args) ? preset.args.join(" ") : "",
    envText: preset.envHint
      ? Object.entries(preset.envHint)
          .map(([k, v]) => `${k}=${v}`)
          .join("\n")
      : "",
    url: preset.url || "",
    note: preset.noteEn,
    needsBearerToken: Boolean(preset.needsBearerToken),
  };
}
