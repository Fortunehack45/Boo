import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';

let server;
let baseUrl;
let db;

test.before(async () => {
  process.env.DISABLE_RATE_LIMITS = '1';
  db = createDatabase(':memory:');
  await seedDemoData(db);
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

test('rejects underage (<13) registration and supports worldwide location search', async () => {
  const { status, data } = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'minor@example.com',
      phone: '+14155552671',
      password: 'Password123!',
      role: 'client',
      displayAlias: 'Underage',
      username: 'underage_user',
      city: 'New York, USA',
      dob: '2018-05-01',
    },
  });
  assert.equal(status, 403);
  assert.match(data.error, /13 years old/);

  const locRes = await api('/api/locations/search?q=New');
  assert.equal(locRes.status, 200);
  assert.ok(Array.isArray(locRes.data.locations) && locRes.data.locations.some((l) => l.includes('New York')));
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
      username: 'ngozi_m',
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
  const row = await db.get('SELECT * FROM kyc_submissions WHERE id = ?', kyc.data.kyc.id);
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

  // App-detected real GPS location & Settings hide-location-on-posts
  const det = await api('/api/location/detect', {
    method: 'POST',
    token,
    body: { lat: 9.0765, lng: 7.476 },
  });
  assert.equal(det.status, 200);
  assert.ok(det.data.user.precise_location.length > 0);
  assert.ok(det.data.user.city.length > 0);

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

  // Direct in-chat wallet payment (Safety Escrow) + Report + Block
  const pay = await api('/api/wallet/transfer', {
    method: 'POST',
    token,
    body: { recipientId: 'user-zuri-003', amountNgn: 15000, mode: 'ESCROW', note: 'Booking deposit' },
  });
  assert.equal(pay.status, 201);
  assert.equal(pay.data.message.media_type, 'payment');

  const rep = await api('/api/users/user-tola-004/report', {
    method: 'POST',
    token,
    body: { reason: 'Spam or unsolicited content', details: 'Test report' },
  });
  assert.equal(rep.status, 201);

  const blk = await api('/api/users/user-tola-004/block', { method: 'POST', token });
  assert.equal(blk.status, 200);
  assert.equal(blk.data.blocked, true);

  const blockedMsg = await api('/api/messages/user-tola-004', {
    method: 'POST',
    token,
    body: { body: 'Should be blocked' },
  });
  assert.equal(blockedMsg.status, 403);

  // Share a post via DM
  const shared = await api('/api/posts/post-amara-001/share-dm', {
    method: 'POST',
    token,
    body: { recipientId: 'user-zuri-003', note: 'Check this out!' },
  });
  assert.equal(shared.status, 201);
  assert.equal(shared.data.message.media_type, 'shared_post');
});

test('AI transparency labeling ("Made with AI"), unrestricted AI avatars/banners, disclosures, sensitivity & reply policy', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;

  const cleanJpeg = `data:image/jpeg;base64,${Buffer.from('FFD8FFE0realcameraphoto_iPhone15', 'utf8').toString('base64')}`;
  const synthIdImage = `data:image/png;base64,${Buffer.from('PNG...SynthID watermark...c2pa.ai_generative', 'utf8').toString('base64')}`;
  const cleanMp4 = `data:video/mp4;base64,${Buffer.from('ftypmp42realphonevideo', 'utf8').toString('base64')}`;
  const soraVideo = `data:video/mp4;base64,${Buffer.from('ftypmp42...OpenAI Sora...SynthID', 'utf8').toString('base64')}`;

  // 1. Allow AI-generated profile picture and banner with NO ban
  const aiPfpAndBanner = await api('/api/profile', {
    method: 'PATCH',
    token,
    body: {
      avatarUrl: synthIdImage,
      bannerUrl: synthIdImage,
      avatarAudit: { isAiGenerated: true, faceVerified: false },
      bannerAudit: { isAiGenerated: true },
    },
  });
  assert.equal(aiPfpAndBanner.status, 200);
  assert.equal(aiPfpAndBanner.data.user.avatar_url, synthIdImage);

  // 2. Allow AI-generated post photo and auto-label is_ai_generated = true
  const aiPostImg = await api('/api/posts', {
    method: 'POST',
    token,
    body: {
      content: 'AI art showcase',
      mediaItems: [{ type: 'image', url: synthIdImage }],
      paidPartnership: true,
      mediaSensitivity: ['adult', 'other'],
      replyPolicy: 'mentioned',
    },
  });
  assert.equal(aiPostImg.status, 201);
  const aiFetched = await api(`/api/posts/${aiPostImg.data.id}`, { token });
  assert.equal(aiFetched.status, 200);
  assert.equal(aiFetched.data.post.is_ai_generated, true);
  assert.equal(aiFetched.data.post.paid_partnership, true);
  assert.equal(aiFetched.data.post.reply_policy, 'mentioned');
  assert.deepEqual(aiFetched.data.post.media_sensitivity, ['adult', 'other']);

  // 3. Enforce reply_policy = 'mentioned' (unmentioned user gets 403)
  const zuriLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'zuri@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(zuriLogin.status, 200);
  const blockedReply = await api(`/api/posts/${aiPostImg.data.id}/comments`, {
    method: 'POST',
    token: zuriLogin.data.token,
    body: { content: 'Trying to reply without mention' },
  });
  assert.equal(blockedReply.status, 403);

  // 4. Allow AI-generated post video and auto-label is_ai_generated = true
  const aiPostVid = await api('/api/posts', {
    method: 'POST',
    token,
    body: { content: 'AI video showcase', mediaItems: [{ type: 'video', url: soraVideo }] },
  });
  assert.equal(aiPostVid.status, 201);
  const aiVidFetched = await api(`/api/posts/${aiPostVid.data.id}`, { token });
  assert.equal(aiVidFetched.data.post.is_ai_generated, true);

  // 5. Accept non-AI multi-image + video post with is_ai_generated = false
  const okPost = await api('/api/posts', {
    method: 'POST',
    token,
    body: {
      content: 'Evening out!',
      mediaItems: [
        { type: 'image', url: cleanJpeg },
        { type: 'video', url: cleanMp4 },
      ],
    },
  });
  assert.equal(okPost.status, 201);
  assert.equal(okPost.data.media_count, 2);

  const fetched = await api(`/api/posts/${okPost.data.id}`, { token });
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.post.media_items.length, 2);
  assert.equal(fetched.data.post.is_ai_generated, false);
});

