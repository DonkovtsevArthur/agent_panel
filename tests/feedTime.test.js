// Behavioral tests for feed time separators and long-bubble collapsing.
//
// Pure predicates and date helpers live in media/src/panel/lib/feed-time.js and
// are require()-able directly, so the separator/collapse rules can be asserted
// instead of grepped out of the bundle (docs/ui-ts-module-plan.md, phase 2).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  FEED_LONG_USER_LINES,
  FEED_LONG_USER_CHARS,
  FEED_TIME_GAP_MS,
  feedDayStart,
  feedDayKind,
  shouldInsertTimeSeparator,
  shouldCollapseLongUser,
} = require("../media/src/panel/lib/feed-time.js");

const root = path.resolve(__dirname, "..");
const { bundleText } = require("./helpers/bundle-text");
const panel = bundleText(fs.readFileSync(path.join(root, "media/panel.js"), "utf8"));
const build = fs.readFileSync(path.join(root, "scripts/build-panel.js"), "utf8");

// Fixed local instants (mid-January — away from DST transitions, so a calendar
// day is exactly 24h and the expectations below hold in any timezone).
const NOW = new Date(2026, 0, 15, 15, 30).getTime();
const TODAY_MORNING = new Date(2026, 0, 15, 9, 0).getTime();
const YESTERDAY_LATE = new Date(2026, 0, 14, 22, 0).getTime();
const THREE_DAYS_AGO = new Date(2026, 0, 12, 12, 0).getTime();
const TOMORROW = new Date(2026, 0, 16, 8, 0).getTime();

test("feed-time module is part of the panel bundle", () => {
  assert.match(build, /"lib\/feed-time\.js"/);
  for (const fn of ["feedDayStart", "feedDayKind", "shouldInsertTimeSeparator"]) {
    assert.match(panel, new RegExp(`function ${fn}\\d*\\(`));
  }
});

// --------------------------------------------------------------- feedDayStart

test("feedDayStart normalizes to the local midnight of the day", () => {
  const expected = new Date(2026, 0, 15).getTime();
  assert.equal(feedDayStart(TODAY_MORNING), expected);
  assert.equal(feedDayStart(NOW), expected);
  // One millisecond before midnight belongs to the previous day.
  assert.equal(
    feedDayStart(expected - 1),
    new Date(2026, 0, 14).getTime()
  );
});

test("feedDayStart of a midnight is that same midnight", () => {
  const midnight = new Date(2026, 0, 15).getTime();
  assert.equal(feedDayStart(midnight), midnight);
});

// --------------------------------------------------------------- feedDayKind

test("feedDayKind calls the same calendar day today", () => {
  assert.equal(feedDayKind(TODAY_MORNING, NOW), "today");
  assert.equal(feedDayKind(NOW, NOW), "today");
  // A timestamp in the future is still "today" or later — never a past label.
  assert.equal(feedDayKind(TOMORROW, NOW), "today");
});

test("feedDayKind calls the previous calendar day yesterday", () => {
  assert.equal(feedDayKind(YESTERDAY_LATE, NOW), "yesterday");
});

test("feedDayKind calls anything older other", () => {
  assert.equal(feedDayKind(THREE_DAYS_AGO, NOW), "other");
});

test("feedDayKind falls back to the wall clock when `now` is omitted", () => {
  // Smoke check only — the value depends on the machine's clock.
  assert.equal(feedDayKind(Date.now()), "today");
});

// ------------------------------------------------- shouldInsertTimeSeparator

test("a turn with no previous timestamp is only labeled at the very start", () => {
  assert.equal(shouldInsertTimeSeparator(TODAY_MORNING, 0, false), false);
  // The first turn of a chat gets a dated header so the start is visible.
  assert.equal(shouldInsertTimeSeparator(TODAY_MORNING, 0, true), true);
});

test("a short gap on the same day needs no separator", () => {
  const prev = new Date(2026, 0, 15, 10, 0).getTime();
  assert.equal(shouldInsertTimeSeparator(prev + 30 * 60_000, prev, false), false);
});

test("an hour or more on the same day gets a separator", () => {
  const prev = new Date(2026, 0, 15, 10, 0).getTime();
  assert.equal(shouldInsertTimeSeparator(prev + 60 * 60_000, prev, false), true);
  assert.equal(shouldInsertTimeSeparator(prev + 3 * 60 * 60_000, prev, false), true);
});

test("crossing midnight gets a separator even within the hour", () => {
  const prev = new Date(2026, 0, 15, 23, 50).getTime();
  const next = new Date(2026, 0, 16, 0, 10).getTime();
  // Only 20 minutes apart, but a different calendar day.
  assert.equal(shouldInsertTimeSeparator(next, prev, false), true);
});

test("the gap threshold is inclusive on the separator side", () => {
  const prev = new Date(2026, 0, 15, 10, 0).getTime();
  // Exactly one hour apart: the gap is not "less than" the threshold.
  assert.equal(
    shouldInsertTimeSeparator(prev + FEED_TIME_GAP_MS, prev, false),
    true
  );
  // One millisecond short of it is still a quiet gap.
  assert.equal(
    shouldInsertTimeSeparator(prev + FEED_TIME_GAP_MS - 1, prev, false),
    false
  );
});

// ---------------------------------------------------- shouldCollapseLongUser

test("a short plain message is not collapsed", () => {
  assert.equal(
    shouldCollapseLongUser({ isPlan: false, lines: 3, charCount: 100 }),
    false
  );
});

test("the collapse limits are inclusive", () => {
  // Exactly at both limits stays expanded — `<=` is the quiet side.
  assert.equal(
    shouldCollapseLongUser({
      isPlan: false,
      lines: FEED_LONG_USER_LINES,
      charCount: FEED_LONG_USER_CHARS,
    }),
    false
  );
});

test("going past either limit collapses the bubble", () => {
  assert.equal(
    shouldCollapseLongUser({
      isPlan: false,
      lines: FEED_LONG_USER_LINES + 1,
      charCount: 100,
    }),
    true
  );
  assert.equal(
    shouldCollapseLongUser({
      isPlan: false,
      lines: 3,
      charCount: FEED_LONG_USER_CHARS + 1,
    }),
    true
  );
});

test("a Build handoff collapses regardless of size", () => {
  // Its toggle opens the plan under the chip, not a taller text clamp.
  assert.equal(
    shouldCollapseLongUser({ isPlan: true, lines: 1, charCount: 10 }),
    true
  );
});

test("the feed thresholds are what the panel relies on", () => {
  assert.equal(FEED_LONG_USER_LINES, 10);
  assert.equal(FEED_LONG_USER_CHARS, 900);
  assert.equal(FEED_TIME_GAP_MS, 60 * 60 * 1000);
});
