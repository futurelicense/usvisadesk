/**
 * Standalone ingest (no Next server required). Uses the same code as the app.
 * Usage: npm run ingest
 */
import { ingestAll } from "../src/lib/ingest";

async function main() {
  const { store, sources, errors } = await ingestAll();
  for (const s of sources) {
    console.log(`${s.id}: ${s.error ? `FAILED (${s.error})` : `${s.count} items`}`);
  }
  const official = store.items.filter((i) => i.sourceTier === "official").length;
  const news = store.items.length - official;
  console.log(`Wrote ${store.items.length} items (${official} official, ${news} news) → data/updates.json`);
  if (errors.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
