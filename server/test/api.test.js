import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';

let server;
let baseUrl;
let db;

test.before(async () => {
  db = createDatabase(':memory:');
  seedDemoData(db);
  const app = createApp(db, { clientBaseUrl: 'http://localhost:5173' });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('rejects underage (<18) registration strictly', async () => {
  const { status, data } = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'minor@example.com',
      phone: '+2348039998877',
      password: 'Password123!',
      role: 'client',
      displayAlias: 'Underage',
      city: 'Lagos',
      dob: '2012-05-01',
    },
  });
  assert.equal(status, 403);
  assert.match(data.error, /18\+/);
});

test('registers adult user and performs privacy-minimized NIN KYC without storing plaintext NIN', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'ngozi@example.com',
      phone: '+2348035556677',
      password: 'Password123!',
      role: 'provider',
      displayAlias: 'Ngozi M.',
      city: 'Abuja',
      dob: '1996-06-15',
      safePin: '2468',
      duressPin: '9110',
    },
  });
  assert.equal(reg.status, 201);
  const token = reg.data.token;

  const rawNin = '55443322119';
  const kyc = await api('/api/kyc/submit', {
    method: 'POST',
    token,
    body: {
      documentType: 'NIN',
      documentNumber: rawNin,
      selfieLivenessConfirmed: true,
      consentNdpa: true,
      sandboxAutoApprove: true,
    },
  });
  assert.equal(kyc.status, 201);
  assert.equal(kyc.data.kyc_status, 'VERIFIED');
  assert.equal(kyc.data.kyc.document_last4, '2119');

  // Verify raw NIN is nowhere in kyc_submissions
  const row = db.prepare('SELECT * FROM kyc_submissions WHERE id = ?').get(kyc.data.kyc.id);
  assert.ok(row.document_hash && row.document_hash !== rawNin);
  assert.equal(JSON.stringify(row).includes(rawNin), false);
});

test('full safety lifecycle: login, appointment check-in, live GPS ping, public tracking, and silent duress PIN', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  // Check in to seeded confirmed appointment
  const checkin = await api('/api/appointments/appt-demo-001/checkin', {
    method: 'POST',
    token,
    body: { lat: 6.4281, lng: 3.4219, accuracy: 12, batteryPct: 91, source: 'GPS' },
  });
  assert.equal(checkin.status, 200);
  assert.equal(checkin.data.status, 'CHECKED_IN');
  assert.ok(checkin.data.share_token);
  assert.ok(checkin.data.dispatched.length >= 2);

  // Send a live GPS ping
  const ping = await api('/api/appointments/appt-demo-001/location', {
    method: 'POST',
    token,
    body: { lat: 6.4295, lng: 3.4231, accuracy: 8, batteryPct: 89, source: 'GPS' },
  });
  assert.equal(ping.status, 201);

  // Verify public Trusted Contact tracking endpoint works without auth
  const track = await api(`/api/track/${checkin.data.share_token}`);
  assert.equal(track.status, 200);
  assert.equal(track.data.appointment.status, 'CHECKED_IN');
  assert.equal(track.data.pings.length, 2);

  // Enter SILENT DURESS PIN (9110) during checkout
  const duressCheckout = await api('/api/appointments/appt-demo-001/checkout', {
    method: 'POST',
    token,
    body: { pin: '9110', lat: 6.4295, lng: 3.4231 },
  });
  assert.equal(duressCheckout.status, 200);
  // Screen sees calm COMPLETED response
  assert.equal(duressCheckout.data.status, 'COMPLETED');
  assert.equal(duressCheckout.data.discreet, true);

  // Meanwhile, live tracking & SOS alerts show ACTIVE SILENT_DURESS emergency!
  const trackAfter = await api(`/api/track/${checkin.data.share_token}`);
  assert.equal(trackAfter.data.appointment.status, 'SOS_ACTIVE');
  assert.equal(trackAfter.data.activeSos.trigger_type, 'SILENT_DURESS');

  // Stand down SOS requires Safe PIN (2468)
  const badResolve = await api(`/api/sos/${trackAfter.data.activeSos.id}/resolve`, {
    method: 'POST',
    token,
    body: { pin: '0000' },
  });
  assert.equal(badResolve.status, 403);

  const goodResolve = await api(`/api/sos/${trackAfter.data.activeSos.id}/resolve`, {
    method: 'POST',
    token,
    body: { pin: '2468', resolution: 'RESOLVED' },
  });
  assert.equal(goodResolve.status, 200);
  assert.equal(goodResolve.data.status, 'RESOLVED');
});

