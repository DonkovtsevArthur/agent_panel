/**
 * SDD spec progress model: parses `docs/sdd/<slug>/tasks.md` into phases and
 * tasks for the visible spec-progress widget. The agent reports statuses via
 * `update_spec_progress` (src/specProgressTool.ts); this module owns the pure
 * parser and the workspace lookup, both vscode-free and unit-tested.
 */
import * as fs from "fs";
import * as path from "path";

export type SpecTaskStatus = "pending" | "in_progress" | "done";

/** One task row from `tasks.md` (before status assignment). */
export interface SddTaskRef {
  id: string;
  title: string;
  /** 1-based line in tasks.md — used by the panel to jump to the task. */
  line?: number;
}

export interface SddPhaseRef {
  name: string;
  tasks: SddTaskRef[];
}

export interface SddTasksDocument {
  specId?: string;
  title?: string;
  phases: SddPhaseRef[];
  total: number;
}

/** Wire/UI shape: task with its current status. */
export interface SpecProgressTask {
  id: string;
  title: string;
  status: SpecTaskStatus;
  line?: number;
}

export interface SpecPhaseProgress {
  name: string;
  tasks: SpecProgressTask[];
}

/** Full spec progress snapshot carried by the `spec` step (persisted+replayed). */
export interface SpecProgressSnapshot {
  /** SDD-ID from tasks.md, e.g. "SDD-WT-001". */
  specId?: string;
  /** Spec folder under docs/sdd, e.g. "worktree-sessions". */
  slug: string;
  /** Human title from the tasks.md H1, e.g. "Worktree Sessions". */
  title?: string;
  /** tasks.md path relative to the workspace root (for openFile). */
  tasksPath?: string;
  phases: SpecPhaseProgress[];
  done: number;
  total: number;
  updatedAt?: number;
}

const TASK_ID_RE = /^[A-Za-z][A-Za-z0-9]{0,7}-[A-Za-z0-9][A-Za-z0-9.]*$/;
const MAX_TITLE_CHARS = 180;

