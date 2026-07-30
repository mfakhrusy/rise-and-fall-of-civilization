"use client";

import { geoEquirectangular, geoGraticule10, geoPath } from "d3-geo";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CITY_ZOOM_THRESHOLD,
  colorFor,
  MAP_FOCUS_MIN_VIEW_WIDTH,
  MAP_HEIGHT,
  MAP_MIN_SCREEN_WIDTH,
  MAP_MIN_VIEW_WIDTH,
  MAP_WIDTH,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  terrainTile,
  TERRAIN_LEVELS,
  TERRAIN_TILE_OVERSCAN,
  TERRAIN_TILE_SIZE,
  ZOOM_COMMIT_DELAY,
} from "./atlas/config";
import {
  cleanName,
  datasetBrief,
  featureLabel,
  fetchWikidataBrief,
} from "./atlas/history";
import type {
  CivilizationBrief,
  DetailTab,
  HistoryCollection,
  HistoryFeature,
  HistoryIndex,
  ZoomRenderMode,
} from "./atlas/types";
import { AboutDrawer } from "./atlas/components/AboutDrawer";
import { CityLayer } from "./atlas/components/CityLayer";
import { CivilizationInspector } from "./atlas/components/CivilizationInspector";
import { MapToolbar } from "./atlas/components/MapToolbar";
import { TerrainLayer } from "./atlas/components/TerrainLayer";
import { YearTimeline } from "./atlas/components/YearTimeline";
import { HISTORICAL_CITIES, type HistoricalCity } from "./cities";
import {
  ATLAS_YEAR_MAX,
  fitViewToBounds,
  type MapView,
  mapViewportMetrics,
  removeLabelCollisions,
  snapshotForYear,
  terrainLevelForZoom,
  wheelZoomFactor,
  yearFromUrl,
} from "./map-logic";

