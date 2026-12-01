import { copy } from "./content.js";
import {
  firstEmoji,
  isEmojiIcon,
  tagEmojiSet,
  tagIconSet,
} from "./tag-icons.js";

const params = new URLSearchParams(location.search);
const tab = Number(params.get("tab"));
const windowed = params.has("window");
document.documentElement.dataset.mode = windowed ? "window" : "panel";

const $ = (id) => document.getElementById(id);
const panel = document.querySelector(".panel");
const status = $("status");
const form = $("fields");
const primary = $("primary");
const secondary = $("secondary");
// Ticked, Update makes what the tab shows the saved site's screenshot.
const addShotRow = $("add-shot-row");
const addShot = $("add-shot");
$("add-shot-label").textContent = copy.addShot;
addShot.addEventListener("change", () => changed());

const address = $("address");
const card = document.querySelector(".card");
const browse = $("browse");
const browseSearch = $("browse-search");
const browseList = $("browse-list");
const iconScreen = $("icon-screen");
const emojiInput = $("emoji-input");

$("close").setAttribute("aria-label", copy.close);
$("close").title = copy.close;
$("address-label").textContent = copy.address;
browseSearch.placeholder = copy.search;
browseSearch.setAttribute("aria-label", copy.search);
emojiInput.placeholder = copy.anyEmoji;
emojiInput.setAttribute("aria-label", copy.anyEmoji);

// Same rules as normalizeTag in shared/tags.js: one idea per tag, lowercase.
function normalizeTag(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 40)
    .trim();
}

const blank = { category: "", page: "", industries: [], labels: [] };
let options = {
  categories: [],
  pages: [],
  industries: [],
  labels: [],
  icons: {},
};
let initial = blank;
let chosen = { category: "", page: "", industries: [], labels: [] };
// The page this panel was opened on, as read when the button was clicked.
let current = null;
// The library's guess for a new page's type, until the owner picks one.
let guessedPage = "";
let pagePicked = false;
let bookmark = null;
let mode = "loading";
let touched = false;
// Which screen the panel shows: the fields, the full list of one field, or
// the icons for one tag.
let screen = "form";

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// A tag's icon: its emoji, its icon from the set, or the base tag icon.
function tagIcon(icon) {
  if (icon && isEmojiIcon(icon))
    return element("span", "tag-icon tag-icon-emoji", icon);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "tag-icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `icons/tag-icons.svg#tag-${icon || "tag"}`);
  svg.append(use);
  return svg;
}

// Alphabetical by label, so a word is found where it is expected; Other last.
const byLabel = (list) =>
  [...list].sort((a, b) =>
    a.value === "other"
      ? 1
      : b.value === "other"
        ? -1
        : a.label.localeCompare(b.label),
  );
const industryOptions = () =>
  options.industries.map((value) => ({ value, label: copy.industry(value) }));
// The owner's tags, most used first, with any just created.
const labelOptions = () =>
  [
    ...chosen.labels.filter((t) => !options.labels.includes(t)),
    ...options.labels,
  ].map((value) => ({ value, label: value }));

// Category and Page hold one value, shown in the field itself; Industries
// and Tags hold several, shown as chips under the field.
const choiceFields = [
  {
    key: "category",
    label: copy.category,
    single: true,
    empty: copy.automatic,
    list: () => options.categories,
    own: "categories",
  },
  {
    key: "industries",
    label: copy.industries,
    placeholder: copy.findIndustry,
    icons: true,
    list: industryOptions,
  },
  {
    key: "labels",
    label: copy.tags,
    placeholder: copy.findTag,
    icons: true,
    list: labelOptions,
  },
];
const fieldFor = Object.fromEntries(choiceFields.map((f) => [f.key, f]));

