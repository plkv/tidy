import { addMonths, healthOutcome, friendlyJobError } from "./domain.js";
import { inferTags } from "./tagging.js";
import { collectionPriors } from "../shared/classification-rules.js";

export function createWorker(
  store,
  captureService,
  policy,
  { tagger = inferTags, now = Date.now } = {},
) {
  let busy = false;
  let stopped = false;
  let current;
  let turn = 0;
  async function runOne() {
    if (busy || stopped) return false;
    const job = store.takeJob(now(), ["capture", "health", "tag"][turn++ % 3]);
    if (!job) return false;
    busy = true;
    try {
      const b = store.raw(job.bookmark_id);
      if (job.type === "capture") {
        const result = await captureService.capture(b.capture_url, b.id);
        // Discard late results if the capture target was edited while rendering.
        if (store.raw(b.id).capture_url !== b.capture_url) {
          store.complete(job);
          store.enqueue(b.id, "capture", now());
          return true;
        }
        const timestamp = now();
        store.update(b.id, {
          title:
            b.title_locked || b.screenshot ? b.title : result.title || b.title,
          description: result.description,
          og_image_url: result.ogImage || b.og_image_url || null,
          fonts_json: store.raw(b.id).fonts_locked
            ? store.raw(b.id).fonts_json
            : JSON.stringify(result.fonts ?? []),
          detected_fonts_json: JSON.stringify(result.fonts ?? []),
          colors_json: JSON.stringify(result.colors ?? []),
          content: result.content,
          screenshot: result.filename,
          screenshot_at: timestamp,
          next_screenshot_at: addMonths(timestamp, 6),
          capture_error: null,
        });
        if (!store.raw(b.id).tags_locked) {
          store.update(b.id, { tagged_at: null });
          store.enqueue(b.id, "tag", now());
        }
      } else if (job.type === "health") {
        let result = { status: 0 };
        let error = null;
        try {
          result = await policy.request(b.capture_url);
        } catch (e) {
          error = e.message;
        }
        const timestamp = now();
        const outcome = healthOutcome(b, result.status, timestamp, error);
        store.recordHealth(
          b.id,
          result.status || null,
          outcome,
          error,
          timestamp,
        );
      } else if (job.type === "tag") {
        if (!b.tags_locked) {
          const existing = store.db
            .prepare("SELECT DISTINCT tag FROM bookmark_tags ORDER BY tag")
            .all()
            .map((t) => t.tag);
          const tags = await tagger(
            b,
            existing,
            undefined,
            store.list ? collectionPriors(store.list()) : undefined,
          );
          if (!store.raw(b.id).tags_locked)
            store.setClassification(b.id, tags, "auto");
          store.update(b.id, { tagged_at: now(), tag_error: null });
        }
      }
      store.complete(job);
    } catch (error) {
      if (stopped) {
        store.release(job, now());
      } else if (
        error.code === "CLASSIFICATION_REVIEW" ||
        error.code === "PARKED_DOMAIN"
      ) {
        const current = store.raw(job.bookmark_id);
        if (!current.tags_locked) {
          // A disputed answer is not published, but a site that already had
          // a category keeps it and its tags until someone looks.
          if (!current.site_type)
            store.setClassification(
              job.bookmark_id,
              { siteType: null, topics: [] },
              "auto",
            );
          store.update(job.bookmark_id, {
            tagged_at: now(),
            tag_error: error.message,
          });
        }
        store.complete(job);
      } else store.fail(job, friendlyJobError(error), now());
    } finally {
      busy = false;
    }
    return true;
  }
  async function tick() {
    if (busy || stopped) return;
    store.schedule(now());
    current = (async () => {
      while (!stopped && (await runOne())) {}
    })();
    await current;
  }
  const timer = setInterval(() => tick().catch(console.error), 5000);
  timer.unref();
  return {
    runOne,
    tick,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await current;
    },
  };
}
