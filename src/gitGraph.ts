import { execFile } from "child_process";
import { promisify } from "util";
import { gitEnvWithUtf8Locale } from "./gitCommandPolicy";

const execFileAsync = promisify(execFile);

/** One commit parsed from `git log`. */
export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  /** ISO date as reported by `%aI`. */
  date: string;
  subject: string;
  /** Parsed `%D` decorations. */
  refs: GitGraphRef[];
}

export interface GitGraphRef {
  /** Raw decoration token, e.g. `HEAD -> main`, `tag: v1.0`, `origin/main`. */
  raw: string;
  kind: "head" | "branch" | "remote" | "tag" | "other";
  name: string;
}

/** Commit with computed graph coordinates. */
export interface GitGraphNode extends GitGraphCommit {
  row: number;
  column: number;
}

/** Edge between a commit row and one of its parents (adjacent-row segments are derived in UI). */
export interface GitGraphEdge {
  fromRow: number;
  fromColumn: number;
  toRow: number;
  toColumn: number;
  /** True for the first parent of a merge/regular commit. */
  firstParent: boolean;
}

export interface GitGraphLaneRow {
  /** Lane occupancy between this row and the next: hash expected in each column, or null. */
  lanes: Array<string | null>;
}

export interface GitGraphLayout {
  nodes: GitGraphNode[];
  edges: GitGraphEdge[];
  laneRows: GitGraphLaneRow[];
  /** Highest number of lanes used. */
  columnCount: number;
}

const FIELD_SEP = "\x1f";
const LOG_FORMAT = [
  "%H",
  "%P",
  "%an",
  "%aI",
  "%D",
  "%s",
].join(FIELD_SEP);

export function parseRefs(raw: string, remotes: string[] = []): GitGraphRef[] {
  const text = String(raw || "").trim();
  if (!text) {
    return [];
  }
  return text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((token) => {
      if (token.startsWith("HEAD -> ")) {
        return { raw: token, kind: "head" as const, name: token.slice(8).trim() };
      }
      if (token === "HEAD") {
        return { raw: token, kind: "head" as const, name: "HEAD" };
      }
      if (token.startsWith("tag: ")) {
        return { raw: token, kind: "tag" as const, name: token.slice(5).trim() };
      }
      // `origin/main`, `origin/HEAD -> origin/main`
      if (token.includes(" -> ")) {
        const name = token.split(" -> ").pop()!.trim();
        const isRemote = remotes.some((r) => name.startsWith(`${r}/`));
        return { raw: token, kind: (isRemote ? "remote" : "branch") as "remote" | "branch", name };
      }
      if (token.includes("/") && remotes.some((r) => token.startsWith(`${r}/`))) {
        return { raw: token, kind: "remote" as const, name: token };
      }
      return { raw: token, kind: "branch" as const, name: token };
    });
}

/** Parse output of `git log --format=<gitLogFormat()>`. */
export function parseGitLog(output: string, remotes: string[] = []): GitGraphCommit[] {
  const commits: GitGraphCommit[] = [];
  const lines = String(output || "").split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }
    const parts = line.split(FIELD_SEP);
    if (parts.length < 6) {
      continue;
    }
    const [hash, parentsRaw, author, date, refsRaw, ...subjectParts] = parts;
    const subject = subjectParts.join(FIELD_SEP);
    commits.push({
      hash,
      shortHash: hash.slice(0, 7),
      parents: parentsRaw.split(/\s+/).filter(Boolean),
      author,
      date,
      subject,
      refs: parseRefs(refsRaw, remotes),
    });
  }
  return commits;
}

export function gitLogArgs(limit: number): string[] {
  const max = Math.max(1, Math.min(5000, Math.floor(limit) || 300));
  return [
    "log",
    "--all",
    "--date-order",
    "--parents",
    "--max-count",
    String(max),
    `--format=${LOG_FORMAT}`,
    "--decorate=short",
  ];
}

/**
 * Compute lane/column layout for commits in display order (children before
 * parents). Pure function — no git, no vscode.
 */
