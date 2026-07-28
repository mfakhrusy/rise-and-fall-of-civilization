type Props = {
  isClosing: boolean;
  onClose: () => void;
};

export function AboutDrawer({ isClosing, onClose }: Props) {
  return (
    <div
      className={`info-backdrop ${isClosing ? "is-closing" : ""}`}
      onMouseDown={onClose}
    >
      <aside
        className="info-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="info-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          className="drawer-close"
          onClick={onClose}
          aria-label="Close information"
        >
          ×
        </button>
        <h2 id="info-title">About this atlas</h2>
        <div className="info-section">
          <div>
            <h3>How to read the map</h3>
            <p>
              Choose any year from 0–1000 CE. Status updates immediately, while
              the colored geometry uses the latest available century snapshot
              at or before that year. Scroll or use +/− to zoom, drag to pan,
              then click a region or city to inspect it. Terrain, civilization
              labels, and important cities are independent layers and can be
              switched off from the map toolbar.
            </p>
          </div>
        </div>
        <div className="info-section">
          <div>
            <h3>A note on certainty</h3>
            <p>
              Ancient borders overlap, shift, and are often debated. These
              shapes are historical orientation, not surveyed frontiers.
              Boundary confidence shown in the inspector comes from the source
              data.
            </p>
          </div>
        </div>
        <div className="info-section">
          <div>
            <h3>Source and license</h3>
            <p>
              <a
                href="https://github.com/aourednik/historical-basemaps"
                target="_blank"
                rel="noreferrer"
              >
                Historical Basemaps by André Ourednik ↗
              </a>
              , licensed GPL-3.0, supplies the historical regions. The physical
              landscape is a performance-optimized edition of{" "}
              <a
                href="https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-2/"
                target="_blank"
                rel="noreferrer"
              >
                Natural Earth II ↗
              </a>
              , whose raster and vector data are public domain. It is a
              geographic orientation layer, not evidence for a historical
              border.
            </p>
          </div>
        </div>
        <div className="info-section">
          <div>
            <h3>Research standard</h3>
            <p>
              The app keeps three evidence tracks separate: directly cited
              Wikipedia overview prose, structured Wikidata event-date
              statements, and locally archived Historical Basemaps geometry.
              Event dates retain the source’s precision, approximation or
              dispute markers, alternative conventions, and statement-level
              references; first and last map appearances are never relabeled as
              formation or collapse. Source language is shown when the record
              supplies it, English-only or unlabeled evidence is flagged as
              narrow, and additional-language encyclopedia pages are offered
              only as research entry points—not as automatic proof of a balanced
              historiography. Interpretive boundary explanations remain clearly
              marked as inference.
            </p>
          </div>
        </div>
        <div className="info-section">
          <div>
            <h3>Why shapes remain uncertain</h3>
            <p>
              The map source explicitly warns that ancient cultural areas can
              overlap and that modern polygon geometry is an imperfect
              representation of premodern authority. Its BORDERPRECISION field
              distinguishes approximate, moderately precise, and legally
              determined boundaries; this app preserves that distinction and
              links the exact snapshot used.
            </p>
          </div>
        </div>
        <div className="info-section">
          <div>
            <h3>City selection</h3>
            <p>
              The city layer is a curated orientation aid, not a claim to show
              every important settlement. Markers cover influential capitals,
              ports, religious centers, trading hubs, and large urban or
              ceremonial sites. Each record links its supporting institutional
              or reference source; display dates describe the period when the
              place is useful as a major marker, not uninterrupted occupation.
            </p>
          </div>
        </div>
        <p className="drawer-footnote">
          The 0 CE view uses the source’s 1 BCE snapshot because the historical
          calendar has no year zero.
        </p>
      </aside>
    </div>
  );
}

