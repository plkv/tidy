// Measures Workers AI classification cost and agreement against manual labels.
// Usage: node scripts/measure-classification.mjs <library.sqlite> [sample=30]
// Reads a private SQLite copy, calls Workers AI on your account (free daily
// allowance) and writes qa/classification-cost-<date>.json. Never writes to D1.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { cf, account } from "./cloudflare.mjs";
import {
  classificationPrompt,
  classificationReviewPrompt,
  classificationSchema,
  classificationInput,
  normalizeClassification,
  siteTypes,
  topicVocabulary,
} from "../shared/classification.js";

const [file, sampleArg] = process.argv.slice(2);
if (!file) throw new Error("Pass the path to a private library SQLite copy.");
const sampleSize = Number(sampleArg ?? 30);
const LLM = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const EMBED = "@cf/baai/bge-m3";
// Published neuron rates per million tokens (pricing table snapshot; verify).
const RATES = { llmIn: 4119, llmOut: 34868, embedIn: 1075 };

const db = new DatabaseSync(file, { readOnly: true });
const labelled = db
  .prepare(
    `SELECT id,capture_url,title,description,content,site_type,site_type_locked FROM bookmarks
     WHERE archived_at IS NULL AND site_type_locked=1 AND site_type IS NOT NULL
     AND (description<>'' OR content<>'')`,
  )
  .all();
// Deterministic shuffle so reruns measure the same sample.
let seed = 20261122;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const shuffled = labelled
  .map((b) => [random(), b])
  .sort((a, b) => a[0] - b[0])
  .map(([, b]) => b);
const test = shuffled.slice(0, sampleSize);
const reference = shuffled.slice(sampleSize);

const ai = (model, body) =>
  cf(`accounts/${account}/ai/run/${model}`, "POST", body);
const embedText = (b) => classificationInput(b);

async function embed(bookmarks) {
  const vectors = [];
  let tokens = 0;
  for (let i = 0; i < bookmarks.length; i += 50) {
    const texts = bookmarks.slice(i, i + 50).map(embedText);
    const result = await ai(EMBED, { text: texts });
    vectors.push(...result.data);
    // bge-m3 does not report usage; estimate 4 characters per token.
    tokens += texts.reduce((sum, t) => sum + Math.ceil(t.length / 4), 0);
  }
  return { vectors, tokens };
}
const norm = (v) => Math.hypot(...v);
const cosine = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0) / (norm(a) * norm(b));

async function classify(bookmark, prompt) {
  const result = await ai(LLM, {
    messages: [
      { role: "system", content: prompt },
      { role: "user", content: classificationInput(bookmark) },
    ],
    response_format: { type: "json_schema", json_schema: classificationSchema },
    max_tokens: 120,
    temperature: 0.1,
  });
  const raw = result.choices?.[0]?.message?.content ?? result.response;
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  return {
    value: normalizeClassification(parsed, bookmark),
    usage: result.usage ?? {},
  };
}

const ref = await embed(reference);
const probe = await embed(test);
const rows = [];
for (const [index, bookmark] of test.entries()) {
  const neighbours = reference
    .map((r, i) => ({ type: r.site_type, score: cosine(probe.vectors[index], ref.vectors[i]) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 7);
  const votes = new Map();
  for (const n of neighbours) votes.set(n.type, (votes.get(n.type) ?? 0) + n.score);
  const [embeddingType] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
  let first, second, error;
  try {
    first = await classify(bookmark, classificationPrompt);
    second = await classify(
      bookmark,
      `${classificationReviewPrompt} Allowed categories: ${siteTypes.join(", ")}. Allowed industries: ${topicVocabulary.join(", ")}.`,
    );
  } catch (e) {
    error = e.message;
  }
  rows.push({
    id: bookmark.id,
    manual: bookmark.site_type,
    embedding: embeddingType,
    first: first?.value.siteType,
    second: second?.value.siteType,
    usage: [first?.usage, second?.usage],
    error,
  });
  process.stdout.write(".");
}
process.stdout.write("\n");

const ok = rows.filter((r) => !r.error);
const share = (list, pick) =>
  list.length ? +(list.filter(pick).length / list.length).toFixed(3) : null;
const sum = (pick) => ok.reduce((s, r) => s + pick(r), 0);
const inTokens = sum((r) => (r.usage[0]?.prompt_tokens ?? 0) + (r.usage[1]?.prompt_tokens ?? 0));
const outTokens = sum((r) => (r.usage[0]?.completion_tokens ?? 0) + (r.usage[1]?.completion_tokens ?? 0));
const llmPerSite = (inTokens * RATES.llmIn + outTokens * RATES.llmOut) / 1e6 / ok.length;
const embedPerSite = (probe.tokens / test.length) * RATES.embedIn / 1e6;
const twoPass = ok.filter((r) => r.first === r.second && r.first !== "other");
const hybrid = ok.filter((r) => r.first === r.embedding && r.first !== "other");
const summary = {
  measuredAt: new Date().toISOString(),
  models: { LLM, EMBED },
  rates: RATES,
  sample: ok.length,
  errors: rows.length - ok.length,
  reference: reference.length,
  accuracy: {
    firstPass: share(ok, (r) => r.first === r.manual),
    secondPass: share(ok, (r) => r.second === r.manual),
    embeddingNeighbours: share(ok, (r) => r.embedding === r.manual),
  },
  twoLlmPasses: {
    accepted: share(ok, (r) => twoPass.includes(r)),
    correctWhenAccepted: share(twoPass, (r) => r.first === r.manual),
  },
  llmPlusEmbedding: {
    accepted: share(ok, (r) => hybrid.includes(r)),
    correctWhenAccepted: share(hybrid, (r) => r.first === r.manual),
  },
  neuronsPerSite: {
    oneLlmPass: +(llmPerSite / 2).toFixed(2),
    twoLlmPasses: +llmPerSite.toFixed(2),
    embedding: +embedPerSite.toFixed(3),
  },
  oneTimeReferenceEmbeddingNeurons: +((ref.tokens * RATES.embedIn) / 1e6).toFixed(1),
  tokens: { llmInput: inTokens, llmOutput: outTokens, embedding: ref.tokens + probe.tokens },
};
mkdirSync(new URL("../qa/", import.meta.url), { recursive: true });
writeFileSync(
  new URL(`../qa/classification-cost-${summary.measuredAt.slice(0, 10)}.json`, import.meta.url),
  JSON.stringify({ summary, rows }, null, 2),
);
console.log(JSON.stringify(summary, null, 2));
