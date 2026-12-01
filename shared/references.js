import { isUnavailable } from "./classification-rules.js";
import {
  sourceCollections,
  needsClassificationReview,
} from "./source-collections.js";
import { canonicalFontName } from "./font-names.js";
import { siteTypeLabels, industryLabel } from "./classification.js";
import { previewImagePath } from "./preview-path.js";
const iso = (value) => (value ? new Date(value).toISOString() : null);
export function referenceView(bookmark, { includeContent = false } = {}) {
  const screenshot = bookmark.screenshot
    ? {
        url: `/screenshots/${bookmark.screenshot}`,
        kind: "rendered-homepage",
        capturedAt: iso(bookmark.screenshot_at),
      }
    : null;
  const og = bookmark.og_image_url
    ? { url: previewImagePath(bookmark), kind: "og-preview" }
    : null;
  return {
    id: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    homepageUrl: bookmark.capture_url,
    description: bookmark.description,
    category: bookmark.site_type
      ? {
          id: bookmark.site_type,
          label: siteTypeLabels[bookmark.site_type] ?? bookmark.site_type,
          locked: !!(bookmark.tags_locked || bookmark.site_type_locked),
        }
      : null,
    industries: bookmark.tags.map((t) => ({
      id: t.tag,
      label: industryLabel(t.tag),
      source: t.source,
    })),
    typography: {
      fonts: bookmark.fonts ?? [],
      source: bookmark.fonts_locked ? "manual" : "rendered",
      detectedFonts: bookmark.detected_fonts ?? bookmark.fonts ?? [],
    },
    palette: {
      colors: bookmark.colors ?? [],
      method: "page-css",
      dominanceVerified: false,
    },
    stacks: sourceCollections(bookmark),
    sources: bookmark.sources,
    addedAt: iso(bookmark.created_at),
    availability: {
      status: bookmark.health,
      checkedAt: iso(bookmark.checked_at),
    },
    classification: {
      status:
        needsClassificationReview(bookmark) || bookmark.tag_error
          ? "needs-review"
          : bookmark.tags_locked
            ? "curated"
            : bookmark.tagged_at
              ? "automatic"
              : "pending",
      reviewNote:
        bookmark.tag_error ??
        ((bookmark.sources ?? []).some((source) => source.migrationReview)
          ? "Source collection requires review"
          : null),
    },
    images: {
      primary: screenshot ? "screenshot" : og ? "og" : null,
      screenshot,
      og,
    },
    ...(includeContent
      ? {
          pageText: { text: bookmark.content ?? "", trusted: false },
          maintenance: {
            nextCaptureAt: iso(bookmark.next_screenshot_at),
            nextCheckAt: iso(bookmark.next_check_at),
          },
        }
      : {}),
  };
}
export function searchReferences(bookmarks, params) {
  const get = (name) =>
    params instanceof URLSearchParams ? params.get(name) : params[name];
  const list = (name) =>
    String(get(name) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  const query = String(get("q") ?? "")
      .trim()
      .toLowerCase(),
    terms = query.split(/\s+/).filter(Boolean);
  const industries = list("industry"),
    fonts = list("font").map((f) => canonicalFontName(f).toLowerCase()),
    colors = list("color").map((c) => c.toLowerCase());
  const category = get("category"),
    stack = get("stack"),
    health = get("health");
  const limit = Math.min(
      50,
      Math.max(1, Math.floor(Number(get("limit")) || 12)),
    ),
    offset = Math.max(0, Math.floor(Number(get("offset")) || 0));
  const matches = bookmarks
    .filter(
      (b) =>
        b.archived_at === null &&
        (!category || b.site_type === category) &&
        (!stack || sourceCollections(b).includes(stack)) &&
        (!health || b.health === health) &&
        industries.every((v) => b.tags.some((t) => t.tag === v)) &&
        fonts.every((v) =>
          (b.fonts ?? []).some((f) => canonicalFontName(f).toLowerCase() === v),
        ) &&
        colors.every((v) =>
          (b.colors ?? []).some((c) => c.hex.toLowerCase() === v),
        ) &&
        terms.every((term) =>
          [
            b.title,
            b.url,
            b.description,
            b.site_type,
            ...sourceCollections(b),
            ...(b.fonts ?? []),
            ...b.tags.map((t) => t.tag),
          ]
            .join(" ")
            .toLowerCase()
            .includes(term),
        ),
    )
    .sort(
      (a, b) =>
        Number(isUnavailable(a)) - Number(isUnavailable(b)) ||
        b.created_at - a.created_at,
    );
  return {
    total: matches.length,
    limit,
    offset,
    nextOffset: offset + limit < matches.length ? offset + limit : null,
    items: matches.slice(offset, offset + limit).map((b) => referenceView(b)),
  };
}
