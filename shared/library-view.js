// Which sites a view shows and in what order: the library, and a shared
// selection on the server, pick sites the same way.
import { sourceCollections, needsClassificationReview } from "./source-collections.js";
import { categoryLabel } from "./classification.js";
import { canonicalFontNames } from "./font-names.js";
import { colorShade, visibleColors } from "./color.js";
import { isUnavailable } from "./classification-rules.js";
import { hasProblem, problemKind } from "./problems.js";

/**
 * @typedef {{ filter?: string, problem?: string, siteType?: string,
 *   pageType?: string, tag?: string, font?: string, color?: string,
 *   query?: string, sort?: string }} LibraryView
 */

// The list orders: by date either way, by name and by category either way;
// sites without a category go last in both category orders.
export function compareSites(a, b, sort) {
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

/** @param {any} b @param {LibraryView} view */
export function matchesView(b, view) {
  const { filter, problem, font, siteType, pageType, tag, color, query } = view;
  if (filter === "review" && !needsClassificationReview(b)) return false;
  if (filter === "dead" && !hasProblem(b)) return false;
  if (filter === "dead" && problem && problemKind(b) !== problem) return false;
  if (font && !canonicalFontNames(b.fonts ?? []).includes(font)) return false;
  if (siteType && b.site_type !== siteType) return false;
  if (pageType && b.page_type !== pageType) return false;
  if (tag && !b.tags.some((t) => t.tag === tag)) return false;
  if (
    color &&
    !visibleColors(b.colors ?? []).some((c) => colorShade(c.hex) === color)
  )
    return false;
  const terms = (query ?? "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = [
    b.title,
    b.url,
    b.description,
    ...sourceCollections(b),
    ...canonicalFontNames(b.fonts ?? []),
    ...(b.colors ?? []).map((c) => c.hex),
    b.site_type ? categoryLabel(b.site_type) : "",
    ...b.tags.map((t) => t.tag),
  ]
    .join(" ")
    .toLowerCase();
  return terms.every((term) => text.includes(term));
}

/**
 * Sites that cannot be shown go last whatever the order.
 * @template T
 * @param {T[]} bookmarks
 * @param {LibraryView} view
 * @returns {T[]}
 */
export function libraryView(bookmarks, view) {
  return bookmarks
    .filter((b) => matchesView(b, view))
    .sort(
      (a, b) =>
        Number(isUnavailable(a)) - Number(isUnavailable(b)) ||
        compareSites(a, b, view.sort ?? "newest"),
    );
}
