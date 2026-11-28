/**
 * Seeds the catalog and imports the old file-based feed. Safe to run again.
 * Usage: npm run db:seed
 */
import { sql } from "../src/server/db";
import { importLegacyFeed, seedCatalog } from "../src/server/seed";

async function main() {
  await seedCatalog();
  await importLegacyFeed();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
