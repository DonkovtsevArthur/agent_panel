/**
 * Harbor Agent Skills discovery (SKILL.md).
 * Scans only Harbor roots + user-configured extra directories —
 * never auto-scans `.agents` / `.cline` / `.cursor` skill trees.
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pluginSkillDirectories } from "./plugins/loader";

export type HarborSkillSource = "workspace" | "global" | "extra";

export interface HarborSkillInfo {
  /** Stable id: source + name */
  id: string;
  /** Frontmatter name or directory name */
  name: string;
  description: string;
  /** Absolute path to skill directory */
  dirPath: string;
  /** Absolute path to SKILL.md */
  skillMdPath: string;
  source: HarborSkillSource;
  disabled: boolean;
  /** Global copy seeded from `bundled-skills` (listed in the seed manifest). */
  bundled?: boolean;
}

export interface HarborSkillsConfigSlice {
  enabled: boolean;
  /** Scan `<workspace>/.harbor/skills` */
  workspaceEnabled: boolean;
  /** Scan `~/.harbor/skills` */
  globalEnabled: boolean;
  extraDirectories: string[];
  /** Extra directories that are toggled off in Settings. */
  disabledExtraDirectories: string[];
  /** Skill names (frontmatter name or dirname) excluded from the tool. */
  disabled: string[];
}

export interface HarborSkillDirectoryInfo {
  path: string;
  /** Short label for UI (relative / ~ form). */
  displayPath: string;
  source: HarborSkillSource;
  /** Built-in Harbor roots are not removable from Settings. */
  removable: boolean;
  /** Whether this root is scanned for skills. */
  enabled: boolean;
}

const SKILL_MD = "SKILL.md";

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Minimal YAML frontmatter: `key: value` lines (quoted or bare). */
function parseSkillFrontmatter(content: string): {
  name?: string;
  description?: string;
} {
  const normalized = stripBom(content);
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return {};
  }
  const block = match[1];
  const out: { name?: string; description?: string } = {};
  const lines = block.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!m) {
      continue;
    }
    const key = m[1].toLowerCase();
    let value = m[2].trim();
    // YAML block scalar (`>-`, `|`, …): join the indented lines that follow.
    if (/^[>|][+-]?$/.test(value)) {
      const parts: string[] = [];
      while (i + 1 < lines.length && /^(\s+\S|\s*$)/.test(lines[i + 1])) {
        parts.push(lines[++i].trim());
      }
      value = parts.filter(Boolean).join(value.startsWith("|") ? "\n" : " ");
    } else if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key === "name" && value) {
      out.name = value;
    } else if (key === "description" && value) {
      out.description = value;
    }
  }
  return out;
}

export function globalHarborSkillsDir(): string {
  return path.join(os.homedir(), ".harbor", "skills");
}

export function workspaceHarborSkillsDir(cwd: string): string {
  return path.join(cwd, ".harbor", "skills");
}

function normalizeDirPath(raw: string): string {
  return path.resolve(String(raw || "").trim());
}

function dedupeDirs(dirs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of dirs) {
    const n = normalizeDirPath(d);
    if (!n || seen.has(n)) {
      continue;
    }
    seen.add(n);
    out.push(n);
  }
  return out;
}

function displayPathFor(
  absPath: string,
  source: HarborSkillSource,
  cwd: string
): string {
  if (source === "workspace") {
    return ".harbor/skills";
  }
  if (source === "global") {
    return "~/.harbor/skills";
  }
  const home = os.homedir();
  const resolved = normalizeDirPath(absPath);
  if (home && resolved.startsWith(normalizeDirPath(home) + path.sep)) {
    return `~${resolved.slice(normalizeDirPath(home).length)}`;
  }
  const ws = normalizeDirPath(cwd);
  if (ws && resolved.startsWith(ws + path.sep)) {
    const rel = path.relative(ws, resolved);
    return rel || ".";
  }
  return resolved;
}

function isExtraDisabled(
  absPath: string,
  disabledExtra: ReadonlyArray<string>
): boolean {
  const n = normalizeDirPath(absPath);
  return disabledExtra.some((p) => normalizeDirPath(p) === n);
}

