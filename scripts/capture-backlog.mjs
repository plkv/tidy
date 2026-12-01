// Takes the screenshots of a large batch (an import) on this computer instead of
// in the cloud, where the free browser allowance covers about a dozen sites a
// day, and prepares them for production.
//
//   node scripts/capture-backlog.mjs list    <folder>  read the waiting sites from production (read only)
//   node scripts/capture-backlog.mjs stuck   <folder>  read the sites whose screenshot failed and that still answer (read only)
//   node scripts/capture-backlog.mjs readdress <folder> read the sites captured at another address than the saved one (read only)
//   node scripts/capture-backlog.mjs capture <folder>  capture them here; can be stopped and resumed
//   node scripts/capture-backlog.mjs sql     <folder>  write apply.sql and the list of new image files
//
// The images reach production as protected static assets on the next deploy
// (scripts/prepare-cloud-assets.mjs copies them), so no storage writes are
// spent. Apply apply.sql only after that deploy, so rows never point at
// missing files.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { cf, account } from "./cloudflare.mjs";
import { createCaptureService } from "../server/capture.js";
import { createNetworkPolicy } from "../server/network.js";
import { addMonths } from "../server/domain.js";

const [step, folder] = process.argv.slice(2);
if (!["list", "stuck", "readdress", "capture", "sql"].includes(step) || !folder)
  throw new Error(
    "Usage: capture-backlog.mjs list|stuck|readdress|capture|sql <folder>",
  );
await mkdir(folder, { recursive: true, mode: 0o700 });
const file = (name) => path.join(folder, name);
const readJson = async (name, fallback) =>
  existsSync(file(name))
    ? JSON.parse(await readFile(file(name), "utf8"))
    : fallback;
const screenshots = "data/screenshots";
const concurrency = Number(process.env.CAPTURE_CONCURRENCY || 3);

async function query(sql, params = []) {
  const config = await readFile("wrangler.jsonc", "utf8");
  const database = config.match(/"database_id":\s*"([^"]+)"/)[1];
  const [result] = await cf(
    `accounts/${account}/d1/database/${database}/query`,
    "POST",
    { sql, params },
  );
  return result.results;
}

if (step === "list") {
  const targets = await query(
    `SELECT b.id, b.capture_url FROM bookmarks b
     JOIN jobs j ON j.bookmark_id = b.id AND j.type = 'capture' AND j.status IN ('queued', 'local')
     WHERE b.screenshot IS NULL AND b.archived_at IS NULL
     ORDER BY b.created_at DESC`,
  );
  await writeFile(file("targets.json"), JSON.stringify(targets, null, 2));
  console.log(`${targets.length} sites wait for a screenshot.`);
}

// Sites left on their OG image because the cloud screenshot failed: taken
// again here, where a slow page or one that refuses cloud browsers often
// opens. Gone addresses and parked domains are left out.
if (step === "stuck") {
  const targets = await query(
    `SELECT b.id, b.capture_url FROM bookmarks b
     WHERE b.screenshot IS NULL AND b.archived_at IS NULL
       AND b.capture_error IS NOT NULL AND b.health != 'dead'
       AND COALESCE(b.tag_error, '') NOT LIKE 'Parked domain%'
       AND b.capture_error NOT LIKE '%no longer exists%'
       AND b.capture_error NOT LIKE '%could not be resolved%'
       AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.bookmark_id = b.id
         AND j.type = 'capture' AND j.status IN ('queued', 'running'))
     ORDER BY b.created_at DESC`,
  );
  await writeFile(file("targets.json"), JSON.stringify(targets, null, 2));
  console.log(`${targets.length} sites are stuck without a screenshot.`);
}

// Imports used to capture the home page instead of the saved page, so a saved
// Craft or GitHub Pages page showed a missing home page. These are taken at
// the saved address; a site keeps its old screenshot unless the new one works.
if (step === "readdress") {
  const sites = await query(
    `SELECT b.id, b.url, b.capture_url, b.screenshot IS NOT NULL AS shot
     FROM bookmarks b
     WHERE b.archived_at IS NULL AND b.capture_url != b.url
       AND b.health != 'dead'
       AND COALESCE(b.tag_error, '') NOT LIKE 'Parked domain%'
     ORDER BY b.created_at DESC`,
  );
  const targets = sites.map((b) => ({
    id: b.id,
    capture_url: b.url,
    previous: b.capture_url,
    replace: !!b.shot,
  }));
  await writeFile(file("targets.json"), JSON.stringify(targets, null, 2));
  console.log(
    `${targets.length} sites to take at their saved address, ${targets.filter((t) => t.replace).length} of them replace a screenshot.`,
  );
}

