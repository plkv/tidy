import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { CloudStore } from "../cloud/store.js";
import { createHandler } from "../cloud/index.js";
import { processOne, spreadDate } from "../cloud/jobs.js";
import { pageFingerprint, pageSignals } from "../shared/page-fingerprint.js";
import { createD1 } from "./helpers.js";

const page = (body, extra = "") =>
  `<html><head><title>Studio</title><meta name="description" content="Design studio">
  <link rel="stylesheet" href="/app.css?v=3">${extra}</head>
  <body><script>window.token="${Math.random()}"</script><main>${body}</main></body></html>`;

function site(t, html, status = 200) {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  let current = { html, status };
  const network = {
    async validate() {},
    async request() {
      return { status: current.status, url: "https://studio.test/" };
    },
    async fetchPage() {
      if (current.status === 0) throw new Error("Connection failed.");
      return {
        status: current.status,
        url: "https://studio.test/",
        html: current.html,
      };
    },
  };
  const ran = [];
  const handler = createHandler({
    auth: async () => null,
    networkFactory: () => network,
    process: async () => ran.push("process"),
  });
  const refresh = async (id) => {
    const response = await handler.fetch(
      new Request(`https://rain.test/api/bookmarks/${id}/refresh`, {
        method: "POST",
        body: "{}",
      }),
      { DB },
      { waitUntil() {} },
    );
    return response.json();
  };
  return {
    DB,
    store,
    network,
    ran,
    refresh,
    set: (html, status = 200) => (current = { html, status }),
    handler,
  };
}

async function captured(store, html) {
  const now = Date.now();
  const { bookmark } = await store.add("https://studio.test/", now);
  await store.update(bookmark.id, {
    health: "live",
    screenshot: "old.jpg",
    page_fingerprint: await pageFingerprint(html, "https://studio.test/"),
  });
  await store
    .stmt(
      "UPDATE jobs SET status='scheduled',run_at=? WHERE bookmark_id=?",
      now + 864e5,
      bookmark.id,
    )
    .run();
  return bookmark.id;
}

test("the fingerprint ignores digits, tokens in scripts and asset query strings", async () => {
  const a = page("Our work since 2019. 12 projects.");
  const b = page("Our work since 2026. 40 projects.").replace("?v=3", "?v=9");
  assert.equal(
    await pageFingerprint(a, "https://s.test/"),
    await pageFingerprint(b, "https://s.test/"),
  );
  assert.notEqual(
    await pageFingerprint(a, "https://s.test/"),
    await pageFingerprint(page("A new homepage"), "https://s.test/"),
  );
  const signals = pageSignals(
    `<meta property='og:image' content='/og.png'><link href="/x.css" rel="stylesheet"><script src="https://cdn.test/a.js?1"></script>`,
    "https://s.test/",
  );
  assert.equal(signals.ogImage, "/og.png");
  assert.deepEqual(signals.assets, ["/x.css", "https://cdn.test/a.js"]);
});

test("refresh keeps an unchanged page without browser time", async (t) => {
  const html = page("Hello");
  const s = site(t, html);
  const id = await captured(s.store, html);
  const body = await s.refresh(id);
  assert.equal(body.result, "unchanged");
  assert.deepEqual(s.ran, []);
  const capture = await s.store
    .stmt("SELECT status FROM jobs WHERE bookmark_id=? AND type='capture'", id)
    .first();
  assert.equal(capture.status, "scheduled");
  const row = await s.store.raw(id);
  assert.ok(row.checked_at);
  const health = await s.store
    .stmt("SELECT run_at FROM jobs WHERE bookmark_id=? AND type='health'", id)
    .first();
  assert.equal(health.run_at, row.next_check_at);
});

test("refresh captures a changed page first in the queue", async (t) => {
  const html = page("Hello");
  const s = site(t, html);
  const id = await captured(s.store, html);
  s.set(page("A redesigned homepage"));
  const body = await s.refresh(id);
  assert.equal(body.result, "capturing");
  assert.deepEqual(s.ran, ["process"]);
  assert.ok(
    body.bookmark.jobs.some(
      (j) => j.type === "capture" && j.status === "queued",
    ),
  );
  const capture = await s.store
    .stmt("SELECT run_at FROM jobs WHERE bookmark_id=? AND type='capture'", id)
    .first();
  assert.equal(capture.run_at, 0);
});

test("refresh reports a site that does not open and captures it once it is back", async (t) => {
  const html = page("Hello");
  const s = site(t, html);
  const id = await captured(s.store, html);
  s.set("", 0);
  assert.equal((await s.refresh(id)).result, "unavailable");
  assert.equal((await s.store.raw(id)).health, "suspect");
  s.set(html);
  // Same page as before, but it had been down, so the screenshot is retaken.
  assert.equal((await s.refresh(id)).result, "capturing");
  assert.equal((await s.store.raw(id)).health, "live");
});

