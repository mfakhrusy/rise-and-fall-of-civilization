"use client";

import { geoEquirectangular, geoGraticule10, geoPath } from "d3-geo";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HISTORICAL_CITIES, type HistoricalCity } from "./cities";
import type { HistoricalEvent } from "./historical-timeline";
import {
  ATLAS_YEAR_MAX,
  ATLAS_YEAR_MIN,
  ATLAS_YEAR_STEP,
  fitViewToBounds,
  type MapView,
  mapViewportMetrics,
  removeLabelCollisions,
  snapshotForYear,
  terrainLevelForZoom,
  wheelZoomFactor,
  yearFromUrl,
} from "./map-logic";

type HistoryFeature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;
type HistoryCollection = GeoJSON.FeatureCollection<
  GeoJSON.Geometry,
  Record<string, unknown>
>;

type HistoryIndex = {
  years: number[];
  civilizations: Record<string, number[]>;
};

type CivilizationBrief = {
  status: "reference-overview" | "wikidata-record" | "dataset-record";
  title?: string;
  description?: string | null;
  brief?: string;
  reviewedAt?: string | null;
  chronology?: {
    entityId: string;
    revision: number | null;
    url: string;
    events: HistoricalEvent[];
  } | null;
  perspectives?: Array<{
    language: string;
    title: string;
    url: string;
    note: string;
  }>;
  sources: Array<{
    title: string;
    publisher: string;
    url: string;
    note: string;
    language?: string | null;
  }>;
};

type DetailTab = "overview" | "timeline" | "evidence";
type ZoomRenderMode = "in" | "out";

const SNAPSHOTS = Array.from({ length: 11 }, (_, index) => index * 100);
const MAP_WIDTH = 1200;
const MAP_HEIGHT = 560;
const MAP_MIN_VIEW_WIDTH = 60;
// Sidebar focus stops at 10× even though manual zoom reaches 20×. This keeps
// some geographic context around islands and other very small territories.
const MAP_FOCUS_MIN_VIEW_WIDTH = 120;
const TERRAIN_TILE_SIZE = 512;
const TERRAIN_TILE_OVERSCAN = 2;
const ZOOM_COMMIT_DELAY = 180;
const TERRAIN_LEVELS = [
  { level: 0, width: 1350, height: 675, columns: 3, rows: 2 },
  { level: 1, width: 2700, height: 1350, columns: 6, rows: 3 },
  { level: 2, width: 5400, height: 2700, columns: 11, rows: 6 },
  { level: 3, width: 10800, height: 5400, columns: 22, rows: 11 },
  { level: 4, width: 21600, height: 10800, columns: 43, rows: 22 },
] as const;
type TerrainLevel = (typeof TERRAIN_LEVELS)[number];
type TerrainBounds = { x: number; y: number; width: number; height: number };

const terrainTile = (
  level: TerrainLevel,
  row: number,
  column: number,
  bounds: TerrainBounds,
) => {
  const sourceX = column * TERRAIN_TILE_SIZE;
  const sourceY = row * TERRAIN_TILE_SIZE;
  const sourceWidth = Math.min(TERRAIN_TILE_SIZE, level.width - sourceX);
  const sourceHeight = Math.min(TERRAIN_TILE_SIZE, level.height - sourceY);
  return {
    key: `${level.level}-${row}-${column}`,
    href: `/data/terrain/${level.level}/${row}/${column}.jpg`,
    x: bounds.x + (sourceX / level.width) * bounds.width,
    y: bounds.y + (sourceY / level.height) * bounds.height,
    width: (sourceWidth / level.width) * bounds.width,
    height: (sourceHeight / level.height) * bounds.height,
  };
};
const CITY_ZOOM_THRESHOLD = 1.5;
const SIDEBAR_DEFAULT = 360;
const SIDEBAR_MIN = 320;
const SIDEBAR_MAX = 620;
const DETAIL_DEFAULT = 420;
const DETAIL_MIN = 180;
const DETAIL_MAX = 700;
const INSPECTOR_FIXED_SPACE = 250;
const MAP_MIN_SCREEN_WIDTH = 520;
const FEATURE_COLORS = [
  "#ef8354",
  "#f6bd60",
  "#84a59d",
  "#f28482",
  "#8ecae6",
  "#cdb4db",
  "#90be6d",
  "#ff9f1c",
  "#b8c0ff",
  "#e07a5f",
  "#43aa8b",
  "#f4a261",
  "#a8dadc",
  "#d4a373",
  "#e9c46a",
];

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
};

async function fetchWikidataBrief(name: string, signal: AbortSignal): Promise<CivilizationBrief> {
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
    search?: Array<{ id: string; label: string; description?: string; concepturi: string }>;
  };
  const result = data.search?.find((item) => item.description);
  if (!result?.description) throw new Error("No Wikidata description");
  return {
    status: "wikidata-record",
    title: result.label,
    brief: `${result.label} is described by Wikidata as ${result.description.replace(/\.$/, "")}. This is a structured-data fallback; consult the linked entity and its referenced statements before relying on it for detailed interpretation.`,
    sources: [
      { title: `Wikidata — ${result.label}`, publisher: "Wikimedia Foundation", url: result.concepturi, note: "Structured entity record; individual claims may include their own references." },
    ],
  };
}

function datasetBrief(name: string, snapshot: number): CivilizationBrief {
  const sourceFilename = `world_${snapshot}.geojson`;
  return {
    status: "dataset-record",
    title: name,
    brief:
      name === "Unrecorded region"
        ? `This polygon appears without a usable historical label in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The app preserves the source geometry but does not infer an identity for it.`
        : `${name} is recorded as a mapped polity, people, or cultural region in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The dataset does not supply enough feature-level bibliography for a more specific claim, so this entry is deliberately limited to the mapped record.`,
    sources: [
      { title: `Archived Historical Basemaps — ${sourceFilename}`, publisher: "André Ourednik and contributors", url: `/data/${sourceFilename}`, note: `Local immutable GeoJSON snapshot containing this label and geometry${snapshot === 0 ? "; the source represents 1 BCE" : ""}.` },
      { title: "Local dataset methodology and provenance", publisher: "Chronicle Atlas", url: "/data/README.md", note: "Locally archived snapshot convention, processing notes, licenses, and upstream attribution." },
      { title: "Archived GPL-3.0 dataset license", publisher: "Free Software Foundation", url: "/data/LICENSE-GPL-3.0.txt", note: "Local copy of the license governing the included historical boundary data." },
    ],
  };
}

