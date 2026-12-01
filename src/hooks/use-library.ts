import {
  sourceCollections,
  needsClassificationReview,
} from "../../shared/source-collections.js";
import { industryNames } from "../../shared/tags.js";
import { categoryLabel, categoryNames } from "../../shared/classification.js";
import { pageLabel, pageNames } from "../../shared/pages.js";
import { canonicalFontNames } from "../../shared/font-names.js";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { copy } from "../content";
import { limits, timing } from "../config";
import type {
  Bookmark,
  LibraryFilter,
  LibrarySettings,
  Notice,
  SettingsState,
} from "../types";
import { api, responseJson } from "../lib/utils";
import { colorShades, colorShade, visibleColors } from "../lib/color";
import { isUnavailable } from "../../shared/classification-rules.js";
import {
  hasProblem,
  problemKind,
  problemKinds,
} from "../../shared/problems.js";

// The list orders: by date either way, by name and by category either way;
// sites without a category go last in both category orders.
function compareSites(a: Bookmark, b: Bookmark, sort: string) {
  const name = a.title.localeCompare(b.title);
  const category = () =>
    Number(!a.site_type) - Number(!b.site_type) ||
    (sort === "category-desc" ? -1 : 1) *
      categoryLabel(a.site_type ?? "").localeCompare(
        categoryLabel(b.site_type ?? ""),
      ) ||
    name;
  if (sort === "name") return name;
  if (sort === "name-desc") return -name;
  if (sort === "category" || sort === "category-desc") return category();
  if (sort === "oldest") return a.created_at - b.created_at;
  return b.created_at - a.created_at;
}
export function useLibrary() {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [tag, setTag] = useState("");
  // Within Unavailable: one kind of problem, or every kind.
  const [problem, setProblem] = useState("");
  const [font, setFont] = useState("");
  const [color, setColor] = useState("");
  const [siteType, setSiteType] = useState("");
  const [pageType, setPageType] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [error, setError] = useState("");
  const [model, setModel] = useState<boolean | null>(null);
  const [local, setLocal] = useState(true);
  const locationLabel = local ? copy.local : copy.cloud;
  const [importing, setImporting] = useState(false);
  const [mutating, setMutating] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [tagIcons, setTagIcons] = useState<Record<string, string>>({});
  const bookmarksRef = useRef<Bookmark[]>([]);
  bookmarksRef.current = bookmarks;
  const fileInput = useRef<HTMLInputElement>(null);
  const refreshCounter = useRef(0);
  const lastEtag = useRef("");
  const pollFailures = useRef(0);
  // Position in the cloud change feed; null until a saved copy with a position
  // has loaded (the local server has no feed and keeps conditional reloads).
  const feedSeq = useRef<number | null>(null);
  const loadChanges = useCallback(async (ticket: number) => {
    let response: Response;
    try {
      response = await fetch(`/api/changes?since=${feedSeq.current}`);
    } catch {
      throw new Error(copy.connectionError);
    }
    const data = await responseJson<{
      seq?: number;
      bookmarks?: Bookmark[];
      removed?: string[];
      reset?: boolean;
      error?: string;
    }>(response);
    if (!response.ok) throw new Error(data.error || copy.connectionError);
    setReadOnly(response.headers.get("x-library-read-only") === "true");
    if (ticket !== refreshCounter.current) return true;
    if (data.reset) {
      feedSeq.current = null;
      lastEtag.current = "";
      return false;
    }
    feedSeq.current = data.seq ?? feedSeq.current;
    const changed = data.bookmarks ?? [];
    const removed = new Set(data.removed ?? []);
    if (removed.size)
      setBookmarks((current) => current.filter((b) => !removed.has(b.id)));
    if (changed.length)
      setBookmarks((current) => {
        const byId = new Map(changed.map((b) => [b.id, b]));
        const next = current.map((b) => byId.get(b.id) ?? b);
        const known = new Set(current.map((b) => b.id));
        return [...changed.filter((b) => !known.has(b.id)), ...next];
      });
    setLoaded(true);
    return true;
  }, []);
  const reload = useCallback(async () => {
    const ticket = ++refreshCounter.current;
    if (feedSeq.current !== null && (await loadChanges(ticket))) return;
    let response: Response;
    try {
      response = await fetch("/api/bookmarks", {
        headers: lastEtag.current ? { "if-none-match": lastEtag.current } : {},
      });
    } catch {
      throw new Error(copy.connectionError);
    }
    setReadOnly(response.headers.get("x-library-read-only") === "true");
    if (response.status === 304) {
      if (ticket === refreshCounter.current) {
        setLoaded(true);
      }
      return;
    }
    const data = await responseJson<{ bookmarks: Bookmark[]; error?: string }>(
      response,
    );
    if (!response.ok) throw new Error(data.error || copy.connectionError);
    if (ticket === refreshCounter.current) {
      lastEtag.current = response.headers.get("etag") || "";
      setBookmarks(data.bookmarks);
      const seq = Number(response.headers.get("x-library-seq") || NaN);
      feedSeq.current = Number.isInteger(seq) ? seq : null;
      // Bring the saved copy up to date before the sites show, so they appear
      // once instead of showing the copy and then moving.
      try {
        if (feedSeq.current !== null) await loadChanges(ticket);
      } finally {
        if (ticket === refreshCounter.current) setLoaded(true);
      }
    }
  }, [loadChanges]);
  useEffect(() => {
    const tick = () =>
      reload()
        .then(() => {
          pollFailures.current = 0;
          setError((current) =>
            current === copy.connectionError ? "" : current,
          );
        })
        .catch((e) => {
          if (
            e.message === copy.connectionError &&
            lastEtag.current &&
            ++pollFailures.current < 3
          )
            return;
          setError(e.message);
        });
    tick();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") tick();
    }, timing.libraryPoll);
    // Back in this tab or window (after an Update in Tidy elsewhere, say),
    // the library reads what changed at once.
    const back = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [reload]);
  useEffect(() => {
    const tick = () =>
      api<{ local: boolean; model: { available: boolean } }>("/api/status")
        .then((data) => {
          setModel(data.model.available);
          setLocal(data.local);
        })
        .catch(() => {});
    tick();
    const timer = setInterval(tick, timing.statusPoll);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.undo ? timing.undoNoticeDuration : timing.noticeDuration,
    );
    return () => clearTimeout(timer);
  }, [notice]);
  const counts = {
    all: bookmarks.length,
    review: bookmarks.filter(needsClassificationReview).length,
    dead: bookmarks.filter(hasProblem).length,
  };
  // Industries are the fixed vocabulary plus the owner's own; every other tag
  // is the owner's label.
  const industries = useMemo(() => industryNames(bookmarks), [bookmarks]);
  const [tags, labels] = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookmarks)
      for (const t of b.tags) counts.set(t.tag, (counts.get(t.tag) || 0) + 1);
    const all = [...counts.entries()];
    return [
      all
        .filter(([tag]) => industries.includes(tag))
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      all
        .filter(([tag]) => !industries.includes(tag))
        .sort((a, b) => a[0].localeCompare(b[0])),
    ];
  }, [bookmarks, industries]);
  const visible = useMemo(
    () =>
      bookmarks
        .filter((b) => {
          if (filter === "review" && !needsClassificationReview(b))
            return false;
          if (filter === "dead" && !hasProblem(b)) return false;
          if (filter === "dead" && problem && problemKind(b) !== problem)
            return false;
          if (font && !canonicalFontNames(b.fonts ?? []).includes(font))
            return false;
          if (siteType && b.site_type !== siteType) return false;
          if (pageType && b.page_type !== pageType) return false;
          if (tag && !b.tags.some((t) => t.tag === tag)) return false;
          if (
            color &&
            !visibleColors(b.colors ?? []).some(
              (c) => colorShade(c.hex) === color,
            )
          )
            return false;
          const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
          const text = [
            b.title,
            b.url,
            b.description,
            ...sourceCollections(b),
            ...canonicalFontNames(b.fonts ?? []),
            ...(b.colors ?? []).map((color) => color.hex),
            b.site_type ? categoryLabel(b.site_type) : "",
            ...b.tags.map((t) => t.tag),
          ]
            .join(" ")
            .toLowerCase();
          return terms.every((term) => text.includes(term));
        })
        .sort(
          (a, b) =>
            Number(isUnavailable(a)) - Number(isUnavailable(b)) ||
            compareSites(a, b, sort),
        ),
    [
      bookmarks,
      filter,
      problem,
      siteType,
      pageType,
      tag,
      font,
      color,
      query,
      sort,
    ],
  );
  const selectedBookmark = bookmarks.find((b) => b.id === selected);
  // A link like /?bookmark=<id> (from the browser extension) opens that site
  // once it has loaded. A site saved moments ago arrives with the change feed.
  const linked = useRef(
    typeof location === "undefined"
      ? null
      : new URLSearchParams(location.search).get("bookmark"),
  );
  useEffect(() => {
    const id = linked.current;
    if (!id || !bookmarks.some((b) => b.id === id)) return;
    linked.current = null;
    if (!readOnly) setSelected(id);
    const url = new URL(location.href);
    url.searchParams.delete("bookmark");
    history.replaceState(history.state, "", url);
  }, [bookmarks, readOnly]);
  const jobCount = bookmarks.reduce(
    (sum, b) => sum + b.jobs.filter((j) => j.status !== "failed").length,
    0,
  );
  // Deletes sites for good; the confirmation comes before this is called.
  async function removeBookmarks(ids: string[]) {
    const gone = new Set(ids);
    setBookmarks((current) => current.filter((b) => !gone.has(b.id)));
    setSelected((current) => (current && gone.has(current) ? null : current));
    try {
      if (ids.length === 1)
        await api(`/api/bookmarks/${ids[0]}`, { method: "DELETE" });
      else
        await api("/api/bookmarks/bulk", {
          method: "POST",
          body: JSON.stringify({ ids, action: "delete" }),
        });
      setNotice({ text: copy.sitesDeleted(ids.length) });
    } catch (e) {
      setError((e as Error).message);
    }
    await reload();
  }
  // Renames, merges or takes away a category, page type or industry on every
  // site; undo puts the value back on the same sites.
  type Facet = "category" | "page" | "industry" | "font";
  async function moveFacet(
    field: Facet,
    from: string,
    to: string | null,
    undo = true,
  ) {
    try {
      const { moved } = await api<{ moved: string[] }>("/api/facets", {
        method: "POST",
        body: JSON.stringify({ field, from, to }),
      });
      if (field === "category" && siteType === from) setSiteType(to ?? "");
      if (field === "page" && pageType === from) setPageType(to ?? "");
      if (field === "industry" && tag === from) setTag(to ?? "");
      if (field === "font" && font === from) setFont(to ?? "");
      if (field === "industry" && to && tagIcons[from] && !tagIcons[to])
        void setTagIcon(to, tagIcons[from]);
      await reload();
      if (undo)
        setNotice({
          text: to ? copy.renamed : copy.removedEverywhere,
          undo: () => {
            setNotice(null);
            void api("/api/facets", {
              method: "POST",
              body: JSON.stringify({ field, from: to, to: from, ids: moved }),
            })
              .then(() => reload())
              .catch((e) => setError((e as Error).message));
          },
        });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function refresh(bookmark: Bookmark) {
    setRefreshing(bookmark.id);
    try {
      const { result } = await api<{
        result: "unchanged" | "capturing" | "unavailable";
      }>(`/api/bookmarks/${bookmark.id}/refresh`, {
        method: "POST",
        body: "{}",
      });
      await reload();
      setNotice({
        text:
          result === "unchanged"
            ? copy.refreshUnchanged
            : result === "capturing"
              ? copy.refreshCapturing
              : copy.refreshUnavailable,
      });
      if (result !== "capturing") return;
      // Follow the feed closely until this screenshot finishes.
      for (let i = 0; i < timing.refreshFollowSteps; i++) {
        await new Promise((resolve) =>
          setTimeout(resolve, timing.refreshFollow),
        );
        await reload();
        const current = bookmarksRef.current.find((b) => b.id === bookmark.id);
        if (
          !current?.jobs.some(
            (job) =>
              job.type === "capture" &&
              (job.status === "queued" || job.status === "running"),
          )
        )
          break;
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(null);
    }
  }
  // After Open in Tidy the site gets its picture in the owner's browser; the
  // library looks for it often until it arrives, so the card changes in a
  // window left open beside the site.
  async function followTidy(bookmark: Bookmark) {
    const before = bookmark.screenshot;
    for (let i = 0; i < timing.tidyFollowSteps; i++) {
      await new Promise((resolve) => setTimeout(resolve, timing.tidyFollow));
      await reload().catch(() => {});
      const current = bookmarksRef.current.find((b) => b.id === bookmark.id);
      if (!current || current.screenshot !== before) break;
    }
  }
  const loadSettings = useCallback(async () => {
    setSettingsError("");
    try {
      setSettings(await api<SettingsState>("/api/settings"));
    } catch (e) {
      setSettingsError((e as Error).message);
    }
  }, []);
  async function saveSettings(patch: Partial<LibrarySettings>) {
    setSettingsError("");
    try {
      setSettings(
        await api<SettingsState>("/api/settings", {
          method: "PATCH",
          body: JSON.stringify(patch),
        }),
      );
      setNotice({ text: copy.settingsSaved });
    } catch (e) {
      setSettingsError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!local) void loadSettings();
  }, [local, loadSettings]);
  // Icons of tags and industries live in the cloud library only. They are
  // read again when the tab comes back, so a change in Tidy shows up here.
  useEffect(() => {
    if (local) return;
    const load = () =>
      api<{ icons: Record<string, string> }>("/api/tag-icons")
        .then((data) => setTagIcons(data.icons))
        .catch(() => {});
    void load();
    const visible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [local]);
  async function setTagIcon(name: string, icon: string | null) {
    const before = tagIcons;
    setTagIcons((current) => {
      const next = { ...current };
      if (icon) next[name] = icon;
      else delete next[name];
      return next;
    });
    try {
      const data = await api<{ icons: Record<string, string> }>(
        "/api/tag-icons",
        { method: "PUT", body: JSON.stringify({ tag: name, icon }) },
      );
      setTagIcons(data.icons);
    } catch (e) {
      setTagIcons(before);
      setError((e as Error).message);
    }
  }
  async function importFile(file?: File) {
    if (!file) return;
    setImporting(true);
    setError("");
    try {
      const text = await file.text();
      let payload;
      if (/\.html?$/i.test(file.name)) {
        const doc = new DOMParser().parseFromString(text, "text/html");
        payload = {
          bookmarks: [...doc.querySelectorAll("a[href]")].map((a) => ({
            url: a.getAttribute("href"),
            title: a.textContent?.slice(0, limits.titleLength),
            tags: (a.getAttribute("tags") || "")
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
              .slice(0, limits.importedTags),
          })),
        };
      } else {
        payload = JSON.parse(text);
        if (Array.isArray(payload)) payload = { bookmarks: payload };
      }
      if (!Array.isArray(payload.bookmarks)) throw new Error(copy.importError);
      if (payload.bookmarks.length > limits.importSize)
        throw new Error(copy.importLimit);
      const result = {
        added: 0,
        duplicates: 0,
        errors: [] as { row: number; error: string }[],
      };
      for (
        let offset = 0;
        offset < payload.bookmarks.length;
        offset += limits.importBatch
      ) {
        const batch = await api<typeof result>("/api/import", {
          method: "POST",
          body: JSON.stringify({
            bookmarks: payload.bookmarks.slice(
              offset,
              offset + limits.importBatch,
            ),
          }),
        });
        result.added += batch.added;
        result.duplicates += batch.duplicates;
        result.errors.push(
          ...batch.errors.map((e) => ({ ...e, row: e.row + offset })),
        );
      }
      await reload();
      setNotice({
        text: copy.importResult(
          result.added,
          result.duplicates,
          result.errors.length,
        ),
      });
      if (result.errors.length)
        setError(
          result.errors
            .slice(0, limits.importErrors)
            .map((e) => copy.importRow(e.row, e.error))
            .join(" "),
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setImporting(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  type TagChange = { tag: string; add?: string[]; remove?: string[] };
  async function changeTags(changes: TagChange[]) {
    await api("/api/tags", {
      method: "POST",
      body: JSON.stringify({ changes }),
    });
    await reload();
  }
  // Renames an own tag; a name that already exists merges the two. Passing
  // null deletes the tag. Both can be undone from the notice.
  async function editTag(from: string, to: string | null) {
    const withTag = (name: string) =>
      bookmarksRef.current
        .filter((b) => b.tags.some((t) => t.tag === name))
        .map((b) => b.id);
    const moved = withTag(from);
    const existing = to ? new Set(withTag(to)) : new Set<string>();
    const merge = !!to && existing.size > 0;
    try {
      await changeTags([
        { tag: from, remove: moved },
        ...(to ? [{ tag: to, add: moved }] : []),
      ]);
      if (tag === from) setTag(to ?? "");
      // A renamed tag keeps its icon unless the name it joins has one.
      if (to && tagIcons[from] && !tagIcons[to])
        void setTagIcon(to, tagIcons[from]);
      setNotice({
        text: !to ? copy.tagDeleted : merge ? copy.tagsMerged : copy.tagRenamed,
        undo: () => {
          setNotice(null);
          void changeTags([
            { tag: from, add: moved },
            ...(to
              ? [{ tag: to, remove: moved.filter((id) => !existing.has(id)) }]
              : []),
          ])
            .then(() => setTag((current) => (current === to ? from : current)))
            .catch((e) => setError((e as Error).message));
        },
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  // Each kind of problem with its count, in a fixed order, only those found.
  const problems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookmarks.filter(hasProblem))
      counts.set(problemKind(b), (counts.get(problemKind(b)) ?? 0) + 1);
    return problemKinds
      .filter((kind) => counts.has(kind))
      .map((kind) => [kind, counts.get(kind)!] as [string, number]);
  }, [bookmarks]);
  function chooseProblem(value: string) {
    setProblem(value && problem !== value ? value : "");
  }
  // A kind with no sites left lets go, so the list never empties itself.
  useEffect(() => {
    if (problem && !problems.some(([kind]) => kind === problem))
      setProblem("");
  }, [problem, problems]);
  function chooseFilter(value: LibraryFilter) {
    setFilter(value);
    setProblem("");
    setFont("");
    setColor("");
    setTag("");
    setSiteType("");
    setPageType("");
  }
  const types = useMemo(() => {
    const counts = new Map<string, number>();
    for (const bookmark of bookmarks)
      if (bookmark.site_type)
        counts.set(
          bookmark.site_type,
          (counts.get(bookmark.site_type) ?? 0) + 1,
        );
    return [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
  }, [bookmarks]);
  const pages = useMemo(() => {
    const counts = new Map<string, number>();
    for (const bookmark of bookmarks)
      if (bookmark.page_type)
        counts.set(
          bookmark.page_type,
          (counts.get(bookmark.page_type) ?? 0) + 1,
        );
    return [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
  }, [bookmarks]);
  // Every choice a picker offers: the built-in ones plus the owner's own.
  const categoryOptions = useMemo(() => categoryNames(bookmarks), [bookmarks]);
  const pageOptions = useMemo(() => pageNames(bookmarks), [bookmarks]);
  const fonts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookmarks)
      for (const name of canonicalFontNames(b.fonts ?? []))
        counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [bookmarks]);
  // Colour families in the order of the spectrum, each with the sites that show it.
  const colors = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookmarks) {
      const families = new Set(
        visibleColors(b.colors ?? []).map((c) => colorShade(c.hex)),
      );
      for (const family of families)
        if (family) counts.set(family, (counts.get(family) ?? 0) + 1);
    }
    return colorShades
      .filter((shade) => counts.has(shade))
      .map((shade) => [shade, counts.get(shade)!] as [string, number]);
  }, [bookmarks]);
  function chooseFont(value: string) {
    setFont(font === value ? "" : value);
    setFilter("all");
  }
  function chooseColor(value: string) {
    setColor(color === value ? "" : value);
    setFilter("all");
  }
  function chooseTopic(value: string) {
    setTag(tag === value ? "" : value);
    setFilter("all");
  }
  function chooseType(value: string) {
    setSiteType(siteType === value ? "" : value);
    setFilter("all");
  }
  function choosePage(value: string) {
    setPageType(pageType === value ? "" : value);
    setFilter("all");
  }
  function clearFilters() {
    setFont("");
    setColor("");
    setTag("");
    setSiteType("");
    setPageType("");
  }
  return {
    bookmarks,
    loaded,
    filter,
    problem,
    problems,
    chooseProblem,
    followTidy,
    tag,
    siteType,
    pageType,
    query,
    setQuery,
    sort,
    setSort,
    addOpen,
    setAddOpen,
    selected,
    setSelected,
    selectedBookmark,
    notice,
    setNotice,
    error,
    setError,
    importing,
    mutating,
    fileInput,
    reload,
    readOnly,
    counts,
    tags,
    labels,
    industries,
    editTag,
    removeBookmarks,
    moveFacet,
    tagIcons,
    setTagIcon: local || readOnly ? undefined : setTagIcon,
    font,
    fonts,
    colors,
    chooseFont,
    color,
    chooseColor,
    types,
    pages,
    categoryOptions,
    pageOptions,
    visible,
    jobCount,
    refresh,
    refreshing,
    local,
    settings,
    settingsError,
    loadSettings,
    saveSettings,
    importFile,
    chooseFilter,
    chooseTopic,
    chooseType,
    choosePage,
    clearFilters,
  };
}
