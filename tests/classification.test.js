import test from "node:test";
import assert from "node:assert/strict";
import { normalizeClassification } from "../shared/classification.js";
import { cleanTags } from "../server/domain.js";
test("portfolio industry is design regardless of case-study content", () => {
  assert.deepEqual(
    normalizeClassification({
      siteType: "portfolio",
      topics: ["fintech", "crypto", "ai_prompt_driven_development"],
    }),
    { siteType: "portfolio", topics: ["design"] },
  );
});
test("classification only accepts the agreed category and industry vocabularies", () => {
  assert.throws(() =>
    normalizeClassification({
      siteType: "performance platform",
      topics: ["health"],
    }),
  );
  assert.deepEqual(
    normalizeClassification({
      siteType: "landing",
      topics: ["ai_prompt_driven_development", "fintech", "crypto"],
    }),
    { siteType: "landing", topics: ["fintech", "crypto"] },
  );
  assert.deepEqual(
    cleanTags(["real_estate", "real estate", " product_design "]),
    ["real estate", "product design"],
  );
});

test("a studio and a person showing their work are both portfolio", () => {
  for (const description of [
    "Acme is a design consultancy specializing in visual identity.",
    "I am a designer working with a creative studio and fintech clients.",
  ])
    assert.equal(
      normalizeClassification(
        { siteType: "portfolio", topics: ["design"] },
        { description },
      ).siteType,
      "portfolio",
    );
  assert.deepEqual(
    normalizeClassification(
      { siteType: "portfolio", topics: ["photography"] },
      { description: "Portraits and editorial photography." },
    ).topics,
    ["photography"],
  );
});

test("independent review withholds disputed categories and industries", async () => {
  const { checkedClassification } = await import("../shared/classification.js");
  assert.throws(
    () =>
      checkedClassification(
        { siteType: "portfolio", topics: ["design"] },
        { siteType: "landing", topics: ["food"] },
      ),
    (e) => e.code === "CLASSIFICATION_REVIEW",
  );
  assert.deepEqual(
    checkedClassification(
      { siteType: "landing", topics: ["fintech"] },
      { siteType: "landing", topics: ["technology"] },
    ),
    { siteType: "landing", topics: [] },
  );
  assert.deepEqual(
    checkedClassification(
      { siteType: "shop", topics: ["homeware"] },
      { siteType: "shop", topics: ["homeware"] },
    ),
    { siteType: "shop", topics: ["homeware"] },
  );
});

test("specialist categories support tools and font websites in both checks", async () => {
  const { classificationSchema, checkedClassification } =
    await import("../shared/classification.js");
  for (const category of ["tools", "fonts"]) {
    assert.ok(classificationSchema.properties.siteType.enum.includes(category));
    assert.deepEqual(
      checkedClassification(
        { siteType: category, topics: ["design"] },
        { siteType: category, topics: ["design"] },
      ),
      { siteType: category, topics: ["design"] },
    );
  }
  for (const category of ["collection", "jobs", "social"])
    assert.ok(classificationSchema.properties.siteType.enum.includes(category));
});
