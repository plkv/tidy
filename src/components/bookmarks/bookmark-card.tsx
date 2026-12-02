import { needsClassificationReview } from "../../../shared/source-collections.js";
import { Icon } from "../ui/icon";
import { Cover } from "./bookmark-cover";
import { isParked } from "../../../shared/classification-rules.js";
import { siteFix } from "../../../shared/problems.js";
import { Button } from "../ui/button";
import { Tip } from "../ui/tooltip";
import { Tag } from "../ui/tag";
import { TagIcon } from "../../lib/tag-icons";
import * as Menu from "../ui/menu";
import { copy } from "../../content";
import { limits } from "../../config";
import type { Bookmark } from "../../types";
import { date, hostname } from "../../lib/utils";
import {
  categoryLabel,
  industryLabel,
} from "../../../shared/classification.js";
import { VisualMetadata, FontTags } from "./visual-metadata";
import { isIndustry } from "../../../shared/tags.js";

type Props = {
  bookmark: Bookmark;
  onDetails: (id: string) => void;
  onFont: (font: string) => void;
  onColor: (hex: string) => void;
  onTopic: (topic: string) => void;
  onType: (type: string) => void;
  onReview: () => void;
  onRefresh: (bookmark: Bookmark) => void;
  onOpenInTidy: (bookmark: Bookmark) => void;
  onDelete: (bookmark: Bookmark) => void;
  refreshing: boolean;
  busy: boolean;
  // Group selection: the box shows on hover, and on every card once one is
  // chosen; then a click on a card chooses it too.
  selected: boolean;
  selecting: boolean;
  onSelect: (id: string, range: boolean) => void;
  // A shared selection: the card opens the site and offers no changes.
  shared?: boolean;
};
export function BookmarkCard({
  bookmark,
  onDetails,
  onFont,
  onColor,
  onTopic,
  onType,
  onReview,
  onRefresh,
  onOpenInTidy,
  onDelete,
  refreshing,
  busy,
  selected,
  selecting,
  onSelect,
  shared = false,
}: Props) {
  const capturing = bookmark.jobs.some(
    (job) =>
      job.type === "capture" &&
      (job.status === "queued" || job.status === "running"),
  );
  // What the button beside the menu can do: the cloud takes a new picture,
  // only the owner's browser gets through (Tidy), or nothing can help.
  const fix = siteFix(bookmark);
  const refreshLabel = refreshing
    ? copy.refreshing
    : capturing
      ? copy.processing
      : copy.refreshSite;
  // Industries first, then the owner's own tags.
  const ordered = [
    ...bookmark.tags.filter((t) => isIndustry(t)),
    ...bookmark.tags.filter((t) => !isIndustry(t)),
  ];
  return (
    <article
      className="bookmark-card"
      aria-labelledby={`title-${bookmark.id}`}
      data-selected={selected || undefined}
      data-selecting={selecting || undefined}
    >
      {shared ? (
        <a
          className="card-hitarea"
          href={bookmark.url}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={-1}
          aria-hidden="true"
        />
      ) : (
        <button
          type="button"
          className="card-hitarea"
          disabled={busy}
          aria-label={`${copy.edit}: ${bookmark.title}`}
          onClick={(event) =>
            selecting
              ? onSelect(bookmark.id, event.shiftKey)
              : onDetails(bookmark.id)
          }
        />
      )}
      <div className="card-cover">
        {!shared && (
          <SelectBox
            checked={selected}
            label={copy.select(bookmark.title)}
            onToggle={(range) => onSelect(bookmark.id, range)}
          />
        )}
        <a
          className="card-cover-link"
          href={bookmark.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${copy.open}: ${bookmark.title}`}
        >
          <Cover bookmark={bookmark} />
        </a>
        {!shared && (
          <div className="card-actions" data-active={refreshing || undefined}>
            {fix === "tidy" && (
              <Button
                variant="image"
                size="icon"
                className="card-icon-button"
                aria-label={`${copy.openInTidy}: ${bookmark.title}`}
                tip={copy.openInTidy}
                onClick={() => onOpenInTidy(bookmark)}
              >
                <Icon name="open-site" />
              </Button>
            )}
            {fix === "refresh" && (
              <Button
                variant="image"
                size="icon"
                className="card-icon-button"
                aria-label={`${refreshLabel}: ${bookmark.title}`}
                tip={refreshLabel}
                data-spinning={refreshing || capturing || undefined}
                disabled={busy || refreshing || capturing}
                onClick={() => onRefresh(bookmark)}
              >
                <Icon name="refresh" />
              </Button>
            )}
            <SiteActions
              bookmark={bookmark}
              busy={busy}
              variant="image"
              buttonClassName="card-icon-button"
              onDetails={onDetails}
              onDelete={onDelete}
            />
          </div>
        )}
      </div>
      <div className="card-body">
        <div className="card-heading">
          <h2 className="site-title" id={`title-${bookmark.id}`}>
            {bookmark.title}
          </h2>
          <div className="card-domain">{hostname(bookmark.url)}</div>
        </div>
        <div className="card-tags">
          {!shared && needsClassificationReview(bookmark) && (
            <Tag className="tag-placeholder tag-review" onClick={onReview}>
              {copy.taggingPaused}
            </Tag>
          )}
          {bookmark.site_type && (
            <Tag
              className="tag-type"
              onClick={() => onType(bookmark.site_type!)}
            >
              {categoryLabel(bookmark.site_type)}
            </Tag>
          )}
          {ordered.slice(0, limits.visibleTopics).map((topic) => (
            <Tag
              key={industryLabel(topic.tag)}
              className="tag-with-icon"
              onClick={() => onTopic(topic.tag)}
            >
              <TagIcon tag={topic.tag} />
              {industryLabel(topic.tag)}
            </Tag>
          ))}
          {bookmark.tags.length > limits.visibleTopics &&
            (shared ? (
              <span className="tag">
                +{bookmark.tags.length - limits.visibleTopics}
              </span>
            ) : (
              <Tag onClick={() => onDetails(bookmark.id)}>
                +{bookmark.tags.length - limits.visibleTopics}
              </Tag>
            ))}
          {!shared &&
            !needsClassificationReview(bookmark) &&
            !isParked(bookmark) &&
            !bookmark.tags.length &&
            !bookmark.site_type && (
              <span className="tag tag-placeholder">
                {bookmark.jobs.some(
                  (job) =>
                    job.type === "tag" &&
                    (job.status === "queued" || job.status === "running"),
                )
                  ? copy.tagging
                  : bookmark.tag_error
                    ? copy.taggingPaused
                    : copy.noTags}
              </span>
            )}
          <FontTags
            fonts={bookmark.fonts ?? []}
            onFont={onFont}
            className="tag-font"
          />
        </div>
        <VisualMetadata bookmark={bookmark} onFont={onFont} onColor={onColor} />
        <div className="card-footer">
          <span className="card-date">{date(bookmark.created_at)}</span>
        </div>
      </div>
    </article>
  );
}

// The box that chooses a site for group actions; Shift chooses every site
// between the last choice and this one.
export function SelectBox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: (range: boolean) => void;
}) {
  return (
    <Tip label={copy.selectHint}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        className="select-box"
        onClick={(event) => {
          event.stopPropagation();
          onToggle(event.shiftKey);
        }}
      >
        <span className="select-box-mark">
          {checked && <Icon name="check" size="small" />}
        </span>
      </button>
    </Tip>
  );
}

// One site's actions: with a mouse they stand in a row of icons; on a touch
// screen (and in narrow list rows) they fold into the … menu.
export function SiteActions({
  bookmark,
  busy,
  variant,
  buttonClassName,
  onDetails,
  onDelete,
}: {
  bookmark: Bookmark;
  busy: boolean;
  variant: "image" | "ghost";
  buttonClassName: string;
  onDetails: (id: string) => void;
  onDelete: (bookmark: Bookmark) => void;
}) {
  const size = variant === "image" ? "icon" : "icon-sm";
  return (
    <>
      <span className="site-buttons">
        <Button
          variant={variant}
          size={size}
          className={buttonClassName}
          aria-label={`${copy.edit}: ${bookmark.title}`}
          tip={copy.edit}
          disabled={busy}
          onClick={() => onDetails(bookmark.id)}
        >
          <Icon name="edit" />
        </Button>
        <Button
          variant={variant}
          size={size}
          className={buttonClassName}
          aria-label={`${copy.deleteSite}: ${bookmark.title}`}
          tip={copy.deleteSite}
          disabled={busy}
          onClick={() => onDelete(bookmark)}
        >
          <Icon name="trash" />
        </Button>
      </span>
      <span className="site-menu">
        <Menu.Root>
          <Tip label={copy.actions}>
            <Menu.Trigger asChild>
              <Button
                variant={variant}
                size={size}
                className={buttonClassName}
                aria-label={`${copy.actions}: ${bookmark.title}`}
              >
                <Icon name="more" />
              </Button>
            </Menu.Trigger>
          </Tip>
          <Menu.Portal>
            <Menu.Content align="end">
              <SiteMenuItems
                bookmark={bookmark}
                busy={busy}
                onDetails={onDetails}
                onDelete={onDelete}
              />
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </span>
    </>
  );
}

// One site's actions in the … menu, the same on a card and in a table row.
export function SiteMenuItems({
  bookmark,
  busy,
  onDetails,
  onDelete,
}: {
  bookmark: Bookmark;
  busy: boolean;
  onDetails: (id: string) => void;
  onDelete: (bookmark: Bookmark) => void;
}) {
  return (
    <>
      <Menu.Item
        icon="edit"
        disabled={busy}
        onSelect={() => onDetails(bookmark.id)}
      >
        {copy.edit}
      </Menu.Item>
      <Menu.Item
        icon="trash"
        danger
        disabled={busy}
        onSelect={() => onDelete(bookmark)}
      >
        {copy.deleteSite}
      </Menu.Item>
    </>
  );
}
