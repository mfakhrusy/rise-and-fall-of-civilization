# Historical map data

The `world_*.geojson` snapshots are from André Ourednik's
[Historical Basemaps](https://github.com/aourednik/historical-basemaps)
collection and are distributed under GPL-3.0. See `LICENSE-GPL-3.0.txt`.

`world_0.geojson` uses the source's 1 BCE snapshot because the historical
calendar has no year zero. The remaining files are century snapshots from
100 CE through 1000 CE.

`natural-earth-land-50m.path` and `natural-earth-land-10m.path` are projected
SVG path editions of [Natural Earth](https://www.naturalearthdata.com/) Admin 0
land geometry generated from the
[world-atlas](https://github.com/topojson/world-atlas) package. Natural Earth
vector data are public domain. The app uses the 1:50m geometry at normal scale
and lazily loads the 1:10m geometry at deep zoom, keeping coastlines sharp
without loading raster map tiles or requiring a map-service token. Run
`npm run data:basemap` to regenerate both vector assets from their published
TopoJSON source.