export default function Home() {
  const [year, setYear] = useState(0);
  const [hasRestoredYear, setHasRestoredYear] = useState(false);
  const [collection, setCollection] = useState<HistoryCollection | null>(null);
  const [historyIndex, setHistoryIndex] = useState<HistoryIndex | null>(null);
  const [selected, setSelected] = useState<string | null>("Roman Empire");
  const [selectedFeature, setSelectedFeature] = useState<HistoryFeature | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mapView, setMapView] = useState<MapView>({ x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT });
  const [isPanning, setIsPanning] = useState(false);
  const [showTerrain, setShowTerrain] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showCities, setShowCities] = useState(true);
  const [selectedCity, setSelectedCity] = useState<HistoricalCity | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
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
  const atlasGridRef = useRef<HTMLElement | null>(null);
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
  // Sidebar dragging follows the same two-phase model as map pan and zoom:
  // imperative visual updates during the high-frequency gesture, followed by
  // one declarative React commit. Re-rendering Home for every pointer event
  // would revisit hundreds of SVG paths, labels, terrain tiles, and inspector
  // rows even though only the grid track width changed.
  const sidebarWidthRef = useRef(SIDEBAR_DEFAULT);
  const pendingSidebarWidth = useRef<number | null>(null);
  const sidebarResizeFrame = useRef<number | null>(null);
  const infoCloseTimer = useRef<number | null>(null);
  const didPan = useRef(false);
  const snapshot = snapshotForYear(year);
  const zoomLevel = MAP_WIDTH / mapView.width;
  const citiesVisible = showCities && zoomLevel >= CITY_ZOOM_THRESHOLD;

  useEffect(() => () => {
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    if (zoomFrame.current !== null) window.cancelAnimationFrame(zoomFrame.current);
    if (zoomCommitTimer.current !== null) window.clearTimeout(zoomCommitTimer.current);
    if (sidebarResizeFrame.current !== null) {
      window.cancelAnimationFrame(sidebarResizeFrame.current);
    }
    if (infoCloseTimer.current !== null) window.clearTimeout(infoCloseTimer.current);
  }, []);

  useEffect(() => {
    mapViewRef.current = mapView;
  }, [mapView]);

  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth;
  }, [sidebarWidth]);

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
        if (current >= ATLAS_YEAR_MAX) {
          setIsPlaying(false);
          return ATLAS_YEAR_MAX;
        }
        return Math.min(ATLAS_YEAR_MAX, current + 10);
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
  const graticulePath = useMemo(
    () => path(geoGraticule10()) ?? undefined,
    [path],
  );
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

  const selectedYears = selected ? historyIndex?.civilizations[selected] ?? [] : [];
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

  const queueSidebarWidth = useCallback((width: number) => {
    pendingSidebarWidth.current = width;
    if (sidebarResizeFrame.current !== null) return;

    // Pointer devices can report substantially faster than the display can
    // paint. Coalescing those reports avoids redundant layout passes while
    // still tracking the pointer once per visible frame.
    sidebarResizeFrame.current = window.requestAnimationFrame(() => {
      const nextWidth = pendingSidebarWidth.current;
      if (nextWidth !== null) {
        atlasGridRef.current?.style.setProperty(
          "--sidebar-width",
          `${nextWidth}px`,
        );
        sidebarWidthRef.current = nextWidth;
      }
      sidebarResizeFrame.current = null;
    });
  }, []);

  const flushSidebarWidth = useCallback(() => {
    if (sidebarResizeFrame.current !== null) {
      window.cancelAnimationFrame(sidebarResizeFrame.current);
    }
    const nextWidth = pendingSidebarWidth.current ?? sidebarWidthRef.current;
    atlasGridRef.current?.style.setProperty(
      "--sidebar-width",
      `${nextWidth}px`,
    );
    sidebarWidthRef.current = nextWidth;
    pendingSidebarWidth.current = null;
    sidebarResizeFrame.current = null;
    // This is the gesture's only React update for the width. It refreshes ARIA
    // state, the Widen/Reset label, and persisted preferences after the visual
    // drag is already at the exact same position, preventing a release jump.
    setSidebarWidth(nextWidth);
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
      <section
        ref={atlasGridRef}
        className={`atlas-grid ${isResizingSidebar ? "is-resizing" : ""}`}
        id="map"
        style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
      >
        <div className="map-panel">
          <MapToolbar
            year={year}
            snapshot={snapshot}
            showTerrain={showTerrain}
            showLabels={showLabels}
            showCities={showCities}
            zoomLevel={zoomLevel}
            mapView={mapView}
            onToggleTerrain={() => setShowTerrain((value) => !value)}
            onToggleLabels={() => setShowLabels((value) => !value)}
            onToggleCities={() => setShowCities((value) => !value)}
            onZoomIn={() => zoomMap(0.58)}
            onZoomOut={() => zoomMap(1.72)}
            onResetView={resetMapView}
            onOpenInfo={openInfo}
          />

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
                  <TerrainLayer
                    bounds={terrainBounds}
                    baseTiles={baseTerrainTiles}
                    detailTiles={visibleTerrainTiles}
                  />
                )}
                <path d={path({ type: "Sphere" }) ?? undefined} className="sphere" />
                <path d={graticulePath} className="graticule" />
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
                  <CityLayer
                    cities={projectedCities}
                    zoomLevel={zoomLevel}
                    activeCity={activeSelectedCity}
                    didPan={didPan}
                    onSelect={selectCity}
                    onTooltip={setTooltip}
                  />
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

          <YearTimeline
            year={year}
            isPlaying={isPlaying}
            onTogglePlayback={() => setIsPlaying((value) => !value)}
            onYearChange={setYear}
          />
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
            sidebarResizeStart.current = {
              clientX: event.clientX,
              width: sidebarWidthRef.current,
            };
            setIsResizingSidebar(true);
          }}
          onPointerMove={(event) => {
            const start = sidebarResizeStart.current;
            if (!start) return;
            queueSidebarWidth(
              constrainSidebarWidth(
                start.width - (event.clientX - start.clientX),
              ),
            );
          }}
          onPointerUp={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
            flushSidebarWidth();
            sidebarResizeStart.current = null;
            setIsResizingSidebar(false);
          }}
          onPointerCancel={() => {
            flushSidebarWidth();
            sidebarResizeStart.current = null;
            setIsResizingSidebar(false);
          }}
        >
          <span />
        </div>

        <CivilizationInspector
          civilizations={namedCivilizations}
          sidebarWidth={sidebarWidth}
          onToggleSidebarWidth={toggleSidebarWidth}
          activeCity={activeSelectedCity}
          selected={selected}
          onFocusCivilization={focusCivilization}
          year={year}
          snapshot={snapshot}
          isSelectedActive={isSelectedActive}
          detailTab={detailTab}
          onDetailTabChange={setDetailTab}
          territoryPortrait={territoryPortrait}
          portraitGraticulePath={graticulePath}
          featureMetadata={featureMetadata}
          selectedFeatureCount={selectedFeatures.length}
          precision={precision}
          selectedYears={selectedYears}
          brief={brief}
          briefLoading={briefLoading}
          onNavigateToYear={(targetYear) => {
            setYear(targetYear);
            if (selected) focusCivilization(selected);
            // Focusing normally opens Overview. Timeline jumps keep chronology
            // visible so adjacent dates remain quick to compare.
            setDetailTab("timeline");
          }}
        />
      </section>

      {showInfo && (
        <AboutDrawer
          isClosing={isInfoClosing}
          onClose={() => closeInfo()}
        />
      )}
    </main>
  );
}
