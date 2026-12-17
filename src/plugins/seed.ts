/**
 * Seed bundled Harbor plugins into the global plugin store (`~/.harbor/plugins`).
 *
 * The extension (VS Code) and the JetBrains sidecar ship a `bundled-plugins/`
 * directory next to the compiled output (corporate builds). On activation /
 * sidecar start each bundled plugin is copied once into the user's global
 * plugins root, so the provider appears in Settings without a manual install.
 *
 * Update rules mirror bundled skills (`harborSkills.seedDefaultHarborSkills`):
 *   - missing and never seeded → copy;
 *   - seeded, untouched by the user, bundle changed → replace with the new copy;
 *   - user edited it, deleted it, or it is a symlink → leave alone (user wins);
 *   - pre-existing copy identical to the bundle → adopt into the seed manifest.
 *
 * vscode-free: callers pass the extension/out directory explicitly.
 */
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import {
  globalPluginsRoot,
  invalidatePluginsCache,
} from "./loader";
import { PLUGIN_MANIFEST_FILE, parsePluginManifest } from "./manifest";

const SEED_MANIFEST = ".harbor-bundled-plugins.json";

interface SeedEntry {
  hash: string;
  version: string;
}

interface SeedManifest {
  plugins: Record<string, SeedEntry>;
}

function readSeedManifest(root: string): SeedManifest {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(root, SEED_MANIFEST), "utf8")
    ) as { plugins?: Record<string, SeedEntry> };
    if (raw && raw.plugins && typeof raw.plugins === "object") {
      const plugins: Record<string, SeedEntry> = {};
      for (const [name, entry] of Object.entries(raw.plugins)) {
        if (
          entry &&
          typeof entry === "object" &&
          typeof entry.hash === "string"
        ) {
          plugins[name] = {
            hash: entry.hash,
            version: String(entry.version || ""),
          };
        }
      }
      return { plugins };
    }
  } catch {
    /* missing / corrupt — start fresh */
  }
  return { plugins: {} };
}

function writeSeedManifest(root: string, manifest: SeedManifest): void {
  try {
    fs.writeFileSync(
      path.join(root, SEED_MANIFEST),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8"
    );
  } catch {
    /* ignore */
  }
}

/** Stable sha256 over relative paths + contents of a plugin folder. */
export function hashPluginDir(dir: string): string | undefined {
  const files: string[] = [];
  const walk = (rel: string): void => {
    const abs = path.join(dir, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.name === ".DS_Store" || entry.name.startsWith(".harbor-")) {
        continue;
      }
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(childRel);
      } else if (entry.isFile()) {
        files.push(childRel);
      }
    }
  };
  try {
    walk("");
    files.sort();
    const hash = crypto.createHash("sha256");
    for (const rel of files) {
      hash.update(rel);
      hash.update("\0");
      hash.update(fs.readFileSync(path.join(dir, rel)));
      hash.update("\0");
    }
    return hash.digest("hex");
  } catch {
    return undefined;
  }
}

/** Resolve the packaged `bundled-plugins` directory next to the extension/out. */
export function resolveBundledPluginsDir(
  extensionPath?: string
): string | undefined {
  const candidates: string[] = [];
  if (extensionPath) {
    candidates.push(path.join(extensionPath, "bundled-plugins"));
  }
  // Compiled: out/plugins/seed.js → out/bundled-plugins; bundled sidecar:
  // harbor/sidecar/harborSidecar.js → harbor/sidecar/bundled-plugins.
  candidates.push(path.join(__dirname, "bundled-plugins"));
  candidates.push(path.join(__dirname, "..", "bundled-plugins"));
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

function readManifestVersion(dir: string): string {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(dir, PLUGIN_MANIFEST_FILE), "utf8")
    );
    const parsed = parsePluginManifest(raw);
    return String(parsed.manifest?.version || raw?.version || "");
  } catch {
    return "";
  }
}

