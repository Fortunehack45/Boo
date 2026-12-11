import { createDatabase, purgeDemoData, seedReferenceData } from './db/database.js';
import { createApp } from './app.js';
import { runOverdueCheck } from './services/escalation.js';
import { processScheduledPostsAndReminders } from './services/scheduledPosts.js';

const PORT = Number(process.env.PORT || 4000);
const railwayUrl = process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '';
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const isProdEnv =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PUBLIC_DOMAIN || process.env.VERCEL);
const CLIENT_URL =
  process.env.CLIENT_URL ||
  (vercelUrl ? `https://${vercelUrl}` : '') ||
  (isProdEnv ? 'https://boosocial.app' : '') ||
  process.env.RENDER_EXTERNAL_URL ||
  railwayUrl ||
  'http://localhost:5173';

const db = createDatabase();
console.log('DB dialect:', db.dialect);
console.log('BOOT', process.env.RAILWAY_GIT_COMMIT_SHA || 'no-sha', process.env.RAILWAY_GIT_BRANCH || 'no-branch');
process.on('unhandledRejection', (err) => {
  console.error('[Boo Unhandled Rejection]', err);
});
try {
  await seedReferenceData(db);
  await purgeDemoData(db);
} catch (err) {
  console.error('[Boo DB Init Error]', err?.message || err);
}

const app = createApp(db, { clientBaseUrl: CLIENT_URL });

// Run local TCP listener and background interval only outside Vercel serverless runtime
if (!process.env.VERCEL) {
  const runEmbeddedWorker = process.env.ENABLE_EMBEDDED_WORKER !== 'false';
  const interval = runEmbeddedWorker
    ? setInterval(async () => {
        try {
          const escalated = await runOverdueCheck(db, CLIENT_URL);
          if (escalated.length > 0) {
            console.log(`[Boo Escalation] Escalated ${escalated.length} overdue appointment(s).`);
          }
          const sched = await processScheduledPostsAndReminders(db);
          if (sched.published > 0 || sched.upcomingReminders > 0 || sched.draftReminders > 0) {
            console.log(`[Boo Scheduler] Published: ${sched.published}, Upcoming: ${sched.upcomingReminders}, DraftReminders: ${sched.draftReminders}`);
          }
        } catch (err) {
          console.error('[Boo Background Loop Error]', err);
        }
      }, 20_000)
    : null;

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Boo Safety API listening on http://localhost:${PORT}`);
  });

  process.on('SIGTERM', () => {
    if (interval) clearInterval(interval);
    server.close();
  });
}

export default app;
