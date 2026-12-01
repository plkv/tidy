import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareWranglerConfig } from "../scripts/wrangler-config.mjs";

const ids = { accountId: "a1", databaseId: "d1", imagesId: "k1" };

test("prepare points the current config at a new account's resources", () => {
  const config = prepareWranglerConfig(readFileSync("wrangler.jsonc", "utf8"), ids);
  assert.match(config, /"account_id": "a1"/);
  assert.match(config, /"database_id": "d1"/);
  assert.match(config, /"kv_namespaces": \[\{"binding":"IMAGES","id":"k1"\}\]/);
  assert.equal(config.match(/"IMAGE_STORAGE_LIMIT_BYTES"/g).length, 1);
  assert.equal(config.match(/"account_id"/g).length, 1);
});

test("prepare adds the account and turns an R2 config into KV", () => {
  const config = prepareWranglerConfig(
    `{
  "name": "bookmark-library",
  "workers_dev": false,
  "d1_databases": [{"binding":"DB","database_name":"x","database_id":"old"}],
  "r2_buckets": [{"binding":"IMAGES","bucket_name":"old"}],
  "vars": {
    "AUTH_MODE": "password",
  },
}`,
    ids,
  );
  assert.match(config, /"name": "tidy",\n  "account_id": "a1",/);
  assert.match(config, /"workers_dev": true/);
  assert.match(config, /"kv_namespaces": \[\{"binding":"IMAGES","id":"k1"\}\]/);
  assert.doesNotMatch(config, /r2_buckets/);
  assert.match(config, /"IMAGE_STORAGE_LIMIT_BYTES": "800000000"/);
});
