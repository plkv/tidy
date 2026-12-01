import { canonicalFontNames } from "./font-names.js";
import { pixelAccents, pixelAccentSettings } from "./pixel-accents.js";
export const captureSettings = {
  width: 1440,
  height: 900,
  defaultScreens: 1,
  quality: 82,
  timeout: 8000,
  scrollWait: 400,
};
const rejectNames =
  /^(reject all(?: cookies)?|reject(?: non-essential| optional)? cookies|decline(?: all)?|only necessary|necessary only|essential only|accept necessary(?: cookies)?|alle ablehnen|alles ablehnen|ablehnen|nur notwendige(?: cookies)?|nur erforderliche(?: cookies)?|tout refuser|refuser tout|tout rejeter|rechazar todo|rechazar todas|solo necesarias|rejeitar tudo|apenas necess[aá]rias|только необходимые|отклонить все)$/i;
const knownRejects = [
  "#onetrust-reject-all-handler",
  "#CybotCookiebotDialogBodyButtonDecline",
  "#didomi-notice-disagree-button",
  ".cky-btn-reject",
  'button[data-cky-tag="reject-button"]',
];
export async function dismissCookieConsent(page) {
  let dismissed = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    let clicked = false;
    for (const selector of knownRejects) {
      const target = page.locator(selector).first();
      if (await target.isVisible().catch(() => false)) {
        await target.click({ timeout: 1000 }).catch(() => {});
        clicked = true;
        dismissed = true;
        break;
      }
    }
    if (!clicked)
      for (const role of ["button", "link"]) {
        const target = page.getByRole(role, { name: rejectNames }).first();
        if (await target.isVisible().catch(() => false)) {
          await target.click({ timeout: 1000 }).catch(() => {});
          clicked = true;
          dismissed = true;
          break;
        }
      }
    if (!clicked) break;
    await page.waitForTimeout(150);
  }
  return { dismissed };
}
export const cookieRejectSource = rejectNames.source;
export const cookieRejectSelectors = knownRejects;
export const visualMetadataScript = String.raw`(() => {
    const generic = new Set([
      "serif",
      "sans-serif",
      "monospace",
      "system-ui",
      "ui-sans-serif",
      "ui-serif",
      "inherit",
      "initial",
      "-apple-system",
      "blinkmacsystemfont",
    ]);
    const faces = Array.from(document.fonts)
      .filter((face) => face.status === "loaded")
      .map((face) => face.family.replaceAll('"', "").replaceAll("'", ""));
    const fonts = new Map(),
      colors = new Map();
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    function hex(value) {
      if (!value || value === "transparent" || value === "rgba(0, 0, 0, 0)")
        return null;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const p = context.getImageData(0, 0, 1, 1).data;
      if (p[3] < 220) return null;
      return (
        "#" +
        Array.from(p.slice(0, 3))
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("")
      );
    }
    const visible = (el) => {
      const r = el.getBoundingClientRect(),
        s = getComputedStyle(el);
      return (
        r.bottom > 0 &&
        r.top < innerHeight &&
        r.width > 0 &&
        r.height > 0 &&
        s.visibility !== "hidden" &&
        s.display !== "none"
      );
    };
    const elements = Array.from(
      document.querySelectorAll("body,main,header,section,h1,h2,p,a,button"),
    )
      .filter(visible)
      .slice(0, 300);
    for (const element of elements) {
      if (!element.textContent?.trim()) continue;
      const style = getComputedStyle(element);
      const families = style.fontFamily
        .split(",")
        .map((f) => f.trim().replaceAll('"', "").replaceAll("'", ""));
      const family =
        families.find((f) => faces.includes(f)) ??
        families.find((f) => !generic.has(f.toLowerCase()));
      if (family)
        fonts.set(
          family,
          (fonts.get(family) ?? 0) + Math.min(element.textContent.length, 300),
        );
    }
    // Colours: the page's backgrounds and its accents, that is buttons, links,
    // headings and gradients in a colour of their own. An accent outranks a
    // background, which outranks text, whichever was seen first.
    const rank = { text: 0, background: 1, accent: 2 };
    const chroma = (key) => {
      const v = [1, 3, 5].map((i) => parseInt(key.slice(i, i + 2), 16) / 255);
      return Math.max(...v) - Math.min(...v);
    };
    function paint(value, role, weight, accentChroma) {
      const key = hex(value);
      if (!key) return;
      if (accentChroma !== undefined && chroma(key) >= accentChroma)
        role = "accent";
      const previous = colors.get(key);
      colors.set(key, {
        hex: key,
        role:
          previous && rank[previous.role] > rank[role] ? previous.role : role,
        weight: (previous?.weight ?? 0) + weight,
      });
    }
    const controls =
      "a,button,[role=button],input[type=submit],input[type=button]";
    const ownText = (el) =>
      Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && n.textContent.trim(),
      );
    const painted = Array.from(
      document.querySelectorAll(
        "body,main,header,nav,section,footer,article,aside,div,h1,h2,h3,p,li,span,strong,em," +
          controls,
      ),
    )
      .filter(visible)
      .slice(0, 1500);
    for (const element of painted) {
      const style = getComputedStyle(element),
        r = element.getBoundingClientRect();
      const area =
        Math.min(r.width, innerWidth) * Math.min(r.height, innerHeight);
      const control = element.matches(controls);
      // A button's own fill is an accent once it has a colour; a grey or
      // black one stays a background.
      paint(
        style.backgroundColor,
        "background",
        control ? Math.max(area, 1000) : area,
        control ? 0.2 : undefined,
      );
      const stops = style.backgroundImage.match(/rgba?\([^)]*\)/g) ?? [];
      for (const stop of stops)
        paint(stop, "background", area / stops.length, 0.2);
      if (control && parseFloat(style.borderTopWidth) >= 1)
        paint(style.borderTopColor, "text", 1000, 0.2);
      // Text in a strong colour (a link, a heading) is an accent; slate and
      // other greyish text stays text.
      if (ownText(element))
        paint(style.color, "text", Math.min(area, 5000), 0.3);
    }
    const ranked = [...colors.values()].sort((a, b) => b.weight - a.weight);
    const close = (a, b) =>
      [1, 3, 5].every(
        (i) =>
          Math.abs(
            parseInt(a.hex.slice(i, i + 2), 16) -
              parseInt(b.hex.slice(i, i + 2), 16),
          ) <= 24,
      );
    const picked = [];
    const take = (role, limit) => {
      for (const c of ranked)
        if (
          c.role === role &&
          picked.filter((p) => p.role === role).length < limit &&
          !picked.some((p) => close(p, c))
        )
          picked.push(c);
    };
    take("background", 2);
    take("accent", 3);
    for (const c of ranked)
      if (picked.length < 5 && !picked.includes(c)) picked.push(c);
    return {
      fonts: [...fonts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([family]) => family),
      colors: picked
        .sort((a, b) => b.weight - a.weight)
        .map(({ hex, role }) => ({ hex, role })),
    };
})()`;
// Colours shown in pictures, video and canvas: the first screen is taken
// small and read on a blank page, where no site policy blocks the picture.
export async function readPixelAccents(page) {
  const shot = await page.screenshot({
    type: "jpeg",
    quality: 80,
    clip: {
      x: 0,
      y: 0,
      width: captureSettings.width,
      height: captureSettings.height,
    },
  });
  const blank = await page.context().newPage();
  try {
    const { width, height } = pixelAccentSettings;
    const data = await blank.evaluate(
      async ({ src, width, height }) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, width, height);
        return Array.from(context.getImageData(0, 0, width, height).data);
      },
      {
        src: `data:image/jpeg;base64,${shot.toString("base64")}`,
        width,
        height,
      },
    );
    return pixelAccents(data, 4);
  } finally {
    await blank.close();
  }
}
export async function readVisualMetadata(page) {
  const visual = await page.evaluate(visualMetadataScript);
  // CDP reports the actual rendered font family, including CSS font aliases.
  let session;
  try {
    session = await page.context().newCDPSession(page);
    await session.send("DOM.enable");
    await session.send("CSS.enable");
    const { root } = await session.send("DOM.getDocument", { depth: 0 });
    const fonts = new Map();
    for (const selector of ["h1", "main p", "p", "button"]) {
      const { nodeId } = await session.send("DOM.querySelector", {
        nodeId: root.nodeId,
        selector,
      });
      if (!nodeId) continue;
      const result = await session.send("CSS.getPlatformFontsForNode", {
        nodeId,
      });
      for (const font of result.fonts ?? [])
        if (font.glyphCount > 0 && !/emoji|icon|awesome/i.test(font.familyName))
          fonts.set(
            font.familyName,
            (fonts.get(font.familyName) ?? 0) + font.glyphCount,
          );
    }
    if (fonts.size) {
      const rendered = [...fonts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([family]) => family);
      // Some foundries put a notice instead of the family into the font file
      // ("Copyright Klim Type Foundry"); the name the page's CSS gives it
      // stands in for it.
      const named = canonicalFontNames(rendered);
      const css = canonicalFontNames(visual.fonts).filter(
        (family) => !named.includes(family),
      );
      visual.fonts =
        named.length < rendered.length && css.length
          ? [...named, css[0]]
          : rendered;
    }
  } catch {
  } finally {
    await session?.detach().catch(() => {});
  }
  visual.fonts = canonicalFontNames(visual.fonts);
  return visual;
}
export async function screenshotPage(
  page,
  { screens = captureSettings.defaultScreens, path } = {},
) {
  const height = await page.evaluate(
    ({ height, screens }) =>
      Math.min(
        Math.max(document.documentElement.scrollHeight, innerHeight),
        height * screens,
      ),
    { height: captureSettings.height, screens },
  );
  if (screens > 1) {
    await page.evaluate(
      (height) => window.scrollTo(0, height),
      captureSettings.height,
    );
    await page.waitForTimeout(captureSettings.scrollWait);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(captureSettings.scrollWait);
  }
  return page.screenshot({
    ...(path ? { path } : {}),
    type: "jpeg",
    quality: captureSettings.quality,
    animations: "disabled",
    timeout: captureSettings.timeout,
    fullPage: screens > 1,
    ...(screens > 1
      ? { clip: { x: 0, y: 0, width: captureSettings.width, height } }
      : {}),
  });
}

// Some sites answer 404 or 410 yet show their page (single-page apps, odd
// hosting); only a page that says it was not found counts as gone.
export const notFoundPage = (title = "", content = "") =>
  /\b(?:404|410)\b|not found|page (?:does not|doesn't) exist|no longer (?:exists|available)/i.test(
    `${title} ${String(content).slice(0, 300)}`,
  );

// A screen that asks the visitor to prove they are human stands in front of
// the site; it is never kept as the site's picture or title.
export const challengePage = (title = "") =>
  /^(just a moment|attention required|access denied|security (?:verification|check)|verify you are human|are you a robot|one more step)/i.test(
    String(title).trim(),
  );