for (const f of choiceFields) {
  const field = element("div", "field");
  const label = element("label", "field-label", f.label);
  label.htmlFor = `${f.key}-input`;
  const row = element("div", "combo");
  f.input = element("input", "control");
  Object.assign(f.input, {
    id: `${f.key}-input`,
    autocomplete: "off",
    spellcheck: false,
    placeholder: f.single ? f.empty : f.placeholder,
  });
  f.input.setAttribute("role", "combobox");
  f.input.setAttribute("aria-autocomplete", "list");
  f.input.setAttribute("aria-expanded", "false");
  f.input.setAttribute("aria-controls", `${f.key}-suggestions`);
  f.browse = element(
    "button",
    "button button-outline browse-button",
    copy.browse,
  );
  f.browse.type = "button";
  f.browse.setAttribute("aria-label", copy.browseField(f.label));
  f.browse.addEventListener("click", () => openBrowse(f));
  row.append(f.input, f.browse);
  f.suggestions = element("div", "suggestions");
  f.suggestions.id = `${f.key}-suggestions`;
  f.suggestions.setAttribute("role", "listbox");
  f.suggestions.hidden = true;
  field.append(label, row, f.suggestions);
  if (!f.single) {
    f.chips = element("div", "chips");
    field.append(f.chips);
  }
  f.open = false;
  f.active = 0;
  form.append(field);
  wire(f);
}

// Every request has an answer: a reply, a timeout, or the news that this copy
// of the extension is gone (after an update or a reload).
const wait = 20000;
async function send(message) {
  try {
    const reply = await Promise.race([
      chrome.runtime.sendMessage(message),
      new Promise((resolve) => setTimeout(resolve, wait)),
    ]);
    return reply ?? { status: 0, data: {} };
  } catch {
    return { status: -1, data: {} };
  }
}
const sameSet = (a, b) =>
  a.length === b.length && a.every((value) => b.includes(value));
const valid = (value) => /^https?:\/\/[^\s/]+\.[^\s]+/i.test(value);

function close() {
  if (windowed) window.close();
  else parent.postMessage({ type: "tidy-close" }, "*");
}
$("close").addEventListener("click", close);
window.addEventListener("keydown", (event) => {
  // Escape steps back from the icons to the list and from the list to the
  // fields, leaving the list's changes out; on the fields it closes the panel.
  if (event.key === "Escape" && !event.defaultPrevented) {
    if (screen === "icon") backToBrowse();
    else if (screen === "browse") cancelBrowse();
    else close();
  }
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    if (!primary.hidden && !primary.disabled) primary.click();
  }
});
form.addEventListener("submit", (event) => event.preventDefault());

// The page shows the panel only once it has drawn its content, at its real
// height, so the panel never appears half laid out.
let drawn = false;
// The height reported is what the panel needs with nothing scrolled away; the
// page caps it at the window and the fields scroll inside.
function reportSize() {
  if (windowed || !drawn) return;
  // The panel is never taller than its frame, so what it needs is read from
  // its content: from its top to the bottom of the last part shown, plus
  // what the fields lack while the frame squeezes them.
  const box = panel.getBoundingClientRect();
  const style = getComputedStyle(panel);
  const last = [...panel.children].filter((c) => c.offsetParent).at(-1);
  const rows = [...form.children].filter((c) => c.offsetParent);
  const formStyle = getComputedStyle(form);
  const formLacks =
    screen === "form" && rows.length
      ? rows.at(-1).getBoundingClientRect().bottom -
        rows[0].getBoundingClientRect().top +
        parseFloat(formStyle.paddingTop) +
        parseFloat(formStyle.paddingBottom) -
        form.getBoundingClientRect().height
      : 0;
  const height =
    last.getBoundingClientRect().bottom -
    box.top +
    parseFloat(style.paddingBottom) +
    parseFloat(style.borderBottomWidth) +
    formLacks;
  parent.postMessage({ type: "tidy-size", height }, "*");
}
if (!windowed) {
  parent.postMessage({ type: "tidy-ready" }, "*");
  const sizes = new ResizeObserver(reportSize);
  sizes.observe(panel);
  for (const field of form.children) sizes.observe(field);
  sizes.observe(browse);
  sizes.observe(iconScreen);
}

// The panel's heading says whether the address is saved.
function heading(text) {
  $("name").textContent = text;
}
const dated = (time) =>
  new Date(time).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
