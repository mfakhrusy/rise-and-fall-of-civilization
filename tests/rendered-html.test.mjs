import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders Chronicle Atlas as the primary interface", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Chronicle Atlas — Civilizations, 0–1000 CE<\/title>/i);
  assert.match(html, /Chronicle Atlas/);
  assert.match(html, /aria-label="Map layers"/);
  assert.match(html, /Approximate historical boundaries/);
  assert.doesNotMatch(html, /Your site is taking shape|react-loading-skeleton/);
});

test("ships adaptive vector basemaps instead of a stretched raster", async () => {
  const [page, css, readme, packageJson, fastPath, detailedPath] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../public/data/README.md", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../public/data/natural-earth-land-50m.path", import.meta.url), "utf8"),
    readFile(new URL("../public/data/natural-earth-land-10m.path", import.meta.url), "utf8"),
  ]);

  assert.match(page, /natural-earth-land-\$\{level\}\.path/);
  assert.match(page, /VECTOR_DETAIL_ZOOM_THRESHOLD = 6/);
  assert.match(page, /className="vector-land"/);
  assert.doesNotMatch(page, /natural-earth-2\.jpg|<image/);
  assert.match(css, /\.vector-land\s*\{/);
  assert.match(readme, /lazily loads the 1:10m geometry/);
  assert.match(packageJson, /"data:basemap": "node scripts\/build-vector-basemap\.mjs"/);
  assert.match(fastPath, /^M/);
  assert.match(detailedPath, /^M/);
  assert.ok(fastPath.length > 500_000);
  assert.ok(detailedPath.length > fastPath.length * 4);
});

test("persists the selected year in the URL without adding history entries", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /yearFromUrl\(new URLSearchParams\(window\.location\.search\)\.get\("year"\)\)/);
  assert.match(page, /url\.searchParams\.set\("year", String\(year\)\)/);
  assert.match(page, /window\.history\.replaceState/);
  assert.match(page, /if \(!hasRestoredYear\) return/);
});
