# USVisa Desk

Living one-pager for **U.S. visa and green card** updates: official notices first, then filtered news.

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
- Federal Register API: USCIS, ICE, and EOIR documents; DHS, CBP, and State filtered by immigration terms
- Visa Bulletin, via Google News limited to `.gov` publishers (travel.state.gov refuses automated requests, so these links go through a Google News redirect)

News:

- Two Google News queries (last 14 days) on visas, green cards, and immigration policy

Data is cached in `data/updates.json`, keeping 90 days and up to 300 items. Filter rules are in `src/lib/filter.ts`, with tests in `src/lib/filter.test.ts`.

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
| `USVISA_DATA_DIR` | Where to keep `updates.json` (default `./data`). |

## Deploying

The cache is a file on disk, so this needs a host with a persistent writable disk (a VPS, or a Render or Fly volume pointed to by `USVISA_DATA_DIR`). On Vercel and other read-only serverless hosts, refresh will fail until the store moves to a database or blob store. Only `readStore` and `writeStore` in `src/lib/store.ts` would need to change.

## Notes

- Not legal advice; items link out to originals.
- Relevance filtering drops obvious noise (e.g. credit-card "Visa", USCIS form landing pages).
- For production, run the refresh on a cron (hourly or every few hours).
