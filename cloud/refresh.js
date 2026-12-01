import { healthOutcome } from "../server/domain.js";
import { pageFingerprint } from "../shared/page-fingerprint.js";
import { spreadDate } from "./jobs.js";

// Checks a site straight away and retakes the screenshot only when the page
// changed, came back after a failed check, or has never been captured. An
// unchanged page costs one request and no browser time.
export async function refreshBookmark(
  store,
  network,
  id,
  { now = Date.now(), random = Math.random } = {},
) {
  const before = await store.raw(id);
  let page = { status: 0, html: "" };
  let error = null;
  try {
    page = await network.fetchPage(before.capture_url);
  } catch (e) {
    error = e.message;
  }
  const outcome = healthOutcome(before, page.status, now, error);
  await store.recordHealth(
    id,
    page.status || null,
    { ...outcome, next_check_at: spreadDate(outcome.next_check_at, now, random) },
    error,
    now,
  );
  await store.rearm(id, "health");
  if (outcome.health !== "live") return { result: "unavailable" };
  const fingerprint = page.html
    ? await pageFingerprint(page.html, page.url)
    : null;
  const changed =
    before.health !== "live" ||
    !before.screenshot ||
    !before.page_fingerprint ||
    !fingerprint ||
    fingerprint !== before.page_fingerprint;
  if (!changed) return { result: "unchanged" };
  // Run before any older queued work.
  await store.enqueue(id, "capture", 0);
  return { result: "capturing" };
}
