import { createPreviewCache } from "./preview-cache.js";
import { fileURLToPath } from "node:url";
import path from "node:path";
import express from "express";
import { Store } from "./store.js";
import { createNetworkPolicy } from "./network.js";
import { createCaptureService } from "./capture.js";
import { createWorker } from "./worker.js";
import { createApp } from "./app.js";
import { inferTags, modelStatus } from "./tagging.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 4317);
const data = path.resolve(
  process.env.BOOKMARK_DATA_DIR || path.join(root, "data"),
);
const store = new Store(data);
const policy = createNetworkPolicy();
const capture = await createCaptureService(
  path.join(data, "screenshots"),
  policy,
);
const previews = createPreviewCache(path.join(data, "previews"), policy, {
  onRepair(bookmark, url) {
    const current = store.raw(bookmark.id);
    if (
      current &&
      current.url === bookmark.url &&
      current.og_image_url === bookmark.og_image_url
    )
      store.update(bookmark.id, { og_image_url: url });
  },
});
const localAI = process.env.BOOKMARK_LOCAL_AI === "1";
const worker = createWorker(store, capture, policy, {
  tagger: localAI
    ? inferTags
    : async () => {
        throw new Error(
          "Automatic tagging will run on Cloudflare after cloud setup.",
        );
      },
});
const app = createApp(store, policy, {
  port,
  preview: previews.get,
  model: localAI
    ? modelStatus
    : async () => ({ available: false, model: "Cloudflare Workers AI" }),
  wake: () => worker.tick().catch(console.error),
});
app.use(
  "/screenshots",
  express.static(path.join(data, "screenshots"), {
    immutable: true,
    maxAge: "1y",
    dotfiles: "deny",
  }),
);
let vite;
if (process.argv.includes("--dev")) {
  const { createServer } = await import("vite");
  vite = await createServer({
    root,
    server: {
      middlewareMode: true,
      hmr: { port: port + 1, host: "127.0.0.1" },
    },
    appType: "spa",
  });
  app.use(vite.middlewares);
} else {
  app.use(express.static(path.join(root, "dist")));
  app.get("/{*path}", (_req, res) =>
    res.sendFile(path.join(root, "dist", "index.html")),
  );
}
const server = app.listen(port, "127.0.0.1", () => {
  console.log(`Bookmark library: http://127.0.0.1:${port}`);
  console.log(`Local data: ${data}`);
  worker.tick().catch(console.error);
});
server.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  // Keep read requests available while the current job drains.
  // Stop taking new jobs, then close the browser to interrupt a pending render.
  const stopping = worker.stop();
  await capture.close();
  await stopping;
  await new Promise((resolve) => server.close(resolve));
  await vite?.close();
  store.close();
  process.exit(0);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
