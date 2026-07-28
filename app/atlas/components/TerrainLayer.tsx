import type { TerrainBounds, TerrainTile } from "../types";

type Props = {
  bounds: TerrainBounds;
  baseTiles: TerrainTile[];
  detailTiles: TerrainTile[];
};

export function TerrainLayer({ bounds, baseTiles, detailTiles }: Props) {
  return (
    <g className="terrain-layer" clipPath="url(#world-clip)" aria-hidden="true">
      <image
        className="terrain-fallback"
        href="/data/natural-earth-2.jpg"
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
        preserveAspectRatio="none"
      />
      {baseTiles.map((tile) => (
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
      {detailTiles.map((tile) => (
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
  );
}

