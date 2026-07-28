"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { HistoricalCity } from "../../cities";
import {
  colorFor,
  DETAIL_DEFAULT,
  DETAIL_MAX,
  DETAIL_MIN,
  INSPECTOR_FIXED_SPACE,
} from "../config";
import type {
  CivilizationBrief,
  DetailTab,
  FeatureMetadata,
  NamedCivilization,
  TerritoryPortrait,
} from "../types";
import { CityDetails } from "./CityDetails";
import { CivilizationDetails } from "./CivilizationDetails";

type Props = {
  civilizations: NamedCivilization[];
  sidebarWidth: number;
  onToggleSidebarWidth: () => void;
  activeCity: HistoricalCity | null;
  selected: string | null;
  onFocusCivilization: (name: string) => void;
  year: number;
  snapshot: number;
  isSelectedActive: boolean;
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
  territoryPortrait: TerritoryPortrait;
  portraitGraticulePath?: string;
  featureMetadata: FeatureMetadata;
  selectedFeatureCount: number;
  precision: string | null;
  selectedYears: number[];
  brief: CivilizationBrief | null;
  briefLoading: boolean;
  onNavigateToYear: (year: number) => void;
};

export function CivilizationInspector({
  civilizations,
  sidebarWidth,
  onToggleSidebarWidth,
  activeCity,
  selected,
  onFocusCivilization,
  year,
  snapshot,
  isSelectedActive,
  detailTab,
  onDetailTabChange,
  territoryPortrait,
  portraitGraticulePath,
  featureMetadata,
  selectedFeatureCount,
  precision,
  selectedYears,
  brief,
  briefLoading,
  onNavigateToYear,
}: Props) {
  const [search, setSearch] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [detailHeight, setDetailHeight] = useState(DETAIL_DEFAULT);
  const [isResizingDetail, setIsResizingDetail] = useState(false);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const detailResizeStart = useRef<{ clientY: number; height: number } | null>(
    null,
  );

  const constrainDetailHeight = useCallback((height: number) => {
    const inspectorHeight =
      inspectorRef.current?.getBoundingClientRect().height ??
      DETAIL_MAX + INSPECTOR_FIXED_SPACE;
    const maximum = Math.max(
      DETAIL_MIN,
      Math.min(DETAIL_MAX, inspectorHeight - INSPECTOR_FIXED_SPACE),
    );
    return Math.max(DETAIL_MIN, Math.min(maximum, height));
  }, []);

  useEffect(() => {
    const storedHeight = Number(
      window.localStorage.getItem("chronicle-atlas-detail-height"),
    );
    const storedHeightFrame = window.requestAnimationFrame(() => {
      setDetailHeight(
        constrainDetailHeight(
          Number.isFinite(storedHeight) && storedHeight >= DETAIL_MIN
            ? storedHeight
            : DETAIL_DEFAULT,
        ),
      );
    });
    const keepDetailVisible = () =>
      setDetailHeight((current) => constrainDetailHeight(current));
    window.addEventListener("resize", keepDetailVisible);
    return () => {
      window.cancelAnimationFrame(storedHeightFrame);
      window.removeEventListener("resize", keepDetailVisible);
    };
  }, [constrainDetailHeight]);

  useEffect(() => {
    window.localStorage.setItem(
      "chronicle-atlas-detail-height",
      String(Math.round(detailHeight)),
    );
  }, [detailHeight]);

  useEffect(() => {
    if (isSearchOpen) searchInputRef.current?.focus();
  }, [isSearchOpen]);

  const visibleCivilizations = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return civilizations;
    return civilizations.filter(({ name }) =>
      name.toLowerCase().includes(term),
    );
  }, [civilizations, search]);

  return (
    <aside
      ref={inspectorRef}
      className={`inspector ${isResizingDetail ? "is-resizing-detail" : ""}`}
      style={{ "--detail-height": `${detailHeight}px` } as CSSProperties}
    >
      <div className={`inspector-head ${isSearchOpen ? "is-searching" : ""}`}>
        {isSearchOpen ? (
          <label className="search-box" aria-label="Find a civilization">
            <input
              ref={searchInputRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setSearch("");
                  setIsSearchOpen(false);
                }
              }}
              placeholder="Find a civilization…"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear civilization search"
              >
                ×
              </button>
            )}
          </label>
        ) : (
          <span>
            Mapped civilizations{" "}
            <span className="civilization-count">{civilizations.length}</span>
          </span>
        )}
        <div className="inspector-head-actions">
          <button
            type="button"
            onClick={() => {
              if (isSearchOpen) setSearch("");
              setIsSearchOpen((open) => !open);
            }}
            aria-label={
              isSearchOpen ? "Close civilization search" : "Find a civilization"
            }
            aria-expanded={isSearchOpen}
          >
            {isSearchOpen ? "Close" : "Find"}
          </button>
          {!isSearchOpen && (
            <button
              onClick={onToggleSidebarWidth}
              aria-label={
                sidebarWidth > 440 ? "Reset sidebar width" : "Expand sidebar"
              }
            >
              {sidebarWidth > 440 ? "Reset" : "Widen"}
            </button>
          )}
        </div>
      </div>

      <div className="civilization-list" aria-live="polite">
        {visibleCivilizations.map(({ name, regions }) => (
          <button
            key={name}
            className={!activeCity && selected === name ? "active" : ""}
            aria-pressed={!activeCity && selected === name}
            onClick={() => onFocusCivilization(name)}
          >
            <i style={{ backgroundColor: colorFor(name) }} />
            <span>
              {name}
              <small>
                {regions > 1 ? `${regions} mapped regions` : "Mapped region"}
              </small>
            </span>
            <b>›</b>
          </button>
        ))}
        {visibleCivilizations.length === 0 && (
          <div className="empty-search">
            <strong>No mapped civilization found</strong>
            <span>Try a shorter or alternate spelling.</span>
            <button type="button" onClick={() => setSearch("")}>
              Clear search
            </button>
          </div>
        )}
      </div>

      {(activeCity || selected) && (
        <div
          className="detail-resizer"
          role="separator"
          aria-label="Resize selected details"
          aria-orientation="horizontal"
          aria-valuemin={DETAIL_MIN}
          aria-valuemax={DETAIL_MAX}
          aria-valuenow={Math.round(detailHeight)}
          tabIndex={0}
          title="Drag to resize selected details · double-click to reset"
          onDoubleClick={() =>
            setDetailHeight(constrainDetailHeight(DETAIL_DEFAULT))
          }
          onKeyDown={(event) => {
            const step = event.shiftKey ? 64 : 24;
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setDetailHeight((current) =>
                constrainDetailHeight(current + step),
              );
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setDetailHeight((current) =>
                constrainDetailHeight(current - step),
              );
            } else if (event.key === "Home") {
              event.preventDefault();
              setDetailHeight(constrainDetailHeight(DETAIL_DEFAULT));
            } else if (event.key === "End") {
              event.preventDefault();
              setDetailHeight(constrainDetailHeight(DETAIL_MAX));
            }
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            detailResizeStart.current = {
              clientY: event.clientY,
              height: detailHeight,
            };
            setIsResizingDetail(true);
          }}
          onPointerMove={(event) => {
            const start = detailResizeStart.current;
            if (!start) return;
            setDetailHeight(
              constrainDetailHeight(
                start.height - (event.clientY - start.clientY),
              ),
            );
          }}
          onPointerUp={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
            detailResizeStart.current = null;
            setIsResizingDetail(false);
          }}
          onPointerCancel={() => {
            detailResizeStart.current = null;
            setIsResizingDetail(false);
          }}
        >
          <span />
        </div>
      )}

      {activeCity && <CityDetails city={activeCity} year={year} />}

      {!activeCity && selected && (
        <CivilizationDetails
          selected={selected}
          snapshot={snapshot}
          year={year}
          isSelectedActive={isSelectedActive}
          detailTab={detailTab}
          onDetailTabChange={onDetailTabChange}
          portrait={territoryPortrait}
          portraitGraticulePath={portraitGraticulePath}
          metadata={featureMetadata}
          selectedFeatureCount={selectedFeatureCount}
          precision={precision}
          selectedYears={selectedYears}
          brief={brief}
          briefLoading={briefLoading}
          onNavigateToYear={onNavigateToYear}
        />
      )}
    </aside>
  );
}
