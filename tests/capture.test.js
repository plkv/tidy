import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createCaptureService } from "../server/capture.js";
import { createNetworkPolicy } from "../server/network.js";

test("real browser captures the viewport, ignores OG image and rejects failed replacement", async (t) => {
  const requests = [];
  const fixture = http.createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/failed") {
      res.writeHead(403);
      return res.end("Blocked");
    }
    if (req.url === "/cookie-fixture") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(
        '<!doctype html><title>Cookie fixture</title><style>body{background:rgb(230,240,250);font-family:Arial}dialog{position:fixed;inset:0}</style><main><h1>Clean homepage</h1></main><dialog open aria-label="Cookies">Cookie preferences<button onclick="this.parentElement.remove()">Reject all</button></dialog>',
      );
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(
      '<!doctype html><html><head><title>Homepage fixture</title><meta name="description" content="A design reference"><style>body{font-family:Arial}</style><meta property="og:image" content="/og-image.svg"></head><body><main><h1>Real homepage screenshot</h1><p>Design tools for everyone.</p><div style="height:1800px;background:lightblue">Below the fold</div></main></body></html>',
    );
  });
  await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
  const directory = await mkdtemp(path.join(os.tmpdir(), "bookmark-capture-"));
  const capture = await createCaptureService(
    directory,
    createNetworkPolicy({ allowLoopback: true }),
  );
  t.after(async () => {
    await capture.close();
    await new Promise((resolve) => fixture.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const result = await capture.capture(
    `http://127.0.0.1:${fixture.address().port}/`,
    "fixture",
  );
  assert.equal(result.title, "Homepage fixture");
  assert.match(result.content, /Real homepage/);
  const image = await readFile(path.join(directory, result.filename));
  assert.equal(image[0], 0xff);
  assert.equal(image[1], 0xd8);
  assert.ok(image.byteLength > 2000);
  assert.equal(requests.includes("/og-image.svg"), false);
  assert.ok(result.fonts.length > 0);
  assert.ok(result.colors.every((color) => /^#[0-9a-f]{6}$/i.test(color.hex)));
  const clean = await capture.capture(
    `http://127.0.0.1:${fixture.address().port}/cookie-fixture`,
    "cookies",
  );
  assert.ok(!clean.content.includes("Cookie preferences"));
  const tall = await capture.capture(
    `http://127.0.0.1:${fixture.address().port}/`,
    "two-screens",
    { screens: 2 },
  );
  const tallImage = await readFile(path.join(directory, tall.filename));
  function dimensions(buffer) {
    let offset = 2;
    while (offset < buffer.length) {
      if (buffer[offset] !== 255) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      const size = buffer.readUInt16BE(offset + 2);
      if ([192, 193, 194].includes(marker))
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      offset += size + 2;
    }
    throw new Error("JPEG dimensions not found.");
  }
  assert.deepEqual(dimensions(tallImage), { width: 1440, height: 1800 });

  await assert.rejects(
    capture.capture(
      `http://127.0.0.1:${fixture.address().port}/failed`,
      "fixture",
    ),
    /403/,
  );
});
