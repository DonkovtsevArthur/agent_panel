#!/usr/bin/env node
// Gate for the webview panel type-check (docs/ui-ts-module-plan.md, phase 0).
//
// The panel ships as a plain text concatenation of IIFE fragments
// (scripts/build-panel.js -> media/panel.js). A fragment cannot be parsed on its
// own, so the type-check runs against the built bundle and every diagnostic is
// mapped back to the module and line it came from. The mapping is exact — the
// build concatenates verbatim — and is verified here before use.
//
// The point of the gate is the ratchet, not a clean slate: known errors live in
// scripts/panel-type-baseline.txt and are tolerated, anything new fails. Fixes
// shrink the baseline (reported as "fixed"); regenerate it explicitly:
//
//   node scripts/typecheck-panel.js            # gate (npm run lint:media)
//   node scripts/typecheck-panel.js --update   # accept current errors
//   node scripts/typecheck-panel.js --verbose  # print full messages too
//
// Baseline entries are keyed `file(line,col): TSnnnn` — no message text, so a
// TypeScript upgrade that rewords an error cannot break the gate.

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const { MODULES, SRC_DIR, WRAP_PREFIX, build, stripModuleSyntax } = require("./build-panel");

const ROOT = path.join(__dirname, "..");
const TSCONFIG = path.join(ROOT, "media", "tsconfig.json");
// The type-check runs on the concatenating build (scripts/build-panel.js) in a
// side file: diagnostics are mapped back to the module they came from, which
// needs a verbatim concatenation. The shipping bundle (media/panel.js) is the
// esbuild one and is not a concatenation.
const TYPECHECK_BUNDLE = path.join(ROOT, "media", ".typecheck", "panel.js");
const BASELINE = path.join(__dirname, "panel-type-baseline.txt");

const args = new Set(process.argv.slice(2));
const updateBaseline = args.has("--update");
const verbose = args.has("--verbose");

/** 1-based line at which each module starts inside the built bundle. */
function buildLineMap() {
  const map = [];
  let offset = WRAP_PREFIX.length;
  for (const name of MODULES) {
    const stripped = stripModuleSyntax(fs.readFileSync(path.join(SRC_DIR, name), "utf8"));
    map.push({ name, startOffset: offset, source: stripped.text, lineMap: stripped.lineMap });
    offset += stripped.text.length;
  }
  return map;
}

/** Map a 1-based bundle line to `file(line)` source coordinates. */
function locate(lineMap, bundle, line) {
  // Byte offset of the start of `line` in the bundle.
  let offset = 0;
  for (let n = 1; n < line; n++) {
    const next = bundle.indexOf("\n", offset);
    if (next === -1) break;
    offset = next + 1;
  }
  let found = null;
  for (const entry of lineMap) {
    if (offset >= entry.startOffset && offset < entry.startOffset + entry.source.length) {
      found = entry;
      break;
    }
    if (offset === entry.startOffset + entry.source.length && entry === lineMap[lineMap.length - 1]) {
      found = entry;
      break;
    }
  }
  if (!found) {
    // The only content past the last module is the build's closing `})();`.
    return { file: "media/panel.js", line };
  }
  const relPath = `media/src/panel/${found.name}`;
  const strippedLine = bundle.slice(found.startOffset, offset).split("\n").length;
  // The module-syntax shim may have dropped lines, so the emitted line number
  // is not necessarily the line in the file the developer edits.
  const sourceLine = (found.lineMap && found.lineMap[strippedLine - 1]) || strippedLine;
  return { file: relPath, line: sourceLine };
}

/** The source line an entry points at, trimmed — for human-readable output. */
function sourceLineOf(entry) {
  try {
    const line = fs.readFileSync(path.join(ROOT, entry.where.file), "utf8").split("\n")[entry.where.line - 1];
    return (line || "").trim();
  } catch {
    return "";
  }
}

function parseDiagnostics(raw, lineMap, bundle) {
  const entries = [];
  const details = [];
  for (const text of raw.split("\n")) {
    if (!text.trim()) continue;
    const m = /^(.*)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/.exec(text.trim());
    if (!m) {
      // `tsc --pretty false` wraps long messages onto following lines. A
      // non-matching line right after a diagnostic belongs to that message,
      // not to a location-less compiler message.
      if (entries.length) {
        entries[entries.length - 1].message += `\n${text}`;
        continue;
      }
      details.push({ text, key: null });
      continue;
    }
    const [, rawFile, lineText, colText, severity, code, message] = m;
    const isBundle = /(^|[\\/])panel\.js$/.test(rawFile);
    const where = isBundle
      ? locate(lineMap, bundle, Number(lineText))
      : { file: path.relative(ROOT, path.resolve(ROOT, rawFile)).split(path.sep).join("/"), line: Number(lineText) };
    const key = `${where.file}(${where.line},${colText}): ${code}`;
    entries.push({ key, text, where, severity, code, message, inBundle: isBundle });
    details.push({ text, key });
  }
  return { entries, details };
}

