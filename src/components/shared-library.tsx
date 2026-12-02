import { useEffect, useMemo, useState } from "react";
import { copy } from "../content";
import { limits } from "../config";
import type { Bookmark } from "../types";
import { libraryView } from "../../shared/library-view.js";
import { shadeSwatch } from "../../shared/color.js";
import { categoryLabel, industryLabel } from "../../shared/classification.js";
import { describeView, viewTitle } from "../lib/view-title";
import { TagIconsContext } from "../lib/tag-icons";
import { TooltipProvider } from "./ui/tooltip";
import { Button } from "./ui/button";
import { FilterChip } from "./ui/tag";
import { Icon } from "./ui/icon";
import { SkeletonText } from "./ui/skeleton";
import { ColorSwatch } from "./bookmarks/visual-metadata";
import { BookmarkCard } from "./bookmarks/bookmark-card";
import { BookmarkTable } from "./bookmarks/bookmark-table";
import { CoverSource } from "./bookmarks/bookmark-cover";
import { LibraryToolbar } from "./library-toolbar";
import { LibraryLoading } from "./library-loading";
import { ViewSwitch } from "./view-switch";
import { useViewMode } from "../hooks/use-view-mode";
import { BrandAvatar } from "./brand-avatar";
import { useGridSize } from "../hooks/use-grid-size";
import { useCardFields } from "../hooks/use-card-fields";

type SharedView = {
  siteType?: string;
  pageType?: string;
  tag?: string;
  font?: string;
  color?: string;
  query?: string;
  sort?: string;
};
type PublicSite = Pick<
  Bookmark,
  | "id"
  | "url"
  | "title"
  | "site_type"
  | "page_type"
  | "fonts"
  | "colors"
  | "created_at"
  | "screenshot"
  | "og_image_url"
  | "tags"
>;
// The card expects a library row; a shared site has nothing to fix or wait for.
const asBookmark = (site: PublicSite): Bookmark => ({
  capture_url: site.url,
  fonts_locked: 0,
  detected_fonts: [],
  description: "",
  source_id: null,
  source_collection_id: null,
  source_collection: null,
  sources: [],
  archived_at: null,
  health: "live",
  http_status: null,
  screenshot_at: null,
  next_screenshot_at: 0,
  checked_at: null,
  next_check_at: 0,
  health_error: null,
  capture_error: null,
  tag_error: null,
  tags_locked: 1,
  site_type_locked: 1,
  industry_locked: 1,
  jobs: [],
  ...site,
});
const none = () => {};