test("settings switch scheduled screenshots and checks", async (t) => {
  const s = site(t, page("x"));
  const now = Date.now();
  const { bookmark } = await s.store.add("https://studio.test/", now);
  await s.store
    .stmt(
      "UPDATE jobs SET status='scheduled',run_at=? WHERE bookmark_id=?",
      now - 1,
      bookmark.id,
    )
    .run();
  const call = async (method, body) =>
    (
      await s.handler.fetch(
        new Request("https://rain.test/api/settings", {
          method,
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        { DB: s.DB },
        { waitUntil() {} },
      )
    ).json();
  const initial = await call("GET");
  assert.deepEqual(initial.settings, {
    recapture: "manual",
    healthChecks: "quarterly",
  });
  assert.equal(initial.limits.browserSeconds, 540);
  await s.store.schedule(now, 10, initial.settings);
  const statuses = async () =>
    (
      await s.store
        .stmt(
          "SELECT type,status FROM jobs WHERE bookmark_id=? ORDER BY type",
          bookmark.id,
        )
        .all()
    ).results.map((r) => `${r.type}:${r.status}`);
  assert.deepEqual(await statuses(), ["capture:scheduled", "health:queued"]);
  const changed = await call("PATCH", {
    recapture: "scheduled",
    healthChecks: "off",
  });
  assert.deepEqual(changed.settings, {
    recapture: "scheduled",
    healthChecks: "off",
  });
  await s.store.schedule(now, 10, changed.settings);
  assert.deepEqual(await statuses(), ["capture:queued", "health:queued"]);
});

test("a new screenshot classifies only sites without a category or earlier page text", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const now = Date.now();
  const deps = {
    now: () => now,
    random: () => 0,
    network: {
      request: async () => ({ status: 200 }),
      fetchPage: async () => ({
        status: 200,
        url: "https://a.test/",
        html: page("A"),
      }),
    },
    capture: async () => ({
      title: "A",
      description: "",
      content: "Text",
      image: new Uint8Array([1]),
    }),
  };
  const env = { DB, SCREENSHOTS: { async put() {} } };
  const tagJob = async (id) =>
    store
      .stmt("SELECT status FROM jobs WHERE bookmark_id=? AND type='tag'", id)
      .first();
  for (const [content, siteType, expectTag] of [
    ["Old text", "portfolio", false],
    ["", "portfolio", true],
    ["Old text", null, true],
  ]) {
    const { bookmark } = await store.add(
      `https://${Math.random().toString(36).slice(2)}.test/`,
      now,
    );
    await store.update(bookmark.id, { content, site_type: siteType });
    await store
      .stmt(
        "UPDATE jobs SET status='scheduled',run_at=? WHERE bookmark_id=?",
        now + 864e5,
        bookmark.id,
      )
      .run();
    await store.enqueue(bookmark.id, "capture", now);
    assert.equal(await processOne(env, deps), true);
    const row = await store.raw(bookmark.id);
    assert.ok(row.page_fingerprint);
    assert.equal(
      !!(await tagJob(bookmark.id)),
      expectTag,
      `${content}/${siteType}`,
    );
  }
});

test("long waits drift by up to 10 percent, short retries stay exact", () => {
  const now = 0;
  const day = 86400000;
  assert.equal(
    spreadDate(90 * day, now, () => 0.5),
    90 * day + 4.5 * day,
  );
  assert.equal(
    spreadDate(90 * day, now, () => 0),
    90 * day,
  );
  assert.equal(
    spreadDate(7 * day, now, () => 0.9),
    7 * day,
  );
});

test("the migration spreads clustered checks and screenshots", () => {
  const sqlite = new DatabaseSync(":memory:");
  const files = readdirSync(new URL("../cloud/migrations/", import.meta.url))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const read = (f) =>
    readFileSync(new URL(`../cloud/migrations/${f}`, import.meta.url), "utf8");
  for (const f of files.filter((f) => f < "0010")) sqlite.exec(read(f));
  const day = 86400000;
  const later = Date.now() + 88 * day;
  const insert = sqlite.prepare(
    "INSERT INTO bookmarks(id,url,capture_url,title,created_at,next_check_at,next_screenshot_at) VALUES(?,?,?,?,1,?,?)",
  );
  for (let i = 0; i < 300; i++)
    insert.run(
      `b${i}`,
      `https://${i}.test/`,
      `https://${i}.test/`,
      "S",
      later,
      later + 90 * day,
    );
  sqlite.exec(read(files.find((f) => f.startsWith("0010"))));
  sqlite.exec(read(files.find((f) => f.startsWith("0011"))));
  const days = (type) =>
    sqlite
      .prepare(
        "SELECT COUNT(DISTINCT run_at / 86400000) n, MAX(c) peak FROM (SELECT run_at, COUNT(*) OVER (PARTITION BY run_at / 86400000) c FROM jobs WHERE type=?)",
      )
      .get(type);
  const health = days("health");
  const capture = days("capture");
  assert.ok(health.n > 80, `health spread over ${health.n} days`);
  assert.ok(health.peak <= 10, `health peak ${health.peak}`);
  assert.ok(capture.n > 120, `capture spread over ${capture.n} days`);
  const mismatched = sqlite
    .prepare(
      "SELECT COUNT(*) n FROM bookmarks b JOIN jobs j ON j.bookmark_id=b.id AND j.type='health' WHERE b.next_check_at<>j.run_at",
    )
    .get();
  assert.equal(mismatched.n, 0);
  assert.equal(
    sqlite.prepare("SELECT value FROM settings WHERE key='recapture'").get()
      .value,
    "manual",
  );
  sqlite.close();
});
