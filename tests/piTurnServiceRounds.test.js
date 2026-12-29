/**
 * Service rounds of the Pi turn runner: the guarded nudge / reflection rounds
 * that run AFTER the answer has already streamed (P0, bug 2026-12-29).
 *
 * Contract under test: a failure inside a service round never rethrows and
 * never loses the finished answer — the turn finalizes (exactly one
 * `onAssistant`) with the pre-round text.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  describeError,
  finalizeAssistantAnswer,
  runGuardedReflection,
  safeServiceRound,
} = require(path.join(__dirname, "..", "out", "runtime", "piServiceRounds.js"));

const REFLECTION_INPUT = {
  userText: "почини тесты",
  assistantText: "Исходный ответ",
  editedPaths: ["src/a.ts"],
  toolCallCount: 3,
  mode: "agent",
  readonly: false,
  aborted: false,
};

const VERDICT_OK = '{"ok": true, "issues": [], "learnings": ["тесты гоняются через npm test"]}';
const VERDICT_BAD =
  '{"ok": false, "issues": ["нет ссылки на файл"], "nextStep": "добавить путь"}';

/** Fixture mirroring the reflection wiring of `runPiAgentTurn`. */
function reflectionFixture(runRound) {
  const state = {
    roundText: "Исходный ответ",
    roundTexts: ["Исходный ответ"],
    prompts: [],
    steps: [],
    learnings: [],
  };
  return {
    state,
    options: {
      stepId: "reflection-1",
      lang: "ru",
      input: REFLECTION_INPUT,
      runRound: (prompt) => {
        state.prompts.push(prompt);
        return runRound(prompt, state);
      },
      currentRoundText: () => state.roundText,
      roundTexts: state.roundTexts,
      onStep: (event) => state.steps.push(event),
      onLearning: (learning) => state.learnings.push(learning),
    },
  };
}

/** The turn finale exactly as `runPiAgentTurn` calls it. */
function finalize(state, calls) {
  return finalizeAssistantAnswer({
    roundTexts: state.roundTexts,
    reasoning: "рассуждение",
    history: [{ role: "user", content: "старое" }],
    userText: "почини тесты",
    onAssistant: (text, meta) => calls.push({ text, meta }),
  });
}

