import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createPreviewCache } from "../server/preview-cache.js";
import { createNetworkPolicy } from "../server/network.js";

test("preview images are fetched once, survive cache recreation and reject HTML", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bookmark-preview-"));
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    res.setHeader(
      "Content-Type",
      req.url === "/bad" ? "text/html" : "image/png",
    );
    res.end(req.url === "/bad" ? "<html>" : Buffer.from([137, 80, 78, 71]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const policy = createNetworkPolicy({ allowLoopback: true });
  try {
    const cache = createPreviewCache(directory, policy);
    const bookmark = { og_image_url: `${base}/image` };
    const images = await Promise.all([
      cache.get(bookmark),
      cache.get(bookmark),
    ]);
    assert.equal(images[0].type, "image/png");
    assert.deepEqual(images[0].bytes, images[1].bytes);
    assert.equal(requests, 1);
    const persisted = await createPreviewCache(directory, policy).get(bookmark);
    assert.deepEqual(persisted.bytes, images[0].bytes);
    assert.equal(requests, 1);
    await assert.rejects(
      cache.get({ og_image_url: `${base}/bad` }),
      /unavailable/,
    );
    assert.equal(await cache.get({}), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test("a slow image cache redirects quickly to OG without blocking local API connections", async () => {
  const { createApp } = await import("../server/app.js");
  const bookmark = {
    id: "example",
    url: "https://example.com/",
    og_image_url: "https://example.com/og.jpg",
  };
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const app = createApp(
    { raw: () => bookmark },
    {},
    { port: server.address().port, preview: () => new Promise(() => {}) },
  );
  server.on("request", app);
  try {
    const started = Date.now();
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/bookmarks/example/preview`,
      { redirect: "manual" },
    );
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), bookmark.og_image_url);
    assert.ok(Date.now() - started < 3000);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("stale or missing OG is rediscovered from current metadata and persisted once", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bookmark-repair-"));
  let base,
    pages = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/page") {
      pages++;
      res.setHeader("content-type", "text/html");
      res.end('<meta content="/fresh.png?a=1&amp;b=2" property="og:image">');
    } else if (req.url.startsWith("/fresh.png")) {
      res.setHeader("content-type", "image/png");
      res.end(Buffer.from([137, 80, 78, 71]));
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const repairs = [];
  const cache = createPreviewCache(
    directory,
    createNetworkPolicy({ allowLoopback: true }),
    { onRepair: (bookmark, url) => repairs.push([bookmark.id, url]) },
  );
  try {
    const b = {
      id: "stale",
      url: base + "/page",
      og_image_url: base + "/missing.png",
    };
    const [a, c] = await Promise.all([cache.get(b), cache.get(b)]);
    assert.equal(a.type, "image/png");
    assert.deepEqual(a.bytes, c.bytes);
    assert.equal(pages, 1);
    assert.deepEqual(repairs, [["stale", base + "/fresh.png?a=1&b=2"]]);
    assert.equal(
      (await cache.get({ id: "absent", url: base + "/page" })).type,
      "image/png",
    );
    assert.equal(repairs.length, 2);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
