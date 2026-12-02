// Builds the favicon and the extension icons from Tidy's face (shared/brand.js):
// the flat bookmark with its eyes cut out, in the ink of each theme.
// Usage: node scripts/build-brand-icons.mjs (needs Google Chrome).
import { writeFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { renderAvatarSvg } from "open-bot-avatar";
import { brandAvatar, brandInk } from "../shared/brand.js";

// The avatar renderer draws the body in one colour and the eyes in another;
// as a mask the body is white and the eyes black, so they become holes.
const drawn = renderAvatarSvg(brandAvatar, {
  color: "#ffffff",
  eyeColor: "#000000",
});
const inner = drawn.slice(drawn.indexOf(">") + 1, drawn.lastIndexOf("</svg>"))
  .replace(/<title>[^<]*<\/title>/, "");
const defs = inner.match(/<defs>[\s\S]*?<\/defs>/)?.[0] ?? "";
const shape = inner.replace(defs, "");

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();

// The square around the bookmark, with a little air at the smallest size.
await page.setContent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${defs}<g id="shape">${shape}</g></svg>`,
);
const box = await page.$eval("#shape", (g) => {
  const b = g.getBBox();
  return { x: b.x, y: b.y, width: b.width, height: b.height };
});
const side = Math.max(box.width, box.height) * 1.04;
const viewBox = [
  box.x + box.width / 2 - side / 2,
  box.y + box.height / 2 - side / 2,
  side,
  side,
]
  .map((n) => +n.toFixed(2))
  .join(" ");

const svg = (fill, extra = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${extra}${defs}<mask id="tidy" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">${shape}</mask><rect class="ink" x="0" y="0" width="100" height="100" fill="${fill}" mask="url(#tidy)"/></svg>`;

// One favicon for both themes: the browser picks the ink by its colour scheme.
writeFileSync(
  "public/favicon.svg",
  svg(
    brandInk.light,
    `<style>@media (prefers-color-scheme: dark) { .ink { fill: ${brandInk.dark}; } }</style>`,
  ) + "\n",
);

// A fresh, roomy page for each icon, cut to its square: a page as small as
// the icon can be captured before it reflows, or tiled once filters are used.
async function shot(path, size, body, background) {
  const sized = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await sized.setContent(
    `<html><body style="margin:0"><div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:${background ?? "transparent"}">${body}</div></body></html>`,
  );
  writeFileSync(
    path,
    await sized.screenshot({
      omitBackground: !background,
      type: "png",
      clip: { x: 0, y: 0, width: size, height: size },
    }),
  );
  await sized.close();
}
const mark = (fill, size) =>
  svg(fill).replace("<svg ", `<svg width="${size}" height="${size}" style="display:block" `);
const png = (path, size, fill) => shot(path, size, mark(fill, size));

// Browsers without SVG favicons pick one of these by colour scheme.
await png("public/favicon-light.png", 32, brandInk.light);
await png("public/favicon-dark.png", 32, brandInk.dark);
// The home screen icon needs its own background and room around the mark.
await shot("public/apple-touch-icon.png", 180, mark(brandInk.light, 124), "#ffffff");

// Extension: dark ink for a light toolbar (the default), light ink for a dark one.
mkdirSync("extension/icons/dark", { recursive: true });
for (const size of [16, 32, 48, 128]) {
  await png(`extension/icons/${size}.png`, size, brandInk.light);
  await png(`extension/icons/dark/${size}.png`, size, brandInk.dark);
}
// chrome://extensions and the Web Store show the manifest icons, which cannot
// follow the theme: there the bookmark is light with a dark edge and dark
// eyes, so it reads as white on a dark page and still shows on a light one.
const solid = shape.replace(/fill="#000000"/g, 'fill="#ffffff"');
const listing = (size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${size}" height="${size}" style="display:block">${defs}<filter id="edge" x="-10%" y="-10%" width="120%" height="120%"><feMorphology operator="dilate" radius="${(84 / size) * 1.4 > 1.6 ? 1.6 : ((84 / size) * 1.4).toFixed(2)}"/></filter><mask id="body" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">${solid}</mask><mask id="tidy" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">${shape}</mask><g filter="url(#edge)"><rect x="0" y="0" width="100" height="100" fill="${brandInk.light}" mask="url(#body)"/></g><rect x="0" y="0" width="100" height="100" fill="${brandInk.dark}" mask="url(#tidy)"/></svg>`;
mkdirSync("extension/icons/listing", { recursive: true });
for (const size of [16, 32, 48, 128])
  await shot(`extension/icons/listing/${size}.png`, size, listing(size));
await browser.close();
console.log("Built the favicon and extension icons, viewBox", viewBox);
