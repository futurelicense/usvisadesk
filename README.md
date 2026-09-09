# USVisa Desk

Living one-pager for **U.S. visa and green card** updates: official notices first, then filtered news.

## Run locally

```bash
cd /home/emc2/Developer/usvisa
npm install
npm run ingest   # pull feeds into data/updates.json
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The first load (or **Refresh feeds**) also pulls if the cache is empty.

Sources:

- Federal Register (DHS / State)
- Google News queries for USCIS + Visa Bulletin
- Broader U.S. visa / green card news (14-day window)

Data is cached in `data/updates.json`.

## Refresh / cron

```bash
npm run ingest
# or, while the app is running:
curl -X POST http://localhost:3000/api/refresh
```

## API

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/refresh` | GET/POST | Re-ingest all feeds |
| `/api/updates` | GET | Read cached items (`?tier=official\|news`) |

## Notes

- Not legal advice; items link out to originals.
- Relevance filtering drops obvious noise (e.g. credit-card “Visa”).
- For production, run `/api/refresh` on a cron (hourly or every few hours).
