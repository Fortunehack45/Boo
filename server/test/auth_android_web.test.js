import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';

let db;
let server;
let baseUrl;

test.before(async () => {
  db = createDatabase(':memory:');
  await seedDemoData(db);
  const app = createApp(db, { isProduction: true });
  await new Promise((resolve) => {
    server = http.createServer(app);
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

async function api(urlPath, { method = 'GET', token, body, headers = {}, cookie = '' } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, data, headers: res.headers, setCookies };
}

function mergeCookies(existingCookie, setCookies) {
  const jar = new Map();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k) jar.set(k, rest.join('='));
    }
  }
  for (const sc of setCookies || []) {
    const [kv, ...attrs] = sc.split(';');
    const [k, ...rest] = kv.trim().split('=');
    const maxAgeAttr = attrs.find((a) => a.trim().toLowerCase().startsWith('max-age='));
    const maxAge = maxAgeAttr ? Number(maxAgeAttr.split('=')[1]) : null;
    if (maxAge === 0) {
      jar.delete(k);
    } else if (k) {
      jar.set(k, rest.join('='));
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

test('ANDROID: login and refresh isolate from web cookies and rotate tokens cleanly', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: {
      email: 'android_a@boo.test',
      phone: '+2348022233344',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'AndroidUserA',
      username: 'android_user_a',
      city: 'Lagos',
      dob: '1995-05-15',
    },
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.token);
  assert.ok(reg.data.refreshToken);
  assert.equal(reg.setCookies.length, 0, 'Android register should not set web cookies');

  // Refresh using body refreshToken
  const ref1 = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: reg.data.refreshToken, accountUserId: reg.data.user.id, setActive: true },
  });
  assert.equal(ref1.status, 200);
  assert.ok(ref1.data.token);
  assert.ok(ref1.data.refreshToken);
  assert.notEqual(ref1.data.refreshToken, reg.data.refreshToken);
  assert.equal(ref1.data.user.id, reg.data.user.id);
  assert.equal(ref1.setCookies.length, 0, 'Android refresh should not set web cookies');

  // Android refresh must NOT fall back to web cookies if refreshToken is omitted
  const missingBody = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    cookie: `boo_rt=${encodeURIComponent(ref1.data.refreshToken)}`,
    body: { setActive: true },
  });
  assert.equal(missingBody.status, 401);
  assert.equal(missingBody.data.code, 'REFRESH_TOKEN_MISSING');
});

test('ANDROID MULTI-ACCOUNT: switching A -> B -> A works independently and rejects account mismatch without rotating', async () => {
  const loginA = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { email: 'android_a@boo.test', password: 'StrongPassword2026!' },
  });
  assert.equal(loginA.status, 200);

  const regB = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: {
      email: 'android_b@boo.test',
      phone: '+2348022233355',
      password: 'StrongPassword2026!',
      role: 'client',
      displayAlias: 'AndroidUserB',
      username: 'android_user_b',
      city: 'Abuja',
      dob: '1996-06-20',
    },
  });
  assert.equal(regB.status, 201);

  const userA = loginA.data.user;
  const userB = regB.data.user;
  let rtA = loginA.data.refreshToken;
  let rtB = regB.data.refreshToken;

  // Mismatch guard: passing Account A's token while requesting Account B must fail WITHOUT rotating rtA
  const mismatch = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: rtA, accountUserId: userB.id, setActive: true },
  });
  assert.equal(mismatch.status, 401);
  assert.equal(mismatch.data.code, 'ACCOUNT_MISMATCH');

  // rtA must still be valid!
  const switchToA = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: rtA, accountUserId: userA.id, setActive: true },
  });
  assert.equal(switchToA.status, 200);
  assert.equal(switchToA.data.user.id, userA.id);
  rtA = switchToA.data.refreshToken;

  // Switch to B
  const switchToB = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: rtB, accountUserId: userB.id, setActive: true },
  });
  assert.equal(switchToB.status, 200);
  assert.equal(switchToB.data.user.id, userB.id);
  rtB = switchToB.data.refreshToken;

  // Switch back to A again
  const switchBackA = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: rtA, accountUserId: userA.id, setActive: true },
  });
  assert.equal(switchBackA.status, 200);
  assert.equal(switchBackA.data.user.id, userA.id);
});

test('ANDROID NOTIFICATION SESSION: notify-session rotates independently without revoking foreground session', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { email: 'android_a@boo.test', password: 'StrongPassword2026!' },
  });
  assert.equal(login.status, 200);
  const fgAccess = login.data.token;
  const fgRefresh = login.data.refreshToken;

  // Provision dedicated notification session
  const notifyProv = await api('/api/auth/notify-session', {
    method: 'POST',
    token: fgAccess,
    headers: { 'X-Boo-Platform': 'android' },
    body: {},
  });
  assert.equal(notifyProv.status, 200);
  assert.ok(notifyProv.data.refreshToken);
  assert.notEqual(notifyProv.data.refreshToken, fgRefresh);

  // Rotate notification session with setActive: false
  const notifyRot = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: notifyProv.data.refreshToken, setActive: false },
  });
  assert.equal(notifyRot.status, 200);

  // Even if notification token reuse occurs, foreground session family must remain valid!
  const notifyReuse = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: notifyProv.data.refreshToken, setActive: false },
  });
  assert.equal(notifyReuse.status, 401);

  const fgStillWorks = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'android' },
    body: { refreshToken: fgRefresh, setActive: true },
  });
  assert.equal(fgStillWorks.status, 200);
  assert.ok(fgStillWorks.data.token);
});

test('WEB REGRESSION: HttpOnly cookie login, refresh, multi-account vault switch, and logout work', async () => {
  let cookieJar = '';

  const loginA = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'web' },
    body: { email: 'android_a@boo.test', password: 'StrongPassword2026!' },
  });
  assert.equal(loginA.status, 200);
  assert.ok(loginA.setCookies.length > 0, 'Web login must set HttpOnly refresh & vault cookies');
  cookieJar = mergeCookies(cookieJar, loginA.setCookies);

  const loginB = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'web' },
    cookie: cookieJar,
    body: { email: 'android_b@boo.test', password: 'StrongPassword2026!' },
  });
  assert.equal(loginB.status, 200);
  cookieJar = mergeCookies(cookieJar, loginB.setCookies);

  // Cookie-based active refresh (restores B)
  const webRestore = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'web' },
    cookie: cookieJar,
    body: { setActive: true },
  });
  assert.equal(webRestore.status, 200);
  assert.equal(webRestore.data.user.id, loginB.data.user.id);
  cookieJar = mergeCookies(cookieJar, webRestore.setCookies);

  // Vault cookie switch back to A
  const webSwitchA = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'web' },
    cookie: cookieJar,
    body: { accountUserId: loginA.data.user.id, setActive: true },
  });
  assert.equal(webSwitchA.status, 200);
  assert.equal(webSwitchA.data.user.id, loginA.data.user.id);
  cookieJar = mergeCookies(cookieJar, webSwitchA.setCookies);

  // Web logout
  const webLogout = await api('/api/auth/logout', {
    method: 'POST',
    token: webSwitchA.data.token,
    headers: { 'X-Boo-Platform': 'web' },
    cookie: cookieJar,
    body: { accountUserId: loginA.data.user.id },
  });
  assert.equal(webLogout.status, 200);
  cookieJar = mergeCookies(cookieJar, webLogout.setCookies);

  // Active refresh cookie should now be cleared
  const afterLogout = await api('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Boo-Platform': 'web' },
    cookie: cookieJar,
    body: { setActive: true },
  });
  assert.equal(afterLogout.status, 401);
});
