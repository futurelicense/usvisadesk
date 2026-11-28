/**
 * Applies database migrations. Usage: npm run db:migrate
 */
import { sql } from "../src/server/db";
import { migrate } from "../src/server/migrate";

migrate()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => sql.end({ timeout: 5 }));
