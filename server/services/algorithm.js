import {
  extractTopicsFromPost,
  inferPostContentMeta,
  MIN_SAMPLE_IMPRESSIONS,
} from './fypService.js';
import { tryRankFypWithRust } from './rustFypBridge.js';

/**
 * Boo "For You" Explainable Personalized Ranking Algorithm
 *
 * Combines:
 * - Recency decay (18h half-life)
 * - Engagement velocity (likes, comments, reposts, views)
 * - Dwell-time & video completion-driven post quality + progressive distribution (SEED -> EXPANDING -> VIRAL / COOLED)
 * - Confidence-aware Bayesian smoothing (protects new creators < MIN_SAMPLE_IMPRESSIONS)
 * - Learned user topic / creator / format affinities (positive dwell/engagement vs skips)
 * - Onboarding interests, KYC trust, follow/subscription affinity, local city relevance
 * - Explicit negative controls (hide, not interested, mute creator) & diversity dampening
 */

const HALF_LIFE_HOURS = 18;

export function scorePost(post, context) {
  const {
    nowMs,
    viewerCity,
    subscribedIds,
    likedAuthorIds,
    interestWords,
    topicAffinity = new Map(),
    creatorAffinity = new Map(),
    formatAffinity = new Map(),
    perfStats = null,
    lessLikePostIds = new Set(),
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

  // 4. Relationship affinity (subscribed/followed or previously liked author)
  let affinityBoost = 0;
  if (subscribedIds.has(post.author_id) || (post.collab_user_id && subscribedIds.has(post.collab_user_id))) {
    affinityBoost += 0.5;
  }
  if (likedAuthorIds.has(post.author_id)) {
    affinityBoost += 0.2;
  }

  // 5. Learned personalized behavioral affinity (topics + creator + format)
  const postTopics = post._topics || extractTopicsFromPost(post);
  let topicSum = 0;
  let topicMatches = 0;
  for (const t of postTopics) {
    const val = topicAffinity.get(t);
    if (typeof val === 'number' && val !== 0) {
      topicSum += val;
      topicMatches += 1;
    }
  }
  const avgTopicAffinity = topicMatches > 0 ? topicSum / topicMatches : 0;
  const learnedTopicBoost = Math.max(-2.2, Math.min(2.8, avgTopicAffinity * 0.65));

  const learnedCreatorScore = creatorAffinity.get(post.author_id) || 0;
  const learnedCreatorBoost = Math.max(-1.8, Math.min(2.2, learnedCreatorScore * 0.45));

  const contentMeta = post._meta || inferPostContentMeta(post);
  const learnedFormatScore = formatAffinity.get(contentMeta.contentType) || 0;
  const learnedFormatBoost = Math.max(-0.4, Math.min(0.5, learnedFormatScore * 0.15));

  // 6. Progressive distribution & confidence-aware quality score
  let distributionBoost = 0;
  if (perfStats) {
    const imp = Number(perfStats.impressions || 0);
    const q = Number(perfStats.quality_score ?? 0.5);
    const stage = perfStats.distribution_stage || 'SEED';
    if (imp < MIN_SAMPLE_IMPRESSIONS) {
      // New-creator / fresh-post exploration bonus so low sample size is never penalized
      distributionBoost += 0.35;
    } else if (stage === 'VIRAL') {
      distributionBoost += 0.9 + (q - 0.5) * 0.8;
    } else if (stage === 'EXPANDING') {
      distributionBoost += 0.45 + (q - 0.5) * 0.6;
    } else if (stage === 'COOLED') {
      distributionBoost -= 0.75;
    } else {
      distributionBoost += (q - 0.5) * 0.4;
    }
  } else {
    // Unseen / brand new post gets initial seed distribution fairness
    distributionBoost += 0.35;
  }

  // 7. Local city relevance (Lagos, Abuja, Port Harcourt, etc.)
  const postLocation = String(post.location_tag || post.author_location || '').toLowerCase();
  const cityBoost = viewerCity && postLocation.includes(viewerCity) ? 0.25 : 0;

  // 8. Media richness
  const hasMedia =
    (post.media_url && post.media_url.length > 0) ||
    (post.media_items && post.media_items !== '[]');
  const mediaBoost = hasMedia ? 0.15 : 0;

  // 9. User onboarding interests match
  let interestBoost = 0;
  if (interestWords && interestWords.length > 0) {
    const hay = `${post.content || ''} ${post.author_alias || ''}`.toLowerCase();
    let hits = 0;
    for (const w of interestWords) {
      if (hay.includes(w)) hits += 1;
    }
    interestBoost = Math.min(1.8, hits * 0.75);
  }

  // 10. Explicit "less like this" soft penalty
  const lessPenalty = lessLikePostIds.has(post.id) ? 2.5 : 0;

  return (
    recencyScore * 2.0 +
    engagementScore * (0.4 + 0.6 * recencyScore) +
    trustBoost +
    affinityBoost +
    learnedTopicBoost +
    learnedCreatorBoost +
    learnedFormatBoost +
    distributionBoost +
    cityBoost +
    mediaBoost +
    interestBoost -
    lessPenalty
  );
}

export async function rankForYouFeed(db, rows, viewer, precomputedCounts = null) {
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

  const postIds = rows.map((r) => r.id);
  const placeholders = postIds.map(() => '?').join(',');

  // Parallel batch queries — eliminates sequential query waterfall
  const [
    blockedRows,
    mutedRows,
    feedbackRows,
    subRows,
    followRows,
    likedAuthorRows,
    interestRows,
    perfRows,
    likeRows,
    commentRows,
    repostRows,
  ] = await Promise.all([
    db.all('SELECT blocker_id, blocked_id FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?', viewerId, viewerId),
    db.all('SELECT muted_user_id FROM user_muted_creators WHERE user_id = ?', viewerId).catch(() => []),
    db.all('SELECT post_id, feedback_type FROM user_feed_feedback WHERE user_id = ?', viewerId).catch(() => []),
    db.all('SELECT target_user_id FROM subscriptions WHERE subscriber_id = ?', viewerId),
    db.all('SELECT target_user_id FROM follows WHERE follower_id = ?', viewerId),
    db.all(
      `SELECT DISTINCT p.author_id FROM post_likes pl JOIN posts p ON p.id = pl.post_id WHERE pl.user_id = ? LIMIT 50`,
      viewerId
    ),
    db
      .all('SELECT entity_type, entity_key, affinity_score FROM user_interest_profiles WHERE user_id = ?', viewerId)
      .catch(() => []),
    db
      .all(`SELECT * FROM post_performance_stats WHERE post_id IN (${placeholders})`, ...postIds)
      .catch(() => []),
    precomputedCounts
      ? Promise.resolve([])
      : db.all(`SELECT post_id, COUNT(*) as c FROM post_likes WHERE post_id IN (${placeholders}) GROUP BY post_id`, ...postIds),
    precomputedCounts
      ? Promise.resolve([])
      : db.all(`SELECT post_id, COUNT(*) as c FROM post_comments WHERE post_id IN (${placeholders}) GROUP BY post_id`, ...postIds),
    precomputedCounts
      ? Promise.resolve([])
      : db.all(
          `SELECT original_post_id, COUNT(*) as c FROM posts WHERE post_type = 'REPOST' AND original_post_id IN (${placeholders}) GROUP BY original_post_id`,
          ...postIds
        ),
  ]);

  const blockedIds = new Set();
  for (const b of blockedRows) {
    if (b.blocker_id !== viewerId) blockedIds.add(b.blocker_id);
    if (b.blocked_id !== viewerId) blockedIds.add(b.blocked_id);
  }
  for (const m of mutedRows) {
    blockedIds.add(m.muted_user_id);
  }

  const hiddenPostIds = new Set();
  const lessLikePostIds = new Set();
  for (const fb of feedbackRows) {
    if (fb.feedback_type === 'hide' || fb.feedback_type === 'not_interested') {
      hiddenPostIds.add(fb.post_id);
    } else if (fb.feedback_type === 'less_like_this') {
      lessLikePostIds.add(fb.post_id);
    }
  }

  const subscribedIds = new Set([
    ...subRows.map((s) => s.target_user_id),
    ...followRows.map((f) => f.target_user_id),
  ]);
  const likedAuthorIds = new Set(likedAuthorRows.map((r) => r.author_id));

  const topicAffinity = new Map();
  const creatorAffinity = new Map();
  const formatAffinity = new Map();
  for (const row of interestRows) {
    const val = Number(row.affinity_score || 0);
    if (row.entity_type === 'topic') topicAffinity.set(row.entity_key, val);
    else if (row.entity_type === 'creator') creatorAffinity.set(row.entity_key, val);
    else if (row.entity_type === 'format') formatAffinity.set(row.entity_key, val);
  }

  const perfMap = new Map(perfRows.map((p) => [p.post_id, p]));

  const likeCounts = precomputedCounts?.likeCounts || new Map(likeRows.map((r) => [r.post_id, r.c]));
  const commentCounts = precomputedCounts?.commentCounts || new Map(commentRows.map((r) => [r.post_id, r.c]));
  const repostCounts = precomputedCounts?.repostCounts || new Map(repostRows.map((r) => [r.original_post_id, r.c]));

  const nowMs = Date.now();
  const context = {
    nowMs,
    viewerCity,
    subscribedIds,
    likedAuthorIds,
    interestWords,
    topicAffinity,
    creatorAffinity,
    formatAffinity,
    lessLikePostIds,
  };

  const isFollowedSourceRow = (row) => {
    if (subscribedIds.has(row.author_id)) return true;
    if (row.collab_user_id && subscribedIds.has(row.collab_user_id)) return true;
    if (row.original_author_id && subscribedIds.has(row.original_author_id)) return true;
    if (row.collab_user_ids_json && row.collab_user_ids_json !== '[]') {
      try {
        const ids = JSON.parse(row.collab_user_ids_json);
        if (Array.isArray(ids) && ids.some((cid) => subscribedIds.has(cid))) return true;
      } catch {
        // ignore invalid json
      }
    }
    return false;
  };

  const filteredRows = rows.filter(
    (row) => !blockedIds.has(row.author_id) && !hiddenPostIds.has(row.id)
  );
  if (filteredRows.length === 0) return [];

  // Prepare compact candidate features once for both Rust acceleration & JS fallback
  const prepared = filteredRows.map((row) => {
    const topics = extractTopicsFromPost(row);
    const meta = inferPostContentMeta(row);
    const likesCount = likeCounts.get(row.id) || 0;
    const commentsCount = commentCounts.get(row.id) || 0;
    const repostsCount = repostCounts.get(row.id) || 0;
    const perfStats = perfMap.get(row.id) || null;
    const isFollowedSource = isFollowedSourceRow(row);

    let topicSum = 0;
    let topicMatches = 0;
    for (const t of topics) {
      const val = topicAffinity.get(t);
      if (typeof val === 'number' && val !== 0) {
        topicSum += val;
        topicMatches += 1;
      }
    }
    const avgTopicAffinity = topicMatches > 0 ? topicSum / topicMatches : 0;

    let interestHits = 0;
    if (interestWords.length > 0) {
      const hay = `${row.content || ''} ${row.author_alias || ''}`.toLowerCase();
      for (const w of interestWords) {
        if (hay.includes(w)) interestHits += 1;
      }
    }

    const postLocation = String(row.location_tag || row.author_location || '').toLowerCase();
    const hasMedia =
      Boolean(row.media_url && row.media_url.length > 0) ||
      Boolean(row.media_items && row.media_items !== '[]');
    const createdMs = Date.parse(row.created_at) || nowMs;

    return {
      row,
      topics,
      meta,
      likesCount,
      commentsCount,
      repostsCount,
      perfStats,
      isFollowedSource,
      rustCandidate: {
        id: row.id,
        author_id: row.author_id,
        age_hours: Math.max(0, (nowMs - createdMs) / 3_600_000),
        likes_count: likesCount,
        comments_count: commentsCount,
        reposts_count: repostsCount,
        views_count: Number(row.views_count || 0),
        author_verified: row.author_kyc === 'VERIFIED',
        is_followed_source: isFollowedSource,
        is_liked_author: likedAuthorIds.has(row.author_id),
        has_media: hasMedia,
        city_match: Boolean(viewerCity && postLocation.includes(viewerCity)),
        interest_hits: interestHits,
        less_like_this: lessLikePostIds.has(row.id),
        topic_affinity: avgTopicAffinity,
        creator_affinity: creatorAffinity.get(row.author_id) || 0,
        format_affinity: formatAffinity.get(meta.contentType) || 0,
        perf_impressions: Number(perfStats?.impressions || 0),
        perf_quality_score: Number(perfStats?.quality_score ?? 0.5),
        distribution_stage: String(perfStats?.distribution_stage || 'SEED'),
        primary_topic: topics[0] || '',
      },
    };
  });

  // 1. Accelerated Rust ranking path (with automatic JS fallback if disabled or errored)
  const rustRanked = tryRankFypWithRust(
    prepared.map((p) => p.rustCandidate),
    {
      min_sample_impressions: MIN_SAMPLE_IMPRESSIONS,
      max_followed_before_dampen: 2,
      limit: 0,
    }
  );
  if (rustRanked && rustRanked.length > 0) {
    const out = [];
    for (const item of rustRanked) {
      const idx = Number(item?.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < prepared.length) {
        out.push(prepared[idx].row);
      }
    }
    if (out.length === prepared.length) {
      return out;
    }
  }

  // 2. Preserved JS fallback scoring + diversity + followed-source moderation
  const scored = prepared.map((p) => {
    const enriched = {
      ...p.row,
      _topics: p.topics,
      _meta: p.meta,
      likes_count: p.likesCount,
      comments_count: p.commentsCount,
      reposts_count: p.repostsCount,
    };
    return {
      row: p.row,
      topics: p.topics,
      isFollowedSource: p.isFollowedSource,
      baseScore: scorePost(enriched, { ...context, perfStats: p.perfStats }),
    };
  });

  scored.sort((a, b) => b.baseScore - a.baseScore);

  const authorSeenCount = new Map();
  const topicSeenCount = new Map();
  let followedSeenCount = 0;
  const diversified = scored.map((item) => {
    const aCount = authorSeenCount.get(item.row.author_id) || 0;
    authorSeenCount.set(item.row.author_id, aCount + 1);
    const primaryTopic = item.topics[0] || '';
    const tCount = primaryTopic ? topicSeenCount.get(primaryTopic) || 0 : 0;
    if (primaryTopic) topicSeenCount.set(primaryTopic, tCount + 1);

    const followedPenalty = item.isFollowedSource
      ? Math.max(0, followedSeenCount++ - 2) * 0.45
      : 0;
    const diversityPenalty = aCount * 0.4 + Math.max(0, tCount - 1) * 0.18 + followedPenalty;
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
