import test from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers.js";
import { CloudStore } from "../cloud/store.js";
import { createHandler } from "../cloud/index.js";

test("reimport preserves Raindrop dates and stacks without duplicating sites or replacing edits", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const handler = createHandler({
    auth: async () => null,
    process: async () => false,
    networkFactory: () => ({ validate: async () => {} }),
  });
  const env = { DB };
  const ctx = { waitUntil() {} };
  const request = (body) =>
    handler.fetch(
      new Request("https://library.example.com/api/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bookmarks: [body] }),
      }),
      env,
      ctx,
    );
  const row = {
    url: "https://example.com",
    title: "Original",
    createdAt: 1600000000000,
    sourceId: "12",
    collectionId: "42",
    collection: "References / Agency",
  };
  assert.equal((await (await request(row)).json()).added, 1);
  const [first] = await store.list();
  await store.update(first.id, { title: "Edited" });
  assert.equal(
    (await (await request({ ...row, createdAt: 1600000000123 })).json())
      .duplicates,
    1,
  );
  const rows = await store.list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Edited");
  assert.equal(rows[0].created_at, 1600000000123);
  assert.equal(rows[0].source_collection, row.collection);
  assert.equal(rows[0].source_collection_id, "42");
  assert.equal(rows[0].source_id, "12");
  const exported = await (
    await handler.fetch(
      new Request("https://library.example.com/api/export"),
      env,
      ctx,
    )
  ).json();
  assert.equal(exported.bookmarks[0].createdAt, 1600000000123);
  assert.equal(exported.bookmarks[0].collection, row.collection);
});

test("the same website retains every Raindrop collection and earliest source date", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const { sourceMetadata, exportSource } =
    await import("../shared/import-bookmarks.js");
  const { sourceCollections } = await import("../shared/source-collections.js");
  const { bookmark } = await store.add("https://example.com");
  for (const row of [
    { sourceId: "1", collection: "Design / Studios", createdAt: 1600000000000 },
    { sourceId: "2", collection: "References", createdAt: 1500000000000 },
  ])
    await store.update(
      bookmark.id,
      sourceMetadata(row, await store.item(bookmark.id)),
    );
  const b = await store.item(bookmark.id);
  assert.deepEqual(sourceCollections(b), ["Design / Studios", "References"]);
  assert.equal(b.created_at, 1500000000000);
  assert.equal(b.sources.length, 2);
  await store.update(bookmark.id, sourceMetadata(exportSource(b), b));
  assert.equal((await store.item(bookmark.id)).sources.length, 2);
});
