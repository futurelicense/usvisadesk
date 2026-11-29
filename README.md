# USVisa Desk

A platform for following the updates that matter to an industry and turning them into branded social posts. Seven industry packs ship ready to use, each with sources that load automatically:

- Regulated, with a required source check and a disclaimer: U.S. immigration, employment and labor, U.S. tax
- General, with an optional check and no disclaimer: technology, entertainment, fashion
- U.S. politics, with a required check, a neutral-wording AI rule, and a disclaimer

Platform admins can add industries and sources from the dashboard without a code change.

- **Updates**: a workspace's feed from the sources it follows, with source, topic, and date filters, bookmarks, and links to the originals.
- **Studio**: branded PNGs in square, portrait, and story sizes, created from an update or from scratch, with optional AI drafting.
- **Admin**: the shared source catalog, niche topics, per-niche filters, and source health.
- The public immigration page at `/` and its "Make a post" links still work.

## Run locally

Needs Node 20+ and PostgreSQL.

```bash
npm install
cp .env.example .env.local        # then edit it
createdb usvisadesk
npm run db:setup                  # creates tables, seeds niches and sources, imports the old feed cache
npm run ingest -- --all           # first refresh of every source
npm run dev
```

Open http://localhost:3000/signup, create an account with an email listed in `PLATFORM_ADMIN_EMAILS`, and set up a workspace. `/admin` is then available.

## How it fits together

| Part | Where |
|------|-------|
| Schema | `db/migrations/*.sql`, applied by `npm run db:migrate` |
| Starting catalog | `src/server/seed-data.ts`, applied by `npm run db:seed`. Seeding only adds what's missing, so admin edits survive. |
| Connectors (RSS, Federal Register) | `src/server/connectors/` |
| Scheduler | `src/server/ingest/scheduler.ts` |
| Niche matching (filters, topics, duplicates) | `src/lib/catalog.ts` |
| Workspace data access | `src/server/workspace.ts` |
| Sign-in and sessions | `src/server/auth.ts` |

### Shared ingestion

Each source is fetched once per refresh and stored as one record per update, whichever niches use it. Niche rules are applied when a feed is read, so filter changes take effect immediately.

- A refresh claims its source with an atomic database update, so overlapping runs (two workers, or a manual refresh during a scheduled one) never fetch the same source twice.
- Updates are stored by id with upserts, so a retried run rewrites rows instead of duplicating them. Ids are the same hash the old file-based feed used, so existing links still resolve.
- A failed fetch records the error and tries again sooner, and earlier items stay available. Workspaces see a "coverage may be incomplete" notice for failing or stale sources.

### Industry packs

An industry (stored as a "niche") is more than a source list. Each one sets:

- its sources, with per-industry filters, and its topics
- the disclaimer on every post, or none. When set, editors can reword it but not remove it, and the server enforces this on save.
- who AI drafting writes for, plus extra drafting rules (for example, tax figures exactly as stated)
- template names and labels, such as "IRS guidance" instead of "Policy alert"
- the default colors for new workspaces and the label on original posts
- whether a source check is required before download and caption copy

Admins edit all of this on the industry page. Topic ids appear in brackets (`Label [id]: keywords`) and must stay as they are, because filters and templates refer to them.

### Filters and topics

Each source-to-niche assignment has its own filters: include words (in the title or the whole text), exclude words, topics, and locations. Each niche has a topic list. Keywords ignore case and hyphens, a trailing `*` matches any ending, and short all-caps words such as `ICE` match only in capitals.

The Department of Labor feed shows the sharing: immigration keeps only H-1B, H-2, PERM, and visa items, while employment and labor keeps everything except the weekly claims report.

## Running the scheduler

Pick one:

- `RUN_SCHEDULER=1` makes the web server refresh sources itself, which suits a single server.
- `npm run worker` runs a separate background refresher.
- A host's cron can call `GET /api/cron/refresh` with `Authorization: Bearer $CRON_SECRET`.

