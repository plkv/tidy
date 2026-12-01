import test from "node:test";
import assert from "node:assert/strict";
import { checkedClassification } from "../shared/classification.js";
import {
  collectionPriors,
  decideWithoutModel,
  parkedDomain,
  priorCategories,
  ruleCategory,
} from "../shared/classification-rules.js";
import { tagWebsite } from "../cloud/services.js";

const site = (description, extra = {}) => ({
  title: "Site",
  description,
  content: "",
  capture_url: "https://site.test/",
  site_type_locked: 0,
  ...extra,
});

test("other from one pass counts as abstaining, not as a conflict", () => {
  assert.deepEqual(
    checkedClassification(
      { siteType: "landing", topics: ["fintech"] },
      { siteType: "other", topics: [] },
      site("Payments for teams."),
    ),
    { siteType: "landing", topics: ["fintech"] },
  );
  assert.throws(
    () =>
      checkedClassification(
        { siteType: "other", topics: [] },
        { siteType: "other", topics: [] },
        site("Hello."),
      ),
    (e) => e.code === "CLASSIFICATION_REVIEW",
  );
});

test("a rule or a consistent collection picks one of the two answers, never a third", () => {
  const studio = site("An independent brand design studio based in Lisbon.");
  assert.equal(ruleCategory(studio).siteType, "portfolio");
  assert.equal(
    checkedClassification(
      { siteType: "portfolio", topics: ["design"] },
      { siteType: "landing", topics: ["design"] },
      studio,
      { rule: ruleCategory(studio) },
    ).siteType,
    "portfolio",
  );
  const neutral = site("Ideas for the coming years.");
  assert.equal(
    checkedClassification(
      { siteType: "tools", topics: ["technology"] },
      { siteType: "landing", topics: ["technology", "finance"] },
      neutral,
      { priors: ["landing"] },
    ).siteType,
    "landing",
  );
  assert.throws(
    () =>
      checkedClassification(
        { siteType: "tools", topics: [] },
        { siteType: "landing", topics: [] },
        neutral,
        { priors: ["shop"] },
      ),
    (e) =>
      e.message ===
      "Classification needs review. The checks chose tools and landing.",
  );
});

test("collection priors need a large, consistent collection", () => {
  const library = [];
  for (let i = 0; i < 18; i++)
    library.push({ site_type: "landing", sources: [{ collection: "SaaS" }] });
  library.push({ site_type: "tools", sources: [{ collection: "SaaS" }] });
  assert.equal(collectionPriors(library).size, 0);
  library.push({ site_type: "landing", sources: [{ collection: "SaaS" }] });
  const priors = collectionPriors(library);
  assert.equal(priors.get("SaaS"), "landing");
  assert.deepEqual(
    priorCategories(
      { sources_json: JSON.stringify([{ collection: "SaaS" }]) },
      priors,
    ),
    ["landing"],
  );
});

test("parked and resold domains are recognised without flagging passing mentions", () => {
  assert.equal(parkedDomain(site("This domain may be for sale.")), true);
  assert.equal(
    parkedDomain(site("vosk.works ships with Moz DA 17. Listed at $100.")),
    true,
  );
  assert.equal(
    parkedDomain({
      ...site(""),
      content: "Index of / Name Last Modified Size",
    }),
    true,
  );
  assert.equal(
    parkedDomain(site("Online casinos reviewed with bonus math.")),
    true,
  );
  assert.equal(
    parkedDomain({
      ...site("A studio for brands."),
      content: "Clients: Durango casino & resort branding.",
    }),
    false,
  );
  assert.equal(
    parkedDomain(site("This startup is betting on fitness events.")),
    false,
  );
});

test("clear cases skip Workers AI entirely", async () => {
  const env = {
    AI: {
      async run() {
        throw new Error("The model must not be called.");
      },
    },
  };
  assert.deepEqual(
    await tagWebsite(
      env,
      site("Good Type Foundry offers retail and custom typefaces."),
    ),
    { siteType: "fonts", topics: ["design"] },
  );
  assert.deepEqual(
    await tagWebsite(
      env,
      site("A curated collection of the best landing page design inspiration."),
    ),
    { siteType: "collection", topics: ["design"] },
  );
  assert.deepEqual(
    await tagWebsite(
      env,
      site("CPGD is the consumer packaged goods directory."),
    ),
    { siteType: "collection", topics: [] },
  );
  await assert.rejects(
    tagWebsite(
      env,
      site(
        "Find information and relevant links for this domain. This domain may be for sale.",
      ),
    ),
    (e) => e.code === "PARKED_DOMAIN",
  );
  assert.equal(decideWithoutModel(site("We build payment software.")), null);
});

test("the address decides an empty studio page and social profiles skip the model", () => {
  assert.deepEqual(
    decideWithoutModel({
      ...site("Made with Framer"),
      url: "https://studiojud.com/",
    }),
    { siteType: "portfolio", topics: ["design"] },
  );
  assert.equal(
    decideWithoutModel({
      ...site("Made with Framer"),
      url: "https://hellostudio.framer.website/",
    }),
    null,
  );
  assert.deepEqual(
    decideWithoutModel({
      ...site("Create an account or log in to Instagram"),
      url: "https://www.instagram.com/someone/",
    }),
    { siteType: "social", topics: [] },
  );
  // With page text, the address only settles a disagreement.
  assert.equal(
    decideWithoutModel({
      ...site(
        "Building meaningful brands, websites and apps for global businesses.",
      ),
      url: "https://ohmy.studio/",
      content: "x ".repeat(200),
    }),
    null,
  );
});

test("system interface fonts and fallback faces are not listed as the site's fonts", async () => {
  const { canonicalFontNames } = await import("../shared/font-names.js");
  assert.deepEqual(
    canonicalFontNames([
      ".SF NS",
      "Segoe UI",
      "SF Pro Display",
      "Times",
      "custom_157067",
      "Inter",
      "Times New Roman",
      "TRIAL Riegla",
    ]),
    ["Inter", "Times New Roman", "Riegla"],
  );
});

test("a job board only settles a disagreement", () => {
  const board = site("If You Could Jobs is a creative jobs board.");
  assert.equal(decideWithoutModel(board), null);
  assert.equal(ruleCategory(board)?.siteType, "jobs");
});
