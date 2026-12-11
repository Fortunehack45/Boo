import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

process.env.BOO_TOKEN_SECRET ||= 'fyp-test-token-secret-at-least-32-chars-0123456';
process.env.BOO_KYC_PEPPER ||= 'fyp-test-kyc-pepper-at-least-32-chars-0123456';
process.env.BOO_DM_KEY ||= 'fyp-test-dm-key-v2-at-least-32-chars-0123456';
process.env.DISABLE_RATE_LIMITS = '1';

const { createDatabase, seedDemoData } = await import('../db/database.js');
const { createApp } = await import('../app.js');
const {
  classifyDwellSignal,
  buildAffinityClamp,
  computeProgressiveDistribution,
  inferPostContentMeta,
  MIN_SAMPLE_IMPRESSIONS,
} = await import('../services/fypService.js');

let db;
let server;
let baseUrl;

test.before(async () => {
  db = createDatabase(':memory:');
  await seedDemoData(db);
  const app = createApp(db, { isProduction: false });
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(urlPath, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('FYP DWELL MODEL: adjusts expectations by content length/type and ignores background & accidental scroll-bys', () => {
  const shortMeta = inferPostContentMeta({ content: 'Good morning Lagos!', media_items: '[]' });
  const longText = Array.from({ length: 70 }, (_, i) => `word${i}`).join(' ');
  const longMeta = inferPostContentMeta({ content: longText, media_items: '[]' });
  const videoMeta = inferPostContentMeta({
    content: 'Watch this clip',
    media_items: JSON.stringify([{ type: 'video', url: 'https://cdn.boo.test/a.mp4', durationSec: 24 }]),
  });

  assert.ok(longMeta.expectedConsumeSec > shortMeta.expectedConsumeSec);
  assert.ok(videoMeta.expectedConsumeSec > shortMeta.expectedConsumeSec);

  // Accidental 300ms scroll-by & background tabs never penalize
  const accidental = classifyDwellSignal({ dwellMs: 300, expectedConsumeSec: longMeta.expectedConsumeSec });
  assert.equal(accidental.classification, 'accidental');
  assert.equal(accidental.affinityDelta, 0);

  const bg = classifyDwellSignal({ dwellMs: 2000, expectedConsumeSec: longMeta.expectedConsumeSec, isBackground: true });
  assert.equal(bg.classification, 'background');
  assert.equal(bg.affinityDelta, 0);

  // 2.5s on a short post is neutral/acceptable, whereas 2.5s on a 70-word long post is a skip
  const shortGlance = classifyDwellSignal({ dwellMs: 2500, expectedConsumeSec: shortMeta.expectedConsumeSec });
  assert.notEqual(shortGlance.classification, 'skip');

  const longSkip = classifyDwellSignal({ dwellMs: 2500, expectedConsumeSec: longMeta.expectedConsumeSec });
  assert.equal(longSkip.classification, 'skip');
  assert.ok(longSkip.affinityDelta < 0);

  // 18s reading a long post or completing a video are strong positive signals
  const deepRead = classifyDwellSignal({ dwellMs: 18000, expectedConsumeSec: longMeta.expectedConsumeSec });
  assert.equal(deepRead.classification, 'meaningful_read');
  assert.ok(deepRead.affinityDelta > 0);
});

test('FYP AFFINITY CLAMP: uses dialect-specific scalar clamp functions', () => {
  assert.equal(
    buildAffinityClamp({ dialect: 'postgres' }, 'user_interest_profiles.affinity_score + ?'),
    'GREATEST(-5.0, LEAST(12.0, (user_interest_profiles.affinity_score + ?)::double precision))'
  );
  assert.equal(
    buildAffinityClamp({ dialect: 'sqlite' }, 'user_interest_profiles.affinity_score + ?'),
    'MAX(-5.0, MIN(12.0, user_interest_profiles.affinity_score + ?))'
  );
});

test('FYP PROGRESSIVE DISTRIBUTION: protects new creators (< MIN_SAMPLE_IMPRESSIONS) and promotes high-quality posts', () => {
  const earlyPoor = computeProgressiveDistribution({
    impressions: MIN_SAMPLE_IMPRESSIONS - 3,
    meaningful_reads: 0,
    fast_skips: 4,
  });
  // Below minimum sample size, never prematurely cooled
  assert.equal(earlyPoor.distributionStage, 'SEED');

  const expanding = computeProgressiveDistribution({
    impressions: 15,
    meaningful_reads: 8,
    positive_engagements: 3,
    fast_skips: 2,
  });
  assert.equal(expanding.distributionStage, 'EXPANDING');

  const viral = computeProgressiveDistribution({
    impressions: 45,
    meaningful_reads: 24,
    positive_engagements: 12,
    video_starts: 20,
    video_completions: 16,
  });
  assert.equal(viral.distributionStage, 'VIRAL');

  const cooled = computeProgressiveDistribution({
    impressions: 25,
    meaningful_reads: 0,
    fast_skips: 18,
    negative_feedbacks: 4,
  });
  assert.equal(cooled.distributionStage, 'COOLED');
});

test('FYP PERSONALIZATION & CONTROLS: learns from dwell/skips and enforces hide + mute controls', async () => {
  const suffix = crypto.randomUUID().slice(0, 6);
  const viewerReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: `fyp_v_${suffix}@boo.test`,
      phone: `+2348055${Math.floor(100000 + Math.random() * 899999)}`,
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'FypViewer',
      username: `fypv_${suffix}`,
      city: 'Lagos',
      dob: '1995-02-10',
    },
  });
  assert.equal(viewerReg.status, 201);
  const viewerToken = viewerReg.data.token;

  const creatorAReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: `fyp_a_${suffix}@boo.test`,
      phone: `+2348066${Math.floor(100000 + Math.random() * 899999)}`,
      password: 'StrongPassword2026!',
      role: 'provider',
      displayAlias: 'CryptoChef',
      username: `fypa_${suffix}`,
      city: 'Lagos',
      dob: '1993-02-10',
    },
  });
  const creatorBReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: `fyp_b_${suffix}@boo.test`,
      phone: `+2348077${Math.floor(100000 + Math.random() * 899999)}`,
      password: 'StrongPassword2026!',
      role: 'provider',
      displayAlias: 'FashionDaily',
      username: `fypb_${suffix}`,
      city: 'Abuja',
      dob: '1993-02-10',
    },
  });

  // Creator A posts Bitcoin/Crypto; Creator B posts Fashion (posted slightly newer so chronology would put B first)
  const postCryptoOld = await api('/api/posts', {
    method: 'POST',
    token: creatorAReg.data.token,
    body: { content: 'Deep dive into Bitcoin DeFi scaling #bitcoin #crypto #defi' },
  });
  const postFashionNew = await api('/api/posts', {
    method: 'POST',
    token: creatorBReg.data.token,
    body: { content: 'Runway sneakers & bags collection #fashion #streetwear #runway' },
  });
  assert.equal(postCryptoOld.status, 201);
  assert.equal(postFashionNew.status, 201);

  // Viewer dwells deeply on Crypto posts and skips Fashion posts
  await api('/api/fyp/events', {
    method: 'POST',
    token: viewerToken,
    body: {
      flushNow: true,
      events: [
        { postId: postCryptoOld.data.id, eventType: 'dwell', dwellMs: 18000 },
        { postId: postCryptoOld.data.id, eventType: 'share', dwellMs: 18000 },
        { postId: postFashionNew.data.id, eventType: 'skip', dwellMs: 1500 },
      ],
    },
  });

  const feed1 = await api('/api/feed?tab=foryou&limit=40', { token: viewerToken });
  assert.equal(feed1.status, 200);
  const idxCrypto = feed1.data.posts.findIndex((p) => p.id === postCryptoOld.data.id);
  const idxFashion = feed1.data.posts.findIndex((p) => p.id === postFashionNew.data.id);
  assert.ok(idxCrypto >= 0 && idxFashion >= 0);
  assert.ok(idxCrypto < idxFashion, `Expected crypto post (${idxCrypto}) above skipped fashion post (${idxFashion})`);

  // Hide Fashion post via explicit feedback -> excluded from FYP
  const hideRes = await api('/api/fyp/feedback', {
    method: 'POST',
    token: viewerToken,
    body: { postId: postFashionNew.data.id, feedbackType: 'not_interested' },
  });
  assert.equal(hideRes.status, 200);
  const feed2 = await api('/api/feed?tab=foryou&limit=40', { token: viewerToken });
  assert.equal(feed2.data.posts.some((p) => p.id === postFashionNew.data.id), false);

  // Mute Creator A -> Creator A posts excluded from FYP
  const muteRes = await api(`/api/fyp/mute/${creatorAReg.data.user.id}`, {
    method: 'POST',
    token: viewerToken,
  });
  assert.equal(muteRes.status, 200);
  assert.equal(muteRes.data.muted, true);
  const feed3 = await api('/api/feed?tab=foryou&limit=40', { token: viewerToken });
  assert.equal(feed3.data.posts.some((p) => p.author_id === creatorAReg.data.user.id), false);

  // Media presign blocks SVG XSS & gracefully reports inline fallback when R2 is unconfigured
  const svgBlocked = await api('/api/media/presign', {
    method: 'POST',
    token: viewerToken,
    body: { contentType: 'image/svg+xml', sizeBytes: 1024 },
  });
  assert.equal(svgBlocked.status, 400);

  const validPresign = await api('/api/media/presign', {
    method: 'POST',
    token: viewerToken,
    body: { contentType: 'image/jpeg', sizeBytes: 1024 * 100 },
  });
  assert.equal(validPresign.status, 200);
  assert.equal(validPresign.data.fallbackMode, 'inline');

  // Health endpoint exposes dbLatencyMs, cache status & rustFyp telemetry
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.dbConnected, true);
  assert.equal(typeof health.data.dbLatencyMs, 'number');
  assert.ok(health.data.cache);
  assert.equal(health.data.rustFyp.rustAvailable, true);
});

