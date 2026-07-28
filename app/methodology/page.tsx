import type { Metadata } from "next";
import Link from "next/link";
import { ATLAS_YEAR_MAX } from "../map-logic";

export const metadata: Metadata = {
  title: "Map methodology and provenance — Chronicle Atlas",
  description:
    "How Chronicle Atlas prepares, dates, displays, and attributes its historical map data.",
};

const snapshots = Array.from(
  { length: ATLAS_YEAR_MAX / 100 + 1 },
  (_, index) => (index === 0 ? "1 BCE" : `${index * 100} CE`),
);

export default function MethodologyPage() {
  return (
    <main className="methodology-page">
      <nav className="methodology-nav" aria-label="Documentation navigation">
        <Link href="/">Chronicle Atlas</Link>
        <span>Methodology and provenance</span>
      </nav>

      <article className="methodology-article">
        <header className="methodology-header">
          <p>ATLAS DOCUMENTATION</p>
          <h1>Map methodology and data provenance</h1>
          <div className="methodology-notice">
            <strong>Read these boundaries as historical orientation.</strong>
            <span>
              They are not surveyed frontiers. Ancient authority, cultural
              distribution, migration, and influence can overlap, remain
              uncertain, or be represented differently by other historians.
            </span>
          </div>
        </header>

        <section>
          <h2>Historical boundary source</h2>
          <p>
            The historical polygons come from{" "}
            <a
              href="https://github.com/aourednik/historical-basemaps"
              target="_blank"
              rel="noreferrer"
            >
              Historical Basemaps by André Ourednik and contributors
            </a>
            . Chronicle Atlas stores local copies so the map does not depend on
            a third-party server remaining available. The dataset is distributed
            under the{" "}
            <a href="/data/LICENSE-GPL-3.0.txt">GNU GPL version 3 license</a>.
          </p>
          <p>
            A source polygon may represent a polity, people, culture,
            archaeological distribution, tributary reach, or another historical
            interpretation. The app preserves the source identities and
            overlaps instead of automatically forcing every area into one
            exclusive territory.
          </p>
        </section>

        <section>
          <h2>Coastline refinement</h2>
          <p>
            Chronicle Atlas intersects coast-facing edges with locally archived
            Natural Earth 1:10m land, minor-island, and lake geometry. This
            improves alignment between the colored historical layer and the
            physical map at high zoom. Inland boundaries are retained from the
            historical source.
          </p>
          <p>
            A 0.005 degree simplification keeps browser payloads manageable.
            When a geometry cannot be intersected safely, the original polygon
            is kept rather than silently removed. Coastline refinement improves
            visual fit; it does not increase historical certainty.
          </p>
        </section>

        <section>
          <h2>Timeline convention</h2>
          <p>
            The interface accepts decade-level dates from 0 through 1500 CE,
            while the boundary source provides century snapshots. The map uses
            the latest available snapshot at or before the selected year.
            Moving the slider to 410 CE therefore displays the 400 CE geometry.
          </p>
          <p>
            There is no historical year zero. The atlas uses its 0 CE interface
            position for the source&apos;s 1 BCE snapshot.
          </p>
          <div className="methodology-snapshots" aria-label="Available map snapshots">
            {snapshots.map((snapshot) => (
              <span key={snapshot}>{snapshot}</span>
            ))}
          </div>
        </section>

        <section>
          <h2>Terrain layer</h2>
          <p>
            The physical landscape is derived from{" "}
            <a
              href="https://www.naturalearthdata.com/downloads/10m-raster-data/10m-natural-earth-2/"
              target="_blank"
              rel="noreferrer"
            >
              Natural Earth II with Shaded Relief and Water
            </a>
            . Natural Earth raster and vector data are public domain. The atlas
            serves a local five-level tile pyramid, from 1,350 by 675 pixels to
            21,600 by 10,800 pixels, and loads only tiles near the visible
            viewport.
          </p>
          <p>
            Terrain is a geographic orientation layer. It is not evidence for a
            historical border.
          </p>
        </section>

        <section>
          <h2>What the evidence panel can establish</h2>
          <p>
            The inspector separates three evidence tracks: overview prose with
            its cited sources, structured dated statements, and the exact local
            map snapshot. A first or last appearance in a cartographic snapshot
            is reported only as a map observation, never automatically as a
            civilization&apos;s founding or collapse.
          </p>
          <p>
            Interpretive explanations in the Evidence tab describe common
            historical reconstruction techniques. Unless a feature-specific
            reference is shown, they do not constitute a polygon-by-polygon
            historical argument.
          </p>
        </section>

        <footer className="methodology-footer">
          <Link href="/">Return to the atlas</Link>
          <span>Chronicle Atlas · 0–1500 CE</span>
        </footer>
      </article>
    </main>
  );
}