// When a saved site was added: shown under the page title.
function mark(text, tone = "muted") {
  const state = $("state");
  state.textContent = text;
  state.dataset.tone = tone;
  state.hidden = !text;
}
// A problem with the address: shown under the address.
function note(text) {
  $("address-note").textContent = text;
  $("address-note").hidden = !text;
}
// Progress and the outcome of an action: shown by the buttons.
function say(text, tone = "muted") {
  status.textContent = text;
  status.dataset.tone = tone;
  status.hidden = !text;
}

function button(element, text, onClick, disabled = false) {
  element.hidden = !text;
  element.textContent = text || "";
  element.onclick = onClick || null;
  element.disabled = disabled;
}

// What a field offers for what was typed: exact names first, then names that
// start with it, then names that contain it. Tags also offer industry words,
// which go with the industries. A new name can be created.
function suggestionsFor(f) {
  if (!f.open) return [];
  const query = normalizeTag(f.input.value);
  const rank = (o) => {
    const names = [o.value, o.label.toLowerCase()];
    if (names.includes(query)) return 3;
    if (names.some((n) => n.startsWith(query))) return 2;
    if (names.some((n) => n.includes(query))) return 1;
    return 0;
  };
  const pool = f.list().map((o) => ({ ...o, field: f.key }));
  if (f.key === "labels")
    pool.unshift(
      ...industryOptions().map((o) => ({ ...o, field: "industries" })),
    );
  const items = !query
    ? pool.filter((o) => o.field === f.key).slice(0, 5)
    : pool
        .map((o) => [o, rank(o)])
        .filter(([, r]) => r)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([o]) => o);
  if (query && !pool.some((o) => rank(o) === 3))
    items.push({
      value: query,
      label: copy.create(query),
      field: f.key,
      create: true,
    });
  return items;
}

function pick(f, item) {
  touched = true;
  const target = fieldFor[item.field] ?? f;
  if (item.create && target.own) {
    const label = item.value[0].toLocaleUpperCase() + item.value.slice(1);
    options[target.own] = byLabel([
      ...options[target.own],
      { value: item.value, label },
    ]);
  }
  if (item.create && target.key === "industries")
    options.industries = [...options.industries, item.value];
  if (target.single) {
    if (target.key === "page") pagePicked = true;
    chosen[target.key] = item.value;
  } else if (!chosen[target.key].includes(item.value))
    chosen[target.key] = [...chosen[target.key], item.value];
  f.open = false;
  f.input.value = "";
  render();
  changed();
}

function unpick(key, value) {
  touched = true;
  chosen[key] = chosen[key].filter((v) => v !== value);
  render();
  changed();
}

// A one-value field shows its value; typing searches, and an emptied field
// goes back to Automatic (Category) or to no page type.
function finishTyping(f) {
  if (!f.open) return;
  f.open = false;
  if (f.single && !f.input.value.trim()) {
    if (f.key === "page") pagePicked = true;
    if (chosen[f.key]) {
      touched = true;
      chosen[f.key] = "";
      changed();
    }
  }
  if (!f.single) f.input.value = "";
  render();
}

function wire(f) {
  f.input.addEventListener("focus", () => {
    if (f.single) f.input.select();
  });
  f.input.addEventListener("input", () => {
    f.open = true;
    f.active = 0;
    renderSuggestions(f);
  });
  f.input.addEventListener("blur", () => finishTyping(f));
  f.input.addEventListener("keydown", (event) => {
    const items = suggestionsFor(f);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!f.open) {
        f.open = true;
        f.active = 0;
      } else {
        const step = event.key === "ArrowDown" ? 1 : -1;
        f.active = Math.max(0, Math.min(items.length - 1, f.active + step));
      }
      renderSuggestions(f);
    } else if (
      (event.key === "Enter" && !(event.metaKey || event.ctrlKey)) ||
      (event.key === "," && !f.single && f.input.value.trim())
    ) {
      event.preventDefault();
      if (f.open && items[f.active]) pick(f, items[f.active]);
      else if (f.open) finishTyping(f);
    } else if (event.key === "Escape" && f.open) {
      event.preventDefault();
      f.open = false;
      if (!f.single) f.input.value = "";
      render();
    } else if (
      event.key === "Backspace" &&
      !f.single &&
      !f.input.value &&
      chosen[f.key].length
    )
      unpick(f.key, chosen[f.key].at(-1));
  });
}

