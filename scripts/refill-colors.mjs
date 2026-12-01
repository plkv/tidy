// Reads every site's colours again on this computer, without new screenshots,
// after a change to how colours are read (shared/capture-page.js).
//
//   node scripts/refill-colors.mjs list <folder>  read the sites from production (read only)
//   node scripts/refill-colors.mjs read <folder>  open each site here and read its colours; can be stopped and resumed
//   node scripts/refill-colors.mjs pixels <folder> read accents from the saved screenshots (data/screenshots)
//   node scripts/refill-colors.mjs sql  <folder>  write apply.sql
//
// A site keeps its colours when the page fails, shows a challenge screen or
// gives none. apply.sql changes a row only while its colours are still the
// ones listed, so a site saved again in between keeps its newer colours.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { cf, account } from "./cloudflare.mjs";
import { createCaptureService } from "../server/capture.js";
import { createNetworkPolicy } from "../server/network.js";
import {
  pixelAccents,
  pixelAccentSettings,
  mergeAccents,
} from "../shared/pixel-accents.js";

const [step, folder] = process.argv.slice(2);
if (!["list", "read", "pixels", "sql"].includes(step) || !folder)
  throw new Error("Usage: refill-colors.mjs list|read|pixels|sql <folder>");
await mkdir(folder, { recursive: true, mode: 0o700 });
const file = (name) => path.join(folder, name);
const readJson = async (name, fallback) =>
  existsSync(file(name))
    ? JSON.parse(await readFile(file(name), "utf8"))
    : fallback;
const concurrency = Number(process.env.CAPTURE_CONCURRENCY || 4);

async function query(sql) {
  const config = await readFile("wrangler.jsonc", "utf8");
  const database = config.match(/"database_id":\s*"([^"]+)"/)[1];
  const [result] = await cf(
    `accounts/${account}/d1/database/${database}/query`,
    "POST",
    { sql },
  );
  return result.results;
}

if (step === "list") {
  const result = {
    results: await query(
      `SELECT id, capture_url, colors_json FROM bookmarks
            WHERE archived_at IS NULL AND health != 'dead'
              AND COALESCE(tag_error, '') NOT LIKE 'Parked domain%'
            ORDER BY created_at DESC`,
    ),
  };
  await writeFile(file("targets.json"), JSON.stringify(result.results));
  console.log(`${result.results.length} sites to read.`);
}

if (step === "read") {
  const targets = await readJson("targets.json", []);
  const results = await readJson("results.json", {});
  const waiting = targets.filter((t) => !results[t.id]);
  console.log(`${waiting.length} of ${targets.length} left.`);
  const service = await createCaptureService(
    "data/screenshots",
    createNetworkPolicy(),
  );
  let done = 0;
  let saving = Promise.resolve();
  const save = () =>
    (saving = saving.then(() =>
      writeFile(file("results.json"), JSON.stringify(results)),
    ));
  async function work() {
    for (let target; (target = waiting.shift()); ) {
      try {
        const page = await service.capture(target.capture_url, target.id, {
          colorsOnly: true,
        });
        results[target.id] = { ok: true, colors: page.colors, title: page.title, finalUrl: page.finalUrl };
      } catch (error) {
        results[target.id] = { ok: false, error: error.message.slice(0, 200) };
      }
      await save();
      if (++done % 25 === 0) console.log(`${done} read this run.`);
    }
  }
  try {
    await Promise.all(Array.from({ length: concurrency }, work));
  } finally {
    await service.close();
    await saving;
  }
  const all = Object.values(results);
  console.log(`${all.filter((r) => r.ok).length} read, ${all.filter((r) => !r.ok).length} failed.`);
}

// Pictures, video and canvas carry colours the styles do not name; they are
// read from a small copy of each site's saved screenshot.
if (step === "pixels") {
  const { default: sharp } = await import("sharp");
  const rows = await query(
    "SELECT id, screenshot FROM bookmarks WHERE screenshot IS NOT NULL",
  );
  const pixels = {};
  let missing = 0;
  for (const row of rows) {
    const source = path.join("data/screenshots", row.screenshot);
    if (!existsSync(source)) {
      missing++;
      continue;
    }
    const { width, height } = pixelAccentSettings;
    // The first screen only, as the styles are read.
    const meta = await sharp(source).metadata();
    const top = Math.min(meta.height, Math.round((meta.width * 900) / 1440));
    const raw = await sharp(source)
      .extract({ left: 0, top: 0, width: meta.width, height: top })
      .resize(width, height, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer();
    pixels[row.id] = pixelAccents(raw, 3);
  }
  await writeFile(file("pixels.json"), JSON.stringify(pixels));
  const found = Object.values(pixels).filter((p) => p.length).length;
  console.log(
    `${Object.keys(pixels).length} screenshots read, ${found} with a pixel accent, ${missing} not on this computer.`,
  );
}

if (step === "sql") {
  const targets = await readJson("targets.json", []);
  const results = await readJson("results.json", {});
  const pixels = await readJson("pixels.json", {});
  const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
  const lines = [];
  for (const target of targets) {
    const result = results[target.id];
    // Colours from styles when the page opened, the stored ones when it did
    // not; pixel accents are added to either.
    const base =
      result?.ok && result.colors?.length
        ? result.colors
        : JSON.parse(target.colors_json || "[]");
    const colors = mergeAccents(base, pixels[target.id] ?? []);
    if (!colors.length) continue;
    const next = JSON.stringify(colors);
    if (next === target.colors_json) continue;
    lines.push(
      `UPDATE bookmarks SET colors_json = ${quote(next)} WHERE id = ${quote(target.id)} AND colors_json = ${quote(target.colors_json)};`,
    );
  }
  await writeFile(file("apply.sql"), lines.join("\n") + "\n", { mode: 0o600 });
  console.log(`${lines.length} sites get new colours.`);
}
