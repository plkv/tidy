import { useState } from "react";
import * as Popover from "./ui/popover";
import { Tip } from "./ui/tooltip";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { copy } from "../content";
import { TagIcon, useTagIcons } from "../lib/tag-icons";
import {
  firstEmoji,
  tagEmojiSet,
  tagIconSet,
} from "../../shared/tag-icons.js";

// The icon in front of a tag; clicking it offers the set, a row of emoji and
// a field for any other emoji. Without a way to save it is only shown.
export function TagIconPicker({ tag, label }: { tag: string; label: string }) {
  const { icons, setIcon } = useTagIcons();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const current = icons[tag] ?? null;
  if (!setIcon) return <TagIcon tag={tag} className="nav-tag-icon" />;
  function choose(icon: string | null) {
    setOpen(false);
    setTyped("");
    if (icon !== current) void setIcon!(tag, icon);
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setTyped("");
      }}
    >
      <Tip label={copy.tagIcon(label)}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="tag-icon-button"
            aria-label={copy.tagIcon(label)}
          >
            <TagIcon tag={tag} className="nav-tag-icon" />
          </button>
        </Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content
          className="icon-picker"
          align="start"
          aria-label={copy.tagIcon(label)}
        >
          <div className="icon-grid">
            {tagIconSet.map((name) => (
              <button
                key={name}
                type="button"
                className="icon-choice"
                aria-label={name}
                title={name}
                aria-pressed={(current ?? "tag") === name}
                onClick={() => choose(name === "tag" ? null : name)}
              >
                <TagIcon icon={name} />
              </button>
            ))}
          </div>
          <div className="icon-grid icon-grid-emoji">
            {tagEmojiSet.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="icon-choice"
                aria-label={emoji}
                aria-pressed={current === emoji}
                onClick={() => choose(emoji)}
              >
                <TagIcon icon={emoji} />
              </button>
            ))}
          </div>
          <div className="icon-picker-footer">
            <Input
              className="icon-emoji-input"
              value={typed}
              placeholder={copy.anyEmoji}
              aria-label={copy.anyEmoji}
              onChange={(event) => {
                const emoji = firstEmoji(event.target.value);
                if (emoji) choose(emoji);
                else setTyped(event.target.value);
              }}
            />
            <Button
              variant="outline"
              disabled={!current}
              onClick={() => choose(null)}
            >
              {copy.resetIcon}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