function optionRow(item, active, onPick) {
  const row = element("button", "suggestion");
  row.type = "button";
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", String(active));
  if (fieldFor[item.field]?.icons && !item.create)
    row.append(tagIcon(options.icons[item.value]));
  row.append(element("span", "suggestion-label", item.label));
  // The field keeps the focus, so the list stays until the choice is made.
  row.addEventListener("mousedown", (event) => event.preventDefault());
  row.addEventListener("click", onPick);
  return row;
}

function renderSuggestions(f) {
  const items = suggestionsFor(f);
  f.active = Math.min(f.active, Math.max(0, items.length - 1));
  f.suggestions.replaceChildren(
    ...items.map((item, i) =>
      optionRow(item, i === f.active, () => pick(f, item)),
    ),
  );
  f.suggestions.hidden = !items.length;
  f.input.setAttribute("aria-expanded", String(items.length > 0));
}

const labelOf = (f, value) =>
  f.list().find((o) => o.value === value)?.label ??
  (f.key === "industries" ? copy.industry(value) : value);

function render() {
  for (const f of choiceFields) {
    if (f.single && !f.open) f.input.value = labelOf(f, chosen[f.key]) || "";
    if (!f.single)
      f.chips.replaceChildren(
        ...chosen[f.key].map((value) => {
          const chip = element("button", "chip");
          chip.type = "button";
          const label = labelOf(f, value);
          chip.setAttribute("aria-label", copy.remove(label));
          chip.title = copy.remove(label);
          chip.append(
            tagIcon(options.icons[value]),
            element("span", "", label),
            element("span", "icon icon-close icon-small"),
          );
          chip.addEventListener("click", () => unpick(f.key, value));
          return chip;
        }),
      );
    renderSuggestions(f);
  }
}

// One screen at a time: the fields with the page card, a field's full list,
// or the icons for one tag.
let browsing = null;
let iconTag = null;
// What the fields held when a list opened, so Cancel can put it back.
let beforeBrowse = null;
function showScreen(next) {
  screen = next;
  card.hidden = next !== "form";
  form.hidden = next !== "form" || mode === "signed-out";
  browse.hidden = next !== "browse";
  iconScreen.hidden = next !== "icon";
  showAddShot();
  reportSize();
}

function openBrowse(f) {
  for (const field of choiceFields) finishTyping(field);
  browsing = f;
  beforeBrowse = { chosen: structuredClone(chosen), touched, pagePicked };
  browseSearch.value = "";
  heading(f.label);
  say("");
  button(secondary, copy.cancel, cancelBrowse);
  button(primary, copy.done, closeBrowse);
  renderBrowse();
  showScreen("browse");
  browseSearch.focus({ preventScroll: true });
}

// Back to the fields without the changes made in the list.
function cancelBrowse() {
  if (beforeBrowse) {
    ({ chosen, touched, pagePicked } = beforeBrowse);
    changed();
  }
  closeBrowse();
}

function closeBrowse() {
  const f = browsing;
  browsing = null;
  beforeBrowse = null;
  showScreen("form");
  if (mode === "existing") existing();
  else if (mode === "new") fresh();
  else check();
  render();
  // Back on the button that opened the list, so nothing in the field is
  // selected and Tab goes on to the next field.
  f?.browse.focus({ preventScroll: true });
}

