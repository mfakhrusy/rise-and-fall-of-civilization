# Chronicle Atlas architecture and decision record

This document explains choices that are easy to misread when changing the app.
Comments live beside delicate implementation details; this file records the
cross-cutting product and data decisions behind them.

## Product shape

The map is the application, not an illustration underneath a marketing page.
Navigation, timeline, layer toggles, search, and the evidence inspector stay
close to the map. Longer methodology lives in the About panel and this
document. The left sidebar and right detail panel are resizable because users
alternate between geographic comparison and close reading.

On narrow screens, preserving a usable map takes priority over preserving
desktop panel dimensions. Resizer limits leave a minimum map width, and CSS
reflows the interface on mobile. The SVG uses `xMidYMid meet`, so resizing a
wrapper creates letterboxing rather than stretching land, labels, and
territories.

## Client module boundaries

`app/page.tsx` is the atlas controller. It owns the selected year and feature,
data loading, URL synchronization, and the tightly coupled pointer/zoom refs.
The high-frequency gesture code deliberately stays together: splitting those
refs across presentation components or independent hooks makes it easier to
introduce stale closures and per-frame React renders.

Everything that does not need to coordinate a map gesture lives under
`app/atlas/`:

- `config.ts` contains visual constants, terrain-pyramid metadata, colors, and
  image attribution records;
- `types.ts` is the shared contract for dataset, research, and UI records;
- `history.ts` contains naming, fallback-source, and provenance helpers;
- `components/` contains the toolbar, terrain/city layers, year controls, About
  drawer, and the composed civilization inspector.

The inspector is split by reading task—overview, chronology, and evidence—while
`CivilizationInspector` owns only navigation, panel sizing, and composition.
Keep new static registries and pure formatting rules out of `page.tsx`. Add
controller state there only when it coordinates two or more map-level regions.
The test suite enforces the imports and a generous controller-size ceiling so
the page cannot silently become a monolith again.

## Time model

The timeline accepts decades from 0 through 1500, while historical polygons
exist at century intervals. `snapshotForYear` selects the latest century at or
before the chosen decade. This is a display interpolation, not evidence that a
boundary remained unchanged for the whole century.

There is no historical year zero. The source file displayed at UI year 0 is the
Historical Basemaps 1 BCE snapshot. The interface labels the snapshot as 1 BCE
while retaining `?year=0` as the simple lower-bound URL state. Timeline changes
use `history.replaceState`, not `pushState`, so dragging the slider does not
pollute browser history.

## Coordinates, projection, and zoom

All geographic data uses longitude/latitude. D3 projects it into a fixed
1200 × 560 SVG world. Terrain uses the same equirectangular extent. Do not swap
in conventional Web Mercator tiles without also changing the historical
projection; the layers will otherwise diverge, especially toward the poles.

Three spaces coexist:

1. geographic longitude/latitude in GeoJSON and city records;
2. fixed SVG user units used by paths and the `viewBox`;
3. CSS pixels reported by pointer events and wrapper measurements.

`mapViewportMetrics` accounts for the centered letterbox introduced by
`preserveAspectRatio`. Zoom anchors and dragging must pass through this
conversion. The full-world view is the zoom-out limit, preventing black
padding. Manual zoom reaches 20×; automatic sidebar focus stops at 10× to retain
context around very small territories.

## Historical boundaries and uncertainty

Historical Basemaps is a cartographic synthesis. A polygon may represent a
state, empire, people, culture, archaeological distribution, tributary reach,
or another historical interpretation. It is not a parcel map. Inland
boundaries, overlaps, and source identities are retained even when they look
untidy because automatically forcing exclusive territories would invent a
claim the source does not make.

The offline polishing pipeline intersects coast-facing edges with Natural Earth
1:10m land, minor-island, and lake masks. This makes colored layers follow the
terrain coastline at high zoom. It does **not** make inland borders more
historically certain. If clipping fails or removes a feature, the pipeline
keeps the original geometry. Tests enforce feature-count and identity
preservation across all eleven snapshots.

