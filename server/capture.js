import { previewImageUrl } from "../shared/preview-image.js";
import {
  notFoundPage,
  challengePage,
  captureSettings,
  dismissCookieConsent,
  readVisualMetadata,
  readPixelAccents,
  screenshotPage,
} from "../shared/capture-page.js";
import { mergeAccents } from "../shared/pixel-accents.js";
import { chromium } from "playwright";
import { mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createCaptureProxy } from "./network.js";

export async function createCaptureService(directory, policy) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const proxy = await createCaptureProxy(policy);
  let browserPromise;
  async function browser() {
    if (!browserPromise) {
      browserPromise = chromium
        .launch({
          channel: "chrome",
          headless: true,
          proxy: { server: proxy.url, bypass: "<-loopback>" },
          args: [
            "--disable-quic",
            "--disable-background-networking",
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
          ],
        })
        .catch((error) => {
          browserPromise = undefined;
          throw error;
        });
    }
    return browserPromise;
  }
  return {
    async capture(url, id, options = {}) {
      await policy.validate(url);
      const instance = await browser();
      const context = await instance.newContext({
        viewport: {
          width: captureSettings.width,
          height: captureSettings.height,
        },
        deviceScaleFactor: 1,
        reducedMotion: "reduce",
        colorScheme: "light",
        locale: "en-US",
        serviceWorkers: "block",
        acceptDownloads: false,
      });
      const page = await context.newPage();
      page.on("dialog", (dialog) => dialog.dismiss());
      page.on("popup", (popup) => popup.close());
      const deadline = setTimeout(() => context.close().catch(() => {}), 45000);
      try {
        let response = null;
        try {
          response = await page.goto(url, {
            waitUntil: "domcontentloaded",
            timeout: 25000,
          });
        } catch (error) {
          // A page that keeps loading past the limit is taken as far as it
          // got, if it got anywhere.
          const shown = await page
            .evaluate(() => document.body?.innerText.trim().length ?? 0)
            .catch(() => 0);
          if (!/Timeout/i.test(error.message) || !shown) throw error;
        }
        const status = response?.status() ?? 0;
        const notFound = status === 404 || status === 410;
        if (status >= 400 && !notFound)
          throw new Error(
            `Screenshot unavailable: website returned HTTP ${status}.`,
          );
        await page
          .waitForLoadState("networkidle", { timeout: 4500 })
          .catch(() => {});
        await page.evaluate(async () => {
          await Promise.race([
            Promise.all([
              document.fonts.ready,
              ...Array.from(document.images)
                .filter((i) => i.getBoundingClientRect().top < 900)
                .map((i) => i.decode().catch(() => {})),
            ]),
            new Promise((resolve) => setTimeout(resolve, 3000)),
          ]);
        });
        await dismissCookieConsent(page);
        const visual = await readVisualMetadata(page);
        visual.colors = mergeAccents(
          visual.colors,
          await readPixelAccents(page).catch(() => []),
        );
        // Reject challenge screens rather than replacing a useful existing capture.
        const metadata = await page.evaluate(() => ({
          title: document.title.trim().slice(0, 250),
          ogImage:
            document
              .querySelector('meta[property="og:image"], meta[name="og:image"]')
              ?.getAttribute("content") ?? null,
          description:
            document
              .querySelector('meta[name="description"]')
              ?.getAttribute("content")
              ?.slice(0, 1000) ?? "",
          content: [
            document.querySelector("main")?.innerText ??
              document.body.innerText,
          ]
            .join(" ")
            .replace(/\s+/g, " ")
            .slice(0, 12000),
        }));
        if (notFound && notFoundPage(metadata.title, metadata.content))
          throw new Error(
            `Screenshot unavailable: website returned HTTP ${status}.`,
          );
        if (
          challengePage(metadata.title)
        ) {
          throw new Error(
            "The website blocked the screenshot. The previous screenshot was kept.",
          );
        }
        // A colour refill reads the page and leaves the screenshot alone.
        if (options.colorsOnly)
          return { ...visual, title: metadata.title, finalUrl: page.url(), status };
        const filename = `${id}-${randomUUID()}.jpg`;
        const temporary = path.join(directory, `${filename}.tmp`);
        await screenshotPage(page, { ...options, path: temporary });
        await rename(temporary, path.join(directory, filename));
        return {
          ...metadata,
          ogImage: previewImageUrl(metadata.ogImage, page.url()),
          ...visual,
          filename,
          finalUrl: page.url(),
          status,
        };
      } finally {
        clearTimeout(deadline);
        await context.close();
      }
    },
    async close() {
      if (browserPromise) await (await browserPromise).close();
      await proxy.close();
    },
  };
}
