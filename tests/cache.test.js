import test from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers.js";
import { CloudStore } from "../cloud/store.js";
import { createHandler } from "../cloud/index.js";

test("conditional library requests avoid reloading unchanged records and invalidate after edits", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const handler = createHandler({
    auth: async () => null,
    process: async () => false,
  });
  const env = { DB };
  const ctx = { waitUntil() {} };
  const request = (etag) =>
    handler.fetch(
      new Request("https://library.example.com/api/bookmarks", {
        headers: etag ? { "if-none-match": etag } : {},
      }),
      env,
      ctx,
    );
  const first = await request();
  const etag = first.headers.get("etag");
  assert.equal(first.status, 200);
  assert.equal((await request(etag)).status, 304);
  const { bookmark: b } = await store.add("https://example.com");
  const afterAdd = await request(etag);
  assert.equal(afterAdd.status, 200);
  const secondTag = afterAdd.headers.get("etag");
  assert.notEqual(secondTag, etag);
  await store.setTags(b.id, ["testing"]);
  assert.equal((await request(secondTag)).status, 200);
});

test("already queued captures cannot starve maintenance for later due bookmarks", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const now = Date.now();
  const ids = [];
  for (let i = 0; i < 9; i++)
    ids.push(
      (await store.add(`https://site${i}.example.com`, now)).bookmark.id,
    );
  // The first records keep deferred queued jobs. A later record is scheduled and due.
  await store
    .stmt(
      "UPDATE jobs SET status='scheduled',run_at=? WHERE bookmark_id=?",
      now,
      ids[8],
    )
    .run();
  await store.schedule(now + 1);
  const jobs = await store
    .stmt("SELECT * FROM jobs WHERE bookmark_id=? AND status='queued'", ids[8])
    .all();
  assert.equal(jobs.results.length, 2);
});
