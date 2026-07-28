import assert from "node:assert/strict";
import test from "node:test";

import {
  fitViewToBounds,
  mapViewportMetrics,
  removeLabelCollisions,
  snapshotForYear,
  terrainLevelForZoom,
  wheelZoomFactor,
  yearFromUrl,
} from "../app/map-logic.ts";

test("normalizes URL years to the supported decade timeline", () => {
  assert.equal(yearFromUrl(null), null);
  assert.equal(yearFromUrl(""), null);
  assert.equal(yearFromUrl("not-a-year"), null);
  assert.equal(yearFromUrl("-20"), 0);
  assert.equal(yearFromUrl("814"), 810);
  assert.equal(yearFromUrl("1200"), 1200);
  assert.equal(yearFromUrl("1600"), 1500);
});

test("uses the latest source snapshot at or before the selected year", () => {
  assert.equal(snapshotForYear(0), 0);
  assert.equal(snapshotForYear(99), 0);
  assert.equal(snapshotForYear(100), 100);
  assert.equal(snapshotForYear(899), 800);
  assert.equal(snapshotForYear(1000), 1000);
  assert.equal(snapshotForYear(1499), 1400);
  assert.equal(snapshotForYear(1500), 1500);
});

test("accounts for horizontal and vertical SVG letterboxing", () => {
  const view = { x: 0, y: 0, width: 1200, height: 560 };
  assert.deepEqual(mapViewportMetrics({ width: 1200, height: 600 }, view), {
    scale: 1,
    offsetX: 0,
    offsetY: 20,
  });
  assert.deepEqual(mapViewportMetrics({ width: 1300, height: 560 }, view), {
    scale: 1,
    offsetX: 50,
    offsetY: 0,
  });
});

test("fits focused bounds at the map ratio and clamps them to the world", () => {
  const options = {
    mapWidth: 1200,
    mapHeight: 560,
    minimumWidth: 120,
    padding: 1.45,
  };
  const tiny = fitViewToBounds([4, 6, 5, 7], options);
  assert.equal(tiny.width, 120);
  assert.equal(tiny.height, 56);
  assert.equal(tiny.x, 0);
  assert.equal(tiny.y, 0);

  const bottomRight = fitViewToBounds([1195, 555, 1200, 560], options);
  assert.equal(bottomRight.x, 1080);
  assert.equal(bottomRight.y, 504);

  assert.deepEqual(fitViewToBounds([0, 0, 1200, 560], options), {
    x: 0,
    y: 0,
    width: 1200,
    height: 560,
  });
});

test("selects a crisp terrain level and rejects an empty pyramid", () => {
  assert.equal(terrainLevelForZoom(1, 5), 0);
  assert.equal(terrainLevelForZoom(1.01, 5), 1);
  assert.equal(terrainLevelForZoom(2, 5), 1);
  assert.equal(terrainLevelForZoom(2.01, 5), 2);
  assert.equal(terrainLevelForZoom(20, 5), 4);
  assert.throws(() => terrainLevelForZoom(1, 0), /at least one level/);
});

test("normalizes wheel and trackpad deltas into smooth bounded zoom factors", () => {
  assert.ok(wheelZoomFactor(-2, 0, 700) < 1);
  assert.ok(wheelZoomFactor(-2, 0, 700) > 0.99);
  assert.ok(wheelZoomFactor(2, 0, 700) > 1);

  // A conventional 100px mouse-wheel tick now responds at about the pace of
  // the original fixed step, while tiny trackpad deltas remain continuous.
  assert.ok(wheelZoomFactor(100, 0, 700) > 1.3);
  assert.ok(wheelZoomFactor(100, 0, 700) < 1.35);
  assert.ok(wheelZoomFactor(3, 1, 700) > 1.14);
  assert.equal(wheelZoomFactor(10_000, 0, 700), wheelZoomFactor(220, 0, 700));
  assert.equal(wheelZoomFactor(-10_000, 0, 700), wheelZoomFactor(-220, 0, 700));
});

test("collision filtering prioritizes candidates but always reveals forced labels", () => {
  const candidates = [
    { name: "Larger realm", point: [100, 100], area: 1000 },
    { name: "Small realm", point: [101, 100], area: 10 },
    { name: "Distant realm", point: [300, 100], area: 5 },
  ];

  assert.deepEqual(
    removeLabelCollisions(candidates, 2, new Set()).map(({ name }) => name),
    ["Larger realm", "Distant realm"],
  );
  assert.deepEqual(
    removeLabelCollisions(candidates, 2, new Set(["Small realm"])).map(({ name }) => name),
    ["Larger realm", "Small realm", "Distant realm"],
  );
});
