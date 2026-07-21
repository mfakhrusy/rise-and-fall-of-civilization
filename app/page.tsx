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
  const [search, setSearch] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [showInfo, setShowInfo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const cache = useRef(new Map<number, HistoryCollection>());
  const snapshot = snapshotFor(year);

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
  const isSelectedActive = namedCivilizations.some(({ name }) => name === selected);
  const precision = useMemo(() => {
    if (!collection || !selected) return null;
    const feature = collection.features.find((item) => cleanName(item) === selected);
    const value = Number(feature?.properties?.BORDERPRECISION ?? 1);
    return value === 3 ? "documented" : value === 2 ? "moderate" : "approximate";
  }, [collection, selected]);

  const selectFeature = useCallback((feature: HistoryFeature) => {
    const name = cleanName(feature);
    if (name) setSelected(name);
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
              <button onClick={() => setZoom((value) => Math.min(2.25, value + 0.25))} aria-label="Zoom in">＋</button>
              <button onClick={() => setZoom((value) => Math.max(1, value - 0.25))} aria-label="Zoom out">−</button>
            </div>
          </div>

          <div className="map-stage">
            {loading && <div className="map-state">Drawing the {snapshot} CE world…</div>}
            {error && <div className="map-state error">{error}</div>}
            <svg
              viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
              role="img"
              aria-label={`World civilizations represented by the ${snapshot} CE historical snapshot`}
              onMouseLeave={() => setTooltip(null)}
            >
              <defs>
                <filter id="soft-edge"><feGaussianBlur stdDeviation="0.35" /></filter>
                <radialGradient id="ocean-glow" cx="50%" cy="45%" r="68%">
                  <stop offset="0%" stopColor="#152d35" />
                  <stop offset="100%" stopColor="#07191f" />
                </radialGradient>
              </defs>
              <rect width={MAP_WIDTH} height={MAP_HEIGHT} rx="22" fill="url(#ocean-glow)" />
              <g className="map-content" style={{ transform: `scale(${zoom})`, transformOrigin: "center" }}>
                <path d={path({ type: "Sphere" }) ?? undefined} className="sphere" />
                <path d={path(geoGraticule10()) ?? undefined} className="graticule" />
                {collection?.features.map((feature, index) => {
                  const name = cleanName(feature);
                  const label = featureLabel(feature);
                  const active = Boolean(name && selected === name);
                  const d = path(feature) ?? undefined;
                  if (!d) return null;
                  return (
                    <path
                      key={`${snapshot}-${index}`}
                      d={d}
                      fill={colorFor(name)}
                      className={`territory ${active ? "selected" : ""} ${name ? "named" : "unnamed"}`}
                      tabIndex={name ? 0 : -1}
                      aria-label={name ? `${label}, part of ${name}` : label}
                      onClick={() => selectFeature(feature)}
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
            <div className="map-legend"><i /> Boundaries are approximate <span>Click any colored region</span></div>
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
              <button key={name} className={selected === name ? "active" : ""} onClick={() => setSelected(name)}>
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
                <div><dt>Dataset appearances</dt><dd>{selectedYears.length ? selectedYears.map((value) => value === 0 ? "1 BCE" : value).join(" · ") : "No indexed snapshots"}</dd></div>
              </dl>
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
              <div><h3>How to read the map</h3><p>Choose any year from 0–1000 CE. Status updates immediately, while the colored geometry uses the latest available century snapshot at or before that year. Click a region or use search to inspect a civilization.</p></div>
            </div>
            <div className="info-section">
              <span>02</span>
              <div><h3>A note on certainty</h3><p>Ancient borders overlap, shift, and are often debated. These shapes are historical orientation, not surveyed frontiers. Boundary confidence shown in the inspector comes from the source data.</p></div>
            </div>
            <div className="info-section">
              <span>03</span>
              <div><h3>Source and license</h3><p><a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noreferrer">Historical Basemaps by André Ourednik ↗</a>, licensed GPL-3.0. Coverage includes named states, kingdoms, empires, archaeological cultures, and regional peoples represented by the source.</p></div>
            </div>
            <p className="drawer-footnote">The 0 CE view uses the source’s 1 BCE snapshot because the historical calendar has no year zero.</p>
          </aside>
        </div>
      )}
    </main>
  );
}
