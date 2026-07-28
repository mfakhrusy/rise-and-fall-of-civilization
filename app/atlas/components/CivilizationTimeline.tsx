import {
  ATLAS_YEAR_MAX,
  ATLAS_YEAR_MIN,
  snapshotForYear,
} from "../../map-logic";
import { formatAtlasYear, formatHistoricalDate } from "../history";
import type { CivilizationBrief } from "../types";

type Props = {
  selected: string;
  snapshot: number;
  selectedYears: number[];
  brief: CivilizationBrief | null;
  briefLoading: boolean;
  onNavigateToYear: (year: number) => void;
};

export function CivilizationTimeline({
  selected,
  snapshot,
  selectedYears,
  brief,
  briefLoading,
  onNavigateToYear,
}: Props) {
  const chronologyEvents = brief?.chronology?.events ?? [];
  const chronologyReferenceSources = chronologyEvents.flatMap((event) =>
    event.sources.filter(
      (source) => !source.title.startsWith("Wikidata statement —"),
    ),
  );
  const chronologyLanguages = [
    ...new Set(
      chronologyReferenceSources
        .map((source) => source.language)
        .filter((language): language is string => Boolean(language)),
    ),
  ];
  const chronologyHasUnknownLanguages = chronologyReferenceSources.some(
    (source) => !source.language,
  );

  return (
    <section
      id="civilization-timeline-panel"
      role="tabpanel"
      aria-labelledby="civilization-timeline-tab"
      className="historical-chronology"
    >
      <div className="research-heading">
        <span>HISTORICAL CHRONOLOGY</span>
        <b>
          {briefLoading
            ? "Checking sources"
            : `${chronologyEvents.length} dated claim${chronologyEvents.length === 1 ? "" : "s"}`}
        </b>
      </div>
      <p className="historical-intro">
        Dated claims below report attestation, conventional formation, major
        transitions, or conventional endings. They are not a single objective
        measure of when a society “rose” or “fell,” and competing dates remain
        visible.
      </p>

      {briefLoading && (
        <p className="brief-loading">
          Checking structured dates and statement-level references…
        </p>
      )}

      {!briefLoading && chronologyEvents.length > 0 && (
        <ol className="historical-events">
          {chronologyEvents.map((event) => {
            const canOpenOnMap =
              event.date.year >= ATLAS_YEAR_MIN &&
              event.date.year <= ATLAS_YEAR_MAX;
            const sourceCount = event.sources.length;
            return (
              <li
                key={event.id}
                className={`historical-event ${event.kind}`}
              >
                <article className="historical-event-card">
                  <div className="event-topline">
                    <time>{formatHistoricalDate(event)}</time>
                    <span>{event.kind}</span>
                  </div>
                  <h3>{event.title}</h3>
                  <div className="event-badges" aria-label="Date evidence">
                    <span>
                      {event.evidence === "referenced"
                        ? "Referenced statement"
                        : "Structured claim"}
                    </span>
                    <span>{event.date.precision} precision</span>
                    {event.date.disputed && (
                      <span className="caution">Disputed</span>
                    )}
                  </div>
                  <p>{event.summary}</p>
                  {canOpenOnMap ? (
                    <button
                      type="button"
                      className="event-map-action"
                      onClick={() => onNavigateToYear(event.date.year)}
                    >
                      View at {formatHistoricalDate(event)} · map uses{" "}
                      {formatAtlasYear(snapshotForYear(event.date.year))}{" "}
                      geometry
                    </button>
                  ) : (
                    <p className="event-outside-range">
                      Outside the current {ATLAS_YEAR_MIN}–{ATLAS_YEAR_MAX} CE
                      map range.
                    </p>
                  )}
                  <details className="event-sources">
                    <summary>
                      {sourceCount} source{sourceCount === 1 ? "" : "s"} &
                      provenance
                    </summary>
                    <div>
                      {event.sources.map((source) => (
                        <a
                          key={source.url}
                          href={source.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <strong>{source.title} ↗</strong>
                          <small>
                            {source.publisher}
                            {source.language ? ` · ${source.language}` : ""}
                            {" · "}
                            {source.note}
                          </small>
                        </a>
                      ))}
                    </div>
                  </details>
                </article>
              </li>
            );
          })}
        </ol>
      )}

      {!briefLoading && chronologyEvents.length === 0 && (
        <div className="chronology-empty">
          <strong>No structured historical date located</strong>
          <p>
            The matched sources do not currently expose a reliable start,
            attestation, transition, or end statement. Chronicle Atlas will not
            infer one from the first or last century polygon.
          </p>
        </div>
      )}

      {!briefLoading && chronologyEvents.length > 0 && (
        <aside className="source-coverage">
          <strong>Source-language coverage</strong>
          {chronologyReferenceSources.length === 0 ? (
            <p>
              No external reference is attached to these event claims; only
              their permanent structured-data revisions are available. Treat
              the chronology as a research lead, not a settled account.
            </p>
          ) : chronologyLanguages.length === 0 ? (
            <p>
              The event references do not declare their language. The interface
              does not assume that unlabeled material is English or
              representative.
            </p>
          ) : (
            <p>
              Languages named in the event references:{" "}
              {chronologyLanguages.join(", ")}.
              {chronologyHasUnknownLanguages
                ? " Some references do not declare a language."
                : ""}
              {chronologyLanguages.length === 1 &&
              chronologyLanguages[0].toLowerCase() === "english"
                ? " This evidence set is linguistically narrow; English-language availability is not treated as scholarly consensus."
                : " This provenance list is not a claim that the available scholarship is geographically or historiographically balanced."}
            </p>
          )}
        </aside>
      )}

      {(brief?.perspectives?.length ?? 0) > 0 && (
        <section
          className="perspective-section"
          aria-labelledby="perspective-heading"
        >
          <div className="research-heading">
            <span id="perspective-heading">
              ADDITIONAL LANGUAGE PERSPECTIVES
            </span>
            <b>Entry points</b>
          </div>
          <p>
            These encyclopedia pages can lead to other bibliographies and
            historiographical traditions. They are not substitutes for
            event-level scholarship and are not automatically treated as more
            authoritative.
          </p>
          <div className="perspective-list">
            {brief?.perspectives?.map((perspective) => (
              <a
                key={perspective.url}
                href={perspective.url}
                target="_blank"
                rel="noreferrer"
              >
                <strong>
                  {perspective.language}: {perspective.title} ↗
                </strong>
                <small>{perspective.note}</small>
              </a>
            ))}
          </div>
        </section>
      )}

      <details className="mapped-record">
        <summary>
          <span>Cartographic snapshots</span>
          <b>
            {selectedYears.length} record{selectedYears.length === 1 ? "" : "s"}
          </b>
        </summary>
        <div className="mapped-chronology">
          <p className="timeline-explainer">
            These are the century snapshots in which the atlas source records{" "}
            {selected}. They are map observations—not inferred founding, peak,
            or collapse dates.
          </p>
          {selectedYears.length > 0 ? (
            <ol>
              {selectedYears.map((mappedYear, index) => {
                const isCurrent = mappedYear === snapshot;
                const recordLabel =
                  selectedYears.length === 1
                    ? "Only mapped snapshot"
                    : index === 0
                      ? "First mapped snapshot"
                      : index === selectedYears.length - 1
                        ? "Latest mapped snapshot"
                        : "Mapped snapshot";
                return (
                  <li
                    key={mappedYear}
                    className={isCurrent ? "current" : ""}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigateToYear(mappedYear)}
                      aria-label={`Show ${selected} in ${formatAtlasYear(mappedYear)}`}
                    >
                      <span className="chronology-year">
                        {formatAtlasYear(mappedYear)}
                      </span>
                      <span className="chronology-label">
                        {isCurrent ? "Current map snapshot" : recordLabel}
                      </span>
                    </button>
                    <a
                      href={`/data/world_${mappedYear}.geojson`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open archived source geometry for ${formatAtlasYear(mappedYear)}`}
                    >
                      Source ↗
                    </a>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="timeline-empty">
              No cross-century index record is available for this feature.
            </p>
          )}
          <p className="evidence-caveat">
            Timeline dates report appearances in locally archived Historical
            Basemaps files. Absence from a snapshot does not by itself prove
            political or cultural extinction.
          </p>
        </div>
      </details>
    </section>
  );
}
