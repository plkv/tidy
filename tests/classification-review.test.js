import test from "node:test";
import assert from "node:assert/strict";
import { createWorker } from "../server/worker.js";

test("a disputed classification stays unpublished and is held for review without retry loops", async (t) => {
  let queued = true,
    completed = false,
    failed = false,
    classification;
  const row = { id: "site", tags_locked: 0, tagged_at: null, site_type: null };
  const store = {
    takeJob: () =>
      queued
        ? ((queued = false), { id: "job", bookmark_id: "site", type: "tag" })
        : null,
    raw: () => row,
    db: { prepare: () => ({ all: () => [] }) },
    setClassification: (_id, value) => {
      classification = value;
    },
    update: (_id, patch) => Object.assign(row, patch),
    complete: () => {
      completed = true;
    },
    fail: () => {
      failed = true;
    },
  };
  const worker = createWorker(
    store,
    {},
    {},
    {
      tagger: async () => {
        const e = new Error("Needs review");
        e.code = "CLASSIFICATION_REVIEW";
        throw e;
      },
      now: () => 1234,
    },
  );
  t.after(() => worker.stop());
  assert.equal(await worker.runOne(), true);
  assert.deepEqual(classification, { siteType: null, topics: [] });
  assert.equal(row.tagged_at, 1234);
  assert.equal(row.tag_error, "Needs review");
  assert.equal(completed, true);
  assert.equal(failed, false);
});

test("a disputed new answer leaves a site's earlier category and tags in place", async (t) => {
  let queued = true,
    cleared = false;
  const row = {
    id: "site",
    tags_locked: 0,
    tagged_at: null,
    site_type: "landing",
  };
  const store = {
    takeJob: () =>
      queued
        ? ((queued = false), { id: "job", bookmark_id: "site", type: "tag" })
        : null,
    raw: () => row,
    db: { prepare: () => ({ all: () => [] }) },
    setClassification: () => {
      cleared = true;
    },
    update: (_id, patch) => Object.assign(row, patch),
    complete: () => {},
    fail: () => {},
  };
  const worker = createWorker(
    store,
    {},
    {},
    {
      tagger: async () => {
        const e = new Error("Needs review");
        e.code = "CLASSIFICATION_REVIEW";
        throw e;
      },
      now: () => 1234,
    },
  );
  t.after(() => worker.stop());
  assert.equal(await worker.runOne(), true);
  assert.equal(cleared, false);
  assert.equal(row.site_type, "landing");
  assert.equal(row.tag_error, "Needs review");
});
