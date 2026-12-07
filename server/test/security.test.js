import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';
import { signToken } from '../utils/crypto.js';

let db;
let server;
let baseUrl;

test.before(async () => {
  db = createDatabase(':memory:');
  await seedDemoData(db);
  const prodApp = createApp(db, { isProduction: true });
  await new Promise((resolve) => {
    server = http.createServer(prodApp);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(urlPath, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

test('AUTH: unauthenticated and expired access tokens are rejected with 401', async () => {
  const unauth = await api('/api/auth/me');
  assert.equal(unauth.status, 401);

  const expiredToken = signToken({ sub: 'user-fake', role: 'client' }, -60);
  const expRes = await api('/api/auth/me', { token: expiredToken });
  assert.equal(expRes.status, 401);
});

test('AUTH: rotating refresh tokens, reuse detection revokes family, and logout invalidates session', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_user1@boo.test',
      phone: '+2348011122233',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'SecUserOne',
      username: 'sec_user_one',
      city: 'Lagos',
      dob: '1994-04-12',
    },
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.token);
  assert.ok(reg.data.refreshToken);

  // Rotate refresh token once
  const rot1 = await api('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: reg.data.refreshToken },
  });
  assert.equal(rot1.status, 200);
  assert.ok(rot1.data.token);
  assert.ok(rot1.data.refreshToken);
  assert.notEqual(rot1.data.refreshToken, reg.data.refreshToken);

  // Reusing the OLD rotated refresh token must trigger reuse detection and revoke the whole family!
  const reuse = await api('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: reg.data.refreshToken },
  });
  assert.equal(reuse.status, 401);

  // Even the newer token from the compromised family is now revoked!
  const afterReuse = await api('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: rot1.data.refreshToken },
  });
  assert.equal(afterReuse.status, 401);

  // Verify REFRESH_TOKEN_REUSE_DETECTED security event was logged
  const secEvent = await db.get(
    "SELECT * FROM security_events WHERE event_type = 'REFRESH_TOKEN_REUSE_DETECTED' AND user_id = ?",
    reg.data.user.id
  );
  assert.ok(secEvent, 'Expected REFRESH_TOKEN_REUSE_DETECTED security event');

  // Fresh login + logout invalidates session immediately
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  assert.equal(login.status, 200);

  const meBefore = await api('/api/auth/me', { token: login.data.token });
  assert.equal(meBefore.status, 200);

  const logout = await api('/api/auth/logout', {
    method: 'POST',
    token: login.data.token,
    body: { refreshToken: login.data.refreshToken },
  });
  assert.equal(logout.status, 200);

  const meAfter = await api('/api/auth/me', { token: login.data.token });
  assert.equal(meAfter.status, 401);
});

test('AUTH: legacy token migration issues a rotating session cleanly', async () => {
  const user = await db.get("SELECT id, role FROM users WHERE email = 'sec_user1@boo.test'");
  const legacyToken = signToken({ sub: user.id, role: user.role }, 3600);
  const mig = await api('/api/auth/migrate-session', {
    method: 'POST',
    body: { legacyToken },
  });
  assert.equal(mig.status, 200);
  assert.ok(mig.data.token);
  assert.ok(mig.data.refreshToken);
});

test('AUTHORIZATION & IDOR: ordinary user cannot access /api/admin/* or another user appointment', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const token = login.data.token;

  const adminAttempt = await api('/api/admin/stats', { token });
  assert.equal(adminAttempt.status, 403);

  const adminEvent = await db.get(
    "SELECT * FROM security_events WHERE event_type = 'ADMIN_ACCESS_DENIED' AND user_id = ?",
    login.data.user.id
  );
  assert.ok(adminEvent, 'Expected ADMIN_ACCESS_DENIED security event');

  // Attempt to post location to an appointment owned by another user (IDOR)
  const idorLoc = await api('/api/appointments/appt-demo-001/location', {
    method: 'POST',
    token,
    body: { lat: 6.4281, lng: 3.4219, source: 'GPS' },
  });
  assert.equal(idorLoc.status, 404);
});

