import assert from "node:assert/strict";
import { test } from "node:test";
import { canFetchSource, extractMainText, limitSource, MAX_SOURCE_CHARS } from "./source";

test("reads government and known publisher pages, not redirects", () => {
  assert.ok(canFetchSource("https://www.uscis.gov/newsroom/alerts/x"));
  assert.ok(canFetchSource("https://www.npr.org/2026/11/05/x"));
  assert.equal(canFetchSource("https://news.google.com/rss/articles/abc"), false);
  assert.equal(canFetchSource("http://www.uscis.gov/insecure"), false);
  assert.equal(canFetchSource("https://uscis.gov.evil.example/x"), false);
  assert.equal(canFetchSource("not a url"), false);
});

test("keeps the main content and drops page furniture", () => {
  const html = `<body><nav>Menu</nav><main id="m"><header>Crumbs</header><h1>Title</h1><p>Body &amp; text</p><script>bad()</script></main><footer>Foot</footer></body>`;
  assert.equal(extractMainText(html), "Title Body & text");
});

test("reports when a long source is cut off", () => {
  const long = limitSource("x".repeat(MAX_SOURCE_CHARS + 1));
  assert.equal(long.text.length, MAX_SOURCE_CHARS);
  assert.equal(long.truncated, true);
  assert.equal(limitSource("short").truncated, false);
});
