import { resolveSourceReviews } from "../shared/source-collections.js";
import { bookmarkView, bookmarkListColumns } from "../shared/bookmark-view.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { normalizeUrl, cleanTags } from "./domain.js";
import { industrySql, isIndustry } from "../shared/tags.js";

export class Store {
  constructor(directory) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path.join(directory, "library.sqlite"));
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
    this.db.exec(
      readFileSync(
        new URL("../cloud/migrations/0001_library.sql", import.meta.url),
        "utf8",
      ),
    );
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "title_locked")
    ) {
      this.db.exec(
        readFileSync(
          new URL(
            "../cloud/migrations/0002_import_titles.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    }
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "site_type")
    ) {
      this.db.exec(
        readFileSync(
          new URL("../cloud/migrations/0003_site_types.sql", import.meta.url),
          "utf8",
        ),
      );
    }
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "fonts_json")
    )
      this.db.exec(
        readFileSync(
          new URL(
            "../cloud/migrations/0004_visual_metadata.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "source_collection")
    )
      this.db.exec(
        readFileSync(
          new URL(
            "../cloud/migrations/0005_raindrop_source.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "sources_json")
    )
      this.db.exec(
        readFileSync(
          new URL(
            "../cloud/migrations/0006_source_entries.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "og_image_url")
    )
      this.db.exec(
        readFileSync(
          new URL("../cloud/migrations/0007_og_fallback.sql", import.meta.url),
          "utf8",
        ),
      );
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "site_type_locked")
    )
      this.db.exec(
        readFileSync(
          new URL(
            "../cloud/migrations/0008_curated_facets.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    if (
      !this.db
        .prepare("PRAGMA table_info(bookmarks)")
        .all()
        .some((column) => column.name === "page_type")
    )
      this.db.exec(
        readFileSync(
          new URL("../cloud/migrations/0012_page_type.sql", import.meta.url),
          "utf8",
        ),
      );
    this.db
      .prepare("UPDATE jobs SET status='queued' WHERE status='running'")
      .run();
  }
  raw(id) {
    return this.db.prepare("SELECT * FROM bookmarks WHERE id=?").get(id);
  }
  revision() {
    return String(
      this.db.prepare("SELECT value FROM metadata WHERE key='revision'").get()
        .value,
    );
  }
  item(id) {
    const b = this.raw(id);
    if (!b) return null;
    return bookmarkView(
      b,
      this.db
        .prepare(
          "SELECT tag,source FROM bookmark_tags WHERE bookmark_id=? ORDER BY tag",
        )
        .all(id),
      this.db
        .prepare(
          "SELECT type,status,error FROM jobs WHERE bookmark_id=? AND status IN ('queued','running','failed')",
        )
        .all(id),
    );
  }
  list() {
    const rows = this.db
      .prepare(
        `SELECT ${bookmarkListColumns} FROM bookmarks ORDER BY created_at DESC`,
      )
      .all();
    const tags = this.db
      .prepare("SELECT bookmark_id,tag,source FROM bookmark_tags ORDER BY tag")
      .all();
    const jobs = this.db
      .prepare(
        "SELECT bookmark_id,type,status,error FROM jobs WHERE status IN ('queued','running','failed')",
      )
      .all();
    const tagMap = new Map(),
      jobMap = new Map();
    for (const { bookmark_id, ...tag } of tags) {
      if (!tagMap.has(bookmark_id)) tagMap.set(bookmark_id, []);
      tagMap.get(bookmark_id).push(tag);
    }
    for (const { bookmark_id, ...job } of jobs) {
      if (!jobMap.has(bookmark_id)) jobMap.set(bookmark_id, []);
      jobMap.get(bookmark_id).push(job);
    }
    return rows.map((b) => bookmarkView(b, tagMap.get(b.id), jobMap.get(b.id)));
  }
  add(value, now = Date.now()) {
    const url = normalizeUrl(value);
    const existing = this.db
      .prepare("SELECT id FROM bookmarks WHERE url=?")
      .get(url);
    if (existing) return { bookmark: this.item(existing.id), duplicate: true };
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO bookmarks(id,url,capture_url,title,created_at,next_check_at,next_screenshot_at) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        id,
        url,
        new URL("/", url).href,
        new URL(url).hostname.replace(/^www\./, ""),
        now,
        now,
        now,
      );
    this.enqueue(id, "capture", now);
    this.enqueue(id, "health", now);
    return { bookmark: this.item(id), duplicate: false };
  }
  update(id, patch) {
    const allowed = [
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
    ];
    const entries = Object.entries(patch).filter(([key]) =>
      allowed.includes(key),
    );
    if (entries.length)
      this.db
        .prepare(
          `UPDATE bookmarks SET ${entries.map(([key]) => `${key}=?`).join(",")} WHERE id=?`,
        )
        .run(...entries.map(([, value]) => value), id);
  }
  setTags(id, tags, source = "manual") {
    this.db.exec("BEGIN");
    try {
      if (source === "manual") {
        this.db
          .prepare("DELETE FROM bookmark_tags WHERE bookmark_id=?")
          .run(id);
        this.update(id, { tags_locked: 1 });
      } else
        this.db
          .prepare(
            "DELETE FROM bookmark_tags WHERE bookmark_id=? AND source='auto'",
          )
          .run(id);
      for (const tag of cleanTags(tags))
        this.db
          .prepare(
            "INSERT OR IGNORE INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
          )
          .run(id, tag, source);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  setClassification(id, value, source = "auto") {
    const current = this.raw(id);
    if (source === "auto" && current.tags_locked) return;
    this.db.exec("BEGIN");
    try {
      if (source !== "auto" || !current.industry_locked) {
        this.db
          .prepare(`DELETE FROM bookmark_tags WHERE bookmark_id=? AND ${industrySql}`)
          .run(id);
        for (const tag of cleanTags(value.topics).filter(isIndustry).slice(0, 12))
          this.db
            .prepare(
              "INSERT INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
            )
            .run(id, tag, source);
      }
      this.update(id, {
        ...(source !== "auto" || !current.site_type_locked
          ? { site_type: value.siteType }
          : {}),
        ...(source === "manual"
          ? { tags_locked: 1, site_type_locked: 1, industry_locked: 1 }
          : {}),
      });
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  setCuratedFacets(id, facets, source = "collection") {
    const current = this.raw(id);
    if (current.tags_locked && source !== "manual") return;
    this.db.exec("BEGIN");
    try {
      if (facets.category !== undefined)
        this.update(id, { site_type: facets.category, site_type_locked: 1 });
      const industries =
        facets.industries ??
        (facets.industry !== undefined ? [facets.industry] : undefined);
      if (industries !== undefined) {
        this.db
          .prepare(`DELETE FROM bookmark_tags WHERE bookmark_id=? AND ${industrySql}`)
          .run(id);
        for (const tag of cleanTags(industries).filter(isIndustry))
          this.db
            .prepare(
              "INSERT INTO bookmark_tags(bookmark_id,tag,source) VALUES(?,?,?)",
            )
            .run(id, tag, source);
        this.update(id, { industry_locked: 1 });
      }
      if (source === "manual")
        this.update(id, {
          sources_json: JSON.stringify(
            resolveSourceReviews(JSON.parse(current.sources_json || "[]"), {
              ...facets,
              category: this.raw(id).site_type,
            }),
          ),
        });
      const after = this.raw(id);
      this.update(id, {
        tags_locked: Number(
          !!(after.site_type_locked && after.industry_locked),
        ),
        tag_error:
          source === "manual" && !after.site_type ? current.tag_error : null,
        ...(after.site_type_locked && after.industry_locked
          ? { tagged_at: Date.now() }
          : !after.site_type
            ? { tagged_at: null }
            : {}),
      });
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  enqueue(id, type, when = Date.now()) {
    this.db
      .prepare(
        `INSERT INTO jobs(id,bookmark_id,type,run_at) VALUES(?,?,?,?)
      ON CONFLICT(bookmark_id,type) DO UPDATE SET status='queued',attempts=0,run_at=excluded.run_at,error=NULL WHERE jobs.status IN ('done','failed')`,
      )
      .run(randomUUID(), id, type, when);
  }
  schedule(now = Date.now()) {
    for (const b of this.db
      .prepare("SELECT * FROM bookmarks WHERE archived_at IS NULL")
      .all()) {
      if (b.next_screenshot_at <= now) this.enqueue(b.id, "capture", now);
      if (b.next_check_at <= now) this.enqueue(b.id, "health", now);
      if ((b.content || b.description) && !b.tags_locked && !b.tagged_at)
        this.enqueue(b.id, "tag", now);
    }
  }
  takeJob(now = Date.now(), preferredType = "capture") {
    const job = this.db
      .prepare(
        `SELECT jobs.* FROM jobs JOIN bookmarks ON bookmarks.id=jobs.bookmark_id
      WHERE jobs.status='queued' AND jobs.run_at<=? AND bookmarks.archived_at IS NULL ORDER BY CASE WHEN jobs.type=? THEN 0 ELSE 1 END, jobs.run_at, CASE jobs.type WHEN 'capture' THEN 0 WHEN 'health' THEN 1 ELSE 2 END LIMIT 1`,
      )
      .get(now, preferredType);
    if (job)
      this.db
        .prepare(
          "UPDATE jobs SET status='running',attempts=attempts+1 WHERE id=?",
        )
        .run(job.id);
    return job ? { ...job, attempts: job.attempts + 1 } : null;
  }
  release(job, now = Date.now()) {
    this.db
      .prepare(
        "UPDATE jobs SET status='queued',attempts=MAX(0,attempts-1),run_at=?,error=NULL WHERE id=?",
      )
      .run(now, job.id);
  }
  complete(job) {
    this.db
      .prepare("UPDATE jobs SET status='done',error=NULL WHERE id=?")
      .run(job.id);
  }
  fail(job, error, now = Date.now()) {
    const retry = job.attempts < 3;
    this.db
      .prepare("UPDATE jobs SET status=?,error=?,run_at=? WHERE id=?")
      .run(
        retry ? "queued" : "failed",
        String(error).slice(0, 500),
        now + (job.attempts === 1 ? 60000 : 3600000),
        job.id,
      );
    if (job.type === "capture")
      this.update(job.bookmark_id, {
        capture_error: String(error).slice(0, 500),
        next_screenshot_at: now + 86400000,
      });
    if (job.type === "tag")
      this.update(job.bookmark_id, {
        tag_error: String(error).slice(0, 500),
        tagged_at: now,
      });
  }
  recordHealth(id, status, outcome, error, now) {
    this.update(id, {
      ...outcome,
      checked_at: now,
      http_status: status,
      health_error: error,
    });
    this.db
      .prepare(
        "INSERT INTO health_history(bookmark_id,checked_at,status,outcome,error) VALUES(?,?,?,?,?)",
      )
      .run(id, now, status, outcome.health, error);
  }
  stats() {
    return {
      jobs: this.db
        .prepare(
          "SELECT type,status,count(*) AS count FROM jobs WHERE status IN ('queued','running') GROUP BY type,status",
        )
        .all(),
    };
  }
  close() {
    this.db.close();
  }
}
