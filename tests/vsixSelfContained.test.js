const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

/**
 * The VSIX ships `out/` + `media/` + `bundled-skills/` (and whatever
 * `.vscodeignore` un-ignores). Everything the extension `require()`s at runtime
 * must therefore be inside the shipped payload — a relative import that leaves
 * it loads fine in the dev tree and then blows up at activation inside the
 * installed extension (exactly what `packages/harbor-core/dist/reflection` did:
 * "Activating extension … failed … Cannot find module").
 *
 * This guard walks every compiled JS file under `out/`, resolves each relative
 * `require()` and asserts the target exists and is shipped.
 */
const root = path.join(__dirname, "..");
const outDir = path.join(root, "out");
const toPosix = (p) => p.split(path.sep).join("/");

/** Compiled files `.vscodeignore` excludes — their requires never run in the VSIX. */
const NOT_SHIPPED = new Set([
  "out/harborSidecar.js",
  "out/sidecarMain.js",
  "out/vscodeHeadlessStub.js",
]);

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      walk(full, acc);
    } else if (entry.name.endsWith(".js")) {
      acc.push(full);
    }
  }
  return acc;
}

/** `.vscodeignore` `!`-lines: the only places outside `out/` that may ship. */
function unIgnoredPrefixes() {
  const ignore = fs.readFileSync(path.join(root, ".vscodeignore"), "utf8");
  return ignore
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("!"))
    .map((line) => line.slice(1).replace(/\/\*\*$/, "").replace(/\/$/, ""));
}

function isShipped(target, outside) {
  const rel = toPosix(path.relative(root, target));
  if (rel.startsWith("out/")) return true;
  return outside.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`));
}

test("every runtime require inside out/ resolves to a shipped file", () => {
  assert.ok(fs.existsSync(outDir), "out/ must be built (npm run compile)");
  const outside = unIgnoredPrefixes();
  const missing = [];
  const unshipped = [];

  for (const file of walk(outDir)) {
    const relFile = toPosix(path.relative(root, file));
    if (NOT_SHIPPED.has(relFile)) continue;
    const source = fs.readFileSync(file, "utf8");
    const requireRe = /require\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
    let match;
    while ((match = requireRe.exec(source))) {
      const spec = match[1];
      const base = path.resolve(path.dirname(file), spec);
      const resolved = [base, `${base}.js`, path.join(base, "index.js")].find((c) =>
        fs.existsSync(c) && fs.statSync(c).isFile()
      );
      if (!resolved) {
        missing.push(`${relFile} → ${spec}`);
        continue;
      }
      if (!isShipped(resolved, outside)) {
        unshipped.push(`${relFile} → ${spec}`);
      }
    }
  }

  assert.deepEqual(
    missing,
    [],
    `relative require() must resolve in the build output:\n  ${missing.join("\n  ")}`
  );
  assert.deepEqual(
    unshipped,
    [],
    `require() leaves the VSIX payload — add the target to .vscodeignore's "!" list ` +
      `or move it under out/:\n  ${unshipped.join("\n  ")}`
  );
});

test(".vscodeignore still ships the shared core build output it relies on", () => {
  const ignore = fs.readFileSync(path.join(root, ".vscodeignore"), "utf8");
  assert.ok(
    ignore.split(/\r?\n/).some((line) => line.trim() === "!packages/harbor-core/dist/"),
    ".vscodeignore must un-ignore packages/harbor-core/dist/ — out/ requires it at runtime"
  );
});
