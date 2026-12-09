import { getRegisteredAvatarShape } from '../avatarShapes';
import { AVATAR_PRESETS } from './Avatar';

export interface CollabAvatarUser {
  id: string;
  username: string;
  display_alias: string;
  avatar_url?: string;
  avatar_shape?: 'circle' | 'square';
}

function SingleMiniAvatar({
  user,
  size,
  onClick,
}: {
  user: CollabAvatarUser;
  size: number;
  onClick?: () => void;
}) {
  const shape = user.avatar_shape ?? getRegisteredAvatarShape(user.avatar_url) ?? 'circle';
  const borderRadius = shape === 'square' ? '22%' : '50%';
  const isImg =
    Boolean(user.avatar_url) &&
    (user.avatar_url!.startsWith('http://') ||
      user.avatar_url!.startsWith('https://') ||
      user.avatar_url!.startsWith('data:image/'));
  const preset = (user.avatar_url && AVATAR_PRESETS[user.avatar_url]) || AVATAR_PRESETS['preset:emerald'];
  const initials =
    String(user.display_alias || user.username || 'B')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('') || 'B';

  const handleClick = onClick
    ? (e: React.MouseEvent) => {
        e.stopPropagation();
        onClick();
      }
    : undefined;

  if (isImg) {
    return (
      <img
        src={user.avatar_url}
        alt={user.display_alias}
        loading="lazy"
        decoding="async"
        onClick={handleClick}
        style={{
          width: size,
          height: size,
          borderRadius,
          objectFit: 'cover',
          display: 'block',
          cursor: onClick ? 'pointer' : 'default',
        }}
      />
    );
  }

  return (
    <div
      onClick={handleClick}
      aria-label={user.display_alias}
      style={{
        width: size,
        height: size,
        borderRadius,
        background: preset.bg,
        color: preset.fg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 800,
        fontSize: Math.max(9, Math.round(size * 0.38)),
        letterSpacing: '-0.02em',
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      {initials}
    </div>
  );
}

/**
 * Overlapping Instagram-style collab avatar stack.
 * Supports 2–6 participants and preserves each user's circle/square avatar shape.
 */
export function CollabAvatarStack({
  participants,
  size = 40,
  onOpenProfile,
}: {
  participants: CollabAvatarUser[];
  size?: number;
  onOpenProfile?: (usernameOrId: string) => void;
}) {
  if (!participants || participants.length === 0) return null;
  if (participants.length === 1) {
    const p = participants[0];
    return (
      <SingleMiniAvatar
        user={p}
        size={size}
        onClick={onOpenProfile ? () => onOpenProfile(p.username || p.id) : undefined}
      />
    );
  }

  const front = participants[0];
  const back = participants[1];
  const extraCount = Math.max(0, participants.length - 2);
  const subSize = Math.round(size * 0.68);
  const frontShape = front.avatar_shape ?? getRegisteredAvatarShape(front.avatar_url) ?? 'circle';
  const backShape = back.avatar_shape ?? getRegisteredAvatarShape(back.avatar_url) ?? 'circle';

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        flexShrink: 0,
      }}
    >
      {/* Back avatar (top-right) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          width: subSize,
          height: subSize,
          borderRadius: backShape === 'square' ? '22%' : '50%',
          overflow: 'hidden',
          background: 'var(--bg-canvas)',
          zIndex: 1,
        }}
      >
        <SingleMiniAvatar
          user={back}
          size={subSize}
          onClick={onOpenProfile ? () => onOpenProfile(back.username || back.id) : undefined}
        />
      </div>

      {/* Front avatar (bottom-left) with crisp cutout ring matching canvas */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          width: subSize + 4,
          height: subSize + 4,
          padding: 2,
          borderRadius: frontShape === 'square' ? '24%' : '50%',
          background: 'var(--bg-canvas)',
          zIndex: 2,
          boxSizing: 'border-box',
        }}
      >
        <SingleMiniAvatar
          user={front}
          size={subSize}
          onClick={onOpenProfile ? () => onOpenProfile(front.username || front.id) : undefined}
        />
      </div>

      {extraCount > 0 && (
        <span
          style={{
            position: 'absolute',
            bottom: -2,
            right: -2,
            zIndex: 3,
            minWidth: 16,
            height: 16,
            padding: '0 4px',
            borderRadius: 999,
            background: 'var(--bg-canvas)',
            color: 'var(--ink-primary)',
            border: '1px solid var(--border-hairline)',
            fontSize: 10,
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          +{extraCount}
        </span>
      )}
    </div>
  );
}
