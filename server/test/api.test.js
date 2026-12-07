import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';

let server;
let baseUrl;
let db;

test.before(async () => {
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

test('Multi-modal SynthID/AI media guard (image, video, audio), face-required PFP & multi-media posts', async () => {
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
  const aiVoice = `data:audio/webm;base64,${Buffer.from('webm...ElevenLabs...SynthID', 'utf8').toString('base64')}`;

  // 1. Block AI-generated profile picture
  const badPfpAi = await api('/api/profile', {
    method: 'PATCH',
    token,
    body: { avatarUrl: synthIdImage, avatarAudit: { isAiGenerated: false, faceVerified: true } },
  });
  assert.equal(badPfpAi.status, 422);
  assert.equal(badPfpAi.data.code, 'AI_IMAGE_DETECTED');

  // 2. Allow any authentic non-AI picture as profile picture (no face requirement)
  const okPfpAnyPic = await api('/api/profile', {
    method: 'PATCH',
    token,
    body: { avatarUrl: cleanJpeg, avatarAudit: { isAiGenerated: false, faceVerified: false } },
  });
  assert.equal(okPfpAnyPic.status, 200);

  // 3. Block AI-generated banner
  const badBannerAi = await api('/api/profile', {
    method: 'PATCH',
    token,
    body: { bannerUrl: synthIdImage, bannerAudit: { isAiGenerated: false } },
  });
  assert.equal(badBannerAi.status, 422);
  assert.equal(badBannerAi.data.code, 'AI_IMAGE_DETECTED');

  // 4. Accept authentic face-verified PFP and authentic banner
  const okProfile = await api('/api/profile', {
    method: 'PATCH',
    token,
    body: {
      avatarUrl: cleanJpeg,
      bannerUrl: cleanJpeg,
      avatarAudit: { isAiGenerated: false, faceVerified: true, faceMethod: 'canvas-cv-portrait' },
      bannerAudit: { isAiGenerated: false },
    },
  });
  assert.equal(okProfile.status, 200);
  assert.equal(okProfile.data.user.avatar_url, cleanJpeg);
  assert.equal(okProfile.data.user.banner_url, cleanJpeg);

  // 5. Block AI-generated post photo and AI-generated post video
  const badPostImg = await api('/api/posts', {
    method: 'POST',
    token,
    body: { content: 'AI photo test', mediaItems: [{ type: 'image', url: synthIdImage }] },
  });
  assert.equal(badPostImg.status, 422);
  assert.equal(badPostImg.data.code, 'AI_IMAGE_DETECTED');

  const badPostVid = await api('/api/posts', {
    method: 'POST',
    token,
    body: { content: 'AI video test', mediaItems: [{ type: 'video', url: soraVideo }] },
  });
  assert.equal(badPostVid.status, 422);
  assert.equal(badPostVid.data.code, 'AI_VIDEO_DETECTED');

  // 6. Accept authentic multi-image + video post
  const okPost = await api('/api/posts', {
    method: 'POST',
    token,
    body: {
      content: 'Evening out in VI!',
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

  // 7. Block AI-generated voice note in DM
  const badVoice = await api('/api/messages/user-zuri-003', {
    method: 'POST',
    token,
    body: { body: '', mediaType: 'voice', mediaData: aiVoice, durationSec: 5 },
  });
  assert.equal(badVoice.status, 422);
  assert.equal(badVoice.data.code, 'AI_AUDIO_DETECTED');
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
  // 1. Register admin account matching default ADMIN_EMAILS and a non-admin client
  const adminReg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'fortunedomination@gmail.com',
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
  const adminToken = adminReg.data.token;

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





