import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

process.env.BOO_TOKEN_SECRET ||= 'test-prod-token-secret-at-least-32-chars-0123456789';
process.env.BOO_KYC_PEPPER ||= 'test-prod-kyc-pepper-at-least-32-chars-0123456789';
process.env.BOO_DM_KEY ||= 'test-prod-dm-key-v2-at-least-32-chars-0123456789';
process.env.BOO_DM_KEY_PREVIOUS ||= 'test-prod-dm-key-v1-legacy-32-chars-0123456789';

const { createDatabase, seedDemoData } = await import('../db/database.js');
const { createApp } = await import('../app.js');
const { signToken, encryptMessage, decryptMessage, rotateEncryptedMessage } = await import('../utils/crypto.js');
const { encryptApiKey, decryptApiKey } = await import('../services/aiAgentService.js');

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

test('AI provider API keys support a stable encryption key and previous-key rotation', () => {
  const env = {
    BOO_AI_ENCRYPTION_KEY: process.env.BOO_AI_ENCRYPTION_KEY,
    BOO_AI_ENCRYPTION_KEY_PREVIOUS: process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS,
  };
  try {
    process.env.BOO_AI_ENCRYPTION_KEY = 'old-ai-encryption-key-for-rotation-test';
    delete process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS;
    const oldCipher = encryptApiKey('provider-api-key');

    process.env.BOO_AI_ENCRYPTION_KEY = 'current-ai-encryption-key-for-rotation-test';
    process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS = 'old-ai-encryption-key-for-rotation-test';
    assert.equal(decryptApiKey(oldCipher), 'provider-api-key');

    delete process.env.BOO_AI_ENCRYPTION_KEY;
    delete process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS;
    const legacyCipher = encryptApiKey('legacy-provider-api-key');
    process.env.BOO_AI_ENCRYPTION_KEY = 'current-ai-encryption-key-for-rotation-test';
    assert.equal(decryptApiKey(legacyCipher), 'legacy-provider-api-key');

    assert.throws(
      () => decryptApiKey(oldCipher.replace(/.$/, oldCipher.endsWith('0') ? '1' : '0')),
      /encryption key may have changed/
    );
  } finally {
    if (env.BOO_AI_ENCRYPTION_KEY === undefined) delete process.env.BOO_AI_ENCRYPTION_KEY;
    else process.env.BOO_AI_ENCRYPTION_KEY = env.BOO_AI_ENCRYPTION_KEY;
    if (env.BOO_AI_ENCRYPTION_KEY_PREVIOUS === undefined) delete process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS;
    else process.env.BOO_AI_ENCRYPTION_KEY_PREVIOUS = env.BOO_AI_ENCRYPTION_KEY_PREVIOUS;
  }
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

test('AUTH: repeated failed logins throttle only that email, not other accounts on the same IP', async () => {
  const headers = { 'x-test-rate-limit': '1' };
  let blockedAccountResponse;
  for (let attempt = 0; attempt < 26; attempt += 1) {
    blockedAccountResponse = await api('/api/auth/login', {
      method: 'POST',
      headers,
      body: { email: 'login-throttle-target@example.test', password: 'invalid-password' },
    });
  }
  assert.equal(blockedAccountResponse.status, 429);

  const otherAccountResponse = await api('/api/auth/login', {
    method: 'POST',
    headers,
    body: { email: 'another-login-throttle-target@example.test', password: 'invalid-password' },
  });
  assert.equal(otherAccountResponse.status, 401);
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

function makeValidPngDataUrl(minBytes = 2400) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const width = 40;
  const height = 40;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3);
    for (let x = 0; x < width; x++) {
      const idx = row + 1 + x * 3;
      raw[idx] = (x * 7) & 0xff;
      raw[idx + 1] = (y * 9) & 0xff;
      raw[idx + 2] = ((x + y) * 5) & 0xff;
    }
  }
  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  let png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  if (png.length < minBytes) {
    const pad = Buffer.alloc(minBytes - png.length, 0x42);
    png = Buffer.concat([
      sig,
      chunk('IHDR', ihdr),
      chunk('tEXt', Buffer.concat([Buffer.from('Comment\0'), pad])),
      chunk('IDAT', idat),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  }
  return `data:image/png;base64,${png.toString('base64')}`;
}

test('SSRF: production blocks internal IPs, metadata endpoints, localhost, and javascript: URIs across apps, agents, and link proxies', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const token = login.data.token;

  let trapHits = 0;
  const trapServer = http.createServer((_req, res) => {
    trapHits += 1;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<title>Internal Trap</title>');
  });
  await new Promise((resolve) => trapServer.listen(0, '127.0.0.1', resolve));
  const trapPort = trapServer.address().port;

  try {
    const unsafeUrls = [
      'http://169.254.169.254/latest/meta-data/',
      `http://127.0.0.1:${trapPort}/internal`,
      'http://[::1]/secret',
      'http://localhost/admin',
    ];

    for (const badUrl of unsafeUrls) {
      const appFail = await api('/api/developer/apps', {
        method: 'POST',
        token,
        body: {
          name: 'Bad SSRF App',
          websiteUrl: badUrl,
          redirectUris: ['https://example.com/cb'],
          scopes: 'profile:read',
        },
      });
      assert.equal(appFail.status, 400, `Expected 400 for app websiteUrl ${badUrl}`);

      const agentWhFail = await api('/api/developer/ai-agents', {
        method: 'POST',
        token,
        body: { mode: 'webhook', webhookUrl: badUrl },
      });
      assert.equal(agentWhFail.status, 400, `Expected 400 for agent webhookUrl ${badUrl}`);

      const agentBaseFail = await api('/api/developer/ai-agents', {
        method: 'POST',
        token,
        body: { mode: 'llm', provider: 'custom', apiBaseUrl: badUrl },
      });
      assert.equal(agentBaseFail.status, 400, `Expected 400 for agent apiBaseUrl ${badUrl}`);

      const previewRes = await api(`/api/link-preview?url=${encodeURIComponent(badUrl)}`, { token });
      assert.equal(previewRes.status, 200);
      assert.equal(previewRes.data.preview, null, `Expected blocked preview for ${badUrl}`);

      const readerRes = await api(`/api/link-reader?url=${encodeURIComponent(badUrl)}`, { token });
      assert.equal(readerRes.status, 200);
      assert.equal(readerRes.data.article, null, `Expected blocked article for ${badUrl}`);
    }

    const xssRedirectFail = await api('/api/developer/apps', {
      method: 'POST',
      token,
      body: {
        name: 'XSS Redirect App',
        redirectUris: ['javascript:alert(1)'],
        scopes: 'profile:read',
      },
    });
    assert.equal(xssRedirectFail.status, 400);
    assert.equal(trapHits, 0, 'SSRF protection must block requests before touching localhost HTTP server');
  } finally {
    await new Promise((resolve) => trapServer.close(resolve));
  }
});

test('OAUTH 2.0: blocks invalid/unapproved scopes and enforces atomic single-use authorization codes and refresh token rotation', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const token = login.data.token;

  const appCreate = await api('/api/developer/apps', {
    method: 'POST',
    token,
    body: {
      name: 'Hardened OAuth App',
      websiteUrl: 'https://example.com',
      redirectUris: ['https://example.com/callback'],
      scopes: 'profile:read posts:read',
    },
  });
  assert.equal(appCreate.status, 201);
  const clientId = appCreate.data.app.client_id;
  const clientSecret = appCreate.data.client_secret;

  // Reject unsupported scope and unapproved scope escalation
  const badScope1 = await api('/api/oauth/approve', {
    method: 'POST',
    token,
    body: { client_id: clientId, redirect_uri: 'https://example.com/callback', scope: 'admin:all' },
  });
  assert.equal(badScope1.status, 400);

  const badScope2 = await api('/api/oauth/approve', {
    method: 'POST',
    token,
    body: { client_id: clientId, redirect_uri: 'https://example.com/callback', scope: 'posts:write' },
  });
  assert.equal(badScope2.status, 400);

  const verifier = 'secure_pkce_verifier_string_1234567890_abcdefg';
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const approveRes = await api('/api/oauth/approve', {
    method: 'POST',
    token,
    body: {
      client_id: clientId,
      redirect_uri: 'https://example.com/callback',
      scope: 'profile:read',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    },
  });
  assert.equal(approveRes.status, 200);
  const code = approveRes.data.code;

  // Concurrent code replay race: only 1 exchange may succeed
  const [ex1, ex2] = await Promise.all([
    api('/api/oauth/token', {
      method: 'POST',
      body: {
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: 'https://example.com/callback',
        code_verifier: verifier,
      },
    }),
    api('/api/oauth/token', {
      method: 'POST',
      body: {
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: 'https://example.com/callback',
        code_verifier: verifier,
      },
    }),
  ]);
  const exStatuses = [ex1.status, ex2.status].sort();
  assert.deepEqual(exStatuses, [200, 400]);

  const rt = (ex1.status === 200 ? ex1 : ex2).data.refresh_token;
  assert.ok(rt);

  // Concurrent refresh_token replay race: only 1 rotation may succeed
  const [rf1, rf2] = await Promise.all([
    api('/api/oauth/token', {
      method: 'POST',
      body: { grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: rt },
    }),
    api('/api/oauth/token', {
      method: 'POST',
      body: { grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: rt },
    }),
  ]);
  const rfStatuses = [rf1.status, rf2.status].sort();
  assert.deepEqual(rfStatuses, [200, 400]);
});

test('MEDIA & PAYWALL: blocks SVG emoji XSS, restricts subscriber-only media with signed capability tokens, and returns 404 after delete', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const token = login.data.token;
  const userId = login.data.user.id;
  await db.run("UPDATE users SET kyc_status = 'VERIFIED' WHERE id = ?", userId);

  const svgEmoji = await api('/api/emojis', {
    method: 'POST',
    token,
    body: {
      shortcode: 'xss_svg',
      imageUrl: `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')}`,
    },
  });
  assert.equal(svgEmoji.status, 400);

  const pngDataUrl = makeValidPngDataUrl(2400);
  const postRes = await api('/api/posts', {
    method: 'POST',
    token,
    body: {
      content: 'Paywalled Exclusive Asset',
      subscribersOnly: true,
      mediaItems: [{ type: 'image', url: pngDataUrl }],
    },
  });
  assert.equal(postRes.status, 201);
  const postId = postRes.data.id;

  // Unsigned direct media access must be rejected with 403
  const blockedUnauth = await fetch(`${baseUrl}/api/media/post/${postId}/0`);
  assert.equal(blockedUnauth.status, 403);

  const bystanderReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_bystander@boo.test',
      phone: '+2348011199944',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'Bystander',
      username: 'sec_bystander',
      city: 'Lagos',
      dob: '1995-03-10',
    },
  });
  assert.equal(bystanderReg.status, 201);
  const blockedBystander = await fetch(`${baseUrl}/api/media/post/${postId}/0`, {
    headers: { Authorization: `Bearer ${bystanderReg.data.token}` },
  });
  assert.equal(blockedBystander.status, 403);

  // Authorized author receives signed capability URL (?exp=...&sig=...) that streams with strict headers
  const authorPostRes = await api(`/api/posts/${postId}`, { token });
  assert.equal(authorPostRes.status, 200);
  const signedMediaUrl = authorPostRes.data.post.media_items?.[0]?.url || authorPostRes.data.post.media_url;
  assert.ok(signedMediaUrl.includes('exp=') && signedMediaUrl.includes('sig='), `Expected signed media URL, got ${signedMediaUrl}`);

  const mediaPath = new URL(signedMediaUrl).pathname + new URL(signedMediaUrl).search;
  const okMedia = await fetch(`${baseUrl}${mediaPath}`);
  assert.equal(okMedia.status, 200);
  assert.equal(okMedia.headers.get('x-content-type-options'), 'nosniff');
  assert.ok((okMedia.headers.get('content-security-policy') || '').includes('sandbox'));

  // Deleting post immediately turns media access into 404 even with valid capability signature
  await db.run('UPDATE posts SET is_deleted = 1, deleted_at = ? WHERE id = ?', new Date().toISOString(), postId);
  const afterDelete = await fetch(`${baseUrl}${mediaPath}`);
  assert.equal(afterDelete.status, 404);
});

