#!/usr/bin/env node

/**
 * Offline coastline-polishing pipeline.
 *
 * Historical Basemaps provides the historical interpretation; Natural Earth
 * supplies only a modern, high-resolution land/water mask. This script clips
 * coastal edges but deliberately does not reconcile inland borders, overlaps,
 * disputed identities, or political reach. Keeping that distinction prevents a
 * visually precise coastline from being mistaken for precise historical truth.
 *
 * Generated files are checked in so the browser never downloads or intersects
 * global masks at runtime. Run `npm run data:polish` to regenerate them.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import polygonClipping from "polygon-clipping";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const YEARS = Array.from({ length: 16 }, (_, index) => index * 100);
const INPUT_DIR = path.join(PROJECT_ROOT, "public/data");
const OUTPUT_DIR = path.join(INPUT_DIR, "polished");
// 0.005° is sub-pixel at the app's 20× maximum zoom while substantially
// reducing intersection cost and payload size. Raising this value can create
// visible coastal faceting; lowering it makes the generated layer much larger.
const COAST_TOLERANCE = 0.005;
const MASK_FILES = {
  land: path.join(PROJECT_ROOT, "vendor/natural-earth-vector/ne_10m_land.geojson"),
  islands: path.join(PROJECT_ROOT, "vendor/natural-earth-vector/ne_10m_minor_islands.geojson"),
  lakes: path.join(PROJECT_ROOT, "vendor/natural-earth-vector/ne_10m_lakes.geojson"),
};

function geometryPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
}

function squaredSegmentDistance(point, start, end) {
  let x = start[0];
  let y = start[1];
  let dx = end[0] - x;
  let dy = end[1] - y;

  if (dx !== 0 || dy !== 0) {
    const position = ((point[0] - x) * dx + (point[1] - y) * dy) / (dx * dx + dy * dy);
    if (position > 1) {
      x = end[0];
      y = end[1];
    } else if (position > 0) {
      x += dx * position;
      y += dy * position;
    }
  }

  dx = point[0] - x;
  dy = point[1] - y;
  return dx * dx + dy * dy;
}

function simplifyStep(points, first, last, squaredTolerance, output) {
  let furthestSquaredDistance = squaredTolerance;
  let furthestIndex = 0;

  for (let index = first + 1; index < last; index += 1) {
    const squaredDistance = squaredSegmentDistance(points[index], points[first], points[last]);
    if (squaredDistance > furthestSquaredDistance) {
      furthestIndex = index;
      furthestSquaredDistance = squaredDistance;
    }
  }

  if (!furthestIndex) return;
  if (furthestIndex - first > 1) simplifyStep(points, first, furthestIndex, squaredTolerance, output);
  output.push(points[furthestIndex]);
  if (last - furthestIndex > 1) simplifyStep(points, furthestIndex, last, squaredTolerance, output);
}

function simplifyRing(ring, tolerance) {
  if (!tolerance || ring.length <= 5) return ring;
  const output = [ring[0]];
  simplifyStep(ring, 0, ring.length - 1, tolerance * tolerance, output);
  output.push(ring[ring.length - 1]);
  return output.length >= 4 ? output : ring;
}

function simplifyPolygon(polygon, tolerance) {
  return polygon.map((ring) => simplifyRing(ring, tolerance));
}

function polygonBounds(polygon) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const ring of polygon) {
    for (const [longitude, latitude] of ring) {
      west = Math.min(west, longitude);
      south = Math.min(south, latitude);
      east = Math.max(east, longitude);
      north = Math.max(north, latitude);
    }
  }
  return [west, south, east, north];
}

function boundsForPolygons(polygons) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const polygon of polygons) {
    const [west, south, east, north] = polygonBounds(polygon);
    bounds[0] = Math.min(bounds[0], west);
    bounds[1] = Math.min(bounds[1], south);
    bounds[2] = Math.max(bounds[2], east);
    bounds[3] = Math.max(bounds[3], north);
  }
  return bounds;
}

function boundsIntersect(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function indexedPolygons(collection, tolerance = 0) {
  // This is intentionally a small bounding-box index, not a full spatial tree.
  // Natural Earth's land/lake feature counts are low enough that the simpler
  // representation is fast and, importantly, easy to audit.
  return collection.features.flatMap((feature) =>
    geometryPolygons(feature.geometry).map((sourcePolygon) => {
      const polygon = simplifyPolygon(sourcePolygon, tolerance);
      return {
        polygon,
        bounds: polygonBounds(polygon),
      };
    }),
  );
}

function nearbyPolygons(index, bounds) {
  return index.filter((item) => boundsIntersect(item.bounds, bounds)).map((item) => item.polygon);
}

async function loadJson(source) {
  if (/^https?:\/\//.test(source)) {
    throw new Error(
      `Remote build inputs are intentionally disabled: ${source}. ` +
      "Download and document the file under vendor/ before using it.",
    );
  }
  return JSON.parse(await readFile(source, "utf8"));
}

function sourceFor(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index < 0 || !process.argv[index + 1]) return fallback;
  // Overrides are useful for auditing a proposed dataset update, but remain
  // local-only so normal generation can never change because a URL moved.
  return path.resolve(process.cwd(), process.argv[index + 1]);
}

function cleanedGeometry(polygons) {
  if (!polygons.length) return null;
  // d3-geo's spherical polygon convention is the inverse of RFC 7946:
  // exterior rings are clockwise and holes are counterclockwise.
  const d3Polygons = polygons.map((polygon) =>
    polygon.map((ring) => [...ring].reverse()),
  );
  return d3Polygons.length === 1
    ? { type: "Polygon", coordinates: d3Polygons[0] }
    : { type: "MultiPolygon", coordinates: d3Polygons };
}

await mkdir(OUTPUT_DIR, { recursive: true });

const [land, islands, lakes] = await Promise.all([
  loadJson(sourceFor("--land", MASK_FILES.land)),
  loadJson(sourceFor("--islands", MASK_FILES.islands)),
  loadJson(sourceFor("--lakes", MASK_FILES.lakes)),
]);
const landIndex = [
  ...indexedPolygons(land, COAST_TOLERANCE),
  ...indexedPolygons(islands, COAST_TOLERANCE),
];
const lakeIndex = indexedPolygons(lakes, COAST_TOLERANCE);

for (const year of YEARS) {
  const sourcePath = path.join(INPUT_DIR, `world_${year}.geojson`);
  const collection = JSON.parse(await readFile(sourcePath, "utf8"));
  const features = [];

  for (const feature of collection.features) {
    const recordedIdentity =
      feature.properties?.PARTOF ??
      feature.properties?.SUBJECTO ??
      feature.properties?.NAME ??
      feature.properties?.ABBREVN;
    if (!recordedIdentity || String(recordedIdentity).toLowerCase() === "unclaimed") {
      // Unnamed and explicitly unclaimed regions still carry information about
      // the source snapshot. Do not silently erase them while polishing.
      features.push(feature);
      continue;
    }
    const subject = geometryPolygons(feature.geometry);
    if (!subject.length) {
      // The current source is polygonal, but preserving an unexpected geometry
      // is safer than making the feature-count invariant depend on that fact.
      features.push(feature);
      continue;
    }
    const subjectBounds = boundsForPolygons(subject);
    const localLand = nearbyPolygons(landIndex, subjectBounds);
    if (!localLand.length) {
      features.push(feature);
      continue;
    }

    let clipped;
    try {
      clipped = polygonClipping.intersection(subject, localLand);
      if (!clipped.length) {
        features.push(feature);
        continue;
      }
      const clippedBounds = boundsForPolygons(clipped);
      const localLakes = nearbyPolygons(lakeIndex, clippedBounds);
      if (localLakes.length) clipped = polygonClipping.difference(clipped, localLakes);
    } catch (error) {
      // Robustness beats cosmetic polish: malformed or numerically awkward
      // intersections retain the original historical geometry.
      console.warn(`Keeping original geometry for ${year} ${feature.properties?.NAME ?? "feature"}: ${error.message}`);
      clipped = subject;
    }

    const geometry = cleanedGeometry(clipped);
    if (!geometry) {
      features.push(feature);
      continue;
    }
    features.push({
      ...feature,
      properties: {
        ...feature.properties,
        COAST_CLIPPED: true,
      },
      geometry,
    });
  }

  const output = {
    ...collection,
    name: `${collection.name ?? `world_${year}`} — coastline polished`,
    features,
  };
  await writeFile(path.join(OUTPUT_DIR, `world_${year}.geojson`), JSON.stringify(output));
  console.log(`${year}: ${collection.features.length} → ${features.length} features`);
}