test('User tagging notifications, hashtags search, private bookmarks, replies & owner-only profile likes', async () => {
  const amaraLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  const zuriLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'zuri@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(amaraLogin.status, 200);
  assert.equal(zuriLogin.status, 200);
  const amaraToken = amaraLogin.data.token;
  const zuriToken = zuriLogin.data.token;

  // 1. Create a post tagging @zuri_wuse2 with #LagosSafety hashtag
  const postRes = await api('/api/posts', {
    method: 'POST',
    token: amaraToken,
    body: {
      content: 'Great evening with @zuri_wuse2 #LagosSafety #Verified18',
      taggedUserIds: ['user-zuri-003'],
    },
  });
  assert.equal(postRes.status, 201);
  assert.equal(postRes.data.tagged_count, 1);
  assert.ok(postRes.data.hashtags.includes('lagossafety'));

  // 2. Zuri receives a TAG notification pointing to that exact post
  const zuriNotifs = await api('/api/notifications', { token: zuriToken });
  assert.equal(zuriNotifs.status, 200);
  const tagNotif = zuriNotifs.data.notifications.find((n) => n.type === 'TAG' && n.target_id === postRes.data.id);
  assert.ok(tagNotif, 'Tagged user should receive TAG notification');

  // 3. Hashtag search finds the post and returns trendingHashtags
  const hashSearch = await api('/api/search?q=%23LagosSafety', { token: amaraToken });
  assert.equal(hashSearch.status, 200);
  assert.ok(hashSearch.data.posts.some((p) => p.id === postRes.data.id));
  assert.ok(hashSearch.data.trendingHashtags.some((h) => h.tag === 'lagossafety'));

  // 4. Private Bookmarks: Amara saves the post; Zuri does not see Amara's saved post
  const bm = await api(`/api/posts/${postRes.data.id}/bookmark`, { method: 'POST', token: amaraToken });
  assert.equal(bm.status, 200);
  assert.equal(bm.data.bookmarked, true);

  const amaraBookmarks = await api('/api/bookmarks', { token: amaraToken });
  assert.ok(amaraBookmarks.data.posts.some((p) => p.id === postRes.data.id));
  const zuriBookmarks = await api('/api/bookmarks', { token: zuriToken });
  assert.ok(!zuriBookmarks.data.posts.some((p) => p.id === postRes.data.id));

  // 5. Private Profile Likes: Amara likes a post; Amara sees it on her own profile, Zuri does NOT
  await api(`/api/posts/${postRes.data.id}/like`, { method: 'POST', token: amaraToken });
  const amaraOwnProfile = await api('/api/users/user-amara-001/profile', { token: amaraToken });
  assert.ok(amaraOwnProfile.data.likes.some((p) => p.id === postRes.data.id));
  assert.ok(Array.isArray(amaraOwnProfile.data.replies));

  const zuriViewingAmara = await api('/api/users/user-amara-001/profile', { token: zuriToken });
  assert.equal(zuriViewingAmara.status, 200);
  assert.equal(zuriViewingAmara.data.likes.length, 0);
});

test('Anti-scam two-sided escrow lifecycle (deliver, release, dispute, refund) & comment views/bookmarks', async () => {
  const amaraLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  const zuriLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'zuri@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  const amaraToken = amaraLogin.data.token;
  const zuriToken = zuriLogin.data.token;

  // Check Zuri wallet before escrow
  const zuriBefore = await api('/api/wallet', { token: zuriToken });
  const zuriAvailBefore = zuriBefore.data.wallet.available_balance_ngn;

  // 1. Amara pays Zuri ₦10,000 into Safety Escrow (pending, not spendable yet)
  const pay1 = await api('/api/wallet/transfer', {
    method: 'POST',
    token: amaraToken,
    body: { recipientId: 'user-zuri-003', amountNgn: 10000, mode: 'ESCROW', note: 'Booking escrow' },
  });
  assert.equal(pay1.status, 201);
  assert.equal(pay1.data.escrow.status, 'HELD');
  const escrowId = pay1.data.escrow.id;

  // Recipient cannot self-release escrow
  const selfRelease = await api(`/api/escrow/${escrowId}/release`, { method: 'POST', token: zuriToken });
  assert.equal(selfRelease.status, 403);

  // 2. Zuri marks service done -> DELIVERED
  const delivered = await api(`/api/escrow/${escrowId}/deliver`, { method: 'POST', token: zuriToken });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.data.escrow.status, 'DELIVERED');

  // 3. Amara confirms service & releases funds -> RELEASED
  const released = await api(`/api/escrow/${escrowId}/release`, { method: 'POST', token: amaraToken });
  assert.equal(released.status, 200);
  assert.equal(released.data.escrow.status, 'RELEASED');

  const zuriAfter = await api('/api/wallet', { token: zuriToken });
  assert.equal(zuriAfter.data.wallet.available_balance_ngn, zuriAvailBefore + 10000);

  // 4. Dispute freezes escrow, and recipient refund returns funds to payer
  const pay2 = await api('/api/wallet/transfer', {
    method: 'POST',
    token: amaraToken,
    body: { recipientId: 'user-zuri-003', amountNgn: 5000, mode: 'ESCROW', note: 'Second booking' },
  });
  const escrow2Id = pay2.data.escrow.id;
  const disputed = await api(`/api/escrow/${escrow2Id}/dispute`, {
    method: 'POST',
    token: amaraToken,
    body: { reason: 'No-show' },
  });
  assert.equal(disputed.status, 200);
  assert.equal(disputed.data.escrow.status, 'DISPUTED');

  const refunded = await api(`/api/escrow/${escrow2Id}/refund`, { method: 'POST', token: zuriToken });
  assert.equal(refunded.status, 200);
  assert.equal(refunded.data.escrow.status, 'REFUNDED');

  // 5. Comment views & private reply bookmarks
  const cRes = await api('/api/posts/post-amara-001/comments', {
    method: 'POST',
    token: amaraToken,
    body: { content: 'Bookmarkable reply test #Safety' },
  });
  assert.equal(cRes.status, 201);
  const commentId = cRes.data.comment.id;

  const bmReply = await api(`/api/comments/${commentId}/bookmark`, { method: 'POST', token: amaraToken });
  assert.equal(bmReply.status, 200);
  assert.equal(bmReply.data.bookmarked, true);

  const listAfter = await api('/api/posts/post-amara-001/comments', { token: amaraToken });
  const targetComment = listAfter.data.comments.find((c) => c.id === commentId);
  assert.ok(targetComment.views_count >= 2);
  assert.equal(targetComment.bookmarked_by_me, true);

  const bookmarks = await api('/api/bookmarks', { token: amaraToken });
  assert.ok(bookmarks.data.comments.some((c) => c.id === commentId));

  // 6. Subscribers & Subscribing visibility setting (public -> private)
  const pubSubs = await api('/api/users/user-amara-001/subscriptions', { token: zuriToken });
  assert.equal(pubSubs.status, 200);
  assert.equal(pubSubs.data.hidden, false);

  const hideSubs = await api('/api/settings', {
    method: 'PATCH',
    token: amaraToken,
    body: { showSubscriptionsPublic: false },
  });
  assert.equal(hideSubs.status, 200);
  assert.equal(hideSubs.data.user.show_subscriptions_public, 0);

  const hiddenFromOther = await api('/api/users/user-amara-001/subscriptions', { token: zuriToken });
  assert.equal(hiddenFromOther.data.hidden, true);
  assert.equal(hiddenFromOther.data.subscribers.length, 0);

  const visibleToOwner = await api('/api/users/user-amara-001/subscriptions', { token: amaraToken });
  assert.equal(visibleToOwner.data.hidden, false);
});

