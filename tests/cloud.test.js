import test from "node:test";
import assert from "node:assert/strict";
import { CloudStore, batchRunAt } from "../cloud/store.js";
import { processOne } from "../cloud/jobs.js";
import { createHandler } from "../cloud/index.js";
import { createD1 } from "./helpers.js";
import { extensionOrigin } from "../shared/extension.js";

function setup(t) {
  const DB = createD1();
  t.after(() => DB.close());
  const images = new Map();
  const env = {
    DB,
    AI: {},
    SCREENSHOTS: {
      async put(key, image) {
        images.set(key, image);
      },
      async get(key) {
        return images.has(key) ? { body: images.get(key) } : null;
      },
      async delete(key) {
        images.delete(key);
      },
    },
  };
  return { env, store: new CloudStore(DB), images };
}

test("cloud pipeline persists screenshots, schedules both intervals and preserves manual tags", async (t) => {
  const { env, store, images } = setup(t);
  let clock = Date.parse("2026-11-18T10:00:00Z");
  const { bookmark: b } = await store.add("https://example.com/article", clock);
  // The saved page itself is captured, and its type is guessed from the address.
  assert.equal(b.capture_url, "https://example.com/article");
  assert.equal(b.url, "https://example.com/article");
  assert.equal(b.page_type, null);
  const deps = {
    now: () => clock,
    random: () => 0,
    network: { request: async () => ({ status: 200 }) },
    capture: async () => ({
      title: "A real homepage",
      description: "Description",
      content: "Design tools",
      image: new Uint8Array([1, 2, 3]),
    }),
    tagger: async () => ({
      siteType: "portfolio",
      topics: ["design", "technology", "web design"],
    }),
  };
  await processOne(env, deps);
  await processOne(env, deps);
  await processOne(env, deps);
  let saved = await store.item(b.id);
  assert.ok(saved.screenshot);
  assert.equal(images.size, 1);
  assert.equal(
    new Date(saved.next_screenshot_at).toISOString(),
    "2027-05-18T10:00:00.000Z",
  );
  assert.equal(
    new Date(saved.next_check_at).toISOString(),
    "2027-02-18T10:00:00.000Z",
  );
  // Words outside the industry vocabulary never come from the classifier.
  assert.deepEqual(
    saved.tags.map((t) => t.tag),
    ["design", "technology"],
  );
  // The owner's own tags survive a new classification.
  await store.setLabels(b.id, ["Effects", "effects ", "design"]);
  await store.enqueue(b.id, "tag", clock);
  await processOne(env, deps);
  assert.deepEqual(
    (await store.item(b.id)).tags.map((t) => t.tag),
    ["design", "effects", "technology"],
  );
  await store.setTags(b.id, ["My tag"]);
  await store.enqueue(b.id, "tag", clock);
  await processOne(env, deps);
  assert.deepEqual((await store.item(b.id)).tags, [
    { tag: "my tag", source: "manual" },
  ]);
  const before = saved.screenshot;
  await store.enqueue(b.id, "capture", clock);
  await processOne(env, {
    ...deps,
    capture: async () => {
      throw new Error("HTTP 403");
    },
  });
  saved = await store.item(b.id);
  assert.equal(saved.screenshot, before);
  assert.match(saved.capture_error, /403/);
});

test("exhausted capture budgets leave jobs untouched and never call the browser", async (t) => {
  const { env, store } = setup(t);
  const clock = Date.parse("2026-11-18T10:00:00Z");
  const { bookmark: b } = await store.add("https://example.com/", clock);
  await store.db
    .prepare("UPDATE jobs SET status='done' WHERE type='health'")
    .run();
  assert.equal(await store.reserve("browser_seconds", 540, 540, clock), true);
  assert.equal(await store.reserve("browser_seconds", 1, 540, clock), false);
  let calls = 0;
  await processOne(env, {
    now: () => clock,
    capture: async () => {
      calls++;
    },
    network: {},
  });
  assert.equal(calls, 0);
  const job = await store
    .stmt("SELECT * FROM jobs WHERE bookmark_id=? AND type='capture'", b.id)
    .first();
  assert.equal(job.status, "queued");
  assert.equal(job.attempts, 0);
  assert.equal(job.error, null);
  assert.equal(job.run_at, clock);
});

