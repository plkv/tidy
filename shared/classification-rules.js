// Deterministic category rules. They decide clear cases without spending
// Workers AI neurons and settle disagreements between the two model passes.
// Each rule reads what the owner says about themselves (title, description,
// start of the homepage), never client projects deeper in the page.

const identityOf = (b) =>
  `${b.title ?? ""} ${b.description ?? ""}`.replace(/\s+/g, " ").toLowerCase();
const introOf = (b) =>
  String(b.content ?? "")
    .slice(0, 1600)
    .replace(/\s+/g, " ")
    .toLowerCase();

const has = (text, pattern) => pattern.test(text);

// Site builders fill an empty description with their own slogan.
const builderBoilerplate =
  /^(?:made with framer|made in framer|cargo(?:\.site)?|built with readymag\b.*|make the web more like you|site builder for designers and artists|made in notion\b.*|this site is private|\.{3})$/i;
const meaningfulDescription = (b) => {
  const text = String(b.description ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return builderBoilerplate.test(text) ? "" : text;
};
// A page with no description of its own and almost no text gives the model
// nothing to read; the address is then the best evidence there is.
const isBlankPage = (b) =>
  meaningfulDescription(b).length < 20 &&
  String(b.content ?? "")
    .replace(/\s+/g, " ")
    .trim().length < 200;
const hostOf = (b) => {
  try {
    return new URL(b.url ?? b.capture_url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
// Builder subdomains and template galleries say nothing about the owner.
const hostedOnBuilder =
  /(?:^|\.)(?:framer\.(?:website|app|ai|wiki)|webflow\.io|readymag\.com|cargo\.site|cargocollective\.com|super\.site|notion\.site|behance\.net|tumblr\.com|netlify\.app|vercel\.app)$/;
const socialHosts =
  /^(?:www\.|m\.)?(?:instagram\.com|facebook\.com|x\.com|twitter\.com|tiktok\.com|linkedin\.com|t\.me|vk\.com|threads\.net|pinterest\.com)$/;

// Rules marked decisive were right on every reviewed site and on the agreed
// model labels (type foundries 100%, curated directories 95% with the rest
// being model mistakes), so they skip the model. The others only settle a
// disagreement between the two model passes.
// A rule marked decisiveWhenBlank decides alone only on a page without text.
/** @type {{ id: string, siteType: string, decisive?: boolean, decisiveWhenBlank?: boolean, test: (identity: string, intro: string, b: any) => boolean }[]} */
export const categoryRules = [
  {
    // A social profile is a page on someone else's platform, not a website.
    id: "social-profile",
    siteType: "social",
    decisive: true,
    test: (_id, _intro, b) => socialHosts.test(hostOf(b)),
  },
  {
    // studio in the address means a studio in about three of four saved sites
    // (fashion labels named studios being the usual exception).
    id: "studio-address",
    siteType: "portfolio",
    decisiveWhenBlank: true,
    test: (_id, _intro, b) => {
      const host = hostOf(b);
      return (
        /studio(?!s)/.test(host) &&
        !hostedOnBuilder.test(host) &&
        !socialHosts.test(host)
      );
    },
  },
  {
    id: "type-foundry",
    siteType: "fonts",
    decisive: true,
    test: (id) =>
      has(
        id,
        /\b(?:type|font) foundry\b|\btype-foundry\b|\bfoundry\b.*\btypefaces?\b|\btypefaces?\b.*\bfoundry\b|\bretail (?:fonts|typefaces)\b|\b(?:type|typeface|font) design (?:studio|agency)\b|\bfont (?:marketplace|shop|library)\b/,
      ),
  },
  {
    id: "storefront",
    siteType: "shop",
    test: (id, intro) =>
      has(
        intro,
        /\badd to (?:cart|bag|basket)\b|\bfree shipping\b|\bshop now\b/,
      ) &&
      has(id, /\b(?:shop|store|boutique|online store|e-?shop)\b/) &&
      !has(id, /\bfoundry\b|\btypefaces?\b|\bfonts?\b|\btemplates?\b/),
  },
  {
    id: "ai-product",
    siteType: "tools",
    test: (id) =>
      has(
        id,
        /\b(?:generate|create|make|design|build)\b[^.]{0,40}\b(?:with|using) ai\b|\bai[- ](?:image|video|music|voice|art|design|writing|content|website|app) (?:generator|tool|builder|platform)\b|\bai (?:assistant|copilot|chatbot)\b|\bgenerative ai (?:tool|platform|studio)\b/,
      ) &&
      !has(
        id,
        /\bagency\b|\bdesign partner\b|\bpayroll|\baccounting|\bprocurement|\bbank|\binsurance|\blegal\b/,
      ),
  },
  {
    id: "first-person-designer",
    siteType: "portfolio",
    test: (id, intro) =>
      has(
        id,
        /\b(?:i am|i'm|my name is|i design|i create|i work|i help)\b|\b(?:designer|art director|illustrator|photographer|developer|artist) (?:based|living|working) in\b|\bportfolio of\b|\bfreelance\b|\bindependent (?:designer|art director|creative director|illustrator)\b/,
      ) &&
      !has(id, /\b(?:we|our|agency)\b/) &&
      !has(intro, /\bour (?:team|clients|studio|agency)\b/),
  },
  {
    id: "design-studio",
    siteType: "portfolio",
    test: (id) =>
      has(
        id,
        /\b(?:design|creative|branding|brand|digital|web|motion|graphic|interactive|product design|independent|multidisciplinary|strategic|full[- ]service) (?:design )?(?:studio|agency|consultancy|collective)\b|\b(?:studio|agency) (?:for|specializ|specialis|focused|crafting|creating|building|helping|based)\b/,
      ) &&
      !has(
        id,
        /\b(?:i am|i'm|my name is|as an independent)\b|\b(?:type|typeface|font) design\b|\bfoundry\b|\bweb store\b|\bfreebies\b/,
      ),
  },
  {
    id: "publication",
    siteType: "blog",
    test: (id) =>
      has(
        id,
        /\b(?:magazine|newsletter|journal|blog|podcast)\b|\bonline publication\b/,
      ) &&
      !has(
        id,
        /\bstudio\b|\bagency\b|\bshop\b|\bstore\b|\bdesigner\b|\bphotographer\b|\bfoundry\b|\bserif\b|\bsans\b/,
      ),
  },
  {
    id: "design-gallery",
    siteType: "collection",
    decisive: true,
    test: (id) =>
      has(
        id,
        /\bcurated (?:collection|gallery|library|selection)\b|\b(?:best|finest) (?:websites|web design|design inspiration)\b|\b(?:inspiration|website|web design|design) (?:gallery|library|archive)\b|\bshowcase of\b|\bshowcasing\b|\b(?:design|web|website|ui|app) inspiration\b/,
      ) &&
      !has(id, /\bdirectory\b|\b(?:type|typeface|font) design\b|\bjobs?\b/),
  },
  {
    id: "curated-directory",
    siteType: "collection",
    decisive: true,
    test: (id) =>
      has(id, /\bdirectory\b|\bcurated list\b/) &&
      !has(id, /\b(?:type|typeface|font) design\b|\bjobs? board\b/),
  },
  {
    // Not decisive: agencies say they are hiring and saved job pages often
    // belong to a company, so it only settles a disagreement.
    id: "job-board",
    siteType: "jobs",
    test: (id) =>
      has(
        id,
        /\bjobs? board\b|\b(?:design|creative|startup|remote|tech|product|ux|ui) jobs\b|\bcurated (?:design )?jobs\b|\bfind (?:\w+ ){0,2}jobs\b/,
      ),
  },
  {
    id: "design-resource",
    siteType: "tools",
    test: (id) =>
      has(
        id,
        /\b(?:icon (?:set|library|pack)|icons library|ui kit|component library|components for|design system|templates? for|(?:framer|webflow|figma|notion) (?:template|kit|plugin|components?|cloneable)|cloneable|open[- ]source (?:library|components|icons))\b|\ba (?:framer|webflow) template\b/,
      ) &&
      !has(
        id,
        /\bagency\b|\bfoundry\b|\bdesigner\b|\bpersonal site\b|\bfonts?\b/,
      ),
  },
];

export function ruleCategory(bookmark) {
  const identity = identityOf(bookmark);
  const intro = introOf(bookmark);
  const matched = categoryRules.filter((rule) =>
    rule.test(identity, intro, bookmark),
  );
  const types = [...new Set(matched.map((rule) => rule.siteType))];
  // Two rules pointing at different categories cancel each other out.
  if (types.length !== 1) return null;
  const blank = isBlankPage(bookmark);
  return {
    siteType: types[0],
    rules: matched.map((rule) => rule.id),
    decisive: matched.every(
      (rule) => rule.decisive || (rule.decisiveWhenBlank && blank),
    ),
  };
}

const designWords =
  /\b(?:design|designers?|websites?|web|ui|ux|inspiration|typograph\w*|typefaces?|fonts?|icons?|logos?|branding|creative)\b/;
// A category decided by a rule alone still needs an industry. Type foundries
// and design galleries are design; anything else is left without one.
// Categories whose sites carry no industry tags by design.
export const topiclessCategories = ["other", "social"];
export function ruleTopics(siteType, bookmark) {
  if (siteType === "fonts") return ["design"];
  if (siteType === "other" || siteType === "social") return [];
  const identity = identityOf(bookmark);
  if (siteType === "portfolio")
    return /\bphotograph/.test(identity)
      ? ["photography"]
      : /\barchitect/.test(identity)
        ? ["architecture"]
        : ["design"];
  if (siteType === "tools" && /\bai\b/.test(identity)) return ["ai"];
  return designWords.test(identityOf(bookmark)) ? ["design"] : [];
}

function collectionsOf(bookmark) {
  let sources = bookmark.sources;
  if (!sources) {
    try {
      sources = JSON.parse(bookmark.sources_json || "[]");
    } catch {
      sources = [];
    }
  }
  return sources.map((source) => source.collection).filter(Boolean);
}

// The user's own collections are strong evidence when they are large and
// consistent: at 20 or more classified sites with 85% in one category, the
// collection named the reviewed category 93% of the time. It never decides
// alone; it only picks between the two model answers.
export const priorLimits = { minimum: 20, share: 0.85 };
export function collectionPriors(bookmarks) {
  const counts = new Map();
  for (const bookmark of bookmarks) {
    if (!bookmark.site_type || bookmark.archived_at) continue;
    for (const name of collectionsOf(bookmark)) {
      const byType = counts.get(name) ?? new Map();
      byType.set(bookmark.site_type, (byType.get(bookmark.site_type) ?? 0) + 1);
      counts.set(name, byType);
    }
  }
  const priors = new Map();
  for (const [name, byType] of counts) {
    const total = [...byType.values()].reduce((sum, n) => sum + n, 0);
    const [siteType, n] = [...byType.entries()].sort((a, b) => b[1] - a[1])[0];
    if (total >= priorLimits.minimum && n / total >= priorLimits.share)
      priors.set(name, siteType);
  }
  return priors;
}
export function priorCategories(bookmark, priors) {
  return [
    ...new Set(
      collectionsOf(bookmark)
        .map((name) => priors?.get(name))
        .filter(Boolean),
    ),
  ];
}

// A domain that now shows a parking page, a sale offer or unrelated gambling
// spam no longer hosts the saved site. It is reported as unavailable instead
// of being classified.
const parkedPatterns =
  /\bdomain (?:name )?(?:is|may be) for sale\b|\bthis domain (?:has expired|is for sale|may be for sale)\b|\bbuy (?:this )?domain\b|\bis parked free\b|\bsought-after domain\b|\blisted at \$\d+|\bwant a domain name like this\b|\bdomains? on auction\b|\baccount (?:has been )?suspended\b|\bstart using this domain right away\b|\bdomain shopping\b|\bmoz da \d+\b|^index of \/|\bwebsite is not available\b|\bis no longer active\b|\brelated searches:|\brelevant links for\b|\blos enlaces más relevantes\b/;
const gamblingSpam =
  /\b(?:online casinos?|casino (?:bonus|review)|welcome bonus|free spins|pokies|bookmakers?|sports betting|slot online|qq online|wagering|roulette)\b|cá cược|казино/g;
export const parkedMessage =
  "Parked domain. The address no longer hosts the saved site.";
export const isParked = (bookmark) =>
  !!bookmark.tag_error?.startsWith("Parked domain");
// A dead site and a parked domain both mean the saved site cannot be opened.
export const isUnavailable = (bookmark) =>
  bookmark.health === "dead" || isParked(bookmark);
export function parkedDomain(bookmark) {
  const description = String(bookmark.description ?? "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  const intro = String(bookmark.content ?? "")
    .slice(0, 1600)
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (parkedPatterns.test(description) || parkedPatterns.test(intro))
    return true;
  // Gambling copy describing a site saved under an unrelated title means the
  // domain changed hands. A passing mention in page text does not count.
  const title = String(bookmark.title ?? "").toLowerCase();
  if (title.match(gamblingSpam)) return false;
  return (
    (description.match(gamblingSpam)?.length ?? 0) > 0 ||
    (intro.match(gamblingSpam)?.length ?? 0) >= 3
  );
}

// Clear cases are decided here without Workers AI: a parked domain is
// reported, and a decisive rule sets the category on its own.
export function decideWithoutModel(bookmark) {
  if (parkedDomain(bookmark)) {
    const error = new Error(parkedMessage);
    error.code = "PARKED_DOMAIN";
    throw error;
  }
  const rule = ruleCategory(bookmark);
  if (rule?.decisive && !bookmark.site_type_locked)
    return {
      siteType: rule.siteType,
      topics: ruleTopics(rule.siteType, bookmark),
    };
  return null;
}
