import type { HistoricalEvent } from "../historical-timeline";
import type { CivilizationBrief, HistoryFeature } from "./types";

// Historical Basemaps labels often use transliterations, abbreviations, or
// umbrella names that are not canonical encyclopedia article titles. Keep
// explicit mappings auditable rather than hiding fuzzy matching in the UI.
const REFERENCE_TITLES: Record<string, string> = {
  Han: "Han dynasty",
  "Eastern Roman Empire": "Byzantine Empire",
  "Empire of Ghana": "Ghana Empire",
  Ghana: "Ghana Empire",
  "Imperial Japan (Fujiwara)": "Heian period",
  Yamato: "Yamato period",
  "Toba Wei": "Northern Wei",
  Ruanruan: "Rouran Khaganate",
  Koguryo: "Goguryeo",
  Paekche: "Baekje",
  "Teotihuacàn": "Teotihuacan",
  "Monte Albàn": "Monte Albán",
  "Huari Empire": "Wari Empire",
  "Tiahuanaco Empire": "Tiwanaku Empire",
  "Chimú Empire": "Chimor",
  "Buyid Emirate": "Buyid dynasty",
  "Buwayhid Emirates": "Buyid dynasty",
  "Dutchy of Benevento": "Duchy of Benevento",
  Burgandy: "Kingdom of Burgundy",
  Basks: "Basques",
  Turingians: "Thuringii",
  Sveves: "Suebi",
  Burgunds: "Burgundians",
  Xixia: "Western Xia",
  "Expansionist Kingdom of Merina": "Merina Kingdom",
  Mascat: "Muscat",
  Maskat: "Muscat",
  "Caloosahatchee cultureure": "Caloosahatchee culture",
  "Eastern North Amercian hunter-gatherers": "Eastern Woodlands",
  "North American Pacifi foraging, hunting and fishing peoples": "Indigenous peoples of the Pacific Northwest Coast",
  "Plateau fichers and hunter gatherers": "Indigenous peoples of the Northwest Plateau",
  "Kwarizm-Shah": "Khwarazmian Empire",
  "Mamluke Sultanate": "Mamluk Sultanate",
  "Khoiasan": "Khoisan",
  "Scottland": "Scotland",
  "Cherookee": "Cherokee",
  "Tlinoit": "Tlingit",
  "Rajastan": "Rajasthan",
  "Emirate of the White Sheep Turks": "Aq Qoyunlu",
  "Ming Chinese Empire": "Ming dynasty",
  "Congo": "Kingdom of Kongo",
  "Mwenemutapa": "Kingdom of Mutapa",
};

export async function fetchWikidataBrief(
  name: string,
  signal: AbortSignal,
): Promise<CivilizationBrief> {
  // This client-side fallback is intentionally modest: the server route can
  // provide a cited overview, Wikidata can provide a structured identity, and
  // datasetBrief is the guaranteed final provenance record. A failed knowledge
  // lookup must never turn a mapped polygon into an unexplained "unavailable".
  const query = new URLSearchParams({
    origin: "*",
    action: "wbsearchentities",
    search: REFERENCE_TITLES[name] ?? name,
    language: "en",
    uselang: "en",
    type: "item",
    limit: "5",
    format: "json",
  });
  const response = await fetch(`https://www.wikidata.org/w/api.php?${query}`, { signal });
  if (!response.ok) throw new Error("No Wikidata match");
  const data = (await response.json()) as {
    search?: Array<{
      id: string;
      label: string;
      description?: string;
      concepturi: string;
    }>;
  };
  const result = data.search?.find((item) => item.description);
  if (!result?.description) throw new Error("No Wikidata description");
  return {
    status: "wikidata-record",
    title: result.label,
    brief: `${result.label} is described by Wikidata as ${result.description.replace(/\.$/, "")}. This is a structured-data fallback; consult the linked entity and its referenced statements before relying on it for detailed interpretation.`,
    sources: [
      {
        title: `Wikidata — ${result.label}`,
        publisher: "Wikimedia Foundation",
        url: result.concepturi,
        note: "Structured entity record; individual claims may include their own references.",
      },
    ],
  };
}

