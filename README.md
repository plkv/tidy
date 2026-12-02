# Browse websites by their screenshots

A personal bookmark library with rendered homepage covers, searchable tags, scheduled screenshot refresh and website checks.

Tidy runs on the Cloudflare free plan behind a shared password; cloud schedules keep running while your computer is off.

<img src="docs/screenshots/library-light.png" alt="The library filtered to portfolios of designers, shown as screenshot cards with category, industry, fonts and colours" width="100%">

<img src="docs/screenshots/library-dark.png" alt="The library in the dark theme, filtered to fintech landing pages" width="100%">

<p>
  <img src="docs/screenshots/extension.png" alt="The browser extension on a saved site, with its category, industries and tags" width="49%">
  <img src="docs/screenshots/shared-phone.png" alt="A shared link to a selection, open on a phone without the password" width="49%">
</p>

## Set up your own copy

You need a free Cloudflare account, Node.js 22.13 or later and Google Chrome.

1. Clone the repository and run `npm install`.
2. Open the folder in Claude Code or Codex and give it [docs/setup-prompt.md](docs/setup-prompt.md). The agent creates the database and storage in your Cloudflare account, sets your own password and deploys. It keeps keys in a file, not in chat, and asks you before every deploy.
3. Open the address it prints, sign in with your password and add a site. Its screenshot and category usually arrive within 15 minutes.
4. Turn on Developer mode in chrome://extensions and load the `extension` folder to save sites from any tab. The agent has already pointed it at your copy.
5. To share a view, filter the library and click Share. The link opens that view without your password.

You can also follow docs/setup-prompt.md step by step yourself.

## Run the local preview

Requires Node.js 22.13 or later and Google Chrome. The local capture service launches a separate headless browser with no access to your signed-in Chrome profile.

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:4317>. The server binds to loopback only. It saves links to `data/library.sqlite` and rendered JPEGs to `data/screenshots`. Keep the full data directory when moving or backing up the local library. JSON export includes links, tags, original source dates and every source stack membership; it does not include the image files.

Automatic model tagging is paused in the default local preview. Manual tags, screenshot capture, search, import and export work without Ollama. The optional local model adapter is for development only and is disabled unless `BOOKMARK_LOCAL_AI=1` is explicitly set. No model is installed by this project.

For a built local version:

```sh
npm run build
npm start
```

Neither local command is the production scheduler. Cloud deployment is required for operation while your computer is off.

## Save and find sites

- Add an HTTP or HTTPS URL. The saved link retains its path; the cover initially targets the origin's homepage. Change the screenshot address in Site details when the homepage uses another address.
- Covers are 1440 by 900 rendered browser screenshots. A rendered screenshot is the primary cover; an available Open Graph or imported Raindrop preview is used temporarily if the screenshot is missing or fails to load.
- Search matches the title, address, description and tags. All search terms must match.
- Site details let you choose a category and industry. Manual edits are protected from automatic changes. Classification uses 2 checks and withholds disputed categories.
- Import accepts bookmark JSON and Netscape-style HTML exports, including Raindrop exports. Import up to 1000 links per file. The client sends small batches to respect Cloudflare Free query limits. Existing normalized URLs are kept without duplicates. JSON imports preserve all source stack memberships and original dates. HTML folder parsing and existing image exports are outside this version.

## Keep maintenance in the cloud

`cloud/index.js` serves the same interface and API. D1 stores metadata, jobs, check history and scheduling dates. Imported screenshots and cached OG images are protected Worker assets. New images use a private KV namespace because R2 is not enabled on this account. Browser Run Quick Actions capture a rendered screenshot and page metadata together without a CDP client inside the Free Worker. Workers AI generates tags with `@cf/meta/llama-3.1-8b-instruct-fp8-fast` in two independent passes, budgeted at 9000 neurons per day from reported token usage. No local inference process is needed in production.

A Cron Trigger runs every 15 minutes, enqueues due work and processes a job. An open library also advances the queue. D1 job leases recover interrupted tasks; a runner lock prevents overlapping browser work. Jobs remain in D1 while deferred, so they do not expire from an external message queue.

Each successful screenshot schedules the next capture 6 calendar months later. Availability checks run every 3 calendar months. Failures are checked again after 1 day and after another 7 days before demotion. Manual retries inside those waiting periods do not increase the failure count. HTTP 401, 403 and 429 are blocked checks, not proof that the site is dead. A successful check restores the normal order.

The first version uses HTTP reachability for availability. Domain parking, soft 404 pages and replacement content returning HTTP 200 need future content-based checks. Challenge detection for screenshot replacement currently uses response status and common challenge titles; it does not guarantee detection of every bot-protection screen.

