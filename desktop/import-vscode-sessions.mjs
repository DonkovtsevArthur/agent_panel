// One-time import of Harbor chat sessions from VS Code into Harbor Desktop.
//
// VS Code keeps the agent sessions in the extension's workspaceState
// (`<publisher>.vscode-agent-panel` -> `agentPanel.session.v2` inside
// `User/workspaceStorage/<hash>/state.vscdb`), while Harbor Desktop keeps its
// own copy in `~/Library/Application Support/com.harbor.agents.desktop/
// sessions/<sha256(folder)>.json`. The store shape is identical, so chats can
// be merged folder by folder.
//
// Usage (from the repository root):
//   node desktop/import-vscode-sessions.mjs --dry-run   # show what would move
//   node desktop/import-vscode-sessions.mjs             # import + backup
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { cp, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dryRun = process.argv.includes("--dry-run");
const codeStorage = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "Code",
  "User",
  "workspaceStorage"
);
const desktopData = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "com.harbor.agents.desktop"
);
const sessionsDir = path.join(desktopData, "sessions");

const projectKey = (folder) =>
  createHash("sha256").update(folder).digest("hex");

/** VS Code stores folders as `file://` URLs in workspace.json. */
function folderOf(workspaceFile) {
  try {
    const parsed = JSON.parse(readFileSyncSafe(workspaceFile) || "{}");
    const url = parsed.folder || parsed.workspace;
    if (typeof url !== "string" || !url.startsWith("file://")) {
      return undefined;
    }
    return decodeURIComponent(url.slice("file://".length));
  } catch {
    return undefined;
  }
}

function readFileSyncSafe(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** The extension store lives under `<publisher>.vscode-agent-panel` — a machine
 * can carry more than one install (marketplace + local), each with its own key. */
function readVscodeStores(dbFile) {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const rows = db
      .prepare("SELECT key, value FROM ItemTable WHERE key LIKE '%.vscode-agent-panel'")
      .all();
    const stores = [];
    for (const row of rows) {
      let payload = row.value;
      if (typeof payload !== "string") payload = String(payload);
      let outer;
      try {
        outer = JSON.parse(payload);
      } catch {
        continue;
      }
      const candidates = [outer?.["agentPanel.session.v2"], outer];
      for (const raw of candidates) {
        const store = typeof raw === "string" ? safeJson(raw) : raw;
        if (store && store.version === 2 && Array.isArray(store.agents)) {
          stores.push(store);
          break;
        }
      }
    }
    return stores;
  } finally {
    db.close();
  }
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function mergeStores(existing, incoming) {
  const merged = existing
    ? JSON.parse(JSON.stringify(existing))
    : {
        version: 2,
        agents: [],
        chats: {},
        activeAgentId: "",
        activeChatId: "",
        screen: "agents",
      };
  merged.agents = Array.isArray(merged.agents) ? merged.agents : [];
  merged.chats = merged.chats || {};

  const knownAgents = new Set(merged.agents.map((agent) => agent.id));
  const knownChats = new Set(Object.keys(merged.chats));
  let addedChats = 0;
  let addedAgents = 0;

  for (const [chatId, chat] of Object.entries(incoming.chats || {})) {
    if (knownChats.has(chatId)) continue;
    merged.chats[chatId] = chat;
    knownChats.add(chatId);
    addedChats += 1;
  }
  for (const agent of incoming.agents || []) {
    if (knownAgents.has(agent.id)) continue;
    merged.agents.push(agent);
    knownAgents.add(agent.id);
    addedAgents += 1;
  }
  if (!merged.activeAgentId && incoming.activeAgentId) {
    merged.activeAgentId = incoming.activeAgentId;
    merged.activeChatId = incoming.activeChatId || "";
  }
  return { merged, addedChats, addedAgents };
}

async function main() {
  if (!existsSync(codeStorage)) {
    console.log(`VS Code storage not found: ${codeStorage}`);
    return;
  }
  if (!existsSync(sessionsDir)) {
    console.log(`Harbor Desktop sessions not found: ${sessionsDir}`);
    return;
  }

  const workspaces = [];
  for (const entry of readdirSync(codeStorage)) {
    const dir = path.join(codeStorage, entry);
    const workspaceFile = path.join(dir, "workspace.json");
    const dbFile = path.join(dir, "state.vscdb");
    if (!existsSync(workspaceFile) || !existsSync(dbFile)) continue;
    const folder = folderOf(workspaceFile);
    if (!folder) continue;
    workspaces.push({ folder, dbFile });
  }

  console.log(
    `${dryRun ? "[dry-run] " : ""}Found ${workspaces.length} VS Code workspace(s)`
  );

  const backupDir = dryRun
    ? undefined
    : path.join(
        desktopData,
        `sessions-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`
      );

  const touched = [];
  for (const { folder, dbFile } of workspaces) {
    const stores = readVscodeStores(dbFile);
    if (!stores.length) continue;
    const target = path.join(sessionsDir, `${projectKey(folder)}.json`);
    const existing = existsSync(target)
      ? JSON.parse(await readFile(target, "utf8"))
      : undefined;
    let merged = existing;
    let addedChats = 0;
    let addedAgents = 0;
    let vscodeChats = 0;
    for (const store of stores) {
      const result = mergeStores(merged, store);
      merged = result.merged;
      addedChats += result.addedChats;
      addedAgents += result.addedAgents;
      vscodeChats += Object.keys(store.chats || {}).length;
    }
    if (!addedChats && !addedAgents) {
      console.log(`  = ${folder}: nothing to import`);
      continue;
    }
    console.log(
      `  + ${folder}: ${addedChats} chat(s), ${addedAgents} agent(s) ` +
        `(VS Code total ${vscodeChats}, ` +
        `Desktop total ${Object.keys(merged.chats).length})`
    );
    touched.push(target);
    if (dryRun) continue;
    if (existing) {
      await mkdir(backupDir, { recursive: true });
      await cp(target, path.join(backupDir, path.basename(target)));
    }
    const temp = `${target}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(merged));
    await rename(temp, target);
  }

  if (dryRun || !touched.length) return;

  if (existsSync(backupDir)) {
    console.log(`Backup of the previous session files: ${backupDir}`);
  }
  console.log("Restart Harbor Desktop to see the imported chats.");
}

await main();
