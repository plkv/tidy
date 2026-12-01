import http from "node:http";
import https from "node:https";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { previewLimits, imageContentType } from "../shared/preview-path.js";
import { metadataImages } from "../shared/preview-metadata.js";

export function createPreviewCache(
  directory,
  policy,
  { onRepair = () => {} } = {},
) {
  const pending = new Map(),
    failed = new Map();
  async function download(value, depth = 0, html = false, referer) {
    let dnsTimer;
    const { url, record } = await Promise.race([
      policy.validate(value),
      new Promise((_, reject) => {
        dnsTimer = setTimeout(
          () => reject(new Error("Preview DNS timed out")),
          previewLimits.dnsTimeout,
        );
      }),
    ]).finally(() => clearTimeout(dnsTimer));
    return new Promise((resolve, reject) => {
      const req = (url.protocol === "https:" ? https : http).get(
        url,
        {
          headers: {
            "user-agent": "BookmarkLibrary/0.1",
            accept: html ? "text/html" : "image/*",
            ...(referer ? { referer: new URL(referer).origin + "/" } : {}),
          },
          lookup: (_host, opts, cb) =>
            opts.all
              ? cb(null, [record])
              : cb(null, record.address, record.family),
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (
            [301, 302, 303, 307, 308].includes(status) &&
            res.headers.location
          ) {
            res.destroy();
            if (depth >= previewLimits.redirects)
              return reject(new Error("Too many image redirects"));
            download(
              new URL(res.headers.location, url).href,
              depth + 1,
              html,
              referer,
            ).then(resolve, reject);
            return;
          }
          const type = html
            ? /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(
                res.headers["content-type"] ?? "",
              )
              ? "text/html"
              : null
            : imageContentType(res.headers["content-type"]);
          if (status !== 200 || !type) {
            res.destroy();
            return reject(new Error("Preview image unavailable"));
          }
          const chunks = [];
          let size = 0;
          res.on("data", (chunk) => {
            size += chunk.length;
            if (
              size >
              (html ? previewLimits.maxHtmlBytes : previewLimits.maxBytes)
            ) {
              res.destroy();
              reject(new Error("Preview image too large"));
            } else chunks.push(chunk);
          });
          res.on("error", reject);
          res.on("end", () =>
            size
              ? resolve({ type, bytes: Buffer.concat(chunks), url: url.href })
              : reject(new Error("Empty image")),
          );
        },
      );
      const timer = setTimeout(
        () => req.destroy(new Error("Preview image timed out")),
        previewLimits.timeout,
      );
      timer.unref();
      req.on("close", () => clearTimeout(timer));
      req.on("error", reject);
    });
  }
  async function load(url, key, referer) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const image = path.join(directory, key + ".image"),
      meta = path.join(directory, key + ".json");
    try {
      const type = JSON.parse(await readFile(meta, "utf8")).type;
      if (imageContentType(type)) return { type, bytes: await readFile(image) };
    } catch {}
    if ((failed.get(key) ?? 0) > Date.now())
      throw new Error("Preview temporarily unavailable");
    const result = await download(url, 0, false, referer);
    const temporary = image + "." + randomUUID() + ".tmp";
    await writeFile(temporary, result.bytes, { mode: 0o600 });
    await rename(temporary, image);
    await writeFile(meta, JSON.stringify({ type: result.type }), {
      mode: 0o600,
    });
    failed.delete(key);
    return result;
  }
  const hash = (url) => createHash("sha256").update(url).digest("hex");
  let active = 0;
  const queue = [];
  async function repair(bookmark) {
    if (active >= previewLimits.repairConcurrency)
      await new Promise((resolve) => queue.push(resolve));
    active++;
    try {
      const pages = [
        ...new Set([bookmark.url, bookmark.capture_url].filter(Boolean)),
      ];
      for (const page of pages) {
        try {
          const html = await download(page, 0, true);
          for (const url of metadataImages(
            html.bytes.toString("utf8"),
            html.url,
          ).slice(0, previewLimits.metadataCandidates)) {
            if (url === bookmark.og_image_url) continue;
            try {
              const result = await load(url, hash(url), page);
              await onRepair(bookmark, url);
              return result;
            } catch {}
          }
        } catch {}
      }
      throw new Error("Preview image unavailable");
    } finally {
      active--;
      queue.shift()?.();
    }
  }
  return {
    async get(bookmark) {
      if (!bookmark.og_image_url && !bookmark.url) return null;
      const key = hash(
        `${bookmark.id ?? ""}:${bookmark.url ?? ""}:${bookmark.og_image_url ?? ""}`,
      );
      if ((failed.get(key) ?? 0) > Date.now())
        throw new Error("Preview temporarily unavailable");
      if (!pending.has(key)) {
        const task = (async () => {
          if (bookmark.og_image_url) {
            try {
              return await load(
                bookmark.og_image_url,
                hash(bookmark.og_image_url),
                bookmark.url,
              );
            } catch {}
          }
          if (bookmark.url) return repair(bookmark);
          throw new Error("Preview image unavailable");
        })()
          .catch((error) => {
            failed.set(key, Date.now() + 60000);
            throw error;
          })
          .finally(() => pending.delete(key));
        pending.set(key, task);
      }
      return pending.get(key);
    },
  };
}
