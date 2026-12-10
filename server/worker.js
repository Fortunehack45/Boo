import { createDatabase, seedReferenceData } from './db/database.js';
import { runOverdueCheck } from './services/escalation.js';
import { processScheduledPostsAndReminders } from './services/scheduledPosts.js';
import { flushFypTelemetryQueue } from './services/fypService.js';

/**
 * Boo Dedicated Background Worker
 * -------------------------------
 * Runs escalation checks, scheduled post publishing, and FYP telemetry aggregation
 * independently of HTTP API workers for horizontal scalability on Render.
 */

const INTERVAL_MS = Math.max(10_000, Number(process.env.WORKER_INTERVAL_MS || 30_000));

async function startWorker() {
  const db = createDatabase();
  await seedReferenceData(db).catch(() => {});
  console.log(`[Boo Worker] Connected (${db.dialect || 'sqlite'}) — tick interval ${INTERVAL_MS}ms`);

  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await runOverdueCheck(db);
      await processScheduledPostsAndReminders(db);
      await flushFypTelemetryQueue(db);
    } catch (err) {
      console.error('[Boo Worker Error]', err?.message || err);
    } finally {
      running = false;
    }
  }

  await tick();
  const timer = setInterval(tick, INTERVAL_MS);
  const shutdown = () => {
    clearInterval(timer);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startWorker().catch((err) => {
  console.error('[Boo Worker Fatal]', err);
  process.exit(1);
});