test('Boo Control Plane: remote config, flags, kill switch, SDUI, schedules, ETag & RBAC', async () => {
  // 1. Register test account, explicitly promote role='admin' in DB, and log in
  const adminReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'booadmin@aegisng.demo',
      phone: '+2348099990001',
      password: 'AdminPassword123!',
      role: 'client',
      displayAlias: 'Boo Admin',
      username: 'booadmin',
      city: 'Lagos',
      dob: '1994-03-10',
    },
  });
  assert.equal(adminReg.status, 201);
  await db.run("UPDATE users SET role = 'admin' WHERE id = ?", adminReg.data.user.id);
  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'booadmin@aegisng.demo', password: 'AdminPassword123!' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const userLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amara@aegisng.demo', password: 'SafetyFirst2026!' },
  });
  assert.equal(userLogin.status, 200);
  const nonAdminToken = userLogin.data.token;

  // 2. Non-admin is strictly blocked from admin Control Plane endpoints
  const forbidden = await api('/api/admin/control/overview', { token: nonAdminToken });
  assert.equal(forbidden.status, 403);

  // 3. Remote Config draft -> publish -> rollback
  const initialCfg = await api('/api/admin/control/config', { token: adminToken });
  assert.equal(initialCfg.status, 200);
  const baseCfg = initialCfg.data.published;

  const updatedCfg = structuredClone(baseCfg);
  updatedCfg.app.announcementVisible = true;
  updatedCfg.app.announcementText = 'Control Plane Live: Remote config active without APK rebuild';
  updatedCfg.ui.showHomepageBanner = true;
  updatedCfg.ui.homepageBannerTitle = 'Welcome to Boo 2.0';

  const draftRes = await api('/api/admin/control/config/draft', {
    method: 'PUT',
    token: adminToken,
    body: { config: updatedCfg },
  });
  assert.equal(draftRes.status, 200);

  const pubRes = await api('/api/admin/control/config/publish', {
    method: 'POST',
    token: adminToken,
    body: { summary: 'Enable live announcement & home banner' },
  });
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.data.revision, 2);

  // 4. Feature flags, deterministic rollout, targeting & emergency kill switch
  const flagRes = await api('/api/admin/control/flags', {
    method: 'POST',
    token: adminToken,
    body: {
      flagKey: 'new_poll_ui',
      name: 'New Poll UI',
      valueType: 'boolean',
      defaultValue: false,
      enabled: true,
      rolloutPercentage: 100,
      targeting: {
        operator: 'AND',
        platforms: ['android'],
        conditions: [{ field: 'city', op: 'eq', value: 'Lagos' }],
      },
    },
  });
  assert.equal(flagRes.status, 201);

  const previewMatch = await api('/api/admin/control/flags/new_poll_ui/preview', {
    method: 'POST',
    token: adminToken,
    body: { platform: 'android', city: 'Lagos', isVerified: true },
  });
  assert.equal(previewMatch.data.result.enabled, true);

  const previewMiss = await api('/api/admin/control/flags/new_poll_ui/preview', {
    method: 'POST',
    token: adminToken,
    body: { platform: 'web', city: 'Abuja', isVerified: false },
  });
  assert.equal(previewMiss.data.result.enabled, false);
  assert.equal(previewMiss.data.result.reason, 'targeting_mismatch');

  // Engage kill switch
  const killRes = await api('/api/admin/control/flags/new_poll_ui/kill', {
    method: 'POST',
    token: adminToken,
    body: { killSwitch: true },
  });
  assert.equal(killRes.status, 200);

  const previewKilled = await api('/api/admin/control/flags/new_poll_ui/preview', {
    method: 'POST',
    token: adminToken,
    body: { platform: 'android', city: 'Lagos', isVerified: true },
  });
  assert.equal(previewKilled.data.result.enabled, false);
  assert.equal(previewKilled.data.result.reason, 'kill_switch');

  // 5. Server-Driven UI (SDUI) draft & publish
  const sduiPublish = await api('/api/admin/control/ui/home/publish', {
    method: 'POST',
    token: adminToken,
    body: {
      components: [
        {
          id: 'hero-1',
          type: 'banner',
          visible: true,
          props: { title: 'SDUI Hero', subtitle: 'Rendered dynamically', label: 'Go', actionTab: 'explore' },
        },
      ],
    },
  });
  assert.equal(sduiPublish.status, 200);
  assert.equal(sduiPublish.data.revision, 2);

  // 6. Consolidated /api/control/bootstrap + ETag 304 caching
  const boot1 = await fetch(`${baseUrl}/api/control/bootstrap?platform=android`, {
    headers: { Authorization: `Bearer ${nonAdminToken}` },
  });
  assert.equal(boot1.status, 200);
  const etag = boot1.headers.get('etag');
  assert.ok(etag);
  const bootJson = await boot1.json();
  assert.equal(bootJson.configRevision, 2);
  assert.equal(bootJson.config.app.announcementVisible, true);
  assert.equal(bootJson.flags.new_poll_ui.enabled, false);
  assert.equal(bootJson.screens.home.components[0].id, 'hero-1');

  const boot304 = await fetch(`${baseUrl}/api/control/bootstrap?platform=android`, {
    headers: {
      Authorization: `Bearer ${nonAdminToken}`,
      'If-None-Match': etag,
    },
  });
  assert.equal(boot304.status, 304);

  // 7. Scheduled Release & Cron Publisher
  const schedCfg = structuredClone(updatedCfg);
  schedCfg.behavior.feedPageSize = 35;
  const pastIso = new Date(Date.now() - 5000).toISOString();
  const schedRes = await api('/api/admin/control/schedules', {
    method: 'POST',
    token: adminToken,
    body: {
      resourceType: 'config',
      payload: schedCfg,
      publishAt: pastIso,
    },
  });
  assert.equal(schedRes.status, 201);

  const cronRes = await api('/api/control/cron/publish', { token: adminToken });
  assert.equal(cronRes.status, 200);
  assert.equal(cronRes.data.published, 1);

  // 8. Rollback to revision 1 & verify audit logs
  const rollbackRes = await api('/api/admin/control/config/rollback', {
    method: 'POST',
    token: adminToken,
    body: { revision: 1 },
  });
  assert.equal(rollbackRes.status, 200);
  assert.equal(rollbackRes.data.published.app.announcementVisible, false);

  const auditRes = await api('/api/admin/control/audit-logs?limit=20', { token: adminToken });
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.logs.some((l) => l.action === 'CONFIG_PUBLISHED'));
  assert.ok(auditRes.data.logs.some((l) => l.action === 'FLAG_KILL_SWITCH_ENGAGED'));
  assert.ok(auditRes.data.logs.some((l) => l.action === 'CONFIG_ROLLBACK'));
});

