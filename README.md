# Chronicle Atlas

Chronicle Atlas is an interactive browser map for exploring civilizations,
polities, peoples, and cultural regions from the beginning of the Common Era
through 1500 CE. The map is the primary interface: choose a decade, zoom or
drag, select a territory or city, and inspect the available evidence and
citations.

The application favors explicit uncertainty over false precision. Its colored
territories come from century snapshots, coastlines are cosmetically aligned
to a modern public-domain land mask, and overlaps are retained when the source
models concurrent political reach or cultural identity. The detail timeline
separately combines structured attestation, formation, transition, and ending
claims with statement-level provenance; it retains competing dates and never
relabels the first or last map snapshot as a civilization's rise or fall.

## Screenshots

### Map-first exploration

![Chronicle Atlas focused on the Eastern Roman Empire at 540 CE, with terrain, cities, historical territories, and the sourced overview panel](docs/screenshots/chronicle-atlas-overview.jpg)

### Sourced mapped chronology

![The Eastern Roman Empire timeline showing the source snapshots in which it appears and direct links to each archived geometry file](docs/screenshots/chronicle-atlas-timeline.jpg)

These are original project captures. Their underlying Historical Basemaps
geometry is credited to André Ourednik and contributors under
[GPL-3.0](public/data/LICENSE-GPL-3.0.txt); Natural Earth terrain is public
domain. Full processing and attribution details are recorded in
[public/data/README.md](public/data/README.md).

## Local development

Requirements: Node.js 22.13 or newer and npm.

```sh
npm install
npm run dev
```

Open <http://localhost:3000>. Other useful commands:

```sh
npm test        # production build plus behavioral and data-integrity tests
npm run lint    # static lint checks
npm run build   # production build only
```

## Data generation

Checked-in generated data makes the app fast and usable without third-party map
requests at runtime.

- `npm run data:polish` rebuilds `public/data/polished/` by clipping source
  historical polygons to the checked-in Natural Earth land, island, and lake
  masks under `vendor/`. It performs no network requests.
- `python3 scripts/build-terrain-tiles.py SOURCE.tif` rebuilds the local terrain
  pyramid from an official Natural Earth II raster.
- Generated directories should not be hand-edited. Change the relevant script,
  regenerate, and run the tests so source-feature coverage remains intact.
- Remote build inputs are prohibited. Vendor an immutable copy, record its
  upstream revision and SHA-256, and add it to the integrity tests.

Historical territory data is from
[Historical Basemaps](https://github.com/aourednik/historical-basemaps) under
GPL-3.0. Natural Earth terrain and land masks are public domain. City markers
link to their individual Britannica or UNESCO references in `app/cities.ts`.
Historical-event dates are drawn from Wikidata statements, including any
attached source URL, named work, precision, and uncertainty qualifier. The UI
shows source language when the structured record supplies it and flags narrow
or unlabeled evidence instead of treating English-language availability as
consensus. Wikipedia articles in several languages are exposed as research
entry points, not as substitutes for event-level scholarship.
See [public/data/README.md](public/data/README.md) for the data-specific record.

## Maintainer guide

[ARCHITECTURE.md](ARCHITECTURE.md) records the non-obvious product and
engineering decisions: projections, year semantics, uncertainty, overlaps,
performance, citations, responsive behavior, and generated-data invariants.
Read it before replacing the projection, boundary dataset, citation pipeline,
or pointer/zoom implementation.

## Acknowledgments

Chronicle Atlas was designed and built by Fahru with assistance from OpenAI
Codex as an AI development collaborator across interface implementation,
research organization, testing, performance work, and documentation. Product
decisions, source selection, and responsibility for the published project
remain with the maintainer.
