import { getRegisteredAvatarShape } from '../avatarShapes';
export const AVATAR_PRESETS: Record<string, { bg: string; fg: string; label: string }> = {
  'preset:emerald': { bg: '#0F6E52', fg: '#FFFFFF', label: 'Forest Emerald' },
  'preset:slate': { bg: '#1F2937', fg: '#F9FAFB', label: 'Deep Slate' },
  'preset:terracotta': { bg: '#B45309', fg: '#FFFBEB', label: 'Warm Terracotta' },
  'preset:ochre': { bg: '#92400E', fg: '#FEF3C7', label: 'Savanna Ochre' },
  'preset:ocean': { bg: '#0E7490', fg: '#ECFEFF', label: 'Atlantic Teal' },
};

export const BANNER_PRESETS: Record<string, { css: string; label: string }> = {
  'banner:lagos-dusk': { css: 'linear-gradient(135deg, #16181D 0%, #0F6E52 60%, #1F9D75 100%)', label: 'Lagos Emerald' },
  'banner:ikoyi-bridge': { css: 'linear-gradient(135deg, #1E293B 0%, #334155 55%, #64748B 100%)', label: 'Ikoyi Slate' },
  'banner:abuja-hills': { css: 'linear-gradient(135deg, #431407 0%, #9A3412 55%, #D97706 100%)', label: 'Abuja Terracotta' },
  'banner:rivers-warm': { css: 'linear-gradient(135deg, #134E4A 0%, #0F766E 55%, #14B8A6 100%)', label: 'Rivers Coast' },
  'banner:minimal-stone': { css: 'linear-gradient(135deg, #292524 0%, #57534E 60%, #78716C 100%)', label: 'Warm Stone' },
};

export function Avatar({
  name,
  avatarUrl,
  size = 40,
  onClick,
  shape,
}: {
  name: string;
  avatarUrl?: string;
  size?: number;
  onClick?: () => void;
  shape?: 'circle' | 'square';
}) {
  const resolvedShape = shape ?? getRegisteredAvatarShape(avatarUrl) ?? 'circle';
  const radius = resolvedShape === 'square' ? '22%' : '50%';
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('') || 'A';

  const isImageSrc =
    Boolean(avatarUrl) &&
    (avatarUrl!.startsWith('http://') || avatarUrl!.startsWith('https://') || avatarUrl!.startsWith('data:image/'));
  const preset = (avatarUrl && AVATAR_PRESETS[avatarUrl]) || AVATAR_PRESETS['preset:emerald'];

  const handleClick = onClick
    ? (e: React.MouseEvent) => {
        e.stopPropagation();
        onClick();
      }
    : undefined;

  if (isImageSrc) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        loading="lazy"
        decoding="async"
        onClick={handleClick}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          objectFit: 'cover',
          flexShrink: 0,
          cursor: onClick ? 'pointer' : 'default',
          border: '2px solid var(--bg-canvas)',
        }}
      />
    );
  }

  return (
    <div
      onClick={handleClick}
      aria-label={name}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: preset.bg,
        color: preset.fg,
        display: 'grid',
        placeItems: 'center',
        fontWeight: 700,
        fontSize: Math.round(size * 0.36),
        flexShrink: 0,
        cursor: onClick ? 'pointer' : 'default',
        border: '2px solid var(--bg-canvas)',
        userSelect: 'none',
      }}
    >
      {initials}
    </div>
  );
}

export function getBannerStyle(bannerUrl?: string): React.CSSProperties {
  if (
    bannerUrl &&
    (bannerUrl.startsWith('http://') || bannerUrl.startsWith('https://') || bannerUrl.startsWith('data:image/'))
  ) {
    return {
      backgroundImage: `url(${bannerUrl})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  const preset = (bannerUrl && BANNER_PRESETS[bannerUrl]) || BANNER_PRESETS['banner:lagos-dusk'];
  return { background: preset.css };
}
