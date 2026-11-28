/**
 * Background refresher for servers that run continuously (a VPS, a Render worker).
 * Checks once a minute for sources whose interval has passed. Several workers can run at
 * once: each source is claimed before it's fetched, so none is fetched twice.
 * Usage: npm run worker
 */
import { sql } from "../src/server/db";
import { runDueSources } from "../src/server/ingest/scheduler";

const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS) || 60_000;
let stopping = false;

async function tick() {
  try {
    for (const r of await runDueSources("schedule")) {
      if (r.status === "success") console.log(`${new Date().toISOString()} ${r.slug}: ${r.fetched} fetched, ${r.newItems} new`);
      if (r.status === "failed") console.warn(`${new Date().toISOString()} ${r.slug}: failed (${r.error})`);
    }
  } catch (err) {
    console.error("Refresh pass failed:", err);
  }
  if (!stopping) setTimeout(tick, INTERVAL_MS);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    stopping = true;
    await sql.end({ timeout: 5 });
    process.exit(0);
  });
}

console.log(`Worker started; checking every ${INTERVAL_MS / 1000}s.`);
void tick();
