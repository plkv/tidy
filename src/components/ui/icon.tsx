// no-inline: an SVG sprite works with <use> only as its own file, not a data: URL.
import spriteUrl from "../../assets/icons.svg?url&no-inline";
import { cn } from "../../lib/utils";
export type IconName =
  | "search"
  | "bookmark"
  | "archive"
  | "broken-link"
  | "sun"
  | "moon"
  | "monitor"
  | "tag"
  | "chevron-down"
  | "more"
  | "plus"
  | "close"
  | "check"
  | "refresh"
  | "settings"
  | "undo"
  | "edit"
  | "trash"
  | "restore"
  | "sidebar"
  | "import"
  | "export"
  | "spinner"
  | "grid"
  | "list"
  | "open-site";
export function Icon({
  name,
  size = "default",
  className,
}: {
  name: IconName;
  size?: "default" | "small" | "large";
  className?: string;
}) {
  return (
    <svg
      className={cn(
        "icon",
        size === "large" && "icon-large",
        size === "small" && "icon-small",
        name === "chevron-down" && "icon-disclosure",
        className,
      )}
      aria-hidden="true"
      focusable="false"
    >
      <use href={`${spriteUrl}#${name}`} />
    </svg>
  );
}
