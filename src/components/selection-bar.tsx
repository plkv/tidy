import { Button } from "./ui/button";
import { Icon } from "./ui/icon";
import { copy } from "../content";

// What can be done with the chosen sites; Escape or Clear lets them go.
export function SelectionBar({
  count,
  onDelete,
  onClear,
  allChosen,
  onChooseAll,
}: {
  count: number;
  onDelete: () => void;
  onClear: () => void;
  // Chooses every shown site, or lets them all go once all are chosen.
  allChosen: boolean;
  onChooseAll: () => void;
}) {
  return (
    <div
      className="selection-bar"
      role="toolbar"
      aria-label={copy.selected(count)}
    >
      <Button
        variant="ghost"
        size="icon"
        onClick={onClear}
        tip={copy.clearSelection}
      >
        <Icon name="close" />
      </Button>
      {/* On a phone only the number shows, so the actions fit. */}
      <span className="selection-count">
        {count} <span className="selection-word">{copy.selectedWord}</span>
      </span>
      <Button variant="ghost" onClick={onChooseAll}>
        {allChosen ? copy.deselectAll : copy.selectAll}
      </Button>
      <Button variant="danger" onClick={onDelete}>
        {copy.deleteSite}
      </Button>
    </div>
  );
}
