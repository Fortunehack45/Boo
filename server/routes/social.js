import { z } from 'zod';
import { generateId, hashSecret } from '../utils/crypto.js';

const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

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
      cu.display_alias as collab_alias, cu.username as collab_username,
      cu.avatar_url as collab_avatar, cu.kyc_status as collab_kyc
    FROM posts p
    JOIN users u ON u.id = p.author_id
    LEFT JOIN users cu ON cu.id = p.collab_user_id
    WHERE p.id = ?
  `);

  const countLikes = db.prepare('SELECT COUNT(*) as c FROM post_likes WHERE post_id = ?');
  const countReposts = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE post_type = 'REPOST' AND original_post_id = ?`);
  const countComments = db.prepare('SELECT COUNT(*) as c FROM post_comments WHERE post_id = ?');
  const hasLiked = db.prepare('SELECT 1 as ok FROM post_likes WHERE user_id = ? AND post_id = ?');
  const hasReposted = db.prepare(`SELECT 1 as ok FROM posts WHERE author_id = ? AND post_type = 'REPOST' AND original_post_id = ?`);

  return rawPosts.map((p) => {
    const targetId = p.post_type === 'REPOST' && p.original_post_id ? p.original_post_id : p.id;
    const originalPost = p.post_type === 'REPOST' && p.original_post_id ? getPostById.get(p.original_post_id) : null;

    return {
      ...p,
      likes_count: countLikes.get(targetId).c,
      reposts_count: countReposts.get(targetId).c,
      comments_count: countComments.get(targetId).c,
      liked_by_me: Boolean(hasLiked.get(viewerId, targetId)),
      reposted_by_me: Boolean(hasReposted.get(viewerId, targetId)),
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

    res.json({ tab, posts: hydratePosts(db, rows, req.user.id) });
  });

  const createPostSchema = z.object({
    content: z.string().min(1, 'Post cannot be empty').max(500),
    mediaUrl: z.string().max(400).optional().default(''),
    collabUserId: z.string().nullable().optional(),
    hideLocation: z.boolean().optional(),
  });

  app.post('/api/posts', requireAuth, (req, res) => {
    const parsed = createPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid post' });
    }
    const { content, mediaUrl, collabUserId, hideLocation } = parsed.data;
    const isCollab = Boolean(collabUserId && collabUserId !== req.user.id);
    if (isCollab) {
      const partner = db.prepare('SELECT id FROM users WHERE id = ?').get(collabUserId);
      if (!partner) return res.status(404).json({ error: 'Selected collaborator not found.' });
    }

    const shouldShowLocation =
      hideLocation !== undefined ? !hideLocation : Boolean(req.user.show_location_on_posts);
    const resolvedLocation = shouldShowLocation ? (req.user.precise_location || req.user.city).trim() : '';

    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, author_id, content, media_url, post_type, original_post_id, collab_user_id, location_tag, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)
    `).run(
      id,
      req.user.id,
      content.trim(),
      mediaUrl.trim(),
      isCollab ? 'COLLAB' : 'POST',
      isCollab ? collabUserId : null,
      resolvedLocation,
      now
    );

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

    res.status(201).json({ id, post_type: isCollab ? 'COLLAB' : 'POST', created_at: now });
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

  // ---------------------------------------------------------------------------
  // 1b. INFINITE-DEPTH COMMENTS & REPLIES
  // ---------------------------------------------------------------------------
  app.get('/api/posts/:id/comments', requireAuth, (req, res) => {
    const post = db.prepare('SELECT id, post_type, original_post_id FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const targetId = post.post_type === 'REPOST' && post.original_post_id ? post.original_post_id : post.id;

    const rows = db.prepare(`
      SELECT
        c.id, c.post_id, c.parent_comment_id, c.author_id, c.content, c.created_at,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc,
        (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) as likes_count,
        EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) as liked_by_me
      FROM post_comments c
      JOIN users u ON u.id = c.author_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC
    `).all(req.user.id, targetId);

    const comments = rows.map((r) => ({ ...r, liked_by_me: Boolean(r.liked_by_me) }));
    res.json({ postId: targetId, comments });
  });

  const createCommentSchema = z.object({
    content: z.string().min(1, 'Comment cannot be empty').max(600),
    parentCommentId: z.string().nullable().optional(),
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
      INSERT INTO post_comments (id, post_id, parent_comment_id, author_id, content, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, targetId, parentId, req.user.id, parsed.data.content.trim(), now);

    if (parentComment) {
      createNotification(db, {
        userId: parentComment.author_id,
        actorId: req.user.id,
        type: 'REPLY',
        title: 'New Reply',
        body: `${req.user.display_alias} (@${req.user.username}) replied: ${parsed.data.content.trim().slice(0, 70)}`,
        targetId: targetId,
      });
    } else {
      createNotification(db, {
        userId: targetPost.author_id,
        actorId: req.user.id,
        type: 'COMMENT',
        title: 'New Comment',
        body: `${req.user.display_alias} (@${req.user.username}) commented: ${parsed.data.content.trim().slice(0, 70)}`,
        targetId: targetId,
      });
    }

    const created = db.prepare(`
      SELECT
        c.id, c.post_id, c.parent_comment_id, c.author_id, c.content, c.created_at,
        u.display_alias as author_alias, u.username as author_username,
        u.avatar_url as author_avatar, u.kyc_status as author_kyc
      FROM post_comments c
      JOIN users u ON u.id = c.author_id
      WHERE c.id = ?
    `).get(id);

    res.status(201).json({ comment: { ...created, likes_count: 0, liked_by_me: false } });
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

  // ---------------------------------------------------------------------------
  // 2. FULL PROFILE PAGE (Subscribers, Bio, Name, @username, PFP, Banner,
  //    Precise Nigeria Location, Account Created Date, Verified Status,
  //    Username Change Count, Posts / Reposts / Collabs)
  // ---------------------------------------------------------------------------
  app.get('/api/users/:identifier/profile', requireAuth, (req, res) => {
    const identifier = req.params.identifier;
    const profile = db.prepare(`
      SELECT
        id, role, display_alias, username, username_change_count,
        city, precise_location, bio, avatar_url, banner_url, kyc_status, created_at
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
      reposts: hydratePosts(db, reposts, req.user.id),
      collabs: hydratePosts(db, collabs, req.user.id),
    });
  });

  const updateProfileSchema = z.object({
    displayAlias: z.string().min(2).max(40).optional(),
    username: z.string().regex(USERNAME_REGEX, 'Username must be 3-24 lowercase letters, numbers, or underscores').optional(),
    bio: z.string().max(300).optional(),
    avatarUrl: z.string().max(400).optional(),
    bannerUrl: z.string().max(400).optional(),
  });

  app.patch('/api/profile', requireAuth, (req, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    }
    const d = parsed.data;
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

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
             city, precise_location, bio, avatar_url, banner_url, show_location_on_posts, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);

    res.json({ user: updated });
  });

  // Subscribe / Unsubscribe toggle
  app.post('/api/users/:id/subscribe', requireAuth, (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot subscribe to your own profile.' });
    }
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const existing = db.prepare('SELECT 1 FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ?').get(req.user.id, targetId);
    if (existing) {
      db.prepare('DELETE FROM subscriptions WHERE subscriber_id = ? AND target_user_id = ?').run(req.user.id, targetId);
      const count = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE target_user_id = ?').get(targetId).c;
      return res.json({ subscribed: false, subscribers_count: count });
    }

    db.prepare('INSERT INTO subscriptions (subscriber_id, target_user_id, created_at) VALUES (?, ?, ?)').run(req.user.id, targetId, new Date().toISOString());
    createNotification(db, {
      userId: targetId,
      actorId: req.user.id,
      type: 'SUBSCRIBE',
      title: 'New Subscriber',
      body: `${req.user.display_alias} (@${req.user.username}) subscribed to your profile.`,
      targetId: req.user.id,
    });
    const count = db.prepare('SELECT COUNT(*) as c FROM subscriptions WHERE target_user_id = ?').get(targetId).c;
    res.json({ subscribed: true, subscribers_count: count });
  });

  // ---------------------------------------------------------------------------
  // 3. SEARCH (Users by name, @username, Nigeria location + Posts)
  // ---------------------------------------------------------------------------
  app.get('/api/search', requireAuth, (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const location = String(req.query.location || '').trim().toLowerCase();
    const verifiedOnly = req.query.verifiedOnly === 'true';

    let usersSql = `
      SELECT
        u.id, u.role, u.display_alias, u.username, u.username_change_count,
        u.city, u.precise_location, u.bio, u.avatar_url, u.kyc_status, u.created_at,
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
    if (q) {
      postsSql += ` AND (lower(p.content) LIKE ? OR lower(p.location_tag) LIKE ? OR lower(u.display_alias) LIKE ? OR lower(u.username) LIKE ?)`;
      const like = `%${q}%`;
      postParams.push(like, like, like, like);
    }
    if (location) {
      postsSql += ` AND (lower(p.location_tag) LIKE ? OR lower(u.precise_location) LIKE ?)`;
      const locLike = `%${location}%`;
      postParams.push(locLike, locLike);
    }
    if (verifiedOnly) {
      postsSql += ` AND u.kyc_status = 'VERIFIED'`;
    }
    postsSql += ` ORDER BY p.created_at DESC LIMIT 20`;

    const posts = hydratePosts(db, db.prepare(postsSql).all(...postParams), req.user.id);
    res.json({ users, posts });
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
          r.body ||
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
      SELECT id, display_alias, username, avatar_url, kyc_status, precise_location
      FROM users WHERE id = ?
    `).get(req.params.peerId);
    if (!peer) return res.status(404).json({ error: 'Member not found.' });

    db.prepare('UPDATE messages SET is_read = 1 WHERE sender_id = ? AND recipient_id = ?').run(peer.id, req.user.id);

    const messages = db.prepare(`
      SELECT * FROM messages
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
      ORDER BY created_at ASC
      LIMIT 100
    `).all(req.user.id, peer.id, peer.id, req.user.id);

    res.json({ peer, messages });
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

    const peer = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.peerId);
    if (!peer || peer.id === req.user.id) {
      return res.status(404).json({ error: 'Recipient not found.' });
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
        INSERT INTO wallets (user_id, available_balance_ngn, pending_balance_ngn, bank_name, account_last4, account_name, updated_at)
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
  const NG_DISTRICTS = [
    { name: 'Victoria Island, Eti-Osa, Lagos', city: 'Lagos', lat: 6.4281, lng: 3.4219 },
    { name: 'Ikoyi, Eti-Osa, Lagos', city: 'Lagos', lat: 6.4549, lng: 3.4346 },
    { name: 'Lekki Phase 1, Eti-Osa, Lagos', city: 'Lagos', lat: 6.4474, lng: 3.4723 },
    { name: 'Ikeja GRA, Ikeja, Lagos', city: 'Lagos', lat: 6.5818, lng: 3.3515 },
    { name: 'Yaba, Lagos Mainland, Lagos', city: 'Lagos', lat: 6.5095, lng: 3.3711 },
    { name: 'Surulere, Lagos', city: 'Lagos', lat: 6.5015, lng: 3.3581 },
    { name: 'Wuse II, Municipal Area Council, Abuja FCT', city: 'Abuja', lat: 9.0765, lng: 7.4760 },
    { name: 'Maitama, Municipal Area Council, Abuja FCT', city: 'Abuja', lat: 9.0882, lng: 7.4934 },
    { name: 'Gwarinpa, Abuja FCT', city: 'Abuja', lat: 9.1099, lng: 7.4042 },
    { name: 'New GRA Phase 2, Port Harcourt, Rivers', city: 'Port Harcourt', lat: 4.8242, lng: 7.0036 },
    { name: 'Bodija, Ibadan North, Oyo', city: 'Ibadan', lat: 7.4198, lng: 3.9114 },
    { name: 'GRA, Enugu North, Enugu', city: 'Enugu', lat: 6.4599, lng: 7.4951 },
    { name: 'Nassarawa GRA, Kano', city: 'Kano', lat: 12.0022, lng: 8.5920 },
  ];

  function resolveNigeriaDistrict(lat, lng) {
    let best = NG_DISTRICTS[0];
    let bestDist = Infinity;
    for (const d of NG_DISTRICTS) {
      const dist = Math.hypot(lat - d.lat, lng - d.lng);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  async function reverseGeocodeNigeria(lat, lng) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=14&addressdetails=1`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'AegisNG-SafetyApp/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (resp.ok) {
        const data = await resp.json();
        const a = data?.address || {};
        const area = a.suburb || a.neighbourhood || a.city_district || a.town || a.village || '';
        const city = a.city || a.county || a.state_district || a.state || '';
        const state = a.state || '';
        const parts = [area, city, state].filter((v, i, arr) => v && arr.indexOf(v) === i);
        if (parts.length > 0) {
          return {
            name: parts.slice(0, 3).join(', '),
            city: city || state || 'Nigeria',
            source: 'GPS_GEOCODED',
          };
        }
      }
    } catch {
      // Offline or rate-limited — fall back cleanly to built-in Nigeria district matcher
    }
    const fallback = resolveNigeriaDistrict(lat, lng);
    return { name: fallback.name, city: fallback.city, source: 'GPS_MATCHED' };
  }

  app.post('/api/location/detect', requireAuth, async (req, res) => {
    const { lat, lng } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number' || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Valid GPS coordinates are required to detect your location.' });
    }
    const matched = await reverseGeocodeNigeria(lat, lng);
    db.prepare('UPDATE users SET city = ?, precise_location = ? WHERE id = ?').run(
      matched.city,
      matched.name,
      req.user.id
    );
    const updated = db.prepare(`
      SELECT id, email, phone, role, display_alias, username, username_change_count,
             city, precise_location, bio, avatar_url, banner_url, show_location_on_posts, dob, kyc_status, created_at
      FROM users WHERE id = ?
    `).get(req.user.id);
    res.json({ user: updated, detected: matched });
  });

  app.patch('/api/settings', requireAuth, (req, res) => {
    const { showLocationOnPosts } = req.body || {};
    if (typeof showLocationOnPosts !== 'boolean') {
      return res.status(400).json({ error: 'showLocationOnPosts boolean is required.' });
    }
    db.prepare('UPDATE users SET show_location_on_posts = ? WHERE id = ?').run(
      showLocationOnPosts ? 1 : 0,
      req.user.id
    );
    const updated = db.prepare(`
      SELECT id, email, phone, role, display_alias, username, username_change_count,
             city, precise_location, bio, avatar_url, banner_url, show_location_on_posts, dob, kyc_status, created_at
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
}
