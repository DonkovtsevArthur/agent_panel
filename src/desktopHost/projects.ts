/**
 * Порт desktop/src-tauri/src/projects.rs: projects.json, ключ проекта по
 * sha256 пути, файл сессии и список открытых чатов для дерева проектов.
 */
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { canonicalProjectFolder } from "../../packages/harbor-core/dist/sessionFileStore";

export interface ProjectFolder {
  path: string;
  expanded: boolean;
  color: string;
}

export interface Projects {
  active: string | null;
  folders: ProjectFolder[];
}

export interface SavedChat {
  id: string;
  name: string;
  pinned: boolean;
  ts: number;
  /** Модель чата (id) — для карточки при наведении в дереве проектов. */
  model?: string;
  /** Режим чата (agent / plan / ask / custom id). */
  mode?: string;
  /** Папка проекта: worktree-папка, если чат в отдельной ветке. */
  folder?: string;
  /** В чате ещё нет сообщений. */
  empty?: boolean;
}

const PROJECTS_FILE = "projects.json";

function isHexColor(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color);
}

export function loadProjects(data: string): Projects {
  const file = path.join(data, PROJECTS_FILE);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<Projects>;
    const folders = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter((f): f is ProjectFolder => !!f && typeof f.path === "string")
          .map((f) => ({
            path: f.path,
            expanded: f.expanded !== false,
            color: typeof f.color === "string" ? f.color : "",
          }))
      : [];
    return {
      active: typeof parsed.active === "string" ? parsed.active : null,
      folders,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { active: null, folders: [] };
    }
    throw new Error(`Не удалось прочитать список проектов: ${(error as Error).message}`);
  }
}

export function saveProjects(data: string, projects: Projects): void {
  const temp = path.join(data, `projects.${process.pid}.tmp`);
  const target = path.join(data, PROJECTS_FILE);
  try {
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(projects), { mode: 0o600 });
    fs.renameSync(temp, target);
  } catch (error) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* ignore */
    }
    throw new Error(`Не удалось сохранить список проектов: ${(error as Error).message}`);
  }
}

export function projectsContains(projects: Projects, folder: string): boolean {
  return projects.folders.some((f) => f.path === folder);
}

export function addProject(projects: Projects, folder: string, reveal: boolean): void {
  const existing = projects.folders.find((f) => f.path === folder);
  if (existing) {
    if (reveal) existing.expanded = true;
    return;
  }
  projects.folders.push({ path: folder, expanded: true, color: "" });
}

export function activateProject(projects: Projects, folder: string, reveal: boolean): void {
  addProject(projects, folder, reveal);
  projects.active = folder;
}

export function setProjectColor(projects: Projects, folder: string, color: string): void {
  if (color && !isHexColor(color)) {
    throw new Error("Недопустимый цвет папки.");
  }
  const entry = projects.folders.find((f) => f.path === folder);
  if (!entry) throw new Error("Этот проект не добавлен.");
  entry.color = color.toLowerCase();
}

export function removeProject(projects: Projects, folder: string): void {
  const index = projects.folders.findIndex((f) => f.path === folder);
  if (index === -1) throw new Error("Этот проект не добавлен.");
  projects.folders.splice(index, 1);
  if (projects.active === folder) projects.active = null;
}

export function moveProject(projects: Projects, folder: string, toIndex: number): void {
  const from = projects.folders.findIndex((f) => f.path === folder);
  if (from === -1) throw new Error("Этот проект не добавлен.");
  const [entry] = projects.folders.splice(from, 1);
  const target = Math.max(0, Math.min(Math.trunc(toIndex) || 0, projects.folders.length));
  projects.folders.splice(target, 0, entry);
}

export function projectKey(folder: string): string {
  // Тот же ключ, что у общего файла сессии (sharedSessionPath): sha256
  // канонического пути проекта — иначе VS Code/JetBrains и Desktop
  // разойдутся на симлинках/относительных путях.
  return createHash("sha256")
    .update(canonicalProjectFolder(folder), "utf8")
    .digest("hex");
}

