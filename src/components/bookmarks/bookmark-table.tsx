import { Cover } from "./bookmark-cover";
import { SelectBox, SiteActions } from "./bookmark-card";
import { Button } from "../ui/button";
import { Tip } from "../ui/tooltip";
import { Icon } from "../ui/icon";
import * as Menu from "../ui/menu";
import { TagIcon } from "../../lib/tag-icons";
import { copy } from "../../content";
import type { Bookmark } from "../../types";
import { date, hostname } from "../../lib/utils";
import {
  categoryLabel,
  industryLabel,
} from "../../../shared/classification.js";
import { isIndustry } from "../../../shared/tags.js";

type Props = {
  bookmarks: Bookmark[];
  chosen: Set<string>;
  selecting: boolean;
  busy: (bookmark: Bookmark) => boolean;
  onSelect: (id: string, range: boolean) => void;
  onDetails: (id: string) => void;
  onDelete: (bookmark: Bookmark) => void;
  onTopic: (topic: string) => void;
  onType: (type: string) => void;
  // The order of the list, shared with the sort menu above it.
  sort: string;
  onSort: (sort: string) => void;
  // Every shown site is chosen; the header box chooses all or none.
  allChosen: boolean;
  onChooseAll: () => void;
  // A shared selection: rows open their site and offer no changes.
  shared?: boolean;
};

// A column heading that orders the list by it. The chevron shows on the
// column in use: down for newest first and Z to A, up for A to Z and oldest
// first.
function SortHeading({
  label,
  active,
  descending = false,
  onSort,
}: {
  label: string;
  active: boolean;
  descending?: boolean;
  onSort: () => void;
}) {
  return (
    <button
      type="button"
      className="table-sort"
      data-active={active || undefined}
      data-descending={(active && descending) || undefined}
      onClick={onSort}
    >
      {label}
      {active && <Icon name="chevron-down" size="small" />}
    </button>
  );
}

// The library as rows: a small picture, the name and address, category,
// tags and date. The picture and name open the site, a click elsewhere opens
// its details; with sites chosen a click chooses.
export function BookmarkTable({
  bookmarks,
  chosen,
  selecting,
  busy,
  onSelect,
  onDetails,
  onDelete,
  onTopic,
  onType,
  sort,
  onSort,
  allChosen,
  onChooseAll,
  shared = false,
}: Props) {
  // A column is in use in either direction; a click on it turns it round.
  const by = (column: string) => sort === column || sort === `${column}-desc`;
  const ariaSort = (active: boolean, descending = false) =>
    active ? (descending ? "descending" : "ascending") : undefined;
  return (
    <table className="bookmark-table" data-selecting={selecting || undefined}>
      <thead>
        <tr>
          <th
            className="column-site"
            aria-sort={ariaSort(by("name"), sort === "name-desc")}
          >
            {!shared && (
              <span className="row-select">
                <SelectBox
                  checked={allChosen}
                  label={allChosen ? copy.deselectAll : copy.selectAll}
                  onToggle={onChooseAll}
                />
              </span>
            )}
            <div className="table-heading-site">
              <span className="table-thumb-slot" />
              <SortHeading
                label={copy.columnSite}
                active={by("name")}
                descending={sort === "name-desc"}
                onSort={() => onSort(sort === "name" ? "name-desc" : "name")}
              />
            </div>
          </th>
          <th
            className="column-category"
            aria-sort={ariaSort(by("category"), sort === "category-desc")}
          >
            <SortHeading
              label={copy.columnCategory}
              active={by("category")}
              descending={sort === "category-desc"}
              onSort={() =>
                onSort(sort === "category" ? "category-desc" : "category")
              }
            />
          </th>
          <th className="column-tags">{copy.columnTags}</th>
          <th
            className="column-added"
            aria-sort={ariaSort(
              sort === "newest" || sort === "oldest",
              sort === "newest",
            )}
          >
            <SortHeading
              label={copy.columnAdded}
              active={sort === "newest" || sort === "oldest"}
              descending={sort === "newest"}
              onSort={() => onSort(sort === "newest" ? "oldest" : "newest")}
            />
          </th>
          {!shared && (
            <th className="column-actions">
              <span className="sr-only">{copy.actions}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {bookmarks.map((bookmark) => {
          const tags = [
            ...bookmark.tags.filter((t) => isIndustry(t)),
            ...bookmark.tags.filter((t) => !isIndustry(t)),
          ];
          return (
            <tr
              key={bookmark.id}
              data-selected={chosen.has(bookmark.id) || undefined}
              onClick={(event) => {
                // Menus open in a portal, and their clicks reach the row too.
                const target = event.target as HTMLElement;
                if (!event.currentTarget.contains(target)) return;
                if (target.closest("button, a") || shared) return;
                if (selecting) onSelect(bookmark.id, event.shiftKey);
                else onDetails(bookmark.id);
              }}
            >
              <td className="column-site">
                {/* The box to choose the row sits in the page margin beside
                    the row, so the row keeps no empty column for it. */}
                {!shared && (
                  <span className="row-select">
                    <SelectBox
                      checked={chosen.has(bookmark.id)}
                      label={copy.select(bookmark.title)}
                      onToggle={(range) => onSelect(bookmark.id, range)}
                    />
                  </span>
                )}
                <div className="table-site">
                  <span className="table-thumb-slot">
                    <a
                      className="table-thumb"
                      href={bookmark.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      tabIndex={-1}
                      aria-hidden="true"
                    >
                      <Cover bookmark={bookmark} />
                    </a>
                  </span>
                  <div className="table-names">
                    {/* The name opens the site; the rest of the row opens
                        its details. */}
                    <a
                      className="table-title"
                      href={bookmark.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {bookmark.title}
                    </a>
                    <span className="table-domain">
                      {hostname(bookmark.url)}
                    </span>
                  </div>
                </div>
              </td>
              <td className="column-category">
                {bookmark.site_type && (
                  <button
                    type="button"
                    className="table-link"
                    onClick={() => onType(bookmark.site_type!)}
                  >
                    {categoryLabel(bookmark.site_type)}
                  </button>
                )}
              </td>
              <td className="column-tags">
                <div className="table-tags">
                  {tags.map((t) => (
                    <button
                      key={t.tag}
                      type="button"
                      className="tag tag-with-icon"
                      onClick={() => onTopic(t.tag)}
                    >
                      <TagIcon tag={t.tag} />
                      {industryLabel(t.tag)}
                    </button>
                  ))}
                </div>
              </td>
              <td className="column-added">{date(bookmark.created_at)}</td>
              {!shared && (
                <td className="column-actions">
                  <SiteActions
                    bookmark={bookmark}
                    busy={busy(bookmark)}
                    variant="ghost"
                    buttonClassName="table-menu"
                    onDetails={onDetails}
                    onDelete={onDelete}
                  />
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