function plainText(raw: string): string {
  return String(raw || "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clampTitle(text: string): string {
  if (text.length <= MAX_TITLE_CHARS) {
    return text;
  }
  return `${text.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

function looksLikeTaskId(id: string): boolean {
  return TASK_ID_RE.test(id) && /\d/.test(id);
}

/**
 * Parse an SDD `tasks.md`: H1 title, `**ID:** SDD-…` line, `### Phase …`
 * headings and task rows (markdown tables `| T-0.1 | Задача | … |` or bullets
 * `- [ ] T-0.1 — Задача`). Unknown shapes are ignored; never throws.
 */
export function parseSddTasks(markdown: string): SddTasksDocument {
  const lines = String(markdown || "").split(/\r?\n/);
  let title: string | undefined;
  let specId: string | undefined;
  const phases: SddPhaseRef[] = [];
  const seenIds = new Set<string>();
  let current: SddPhaseRef | null = null;

  const ensurePhase = (): SddPhaseRef => {
    if (!current) {
      current = { name: "", tasks: [] };
      phases.push(current);
    }
    return current;
  };
  const addTask = (id: string, rawTitle: string, line: number): void => {
    const cleanId = String(id || "").trim();
    const taskTitle = clampTitle(plainText(rawTitle));
    if (!cleanId || !taskTitle || !looksLikeTaskId(cleanId)) {
      return;
    }
    const dedupeKey = cleanId.toLowerCase();
    if (seenIds.has(dedupeKey)) {
      return;
    }
    seenIds.add(dedupeKey);
    ensurePhase().tasks.push({ id: cleanId, title: taskTitle, line });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();

    if (!trimmed) {
      continue;
    }
    if (!title) {
      const h1 = /^#\s+(.+?)\s*#*\s*$/.exec(line);
      if (h1) {
        const raw = plainText(h1[1]).replace(/^(?:Задачи|Задача|Tasks?|Todo)\s*[:—-]\s*/i, "");
        title = raw || plainText(h1[1]);
        continue;
      }
    }
    if (!specId) {
      const idLine =
        /^\s*[-*]?\s*\*\*ID:?\*\*\s*:?\s*(.+)$/i.exec(line) ||
        /^\s*[-*]\s*ID:\s*(.+)$/i.exec(line);
      if (idLine) {
        const value = plainText(idLine[1]).split(/\s+/)[0] || "";
        if (value) {
          specId = value;
          continue;
        }
      }
    }
    const phaseHeading = /^#{3,4}\s+(.+?)\s*#*\s*$/.exec(line);
    if (phaseHeading) {
      const name = plainText(phaseHeading[1]).slice(0, 160);
      current = { name, tasks: [] };
      phases.push(current);
      continue;
    }
    if (/^#{1,2}\s+/.test(line)) {
      // A level-2 heading ends the phase block (later `###` starts a new one).
      current = null;
      continue;
    }
    if (trimmed.startsWith("|")) {
      const cells = trimmed
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim());
      if (cells.length < 2) {
        continue;
      }
      const first = plainText(cells[0]);
      if (!first || /^id$/i.test(first) || /^[-:\s]+$/.test(first)) {
        continue;
      }
      if (looksLikeTaskId(first)) {
        addTask(first, cells[1], lineNo);
      }
      continue;
    }
    const bullet = /^\s*[-*+]\s+(?:\[[ xX]?\]\s+)?\**([A-Za-z][A-Za-z0-9]{0,7}-[\w.]+)\**\s*[—–:.-]\s+(.+)$/.exec(
      line
    );
    if (bullet) {
      addTask(bullet[1], bullet[2], lineNo);
    }
  }

  const nonEmpty = phases.filter((phase) => phase.tasks.length > 0);
  const total = nonEmpty.reduce((sum, phase) => sum + phase.tasks.length, 0);
  return {
    ...(specId ? { specId } : {}),
    ...(title ? { title } : {}),
    phases: nonEmpty,
    total,
  };
}

export interface ResolvedSddSpec extends SddTasksDocument {
  slug: string;
  tasksPath: string;
  tasksRelPath: string;
}

/**
 * Locate a spec by folder slug (`worktree-sessions`), SDD-ID (`SDD-WT-001`)
 * or a path to `tasks.md` (or its folder), relative to the workspace root.
 */
export function resolveSddSpec(
  workspaceRoot: string,
  ref: string
): ResolvedSddSpec | null {
  const root = path.resolve(workspaceRoot || process.cwd());
  const cleaned = String(ref || "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "");
  if (!cleaned) {
    return null;
  }

  const readSpec = (
    absTasks: string,
    slugHint: string
  ): ResolvedSddSpec | null => {
    let content = "";
    try {
      content = fs.readFileSync(absTasks, "utf8");
    } catch {
      return null;
    }
    const doc = parseSddTasks(content);
    const rel = path.relative(root, absTasks);
    const relPath =
      rel && !rel.startsWith("..") && !path.isAbsolute(rel)
        ? rel.replace(/\\/g, "/")
        : absTasks;
    return {
      ...doc,
      slug: slugHint || path.basename(path.dirname(absTasks)),
      tasksPath: absTasks,
      tasksRelPath: relPath,
    };
  };

  // Explicit path: `docs/sdd/x/tasks.md`, `docs/sdd/x`, or absolute.
  if (/[\\/]/.test(cleaned) || /tasks\.md$/i.test(cleaned)) {
    const abs = path.isAbsolute(cleaned)
      ? cleaned
      : path.join(root, cleaned);
    const file = /\.md$/i.test(abs) ? abs : path.join(abs, "tasks.md");
    const hit = readSpec(file, path.basename(path.dirname(file)));
    if (hit) {
      return hit;
    }
  }

  const sddDir = path.join(root, "docs", "sdd");
  let slugs: string[] = [];
  try {
    slugs = fs
      .readdirSync(sddDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    slugs = [];
  }

  const direct = slugs.find(
    (slug) => slug.toLowerCase() === cleaned.toLowerCase()
  );
  if (direct) {
    const hit = readSpec(path.join(sddDir, direct, "tasks.md"), direct);
    if (hit) {
      return hit;
    }
  }

  const needle = cleaned.toLowerCase();
  for (const slug of slugs) {
    const hit = readSpec(path.join(sddDir, slug, "tasks.md"), slug);
    if (!hit) {
      continue;
    }
    if (
      (hit.specId && hit.specId.toLowerCase() === needle) ||
      (hit.title && hit.title.toLowerCase() === needle)
    ) {
      return hit;
    }
  }
  return null;
}
