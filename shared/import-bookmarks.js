import { siteTypes } from "./classification.js";
import { previewImageUrl } from "./preview-image.js";
import { z } from "zod";
const sourceEntrySchema = z.object({
  sourceId: z.string().max(100).optional(),
  collectionId: z.string().max(100).nullable().optional(),
  collection: z.string().max(1000).nullable().optional(),
  createdAt: z.number().int().positive().optional(),
  promoted: z.boolean().optional(),
  migrationReview: z.boolean().optional(),
  promotedTo: z
    .object({
      category: z.string().max(40).optional(),
      industry: z.string().max(40).optional(),
    })
    .optional(),
});
export const importRowSchema = z.object({
  url: z.string().min(1).max(2048),
  title: z.string().max(250).optional(),
  captureUrl: z.string().max(2048).optional(),
  tags: z.array(z.string().max(40)).max(12).optional(),
  // Older exports mark archived sites; the library has no archive, so they
  // come in as ordinary sites.
  archived: z.boolean().optional(),
  siteType: z.enum(siteTypes).nullable().optional(),
  siteTypeLocked: z.boolean().optional(),
  industryLocked: z.boolean().optional(),
  tagsLocked: z.boolean().optional(),
  ogImage: z.string().max(8192).nullable().optional(),
  sourceEntries: z.array(sourceEntrySchema).max(100).optional(),
  createdAt: z.number().int().positive().max(8640000000000000).optional(),
  sourceId: z.string().max(100).optional(),
  collectionId: z.string().max(100).optional(),
  collection: z.string().trim().min(1).max(1000).optional(),
});
export function sourceMetadata(row, current) {
  const sources = [...(current?.sources ?? [])];
  const incoming =
    row.sourceEntries ??
    (row.sourceId || row.collection
      ? [
          {
            sourceId: row.sourceId,
            collectionId: row.collectionId,
            collection: row.collection,
            createdAt: row.createdAt,
          },
        ]
      : []);
  for (const entry of incoming) {
    const index = sources.findIndex((s) =>
      entry.sourceId
        ? s.sourceId === entry.sourceId
        : !s.sourceId && s.collection === entry.collection,
    );
    if (index >= 0) sources[index] = { ...sources[index], ...entry };
    else sources.push(entry);
  }
  const timestamps = sources.map((s) => s.createdAt).filter(Number.isFinite);
  return {
    ...(!current
      ? {
          ...(row.siteType !== undefined ? { site_type: row.siteType } : {}),
          ...(row.siteTypeLocked !== undefined
            ? { site_type_locked: Number(row.siteTypeLocked) }
            : {}),
          ...(row.industryLocked !== undefined
            ? { industry_locked: Number(row.industryLocked) }
            : {}),
          ...(row.tagsLocked !== undefined
            ? { tags_locked: Number(row.tagsLocked) }
            : {}),
        }
      : {}),
    ...(row.ogImage !== undefined
      ? { og_image_url: previewImageUrl(row.ogImage, row.url) }
      : {}),
    ...(row.createdAt !== undefined
      ? {
          created_at: timestamps.length
            ? Math.min(...timestamps)
            : row.createdAt,
        }
      : {}),
    ...(row.sourceId !== undefined && !current?.source_id
      ? { source_id: row.sourceId }
      : {}),
    ...(row.collectionId !== undefined && !current?.source_collection_id
      ? { source_collection_id: row.collectionId }
      : {}),
    ...(row.collection !== undefined && !current?.source_collection
      ? { source_collection: row.collection }
      : {}),
    ...(sources.length ? { sources_json: JSON.stringify(sources) } : {}),
  };
}
export function exportSource(bookmark) {
  return {
    createdAt: bookmark.created_at,
    siteType: bookmark.site_type ?? null,
    siteTypeLocked: !!bookmark.site_type_locked,
    industryLocked: !!bookmark.industry_locked,
    tagsLocked: !!bookmark.tags_locked,
    ...(bookmark.og_image_url ? { ogImage: bookmark.og_image_url } : {}),
    sourceEntries: bookmark.sources ?? [],
    ...(bookmark.source_id ? { sourceId: bookmark.source_id } : {}),
    ...(bookmark.source_collection_id
      ? { collectionId: bookmark.source_collection_id }
      : {}),
    ...(bookmark.source_collection
      ? { collection: bookmark.source_collection }
      : {}),
  };
}