/** Default Harbor skill roots (may not exist yet). */
export function defaultHarborSkillDirectories(
  cwd: string,
  config?: Pick<HarborSkillsConfigSlice, "workspaceEnabled" | "globalEnabled">
): HarborSkillDirectoryInfo[] {
  const workspace = workspaceHarborSkillsDir(cwd);
  const global = globalHarborSkillsDir();
  return [
    {
      path: workspace,
      displayPath: displayPathFor(workspace, "workspace", cwd),
      source: "workspace",
      removable: false,
      enabled: config?.workspaceEnabled !== false,
    },
    {
      path: global,
      displayPath: displayPathFor(global, "global", cwd),
      source: "global",
      removable: false,
      enabled: config?.globalEnabled !== false,
    },
  ];
}

/**
 * Absolute directories to pass to Cline skills.directories.
 * Only enabled roots (workspace / global / extras).
 */
export function resolveSkillDirectories(
  cwd: string,
  config: Pick<
    HarborSkillsConfigSlice,
    | "extraDirectories"
    | "workspaceEnabled"
    | "globalEnabled"
    | "disabledExtraDirectories"
  >
): string[] {
  const dirs: string[] = [];
  if (config.workspaceEnabled !== false) {
    dirs.push(workspaceHarborSkillsDir(cwd));
  }
  if (config.globalEnabled !== false) {
    dirs.push(globalHarborSkillsDir());
  }
  const disabledExtra = config.disabledExtraDirectories || [];
  for (const raw of config.extraDirectories || []) {
    const p = String(raw || "").trim();
    if (!p || isExtraDisabled(p, disabledExtra)) {
      continue;
    }
    dirs.push(p);
  }
  for (const dir of pluginSkillDirectories(cwd)) {
    dirs.push(dir);
  }
  return dedupeDirs(dirs);
}

/** All configured roots for Settings UI (including disabled). */
export function listSkillDirectoryInfos(
  cwd: string,
  config: Pick<
    HarborSkillsConfigSlice,
    | "extraDirectories"
    | "workspaceEnabled"
    | "globalEnabled"
    | "disabledExtraDirectories"
  >
): HarborSkillDirectoryInfo[] {
  const defaults = defaultHarborSkillDirectories(cwd, config);
  const defaultSet = new Set(defaults.map((d) => normalizeDirPath(d.path)));
  const disabledExtra = config.disabledExtraDirectories || [];
  const extras: HarborSkillDirectoryInfo[] = [];
  for (const raw of config.extraDirectories || []) {
    const p = normalizeDirPath(raw);
    if (!p || defaultSet.has(p)) {
      continue;
    }
    extras.push({
      path: p,
      displayPath: displayPathFor(p, "extra", cwd),
      source: "extra",
      removable: true,
      enabled: !isExtraDisabled(p, disabledExtra),
    });
  }
  return [...defaults, ...extras];
}

/** Create Harbor default skill roots if missing. */
export function ensureHarborSkillRoots(cwd: string): void {
  for (const dir of defaultHarborSkillDirectories(cwd)) {
    try {
      fs.mkdirSync(dir.path, { recursive: true });
    } catch {
      /* ignore */
    }
  }
}

/**
 * Resolve the packaged `bundled-skills` directory shipped with the extension /
 * sidecar. Tries extension root first, then next to this module (`out/`).
 */
export function resolveBundledSkillsDir(
  extensionPath?: string
): string | undefined {
  const candidates: string[] = [];
  if (extensionPath) {
    candidates.push(path.join(extensionPath, "bundled-skills"));
  }
  // Compiled: out/harborSkills.js → ../bundled-skills (repo) or ./bundled-skills
  candidates.push(path.join(__dirname, "bundled-skills"));
  candidates.push(path.join(__dirname, "..", "bundled-skills"));
  for (const dir of candidates) {
    try {
      if (fs.statSync(dir).isDirectory()) {
        return dir;
      }
    } catch {
      /* try next */
    }
  }
  return undefined;
}

function skillHasSkillMd(skillDir: string): boolean {
  try {
    return fs.statSync(path.join(skillDir, SKILL_MD)).isFile();
  } catch {
    return false;
  }
}

