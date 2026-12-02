// Public links to a selection of the library. The owner saves a view (filters,
// search, order) under a random token; anyone with /s/<token> sees the sites
// that view picks, without the password. Only public facts about each site
// leave the worker: no notes, sources, labels, checks or errors, and no site
// that is down. Visits read the saved copy of the library in KV, not D1.
import { z } from "zod";
import { cachedBookmarks } from "./library-cache.js";
import { libraryView } from "../shared/library-view.js";
import { librarySorts } from "../shared/library-address.js";
import { previewKey } from "./preview.js";
import { previewImageUrl } from "../shared/preview-image.js";
import { hasProblem } from "../shared/problems.js";
import { isIndustry } from "../shared/tags.js";

const indexKey = "rain:shares";
const shareKey = (token) => `rain:share:${token}`;
const cardKey = (token) => `rain:share-card:${token}`;
const cardLimit = 1000000;
export const shareToken = /^[A-Za-z0-9_-]{22}$/;
const text = z.string().trim().max(200).optional();
export const shareViewSchema = z
  .object({
    siteType: text,
    pageType: text,
    tag: text,
    font: text,
    color: text,
    query: text,
    sort: z.enum(["newest", ...librarySorts]).optional(),
  })
  .strict();

// Empty facets and the default order are left out, so equal views compare equal.
export function shareView(input) {
  const parsed = shareViewSchema.parse(input ?? {});
  return Object.fromEntries(
    Object.entries(parsed).filter(
      ([key, value]) => value && !(key === "sort" && value === "newest"),
    ),
  );
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function listShares(env) {
  return (await env.IMAGES.get(indexKey, "json")) ?? [];
}

// A view that is shared already keeps its link. Undo after removing gives the
// old token back, so a link already sent works again.
export async function createShare(
  env,
  input,
  { token, title, now = Date.now() } = {},
) {
  const view = shareView(input);
  const shares = await listShares(env);
  const same = JSON.stringify(view);
  const existing = shares.find((s) => JSON.stringify(s.view) === same);
  if (existing) return existing;
  if (token !== undefined && (!shareToken.test(token) || shares.some((s) => s.token === token)))
    throw new Error("This link cannot be restored.");
  const share = {
    token: token ?? newToken(),
    view,
    // The name the owner saw, for link previews; the page names itself.
    title: z.string().trim().max(120).catch("").parse(title ?? ""),
    createdAt: now,
  };
  await env.IMAGES.put(shareKey(share.token), JSON.stringify(share));
  await env.IMAGES.put(indexKey, JSON.stringify([share, ...shares]));
  return share;
}

export async function deleteShare(env, token) {
  if (!shareToken.test(token)) return false;
  const shares = await listShares(env);
  await env.IMAGES.delete(shareKey(token));
  await env.IMAGES.delete(cardKey(token));
  await env.IMAGES.put(
    indexKey,
    JSON.stringify(shares.filter((s) => s.token !== token)),
  );
  return shares.some((s) => s.token === token);
}

// The preview picture of a link: drawn in the owner's browser when the link is
// made (a worker on the free plan has no time to draw it), a JPEG under 1 MB.
export async function saveShareCard(env, token, bytes) {
  const shares = await listShares(env);
  if (!shares.some((s) => s.token === token)) return false;
  const image = new Uint8Array(bytes);
  if (image.byteLength > cardLimit || image[0] !== 0xff || image[1] !== 0xd8)
    throw new Error("The preview picture is not a JPEG under 1 MB.");
  await env.IMAGES.put(cardKey(token), image.buffer, {
    metadata: { contentType: "image/jpeg" },
  });
  return true;
}

const escape = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
// What a chat or a social site shows for the link: its name, how many sites
// and the picture, written into the page because their readers run no script.
function previewTags(share, count, origin, card) {
  const title = share.title || "Tidy";
  const description = `${count} ${count === 1 ? "site" : "sites"}`;
  return [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Tidy">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${escape(`${origin}/s/${share.token}`)}">`,
    ...(card
      ? [
          `<meta property="og:image" content="${escape(`${origin}/s/${share.token}/card.jpg`)}">`,
          `<meta property="og:image:width" content="1200">`,
          `<meta property="og:image:height" content="630">`,
          `<meta name="twitter:card" content="summary_large_image">`,
        ]
      : [`<meta name="twitter:card" content="summary">`]),
  ].join("");
}

async function readShare(env, token) {
  if (!shareToken.test(token) || !env.IMAGES) return null;
  return env.IMAGES.get(shareKey(token), { type: "json", cacheTtl: 60 });
}

// What a visitor may see of one site.
export function publicBookmark(b) {
  return {
    id: b.id,
    url: b.url,
    title: b.title,
    site_type: b.site_type ?? null,
    page_type: b.page_type ?? null,
    fonts: b.fonts ?? [],
    colors: (b.colors ?? []).map(({ hex, role }) => ({ hex, role })),
    created_at: b.created_at,
    screenshot: b.screenshot ?? null,
    og_image_url: b.og_image_url ?? null,
    tags: (b.tags ?? [])
      .filter((t) => isIndustry(t))
      .map(({ tag, source }) => ({ tag, source })),
  };
}

export async function sharedSites(env, share) {
  const bookmarks = (await cachedBookmarks(env)) ?? [];
  return libraryView(
    bookmarks.filter((b) => !b.archived_at && !hasProblem(b)),
    share.view,
  ).map(publicBookmark);
}

const headers = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
};
const notFound = () =>
  Response.json(
    { error: "This link does not open any more." },
    { status: 404, headers: { ...headers, "cache-control": "no-store" } },
  );
function image(body, type) {
  return new Response(body, {
    headers: {
      ...headers,
      "content-type": type,
      "cache-control": "public, max-age=3600",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin",
    },
  });
}

// The public side of a share, answered before the password gate. Anything
// else under /s/ is not found; other addresses are left to the library.
export async function sharedResponse(request, env, { icons } = {}) {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/s\/([^/]+)(\/.*)?$/);
  if (!match) return null;
  if (!["GET", "HEAD"].includes(request.method))
    return new Response(null, { status: 405, headers });
  const [, token, rest = ""] = match;
  // The page itself is the library's app, which reads /s/<token>/data.
  if (rest === "" || rest === "/") {
    if (!shareToken.test(token)) return notFound();
    const share = await readShare(env, token);
    const asset = await env.ASSETS.fetch(
      new Request(new URL("/index.html", request.url)),
    );
    let html = await asset.text();
    if (share) {
      const [sites, card] = await Promise.all([
        sharedSites(env, share),
        env.IMAGES.get(cardKey(token), { type: "stream" }).then((value) => {
          value?.cancel?.();
          return !!value;
        }),
      ]);
      html = html
        .replace(/<title>[^<]*<\/title>/, "")
        .replace("</head>", previewTags(share, sites.length, url.origin, card) + "</head>");
    }
    // The app shows a removed link as such; the status tells readers too.
    const page = new Response(html, {
      status: share ? 200 : 404,
      headers: asset.headers,
    });
    for (const [key, value] of Object.entries(headers))
      page.headers.set(key, value);
    page.headers.set("x-frame-options", "DENY");
    page.headers.set("cache-control", "no-cache");
    page.headers.set(
      "content-security-policy",
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'",
    );
    return page;
  }
  const share = await readShare(env, token);
  if (!share) return notFound();
  if (rest === "/card.jpg") {
    const card = await env.IMAGES.get(cardKey(token), { type: "stream" });
    return card ? image(card, "image/jpeg") : notFound();
  }
  const sites = await sharedSites(env, share);
  if (rest === "/data") {
    const used = new Set(sites.flatMap((b) => b.tags.map((t) => t.tag)));
    const tagIcons = Object.fromEntries(
      Object.entries((await icons?.().catch(() => ({}))) ?? {}).filter(
        ([tag]) => used.has(tag),
      ),
    );
    return Response.json(
      { view: share.view, title: share.title ?? "", bookmarks: sites, tagIcons },
      { headers: { ...headers, "cache-control": "no-cache" } },
    );
  }
  const screenshot = rest.match(/^\/screenshots\/([^/]+)$/);
  if (screenshot) {
    const key = screenshot[1];
    if (!sites.some((b) => b.screenshot === key)) return notFound();
    const stored = await env.SCREENSHOTS?.get(key);
    return stored
      ? image(stored.body, stored.httpMetadata?.contentType || "image/jpeg")
      : notFound();
  }
  const preview = rest.match(/^\/preview\/([^/]+)$/);
  if (preview) {
    const bookmark = sites.find((b) => b.id === decodeURIComponent(preview[1]));
    const source = bookmark && previewImageUrl(bookmark.og_image_url, bookmark.url);
    if (!source) return notFound();
    const cached = await env.SCREENSHOTS?.get(await previewKey(source));
    if (cached)
      return image(cached.body, cached.httpMetadata?.contentType || "image/jpeg");
    if (new URL(source).protocol !== "https:") return notFound();
    return new Response(null, {
      status: 302,
      headers: { ...headers, location: source, "cache-control": "no-store" },
    });
  }
  return notFound();
}
