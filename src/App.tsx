import { quotaCopy } from "../shared/quota-copy.js";
import { useState, useEffect, useRef } from "react";
import { useClientVersion } from "./hooks/use-client-version";
import { limits } from "./config";
import { LibraryLoading } from "./components/library-loading";
import { SkeletonText } from "./components/ui/skeleton";
import { useGridSize } from "./hooks/use-grid-size";
import { useCardFields } from "./hooks/use-card-fields";
import { MobileFilters } from "./components/mobile-filters";
import { Sidebar } from "./components/sidebar";
import { LibraryToolbar } from "./components/library-toolbar";
import { BookmarkCard } from "./components/bookmarks/bookmark-card";
import { AddDialog } from "./components/bookmarks/add-site-dialog";
import { Details } from "./components/bookmarks/site-details-dialog";
import { ColorSwatch } from "./components/bookmarks/visual-metadata";
import { shadeSwatch } from "../shared/color.js";
import { Notice } from "./components/notice";
import { SettingsPage } from "./components/settings-page";
import { KitPage } from "./components/kit-page";
import { Button } from "./components/ui/button";
import { Icon } from "./components/ui/icon";
import { FilterChip } from "./components/ui/tag";
import { ProblemFilters } from "./components/problem-filters";
import { openInTidy } from "./lib/tidy";
import { copy } from "./content";
import { TagIconsContext } from "./lib/tag-icons";
import { TooltipProvider } from "./components/ui/tooltip";
import type { BrandMood } from "./components/brand-avatar";
import { SidebarToggle } from "./components/sidebar-toggle";
import { useSidebarOpen } from "./hooks/use-sidebar-open";
import { useViewMode } from "./hooks/use-view-mode";
import { ViewSwitch } from "./components/view-switch";
import { SelectionBar } from "./components/selection-bar";
import { CaptureEtaProvider } from "./lib/capture-eta";
import { BookmarkTable } from "./components/bookmarks/bookmark-table";
import { TagDeleteDialog } from "./components/tag-rename-dialog";
import type { Bookmark } from "./types";
import { useLibrary } from "./hooks/use-library";
import { useTheme } from "./design-system/theme";
import { categoryLabel, industryLabel } from "../shared/classification.js";
import { pageLabel } from "../shared/pages.js";
import type { View } from "./types";
import { viewTitle } from "./lib/view-title";
import { useShares, sharedSites } from "./hooks/use-shares";

const viewFromHash = (): View =>
  typeof window === "undefined"
    ? "library"
    : window.location.hash === "#settings"
      ? "settings"
      : window.location.hash === "#kit"
        ? "kit"
        : "library";

