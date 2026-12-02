import { copy } from "../content";
import { categoryLabel, industryLabel } from "../../shared/classification.js";
import { pageLabel } from "../../shared/pages.js";

// The page title of a view: the narrowest facet chosen names it.
export function viewTitle(view: {
  font?: string;
  color?: string;
  tag?: string;
  siteType?: string;
  filter?: string;
}) {
  return (
    view.font ||
    (view.color && copy.colorName(view.color)) ||
    (view.tag
      ? copy.tagTitle(industryLabel(view.tag))
      : view.siteType
        ? copy.typeTitle(categoryLabel(view.siteType))
        : view.filter === "review"
          ? copy.reviewTitle
          : view.filter === "dead"
            ? copy.unavailableTitle
            : copy.title)
  );
}

// A shared view in full, for its link: every facet chosen, in the order of the
// sidebar, and the search in quotes. "Portfolio, Design, “studio”".
export function describeView(view: {
  siteType?: string;
  pageType?: string;
  tag?: string;
  font?: string;
  color?: string;
  query?: string;
}) {
  const parts = [
    view.siteType && categoryLabel(view.siteType),
    view.pageType && pageLabel(view.pageType),
    view.tag && industryLabel(view.tag),
    view.font,
    view.color && copy.colorName(view.color),
    view.query?.trim() && `“${view.query.trim()}”`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : copy.title;
}
