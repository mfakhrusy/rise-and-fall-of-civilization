"use client";

import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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

const SNAPSHOTS = Array.from({ length: 11 }, (_, index) => index * 100);
const MAP_WIDTH = 1200;
const MAP_HEIGHT = 560;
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

async function fetchWikipediaBrief(name: string, signal: AbortSignal): Promise<CivilizationBrief> {
  const title = REFERENCE_TITLES[name] ?? name;
  const fetchPage = async (pageTitle: string) => {
    const query = new URLSearchParams({
      origin: "*",
      action: "query",
      prop: "extracts|info|revisions",
      exintro: "1",
      explaintext: "1",
      inprop: "url",
      rvlimit: "1",
      rvprop: "ids|timestamp",
      redirects: "1",
      format: "json",
      formatversion: "2",
      titles: pageTitle,
    });
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, { signal });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      query?: { pages?: Array<{
        missing?: boolean;
        title?: string;
        extract?: string;
        fullurl?: string;
        revisions?: Array<{ revid?: number; timestamp?: string }>;
      }> };
    };
    const page = data.query?.pages?.[0];
    return page?.extract && page.title && page.fullurl && !page.missing ? page : null;
  };

  let page = await fetchPage(title);
  if (!page) {
    const searchQuery = new URLSearchParams({
      origin: "*",
      action: "query",
      list: "search",
      srsearch: `${title} history civilization`,
      srnamespace: "0",
      srlimit: "3",
      format: "json",
    });
    const searchResponse = await fetch(`https://en.wikipedia.org/w/api.php?${searchQuery}`, { signal });
    if (searchResponse.ok) {
      const searchData = (await searchResponse.json()) as { query?: { search?: Array<{ title: string }> } };
      const match = searchData.query?.search?.[0]?.title;
      if (match) page = await fetchPage(match);
    }
  }

  if (!page) throw new Error("No Wikipedia match");
  const revision = page.revisions?.[0];
  return {
    status: "reference-overview",
    title: page.title,
    brief: page.extract.split("\n")[0],
    reviewedAt: revision?.timestamp ?? null,
    sources: [
      { title: `Wikipedia — ${page.title}`, publisher: "Wikimedia Foundation", url: page.fullurl, note: "Open the article to review its inline citations and full bibliography." },
      { title: "Full citations and bibliography", publisher: "Wikipedia contributors", url: `${page.fullurl}#References`, note: "Direct link to the article's detailed source list when available." },
      ...(revision?.revid ? [{ title: "Cited article revision", publisher: "Wikimedia Foundation", url: `${page.fullurl}?oldid=${revision.revid}`, note: "Permanent revision used for this overview." }] : []),
    ],
  };
}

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

