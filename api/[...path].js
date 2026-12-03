import { createDatabase, seedDemoData } from '../server/db/database.js';
import { createApp } from '../server/app.js';

let cachedApp = null;

function getApp() {
  if (!cachedApp) {
    const db = createDatabase();
    seedDemoData(db);

    const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
    const clientBaseUrl =
      process.env.CLIENT_URL ||
      (vercelUrl ? `https://${vercelUrl}` : 'http://localhost:5173');

    cachedApp = createApp(db, { clientBaseUrl });
  }
  return cachedApp;
}

export default function handler(req, res) {
  const app = getApp();
  return app(req, res);
}
