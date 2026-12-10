import crypto from 'crypto';
import { z } from 'zod';
import { generateId } from '../utils/crypto.js';
import { inspectImagePayloadStrong, inspectVideoPayloadStrong } from '../utils/mediaGuard.js';
import { isSafeMediaMime, sanitizePublicOrigin, validateSafeBrowserUrl } from '../utils/urlSecurity.js';
import { loadMessageReactionDetails, loadMessageReactionsMap, toggleMessageReaction } from '../services/reactions.js';
import { getGroupTypingUsers, setGroupTyping } from '../services/typing.js';
import {
  computePreviewVersion,
  generateBrandedFallbackPng,
  invalidateCommunityPreviewCache,
  invalidateGroupPreviewCache,
  renderOgPageHtml,
} from '../services/ogPreviewService.js';

let runtimeIsProd = process.env.NODE_ENV === 'production';

function isVerifiedUser(user) {
  return Boolean(user && (user.kyc_status === 'VERIFIED' || Number(user.org_verified) === 1 || user.org_verified === true));
}

function getPublicOrigin(req) {
  return sanitizePublicOrigin(req, { isProd: runtimeIsProd });
}

function formatGroupPoll(pollJson, currentUserId) {
  if (!pollJson) return null;
  try {
    const parsed = typeof pollJson === 'string' ? JSON.parse(pollJson) : pollJson;
    if (!parsed || !parsed.question || !Array.isArray(parsed.options)) return null;
    const votesByUser = parsed.votesByUser && typeof parsed.votesByUser === 'object' ? parsed.votesByUser : {};
    const counts = parsed.options.map(() => 0);
    let totalVotes = 0;
    for (const idx of Object.values(votesByUser)) {
      const n = Number(idx);
      if (Number.isInteger(n) && n >= 0 && n < counts.length) {
        counts[n] += 1;
        totalVotes += 1;
      }
    }
    const rawMyVote = currentUserId && votesByUser[currentUserId] !== undefined ? Number(votesByUser[currentUserId]) : -1;
    const myVoteIndex = Number.isInteger(rawMyVote) && rawMyVote >= 0 && rawMyVote < counts.length ? rawMyVote : null;
    return {
      question: String(parsed.question),
      options: parsed.options.map((label, i) => ({
        label: String(label),
        count: counts[i],
        pct: totalVotes > 0 ? Math.round((counts[i] / totalVotes) * 100) : 0,
      })),
      totalVotes,
      myVoteIndex,
    };
  } catch {
    return null;
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugifyCommunity(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const rand = crypto.randomBytes(2).toString('hex');
  return `${base || 'community'}-${rand}`;
}

export function registerCommunityGroupRoutes(app, db, requireAuth, { createNotification, hydratePosts, isProd } = {}) {
  if (typeof isProd === 'boolean') runtimeIsProd = isProd;
  // ---------------------------------------------------------------------------
  // 1. COMMUNITIES (Verified users create; everyone can discover/join/post)
  // ---------------------------------------------------------------------------
  const createCommunitySchema = z.object({
    name: z.string().trim().min(2, 'Community name must be at least 2 characters.').max(60),
    description: z.string().trim().max(500).optional().default(''),
    avatarUrl: z.string().max(2_000_000).optional().default(''),
    bannerUrl: z.string().max(2_500_000).optional().default(''),
    joinMode: z.enum(['open', 'restricted']).optional().default('open'),
    rules: z.array(z.string().trim().min(1).max(160)).max(10).optional().default([]),
  });

  app.get('/api/communities', requireAuth, async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const allRows = await db.all(`
      SELECT
        c.*,
        cm.role as my_role,
        cm.status as my_status,
        (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active') as live_member_count
      FROM communities c
      LEFT JOIN community_members cm ON cm.community_id = c.id AND cm.user_id = ?
      ORDER BY (cm.status = 'active') DESC, live_member_count DESC, c.created_at DESC
      LIMIT 60
    `, req.user.id);

    const origin = getPublicOrigin(req);
    const mapped = allRows
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q))
      .map((c) => {
        let rules = [];
        try {
          rules = JSON.parse(c.rules_json || '[]');
        } catch {
          rules = [];
        }
        return {
          id: c.id,
          slug: c.slug,
          name: c.name,
          description: c.description || '',
          avatar_url:
            c.avatar_url && c.avatar_url.startsWith('data:')
              ? `${origin}/api/communities/${c.id}/avatar`
              : c.avatar_url || '',
          banner_url: c.banner_url || '',
          creator_id: c.creator_id,
          join_mode: c.join_mode || 'open',
          rules,
          member_count: Number(c.live_member_count ?? c.member_count ?? 1),
          my_role: c.my_role || null,
          my_status: c.my_status || null,
          created_at: c.created_at,
        };
      });

    res.json({
      communities: mapped,
      joined: mapped.filter((c) => c.my_status === 'active'),
    });
  });

  app.get('/api/communities/:id/avatar', async (req, res) => {
    const c = await db.get('SELECT avatar_url FROM communities WHERE id = ? OR slug = ?', req.params.id, req.params.id);
    const av = String(c?.avatar_url || '').trim();
    if (av.startsWith('data:image/')) {
      const m = /^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i.exec(av);
      if (m && isSafeMediaMime(m[1])) {
        res.setHeader('Content-Type', m[1].toLowerCase());
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.send(Buffer.from(m[2], 'base64'));
      }
    }
    if (av.startsWith('http://') || av.startsWith('https://')) {
      const check = validateSafeBrowserUrl(av);
      if (check.ok) {
        return res.redirect(302, check.normalized);
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" rx="80" fill="#10B981"/><text x="200" y="225" text-anchor="middle" font-family="Inter, sans-serif" font-size="140" font-weight="800" fill="#FFFFFF">B</text></svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.send(svg);
  });

  app.post('/api/communities', requireAuth, async (req, res) => {
    if (!isVerifiedUser(req.user)) {
      return res.status(403).json({ error: 'Only verified accounts can create a Community.' });
    }
    const parsed = createCommunitySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid community details.' });
    }
    const { name, description, avatarUrl, bannerUrl, joinMode, rules } = parsed.data;
    if (avatarUrl) {
      const v = await inspectImagePayloadStrong(avatarUrl, { context: 'avatar', requireFace: false });
      if (!v.ok) return res.status(422).json({ error: v.error });
    }
    if (bannerUrl) {
      const v = await inspectImagePayloadStrong(bannerUrl, { context: 'banner', requireFace: false });
      if (!v.ok) return res.status(422).json({ error: v.error });
    }

    const id = generateId();
    const slug = slugifyCommunity(name);
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO communities (id, slug, name, description, avatar_url, banner_url, creator_id, join_mode, rules_json, member_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      id,
      slug,
      name,
      description,
      avatarUrl,
      bannerUrl,
      req.user.id,
      joinMode,
      JSON.stringify(rules),
      now
    );
    await db.run(
      `INSERT INTO community_members (community_id, user_id, role, status, created_at)
       VALUES (?, ?, 'admin', 'active', ?)`,
      id,
      req.user.id,
      now
    );

    res.status(201).json({
      community: {
        id,
        slug,
        name,
        description,
        avatar_url: avatarUrl,
        banner_url: bannerUrl,
        creator_id: req.user.id,
        join_mode: joinMode,
        rules,
        member_count: 1,
        my_role: 'admin',
        my_status: 'active',
        created_at: now,
      },
    });
  });

  app.get('/api/communities/:id', requireAuth, async (req, res) => {
    const c = await db.get(
      `SELECT c.*,
        (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active') as live_member_count
       FROM communities c
       WHERE c.id = ? OR c.slug = ?`,
      req.params.id,
      req.params.id
    );
    if (!c) return res.status(404).json({ error: 'Community not found.' });

    const myMembership = await db.get(
      'SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?',
      c.id,
      req.user.id
    );

    const rawPosts = await db.all(
      `SELECT p.*, u.display_alias as author_alias, u.username as author_username, u.avatar_url as author_avatar,
              u.kyc_status as author_kyc, u.precise_location as author_location,
              cu.display_alias as collab_alias, cu.username as collab_username, cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
       FROM posts p
       JOIN users u ON u.id = p.author_id
       LEFT JOIN users cu ON cu.id = p.collab_user_id
       WHERE p.community_id = ?
       ORDER BY p.is_community_pinned DESC, p.created_at DESC
       LIMIT 50`,
      c.id
    );

    const posts = hydratePosts ? await hydratePosts(db, rawPosts, req.user.id, getPublicOrigin(req)) : rawPosts;

    const members = await db.all(
      `SELECT u.id, u.display_alias, u.username, u.avatar_url, u.kyc_status, u.org_verified, cm.role, cm.status, cm.created_at
       FROM community_members cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.community_id = ? AND cm.status IN ('active', 'pending')
       ORDER BY (cm.status = 'pending') DESC, (cm.role = 'admin') DESC, (cm.role = 'moderator') DESC, cm.created_at ASC
       LIMIT 100`,
      c.id
    );

    let rules = [];
    try {
      rules = JSON.parse(c.rules_json || '[]');
    } catch {
      rules = [];
    }

    const origin = getPublicOrigin(req);
    res.json({
      community: {
        id: c.id,
        slug: c.slug,
        name: c.name,
        description: c.description || '',
        avatar_url:
          c.avatar_url && c.avatar_url.startsWith('data:')
            ? `${origin}/api/communities/${c.id}/avatar`
            : c.avatar_url || '',
        banner_url: c.banner_url || '',
        creator_id: c.creator_id,
        join_mode: c.join_mode || 'open',
        rules,
        member_count: Number(c.live_member_count ?? c.member_count ?? 1),
        is_disabled: Boolean(c.is_disabled),
        only_mods_post: Boolean(c.only_mods_post),
        my_role: myMembership?.role || null,
        my_status: myMembership?.status || null,
        created_at: c.created_at,
      },
      posts,
      members,
    });
  });

  app.post('/api/communities/:id/join', requireAuth, async (req, res) => {
    const c = await db.get('SELECT * FROM communities WHERE id = ? OR slug = ?', req.params.id, req.params.id);
    if (!c) return res.status(404).json({ error: 'Community not found.' });
    if (Boolean(c.is_disabled)) {
      return res.status(403).json({ error: 'This community is currently disabled.' });
    }

    const existing = await db.get(
      'SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?',
      c.id,
      req.user.id
    );
    if (existing?.status === 'banned') {
      return res.status(403).json({ error: 'You cannot join this community.' });
    }
    if (existing?.status === 'active') {
      return res.json({ status: 'active', role: existing.role });
    }
    const nextStatus = c.join_mode === 'restricted' ? 'pending' : 'active';
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO community_members (community_id, user_id, role, status, created_at)
       VALUES (?, ?, 'member', ?, ?)
       ON CONFLICT (community_id, user_id) DO UPDATE SET status = excluded.status`,
      c.id,
      req.user.id,
      nextStatus,
      now
    );
    if (nextStatus === 'active') {
      await db.run(
        `UPDATE communities SET member_count = (SELECT COUNT(*) FROM community_members WHERE community_id = ? AND status = 'active') WHERE id = ?`,
        c.id,
        c.id
      );
    }
    res.json({ status: nextStatus, role: 'member' });
  });

  app.post('/api/communities/:id/leave', requireAuth, async (req, res) => {
    const c = await db.get('SELECT * FROM communities WHERE id = ? OR slug = ?', req.params.id, req.params.id);
    if (!c) return res.status(404).json({ error: 'Community not found.' });
    if (c.creator_id === req.user.id) {
      return res.status(400).json({ error: 'Community creator cannot leave their own community.' });
    }
    await db.run('DELETE FROM community_members WHERE community_id = ? AND user_id = ?', c.id, req.user.id);
    await db.run(
      'UPDATE users SET featured_community_id = NULL WHERE id = ? AND featured_community_id = ?',
      req.user.id,
      c.id
    );
    await db.run(
      `UPDATE communities SET member_count = (SELECT COUNT(*) FROM community_members WHERE community_id = ? AND status = 'active') WHERE id = ?`,
      c.id,
      c.id
    );
    res.json({ left: true });
  });

  app.patch('/api/communities/:id', requireAuth, async (req, res) => {
    const c = await db.get('SELECT * FROM communities WHERE id = ?', req.params.id);
    if (!c) return res.status(404).json({ error: 'Community not found.' });
    const myMem = await db.get(
      'SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?',
      c.id,
      req.user.id
    );
    if (!myMem || myMem.status !== 'active' || (myMem.role !== 'admin' && myMem.role !== 'moderator')) {
      return res.status(403).json({ error: 'Only community admins or moderators can update community settings.' });
    }
    if (req.body?.isDisabled !== undefined && myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only community admins can disable or enable the community.' });
    }
    const name = typeof req.body?.name === 'string' && req.body.name.trim().length >= 2 ? req.body.name.trim().slice(0, 60) : c.name;
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : c.description;
    const joinMode = req.body?.joinMode === 'restricted' || req.body?.joinMode === 'open' ? req.body.joinMode : c.join_mode;
    const isDisabled = typeof req.body?.isDisabled === 'boolean' ? (req.body.isDisabled ? 1 : 0) : Number(c.is_disabled || 0);
    const onlyModsPost = typeof req.body?.onlyModsPost === 'boolean' ? (req.body.onlyModsPost ? 1 : 0) : Number(c.only_mods_post || 0);
    let rulesJson = c.rules_json;
    if (Array.isArray(req.body?.rules)) {
      const cleanRules = req.body.rules.map((r) => String(r || '').trim().slice(0, 160)).filter(Boolean).slice(0, 10);
      rulesJson = JSON.stringify(cleanRules);
    }
    await db.run(
      'UPDATE communities SET name = ?, description = ?, join_mode = ?, rules_json = ?, is_disabled = ?, only_mods_post = ? WHERE id = ?',
      name,
      description,
      joinMode,
      rulesJson,
      isDisabled,
      onlyModsPost,
      c.id
    );
    invalidateCommunityPreviewCache(c.id);
    res.json({ ok: true, is_disabled: Boolean(isDisabled), only_mods_post: Boolean(onlyModsPost) });
  });

  app.delete('/api/communities/:id', requireAuth, async (req, res) => {
    const c = await db.get('SELECT * FROM communities WHERE id = ?', req.params.id);
    if (!c) return res.status(404).json({ error: 'Community not found.' });
    const myMem = await db.get(
      'SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?',
      c.id,
      req.user.id
    );
    if (!myMem || myMem.status !== 'active' || myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only community admins can delete this community.' });
    }
    await db.run('DELETE FROM posts WHERE community_id = ?', c.id);
    await db.run('DELETE FROM community_members WHERE community_id = ?', c.id);
    await db.run('DELETE FROM communities WHERE id = ?', c.id);
    invalidateCommunityPreviewCache(c.id);
    res.json({ deleted: true });
  });

  app.post('/api/communities/:id/members/:userId', requireAuth, async (req, res) => {
    const c = await db.get('SELECT * FROM communities WHERE id = ?', req.params.id);
    if (!c) return res.status(404).json({ error: 'Community not found.' });
    const myMem = await db.get(
      'SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?',
      c.id,
      req.user.id
    );
    if (!myMem || myMem.status !== 'active' || (myMem.role !== 'admin' && myMem.role !== 'moderator')) {
      return res.status(403).json({ error: 'Moderator or admin permission required.' });
    }
    const targetId = req.params.userId;
    if (targetId === c.creator_id) {
      return res.status(400).json({ error: 'Cannot modify the community creator.' });
    }
    const action = String(req.body?.action || '');
    if (action === 'approve') {
      await db.run("UPDATE community_members SET status = 'active' WHERE community_id = ? AND user_id = ?", c.id, targetId);
    } else if (action === 'promote_admin' && myMem.role === 'admin') {
      await db.run("UPDATE community_members SET role = 'admin' WHERE community_id = ? AND user_id = ?", c.id, targetId);
    } else if (action === 'promote_mod' && myMem.role === 'admin') {
      await db.run("UPDATE community_members SET role = 'moderator' WHERE community_id = ? AND user_id = ?", c.id, targetId);
    } else if (action === 'demote_member' && myMem.role === 'admin') {
      await db.run("UPDATE community_members SET role = 'member' WHERE community_id = ? AND user_id = ?", c.id, targetId);
    } else if (action === 'remove') {
      await db.run('DELETE FROM community_members WHERE community_id = ? AND user_id = ?', c.id, targetId);
    } else if (action === 'ban') {
      await db.run("UPDATE community_members SET status = 'banned' WHERE community_id = ? AND user_id = ?", c.id, targetId);
    } else {
      return res.status(400).json({ error: 'Invalid member action.' });
    }
    await db.run(
      `UPDATE communities SET member_count = (SELECT COUNT(*) FROM community_members WHERE community_id = ? AND status = 'active') WHERE id = ?`,
      c.id,
      c.id
    );
    res.json({ ok: true });
  });

  app.post('/api/communities/:id/pin/:postId', requireAuth, async (req, res) => {
    const c = await db.get('SELECT * FROM communities WHERE id = ?', req.params.id);
    if (!c) return res.status(404).json({ error: 'Community not found.' });
    const myMem = await db.get(
      'SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?',
      c.id,
      req.user.id
    );
    if (!myMem || myMem.status !== 'active' || (myMem.role !== 'admin' && myMem.role !== 'moderator')) {
      return res.status(403).json({ error: 'Only community mods can pin posts.' });
    }
    const post = await db.get('SELECT id, is_community_pinned FROM posts WHERE id = ? AND community_id = ?', req.params.postId, c.id);
    if (!post) return res.status(404).json({ error: 'Post not found in this community.' });
    await db.run('UPDATE posts SET is_community_pinned = 0 WHERE community_id = ?', c.id);
    if (!post.is_community_pinned) {
      await db.run('UPDATE posts SET is_community_pinned = 1 WHERE id = ?', post.id);
    }
    res.json({ pinned: !post.is_community_pinned });
  });

  app.get('/c/:slugOrId', async (req, res) => {
    const c = await db.get(
      'SELECT id, slug, name, description, avatar_url, join_mode, member_count, is_disabled FROM communities WHERE id = ? OR slug = ?',
      req.params.slugOrId,
      req.params.slugOrId
    );
    if (!c || c.is_disabled) return res.status(404).send('Community not found');
    const origin = getPublicOrigin(req);
    const webUrl = `${origin}/?community=${encodeURIComponent(c.slug || c.id)}`;
    const version = computePreviewVersion('community', c.id, c.avatar_url);
    const isRestricted = c.join_mode === 'private' || c.join_mode === 'restricted' || c.join_mode === 'approval';
    const title = `${c.name} · Boo Community`;
    const description = isRestricted
      ? `${c.name} is a ${c.join_mode} community on Boo. Open Boo to view or request access.`
      : (c.description || '').trim() || `${Number(c.member_count || 1)} members on Boo`;
    const ogImg = `${origin}/api/communities/${encodeURIComponent(c.id)}/avatar?v=${encodeURIComponent(version)}`;
    const androidIntentUrl = `intent://c/${encodeURIComponent(c.slug || c.id)}#Intent;scheme=boo;package=ng.boo.app;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    return res.send(
      renderOgPageHtml({
        title,
        description,
        canonicalUrl: `${origin}/c/${c.slug || c.id}`,
        imageUrl: ogImg,
        imageWidth: 400,
        imageHeight: 400,
        imageAlt: title,
        ogType: 'website',
        twitterCard: 'summary',
        webUrl,
        androidIntentUrl,
        headingText: `Opening ${c.name} on Boo…`,
        buttonLabel: 'Open Community in Boo',
      })
    );
  });

  // ---------------------------------------------------------------------------
  // 2. GROUP CHATS (Verified users create; disappearing msgs + up to 5 pinned)
  // ---------------------------------------------------------------------------
  const createGroupSchema = z.object({
    name: z.string().trim().min(2, 'Group name must be at least 2 characters.').max(60),
    description: z.string().trim().max(240).optional().default(''),
    avatarUrl: z.string().max(2_000_000).optional().default(''),
    memberIds: z.array(z.string()).max(50).optional().default([]),
    disappearingSeconds: z.number().int().min(0).max(2592000).optional().default(0),
  });

  app.get('/api/groups', requireAuth, async (req, res) => {
    const nowIso = new Date().toISOString();
    const groups = await db.all(
      `SELECT g.*, gm.role as my_role, gm.muted as my_muted,
              (SELECT COUNT(*) FROM group_chat_members m WHERE m.group_id = g.id) as member_count
       FROM group_chats g
       JOIN group_chat_members gm ON gm.group_id = g.id AND gm.user_id = ?
       ORDER BY g.created_at DESC`,
      req.user.id
    );

    const origin = getPublicOrigin(req);
    const enriched = await Promise.all(
      groups.map(async (g) => {
        const lastMsg = await db.get(
          `SELECT m.content, m.media_type, m.created_at, u.display_alias as sender_alias
           FROM group_chat_messages m
           JOIN users u ON u.id = m.sender_id
           WHERE m.group_id = ? AND (m.expires_at IS NULL OR m.expires_at > ?)
           ORDER BY m.created_at DESC LIMIT 1`,
          g.id,
          nowIso
        );
        const memberAvatars = await db.all(
          `SELECT u.id, u.display_alias, u.avatar_url
           FROM group_chat_members gm
           JOIN users u ON u.id = gm.user_id
           WHERE gm.group_id = ?
           ORDER BY (gm.role = 'admin') DESC, gm.joined_at ASC
           LIMIT 3`,
          g.id
        );
        let parsedRules = [];
        try {
          parsedRules = JSON.parse(g.rules_json || '[]');
          if (!Array.isArray(parsedRules)) parsedRules = [];
        } catch {
          parsedRules = [];
        }
        return {
          ...g,
          member_count: Number(g.member_count || 1),
          invite_enabled: Boolean(g.invite_enabled),
          block_screenshots: Boolean(g.block_screenshots),
          rules: parsedRules,
          only_admins_send: Boolean(g.only_admins_send),
          only_admins_pin: Boolean(g.only_admins_pin),
          allow_member_invites: g.allow_member_invites === undefined ? true : Boolean(g.allow_member_invites),
          my_muted: Boolean(g.my_muted),
          avatar_url:
            g.avatar_url && g.avatar_url.startsWith('data:')
              ? `${origin}/api/groups/${g.id}/avatar`
              : g.avatar_url || '',
          member_avatars: memberAvatars,
          typing_users: getGroupTypingUsers(g.id, req.user.id),
          last_message: lastMsg
            ? {
                text:
                  lastMsg.content ||
                  (lastMsg.media_type === 'image' ? '📷 Photo' : lastMsg.media_type === 'video' ? '🎬 Video' : '📎 Media'),
                sender_alias: lastMsg.sender_alias,
                created_at: lastMsg.created_at,
              }
            : null,
        };
      })
    );

    res.json({ groups: enriched });
  });

  app.get('/api/groups/:id/avatar', async (req, res) => {
    const g = await db.get(
      'SELECT id, name, avatar_url, invite_enabled, is_disabled FROM group_chats WHERE id = ? OR invite_code = ?',
      req.params.id,
      req.params.id
    );
    if (!g || g.is_disabled || !g.invite_enabled) {
      return res.status(404).end();
    }
    const version = computePreviewVersion('group', g.id, g.avatar_url);
    const etag = `W/"group-${g.id}-${version}"`;
    const cacheHeader = req.query.v
      ? 'public, max-age=86400, immutable'
      : 'public, max-age=300, stale-while-revalidate=3600';

    if (req.headers['if-none-match'] === etag) {
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', cacheHeader);
      return res.status(304).end();
    }

    res.setHeader('ETag', etag);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

    const av = String(g.avatar_url || '').trim();
    if (av.startsWith('data:image/')) {
      const m = /^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i.exec(av);
      if (m && isSafeMediaMime(m[1])) {
        res.setHeader('Content-Type', m[1].toLowerCase());
        res.setHeader('Cache-Control', cacheHeader);
        return res.send(Buffer.from(m[2], 'base64'));
      }
    }
    if (av.startsWith('http://') || av.startsWith('https://')) {
      const check = validateSafeBrowserUrl(av);
      if (check.ok) {
        return res.redirect(302, check.normalized);
      }
    }
    const initials = (g.name || 'G').slice(0, 2);
    const png = generateBrandedFallbackPng({ width: 400, height: 400, initials, mode: 'monogram' });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', cacheHeader);
    return res.send(png);
  });

  app.post('/api/groups', requireAuth, async (req, res) => {
    if (!isVerifiedUser(req.user)) {
      return res.status(403).json({ error: 'Only verified accounts can create a Group Chat.' });
    }
    const parsed = createGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid group details.' });
    }
    const { name, description, avatarUrl, memberIds, disappearingSeconds } = parsed.data;
    if (avatarUrl) {
      const v = await inspectImagePayloadStrong(avatarUrl, { context: 'avatar', requireFace: false });
      if (!v.ok) return res.status(422).json({ error: v.error });
    }
    const id = generateId();
    const inviteCode = crypto.randomBytes(5).toString('hex');
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO group_chats (id, name, description, avatar_url, creator_id, invite_code, invite_enabled, disappearing_seconds, block_screenshots, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, ?)`,
      id,
      name,
      description,
      avatarUrl,
      req.user.id,
      inviteCode,
      disappearingSeconds,
      now
    );
    await db.run(
      `INSERT INTO group_chat_members (group_id, user_id, role, muted, joined_at)
       VALUES (?, ?, 'admin', 0, ?)`,
      id,
      req.user.id,
      now
    );
    const uniqueMembers = Array.from(new Set(memberIds.filter((uid) => uid && uid !== req.user.id)));
    for (const uid of uniqueMembers) {
      const exists = await db.get('SELECT id FROM users WHERE id = ?', uid);
      if (exists) {
        await db.run(
          `INSERT INTO group_chat_members (group_id, user_id, role, muted, joined_at)
           VALUES (?, ?, 'member', 0, ?) ON CONFLICT DO NOTHING`,
          id,
          uid,
          now
        );
      }
    }
    res.status(201).json({
      group: {
        id,
        name,
        description,
        avatar_url: avatarUrl,
        creator_id: req.user.id,
        invite_code: inviteCode,
        invite_enabled: true,
        disappearing_seconds: disappearingSeconds,
        block_screenshots: false,
        my_role: 'admin',
        created_at: now,
      },
    });
  });

  app.get('/api/groups/:id', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get(
      'SELECT role, muted FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      g.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'You are not a member of this group.' });

    const nowIso = new Date().toISOString();
    const rawMessagesAll = await db.all(
      `SELECT m.*, u.display_alias as sender_alias, u.username as sender_username, u.avatar_url as sender_avatar,
              u.avatar_shape as sender_avatar_shape, u.kyc_status as sender_kyc, u.org_verified as sender_org_verified
       FROM group_chat_messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.group_id = ? AND (m.expires_at IS NULL OR m.expires_at > ?)
       ORDER BY m.created_at ASC
       LIMIT 120`,
      g.id,
      nowIso
    );

    const rawMessages = rawMessagesAll.filter((m) => {
      try {
        const hidden = JSON.parse(m.hidden_for_users || '[]');
        return !Array.isArray(hidden) || !hidden.includes(req.user.id);
      } catch {
        return true;
      }
    });

    const msgIds = rawMessages.map((m) => m.id);
    const otherMsgIds = rawMessages.filter((m) => m.sender_id !== req.user.id).map((m) => m.id);
    if (otherMsgIds.length > 0) {
      for (const mid of otherMsgIds) {
        await db
          .run(
            `INSERT INTO group_chat_message_reads (group_id, message_id, user_id, seen_at)
             VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
            g.id,
            mid,
            req.user.id,
            nowIso
          )
          .catch(() => {});
      }
    }

    const seenByMap = new Map();
    if (msgIds.length > 0) {
      const placeholders = msgIds.map(() => '?').join(',');
      const readRows = await db
        .all(
          `SELECT r.message_id, r.user_id, r.seen_at, u.display_alias, u.username, u.avatar_url
           FROM group_chat_message_reads r
           JOIN users u ON u.id = r.user_id
           WHERE r.message_id IN (${placeholders})
           ORDER BY r.seen_at ASC`,
          ...msgIds
        )
        .catch(() => []);
      for (const r of readRows) {
        if (!seenByMap.has(r.message_id)) seenByMap.set(r.message_id, []);
        seenByMap.get(r.message_id).push({
          user_id: r.user_id,
          display_alias: r.display_alias,
          username: r.username,
          avatar_url: r.avatar_url || '',
          seen_at: r.seen_at,
        });
      }
    }

    const msgMap = new Map(rawMessages.map((m) => [m.id, m]));
    const groupReactionsMap = await loadMessageReactionsMap(
      db,
      'group',
      msgIds,
      req.user.id
    );
    const messages = rawMessages.map((m) => {
      const replyTarget = m.reply_to_id ? msgMap.get(m.reply_to_id) : null;
      const seenList = (seenByMap.get(m.id) || []).filter((s) => s.user_id !== m.sender_id);
      return {
        ...m,
        is_pinned: Boolean(m.is_pinned),
        deleted_for_everyone: Boolean(m.deleted_for_everyone),
        reactions: groupReactionsMap.get(m.id) || [],
        seen_count: seenList.length,
        seen_by: seenList,
        poll: formatGroupPoll(m.poll_json, req.user.id),
        reply_to: replyTarget
          ? {
              id: replyTarget.id,
              sender_alias: replyTarget.sender_alias,
              content: replyTarget.content,
              media_type: replyTarget.media_type,
            }
          : null,
      };
    });

    const pinnedMessages = messages
      .filter((m) => m.is_pinned)
      .sort((a, b) => String(b.pinned_at || b.created_at).localeCompare(String(a.pinned_at || a.created_at)))
      .slice(0, 5);

    const members = await db.all(
      `SELECT u.id, u.display_alias, u.username, u.avatar_url, u.kyc_status, u.org_verified, gm.role, gm.joined_at
       FROM group_chat_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY (gm.role = 'admin') DESC, gm.joined_at ASC`,
      g.id
    );

    let parsedRules = [];
    try {
      parsedRules = JSON.parse(g.rules_json || '[]');
      if (!Array.isArray(parsedRules)) parsedRules = [];
    } catch {
      parsedRules = [];
    }

    const origin = getPublicOrigin(req);
    res.json({
      group: {
        ...g,
        invite_enabled: Boolean(g.invite_enabled),
        block_screenshots: Boolean(g.block_screenshots),
        rules: parsedRules,
        only_admins_send: Boolean(g.only_admins_send),
        only_admins_pin: Boolean(g.only_admins_pin),
        allow_member_invites: g.allow_member_invites === undefined ? true : Boolean(g.allow_member_invites),
        is_disabled: Boolean(g.is_disabled),
        my_role: myMem.role,
        my_muted: Boolean(myMem.muted),
        member_count: members.length,
        avatar_url:
          g.avatar_url && g.avatar_url.startsWith('data:')
            ? `${origin}/api/groups/${g.id}/avatar`
            : g.avatar_url || '',
      },
      messages,
      pinnedMessages,
      members,
      typingUsers: getGroupTypingUsers(g.id, req.user.id),
    });
  });

  app.post('/api/groups/:id/typing', requireAuth, async (req, res) => {
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    setGroupTyping(req.params.id, req.user.id, req.user.display_alias, req.user.avatar_url || '', req.user.avatar_shape || 'auto', Boolean(req.body?.typing));
    res.json({ ok: true });
  });

  app.post('/api/groups/:id/messages', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      g.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'You are not a member of this group.' });
    if (Boolean(g.is_disabled)) {
      return res.status(403).json({ error: 'This group chat is currently disabled.' });
    }
    if (Boolean(g.only_admins_send) && myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can send messages in this group.' });
    }
    setGroupTyping(g.id, req.user.id, req.user.display_alias, req.user.avatar_url || '', req.user.avatar_shape || 'auto', false);

    let content = String(req.body?.content || '').trim();
    const mediaUrl = typeof req.body?.mediaUrl === 'string' ? req.body.mediaUrl.trim() : '';
    let mediaType = ['text', 'image', 'video', 'gif', 'voice', 'poll'].includes(req.body?.mediaType)
      ? req.body.mediaType
      : mediaUrl
        ? 'image'
        : 'text';
    const replyToId = typeof req.body?.replyToId === 'string' && req.body.replyToId.trim() ? req.body.replyToId.trim() : null;

    let pollJson = null;
    if (req.body?.poll && typeof req.body.poll === 'object') {
      const q = String(req.body.poll.question || '').trim().slice(0, 180);
      const opts = Array.isArray(req.body.poll.options)
        ? req.body.poll.options.map((o) => String(o || '').trim().slice(0, 80)).filter(Boolean).slice(0, 4)
        : [];
      if (q.length < 2 || opts.length < 2) {
        return res.status(400).json({ error: 'Poll question and at least 2 options are required.' });
      }
      pollJson = JSON.stringify({ question: q, options: opts, votesByUser: {} });
      mediaType = 'poll';
      content = q;
    }

    if (!content && !mediaUrl && !pollJson) {
      return res.status(400).json({ error: 'Message text or media is required.' });
    }
    if (content.length > 1000) {
      return res.status(400).json({ error: 'Message cannot exceed 1000 characters.' });
    }
    if (mediaUrl && mediaUrl.startsWith('data:')) {
      if (mediaType === 'image' || mediaType === 'gif') {
        const v = await inspectImagePayloadStrong(mediaUrl, { context: 'dm', requireFace: false });
        if (!v.ok) return res.status(422).json({ error: v.error });
      } else if (mediaType === 'video') {
        const v = await inspectVideoPayloadStrong(mediaUrl, {});
        if (!v.ok) return res.status(422).json({ error: v.error });
      }
    }

    const id = generateId();
    const now = new Date().toISOString();
    const ttl = Number(g.disappearing_seconds || 0);
    const expiresAt = ttl > 0 ? new Date(Date.now() + ttl * 1000).toISOString() : null;

    await db.run(
      `INSERT INTO group_chat_messages (id, group_id, sender_id, content, media_url, media_type, reply_to_id, is_pinned, expires_at, poll_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      id,
      g.id,
      req.user.id,
      content,
      mediaUrl,
      mediaType,
      replyToId,
      expiresAt,
      pollJson,
      now
    );

    if (createNotification) {
      const members = await db.all(
        'SELECT user_id, muted FROM group_chat_members WHERE group_id = ? AND user_id != ?',
        g.id,
        req.user.id
      );
      const bodyPreview = `${req.user.display_alias}: ${mediaType === 'poll' ? `📊 ${content}` : content || (mediaType === 'gif' ? 'Sent a GIF' : 'Sent media')}`;
      await Promise.all(
        members
          .filter((m) => !m.muted)
          .map((m) =>
            createNotification(db, {
              userId: m.user_id,
              actorId: req.user.id,
              type: 'MESSAGE',
              title: g.name,
              body: bodyPreview,
              targetId: g.id,
            }).catch(() => {})
          )
      );
    }

    res.status(201).json({
      message: {
        id,
        group_id: g.id,
        sender_id: req.user.id,
        sender_alias: req.user.display_alias,
        sender_username: req.user.username,
        sender_avatar: req.user.avatar_url || '',
        content,
        media_url: mediaUrl,
        media_type: mediaType,
        reply_to_id: replyToId,
        is_pinned: false,
        expires_at: expiresAt,
        poll: formatGroupPoll(pollJson, req.user.id),
        created_at: now,
      },
    });
  });

  app.post('/api/groups/:id/members', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get('SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
    const allowMembers = g.allow_member_invites === undefined ? true : Boolean(g.allow_member_invites);
    if (!myMem || (myMem.role !== 'admin' && !allowMembers)) {
      return res.status(403).json({ error: 'Only group admins can add members.' });
    }
    const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds : req.body?.userId ? [req.body.userId] : [];
    const now = new Date().toISOString();
    let added = 0;
    for (const uid of userIds.slice(0, 30)) {
      const exists = await db.get('SELECT id FROM users WHERE id = ?', uid);
      if (exists) {
        await db.run(
          `INSERT INTO group_chat_members (group_id, user_id, role, muted, joined_at)
           VALUES (?, ?, 'member', 0, ?) ON CONFLICT DO NOTHING`,
          g.id,
          uid,
          now
        );
        added += 1;
      }
    }
    res.json({ added });
  });

  app.delete('/api/groups/:id/members/:userId', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get('SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
    const isSelf = req.params.userId === req.user.id;
    if (!isSelf && (!myMem || myMem.role !== 'admin')) {
      return res.status(403).json({ error: 'Only admins can remove other members.' });
    }
    if (req.params.userId === g.creator_id) {
      return res.status(400).json({ error: 'Group creator cannot be removed.' });
    }
    await db.run('DELETE FROM group_chat_members WHERE group_id = ? AND user_id = ?', g.id, req.params.userId);
    res.json({ removed: true });
  });

  app.patch('/api/groups/:id/settings', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get('SELECT role, muted FROM group_chat_members WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });

    if (typeof req.body?.muted === 'boolean') {
      await db.run(
        'UPDATE group_chat_members SET muted = ? WHERE group_id = ? AND user_id = ?',
        req.body.muted ? 1 : 0,
        g.id,
        req.user.id
      );
    }

    const adminFields = [
      'name',
      'description',
      'rules',
      'disappearingSeconds',
      'blockScreenshots',
      'inviteEnabled',
      'regenerateInvite',
      'onlyAdminsSend',
      'onlyAdminsPin',
      'allowMemberInvites',
      'isDisabled',
    ];
    const touchesAdmin = adminFields.some((f) => req.body?.[f] !== undefined);
    if (touchesAdmin && myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can update group settings.' });
    }

    const nextName = typeof req.body?.name === 'string' && req.body.name.trim().length >= 2 ? req.body.name.trim().slice(0, 60) : g.name;
    const nextDescription =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : g.description;
    let nextRulesJson = g.rules_json || '[]';
    if (Array.isArray(req.body?.rules)) {
      const cleanRules = req.body.rules
        .map((r) => String(r || '').trim().slice(0, 140))
        .filter(Boolean)
        .slice(0, 10);
      nextRulesJson = JSON.stringify(cleanRules);
    }
    const nextDisappearing =
      typeof req.body?.disappearingSeconds === 'number'
        ? Math.max(0, Math.min(2592000, Math.round(req.body.disappearingSeconds)))
        : g.disappearing_seconds;
    const nextBlockSs =
      typeof req.body?.blockScreenshots === 'boolean' ? (req.body.blockScreenshots ? 1 : 0) : g.block_screenshots;
    const nextInviteEnabled =
      typeof req.body?.inviteEnabled === 'boolean' ? (req.body.inviteEnabled ? 1 : 0) : g.invite_enabled;
    const nextInviteCode = req.body?.regenerateInvite ? crypto.randomBytes(5).toString('hex') : g.invite_code;
    const nextOnlyAdminsSend =
      typeof req.body?.onlyAdminsSend === 'boolean' ? (req.body.onlyAdminsSend ? 1 : 0) : Number(g.only_admins_send || 0);
    const nextOnlyAdminsPin =
      typeof req.body?.onlyAdminsPin === 'boolean' ? (req.body.onlyAdminsPin ? 1 : 0) : Number(g.only_admins_pin || 0);
    const nextAllowMemberInvites =
      typeof req.body?.allowMemberInvites === 'boolean'
        ? req.body.allowMemberInvites
          ? 1
          : 0
        : g.allow_member_invites === undefined
          ? 1
          : Number(g.allow_member_invites);
    const nextIsDisabled =
      typeof req.body?.isDisabled === 'boolean' ? (req.body.isDisabled ? 1 : 0) : Number(g.is_disabled || 0);

    await db.run(
      `UPDATE group_chats
       SET name = ?, description = ?, rules_json = ?, disappearing_seconds = ?, block_screenshots = ?, invite_enabled = ?, invite_code = ?,
           only_admins_send = ?, only_admins_pin = ?, allow_member_invites = ?, is_disabled = ?
       WHERE id = ?`,
      nextName,
      nextDescription,
      nextRulesJson,
      nextDisappearing,
      nextBlockSs,
      nextInviteEnabled,
      nextInviteCode,
      nextOnlyAdminsSend,
      nextOnlyAdminsPin,
      nextAllowMemberInvites,
      nextIsDisabled,
      g.id
    );
    invalidateGroupPreviewCache(g.id);
    let parsedRules = [];
    try {
      parsedRules = JSON.parse(nextRulesJson || '[]');
    } catch {
      parsedRules = [];
    }
    res.json({
      ok: true,
      name: nextName,
      description: nextDescription,
      rules: Array.isArray(parsedRules) ? parsedRules : [],
      invite_code: nextInviteCode,
      invite_enabled: Boolean(nextInviteEnabled),
      disappearing_seconds: nextDisappearing,
      block_screenshots: Boolean(nextBlockSs),
      only_admins_send: Boolean(nextOnlyAdminsSend),
      only_admins_pin: Boolean(nextOnlyAdminsPin),
      allow_member_invites: Boolean(nextAllowMemberInvites),
      is_disabled: Boolean(nextIsDisabled),
    });
  });

  app.post('/api/groups/:id/members/:userId/role', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get('SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
    if (!myMem || myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can change member roles.' });
    }
    const targetId = req.params.userId;
    if (targetId === g.creator_id) {
      return res.status(400).json({ error: 'Cannot change the group creator role.' });
    }
    const role = String(req.body?.role || '');
    if (!['admin', 'moderator', 'member'].includes(role)) {
      return res.status(400).json({ error: 'Role must be admin, moderator, or member.' });
    }
    await db.run(
      'UPDATE group_chat_members SET role = ? WHERE group_id = ? AND user_id = ?',
      role,
      g.id,
      targetId
    );
    res.json({ ok: true, role });
  });

  app.delete('/api/groups/:id', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get('SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
    if (!myMem || myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can delete this group.' });
    }
    await db.run('DELETE FROM group_chat_messages WHERE group_id = ?', g.id);
    await db.run('DELETE FROM group_chat_members WHERE group_id = ?', g.id);
    await db.run('DELETE FROM group_chats WHERE id = ?', g.id);
    res.json({ deleted: true });
  });

  app.post('/api/groups/join/:inviteCode', requireAuth, async (req, res) => {
    const g = await db.get('SELECT * FROM group_chats WHERE invite_code = ?', req.params.inviteCode);
    if (!g || !g.invite_enabled) {
      return res.status(404).json({ error: 'Group invite link is invalid or disabled.' });
    }
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO group_chat_members (group_id, user_id, role, muted, joined_at)
       VALUES (?, ?, 'member', 0, ?) ON CONFLICT DO NOTHING`,
      g.id,
      req.user.id,
      now
    );
    res.json({ groupId: g.id, name: g.name });
  });

  app.post('/api/groups/:id/messages/:msgId/pin', requireAuth, async (req, res) => {
    const g = await db.get('SELECT id, only_admins_pin FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    if (Boolean(g.only_admins_pin) && myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can pin messages.' });
    }
    const msg = await db.get('SELECT id, is_pinned FROM group_chat_messages WHERE id = ? AND group_id = ?', req.params.msgId, req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.is_pinned) return res.json({ pinned: true });

    const countRow = await db.get(
      'SELECT COUNT(*) as c FROM group_chat_messages WHERE group_id = ? AND is_pinned = 1',
      req.params.id
    );
    if (Number(countRow?.c || 0) >= 5) {
      return res.status(400).json({ error: 'Maximum of 5 pinned messages reached in this group. Unpin one first.' });
    }
    await db.run(
      'UPDATE group_chat_messages SET is_pinned = 1, pinned_at = ?, pinned_by = ? WHERE id = ?',
      new Date().toISOString(),
      req.user.id,
      msg.id
    );
    res.json({ pinned: true });
  });

  app.delete('/api/groups/:id/messages/:msgId/pin', requireAuth, async (req, res) => {
    const g = await db.get('SELECT id, only_admins_pin FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    if (Boolean(g.only_admins_pin) && myMem.role !== 'admin') {
      return res.status(403).json({ error: 'Only group admins can unpin messages.' });
    }
    await db.run(
      'UPDATE group_chat_messages SET is_pinned = 0, pinned_at = NULL, pinned_by = NULL WHERE id = ? AND group_id = ?',
      req.params.msgId,
      req.params.id
    );
    res.json({ pinned: false });
  });

  app.patch('/api/groups/:id/messages/:msgId', requireAuth, async (req, res) => {
    const g = await db.get('SELECT id, is_disabled FROM group_chats WHERE id = ?', req.params.id);
    if (!g) return res.status(404).json({ error: 'Group not found.' });
    if (Boolean(g.is_disabled)) {
      return res.status(403).json({ error: 'This group chat is currently disabled.' });
    }
    const msg = await db.get(
      'SELECT id, sender_id FROM group_chat_messages WHERE id = ? AND group_id = ?',
      req.params.msgId,
      req.params.id
    );
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.sender_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own messages.' });
    }
    const content = String(req.body?.content || '').trim();
    if (!content) {
      return res.status(400).json({ error: 'Message text cannot be empty.' });
    }
    if (content.length > 1000) {
      return res.status(400).json({ error: 'Message cannot exceed 1000 characters.' });
    }
    const now = new Date().toISOString();
    await db.run(
      'UPDATE group_chat_messages SET content = ?, edited_at = ? WHERE id = ?',
      content,
      now,
      msg.id
    );
    res.json({ ok: true, id: msg.id, content, edited_at: now });
  });

  app.delete('/api/groups/:id/messages/:msgId', requireAuth, async (req, res) => {
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    const msg = await db.get(
      'SELECT * FROM group_chat_messages WHERE id = ? AND group_id = ?',
      req.params.msgId,
      req.params.id
    );
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const scope = String(req.query?.scope || req.body?.scope || 'me');
    if (scope === 'everyone') {
      if (msg.sender_id !== req.user.id && myMem.role !== 'admin') {
        return res.status(403).json({ error: 'Only the sender or group admin can delete for everyone.' });
      }
      if (msg.deleted_for_everyone) {
        return res.status(400).json({ error: 'This message was already deleted for everyone. You can only delete it for yourself.' });
      }
      await db.run(
        "UPDATE group_chat_messages SET deleted_for_everyone = 1, content = '', media_url = '', media_type = 'text', poll_json = NULL, is_pinned = 0, pinned_at = NULL, pinned_by = NULL WHERE id = ?",
        msg.id
      );
      await db.run("DELETE FROM message_reactions WHERE message_type = 'group' AND message_id = ?", msg.id).catch(() => {});
      return res.json({ deleted: true, scope: 'everyone', id: msg.id });
    }
    let hidden = [];
    try {
      hidden = JSON.parse(msg.hidden_for_users || '[]');
      if (!Array.isArray(hidden)) hidden = [];
    } catch {
      hidden = [];
    }
    if (!hidden.includes(req.user.id)) hidden.push(req.user.id);
    await db.run('UPDATE group_chat_messages SET hidden_for_users = ? WHERE id = ?', JSON.stringify(hidden), msg.id);
    res.json({ deleted: true, scope: 'me', id: msg.id });
  });

  app.post('/api/groups/:id/messages/:msgId/vote', requireAuth, async (req, res) => {
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    const msg = await db.get(
      'SELECT id, poll_json FROM group_chat_messages WHERE id = ? AND group_id = ?',
      req.params.msgId,
      req.params.id
    );
    if (!msg || !msg.poll_json) return res.status(404).json({ error: 'Poll not found.' });
    let parsed;
    try {
      parsed = JSON.parse(msg.poll_json);
    } catch {
      return res.status(400).json({ error: 'Invalid poll data.' });
    }
    const optionIndex = Number(req.body?.optionIndex);
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= (parsed.options?.length || 0)) {
      return res.status(400).json({ error: 'Invalid poll option.' });
    }
    const votesByUser = parsed.votesByUser && typeof parsed.votesByUser === 'object' ? { ...parsed.votesByUser } : {};
    votesByUser[req.user.id] = optionIndex;
    const nextPollJson = JSON.stringify({ ...parsed, votesByUser });
    await db.run('UPDATE group_chat_messages SET poll_json = ? WHERE id = ?', nextPollJson, msg.id);
    res.json({ poll: formatGroupPoll(nextPollJson, req.user.id) });
  });

  app.get('/api/groups/:id/messages/:msgId/reactions', requireAuth, async (req, res) => {
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    const reactors = await loadMessageReactionDetails(db, 'group', req.params.msgId, req.user.id);
    res.json({ reactors });
  });

  app.post('/api/groups/:id/messages/:msgId/reactions', requireAuth, async (req, res) => {
    const myMem = await db.get(
      'SELECT role FROM group_chat_members WHERE group_id = ? AND user_id = ?',
      req.params.id,
      req.user.id
    );
    if (!myMem) return res.status(403).json({ error: 'Not a group member.' });
    const msg = await db.get(
      'SELECT id FROM group_chat_messages WHERE id = ? AND group_id = ?',
      req.params.msgId,
      req.params.id
    );
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const result = await toggleMessageReaction(db, {
      messageType: 'group',
      messageId: msg.id,
      userId: req.user.id,
      emoji: req.body?.emoji,
    });
    res.json({ ok: true, ...result });
  });

  app.get('/g/:inviteCode', async (req, res) => {
    const g = await db.get(
      `SELECT g.id, g.name, g.description, g.avatar_url, g.invite_code, g.invite_enabled, g.is_disabled,
              (SELECT COUNT(*) FROM group_chat_members m WHERE m.group_id = g.id) as member_count
       FROM group_chats g WHERE g.invite_code = ?`,
      req.params.inviteCode
    );
    if (!g || g.is_disabled || !g.invite_enabled) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(410).send('<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Invite Unavailable · Boo</title></head><body style="background:#0E1116;color:#F3F5F8;font-family:Inter,sans-serif;display:grid;place-items:center;min-height:100vh;"><p>This group invitation is no longer available.</p></body></html>');
    }
    const origin = getPublicOrigin(req);
    const webUrl = `${origin}/?groupInvite=${encodeURIComponent(g.invite_code)}`;
    const version = computePreviewVersion('group', g.id, g.avatar_url);
    const title = `${g.name} · Boo Group Chat`;
    const description = (g.description || '').trim()
      ? `${g.description.trim()} · ${Number(g.member_count || 1)} members on Boo`
      : `Join ${g.name} (${Number(g.member_count || 1)} members) on Boo`;
    const ogImg = `${origin}/api/groups/${encodeURIComponent(g.id)}/avatar?v=${encodeURIComponent(version)}`;
    const androidIntentUrl = `intent://g/${encodeURIComponent(g.invite_code)}#Intent;scheme=boo;package=ng.boo.app;S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    return res.send(
      renderOgPageHtml({
        title,
        description,
        canonicalUrl: `${origin}/g/${g.invite_code}`,
        imageUrl: ogImg,
        imageWidth: 400,
        imageHeight: 400,
        imageAlt: title,
        ogType: 'website',
        twitterCard: 'summary',
        webUrl,
        androidIntentUrl,
        headingText: `Opening ${g.name} on Boo…`,
        buttonLabel: 'Join Group on Boo',
      })
    );
  });

  // ---------------------------------------------------------------------------
  // 3. CUSTOM & LIVE/ANIMATED EMOJIS (Discord-style)
  // ---------------------------------------------------------------------------
  app.get('/api/emojis', requireAuth, async (req, res) => {
    const communityId = typeof req.query.communityId === 'string' ? req.query.communityId : null;
    const rows = await db.all(
      `SELECT id, shortcode, image_url, is_animated, creator_id, community_id, created_at
       FROM custom_emojis
       WHERE community_id IS NULL OR community_id = ?
       ORDER BY created_at DESC
       LIMIT 120`,
      communityId || ''
    );
    const isPremium = isVerifiedUser(req.user);
    const mapped = rows.map((e) => ({ ...e, is_animated: Boolean(e.is_animated) }));
    const myEmojis = isPremium
      ? mapped.filter((e) => e.creator_id === req.user.id)
      : [];
    res.set('Cache-Control', 'private, max-age=60');
    res.json({
      emojis: mapped,
      myEmojis,
      isPremium,
    });
  });

  app.post('/api/emojis', requireAuth, async (req, res) => {
    if (!isVerifiedUser(req.user)) {
      return res.status(403).json({ error: 'Custom emojis are a Verified (Premium) feature.' });
    }
    const rawCode = String(req.body?.shortcode || '').trim().toLowerCase().replace(/^:+|:+$/g, '');
    if (!/^[a-z0-9_]{2,24}$/.test(rawCode)) {
      return res.status(400).json({ error: 'Emoji name must be 2-24 lowercase letters, numbers, or underscores.' });
    }
    let imageUrl = String(req.body?.imageUrl || '').trim();
    if (!imageUrl || (!imageUrl.startsWith('data:image/') && !imageUrl.startsWith('https://'))) {
      return res.status(400).json({ error: 'Upload a PNG, WebP, or animated GIF emoji.' });
    }
    if (imageUrl.startsWith('data:image/')) {
      const m = /^data:(image\/[a-z0-9+.-]+);base64,/i.exec(imageUrl);
      if (!m || !isSafeMediaMime(m[1])) {
        return res.status(400).json({ error: 'Unsupported emoji image format. Use PNG, WebP, or GIF (SVG is not allowed).' });
      }
    } else if (imageUrl.startsWith('https://')) {
      const urlCheck = validateSafeBrowserUrl(imageUrl);
      if (!urlCheck.ok || urlCheck.url?.protocol !== 'https:') {
        return res.status(400).json({ error: 'Invalid emoji image URL.' });
      }
      imageUrl = urlCheck.normalized;
    }
    if (imageUrl.length > 850_000) {
      return res.status(400).json({ error: 'Emoji image must be under 600 KB.' });
    }
    const existing = await db.get('SELECT id FROM custom_emojis WHERE LOWER(shortcode) = ?', rawCode);
    if (existing) {
      return res.status(409).json({ error: `:${rawCode}: is already taken.` });
    }
    const isAnimated =
      Boolean(req.body?.isAnimated) ||
      imageUrl.startsWith('data:image/gif') ||
      imageUrl.toLowerCase().includes('.gif');
    const communityId = typeof req.body?.communityId === 'string' && req.body.communityId ? req.body.communityId : null;
    const id = generateId();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO custom_emojis (id, shortcode, image_url, is_animated, creator_id, community_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      rawCode,
      imageUrl,
      isAnimated ? 1 : 0,
      req.user.id,
      communityId,
      now
    );
    res.status(201).json({
      emoji: {
        id,
        shortcode: rawCode,
        image_url: imageUrl,
        is_animated: isAnimated,
        creator_id: req.user.id,
        community_id: communityId,
        created_at: now,
      },
    });
  });

  app.delete('/api/emojis/:id', requireAuth, async (req, res) => {
    const row = await db.get('SELECT creator_id FROM custom_emojis WHERE id = ?', req.params.id);
    if (!row) return res.status(404).json({ error: 'Emoji not found.' });
    if (row.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete emojis you created.' });
    }
    await db.run('DELETE FROM custom_emojis WHERE id = ?', req.params.id);
    res.json({ deleted: true });
  });
}
