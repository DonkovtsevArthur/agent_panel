"use strict";
/**
 * Bundles the Pi SDK into one ESM chunk for the extension host.
 *
 * Pi is ESM-only and cannot be require()'d from a CJS extension, so the adapter
 * loads out/pi/pi.mjs with a native import(). esbuild needs a createRequire
 * banner for the CJS dependencies inside Pi (see docs/pi-runtime-spike.md §3.2).
 *
 * Part of `npm run compile` (and therefore of `package`): Pi is the default
 * agent core, so a build without the chunk is a build error, not a warning.
 * `PI_NODE_MODULES` still allows bundling from an external node_modules.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const entry = path.join(__dirname, "pi-entry.mjs");
const outfile = path.join(root, "out", "pi", "pi.mjs");
const childProcessShim = path.join(__dirname, "lib", "child-process-hidden.mjs");

/**
 * Windows: Node gives console children a visible console window unless
 * `windowsHide: true` is passed, so Pi's spawns (ripgrep / fd / execCommand /
 * cross-spawn wrappers) flashed one. Route every `child_process` import inside
 * the Pi chunk through the shim that defaults the flag on.
 */
const hiddenWindowsPlugin = {
  name: "harbor-child-process-hidden",
  setup(build) {
    build.onResolve({ filter: /^(node:)?child_process$/ }, (args) => {
      // The shim loads the real builtin at runtime via createRequire.
      if (args.importer && path.resolve(args.importer) === childProcessShim) {
        return null;
      }
      return { path: childProcessShim };
    });
  },
};

let esbuild;
try {
  esbuild = require("esbuild");
} catch {
  console.error("esbuild не найден: выполните `npm i` в репозитории.");
  process.exit(1);
}

// Pi is a required dependency; PI_NODE_MODULES only relocates node_modules.
const piDepsDir = process.env.PI_NODE_MODULES || path.join(root, "node_modules");
if (!fs.existsSync(path.join(piDepsDir, "@earendil-works", "pi-coding-agent"))) {
  console.error(
    "bundle-pi: пакет @earendil-works/pi-coding-agent не установлен — чанк out/pi/pi.mjs не собран.\n" +
      "Pi — ядро по умолчанию, без него сборка не выпускается. Выполните `npm i` " +
      "(или задайте PI_NODE_MODULES=<node_modules с пакетом>)."
  );
  process.exit(1);
}

async function main() {
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  await esbuild.build({
    entryPoints: [entry],
    nodePaths: [piDepsDir],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile,
    plugins: [hiddenWindowsPlugin],
    banner: {
      js: "import{createRequire as __piCreateRequire}from'node:module';const require=__piCreateRequire(import.meta.url);",
    },
    logLevel: "info",
  });

  // Every child_process import must be the shim's runtime createRequire call.
  const bundled = fs.readFileSync(outfile, "utf8");
  const builtinRefs = bundled.split('"node:child_process"').length - 1;
  const bareRefs = bundled.split('"child_process"').length - 1;
  if (builtinRefs !== 1 || bareRefs !== 0) {
    throw new Error(
      `bundle-pi: контроль windowsHide сломан — в out/pi/pi.mjs осталось ссылок ` +
        `"node:child_process": ${builtinRefs}, "child_process": ${bareRefs} (ожидается 1 и 0). ` +
        `Проверьте плагин harbor-child-process-hidden.`
    );
  }
  console.log(`built ${path.relative(root, outfile)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
