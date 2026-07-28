import { colorFor } from "../config";
import { formatAtlasYear } from "../history";
import type {
  CivilizationBrief,
  FeatureMetadata,
  TerritoryPortrait,
} from "../types";

type Props = {
  selected: string;
  snapshot: number;
  year: number;
  portrait: TerritoryPortrait;
  portraitGraticulePath?: string;
  isSelectedActive: boolean;
  metadata: FeatureMetadata;
  selectedFeatureCount: number;
  precision: string | null;
  selectedYears: number[];
  brief: CivilizationBrief | null;
  briefLoading: boolean;
};

export function CivilizationOverview({
  selected,
  snapshot,
  year,
  portrait,
  portraitGraticulePath,
  isSelectedActive,
  metadata,
  selectedFeatureCount,
  precision,
  selectedYears,
  brief,
  briefLoading,
}: Props) {
  return (
    <div
      id="civilization-overview-panel"
      role="tabpanel"
      aria-labelledby="civilization-overview-tab"
    >
      <figure className="territory-portrait">
        {portrait.paths.length > 0 ? (
          <svg
            viewBox={`${portrait.view.x} ${portrait.view.y} ${portrait.view.width} ${portrait.view.height}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`${selected} mapped territory in ${formatAtlasYear(snapshot)}`}
          >
            <rect
              x={portrait.view.x}
              y={portrait.view.y}
              width={portrait.view.width}
              height={portrait.view.height}
              className="portrait-ocean"
            />
            <path d={portraitGraticulePath} className="portrait-graticule" />
            {portrait.paths.map((territoryPath, index) => (
              <path
                key={`${selected}-portrait-${index}`}
                d={territoryPath}
                fill={colorFor(selected)}
                className="portrait-territory"
              />
            ))}
          </svg>
        ) : (
          <div className="portrait-empty">
            <strong>No territory in this snapshot</strong>
            <span>Use the Timeline tab to jump to a mapped century.</span>
          </div>
        )}
        <figcaption>
          <span>Territorial portrait</span>
          <span>
            Approximate reconstruction from{" "}
            <a
              href={`/data/polished/world_${snapshot}.geojson`}
              target="_blank"
              rel="noreferrer"
            >
              Historical Basemaps {formatAtlasYear(snapshot)} geometry
            </a>{" "}
            by André Ourednik and contributors, coastline-refined by Chronicle
            Atlas ·{" "}
            <a
              href="/data/LICENSE-GPL-3.0.txt"
              target="_blank"
              rel="noreferrer"
            >
              GPL-3.0
            </a>
          </span>
        </figcaption>
      </figure>

      <section className="at-year-facts">
        <div className="research-heading">
          <span>AT THIS YEAR</span>
          <b>{formatAtlasYear(year)}</b>
        </div>
        <div className="fact-grid">
          <div>
            <span>Recorded as</span>
            <strong>
              {isSelectedActive
                ? metadata.recordedName ?? selected
                : "Not recorded"}
            </strong>
          </div>
          <div>
            <span>Map status</span>
            <strong>
              {isSelectedActive
                ? `Mapped in ${formatAtlasYear(snapshot)} source`
                : `No polygon in ${formatAtlasYear(snapshot)} source`}
            </strong>
          </div>
          <div>
            <span>Mapped pieces</span>
            <strong>{selectedFeatureCount}</strong>
          </div>
          <div>
            <span>Boundary confidence</span>
            <strong>
              {isSelectedActive
                ? precision ?? "Not specified"
                : "No current value"}
            </strong>
          </div>
          <div className="wide">
            <span>Dataset span</span>
            <strong>
              {selectedYears.length
                ? `${formatAtlasYear(selectedYears[0])}–${formatAtlasYear(selectedYears[selectedYears.length - 1])} · ${selectedYears.length} snapshot${selectedYears.length === 1 ? "" : "s"}`
                : "Current feature only"}
            </strong>
          </div>
        </div>
      </section>

      <section className="research-brief" aria-live="polite">
        <div className="research-heading">
          <span>
            {brief?.status === "dataset-record"
              ? "DATASET RECORD"
              : brief?.status === "wikidata-record"
                ? "STRUCTURED REFERENCE"
                : "REFERENCE OVERVIEW"}
          </span>
          {brief && (
            <b>
              {brief.status === "dataset-record"
                ? "Primary map source"
                : "Source-backed"}
            </b>
          )}
        </div>
        {briefLoading && (
          <p className="brief-loading">Checking historical references…</p>
        )}
        {!briefLoading && brief?.brief && (
          <>
            {brief.title && brief.title !== selected && (
              <p className="matched-title">Matched reference: {brief.title}</p>
            )}
            <p className="brief-text">{brief.brief}</p>
            <div className="source-list">
              <span>SOURCES & PROVENANCE</span>
              {brief.sources.map((source) => (
                <a
                  key={source.url}
                  href={source.url}
                  target={source.url.startsWith("/") ? undefined : "_blank"}
                  rel={source.url.startsWith("/") ? undefined : "noreferrer"}
                >
                  <strong>
                    {source.title}
                    {!source.url.startsWith("/") && " ↗"}
                  </strong>
                  <small>
                    {source.publisher} · {source.note}
                  </small>
                </a>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
