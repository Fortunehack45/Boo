/**
 * Boo "For You" Feed Ranking Algorithm
 *
 * Combines recency decay, engagement velocity, KYC trust signals,
 * subscriber affinity, local city relevance, media richness,
 * block-list filtering, and author-diversity dampening.
 */

const HALF_LIFE_HOURS = 18;

export function scorePost(post, context) {
  const {
    nowMs,
    viewerCity,
    subscribedIds,
    likedAuthorIds,
  } = context;

  const createdMs = Date.parse(post.created_at) || nowMs;
  const ageHours = Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60));

  // 1. Exponential recency decay (0..1)
  const recencyScore = Math.pow(0.5, ageHours / HALF_LIFE_HOURS);

  // 2. Engagement velocity (log-scaled so viral posts don't drown out everything)
  const likes = Number(post.likes_count || 0);
  const comments = Number(post.comments_count || 0);
  const reposts = Number(post.reposts_count || 0);
  const views = Number(post.views_count || 0);

  const weightedEngagement =
    likes * 1.5 +
    comments * 3.0 +
    reposts * 2.5 +
    Math.min(views, 5000) * 0.02;

  const engagementScore = Math.log10(1 + weightedEngagement);

  // 3. Trust & Verification boost (NDPA KYC verified creators)
  const trustBoost = post.author_kyc === 'VERIFIED' ? 0.35 : 0;

  // 4. Affinity boost (subscribed or previously liked author)
  let affinityBoost = 0;
  if (subscribedIds.has(post.author_id) || (post.collab_user_id && subscribedIds.has(post.collab_user_id))) {
    affinityBoost += 0.45;
  }
  if (likedAuthorIds.has(post.author_id)) {
    affinityBoost += 0.2;
  }

  // 5. Local city relevance (Lagos, Abuja, Port Harcourt, etc.)
  const postLocation = String(post.location_tag || post.author_location || '').toLowerCase();
  const cityBoost = viewerCity && postLocation.includes(viewerCity) ? 0.25 : 0;

  // 6. Media richness
  const hasMedia =
    (post.media_url && post.media_url.length > 0) ||
    (post.media_items && post.media_items !== '[]');
  const mediaBoost = hasMedia ? 0.15 : 0;

  // 7. User onboarding interests match
  let interestBoost = 0;
  if (context.interestWords && context.interestWords.length > 0) {
    const hay = `${post.content || ''} ${post.author_alias || ''}`.toLowerCase();
    let hits = 0;
    for (const w of context.interestWords) {
      if (hay.includes(w)) hits += 1;
    }
    interestBoost = Math.min(1.8, hits * 0.75);
  }

  // Combine: recency acts as both additive base and multiplier on engagement
  return (recencyScore * 2.0) + (engagementScore * (0.4 + 0.6 * recencyScore)) + trustBoost + affinityBoost + cityBoost + mediaBoost + interestBoost;
}

export async function rankForYouFeed(db, rows, viewer) {
  if (!rows || rows.length === 0) return [];

  const viewerId = viewer.id;
  const viewerCity = String(viewer.city || '').trim().toLowerCase();

  let parsedInterests = [];
  try {
    const raw = typeof viewer.interests === 'string' ? JSON.parse(viewer.interests) : viewer.interests;
    if (Array.isArray(raw)) parsedInterests = raw;
  } catch {
    parsedInterests = [];
  }
  const interestWords = Array.from(
    new Set(
      parsedInterests
        .flatMap((t) => String(t || '').toLowerCase().split(/[\s&/,]+/))
        .filter((w) => w.length >= 3)
    )
  );

  // Blocked users (bidirectional)
  const blockedRows = await db.all('SELECT blocker_id, blocked_id FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?', viewerId, viewerId);
  const blockedIds = new Set();
  for (const b of blockedRows) {
    if (b.blocker_id !== viewerId) blockedIds.add(b.blocker_id);
    if (b.blocked_id !== viewerId) blockedIds.add(b.blocked_id);
  }

  // Subscriptions & Follows
  const subRows = await db.all('SELECT target_user_id FROM subscriptions WHERE subscriber_id = ?', viewerId);
  const followRows = await db.all('SELECT target_user_id FROM follows WHERE follower_id = ?', viewerId);
  const subscribedIds = new Set([
    ...subRows.map((s) => s.target_user_id),
    ...followRows.map((f) => f.target_user_id),
  ]);

  // Authors the viewer recently liked
  const likedAuthorRows = await db.all(`
      SELECT DISTINCT p.author_id
      FROM post_likes pl
      JOIN posts p ON p.id = pl.post_id
      WHERE pl.user_id = ?
      LIMIT 50
    `, viewerId);
  const likedAuthorIds = new Set(likedAuthorRows.map((r) => r.author_id));

  // Pre-compute engagement counts in batch for candidate posts
  const postIds = rows.map((r) => r.id);
  const placeholders = postIds.map(() => '?').join(',');

  const likeCounts = new Map();
  const commentCounts = new Map();
  const repostCounts = new Map();

  for (const r of await db.all(`SELECT post_id, COUNT(*) as c FROM post_likes WHERE post_id IN (${placeholders}) GROUP BY post_id`, ...postIds)) {
    likeCounts.set(r.post_id, r.c);
  }
  for (const r of await db.all(`SELECT post_id, COUNT(*) as c FROM post_comments WHERE post_id IN (${placeholders}) GROUP BY post_id`, ...postIds)) {
    commentCounts.set(r.post_id, r.c);
  }
  for (const r of await db.all(`SELECT original_post_id, COUNT(*) as c FROM posts WHERE post_type = 'REPOST' AND original_post_id IN (${placeholders}) GROUP BY original_post_id`, ...postIds)) {
    repostCounts.set(r.original_post_id, r.c);
  }

  const nowMs = Date.now();
  const context = { nowMs, viewerCity, subscribedIds, likedAuthorIds, interestWords };

  const scored = rows
    .filter((row) => !blockedIds.has(row.author_id))
    .map((row) => {
      const enriched = {
        ...row,
        likes_count: likeCounts.get(row.id) || 0,
        comments_count: commentCounts.get(row.id) || 0,
        reposts_count: repostCounts.get(row.id) || 0,
      };
      return {
        row,
        baseScore: scorePost(enriched, context),
      };
    });

  // Sort by baseScore descending, then apply author-diversity dampening
  scored.sort((a, b) => b.baseScore - a.baseScore);

  const authorSeenCount = new Map();
  const diversified = scored.map((item) => {
    const count = authorSeenCount.get(item.row.author_id) || 0;
    authorSeenCount.set(item.row.author_id, count + 1);
    const diversityPenalty = count * 0.35;
    return {
      row: item.row,
      finalScore: item.baseScore - diversityPenalty,
    };
  });

  diversified.sort((a, b) => b.finalScore - a.finalScore);
  return diversified.map((d) => d.row);
}

