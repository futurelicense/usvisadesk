# Syntra

**Discover. Create. Share.** A workbench for following the updates that matter in the industries you care about, and turning them into posts, branded graphics and infographics. Seven industry packs ship ready to use, each with sources that load automatically:

- Regulated, with a required source check and a disclaimer: U.S. immigration, employment and labor, U.S. tax
- General, with an optional check and no disclaimer: technology, entertainment, fashion
- U.S. politics, with a required check, a neutral-wording AI rule, and a disclaimer

Platform admins can add industries and sources from the dashboard without a code change.

- **Today** (`/updates`): a timeline of the workspace's followed sources. Each industry it follows is a lane (up to six). Filter by Official or Reported, topic, source and date; press ⌘K / Ctrl+K to jump anywhere. Open a card in place, save it, or drag it onto the Make tray.
- **Post composer**: a slide-over that turns an update into a caption, rewritten Plain, Friendly or Sharp by AI, with hashtags and a source check, then shared to WhatsApp, LinkedIn, X, Facebook or copied.
- **Studio**: branded PNGs in square, portrait and story sizes, from an update or from scratch, with images, background removal and optional AI drafting.
- **Infographic Maker** (`/infographic`): Stat, Compare, Timeline and List templates, six colors, three text sizes, hero / bars / split charts, undo, preview, share and a 1080 px PNG.
- **Library**: drafts, published posts, infographics and saved updates in one place.
- **Settings**: lanes, sources, brand, passkeys, and plan and billing.
- **Admin**: the shared source catalog, industry topics and filters, and source health.
- The public landing page at `/` shows a live sample of the desk.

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

Create the first administrator from the trusted server terminal:

```bash
read -rs ADMIN_PASSWORD
export ADMIN_PASSWORD
npm run admin:create -- you@example.com
unset ADMIN_PASSWORD
```

Then sign in at http://localhost:3000/login and set up a workspace. Public signup never grants admin access; `PLATFORM_ADMIN_EMAILS` only reserves addresses from public registration. To make an existing account an admin, add `--promote` (`ADMIN_PASSWORD=... npm run admin:create -- you@example.com --promote`). Promoting replaces the account's password and signs out its sessions, so an account someone else registered under that address can't keep access. Admins who signed up before admin rights moved to `users.is_platform_admin` need this once.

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
- A host's cron can call `GET /api/cron/refresh` with `Authorization: Bearer $CRON_SECRET`. It also sends due post reminders; `/api/cron/reminders` sends only those, for a once-a-minute cron.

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

### Reels and voiceovers

The Studio can turn any post into a reel: a 1080×1920 MP4 made in the browser, with no video server.

- Scenes come from the post (headline, key figure, details, closing), and the renderer that draws the preview also makes the file.
- Background music is generated in the browser from chords and rhythm, so there are no music rights to clear.
- **Voiceovers** use Azure Speech and need `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` (for example `eastus`). The narration starts from the post's own words and the editor can change it. The reel is timed to the voice, with captions that follow it word by word. Voices include Nigerian English (Ezinne, Abeo), American and British.
- Speech is cached in `voice_clips`, so the same sentence in the same voice is only paid for once. Usage is capped by `VOICE_CHARS_PER_WORKSPACE_PER_DAY` (default 20,000 characters, about 40 reels) and a server-wide `VOICE_CHARS_PER_HOUR` (default 200,000).
- MP4s use H.264 and AAC sound. Browsers that can't make AAC (open-source Chromium on Linux) fall back to Opus sound and say so.

### Scheduling and reminders

Any post or infographic can be planned for a time from its Share step ("Schedule for later"). Nothing posts by itself: at that time the person who planned it gets a reminder, and "Post now" opens the editor on its Share step, where the phone's share sheet posts it in one tap. Sharing finishes that plan; later plans for the same post (another channel, another day) stay open.

- **Planner**: Library → Planned lists what's due, what's coming, and what was posted this week, with Post now, +1 hour, Move and Add to calendar.
- **In the app**: a "Time to post" card appears on any page when a plan falls due. This works with no setup.
- **Phone reminders** use Web Push. Run `npm run vapid:keys` once and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https://` address). People turn them on per device from Me or the plan sheet. Pushes carry no content: the service worker (`public/sw.js`) fetches the reminder with the person's own session, so post titles never pass through the push service. On iPhone, reminders need Syntra added to the Home Screen (iOS 16.4+).
- **Calendar**: every plan can be downloaded as a calendar file with an alarm, for phones without push.
- Reminders go out from the same scheduler as source refreshes (`RUN_SCHEDULER=1`, `npm run worker`, or `/api/cron/refresh`). For on-time reminders with a host cron, call `GET /api/cron/reminders` with `Authorization: Bearer $CRON_SECRET` every minute. Each plan is claimed before its push goes out, so overlapping runs remind once.

### Plans and payments

New workspaces get a 14-day trial with every feature, then ₦3,500 a month through Paystack.

- Payments are off until `PAYSTACK_SECRET_KEY` is set; while off, everyone has full access and the trial banner is hidden.
- After the trial, pages that make things redirect to `/billing`, and the APIs that make or save things return 402. Settings and billing stay open, and nothing is deleted.
- Checkout opens Paystack's page; on return, `/billing/callback` verifies the payment. Set the Paystack webhook URL to `https://<your domain>/api/billing/webhook` so renewals, failed payments and cancellations are recorded. Each charge is applied once, however often it's reported.
- Set `PAYSTACK_PLAN_CODE` to a ₦3,500 monthly plan to have Paystack renew automatically. Without it, each payment buys one month.

### Sign-in

