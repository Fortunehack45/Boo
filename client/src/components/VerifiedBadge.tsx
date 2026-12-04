interface VerifiedBadgeProps {
  size?: number;
  className?: string;
}

/**
 * Boo Verified 18+ Scalloped Seal Badge (Emerald Green #10B981)
 */
export function VerifiedBadge({ size = 14, className }: VerifiedBadgeProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Verified 18+"
      role="img"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      <path
        d="M12 1.25c.72 0 1.37.44 1.66 1.1.32.72 1.13 1.07 1.87.81.68-.24 1.44.02 1.86.62.45.64 1.29.85 1.97.48.63-.34 1.42-.2 1.88.33.51.59 1.37.68 1.98.21.57-.44 1.38-.41 1.91.07.58.52 1.44.49 1.98-.06.51-.52 1.32-.6 1.92-.19.65.44 1.5.29 1.97-.34.43-.59 1.22-.77 1.87-.43.7.36 1.55.1 1.93-.59.34-.62 1.1-.91 1.79-.67.74.26 1.55-.11 1.84-.84.26-.66.96-1.07 1.67-.97"
        fill="none"
      />
      {/* 12-point scalloped starburst seal */}
      <path
        d="M22.5 12l-2.06-2.36.29-3.13-3.06-.69-1.6-2.71-2.99.96L12 1.5 9.92 4.07l-2.99-.96-1.6 2.71-3.06.69.29 3.13L1.5 12l2.06 2.36-.29 3.13 3.06.69 1.6 2.71 2.99-.96L12 22.5l2.08-2.57 2.99.96 1.6-2.71 3.06-.69-.29-3.13L22.5 12z"
        fill="#10B981"
      />
      {/* Crisp white checkmark */}
      <path
        d="M8.6 12.3l2.25 2.25 4.75-5.1"
        stroke="#FFFFFF"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
