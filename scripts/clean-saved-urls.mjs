import { writeFileSync, mkdirSync } from "node:fs";
import { Store } from "../server/store.js";
import { normalizeUrl } from "../server/domain.js";
import { sourceMetadata } from "../shared/import-bookmarks.js";
const store = new Store("data");
const archive = "data/imports/url-cleanup-" + Date.now();
mkdirSync(archive, { recursive: true, mode: 0o700 });
store.db.exec(`VACUUM INTO '${archive}/library.sqlite'`);
const groups = new Map();
let changed = 0,
  merged = 0;
for (const b of store.list()) {
  const url = normalizeUrl(b.url);
  if (!groups.has(url)) groups.set(url, []);
  groups.get(url).push(b);
}
for (const [url, rows] of groups) {
  rows.sort(
    (a, b) =>
      Number(!!b.screenshot) - Number(!!a.screenshot) ||
      Number(!!b.tags_locked) - Number(!!a.tags_locked) ||
      a.created_at - b.created_at,
  );
  let keep = rows[0];
  for (const other of rows.slice(1)) {
    store.update(
      keep.id,
      sourceMetadata(
        { sourceEntries: other.sources, createdAt: other.created_at },
        store.item(keep.id),
      ),
    );
    if (other.archived_at)
      store.update(keep.id, { archived_at: other.archived_at });
    store.db
      .prepare("UPDATE health_history SET bookmark_id=? WHERE bookmark_id=?")
      .run(keep.id, other.id);
    store.db
      .prepare(
        "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) SELECT ?,tag,source FROM bookmark_tags WHERE bookmark_id=?",
      )
      .run(keep.id, other.id);
    store.db
      .prepare("DELETE FROM bookmark_tags WHERE bookmark_id=?")
      .run(other.id);
    store.db.prepare("DELETE FROM jobs WHERE bookmark_id=?").run(other.id);
    store.db.prepare("DELETE FROM bookmarks WHERE id=?").run(other.id);
    merged++;
  }
  const captureUrl = normalizeUrl(keep.capture_url);
  if (keep.url !== url || keep.capture_url !== captureUrl) {
    store.db
      .prepare("UPDATE bookmarks SET url=?,capture_url=? WHERE id=?")
      .run(url, captureUrl, keep.id);
    changed++;
  }
}
const all = store.list();
const result = {
  changed,
  merged,
  sites: all.length,
  sourceEntries: all.reduce((n, b) => n + b.sources.length, 0),
  archive,
};
writeFileSync(archive + "/report.json", JSON.stringify(result, null, 2), {
  mode: 0o600,
});
console.log(JSON.stringify(result));
store.close();
