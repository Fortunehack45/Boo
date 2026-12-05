import { useId } from 'react';
import type { AffiliatedOrg } from '../api';

interface VerifiedBadgeProps {
  size?: number;
  isOrg?: boolean;
  className?: string;
}

/**
 * Boo Verified Badge:
 * - Standard verified user: Smooth Emerald Green seal (#10B981)
 * - Verified Organization (isOrg): Shiny Diamond-Green crystalline emerald seal with specular sheen
 */
export function VerifiedBadge({ size = 14, isOrg = false, className }: VerifiedBadgeProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `boo-org-grad-${uid}`;
  const sheenId = `boo-org-sheen-${uid}`;
  const clipId = `boo-org-clip-${uid}`;
  const sealPath =
    'M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816z';

  if (isOrg) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 22 22"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-label="Verified Organization"
        role="img"
        style={{
          display: 'inline-block',
          verticalAlign: 'middle',
          flexShrink: 0,
          filter: 'drop-shadow(0 0 4px rgba(110, 231, 183, 0.65))',
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="2.5" y1="2" x2="19.5" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#6EE7B7" />
            <stop offset="35%" stopColor="#10B981" />
            <stop offset="70%" stopColor="#059669" />
            <stop offset="100%" stopColor="#047857" />
          </linearGradient>
          <linearGradient id={sheenId} x1="4" y1="1.5" x2="17" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.62" />
            <stop offset="38%" stopColor="#D1FAE5" stopOpacity="0.18" />
            <stop offset="65%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="100%" stopColor="#A7F3D0" stopOpacity="0.28" />
          </linearGradient>
          <linearGradient id={`${sheenId}-flash`} x1="0" y1="0" x2="1" y2="0.35">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.25" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="62%" stopColor="#A7F3D0" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <clipPath id={clipId}>
            <path d={sealPath} />
          </clipPath>
        </defs>
        <path d={sealPath} fill={`url(#${gradId})`} />
        <g clipPath={`url(#${clipId})`}>
          <polygon points="0,0 13,0 3,15 0,15" fill={`url(#${sheenId})`} />
          <polygon points="15,0 20,0 8,22 3,22" fill="#FFFFFF" fillOpacity="0.22" />
          {/* Continuous high-gloss glass reflection light sweep */}
          <g>
            <polygon points="-8,0 -1,0 -10,22 -17,22" fill={`url(#${sheenId}-flash)`} />
            <animateTransform
              attributeName="transform"
              type="translate"
              from="0 0"
              to="38 0"
              dur="1.9s"
              repeatCount="indefinite"
            />
          </g>
          {/* Specular glass star glint on upper-left facet */}
          <path d="M6.2 3.8 L6.8 5.4 L8.4 6.0 L6.8 6.6 L6.2 8.2 L5.6 6.6 L4.0 6.0 L5.6 5.4 Z" fill="#FFFFFF">
            <animate attributeName="opacity" values="0.15;1;0.15" dur="1.9s" repeatCount="indefinite" />
          </path>
          <rect
            className="boo-org-shine-sweep"
            x="-12"
            y="-4"
            width="8"
            height="30"
            fill="#FFFFFF"
            fillOpacity="0.48"
            transform="rotate(24 11 11)"
          />
        </g>
        <path d={sealPath} stroke="#A7F3D0" strokeOpacity="0.65" strokeWidth="0.6" />
        <path
          d="M9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 22 22"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Verified 18+"
      role="img"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      <path
        d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816z"
        fill="#10B981"
      />
      <path
        d="M9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * X-style Organization Affiliate Mini-Logo Badge rendered right beside VerifiedBadge
 */
export function AffiliateBadge({
  org,
  size = 15,
  onClick,
}: {
  org?: AffiliatedOrg | null;
  size?: number;
  onClick?: (e: React.MouseEvent) => void;
}) {
  if (!org) return null;
  const hasImg = Boolean(org.avatar_url && (org.avatar_url.startsWith('http') || org.avatar_url.startsWith('data:image/')));
  const initial = (org.display_alias || org.username || 'O').slice(0, 1).toUpperCase();

  return (
    <span
      role={onClick ? 'button' : undefined}
      title={`Affiliated with ${org.display_alias} (@${org.username})`}
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: Math.max(3, Math.round(size * 0.24)),
        overflow: 'hidden',
        border: '1px solid var(--border-strong)',
        background: hasImg ? 'var(--bg-canvas)' : 'var(--safe-emerald)',
        color: '#FFFFFF',
        fontSize: Math.max(9, Math.round(size * 0.62)),
        fontWeight: 800,
        verticalAlign: 'middle',
        flexShrink: 0,
        cursor: onClick ? 'pointer' : 'default',
        lineHeight: 1,
      }}
    >
      {hasImg ? (
        <img
          src={org.avatar_url}
          alt={org.display_alias}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        initial
      )}
    </span>
  );
}
