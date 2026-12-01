import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      fileURLToPath(
        new URL("../cloud/migrations/0001_library.sql", import.meta.url),
      ),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0002_import_titles.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0003_site_types.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0004_visual_metadata.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0005_raindrop_source.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0006_source_entries.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0007_og_fallback.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0008_curated_facets.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0009_read_budget.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0010_change_feed.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL(
        "../cloud/migrations/0011_spread_and_settings.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0012_page_type.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0013_tag_icons.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL("../cloud/migrations/0014_deleted_bookmarks.sql", import.meta.url),
      "utf8",
    ),
  );
  function statement(sql, args = []) {
    return {
      bind(...values) {
        return statement(sql, values);
      },
      async first() {
        const row = sqlite.prepare(sql).get(...args);
        return row ? { ...row } : null;
      },
      async all() {
        return {
          results: sqlite
            .prepare(sql)
            .all(...args)
            .map((row) => ({ ...row })),
          success: true,
        };
      },
      async run() {
        const result = sqlite.prepare(sql).run(...args);
        return { success: true, meta: { changes: result.changes } };
      },
    };
  }
  const log = [];
  return {
    log,
    prepare(sql) {
      log.push(sql);
      return statement(sql);
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const result = [];
        for (const s of statements) result.push(await s.run());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => sqlite.close(),
    // Query plans for read-budget regressions.
    plan: (sql) =>
      sqlite
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...Array((sql.match(/\?/g) || []).length).fill(0))
        .map((row) => row.detail),
  };
}