/** Records which bundled skills Harbor seeded and the content hash it wrote. */
const SEED_MANIFEST = ".harbor-bundled.json";

type SeedManifest = { skills: Record<string, string> };

function readSeedManifest(destRoot: string): SeedManifest {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(destRoot, SEED_MANIFEST), "utf8")
    );
    if (raw && typeof raw.skills === "object" && raw.skills) {
      return { skills: { ...raw.skills } };
    }
  } catch {
    /* missing / corrupt — start fresh */
  }
  return { skills: {} };
}

function writeSeedManifest(destRoot: string, manifest: SeedManifest): void {
  try {
    fs.writeFileSync(
      path.join(destRoot, SEED_MANIFEST),
      JSON.stringify(manifest, null, 2) + "\n",
      "utf8"
    );
  } catch {
    /* ignore */
  }
}

/** Stable sha256 over relative paths + contents of a skill folder (dotfiles skipped). */
export function hashSkillDir(dir: string): string | undefined {
  const files: string[] = [];
  const walk = (rel: string): void => {
    const abs = path.join(dir, rel);
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      if (e.name.startsWith(".")) {
        continue;
      }
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        walk(childRel);
      } else if (e.isFile()) {
        files.push(childRel);
      }
    }
  };
  try {
    walk("");
    files.sort();
    const h = crypto.createHash("sha256");
    for (const rel of files) {
      h.update(rel);
      h.update("\0");
      h.update(fs.readFileSync(path.join(dir, rel)));
      h.update("\0");
    }
    return h.digest("hex");
  } catch {
    return undefined;
  }
}

/**
 * Copy packaged default skills into `~/.harbor/skills` on install / activate.
 * A manifest (`.harbor-bundled.json`) remembers the hash Harbor wrote for each skill:
 * - missing and never seeded → copy;
 * - seeded, untouched by the user, bundle changed → replace with the new version;
 * - user edited it, deleted it, or it is a symlink → leave alone (user wins);
 * - pre-manifest copy identical to the bundle → adopt into the manifest.
 * Returns names that were newly added or updated.
 */
export function seedDefaultHarborSkills(extensionPath?: string): string[] {
  const bundled = resolveBundledSkillsDir(extensionPath);
  if (!bundled) {
    return [];
  }
  const destRoot = globalHarborSkillsDir();
  try {
    fs.mkdirSync(destRoot, { recursive: true });
  } catch {
    return [];
  }

  const changed: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(bundled, { withFileTypes: true });
  } catch {
    return [];
  }

  const manifest = readSeedManifest(destRoot);
  let manifestDirty = false;

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) {
      continue;
    }
    const name = entry.name;
    if (name.startsWith(".")) {
      continue;
    }
    const src = path.join(bundled, name);
    if (!skillHasSkillMd(src)) {
      continue;
    }
    const srcHash = hashSkillDir(src);
    if (!srcHash) {
      continue;
    }
    const seededHash = manifest.skills[name];
    const dest = path.join(destRoot, name);
    let destStat: fs.Stats | undefined;
    try {
      destStat = fs.lstatSync(dest);
    } catch {
      destStat = undefined;
    }

    if (!destStat) {
      if (seededHash) {
        // Seeded earlier and the user removed it — respect the deletion.
        continue;
      }
      try {
        fs.cpSync(src, dest, { recursive: true });
        manifest.skills[name] = srcHash;
        manifestDirty = true;
        changed.push(name);
      } catch {
        /* ignore individual failures */
      }
      continue;
    }

    if (!destStat.isDirectory()) {
      // File or symlink — user-managed.
      continue;
    }
    const destHash = hashSkillDir(dest);
    if (!destHash) {
      continue;
    }
    if (!seededHash) {
      if (destHash === srcHash) {
        manifest.skills[name] = srcHash;
        manifestDirty = true;
      }
      continue;
    }
    if (destHash !== seededHash || srcHash === seededHash) {
      // User edited the seeded copy, or nothing new to ship.
      continue;
    }
    try {
      fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(src, dest, { recursive: true });
      manifest.skills[name] = srcHash;
      manifestDirty = true;
      changed.push(name);
    } catch {
      /* ignore individual failures */
    }
  }

  if (manifestDirty) {
    writeSeedManifest(destRoot, manifest);
  }
  return changed;
}

