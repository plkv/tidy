import { copy } from "../content";
import { Icon } from "./ui/icon";
import { Tip } from "./ui/tooltip";
import type { ViewMode } from "../hooks/use-view-mode";

// Cards or rows: two icon segments named by their hint; where the switch
// takes a whole row (tablets and phones) the names show beside the icons.
export function ViewSwitch({
  mode,
  onMode,
}: {
  mode: ViewMode;
  onMode: (mode: ViewMode) => void;
}) {
  return (
    <div className="segments" role="radiogroup" aria-label={copy.viewMode}>
      {(
        [
          ["grid", copy.gridView],
          ["list", copy.listView],
        ] as const
      ).map(([value, label]) => (
        <Tip key={value} label={label}>
          <button
            type="button"
            role="radio"
            aria-checked={mode === value}
            aria-label={label}
            className="segment segment-icon"
            onClick={() => onMode(value)}
          >
            <Icon name={value} />
            <span className="segment-label">{label}</span>
          </button>
        </Tip>
      ))}
    </div>
  );
}
