const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

// Pure shared core (`packages/harbor-core`), built by `npm run compile` →
// `npm run build:core`. Reflection policy/prompt/verdict live there so both IDE
// shells (VS Code + the JetBrains sidecar bundle) run one implementation.
const {
  REFLECTION_MAX_ROUNDS,
  REFLECTION_MIN_TOOL_CALLS,
  VERDICT_MAX_ISSUES,
  VERDICT_MAX_LEARNINGS,
  buildReflectionPrompt,
  looksLikeReflectionVerdict,
  parseReflectionVerdict,
  reflectionNudge,
  reflectionSummary,
  shouldReflect,
} = require(path.join(
  __dirname,
  "..",
  "packages",
  "harbor-core",
  "dist",
  "reflection.js"
));

const base = {
  userText: "Добавь рефлексию в агента",
  assistantText: "Готово: добавил модуль и тесты.",
  editedPaths: ["src/runtime/piTurnRunner.ts"],
  toolCallCount: 5,
  mode: "agent",
};

test("reflection policy: only real work in Agent mode pays for a check", () => {
  assert.equal(shouldReflect(base), true, "edits in agent mode → reflect");

  // Q&A / trivial turns must stay at exactly one round trip.
  assert.equal(
    shouldReflect({ ...base, editedPaths: [], toolCallCount: 0 }),
    false
  );
  assert.equal(
    shouldReflect({ ...base, editedPaths: [], toolCallCount: 1 }),
    false,
    "a single read is not real work"
  );
  assert.equal(
    shouldReflect({ ...base, editedPaths: [], toolCallCount: REFLECTION_MIN_TOOL_CALLS }),
    true
  );

  // Read-only modes (Plan / Ask) and sub-agent style runs never reflect.
  assert.equal(shouldReflect({ ...base, readonly: true }), false);
  assert.equal(shouldReflect({ ...base, mode: "plan" }), false);
  assert.equal(shouldReflect({ ...base, mode: "ask" }), false);

  // Aborted runs and already-used budgets are not "finished results".
  assert.equal(shouldReflect({ ...base, aborted: true }), false);
  assert.equal(shouldReflect({ ...base, roundsUsed: REFLECTION_MAX_ROUNDS }), false);

  // An empty answer is a failed turn (tool-continue owns it), not a result
  // to self-check — reviewing it would only produce a critique.
  assert.equal(shouldReflect({ ...base, assistantText: "" }), false);
  assert.equal(shouldReflect({ ...base, assistantText: "   \n" }), false);
  assert.equal(shouldReflect({ ...base, assistantText: undefined }), false);
});

test("verdict leak guard: a verdict-shaped reply is never the answer", () => {
  const verdict =
    '{"ok": false, "issues": ["Список версий не собран"], "nextStep": "Повторить npm view", "learnings": ["node не в PATH"]}';
  assert.equal(looksLikeReflectionVerdict(verdict), true);
  assert.equal(looksLikeReflectionVerdict("```json\n" + verdict + "\n```"), true);
  assert.equal(looksLikeReflectionVerdict('{"ok": true}'), true, "bare ok verdict leaks too");
  assert.equal(looksLikeReflectionVerdict('{"ok": 42}'), false, "ok must be bool/string");
  assert.equal(looksLikeReflectionVerdict("Готово: список собран."), false);
  assert.equal(looksLikeReflectionVerdict(""), false);
  assert.equal(looksLikeReflectionVerdict("префикс " + verdict + " суффикс"), false);
  // A normal answer that merely mentions JSON or a package.json snippet passes.
  assert.equal(looksLikeReflectionVerdict('Пример:\n{"name": "harbor"}'), false);
});

test("reflection prompt carries the request, the answer and the changed files", () => {
  const prompt = buildReflectionPrompt(base, "ru");
  assert.match(prompt, /Добавь рефлексию в агента/);
  assert.match(prompt, /Готово: добавил модуль и тесты\./);
  assert.match(prompt, /src\/runtime\/piTurnRunner\.ts/);
  assert.match(prompt, /"ok"/, "asks for a strict JSON verdict");

  const en = buildReflectionPrompt(base, "en");
  assert.match(en, /User request:/);
  assert.match(en, /Self-check/);
});

test("reflection prompt never dumps unbounded text or files", () => {
  const prompt = buildReflectionPrompt(
    {
      userText: "x".repeat(5_000),
      assistantText: "y".repeat(9_000),
      editedPaths: Array.from({ length: 60 }, (_, i) => `src/f${i}.ts`),
    },
    "en"
  );
  assert.ok(prompt.length < 12_000, `prompt must stay bounded, got ${prompt.length}`);
  assert.ok(!prompt.includes("src/f59.ts"), "file list is capped at 20");
});

test("verdict parsing: fenced and bare JSON, and fail-open on garbage", () => {
  const fenced = parseReflectionVerdict(
    'Вот разбор:\n```json\n{"ok": false, "issues": ["нет тестов"], "nextStep": "добавить tests/reflection.test.js", "learnings": ["npm test"]}\n```'
  );
  assert.equal(fenced.ok, false);
  assert.deepEqual(fenced.issues, ["нет тестов"]);
  assert.equal(fenced.nextStep, "добавить tests/reflection.test.js");
  assert.deepEqual(fenced.learnings, ["npm test"]);

  const bare = parseReflectionVerdict('{"ok": true}');
  assert.equal(bare.ok, true);
  assert.deepEqual(bare.issues, []);

  // Garbage / prose-only replies must never cost the user a corrective round.
  for (const junk of ["", "всё хорошо", "null", "[]", '{"issues": ["x"]}', 42, undefined]) {
    assert.equal(parseReflectionVerdict(junk).ok, true, `fail-open for ${JSON.stringify(junk)}`);
  }

  // "not ok" with no defect named is noise, not a signal.
  assert.equal(parseReflectionVerdict('{"ok": false}').ok, true);
});

test("verdict parsing: coerces, clips and caps the payload", () => {
  const verdict = parseReflectionVerdict(
    JSON.stringify({
      ok: "нет",
      issues: ["a", "b", "c", "d", "e"].map((s) => `${s} ${"x".repeat(500)}`),
      nextStep: "z".repeat(900),
      learnings: ["one", "two", "three", "four"],
    })
  );
  assert.equal(verdict.ok, false);
  assert.equal(verdict.issues.length, VERDICT_MAX_ISSUES);
  assert.equal(verdict.learnings.length, VERDICT_MAX_LEARNINGS);
  assert.ok(verdict.issues[0].length <= 240, "issue text is clipped");
  assert.ok(verdict.nextStep.length <= 240, "nextStep is clipped");
});

test("corrective nudge tells the model to fix, not to re-analyse", () => {
  const nudge = reflectionNudge(
    {
      ok: false,
      issues: ["не проверил типы"],
      nextStep: "запустить npm run lint",
      learnings: [],
    },
    "ru"
  );
  assert.match(nudge, /не проверил типы/);
  assert.match(nudge, /запустить npm run lint/);
  assert.match(nudge, /итоговый ответ/);

  const en = reflectionNudge(
    { ok: false, issues: ["tests missing"], nextStep: "run npm test", learnings: [] },
    "en"
  );
  assert.match(en, /tests missing/);
  assert.match(en, /run npm test/);
  assert.match(en, /final answer/);
});

test("summary shape is stable for the panel card", () => {
  assert.deepEqual(
    reflectionSummary({ ok: false, issues: ["a", "b"], nextStep: "", learnings: ["c"] }),
    { ok: false, issueCount: 2, learningCount: 1 }
  );
});
