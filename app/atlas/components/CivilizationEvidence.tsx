import { inferenceFor } from "../history";
import type { FeatureMetadata } from "../types";

type Props = {
  selected: string;
  metadata: FeatureMetadata;
  selectedFeatureCount: number;
  precision: string | null;
};

export function CivilizationEvidence({
  selected,
  metadata,
  selectedFeatureCount,
  precision,
}: Props) {
  return (
    <section
      id="civilization-evidence-panel"
      role="tabpanel"
      aria-labelledby="civilization-evidence-tab"
      className="boundary-evidence"
    >
      <div className="research-heading">
        <span>WHY THIS REGION IS MAPPED</span>
        <b>Interpretive</b>
      </div>
      <p className="brief-text">{inferenceFor(selected, precision)}</p>
      <div className="evidence-grid">
        <div>
          <span>Recorded label</span>
          <strong>{metadata.recordedName ?? selected}</strong>
        </div>
        <div>
          <span>Subject / authority</span>
          <strong>{metadata.subject ?? "Not specified"}</strong>
        </div>
        <div>
          <span>Part of</span>
          <strong>{metadata.partOf ?? "Not specified"}</strong>
        </div>
        <div>
          <span>Coastline fit</span>
          <strong>{metadata.coastlineFit}</strong>
        </div>
        <div>
          <span>Mapped pieces</span>
          <strong>{selectedFeatureCount}</strong>
        </div>
        <div>
          <span>Boundary confidence</span>
          <strong>{precision ?? "Not specified"}</strong>
        </div>
      </div>
      <p className="evidence-caveat">
        This explanation is inferred from the entity type and the source’s
        precision field. Unless a feature-specific link appears below, the
        dataset does not document a polygon-by-polygon argument.
      </p>
      {metadata.featureSources.length > 0 && (
        <div className="source-list compact">
          <span>FEATURE-SPECIFIC LINKS</span>
          {metadata.featureSources.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              <strong>Original feature reference ↗</strong>
              <small>{url}</small>
            </a>
          ))}
        </div>
      )}
      <div className="source-list compact">
        <span>MAP METHODOLOGY</span>
        <a href="/data/README.md" target="_blank" rel="noreferrer">
          <strong>Local dataset methodology and provenance ↗</strong>
          <small>
            Processing decisions, licenses, snapshot convention, and upstream
            attribution.
          </small>
        </a>
      </div>
    </section>
  );
}

