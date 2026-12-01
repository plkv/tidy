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

// A fresh page at each size: a resized page can be captured before it reflows.
async function shot(path, size, body, background) {
  const sized = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await sized.setContent(
    `<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${background ?? "transparent"}">${body}</body></html>`,
  );
  writeFileSync(
    path,
    await sized.screenshot({ omitBackground: !background, type: "png" }),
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
await browser.close();
console.log("Built the favicon and extension icons, viewBox", viewBox);
