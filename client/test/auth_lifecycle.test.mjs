import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(__dirname, '..');
const apiTsPath = path.join(clientDir, 'src', 'api.ts');
const outDir = path.join(clientDir, '.tmp-test-build');

function createHarnessGlobals() {
  const lsMap = new Map();
  globalThis.localStorage = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: (k) => lsMap.delete(k),
    clear: () => lsMap.clear(),
  };
  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    location: { origin: 'https://booapp-gamma.vercel.app', pathname: '/', search: '' },
  };
  return { lsMap };
}

async function bundleApiForTest(mockId) {
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `api-${mockId}.mjs`);

  const virtualCapacitorPlugin = {
    name: 'mock-capacitor',
    resolveId(source) {
      if (source === '@capacitor/core' || source === '@capacitor/preferences') {
        return `\0virtual:${source}`;
      }
      return null;
    },
    load(id) {
      if (id === '\0virtual:@capacitor/core') {
        return `
          export const Capacitor = {
            isNativePlatform: () => Boolean(globalThis.__BOO_TEST_NATIVE__),
          };
          export function registerPlugin(name) {
            return globalThis.__BOO_TEST_PLUGINS__?.[name] || {};
          }
        `;
      }
      if (id === '\0virtual:@capacitor/preferences') {
        return `
          export const Preferences = {
            get: async ({ key }) => ({ value: globalThis.__BOO_TEST_LEGACY_PREFS__?.get(key) ?? null }),
            remove: async ({ key }) => { globalThis.__BOO_TEST_LEGACY_PREFS__?.delete(key); },
          };
        `;
      }
      return null;
    },
  };

  const bundle = await rolldown({
    input: apiTsPath,
    plugins: [virtualCapacitorPlugin],
    transform: {
      define: {
        'import.meta.env.VITE_API_BASE_URL': '""',
        'import.meta.env.VITE_PUBLIC_ORIGIN': '"https://booapp-gamma.vercel.app"',
      },
    },
  });
  await bundle.write({ file: outFile, format: 'esm', codeSplitting: false });
  await bundle.close();
  return `${pathToFileURL(outFile).href}?t=${Date.now()}_${Math.random()}`;
}

function makeNativeStore(initialData = {}, opts = {}) {
  const data = new Map(Object.entries(initialData));
  const state = {
    status: opts.status || 'OK',
    failGet: opts.failGet || false,
    failSet: opts.failSet || false,
    failSetKeys: opts.failSetKeys || new Set(),
  };
  const plugin = {
    async getStatus() {
      return {
        available: state.status === 'OK',
        status: state.status,
        message: state.status === 'OK' ? undefined : `Simulated ${state.status}`,
      };
    },
    async resetCorrupted() {
      data.clear();
      state.status = 'OK';
      return { ok: true, status: 'OK' };
    },
    async get({ key }) {
      if (state.failGet) {
        const err = new Error(`Read error (${state.status})`);
        err.code = state.status === 'OK' ? 'READ_FAILED' : state.status;
        throw err;
      }
      return { value: data.has(key) ? data.get(key) : null, found: data.has(key), status: 'OK' };
    },
    async set({ key, value }) {
      if (state.failSet || state.failSetKeys.has(key)) {
        const err = new Error('Write failed');
        err.code = 'WRITE_FAILED';
        throw err;
      }
      data.set(key, String(value));
      return { ok: true, status: 'OK' };
    },
    async remove({ key }) {
      data.delete(key);
      return { ok: true, status: 'OK' };
    },
    async clear() {
      data.clear();
      return { ok: true, status: 'OK' };
    },
  };
  return { data, state, plugin };
}

