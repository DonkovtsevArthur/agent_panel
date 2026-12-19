/**
 * Harbor plugin install / uninstall — vscode-free.
 *
 * Install sources (mirroring the Settings -> Plugins input):
 *   - local directory            `/path/to/my-plugin`
 *   - git repository             `https://…/repo.git` / `git@…:repo.git`
 *   - tarball                    `/path/to/plugin.tgz` or `https://…/plugin.tgz`
 *   - npm package spec           `@scope/pkg` / `pkg@1.2.3` (via `npm pack`)
 *
 * The source is staged into a temp dir, its `harbor-plugin.json` is validated,
 * and only then the tree is moved into the plugin store
 * (`~/.harbor/plugins/<name>` or `<workspace>/.harbor/plugins/<name>`).
 * A failed install never leaves a half-written plugin behind.
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as https from "https";
import * as os from "os";
import * as path from "path";

import { parsePluginManifest, PLUGIN_MANIFEST_FILE } from "./manifest";
import {
  clearWorkspacePluginConsent,
  globalPluginsRoot,
  invalidatePluginsCache,
  setPluginEnabled,
  workspacePluginsRoot,
} from "./loader";

export type PluginInstallScope = "global" | "workspace";

export interface InstallPluginOptions {
  spec: string;
  scope: PluginInstallScope;
  cwd: string;
}

export interface InstallPluginResult {
  name: string;
  version: string;
  rootDir: string;
  scope: PluginInstallScope;
  replaced: boolean;
}

function run(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
  });
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to);
    } else if (entry.isSymbolicLink()) {
      // Copy the target, never the link — a symlink must not escape the store.
      const real = fs.realpathSync(from);
      if (fs.statSync(real).isDirectory()) {
        copyDir(real, to);
      } else {
        fs.copyFileSync(real, to);
      }
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

function download(url: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const get = (target: string, redirects: number) => {
      const req = https.get(target, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          res.resume();
          get(res.headers.location, redirects - 1);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Download failed: HTTP ${res.statusCode}`));
          return;
        }
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on("finish", () => out.close(() => resolve()));
        out.on("error", reject);
      });
      req.on("error", reject);
    };
    get(url, 3);
  });
}

/** Extract a tarball into `dest`; npm tarballs wrap content in `package/`. */
function extractTarball(tarball: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  run("tar", ["-xzf", tarball, "-C", dest], dest);
  const pkgDir = path.join(dest, "package");
  if (fs.existsSync(pkgDir) && fs.statSync(pkgDir).isDirectory()) {
    // npm pack layout: move package/* up one level.
    for (const entry of fs.readdirSync(pkgDir)) {
      fs.renameSync(path.join(pkgDir, entry), path.join(dest, entry));
    }
    fs.rmSync(pkgDir, { recursive: true, force: true });
  }
}

/** Find the plugin root in a staged tree (manifest at top level or one down). */
function findManifestRoot(dir: string): string | undefined {
  if (fs.existsSync(path.join(dir, PLUGIN_MANIFEST_FILE))) {
    return dir;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const child = path.join(dir, entry.name);
    if (fs.existsSync(path.join(child, PLUGIN_MANIFEST_FILE))) {
      return child;
    }
  }
  return undefined;
}

