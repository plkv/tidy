import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../cloud/index.js";
import {
  libraryCacheKey,
  libraryQuotaKey,
  scheduledMaintenance,
  nextReset,
} from "../cloud/library-cache.js";
function setup() {
  const values = new Map([
    [
      libraryCacheKey,
      {
        value: JSON.stringify({
          bookmarks: [
            {
              id: "one",
              url: "https://example.com/",
              title: "Example",
              archived_at: null,
              tags: [],
              fonts: [],
              sources: [],
              colors: [],
            },
          ],
        }),
        metadata: { etag: '"cached"', savedAt: Date.now(), readOnly: true },
      },
    ],
  ]);
  return {
    IMAGES: {
      getWithMetadata: async (key) =>
        values.get(key) ?? { value: null, metadata: null },
      get: async (key, type) => {
        const v = values.get(key)?.value;
        return v && type === "json" ? JSON.parse(v) : (v ?? null);
      },
      put: async (key, value, options) =>
        values.set(key, { value, metadata: options?.metadata }),
      delete: async (key) => values.delete(key),
    },
    DB: {
      prepare: () => {
        throw Error("D1 must not be touched by cached reads");
      },
    },
  };
}
test("cached library polling and conditional requests never read D1 while the quota is exhausted", async () => {
  const env = setup(),
    handler = createHandler({ auth: async () => null }),
    ctx = { waitUntil: () => {} };
  for (let i = 0; i < 1000; i++) {
    const r = await handler.fetch(
      new Request("https://example.com/api/bookmarks", {
        headers: i ? { "if-none-match": '"cached"' } : {},
      }),
      env,
      ctx,
    );
    assert.equal(r.status, i ? 304 : 200);
    assert.equal(r.headers.get("x-library-read-only"), "true");
  }
  const write = await handler.fetch(
    new Request("https://example.com/api/bookmarks", {
      method: "POST",
      headers: { origin: "https://example.com" },
      body: '{"url":"https://new.example"}',
    }),
    env,
    ctx,
  );
  assert.equal(write.status, 503);
  assert.equal((await write.json()).readOnly, true);
  const refs = await handler.fetch(
    new Request("https://example.com/api/references?limit=2"),
    env,
    ctx,
  );
  assert.equal(refs.status, 200);
  const legacy = await handler.fetch(
    new Request("https://example.com/api/maintenance", { method: "POST" }),
    env,
    ctx,
  );
  assert.equal(legacy.status, 202);
});
test("quota exhaustion stops scheduled retries until UTC midnight", async () => {
  const env = setup();
  let work = 0;
  await scheduledMaintenance(
    env,
    {
      db: { prepare: () => ({}), batch: async () => {} },
      schedule: async () => {
        throw Error(
          "D1_ERROR: Your account has exceeded D1's free tier daily row read limit.",
        );
      },
    },
    async () => {
      work++;
    },
  );
  const state = await env.IMAGES.get(libraryQuotaKey, "json");
  assert.equal(state.retryAt, nextReset());
  await scheduledMaintenance(
    env,
    {
      schedule: async () => {
        throw Error("must not retry");
      },
    },
    async () => {
      work++;
    },
  );
  assert.equal(work, 0);
});

test("scheduled refresh restores editing after the daily quota reset", async (t) => {
  const env = setup();
  const reset = nextReset();
  await env.IMAGES.put(libraryQuotaKey, JSON.stringify({ retryAt: reset }));
  t.mock.timers.enable({ apis: ["Date"], now: reset + 1000 });
  let work = 0;
  const store = {
    db: { prepare: () => ({}), batch: async () => {} },
    schedule: async () => {},
    revision: async () => 42,
    latestSeq: async () => 42,
    list: async () => [{ id: "current", title: "Latest saved site" }],
  };
  await scheduledMaintenance(env, store, async () => {
    work++;
  });
  assert.equal(work, 1);
  assert.equal(await env.IMAGES.get(libraryQuotaKey), null);
  const { cachedLibraryResponse, readOnlyResponse } =
    await import("../cloud/library-cache.js");
  const response = await cachedLibraryResponse(
    new Request("https://example.com/api/bookmarks"),
    env,
  );
  assert.equal(response.headers.get("x-library-read-only"), "false");
  assert.equal((await response.json()).bookmarks[0].id, "current");
  assert.equal(await readOnlyResponse(env), null);
});
