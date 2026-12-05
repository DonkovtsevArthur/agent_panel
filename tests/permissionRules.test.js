const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "out");
const {
  PERMISSION_RULES_VERSION,
  ANY_TOOL,
  validatePermissionRulesFile,
  globToRegExp,
  getPrimaryInput,
  evaluateRules,
  loadEffectiveRules,
  decidePermissionRule,
  clearRulesCache,
} = require(path.join(OUT, "permissionRules.js"));

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function workspaceFile(cwd) {
  return path.join(cwd, ".harbor", "permissions.json");
}

function writeRules(filePath, rules) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ version: 1, rules }));
}

// ---------------------------------------------------------------------------
// 1. Валидация
// ---------------------------------------------------------------------------

test("валидация: корректный файл проходит", () => {
  const file = validatePermissionRulesFile({
    version: 1,
    rules: [
      { action: "allow", tool: "bash", match: "ls *" },
      { action: "deny", tool: "*" },
    ],
  });
  assert.equal(file.version, PERMISSION_RULES_VERSION);
  assert.equal(file.rules.length, 2);
  assert.deepEqual(file.rules[0], {
    action: "allow",
    tool: "bash",
    match: "ls *",
  });
  assert.deepEqual(file.rules[1], { action: "deny", tool: ANY_TOOL });
  assert.deepEqual(validatePermissionRulesFile({ version: 1, rules: [] }), {
    version: 1,
    rules: [],
  });
});

test("валидация: не-объект / массив бросает", () => {
  for (const bad of [null, undefined, 5, "rules", [], [{ action: "deny" }]]) {
    assert.throws(() => validatePermissionRulesFile(bad), /JSON object/);
  }
});

test("валидация: неизвестный ключ верхнего уровня бросает", () => {
  assert.throws(
    () => validatePermissionRulesFile({ version: 1, rules: [], extra: 1 }),
    /unknown key "extra"/
  );
});

test("валидация: неизвестный ключ правила бросает", () => {
  assert.throws(
    () =>
      validatePermissionRulesFile({
        version: 1,
        rules: [{ action: "deny", tool: "bash", extra: true }],
      }),
    /unknown key "extra"/
  );
});

test("валидация: version mismatch бросает", () => {
  assert.throws(
    () => validatePermissionRulesFile({ version: 2, rules: [] }),
    /unsupported permission rules version/
  );
  assert.throws(
    () => validatePermissionRulesFile({ rules: [] }),
    /unsupported permission rules version/
  );
});

test("валидация: rules не массив бросает", () => {
  assert.throws(
    () => validatePermissionRulesFile({ version: 1, rules: "nope" }),
    /"rules" must be an array/
  );
});

test("валидация: bad action бросает", () => {
  assert.throws(
    () =>
      validatePermissionRulesFile({
        version: 1,
        rules: [{ action: "maybe", tool: "bash" }],
      }),
    /action must be "allow" or "deny"/
  );
});

test("валидация: пустой / не-строковый tool бросает", () => {
  assert.throws(
    () => validatePermissionRulesFile({ version: 1, rules: [{ action: "deny", tool: "" }] }),
    /tool must be a non-empty string/
  );
  assert.throws(
    () => validatePermissionRulesFile({ version: 1, rules: [{ action: "deny", tool: 7 }] }),
    /tool must be a non-empty string/
  );
});

test("валидация: match не строка бросает", () => {
  assert.throws(
    () =>
      validatePermissionRulesFile({
        version: 1,
        rules: [{ action: "deny", tool: "bash", match: 5 }],
      }),
    /match must be a string/
  );
});

// ---------------------------------------------------------------------------
// 2. globToRegExp
// ---------------------------------------------------------------------------

test("globToRegExp: * матчит всё, включая перевод строки", () => {
  assert.equal(globToRegExp("*", false).test("rm -rf /"), true);
  assert.equal(globToRegExp("*", false).test("first line\nsecond line"), true);
  assert.equal(globToRegExp("a*b", false).test("a\nb"), true);
  assert.equal(globToRegExp("a**b", false).test("a\nb"), true);
});

test("globToRegExp: ? — ровно один символ", () => {
  assert.equal(globToRegExp("a?c", false).test("abc"), true);
  assert.equal(globToRegExp("a?c", false).test("ac"), false);
  assert.equal(globToRegExp("a?c", false).test("abbc"), false);
});

test("globToRegExp: точка и метасимволы литеральны", () => {
  assert.equal(globToRegExp("a.c", false).test("a.c"), true);
  assert.equal(globToRegExp("a.c", false).test("abc"), false);
  assert.equal(globToRegExp("a+b(c)[d]{e}^f$g|h\\i", false).test("a+b(c)[d]{e}^f$g|h\\i"), true);
  assert.equal(globToRegExp("a+b", false).test("aab"), false);
});

test("globToRegExp: якорёность", () => {
  assert.equal(globToRegExp("abc", false).test("abc"), true);
  assert.equal(globToRegExp("abc", false).test("xabc"), false);
  assert.equal(globToRegExp("abc", false).test("abcx"), false);
});

