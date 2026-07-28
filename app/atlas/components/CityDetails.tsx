import type { HistoricalCity } from "../../cities";

type Props = {
  city: HistoricalCity;
  year: number;
};

export function CityDetails({ city, year }: Props) {
  return (
    <div className="selection-card city-selection-card">
      <p className="tiny-label">SELECTED CITY</p>
      <h2>{city.name}</h2>
      {city.historicalName && city.historicalName !== city.name && (
        <p className="city-historical-name">{city.historicalName}</p>
      )}
      <div className="status present">
        <i /> Shown at {year} CE
      </div>
      <dl>
        <div>
          <dt>Historical role</dt>
          <dd>{city.prominence}</dd>
        </div>
        <div>
          <dt>Atlas period</dt>
          <dd>
            {city.from}–{city.to} CE
          </dd>
        </div>
        <div>
          <dt>Coordinates</dt>
          <dd>
            {Math.abs(city.coordinates[1]).toFixed(2)}°
            {city.coordinates[1] >= 0 ? "N" : "S"} ·{" "}
            {Math.abs(city.coordinates[0]).toFixed(2)}°
            {city.coordinates[0] >= 0 ? "E" : "W"}
          </dd>
        </div>
      </dl>
      <section className="research-brief">
        <div className="research-heading">
          <span>WHY THIS CITY MATTERS</span>
          <b>Source-backed</b>
        </div>
        <p className="brief-text">{city.summary}</p>
        <div className="source-list">
          <span>SOURCE & PROVENANCE</span>
          <a href={city.source.url} target="_blank" rel="noreferrer">
            <strong>{city.source.title} ↗</strong>
            <small>
              {city.source.publisher} · {city.source.note}
            </small>
          </a>
        </div>
        <p className="evidence-caveat">
          The marker identifies the documented urban or archaeological site.
          Its atlas period indicates prominence for orientation, not
          uninterrupted population or unchanged political status.
        </p>
      </section>
    </div>
  );
}

