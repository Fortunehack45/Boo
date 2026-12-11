import crypto from 'node:crypto';
import { cacheService } from './cacheService.js';

/**
 * Intelligent FYP Telemetry, Dwell-Time & Progressive Distribution Engine
 * ------------------------------------------------------------------------
 * Explainable, confidence-aware recommendation pipeline:
 * - Content-type & length-normalized dwell time (NO universal 5-second rule).
 * - Distinguishes accidental scroll-bys (<600ms) and background tabs from genuine skips & reads.
 * - Async batched telemetry ingestion so feed & UI requests never block.
 * - Progressive post distribution: SEED -> EXPANDING -> VIRAL / COOLED with
 *   MIN_SAMPLE_IMPRESSIONS = 10 Bayesian smoothing for new-creator fairness.
 */

export const MIN_SAMPLE_IMPRESSIONS = 10;

export function buildAffinityClamp(db, innerExpr) {
  return db.dialect === 'postgres'
    ? `GREATEST(-5.0, LEAST(12.0, (${innerExpr})::double precision))`
    : `MAX(-5.0, MIN(12.0, ${innerExpr}))`;
}

const STOPWORDS = new Set([
  'about', 'after', 'again', 'also', 'been', 'before', 'being', 'between', 'could',
  'every', 'first', 'from', 'have', 'here', 'just', 'like', 'more', 'most', 'much',
  'only', 'other', 'over', 'some', 'such', 'than', 'that', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'today', 'very', 'what',
  'when', 'where', 'which', 'while', 'will', 'with', 'would', 'your', 'http', 'https',
]);

