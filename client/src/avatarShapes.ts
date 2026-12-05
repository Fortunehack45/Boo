/**
 * Global avatar-shape registry.
 *
 * Organization accounts use a rounded-square profile photo everywhere in Boo
 * (feed, reels, comments, search, messages, drawer…). Rather than threading an
 * `isOrg` prop through every component, every API response is scanned once and
 * org avatars are registered here; <Avatar /> looks its image up on render.
 */
export type AvatarShape = 'circle' | 'square';

const registry = new Map<string, AvatarShape>();

const isRealImage = (v: unknown): v is string =>
  typeof v === 'string' && (v.startsWith('http://') || v.startsWith('https://') || v.startsWith('data:image/'));

export function getRegisteredAvatarShape(avatarUrl?: string): AvatarShape | undefined {
  return avatarUrl ? registry.get(avatarUrl) : undefined;
}

export function registerAvatarShape(avatarUrl: unknown, shape: AvatarShape) {
  if (isRealImage(avatarUrl)) registry.set(avatarUrl, shape);
}

export function scanForOrgAvatars(node: unknown, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 7) return;
  if (Array.isArray(node)) {
    for (const item of node) scanForOrgAvatars(item, depth + 1);
    return;
  }
  const o = node as Record<string, unknown>;
  const isOrg = Boolean(o.org_verified) || Boolean(o.is_organization);
  if (isOrg && o.avatar_url) {
    registerAvatarShape(o.avatar_url, o.avatar_shape === 'circle' ? 'circle' : 'square');
  }
  if (o.author_org_verified && o.author_avatar) registerAvatarShape(o.author_avatar, 'square');
  if (o.author_org_verified && o.author_avatar_url) registerAvatarShape(o.author_avatar_url, 'square');
  if (o.actor_org_verified && o.actor_avatar) registerAvatarShape(o.actor_avatar, 'square');
  if (o.peer_org_verified && o.peer_avatar) registerAvatarShape(o.peer_avatar, 'square');
  for (const key in o) {
    const v = o[key];
    if (v && typeof v === 'object') scanForOrgAvatars(v, depth + 1);
  }
}
