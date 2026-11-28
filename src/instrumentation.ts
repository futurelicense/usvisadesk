/** Starts the source refresh scheduler inside the server when RUN_SCHEDULER=1. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.RUN_SCHEDULER !== "1") return;
  const { startInlineScheduler } = await import("./server/ingest/inline");
  startInlineScheduler();
}
