import { quotaCopy } from "../shared/quota-copy.js";
import { collectionPriors } from "../shared/classification-rules.js";
export const libraryCacheKey = "rain:library:snapshot";
export const collectionPriorsKey = "rain:collection-priors";
export const libraryQuotaKey = "rain:library:quota";
const parsed = new WeakMap();
export const isQuotaError = (error) =>
  /exceeded.*(?:daily|free tier).*limit|daily.*(?:read|write).*limit/i.test(
    String(error?.message ?? error),
  );
export function nextReset(now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d.getTime();
}
export async function quotaState(env) {
  if (!env.IMAGES) return null;
  const state = await env.IMAGES.get(libraryQuotaKey, "json");
  return state?.retryAt > Date.now() ? state : null;
}
export async function markQuota(env) {
  if (env.IMAGES)
    await env.IMAGES.put(
      libraryQuotaKey,
      JSON.stringify({ retryAt: nextReset() }),
      {
        expirationTtl: Math.max(
          60,
          Math.ceil((nextReset() - Date.now()) / 1000),
        ),
      },
    );
}
export async function readLibraryCache(env) {
  if (!env.IMAGES) return null;
  const entry = await env.IMAGES.getWithMetadata(libraryCacheKey, {
    type: "text",
    cacheTtl: 60,
  });
  return entry?.value ? entry : null;
}
export const changeLimit = 300;
// Views replace their bookmarks; a changed id without a view was deleted.
function mergeViews(bookmarks, views, changedIds = []) {
  const found = new Set(views.map((v) => v.id));
  const gone = new Set(changedIds.filter((id) => !found.has(id)));
  if (gone.size) bookmarks = bookmarks.filter((b) => !gone.has(b.id));
  const index = new Map(bookmarks.map((b, i) => [b.id, i]));
  const merged = [...bookmarks];
  const added = [];
  for (const view of views) {
    const at = index.get(view.id);
    if (at === undefined) added.push(view);
    else merged[at] = view;
  }
  return [...added, ...merged];
}
function baseSeq(entry) {
  const seq = entry?.metadata?.seq;
  return Number.isInteger(seq) ? seq : null;
}
async function baseBookmarks(env, entry) {
  const prior = parsed.get(env.IMAGES);
  if (prior?.etag === entry.metadata?.etag) return prior.bookmarks;
  const bookmarks = JSON.parse(entry.value).bookmarks;
  parsed.set(env.IMAGES, { etag: entry.metadata?.etag, bookmarks });
  return bookmarks;
}
// With a store, the saved copy is brought up to date from the change feed: only
// bookmarks changed since the copy was written are read from D1.
export async function cachedBookmarks(env, store) {
  const entry = await readLibraryCache(env);
  if (!entry) return null;
  const bookmarks = await baseBookmarks(env, entry);
  const seq = baseSeq(entry);
  if (!store || seq === null || (await quotaState(env))) return bookmarks;
  const changes = await store.changesSince(seq, changeLimit + 1);
  if (!changes.length) return bookmarks;
  if (changes.length > changeLimit) return store.list();
  const ids = changes.map((c) => c.bookmark_id);
  return mergeViews(bookmarks, await store.items(ids), ids);
}
async function writeBase(env, bookmarks, seq) {
  await env.IMAGES.put(libraryCacheKey, JSON.stringify({ bookmarks }), {
    metadata: {
      etag: `"base-${seq}"`,
      seq,
      savedAt: Date.now(),
      readOnly: false,
    },
  });
  // The whole library is in memory here, so the collection priors used to
  // settle classification disagreements are computed now and saved small.
  await env.IMAGES.put(
    collectionPriorsKey,
    JSON.stringify([...collectionPriors(bookmarks)]),
  );
}
export async function readCollectionPriors(env) {
  try {
    const saved = await env.IMAGES?.get(collectionPriorsKey, {
      type: "json",
      cacheTtl: 300,
    });
    return new Map(Array.isArray(saved) ? saved : []);
  } catch {
    return new Map();
  }
}
export async function refreshLibraryCache(env, store) {
  if (!env.IMAGES) return;
  // Read the feed position first: anything changed during the full read is
  // newer than it and is delivered again as a delta.
  const seq = await store.latestSeq();
  await writeBase(env, await store.list(), seq);
  if (await env.IMAGES.get(libraryQuotaKey))
    await env.IMAGES.delete(libraryQuotaKey);
}
// Rewrites the saved copy only when enough changes have accumulated, reading the
// changed rows alone. A copy without a feed position is rebuilt once.
export async function compactLibraryCache(env, store, threshold = 25) {
  if (!env.IMAGES) return false;
  const entry = await readLibraryCache(env);
  const seq = baseSeq(entry);
  if (seq === null || entry.metadata?.readOnly) {
    await refreshLibraryCache(env, store);
    return true;
  }
  const changes = await store.changesSince(seq, changeLimit + 1);
  if (changes.length < threshold) return false;
  if (changes.length > changeLimit) {
    await refreshLibraryCache(env, store);
    return true;
  }
  const ids = changes.map((c) => c.bookmark_id);
  const views = await store.items(ids);
  await writeBase(
    env,
    mergeViews(await baseBookmarks(env, entry), views, ids),
    changes.at(-1).seq,
  );
  return true;
}
// A copy too far behind sends every client back to it in a loop, so it is
// rebuilt on the next run. Feed numbers only grow, so their difference bounds the
// number of changes with a single indexed read.
export async function copyTooFarBehind(env, store) {
  if (!env.IMAGES) return false;
  const seq = baseSeq(await readLibraryCache(env));
  return seq === null || (await store.latestSeq()) - seq > changeLimit;
}
export async function changesResponse(request, env, store) {
  const headers = {
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  };
  const since = Number(new URL(request.url).searchParams.get("since"));
  if (!Number.isInteger(since) || since < 0)
    return Response.json(
      { error: "Invalid change position." },
      { status: 400, headers },
    );
  const entry = await readLibraryCache(env);
  const blocked = !!entry?.metadata?.readOnly || !!(await quotaState(env));
  headers["x-library-read-only"] = String(blocked);
  if (blocked) return Response.json({ seq: since, bookmarks: [] }, { headers });
  const changes = await store.changesSince(since, changeLimit + 1);
  if (changes.length > changeLimit)
    return Response.json({ reset: true }, { headers });
  const ids = changes.map((c) => c.bookmark_id);
  const bookmarks = ids.length ? await store.items(ids) : [];
  const found = new Set(bookmarks.map((b) => b.id));
  // Deleted since the client's position; left out when nothing was.
  const removed = ids.filter((id) => !found.has(id));
  return Response.json(
    {
      seq: changes.length ? changes.at(-1).seq : since,
      bookmarks,
      ...(removed.length ? { removed } : {}),
    },
    { headers },
  );
}
export async function cachedLibraryResponse(request, env) {
  const entry = await readLibraryCache(env);
  if (!entry) return null;
  const blocked = !!entry.metadata?.readOnly || !!(await quotaState(env));
  const headers = {
    "content-type": "application/json",
    "cache-control": "private, no-cache",
    "x-content-type-options": "nosniff",
    etag: entry.metadata?.etag ?? '"snapshot"',
    "x-library-seq": String(baseSeq(entry) ?? ""),
    "x-library-read-only": String(blocked),
    "x-library-saved-at": String(entry.metadata?.savedAt ?? 0),
  };
  if (request.headers.get("if-none-match") === headers.etag)
    return new Response(null, { status: 304, headers });
  return new Response(entry.value, { headers });
}
export async function readOnlyResponse(env) {
  const snapshot = await readLibraryCache(env);
  const state = await quotaState(env);
  if (!snapshot?.metadata?.readOnly && !state) return null;
  return Response.json(
    {
      error: quotaCopy.readOnly,
      readOnly: true,
      retryAt: state?.retryAt ?? nextReset(),
    },
    { status: 503, headers: { "cache-control": "no-store" } },
  );
}
export async function ensureReadIndexes(env, store) {
  if (!env.IMAGES) return;
  if (await env.IMAGES.get("rain:indexes:read-budget-v1")) return;
  await store.db.batch([
    store.db.prepare(
      "CREATE INDEX IF NOT EXISTS jobs_type_due ON jobs(status,type,run_at)",
    ),
    store.db.prepare(
      "CREATE INDEX IF NOT EXISTS tag_name ON bookmark_tags(tag)",
    ),
  ]);
  await env.IMAGES.put("rain:indexes:read-budget-v1", "done");
}
export async function scheduledMaintenance(env, store, process, jobsPerRun) {
  if (await quotaState(env)) return;
  const limit = Number(jobsPerRun ?? env.JOBS_PER_RUN ?? 4);
  try {
    await ensureReadIndexes(env, store);
    await store.schedule(
      Date.now(),
      10,
      store.settings ? await store.settings() : {},
    );
    let worked = 0;
    for (; worked < limit; worked++) if (!(await process(env))) break;
    // Idle runs skip the copy check; API edits are folded in at least hourly.
    if (
      worked ||
      new Date().getUTCMinutes() < 15 ||
      (await copyTooFarBehind(env, store))
    )
      await compactLibraryCache(env, store);
  } catch (error) {
    if (isQuotaError(error)) {
      await markQuota(env);
      return;
    }
    throw error;
  }
}
