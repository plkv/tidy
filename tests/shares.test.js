import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../cloud/index.js";
import { libraryCacheKey } from "../cloud/library-cache.js";

const base = "https://tidy.example.com";
const shot = (n) =>
  `${"a".repeat(8)}-aaaa-aaaa-aaaa-${String(n).padStart(12, "0")}-${"b".repeat(8)}-bbbb-bbbb-bbbb-${String(n).padStart(12, "0")}.jpg`;
function site(id, extra = {}) {
  return {
    id,
    url: `https://${id}.example/`,
    capture_url: `https://${id}.example/`,
    title: id,
    site_type: "portfolio",
    page_type: null,
    fonts: ["Inter"],
    colors: [{ hex: "#2f6fe0", role: "background" }],
    description: "private notes about " + id,
    created_at: 1,
    sources: [{ collection: "Secret client folder", sourceId: "r1" }],
    source_collection: "Secret client folder",
    archived_at: null,
    health: "live",
    health_error: null,
    http_status: 200,
    screenshot: null,
    og_image_url: null,
    capture_error: null,
    tag_error: null,
    tags: [
      { tag: "design", source: "model" },
      { tag: "my private label", source: "manual" },
    ],
    jobs: [],
    ...extra,
  };
}
const library = [
  site("beta", { screenshot: shot(1), created_at: 2 }),
  site("alpha", { og_image_url: "https://alpha.example/og.png" }),
  site("landing", { site_type: "landing", screenshot: shot(2) }),
  site("down", { health: "dead", health_error: "HTTP 500", http_status: 500 }),
  site("gone", { archived_at: 5 }),
];

function kv(entries = {}) {
  const store = new Map(Object.entries(entries));
  const read = (key, type) => {
    const entry = store.get(key);
    if (!entry) return null;
    return type === "json" ? JSON.parse(entry.value) : entry.value;
  };
  return {
    store,
    async get(key, options) {
      return read(key, typeof options === "string" ? options : options?.type);
    },
    async getWithMetadata(key, options) {
      const entry = store.get(key);
      if (!entry) return { value: null, metadata: null };
      if (options?.type === "stream")
        return {
          value: new Response(entry.value).body,
          metadata: entry.metadata,
        };
      return { value: entry.value, metadata: entry.metadata };
    },
    async put(key, value, options = {}) {
      store.set(key, { value, metadata: options.metadata ?? null });
    },
    async delete(key) {
      store.delete(key);
    },
  };
}
function environment() {
  return {
    AUTH_MODE: "password",
    SITE_PASSWORD: "test-password",
    SESSION_SECRET: "s".repeat(64),
    IMAGES: kv({
      [libraryCacheKey]: {
        value: JSON.stringify({ bookmarks: library }),
        metadata: { etag: '"base-1"', seq: 1 },
      },
      [shot(1)]: { value: "jpeg-one", metadata: { contentType: "image/jpeg" } },
      [shot(2)]: { value: "jpeg-two", metadata: { contentType: "image/jpeg" } },
    }),
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/index.html")
          return new Response(
            '<html><head><title>Tidy</title></head><body><div id="root"></div></body></html>',
            {
              headers: { "content-type": "text/html" },
            },
          );
        if (path.startsWith("/screenshots/"))
          return new Response(null, { status: 404 });
        return new Response("asset " + path);
      },
    },
    DB: {
      prepare: () => {
        throw new Error("A shared link must not read the database.");
      },
    },
  };
}
// The owner's calls skip the password; the public ones go through it.
const owner = createHandler({ auth: async () => null });
const visitor = createHandler();
const call = (handler, env, path, init = {}) =>
  handler.fetch(new Request(base + path, init), env, { waitUntil() {} });
async function share(env, view) {
  const response = await call(owner, env, "/api/shares", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ view }),
  });
  assert.equal(response.status, 201);
  return (await response.json()).share;
}

