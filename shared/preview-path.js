export function previewImagePath(bookmark, { discover = false } = {}) {
  const source = bookmark.og_image_url || (discover ? bookmark.url : null);
  if (!source) return null;
  let hash = 2166136261;
  for (const ch of source) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return `/api/bookmarks/${bookmark.id}/preview?v=${(hash >>> 0).toString(36)}`;
}
export const previewLimits = {
  maxBytes: 3000000,
  timeout: 12000,
  foregroundTimeout: 1200,
  dnsTimeout: 4000,
  redirects: 5,
  maxHtmlBytes: 1000000,
  repairConcurrency: 3,
  metadataCandidates: 3,
  retryDelay: 30000,
  maxRetries: 3,
  // A picture that has not arrived by then counts as failed.
  loadTimeout: 15000,
};
export function imageContentType(value) {
  const type = String(value ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return /^image\/(?:jpeg|png|webp|gif|avif|svg\+xml|x-icon|vnd.microsoft.icon)$/.test(
    type,
  )
    ? type
    : null;
}
