/**
 * Порт git/файловых команд desktop/src-tauri/src/main.rs: изменения проекта,
 * diff против HEAD, чтение/запись файлов, список файлов, правки из чата.
 */
import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";

const MAX_DIFF_FILE_BYTES = 1_500_000;
const MAX_TEXT_FILE_BYTES = 1_500_000;
const MAX_PROJECT_FILES = 20_000;
const PROJECT_SKIP_DIRS = new Set([
  "node_modules",
  "target",
  "dist",
  "build",
  "out",
  "coverage",
  "__pycache__",
  "venv",
  ".venv",
  ".harbor",
  ".next",
  ".nuxt",
  ".cache",
]);

export interface ProjectChangeFile {
  path: string;
  status: string;
  added: number;
  removed: number;
}

export interface FileDiff {
  old: string;
  new: string;
  oldExists: boolean;
  newExists: boolean;
  binary: boolean;
}

export interface ProjectFileText {
  text: string;
  binary: boolean;
  truncated: boolean;
  size: number;
}

function runGit(folder: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", folder, ...args],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout as unknown as Buffer);
          return;
        }
        const message = String(stderr ?? "").toString().trim();
        reject(new Error(message || "Команда git завершилась с ошибкой."));
      },
    );
  });
}

function parseNumstat(stdout: Buffer, stats: Map<string, [number, number]>): void {
  for (const entry of stdout.toString("utf8").split("\0")) {
    if (!entry) continue;
    const parts = entry.split("\t");
    if (parts.length < 3) continue;
    const added = Number.parseInt(parts[0], 10) || 0;
    const removed = Number.parseInt(parts[1], 10) || 0;
    const file = parts.slice(2).join("\t");
    if (!file) continue;
    stats.set(file, [added, removed]);
  }
}

async function collectNumstat(folder: string): Promise<Map<string, [number, number]>> {
  const stats = new Map<string, [number, number]>();
  try {
    parseNumstat(await runGit(folder, ["diff", "--numstat", "-z", "HEAD"]), stats);
    return stats;
  } catch {
    // Нет HEAD (пустой репозиторий) — собираем индекс и рабочую копию отдельно.
  }
  try {
    parseNumstat(await runGit(folder, ["diff", "--cached", "--numstat", "-z"]), stats);
  } catch {
    /* ignore */
  }
  try {
    const work = new Map<string, [number, number]>();
    parseNumstat(await runGit(folder, ["diff", "--numstat", "-z"]), work);
    for (const [file, [added, removed]] of work) {
      const entry = stats.get(file) ?? [0, 0];
      stats.set(file, [entry[0] + added, entry[1] + removed]);
    }
  } catch {
    /* ignore */
  }
  return stats;
}

export async function collectChanges(folder: string): Promise<ProjectChangeFile[]> {
  const status = (await runGit(folder, ["status", "--porcelain", "-z", "-uall"])).toString("utf8");
  const stats = await collectNumstat(folder);
  const files: ProjectChangeFile[] = [];
  const entries = status.split("\0").filter((entry) => entry.length > 0);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    const file = entry.slice(3);
    // В -z-формате переименование/копирование: `XY new\0old\0`.
    if (code.includes("R") || code.includes("C")) i++;
    const untracked = code === "??";
    let added = 0;
    let removed = 0;
    if (untracked) {
      try {
        const bytes = fs.readFileSync(path.join(folder, file));
        added = bytes.toString("utf8").split(/\r?\n/).length;
      } catch {
        added = 0;
      }
    } else {
      const stat = stats.get(file);
      if (stat) [added, removed] = stat;
    }
    files.push({ path: file, status: code.trim(), added, removed });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return files;
}

export function safeRelativePath(file: string): string {
  if (!file) throw new Error("Некорректный путь к файлу.");
  const isWinAbs = /^[A-Za-z]:[\\/]/.test(file) || file.startsWith("\\\\");
  if (path.isAbsolute(file) || isWinAbs) {
    throw new Error("Некорректный путь к файлу.");
  }
  const parts: string[] = [];
  for (const part of file.split(/[\\/]+/)) {
    if (!part || part === ".") continue;
    if (part === "..") throw new Error("Некорректный путь к файлу.");
    parts.push(part);
  }
  if (parts.length === 0) throw new Error("Некорректный путь к файлу.");
  return parts.join("/");
}