test("cloud runner lock and expired job lease prevent concurrent duplication and recover interrupted work", async (t) => {
  const { store } = setup(t);
  const clock = Date.now();
  assert.equal(await store.acquire("first", clock), true);
  assert.equal(await store.acquire("second", clock), false);
  assert.equal(await store.acquire("second", clock + 180001), true);
  await store.unlock("first");
  assert.equal(await store.acquire("third", clock + 180002), false);
  await store.unlock("second");
  await store.add("https://example.com", clock);
  const job = await store.takeJob(clock);
  assert.equal(job.status, "running");
  await store.schedule(clock + 180001);
  assert.equal(
    (await store.stmt("SELECT status FROM jobs WHERE id=?", job.id).first())
      .status,
    "queued",
  );
});

test("archive is reversible and suppresses background work", async (t) => {
  const { store } = setup(t);
  const { bookmark: b } = await store.add("https://example.com");
  await store.update(b.id, { archived_at: Date.now() });
  assert.equal(await store.takeJob(Date.now()), null);
  await store.schedule(Date.now());
  assert.equal(await store.takeJob(Date.now()), null);
  await store.update(b.id, { archived_at: null });
  await store.schedule(Date.now());
  assert.ok(await store.takeJob(Date.now()));
  const result = await store.add("https://example.com/#duplicate");
  assert.equal(result.duplicate, true);
  assert.equal((await store.list()).length, 1);
});

test("cloud API fails closed without Access and protects all screenshot and export paths", async (t) => {
  const { env } = setup(t);
  const handler = createHandler();
  const ctx = { waitUntil() {} };
  for (const route of [
    "/",
    "/api/bookmarks",
    "/api/export",
    "/screenshots/anything.jpg",
  ]) {
    const response = await handler.fetch(
      new Request(`https://library.example.com${route}`),
      env,
      ctx,
    );
    assert.equal(response.status, 503);
  }
  env.ACCESS_TEAM = "example";
  env.ACCESS_AUD = "audience";
  env.ALLOWED_EMAIL = "test@example.com";
  assert.equal(
    (
      await handler.fetch(
        new Request("https://library.example.com/api/bookmarks"),
        env,
        ctx,
      )
    ).status,
    401,
  );
});

