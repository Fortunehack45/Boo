import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedDemoData } from '../db/database.js';
import { createApp } from '../app.js';
import { cacheService } from '../services/cacheService.js';

// Minimal valid 1x1 PNGs with distinct bytes so we can assert exact image selection
const PNG_1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const PNG_2_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_3_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const DATA_PNG_1 = `data:image/png;base64,${PNG_1_B64}`;
const DATA_PNG_2 = `data:image/png;base64,${PNG_2_B64}`;
const DATA_PNG_3 = `data:image/png;base64,${PNG_3_B64}`;
const DATA_VID_1 = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE=';

let server;
let baseUrl;
let db;
let userA;
let userB;

async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    redirect: 'manual',
  });
  return res;
}

function assertAllOgTags(html) {
  const required = [
    'og:title',
    'og:description',
    'og:image',
    'og:image:secure_url',
    'og:image:width',
    'og:image:height',
    'og:image:alt',
    'og:url',
    'og:type',
    'og:site_name',
    'twitter:card',
    'twitter:title',
    'twitter:description',
    'twitter:image',
  ];
  for (const tag of required) {
    assert.ok(
      html.includes(`property="${tag}"`) || html.includes(`name="${tag}"`),
      `Missing meta tag: ${tag}`
    );
  }
}

function extractMeta(html, attrName, attrVal) {
  const re = new RegExp(`<meta[^>]+${attrName}="${attrVal}"[^>]+content="([^"]*)"`, 'i');
  const m = re.exec(html);
  return m ? m[1] : null;
}

