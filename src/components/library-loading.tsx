import { copy } from "../content";
import { limits } from "../config";
import { SkeletonChip, SkeletonText, type SkeletonLength } from "./ui/skeleton";
import type { ViewMode } from "../hooks/use-view-mode";

// Lengths in characters, varied from item to item so the page does not look
// stamped out; the same item always gets the same lengths.
const titles: SkeletonLength[] = [20, 14, 18, 12, 24, 16];
const domains: SkeletonLength[] = [12, 10, 14, 8, 12, 10];
const tagSets: SkeletonLength[][] = [
  [8, 6, 10],
  [6, 12],
  [10, 8, 6],
  [8, 10],
  [6, 8, 8],
  [12, 6],
];
const pick = <T,>(list: T[], i: number) => list[i % list.length];

// The library while it loads, drawn with the real card and table so nothing
// moves when the sites arrive.
export function LibraryLoading({
  size,
  mode,
  hide,
}: {
  size: number;
  mode: ViewMode;
  // Card parts turned off in Settings, as on the real grid.
  hide?: string;
}) {
  if (mode === "list")
    return (
      <table
        className="bookmark-table loading-table"
        role="status"
        aria-label={copy.loading}
        aria-busy="true"
      >
        <thead>
          <tr>
            <th className="column-site">
              <div className="table-heading-site">
                <span className="table-thumb-slot" />
                <span className="table-sort">{copy.columnSite}</span>
              </div>
            </th>
            <th className="column-category">
              <span className="table-sort">{copy.columnCategory}</span>
            </th>
            <th className="column-tags">{copy.columnTags}</th>
            <th className="column-added">
              <span className="table-sort">{copy.columnAdded}</span>
            </th>
            <th className="column-actions" />
          </tr>
        </thead>
        <tbody aria-hidden="true">
          {Array.from({ length: limits.loadingRows }, (_, i) => (
            <tr key={i}>
              <td className="column-site">
                <div className="table-site">
                  <span className="table-thumb-slot">
                    <span className="table-thumb skeleton" />
                  </span>
                  <div className="table-names">
                    <span className="table-title">
                      <SkeletonText length={pick(titles, i)} />
                    </span>
                    <span className="table-domain">
                      <SkeletonText length={pick(domains, i)} />
                    </span>
                  </div>
                </div>
              </td>
              <td className="column-category">
                <SkeletonText length={pick([8, 6, 10], i)} />
              </td>
              <td className="column-tags">
                <div className="table-tags">
                  {pick(tagSets, i)
                    .slice(0, 2)
                    .map((length, j) => (
                      <SkeletonChip key={j} length={length} />
                    ))}
                </div>
              </td>
              <td className="column-added">
                <SkeletonText length={10} />
              </td>
              <td className="column-actions" />
            </tr>
          ))}
        </tbody>
      </table>
    );
  return (
    <div
      className="bookmark-grid loading-grid"
      data-size={size}
      data-hide={hide}
      role="status"
      aria-label={copy.loading}
      aria-busy="true"
    >
      {Array.from({ length: limits.loadingCards }, (_, i) => (
        <article
          className="bookmark-card loading-card"
          key={i}
          aria-hidden="true"
        >
          <div className="card-cover skeleton" />
          <div className="card-body">
            <div className="card-heading">
              <h2 className="site-title">
                <SkeletonText length={pick(titles, i)} />
              </h2>
              <div className="card-domain">
                <SkeletonText length={pick(domains, i)} />
              </div>
            </div>
            <div className="card-tags">
              {pick(tagSets, i).map((length, j) => (
                <SkeletonChip key={j} length={length} />
              ))}
            </div>
            <div className="visual-metadata">
              <div className="color-palette">
                <span className="color-filter">
                  <span className="color-swatch skeleton" />
                </span>
                <span className="color-filter">
                  <span className="color-swatch skeleton" />
                </span>
              </div>
            </div>
            <div className="card-footer">
              <span className="card-date">
                <SkeletonText length={10} />
              </span>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