test('Developer Portal: OAuth 2.0 (Sign in with Boo), /api/v1/*, and AI @mention auto-reply with Boo context', async () => {
  const loginRes = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'devuser@boo.ng',
      phone: '+2348099988800',
      password: 'DevPassword123!',
      role: 'client',
      displayAlias: 'Dev User',
      username: 'devuser_boo',
      dob: '1994-03-03',
      city: 'Lagos',
    },
  });
  assert.equal(loginRes.status, 201);
  const devToken = loginRes.data.token;

  const botReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'bot@boo.ng',
      phone: '+2348099988877',
      password: 'BotPassword123!',
      role: 'client',
      displayAlias: 'Helper Bot',
      username: 'helper_ai_bot',
      dob: '1995-05-05',
      city: 'Lagos',
    },
  });
  assert.equal(botReg.status, 201);

  // 1. Create Developer App
  const createAppRes = await api('/api/developer/apps', {
    method: 'POST',
    token: devToken,
    body: {
      name: 'External Boo App',
      description: 'Test OAuth app',
      websiteUrl: 'https://example.com',
      redirectUris: ['https://example.com/callback'],
      scopes: 'profile:read posts:read posts:write',
    },
  });
  assert.equal(createAppRes.status, 201);
  const clientId = createAppRes.data.app.client_id;
  const webhookSecret = createAppRes.data.app.webhook_secret;
  assert.ok(clientId.startsWith('boo_app_'));

  // 2. OAuth 2.0 PKCE Flow ("Sign in with Boo")
  const codeVerifier = 'test_pkce_verifier_1234567890abcdef';
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const approveRes = await api('/api/oauth/approve', {
    method: 'POST',
    token: devToken,
    body: {
      client_id: clientId,
      redirect_uri: 'https://example.com/callback',
      scope: 'profile:read posts:write',
      state: 'xyz',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    },
  });
  assert.equal(approveRes.status, 200);
  const authCode = approveRes.data.code;
  assert.ok(approveRes.data.redirectUrl.includes('state=xyz'));

  const tokenRes = await api('/api/oauth/token', {
    method: 'POST',
    body: {
      grant_type: 'authorization_code',
      client_id: clientId,
      code: authCode,
      redirect_uri: 'https://example.com/callback',
      code_verifier: codeVerifier,
    },
  });
  assert.equal(tokenRes.status, 200);
  const oauthAccessToken = tokenRes.data.access_token;
  assert.ok(oauthAccessToken.startsWith('boo_at_'));

  const meRes = await api('/api/v1/me', { token: oauthAccessToken });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.user.email, undefined);
  assert.ok(meRes.data.user.username);

  const v1PostRes = await api('/api/v1/posts', {
    method: 'POST',
    token: oauthAccessToken,
    body: { content: 'Posted via Boo OAuth API #boodev' },
  });
  assert.equal(v1PostRes.status, 201);

  // 3. Real local webhook server for AI Agent test + @mention auto-reply
  const receivedEvents = [];
  const webhookServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const sig = req.headers['x-boo-signature'];
      const expected = `sha256=${crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex')}`;
      assert.equal(sig, expected);
      const parsed = JSON.parse(raw);
      receivedEvents.push(parsed);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ reply: `AI reply for @${parsed.requester?.username || 'user'}` }));
    });
  });
  await new Promise((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
  const whPort = webhookServer.address().port;

  try {
    const connectAiRes = await api('/api/developer/ai-agents', {
      method: 'POST',
      token: devToken,
      body: {
        appId: createAppRes.data.app.id,
        targetUsername: 'helper_ai_bot',
        targetPassword: 'BotPassword123!',
        mode: 'webhook',
        webhookUrl: `http://127.0.0.1:${whPort}/hook`,
        replyInPosts: true,
        replyInComments: true,
        allowBooContext: true,
      },
    });
    assert.equal(connectAiRes.status, 201);

    // Mention AI in a comment on the post created via /api/v1/posts
    const commentRes = await api(`/api/posts/${v1PostRes.data.id}/comments`, {
      method: 'POST',
      token: devToken,
      body: { content: 'Hey @helper_ai_bot what is this post about?' },
    });
    assert.equal(commentRes.status, 201);

    // Wait briefly for async AI webhook execution
    for (let i = 0; i < 50 && receivedEvents.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.equal(receivedEvents.length, 1);
    assert.ok(receivedEvents[0].boo_context);
    assert.ok(Array.isArray(receivedEvents[0].boo_context.recentPublicPosts));

    await new Promise((r) => setTimeout(r, 80));
    const detailRes = await api(`/api/posts/${v1PostRes.data.id}/comments`, { token: devToken });
    assert.equal(detailRes.status, 200);
    assert.ok(detailRes.data.comments.some((c) => c.content.startsWith('AI reply for @')));

    // Repost & Quote a comment/reply
    const commentId = commentRes.data.comment?.id || commentRes.data.id;
    const commentRepostRes = await api(`/api/comments/${commentId}/repost`, {
      method: 'POST',
      token: devToken,
    });
    assert.equal(commentRepostRes.status, 200);
    assert.equal(commentRepostRes.data.reposted, true);

    const quoteCommentPostRes = await api('/api/posts', {
      method: 'POST',
      token: devToken,
      body: {
        content: 'Quoting this reply!',
        quotedCommentId: commentId,
      },
    });
    assert.equal(quoteCommentPostRes.status, 201);
    const feedRes = await api('/api/feed?tab=for_you', { token: devToken });
    assert.equal(feedRes.status, 200);
    assert.ok(feedRes.data.posts.some((p) => p.quoted_comment && p.quoted_comment.id === commentId));
  } finally {
    await new Promise((resolve) => webhookServer.close(resolve));
  }
});

test('All AI Providers (Gemini, Claude, DeepSeek, ChatGPT, Grok, Custom AI) & Boo API v1 Search/Delete/Personal Token', async () => {
  const regRes = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'multiai@boo.ng',
      phone: '+2348099988811',
      password: 'MultiAiPassword123!',
      role: 'client',
      displayAlias: 'Multi AI Page',
      username: 'multiai_page',
      dob: '1993-07-07',
      city: 'Lagos',
    },
  });
  assert.equal(regRes.status, 201);
  const token = regRes.data.token;

  // Create app & generate personal access token
  const appRes = await api('/api/developer/apps', {
    method: 'POST',
    token,
    body: {
      name: 'Multi AI App',
      redirectUris: ['https://example.com/cb'],
      scopes: 'profile:read posts:read posts:write',
    },
  });
  assert.equal(appRes.status, 201);

  const ptRes = await api(`/api/developer/apps/${appRes.data.app.id}/personal-token`, {
    method: 'POST',
    token,
  });
  assert.equal(ptRes.status, 201);
  const accessToken = ptRes.data.access_token;

  // Create & search & delete post via /api/v1/*
  const pRes = await api('/api/v1/posts', {
    method: 'POST',
    token: accessToken,
    body: { content: 'UniqueSearchableKeyword99 on Boo API' },
  });
  assert.equal(pRes.status, 201);

  const searchRes = await api('/api/v1/posts/search?q=UniqueSearchableKeyword99', { token: accessToken });
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.posts.length, 1);

  const userLookup = await api('/api/v1/users/by/username/multiai_page', { token: accessToken });
  assert.equal(userLookup.status, 200);
  assert.equal(userLookup.data.user.username, 'multiai_page');

  const delRes = await api(`/api/v1/posts/${pRes.data.id}`, { method: 'DELETE', token: accessToken });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.deleted, true);

  // Real local HTTP server simulating Gemini, Claude, DeepSeek, ChatGPT, Grok, and Custom AI endpoints
  const hits = [];
  const llmServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      hits.push({ url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url.startsWith('/gemini')) {
        assert.ok(req.url.includes('key=gemini-test-key'));
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini reply ok' }] } }] }));
      } else if (req.url.startsWith('/claude')) {
        assert.equal(req.headers['x-api-key'], 'claude-test-key');
        assert.equal(req.headers['anthropic-version'], '2023-06-01');
        res.end(JSON.stringify({ content: [{ type: 'text', text: 'Claude reply ok' }] }));
      } else if (req.url.startsWith('/custom-no-auth')) {
        res.end(JSON.stringify({ reply: 'Custom AI reply ok' }));
      } else {
        assert.ok(String(req.headers.authorization || '').startsWith('Bearer '));
        res.end(JSON.stringify({ choices: [{ message: { content: `${body.model} reply ok` } }] }));
      }
    });
  });
  await new Promise((resolve) => llmServer.listen(0, '127.0.0.1', resolve));
  const port = llmServer.address().port;

  try {
    // Connect with Gemini first
    const createAgentRes = await api('/api/developer/ai-agents', {
      method: 'POST',
      token,
      body: {
        mode: 'llm',
        provider: 'gemini',
        model: 'gemini-2.0-flash',
        apiBaseUrl: `http://127.0.0.1:${port}/gemini`,
        apiKey: 'gemini-test-key',
      },
    });
    assert.equal(createAgentRes.status, 201);
    const agentId = createAgentRes.data.id;

    let tRes = await api(`/api/developer/ai-agents/${agentId}/test`, { method: 'POST', token });
    assert.equal(tRes.status, 200);
    assert.equal(tRes.data.reply, 'Gemini reply ok');

    // Switch to Claude (Anthropic)
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token,
      body: {
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-latest',
        apiBaseUrl: `http://127.0.0.1:${port}/claude`,
        apiKey: 'claude-test-key',
      },
    });
    tRes = await api(`/api/developer/ai-agents/${agentId}/test`, { method: 'POST', token });
    assert.equal(tRes.status, 200);
    assert.equal(tRes.data.reply, 'Claude reply ok');

    // Switch to DeepSeek
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token,
      body: {
        provider: 'deepseek',
        model: 'deepseek-chat',
        apiBaseUrl: `http://127.0.0.1:${port}/deepseek`,
        apiKey: 'deepseek-test-key',
      },
    });
    tRes = await api(`/api/developer/ai-agents/${agentId}/test`, { method: 'POST', token });
    assert.equal(tRes.status, 200);
    assert.equal(tRes.data.reply, 'deepseek-chat reply ok');

    // Switch to ChatGPT (OpenAI) & Grok (xAI)
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token,
      body: {
        provider: 'xai',
        model: 'grok-2-latest',
        apiBaseUrl: `http://127.0.0.1:${port}/xai`,
        apiKey: 'xai-test-key',
      },
    });
    tRes = await api(`/api/developer/ai-agents/${agentId}/test`, { method: 'POST', token });
    assert.equal(tRes.status, 200);
    assert.equal(tRes.data.reply, 'grok-2-latest reply ok');

    // Switch to Groq (GPT-OSS 120B / Qwen)
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token,
      body: {
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        apiBaseUrl: `http://127.0.0.1:${port}/groq`,
        apiKey: 'groq-test-key',
      },
    });
    tRes = await api(`/api/developer/ai-agents/${agentId}/test`, { method: 'POST', token });
    assert.equal(tRes.status, 200);
    assert.equal(tRes.data.reply, 'openai/gpt-oss-120b reply ok');

    // Switch to Custom AI endpoint (no auth key)
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token,
      body: {
        provider: 'custom',
        model: 'my-local-llm',
        apiBaseUrl: `http://127.0.0.1:${port}/custom-no-auth/chat/completions`,
      },
    });
    tRes = await api(`/api/developer/ai-agents/${agentId}/test`, { method: 'POST', token });
    assert.equal(tRes.status, 200);
    assert.equal(tRes.data.reply, 'Custom AI reply ok');
  } finally {
    await new Promise((resolve) => llmServer.close(resolve));
  }
});

