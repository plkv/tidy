import { isTrackingParameter } from "../shared/tracking-parameters.js";
import { addressGone } from "../shared/problems.js";
export { addressGone };
export function addMonths(timestamp, months) {
  const date = new Date(timestamp);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const end = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(day, end));
  return date.getTime();
}

export function normalizeUrl(value) {
  const input = String(value).trim();
  const url = new URL(
    /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`,
  );
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use a public HTTP or HTTPS address without a password.");
  }
  if (url.port && !["80", "443"].includes(url.port))
    throw new Error("Use a website on port 80 or 443.");
  if (!/^#(?:!?\/|page\/|v\d+\.)/.test(url.hash)) url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (isTrackingParameter(url, key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}

// A homepage can be saved as example.com and opened as www.example.com/en:
// the same site. For a home or language root address these are the
// addresses it may be saved under; any other page only matches itself.
const languageRoot = /^\/[a-z]{2}(?:[-_][a-z]{2,4})?\/?$/i;
export function homeAddresses(value) {
  const url = new URL(normalizeUrl(value));
  if (url.search || (url.pathname !== "/" && !languageRoot.test(url.pathname)))
    return [url.href];
  const bare = url.hostname.replace(/^www\./, "");
  const paths = new Set(["/", url.pathname, url.pathname.replace(/\/$/, "")]);
  const addresses = new Set([url.href]);
  for (const protocol of ["https:", "http:"])
    for (const host of [bare, `www.${bare}`])
      for (const path of paths)
        if (path) addresses.add(`${protocol}//${host}${path}`);
  return [...addresses];
}

export function cleanTags(tags) {
  return [
    ...new Set(
      tags
        .map((t) =>
          String(t)
            .normalize("NFKC")
            .trim()
            .toLowerCase()
            .replace(/^#/, "")
            .replace(/_/g, " ")
            .replace(/\s+/g, " "),
        )
        .filter(
          (t) => t.length > 0 && t.length <= 40 && !/[<>\x00-\x1f]/.test(t),
        ),
    ),
  ].slice(0, 12);
}

export function friendlyJobError(error) {
  const message = String(error?.message ?? error);
  if (
    /\x1b|Call log:|page\.(goto|screenshot)|browserContext|net::/.test(message)
  ) {
    if (/TIMED_OUT|Timeout|timeout/i.test(message))
      return "The screenshot timed out. Retry later.";
    if (/CERT_/i.test(message))
      return "The website certificate could not be verified. The previous screenshot was kept.";
    return "The website could not be opened for a screenshot. Retry later.";
  }
  return message.slice(0, 500);
}

// The name in the address no longer points anywhere: no DNS record.

export function healthOutcome(previous, code, now = Date.now(), error = null) {
  // An address with no DNS record is unavailable at once; it is checked again
  // in a week in case the name comes back.
  if (!code && addressGone(error))
    return {
      health: "dead",
      failure_count: Math.max(1, previous.failure_count ?? 0),
      next_check_at: now + 7 * 86400000,
    };
  if (code >= 200 && code < 400)
    return {
      health: "live",
      failure_count: 0,
      next_check_at: addMonths(now, 3),
    };
  if ([401, 403, 407, 429].includes(code)) {
    return {
      health: "blocked",
      failure_count: 0,
      next_check_at: now + 7 * 86400000,
    };
  }
  // Manual retries within the waiting period do not count as independent failures.
  if (previous.failure_count > 0 && now < previous.next_check_at) {
    return {
      health: previous.health,
      failure_count: previous.failure_count,
      next_check_at: previous.next_check_at,
    };
  }
  const failures = previous.failure_count + 1;
  // Repeated 5xx, DNS and timeouts can confirm unavailability; never a single failure.
  return {
    health: failures >= 3 ? "dead" : "suspect",
    failure_count: failures,
    next_check_at:
      failures === 1
        ? now + 86400000
        : failures === 2
          ? now + 7 * 86400000
          : addMonths(now, 3),
  };
}
