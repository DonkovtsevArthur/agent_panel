const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("node:path");

// FR-HYG-02: internal directories must never ship in the public VSIX. The
// release checklist runs `vsce ls` on the built artifact — this guards the
// ignore list itself so a new internal dir cannot slip in unnoticed.
test(".vscodeignore excludes the internal directories", () => {
  const ignore = fs.readFileSync(
    path.join(__dirname, "..", ".vscodeignore"),
    "utf8"
  );
  const lines = ignore.split(/\r?\n/).map((line) => line.trim());
  for (const entry of [
    "landing/**",
    "docs/**",
    ".pi/**",
    "dsh-plugins/**",
    "harbor-plugins/**",
  ]) {
    assert.ok(
      lines.includes(entry),
      `.vscodeignore must list ${entry} (FR-HYG-02)`
    );
  }
});