test('Multi-collaborator posts: max 5 invitees, approval gate before publish, scheduled hold notification, and avatar shapes', async () => {
  const authorReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'collabauthor@boo.ng',
      phone: '+2348088811100',
      password: 'CollabPassword123!',
      role: 'client',
      displayAlias: 'Collab Author',
      username: 'collab_author',
      dob: '1994-05-05',
      city: 'Lagos',
    },
  });
  assert.equal(authorReg.status, 201);
  const authorToken = authorReg.data.token;

  const partner1Reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'collabp1@boo.ng',
      phone: '+2348088811101',
      password: 'CollabPassword123!',
      role: 'client',
      displayAlias: 'Partner One',
      username: 'collab_p1',
      dob: '1995-06-06',
      city: 'Abuja',
    },
  });
  assert.equal(partner1Reg.status, 201);
  const p1Id = partner1Reg.data.user.id;
  const p1Token = partner1Reg.data.token;

  const partner2Reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'collabp2@boo.ng',
      phone: '+2348088811102',
      password: 'CollabPassword123!',
      role: 'client',
      displayAlias: 'Partner Two',
      username: 'collab_p2',
      dob: '1996-07-07',
      city: 'Lagos',
    },
  });
  assert.equal(partner2Reg.status, 201);
  const p2Id = partner2Reg.data.user.id;
  const p2Token = partner2Reg.data.token;

  // Enforce max 5 invited collaborators (6 total)
  const tooMany = await api('/api/posts', {
    method: 'POST',
    token: authorToken,
    body: {
      content: 'Too many collaborators',
      collabUserIds: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'],
    },
  });
  assert.equal(tooMany.status, 400);

  // Create immediate collab post with 2 collaborators
  const createCollab = await api('/api/posts', {
    method: 'POST',
    token: authorToken,
    body: {
      content: 'Joint announcement CollabUnique991',
      collabUserIds: [p1Id, p2Id],
    },
  });
  assert.equal(createCollab.status, 201);
  assert.equal(createCollab.data.pendingCollab, true);
  const draftId = createCollab.data.draftId;

  // Should NOT be in public feed yet
  const feedBefore = await api('/api/feed?mode=for_you', { token: authorToken });
  assert.ok(!feedBefore.data.posts.some((p) => String(p.content).includes('CollabUnique991')));

  // Partner 1 sees Collaboration Invite notification and accepts
  const p1Notifs = await api('/api/notifications', { token: p1Token });
  assert.ok(p1Notifs.data.notifications.some((n) => n.type === 'COLLAB' && n.title === 'Collaboration Invite' && n.target_id === draftId));

  const p1Accept = await api(`/api/collab-invites/${encodeURIComponent(draftId)}/respond`, {
    method: 'POST',
    token: p1Token,
    body: { action: 'accept' },
  });
  assert.equal(p1Accept.status, 200);
  assert.equal(p1Accept.data.published, false);

  // Still not live until Partner 2 accepts
  const feedMid = await api('/api/feed?mode=for_you', { token: authorToken });
  assert.ok(!feedMid.data.posts.some((p) => String(p.content).includes('CollabUnique991')));

  // Partner 2 accepts -> immediately publishes as COLLAB
  const p2Accept = await api(`/api/collab-invites/${encodeURIComponent(draftId)}/respond`, {
    method: 'POST',
    token: p2Token,
    body: { action: 'accept' },
  });
  assert.equal(p2Accept.status, 200);
  assert.equal(p2Accept.data.published, true);

  const feedAfter = await api('/api/feed?mode=for_you', { token: authorToken });
  const livePost = feedAfter.data.posts.find((p) => String(p.content).includes('CollabUnique991'));
  assert.ok(livePost);
  assert.equal(livePost.post_type, 'COLLAB');
  assert.equal(livePost.collaborators.length, 2);

  // Scheduled collab post: hold when scheduled_for arrives before all accept, and notify author
  const futureIso = new Date(Date.now() + 120_000).toISOString();
  const schedRes = await api('/api/drafts', {
    method: 'POST',
    token: authorToken,
    body: {
      status: 'SCHEDULED',
      content: 'Scheduled CollabUnique992',
      collabUserIds: [p1Id, p2Id],
      scheduledFor: futureIso,
    },
  });
  assert.equal(schedRes.status, 201);
  const schedDraftId = schedRes.data.draft.id;

  // Partner 1 accepts, Partner 2 has NOT accepted yet
  await api(`/api/collab-invites/${encodeURIComponent(schedDraftId)}/respond`, {
    method: 'POST',
    token: p1Token,
    body: { action: 'accept' },
  });

  // Advance scheduled_for to past and trigger sweep
  await db.run('UPDATE post_drafts SET scheduled_for = ? WHERE id = ?', new Date(Date.now() - 5000).toISOString(), schedDraftId);
  const { processScheduledPostsAndReminders } = await import('../services/scheduledPosts.js');
  await processScheduledPostsAndReminders(db);

  // Should NOT be published, and author should receive Scheduled collab post on hold naming @collab_p2
  const feedHeld = await api('/api/feed?mode=for_you', { token: authorToken });
  assert.ok(!feedHeld.data.posts.some((p) => String(p.content).includes('CollabUnique992')));
  const authorNotifs = await api('/api/notifications', { token: authorToken });
  const holdNotif = authorNotifs.data.notifications.find((n) => n.type === 'COLLAB' && n.title === 'Scheduled collab post on hold' && n.target_id === schedDraftId);
  assert.ok(holdNotif);
  assert.ok(holdNotif.body.includes('@collab_p2'));

  // Once Partner 2 accepts after scheduled time, it publishes immediately
  const p2AcceptSched = await api(`/api/collab-invites/${encodeURIComponent(schedDraftId)}/respond`, {
    method: 'POST',
    token: p2Token,
    body: { action: 'accept' },
  });
  assert.equal(p2AcceptSched.status, 200);
  assert.equal(p2AcceptSched.data.published, true);
});

