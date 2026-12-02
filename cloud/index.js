import {
  cachedLibraryResponse,
  cachedBookmarks,
  changesResponse,
  readOnlyResponse,
  scheduledMaintenance,
  isQuotaError,
  markQuota,
  quotaState,
} from "./library-cache.js";
import { quotaCopy } from "../shared/quota-copy.js";
import { withImages } from "./images.js";
import { previewKey, repairPreview } from "./preview.js";
import { searchReferences, referenceView } from "../shared/references.js";
import { clientEntry, clientStyles } from "../shared/client-version.js";
import { previewImageUrl } from "../shared/preview-image.js";
import { canonicalFontNames } from "../shared/font-names.js";
import {
  importRowSchema,
  sourceMetadata,
  exportSource,
} from "../shared/import-bookmarks.js";
import { categoryLabel, siteTypes } from "../shared/classification.js";
import {
  guessPageType,
  normalizePageType,
  pageLabel,
  pageTypes,
} from "../shared/pages.js";
import { saveSnapshot, snapshotSchema } from "./snapshot.js";
import { isIndustry, normalizeTag } from "../shared/tags.js";
import { isTagIcon } from "../shared/tag-icons.js";
import { z } from "zod";
import { CloudStore } from "./store.js";
import { normalizeUrl } from "../server/domain.js";
import { authenticate, createCloudNetwork } from "./services.js";
import { processOne } from "./jobs.js";
import { captureEstimates } from "../shared/capture-eta.js";
import { refreshBookmark } from "./refresh.js";
import { isExtensionRequest } from "../shared/extension.js";
import {
  sharedResponse,
  listShares,
  createShare,
  deleteShare,
  saveShareCard,
} from "./shares.js";

const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
// Deleting is for good: the rows go and so do the screenshots in storage.
async function forget(env, store, ids) {
  const files = await store.remove(ids);
  await Promise.all(
    files.map((file) => env.SCREENSHOTS?.delete?.(file).catch(() => {})),
  );
}
async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Request body is missing.");
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 1048576) {
      await reader.cancel();
      throw new Error("Import up to 1000 bookmarks at a time.");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return JSON.parse(text);
}