test("a shared link shows only public facts about the sites its view picks", async () => {
  const env = environment();
  const { token, view } = await share(env, {
    siteType: "portfolio",
    sort: "name",
    query: "",
  });
  assert.match(token, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(view, { siteType: "portfolio", sort: "name" });
  const response = await call(visitor, env, `/s/${token}/data`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  const data = await response.json();
  // Down and archived sites stay out; the order is the shared one.
  assert.deepEqual(
    data.bookmarks.map((b) => b.id),
    ["alpha", "beta"],
  );
  const text = JSON.stringify(data);
  for (const secret of ["private notes", "Secret client folder", "my private label", "health"])
    assert.ok(!text.includes(secret), secret);
  assert.deepEqual(Object.keys(data.bookmarks[0]).sort(), [
    "colors",
    "created_at",
    "fonts",
    "id",
    "og_image_url",
    "page_type",
    "screenshot",
    "site_type",
    "tags",
    "title",
    "url",
  ]);
  assert.deepEqual(data.bookmarks[0].tags, [{ tag: "design", source: "model" }]);
});

test("a shared link serves pictures of its own sites only", async () => {
  const env = environment();
  const { token } = await share(env, { siteType: "portfolio" });
  const own = await call(visitor, env, `/s/${token}/screenshots/${shot(1)}`);
  assert.equal(own.status, 200);
  assert.equal(await own.text(), "jpeg-one");
  // The landing page is in the library but not in this selection.
  assert.equal(
    (await call(visitor, env, `/s/${token}/screenshots/${shot(2)}`)).status,
    404,
  );
  const preview = await call(visitor, env, `/s/${token}/preview/alpha`);
  assert.equal(preview.status, 302);
  assert.equal(preview.headers.get("location"), "https://alpha.example/og.png");
  assert.equal(
    (await call(visitor, env, `/s/${token}/preview/landing`)).status,
    404,
  );
  // The library's own picture addresses still need the password.
  assert.equal(
    (await call(visitor, env, `/screenshots/${shot(1)}`)).status,
    401,
  );
});

test("the shared page opens without the password, and a removed link stops working", async () => {
  const env = environment();
  const { token } = await share(env, { tag: "design" });
  const page = await call(visitor, env, `/s/${token}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="root"/);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(
    (await call(visitor, env, "/assets/index-abc123.js")).status,
    200,
  );
  assert.equal((await call(visitor, env, "/api/shares")).status, 401);
  const list = await (await call(owner, env, "/api/shares")).json();
  assert.deepEqual(
    list.shares.map((s) => s.token),
    [token],
  );
  const removed = await call(owner, env, `/api/shares/${token}`, {
    method: "DELETE",
  });
  assert.equal(removed.status, 200);
  assert.equal((await call(visitor, env, `/s/${token}/data`)).status, 404);
  assert.deepEqual((await (await call(owner, env, "/api/shares")).json()).shares, []);
});

test("a link cannot share private views, and unknown links find nothing", async () => {
  const env = environment();
  for (const view of [{ filter: "dead" }, { problem: "timeout" }, { sort: "random" }]) {
    const response = await call(owner, env, "/api/shares", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ view }),
    });
    assert.equal(response.status, 400, JSON.stringify(view));
  }
  assert.equal(
    (await call(visitor, env, `/s/${"x".repeat(22)}/data`)).status,
    404,
  );
  assert.equal((await call(visitor, env, "/s/short")).status, 404);
  assert.equal(
    (await call(visitor, env, `/s/${"x".repeat(22)}/data`, { method: "POST" }))
      .status,
    405,
  );
});

test("an equal view keeps its link, and undo brings a removed link back", async () => {
  const env = environment();
  const first = await share(env, { siteType: "portfolio", sort: "newest" });
  const again = await share(env, { siteType: "portfolio" });
  assert.equal(again.token, first.token);
  await call(owner, env, `/api/shares/${first.token}`, { method: "DELETE" });
  const restored = await call(owner, env, "/api/shares", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ view: first.view, token: first.token }),
  });
  assert.equal((await restored.json()).share.token, first.token);
  assert.equal((await call(visitor, env, `/s/${first.token}/data`)).status, 200);
  // A token in use or of the wrong shape cannot be taken.
  for (const token of [first.token, "short"]) {
    const taken = await call(owner, env, "/api/shares", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ view: { tag: "design" }, token }),
    });
    assert.equal(taken.status, 400, token);
  }
});

test("a link's page carries its name, count and preview picture for chats", async () => {
  const env = environment();
  const response = await call(owner, env, "/api/shares", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      view: { siteType: "portfolio" },
      title: 'Portfolio <b>"best"</b>',
    }),
  });
  const { token } = (await response.json()).share;
  let html = await (await call(visitor, env, `/s/${token}`)).text();
  assert.match(html, /<title>Portfolio &lt;b&gt;&quot;best&quot;&lt;\/b&gt;<\/title>/);
  assert.match(html, /property="og:description" content="2 sites"/);
  assert.doesNotMatch(html, /og:image/);
  // The owner's browser saves the picture; only a JPEG is taken.
  const refused = await call(owner, env, `/api/shares/${token}/card`, {
    method: "PUT",
    body: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  });
  assert.equal(refused.status, 400);
  const saved = await call(owner, env, `/api/shares/${token}/card`, {
    method: "PUT",
    body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
  });
  assert.equal(saved.status, 200);
  html = await (await call(visitor, env, `/s/${token}`)).text();
  assert.match(
    html,
    new RegExp(`property="og:image" content="${base}/s/${token}/card.jpg"`),
  );
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  const card = await call(visitor, env, `/s/${token}/card.jpg`);
  assert.equal(card.status, 200);
  assert.equal(card.headers.get("content-type"), "image/jpeg");
  // A removed link takes its picture with it.
  await call(owner, env, `/api/shares/${token}`, { method: "DELETE" });
  assert.equal((await call(visitor, env, `/s/${token}/card.jpg`)).status, 404);
  assert.equal((await call(visitor, env, `/s/${token}`)).status, 404);
});
