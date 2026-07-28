import type { HistoricalEvent } from "../historical-timeline";
import type { MapView } from "../map-logic";

export type HistoryFeature = GeoJSON.Feature<
  GeoJSON.Geometry,
  Record<string, unknown>
>;

export type HistoryCollection = GeoJSON.FeatureCollection<
  GeoJSON.Geometry,
  Record<string, unknown>
>;

export type HistoryIndex = {
  years: number[];
  civilizations: Record<string, number[]>;
};

export type CivilizationBrief = {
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

export type DetailTab = "overview" | "timeline" | "evidence";
export type ZoomRenderMode = "in" | "out";

export type TerrainBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TerrainTile = TerrainBounds & {
  key: string;
  href: string;
};

export type NamedCivilization = {
  name: string;
  regions: number;
};

export type FeatureMetadata = {
  recordedName: string | null;
  subject: string | null;
  partOf: string | null;
  coastlineFit: string;
  featureSources: string[];
};

export type TerritoryPortrait = {
  paths: string[];
  view: MapView;
};
