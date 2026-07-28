/**
 * Pure map rules shared by the UI and tests.
 *
 * Keep browser APIs and React state out of this module. The atlas has several
 * coordinate systems (geographic degrees, SVG user units, and CSS pixels);
 * isolating the conversion rules here makes accidental stretching, incorrect
 * pointer anchoring, and unbounded auto-zoom much easier to catch.
 */

export type MapView = { x: number; y: number; width: number; height: number };
export type MapBounds = [west: number, north: number, east: number, south: number];
export type MapPoint = [x: number, y: number];

export type LabelCandidate = {
  name: string;
  point: MapPoint;
  area: number;
};

export const ATLAS_YEAR_MIN = 0;
export const ATLAS_YEAR_MAX = 1500;
export const ATLAS_YEAR_STEP = 10;
const WHEEL_LINE_HEIGHT = 16;
const WHEEL_DELTA_LIMIT = 220;
// The initial continuous curve used 0.0015, which protected frame rate but
// required too much wheel travel compared with the newly fast compositor pan.
// This value restores roughly one-third zoom per conventional 100px mouse-wheel
// tick while still making tiny trackpad deltas gradual instead of jumpy.
const WHEEL_ZOOM_SENSITIVITY = 0.0028;

/**
 * Converts the year URL parameter into a supported timeline value.
 *
 * The UI permits decade-level exploration while source geometry exists only
 * for century snapshots. Rounding here keeps pasted URLs consistent with the
 * range input instead of creating invisible in-between states.
 */
export function yearFromUrl(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  const clamped = Math.max(ATLAS_YEAR_MIN, Math.min(ATLAS_YEAR_MAX, parsed));
  return Math.round(clamped / ATLAS_YEAR_STEP) * ATLAS_YEAR_STEP;
}

/**
 * Chooses the latest available century snapshot at or before the selected year.
 * Snapshot zero represents the source dataset's 1 BCE geometry because the
 * historical calendar has no year zero; the UI explains this distinction.
 */
export function snapshotForYear(year: number): number {
  return Math.min(ATLAS_YEAR_MAX, Math.floor(year / 100) * 100);
}

/**
 * Returns the uniform SVG-to-screen scale and centered letterbox offsets.
 *
 * `preserveAspectRatio="xMidYMid meet"` intentionally prevents territories
 * from stretching when the resizable sidebar changes the map wrapper. Pointer
 * math must account for the unused horizontal or vertical space created by
 * that fit mode, hence the explicit offsets.
 */
export function mapViewportMetrics(
  container: { width: number; height: number },
  view: MapView,
) {
  const scale = Math.min(container.width / view.width, container.height / view.height);
  const renderedWidth = view.width * scale;
  const renderedHeight = view.height * scale;
  return {
    scale,
    offsetX: (container.width - renderedWidth) / 2,
    offsetY: (container.height - renderedHeight) / 2,
  };
}

/**
 * Converts browser wheel input into a continuous zoom multiplier.
 *
 * Trackpads commonly emit many tiny pixel deltas while mouse wheels emit a
 * smaller number of much larger line/page deltas. Treating every event as a
 * fixed 22–28% jump made high-resolution trackpads feel both abrupt and
 * needlessly expensive. Normalizing the units and using an exponential curve
 * preserves direction, makes small deltas genuinely small, and caps a single
 * event so unusual drivers cannot jump across the whole zoom range.
 */
export function wheelZoomFactor(
  deltaY: number,
  deltaMode: number,
  pageHeight: number,
): number {
  const pixels = deltaY * (
    deltaMode === 1
      ? WHEEL_LINE_HEIGHT
      : deltaMode === 2
        ? Math.max(1, pageHeight)
        : 1
  );
  const boundedPixels = Math.max(-WHEEL_DELTA_LIMIT, Math.min(WHEEL_DELTA_LIMIT, pixels));
  return Math.exp(boundedPixels * WHEEL_ZOOM_SENSITIVITY);
}

/**
 * Fits one or more projected territory bounds into the fixed-ratio SVG view.
 *
 * `minimumWidth` deliberately prevents a tiny island from auto-zooming all the
 * way to the manual 20× limit. Sidebar focus should retain geographic context;
 * users can still zoom further themselves. Bounds are clamped so the view
 * never exposes space beyond the finite world map.
 */
export function fitViewToBounds(
  bounds: MapBounds,
  options: {
    mapWidth: number;
    mapHeight: number;
    minimumWidth: number;
    padding: number;
  },
): MapView {
  const [west, north, east, south] = bounds;
  const horizontalSpan = Math.max(1, east - west);
  const verticalSpan = Math.max(1, south - north);
  const paddedWidth = Math.max(
    horizontalSpan * options.padding,
    verticalSpan * options.padding * (options.mapWidth / options.mapHeight),
  );
  const width = Math.max(
    options.minimumWidth,
    Math.min(options.mapWidth, paddedWidth),
  );
  const height = width * (options.mapHeight / options.mapWidth);
  const centerX = (west + east) / 2;
  const centerY = (north + south) / 2;

  return {
    x: Math.max(0, Math.min(options.mapWidth - width, centerX - width / 2)),
    y: Math.max(0, Math.min(options.mapHeight - height, centerY - height / 2)),
    width,
    height,
  };
}

/**
 * Selects a terrain pyramid level without ever requesting an absent level.
 *
 * Each level doubles source resolution. `ceil(log2(zoom))` switches before the
 * current level becomes visibly soft, while clamping protects world view and
 * extreme manual zoom.
 */
export function terrainLevelForZoom(zoomLevel: number, levelCount: number): number {
  if (levelCount <= 0) throw new RangeError("Terrain pyramid needs at least one level.");
  return Math.max(
    0,
    Math.min(levelCount - 1, Math.ceil(Math.log2(Math.max(1, zoomLevel)))),
  );
}

/**
 * Greedily removes overlapping civilization labels.
 *
 * Candidates must already be sorted by importance. The width estimate mirrors
 * the uppercase map typography closely enough to avoid obvious collisions
 * without forcing a browser layout read for every SVG text node. Selected and
 * hovered names can be forced through the collision filter so interaction
 * feedback is never hidden.
 */
export function removeLabelCollisions(
  candidates: LabelCandidate[],
  zoomLevel: number,
  forcedNames: ReadonlySet<string>,
): LabelCandidate[] {
  const accepted: LabelCandidate[] = [];
  const occupied: Array<{ left: number; right: number; top: number; bottom: number }> = [];

  for (const candidate of candidates) {
    const halfWidth = (candidate.name.length * 5.7 + 10) / (2 * zoomLevel);
    const halfHeight = 7 / zoomLevel;
    const bounds = {
      left: candidate.point[0] - halfWidth,
      right: candidate.point[0] + halfWidth,
      top: candidate.point[1] - halfHeight,
      bottom: candidate.point[1] + halfHeight,
    };
    const collides = occupied.some((other) =>
      bounds.left < other.right &&
      bounds.right > other.left &&
      bounds.top < other.bottom &&
      bounds.bottom > other.top,
    );
    if (!forcedNames.has(candidate.name) && collides) continue;
    accepted.push(candidate);
    occupied.push(bounds);
  }

  return accepted;
}
