/**
 * Refreshes sources once from the command line.
 * Usage: npm run ingest            (sources that are due)
 *        npm run ingest -- --all   (every active source)
 */
import { sql } from "../src/server/db";
import { runDueSources } from "../src/server/ingest/scheduler";

async function main() {
  const results = await runDueSources("cli", { all: process.argv.includes("--all") });
  for (const r of results) {
    console.log(`${r.slug || r.sourceId}: ${r.status}${r.status === "success" ? ` (${r.fetched} fetched, ${r.newItems} new)` : r.error ? ` (${r.error})` : ""}`);
  }
  if (!results.length) console.log("No sources are due.");
  if (results.some((r) => r.status === "failed")) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