These can run together safely. `npm run ingest` runs one pass from the command line (`-- --all` refreshes everything).

## Studio

- **From an update**: the headline, summary, publisher, date, and link are preloaded, and the source line can't be edited or removed.
- **From scratch** (Create post): start with a headline, rough notes, or full copy, and optionally a reference link or pasted text.
- Drafts save to the workspace automatically after the first change, so opening an update doesn't create one. Reopen them from Drafts.
- The PNG download and caption copy unlock only after the editor confirms the content was checked. The confirmation is stored against a fingerprint of the words and source, so any content or source change locks them again. Colors and layout don't.
- Manual creation and export work with AI drafting off.

### Images

Posts can have a background photo, with a darkening slider so text stays readable, and up to four pictures that can be dragged, resized, layered behind or in front of the text, and faded.

- **Uploads** are resized to at most 2000 px and encoded as WebP in the browser, then stored in the `assets` table (migration 004). They're served only to members of the workspace that owns them. Saving a draft drops any image another workspace owns.
- **Remove solid background** clears a plain white or colored background instantly. It spreads from the edges, so matching colors inside the subject are kept.
- **AI cutout** runs in the browser with [Transformers.js](https://huggingface.co/docs/transformers.js), so images aren't sent anywhere. Models download from Hugging Face on first use and stay cached:
  - People: MODNet, about 7 MB (Apache 2.0).
  - Products: BiRefNet lite on WebGPU, about 115 MB (MIT). Without WebGPU, it falls back to ormbg on the CPU, about 44 MB (Apache 2.0).
- Replacing a picture needs a fresh accuracy check; moving or resizing one doesn't.

### AI drafting

AI drafting uses Claude and needs `ANTHROPIC_API_KEY` on the server. It only uses facts from the source or the editor's notes.

- The Studio shows the material each draft used, and labels whether it was retrieved from the linked publication, pasted, or the editor's notes.
- Code checks every figure, date, and form number in the draft against that material and flags the ones it can't find.
- Results are saved, so drafting the same text twice doesn't cost twice.
- Only signed-in workspace members can use it, within `AI_DRAFTS_PER_WORKSPACE_PER_DAY` and a server-wide `AI_DRAFT_HOURLY_LIMIT`.

## Permissions

- The source catalog, niches, and refresh controls are for platform admins only (`PLATFORM_ADMIN_EMAILS`, or `users.is_platform_admin`). Each Server Action rechecks this.
- Workspace reads and writes take the workspace from the signed-in member's session and filter by it, so another workspace's draft id returns "not found".
- Passwords are hashed with scrypt, and only a hash of each session token is stored. Sign-in is throttled per email.
- Admin-entered source URLs must resolve to public addresses. `ALLOW_PRIVATE_SOURCE_HOSTS=1` lifts this for local testing only.

## Tests

```bash
npm test                          # unit tests: matching, topics, AI checks, design rules
createdb usvisadesk_test
npm run test:db                   # acceptance checks against a real database (resets usvisadesk_test)
```

## Environment

See `.env.example`.

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` or `PGHOST`/`PGDATABASE` | The database. |
| `PLATFORM_ADMIN_EMAILS` | Emails with platform admin access. |
| `CRON_SECRET` | Protects `/api/cron/refresh` and the legacy `/api/refresh`. |
| `RUN_SCHEDULER` | `1` to refresh sources inside the web server. |
| `ANTHROPIC_API_KEY` | Turns on AI drafting. |
| `AI_DRAFTING` | `off` hides AI drafting even when a key is set. |
| `AI_DRAFTS_PER_WORKSPACE_PER_DAY`, `AI_DRAFT_HOURLY_LIMIT` | AI usage limits (defaults 50 and 30). |

## Notes

- Not legal advice. Items link to the originals.
- `data/updates.json` is the old file cache, kept for the one-time import by `npm run db:seed`.
