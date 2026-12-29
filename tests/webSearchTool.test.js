const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

// Pure Node tool: no `vscode` stub needed (harborFetch is lazy-required).
const OUT = path.join(__dirname, "..", "out");
const {
  parseDdgResults,
  createWebSearchTool,
  WEB_SEARCH_TOOL,
} = require(path.join(OUT, "webSearchTool.js"));

// HTML entity text in the fixture is written with \u0026-style escapes so it
// survives authoring as literal entity text (same trick as diagramLayout.test.js).
const LONG_TITLE = "A very long result title ".repeat(8); // > 120 chars
const LONG_SNIPPET = "lorem ipsum ".repeat(40); // > 300 chars

// DuckDuckGo HTML endpoint fixture: result anchors carry the target URL in the
// `uddg` parameter of the redirect href; snippets live in result__snippet.
const FIXTURE_HTML = `
<div class="result results_links results_links_deep web-result ">
  <div class="links_main links_deep result__body">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs%3Fv%3D2\u0026amp;rut=1a2b">Example <b>Docs</b> \u0026amp; Home</a>
    </h2>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs%3Fv%3D2">Learn the <b>basics</b>\n      of the widget API \u0026amp; more\u0026#39;s\n      guide.</a>
  </div>
</div>
<div class="result results_links web-result result--ad">
  <div class="links_main">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/y.js?ad=abc123">Ad: Widget SDK</a>
    </h2>
    <a class="result__snippet">Buy now</a>
  </div>
</div>
<div class="result results_links web-result ">
  <div class="links_main">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblog.example.org%2Fpost%2F42">${LONG_TITLE}</a>
    </h2>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblog.example.org%2Fpost%2F42">${LONG_SNIPPET}</a>
  </div>
</div>
<div class="result results_links web-result ">
  <div class="links_main">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fthird.example.net%2Fpage">Third Result</a>
    </h2>
    <a class="result__snippet">Third snippet.</a>
  </div>
</div>
<div class="result results_links web-result ">
  <div class="links_main">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs%3Fv%3D2\u0026amp;rut=1a2b">Duplicate Title</a>
    </h2>
    <a class="result__snippet">Duplicate snippet.</a>
  </div>
</div>
<div class="result results_links web-result ">
  <div class="links_main">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=ftp%3A%2F%2Ffiles.example.com%2Fpub">FTP Target</a>
    </h2>
    <a class="result__snippet">FTP snippet.</a>
  </div>
</div>
<div class="result results_links web-result ">
  <div class="links_main">
    <h2 class="result__title">
      <a class="result__a" href="javascript:void(0)">JS Target</a>
    </h2>
    <a class="result__snippet">JS snippet.</a>
  </div>
</div>
`;

const EXPECTED_ITEMS = [
  {
    title: "Example Docs & Home",
    url: "https://example.com/docs?v=2",
    snippet: "Learn the basics of the widget API & more's guide.",
  },
  {
    title: LONG_TITLE.trim().slice(0, 120),
    url: "https://blog.example.org/post/42",
    snippet: LONG_SNIPPET.trim().slice(0, 300),
  },
  {
    title: "Third Result",
    url: "https://third.example.net/page",
    snippet: "Third snippet.",
  },
];

function buildTool(fetchImpl) {
  let config = null;
  const tool = createWebSearchTool(
    (cfg) => {
      config = cfg;
      return cfg;
    },
    { fetchImpl }
  );
  assert.equal(tool, config, "createWebSearchTool returns whatever createTool returns");
  return config;
}

test("parseDdgResults extracts titles, decoded URLs and snippets in page order", () => {
  const items = parseDdgResults(FIXTURE_HTML, 10);
  assert.deepEqual(items, EXPECTED_ITEMS);
  // URL decoding: the uddg parameter carries the percent-encoded target URL.
  assert.equal(items[0].url, "https://example.com/docs?v=2");
});

test("parseDdgResults respects limit and drops ads, duplicates and non-http URLs", () => {
  assert.deepEqual(parseDdgResults(FIXTURE_HTML, 1), EXPECTED_ITEMS.slice(0, 1));
  assert.deepEqual(parseDdgResults(FIXTURE_HTML, 2), EXPECTED_ITEMS.slice(0, 2));
  assert.deepEqual(parseDdgResults(FIXTURE_HTML, 0), []);
  assert.equal(parseDdgResults(FIXTURE_HTML, 10).length, 3, "ad/dup/ftp/js entries dropped");
  const urls = parseDdgResults(FIXTURE_HTML, 10).map((item) => item.url);
  const titles = parseDdgResults(FIXTURE_HTML, 10).map((item) => item.title);
  assert.ok(!urls.some((url) => /y\.js|files\.example\.com/.test(url)), "ad and ftp URLs dropped");
  assert.ok(!titles.some((title) => /Ad:|Duplicate|FTP|JS Target/.test(title)), "skipped titles dropped");
});

