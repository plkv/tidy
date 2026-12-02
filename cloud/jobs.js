import { CloudStore } from "./store.js";
import {
  addMonths,
  addressGone,
  healthOutcome,
  friendlyJobError,
} from "../server/domain.js";
import { captureWebsite, tagWebsite, createCloudNetwork } from "./services.js";
import { pageFingerprint, pageSignals } from "../shared/page-fingerprint.js";
import { readCollectionPriors } from "./library-cache.js";
import {
  parkedMessage,
  decideWithoutModel,
  topiclessCategories,
} from "../shared/classification-rules.js";

// Two passes measured about 7 neurons; reserve generously per site.
export const neuronReserve = 30;
export const neuronDailyLimit = 9000;

// Long waits get up to 10% extra so sites added together drift apart instead of
// coming due on the same day again.
export function spreadDate(date, now, random = Math.random) {
  const wait = date - now;
  return wait >= 30 * 86400000
    ? date + Math.floor(random() * wait * 0.1)
    : date;
}

export async function fingerprintOf(network, url) {
  try {
    const page = await network.fetchPage?.(url);
    return page?.html ? await pageFingerprint(page.html, page.url) : null;
  } catch {
    return null;
  }
}

// The page's visible text and description from its HTML, for tagging a site
// that has no captured text; the site as it is when the page does not answer.
export async function withPageText(network, b) {
  try {
    const page = await network.fetchPage?.(b.capture_url);
    if (!page?.html) return b;
    const signals = pageSignals(page.html, page.url);
    if (!signals.text) return b;
    return {
      ...b,
      content: signals.text.slice(0, 10000),
      description: b.description || signals.description,
    };
  } catch {
    return b;
  }
}

export function tomorrow(now) {
  const d = new Date(now);
  d.setUTCHours(24, 1, 0, 0);
  return d.getTime();
}

