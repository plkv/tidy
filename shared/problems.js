import { isParked, isUnavailable } from "./classification-rules.js";

// Why a saved site shows no screenshot of its own: it is gone, parked, or its
// last screenshot failed. The Unavailable view lists these sites and filters
// them by kind.
export const addressGonePattern =
  /could not be resolved|no longer exists|ERR_NAME_NOT_RESOLVED|ENOTFOUND/i;
export const addressGone = (error) =>
  addressGonePattern.test(String(error ?? ""));

export const problemKinds = [
  "gone",
  "parked",
  "blocked",
  "missing",
  "timeout",
  "server",
  "certificate",
  "other",
];

const capturePending = (bookmark) =>
  (bookmark.jobs ?? []).some(
    (job) =>
      job.type === "capture" && ["queued", "running"].includes(job.status),
  );

// A failed screenshot counts once the site has no picture of its own and no
// new attempt is on its way.
export const captureFailed = (bookmark) =>
  !bookmark.screenshot && !!bookmark.capture_error && !capturePending(bookmark);

export const hasProblem = (bookmark) =>
  isUnavailable(bookmark) || captureFailed(bookmark);

export function problemKind(bookmark) {
  if (isParked(bookmark)) return "parked";
  const dead = bookmark.health === "dead";
  const text = [dead ? bookmark.health_error : "", bookmark.capture_error]
    .filter(Boolean)
    .join(" ");
  const status = dead ? Number(bookmark.http_status) || 0 : 0;
  if (addressGone(text)) return "gone";
  if (/\bHTTP (?:401|403|429)\b|blocked/i.test(text) || [401, 403, 429].includes(status))
    return "blocked";
  if (/\bHTTP (?:404|410)\b/.test(text) || [404, 410].includes(status))
    return "missing";
  if (/timeout|timed out|empty loading screen/i.test(text)) return "timeout";
  if (/SSL|CERT_|certificate/i.test(text)) return "certificate";
  if (
    /\bHTTP (?:402|5\d\d)\b|ERR_HTTP_RESPONSE_CODE_FAILURE|ERR_CONNECTION/i.test(
      text,
    ) ||
    status >= 500
  )
    return "server";
  return "other";
}

// What helps a site with a problem: the cloud tries again ("refresh"), the
// owner opens it in their own browser with Tidy ("tidy"), or nothing does
// (the domain is gone or parked, the page is gone, the certificate is bad).
export function siteFix(bookmark) {
  if (!hasProblem(bookmark)) return "refresh";
  const kind = problemKind(bookmark);
  if (["blocked", "timeout", "server", "other"].includes(kind)) return "tidy";
  return "none";
}
