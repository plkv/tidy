import { copy } from "../content";
import { gridSizeConfig as config } from "../config";
export function GridSizeControl({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="view-options">
      <label className="grid-size-control">
        <span>{copy.cardSize}</span>
        <span className="range-control" data-step={value}>
          <span className="range-fill" aria-hidden="true" />
          <input
            type="range"
            aria-label={copy.cardSize}
            min={config.minimum}
            max={config.maximum}
            value={value}
            onChange={(event) => onChange(Number(event.target.value))}
          />
        </span>
      </label>
    </div>
  );
}
