import { z } from 'zod';
import { decryptMessage, encryptMessage, generateId, hashSecret } from '../utils/crypto.js';
import { inspectAudioPayload, inspectImagePayload, inspectVideoPayload } from '../utils/mediaGuard.js';
import {
  rankForYouFeed,
  rankSuggestedCreators,
  getTrendingTopics,
  rankSearchCreators,
} from '../services/algorithm.js';

const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

function parseMediaItems(raw, fallbackUrl = '') {
  if (raw && typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore malformed JSON
    }
  }
  if (fallbackUrl && (fallbackUrl.startsWith('http') || fallbackUrl.startsWith('data:image/'))) {
    return [{ type: 'image', url: fallbackUrl }];
  }
  return [];
}

function createNotification(db, { userId, actorId, type, title, body, targetId = null }) {
  if (userId === actorId) return;
  db.prepare(`
    INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(generateId(), userId, actorId, type, title, body, targetId, new Date().toISOString());
}

function hydratePosts(db, rawPosts, viewerId) {
  const getPostById = db.prepare(`
    SELECT
      p.*,
      u.display_alias as author_alias, u.username as author_username,
      u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
      u.subscription_price_ngn as author_subscription_price_ngn,
      cu.display_alias as collab_alias, cu.username as collab_username,
      cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
    FROM posts p
    JOIN users u ON u.id = p.author_id
    LEFT JOIN users cu ON cu.id = p.collab_user_id
    WHERE p.id = ?
  `);

  const countLikes = db.prepare('SELECT COUNT(*) as c FROM post_likes WHERE post_id = ?');
  const countReposts = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE post_type = 'REPOST' AND original_post_id = ?`);
  const countQuotes = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE quoted_post_id = ?`);
  const countComments = db.prepare('SELECT COUNT(*) as c FROM post_comments WHERE post_id = ?');
  const countBookmarks = db.prepare('SELECT COUNT(*) as c FROM post_bookmarks WHERE post_id = ?');
  const hasLiked = db.prepare('SELECT 1 as ok FROM post_likes WHERE user_id = ? AND post_id = ?');
  const hasReposted = db.prepare(`SELECT 1 as ok FROM posts WHERE author_id = ? AND post_type = 'REPOST' AND original_post_id = ?`);
  const hasBookmarked = db.prepare('SELECT 1 as ok FROM post_bookmarks WHERE user_id = ? AND post_id = ?');
  const hasSubscribed = db.prepare('SELECT 1 as ok FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ?');
  const getUserPrice = db.prepare('SELECT subscription_price_ngn FROM users WHERE id = ?');
  const getTaggedUsers = db.prepare(`
    SELECT u.id, u.display_alias, u.username
    FROM post_tags pt
    JOIN users u ON u.id = pt.tagged_user_id
    WHERE pt.post_id = ?
  `);
  const getHashtags = db.prepare('SELECT tag FROM post_hashtags WHERE post_id = ?');

  const applyPaywall = (row, mediaList) => {
    const isSubsOnly = Boolean(row.subscribers_only);
    const authorPrice =
      typeof row.author_subscription_price_ngn === 'number'
        ? row.author_subscription_price_ngn
        : getUserPrice.get(row.author_id)?.subscription_price_ngn ?? 5000;
    const canView =
      !isSubsOnly ||
      row.author_id === viewerId ||
      row.collab_user_id === viewerId ||
      Boolean(hasSubscribed.get(viewerId, row.author_id));

    if (canView) {
      return {
        ...row,
        subscribers_only: isSubsOnly,
        is_locked: false,
        unlock_price_ngn: authorPrice,
        locked_media_summary: null,
        media_items: mediaList,
      };
    }

    const photos = mediaList.filter((m) => m.type === 'image').length;
    const videos = mediaList.filter((m) => m.type === 'video').length;
    return {
      ...row,
      content: '',
      media_url: '',
      media_items: [],
      subscribers_only: true,
      is_locked: true,
      unlock_price_ngn: authorPrice,
      locked_media_summary: { photos, videos },
    };
  };

  const hydrateQuoted = (quotedId) => {
    if (!quotedId) return null;
    const rawQuoted = getPostById.get(quotedId);
    if (!rawQuoted) return null;
    const resolved =
      rawQuoted.post_type === 'REPOST' && rawQuoted.original_post_id
        ? getPostById.get(rawQuoted.original_post_id) || rawQuoted
        : rawQuoted;
    return applyPaywall(resolved, parseMediaItems(resolved.media_items, resolved.media_url));
  };

  return rawPosts.map((p) => {
    const targetId = p.post_type === 'REPOST' && p.original_post_id ? p.original_post_id : p.id;
    const rawOriginal = p.post_type === 'REPOST' && p.original_post_id ? getPostById.get(p.original_post_id) : null;
    const tagged = getTaggedUsers.all(targetId);
    const hashtags = getHashtags.all(targetId).map((r) => r.tag);

    const originalPost = rawOriginal
      ? {
          ...applyPaywall(rawOriginal, parseMediaItems(rawOriginal.media_items, rawOriginal.media_url)),
          quoted_post: hydrateQuoted(rawOriginal.quoted_post_id),
          tagged_users: tagged,
          hashtags,
        }
      : null;

    const hydratedSelf = applyPaywall(p, parseMediaItems(p.media_items, p.media_url));
    const quotedPost = originalPost ? originalPost.quoted_post : hydrateQuoted(p.quoted_post_id);

    return {
      ...hydratedSelf,
      quoted_post: quotedPost || null,
      tagged_users: tagged,
      hashtags,
      views_count: originalPost ? originalPost.views_count : p.views_count ?? 0,
      likes_count: countLikes.get(targetId).c,
      reposts_count: countReposts.get(targetId).c,
      quotes_count: countQuotes.get(targetId).c,
      comments_count: countComments.get(targetId).c,
      bookmarks_count: countBookmarks.get(targetId).c,
      liked_by_me: Boolean(hasLiked.get(viewerId, targetId)),
      reposted_by_me: Boolean(hasReposted.get(viewerId, targetId)),
      bookmarked_by_me: Boolean(hasBookmarked.get(viewerId, targetId)),
      original_post: originalPost || null,
    };
  });
}

export function registerSocialRoutes(app, db, requireAuth) {
  // ---------------------------------------------------------------------------
  // 1. HOME FEED (For You & Subscribers) + POSTS / REPOSTS / COLLABS
  // ---------------------------------------------------------------------------
  app.get('/api/feed', requireAuth, (req, res) => {
    const tab = req.query.tab === 'subscribers' ? 'subscribers' : 'for_you';

    const baseSelect = `
      SELECT
        p.*,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
        cu.display_alias as collab_alias, cu.username as collab_username,
        cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN users cu ON cu.id = p.collab_user_id
    `;

    const rows =
      tab === 'subscribers'
        ? db.prepare(`
            ${baseSelect}
            WHERE p.author_id IN (SELECT target_user_id FROM subscriptions WHERE subscriber_id = ?)
               OR p.collab_user_id IN (SELECT target_user_id FROM subscriptions WHERE subscriber_id = ?)
               OR p.author_id = ?
            ORDER BY p.created_at DESC
            LIMIT 40
          `).all(req.user.id, req.user.id, req.user.id)
        : db.prepare(`
            ${baseSelect}
            ORDER BY p.created_at DESC
            LIMIT 40
          `).all();

    const orderedRows = tab === 'for_you' ? rankForYouFeed(db, rows, req.user) : rows;

    res.json({ tab, posts: hydratePosts(db, orderedRows, req.user.id) });
  });

  app.get('/api/discover/suggestions', requireAuth, (req, res) => {
    const limit = Math.min(25, Math.max(1, Number(req.query.limit) || 10));
    const creators = rankSuggestedCreators(db, req.user, limit);
    res.json({ creators });
  });

  app.get('/api/discover/trending', requireAuth, (req, res) => {
    const limit = Math.min(25, Math.max(1, Number(req.query.limit) || 10));
    const topics = getTrendingTopics(db, limit);
    res.json({ topics });
  });

  app.get('/api/discover/search', requireAuth, (req, res) => {
    const q = String(req.query.q || '');
    const limit = Math.min(25, Math.max(1, Number(req.query.limit) || 15));
    const creators = rankSearchCreators(db, q, req.user, limit);
    res.json({ query: q, creators });
  });

  const mediaItemSchema = z.object({
    type: z.enum(['image', 'video']),
    url: z.string().min(10).max(19_000_000),
    audit: z.object({
      isAiGenerated: z.boolean().optional(),
      reason: z.string().max(240).optional(),
      aiScore: z.number().optional(),
      hasCameraExif: z.boolean().optional(),
    }).optional(),
  });

  const createPostSchema = z.object({
    content: z.string().max(500).optional().default(''),
    mediaUrl: z.string().max(400).optional().default(''),
    mediaItems: z.array(mediaItemSchema).max(6, 'You can attach up to 6 media items per post.').optional().default([]),
    mediaLayout: z.enum(['grid', 'carousel']).optional().default('grid'),
    collabUserId: z.string().nullable().optional(),
    quotedPostId: z.string().nullable().optional(),
    taggedUserIds: z.array(z.string()).max(10).optional().default([]),
    hideLocation: z.boolean().optional(),
    subscribersOnly: z.boolean().optional().default(false),
  });

  app.post('/api/posts', requireAuth, (req, res) => {
    const parsed = createPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid post' });
    }
    const { content, mediaUrl, mediaItems, mediaLayout, collabUserId, quotedPostId, taggedUserIds, hideLocation, subscribersOnly } = parsed.data;
    const trimmedContent = content.trim();
    if (!trimmedContent && mediaItems.length === 0 && !mediaUrl.trim() && !quotedPostId) {
      return res.status(400).json({ error: 'Add text, photo(s), or video(s) to post.' });
    }

    let resolvedQuotedId = null;
    let quotedTarget = null;
    if (quotedPostId) {
      const qPost = db.prepare('SELECT id, author_id, post_type, original_post_id FROM posts WHERE id = ?').get(quotedPostId);
      if (!qPost) return res.status(404).json({ error: 'Quoted post not found.' });
      resolvedQuotedId = qPost.post_type === 'REPOST' && qPost.original_post_id ? qPost.original_post_id : qPost.id;
      quotedTarget = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(resolvedQuotedId);
    }

    // Validate & scan every attached image/video
    const cleanMedia = [];
    for (const item of mediaItems) {
      if (item.type === 'image') {
        const verdict = inspectImagePayload(item.url, {
          context: 'post',
          requireFace: false,
          clientAudit: item.audit || null,
        });
        if (!verdict.ok) {
          return res.status(422).json({ error: verdict.error, code: verdict.code });
        }
        cleanMedia.push({ type: 'image', url: item.url });
      } else {
        const verdict = inspectVideoPayload(item.url, { clientAudit: item.audit || null });
        if (!verdict.ok) {
          return res.status(422).json({ error: verdict.error, code: verdict.code });
        }
        cleanMedia.push({ type: 'video', url: item.url });
      }
    }

    if (mediaUrl.trim()) {
      const verdict = inspectImagePayload(mediaUrl.trim(), { context: 'post', requireFace: false });
      if (!verdict.ok) {
        return res.status(422).json({ error: verdict.error, code: verdict.code });
      }
      if (cleanMedia.length === 0) {
        cleanMedia.push({ type: 'image', url: mediaUrl.trim() });
      }
    }

    const isCollab = Boolean(collabUserId && collabUserId !== req.user.id);
    if (isCollab) {
      const partner = db.prepare('SELECT id FROM users WHERE id = ?').get(collabUserId);
      if (!partner) return res.status(404).json({ error: 'Selected collaborator not found.' });
    }

    const shouldShowLocation =
      hideLocation !== undefined ? !hideLocation : Boolean(req.user.show_location_on_posts);
    const resolvedLocation = shouldShowLocation ? (req.user.precise_location || req.user.city).trim() : '';

    const firstImage = cleanMedia.find((m) => m.type === 'image')?.url || '';
    const primaryMediaUrl = firstImage.startsWith('http') ? firstImage : mediaUrl.trim();

    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, author_id, content, media_url, media_items, media_layout, post_type, original_post_id, quoted_post_id, collab_user_id, location_tag, subscribers_only, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user.id,
      trimmedContent,
      primaryMediaUrl,
      JSON.stringify(cleanMedia),
      mediaLayout || 'grid',
      isCollab ? 'COLLAB' : 'POST',
      resolvedQuotedId,
      isCollab ? collabUserId : null,
      resolvedLocation,
      subscribersOnly ? 1 : 0,
      now
    );

    if (quotedTarget && quotedTarget.author_id !== req.user.id) {
      createNotification(db, {
        userId: quotedTarget.author_id,
        actorId: req.user.id,
        type: 'REPOST',
        title: 'Post Quoted',
        body: `${req.user.display_alias} (@${req.user.username}) quoted your post.`,
        targetId: id,
      });
    }

    // Resolve explicit tagged users + @username mentions in post body
    const taggedSet = new Set();
    for (const uid of taggedUserIds) {
      if (uid && uid !== req.user.id) {
        const u = db.prepare('SELECT id FROM users WHERE id = ?').get(uid);
        if (u) taggedSet.add(u.id);
      }
    }
    const mentionMatches = trimmedContent.matchAll(/(?:^|[\s(])@([a-z0-9_]{3,24})/gi);
    for (const m of mentionMatches) {
      const uname = m[1].toLowerCase();
      const u = db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(uname);
      if (u && u.id !== req.user.id) taggedSet.add(u.id);
    }

    const insertTag = db.prepare('INSERT OR IGNORE INTO post_tags (post_id, tagged_user_id, created_at) VALUES (?, ?, ?)');
    for (const taggedId of taggedSet) {
      insertTag.run(id, taggedId, now);
      if (!isCollab || taggedId !== collabUserId) {
        createNotification(db, {
          userId: taggedId,
          actorId: req.user.id,
          type: 'TAG',
          title: 'Tagged in a Post',
          body: `${req.user.display_alias} (@${req.user.username}) tagged you in a post.`,
          targetId: id,
        });
      }
    }

    // Extract & store #hashtags
    const hashtagSet = new Set();
    const hashMatches = trimmedContent.matchAll(/(?:^|[\s(])#([a-zA-Z0-9_]{2,32})/g);
    for (const m of hashMatches) {
      hashtagSet.add(m[1].toLowerCase());
    }
    const insertHashtag = db.prepare('INSERT OR IGNORE INTO post_hashtags (post_id, tag, created_at) VALUES (?, ?, ?)');
    for (const tag of hashtagSet) {
      insertHashtag.run(id, tag, now);
    }

    if (isCollab) {
      createNotification(db, {
        userId: collabUserId,
        actorId: req.user.id,
        type: 'COLLAB',
        title: 'New Collab Post',
        body: `${req.user.display_alias} (@${req.user.username}) tagged you in a collab post.`,
        targetId: id,
      });
    }

    res.status(201).json({
      id,
      post_type: isCollab ? 'COLLAB' : 'POST',
      media_count: cleanMedia.length,
      tagged_count: taggedSet.size,
      hashtags: Array.from(hashtagSet),
      created_at: now,
    });
  });

  // Private Saved Posts / Bookmarks (only visible to the user who saved them)
  app.post('/api/posts/:id/bookmark', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const targetId = post.post_type === 'REPOST' && post.original_post_id ? post.original_post_id : post.id;

    const existing = db.prepare('SELECT 1 FROM post_bookmarks WHERE user_id = ? AND post_id = ?').get(req.user.id, targetId);
    if (existing) {
      db.prepare('DELETE FROM post_bookmarks WHERE user_id = ? AND post_id = ?').run(req.user.id, targetId);
      return res.json({ bookmarked: false });
    }
    db.prepare('INSERT INTO post_bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      targetId,
      new Date().toISOString()
    );
    res.json({ bookmarked: true });
  });

  app.get('/api/bookmarks', requireAuth, (req, res) => {
    const rows = db.prepare(`
      SELECT
        p.*,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
        cu.display_alias as collab_alias, cu.username as collab_username,
        cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
      FROM post_bookmarks pb
      JOIN posts p ON p.id = pb.post_id
      JOIN users u ON u.id = p.author_id
      LEFT JOIN users cu ON cu.id = p.collab_user_id
      WHERE pb.user_id = ?
      ORDER BY pb.created_at DESC
      LIMIT 60
    `).all(req.user.id);

    const savedComments = db.prepare(`
      SELECT
        c.id, c.post_id, c.parent_comment_id, c.author_id, c.content, c.views_count, c.created_at,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc,
        pu.display_alias as post_author_alias, pu.username as post_author_username,
        p.content as post_content,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) as likes_count,
        EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) as liked_by_me
      FROM comment_bookmarks cb
      JOIN post_comments c ON c.id = cb.comment_id
      JOIN users u ON u.id = c.author_id
      JOIN posts p ON p.id = c.post_id
      JOIN users pu ON pu.id = p.author_id
      WHERE cb.user_id = ?
      ORDER BY cb.created_at DESC
      LIMIT 60
    `).all(req.user.id, req.user.id);

    res.json({
      posts: hydratePosts(db, rows, req.user.id),
      comments: savedComments.map((c) => ({ ...c, liked_by_me: Boolean(c.liked_by_me), bookmarked_by_me: true })),
    });
  });

  app.post('/api/posts/:id/like', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, author_id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const targetId = post.post_type === 'REPOST' && post.original_post_id ? post.original_post_id : post.id;
    const target = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'Original post not found.' });

    const existing = db.prepare('SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?').get(req.user.id, targetId);
    if (existing) {
      db.prepare('DELETE FROM post_likes WHERE user_id = ? AND post_id = ?').run(req.user.id, targetId);
      return res.json({ liked: false });
    }
    db.prepare('INSERT INTO post_likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(req.user.id, targetId, new Date().toISOString());
    createNotification(db, {
      userId: target.author_id,
      actorId: req.user.id,
      type: 'LIKE',
      title: 'Post Liked',
      body: `${req.user.display_alias} (@${req.user.username}) liked your post.`,
      targetId,
    });
    res.json({ liked: true });
  });

  app.post('/api/posts/:id/repost', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, author_id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const targetId = post.post_type === 'REPOST' && post.original_post_id ? post.original_post_id : post.id;
    const target = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'Original post not found.' });

    const existing = db.prepare(`SELECT id FROM posts WHERE author_id = ? AND post_type = 'REPOST' AND original_post_id = ?`).get(req.user.id, targetId);
    if (existing) {
      db.prepare('DELETE FROM posts WHERE id = ?').run(existing.id);
      return res.json({ reposted: false });
    }

    const id = generateId();
    db.prepare(`
      INSERT INTO posts (id, author_id, content, media_url, post_type, original_post_id, collab_user_id, location_tag, created_at)
      VALUES (?, ?, '', '', 'REPOST', ?, NULL, '', ?)
    `).run(id, req.user.id, targetId, new Date().toISOString());

    createNotification(db, {
      userId: target.author_id,
      actorId: req.user.id,
      type: 'REPOST',
      title: 'New Repost',
      body: `${req.user.display_alias} (@${req.user.username}) reposted your post.`,
      targetId,
    });
    res.status(201).json({ reposted: true, id });
  });

  // Edit own post (strictly within 15 minutes of posting — supports text, media add/remove/replace, and layout)
  app.patch('/api/posts/:id', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, author_id, post_type, media_items, media_url, media_layout, quoted_post_id, created_at FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (post.author_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own posts.' });
    }
    if (post.post_type === 'REPOST') {
      return res.status(400).json({ error: 'Reposts cannot be edited.' });
    }
    const elapsedMs = Date.now() - new Date(post.created_at).getTime();
    if (elapsedMs > 15 * 60 * 1000) {
      return res.status(403).json({
        error: 'This post can no longer be edited (15-minute edit window has passed).',
        code: 'EDIT_WINDOW_EXPIRED',
      });
    }

    const nextContent = String(req.body?.content ?? '').trim().slice(0, 500);
    const hasMediaUpdate = Array.isArray(req.body?.mediaItems);
    const existingMedia = parseMediaItems(post.media_items, post.media_url);
    const existingUrlSet = new Set(existingMedia.map((m) => m.url));

    let finalMedia = existingMedia;
    if (hasMediaUpdate) {
      const incoming = req.body.mediaItems.slice(0, 6);
      const validated = [];
      for (const item of incoming) {
        if (!item || typeof item.url !== 'string' || !item.url) continue;
        const type = item.type === 'video' ? 'video' : 'image';
        // Skip re-scanning already-saved media URLs; scan any newly uploaded media
        if (!existingUrlSet.has(item.url)) {
          if (type === 'image') {
            const verdict = inspectImagePayload(item.url, {
              context: 'post',
              requireFace: false,
              clientAudit: item.audit || null,
            });
            if (!verdict.ok) {
              return res.status(422).json({ error: verdict.error, code: verdict.code });
            }
          } else {
            const verdict = inspectVideoPayload(item.url, { clientAudit: item.audit || null });
            if (!verdict.ok) {
              return res.status(422).json({ error: verdict.error, code: verdict.code });
            }
          }
        }
        validated.push({ type, url: item.url });
      }
      finalMedia = validated;
    }

    if (!nextContent && finalMedia.length === 0 && !post.quoted_post_id) {
      return res.status(400).json({ error: 'Add text or at least one photo/video.' });
    }

    const allowedLayouts = new Set(['grid', 'carousel']);
    const nextLayout = allowedLayouts.has(req.body?.mediaLayout)
      ? req.body.mediaLayout
      : post.media_layout === 'carousel'
        ? 'carousel'
        : 'grid';
    const firstImage = finalMedia.find((m) => m.type === 'image')?.url || '';
    const nextMediaUrl = firstImage.startsWith('http') ? firstImage : '';

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE posts
      SET content = ?, media_url = ?, media_items = ?, media_layout = ?, edited_at = ?
      WHERE id = ?
    `).run(nextContent, nextMediaUrl, JSON.stringify(finalMedia), nextLayout, now, post.id);

    // Re-sync hashtags for the edited post
    db.prepare('DELETE FROM post_hashtags WHERE post_id = ?').run(post.id);
    const hashtagMatches = nextContent.matchAll(/(?:^|[\s(])#([a-z0-9_]{2,32})/gi);
    const seenTags = new Set();
    for (const m of hashtagMatches) {
      const tag = m[1].toLowerCase();
      if (!seenTags.has(tag)) {
        seenTags.add(tag);
        db.prepare('INSERT OR IGNORE INTO post_hashtags (post_id, tag, created_at) VALUES (?, ?, ?)').run(
          post.id,
          tag,
          now
        );
      }
    }

    const row = db.prepare(`
      SELECT
        p.*,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
        cu.display_alias as collab_alias, cu.username as collab_username,
        cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN users cu ON cu.id = p.collab_user_id
      WHERE p.id = ?
    `).get(post.id);
    res.json({ post: hydratePosts(db, [row], req.user.id)[0] });
  });

  // Delete own post (cascades likes, comments, bookmarks, tags, hashtags, reposts)
  app.delete('/api/posts/:id', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    if (post.author_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete your own posts.' });
    }
    db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
    res.json({ deleted: true, id: post.id });
  });

  // Single Post Detail (X-style thread view) + Impression/View Counter
  app.get('/api/posts/:id', requireAuth, (req, res) => {
    const raw = db.prepare('SELECT id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!raw) return res.status(404).json({ error: 'Post not found.' });
    const targetId = raw.post_type === 'REPOST' && raw.original_post_id ? raw.original_post_id : raw.id;

    db.prepare('UPDATE posts SET views_count = views_count + 1 WHERE id = ?').run(targetId);

    const row = db.prepare(`
      SELECT
        p.*,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
        cu.display_alias as collab_alias, cu.username as collab_username,
        cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN users cu ON cu.id = p.collab_user_id
      WHERE p.id = ?
    `).get(targetId);

    if (!row) return res.status(404).json({ error: 'Post not found.' });
    const [post] = hydratePosts(db, [row], req.user.id);
    res.json({ post });
  });

  app.post('/api/posts/:id/view', requireAuth, (req, res) => {
    const raw = db.prepare('SELECT id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!raw) return res.status(404).json({ error: 'Post not found.' });
    const targetId = raw.post_type === 'REPOST' && raw.original_post_id ? raw.original_post_id : raw.id;
    db.prepare('UPDATE posts SET views_count = views_count + 1 WHERE id = ?').run(targetId);
    const updated = db.prepare('SELECT views_count FROM posts WHERE id = ?').get(targetId);
    res.json({ views_count: updated.views_count });
  });

  app.post('/api/posts/:id/share-dm', requireAuth, (req, res) => {
    const recipientId = String(req.body?.recipientId || '').trim();
    const note = String(req.body?.note || '').trim().slice(0, 300);
    if (!recipientId || recipientId === req.user.id) {
      return res.status(400).json({ error: 'Valid recipient is required.' });
    }
    const peer = db.prepare('SELECT id FROM users WHERE id = ?').get(recipientId);
    if (!peer) return res.status(404).json({ error: 'Recipient not found.' });

    const blocked = db.prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    ).get(req.user.id, recipientId, recipientId, req.user.id);
    if (blocked) {
      return res.status(403).json({ error: 'Cannot share posts with a blocked account.' });
    }

    const raw = db.prepare('SELECT id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!raw) return res.status(404).json({ error: 'Post not found.' });
    const targetId = raw.post_type === 'REPOST' && raw.original_post_id ? raw.original_post_id : raw.id;

    const post = db.prepare(`
      SELECT p.id, p.content, p.location_tag, p.media_items, p.media_url, p.subscribers_only,
             u.display_alias, u.username, u.avatar_url, u.kyc_status
      FROM posts p
      JOIN users u ON u.id = p.author_id
      WHERE p.id = ?
    `).get(targetId);
    if (!post) return res.status(404).json({ error: 'Original post not found.' });

    const mediaList = post.subscribers_only ? [] : parseMediaItems(post.media_items, post.media_url);
    const firstMedia = mediaList[0] || null;
    const snapshot = JSON.stringify({
      postId: post.id,
      authorAlias: post.display_alias,
      authorUsername: post.username,
      authorAvatar: post.avatar_url || '',
      authorKyc: post.kyc_status,
      content: post.subscribers_only ? '' : post.content,
      subscribersOnly: Boolean(post.subscribers_only),
      mediaUrl: firstMedia ? firstMedia.url : '',
      mediaType: firstMedia ? firstMedia.type : '',
      mediaCount: mediaList.length,
      locationTag: post.location_tag || '',
    });

    const msgId = generateId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO messages (id, sender_id, recipient_id, body, media_type, media_data, duration_sec, edited_at, is_read, created_at)
      VALUES (?, ?, ?, ?, 'shared_post', ?, NULL, NULL, 0, ?)
    `).run(msgId, req.user.id, recipientId, encryptMessage(note), snapshot, now);

    createNotification(db, {
      userId: recipientId,
      actorId: req.user.id,
      type: 'MESSAGE',
      title: 'Shared a Post',
      body: `${req.user.display_alias} (@${req.user.username}) shared @${post.username}'s post with you.`,
      targetId: req.user.id,
    });

    const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
    res.status(201).json({ message });
  });

  // ---------------------------------------------------------------------------
  // 1b. INFINITE-DEPTH COMMENTS & REPLIES (with views, likes, bookmarks & share)
  // ---------------------------------------------------------------------------
  app.get('/api/posts/:id/comments', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const targetId = post.post_type === 'REPOST' && post.original_post_id ? post.original_post_id : post.id;

    db.prepare('UPDATE post_comments SET views_count = views_count + 1 WHERE post_id = ?').run(targetId);

    const rows = db.prepare(`
      SELECT
        c.id, c.post_id, c.parent_comment_id, c.author_id, c.content, c.media_items, c.views_count, c.created_at,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) as likes_count,
        (SELECT COUNT(*) FROM comment_bookmarks cb WHERE cb.comment_id = c.id) as bookmarks_count,
        EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) as liked_by_me,
        EXISTS(SELECT 1 FROM comment_bookmarks cb WHERE cb.comment_id = c.id AND cb.user_id = ?) as bookmarked_by_me
      FROM post_comments c
      JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC
    `).all(req.user.id, req.user.id, targetId);

    const comments = rows.map((r) => ({
      ...r,
      media_items: parseMediaItems(r.media_items, ''),
      views_count: r.views_count ?? 1,
      bookmarks_count: r.bookmarks_count ?? 0,
      liked_by_me: Boolean(r.liked_by_me),
      bookmarked_by_me: Boolean(r.bookmarked_by_me),
    }));
    res.json({ postId: targetId, comments });
  });

  const commentMediaItemSchema = z.object({
    type: z.enum(['image', 'video']),
    url: z.string().min(10).max(8_000_000),
  });

  const createCommentSchema = z.object({
    content: z.string().max(600).optional().default(''),
    parentCommentId: z.string().nullable().optional(),
    mediaItems: z.array(commentMediaItemSchema).max(4, 'You can attach up to 4 media items per reply.').optional().default([]),
  });

  app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, author_id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const targetId = post.post_type === 'REPOST' && post.original_post_id ? post.original_post_id : post.id;
    const targetPost = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(targetId);
    if (!targetPost) return res.status(404).json({ error: 'Original post not found.' });

    const parsed = createCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid comment' });
    }

    const cleanContent = (parsed.data.content || '').trim();
    const cleanMedia = (parsed.data.mediaItems || []).map((m) => ({ type: m.type, url: m.url }));
    if (!cleanContent && cleanMedia.length === 0) {
      return res.status(400).json({ error: 'Add text, a GIF, or a photo/video to reply.' });
    }

    const parentId = parsed.data.parentCommentId || null;
    let parentComment = null;
    if (parentId) {
      parentComment = db.prepare('SELECT id, post_id, author_id FROM post_comments WHERE id = ?').get(parentId);
      if (!parentComment || parentComment.post_id !== targetId) {
        return res.status(404).json({ error: 'Parent comment not found on this post.' });
      }
    }

    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO post_comments (id, post_id, parent_comment_id, author_id, content, media_items, views_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, targetId, parentId, req.user.id, cleanContent, JSON.stringify(cleanMedia), now);

    const previewText = cleanContent ? cleanContent.slice(0, 70) : '[Media]';
    if (parentComment) {
      createNotification(db, {
        userId: parentComment.author_id,
        actorId: req.user.id,
        type: 'REPLY',
        title: 'New Reply',
        body: `${req.user.display_alias} (@${req.user.username}) replied: ${previewText}`,
        targetId: targetId,
      });
    } else {
      createNotification(db, {
        userId: targetPost.author_id,
        actorId: req.user.id,
        type: 'COMMENT',
        title: 'New Comment',
        body: `${req.user.display_alias} (@${req.user.username}) commented: ${previewText}`,
        targetId: targetId,
      });
    }

    const created = db.prepare(`
      SELECT
        c.id, c.post_id, c.parent_comment_id, c.author_id, c.content, c.media_items, c.views_count, c.created_at,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc
      FROM post_comments c
      JOIN users u ON u.id = c.author_id
      WHERE c.id = ?
    `).get(id);

    res.status(201).json({
      comment: {
        ...created,
        media_items: cleanMedia,
        views_count: 1,
        likes_count: 0,
        bookmarks_count: 0,
        liked_by_me: false,
        bookmarked_by_me: false,
      },
    });
  });

  app.delete('/api/comments/:id', requireAuth, (req, res) => {
    const comment = db.prepare('SELECT id, post_id, author_id FROM post_comments WHERE id = ?').get(req.params.id);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });

    const parentPost = db.prepare('SELECT author_id FROM posts WHERE id = ?').get(comment.post_id);
    const canDelete = comment.author_id === req.user.id || (parentPost && parentPost.author_id === req.user.id);
    if (!canDelete) {
      return res.status(403).json({ error: 'You can only delete your own replies or comments on your posts.' });
    }

    // Collect this comment and all nested descendant reply IDs
    const allPostComments = db.prepare('SELECT id, parent_comment_id FROM post_comments WHERE post_id = ?').all(comment.post_id);
    const toDelete = new Set([comment.id]);
    let added = true;
    while (added) {
      added = false;
      for (const row of allPostComments) {
        if (row.parent_comment_id && toDelete.has(row.parent_comment_id) && !toDelete.has(row.id)) {
          toDelete.add(row.id);
          added = true;
        }
      }
    }

    const delComment = db.prepare('DELETE FROM post_comments WHERE id = ?');
    for (const cid of toDelete) {
      delComment.run(cid);
    }

    res.json({ deleted: true, id: comment.id, removedCount: toDelete.size });
  });

  app.post('/api/comments/:id/like', requireAuth, (req, res) => {
    const comment = db.prepare('SELECT id, post_id, author_id FROM post_comments WHERE id = ?').get(req.params.id);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });

    const existing = db.prepare('SELECT 1 FROM comment_likes WHERE user_id = ? AND comment_id = ?').get(req.user.id, comment.id);
    if (existing) {
      db.prepare('DELETE FROM comment_likes WHERE user_id = ? AND comment_id = ?').run(req.user.id, comment.id);
      return res.json({ liked: false });
    }
    db.prepare('INSERT INTO comment_likes (user_id, comment_id, created_at) VALUES (?, ?, ?)').run(req.user.id, comment.id, new Date().toISOString());
    res.json({ liked: true });
  });

  app.post('/api/comments/:id/bookmark', requireAuth, (req, res) => {
    const comment = db.prepare('SELECT id FROM post_comments WHERE id = ?').get(req.params.id);
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });

    const existing = db.prepare('SELECT 1 FROM comment_bookmarks WHERE user_id = ? AND comment_id = ?').get(req.user.id, comment.id);
    if (existing) {
      db.prepare('DELETE FROM comment_bookmarks WHERE user_id = ? AND comment_id = ?').run(req.user.id, comment.id);
      return res.json({ bookmarked: false });
    }
    db.prepare('INSERT INTO comment_bookmarks (user_id, comment_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      comment.id,
      new Date().toISOString()
    );
    res.json({ bookmarked: true });
  });

  // ---------------------------------------------------------------------------
  // 2. FULL PROFILE PAGE (Subscribers, Bio, Name, @username, PFP, Banner,
  //    Precise Nigeria Location, Account Created Date, Verified Status,
  //    Username Change Count, Posts / Reposts / Collabs)
  // ---------------------------------------------------------------------------
  app.get('/api/users/:id/subscriptions', requireAuth, (req, res) => {
    const target = db.prepare(`
      SELECT id, display_alias, username, show_subscriptions_public, show_subscribers_public, show_subscribing_public
      FROM users WHERE id = ? OR lower(username) = lower(?)
    `).get(req.params.id, req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const isMe = target.id === req.user.id;
    const subscribersHidden = !isMe && target.show_subscribers_public === 0;
    const subscribingHidden = !isMe && target.show_subscribing_public === 0;

    const subscribers = subscribersHidden
      ? []
      : db.prepare(`
          SELECT
            u.id, u.display_alias, u.username, u.avatar_url, u.kyc_status, u.precise_location, u.city, u.subscription_price_ngn,
            EXISTS(SELECT 1 FROM subscriptions s2 WHERE s2.subscriber_id = ? AND s2.target_user_id = u.id) as is_subscribed
          FROM subscriptions s
          JOIN users u ON u.id = s.subscriber_id
          WHERE s.target_user_id = ?
          ORDER BY s.created_at DESC
        `).all(req.user.id, target.id);

    const subscribing = subscribingHidden
      ? []
      : db.prepare(`
          SELECT
            u.id, u.display_alias, u.username, u.avatar_url, u.kyc_status, u.precise_location, u.city, u.subscription_price_ngn,
            EXISTS(SELECT 1 FROM subscriptions s2 WHERE s2.subscriber_id = ? AND s2.target_user_id = u.id) as is_subscribed
          FROM subscriptions s
          JOIN users u ON u.id = s.target_user_id
          WHERE s.subscriber_id = ?
          ORDER BY s.created_at DESC
        `).all(req.user.id, target.id);

    res.json({
      hidden: subscribersHidden && subscribingHidden,
      subscribersHidden,
      subscribingHidden,
      subscribers: subscribers.map((u) => ({ ...u, is_subscribed: Boolean(u.is_subscribed) })),
      subscribing: subscribing.map((u) => ({ ...u, is_subscribed: Boolean(u.is_subscribed) })),
    });
  });

  app.get('/api/users/:identifier/profile', requireAuth, (req, res) => {
    const identifier = req.params.identifier;
    const profile = db.prepare(`
      SELECT
        id, role, display_alias, username, username_change_count,
        city, precise_location, bio, avatar_url, banner_url,
        show_subscriptions_public, show_subscribers_public, show_subscribing_public,
        subscription_price_ngn, kyc_status, created_at
      FROM users
      WHERE id = ? OR lower(username) = lower(?)
    `).get(identifier, identifier);

    if (!profile) return res.status(404).json({ error: 'Profile not found.' });

    const subscribersCount = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE target_user_id = ?').get(profile.id).c;
    const subscribingCount = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE subscriber_id = ?').get(profile.id).c;
    const isSubscribed = Boolean(
      db.prepare('SELECT 1 FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ?').get(req.user.id, profile.id)
    );

    const healthPass = db.prepare(`
      SELECT hp.pass_token, hp.status, hp.screened_at, hp.expires_at, l.name as lab_name
      FROM health_passes hp
      JOIN accredited_labs l ON l.id = hp.lab_id
      WHERE hp.user_id = ?
      ORDER BY hp.screened_at DESC LIMIT 1
    `).get(profile.id);

    const usernameHistory = db.prepare(`
      SELECT old_username, new_username, changed_at
      FROM username_history
      WHERE user_id = ?
      ORDER BY changed_at DESC LIMIT 10
    `).all(profile.id);

    const baseSelect = `
      SELECT
        p.*,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
        cu.display_alias as collab_alias, cu.username as collab_username,
        cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN users cu ON cu.id = p.collab_user_id
    `;

    const ownPosts = db.prepare(`${baseSelect} WHERE p.author_id = ? AND p.post_type = 'POST' ORDER BY p.created_at DESC`).all(profile.id);
    const reposts = db.prepare(`${baseSelect} WHERE p.author_id = ? AND p.post_type = 'REPOST' ORDER BY p.created_at DESC`).all(profile.id);
    const collabs = db.prepare(`${baseSelect} WHERE p.post_type = 'COLLAB' AND (p.author_id = ? OR p.collab_user_id = ?) ORDER BY p.created_at DESC`).all(profile.id, profile.id);

    const replies = db.prepare(`
      SELECT
        c.id, c.post_id, c.parent_comment_id, c.content, c.views_count, c.created_at,
        p.content as post_content,
        pu.display_alias as post_author_alias,
        pu.username as post_author_username,
        (SELECT COUNT(*) FROM post_comments c2 WHERE c2.parent_comment_id = c.id) as replies_count,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) as likes_count,
        EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) as liked_by_me,
        EXISTS(SELECT 1 FROM comment_bookmarks cb WHERE cb.comment_id = c.id AND cb.user_id = ?) as bookmarked_by_me
      FROM post_comments c
      JOIN posts p ON p.id = c.post_id
      JOIN users pu ON pu.id = p.author_id
      WHERE c.author_id = ?
      ORDER BY c.created_at DESC
      LIMIT 40
    `).all(req.user.id, req.user.id, profile.id).map((r) => ({
      ...r,
      views_count: r.views_count ?? 1,
      liked_by_me: Boolean(r.liked_by_me),
      bookmarked_by_me: Boolean(r.bookmarked_by_me),
    }));

    // Strictly private: Liked posts are ONLY returned when viewing your own profile
    const isMe = profile.id === req.user.id;
    const likedRows = isMe
      ? db.prepare(`
          ${baseSelect}
          JOIN post_likes pl ON pl.post_id = p.id
          WHERE pl.user_id = ?
          ORDER BY pl.created_at DESC
          LIMIT 50
        `).all(profile.id)
      : [];

    res.json({
      profile: {
        ...profile,
        subscribers_count: subscribersCount,
        subscribing_count: subscribingCount,
        is_subscribed: isSubscribed,
        health_pass: healthPass || null,
        username_history: usernameHistory,
      },
      posts: hydratePosts(db, ownPosts, req.user.id),
      replies,
      reposts: hydratePosts(db, reposts, req.user.id),
      collabs: hydratePosts(db, collabs, req.user.id),
      likes: isMe ? hydratePosts(db, likedRows, req.user.id) : [],
    });
  });

  const mediaAuditSchema = z.object({
    isAiGenerated: z.boolean().optional(),
    reason: z.string().max(240).optional(),
    aiScore: z.number().optional(),
    hasCameraExif: z.boolean().optional(),
    faceVerified: z.boolean().optional(),
    faceMethod: z.string().max(60).optional(),
  }).optional();

  const updateProfileSchema = z.object({
    displayAlias: z.string().min(2).max(40).optional(),
    username: z.string().regex(USERNAME_REGEX, 'Username must be 3-24 lowercase letters, numbers, or underscores').optional(),
    bio: z.string().max(300).optional(),
    avatarUrl: z.string().max(5_000_000).optional(),
    bannerUrl: z.string().max(5_000_000).optional(),
    avatarAudit: mediaAuditSchema,
    bannerAudit: mediaAuditSchema,
  });

  app.patch('/api/profile', requireAuth, (req, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    }
    const d = parsed.data;
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

    // Inspect new profile picture for AI generation & mandatory real face
    if (d.avatarUrl !== undefined && d.avatarUrl.trim() !== current.avatar_url) {
      const verdict = inspectImagePayload(d.avatarUrl.trim(), {
        context: 'avatar',
        requireFace: true,
        clientAudit: d.avatarAudit || null,
      });
      if (!verdict.ok) {
        return res.status(422).json({ error: verdict.error, code: verdict.code });
      }
    }

    // Inspect new profile banner for AI generation
    if (d.bannerUrl !== undefined && d.bannerUrl.trim() !== current.banner_url) {
      const verdict = inspectImagePayload(d.bannerUrl.trim(), {
        context: 'banner',
        requireFace: false,
        clientAudit: d.bannerAudit || null,
      });
      if (!verdict.ok) {
        return res.status(422).json({ error: verdict.error, code: verdict.code });
      }
    }

    let nextUsername = current.username;
    let nextChangeCount = current.username_change_count;

    if (d.username && d.username.toLowerCase() !== current.username.toLowerCase()) {
      const normalized = d.username.toLowerCase();
      const taken = db.prepare('SELECT id FROM users WHERE lower(username) = ? AND id != ?').get(normalized, req.user.id);
      if (taken) {
        return res.status(409).json({ error: 'That @username is already taken.' });
      }
      nextUsername = normalized;
      nextChangeCount = current.username_change_count + 1;
      db.prepare(`
        INSERT INTO username_history (id, user_id, old_username, new_username, changed_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(generateId(), req.user.id, current.username, nextUsername, new Date().toISOString());
    }

    db.prepare(`
      UPDATE users
      SET display_alias = ?, username = ?, username_change_count = ?,
          bio = ?, avatar_url = ?, banner_url = ?
      WHERE id = ?
    `).run(
      d.displayAlias !== undefined ? d.displayAlias.trim() : current.display_alias,
      nextUsername,
      nextChangeCount,
      d.bio !== undefined ? d.bio.trim() : current.bio,
      d.avatarUrl !== undefined ? d.avatarUrl.trim() : current.avatar_url,
      d.bannerUrl !== undefined ? d.bannerUrl.trim() : current.banner_url,
      req.user.id
    );

    const updated = db.prepare(`
      SELECT id, email, phone, role, display_alias, username, username_change_count,
             city, precise_location, bio, avatar_url, banner_url, show_location_on_posts, show_subscriptions_public, show_subscribers_public, show_subscribing_public, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);

    res.json({ user: updated });
  });

  // Paid Subscribe / Unsubscribe toggle (Wallet-backed monthly subscription)
  app.post('/api/users/:id/subscribe', requireAuth, (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot subscribe to your own profile.' });
    }
    const target = db.prepare('SELECT id, display_alias, username, subscription_price_ngn FROM users WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const existing = db.prepare('SELECT 1 FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ?').get(req.user.id, targetId);
    if (existing) {
      db.prepare('DELETE FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ?').run(req.user.id, targetId);
      const count = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE target_user_id = ?').get(targetId).c;
      return res.json({ subscribed: false, subscribers_count: count });
    }

    const priceNgn = Math.max(500, Number(target.subscription_price_ngn || 5000));
    const subscriberWallet = ensureWallet(req.user.id);
    const creatorWallet = ensureWallet(targetId);

    if (subscriberWallet.available_balance_ngn < priceNgn) {
      return res.status(402).json({
        error: `Insufficient wallet balance. You need ₦${priceNgn.toLocaleString('en-NG')} to subscribe to @${target.username}.`,
        code: 'INSUFFICIENT_BALANCE',
        requiredNgn: priceNgn,
        balanceNgn: subscriberWallet.available_balance_ngn,
      });
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const newSubscriberBalance = subscriberWallet.available_balance_ngn - priceNgn;
    const newCreatorBalance = creatorWallet.available_balance_ngn + priceNgn;
    const refBase = `AEG-SUB-${Math.floor(100000 + Math.random() * 900000)}`;

    db.prepare('UPDATE wallets SET available_balance_ngn = ?, updated_at = ? WHERE user_id = ?').run(
      newSubscriberBalance,
      now,
      req.user.id
    );
    db.prepare('UPDATE wallets SET available_balance_ngn = ?, updated_at = ? WHERE user_id = ?').run(
      newCreatorBalance,
      now,
      targetId
    );
    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'TRANSFER_OUT', ?, 'COMPLETED', ?, ?, 'Subscription', ?)
    `).run(
      generateId(),
      req.user.id,
      priceNgn,
      `${refBase}-OUT`,
      `Monthly subscription to ${target.display_alias} (@${target.username})`,
      now
    );
    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'TRANSFER_IN', ?, 'COMPLETED', ?, ?, 'Subscription', ?)
    `).run(
      generateId(),
      targetId,
      priceNgn,
      `${refBase}-IN`,
      `Paid subscriber: ${req.user.display_alias} (@${req.user.username})`,
      now
    );

    db.prepare(`
      INSERT INTO subscriptions (subscriber_id, target_user_id, amount_paid_ngn, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.user.id, targetId, priceNgn, expiresAt, now);

    createNotification(db, {
      userId: targetId,
      actorId: req.user.id,
      type: 'SUBSCRIBE',
      title: 'New Paid Subscriber',
      body: `${req.user.display_alias} (@${req.user.username}) paid ₦${priceNgn.toLocaleString('en-NG')} to subscribe to your profile.`,
      targetId: req.user.id,
    });

    const count = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE target_user_id = ?').get(targetId).c;
    res.json({
      subscribed: true,
      subscribers_count: count,
      amount_paid_ngn: priceNgn,
      expires_at: expiresAt,
      new_balance_ngn: newSubscriberBalance,
    });
  });

  // ---------------------------------------------------------------------------
  // 3. SEARCH (Users by name, @username, Nigeria location + Posts)
  // ---------------------------------------------------------------------------
  app.get('/api/search', requireAuth, (req, res) => {
    const rawQ = String(req.query.q || '').trim().toLowerCase();
    const q = rawQ.startsWith('@') ? rawQ.slice(1).trim() : rawQ;
    const location = String(req.query.location || '').trim().toLowerCase();
    const verifiedOnly = req.query.verifiedOnly === 'true';

    let usersSql = `
      SELECT
        u.id, u.role, u.display_alias, u.username, u.username_change_count,
        u.city, u.precise_location, u.bio, u.avatar_url, u.kyc_status, u.subscription_price_ngn, u.created_at,
        (SELECT COUNT(*) FROM subscriptions s WHERE s.target_user_id = u.id) as subscribers_count,
        EXISTS(SELECT 1 FROM subscriptions s WHERE s.subscriber_id = ? AND s.target_user_id = u.id) as is_subscribed
      FROM users u
      WHERE 1=1
    `;
    const userParams = [req.user.id];

    if (q) {
      usersSql += ` AND (lower(u.display_alias) LIKE ? OR lower(u.username) LIKE ? OR lower(u.bio) LIKE ? OR lower(u.precise_location) LIKE ?)`;
      const like = `%${q}%`;
      userParams.push(like, like, like, like);
    }
    if (location) {
      usersSql += ` AND (lower(u.city) LIKE ? OR lower(u.precise_location) LIKE ?)`;
      const locLike = `%${location}%`;
      userParams.push(locLike, locLike);
    }
    if (verifiedOnly) {
      usersSql += ` AND u.kyc_status = 'VERIFIED'`;
    }
    usersSql += ` ORDER BY CASE WHEN u.kyc_status = 'VERIFIED' THEN 0 ELSE 1 END, subscribers_count DESC LIMIT 30`;

    const users = db.prepare(usersSql).all(...userParams);

    let postsSql = `
      SELECT
        p.*,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc, u.precise_location as author_location,
        cu.display_alias as collab_alias, cu.username as collab_username,
        cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
      FROM posts p
      JOIN users u ON u.id = p.author_id
      LEFT JOIN users cu ON cu.id = p.collab_user_id
      WHERE p.post_type != 'REPOST'
    `;
    const postParams = [];
    if (rawQ) {
      if (rawQ.startsWith('#') && rawQ.length > 1) {
        const cleanTag = rawQ.slice(1).replace(/[^a-z0-9_]/g, '');
        postsSql += ` AND (EXISTS (SELECT 1 FROM post_hashtags ph WHERE ph.post_id = p.id AND ph.tag = ?) OR lower(p.content) LIKE ?)`;
        postParams.push(cleanTag, `%#${cleanTag}%`);
      } else {
        postsSql += ` AND (lower(p.content) LIKE ? OR lower(p.location_tag) LIKE ? OR lower(u.display_alias) LIKE ? OR lower(u.username) LIKE ? OR EXISTS (SELECT 1 FROM post_hashtags ph WHERE ph.post_id = p.id AND ph.tag LIKE ?))`;
        const like = `%${q}%`;
        postParams.push(like, like, like, like, like);
      }
    }
    if (location) {
      postsSql += ` AND (lower(p.location_tag) LIKE ? OR lower(u.precise_location) LIKE ?)`;
      const locLike = `%${location}%`;
      postParams.push(locLike, locLike);
    }
    if (verifiedOnly) {
      postsSql += ` AND u.kyc_status = 'VERIFIED'`;
    }
    postsSql += ` ORDER BY p.created_at DESC LIMIT 30`;

    const posts = hydratePosts(db, db.prepare(postsSql).all(...postParams), req.user.id);
    const trendingHashtags = db.prepare(`
      SELECT
        ph.tag,
        COUNT(*) as count,
        COALESCE(SUM(p.views_count), 0) as views,
        MAX(CASE WHEN p.location_tag IS NOT NULL AND trim(p.location_tag) != '' THEN p.location_tag ELSE NULL END) as top_location
      FROM post_hashtags ph
      LEFT JOIN posts p ON p.id = ph.post_id
      GROUP BY ph.tag
      ORDER BY count DESC, views DESC, MAX(ph.created_at) DESC
      LIMIT 12
    `).all();
    const trendingLocations = db.prepare(`
      SELECT
        p.location_tag as location,
        COUNT(*) as count,
        COALESCE(SUM(p.views_count), 0) as views
      FROM posts p
      WHERE p.post_type != 'REPOST' AND p.location_tag IS NOT NULL AND trim(p.location_tag) != ''
      GROUP BY p.location_tag
      ORDER BY count DESC, views DESC, MAX(p.created_at) DESC
      LIMIT 8
    `).all();
    res.json({ users, posts, trendingHashtags, trendingLocations });
  });

  app.get('/api/search/suggestions', requireAuth, (req, res) => {
    const rawQ = String(req.query.q || '').trim().toLowerCase();
    const isHashtag = rawQ.startsWith('#');
    const isMention = rawQ.startsWith('@');
    const cleanQ = (isHashtag || isMention ? rawQ.slice(1) : rawQ).trim();

    let users = [];
    if (!isHashtag) {
      if (cleanQ) {
        const prefix = `${cleanQ}%`;
        const contains = `%${cleanQ}%`;
        users = db.prepare(`
          SELECT
            u.id, u.display_alias, u.username, u.avatar_url, u.kyc_status,
            u.city, u.precise_location,
            (SELECT COUNT(*) FROM subscriptions s WHERE s.target_user_id = u.id) as subscribers_count
          FROM users u
          WHERE lower(u.username) LIKE ? OR lower(u.display_alias) LIKE ? OR lower(u.precise_location) LIKE ?
          ORDER BY
            CASE
              WHEN lower(u.username) LIKE ? THEN 0
              WHEN lower(u.display_alias) LIKE ? THEN 1
              ELSE 2
            END,
            CASE WHEN u.kyc_status = 'VERIFIED' THEN 0 ELSE 1 END,
            subscribers_count DESC
          LIMIT 5
        `).all(contains, contains, contains, prefix, prefix);
      } else {
        users = db.prepare(`
          SELECT
            u.id, u.display_alias, u.username, u.avatar_url, u.kyc_status,
            u.city, u.precise_location,
            (SELECT COUNT(*) FROM subscriptions s WHERE s.target_user_id = u.id) as subscribers_count
          FROM users u
          WHERE u.id != ?
          ORDER BY CASE WHEN u.kyc_status = 'VERIFIED' THEN 0 ELSE 1 END, subscribers_count DESC
          LIMIT 5
        `).all(req.user.id);
      }
    }

    let hashtags = [];
    if (!isMention) {
      if (cleanQ) {
        const cleanTag = cleanQ.replace(/[^a-z0-9_]/g, '');
        if (cleanTag) {
          hashtags = db.prepare(`
            SELECT tag, COUNT(*) as count
            FROM post_hashtags
            WHERE tag LIKE ?
            GROUP BY tag
            ORDER BY CASE WHEN tag LIKE ? THEN 0 ELSE 1 END, count DESC
            LIMIT 5
          `).all(`%${cleanTag}%`, `${cleanTag}%`);
        }
      } else {
        hashtags = db.prepare(`
          SELECT tag, COUNT(*) as count
          FROM post_hashtags
          GROUP BY tag
          ORDER BY count DESC, MAX(created_at) DESC
          LIMIT 6
        `).all();
      }
    }

    let locations = [];
    if (cleanQ && !isHashtag && !isMention) {
      const contains = `%${cleanQ}%`;
      const rows = db.prepare(`
        SELECT DISTINCT loc FROM (
          SELECT precise_location as loc FROM users WHERE precise_location IS NOT NULL AND trim(precise_location) != ''
          UNION
          SELECT city as loc FROM users WHERE city IS NOT NULL AND trim(city) != ''
          UNION
          SELECT location_tag as loc FROM posts WHERE location_tag IS NOT NULL AND trim(location_tag) != ''
        )
        WHERE lower(loc) LIKE ?
        LIMIT 4
      `).all(contains);
      locations = rows.map((r) => r.loc);
    }

    res.json({ users, hashtags, locations });
  });

  // ---------------------------------------------------------------------------
  // 4. NOTIFICATIONS
  // ---------------------------------------------------------------------------
  app.get('/api/notifications', requireAuth, (req, res) => {
    const items = db.prepare(`
      SELECT
        n.*,
        a.display_alias as actor_alias, a.username as actor_username,
        a.avatar_url as actor_avatar, a.kyc_status as actor_kyc
      FROM notifications n
      LEFT JOIN users a ON a.id = n.actor_id
      WHERE n.user_id = ?
      ORDER BY n.created_at DESC
      LIMIT 40
    `).all(req.user.id);

    const unreadCount = items.filter((i) => i.is_read === 0).length;
    res.json({ notifications: items, unreadCount });
  });

  app.post('/api/notifications/read-all', requireAuth, (req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 5. DIRECT MESSAGES
  // ---------------------------------------------------------------------------
  app.get('/api/messages/threads', requireAuth, (req, res) => {
    const rows = db.prepare(`
      SELECT
        m.*,
        CASE WHEN m.sender_id = ? THEN m.recipient_id ELSE m.sender_id END as peer_id
      FROM messages m
      WHERE m.sender_id = ? OR m.recipient_id = ?
      ORDER BY m.created_at DESC
    `).all(req.user.id, req.user.id, req.user.id);

    const threadMap = new Map();
    for (const r of rows) {
      if (!threadMap.has(r.peer_id)) {
        const peer = db.prepare(`
          SELECT id, display_alias, username, avatar_url, kyc_status, precise_location
          FROM users WHERE id = ?
        `).get(r.peer_id);
        if (!peer) continue;
        const unread = db.prepare(`
          SELECT COUNT(*) as c FROM messages WHERE sender_id = ? AND recipient_id = ? AND is_read = 0
        `).get(r.peer_id, req.user.id).c;
        const previewText =
          r.media_type === 'payment'
            ? `₦ Payment: ${r.body || 'Sent payment'}`
            : r.media_type === 'shared_post'
              ? `Shared a post${r.body ? `: ${r.body}` : ''}`
              : r.body ||
                (r.media_type === 'voice'
                  ? '🎤 Voice note'
                  : r.media_type === 'image'
                    ? '📷 Photo'
                    : r.media_type === 'video'
                      ? '🎬 Video'
                      : '');
        threadMap.set(r.peer_id, {
          peer,
          lastMessage: previewText,
          lastAt: r.created_at,
          unreadCount: unread,
        });
      }
    }

    res.json({ threads: Array.from(threadMap.values()) });
  });

  app.get('/api/messages/:peerId', requireAuth, (req, res) => {
    const peer = db.prepare(`
      SELECT id, display_alias, username, avatar_url, kyc_status, precise_location, bio, created_at
      FROM users WHERE id = ?
    `).get(req.params.peerId);
    if (!peer) return res.status(404).json({ error: 'Member not found.' });

    db.prepare('UPDATE messages SET is_read = 1 WHERE sender_id = ? AND recipient_id = ?').run(peer.id, req.user.id);

    const rawMessages = db.prepare(`
      SELECT * FROM messages
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
      ORDER BY created_at ASC
      LIMIT 100
    `).all(req.user.id, peer.id, peer.id, req.user.id);

    const getEscrowByMsg = db.prepare('SELECT * FROM escrow_payments WHERE message_id = ?');
    const messages = rawMessages.map((m) => {
      if (m.media_type === 'payment') {
        const escrow = getEscrowByMsg.get(m.id) || null;
        return { ...m, escrow };
      }
      return m;
    });

    const isBlockedByMe = Boolean(
      db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(req.user.id, peer.id)
    );
    const hasBlockedMe = Boolean(
      db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(peer.id, req.user.id)
    );

    res.json({ peer, messages, isBlockedByMe, hasBlockedMe });
  });

  app.post('/api/messages/:peerId', requireAuth, (req, res) => {
    const body = String(req.body?.body || '').trim();
    const mediaType = ['text', 'image', 'video', 'voice'].includes(req.body?.mediaType) ? req.body.mediaType : 'text';
    const mediaData = typeof req.body?.mediaData === 'string' ? req.body.mediaData : '';
    const durationSec = typeof req.body?.durationSec === 'number' ? Math.max(1, Math.round(req.body.durationSec)) : null;

    if (!body && !mediaData) {
      return res.status(400).json({ error: 'Message text or media attachment is required.' });
    }
    if (body.length > 1000) {
      return res.status(400).json({ error: 'Message text cannot exceed 1000 characters.' });
    }
    if (mediaData && !mediaData.startsWith('data:')) {
      return res.status(400).json({ error: 'Invalid media payload.' });
    }
    if (mediaData) {
      const clientAudit = req.body?.mediaAudit || null;
      const verdict =
        mediaType === 'image'
          ? inspectImagePayload(mediaData, { context: 'dm', requireFace: false, clientAudit })
          : mediaType === 'video'
            ? inspectVideoPayload(mediaData, { clientAudit })
            : mediaType === 'voice'
              ? inspectAudioPayload(mediaData, { clientAudit })
              : { ok: true };
      if (!verdict.ok) {
        return res.status(422).json({ error: verdict.error, code: verdict.code });
      }
    }

    const peer = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.peerId);
    if (!peer || peer.id === req.user.id) {
      return res.status(404).json({ error: 'Recipient not found.' });
    }
    const blocked = db.prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    ).get(req.user.id, peer.id, peer.id, req.user.id);
    if (blocked) {
      return res.status(403).json({ error: 'You cannot send messages in a blocked conversation.' });
    }
    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO messages (id, sender_id, recipient_id, body, media_type, media_data, duration_sec, edited_at, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
    `).run(id, req.user.id, peer.id, body, mediaType, mediaData, durationSec, now);

    const notifPreview =
      body ||
      (mediaType === 'voice' ? 'Sent a voice note' : mediaType === 'image' ? 'Sent a photo' : 'Sent a video');

    createNotification(db, {
      userId: peer.id,
      actorId: req.user.id,
      type: 'MESSAGE',
      title: 'New Message',
      body: `${req.user.display_alias} (@${req.user.username}): ${notifPreview.slice(0, 70)}`,
      targetId: req.user.id,
    });

    const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    res.status(201).json({ message });
  });

  app.patch('/api/messages/:messageId', requireAuth, (req, res) => {
    const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.messageId);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.sender_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own messages.' });
    }
    const elapsedMs = Date.now() - new Date(msg.created_at).getTime();
    if (elapsedMs > 15 * 60 * 1000) {
      return res.status(403).json({
        error: 'Messages can only be edited within 15 minutes of sending.',
        code: 'EDIT_WINDOW_EXPIRED',
      });
    }
    const body = String(req.body?.body || '').trim();
    if (!body || body.length > 1000) {
      return res.status(400).json({ error: 'Edited message must be 1–1000 characters.' });
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?').run(body, now, msg.id);
    const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(msg.id);
    res.json({ message: updated });
  });

  app.delete('/api/messages/:messageId', requireAuth, (req, res) => {
    const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.messageId);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    if (msg.sender_id !== req.user.id && msg.recipient_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized to delete this message.' });
    }
    db.prepare('DELETE FROM messages WHERE id = ?').run(msg.id);
    res.json({ deleted: true, id: msg.id });
  });

  // ---------------------------------------------------------------------------
  // 6. WALLET (NGN Available Balance, Pending Escrow, Deposit & Withdrawal)
  // ---------------------------------------------------------------------------
  function ensureWallet(userId) {
    let w = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId);
    if (!w) {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, bank_name, account_last4, account_name, updated_at)RT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, bank_name, account_last4, account_name, updated_at)
        VALUES (?, 0, 0, '', '', '', ?)
      `).run(userId, now);
      w = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(userId);
    }
    return w;
  }

  app.get('/api/wallet', requireAuth, (req, res) => {
    const wallet = ensureWallet(req.user.id);
    const transactions = db.prepare(`
      SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30
    `).all(req.user.id);
    res.json({ wallet, transactions });
  });

  const depositSchema = z.object({
    amountNgn: z.number().int().min(1000, 'Minimum deposit is ₦1,000').max(10000000),
    channel: z.enum(['Bank Transfer (NIP)', 'Virtual Account', 'USSD (*737# / *901#)', 'Paystack Transfer']).default('Bank Transfer (NIP)'),
  });

  app.post('/api/wallet/deposit', requireAuth, (req, res) => {
    const parsed = depositSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid deposit amount' });
    }
    const { amountNgn, channel } = parsed.data;
    const wallet = ensureWallet(req.user.id);
    const now = new Date().toISOString();
    const ref = `AEG-DEP-${Math.floor(100000 + Math.random() * 900000)}`;

    db.prepare(`
      UPDATE wallets SET available_balance_ngn = available_balance_ngn + ?, updated_at = ? WHERE user_id = ?
    `).run(amountNgn, now, req.user.id);

    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'DEPOSIT', ?, 'COMPLETED', ?, ?, ?, ?)
    `).run(generateId(), req.user.id, amountNgn, ref, `Wallet deposit via ${channel}`, channel, now);

    const updated = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(req.user.id);
    res.status(201).json({ wallet: updated, reference: ref, previousBalance: wallet.available_balance_ngn });
  });

  const withdrawSchema = z.object({
    amountNgn: z.number().int().min(1000, 'Minimum withdrawal is ₦1,000').max(10000000),
    bankName: z.string().min(2).max(60),
    accountNumber: z.string().regex(/^\d{10}$/, 'Enter a valid 10-digit Nigerian NUBAN account number'),
    accountName: z.string().min(2).max(80),
  });

  app.post('/api/wallet/withdraw', requireAuth, (req, res) => {
    const parsed = withdrawSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid withdrawal details' });
    }
    const { amountNgn, bankName, accountNumber, accountName } = parsed.data;
    const wallet = ensureWallet(req.user.id);
    if (amountNgn > wallet.available_balance_ngn) {
      return res.status(400).json({ error: 'Insufficient available balance for this withdrawal.' });
    }

    const now = new Date().toISOString();
    const last4 = accountNumber.slice(-4);
    const ref = `AEG-WDR-${Math.floor(100000 + Math.random() * 900000)}`;

    db.prepare(`
      UPDATE wallets
      SET available_balance_ngn = available_balance_ngn - ?,
          bank_name = ?, account_last4 = ?, account_name = ?, updated_at = ?
      WHERE user_id = ?
    `).run(amountNgn, bankName.trim(), last4, accountName.trim(), now, req.user.id);

    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'WITHDRAWAL', ?, 'COMPLETED', ?, ?, 'NIP Bank Transfer', ?)
    `).run(generateId(), req.user.id, amountNgn, ref, `Payout to ${bankName.trim()} •••• ${last4} (${accountName.trim()})`, now);

    const updated = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(req.user.id);
    res.status(201).json({ wallet: updated, reference: ref });
  });

  app.post('/api/wallet/release-pending', requireAuth, (req, res) => {
    const wallet = ensureWallet(req.user.id);
    if (wallet.pending_balance_ngn <= 0) {
      return res.status(400).json({ error: 'No pending escrow balance to release.' });
    }
    const amount = wallet.pending_balance_ngn;
    const now = new Date().toISOString();
    const ref = `AEG-REL-${Math.floor(100000 + Math.random() * 900000)}`;

    db.prepare(`
      UPDATE wallets
      SET available_balance_ngn = available_balance_ngn + ?, pending_balance_ngn = 0, updated_at = ?
      WHERE user_id = ?
    `).run(amount, now, req.user.id);

    db.prepare(`
      UPDATE wallet_transactions SET status = 'COMPLETED' WHERE user_id = ? AND type = 'ESCROW_HOLD' AND status = 'PENDING'
    `).run(req.user.id);

    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'ESCROW_RELEASE', ?, 'COMPLETED', ?, 'Pending booking escrow released to available balance', 'Safety Escrow', ?)
    `).run(generateId(), req.user.id, amount, ref, now);

    const updated = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(req.user.id);
    res.json({ wallet: updated, released: amount });
  });

  // ---------------------------------------------------------------------------
  // 7. SETTINGS & APP-DETECTED NIGERIA LOCATION (Non-Editable by User)
  // ---------------------------------------------------------------------------
  async function reverseGeocodeRealLocation(lat, lng) {
    // 1. Primary: BigDataCloud Reverse Geocode (fast, reliable on serverless, no API key)
    try {
      const c1 = new AbortController();
      const t1 = setTimeout(() => c1.abort(), 3500);
      const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`;
      const r1 = await fetch(bdcUrl, { signal: c1.signal });
      clearTimeout(t1);
      if (r1.ok) {
        const d = await r1.json();
        const locality = d.locality || '';
        const city = d.city || d.principalSubdivision || '';
        const state = d.principalSubdivision || '';
        const country = d.countryName || '';
        const parts = [locality, city, state, country].filter((v, i, arr) => v && arr.indexOf(v) === i);
        if (parts.length > 0) {
          return {
            name: parts.slice(0, 3).join(', '),
            city: city || state || country || 'Detected',
            lat,
            lng,
            source: 'GPS_REAL',
          };
        }
      }
    } catch {
      // Fall through to Nominatim
    }

    // 2. Secondary: OpenStreetMap Nominatim
    try {
      const c2 = new AbortController();
      const t2 = setTimeout(() => c2.abort(), 3500);
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=16&addressdetails=1`;
      const r2 = await fetch(nomUrl, {
        headers: { 'User-Agent': 'AegisNG-SafetyApp/1.0' },
        signal: c2.signal,
      });
      clearTimeout(t2);
      if (r2.ok) {
        const data = await r2.json();
        const a = data?.address || {};
        const area = a.suburb || a.neighbourhood || a.city_district || a.town || a.village || '';
        const city = a.city || a.county || a.state_district || a.state || '';
        const state = a.state || '';
        const parts = [area, city, state].filter((v, i, arr) => v && arr.indexOf(v) === i);
        if (parts.length > 0) {
          return {
            name: parts.slice(0, 3).join(', '),
            city: city || state || 'Detected',
            lat,
            lng,
            source: 'GPS_REAL',
          };
        }
      }
    } catch {
      // Offline fallback: return exact GPS coordinates instead of faking a city
    }

    return {
      name: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      city: `${lat.toFixed(2)}, ${lng.toFixed(2)}`,
      lat,
      lng,
      source: 'GPS_COORDS',
    };
  }

  app.post('/api/location/detect', requireAuth, async (req, res) => {
    const { lat, lng } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number' || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Valid GPS coordinates are required to detect your location.' });
    }
    const matched = await reverseGeocodeRealLocation(lat, lng);
    db.prepare('UPDATE users SET city = ?, precise_location = ? WHERE id = ?').run(
      matched.city,
      matched.name,
      req.user.id
    );
    const updated = db.prepare(`
      SELECT id, email, phone, role, display_alias, username, username_change_count,
             city, precise_location, bio, avatar_url, banner_url, show_location_on_posts,
             show_subscriptions_public, show_subscribers_public, show_subscribing_public, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);
    res.json({ user: updated, detected: matched });
  });

  app.patch('/api/settings', requireAuth, (req, res) => {
    const {
      showLocationOnPosts,
      showSubscriptionsPublic,
      showSubscribersPublic,
      showSubscribingPublic,
      subscriptionPriceNgn,
    } = req.body || {};
    if (
      typeof showLocationOnPosts !== 'boolean' &&
      typeof showSubscriptionsPublic !== 'boolean' &&
      typeof showSubscribersPublic !== 'boolean' &&
      typeof showSubscribingPublic !== 'boolean' &&
      subscriptionPriceNgn === undefined
    ) {
      return res.status(400).json({ error: 'Provide at least one setting to update.' });
    }
    if (subscriptionPriceNgn !== undefined) {
      const price = Math.round(Number(subscriptionPriceNgn));
      if (!Number.isFinite(price) || price < 500 || price > 500000) {
        return res.status(400).json({ error: 'Subscription price must be between ₦500 and ₦500,000 per month.' });
      }
      db.prepare('UPDATE users SET subscription_price_ngn = ? WHERE id = ?').run(price, req.user.id);
    }
    if (typeof showLocationOnPosts === 'boolean') {
      db.prepare('UPDATE users SET show_location_on_posts = ? WHERE id = ?').run(
        showLocationOnPosts ? 1 : 0,
        req.user.id
      );
    }
    if (typeof showSubscriptionsPublic === 'boolean') {
      const val = showSubscriptionsPublic ? 1 : 0;
      db.prepare(
        'UPDATE users SET show_subscriptions_public = ?, show_subscribers_public = ?, show_subscribing_public = ? WHERE id = ?'
      ).run(val, val, val, req.user.id);
    }
    if (typeof showSubscribersPublic === 'boolean') {
      db.prepare('UPDATE users SET show_subscribers_public = ? WHERE id = ?').run(
        showSubscribersPublic ? 1 : 0,
        req.user.id
      );
    }
    if (typeof showSubscribingPublic === 'boolean') {
      db.prepare('UPDATE users SET show_subscribing_public = ? WHERE id = ?').run(
        showSubscribingPublic ? 1 : 0,
        req.user.id
      );
    }
    if (typeof showSubscribersPublic === 'boolean' || typeof showSubscribingPublic === 'boolean') {
      db.prepare(`
        UPDATE users
        SET show_subscriptions_public = CASE
          WHEN show_subscribers_public = 1 OR show_subscribing_public = 1 THEN 1
          ELSE 0
        END
        WHERE id = ?
      `).run(req.user.id);
    }
    const updated = db.prepare(`
      SELECT id, email, phone, role, display_alias, username, username_change_count,
             city, precise_location, bio, avatar_url, banner_url, show_location_on_posts,
             show_subscriptions_public, show_subscribers_public, show_subscribing_public,
             subscription_price_ngn, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);
    res.json({ user: updated });
  });

  app.post('/api/settings/pins', requireAuth, (req, res) => {
    const { safePin, duressPin } = req.body || {};
    if (!/^\d{4,6}$/.test(String(safePin || '')) || !/^\d{4,6}$/.test(String(duressPin || ''))) {
      return res.status(400).json({ error: 'Both Safe PIN and Duress PIN must be 4–6 digits.' });
    }
    if (String(safePin) === String(duressPin)) {
      return res.status(400).json({ error: 'Safe PIN and Silent Duress PIN must be different.' });
    }
    db.prepare('UPDATE users SET safe_pin_hash = ?, duress_pin_hash = ? WHERE id = ?').run(
      hashSecret(String(safePin)),
      hashSecret(String(duressPin)),
      req.user.id
    );
    res.json({ updated: true });
  });

  // ---------------------------------------------------------------------------
  // 8. BLOCK, REPORT & DIRECT IN-CHAT WALLET PAYMENT (INSTANT OR ESCROW)
  // ---------------------------------------------------------------------------
  app.post('/api/users/:id/block', requireAuth, (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot block yourself.' });
    }
    const existing = db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(req.user.id, targetId);
    if (existing) {
      db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user.id, targetId);
      return res.json({ blocked: false });
    }
    db.prepare('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      targetId,
      new Date().toISOString()
    );
    res.json({ blocked: true });
  });

  app.post('/api/users/:id/report', requireAuth, (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot report your own account.' });
    }
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const reason = String(req.body?.reason || '').trim();
    const details = String(req.body?.details || '').trim().slice(0, 500);
    if (!reason) {
      return res.status(400).json({ error: 'Please select a reason for your report.' });
    }
    const id = generateId();
    db.prepare(`
      INSERT INTO user_reports (id, reporter_id, reported_id, reason, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, req.user.id, targetId, reason, details, new Date().toISOString());
    res.status(201).json({ id, submitted: true });
  });

  const transferSchema = z.object({
    recipientId: z.string().min(1),
    amountNgn: z.number().int().min(1000, 'Minimum payment is ₦1,000').max(10000000),
    mode: z.enum(['ESCROW', 'INSTANT']).default('ESCROW'),
    note: z.string().max(140).optional().default(''),
  });

  app.post('/api/wallet/transfer', requireAuth, (req, res) => {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment details' });
    }
    const { recipientId, amountNgn, mode, note } = parsed.data;
    if (recipientId === req.user.id) {
      return res.status(400).json({ error: 'You cannot pay yourself.' });
    }
    const recipient = db.prepare('SELECT id, display_alias, username FROM users WHERE id = ?').get(recipientId);
    if (!recipient) return res.status(404).json({ error: 'Recipient not found.' });

    const blocked = db.prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    ).get(req.user.id, recipientId, recipientId, req.user.id);
    if (blocked) {
      return res.status(403).json({ error: 'Payments are disabled for blocked conversations.' });
    }

    const senderWallet = ensureWallet(req.user.id);
    ensureWallet(recipientId);
    if (amountNgn > senderWallet.available_balance_ngn) {
      return res.status(400).json({ error: 'Insufficient wallet balance. Deposit funds in Wallet first.' });
    }

    const now = new Date().toISOString();
    const ref = `AEG-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
    const cleanNote = note.trim();

    // Deduct from sender
    db.prepare('UPDATE wallets SET available_balance_ngn = available_balance_ngn - ?, updated_at = ? WHERE user_id = ?').run(
      amountNgn,
      now,
      req.user.id
    );
    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'TRANSFER_OUT', ?, 'COMPLETED', ?, ?, ?, ?)
    `).run(
      generateId(),
      req.user.id,
      amountNgn,
      `${ref}-S`,
      `Payment to ${recipient.display_alias} (@${recipient.username})${cleanNote ? ` · ${cleanNote}` : ''}`,
      mode === 'ESCROW' ? 'Safety Escrow' : 'Instant Wallet',
      now
    );

    // Credit recipient (pending escrow or instant available)
    if (mode === 'ESCROW') {
      db.prepare('UPDATE wallets SET pending_balance_ngn = pending_balance_ngn + ?, updated_at = ? WHERE user_id = ?').run(
        amountNgn,
        now,
        recipientId
      );
      db.prepare(`
        INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
        VALUES (?, ?, 'ESCROW_HOLD', ?, 'PENDING', ?, ?, 'Safety Escrow', ?)
      `).run(
        generateId(),
        recipientId,
        amountNgn,
        `${ref}-R`,
        `Escrow payment from ${req.user.display_alias} (@${req.user.username})${cleanNote ? ` · ${cleanNote}` : ''}`,
        now
      );
    } else {
      db.prepare('UPDATE wallets SET available_balance_ngn = available_balance_ngn + ?, updated_at = ? WHERE user_id = ?').run(
        amountNgn,
        now,
        recipientId
      );
      db.prepare(`
        INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
        VALUES (?, ?, 'TRANSFER_IN', ?, 'COMPLETED', ?, ?, 'Instant Wallet', ?)
      `).run(
        generateId(),
        recipientId,
        amountNgn,
        `${ref}-R`,
        `Payment received from ${req.user.display_alias} (@${req.user.username})${cleanNote ? ` · ${cleanNote}` : ''}`,
        now
      );
    }

    // Drop a structured payment receipt bubble directly into the chat
    const msgId = generateId();
    const escrowId = mode === 'ESCROW' ? generateId() : null;
    const receiptMeta = JSON.stringify({ amountNgn, mode, reference: ref, note: cleanNote, escrowId });
    db.prepare(`
      INSERT INTO messages (id, sender_id, recipient_id, body, media_type, media_data, duration_sec, edited_at, is_read, created_at)
      VALUES (?, ?, ?, ?, 'payment', ?, NULL, NULL, 0, ?)
    `).run(msgId, req.user.id, recipientId, cleanNote || `₦${amountNgn.toLocaleString('en-NG')} payment`, receiptMeta, now);

    let escrowRecord = null;
    if (mode === 'ESCROW' && escrowId) {
      db.prepare(`
        INSERT INTO escrow_payments (id, reference, payer_id, recipient_id, amount_ngn, note, message_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'HELD', ?)
      `).run(escrowId, ref, req.user.id, recipientId, amountNgn, cleanNote, msgId, now);
      escrowRecord = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(escrowId);
    }

    createNotification(db, {
      userId: recipientId,
      actorId: req.user.id,
      type: 'MESSAGE',
      title: mode === 'ESCROW' ? 'Escrow Payment Held' : 'Payment Received',
      body:
        mode === 'ESCROW'
          ? `${req.user.display_alias} placed ₦${amountNgn.toLocaleString('en-NG')} in Safety Escrow. Pending until service is confirmed.`
          : `${req.user.display_alias} sent ₦${amountNgn.toLocaleString('en-NG')} (Instant).`,
      targetId: req.user.id,
    });

    const updatedSenderWallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(req.user.id);
    const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
    res.status(201).json({ reference: ref, wallet: updatedSenderWallet, escrow: escrowRecord, message: { ...message, escrow: escrowRecord } });
  });

  // Recipient marks service as delivered/rendered (notifies payer to confirm & release)
  app.post('/api/escrow/:id/deliver', requireAuth, (req, res) => {
    const escrow = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(req.params.id);
    if (!escrow) return res.status(404).json({ error: 'Escrow payment not found.' });
    if (escrow.recipient_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the service provider can mark service as delivered.' });
    }
    if (escrow.status !== 'HELD') {
      return res.status(400).json({ error: `Cannot mark delivered from status ${escrow.status}.` });
    }
    const now = new Date().toISOString();
    db.prepare(`UPDATE escrow_payments SET status = 'DELIVERED', delivered_at = ? WHERE id = ?`).run(now, escrow.id);

    createNotification(db, {
      userId: escrow.payer_id,
      actorId: req.user.id,
      type: 'MESSAGE',
      title: 'Confirm Service & Release Escrow',
      body: `${req.user.display_alias} marked your ₦${escrow.amount_ngn.toLocaleString('en-NG')} booking as done. Confirm in chat to release funds.`,
      targetId: req.user.id,
    });

    const updated = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(escrow.id);
    res.json({ escrow: updated });
  });

  // Payer confirms service was rendered and releases pending escrow funds to recipient's available wallet
  app.post('/api/escrow/:id/release', requireAuth, (req, res) => {
    const escrow = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(req.params.id);
    if (!escrow) return res.status(404).json({ error: 'Escrow payment not found.' });
    if (escrow.payer_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the payer can confirm service and release escrow funds.' });
    }
    if (!['HELD', 'DELIVERED'].includes(escrow.status)) {
      return res.status(400).json({ error: `Escrow cannot be released from status ${escrow.status}.` });
    }

    const now = new Date().toISOString();
    ensureWallet(escrow.recipient_id);
    db.prepare(`
      UPDATE wallets
      SET pending_balance_ngn = MAX(0, pending_balance_ngn - ?),
          available_balance_ngn = available_balance_ngn + ?,
          updated_at = ?
      WHERE user_id = ?
    `).run(escrow.amount_ngn, escrow.amount_ngn, now, escrow.recipient_id);

    db.prepare(`UPDATE escrow_payments SET status = 'RELEASED', released_at = ?, resolved_at = ? WHERE id = ?`).run(
      now,
      now,
      escrow.id
    );

    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'ESCROW_RELEASE', ?, 'COMPLETED', ?, ?, 'Safety Escrow', ?)
    `).run(
      generateId(),
      escrow.recipient_id,
      escrow.amount_ngn,
      `${escrow.reference}-REL`,
      `Escrow confirmed & released by ${req.user.display_alias} (@${req.user.username})`,
      now
    );

    createNotification(db, {
      userId: escrow.recipient_id,
      actorId: req.user.id,
      type: 'MESSAGE',
      title: 'Escrow Funds Released',
      body: `${req.user.display_alias} confirmed service & released ₦${escrow.amount_ngn.toLocaleString('en-NG')} to your available balance.`,
      targetId: req.user.id,
    });

    const updated = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(escrow.id);
    res.json({ escrow: updated });
  });

  // Either party can dispute an escrow payment to freeze funds and prevent scamming
  app.post('/api/escrow/:id/dispute', requireAuth, (req, res) => {
    const escrow = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(req.params.id);
    if (!escrow) return res.status(404).json({ error: 'Escrow payment not found.' });
    if (escrow.payer_id !== req.user.id && escrow.recipient_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized for this escrow payment.' });
    }
    if (!['HELD', 'DELIVERED'].includes(escrow.status)) {
      return res.status(400).json({ error: `Escrow cannot be disputed from status ${escrow.status}.` });
    }
    const reason = String(req.body?.reason || 'Service not rendered / dispute opened').trim().slice(0, 300);
    const now = new Date().toISOString();
    db.prepare(`UPDATE escrow_payments SET status = 'DISPUTED', dispute_reason = ?, disputed_at = ? WHERE id = ?`).run(
      reason,
      now,
      escrow.id
    );

    const otherId = escrow.payer_id === req.user.id ? escrow.recipient_id : escrow.payer_id;
    db.prepare(`
      INSERT INTO user_reports (id, reporter_id, reported_id, reason, details, created_at)
      VALUES (?, ?, ?, 'Escrow payment dispute', ?, ?)
    `).run(generateId(), req.user.id, otherId, `Ref ${escrow.reference} (₦${escrow.amount_ngn}): ${reason}`, now);

    createNotification(db, {
      userId: otherId,
      actorId: req.user.id,
      type: 'SAFETY',
      title: 'Escrow Payment Frozen (Dispute)',
      body: `₦${escrow.amount_ngn.toLocaleString('en-NG')} (${escrow.reference}) has been frozen for safety review: ${reason}`,
      targetId: req.user.id,
    });

    const updated = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(escrow.id);
    res.json({ escrow: updated });
  });

  // Recipient can refund a pending escrow payment back to the payer
  app.post('/api/escrow/:id/refund', requireAuth, (req, res) => {
    const escrow = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(req.params.id);
    if (!escrow) return res.status(404).json({ error: 'Escrow payment not found.' });
    if (escrow.recipient_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the recipient can issue a direct escrow refund.' });
    }
    if (!['HELD', 'DELIVERED', 'DISPUTED'].includes(escrow.status)) {
      return res.status(400).json({ error: `Escrow cannot be refunded from status ${escrow.status}.` });
    }
    const now = new Date().toISOString();
    ensureWallet(escrow.payer_id);
    ensureWallet(escrow.recipient_id);

    db.prepare(`
      UPDATE wallets
      SET pending_balance_ngn = MAX(0, pending_balance_ngn - ?), updated_at = ?
      WHERE user_id = ?
    `).run(escrow.amount_ngn, now, escrow.recipient_id);

    db.prepare(`
      UPDATE wallets
      SET available_balance_ngn = available_balance_ngn + ?, updated_at = ?
      WHERE user_id = ?
    `).run(escrow.amount_ngn, now, escrow.payer_id);

    db.prepare(`UPDATE escrow_payments SET status = 'REFUNDED', resolved_at = ? WHERE id = ?`).run(now, escrow.id);

    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount_ngn, status, reference, description, channel, created_at)
      VALUES (?, ?, 'ESCROW_REFUND', ?, 'COMPLETED', ?, ?, 'Safety Escrow', ?)
    `).run(
      generateId(),
      escrow.payer_id,
      escrow.amount_ngn,
      `${escrow.reference}-REF`,
      `Escrow refunded by ${req.user.display_alias} (@${req.user.username})`,
      now
    );

    createNotification(db, {
      userId: escrow.payer_id,
      actorId: req.user.id,
      type: 'MESSAGE',
      title: 'Escrow Payment Refunded',
      body: `${req.user.display_alias} refunded ₦${escrow.amount_ngn.toLocaleString('en-NG')} back to your available wallet.`,
      targetId: req.user.id,
    });

    const updated = db.prepare('SELECT * FROM escrow_payments WHERE id = ?').get(escrow.id);
    res.json({ escrow: updated });
  });
}
