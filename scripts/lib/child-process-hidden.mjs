/**
 * Harbor: `child_process` wrapper for the bundled Pi runtime.
 *
 * `scripts/bundle-pi.js` aliases `child_process` / `node:child_process` imports
 * inside the Pi chunk to this file. On Windows Node gives every console child
 * its own console window unless `windowsHide: true` is passed (the flag defaults
 * to false), so agent tool calls (ripgrep / fd / execCommand) flashed a console
 * window that closed itself. Every spawn-family call here gets `windowsHide:
 * true` unless the caller set the flag explicitly.
 */
import { createRequire } from "node:module";

// createRequire at runtime keeps the real builtin out of the bundle (the alias
// plugin leaves this file alone, and there is no static import to redirect).
const nodeRequire = createRequire(import.meta.url);
const real = nodeRequire("node:child_process");

const kPromisifyCustom = Symbol.for("nodejs.util.promisify.custom");

/**
 * Adds `windowsHide: true` to the options of one spawn-family call
 * (`fn(command[, args][, options][, callback])`). Mutates and returns `callArgs`.
 * Exported for tests.
 */
export function withWindowsHide(callArgs) {
  // Already passed options? (first plain object after the command)
  for (let i = 1; i < callArgs.length; i++) {
    const a = callArgs[i];
    if (a !== null && typeof a === "object" && !Array.isArray(a)) {
      callArgs[i] = { ...a, windowsHide: a.windowsHide ?? true };
      return callArgs;
    }
    if (typeof a === "function") {
      break;
    }
  }
  const options = { windowsHide: true };
  const last = callArgs.length - 1;
  if (callArgs[1] === undefined && callArgs.length > 1) {
    callArgs[1] = options;
  } else if (last >= 1 && callArgs[last] === undefined) {
    callArgs[last] = options;
  } else {
    let at = 1;
    while (at < callArgs.length && typeof callArgs[at] !== "function") {
      at++;
    }
    callArgs.splice(at, 0, options);
  }
  return callArgs;
}

function wrap(name) {
  const original = real[name];
  return function harborChildProcess(...callArgs) {
    return original(...withWindowsHide(callArgs));
  };
}

/**
 * `exec` / `execFile`: Node's own `util.promisify` hook calls the engine's
 * internal function (not the export), so it would skip the wrapper — replace it
 * with one that goes through `wrapped`. Same result shape as Node's hook.
 */
function wrapPromisified(name) {
  const wrapped = wrap(name);
  try {
    Object.defineProperty(wrapped, kPromisifyCustom, {
      configurable: true,
      writable: true,
      value: (...callArgs) =>
        new Promise((resolve, reject) => {
          wrapped(...callArgs, (error, stdout, stderr) => {
            if (error) {
              error.stdout = stdout;
              error.stderr = stderr;
              reject(error);
            } else {
              resolve({ stdout, stderr });
            }
          });
        }),
    });
  } catch {
    // Keep whatever the engine attached; only Windows hiding is affected.
  }
  return wrapped;
}

export const spawn = wrap("spawn");
export const spawnSync = wrap("spawnSync");
export const exec = wrapPromisified("exec");
export const execSync = wrap("execSync");
export const execFile = wrapPromisified("execFile");
export const execFileSync = wrap("execFileSync");
export const fork = wrap("fork");
export const ChildProcess = real.ChildProcess;

export default {
  spawn,
  spawnSync,
  exec,
  execSync,
  execFile,
  execFileSync,
  fork,
  ChildProcess,
};