export function buildGitGraphLayout(commits: GitGraphCommit[]): GitGraphLayout {
  const lanes: Array<string | null> = [];
  const nodes: GitGraphNode[] = [];
  const positionByHash = new Map<string, { row: number; column: number }>();
  const laneRows: GitGraphLaneRow[] = [];
  let columnCount = 0;

  commits.forEach((commit, row) => {
    let column = lanes.indexOf(commit.hash);
    if (column === -1) {
      const free = lanes.indexOf(null);
      if (free === -1) {
        column = lanes.length;
        lanes.push(commit.hash);
      } else {
        column = free;
        lanes[free] = commit.hash;
      }
    }
    nodes.push({ ...commit, row, column });
    positionByHash.set(commit.hash, { row, column });
    columnCount = Math.max(columnCount, column + 1, lanes.length);

    const [firstParent, ...extraParents] = commit.parents;
    lanes[column] = firstParent || null;
    for (const parent of extraParents) {
      if (lanes.includes(parent)) {
        continue;
      }
      const free = lanes.indexOf(null);
      if (free === -1) {
        lanes.push(parent);
      } else {
        lanes[free] = parent;
      }
    }
    // Converging branches: keep only the first lane expecting a given parent.
    const seen = new Set<string>();
    for (let i = 0; i < lanes.length; i += 1) {
      const expected = lanes[i];
      if (!expected) {
        continue;
      }
      if (seen.has(expected)) {
        lanes[i] = null;
      } else {
        seen.add(expected);
      }
    }
    while (lanes.length && lanes[lanes.length - 1] === null) {
      lanes.pop();
    }
    columnCount = Math.max(columnCount, lanes.length);
    laneRows.push({ lanes: lanes.slice() });
  });

  const edges: GitGraphEdge[] = [];
  for (const node of nodes) {
    node.parents.forEach((parentHash, index) => {
      const target = positionByHash.get(parentHash);
      if (!target) {
        return;
      }
      edges.push({
        fromRow: node.row,
        fromColumn: node.column,
        toRow: target.row,
        toColumn: target.column,
        firstParent: index === 0,
      });
    });
  }

  return { nodes, edges, laneRows, columnCount };
}

export interface ReadGitGraphOptions {
  limit?: number;
  timeoutMs?: number;
}

export interface ReadGitGraphResult {
  layout: GitGraphLayout;
  /** Current branch name (`HEAD` detached => undefined). */
  head?: string;
  /** Raw stderr/error text when git failed. */
  error?: string;
}

/** Read repository history and build the graph layout via the `git` CLI. */
export async function readGitGraph(
  cwd: string,
  options: ReadGitGraphOptions = {}
): Promise<ReadGitGraphResult> {
  const args = gitLogArgs(options.limit ?? 300);
  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      timeout: options.timeoutMs ?? 8000,
      windowsHide: true,
      env: gitEnvWithUtf8Locale(process.env),
    });
    const remotes = await readRemoteNames(cwd);
    const commits = parseGitLog(stdout, remotes);
    const head = await readCurrentBranch(cwd);
    return { layout: buildGitGraphLayout(commits), head };
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err
        ? String((err as { stderr?: unknown }).stderr || "").trim()
        : "";
    const message = stderr || String(err);
    return {
      layout: buildGitGraphLayout([]),
      error: message || "git log failed",
    };
  }
}

/** Read current branch name (empty result for detached HEAD / not a repo). */
export async function readIsGitRepo(cwd: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["rev-parse", "--is-inside-work-tree"],
      {
        cwd,
        maxBuffer: 64 * 1024,
        timeout: 4000,
        windowsHide: true,
        env: gitEnvWithUtf8Locale(process.env),
      }
    );
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

export async function readCurrentBranch(cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["branch", "--show-current"],
      {
        cwd,
        maxBuffer: 256 * 1024,
        timeout: 4000,
        windowsHide: true,
        env: gitEnvWithUtf8Locale(process.env),
      }
    );
    const name = stdout.trim();
    return name && name !== "HEAD" ? name : undefined;
  } catch {
    return undefined;
  }
}

/** Names of configured remotes, used to classify decoration refs. */
export async function readRemoteNames(cwd: string): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync("git", ["remote"], {
      cwd,
      maxBuffer: 256 * 1024,
      timeout: 4000,
      windowsHide: true,
      env: gitEnvWithUtf8Locale(process.env),
    });
    return stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}