// Each list remembers its order: Most (Fewest) or A to Z (Z to A).
const browseSort = $("browse-sort");
browseSort.setAttribute("aria-label", copy.sortOrder);
const sortOf = (key) => {
  try {
    return localStorage.getItem(`tidy.sort.${key}`) || "name";
  } catch {
    return "name";
  }
};
function setSort(key, sort) {
  try {
    localStorage.setItem(`tidy.sort.${key}`, sort);
  } catch {}
  renderBrowse();
}
function renderSort(f) {
  const sort = sortOf(f.key);
  const byCount = sort.startsWith("count");
  const pair = (active, value, reverse) => {
    const node = element("button", "", copy.sorts[active ? sort : value]);
    node.type = "button";
    node.setAttribute("aria-pressed", String(active));
    node.addEventListener("click", () =>
      setSort(f.key, active ? (sort === value ? reverse : value) : value),
    );
    return node;
  };
  browseSort.replaceChildren(
    pair(byCount, "count", "count-asc"),
    pair(!byCount, "name", "name-desc"),
  );
}
function sorted(list, key) {
  const sort = sortOf(key);
  const counts =
    (key === "category" ? options.counts?.categories : options.counts?.tags) ??
    {};
  const count = (o) => counts[o.value] ?? 0;
  const ordered = [...list];
  if (sort === "name-desc") ordered.reverse();
  if (sort === "count") ordered.sort((a, b) => count(b) - count(a));
  if (sort === "count-asc") ordered.sort((a, b) => count(a) - count(b));
  return ordered;
}

function renderBrowse() {
  const f = browsing;
  const query = normalizeTag(browseSearch.value);
  renderSort(f);
  let list = sorted(byLabel(f.list()), f.key);
  if (f.key === "category") list.unshift({ value: "", label: copy.automatic });
  if (query)
    list = list.filter(
      (o) => o.value.includes(query) || o.label.toLowerCase().includes(query),
    );
  const chosenHere = (value) =>
    f.single ? chosen[f.key] === value : chosen[f.key].includes(value);
  const rows = list.map(({ value, label }) => {
    const row = element("div", "browse-row");
    if (f.icons) {
      const icon = element("button", "browse-icon");
      icon.type = "button";
      icon.setAttribute("aria-label", copy.iconFor(label));
      icon.title = copy.iconFor(label);
      icon.append(tagIcon(options.icons[value]));
      icon.addEventListener("click", () => openIcons(value, label));
      row.append(icon);
    }
    const choice = element("button", "browse-choice");
    choice.type = "button";
    choice.setAttribute("aria-pressed", String(chosenHere(value)));
    choice.append(
      element("span", "browse-label", label),
      element("span", "icon icon-check"),
    );
    choice.addEventListener("click", () => {
      touched = true;
      if (f.single) {
        if (f.key === "page") pagePicked = true;
        chosen[f.key] = value;
        changed();
        return closeBrowse();
      }
      chosen[f.key] = chosenHere(value)
        ? chosen[f.key].filter((v) => v !== value)
        : [...chosen[f.key], value];
      changed();
      renderBrowse();
    });
    row.append(choice);
    return row;
  });
  if (query && !f.list().some((o) => o.value === query)) {
    const create = optionRow(
      { value: query, label: copy.create(query), field: f.key, create: true },
      false,
      () => {
        pick(f, { value: query, field: f.key, create: true });
        if (f.single) return closeBrowse();
        browseSearch.value = "";
        renderBrowse();
      },
    );
    // Lined up with the names when the rows start with an icon.
    if (f.icons) create.classList.add("indented");
    rows.push(create);
  }
  browseList.replaceChildren(...rows);
}
browseSearch.addEventListener("input", renderBrowse);

// The icons for one tag: the set, a row of emoji and a field for any emoji.
// The choice is saved at once and the list comes back.
function openIcons(tag, label) {
  iconTag = tag;
  heading(label);
  emojiInput.value = "";
  const current = options.icons[tag] ?? null;
  const choice = (icon, value) => {
    const node = element("button", "icon-choice");
    node.type = "button";
    node.setAttribute("aria-label", value);
    node.title = value;
    node.setAttribute("aria-pressed", String((current ?? "tag") === value));
    node.append(tagIcon(icon));
    node.addEventListener("click", () =>
      chooseIcon(value === "tag" ? null : value),
    );
    return node;
  };
  $("icon-grid").replaceChildren(
    ...tagIconSet.map((name) => choice(name, name)),
  );
  $("emoji-grid").replaceChildren(
    ...tagEmojiSet.map((emoji) => choice(emoji, emoji)),
  );
  button(secondary, copy.resetIcon, () => chooseIcon(null), !current);
  button(primary, copy.done, backToBrowse);
  showScreen("icon");
}

