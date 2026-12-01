import { createContext, useContext } from "react";
import spriteUrl from "../assets/icons.svg?url&no-inline";
import { baseTagIcon, isEmojiIcon } from "../../shared/tag-icons.js";
import { cn } from "./utils";

// Icons of tags and industries, read once by the library and shared with
// every place that shows a tag.
export type TagIcons = {
  icons: Record<string, string>;
  setIcon?: (tag: string, icon: string | null) => Promise<void>;
};
export const TagIconsContext = createContext<TagIcons>({ icons: {} });
export const useTagIcons = () => useContext(TagIconsContext);

// A tag's icon: its own emoji or set icon, or the base tag icon.
export function TagIcon({
  tag,
  icon,
  className,
}: {
  tag?: string;
  icon?: string | null;
  className?: string;
}) {
  const { icons } = useTagIcons();
  const value = icon !== undefined ? icon : tag ? icons[tag] : undefined;
  if (value && isEmojiIcon(value))
    return (
      <span className={cn("tag-icon tag-icon-emoji", className)} aria-hidden="true">
        {value}
      </span>
    );
  return (
    <svg
      className={cn("icon tag-icon", className)}
      aria-hidden="true"
      focusable="false"
    >
      <use href={`${spriteUrl}#tag-${value || baseTagIcon}`} />
    </svg>
  );
}
