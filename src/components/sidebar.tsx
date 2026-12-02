import { useEffect, useState } from "react";
import { ScrollFade } from "./ui/scroll-fade";
import * as Menu from "./ui/menu";
import { TagRenameDialog, TagDeleteDialog } from "./tag-rename-dialog";
import { FilterSection } from "./ui/filter-section";
import { Button } from "./ui/button";
import { Icon } from "./ui/icon";
import { NavItem } from "./ui/nav-item";
import { TagIconPicker } from "./tag-icon-picker";
import { BrandAvatar, type BrandMood } from "./brand-avatar";
import { SidebarToggle } from "./sidebar-toggle";
import { ColorSwatch } from "./bookmarks/visual-metadata";
import { shadeSwatch } from "../../shared/color.js";
import { SkeletonText, type SkeletonLength } from "./ui/skeleton";
import { copy } from "../content";
import type { Theme, LibraryFilter } from "../types";
import {
  categoryLabel,
  industryLabel,
  siteTypes,
} from "../../shared/classification.js";
import { pageLabel, pageTypes } from "../../shared/pages.js";
import { isBuiltInIndustry } from "../../shared/tags.js";

type Facet = "category" | "page" | "industry" | "font";

// How many rows each list had last time, so the lists stand at their usual
// length while the library loads and the sections below them stay put.
type Rows = {
  categories: number;
  industries: number;
  fonts: number;
  colors: number;
  tags: number;
};
// Each group keeps its own order: by how many sites it holds or by name.
type SectionSort = "count" | "count-asc" | "name" | "name-desc";
const sectionSorts: SectionSort[] = ["count", "count-asc", "name", "name-desc"];
function useSectionSort(id: string, fallback: SectionSort) {
  const key = `bookmark-library.section-sort.${id}`;
  const [sort, setSort] = useState<SectionSort>(() => {
    try {
      const saved = localStorage.getItem(key);
      return sectionSorts.includes(saved as SectionSort)
        ? (saved as SectionSort)
        : fallback;
    } catch {
      return fallback;
    }
  });
  function choose(next: SectionSort) {
    setSort(next);
    try {
      localStorage.setItem(key, next);
    } catch {}
  }
  return [sort, choose] as const;
}
function sorted(
  rows: [string, number][],
  sort: SectionSort,
  label: (value: string) => string = (value) => value,
) {
  const byName = (a: [string, number], b: [string, number]) =>
    label(a[0]).localeCompare(label(b[0]));
  const order = {
    count: (a: [string, number], b: [string, number]) =>
      b[1] - a[1] || byName(a, b),
    "count-asc": (a: [string, number], b: [string, number]) =>
      a[1] - b[1] || byName(a, b),
    name: byName,
    "name-desc": (a: [string, number], b: [string, number]) => byName(b, a),
  }[sort];
  return [...rows].sort(order);
}
function SortMenu({
  sort,
  onSort,
}: {
  sort: SectionSort;
  onSort: (sort: SectionSort) => void;
}) {
  return (
    <Menu.RadioGroup
      value={sort}
      onValueChange={(value) => onSort(value as SectionSort)}
    >
      <Menu.RadioItem value="count">{copy.sectionByCount}</Menu.RadioItem>
      <Menu.RadioItem value="count-asc">
        {copy.sectionByCountAsc}
      </Menu.RadioItem>
      <Menu.RadioItem value="name">{copy.sectionByName}</Menu.RadioItem>
      <Menu.RadioItem value="name-desc">
        {copy.sectionByNameDesc}
      </Menu.RadioItem>
    </Menu.RadioGroup>
  );
}
const rowsKey = "bookmark-library.sidebar-rows";
const fallbackRows: Rows = {
  categories: 8,
  industries: 8,
  fonts: 8,
  colors: 8,
  tags: 0,
};
function rememberedRows(): Rows {
  try {
    return {
      ...fallbackRows,
      ...JSON.parse(localStorage.getItem(rowsKey) ?? "{}"),
    };
  } catch {
    return fallbackRows;
  }
}
const labelLengths: SkeletonLength[] = [10, 6, 8, 12, 6, 10, 8, 14, 6, 8];

