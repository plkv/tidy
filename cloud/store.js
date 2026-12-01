import { resolveSourceReviews } from "../shared/source-collections.js";
import { bookmarkView, bookmarkListColumns } from "../shared/bookmark-view.js";
import { normalizeUrl, cleanTags, homeAddresses } from "../server/domain.js";
import {
  builtInIndustrySql,
  industrySource,
  industrySql,
  isBuiltInIndustry,
  isIndustry,
  normalizeTags,
  sortIndustries,
} from "../shared/tags.js";
import { categoryNames, topicVocabulary } from "../shared/classification.js";
import { guessPageType, pageNames } from "../shared/pages.js";
import { canonicalFontNames } from "../shared/font-names.js";
// 1 January 2100: a run time the cloud queue never reaches.
export const batchRunAt = Date.UTC(2100, 0, 1);

export class CloudStore {
  constructor(db) {
    this.db = db;
  }
  stmt(sql, ...args) {
    return this.db.prepare(sql).bind(...args);
  }
  raw(id) {
    return this.stmt("SELECT * FROM bookmarks WHERE id=?", id).first();
  }
  async revision() {
    return String(
      (
        await this.db
          .prepare("SELECT value FROM metadata WHERE key='revision'")
          .first()
      ).value,
    );
  }
  async list() {
    const [rows, tags, jobs] = await Promise.all([
      this.db
        .prepare(
          `SELECT ${bookmarkListColumns} FROM bookmarks ORDER BY created_at DESC`,
        )
        .all(),
      this.db.prepare("SELECT * FROM bookmark_tags ORDER BY tag").all(),
      this.db
        .prepare(
          "SELECT bookmark_id,type,status,error FROM jobs WHERE status IN ('queued','running','failed')",
        )
        .all(),
    ]);
    const tagMap = new Map();
    const jobMap = new Map();
    for (const { bookmark_id, tag, source } of tags.results) {
      if (!tagMap.has(bookmark_id)) tagMap.set(bookmark_id, []);
      tagMap.get(bookmark_id).push({ tag, source });
    }
    for (const { bookmark_id, type, status, error } of jobs.results) {
      if (!jobMap.has(bookmark_id)) jobMap.set(bookmark_id, []);
      jobMap.get(bookmark_id).push({ type, status, error });
    }
    return rows.results.map((b) =>
      bookmarkView(b, tagMap.get(b.id), jobMap.get(b.id)),
    );
  }
  async item(id) {
    const row = await this.raw(id);
    if (!row) return null;
    const [tags, jobs] = await Promise.all([
      this.stmt(
        "SELECT tag,source FROM bookmark_tags WHERE bookmark_id=? ORDER BY tag",
        id,
      ).all(),
      this.stmt(
        "SELECT type,status,error FROM jobs WHERE bookmark_id=? AND +status IN ('queued','running','failed')",
        id,
      ).all(),
    ]);
    return bookmarkView(row, tags.results, jobs.results);
  }
  // The saved page itself is captured: an article shows the article.
  async add(value, now = Date.now()) {
    const url = normalizeUrl(value);
    const id = crypto.randomUUID();
    await this.stmt(
      "INSERT OR IGNORE INTO bookmarks(id,url,capture_url,page_type,title,created_at,next_check_at,next_screenshot_at) VALUES(?,?,?,?,?,?,?,?)",
      id,
      url,
      url,
      guessPageType(url),
      new URL(url).hostname.replace(/^www\./, ""),
      now,
      now,
      now,
    ).run();
    const row = await this.stmt(
      "SELECT id FROM bookmarks WHERE url=?",
      url,
    ).first();
    if (row.id === id) {
      await this.enqueue(id, "capture", now);
      await this.enqueue(id, "health", now);
    }
    return { bookmark: await this.item(row.id), duplicate: row.id !== id };
  }
  async idByUrl(value) {
    const row = await this.stmt(
      "SELECT id FROM bookmarks WHERE url=?",
      normalizeUrl(value),
    ).first();
    return row?.id ?? null;
  }
  update(id, patch) {
    const allowed = [
      "url",
      "title",
      "title_locked",
      "created_at",
      "source_id",
      "source_collection_id",
      "source_collection",
      "sources_json",
      "fonts_json",
      "fonts_locked",
      "detected_fonts_json",
      "colors_json",
      "site_type",
      "page_type",
      "description",
      "content",
      "capture_url",
      "archived_at",
      "health",
      "failure_count",
      "checked_at",
      "next_check_at",
      "http_status",
      "health_error",
      "screenshot",
      "og_image_url",
      "screenshot_at",
      "next_screenshot_at",
      "capture_error",
      "tags_locked",
      "site_type_locked",
      "industry_locked",
      "tagged_at",
      "tag_error",
      "page_fingerprint",
    ];
    const entries = Object.entries(patch).filter(([key]) =>
      allowed.includes(key),
    );
    if (!entries.length) return;
    return this.stmt(
      `UPDATE bookmarks SET ${entries.map(([key]) => `${key}=?`).join(",")} WHERE id=?`,
      ...entries.map(([, value]) => value),
      id,
    ).run();
  }
  async setTags(id, values, source = "manual") {
    const tags = cleanTags(values);
    const statements = [
      this.stmt(
        source === "manual"
          ? "DELETE FROM bookmark_tags WHERE bookmark_id=?"
          : "DELETE FROM bookmark_tags WHERE bookmark_id=? AND source='auto'",
        id,
      ),
    ];
    if (source === "manual")
      statements.push(
        this.stmt("UPDATE bookmarks SET tags_locked=1 WHERE id=?", id),
      );
    for (const tag of tags)
      statements.push(
        this.stmt(
          "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
          id,
          tag,
          source,
        ),
      );
    await this.db.batch(statements);
  }
  async setClassification(id, value, source = "auto") {
    const guard =
      source === "auto"
        ? " AND EXISTS(SELECT 1 FROM bookmarks WHERE id=? AND tags_locked=0 AND industry_locked=0)"
        : "";
    const args = source === "auto" ? [id, id] : [id];
    const statements = [
      this.stmt(
        // The classifier only replaces vocabulary industries; the owner's own
        // stay.
        `DELETE FROM bookmark_tags WHERE bookmark_id=? AND ${builtInIndustrySql}${guard}`,
        ...args,
      ),
    ];
    for (const tag of cleanTags(value.topics)
      .filter(isBuiltInIndustry)
      .slice(0, 12)) {
      statements.push(
        source === "auto"
          ? this.stmt(
              "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM bookmarks WHERE id=? AND tags_locked=0 AND industry_locked=0)",
              id,
              tag,
              source,
              id,
            )
          : this.stmt(
              "INSERT INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
              id,
              tag,
              source,
            ),
      );
    }
    statements.push(
      source === "auto"
        ? this.stmt(
            "UPDATE bookmarks SET site_type=? WHERE id=? AND tags_locked=0 AND site_type_locked=0",
            value.siteType,
            id,
          )
        : this.stmt(
            "UPDATE bookmarks SET site_type=?,tags_locked=1,site_type_locked=1,industry_locked=1 WHERE id=?",
            value.siteType,
            id,
          ),
    );
    await this.db.batch(statements);
  }
  async setCuratedFacets(id, facets, source = "manual") {
    const statements = [];
    if (source === "manual") {
      const current = await this.raw(id);
      const sources = resolveSourceReviews(
        JSON.parse(current.sources_json || "[]"),
        {
          ...facets,
          category:
            facets.category === undefined ? current.site_type : facets.category,
        },
      );
      statements.push(
        this.stmt(
          "UPDATE bookmarks SET sources_json=? WHERE id=?",
          JSON.stringify(sources),
          id,
        ),
      );
    }
    if (facets.category !== undefined)
      statements.push(
        this.stmt(
          "UPDATE bookmarks SET site_type=?,site_type_locked=1 WHERE id=?",
          facets.category,
          id,
        ),
      );
    const industries =
      facets.industries ??
      (facets.industry !== undefined ? [facets.industry] : undefined);
    if (industries !== undefined) {
      const names = normalizeTags(industries);
      // A word the owner makes an industry stops being a label everywhere, so
      // it never shows in both lists.
      // Rows are replaced, not updated, so the change feed carries them.
      for (const tag of names.filter((t) => !isBuiltInIndustry(t))) {
        const { results } = await this.stmt(
          "SELECT bookmark_id FROM bookmark_tags WHERE tag=? AND source<>?",
          tag,
          industrySource,
        ).all();
        for (const { bookmark_id } of results)
          statements.push(
            this.stmt(
              "DELETE FROM bookmark_tags WHERE bookmark_id=? AND tag=?",
              bookmark_id,
              tag,
            ),
            this.stmt(
              "INSERT INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
              bookmark_id,
              tag,
              industrySource,
            ),
          );
      }
      // Only industries are replaced here; the owner's own tags stay.
      statements.push(
        this.stmt(
          `DELETE FROM bookmark_tags WHERE bookmark_id=? AND ${industrySql}`,
          id,
        ),
      );
      for (const tag of names)
        statements.push(
          this.stmt(
            "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
            id,
            tag,
            isBuiltInIndustry(tag) ? source : industrySource,
          ),
        );
      statements.push(
        this.stmt("UPDATE bookmarks SET industry_locked=1 WHERE id=?", id),
      );
    }
    statements.push(
      this.stmt(
        "UPDATE bookmarks SET tags_locked=CASE WHEN site_type_locked=1 AND industry_locked=1 THEN 1 ELSE 0 END,tag_error=CASE WHEN site_type IS NULL THEN tag_error ELSE NULL END,tagged_at=CASE WHEN site_type_locked=1 AND industry_locked=1 THEN ? WHEN site_type IS NULL THEN NULL ELSE tagged_at END WHERE id=?",
        Date.now(),
        id,
      ),
    );
    await this.db.batch(statements);
  }
  // The site saved at this exact address, if any.
  // The site saved at this address, or for a homepage the same site saved
  // with or without www or a language path; the exact address wins.
  async findByUrl(url) {
    const exact = normalizeUrl(url);
    const addresses = homeAddresses(url);
    const row = await this.stmt(
      `SELECT id FROM bookmarks WHERE url IN (${addresses.map(() => "?").join(",")}) ORDER BY url=? DESC, archived_at IS NOT NULL LIMIT 1`,
      ...addresses,
      exact,
    ).first();
    return row ? this.item(row.id) : null;
  }
  // Categories and page types: the built-in ones plus any the owner added.
  async choices() {
    const { results } = await this.stmt(
      "SELECT DISTINCT site_type, page_type FROM bookmarks WHERE site_type IS NOT NULL OR page_type IS NOT NULL",
    ).all();
    return { categories: categoryNames(results), pages: pageNames(results) };
  }
  // How many live sites use each category and each tag or industry, for
  // ordering Tidy's lists by use.
  async facetCounts() {
    const [categories, tags] = await Promise.all([
      this.stmt(
        "SELECT site_type AS value,COUNT(*) AS n FROM bookmarks WHERE archived_at IS NULL AND site_type IS NOT NULL GROUP BY site_type",
      ).all(),
      this.stmt(
        "SELECT tag AS value,COUNT(*) AS n FROM bookmark_tags GROUP BY tag",
      ).all(),
    ]);
    const map = (rows) =>
      Object.fromEntries(rows.results.map((row) => [row.value, row.n]));
    return { categories: map(categories), tags: map(tags) };
  }
  // Industries the owner added beyond the fixed vocabulary.
  async ownIndustries() {
    const { results } = await this.stmt(
      "SELECT DISTINCT tag FROM bookmark_tags WHERE source=? ORDER BY tag",
      industrySource,
    ).all();
    return results.map((row) => row.tag).filter((t) => !isBuiltInIndustry(t));
  }
  async industries() {
    return sortIndustries([
      ...topicVocabulary,
      ...(await this.ownIndustries()),
    ]);
  }
  // The owner's own tags with how many sites carry each, most used first.
  async labels() {
    const { results } = await this.stmt(
      `SELECT tag,COUNT(*) AS count FROM bookmark_tags WHERE NOT ${industrySql} GROUP BY tag ORDER BY count DESC,tag`,
    ).all();
    return results;
  }
  // Icons the owner gave to tags and industries, as { tag: icon }.
  async tagIcons() {
    const { results } = await this.stmt("SELECT tag,icon FROM tag_icons").all();
    return Object.fromEntries(results.map((row) => [row.tag, row.icon]));
  }
  // Gives a tag an icon, or takes it away with null (the base icon again).
  async setTagIcon(tag, icon, now = Date.now()) {
    if (icon === null)
      await this.stmt("DELETE FROM tag_icons WHERE tag=?", tag).run();
    else
      await this.stmt(
        "INSERT INTO tag_icons(tag,icon,updated_at) VALUES(?,?,?) ON CONFLICT(tag) DO UPDATE SET icon=excluded.icon,updated_at=excluded.updated_at",
        tag,
        icon,
        now,
      ).run();
    return this.tagIcons();
  }
  // Replaces the owner's own tags on one site. Industries are left alone.
  async setLabels(id, labels) {
    const statements = [
      this.stmt(
        `DELETE FROM bookmark_tags WHERE bookmark_id=? AND NOT ${industrySql}`,
        id,
      ),
    ];
    const own = await this.ownIndustries();
    for (const tag of normalizeTags(labels).filter((t) => !isIndustry(t, own)))
      statements.push(
        this.stmt(
          "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,'manual')",
          id,
          tag,
        ),
      );
    await this.db.batch(statements);
  }
  // Adds or removes one own tag on many sites at once: rename, merge, delete
  // and their undo are all expressed as these changes.
  async editTags(changes) {
    const statements = [];
    for (const { tag, add = [], remove = [] } of changes) {
      if (remove.length)
        statements.push(
          this.stmt(
            "DELETE FROM bookmark_tags WHERE tag=? AND bookmark_id IN (SELECT value FROM json_each(?))",
            tag,
            JSON.stringify(remove),
          ),
        );
      if (add.length)
        statements.push(
          this.stmt(
            "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) SELECT value,?,'manual' FROM json_each(?) WHERE value IN (SELECT id FROM bookmarks)",
            tag,
            JSON.stringify(add),
          ),
        );
    }
    if (statements.length) await this.db.batch(statements);
  }
  // Deletes bookmarks for good with their tags, jobs and history, and returns
  // the screenshot files they used.
  async remove(ids) {
    const list = JSON.stringify(ids);
    const inList = "IN (SELECT value FROM json_each(?))";
    const { results } = await this.stmt(
      `SELECT screenshot FROM bookmarks WHERE id ${inList} AND screenshot IS NOT NULL`,
      list,
    ).all();
    await this.db.batch([
      this.stmt(`DELETE FROM bookmark_tags WHERE bookmark_id ${inList}`, list),
      this.stmt(`DELETE FROM jobs WHERE bookmark_id ${inList}`, list),
      this.stmt(`DELETE FROM health_history WHERE bookmark_id ${inList}`, list),
      this.stmt(`DELETE FROM bookmarks WHERE id ${inList}`, list),
    ]);
    return results.map((row) => row.screenshot);
  }
  // Moves a category, a page type or an industry from one value to another on
  // every site that has it (or on the given sites); null on either side adds or
  // takes the value away. The classifier leaves the result alone. Returns the
  // sites that changed, so the change can be undone.
  async moveFacet(field, from, to, ids = null) {
    const scope = ids ? JSON.stringify(ids) : null;
    // A font lives in each site's font list: renaming or deleting it edits
    // those lists and keeps them from being replaced by the next capture.
    if (field === "font") {
      const { results } = await this.stmt(
        scope
          ? "SELECT id,fonts_json FROM bookmarks WHERE id IN (SELECT value FROM json_each(?))"
          : "SELECT id,fonts_json FROM bookmarks WHERE fonts_json IS NOT NULL AND fonts_json<>'[]'",
        ...(scope ? [scope] : []),
      ).all();
      const moved = [];
      const statements = [];
      for (const row of results) {
        let fonts = canonicalFontNames(JSON.parse(row.fonts_json || "[]"));
        if (from !== null) {
          if (!fonts.includes(from)) continue;
          fonts = fonts.filter((font) => font !== from);
        }
        if (to !== null && !fonts.includes(to)) fonts.push(to);
        moved.push(row.id);
        statements.push(
          this.stmt(
            "UPDATE bookmarks SET fonts_json=?,fonts_locked=1 WHERE id=?",
            JSON.stringify(fonts),
            row.id,
          ),
        );
      }
      for (let i = 0; i < statements.length; i += 50)
        await this.db.batch(statements.slice(i, i + 50));
      return moved;
    }
    const column = { category: "site_type", page: "page_type" }[field];
    if (column) {
      const { results } = await this.stmt(
        `SELECT id FROM bookmarks WHERE ${from === null ? `${column} IS NULL` : `${column}=?`}${scope ? " AND id IN (SELECT value FROM json_each(?))" : ""}`,
        ...(from === null ? [] : [from]),
        ...(scope ? [scope] : []),
      ).all();
      const moved = results.map((row) => row.id);
      if (moved.length)
        await this.stmt(
          `UPDATE bookmarks SET ${column}=?${field === "category" ? ",site_type_locked=1" : ""} WHERE id IN (SELECT value FROM json_each(?))`,
          to,
          JSON.stringify(moved),
        ).run();
      return moved;
    }
    let moved = ids ?? [];
    if (from !== null) {
      const { results } = await this.stmt(
        `SELECT DISTINCT bookmark_id AS id FROM bookmark_tags WHERE tag=? AND ${industrySql}${scope ? " AND bookmark_id IN (SELECT value FROM json_each(?))" : ""}`,
        from,
        ...(scope ? [scope] : []),
      ).all();
      moved = results.map((row) => row.id);
    }
    if (!moved.length) return moved;
    const list = JSON.stringify(moved);
    const statements = [];
    if (to !== null)
      statements.push(
        this.stmt(
          "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) SELECT value,?,? FROM json_each(?) WHERE value IN (SELECT id FROM bookmarks)",
          to,
          industrySource,
          list,
        ),
      );
    if (from !== null)
      statements.push(
        this.stmt(
          "DELETE FROM bookmark_tags WHERE tag=? AND bookmark_id IN (SELECT value FROM json_each(?))",
          from,
          list,
        ),
      );
    statements.push(
      this.stmt(
        "UPDATE bookmarks SET industry_locked=1 WHERE id IN (SELECT value FROM json_each(?))",
        list,
      ),
    );
    await this.db.batch(statements);
    return moved;
  }
  // A large batch (an import) is captured on the owner's computer with
  // scripts/capture-backlog.mjs: its jobs wait in the queue with a run time the
  // cloud never reaches. Asking for one again (refresh) brings it forward.
  holdForBatch(id, type) {
    return this.stmt(
      "UPDATE jobs SET run_at=? WHERE bookmark_id=? AND type=? AND status='queued'",
      batchRunAt,
      id,
      type,
    ).run();
  }
  enqueue(id, type, when = Date.now()) {
    return this.stmt(
      `INSERT INTO jobs(id,bookmark_id,type,run_at) VALUES(?,?,?,?)
      ON CONFLICT(bookmark_id,type) DO UPDATE SET status='queued',attempts=0,run_at=excluded.run_at,lease_until=NULL,error=NULL WHERE jobs.status IN ('done','failed','scheduled') OR (jobs.status='queued' AND jobs.run_at>excluded.run_at)`,
      crypto.randomUUID(),
      id,
      type,
      when,
    ).run();
  }
  async schedule(now = Date.now(), batch = 10, modes = {}) {
    await this.stmt(
      "UPDATE jobs SET status='queued',lease_until=NULL WHERE status='running' AND lease_until<?",
      now,
    ).run();
    // Promote due recurring rows through the (status,type,run_at) index. Each
    // branch reads at most `batch` rows, however large the library is. Types
    // switched off in settings stay scheduled until a manual request.
    const types = [
      ...(modes.healthChecks === "off" ? [] : ["health"]),
      ...(modes.recapture === "manual" ? [] : ["capture"]),
    ];
    if (!types.length) return;
    const branches = ["scheduled", "failed"].flatMap((status) =>
      types.map(
        (type) =>
          `SELECT id FROM (SELECT id FROM jobs WHERE status='${status}' AND type='${type}' AND run_at<=? ORDER BY run_at LIMIT ?)`,
      ),
    );
    await this.stmt(
      `UPDATE jobs SET status='queued',attempts=0,lease_until=NULL,error=NULL WHERE id IN (${branches.join(" UNION ALL ")})`,
      ...branches.flatMap(() => [now, batch]),
    ).run();
  }
  async settings() {
    const result = await this.db
      .prepare(
        "SELECT key,value FROM settings WHERE key IN ('recapture','health_checks')",
      )
      .all();
    const values = new Map(result.results.map((row) => [row.key, row.value]));
    return {
      recapture:
        values.get("recapture") === "scheduled" ? "scheduled" : "manual",
      healthChecks: values.get("health_checks") === "off" ? "off" : "quarterly",
    };
  }
  async saveSettings({ recapture, healthChecks }) {
    const statements = [];
    if (recapture)
      statements.push(
        this.stmt(
          "INSERT INTO settings(key,value) VALUES('recapture',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          recapture,
        ),
      );
    if (healthChecks)
      statements.push(
        this.stmt(
          "INSERT INTO settings(key,value) VALUES('health_checks',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          healthChecks,
        ),
      );
    if (statements.length) await this.db.batch(statements);
    return this.settings();
  }
  async usage(now = Date.now()) {
    const result = await this.stmt(
      "SELECT day,kind,amount FROM daily_usage WHERE (day=? AND kind IN ('browser_seconds','ai_neurons','captures')) OR (day='1970-01-01' AND kind='image_bytes')",
      new Date(now).toISOString().slice(0, 10),
    ).all();
    const amounts = new Map(
      result.results.map((row) => [row.kind, row.amount]),
    );
    return {
      browserSeconds: amounts.get("browser_seconds") ?? 0,
      captures: amounts.get("captures") ?? 0,
      neurons: amounts.get("ai_neurons") ?? 0,
      imageBytes: amounts.get("image_bytes") ?? 0,
    };
  }
  // Waiting and running jobs of live sites, read to estimate when each
  // waiting screenshot is taken.
  async activeJobs() {
    const result = await this.db
      .prepare(
        "SELECT j.bookmark_id,j.type,j.status,j.run_at FROM jobs j JOIN bookmarks b ON b.id=j.bookmark_id WHERE j.status IN ('queued','running') AND b.archived_at IS NULL ORDER BY j.run_at LIMIT 2000",
      )
      .all();
    return result.results;
  }
  // A manual check moves the scheduled row to the bookmark's new date.
  rearm(id, type) {
    const column = type === "health" ? "next_check_at" : "next_screenshot_at";
    return this.stmt(
      `UPDATE jobs SET run_at=COALESCE((SELECT ${column} FROM bookmarks WHERE id=?),run_at) WHERE bookmark_id=? AND type=? AND status='scheduled'`,
      id,
      id,
      type,
    ).run();
  }
  async latestSeq() {
    const row = await this.db
      .prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM changed_bookmarks")
      .first();
    return Number(row?.seq ?? 0);
  }
  async changesSince(seq, limit) {
    const result = await this.stmt(
      "SELECT bookmark_id,seq FROM changed_bookmarks WHERE seq>? ORDER BY seq LIMIT ?",
      seq,
      limit,
    ).all();
    return result.results;
  }
  async items(ids) {
    const views = [];
    // D1 accepts up to 100 bound parameters per statement.
    for (let offset = 0; offset < ids.length; offset += 50) {
      const chunk = ids.slice(offset, offset + 50);
      const marks = chunk.map(() => "?").join(",");
      const [rows, tags, jobs] = await Promise.all([
        this.stmt(
          `SELECT ${bookmarkListColumns} FROM bookmarks WHERE id IN (${marks})`,
          ...chunk,
        ).all(),
        this.stmt(
          `SELECT bookmark_id,tag,source FROM bookmark_tags WHERE bookmark_id IN (${marks}) ORDER BY tag`,
          ...chunk,
        ).all(),
        this.stmt(
          `SELECT bookmark_id,type,status,error FROM jobs WHERE bookmark_id IN (${marks}) AND +status IN ('queued','running','failed')`,
          ...chunk,
        ).all(),
      ]);
      const tagMap = new Map();
      const jobMap = new Map();
      for (const { bookmark_id, tag, source } of tags.results) {
        if (!tagMap.has(bookmark_id)) tagMap.set(bookmark_id, []);
        tagMap.get(bookmark_id).push({ tag, source });
      }
      for (const { bookmark_id, type, status, error } of jobs.results) {
        if (!jobMap.has(bookmark_id)) jobMap.set(bookmark_id, []);
        jobMap.get(bookmark_id).push({ type, status, error });
      }
      for (const b of rows.results)
        views.push(bookmarkView(b, tagMap.get(b.id), jobMap.get(b.id)));
    }
    return views;
  }
  async runnableTypes(now = Date.now()) {
    const day = new Date(now).toISOString().slice(0, 10);
    const result = await this.stmt(
      "SELECT kind,amount FROM daily_usage WHERE day=? AND kind IN ('browser_seconds','ai_neurons')",
      day,
    ).all();
    const usage = new Map(result.results.map((row) => [row.kind, row.amount]));
    return [
      "health",
      ...((usage.get("browser_seconds") || 0) <= 495 ? ["capture"] : []),
      ...((usage.get("ai_neurons") || 0) <= 8970 ? ["tag"] : []),
    ];
  }
  takeJob(now = Date.now(), allowed = ["health", "capture", "tag"]) {
    const types = ["health", "capture", "tag"].filter((type) =>
      allowed.includes(type),
    );
    if (!types.length) return Promise.resolve(null);
    const candidates = types
      .map(
        () =>
          `SELECT * FROM (SELECT j.id,j.run_at,j.type FROM jobs j JOIN bookmarks b ON b.id=j.bookmark_id WHERE j.status='queued' AND j.type=? AND j.run_at<=? AND b.archived_at IS NULL ORDER BY j.run_at LIMIT 1)`,
      )
      .join(" UNION ALL ");
    return this.stmt(
      `UPDATE jobs SET status='running',attempts=attempts+1,lease_until=? WHERE id=(SELECT id FROM (${candidates}) ORDER BY run_at, CASE type WHEN 'health' THEN 0 WHEN 'capture' THEN 1 ELSE 2 END LIMIT 1) AND status='queued' RETURNING *`,
      now + 180000,
      ...types.flatMap((type) => [type, now]),
    ).first();
  }
  complete(job) {
    // Recurring work re-arms itself for the bookmark's next date, so no scan is
    // needed to find it again. Classification runs once per capture.
    return this.stmt(
      `UPDATE jobs SET lease_until=NULL,error=NULL,
      status=CASE WHEN type IN ('health','capture') THEN 'scheduled' ELSE 'done' END,
      run_at=CASE type
        WHEN 'health' THEN COALESCE((SELECT next_check_at FROM bookmarks WHERE id=jobs.bookmark_id),run_at)
        WHEN 'capture' THEN COALESCE((SELECT next_screenshot_at FROM bookmarks WHERE id=jobs.bookmark_id),run_at)
        ELSE run_at END
      WHERE id=?`,
      job.id,
    ).run();
  }
  defer(job, when, reason) {
    return this.stmt(
      "UPDATE jobs SET status='queued',attempts=MAX(0,attempts-1),lease_until=NULL,run_at=?,error=? WHERE id=?",
      when,
      reason,
      job.id,
    ).run();
  }
  // A final error (the site refused, the address is gone) is not tried again
  // within the hour; the job waits for the site's next date like a third
  // failed attempt.
  async fail(job, error, now = Date.now(), { final = false } = {}) {
    const retry = !final && job.attempts < 3;
    if (job.type === "capture")
      await this.update(job.bookmark_id, {
        capture_error: error.slice(0, 500),
        next_screenshot_at: now + 86400000,
      });
    if (job.type === "tag")
      await this.update(job.bookmark_id, {
        tag_error: error.slice(0, 500),
        tagged_at: now,
      });
    // After the final attempt a recurring job waits for the bookmark's next date.
    await this.stmt(
      `UPDATE jobs SET status=?,lease_until=NULL,error=?,
      run_at=CASE WHEN ?=1 AND type='health' THEN COALESCE((SELECT next_check_at FROM bookmarks WHERE id=jobs.bookmark_id),?)
        WHEN ?=1 AND type='capture' THEN COALESCE((SELECT next_screenshot_at FROM bookmarks WHERE id=jobs.bookmark_id),?)
        ELSE ? END
      WHERE id=?`,
      retry ? "queued" : "failed",
      error.slice(0, 500),
      retry ? 0 : 1,
      now + 3600000,
      retry ? 0 : 1,
      now + 3600000,
      now + (job.attempts === 1 ? 60000 : 3600000),
      job.id,
    ).run();
  }
  async reserve(kind, amount, limit, now = Date.now()) {
    if (amount > limit || amount < 0) return false;
    const day = new Date(now).toISOString().slice(0, 10);
    return !!(await this.stmt(
      `INSERT INTO daily_usage(day,kind,amount) VALUES(?,?,?)
      ON CONFLICT(day,kind) DO UPDATE SET amount=daily_usage.amount+excluded.amount WHERE daily_usage.amount+excluded.amount<=? RETURNING amount`,
      day,
      kind,
      amount,
      limit,
    ).first());
  }
  release(kind, amount, now = Date.now()) {
    return this.stmt(
      "UPDATE daily_usage SET amount=MAX(0,amount-?) WHERE day=? AND kind=?",
      amount,
      new Date(now).toISOString().slice(0, 10),
      kind,
    ).run();
  }
  async acquire(owner, now = Date.now()) {
    return !!(await this.stmt(
      "INSERT INTO locks(name,owner,lease_until) VALUES('runner',?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,lease_until=excluded.lease_until WHERE locks.lease_until<? RETURNING owner",
      owner,
      now + 180000,
      now,
    ).first());
  }
  unlock(owner) {
    return this.stmt(
      "DELETE FROM locks WHERE name='runner' AND owner=?",
      owner,
    ).run();
  }
  async recordHealth(id, status, outcome, error, now) {
    await this.update(id, {
      ...outcome,
      checked_at: now,
      http_status: status,
      health_error: error,
    });
    await this.stmt(
      "INSERT INTO health_history(bookmark_id,checked_at,status,outcome,error) VALUES(?,?,?,?,?)",
      id,
      now,
      status,
      outcome.health,
      error,
    ).run();
  }
}
