import { topicVocabulary } from "./classification.js";

// bookmark_tags holds two kinds of tag. Industries are the words of the fixed
// vocabulary, which the classifier may replace, and the owner's own industries,
// kept as rows with the source "industry". Every other tag is the owner's own
// label and only the owner adds, renames or removes it.
export const industrySource = "industry";
const builtIn = new Set(topicVocabulary);
export const isBuiltInIndustry = (tag) => builtIn.has(tag);
// Takes a tag row ({ tag, source }) or a word. A word alone only recognises the
// fixed vocabulary; pass the owner's industries to recognise those too.
export const isIndustry = (tag, own = []) =>
  typeof tag === "string"
    ? builtIn.has(tag) || (Array.isArray(own) && own.includes(tag))
    : builtIn.has(tag.tag) || tag.source === industrySource;
export const builtInIndustrySql = `tag IN (${topicVocabulary.map((t) => `'${t}'`).join(",")})`;
export const industrySql = `(${builtInIndustrySql} OR source='${industrySource}')`;

// Every industry a library knows: the vocabulary plus the owner's own, sorted,
// with other last.
export function industryNames(bookmarks = []) {
  const own = new Set();
  for (const b of bookmarks)
    for (const t of b.tags ?? [])
      if (t.source === industrySource && !builtIn.has(t.tag)) own.add(t.tag);
  return sortIndustries([...topicVocabulary, ...own]);
}
export function sortIndustries(names) {
  return [...new Set(names)].sort((a, b) =>
    a === "other" ? 1 : b === "other" ? -1 : a.localeCompare(b),
  );
}
export const tagLength = 40;

// One idea per tag: lowercase, single spaces, no hash sign.
export function normalizeTag(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, tagLength)
    .trim();
}

export function normalizeTags(values) {
  return [...new Set((values ?? []).map(normalizeTag).filter(Boolean))];
}

export function splitTags(tags) {
  const rows = (tags ?? []).map((t) =>
    typeof t === "string" ? { tag: t, source: "" } : t,
  );
  return {
    industries: rows.filter((t) => isIndustry(t)).map((t) => t.tag),
    labels: rows.filter((t) => !isIndustry(t)).map((t) => t.tag),
  };
}
