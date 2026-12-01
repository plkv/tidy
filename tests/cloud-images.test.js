import test from "node:test";
import assert from "node:assert/strict";
import { withImages } from "../cloud/images.js";
test("protected imported screenshots use assets and new captures round trip through KV", async () => {
  const values = new Map();
  let reads = 0;
  const env = withImages({
    ASSETS: {
      fetch: async (req) =>
        req.url.endsWith("/existing.jpg")
          ? new Response(new Uint8Array([1, 2]), {
              headers: { "content-type": "image/jpeg" },
            })
          : new Response("<html>app</html>", {
              headers: { "content-type": "text/html" },
            }),
    },
    IMAGES: {
      put: async (key, bytes, options) =>
        values.set(key, { bytes, metadata: options.metadata }),
      getWithMetadata: async (key) => {
        reads++;
        const v = values.get(key);
        return {
          value: v ? new Response(v.bytes).body : null,
          metadata: v?.metadata,
        };
      },
    },
  });
  const asset = await env.SCREENSHOTS.get("existing.jpg");
  assert.equal(asset.httpMetadata.contentType, "image/jpeg");
  assert.deepEqual(
    [...new Uint8Array(await new Response(asset.body).arrayBuffer())],
    [1, 2],
  );
  assert.equal(reads, 0);
  assert.equal(await env.SCREENSHOTS.get("missing.jpg"), null);
  const bytes = new Uint8Array([10, 20, 30, 40]).subarray(1, 3);
  await env.SCREENSHOTS.put("new.jpg", bytes, {
    httpMetadata: { contentType: "image/jpeg" },
  });
  const result = await env.SCREENSHOTS.get("new.jpg");
  assert.deepEqual(
    [...new Uint8Array(await new Response(result.body).arrayBuffer())],
    [20, 30],
  );
  assert.equal(result.httpMetadata.contentType, "image/jpeg");
});
