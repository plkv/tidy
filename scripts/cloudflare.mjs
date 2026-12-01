import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { prepareWranglerConfig } from "./wrangler-config.mjs";
// Credentials live outside the repository: CLOUDFLARE_ACCOUNT_ID= and
// CLOUDFLARE_API_TOKEN= lines in ~/.cloudflare/tidy.env (mode 600), or in the
// file named by TIDY_CLOUDFLARE_ENV. Only those fields are read.
const credentials =
  process.env.TIDY_CLOUDFLARE_ENV ||
  process.env.HOME + "/.cloudflare/tidy.env";
const saved = readFileSync(credentials, "utf8");
const field = (name) => {
  const line = saved.split("\n").find((line) => line.startsWith(name + "="));
  if (!line) throw new Error("Missing Cloudflare credential field: " + name);
  return line
    .slice(name.length + 1)
    .trim()
    .replace(/^['"]|['"]$/g, "");
};
export const account = field("CLOUDFLARE_ACCOUNT_ID");
// wrangler.jsonc names the account it belongs to; credentials for another
// account cannot deploy it. prepare is the step that adopts a new account.
const configured = readFileSync("wrangler.jsonc", "utf8").match(
  /"account_id":\s*"([^"]*)"/,
)?.[1];
if (process.argv[2] !== "prepare" && configured !== account)
  throw Error(
    "These credentials are for another account than wrangler.jsonc; run prepare first.",
  );
const token = field("CLOUDFLARE_API_TOKEN");
export async function cf(path, method = "GET", body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!data.success) throw new Error(JSON.stringify(data.errors));
  return data.result;
}
if (process.argv[2] === "wrangler") {
  const r = spawnSync("node_modules/.bin/wrangler", process.argv.slice(3), {
    stdio: "inherit",
    env: {
      ...process.env,
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: account,
      CLOUDFLARE_SEND_METRICS: "false",
    },
  });
  process.exit(r.status ?? 1);
}
if (process.argv[2] === "prepare") {
  const dbs = await cf(`accounts/${account}/d1/database`);
  let db = dbs.find((d) => d.name === "rain");
  if (!db)
    db = await cf(`accounts/${account}/d1/database`, "POST", { name: "rain" });
  const spaces = await cf(`accounts/${account}/storage/kv/namespaces`);
  let images = spaces.find((s) => s.title === "rain-images");
  if (!images)
    images = await cf(`accounts/${account}/storage/kv/namespaces`, "POST", {
      title: "rain-images",
    });
  let config = prepareWranglerConfig(readFileSync("wrangler.jsonc", "utf8"), {
    accountId: account,
    databaseId: db.uuid,
    imagesId: images.id,
  });
  writeFileSync("wrangler.jsonc", config);
  console.log(
    "Prepared wrangler.jsonc for this account with D1 and free KV image storage.",
  );
}
