import http from 'node:http';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';

process.env.BOO_TOKEN_SECRET ||= 'bench-prod-token-secret-at-least-32-chars-0123456';
process.env.BOO_KYC_PEPPER ||= 'bench-prod-kyc-pepper-at-least-32-chars-0123456';
process.env.BOO_DM_KEY ||= 'bench-prod-dm-key-v2-at-least-32-chars-0123456';
process.env.DISABLE_RATE_LIMITS = '1';

const { createDatabase, seedDemoData } = await import('../db/database.js');
const { createApp } = await import('../app.js');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function seedScaleFixture(db, { users = 30, posts = 400 } = {}) {
  const now = Date.now();
  const userIds = [];
  for (let i = 0; i < users; i++) {
    const id = `bench-user-${i}`;
    userIds.push(id);
    await db.run(
      `INSERT OR IGNORE INTO users (
        id, email, phone, password_hash, role, sex, display_alias, username, city, bio,
        dob, kyc_status, safe_pin_hash, duress_pin_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1998-01-01', ?, 'h1', 'h2', ?)`,
      id,
      `bench${i}@boo.test`,
      `+234809000${String(i).padStart(4, '0')}`,
      'hash',
      i % 2 === 0 ? 'provider' : 'client',
      i % 2 === 0 ? 'female' : 'male',
      `Creator ${i}`,
      `bench_usr_${i}`,
      i % 3 === 0 ? 'Lagos' : 'Abuja',
      `Tech crypto music lifestyle creator #${i}`,
      i % 4 === 0 ? 'VERIFIED' : 'UNVERIFIED',
      new Date(now - i * 86400_000).toISOString()
    );
  }

  const topics = [
    'Bitcoin BTC crypto rally and Ethereum DeFi analysis #crypto #bitcoin',
    'Afrobeats live studio session in Lagos tonight #music #afrobeats',
    'Building scalable Postgres & Rust backend engines #tech #coding',
    'Weekend fashion & street style lookbook in Abuja #fashion #style',
    'Nigerian fintech startup funding & payments update #business #fintech',
  ];

  for (let i = 0; i < posts; i++) {
    const id = `bench-post-${i}`;
    const authorId = userIds[i % userIds.length];
    const isVideo = i % 5 === 0;
    const mediaItems = isVideo
      ? JSON.stringify([{ url: `https://cdn.boo.test/vid-${i}.mp4`, type: 'video', durationSec: 18 }])
      : '[]';
    await db.run(
      `INSERT OR IGNORE INTO posts (
        id, author_id, content, media_url, media_items, post_type, is_ai_generated, created_at
      ) VALUES (?, ?, ?, '', ?, 'POST', 0, ?)`,
      id,
      authorId,
      `${topics[i % topics.length]} (post #${i})`,
      mediaItems,
      new Date(now - i * 180_000).toISOString()
    );
  }

  return { userIds };
}

async function measureRequests(baseUrl, path, { count = 40, concurrency = 1, token = '' } = {}) {
  const latencies = [];
  let errors = 0;
  const startedAt = performance.now();
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < count) {
      const idx = nextIdx++;
      const t0 = performance.now();
      try {
        const res = await fetch(`${baseUrl}${path}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        await res.arrayBuffer();
        if (!res.ok) errors += 1;
      } catch {
        errors += 1;
      }
      latencies.push(performance.now() - t0);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const totalMs = performance.now() - startedAt;
  latencies.sort((a, b) => a - b);
  const sum = latencies.reduce((a, b) => a + b, 0);

  return {
    requests: count,
    concurrency,
    errors,
    totalMs: Number(totalMs.toFixed(1)),
    rps: Number(((count / totalMs) * 1000).toFixed(1)),
    meanMs: Number((sum / Math.max(1, latencies.length)).toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
  };
}

async function run() {
  const label = process.argv[2] || 'snapshot';
  const db = createDatabase(':memory:');
  await seedDemoData(db);
  await seedScaleFixture(db, { users: 30, posts: 400 });

  const app = createApp(db, { isProduction: false });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Register & obtain token for authenticated FYP benchmark
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `bench_${crypto.randomUUID().slice(0, 8)}@boo.test`,
        phone: '+2348099988877',
        password: 'BenchPassword2026!',
        role: 'client',
        displayAlias: 'BenchUser',
        username: `bn_${Date.now().toString(36).slice(-8)}`,
        city: 'Lagos',
        dob: '1996-05-15',
      }),
    }).then((r) => r.json());
    const token = reg.token;

    // Warmup
    await measureRequests(baseUrl, '/api/feed?tab=foryou&limit=20', { count: 5, concurrency: 1, token });

    const feedSeq = await measureRequests(baseUrl, '/api/feed?tab=foryou&limit=20', { count: 30, concurrency: 1, token });
    const feedLoad = await measureRequests(baseUrl, '/api/feed?tab=foryou&limit=20', { count: 100, concurrency: 10, token });
    const reelsSeq = await measureRequests(baseUrl, '/api/reels?limit=15', { count: 30, concurrency: 1, token });
    const mem = process.memoryUsage();

    console.log(
      JSON.stringify(
        {
          label,
          dataset: { users: 30, posts: 400 },
          feedSequential: feedSeq,
          feedConcurrent10: feedLoad,
          reelsSequential: reelsSeq,
          memoryMb: {
            rss: Number((mem.rss / 1048576).toFixed(1)),
            heapUsed: Number((mem.heapUsed / 1048576).toFixed(1)),
          },
        },
        null,
        2
      )
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