test("parseDdgResults caps titles at 120 and snippets at 300 chars", () => {
  const items = parseDdgResults(FIXTURE_HTML, 10);
  assert.equal(items[1].title.length, 120);
  assert.equal(items[1].title, LONG_TITLE.trim().slice(0, 120));
  assert.equal(items[1].snippet.length, 300);
  assert.equal(items[1].snippet, LONG_SNIPPET.trim().slice(0, 300));
});

test("parseDdgResults returns [] for empty HTML", () => {
  assert.deepEqual(parseDdgResults("", 8), []);
  assert.deepEqual(parseDdgResults("<html><body><p>nothing</p></body></html>", 8), []);
});

test("createWebSearchTool builds web_search with a required query", () => {
  const config = buildTool(async () => new Response(FIXTURE_HTML, { status: 200 }));
  assert.equal(config.name, WEB_SEARCH_TOOL);
  assert.equal(WEB_SEARCH_TOOL, "web_search");
  assert.equal(typeof config.description, "string");
  assert.ok(
    config.description.includes("fetch_web_content"),
    "description points at fetch_web_content for reading pages"
  );
  assert.deepEqual(config.inputSchema.required, ["query"]);
  const props = config.inputSchema.properties;
  assert.equal(props.query.minLength, 2);
  assert.equal(props.query.maxLength, 200);
  assert.equal(props.limit.minimum, 1);
  assert.equal(props.limit.maximum, 10);
  assert.equal(props.limit.default, 8);
  assert.equal(config.timeoutMs, 20000);
});

test("web_search execute returns a numbered listing from the HTML endpoint", async () => {
  const calls = [];
  const config = buildTool(async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(FIXTURE_HTML, { status: 200 });
  });
  const out = await config.execute({ query: "widget api", limit: 2 }, null);
  assert.equal(typeof out, "string");
  assert.ok(out.startsWith("1. Example Docs & Home\n   https://example.com/docs?v=2\n"));
  assert.ok(out.includes("https://blog.example.org/post/42"));
  assert.ok(!out.includes("https://third.example.net/page"), "limit is respected");
  assert.ok(!out.includes("Ad:"), "ads are dropped");
  assert.equal(out.split("\n").length, 6, "three lines per result");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://html.duckduckgo.com/html/?q=widget%20api");
  assert.equal(calls[0].init.method, "GET");

  // Default limit (8) returns every parsed result.
  const all = await config.execute({ query: "widget api" }, null);
  assert.ok(all.includes("https://third.example.net/page"));
});

test("web_search execute reports when nothing is found", async () => {
  const config = buildTool(
    async () => new Response("<html><body><p>nothing here</p></body></html>", { status: 200 })
  );
  const out = await config.execute({ query: "qqzz rare words" }, null);
  assert.equal(typeof out, "string");
  assert.ok(out.startsWith("web_search:"));
  assert.ok(!/^\d+\. /m.test(out), "no numbered listing");
});

test("web_search execute validates the query before searching", async () => {
  let calls = 0;
  const config = buildTool(async () => {
    calls += 1;
    return new Response(FIXTURE_HTML, { status: 200 });
  });
  for (const input of [{}, { query: "" }, { query: "x" }, { query: "y".repeat(300) }]) {
    const out = await config.execute(input, null);
    assert.equal(typeof out, "string");
    assert.ok(out.startsWith("web_search:"), `rejects ${JSON.stringify(input)}`);
  }
  assert.equal(calls, 0, "no request is sent for invalid queries");
});

test("web_search execute reports network failures without a stack trace", async () => {
  const config = buildTool(async () => {
    throw new Error("connect ECONNREFUSED 127.0.0.1:443");
  });
  let out;
  await assert.doesNotReject(async () => {
    out = await config.execute({ query: "corporate network" }, null);
  }, "execute must not throw on network failure");
  assert.equal(typeof out, "string");
  assert.ok(out.startsWith("web_search:"));
  assert.ok(/duckduckgo/i.test(out), "mentions the search backend");
  assert.ok(!/\n\s*at\s+\S/.test(out), "no stack frames");
  assert.ok(!/\.js:\d+|\.ts:\d+/.test(out), "no source locations");
});

test("web_search execute reports HTTP errors without a stack trace", async () => {
  const config = buildTool(
    async () => new Response("", { status: 403, statusText: "Forbidden" })
  );
  const out = await config.execute({ query: "corporate network" }, null);
  assert.equal(typeof out, "string");
  assert.ok(out.startsWith("web_search:"));
  assert.ok(out.includes("403"), "reports the HTTP status");
  assert.ok(!/\n\s*at\s+\S/.test(out), "no stack frames");
});
