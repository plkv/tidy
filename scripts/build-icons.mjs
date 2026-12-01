// Builds the interface icon sprite from Lucide (ISC licence) SVG files.
// Usage: node scripts/build-icons.mjs <path to lucide-static/icons>
// Stroke, caps and joins come from CSS (.icon in src/styles.css), so one
// token sets the line weight of every icon.
import { readFile, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";
import { tagIconSet } from "../shared/tag-icons.js";

// Interface name -> Lucide name.
const icons = {
  search: "search",
  bookmark: "bookmark",
  archive: "archive",
  "broken-link": "unlink",
  sun: "sun",
  moon: "moon",
  monitor: "monitor",
  tag: "tag",
  "chevron-down": "chevron-down",
  more: "ellipsis",
  plus: "plus",
  close: "x",
  check: "check",
  refresh: "rotate-cw",
  settings: "settings",
  undo: "undo-2",
  edit: "pencil",
  trash: "trash-2",
  restore: "archive-restore",
  sidebar: "panel-left",
  import: "upload",
  export: "download",
  spinner: "loader-circle",
  grid: "layout-grid",
  list: "list",
  "open-site": "external-link",
};

// Lucide glyphs redrawn here. panel-left is a square that reads larger than
// the rest of the toolbar; landscape 18 by 15 with rx 3.5 matches ChatGPT's
// sidebar glyph (16.5 by 14 px at 20 px).
const redrawn = {
  sidebar: '<rect width="18" height="15" x="3" y="4.5" rx="3.5" /> <path d="M9 4.5v15" />',
};

const source = process.argv[2];
if (!source) throw new Error("Pass the path to lucide-static/icons.");
const symbols = [];
const read = async (lucide) =>
  (await readFile(path.join(source, `${lucide}.svg`), "utf8"))
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^[\s\S]*?<svg[^>]*>/, "")
    .replace(/<\/svg>\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
for (const [name, lucide] of Object.entries(icons)) {
  const body = redrawn[name] ?? (await read(lucide));
  symbols.push(`<symbol id="${name}" viewBox="0 0 24 24">${body}</symbol>`);
  // Single files for places that use an icon as an image (the extension).
  if (redrawn[name])
    await writeFile(
      path.join("public/icons", `${name}.svg`),
      `<!-- Lucide ${lucide} (ISC), redrawn for the library -->\n<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`,
    );
  else
    await copyFile(
      path.join(source, `${lucide}.svg`),
      path.join("public/icons", `${name}.svg`),
    );
}
// The icons a tag can carry (shared/tag-icons.js), as tag-<name>, in the
// library's sprite and in a sprite of their own for the extension.
const tagSymbols = [];
for (const name of tagIconSet)
  tagSymbols.push(
    `<symbol id="tag-${name}" viewBox="0 0 24 24">${await read(name)}</symbol>`,
  );
symbols.push(...tagSymbols);
// The extension has no access to shared/, so it gets its own copy of the list.
await copyFile("shared/tag-icons.js", "extension/tag-icons.js");
await copyFile(path.join(source, "check.svg"), "extension/icons/check.svg");
await writeFile(
  "extension/icons/tag-icons.svg",
  `<!-- Lucide icons, ISC licence: https://lucide.dev/license -->\n<svg xmlns="http://www.w3.org/2000/svg">${tagSymbols.join("")}</svg>\n`,
);
await writeFile(
  "src/assets/icons.svg",
  `<!-- Lucide icons, ISC licence: https://lucide.dev/license -->\n<svg xmlns="http://www.w3.org/2000/svg">${symbols.join("")}</svg>\n`,
);
await writeFile(
  "public/icons/manifest.json",
  JSON.stringify(
    Object.entries(icons).map(([key, lucide]) => ({
      key,
      lucide,
      source: "lucide-static",
      license: "ISC",
      ...(redrawn[key] && { redrawn: true }),
    })),
    null,
    2,
  ) + "\n",
);
console.log(`${symbols.length} icons`);