// ---------------------------------------------------------------------------
// 3. getPrimaryInput
// ---------------------------------------------------------------------------

test("getPrimaryInput: bash/powershell command → command", () => {
  assert.deepEqual(getPrimaryInput("bash", { command: "ls -la" }), {
    value: "ls -la",
    kind: "command",
  });
  assert.deepEqual(getPrimaryInput("powershell", { command: "Get-Item x" }), {
    value: "Get-Item x",
    kind: "command",
  });
});

test("getPrimaryInput: path → path", () => {
  assert.deepEqual(getPrimaryInput("write", { path: "src/a.ts" }), {
    value: "src/a.ts",
    kind: "path",
  });
  // bash без command, но с path — тоже path.
  assert.deepEqual(getPrimaryInput("bash", { path: "src/a.ts" }), {
    value: "src/a.ts",
    kind: "path",
  });
});

test("getPrimaryInput: прочее → json", () => {
  assert.deepEqual(getPrimaryInput("mcp_tool", { foo: 1 }), {
    value: JSON.stringify({ foo: 1 }),
    kind: "json",
  });
  assert.deepEqual(getPrimaryInput("bash", undefined), {
    value: "null",
    kind: "json",
  });
});

// ---------------------------------------------------------------------------
// 4. evaluateRules
// ---------------------------------------------------------------------------

test("evaluateRules: deny побеждает allow независимо от порядка", () => {
  const allow = { action: "allow", tool: "bash", match: "rm *" };
  const deny = { action: "deny", tool: "bash", match: "rm *" };
  for (const rules of [[allow, deny], [deny, allow]]) {
    const result = evaluateRules(rules, "bash", { command: "rm -rf /" }, "linux");
    assert.equal(result.decision, "deny");
    assert.equal(result.rule, deny);
  }
});

test("evaluateRules: tool \"*\" матчит любой инструмент", () => {
  const rules = [{ action: "deny", tool: "*" }];
  assert.equal(evaluateRules(rules, "mcp_foo", { a: 1 }, "linux").decision, "deny");
  assert.equal(evaluateRules(rules, "bash", {}, "linux").decision, "deny");
});

test("evaluateRules: правило с match не срабатывает без совпадения", () => {
  const rules = [{ action: "deny", tool: "bash", match: "rm *" }];
  assert.equal(evaluateRules(rules, "bash", { command: "ls" }, "linux").decision, "default");
  // tool совпал, match — нет; и tool не совпал вовсе.
  assert.equal(evaluateRules(rules, "write", { command: "rm x" }, "linux").decision, "default");
});

test("evaluateRules: path-глоб регистронезависим на darwin, чувствителен на linux", () => {
  const rules = [{ action: "deny", tool: "write", match: "*.env" }];
  const input = { path: "SECRETS.ENV" };
  assert.equal(evaluateRules(rules, "write", input, "darwin").decision, "deny");
  assert.equal(evaluateRules(rules, "write", input, "win32").decision, "deny");
  assert.equal(evaluateRules(rules, "write", input, "linux").decision, "default");
  // Command-матчинг остаётся регистрозависимым даже на darwin.
  const cmdRules = [{ action: "deny", tool: "bash", match: "RM *" }];
  assert.equal(evaluateRules(cmdRules, "bash", { command: "rm x" }, "darwin").decision, "default");
});

test("evaluateRules: \\ нормализуется в / для path", () => {
  const rules = [{ action: "deny", tool: "write", match: "src/*.ts" }];
  assert.equal(
    evaluateRules(rules, "write", { path: "src\\file.ts" }, "linux").decision,
    "deny"
  );
  const backslashPattern = [{ action: "deny", tool: "write", match: "src\\*.ts" }];
  assert.equal(
    evaluateRules(backslashPattern, "write", { path: "src/file.ts" }, "linux").decision,
    "deny"
  );
});

// ---------------------------------------------------------------------------
// 5. loadEffectiveRules
// ---------------------------------------------------------------------------

test("loadEffectiveRules: workspace allow действует только при trust", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  writeRules(workspaceFile(ws), [{ action: "allow", tool: "bash", match: "ls *" }]);

  const trusted = loadEffectiveRules(ws, null, { workspaceTrusted: true });
  assert.equal(trusted.rules.length, 1);
  assert.equal(trusted.source, "workspace");
  assert.equal(trusted.error, undefined);

  const untrusted = loadEffectiveRules(ws, null, { workspaceTrusted: false });
  assert.deepEqual(untrusted.rules, []);
  assert.equal(untrusted.source, "none");
  assert.equal(untrusted.error, undefined);
});

test("loadEffectiveRules: workspace deny действует и без trust", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  writeRules(workspaceFile(ws), [
    { action: "deny", tool: "bash", match: "rm *" },
    { action: "allow", tool: "bash", match: "ls *" },
  ]);

  const untrusted = loadEffectiveRules(ws, null, { workspaceTrusted: false });
  assert.equal(untrusted.rules.length, 1);
  assert.equal(untrusted.rules[0].action, "deny");
  assert.equal(untrusted.source, "workspace");
});

