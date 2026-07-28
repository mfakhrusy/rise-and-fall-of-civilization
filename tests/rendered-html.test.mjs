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

test("ships adaptive high-resolution terrain tiles with a lightweight fallback", async () => {
  const [page, css, readme, packageJson, terrain, manifest] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../public/data/README.md", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../public/data/natural-earth-2.jpg", import.meta.url)),
    readFile(new URL("../public/data/terrain/manifest.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /href="\/data\/natural-earth-2\.jpg"/);
  assert.match(page, /className="terrain-layer"/);
  assert.match(page, /visibleTerrainTiles/);
  assert.match(page, /\/data\/terrain\/\$\{level\.level\}/);
  assert.doesNotMatch(page, /natural-earth-land|vector-land|VECTOR_DETAIL_ZOOM_THRESHOLD/);
  assert.match(css, /\.terrain-layer\s*\{/);
  assert.match(readme, /local tile pyramid/);
  assert.match(manifest, /"width": 21600/);
  assert.match(manifest, /"license": "Public domain"/);
  assert.doesNotMatch(packageJson, /data:basemap|topojson-client/);
  assert.ok(terrain.length > 1_000_000);
});

test("persists the selected year in the URL without adding history entries", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /yearFromUrl\(new URLSearchParams\(window\.location\.search\)\.get\("year"\)\)/);
  assert.match(page, /url\.searchParams\.set\("year", String\(year\)\)/);
  assert.match(page, /window\.history\.replaceState/);
  assert.match(page, /if \(!hasRestoredYear\) return/);
});

test("loads coastline-polished history without overstating inland precision", async () => {
  const [page, readme, polished] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../public/data/README.md", import.meta.url), "utf8"),
    readFile(new URL("../public/data/polished/world_800.geojson", import.meta.url), "utf8"),
  ]);

  assert.match(page, /\/data\/polished\/world_\$\{snapshot\}\.geojson/);
  assert.match(page, /Refined coastlines · Approximate historical boundaries/);
  assert.match(readme, /preserve those historical features\s+and inland boundaries/);
  assert.match(polished, /"COAST_CLIPPED":true/);
});

test("focuses the map on civilizations selected from the sidebar", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const focusCivilization = useCallback/);
  assert.match(page, /renderedFeatures\.filter\(\(item\) => item\.name === name\)/);
  assert.match(page, /onClick=\{\(\) => focusCivilization\(name\)\}/);
  assert.match(page, /MAP_FOCUS_MIN_VIEW_WIDTH/);
});

