import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const MASKS = {
  "ne_10m_land.geojson": "1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416",
  "ne_10m_minor_islands.geojson": "8c933ca7a4760256bdc46408355706e39764b0fa01c160c28888b90b4faec29f",
  "ne_10m_lakes.geojson": "2d036f53dedec578001c5c30c2959ee7d4eebc1306900fa4367c49929ec8f2d9",
};

test("vendored Natural Earth masks match the reviewed upstream revision", async () => {
  for (const [filename, expectedHash] of Object.entries(MASKS)) {
    const contents = await readFile(
      new URL(`../vendor/natural-earth-vector/${filename}`, import.meta.url),
    );
    assert.equal(createHash("sha256").update(contents).digest("hex"), expectedHash);
    const parsed = JSON.parse(contents);
    assert.equal(parsed.type, "FeatureCollection");
    assert.ok(parsed.features.length > 0);
  }
});

test("data generators cannot silently fetch moving remote inputs", async () => {
  const scripts = await Promise.all([
    readFile(new URL("../scripts/build-polished-history.mjs", import.meta.url), "utf8"),
    readFile(new URL("../scripts/build-terrain-tiles.py", import.meta.url), "utf8"),
    readFile(new URL("../scripts/build-history-index.mjs", import.meta.url), "utf8"),
  ]);

  for (const source of scripts) {
    assert.doesNotMatch(source, /raw\.githubusercontent\.com/);
    assert.doesNotMatch(source, /\bfetch\s*\(/);
  }
  assert.match(scripts[0], /vendor\/natural-earth-vector/);
  assert.match(scripts[0], /Remote build inputs are intentionally disabled/);
});

test("guaranteed dataset evidence links to archived local files", async () => {
  const [history, route] = await Promise.all([
    readFile(new URL("../app/atlas/history.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/civilization/route.ts", import.meta.url), "utf8"),
  ]);
  for (const source of [history, route]) {
    assert.match(source, /url: `?["']?\/data\//);
    assert.match(source, /LICENSE-GPL-3\.0\.txt/);
    assert.doesNotMatch(source, /github\.com\/aourednik\/historical-basemaps\/blob/);
  }
});
