import { runDueReminders } from "../schedule";
import { runSocialJobs } from "../social/store";
import { runDueSources } from "./scheduler";

const INTERVAL_MS = 60_000;
const shared = globalThis as typeof globalThis & { __usvisaInlineScheduler?: boolean };

/**
 * Runs the refresh scheduler inside the web server, for single-server hosting. Each source
 * is still claimed before it's fetched, so this is safe alongside a separate worker.
 */
export function startInlineScheduler(): void {
  if (shared.__usvisaInlineScheduler) return;
  shared.__usvisaInlineScheduler = true;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const r of await runDueSources("schedule")) {
        if (r.status === "failed") console.warn(`[scheduler] ${r.slug}: ${r.error}`);
      }
    } catch (err) {
      console.error("[scheduler] refresh pass failed:", err);
    }
    try {
      await runDueReminders();
      await runSocialJobs({ limit: 10 });
    } catch (err) {
      console.error("[scheduler] reminder or posting pass failed:", err);
    } finally {
      running = false;
    }
  };
  setInterval(tick, INTERVAL_MS).unref();
  setTimeout(tick, 5_000).unref();
  console.log("[scheduler] running inside the web server");
}