test('KYC: production rejects sandboxAutoApprove and /api/kyc/sandbox-approve with 403', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const token = login.data.token;

  const submitCheat = await api('/api/kyc/submit', {
    method: 'POST',
    token,
    body: {
      documentType: 'NIN',
      documentNumber: '12345678901',
      selfieLivenessConfirmed: true,
      consentNdpa: true,
      sandboxAutoApprove: true,
    },
  });
  assert.equal(submitCheat.status, 403);

  const sandboxApprove = await api('/api/kyc/sandbox-approve', {
    method: 'POST',
    token,
  });
  assert.equal(sandboxApprove.status, 403);

  const kycEvent = await db.get(
    "SELECT * FROM security_events WHERE event_type = 'KYC_MANIPULATION_ATTEMPT' AND user_id = ?",
    login.data.user.id
  );
  assert.ok(kycEvent, 'Expected KYC_MANIPULATION_ATTEMPT security event');
});

test('LOCATION: production blocks SIMULATED GPS, detects impossible jumps, and expires tracking after checkout', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  const checkin = await api('/api/appointments/appt-demo-001/checkin', {
    method: 'POST',
    token,
    body: { lat: 6.4281, lng: 3.4219, accuracy: 12, batteryPct: 90, source: 'GPS' },
  });
  assert.equal(checkin.status, 200);
  const shareToken = checkin.data.share_token;

  // Simulated GPS must be rejected in production
  const simPing = await api('/api/appointments/appt-demo-001/location', {
    method: 'POST',
    token,
    body: { lat: 6.4300, lng: 3.4250, source: 'SIMULATED' },
  });
  assert.equal(simPing.status, 403);

  // Impossible travel jump (Lagos -> Abuja in <1 second) flags SUSPICIOUS_JUMP without auto-banning
  const jumpPing = await api('/api/appointments/appt-demo-001/location', {
    method: 'POST',
    token,
    body: { lat: 9.0765, lng: 7.3986, source: 'GPS' },
  });
  assert.equal(jumpPing.status, 201);
  assert.equal(jumpPing.data.integrityStatus, 'SUSPICIOUS_JUMP');

  // Tracking works while checked in
  const trackActive = await api(`/api/track/${shareToken}`);
  assert.equal(trackActive.status, 200);

  // Checkout closes tracking link -> 410 Gone
  const checkout = await api('/api/appointments/appt-demo-001/checkout', {
    method: 'POST',
    token,
    body: { pin: '2468' },
  });
  assert.equal(checkout.status, 200);

  const trackClosed = await api(`/api/track/${shareToken}`);
  assert.equal(trackClosed.status, 410);
});

test('WALLET: production blocks sandbox deposit/release, atomic debit blocks double-spend, idempotency deduplicates', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const token = login.data.token;
  const userId = login.data.user.id;

  // Production blocks self-deposit and self-release
  const depBlocked = await api('/api/wallet/deposit', {
    method: 'POST',
    token,
    body: { amountNgn: 50000, channel: 'Bank Transfer (NIP)' },
  });
  assert.equal(depBlocked.status, 403);

  const relBlocked = await api('/api/wallet/release-pending', {
    method: 'POST',
    token,
  });
  assert.equal(relBlocked.status, 403);

  // Seed ₦10,000 server-side to test atomic withdrawal + idempotency
  const now = new Date().toISOString();
  await db.run(
    'INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, updated_at) VALUES (?, 10000, 0, ?) ON CONFLICT(user_id) DO UPDATE SET available_balance_ngn = 10000',
    userId,
    now
  );

  // Idempotent retry returns same reference and only debits ONCE
  const idemKey = 'idem-withdraw-test-001';
  const w1 = await api('/api/wallet/withdraw', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': idemKey },
    body: { amountNgn: 6000, bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Sec User' },
  });
  assert.equal(w1.status, 201);
  assert.equal(w1.data.wallet.available_balance_ngn, 4000);

  const w1Retry = await api('/api/wallet/withdraw', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': idemKey },
    body: { amountNgn: 6000, bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Sec User' },
  });
  assert.equal(w1Retry.status, 201);
  assert.equal(w1Retry.data.reference, w1.data.reference);

  // Second ₦6,000 withdrawal with a new key must fail (balance is ₦4,000)
  const w2 = await api('/api/wallet/withdraw', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': 'idem-withdraw-test-002' },
    body: { amountNgn: 6000, bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Sec User' },
  });
  assert.equal(w2.status, 400);
});