test("provides a sourced territorial portrait and navigable civilization chronology", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(page, /type DetailTab = "overview" \| "timeline" \| "evidence"/);
  assert.match(page, /role="tablist"/);
  assert.match(page, /aria-selected=\{detailTab === tab\}/);
  assert.match(page, /\["ArrowLeft", "ArrowRight", "Home", "End"\]/);
  assert.match(page, /className="territory-portrait"/);
  assert.match(page, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(page, /Territorial portrait/);
  assert.match(page, /Historical Basemaps \{formatAtlasYear\(snapshot\)\} geometry/);
  assert.ok(page.includes('href="/data/LICENSE-GPL-3.0.txt"'));
  assert.match(page, /André Ourednik and contributors/);
  assert.match(page, /coastline-refined by Chronicle Atlas/);
  assert.match(page, /HISTORICAL CHRONOLOGY/);
  assert.match(page, /chronologyEvents\.map/);
  assert.match(page, /Referenced statement/);
  assert.match(page, /Structured claim/);
  assert.match(page, /competing dates remain visible/);
  assert.match(page, /View at \{formatHistoricalDate\(event\)\}/);
  assert.match(page, /map uses \{formatAtlasYear\(snapshotForYear\(event\.date\.year\)\)\} geometry/);
  assert.match(page, /No structured historical date located/);
  assert.match(page, /English-language availability is not treated as scholarly consensus/);
  assert.match(page, /ADDITIONAL LANGUAGE PERSPECTIVES/);
  assert.match(page, /Cartographic snapshots/);
  assert.match(page, /These are the century snapshots in which the atlas source records/);
  assert.match(page, /setYear\(mappedYear\)/);
  assert.match(page, /focusCivilization\(selected\)/);
  assert.ok(page.includes('href={`/data/world_${mappedYear}.geojson`}'));
  assert.match(page, /They are map observations—not inferred founding, peak, or collapse dates/);
  assert.match(page, /Absence from a snapshot does not by itself prove political or cultural extinction/);
  assert.match(css, /\.detail-tabs\s*\{/);
  assert.match(css, /\.historical-events\s*\{/);
  assert.match(css, /\.event-sources\s*\{/);
  assert.match(css, /\.source-coverage\s*\{/);
  assert.match(css, /\.mapped-chronology\s*\{/);
  assert.match(css, /\.territory-portrait svg\s*\{/);
});

test("combines structured event statements with multilingual provenance without fuzzy attachment", async () => {
  const [route, chronology] = await Promise.all([
    readFile(new URL("../app/api/civilization/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/historical-timeline.ts", import.meta.url), "utf8"),
  ]);

  assert.match(route, /prop: "extracts\|info\|revisions\|pageprops"/);
  assert.match(route, /summary\.pageprops\?\.wikibase_item/);
  assert.match(route, /fetchStructuredHistory/);
  assert.match(route, /Promise\.all/);
  assert.match(route, /PERSPECTIVE_LANGUAGE_GROUPS/);
  assert.match(route, /Additional-language encyclopedia entry point/);
  assert.match(route, /chronology: structuredHistory/);
  assert.match(route, /perspectives: structuredHistory\?\.perspectives/);
  assert.doesNotMatch(route, /wbsearchentities[\s\S]*fetchStructuredHistory/);

  assert.match(chronology, /addTimeStatements\("P1249", "attestation"/);
  assert.match(chronology, /addTimeStatements\("P571", "formation"/);
  assert.match(chronology, /claims\.P793/);
  assert.match(chronology, /addTimeStatements\("P576", "end"/);
  assert.match(chronology, /P1480/);
  assert.match(chronology, /P248/);
  assert.match(chronology, /P854/);
  assert.match(chronology, /P407/);
  assert.match(chronology, /Permanent structured-data revision/);
});

test("does not carry a clicked feature's active status into another century", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const isSelectedActive = selectedFeatures\.length > 0/);
  assert.doesNotMatch(page, /selectedFeatures\.length > 0 \|\| Boolean\(representativeFeature\)/);
});

test("reveals crowded territory labels without requiring selection", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const \[hoveredTerritory, setHoveredTerritory\]/);
  assert.match(page, /removeLabelCollisions/);
  assert.match(page, /onMouseEnter=\{\(\) =>/);
  assert.match(page, /onFocus=\{\(\) =>/);
});

test("uses direction-aware visual zoom without reconciling territory paths per wheel tick", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const zoomImplementation = page.slice(
    page.indexOf("const flushZoomView"),
    page.indexOf("const resetMapView"),
  );

  assert.match(zoomImplementation, /window\.requestAnimationFrame/);
  assert.match(zoomImplementation, /window\.setTimeout\(flushZoomView, ZOOM_COMMIT_DELAY\)/);
  assert.match(zoomImplementation, /pendingZoomView\.current \?\? mapViewRef\.current/);
  assert.match(zoomImplementation, /wheelViewportRect\.current \?\?/);
  assert.match(zoomImplementation, /classList\.add\("is-zooming"\)/);
  assert.match(zoomImplementation, /classList\.toggle\("is-zooming-out", mode === "out"\)/);
  assert.match(css, /\.map-content[\s\S]*will-change: transform/);
  assert.match(css, /svg:is\(\.is-zooming, \.is-panning\) \.civilization-labels/);
  assert.match(zoomImplementation, /`matrix\(\$\{scale\}/);
  assert.match(zoomImplementation, /currentMode === "out"/);
  assert.match(zoomImplementation, /svgRef\.current\.setAttribute\([\s\S]*"viewBox"/);
  assert.match(zoomImplementation, /factor > 1 \? "out" : "in"/);
  assert.doesNotMatch(css, /is-zooming \.terrain-tile \{ visibility: hidden; \}/);
  assert.match(page, /const baseTerrainTiles = useMemo/);
  assert.match(page, /\{baseTerrainTiles\.map/);
  assert.match(page, /className="terrain-tile terrain-base-tile"/);
  assert.doesNotMatch(
    zoomImplementation.slice(zoomImplementation.indexOf("const zoomMap")),
    /setMapView\(/,
  );
  assert.match(page, /const territoryElements = useMemo/);
  assert.match(page, /\{territoryElements\}/);
});

test("pans through a composited translation and commits the vector view once", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const panImplementation = page.slice(
    page.indexOf("const queuePanView"),
    page.indexOf("const flushZoomView"),
  );

  assert.match(panImplementation, /window\.requestAnimationFrame/);
  assert.match(panImplementation, /mapContentRef\.current\.style\.transform/);
  assert.match(panImplementation, /`matrix\(1, 0, 0, 1,/);
  assert.match(panImplementation, /svgRef\.current\.setAttribute\("viewBox"/);
  assert.doesNotMatch(
    panImplementation.slice(0, panImplementation.indexOf("const flushPanView")),
    /setAttribute\("viewBox"/,
  );
  assert.match(css, /svg:is\(\.is-zooming, \.is-panning\) \.civilization-labels/);
});

test("keeps the map interface polished and keyboard-readable", async () => {
  const [page, css, layout] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /aria-describedby="map-help"/);
  assert.match(page, /Clear civilization search/);
  assert.match(page, /No mapped civilization found/);
  assert.match(page, /aria-pressed=/);
  assert.match(css, /button:focus-visible/);
  assert.match(css, /input\[type="range"\]::-webkit-slider-thumb/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(layout, /Cormorant/);
});