Overlaps can be legitimate: sovereignty may be layered, influence intermittent,
chronologies uncertain, or one polygon cultural while another is political.
The inspector exposes the source border-precision field and explains the
likely inference category. A future exclusive-boundary mode would need a
documented historical rule set, not just polygon subtraction.

## Feature identity, colors, and labels

`cleanName` intentionally prefers `PARTOF`, then `SUBJECTO`, `NAME`, and
`ABBREVN`. This groups provinces or disconnected pieces under one civilization
for sidebar entries, colors, and focus. `featureLabel` reverses that emphasis so
a selected piece can still expose its local recorded name.

Colors derive from a deterministic string hash. They are categorical, not an
encoding of religion, ethnicity, importance, or confidence. Hashing keeps the
same name stable across snapshots without a large manual registry.

Labels appear only after a zoom threshold. For each civilization, the largest
visible piece is the candidate—not simply the largest piece worldwide—so a
small on-screen province remains discoverable when the core is off-screen.
Candidates are greedily collision-filtered by priority and approximate text
bounds. Hovered and selected labels bypass collision rejection. The estimate is
deliberately layout-free to avoid measuring many SVG nodes during interaction.

## Terrain and rendering performance

Natural Earth II is generated into five local JPEG levels, from 1,350 × 675 to
21,600 × 10,800. Only tiles covering the current view plus a two-tile overscan
are mounted. Overscan masks network/render latency during fast drags. A
4,800 × 2,400 image remains underneath as a loading and missing-tile fallback.
The dimensions in `app/atlas/config.ts` and
`public/data/terrain/manifest.json` are a
shared contract checked by tests.

Pointer movement is unusually performance-sensitive because a snapshot can
contain many detailed SVG paths. During a drag, `queuePanView` updates the SVG
`viewBox` directly once per animation frame. It commits React state only when
the gesture ends. Reintroducing a state update on every `pointermove` causes
React to reconcile the territory layer repeatedly and materially reduces frame
rate.

Continuous wheel zoom is direction-aware. Wheel events update a pending view ref
and coalesce visual work to one update per animation frame, while React state
still commits only 180 ms after input settles. Zoom-in transforms the single
promoted `.map-content` group: it only magnifies already-visible pixels, so the
stable SVG `viewBox` avoids unnecessary vector retessellation. Zoom-out updates
the real SVG `viewBox` imperatively because shrinking the close-up compositor
surface exposes offscreen regions Chrome has not rasterized and produces gray
checkerboarding. Six level-zero terrain tiles covering the complete world remain
mounted and decoded underneath the windowed detailed layer. They use the same
source pyramid and color treatment as the detailed tiles, so newly exposed
geography has real terrain coverage immediately instead of the visibly gray
legacy fallback. Existing detail tiles stay visible throughout the gesture.
After the exact view commits, React replaces only the windowed detail layer. A
direction reversal first commits the current visual view so the two coordinate
bases cannot conflict. The territory ReactElement array remains memoized because
its geometry does not depend on zoom. Reintroducing per-wheel React state
updates restores the original zoom jank.

Pointer capture keeps a drag alive outside the SVG. A movement threshold
distinguishes a pan from a click so releasing after a drag does not select the
territory underneath. Wheel zoom is pointer-anchored and must retain the
letterbox-aware coordinate conversion.

## Cities

Cities are a selective orientation layer, separately toggleable from terrain
and civilization labels. They do not claim completeness. A city's `from` and
`to` range describes when the marker is relevant to this atlas, not exact
foundation, abandonment, or uninterrupted occupation. Markers appear only
after zooming in to keep the default global view legible. Both the dot and text
belong to the same enlarged interaction target.

Each city record contains a direct UNESCO or Britannica source. New markers
need a unique ID, valid coordinates, a coherent date range, concise historical
context, and a direct source.

## Research, chronology, and citation fallback

The inspector's fallback chain is:

1. the server retrieves a Wikipedia lead and resolves its actual inline
   citations, preferring direct external links;
2. from that article's exact Wikidata item, the server reads structured
   attestation, inception/start, significant-event, and dissolution/end
   statements;
