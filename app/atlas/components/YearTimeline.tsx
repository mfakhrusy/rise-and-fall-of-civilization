import {
  ATLAS_YEAR_MAX,
  ATLAS_YEAR_MIN,
  ATLAS_YEAR_STEP,
} from "../../map-logic";
import { SNAPSHOTS } from "../config";

type Props = {
  year: number;
  isPlaying: boolean;
  onTogglePlayback: () => void;
  onYearChange: (year: number) => void;
};

export function YearTimeline({
  year,
  isPlaying,
  onTogglePlayback,
  onYearChange,
}: Props) {
  return (
    <div className="timeline">
      <button
        className="play-button"
        onClick={onTogglePlayback}
        aria-label={isPlaying ? "Pause timeline" : "Play timeline"}
      >
        {isPlaying ? "Ⅱ" : "▶"}
      </button>
      <div className="range-wrap">
        <input
          aria-label="Year from 0 to 1000 CE"
          type="range"
          min={ATLAS_YEAR_MIN}
          max={ATLAS_YEAR_MAX}
          step={ATLAS_YEAR_STEP}
          value={year}
          onChange={(event) => onYearChange(Number(event.target.value))}
        />
        <div className="ticks">
          {SNAPSHOTS.map((value) => (
            <span key={value}>{value}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

