"use strict";
/**
 * scripts/lib/child-process-hidden.mjs — the `child_process` wrapper baked into
 * out/pi/pi.mjs (see scripts/bundle-pi.js): every spawn-family call must get
 * `windowsHide: true` so console children never flash a window on Windows.
 */
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { promisify } = require("node:util");

const shimUrl = path.join(
  __dirname,
  "..",
  "scripts",
  "lib",
  "child-process-hidden.mjs"
);

test("child-process-hidden: windowsHide merges into existing options", async () => {
  const { withWindowsHide } = await import(shimUrl);
  const args = ["rg", ["-n", "x"], { cwd: "/tmp", stdio: "ignore" }];
  const out = withWindowsHide(args);
  assert.strictEqual(out, args);
  assert.deepStrictEqual(out[2], {
    cwd: "/tmp",
    stdio: "ignore",
    windowsHide: true,
  });
});

test("child-process-hidden: explicit windowsHide is kept", async () => {
  const { withWindowsHide } = await import(shimUrl);
  const args = ["node", ["-v"], { windowsHide: false }];
  withWindowsHide(args);
  assert.strictEqual(args[2].windowsHide, false);
});

test("child-process-hidden: options inserted before the callback", async () => {
  const { withWindowsHide } = await import(shimUrl);
  const cb = () => {};
  const execArgs = ["node -v", cb];
  withWindowsHide(execArgs);
  assert.deepStrictEqual(execArgs[1], { windowsHide: true });
  assert.strictEqual(execArgs[2], cb);

  const execFileArgs = ["node", ["-v"], cb];
  withWindowsHide(execFileArgs);
  assert.deepStrictEqual(execFileArgs[2], { windowsHide: true });
  assert.strictEqual(execFileArgs[3], cb);
});

test("child-process-hidden: no options object → options appended", async () => {
  const { withWindowsHide } = await import(shimUrl);
  const args = ["node", ["-v"]];
  withWindowsHide(args);
  assert.deepStrictEqual(args, ["node", ["-v"], { windowsHide: true }]);
});

test("child-process-hidden: undefined args/options slots stay valid", async () => {
  const { withWindowsHide } = await import(shimUrl);
  // spawn(command, undefined, options) — options merge in place.
  const withUndefinedArgs = ["node", undefined, { stdio: "ignore" }];
  withWindowsHide(withUndefinedArgs);
  assert.deepStrictEqual(withUndefinedArgs, [
    "node",
    undefined,
    { stdio: "ignore", windowsHide: true },
  ]);

  // spawn(command, args, undefined) — the empty slot becomes the options.
  const withTrailingUndefined = ["node", ["-v"], undefined];
  withWindowsHide(withTrailingUndefined);
  assert.deepStrictEqual(withTrailingUndefined, [
    "node",
    ["-v"],
    { windowsHide: true },
  ]);
});

test("child-process-hidden: spawn / execFile run through the wrapper", async () => {
  const shim = await import(shimUrl);
  const code = await new Promise((resolve, reject) => {
    const child = shim.spawn(process.execPath, ["-e", "process.exit(0)"]);
    child.on("error", reject);
    child.on("close", resolve);
  });
  assert.strictEqual(code, 0);

  const execFileAsync = promisify(shim.execFile);
  const { stdout, stderr } = await execFileAsync(process.execPath, [
    "-e",
    "console.log('ok')",
  ]);
  assert.strictEqual(stdout.trim(), "ok");
  assert.strictEqual(stderr, "");
});

test("child-process-hidden: promisified exec keeps { stdout, stderr }", async () => {
  const shim = await import(shimUrl);
  const execAsync = promisify(shim.exec);
  const { stdout, stderr } = await execAsync(
    `"${process.execPath}" -e "console.error('e');console.log('o')"`
  );
  assert.strictEqual(stdout.trim(), "o");
  assert.strictEqual(stderr.trim(), "e");
});