test.before(async () => {
  process.env.DISABLE_RATE_LIMITS = '1';
  db = createDatabase(':memory:');
  await seedDemoData(db);
  const app = createApp(db, { clientBaseUrl: 'https://boosocial.app' });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const regA = await (await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'og_author@boo.test',
      password: 'Password2026!',
      displayAlias: 'OG Author',
      username: 'og_author',
      role: 'provider',
      sex: 'female',
      city: 'Lagos',
      dob: '1995-05-10',
      safePin: '1234',
    },
  })).json();
  userA = { token: regA.token, id: regA.user.id, username: regA.user.username };
  await db.run(
    "UPDATE users SET kyc_status = 'VERIFIED', avatar_url = ?, precise_location = '123 Secret Street, Ikoyi' WHERE id = ?",
    DATA_PNG_3,
    userA.id
  );

  const regB = await (await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'og_other@boo.test',
      password: 'Password2026!',
      displayAlias: 'Other Member',
      username: 'og_other',
      role: 'client',
      sex: 'male',
      city: 'Abuja',
      dob: '1994-02-10',
      safePin: '5678',
    },
  })).json();
  userB = { token: regB.token, id: regB.user.id, username: regB.user.username };
  await db.run("UPDATE users SET avatar_url = ? WHERE id = ?", DATA_PNG_2, userB.id);
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('1-11: Post OG previews enforce strict first-media rule, video play overlay, locked/deleted safety & crawler compatibility', async () => {
  const createPost = async (payload) => {
    const res = await api('/api/posts', { method: 'POST', token: userA.token, body: payload });
    assert.equal(res.status, 201);
    const d = await res.json();
    return d.post || d;
  };

  // 1. Single-image post
  const pSingle = await createPost({ content: 'Single image post', mediaItems: [{ type: 'image', url: DATA_PNG_1 }] });
  const r1 = await api(`/p/${pSingle.id}`, { headers: { 'User-Agent': 'WhatsApp/2.23.20.0 A' } });
  assert.equal(r1.status, 200);
  const h1 = await r1.text();
  assertAllOgTags(h1);
  assert.equal(extractMeta(h1, 'name', 'twitter:card'), 'summary_large_image');
  const imgUrl1 = extractMeta(h1, 'property', 'og:image');
  assert.ok(imgUrl1.includes(`/api/og/post/${pSingle.id}/image?v=`));
  const imgRes1 = await fetch(imgUrl1.replace('https://', 'http://').replace(/^http:\/\/[^/]+/, baseUrl));
  assert.equal(imgRes1.status, 200);
  assert.equal(imgRes1.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await imgRes1.arrayBuffer()).toString('base64'), PNG_1_B64);
  assert.ok(imgRes1.headers.get('etag'));

  // ETag 304 conditional check
  const res304 = await api(`/api/og/post/${pSingle.id}/image?v=1`, {
    headers: { 'if-none-match': imgRes1.headers.get('etag') },
  });
  assert.equal(res304.status, 304);

  // 2. Multiple-image post -> MUST use 1st image, never 2nd
  const pMulti = await createPost({
    content: 'Multi image post',
    mediaItems: [
      { type: 'image', url: DATA_PNG_2 },
      { type: 'image', url: DATA_PNG_1 },
    ],
  });
  const imgRes2 = await api(`/api/og/post/${pMulti.id}/image`);
  assert.equal(Buffer.from(await imgRes2.arrayBuffer()).toString('base64'), PNG_2_B64);

  // 3 & 5. Video-only post without poster -> raster PNG/JPEG with play button, never SVG
  const pVidOnly = await createPost({ content: 'Video only post', mediaItems: [{ type: 'video', url: DATA_VID_1 }] });
  const rVid = await api(`/p/${pVidOnly.id}`, { headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' } });
  const hVid = await rVid.text();
  assertAllOgTags(hVid);
  assert.equal(extractMeta(hVid, 'name', 'twitter:card'), 'summary_large_image');
  const imgResVid = await api(`/api/og/post/${pVidOnly.id}/image`);
  assert.equal(imgResVid.status, 200);
  assert.ok(['image/jpeg', 'image/png'].includes(imgResVid.headers.get('content-type')));

  // 4. Video with existing cover image (poster)
  const pVidPoster = await createPost({
    content: 'Video with poster',
    mediaItems: [{ type: 'video', url: DATA_VID_1, poster: DATA_PNG_1 }],
  });
  const imgResVidPoster = await api(`/api/og/post/${pVidPoster.id}/image`);
  assert.equal(imgResVidPoster.status, 200);
  assert.ok(['image/jpeg', 'image/png'].includes(imgResVidPoster.headers.get('content-type')));

  // 6. Image followed by video -> MUST use 1st image, NOT video
  const pImgThenVid = await createPost({
    content: 'Image then video',
    mediaItems: [
      { type: 'image', url: DATA_PNG_1 },
      { type: 'video', url: DATA_VID_1 },
    ],
  });
  const hImgVid = await (await api(`/p/${pImgThenVid.id}`, { headers: { 'User-Agent': 'Discordbot/2.0' } })).text();
  assert.equal(extractMeta(hImgVid, 'property', 'og:type'), 'article');
  const imgResImgVid = await api(`/api/og/post/${pImgThenVid.id}/image`);
  assert.equal(Buffer.from(await imgResImgVid.arrayBuffer()).toString('base64'), PNG_1_B64);

  // 7. Video followed by image -> MUST NOT fall back to 2nd image
  const pVidThenImg = await createPost({
    content: 'Video then image',
    mediaItems: [
      { type: 'video', url: DATA_VID_1 },
      { type: 'image', url: DATA_PNG_1 },
    ],
  });
  const imgResVidImg = await api(`/api/og/post/${pVidThenImg.id}/image`);
  const vidImgBuf = Buffer.from(await imgResVidImg.arrayBuffer());
  assert.notEqual(vidImgBuf.toString('base64'), PNG_1_B64, 'Must NEVER use second image when first media is video');

  // 8. Text-only post -> uses author's profile picture
  const pText = await createPost({ content: 'Pure text thought on Boo' });
  const imgResText = await api(`/api/og/post/${pText.id}/image`);
  assert.equal(Buffer.from(await imgResText.arrayBuffer()).toString('base64'), PNG_3_B64);

  // 9. Repost -> resolves original post preview
  const repostRes = await api(`/api/posts/${pSingle.id}/repost`, { method: 'POST', token: userB.token });
  assert.equal(repostRes.status, 201);
  const repostRow = await db.get("SELECT id FROM posts WHERE original_post_id = ? AND post_type = 'REPOST'", pSingle.id);
  const imgResRepost = await api(`/api/og/post/${repostRow.id}/image`);
  assert.equal(Buffer.from(await imgResRepost.arrayBuffer()).toString('base64'), PNG_1_B64);

  // 10. Deleted post -> 404 on image
  await api(`/api/posts/${pSingle.id}`, { method: 'DELETE', token: userA.token });
  const imgResDeleted = await api(`/api/og/post/${pSingle.id}/image`);
  assert.equal(imgResDeleted.status, 404);

  // 11. Subscriber-only post -> NEVER exposes media or author media
  const pLocked = await createPost({
    content: 'Secret paid content',
    subscribersOnly: true,
    mediaItems: [{ type: 'image', url: DATA_PNG_1 }],
  });
  const hLocked = await (await api(`/p/${pLocked.id}`, { headers: { 'User-Agent': 'facebookexternalhit/1.1' } })).text();
  assertAllOgTags(hLocked);
  assert.ok(!hLocked.includes('Secret paid content'));
  const imgResLocked = await api(`/api/og/post/${pLocked.id}/image`);
  assert.equal(imgResLocked.headers.get('content-type'), 'image/png');
  assert.notEqual(Buffer.from(await imgResLocked.arrayBuffer()).toString('base64'), PNG_1_B64);
});

test('12-20: Community, Group Chat & Profile previews enforce permissions, privacy, and version invalidation', async () => {
  // 12. Public community
  const commRes = await api('/api/communities', {
    method: 'POST',
    token: userA.token,
    body: {
      name: 'Lagos Builders',
      description: 'Tech builders in Lagos',
      avatarUrl: DATA_PNG_1,
      joinMode: 'open',
    },
  });
  assert.equal(commRes.status, 201);
  const comm = (await commRes.json()).community;
  const cHtml = await (await api(`/c/${comm.slug}`, { headers: { 'User-Agent': 'Twitterbot/1.0' } })).text();
  assertAllOgTags(cHtml);
  const cImgUrl = extractMeta(cHtml, 'property', 'og:image');
  assert.ok(cImgUrl.includes(`/api/communities/${comm.id}/avatar?v=`));
  const cImg = await api(`/api/communities/${comm.id}/avatar`);
  assert.equal(Buffer.from(await cImg.arrayBuffer()).toString('base64'), PNG_1_B64);

  // 19. Updated community picture invalidates preview version
  await db.run('UPDATE communities SET avatar_url = ? WHERE id = ?', DATA_PNG_2, comm.id);
  const cHtml2 = await (await api(`/c/${comm.slug}`)).text();
  assert.notEqual(extractMeta(cHtml2, 'property', 'og:image'), cImgUrl);

  // 13. Restricted community hides private description
  const privCommRes = await api('/api/communities', {
    method: 'POST',
    token: userA.token,
    body: {
      name: 'Private Club',
      description: 'Top secret club description',
      avatarUrl: DATA_PNG_1,
      joinMode: 'restricted',
    },
  });
  assert.equal(privCommRes.status, 201);
  const privComm = (await privCommRes.json()).community;
  const privHtml = await (await api(`/c/${privComm.slug}`)).text();
  assert.ok(!privHtml.includes('Top secret club description'));

  // 14 & 20. Group with valid invitation & updated group picture
  const grpRes = await api('/api/groups', {
    method: 'POST',
    token: userA.token,
    body: {
      name: 'Boo Core Team',
      description: 'Engineering sync',
      avatarUrl: DATA_PNG_2,
      memberIds: [userB.id],
    },
  });
  assert.equal(grpRes.status, 201);
  const grp = (await grpRes.json()).group;
  const gHtml = await (await api(`/g/${grp.invite_code}`, { headers: { 'User-Agent': 'WhatsApp/2.23.20.0 A' } })).text();
  assertAllOgTags(gHtml);
  const gImgUrl = extractMeta(gHtml, 'property', 'og:image');
  const gImg = await api(`/api/groups/${grp.id}/avatar`);
  assert.equal(Buffer.from(await gImg.arrayBuffer()).toString('base64'), PNG_2_B64);

  await db.run('UPDATE group_chats SET avatar_url = ? WHERE id = ?', DATA_PNG_1, grp.id);
  const gHtml2 = await (await api(`/g/${grp.invite_code}`)).text();
  assert.notEqual(extractMeta(gHtml2, 'property', 'og:image'), gImgUrl);

  // 15. Group with disabled invitation -> 410 on /g/:code and 404 on avatar
  await db.run('UPDATE group_chats SET invite_enabled = 0 WHERE id = ?', grp.id);
  const gDisabled = await api(`/g/${grp.invite_code}`);
  assert.equal(gDisabled.status, 410);
  const gAvatarDisabled = await api(`/api/groups/${grp.id}/avatar`);
  assert.equal(gAvatarDisabled.status, 404);

  // 16. Deleted/disabled group -> 410
  await db.run('UPDATE group_chats SET invite_enabled = 1, is_disabled = 1 WHERE id = ?', grp.id);
  const gDeleted = await api(`/g/${grp.invite_code}`);
  assert.equal(gDeleted.status, 410);

  // 17 & 18. Public user profile -> never exposes precise_location, updates ?v= on avatar change
  const uHtml = await (await api(`/u/${userA.username}`, { headers: { 'User-Agent': 'TelegramBot' } })).text();
  assertAllOgTags(uHtml);
  assert.ok(!uHtml.includes('123 Secret Street'), 'Must NEVER expose precise_location in public OG HTML');
  const uImgUrl = extractMeta(uHtml, 'property', 'og:image');
  assert.ok(uImgUrl.includes(`/api/og/profile/${userA.username}/image?v=`));
  const uImg = await api(`/api/og/profile/${userA.username}/image`);
  assert.equal(Buffer.from(await uImg.arrayBuffer()).toString('base64'), PNG_3_B64);

  await db.run('UPDATE users SET avatar_url = ? WHERE id = ?', DATA_PNG_1, userA.id);
  const uHtml2 = await (await api(`/u/${userA.username}`)).text();
  assert.notEqual(extractMeta(uHtml2, 'property', 'og:image'), uImgUrl);
});

test('22: cacheService.getOrSet coalesces concurrent callers against cache stampedes', async () => {
  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return { ok: true, count: calls };
  };
  const key = `stampede-test-${Date.now()}`;
  const results = await Promise.all(Array.from({ length: 10 }, () => cacheService.getOrSet(key, 10, loader)));
  assert.equal(calls, 1);
  for (const r of results) {
    assert.deepEqual(r, { ok: true, count: 1 });
  }
});
