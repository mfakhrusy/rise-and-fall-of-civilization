# Vendored Natural Earth vector masks

These files are immutable local inputs to
`scripts/build-polished-history.mjs`. The generator does not download data at
runtime and rejects URL overrides.

Upstream repository:
<https://github.com/nvkelso/natural-earth-vector>

Vendored revision:
[`ca96624a56bd078437bca8184e78163e5039ad19`](https://github.com/nvkelso/natural-earth-vector/commit/ca96624a56bd078437bca8184e78163e5039ad19),
committed 2022-06-02.

Files were copied from that revision's `geojson/` directory:

| File | SHA-256 |
| --- | --- |
| `ne_10m_land.geojson` | `1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416` |
| `ne_10m_minor_islands.geojson` | `8c933ca7a4760256bdc46408355706e39764b0fa01c160c28888b90b4faec29f` |
| `ne_10m_lakes.geojson` | `2d036f53dedec578001c5c30c2959ee7d4eebc1306900fa4367c49929ec8f2d9` |

Natural Earth data is public domain. The upstream repository includes the
project's full public-domain terms and credits.

To update these inputs, choose and document an explicit upstream commit,
replace all affected files together, update the checksums here and in
`tests/vendor-integrity.test.mjs`, regenerate polished snapshots, review the
geographic diff, and run `npm test`.
