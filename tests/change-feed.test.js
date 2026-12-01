import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { CloudStore } from "../cloud/store.js";
import { processOne } from "../cloud/jobs.js";
import {
  cachedBookmarks,
  changesResponse,
  compactLibraryCache,
  libraryCacheKey,
  refreshLibraryCache,
  scheduledMaintenance,
} from "../cloud/library-cache.js";
import { createD1 } from "./helpers.js";

function kv() {
  const values = new Map([["rain:indexes:read-budget-v1", { value: "done" }]]);
  return {
    values,
    getWithMetadata: async (key) =>
      values.get(key) ?? { value: null, metadata: null },
    get: async (key, type) => {
      const v = values.get(key)?.value;
      return v && type === "json" ? JSON.parse(v) : (v ?? null);
    },
    put: async (key, value, options) =>
      values.set(key, { value, metadata: options?.metadata }),
    delete: async (key) => values.delete(key),
  };
}

async function library(t, size = 60) {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const env = { DB, IMAGES: kv() };
  const now = Date.now();
  const ids = [];
  for (let i = 0; i < size; i++)
    ids.push(
      (await store.add(`https://site${i}.example.com`, now)).bookmark.id,
    );
  // Settled library: every recurring job is waiting for a future date.
  await store
    .stmt(
      "UPDATE jobs SET status='scheduled',run_at=? WHERE type IN ('health','capture')",
      now + 86400000,
    )
    .run();
  await refreshLibraryCache(env, store);
  return { DB, store, env, ids, now };
}

// A table scan reads every row and is billed for all of them on D1.
function scans(DB, from) {
  return DB.log
    .slice(from)
    .flatMap((sql) => DB.plan(sql).map((detail) => ({ sql, detail })))
    .filter(({ detail }) =>
      /^SCAN (bookmarks|jobs|bookmark_tags|changed_bookmarks)\b/.test(detail),
    );
}

const network = {
  async validate() {},
  async request(url) {
    return { status: 200, url };
  },
};
const run = (env) => processOne(env, { network });
const changes = (env, store, since) =>
  changesResponse(
    new Request(`https://rain.test/api/changes?since=${since}`),
    env,
    store,
  ).then((r) => r.json());

test("an idle maintenance run and an idle client poll never scan library tables", async (t) => {
  const { DB, store, env } = await library(t);
  const seq = await store.latestSeq();
  const from = DB.log.length;
  await scheduledMaintenance(env, store, run);
  const poll = await changes(env, store, seq);
  assert.deepEqual(poll, { seq, bookmarks: [] });
  assert.deepEqual(scans(DB, from), []);
  // Feed triggers find the next number through the index too.
  assert.deepEqual(
    DB.plan("SELECT COALESCE(MAX(seq),0)+1 FROM changed_bookmarks").filter(
      (d) => d.startsWith("SCAN"),
    ),
    [],
  );
});

test("a due check runs by index, re-arms itself and reaches clients as one change", async (t) => {
  const { DB, store, env, ids, now } = await library(t);
  const seq = await store.latestSeq();
  await store
    .stmt(
      "UPDATE jobs SET run_at=? WHERE bookmark_id=? AND type='health'",
      now - 1,
      ids[7],
    )
    .run();
  const from = DB.log.length;
  await scheduledMaintenance(env, store, run);
  assert.deepEqual(scans(DB, from), []);
  const job = await store
    .stmt(
      "SELECT status,run_at FROM jobs WHERE bookmark_id=? AND type='health'",
      ids[7],
    )
    .first();
  const bookmark = await store.raw(ids[7]);
  assert.equal(job.status, "scheduled");
  assert.equal(job.run_at, bookmark.next_check_at);
  assert.ok(bookmark.next_check_at > now + 30 * 86400000);
  const poll = await changes(env, store, seq);
  assert.deepEqual(
    poll.bookmarks.map((b) => b.id),
    [ids[7]],
  );
  assert.equal(poll.bookmarks[0].health, "live");
  assert.deepEqual(await changes(env, store, poll.seq), {
    seq: poll.seq,
    bookmarks: [],
  });
});

test("the saved copy is patched from changed rows only and agents see current data", async (t) => {
  const { DB, store, env, ids } = await library(t);
  const firstBase = env.IMAGES.values.get(libraryCacheKey).metadata.seq;
  await store.update(ids[3], { title: "Renamed" });
  const fresh = await cachedBookmarks(env, store);
  assert.equal(fresh.find((b) => b.id === ids[3]).title, "Renamed");
  assert.equal(fresh.length, ids.length);
  // Below the threshold the copy is left alone.
  assert.equal(await compactLibraryCache(env, store), false);
  for (const id of ids.slice(10, 40))
    await store.update(id, { title: `New ${id}` });
  const from = DB.log.length;
  assert.equal(await compactLibraryCache(env, store), true);
  assert.deepEqual(scans(DB, from), []);
  const saved = env.IMAGES.values.get(libraryCacheKey);
  assert.ok(saved.metadata.seq > firstBase);
  const bookmarks = JSON.parse(saved.value).bookmarks;
  assert.equal(bookmarks.length, ids.length);
  assert.equal(bookmarks.find((b) => b.id === ids[3]).title, "Renamed");
  assert.equal(bookmarks.find((b) => b.id === ids[20]).title, `New ${ids[20]}`);
});

test("a client too far behind is asked to reload the saved copy", async (t) => {
  const { store, env, ids } = await library(t, 320);
  for (const id of ids) await store.update(id, { title: `T ${id}` });
  assert.deepEqual(await changes(env, store, 1), { reset: true });
});