test('ESCROW & DM CRYPTO: atomic escrow blocks double-release race and DMs store AES-256-GCM ciphertext at rest', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_user1@boo.test', password: 'StrongPassword2026!' },
  });
  const payerToken = login.data.token;
  const payerId = login.data.user.id;

  const sellerReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_seller@boo.test',
      phone: '+2348011199955',
      password: 'StrongPassword2026!',
      role: 'provider',
      displayAlias: 'SecSeller',
      username: 'sec_seller',
      city: 'Lagos',
      dob: '1991-06-15',
    },
  });
  assert.equal(sellerReg.status, 201);
  const recipientId = sellerReg.data.user.id;

  await db.run(
    'INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, updated_at) VALUES (?, 50000, 0, ?) ON CONFLICT(user_id) DO UPDATE SET available_balance_ngn = 50000',
    payerId,
    new Date().toISOString()
  );

  const transfer = await api('/api/wallet/transfer', {
    method: 'POST',
    token: payerToken,
    body: { recipientId, amountNgn: 10000, mode: 'ESCROW', note: 'Concurrent release race test' },
  });
  assert.equal(transfer.status, 201);
  const escrowId = transfer.data.escrow.id;

  // Concurrent double-release must release only ONCE and credit recipient exactly ₦10,000
  const [rel1, rel2] = await Promise.all([
    api(`/api/escrow/${escrowId}/release`, { method: 'POST', token: payerToken }),
    api(`/api/escrow/${escrowId}/release`, { method: 'POST', token: payerToken }),
  ]);
  const relStatuses = [rel1.status, rel2.status].sort();
  assert.deepEqual(relStatuses, [200, 400]);

  const sellerWallet = await db.get('SELECT available_balance_ngn, pending_balance_ngn FROM wallets WHERE user_id = ?', recipientId);
  assert.equal(sellerWallet.available_balance_ngn, 10000);
  assert.equal(sellerWallet.pending_balance_ngn, 0);

  // DM encryption at rest
  const secretText = 'Confidential safety handoff code 7742';
  const sendDm = await api(`/api/messages/${recipientId}`, {
    method: 'POST',
    token: payerToken,
    body: { body: secretText, mediaType: 'text' },
  });
  assert.equal(sendDm.status, 201);

  const rawRow = await db.get(
    'SELECT body FROM messages WHERE sender_id = ? AND recipient_id = ? ORDER BY created_at DESC LIMIT 1',
    payerId,
    recipientId
  );
  assert.ok(
    rawRow.body.startsWith('enc:v2:') || rawRow.body.startsWith('enc:v1:'),
    `Expected AES-GCM enc:v2: ciphertext at rest, got ${rawRow.body}`
  );
  assert.ok(!rawRow.body.includes(secretText));

  const threadRes = await api(`/api/messages/${recipientId}`, { token: payerToken });
  assert.equal(threadRes.status, 200);
  assert.ok(threadRes.data.messages.some((m) => m.body === secretText));
});

