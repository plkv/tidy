import { needsClassificationReview } from "../../../shared/source-collections.js";
import {
  hasProblem,
  problemKind,
  siteFix,
} from "../../../shared/problems.js";
import { openInTidy } from "../../lib/tidy";
import { useEffect, useId, useRef, useState } from "react";
import { canonicalFontNames } from "../../../shared/font-names.js";
import {
  topicVocabulary,
  industryLabel,
  categoryLabel,
  categoryNames,
} from "../../../shared/classification.js";
import * as Dialog from "../ui/dialog";
import { ChipPicker } from "../ui/chip-picker";
import { Button } from "../ui/button";
import { Tip } from "../ui/tooltip";
import { Input } from "../ui/input";
import { Icon } from "../ui/icon";
import { copy } from "../../content";
import { limits } from "../../config";
import { api, date } from "../../lib/utils";
import type { Bookmark, LibrarySettings, Notice } from "../../types";
import { Cover } from "./bookmark-cover";
import { Status } from "./status-badge";
import { isParked } from "../../../shared/classification-rules.js";
import { VisualMetadata } from "./visual-metadata";
import { normalizeTag, splitTags } from "../../../shared/tags.js";
export function Details({
  bookmark,
  close,
  reload,
  notify,
  fontOptions = [],
  labelOptions = [],
  industryOptions = topicVocabulary,
  categoryOptions = categoryNames(),
  settings,
}: {
  settings?: LibrarySettings;
  bookmark: Bookmark;
  close: () => void;
  reload: () => Promise<void>;
  notify: (notice: Notice) => void;
  fontOptions?: string[];
  labelOptions?: string[];
  industryOptions?: string[];
  categoryOptions?: string[];
}) {
  const formId = useId();
  const split = splitTags(bookmark.tags);
  const [tags, setTags] = useState(split.industries),
    [labels, setLabels] = useState(split.labels),
    [siteType, setSiteType] = useState(bookmark.site_type ?? ""),
    [pageType, setPageType] = useState(bookmark.page_type ?? ""),
    [fonts, setFonts] = useState(bookmark.fonts ?? []),
    [address, setAddress] = useState(bookmark.url),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [addressError, setAddressError] = useState("");
  const addressField = useRef<HTMLInputElement>(null);
  const review = needsClassificationReview(bookmark);
  const currentTags = split.industries.join(","),
    currentLabels = split.labels.join(","),
    currentFonts = (bookmark.fonts ?? []).join(",");
  useEffect(() => {
    if (!dirty) {
      setTags(split.industries);
      setLabels(split.labels);
      setFonts(bookmark.fonts ?? []);
      setSiteType(bookmark.site_type ?? "");
      setPageType(bookmark.page_type ?? "");
      setAddress(bookmark.url);
    }
  }, [
    currentTags,
    currentLabels,
    currentFonts,
    bookmark.site_type,
    bookmark.page_type,
    bookmark.url,
    dirty,
  ]);
  async function action(name: string) {
    setBusy(name);
    setError("");
    try {
      await api(`/api/bookmarks/${bookmark.id}/${name}`, {
        method: "POST",
        body: "{}",
      });
      await reload();
      notify({ text: copy.jobQueued });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError("");
    setAddressError("");
    try {
      const patch: Record<string, unknown> = {};
      if (review && !dirty) {
        patch.siteType = siteType || null;
        patch.tags = tags;
      }
      if (address.trim() !== bookmark.url) patch.url = address.trim();
      if (siteType !== (bookmark.site_type ?? ""))
        patch.siteType = siteType || null;
      if (tags.join(",") !== currentTags) patch.tags = tags;
      if (labels.join(",") !== currentLabels) patch.labels = labels;
      if (fonts.join(",") !== currentFonts)
        patch.fonts = canonicalFontNames(fonts);
      await api(`/api/bookmarks/${bookmark.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setDirty(false);
      await reload();
      notify({ text: copy.updated });
    } catch (e) {
      const failure = e as Error & { field?: string };
      // A refused address is shown under its field, which is scrolled into
      // view: the form below it can be long.
      if (failure.field === "url") {
        setAddressError(failure.message);
        addressField.current?.focus();
        addressField.current?.scrollIntoView({ block: "center" });
      } else setError(failure.message);
    } finally {
      setBusy("");
    }
  }
  const running = (type: string) =>
    bookmark.jobs.some(
      (j) =>
        j.type === type && (j.status === "queued" || j.status === "running"),
    );
  const change =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setDirty(true);
    };
  const allFonts = canonicalFontNames([
    ...fontOptions,
    ...(bookmark.detected_fonts ?? []),
    ...(bookmark.fonts ?? []),
  ]).sort((a, b) => a.localeCompare(b));
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content
          className="detail-dialog"
          // The dialog itself takes the focus on opening: on the close button
          // its hint would show and catch the first Escape.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <div className="detail-heading">
            <div>
              <Dialog.Title>{bookmark.title}</Dialog.Title>
              <Dialog.Description className="sr-only">
                {copy.description}
              </Dialog.Description>
            </div>
            <Tip label={copy.close}>
              <Dialog.Close asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={copy.close}
                  disabled={!!busy}
                >
                  <Icon name="close" />
                </Button>
              </Dialog.Close>
            </Tip>
          </div>
          <div className="detail-scroll">
            <div className="detail-body">
              <a
                className="detail-cover"
                href={bookmark.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${copy.open}: ${bookmark.title}`}
              >
                <Cover bookmark={bookmark} large />
              </a>
              {/* The saved site or page; its screenshot is taken there. */}
              <div className="detail-address">
                <label className="field-label" htmlFor="site-address">
                  {copy.address}
                </label>
                <Input
                  ref={addressField}
                  id="site-address"
                  form={formId}
                  type="url"
                  value={address}
                  onChange={(e) => {
                    setAddressError("");
                    change(setAddress)(e.target.value);
                  }}
                  required
                  maxLength={limits.urlLength}
                  aria-invalid={addressError ? true : undefined}
                  aria-describedby={addressError ? `${formId}-address` : undefined}
                />
                {addressError && (
                  <p
                    id={`${formId}-address`}
                    role="alert"
                    className="error-message"
                  >
                    {addressError}
                  </p>
                )}
              </div>
              <Status health={bookmark.health} parked={isParked(bookmark)} />
              <form id={formId} onSubmit={save} className="detail-form">
                <ChipPicker
                  label={copy.siteType}
                  value={siteType ? [siteType] : []}
                  options={categoryOptions.map((value) => ({
                    value,
                    label: categoryLabel(value),
                  }))}
                  maximum={1}
                  allowCreate
                  normalize={normalizeTag}
                  onChange={(values) => change(setSiteType)(values[0] ?? "")}
                />
                <ChipPicker
                  label={copy.topics}
                  value={tags}
                  options={industryOptions.map((value) => ({
                    value,
                    label: industryLabel(value),
                  }))}
                  maximum={limits.topics}
                  allowCreate
                  icons
                  normalize={normalizeTag}
                  onChange={change(setTags)}
                />
                <ChipPicker
                  label={copy.tags}
                  value={labels}
                  options={[...new Set([...labelOptions, ...split.labels])]
                    .filter((value) => !industryOptions.includes(value))
                    .sort((a, b) => a.localeCompare(b))
                    .map((value) => ({ value, label: value }))}
                  maximum={limits.labels}
                  allowCreate
                  icons
                  normalize={normalizeTag}
                  onChange={change(setLabels)}
                />
                <ChipPicker
                  label={copy.fonts}
                  value={fonts}
                  options={allFonts.map((value) => ({ value, label: value }))}
                  maximum={limits.fonts}
                  allowCreate
                  onChange={change(setFonts)}
                />
                {!!bookmark.colors?.length && (
                  <div className="chip-field">
                    <span className="field-label">{copy.colors}</span>
                    <VisualMetadata bookmark={bookmark} />
                  </div>
                )}
                <section className="detail-maintenance">
                  <h3 className="field-label">{copy.maintenance}</h3>
                  <div className="detail-maintenance-body">
                    <dl className="schedule">
                      {(
                        [
                          [copy.captured, date(bookmark.screenshot_at)],
                          [
                            copy.nextCapture,
                            settings?.recapture === "manual"
                              ? copy.onRequest
                              : date(bookmark.next_screenshot_at),
                          ],
                          [copy.checked, date(bookmark.checked_at)],
                          [
                            copy.nextCheck,
                            settings?.healthChecks === "off"
                              ? copy.off
                              : date(bookmark.next_check_at),
                          ],
                        ] as const
                      ).map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="maintenance-actions">
                      {/* Where the cloud is refused, the owner's own browser
                          takes the picture with Tidy. */}
                      {siteFix(bookmark) === "tidy" ? (
                        <Button
                          variant="outline"
                          onClick={() => openInTidy(bookmark.capture_url)}
                        >
                          {copy.openInTidy}
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          disabled={!!busy || running("capture")}
                          onClick={() => action("capture")}
                        >
                          {running("capture") ? copy.processing : copy.refresh}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        disabled={!!busy || running("health")}
                        onClick={() => action("check")}
                      >
                        {copy.check}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={!!busy || running("tag")}
                        onClick={() => action("tag")}
                      >
                        {running("tag") ? copy.tagging : copy.retag}
                      </Button>
                    </div>
                    {/* What stands in the way, by the name the cover's badge
                        uses, and what to do about it; a tagging note
                        follows when there is one of its own. */}
                    {[
                      hasProblem(bookmark) &&
                        `${copy.problemKinds[problemKind(bookmark) as keyof typeof copy.problemKinds]}. ${copy.problemHints[problemKind(bookmark) as keyof typeof copy.problemHints]}`,
                      !isParked(bookmark) && bookmark.tag_error,
                    ]
                      .filter(Boolean)
                      .map((text, i) => (
                        <p className="field-note" key={i}>
                          {text}
                        </p>
                      ))}
                  </div>
                </section>
              </form>
            </div>
          </div>
          <div className="detail-footer">
            {/* Beside the buttons, so a failed save is seen however far the
                form is scrolled. */}
            {error && (
              <p role="alert" className="error-message detail-footer-error">
                {error}
              </p>
            )}
            {/* Closing without saving drops the changes. */}
            <Dialog.Close asChild>
              <Button variant="outline" disabled={busy === "save"}>
                {copy.cancel}
              </Button>
            </Dialog.Close>
            <Button
              form={formId}
              type="submit"
              disabled={!!busy || (!dirty && (!review || !siteType))}
            >
              {busy === "save"
                ? copy.saving
                : review && !dirty
                  ? copy.confirmTags
                  : copy.save}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
