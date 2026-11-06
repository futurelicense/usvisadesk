# USVisa Desk

Living one-pager for **U.S. visa and green card** updates: official notices first, then filtered news. **Studio** (`/studio`) turns those updates into branded social graphics.

## Run locally

```bash
npm install
npm run ingest   # pull feeds into data/updates.json
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The first load (or **Refresh feeds**) also pulls if the cache is empty.

## Sources

Official:

- USCIS Alerts and All News (USCIS's own RSS feeds)
- ICE and CBP newsroom RSS, filtered to immigration topics
- Department of Labor releases, filtered to H-1B, PERM, and foreign labor
- Federal Register API: USCIS, ICE, and EOIR documents; DHS, CBP, and State filtered by immigration terms
- Federal Register public inspection: documents filed for publication, usually a day before they appear
- Visa Bulletin, via Google News limited to `.gov` publishers (travel.state.gov refuses automated requests, so these links go through a Google News redirect)

News:

- Two Google News queries (last 14 days) on visas, green cards, and immigration policy
- NPR and SCOTUSblog, when the headline is about immigration

Data is cached in `data/updates.json`, keeping 90 days and up to 300 items. Filter rules are in `src/lib/filter.ts`, with tests in `src/lib/filter.test.ts`.

## Studio

Each update becomes a draft graphic. Pick one, change the template, format, text, colors, or positions, then download a PNG and copy the caption.

- Formats: square (1080×1080), portrait (1080×1350), and story (1080×1920)
- Drafts use the source's own wording. Figures such as fee amounts are only filled in when they appear in the source; otherwise the editor asks for them.
- The source line can't be edited or moved, and the disclaimer can be reworded but not removed.
- Download stays locked until the "checked against the source" box is ticked, and any edit clears it.
- Brand and designs are saved in the browser for now (`src/lib/studio/storage.ts`).

### AI drafting

**Draft with AI** reads the source and writes a neutral headline, summary, and caption. It runs when someone clicks, and only uses facts from the source.

- Set `ANTHROPIC_API_KEY` on the server to turn it on. Everything else in the studio works without it.
- Government pages, Federal Register documents, NPR, and SCOTUSblog are read automatically. Google News links have no article text, so the studio asks for the text to be pasted.
- Code checks every figure, date, and form number in a draft against the source and flags any it can't find. A clean result doesn't prove the draft is right, so a person still approves each post.
- Each draft is saved in `data/ai-drafts.json`, so the same source isn't paid for twice.
- New drafts are capped per hour (`AI_DRAFT_HOURLY_LIMIT`, default 30), because the studio has no accounts yet.

## Refresh / cron

```bash
npm run ingest
# or, while the app is running (add the header if CRON_SECRET is set):
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/refresh
```

## API

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/refresh` | POST | Re-ingest all feeds. Needs the bearer token or a same-origin request when `CRON_SECRET` is set. Calls without the token are limited to one per minute. |
| `/api/refresh` | GET | Re-ingest for cron jobs. Always needs the bearer token. |
| `/api/updates` | GET | Read cached items (`?tier=official\|news`) |

## Environment

| Variable | Purpose |
|----------|---------|
| `CRON_SECRET` | Protects `/api/refresh`. Set this in production. |
| `USVISA_DATA_DIR` | Where to keep `updates.json` and saved AI drafts (default `./data`). |
| `ANTHROPIC_API_KEY` | Turns on AI drafting in the studio. |
| `AI_DRAFT_HOURLY_LIMIT` | Maximum new AI drafts per hour (default 30). |

## Deploying

The cache is a file on disk, so this needs a host with a persistent writable disk (a VPS, or a Render or Fly volume pointed to by `USVISA_DATA_DIR`). On Vercel and other read-only serverless hosts, refresh will fail until the store moves to a database or blob store. Only `readStore` and `writeStore` in `src/lib/store.ts` would need to change.

## Notes

- Not legal advice; items link out to originals.
- Relevance filtering drops obvious noise (e.g. credit-card "Visa", USCIS form landing pages).
- For production, run the refresh on a cron (hourly or every few hours).
