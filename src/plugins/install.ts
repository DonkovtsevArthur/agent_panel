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
import * as zlib from "zlib";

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

const TAR_BLOCK_SIZE = 512;

function readTarString(buf: Buffer, start: number, length: number): string {
  const slice = buf.subarray(start, start + length);
  const zero = slice.indexOf(0);
  return slice
    .subarray(0, zero >= 0 ? zero : slice.length)
    .toString("utf8");
}

function readTarNumber(buf: Buffer, start: number, length: number): number {
  // GNU base-256 extension for very large sizes.
  if (buf[start] & 0x80) {
    let value = 0;
    for (let i = start + 1; i < start + length; i++) {
      value = value * 256 + buf[i];
    }
    return value;
  }
  const text = readTarString(buf, start, length).trim();
  return text ? parseInt(text, 8) : 0;
}

function parsePaxRecords(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  const text = data.toString("utf8");
  let offset = 0;
  while (offset < text.length) {
    const space = text.indexOf(" ", offset);
    if (space < 0) break;
    const length = parseInt(text.slice(offset, space), 10);
    if (!Number.isFinite(length) || length <= 0) break;
    const record = text.slice(space + 1, offset + length).replace(/\n$/, "");
    const eq = record.indexOf("=");
    if (eq >= 0) {
      out[record.slice(0, eq)] = record.slice(eq + 1);
    }
    offset += length;
  }
  return out;
}

function safeTarPath(destRoot: string, entryName: string): string {
  const normalized = path.posix.normalize(entryName.replace(/\\/g, "/"));
  if (
    !normalized ||
    normalized === "." ||
    normalized.startsWith("/") ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    /^[A-Za-z]:/.test(normalized)
  ) {
    throw new Error(`Unsafe path in plugin archive: "${entryName}"`);
  }
  const target = path.resolve(destRoot, ...normalized.split("/"));
  const root = path.resolve(destRoot);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Unsafe path in plugin archive: "${entryName}"`);
  }
  return target;
}

/**
 * Pure-Node tar.gz extraction for plugin archives. Windows may lack `tar.exe`
 * on PATH (spawnSync tar ENOENT), so extraction must not depend on a system
 * binary. Supports ustar, PAX extended headers and GNU long names.
 */
function extractTarball(tarball: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  const archive = zlib.gunzipSync(fs.readFileSync(tarball));
  let offset = 0;
  let pendingName = "";
  let pax: Record<string, string> = {};
  let globalPax: Record<string, string> = {};

  while (offset + TAR_BLOCK_SIZE <= archive.length) {
    const header = archive.subarray(offset, offset + TAR_BLOCK_SIZE);
    offset += TAR_BLOCK_SIZE;
    if (header.every((byte) => byte === 0)) break;

    const typeflag = String.fromCharCode(header[156] || 0x30);
    const size = readTarNumber(header, 124, 12);
    if (size < 0 || offset + size > archive.length) {
      throw new Error(`Truncated tar archive: "${tarball}"`);
    }
    const data = archive.subarray(offset, offset + size);
    const padded = Math.ceil(size / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    offset += padded;

    if (typeflag === "x") {
      pax = { ...pax, ...parsePaxRecords(data) };
      continue;
    }
    if (typeflag === "g") {
      globalPax = { ...globalPax, ...parsePaxRecords(data) };
      continue;
    }
    if (typeflag === "L") {
      pendingName = readTarString(data, 0, data.length);
      continue;
    }
    if (typeflag === "K") {
      // GNU long link target — only symlinks/hardlinks use it; skip.
      continue;
    }

    const nameField = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fallbackName = prefix ? `${prefix}/${nameField}` : nameField;
    const entryName =
      pax.path || globalPax.path || pendingName || fallbackName;
    pax = {};
    pendingName = "";
    if (!entryName) continue;

    const target = safeTarPath(dest, entryName);
    const mode = readTarNumber(header, 100, 8) & 0o777;
    if (typeflag === "5") {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    if (typeflag === "0" || typeflag === "\0" || typeflag === " ") {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
      if (mode && process.platform !== "win32") {
        try {
          fs.chmodSync(target, mode);
        } catch {
          /* best effort */
        }
      }
      continue;
    }
    // Symlinks / hardlinks / devices are not needed by Harbor plugins and
    // could escape the staging dir — skip them safely.
  }
  globalPax = {};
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

/**
 * Windows "Copy as path" and pasted shell paths arrive wrapped in quotes.
 * Strip matching outer quotes (repeatedly for nested pastes) so a local path
 * is still recognized as a directory / tarball instead of falling through to
 * `npm pack`.
 */
export function normalizePluginSpec(value: unknown): string {
  let trimmed = String(value || "").trim();
  while (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

async function stageSource(
  spec: string,
  staging: string
): Promise<string | undefined> {
  const trimmed = normalizePluginSpec(spec);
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
  const spec = normalizePluginSpec(options.spec);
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