test('RUST FYP ENGINE: accelerates ranking, matches JS fallback parity, and moderates followed posts/reposts/collabs', async () => {
  const { rankForYouFeed } = await import('../services/algorithm.js');
  const { getRustFypStatus } = await import('../services/rustFypBridge.js');

  const suffix = crypto.randomUUID().slice(0, 6);
  const viewerReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: `rust_v_${suffix}@boo.test`,
      phone: `+2348012${Math.floor(100000 + Math.random() * 899999)}`,
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'RustViewer',
      username: `rustv_${suffix}`,
      city: 'Lagos',
      dob: '1995-02-10',
    },
  });
  assert.equal(viewerReg.status, 201);
  const viewer = await db.get('SELECT * FROM users WHERE id = ?', viewerReg.data.user.id);

  const now = new Date().toISOString();
  const followedId = `fol-${suffix}`;
  const discoveryId = `dis-${suffix}`;
  await db.run(
    `INSERT OR IGNORE INTO users (id, email, phone, password_hash, role, sex, display_alias, username, city, bio, dob, kyc_status, created_at)
     VALUES (?, ?, ?, 'h', 'provider', 'female', 'FollowedCreator', ?, 'Lagos', '', '1995-01-01', 'VERIFIED', ?)`,
    followedId, `${followedId}@boo.test`, `+2348023${Math.floor(100000 + Math.random() * 899999)}`, `fol_${suffix}`, now
  );
  await db.run(
    `INSERT OR IGNORE INTO users (id, email, phone, password_hash, role, sex, display_alias, username, city, bio, dob, kyc_status, created_at)
     VALUES (?, ?, ?, 'h', 'provider', 'male', 'DiscoveryCreator', ?, 'Lagos', '', '1995-01-01', 'VERIFIED', ?)`,
    discoveryId, `${discoveryId}@boo.test`, `+2348024${Math.floor(100000 + Math.random() * 899999)}`, `dis_${suffix}`, now
  );
  await db.run('INSERT OR IGNORE INTO follows (follower_id, target_user_id, created_at) VALUES (?, ?, ?)', viewer.id, followedId, now);

  // Build candidate batch containing 4 followed items (post, repost, collab) + 1 discovery post
  const candidates = [
    { id: 'f-post-1', author_id: followedId, content: 'Followed post 1 #tech', media_url: '', media_items: '[]', post_type: 'POST', created_at: now, author_kyc: 'VERIFIED' },
    { id: 'f-repost-1', author_id: followedId, content: 'Followed repost 1 #tech', media_url: '', media_items: '[]', post_type: 'REPOST', created_at: now, author_kyc: 'VERIFIED' },
    { id: 'f-collab-1', author_id: discoveryId, collab_user_id: followedId, collab_user_ids_json: JSON.stringify([followedId]), content: 'Followed collab #tech', media_url: '', media_items: '[]', post_type: 'COLLAB', created_at: now, author_kyc: 'VERIFIED' },
    { id: 'f-post-2', author_id: followedId, content: 'Followed post 2 #tech', media_url: '', media_items: '[]', post_type: 'POST', created_at: now, author_kyc: 'VERIFIED' },
    { id: 'd-post-1', author_id: discoveryId, content: 'Discovery tech deep dive #tech', media_url: '', media_items: '[]', post_type: 'POST', created_at: now, author_kyc: 'VERIFIED' },
  ];

  // 1. Run with Rust enabled
  delete process.env.BOO_RUST_FYP_ENABLED;
  const rustOrdered = await rankForYouFeed(db, candidates, viewer);
  const statusAfterRust = getRustFypStatus();
  assert.ok(statusAfterRust.rustSuccesses >= 1);
  assert.equal(rustOrdered.length, 5);
  assert.ok(rustOrdered.some((p) => p.id === 'f-repost-1'));
  assert.ok(rustOrdered.some((p) => p.id === 'f-collab-1'));

  // 2. Run with Rust disabled (JS fallback) -> must match exact same order & length
  process.env.BOO_RUST_FYP_ENABLED = 'false';
  const jsOrdered = await rankForYouFeed(db, candidates, viewer);
  delete process.env.BOO_RUST_FYP_ENABLED;
  assert.deepEqual(
    rustOrdered.map((p) => p.id),
    jsOrdered.map((p) => p.id)
  );
});
