"use client";

import { geoEquirectangular, geoGraticule10, geoPath } from "d3-geo";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HISTORICAL_CITIES, type HistoricalCity } from "./cities";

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
  sources: Array<{
    title: string;
    publisher: string;
    url: string;
    note: string;
  }>;
};

type MapView = { x: number; y: number; width: number; height: number };
type VectorBasemapLevel = "50m" | "10m";

const YEAR_MIN = 0;
const YEAR_MAX = 1000;
const YEAR_STEP = 10;
const SNAPSHOTS = Array.from({ length: 11 }, (_, index) => index * 100);
const MAP_WIDTH = 1200;
const MAP_HEIGHT = 560;
const MAP_MIN_VIEW_WIDTH = 60;
const VECTOR_DETAIL_ZOOM_THRESHOLD = 6;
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
  const sourceFilename = snapshot === 0 ? "world_bc1.geojson" : `world_${snapshot}.geojson`;
  return {
    status: "dataset-record",
    title: name,
    brief:
      name === "Unrecorded region"
        ? `This polygon appears without a usable historical label in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The app preserves the source geometry but does not infer an identity for it.`
        : `${name} is recorded as a mapped polity, people, or cultural region in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The dataset does not supply enough feature-level bibliography for a more specific claim, so this entry is deliberately limited to the mapped record.`,
    sources: [
      { title: `Historical Basemaps — ${sourceFilename}`, publisher: "André Ourednik and contributors", url: `https://github.com/aourednik/historical-basemaps/blob/master/geojson/${sourceFilename}`, note: "Exact GeoJSON snapshot containing this label and geometry." },
      { title: "Dataset methodology and limitations", publisher: "Historical Basemaps", url: "https://github.com/aourednik/historical-basemaps#readme", note: "Field definitions, border-confidence scale, conceptual limitations, and source credits." },
      { title: "GPL-3.0 dataset license", publisher: "Historical Basemaps", url: "https://github.com/aourednik/historical-basemaps/blob/master/LICENSE", note: "License governing the included historical boundary data." },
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

const colorFor = (name: string | null) => {
  if (!name || name.toLowerCase() === "unclaimed") return "#465159";
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return FEATURE_COLORS[hash % FEATURE_COLORS.length];
};

const snapshotFor = (year: number) => Math.min(1000, Math.floor(year / 100) * 100);

const yearFromUrl = (value: string | null) => {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  const clamped = Math.max(YEAR_MIN, Math.min(YEAR_MAX, parsed));
  return Math.round(clamped / YEAR_STEP) * YEAR_STEP;
};

async function fetchVectorLandPath(level: VectorBasemapLevel, signal: AbortSignal) {
  const response = await fetch(`/data/natural-earth-land-${level}.path`, { signal });
  if (!response.ok) throw new Error(`The ${level} vector basemap could not be loaded.`);
  return response.text();
}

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
  const [vectorLandPaths, setVectorLandPaths] = useState<Partial<Record<VectorBasemapLevel, string>>>({});
  const [selectedCity, setSelectedCity] = useState<HistoricalCity | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [detailHeight, setDetailHeight] = useState(DETAIL_DEFAULT);
  const [isResizingDetail, setIsResizingDetail] = useState(false);
  const [mapTextScaleX, setMapTextScaleX] = useState(1);
  const [showInfo, setShowInfo] = useState(false);
  const [isInfoClosing, setIsInfoClosing] = useState(false);
  const [brief, setBrief] = useState<CivilizationBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const cache = useRef(new Map<number, HistoryCollection>());
  const svgRef = useRef<SVGSVGElement | null>(null);
  const panStart = useRef<{ clientX: number; clientY: number; view: MapView } | null>(null);
  const panFrame = useRef<number | null>(null);
  const pendingPanView = useRef<MapView | null>(null);
  const sidebarResizeStart = useRef<{ clientX: number; width: number } | null>(null);
  const detailResizeStart = useRef<{ clientY: number; height: number } | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const infoCloseTimer = useRef<number | null>(null);
  const didPan = useRef(false);
  const snapshot = snapshotFor(year);
  const zoomLevel = MAP_WIDTH / mapView.width;
  const citiesVisible = showCities && zoomLevel >= CITY_ZOOM_THRESHOLD;
  const detailedVectorLandPath = vectorLandPaths["10m"];
  const needsDetailedBasemap = zoomLevel >= VECTOR_DETAIL_ZOOM_THRESHOLD;

  useEffect(() => () => {
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    if (infoCloseTimer.current !== null) window.clearTimeout(infoCloseTimer.current);
  }, []);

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
    const url = new URL(window.location.href);
    url.searchParams.set("year", String(year));
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [hasRestoredYear, year]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const keepMapTextProportional = () => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const horizontalScale = rect.width / MAP_WIDTH;
      const verticalScale = rect.height / MAP_HEIGHT;
      const correction = Math.max(0.5, Math.min(2.5, verticalScale / horizontalScale));
      setMapTextScaleX((current) => Math.abs(current - correction) < 0.001 ? current : correction);
    };

    const frame = window.requestAnimationFrame(keepMapTextProportional);
    const observer = new ResizeObserver(keepMapTextProportional);
    observer.observe(svg);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchVectorLandPath("50m", controller.signal)
      .then((landPath) => setVectorLandPaths((current) => ({ ...current, "50m": landPath })))
      .catch((reason: Error) => {
        if (reason.name !== "AbortError") console.error(reason);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!needsDetailedBasemap || detailedVectorLandPath) return;
    const controller = new AbortController();
    fetchVectorLandPath("10m", controller.signal)
      .then((landPath) => setVectorLandPaths((current) => ({ ...current, "10m": landPath })))
      .catch((reason: Error) => {
        if (reason.name !== "AbortError") console.error(reason);
      });
    return () => controller.abort();
  }, [detailedVectorLandPath, needsDetailedBasemap]);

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
    fetch(`/data/world_${snapshot}.geojson`)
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
  const activeVectorLevel: VectorBasemapLevel = needsDetailedBasemap && detailedVectorLandPath ? "10m" : "50m";
  const vectorLandPath = vectorLandPaths[activeVectorLevel] ?? null;
  const renderedFeatures = useMemo(() => {
    if (!collection) return [];
    return collection.features.flatMap((feature, index) => {
      const d = path(feature);
      if (!d) return [];
      const name = cleanName(feature);
      return [{ feature, index, d, name, label: featureLabel(feature) }];
    });
  }, [collection, path]);
  const civilizationLabels = useMemo(() => {
    const largestByName = new Map<string, { name: string; point: [number, number]; area: number }>();
    for (const item of renderedFeatures) {
      if (!item.name || item.name.toLowerCase() === "unclaimed") continue;
      const area = path.area(item.feature);
      const point = path.centroid(item.feature);
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
      const current = largestByName.get(item.name);
      if (!current || area > current.area) largestByName.set(item.name, { name: item.name, point, area });
    }
    return [...largestByName.values()].sort((a, b) => b.area - a.area);
  }, [path, renderedFeatures]);
  const visibleLabels = useMemo(() => {
    if (!showLabels || zoomLevel < 1.35) return [];
    const limit = zoomLevel >= 3 ? 42 : zoomLevel >= 2 ? 28 : 16;
    const labels = civilizationLabels.slice(0, limit);
    const selectedLabel = selected ? civilizationLabels.find((item) => item.name === selected) : null;
    return selectedLabel && !labels.includes(selectedLabel) ? [...labels, selectedLabel] : labels;
  }, [civilizationLabels, selected, showLabels, zoomLevel]);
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
  const selectedFeatures = useMemo(
    () => collection?.features.filter((item) => cleanName(item) === selected) ?? [],
    [collection, selected],
  );
  const representativeFeature = selectedFeature && (cleanName(selectedFeature) === selected || featureLabel(selectedFeature) === selected)
    ? selectedFeature
    : selectedFeatures[0] ?? null;
  const isSelectedActive = selectedFeatures.length > 0 || Boolean(representativeFeature);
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
      featureSources: [...new Set(featureSources)],
    };
  }, [representativeFeature]);

  const selectFeature = useCallback((feature: HistoryFeature) => {
    setSelectedCity(null);
    setSelectedFeature(feature);
    setSelected(cleanName(feature) ?? featureLabel(feature));
  }, []);

  const selectCity = useCallback((city: HistoricalCity) => {
    setSelectedCity(city);
    setTooltip(null);
  }, []);

  const queuePanView = useCallback((view: MapView) => {
    pendingPanView.current = view;
    if (panFrame.current !== null) return;
    panFrame.current = window.requestAnimationFrame(() => {
      if (pendingPanView.current) setMapView(pendingPanView.current);
      pendingPanView.current = null;
      panFrame.current = null;
    });
  }, []);

  const flushPanView = useCallback(() => {
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    if (pendingPanView.current) setMapView(pendingPanView.current);
    pendingPanView.current = null;
    panFrame.current = null;
  }, []);

  const zoomMap = useCallback((factor: number, clientX?: number, clientY?: number) => {
    setMapView((current) => {
      const nextWidth = Math.max(MAP_MIN_VIEW_WIDTH, Math.min(MAP_WIDTH, current.width * factor));
      const nextHeight = nextWidth * (MAP_HEIGHT / MAP_WIDTH);
      const rect = svgRef.current?.getBoundingClientRect();
      const anchorX = rect && clientX !== undefined
        ? current.x + ((clientX - rect.left) / rect.width) * current.width
        : current.x + current.width / 2;
      const anchorY = rect && clientY !== undefined
        ? current.y + ((clientY - rect.top) / rect.height) * current.height
        : current.y + current.height / 2;
      const widthRatio = nextWidth / current.width;
      const x = Math.max(0, Math.min(MAP_WIDTH - nextWidth, anchorX - (anchorX - current.x) * widthRatio));
      const y = Math.max(0, Math.min(MAP_HEIGHT - nextHeight, anchorY - (anchorY - current.y) * widthRatio));
      return { x, y, width: nextWidth, height: nextHeight };
    });
  }, []);

  const resetMapView = useCallback(() => {
    setMapView({ x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  }, []);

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
              preserveAspectRatio="none"
              data-label-scale-x={mapTextScaleX.toFixed(4)}
              role="img"
              className={isPanning ? "is-panning" : ""}
              aria-label={`World civilizations represented by the ${snapshot} CE historical snapshot`}
              onMouseLeave={() => setTooltip(null)}
              onWheel={(event) => {
                event.preventDefault();
                zoomMap(event.deltaY < 0 ? 0.78 : 1.28, event.clientX, event.clientY);
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || zoomLevel <= 1) return;
                panStart.current = { clientX: event.clientX, clientY: event.clientY, view: mapView };
                didPan.current = false;
              }}
              onPointerMove={(event) => {
                const start = panStart.current;
                const rect = svgRef.current?.getBoundingClientRect();
                if (!start || !rect || zoomLevel <= 1) return;
                const screenDistance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
                if (screenDistance < 7) return;
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.setPointerCapture(event.pointerId);
                }
                didPan.current = true;
                setIsPanning(true);
                const deltaX = ((event.clientX - start.clientX) / rect.width) * start.view.width;
                const deltaY = ((event.clientY - start.clientY) / rect.height) * start.view.height;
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
              <g className="map-content">
                <path d={path({ type: "Sphere" }) ?? undefined} className="sphere" />
                {showTerrain && vectorLandPath && <path d={vectorLandPath} className="vector-land" clipPath="url(#world-clip)" />}
                <path d={path(geoGraticule10()) ?? undefined} className="graticule" />
                {renderedFeatures.map(({ feature, index, d, name, label }) => {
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
                      onMouseMove={(event) => setTooltip({ name: label, x: event.clientX, y: event.clientY })}
                    />
                  );
                })}
                <g className="civilization-labels" aria-hidden="true">
                  {visibleLabels.map(({ name, point }) => (
                    <text
                      key={name}
                      x={point[0]}
                      y={point[1]}
                      transform={`translate(${point[0]} ${point[1]}) scale(${mapTextScaleX} 1) translate(${-point[0]} ${-point[1]})`}
                      className={selected === name ? "selected" : ""}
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
                          onMouseMove={(event) => setTooltip({ name: `${city.name} · ${city.prominence}`, x: event.clientX, y: event.clientY })}
                          onMouseLeave={() => setTooltip(null)}
                        >
                          <rect
                            className="city-hitbox"
                            x={-10 / zoomLevel}
                            y={-19 / zoomLevel}
                            width={(labelWidth * mapTextScaleX + 18) / zoomLevel}
                            height={26 / zoomLevel}
                            rx={4 / zoomLevel}
                          />
                          <circle className="city-halo" r={active ? 8 / zoomLevel : 6 / zoomLevel} />
                          <circle className="city-dot" r={active ? 3.4 / zoomLevel : 2.5 / zoomLevel} />
                          <text
                            x={cityLabelX}
                            y={cityLabelY}
                            transform={`translate(${cityLabelX} ${cityLabelY}) scale(${mapTextScaleX} 1) translate(${-cityLabelX} ${-cityLabelY})`}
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
            {tooltip && <div className="tooltip" style={{ left: tooltip.x + 14, top: tooltip.y + 14 }}>{tooltip.name}</div>}
            <div className="map-legend">
              <span>Approximate historical boundaries</span>
              {showTerrain && <span>Vector coastlines · {activeVectorLevel === "10m" ? "high detail" : "fast detail"}</span>}
              {showCities && <span>{citiesVisible ? `${visibleCities.length} cities` : `Cities at ${CITY_ZOOM_THRESHOLD.toFixed(1)}×`}</span>}
            </div>
          </div>

          <div className="timeline">
            <button className="play-button" onClick={() => setIsPlaying((value) => !value)} aria-label={isPlaying ? "Pause timeline" : "Play timeline"}>
              {isPlaying ? "Ⅱ" : "▶"}
            </button>
            <div className="range-wrap">
              <input aria-label="Year from 0 to 1000 CE" type="range" min={YEAR_MIN} max={YEAR_MAX} step={YEAR_STEP} value={year} onChange={(event) => setYear(Number(event.target.value))} />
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
          </label>
          <div className="civilization-list">
            {visibleCivilizations.map(({ name, regions }) => (
              <button key={name} className={!activeSelectedCity && selected === name ? "active" : ""} onClick={() => { setSelectedCity(null); setSelectedFeature(null); setSelected(name); }}>
                <i style={{ backgroundColor: colorFor(name) }} />
                <span>{name}<small>{regions > 1 ? `${regions} mapped regions` : "Mapped region"}</small></span>
                <b>›</b>
              </button>
            ))}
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
                <i /> {isSelectedActive ? `Present in ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot` : "Not recorded in this snapshot"}
              </div>
              <dl>
                <div><dt>Boundary confidence</dt><dd>{precision ?? "—"}</dd></div>
                <div><dt>Dataset appearances</dt><dd>{selectedYears.length ? selectedYears.map((value) => value === 0 ? "1 BCE" : value).join(" · ") : "Current mapped feature"}</dd></div>
              </dl>
              <section className="boundary-evidence">
                <div className="research-heading"><span>WHY THIS REGION IS MAPPED</span><b>Interpretive</b></div>
                <p className="brief-text">{inferenceFor(selected, precision)}</p>
                <div className="evidence-grid">
                  <div><span>Recorded label</span><strong>{featureMetadata.recordedName ?? selected}</strong></div>
                  <div><span>Subject / authority</span><strong>{featureMetadata.subject ?? "Not specified"}</strong></div>
                  <div><span>Part of</span><strong>{featureMetadata.partOf ?? "Not specified"}</strong></div>
                  <div><span>Mapped pieces</span><strong>{Math.max(1, selectedFeatures.length)}</strong></div>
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
              <div><h3>Source and license</h3><p><a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noreferrer">Historical Basemaps by André Ourednik ↗</a>, licensed GPL-3.0, supplies the historical regions. The scalable land and coastline layer comes from <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth ↗</a>, whose vector data are public domain. It switches from 1:50m to 1:10m geometry at deep zoom and is geographic orientation, not evidence for a historical border.</p></div>
            </div>
            <div className="info-section">
              <div><h3>Research standard</h3><p>The app tries an exact Wikipedia match, corrected historical names, Wikipedia search, and Wikidata before falling back to the exact Historical Basemaps record. For Wikipedia overviews it resolves individual inline citations to their linked article, book, DOI, or archive; it never substitutes the article’s general References section. Sources from the lead or infobox that are not attached to the displayed paragraph are labeled as such. Interpretive boundary explanations remain clearly marked as inference.</p></div>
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
