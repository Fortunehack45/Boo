import { getRegisteredAvatarShape } from '../avatarShapes';
import { type AffiliatedOrg } from '../api';
import { AVATAR_PRESETS } from './Avatar';

export interface CollabAvatarUser {
  id: string;
  username: string;
  display_alias: string;
  avatar_url?: string;
  avatar_shape?: 'circle' | 'square';
  kyc_status?: string;
  org_verified?: boolean;
  affiliated_org?: AffiliatedOrg | null;
  is_following?: boolean;
}

export function resolveParticipantShape(user: CollabAvatarUser): 'circle' | 'square' {
  if (user.avatar_shape === 'square' || user.avatar_shape === 'circle') return user.avatar_shape;
  const reg = getRegisteredAvatarShape(user.avatar_url);
  if (reg) return reg;
  if (user.org_verified) return 'square';
  return 'circle';
}

function SingleMiniAvatar({
  user,
  size,
}: {
  user: CollabAvatarUser;
  size: number;
}) {
  const shape = resolveParticipantShape(user);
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

  if (isImg) {
    return (
      <img
        src={user.avatar_url}
        alt={user.display_alias}
        loading="lazy"
        decoding="async"
        style={{
          width: size,
          height: size,
          borderRadius,
          objectFit: 'cover',
          display: 'block',
        }}
      />
    );
  }

  return (
    <div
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
      }}
    >
      {initials}
    </div>
  );
}

/**
 * Overlapping Instagram-style collab avatar stack.
 * Shows only the first two participants and supports every shape pair:
 * square/circle, square/square, circle/square, and circle/circle.
 */
export function CollabAvatarStack({
  participants,
  size = 42,
  onClick,
}: {
  participants: CollabAvatarUser[];
  size?: number;
  onClick?: () => void;
}) {
  if (!participants || participants.length === 0) return null;
  if (participants.length === 1) {
    return (
      <div
        onClick={
          onClick
            ? (e) => {
                e.stopPropagation();
                onClick();
              }
            : undefined
        }
        style={{ display: 'inline-flex', cursor: onClick ? 'pointer' : 'default', flexShrink: 0 }}
      >
        <SingleMiniAvatar user={participants[0]} size={size} />
      </div>
    );
  }

  const front = participants[0];
  const back = participants[1];
  const subSize = Math.round(size * 0.64);
  const frontShape = resolveParticipantShape(front);
  const backShape = resolveParticipantShape(back);

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={`Collaborators: ${front.display_alias} and ${back.display_alias}`}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation();
              onClick();
            }
          : undefined
      }
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onClick();
              }
            }
          : undefined
      }
      style={{
        position: 'relative',
        width: size,
        height: size,
        flexShrink: 0,
        cursor: onClick ? 'pointer' : 'default',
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
        <SingleMiniAvatar user={back} size={subSize} />
      </div>

      {/* Front avatar (bottom-left) with crisp cutout ring matching canvas */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          width: subSize + 5,
          height: subSize + 5,
          padding: 2.5,
          borderRadius: frontShape === 'square' ? '26%' : '50%',
          background: 'var(--bg-canvas)',
          zIndex: 2,
          boxSizing: 'border-box',
        }}
      >
        <SingleMiniAvatar user={front} size={subSize} />
      </div>
    </div>
  );
}