3. if no usable overview is returned, the client can still identify a
   structured Wikidata entity for a short identity fallback;
4. the exact Historical Basemaps snapshot and dataset methodology are the
   guaranteed final provenance record.

This ordering prevents “unavailable” cards. It also avoids pretending the
boundary dataset itself has feature-level bibliography when it does not.
Wikipedia title overrides are explicit because dataset spelling,
transliteration, and grouping often differ from canonical article titles.
Requests are aborted on selection changes so stale research cannot overwrite
the current inspector.

The historical timeline and the mapped-snapshot chronology are separate
evidence tracks. `app/historical-timeline.ts` reads only explicitly dated
Wikidata properties: earliest written record (`P1249`), inception (`P571`) or
start (`P580`), significant events (`P793`) with date/start/end qualifiers, and
dissolution (`P576`) or end (`P582`). It preserves Wikidata's day/month/year/
decade/century/millennium precision, approximation and dispute qualifiers, and
multiple competing conventions. Each event links its attached reference URL
(`P854`/`P4656`) or named source (`P248`) when available, plus the permanent
Wikidata revision containing the claim. A reference block containing only
retrieval metadata is not labeled as external evidence.

Source diversity is represented as provenance, not guessed from an author's
name or institution. When Wikidata identifies a reference language (`P407`) or
a monolingual work-title language, the UI displays it. English-only, unlabeled,
and unreferenced event sets are explicitly flagged as narrow. Additional
Wikipedia sitelinks selected from an explicitly diverse language pool are
exposed as bibliography entry points with a warning that encyclopedia
availability does not establish a balanced historiography or scholarly
authority. English Wikipedia supplies the English-language interface overview,
but that convenience is never presented as an evidence hierarchy or scholarly
consensus. The app must not label a source “regional scholarship” without
source-level evidence.

This follows Wikidata's documented
[date precision and qualifier model](https://www.wikidata.org/wiki/Help%3ADates)
and [statement reference model](https://www.wikidata.org/wiki/Help%3AReferencing).
PeriodO is a public-domain, definition-level source considered for later
corroboration, but fuzzy name matching is intentionally not used in the current
release because a similarly named historical period is not reliable evidence
for an entity-level date.

The inference explanation is heuristic and clearly worded as methodology, not
as a sourced claim about a particular frontier. Do not promote it to a
fact-checked historical assertion without feature-specific evidence.

## Generated data and licenses

- `public/data/world_*.geojson`: Historical Basemaps, GPL-3.0.
- `public/data/polished/world_*.geojson`: derived Historical Basemaps geometry,
  still governed by GPL-3.0, clipped with public-domain Natural Earth masks.
- `public/data/terrain/`: public-domain Natural Earth II raster derivatives.
- `public/data/natural-earth-2.jpg`: lightweight public-domain terrain fallback.

Generated files are committed for runtime speed and reproducibility. Never edit
them as a one-off fix; change the generator and regenerate. See
`public/data/README.md` for source links and the exact snapshot convention.

External availability must not affect data generation. Natural Earth vector
masks are vendored under `vendor/natural-earth-vector/` at a pinned upstream
revision with SHA-256 checksums. Generators reject URL inputs. External links in
the inspector remain citations for humans, and Wikipedia/Wikidata remain
optional research enrichment; the locally stored historical snapshot is the
guaranteed fallback, so map rendering and provenance do not depend on those
services.

## Test strategy

`npm test` first creates a production build, then runs:

- pure map-rule tests for URL years, snapshot choice, aspect-ratio math, focus
  clamping, terrain resolution, and label collisions;
- city and GeoJSON integrity tests across every snapshot;
- terrain-manifest/file coverage tests;
- pure structured-chronology tests for competing dates, uncertainty,
  references, language provenance, and claim ordering;
- rendered production-worker tests for the primary UI and essential wiring.

Source-text assertions are used sparingly for integration contracts that are
otherwise difficult to observe without a full browser. Important algorithms
are tested through their extracted pure functions. Run `npm run lint`
separately for static checks.
