const TYPING_TTL_MS = 4500;

const dmTypingMap = new Map();
const groupTypingMap = new Map();

function dmKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function setDmTyping(userId, peerId, isTyping) {
  const key = dmKey(userId, peerId);
  if (!isTyping) {
    const entry = dmTypingMap.get(key);
    if (entry) {
      entry.delete(userId);
      if (entry.size === 0) dmTypingMap.delete(key);
    }
    return;
  }
  let entry = dmTypingMap.get(key);
  if (!entry) {
    entry = new Map();
    dmTypingMap.set(key, entry);
  }
  entry.set(userId, Date.now() + TYPING_TTL_MS);
}

export function isPeerDmTyping(userId, peerId) {
  const key = dmKey(userId, peerId);
  const entry = dmTypingMap.get(key);
  if (!entry) return false;
  const expiresAt = entry.get(peerId);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    entry.delete(peerId);
    if (entry.size === 0) dmTypingMap.delete(key);
    return false;
  }
  return true;
}

export function setGroupTyping(groupId, userId, displayAlias, avatarUrl, avatarShape, isTyping) {
  if (!isTyping) {
    const entry = groupTypingMap.get(groupId);
    if (entry) {
      entry.delete(userId);
      if (entry.size === 0) groupTypingMap.delete(groupId);
    }
    return;
  }
  let entry = groupTypingMap.get(groupId);
  if (!entry) {
    entry = new Map();
    groupTypingMap.set(groupId, entry);
  }
  entry.set(userId, {
    user_id: userId,
    display_alias: displayAlias,
    avatar_url: avatarUrl || '',
    avatar_shape: avatarShape || 'auto',
    expiresAt: Date.now() + TYPING_TTL_MS,
  });
}

export function getGroupTypingUsers(groupId, excludeUserId) {
  const entry = groupTypingMap.get(groupId);
  if (!entry) return [];
  const now = Date.now();
  const active = [];
  for (const [uid, info] of entry.entries()) {
    if (now > info.expiresAt) {
      entry.delete(uid);
      continue;
    }
    if (uid !== excludeUserId) {
      active.push({
        user_id: info.user_id,
        display_alias: info.display_alias,
        avatar_url: info.avatar_url || '',
        avatar_shape: info.avatar_shape || 'auto',
      });
    }
  }
  if (entry.size === 0) groupTypingMap.delete(groupId);
  return active;
}