function inferenceFor(name: string, precision: string | null) {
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

const cleanName = (feature: HistoryFeature) => {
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

const featureLabel = (feature: HistoryFeature) => {
  const properties = feature.properties ?? {};
  return String(
    properties.NAME ||
      properties.ABBREVN ||
      properties.SUBJECTO ||
      properties.PARTOF ||
      "Unrecorded region",
  );
};

const formatAtlasYear = (value: number) => value === 0 ? "1 BCE" : `${value} CE`;

const ordinal = (value: number) => {
  const remainder100 = value % 100;
  if (remainder100 >= 11 && remainder100 <= 13) return `${value}th`;
  if (value % 10 === 1) return `${value}st`;
  if (value % 10 === 2) return `${value}nd`;
  if (value % 10 === 3) return `${value}rd`;
  return `${value}th`;
};

const formatHistoricalDate = (event: HistoricalEvent) => {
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
    const monthName = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" })
      .format(new Date(Date.UTC(2000, month - 1, 1)));
    label = `${day} ${monthName} ${absoluteYear} ${era}`;
  } else if (precision === "month" && month) {
    const monthName = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" })
      .format(new Date(Date.UTC(2000, month - 1, 1)));
    label = `${monthName} ${absoluteYear} ${era}`;
  } else {
    label = `${absoluteYear} ${era}`;
  }

  // Coarse decade/century/millennium precision is already expressed by the
  // label itself. "c." is reserved for an explicit approximation qualifier or
  // coarse dates represented by the structured source.
  return approximate ? `c. ${label}` : label;
};

const colorFor = (name: string | null) => {
  if (!name || name.toLowerCase() === "unclaimed") return "#465159";
  // A stable string hash keeps a civilization's color consistent across
  // snapshots without maintaining a fragile hand-authored color registry.
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return FEATURE_COLORS[hash % FEATURE_COLORS.length];
};

export default function Home() {
  const [year, setYear] = useState(0);
  const [hasRestoredYear, setHasRestoredYear] = useState(false);
  const [collection, setCollection] = useState<HistoryCollection | null>(null);
  const [historyIndex, setHistoryIndex] = useState<HistoryIndex | null>(null);
  const [selected, setSelected] = useState<string | null>("Roman Empire");
  const [selectedFeature, setSelectedFeature] = useState<HistoryFeature | null>(null);
  const [search, setSearch] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [mapView, setMapView] = useState<MapView>({ x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  const [isPanning, setIsPanning] = useState(false);
  const [showTerrain, setShowTerrain] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showCities, setShowCities] = useState(true);
  const [selectedCity, setSelectedCity] = useState<HistoricalCity | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [detailHeight, setDetailHeight] = useState(DETAIL_DEFAULT);
  const [isResizingDetail, setIsResizingDetail] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [isInfoClosing, setIsInfoClosing] = useState(false);
  const [brief, setBrief] = useState<CivilizationBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [hoveredTerritory, setHoveredTerritory] = useState<{
    name: string;
    point: [number, number];
  } | null>(null);
  const cache = useRef(new Map<number, HistoryCollection>());
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mapContentRef = useRef<SVGGElement | null>(null);
  // React state is intentionally not the source of truth during an active
  // gesture. This ref tracks the most recent visual view, including a pending
  // wheel frame that has not yet been committed to React.
  const mapViewRef = useRef<MapView>({ x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  const panStart = useRef<{
    clientX: number;
    clientY: number;
    unitsPerPixel: number;
    view: MapView;
  } | null>(null);
  const panFrame = useRef<number | null>(null);
  const pendingPanView = useRef<MapView | null>(null);
  const zoomFrame = useRef<number | null>(null);
  const zoomCommitTimer = useRef<number | null>(null);
  const pendingZoomView = useRef<MapView | null>(null);
  // A wheel gesture never changes the map element's screen rectangle, so cache
  // the layout read until the gesture commits. Reading it for every high-rate
  // trackpad event can force repeated style/layout work on the main thread.
  const wheelViewportRect = useRef<DOMRect | null>(null);
  // The temporary compositor transform is always relative to the last
  // declarative SVG viewBox, not to an intermediate wheel event.
  const zoomBaseView = useRef<MapView | null>(null);
  // Zoom-in and zoom-out need different rendering strategies. Scaling up a
  // cached viewport is cheap, but scaling it down reveals geography Chrome
  // never rasterized. Remember the active direction so a reversal can commit
  // the current visual view before switching strategies.
  const zoomRenderMode = useRef<ZoomRenderMode | null>(null);
  const sidebarResizeStart = useRef<{ clientX: number; width: number } | null>(null);
  const detailResizeStart = useRef<{ clientY: number; height: number } | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const infoCloseTimer = useRef<number | null>(null);
  const didPan = useRef(false);
  const snapshot = snapshotForYear(year);
  const zoomLevel = MAP_WIDTH / mapView.width;
  const citiesVisible = showCities && zoomLevel >= CITY_ZOOM_THRESHOLD;

  useEffect(() => () => {
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    if (zoomFrame.current !== null) window.cancelAnimationFrame(zoomFrame.current);
    if (zoomCommitTimer.current !== null) window.clearTimeout(zoomCommitTimer.current);
    if (infoCloseTimer.current !== null) window.clearTimeout(infoCloseTimer.current);
  }, []);

  useEffect(() => {
    mapViewRef.current = mapView;
  }, [mapView]);

  useEffect(() => {
    const savedYear = yearFromUrl(new URLSearchParams(window.location.search).get("year"));
    const frame = window.requestAnimationFrame(() => {
      if (savedYear !== null) setYear(savedYear);
      setHasRestoredYear(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!hasRestoredYear) return;
    // replaceState avoids adding a browser-history entry for every slider tick.
    // The URL remains shareable/refresh-safe without making Back unusable.
    const url = new URL(window.location.href);
    url.searchParams.set("year", String(year));
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [hasRestoredYear, year]);

  useEffect(() => {
    const maximumWidth = () => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, window.innerWidth - MAP_MIN_SCREEN_WIDTH));
    const storedWidth = Number(window.localStorage.getItem("chronicle-atlas-sidebar-width"));
    let storedWidthFrame: number | null = null;
    if (Number.isFinite(storedWidth) && storedWidth >= SIDEBAR_MIN) {
      storedWidthFrame = window.requestAnimationFrame(() => {
        setSidebarWidth(Math.min(storedWidth, maximumWidth()));
      });
    }
    const keepMapVisible = () => setSidebarWidth((current) => Math.min(current, maximumWidth()));
    window.addEventListener("resize", keepMapVisible);
    return () => {
      if (storedWidthFrame !== null) window.cancelAnimationFrame(storedWidthFrame);
      window.removeEventListener("resize", keepMapVisible);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem("chronicle-atlas-sidebar-width", String(Math.round(sidebarWidth)));
  }, [sidebarWidth]);

  const constrainDetailHeight = useCallback((height: number) => {
    const inspectorHeight = inspectorRef.current?.getBoundingClientRect().height ?? (DETAIL_MAX + INSPECTOR_FIXED_SPACE);
    const maximum = Math.max(DETAIL_MIN, Math.min(DETAIL_MAX, inspectorHeight - INSPECTOR_FIXED_SPACE));
    return Math.max(DETAIL_MIN, Math.min(maximum, height));
  }, []);

  useEffect(() => {
    const storedHeight = Number(window.localStorage.getItem("chronicle-atlas-detail-height"));
    const storedHeightFrame = window.requestAnimationFrame(() => {
      if (Number.isFinite(storedHeight) && storedHeight >= DETAIL_MIN) {
        setDetailHeight(constrainDetailHeight(storedHeight));
      } else {
        setDetailHeight(constrainDetailHeight(DETAIL_DEFAULT));
      }
    });
    const keepDetailVisible = () => setDetailHeight((current) => constrainDetailHeight(current));
    window.addEventListener("resize", keepDetailVisible);
    return () => {
      window.cancelAnimationFrame(storedHeightFrame);
      window.removeEventListener("resize", keepDetailVisible);
    };
  }, [constrainDetailHeight]);

  useEffect(() => {
    window.localStorage.setItem("chronicle-atlas-detail-height", String(Math.round(detailHeight)));
  }, [detailHeight]);

  useEffect(() => {
    fetch("/data/index.json")
      .then((response) => response.json())
      .then(setHistoryIndex)
      .catch(() => setHistoryIndex(null));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cached = cache.current.get(snapshot);
    if (cached) {
      setCollection(cached);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    // Polished files only align coastal edges; they intentionally retain source
    // identities, overlaps, and approximate inland boundaries. The cache avoids
    // reparsing large century snapshots while a user scrubs back and forth.
    fetch(`/data/polished/world_${snapshot}.geojson`)
      .then((response) => {
        if (!response.ok) throw new Error("Historical layer could not be loaded.");
        return response.json();
      })
      .then((data: HistoryCollection) => {
        cache.current.set(snapshot, data);
        if (!cancelled) setCollection(data);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [snapshot]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setYear((current) => {
        if (current >= 1000) {
          setIsPlaying(false);
          return 1000;
        }
        return Math.min(1000, current + 10);
      });
    }, 220);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  useEffect(() => {
    if (!selected) return;

    // The fallback chain guarantees a provenance-bearing result:
    // cited Wikipedia lead -> Wikidata entity -> exact dataset snapshot.
    // AbortController prevents a slow response for the prior selection from
    // replacing the current civilization's inspector.
    const controller = new AbortController();
    const serverFallback = datasetBrief(selected, snapshot);
    const briefFrame = window.requestAnimationFrame(() => {
      setBriefLoading(true);
      setBrief(null);
      fetch(`/api/civilization?name=${encodeURIComponent(selected)}&snapshot=${snapshot}`, { signal: controller.signal })
        .then((response) => response.json())
        .then(async (data: CivilizationBrief) => {
          if (data.status === "reference-overview" || selected === "Unrecorded region") return data;
          try {
            return await fetchWikidataBrief(selected, controller.signal);
          } catch {
            return data.status === "dataset-record" ? data : serverFallback;
          }
        })
        .then((data: CivilizationBrief) => setBrief(data))
        .catch((reason: Error) => {
          if (reason.name !== "AbortError") {
            setBrief(serverFallback);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setBriefLoading(false);
        });
    });
    return () => {
      window.cancelAnimationFrame(briefFrame);
      controller.abort();
    };
  }, [selected, snapshot]);

  const projection = useMemo(
    () =>
      geoEquirectangular()
        .scale(MAP_WIDTH / (2 * Math.PI))
        .translate([MAP_WIDTH / 2, MAP_HEIGHT / 2]),
    [],
  );
  const path = useMemo(() => geoPath(projection), [projection]);
  const terrainBounds = useMemo(() => {
    const topLeft = projection([-180, 90]) ?? [0, 0];
    const bottomRight = projection([180, -90]) ?? [MAP_WIDTH, MAP_HEIGHT];
    return {
      x: topLeft[0],
      y: topLeft[1],
      width: bottomRight[0] - topLeft[0],
      height: bottomRight[1] - topLeft[1],
    };
  }, [projection]);
  const baseTerrainTiles = useMemo(() => {
    // Keep a complete, modest-resolution world permanently mounted. Unlike the
    // old monolithic fallback, these six local tiles have the same color and
    // crop as every detailed pyramid level. They remain decoded underneath the
    // windowed detail layer, so a rapid zoom-out never exposes a gray placeholder
    // while Chrome paints geography that was outside the previous viewport.
    const level = TERRAIN_LEVELS[0];
    return Array.from({ length: level.rows }, (_, row) =>
      Array.from({ length: level.columns }, (_, column) =>
        terrainTile(level, row, column, terrainBounds),
      ),
    ).flat();
  }, [terrainBounds]);
  const visibleTerrainTiles = useMemo(() => {
    // The terrain uses the same equirectangular world bounds as the SVG. A
    // conventional Web-Mercator tile service would drift away from historical
    // polygons, so this custom pyramid is intentionally selected and positioned
    // in SVG user units.
    const levelIndex = terrainLevelForZoom(zoomLevel, TERRAIN_LEVELS.length);
    const level = TERRAIN_LEVELS[levelIndex];
    // Level zero is already represented by the persistent base layer. Avoid
    // mounting identical SVG images twice at the global view.
    if (levelIndex === 0) return [];
    const pixelLeft = ((mapView.x - terrainBounds.x) / terrainBounds.width) * level.width;
    const pixelTop = ((mapView.y - terrainBounds.y) / terrainBounds.height) * level.height;
    const pixelRight = ((mapView.x + mapView.width - terrainBounds.x) / terrainBounds.width) * level.width;
    const pixelBottom = ((mapView.y + mapView.height - terrainBounds.y) / terrainBounds.height) * level.height;
    const firstColumn = Math.max(0, Math.floor(pixelLeft / TERRAIN_TILE_SIZE) - TERRAIN_TILE_OVERSCAN);
    const lastColumn = Math.min(
      level.columns - 1,
      Math.floor(Math.max(0, pixelRight - 0.001) / TERRAIN_TILE_SIZE) + TERRAIN_TILE_OVERSCAN,
    );
    const firstRow = Math.max(0, Math.floor(pixelTop / TERRAIN_TILE_SIZE) - TERRAIN_TILE_OVERSCAN);
    const lastRow = Math.min(
      level.rows - 1,
      Math.floor(Math.max(0, pixelBottom - 0.001) / TERRAIN_TILE_SIZE) + TERRAIN_TILE_OVERSCAN,
    );
    // Overscan by two tiles so a quick drag does not reveal an empty seam while
    // React mounts the newly visible edge. Only this small window is in the DOM.
    const tiles = [];

    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        tiles.push(terrainTile(level, row, column, terrainBounds));
      }
    }

    return tiles;
  }, [mapView, terrainBounds, zoomLevel]);
  const renderedFeatures = useMemo(() => {
    if (!collection) return [];
    return collection.features.flatMap((feature, index) => {
      const d = path(feature);
      if (!d) return [];
      const name = cleanName(feature);
      const point = path.centroid(feature);
      return [{
        feature,
        index,
        d,
        name,
        label: featureLabel(feature),
        point: [point[0], point[1]] as [number, number],
        area: path.area(feature),
      }];
    });
  }, [collection, path]);
  const civilizationLabels = useMemo(() => {
    return renderedFeatures.flatMap(({ name, point, area }) => {
      if (!name || name.toLowerCase() === "unclaimed") return [];
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return [];
      return [{ name, point, area }];
    });
  }, [renderedFeatures]);
  const visibleLabels = useMemo(() => {
    if (!showLabels) return [];
    // Labels are chosen from the current viewport, not from one global list.
    // This matters for civilizations with several disconnected pieces: a small
    // visible province should not lose its name merely because the polity's
    // largest polygon is off-screen.
    const withinView = ({ point }: { point: [number, number] }) =>
      point[0] >= mapView.x &&
      point[0] <= mapView.x + mapView.width &&
      point[1] >= mapView.y &&
      point[1] <= mapView.y + mapView.height;
    const visibleByName = new Map<string, (typeof civilizationLabels)[number]>();
    if (zoomLevel >= 1.35) {
      for (const label of civilizationLabels) {
        if (!withinView(label)) continue;
        const current = visibleByName.get(label.name);
        if (!current || label.area > current.area) visibleByName.set(label.name, label);
      }
    }
    const candidates = [...visibleByName.values()];

    if (hoveredTerritory && withinView(hoveredTerritory)) {
      const existing = candidates.findIndex((item) => item.name === hoveredTerritory.name);
      const hoveredLabel = {
        name: hoveredTerritory.name,
        point: hoveredTerritory.point,
        area: existing >= 0 ? candidates[existing].area : Number.MAX_SAFE_INTEGER,
      };
      if (existing >= 0) candidates.splice(existing, 1);
      candidates.push(hoveredLabel);
    }

    candidates.sort((a, b) => {
      const priority = (item: { name: string }) =>
        item.name === hoveredTerritory?.name ? 2 : item.name === selected ? 1 : 0;
      return priority(b) - priority(a) || b.area - a.area;
    });
    return removeLabelCollisions(
      candidates,
      zoomLevel,
      new Set([selected, hoveredTerritory?.name].filter((name): name is string => Boolean(name))),
    );
  }, [civilizationLabels, hoveredTerritory, mapView, selected, showLabels, zoomLevel]);
  const visibleCities = useMemo(
    () => HISTORICAL_CITIES.filter((city) => year >= city.from && year <= city.to),
    [year],
  );
  const projectedCities = useMemo(
    () => visibleCities.flatMap((city) => {
      const point = projection(city.coordinates);
      return point ? [{ city, point }] : [];
    }),
    [projection, visibleCities],
  );
  const activeSelectedCity = selectedCity && year >= selectedCity.from && year <= selectedCity.to
    ? selectedCity
    : null;

  const namedCivilizations = useMemo(() => {
    if (!collection) return [];
    const counts = new Map<string, number>();
    for (const feature of collection.features) {
      const name = cleanName(feature);
      if (name && name.toLowerCase() !== "unclaimed") {
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([name, regions]) => ({ name, regions }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [collection]);

  const visibleCivilizations = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return namedCivilizations;
    return namedCivilizations.filter(({ name }) => name.toLowerCase().includes(term));
  }, [namedCivilizations, search]);

  const selectedYears = selected ? historyIndex?.civilizations[selected] ?? [] : [];
  const chronologyEvents = brief?.chronology?.events ?? [];
  const chronologyReferenceSources = chronologyEvents.flatMap((event) =>
    event.sources.filter((source) => !source.title.startsWith("Wikidata statement —")),
  );
  const chronologyLanguages = [...new Set(
    chronologyReferenceSources
      .map((source) => source.language)
      .filter((language): language is string => Boolean(language)),
  )];
  const chronologyHasUnknownLanguages = chronologyReferenceSources.some((source) => !source.language);
  const selectedFeatures = useMemo(
    () => collection?.features.filter((item) => cleanName(item) === selected) ?? [],
    [collection, selected],
  );
  const representativeFeature = selectedFeature && (cleanName(selectedFeature) === selected || featureLabel(selectedFeature) === selected)
    ? selectedFeature
    : selectedFeatures[0] ?? null;
  // `selectedFeature` intentionally survives a century change so the inspector
  // can retain useful metadata while the entity is absent. Presence, however,
  // must be derived only from the newly loaded snapshot or an old clicked
  // polygon would make a civilization appear active in the wrong century.
  const isSelectedActive = selectedFeatures.length > 0;
  const precision = useMemo(() => {
    if (!representativeFeature) return null;
    const value = Number(representativeFeature.properties?.BORDERPRECISION ?? 1);
    return value === 3 ? "documented" : value === 2 ? "moderate" : "approximate";
  }, [representativeFeature]);
  const featureMetadata = useMemo(() => {
    const properties = representativeFeature?.properties ?? {};
    const featureSources = [properties.INFO_UR, properties.wikipedia]
      .filter((value): value is string => typeof value === "string" && /^https?:\/\//.test(value));
    return {
      recordedName: properties.NAME ? String(properties.NAME) : null,
      subject: properties.SUBJECTO ? String(properties.SUBJECTO) : null,
      partOf: properties.PARTOF ? String(properties.PARTOF) : null,
      coastlineFit: properties.COAST_CLIPPED === true ? "Natural Earth 1:10m refined" : "Original source geometry",
      featureSources: [...new Set(featureSources)],
    };
  }, [representativeFeature]);
  const selectedRenderedFeatures = useMemo(
    () => renderedFeatures.filter((item) => item.name === selected),
    [renderedFeatures, selected],
  );
  const territoryPortrait = useMemo(() => {
    if (!selectedRenderedFeatures.length) {
      return {
        paths: [] as string[],
        view: { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT },
      };
    }

    let west = Infinity;
    let north = Infinity;
    let east = -Infinity;
    let south = -Infinity;
    for (const item of selectedRenderedFeatures) {
      const [[featureWest, featureNorth], [featureEast, featureSouth]] = path.bounds(item.feature);
      west = Math.min(west, featureWest);
      north = Math.min(north, featureNorth);
      east = Math.max(east, featureEast);
      south = Math.max(south, featureSouth);
    }

    return {
      paths: selectedRenderedFeatures.map((item) => item.d),
      // A consistent map-shaped aspect ratio prevents the compact portrait
      // from stretching the same boundary geometry used in the main atlas.
      // The minimum width preserves geographic context around small islands.
      view: fitViewToBounds(
        [west, north, east, south],
        {
          mapWidth: MAP_WIDTH,
          mapHeight: MAP_HEIGHT,
          minimumWidth: 150,
          padding: 1.6,
        },
      ),
    };
  }, [path, selectedRenderedFeatures]);

  const selectFeature = useCallback((feature: HistoryFeature) => {
    setSelectedCity(null);
    setSelectedFeature(feature);
    setSelected(cleanName(feature) ?? featureLabel(feature));
    setDetailTab("overview");
  }, []);

  const selectCity = useCallback((city: HistoricalCity) => {
    setSelectedCity(city);
    setTooltip(null);
  }, []);

  /**
   * Cancels an in-flight wheel gesture and makes a programmatic view change
   * authoritative immediately. Sidebar focus and reset use this so a delayed
   * wheel commit can never overwrite their destination.
   */
  const setMapViewImmediately = useCallback((view: MapView) => {
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    if (zoomFrame.current !== null) window.cancelAnimationFrame(zoomFrame.current);
    if (zoomCommitTimer.current !== null) window.clearTimeout(zoomCommitTimer.current);
    panFrame.current = null;
    pendingPanView.current = null;
    zoomFrame.current = null;
    zoomCommitTimer.current = null;
    pendingZoomView.current = null;
    wheelViewportRect.current = null;
    zoomBaseView.current = null;
    zoomRenderMode.current = null;
    mapViewRef.current = view;
    if (mapContentRef.current) {
      mapContentRef.current.style.transform = "";
    }
    if (svgRef.current) {
      svgRef.current.classList.remove("is-zooming", "is-zooming-out");
      svgRef.current.setAttribute("viewBox", `${view.x} ${view.y} ${view.width} ${view.height}`);
    }
    setMapView(view);
  }, []);

  const focusCivilization = useCallback((name: string) => {
    // A civilization may have several disconnected regions. Focusing only the
    // first feature made empires and cultural zones appear arbitrarily cropped,
    // so the target view is computed from their combined projected bounds.
    const matchingFeatures = renderedFeatures.filter((item) => item.name === name);
    if (!matchingFeatures.length) return;

    let west = Infinity;
    let north = Infinity;
    let east = -Infinity;
    let south = -Infinity;
    for (const item of matchingFeatures) {
      const [[featureWest, featureNorth], [featureEast, featureSouth]] = path.bounds(item.feature);
      west = Math.min(west, featureWest);
      north = Math.min(north, featureNorth);
      east = Math.max(east, featureEast);
      south = Math.max(south, featureSouth);
    }
    if (![west, north, east, south].every(Number.isFinite)) return;

    setSelectedCity(null);
    setSelectedFeature(null);
    setSelected(name);
    setDetailTab("overview");
    setTooltip(null);
    setMapViewImmediately(fitViewToBounds(
      [west, north, east, south],
      {
        mapWidth: MAP_WIDTH,
        mapHeight: MAP_HEIGHT,
        minimumWidth: MAP_FOCUS_MIN_VIEW_WIDTH,
        padding: 1.45,
      },
    ));
  }, [path, renderedFeatures, setMapViewImmediately]);

  // Panning uses a compositor transform while the pointer is down. Changing the
  // SVG viewBox per frame makes the renderer repaint every detailed territory,
  // terrain tile, label, and non-scaling stroke. A translation on the already
  // promoted map group avoids that work; the exact vector viewBox is committed
  // once in `flushPanView` after the pointer is released.
  const queuePanView = useCallback((view: MapView) => {
    pendingPanView.current = view;
    mapViewRef.current = view;
    if (panFrame.current !== null) return;
    panFrame.current = window.requestAnimationFrame(() => {
      const nextView = pendingPanView.current;
      const baseView = panStart.current?.view;
      if (nextView && baseView && mapContentRef.current) {
        mapContentRef.current.style.transform =
          `matrix(1, 0, 0, 1, ${baseView.x - nextView.x}, ${baseView.y - nextView.y})`;
      }
      panFrame.current = null;
    });
  }, []);

  const flushPanView = useCallback(() => {
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    const nextView = pendingPanView.current;
    if (nextView) {
      // Swap from the temporary translated layer to the equivalent vector
      // viewBox in one task so the settled map does not visibly jump.
      if (svgRef.current) {
        svgRef.current.setAttribute("viewBox", `${nextView.x} ${nextView.y} ${nextView.width} ${nextView.height}`);
      }
      if (mapContentRef.current) mapContentRef.current.style.transform = "";
      mapViewRef.current = nextView;
      setMapView(nextView);
    }
    pendingPanView.current = null;
    panFrame.current = null;
  }, []);

  /**
   * Commits the last imperatively drawn wheel view to React.
   *
   * During continuous wheel input, committing `mapView` on every event makes
   * React revisit the territory layer and recompute terrain/label visibility.
   * The visual view is updated outside React; expensive derived work is
   * deferred until 180 ms after the final wheel event.
   */
  const flushZoomView = useCallback(() => {
    if (zoomFrame.current !== null) window.cancelAnimationFrame(zoomFrame.current);
    if (zoomCommitTimer.current !== null) window.clearTimeout(zoomCommitTimer.current);
    const nextView = pendingZoomView.current;
    if (nextView) {
      // Apply the exact vector view and remove the temporary composited
      // transform in one JavaScript task, so there is no intermediate flash.
      if (svgRef.current) {
        svgRef.current.setAttribute("viewBox", `${nextView.x} ${nextView.y} ${nextView.width} ${nextView.height}`);
      }
      if (mapContentRef.current) {
        mapContentRef.current.style.transform = "";
      }
      svgRef.current?.classList.remove("is-zooming", "is-zooming-out");
      mapViewRef.current = nextView;
      setMapView(nextView);
    }
    pendingZoomView.current = null;
    wheelViewportRect.current = null;
    zoomBaseView.current = null;
    zoomRenderMode.current = null;
    zoomFrame.current = null;
    zoomCommitTimer.current = null;
  }, []);

  const queueZoomView = useCallback((view: MapView, mode: ZoomRenderMode) => {
    // Trackpads can reverse direction without ending the wheel stream. Commit
    // the exact current view before changing render modes; otherwise the
    // zoom-in matrix and zoom-out viewBox would be based on different origins.
    if (zoomRenderMode.current && zoomRenderMode.current !== mode) {
      flushZoomView();
    }

    if (!zoomBaseView.current) {
      zoomBaseView.current = mapViewRef.current;
      zoomRenderMode.current = mode;
      if (svgRef.current) {
        svgRef.current.classList.add("is-zooming");
        svgRef.current.classList.toggle("is-zooming-out", mode === "out");
      }
    }
    pendingZoomView.current = view;
    mapViewRef.current = view;

    // Trackpads can emit wheel events much faster than the display refreshes.
    // One visual update per animation frame is sufficient and drops redundant
    // intermediate views.
    if (zoomFrame.current === null) {
      zoomFrame.current = window.requestAnimationFrame(() => {
        const nextView = pendingZoomView.current;
        const currentMode = zoomRenderMode.current;
        if (nextView && currentMode === "out" && svgRef.current) {
          // A composited zoom-out shrinks a surface rasterized only for the old
          // close-up. The newly visible world then checkerboards gray while
          // Chrome repaints it. Expand the real viewBox instead; the persistent
          // six-tile world base covers newly exposed geography while the
          // detailed window remains visible above it.
          if (mapContentRef.current) mapContentRef.current.style.transform = "";
          svgRef.current.setAttribute(
            "viewBox",
            `${nextView.x} ${nextView.y} ${nextView.width} ${nextView.height}`,
          );
        } else if (nextView && mapContentRef.current) {
          // Zoom-in only magnifies already visible pixels, so keeping the last
          // committed viewBox and transforming one promoted group avoids
          // retessellating hundreds of vector paths without exposing a blank
          // offscreen area.
          const committed = zoomBaseView.current ?? mapViewRef.current;
          const scale = committed.width / nextView.width;
          const translateX = committed.x - scale * nextView.x;
          const translateY = committed.y - scale * nextView.y;
          mapContentRef.current.style.transform =
            `matrix(${scale}, 0, 0, ${scale}, ${translateX}, ${translateY})`;
        }
        zoomFrame.current = null;
      });
    }

    if (zoomCommitTimer.current !== null) window.clearTimeout(zoomCommitTimer.current);
    zoomCommitTimer.current = window.setTimeout(flushZoomView, ZOOM_COMMIT_DELAY);
  }, [flushZoomView]);

  const zoomMap = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const current = pendingZoomView.current ?? mapViewRef.current;
    const nextWidth = Math.max(MAP_MIN_VIEW_WIDTH, Math.min(MAP_WIDTH, current.width * factor));
    const nextHeight = nextWidth * (MAP_HEIGHT / MAP_WIDTH);
    const needsPointerAnchor = clientX !== undefined && clientY !== undefined;
    const rect = needsPointerAnchor
      ? (wheelViewportRect.current ?? svgRef.current?.getBoundingClientRect() ?? null)
      : null;
    if (rect && !wheelViewportRect.current) wheelViewportRect.current = rect;
    const viewport = rect ? mapViewportMetrics(rect, current) : null;
    const anchorX = rect && viewport && clientX !== undefined
      ? current.x + Math.max(0, Math.min(current.width, (clientX - rect.left - viewport.offsetX) / viewport.scale))
      : current.x + current.width / 2;
    const anchorY = rect && viewport && clientY !== undefined
      ? current.y + Math.max(0, Math.min(current.height, (clientY - rect.top - viewport.offsetY) / viewport.scale))
      : current.y + current.height / 2;
    const widthRatio = nextWidth / current.width;
    const x = Math.max(0, Math.min(MAP_WIDTH - nextWidth, anchorX - (anchorX - current.x) * widthRatio));
    const y = Math.max(0, Math.min(MAP_HEIGHT - nextHeight, anchorY - (anchorY - current.y) * widthRatio));
    queueZoomView(
      { x, y, width: nextWidth, height: nextHeight },
      factor > 1 ? "out" : "in",
    );
  }, [queueZoomView]);

  const resetMapView = useCallback(() => {
    setMapViewImmediately({ x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  }, [setMapViewImmediately]);

  const constrainSidebarWidth = useCallback((width: number) => {
    const maximum = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, window.innerWidth - MAP_MIN_SCREEN_WIDTH));
    return Math.max(SIDEBAR_MIN, Math.min(maximum, width));
  }, []);

  const toggleSidebarWidth = useCallback(() => {
    setSidebarWidth((current) => constrainSidebarWidth(current > 440 ? SIDEBAR_DEFAULT : 560));
  }, [constrainSidebarWidth]);

  const openInfo = useCallback(() => {
    if (infoCloseTimer.current !== null) window.clearTimeout(infoCloseTimer.current);
    infoCloseTimer.current = null;
    setIsInfoClosing(false);
    setShowInfo(true);
  }, []);

  const closeInfo = useCallback((immediate = false) => {
    if (isInfoClosing) return;
    if (immediate) {
      setShowInfo(false);
      setIsInfoClosing(false);
      return;
    }
    setIsInfoClosing(true);
    infoCloseTimer.current = window.setTimeout(() => {
      setShowInfo(false);
      setIsInfoClosing(false);
      infoCloseTimer.current = null;
    }, 150);
  }, [isInfoClosing]);

  useEffect(() => {
    if (!showInfo) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeInfo(true);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeInfo, showInfo]);

  // Territory geometry and handlers do not depend on mapView. Keeping the
  // ReactElement array stable lets React skip reconciling hundreds of detailed
  // paths when a zoom commit only changes terrain, labels, and city sizing.
  const territoryElements = useMemo(() => renderedFeatures.map(
    ({ feature, index, d, name, label, point }) => {
      const active = Boolean((name && selected === name) || selectedFeature === feature);
      return (
        <path
          key={`${snapshot}-${index}`}
          d={d}
          fill={colorFor(name)}
          className={`territory ${active ? "selected" : ""} ${name ? "named" : "unnamed clickable"}`}
          tabIndex={0}
          aria-label={name ? `${label}, part of ${name}` : label}
          onClick={() => { if (!didPan.current) selectFeature(feature); }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") selectFeature(feature);
          }}
          onFocus={() => {
            if (name) setHoveredTerritory({ name, point });
          }}
          onBlur={() => setHoveredTerritory(null)}
          onMouseEnter={() => {
            if (name) setHoveredTerritory({ name, point });
          }}
          onMouseLeave={() => setHoveredTerritory(null)}
          onMouseMove={(event) => {
            if (!didPan.current) setTooltip({ name: label, x: event.clientX, y: event.clientY });
          }}
        />
      );
    },
  ), [renderedFeatures, selectFeature, selected, selectedFeature, snapshot]);

  return (
    <main className="atlas-shell">
      <header className="topbar">
        <a className="brand" href="#map" aria-label="Chronicle Atlas home">
          <span>Chronicle Atlas</span>
        </a>
        <button className="method-link" onClick={openInfo}>About</button>
      </header>

      <section
        className={`atlas-grid ${isResizingSidebar ? "is-resizing" : ""}`}
        id="map"
        style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
      >
        <div className="map-panel">
          <div className="map-toolbar">
            <div className="year-control">
              <strong>{year.toLocaleString()} CE</strong>
              <span>{snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot</span>
            </div>
            <div className="map-actions">
              <div className="layer-controls" aria-label="Map layers">
                <button className={showTerrain ? "active" : ""} onClick={() => setShowTerrain((value) => !value)} aria-pressed={showTerrain}>Terrain</button>
                <button className={showLabels ? "active" : ""} onClick={() => setShowLabels((value) => !value)} aria-pressed={showLabels}>Labels</button>
                <button className={showCities ? "active" : ""} onClick={() => setShowCities((value) => !value)} aria-pressed={showCities}>Cities</button>
              </div>
              <div className="zoom-controls" aria-label="Map zoom controls">
                <span>{zoomLevel.toFixed(1)}×</span>
                <button onClick={() => zoomMap(0.58)} aria-label="Zoom in" disabled={mapView.width <= MAP_MIN_VIEW_WIDTH + 0.01}>＋</button>
                <button onClick={() => zoomMap(1.72)} aria-label="Zoom out" disabled={zoomLevel <= 1.001}>−</button>
                <button onClick={resetMapView} aria-label="Reset map view">↺</button>
              </div>
            </div>
          </div>

          <div className="map-stage">
            {loading && <div className="map-state">Drawing the {snapshot} CE world…</div>}
            {error && <div className="map-state error">{error}</div>}
            <svg
              ref={svgRef}
              viewBox={`${mapView.x} ${mapView.y} ${mapView.width} ${mapView.height}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              className={isPanning ? "is-panning" : ""}
              aria-label={`World civilizations represented by the ${snapshot} CE historical snapshot`}
              aria-describedby="map-help"
              onMouseLeave={() => {
                setTooltip(null);
                setHoveredTerritory(null);
              }}
              onWheel={(event) => {
                event.preventDefault();
                zoomMap(
                  wheelZoomFactor(event.deltaY, event.deltaMode, event.currentTarget.clientHeight),
                  event.clientX,
                  event.clientY,
                );
              }}
              onPointerDown={(event) => {
                // A pointer gesture takes ownership from a wheel gesture. The
                // pending visual view is committed once, then becomes the pan
                // origin even if React has not painted that commit yet.
                flushZoomView();
                const currentView = mapViewRef.current;
                if (event.button !== 0 || MAP_WIDTH / currentView.width <= 1) return;
                // Record screen-to-SVG scale at gesture start. Recomputing it
                // after the imperatively changed viewBox would make movement
                // compound and cause the map to accelerate under the pointer.
                const rect = event.currentTarget.getBoundingClientRect();
                const viewport = mapViewportMetrics(rect, currentView);
                panStart.current = {
                  clientX: event.clientX,
                  clientY: event.clientY,
                  unitsPerPixel: 1 / viewport.scale,
                  view: currentView,
                };
                didPan.current = false;
              }}
              onPointerMove={(event) => {
                const start = panStart.current;
                if (!start) return;
                // Seven CSS pixels distinguish an intentional drag from the
                // click used to select dense or very small territories.
                const screenDistance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
                if (screenDistance < 7) return;
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.setPointerCapture(event.pointerId);
                }
                if (!didPan.current) {
                  didPan.current = true;
                  setTooltip(null);
                  setIsPanning(true);
                }
                const deltaX = (event.clientX - start.clientX) * start.unitsPerPixel;
                const deltaY = (event.clientY - start.clientY) * start.unitsPerPixel;
                queuePanView({
                  ...start.view,
                  x: Math.max(0, Math.min(MAP_WIDTH - start.view.width, start.view.x - deltaX)),
                  y: Math.max(0, Math.min(MAP_HEIGHT - start.view.height, start.view.y - deltaY)),
                });
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
                flushPanView();
                panStart.current = null;
                setIsPanning(false);
                // The native click follows pointerup. Clear on the next task so
                // territory/city click handlers can suppress that drag-release.
                window.setTimeout(() => { didPan.current = false; }, 0);
              }}
              onPointerCancel={() => {
                flushPanView();
                panStart.current = null;
                didPan.current = false;
                setIsPanning(false);
              }}
            >
              <defs>
                <radialGradient id="ocean-glow" cx="50%" cy="45%" r="68%">
                  <stop offset="0%" stopColor="#152d35" />
                  <stop offset="100%" stopColor="#07191f" />
                </radialGradient>
                <clipPath id="world-clip"><path d={path({ type: "Sphere" }) ?? undefined} /></clipPath>
              </defs>
              <rect width={MAP_WIDTH} height={MAP_HEIGHT} rx="22" fill="url(#ocean-glow)" />
              <g ref={mapContentRef} className="map-content">
                {showTerrain && (
                  <g className="terrain-layer" clipPath="url(#world-clip)" aria-hidden="true">
                    <image
                      className="terrain-fallback"
                      href="/data/natural-earth-2.jpg"
                      x={terrainBounds.x}
                      y={terrainBounds.y}
                      width={terrainBounds.width}
                      height={terrainBounds.height}
                      preserveAspectRatio="none"
                    />
                    {baseTerrainTiles.map((tile) => (
                      <image
                        key={`base-${tile.key}`}
                        className="terrain-tile terrain-base-tile"
                        href={tile.href}
                        x={tile.x}
                        y={tile.y}
                        width={tile.width}
                        height={tile.height}
                        preserveAspectRatio="none"
                      />
                    ))}
                    {visibleTerrainTiles.map((tile) => (
                      <image
                        key={tile.key}
                        className="terrain-tile terrain-detail-tile"
                        href={tile.href}
                        x={tile.x}
                        y={tile.y}
                        width={tile.width}
                        height={tile.height}
                        preserveAspectRatio="none"
                      />
                    ))}
                  </g>
                )}
                <path d={path({ type: "Sphere" }) ?? undefined} className="sphere" />
                <path d={path(geoGraticule10()) ?? undefined} className="graticule" />
                {territoryElements}
                <g className="civilization-labels" aria-hidden="true">
                  {visibleLabels.map(({ name, point }) => (
                    <text
                      key={name}
                      x={point[0]}
                      y={point[1]}
                      className={`${selected === name ? "selected" : ""} ${hoveredTerritory?.name === name ? "hovered" : ""}`}
                      style={{ fontSize: `${10 / zoomLevel}px`, strokeWidth: `${2.8 / zoomLevel}px` }}
                    >
                      {name}
                    </text>
                  ))}
                </g>
                {citiesVisible && (
                  <g className="city-layer">
                    {projectedCities.map(({ city, point }) => {
                      const active = activeSelectedCity?.id === city.id;
                      const labelWidth = Math.max(34, city.name.length * 5.4);
                      const cityLabelX = 5 / zoomLevel;
                      const cityLabelY = -5 / zoomLevel;
                      return (
                        <g
                          key={city.id}
                          className={`city-marker ${active ? "selected" : ""}`}
                          role="button"
                          tabIndex={0}
                          aria-label={`${city.name}, ${city.prominence}`}
                          transform={`translate(${point[0]} ${point[1]})`}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!didPan.current) selectCity(city);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              selectCity(city);
                            }
                          }}
                          onMouseMove={(event) => {
                            if (!didPan.current) setTooltip({ name: `${city.name} · ${city.prominence}`, x: event.clientX, y: event.clientY });
                          }}
                          onMouseLeave={() => setTooltip(null)}
                        >
                          {/* The transparent hitbox includes the full label;
                              requiring a precise click on the dot was especially
                              difficult on touch screens and crowded regions. */}
                          <rect
                            className="city-hitbox"
                            x={-10 / zoomLevel}
                            y={-19 / zoomLevel}
                            width={(labelWidth + 18) / zoomLevel}
                            height={26 / zoomLevel}
                            rx={4 / zoomLevel}
                          />
                          <circle className="city-halo" r={active ? 8 / zoomLevel : 6 / zoomLevel} />
                          <circle className="city-dot" r={active ? 3.4 / zoomLevel : 2.5 / zoomLevel} />
                          <text
                            x={cityLabelX}
                            y={cityLabelY}
                            style={{ fontSize: `${8.5 / zoomLevel}px`, strokeWidth: `${2.5 / zoomLevel}px` }}
                          >
                            {city.name}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}
              </g>
            </svg>
            <p id="map-help" className="sr-only">Use the mouse wheel or zoom controls to zoom. Drag the map while zoomed in. Select a colored territory or city to inspect its evidence.</p>
            {tooltip && <div className="tooltip" style={{ left: tooltip.x + 14, top: tooltip.y + 14 }}>{tooltip.name}</div>}
            <div className="map-legend">
              <span>Refined coastlines · Approximate historical boundaries</span>
              {showCities && <span>{citiesVisible ? `${visibleCities.length} cities` : `Cities at ${CITY_ZOOM_THRESHOLD.toFixed(1)}×`}</span>}
            </div>
            {zoomLevel <= 1.01 && <div className="map-hint" aria-hidden="true">Scroll to zoom · drag to explore</div>}
          </div>

          <div className="timeline">
            <button className="play-button" onClick={() => setIsPlaying((value) => !value)} aria-label={isPlaying ? "Pause timeline" : "Play timeline"}>
              {isPlaying ? "Ⅱ" : "▶"}
            </button>
            <div className="range-wrap">
              <input aria-label="Year from 0 to 1000 CE" type="range" min={ATLAS_YEAR_MIN} max={ATLAS_YEAR_MAX} step={ATLAS_YEAR_STEP} value={year} onChange={(event) => setYear(Number(event.target.value))} />
              <div className="ticks">{SNAPSHOTS.map((value) => <span key={value}>{value}</span>)}</div>
            </div>
          </div>
        </div>

        <div
          className="sidebar-resizer"
          role="separator"
          aria-label="Resize information sidebar"
          aria-orientation="vertical"
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={SIDEBAR_MAX}
          aria-valuenow={Math.round(sidebarWidth)}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          onDoubleClick={() => setSidebarWidth(constrainSidebarWidth(SIDEBAR_DEFAULT))}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 64 : 24;
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              setSidebarWidth((current) => constrainSidebarWidth(current + step));
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              setSidebarWidth((current) => constrainSidebarWidth(current - step));
            } else if (event.key === "Home") {
              event.preventDefault();
              setSidebarWidth(constrainSidebarWidth(SIDEBAR_DEFAULT));
            } else if (event.key === "End") {
              event.preventDefault();
              setSidebarWidth(constrainSidebarWidth(SIDEBAR_MAX));
            }
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            sidebarResizeStart.current = { clientX: event.clientX, width: sidebarWidth };
            setIsResizingSidebar(true);
          }}
          onPointerMove={(event) => {
            const start = sidebarResizeStart.current;
            if (!start) return;
            setSidebarWidth(constrainSidebarWidth(start.width - (event.clientX - start.clientX)));
          }}
          onPointerUp={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
            sidebarResizeStart.current = null;
            setIsResizingSidebar(false);
          }}
          onPointerCancel={() => {
            sidebarResizeStart.current = null;
            setIsResizingSidebar(false);
          }}
        >
          <span />
        </div>

        <aside
          ref={inspectorRef}
          className={`inspector ${isResizingDetail ? "is-resizing-detail" : ""}`}
          style={{ "--detail-height": `${detailHeight}px` } as CSSProperties}
        >
          <div className="inspector-head">
            <span>Mapped civilizations</span>
            <div className="inspector-head-actions">
              <span className="civilization-count">{namedCivilizations.length}</span>
              <button onClick={toggleSidebarWidth} aria-label={sidebarWidth > 440 ? "Reset sidebar width" : "Expand sidebar"}>
                {sidebarWidth > 440 ? "Reset" : "Widen"}
              </button>
            </div>
          </div>
          <label className="search-box" aria-label="Find a civilization">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a civilization…" />
            {search && (
              <button type="button" onClick={() => setSearch("")} aria-label="Clear civilization search">×</button>
            )}
          </label>
          <div className="civilization-list" aria-live="polite">
            {visibleCivilizations.map(({ name, regions }) => (
              <button
                key={name}
                className={!activeSelectedCity && selected === name ? "active" : ""}
                aria-pressed={!activeSelectedCity && selected === name}
                onClick={() => focusCivilization(name)}
              >
                <i style={{ backgroundColor: colorFor(name) }} />
                <span>{name}<small>{regions > 1 ? `${regions} mapped regions` : "Mapped region"}</small></span>
                <b>›</b>
              </button>
            ))}
            {visibleCivilizations.length === 0 && (
              <div className="empty-search">
                <strong>No mapped civilization found</strong>
                <span>Try a shorter or alternate spelling.</span>
                <button type="button" onClick={() => setSearch("")}>Clear search</button>
              </div>
            )}
          </div>
          {(activeSelectedCity || selected) && (
            <div
              className="detail-resizer"
              role="separator"
              aria-label="Resize selected details"
              aria-orientation="horizontal"
              aria-valuemin={DETAIL_MIN}
              aria-valuemax={DETAIL_MAX}
              aria-valuenow={Math.round(detailHeight)}
              tabIndex={0}
              title="Drag to resize selected details · double-click to reset"
              onDoubleClick={() => setDetailHeight(constrainDetailHeight(DETAIL_DEFAULT))}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 64 : 24;
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setDetailHeight((current) => constrainDetailHeight(current + step));
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setDetailHeight((current) => constrainDetailHeight(current - step));
                } else if (event.key === "Home") {
                  event.preventDefault();
                  setDetailHeight(constrainDetailHeight(DETAIL_DEFAULT));
                } else if (event.key === "End") {
                  event.preventDefault();
                  setDetailHeight(constrainDetailHeight(DETAIL_MAX));
                }
              }}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                detailResizeStart.current = { clientY: event.clientY, height: detailHeight };
                setIsResizingDetail(true);
              }}
              onPointerMove={(event) => {
                const start = detailResizeStart.current;
                if (!start) return;
                setDetailHeight(constrainDetailHeight(start.height - (event.clientY - start.clientY)));
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
                detailResizeStart.current = null;
                setIsResizingDetail(false);
              }}
              onPointerCancel={() => {
                detailResizeStart.current = null;
                setIsResizingDetail(false);
              }}
            >
              <span />
            </div>
          )}
          {activeSelectedCity && (
            <div className="selection-card city-selection-card">
              <p className="tiny-label">SELECTED CITY</p>
              <h2>{activeSelectedCity.name}</h2>
              {activeSelectedCity.historicalName && activeSelectedCity.historicalName !== activeSelectedCity.name && <p className="city-historical-name">{activeSelectedCity.historicalName}</p>}
              <div className="status present"><i /> Shown at {year} CE</div>
              <dl>
                <div><dt>Historical role</dt><dd>{activeSelectedCity.prominence}</dd></div>
                <div><dt>Atlas period</dt><dd>{activeSelectedCity.from}–{activeSelectedCity.to} CE</dd></div>
                <div><dt>Coordinates</dt><dd>{Math.abs(activeSelectedCity.coordinates[1]).toFixed(2)}°{activeSelectedCity.coordinates[1] >= 0 ? "N" : "S"} · {Math.abs(activeSelectedCity.coordinates[0]).toFixed(2)}°{activeSelectedCity.coordinates[0] >= 0 ? "E" : "W"}</dd></div>
              </dl>
              <section className="research-brief">
                <div className="research-heading"><span>WHY THIS CITY MATTERS</span><b>Source-backed</b></div>
                <p className="brief-text">{activeSelectedCity.summary}</p>
                <div className="source-list">
                  <span>SOURCE & PROVENANCE</span>
                  <a href={activeSelectedCity.source.url} target="_blank" rel="noreferrer">
                    <strong>{activeSelectedCity.source.title} ↗</strong>
                    <small>{activeSelectedCity.source.publisher} · {activeSelectedCity.source.note}</small>
                  </a>
                </div>
                <p className="evidence-caveat">The marker identifies the documented urban or archaeological site. Its atlas period indicates prominence for orientation, not uninterrupted population or unchanged political status.</p>
              </section>
            </div>
          )}
          {!activeSelectedCity && selected && (
            <div className="selection-card">
              <p className="tiny-label">SELECTED CIVILIZATION</p>
              <h2>{selected}</h2>
              <div className={`status ${isSelectedActive ? "present" : "absent"}`}>
                <i /> {isSelectedActive ? `Present in ${formatAtlasYear(snapshot)} snapshot` : `Not recorded in ${formatAtlasYear(snapshot)} snapshot`}
              </div>

              <div className="detail-tabs" role="tablist" aria-label={`${selected} details`}>
                {(["overview", "timeline", "evidence"] as DetailTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={detailTab === tab}
                    aria-controls={`civilization-${tab}-panel`}
                    id={`civilization-${tab}-tab`}
                    onClick={() => setDetailTab(tab)}
                    onKeyDown={(event) => {
                      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                      event.preventDefault();
                      const tabs = Array.from(
                        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
                      );
                      const currentIndex = tabs.indexOf(event.currentTarget);
                      const nextIndex = event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                      tabs[nextIndex]?.focus();
                      tabs[nextIndex]?.click();
                    }}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {detailTab === "overview" && (
                <div
                  id="civilization-overview-panel"
                  role="tabpanel"
                  aria-labelledby="civilization-overview-tab"
                >
                  <figure className="territory-portrait">
                    {territoryPortrait.paths.length > 0 ? (
                      <svg
                        viewBox={`${territoryPortrait.view.x} ${territoryPortrait.view.y} ${territoryPortrait.view.width} ${territoryPortrait.view.height}`}
                        preserveAspectRatio="xMidYMid meet"
                        role="img"
                        aria-label={`${selected} mapped territory in ${formatAtlasYear(snapshot)}`}
                      >
                        <rect
                          x={territoryPortrait.view.x}
                          y={territoryPortrait.view.y}
                          width={territoryPortrait.view.width}
                          height={territoryPortrait.view.height}
                          className="portrait-ocean"
                        />
                        <path d={path(geoGraticule10()) ?? undefined} className="portrait-graticule" />
                        {territoryPortrait.paths.map((territoryPath, index) => (
                          <path
                            key={`${selected}-portrait-${index}`}
                            d={territoryPath}
                            fill={colorFor(selected)}
                            className="portrait-territory"
                          />
                        ))}
                      </svg>
                    ) : (
                      <div className="portrait-empty">
                        <strong>No territory in this snapshot</strong>
                        <span>Use the Timeline tab to jump to a mapped century.</span>
                      </div>
                    )}
                    <figcaption>
                      <span>Territorial portrait</span>
                      <span>
                        Approximate reconstruction from{" "}
                        <a href={`/data/polished/world_${snapshot}.geojson`} target="_blank" rel="noreferrer">
                          Historical Basemaps {formatAtlasYear(snapshot)} geometry
                        </a>
                        {" "}by André Ourednik and contributors, coastline-refined by Chronicle Atlas ·{" "}
                        <a href="/data/LICENSE-GPL-3.0.txt" target="_blank" rel="noreferrer">
                          GPL-3.0
                        </a>
                      </span>
                    </figcaption>
                  </figure>

                  <section className="at-year-facts">
                    <div className="research-heading"><span>AT THIS YEAR</span><b>{formatAtlasYear(year)}</b></div>
                    <div className="fact-grid">
                      <div><span>Recorded as</span><strong>{isSelectedActive ? featureMetadata.recordedName ?? selected : "Not recorded"}</strong></div>
                      <div><span>Map status</span><strong>{isSelectedActive ? `Mapped in ${formatAtlasYear(snapshot)} source` : `No polygon in ${formatAtlasYear(snapshot)} source`}</strong></div>
                      <div><span>Mapped pieces</span><strong>{selectedFeatures.length}</strong></div>
                      <div><span>Boundary confidence</span><strong>{isSelectedActive ? precision ?? "Not specified" : "No current value"}</strong></div>
                      <div className="wide"><span>Dataset span</span><strong>{selectedYears.length ? `${formatAtlasYear(selectedYears[0])}–${formatAtlasYear(selectedYears[selectedYears.length - 1])} · ${selectedYears.length} snapshot${selectedYears.length === 1 ? "" : "s"}` : "Current feature only"}</strong></div>
                    </div>
                  </section>

                  <section className="research-brief" aria-live="polite">
                    <div className="research-heading">
                      <span>{brief?.status === "dataset-record" ? "DATASET RECORD" : brief?.status === "wikidata-record" ? "STRUCTURED REFERENCE" : "REFERENCE OVERVIEW"}</span>
                      {brief && <b>{brief.status === "dataset-record" ? "Primary map source" : "Source-backed"}</b>}
                    </div>
                    {briefLoading && <p className="brief-loading">Checking historical references…</p>}
                    {!briefLoading && brief?.brief && (
                      <>
                        {brief.title && brief.title !== selected && <p className="matched-title">Matched reference: {brief.title}</p>}
                        <p className="brief-text">{brief.brief}</p>
                        <div className="source-list">
                          <span>SOURCES & PROVENANCE</span>
                          {brief.sources.map((source) => (
                            <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
                              <strong>{source.title} ↗</strong>
                              <small>{source.publisher} · {source.note}</small>
                            </a>
                          ))}
                        </div>
                      </>
                    )}
                  </section>
                </div>
              )}

              {detailTab === "timeline" && (
                <section
                  id="civilization-timeline-panel"
                  role="tabpanel"
                  aria-labelledby="civilization-timeline-tab"
                  className="historical-chronology"
                >
                  <div className="research-heading">
                    <span>HISTORICAL CHRONOLOGY</span>
                    <b>{briefLoading ? "Checking sources" : `${chronologyEvents.length} dated claim${chronologyEvents.length === 1 ? "" : "s"}`}</b>
                  </div>
                  <p className="historical-intro">
                    Dated claims below report attestation, conventional formation,
                    major transitions, or conventional endings. They are not a
                    single objective measure of when a society “rose” or “fell,”
                    and competing dates remain visible.
                  </p>

                  {briefLoading && <p className="brief-loading">Checking structured dates and statement-level references…</p>}

                  {!briefLoading && chronologyEvents.length > 0 && (
                    <ol className="historical-events">
                      {chronologyEvents.map((event) => {
                        const canOpenOnMap = event.date.year >= ATLAS_YEAR_MIN
                          && event.date.year <= ATLAS_YEAR_MAX;
                        const sourceCount = event.sources.length;
                        return (
                          <li key={event.id} className={`historical-event ${event.kind}`}>
                            <article className="historical-event-card">
                              <div className="event-topline">
                                <time>{formatHistoricalDate(event)}</time>
                                <span>{event.kind}</span>
                              </div>
                              <h3>{event.title}</h3>
                              <div className="event-badges" aria-label="Date evidence">
                                <span>{event.evidence === "referenced" ? "Referenced statement" : "Structured claim"}</span>
                                <span>{event.date.precision} precision</span>
                                {event.date.disputed && <span className="caution">Disputed</span>}
                              </div>
                              <p>{event.summary}</p>
                              {canOpenOnMap ? (
                                <button
                                  type="button"
                                  className="event-map-action"
                                  onClick={() => {
                                    setYear(event.date.year);
                                    focusCivilization(selected);
                                    setDetailTab("timeline");
                                  }}
                                >
                                  View at {formatHistoricalDate(event)} · map uses {formatAtlasYear(snapshotForYear(event.date.year))} geometry
                                </button>
                              ) : (
                                <p className="event-outside-range">Outside the current 0–1000 CE map range.</p>
                              )}
                              <details className="event-sources">
                                <summary>{sourceCount} source{sourceCount === 1 ? "" : "s"} & provenance</summary>
                                <div>
                                  {event.sources.map((source) => (
                                    <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
                                      <strong>{source.title} ↗</strong>
                                      <small>
                                        {source.publisher}
                                        {source.language ? ` · ${source.language}` : ""}
                                        {" · "}{source.note}
                                      </small>
                                    </a>
                                  ))}
                                </div>
                              </details>
                            </article>
                          </li>
                        );
                      })}
                    </ol>
                  )}

                  {!briefLoading && chronologyEvents.length === 0 && (
                    <div className="chronology-empty">
                      <strong>No structured historical date located</strong>
                      <p>The matched sources do not currently expose a reliable start, attestation, transition, or end statement. Chronicle Atlas will not infer one from the first or last century polygon.</p>
                    </div>
                  )}

                  {!briefLoading && chronologyEvents.length > 0 && (
                    <aside className="source-coverage">
                      <strong>Source-language coverage</strong>
                      {chronologyReferenceSources.length === 0 ? (
                        <p>No external reference is attached to these event claims; only their permanent structured-data revisions are available. Treat the chronology as a research lead, not a settled account.</p>
                      ) : chronologyLanguages.length === 0 ? (
                        <p>The event references do not declare their language. The interface does not assume that unlabeled material is English or representative.</p>
                      ) : (
                        <p>
                          Languages named in the event references: {chronologyLanguages.join(", ")}.
                          {chronologyHasUnknownLanguages ? " Some references do not declare a language." : ""}
                          {chronologyLanguages.length === 1 && chronologyLanguages[0].toLowerCase() === "english"
                            ? " This evidence set is linguistically narrow; English-language availability is not treated as scholarly consensus."
                            : " This provenance list is not a claim that the available scholarship is geographically or historiographically balanced."}
                        </p>
                      )}
                    </aside>
                  )}

                  {(brief?.perspectives?.length ?? 0) > 0 && (
                    <section className="perspective-section" aria-labelledby="perspective-heading">
                      <div className="research-heading">
                        <span id="perspective-heading">ADDITIONAL LANGUAGE PERSPECTIVES</span>
                        <b>Entry points</b>
                      </div>
                      <p>These encyclopedia pages can lead to other bibliographies and historiographical traditions. They are not substitutes for event-level scholarship and are not automatically treated as more authoritative.</p>
                      <div className="perspective-list">
                        {brief?.perspectives?.map((perspective) => (
                          <a key={perspective.url} href={perspective.url} target="_blank" rel="noreferrer">
                            <strong>{perspective.language}: {perspective.title} ↗</strong>
                            <small>{perspective.note}</small>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                  <details className="mapped-record">
                    <summary>
                      <span>Cartographic snapshots</span>
                      <b>{selectedYears.length} record{selectedYears.length === 1 ? "" : "s"}</b>
                    </summary>
                    <div className="mapped-chronology">
                      <p className="timeline-explainer">These are the century snapshots in which the atlas source records {selected}. They are map observations—not inferred founding, peak, or collapse dates.</p>
                      {selectedYears.length > 0 ? (
                        <ol>
                          {selectedYears.map((mappedYear, index) => {
                            const isCurrent = mappedYear === snapshot;
                            const recordLabel = selectedYears.length === 1
                              ? "Only mapped snapshot"
                              : index === 0
                                ? "First mapped snapshot"
                                : index === selectedYears.length - 1
                                  ? "Latest mapped snapshot"
                                  : "Mapped snapshot";
                            return (
                              <li key={mappedYear} className={isCurrent ? "current" : ""}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setYear(mappedYear);
                                    focusCivilization(selected);
                                    // `focusCivilization` normally returns a new
                                    // selection to Overview. A chronology jump keeps
                                    // this tab open so adjacent dates remain quick to
                                    // compare.
                                    setDetailTab("timeline");
                                  }}
                                  aria-label={`Show ${selected} in ${formatAtlasYear(mappedYear)}`}
                                >
                                  <span className="chronology-year">{formatAtlasYear(mappedYear)}</span>
                                  <span className="chronology-label">{isCurrent ? "Current map snapshot" : recordLabel}</span>
                                </button>
                                <a
                                  href={`/data/world_${mappedYear}.geojson`}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={`Open archived source geometry for ${formatAtlasYear(mappedYear)}`}
                                >
                                  Source ↗
                                </a>
                              </li>
                            );
                          })}
                        </ol>
                      ) : (
                        <p className="timeline-empty">No cross-century index record is available for this feature.</p>
                      )}
                      <p className="evidence-caveat">Timeline dates report appearances in locally archived Historical Basemaps files. Absence from a snapshot does not by itself prove political or cultural extinction.</p>
                    </div>
                  </details>
                </section>
              )}

              {detailTab === "evidence" && (
                <section
                  id="civilization-evidence-panel"
                  role="tabpanel"
                  aria-labelledby="civilization-evidence-tab"
                  className="boundary-evidence"
                >
                  <div className="research-heading"><span>WHY THIS REGION IS MAPPED</span><b>Interpretive</b></div>
                  <p className="brief-text">{inferenceFor(selected, precision)}</p>
                  <div className="evidence-grid">
                    <div><span>Recorded label</span><strong>{featureMetadata.recordedName ?? selected}</strong></div>
                    <div><span>Subject / authority</span><strong>{featureMetadata.subject ?? "Not specified"}</strong></div>
                    <div><span>Part of</span><strong>{featureMetadata.partOf ?? "Not specified"}</strong></div>
                    <div><span>Coastline fit</span><strong>{featureMetadata.coastlineFit}</strong></div>
                    <div><span>Mapped pieces</span><strong>{selectedFeatures.length}</strong></div>
                    <div><span>Boundary confidence</span><strong>{precision ?? "Not specified"}</strong></div>
                  </div>
                  <p className="evidence-caveat">This explanation is inferred from the entity type and the source’s precision field. Unless a feature-specific link appears below, the dataset does not document a polygon-by-polygon argument.</p>
                  {featureMetadata.featureSources.length > 0 && (
                    <div className="source-list compact">
                      <span>FEATURE-SPECIFIC LINKS</span>
                      {featureMetadata.featureSources.map((url) => (
                        <a key={url} href={url} target="_blank" rel="noreferrer"><strong>Original feature reference ↗</strong><small>{url}</small></a>
                      ))}
                    </div>
                  )}
                  <div className="source-list compact">
                    <span>MAP METHODOLOGY</span>
                    <a href="/data/README.md" target="_blank" rel="noreferrer">
                      <strong>Local dataset methodology and provenance ↗</strong>
                      <small>Processing decisions, licenses, snapshot convention, and upstream attribution.</small>
                    </a>
                  </div>
                </section>
              )}
            </div>
          )}
        </aside>
      </section>

      {showInfo && (
        <div className={`info-backdrop ${isInfoClosing ? "is-closing" : ""}`} onMouseDown={() => closeInfo()}>
          <aside className="info-drawer" role="dialog" aria-modal="true" aria-labelledby="info-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="drawer-close" onClick={() => closeInfo()} aria-label="Close information">×</button>
            <h2 id="info-title">About this atlas</h2>
            <div className="info-section">
              <div><h3>How to read the map</h3><p>Choose any year from 0–1000 CE. Status updates immediately, while the colored geometry uses the latest available century snapshot at or before that year. Scroll or use +/− to zoom, drag to pan, then click a region or city to inspect it. Terrain, civilization labels, and important cities are independent layers and can be switched off from the map toolbar.</p></div>
            </div>
            <div className="info-section">
              <div><h3>A note on certainty</h3><p>Ancient borders overlap, shift, and are often debated. These shapes are historical orientation, not surveyed frontiers. Boundary confidence shown in the inspector comes from the source data.</p></div>
            </div>
            <div className="info-section">
              <div><h3>Source and license</h3><p><a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noreferrer">Historical Basemaps by André Ourednik ↗</a>, licensed GPL-3.0, supplies the historical regions. The physical landscape is a performance-optimized edition of <a href="https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-2/" target="_blank" rel="noreferrer">Natural Earth II ↗</a>, whose raster and vector data are public domain. It is a geographic orientation layer, not evidence for a historical border.</p></div>
            </div>
            <div className="info-section">
              <div><h3>Research standard</h3><p>The app keeps three evidence tracks separate: directly cited Wikipedia overview prose, structured Wikidata event-date statements, and locally archived Historical Basemaps geometry. Event dates retain the source’s precision, approximation or dispute markers, alternative conventions, and statement-level references; first and last map appearances are never relabeled as formation or collapse. Source language is shown when the record supplies it, English-only or unlabeled evidence is flagged as narrow, and additional-language encyclopedia pages are offered only as research entry points—not as automatic proof of a balanced historiography. Interpretive boundary explanations remain clearly marked as inference.</p></div>
            </div>
            <div className="info-section">
              <div><h3>Why shapes remain uncertain</h3><p>The map source explicitly warns that ancient cultural areas can overlap and that modern polygon geometry is an imperfect representation of premodern authority. Its BORDERPRECISION field distinguishes approximate, moderately precise, and legally determined boundaries; this app preserves that distinction and links the exact snapshot used.</p></div>
            </div>
            <div className="info-section">
              <div><h3>City selection</h3><p>The city layer is a curated orientation aid, not a claim to show every important settlement. Markers cover influential capitals, ports, religious centers, trading hubs, and large urban or ceremonial sites. Each record links its supporting institutional or reference source; display dates describe the period when the place is useful as a major marker, not uninterrupted occupation.</p></div>
            </div>
            <p className="drawer-footnote">The 0 CE view uses the source’s 1 BCE snapshot because the historical calendar has no year zero.</p>
          </aside>
        </div>
      )}
    </main>
  );
}