// A selection of the library opened from a public link: the same cards and
// list, read only. A visitor can search, sort and narrow it further with the
// tags on the cards; nothing is saved.
export function SharedLibrary({ token }: { token: string }) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "missing" }
    | {
        status: "ready";
        view: SharedView;
        name: string;
        bookmarks: Bookmark[];
        tagIcons: Record<string, string>;
      }
  >({ status: "loading" });
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [tag, setTag] = useState("");
  const [siteType, setSiteType] = useState("");
  const [font, setFont] = useState("");
  const [color, setColor] = useState("");
  const [renderedCount, setRenderedCount] = useState<number>(
    limits.gridPageSize,
  );
  const [viewMode, setViewMode] = useViewMode();
  const { gridSize } = useGridSize();
  const cardFields = useCardFields();
  useEffect(() => {
    fetch(`/s/${token}/data`, { headers: { accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        setSort(data.view.sort ?? "newest");
        setState({
          status: "ready",
          view: data.view,
          name: data.title || describeView(data.view),
          bookmarks: data.bookmarks.map(asBookmark),
          tagIcons: data.tagIcons ?? {},
        });
      })
      .catch(() => setState({ status: "missing" }));
  }, [token]);
  const ready = state.status === "ready";
  const narrowed = { tag, siteType, font, color };
  const visible = useMemo(
    () =>
      ready
        ? libraryView(state.bookmarks, {
            ...narrowed,
            query,
            sort,
          })
        : [],
    [state, tag, siteType, font, color, query, sort],
  );
  useEffect(
    () => setRenderedCount(limits.gridPageSize),
    [tag, siteType, font, color, query, sort],
  );
  const narrowing = !!(tag || siteType || font || color);
  // The link's own name; narrowed further, the narrowest tag names the page.
  const title =
    state.status === "missing"
      ? copy.shareMissing
      : narrowing
        ? viewTitle({ font, color, tag, siteType })
        : ready
          ? state.name
          : "";
  useEffect(() => {
    document.title = ready ? `${title}, Tidy` : "Tidy";
  }, [title, ready]);
  const toggle = (set: (value: string) => void, current: string) =>
    (value: string) => set(current === value ? "" : value);
  const clear = () => {
    setTag("");
    setSiteType("");
    setFont("");
    setColor("");
  };
  const shown = visible.slice(0, renderedCount);
  return (
    <TooltipProvider>
      <TagIconsContext.Provider value={{ icons: ready ? state.tagIcons : {} }}>
        <CoverSource.Provider
          value={{
            screenshot: (file) => `/s/${token}/screenshots/${file}`,
            preview: (path) =>
              path.replace(
                /^\/api\/bookmarks\/([^/]+)\/preview/,
                `/s/${token}/preview/$1`,
              ),
            notes: false,
          }}
        >
          <div className="app-shell shared-shell" data-sidebar="closed">
            <div className="main-panel">
              <main className="main-content">
                {/* Tidy's face, as in the library's sidebar; not a link, the
                    library itself is private. */}
                <div className="shared-brand">
                  <span className="brand">
                    <BrandAvatar
                      state={
                        state.status === "loading"
                          ? "thinking"
                          : state.status === "missing"
                            ? "blocked"
                            : "idle"
                      }
                    />
                    {copy.brand}
                  </span>
                </div>
                <header className="page-header">
                  <div className="page-heading">
                    <h1>
                      {title}
                      {state.status !== "missing" && (
                        <span className="library-count">
                          {ready ? visible.length : <SkeletonText length={4} />}
                        </span>
                      )}
                    </h1>
                  </div>
                </header>
                {state.status !== "missing" && (
                  <LibraryToolbar
                    query={query}
                    onQuery={setQuery}
                    sort={sort}
                    onSort={setSort}
                    trailing={<ViewSwitch mode={viewMode} onMode={setViewMode} />}
                  />
                )}
                {narrowing && (
                  <div className="active-filter">
                    {color && (
                      <FilterChip
                        aria-label={copy.removeChip(copy.colorName(color))}
                        onClick={() => setColor("")}
                        leading={<ColorSwatch hex={shadeSwatch[color]} />}
                      >
                        {copy.colorName(color)}
                      </FilterChip>
                    )}
                    {font && (
                      <FilterChip
                        aria-label={copy.removeChip(font)}
                        onClick={() => setFont("")}
                      >
                        {font}
                      </FilterChip>
                    )}
                    {siteType && (
                      <FilterChip
                        aria-label={copy.removeChip(categoryLabel(siteType))}
                        onClick={() => setSiteType("")}
                      >
                        {categoryLabel(siteType)}
                      </FilterChip>
                    )}
                    {tag && (
                      <FilterChip
                        aria-label={copy.removeChip(industryLabel(tag))}
                        onClick={() => setTag("")}
                      >
                        {industryLabel(tag)}
                      </FilterChip>
                    )}
                    <FilterChip removable={false} onClick={clear}>
                      {copy.clearFilters}
                    </FilterChip>
                  </div>
                )}
                {state.status === "loading" ? (
                  <LibraryLoading
                    size={gridSize}
                    mode={viewMode}
                    hide={cardFields.hide}
                  />
                ) : state.status === "missing" ? null : visible.length &&
                  viewMode === "list" ? (
                  <BookmarkTable
                    shared
                    bookmarks={shown}
                    chosen={new Set()}
                    selecting={false}
                    busy={() => true}
                    onSelect={none}
                    onDetails={none}
                    onDelete={none}
                    onTopic={toggle(setTag, tag)}
                    onType={toggle(setSiteType, siteType)}
                    sort={sort}
                    onSort={setSort}
                    allChosen={false}
                    onChooseAll={none}
                  />
                ) : visible.length ? (
                  <div
                    className="bookmark-grid"
                    data-size={gridSize}
                    data-hide={cardFields.hide}
                  >
                    {shown.map((bookmark) => (
                      <BookmarkCard
                        key={bookmark.id}
                        shared
                        bookmark={bookmark}
                        onDetails={none}
                        onFont={toggle(setFont, font)}
                        onColor={toggle(setColor, color)}
                        onTopic={toggle(setTag, tag)}
                        onType={toggle(setSiteType, siteType)}
                        onReview={none}
                        onRefresh={none}
                        onOpenInTidy={none}
                        onDelete={none}
                        refreshing={false}
                        busy
                        selected={false}
                        selecting={false}
                        onSelect={none}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="empty-library">
                    <Icon name="bookmark" size="large" />
                    <span className="empty-number">{copy.emptyCount}</span>
                    {query ? (
                      <Button variant="outline" onClick={() => setQuery("")}>
                        {copy.clear}
                      </Button>
                    ) : (
                      narrowing && (
                        <Button variant="outline" onClick={clear}>
                          {copy.clearFilters}
                        </Button>
                      )
                    )}
                  </div>
                )}
                {visible.length > renderedCount && (
                  <div className="load-more">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setRenderedCount((count) => count + limits.gridPageSize)
                      }
                    >
                      {copy.loadMore}
                    </Button>
                  </div>
                )}
              </main>
            </div>
          </div>
        </CoverSource.Provider>
      </TagIconsContext.Provider>
    </TooltipProvider>
  );
}