export function parseMediaItemsSafe(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function inferPostContentMeta(post) {
  const text = String(post?.content || '');
  const items = parseMediaItemsSafe(post?.media_items);
  const hasVideo =
    items.some((m) => String(m?.type || '').toLowerCase() === 'video') ||
    /\.(mp4|webm|mov)(\?|$)/i.test(String(post?.media_url || ''));
  const hasImage =
    !hasVideo &&
    (items.some((m) => String(m?.type || '').toLowerCase() === 'image') ||
      Boolean(post?.media_url));

  const videoDurationSec = items.reduce((maxDur, m) => {
    const d = Number(m?.durationSec || m?.duration_sec || 0);
    return d > maxDur ? d : maxDur;
  }, 0);

  const contentType = hasVideo ? 'video' : hasImage ? 'image' : 'text';
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

  // Content-type and length-normalized expected consumption time (seconds)
  let expectedConsumeSec = 3.5;
  if (contentType === 'text') {
    expectedConsumeSec = Math.max(3.5, Math.min(45, 2.5 + wordCount * 0.28));
  } else if (contentType === 'image') {
    const mediaCount = Math.max(1, items.length || 1);
    expectedConsumeSec = Math.max(5, Math.min(40, 4.0 + (mediaCount - 1) * 2.5 + wordCount * 0.2));
  } else if (contentType === 'video') {
    const targetDur = videoDurationSec > 0 ? videoDurationSec * 0.75 : 12;
    expectedConsumeSec = Math.max(6, Math.min(60, targetDur));
  }

  return {
    contentType,
    contentLength: text.length,
    wordCount,
    videoDurationSec,
    expectedConsumeSec: Number(expectedConsumeSec.toFixed(2)),
  };
}

export function extractTopicsFromPost(post) {
  const text = String(post?.content || '').toLowerCase();
  const topics = new Set();

  // Extract hashtags first (#crypto, #afrobeats, etc.)
  const hashtags = text.match(/#[a-z0-9_]{2,30}/g) || [];
  for (const tag of hashtags) {
    topics.add(tag.slice(1));
  }

  // Extract clean domain keywords
  const words = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/);
  for (const w of words) {
    if (w.length >= 4 && !STOPWORDS.has(w)) {
      topics.add(w);
    }
    if (topics.size >= 6) break;
  }

  return Array.from(topics).slice(0, 6);
}

/**
 * Classify dwell signal using content-type/length-adjusted expected consumption time.
 * Never applies a blind universal 5-second cutoff.
 */
export function classifyDwellSignal({
  dwellMs = 0,
  expectedConsumeSec = 6,
  isBackground = false,
  eventType = 'dwell',
  completionRatio = 0,
  replayed = false,
} = {}) {
  if (isBackground) {
    return { classification: 'background', affinityDelta: 0, isMeaningful: false, isSkip: false };
  }
  if (eventType === 'profile_visit' || eventType === 'expand' || eventType === 'share') {
    return { classification: 'strong_positive', affinityDelta: 1.4, isMeaningful: true, isSkip: false };
  }
  if (eventType === 'video_replay' || replayed) {
    return { classification: 'video_replay', affinityDelta: 1.8, isMeaningful: true, isSkip: false };
  }
  if (eventType === 'video_complete' || completionRatio >= 0.85) {
    return { classification: 'video_complete', affinityDelta: 1.5, isMeaningful: true, isSkip: false };
  }

  // Filter accidental sub-600ms scroll-bys (neither positive nor negative)
  if (dwellMs > 0 && dwellMs < 600) {
    return { classification: 'accidental', affinityDelta: 0, isMeaningful: false, isSkip: false };
  }

  const dwellSec = Math.max(0, Number(dwellMs || 0)) / 1000;
  const expected = Math.max(3, Number(expectedConsumeSec || 6));
  const ratio = dwellSec / expected;

  if (ratio >= 0.8 || dwellSec >= 12) {
    return { classification: 'meaningful_read', affinityDelta: 1.1, isMeaningful: true, isSkip: false };
  }
  if (ratio >= 0.35 || eventType === 'impression') {
    return { classification: 'neutral_glance', affinityDelta: 0.1, isMeaningful: false, isSkip: false };
  }
  // Deliberate brief view (e.g. 1.5-3.5s on long/video post) and scrolled away -> weak negative
  return { classification: 'skip', affinityDelta: -0.45, isMeaningful: false, isSkip: true };
}

/**
 * Bayesian/Wilson-style confidence-aware post quality & progressive distribution stage.
 */
export function computeProgressiveDistribution(stats) {
  const impressions = Math.max(0, Number(stats?.impressions || 0));
  const meaningful = Math.max(0, Number(stats?.meaningful_reads || 0));
  const fastSkips = Math.max(0, Number(stats?.fast_skips || 0));
  const videoStarts = Math.max(0, Number(stats?.video_starts || 0));
  const videoCompletions = Math.max(0, Number(stats?.video_completions || 0));
  const videoReplays = Math.max(0, Number(stats?.video_replays || 0));
  const engagements = Math.max(0, Number(stats?.positive_engagements || 0));
  const negFeedback = Math.max(0, Number(stats?.negative_feedbacks || 0));

  // Bayesian prior: equivalent to 5 neutral-positive prior impressions (0.55 prior quality)
  const PRIOR_WEIGHT = 5;
  const PRIOR_POSITIVES = 2.75;

  const positiveMass =
    meaningful * 1.0 +
    engagements * 1.6 +
    videoCompletions * 1.4 +
    videoReplays * 1.8 -
    fastSkips * 0.35 -
    negFeedback * 1.5;

  const clampedPositive = Math.max(0, positiveMass);
  const videoCompletionBonus = videoStarts >= 3 ? (videoCompletions / videoStarts) * 0.15 : 0;

  const qualityScore = Math.max(
    0.05,
    Math.min(0.99, (clampedPositive + PRIOR_POSITIVES) / (impressions + PRIOR_WEIGHT) + videoCompletionBonus)
  );
  const confidence = Math.max(0, Math.min(1, impressions / (MIN_SAMPLE_IMPRESSIONS * 3)));

  let distributionStage = 'SEED';
  if (impressions >= MIN_SAMPLE_IMPRESSIONS) {
    if (qualityScore >= 0.65 && impressions >= 30) {
      distributionStage = 'VIRAL';
    } else if (qualityScore >= 0.5) {
      distributionStage = 'EXPANDING';
    } else if (qualityScore < 0.34 && impressions >= 15) {
      distributionStage = 'COOLED';
    } else {
      distributionStage = 'SEED';
    }
  }

  return {
    qualityScore: Number(qualityScore.toFixed(4)),
    confidence: Number(confidence.toFixed(4)),
    distributionStage,
  };
}

// Async non-blocking micro-batch telemetry queue
const pendingTelemetryQueue = [];
let flushTimer = null;

export function enqueueFypTelemetryEvents(db, userId, events = []) {
  if (!userId || !Array.isArray(events) || events.length === 0) return 0;
  const accepted = [];
  for (const raw of events.slice(0, 50)) {
    if (!raw || typeof raw.postId !== 'string' || !raw.postId) continue;
    accepted.push({
      userId,
      postId: raw.postId,
      eventType: String(raw.eventType || 'impression'),
      dwellMs: Math.max(0, Math.min(3600_000, Math.round(Number(raw.dwellMs || 0)))),
      videoWatchMs: Math.max(0, Math.min(3600_000, Math.round(Number(raw.videoWatchMs || 0)))),
      videoDurationMs: Math.max(0, Math.min(3600_000, Math.round(Number(raw.videoDurationMs || 0)))),
      completionRatio: Math.max(0, Math.min(2, Number(raw.completionRatio || 0))),
      isBackground: raw.isBackground ? 1 : 0,
      createdAt: new Date().toISOString(),
    });
  }
  pendingTelemetryQueue.push(...accepted);

  if (pendingTelemetryQueue.length >= 32) {
    void flushFypTelemetryQueue(db).catch((err) => {
      console.error('[FYP Telemetry] flush failed:', err);
    });
  } else if (!flushTimer && db) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushFypTelemetryQueue(db).catch((err) => {
        console.error('[FYP Telemetry] flush failed:', err);
      });
    }, 1500);
    if (typeof flushTimer.unref === 'function') flushTimer.unref();
  }
  return accepted.length;
}

