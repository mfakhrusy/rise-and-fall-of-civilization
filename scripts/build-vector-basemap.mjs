import { writeFile } from "node:fs/promises";
import { geoEquirectangular, geoPath } from "d3-geo";
import { feature } from "topojson-client";

const MAP_WIDTH = 1200;
const MAP_HEIGHT = 560;
const projection = geoEquirectangular()
  .scale(MAP_WIDTH / (2 * Math.PI))
  .translate([MAP_WIDTH / 2, MAP_HEIGHT / 2]);
const path = geoPath(projection).digits(2);

for (const level of ["50m", "10m"]) {
  const destination = new URL(`../public/data/natural-earth-land-${level}.path`, import.meta.url);
  const response = await fetch(`https://cdn.jsdelivr.net/npm/world-atlas@2/countries-${level}.json`);
  if (!response.ok) throw new Error(`Could not download the ${level} Natural Earth topology.`);
  const topology = await response.json();
  const land = feature(topology, topology.objects.land);
  const vectorPath = path(land);
  if (!vectorPath) throw new Error(`Could not project the ${level} Natural Earth land layer.`);
  await writeFile(destination, vectorPath);
}