export default function App() {
  useClientVersion();
  const library = useLibrary();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The settings page has its own address so the browser back button returns.
  const [view, setView] = useState<View>(viewFromHash);
  useEffect(() => {
    const sync = () => setView(viewFromHash());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const openView = (next: View) => {
    if (next === viewFromHash()) return;
    if (next === "settings" || next === "kit") window.location.hash = next;
    else
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    setView(next);
  };
  const shares = useShares({
    bookmarks: library.bookmarks,
    notify: library.setNotice,
  });
  useEffect(() => {
    if (view !== "settings" || library.local) return;
    void library.loadSettings();
    void shares.load();
  }, [view, library.local, library.loadSettings, shares.load]);
  const toLibrary =
    <T extends unknown[]>(action: (...args: T) => void) =>
    (...args: T) => {
      openView("library");
      action(...args);
    };
  const filterCount = [
    library.siteType,
    library.tag,
    library.font,
    library.color,
    library.filter !== "all",
  ].filter(Boolean).length;
  const [renderedCount, setRenderedCount] = useState<number>(
    limits.gridPageSize,
  );
  useEffect(
    () => setRenderedCount(limits.gridPageSize),
    [
      library.filter,
      library.siteType,
      library.tag,
      library.font,
      library.color,
      library.query,
      library.sort,
    ],
  );
  const { setTheme } = useTheme();
  const { gridSize } = useGridSize();
  const cardFields = useCardFields();
  const title = viewTitle({
    font: library.font,
    color: library.color,
    tag: library.tag,
    siteType: library.siteType,
    filter: library.filter,
  });
  const [sidebarOpen, setSidebarOpen] = useSidebarOpen();
  const [viewMode, setViewMode] = useViewMode();
  // Sites chosen for group actions, in the order they are shown; Shift chooses
  // every site between the last choice and this one.
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const visibleIds = library.visible.map((b) => b.id);
  function choose(id: string, range: boolean) {
    setChosen((current) => {
      const next = new Set(current);
      const from = anchor.current ? visibleIds.indexOf(anchor.current) : -1;
      const to = visibleIds.indexOf(id);
      if (range && from !== -1 && to !== -1) {
        const [a, b] = from < to ? [from, to] : [to, from];
        for (const each of visibleIds.slice(a, b + 1)) next.add(each);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = id;
  }
  // Chooses every shown site, or lets them all go when all are chosen.
  function chooseAll() {
    if (chosen.size && chosen.size === visibleIds.length) clearChosen();
    else setChosen(new Set(visibleIds));
  }
  function clearChosen() {
    setChosen(new Set());
    anchor.current = null;
  }
  // A chosen site that is no longer shown (another filter, deleted) lets go.
  const visibleKey = visibleIds.join(",");
  useEffect(() => {
    setChosen((current) => {
      const shown = new Set(visibleIds);
      const kept = [...current].filter((id) => shown.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [visibleKey]);
  useEffect(() => {
    if (!chosen.size) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("[role=dialog]"))
        clearChosen();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [chosen.size]);
  const selecting = chosen.size > 0;
  const askDelete = (bookmark: Bookmark) => setDeleting([bookmark.id]);
  // Shown in front of the page title while the sidebar is hidden.
  const reopen = !sidebarOpen && (
    <SidebarToggle open={false} onToggle={() => setSidebarOpen(true)} />
  );
  // What Tidy's face shows: thinking while the library loads, working while
  // something is saved, done and happy when a change went through, blocked on
  // an error; otherwise it just watches the pointer.
  const mood: BrandMood = !library.loaded
    ? { state: "thinking" }
    : library.error
      ? { state: "blocked" }
      : library.mutating || library.importing || library.refreshing
        ? { state: "working" }
        : library.notice
          ? { state: "done", happy: true }
          : { state: "idle" };
  return (
    <TooltipProvider>
      <TagIconsContext.Provider
        value={{ icons: library.tagIcons, setIcon: library.setTagIcon }}
      >
        <CaptureEtaProvider bookmarks={library.bookmarks}>
          <div
            className="app-shell"
            data-view={library.filter}
            data-sidebar={sidebarOpen ? "open" : "closed"}
          >
            <Sidebar
              mood={mood}
              onCollapse={() => setSidebarOpen(false)}
              filter={library.filter}
              loaded={library.loaded}
              topic={library.tag}
              siteType={library.siteType}
              pageType={library.pageType}
              labels={library.labels}
              onEditTag={library.editTag}
              onMoveFacet={library.readOnly ? undefined : library.moveFacet}
              counts={library.counts}
              topics={library.tags}
              fonts={library.fonts}
              font={library.font}
              onFont={toLibrary(library.chooseFont)}
              types={library.types}
              pages={library.pages}
              onPage={toLibrary(library.choosePage)}
              onFilter={toLibrary(library.chooseFilter)}
              onTopic={toLibrary(library.chooseTopic)}
              onType={toLibrary(library.chooseType)}
              onTheme={setTheme}
              color={library.color}
              colors={library.colors}
              onColor={toLibrary(library.chooseColor)}
              onSettings={() => openView("settings")}
              settingsOpen={view === "settings"}
            />
            <MobileFilters
              filter={library.filter}
              loaded={library.loaded}
              topic={library.tag}
              siteType={library.siteType}
              pageType={library.pageType}
              labels={library.labels}
              counts={library.counts}
              topics={library.tags}
              fonts={library.fonts}
              font={library.font}
              onFont={toLibrary(library.chooseFont)}
              types={library.types}
              pages={library.pages}
              onPage={toLibrary(library.choosePage)}
              onFilter={toLibrary(library.chooseFilter)}
              onTopic={toLibrary(library.chooseTopic)}
              onType={toLibrary(library.chooseType)}
              onTheme={setTheme}
              color={library.color}
              colors={library.colors}
              onColor={toLibrary(library.chooseColor)}
              onSettings={() => openView("settings")}
              settingsOpen={view === "settings"}
              open={filtersOpen}
              onOpenChange={setFiltersOpen}
              onReset={() => {
                library.clearFilters();
                library.chooseFilter("all");
              }}
              resultCount={library.visible.length}
            />
            <div className="main-panel">
              {view === "kit" ? (
                <KitPage leading={reopen} onBack={() => openView("library")} />
              ) : view === "settings" ? (
                <SettingsPage
                  leading={reopen}
                  onKit={() => openView("kit")}
                  state={library.settings}
                  error={library.settingsError}
                  local={library.local}
                  readOnly={library.readOnly}
                  importing={library.importing}
                  onSave={(patch) => void library.saveSettings(patch)}
                  cardFieldsHidden={cardFields.hidden}
                  onCardField={cardFields.setShown}
                  onImport={() => library.fileInput.current?.click()}
                  shares={shares.shares}
                  shareCount={(share) =>
                    sharedSites(library.bookmarks, share.view).length
                  }
                  onCopyShare={(share) => void shares.copyLink(share)}
                  onRemoveShare={(share) => void shares.remove(share)}
                  onBack={() => openView("library")}
                />
              ) : (
                <main className="main-content">
                  <header className="page-header">
                    <div className="page-heading">
                      {reopen}
                      {/* The name of the chosen view with its count, as in its sidebar
                  row: the count is muted, at the same size. */}
                      <h1>
                        {title}
                        <span className="library-count">
                          {library.loaded ? (
                            library.visible.length
                          ) : (
                            <SkeletonText length={4} />
                          )}
                        </span>
                      </h1>
                    </div>
                    <div className="page-actions">
                      {/* Review and Unavailable are the owner's own work
                          lists: only the library's views are shared. */}
                      {!library.local && library.filter === "all" && (
                        <Button
                          variant="outline"
                          disabled={library.readOnly || !library.loaded}
                          onClick={() =>
                            void shares.share({
                              siteType: library.siteType,
                              pageType: library.pageType,
                              tag: library.tag,
                              font: library.font,
                              color: library.color,
                              query: library.query,
                              sort: library.sort,
                            })
                          }
                        >
                          {copy.share}
                        </Button>
                      )}
                      <Button
                        disabled={library.readOnly || !library.loaded}
                        onClick={() => library.setAddOpen(true)}
                      >
                        {copy.add}
                      </Button>
                    </div>
                  </header>
                  <LibraryToolbar
                    query={library.query}
                    onQuery={library.setQuery}
                    sort={library.sort}
                    onSort={library.setSort}
                    trailing={
                      <ViewSwitch mode={viewMode} onMode={setViewMode} />
                    }
                    mobileFilters={
                      <Button
                        className="mobile-filter-trigger"
                        variant="outline"
                        onClick={() => setFiltersOpen(true)}
                        aria-haspopup="dialog"
                        aria-expanded={filtersOpen}
                      >
                        {copy.filters}
                        {filterCount ? ` (${filterCount})` : ""}
                      </Button>
                    }
                  />
                  {library.readOnly && (
                    <div className="library-status" role="status">
                      <span>{quotaCopy.readOnly}</span>
                    </div>
                  )}
                  {library.error && (
                    <div className="error-banner" role="alert">
                      <span>{library.error}</span>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          library.setError("");
                          void library
                            .reload()
                            .catch((error) => library.setError(error.message));
                        }}
                      >
                        {copy.dismiss}
                      </Button>
                    </div>
                  )}
                  {library.filter === "dead" && (
                    <ProblemFilters
                      problems={library.problems}
                      problem={library.problem}
                      onProblem={library.chooseProblem}
                    />
                  )}
                  {(library.tag ||
                    library.siteType ||
                    library.font ||
                    library.color) && (
                    <div className="active-filter">
                      {library.color && (
                        <FilterChip
                          aria-label={copy.removeChip(
                            copy.colorName(library.color),
                          )}
                          onClick={() => library.chooseColor(library.color)}
                          leading={
                            <ColorSwatch
                              hex={shadeSwatch[library.color]}
                            />
                          }
                        >
                          {copy.colorName(library.color)}
                        </FilterChip>
                      )}
                      {library.font && (
                        <FilterChip
                          aria-label={copy.removeChip(library.font)}
                          onClick={() => library.chooseFont(library.font)}
                        >
                          {library.font}
                        </FilterChip>
                      )}
                      {library.siteType && (
                        <FilterChip
                          aria-label={copy.removeChip(
                            categoryLabel(library.siteType),
                          )}
                          onClick={() => library.chooseType(library.siteType)}
                        >
                          {categoryLabel(library.siteType)}
                        </FilterChip>
                      )}
                      {library.tag && (
                        <FilterChip
                          aria-label={copy.removeChip(
                            industryLabel(library.tag),
                          )}
                          onClick={() => library.chooseTopic(library.tag)}
                        >
                          {industryLabel(library.tag)}
                        </FilterChip>
                      )}
                      <FilterChip
                        removable={false}
                        onClick={library.clearFilters}
                      >
                        {copy.clearFilters}
                      </FilterChip>
                    </div>
                  )}
                  {!library.loaded ? (
                    <LibraryLoading
                      size={gridSize}
                      mode={viewMode}
                      hide={cardFields.hide}
                    />
                  ) : library.visible.length && viewMode === "list" ? (
                    <BookmarkTable
                      bookmarks={library.visible.slice(0, renderedCount)}
                      chosen={chosen}
                      selecting={selecting}
                      busy={(bookmark) =>
                        library.readOnly || library.mutating === bookmark.id
                      }
                      onSelect={choose}
                      onDetails={
                        library.readOnly ? () => {} : library.setSelected
                      }
                      onDelete={askDelete}
                      onTopic={library.chooseTopic}
                      onType={library.chooseType}
                      sort={library.sort}
                      onSort={library.setSort}
                      allChosen={
                        chosen.size > 0 && chosen.size === visibleIds.length
                      }
                      onChooseAll={chooseAll}
                    />
                  ) : library.visible.length ? (
                    <div
                      className="bookmark-grid"
                      data-size={gridSize}
                      data-hide={cardFields.hide}
                    >
                      {library.visible
                        .slice(0, renderedCount)
                        .map((bookmark) => (
                          <BookmarkCard
                            key={bookmark.id}
                            bookmark={bookmark}
                            onDetails={
                              library.readOnly ? () => {} : library.setSelected
                            }
                            onFont={library.chooseFont}
                            onColor={library.chooseColor}
                            onTopic={library.chooseTopic}
                            onType={library.chooseType}
                            onReview={() => library.chooseFilter("review")}
                            onRefresh={(bookmark) =>
                              void library.refresh(bookmark)
                            }
                            onOpenInTidy={(bookmark) => {
                              if (!openInTidy(bookmark.capture_url))
                                library.setNotice({
                                  text: copy.openWithoutTidy,
                                });
                              void library.followTidy(bookmark);
                            }}
                            onDelete={askDelete}
                            refreshing={library.refreshing === bookmark.id}
                            busy={
                              library.readOnly ||
                              library.mutating === bookmark.id
                            }
                            selected={chosen.has(bookmark.id)}
                            selecting={selecting}
                            onSelect={choose}
                          />
                        ))}
                    </div>
                  ) : (
                    <div className="empty-library" aria-busy={!library.loaded}>
                      <Icon name="bookmark" size="large" />
                      <span className="empty-number">{copy.emptyCount}</span>
                      {library.query ? (
                        <Button
                          variant="outline"
                          onClick={() => library.setQuery("")}
                        >
                          {copy.clear}
                        </Button>
                      ) : library.tag ||
                        library.siteType ||
                        library.font ||
                        library.color ? (
                        <Button
                          variant="outline"
                          onClick={library.clearFilters}
                        >
                          {copy.clearFilters}
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          disabled={library.readOnly || !library.loaded}
                          onClick={() => library.setAddOpen(true)}
                        >
                          {copy.add}
                        </Button>
                      )}
                    </div>
                  )}
                  {library.loaded && library.visible.length > renderedCount && (
                    <div className="load-more">
                      <Button
                        variant="outline"
                        onClick={() =>
                          setRenderedCount(
                            (count) => count + limits.gridPageSize,
                          )
                        }
                      >
                        {copy.loadMore}
                      </Button>
                    </div>
                  )}
                  {!!library.jobCount && (
                    <footer className="library-footer">
                      {library.jobCount} {copy.running.toLowerCase()}
                    </footer>
                  )}
                </main>
              )}
            </div>
            <input
              ref={library.fileInput}
              disabled={library.readOnly || !library.loaded}
              type="file"
              accept=".json,.html,.htm"
              className="sr-only"
              aria-label={copy.import}
              onChange={(event) =>
                void library.importFile(event.target.files?.[0])
              }
            />
            <AddDialog
              open={library.addOpen}
              onOpenChange={library.setAddOpen}
              saved={library.reload}
              notify={library.setNotice}
            />
            {library.selectedBookmark && (
              <Details
                key={library.selectedBookmark.id}
                bookmark={library.selectedBookmark}
                fontOptions={library.fonts.map(([name]) => name)}
                labelOptions={library.labels.map(([name]) => name)}
                industryOptions={library.industries}
                categoryOptions={library.categoryOptions}
                close={() => library.setSelected(null)}
                reload={library.reload}
                notify={library.setNotice}
                settings={library.settings?.settings}
              />
            )}
            {selecting && !library.readOnly && (
              <SelectionBar
                count={chosen.size}
                onDelete={() => setDeleting([...chosen])}
                allChosen={chosen.size === visibleIds.length}
                onChooseAll={chooseAll}
                onClear={clearChosen}
              />
            )}
            {deleting && (
              <TagDeleteDialog
                tag=""
                count={deleting.length}
                title={copy.deleteSitesTitle(deleting.length)}
                text={copy.deleteSitesText(deleting.length)}
                onClose={() => setDeleting(null)}
                onDelete={async () => {
                  const ids = deleting;
                  setDeleting(null);
                  clearChosen();
                  await library.removeBookmarks(ids);
                }}
              />
            )}
            {library.notice && <Notice notice={library.notice} />}
          </div>
        </CaptureEtaProvider>
      </TagIconsContext.Provider>
    </TooltipProvider>
  );
}
