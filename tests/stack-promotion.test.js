import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Store } from "../server/store.js";
import {
  visibleSourceCollections,
  sourceCollections,
} from "../shared/source-collections.js";

test("promoting a stack hides only its filter and retains all source memberships", () => {
  const b = {
    source_collection: "web: Health",
    sources: [
      {
        collection: "web: Health",
        sourceId: "1",
        createdAt: 123,
        promoted: true,
        promotedTo: { industry: "health" },
      },
      { collection: "Reference", sourceId: "2", createdAt: 456 },
    ],
  };
  assert.deepEqual(sourceCollections(b), ["web: Health", "Reference"]);
  assert.deepEqual(visibleSourceCollections(b), ["Reference"]);
  assert.equal(b.sources[0].createdAt, 123);
});
test("curated industries survive automatic classification without freezing the unreviewed category", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "stack-facets-"));
  const store = new Store(dir);
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { bookmark: b } = store.add("https://example.com");
  store.setCuratedFacets(b.id, { industry: "health" });
  store.setClassification(b.id, { siteType: "landing", topics: ["crypto"] });
  assert.equal(store.item(b.id).site_type, "landing");
  assert.deepEqual(
    store.item(b.id).tags.map((x) => x.tag),
    ["health"],
  );
  assert.equal(store.raw(b.id).industry_locked, 1);
  store.setCuratedFacets(b.id, { category: "landing" });
  store.setClassification(b.id, { siteType: "shop", topics: ["crypto"] });
  assert.equal(store.item(b.id).site_type, "landing");
  assert.deepEqual(
    store.item(b.id).tags.map((x) => x.tag),
    ["health"],
  );
});

test("imported descriptions can enter checked classification without waiting for screenshots", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "stack-metadata-"));
  const store = new Store(dir);
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { bookmark: b } = store.add("https://example.com");
  store.update(b.id, {
    description: "An independent type foundry selling original typefaces.",
    content: "",
  });
  store.schedule();
  assert.equal(
    store.db
      .prepare("SELECT status FROM jobs WHERE bookmark_id=? AND type='tag'")
      .get(b.id).status,
    "queued",
  );
  assert.equal(store.raw(b.id).screenshot, null);
});

test("ambiguous migrated sources stay searchable and can be confirmed without losing provenance", async (t) => {
  const { needsClassificationReview } =
    await import("../shared/source-collections.js");
  const { importRowSchema, sourceMetadata, exportSource } =
    await import("../shared/import-bookmarks.js");
  const dir = await mkdtemp(path.join(tmpdir(), "stack-review-"));
  const store = new Store(dir);
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { bookmark: b } = store.add("https://example.com");
  const source = {
    sourceId: "123",
    collection: "Fonts",
    createdAt: 1000,
    migrationReview: true,
  };
  store.update(b.id, {
    source_collection: "Fonts",
    sources_json: JSON.stringify([source]),
  });
  assert.equal(needsClassificationReview(store.item(b.id)), true);
  assert.deepEqual(visibleSourceCollections(store.item(b.id)), []);
  assert.deepEqual(sourceCollections(store.item(b.id)), ["Fonts"]);
  const exported = exportSource(store.item(b.id));
  const parsed = importRowSchema.parse({ url: b.url, ...exported });
  assert.equal(
    JSON.parse(sourceMetadata(parsed).sources_json)[0].migrationReview,
    true,
  );
  store.setCuratedFacets(b.id, { industry: "design" }, "manual");
  assert.equal(needsClassificationReview(store.item(b.id)), true);
  store.setCuratedFacets(
    b.id,
    { category: "fonts", industry: "design" },
    "manual",
  );
  const confirmed = store.item(b.id);
  assert.equal(needsClassificationReview(confirmed), false);
  assert.deepEqual(visibleSourceCollections(confirmed), []);
  assert.equal(confirmed.sources[0].sourceId, "123");
  assert.equal(confirmed.sources[0].createdAt, 1000);
});

test("a capture interrupted by application shutdown is requeued without a false screenshot failure", async (t) => {
  const { createWorker } = await import("../server/worker.js");
  const dir = await mkdtemp(path.join(tmpdir(), "stack-shutdown-"));
  const store = new Store(dir);
  let rejectCapture;
  let started;
  const entered = new Promise((resolve) => (started = resolve));
  const capture = {
    capture: () =>
      new Promise((_, reject) => {
        rejectCapture = reject;
        started();
      }),
  };
  const worker = createWorker(
    store,
    capture,
    { request: async () => ({ status: 200 }) },
    { tagger: async () => ({ siteType: "landing", topics: [] }) },
  );
  t.after(async () => {
    await worker.stop();
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { bookmark: b } = store.add("https://example.com");
  const tick = worker.tick();
  await entered;
  const stopping = worker.stop();
  rejectCapture(new Error("Browser closed during shutdown"));
  await stopping;
  await tick;
  const job = store.db
    .prepare(
      "SELECT status,attempts,error FROM jobs WHERE bookmark_id=? AND type='capture'",
    )
    .get(b.id);
  assert.equal(job.status, "queued");
  assert.equal(job.attempts, 0);
  assert.equal(job.error, null);
  assert.equal(store.raw(b.id).capture_error, null);
});

test("an in-flight classifier cannot return a manually confirmed record to review", async (t) => {
  const { createWorker } = await import("../server/worker.js");
  const dir = await mkdtemp(path.join(tmpdir(), "stack-inflight-"));
  const store = new Store(dir);
  let rejectTag;
  let entered;
  const started = new Promise((resolve) => (entered = resolve));
  const { bookmark: b } = store.add("https://example.com");
  store.update(b.id, { description: "An independent font foundry" });
  store.db.prepare("UPDATE jobs SET status='done'").run();
  store.schedule();
  store.db
    .prepare("UPDATE jobs SET status='done' WHERE type IN ('capture','health')")
    .run();
  const worker = createWorker(
    store,
    { capture: async () => {} },
    { request: async () => ({ status: 200 }) },
    {
      tagger: () =>
        new Promise((_, reject) => {
          rejectTag = reject;
          entered();
        }),
    },
  );
  t.after(async () => {
    await worker.stop();
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const tick = worker.tick();
  await started;
  store.setCuratedFacets(
    b.id,
    { category: "fonts", industry: "design" },
    "manual",
  );
  const error = new Error("Classification needs review");
  error.code = "CLASSIFICATION_REVIEW";
  rejectTag(error);
  await tick;
  assert.equal(store.raw(b.id).site_type, "fonts");
  assert.equal(store.raw(b.id).tag_error, null);
  assert.equal(store.raw(b.id).tags_locked, 1);
});
