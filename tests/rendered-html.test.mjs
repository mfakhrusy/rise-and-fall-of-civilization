import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function readAtlasUi() {
  const files = [
    "../app/page.tsx",
    "../app/atlas/types.ts",
    "../app/atlas/config.ts",
    "../app/atlas/history.ts",
    "../app/atlas/components/TerrainLayer.tsx",
    "../app/atlas/components/MapToolbar.tsx",
    "../app/atlas/components/CivilizationInspector.tsx",
    "../app/atlas/components/CivilizationDetails.tsx",
    "../app/atlas/components/CivilizationOverview.tsx",
    "../app/atlas/components/CivilizationTimeline.tsx",
    "../app/atlas/components/CivilizationEvidence.tsx",
  ];
  return (await Promise.all(
    files.map((file) => readFile(new URL(file, import.meta.url), "utf8")),
  )).join("\n");
}

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders Chronicle Atlas as the primary interface", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Chronicle Atlas — Civilizations, 0–1500 CE<\/title>/i);
  assert.match(html, /Chronicle Atlas/);
  assert.match(html, /aria-label="Map layers"/);
  assert.match(html, /Approximate historical boundaries/);
  assert.doesNotMatch(html, /Your site is taking shape|react-loading-skeleton/);
});

test("renders map methodology as a readable application page", async () => {
  const [response, evidence, history, route] = await Promise.all([
    render("/methodology"),
    readFile(
      new URL(
        "../app/atlas/components/CivilizationEvidence.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(new URL("../app/atlas/history.ts", import.meta.url), "utf8"),
    readFile(
      new URL("../app/api/civilization/route.ts", import.meta.url),
      "utf8",
    ),
  ]);

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Map methodology and data provenance/);
  assert.match(html, /Read these boundaries as historical orientation/);
  assert.match(html, /Historical Basemaps by André Ourednik/);
  assert.match(html, /Coastline refinement/);
  assert.match(html, /Timeline convention/);
  assert.match(evidence, /href="\/methodology"/);
  assert.match(history, /url: "\/methodology"/);
  assert.match(route, /url: "\/methodology"/);
  assert.doesNotMatch(`${evidence}\n${history}\n${route}`, /\/data\/README\.md/);
});

test("keeps map chrome compact and civilization search optional", async () => {
  const [page, toolbar, inspector, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../app/atlas/components/MapToolbar.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../app/atlas/components/CivilizationInspector.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(page, /className="topbar"/);
  assert.match(toolbar, /className="atlas-identity"/);
  assert.match(toolbar, /className="brand"/);
  assert.match(toolbar, /className="map-actions"/);
  assert.match(toolbar, /onClick=\{onOpenInfo\}/);
  assert.match(inspector, /const \[isSearchOpen, setIsSearchOpen\]/);
  assert.match(inspector, /isSearchOpen \? \(/);
  assert.match(inspector, /aria-expanded=\{isSearchOpen\}/);
  assert.match(inspector, /if \(event\.key === "Escape"\)/);
  assert.match(css, /\.atlas-grid \{[^}]*height: 100vh/);
  assert.match(css, /\.map-toolbar \{[^}]*height: 58px/);
});

test("ships adaptive high-resolution terrain tiles with a lightweight fallback", async () => {
  const [atlas, css, readme, packageJson, terrain, manifest] = await Promise.all([
    readAtlasUi(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../public/data/README.md", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../public/data/natural-earth-2.jpg", import.meta.url)),
    readFile(new URL("../public/data/terrain/manifest.json", import.meta.url), "utf8"),
  ]);

  assert.match(atlas, /href="\/data\/natural-earth-2\.jpg"/);
  assert.match(atlas, /className="terrain-layer"/);
  assert.match(atlas, /visibleTerrainTiles/);
  assert.match(atlas, /\/data\/terrain\/\$\{level\.level\}/);
  assert.doesNotMatch(atlas, /natural-earth-land|vector-land|VECTOR_DETAIL_ZOOM_THRESHOLD/);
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
  const [page, inspector] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/atlas/components/CivilizationInspector.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /const focusCivilization = useCallback/);
  assert.match(page, /renderedFeatures\.filter\(\(item\) => item\.name === name\)/);
  assert.match(page, /onFocusCivilization=\{focusCivilization\}/);
  assert.match(inspector, /onClick=\{\(\) => onFocusCivilization\(name\)\}/);
  assert.match(page, /MAP_FOCUS_MIN_VIEW_WIDTH/);
});

test("provides a sourced territorial portrait and navigable civilization chronology", async () => {
  const [atlas, css] = await Promise.all([
    readAtlasUi(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(atlas, /type DetailTab = "overview" \| "timeline" \| "evidence"/);
  assert.match(atlas, /role="tablist"/);
  assert.match(atlas, /aria-selected=\{detailTab === tab\}/);
  assert.match(atlas, /\["ArrowLeft", "ArrowRight", "Home", "End"\]/);
  assert.match(atlas, /className="territory-portrait"/);
  assert.match(atlas, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(atlas, /Territorial portrait/);
  assert.match(atlas, /Historical Basemaps \{formatAtlasYear\(snapshot\)\} geometry/);
  assert.ok(atlas.includes('href="/data/LICENSE-GPL-3.0.txt"'));
  assert.match(atlas, /André Ourednik and contributors/);
  assert.match(atlas, /coastline-refined by/);
  assert.match(atlas, /HISTORICAL CHRONOLOGY/);
  assert.match(atlas, /chronologyEvents\.map/);
  assert.match(atlas, /Referenced statement/);
  assert.match(atlas, /Structured claim/);
  assert.match(atlas, /competing dates remain\s+visible/);
  assert.match(atlas, /View at \{formatHistoricalDate\(event\)\}/);
  assert.match(atlas, /snapshotForYear\(event\.date\.year\)/);
  assert.match(atlas, /No structured historical date located/);
  assert.match(atlas, /English-language availability is not treated as scholarly consensus/);
  assert.match(atlas, /ADDITIONAL LANGUAGE PERSPECTIVES/);
  assert.match(atlas, /Cartographic snapshots/);
  assert.match(atlas, /These are the century snapshots in which the atlas source records/);
  assert.match(atlas, /onNavigateToYear\(mappedYear\)/);
  assert.match(atlas, /if \(selected\) focusCivilization\(selected\)/);
  assert.ok(atlas.includes('href={`/data/world_${mappedYear}.geojson`}'));
  assert.match(atlas, /They are map observations—not inferred/);
  assert.match(atlas, /Absence from a snapshot does not by itself prove/);
  assert.match(css, /\.detail-tabs\s*\{/);
  assert.match(css, /\.historical-events\s*\{/);
  assert.match(css, /\.event-sources\s*\{/);
  assert.match(css, /\.source-coverage\s*\{/);
  assert.match(css, /\.mapped-chronology\s*\{/);
  assert.match(css, /\.territory-portrait svg\s*\{/);
});

test("keeps the page controller separate from atlas data and presentation", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const lineCount = page.split("\n").length;

  assert.ok(lineCount < 1200, `app/page.tsx grew back to ${lineCount} lines`);
  assert.match(page, /from "\.\/atlas\/config"/);
  assert.match(page, /from "\.\/atlas\/history"/);
  assert.match(page, /from "\.\/atlas\/components\/CivilizationInspector"/);
  assert.match(page, /from "\.\/atlas\/components\/TerrainLayer"/);
  assert.doesNotMatch(page, /const CIVILIZATION_IMAGES\s*=/);
  assert.doesNotMatch(page, /function CivilizationInspector\s*\(/);
  assert.doesNotMatch(page, /function TerrainLayer\s*\(/);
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
  const [page, terrain, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/atlas/components/TerrainLayer.tsx", import.meta.url), "utf8"),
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
  assert.match(page, /baseTiles=\{baseTerrainTiles\}/);
  assert.match(terrain, /\{baseTiles\.map/);
  assert.match(terrain, /className="terrain-tile terrain-base-tile"/);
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

test("resizes the sidebar at most once per frame without rerendering the atlas", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const resizeImplementation = page.slice(
    page.indexOf("const queueSidebarWidth"),
    page.indexOf("const toggleSidebarWidth"),
  );
  const pointerImplementation = page.slice(
    page.indexOf('className="sidebar-resizer"'),
    page.indexOf("<CivilizationInspector"),
  );

  assert.match(resizeImplementation, /window\.requestAnimationFrame/);
  assert.match(
    resizeImplementation,
    /style\.setProperty\(\s*"--sidebar-width"/,
  );
  assert.match(resizeImplementation, /setSidebarWidth\(nextWidth\)/);
  assert.doesNotMatch(
    resizeImplementation.slice(
      0,
      resizeImplementation.indexOf("const flushSidebarWidth"),
    ),
    /setSidebarWidth\(/,
  );
  assert.match(pointerImplementation, /queueSidebarWidth\(/);
  assert.match(pointerImplementation, /flushSidebarWidth\(\)/);
  assert.doesNotMatch(pointerImplementation, /onPointerMove[\s\S]*setSidebarWidth\(/);
  assert.match(
    css,
    /\.atlas-grid\.is-resizing \.map-stage svg[\s\S]*shape-rendering: optimizeSpeed/,
  );
});

test("keeps the map interface polished and keyboard-readable", async () => {
  const [atlas, css, layout] = await Promise.all([
    readAtlasUi(),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(atlas, /aria-describedby="map-help"/);
  assert.match(atlas, /Clear civilization search/);
  assert.match(atlas, /No mapped civilization found/);
  assert.match(atlas, /aria-pressed=/);
  assert.match(css, /button:focus-visible/);
  assert.match(css, /input\[type="range"\]::-webkit-slider-thumb/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(layout, /Cormorant/);
});