// Stand-ins for a list's rows, drawn with the real row.
function SkeletonRows({
  rows,
  icons = false,
}: {
  rows: number;
  icons?: boolean;
}) {
  return (
    <div className="filter-nav" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="navigation-row" key={i}>
          {icons && (
            <span className="tag-icon-button">
              <span className="nav-tag-icon skeleton skeleton-icon" />
            </span>
          )}
          <span className="nav-item">
            <span className="nav-label">
              <SkeletonText length={labelLengths[i % labelLengths.length]} />
            </span>
            <span className="nav-count">
              <SkeletonText length={3} />
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
type FacetEdit = { field: Facet; value: string; mode: "rename" | "delete" };

export type SidebarProps = {
  mood?: BrandMood;
  onCollapse?: () => void;
  filter: LibraryFilter;
  loaded: boolean;
  topic: string;
  siteType: string;
  pageType: string;
  labels: [string, number][];
  onEditTag?: (from: string, to: string | null) => Promise<void>;
  // Renames or takes away a category, page type or industry on every site.
  onMoveFacet?: (
    field: Facet,
    from: string,
    to: string | null,
  ) => Promise<void>;
  counts: Record<LibraryFilter, number>;
  topics: [string, number][];
  fonts: [string, number][];
  font: string;
  color: string;
  // Colour families with their counts, in the order of the spectrum.
  colors: [string, number][];
  onColor: (color: string) => void;
  onFont: (font: string) => void;
  types: [string, number][];
  pages: [string, number][];
  onPage: (page: string) => void;
  onFilter: (filter: LibraryFilter) => void;
  onTopic: (topic: string) => void;
  onType: (type: string) => void;
  onTheme: (theme: Theme) => void;
  onSettings: () => void;
  settingsOpen: boolean;
};
export function Sidebar({
  mood = { state: "idle" },
  onCollapse,
  filter,
  loaded,
  topic,
  siteType,
  pageType,
  labels,
  onEditTag,
  onMoveFacet,
  counts,
  topics,
  fonts,
  font,
  color,
  colors,
  onColor,
  onFont,
  types,
  pages,
  onPage,
  onFilter,
  onTopic,
  onType,
  onTheme,
  onSettings,
  settingsOpen,
}: SidebarProps) {
  const [renaming, setRenaming] = useState("");
  const [deleting, setDeleting] = useState("");
  const [facetEdit, setFacetEdit] = useState<FacetEdit | null>(null);
  // Every row has Rename and Delete; the built-in names (categories, page
  // types and industries the library knows) can only be taken away.
  const facetMenu = (field: Facet, value: string, own: boolean) =>
    onMoveFacet && (
      <>
        {own && (
          <Menu.Item
            icon="edit"
            onSelect={() => setFacetEdit({ field, value, mode: "rename" })}
          >
            {copy.rename}
          </Menu.Item>
        )}
        <Menu.Item
          icon="trash"
          danger
          onSelect={() => setFacetEdit({ field, value, mode: "delete" })}
        >
          {copy.deleteTag}
        </Menu.Item>
      </>
    );
  const [rows] = useState(rememberedRows);
  const [typeSort, setTypeSort] = useSectionSort("categories", "count");
  const [topicSort, setTopicSort] = useSectionSort("industries", "count");
  const [fontSort, setFontSort] = useSectionSort("fonts", "name");
  const [labelSort, setLabelSort] = useSectionSort("tags", "name");
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(
        rowsKey,
        JSON.stringify({
          categories: types.length,
          industries: topics.length,
          fonts: fonts.length,
          colors: colors.length,
          tags: labels.length,
        }),
      );
    } catch {}
  }, [
    loaded,
    types.length,
    topics.length,
    fonts.length,
    colors.length,
    labels.length,
  ]);
  const facetRows: Record<Facet, [string, number][]> = {
    category: types,
    page: pages,
    industry: topics,
    font: fonts,
  };
  const facetLabel = (field: Facet, value: string) =>
    field === "category"
      ? categoryLabel(value)
      : field === "page"
        ? pageLabel(value)
        : field === "industry"
          ? industryLabel(value)
          : value;
  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <a className="brand" href="/" aria-label={copy.brand}>
          <BrandAvatar {...mood} />
          {copy.brand}
        </a>
        {onCollapse && <SidebarToggle open onToggle={onCollapse} />}
      </div>
      <nav className="primary-nav" aria-label={copy.brand}>
        <NavItem
          icon="bookmark"
          label={copy.all}
          count={loaded ? counts.all : null}
          loading={!loaded}
          selected={
            !settingsOpen &&
            filter === "all" &&
            !topic &&
            !siteType &&
            !pageType &&
            !font &&
            !color
          }
          onClick={() => onFilter("all")}
        />
        <NavItem
          icon="tag"
          label={copy.review}
          count={loaded ? counts.review : null}
          loading={!loaded}
          selected={!settingsOpen && filter === "review"}
          onClick={() => onFilter("review")}
        />
        <NavItem
          icon="broken-link"
          label={copy.unavailable}
          count={loaded ? counts.dead : null}
          loading={!loaded}
          selected={!settingsOpen && filter === "dead"}
          onClick={() => onFilter("dead")}
        />
      </nav>
      <ScrollFade>
        <FilterSection
          id="categories"
          title={copy.siteTypes}
          count={loaded ? types.length : null}
          menu={<SortMenu sort={typeSort} onSort={setTypeSort} />}
        >
          {!loaded ? (
            <SkeletonRows rows={rows.categories} />
          ) : (
            <nav className="filter-nav" aria-label={copy.siteTypes}>
              {sorted(types, typeSort, categoryLabel).map(([type, count]) => (
                <NavItem
                  key={type}
                  label={categoryLabel(type)}
                  count={count}
                  selected={siteType === type}
                  onClick={() => onType(type)}
                  menu={facetMenu("category", type, !siteTypes.includes(type))}
                />
              ))}
            </nav>
          )}
        </FilterSection>
        <FilterSection
          id="industries"
          title={copy.topics}
          count={loaded ? topics.length : null}
          menu={<SortMenu sort={topicSort} onSort={setTopicSort} />}
        >
          {!loaded ? (
            <SkeletonRows rows={rows.industries} icons />
          ) : (
            <nav className="filter-nav" aria-label={copy.topics}>
              {sorted(topics, topicSort, industryLabel).map(
                ([label, count]) => (
                  <NavItem
                    key={label}
                    label={industryLabel(label)}
                    leading={
                      <TagIconPicker tag={label} label={industryLabel(label)} />
                    }
                    count={count}
                    selected={topic === label}
                    onClick={() => onTopic(label)}
                    menu={facetMenu(
                      "industry",
                      label,
                      !isBuiltInIndustry(label),
                    )}
                  />
                ),
              )}
            </nav>
          )}
        </FilterSection>
        <FilterSection
          id="colors"
          title={copy.colorFilters}
          count={loaded ? colors.length : null}
          defaultOpen={false}
        >
          {!loaded ? (
            <SkeletonRows rows={rows.colors} />
          ) : (
            <nav className="filter-nav" aria-label={copy.colorFilters}>
              {colors.map(([family, count]) => (
                <NavItem
                  key={family}
                  label={copy.colorName(family)}
                  leading={
                    <ColorSwatch hex={shadeSwatch[family]} />
                  }
                  count={count}
                  selected={color === family}
                  onClick={() => onColor(family)}
                />
              ))}
            </nav>
          )}
        </FilterSection>
        <FilterSection
          id="fonts"
          title={copy.fonts}
          count={loaded ? fonts.length : null}
          defaultOpen={false}
          menu={<SortMenu sort={fontSort} onSort={setFontSort} />}
        >
          {!loaded ? (
            <SkeletonRows rows={rows.fonts} />
          ) : (
            <nav className="filter-nav" aria-label={copy.fonts}>
              {sorted(fonts, fontSort).map(([label, count]) => (
                <NavItem
                  key={label}
                  label={label}
                  count={count}
                  selected={font === label}
                  onClick={() => onFont(label)}
                  menu={facetMenu("font", label, true)}
                />
              ))}
            </nav>
          )}
        </FilterSection>
        {(loaded ? !!labels.length : rows.tags > 0) && (
          <FilterSection
            id="tags"
            title={copy.tags}
            count={loaded ? labels.length : null}
            defaultOpen={false}
            menu={<SortMenu sort={labelSort} onSort={setLabelSort} />}
          >
            {!loaded ? (
              <SkeletonRows rows={rows.tags} icons />
            ) : (
              <nav className="filter-nav" aria-label={copy.tags}>
                {sorted(labels, labelSort).map(([label, count]) => (
                  <NavItem
                    key={label}
                    label={label}
                    leading={<TagIconPicker tag={label} label={label} />}
                    count={count}
                    selected={topic === label}
                    onClick={() => onTopic(label)}
                    menu={
                      onEditTag && (
                        <>
                          <Menu.Item
                            icon="edit"
                            onSelect={() => setRenaming(label)}
                          >
                            {copy.rename}
                          </Menu.Item>
                          <Menu.Item
                            icon="trash"
                            danger
                            onSelect={() => setDeleting(label)}
                          >
                            {copy.deleteTag}
                          </Menu.Item>
                        </>
                      )
                    }
                  />
                ))}
              </nav>
            )}
          </FilterSection>
        )}
      </ScrollFade>
      <div className="sidebar-bottom">
        <Button
          variant="ghost"
          size="icon-sm"
          className="theme-toggle"
          tip={copy.theme}
          onClick={() =>
            onTheme(
              document.documentElement.dataset.theme === "dark"
                ? "light"
                : "dark",
            )
          }
        >
          <Icon name="sun" className="theme-icon-light" />
          <Icon name="moon" className="theme-icon-dark" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="settings-button"
          tip={copy.settings}
          aria-current={settingsOpen ? "page" : undefined}
          onClick={onSettings}
        >
          <Icon name="settings" />
        </Button>
      </div>
      {deleting && onEditTag && (
        <TagDeleteDialog
          tag={deleting}
          count={labels.find(([label]) => label === deleting)?.[1] ?? 0}
          onClose={() => setDeleting("")}
          onDelete={() => onEditTag(deleting, null)}
        />
      )}
      {facetEdit && onMoveFacet && facetEdit.mode === "delete" && (
        <TagDeleteDialog
          tag={facetLabel(facetEdit.field, facetEdit.value)}
          count={
            facetRows[facetEdit.field].find(
              ([value]) => value === facetEdit.value,
            )?.[1] ?? 0
          }
          onClose={() => setFacetEdit(null)}
          onDelete={() => onMoveFacet(facetEdit.field, facetEdit.value, null)}
        />
      )}
      {facetEdit && onMoveFacet && facetEdit.mode === "rename" && (
        <TagRenameDialog
          tag={facetEdit.value}
          title={
            facetEdit.field === "category"
              ? copy.renameCategory
              : facetEdit.field === "page"
                ? copy.renamePage
                : facetEdit.field === "font"
                  ? copy.renameFont
                  : copy.renameIndustry
          }
          existing={facetRows[facetEdit.field].map(([value]) => value)}
          tagsOnly={false}
          onClose={() => setFacetEdit(null)}
          onRename={(to) => onMoveFacet(facetEdit.field, facetEdit.value, to)}
        />
      )}
      {renaming && onEditTag && (
        <TagRenameDialog
          tag={renaming}
          existing={labels.map(([label]) => label)}
          industries={topics.map(([industry]) => industry)}
          onClose={() => setRenaming("")}
          onRename={(to) => onEditTag(renaming, to)}
        />
      )}
    </aside>
  );
}
