// The picture Tidy takes of the page in the owner's own browser becomes the
// site's screenshot at once: it costs no cloud browser time, shows exactly
// what the owner saw (signed-in pages included), and the page text, fonts and
// colours read from the same page go with it. Sent without a picture, what
// was read from the page fills only what the site lacks, such as a site that
// refuses the cloud browser and so has no text, fonts or colours.
import { z } from "zod";
import { addMonths } from "../server/domain.js";
import { canonicalFontNames } from "../shared/font-names.js";
import { normalizeUrl, homeAddresses } from "../server/domain.js";
import { spreadDate } from "./jobs.js";
import { challengePage } from "../shared/capture-page.js";

// Requests are capped at 1 MB, and base64 adds a third.
export const snapshotLimit = 700000;
export const snapshotSchema = z.object({
  pageUrl: z.string().min(1).max(2048),
  image: z
    .string()
    .max(Math.ceil((snapshotLimit * 4) / 3) + 32)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
    .optional(),
  title: z.string().max(250).optional(),
  description: z.string().max(1000).optional(),
  content: z.string().max(10000).optional(),
  ogImage: z.string().max(2048).nullable().optional(),
  fonts: z.array(z.string().max(100)).max(8).optional(),
  colors: z
    .array(
      z.object({
        hex: z.string().regex(/^#[0-9a-f]{6}$/i),
        role: z.enum(["background", "text", "accent"]),
      }),
    )
    .max(8)
    .optional(),
});

function decode(dataUrl) {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function saveSnapshot(env, store, id, body, now = Date.now()) {
  const b = await store.raw(id);
  // The picture belongs to the site: the page the library takes its pictures
  // of, or the site's own address as Tidy finds it. The cloud may have moved
  // its pictures to the home page after a 404 that only it got (Instagram
  // answers so without a login); the owner's browser opened the page, so the
  // pictures come from it again. Any other page (the address was edited in
  // the panel) is not used.
  const page = normalizeUrl(body.pageUrl);
  const own = page !== b.capture_url && homeAddresses(page).includes(b.url);
  if (page !== b.capture_url && !own)
    return { saved: false, reason: "The picture is of another address." };
  // Taken while the site still asks the owner to prove they are human.
  if (challengePage(body.title))
    return {
      saved: false,
      reason: "The site is still checking that you are human. Pass the check, then click Update.",
    };
  const hadText = !!b.content;
  if (!body.image) {
    await fillMissing(store, b, body);
    await retag(store, b.id, hadText, now);
    return { saved: true };
  }
  const image = decode(body.image);
  if (image.byteLength > snapshotLimit || image[0] !== 0xff || image[1] !== 0xd8)
    throw new Error("The picture is not a JPEG under 700 KB.");
  if (
    !(await store.reserve(
      "image_bytes",
      image.byteLength,
      Number(env.IMAGE_STORAGE_LIMIT_BYTES || 8000000000),
      0,
    ))
  )
    throw new Error(
      "The free screenshot storage limit has been reached. Export the library before adding more images.",
    );
  const filename = `${b.id}-${crypto.randomUUID()}.jpg`;
  await env.SCREENSHOTS.put(filename, image, {
    httpMetadata: { contentType: "image/jpeg" },
  });
  const fonts = canonicalFontNames(body.fonts ?? []);
  const next = spreadDate(addMonths(now, 6), now);
  await store.update(b.id, {
    title: b.title_locked ? b.title : body.title?.trim() || b.title,
    ...(body.description !== undefined ? { description: body.description } : {}),
    og_image_url: body.ogImage || b.og_image_url || null,
    fonts_json: b.fonts_locked ? b.fonts_json : JSON.stringify(fonts),
    detected_fonts_json: JSON.stringify(fonts),
    colors_json: JSON.stringify(body.colors ?? []),
    content: body.content ?? b.content,
    screenshot: filename,
    screenshot_at: now,
    ...(own ? { capture_url: page } : {}),
    next_screenshot_at: next,
    capture_error: null,
  });
  // The cloud does not take the same picture again.
  await store
    .stmt(
      "UPDATE jobs SET status='scheduled', run_at=?, attempts=0, lease_until=NULL, error=NULL WHERE bookmark_id=? AND type='capture' AND status='queued'",
      next,
      b.id,
    )
    .run();
  await retag(store, b.id, hadText, now);
  return { saved: true };
}

const count = (json) => {
  try {
    return JSON.parse(json || "[]").length;
  } catch {
    return 0;
  }
};

// Only empty fields take the page's values; nothing the site already has,
// or that the owner set, is replaced.
async function fillMissing(store, b, body) {
  const fonts = canonicalFontNames(body.fonts ?? []);
  const patch = {
    ...(!b.description && body.description ? { description: body.description } : {}),
    ...(!b.og_image_url && body.ogImage ? { og_image_url: body.ogImage } : {}),
    ...(!b.content && body.content ? { content: body.content } : {}),
    ...(!b.fonts_locked && !count(b.fonts_json) && fonts.length
      ? { fonts_json: JSON.stringify(fonts), detected_fonts_json: JSON.stringify(fonts) }
      : {}),
    ...(!count(b.colors_json) && body.colors?.length
      ? { colors_json: JSON.stringify(body.colors) }
      : {}),
  };
  if (Object.keys(patch).length) await store.update(b.id, patch);
}

// A site classified without its page text (or not at all) is classified
// again once the text arrives; the tag job leaves the owner's own choices.
async function retag(store, id, hadText, now) {
  const current = await store.raw(id);
  if (
    !current.tags_locked &&
    current.content &&
    (!current.site_type || !hadText)
  ) {
    await store.update(id, { tagged_at: null });
    await store.enqueue(id, "tag", now);
  }
}
