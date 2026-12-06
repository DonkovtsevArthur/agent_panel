
  /**
   * Feed time separators and long-bubble collapsing — pure date helpers and
   * predicates, no DOM and no panel state.
   *
   * Extracted from 21-feed-ux.js so the separator/collapse rules can be covered
   * by real behavioral tests (tests/feedTime.test.js) instead of greps over the
   * bundle. Loaded both into the bundle and directly by tests; the CommonJS
   * export is inert inside the webview. See docs/ui-ts-module-plan.md, phase 2.
   */

  /** Long user bubble (a pasted log) gets collapsed past this many lines. */
  const FEED_LONG_USER_LINES = 10;
  /** …or past this many characters, whichever trips first. */
  const FEED_LONG_USER_CHARS = 900;
  /** A gap at least this long is worth a dated separator between turns. */
  const FEED_TIME_GAP_MS = 60 * 60 * 1000;

  function feedDayStart(ts) {
    const d = new Date(ts);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  /** "today" | "yesterday" | "other" по локальной дате. */
  function feedDayKind(ts, now = Date.now()) {
    const today = feedDayStart(now);
    const day = feedDayStart(ts);
    if (day >= today) {
      return "today";
    }
    if (day >= today - 86_400_000) {
      return "yesterday";
    }
    return "other";
  }

  /**
   * Нужен ли разделитель перед ходом: да, если с прошлого сообщения прошёл час
   * либо сменился день. Первый ход чата с известным временем тоже получает
   * заголовок с датой — чтобы было видно, когда разговор начался.
   */
  function shouldInsertTimeSeparator(ts, prev, isFirstTurn) {
    if (!prev && !isFirstTurn) {
      return false;
    }
    if (
      prev &&
      ts - prev < FEED_TIME_GAP_MS &&
      feedDayStart(ts) === feedDayStart(prev)
    ) {
      return false;
    }
    return true;
  }

  /**
   * Сворачивать ли длинное сообщение пользователя. Build handoff (`isPlan`)
   * сворачивается всегда: там переключатель открывает план под чипом, а не
   * поднимает клэмп однострочного чипа.
   */
  function shouldCollapseLongUser({ isPlan, lines, charCount }) {
    if (
      !isPlan &&
      lines <= FEED_LONG_USER_LINES &&
      charCount <= FEED_LONG_USER_CHARS
    ) {
      return false;
    }
    return true;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      FEED_LONG_USER_LINES,
      FEED_LONG_USER_CHARS,
      FEED_TIME_GAP_MS,
      feedDayStart,
      feedDayKind,
      shouldInsertTimeSeparator,
      shouldCollapseLongUser,
    };
  }