function makeApiPngDataUrl(minBytes = 2400) {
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
  const width = 32;
  const height = 32;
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
      raw[idx] = (x * 11) & 0xff;
      raw[idx + 1] = (y * 13) & 0xff;
      raw[idx + 2] = ((x + y) * 3) & 0xff;
    }
  }
  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  let png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  if (png.length < minBytes) {
    const pad = Buffer.alloc(minBytes - png.length, 0x43);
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

test('AI Multimodal Media, Account Dossiers (Bio, Website & Mentions), Developer Panel Toggle Gating, LLM Vision Fallback & /api/v1/posts', async () => {
  const targetReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'target_dossier@boo.ng',
      phone: '+2348099977701',
      password: 'TargetDossier123!',
      role: 'client',
      displayAlias: 'Target Founder',
      username: 'target_dossier',
      dob: '1993-02-14',
      city: 'Ilesa',
    },
  });
  assert.equal(targetReg.status, 201);
  const targetToken = targetReg.data.token;
  const targetId = targetReg.data.user.id;

  const callerReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'dossier_caller@boo.ng',
      phone: '+2348099977702',
      password: 'CallerPassword123!',
      role: 'client',
      displayAlias: 'Dossier Caller',
      username: 'dossier_caller',
      dob: '1994-05-05',
      city: 'Lagos',
    },
  });
  assert.equal(callerReg.status, 201);
  const callerToken = callerReg.data.token;

  const botReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'toggle_ai_bot@boo.ng',
      phone: '+2348099977703',
      password: 'BotPassword123!',
      role: 'client',
      displayAlias: 'Toggle AI Bot',
      username: 'toggle_ai_bot',
      dob: '1992-08-08',
      city: 'Lagos',
    },
  });
  assert.equal(botReg.status, 201);

  const webhookPayloads = [];
  const llmRequests = [];
  let openaiAttempts = 0;

  const mockServer = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/bio-site') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><head><title>Fortune Tech Portfolio</title>' +
        '<meta name="description" content="Building safe distributed systems on Boo."></head>' +
        '<body><h1>Hello Boo</h1><p>We craft Rust WASM engines and AI pipelines.</p></body></html>'
      );
      return;
    }
    if (req.method === 'GET' && req.url === '/clip.mp4') {
      const mp4Header = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': mp4Header.length });
      res.end(mp4Header);
      return;
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (req.url === '/webhook') {
        webhookPayloads.push(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reply: `Webhook ack ${webhookPayloads.length}` }));
        return;
      }
      llmRequests.push({ url: req.url, body });
      if (req.url.startsWith('/openai')) {
        openaiAttempts += 1;
        if (openaiAttempts === 1) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Model does not support image_url multipart content' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: 'OpenAI text fallback ok' } }] }));
        return;
      }
      if (req.url.startsWith('/gemini')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini multimodal ok' }] } }] }));
        return;
      }
      if (req.url.startsWith('/claude')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ content: [{ type: 'text', text: 'Anthropic vision ok' }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const mockPort = mockServer.address().port;

  try {
    await db.run(
      'UPDATE users SET bio = ?, website_url = ?, profile_links = ? WHERE id = ?',
      'Founder of Boo AI & Rust Engine',
      `http://127.0.0.1:${mockPort}/bio-site`,
      JSON.stringify([{ label: 'Docs', url: `http://127.0.0.1:${mockPort}/bio-site` }]),
      targetId
    );

    const pngDataUrl = makeApiPngDataUrl(2400);
    // Target own public post + secret post + deleted post
    const ownPubPost = await api('/api/posts', {
      method: 'POST',
      token: targetToken,
      body: { content: 'Target user launch update 🚀', mediaItems: [{ type: 'image', url: pngDataUrl }] },
    });
    assert.equal(ownPubPost.status, 201);

    const subPost = await api('/api/posts', {
      method: 'POST',
      token: targetToken,
      body: { content: 'Private subscriber secret post 9981', subscribersOnly: true },
    });
    assert.equal(subPost.status, 201);

    const delPost = await api('/api/posts', {
      method: 'POST',
      token: targetToken,
      body: { content: 'Deleted post secret 7721' },
    });
    assert.equal(delPost.status, 201);
    await db.run('UPDATE posts SET is_deleted = 1, deleted_at = ? WHERE id = ?', new Date().toISOString(), delPost.data.id);

    // Caller creates a post & comment mentioning @target_dossier
    const mentionPost = await api('/api/posts', {
      method: 'POST',
      token: callerToken,
      body: { content: 'Shoutout to @target_dossier for shipping Rust!' },
    });
    assert.equal(mentionPost.status, 201);
    const mentionComment = await api(`/api/posts/${mentionPost.data.id}/comments`, {
      method: 'POST',
      token: callerToken,
      body: { content: 'Totally agree with @target_dossier!' },
    });
    assert.equal(mentionComment.status, 201);

    // Developer connects AI agent with default settings (all 4 new capabilities must default OFF)
    const appRes = await api('/api/developer/apps', {
      method: 'POST',
      token: callerToken,
      body: {
        name: 'Multimodal Toggle App',
        redirectUris: ['https://example.com/cb'],
        scopes: 'profile:read posts:read',
      },
    });
    assert.equal(appRes.status, 201);

    const ptRes = await api(`/api/developer/apps/${appRes.data.app.id}/personal-token`, {
      method: 'POST',
      token: callerToken,
    });
    assert.equal(ptRes.status, 201);
    const v1Token = ptRes.data.access_token;

    const agentRes = await api('/api/developer/ai-agents', {
      method: 'POST',
      token: callerToken,
      body: {
        appId: appRes.data.app.id,
        targetUsername: 'toggle_ai_bot',
        targetPassword: 'BotPassword123!',
        mode: 'webhook',
        webhookUrl: `http://127.0.0.1:${mockPort}/webhook`,
        replyInPosts: true,
        replyInComments: true,
        allowWebSearch: false,
      },
    });
    assert.equal(agentRes.status, 201);
    const agentId = agentRes.data.id;

    const ov1 = await api('/api/developer/overview', { token: callerToken });
    const createdAgent = ov1.data.agents.find((a) => a.id === agentId);
    assert.equal(createdAgent.allow_post_media, false);
    assert.equal(createdAgent.allow_account_profiles, false);
    assert.equal(createdAgent.allow_bio_websites, false);
    assert.equal(createdAgent.allow_account_mentions, false);

    // Trigger post WITH image + video while all 4 toggles are OFF
    const triggerOff = await api('/api/posts', {
      method: 'POST',
      token: callerToken,
      body: {
        content: 'Hey @toggle_ai_bot inspect @target_dossier and media while OFF',
        mediaItems: [
          { type: 'image', url: pngDataUrl },
          { type: 'video', url: `http://127.0.0.1:${mockPort}/clip.mp4`, poster: pngDataUrl },
        ],
      },
    });
    assert.equal(triggerOff.status, 201);
    for (let i = 0; i < 60 && webhookPayloads.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(webhookPayloads.length, 1);
    assert.equal(webhookPayloads[0].thread.media, undefined, 'thread.media must be absent when allowPostMedia is OFF');
    assert.equal(webhookPayloads[0].boo_context, undefined, 'boo_context must be absent when all context toggles are OFF');

    // Enable ALL 4 toggles + allowBooContext via PATCH
    const patchOn = await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token: callerToken,
      body: {
        allowBooContext: true,
        allowPostMedia: true,
        allowAccountProfiles: true,
        allowBioWebsites: true,
        allowAccountMentions: true,
      },
    });
    assert.equal(patchOn.status, 200);

    const triggerOn = await api('/api/posts', {
      method: 'POST',
      token: callerToken,
      body: {
        content: 'Hey @toggle_ai_bot analyze @target_dossier full dossier and media now',
        mediaItems: [
          { type: 'image', url: pngDataUrl },
          { type: 'video', url: `http://127.0.0.1:${mockPort}/clip.mp4`, poster: pngDataUrl },
        ],
      },
    });
    assert.equal(triggerOn.status, 201);
    for (let i = 0; i < 60 && webhookPayloads.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(webhookPayloads.length, 2);
    const fullEv = webhookPayloads[1];
    assert.ok(Array.isArray(fullEv.thread.media) && fullEv.thread.media.length >= 2, 'Expected image and video cover media in webhook');
    assert.ok(fullEv.boo_context && !Object.prototype.hasOwnProperty.call(fullEv.boo_context, '_rawDossierPosts'));
    const td = fullEv.boo_context.accountDossiers.find((d) => d.username === 'target_dossier');
    assert.ok(td, 'Expected @target_dossier in accountDossiers');
    assert.equal(td.bio, 'Founder of Boo AI & Rust Engine');
    assert.ok(td.ownPosts.some((p) => p.content.includes('Target user launch update')));
    assert.ok(!td.ownPosts.some((p) => p.content.includes('Private subscriber secret') || p.content.includes('Deleted post secret')));
    assert.ok(td.websiteSummaries.some((w) => w.title === 'Fortune Tech Portfolio' && w.excerpt.includes('Rust WASM engines')));
    assert.ok(td.mentionsAndAbout.some((m) => m.kind === 'post' && m.content.includes('Shoutout to @target_dossier')));
    assert.ok(td.mentionsAndAbout.some((m) => m.kind === 'comment' && m.content.includes('Totally agree with @target_dossier')));

    // Test OpenAI Vision multipart + 400 automatic text fallback
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token: callerToken,
      body: {
        mode: 'llm',
        provider: 'openai',
        model: 'gpt-4o-mini',
        apiBaseUrl: `http://127.0.0.1:${mockPort}/openai`,
        apiKey: 'openai-vision-key',
      },
    });
    const oaTrigger = await api('/api/posts', {
      method: 'POST',
      token: callerToken,
      body: {
        content: 'Hey @toggle_ai_bot check this photo via OpenAI',
        mediaItems: [{ type: 'image', url: pngDataUrl }],
      },
    });
    assert.equal(oaTrigger.status, 201);
    for (let i = 0; i < 60 && llmRequests.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(Array.isArray(llmRequests[0].body.messages[1].content), 'First OpenAI call must include multipart vision content');
    assert.ok(
      llmRequests[0].body.messages[1].content.some((p) => p.type === 'image_url' && p.image_url?.url?.startsWith('data:image/png;base64,'))
    );
    assert.equal(typeof llmRequests[1].body.messages[1].content, 'string', 'Fallback retry must send text-only string');

    // Test Gemini native inlineData image + video
    const beforeGemini = llmRequests.length;
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token: callerToken,
      body: {
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        apiBaseUrl: `http://127.0.0.1:${mockPort}/gemini`,
        apiKey: 'gemini-vision-key',
      },
    });
    await api('/api/posts', {
      method: 'POST',
      token: callerToken,
      body: {
        content: 'Hey @toggle_ai_bot inspect image and mp4 video on Gemini',
        mediaItems: [
          { type: 'image', url: pngDataUrl },
          { type: 'video', url: `http://127.0.0.1:${mockPort}/clip.mp4`, poster: pngDataUrl },
        ],
      },
    });
    for (let i = 0; i < 60 && llmRequests.length <= beforeGemini; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const geminiParts = llmRequests[beforeGemini].body.contents[0].parts;
    assert.ok(geminiParts.some((p) => p.inlineData?.mimeType === 'image/png'));
    assert.ok(geminiParts.some((p) => p.inlineData?.mimeType === 'video/mp4'));

    // Test Anthropic base64 image block
    const beforeClaude = llmRequests.length;
    await api(`/api/developer/ai-agents/${agentId}`, {
      method: 'PATCH',
      token: callerToken,
      body: {
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-latest',
        apiBaseUrl: `http://127.0.0.1:${mockPort}/claude`,
        apiKey: 'claude-vision-key',
      },
    });
    await api('/api/posts', {
      method: 'POST',
      token: callerToken,
      body: {
        content: 'Hey @toggle_ai_bot inspect photo on Claude',
        mediaItems: [{ type: 'image', url: pngDataUrl }],
      },
    });
    for (let i = 0; i < 60 && llmRequests.length <= beforeClaude; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const claudeContent = llmRequests[beforeClaude].body.messages[0].content;
    assert.ok(Array.isArray(claudeContent));
    assert.ok(claudeContent.some((c) => c.type === 'image' && c.source?.type === 'base64' && c.source?.media_type === 'image/png'));

    // Test /api/v1/posts and /api/v1/users/by/username/:username
    const v1Posts = await api('/api/v1/posts?username=target_dossier', { token: v1Token });
    assert.equal(v1Posts.status, 200);
    assert.equal(v1Posts.data.posts.length, 1);
    assert.ok(Array.isArray(v1Posts.data.posts[0].media_items) && v1Posts.data.posts[0].media_items.length === 1);
    assert.ok(!v1Posts.data.posts.some((p) => p.content.includes('Private subscriber') || p.content.includes('Deleted post')));

    const v1User = await api('/api/v1/users/by/username/target_dossier', { token: v1Token });
    assert.equal(v1User.status, 200);
    assert.equal(v1User.data.user.website_url, `http://127.0.0.1:${mockPort}/bio-site`);
    assert.ok(Array.isArray(v1User.data.user.profile_links) && v1User.data.user.profile_links.length === 1);
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('Forgot password: supports Safe PIN and 6-digit email OTP reset and revokes old sessions', async () => {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'forgot_pw@boo.test',
      phone: '+2348091234567',
      password: 'OldPassword2026!',
      role: 'client',
      displayAlias: 'ResetUser',
      username: 'reset_usr_1',
      city: 'Lagos',
      dob: '1995-03-15',
      safePin: '4821',
    },
  });
  assert.equal(reg.status, 201);
  const oldToken = reg.data.token;

  // 1. Request reset -> receives 6-digit devCode in non-prod
  const reqRes = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'forgot_pw@boo.test' },
  });
  assert.equal(reqRes.status, 200);
  assert.equal(reqRes.data.ok, true);
  assert.ok(/^\d{6}$/.test(reqRes.data.devCode));

  // 2. Safe PIN alone is rejected (forgot password requires confirmation code)
  const badPin = await api('/api/auth/reset-password', {
    method: 'POST',
    body: { email: 'forgot_pw@boo.test', safePin: '4821', newPassword: 'NewPassword2026!' },
  });
  assert.equal(badPin.status, 400);

  // 3. Reset with 6-digit confirmation code succeeds & revokes prior sessions
  const resetOtp = await api('/api/auth/reset-password', {
    method: 'POST',
    body: { email: 'forgot_pw@boo.test', code: reqRes.data.devCode, newPassword: 'NewPassword2026!' },
  });
  assert.equal(resetOtp.status, 200);
  assert.equal(resetOtp.data.ok, true);

  // Old session is revoked
  const oldMe = await api('/api/auth/me', { token: oldToken });
  assert.equal(oldMe.status, 401);

  // Old password no longer works
  const oldLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'forgot_pw@boo.test', password: 'OldPassword2026!' },
  });
  assert.equal(oldLogin.status, 401);

  // New password logs in cleanly
  const newLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'forgot_pw@boo.test', password: 'NewPassword2026!' },
  });
  assert.equal(newLogin.status, 200);

  // 4. In-account password change works when authenticated
  const changePw = await api('/api/auth/change-password', {
    method: 'POST',
    token: newLogin.data.token,
    body: { currentPassword: 'NewPassword2026!', newPassword: 'ChangedPassword2026!' },
  });
  assert.equal(changePw.status, 200);

  const changedLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'forgot_pw@boo.test', password: 'ChangedPassword2026!' },
  });
  assert.equal(changedLogin.status, 200);
});







