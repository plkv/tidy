// Points wrangler.jsonc at the D1 database and KV namespace of the account
// being prepared. Kept apart from cloudflare.mjs so it can be tested without
// credentials.
export function prepareWranglerConfig(
  config,
  { accountId, databaseId, imagesId },
) {
  config = /"account_id":/.test(config)
    ? config.replace(/"account_id":\s*"[^"]*"/, `"account_id": "${accountId}"`)
    : config.replace(/("name":\s*"[^"]+",)/, `$1\n  "account_id": "${accountId}",`);
  config = config
    .replace(/"database_name":\s*"[^"]+"/, '"database_name": "rain"')
    .replace(/"database_id":\s*"[^"]*"/, `"database_id": "${databaseId}"`);
  const images = `"kv_namespaces": [{"binding":"IMAGES","id":"${imagesId}"}],`;
  config = /"kv_namespaces":/.test(config)
    ? config.replace(/"kv_namespaces":\s*\[[\s\S]*?\],/, images)
    : config.replace(/"r2_buckets":\s*\[[\s\S]*?\],/, images);
  config = config
    .replace(/"name": "bookmark-library"/, '"name": "tidy"')
    .replace('"workers_dev": false', '"workers_dev": true')
    .replace(/"routes":\s*\[[\s\S]*?\],/, "");
  if (!config.includes('"IMAGE_STORAGE_LIMIT_BYTES"'))
    config = config.replace(
      '"AUTH_MODE": "password",',
      '"AUTH_MODE": "password",\n    "IMAGE_STORAGE_LIMIT_BYTES": "800000000",',
    );
  return config;
}