function sourceForDir(
  dirPath: string,
  cwd: string,
  extraSet: Set<string>
): HarborSkillSource {
  const n = normalizeDirPath(dirPath);
  if (n === normalizeDirPath(workspaceHarborSkillsDir(cwd))) {
    return "workspace";
  }
  if (n === normalizeDirPath(globalHarborSkillsDir())) {
    return "global";
  }
  if (extraSet.has(n)) {
    return "extra";
  }
  return "extra";
}

function isDisabledName(name: string, disabled: ReadonlyArray<string>): boolean {
  const lower = name.trim().toLowerCase();
  return disabled.some((d) => String(d || "").trim().toLowerCase() === lower);
}

/**
 * Scan enabled skill directories for one-level children with SKILL.md.
 */
export function listHarborSkills(
  cwd: string,
  config: HarborSkillsConfigSlice
): HarborSkillInfo[] {
  const dirs = resolveSkillDirectories(cwd, config);
  const extraSet = new Set(
    (config.extraDirectories || []).map((p) => normalizeDirPath(p))
  );
  const disabled = config.disabled || [];
  const byName = new Map<string, HarborSkillInfo>();
  const globalRoot = normalizeDirPath(globalHarborSkillsDir());

  for (const root of dirs) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    const source = sourceForDir(root, cwd, extraSet);
    const seeded =
      source === "global" && normalizeDirPath(root) === globalRoot
        ? readSeedManifest(root).skills
        : {};
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) {
        continue;
      }
      const dirPath = path.join(root, entry.name);
      const skillMdPath = path.join(dirPath, SKILL_MD);
      let raw: string;
      try {
        if (!fs.statSync(skillMdPath).isFile()) {
          continue;
        }
        raw = fs.readFileSync(skillMdPath, "utf8");
      } catch {
        continue;
      }
      const meta = parseSkillFrontmatter(raw);
      const name = (meta.name || entry.name).trim();
      if (!name) {
        continue;
      }
      const info: HarborSkillInfo = {
        id: `${source}:${name}`,
        name,
        description: String(meta.description || "").trim(),
        dirPath,
        skillMdPath,
        source,
        disabled: isDisabledName(name, disabled),
        ...(Object.prototype.hasOwnProperty.call(seeded, entry.name)
          ? { bundled: true }
          : {}),
      };
      const rank = (s: HarborSkillSource) =>
        s === "workspace" ? 0 : s === "global" ? 1 : 2;
      const prev = byName.get(name.toLowerCase());
      if (!prev || rank(info.source) < rank(prev.source)) {
        byName.set(name.toLowerCase(), info);
      }
    }
  }

  return [...byName.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  );
}

/** Names of skills that should be available to the Cline skills tool. */
export function enabledSkillNames(
  cwd: string,
  config: HarborSkillsConfigSlice
): string[] {
  if (config.enabled === false) {
    return [];
  }
  return listHarborSkills(cwd, config)
    .filter((s) => !s.disabled)
    .map((s) => s.name);
}

/** Per-skill description cap and list cap for the rules catalog. */
const SKILL_RULES_DESCRIPTION_MAX = 240;
export const SKILL_RULES_MAX_SKILLS = 40;

type CatalogSkill = Pick<HarborSkillInfo, "name" | "description"> &
  Partial<Pick<HarborSkillInfo, "source" | "bundled">>;

/** Lower = kept first when the catalog is over the cap. */
function catalogPriority(s: CatalogSkill): number {
  if (s.source === "workspace") {
    return 0;
  }
  if (s.source === "global") {
    return s.bundled ? 1 : 2;
  }
  return s.source === "extra" ? 3 : 2;
}

/**
 * Skills that fit into the rules catalog / per-turn nudge. Over the cap the
 * kept set is chosen by source — workspace, bundled Harbor skills, other
 * global, extra directories — not by alphabet; output stays sorted by name.
 * `dropped` lists names left out (the `skills` tool still accepts them).
 */