/**
 * `.harbor-*` names are outside the content hash — user / plugin-local state.
 * A bundle update must carry it over into the new directory (FR-PLG-05).
 */
function preserveHarborLocalFiles(dest: string, staging: string): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dest, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const from = path.join(dest, entry.name);
    const to = path.join(staging, entry.name);
    if (entry.name.startsWith(".harbor-")) {
      try {
        if (entry.isDirectory()) {
          fs.cpSync(from, to, { recursive: true, force: true });
        } else if (entry.isFile()) {
          // User state wins over anything the bundle ships under that name.
          fs.copyFileSync(from, to);
        }
      } catch {
        /* best effort — never fail the update over local state */
      }
    } else if (entry.isDirectory()) {
      preserveHarborLocalFiles(from, to);
    }
  }
}

function copyPluginDir(src: string, dest: string): void {
  const staging = `${dest}.tmp-${process.pid}-${Date.now().toString(36)}`;
  try {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.cpSync(src, staging, { recursive: true });
    preserveHarborLocalFiles(dest, staging);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(staging, dest);
  } catch (error) {
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    throw error;
  }
}

/**
 * Copy bundled plugins into `~/.harbor/plugins`. Returns names newly added or
 * updated. Never throws on individual plugin failures.
 */
export function seedDefaultHarborPlugins(extensionPath?: string): string[] {
  const bundled = resolveBundledPluginsDir(extensionPath);
  if (!bundled) {
    return [];
  }
  const destRoot = globalPluginsRoot();
  try {
    fs.mkdirSync(destRoot, { recursive: true });
  } catch {
    return [];
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(bundled, { withFileTypes: true });
  } catch {
    return [];
  }

  const manifest = readSeedManifest(destRoot);
  let manifestDirty = false;
  let changedManifest = false;
  const changed: string[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const name = entry.name;
    if (name.startsWith(".")) {
      continue;
    }
    const src = path.join(bundled, name);
    if (!fs.existsSync(path.join(src, PLUGIN_MANIFEST_FILE))) {
      continue;
    }
    const srcHash = hashPluginDir(src);
    if (!srcHash) {
      continue;
    }
    const srcVersion = readManifestVersion(src);
    const seeded = manifest.plugins[name];
    const dest = path.join(destRoot, name);
    let destStat: fs.Stats | undefined;
    try {
      destStat = fs.lstatSync(dest);
    } catch {
      destStat = undefined;
    }

    if (!destStat) {
      if (seeded) {
        // Seeded earlier and the user removed it — respect the deletion.
        continue;
      }
      try {
        copyPluginDir(src, dest);
        manifest.plugins[name] = { hash: srcHash, version: srcVersion };
        manifestDirty = true;
        changed.push(name);
      } catch {
        /* ignore individual failures */
      }
      continue;
    }

    if (destStat.isSymbolicLink()) {
      continue;
    }

    const destHash = hashPluginDir(dest);
    if (destHash === srcHash) {
      // FR-PLG-03: the copy already matches the bundle — the record must match
      // reality even when the seed manifest is stale (a manual install is
      // adopted the same way), or the plugin stays flagged "user-managed" and
      // stops receiving bundle updates.
      if (!seeded || seeded.hash !== srcHash) {
        manifest.plugins[name] = { hash: srcHash, version: srcVersion };
        manifestDirty = true;
        changedManifest = true;
      }
      continue;
    }

    if (seeded && destHash === seeded.hash) {
      // Untouched copy from a previous bundle — update to the new bundle.
      try {
        copyPluginDir(src, dest);
        manifest.plugins[name] = { hash: srcHash, version: srcVersion };
        manifestDirty = true;
        changed.push(name);
      } catch {
        /* keep the old copy */
      }
      continue;
    }

    // A pre-existing install that differs from the bundle is user-managed and
    // left untouched.
  }

  if (manifestDirty) {
    writeSeedManifest(destRoot, manifest);
  }
  if (changed.length || changedManifest) {
    invalidatePluginsCache();
  }
  return changed;
}
