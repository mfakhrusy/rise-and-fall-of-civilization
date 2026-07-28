import assert from "node:assert/strict";
import { access, readFile, stat } from "node:fs/promises";
import test from "node:test";

import { HISTORICAL_CITIES } from "../app/cities.ts";

const YEARS = Array.from({ length: 16 }, (_, index) => index * 100);

const recordedIdentity = (feature) =>
  feature.properties?.PARTOF ??
  feature.properties?.SUBJECTO ??
  feature.properties?.NAME ??
  feature.properties?.ABBREVN ??
  null;

function visitPositions(coordinates, callback) {
  if (
    Array.isArray(coordinates) &&
    coordinates.length >= 2 &&
    typeof coordinates[0] === "number" &&
    typeof coordinates[1] === "number"
  ) {
    callback(coordinates);
    return;
  }
  for (const child of coordinates ?? []) visitPositions(child, callback);
}

function polygonRings(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

for (const year of YEARS) {
  test(`polished ${year} snapshot preserves source coverage and valid coordinates`, async () => {
    const [sourceText, polishedText] = await Promise.all([
      readFile(new URL(`../public/data/world_${year}.geojson`, import.meta.url), "utf8"),
      readFile(new URL(`../public/data/polished/world_${year}.geojson`, import.meta.url), "utf8"),
    ]);
    const source = JSON.parse(sourceText);
    const polished = JSON.parse(polishedText);

    assert.equal(polished.features.length, source.features.length);
    assert.deepEqual(
      polished.features.map(recordedIdentity),
      source.features.map(recordedIdentity),
      "polishing must not remove, reorder, or rename historical features",
    );
    assert.ok(
      polished.features.some((feature) => feature.properties?.COAST_CLIPPED === true),
      "each snapshot should contain at least one successfully refined coastline",
    );

    for (const feature of polished.features) {
      assert.ok(feature.geometry, "every historical feature needs geometry");
      assert.ok(
        feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon",
        `unexpected geometry type: ${feature.geometry.type}`,
      );
      visitPositions(feature.geometry.coordinates, ([longitude, latitude]) => {
        assert.ok(Number.isFinite(longitude) && longitude >= -180 && longitude <= 180);
        assert.ok(Number.isFinite(latitude) && latitude >= -90 && latitude <= 90);
      });
      for (const ring of polygonRings(feature.geometry)) {
        assert.ok(ring.length >= 4, "GeoJSON linear rings need at least four positions");
        assert.deepEqual(ring[0], ring.at(-1), "GeoJSON linear rings must be closed");
      }
    }
  });
}

test("city markers have unique IDs, coherent display ranges, and direct sources", () => {
  assert.equal(new Set(HISTORICAL_CITIES.map(({ id }) => id)).size, HISTORICAL_CITIES.length);
  for (const city of HISTORICAL_CITIES) {
    const [longitude, latitude] = city.coordinates;
    assert.ok(Number.isFinite(longitude) && longitude >= -180 && longitude <= 180);
    assert.ok(Number.isFinite(latitude) && latitude >= -90 && latitude <= 90);
    assert.ok(city.from >= 0 && city.from <= city.to && city.to <= 1500);
    assert.match(city.source.url, /^https:\/\//);
    assert.ok(city.summary.length >= 40);
  }
});

test("history index covers every century through the public timeline endpoint", async () => {
  const historyIndex = JSON.parse(
    await readFile(new URL("../public/data/index.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(historyIndex.years, YEARS);
  assert.ok(
    Object.values(historyIndex.civilizations).some((years) => years.includes(1500)),
    "at least one indexed civilization must be available at the 1500 endpoint",
  );
  for (const years of Object.values(historyIndex.civilizations)) {
    assert.ok(years.length > 0);
    assert.ok(years.every((year) => YEARS.includes(year)));
    assert.deepEqual(years, [...years].sort((a, b) => a - b));
  }
});

test("terrain manifest matches a complete doubling tile pyramid", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../public/data/terrain/manifest.json", import.meta.url), "utf8"),
  );
  assert.equal(manifest.tileSize, 512);
  assert.equal(manifest.license, "Public domain");
  assert.equal(manifest.levels.length, 5);

  for (const [index, level] of manifest.levels.entries()) {
    assert.equal(level.level, index);
    assert.equal(level.height, level.width / 2);
    assert.equal(level.columns, Math.ceil(level.width / manifest.tileSize));
    assert.equal(level.rows, Math.ceil(level.height / manifest.tileSize));
    if (index > 0) assert.equal(level.width, manifest.levels[index - 1].width * 2);

    for (let row = 0; row < level.rows; row += 1) {
      for (let column = 0; column < level.columns; column += 1) {
        const tile = new URL(
          `../public/data/terrain/${level.level}/${row}/${column}.jpg`,
          import.meta.url,
        );
        await access(tile);
        assert.ok((await stat(tile)).size > 0, `empty terrain tile ${tile.pathname}`);
      }
    }
  }
});
