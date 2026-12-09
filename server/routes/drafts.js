import { generateId } from '../utils/crypto.js';
import { maybeRunScheduledSweep, publishDraftRow } from '../services/scheduledPosts.js';

const VALID_REPEAT_RULES = new Set(['once', 'hourly', 'daily', 'weekly', 'monthly', 'yearly']);

function formatDraft(row) {
  let threadItems = [];
  let mediaItems = [];
  let poll = null;
  try {
    threadItems = JSON.parse(row.thread_items_json || '[]');
  } catch {
    threadItems = [];
  }
  try {
    mediaItems = JSON.parse(row.media_items_json || '[]');
  } catch {
    mediaItems = [];
  }
  try {
    poll = row.poll_json ? JSON.parse(row.poll_json) : null;
  } catch {
    poll = null;
  }
  let collabUserIds = [];
  try {
    collabUserIds = JSON.parse(row.collab_user_ids_json || '[]');
  } catch {
    collabUserIds = [];
  }
  return {
    id: row.id,
    user_id: row.user_id,
    status: row.status,
    content: row.content || '',
    thread_items: Array.isArray(threadItems) ? threadItems : [],
    media_items: Array.isArray(mediaItems) ? mediaItems : [],
    media_layout: row.media_layout || 'grid',
    poll,
    location_tag: row.location_tag || '',
    subscribers_only: Boolean(row.subscribers_only),
    community_id: row.community_id || null,
    reply_to_post_id: row.reply_to_post_id || null,
    reply_to_username: row.reply_to_username || null,
    quoted_post_id: row.quoted_post_id || null,
    collab_user_ids: Array.isArray(collabUserIds) ? collabUserIds : [],
    scheduled_for: row.scheduled_for || null,
    repeat_rule: VALID_REPEAT_RULES.has(String(row.repeat_rule || 'once').toLowerCase())
      ? String(row.repeat_rule || 'once').toLowerCase()
      : 'once',
    published_post_id: row.published_post_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function syncDraftCollabInvites(db, draftId, author, collabIds, contentPreview, now) {
  if (!Array.isArray(collabIds) || collabIds.length === 0) return;
  const existing = await db.all('SELECT collaborator_id FROM collab_invites WHERE draft_id = ?', draftId);
  const existingSet = new Set(existing.map((e) => e.collaborator_id));
  const snippetText = String(contentPreview || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  for (const cid of collabIds) {
    if (existingSet.has(cid)) continue;
    await db.run(
      `INSERT INTO collab_invites (id, draft_id, author_id, collaborator_id, status, created_at)
       VALUES (?, ?, ?, ?, 'PENDING', ?)`,
      generateId(),
      draftId,
      author.id,
      cid,
      now
    );
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, title, body, target_id, is_read, created_at)
       VALUES (?, ?, ?, 'COLLAB', ?, ?, ?, 0, ?)`,
      generateId(),
      cid,
      author.id,
      'Collaboration Invite',
      `${author.display_alias} (@${author.username}) invited you to collaborate on a scheduled post${snippetText ? `: "${snippetText}"` : '.'}`,
      draftId,
      now
    );
  }
}

export function registerDraftsRoutes(app, db, requireAuth) {
  // List user's saved drafts and scheduled posts
  app.get('/api/drafts', requireAuth, async (req, res) => {
    try {
      maybeRunScheduledSweep(db);
      const rows = await db.all(
        `SELECT * FROM post_drafts WHERE user_id = ? AND status IN ('DRAFT', 'SCHEDULED', 'PAUSED', 'PENDING_COLLAB') ORDER BY updated_at DESC`,
        req.user.id
      );
      const saved = rows.filter((r) => r.status === 'DRAFT').map(formatDraft);
      const scheduled = rows
        .filter((r) => r.status === 'SCHEDULED' || r.status === 'PAUSED')
        .sort((a, b) => String(a.scheduled_for || '').localeCompare(String(b.scheduled_for || '')))
        .map(formatDraft);
      const pendingCollab = rows.filter((r) => r.status === 'PENDING_COLLAB').map(formatDraft);
      res.json({ saved, scheduled, pendingCollab, total: saved.length + scheduled.length });
    } catch (err) {
      console.error('[Drafts GET Error]', err?.message || err);
      res.status(500).json({ error: 'Could not load drafts.' });
    }
  });

  // Create or update a draft or scheduled post
  app.post('/api/drafts', requireAuth, async (req, res) => {
    try {
      const {
        id,
        status = 'DRAFT',
        content = '',
        threadItems = [],
        mediaItems = [],
        mediaLayout = 'grid',
        poll = null,
        locationTag = '',
        subscribersOnly = false,
        communityId = null,
        replyToPostId = null,
        replyToUsername = null,
        quotedPostId = null,
        collabUserIds = [],
        scheduledFor = null,
        repeatRule = 'once',
      } = req.body || {};

      const cleanContent = String(content || '').slice(0, 1000);
      const cleanThread = Array.isArray(threadItems) ? threadItems.slice(0, 15) : [];
      const cleanMedia = Array.isArray(mediaItems) ? mediaItems.slice(0, 4) : [];

      const rawCollabIds = Array.isArray(collabUserIds)
        ? [...new Set(collabUserIds.map((x) => String(x || '').trim()).filter((x) => x && x !== req.user.id))]
        : [];
      if (rawCollabIds.length > 5) {
        return res.status(400).json({ error: 'You can invite up to 5 collaborators (6 people total including you).' });
      }
      const validCollabIds = [];
      for (const cid of rawCollabIds) {
        const u = await db.get('SELECT id FROM users WHERE id = ?', cid);
        if (!u) return res.status(404).json({ error: 'One or more invited collaborators were not found.' });
        validCollabIds.push(u.id);
      }

      if (!cleanContent.trim() && cleanMedia.length === 0 && cleanThread.length === 0 && !poll) {
        return res.status(400).json({ error: 'Write something or attach media before saving.' });
      }

      const normalizedStatus = status === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT';
      const normalizedRepeat = VALID_REPEAT_RULES.has(String(repeatRule || 'once').toLowerCase())
        ? String(repeatRule || 'once').toLowerCase()
        : 'once';
      let normalizedSchedule = null;

      if (normalizedStatus === 'SCHEDULED') {
        if (!scheduledFor) {
          return res.status(400).json({ error: 'Pick a date and time to schedule this post.' });
        }
        const dt = new Date(scheduledFor);
        if (Number.isNaN(dt.getTime())) {
          return res.status(400).json({ error: 'Invalid schedule date/time.' });
        }
        if (dt.getTime() < Date.now() + 30_000) {
          return res.status(400).json({ error: 'Schedule time must be at least 1 minute in the future.' });
        }
        normalizedSchedule = dt.toISOString();
      }

      const now = new Date().toISOString();

      if (id) {
        const existing = await db.get(
          `SELECT id FROM post_drafts WHERE id = ? AND user_id = ?`,
          id,
          req.user.id
        );
        if (existing) {
          await db.run(
            `UPDATE post_drafts
             SET status = ?, content = ?, thread_items_json = ?, media_items_json = ?,
                 media_layout = ?, poll_json = ?, location_tag = ?, subscribers_only = ?,
                 community_id = ?, reply_to_post_id = ?, reply_to_username = ?,
                 quoted_post_id = ?, collab_user_ids_json = ?, collab_hold_notified = 0,
                 scheduled_for = ?, repeat_rule = ?,
                 reminder_5m_sent = 0, reminder_upcoming_sent = 0, updated_at = ?
             WHERE id = ? AND user_id = ?`,
            normalizedStatus,
            cleanContent,
            JSON.stringify(cleanThread),
            JSON.stringify(cleanMedia),
            String(mediaLayout || 'grid'),
            poll ? JSON.stringify(poll) : null,
            String(locationTag || ''),
            subscribersOnly ? 1 : 0,
            communityId || null,
            replyToPostId || null,
            replyToUsername || null,
            quotedPostId || null,
            JSON.stringify(validCollabIds),
            normalizedSchedule,
            normalizedRepeat,
            now,
            id,
            req.user.id
          );
          if (normalizedStatus === 'SCHEDULED' && validCollabIds.length > 0) {
            await syncDraftCollabInvites(db, id, req.user, validCollabIds, cleanContent, now);
          }
          const updated = await db.get(`SELECT * FROM post_drafts WHERE id = ?`, id);
          return res.json({ draft: formatDraft(updated) });
        }
      }

      const newId = generateId();
      await db.run(
        `INSERT INTO post_drafts (
          id, user_id, status, content, thread_items_json, media_items_json,
          media_layout, poll_json, location_tag, subscribers_only, community_id,
          reply_to_post_id, reply_to_username, quoted_post_id, collab_user_ids_json, collab_hold_notified,
          scheduled_for, repeat_rule, reminder_5m_sent, reminder_upcoming_sent, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, 0, ?, ?)`,
        newId,
        req.user.id,
        normalizedStatus,
        cleanContent,
        JSON.stringify(cleanThread),
        JSON.stringify(cleanMedia),
        String(mediaLayout || 'grid'),
        poll ? JSON.stringify(poll) : null,
        String(locationTag || ''),
        subscribersOnly ? 1 : 0,
        communityId || null,
        replyToPostId || null,
        replyToUsername || null,
        quotedPostId || null,
        JSON.stringify(validCollabIds),
        normalizedSchedule,
        normalizedRepeat,
        now,
        now
      );
      if (normalizedStatus === 'SCHEDULED' && validCollabIds.length > 0) {
        await syncDraftCollabInvites(db, newId, req.user, validCollabIds, cleanContent, now);
      }

      const created = await db.get(`SELECT * FROM post_drafts WHERE id = ?`, newId);
      res.status(201).json({ draft: formatDraft(created) });
    } catch (err) {
      console.error('[Drafts POST Error]', err?.message || err);
      res.status(500).json({ error: 'Could not save draft.' });
    }
  });

  // Delete a single draft or scheduled post
  app.delete('/api/drafts/:id', requireAuth, async (req, res) => {
    try {
      await db.run(
        `DELETE FROM post_drafts WHERE id = ? AND user_id = ?`,
        req.params.id,
        req.user.id
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Could not delete draft.' });
    }
  });

  // Bulk delete selected drafts (Edit mode)
  app.post('/api/drafts/bulk-delete', requireAuth, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string') : [];
      if (ids.length === 0) return res.json({ deleted: 0 });
      const placeholders = ids.map(() => '?').join(', ');
      await db.run(
        `DELETE FROM post_drafts WHERE user_id = ? AND id IN (${placeholders})`,
        req.user.id,
        ...ids
      );
      res.json({ deleted: ids.length });
    } catch {
      res.status(500).json({ error: 'Could not delete selected drafts.' });
    }
  });

  // Publish a draft or scheduled post immediately
  app.post('/api/drafts/:id/publish-now', requireAuth, async (req, res) => {
    try {
      const row = await db.get(
        `SELECT * FROM post_drafts WHERE id = ? AND user_id = ? AND status IN ('DRAFT', 'SCHEDULED')`,
        req.params.id,
        req.user.id
      );
      if (!row) return res.status(404).json({ error: 'Draft not found.' });
      const postId = await publishDraftRow(db, row);
      res.json({ ok: true, postId });
    } catch (err) {
      console.error('[Drafts PublishNow Error]', err?.message || err);
      res.status(500).json({ error: 'Could not publish draft.' });
    }
  });

  // Pause a scheduled post
  app.post('/api/drafts/:id/pause', requireAuth, async (req, res) => {
    try {
      const row = await db.get(
        `SELECT * FROM post_drafts WHERE id = ? AND user_id = ? AND status = 'SCHEDULED'`,
        req.params.id,
        req.user.id
      );
      if (!row) return res.status(404).json({ error: 'Scheduled post not found.' });
      const now = new Date().toISOString();
      await db.run(
        `UPDATE post_drafts SET status = 'PAUSED', updated_at = ? WHERE id = ? AND user_id = ?`,
        now,
        row.id,
        req.user.id
      );
      const updated = await db.get(`SELECT * FROM post_drafts WHERE id = ?`, row.id);
      res.json({ draft: formatDraft(updated) });
    } catch {
      res.status(500).json({ error: 'Could not pause scheduled post.' });
    }
  });

  // Resume a paused scheduled post
  app.post('/api/drafts/:id/resume', requireAuth, async (req, res) => {
    try {
      const row = await db.get(
        `SELECT * FROM post_drafts WHERE id = ? AND user_id = ? AND status = 'PAUSED'`,
        req.params.id,
        req.user.id
      );
      if (!row) return res.status(404).json({ error: 'Paused post not found.' });
      let nextTime = row.scheduled_for ? new Date(row.scheduled_for) : null;
      if (!nextTime || Number.isNaN(nextTime.getTime()) || nextTime.getTime() < Date.now() + 30_000) {
        // Default to 15 minutes from now if original slot already passed
        nextTime = new Date(Date.now() + 15 * 60_000);
      }
      const now = new Date().toISOString();
      await db.run(
        `UPDATE post_drafts
         SET status = 'SCHEDULED', scheduled_for = ?, reminder_upcoming_sent = 0, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        nextTime.toISOString(),
        now,
        row.id,
        req.user.id
      );
      const updated = await db.get(`SELECT * FROM post_drafts WHERE id = ?`, row.id);
      res.json({ draft: formatDraft(updated) });
    } catch {
      res.status(500).json({ error: 'Could not resume scheduled post.' });
    }
  });

  // Stop scheduling (converts back to a normal Saved draft without deleting content)
  app.post('/api/drafts/:id/stop', requireAuth, async (req, res) => {
    try {
      const row = await db.get(
        `SELECT * FROM post_drafts WHERE id = ? AND user_id = ? AND status IN ('SCHEDULED', 'PAUSED')`,
        req.params.id,
        req.user.id
      );
      if (!row) return res.status(404).json({ error: 'Scheduled post not found.' });
      const now = new Date().toISOString();
      await db.run(
        `UPDATE post_drafts
         SET status = 'DRAFT', scheduled_for = NULL, repeat_rule = 'once',
             reminder_5m_sent = 0, reminder_upcoming_sent = 0, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        now,
        row.id,
        req.user.id
      );
      const updated = await db.get(`SELECT * FROM post_drafts WHERE id = ?`, row.id);
      res.json({ draft: formatDraft(updated) });
    } catch {
      res.status(500).json({ error: 'Could not stop scheduled post.' });
    }
  });

  // Lightweight endpoint the client polls to check due posts & reminders (works on Vercel serverless too)
  app.post('/api/drafts/sweep', requireAuth, async (_req, res) => {
    maybeRunScheduledSweep(db);
    res.json({ ok: true });
  });
}