export default function Home() {
  const [year, setYear] = useState(0);
  const [collection, setCollection] = useState<HistoryCollection | null>(null);
  const [historyIndex, setHistoryIndex] = useState<HistoryIndex | null>(null);
  const [selected, setSelected] = useState<string | null>("Roman Empire");
  const [selectedFeature, setSelectedFeature] = useState<HistoryFeature | null>(null);
  const [search, setSearch] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [mapView, setMapView] = useState<MapView>({ x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  const [isPanning, setIsPanning] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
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
  const didPan = useRef(false);
  const snapshot = snapshotFor(year);
  const zoomLevel = MAP_WIDTH / mapView.width;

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
    if (!selected) {
      setBrief(null);
      return;
    }

    const controller = new AbortController();
    setBriefLoading(true);
    setBrief(null);
    const serverFallback = datasetBrief(selected, snapshot);
    fetch(`/api/civilization?name=${encodeURIComponent(selected)}&snapshot=${snapshot}`, { signal: controller.signal })
      .then((response) => response.json())
      .then(async (data: CivilizationBrief) => {
        if (data.status === "reference-overview" || selected === "Unrecorded region") return data;
        try {
          return await fetchWikipediaBrief(selected, controller.signal);
        } catch {
          try {
            return await fetchWikidataBrief(selected, controller.signal);
          } catch {
            return data.status === "dataset-record" ? data : serverFallback;
          }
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
    return () => controller.abort();
  }, [selected, snapshot]);

  const projection = useMemo(
    () =>
      geoNaturalEarth1().fitExtent(
        [
          [20, 18],
          [MAP_WIDTH - 20, MAP_HEIGHT - 18],
        ],
        { type: "Sphere" },
      ),
    [],
  );
  const path = useMemo(() => geoPath(projection), [projection]);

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
    setSelectedFeature(feature);
    setSelected(cleanName(feature) ?? featureLabel(feature));
  }, []);

  const zoomMap = useCallback((factor: number, clientX?: number, clientY?: number) => {
    setMapView((current) => {
      const nextWidth = Math.max(190, Math.min(MAP_WIDTH, current.width * factor));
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

  return (
    <main className="atlas-shell">
      <header className="topbar">
        <a className="brand" href="#map" aria-label="Chronicle Atlas home">
          <span className="brand-mark">CA</span>
          <span>Chronicle Atlas</span>
        </a>
        <div className="era-label"><span /> FIRST MILLENNIUM · 0—1000 CE</div>
        <button className="method-link" onClick={() => setShowInfo(true)}>About & data</button>
      </header>

      <section className="atlas-grid" id="map">
        <div className="map-panel">
          <div className="map-toolbar">
            <div>
              <span className="tiny-label">YEAR</span>
              <strong>{year.toLocaleString()} <small>CE</small></strong>
            </div>
            <div className="snapshot-pill">Map snapshot · {snapshot === 0 ? "1 BCE" : `${snapshot} CE`}</div>
            <div className="zoom-controls" aria-label="Map zoom controls">
              <span>{zoomLevel.toFixed(1)}×</span>
              <button onClick={() => zoomMap(0.68)} aria-label="Zoom in">＋</button>
              <button onClick={() => zoomMap(1.47)} aria-label="Zoom out">−</button>
              <button onClick={resetMapView} aria-label="Reset map view">↺</button>
            </div>
          </div>

          <div className="map-stage">
            {loading && <div className="map-state">Drawing the {snapshot} CE world…</div>}
            {error && <div className="map-state error">{error}</div>}
            <svg
              ref={svgRef}
              viewBox={`${mapView.x} ${mapView.y} ${mapView.width} ${mapView.height}`}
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
                setMapView({
                  ...start.view,
                  x: Math.max(0, Math.min(MAP_WIDTH - start.view.width, start.view.x - deltaX)),
                  y: Math.max(0, Math.min(MAP_HEIGHT - start.view.height, start.view.y - deltaY)),
                });
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
                panStart.current = null;
                setIsPanning(false);
                window.setTimeout(() => { didPan.current = false; }, 0);
              }}
              onPointerCancel={() => {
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
              </defs>
              <rect width={MAP_WIDTH} height={MAP_HEIGHT} rx="22" fill="url(#ocean-glow)" />
              <g className="map-content">
                <path d={path({ type: "Sphere" }) ?? undefined} className="sphere" />
                <path d={path(geoGraticule10()) ?? undefined} className="graticule" />
                {collection?.features.map((feature, index) => {
                  const name = cleanName(feature);
                  const label = featureLabel(feature);
                  const active = Boolean((name && selected === name) || selectedFeature === feature);
                  const d = path(feature) ?? undefined;
                  if (!d) return null;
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
              </g>
            </svg>
            {tooltip && <div className="tooltip" style={{ left: tooltip.x + 14, top: tooltip.y + 14 }}>{tooltip.name}</div>}
            <div className="map-legend"><i /> Boundaries are approximate <span>Scroll to zoom · drag to pan · click to inspect</span></div>
          </div>

          <div className="timeline">
            <button className="play-button" onClick={() => setIsPlaying((value) => !value)} aria-label={isPlaying ? "Pause timeline" : "Play timeline"}>
              {isPlaying ? "Ⅱ" : "▶"}
            </button>
            <div className="range-wrap">
              <input aria-label="Year from 0 to 1000 CE" type="range" min="0" max="1000" step="10" value={year} onChange={(event) => setYear(Number(event.target.value))} />
              <div className="ticks">{SNAPSHOTS.map((value) => <span key={value}>{value}</span>)}</div>
            </div>
          </div>
        </div>

        <aside className="inspector">
          <div className="inspector-head">
            <span className="tiny-label">CIVILIZATIONS IN SNAPSHOT</span>
            <strong>{namedCivilizations.length}</strong>
          </div>
          <label className="search-box">
            <span>⌕</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a civilization…" />
          </label>
          <div className="civilization-list">
            {visibleCivilizations.map(({ name, regions }) => (
              <button key={name} className={selected === name ? "active" : ""} onClick={() => { setSelectedFeature(null); setSelected(name); }}>
                <i style={{ backgroundColor: colorFor(name) }} />
                <span>{name}<small>{regions > 1 ? `${regions} mapped regions` : "Mapped region"}</small></span>
                <b>›</b>
              </button>
            ))}
          </div>
          {selected && (
            <div className="selection-card">
              <div className="selection-accent" style={{ backgroundColor: colorFor(selected) }} />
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
        <div className="info-backdrop" onMouseDown={() => setShowInfo(false)}>
          <aside className="info-drawer" role="dialog" aria-modal="true" aria-labelledby="info-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="drawer-close" onClick={() => setShowInfo(false)} aria-label="Close information">×</button>
            <p className="eyebrow">DOCUMENTATION</p>
            <h2 id="info-title">About this atlas</h2>
            <p className="drawer-lead">A living view of recorded civilizations and cultural regions across the first millennium.</p>
            <div className="info-section">
              <span>01</span>
              <div><h3>How to read the map</h3><p>Choose any year from 0–1000 CE. Status updates immediately, while the colored geometry uses the latest available century snapshot at or before that year. Scroll or use +/− to zoom, drag to pan, then click a region to inspect it.</p></div>
            </div>
            <div className="info-section">
              <span>02</span>
              <div><h3>A note on certainty</h3><p>Ancient borders overlap, shift, and are often debated. These shapes are historical orientation, not surveyed frontiers. Boundary confidence shown in the inspector comes from the source data.</p></div>
            </div>
            <div className="info-section">
              <span>03</span>
              <div><h3>Source and license</h3><p><a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noreferrer">Historical Basemaps by André Ourednik ↗</a>, licensed GPL-3.0. Coverage includes named states, kingdoms, empires, archaeological cultures, and regional peoples represented by the source.</p></div>
            </div>
            <div className="info-section">
              <span>04</span>
              <div><h3>Research standard</h3><p>The app tries an exact Wikipedia match, corrected historical names, Wikipedia search, and Wikidata before falling back to the exact Historical Basemaps record. Every selection therefore retains a visible source trail. Interpretive boundary explanations are clearly labeled as inference and are never presented as feature-specific proof.</p></div>
            </div>
            <div className="info-section">
              <span>05</span>
              <div><h3>Why shapes remain uncertain</h3><p>The map source explicitly warns that ancient cultural areas can overlap and that modern polygon geometry is an imperfect representation of premodern authority. Its BORDERPRECISION field distinguishes approximate, moderately precise, and legally determined boundaries; this app preserves that distinction and links the exact snapshot used.</p></div>
            </div>
            <p className="drawer-footnote">The 0 CE view uses the source’s 1 BCE snapshot because the historical calendar has no year zero.</p>
          </aside>
        </div>
      )}
    </main>
  );
}
