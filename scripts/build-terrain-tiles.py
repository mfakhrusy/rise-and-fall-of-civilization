#!/usr/bin/env python3
"""Build the browser's equirectangular terrain pyramid from Natural Earth II.

This is an offline build step, not a runtime tile server.  Keeping terrain in
the same projection as the historical SVG avoids the alignment drift that a
typical Web Mercator provider would introduce.  The checked-in manifest is the
contract between this script and ``TERRAIN_LEVELS`` in ``app/page.tsx``.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

from PIL import Image

# Pillow's default decompression-bomb guard rejects the official 21,600 ×
# 10,800 source. Disabling it is safe here only because this script is intended
# for a trusted, manually downloaded Natural Earth raster—not arbitrary uploads.
Image.MAX_IMAGE_PIXELS = None

TILE_SIZE = 512
# Five roughly doubling levels cover the atlas's current 1×–20× zoom range.
# The smallest level is intentionally cheap at world view; the largest retains
# the complete resolution of Natural Earth's public-domain 10m raster.
LEVEL_WIDTHS = (1350, 2700, 5400, 10800, 21600)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path, help="Natural Earth GeoTIFF")
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("public/data/terrain"),
        help="Tile output directory",
    )
    args = parser.parse_args()

    args.output.mkdir(parents=True, exist_ok=True)
    levels: list[dict[str, int]] = []

    with Image.open(args.source) as source:
        source = source.convert("RGB")
        for level, width in enumerate(LEVEL_WIDTHS):
            height = width // 2
            level_image = (
                source
                if source.size == (width, height)
                else source.resize((width, height), Image.Resampling.LANCZOS)
            )
            columns = math.ceil(width / TILE_SIZE)
            rows = math.ceil(height / TILE_SIZE)
            level_dir = args.output / str(level)
            level_dir.mkdir(parents=True, exist_ok=True)

            for row in range(rows):
                row_dir = level_dir / str(row)
                row_dir.mkdir(parents=True, exist_ok=True)
                top = row * TILE_SIZE
                bottom = min(height, top + TILE_SIZE)
                for column in range(columns):
                    left = column * TILE_SIZE
                    right = min(width, left + TILE_SIZE)
                    tile = level_image.crop((left, top, right, bottom))
                    # JPEG quality 80 with 4:2:0 chroma is a deliberate
                    # bandwidth/detail compromise for shaded relief. Territory
                    # boundaries and labels remain lossless SVG layers.
                    tile.save(
                        row_dir / f"{column}.jpg",
                        "JPEG",
                        quality=80,
                        subsampling=2,
                    )

            levels.append(
                {
                    "level": level,
                    "width": width,
                    "height": height,
                    "columns": columns,
                    "rows": rows,
                }
            )
            print(f"level {level}: {width}x{height}, {columns * rows} tiles")

    manifest = {
        "source": "Natural Earth II with Shaded Relief and Water",
        "sourceUrl": "https://www.naturalearthdata.com/downloads/10m-raster-data/10m-natural-earth-2/",
        "license": "Public domain",
        "tileSize": TILE_SIZE,
        "format": "jpg",
        "levels": levels,
    }
    (args.output / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
