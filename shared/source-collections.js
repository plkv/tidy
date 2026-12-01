import { isParked } from "./classification-rules.js";
export function sourceCollections(bookmark) {
  return [
    ...new Set(
      [
        bookmark.source_collection,
        ...(bookmark.sources ?? []).map((s) => s.collection),
      ].filter(Boolean),
    ),
  ];
}

export function visibleSourceCollections(bookmark) {
  const sources = bookmark.sources ?? [];
  const visible = sources
    .filter((s) => !s.promoted && !s.migrationReview)
    .map((s) => s.collection)
    .filter(Boolean);
  if (
    bookmark.source_collection &&
    !sources.some((s) => s.collection === bookmark.source_collection)
  )
    visible.push(bookmark.source_collection);
  return [...new Set(visible)];
}

export function needsClassificationReview(bookmark) {
  // A parked domain is unavailable, not waiting for a category.
  if (isParked(bookmark)) return false;
  return (
    !!bookmark.tag_error?.startsWith("Classification needs review") ||
    (bookmark.sources ?? []).some((source) => source.migrationReview)
  );
}

export function resolveSourceReviews(sources, facets) {
  return sources.map((entry) => {
    if (!entry.migrationReview || !facets.category) return entry;
    const { migrationReview, ...source } = entry;
    const industry = facets.industry ?? facets.industries?.[0];
    return {
      ...source,
      promoted: true,
      promotedTo: {
        ...source.promotedTo,
        ...(facets.category ? { category: facets.category } : {}),
        ...(industry ? { industry } : {}),
      },
    };
  });
}
