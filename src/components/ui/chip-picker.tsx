import { componentDefaults } from "../../config";
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Command } from "cmdk";
import { Tag } from "./tag";
import { Icon } from "./icon";
import { copy } from "../../content";
import { TagIcon } from "../../lib/tag-icons";
type Option = { value: string; label: string };
export function ChipPicker({
  label,
  value,
  options,
  onChange,
  maximum = 12,
  allowCreate = false,
  icons = false,
  normalize = (text: string) => text.trim(),
}: {
  label: string;
  value: string[];
  options: Option[];
  onChange: (value: string[]) => void;
  maximum?: number;
  allowCreate?: boolean;
  // Tags and industries show their icon in the list and on the chips.
  icons?: boolean;
  normalize?: (text: string) => string;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  function toggle(next: string) {
    if (maximum === 1) {
      onChange([next]);
      setOpen(false);
    } else if (value.includes(next)) onChange(value.filter((v) => v !== next));
    else if (value.length < maximum) onChange([...value, next]);
    setQuery("");
  }
  const candidates = [...options];
  for (const selected of value)
    if (!candidates.some((o) => o.value === selected))
      candidates.push({ value: selected, label: selected });
  const custom = normalize(query);
  return (
    <div className="chip-field">
      <span className="field-label">{label}</span>
      <div className="chip-editor" role="group" aria-label={label}>
        <Popover.Root
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setQuery("");
          }}
        >
          <Popover.Trigger asChild>
            <Tag className="chip-add" aria-label={copy.addChip(label)}>
              <Icon name="plus" />
            </Tag>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="picker-content"
              align="start"
              sideOffset={componentDefaults.menuOffset}
              collisionPadding={componentDefaults.collisionPadding}
            >
              <Command label={label}>
                <div className="picker-search">
                  <Icon name="search" />
                  <Command.Input
                    value={query}
                    onValueChange={setQuery}
                    placeholder={copy.findOption}
                    aria-label={copy.addChip(label)}
                  />
                </div>
                <Command.List className="picker-list">
                  <Command.Empty className="picker-empty">
                    {copy.noOptions}
                  </Command.Empty>
                  {candidates.map((option) => (
                    <Command.Item
                      key={option.value}
                      value={`${option.label} ${option.value}`}
                      className="picker-option"
                      data-checked={value.includes(option.value)}
                      onSelect={() => toggle(option.value)}
                    >
                      <span className="picker-option-label">
                        {icons && <TagIcon tag={option.value} />}
                        <span>{option.label}</span>
                      </span>
                      {value.includes(option.value) && <Icon name="check" />}
                    </Command.Item>
                  ))}
                  {allowCreate &&
                    custom &&
                    // A name already offered, by its value or its label, is
                    // picked from the list instead of created again.
                    !candidates.some((o) =>
                      [o.value, o.label].some(
                        (name) => name.toLowerCase() === custom.toLowerCase(),
                      ),
                    ) && (
                      <Command.Item
                        className="picker-option"
                        value={custom}
                        onSelect={() => toggle(custom)}
                      >
                        <span>{custom}</span>
                        <Icon name="plus" />
                      </Command.Item>
                    )}
                </Command.List>
              </Command>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        {value.map((selected) => (
          <span key={selected} className="tag editable-chip">
            {icons && <TagIcon tag={selected} />}
            <span>
              {candidates.find((o) => o.value === selected)?.label ?? selected}
            </span>
            <button
              type="button"
              className="chip-remove"
              aria-label={copy.removeChip(
                candidates.find((o) => o.value === selected)?.label ?? selected,
              )}
              onClick={() => onChange(value.filter((v) => v !== selected))}
            >
              <Icon name="close" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
