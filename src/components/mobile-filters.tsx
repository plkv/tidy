import { useEffect, useState } from "react";
import type { SidebarProps } from "./sidebar";
import * as Dialog from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NavItem } from "./ui/nav-item";
import { TagIconPicker } from "./tag-icon-picker";
import { ColorSwatch } from "./bookmarks/visual-metadata";
import { shadeSwatch } from "../../shared/color.js";
import { FilterSection } from "./ui/filter-section";
import { copy } from "../content";
import { categoryLabel, industryLabel } from "../../shared/classification.js";
import { pageLabel } from "../../shared/pages.js";

type Props = SidebarProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReset: () => void;
  resultCount: number;
};

export function MobileFilters(props: Props) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!props.open) setQuery("");
  }, [props.open]);
  // A resize back to desktop must release the dialog's focus trap and scroll lock.
  useEffect(() => {
    const media = window.matchMedia(
      `(max-width: ${getComputedStyle(document.documentElement).getPropertyValue("--mobile-filter-breakpoint").trim()})`,
    );
    const close = () => {
      if (!media.matches) props.onOpenChange(false);
    };
    media.addEventListener("change", close);
    return () => media.removeEventListener("change", close);
  }, [props.onOpenChange]);
  const groups = [
    {
      id: "categories",
      title: copy.siteTypes,
      values: props.types,
      selected: props.siteType,
      choose: props.onType,
      label: categoryLabel,
    },
    {
      id: "industries",
      title: copy.topics,
      values: props.topics,
      selected: props.topic,
      choose: props.onTopic,
      label: industryLabel,
      icons: true,
    },
    {
      id: "colors",
      title: copy.colorFilters,
      values: props.colors,
      selected: props.color,
      choose: props.onColor,
      label: (s: string) => copy.colorName(s),
      swatches: true,
    },
    {
      id: "fonts",
      title: copy.fonts,
      values: props.fonts,
      selected: props.font,
      choose: props.onFont,
      label: (s: string) => s,
    },
    {
      id: "tags",
      title: copy.tags,
      values: props.labels,
      selected: props.topic,
      choose: props.onTopic,
      label: (s: string) => s,
      icons: true,
    },
  ].map((group) => ({
    ...group,
    values: group.values.filter(([value]) =>
      group
        .label(value)
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    ),
  }));
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="mobile-filters-overlay" />
        <Dialog.Content className="mobile-filters" aria-describedby={undefined}>
          <header className="mobile-filters-header">
            <Dialog.Title>{copy.filters}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost">{copy.close}</Button>
            </Dialog.Close>
          </header>
          <div className="mobile-filters-search">
            <Input
              type="search"
              aria-label={copy.searchFilters}
              placeholder={copy.searchFilters}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="mobile-filters-body">
            {!query.trim() && (
              <nav className="mobile-library-nav" aria-label={copy.brand}>
                {(
                  [
                    ["all", copy.all],
                    ["review", copy.review],
                    ["dead", copy.unavailable],
                  ] as const
                ).map(([value, label]) => (
                  <NavItem
                    key={value}
                    label={label}
                    count={props.loaded ? props.counts[value] : null}
                    selected={
                      !props.settingsOpen &&
                      props.filter === value &&
                      (value !== "all" ||
                        (!props.siteType &&
                          !props.pageType &&
                          !props.topic &&
                          !props.font &&
                          !props.color))
                    }
                    onClick={() => props.onFilter(value)}
                  />
                ))}
                <NavItem
                  label={copy.settings}
                  count={null}
                  selected={props.settingsOpen}
                  onClick={() => {
                    props.onSettings();
                    props.onOpenChange(false);
                  }}
                />
              </nav>
            )}
            {groups.map(
              (group) =>
                group.values.length > 0 && (
                  <FilterSection
                    key={`${group.id}-${!!query.trim()}`}
                    id={`mobile-${group.id}`}
                    title={group.title}
                    count={group.values.length}
                    forceOpen={!!query.trim()}
                    defaultOpen={
                      !["tags", "fonts", "colors"].includes(group.id)
                    }
                  >
                    <nav className="filter-nav" aria-label={group.title}>
                      {group.values.map(([value, count]) => (
                        <NavItem
                          key={value}
                          label={group.label(value)}
                          leading={
                            "icons" in group && group.icons ? (
                              <TagIconPicker
                                tag={value}
                                label={group.label(value)}
                              />
                            ) : "swatches" in group && group.swatches ? (
                              <ColorSwatch
                                hex={shadeSwatch[value]}
                              />
                            ) : undefined
                          }
                          count={count}
                          selected={group.selected === value}
                          onClick={() => group.choose(value)}
                        />
                      ))}
                    </nav>
                  </FilterSection>
                ),
            )}
            {groups.every((group) => !group.values.length) && (
              <div className="mobile-filters-empty">{copy.emptyCount}</div>
            )}
          </div>
          <footer className="mobile-filters-footer">
            <Button
              variant="ghost"
              onClick={() => {
                props.onReset();
                setQuery("");
              }}
            >
              {copy.clearFilters}
            </Button>
            <Dialog.Close asChild>
              <Button>{copy.showSites(props.resultCount)}</Button>
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