function backToBrowse() {
  iconTag = null;
  heading(browsing.label);
  button(secondary, copy.cancel, cancelBrowse);
  button(primary, copy.done, closeBrowse);
  renderBrowse();
  showScreen("browse");
}

async function chooseIcon(icon) {
  const tag = iconTag;
  const before = options.icons;
  options.icons = { ...options.icons };
  if (icon) options.icons[tag] = icon;
  else delete options.icons[tag];
  backToBrowse();
  render();
  const result = await send({ type: "icon", tag, icon });
  if (result.status === 200 && result.data.icons)
    options.icons = result.data.icons;
  else {
    options.icons = before;
    say(result.data?.error || copy.failed, "negative");
  }
  if (screen === "browse") renderBrowse();
  render();
}

emojiInput.addEventListener("input", () => {
  const emoji = firstEmoji(emojiInput.value);
  if (emoji) chooseIcon(emoji);
});

function fields() {
  const result = {};
  if (chosen.category && chosen.category !== initial.category)
    result.siteType = chosen.category;
  if (!sameSet(chosen.industries, initial.industries))
    result.tags = chosen.industries;
  if (!sameSet(chosen.labels, initial.labels)) result.labels = chosen.labels;
  return result;
}

// The site has no picture of its own, or the cloud could not read its fonts
// and colours (a site that refuses cloud browsers): Update takes them from
// the page open here.
const lacking = () =>
  !!bookmark &&
  (!bookmark.screenshot || !bookmark.fonts?.length || !bookmark.colors?.length);

function changed() {
  if (mode === "existing")
    primary.disabled =
      !Object.keys(fields()).length && !addShot.checked && !lacking();
}

// Only on a saved site's form, and only when the tab could be pictured.
function showAddShot() {
  addShotRow.hidden =
    screen !== "form" || mode !== "existing" || !$("shot").src;
}

function applyOptions(next) {
  if (!next?.industries) return;
  // A name the owner just added stays offered until the library knows it.
  const keep = (list, fresh) => [
    ...fresh,
    ...list.filter((o) => !fresh.some((f) => f.value === o.value)),
  ];
  options = {
    categories: byLabel(keep(options.categories, next.categories ?? [])),
    pages: byLabel(keep(options.pages, next.pages ?? [])),
    // Alphabetical, so a word is found where it is expected; other comes last.
    industries: [...next.industries].sort((a, b) =>
      a === "other" ? 1 : b === "other" ? -1 : a.localeCompare(b),
    ),
    labels: [...new Set(next.labels)],
    icons: next.icons ?? options.icons,
    counts: next.counts ?? options.counts,
  };
  render();
}

// Shows a saved site's own values; a new site keeps what was chosen.
function show(found) {
  if (found) {
    const names = found.tags.map((t) => t.tag);
    initial = {
      category: found.site_type || "",
      page: found.page_type || "",
      industries: names.filter((t) => options.industries.includes(t)),
      labels: names.filter((t) => !options.industries.includes(t)),
    };
    chosen = { ...initial };
  } else {
    if (bookmark) initial = blank;
    // A new page starts with the library's guess until the owner picks.
    if (!pagePicked) chosen.page = guessedPage;
    initial = { ...initial, page: "" };
  }
  bookmark = found;
  render();
}

function existing() {
  mode = "existing";
  heading(copy.alreadySaved);
  mark(bookmark.created_at ? copy.added(dated(bookmark.created_at)) : "");
  say("");
  // Ticked at first for a site without a picture of its own; the choice
  // stays while the panel moves between its lists.
  if (addShot.dataset.site !== bookmark.id) {
    addShot.dataset.site = bookmark.id;
    addShot.checked = !bookmark.screenshot;
  }
  button(secondary, "");
  button(primary, copy.update, update);
  showAddShot();
  changed();
}

function fresh() {
  mode = "new";
  addShotRow.hidden = true;
  heading(copy.notSaved);
  mark("");
  say("");
  button(secondary, "");
  button(primary, copy.save, save);
}