export function createHandler({
  auth = authenticate,
  networkFactory = createCloudNetwork,
  process = processOne,
} = {}) {
  return {
    async fetch(request, env, ctx) {
      env = withImages(env);
      // Shared selections are public: they are answered before the gate.
      const shared = await sharedResponse(request, env, {
        icons: () => new CloudStore(env.DB).tagIcons(),
      });
      if (shared) return shared;
      const denied = await auth(request, env);
      if (denied) return denied;
      const url = new URL(request.url);
      const route = url.pathname;
      const method = request.method;
      const extension = isExtensionRequest(request, route);
      if (
        !extension &&
        (request.headers.get("sec-fetch-site") === "cross-site" ||
          (request.headers.get("origin") &&
            request.headers.get("origin") !== url.origin))
      )
        return json({ error: "This origin cannot access the library." }, 403);
      const store = new CloudStore(env.DB);
      const policy = networkFactory();
      try {
        if (
          !["GET", "HEAD"].includes(method) &&
          route.startsWith("/api/") &&
          route !== "/api/maintenance"
        ) {
          const blocked = await readOnlyResponse(env);
          if (blocked) return blocked;
        }
        if (route === "/api/bookmarks" && method === "GET") {
          if (env.IMAGES)
            return (
              (await cachedLibraryResponse(request, env)) ||
              json({ error: quotaCopy.unavailable }, 503)
            );
          const etag = `"${await store.revision()}"`;
          if (request.headers.get("if-none-match") === etag)
            return new Response(null, {
              status: 304,
              headers: { etag, "cache-control": "private, no-cache" },
            });
          const response = json({ bookmarks: await store.list() });
          response.headers.set("etag", etag);
          return response;
        }
        // Clients follow the change feed after loading the saved copy. An idle
        // poll reads no library rows.
        if (route === "/api/changes" && method === "GET")
          return changesResponse(request, env, store);
        if (route === "/api/maintenance" && method === "POST") {
          return json({ scheduled: true }, 202);
        }
        if (route === "/api/references" && method === "GET") {
          return json({
            revision: env.IMAGES ? "cached" : await store.revision(),
            ...searchReferences(
              env.IMAGES
                ? (await cachedBookmarks(env, store)) || []
                : await store.list(),
              new URL(request.url).searchParams,
            ),
          });
        }
        const referenceMatch = route.match(/^\/api\/references\/([^/]+)$/);
        if (referenceMatch && method === "GET") {
          const referenceId = decodeURIComponent(referenceMatch[1]);
          const bookmark = env.IMAGES
            ? (await cachedBookmarks(env, store))?.find(
                (b) => b.id === referenceId,
              )
            : await store.item(referenceId);
          if (!bookmark) return json({ error: "Reference not found." }, 404);
          const blocked = env.IMAGES && (await readOnlyResponse(env));
          const raw = blocked ? null : await store.raw(bookmark.id);
          return json({
            ...referenceView(
              { ...bookmark, content: raw?.content || "" },
              { includeContent: !blocked },
            ),
            readOnly: !!blocked,
          });
        }
        if (route === "/api/client-version" && method === "GET") {
          if (!env.ASSETS) return json({ error: "Build unavailable." }, 503);
          const asset = await env.ASSETS.fetch(
            new Request(new URL("/index.html", request.url)),
          );
          const html = await asset.text();
          const entryScript = clientEntry(html);
          return entryScript
            ? json({ entryScript, stylesheets: clientStyles(html) })
            : json({ error: "Build unavailable." }, 503);
        }
        const previewMatch = route.match(
          /^\/api\/bookmarks\/([^/]+)\/preview$/,
        );
        if (previewMatch && method === "GET") {
          const previewId = decodeURIComponent(previewMatch[1]);
          const bookmark = env.IMAGES
            ? (await cachedBookmarks(env))?.find((b) => b.id === previewId)
            : await store.raw(previewId);
          if (!bookmark) return json({ error: "Preview not found." }, 404);
          const url = previewImageUrl(bookmark.og_image_url, bookmark.url);
          if (url) {
            const cached = await env.SCREENSHOTS?.get(await previewKey(url));
            if (cached)
              return new Response(cached.body, {
                headers: {
                  "content-type":
                    cached.httpMetadata?.contentType || "image/jpeg",
                  "cache-control": "private, max-age=86400",
                  "content-security-policy": "default-src 'none'; sandbox",
                  "x-content-type-options": "nosniff",
                },
              });
          }
          if (env.PREVIEW_RECOVERY === "1" && !(await readOnlyResponse(env)))
            ctx.waitUntil(
              repairPreview(bookmark, env, store, policy).catch(() => {}),
            );
          if (!url) return json({ error: "Preview not found." }, 404);
          await policy.validate(url);
          return new Response(null, {
            status: 302,
            headers: {
              location: url,
              "cache-control": "private, no-store",
              "referrer-policy": "no-referrer",
            },
          });
        }
        if (route === "/api/settings" && ["GET", "PATCH"].includes(method)) {
          const settings =
            method === "PATCH"
              ? await store.saveSettings(
                  z
                    .object({
                      recapture: z.enum(["manual", "scheduled"]).optional(),
                      healthChecks: z.enum(["quarterly", "off"]).optional(),
                    })
                    .parse(await readJson(request)),
                )
              : await store.settings();
          return json({
            settings,
            usage: await store.usage(),
            limits: {
              browserSeconds: 540,
              neurons: 9000,
              imageBytes: Number(env.IMAGE_STORAGE_LIMIT_BYTES || 8000000000),
            },
          });
        }
        // Public links to a selection: the owner lists, makes and removes them.
        if (route === "/api/shares" && ["GET", "POST"].includes(method)) {
          if (!env.IMAGES)
            return json({ error: "Sharing needs the cloud library." }, 503);
          if (method === "GET") return json({ shares: await listShares(env) });
          const body = await readJson(request);
          return json(
            {
              share: await createShare(env, body.view, {
                token: typeof body.token === "string" ? body.token : undefined,
                title: typeof body.title === "string" ? body.title : "",
              }),
            },
            201,
          );
        }
        const cardMatch = route.match(/^\/api\/shares\/([^/]+)\/card$/);
        if (cardMatch && method === "PUT") {
          if (!env.IMAGES)
            return json({ error: "Sharing needs the cloud library." }, 503);
          if (Number(request.headers.get("content-length") || 0) > 1000000)
            return json({ error: "The preview picture is too large." }, 413);
          return (await saveShareCard(
            env,
            decodeURIComponent(cardMatch[1]),
            await request.arrayBuffer(),
          ))
            ? json({ saved: true })
            : json({ error: "Link not found." }, 404);
        }
        const shareMatch = route.match(/^\/api\/shares\/([^/]+)$/);
        if (shareMatch && method === "DELETE") {
          if (!env.IMAGES)
            return json({ error: "Sharing needs the cloud library." }, 503);
          return (await deleteShare(env, decodeURIComponent(shareMatch[1])))
            ? json({ deleted: true })
            : json({ error: "Link not found." }, 404);
        }
        // Icons of tags and industries: read by the library and Tidy; a null
        // icon gives the tag its base icon back.
        if (route === "/api/tag-icons" && ["GET", "PUT"].includes(method)) {
          if (method === "GET") return json({ icons: await store.tagIcons() });
          const body = z
            .object({
              tag: z.string().min(1).max(40),
              icon: z
                .string()
                .refine(isTagIcon, "Choose an icon from the set or an emoji.")
                .nullable(),
            })
            .parse(await readJson(request));
          const tag = normalizeTag(body.tag);
          if (!tag) return json({ error: "Give the tag a name." }, 400);
          return json({ icons: await store.setTagIcon(tag, body.icon) });
        }
        if (route === "/api/capture-queue" && method === "GET") {
          const now = Date.now();
          const [jobs, usage] = await Promise.all([
            store.activeJobs(),
            store.usage(now),
          ]);
          return json({
            now,
            estimates: captureEstimates(jobs, {
              now,
              ...usage,
              jobsPerRun: env.JOBS_PER_RUN,
            }),
          });
        }
        if (route === "/api/status" && method === "GET")
          return json({
            local: false,
            model: { available: !!env.AI, model: "Cloudflare Workers AI" },
          });
        if (route === "/api/export" && method === "GET") {
          const response = json({
            version: 1,
            exportedAt: Date.now(),
            bookmarks: (env.IMAGES
              ? (await cachedBookmarks(env, store)) || []
              : await store.list()
            ).map((b) => ({
              url: b.url,
              title: b.title,
              ...exportSource(b),
              captureUrl: b.capture_url,
              tags: b.tags.map((t) => t.tag),
            })),
          });
          response.headers.set(
            "content-disposition",
            `attachment; filename="bookmarks-${new Date().toISOString().slice(0, 10)}.json"`,
          );
          return response;
        }
        if (route === "/api/bookmarks" && method === "POST") {
          const body = z
            .object({ url: z.string().min(1).max(2048) })
            .parse(await readJson(request));
          const normalized = normalizeUrl(body.url);
          await policy.validate(normalized);
          const result = await store.add(normalized);
          return json(result, result.duplicate ? 200 : 201);
        }
        // What the browser extension needs to show one page: the saved site,
        // if any, and the choices for its fields.
        if (route === "/api/extension/lookup" && method === "GET") {
          const address = z
            .string()
            .min(1)
            .max(2048)
            .parse(url.searchParams.get("url"));
          const choices = await store.choices();
          return json({
            // The address as the library keeps it: tracking parameters removed.
            url: normalizeUrl(address),
            bookmark: await store.findByUrl(address),
            categories: choices.categories.map((value) => ({
              value,
              label: categoryLabel(value),
            })),
            pages: choices.pages.map((value) => ({
              value,
              label: pageLabel(value),
            })),
            // The page's own article markup is passed along by the extension.
            pageType: guessPageType(normalizeUrl(address), {
              article: url.searchParams.get("article") === "1",
            }),
            industries: await store.industries(),
            labels: (await store.labels()).map((row) => row.tag),
            icons: await store.tagIcons(),
            counts: await store.facetCounts(),
          });
        }
        if (route === "/api/tags" && method === "POST") {
          // Rename, merge, delete and undo of the owner's own tags.
          const ids = z.array(z.string().uuid()).max(5000).optional();
          const body = z
            .object({
              changes: z
                .array(
                  z.object({
                    tag: z.string().min(1).max(40),
                    add: ids,
                    remove: ids,
                  }),
                )
                .min(1)
                .max(4),
            })
            .parse(await readJson(request));
          const changes = body.changes.map((change) => ({
            ...change,
            tag: normalizeTag(change.tag),
          }));
          const own = await store.ownIndustries();
          if (changes.some(({ tag }) => !tag || isIndustry(tag, own)))
            return json({ error: "Industries cannot be changed here." }, 400);
          await store.editTags(changes);
          return json({ ok: true });
        }
        if (route === "/api/import" && method === "POST") {
          // The client sends small batches to stay within Workers Free query limits.
          const body = z
            .object({ bookmarks: z.array(importRowSchema).max(3) })
            .parse(await readJson(request));
          let added = 0;
          let duplicates = 0;
          const errors = [];
          for (const [index, row] of body.bookmarks.entries()) {
            try {
              const normalized = normalizeUrl(row.url);
              await policy.validate(normalized);
              // The saved page is captured, as for a site added by hand.
              const captureUrl = row.captureUrl
                ? normalizeUrl(row.captureUrl)
                : normalized;
              await policy.validate(captureUrl);
              const result = await store.add(normalized);
              if (result.duplicate) {
                duplicates++;
                await store.update(
                  result.bookmark.id,
                  sourceMetadata(row, result.bookmark),
                );
                continue;
              }
              added++;
              // Imported sites are captured in one local batch, not by the cloud.
              await store.holdForBatch(result.bookmark.id, "capture");
              if (row.tags?.length)
                await store.setTags(
                  result.bookmark.id,
                  row.tags,
                  row.tagsLocked === false ? "auto" : "manual",
                );
              await store.update(result.bookmark.id, {
                capture_url: captureUrl,
                ...sourceMetadata(row),
                ...(row.title?.trim()
                  ? { title: row.title.trim(), title_locked: 1 }
                  : {}),
              });
              // Imported descriptions are classified without waiting for a capture.
              const imported = await store.raw(result.bookmark.id);
              if (
                !imported.tags_locked &&
                !imported.tagged_at &&
                (imported.description || imported.content)
              )
                await store.enqueue(imported.id, "tag");
            } catch (error) {
              errors.push({ row: index + 1, error: error.message });
            }
          }
          return json({ added, duplicates, errors });
        }
        // Several sites at once, deleted for good.
        if (route === "/api/bookmarks/bulk" && method === "POST") {
          const body = z
            .object({
              ids: z.array(z.string().uuid()).min(1).max(1000),
              action: z.enum(["delete"]),
            })
            .parse(await readJson(request));
          await forget(env, store, body.ids);
          return json({ ok: true });
        }
        // A category, page type or industry renamed, merged, taken away or put
        // back on every site that has it.
        if (route === "/api/facets" && method === "POST") {
          const value = z.string().min(1).max(40).nullable();
          const body = z
            .object({
              field: z.enum(["category", "page", "industry", "font"]),
              from: value,
              to: value,
              ids: z.array(z.string().uuid()).max(5000).optional(),
            })
            .parse(await readJson(request));
          const name = (v) =>
            v === null || siteTypes.includes(v) || pageTypes.includes(v)
              ? v
              : body.field === "font"
                ? (canonicalFontNames([v])[0] ?? "")
                : normalizeTag(v);
          const from = name(body.from);
          const to = name(body.to);
          if (from === "" || to === "")
            return json({ error: "Give the choice a name." }, 400);
          if (from === to) return json({ moved: [] });
          return json({
            moved: await store.moveFacet(
              body.field,
              from,
              to,
              body.ids ?? null,
            ),
          });
        }
        const match = route.match(
          /^\/api\/bookmarks\/([a-f0-9-]{36})(?:\/(capture|check|tag|refresh|snapshot))?$/,
        );
        if (match && ["PATCH", "POST", "DELETE"].includes(method)) {
          const [, id, action] = match;
          if (!(await store.raw(id)))
            return json({ error: "Bookmark not found." }, 404);
          if (method === "DELETE" && !action) {
            await forget(env, store, [id]);
            return json({ deleted: id });
          }
          if (method === "PATCH" && !action) {
            const body = z
              .object({
                // A built-in category or one the owner names.
                siteType: z.string().max(40).nullable().optional(),
                pageType: z.string().max(40).nullable().optional(),
                tags: z.array(z.string().max(40)).max(12).optional(),
                labels: z.array(z.string().max(40)).max(30).optional(),
                fonts: z.array(z.string().max(100)).max(20).optional(),
                // The saved address; the screenshot is taken of it.
                url: z.string().max(2048).optional(),
                captureUrl: z.string().max(2048).optional(),
              })
              .parse(await readJson(request));
            const address = body.url ?? body.captureUrl;
            if (address) {
              const normalized = normalizeUrl(address);
              await policy.validate(normalized);
              const current = await store.raw(id);
              if (body.url && normalized !== current.url) {
                const taken = await store.idByUrl(normalized);
                if (taken && taken !== id)
                  // The edit window shows this under the address field.
                  return json(
                    {
                      error: "This address is already in the library.",
                      field: "url",
                    },
                    409,
                  );
                await store.update(id, { url: normalized });
              }
              if (normalized !== current.capture_url) {
                await store.update(id, {
                  capture_url: normalized,
                  next_screenshot_at: Date.now(),
                  next_check_at: Date.now(),
                  failure_count: 0,
                  health: "unknown",
                });
                await store.enqueue(id, "capture");
                await store.enqueue(id, "health");
              }
            }
            const own = (value, normalize) =>
              value === null || value === undefined || siteTypes.includes(value)
                ? value
                : normalize(value);
            body.siteType = own(body.siteType, normalizeTag);
            body.pageType = own(body.pageType, normalizePageType);
            if (body.siteType === "" || body.pageType === "")
              return json({ error: "Give the choice a name." }, 400);
            if (body.pageType !== undefined)
              await store.update(id, {
                page_type: body.pageType,
              });
            if (body.tags !== undefined || body.siteType !== undefined)
              await store.setCuratedFacets(
                id,
                {
                  ...(body.siteType !== undefined
                    ? { category: body.siteType }
                    : {}),
                  ...(body.tags !== undefined ? { industries: body.tags } : {}),
                },
                "manual",
              );
            if (body.labels !== undefined)
              await store.setLabels(id, body.labels);
            if (body.fonts !== undefined)
              await store.update(id, {
                fonts_json: JSON.stringify(canonicalFontNames(body.fonts)),
                fonts_locked: 1,
              });
            return json({ bookmark: await store.item(id) });
          }
          if (method === "POST" && action === "snapshot") {
            const body = snapshotSchema.parse(await readJson(request));
            const result = await saveSnapshot(env, store, id, body);
            return json({ ...result, bookmark: await store.item(id) });
          }
          if (method === "POST" && action === "refresh") {
            const { result } = await refreshBookmark(store, policy, id);
            // The screenshot starts now; the cron run picks it up if this one is busy.
            if (result === "capturing")
              ctx?.waitUntil?.(process(env).catch(() => {}));
            return json({ result, bookmark: await store.item(id) });
          }
          if (method === "POST" && action) {
            const type = { capture: "capture", check: "health", tag: "tag" }[
              action
            ];
            if (type === "tag")
              await store.update(id, {
                tags_locked: 0,
                site_type_locked: 0,
                industry_locked: 0,
                tagged_at: null,
                tag_error: null,
              });
            await store.enqueue(id, type);
            return json({ bookmark: await store.item(id) });
          }
        }
        if (route.startsWith("/screenshots/") && method === "GET") {
          const key = route.slice("/screenshots/".length);
          if (!/^[a-f0-9-]{36}-[a-f0-9-]{36}\.jpg$/.test(key))
            return new Response("Not found", { status: 404 });
          const image = await env.SCREENSHOTS.get(key);
          if (!image) return new Response("Not found", { status: 404 });
          return new Response(image.body, {
            headers: {
              "content-type": "image/jpeg",
              "cache-control": "private, max-age=86400",
              "x-content-type-options": "nosniff",
              "cross-origin-resource-policy": "same-origin",
            },
          });
        }
        if (route.startsWith("/api/"))
          return json({ error: "Endpoint not found." }, 404);
        const asset = await env.ASSETS.fetch(request);
        const response = new Response(asset.body, asset);
        response.headers.set("x-content-type-options", "nosniff");
        response.headers.set("referrer-policy", "no-referrer");
        response.headers.set("x-frame-options", "DENY");
        response.headers.set(
          "content-security-policy",
          "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
        );
        response.headers.set("cache-control", "private, no-cache");
        return response;
      } catch (error) {
        if (isQuotaError(error)) {
          await markQuota(env);
          return json({ error: quotaCopy.readOnly, readOnly: true }, 503);
        }
        return json(
          {
            error:
              error instanceof z.ZodError
                ? "Check the bookmark fields and try again."
                : error.message || "The request could not be completed.",
          },
          400,
        );
      }
    },
    async scheduled(_event, env, ctx) {
      env = withImages(env);
      if (env.BACKGROUND_ENABLED === "0") return;
      const store = new CloudStore(env.DB);
      ctx.waitUntil(scheduledMaintenance(env, store, process));
    },
  };
}

export default createHandler();
