interface BooLogoProps {
  height?: number;
  className?: string;
  animated?: boolean;
  loop?: boolean;
}

const GLYPH_B =
  'M590 2240 c-166 -21 -347 -68 -441 -116 -46 -23 -46 -23 -53 -111 -45 -598 -45 -1106 0 -1358 53 -300 219 -486 501 -562 130 -35 442 -40 583 -9 383 83 599 325 600 671 0 200 -87 363 -234 437 -23 11 -43 22 -45 24 -2 2 15 22 38 44 289 280 165 791 -223 920 -169 56 -520 85 -726 60z m350 -619 c49 -36 52 -120 5 -167 -29 -29 -113 -34 -139 -8 -16 16 -22 115 -10 161 12 44 93 52 144 14z m54 -685 c49 -20 66 -51 66 -117 0 -90 -54 -139 -152 -139 -90 0 -88 -3 -88 130 0 111 1 117 23 128 32 15 112 14 151 -2z';
const GLYPH_O1 =
  'M2855 2250 c-594 -50 -968 -470 -967 -1085 0 -593 295 -977 836 -1089 300 -62 664 2 907 159 533 343 600 1239 129 1715 -225 227 -538 331 -905 300z m243 -787 c99 -61 142 -155 142 -307 0 -223 -103 -356 -274 -356 -309 0 -367 589 -67 685 66 21 143 13 199 -22z';
const GLYPH_O2 =
  'M5106 2250 c-347 -32 -603 -178 -785 -449 -281 -416 -222 -1115 122 -1455 397 -391 1188 -389 1588 4 355 349 402 1024 100 1468 -211 312 -590 471 -1025 432z m241 -781 c173 -89 211 -437 65 -593 -143 -153 -382 -69 -438 154 -76 301 142 557 373 439z';

export function BooLogo({ height = 24, className, animated = false, loop = false }: BooLogoProps) {
  if (!animated && !loop) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 639 232"
        preserveAspectRatio="xMidYMid meet"
        height={height}
        className={className}
        role="img"
        aria-label="Boo"
        style={{ display: 'block', width: 'auto' }}
      >
        <g transform="translate(0,232) scale(0.1,-0.1)" fill="#13B882" stroke="none">
          <path d={GLYPH_B} />
          <path d={GLYPH_O1} />
          <path d={GLYPH_O2} />
        </g>
      </svg>
    );
  }

  return (
    <span
      className={[animated ? 'boo-logo-animated' : '', loop ? 'boo-logo-loop' : '', className].filter(Boolean).join(' ')}
      role="img"
      aria-label="Boo"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        height,
        gap: Math.max(1, Math.round(height * 0.04)),
      }}
    >
      <span className="boo-glyph-layer boo-glyph-b">
        <svg viewBox="0 0 185 232" height={height} style={{ display: 'block', width: 'auto' }}>
          <g transform="translate(0,232) scale(0.1,-0.1)" fill="#13B882">
            <path d={GLYPH_B} />
          </g>
        </svg>
      </span>
      <span className="boo-glyph-layer boo-glyph-o1">
        <svg viewBox="186 0 218 232" height={height} style={{ display: 'block', width: 'auto' }}>
          <g transform="translate(0,232) scale(0.1,-0.1)" fill="#13B882">
            <path d={GLYPH_O1} />
          </g>
        </svg>
      </span>
      <span className="boo-glyph-layer boo-glyph-o2">
        <svg viewBox="412 0 227 232" height={height} style={{ display: 'block', width: 'auto' }}>
          <g transform="translate(0,232) scale(0.1,-0.1)" fill="#13B882">
            <path d={GLYPH_O2} />
          </g>
        </svg>
      </span>
    </span>
  );
}
