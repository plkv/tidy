import { previewAssets } from "./preview-assets.js";
import { imageContentType } from "../shared/preview-path.js";
export function withImages(env) {
  if (env.SCREENSHOTS || !env.IMAGES) return env;
  return {
    ...env,
    SCREENSHOTS: {
      async put(key, value, options = {}) {
        const bytes =
          value instanceof ArrayBuffer
            ? value
            : value.buffer.slice(
                value.byteOffset,
                value.byteOffset + value.byteLength,
              );
        await env.IMAGES.put(key, bytes, {
          metadata: {
            contentType: options.httpMetadata?.contentType || "image/jpeg",
          },
        });
      },
      // Only pictures in storage can go; ones shipped with the site stay.
      async delete(key) {
        await env.IMAGES.delete(key);
      },
      async get(key) {
        const asset = key.startsWith("previews/")
          ? previewAssets[key.slice(9)]
            ? key + "." + previewAssets[key.slice(9)]
            : null
          : "screenshots/" + key;
        if (asset) {
          const response = await env.ASSETS.fetch(
            new Request("https://assets.internal/" + asset),
          );
          const type = imageContentType(response.headers.get("content-type"));
          if (response.ok && type)
            return { body: response.body, httpMetadata: { contentType: type } };
          await response.body?.cancel();
        }
        const { value, metadata } = await env.IMAGES.getWithMetadata(key, {
          type: "stream",
        });
        return value
          ? {
              body: value,
              httpMetadata: {
                contentType: metadata?.contentType || "image/jpeg",
              },
            }
          : null;
      },
    },
  };
}