test("API duplicate handling, manual tags, origin checks and import errors retain valid records", async (t) => {
  const { env } = setup(t);
  const tasks = [];
  const handler = createHandler({
    auth: async () => null,
    networkFactory: () => ({
      validate: async (url) => {
        if (url.includes("localhost"))
          throw new Error("Private address blocked.");
      },
    }),
    process: async () => false,
  });
  const ctx = {
    waitUntil(p) {
      tasks.push(p);
    },
  };
  const req = (path, method = "GET", body, headers = {}) =>
    handler.fetch(
      new Request(`https://library.example.com${path}`, {
        method,
        headers: { "content-type": "application/json", ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
      ctx,
    );
  const first = await req("/api/bookmarks", "POST", {
    url: "https://example.com/saved",
  });
  assert.equal(first.status, 201);
  const b = (await first.json()).bookmark;
  const duplicate = await req("/api/bookmarks", "POST", {
    url: "https://example.com/saved#same",
  });
  assert.equal((await duplicate.json()).duplicate, true);
  // A new address moves the site and its screenshot there; an address the
  // library already holds is refused.
  const holder = (
    await (
      await req("/api/bookmarks", "POST", { url: "https://example.com/other" })
    ).json()
  ).bookmark;
  const taken = await req(`/api/bookmarks/${b.id}`, "PATCH", {
    url: "https://example.com/other",
  });
  assert.equal(taken.status, 409);
  // The refusal names the field, so the edit window shows it there.
  assert.equal((await taken.json()).field, "url");
  // An address that only differs in spelling from the site's own is not taken.
  const same = await req(`/api/bookmarks/${b.id}`, "PATCH", {
    url: "https://example.com/saved#again",
  });
  assert.equal(same.status, 200);
  const readdressed = await req(`/api/bookmarks/${b.id}`, "PATCH", {
    url: "https://example.com/about",
  });
  const movedSite = (await readdressed.json()).bookmark;
  assert.equal(movedSite.url, "https://example.com/about");
  assert.equal(movedSite.capture_url, "https://example.com/about");
  assert.ok(
    movedSite.jobs.some((j) => j.type === "capture" && j.status === "queued"),
  );
  await req(`/api/bookmarks/${holder.id}`, "DELETE");
  await req(`/api/bookmarks/${b.id}`, "PATCH", {
    url: "https://example.com/saved",
  });
  const patched = await req(`/api/bookmarks/${b.id}`, "PATCH", {
    siteType: "portfolio",
    tags: ["Design", "  technology "],
    labels: ["Portfolio Ideas", "SPI"],
  });
  assert.deepEqual(
    (await patched.json()).bookmark.tags.map((t) => t.tag),
    ["design", "portfolio ideas", "spi", "technology"],
  );
  // Saving industries keeps the owner's tags, and the reverse.
  const industriesOnly = await req(`/api/bookmarks/${b.id}`, "PATCH", {
    tags: ["design"],
  });
  assert.deepEqual(
    (await industriesOnly.json()).bookmark.tags.map((t) => t.tag),
    ["design", "portfolio ideas", "spi"],
  );
  // Rename spi into an existing tag (a merge), then undo it.
  const tagsChange = (changes) => req("/api/tags", "POST", { changes });
  assert.equal(
    (
      await tagsChange([
        { tag: "spi", remove: [b.id] },
        { tag: "Portfolio ideas", add: [b.id] },
      ])
    ).status,
    200,
  );
  const merged = await (
    await req(`/api/bookmarks/${b.id}`, "PATCH", {})
  ).json();
  assert.deepEqual(
    merged.bookmark.tags.map((t) => t.tag),
    ["design", "portfolio ideas"],
  );
  await tagsChange([{ tag: "spi", add: [b.id] }]);
  const undone = await (
    await req(`/api/bookmarks/${b.id}`, "PATCH", {})
  ).json();
  assert.deepEqual(
    undone.bookmark.tags.map((t) => t.tag),
    ["design", "portfolio ideas", "spi"],
  );
  assert.equal(
    (await tagsChange([{ tag: "design", remove: [b.id] }])).status,
    400,
  );
  assert.equal(
    (
      await req(
        "/api/bookmarks",
        "POST",
        { url: "https://example.com" },
        { origin: "https://attacker.example" },
      )
    ).status,
    403,
  );
  // The extension may add sites, even as a cross-site request, and nothing else.
  const fromExtension = {
    origin: extensionOrigin,
    "sec-fetch-site": "cross-site",
  };
  const extensionAdd = await req(
    "/api/bookmarks",
    "POST",
    { url: "https://example.com/saved" },
    fromExtension,
  );
  assert.equal(extensionAdd.status, 200);
  assert.equal((await extensionAdd.json()).duplicate, true);
  assert.equal(
    (await req("/api/bookmarks", "GET", undefined, fromExtension)).status,
    403,
  );
  assert.equal(
    (await req("/api/tags", "POST", { changes: [] }, fromExtension)).status,
    403,
  );
  const lookup = await req(
    `/api/extension/lookup?url=${encodeURIComponent("https://example.com/saved")}`,
    "GET",
    undefined,
    fromExtension,
  );
  assert.equal(lookup.status, 200);
  const found = await lookup.json();
  assert.equal(found.bookmark.url, "https://example.com/saved");
  const tracked = await req(
    `/api/extension/lookup?url=${encodeURIComponent("https://example.com/saved?utm_source=ig&fbclid=x")}`,
    "GET",
    undefined,
    fromExtension,
  );
  const cleaned = await tracked.json();
  assert.equal(cleaned.url, "https://example.com/saved");
  assert.equal(cleaned.bookmark.url, "https://example.com/saved");
  assert.ok(found.categories.some((c) => c.value === "landing" && c.label));
  assert.ok(found.industries.includes("design"));
  assert.ok(Array.isArray(found.labels));
  const missing = await req(
    `/api/extension/lookup?url=${encodeURIComponent("https://nowhere.example/")}`,
    "GET",
    undefined,
    fromExtension,
  );
  assert.equal((await missing.json()).bookmark, null);
  const edited = await req(
    `/api/bookmarks/${found.bookmark.id}`,
    "PATCH",
    { labels: ["From Tidy"] },
    fromExtension,
  );
  assert.equal(edited.status, 200);
  assert.ok(
    (await edited.json()).bookmark.tags.some((t) => t.tag === "from tidy"),
  );
  assert.equal(
    (
      await req(
        `/api/bookmarks/${found.bookmark.id}/tag`,
        "POST",
        undefined,
        fromExtension,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req(
        "/api/bookmarks",
        "POST",
        { url: "https://example.com" },
        { origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      )
    ).status,
    403,
  );
  const imported = await req("/api/import", "POST", {
    bookmarks: [
      { url: "https://example.org", title: "My saved title" },
      { url: "http://localhost/" },
    ],
  });
  const result = await imported.json();
  assert.equal(result.added, 1);
  assert.equal(result.errors.length, 1);
  // An imported site waits for the local batch; the cloud never takes its capture.
  const importedId = (
    await env.DB.prepare("SELECT id FROM bookmarks WHERE url=?")
      .bind("https://example.org/")
      .first()
  ).id;
  const held = await env.DB.prepare(
    "SELECT status,run_at FROM jobs WHERE bookmark_id=? AND type='capture'",
  )
    .bind(importedId)
    .first();
  assert.equal(held.status, "queued");
  assert.equal(held.run_at, batchRunAt);
  assert.equal(
    (await new CloudStore(env.DB).takeJob(Date.now(), ["capture"]))
      ?.bookmark_id === importedId,
    false,
  );
  // Asking for it again brings it forward.
  assert.equal(
    (await req(`/api/bookmarks/${importedId}/capture`, "POST")).status,
    200,
  );
  assert.ok(
    (
      await env.DB.prepare(
        "SELECT run_at FROM jobs WHERE bookmark_id=? AND type='capture'",
      )
        .bind(importedId)
        .first()
    ).run_at < batchRunAt,
  );
  // The owner adds an industry of their own. A word used as a tag elsewhere
  // becomes an industry there too, and the classifier never removes it.
  const other = (
    await (
      await req("/api/bookmarks", "POST", { url: "https://example.net/" })
    ).json()
  ).bookmark;
  await req(`/api/bookmarks/${other.id}`, "PATCH", { labels: ["SaaS"] });
  const own = await (
    await req(`/api/bookmarks/${b.id}`, "PATCH", { tags: ["design", "SaaS"] })
  ).json();
  assert.deepEqual(
    own.bookmark.tags.filter((t) => t.tag === "saas").map((t) => t.source),
    ["industry"],
  );
  const otherNow = await (
    await req(`/api/bookmarks/${other.id}`, "PATCH", {})
  ).json();
  assert.deepEqual(
    otherNow.bookmark.tags.map((t) => [t.tag, t.source]),
    [["saas", "industry"]],
  );
  const known = await (
    await req(
      `/api/extension/lookup?url=${encodeURIComponent("https://example.net/")}`,
      "GET",
      undefined,
      fromExtension,
    )
  ).json();
  assert.ok(known.industries.includes("saas"));
  assert.ok(known.industries.includes("ai"));
  assert.equal(known.industries.at(-1), "other");
  assert.ok(!known.labels.includes("saas"));
  assert.equal((await tagsChange([{ tag: "saas", add: [b.id] }])).status, 400);
  // A label with the same name is not added as a second copy.
  await req(`/api/bookmarks/${other.id}`, "PATCH", { labels: ["saas", "x"] });
  const relabelled = await (
    await req(`/api/bookmarks/${other.id}`, "PATCH", {})
  ).json();
  assert.deepEqual(
    relabelled.bookmark.tags.map((t) => [t.tag, t.source]),
    [
      ["saas", "industry"],
      ["x", "manual"],
    ],
  );
  const store = new CloudStore(env.DB);
  await store.setClassification(
    other.id,
    { siteType: "landing", topics: ["technology"] },
    "auto",
  );
  assert.ok((await store.item(other.id)).tags.some((t) => t.tag === "saas"));
  // An own category and an own page type are kept as written, built-in ones
  // by their value; the lookup offers them in alphabetical order.
  const typed = await (
    await req(`/api/bookmarks/${other.id}`, "PATCH", {
      siteType: "  Case Studies ",
      pageType: "article",
    })
  ).json();
  assert.equal(typed.bookmark.site_type, "case studies");
  assert.equal(typed.bookmark.page_type, "article");
  assert.equal(
    (await req(`/api/bookmarks/${other.id}`, "PATCH", { siteType: "  " }))
      .status,
    400,
  );
  const offered = await (
    await req(
      `/api/extension/lookup?url=${encodeURIComponent("https://example.net/journal/x")}&article=1`,
      "GET",
      undefined,
      fromExtension,
    )
  ).json();
  const categoryValues = offered.categories.map((c) => c.value);
  assert.ok(categoryValues.includes("case studies"));
  assert.equal(categoryValues.at(-1), "other");
  assert.equal(
    offered.categories.find((c) => c.value === "blog").label,
    "Media",
  );
  assert.deepEqual(
    offered.categories.slice(0, 2).map((c) => c.label),
    ["Case studies", "Collection"],
  );
  assert.equal(offered.pageType, "article");
  assert.ok(offered.pages.some((p) => p.value === "article"));
  // Tidy's picture becomes the screenshot of the page it was taken on.
  const jpeg = `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3))}`;
  const snapshot = (pageUrl) =>
    req(
      `/api/bookmarks/${other.id}/snapshot`,
      "POST",
      {
        pageUrl,
        image: jpeg,
        title: "Example net",
        content: "Page text",
        fonts: ["Inter"],
        colors: [{ hex: "#ffffff", role: "background" }],
      },
      fromExtension,
    );
  const elsewhere = await (await snapshot("https://example.net/other")).json();
  assert.equal(elsewhere.saved, false);
  const pictured = await (await snapshot("https://example.net/")).json();
  assert.equal(pictured.saved, true);
  assert.ok(pictured.bookmark.screenshot);
  assert.deepEqual(pictured.bookmark.fonts, ["Inter"]);
  // The cloud does not take the same picture again.
  assert.ok(!pictured.bookmark.jobs.some((j) => j.type === "capture"));
  // A tag carries an icon from the set or an emoji; null brings back the base.
  const icon = (tag, value, headers) =>
    req("/api/tag-icons", "PUT", { tag, icon: value }, headers);
  assert.deepEqual((await (await req("/api/tag-icons")).json()).icons, {});
  assert.deepEqual((await (await icon(" Design ", "palette")).json()).icons, {
    design: "palette",
  });
  assert.deepEqual(
    (await (await icon("music", "🎵", fromExtension)).json()).icons,
    { design: "palette", music: "🎵" },
  );
  assert.equal((await icon("design", "not-an-icon")).status, 400);
  assert.equal((await icon("design", "ab")).status, 400);
  assert.equal((await icon("design", "🎵🎵")).status, 400);
  await icon("music", null);
  const looked = await (
    await req(
      `/api/extension/lookup?url=${encodeURIComponent("https://example.net/")}`,
      "GET",
      undefined,
      fromExtension,
    )
  ).json();
  assert.deepEqual(looked.icons, { design: "palette" });
  // Categories, page types and industries move on every site at once; the
  // sites that moved come back so the change can be undone.
  const facet = (body) => req("/api/facets", "POST", body);
  const moved = (
    await (
      await facet({ field: "category", from: "case studies", to: "Long Reads" })
    ).json()
  ).moved;
  assert.deepEqual(moved, [other.id]);
  assert.equal((await store.raw(other.id)).site_type, "long reads");
  assert.equal((await store.raw(other.id)).site_type_locked, 1);
  await facet({
    field: "category",
    from: "long reads",
    to: "case studies",
    ids: moved,
  });
  assert.equal((await store.raw(other.id)).site_type, "case studies");
  await facet({ field: "page", from: "article", to: null });
  assert.equal((await store.raw(other.id)).page_type, null);
  assert.equal(
    (await facet({ field: "page", from: "  ", to: null })).status,
    400,
  );
  const exported = (await (await req("/api/export")).json()).bookmarks;
  assert.equal(exported.length, 3);
  assert.equal(
    exported.find((item) => item.url === "https://example.org/").title,
    "My saved title",
  );
  await Promise.all(tasks);
});

test("cloud maintenance runs separately from reading the full library", async (t) => {
  const { env } = setup(t);
  let work = 0;
  const handler = createHandler({
    auth: async () => null,
    process: async () => {
      work++;
    },
  });
  const ctx = { waitUntil: () => {} };
  assert.equal(
    (
      await handler.fetch(
        new Request("https://example.com/api/bookmarks"),
        env,
        ctx,
      )
    ).status,
    200,
  );
  assert.equal(work, 0);
  assert.equal(
    (
      await handler.fetch(
        new Request("https://example.com/api/maintenance", {
          method: "POST",
          headers: { origin: "https://example.com" },
        }),
        env,
        ctx,
      )
    ).status,
    202,
  );
  assert.equal(work, 0);
  const pending = [];
  await handler.scheduled({}, env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  assert.equal(work, 1);
});

test("quota-limited captures cannot block available health checks", async (t) => {
  const { env, store } = setup(t),
    clock = Date.parse("2026-11-19T10:00:00Z");
  const { bookmark } = await store.add("https://example.com/", clock);
  await store.db.prepare("UPDATE jobs SET run_at=0 WHERE type='capture'").run();
  await store.reserve("browser_seconds", 540, 540, clock);
  let checked = 0;
  await processOne(env, {
    now: () => clock,
    capture: async () => {
      throw Error("browser should be skipped");
    },
    network: {
      request: async () => {
        checked++;
        return { status: 200 };
      },
    },
  });
  assert.equal(checked, 1);
  assert.equal((await store.raw(bookmark.id)).health, "live");
  assert.equal(
    (
      await store
        .stmt(
          "SELECT attempts FROM jobs WHERE bookmark_id=? AND type='capture'",
          bookmark.id,
        )
        .first()
    ).attempts,
    0,
  );
});

test("rules classify clear sites without reserving model budget", async (t) => {
  const { env, store } = setup(t),
    clock = Date.parse("2026-11-23T14:00:00Z");
  const { bookmark } = await store.add(
    "https://www.instagram.com/civilians.space/",
    clock,
  );
  await store.db.prepare("DELETE FROM jobs").run();
  await store.enqueue(bookmark.id, "tag", 0);
  await processOne(env, {
    now: () => clock,
    tagger: async () => {
      throw Error("the model should be skipped");
    },
  });
  const saved = await store.raw(bookmark.id);
  assert.equal(saved.site_type, "social");
  assert.equal(saved.tag_error, null);
  const usage = await store
    .stmt("SELECT amount FROM daily_usage WHERE kind='ai_neurons'")
    .first();
  assert.equal(usage?.amount ?? 0, 0);
});

test("a saved page gets a guessed page type", async (t) => {
  const { store } = setup(t);
  const type = async (url) => (await store.add(url)).bookmark.page_type;
  assert.equal(await type("https://example.com/"), "home");
  assert.equal(await type("https://example.com/en/"), "home");
  assert.equal(await type("https://example.com/blog/a-post"), "article");
  assert.equal(await type("https://example.com/work/brand-x"), "case-study");
  assert.equal(await type("https://example.com/pricing"), "pricing");
  assert.equal(await type("https://example.com/blog"), null);
});

test("deleting sites removes them, their pictures and their feed entries", async (t) => {
  const { env, store, images } = setup(t);
  const handler = createHandler({
    auth: async () => null,
    networkFactory: () => ({ validate: async () => {} }),
    process: async () => false,
  });
  const req = (path, method = "GET", body) =>
    handler.fetch(
      new Request(`https://library.example.com${path}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
      { waitUntil() {} },
    );
  const add = async (url) =>
    (await (await req("/api/bookmarks", "POST", { url })).json()).bookmark;
  const one = await add("https://one.example/");
  const two = await add("https://two.example/");
  const three = await add("https://three.example/");
  await store.update(one.id, { screenshot: `${one.id}-picture.jpg` });
  images.set(`${one.id}-picture.jpg`, new Uint8Array([1]));
  await store.setLabels(one.id, ["kept"]);
  const since = await store.latestSeq();
  assert.equal((await req(`/api/bookmarks/${one.id}`, "DELETE")).status, 200);
  assert.equal(await store.raw(one.id), null);
  assert.equal(images.size, 0);
  const feed = await (await req(`/api/changes?since=${since}`)).json();
  assert.deepEqual(feed.removed, [one.id]);
  assert.equal((await req(`/api/bookmarks/${one.id}`, "DELETE")).status, 404);
  // Several at once.
  // The library has no archive.
  assert.equal(
    (
      await req("/api/bookmarks/bulk", "POST", {
        ids: [two.id, three.id],
        action: "archive",
      })
    ).status,
    400,
  );
  assert.equal((await store.raw(two.id)).archived_at, null);
  await req("/api/bookmarks/bulk", "POST", {
    ids: [two.id, three.id],
    action: "delete",
  });
  assert.equal((await store.list()).length, 0);
  assert.equal(
    (await req("/api/bookmarks/bulk", "POST", { ids: [], action: "delete" }))
      .status,
    400,
  );
});

test("a font is renamed and taken away on every site, and undo puts it back", async (t) => {
  const { store } = setup(t);
  const { bookmark: a } = await store.add("https://a.example.com/");
  const { bookmark: b } = await store.add("https://b.example.com/");
  await store.update(a.id, {
    fonts_json: JSON.stringify(["ABCArizonaFlare", "Inter"]),
  });
  await store.update(b.id, { fonts_json: JSON.stringify(["Inter"]) });
  const renamed = await store.moveFacet("font", "Inter", "Inter Display");
  assert.deepEqual(renamed.sort(), [a.id, b.id].sort());
  assert.deepEqual(JSON.parse((await store.raw(a.id)).fonts_json), [
    "ABC Arizona Flare",
    "Inter Display",
  ]);
  assert.equal((await store.raw(a.id)).fonts_locked, 1);
  const removed = await store.moveFacet("font", "ABC Arizona Flare", null);
  assert.deepEqual(removed, [a.id]);
  await store.moveFacet("font", null, "ABC Arizona Flare", removed);
  assert.ok(
    JSON.parse((await store.raw(a.id)).fonts_json).includes(
      "ABC Arizona Flare",
    ),
  );
});

test("a gone page moves the screenshot to the home page, and a refusal is not retried", async (t) => {
  const { env, store } = setup(t);
  const clock = Date.parse("2026-11-30T10:00:00Z");
  const { bookmark: b } = await store.add("https://example.com/old/page", clock);
  await store.db.prepare("UPDATE jobs SET status='done' WHERE type='health'").run();
  const capture = (status) => async () => {
    throw Object.assign(
      new Error(`Screenshot unavailable: website returned HTTP ${status}.`),
      { final: true },
    );
  };
  const asked = [];
  const network = {
    request: async (url) => {
      asked.push(url);
      return { status: 200 };
    },
  };
  await processOne(env, { now: () => clock, capture: capture(404), network });
  assert.deepEqual(asked, ["https://example.com/"]);
  assert.equal((await store.raw(b.id)).capture_url, "https://example.com/");
  const job = () =>
    store.stmt("SELECT * FROM jobs WHERE bookmark_id=? AND type='capture'", b.id).first();
  assert.equal((await job()).status, "queued");
  // The home page answers 403 to the browser: the job waits for the site's
  // next date instead of trying again within the hour.
  await processOne(env, { now: () => clock, capture: capture(403), network });
  assert.equal((await job()).status, "failed");
  assert.match((await store.raw(b.id)).capture_error, /HTTP 403/);
});

test("page data without a picture fills only what a site lacks and classifies it again", async (t) => {
  const { env, store } = setup(t);
  const { saveSnapshot } = await import("../cloud/snapshot.js");
  const clock = Date.parse("2026-11-30T12:00:00Z");
  const { bookmark: b } = await store.add("https://blocked.example/", clock);
  // A site the cloud browser could not read: a category guessed from its
  // title, a description, no text, fonts or colours.
  await store.update(b.id, {
    site_type: "landing",
    description: "Saved description",
    content: "",
    fonts_json: "[]",
    colors_json: "[]",
    tagged_at: clock,
  });
  await store.db.prepare("UPDATE jobs SET status='done' WHERE bookmark_id=?").bind(b.id).run();
  const result = await saveSnapshot(env, store, b.id, {
    pageUrl: "https://blocked.example/",
    title: "Other title",
    description: "Page description",
    content: "Text from the page",
    fonts: ["Inter"],
    colors: [{ hex: "#123456", role: "accent" }],
  }, clock);
  assert.equal(result.saved, true);
  const after = await store.raw(b.id);
  assert.equal(after.screenshot, null);
  assert.equal(after.description, "Saved description");
  assert.equal(after.content, "Text from the page");
  assert.deepEqual(JSON.parse(after.fonts_json), ["Inter"]);
  assert.equal(JSON.parse(after.colors_json)[0].hex, "#123456");
  const tag = await store
    .stmt("SELECT status FROM jobs WHERE bookmark_id=? AND type='tag'", b.id)
    .first();
  assert.equal(tag.status, "queued");
  // Sent again, nothing the site now has is replaced.
  await saveSnapshot(env, store, b.id, {
    pageUrl: "https://blocked.example/",
    content: "Other text",
    fonts: ["Arial"],
  }, clock);
  const again = await store.raw(b.id);
  assert.equal(again.content, "Text from the page");
  assert.deepEqual(JSON.parse(again.fonts_json), ["Inter"]);
});

test("a picture of a human check is refused and keeps the site as it was", async (t) => {
  const { env, store } = setup(t);
  const { saveSnapshot } = await import("../cloud/snapshot.js");
  const clock = Date.parse("2026-11-30T13:00:00Z");
  const { bookmark: b } = await store.add("https://guarded.example/", clock);
  const jpeg = `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1))}`;
  const result = await saveSnapshot(env, store, b.id, {
    pageUrl: "https://guarded.example/",
    image: jpeg,
    title: "Security check",
    content: "Enter the characters shown above",
  }, clock);
  assert.equal(result.saved, false);
  const after = await store.raw(b.id);
  assert.equal(after.screenshot, null);
  assert.notEqual(after.title, "Security check");
  assert.equal(after.content, "");
});

test("a profile the cloud cannot open takes the owner's picture and keeps it", async (t) => {
  // Instagram answers the cloud's browser 404 for a profile (no login), so the
  // cloud moved the site's pictures to the home page. The owner's browser
  // opens the profile: that picture is the site's, and a later 404 in the
  // cloud does not move it home again.
  const { env, store } = setup(t);
  const { saveSnapshot } = await import("../cloud/snapshot.js");
  const clock = Date.parse("2026-12-02T12:00:00Z");
  const profile = "https://www.instagram.com/livekindred/";
  const { bookmark: b } = await store.add(profile, clock);
  await store.db.prepare("UPDATE jobs SET status='done' WHERE type='health'").run();
  const notFound = async () => {
    throw Object.assign(
      new Error("Screenshot unavailable: website returned HTTP 404."),
      { final: true },
    );
  };
  const network = { request: async () => ({ status: 200 }) };
  await processOne(env, { now: () => clock, capture: notFound, network });
  assert.equal((await store.raw(b.id)).capture_url, "https://www.instagram.com/");
  const jpeg = `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1))}`;
  const saved = await saveSnapshot(env, store, b.id, {
    pageUrl: profile,
    image: jpeg,
    title: "Kindred",
  }, clock);
  assert.equal(saved.saved, true);
  const after = await store.raw(b.id);
  assert.equal(after.capture_url, profile);
  assert.ok(after.screenshot);
  // The next capture of the profile fails the same way; the picture stays.
  await store.db
    .prepare("UPDATE jobs SET status='queued', run_at=? WHERE bookmark_id=? AND type='capture'")
    .bind(clock, b.id)
    .run();
  await processOne(env, { now: () => clock, capture: notFound, network });
  const later = await store.raw(b.id);
  assert.equal(later.capture_url, profile);
  assert.equal(later.screenshot, after.screenshot);
  // A page of another site is still refused.
  const elsewhere = await saveSnapshot(env, store, b.id, {
    pageUrl: "https://www.instagram.com/someone.else/",
    image: jpeg,
  }, clock);
  assert.equal(elsewhere.saved, false);
});