- Email and password, as before.
- **Google**: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and add `https://<your domain>/api/auth/google/callback` as a redirect URI. Only verified Google emails are accepted. If an unverified password account already used that email, Google takes it over and the old password and sessions are removed.
- **Passkeys**: added in Settings, used from "Continue with Passkey". They're tied to the site's hostname, so set `APP_URL` to the public address in production.

### Direct posting

From the Studio's Share step (and the infographic maker's **Post** button), a reel or photo goes straight to connected accounts. People connect accounts in **Settings → Connected accounts**.

- **YouTube Shorts**: any reel (vertical, up to 3 minutes) is a Short. Uploads use the resumable upload API. Each Google Cloud project gets about 100 uploads a day by default, so `YOUTUBE_UPLOADS_PER_DAY` (95) caps the whole platform; ask Google for more quota as you grow.
- **TikTok**: Direct Post. Until TikTok audits the app, posts can only be private ("Only me") and at most 5 accounts can post a day. The post form follows TikTok's rules: the person picks who can view it (no default), comment/duet/stitch follow the account's own settings, and promotional content must be disclosed.
- **Instagram**: Reels and photos, for Business or Creator accounts only. Instagram downloads the file from a one-time public link (`/api/social/file/<token>`), so `APP_URL` must be the public https address. Serving more than your own accounts needs Meta App Review.

**Bring your own app:** a workspace owner can add their own YouTube, TikTok or Instagram app keys under each platform in **Settings → Connected accounts**. The page shows the redirect URI to register and the steps for each developer site. Accounts connected afterwards use those keys, so they post under the owner's own quota and approvals; their YouTube uploads don't count toward `YOUTUBE_UPLOADS_PER_DAY`. Syntra's keys stay the fallback, and a platform with no Syntra keys can still be used this way. Secrets are encrypted with `SOCIAL_TOKEN_KEY` and never sent back to the browser. Changing or removing an owner's keys asks only the accounts connected through them to reconnect (a token only refreshes with the app that issued it). Instagram still needs the public https `APP_URL`.

How it works: the browser makes the MP4 (or JPEG), uploads it in 4 MB parts, and the server posts it step by step. The steps run from the scheduler (`npm run worker`, `RUN_SCHEDULER=1`, or `/api/cron/reminders` every minute), so posting carries on if the person closes the page. Tokens are stored encrypted with `SOCIAL_TOKEN_KEY`; files are deleted once posted, or after a day. The accuracy check applies as for downloads, and a post counts as shared when it goes live.

### Admin dashboard

Platform admins get `/admin`: an overview (accounts, active people, paying and trial workspaces, money in, shares, direct posting, AI and voiceover use, source health), lists of users and workspaces with search, a page per workspace, and direct-posting health. Admins can extend a trial, sign someone out everywhere, and suspend or restore an account (suspended people can't sign in by any method). Each action is logged with the admin's name and shown on the overview.

## Permissions

- The source catalog, niches, and refresh controls are for platform admins only (`users.is_platform_admin`). Each Server Action rechecks this.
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
| `PLATFORM_ADMIN_EMAILS` | Reserved emails blocked from public signup; does not grant permissions. |
| `CRON_SECRET` | Protects `/api/cron/refresh` and the legacy `/api/refresh`. |
| `RUN_SCHEDULER` | `1` to refresh sources inside the web server. |
| `ANTHROPIC_API_KEY` | Turns on AI drafting. |
| `AI_DRAFTING` | `off` hides AI drafting even when a key is set. |
| `AI_DRAFTS_PER_WORKSPACE_PER_DAY`, `AI_DRAFT_HOURLY_LIMIT` | AI usage limits (defaults 50 and 30). |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Turn on voiceovers for reels. |
| `AZURE_SPEECH_ENDPOINT` | Optional: a private or sovereign-cloud speech endpoint. |
| `VOICE_CHARS_PER_WORKSPACE_PER_DAY`, `VOICE_CHARS_PER_HOUR` | Voiceover limits, in characters (defaults 20,000 and 200,000). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Turn on phone reminders for scheduled posts. Make the keys once with `npm run vapid:keys`; changing them signs every device out of reminders. |
| `APP_URL` | The public address, e.g. `https://syntra.example`. Used for passkeys and the Google and Paystack return links. |
| `PAYSTACK_SECRET_KEY` | Turns on payments. |
| `PAYSTACK_PLAN_CODE` | Optional Paystack plan for automatic monthly renewals. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Turn on "Continue with Google". |
| `SOCIAL_TOKEN_KEY` | Base64 of 32 random bytes. Encrypts connected accounts' tokens; required for direct posting. Changing it disconnects every account. |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` | YouTube posting (falls back to the Google sign-in client). |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | TikTok posting. |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_GRAPH_VERSION` | Instagram posting. |
| `SOCIAL_POSTS_PER_WORKSPACE_PER_DAY`, `YOUTUBE_UPLOADS_PER_DAY` | Direct posting limits (defaults 30 per workspace and 95 YouTube uploads across the platform). |

## Notes

- Not legal advice. Items link to the originals.
- `data/updates.json` is the old file cache, kept for the one-time import by `npm run db:seed`.

### Syntra redesign

Run `npm run db:migrate` before starting this version. Migration 006 adds lanes, passkeys, Google sign-in, subscriptions (every existing workspace starts a 14-day trial from the migration date), published dates and infographics.

### Review hardening

Run `npm run db:migrate` before starting this version (adds AI job reservations).
AI quotas and duplicate-job reservations are shared through PostgreSQL. Industry settings are included in the AI cache key.
Workspace images have a 100 MB storage quota and a 60-upload hourly limit. Unreferenced images older than seven days are reclaimed on upload or draft deletion; the grace period protects open editors.
