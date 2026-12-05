const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Guard against Cline leftovers creeping back in: the runtime was hard-cut to
// Pi (no `agentPanel.runtime` switch, no src/cline*.ts, no vendor/cline fork),
// so any new `cline` occurrence in the live code roots is a regression unless
// it is a documented exception below.
//
// Matching notes — the pattern is intentionally not a plain /cline/i:
//  * `(?<![a-z])cline|CLINE` skips English words that merely contain the
//    substring (`declined`, `decline` in tlsPolicy/piTools/promptSuggestion)
//    and camelCase identifiers like `toolMetricLines` (i18n key: "cLines");
//  * `(?<![A-Z])Cline` still catches standalone `Cline`, `@cline/sdk`,
//    `clineBundle`, `.clinerules`, `CLINE_DIR` and camelCase embeds such as
//    `figmaClineTurn`.
// Docs (docs/, AGENTS.md, README.md, CHANGELOG.md, THIRD-PARTY-NOTICES) are
// allowed to mention Cline historically, and vendor/, node_modules/, out/,
// figma/share/, figma/dist/, jetbrains/build/, .harbor/ are out of scope
// (deleted, generated, or historical snapshots).
const CLINE_RE = /(?<![a-z])(?:cline|CLINE)|(?<![A-Z])Cline/;

// Live code roots to scan (repository-relative).
const ROOTS = [
  "src",
  "media/src",
  "scripts",
  "jetbrains/src",
  "figma/src",
  "tests",
  // packages/*/src — resolve the glob at runtime.
  ...fs
    .readdirSync(path.join(__dirname, "..", "packages"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join("packages", e.name, "src")),
];

const TEXT_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".json", ".kt", ".kts", ".xml", ".html", ".css", ".md", ".sh",
]);
const SKIP_DIRS = new Set(["node_modules", ".git"]);

// Deliberate exceptions: root-relative path → why the occurrence is allowed.
const ALLOW = new Map([
  [
    "src/workspaceRules.ts",
    "legacy user-owned paths that must keep working: `.cline`, `.clinerules`, " +
      "`~/Documents/Cline/Rules`, env `CLINE_DIR`",
  ],
  [
    "tests/workspaceRules.test.js",
    "tests exactly those legacy paths (same reason as src/workspaceRules.ts)",
  ],
  [
    "src/config.ts",
    "comment enumerates the skill trees that are NOT auto-scanned (`.cline`)",
  ],
  [
    "src/harborSkills.ts",
    "comment enumerates the skill trees that are NOT auto-scanned (`.cline`)",
  ],
  [
    "tests/runtimeDefault.test.js",
    "asserts a stale `runtime: \"cline\"` setting is ignored (maps to pi)",
  ],
  [
    "tests/contextBreakdown.test.js",
    "fixture label `.clinerules/style.md` for the context popover breakdown",
  ],
  [
    "tests/noClineReferences.test.js",
    "this guard itself — the regex literal, the allowlist and the comments",
  ],
]);

function walk(relDir, repoRoot, out) {
  const abs = path.join(repoRoot, relDir);
  let entries;
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const rel = path.join(relDir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(rel, repoRoot, out);
    } else if (entry.isFile() && TEXT_EXT.has(path.extname(entry.name))) {
      out.push(rel);
    }
  }
}

test("no Cline references outside the documented allowlist", () => {
  const repoRoot = path.join(__dirname, "..");
  const files = [];
  for (const root of ROOTS) walk(root, repoRoot, files);

  const violations = [];
  for (const rel of files) {
    if (ALLOW.has(rel)) continue;
    const lines = fs.readFileSync(path.join(repoRoot, rel), "utf8").split("\n");
    lines.forEach((line, i) => {
      if (CLINE_RE.test(line)) {
        violations.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      }
    });
  }
  assert.deepEqual(
    violations,
    [],
    `unexpected Cline references (fix the code or document the exception ` +
      `in the ALLOW map):\n${violations.join("\n")}`
  );
});

test("allowlist stays in sync with the repository", () => {
  const repoRoot = path.join(__dirname, "..");
  for (const rel of ALLOW.keys()) {
    assert.ok(
      fs.existsSync(path.join(repoRoot, rel)),
      `stale allowlist entry — file no longer exists: ${rel}`
    );
  }
});
