const test = require("node:test");
const assert = require("node:assert/strict");

const {
  HARBOR_COMPACTION_WINDOW_RATIO,
  PI_COMPACTION_KEEP_RECENT_TOKENS,
  harborCompactionInputBudget,
  harborCompactionTriggerTokens,
  harborPiCompactionSettings,
} = require("../out/compactionBudget.js");

const autoCompact = { enabled: true, thresholdTokens: 0 };

test("Pi trigger matches Harbor's 75% window ratio", () => {
  const window = 1_048_576;
  const trigger = harborCompactionTriggerTokens(window, autoCompact);
  assert.equal(trigger, Math.floor(window * HARBOR_COMPACTION_WINDOW_RATIO));

  // Pi compacts at `contextTokens > contextWindow - reserveTokens` — the
  // reserve must place the trigger exactly where Harbor wants it.
  const settings = harborPiCompactionSettings(window, autoCompact);
  assert.equal(window - settings.reserveTokens, trigger);
  assert.equal(settings.enabled, true);
  assert.equal(settings.keepRecentTokens, PI_COMPACTION_KEEP_RECENT_TOKENS);
});

test("thresholdTokens caps the Pi trigger like the Cline budget", () => {
  const window = 1_048_576;
  const capped = { enabled: true, thresholdTokens: 300_000 };
  assert.equal(harborCompactionTriggerTokens(window, capped), 300_000);

  const settings = harborPiCompactionSettings(window, capped);
  assert.equal(window - settings.reserveTokens, 300_000);
});

test("auto-compact off disables Pi compaction instead of moving the trigger", () => {
  const settings = harborPiCompactionSettings(200_000, {
    enabled: false,
    thresholdTokens: 0,
  });
  assert.equal(settings.enabled, false);
});

test("unknown window keeps compaction off", () => {
  const settings = harborPiCompactionSettings(0, autoCompact);
  assert.equal(settings.enabled, false);
  assert.equal(settings.reserveTokens, 0);
});

test("keepRecentTokens is overridable and floored", () => {
  const settings = harborPiCompactionSettings(100_000, autoCompact, 4096.7);
  assert.equal(settings.keepRecentTokens, 4096);
});

test("the Cline budget is unchanged (90% of it = Harbor trigger)", () => {
  const window = 1_048_576;
  const budget = harborCompactionInputBudget(window, autoCompact);
  assert.equal(
    Math.floor(budget * 0.9),
    harborCompactionTriggerTokens(window, autoCompact)
  );
});
