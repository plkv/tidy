import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

test("the initial library renders loading placeholders without pretending the collection is empty", async () => {
  const vite = await createServer({
    cacheDir: "qa/runtime/ssr-loading-test-cache",
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  try {
    const { default: App } = await vite.ssrLoadModule("/src/App.tsx");
    const html = renderToStaticMarkup(createElement(App));
    assert.match(html, /loading-grid/);
    assert.match(html, /aria-busy="true"/);
    assert.doesNotMatch(html, /0 sites|empty-number|empty-library/);
    assert.equal((html.match(/loading-card/g) || []).length, 6);
  } finally {
    await vite.close();
  }
});

test("covers use OG until capture is ready and keep real screenshots as the primary image", async () => {
  const vite = await createServer({
    cacheDir: "qa/runtime/ssr-cover-test-cache",
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  try {
    const { Cover } = await vite.ssrLoadModule(
      "/src/components/bookmarks/bookmark-cover.tsx",
    );
    const bookmark = {
      id: "example",
      title: "Example",
      screenshot: null,
      og_image_url: "https://example.com/og.jpg",
      capture_error: null,
    };
    const fallback = renderToStaticMarkup(createElement(Cover, { bookmark }));
    assert.match(fallback, /data-preview-source="og"/);
    assert.doesNotMatch(fallback, /data-preview-source="screenshot"/);
    assert.match(fallback, /referrerPolicy="no-referrer"/i);
    const withScreenshot = renderToStaticMarkup(
      createElement(Cover, {
        bookmark: { ...bookmark, screenshot: "actual.jpg" },
      }),
    );
    assert.match(withScreenshot, /src="\/screenshots\/actual.jpg\?retry=0"/);
    assert.match(withScreenshot, /data-preview-source="og"/);
    assert.match(withScreenshot, /cover-image-pending/);
    const absent = renderToStaticMarkup(
      createElement(Cover, { bookmark: { ...bookmark, og_image_url: null } }),
    );
    assert.doesNotMatch(absent, /<img/);
    assert.match(absent, /cover-placeholder/);
    assert.doesNotMatch(absent, /Capturing screenshot|progress-track/);
    const active = renderToStaticMarkup(
      createElement(Cover, {
        bookmark: {
          ...bookmark,
          og_image_url: null,
          jobs: [{ type: "capture", status: "running" }],
        },
      }),
    );
    assert.match(active, /Capturing screenshot/);
  } finally {
    await vite.close();
  }
});