test('social feed (For You & Subscribers), collab/repost, profile username change counter, search, and messages', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  // For You & Subscribers feeds
  const forYou = await api('/api/feed?tab=for_you', { token });
  assert.equal(forYou.status, 200);
  assert.ok(forYou.data.posts.length >= 4);

  const subsFeed = await api('/api/feed?tab=subscribers', { token });
  assert.equal(subsFeed.status, 200);
  assert.ok(subsFeed.data.posts.length >= 2);

  // Create a Collab post with Zuri
  const collab = await api('/api/posts', {
    method: 'POST',
    token,
    body: {
      content: 'Safety-first Lagos & Abuja collab check!',
      collabUserId: 'user-zuri-003',
      locationTag: 'Lekki Phase 1, Lagos',
    },
  });
  assert.equal(collab.status, 201);
  assert.equal(collab.data.post_type, 'COLLAB');

  // Update @username and verify username_change_count increments
  const beforeProfile = await api('/api/users/amara_vi/profile', { token });
  assert.equal(beforeProfile.status, 200);
  const prevCount = beforeProfile.data.profile.username_change_count;
  assert.equal(prevCount, 1);

  const patchRes = await api('/api/profile', {
    method: 'PATCH',
    token,
    body: { username: 'amara_lekki', preciseLocation: 'Lekki Phase 1, Eti-Osa, Lagos' },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.user.username, 'amara_lekki');
  assert.equal(patchRes.data.user.username_change_count, prevCount + 1);

  // Search by Nigeria location
  const search = await api('/api/search?location=Abuja&verifiedOnly=true', { token });
  assert.equal(search.status, 200);
  assert.ok(search.data.users.some((u) => u.username === 'zuri_wuse2'));

  // Direct message + edit + delete + voice note
  const msg = await api('/api/messages/user-zuri-003', {
    method: 'POST',
    token,
    body: { body: 'See you at the safety mixer!' },
  });
  assert.equal(msg.status, 201);

  const edited = await api(`/api/messages/${msg.data.message.id}`, {
    method: 'PATCH',
    token,
    body: { body: 'See you at 8pm at the safety mixer!' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.message.body, 'See you at 8pm at the safety mixer!');
  assert.ok(edited.data.message.edited_at);

  const voice = await api('/api/messages/user-zuri-003', {
    method: 'POST',
    token,
    body: { body: '', mediaType: 'voice', mediaData: 'data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZw==', durationSec: 4 },
  });
  assert.equal(voice.status, 201);
  assert.equal(voice.data.message.media_type, 'voice');

  const deleted = await api(`/api/messages/${msg.data.message.id}`, { method: 'DELETE', token });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.deleted, true);

  // Infinite-depth nested comments & replies (4 levels deep)
  const r1 = await api('/api/posts/post-amara-001/comments', {
    method: 'POST',
    token,
    body: { content: 'Level 1 comment' },
  });
  assert.equal(r1.status, 201);
  const r2 = await api('/api/posts/post-amara-001/comments', {
    method: 'POST',
    token,
    body: { content: 'Level 2 reply', parentCommentId: r1.data.comment.id },
  });
  assert.equal(r2.status, 201);
  const r3 = await api('/api/posts/post-amara-001/comments', {
    method: 'POST',
    token,
    body: { content: 'Level 3 reply', parentCommentId: r2.data.comment.id },
  });
  assert.equal(r3.status, 201);
  const r4 = await api('/api/posts/post-amara-001/comments', {
    method: 'POST',
    token,
    body: { content: 'Level 4 reply', parentCommentId: r3.data.comment.id },
  });
  assert.equal(r4.status, 201);
  assert.equal(r4.data.comment.parent_comment_id, r3.data.comment.id);

  const likeCmt = await api(`/api/comments/${r4.data.comment.id}/like`, { method: 'POST', token });
  assert.equal(likeCmt.status, 200);
  assert.equal(likeCmt.data.liked, true);

  const list = await api('/api/posts/post-amara-001/comments', { token });
  assert.equal(list.status, 200);
  assert.ok(list.data.comments.length >= 7);

  // Wallet: check balance, deposit, withdraw, release pending escrow
  const w0 = await api('/api/wallet', { token });
  assert.equal(w0.status, 200);
  assert.equal(w0.data.wallet.available_balance_ngn, 245000);
  assert.equal(w0.data.wallet.pending_balance_ngn, 65000);

  const dep = await api('/api/wallet/deposit', {
    method: 'POST',
    token,
    body: { amountNgn: 15000, channel: 'Bank Transfer (NIP)' },
  });
  assert.equal(dep.status, 201);
  assert.equal(dep.data.wallet.available_balance_ngn, 260000);

  const wdr = await api('/api/wallet/withdraw', {
    method: 'POST',
    token,
    body: { amountNgn: 10000, bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Amara V.' },
  });
  assert.equal(wdr.status, 201);
  assert.equal(wdr.data.wallet.available_balance_ngn, 250000);

  const rel = await api('/api/wallet/release-pending', { method: 'POST', token });
  assert.equal(rel.status, 200);
  assert.equal(rel.data.wallet.available_balance_ngn, 315000);
  assert.equal(rel.data.wallet.pending_balance_ngn, 0);

  // App-detected location & Settings hide-location-on-posts
  const det = await api('/api/location/detect', {
    method: 'POST',
    token,
    body: { lat: 9.0765, lng: 7.476 },
  });
  assert.equal(det.status, 200);
  assert.equal(det.data.user.city, 'Abuja');

  const setOff = await api('/api/settings', {
    method: 'PATCH',
    token,
    body: { showLocationOnPosts: false },
  });
  assert.equal(setOff.status, 200);
  assert.equal(setOff.data.user.show_location_on_posts, 0);

  const hiddenPost = await api('/api/posts', {
    method: 'POST',
    token,
    body: { content: 'Post without location tag' },
  });
  assert.equal(hiddenPost.status, 201);
  const feedAfter = await api('/api/feed?tab=for_you', { token });
  const foundHidden = feedAfter.data.posts.find((p) => p.id === hiddenPost.data.id);
  assert.equal(foundHidden.location_tag, '');
});