export async function readFileDiff(folder: string, file: string): Promise<FileDiff> {
  const relative = safeRelativePath(file);
  const spec = `HEAD:${relative}`;
  let oldBytes: Buffer | null = null;
  try {
    oldBytes = await runGit(folder, ["show", spec]);
  } catch {
    oldBytes = null;
  }
  const oldExists = oldBytes !== null;
  const old = oldBytes ?? Buffer.alloc(0);
  let newBytes: Buffer | null = null;
  try {
    newBytes = fs.readFileSync(path.join(folder, ...relative.split("/")));
  } catch {
    newBytes = null;
  }
  const newExists = newBytes !== null;
  const current = newBytes ?? Buffer.alloc(0);
  if (old.length > MAX_DIFF_FILE_BYTES || current.length > MAX_DIFF_FILE_BYTES) {
    throw new Error("Файл слишком большой для просмотра изменений.");
  }
  if (old.includes(0) || current.includes(0)) {
    return { old: "", new: "", oldExists, newExists, binary: true };
  }
  return {
    old: old.toString("utf8"),
    new: current.toString("utf8"),
    oldExists,
    newExists,
    binary: false,
  };
}

export function writeProjectFile(
  folder: string,
  file: string,
  content: string,
  removeIfEmpty: boolean,
): void {
  const relative = safeRelativePath(file);
  const target = path.join(folder, ...relative.split("/"));
  if (removeIfEmpty && content === "") {
    try {
      fs.rmSync(target, { force: true });
      return;
    } catch (error) {
      throw new Error(`Не удалось удалить файл: ${(error as Error).message}`);
    }
  }
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    let mode: number | undefined;
    try {
      mode = fs.statSync(target).mode;
    } catch {
      mode = undefined;
    }
    const temp = path.join(
      path.dirname(target),
      `.${path.basename(target)}.harbor-tmp-${process.pid}`,
    );
    fs.writeFileSync(temp, content, "utf8");
    if (mode !== undefined) {
      try {
        fs.chmodSync(temp, mode & 0o777);
      } catch {
        /* ignore */
      }
    }
    fs.renameSync(temp, target);
  } catch (error) {
    throw new Error(`Не удалось сохранить файл: ${(error as Error).message}`);
  }
}

export function writeFileContent(
  folder: string,
  file: string,
  content: string,
  expected: string,
  removeIfEmpty: boolean,
): void {
  const relative = safeRelativePath(file);
  const target = path.join(folder, ...relative.split("/"));
  let current: string | null = null;
  try {
    current = fs.readFileSync(target).toString("utf8");
  } catch {
    current = null;
  }
  const untouchedMissing = expected === "" && current === null;
  if (!untouchedMissing && current !== expected) {
    throw new Error("Файл изменился с момента открытия изменений — обновите просмотр.");
  }
  writeProjectFile(folder, file, content, removeIfEmpty);
}

export function collectProjectFiles(root: string): string[] {
  const out: string[] = [];
  const stack = [root];
  while (stack.length > 0 && out.length < MAX_PROJECT_FILES) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (out.length >= MAX_PROJECT_FILES) break;
      const name = entry.name;
      if (name.startsWith(".") || PROJECT_SKIP_DIRS.has(name)) continue;
      const full = path.join(dir, name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        out.push(path.relative(root, full).split(path.sep).join("/"));
      }
    }
  }
  out.sort();
  return out;
}

export function readProjectFile(folder: string, file: string): ProjectFileText {
  const relative = safeRelativePath(file);
  const target = path.join(folder, ...relative.split("/"));
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch (error) {
    throw new Error(`Не удалось открыть файл: ${(error as Error).message}`);
  }
  if (!stat.isFile()) throw new Error("Это не файл.");
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(target);
  } catch (error) {
    throw new Error(`Не удалось прочитать файл: ${(error as Error).message}`);
  }
  const truncated = bytes.length > MAX_TEXT_FILE_BYTES;
  const slice = bytes.subarray(0, Math.min(bytes.length, MAX_TEXT_FILE_BYTES));
  const binary = slice.includes(0);
  return {
    text: binary ? "" : slice.toString("utf8"),
    binary,
    truncated,
    size: bytes.length,
  };
}

