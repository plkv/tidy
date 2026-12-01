import test from "node:test";
import assert from "node:assert/strict";
import { captureQuickSnapshot } from "../cloud/quick-capture.js";
test("cloud capture uses a native snapshot and keeps rendered metadata without running a CDP client", async () => {
  const meta = {
    title: "Portfolio",
    description: "Designer",
    content: "Projects",
    fonts: ["PPNeueMontrealWeb"],
    colors: [],
    ogImage: "/og.png",
  };
  let options;
  const result = await captureQuickSnapshot(
    {
      BROWSER: {
        quickAction: async (action, args) => {
          assert.equal(action, "snapshot");
          options = args;
          return Response.json({
            success: true,
            result: {
              content: `<html data-rain-capture="${Buffer.from(JSON.stringify(meta)).toString("base64")}"></html>`,
              screenshot: Buffer.from([255, 216, 255]).toString("base64"),
            },
          });
        },
      },
    },
    "https://example.com/",
    { validate: async () => {} },
  );
  assert.equal(options.viewport.width, 1440);
  assert.equal(options.screenshotOptions.type, "jpeg");
  assert.ok(options.addScriptTag[0].content.includes("reject"));
  assert.deepEqual(result.fonts, ["PP Neue Montreal"]);
  assert.equal(result.ogImage, "https://example.com/og.png");
  assert.equal(result.image.length, 3);
  await assert.rejects(
    captureQuickSnapshot(
      {
        BROWSER: {
          quickAction: async () =>
            Response.json({
              success: true,
              result: { content: "<html/>", screenshot: "abc" },
            }),
        },
      },
      "https://example.com/",
      { validate: async () => {} },
    ),
    /did not allow metadata/,
  );
});

test("a site that never goes quiet is taken again once its page is built", async () => {
  const meta = { title: "Slow", description: "", content: "x", fonts: [], colors: [] };
  const waits = [];
  const timeout = () =>
    Response.json(
      {
        success: false,
        errors: [
          { code: 6002, message: "A timeout was reached.", detail: "Navigation timeout of 18000 ms exceeded" },
        ],
      },
      { status: 422 },
    );
  const ok = () =>
    Response.json({
      success: true,
      result: {
        content: `<html data-rain-capture="${Buffer.from(JSON.stringify(meta)).toString("base64")}"></html>`,
        screenshot: Buffer.from([255, 216, 255]).toString("base64"),
      },
    });
  const env = (answers) => ({
    BROWSER: {
      quickAction: async (_, args) => {
        waits.push(args.gotoOptions.waitUntil);
        return answers.shift()();
      },
    },
  });
  const policy = { validate: async () => {} };
  const result = await captureQuickSnapshot(env([timeout, ok]), "https://slow.example/", policy);
  assert.deepEqual(waits, ["networkidle2", "domcontentloaded"]);
  assert.equal(result.image.length, 3);
  // A second timeout is final: the job does not try again within the hour.
  const error = await captureQuickSnapshot(env([timeout, timeout]), "https://slow.example/", policy).catch((e) => e);
  assert.match(error.message, /timed out/);
  assert.equal(error.final, true);
  // Any other refusal from the browser is not retried here.
  waits.length = 0;
  await assert.rejects(
    captureQuickSnapshot(env([() => new Response("{}", { status: 500 })]), "https://slow.example/", policy),
    /HTTP 500/,
  );
  assert.deepEqual(waits, ["networkidle2"]);
});