export function selectCatalogSkills<T extends CatalogSkill>(
  skills: ReadonlyArray<T>,
  max = SKILL_RULES_MAX_SKILLS
): { skills: T[]; dropped: string[] } {
  if (skills.length <= max) {
    return { skills: [...skills], dropped: [] };
  }
  const byName = (a: T, b: T) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  const ranked = [...skills].sort(
    (a, b) => catalogPriority(a) - catalogPriority(b) || byName(a, b)
  );
  return {
    skills: ranked.slice(0, max).sort(byName),
    dropped: ranked
      .slice(max)
      .sort(byName)
      .map((s) => s.name),
  };
}

/**
 * Skill catalog for the Harbor rules slot. Cline's `skills` tool description
 * lists names only, so without this block models never see *when* to load a
 * skill and almost never pick one on their own.
 */
export function harborSkillsRulesForLanguage(
  skills: ReadonlyArray<CatalogSkill>,
  lang: "en" | "ru"
): string {
  const lines = selectCatalogSkills(skills).skills.map((s) => {
    let desc = String(s.description || "")
      .replace(/\s+/g, " ")
      .trim();
    if (desc.length > SKILL_RULES_DESCRIPTION_MAX) {
      desc = `${desc.slice(0, SKILL_RULES_DESCRIPTION_MAX - 1).trimEnd()}…`;
    }
    return desc ? `- ${s.name} — ${desc}` : `- ${s.name}`;
  });
  if (!lines.length) {
    return "";
  }
  if (lang === "ru") {
    return [
      "# Скиллы",
      "Скилл — готовая инструкция под тип задачи. Если запрос подходит под описание скилла ниже, сначала вызови tool `skills` с его именем (`skill: \"<имя>\"`) и следуй загруженной инструкции. Подходят несколько — загрузи их по мере надобности. Не подходит ни один — работай без скиллов. Не упоминай скилл, не вызвав его.",
      ...lines,
    ].join("\n");
  }
  return [
    "# Skills",
    "A skill is a ready-made playbook for a kind of task. When the request matches a skill description below, first call the `skills` tool with its name (`skill: \"<name>\"`) and follow the loaded instructions. Several match — load each when you reach that part. None match — work without skills. Never mention a skill without invoking it.",
    ...lines,
  ].join("\n");
}

/**
 * Turn-local skills reminder appended to the runtime user prompt. Models
 * follow the Cline base prompt's "gather context first" over the rules-slot
 * catalog, so the rules alone rarely trigger a skill load.
 */
export function appendSkillsRuntimeNudge(
  userText: string,
  skills: ReadonlyArray<CatalogSkill>,
  lang: "en" | "ru"
): string {
  const base = String(userText || "").trim();
  const names = selectCatalogSkills(skills).skills.map((s) => s.name);
  if (!names.length) {
    return base;
  }
  const nudge =
    lang === "ru"
      ? `[Harbor] Скиллы: ${names.join(", ")}. До первого инструмента сверь запрос с описаниями в «# Скиллы»; если скилл подходит (в т.ч. к текущему шагу — план, отладка, ревью, проверка перед «готово»), сначала вызови \`skills\` с его именем.`
      : `[Harbor] Skills: ${names.join(", ")}. Before your first tool call, match the request against the "# Skills" descriptions; if one fits (including the current step — plan, debugging, review, checking before "done"), call \`skills\` with its name first.`;
  return base ? `${base}\n\n${nudge}` : nudge;
}

export function buildSkillsListPayload(
  cwd: string,
  config: HarborSkillsConfigSlice
): {
  enabled: boolean;
  workspaceEnabled: boolean;
  globalEnabled: boolean;
  directories: HarborSkillDirectoryInfo[];
  skills: HarborSkillInfo[];
} {
  return {
    enabled: config.enabled !== false,
    workspaceEnabled: config.workspaceEnabled !== false,
    globalEnabled: config.globalEnabled !== false,
    directories: listSkillDirectoryInfos(cwd, config),
    skills: listHarborSkills(cwd, config),
  };
}