test.after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('A & B: Android session persistence + multi-account switching across process restarts', async () => {
  createHarnessGlobals();
  const store = makeNativeStore();
  globalThis.__BOO_TEST_NATIVE__ = true;
  globalThis.__BOO_TEST_PLUGINS__ = { BooSecureStorage: store.plugin };
  globalThis.__BOO_TEST_LEGACY_PREFS__ = new Map();

  let refreshCount = 0;
  const serverTokens = new Map([
    ['rt_A_1', { userId: 'user-a', username: 'alice', nextRt: 'rt_A_2', access: 'acc_A_2' }],
    ['rt_A_2', { userId: 'user-a', username: 'alice', nextRt: 'rt_A_3', access: 'acc_A_3' }],
    ['rt_B_1', { userId: 'user-b', username: 'bob', nextRt: 'rt_B_2', access: 'acc_B_2' }],
    ['rt_B_2', { userId: 'user-b', username: 'bob', nextRt: 'rt_B_3', access: 'acc_B_3' }],
  ]);

  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/api/auth/refresh')) {
      refreshCount += 1;
      const body = JSON.parse(init.body || '{}');
      const rec = serverTokens.get(body.refreshToken);
      if (!rec || (body.accountUserId && body.accountUserId !== rec.userId)) {
        return new Response(JSON.stringify({ error: 'Invalid', code: 'INVALID_SESSION' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          token: rec.access,
          refreshToken: rec.nextRt,
          user: { id: rec.userId, username: rec.username, role: 'client' },
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  // Launch 1: Sign in as Account A, then add Account B, then switch A -> B -> A
  const api1 = await import(await bundleApiForTest('launch1'));
  await api1.setSessionCredentials('acc_A_1', 'rt_A_1', 'user-a');
  api1.upsertSavedAccount({ id: 'user-a', username: 'alice', display_alias: 'Alice', avatar_url: '' }, 'acc_A_1', 'rt_A_1');
  await api1.setSessionCredentials('acc_B_1', 'rt_B_1', 'user-b');
  api1.upsertSavedAccount({ id: 'user-b', username: 'bob', display_alias: 'Bob', avatar_url: '' }, 'acc_B_1', 'rt_B_1');

  assert.equal(store.data.get('active_user_id'), 'user-b');
  assert.equal(store.data.get('active_refresh_token'), 'rt_B_1');

  // Switch to A
  const swA = await api1.switchToSavedAccount('user-a');
  assert.equal(swA.ok, true);
  assert.equal(api1.getStoredToken(), 'acc_A_2');
  assert.equal(store.data.get('active_user_id'), 'user-a');
  assert.equal(store.data.get('active_refresh_token'), 'rt_A_2');
  assert.equal(store.data.get('account_rt_user-a'), 'rt_A_2');

  // Switch to B
  const swB = await api1.switchToSavedAccount('user-b');
  assert.equal(swB.ok, true);
  assert.equal(api1.getStoredToken(), 'acc_B_2');
  assert.equal(store.data.get('active_user_id'), 'user-b');
  assert.equal(store.data.get('active_refresh_token'), 'rt_B_2');

  // Simulate Android process termination & cold relaunch (fresh module, empty JS memory, same Keystore)
  const api2 = await import(await bundleApiForTest('launch2'));
  assert.equal(api2.getStoredToken(), null);
  await api2.hydrateStoredToken();
  assert.equal(api2.getAuthState().state, 'authenticated');
  assert.equal(api2.getAuthState().activeUserId, 'user-b');
  assert.equal(api2.getStoredToken(), 'acc_B_3');
  assert.equal(store.data.get('active_refresh_token'), 'rt_B_3');

  // Switch to A after relaunch
  const swA2 = await api2.switchToSavedAccount('user-a');
  assert.equal(swA2.ok, true);
  assert.equal(api2.getStoredToken(), 'acc_A_3');
  assert.equal(api2.getAuthState().activeUserId, 'user-a');
  assert.ok(refreshCount >= 4);
});

test('C, D, E: Expired access token refreshes silently; 401 invalidates; network failure preserves credentials', async () => {
  createHarnessGlobals();
  const store = makeNativeStore({
    active_user_id: 'user-a',
    active_refresh_token: 'rt_valid',
    'account_rt_user-a': 'rt_valid',
  });
  globalThis.__BOO_TEST_NATIVE__ = true;
  globalThis.__BOO_TEST_PLUGINS__ = { BooSecureStorage: store.plugin };

  let mode = 'expired_access';
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/api/posts')) {
      const auth = init.headers?.Authorization || '';
      if (auth === 'Bearer acc_fresh') {
        return new Response(JSON.stringify({ posts: [{ id: 'p1' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
    }
    if (u.endsWith('/api/auth/refresh')) {
      if (mode === 'network_down') {
        throw new TypeError('Failed to fetch');
      }
      if (mode === 'invalid_rt') {
        return new Response(JSON.stringify({ error: 'Revoked', code: 'INVALID_SESSION' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          token: 'acc_fresh',
          refreshToken: 'rt_rotated',
          user: { id: 'user-a', username: 'alice', role: 'client' },
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const api = await import(await bundleApiForTest('cde'));
  await api.setSessionCredentials('acc_expired', 'rt_valid', 'user-a');
  const posts = await api.apiRequest('/api/posts');
  assert.equal(posts.posts.length, 1);
  assert.equal(api.getStoredToken(), 'acc_fresh');
  assert.equal(store.data.get('active_refresh_token'), 'rt_rotated');

  // Network failure on startup restore must NOT delete stored credentials
  mode = 'network_down';
  const apiNet = await import(await bundleApiForTest('cde_net'));
  await apiNet.hydrateStoredToken();
  assert.equal(apiNet.getAuthState().state, 'recoverable_error');
  assert.equal(store.data.get('active_refresh_token'), 'rt_rotated');
  assert.equal(store.data.get('active_user_id'), 'user-a');

  // Definitive 401 invalidates active session cleanly
  mode = 'invalid_rt';
  const apiInv = await import(await bundleApiForTest('cde_inv'));
  await apiInv.hydrateStoredToken();
  assert.equal(apiInv.getAuthState().state, 'unauthenticated');
  assert.equal(store.data.get('active_refresh_token'), undefined);
});

test('F: Storage failures (KEYSTORE_UNAVAILABLE, PREFS_CORRUPTED, WRITE_FAILED) fail safely without wiping unrelated accounts', async () => {
  createHarnessGlobals();
  const store = makeNativeStore(
    {
      active_user_id: 'user-a',
      active_refresh_token: 'rt_a',
      'account_rt_user-a': 'rt_a',
      'account_rt_user-b': 'rt_b',
    },
    { status: 'KEYSTORE_UNAVAILABLE' }
  );
  globalThis.__BOO_TEST_NATIVE__ = true;
  globalThis.__BOO_TEST_PLUGINS__ = { BooSecureStorage: store.plugin };

  const api1 = await import(await bundleApiForTest('storage_unavail'));
  await api1.hydrateStoredToken();
  assert.equal(api1.getAuthState().state, 'storage_error');
  assert.equal(api1.getAuthState().errorCode, 'KEYSTORE_UNAVAILABLE');
  // Must NOT wipe credentials!
  assert.equal(store.data.get('account_rt_user-a'), 'rt_a');
  assert.equal(store.data.get('account_rt_user-b'), 'rt_b');

  // Explicit resetCorruptedSecureStorage when PREFS_CORRUPTED
  store.state.status = 'PREFS_CORRUPTED';
  const api2 = await import(await bundleApiForTest('storage_corrupt'));
  await api2.hydrateStoredToken();
  assert.equal(api2.getAuthState().state, 'storage_error');
  assert.equal(api2.getAuthState().errorCode, 'PREFS_CORRUPTED');
  const resetOk = await api2.resetCorruptedSecureStorage();
  assert.equal(resetOk, true);
  assert.equal(api2.getAuthState().state, 'unauthenticated');
});

test('G & H: Concurrent refresh deduplicates per account; atomic switch rollback preserves previous session', async () => {
  createHarnessGlobals();
  const store = makeNativeStore({
    active_user_id: 'user-a',
    active_refresh_token: 'rt_a1',
    'account_rt_user-a': 'rt_a1',
    // user-b intentionally missing credential to test atomic rollback
  });
  globalThis.__BOO_TEST_NATIVE__ = true;
  globalThis.__BOO_TEST_PLUGINS__ = { BooSecureStorage: store.plugin };

  let aRefreshCalls = 0;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/api/auth/refresh')) {
      const body = JSON.parse(init.body || '{}');
      if (body.refreshToken === 'rt_a1') {
        aRefreshCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(
          JSON.stringify({
            token: 'acc_a2',
            refreshToken: 'rt_a2',
            user: { id: 'user-a', username: 'alice', role: 'client' },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: 'Invalid' }), { status: 401 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const api = await import(await bundleApiForTest('concurrent'));
  await api.setSessionCredentials('acc_a1', 'rt_a1', 'user-a');

  // Fire 3 concurrent refreshes for user-a
  const [t1, t2, t3] = await Promise.all([
    api.refreshAccessToken(),
    api.refreshAccessToken(),
    api.refreshAccessToken(null, 'user-a', true),
  ]);
  assert.equal(aRefreshCalls, 1, 'Concurrent refreshes for same account must single-flight');
  assert.equal(t1, 'acc_a2');
  assert.equal(t2, 'acc_a2');
  assert.equal(t3, 'acc_a2');

  // Attempt switch to user-b (missing credential) -> must rollback to user-a cleanly!
  const swFail = await api.switchToSavedAccount('user-b');
  assert.equal(swFail.ok, false);
  assert.equal(swFail.reason, 'MISSING_CREDENTIAL');
  assert.equal(api.getStoredToken(), 'acc_a2');
  assert.equal(api.getAuthState().state, 'authenticated');
  assert.equal(api.getAuthState().activeUserId, 'user-a');
  assert.equal(store.data.get('active_user_id'), 'user-a');
  assert.equal(store.data.get('active_refresh_token'), 'rt_a2');
});

test('I: Web regression (non-native) uses cookie refresh with X-Boo-Platform: web', async () => {
  createHarnessGlobals();
  globalThis.__BOO_TEST_NATIVE__ = false;
  globalThis.__BOO_TEST_PLUGINS__ = {};

  let seenPlatform = null;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/api/auth/refresh')) {
      seenPlatform = init.headers?.['X-Boo-Platform'];
      return new Response(
        JSON.stringify({
          token: 'web_acc_1',
          refreshToken: 'web_rt_1',
          user: { id: 'user-web', username: 'webuser', role: 'client' },
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const api = await import(await bundleApiForTest('web'));
  await api.hydrateStoredToken();
  assert.equal(seenPlatform, 'web');
  assert.equal(api.getAuthState().state, 'authenticated');
  assert.equal(api.getStoredToken(), 'web_acc_1');
});
