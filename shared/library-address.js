// The library's filters, search and order as the page address, so any view
// can be bookmarked, reopened or sent as a link. Defaults are left out, and
// other parameters (such as ?bookmark= from the extension) are kept.
const shows = ["review", "dead"];
export const librarySorts = ["oldest", "name", "name-desc", "category", "category-desc"];
// State name in the library: parameter name in the address.
const facets = [
  ["siteType", "category"],
  ["pageType", "page"],
  ["tag", "tag"],
  ["font", "font"],
  ["color", "color"],
  ["query", "q"],
];
const owned = ["show", "problem", ...facets.map(([, name]) => name), "sort"];

/**
 * @typedef {{ filter: string, problem: string, siteType: string,
 *   pageType: string, tag: string, font: string, color: string,
 *   query: string, sort: string }} LibraryAddress
 */

/** @param {string} search @returns {LibraryAddress} */
export function readLibraryAddress(search) {
  const params = new URLSearchParams(search);
  const value = (name) => (params.get(name) ?? "").trim();
  const show = value("show");
  const filter = shows.includes(show) ? show : "all";
  const sort = value("sort");
  const state = {
    filter,
    problem: filter === "dead" ? value("problem") : "",
    sort: librarySorts.includes(sort) ? sort : "newest",
  };
  for (const [key, name] of facets) state[key] = value(name);
  return /** @type {LibraryAddress} */ (state);
}

/** @param {string} search @param {LibraryAddress} state @returns {string} */
export function writeLibraryAddress(search, state) {
  const params = new URLSearchParams(search);
  for (const name of owned) params.delete(name);
  if (shows.includes(state.filter)) params.set("show", state.filter);
  if (state.filter === "dead" && state.problem?.trim())
    params.set("problem", state.problem.trim());
  for (const [key, name] of facets)
    if (state[key]?.trim()) params.set(name, state[key].trim());
  if (librarySorts.includes(state.sort)) params.set("sort", state.sort);
  const text = params.toString();
  return text ? `?${text}` : "";
}
