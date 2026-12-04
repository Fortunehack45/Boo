import { createDatabase, purgeDemoData, seedReferenceData } from './db/database.js';
import { createApp } from './app.js';
import { runOverdueCheck } from './services/escalation.js';

const PORT = Number(process.env.PORT || 4000);
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const CLIENT_URL =
  process.env.CLIENT_URL ||
  (vercelUrl ? `https://${vercelUrl}` : 'http://localhost:5173');

const db = createDatabase();
try {
  await seedReferenceData(db);
  await purgeDemoData(db);
} catch (err) {
  console.error('[Boo DB Init Error]', err?.message || err);
}

const app = createApp(db, { clientBaseUrl: CLIENT_URL });

// Run local TCP listener and background interval only outside Vercel serverless runtime
if (!process.env.VERCEL) {
  const interval = setInterval(async () => {
    try {
      const escalated = await runOverdueCheck(db, CLIENT_URL);
      if (escalated.length > 0) {
        console.log(`[AegisNG Escalation] Escalated ${escalated.length} overdue appointment(s).`);
      }
    } catch (err) {
      console.error('[AegisNG Escalation Error]', err);
    }
  }, 30_000);

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`AegisNG Safety API listening on http://localhost:${PORT}`);
  });

  process.on('SIGTERM', () => {
    clearInterval(interval);
    server.close();
  });
}

export default app;
