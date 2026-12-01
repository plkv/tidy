import { metadataImages } from "../shared/preview-metadata.js";
import { imageContentType, previewLimits } from "../shared/preview-path.js";
const recent = new Map();
export async function previewKey(value) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return (
    "previews/" +
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  );
}
async function readPublic(value, policy, html = false) {
  let url = value;
  for (let i = 0; i <= previewLimits.redirects; i++) {
    await policy.validate(url);
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(previewLimits.timeout),
      headers: {
        accept: html ? "text/html" : "image/*",
        "user-agent": "BookmarkLibrary/0.1",
      },
    });
    if (
      [301, 302, 303, 307, 308].includes(response.status) &&
      response.headers.get("location")
    ) {
      url = new URL(response.headers.get("location"), url).href;
      await response.body?.cancel();
      continue;
    }
    const type = html
      ? /^(text\/html|application\/xhtml\+xml)(;|$)/i.test(
          response.headers.get("content-type") ?? "",
        )
        ? "text/html"
        : null
      : imageContentType(response.headers.get("content-type"));
    if (!response.ok || !type) {
      await response.body?.cancel();
      throw Error("Preview unavailable");
    }
    const reader = response.body.getReader(),
      chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > (html ? previewLimits.maxHtmlBytes : previewLimits.maxBytes)) {
        await reader.cancel();
        throw Error("Preview too large");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (!size) throw Error("Empty preview");
    return { bytes, type, url };
  }
  throw Error("Too many preview redirects");
}
export async function repairPreview(bookmark, env, store, policy) {
  if ((recent.get(bookmark.id) ?? 0) > Date.now()) return;
  recent.set(bookmark.id, Date.now() + 300000);
  if (recent.size > 1000) recent.delete(recent.keys().next().value);
  async function save(url) {
    const image = await readPublic(url, policy);
    if (
      !(await store.reserve(
        "image_bytes",
        image.bytes.length,
        Number(env.IMAGE_STORAGE_LIMIT_BYTES || 8000000000),
        0,
      ))
    )
      return false;
    await env.SCREENSHOTS.put(await previewKey(url), image.bytes, {
      httpMetadata: { contentType: image.type },
    });
    const current = await store.raw(bookmark.id);
    if (
      current &&
      current.url === bookmark.url &&
      current.og_image_url === bookmark.og_image_url &&
      url !== bookmark.og_image_url
    )
      await store.update(bookmark.id, { og_image_url: url });
    return true;
  }
  if (bookmark.og_image_url)
    try {
      if (await save(bookmark.og_image_url)) return;
    } catch {}
  for (const page of [
    ...new Set([bookmark.url, bookmark.capture_url].filter(Boolean)),
  ])
    try {
      const html = await readPublic(page, policy, true);
      for (const url of metadataImages(
        new TextDecoder().decode(html.bytes),
        html.url,
      ).slice(0, previewLimits.metadataCandidates)) {
        if (url === bookmark.og_image_url) continue;
        try {
          if (await save(url)) return;
        } catch {}
      }
    } catch {}
}
