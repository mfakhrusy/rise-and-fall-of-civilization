import { MAP_MIN_VIEW_WIDTH } from "../config";
import type { MapView } from "../../map-logic";

type Props = {
  year: number;
  snapshot: number;
  showTerrain: boolean;
  showLabels: boolean;
  showCities: boolean;
  zoomLevel: number;
  mapView: MapView;
  onToggleTerrain: () => void;
  onToggleLabels: () => void;
  onToggleCities: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  onOpenInfo: () => void;
};

export function MapToolbar({
  year,
  snapshot,
  showTerrain,
  showLabels,
  showCities,
  zoomLevel,
  mapView,
  onToggleTerrain,
  onToggleLabels,
  onToggleCities,
  onZoomIn,
  onZoomOut,
  onResetView,
  onOpenInfo,
}: Props) {
  return (
    <header className="map-toolbar">
      <div className="atlas-identity">
        <a className="brand" href="#map" aria-label="Chronicle Atlas home">
          Chronicle Atlas
        </a>
        <span className="toolbar-divider" aria-hidden="true" />
        <div className="year-control">
          <strong>{year.toLocaleString()} CE</strong>
          <span>{snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot</span>
        </div>
      </div>
      <div className="map-actions">
        <div className="layer-controls" aria-label="Map layers">
          <button
            className={showTerrain ? "active" : ""}
            onClick={onToggleTerrain}
            aria-pressed={showTerrain}
          >
            Terrain
          </button>
          <button
            className={showLabels ? "active" : ""}
            onClick={onToggleLabels}
            aria-pressed={showLabels}
          >
            Labels
          </button>
          <button
            className={showCities ? "active" : ""}
            onClick={onToggleCities}
            aria-pressed={showCities}
          >
            Cities
          </button>
        </div>
        <div className="zoom-controls" aria-label="Map zoom controls">
          <span>{zoomLevel.toFixed(1)}×</span>
          <button
            onClick={onZoomIn}
            aria-label="Zoom in"
            disabled={mapView.width <= MAP_MIN_VIEW_WIDTH + 0.01}
          >
            ＋
          </button>
          <button
            onClick={onZoomOut}
            aria-label="Zoom out"
            disabled={zoomLevel <= 1.001}
          >
            −
          </button>
          <button onClick={onResetView} aria-label="Reset map view">
            ↺
          </button>
        </div>
        <button className="method-link" onClick={onOpenInfo}>
          About
        </button>
      </div>
    </header>
  );
}
