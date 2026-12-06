import { generateId } from '../utils/crypto.js';

export async function loadMessageReactionsMap(db, messageType, messageIds, currentUserId) {
  const result = new Map();
  if (!Array.isArray(messageIds) || messageIds.length === 0) return result;

  const placeholders = messageIds.map(() => '?').join(',');
  const rows = await db
    .all(
      `SELECT message_id, user_id, emoji, created_at
       FROM message_reactions
       WHERE message_type = ? AND message_id IN (${placeholders})
       ORDER BY created_at ASC`,
      messageType,
      ...messageIds
    )
    .catch(() => []);

  const grouped = new Map();
  for (const r of rows) {
    let byEmoji = grouped.get(r.message_id);
    if (!byEmoji) {
      byEmoji = new Map();
      grouped.set(r.message_id, byEmoji);
    }
    let entry = byEmoji.get(r.emoji);
    if (!entry) {
      entry = { emoji: r.emoji, count: 0, reacted_by_me: false };
      byEmoji.set(r.emoji, entry);
    }
    entry.count += 1;
    if (currentUserId && r.user_id === currentUserId) {
      entry.reacted_by_me = true;
    }
  }

  for (const [msgId, byEmoji] of grouped.entries()) {
    const arr = Array.from(byEmoji.values()).sort((a, b) => b.count - a.count);
    result.set(msgId, arr);
  }
  return result;
}

export async function toggleMessageReaction(db, { messageType, messageId, userId, emoji }) {
  const cleanEmoji = String(emoji || '').trim();
  if (!cleanEmoji || cleanEmoji.length > 48) {
    throw Object.assign(new Error('Invalid reaction emoji.'), { status: 400 });
  }

  const existing = await db.get(
    'SELECT id FROM message_reactions WHERE message_type = ? AND message_id = ? AND user_id = ? AND emoji = ?',
    messageType,
    messageId,
    userId,
    cleanEmoji
  );

  let reacted = false;
  if (existing) {
    await db.run('DELETE FROM message_reactions WHERE id = ?', existing.id);
    reacted = false;
  } else {
    await db.run(
      'DELETE FROM message_reactions WHERE message_type = ? AND message_id = ? AND user_id = ?',
      messageType,
      messageId,
      userId
    );
    await db.run(
      'INSERT INTO message_reactions (id, message_type, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      generateId(),
      messageType,
      messageId,
      userId,
      cleanEmoji,
      new Date().toISOString()
    );
    reacted = true;
  }

  const map = await loadMessageReactionsMap(db, messageType, [messageId], userId);
  return {
    reacted,
    reactions: map.get(messageId) || [],
  };
}
