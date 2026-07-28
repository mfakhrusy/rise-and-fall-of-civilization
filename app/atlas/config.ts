import type { TerrainBounds, TerrainTile } from "./types";
import { ATLAS_YEAR_MAX } from "../map-logic";

export const SNAPSHOTS = Array.from(
  { length: ATLAS_YEAR_MAX / 100 + 1 },
  (_, index) => index * 100,
);
export const MAP_WIDTH = 1200;
export const MAP_HEIGHT = 560;
export const MAP_MIN_VIEW_WIDTH = 60;

// Sidebar focus stops at 10× even though manual zoom reaches 20×. This keeps
// some geographic context around islands and other very small territories.
export const MAP_FOCUS_MIN_VIEW_WIDTH = 120;
export const TERRAIN_TILE_SIZE = 512;
export const TERRAIN_TILE_OVERSCAN = 2;
export const ZOOM_COMMIT_DELAY = 180;
export const TERRAIN_LEVELS = [
  { level: 0, width: 1350, height: 675, columns: 3, rows: 2 },
  { level: 1, width: 2700, height: 1350, columns: 6, rows: 3 },
  { level: 2, width: 5400, height: 2700, columns: 11, rows: 6 },
  { level: 3, width: 10800, height: 5400, columns: 22, rows: 11 },
  { level: 4, width: 21600, height: 10800, columns: 43, rows: 22 },
] as const;

export type TerrainLevel = (typeof TERRAIN_LEVELS)[number];

export const terrainTile = (
  level: TerrainLevel,
  row: number,
  column: number,
  bounds: TerrainBounds,
): TerrainTile => {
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

export const CITY_ZOOM_THRESHOLD = 1.5;
export const SIDEBAR_DEFAULT = 360;
export const SIDEBAR_MIN = 320;
export const SIDEBAR_MAX = 620;
export const DETAIL_DEFAULT = 420;
export const DETAIL_MIN = 180;
export const DETAIL_MAX = 700;
export const INSPECTOR_FIXED_SPACE = 250;
export const MAP_MIN_SCREEN_WIDTH = 520;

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

export const colorFor = (name: string | null) => {
  if (!name || name.toLowerCase() === "unclaimed") return "#465159";
  // A stable string hash keeps a civilization's color consistent across
  // snapshots without maintaining a fragile hand-authored color registry.
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return FEATURE_COLORS[hash % FEATURE_COLORS.length];
};