// ---- Правки из сообщений чата -------------------------------------------

const EDIT_TOOLS = new Set([
  "edit",
  "write",
  "editor",
  "apply_patch",
  "create_file",
  "write_to_file",
  "replace_in_file",
  "str_replace_editor",
  "str_replace_based_edit_tool",
  "patch",
]);

function pushSessionPath(out: string[], raw: string, project: string): void {
  let pathText = raw.trim().replace(/\\/g, "/");
  if (!pathText) return;
  const prefix = `${project.replace(/\/+$/, "")}/`;
  if (pathText.startsWith(prefix)) pathText = pathText.slice(prefix.length);
  while (pathText.startsWith("./")) pathText = pathText.slice(2);
  if (!pathText || pathText.startsWith("/") || pathText.split("/").includes("..")) return;
  if (!out.includes(pathText)) out.push(pathText);
}

function pathsFromToolArgs(args: Record<string, unknown>, out: string[], project: string): void {
  for (const key of ["path", "file_path", "file", "target_file"]) {
    const value = args[key];
    if (typeof value === "string") pushSessionPath(out, value, project);
  }
  if (Array.isArray(args.paths)) {
    for (const item of args.paths) {
      if (typeof item === "string") pushSessionPath(out, item, project);
    }
  }
  if (Array.isArray(args.files)) {
    for (const item of args.files) {
      const p = (item as { path?: unknown } | null)?.path;
      if (typeof p === "string") pushSessionPath(out, p, project);
    }
  }
  for (const key of ["patch", "input", "content"]) {
    const text = args[key];
    if (typeof text !== "string") continue;
    for (const line of text.split(/\r?\n/)) {
      for (const marker of ["*** Add File: ", "*** Update File: ", "*** Delete File: "]) {
        if (line.startsWith(marker)) pushSessionPath(out, line.slice(marker.length), project);
      }
    }
  }
}

/** Файлы, правленные инструментами в сообщениях чата (аналог edited_paths_from_messages). */
export function editedPathsFromMessages(messages: unknown[], project: string): string[] {
  const out: string[] = [];
  for (const raw of messages) {
    const message = raw as Record<string, unknown>;
    if (message?.role !== "tool") continue;
    const step = message.step as Record<string, unknown> | undefined;
    if (!step) continue;
    const name = String(step.name ?? "").toLowerCase();
    if (!EDIT_TOOLS.has(name)) continue;
    const preview = typeof step.argsPreview === "string" ? step.argsPreview : null;
    if (preview) {
      try {
        const args = JSON.parse(preview) as Record<string, unknown>;
        pathsFromToolArgs(args, out, project);
        continue;
      } catch {
        /* обрезанный preview — ниже regex */
      }
    }
    const text = typeof message.text === "string" ? message.text : "";
    const start = text.indexOf('"path":"');
    if (start >= 0) {
      const rest = text.slice(start + 8);
      const end = rest.indexOf('"');
      if (end >= 0) pushSessionPath(out, rest.slice(0, end), project);
    }
  }
  out.sort();
  return out;
}

export function chatChangedFiles(
  sessionFilePath: string,
  project: string,
): string[] {
  let raw: string;
  try {
    raw = fs.readFileSync(sessionFilePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`Не удалось открыть сессию проекта: ${(error as Error).message}`);
  }
  let session: Record<string, unknown>;
  try {
    session = JSON.parse(raw) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`Сессия проекта повреждена: ${(error as Error).message}`);
  }
  const chatId = session.activeChatId;
  if (typeof chatId !== "string") return [];
  const chats = session.chats as Record<string, unknown> | undefined;
  const chat = chats?.[chatId] as Record<string, unknown> | undefined;
  const messages = chat?.uiMessages;
  if (!Array.isArray(messages)) return [];
  return editedPathsFromMessages(messages, project);
}