/**
 * "Who to Subscribe To" creator recommendation algorithm
 */
export async function rankSuggestedCreators(db, viewer, limit = 10) {
  const viewerId = viewer.id;
  const viewerCity = String(viewer.city || '').trim().toLowerCase();

  const blockedRows = await db.all('SELECT blocker_id, blocked_id FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?', viewerId, viewerId);
  const excludedIds = new Set([viewerId]);
  for (const b of blockedRows) {
    excludedIds.add(b.blocker_id);
    excludedIds.add(b.blocked_id);
  }

  const subRows = await db.all('SELECT target_user_id FROM subscriptions WHERE subscriber_id = ?', viewerId);
  for (const s of subRows) excludedIds.add(s.target_user_id);

  const candidates = await db.all(`
      SELECT
        u.id, u.display_alias, u.username, u.avatar_url, u.bio, u.city,
        u.precise_location, u.kyc_status, u.subscription_price_ngn, u.last_active_at,
        (SELECT COUNT(*) FROM subscriptions s WHERE s.target_user_id = u.id) as subscribers_count,
        (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) as posts_count
      FROM users u
      WHERE u.role != 'admin'
    `)
    .filter((u) => !excludedIds.has(u.id));

  const nowMs = Date.now();
  const scored = candidates.map((u) => {
    const kycBoost = u.kyc_status === 'VERIFIED' ? 2.0 : 0;
    const cityBoost = viewerCity && String(u.city || '').toLowerCase() === viewerCity ? 1.2 : 0;
    const popularityScore = Math.log10(1 + Number(u.subscribers_count || 0)) * 1.5;
    const activityScore = Math.log10(1 + Number(u.posts_count || 0)) * 0.8;
    const lastActiveMs = Date.parse(u.last_active_at || '') || 0;
    const activeHours = lastActiveMs ? Math.max(0, (nowMs - lastActiveMs) / (1000 * 60 * 60)) : 999;
    const recencyBoost = Math.pow(0.5, activeHours / 48);

    return {
      ...u,
      score: kycBoost + cityBoost + popularityScore + activityScore + recencyBoost,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

/**
 * Trending hashtags & topics algorithm
 */
export async function getTrendingTopics(db, limit = 10) {
  const rows = await db.all(`
      SELECT
        ph.tag,
        COUNT(DISTINCT ph.post_id) as posts_count,
        MAX(ph.created_at) as latest_at
      FROM post_hashtags ph
      GROUP BY ph.tag
      ORDER BY posts_count DESC, latest_at DESC
      LIMIT ?
    `, limit);

  return rows.map((r) => ({
    tag: r.tag,
    postsCount: Number(r.posts_count || 0),
    latestAt: r.latest_at,
  }));
}

/**
 * Search suggestion ranking for creators/users
 */
export async function rankSearchCreators(db, query, viewer, limit = 15) {
  const q = String(query || '').trim().toLowerCase().replace(/^@/, '');
  if (!q) return [];
  const viewerCity = String(viewer?.city || '').trim().toLowerCase();

  const rows = await db.all(`
      SELECT
        u.id, u.display_alias, u.username, u.avatar_url, u.bio, u.city,
        u.kyc_status, u.subscription_price_ngn,
        (SELECT COUNT(*) FROM subscriptions s WHERE s.target_user_id = u.id) as subscribers_count
      FROM users u
      WHERE u.role != 'admin'
        AND (LOWER(u.username) LIKE ? OR LOWER(u.display_alias) LIKE ? OR LOWER(u.city) LIKE ?)
      LIMIT 50
    `, `%${q}%`, `%${q}%`, `%${q}%`);

  const scored = rows.map((u) => {
    const uname = String(u.username || '').toLowerCase();
    const alias = String(u.display_alias || '').toLowerCase();
    let matchScore = 1.0;
    if (uname === q || alias === q) matchScore = 5.0;
    else if (uname.startsWith(q) || alias.startsWith(q)) matchScore = 3.0;

    const kycBoost = u.kyc_status === 'VERIFIED' ? 1.5 : 0;
    const cityBoost = viewerCity && String(u.city || '').toLowerCase() === viewerCity ? 0.8 : 0;
    const popBoost = Math.log10(1 + Number(u.subscribers_count || 0));

    return { ...u, score: matchScore + kycBoost + cityBoost + popBoost };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
