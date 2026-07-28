import { formatAtlasYear } from "../history";
import type {
  CivilizationBrief,
  DetailTab,
  FeatureMetadata,
  TerritoryPortrait,
} from "../types";
import { CivilizationEvidence } from "./CivilizationEvidence";
import { CivilizationOverview } from "./CivilizationOverview";
import { CivilizationTimeline } from "./CivilizationTimeline";

type Props = {
  selected: string;
  snapshot: number;
  year: number;
  isSelectedActive: boolean;
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
  portrait: TerritoryPortrait;
  portraitGraticulePath?: string;
  metadata: FeatureMetadata;
  selectedFeatureCount: number;
  precision: string | null;
  selectedYears: number[];
  brief: CivilizationBrief | null;
  briefLoading: boolean;
  onNavigateToYear: (year: number) => void;
};

export function CivilizationDetails({
  selected,
  snapshot,
  year,
  isSelectedActive,
  detailTab,
  onDetailTabChange,
  portrait,
  portraitGraticulePath,
  metadata,
  selectedFeatureCount,
  precision,
  selectedYears,
  brief,
  briefLoading,
  onNavigateToYear,
}: Props) {
  return (
    <div className="selection-card">
      <p className="tiny-label">SELECTED CIVILIZATION</p>
      <h2>{selected}</h2>
      <div className={`status ${isSelectedActive ? "present" : "absent"}`}>
        <i />{" "}
        {isSelectedActive
          ? `Present in ${formatAtlasYear(snapshot)} snapshot`
          : `Not recorded in ${formatAtlasYear(snapshot)} snapshot`}
      </div>

      <div
        className="detail-tabs"
        role="tablist"
        aria-label={`${selected} details`}
      >
        {(["overview", "timeline", "evidence"] as DetailTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={detailTab === tab}
            aria-controls={`civilization-${tab}-panel`}
            id={`civilization-${tab}-tab`}
            onClick={() => onDetailTabChange(tab)}
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              ) {
                return;
              }
              event.preventDefault();
              const tabs = Array.from(
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                ) ?? [],
              );
              const currentIndex = tabs.indexOf(event.currentTarget);
              const nextIndex =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : (currentIndex +
                        (event.key === "ArrowRight" ? 1 : -1) +
                        tabs.length) %
                      tabs.length;
              tabs[nextIndex]?.focus();
              tabs[nextIndex]?.click();
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      {detailTab === "overview" && (
        <CivilizationOverview
          selected={selected}
          snapshot={snapshot}
          year={year}
          portrait={portrait}
          portraitGraticulePath={portraitGraticulePath}
          isSelectedActive={isSelectedActive}
          metadata={metadata}
          selectedFeatureCount={selectedFeatureCount}
          precision={precision}
          selectedYears={selectedYears}
          brief={brief}
          briefLoading={briefLoading}
        />
      )}

      {detailTab === "timeline" && (
        <CivilizationTimeline
          selected={selected}
          snapshot={snapshot}
          selectedYears={selectedYears}
          brief={brief}
          briefLoading={briefLoading}
          onNavigateToYear={onNavigateToYear}
        />
      )}

      {detailTab === "evidence" && (
        <CivilizationEvidence
          selected={selected}
          metadata={metadata}
          selectedFeatureCount={selectedFeatureCount}
          precision={precision}
        />
      )}
    </div>
  );
}