function failure(result, retry) {
  mark("");
  addShotRow.hidden = true;
  if (result.status === -1) {
    heading(copy.name);
    say(copy.lost, "negative");
    button(primary, "");
    button(secondary, "");
    return;
  }
  if (result.status === 401) {
    mode = "signed-out";
    form.hidden = true;
    heading(copy.signedOut);
    say("");
    button(secondary, "");
    button(primary, copy.signIn, () => {
      send({ type: "open", path: "/login" });
      close();
    });
    return;
  }
  say(
    result.status === 0 ? copy.offline : result.data?.error || copy.failed,
    "negative",
  );
  button(primary, copy.retry, retry);
}

let checks = 0;
async function check() {
  const value = address.value.trim();
  const ticket = ++checks;
  address.title = value;
  note(valid(value) ? "" : copy.invalid);
  if (!valid(value)) {
    mode = "invalid";
    heading(copy.notSaved);
    mark("");
    say("");
    button(secondary, "");
    button(primary, copy.save, save, true);
    return;
  }
  heading(copy.checking);
  mark("");
  primary.disabled = true;
  const result = await send({
    type: "lookup",
    url: value,
    article: Boolean(current?.article && value === current.url),
  });
  if (ticket !== checks) return;
  if (result.status !== 200) return failure(result, check);
  // The field shows the address as the library keeps it, without tracking
  // parameters, unless it was edited while the library was being asked.
  if (result.data.url && address.value.trim() === value) {
    address.value = result.data.url;
    address.title = result.data.url;
  }
  form.hidden = false;
  guessedPage = result.data.pageType || "";
  applyOptions(result.data);
  // A saved site shows its own values; choices made while the library was
  // being asked stay for a new one.
  show(result.data.bookmark);
  if (bookmark) existing();
  else fresh();
}

// A finished save closes the panel; the toolbar button shows a check mark.
function done() {
  close();
}

async function save() {
  const url = address.value.trim();
  primary.disabled = true;
  say(copy.saving);
  const result = await send({ type: "save", tab, url, fields: fields() });
  if (!result.data?.bookmark) return failure(result, save);
  done();
}

async function update() {
  primary.disabled = true;
  say(copy.saving);
  const result = await send({
    type: "update",
    tab,
    url: address.value.trim(),
    id: bookmark.id,
    fields: fields(),
    screenshot: !addShotRow.hidden && addShot.checked,
  });
  if (!result.data?.bookmark) return failure(result, update);
  done();
}

let typing;
address.addEventListener("input", () => {
  // An address has no spaces or line breaks, even when it wraps.
  if (/\s/.test(address.value))
    address.value = address.value.replace(/\s+/g, "");
  clearTimeout(typing);
  typing = setTimeout(check, 500);
});
address.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !(event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    clearTimeout(typing);
    check();
  }
});

async function start() {
  // The lists from the last visit draw the fields at once; the library's
  // answer then fills in this page's values.
  const [result, stored] = await Promise.all([
    send({ type: "page", tab }),
    chrome.storage.local.get("options").catch(() => ({})),
  ]);
  if (result.status === -1 || result.status === 410) {
    form.hidden = true;
    drawn = true;
    failure({ status: -1 });
    return reportSize();
  }
  const { page, shot } = result;
  current = page;
  $("title").textContent = page.title || page.url;
  $("description").textContent = page.description || "";
  if (shot) {
    $("shot").src = shot;
    $("shot").hidden = false;
  }
  address.value = page.url;
  applyOptions(stored.options);
  render();
  button(primary, copy.save, save, true);
  heading(copy.checking);
  // The cursor waits in Tags, but the fields stay scrolled to the address.
  fieldFor.labels.input.focus({ preventScroll: true });
  // With the lists remembered the panel shows at once; on the very first
  // visit it waits for them, so it does not grow after appearing.
  const remembered = Boolean(stored.options?.industries);
  if (remembered) {
    drawn = true;
    reportSize();
  }
  await check();
  if (!remembered) {
    drawn = true;
    reportSize();
  }
}

start();