const DOCK_STATE_FILE = "dock-state.json";

export type DockStates = Record<string, unknown>;

/** Вкладки правой панели по сессиям (проект + чат) — общие с Desktop-приложением. */
export function loadDockState(data: string): DockStates {
  const file = path.join(data, DOCK_STATE_FILE);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as DockStates;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Не удалось прочитать состояние вкладок: ${(error as Error).message}`);
  }
}

export function saveDockState(data: string, sessions: unknown): void {
  const temp = path.join(data, `dock-state.${process.pid}.tmp`);
  const target = path.join(data, DOCK_STATE_FILE);
  try {
    fs.mkdirSync(data, { recursive: true });
    const value =
      sessions && typeof sessions === "object" && !Array.isArray(sessions) ? sessions : {};
    fs.writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(temp, target);
  } catch (error) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* ignore */
    }
    throw new Error(`Не удалось сохранить состояние вкладок: ${(error as Error).message}`);
  }
}

export function sessionPath(data: string, folder: string): string {
  return path.join(data, "sessions", `${projectKey(folder)}.json`);
}

interface SavedSession {
  agents?: SavedAgent[];
  chats?: Record<string, SavedThread>;
}

interface SavedAgent {
  id: string;
  name?: string;
  chatId?: string;
  archivedAt?: number | null;
  pinnedAt?: number | null;
  createdAt?: number;
  updatedAt?: number;
}

interface SavedThread {
  archivedAt?: number | null;
  title?: string | null;
  createdAt?: number;
  updatedAt?: number;
  selectedModel?: string;
  selectedMode?: string;
  worktree?: { path?: string };
  uiMessages?: Array<{ role?: string; text?: string }>;
}

/** Открытые (неархивные) чаты проекта для дерева — как saved_chats в projects.rs. */
export function savedChats(data: string, folder: string): SavedChat[] {
  let raw: string;
  try {
    raw = fs.readFileSync(sessionPath(data, folder), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`Не удалось открыть чаты проекта: ${(error as Error).message}`);
  }
  let session: SavedSession;
  try {
    session = JSON.parse(raw) as SavedSession;
  } catch (error) {
    throw new Error(`Не удалось прочитать чаты проекта: ${(error as Error).message}`);
  }
  const agents = Array.isArray(session.agents) ? session.agents : [];
  const chats = session.chats ?? {};
  const out: Array<{ ts: number; chat: SavedChat }> = [];
  for (const agent of agents) {
    const thread = agent.chatId ? chats[agent.chatId] : undefined;
    if (!thread) continue;
    if ((agent.archivedAt ?? 0) !== 0 || (thread.archivedAt ?? 0) !== 0) continue;
    const ts =
      [thread.createdAt, agent.createdAt, thread.updatedAt, agent.updatedAt].find(
        (t) => typeof t === "number" && t !== 0,
      ) ?? 0;
    const agentName = agent.name ?? "";
    const name = agentName.includes("```")
      ? thread.title ?? agentName
      : agentName;
    const uiMessages = Array.isArray(thread.uiMessages) ? thread.uiMessages : [];
    const empty = !uiMessages.some(
      (m) =>
        (m?.role === "user" || m?.role === "assistant") &&
        String(m?.text || "").trim().length > 0,
    );
    const worktreePath =
      typeof thread.worktree?.path === "string" ? thread.worktree.path : "";
    out.push({
      ts,
      chat: {
        id: agent.id,
        name,
        pinned: (agent.pinnedAt ?? 0) !== 0,
        ts,
        model: typeof thread.selectedModel === "string" ? thread.selectedModel : "",
        mode:
          typeof thread.selectedMode === "string" && thread.selectedMode.trim()
            ? thread.selectedMode.trim()
            : "agent",
        folder: worktreePath ? path.basename(worktreePath) : path.basename(folder),
        empty,
      },
    });
  }
  out.sort((a, b) => {
    if (a.chat.pinned !== b.chat.pinned) return a.chat.pinned ? -1 : 1;
    return b.ts - a.ts;
  });
  return out.map((item) => item.chat);
}
