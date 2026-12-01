import { readFile } from "node:fs/promises";
import { clientEntry, clientStyles } from "../shared/client-version.js";
import { previewLimits } from "../shared/preview-path.js";
import { previewImageUrl } from "../shared/preview-image.js";
import { canonicalFontNames } from "../shared/font-names.js";
import { searchReferences, referenceView } from "../shared/references.js";
import {
  importRowSchema,
  sourceMetadata,
  exportSource,
} from "../shared/import-bookmarks.js";
import { siteTypes } from "../shared/classification.js";
import express from "express";
import path from "node:path";
import { z } from "zod";
import { normalizeUrl } from "./domain.js";
import { modelStatus } from "./tagging.js";

export function createApp(
  store,
  policy,
  {
    port = 4317,
    model = modelStatus,
    wake = () => {},
    preview = async () => null,
  } = {},
) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
    if (
      !hosts.includes(req.headers.host) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return res.status(403).json({ error: "Open the library on localhost." });
    if (
      req.headers.origin &&
      !hosts.some((host) => req.headers.origin === `http://${host}`)
    )
      return res
        .status(403)
        .json({ error: "This origin cannot access the local library." });
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    next();
  });
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/bookmarks", (req, res) => {
    const etag = `"${store.revision()}"`;
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    res.json({ bookmarks: store.list(), ...store.stats() });
  });
  app.get("/api/references", (req, res) =>
    res.json({
      revision: store.revision(),
      ...searchReferences(store.list(), req.query),
    }),
  );
  app.get("/api/references/:id", (req, res) => {
    const b = store.item(req.params.id);
    if (!b) return res.status(404).json({ error: "Reference not found." });
    res.json(
      referenceView(
        { ...b, content: store.raw(b.id).content },
        { includeContent: true },
      ),
    );
  });
  app.get("/api/bookmarks/:id/preview", async (req, res) => {
    const b = store.raw(req.params.id);
    if (!b) return res.status(404).end();
    try {
      let timer;
      const pending = preview(b);
      const image = await Promise.race([
        pending,
        new Promise((resolve) => {
          timer = setTimeout(
            () => resolve(null),
            previewLimits.foregroundTimeout,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      if (!image) {
        const direct = previewImageUrl(b.og_image_url, b.url);
        if (direct) return res.redirect(302, direct);
        return res.status(404).end();
      }
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.type(image.type).send(image.bytes);
    } catch {
      res.status(404).end();
    }
  });
  app.get("/api/client-version", async (_req, res) => {
    try {
      const html = await readFile(
        new URL("../dist/index.html", import.meta.url),
        "utf8",
      );
      const entryScript = clientEntry(html);
      if (!entryScript) return res.status(503).end();
      res.json({ entryScript, stylesheets: clientStyles(html) });
    } catch {
      res.status(503).end();
    }
  });
  app.get("/api/status", async (_req, res) =>
    res.json({ local: true, model: await model(), ...store.stats() }),
  );
  app.get("/api/export", (_req, res) => {
    res.attachment(`bookmarks-${new Date().toISOString().slice(0, 10)}.json`);
    res.json({
      version: 1,
      exportedAt: Date.now(),
      bookmarks: store.list().map((b) => ({
        url: b.url,
        title: b.title,
        ...exportSource(b),
        captureUrl: b.capture_url,
        tags: b.tags.map((t) => t.tag),
      })),
    });
  });
  app.post("/api/bookmarks", async (req, res) => {
    const body = z.object({ url: z.string().min(1).max(2048) }).parse(req.body);
    const url = normalizeUrl(body.url);
    await policy.validate(url);
    const result = store.add(url);
    res.status(result.duplicate ? 200 : 201).json(result);
    wake();
  });
  app.post("/api/import", async (req, res) => {
    const body = z
      .object({
        bookmarks: z.array(importRowSchema).max(1000),
      })
      .parse(req.body);
    let added = 0;
    let duplicates = 0;
    const errors = [];
    for (const [index, row] of body.bookmarks.entries()) {
      try {
        const url = normalizeUrl(row.url);
        await policy.validate(url);
        const captureUrl = row.captureUrl
          ? normalizeUrl(row.captureUrl)
          : url;
        await policy.validate(captureUrl);
        const result = store.add(url);
        if (result.duplicate) {
          duplicates++;
          store.update(
            result.bookmark.id,
            sourceMetadata(row, result.bookmark),
          );
          continue;
        }
        added++;
        if (row.tags?.length)
          store.setTags(
            result.bookmark.id,
            row.tags,
            row.tagsLocked === false ? "auto" : "manual",
          );
        store.update(result.bookmark.id, {
          capture_url: captureUrl,
          ...sourceMetadata(row),
          ...(row.title?.trim()
            ? { title: row.title.trim(), title_locked: 1 }
            : {}),
        });
      } catch (error) {
        errors.push({ row: index + 1, error: error.message });
      }
    }
    res.json({ added, duplicates, errors });
    wake();
  });
  app.use("/api/bookmarks/:id", (req, res, next) => {
    if (!store.raw(req.params.id))
      return res.status(404).json({ error: "Bookmark not found." });
    next();
  });
  app.patch("/api/bookmarks/:id", async (req, res) => {
    const body = z
      .object({
        siteType: z.enum(siteTypes).nullable().optional(),
        tags: z.array(z.string().max(40)).max(12).optional(),
        fonts: z.array(z.string().max(100)).max(20).optional(),
        captureUrl: z.string().max(2048).optional(),
      })
      .parse(req.body);
    const id = req.params.id;
    if (body.captureUrl) {
      const url = normalizeUrl(body.captureUrl);
      await policy.validate(url);
      if (url !== store.raw(id).capture_url) {
        store.update(id, {
          capture_url: url,
          next_screenshot_at: Date.now(),
          next_check_at: Date.now(),
          failure_count: 0,
          health: "unknown",
        });
        store.enqueue(id, "capture");
        store.enqueue(id, "health");
      }
    }
    if (body.tags !== undefined || body.siteType !== undefined)
      store.setCuratedFacets(
        id,
        {
          ...(body.siteType !== undefined ? { category: body.siteType } : {}),
          ...(body.tags !== undefined ? { industries: body.tags } : {}),
        },
        "manual",
      );
    if (body.fonts !== undefined)
      store.update(id, {
        fonts_json: JSON.stringify(canonicalFontNames(body.fonts)),
        fonts_locked: 1,
      });
    res.json({ bookmark: store.item(id) });
    wake();
  });
  app.post("/api/bookmarks/:id/:action", (req, res) => {
    // Screenshots cost nothing locally, so a refresh checks and captures.
    if (req.params.action === "refresh") {
      store.enqueue(req.params.id, "health");
      store.enqueue(req.params.id, "capture");
      res.json({ result: "capturing", bookmark: store.item(req.params.id) });
      return wake();
    }
    const type = { capture: "capture", check: "health", tag: "tag" }[
      req.params.action
    ];
    if (!type) return res.status(404).json({ error: "Action not found." });
    if (type === "tag")
      store.update(req.params.id, {
        tags_locked: 0,
        site_type_locked: 0,
        industry_locked: 0,
        tagged_at: null,
        tag_error: null,
      });
    store.enqueue(req.params.id, type);
    res.json({ bookmark: store.item(req.params.id) });
    wake();
  });
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Endpoint not found." }),
  );
  app.use((error, _req, res, _next) => {
    const message =
      error instanceof z.ZodError
        ? "Check the bookmark fields and try again."
        : error.type === "entity.too.large"
          ? "This file is too large. Import up to 1000 bookmarks at a time."
          : error.message;
    res
      .status(error.status ?? 400)
      .json({ error: message || "The request could not be completed." });
  });
  return app;
}
