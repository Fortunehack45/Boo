import { createDatabase, seedDemoData } from './db/database.js';
import { createApp } from './app.js';
import { runOverdueCheck } from './services/escalation.js';

const PORT = Number(process.env.PORT || 4000);
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const db = createDatabase();
seedDemoData(db);

const app = createApp(db, { clientBaseUrl: CLIENT_URL });

// Periodic background check for missed safety check-ins (every 30s)
const interval = setInterval(() => {
  try {
    const escalated = runOverdueCheck(db, CLIENT_URL);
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