test("safeServiceRound returns the produced text on success", async () => {
  let catches = 0;
  const outcome = await safeServiceRound(() => "готовый текст", {
    fallbackText: "фолбэк",
    onCatch: () => {
      catches += 1;
    },
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.text, "готовый текст");
  assert.equal(outcome.error, undefined);
  assert.equal(catches, 0);
});

test("safeServiceRound maps a void round to empty text", async () => {
  const outcome = await safeServiceRound(async () => undefined, {
    fallbackText: "фолбэк",
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.text, "");
});

test("safeServiceRound never rethrows: exception → fallback text and onCatch", async () => {
  let caught;
  let catches = 0;
  const boom = new Error("сеть упала");
  const outcome = await safeServiceRound(
    () => {
      throw boom;
    },
    {
      fallbackText: "текст до раунда",
      onCatch: (error) => {
        catches += 1;
        caught = error;
      },
    }
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.text, "текст до раунда");
  assert.equal(outcome.error, boom);
  assert.equal(catches, 1);
  assert.equal(caught, boom);
});

test("safeServiceRound survives an onCatch that itself throws", async () => {
  const outcome = await safeServiceRound(
    async () => {
      throw new Error("boom");
    },
    {
      fallbackText: "фолбэк",
      onCatch: () => {
        throw new Error("логгер тоже упал");
      },
    }
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.text, "фолбэк");
});

test("describeError renders errors and junk alike", () => {
  assert.equal(describeError(new Error("boom")), "boom");
  assert.equal(describeError("строка"), "строка");
  assert.equal(describeError(undefined), "");
});

test("reflection: a clean verdict keeps the answer and stores learnings", async () => {
  const { state, options } = reflectionFixture((_prompt, s) => {
    s.roundText = VERDICT_OK;
  });
  const result = await runGuardedReflection(options);
  assert.equal(result.outcome, "checked");
  assert.equal(result.verdict.ok, true);
  // One critique round only — no corrective round for a clean verdict.
  assert.equal(state.prompts.length, 1);
  assert.deepEqual(state.learnings, ["тесты гоняются через npm test"]);
  assert.equal(state.steps.length, 2);
  assert.equal(state.steps[0].status, "running");
  assert.equal(state.steps[1].status, "done");
  assert.deepEqual(state.roundTexts, ["Исходный ответ"]);
});

test("reflection: a bad verdict runs one corrective round that replaces the answer", async () => {
  const { state, options } = reflectionFixture((_prompt, s) => {
    s.roundText = s.prompts.length === 1 ? VERDICT_BAD : "Исправленный ответ";
  });
  const result = await runGuardedReflection(options);
  assert.equal(result.outcome, "fixed");
  assert.equal(state.prompts.length, 2);
  assert.deepEqual(state.roundTexts, ["Исправленный ответ"]);
  assert.equal(state.steps[1].status, "error");
});

test("reflection: a corrective round answering with the verdict JSON never replaces the answer", async () => {
  const { state, options } = reflectionFixture((_prompt, s) => {
    s.roundText = s.prompts.length === 1 ? VERDICT_BAD : VERDICT_BAD;
  });
  const result = await runGuardedReflection(options);
  assert.equal(result.outcome, "fixed");
  assert.deepEqual(state.roundTexts, ["Исходный ответ"]);
});

// P0 scenario: the corrective round throws mid-flight → the turn must end
// successfully with the ORIGINAL answer and exactly one `onAssistant`.
test("reflection: a thrown corrective round keeps the original answer (one finalize)", async () => {
  const { state, options } = reflectionFixture((_prompt, s) => {
    if (s.prompts.length === 1) {
      s.roundText = VERDICT_BAD;
      return;
    }
    throw new Error("Pi internals exploded");
  });
  const result = await runGuardedReflection(options);
  assert.equal(result.outcome, "fix-failed");
  // The pre-round text is untouched…
  assert.deepEqual(state.roundTexts, ["Исходный ответ"]);
  // …and the panel saw the failure (the verdict card is already "error"; the
  // last card reports the failed fix round).
  const failed = state.steps.filter((step) => step.status === "error");
  assert.equal(state.steps.length, 3);
  assert.equal(failed.length, 2);
  assert.match(failed[failed.length - 1].text, /Исправление не удалось/);

  const calls = [];
  const history = finalize(state, calls);
  assert.equal(calls.length, 1, "ровно один финализирующий вызов");
  assert.equal(calls[0].text, "Исходный ответ");
  assert.deepEqual(calls[0].meta, { reasoning: "рассуждение" });
  assert.equal(history.length, 3);
  assert.equal(history[2].content, "Исходный ответ");
  assert.equal(history[2].reasoning_content, "рассуждение");
});

// P0 scenario: even the self-check round itself failing is fail-open — verdict
// «ok», no corrective round, the finished answer finalizes unchanged.
test("reflection: a thrown critique round fails open and skips the fix round", async () => {
  const { state, options } = reflectionFixture(() => {
    throw new Error("сеть упала");
  });
  const result = await runGuardedReflection(options);
  assert.equal(result.outcome, "critique-failed");
  assert.equal(result.verdict, undefined);
  // Fail-open: exactly one round tried, the corrective round is skipped.
  assert.equal(state.prompts.length, 1);
  assert.deepEqual(state.roundTexts, ["Исходный ответ"]);
  const failed = state.steps.filter((step) => step.status === "error");
  assert.equal(failed.length, 1);
  assert.match(failed[0].text, /Самопроверка не удалась/);

  const calls = [];
  finalize(state, calls);
  assert.equal(calls.length, 1, "ровно один финализирующий вызов");
  assert.equal(calls[0].text, "Исходный ответ");
});

test("finalizeAssistantAnswer joins the round blocks and calls onAssistant once", () => {
  const calls = [];
  const history = finalizeAssistantAnswer({
    roundTexts: ["преамбула", "", "итог"],
    history: [],
    userText: "запрос",
    onAssistant: (text, meta) => calls.push({ text, meta }),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, "преамбула\n\nитог");
  assert.equal(calls[0].meta, undefined);
  assert.deepEqual(
    history.map((message) => message.role),
    ["user", "assistant"]
  );
  assert.equal(history[1].content, "преамбула\n\nитог");
  assert.equal("reasoning_content" in history[1], false);
});
