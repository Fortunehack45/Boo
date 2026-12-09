import { generateId } from '../utils/crypto.js';
import { processAiMentions } from './aiAgentService.js';

let lastSweepAt = 0;
let sweepInFlight = null;

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function snippet(text, max = 72) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Your media post';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Publishes a single post_drafts row as a real post (plus chained thread items & poll if present).
 */
export async function publishDraftRow(db, draft) {
  const now = new Date().toISOString();
  const postId = generateId();
  const mediaItems = safeJsonParse(draft.media_items_json, []);

  if (draft.reply_to_post_id) {
    const targetPost = await db.get('SELECT id, author_id FROM posts WHERE id = ?', draft.reply_to_post_id);
    if (!targetPost) {
      await db.run(
        `UPDATE post_drafts SET status = 'FAILED', updated_at = ? WHERE id = ?`,
        now,
        draft.id
      );
      return null;
    }

    const cleanMedia = Array.isArray(mediaItems)
      ? mediaItems
          .filter((m) => m && m.url)
          .slice(0, 4)
          .map((m) => ({ type: m.type === 'video' ? 'video' : 'image', url: String(m.url) }))
      : [];
    const cleanContent = String(draft.content || '').trim();
    const pollData = safeJsonParse(draft.poll_json, null);
    let cleanPollOptions = null;
    if (pollData && Array.isArray(pollData.options)) {
      const opts = pollData.options
        .map((o, idx) => {
          const label = typeof o === 'string' ? o.trim() : String(o?.label || '').trim();
          const img = typeof o === 'object' && o?.imageUrl ? String(o.imageUrl).trim() : '';
          return label
            ? { id: `opt_${idx + 1}`, label, ...(img ? { image_url: img } : {}) }
            : null;
        })
        .filter(Boolean)
        .slice(0, 4);
      if (opts.length >= 2) cleanPollOptions = opts;
    }

    await db.run(
      `INSERT INTO post_comments (id, post_id, parent_comment_id, author_id, content, media_items, views_count, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, 1, ?)`,
      postId,
      targetPost.id,
      draft.user_id,
      cleanContent,
      JSON.stringify(cleanMedia),
      now
    );

    if (cleanPollOptions) {
      const durationHours = Math.min(168, Math.max(1, Number(pollData?.durationHours || 24)));
      const endsAt = new Date(Date.now() + durationHours * 3600 * 1000).toISOString();
      await db.run(
        'INSERT INTO comment_polls (comment_id, options_json, ends_at, created_at) VALUES (?, ?, ?, ?)',
        postId,
        JSON.stringify(cleanPollOptions),
        endsAt,
        now
      );
    }

    if (targetPost.author_id && targetPost.author_id !== draft.user_id) {
      const actor = await db.get('SELECT display_alias, username FROM users WHERE id = ?', draft.user_id);
      const previewText = cleanContent ? cleanContent.slice(0, 70) : cleanPollOptions ? '[Poll]' : '[Media]';
      await db.run(
        `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
         VALUES (?, ?, ?, 'REPLY', 'New Reply', ?, ?, 0, ?)`,
        generateId(),
        targetPost.author_id,
        draft.user_id,
        `${actor?.display_alias || 'Someone'} (@${actor?.username || 'user'}) replied: ${previewText}`,
        targetPost.id,
        now
      );
    }

    const repeatRule = String(draft.repeat_rule || 'once').toLowerCase();
    const nextRunIso =
      repeatRule !== 'once' && draft.scheduled_for
        ? computeNextOccurrence(draft.scheduled_for, repeatRule)
        : null;

    if (nextRunIso) {
      await db.run(
        `UPDATE post_drafts
         SET status = 'SCHEDULED', scheduled_for = ?, published_post_id = ?, reminder_upcoming_sent = 0, updated_at = ?
         WHERE id = ?`,
        nextRunIso,
        targetPost.id,
        now,
        draft.id
      );
    } else {
      await db.run(
        `UPDATE post_drafts SET status = 'PUBLISHED', published_post_id = ?, updated_at = ? WHERE id = ?`,
        targetPost.id,
        now,
        draft.id
      );
    }

    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, ?, 'REPLY', ?, ?, ?, 0, ?)`,
      generateId(),
      draft.user_id,
      draft.user_id,
      repeatRule !== 'once' ? 'Recurring reply is now live' : 'Scheduled reply is now live',
      `Published reply: "${snippet(draft.content || (cleanPollOptions ? '[Poll]' : '[Media]'))}"`,
      targetPost.id,
      now
    );

    return postId;
  }
  const primaryMediaUrl =
    Array.isArray(mediaItems) && mediaItems.length > 0 && mediaItems[0]?.url
      ? String(mediaItems[0].url)
      : '';

  const collabIdsRaw = safeJsonParse(draft.collab_user_ids_json, []);
  const collabIds = Array.isArray(collabIdsRaw) ? collabIdsRaw.filter(Boolean).slice(0, 5) : [];
  const isCollab = collabIds.length > 0;

  await db.run(
    `
    INSERT INTO posts (
      id, author_id, content, media_url, media_items, media_layout, post_type,
      original_post_id, quoted_post_id, collab_user_id, collab_user_ids_json, location_tag,
      subscribers_only, community_id, views_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 1, ?)
    `,
    postId,
    draft.user_id,
    String(draft.content || ''),
    primaryMediaUrl,
    JSON.stringify(Array.isArray(mediaItems) ? mediaItems : []),
    draft.media_layout || 'grid',
    isCollab ? 'COLLAB' : 'POST',
    draft.quoted_post_id || null,
    isCollab ? collabIds[0] : null,
    JSON.stringify(collabIds),
    draft.location_tag || '',
    draft.subscribers_only ? 1 : 0,
    draft.community_id || null,
    now
  );

  // Extract hashtags from root content
  const tags = String(draft.content || '').match(/#([a-zA-Z0-9_]{2,40})/g) || [];
  for (const rawTag of new Set(tags.map((t) => t.slice(1).toLowerCase()))) {
    try {
      await db.run(
        `INSERT OR IGNORE INTO post_hashtags (post_id, tag, created_at) VALUES (?, ?, ?)`,
        postId,
        rawTag,
        now
      );
    } catch {
      // ignore if duplicate on Postgres
    }
  }

  // Publish poll if attached
  const poll = safeJsonParse(draft.poll_json, null);
  if (poll && Array.isArray(poll.options) && poll.options.length >= 2) {
    const durationHrs = Math.max(1, Math.min(168, Number(poll.durationHours) || 24));
    const expiresAt = new Date(Date.now() + durationHrs * 3600_000).toISOString();
    try {
      await db.run(
        `INSERT INTO polls (id, post_id, question, options_json, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        generateId(),
        postId,
        String(poll.question || draft.content || 'Poll').slice(0, 200),
        JSON.stringify(poll.options.slice(0, 4).map((o) => String(o).trim()).filter(Boolean)),
        expiresAt,
        now
      );
    } catch {
      // ignore poll errors so root post still succeeds
    }
  }

  // Publish chained thread items if present
  const threadItems = safeJsonParse(draft.thread_items_json, []);
  if (Array.isArray(threadItems) && threadItems.length > 0) {
    let parentCommentId = null;
    for (const item of threadItems) {
      const text = typeof item === 'string' ? item.trim() : String(item?.content || '').trim();
      const itemMedia = typeof item === 'object' && Array.isArray(item?.mediaItems) ? item.mediaItems : [];
      if (!text && itemMedia.length === 0) continue;
      const commentId = generateId();
      await db.run(
        `INSERT INTO post_comments (id, post_id, author_id, parent_comment_id, content, media_items, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        commentId,
        postId,
        draft.user_id,
        parentCommentId,
        text,
        JSON.stringify(itemMedia),
        new Date().toISOString()
      );
      parentCommentId = commentId;
    }
  }

function computeNextOccurrence(currentIso, repeatRule) {
  const base = currentIso ? new Date(currentIso) : new Date();
  if (Number.isNaN(base.getTime())) return null;
  const next = new Date(base.getTime());
  const now = Date.now();
  const step = () => {
    switch (repeatRule) {
      case 'hourly':
        next.setHours(next.getHours() + 1);
        break;
      case 'daily':
        next.setDate(next.getDate() + 1);
        break;
      case 'weekly':
        next.setDate(next.getDate() + 7);
        break;
      case 'monthly':
        next.setMonth(next.getMonth() + 1);
        break;
      case 'yearly':
        next.setFullYear(next.getFullYear() + 1);
        break;
      default:
        return false;
    }
    return true;
  };
  let guard = 0;
  while (next.getTime() <= now + 30_000 && guard < 1000) {
    if (!step()) return null;
    guard += 1;
  }
  return next.toISOString();
}

  const repeatRule = String(draft.repeat_rule || 'once').toLowerCase();
  const nextRunIso =
    repeatRule !== 'once' && draft.scheduled_for
      ? computeNextOccurrence(draft.scheduled_for, repeatRule)
      : null;

  if (nextRunIso) {
    await db.run(
      `UPDATE post_drafts
       SET status = 'SCHEDULED', scheduled_for = ?, published_post_id = ?, reminder_upcoming_sent = 0, updated_at = ?
       WHERE id = ?`,
      nextRunIso,
      postId,
      now,
      draft.id
    );
  } else {
    await db.run(
      `UPDATE post_drafts SET status = 'PUBLISHED', published_post_id = ?, updated_at = ? WHERE id = ?`,
      postId,
      now,
      draft.id
    );
  }

  // Notify user that their scheduled/collab post is now live
  await db.run(
    `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
     VALUES (?, ?, ?, 'POST', ?, ?, ?, 0, ?)`,
    generateId(),
    draft.user_id,
    draft.user_id,
    repeatRule !== 'once' ? 'Recurring post is now live' : 'Scheduled post is now live',
    `Published: "${snippet(draft.content)}"`,
    postId,
    now
  );

  // Trigger AI evaluation for @mentions, quoted AI posts, or AI collab participants
  db.get('SELECT id, username, display_alias, is_ai_agent, kyc_status, org_verified FROM users WHERE id = ?', draft.user_id)
    .then((authorRow) => {
      if (!authorRow) return;
      return processAiMentions(db, {
        postId,
        content: String(draft.content || ''),
        requester: authorRow,
        quotedPostId: draft.quoted_post_id || null,
      });
    })
    .catch((err) => {
      console.error('[AI Agent] Scheduled/collab trigger failed:', err?.message || err);
    });

  return postId;
}

/**
 * Runs one sweep of:
 *  1) Publishing due scheduled posts
 *  2) Sending upcoming reminders (<= 60 min before scheduled_for)
 *  3) Sending 5-minute unfinished draft reminders
 */
export async function processScheduledPostsAndReminders(db) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const summary = { published: 0, upcomingReminders: 0, draftReminders: 0 };

  // 1. Due scheduled posts
  const dueRows = await db.all(
    `SELECT * FROM post_drafts WHERE status = 'SCHEDULED' AND scheduled_for IS NOT NULL AND scheduled_for <= ? ORDER BY scheduled_for ASC LIMIT 20`,
    nowIso
  );
  for (const row of dueRows) {
    const pendingInvites = await db.all(
      `SELECT ci.status, u.username, u.display_alias
       FROM collab_invites ci
       JOIN users u ON u.id = ci.collaborator_id
       WHERE ci.draft_id = ? AND ci.status != 'ACCEPTED'`,
      row.id
    );
    if (pendingInvites.length > 0) {
      if (!row.collab_hold_notified) {
        const names = pendingInvites.map((p) => `@${p.username}`).join(', ');
        await db.run(
          `UPDATE post_drafts SET collab_hold_notified = 1, updated_at = ? WHERE id = ?`,
          nowIso,
          row.id
        );
        await db.run(
          `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
           VALUES (?, ?, ?, 'COLLAB', ?, ?, ?, 0, ?)`,
          generateId(),
          row.user_id,
          row.user_id,
          'Scheduled collab post on hold',
          `Your post was not published at the scheduled time because ${names} ${pendingInvites.length === 1 ? 'has' : 'have'} not accepted your collaboration invite yet.`,
          row.id,
          nowIso
        );
      }
      continue;
    }

    // Atomic claim so concurrent sweeps never double-publish
    const claim = await db.run(
      `UPDATE post_drafts SET status = 'PUBLISHING', updated_at = ? WHERE id = ? AND status = 'SCHEDULED'`,
      nowIso,
      row.id
    );
    if (!claim || claim.changes === 0) continue;
    try {
      await publishDraftRow(db, row);
      summary.published += 1;
    } catch (err) {
      console.error('[ScheduledPosts] Publish failed for', row.id, err?.message || err);
      await db.run(
        `UPDATE post_drafts SET status = 'FAILED', updated_at = ? WHERE id = ?`,
        new Date().toISOString(),
        row.id
      );
    }
  }

  // 2. Upcoming scheduled post reminders (within 60 minutes)
  const oneHourAheadIso = new Date(nowMs + 60 * 60_000).toISOString();
  const upcomingRows = await db.all(
    `SELECT * FROM post_drafts
     WHERE status = 'SCHEDULED'
       AND reminder_upcoming_sent = 0
       AND scheduled_for IS NOT NULL
       AND scheduled_for > ?
       AND scheduled_for <= ?
     LIMIT 25`,
    nowIso,
    oneHourAheadIso
  );
  for (const row of upcomingRows) {
    const claim = await db.run(
      `UPDATE post_drafts SET reminder_upcoming_sent = 1 WHERE id = ? AND reminder_upcoming_sent = 0`,
      row.id
    );
    if (!claim || claim.changes === 0) continue;
    const diffMin = Math.max(1, Math.round((new Date(row.scheduled_for).getTime() - nowMs) / 60_000));
    const timeLabel =
      diffMin <= 2
        ? 'in a moment'
        : diffMin < 60
          ? `in ${diffMin} min`
          : 'in about 1 hour';
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, ?, 'SCHEDULED_POST_UPCOMING', ?, ?, ?, 0, ?)`,
      generateId(),
      row.user_id,
      row.user_id,
      `Scheduled post goes live ${timeLabel}`,
      `"${snippet(row.content)}"`,
      row.id,
      nowIso
    );
    summary.upcomingReminders += 1;
  }

  // 3. 5-minute unfinished draft reminders
  const fiveMinAgoIso = new Date(nowMs - 5 * 60_000).toISOString();
  const staleDrafts = await db.all(
    `SELECT * FROM post_drafts
     WHERE status = 'DRAFT'
       AND reminder_5m_sent = 0
       AND updated_at <= ?
     LIMIT 25`,
    fiveMinAgoIso
  );
  for (const row of staleDrafts) {
    const claim = await db.run(
      `UPDATE post_drafts SET reminder_5m_sent = 1 WHERE id = ? AND reminder_5m_sent = 0`,
      row.id
    );
    if (!claim || claim.changes === 0) continue;
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, ?, 'DRAFT_REMINDER', ?, ?, ?, 0, ?)`,
      generateId(),
      row.user_id,
      row.user_id,
      'Finish your draft post',
      `You left a draft unfinished: "${snippet(row.content)}" — tap to complete it.`,
      row.id,
      nowIso
    );
    summary.draftReminders += 1;
  }

  return summary;
}

/**
 * Throttled sweep for request hooks (so Vercel serverless also publishes & reminds reliably).
 */
export function maybeRunScheduledSweep(db) {
  const now = Date.now();
  if (now - lastSweepAt < 15_000) return;
  if (sweepInFlight) return;
  lastSweepAt = now;
  sweepInFlight = processScheduledPostsAndReminders(db)
    .catch((err) => {
      console.error('[ScheduledPosts Sweep Error]', err?.message || err);
    })
    .finally(() => {
      sweepInFlight = null;
    });
}