if (step === "capture") {
  const targets = await readJson("targets.json", []);
  const results = await readJson("results.json", {});
  const waiting = targets.filter((t) => !results[t.id]);
  console.log(`${waiting.length} of ${targets.length} left.`);
  const service = await createCaptureService(
    screenshots,
    createNetworkPolicy(),
  );
  let done = 0;
  let saving = Promise.resolve();
  const save = () =>
    (saving = saving.then(() =>
      writeFile(file("results.json"), JSON.stringify(results)),
    ));
  async function work() {
    for (let target; (target = waiting.shift());) {
      try {
        let url = target.capture_url;
        let capture;
        try {
          capture = await service.capture(url, target.id);
        } catch (error) {
          // A page that is gone is replaced by the site's home page.
          const home = new URL("/", url).href;
          if (!/HTTP (?:404|410)/.test(error.message) || home === url)
            throw error;
          url = home;
          capture = await service.capture(url, target.id);
        }
        results[target.id] = {
          ok: true,
          at: Date.now(),
          target: target.previous ?? target.capture_url,
          replace: !!target.replace,
          url,
          ...capture,
        };
      } catch (error) {
        results[target.id] = {
          ok: false,
          at: Date.now(),
          target: target.previous ?? target.capture_url,
          replace: !!target.replace,
          url: target.capture_url,
          error: error.message.slice(0, 300),
        };
      }
      await save();
      done++;
      if (done % 10 === 0) console.log(`${done} captured this run.`);
    }
  }
  try {
    await Promise.all(Array.from({ length: concurrency }, work));
  } finally {
    await service.close();
    await saving;
  }
  const all = Object.values(results);
  console.log(
    `${all.filter((r) => r.ok).length} screenshots, ${all.filter((r) => !r.ok).length} failures.`,
  );
}

if (step === "sql") {
  const results = await readJson("results.json", {});
  const text = (value) =>
    value === null || value === undefined
      ? "NULL"
      : `'${String(value).replace(/'/g, "''")}'`;
  // Long waits drift by up to 10% so a batch does not come due on one day again.
  const spread = (date, now) =>
    date + Math.floor(Math.random() * (date - now) * 0.1);
  const lines = [];
  const files = [];
  for (const [id, r] of Object.entries(results)) {
    const now = r.at;
    if (r.ok) {
      files.push(r.filename);
      const next = spread(addMonths(now, 6), now);
      // Mirrors a successful cloud capture (cloud/jobs.js). Only a row that is
      // still without a screenshot and at the same address is changed.
      lines.push(
        `UPDATE bookmarks SET title = CASE WHEN title_locked = 1 THEN title ELSE COALESCE(NULLIF(${text(r.title)}, ''), title) END, description = ${text(r.description)}, og_image_url = COALESCE(${text(r.ogImage)}, og_image_url), fonts_json = CASE WHEN fonts_locked = 1 THEN fonts_json ELSE ${text(JSON.stringify(r.fonts ?? []))} END, detected_fonts_json = ${text(JSON.stringify(r.fonts ?? []))}, colors_json = ${text(JSON.stringify(r.colors ?? []))}, content = ${text(r.content)}, screenshot = ${text(r.filename)}, screenshot_at = ${now}, next_screenshot_at = ${next}, capture_error = NULL, capture_url = ${text(r.url)} WHERE id = ${text(id)} AND ${r.replace ? "1" : "screenshot IS NULL"} AND capture_url = ${text(r.target ?? r.url)};`,
        `UPDATE jobs SET status = 'scheduled', run_at = ${next}, attempts = 0, lease_until = NULL, error = NULL WHERE bookmark_id = ${text(id)} AND type = 'capture' AND status IN ('queued', 'local', 'scheduled', 'failed') AND EXISTS (SELECT 1 FROM bookmarks WHERE id = ${text(id)} AND screenshot = ${text(r.filename)});`,
      );
    } else if (r.replace) {
      // A site with a screenshot keeps it when its saved page fails.
      continue;
    } else {
      // A site that could not be captured waits a month instead of circling
      // in the queue; its card says why, about the address it was taken at.
      const next = spread(addMonths(now, 1), now);
      lines.push(
        `UPDATE bookmarks SET capture_error = ${text(r.error)}, next_screenshot_at = ${next}${r.target && r.target !== r.url ? `, capture_url = ${text(r.url)}` : ""} WHERE id = ${text(id)} AND screenshot IS NULL${r.target && r.target !== r.url ? ` AND capture_url = ${text(r.target)}` : ""};`,
        `UPDATE jobs SET status = 'scheduled', run_at = ${next}, attempts = 0, lease_until = NULL, error = NULL WHERE bookmark_id = ${text(id)} AND type = 'capture' AND status IN ('queued', 'local') AND EXISTS (SELECT 1 FROM bookmarks WHERE id = ${text(id)} AND screenshot IS NULL);`,
      );
    }
  }
  await writeFile(file("apply.sql"), lines.join("\n") + "\n");
  // prepare-cloud-assets.mjs stages these files with the next deploy.
  const extra = "data/deploy/extra-screenshots.json";
  const staged = existsSync(extra)
    ? JSON.parse(await readFile(extra, "utf8"))
    : [];
  await writeFile(
    extra,
    JSON.stringify([...new Set([...staged, ...files])], null, 2),
  );
  console.log(
    `${lines.length} statements, ${files.length} new image files staged for the next deploy.`,
  );
}
