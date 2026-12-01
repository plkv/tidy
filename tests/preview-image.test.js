import test from "node:test";
import assert from "node:assert/strict";
import { previewImageUrl } from "../shared/preview-image.js";
import { sourceMetadata, exportSource } from "../shared/import-bookmarks.js";

test("preview URLs preserve image signatures, resolve relative images and reject unsafe sources", () => {
  assert.equal(
    previewImageUrl(
      "/og.jpg?signature=abc&width=1200",
      "https://example.com/page",
    ),
    "https://example.com/og.jpg?signature=abc&width=1200",
  );
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://127.0.0.1/",
    "http://localhost./",
    "http://[::1]/",
    "https://user:pass@example.com/image",
    "https://example.com:123/image",
  ])
    assert.equal(previewImageUrl(value, "https://example.com"), null);
});
test("OG image source survives import and export independently of the real screenshot", () => {
  const patch = sourceMetadata({
    url: "https://example.com",
    ogImage: "/og.jpg",
  });
  assert.equal(patch.og_image_url, "https://example.com/og.jpg");
  assert.equal(
    exportSource({
      created_at: 123,
      og_image_url: patch.og_image_url,
      sources: [],
    }).ogImage,
    patch.og_image_url,
  );
});