test("deny из workspace побеждает allow из глобального файла", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  const globalDir = tmpDir("harbor-permrules-gl-");
  const globalFile = path.join(globalDir, "permissions.json");
  writeRules(workspaceFile(ws), [{ action: "deny", tool: "bash", match: "rm *" }]);
  writeRules(globalFile, [{ action: "allow", tool: "bash" }]);

  const effective = loadEffectiveRules(ws, globalFile, { workspaceTrusted: true });
  assert.equal(effective.rules.length, 2);
  assert.equal(effective.source, "workspace");

  const decision = decidePermissionRule("bash", { command: "rm -rf /" }, {
    cwd: ws,
    globalPath: globalFile,
    workspaceTrusted: true,
    platform: "linux",
  });
  assert.equal(decision.action, "deny");
});

test("loadEffectiveRules: отсутствие файлов → {rules: [], source: \"none\"}", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  const missingGlobal = path.join(tmpDir("harbor-permrules-gl-"), "permissions.json");
  const effective = loadEffectiveRules(ws, missingGlobal);
  assert.deepEqual(effective, { rules: [], source: "none" });
});

test("loadEffectiveRules: битый файл → rules: [] + error (не throw)", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  const file = workspaceFile(ws);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "{oops");

  const effective = loadEffectiveRules(ws, null, { workspaceTrusted: true });
  assert.deepEqual(effective.rules, []);
  assert.equal(typeof effective.error, "string");
  assert.ok(effective.error.length > 0);
});

test("loadEffectiveRules: файл с невалидной схемой → rules: [] + error", () => {
  clearRulesCache();
  const globalDir = tmpDir("harbor-permrules-gl-");
  const globalFile = path.join(globalDir, "permissions.json");
  fs.writeFileSync(globalFile, JSON.stringify({ version: 1, rules: "nope" }));

  const effective = loadEffectiveRules(null, globalFile);
  assert.deepEqual(effective.rules, []);
  assert.match(effective.error, /"rules" must be an array/);
});

// ---------------------------------------------------------------------------
// 6. mtime-reload
// ---------------------------------------------------------------------------

test("mtime-reload: смена mtime перечитывает файл без clearRulesCache", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  const file = workspaceFile(ws);
  writeRules(file, [{ action: "deny", tool: "bash", match: "rm *" }]);

  const opts = { cwd: ws, globalPath: null, platform: "linux" };
  assert.deepEqual(decidePermissionRule("bash", { command: "ls" }, opts), {
    action: "prompt",
  });

  // Перезаписываем с другими правилами и ЯВНО сдвигаем mtime (+2 сек),
  // иначе mtimeMs может не измениться и тест зафлакает.
  writeRules(file, [{ action: "deny", tool: "bash" }]);
  const later = new Date(Date.now() + 2000);
  fs.utimesSync(file, later, later);

  assert.deepEqual(decidePermissionRule("bash", { command: "ls" }, opts), {
    action: "deny",
    reason: "Blocked by permission rule: deny bash",
  });
});

// ---------------------------------------------------------------------------
// 7. decidePermissionRule
// ---------------------------------------------------------------------------

test("decidePermissionRule: deny → action deny + ожидаемая reason", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  writeRules(workspaceFile(ws), [
    { action: "deny", tool: "bash", match: "rm *" },
    { action: "deny", tool: "powershell" },
  ]);

  assert.deepEqual(
    decidePermissionRule("bash", { command: "rm -rf /" }, {
      cwd: ws,
      globalPath: null,
      platform: "linux",
    }),
    {
      action: "deny",
      reason: "Blocked by permission rule: deny bash rm *",
    }
  );
  // Без match — reason без суффикса.
  assert.deepEqual(
    decidePermissionRule("powershell", { command: "Get-Item" }, {
      cwd: ws,
      globalPath: null,
      platform: "linux",
    }),
    {
      action: "deny",
      reason: "Blocked by permission rule: deny powershell",
    }
  );
});

test("decidePermissionRule: allow → action allow", () => {
  clearRulesCache();
  const ws = tmpDir("harbor-permrules-ws-");
  writeRules(workspaceFile(ws), [{ action: "allow", tool: "bash", match: "ls *" }]);

  assert.deepEqual(
    decidePermissionRule("bash", { command: "ls -la" }, {
      cwd: ws,
      globalPath: null,
      workspaceTrusted: true,
      platform: "linux",
    }),
    { action: "allow" }
  );
  // Без trust workspace-allow игнорируется → prompt.
  assert.deepEqual(
    decidePermissionRule("bash", { command: "ls -la" }, {
      cwd: ws,
      globalPath: null,
      workspaceTrusted: false,
      platform: "linux",
    }),
    { action: "prompt" }
  );
});

test("decidePermissionRule: нет правил → prompt", () => {
  clearRulesCache();
  assert.deepEqual(
    decidePermissionRule("bash", { command: "ls" }, {
      cwd: null,
      globalPath: null,
      platform: "linux",
    }),
    { action: "prompt" }
  );
});
