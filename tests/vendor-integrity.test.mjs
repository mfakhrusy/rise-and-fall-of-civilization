import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const MASKS = {
  "ne_10m_land.geojson": "1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416",
  "ne_10m_minor_islands.geojson": "8c933ca7a4760256bdc46408355706e39764b0fa01c160c28888b90b4faec29f",
  "ne_10m_lakes.geojson": "2d036f53dedec578001c5c30c2959ee7d4eebc1306900fa4367c49929ec8f2d9",
};

const EXPANSION_SNAPSHOTS = {
  "world_1100.geojson": "0fca96ef7c2b5beb0ad26d514f0ab4c4921d4156b58dd8f757671cbd6e4e054a",
  "world_1200.geojson": "83489587ee19a4eecf80565197511315441a804b8245cf0337b11b193d414beb",
  "world_1300.geojson": "ba66ea1ab75b5b31405a9e8668cbcd7bf054e658357163d0ead95ef2d0b1ecec",
  "world_1400.geojson": "9349daa1afe05e4b73c56e31735bf8c13625bd35b7a23f17aa2f3a4bc672a20f",
  "world_1500.geojson": "e59ac978dc15844089ecd4ef9e10d8f07b059197aa50505d2759fb14c08bb9d0",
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

test("1100–1500 snapshots match the pinned Historical Basemaps revision", async () => {
  for (const [filename, expectedHash] of Object.entries(EXPANSION_SNAPSHOTS)) {
    const contents = await readFile(
      new URL(`../public/data/${filename}`, import.meta.url),
    );
    assert.equal(
      createHash("sha256").update(contents).digest("hex"),
      expectedHash,
    );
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
