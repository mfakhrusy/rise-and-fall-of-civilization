# Historical map data

The `world_*.geojson` snapshots are from André Ourednik's
[Historical Basemaps](https://github.com/aourednik/historical-basemaps)
collection and are distributed under GPL-3.0. See `LICENSE-GPL-3.0.txt`.
The 1100–1500 CE expansion is pinned to upstream revision
[`62d8f1a03a71f2d3ff17f2d166f7553f256bce68`](https://github.com/aourednik/historical-basemaps/commit/62d8f1a03a71f2d3ff17f2d166f7553f256bce68);
the archived file hashes are enforced by the integrity tests.

The `polished/world_*.geojson` snapshots preserve those historical features
and inland boundaries while clipping their coast-facing edges to vendored
copies of Natural Earth's public-domain 1:10m land, minor-island, and lake
geometry. Their pinned revision and checksums are recorded in
`vendor/natural-earth-vector/README.md`; generation requires no network
connection. A 0.005°
sub-pixel simplification keeps the browser payload manageable. Features that
cannot be safely intersected retain their original geometry rather than being
removed. Regenerate these files with `npm run data:polish`.

`world_0.geojson` uses the source's 1 BCE snapshot because the historical
calendar has no year zero. The remaining files are century snapshots from
100 CE through 1500 CE.

The terrain layer is a local tile pyramid derived from
[Natural Earth II with Shaded Relief and Water](https://www.naturalearthdata.com/downloads/10m-raster-data/10m-natural-earth-2/).
Natural Earth raster and vector data are public domain. Five JPEG resolution
levels from 1,350 × 675 through 21,600 × 10,800 keep terrain crisp while the
app loads only tiles near the visible viewport.

`natural-earth-2.jpg` is retained as a 4,800 × 2,400 lightweight loading
fallback beneath the tiles.
