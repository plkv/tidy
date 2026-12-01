# Set up Tidy in your own Cloudflare account

Give this file to a coding agent (Claude Code, Codex) in a fresh clone of the repository, or follow it yourself. Everything runs on Cloudflare's free plan: Workers, D1, KV, Browser Run and Workers AI. The agent needs a Cloudflare account, Node 22.5 or later and Chrome.

## Prompt for the agent

```text
You are setting up Tidy, a bookmark library on Cloudflare Workers, in my own
Cloudflare account. The repository was written for another owner's account;
make it mine without changing how the app works. Read README.md, wrangler.jsonc,
scripts/cloudflare.mjs, scripts/prepare-cloud-assets.mjs, extension/manifest.json,
extension/config.js and src/config.ts first.

Rules:
- Never print, log or commit secrets. Put my Cloudflare API token in a file
  outside the repository (for example ~/.cloudflare/tidy.env, mode 600) with
  CLOUDFLARE_ACCOUNT_ID= and CLOUDFLARE_API_TOKEN= lines, open it for me to
  fill in, and read only those named fields in code.
- Ask me before every deploy and before any command that writes to the
  remote database.
- Keep the free plan: do not enable paid products.

Steps:
1. Install: npm install. Run npm test and keep it passing.
2. Credentials: scripts/cloudflare.mjs reads ~/.cloudflare/tidy.env (or the
   file named by TIDY_CLOUDFLARE_ENV). The token needs Workers Scripts, D1,
   Workers KV Storage, Browser Rendering and Workers AI edit rights and
   Account Settings read, all for my account. Every command except prepare
   refuses credentials for another account than account_id in wrangler.jsonc.
3. Resources: run `node scripts/cloudflare.mjs prepare`. It creates the D1
   database "rain" and the KV namespace "rain-images" and writes my account
   id and both resource ids into wrangler.jsonc. Check that all three
   changed.
4. Config: in wrangler.jsonc set ALLOWED_EMAIL to my email, keep AUTH_MODE
   "password", and give the LOGIN_LIMIT rate limit any unused namespace_id
   number.
5. Build: `npm run build:cloud`. The previous owner's images are not in Git;
   on a fresh clone the build ships none and writes an empty asset
   manifest.
6. Database: `node scripts/cloudflare.mjs wrangler d1 migrations apply rain
   --remote` (ask me first).
7. Secrets: generate SESSION_SECRET (32 random bytes, hex) and ask me for the
   library password through a file, never in chat. Set both with
   `node scripts/cloudflare.mjs wrangler secret put SITE_PASSWORD` and
   `... secret put SESSION_SECRET`, reading the values from that file.
8. Deploy: `node scripts/cloudflare.mjs wrangler deploy` (ask me first). Note
   the workers.dev address it prints; call it LIBRARY below.
9. Extension:
   - extension/config.js: export const library = "LIBRARY";
   - extension/manifest.json: host_permissions and the first
     externally_connectable match become "LIBRARY/*" (keep
     "http://localhost/*" for local work). Remove the "key" field so Chrome
     gives the extension its own id.
   - Load the extension unpacked in chrome://extensions, copy its id, and set
     extensionId in shared/extension.js to it (the server accepts only that
     id, and the library reads it from there too). Build and deploy again
     (ask me).
10. Local work: copy the variable names from the deployed config into .dev.vars
    (SITE_PASSWORD, SESSION_SECRET, JOBS_PER_RUN=0, PREVIEW_RECOVERY=0) and run
    `node_modules/.bin/wrangler dev --local --port 8787`. Apply migrations with
    `--local` first.
11. Check: sign in at LIBRARY, add a site, wait for the next 15-minute cron
    run and confirm it gets a screenshot, a category and industries. Save a
    site from the extension and confirm it appears in the library.
12. First import (when I bring an existing collection, for example a Raindrop
    export): do the bulk work on this computer and on my AI subscription, so
    the free cloud limits stay for sites I add later. The cloud takes about a
    dozen screenshots and 25 classifications a day; an import of a thousand
    sites would occupy it for weeks.
    - Before importing, make the import hold its classification jobs the way
      it already holds captures: in cloud/index.js, right after the import
      enqueues "tag", call store.holdForBatch(id, "tag"). Ask me before
      deploying that change.
    - Screenshots: `node scripts/capture-backlog.mjs list data/capture-<date>`,
      then `capture` (it runs my local Chrome and can be stopped and resumed),
      then `sql`. Deploy (it ships the new images), then apply apply.sql with
      `node scripts/cloudflare.mjs wrangler d1 execute rain --remote --file`.
      Back up the database first with `wrangler d1 export rain --remote`, and
      ask me before each remote step.
    - Categories and industries: you are the model. Export the imported sites
      read-only (id, url, title, description, the first 1500 characters of
      content). Read them in batches of about 100 and decide one category from
      siteTypes and up to three industries from topicVocabulary, both in
      shared/classification.js; run shared/classification-rules.js
      first and keep its decisions. Write the answers to a file, then to an
      apply.sql where each site gets: UPDATE bookmarks SET site_type=...,
      tagged_at=<now> WHERE id=... AND tags_locked=0; INSERT OR IGNORE INTO
      bookmark_tags(bookmark_id,tag,source) VALUES(...,'auto') per industry;
      UPDATE jobs SET status='done' WHERE bookmark_id=... AND type='tag'.
      Show me 20 random decisions before applying.
    - Later stragglers: `capture-backlog.mjs stuck` retakes failed screenshots
      here, `readdress` retakes sites captured at another address than the
      saved one.

Report what you changed, what you checked and what you could not check.
```

## What runs where

- Screenshots: Cloudflare Browser Run, about 9 minutes of browser time a day on the free plan. Sites that refuse cloud browsers are taken in your own Chrome with the extension (Open in Tidy, then Update). Large batches are taken on your computer with scripts/capture-backlog.mjs.
- Categories and industries: rules first, then Workers AI (`@cf/meta/llama-3.1-8b-instruct-fp8-fast`), capped at 9000 of the 10000 free daily neurons. Locally the model is off. A large import is better labelled by your own coding agent on your subscription (step 12).
- Data: D1 holds sites and jobs, KV holds new images and the cached library. Nothing leaves your account.
