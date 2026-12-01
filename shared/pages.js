// Which page of a site was saved: the home page, an article, a pricing page.
// It is a separate field from the category, which says whose site it is.
import { normalizeTag } from "./tags.js";
import { capitalize } from "./classification.js";

export const pageTypes = [
  "home",
  "about",
  "article",
  "careers",
  "case-study",
  "contact",
  "pricing",
  "product",
  "other",
];
/** @type {Record<string,string>} */
export const pageTypeLabels = {
  home: "Home",
  about: "About",
  article: "Article",
  careers: "Careers",
  "case-study": "Case study",
  contact: "Contact",
  pricing: "Pricing",
  product: "Product",
  other: "Other",
};
export const pageLabel = (value) => pageTypeLabels[value] ?? capitalize(value);
// The owner may add a page type of their own; it is kept like a tag.
export const normalizePageType = normalizeTag;

// Alphabetical by label, so a word is found where it is expected; Other last.
export function sortByLabel(values, label) {
  return [...new Set(values)].sort((a, b) =>
    a === "other" ? 1 : b === "other" ? -1 : label(a).localeCompare(label(b)),
  );
}
export const sortPages = (values) => sortByLabel(values, pageLabel);
export function pageNames(bookmarks = []) {
  return sortPages([
    ...pageTypes,
    ...bookmarks.map((b) => b.page_type).filter(Boolean),
  ]);
}

const rules = [
  ["article", /\/(?:blog|news|journal|articles?|posts?|stories|story|insights|magazine|editorial|notes|writing|press)\/[^/]+/],
  ["case-study", /\/(?:work|works|projects?|case-stud(?:y|ies)|cases?|portfolio)\/[^/]+/],
  ["careers", /\/(?:careers?|jobs|join(?:-us)?|hiring)(?:\/|$)/],
  ["pricing", /\/(?:pricing|plans|prices)\/?$/],
  ["contact", /\/(?:contact(?:-us)?|get-in-touch)\/?$/],
  ["about", /\/(?:about(?:-us)?|team|company|who-we-are|manifesto)\/?$/],
  ["product", /\/(?:products?|shop|store|collections?|items?)\/[^/]+|\/(?:features?|product)\/?$/],
];
// A guess from the address and, when the page says so, from its own article
// markup. An inner page that fits no rule is left without a type.
export function guessPageType(url, { article = false } = {}) {
  let path;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return null;
  }
  // A language prefix (/en/, /de-ch/) still means the home page.
  if (/^\/(?:index\.html?|[a-z]{2}(?:-[a-z]{2})?\/?)?$/.test(path)) return "home";
  if (article) return "article";
  return rules.find(([, pattern]) => pattern.test(path))?.[0] ?? null;
}