test("new, archived and restored bookmarks keep the scheduler and feed consistent", async (t) => {
  const { store, env, now } = await library(t, 3);
  const seq = await store.latestSeq();
  const { bookmark } = await store.add("https://added.example.com", now);
  const poll = await changes(env, store, seq);
  assert.ok(poll.bookmarks.some((b) => b.id === bookmark.id));
  await store.update(bookmark.id, { archived_at: now });
  const parked = await store
    .stmt("SELECT DISTINCT status FROM jobs WHERE bookmark_id=?", bookmark.id)
    .all();
  assert.deepEqual(
    parked.results.map((r) => r.status),
    ["archived"],
  );
  await store.update(bookmark.id, { archived_at: null });
  await store.schedule(now + 1);
  const resumed = await store
    .stmt(
      "SELECT type,status FROM jobs WHERE bookmark_id=? ORDER BY type",
      bookmark.id,
    )
    .all();
  assert.deepEqual(
    resumed.results.map((r) => `${r.type}:${r.status}`),
    ["capture:queued", "health:queued"],
  );
});

test("the migration re-arms existing jobs from each bookmark's next dates", () => {
  const sqlite = new DatabaseSync(":memory:");
  const files = readdirSync(new URL("../cloud/migrations/", import.meta.url))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const read = (f) =>
    readFileSync(new URL(`../cloud/migrations/${f}`, import.meta.url), "utf8");
  for (const f of files.filter((f) => f < "0010")) sqlite.exec(read(f));
  const later = Date.now() + 90 * 86400000;
  sqlite.exec(`INSERT INTO bookmarks(id,url,capture_url,title,created_at,next_check_at,next_screenshot_at,description)
    VALUES('a','https://a.test/','https://a.test/','A',1,${later},${later + 1},'Studio site'),
          ('b','https://b.test/','https://b.test/','B',1,${later},${later},''),
          ('c','https://c.test/','https://c.test/','C',1,1,1,'')`);
  sqlite.exec(`UPDATE bookmarks SET archived_at=5 WHERE id='c';
    UPDATE bookmarks SET tagged_at=9, tag_error='generateClassification is not defined' WHERE id='b';
    INSERT INTO jobs(id,bookmark_id,type,status,run_at) VALUES('j1','a','health','done',1),('j2','c','capture','queued',1);
    INSERT INTO jobs(id,bookmark_id,type,status,attempts,run_at,error) VALUES('j3','b','tag','failed',3,1,'generateClassification is not defined');`);
  sqlite.exec(read(files.find((f) => f.startsWith("0010"))));
  const rows = sqlite
    .prepare(
      "SELECT bookmark_id,type,status,run_at FROM jobs ORDER BY bookmark_id,type",
    )
    .all()
    .map(
      (r) =>
        `${r.bookmark_id}:${r.type}:${r.status}:${r.run_at === later ? "next" : r.run_at === later + 1 ? "next+1" : "other"}`,
    );
  assert.deepEqual(rows, [
    "a:capture:scheduled:next+1",
    "a:health:scheduled:next",
    "a:tag:queued:other",
    "b:capture:scheduled:next",
    "b:health:scheduled:next",
    "b:tag:queued:other",
    "c:capture:archived:other",
    "c:health:archived:other",
  ]);
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) n FROM changed_bookmarks").get().n,
    3,
  );
  // The broken cloud classifier's failures are retried.
  assert.deepEqual(
    {
      ...sqlite
        .prepare("SELECT tagged_at,tag_error FROM bookmarks WHERE id='b'")
        .get(),
    },
    { tagged_at: null, tag_error: null },
  );
  assert.equal(
    sqlite.prepare("SELECT attempts FROM jobs WHERE id='j3'").get().attempts,
    0,
  );
  sqlite.close();
});

test("job lookups for changed bookmarks seek by bookmark, not by the busy status index", async (t) => {
  const { DB, store, env, ids } = await library(t, 12);
  const seq = await store.latestSeq();
  await store.update(ids[2], { title: "Changed" });
  const from = DB.log.length;
  await changes(env, store, seq);
  await store.item(ids[2]);
  const lookups = DB.log
    .slice(from)
    .filter((sql) => /FROM jobs WHERE bookmark_id/.test(sql));
  assert.ok(lookups.length >= 2);
  for (const sql of lookups) {
    const detail = DB.plan(sql).join(" ");
    assert.match(detail, /sqlite_autoindex_jobs/);
    assert.doesNotMatch(detail, /jobs_due|jobs_type_due/);
  }
});

test("an idle run rebuilds a copy that fell more than 300 changes behind", async (t) => {
  const { store, env, ids } = await library(t, 320);
  const before = env.IMAGES.values.get(libraryCacheKey).metadata.seq;
  for (const id of ids) await store.update(id, { title: `Moved ${id}` });
  // Idle run outside the hourly window: no jobs are due.
  await scheduledMaintenance(env, store, async () => false);
  const after = env.IMAGES.values.get(libraryCacheKey).metadata.seq;
  assert.ok(after > before);
  assert.equal(after, await store.latestSeq());
});

test("a deleted site leaves the saved copy and reaches clients as removed", async (t) => {
  const { env, store, ids } = await library(t, 30);
  const since = await store.latestSeq();
  await store.remove([ids[0]]);
  const feed = await (
    await changesResponse(
      new Request(`https://library.example.com/api/changes?since=${since}`),
      env,
      store,
    )
  ).json();
  assert.deepEqual(feed.removed, [ids[0]]);
  assert.ok(!(await cachedBookmarks(env, store)).some((b) => b.id === ids[0]));
  assert.equal(await compactLibraryCache(env, store, 1), true);
  const saved = JSON.parse(env.IMAGES.values.get(libraryCacheKey).value);
  assert.equal(saved.bookmarks.length, 29);
  assert.ok(!saved.bookmarks.some((b) => b.id === ids[0]));
});
