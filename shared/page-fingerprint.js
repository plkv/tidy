// A cheap fingerprint of a page's HTML, compared between refreshes to decide
// whether a new screenshot is worth the browser time. It covers the title,
// description, preview image, stylesheet and script files, and the visible text
// without digits, so dates and counters alone do not count as a change.
// Regular expressions keep the CPU cost low on the Workers Free plan.
const maxHtml = 524288;
const maxText = 20000;

function attributes(tag) {
  const values = {};
  for (const [, name, double, single, bare] of tag.matchAll(
    /([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
  ))
    values[name.toLowerCase()] = (double ?? single ?? bare ?? "").trim();
  return values;
}

function assetPath(value, base) {
  try {
    const url = new URL(value, base);
    return url.origin === new URL(base).origin
      ? url.pathname
      : url.origin + url.pathname;
  } catch {
    return "";
  }
}

export function pageSignals(html, pageUrl) {
  const source = String(html ?? "").slice(0, maxHtml);
  const title = (source.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "")
    .replace(/\s+/g, " ")
    .trim();
  let description = "";
  let ogImage = "";
  const assets = new Set();
  for (const [tag] of source.matchAll(/<(meta|link|script)\b[^>]*>/gi)) {
    const a = attributes(tag);
    const name = (a.name ?? a.property ?? "").toLowerCase();
    if (/^<meta/i.test(tag)) {
      if (name === "description") description = a.content ?? "";
      if (name === "og:image") ogImage = a.content ?? "";
    } else if (/^<link/i.test(tag)) {
      if (/\bstylesheet\b/i.test(a.rel ?? "") && a.href)
        assets.add(assetPath(a.href, pageUrl));
    } else if (a.src) assets.add(assetPath(a.src, pageUrl));
  }
  const text = source
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/[0-9]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxText);
  return {
    title,
    description,
    ogImage,
    assets: [...assets].filter(Boolean).sort(),
    text,
  };
}

export async function pageFingerprint(html, pageUrl) {
  const signals = pageSignals(html, pageUrl);
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(signals)),
    ),
  );
  return Array.from(bytes.slice(0, 16), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