The previous screenshot is retained when a new attempt fails. Old images are retained rather than permanently deleted automatically. Lifetime screenshot uploads are conservatively capped below the free storage allowance.

## Stay inside the free allowances

- Browser work reserves 45 seconds before each capture and stops reserving at 540 seconds per UTC day. The actual elapsed time plus a margin is charged back to the local usage counter. New work waits until the next UTC day when the budget is unavailable.
- Automatic classification uses 2 independent passes and is capped at 50 calls per UTC day (up to 25 classifications), with bounded input text and 192 output tokens. This is a conservative application cap for the selected model, not an exact measurement of Cloudflare's neuron accounting. A provider quota error can still occur, including when other apps share the account.
- New image uploads are capped at 800 MB in the deployed private KV namespace, below its 1 GB Free allowance. Existing imported images are Worker assets and do not consume KV storage. Each screenshot is limited to 1.5 MB. Free KV write/read limits still apply; the app does not enable a paid plan.
- Library reads, conditional requests, search and export use an authenticated KV snapshot, with no D1 reads from library polling. The visible client polls every 120 seconds. Only Cron processes background jobs; an open tab does not accelerate the queue.

These limits reduce usage; actual account-wide allowances, CPU time and capture duration must be verified in a live Free-plan deployment. The project does not enable a paid plan. A large initial import can take days. A private database or bucket is never made public to bypass limits.

## Deploy updates to the selected account

`wrangler.jsonc` names the Cloudflare account, the worker `tidy`, its D1 database `rain` and the private image KV namespace `rain-images`; `node scripts/cloudflare.mjs prepare` points it at your account. Keep `assets.run_worker_first` enabled so the password gate protects screenshots, previews, data and the application. Without the password only the built app (its code, styles, fonts and icons), the login helper, the tab icons and shared links are public. A shared link (`/s/<code>`, made with Share in the library) shows one saved view read only, with public facts about its sites and their pictures; library data, other pictures and the API still need the password. SITE_PASSWORD and SESSION_SECRET are Worker secrets that each owner sets for their own copy.

Use `node scripts/cloudflare.mjs wrangler deploy` after the user's explicit deployment instruction. The helper reads named credential fields from `~/.cloudflare/tidy.env` (or the file in `TIDY_CLOUDFLARE_ENV`) and refuses credentials for another account than `account_id` in `wrangler.jsonc`. Never source or print this file. Wrangler runs `npm run build:cloud` to build the interface and stage protected imported images. Code deployments preserve live D1 and KV data. Do not reimport the initial snapshot over cloud edits.

Login uses a signed, expiring Secure/HttpOnly/SameSite session with an attempt limit. Its page uses same-origin referrer policy so native form submissions retain their Origin header. Missing secrets fail closed. Cloudflare Access remains available as an alternate mode.

Cloud maintenance runs only through the 15-minute Cron. The legacy maintenance POST does no work. Reading the library uses its private durable KV snapshot and does not query D1 or execute capture. Browser Run native snapshots collect rendered images and metadata without a CDP client in the Free Worker. Blocked or empty loading views retain the previous preview. New KV images retry after a propagation delay. Provider quotas can defer work, and site-specific rendering may still fail. No paid plan or R2 activation is required by this deployment.

## Verify the implementation

```sh
npm run check
```

Tests exercise calendar boundaries, spaced failures and recovery, duplicate URLs, public-address validation, a real headless browser capture, preservation of the previous screenshot, manual tags, durable cloud jobs, quota deferral, interrupted-job recovery, reversible archive, origin restrictions and authentication failure paths. Cloud unit tests use a D1-compatible SQLite test adapter and mocked R2/model bindings. Live password sign-in, data protection, image responses and a cloud-created capture were also checked on the deployed Free Worker. Workers AI quality and every remaining site are not verified by these checks.

When D1 reaches its daily quota, browsing continues from the last saved snapshot with writes disabled. Cron suspends SQL attempts until the next UTC reset, then refreshes the snapshot and restores writes after successful access. Queue indexes and eligible-type selection reduce scanned rows. This recovery path has regression coverage, including 1000 cached reads with a D1 adapter that throws on any query.

## Keep source and private data separate

Git includes application code, tests, database migrations and deployment configuration. Your data stays in your Cloudflare D1 and KV; local databases, exports, screenshots, QA output and credentials are ignored by Git. Images of an imported library are built into the Worker from `data/`, which is not in Git, so keep that folder when deploying from another computer.

## Licence

MIT, see [LICENSE](LICENSE). Bundled third-party pieces keep their own licences: Lucide icons (public/icons, extension/icons), the Geist font (extension/fonts) and Open Bot Avatar (public/licenses).