const VALID_EVENT_TYPES = new Set([
  'impression',
  'dwell',
  'skip',
  'video_progress',
  'video_complete',
  'video_replay',
  'profile_visit',
  'expand',
  'share',
]);

export async function flushFypTelemetryQueue(db) {
  let processed = 0;
  try {
    if (!db || pendingTelemetryQueue.length === 0) return { processed: 0 };
    const batch = pendingTelemetryQueue.splice(0, 100);
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }

    // Preload post metadata in one batched query
    const uniquePostIds = [...new Set(batch.map((e) => e.postId))];
    const placeholders = uniquePostIds.map(() => '?').join(',');
    let posts;
    try {
      posts = await db.all(
        `SELECT id, author_id, content, media_url, media_items FROM posts WHERE id IN (${placeholders})`,
        ...uniquePostIds
      );
    } catch (err) {
      console.error('[FYP Telemetry] Failed to load posts:', err);
      return { processed };
    }
    const postMap = new Map(posts.map((p) => [p.id, p]));

    const touchedUsers = new Set();

    for (const ev of batch) {
      if (!VALID_EVENT_TYPES.has(ev.eventType)) continue;
      const post = postMap.get(ev.postId);
      if (!post) continue;

      const meta = inferPostContentMeta(post);
      const signal = classifyDwellSignal({
        dwellMs: ev.dwellMs,
        expectedConsumeSec: meta.expectedConsumeSec,
        isBackground: Boolean(ev.isBackground),
        eventType: ev.eventType,
        completionRatio: ev.completionRatio,
        replayed: ev.eventType === 'video_replay',
      });

      try {
        await db.run(
          `INSERT INTO post_telemetry_events (
            id, user_id, post_id, event_type, dwell_ms, video_watch_ms, video_duration_ms,
            completion_ratio, content_type, content_length, is_background, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          crypto.randomUUID(),
          ev.userId,
          ev.postId,
          ev.eventType,
          ev.dwellMs,
          ev.videoWatchMs,
          ev.videoDurationMs,
          ev.completionRatio,
          meta.contentType,
          meta.contentLength,
          ev.isBackground,
          ev.createdAt
        );
      } catch (err) {
        console.error('[FYP Telemetry] Failed to insert event:', err);
        continue;
      }

      if (signal.classification === 'background' || signal.classification === 'accidental') {
        processed += 1;
        continue;
      }

      // Update post_performance_stats
      const incImp = ev.eventType === 'impression' ? 1 : 0;
      const incMeaningful = signal.isMeaningful ? 1 : 0;
      const incSkip = signal.isSkip || ev.eventType === 'skip' ? 1 : 0;
      const incVidStart = ev.eventType === 'video_progress' && ev.videoWatchMs > 1000 ? 1 : 0;
      const incVidComplete = ev.eventType === 'video_complete' || ev.completionRatio >= 0.85 ? 1 : 0;
      const incVidReplay = ev.eventType === 'video_replay' ? 1 : 0;
      const incEng = ev.eventType === 'share' || ev.eventType === 'profile_visit' || ev.eventType === 'expand' ? 1 : 0;

      try {
        await db.run(
          `INSERT INTO post_performance_stats (
            post_id, impressions, meaningful_reads, fast_skips, total_dwell_ms,
            video_starts, video_completions, video_replays, positive_engagements,
            negative_feedbacks, quality_score, confidence, distribution_stage, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0.5, 0, 'SEED', ?)
          ON CONFLICT(post_id) DO UPDATE SET
            impressions = post_performance_stats.impressions + excluded.impressions,
            meaningful_reads = post_performance_stats.meaningful_reads + excluded.meaningful_reads,
            fast_skips = post_performance_stats.fast_skips + excluded.fast_skips,
            total_dwell_ms = post_performance_stats.total_dwell_ms + excluded.total_dwell_ms,
            video_starts = post_performance_stats.video_starts + excluded.video_starts,
            video_completions = post_performance_stats.video_completions + excluded.video_completions,
            video_replays = post_performance_stats.video_replays + excluded.video_replays,
            positive_engagements = post_performance_stats.positive_engagements + excluded.positive_engagements,
            updated_at = excluded.updated_at`,
          ev.postId,
          incImp,
          incMeaningful,
          incSkip,
          ev.dwellMs,
          incVidStart,
          incVidComplete,
          incVidReplay,
          incEng,
          ev.createdAt
        );
      } catch (err) {
        console.error('[FYP Telemetry] Failed to update post stats:', err);
        continue;
      }

      let updatedStats;
      try {
        updatedStats = await db.get('SELECT * FROM post_performance_stats WHERE post_id = ?', ev.postId);
      } catch (err) {
        console.error('[FYP Telemetry] Failed to read post stats:', err);
        continue;
      }
      if (updatedStats) {
        const dist = computeProgressiveDistribution(updatedStats);
        try {
          await db.run(
            `UPDATE post_performance_stats SET quality_score = ?, confidence = ?, distribution_stage = ? WHERE post_id = ?`,
            dist.qualityScore,
            dist.confidence,
            dist.distributionStage,
            ev.postId
          );
        } catch (err) {
          console.error('[FYP Telemetry] Failed to update post distribution:', err);
          continue;
        }
      }

      // Update user_interest_profiles (creator + topics + format)
      if (signal.affinityDelta !== 0) {
        const topics = extractTopicsFromPost(post);
        const posDelta = signal.affinityDelta > 0 ? signal.affinityDelta : 0;
        const negDelta = signal.affinityDelta < 0 ? Math.abs(signal.affinityDelta) : 0;
        const entities = [
          { type: 'creator', key: post.author_id },
          { type: 'format', key: meta.contentType },
          ...topics.map((t) => ({ type: 'topic', key: t })),
        ];

        const clampExpr = buildAffinityClamp(
          db,
          'user_interest_profiles.affinity_score * 0.96 + excluded.affinity_score'
        );
        for (const ent of entities) {
          try {
            await db.run(
              `INSERT INTO user_interest_profiles (
                user_id, entity_type, entity_key, affinity_score, positive_signals, negative_signals, total_dwell_ms, impressions, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id, entity_type, entity_key) DO UPDATE SET
                affinity_score = ${clampExpr},
                positive_signals = user_interest_profiles.positive_signals + excluded.positive_signals,
                negative_signals = user_interest_profiles.negative_signals + excluded.negative_signals,
                total_dwell_ms = user_interest_profiles.total_dwell_ms + excluded.total_dwell_ms,
                impressions = user_interest_profiles.impressions + excluded.impressions,
                updated_at = excluded.updated_at`,
              ev.userId,
              ent.type,
              ent.key,
              signal.affinityDelta,
              posDelta,
              negDelta,
              ev.dwellMs,
              incImp,
              ev.createdAt
            );
          } catch (err) {
            console.error('[FYP Telemetry] Failed to update affinity:', err);
          }
        }
        touchedUsers.add(ev.userId);
      }

      processed += 1;
    }

    for (const uid of touchedUsers) {
      cacheService.delPrefix(`fyp:${uid}:`);
    }
    return { processed };
  } catch (err) {
    console.error('[FYP Telemetry] Unexpected flush failure:', err);
    return { processed };
  }
}

export async function applyPositiveEngagementSignal(db, userId, postId, weight = 1.5) {
  if (!db || !userId || !postId) return;
  const now = new Date().toISOString();
  const post = await db.get('SELECT id, author_id, content, media_url, media_items FROM posts WHERE id = ?', postId);
  if (!post) return;

  await db.run(
    `INSERT INTO post_performance_stats (
      post_id, impressions, meaningful_reads, fast_skips, total_dwell_ms,
      video_starts, video_completions, video_replays, positive_engagements,
      negative_feedbacks, quality_score, confidence, distribution_stage, updated_at
    ) VALUES (?, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0.6, 0.1, 'SEED', ?)
    ON CONFLICT(post_id) DO UPDATE SET
      positive_engagements = post_performance_stats.positive_engagements + 1,
      updated_at = excluded.updated_at`,
    postId,
    now
  );

  const stats = await db.get('SELECT * FROM post_performance_stats WHERE post_id = ?', postId);
  if (stats) {
    const dist = computeProgressiveDistribution(stats);
    await db.run(
      'UPDATE post_performance_stats SET quality_score = ?, confidence = ?, distribution_stage = ? WHERE post_id = ?',
      dist.qualityScore,
      dist.confidence,
      dist.distributionStage,
      postId
    );
  }

  const meta = inferPostContentMeta(post);
  const topics = extractTopicsFromPost(post);
  const entities = [
    { type: 'creator', key: post.author_id },
    { type: 'format', key: meta.contentType },
    ...topics.map((t) => ({ type: 'topic', key: t })),
  ];
  const posClamp = buildAffinityClamp(db, 'user_interest_profiles.affinity_score + ?');
  for (const ent of entities) {
    await db.run(
      `INSERT INTO user_interest_profiles (
        user_id, entity_type, entity_key, affinity_score, positive_signals, negative_signals, total_dwell_ms, impressions, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?)
      ON CONFLICT(user_id, entity_type, entity_key) DO UPDATE SET
        affinity_score = ${posClamp},
        positive_signals = user_interest_profiles.positive_signals + ?,
        updated_at = excluded.updated_at`,
      userId,
      ent.type,
      ent.key,
      weight,
      weight,
      now,
      weight,
      weight
    );
  }
  cacheService.delPrefix(`fyp:${userId}:`);
}

export async function recordUserFeedFeedback(db, userId, { postId, feedbackType }) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO user_feed_feedback (user_id, post_id, feedback_type, created_at)
     VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    userId,
    postId,
    feedbackType,
    now
  );

  const post = await db.get('SELECT id, author_id, content, media_url, media_items FROM posts WHERE id = ?', postId);
  if (post) {
    const isPositive = feedbackType === 'more_like_this';
    const delta = isPositive ? 2.5 : feedbackType === 'less_like_this' ? -2.0 : -3.0;
    const topics = extractTopicsFromPost(post);
    const entities = [{ type: 'creator', key: post.author_id }, ...topics.map((t) => ({ type: 'topic', key: t }))];
    const fbClamp = buildAffinityClamp(db, 'user_interest_profiles.affinity_score + ?');
    for (const ent of entities) {
      await db.run(
        `INSERT INTO user_interest_profiles (
          user_id, entity_type, entity_key, affinity_score, positive_signals, negative_signals, total_dwell_ms, impressions, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
        ON CONFLICT(user_id, entity_type, entity_key) DO UPDATE SET
          affinity_score = ${fbClamp},
          positive_signals = user_interest_profiles.positive_signals + ?,
          negative_signals = user_interest_profiles.negative_signals + ?,
          updated_at = excluded.updated_at`,
        userId,
        ent.type,
        ent.key,
        delta,
        isPositive ? 2.5 : 0,
        isPositive ? 0 : Math.abs(delta),
        now,
        delta,
        isPositive ? 2.5 : 0,
        isPositive ? 0 : Math.abs(delta)
      );
    }

    if (!isPositive) {
      await db.run(
        `INSERT INTO post_performance_stats (
          post_id, impressions, meaningful_reads, fast_skips, total_dwell_ms,
          video_starts, video_completions, video_replays, positive_engagements,
          negative_feedbacks, quality_score, confidence, distribution_stage, updated_at
        ) VALUES (?, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0.4, 0.1, 'SEED', ?)
        ON CONFLICT(post_id) DO UPDATE SET
          negative_feedbacks = post_performance_stats.negative_feedbacks + 1,
          updated_at = excluded.updated_at`,
        postId,
        now
      );
      const stats = await db.get('SELECT * FROM post_performance_stats WHERE post_id = ?', postId);
      if (stats) {
        const dist = computeProgressiveDistribution(stats);
        await db.run(
          'UPDATE post_performance_stats SET quality_score = ?, confidence = ?, distribution_stage = ? WHERE post_id = ?',
          dist.qualityScore,
          dist.confidence,
          dist.distributionStage,
          postId
        );
      }
    }
  }
  cacheService.delPrefix(`fyp:${userId}:`);
  return { recorded: true, postId, feedbackType };
}