export function datasetBrief(name: string, snapshot: number): CivilizationBrief {
  const sourceFilename = `world_${snapshot}.geojson`;
  return {
    status: "dataset-record",
    title: name,
    brief:
      name === "Unrecorded region"
        ? `This polygon appears without a usable historical label in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The app preserves the source geometry but does not infer an identity for it.`
        : `${name} is recorded as a mapped polity, people, or cultural region in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The dataset does not supply enough feature-level bibliography for a more specific claim, so this entry is deliberately limited to the mapped record.`,
    sources: [
      {
        title: `Archived Historical Basemaps — ${sourceFilename}`,
        publisher: "André Ourednik and contributors",
        url: `/data/${sourceFilename}`,
        note: `Local immutable GeoJSON snapshot containing this label and geometry${snapshot === 0 ? "; the source represents 1 BCE" : ""}.`,
      },
      {
        title: "Local dataset methodology and provenance",
        publisher: "Chronicle Atlas",
        url: "/methodology",
        note: "Locally archived snapshot convention, processing notes, licenses, and upstream attribution.",
      },
      {
        title: "Archived GPL-3.0 dataset license",
        publisher: "Free Software Foundation",
        url: "/data/LICENSE-GPL-3.0.txt",
        note: "Local copy of the license governing the included historical boundary data.",
      },
    ],
  };
}

export function inferenceFor(name: string, precision: string | null) {
  const normalized = name.toLowerCase();
  const confidence = precision ?? "approximate";
  if (/culture|complex|hopewell|nazca|moche|teotihu|monte|archaeolog/.test(normalized)) {
    return `This is best read as an archaeological distribution zone, usually reconstructed from recurring material evidence such as settlement patterns, ceramics, burials, monuments, and trade. Its ${confidence} boundary is not evidence of a single surveyed frontier.`;
  }
  if (/hunter|gatherer|people|tribe|ainu|saami|kho|polynesian|austronesian/.test(normalized)) {
    return `This is best read as a broad cultural or population zone, commonly inferred from archaeology, language, ethnography, subsistence patterns, and settlement evidence. The ${confidence} outline may overlap neighboring identities and should not be treated as exclusive sovereignty.`;
  }
  if (/empire|kingdom|dynasty|state|caliphate|emirate|duchy|republic|roman|han/.test(normalized)) {
    return `This is best read as reconstructed political reach: historians typically compare chronicles, administrative records, tribute or taxation, military control, archaeology, and earlier historical maps. A ${confidence} outline can include tributaries or intermittent influence rather than uniform day-to-day rule.`;
  }
  return `This geometry is a cartographic synthesis rather than a surveyed ancient border. Historians may combine written records, archaeology, linguistic or ethnographic evidence, and earlier maps; the source classifies this outline as ${confidence}.`;
}

export const cleanName = (feature: HistoryFeature) => {
  const properties = feature.properties ?? {};
  // Group/color identity prefers the polity named by PARTOF over the local
  // feature label. That is why several provinces can share one sidebar entry
  // and one color while featureLabel still exposes the region-specific name.
  const candidate =
    properties.PARTOF ||
    properties.SUBJECTO ||
    properties.NAME ||
    properties.ABBREVN;
  if (!candidate || candidate === true || candidate === "true") return null;
  return String(candidate).trim();
};

export const featureLabel = (feature: HistoryFeature) => {
  const properties = feature.properties ?? {};
  return String(
    properties.NAME ||
      properties.ABBREVN ||
      properties.SUBJECTO ||
      properties.PARTOF ||
      "Unrecorded region",
  );
};

export const formatAtlasYear = (value: number) =>
  value === 0 ? "1 BCE" : `${value} CE`;

const ordinal = (value: number) => {
  const remainder100 = value % 100;
  if (remainder100 >= 11 && remainder100 <= 13) return `${value}th`;
  if (value % 10 === 1) return `${value}st`;
  if (value % 10 === 2) return `${value}nd`;
  if (value % 10 === 3) return `${value}rd`;
  return `${value}th`;
};

export const formatHistoricalDate = (event: HistoricalEvent) => {
  const { year, month, day, precision, approximate } = event.date;
  const era = year < 0 ? "BCE" : "CE";
  const absoluteYear = Math.abs(year);
  let label: string;

  if (precision === "millennium") {
    label = `${ordinal(Math.max(1, Math.ceil(absoluteYear / 1000)))} millennium ${era}`;
  } else if (precision === "century") {
    label = `${ordinal(Math.max(1, Math.ceil(absoluteYear / 100)))} century ${era}`;
  } else if (precision === "decade") {
    label = `${Math.floor(absoluteYear / 10) * 10}s ${era}`;
  } else if (precision === "day" && month && day) {
    const monthName = new Intl.DateTimeFormat("en", {
      month: "short",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2000, month - 1, 1)));
    label = `${day} ${monthName} ${absoluteYear} ${era}`;
  } else if (precision === "month" && month) {
    const monthName = new Intl.DateTimeFormat("en", {
      month: "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2000, month - 1, 1)));
    label = `${monthName} ${absoluteYear} ${era}`;
  } else {
    label = `${absoluteYear} ${era}`;
  }

  // Coarse decade/century/millennium precision is already expressed by the
  // label itself. "c." is reserved for an explicit approximation qualifier.
  return approximate ? `c. ${label}` : label;
};
