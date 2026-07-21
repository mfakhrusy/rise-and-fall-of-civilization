import { readFile, writeFile } from "node:fs/promises";

const years = Array.from({ length: 11 }, (_, index) => index * 100);
const index = {};

const nameOf = (feature) => {
  const properties = feature.properties ?? {};
  const candidate =
    properties.PARTOF ||
    properties.SUBJECTO ||
    properties.NAME ||
    properties.ABBREVN;
  if (!candidate || candidate === true || candidate === "true") return null;
  return String(candidate).trim();
};

for (const year of years) {
  const source = await readFile(`public/data/world_${year}.geojson`, "utf8");
  const collection = JSON.parse(source);
  const names = new Set(collection.features.map(nameOf).filter(Boolean));

  for (const name of names) {
    index[name] ??= [];
    index[name].push(year);
  }
}

await writeFile(
  "public/data/index.json",
  `${JSON.stringify({ years, civilizations: index })}\n`,
);