export async function processOne(
  env,
  {
    now = Date.now,
    capture = captureWebsite,
    tagger = tagWebsite,
    network = createCloudNetwork(),
    random = Math.random,
  } = {},
) {
  const store = new CloudStore(env.DB);
  const owner = crypto.randomUUID();
  if (!(await store.acquire(owner, now()))) return false;
  let job;
  try {
    job = await store.takeJob(now(), await store.runnableTypes(now()));
    if (!job) return false;
    const b = await store.raw(job.bookmark_id);
    if (job.type === "capture") {
      const started = now();
      // Leave one minute of the 10-minute free browser allowance unused.
      if (!(await store.reserve("browser_seconds", 45, 540, started))) {
        await store.defer(
          job,
          tomorrow(started),
          "Daily screenshot limit reached. Processing resumes tomorrow.",
        );
        return false;
      }
      let result;
      try {
        result = await capture(env, b.capture_url, network);
      } finally {
        // A capture taken twice (a slow site) can pass the 45 seconds set
        // aside; the extra is counted so the day's total stays true.
        const used = Math.ceil((now() - started) / 1000) + 3;
        if (used < 45)
          await store.release("browser_seconds", 45 - used, started);
        else if (used > 45)
          await store.reserve(
            "browser_seconds",
            used - 45,
            Number.MAX_SAFE_INTEGER,
            started,
          );
      }
      if ((await store.raw(b.id)).capture_url !== b.capture_url) {
        await store.complete(job);
        await store.enqueue(b.id, "capture", now());
        return true;
      }
      // Track lifetime uploads conservatively, leaving room below R2's 10 GB allowance.
      if (
        !(await store.reserve(
          "image_bytes",
          result.image.byteLength,
          Number(env.IMAGE_STORAGE_LIMIT_BYTES || 8000000000),
          0,
        ))
      )
        throw new Error(
          "The free screenshot storage limit has been reached. Export the library before adding more images.",
        );
      // Counted so the waiting covers can tell what a capture costs today.
      await store.reserve("captures", 1, Number.MAX_SAFE_INTEGER, started);
      const filename = `${b.id}-${crypto.randomUUID()}.jpg`;
      await env.SCREENSHOTS.put(filename, result.image, {
        httpMetadata: { contentType: "image/jpeg" },
      });
      const fingerprint = await fingerprintOf(network, b.capture_url);
      const timestamp = now();
      await store.update(b.id, {
        title:
          b.title_locked || b.screenshot ? b.title : result.title || b.title,
        description: result.description,
        og_image_url: result.ogImage || b.og_image_url || null,
        fonts_json: (await store.raw(b.id)).fonts_locked
          ? (await store.raw(b.id)).fonts_json
          : JSON.stringify(result.fonts ?? []),
        detected_fonts_json: JSON.stringify(result.fonts ?? []),
        colors_json: JSON.stringify(result.colors ?? []),
        content: result.content,
        screenshot: filename,
        screenshot_at: timestamp,
        next_screenshot_at: spreadDate(
          addMonths(timestamp, 6),
          timestamp,
          random,
        ),
        capture_error: null,
        page_fingerprint: fingerprint,
      });
      // A new screenshot classifies a site only when it has no category yet or
      // was classified before any page text was available.
      const current = await store.raw(b.id);
      if (!current.tags_locked && (!current.site_type || !b.content)) {
        await store.update(b.id, { tagged_at: null });
        await store.enqueue(b.id, "tag", now());
      }
    } else if (job.type === "health") {
      let response = { status: 0 };
      let error = null;
      try {
        response = await network.request(b.capture_url);
      } catch (e) {
        error = e.message;
      }
      const timestamp = now();
      const outcome = healthOutcome(b, response.status, timestamp, error);
      await store.recordHealth(
        b.id,
        response.status || null,
        {
          ...outcome,
          next_check_at: spreadDate(outcome.next_check_at, timestamp, random),
        },
        error,
        timestamp,
      );
    } else if (job.type === "tag" && !b.tags_locked) {
      // Rules settle clear cases (and parked domains) without the model, so
      // they need no budget and still run after the daily limit is reached.
      // A rule that names the category but finds no tags still asks the
      // model for the tags, from the page text: a site without text yet (no
      // screenshot) is read with a plain request, which costs no browser time.
      const settled = (answer) =>
        answer &&
        (answer.topics.length || topiclessCategories.includes(answer.siteType));
      let site = b;
      let decided = decideWithoutModel(b);
      if (!settled(decided) && !b.content) {
        site = await withPageText(network, b);
        decided = decideWithoutModel(site) ?? decided;
      }
      if (settled(decided)) {
        if (!(await store.raw(b.id)).tags_locked)
          await store.setClassification(b.id, decided, "auto");
        await store.update(b.id, { tagged_at: now(), tag_error: null });
        await store.complete(job);
        return true;
      }
      // Reserve an upper bound of Workers AI neurons, then return what the two
      // passes did not use. The free allowance is 10,000 neurons per day.
      if (
        !(await store.reserve(
          "ai_neurons",
          neuronReserve,
          neuronDailyLimit,
          now(),
        ))
      ) {
        // Out of budget, a rule's category is still better than none.
        if (decided) {
          if (!(await store.raw(b.id)).tags_locked)
            await store.setClassification(b.id, decided, "auto");
          await store.update(b.id, { tagged_at: now(), tag_error: null });
          await store.complete(job);
          return true;
        }
        await store.defer(
          job,
          tomorrow(now()),
          "Daily tagging limit reached. Processing resumes tomorrow.",
        );
        return false;
      }
      let spent = 0;
      let tags;
      try {
        tags = await tagger(
          env,
          site,
          [],
          (neurons) => (spent += neurons),
          await readCollectionPriors(env),
        );
      } finally {
        await store.release(
          "ai_neurons",
          Math.max(0, neuronReserve - Math.ceil(spent)),
          now(),
        );
      }
      if (decided) tags = { siteType: decided.siteType, topics: tags.topics };
      if (!(await store.raw(b.id)).tags_locked)
        await store.setClassification(b.id, tags, "auto");
      await store.update(b.id, { tagged_at: now(), tag_error: null });
    }
    await store.complete(job);
    return true;
  } catch (error) {
    if (
      job &&
      (error.code === "CLASSIFICATION_REVIEW" || error.code === "PARKED_DOMAIN")
    ) {
      const current = await store.raw(job.bookmark_id);
      if (!current.tags_locked) {
        // A disputed answer is not published, but a site that already had a
        // category keeps it and its tags until someone looks.
        if (!current.site_type)
          await store.setClassification(
            job.bookmark_id,
            { siteType: null, topics: [] },
            "auto",
          );
        await store.update(job.bookmark_id, {
          tagged_at: now(),
          tag_error:
            error.code === "PARKED_DOMAIN" ? parkedMessage : error.message,
        });
      }
      await store.complete(job);
    } else if (job) {
      await store.fail(job, friendlyJobError(error), now(), {
        final: !!error.final || addressGone(error.message),
      });
      // A screenshot that fails because the address is gone marks the site
      // unavailable straight away, like a website check would.
      // A page that is gone on a site that still answers is replaced by
      // the site's home page, checked with a plain request (no browser
      // time); the next run takes its screenshot. A site that has a picture
      // keeps it: the 404 may be the cloud's alone (a page behind a login),
      // and a picture from the owner's browser must not give way to the
      // home page.
      if (
        job.type === "capture" &&
        /website returned HTTP (?:404|410)/.test(error.message)
      ) {
        const site = await store.raw(job.bookmark_id);
        const home = new URL("/", site.capture_url).href;
        if (home !== site.capture_url && !site.screenshot) {
          const answer = await network.request(home).catch(() => null);
          if (answer && answer.status < 400) {
            await store.update(job.bookmark_id, { capture_url: home });
            await store.enqueue(job.bookmark_id, "capture", now());
          }
        }
      }
      if (job.type === "capture" && addressGone(error.message)) {
        const site = await store.raw(job.bookmark_id);
        const timestamp = now();
        await store.recordHealth(
          job.bookmark_id,
          null,
          healthOutcome(site, 0, timestamp, error.message),
          error.message,
          timestamp,
        );
      }
    }
    return false;
  } finally {
    await store.unlock(owner);
  }
}