async function stageSource(
  spec: string,
  staging: string
): Promise<string | undefined> {
  const trimmed = String(spec || "").trim();
  if (!trimmed) {
    throw new Error("Plugin source is required");
  }
  if (fs.existsSync(trimmed) && fs.statSync(trimmed).isDirectory()) {
    copyDir(path.resolve(trimmed), staging);
    return findManifestRoot(staging);
  }
  const isTarball = /\.(tgz|tar\.gz)$/i.test(trimmed);
  if (isTarball && fs.existsSync(trimmed) && fs.statSync(trimmed).isFile()) {
    extractTarball(path.resolve(trimmed), staging);
    return findManifestRoot(staging);
  }
  if (isTarball && /^https:\/\//i.test(trimmed)) {
    const tmpFile = path.join(
      os.tmpdir(),
      `harbor-plugin-${Date.now().toString(36)}.tgz`
    );
    await download(trimmed, tmpFile);
    try {
      extractTarball(tmpFile, staging);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
    return findManifestRoot(staging);
  }
  const looksLikeGit =
    /^git@/.test(trimmed) ||
    /\.git$/.test(trimmed) ||
    /^https?:\/\/[^/]+\//i.test(trimmed);
  if (looksLikeGit) {
    run("git", ["clone", "--depth", "1", trimmed, staging], os.tmpdir());
    fs.rmSync(path.join(staging, ".git"), { recursive: true, force: true });
    return findManifestRoot(staging);
  }
  // npm package spec — resolve through `npm pack` into the staging dir.
  const out = run("npm", ["pack", trimmed, "--pack-destination", staging], staging);
  const tarballName = out
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .pop();
  if (!tarballName) {
    throw new Error(`npm pack produced no tarball for "${trimmed}"`);
  }
  const tarball = path.join(staging, tarballName);
  const unpackDir = path.join(staging, ".unpack");
  extractTarball(tarball, unpackDir);
  fs.rmSync(tarball, { force: true });
  for (const entry of fs.readdirSync(unpackDir)) {
    fs.renameSync(path.join(unpackDir, entry), path.join(staging, entry));
  }
  fs.rmSync(unpackDir, { recursive: true, force: true });
  return findManifestRoot(staging);
}

/**
 * Install a plugin from `spec` into the chosen scope. Re-installing an
 * existing name replaces it (update path).
 */
export async function installPlugin(
  options: InstallPluginOptions
): Promise<InstallPluginResult> {
  const spec = String(options.spec || "").trim();
  const cwd = options.cwd || process.cwd();
  const storeRoot =
    options.scope === "workspace"
      ? workspacePluginsRoot(cwd)
      : globalPluginsRoot();

  const staging = fs.mkdtempSync(
    path.join(os.tmpdir(), "harbor-plugin-install-")
  );
  try {
    const manifestRoot = await stageSource(spec, staging);
    if (!manifestRoot) {
      throw new Error(
        `No ${PLUGIN_MANIFEST_FILE} found in "${spec}" — is this a Harbor plugin?`
      );
    }
    const raw = JSON.parse(
      fs.readFileSync(path.join(manifestRoot, PLUGIN_MANIFEST_FILE), "utf8")
    );
    const { manifest, errors } = parsePluginManifest(raw);
    if (!manifest) {
      throw new Error(
        `Invalid ${PLUGIN_MANIFEST_FILE}: ${errors.join("; ")}`
      );
    }
    const dest = path.join(storeRoot, manifest.name);
    const replaced = fs.existsSync(dest);
    fs.mkdirSync(storeRoot, { recursive: true });
    const tmpDest = `${dest}.staging-${Date.now().toString(36)}`;
    copyDir(manifestRoot, tmpDest);
    if (replaced) {
      fs.rmSync(dest, { recursive: true, force: true });
    }
    fs.renameSync(tmpDest, dest);
    invalidatePluginsCache();
    if (options.scope === "workspace") {
      // Installing into the workspace is the user's explicit opt-in for a
      // workspace plugin — without it such a plugin stays disabled (see
      // readWorkspacePluginsState).
      setPluginEnabled(manifest.name, true, { source: "workspace" });
    }
    return {
      name: manifest.name,
      version: manifest.version,
      rootDir: dest,
      scope: options.scope,
      replaced,
    };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/**
 * Remove an installed plugin. Only store locations are removable — a
 * workspace plugin is deleted from `<workspace>/.harbor/plugins/<name>`.
 */
export function uninstallPlugin(options: {
  name: string;
  scope?: PluginInstallScope;
  cwd: string;
}): boolean {
  const name = String(options.name || "").trim();
  if (!name || name.includes("/") || name.includes("\\") || name === "..") {
    throw new Error(`Invalid plugin name: "${name}"`);
  }
  const roots =
    options.scope === "workspace"
      ? [workspacePluginsRoot(options.cwd)]
      : options.scope === "global"
        ? [globalPluginsRoot()]
        : [workspacePluginsRoot(options.cwd), globalPluginsRoot()];
  let removed = false;
  for (const root of roots) {
    const dir = path.join(root, name);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed = true;
    }
  }
  if (removed) {
    // Drop the workspace opt-in too: re-adding the directory later must not
    // silently come back enabled.
    clearWorkspacePluginConsent(name);
    invalidatePluginsCache();
  }
  return removed;
}