function readBaseline() {
  if (!fs.existsSync(BASELINE)) return [];
  return fs
    .readFileSync(BASELINE, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

function writeBaseline(keys) {
  const header = [
    "# Known type errors in the webview panel (media/panel.js -> media/src/panel/*).",
    "# Tolerated by `npm run lint:media`; anything not listed there fails the gate.",
    "# Regenerate with `npm run lint:media:update`. Do not add entries by hand",
    "# without understanding the error — this list is the phase-0 ratchet from",
    "# docs/ui-ts-module-plan.md and must shrink over time, never grow.",
    "#",
    "# Format: file(line,col): TSnnnn  — deliberately message-free, so a TypeScript",
    "# upgrade that rewords an error cannot break the gate.",
    "",
  ];
  const body = [...new Set(keys)].sort();
  fs.writeFileSync(BASELINE, `${header.join("\n")}${body.join("\n")}\n`, "utf8");
  return body.length;
}

function main() {
  // Always type-check a freshly built bundle: stale output would map to the
  // wrong module lines.
  fs.mkdirSync(path.dirname(TYPECHECK_BUNDLE), { recursive: true });
  build(TYPECHECK_BUNDLE);

  const bundle = fs.readFileSync(TYPECHECK_BUNDLE, "utf8");
  const lineMap = buildLineMap();
  for (const entry of lineMap) {
    const at = bundle.slice(entry.startOffset, entry.startOffset + entry.source.length);
    if (at !== entry.source) {
      console.error(
        `typecheck-panel: bundle is not a verbatim concatenation at media/src/panel/${entry.name}; ` +
          `cannot map diagnostics safely. Rebuild with node scripts/build-panel.js.`
      );
      process.exit(2);
    }
  }

  const tscJs = path.join(path.dirname(require.resolve("typescript/package.json")), "lib", "tsc.js");
  const run = spawnSync(process.execPath, [tscJs, "-p", TSCONFIG, "--pretty", "false"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const raw = `${run.stdout || ""}${run.stderr || ""}`;
  const { entries, details } = parseDiagnostics(raw, lineMap, bundle);

  const currentKeys = entries.map((e) => e.key);
  const current = new Set(currentKeys);
  const known = new Set(readBaseline());

  const newErrors = entries.filter((e) => !known.has(e.key));
  const fixed = [...known].filter((k) => !current.has(k));

  if (updateBaseline) {
    const count = writeBaseline(currentKeys);
    console.log(`typecheck-panel: baseline updated — ${count} known error(s) in ${path.relative(ROOT, BASELINE)}`);
    if (entries.length) {
      console.log(`  (${entries.length} diagnostic(s) in the current build)`);
    }
    return;
  }

  const unmapped = details.filter((d) => !d.key);

  console.log(
    `typecheck-panel: ${entries.length} type error(s) in the panel bundle, ` +
      `${known.size} known in baseline, ${newErrors.length} new, ${fixed.length} fixed.`
  );

  if (verbose) {
    for (const d of details) console.log(`  ${d.text}`);
  }

  if (newErrors.length) {
    console.error(`\nNEW type errors (not in ${path.relative(ROOT, BASELINE)}):`);
    for (const e of newErrors) {
      console.error(`  ${e.key}`);
      console.error(`    ${e.message}`);
      const snippet = sourceLineOf(e);
      if (snippet) console.error(`      > ${snippet}`);
    }
    console.error(`\nFix them, or accept them explicitly with: npm run lint:media:update`);
    process.exit(1);
  }

  if (fixed.length) {
    console.log(`\nFixed errors no longer present (baseline is stale, consider: npm run lint:media:update):`);
    for (const k of fixed) console.log(`  ${k}`);
  }

  if (unmapped.length) {
    console.log(`\nCompiler messages without a source location:`);
    for (const d of unmapped) console.log(`  ${d.text}`);
  }

  if (run.status && entries.length === 0 && unmapped.length === 0) {
    console.error(`\ntsc exited with ${run.status} but produced no parseable diagnostics:`);
    console.error(raw.trim());
    process.exit(run.status);
  }
}

main();
