import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Store } from "../server/store.js";

test("loading the library uses three bulk queries and returns the same bookmark data as details", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const name of [
    "0001_library",
    "0002_import_titles",
    "0003_site_types",
    "0004_visual_metadata",
    "0005_raindrop_source",
    "0006_source_entries",
    "0007_og_fallback",
    "0008_curated_facets",
    "0012_page_type",
    "0013_tag_icons",
    "0014_deleted_bookmarks",
  ])
    db.exec(
      readFileSync(
        new URL(`../cloud/migrations/${name}.sql`, import.meta.url),
        "utf8",
      ),
    );
  const store = Object.create(Store.prototype);
  let queries = 0;
  store.db = {
    prepare(sql) {
      queries++;
      return db.prepare(sql);
    },
    exec(sql) {
      return db.exec(sql);
    },
  };
  for (let i = 0; i < 80; i++) store.add(`https://example${i}.com`);
  const expected = store.item(store.list()[0].id);
  queries = 0;
  const rows = store.list();
  assert.equal(queries, 3);
  assert.equal(rows.length, 80);
  assert.deepEqual(
    JSON.parse(JSON.stringify(rows[0])),
    JSON.parse(JSON.stringify(expected)),
  );
  assert.equal("content" in rows[0], false);
  assert.equal("sources_json" in rows[0], false);
});