test('ADMIN & CONTROL PLANE: owner-only role grants, immediate session revocation, header-only DM audit, no-store headers, and prototype-pollution blocking', async () => {
  const victimReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_victim@boo.test',
      phone: '+2348011199966',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'SecVictim',
      username: 'sec_victim',
      city: 'Lagos',
      dob: '1996-01-20',
    },
  });
  assert.equal(victimReg.status, 201);
  const victimToken = victimReg.data.token;
  const victimId = victimReg.data.user.id;

  const nonOwnerReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_staff_admin@boo.test',
      phone: '+2348011199977',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'StaffAdmin',
      username: 'sec_staff_admin',
      city: 'Lagos',
      dob: '1990-02-11',
    },
  });
  assert.equal(nonOwnerReg.status, 201);
  await db.run("UPDATE users SET role = 'admin' WHERE id = ?", nonOwnerReg.data.user.id);
  const nonOwnerLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'sec_staff_admin@boo.test', password: 'StrongPassword2026!' },
  });
  const staffToken = nonOwnerLogin.data.token;

  // Admin endpoints must return Cache-Control: no-store
  const overviewRes = await api('/api/admin/stats', { token: staffToken });
  assert.equal(overviewRes.status, 200);
  assert.ok((overviewRes.headers.get('cache-control') || '').toLowerCase().includes('no-store'));

  // Query-string passphrase on DM audit endpoint must return 400
  const qsAuditFail = await api('/api/admin/messages?passphrase=leak-in-url', { token: staffToken });
  assert.equal(qsAuditFail.status, 400);

  // Header-based DM audit succeeds and records ADMIN_DM_DECRYPT_AUDIT telemetry
  const hdrAuditOk = await api('/api/admin/messages?limit=10', {
    token: staffToken,
    headers: { 'X-Boo-Audit-Passphrase': 'audit-header-passphrase' },
  });
  assert.equal(hdrAuditOk.status, 200);
  const auditEv = await db.get(
    "SELECT * FROM security_events WHERE event_type = 'ADMIN_DM_DECRYPT_AUDIT' AND user_id = ?",
    nonOwnerReg.data.user.id
  );
  assert.ok(auditEv);

  // Non-owner admin cannot grant role = 'admin' (403)
  const escalateBlocked = await api(`/api/admin/users/${victimId}`, {
    method: 'PATCH',
    token: staffToken,
    body: { role: 'admin' },
  });
  assert.equal(escalateBlocked.status, 403);

  // Delete victim via admin: active victim session must immediately fail with 401
  const meBefore = await api('/api/auth/me', { token: victimToken });
  assert.equal(meBefore.status, 200);

  const delVictim = await api(`/api/admin/users/${victimId}`, {
    method: 'DELETE',
    token: staffToken,
  });
  assert.equal(delVictim.status, 200);

  const meAfterDelete = await api('/api/auth/me', { token: victimToken });
  assert.equal(meAfterDelete.status, 401);

  // Prototype-pollution variation keys in control experiments must be rejected with 400
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO control_experiments (id, experiment_key, name, flag_key, variations_json, status, exposures_json, created_by, created_at)
     VALUES (?, 'sec-test-exp', 'Sec Exp', 'none', '[]', 'running', '{}', 'sec', ?)`,
    crypto.randomUUID(),
    now
  );
  const protoAttempt = await api('/api/control/experiments/sec-test-exp/track', {
    method: 'POST',
    body: { variation: '__proto__' },
  });
  assert.equal(protoAttempt.status, 400);
});

test('REMEDIATION 1: mandatory production secrets fail-fast and DM key rotation preserves legacy messages', async () => {
  assert.throws(() => {
    execFileSync(
      process.execPath,
      ['-e', "import('./utils/crypto.js')"],
      {
        cwd: new URL('..', import.meta.url),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          BOO_TOKEN_SECRET: 'too-short',
          BOO_KYC_PEPPER: 'test-prod-kyc-pepper-at-least-32-chars-0123456789',
          BOO_DM_KEY: 'test-prod-dm-key-v2-at-least-32-chars-0123456789',
        },
        stdio: 'pipe',
      }
    );
  });

  // Key-versioned DM encryption (v2) & legacy v1 / previous-key decryption + rotation
  const ctV2 = encryptMessage('Secret DM payload');
  assert.ok(ctV2.startsWith('enc:v2:'));
  assert.equal(decryptMessage(ctV2), 'Secret DM payload');

  // Encrypt with legacy v1 format using BOO_DM_KEY_PREVIOUS (sha256-derived key + base64url parts)
  const prevKey = crypto.createHash('sha256').update(process.env.BOO_DM_KEY_PREVIOUS).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', prevKey, iv);
  const encLegacy = Buffer.concat([cipher.update('Legacy v1 DM', 'utf8'), cipher.final()]);
  const legacyToken = `enc:v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${encLegacy.toString('base64url')}`;
  assert.equal(decryptMessage(legacyToken), 'Legacy v1 DM');
  const rotated = rotateEncryptedMessage(legacyToken);
  assert.ok(rotated.startsWith('enc:v2:'));
  assert.equal(decryptMessage(rotated), 'Legacy v1 DM');
});

test('REMEDIATION 2: hardcoded admin email fallback removed and profile/registration role escalation blocked', async () => {
  const regHardcoded = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'fortunedomination@gmail.com',
      phone: '+2348088811122',
      password: 'StrongPassword2026!',
      role: 'admin',
      displayAlias: 'NotAdmin',
      username: 'not_admin_tst',
      city: 'Lagos',
      dob: '1994-04-12',
    },
  });
  // Register schema rejects role: 'admin'
  assert.equal(regHardcoded.status, 400);

  const regClient = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'fortunedomination@gmail.com',
      phone: '+2348088811122',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'NormalUser',
      username: 'normal_adm_tst',
      city: 'Lagos',
      dob: '1994-04-12',
    },
  });
  assert.equal(regClient.status, 201);
  assert.equal(regClient.data.user.role, 'client');

  // Must NOT gain admin access without explicit DB role='admin'
  const adminRes = await api('/api/admin/stats', { token: regClient.data.token });
  assert.equal(adminRes.status, 403);
  const controlRes = await api('/api/admin/control/overview', { token: regClient.data.token });
  assert.equal(controlRes.status, 403);

  // Profile update cannot escalate role
  await api('/api/profile', {
    method: 'PATCH',
    token: regClient.data.token,
    body: { role: 'admin', bio: 'Attempt escalation' },
  });
  const afterPatch = await api('/api/admin/stats', { token: regClient.data.token });
  assert.equal(afterPatch.status, 403);
});

test('REMEDIATION 3: concurrent refresh-token rotation race allows at most 1 winner and revokes family on reuse', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_race_refresh@boo.test',
      phone: '+2348088811133',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'RaceRefresh',
      username: 'race_ref_usr',
      city: 'Lagos',
      dob: '1994-04-12',
    },
  });
  assert.equal(reg.status, 201);

  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      api('/api/auth/refresh', {
        method: 'POST',
        body: { refreshToken: reg.data.refreshToken },
      })
    )
  );
  const successes = results.filter((r) => r.status === 200);
  const failures = results.filter((r) => r.status === 401);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 4);
});

test('REMEDIATION 4: concurrent wallet withdraw & subscription double-spend races are blocked atomically', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'sec_wallet_race@boo.test',
      phone: '+2348088811144',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'WalletRace',
      username: 'wallet_rac_usr',
      city: 'Lagos',
      dob: '1994-04-12',
    },
  });
  assert.equal(reg.status, 201);
  const userId = reg.data.user.id;
  const token = reg.data.token;

  // Seed wallet with exactly ₦2,500
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, bank_name, account_last4, account_name, updated_at)
     VALUES (?, 2500, 0, '', '', '', ?)`,
    userId,
    now
  );

  // Fire 5 concurrent ₦2,000 withdrawals -> at most 1 may succeed!
  const withdrawRaces = await Promise.all(
    Array.from({ length: 5 }, () =>
      api('/api/wallet/withdraw', {
        method: 'POST',
        token,
        body: {
          amountNgn: 2000,
          bankName: 'GTBank',
          accountNumber: '0123456789',
          accountName: 'Wallet Race',
        },
      })
    )
  );
  const wSuccess = withdrawRaces.filter((r) => r.status === 201);
  assert.equal(wSuccess.length, 1);

  const walletAfterWithdraw = await db.get('SELECT available_balance_ngn FROM wallets WHERE user_id = ?', userId);
  assert.equal(walletAfterWithdraw.available_balance_ngn, 500);

  // Idempotency-Key deduplicates repeated requests cleanly
  const targetCreator = await db.get(
    "SELECT id, subscription_price_ngn FROM users WHERE id != ? AND role = 'provider' LIMIT 1",
    userId
  );
  assert.ok(targetCreator);
  const subPrice = Math.max(500, Math.round(Number(targetCreator.subscription_price_ngn || 5000)));
  await db.run('UPDATE wallets SET available_balance_ngn = 10000 WHERE user_id = ?', userId);
  const idempKey = `sub-key-${Date.now()}`;
  const sub1 = await api(`/api/users/${targetCreator.id}/subscribe`, {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': idempKey },
  });
  const sub2 = await api(`/api/users/${targetCreator.id}/subscribe`, {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': idempKey },
  });
  assert.equal(sub1.status, 200);
  assert.equal(sub2.status, 200);
  const walletAfterSub = await db.get('SELECT available_balance_ngn FROM wallets WHERE user_id = ?', userId);
  assert.equal(walletAfterSub.available_balance_ngn, 10000 - subPrice);
});

test('REMEDIATION 6: requireAuth fails closed with 503 when session DB lookup errors', async () => {
  const brokenDb = {
    get: async () => {
      throw new Error('Simulated DB outage');
    },
    all: async () => [],
    run: async () => ({ changes: 0 }),
  };
  const brokenApp = createApp(brokenDb, { isProduction: true });
  let brokenServer;
  let brokenUrl;
  await new Promise((resolve) => {
    brokenServer = http.createServer(brokenApp);
    brokenServer.listen(0, '127.0.0.1', () => {
      brokenUrl = `http://127.0.0.1:${brokenServer.address().port}`;
      resolve();
    });
  });
  try {
    const token = signToken({ sub: 'user-test', role: 'client', jti: 'jti-test' }, 300);
    const res = await fetch(`${brokenUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 503);
  } finally {
    await new Promise((resolve) => brokenServer.close(resolve));
  }
});

