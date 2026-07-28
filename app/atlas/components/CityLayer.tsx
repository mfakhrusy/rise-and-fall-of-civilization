import type { RefObject } from "react";
import type { HistoricalCity } from "../../cities";

type ProjectedCity = {
  city: HistoricalCity;
  point: [number, number];
};

type Props = {
  cities: ProjectedCity[];
  zoomLevel: number;
  activeCity: HistoricalCity | null;
  didPan: RefObject<boolean>;
  onSelect: (city: HistoricalCity) => void;
  onTooltip: (tooltip: { name: string; x: number; y: number } | null) => void;
};

export function CityLayer({
  cities,
  zoomLevel,
  activeCity,
  didPan,
  onSelect,
  onTooltip,
}: Props) {
  return (
    <g className="city-layer">
      {cities.map(({ city, point }) => {
        const active = activeCity?.id === city.id;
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
              if (!didPan.current) onSelect(city);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(city);
              }
            }}
            onMouseMove={(event) => {
              if (!didPan.current) {
                onTooltip({
                  name: `${city.name} · ${city.prominence}`,
                  x: event.clientX,
                  y: event.clientY,
                });
              }
            }}
            onMouseLeave={() => onTooltip(null)}
          >
            {/* The transparent hitbox includes the full label; requiring a
                precise click on the dot was especially difficult on touch
                screens and crowded regions. */}
            <rect
              className="city-hitbox"
              x={-10 / zoomLevel}
              y={-19 / zoomLevel}
              width={(labelWidth + 18) / zoomLevel}
              height={26 / zoomLevel}
              rx={4 / zoomLevel}
            />
            <circle
              className="city-halo"
              r={active ? 8 / zoomLevel : 6 / zoomLevel}
            />
            <circle
              className="city-dot"
              r={active ? 3.4 / zoomLevel : 2.5 / zoomLevel}
            />
            <text
              x={cityLabelX}
              y={cityLabelY}
              style={{
                fontSize: `${8.5 / zoomLevel}px`,
                strokeWidth: `${2.5 / zoomLevel}px`,
              }}
            >
              {city.name}
            </text>
          </g>
        );
      })}
    </g>
  );
}

