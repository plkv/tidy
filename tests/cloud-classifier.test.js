import test from "node:test";
import assert from "node:assert/strict";
import { CloudStore } from "../cloud/store.js";
import { processOne, neuronReserve } from "../cloud/jobs.js";
import {
  tagWebsite,
  neuronsUsed,
  classificationModel,
} from "../cloud/services.js";
import { createD1 } from "./helpers.js";

const bookmark = {
  capture_url: "https://studio.example.com/",
  title: "Studio",
  description: "A brand design agency for food companies.",
  content: "We are a creative agency working with restaurants.",
  site_type_locked: 0,
};
const usage = { prompt_tokens: 600, completion_tokens: 25 };

test("the cloud classifier calls Workers AI twice and reports neurons", async () => {
  const calls = [];
  const env = {
    AI: {
      async run(model, input) {
        calls.push({ model, input });
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  siteType: "portfolio",
                  topics: ["food"],
                }),
              },
            },
          ],
          usage,
        };
      },
    },
  };
  let neurons = 0;
  const result = await tagWebsite(env, bookmark, [], (n) => (neurons += n));
  assert.equal(result.siteType, "portfolio");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.model === classificationModel));
  assert.ok(calls.every((c) => c.input.response_format.type === "json_schema"));
  assert.ok(Math.abs(neurons - 2 * neuronsUsed(usage)) < 1e-9);
  assert.ok(neurons > 5 && neurons < 10);
});

test("the native response shape and disagreement both still count neurons", async () => {
  let pass = 0;
  const env = {
    AI: {
      async run() {
        pass++;
        return {
          response: {
            siteType: pass === 1 ? "portfolio" : "landing",
            topics: [],
          },
          usage,
        };
      },
    },
  };
  let neurons = 0;
  // No rule or collection speaks for either answer, so the site goes to review.
  const neutral = {
    ...bookmark,
    capture_url: "https://ideas.example.com/",
    description: "Ideas for the coming years.",
    content: "Hello.",
  };
  await assert.rejects(
    tagWebsite(env, neutral, [], (n) => (neurons += n)),
    (e) =>
      e.code === "CLASSIFICATION_REVIEW" &&
      e.message.includes("portfolio and landing"),
  );
  assert.ok(neurons > 5);
});

test("a tag job reserves neurons and keeps only what the passes used", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const now = Date.now();
  const { bookmark: b } = await store.add("https://agency.example.com", now);
  await store.update(b.id, { description: bookmark.description });
  await store
    .stmt(
      "UPDATE jobs SET status='scheduled',run_at=? WHERE bookmark_id=?",
      now + 864e5,
      b.id,
    )
    .run();
  await store.enqueue(b.id, "tag", now);
  const ran = await processOne(
    { DB },
    {
      now: () => now,
      tagger: async (_env, _b, _existing, onUsage) => {
        onUsage(3.4);
        onUsage(3.5);
        return { siteType: "portfolio", topics: ["design"] };
      },
    },
  );
  assert.equal(ran, true);
  const day = new Date(now).toISOString().slice(0, 10);
  const used = await store
    .stmt(
      "SELECT amount FROM daily_usage WHERE day=? AND kind='ai_neurons'",
      day,
    )
    .first();
  assert.equal(used.amount, 7);
  assert.ok(used.amount < neuronReserve);
  assert.equal((await store.item(b.id)).site_type, "portfolio");
});

test("an exhausted neuron budget defers classification without calling the model", async (t) => {
  const DB = createD1();
  t.after(() => DB.close());
  const store = new CloudStore(DB);
  const now = Date.now();
  const { bookmark: b } = await store.add("https://late.example.com", now);
  await store
    .stmt(
      "UPDATE jobs SET status='scheduled',run_at=? WHERE bookmark_id=?",
      now + 864e5,
      b.id,
    )
    .run();
  await store.enqueue(b.id, "tag", now);
  await store.reserve("ai_neurons", 8990, 9000, now);
  let called = false;
  const ran = await processOne(
    { DB },
    {
      now: () => now,
      tagger: async () => {
        called = true;
      },
    },
  );
  assert.equal(ran, false);
  assert.equal(called, false);
  assert.ok(!(await store.runnableTypes(now)).includes("tag"));
});
